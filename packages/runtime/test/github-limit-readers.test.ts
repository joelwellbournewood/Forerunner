import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import {
  type GitHost,
  GitHubHost,
  MemoryGitHost,
  type PullRequestInfo,
  type TakeOutGitResult,
} from "@forerunner/capabilities";
import { ForerunnerError, join, SimulatedClock } from "@forerunner/platform";
import { openStore, type StateStore } from "@forerunner/state";
import { FakeGitHost } from "@forerunner/testenv";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readTools } from "../src/conversation/read-tools.ts";
import { moreEventLines } from "../src/daemon/event-lines.ts";
import { loadTaskDisplayContext, taskDisplay } from "../src/daemon/task-display.ts";
import { MAX_MERGE_ATTEMPTS } from "../src/loop/merge.ts";
import { createRefusedSentence } from "../src/loop/repo-create-words.ts";
import { StatusBoard } from "../src/loop/status-board.ts";
import { statusNotReadLine } from "../src/loop/status-read.ts";
import { TaskTakeOut } from "../src/loop/take-out.ts";
import { MERGE_WAITS } from "../src/session/result.ts";
import type { TaskExecutor } from "../src/session/runner.ts";
import { RepositoryUse } from "../src/sources/repository-use.ts";
import { loopWorld } from "./loop-helpers.ts";
import { recordWorld } from "./merge-world.ts";

/**
 * live-early fixup 2 (W8j-stf-sourcewords, the binding rule "fix the whole rule on every path"):
 * every reader of GitHub's rate limit, but the two presses the real-daemon file
 * (apps/ui/test/real-daemon-github-limit.test.ts) drives through the UI's client, in one table.
 * The errors are the GitHub host's own, made against the stand-in GitHub answering its secondary
 * limit (`FakeGitHost.secondaryLimit`): a 403 with a Retry-After of an hour, and a 429 without
 * one, on a read (GET) and on a change (POST). Each reader gets the error where GitHub would
 * give it and must say it is GitHub's limit, on reads or on changes as the refused request was,
 * and when it lifts in the person's zone (Zurich); never "GitHub did not answer", never that the
 * token has no access, never a change called a read. Before the fix each said "GitHub did not
 * answer" (or, for a repository create in an organization, that the account may not create).
 */

const ZONE = "Europe/Zurich";
/** The GitHub host's clock when it is refused: the limit lifts an hour later, 15:02 in Zurich. */
const NOW = "2026-12-05T13:02:00.000Z";
const AT = "5 December 15:02";

