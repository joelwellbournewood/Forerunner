import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { ForerunnerError, join, run } from "@forerunner/platform";
import { afterEach, describe, expect, it } from "vitest";
import { ProjectPullRequests } from "../src/daemon/pull-requests.ts";
import { loadTaskDisplayContext, taskDisplay } from "../src/daemon/task-display.ts";
import { TaskTakeOut } from "../src/loop/take-out.ts";
import { syncSignoffAnswers } from "../src/session/findings.ts";
import { chainWorld, closeWorlds, FULL, REPO } from "./dependent-branches-merge-world.ts";

/**
 * W4 (ADR 0130), the code review of 2026-12-23: accepted work merges by itself now, so each way
 * something the review never read, or something the person took away, could ride along into main
 * must stop the merge. Each case here did reach main. On the real git and the fake GitHub.
 */
type World = Awaited<ReturnType<typeof chainWorld>>;
afterEach(closeWorlds);

const BOOKS = "src/books-page.ts";
const mainFiles = async (m: World) =>
  (await m.hostGit("ls-tree", "-r", "--name-only", "main")).split("\n");
/** From here on the project has no choice of its own: accepted work merges by itself. */
const automatic = (m: World) => m.w.store.project.patch(m.w.project, { settings: {} });

async function press(m: World, taskId: string) {
  const project = await m.w.store.project.mustGet(m.w.project);
  const prs = new ProjectPullRequests({
    store: m.w.store,
    host: m.github,
    merge: m.merge,
    closedAtPress: (task, info) => m.dependents.closedAtPress(task, info),
  });
  const answer = await prs.merge(project, await m.prNumber(taskId), m.w.human);
  await prs.idle();
  await m.host.settle();
  return answer;
}

