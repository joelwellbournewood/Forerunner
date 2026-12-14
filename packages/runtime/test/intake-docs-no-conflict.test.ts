import { readdirSync, readFileSync } from "node:fs";
import { docFile, isGuideDoc, STANDARD_DOCS } from "@forerunner/memory";
import { join } from "@forerunner/platform";
import type { TaskStatus } from "@forerunner/state";
import { afterEach, describe, expect, it } from "vitest";
import { detectRole } from "../../../testenv/src/bench/roles.ts";
import { createDaemonApp } from "../src/daemon/server.ts";
import { docsTasksWrite, SPECIALIST_DOCS } from "../src/loop/task-docs.ts";
import type { ScriptedProvider } from "./helpers.ts";
import {
  closeWorlds,
  FULL,
  REGISTRY,
  REPO,
  TESTER_TESTING,
  TESTS_TITLE,
  type World,
  world,
} from "./intake-docs-world.ts";

/**
 * F18 (real project, step P, 10 Dec): the approved plan's docs pull request (#65) drafted
 * docs/testing.md over main's placeholder, and the plan's tests task (#74, the tester, whose
 * instructions say to write docs/testing.md) rewrote the same placeholder on its branch, made
 * from main before #65 was merged. Once the person merged #65, #74 conflicted with main in
 * docs/testing.md: the app had made the conflict itself. The docs pull request now leaves a
 * standard doc that a planned task writes to that task, so the two never touch the same file,
 * whether the docs pull request is merged first, last or never. So does the scaffold's docs pull
 * request that the guide refresh at a session's end opens (the fix's review found it adding
 * docs/testing.md from the template while the tester's pull request was open), and when it
 * updates its open pull request on that pull request's older branch it adds no doc main already
 * has (the recheck found it adding docs/testing.md after the tester's pull request merged). The
 * last block runs every order of the merges and the guide refresh.
 */
afterEach(closeWorlds);

