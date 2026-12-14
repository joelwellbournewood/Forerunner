import type { JsonObject } from "@forerunner/state";
import { afterEach, describe, expect, it } from "vitest";
import { DOCS_HEADS_KEY } from "../src/loop/task-docs.ts";
import { DOCS_SENDING_KEY, intakeKey } from "../src/session/intake.ts";
import {
  closeWorlds,
  FULL,
  REPO,
  TESTER_TESTING,
  TESTS_TITLE,
  type World,
  world,
} from "./intake-docs-world.ts";

/**
 * F18 round 4 (U-107): Forerunner rebuilds or closes a docs pull request only while the whole
 * branch is its own work. Round 3 recorded the head after every push, also a guide refresh's
 * commit on top of a person's commit on the same branch (the plan's docs pull request, the
 * scaffold's updated in place), so the person's commit counted as Forerunner's and the next
 * rebuild force-pushed over it. And a Merge pressed while GitHub had not worked out the clash yet
 * (its first answer after main moved is "unknown") was left with "resolve the conflict on GitHub"
 * though the app could have rebuilt it.
 */
afterEach(closeWorlds);

const NOTES = "# Notes\n\nThe person's own notes, pushed on GitHub.\n";
const PERSONS_TESTING = "# Testing\n\nRun `npm test`.\n";
const CLASH = (n: number) =>
  `#${n} clashes with main: Merge rebuilds Forerunner's docs on the current main and merges them, or closes #${n} if nothing is left to add.`;
const CONFLICTS = (n: number) =>
  `#${n} conflicts with main: resolve the conflict on GitHub, then merge it.`;
const REBUILT = (n: number) => `Rebuilt #${n} on main; merging it.`;
/**
 * A docs pull request's row after a Merge that found a check still running (F18 round 5). Round
 * 6: said in the past, so it stays true once the check has passed or failed.
 */
const CHECKS_WERE_RUNNING = (n: number) =>
  `#${n} was not merged: its checks were still running. Press Merge again once they pass.`;
/** What Forerunner says on a docs pull request it rebuilt, closed or replaced. */
const REBUILT_OR_CLOSED = /Rebuilt on main|Closed by Forerunner|Replaced by #/;

const head = async (w: World, n: number) => (await w.github.getPullRequest(REPO, n)).head.sha;
const sentenceOf = async (w: World, n: number) => (await w.row(n))?.merge?.sentence ?? null;
const testingOnMain = (w: World) =>
  w.github.getFile(REPO, "docs/testing.md", "main").then((f) => f?.content ?? null);

/** A CI job reports `state` for its check on the pull request's head. */
async function checkState(w: World, n: number, state: "pending" | "success" | "failure") {
  const token = w.host.createToken({ owner: "alice", kind: "classic", scopes: ["repo"] }).token;
  const res = await fetch(`${w.host.baseUrl}/repos/${FULL}/statuses/${await head(w, n)}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "content-type": "application/json",
    },
    body: JSON.stringify({ state, context: "ci/build" }),
  });
  expect(res.status).toBe(201);
}

/** A check still running on the pull request's head (a CI job reports "pending"). */
const checkRunning = (w: World, n: number) => checkState(w, n, "pending");

describe("F18 round 4: a person's commit on a docs branch makes it theirs, also after Forerunner's guide refresh on top", {
  timeout: 180_000,
}, () => {
  it("the plan's docs pull request: the person pushes a file, the status issue switch refreshes the guide there, then a tests task is added and starts; the person's file stays, nothing is rebuilt, the row promises no rebuild", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: true, testers: [] });
    const docsPr = await w.approve();
    await w.personPushes(docsPr.head.ref, { "docs/notes.md": NOTES });
    const said = (await w.comments(docsPr.number)).length;
    await w.statusIssueOff();
    // The refresh reached the pull request: Forerunner's commit on top of the person's, said once.
    expect(await w.comments(docsPr.number)).toHaveLength(said + 1);
    const refreshed = await head(w, docsPr.number);
    await w.addTask(TESTS_TITLE, "tester");
    await w.runTask(TESTS_TITLE);
    expect((await w.github.getPullRequest(REPO, docsPr.number)).state).toBe("open");
    expect(await head(w, docsPr.number)).toBe(refreshed);
    expect(await w.prFiles(docsPr.number)).toContain("docs/notes.md");
    expect((await w.comments(docsPr.number)).join("\n")).not.toMatch(REBUILT_OR_CLOSED);
    expect(await sentenceOf(w, docsPr.number)).toBeNull();
  });

  it("the plan's docs pull request: the person pushes a file, the switch refreshes the guide, the person adds docs/testing.md on main; the row promises no rebuild and Merge keeps the person's commit", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: true, testers: [] });
    const docsPr = await w.approve();
    await w.personPushes(docsPr.head.ref, { "docs/notes.md": NOTES });
    await w.statusIssueOff();
    await w.host.seedCommit(FULL, { "docs/testing.md": PERSONS_TESTING }, "Add testing notes");
    await w.host.settle();
    const before = await head(w, docsPr.number);
    expect(await sentenceOf(w, docsPr.number)).toBeNull();
    expect((await w.press(docsPr.number)).sentence).toBe(
      `Merging #${docsPr.number} as it is on GitHub now.`,
    );
    expect(await w.github.getPullRequest(REPO, docsPr.number)).toMatchObject({
      state: "open",
      merged: false,
    });
    expect(await head(w, docsPr.number)).toBe(before);
    expect(await w.prFiles(docsPr.number)).toContain("docs/notes.md");
    expect(await sentenceOf(w, docsPr.number)).toBe(CONFLICTS(docsPr.number));
  });

  it("the rejection's docs pull request: the person pushes a file, the switch refreshes the guide there, then a tests task added by hand starts; the person's file stays and nothing is rebuilt", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: false });
    await w.intake("Reject");
    const [scaffold] = await w.open();
    if (!scaffold) throw new Error("the rejection opened no docs pull request");
    await w.personPushes(scaffold.head.ref, { "docs/notes.md": NOTES });
    const said = (await w.comments(scaffold.number)).length;
    await w.statusIssueOff();
    expect(await w.comments(scaffold.number)).toHaveLength(said + 1);
    const refreshed = await head(w, scaffold.number);
    await w.addTask(TESTS_TITLE, "tester");
    await w.runTask(TESTS_TITLE);
    expect((await w.github.getPullRequest(REPO, scaffold.number)).state).toBe("open");
    expect(await head(w, scaffold.number)).toBe(refreshed);
    expect(await w.prFiles(scaffold.number)).toContain("docs/notes.md");
    expect((await w.comments(scaffold.number)).join("\n")).not.toMatch(REBUILT_OR_CLOSED);
  });

  it("the rejection's docs pull request: the person pushes a file, the switch refreshes the guide, the person adds docs/testing.md on main; Merge rebuilds nothing and keeps the person's commit", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: false });
    await w.intake("Reject");
    const [scaffold] = await w.open();
    if (!scaffold) throw new Error("the rejection opened no docs pull request");
    expect(await w.prFiles(scaffold.number)).toContain("docs/testing.md");
    await w.personPushes(scaffold.head.ref, { "docs/notes.md": NOTES });
    await w.statusIssueOff();
    await w.host.seedCommit(FULL, { "docs/testing.md": PERSONS_TESTING }, "Add testing notes");
    await w.host.settle();
    const before = await head(w, scaffold.number);
    expect(await sentenceOf(w, scaffold.number)).toBeNull();
    await w.press(scaffold.number);
    expect(await w.github.getPullRequest(REPO, scaffold.number)).toMatchObject({
      state: "open",
      merged: false,
    });
    expect(await head(w, scaffold.number)).toBe(before);
    expect(await w.prFiles(scaffold.number)).toContain("docs/notes.md");
    expect(await sentenceOf(w, scaffold.number)).toBe(CONFLICTS(scaffold.number));
  });

  it("the creation's docs pull request: the person pushes a file, the switch refreshes the guide there, then a plan is approved; it stays open, with no Replaced by comment", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: false });
    await w.rt.docs.scaffoldProject(await w.rt.store.project.mustGet(w.project.id));
    await w.host.settle();
    const [scaffold] = await w.open();
    if (!scaffold) throw new Error("the creation opened no docs pull request");
    await w.personPushes(scaffold.head.ref, { "docs/notes.md": NOTES });
    await w.statusIssueOff();
    const refreshed = await head(w, scaffold.number);
    await w.intake("approve");
    expect((await w.github.getPullRequest(REPO, scaffold.number)).state).toBe("open");
    expect(await head(w, scaffold.number)).toBe(refreshed);
    expect((await w.comments(scaffold.number)).join("\n")).not.toMatch(REBUILT_OR_CLOSED);
  });
});

