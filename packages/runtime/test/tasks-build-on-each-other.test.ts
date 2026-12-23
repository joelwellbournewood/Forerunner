import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, run } from "@forerunner/platform";
import { afterEach, describe, expect, it } from "vitest";
import { ProjectPullRequests } from "../src/daemon/pull-requests.ts";
import { syncSignoffAnswers } from "../src/session/findings.ts";
import { chainWorld, closeWorlds, FULL } from "./dependent-branches-merge-world.ts";

/**
 * W4 (ADR 0130, the owner's D7 and D8): accepted work joins the project by itself, and each task
 * starts from the project with all accepted work in it, whether or not it names a dependency. The
 * cases are the book-swap project's of step 4 (F82, F90, F106, F107), on the real git and the fake
 * GitHub of the dependent-branches tests.
 */
type World = Awaited<ReturnType<typeof chainWorld>>;
afterEach(closeWorlds);

const LOG = "CHANGES.md";
/** What the release-notes skill of step 4 had every page task do: a line in one shared file. */
function addsLine(m: World, title: string): void {
  m.works.set(title, (dir) => {
    const file = join(dir, LOG);
    if (!existsSync(file)) writeFileSync(file, "# Changes\n");
    appendFileSync(file, `- ${title}\n`);
    writeFileSync(join(dir, `${title.toLowerCase().replace(/\W+/g, "-")}.html`), `${title}\n`);
  });
}
const onMain = (m: World, file: string) => m.hostGit("show", `main:${file}`);
const mainFiles = async (m: World) =>
  (await m.hostGit("ls-tree", "-r", "--name-only", "main")).split("\n");

/** The Overview's Merge as compose wires it. */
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

