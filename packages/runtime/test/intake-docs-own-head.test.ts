import { afterEach, describe, expect, it } from "vitest";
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
/** What Forerunner says on a docs pull request it rebuilt, closed or replaced. */
const REBUILT_OR_CLOSED = /Rebuilt on main|Closed by Forerunner|Replaced by #/;

const head = async (w: World, n: number) => (await w.github.getPullRequest(REPO, n)).head.sha;
const sentenceOf = async (w: World, n: number) => (await w.row(n))?.merge?.sentence ?? null;
const testingOnMain = (w: World) =>
  w.github.getFile(REPO, "docs/testing.md", "main").then((f) => f?.content ?? null);

/** A check still running on the pull request's head (a CI job reports "pending"). */
async function checkRunning(w: World, n: number) {
  const token = w.host.createToken({ owner: "alice", kind: "classic", scopes: ["repo"] }).token;
  const res = await fetch(`${w.host.baseUrl}/repos/${FULL}/statuses/${await head(w, n)}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "content-type": "application/json",
    },
    body: JSON.stringify({ state: "pending", context: "ci/build" }),
  });
  expect(res.status).toBe(201);
}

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
    expect(rows[0]).toBe(`#${docsPr.number} merges when its checks pass.`);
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
    expect(await sentenceOf(w, docsPr.number)).toBe(
      `#${docsPr.number} merges when its checks pass.`,
    );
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