describe("F18 round 4: Merge on Forerunner's own docs pull request waits for GitHub's answer on a clash", {
  timeout: 180_000,
}, () => {
  it("the first Merge waits for a check; main moves; GitHub's first answer is unknown; the second Merge waits for the answer, rebuilds and merges, and no row ever says to resolve a conflict on GitHub", async () => {
    const w = await world({
      mainHasPlaceholder: false,
      draftsTesting: true,
      testers: [],
      mergeSettleMs: [10, 10, 10, 10],
    });
    const docsPr = await w.approve();
    await checkRunning(w, docsPr.number);
    const rows: (string | null)[] = [];
    expect((await w.press(docsPr.number)).state).toBe("queued");
    expect((await w.github.getPullRequest(REPO, docsPr.number)).merged).toBe(false);
    rows.push(await sentenceOf(w, docsPr.number));
    expect(rows[0]).toBe(CHECKS_WERE_RUNNING(docsPr.number));
    w.host.ops.lazyMergeability = true;
    await w.host.seedCommit(FULL, { "docs/testing.md": PERSONS_TESTING }, "Add testing notes");
    await w.host.settle();
    rows.push(await sentenceOf(w, docsPr.number));
    expect(await w.press(docsPr.number)).toEqual({
      state: "queued",
      sentence: REBUILT(docsPr.number),
      order: [docsPr.number],
    });
    rows.push(await sentenceOf(w, docsPr.number));
    expect((await w.github.getPullRequest(REPO, docsPr.number)).merged).toBe(true);
    expect(await testingOnMain(w)).toBe(PERSONS_TESTING);
    for (const r of rows) expect(r ?? "").not.toMatch(/resolve the conflict on GitHub/);
  });

  it("a row left after a Merge (its check still running) says the clash once main moves under it", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: true, testers: [] });
    const docsPr = await w.approve();
    await checkRunning(w, docsPr.number);
    await w.press(docsPr.number);
    expect(await sentenceOf(w, docsPr.number)).toBe(CHECKS_WERE_RUNNING(docsPr.number));
    await w.host.seedCommit(FULL, { "docs/testing.md": PERSONS_TESTING }, "Add testing notes");
    await w.host.settle();
    expect(await sentenceOf(w, docsPr.number)).toBe(CLASH(docsPr.number));
  });

  it("GitHub says the clash only when the merge itself is tried: the press's merge rebuilds once, merges, and the row goes", async () => {
    const w = await world({
      mainHasPlaceholder: false,
      draftsTesting: true,
      testers: [],
      mergeSettleMs: [],
    });
    const docsPr = await w.approve();
    // GitHub answers "unknown" to the first three reads after main moved: the row's and the
    // press's own reads see no clash; only the merge call itself finds it.
    w.host.ops.lazyMergeability = true;
    w.host.ops.lazyNullReads = 3;
    await w.host.seedCommit(FULL, { "docs/testing.md": PERSONS_TESTING }, "Add testing notes");
    await w.host.settle();
    expect(await sentenceOf(w, docsPr.number)).toBeNull();
    await w.press(docsPr.number);
    expect((await w.github.getPullRequest(REPO, docsPr.number)).merged).toBe(true);
    expect(await w.row(docsPr.number)).toBeUndefined();
    expect((await w.comments(docsPr.number)).join("\n")).toContain("Rebuilt on main");
    expect(await testingOnMain(w)).toBe(PERSONS_TESTING);
  });

  it("the plan's docs pull request closed while a tests task started, then reopened: Merge on it first leaves docs/testing.md to the task, and both merge", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: true, testers: [] });
    const docsPr = await w.approve();
    await w.setPrState(docsPr.number, "closed");
    await w.addTask(TESTS_TITLE, "tester");
    const { pr } = await w.runTask(TESTS_TITLE);
    await w.setPrState(docsPr.number, "open");
    expect(await w.prFiles(docsPr.number)).toContain("docs/testing.md");
    expect((await w.press(docsPr.number)).sentence).toBe(REBUILT(docsPr.number));
    expect((await w.github.getPullRequest(REPO, docsPr.number)).merged).toBe(true);
    const pressed = await w.press(pr.number);
    expect(pressed.sentence).not.toMatch(/conflict/);
    expect((await w.github.getPullRequest(REPO, pr.number)).merged).toBe(true);
    expect(await testingOnMain(w)).toBe(TESTER_TESTING);
  });
});

