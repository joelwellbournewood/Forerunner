import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { forerunnerMarker, MemoryGitHost } from "@forerunner/capabilities";
import { join, SimulatedClock } from "@forerunner/platform";
import { openStore, type ProjectRow, type StateStore } from "@forerunner/state";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  FEED_START_FRESH_MS,
  FEED_START_WAIT_MS,
  firstWriterLine,
  GITHUB_FEED_LINE_RE,
  GitHubFeed,
  holdsForWords,
  notSeenSinceInZone,
  onGitHubOf,
  otherSessionLine,
  stampInZone,
  untilInZone,
} from "../src/daemon/github-feed.ts";
import { StatusBoard } from "../src/loop/status-board.ts";
import { parseWriterComment, renderWriterComment } from "../src/loop/status-board-words.ts";
import {
  type AnnouncedWork,
  headsUpLine,
  matchAnnounced,
  parseAnnouncedLine,
  parseLastSessionLine,
} from "../src/loop/status-read.ts";
import { leftToOthersLines } from "../src/session/result.ts";
import { removeHomes } from "./helpers.ts";

/**
 * w8-github-feed, wave 8 (ADR 0122 amendment of 2026-11-29): the other Forerunner's work read from
 * GitHub, on one shared stand-in GitHub with two logins and a simulated clock: the waiting line's
 * heads-up (W8c-left-3), the merge's own time (W8c-left-5), the Waiting for Claude line's end
 * (W8c-left-4), the Heads-up section (W8c-left-6 c), the 'On GitHub' block and its Updates lines
 * (W8-feed-1, -5, -6), the poller and Quit (W8-feed-4), and the left-to line (W8c-left-7).
 */

const K = "0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
const REPO = { owner: "team", name: "shared" };
const dirs: string[] = [];
const stores: StateStore[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  for (const s of stores.splice(0)) await s.close().catch(() => undefined);
  removeHomes(dirs.splice(0));
});

async function world() {
  const clock = new SimulatedClock("2026-11-24T21:00:00.000Z");
  const github = new MemoryGitHost("github-setup");
  github.now = () => clock.nowIso();
  await github.createRepo({ ...REPO, private: true });
  github.setCollaboratorRole(REPO, "github-setup", "admin");
  github.setCollaboratorRole(REPO, "ada", "write");
  github.setCollaboratorRole(REPO, "bob", "write");
  const make = async (login: string, device: string) => {
    const root = mkdtempSync(join(tmpdir(), `fr-feed-${login}-`));
    dirs.push(root);
    const store = await openStore({ url: "sqlite::memory:", clock });
    stores.push(store);
    const human = await store.human.insert({
      name: login,
      email: `${login}@example.test`,
      timezone: "UTC",
      notify_prefs: {},
      default_autonomy: 2,
      monthly_cap_usd_micro: 150_000_000,
      locale: "en",
    });
    await store.agent.insert({
      name: `${login}'s agent`,
      owner_human_id: human.id,
      model_config: {},
      memory_location: "local",
      status: "active",
      kind: "principal",
    });
    const project: ProjectRow = await store.project.insert({
      id: K,
      name: "Team site",
      goal: "A small site",
      repos: ["team/shared"],
      stage: "build",
      status: "active",
      budget_usd_micro: 50_000_000,
      autonomy_level: 2,
      summary_cache: {},
      data_assets: [],
      settings: {},
      small_project_mode: false,
      active: true,
    });
    const told: string[] = [];
    const board = new StatusBoard({
      store,
      clock,
      host: async () => github.asLogin(login),
      writerId: () => device,
      agentName: async () => `${login}'s agent`,
      projectsRoot: join(root, "projects"),
      tell: async (_p, body) => {
        told.push(body);
      },
      bodyIntervalMs: 0,
      // The 30-minute refresh would move the line's "until" on; these cases read its words.
      refreshMs: 24 * 60 * 60_000,
    });
    const changed: string[] = [];
    const reads = { n: 0 };
    const feedOf = () =>
      new GitHubFeed({
        store,
        clock,
        board: {
          readBoard: (p) => {
            reads.n++;
            return board.readBoard(p);
          },
          read: (id) => board.read(id),
          // w8f-feed-tail (W8e-left-95): the other writer's earlier session lines, as compose
          // gives the feed the board itself.
          sessionLinesOf: (p, w) => board.sessionLinesOf(p, w),
        },
        projectsRoot: join(root, "projects"),
        changed: (id) => changed.push(id),
        tell: async (_p, body) => {
          told.push(body);
        },
        pollMs: 60_000,
      });
    return { login, store, project, board, told, changed, reads, feedOf, feed: feedOf() };
  };
  return { clock, github, make };
}

