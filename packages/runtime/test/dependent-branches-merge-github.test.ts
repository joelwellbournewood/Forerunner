import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { inWorktree, PrTaskExecutor } from "@forerunner/capabilities";
import { join, run, safeSegment } from "@forerunner/platform";
import type { TaskRow } from "@forerunner/state";
import { afterEach, describe, expect, it } from "vitest";
import { filesBlock, repositoryFacts } from "../src/conversation/project-facts.ts";
import { ProjectPullRequests } from "../src/daemon/pull-requests.ts";
import { loadTaskDisplayContext, taskDisplay } from "../src/daemon/task-display.ts";
import { describeEvent, projectSummary, requestViews } from "../src/daemon/views.ts";
import { EnforcementHooks } from "../src/enforcement/hooks.ts";
import {
  AllowAllCaps,
  AutoApprove,
  MemoryAudit,
  MemoryLedger,
  NoSecrets,
} from "../src/enforcement/ports.ts";
import { fileLeftOpenRequest, ReviewedPrMerge } from "../src/loop/merge.ts";
import { TaskTakeOut } from "../src/loop/take-out.ts";
import { DependentBranches } from "../src/session/dependent-branches.ts";
import { GitHostWatcher } from "../src/session/githost-watcher.ts";
import { syncPrAnswers } from "../src/session/pr-answers.ts";
import { chainWorld, closeWorlds, FULL, identity, REPO } from "./dependent-branches-merge-world.ts";
import { doneExecutor } from "./loop-helpers.ts";

// The describes of runs L3 and L4 and of F19 were in dependent-branches-merge.test.ts until
// 2026-12-15; they are a file of their own so vitest can run them beside that file's
// (testing.md, "Windows unit 3 of 3 split"). The world is that file's
// (dependent-branches-merge-world.ts).

afterEach(closeWorlds);