describe("F18 round 4: what a closed docs pull request and its press say", {
  timeout: 180_000,
}, () => {
  it("the rejection's docs pull request, all of whose docs main has but docs/testing.md, which a tests task writes: Merge (the route) closes it, its comment and the answer say what is true, and the answer is an outcome, not a refusal", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: false });
    await w.intake("Reject");
    const [scaffold] = await w.open();
    if (!scaffold) throw new Error("the rejection opened no docs pull request");
    expect(await w.prFiles(scaffold.number)).toContain("docs/testing.md");
    // The person puts the rest on main by hand, the overview in their own words.
    const copy: Record<string, string> = {};
    for (const f of await w.prFiles(scaffold.number))
      if (f !== "docs/testing.md")
        copy[f] = (await w.github.getFile(REPO, f, scaffold.head.ref))?.content ?? "";
    copy["docs/overview.md"] = "# Overview\n\nThe person's own overview.\n";
    await w.host.seedCommit(FULL, copy, "Add the docs by hand");
    await w.host.settle();
    await w.addTask(TESTS_TITLE, "tester");
    expect(await sentenceOf(w, scaffold.number)).toBe(CLASH(scaffold.number));
    expect(await w.pressRoute(scaffold.number)).toEqual({
      state: "closed",
      sentence: `Closed #${scaffold.number}: main has the rest, and docs/testing.md is left to the task that writes it.`,
      order: [],
    });
    expect(await w.github.getPullRequest(REPO, scaffold.number)).toMatchObject({
      state: "closed",
      merged: false,
    });
    expect(await w.comments(scaffold.number)).toContain(
      "Closed by Forerunner: main has the rest, and docs/testing.md is left to the task that writes it.",
    );
  });

  it("a rebuilt docs pull request's description lists what it carries now", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: true, testers: [] });
    const docsPr = await w.approve();
    expect(docsPr.body).toContain("docs/testing.md");
    await w.addTask(TESTS_TITLE, "tester");
    await w.runTask(TESTS_TITLE);
    const body = (await w.github.getPullRequest(REPO, docsPr.number)).body ?? "";
    expect(body).toContain("Left to the tasks that write them: docs/testing.md");
    expect(body.split("\n").find((l) => l.startsWith("Drafted:"))).not.toContain("docs/testing.md");
  });
});

describe("F18 round 4: what is not Forerunner's alone is never rebuilt, closed or replaced", {
  timeout: 180_000,
}, () => {
  it("someone pushes to the plan's docs pull request, then a tests task starts: its head, files and comments stay as they were", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: true, testers: [] });
    const docsPr = await w.approve();
    const pushed = await w.personPushes(docsPr.head.ref, { "docs/notes.md": NOTES });
    const said = await w.comments(docsPr.number);
    await w.addTask(TESTS_TITLE, "tester");
    await w.runTask(TESTS_TITLE);
    expect((await w.github.getPullRequest(REPO, docsPr.number)).state).toBe("open");
    expect(await head(w, docsPr.number)).toBe(pushed);
    expect(await w.prFiles(docsPr.number)).toContain("docs/notes.md");
    expect(await w.comments(docsPr.number)).toEqual(said);
  });

  it("someone pushes to the rejection's docs pull request, then Draft a new plan and Approve: it stays open, with no Replaced by comment", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: false, plans: 2 });
    await w.intake("Reject");
    const [scaffold] = await w.open();
    if (!scaffold) throw new Error("the rejection opened no docs pull request");
    const pushed = await w.personPushes(scaffold.head.ref, { "docs/notes.md": NOTES });
    await w.draftNewPlan("approve");
    expect((await w.github.getPullRequest(REPO, scaffold.number)).state).toBe("open");
    expect(await head(w, scaffold.number)).toBe(pushed);
    expect((await w.comments(scaffold.number)).join("\n")).not.toMatch(REBUILT_OR_CLOSED);
  });

  it("another Forerunner install's docs pull request on the same repository (its hidden mark names its own project) is never closed, rebuilt, pushed to or commented on", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: true, testers: [] });
    const bob = await w.otherInstall();
    await bob.rt.docs.scaffoldProject(await bob.rt.store.project.mustGet(bob.project.id));
    await w.host.settle();
    const [bobsPr] = await w.open();
    if (!bobsPr) throw new Error("Bob's install opened no docs pull request");
    expect(await w.prFiles(bobsPr.number)).toContain("docs/testing.md");
    const bobsHead = bobsPr.head.sha;
    const bobsComments = await w.comments(bobsPr.number);
    await w.intake("approve");
    const docsPr = await w.intakePr();
    if (!docsPr) throw new Error("the plan opened no docs pull request");
    await w.addTask(TESTS_TITLE, "tester");
    const { pr } = await w.runTask(TESTS_TITLE);
    await w.press(docsPr.number);
    await w.press(pr.number);
    expect(await w.github.getPullRequest(REPO, bobsPr.number)).toMatchObject({
      state: "open",
      merged: false,
    });
    expect(await head(w, bobsPr.number)).toBe(bobsHead);
    expect(await w.comments(bobsPr.number)).toEqual(bobsComments);
    // Alice's install wrote nothing on Bob's pull request.
    const onBobs = new RegExp(`/(pulls|issues)/${bobsPr.number}(/|$)`);
    expect(
      w.host
        .requests()
        .filter((r) => r.auth?.login === "alice" && r.method !== "GET" && onBobs.test(r.path)),
    ).toEqual([]);
  });
});

/** docs/notes.md on `ref` as GitHub has it, or null. */
const notesOn = (w: World, ref: string) =>
  w.github.getFile(REPO, "docs/notes.md", ref).then((f) => f?.content ?? null);
const branchHead = (w: World, ref: string) => w.github.getBranchHead(REPO, ref);