describe("F18: the plan's docs pull request never conflicts with a task of the same plan", {
  timeout: 180_000,
}, () => {
  it("the real project's order: the docs pull request leaves docs/testing.md to the tester's task, the person merges it first, then the tests task's pull request merges with no conflict", async () => {
    const w = await world({ mainHasPlaceholder: true, draftsTesting: true });
    const docsPr = await w.approve();
    // The doc set drafted the rest, and says which doc it left to the task that writes it.
    expect(await w.prFiles(docsPr.number)).not.toContain("docs/testing.md");
    expect(await w.prFiles(docsPr.number)).toEqual(
      expect.arrayContaining(["docs/data.md", "docs/overview.md"]),
    );
    expect(docsPr.body).toContain("Left to the tasks that write them: docs/testing.md");
    // The tests task's branch is made before the person merges the docs.
    const { task, pr } = await w.testsTaskDone();
    expect((await w.press(docsPr.number)).state).toBe("queued");
    expect((await w.github.getPullRequest(REPO, docsPr.number)).merged).toBe(true);
    const pressed = await w.press(pr.number);
    expect(pressed.sentence).not.toMatch(/conflict/);
    expect(pressed.state).toBe("queued");
    const record = await w.rt.store.mergeRecord.forTask(task.id);
    expect(record?.sentence ?? "").not.toMatch(/conflict/);
    expect(record).toMatchObject({ state: "merged", last_outcome: "merged" });
    expect((await w.github.getPullRequest(REPO, pr.number)).merged).toBe(true);
    // Main holds the tester's words, as the next task and the critic read them.
    expect(
      await w.github.getFile(REPO, "docs/testing.md", "main").then((f) => f?.content ?? ""),
    ).toContain("`node --test` from the repository root.");
  });

  it("the other order: the tests task's pull request merged first, then the docs pull request merges with no conflict", async () => {
    const w = await world({ mainHasPlaceholder: true, draftsTesting: true });
    const docsPr = await w.approve();
    const { pr } = await w.testsTaskDone();
    expect((await w.press(pr.number)).state).toBe("queued");
    expect((await w.github.getPullRequest(REPO, pr.number)).merged).toBe(true);
    expect((await w.press(docsPr.number)).state).toBe("queued");
    expect((await w.row(docsPr.number))?.merge?.sentence ?? "").not.toMatch(/conflict/);
    expect((await w.github.getPullRequest(REPO, docsPr.number)).merged).toBe(true);
  });

  it("main without docs/testing.md and a plan that drafts none: the docs pull request does not add the template the tester's task adds, so the two never both add the file", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: false });
    const docsPr = await w.approve();
    expect(await w.prFiles(docsPr.number)).not.toContain("docs/testing.md");
    expect(docsPr.body).not.toMatch(/From the templates:[^\n]*docs\/testing\.md/);
    expect(docsPr.body).toContain("Left to the tasks that write them: docs/testing.md");
    const { task, pr } = await w.testsTaskDone();
    expect((await w.press(docsPr.number)).state).toBe("queued");
    expect((await w.github.getPullRequest(REPO, docsPr.number)).merged).toBe(true);
    const pressed = await w.press(pr.number);
    expect(pressed.sentence).not.toMatch(/conflict/);
    expect(pressed.state).toBe("queued");
    const record = await w.rt.store.mergeRecord.forTask(task.id);
    expect(record?.sentence ?? "").not.toMatch(/conflict/);
    expect(record).toMatchObject({ state: "merged" });
  });

  it("main without docs/testing.md: the guide refresh at a session's end, after the docs pull request merged, opens a docs pull request that does not add docs/testing.md either, so merging it first still leaves the tests task's pull request with no conflict", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: false });
    const docsPr = await w.approve();
    const { task, pr } = await w.testsTaskDone();
    expect((await w.press(docsPr.number)).state).toBe("queued");
    expect((await w.github.getPullRequest(REPO, docsPr.number)).merged).toBe(true);
    // A guide fact changed (the test command): the session's end opens the scaffold's own docs
    // pull request for the guide.
    const refreshed = await w.testScriptOnMainThenSessionEnd();
    expect(refreshed.changed).toBe(true);
    const open = await w.github.listPullRequests(REPO, { state: "open" });
    const scaffold = open.find((p) => p.number !== pr.number);
    if (!scaffold) throw new Error("the guide refresh opened no docs pull request");
    expect(refreshed.prUrl).toBe(scaffold.htmlUrl);
    const files = await w.prFiles(scaffold.number);
    expect(files).toContain("AGENTS.md");
    expect(files).not.toContain("docs/testing.md");
    expect(scaffold.body).toContain("Left to the tasks that write them: docs/testing.md");
    // The person merges Forerunner's docs first, as the Overview invites, then the tests task's.
    expect((await w.press(scaffold.number)).state).toBe("queued");
    expect((await w.github.getPullRequest(REPO, scaffold.number)).merged).toBe(true);
    const pressed = await w.press(pr.number);
    expect(pressed.sentence).not.toMatch(/conflict/);
    expect(pressed.state).toBe("queued");
    const record = await w.rt.store.mergeRecord.forTask(task.id);
    expect(record?.sentence ?? "").not.toMatch(/conflict/);
    expect(record).toMatchObject({ state: "merged" });
  });

  it("main without docs/testing.md: the guide's docs pull request is still open when the tests task's pull request merges; the next guide refresh does not add docs/testing.md to it, so it merges with no conflict", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: false });
    const docsPr = await w.approve();
    const { task, pr } = await w.testsTaskDone();
    expect((await w.press(docsPr.number)).state).toBe("queued");
    // A session end opens the guide's docs pull request while the tests task's is open.
    const first = await w.guideFactOnMainThenSessionEnd();
    const open = await w.github.listPullRequests(REPO, { state: "open" });
    const scaffold = open.find((p) => p.number !== pr.number);
    if (!scaffold) throw new Error("the guide refresh opened no docs pull request");
    expect(first.prUrl).toBe(scaffold.htmlUrl);
    expect(await w.prFiles(scaffold.number)).toEqual(["AGENTS.md"]);
    // The person merges the tests task's pull request first: main now has the tester's doc.
    expect((await w.press(pr.number)).state).toBe("queued");
    expect(await w.rt.store.mergeRecord.forTask(task.id)).toMatchObject({ state: "merged" });
    // Another guide fact changes on main; the next session's end refreshes the open docs pull
    // request in place. It must not add the template of a doc main already has.
    const second = await w.guideFactOnMainThenSessionEnd();
    expect(second.prUrl).toBe(scaffold.htmlUrl);
    expect(await w.prFiles(scaffold.number)).not.toContain("docs/testing.md");
    expect((await w.github.getPullRequest(REPO, scaffold.number)).mergeable).not.toBe(false);
    const pressed = await w.press(scaffold.number);
    expect(pressed.sentence).not.toMatch(/conflict/);
    expect((await w.row(scaffold.number))?.merge?.sentence ?? "").not.toMatch(/conflict/);
    expect((await w.github.getPullRequest(REPO, scaffold.number)).merged).toBe(true);
    expect(
      await w.github.getFile(REPO, "docs/testing.md", "main").then((f) => f?.content ?? null),
    ).toBe(TESTER_TESTING);
  });

  it("a tests task merged without writing docs/testing.md leaves it to nobody: the next guide refresh adds it from the template", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: false });
    const docsPr = await w.approve();
    const { task, pr } = await w.testsTaskDone({ writesTesting: false });
    expect((await w.press(docsPr.number)).state).toBe("queued");
    expect((await w.press(pr.number)).state).toBe("queued");
    expect(await w.rt.store.mergeRecord.forTask(task.id)).toMatchObject({ state: "merged" });
    expect(await w.github.getFile(REPO, "docs/testing.md", "main")).toBeNull();
    const refreshed = await w.testScriptOnMainThenSessionEnd();
    const open = await w.github.listPullRequests(REPO, { state: "open" });
    expect(open).toHaveLength(1);
    expect(refreshed.prUrl).toBe(open[0]?.htmlUrl);
    expect(await w.prFiles(open[0]?.number ?? 0)).toContain("docs/testing.md");
    expect(open[0]?.body).not.toContain("Left to the tasks");
  });
});