describe("l3-merge, run L3", { timeout: 240_000 }, () => {
  type ChainWorld = Awaited<ReturnType<typeof chainWorld>>;
  const rebuiltWithout = (b: number, a: number, how = "which was closed") =>
    `#${b} was rebuilt without #${a}, ${how}. It was reviewed with #${a}'s changes, so it waits for you: look at it, then merge it or redo the task.`;
  const changedAfterReview = (pr: number) =>
    `#${pr} changed after the review: look at the new commits, then merge it yourself on GitHub, or redo the task from its row in Tasks.`;
  /**
   * The Overview's Merge, as compose wires it: the merge step itself, answered at once (and,
   * since fixup-l4-github-merge, a closed pull request the chain builds on settled on the press).
   */
  async function press(m: ChainWorld, n: number) {
    const project = await m.w.store.project.mustGet(m.w.project);
    const prs = new ProjectPullRequests({
      store: m.w.store,
      host: m.github,
      merge: m.merge,
      closedAtPress: (task, info) => m.dependents.closedAtPress(task, info),
    });
    const answer = await prs.merge(project, n, m.w.human);
    await prs.idle();
    await m.host.settle();
    return answer;
  }
  async function overviewRow(m: ChainWorld, n: number) {
    const project = await m.w.store.project.mustGet(m.w.project);
    const view = await new ProjectPullRequests({ store: m.w.store, host: m.github }).view(project);
    return view.waiting.find((r) => r.number === n);
  }
  const mainFiles = (m: ChainWorld) => m.hostGit("ls-tree", "-r", "--name-only", "main");
  const asPerson = (dir: string) => (args: string[]) =>
    run(["git", "-C", dir, "-c", "user.name=Pat", "-c", "user.email=pat@example.test", ...args], {
      allowFailure: true,
    });
  /** A commit someone pushes on GitHub: a file on `branch`, or main merged into it (`mergeMain`). */
  async function pushTo(
    m: ChainWorld,
    branch: string,
    o: { file?: string; mergeMain?: boolean } = {},
  ): Promise<void> {
    const dir = mkdtempSync(join(tmpdir(), "fr-l3-push-"));
    try {
      // Through the fake GitHub's git endpoint, so its pull request follows the push as
      // GitHub's does (a push straight into the bare repository leaves its listing behind).
      const auth = `http.extraheader=AUTHORIZATION: basic ${Buffer.from(`x-access-token:${m.token}`).toString("base64")}`;
      await run(["git", "-c", auth, "clone", "-q", "--branch", branch, m.host.cloneUrl(FULL), dir]);
      await run([
        "git",
        "-C",
        dir,
        "config",
        "http.extraheader",
        auth.slice("http.extraheader=".length),
      ]);
      const g = asPerson(dir);
      if (o.mergeMain) {
        await g(["fetch", "-q", "origin", "main"]);
        await g(["merge", "-q", "--no-edit", "origin/main"]);
      }
      if (o.file) {
        writeFileSync(join(dir, o.file), "pushed on GitHub after the review\n");
        await g(["add", o.file]);
        await g(["commit", "-q", "-m", `Add ${o.file}`]);
      }
      await g(["push", "-q", "origin", `HEAD:${branch}`]);
      // GitHub's pull request follows the push (the fake host updates it after the push).
      await m.host.settle();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  /** The open cards of a task as the Inbox shows them (title, body, Details, options). */
  async function openViews(m: ChainWorld, taskId: string) {
    const rows = await m.w.store.humanRequest.list({ task_id: taskId, status: "open" } as never);
    return requestViews(m.w.store, rows);
  }
  /** The line a card shows under Answered once it is closed or answered. */
  async function answeredLine(m: ChainWorld, id: string) {
    const [view] = await requestViews(m.w.store, [await m.w.store.humanRequest.mustGet(id)]);
    return view?.outcome;
  }

  it("L3-github-1: A closed on GitHub, then Merge pressed on B before any poll: B is not merged, its pull request is rebuilt without A, the press says so at once, one card; nothing merges it later", async () => {
    // Live check 3, step G7: "#46 closed_at 06:32:50, #48 merged_at 06:32:55 ... kite/club.txt
    // on main" after the press answered "Merging #48." (the watcher read the close at 06:33:19).
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const [prA, prB] = [await m.prNumber(a.id), await m.prNumber(b.id)];
    expect((await overviewRow(m, prB))?.merge?.first).toEqual([prA]);
    await m.close(a.id);
    const answer = await press(m, prB);
    const sentence = rebuiltWithout(prB, prA);
    expect(answer).toEqual({ state: "refused", sentence, order: [] });
    expect((await m.pr(b.id)).merged).toBe(false);
    expect(await mainFiles(m)).not.toContain(m.fileOf("Add page"));
    expect(await m.prFiles(prB)).toEqual([m.fileOf("Add footer")]);
    expect(await m.record(b.id)).toMatchObject({
      state: "left_to_you",
      sentence,
      last_outcome: "rebuilt_without",
    });
    expect(await m.cards(b.id)).toEqual([
      { title: `"Add footer" was rebuilt without pull request #${prA}`, body: sentence },
    ]);
    // Nothing merges it by itself: the retry pass and the watcher's polls leave it to the person.
    await m.merge.retryWaiting();
    await m.poll();
    await m.merge.retryWaiting();
    await m.host.settle();
    expect((await m.pr(b.id)).merged).toBe(false);
    expect(await m.cards(b.id)).toHaveLength(1);
    // Its row says so, with Merge for after the person's look.
    expect((await overviewRow(m, prB))?.merge).toMatchObject({
      canMerge: true,
      sentence,
      first: [],
    });
  });

  it("L3-github-1: a merge the app makes by itself (Merge automatically after review) whose dependency was closed before the watcher read it: the retry rebuilds B first and merges nothing (defence in the merge step)", async () => {
    const m = await chainWorld({ level: 2, mode: "after_review" });
    // A waits for the person (its checks fail); B's checks still run when it is accepted.
    const a = await m.runTask("Add page", {
      afterPr: (pr) => m.check(pr.headSha, "completed", "failure"),
    });
    const b = await m.runTask("Add footer", {
      dependsOn: [a.id],
      afterPr: (pr) => m.check(pr.headSha, "in_progress"),
    });
    const [prA, prB] = [await m.prNumber(a.id), await m.prNumber(b.id)];
    expect(await m.record(b.id)).toMatchObject({ sentence: `#${prB} merges after #${prA}.` });
    // A is closed and B's checks pass; the retry runs before any poll read the close (the
    // watcher's read of #A was cut short, say).
    await m.close(a.id);
    await m.check((await m.pr(b.id)).head.sha, "completed", "success");
    await m.merge.retryWaiting();
    await m.host.settle();
    expect((await m.pr(b.id)).merged).toBe(false);
    expect(await mainFiles(m)).not.toContain(m.fileOf("Add page"));
    expect(await m.prFiles(prB)).toEqual([m.fileOf("Add footer")]);
    const sentence = rebuiltWithout(prB, prA);
    expect(await m.record(b.id)).toMatchObject({
      state: "left_to_you",
      sentence,
      last_outcome: "rebuilt_without",
    });
    expect(await m.cards(b.id)).toEqual([
      { title: `"Add footer" was rebuilt without pull request #${prA}`, body: sentence },
    ]);
    await m.poll();
    await m.merge.retryWaiting();
    expect((await m.pr(b.id)).merged).toBe(false);
    expect(await m.cards(b.id)).toHaveLength(1);
  });

  it("L3-github-1, control: a poll between the close and the press: B was rebuilt without A, and the person's Merge after their look merges B's own file only", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const prB = await m.prNumber(b.id);
    await m.close(a.id);
    await m.poll();
    expect((await m.record(b.id)).last_outcome).toBe("rebuilt_without");
    const answer = await press(m, prB);
    expect(answer).toEqual({ state: "queued", sentence: `Merging #${prB}.`, order: [prB] });
    expect((await m.pr(b.id)).merged).toBe(true);
    const files = await mainFiles(m);
    expect(files).toContain(m.fileOf("Add footer"));
    expect(files).not.toContain(m.fileOf("Add page"));
  });

  it("L3-github-1, sibling: A redone and cancelled after both were accepted, Merge pressed on B before any poll: B is rebuilt without A's work, never merged with it", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const [prA, prB] = [await m.prNumber(a.id), await m.prNumber(b.id)];
    // The person redoes A, then cancels it (A's pull request stays open on GitHub).
    let row = await m.w.store.task.mustGet(a.id);
    await m.w.store.task.reopen(a.id, row.version, "ready", "Redo asked by you", {
      agentId: m.w.alice,
    });
    row = await m.w.store.task.mustGet(a.id);
    await m.w.store.task.transition(a.id, row.version, "cancelled", "you cancelled it", {
      agentId: m.w.alice,
    });
    const answer = await press(m, prB);
    const sentence = rebuiltWithout(prB, prA, "whose task was cancelled");
    expect(answer).toEqual({ state: "refused", sentence, order: [] });
    expect((await m.pr(b.id)).merged).toBe(false);
    expect(await mainFiles(m)).not.toContain(m.fileOf("Add page"));
    expect(await m.prFiles(prB)).toEqual([m.fileOf("Add footer")]);
  });

  it("L3-github-2: the rebuilt-without card closes once B is merged on GitHub (Closed: #B was merged.), its Details give a rebuild's steps (L3-github-7), and a poll after a restart keeps it closed", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const [prA, prB] = [await m.prNumber(a.id), await m.prNumber(b.id)];
    await m.close(a.id);
    await m.poll();
    const [card] = await openViews(m, b.id);
    expect(card?.choices?.map((c) => c.label)).toEqual(["Merge", "Redo"]);
    // L3-github-7: the steps of a rebuild, not those of commits pushed after the review.
    expect(card?.details).toEqual([
      `Look at #${prB} on GitHub: it no longer holds the changes of #${prA}`,
      "Then press Merge here, or Redo to do the task again from main",
    ]);
    // The person merges B on GitHub; the watcher's next poll reads it.
    expect((await m.github.mergePullRequest(REPO, prB)).merged).toBe(true);
    await m.poll();
    expect(await m.record(b.id)).toMatchObject({ state: "merged", last_outcome: "merged_on_host" });
    // Before: the card stayed in Needs you with Merge and Redo, through restarts.
    expect(await openViews(m, b.id)).toEqual([]);
    expect(await answeredLine(m, card?.id ?? "")).toBe(`Closed: #${prB} was merged.`);
  });

  it("L3-github-2: the 'changed after the review' card closes once its pull request is merged on GitHub; a card an earlier version left open for a merged pull request is closed at the next poll", async () => {
    const m = await chainWorld({ level: 2 });
    const t = await m.runTask("Link trips page");
    const pr = await m.prNumber(t.id);
    const branch = (await m.w.store.task.mustGet(t.id)).branch ?? "";
    await pushTo(m, branch, { file: "theirs.txt" });
    await press(m, pr);
    const [card] = await openViews(m, t.id);
    expect(card?.title).toBe('"Link trips page" changed after the review');
    expect(card?.choices?.map((c) => c.label)).toEqual(["I merged it", "Leave it open"]);
    // The person looks at the new commits and merges it on GitHub, as the card says.
    expect((await m.github.mergePullRequest(REPO, pr)).merged).toBe(true);
    await m.poll();
    expect(await m.record(t.id)).toMatchObject({ state: "merged" });
    expect(await openViews(m, t.id)).toEqual([]);
    expect(await answeredLine(m, card?.id ?? "")).toBe(`Closed: #${pr} was merged.`);
    // A card an earlier version left open for a merged pull request is closed by the next poll.
    const stale = await fileLeftOpenRequest(m.w.store, {
      task: await m.w.store.task.mustGet(t.id),
      sessionId: null,
      humanId: m.w.human,
      agentId: m.w.alice,
      outcome: {
        taskId: t.id,
        prUrl: (await m.w.store.task.mustGet(t.id)).pr_url ?? "",
        status: "head_moved",
        reason: "PR left open for you",
        sentence: changedAfterReview(pr),
      },
    });
    await m.poll();
    expect((await m.w.store.humanRequest.mustGet(stale.id)).status).toBe("withdrawn");
  });

  it("L3-github-2: Forerunner's own merge (the Overview's Merge) closes the task's open merge card too", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const prB = await m.prNumber(b.id);
    await m.close(a.id);
    await m.poll();
    const [card] = await openViews(m, b.id);
    expect(card).toBeDefined();
    expect((await press(m, prB)).state).toBe("queued");
    expect((await m.pr(b.id)).merged).toBe(true);
    expect(await openViews(m, b.id)).toEqual([]);
    expect(await answeredLine(m, card?.id ?? "")).toBe(`Closed: #${prB} was merged.`);
  });

  it("L3-github-2: a rebuild card's Merge applied after its pull request was merged on GitHub says it is merged, never 'Merging #N.'", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const prB = await m.prNumber(b.id);
    await m.close(a.id);
    await m.poll();
    const [row] = await m.w.store.humanRequest.list({ task_id: b.id, status: "open" } as never);
    if (!row) throw new Error("no rebuild card");
    const [view] = await requestViews(m.w.store, [row]);
    // The person presses the card's Merge while B is merged on GitHub; the answer is applied
    // after the watcher read the merge.
    await m.w.store.humanRequest.answer(
      row.id,
      row.version,
      view?.choices?.[0]?.label ?? "",
      m.w.human,
    );
    expect((await m.github.mergePullRequest(REPO, prB)).merged).toBe(true);
    await m.poll();
    await syncPrAnswers({
      store: m.w.store,
      clock: m.w.clock,
      humanId: m.w.human,
      agentId: m.w.alice,
      merge: m.merge,
    });
    expect(await answeredLine(m, row.id)).toBe(`#${prB} was merged on GitHub already.`);
  });

  it("L3-github-3: Merge pressed on a pull request whose branch got a commit on GitHub answers with the head-moved sentence at once: nothing merged, the record says head_moved, one card", async () => {
    const m = await chainWorld({ level: 2 });
    const t = await m.runTask("Add page");
    const pr = await m.prNumber(t.id);
    const branch = (await m.w.store.task.mustGet(t.id)).branch ?? "";
    await pushTo(m, branch, { file: "theirs.txt" });
    const answer = await press(m, pr);
    // Before: {"state":"queued","sentence":"Merging #1.","order":[1]}.
    expect(answer).toEqual({ state: "refused", sentence: changedAfterReview(pr), order: [] });
    expect((await m.pr(t.id)).merged).toBe(false);
    expect(await m.record(t.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "head_moved",
      sentence: changedAfterReview(pr),
    });
    expect(await m.cards(t.id)).toEqual([
      { title: '"Add page" changed after the review', body: changedAfterReview(pr) },
    ]);
    expect((await overviewRow(m, pr))?.merge).toMatchObject({
      canMerge: false,
      sentence: changedAfterReview(pr),
    });
  });

  it("L3-github-3, counter-case: a head that keeps the reviewed change (main merged into the branch, GitHub's Update branch) is merged on the press, with no refusal", async () => {
    const m = await chainWorld({ level: 2 });
    const t = await m.runTask("Add page");
    const pr = await m.prNumber(t.id);
    const branch = (await m.w.store.task.mustGet(t.id)).branch ?? "";
    await m.host.seedCommit(FULL, { "NOTES.md": "# notes\n" }, "Notes on main", "main");
    await pushTo(m, branch, { mergeMain: true });
    expect((await m.pr(t.id)).head.sha).not.toBe((await m.record(t.id)).reviewed_head_sha);
    const answer = await press(m, pr);
    expect(answer).toEqual({ state: "queued", sentence: `Merging #${pr}.`, order: [pr] });
    expect((await m.pr(t.id)).merged).toBe(true);
    expect(await mainFiles(m)).toContain(m.fileOf("Add page"));
  });

  // Review of fix/l3-merge (blocking): the press's branch check rebuilt B onto main and moved
  // its record to the rebuilt head, then the head check compared that head with the listing read
  // before the rebuild, took the rebuild's own push for a commit pushed after the review, and
  // refused the press with "changed after the review" (record head_moved, no Merge for good, a
  // card about commits nobody pushed). At the base the same press merged B.
  for (const method of ["squash", "rebase"] as const)
    it(`L3-github-3 fix-up: A ${method}-merged on GitHub, then Merge pressed on B before any poll: the press's check rebuilds B onto main and B is merged, never refused as changed after the review`, async () => {
      const m = await chainWorld({ level: 2 });
      const a = await m.runTask("Add page");
      const b = await m.runTask("Add footer", { dependsOn: [a.id] });
      const [prA, prB] = [await m.prNumber(a.id), await m.prNumber(b.id)];
      const reviewed = await m.record(b.id);
      await m.github.mergePullRequest(REPO, prA, { method });
      const answer = await press(m, prB);
      // Before the fix-up: {"state":"refused","sentence":"#2 changed after the review: ..."}.
      expect(answer).toEqual({ state: "queued", sentence: `Merging #${prB}.`, order: [prB] });
      expect((await m.pr(b.id)).merged).toBe(true);
      const files = await mainFiles(m);
      expect(files).toContain(m.fileOf("Add page"));
      expect(files).toContain(m.fileOf("Add footer"));
      // B was merged as rebuilt onto main: A's change is on main once (its own merge).
      expect(
        (await m.hostGit("log", "--format=%H", "main", "--", m.fileOf("Add page"))).split("\n"),
      ).toHaveLength(1);
      const record = await m.record(b.id);
      expect(record).toMatchObject({ state: "merged", own_change_id: reviewed.own_change_id });
      expect(record.last_outcome).not.toBe("head_moved");
      expect(record.reviewed_head_sha).not.toBe(reviewed.reviewed_head_sha);
      expect(await m.cards(b.id)).toEqual([]);
      expect((await m.w.store.task.mustGet(b.id)).reason).not.toContain("not the reviewed commit");
    });

  it("L3-github-3 fix-up, chain of three: A squash-merged, Merge pressed on C (waits for B, which waits for A) before any poll: B and C are rebuilt onto main by the press's check and merge in order", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const c = await m.runTask("Add notes", { dependsOn: [b.id] });
    const [prA, prB, prC] = [
      await m.prNumber(a.id),
      await m.prNumber(b.id),
      await m.prNumber(c.id),
    ];
    await m.github.mergePullRequest(REPO, prA, { method: "squash" });
    const answer = await press(m, prC);
    expect(answer).toEqual({
      state: "queued",
      sentence: `Merging #${prB} and #${prC} in order.`,
      order: [prB, prC],
    });
    expect((await m.pr(b.id)).merged).toBe(true);
    expect((await m.pr(c.id)).merged).toBe(true);
    for (const t of [a, b, c])
      expect(
        (await m.hostGit("log", "--format=%H", "main", "--", m.fileOf(t.title))).split("\n"),
      ).toHaveLength(1);
    for (const t of [b, c]) {
      expect((await m.record(t.id)).last_outcome).not.toBe("head_moved");
      expect(await m.cards(t.id)).toEqual([]);
    }
  });

  it("L3-github-3 fix-up, sibling: a commit pushed to B's branch on GitHub and A squash-merged, Merge pressed on B before any poll: refused at once as changed after the review, nothing merged, one card", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const [prA, prB] = [await m.prNumber(a.id), await m.prNumber(b.id)];
    const reviewed = await m.record(b.id);
    await pushTo(m, (await m.w.store.task.mustGet(b.id)).branch ?? "", { file: "theirs.txt" });
    await m.github.mergePullRequest(REPO, prA, { method: "squash" });
    const answer = await press(m, prB);
    expect(answer).toEqual({ state: "refused", sentence: changedAfterReview(prB), order: [] });
    expect((await m.pr(b.id)).merged).toBe(false);
    expect(await mainFiles(m)).not.toContain("theirs.txt");
    expect(await m.record(b.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "head_moved",
      sentence: changedAfterReview(prB),
      reviewed_head_sha: reviewed.reviewed_head_sha,
    });
    expect(await m.cards(b.id)).toEqual([
      { title: '"Add footer" changed after the review', body: changedAfterReview(prB) },
    ]);
  });

  it("L3-github-3 fix-up, sibling: the press's head check reads the pull request again, so a listing from before a rebuild Forerunner pushed itself (the watcher's poll between the press's read and its check) is no head move", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const [prA, prB] = [await m.prNumber(a.id), await m.prNumber(b.id)];
    // The head the press's read listed, a moment before the watcher's poll rebuilt B.
    const listed = (await m.pr(b.id)).head.sha;
    await m.github.mergePullRequest(REPO, prA, { method: "squash" });
    await m.poll();
    const rebuilt = await m.record(b.id);
    expect(rebuilt.reviewed_head_sha).not.toBe(listed);
    expect(rebuilt.reviewed_head_sha).toBe((await m.pr(b.id)).head.sha);
    const task = await m.w.store.task.mustGet(b.id);
    // Before: "#2 changed after the review: ...", the record head_moved and one card.
    expect(await m.merge.headMovedNow(task, listed)).toBeNull();
    expect(await m.record(b.id)).toMatchObject({
      state: rebuilt.state,
      last_outcome: rebuilt.last_outcome,
      reviewed_head_sha: rebuilt.reviewed_head_sha,
    });
    expect(await m.cards(b.id)).toEqual([]);
    expect(await press(m, prB)).toEqual({
      state: "queued",
      sentence: `Merging #${prB}.`,
      order: [prB],
    });
    expect((await m.pr(b.id)).merged).toBe(true);
  });
});