/** The project's approved plan card (its `change_card` as the store has it). */
async function planCard(w: World) {
  const rows = await w.rt.store.humanRequest.list({
    kind: "approval",
    project_id: w.project.id,
  } as never);
  // The approved one (after a Reject, the project has the rejected card too).
  const row = rows.find(
    (r) =>
      (r.change_card as JsonObject | null)?.key === intakeKey(w.project.id) &&
      (r.change_card as JsonObject | null)?.outcome === "approved",
  );
  if (!row) throw new Error("no plan card");
  return row;
}

describe("F18 round 5: the approval's docs write sent again at a start keeps a person's commit", {
  timeout: 180_000,
}, () => {
  it("cut after GitHub opened the plan's docs pull request (Quit now, a crash), the person pushes a file to it, the next start sends the docs again: the person's commit stays, no second pull request opens, and the card names that pull request", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: true, testers: [] });
    const docsPr = await w.approve();
    // What the cut leaves (the state `resumeCutDocs` is for): the plan applied, its documents'
    // write under way, no docs recorded on the card.
    const row = await planCard(w);
    const { docs: _docs, ...card } = (row.change_card ?? {}) as JsonObject;
    await w.rt.store.humanRequest.patch(row.id, {
      change_card: { ...card, [DOCS_SENDING_KEY]: w.clock.nowIso() } as never,
    });
    const pushed = await w.personPushes(docsPr.head.ref, { "docs/notes.md": NOTES });
    // The next start sends the cut documents again (compose's start, `resumeCutDocs`).
    await w.restart();
    expect(await w.rt.intake.resumeCutDocs()).toBe(1);
    await w.host.settle();
    expect(await branchHead(w, docsPr.head.ref)).toBe(pushed);
    expect(await w.prFiles(docsPr.number)).toContain("docs/notes.md");
    expect(await notesOn(w, docsPr.head.ref)).toBe(NOTES);
    expect((await w.github.listPullRequests(REPO, { state: "all" })).map((p) => p.number)).toEqual([
      docsPr.number,
    ]);
    const after = (await planCard(w)).change_card as JsonObject;
    expect(after[DOCS_SENDING_KEY]).toBeUndefined();
    expect(after.docs).toMatchObject({ target: "repository", prUrl: docsPr.htmlUrl });
    // It is the person's too now: a tests task's start leaves it as it is.
    await w.addTask(TESTS_TITLE, "tester");
    await w.runTask(TESTS_TITLE);
    expect(await branchHead(w, docsPr.head.ref)).toBe(pushed);
    expect((await w.comments(docsPr.number)).join("\n")).not.toMatch(REBUILT_OR_CLOSED);
  });

  it("the same cut with nobody's push: the next start replaces Forerunner's own branch (its lease the recorded head), keeps one pull request, and it stays Forerunner's to rebuild", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: true, testers: [] });
    const docsPr = await w.approve();
    const row = await planCard(w);
    const { docs: _docs, ...card } = (row.change_card ?? {}) as JsonObject;
    await w.rt.store.humanRequest.patch(row.id, {
      change_card: { ...card, [DOCS_SENDING_KEY]: w.clock.nowIso() } as never,
    });
    await w.restart();
    expect(await w.rt.intake.resumeCutDocs()).toBe(1);
    await w.host.settle();
    expect((await w.github.listPullRequests(REPO, { state: "all" })).map((p) => p.number)).toEqual([
      docsPr.number,
    ]);
    expect(((await planCard(w)).change_card as JsonObject).docs).toMatchObject({
      prUrl: docsPr.htmlUrl,
    });
    await w.addTask(TESTS_TITLE, "tester");
    await w.runTask(TESTS_TITLE);
    expect((await w.comments(docsPr.number)).join("\n")).toContain("Rebuilt on main");
    expect(await w.prFiles(docsPr.number)).not.toContain("docs/testing.md");
  });
});

describe("F18 round 5: the rebuild's lease keeps a commit GitHub's pull request does not show yet", {
  timeout: 180_000,
}, () => {
  it("Q3: the plan's docs pull request; the person pushes while GitHub's pull request still shows the old head; a tests task starts: the person's file stays and nothing says it was rebuilt", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: true, testers: [] });
    const docsPr = await w.approve();
    w.host.ops.pullHeadLag = 50;
    const pushed = await w.personPushes(docsPr.head.ref, { "docs/notes.md": NOTES });
    // GitHub's pull request (and its listing) still shows Forerunner's head.
    expect(await head(w, docsPr.number)).toBe(docsPr.head.sha);
    await w.addTask(TESTS_TITLE, "tester");
    await w.runTask(TESTS_TITLE);
    w.host.ops.pullHeadLag = 0;
    expect(await branchHead(w, docsPr.head.ref)).toBe(pushed);
    expect(await notesOn(w, docsPr.head.ref)).toBe(NOTES);
    expect((await w.comments(docsPr.number)).join("\n")).not.toMatch(/Rebuilt on main/);
  });

  it("Q3b: the same, then main gets docs/testing.md and the person presses Merge on the clashing docs pull request: the person's file stays on its branch, and nothing is merged without it", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: true, testers: [] });
    const docsPr = await w.approve();
    await w.host.seedCommit(FULL, { "docs/testing.md": PERSONS_TESTING }, "Add testing notes");
    await w.host.settle();
    w.host.ops.pullHeadLag = 50;
    const pushed = await w.personPushes(docsPr.head.ref, { "docs/notes.md": NOTES });
    const answer = await w.press(docsPr.number);
    w.host.ops.pullHeadLag = 0;
    expect(answer.sentence).toBe(`Merging #${docsPr.number} as it is on GitHub now.`);
    expect(await branchHead(w, docsPr.head.ref)).toBe(pushed);
    expect(await notesOn(w, docsPr.head.ref)).toBe(NOTES);
    expect((await w.github.getPullRequest(REPO, docsPr.number)).merged).toBe(false);
    expect(await notesOn(w, "main")).toBeNull();
    expect(await testingOnMain(w)).toBe(PERSONS_TESTING);
    expect((await w.comments(docsPr.number)).join("\n")).not.toMatch(/Rebuilt on main/);
  });

  it("Q3c: the rejection's docs pull request; the person pushes while GitHub's pull request still shows the old head; a tests task starts: the person's file stays and nothing says it was rebuilt", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: false });
    await w.intake("Reject");
    const [scaffold] = await w.open();
    if (!scaffold) throw new Error("the rejection opened no docs pull request");
    w.host.ops.pullHeadLag = 50;
    const pushed = await w.personPushes(scaffold.head.ref, { "docs/notes.md": NOTES });
    await w.addTask(TESTS_TITLE, "tester");
    await w.runTask(TESTS_TITLE);
    w.host.ops.pullHeadLag = 0;
    expect(await branchHead(w, scaffold.head.ref)).toBe(pushed);
    expect(await notesOn(w, scaffold.head.ref)).toBe(NOTES);
    expect((await w.comments(scaffold.number)).join("\n")).not.toMatch(/Rebuilt on main/);
  });
});