/** Someone else's commit on main, through the fake GitHub as a push goes. */
async function someonePushes(m: World, change: (dir: string) => void): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "fr-w4-push-"));
  try {
    const auth = `http.extraheader=AUTHORIZATION: basic ${Buffer.from(`x-access-token:${m.token}`).toString("base64")}`;
    await run(["git", "-c", auth, "clone", "-q", m.host.cloneUrl(FULL), dir]);
    change(dir);
    const g = (...args: string[]) =>
      run([
        "git",
        "-C",
        dir,
        "-c",
        auth,
        "-c",
        "user.name=Pat",
        "-c",
        "user.email=pat@example.test",
        ...args,
      ]);
    await g("add", "-A");
    await g("commit", "-q", "-m", "Pat's own change");
    await g("push", "-q", "origin", "HEAD:main");
    await m.host.settle();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function redo(m: World, taskId: string): Promise<void> {
  const row = await m.w.store.task.mustGet(taskId);
  await m.w.store.task.reopen(taskId, row.version, "ready", "Redo asked by you", {
    agentId: m.w.alice,
  });
  // The stand-in executor names its run by the attempt: the redo is the next one.
  await m.w.store.task.patch(taskId, { attempt: row.attempt + 1 });
}

describe("each task starts from all accepted work (W4, ADR 0130)", { timeout: 240_000 }, () => {
  it("three tasks that name no dependency and write one shared file: the person presses Merge once, on the last, and main has all three (F106)", async () => {
    const m = await chainWorld({ level: 2, mode: "you" });
    const ids: string[] = [];
    for (const title of ["Books page", "Hours page", "Contact page"]) {
      addsLine(m, title);
      ids.push((await m.runTask(title)).id);
    }
    const [a, b, c] = ids as [string, string, string];
    const numbers = [await m.prNumber(a), await m.prNumber(b), await m.prNumber(c)];
    expect((await m.w.store.task.mustGet(c)).depends_on).toEqual([]);

    const answer = await press(m, c);
    expect(answer.state).toBe("queued");
    expect(answer.order).toEqual(numbers);
    for (const id of ids) expect((await m.record(id)).state).toBe("merged");
    expect(await onMain(m, LOG)).toBe("# Changes\n- Books page\n- Hours page\n- Contact page");
    for (const id of ids) expect(await m.cards(id)).toEqual([]);
  });

  it("a task that only reads finds the accepted pages in its folder (F90)", async () => {
    const m = await chainWorld({ level: 2, mode: "you" });
    addsLine(m, "Books page");
    await m.runTask("Books page");
    let saw: boolean | null = null;
    m.works.set("Check the pages", (dir) => {
      saw = existsSync(join(dir, "books-page.html"));
      writeFileSync(join(dir, "report.md"), "fine\n");
    });
    await m.runTask("Check the pages");
    expect(saw).toBe(true);
  });

  it("the pages can be merged one at a time too, and what is left keeps only its own change", async () => {
    const m = await chainWorld({ level: 2, mode: "you" });
    for (const title of ["Books page", "Hours page"]) addsLine(m, title);
    const a = await m.runTask("Books page");
    const b = await m.runTask("Hours page");
    expect((await press(m, a.id)).order).toEqual([await m.prNumber(a.id)]);
    await m.poll();
    expect(await m.prFiles(await m.prNumber(b.id))).toEqual([LOG, "hours-page.html"]);
    expect((await press(m, b.id)).state).toBe("queued");
    expect(await onMain(m, LOG)).toBe("# Changes\n- Books page\n- Hours page");
  });
});

describe("accepted work joins the project by itself (W4, D7)", { timeout: 240_000 }, () => {
  it("a project with no choice of its own: each task is in main when it is accepted, and nothing waits for the person", async () => {
    const m = await chainWorld({ level: 2, mode: null });
    for (const title of ["Books page", "Hours page", "Contact page"]) {
      addsLine(m, title);
      const t = await m.runTask(title);
      expect((await m.record(t.id)).state).toBe("merged");
      expect(await m.cards(t.id)).toEqual([]);
    }
    expect(await onMain(m, LOG)).toBe("# Changes\n- Books page\n- Hours page\n- Contact page");
  });

  it("main moved with someone else's change to other files, and the repository has no checks: it goes in with both", async () => {
    const m = await chainWorld({ level: 2, mode: null });
    addsLine(m, "Books page");
    const a = await m.runTask("Books page", {
      afterPr: () => someonePushes(m, (dir) => writeFileSync(join(dir, "pat.md"), "Pat\n")),
    });
    expect((await m.record(a.id)).state).toBe("merged");
    expect(await mainFiles(m)).toEqual(expect.arrayContaining(["books-page.html", "pat.md", LOG]));
  });

  it("main moved with a change to a file of the task, and nothing tests the two together: it waits, and names the file", async () => {
    const m = await chainWorld({ level: 2, mode: null });
    await someonePushes(m, (dir) =>
      writeFileSync(join(dir, LOG), `# Changes\n${"\n".repeat(30)}The end\n`),
    );
    m.works.set("Books page", (dir) => appendFileSync(join(dir, LOG), "- Books page\n"));
    const a = await m.runTask("Books page", {
      afterPr: () =>
        someonePushes(m, (dir) =>
          writeFileSync(
            join(dir, LOG),
            readFileSync(join(dir, LOG), "utf8").replace("# Changes", "# All changes"),
          ),
        ),
    });
    const record = await m.record(a.id);
    expect(record.state).toBe("left_to_you");
    expect(record.sentence).toBe(
      `#${record.pr_number} waits for you: main also changed ${LOG} since the review, and this repository has no automatic checks to test the two together. Press Merge if it should go in.`,
    );
    await press(m, a.id);
    expect(await onMain(m, LOG)).toMatch(/^# All changes\n[\s\S]*The end\n- Books page$/);
  });
});

describe("a redo leaves the others alone (W4, F82)", { timeout: 240_000 }, () => {
  it("while a task is redone, what builds on it is not rewritten and does not merge; once accepted, it is brought onto it", async () => {
    const m = await chainWorld({ level: 2, mode: "you" });
    for (const title of ["Books page", "Hours page"]) addsLine(m, title);
    const a = await m.runTask("Books page");
    const b = await m.runTask("Hours page");
    const before = (await m.pr(b.id)).head.sha;

    await redo(m, a.id);
    await m.poll();
    expect((await m.pr(b.id)).head.sha).toBe(before);
    expect(m.forcedPushes(b.branch as string)).toEqual([]);
    expect(await m.cards(b.id)).toEqual([]);
    expect(await press(m, b.id)).toEqual({
      state: "refused",
      sentence: `#${await m.prNumber(b.id)} builds on "Books page", which is not accepted yet: it can merge once that one is.`,
      order: [],
    });

    m.works.set("Books page", (dir) =>
      writeFileSync(join(dir, "books-page.html"), "Books page, with prices\n"),
    );
    await m.session();
    await m.poll();
    expect((await m.record(b.id)).state).toBe("left_to_you");
    expect(await m.cards(b.id)).toEqual([]);
    const answer = await press(m, b.id);
    expect(answer.order).toEqual([await m.prNumber(a.id), await m.prNumber(b.id)]);
    expect(await onMain(m, "books-page.html")).toBe("Books page, with prices");
    expect(await onMain(m, LOG)).toBe("# Changes\n- Books page\n- Hours page");
  });
});

describe("the person's accept is a review (W4, F107)", { timeout: 240_000 }, () => {
  const answer = async (m: World, taskId: string, option: string) => {
    const [row] = await m.w.store.humanRequest.list({ task_id: taskId, status: "open" } as never);
    if (!row) throw new Error("no open card");
    await m.w.store.humanRequest.answer(row.id, row.version, option, m.w.human);
    return syncSignoffAnswers({
      store: m.w.store,
      clock: m.w.clock,
      humanId: m.w.human,
      agentId: m.w.alice,
      acceptedVersion: (task) => m.merge.acceptedVersion(task, m.w.alice),
    });
  };

  it("work done again and accepted by the person merges with their Merge, never 'changed after the review'", async () => {
    const m = await chainWorld({
      level: 2,
      mode: "you",
      reviews: [{ grade: 91 }, { grade: 70, verdict: "human", summary: "A person should look." }],
    });
    addsLine(m, "Books page");
    const a = await m.runTask("Books page");
    const first = (await m.record(a.id)).reviewed_head_sha;
    await redo(m, a.id);
    m.works.set("Books page", (dir) =>
      writeFileSync(join(dir, "books-page.html"), "Books page, with prices\n"),
    );
    await m.session();
    expect((await m.w.store.task.mustGet(a.id)).status).toBe("needs_human");
    expect((await answer(m, a.id, "Accept the work")).accepted).toBe(1);

    const shown = (await m.pr(a.id)).head.sha;
    expect(shown).not.toBe(first);
    expect((await m.record(a.id)).reviewed_head_sha).toBe(shown);
    expect((await press(m, a.id)).state).toBe("queued");
    expect((await m.record(a.id)).state).toBe("merged");
    expect(await onMain(m, "books-page.html")).toBe("Books page, with prices");
    expect(await m.cards(a.id)).toEqual([]);
  });

  it("where accepted work joins by itself, work the person accepts does too", async () => {
    const m = await chainWorld({
      level: 2,
      mode: null,
      reviews: [{ grade: 70, verdict: "human", summary: "A person should look." }],
    });
    addsLine(m, "Books page");
    const a = await m.runTask("Books page");
    expect((await m.w.store.task.mustGet(a.id)).status).toBe("needs_human");
    await answer(m, a.id, "Accept the work");
    await m.poll();
    expect((await m.record(a.id)).state).toBe("merged");
    expect(await mainFiles(m)).toContain("books-page.html");
  });
});