/** The plan's docs pull request or the scaffold's: Forerunner's own docs branches. */
const isDocsRef = (ref: string) => /^fr\/(intake-.+-docs|docs-scaffold)/.test(ref);
const REPLACED = (n: number) => `Replaced by #${n}, the project's docs from the approved plan.`;
const CLASH = (n: number) =>
  `#${n} clashes with main: Merge rebuilds Forerunner's docs on the current main and merges them, or closes #${n} if nothing is left to add.`;
/** E (U-107): what the Reject choice says on a repository project's plan card. */
const REJECT_EXPLAIN =
  "Nothing from this plan is written. Forerunner opens a pull request with any standard docs the repository lacks. You can draft a new plan later from the project page.";
const REJECTED =
  "You rejected the plan. Nothing from it was written; you can draft a new plan from the project page.";

/**
 * The person presses Merge on every open pull request, Forerunner's docs first or the tasks'
 * first: each merges, with no conflict said on the press or the row, and nothing is left open.
 */
async function mergeAll(w: World, first: "docs" | "tasks") {
  const open = await w.open();
  const docs = open.filter((p) => isDocsRef(p.head.ref));
  const tasks = open.filter((p) => !isDocsRef(p.head.ref));
  for (const p of first === "docs" ? [...docs, ...tasks] : [...tasks, ...docs]) {
    const at = `Merge on #${p.number} (${p.head.ref})`;
    const pressed = await w.press(p.number);
    expect(pressed.sentence, at).not.toMatch(/conflict|clash/);
    expect((await w.row(p.number))?.merge?.sentence ?? "", `${at}: its row`).not.toMatch(
      /conflict/,
    );
    expect((await w.github.getPullRequest(REPO, p.number)).merged, `${at}: merged`).toBe(true);
  }
  expect(await w.open()).toEqual([]);
}

const testingOnMain = (w: World) =>
  w.github.getFile(REPO, "docs/testing.md", "main").then((f) => f?.content ?? null);