describe("F18 round 5: the record a refresh on top of the person's commit dropped, across a restart", {
  timeout: 180_000,
}, () => {
  it("Q2: the person pushes to the plan's docs pull request, the status issue switch refreshes the guide on top, the app restarts, then a tests task starts: the head stays as it was", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: true, testers: [] });
    const docsPr = await w.approve();
    await w.personPushes(docsPr.head.ref, { "docs/notes.md": NOTES });
    await w.statusIssueOff();
    const refreshed = await head(w, docsPr.number);
    await w.restart();
    await w.addTask(TESTS_TITLE, "tester");
    await w.runTask(TESTS_TITLE);
    expect(await head(w, docsPr.number)).toBe(refreshed);
    expect(await w.prFiles(docsPr.number)).toContain("docs/notes.md");
    expect((await w.comments(docsPr.number)).join("\n")).not.toMatch(REBUILT_OR_CLOSED);
  });
});

describe("F18 round 5: a docs pull request the press's background closes says closed, not merged", {
  timeout: 180_000,
}, () => {
  it("GitHub says the clash only at the merge itself and the rebuild leaves nothing to add: the pull request is closed with its comment, and the Overview's list (the route) says it was closed", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: false, mergeSettleMs: [] });
    await w.intake("Reject");
    const [scaffold] = await w.open();
    if (!scaffold) throw new Error("the rejection opened no docs pull request");
    // The person puts every doc it adds on main, the overview in their own words.
    const copy: Record<string, string> = {};
    for (const f of await w.prFiles(scaffold.number))
      copy[f] = (await w.github.getFile(REPO, f, scaffold.head.ref))?.content ?? "";
    copy["docs/overview.md"] = "# Overview\n\nThe person's own overview.\n";
    // GitHub answers "unknown" to every read before the merge call itself.
    w.host.ops.lazyMergeability = true;
    w.host.ops.lazyNullReads = 3;
    await w.host.seedCommit(FULL, copy, "Add the docs by hand");
    await w.host.settle();
    expect(await w.pressRoute(scaffold.number)).toEqual({
      state: "queued",
      sentence: `Merging #${scaffold.number} as it is on GitHub now.`,
      order: [scaffold.number],
    });
    expect(await w.github.getPullRequest(REPO, scaffold.number)).toMatchObject({
      state: "closed",
      merged: false,
    });
    expect(await w.comments(scaffold.number)).toContain(
      "Closed by Forerunner: main already has everything this pull request added.",
    );
    const view = await w.viewRoute();
    expect(view.waiting.find((r) => r.number === scaffold.number)).toBeUndefined();
    expect(view.closed).toEqual([
      {
        number: scaffold.number,
        sentence: `Closed #${scaffold.number}: main already has everything it added.`,
      },
    ]);
  });
});

/** Every file the docs pull request adds, put on main by hand (the overview in the person's words). */
async function docsOnMainByHand(w: World, n: number, ref: string) {
  const copy: Record<string, string> = {};
  for (const f of await w.prFiles(n))
    copy[f] = (await w.github.getFile(REPO, f, ref))?.content ?? "";
  copy["docs/overview.md"] = "# Overview\n\nThe person's own overview.\n";
  await w.host.seedCommit(FULL, copy, "Add the docs by hand");
  await w.host.settle();
}

describe("F18 round 5: a close reads GitHub's branch, not the pull request's head it shows", {
  timeout: 180_000,
}, () => {
  it("LAG-2: someone pushes to the rejection's docs pull request while GitHub's pull request still shows the old head, then Draft a new plan and Approve: it stays open, with no Replaced by comment", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: false, plans: 2 });
    await w.intake("Reject");
    const [scaffold] = await w.open();
    if (!scaffold) throw new Error("the rejection opened no docs pull request");
    w.host.ops.pullHeadLag = 50;
    const pushed = await w.personPushes(scaffold.head.ref, { "docs/notes.md": NOTES });
    await w.draftNewPlan("approve");
    w.host.ops.pullHeadLag = 0;
    expect((await w.github.getPullRequest(REPO, scaffold.number)).state).toBe("open");
    expect(await branchHead(w, scaffold.head.ref)).toBe(pushed);
    expect((await w.comments(scaffold.number)).join("\n")).not.toMatch(REBUILT_OR_CLOSED);
  });

  it("Q4: main gets every doc the rejection's docs pull request adds (the overview in other words), someone pushes to it while GitHub's pull request still shows the old head, Merge: it stays open, with no Closed by comment", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: false });
    await w.intake("Reject");
    const [scaffold] = await w.open();
    if (!scaffold) throw new Error("the rejection opened no docs pull request");
    await docsOnMainByHand(w, scaffold.number, scaffold.head.ref);
    w.host.ops.pullHeadLag = 50;
    const pushed = await w.personPushes(scaffold.head.ref, { "docs/notes.md": NOTES });
    const answer = await w.press(scaffold.number);
    w.host.ops.pullHeadLag = 0;
    expect(answer.state).toBe("queued");
    expect(await w.github.getPullRequest(REPO, scaffold.number)).toMatchObject({
      state: "open",
      merged: false,
    });
    expect(await branchHead(w, scaffold.head.ref)).toBe(pushed);
    expect((await w.comments(scaffold.number)).join("\n")).not.toMatch(REBUILT_OR_CLOSED);
  });

  it("Q4b: the same on the plan's docs pull request: it stays open, with no Closed by comment", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: true, testers: [] });
    const docsPr = await w.approve();
    await docsOnMainByHand(w, docsPr.number, docsPr.head.ref);
    w.host.ops.pullHeadLag = 50;
    const pushed = await w.personPushes(docsPr.head.ref, { "docs/notes.md": NOTES });
    const answer = await w.press(docsPr.number);
    w.host.ops.pullHeadLag = 0;
    expect(answer.state).toBe("queued");
    expect((await w.github.getPullRequest(REPO, docsPr.number)).state).toBe("open");
    expect(await branchHead(w, docsPr.head.ref)).toBe(pushed);
    expect((await w.comments(docsPr.number)).join("\n")).not.toMatch(REBUILT_OR_CLOSED);
  });

  it("LAG-1: main gets docs/testing.md and someone pushes to the plan's docs pull request while GitHub's pull request still shows the old head: the row does not promise a rebuild", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: true, testers: [] });
    const docsPr = await w.approve();
    await w.host.seedCommit(FULL, { "docs/testing.md": PERSONS_TESTING }, "Add testing notes");
    await w.host.settle();
    w.host.ops.pullHeadLag = 50;
    await w.personPushes(docsPr.head.ref, { "docs/notes.md": NOTES });
    const sentence = await sentenceOf(w, docsPr.number);
    w.host.ops.pullHeadLag = 0;
    expect(sentence).not.toBe(CLASH(docsPr.number));
    expect(sentence).toBeNull();
  });
});