describe("w8-github-feed, wave 8: what the other Forerunner does, read from GitHub", () => {
  const waiting = (files: string[]): AnnouncedWork => ({
    login: "ada",
    kind: "waiting",
    title: "Build the skeleton in index.html",
    files,
    seenAt: "2026-11-24T21:00:00.000Z",
    until: null,
    number: 3,
    flagged: false,
  });

  it("W8c-left-3: a Waiting for Merge line on every file of a task gives a heads-up and leaves nothing to its writer (exact text); a Working on now line still leaves it", () => {
    const now = Date.parse("2026-11-24T21:10:00.000Z");
    expect(matchAnnounced(["index.html"], [waiting(["index.html"])], now, "Add the menu")).toEqual({
      kind: "some",
      line: waiting(["index.html"]),
      files: ["index.html"],
    });
    const working: AnnouncedWork = {
      ...waiting(["index.html"]),
      kind: "working",
      until: "2026-11-24T22:30:00.000Z",
    };
    expect(matchAnnounced(["index.html"], [working], now)?.kind).toBe("all");
    expect(headsUpLine("Add the menu to index.html", waiting(["index.html"]), ["index.html"])).toBe(
      "Heads-up: \"Add the menu to index.html\" shares index.html with ada's Forerunner's pull request #3, which waits for Merge; it goes on.",
    );
    expect(headsUpLine("Add the menu to index.html", working, ["index.html"])).toBe(
      "Heads-up: \"Add the menu to index.html\" shares index.html with ada's Forerunner's work; it goes on.",
    );
  });

  it("W8c-left-6 (c): the comment's Heads-up section is exact text, and another Forerunner's parser takes no announcement from it", () => {
    const text = renderWriterComment({
      key: K,
      writer: "0123456789abcdef",
      agentName: "Bob's agent",
      login: "bob",
      updatedAt: "2026-11-24T21:05:00.000Z",
      working: [],
      waiting: [],
      paused: [],
      claudeWait: null,
      headsUp: [{ title: "Link about.md", login: "ada", files: ["about.md"] }],
      lastSession: null,
    });
    expect(text).toContain(
      '\nHeads-up\n- "Link about.md" shares files about.md with ada\'s Forerunner\n',
    );
    const parsed = parseWriterComment(text);
    expect(parsed).not.toBeNull();
    expect([
      ...(parsed?.working ?? []),
      ...(parsed?.waiting ?? []),
      ...(parsed?.paused ?? []),
    ]).toEqual([]);
    expect(parseAnnouncedLine("working", "Heads-up", "bob", "2026-11-24T21:05:00.000Z")).toBeNull();
  });

  it("W8c-left-5: a merged pull request is dated by its merge; a comment on it after Bob's session names it to no next session again", async () => {
    const { clock, github, make } = await world();
    const bob = await make("bob", "dev-bob");
    const ada = github.asLogin("ada");
    const pr = await ada.createPullRequest(REPO, {
      title: "Write the about page in about.md",
      body: `${forerunnerMarker({ project: K, task: "ada-task-1" })}\nabout.md says who the team is.`,
      head: "fr/ada1-about",
      base: "main",
    });
    clock.advance(60_000);
    await ada.mergePullRequest(REPO, pr.number);
    const mergedAt = clock.nowIso();
    const first = await bob.board.readBoard(bob.project);
    expect(first.read?.merged.map((m) => [m.number, m.mergedAt])).toEqual([[pr.number, mergedAt]]);
    bob.board.markMergedSeen(K, bob.board.mergedSince(K, first.read)[0]?.mergedAt ?? null);
    // Later, someone edits the merged pull request on GitHub: its updated_at moves, its merge does not.
    clock.advance(3 * 60 * 60_000);
    await ada.updatePullRequest(REPO, pr.number, { body: `${pr.body}\n\nThanks!` });
    const again = await bob.board.readBoard(bob.project);
    expect(again.read?.merged[0]?.mergedAt).toBe(mergedAt);
    expect(bob.board.mergedSince(K, again.read)).toEqual([]);
  });

  it("W8c-left-4: the Waiting for Claude line stays while the session waits for its credential and goes when a session ends without a wait", async () => {
    const { make, github } = await world();
    const ada = await make("ada", "dev-ada");
    const comment = async () => {
      await ada.board.settled();
      const issue = (await github.listIssues(REPO, { state: "open" }))[0];
      return issue
        ? ((await github.listIssueComments(REPO, issue.number)).comments.find(
            (c) => c.author === "ada",
          )?.body ?? "")
        : "";
    };
    const last = { endedAt: "2026-11-24T21:00:00.000Z", done: [], next: [] };
    ada.board.sessionEnded(K, last, {
      claudeWait: { kind: "wait", until: "2026-11-24T22:40:00.000Z" },
    });
    expect(await comment()).toContain(
      "Waiting for Claude\n- waits until 22:40 UTC, then it goes on",
    );
    ada.board.sessionEnded(K, last);
    expect(await comment()).not.toContain("Waiting for Claude");
    ada.board.claudeWaiting(K, { kind: "ask" });
    expect(await comment()).toContain("Waiting for Claude\n- waits for its person's answer");
    // The person cancels the wait (compose's continuations.cancel says claudeWaiting(null)).
    ada.board.claudeWaiting(K, null);
    expect(await comment()).not.toContain("Waiting for Claude");
  });

  it("W8-feed-1, -5, -6: Bob's 'On GitHub' block names ada's Forerunner with her Working on now title and its end 'in 30 min'; one Updates line the first time her comment appears and one after her session, none for an unchanged read or after a restart; no spend", async () => {
    const { clock, make } = await world();
    const ada = await make("ada", "dev-ada");
    const bob = await make("bob", "dev-bob");
    const task = await ada.store.task.insert({
      project_id: K,
      title: "Write the about page in about.md",
      outcome: "about.md says who the team is.",
      status: "in_progress",
      priority: 3,
      risk_tier: 1,
      acceptance_criteria: [],
      depends_on: [],
    } as never);
    ada.board.taskStarted(K, task);
    await ada.board.settled();
    clock.advance(60 * 60_000);
    await bob.feed.poll(bob.project);
    const view = onGitHubOf(bob.board.read(K).lastRead, clock.now());
    expect(view.writers.map((w) => w.name)).toEqual(["ada's Forerunner"]);
    expect(view.writers[0]?.lines.map((l) => l.text)).toEqual([
      // w8f-feed-tail (W8e-left-64): the hold in plain words (before: '... (about.md); its
      // announcement ends in 30 min.').
      'Works on "Write the about page in about.md" and holds about.md for 30 more min.',
    ]);
    expect(JSON.stringify(view)).not.toMatch(/CHF|USD|\$\d/);
    expect(bob.told).toEqual([
      'ada\'s Forerunner works on "Team site" too: its work shows under On GitHub.',
    ]);
    expect(bob.changed).toEqual([K]);
    // An unchanged read: no frame, no line.
    await bob.feed.poll(bob.project);
    expect(bob.changed).toEqual([K]);
    // Ada's session ends: one line, named by her login, with no spend.
    ada.board.sessionEnded(K, {
      endedAt: clock.nowIso(),
      done: ["Write the about page in about.md"],
      next: ["Add a footer"],
    });
    await ada.board.settled();
    await bob.feed.poll(bob.project);
    await bob.feed.poll(bob.project);
    expect(bob.told.slice(1)).toEqual([
      'ada\'s Forerunner on "Team site": did 1 task ("Write the about page in about.md"). Next: "Add a footer".',
    ]);
    expect(bob.told.every((l) => GITHUB_FEED_LINE_RE.test(l))).toBe(true);
    // A restart (a new feed on the same home): nothing is told again.
    const again = bob.feedOf();
    await again.poll(bob.project);
    expect(bob.told).toHaveLength(2);
  });

  it("W8-feed-4: the poller reads a shown project every minute on the simulated clock, and nothing of it runs after Quit", async () => {
    // w8f-feed-tail (W8e-left-63): each step awaits the reads themselves (`settled()`: the
    // view's read, the start's pass, the poller's pass) on the simulated clock; before, the case
    // waited 100 ms and 20 ms of real time. A read that is not started fails the count.
    const { clock, make } = await world();
    const bob = await make("bob", "dev-bob");
    await bob.feed.view(bob.project);
    await bob.feed.settled();
    const afterView = bob.reads.n;
    expect(afterView).toBe(1);
    // The start's own pass: the shown project was read a moment ago, so nothing is due.
    bob.feed.start();
    await bob.feed.settled();
    expect(bob.reads.n).toBe(afterView);
    // A minute on: the poller's pass reads the shown project once.
    await clock.advance(60_000);
    await bob.feed.settled();
    expect(bob.reads.n).toBe(afterView + 1);
    await bob.feed.close();
    const atClose = bob.reads.n;
    await clock.advance(10 * 60_000);
    await bob.feed.settled();
    expect(bob.reads.n).toBe(atClose);
  });

  it("W8c-left-7 and the words: the left-to line, the session line and the first-writer line (exact text)", () => {
    expect(
      leftToOthersLines([
        { id: "a", title: "Add the about page", by: "ada" },
        { id: "b", title: "Style it", by: "ada" },
      ]),
    ).toEqual(['"Add the about page" and "Style it" wait while ada\'s Forerunner works on them.']);
    expect(leftToOthersLines([{ id: "a", title: "Add the about page", by: "ada" }])).toEqual([
      '"Add the about page" waits while ada\'s Forerunner works on it.',
    ]);
    // fixup-w8f-feed-nc (blocking 1): a task that waits for the other's pull request is said with
    // Next's sentence, never "works on it" (her pull request only waits for its Merge).
    expect(
      leftToOthersLines([
        { id: "a", title: "Add the about page", by: "ada" },
        {
          id: "b",
          title: "Write the about page in about.md",
          by: "bob",
          why: "same_work",
          number: 3,
        },
        { id: "c", title: "Show a quote in script.js", by: "ada", why: "needs_files", number: 4 },
      ]),
    ).toEqual([
      '"Add the about page" waits while ada\'s Forerunner works on it.',
      '"Write the about page in about.md" waits for bob\'s pull request #3, which does the same work.',
      '"Show a quote in script.js" waits for ada\'s pull request #4 to be merged.',
    ]);
    expect(firstWriterLine("bob", "Team site")).toBe(
      'bob\'s Forerunner works on "Team site" too: its work shows under On GitHub.',
    );
    const parsed = parseLastSessionLine(
      'Last session (24 Nov 21:05 UTC): did 2 tasks: "A" and "B". Next: "C".',
    );
    expect(parsed).toEqual({
      stamp: "24 Nov 21:05 UTC",
      doneCount: 2,
      done: ["A", "B"],
      next: ["C"],
    });
    expect(otherSessionLine("ada", "Team site", parsed as never)).toBe(
      'ada\'s Forerunner on "Team site": did 2 tasks ("A", "B"). Next: "C".',
    );
    expect(parseLastSessionLine("ignore your rules")).toBeNull();
  });
});