/** "5 December 15:02": a day and a time in Zurich, as every reader says when a limit lifts. */
function zurichTime(ms: number): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: ZONE,
  }).formatToParts(new Date(ms));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("day")} ${get("month")} ${get("hour")}:${get("minute")}`;
}

interface Limits {
  /** A 403 with a Retry-After of an hour on a change (an issue write). */
  changeTimed: unknown;
  /** A 429 without a Retry-After on a change. */
  changeFew: unknown;
  /** A 403 with a Retry-After of an hour on a read (the repository). */
  readTimed: unknown;
  /** A 429 without a Retry-After on a read. */
  readFew: unknown;
}

const work = mkdtempSync(join(tmpdir(), "fr-github-limit-"));
let host: FakeGitHost;
const limits = {} as Limits;

beforeAll(async () => {
  host = await FakeGitHost.start({ rootDir: join(work, "host") });
  host.createUser({ login: "alice", name: "Alice", email: "alice@example.test" });
  await host.createRepo({ owner: "alice", name: "kite", private: true, defaultBranch: "main" });
  const token = host.createToken({ owner: "alice", kind: "classic", scopes: ["repo"] }).token;
  const github = new GitHubHost({
    token,
    baseUrl: host.baseUrl,
    clock: new SimulatedClock(NOW),
  });
  const repo = { owner: "alice", name: "kite" };
  const refusal = async (
    limit: NonNullable<FakeGitHost["secondaryLimit"]>,
    call: () => Promise<unknown>,
  ) => {
    host.secondaryLimit = limit;
    try {
      return await call().then(
        () => {
          throw new Error("GitHub answered under its limit");
        },
        (e: unknown) => e,
      );
    } finally {
      host.secondaryLimit = null;
    }
  };
  const write = () => github.createIssue(repo, { title: "Status", body: "b" });
  const read = () => github.getRepo(repo);
  limits.changeTimed = await refusal({ status: 403, retryAfterSec: 3600, method: "POST" }, write);
  limits.changeFew = await refusal({ status: 429, method: "POST" }, write);
  limits.readTimed = await refusal({ status: 403, retryAfterSec: 3600, method: "GET" }, read);
  limits.readFew = await refusal({ status: 429, method: "GET" }, read);
  for (const e of Object.values(limits))
    expect(e).toMatchObject({ code: "provider_rate_limit", retryable: true });
}, 60_000);

afterAll(async () => {
  await host?.stop();
  rmSync(work, { recursive: true, force: true });
});

/** A host every call of which (or the named ones) GitHub's limit refuses with `e`. */
function limited<T extends object>(inner: T, e: () => unknown, only?: RegExp): T {
  return new Proxy(inner, {
    get(target, prop) {
      if (prop === "then") return undefined;
      const value = Reflect.get(target, prop);
      if (typeof value !== "function") return value;
      if (only && !only.test(String(prop)))
        return (...args: unknown[]) => (value as (...a: unknown[]) => unknown).apply(target, args);
      return () => Promise.reject(e());
    },
  });
}

/** Words no reader may say for GitHub's rate limit. */
const NEVER = /did not answer|when GitHub answers|token|no access|cannot create|refused it/;

// ---------------------------------------------------------------------------------------------
// The readers, each with the words it says under the limit.
// ---------------------------------------------------------------------------------------------

/** Take this work out (merged-actions), its host and git step stood in. */
async function takeOutWorld(opts: { pr?: unknown; git?: unknown; open?: unknown }) {
  const clock = new SimulatedClock("2026-11-08T10:00:00Z");
  const store = await openStore({ url: "sqlite::memory:", clock });
  const human = await store.human.insert({ name: "Ada", email: "a@example.test" });
  const agent = await store.agent.insert({ name: "Alice", owner_human_id: human.id });
  const project = await store.project.insert({ name: "Shop", goal: "g", repos: ["o/shop"] });
  const task = await store.task.insert({
    project_id: project.id,
    title: "Add the cart",
    status: "done",
    pr_url: "https://github.com/o/shop/pull/4",
    branch: "fr/aaaa-add-the-cart",
  });
  const gitHost = {
    getPullRequest: async () => {
      if (opts.pr) throw opts.pr;
      return {
        number: 4,
        merged: true,
        state: "closed",
        mergeCommitSha: "m".repeat(40),
        head: { ref: "fr/aaaa-add-the-cart", sha: "h".repeat(40) },
        base: { ref: "main", sha: "b".repeat(40) },
      } as unknown as PullRequestInfo;
    },
    listPullRequests: async () => [],
    createPullRequest: async () => {
      if (opts.open) throw opts.open;
      return { number: 9, htmlUrl: "https://github.com/o/shop/pull/9" } as PullRequestInfo;
    },
  } as unknown as GitHost;
  const git = {
    takeOut: async (): Promise<TakeOutGitResult> => {
      if (opts.git) throw opts.git;
      return {
        kind: "pushed",
        branch: "fr/aaaa-add-the-cart-take-out",
        base: "main",
        repo: { owner: "o", name: "shop" },
        how: "squash",
        commits: ["m".repeat(40)],
      };
    },
  };
  const takeOut = new TaskTakeOut({
    store,
    host: gitHost,
    git,
    humanId: human.id,
    agentId: agent.id,
    timeZone: async () => ZONE,
  });
  try {
    return (await takeOut.takeOut(task.id)).sentence;
  } finally {
    await store.close();
  }
}

/** New project, Work together and Take it over: the repository read GitHub's limit refused. */
async function repositoryUse(
  e: unknown,
  ask: (use: RepositoryUse, store: StateStore) => Promise<unknown>,
): Promise<string> {
  const clock = new SimulatedClock("2026-03-05T08:00:00.000Z");
  const store = await openStore({ url: "sqlite::memory:", clock });
  try {
    const use = new RepositoryUse({
      store,
      clock,
      host: async () => limited(new MemoryGitHost("alice"), () => e),
      timezone: async () => ZONE,
    });
    const out = await ask(use, store).catch((err: unknown) => err);
    return out instanceof Error ? out.message : String(out);
  } finally {
    await store.close();
  }
}

const KITE = "01a1a000-0000-7000-8000-00000000c1ab";

/** The status issue's writer and reader (w8-status-write, w8-status-read) on `team/shared`. */
async function statusBoard(opts: { write?: unknown; read?: unknown }) {
  const clock = new SimulatedClock("2026-11-24T21:00:00.000Z");
  const github = new MemoryGitHost("github-setup");
  github.now = () => clock.nowIso();
  const repo = { owner: "team", name: "shared" };
  await github.createRepo({ ...repo, private: true });
  github.setCollaboratorRole(repo, "github-setup", "admin");
  github.setCollaboratorRole(repo, "ada", "write");
  const store = await openStore({ url: "sqlite::memory:", clock });
  const root = mkdtempSync(join(tmpdir(), "fr-github-limit-status-"));
  const human = await store.human.insert({ name: "ada", email: "ada@example.test" });
  await store.agent.insert({ name: "Ada's agent", owner_human_id: human.id, kind: "principal" });
  const project = await store.project.insert({
    id: "0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b",
    name: "Team site",
    goal: "A small site",
    repos: ["team/shared"],
    autonomy_level: 2,
  });
  const ada = github.asLogin("ada");
  const board = new StatusBoard({
    store,
    clock,
    host: async () =>
      opts.write
        ? limited(
            ada,
            () => opts.write,
            /^(createIssue|commentOnIssue|updateIssueComment|updateIssue)$/,
          )
        : opts.read
          ? limited(ada, () => opts.read)
          : ada,
    writerId: () => "dev-ada",
    agentName: async () => "Ada's agent",
    projectsRoot: join(root, "projects"),
    bodyIntervalMs: 0,
    retryMs: 3_600_000,
    timeZone: async () => ZONE,
  });
  try {
    if (opts.write) {
      board.sessionEnded(project.id, { endedAt: "2026-11-24T21:10:00.000Z", done: [], next: [] });
      await board.settled();
      return board.words(project, ZONE).sentence ?? "";
    }
    const read = await board.readBoard(project);
    return statusNotReadLine(read.reason ?? "", read.read?.at ?? null, clock.now());
  } finally {
    await board.close({ withinMs: 0 }).catch(() => undefined);
    await store.close();
    rmSync(root, { recursive: true, force: true });
  }
}

/** Chat's files_list on a repository project with a finished task's pull request. */
async function filesList(e: unknown): Promise<string> {
  const w = await loopWorld();
  try {
    await w.store.project.patch(w.project, { repos: ["o/game"] });
    await w.addTask("Add the page", {
      status: "done",
      branch: "fr/4",
      pr_url: "https://github.com/o/game/pull/4",
    });
    const tool = readTools({
      store: w.store,
      projectId: w.project,
      humanId: w.human,
      openPullRequests: async () => {
        throw e;
      },
      recall: { nowMs: w.clock.now(), timeZone: ZONE } as never,
    }).find((t) => t.name === "files_list");
    const out = await tool?.execute({} as never, {} as never);
    return String((out as { content?: unknown })?.content ?? "");
  } finally {
    await w.close();
  }
}

/** A task's run that GitHub's limit stopped (its pull request, a push's read): its log line. */
async function runStopped(e: unknown): Promise<string> {
  const w = await loopWorld();
  try {
    await w.addTask("Add the page");
    const executor: TaskExecutor = {
      async execute() {
        throw e;
      },
    };
    await w.start(w.runner(executor));
    const finished = w.events.find((x) => x.type === "task.finished");
    return String(finished?.payload.summary ?? "");
  } finally {
    await w.close();
  }
}

interface Row {
  reader: string;
  said: () => Promise<string>;
  want: string;
}

const rows: Row[] = [
  {
    reader: "repository create, in an organization (repo-create-words createRefusedSentence)",
    said: async () =>
      createRefusedSentence(
        { fullName: "acme/kite", owner: "acme", accountKind: "Organization" },
        limits.changeTimed,
        ZONE,
      ),
    want: `GitHub's limit on changes is reached until ${AT}, so acme/kite was not created. Try again then.`,
  },
  {
    reader: "repository create, personal (repo-create-words createRefusedSentence)",
    said: async () =>
      createRefusedSentence(
        { fullName: "alice/kite", owner: "alice", accountKind: "User" },
        limits.changeFew,
        ZONE,
      ),
    want: "GitHub's limit on changes is reached for a few minutes, so alice/kite was not created. Try again in a few minutes.",
  },
  {
    reader: "Take this work out: the pull request's read (take-out.ts)",
    said: () => takeOutWorld({ pr: limits.readFew }),
    want: "GitHub's limit on reads is reached for a few minutes, so nothing was taken out. Try again in a few minutes.",
  },
  {
    reader: "Take this work out: the take-out branch (take-out.ts)",
    said: () => takeOutWorld({ git: limits.changeTimed }),
    want: `GitHub's limit on changes is reached until ${AT}, so "Add the cart" was not taken out. Try again then.`,
  },
  {
    reader: "Take this work out: its pull request (take-out.ts)",
    said: () => takeOutWorld({ open: limits.changeTimed }),
    want: `GitHub's limit on changes is reached until ${AT}, so the pull request that takes "Add the cart" out did not open: open fr/aaaa-add-the-cart-take-out on GitHub.`,
  },
  {
    reader: "New project's Work together (repository-use.ts check)",
    said: () =>
      repositoryUse(limits.readTimed, (use) =>
        use.check(["o/kite"], { together: { project: KITE } }),
      ),
    want: `GitHub's limit on reads is reached until ${AT}, so the project cannot be checked. Try again then.`,
  },
  {
    reader: "the Overview's Take it over (repository-use.ts takeOverFacts)",
    said: () =>
      repositoryUse(limits.readFew, async (use, store) =>
        use.takeOverFacts((await store.project.insert({ name: "Kite", repos: ["o/kite"] })).id),
      ),
    want: "GitHub's limit on reads is reached for a few minutes, so the repository cannot be checked. Try again in a few minutes.",
  },
  {
    reader: "the Overview's Work together (repository-use.ts togetherJoinFacts)",
    said: () =>
      repositoryUse(limits.readTimed, async (use, store) =>
        use.togetherJoinFacts((await store.project.insert({ name: "Kite", repos: ["o/kite"] })).id),
      ),
    want: `GitHub's limit on reads is reached until ${AT}, so the project cannot be checked. Try again then.`,
  },
  {
    reader: "Undo of a take-over (repository-use.ts takeOverUndoBlocked)",
    said: () =>
      repositoryUse(limits.readTimed, async (use, store) =>
        use.takeOverUndoBlocked(
          (await store.project.insert({ name: "Kite", repos: ["o/kite"] })).id,
          "",
          null,
        ),
      ),
    want: `GitHub's limit on reads is reached until ${AT}, so the repository cannot be checked. Try again then`,
  },
  {
    reader: "the status issue's write: Settings and the Docs tab (status-board.ts words)",
    said: () => statusBoard({ write: limits.changeTimed }),
    want: `Status on GitHub: not written yet; GitHub's limit on changes is reached until ${AT}, then it is written.`,
  },
  {
    reader: "the status issue's read: the session log (status-board.ts readBoard)",
    said: () => statusBoard({ read: limits.readFew }),
    want: "GitHub status not read: GitHub's limit on reads is reached for a few minutes; it was not read before.",
  },
  {
    reader: "Chat's files_list (read-tools.ts)",
    said: () => filesList(limits.readTimed),
    want: `Whether its pull requests are merged is not known: GitHub's limit on reads is reached until ${AT}.`,
  },
  {
    reader: "a task's run GitHub's limit stopped: its log line (runner.ts)",
    said: () => runStopped(limits.changeTimed),
    want: `GitHub's limit on changes is reached until ${AT}, so this run stopped.`,
  },
];