describe("F18 round 3: no docs pull request of Forerunner's conflicts with a task added later, a second plan or main", {
  timeout: 180_000,
}, () => {
  it.each([
    { main: "without docs/testing.md", placeholder: false, first: "docs" },
    { main: "without docs/testing.md", placeholder: false, first: "tasks" },
    { main: "with the placeholder", placeholder: true, first: "docs" },
    { main: "with the placeholder", placeholder: true, first: "tasks" },
  ] as const)(
    "(1) main $main: a tests task added by hand while the plan's docs pull request (which drafted docs/testing.md) is open; its start rebuilds that pull request without the doc, and everything merges ($first first)",
    async ({ placeholder, first }) => {
      const w = await world({ mainHasPlaceholder: placeholder, draftsTesting: true, testers: [] });
      const docsPr = await w.approve();
      // The plan has no tests task, so the plan's docs pull request drafted docs/testing.md.
      expect(await w.prFiles(docsPr.number)).toContain("docs/testing.md");
      // The composed executor runs the task-start step (compose's `prExecutor`).
      expect(
        (w.rt.executor as unknown as { deps: { beforeBranch?: unknown } }).deps.beforeBranch,
      ).toBeTypeOf("function");
      await w.addTask(TESTS_TITLE, "tester");
      await w.runTask(TESTS_TITLE);
      expect(await w.prFiles(docsPr.number)).not.toContain("docs/testing.md");
      expect((await w.comments(docsPr.number)).join("\n")).toContain(
        "Left to the tasks that write them: docs/testing.md",
      );
      expect((await w.github.getPullRequest(REPO, docsPr.number)).mergeable).toBe(true);
      await mergeAll(w, first);
      expect(await testingOnMain(w)).toContain("`node --test` from the repository root.");
    },
  );

  it("(1) after a restart between the approval and the task's start: the start still rebuilds the plan's docs pull request", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: true, testers: [] });
    const docsPr = await w.approve();
    await w.restart();
    await w.addTask(TESTS_TITLE, "tester");
    await w.runTask(TESTS_TITLE);
    expect(await w.prFiles(docsPr.number)).not.toContain("docs/testing.md");
    await mergeAll(w, "tasks");
    expect(await testingOnMain(w)).toBe(TESTER_TESTING);
  });

  it.each(["docs", "tasks"] as const)(
    "(2) Reject, then a tests task added by hand: the Reject choice says a docs pull request opens; the task's start rebuilds it without docs/testing.md, and everything merges (%s first)",
    async (first) => {
      const w = await world({ mainHasPlaceholder: false, draftsTesting: false });
      const rejected = await w.intake("Reject");
      expect(rejected.choices.find((c) => c.label === "Reject")?.explain).toBe(REJECT_EXPLAIN);
      expect(rejected.outcome).toBe(REJECTED);
      const open = await w.open();
      expect(open).toHaveLength(1);
      const scaffold = open[0] as (typeof open)[number];
      expect(await w.prFiles(scaffold.number)).toContain("docs/testing.md");
      await w.addTask(TESTS_TITLE, "tester");
      await w.runTask(TESTS_TITLE);
      expect(await w.prFiles(scaffold.number)).not.toContain("docs/testing.md");
      const said = (await w.comments(scaffold.number)).join("\n");
      expect(said).toContain("Rebuilt on main");
      expect(said).toContain("Left to the tasks that write them: docs/testing.md");
      await mergeAll(w, first);
      expect(await testingOnMain(w)).toBe(TESTER_TESTING);
    },
  );

  it.each(["docs", "tasks"] as const)(
    "Reject, then Draft a new plan, then Approve: the approved plan's docs pull request replaces the one the rejection opened, and everything merges (%s first)",
    async (first) => {
      const w = await world({ mainHasPlaceholder: false, draftsTesting: false, plans: 2 });
      await w.intake("Reject");
      const [scaffold] = await w.open();
      if (!scaffold) throw new Error("the rejection opened no docs pull request");
      await w.draftNewPlan("approve");
      const intake = await w.intakePr();
      if (!intake) throw new Error("the approved plan opened no docs pull request");
      const closed = await w.github.getPullRequest(REPO, scaffold.number);
      expect(closed).toMatchObject({ state: "closed", merged: false });
      expect(await w.comments(scaffold.number)).toContain(REPLACED(intake.number));
      expect((await w.open()).map((p) => p.number)).toEqual([intake.number]);
      await w.testsTaskDone();
      await mergeAll(w, first);
      expect(await testingOnMain(w)).toBe(TESTER_TESTING);
    },
  );

  it("a project made without a brief opened its docs pull request at creation; the plan approved later replaces it, and everything merges", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: false });
    const made = await w.rt.docs.scaffoldProject(await w.rt.store.project.mustGet(w.project.id));
    await w.host.settle();
    const [scaffold] = await w.open();
    if (!scaffold) throw new Error("the creation opened no docs pull request");
    expect(made.prUrl).toBe(scaffold.htmlUrl);
    await w.intake("approve");
    const intake = await w.intakePr();
    if (!intake) throw new Error("the approved plan opened no docs pull request");
    expect(await w.github.getPullRequest(REPO, scaffold.number)).toMatchObject({
      state: "closed",
      merged: false,
    });
    expect(await w.comments(scaffold.number)).toContain(REPLACED(intake.number));
    await w.testsTaskDone();
    await mergeAll(w, "docs");
    expect(await testingOnMain(w)).toBe(TESTER_TESTING);
  });

  it("the person adds docs/testing.md on main while the plan's docs pull request adds it too: the row says Merge rebuilds it, and Merge rebuilds and merges it, keeping the person's file", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: true, testers: [] });
    const docsPr = await w.approve();
    expect(await w.prFiles(docsPr.number)).toContain("docs/testing.md");
    const mine = "# Testing\n\nRun `npm test`.\n";
    await w.host.seedCommit(FULL, { "docs/testing.md": mine }, "Add testing notes");
    await w.host.settle();
    expect((await w.github.getPullRequest(REPO, docsPr.number)).mergeable).toBe(false);
    expect((await w.row(docsPr.number))?.merge).toMatchObject({
      state: "ready",
      canMerge: true,
      sentence: CLASH(docsPr.number),
    });
    const pressed = await w.press(docsPr.number);
    expect(pressed).toEqual({
      state: "queued",
      sentence: `Rebuilt #${docsPr.number} on main; merging it.`,
      order: [docsPr.number],
    });
    expect((await w.github.getPullRequest(REPO, docsPr.number)).merged).toBe(true);
    expect(await testingOnMain(w)).toBe(mine);
    expect((await w.comments(docsPr.number)).join("\n")).toContain("Rebuilt on main");
  });

  it("after a restart, the clash is still said on the row and Merge still rebuilds and merges", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: true, testers: [] });
    const docsPr = await w.approve();
    await w.host.seedCommit(FULL, { "docs/testing.md": "# Testing\n\nMine.\n" }, "Add notes");
    await w.host.settle();
    await w.restart();
    expect((await w.row(docsPr.number))?.merge?.sentence).toBe(CLASH(docsPr.number));
    expect((await w.press(docsPr.number)).sentence).toBe(
      `Rebuilt #${docsPr.number} on main; merging it.`,
    );
    expect((await w.github.getPullRequest(REPO, docsPr.number)).merged).toBe(true);
  });

  it("a docs pull request someone else pushed to is never rebuilt: its row and Merge say what they said before", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: true, testers: [] });
    const docsPr = await w.approve();
    await w.host.seedCommit(FULL, { "docs/notes.md": "# Notes\n" }, "Add notes", docsPr.head.ref);
    await w.host.seedCommit(FULL, { "docs/testing.md": "# Testing\n\nMine.\n" }, "Add notes");
    await w.host.settle();
    const head = (await w.github.getPullRequest(REPO, docsPr.number)).head.sha;
    expect((await w.row(docsPr.number))?.merge?.sentence ?? null).toBeNull();
    expect((await w.press(docsPr.number)).sentence).toBe(
      `Merging #${docsPr.number} as it is on GitHub now.`,
    );
    const after = await w.github.getPullRequest(REPO, docsPr.number);
    expect(after).toMatchObject({ merged: false, state: "open" });
    expect(after.head.sha).toBe(head);
    expect((await w.row(docsPr.number))?.merge?.sentence).toBe(
      `#${docsPr.number} conflicts with main: resolve the conflict on GitHub, then merge it.`,
    );
  });

  it("a docs pull request whose files main now has, all of them, is closed by Merge with one comment, and the press says so", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: false });
    await w.intake("Reject");
    const [scaffold] = await w.open();
    if (!scaffold) throw new Error("the rejection opened no docs pull request");
    // The person copies the docs onto main by hand, with their own docs/testing.md.
    const copy: Record<string, string> = {};
    for (const f of await w.prFiles(scaffold.number))
      copy[f] = (await w.github.getFile(REPO, f, scaffold.head.ref))?.content ?? "";
    copy["docs/testing.md"] = "# Testing\n\nMine.\n";
    await w.host.seedCommit(FULL, copy, "Add the docs by hand");
    await w.host.settle();
    expect((await w.github.getPullRequest(REPO, scaffold.number)).mergeable).toBe(false);
    expect((await w.row(scaffold.number))?.merge?.sentence).toBe(CLASH(scaffold.number));
    expect(await w.press(scaffold.number)).toEqual({
      state: "closed",
      sentence: `Closed #${scaffold.number}: main already has everything it added.`,
      order: [],
    });
    expect(await w.github.getPullRequest(REPO, scaffold.number)).toMatchObject({
      state: "closed",
      merged: false,
    });
    expect(await w.comments(scaffold.number)).toContain(
      "Closed by Forerunner: main already has everything this pull request added.",
    );
  });
});