/** Someone else's commit on a branch, through the fake GitHub as a push goes. */
async function patPushes(
  m: World,
  branch: string,
  change: (dir: string, git: (...args: string[]) => Promise<unknown>) => unknown,
): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "fr-w4-pat-"));
  try {
    const auth = `http.extraheader=AUTHORIZATION: basic ${Buffer.from(`x-access-token:${m.token}`).toString("base64")}`;
    await run(["git", "-c", auth, "clone", "-q", "-b", branch, m.host.cloneUrl(FULL), dir]);
    const who = ["-c", "user.name=Pat", "-c", "user.email=pat@example.test"];
    const g = (...args: string[]) => run(["git", "-C", dir, "-c", auth, ...who, ...args]);
    await change(dir, g);
    await g("add", "-A");
    await g("commit", "-q", "-m", "Pat's own change");
    await g("push", "-q", "origin", `HEAD:${branch}`);
    await m.host.settle();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const patsFile = (dir: string) => writeFileSync(join(dir, "pat.txt"), "nobody reviewed this\n");
const branchOf = async (m: World, number: number) =>
  (await m.github.getPullRequest(REPO, number)).head.ref;

describe("work that went away during the review never reaches main (W4)", {
  timeout: 240_000,
}, () => {
  it("closed on GitHub while GitHub does not answer the look before the merge: it waits, and is rebuilt without it", async () => {
    const m = await chainWorld({ level: 2, mode: "you" });
    const a = await m.runTask("Books page");
    await automatic(m);
    const host = m.github as unknown as { listPullRequests: (...x: unknown[]) => unknown };
    const real = host.listPullRequests.bind(m.github);
    const b = await m.runTask("Hours page", {
      afterPr: async () => {
        await m.close(a.id);
        let asked = 0;
        host.listPullRequests = async (...x) => {
          if (asked++ === 0)
            throw new ForerunnerError("provider_error", "GitHub did not answer", {
              retryable: true,
            });
          return real(...x);
        };
      },
    });
    host.listPullRequests = real;
    expect(await mainFiles(m)).not.toContain(BOOKS);
    expect((await m.record(b.id)).state).not.toBe("merged");
    await m.poll();
    const record = await m.record(b.id);
    expect(record).toMatchObject({ state: "left_to_you", last_outcome: "rebuilt_without" });
    expect(await m.cards(b.id)).toHaveLength(1);
    expect(await mainFiles(m)).not.toContain(BOOKS);
  });

  it("closed on GitHub while the task's folder holds a change nobody committed: it waits and says why", async () => {
    const m = await chainWorld({ level: 2, mode: "you" });
    const a = await m.runTask("Books page");
    await automatic(m);
    const b = await m.runTask("Hours page", {
      afterPr: async () => {
        await m.close(a.id);
        const [row] = await m.w.store.task.list({ title: "Hours page" } as never);
        appendFileSync(join(m.worktreeRoot, row?.id as string, "README.md"), "left by a check\n");
      },
    });
    expect(await mainFiles(m)).not.toContain(BOOKS);
    const record = await m.record(b.id);
    expect(record.state).not.toBe("merged");
    expect(record.rebuild_owed_for).toBe(a.id);
    expect(record.sentence).toContain("waits for changes left in its task");
  });

  it("the middle of a chain closed: the last one still waits for the first, which waits for the person", async () => {
    const m = await chainWorld({ level: 2, mode: "you" });
    const a = await m.runTask("Books page");
    const b = await m.runTask("Hours page", { dependsOn: [a.id] });
    await automatic(m);
    const hold = m.holdRun("Contact page");
    const running = m.runTask("Contact page", { dependsOn: [b.id] });
    await hold.reached;
    await m.close(b.id);
    hold.release();
    const c = await running;
    await m.poll();
    await m.poll();
    expect(await mainFiles(m)).not.toContain(BOOKS);
    expect((await m.record(c.id)).state).not.toBe("merged");
  });

  it("the middle closed, 'You press Merge': a press on the last one names the first and merges it first", async () => {
    const m = await chainWorld({ level: 2, mode: "you" });
    const a = await m.runTask("Books page");
    const b = await m.runTask("Hours page", { dependsOn: [a.id] });
    const c = await m.runTask("Contact page", { dependsOn: [b.id] });
    await m.close(b.id);
    await m.poll();
    await m.poll();
    const [one, three] = [await m.prNumber(a.id), await m.prNumber(c.id)];
    expect(await press(m, c.id)).toMatchObject({ state: "queued", order: [one, three] });
    expect((await m.record(a.id)).state).toBe("merged");
    expect(await mainFiles(m)).not.toContain("src/hours-page.ts");
  });

  it("taken out of the project during the review: what was built on it waits for the person", async () => {
    const m = await chainWorld({ level: 2, mode: null });
    const a = await m.runTask("Books page");
    const takeOut = new TaskTakeOut({
      store: m.w.store,
      host: m.github,
      git: m.executor,
      humanId: m.w.human,
      agentId: m.w.alice,
    });
    const b = await m.runTask("Hours page", {
      dependsOn: [a.id],
      afterPr: async () => {
        const out = await takeOut.takeOut(a.id);
        await m.host.settle();
        await m.merge.mergeAsIs({
          prUrl: out.url as string,
          projectId: m.w.project,
          agentId: m.w.alice,
          humanId: m.w.human,
        });
        await m.host.settle();
      },
    });
    expect(await mainFiles(m)).not.toContain("src/hours-page.ts");
    const record = await m.record(b.id);
    expect(record.state).toBe("left_to_you");
    expect(record.sentence).toBe(
      `#${record.pr_number} waits for you: it builds on #${await m.prNumber(a.id)}, which was taken out of the project since. Press Merge if it should go in without it.`,
    );
    // The person's word: it goes in.
    expect((await press(m, b.id)).state).toBe("queued");
    expect((await m.record(b.id)).state).toBe("merged");
  });

  it("taken out before the task began: nothing holds it", async () => {
    const m = await chainWorld({ level: 2, mode: null });
    const a = await m.runTask("Books page");
    const takeOut = new TaskTakeOut({
      store: m.w.store,
      host: m.github,
      git: m.executor,
      humanId: m.w.human,
      agentId: m.w.alice,
    });
    const out = await takeOut.takeOut(a.id);
    await m.host.settle();
    await m.merge.mergeAsIs({
      prUrl: out.url as string,
      projectId: m.w.project,
      agentId: m.w.alice,
      humanId: m.w.human,
    });
    await m.host.settle();
    const b = await m.runTask("Hours page", { dependsOn: [a.id] });
    expect((await m.record(b.id)).state).toBe("merged");
  });
});

describe("what nobody reviewed never merges by itself (W4)", { timeout: 240_000 }, () => {
  it("a collaborator's commit pushed during the review, and the branch is rebuilt at the accept", async () => {
    const m = await chainWorld({ level: 2, mode: "you" });
    const a = await m.runTask("Books page");
    await automatic(m);
    const b = await m.runTask("Hours page", {
      afterPr: async (pr) => {
        await patPushes(m, await branchOf(m, pr.number), patsFile);
        await m.github.mergePullRequest(REPO, await m.prNumber(a.id), { method: "squash" });
      },
    });
    await m.poll();
    expect(await mainFiles(m)).not.toContain("pat.txt");
    expect(await m.record(b.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "head_moved",
    });
    expect(await m.cards(b.id)).toHaveLength(1);
  });

  it("a collaborator's commit pushed while the task waits for the person, who then accepts what the agent made", async () => {
    const m = await chainWorld({
      level: 2,
      mode: null,
      reviews: [{ grade: 70, verdict: "human", summary: "A person should look." }],
    });
    const a = await m.runTask("Books page");
    const made = (await m.pr(a.id)).head.sha;
    await patPushes(m, a.branch as string, patsFile);
    const [row] = await m.w.store.humanRequest.list({ task_id: a.id, status: "open" } as never);
    await m.w.store.humanRequest.answer(
      row?.id as string,
      row?.version as number,
      "Accept the work",
      m.w.human,
    );
    await syncSignoffAnswers({
      store: m.w.store,
      clock: m.w.clock,
      humanId: m.w.human,
      agentId: m.w.alice,
      acceptedVersion: (task) => m.merge.acceptedVersion(task, m.w.alice),
    });
    await m.poll();
    expect(await mainFiles(m)).not.toContain("pat.txt");
    expect(await m.record(a.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "head_moved",
      reviewed_head_sha: made,
    });
    expect(await m.cards(a.id)).toHaveLength(1);
  });

  it("main renamed the file the task changes: it waits, and names both", async () => {
    const m = await chainWorld({ level: 2, mode: null });
    await patPushes(m, "main", (dir) =>
      writeFileSync(join(dir, "price.txt"), `top\n${"line\n".repeat(30)}end\n`),
    );
    m.works.set("Books page", (dir) => appendFileSync(join(dir, "price.txt"), "the task's line\n"));
    const a = await m.runTask("Books page", {
      afterPr: () =>
        patPushes(m, "main", async (dir, git) => {
          await git("mv", "price.txt", "prices.txt");
          const file = join(dir, "prices.txt");
          writeFileSync(file, readFileSync(file, "utf8").replace("top", "TOP"));
        }),
    });
    const record = await m.record(a.id);
    expect(record.state).toBe("left_to_you");
    expect(record.sentence).toContain("main also changed price.txt since the review");
  });
});

describe("a task done again starts from all accepted work (W4)", { timeout: 240_000 }, () => {
  it("sent back after another task was merged: its next run has that work, and it goes in", async () => {
    const m = await chainWorld({
      level: 2,
      mode: null,
      reviews: [{ grade: 70, verdict: "human", summary: "A person should look." }, { grade: 91 }],
    });
    const b = await m.runTask("Hours page");
    const c = await m.runTask("Books page");
    expect((await m.record(c.id)).state).toBe("merged");
    let saw: boolean | null = null;
    m.works.set("Hours page", (dir) => {
      saw = existsSync(join(dir, ...BOOKS.split("/")));
      writeFileSync(join(dir, "hours.txt"), "again\n");
    });
    const row = await m.w.store.task.mustGet(b.id);
    expect(row.status).toBe("needs_human");
    await m.w.store.task.transition(b.id, row.version, "ready", "sent back by you", {
      humanId: m.w.human,
    });
    await m.w.store.task.patch(b.id, { attempt: row.attempt + 1 });
    await m.session();
    expect(saw).toBe(true);
    expect((await m.record(b.id)).state).toBe("merged");
  });
});

describe("work that waits for the work it builds on says so (W4)", { timeout: 240_000 }, () => {
  it("the Overview's row, the task's row and the record all name what it waits for, never 'merging'", async () => {
    const m = await chainWorld({ level: 2, mode: "you" });
    const a = await m.runTask("Books page");
    await automatic(m);
    const b = await m.runTask("Hours page", { dependsOn: [a.id] });
    const [one, two] = [await m.prNumber(a.id), await m.prNumber(b.id)];
    const record = await m.record(b.id);
    expect(record).toMatchObject({ state: "queued", sentence: `#${two} merges after #${one}.` });
    const project = await m.w.store.project.mustGet(m.w.project);
    const view = await new ProjectPullRequests({
      store: m.w.store,
      host: m.github,
      merge: m.merge,
    }).view(project);
    const row = view.waiting.find((p) => p.number === two);
    expect(row?.merge).toMatchObject({
      state: "waiting_checks",
      canMerge: false,
      sentence: `#${two} merges after #${one}.`,
    });
    const rows = await m.w.store.task.list({ project_id: m.w.project } as never);
    const ctx = await loadTaskDisplayContext(m.w.store, rows, null);
    const said = taskDisplay(rows.find((t) => t.id === b.id) as (typeof rows)[number], ctx);
    expect([said.label, said.detail]).toEqual([
      "Accepted · waits for the work it builds on",
      `#${two} merges after #${one}.`,
    ]);
    // The person's Merge on the first brings both in.
    await press(m, a.id);
    await m.poll();
    expect((await m.record(b.id)).state).toBe("merged");
  });
});