describe("F18 round 5: two rebuilds of one docs pull request at once", { timeout: 180_000 }, () => {
  it("CONC: a tests task is added, then two rebuilds of the plan's docs pull request start together: both finish in the app's own words, it is rebuilt once", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: true, testers: [] });
    const docsPr = await w.approve();
    await w.addTask(TESTS_TITLE, "tester");
    const project = await w.rt.store.project.mustGet(w.project.id);
    const both = await Promise.allSettled([
      w.rt.docsRepair.rebuild(project, docsPr),
      w.rt.docsRepair.rebuild(project, docsPr),
    ]);
    await w.host.settle();
    expect(both.map((b) => b.status)).toEqual(["fulfilled", "fulfilled"]);
    const outcomes = both.map((b) => (b.status === "fulfilled" ? b.value.outcome : null)).sort();
    expect(outcomes).toEqual(["rebuilt", "stopped"]);
    const said = (await w.comments(docsPr.number)).filter((c) => c.startsWith("Rebuilt on main"));
    expect(said).toHaveLength(1);
    expect(await w.prFiles(docsPr.number)).not.toContain("docs/testing.md");
  });
});

describe("F18 round 5: a docs pull request whose checks still run says what the person does next", {
  timeout: 180_000,
}, () => {
  /** The docs pull request's row on the Overview's list (the route), or null. */
  const routeRow = async (w: World, n: number) =>
    (await w.viewRoute()).waiting.find((r) => r.number === n)?.merge ?? null;

  it("CHECKS: Merge while a check runs leaves the row saying it was not merged and to press Merge again; the check passes, nothing merges it by itself and the row is still true; the next Merge merges it", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: true, testers: [] });
    const docsPr = await w.approve();
    await checkRunning(w, docsPr.number);
    expect((await w.pressRoute(docsPr.number)).state).toBe("queued");
    expect(await routeRow(w, docsPr.number)).toMatchObject({
      state: "left_to_you",
      canMerge: true,
      sentence: CHECKS_WERE_RUNNING(docsPr.number),
    });
    await checkState(w, docsPr.number, "success");
    await w.rt.pullRequests.idle();
    await w.host.settle();
    expect((await w.github.getPullRequest(REPO, docsPr.number)).merged).toBe(false);
    // Round 6: true after the pass too (it was not merged; its checks were running then).
    expect(await routeRow(w, docsPr.number)).toMatchObject({
      canMerge: true,
      sentence: CHECKS_WERE_RUNNING(docsPr.number),
    });
    expect(await w.pressRoute(docsPr.number)).toEqual({
      state: "queued",
      sentence: `Merging #${docsPr.number} as it is on GitHub now.`,
      order: [docsPr.number],
    });
    expect((await w.github.getPullRequest(REPO, docsPr.number)).merged).toBe(true);
    expect(await routeRow(w, docsPr.number)).toBeNull();
  });

  it("CHECKS (round 6): the check fails after that Merge: the row is still true, and the next Merge says which check failed and merges nothing", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: true, testers: [] });
    const docsPr = await w.approve();
    await checkRunning(w, docsPr.number);
    await w.pressRoute(docsPr.number);
    await checkState(w, docsPr.number, "failure");
    await w.rt.pullRequests.idle();
    await w.host.settle();
    expect(await routeRow(w, docsPr.number)).toMatchObject({
      canMerge: true,
      sentence: CHECKS_WERE_RUNNING(docsPr.number),
    });
    expect(await w.pressRoute(docsPr.number)).toEqual({
      state: "queued",
      sentence: `Merging #${docsPr.number} as it is on GitHub now.`,
      order: [docsPr.number],
    });
    expect((await w.github.getPullRequest(REPO, docsPr.number)).merged).toBe(false);
    expect(await routeRow(w, docsPr.number)).toMatchObject({
      state: "left_to_you",
      sentence: `A check failed on #${docsPr.number} (ci/build): fix it, or merge it on GitHub.`,
    });
  });
});

describe("F18 round 5: small boundaries of the rebuild", { timeout: 180_000 }, () => {
  it("S3: a repository whose default branch is trunk: the plan's docs pull request is rebuilt on trunk when a tests task starts, and Merge closes one trunk already has everything of, saying trunk", async () => {
    const w = await world({
      mainHasPlaceholder: false,
      draftsTesting: true,
      testers: [],
      defaultBranch: "trunk",
    });
    const docsPr = await w.approve();
    expect(docsPr.base.ref).toBe("trunk");
    await w.addTask(TESTS_TITLE, "tester");
    await w.runTask(TESTS_TITLE);
    expect((await w.comments(docsPr.number)).join("\n")).toContain(
      "Rebuilt on trunk from the approved plan",
    );
    expect(await w.prFiles(docsPr.number)).not.toContain("docs/testing.md");
    const now = await w.github.getPullRequest(REPO, docsPr.number);
    await docsOnMainByHand(w, docsPr.number, now.head.ref);
    expect(await w.press(docsPr.number)).toEqual({
      state: "closed",
      sentence: `Closed #${docsPr.number}: trunk already has everything it added.`,
      order: [],
    });
    expect(await w.comments(docsPr.number)).toContain(
      "Closed by Forerunner: trunk already has everything this pull request added.",
    );
  });

  it("S6: more than 200 newer approval cards (another project's and this project's own) before a tests task starts: the plan's card is still found and its docs pull request is rebuilt", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: true, testers: [] });
    const docsPr = await w.approve();
    const other = await w.rt.store.project.insert({
      name: "Other",
      goal: "Another page",
      repos: [],
      settings: { members: [w.rt.agent.id] },
    });
    for (let i = 0; i < 205; i += 1)
      for (const projectId of [other.id, w.project.id])
        await w.rt.store.humanRequest.insert({
          human_id: w.rt.human.id,
          project_id: projectId,
          kind: "approval",
          why: `Card ${i}`,
          steps: [],
          options: ["yes", "no"],
          blocking: false,
          risk: "low",
          change_card: { key: `other-card-${projectId}-${i}`, applied_at: null },
        } as never);
    await w.addTask(TESTS_TITLE, "tester");
    await w.runTask(TESTS_TITLE);
    expect((await w.comments(docsPr.number)).join("\n")).toContain("Rebuilt on main");
    expect(await w.prFiles(docsPr.number)).not.toContain("docs/testing.md");
  });
});