/**
 * The join of U-105 and U-107 (2026-12-14): the chat is told the docs pull requests the header
 * counts and every one merged with Merge (U-105, `ProjectPullRequests.docsFacts`), and the
 * approved plan's docs pull request now closes the one a rejection opened (U-107, "Replaced by").
 * What the chat model is told, through the daemon's chat route, as the person asks it.
 */
describe("U-105 with U-107: a docs pull request Forerunner closed is never told to the chat as merged", {
  timeout: 180_000,
}, () => {
  /** The person asks in the project's chat; what the chat model was told (its system and turns). */
  async function chatTold(w: World): Promise<string> {
    const { app, token } = createDaemonApp(w.rt);
    const res = await app.request("/chat", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({
        humanId: w.rt.human.id,
        agentId: w.rt.agent.id,
        projectId: w.project.id,
        projectTab: true,
        text: "Which pull requests did we merge, and which are still waiting?",
        source: "text",
      }),
    });
    expect(res.status).toBe(200);
    const call = (w.rt.provider as ScriptedProvider).calls
      .filter((c) => detectRole(c).role === "chat")
      .at(-1);
    if (!call) throw new Error("the chat model was not asked");
    return [
      call.system ?? "",
      ...call.messages.map((m) =>
        typeof m.content === "string" ? m.content : JSON.stringify(m.content),
      ),
    ].join("\n");
  }
  /** The docs pull requests the chat is told wait for Merge, by address. */
  const waitingDocs = (told: string) =>
    /Waiting for your Merge \(the project's docs, no task\): (.*): press Merge on the Overview\./
      .exec(told)?.[1]
      ?.match(/http\S+\/pull\/\d+/g) ?? [];

  it("Reject, then Draft a new plan and Approve: the rejection's docs pull request, closed with Replaced by, is never told as merged; the chat names the docs pull requests the header counts before the Overview lists again, after it, and after a restart", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: false, plans: 2 });
    await w.intake("Reject");
    const [scaffold] = await w.open();
    if (!scaffold) throw new Error("the rejection opened no docs pull request");
    /** The header's docs count and the chat's docs, the same pull requests; none merged. */
    const agree = async (waiting: string[]) => {
      const told = await chatTold(w);
      expect(waitingDocs(told)).toEqual(waiting);
      expect(w.rt.pullRequests.docsWaiting(w.project.id)).toBe(waiting.length);
      expect(told).not.toContain("Merged (the project's docs");
      return told;
    };
    // The Overview lists it: the header counts it and the chat is told it waits.
    await w.viewRoute();
    await agree([scaffold.htmlUrl]);
    await w.draftNewPlan("approve");
    const intake = await w.intakePr();
    if (!intake) throw new Error("the approved plan opened no docs pull request");
    expect(await w.github.getPullRequest(REPO, scaffold.number)).toMatchObject({
      state: "closed",
      merged: false,
    });
    expect(await w.comments(scaffold.number)).toContain(REPLACED(intake.number));
    // Before the Overview lists again: the closed one is gone from both at once (the join's
    // review: they named it as waiting for Merge, with its closed address, until the next
    // listing). The plan's docs pull request is named from that listing, as before.
    await agree([]);
    // The Overview lists again: the closed one is gone from both, never told as merged.
    const view = await w.viewRoute();
    expect(view.waiting.filter((r) => r.kind === "docs").map((r) => r.url)).toEqual([
      intake.htmlUrl,
    ]);
    expect(await agree([intake.htmlUrl])).not.toContain(scaffold.htmlUrl);
    // After a restart, with no listing first: the same.
    await w.restart();
    expect(await agree([intake.htmlUrl])).not.toContain(scaffold.htmlUrl);
  });

  it("Reject, the person puts the rest on main, then a tests task starts: the start closes the rejection's docs pull request with nothing left, and the header and the chat stop naming it at once, before the Overview lists again, after it, and after a restart", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: false });
    await w.intake("Reject");
    const [scaffold] = await w.open();
    if (!scaffold) throw new Error("the rejection opened no docs pull request");
    const agree = async (waiting: string[]) => {
      const told = await chatTold(w);
      expect(waitingDocs(told)).toEqual(waiting);
      expect(w.rt.pullRequests.docsWaiting(w.project.id)).toBe(waiting.length);
      expect(told).not.toContain("Merged (the project's docs");
      return told;
    };
    await w.viewRoute();
    await agree([scaffold.htmlUrl]);
    // Every doc it adds is put on main by hand but docs/testing.md, which a tests task writes.
    const copy: Record<string, string> = {};
    for (const f of await w.prFiles(scaffold.number))
      if (f !== "docs/testing.md")
        copy[f] = (await w.github.getFile(REPO, f, scaffold.head.ref))?.content ?? "";
    await w.host.seedCommit(FULL, copy, "Add the docs by hand");
    await w.host.settle();
    await w.addTask(TESTS_TITLE, "tester");
    await w.runTask(TESTS_TITLE);
    expect(await w.github.getPullRequest(REPO, scaffold.number)).toMatchObject({
      state: "closed",
      merged: false,
    });
    expect(await w.comments(scaffold.number)).toContain(
      "Closed by Forerunner: main has the rest, and docs/testing.md is left to the task that writes it.",
    );
    // Before the Overview lists again: neither names it (before: "Waiting for your Merge (the
    // project's docs, no task): ... <its address>: press Merge on the Overview.").
    expect(await agree([])).not.toContain(scaffold.htmlUrl);
    // The daemon starts again, with no listing first: still neither.
    await w.restart();
    expect(await agree([])).not.toContain(scaffold.htmlUrl);
    const view = await w.viewRoute();
    expect(view.waiting.filter((r) => r.kind === "docs")).toEqual([]);
    expect(await agree([])).not.toContain(scaffold.htmlUrl);
  });
});