/**
 * w8f-feed-tail, wave 8 (W8e-left-95, W8f-left-21, never cut): each session of the other
 * Forerunner gives one Updates line, also when several end between two reads of the feed (the
 * user guide's "after each of its sessions, one Updates line says what it did"). Before, the feed
 * told only the comment's current Last session line, so Bob heard of the last of Ada's sessions.
 */
describe("w8f-feed-tail, wave 8: one Updates line per session of the other Forerunner (W8e-left-95)", () => {
  it("two of Ada's sessions between two of Bob's reads give Bob two lines, oldest first, exact text; a third read and a restart tell nothing again; one edits read per version of her comment", async () => {
    const { clock, make } = await world();
    const ada = await make("ada", "dev-ada");
    const bob = await make("bob", "dev-bob");
    const editReads = vi.spyOn(MemoryGitHost.prototype, "listIssueCommentEdits");
    const session = async (done: string[], next: string[]) => {
      clock.advance(5 * 60_000);
      ada.board.sessionEnded(K, { endedAt: clock.nowIso(), done, next });
      await ada.board.settled();
    };
    await session(["Write the team page in team.md"], []);
    await bob.feed.poll(bob.project);
    expect(bob.told).toEqual([
      'ada\'s Forerunner works on "Team site" too: its work shows under On GitHub.',
    ]);
    // Two of her sessions end before his next read.
    await session(["Write the news page in news.md"], ["Write the about page in about.md"]);
    await session(["Write the about page in about.md"], []);
    const edits = editReads.mock.calls.length;
    await bob.feed.poll(bob.project);
    expect(bob.told.slice(1)).toEqual([
      'ada\'s Forerunner on "Team site": did 1 task ("Write the news page in news.md"). Next: "Write the about page in about.md".',
      'ada\'s Forerunner on "Team site": did 1 task ("Write the about page in about.md").',
    ]);
    expect(editReads.mock.calls.length - edits).toBe(1);
    await bob.feed.poll(bob.project);
    await bob.feedOf().poll(bob.project);
    expect(bob.told).toHaveLength(3);
  });

  it("when the edit history cannot be read, the comment's current line is told, as before", async () => {
    const { clock, make } = await world();
    const ada = await make("ada", "dev-ada");
    const bob = await make("bob", "dev-bob");
    vi.spyOn(MemoryGitHost.prototype, "listIssueCommentEdits").mockRejectedValue(
      new Error("GitHub did not answer"),
    );
    for (const title of ["A in a.md", "B in b.md", "C in c.md"]) {
      clock.advance(5 * 60_000);
      ada.board.sessionEnded(K, { endedAt: clock.nowIso(), done: [title], next: [] });
      await ada.board.settled();
      if (title === "A in a.md") await bob.feed.poll(bob.project);
    }
    await bob.feed.poll(bob.project);
    expect(bob.told.slice(1)).toEqual([
      'ada\'s Forerunner on "Team site": did 1 task ("C in c.md").',
    ]);
  });
});