describe("l4-github-merge, run L4", { timeout: 240_000 }, () => {
  type ChainWorld = Awaited<ReturnType<typeof chainWorld>>;
  const changedAfterReview = (pr: number) =>
    `#${pr} changed after the review: look at the new commits, then merge it yourself on GitHub, or redo the task from its row in Tasks.`;
  /**
   * The Overview's Merge, as compose wires it: the merge step itself, answered at once, and a
   * pull request the chain builds on found closed settled on the press (L4-github-124 (a)).
   */
  async function press(m: ChainWorld, n: number) {
    const project = await m.w.store.project.mustGet(m.w.project);
    const prs = new ProjectPullRequests({
      store: m.w.store,
      host: m.github,
      merge: m.merge,
      closedAtPress: (task, info) => m.dependents.closedAtPress(task, info),
    });
    const answer = await prs.merge(project, n, m.w.human);
    await prs.idle();
    await m.host.settle();
    return answer;
  }
  async function overviewRow(m: ChainWorld, n: number) {
    const project = await m.w.store.project.mustGet(m.w.project);
    const view = await new ProjectPullRequests({ store: m.w.store, host: m.github }).view(project);
    return view.waiting.find((r) => r.number === n);
  }
  const mainFiles = (m: ChainWorld) => m.hostGit("ls-tree", "-r", "--name-only", "main");
  /** The Tasks row's words of a task (GET /projects/:id/tasks reads `taskDisplay`). */
  async function rowOf(m: ChainWorld, taskId: string) {
    const tasks = await m.w.store.task.list({ project_id: m.w.project } as never);
    const ctx = await loadTaskDisplayContext(m.w.store, tasks, true);
    const t = tasks.find((x) => x.id === taskId);
    if (!t) throw new Error("no task");
    return taskDisplay(t, ctx);
  }
  async function openViews(m: ChainWorld, taskId: string) {
    const rows = await m.w.store.humanRequest.list({ task_id: taskId, status: "open" } as never);
    return requestViews(m.w.store, rows);
  }
  async function answeredLine(m: ChainWorld, id: string) {
    const [view] = await requestViews(m.w.store, [await m.w.store.humanRequest.mustGet(id)]);
    return view?.outcome;
  }
  /** A commit someone pushes to `branch` on GitHub (through its git endpoint). */
  async function pushTo(m: ChainWorld, branch: string, file: string): Promise<void> {
    const dir = mkdtempSync(join(tmpdir(), "fr-l4-push-"));
    try {
      const auth = `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${m.token}`).toString("base64")}`;
      const g = (args: string[]) =>
        run([
          "git",
          "-C",
          dir,
          "-c",
          "user.name=Pat",
          "-c",
          "user.email=pat@example.test",
          "-c",
          `http.extraheader=${auth}`,
          ...args,
        ]);
      await run([
        "git",
        "-c",
        `http.extraheader=${auth}`,
        "clone",
        "-q",
        "--branch",
        branch,
        m.host.cloneUrl(FULL),
        dir,
      ]);
      writeFileSync(join(dir, file), "pushed on GitHub after the review\n");
      await g(["add", file]);
      await g(["commit", "-q", "-m", `Add ${file}`]);
      await g(["push", "-q", "origin", `HEAD:${branch}`]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  /** The person's answer on a card, with the option string the Inbox shows. */
  async function answer(m: ChainWorld, id: string, label: string) {
    const row = await m.w.store.humanRequest.mustGet(id);
    const [view] = await requestViews(m.w.store, [row]);
    const option = view?.choices?.find((c) => c.label === label)?.label;
    if (!option) throw new Error(`no option ${label}: ${JSON.stringify(view?.choices)}`);
    await m.w.store.humanRequest.answer(row.id, row.version, option, m.w.human);
  }
  function takeOutOf(m: ChainWorld) {
    return new TaskTakeOut({
      store: m.w.store,
      host: m.github,
      git: m.executor,
      humanId: m.w.human,
      agentId: m.w.alice,
    });
  }
  const sync = (m: ChainWorld) =>
    syncPrAnswers({
      store: m.w.store,
      clock: m.w.clock,
      humanId: m.w.human,
      agentId: m.w.alice,
      merge: m.merge,
      takeOut: takeOutOf(m),
    });
  /**
   * The daemon started again on the same store and folders: a new merge step, dependent-branches
   * service and watcher, wired as compose wires them (as in "w15-tail, wave 15 run B").
   */
  function restarted(m: ChainWorld) {
    const w = m.w;
    const audit = new MemoryAudit();
    const hooks = new EnforcementHooks({
      tokens: w.tokens,
      caps: new AllowAllCaps(),
      secrets: new NoSecrets(),
      kill: w.kill,
      clock: w.clock,
      ledger: new MemoryLedger(),
      audit,
      approvals: new AutoApprove("approved"),
    });
    const executor = new PrTaskExecutor({
      store: w.store,
      clock: w.clock,
      host: m.github,
      inner: doneExecutor(w),
      repoFor: async () => ({ clone: m.host.cloneUrl(FULL), repo: REPO, base: "main" }),
      worktreeRoot: m.worktreeRoot,
      token: m.token,
      identity,
    });
    const merge = new ReviewedPrMerge({
      store: w.store,
      clock: w.clock,
      tokens: w.tokens,
      hooks,
      audit,
      host: m.github,
      worktreeRoot: m.worktreeRoot,
      token: m.token,
      identity,
      agentIds: [w.alice],
      allowedDomains: ["127.0.0.1"],
      stopped: (agentId) => w.kill.isFrozen({ agentId }),
      checksWaitMs: 0,
    });
    const dependents = new DependentBranches({ store: w.store, clock: w.clock, merge, executor });
    merge.onMerged((e) => dependents.dependencyMerged(e));
    merge.checkBranchesWith((task, o) => dependents.checkBeforeMerge(task, o));
    const watcher = new GitHostWatcher({
      store: w.store,
      clock: w.clock,
      host: m.github,
      agentIds: [w.alice],
      humanId: w.human,
      retryMerges: () => merge.retryWaiting(),
      onPullRequestState: (pr, info) => dependents.pullRequestState(pr, info),
      repositoryProjects: async () => [{ projectId: w.project, repo: REPO }],
      onDefaultBranchHead: (p) => dependents.sweep(p.projectId),
    });
    return {
      dependents,
      async poll() {
        const r = await watcher.pollOnce();
        await m.host.settle();
        return r;
      },
    };
  }
  /** What the watcher reports for one task's pull request, read from the fake GitHub now. */
  async function report(
    m: ChainWorld,
    dependents: Pick<DependentBranches, "pullRequestState">,
    taskId: string,
  ) {
    const t = await m.w.store.task.mustGet(taskId);
    const n = await m.prNumber(taskId);
    await dependents.pullRequestState(
      {
        agentId: m.w.alice,
        projectId: m.w.project,
        taskId,
        repo: REPO,
        number: n,
        url: t.pr_url ?? "",
      },
      await m.github.getPullRequest(REPO, n),
    );
    await m.host.settle();
  }
  /** A, then B building on A; A closed on GitHub and B merged there (B holds A's change). */
  async function closedThenMergedThrough(m: ChainWorld) {
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const [prA, prB] = [await m.prNumber(a.id), await m.prNumber(b.id)];
    await m.close(a.id);
    expect((await m.github.mergePullRequest(REPO, prB)).merged).toBe(true);
    await m.host.settle();
    // GitHub's main holds both changes: A's came in through #B's merge commit.
    const files = await mainFiles(m);
    expect(files).toContain(m.fileOf("Add page"));
    expect(files).toContain(m.fileOf("Add footer"));
    return { a, b, prA, prB };
  }
  async function expectMergedThrough(
    m: ChainWorld,
    o: { a: TaskRow; prA: number; prB: number },
  ): Promise<string> {
    const sentence = `#${o.prA} was closed, but its change reached main through #${o.prB}.`;
    // Before: left_to_you, "closed", "#1 was closed without merging.", and no card.
    expect(await m.record(o.a.id)).toMatchObject({
      state: "merged",
      last_outcome: "merged_through",
      sentence,
    });
    const row = await rowOf(m, o.a.id);
    expect(row.label).toBe(`Merged through #${o.prB}`);
    expect(row.detail).toBe(sentence);
    expect(row.takeOut?.state).toBe("offered");
    const cards = await openViews(m, o.a.id);
    expect(cards.map((c) => c.title)).toEqual([
      `"Add page" reached main through pull request #${o.prB}`,
    ]);
    expect(cards[0]?.body).toBe(sentence);
    expect(cards[0]?.choices?.map((c) => c.label)).toEqual(["Take this work out", "Keep it"]);
    expect(cards[0]?.choices?.map((c) => c.explain)).toEqual([
      `Opens a pull request that takes only the change of #${o.prA} out of main; nothing changes until you merge it.`,
      `Closes this card; main keeps the change of #${o.prA}.`,
    ]);
    return cards[0]?.id ?? "";
  }

  it("L4-github-112: A closed on GitHub, then B (which holds A's change) merged there, one poll: A reads merged through #B with one card (Take this work out, Keep it); its Take this work out opens one pull request that takes out A's change only; nothing was written to GitHub before the press", async () => {
    const m = await chainWorld({ level: 2 });
    const o = await closedThenMergedThrough(m);
    const pullsBefore = (await m.github.listPullRequests(REPO, { state: "all" })).length;
    await m.poll();
    const cardId = await expectMergedThrough(m, o);
    expect(await m.record(o.b.id)).toMatchObject({ state: "merged" });
    // Nothing was written to GitHub by the poll: no pull request opened, A stays closed.
    expect((await m.github.listPullRequests(REPO, { state: "all" })).length).toBe(pullsBefore);
    expect((await m.pr(o.a.id)).state).toBe("closed");
    // The person presses Take this work out.
    await answer(m, cardId, "Take this work out");
    await sync(m);
    await m.host.settle();
    const opened = (await m.github.listPullRequests(REPO, { state: "open" })).filter((p) =>
      p.title.startsWith("Take out:"),
    );
    expect(opened.map((p) => p.title)).toEqual(["Take out: Add page"]);
    const takeOut = opened[0];
    expect(takeOut?.body).toContain(
      `(#${o.prA}, closed, its change merged through #${o.prB}): it reverts that change`,
    );
    expect(await answeredLine(m, cardId)).toMatch(new RegExp(`#${takeOut?.number}`));
    // Its branch takes out A's file and keeps B's.
    const onBranch = await m.hostGit("ls-tree", "-r", "--name-only", takeOut?.head.ref ?? "");
    expect(onBranch).not.toContain(m.fileOf("Add page"));
    expect(onBranch).toContain(m.fileOf("Add footer"));
    expect(await openViews(m, o.a.id)).toEqual([]);
    expect((await rowOf(m, o.a.id)).label).toBe(
      `Taken out in #${takeOut?.number} (waiting for you to merge)`,
    );
  });

  it("L4-github-112: the watcher reads B's merge before A's close: the same record, row and one card", async () => {
    const m = await chainWorld({ level: 2 });
    const o = await closedThenMergedThrough(m);
    await report(m, m.dependents, o.b.id);
    await report(m, m.dependents, o.a.id);
    await expectMergedThrough(m, o);
    // A poll after it files no second card.
    await m.poll();
    await expectMergedThrough(m, o);
    expect(await m.record(o.a.id)).toMatchObject({
      merge_sha: (await m.pr(o.b.id)).mergeCommitSha,
    });
  });

  it("L4-github-112: A's close read first (B still open), then B merged on GitHub and read by a daemon started again: A reads merged through #B with #B's merge commit; Keep it keeps it", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const [prA, prB] = [await m.prNumber(a.id), await m.prNumber(b.id)];
    await m.close(a.id);
    // A's close is read while B is open; B's branch is held busy so it is not rebuilt yet.
    let release!: () => void;
    const held = new Promise<void>((r) => {
      release = r;
    });
    const lock = inWorktree(join(m.worktreeRoot, safeSegment(b.id)), () => held);
    await report(m, m.dependents, a.id);
    release();
    await lock;
    expect(await m.record(a.id)).toMatchObject({ state: "left_to_you", last_outcome: "closed" });
    // The person merges B on GitHub as it was reviewed (holding A); the daemon starts again.
    const again = restarted(m);
    expect((await m.github.mergePullRequest(REPO, prB)).merged).toBe(true);
    await m.host.settle();
    await report(m, again.dependents, b.id);
    const cardId = await expectMergedThrough(m, { a, prA, prB });
    expect(await m.record(a.id)).toMatchObject({
      merge_sha: (await m.pr(b.id)).mergeCommitSha,
    });
    await again.poll();
    expect(await openViews(m, a.id)).toHaveLength(1);
    await answer(m, cardId, "Keep it");
    await sync(m);
    expect(await answeredLine(m, cardId)).toBe(`Kept: the change of #${prA} stays on main.`);
    expect(await mainFiles(m)).toContain(m.fileOf("Add page"));
  });

  it("L4-github-117: a 'changed after the review' card closes once its pull request is closed on GitHub (Closed: #N was closed on GitHub.); a card an earlier version left open closes at the next poll, also after a restart", async () => {
    const m = await chainWorld({ level: 2 });
    const t = await m.runTask("Link trips page");
    const pr = await m.prNumber(t.id);
    await pushTo(m, (await m.w.store.task.mustGet(t.id)).branch ?? "", "theirs.txt");
    await m.host.settle();
    expect((await press(m, pr)).state).toBe("refused");
    const [card] = await openViews(m, t.id);
    expect(card?.choices?.map((c) => c.label)).toEqual(["I merged it", "Leave it open"]);
    await m.close(t.id);
    await m.poll();
    // Before: the card stayed in Needs you with "I merged it" for a pull request closed on GitHub.
    expect(await openViews(m, t.id)).toEqual([]);
    expect(await answeredLine(m, card?.id ?? "")).toBe(`Closed: #${pr} was closed on GitHub.`);
    expect((await rowOf(m, t.id)).label).toBe("Accepted · pull request closed");
    const stale = await fileLeftOpenRequest(m.w.store, {
      task: await m.w.store.task.mustGet(t.id),
      sessionId: null,
      humanId: m.w.human,
      agentId: m.w.alice,
      outcome: {
        taskId: t.id,
        prUrl: (await m.w.store.task.mustGet(t.id)).pr_url ?? "",
        status: "head_moved",
        reason: "PR left open for you",
        sentence: changedAfterReview(pr),
      },
    });
    await restarted(m).poll();
    expect((await m.w.store.humanRequest.mustGet(stale.id)).status).toBe("withdrawn");
    expect(await answeredLine(m, stale.id)).toBe(`Closed: #${pr} was closed on GitHub.`);
  });

  it("L4-chat-110: a cancelled task's pull request closed on GitHub is read by the watcher and recorded as closed: the chat's facts say 'Closed without merging', never 'Left open on GitHub'; it is read once", async () => {
    const m = await chainWorld({ level: 2 });
    const t = await m.runTask("Add page");
    let row = await m.w.store.task.mustGet(t.id);
    await m.w.store.task.reopen(t.id, row.version, "ready", "Redo asked by you", {
      agentId: m.w.alice,
    });
    row = await m.w.store.task.mustGet(t.id);
    await m.w.store.task.transition(t.id, row.version, "cancelled", "you cancelled it", {
      agentId: m.w.alice,
    });
    const project = await m.w.store.project.mustGet(m.w.project);
    const before = await repositoryFacts(m.w.store, project);
    expect(before?.cancelled?.map((p) => p.title)).toEqual(["Add page"]);
    expect(before?.closed).toEqual([]);
    await m.close(t.id);
    await m.poll();
    const after = await repositoryFacts(m.w.store, project);
    // Before: still listed as left open (the watcher never read a cancelled task's pull request).
    expect(after?.cancelled).toEqual([]);
    expect(after?.closed.map((p) => p.title)).toEqual(["Add page"]);
    // What the chat model is told (`# Your files`).
    const told = filesBlock(null, after);
    expect(told).toContain(`Closed without merging: "Add page" ${row.pr_url}`);
    expect(told).not.toContain("Left open on GitHub");
    expect(await m.w.store.mergeRecord.forTask(t.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "closed",
    });
  });

  it("L4-chat-110: a cancelled task's pull request without a merge record gets one that says it was closed, with no Merge", async () => {
    const m = await chainWorld({ level: 2 });
    const t = await m.runTask("Add page");
    const record = await m.record(t.id);
    await m.w.store.mergeRecord.delete(record.id);
    const row = await m.w.store.task.mustGet(t.id);
    await m.w.store.task.reopen(t.id, row.version, "ready", "Redo asked by you", {
      agentId: m.w.alice,
    });
    const ready = await m.w.store.task.mustGet(t.id);
    await m.w.store.task.transition(t.id, ready.version, "cancelled", "you cancelled it", {
      agentId: m.w.alice,
    });
    await m.close(t.id);
    await m.poll();
    expect(await m.w.store.mergeRecord.forTask(t.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "closed",
      sentence: `#${await m.prNumber(t.id)} was closed without merging.`,
    });
    const facts = await repositoryFacts(m.w.store, await m.w.store.project.mustGet(m.w.project));
    expect(facts?.closed.map((p) => p.title)).toEqual(["Add page"]);
  });

  it("L4-github-122: a rebuild card's Merge answered while B was merged on GitHub and before any poll says '#B was merged on GitHub already.', and the record says merged on the host", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const prB = await m.prNumber(b.id);
    await m.close(a.id);
    await m.poll();
    const [card] = await openViews(m, b.id);
    expect(card?.choices?.map((c) => c.label)).toEqual(["Merge", "Redo"]);
    await answer(m, card?.id ?? "", "Merge");
    // B is merged on GitHub, and no poll reads it before the answer is applied.
    expect((await m.github.mergePullRequest(REPO, prB)).merged).toBe(true);
    await sync(m);
    // Before: "Merged #2." and last_outcome "merged" (as if Forerunner had merged it).
    expect(await answeredLine(m, card?.id ?? "")).toBe(`#${prB} was merged on GitHub already.`);
    expect(await m.record(b.id)).toMatchObject({
      state: "merged",
      last_outcome: "merged_on_host",
    });
  });

  it("L4-github-118: a check that failed on GitHub after Forerunner's last look: Merge is refused at once with the merge step's sentence, nothing merges, one card", async () => {
    const m = await chainWorld({ level: 2 });
    const t = await m.runTask("Add page");
    const pr = await m.prNumber(t.id);
    expect((await overviewRow(m, pr))?.merge?.canMerge).toBe(true);
    await m.check((await m.record(t.id)).reviewed_head_sha, "completed", "failure");
    const sentence = `A check failed on #${pr} (ci/test): fix it, or merge it on GitHub.`;
    // Before: {"state":"queued","sentence":"Merging #1.","order":[1]} and the refusal later.
    expect(await press(m, pr)).toEqual({ state: "refused", sentence, order: [] });
    expect((await m.pr(t.id)).merged).toBe(false);
    expect(await m.record(t.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "checks_failed",
      sentence,
    });
    expect(await m.cards(t.id)).toEqual([
      {
        title: `The critic accepted "Add page", but pull request #${pr} was not merged`,
        body: sentence,
      },
    ]);
    expect((await overviewRow(m, pr))?.merge).toMatchObject({ canMerge: false, sentence });
  });

  it("L4-github-118: a pull request that stopped merging cleanly after Forerunner's last look: Merge is refused at once with the conflict sentence, nothing merges, one card", async () => {
    const m = await chainWorld({ level: 2 });
    const t = await m.runTask("Add page");
    const pr = await m.prNumber(t.id);
    await m.host.seedCommit(
      FULL,
      { [m.fileOf("Add page")]: "main's own line\n" },
      "Main changes it",
      "main",
    );
    await m.host.settle();
    const sentence = `#${pr} conflicts with main in ${m.fileOf("Add page")}: resolve the conflict on GitHub, then merge it.`;
    expect(await press(m, pr)).toEqual({ state: "refused", sentence, order: [] });
    expect((await m.pr(t.id)).merged).toBe(false);
    expect(await m.record(t.id)).toMatchObject({ state: "left_to_you", last_outcome: "conflict" });
    expect(await m.cards(t.id)).toHaveLength(1);
  });

  it("L4-creds-22: Merge pressed right after a push, while GitHub's pull request still shows the old head: refused at once as changed after the review (the branch head is read), nothing merged, one card", async () => {
    const m = await chainWorld({ level: 2 });
    const t = await m.runTask("Add page");
    const pr = await m.prNumber(t.id);
    const reviewed = (await m.record(t.id)).reviewed_head_sha;
    m.host.ops.pullHeadLag = 5;
    await pushTo(m, (await m.w.store.task.mustGet(t.id)).branch ?? "", "theirs.txt");
    await m.host.settle();
    // GitHub's pull request has not followed the push yet.
    expect((await m.github.getPullRequest(REPO, pr)).head.sha).toBe(reviewed);
    // Before: {"state":"queued","sentence":"Merging #1.","order":[1]}, refused 1.5 s later.
    expect(await press(m, pr)).toEqual({
      state: "refused",
      sentence: changedAfterReview(pr),
      order: [],
    });
    m.host.ops.pullHeadLag = 0;
    expect((await m.pr(t.id)).merged).toBe(false);
    expect(await mainFiles(m)).not.toContain("theirs.txt");
    expect(await m.record(t.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "head_moved",
      reviewed_head_sha: reviewed,
    });
    expect(await m.cards(t.id)).toEqual([
      { title: '"Add page" changed after the review', body: changedAfterReview(pr) },
    ]);
  });

  it("L4-github-119: B builds on A closed on GitHub, and B's folder is busy at the press: refused with the 'checks first' sentence, nothing merges, the row keeps its Merge", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const prB = await m.prNumber(b.id);
    await m.close(a.id);
    let release!: () => void;
    const held = new Promise<void>((r) => {
      release = r;
    });
    const lock = inWorktree(join(m.worktreeRoot, safeSegment(b.id)), () => held);
    try {
      expect(await press(m, prB)).toEqual({
        state: "refused",
        sentence: `#${prB} is not merged yet: Forerunner first checks what it holds of the work it builds on. Press Merge again in a minute.`,
        order: [],
      });
      expect((await m.pr(b.id)).merged).toBe(false);
      expect((await overviewRow(m, prB))?.merge?.canMerge).toBe(true);
      // fixup-l4-github-merge (L4-github-124 (a)): the press read A closed, so A's row says it
      // even though B's check could not run.
      expect((await rowOf(m, a.id)).label).toBe("Accepted · pull request closed");
    } finally {
      release();
      await lock;
    }
    expect(await mainFiles(m)).not.toContain(m.fileOf("Add page"));
  });

  it("L4-github-124 (a): A closed on GitHub, then Merge pressed on B before any poll: A's Tasks row reads its pull request closed right after the press, with no poll; B is refused as before (L3-github-1); the next poll and a restart keep both", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const [prA, prB] = [await m.prNumber(a.id), await m.prNumber(b.id)];
    const waiting = (await rowOf(m, a.id)).label;
    await m.close(a.id);
    const sentence = `#${prB} was rebuilt without #${prA}, which was closed. It was reviewed with #${prA}'s changes, so it waits for you: look at it, then merge it or redo the task.`;
    expect(await press(m, prB)).toEqual({ state: "refused", sentence, order: [] });
    // Before: A's row still read as it did before the close until the watcher's next poll.
    const closed = `#${prA} was closed without merging.`;
    const expectA = async () => {
      expect(await m.record(a.id)).toMatchObject({
        state: "left_to_you",
        last_outcome: "closed",
        sentence: closed,
      });
      const row = await rowOf(m, a.id);
      expect(row.label).toBe("Accepted · pull request closed");
      expect(row.label).not.toBe(waiting);
      expect(await openViews(m, a.id)).toEqual([]);
    };
    await expectA();
    // B as L3-github-1 has it: rebuilt without A, one card, nothing on main.
    expect((await m.pr(b.id)).merged).toBe(false);
    expect(await m.prFiles(prB)).toEqual([m.fileOf("Add footer")]);
    expect(await m.record(b.id)).toMatchObject({ state: "left_to_you", sentence });
    expect(await openViews(m, b.id)).toHaveLength(1);
    // Nothing more was written to GitHub for A: it stays closed and unmerged.
    expect(await m.pr(a.id)).toMatchObject({ state: "closed", merged: false });
    // The watcher's next poll reads A's close again: nothing changes.
    await m.poll();
    await expectA();
    expect(await openViews(m, b.id)).toHaveLength(1);
    expect((await m.pr(b.id)).merged).toBe(false);
    // The daemon started again: the record is on the store, and its poll keeps it.
    await restarted(m).poll();
    await expectA();
    expect(await openViews(m, b.id)).toHaveLength(1);
    expect(await mainFiles(m)).not.toContain(m.fileOf("Add page"));
  });

  it("L4-github-124 (a), counter-case: a dependency redone after both were accepted keeps its pull request open on GitHub; the press reads it open and leaves its record and row as they were", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const prB = await m.prNumber(b.id);
    const row = await m.w.store.task.mustGet(a.id);
    await m.w.store.task.reopen(a.id, row.version, "ready", "Redo asked by you", {
      agentId: m.w.alice,
    });
    const before = await m.record(a.id);
    expect((await press(m, prB)).state).toBe("refused");
    expect(await m.record(a.id)).toMatchObject({
      state: before.state,
      last_outcome: before.last_outcome,
      sentence: before.sentence,
    });
    expect((await m.pr(a.id)).state).toBe("open");
  });
});