/**
 * What a cut leaves (the state `resumeCutDocs` is for): the plan applied, its documents' write
 * under way, no docs recorded on the approved card.
 */
async function cutDocsWrite(w: World) {
  const row = await planCard(w);
  const { docs: _docs, ...card } = (row.change_card ?? {}) as JsonObject;
  await w.rt.store.humanRequest.patch(row.id, {
    change_card: { ...card, [DOCS_SENDING_KEY]: w.clock.nowIso() } as never,
  });
}

const RUNBOOK = "# Runbook\n\nThe person's own runbook, pushed on GitHub.\n";

describe("F18 round 6: a resumed write that keeps the person's commit still replaces the rejection's docs pull request", {
  timeout: 180_000,
}, () => {
  /**
   * Draft a new plan and Approve, cut after GitHub opened the plan's docs pull request and before
   * the rejection's was closed (Quit now, a crash: the close is the write's last step on GitHub).
   */
  async function approveCutBeforeTheScaffoldClose(w: World) {
    const intake = w.rt.intake as unknown as Record<string, unknown>;
    intake.closeReplacedScaffoldPrs = async () => undefined;
    await w.draftNewPlan("approve");
    delete intake.closeReplacedScaffoldPrs;
    const plan = await w.intakePr();
    if (!plan) throw new Error("the plan opened no docs pull request");
    await cutDocsWrite(w);
    return plan;
  }

  it("RESUME-KEPT-SCAFFOLD: Reject opens the scaffold's docs pull request; a new plan is approved and cut after GitHub opened its docs pull request; the person pushes to it; the next start keeps the person's commit, closes the scaffold's with Replaced by, and merging what is open leaves nothing to resolve", async () => {
    const w = await world({
      mainHasPlaceholder: false,
      draftsTesting: true,
      plans: 2,
      testers: [],
    });
    await w.intake("Reject");
    const [scaffold] = await w.open();
    if (!scaffold) throw new Error("the rejection opened no docs pull request");
    const plan = await approveCutBeforeTheScaffoldClose(w);
    expect((await w.open()).map((p) => p.number).sort()).toEqual(
      [scaffold.number, plan.number].sort(),
    );
    const pushed = await w.personPushes(plan.head.ref, { "docs/notes.md": NOTES });
    await w.restart();
    expect(await w.rt.intake.resumeCutDocs()).toBe(1);
    await w.host.settle();
    expect(await branchHead(w, plan.head.ref)).toBe(pushed);
    expect((await w.github.getPullRequest(REPO, scaffold.number)).state).toBe("closed");
    expect(await w.comments(scaffold.number)).toContain(
      `Replaced by #${plan.number}, the project's docs from the approved plan.`,
    );
    expect(((await planCard(w)).change_card as JsonObject).docs).toMatchObject({
      target: "repository",
      prUrl: plan.htmlUrl,
    });
    const open = await w.open();
    expect(open.map((p) => p.number)).toEqual([plan.number]);
    for (const p of open) await w.pressRoute(p.number);
    expect((await w.github.getPullRequest(REPO, plan.number)).merged).toBe(true);
    expect(await notesOn(w, "main")).toBe(NOTES);
    expect((await w.viewRoute()).waiting).toEqual([]);
  });

  it("the same, and the person pushed to the scaffold's docs pull request too: it stays open as it is, with no Replaced by comment", async () => {
    const w = await world({
      mainHasPlaceholder: false,
      draftsTesting: true,
      plans: 2,
      testers: [],
    });
    await w.intake("Reject");
    const [scaffold] = await w.open();
    if (!scaffold) throw new Error("the rejection opened no docs pull request");
    const plan = await approveCutBeforeTheScaffoldClose(w);
    const theirs = await w.personPushes(scaffold.head.ref, { "docs/runbook.md": RUNBOOK });
    const pushed = await w.personPushes(plan.head.ref, { "docs/notes.md": NOTES });
    await w.restart();
    expect(await w.rt.intake.resumeCutDocs()).toBe(1);
    await w.host.settle();
    expect((await w.github.getPullRequest(REPO, scaffold.number)).state).toBe("open");
    expect(await branchHead(w, scaffold.head.ref)).toBe(theirs);
    expect((await w.comments(scaffold.number)).join("\n")).not.toMatch(REBUILT_OR_CLOSED);
    expect(await branchHead(w, plan.head.ref)).toBe(pushed);
  });
});

describe("F18 round 6: a resumed write the person's push overtakes", { timeout: 180_000 }, () => {
  it("RLR: the person pushes between the next start's look at the docs branch and its push: the lease refuses the push, the person's commit stays, and the card and the Overview name the open pull request, not this computer's folder", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: true, testers: [] });
    const docsPr = await w.approve();
    await cutDocsWrite(w);
    await w.restart();
    type Head = (repo: unknown, ref: string) => Promise<string | null>;
    const host = (w.rt.intake as unknown as { deps: { gitHost: { getBranchHead: Head } } }).deps
      .gitHost;
    const read = host.getBranchHead.bind(host);
    let pushed: string | null = null;
    // The person's push lands right after the write read GitHub's head of the branch.
    host.getBranchHead = async (repo, ref) => {
      const sha = await read(repo, ref);
      if (pushed === null && ref === docsPr.head.ref)
        pushed = await w.personPushes(ref, { "docs/notes.md": NOTES });
      return sha;
    };
    try {
      expect(await w.rt.intake.resumeCutDocs()).toBe(1);
    } finally {
      delete (host as Partial<typeof host>).getBranchHead;
    }
    await w.host.settle();
    expect(pushed).not.toBeNull();
    expect(await branchHead(w, docsPr.head.ref)).toBe(pushed);
    expect(await notesOn(w, docsPr.head.ref)).toBe(NOTES);
    expect((await w.github.listPullRequests(REPO, { state: "all" })).map((p) => p.number)).toEqual([
      docsPr.number,
    ]);
    expect(((await planCard(w)).change_card as JsonObject).docs).toMatchObject({
      target: "repository",
      prUrl: docsPr.htmlUrl,
    });
    const docs = (await w.rt.store.project.mustGet(w.project.id)).summary_cache?.docs as JsonObject;
    expect(docs).toMatchObject({ pr_url: docsPr.htmlUrl });
    expect(docs.error).toBeUndefined();
  });
});