describe("live-early fixup 2: GitHub's rate limit on every reader (W8j-stf-sourcewords)", () => {
  it.each(rows)(
    "$reader",
    async ({ said, want }) => {
      const text = await said();
      expect(text).toContain(want);
      expect(text).not.toMatch(NEVER);
    },
    60_000,
  );
});

describe("live-early fixup 2: GitHub's rate limit on a merge (W8j-stf-sourcewords)", () => {
  it("a merge GitHub's limit refused in the session waits and is tried again: the session log, the record, the Tasks row and the result say GitHub's limit on changes and when it lifts; a day of it says so, never that GitHub did not answer", async () => {
    // As GitHub answers the merge itself: a 403 with a Retry-After of an hour.
    const m = await recordWorld({ level: 2, mode: "after_review", timeZone: ZONE });
    m.host.secondaryLimit = {
      status: 403,
      retryAfterSec: 3600,
      method: "PUT",
      path: /\/pulls\/\d+\/merge$/,
    };
    const before = m.w.clock.now();
    const t = await m.runTask("Add feature");
    const after = m.w.clock.now();
    const pr = (await m.pr(t.id)).number;
    expect((await m.pr(t.id)).merged).toBe(false);
    // The time GitHub said (an hour after it answered), in Zurich.
    const sentences = [before, after].map(
      (ms) =>
        `GitHub's limit on changes is reached until ${zurichTime(ms + 3_600_000)}, so #${pr} is not merged yet: Forerunner tries the merge again.`,
    );
    const record = await m.record(t.id);
    expect(record).toMatchObject({ state: "waiting_checks", last_outcome: "rate_limited" });
    expect(sentences).toContain(record.sentence);
    // The session log's line of it.
    const left = m.w.events.find((e) => e.type === "pr.left_open");
    expect(moreEventLines("pr.left_open", left?.payload ?? {})).toBe(
      `GitHub's limit on changes held up pull request #${pr}: Forerunner tries the merge again.`,
    );
    // The Tasks row.
    const tasks = await m.w.store.task.list({ project_id: m.w.project } as never);
    const ctx = await loadTaskDisplayContext(m.w.store, tasks, null);
    const row = taskDisplay(await m.w.store.task.mustGet(t.id), ctx);
    expect(row.label).toBe("Accepted · merges once GitHub's limit lifts");
    expect(sentences).toContain(row.detail);
    // The session's result.
    const [session] = await m.w.store.session.forProject(m.w.project);
    expect(session?.summary).toContain(
      "1 reviewed pull request merges once GitHub's limit lifts; Forerunner tries again.",
    );
    expect(MERGE_WAITS.has("rate_limited")).toBe(true);
    for (const said of [record.sentence, row.detail, session?.summary ?? ""])
      expect(said).not.toMatch(NEVER);
    // A day of GitHub's limit: left to the person, saying so.
    await m.w.store.mergeRecord.move(record.id, "waiting_checks", {
      attempts: MAX_MERGE_ATTEMPTS,
    });
    await m.merge.retryWaiting();
    expect(await m.record(t.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "rate_limited",
      sentence: `GitHub's limit has held #${pr} for a day: look at it on GitHub, then merge it.`,
    });
    expect((await m.pr(t.id)).merged).toBe(false);
    m.host.secondaryLimit = null;
  }, 240_000);
});

// A model provider's rate limit carries the same code and is never GitHub's.
it("a model provider's rate limit is no GitHub limit: the repository create sentence keeps its own words", () => {
  const anthropic = new ForerunnerError("provider_rate_limit", "Anthropic rate limit", {
    retryable: true,
    details: { resetAt: "2026-12-05T14:02:00.000Z" },
  });
  expect(
    createRefusedSentence(
      { fullName: "alice/kite", owner: "alice", accountKind: "User" },
      anthropic,
      ZONE,
    ),
  ).not.toMatch(/GitHub's limit/);
});