describe("l4-github-carried, run L4", { timeout: 240_000 }, () => {
  type ChainWorld = Awaited<ReturnType<typeof chainWorld>>;
  /** The daemon started again: a new PR executor on the same folders, and its take-out. */
  function takeOutAfterRestart(m: ChainWorld) {
    const executor = new PrTaskExecutor({
      store: m.w.store,
      clock: m.w.clock,
      host: m.github,
      inner: doneExecutor(m.w),
      repoFor: async () => ({ clone: m.host.cloneUrl(FULL), repo: REPO, base: "main" }),
      worktreeRoot: m.worktreeRoot,
      token: m.token,
      identity,
    });
    return new TaskTakeOut({
      store: m.w.store,
      host: m.github,
      git: executor,
      humanId: m.w.human,
      agentId: m.w.alice,
    });
  }
  async function rowOf(m: ChainWorld, taskId: string) {
    const tasks = await m.w.store.task.list({ project_id: m.w.project } as never);
    const ctx = await loadTaskDisplayContext(m.w.store, tasks, true);
    const t = tasks.find((x) => x.id === taskId);
    if (!t) throw new Error("no task");
    return taskDisplay(t, ctx);
  }
  /**
   * A, its pull request closed on GitHub, and then its branch put on main by someone outside
   * Forerunner: with a merge commit of its own (`merge`), or fast-forwarded (`ff`). No pull
   * request of Forerunner's carried it, so the merged-through record names none.
   */
  async function reachedMainByHand(m: ChainWorld, how: "merge" | "ff") {
    const a = await m.runTask("Add page");
    const prA = await m.prNumber(a.id);
    const head = (await m.pr(a.id)).head.sha;
    await m.close(a.id);
    let merge: string | null = null;
    if (how === "merge") {
      const tree = await m.hostGit("rev-parse", `${head}^{tree}`);
      merge = await m.hostGit(
        "-c",
        "user.name=Pat",
        "-c",
        "user.email=pat@example.test",
        "commit-tree",
        tree,
        "-p",
        "main",
        "-p",
        head,
        "-m",
        "Merge the page by hand",
      );
      await m.hostGit("update-ref", "refs/heads/main", merge);
    } else await m.hostGit("update-ref", "refs/heads/main", head);
    await m.poll();
    expect(await m.record(a.id)).toMatchObject({
      state: "merged",
      last_outcome: "merged_through",
      merge_sha: null,
      sentence: `#${prA} was closed, but its change reached main.`,
    });
    expect((await rowOf(m, a.id)).takeOut?.state).toBe("offered");
    return { a, prA, merge };
  }

  it("L4e-left-3: a merged-through change that reached main through no named pull request: Take this work out after a restart reads the merge commit from main's history and opens one pull request that takes A's change out; the record keeps it across another restart", async () => {
    const m = await chainWorld({ level: 2 });
    const { a, prA, merge } = await reachedMainByHand(m, "merge");
    const pullsBefore = (await m.github.listPullRequests(REPO, { state: "all" })).length;
    // Before: refused with "Forerunner is still reading where the change of #1 reached main.
    // Try again in a minute." at every press, for good (nothing ever filled the merge commit in).
    const answer = await takeOutAfterRestart(m).takeOut(a.id);
    await m.host.settle();
    expect(answer.sentence).not.toMatch(/still reading|Try again in a minute/);
    expect(answer.state).toBe("opened");
    const opened = (await m.github.listPullRequests(REPO, { state: "open" })).filter((p) =>
      p.title.startsWith("Take out:"),
    );
    expect(opened.map((p) => p.title)).toEqual(["Take out: Add page"]);
    expect(answer.sentence).toBe(
      `Opened #${opened[0]?.number} to take "Add page" out: merge it to remove the work, or close it to keep the work.`,
    );
    expect(opened[0]?.body).toContain(
      `(#${prA}, closed, its change merged through another): it reverts that change`,
    );
    expect((await m.github.listPullRequests(REPO, { state: "all" })).length).toBe(pullsBefore + 1);
    const onBranch = await m.hostGit("ls-tree", "-r", "--name-only", opened[0]?.head.ref ?? "");
    expect(onBranch).not.toContain(m.fileOf("Add page"));
    expect(onBranch).toContain("README.md");
    // The record is settled: the merge commit read from history, the take-out kept.
    expect(await m.record(a.id)).toMatchObject({
      state: "merged",
      last_outcome: "merged_through",
      merge_sha: merge,
      method: null,
      take_out_pr_number: opened[0]?.number,
      take_out_state: "open",
    });
    // Started again: the row and a second press read the stored record.
    expect((await rowOf(m, a.id)).label).toBe(
      `Taken out in #${opened[0]?.number} (waiting for you to merge)`,
    );
    const again = await takeOutAfterRestart(m).takeOut(a.id);
    expect(again).toMatchObject({
      state: "refused",
      sentence: `"Add page" is being taken out in #${opened[0]?.number}: merge #${opened[0]?.number} to finish it.`,
    });
  });

  it("L4e-left-3: a merged-through change fast-forwarded onto main (no merge commit): Take this work out says in one sentence that it cannot be taken out here and what to do, at every press and after a restart; nothing is pushed or opened", async () => {
    const m = await chainWorld({ level: 2 });
    const { a, prA } = await reachedMainByHand(m, "ff");
    const branchesBefore = await m.hostGit("for-each-ref", "--format=%(refname)", "refs/heads");
    const pullsBefore = (await m.github.listPullRequests(REPO, { state: "all" })).length;
    const sentence = `#${prA}'s change reached main without a merge commit, so Forerunner cannot take it out by itself: undo it by hand, or ask in Chat for a task that does it.`;
    for (let press = 0; press < 2; press++) {
      const answer = await takeOutAfterRestart(m).takeOut(a.id);
      await m.host.settle();
      expect(answer).toMatchObject({ state: "refused", sentence, number: null, url: null });
    }
    expect(sentence).not.toMatch(/Try again/);
    expect(await m.hostGit("for-each-ref", "--format=%(refname)", "refs/heads")).toBe(
      branchesBefore,
    );
    expect((await m.github.listPullRequests(REPO, { state: "all" })).length).toBe(pullsBefore);
    expect(await m.record(a.id)).toMatchObject({ merge_sha: null, take_out_state: null });
  });

  it("L4-github-124 (c): a pull request rebuilt without the closed one it built on is marked rebuilt in the Overview's list (its critic's review read work that is gone), and one that was not rebuilt is not", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const c = await m.runTask("Add rules", { beside: [a.id, b.id] });
    const [prB, prC] = [await m.prNumber(b.id), await m.prNumber(c.id)];
    await m.close(a.id);
    await m.poll();
    expect(await m.record(b.id)).toMatchObject({ last_outcome: "rebuilt_without" });
    const project = await m.w.store.project.mustGet(m.w.project);
    const view = await new ProjectPullRequests({ store: m.w.store, host: m.github }).view(project);
    const rowB = view.waiting.find((r) => r.number === prB);
    const rowC = view.waiting.find((r) => r.number === prC);
    // Before: B was listed with review "critic" and nothing else, so the Overview put it under
    // "Reviewed by the critic" as if that review covered what its branch holds now.
    expect(rowB).toMatchObject({ kind: "task", review: "critic", rebuilt: true });
    expect(rowC?.rebuilt).toBeUndefined();
  });

  it("L4e-left-6: after A was closed and its change reached main through B's merge, the Overview's Last result says so, never 'merged #A and #B'; chat's facts do not list A as merged", async () => {
    const m = await chainWorld({ level: 2 });
    // One session leaves both pull requests for the person.
    const a = await m.w.addTask("Add page");
    const b = await m.w.addTask("Add footer", { depends_on: [a.id] });
    await m.session();
    const [prA, prB] = [await m.prNumber(a.id), await m.prNumber(b.id)];
    await m.close(a.id);
    expect((await m.github.mergePullRequest(REPO, prB)).merged).toBe(true);
    await m.host.settle();
    await m.poll();
    expect(await m.record(a.id)).toMatchObject({ last_outcome: "merged_through" });
    const summary = await projectSummary(m.w.store, m.w.project);
    // Before: ["Since then: merged #1 and #2."].
    expect(summary.lastSession?.since).toEqual([
      `Since then: merged #${prB}. #${prA}'s change reached main through #${prB}.`,
    ]);
    const block = filesBlock(
      null,
      await repositoryFacts(m.w.store, await m.w.store.project.mustGet(m.w.project)),
    );
    const urlA = `/pull/${prA}`;
    const merged = block.split("\n").find((l) => l.startsWith("Merged: ")) ?? "";
    // Before: A's pull request was listed under "Merged:" beside B's.
    expect(merged).toContain(`/pull/${prB}`);
    expect(merged).not.toContain(urlA);
    expect(block).toContain(`Closed, but its change reached main through #${prB}: "Add page"`);
  });
});