describe("F18 round 6: Merge waits for GitHub's answer before it decides", {
  timeout: 180_000,
}, () => {
  it("SETTLE: the first Merge waits for a check; main moves; GitHub answers unknown to the row's read, the press's own read and the first read before the merge: the press waits for the answer, says it rebuilt the pull request, and merges it", async () => {
    const w = await world({
      mainHasPlaceholder: false,
      draftsTesting: true,
      testers: [],
      mergeSettleMs: [10, 10, 10, 10],
    });
    const docsPr = await w.approve();
    await checkRunning(w, docsPr.number);
    expect((await w.press(docsPr.number)).state).toBe("queued");
    w.host.ops.lazyMergeability = true;
    w.host.ops.lazyNullReads = 3;
    try {
      await w.host.seedCommit(FULL, { "docs/testing.md": PERSONS_TESTING }, "Add testing notes");
      await w.host.settle();
      expect(await sentenceOf(w, docsPr.number)).not.toMatch(/resolve the conflict on GitHub/);
      expect(await w.press(docsPr.number)).toEqual({
        state: "queued",
        sentence: REBUILT(docsPr.number),
        order: [docsPr.number],
      });
    } finally {
      w.host.ops.lazyNullReads = 1;
    }
    expect((await w.github.getPullRequest(REPO, docsPr.number)).merged).toBe(true);
    expect(await testingOnMain(w)).toBe(PERSONS_TESTING);
  });
});

describe("F18 round 6: a resumed write whose look for its open pull request fails", {
  timeout: 180_000,
}, () => {
  /** The next start's write, GitHub's list of the docs branch's open pull requests failing once. */
  async function resumeListingFailsOnce(w: World, branch: string) {
    type List = (repo: unknown, q?: { state?: string; head?: string }) => Promise<unknown>;
    const host = (w.rt.intake as unknown as { deps: { gitHost: { listPullRequests: List } } }).deps
      .gitHost;
    const list = host.listPullRequests.bind(host);
    let failed = 0;
    host.listPullRequests = async (repo, q) => {
      if (!failed && q?.state === "open" && q.head === branch) {
        failed += 1;
        throw new Error("GitHub answered 502 Bad Gateway");
      }
      return list(repo, q);
    };
    try {
      expect(await w.rt.intake.resumeCutDocs()).toBe(1);
    } finally {
      delete (host as Partial<typeof host>).listPullRequests;
    }
    await w.host.settle();
    expect(failed).toBe(1);
  }

  it("GitHub's list of open pull requests fails once at the next start: the docs still go to the one pull request, pushed over Forerunner's recorded head, and the card names it", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: true, testers: [] });
    const docsPr = await w.approve();
    await cutDocsWrite(w);
    await w.restart();
    await resumeListingFailsOnce(w, docsPr.head.ref);
    expect((await w.github.listPullRequests(REPO, { state: "all" })).map((p) => p.number)).toEqual([
      docsPr.number,
    ]);
    expect(((await planCard(w)).change_card as JsonObject).docs).toMatchObject({
      target: "repository",
      prUrl: docsPr.htmlUrl,
    });
  });

  it("the same, and the person had pushed to the pull request before that start: the push's lease (Forerunner's recorded head) refuses it and the person's commit stays", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: true, testers: [] });
    const docsPr = await w.approve();
    await cutDocsWrite(w);
    const pushed = await w.personPushes(docsPr.head.ref, { "docs/notes.md": NOTES });
    await w.restart();
    await resumeListingFailsOnce(w, docsPr.head.ref);
    expect(await branchHead(w, docsPr.head.ref)).toBe(pushed);
    expect(await notesOn(w, docsPr.head.ref)).toBe(NOTES);
    expect((await w.github.listPullRequests(REPO, { state: "all" })).map((p) => p.number)).toEqual([
      docsPr.number,
    ]);
  });

  it("J1 (the join's recheck, probe N10): the same, and nothing is recorded for the docs branch (a cut write left by a build before the records): nothing is pushed, the person's commit stays, and the card keeps GitHub's words, as before the sixth round", async () => {
    const w = await world({ mainHasPlaceholder: false, draftsTesting: true, testers: [] });
    const docsPr = await w.approve();
    await cutDocsWrite(w);
    // No head recorded for the docs branch, as a build before the third round left a cut write.
    const was = await w.rt.store.project.mustGet(w.project.id);
    const { [DOCS_HEADS_KEY]: _heads, ...cache } = (was.summary_cache ?? {}) as JsonObject;
    await w.rt.store.project.patch(w.project.id, { summary_cache: cache as never });
    const pushed = await w.personPushes(docsPr.head.ref, { "docs/notes.md": NOTES });
    await w.restart();
    await resumeListingFailsOnce(w, docsPr.head.ref);
    // Before: git's bare lease took what the write's own fetch had just read and replaced the
    // person's commit ("PROBE N10 head kept false notes null").
    expect(await branchHead(w, docsPr.head.ref)).toBe(pushed);
    expect(await notesOn(w, docsPr.head.ref)).toBe(NOTES);
    expect((await w.github.listPullRequests(REPO, { state: "all" })).map((p) => p.number)).toEqual([
      docsPr.number,
    ]);
    expect(((await planCard(w)).change_card as JsonObject).docs).toMatchObject({
      target: "workspace",
      repo_error: "GitHub answered 502 Bad Gateway",
    });
    expect((await w.rt.store.project.mustGet(w.project.id)).summary_cache?.docs).toMatchObject({
      pr_url: null,
      error: "GitHub answered 502 Bad Gateway",
    });
  });
});