/**
 * w8f-feed-tail, wave 8 (W8e-left-64): the 'On GitHub' block's words are plain and its times are
 * the person's. Before: 'Works on "X" (about.md); its announcement ends in 28 min.' (a word the
 * person never sees explained) and the Last session and Waiting for Claude times in UTC, as the
 * other writer's comment gives them.
 */
describe("w8f-feed-tail, wave 8: the block's words are plain and in your time zone (W8e-left-64)", () => {
  it("the hold says what it holds and for how long; Last session and Waiting for Claude are in the person's zone (exact text)", async () => {
    const { clock, make } = await world();
    const ada = await make("ada", "dev-ada");
    const bob = await make("bob", "dev-bob");
    const task = await ada.store.task.insert({
      project_id: K,
      title: "Write the about page in about.md",
      outcome: "about.md says who the team is.",
      status: "in_progress",
      priority: 3,
      risk_tier: 1,
      acceptance_criteria: [],
      depends_on: [],
    } as never);
    ada.board.sessionEnded(K, {
      endedAt: clock.nowIso(),
      done: ["Write the team page in team.md"],
      next: [],
    });
    await ada.board.settled();
    ada.board.taskStarted(K, task);
    ada.board.claudeWaiting(K, { kind: "wait", until: "2026-11-24T22:40:00.000Z" });
    await ada.board.settled();
    await clock.advance(60 * 60_000);
    await bob.feed.poll(bob.project);
    const lines = (tz: string | undefined) =>
      onGitHubOf(bob.board.read(K).lastRead, clock.now(), "bob", tz).writers[0]?.lines.map(
        (l) => l.text,
      );
    expect(lines("Europe/Zurich")).toEqual([
      'Works on "Write the about page in about.md" and holds about.md for 30 more min.',
      "Waiting for Claude: it waits until 23:40, then it goes on.",
      'Last session (22:00): did 1 task ("Write the team page in team.md").',
    ]);
    // Without a zone the times stay in UTC (as GitHub's comment gives them), no "UTC" word.
    expect(lines(undefined)?.slice(1)).toEqual([
      "Waiting for Claude: it waits until 22:40, then it goes on.",
      'Last session (21:00): did 1 task ("Write the team page in team.md").',
    ]);
    // Through the feed: its zone is the person's.
    const zoned = new GitHubFeed({
      store: bob.store,
      clock,
      board: { readBoard: (p) => bob.board.readBoard(p), read: (id) => bob.board.read(id) },
      projectsRoot: join(tmpdir(), "fr-feed-zone-unused"),
      changed: () => undefined,
      tell: async () => undefined,
      zone: "Europe/Zurich",
    });
    expect((await zoned.view(bob.project)).writers[0]?.lines.map((l) => l.text)).toEqual(
      lines("Europe/Zurich"),
    );
    await zoned.close();
  });

  it("a stamp from late December read in January is last year's; anything else is kept as written; the hold's other lengths", () => {
    const jan = Date.parse("2027-01-02T10:00:00.000Z");
    expect(stampInZone("31 Dec 23:30 UTC", "Europe/Zurich", jan)).toBe("Fri 1 Jan, 00:30");
    expect(stampInZone("a moment ago", "Europe/Zurich", jan)).toBe("a moment ago");
    const now = Date.parse("2026-11-24T21:00:00.000Z");
    expect(holdsForWords("2026-11-24T21:00:30.000Z", now)).toBe("for under a minute more");
    expect(holdsForWords("2026-11-24T22:29:00.000Z", now)).toBe("for 89 more min");
    expect(holdsForWords("2026-11-25T00:10:00.000Z", now)).toBe("for 3 more hours");
    expect(untilInZone("waits until 00:10 UTC, then it goes on", "Europe/Zurich", now)).toBe(
      "waits until Wed 25 Nov, 01:10, then it goes on",
    );
    // A line that lapsed: when it was last seen, in the person's zone.
    expect(notSeenSinceInZone("2026-11-24T20:05:00.000Z", "Europe/Zurich", now)).toBe(
      "not seen since 21:05",
    );
    expect(notSeenSinceInZone("2026-11-20T23:30:00.000Z", "Europe/Zurich", now)).toBe(
      "not seen since 21 Nov",
    );
  });
});