describe("F18: which standard docs a plan's tasks write", () => {
  it("each specialist's instructions name exactly the standard docs SPECIALIST_DOCS gives it (the tester: docs/testing.md)", () => {
    const files = STANDARD_DOCS.filter((d) => !isGuideDoc(d)).map((d) => docFile(d));
    const dir = join(REGISTRY, "specialists");
    const named: Record<string, string[]> = {};
    for (const name of readdirSync(dir)) {
      const text = readFileSync(join(dir, name, "specialist.md"), "utf8");
      const docs = files.filter((f) => text.includes(`\`${f}\``));
      if (docs.length) named[name] = docs;
    }
    expect(named).toEqual(SPECIALIST_DOCS);
  });

  it("a task names a doc by its path in its title, outcome or criteria; a longer path, another word or a cancelled task does not", () => {
    const task = (o: Partial<Parameters<typeof docsTasksWrite>[0][number]>) => ({
      title: "A task",
      outcome: "done",
      acceptance_criteria: [],
      specialist: "coder",
      status: "ready" as TaskStatus,
      ...o,
    });
    expect(
      docsTasksWrite([
        task({ title: "Add a short note on the season page to README.md" }),
        task({ acceptance_criteria: ["docs/architecture.md names the two modules."] }),
        task({ title: "Keep kite/README.md short" }),
        task({ outcome: "The runbook is current" }),
        task({ title: "Fill docs/data.md", status: "cancelled" }),
      ]),
    ).toEqual(["README.md", "docs/architecture.md"]);
    expect(docsTasksWrite([task({ specialist: "tester" })])).toEqual(["docs/testing.md"]);
    expect(docsTasksWrite([task({ specialist: null })])).toEqual([]);
  });
});