describe("f19: Merge on a chain right after main moved (GitHub's 'Base branch was modified')", {
  timeout: 240_000,
}, () => {
  type ChainWorld = Awaited<ReturnType<typeof chainWorld>>;
  const changedAfterReview = /changed after the review/;
  /** The Overview's Merge, as compose wires it: answered at once, the merges in the background. */
  async function press(m: ChainWorld, n: number) {
    const project = await m.w.store.project.mustGet(m.w.project);
    const prs = new ProjectPullRequests({
      store: m.w.store,
      host: m.github,
      merge: m.merge,
      closedAtPress: (task, info) => m.dependents.closedAtPress(task, info),
    });
    const answer = await prs.merge(project, n, m.w.human);
    await prs.idle();
    await m.host.settle();
    return answer;
  }
  async function overviewRow(m: ChainWorld, n: number) {
    const project = await m.w.store.project.mustGet(m.w.project);
    const view = await new ProjectPullRequests({ store: m.w.store, host: m.github }).view(project);
    return view.waiting.find((r) => r.number === n);
  }
  /** The Tasks row's words of a task (GET /projects/:id/tasks reads `taskDisplay`). */
  async function rowOf(m: ChainWorld, taskId: string) {
    const tasks = await m.w.store.task.list({ project_id: m.w.project } as never);
    const ctx = await loadTaskDisplayContext(m.w.store, tasks, true);
    const t = tasks.find((x) => x.id === taskId);
    if (!t) throw new Error("no task");
    return taskDisplay(t, ctx);
  }
  /** GitHub's answers to the merge calls of pull request `n` (its REST log): 200, 405, ... */
  const mergeAnswers = (m: ChainWorld, n: number) =>
    m.host
      .requests()
      .filter((r) => r.method === "PUT" && r.path === `/repos/${FULL}/pulls/${n}/merge`)
      .map((r) => r.status);
  /** Everything the person reads about a task's merge: its record, its row, its cards. */
  async function wordsOf(m: ChainWorld, taskId: string, n: number) {
    const record = await m.record(taskId);
    const row = await rowOf(m, taskId);
    const cards = await m.cards(taskId);
    const overview = await overviewRow(m, n);
    return JSON.stringify({ sentence: record.sentence, row, cards, overview });
  }
  /** Three tasks, each built on the one before (as #66, #67 and #68 were). */
  async function chainOfThree() {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const c = await m.runTask("Add header", { dependsOn: [b.id] });
    const prs = [await m.prNumber(a.id), await m.prNumber(b.id), await m.prNumber(c.id)] as const;
    return { m, a, b, c, prs };
  }

  it("Merge on the last of a chain while GitHub refuses each next merge for a moment after main moved: all three merge in order, each record says merged, nothing says 'changed after the review', no card", async () => {
    const { m, a, b, c, prs } = await chainOfThree();
    const [prA, prB, prC] = prs;
    // As GitHub does right after a merge into main (the real project, 10 Dec: #67 a few seconds
    // after #66): the next merge call of each open pull request on main is refused once with 405
    // "Base branch was modified. Review and try the merge again."
    m.host.ops.baseModifiedRefusals = 1;
    expect(await press(m, prC)).toEqual({
      state: "queued",
      sentence: `Merging #${prA}, #${prB} and #${prC} in order.`,
      order: [prA, prB, prC],
    });
    for (const [t, n] of [
      [a, prA],
      [b, prB],
      [c, prC],
    ] as const)
      expect(await wordsOf(m, t.id, n)).not.toMatch(changedAfterReview);
    for (const t of [a, b, c]) {
      expect(await m.record(t.id)).toMatchObject({ state: "merged", last_outcome: "merged" });
      expect((await m.pr(t.id)).merged).toBe(true);
      expect(await m.cards(t.id)).toEqual([]);
      expect((await rowOf(m, t.id)).label).toBe("Merged");
    }
    // GitHub did refuse B and C once each; Forerunner read them again and merged.
    expect(mergeAnswers(m, prB)).toEqual([405, 200]);
    expect(mergeAnswers(m, prC)).toEqual([405, 200]);
    // In order, merge commits: B's merge commit's first parent is A's, C's is B's.
    const parents = async (sha: string | null) =>
      (await m.hostGit("rev-list", "--parents", "-n", "1", sha ?? "")).split(" ").slice(1);
    const [ra, rb, rc] = [await m.record(a.id), await m.record(b.id), await m.record(c.id)];
    expect((await parents(rb.merge_sha))[0]).toBe(ra.merge_sha);
    expect((await parents(rc.merge_sha))[0]).toBe(rb.merge_sha);
    // The wait was short: a few seconds at most for each.
    expect(m.settleWaits.reduce((s, ms) => s + ms, 0)).toBeLessThanOrEqual(2 * 15_000);
  });

  it("GitHub still refusing after a few tries: the chain stops there with a true sentence and Merge still offered, never 'changed after the review' and no card; the next Merge, once GitHub is done, merges the rest in order", async () => {
    const { m, a, b, c, prs } = await chainOfThree();
    const [, prB, prC] = prs;
    m.host.ops.baseModifiedRefusals = 1_000;
    expect((await press(m, prC)).state).toBe("queued");
    expect((await m.pr(a.id)).merged).toBe(true);
    expect((await m.pr(b.id)).merged).toBe(false);
    expect((await m.pr(c.id)).merged).toBe(false);
    const sentence = `GitHub was still updating #${prB} after a change to main: press Merge on the Overview in a moment.`;
    expect(await m.record(b.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "host_updating",
      sentence,
    });
    // Bounded: a few tries a few seconds apart, then it stops.
    const answers = mergeAnswers(m, prB);
    expect(answers.every((s) => s === 405)).toBe(true);
    expect(answers.length).toBeGreaterThan(1);
    expect(answers.length).toBeLessThanOrEqual(6);
    expect(m.settleWaits.reduce((s, ms) => s + ms, 0)).toBeLessThanOrEqual(15_000);
    expect(mergeAnswers(m, prC)).toEqual([]);
    // The Overview still offers Merge for B and says why it is not merged; the Tasks row too.
    expect((await overviewRow(m, prB))?.merge).toMatchObject({
      state: "left_to_you",
      canMerge: true,
      sentence,
    });
    expect(await rowOf(m, b.id)).toMatchObject({
      label: "Accepted · waiting for you to merge",
      detail: sentence,
    });
    // C waits for B, with B's Merge in front of it.
    expect(await m.record(c.id)).toMatchObject({
      state: "left_to_you",
      sentence: `#${prC} builds on #${prB}, which is not merged yet: merge #${prB} first.`,
    });
    expect((await overviewRow(m, prC))?.merge).toMatchObject({ canMerge: true, first: [prB] });
    for (const [t, n] of [
      [b, prB],
      [c, prC],
    ] as const) {
      expect(await m.cards(t.id)).toEqual([]);
      expect(await wordsOf(m, t.id, n)).not.toMatch(changedAfterReview);
    }
    // GitHub is done: Merge on C again merges B and C, in order.
    m.host.ops.baseModifiedRefusals = 0;
    expect(await press(m, prC)).toEqual({
      state: "queued",
      sentence: `Merging #${prB} and #${prC} in order.`,
      order: [prB, prC],
    });
    for (const t of [b, c]) {
      expect((await m.pr(t.id)).merged).toBe(true);
      expect(await m.record(t.id)).toMatchObject({ state: "merged", sentence: "" });
      expect((await rowOf(m, t.id)).label).toBe("Merged");
    }
  });

  // F25 (real project, step P): a chain that stopped at one pull request said "#M builds on #N,
  // which is not merged yet: merge #N first." of every pull request after it in the merge order,
  // also of one that does not build on #N at all (a sibling the pressed task also builds on).
  it("a chain that stops at one pull request says 'builds on' only of those that build on it (directly or through another not merged); a sibling after it in the order keeps a plain Merge and merges on its own", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const c = await m.runTask("Add header", { dependsOn: [a.id], beside: [b.id] });
    const d = await m.runTask("Add layout", { dependsOn: [b.id, c.id] });
    const e = await m.runTask("Add theme", { dependsOn: [d.id] });
    const [prA, prB, prC, prD, prE] = [
      await m.prNumber(a.id),
      await m.prNumber(b.id),
      await m.prNumber(c.id),
      await m.prNumber(d.id),
      await m.prNumber(e.id),
    ];
    // GitHub refuses every merge after A's moved main: the chain stops at B.
    m.host.ops.baseModifiedRefusals = 1_000;
    expect((await press(m, prE)).order).toEqual([prA, prB, prC, prD, prE]);
    expect((await m.pr(a.id)).merged).toBe(true);
    expect(await m.record(b.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "host_updating",
    });
    // C builds on A (merged), not on B: it waits for the person's Merge like any accepted pull
    // request, and the Overview offers Merge with nothing in front of it and no sentence.
    expect((await m.record(c.id)).sentence).not.toMatch(/builds on/);
    expect(await m.record(c.id)).toMatchObject({
      state: "left_to_you",
      approval: "none",
      sentence: `#${prC} waits for you to merge it: press Merge on the Overview.`,
    });
    expect((await overviewRow(m, prC))?.merge).toEqual({
      state: "left_to_you",
      canMerge: true,
      sentence: null,
      first: [],
    });
    expect(await rowOf(m, c.id)).toMatchObject({ label: "Accepted · waiting for you to merge" });
    expect(JSON.stringify(await rowOf(m, c.id))).not.toMatch(/builds on/);
    // D builds on B directly, E through D (not merged): each says so.
    expect((await m.record(d.id)).sentence).toBe(
      `#${prD} builds on #${prB}, which is not merged yet: merge #${prB} first.`,
    );
    expect((await m.record(e.id)).sentence).toBe(
      `#${prE} builds on #${prB}, which is not merged yet: merge #${prB} first.`,
    );
    for (const t of [c, d, e]) expect(await m.cards(t.id)).toEqual([]);
    // GitHub is done: Merge on C merges C alone; D and E still wait for B.
    m.host.ops.baseModifiedRefusals = 0;
    expect(await press(m, prC)).toEqual({
      state: "queued",
      sentence: `Merging #${prC}.`,
      order: [prC],
    });
    expect((await m.pr(c.id)).merged).toBe(true);
    expect(await m.record(c.id)).toMatchObject({ state: "merged" });
    for (const t of [b, d, e]) expect((await m.pr(t.id)).merged).toBe(false);
    // Merge on E then merges the rest, in order.
    expect((await press(m, prE)).order).toEqual([prB, prD, prE]);
    for (const t of [b, d, e]) expect((await m.pr(t.id)).merged).toBe(true);
  });

  it("a commit pushed to the branch on GitHub between the press and the merge call is still 'changed after the review', at once: nothing merges, no wait, one card, no Merge", async () => {
    const m = await chainWorld({ level: 2 });
    const t = await m.runTask("Add page");
    const pr = await m.prNumber(t.id);
    const reviewed = (await m.record(t.id)).reviewed_head_sha;
    const branch = (await m.w.store.task.mustGet(t.id)).branch ?? "";
    const held = m.hold("mergePullRequest");
    const pressed = press(m, pr);
    await held.reached;
    await m.host.seedCommit(FULL, { "theirs.txt": "pushed on GitHub\n" }, "Their change", branch);
    held.release();
    expect((await pressed).state).toBe("queued");
    expect((await m.pr(t.id)).merged).toBe(false);
    // GitHub refused the reviewed head (409); Forerunner did not wait or try again.
    expect(mergeAnswers(m, pr)).toEqual([409]);
    expect(m.settleWaits).toEqual([]);
    const sentence = `#${pr} changed after the review: look at the new commits, then merge it yourself on GitHub, or redo the task from its row in Tasks.`;
    expect(await m.record(t.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "head_moved",
      reviewed_head_sha: reviewed,
      sentence,
    });
    expect(await m.cards(t.id)).toEqual([
      { title: '"Add page" changed after the review', body: sentence },
    ]);
    expect((await overviewRow(m, pr))?.merge).toMatchObject({ canMerge: false, sentence });
  });

  // Review of the fix: Stop all holds the merges too ("Stop all holds the merges too", S.8). The
  // waits on GitHub made the person's Merge a run of up to 15 s and four more merge calls, and
  // nothing looked at the kill switch after the first: Stop all pressed during a wait still
  // merged the pull request on GitHub.
  it("Stop all pressed while the Merge waits for GitHub: no merge call after it, the pull request is not merged and its row says why, nothing is tried while Stop all holds, and the chain merges in order once sessions are allowed again", async () => {
    const { m, a, b, c, prs } = await chainOfThree();
    const [, prB, prC] = prs;
    m.host.ops.baseModifiedRefusals = 1_000;
    let pressedStop = false;
    m.duringNextSettle(async () => {
      await m.w.kill.stop("all", "Stop all", { by: "stop_all" });
      pressedStop = true;
      // GitHub is done a moment later: only Stop all may hold B now.
      m.host.ops.baseModifiedRefusals = 0;
    });
    expect((await press(m, prC)).state).toBe("queued");
    expect(pressedStop).toBe(true);
    expect((await m.pr(a.id)).merged).toBe(true);
    // B was refused once before Stop all; nothing asked GitHub to merge it, or C, after it.
    expect(mergeAnswers(m, prB)).toEqual([405]);
    expect(mergeAnswers(m, prC)).toEqual([]);
    expect((await m.pr(b.id)).merged).toBe(false);
    expect((await m.pr(c.id)).merged).toBe(false);
    const sentence = `Stop all stopped the merge of #${prB}: it merges once you allow sessions again.`;
    expect(await m.record(b.id)).toMatchObject({ state: "waiting_checks", sentence });
    expect((await overviewRow(m, prB))?.merge).toMatchObject({
      state: "waiting_checks",
      canMerge: false,
      sentence,
    });
    expect(await rowOf(m, b.id)).toMatchObject({
      label: "Accepted · merges once you allow sessions again",
      detail: sentence,
    });
    for (const [t, n] of [
      [b, prB],
      [c, prC],
    ] as const) {
      expect(await m.cards(t.id)).toEqual([]);
      expect(await wordsOf(m, t.id, n)).not.toMatch(changedAfterReview);
    }
    // While Stop all holds, the retry pass tries nothing.
    expect(await m.merge.retryWaiting()).toEqual([]);
    expect(mergeAnswers(m, prB)).toEqual([405]);
    expect((await m.pr(b.id)).merged).toBe(false);
    // Allowed again: the retry pass merges B, then C, in order, each with a merge commit.
    m.w.kill.resume();
    for (let i = 0; i < 3 && !(await m.pr(c.id)).merged; i++) {
      await m.merge.retryWaiting();
      await m.host.settle();
    }
    for (const t of [b, c]) {
      expect((await m.pr(t.id)).merged).toBe(true);
      expect(await m.record(t.id)).toMatchObject({ state: "merged", sentence: "" });
      expect((await rowOf(m, t.id)).label).toBe("Merged");
    }
    expect(mergeAnswers(m, prB)).toEqual([405, 200]);
    const parents = async (sha: string | null) =>
      (await m.hostGit("rev-list", "--parents", "-n", "1", sha ?? "")).split(" ").slice(1);
    const [rb, rc] = [await m.record(b.id), await m.record(c.id)];
    expect((await parents(rc.merge_sha))[0]).toBe(rb.merge_sha);
  });

  // Review of the fix: GitHub's 409 "Head branch was modified" while the branch on GitHub is
  // still at the head being merged is asked again too; nothing tested it.
  it("GitHub answers 409 'Head branch was modified' once while the pull request and its branch are still at the reviewed head: Merge waits a moment and merges it, no card, never 'changed after the review'", async () => {
    const m = await chainWorld({ level: 2 });
    const t = await m.runTask("Add page");
    const pr = await m.prNumber(t.id);
    const reviewed = (await m.record(t.id)).reviewed_head_sha;
    m.host.ops.headModifiedRefusals = 1;
    expect(await press(m, pr)).toEqual({
      state: "queued",
      sentence: `Merging #${pr}.`,
      order: [pr],
    });
    expect(mergeAnswers(m, pr)).toEqual([409, 200]);
    expect(m.settleWaits).toEqual([1000]);
    expect((await m.pr(t.id)).merged).toBe(true);
    expect(await m.record(t.id)).toMatchObject({
      state: "merged",
      last_outcome: "merged",
      reviewed_head_sha: reviewed,
    });
    expect(await m.cards(t.id)).toEqual([]);
    expect((await rowOf(m, t.id)).label).toBe("Merged");
    expect(await wordsOf(m, t.id, pr)).not.toMatch(changedAfterReview);
  });

  it("GitHub keeps answering 409 'Head branch was modified' while the pull request and its branch stay at the reviewed head: a few tries, then a true sentence with Merge still offered, no card, never 'changed after the review'; Merge again once GitHub is done merges it", async () => {
    const m = await chainWorld({ level: 2 });
    const t = await m.runTask("Add page");
    const pr = await m.prNumber(t.id);
    const reviewed = (await m.record(t.id)).reviewed_head_sha;
    m.host.ops.headModifiedRefusals = 1_000;
    expect((await press(m, pr)).state).toBe("queued");
    expect((await m.pr(t.id)).merged).toBe(false);
    // Bounded: the first call and one after each wait, 15 s of waits in all.
    expect(mergeAnswers(m, pr)).toEqual([409, 409, 409, 409, 409]);
    expect(m.settleWaits).toEqual([1000, 2000, 4000, 8000]);
    const sentence = `GitHub did not merge #${pr} yet: press Merge on the Overview in a moment, or merge it on GitHub.`;
    expect(await m.record(t.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "host_updating",
      reviewed_head_sha: reviewed,
      sentence,
    });
    expect((await overviewRow(m, pr))?.merge).toMatchObject({
      state: "left_to_you",
      canMerge: true,
      sentence,
    });
    expect(await rowOf(m, t.id)).toMatchObject({
      label: "Accepted · waiting for you to merge",
      detail: sentence,
    });
    expect(await m.cards(t.id)).toEqual([]);
    expect(await wordsOf(m, t.id, pr)).not.toMatch(changedAfterReview);
    m.host.ops.headModifiedRefusals = 0;
    expect(await press(m, pr)).toEqual({
      state: "queued",
      sentence: `Merging #${pr}.`,
      order: [pr],
    });
    expect((await m.pr(t.id)).merged).toBe(true);
    expect(await m.record(t.id)).toMatchObject({ state: "merged", sentence: "" });
  });

  // Review of the fix: GitHub's 405 "Pull Request is not mergeable" comes in the same window
  // (main moved a moment before, GitHub still works mergeability out); it was said as a
  // conflict at once, with a card and no Merge, although GitHub reported no conflict.
  it("Merge on the last of a chain while GitHub answers each next merge 'Pull Request is not mergeable' for a moment after main moved, though it reports no conflict: all three merge in order, no card, nothing says it conflicts", async () => {
    const { m, a, b, c, prs } = await chainOfThree();
    const [prA, prB, prC] = prs;
    m.host.ops.notMergeableRefusals = 1;
    expect(await press(m, prC)).toEqual({
      state: "queued",
      sentence: `Merging #${prA}, #${prB} and #${prC} in order.`,
      order: [prA, prB, prC],
    });
    expect(mergeAnswers(m, prB)).toEqual([405, 200]);
    expect(mergeAnswers(m, prC)).toEqual([405, 200]);
    for (const [t, n] of [
      [a, prA],
      [b, prB],
      [c, prC],
    ] as const) {
      expect((await m.pr(t.id)).merged).toBe(true);
      expect(await m.record(t.id)).toMatchObject({ state: "merged", last_outcome: "merged" });
      expect(await m.cards(t.id)).toEqual([]);
      expect(await wordsOf(m, t.id, n)).not.toMatch(/conflicts with|changed after the review/);
    }
  });

  it("GitHub keeps answering 'Pull Request is not mergeable' while it reports no conflict: a few tries, then a true sentence with Merge still offered and no card; once GitHub is done, Merge again merges the rest", async () => {
    const { m, b, c, prs } = await chainOfThree();
    const [, prB, prC] = prs;
    m.host.ops.notMergeableRefusals = 1_000;
    expect((await press(m, prC)).state).toBe("queued");
    expect((await m.pr(b.id)).merged).toBe(false);
    expect(mergeAnswers(m, prB)).toEqual([405, 405, 405, 405, 405]);
    const sentence = `GitHub did not merge #${prB} yet: press Merge on the Overview in a moment, or merge it on GitHub.`;
    expect(await m.record(b.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "host_updating",
      sentence,
    });
    expect((await overviewRow(m, prB))?.merge).toMatchObject({ canMerge: true, sentence });
    for (const [t, n] of [
      [b, prB],
      [c, prC],
    ] as const) {
      expect(await m.cards(t.id)).toEqual([]);
      expect(await wordsOf(m, t.id, n)).not.toMatch(/conflicts with|changed after the review/);
    }
    m.host.ops.notMergeableRefusals = 0;
    expect((await press(m, prC)).order).toEqual([prB, prC]);
    for (const t of [b, c]) expect((await m.pr(t.id)).merged).toBe(true);
  });

  it("a real conflict on main between the press and the merge call is still a conflict, at once: GitHub reports it on the read after its refusal, no wait, its file named, one card, no Merge", async () => {
    const m = await chainWorld({ level: 2 });
    const t = await m.runTask("Add page");
    const pr = await m.prNumber(t.id);
    const file = m.fileOf("Add page");
    const held = m.hold("mergePullRequest");
    const pressed = press(m, pr);
    await held.reached;
    await m.host.seedCommit(FULL, { [file]: "export const v = 'theirs';\n" }, "Their page", "main");
    held.release();
    expect((await pressed).state).toBe("queued");
    expect((await m.pr(t.id)).merged).toBe(false);
    expect(mergeAnswers(m, pr)).toEqual([405]);
    expect(m.settleWaits).toEqual([]);
    const sentence = `#${pr} conflicts with main in ${file}: resolve the conflict on GitHub, then merge it.`;
    expect(await m.record(t.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "conflict",
      sentence,
    });
    expect((await m.cards(t.id)).map((x) => x.body)).toEqual([sentence]);
    expect((await overviewRow(m, pr))?.merge).toMatchObject({ canMerge: false, sentence });
  });

  /** The session log's lines about a task's pull request left open, as the session page words them. */
  const leftOpenLines = (m: ChainWorld, taskId: string) =>
    m.w.events
      .filter((e) => e.type === "pr.left_open" && e.payload.taskId === taskId)
      .map((e) => describeEvent(e.type, e.payload));

  // Review of the fix: the session log line and the record's sentence of a merge GitHub kept
  // refusing said two different things ("GitHub was still updating it" in the log, "GitHub did
  // not merge #N yet ... or merge it on GitHub" on the row), and both said "press Merge again"
  // after a session that merged by itself, where nobody had pressed Merge.
  it("a session merging by itself while GitHub keeps answering 409 'Head branch was modified' at the reviewed head: the session log says the row's own words, the Overview offers Merge, no card; Merge once GitHub is done merges it", async () => {
    const m = await chainWorld({ level: 2, mode: "after_review" });
    m.host.ops.headModifiedRefusals = 1_000;
    const t = await m.runTask("Add page");
    const pr = await m.prNumber(t.id);
    expect((await m.pr(t.id)).merged).toBe(false);
    expect(mergeAnswers(m, pr)).toEqual([409, 409, 409, 409, 409]);
    const sentence = `GitHub did not merge #${pr} yet: press Merge on the Overview in a moment, or merge it on GitHub.`;
    expect(await m.record(t.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "host_updating",
      sentence,
    });
    expect((await overviewRow(m, pr))?.merge).toMatchObject({ canMerge: true, sentence });
    expect(leftOpenLines(m, t.id)).toEqual([sentence]);
    expect(await m.cards(t.id)).toEqual([]);
    m.host.ops.headModifiedRefusals = 0;
    expect((await press(m, pr)).state).toBe("queued");
    expect((await m.pr(t.id)).merged).toBe(true);
  });

  it("a session merging by itself while main moves during its merge call and GitHub keeps answering 'Base branch was modified': the session log says the row's own words, naming main, the Overview offers Merge, no card", async () => {
    const m = await chainWorld({ level: 2, mode: "after_review" });
    m.host.ops.baseModifiedRefusals = 1_000;
    const held = m.hold("mergePullRequest");
    const running = m.runTask("Add page");
    await held.reached;
    await m.host.seedCommit(FULL, { "docs/other.md": "other\n" }, "Other change", "main");
    held.release();
    const t = await running;
    const pr = await m.prNumber(t.id);
    expect((await m.pr(t.id)).merged).toBe(false);
    expect(mergeAnswers(m, pr)).toEqual([405, 405, 405, 405, 405]);
    const sentence = `GitHub was still updating #${pr} after a change to main: press Merge on the Overview in a moment.`;
    expect(await m.record(t.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "host_updating",
      sentence,
    });
    expect((await overviewRow(m, pr))?.merge).toMatchObject({ canMerge: true, sentence });
    expect(leftOpenLines(m, t.id)).toEqual([sentence]);
    expect(await m.cards(t.id)).toEqual([]);
  });

  // Review of the fix: inside a session the waits on GitHub came after the checks wait, which
  // ends one poll before the session's deadline, so with a short poll the last merge calls (up to
  // 15 s later) and their audit rows landed after the session's time was up.
  it("in a session with little time left and a short poll, the waits on GitHub end inside the session's time: no merge call after its deadline, and the row says GitHub did not merge it yet, with Merge offered", async () => {
    const m = await chainWorld({ level: 2, mode: "after_review", checksPollMs: 10 });
    m.host.ops.headModifiedRefusals = 1_000;
    const wallClockMs = 5_000;
    const t = await m.runTask("Add page", { wallClockMs });
    const pr = await m.prNumber(t.id);
    const [session] = await m.w.store.session.list({ project_id: m.w.project } as never, {
      limit: 5,
    });
    const deadline = Date.parse(session?.started_at ?? session?.created_at ?? "") + wallClockMs;
    const calls = m.host
      .requests()
      .filter((r) => r.method === "PUT" && r.path === `/repos/${FULL}/pulls/${pr}/merge`);
    expect(calls.filter((r) => Date.parse(r.at) >= deadline).map((r) => r.at)).toEqual([]);
    expect(calls.map((r) => r.status)).toEqual([409, 409, 409]);
    // 1 s and 2 s fit before the deadline (less one poll); 4 s more would not.
    expect(m.settleWaits).toEqual([1000, 2000]);
    expect((await m.pr(t.id)).merged).toBe(false);
    const sentence = `GitHub did not merge #${pr} yet: press Merge on the Overview in a moment, or merge it on GitHub.`;
    expect(await m.record(t.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "host_updating",
      sentence,
    });
    expect((await overviewRow(m, pr))?.merge).toMatchObject({ canMerge: true, sentence });
    expect(leftOpenLines(m, t.id)).toEqual([sentence]);
    expect(await m.cards(t.id)).toEqual([]);
  });
});