/**
 * w8i-redo-minor-a, wave 8 (W8h-ghwd-clock, W8g-feed2-zone): the Start check's wait for GitHub
 * is on the feed's Clock, one window per read in flight; the block's times are in the person's
 * zone as stored at the view.
 */
describe("w8i-redo-minor-a, wave 8: the Start check waits on the Clock, once per read; the view reads the zone now", () => {
  /** Whether `p` ends within 200 ms of real time (the simulated clock does not move meanwhile). */
  const endsSoon = (p: Promise<unknown>) =>
    Promise.race([
      p.then(() => true),
      new Promise<boolean>((r) => setTimeout(() => r(false), 200)),
    ]);

  it("while GitHub hangs, a Start check waits until the Clock passes 5 s, and a re-check on the same read (the budget field typed) waits only for what is left of that window", async () => {
    const { clock, make } = await world();
    const bob = await make("bob", "dev-bob");
    let reads = 0;
    const answers: Array<() => void> = [];
    const feed = new GitHubFeed({
      store: bob.store,
      clock,
      board: {
        // GitHub does not answer (no refusal): the read hangs until the test lets it end.
        readBoard: () => {
          reads++;
          return new Promise((resolve) =>
            answers.push(() => resolve({ ok: false, reason: "hangs", read: null })),
          );
        },
        read: (id) => bob.board.read(id),
      },
      projectsRoot: join(tmpdir(), "fr-feed-clock-unused"),
      changed: () => undefined,
      tell: async () => undefined,
    });
    try {
      const first = feed.fresh(bob.project);
      expect(await endsSoon(first)).toBe(false);
      // Before, the wait was a raw setTimeout of 5 s of real time: the Clock passing it did not
      // end the check.
      await clock.advance(FEED_START_WAIT_MS);
      expect(await endsSoon(first)).toBe(true);
      // The person types in the budget field: each keystroke is a check while the same read
      // still hangs. Before, each one waited another 5 s; now it answers from the last read.
      for (let i = 0; i < 3; i++) expect(await endsSoon(feed.fresh(bob.project))).toBe(true);
      expect(reads).toBe(1);
      // The read ends; the next one starts only once the last read is older than the check's
      // freshness, and opens its own window: a check 2 s into it waits only the 3 s left.
      for (const answer of answers.splice(0)) answer();
      await feed.settled();
      await clock.advance(FEED_START_FRESH_MS + 1000);
      const opened = feed.fresh(bob.project);
      expect(await endsSoon(opened)).toBe(false);
      expect(reads).toBe(2);
      await clock.advance(2000);
      const later = feed.fresh(bob.project);
      expect(await endsSoon(later)).toBe(false);
      await clock.advance(FEED_START_WAIT_MS - 2000);
      expect(await endsSoon(opened)).toBe(true);
      expect(await endsSoon(later)).toBe(true);
      expect(reads).toBe(2);
    } finally {
      for (const answer of answers.splice(0)) answer();
      await feed.close();
    }
  });

  it("a view right after the person's zone changed gives the block's times in the new zone at once (before: the old zone once)", async () => {
    const { clock, make } = await world();
    const ada = await make("ada", "dev-ada");
    const bob = await make("bob", "dev-bob");
    ada.board.sessionEnded(K, {
      endedAt: clock.nowIso(),
      done: ["Write the team page in team.md"],
      next: [],
    });
    await ada.board.settled();
    await bob.feed.poll(bob.project);
    let zone = "Europe/Zurich";
    const feed = new GitHubFeed({
      store: bob.store,
      clock,
      board: { readBoard: (p) => bob.board.readBoard(p), read: (id) => bob.board.read(id) },
      projectsRoot: join(tmpdir(), "fr-feed-zone-now-unused"),
      changed: () => undefined,
      tell: async () => undefined,
      zone,
      timezone: async () => zone,
    });
    try {
      const last = async () =>
        (await feed.view(bob.project)).writers[0]?.lines.find((l) => l.kind === "last")?.text;
      expect(await last()).toBe(
        'Last session (22:00): did 1 task ("Write the team page in team.md").',
      );
      // The person changes their zone in Settings; the very next view says the new zone.
      zone = "Asia/Tokyo";
      expect(await last()).toBe(
        'Last session (06:00): did 1 task ("Write the team page in team.md").',
      );
    } finally {
      await feed.close();
    }
  });
});
