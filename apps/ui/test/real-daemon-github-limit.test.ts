// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, ForerunnerError, join, SystemClock } from "@forerunner/platform";
import { SECRET_NAMES } from "@forerunner/runtime/setup/wizard";
import { MemoryVault } from "@forerunner/vault";
import { describe, expect, it } from "vitest";
import { GitHubHost } from "../../../packages/capabilities/src/githost/github.ts";
import { PUSH_HELD_FILE } from "../../../packages/capabilities/src/githost/pr-executor.ts";
import { settleSessions } from "../../../packages/runtime/test/helpers.ts";
import { FakeGitHost } from "../../../testenv/src/githost/fake-git-host.ts";
import type { DaemonClient } from "../src/api/client.ts";
import { composeWithRolePlayer, eventually, youPressMerge } from "./real-daemon-harness.ts";

/**
 * live-early fixup 2 (W8j-stf-sourcewords, the binding rule "fix the whole rule on every path"):
 * GitHub's rate limit on the presses that change something on GitHub, through the UI's own
 * client against the real daemon and the stand-in GitHub, which answers GitHub's secondary
 * limit on demand (`FakeGitHost.secondaryLimit`: a 403 with a Retry-After, or a 429). The
 * sentence the person reads says it is GitHub's limit on changes and when it lifts, in the
 * person's zone; never "GitHub did not answer", never that the token has no access, and never
 * that a change was a read. The time is the daemon's own (the stand-in gives only seconds).
 */

const ZONE = "Europe/Zurich";
const HOUR = 3600;

/**
 * A repository project's world on the stand-in GitHub, in the person's zone (Zurich). `wrap`
 * (live-early fixup 3) puts the daemon's GitHub host behind a switch, for a GitHub that does
 * not answer.
 */
async function limitWorld(
  name: string,
  initialFiles: Record<string, string>,
  wrap: (host: GitHubHost) => GitHubHost = (host) => host,
) {
  const work = mkdtempSync(join(tmpdir(), `fr-ui-real-limit-${name}-`));
  const clock = new SystemClock();
  const host = await FakeGitHost.start({ rootDir: join(work, "host"), clock });
  host.createUser({ login: "alice", name: "Alice", email: "alice@example.test" });
  await host.createRepo({
    owner: "alice",
    name,
    private: true,
    defaultBranch: "main",
    initialFiles,
  });
  const REPO = { owner: "alice", name };
  const token = host.createToken({ owner: "alice", kind: "classic", scopes: ["repo"] }).token;
  const github = new GitHubHost({ token, baseUrl: host.baseUrl, clock });
  const home = join(work, "home");
  mkdirSync(home, { recursive: true });
  const homeEnv = { FORERUNNER_HOME: home };
  const compose = async () => {
    const vault = new MemoryVault();
    await vault.set(SECRET_NAMES.github, token);
    return composeWithRolePlayer(
      {},
      {
        env: homeEnv,
        dirs: appDirs({ env: homeEnv }),
        stateUrl: `sqlite:${join(home, "state.sqlite")}`,
        gitHost: wrap(new GitHubHost({ token, baseUrl: host.baseUrl, clock })),
        vault,
        tryIt: false,
        githostWatch: { enabled: true, pollMs: 86_400_000 },
        config: {
          version: 1,
          profile: "default",
          timezone: ZONE,
          githubApiBase: host.baseUrl,
          anthropicApiBase: "http://an.test",
          repos: [],
          credentials: { github: true, anthropic: false, anthropicSubscription: false },
          stateUrl: `sqlite:${join(home, "state.sqlite")}`,
        },
      },
    );
  };
  return { host, github, REPO, compose, work };
}

/**
 * What the press may say: the limit lifts an hour after GitHub answered, in Zurich's time; the
 * press ran between `before` and `after` (a minute boundary can fall between them). Wall-clock
 * time: the GitHub host reads the stand-in's system clock, not the composition's.
 */
function liftedLines(before: number, after: number, line: (at: string) => string): string[] {
  return [before, after].map((t) => line(zurichTime(t + HOUR * 1000)));
}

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

const prOf = (url: string | null | undefined) => Number(/\/pull\/(\d+)/.exec(url ?? "")?.[1]);

/** One session through the UI's client, waited for until it ends. */
async function runSession(client: DaemonClient, projectId: string) {
  const agentId = (await client.agents())[0]?.id ?? "";
  const started = await client.startSession({ agentId, projectId });
  await eventually(
    async () => (await client.session(started.session?.id ?? "")).status !== "running",
    "the session to end (at least 60 s)",
    async () => (await client.tasks(projectId)).map((t) => `${t.title}=${t.status}`).join(", "),
    60_000,
  );
}

describe("live-early fixup 2: GitHub's rate limit on Close (W8j-stf-sourcewords)", () => {
  it("Close on a cancelled task's pull request while GitHub's secondary limit holds (a 403 with Retry-After, then a 429 without) says it is GitHub's limit on changes and when it lifts in the person's zone, closes nothing and keeps the row; once the limit is gone the same press closes it", async () => {
    const w = await limitWorld("limitclose", { "README.md": "# limitclose\n" });
    const { rt, client } = await w.compose();
    try {
      const project = await youPressMerge(
        rt,
        await client.createProject({
          name: "Kite club",
          goal: "The club's pages",
          repos: ["alice/limitclose"],
        }),
      );
      const a = await client.createTask(project.id, {
        title: "Write kite/about.txt about the club",
        outcome: "kite/about.txt tells the club's story",
        riskTier: 1,
        specialist: "coder",
      });
      await runSession(client, project.id);
      const agentId = (await client.agents())[0]?.id ?? "";
      let arow = await rt.store.task.mustGet(a.id);
      await rt.store.task.reopen(a.id, arow.version, "ready", "Redo asked by you", { agentId });
      arow = await rt.store.task.mustGet(a.id);
      await rt.store.task.transition(a.id, arow.version, "cancelled", "you cancelled it", {
        agentId,
      });
      const prA = prOf((await rt.store.task.mustGet(a.id)).pr_url);
      const cancelledRows = async () =>
        (await client.projectPullRequests(project.id)).waiting
          .filter((r) => r.kind === "cancelled")
          .map((r) => r.number);
      expect(await cancelledRows()).toEqual([prA]);
      const closePath = new RegExp(`/repos/alice/limitclose/pulls/${prA}$`);

      // 1. GitHub's secondary limit: a 403 with a Retry-After of an hour (longer than the host
      // waits by itself).
      w.host.secondaryLimit = {
        status: 403,
        retryAfterSec: HOUR,
        method: "PATCH",
        path: closePath,
      };
      const before = Date.now();
      const limited = await client.closePullRequest(project.id, prA);
      const after = Date.now();
      expect(limited.state).toBe("refused");
      expect(limited.number).toBe(prA);
      expect(
        liftedLines(
          before,
          after,
          (at) =>
            `GitHub's limit on changes is reached until ${at}, so #${prA} was not closed. Try again then.`,
        ),
      ).toContain(limited.sentence);
      expect(limited.sentence).not.toMatch(/did not answer|token|access|reads/);
      expect((await w.github.getPullRequest(w.REPO, prA)).state).toBe("open");
      expect(await cancelledRows()).toEqual([prA]);

      // 2. A 429 without a Retry-After: GitHub's own "a few minutes".
      w.host.secondaryLimit = { status: 429, method: "PATCH", path: closePath };
      expect(await client.closePullRequest(project.id, prA)).toEqual({
        state: "refused",
        sentence: `GitHub's limit on changes is reached for a few minutes, so #${prA} was not closed. Try again in a few minutes.`,
        number: prA,
      });
      expect((await w.github.getPullRequest(w.REPO, prA)).state).toBe("open");
      expect(await cancelledRows()).toEqual([prA]);

      // 3. The limit is gone: the same press closes it.
      w.host.secondaryLimit = null;
      expect(await client.closePullRequest(project.id, prA)).toEqual({
        state: "closed",
        sentence: `Closed #${prA} on GitHub; you can reopen it there.`,
        number: prA,
      });
      expect((await w.github.getPullRequest(w.REPO, prA)).state).toBe("closed");
      expect(await cancelledRows()).toEqual([]);
    } finally {
      w.host.secondaryLimit = null;
      await settleSessions(rt);
      await rt.close();
      await w.host.stop();
      rmSync(w.work, { recursive: true, force: true });
    }
  }, 240_000);
});

describe("live-early fixup 2: GitHub's rate limit on the take-over's Try again (W8j-stf-sourcewords)", () => {
  const KITE_ID = "01a1a000-0000-7000-8000-00000000c1ab";
  const marker = (project: string, name: string) =>
    `${JSON.stringify({ schema: 1, project, name }, null, 2)}\n`;

  it("a take-over whose docs pull request GitHub's secondary limit refused offers Try again; pressed while the limit holds (a 403 with Retry-After, then a 429 without), it says GitHub's limit on changes and when it lifts in the person's zone and keeps the line; once the limit is gone it opens the pull request", async () => {
    const w = await limitWorld("limitkite", {
      "README.md": "# limitkite\n",
      ".forerunner/project.json": marker(KITE_ID, "Kite club"),
    });
    const { rt, client } = await w.compose();
    const openPath = /\/repos\/alice\/limitkite\/pulls$/;
    try {
      // The take-over's own docs pull request meets GitHub's limit: the line says it could not
      // be opened and offers Try again.
      w.host.secondaryLimit = { status: 403, retryAfterSec: HOUR, method: "POST", path: openPath };
      const made = await client.createProject({
        name: "Kite flyers",
        goal: "Fly kites",
        repos: ["alice/limitkite"],
        switch: true,
        takeOver: { projects: [KITE_ID] },
      });
      const line = {
        kind: "elsewhere",
        outcome: "took_over_no_pull_request",
        tryAgainLine: "Tries again to open the docs pull request that names this project.",
      };
      expect((await client.project(made.id)).repositoryElsewhere).toMatchObject(line);

      // 1. Try again while the limit holds: a 403 with a Retry-After of an hour.
      const before = Date.now();
      const limited = await client.retryTakeOver(made.id);
      const after = Date.now();
      expect(limited.state).toBe("refused");
      expect(limited.prUrl).toBeNull();
      expect(
        liftedLines(
          before,
          after,
          (at) =>
            `GitHub's limit on changes is reached until ${at}, so the docs pull request still could not be opened. Try again then.`,
        ),
      ).toContain(limited.sentence);
      expect(limited.sentence).not.toMatch(/did not answer|token|push to/);
      expect((await client.project(made.id)).repositoryElsewhere).toMatchObject(line);
      expect(await w.github.listPullRequests(w.REPO, { state: "open" })).toEqual([]);

      // 2. A 429 without a Retry-After: GitHub's own "a few minutes".
      w.host.secondaryLimit = { status: 429, method: "POST", path: openPath };
      expect(await client.retryTakeOver(made.id)).toEqual({
        state: "refused",
        sentence:
          "GitHub's limit on changes is reached for a few minutes, so the docs pull request still could not be opened. Try again in a few minutes.",
        prUrl: null,
      });
      expect((await client.project(made.id)).repositoryElsewhere).toMatchObject(line);

      // 3. The limit is gone: Try again opens the docs pull request and the line goes.
      w.host.secondaryLimit = null;
      const opened = await client.retryTakeOver(made.id);
      const open = await w.github.listPullRequests(w.REPO, { state: "open" });
      expect(open).toHaveLength(1);
      expect(opened).toEqual({
        state: "opened",
        sentence: `Opened #${open[0]?.number}: once you merge it, GitHub names this project.`,
        prUrl: open[0]?.htmlUrl,
      });
      expect((await client.project(made.id)).repositoryElsewhere ?? null).toBeNull();
    } finally {
      w.host.secondaryLimit = null;
      await settleSessions(rt);
      await rt.close();
      await w.host.stop();
      rmSync(w.work, { recursive: true, force: true });
    }
  }, 180_000);
});

describe("live-early fixup 2: GitHub's rate limit on Merge, Open this version and Take this work out (W8j-stf-sourcewords)", () => {
  it("Merge on a reviewed task's pull request while GitHub's secondary limit holds leaves it waiting: the Tasks row, its detail and a second press say GitHub's limit on changes and when it lifts in the person's zone, the retry keeps it waiting; Open this version and Take this work out under the limit on reads say so; once the limit is gone the retry merges it", async () => {
    const w = await limitWorld("limitmerge", { "README.md": "# limitmerge\n" });
    const { rt, client } = await w.compose();
    try {
      const project = await youPressMerge(
        rt,
        await client.createProject({
          name: "Kite club",
          goal: "The club's pages",
          repos: ["alice/limitmerge"],
        }),
      );
      const a = await client.createTask(project.id, {
        title: "Write kite/about.txt about the club",
        outcome: "kite/about.txt tells the club's story",
        riskTier: 1,
        specialist: "coder",
      });
      await runSession(client, project.id);
      const pr = prOf((await rt.store.task.mustGet(a.id)).pr_url);
      const shown = async () =>
        (await client.tasks(project.id)).find((t) => t.id === a.id)?.display;
      expect((await shown())?.label).toBe("Accepted · waiting for you to merge");

      // 1. Merge while GitHub's secondary limit holds (a 403 with a Retry-After of an hour).
      w.host.secondaryLimit = {
        status: 403,
        retryAfterSec: HOUR,
        method: "PUT",
        path: new RegExp(`/repos/alice/limitmerge/pulls/${pr}/merge$`),
      };
      const before = Date.now();
      expect(await client.mergePullRequest(project.id, pr)).toMatchObject({ state: "queued" });
      await eventually(
        async () => (await shown())?.label === "Accepted · merges once GitHub's limit lifts",
        "the Tasks row to say the merge waits for GitHub's limit (at least 30 s)",
        async () => JSON.stringify(await shown()),
        30_000,
      );
      const after = Date.now();
      const lines = liftedLines(
        before,
        after,
        (at) =>
          `GitHub's limit on changes is reached until ${at}, so #${pr} is not merged yet: Forerunner tries the merge again.`,
      );
      const row = await shown();
      expect(lines).toContain(row?.detail);
      expect(row?.detail).not.toMatch(/did not answer|token|access|reads/);
      // A second press while it waits answers the same sentence.
      const again = await client.mergePullRequest(project.id, pr);
      expect(again.state).toBe("refused");
      expect(lines).toContain(again.sentence);
      // The retry while the limit holds keeps it waiting, with the same words.
      await rt.merge.retryWaiting();
      expect((await shown())?.label).toBe("Accepted · merges once GitHub's limit lifts");
      expect((await w.github.getPullRequest(w.REPO, pr)).merged).toBe(false);

      // 2. Open this version and Take this work out read the pull request: GitHub's limit on
      // reads, a 429 without a Retry-After.
      w.host.secondaryLimit = {
        status: 429,
        method: "GET",
        path: new RegExp(`/repos/alice/limitmerge/pulls/${pr}$`),
      };
      expect(await client.previewPullRequest(project.id, pr)).toMatchObject({
        state: "refused",
        sentence:
          "GitHub's limit on reads is reached for a few minutes, so its version was not opened. Try again in a few minutes.",
      });
      expect(await client.takeOutTask(a.id)).toMatchObject({
        state: "refused",
        sentence:
          "GitHub's limit on reads is reached for a few minutes, so nothing was taken out. Try again in a few minutes.",
      });

      // 3. The limit is gone: the retry merges it.
      w.host.secondaryLimit = null;
      await rt.merge.retryWaiting();
      await eventually(
        async () => (await w.github.getPullRequest(w.REPO, pr)).merged,
        "the retry to merge the pull request (at least 30 s)",
        async () => JSON.stringify(await shown()),
        30_000,
      );
    } finally {
      w.host.secondaryLimit = null;
      await settleSessions(rt);
      await rt.close();
      await w.host.stop();
      rmSync(w.work, { recursive: true, force: true });
    }
  }, 240_000);
});

// live-early fixup 3 (W8j-stf-sourcewords, the second review's blocking finding): the Start that
// opens the pull request of work kept while GitHub did not answer. When GitHub's limit refuses
// that pull request, every reader says it is GitHub's limit and when it lifts, in the person's
// zone: the session log, the session's result (its page and the Overview's Last result), the
// Sessions row, Next, the header and the Tasks row; changes for the open itself, reads when
// GitHub refused the read before it. Before: "GitHub still did not answer: the pull request of
// "X" opens at your next Start once it does." and "Accepted · pull request opens once GitHub
// answers", and with every request limited the log said GitHub's limit on reads right above it.
describe("live-early fixup 3: GitHub's rate limit on the Start that opens a waiting pull request (W8j-stf-sourcewords)", () => {
  it("work kept while GitHub did not answer; at the next Start GitHub's secondary limit refuses its pull request (a 403 with Retry-After on the open, then on every request): the log, the result, the Last result, Next, the header, the Sessions row and the Tasks row say GitHub's limit on changes (then on reads) and when it lifts in the person's zone, never that GitHub did not answer, also after a restart; once the limit is gone the next Start opens it", async () => {
    let off = false;
    const unreachable = () =>
      new ForerunnerError(
        "provider_error",
        "GitHub API unreachable at http://127.0.0.1:9: connection refused",
        { retryable: true },
      );
    const w = await limitWorld(
      "limitkept",
      { "README.md": "# limitkept\n" },
      (gh) =>
        new Proxy(gh, {
          get(target, prop) {
            const value = Reflect.get(target, prop);
            if (typeof value !== "function") return value;
            return (...args: unknown[]) =>
              off
                ? Promise.reject(unreachable())
                : (value as (...a: unknown[]) => unknown).apply(target, args);
          },
        }) as GitHubHost,
    );
    let { rt, client } = await w.compose();
    const start = async (projectId: string): Promise<string> => {
      const agentId = (await client.agents())[0]?.id ?? "";
      const started = await client.startSession({ agentId, projectId });
      expect(started.result).toBe("started");
      const id = started.session?.id ?? "";
      await eventually(
        async () => (await client.session(id)).status !== "running",
        "the session to end (at least 60 s)",
        async () => (await client.tasks(projectId)).map((t) => `${t.title}=${t.status}`).join(", "),
        60_000,
      );
      await settleSessions(rt);
      return id;
    };
    try {
      const project = await youPressMerge(
        rt,
        await client.createProject({
          name: "Kite club",
          goal: "The club's pages",
          repos: ["alice/limitkept"],
        }),
      );
      // A first task runs with GitHub answering, so this computer has the project's copy.
      await client.createTask(project.id, {
        title: "Write kite/about.txt about the club",
        outcome: "kite/about.txt tells the club's story",
        riskTier: 1,
        specialist: "coder",
      });
      await start(project.id);
      const KEPT = "Write kite/offline.txt for the days offline";
      const kept = await client.createTask(project.id, {
        title: KEPT,
        outcome: "kite/offline.txt holds one line",
        riskTier: 1,
        specialist: "coder",
      });
      // GitHub does not answer: the work is kept on this computer and accepted.
      off = true;
      await start(project.id);
      const rowOf = async () =>
        (await client.tasks(project.id)).find((t) => t.id === kept.id)?.display;
      expect((await rowOf())?.label).toBe("Accepted · pull request opens once GitHub answers");
      const pullsOpen = async () =>
        (await w.github.listPullRequests(w.REPO, { state: "open" })).map((p) => p.title);
      const openBefore = (await pullsOpen()).length;

      /** Everything the person reads about the Start and the task, checked against `use`. */
      const expectLimitWords = async (
        id: string,
        use: "changes" | "reads",
        before: number,
        after: number,
      ) => {
        const line = (at: string) =>
          `GitHub's limit on ${use} is reached until ${at}, so the pull request of "${KEPT}" did not open: it opens at your next Start once the limit lifts.`;
        const lines = liftedLines(before, after, line);
        const said = (await client.sessionEvents(id))
          .filter((e) => e.audience === "person")
          .map((e) => e.text);
        expect(
          said.filter((l) => lines.includes(l)),
          said.join("\n"),
        ).toHaveLength(1);
        const page = await client.session(id);
        expect(lines).toContain(page.summary?.split("\n")[0]);
        const lifts = liftedLines(before, after, (at) => `GitHub's limit on ${use} lifts at ${at}`);
        const row = await rowOf();
        expect(row?.label).toBe("Accepted · pull request opens once GitHub's limit lifts");
        expect(
          lifts.map(
            (l) =>
              `Its work is kept on this computer, and your next Start after ${l} opens its pull request.`,
          ),
        ).toContain(row?.detail);
        const summary = await client.projectSummary(project.id);
        // The Overview's Last result sits beside Next, which says when the pull request opens:
        // the Last result says it once, short (one place per fact), never the whole limit line.
        const last = summary.lastSession?.summary ?? "";
        expect(last.split("\n")[0]).toBe(
          `"${KEPT}": its pull request waits for GitHub's limit to lift.`,
        );
        expect(
          last.split("\n").filter((l) => lines.some((line) => l.includes(line))),
          last,
        ).toHaveLength(0);
        const next = summary.next ?? [];
        expect(
          next.filter((n) =>
            lifts.some(
              (l) => n === `"${KEPT}": its pull request opens at your next Start after ${l}.`,
            ),
          ),
          next.join("\n"),
        ).toHaveLength(1);
        const sessionRow = (await client.projectSessions(project.id)).rows.find((r) => r.id === id);
        expect(sessionRow?.gist).toBe(
          `"${KEPT}": its pull request waits for GitHub's limit to lift.`,
        );
        // The header never counts it as waiting for the person's merge (the first task's pull
        // request and the docs one do); the line has no room for when it opens, Next says that.
        const header = (await client.project(project.id)).statusLine;
        expect(header?.text).toBe(
          "Done: all 2 tasks. 1 pull request and the docs one wait for you on the Overview.",
        );
        const shown = JSON.stringify({
          said,
          page: page.summary,
          tasks: await client.tasks(project.id),
          summary,
          header,
          sessions: (await client.projectSessions(project.id)).rows.filter((r) => r.id === id),
        });
        expect(shown).not.toMatch(/did not answer|once GitHub answers|GitHub still/);
        // The Start that would open it is still offered, and the dialog's sentence says the limit.
        const waiting = (await client.startCheck(project.id)).pullRequestsWaiting ?? [];
        expect(waiting.map((p) => ({ taskId: p.taskId, title: p.title }))).toEqual([
          { taskId: kept.id, title: KEPT },
        ]);
        expect(lifts).toContain(waiting[0]?.lifts);
      };

      // 1. GitHub answers again, but its secondary limit refuses the pull request: a 403 with a
      // Retry-After of an hour on the open (a change).
      off = false;
      w.host.secondaryLimit = {
        status: 403,
        retryAfterSec: HOUR,
        method: "POST",
        path: /\/repos\/alice\/limitkept\/pulls$/,
      };
      let before = Date.now();
      const first = await start(project.id);
      let after = Date.now();
      expect(await pullsOpen()).toHaveLength(openBefore);
      await expectLimitWords(first, "changes", before, after);
      // The daemon starts again on the same home: the row and Next say the same.
      await rt.close();
      ({ rt, client } = await w.compose());
      await expectLimitWords(first, "changes", before, after);

      // 2. Every request at the limit: GitHub refuses the read before the open, so the words say
      // reads, as the status read's line above it does.
      w.host.secondaryLimit = { status: 403, retryAfterSec: HOUR };
      before = Date.now();
      const second = await start(project.id);
      after = Date.now();
      w.host.secondaryLimit = null;
      expect(await pullsOpen()).toHaveLength(openBefore);
      await expectLimitWords(second, "reads", before, after);

      // 3. The limit is gone: the next Start opens the pull request, and nothing says the limit.
      const third = await start(project.id);
      expect((await pullsOpen()).length).toBe(openBefore + 1);
      expect((await rowOf())?.label).not.toMatch(/limit|GitHub answers/);
      expect(
        (await client.sessionEvents(third))
          .filter((e) => e.audience === "person")
          .map((e) => e.text)
          .join("\n"),
      ).not.toMatch(/limit/);
    } finally {
      w.host.secondaryLimit = null;
      await settleSessions(rt);
      await rt.close();
      await w.host.stop();
      rmSync(w.work, { recursive: true, force: true });
    }
  }, 300_000);
});

// live-early fixup 4 (W8j-stf-sourcewords, the third review's blocking finding): the accept that
// opens the pull request of work kept while GitHub did not answer, in the same session. When
// GitHub's limit refuses that pull request at the critic's accept, the task is done and its pull
// request still waits to open, now for the limit: the session's result and the Overview's Last
// result count it as waiting (never "Nothing left."), and say it once, in the limit's words.
// Before: 'Did 1 task: "X". GitHub's limit on changes is reached until ..., so the pull request
// of "X" did not open: it opens at your next Start once the limit lifts.\nNothing left.
// $0.01.' beside a Next and a Tasks row that said its pull request still opens.
describe("live-early fixup 4: GitHub's rate limit at the critic's accept of work kept while GitHub did not answer (W8j-stf-sourcewords)", () => {
  it("work kept while GitHub did not answer; at the critic's accept in the same session GitHub answers again and its secondary limit refuses the pull request (a 403 with Retry-After): the session's result and the Overview's Last result never say 'Nothing left.' and say the wait once, in the limit's words, while Next and the Tasks row say it opens after the limit lifts, also after a restart", async () => {
    let off = false;
    const unreachable = () =>
      new ForerunnerError(
        "provider_error",
        "GitHub API unreachable at http://127.0.0.1:9: connection refused",
        { retryable: true },
      );
    const w = await limitWorld(
      "limitaccept",
      { "README.md": "# limitaccept\n" },
      (gh) =>
        new Proxy(gh, {
          get(target, prop) {
            const value = Reflect.get(target, prop);
            if (typeof value !== "function") return value;
            return (...args: unknown[]) =>
              off
                ? Promise.reject(unreachable())
                : (value as (...a: unknown[]) => unknown).apply(target, args);
          },
        }) as GitHubHost,
    );
    let composed = await w.compose();
    let { rt, client } = composed;
    /**
     * At the critic's next call, GitHub answers again with its secondary limit on opening a pull
     * request (an hour's Retry-After): the run before it kept its work, the accept after it is
     * refused by the limit. The stand-in's own critic call is the event, not a time.
     */
    let limitAtReview = false;
    let reviewAt = 0;
    const calls = composed.criticCalls;
    const push = calls.push.bind(calls);
    calls.push = (...items) => {
      if (limitAtReview) {
        limitAtReview = false;
        reviewAt = Date.now();
        off = false;
        w.host.secondaryLimit = {
          status: 403,
          retryAfterSec: HOUR,
          method: "POST",
          path: /\/repos\/alice\/limitaccept\/pulls$/,
        };
      }
      return push(...items);
    };
    const start = async (projectId: string): Promise<string> => {
      const agentId = (await client.agents())[0]?.id ?? "";
      const started = await client.startSession({ agentId, projectId });
      expect(started.result).toBe("started");
      const id = started.session?.id ?? "";
      await eventually(
        async () => (await client.session(id)).status !== "running",
        "the session to end (at least 60 s)",
        async () => (await client.tasks(projectId)).map((t) => `${t.title}=${t.status}`).join(", "),
        60_000,
      );
      await settleSessions(rt);
      return id;
    };
    try {
      const project = await client.createProject({
        name: "Kite club",
        goal: "The club's pages",
        repos: ["alice/limitaccept"],
      });
      // A first task runs with GitHub answering, so this computer has the project's copy.
      await client.createTask(project.id, {
        title: "Write kite/about.txt about the club",
        outcome: "kite/about.txt tells the club's story",
        riskTier: 1,
        specialist: "coder",
      });
      await start(project.id);
      const KEPT = "Write kite/offline.txt for the days offline";
      const kept = await client.createTask(project.id, {
        title: KEPT,
        outcome: "kite/offline.txt holds one line",
        riskTier: 1,
        specialist: "coder",
      });
      const pullsOpen = async () =>
        (await w.github.listPullRequests(w.REPO, { state: "open" })).map((p) => p.title);
      const openBefore = (await pullsOpen()).length;
      // GitHub does not answer while the coder works: the work is kept on this computer. At the
      // critic's call GitHub answers again, and its limit refuses the accept's pull request.
      off = true;
      limitAtReview = true;
      const id = await start(project.id);
      const after = Date.now();
      w.host.secondaryLimit = null;
      expect(reviewAt, "the critic reviewed the kept work").toBeGreaterThan(0);
      expect(await pullsOpen()).toHaveLength(openBefore);

      const line = (at: string) =>
        `GitHub's limit on changes is reached until ${at}, so the pull request of "${KEPT}" did not open: it opens at your next Start once the limit lifts.`;
      // The two minutes the limit may lift at (the same one when no minute passed).
      const lines = [...new Set(liftedLines(reviewAt, after, line))];
      const lifts = liftedLines(
        reviewAt,
        after,
        (at) => `GitHub's limit on changes lifts at ${at}`,
      );
      /** How many times `text` says the limit's line. */
      const limitLines = (text: string) => lines.reduce((n, l) => n + text.split(l).length - 1, 0);
      // The log says the limit once, at the accept.
      const said = (await client.sessionEvents(id))
        .filter((e) => e.audience === "person")
        .map((e) => e.text);
      expect(
        said.filter((l) => lines.includes(l)),
        said.join("\n"),
      ).toHaveLength(1);

      /** What the person reads of the session and the task, checked after a restart too. */
      const expectWaitsForLimit = async () => {
        // The Tasks row and Next: its pull request opens after the limit lifts.
        const row = (await client.tasks(project.id)).find((t) => t.id === kept.id)?.display;
        expect(row?.label).toBe("Accepted · pull request opens once GitHub's limit lifts");
        const summary = await client.projectSummary(project.id);
        const next = summary.next ?? [];
        expect(
          next.filter((n) =>
            lifts.some(
              (l) => n === `"${KEPT}": its pull request opens at your next Start after ${l}.`,
            ),
          ),
          next.join("\n"),
        ).toHaveLength(1);
        // The session's result: done, its pull request waits for the limit, said once in the
        // log's words; never "Nothing left." while it waits, never "once GitHub answers".
        const result = (await client.session(id)).summary ?? "";
        expect(result.split("\n")[0]).toMatch(new RegExp(`^Did 1 task: "${KEPT}"\\. `));
        expect(limitLines(result), result).toBe(1);
        expect(result).not.toMatch(/Nothing left/);
        expect(result.split(`"${KEPT}"`).length - 1, result).toBe(2);
        expect(result).not.toMatch(/once GitHub answers|did not answer|waits for GitHub\./);
        // The Overview's Last result: the same session, never "Nothing left." beside a Next that
        // says its pull request opens after the limit lifts.
        const last = summary.lastSession?.summary ?? "";
        // Beside Next, which says when it opens, the Last result says it once and short.
        expect(last.split("\n")[0]).toBe(
          `Did 1 task: "${KEPT}". Its pull request waits for GitHub's limit to lift.`,
        );
        expect(limitLines(last), last).toBe(0);
        expect(last).not.toMatch(/Nothing left/);
        expect(last).not.toMatch(/once GitHub answers|did not answer|waits for GitHub\./);
        // The Start that opens it is still offered, with when the limit lifts.
        const waiting = (await client.startCheck(project.id)).pullRequestsWaiting ?? [];
        expect(waiting.map((p) => ({ taskId: p.taskId, title: p.title }))).toEqual([
          { taskId: kept.id, title: KEPT },
        ]);
        expect(lifts).toContain(waiting[0]?.lifts);
      };
      await expectWaitsForLimit();
      // The daemon starts again on the same home: the stored result reads the same.
      await rt.close();
      composed = await w.compose();
      ({ rt, client } = composed);
      await expectWaitsForLimit();
    } finally {
      w.host.secondaryLimit = null;
      await settleSessions(rt);
      await rt.close();
      await w.host.stop();
      rmSync(w.work, { recursive: true, force: true });
    }
  }, 300_000);
});

// live-early fixup 4, the sweep (W8j-stf-sourcewords): the result's "nothing left" read which
// pull requests still wait to open from the session's own done tasks only (`prWaits`). A Start
// whose new task is done and whose kept pull request (an earlier session's) GitHub's limit
// refused said "Nothing left." beside the limit's line and beside a Next and a Tasks row that say
// that pull request still opens. Now it counts every done task whose pull request waits to open
// (`keptForPullRequest`), this session's or an earlier one's.
describe("live-early fixup 4: a Start that does a new task while GitHub's limit holds an earlier kept pull request (W8j-stf-sourcewords)", () => {
  it("work kept while GitHub did not answer; at the next Start GitHub's secondary limit refuses that pull request once and the new task's pull request opens: the session's result and the Overview's Last result never say 'Nothing left.' while the kept one waits, also after a restart; once its kept work is gone, the Last result says so and promises no pull request", async () => {
    let off = false;
    const unreachable = () =>
      new ForerunnerError(
        "provider_error",
        "GitHub API unreachable at http://127.0.0.1:9: connection refused",
        { retryable: true },
      );
    const w = await limitWorld(
      "limitnew",
      { "README.md": "# limitnew\n" },
      (gh) =>
        new Proxy(gh, {
          get(target, prop) {
            const value = Reflect.get(target, prop);
            if (typeof value !== "function") return value;
            return (...args: unknown[]) =>
              off
                ? Promise.reject(unreachable())
                : (value as (...a: unknown[]) => unknown).apply(target, args);
          },
        }) as GitHubHost,
    );
    let { rt, client } = await w.compose();
    const start = async (projectId: string): Promise<string> => {
      const agentId = (await client.agents())[0]?.id ?? "";
      const started = await client.startSession({ agentId, projectId });
      expect(started.result).toBe("started");
      const id = started.session?.id ?? "";
      await eventually(
        async () => (await client.session(id)).status !== "running",
        "the session to end (at least 60 s)",
        async () => (await client.tasks(projectId)).map((t) => `${t.title}=${t.status}`).join(", "),
        60_000,
      );
      await settleSessions(rt);
      return id;
    };
    try {
      const project = await youPressMerge(
        rt,
        await client.createProject({
          name: "Kite club",
          goal: "The club's pages",
          repos: ["alice/limitnew"],
        }),
      );
      // A first task runs with GitHub answering, so this computer has the project's copy.
      await client.createTask(project.id, {
        title: "Write kite/about.txt about the club",
        outcome: "kite/about.txt tells the club's story",
        riskTier: 1,
        specialist: "coder",
      });
      await start(project.id);
      const KEPT = "Write kite/offline.txt for the days offline";
      const kept = await client.createTask(project.id, {
        title: KEPT,
        outcome: "kite/offline.txt holds one line",
        riskTier: 1,
        specialist: "coder",
      });
      // GitHub does not answer: the work is kept on this computer and accepted.
      off = true;
      await start(project.id);
      off = false;
      const rowOf = async () =>
        (await client.tasks(project.id)).find((t) => t.id === kept.id)?.display;
      expect((await rowOf())?.label).toBe("Accepted · pull request opens once GitHub answers");
      const NEW = "Write kite/rules.txt with the club's rules";
      const added = await client.createTask(project.id, {
        title: NEW,
        outcome: "kite/rules.txt lists the rules",
        riskTier: 1,
        specialist: "coder",
      });
      const pullsOpen = async () =>
        (await w.github.listPullRequests(w.REPO, { state: "open" })).map((p) => p.title);
      const openBefore = await pullsOpen();
      // GitHub answers; its secondary limit refuses the first pull request the Start opens (the
      // kept one, at its start), then lifts, so the new task's pull request opens.
      w.host.secondaryLimit = {
        status: 403,
        retryAfterSec: HOUR,
        method: "POST",
        path: /\/repos\/alice\/limitnew\/pulls$/,
        times: 1,
      };
      const before = Date.now();
      const id = await start(project.id);
      const after = Date.now();
      w.host.secondaryLimit = null;
      const tasks = await client.tasks(project.id);
      expect(
        tasks.find((t) => t.id === added.id)?.status,
        tasks.map((t) => `${t.title}=${t.status}`).join(", "),
      ).toBe("done");
      const openNow = await pullsOpen();
      expect(openNow.length, openNow.join("\n")).toBeGreaterThan(openBefore.length);
      expect(
        openNow.some((t) => t.includes("offline")),
        openNow.join("\n"),
      ).toBe(false);

      const line = (at: string) =>
        `GitHub's limit on changes is reached until ${at}, so the pull request of "${KEPT}" did not open: it opens at your next Start once the limit lifts.`;
      const lines = [...new Set(liftedLines(before, after, line))];
      const lifts = liftedLines(before, after, (at) => `GitHub's limit on changes lifts at ${at}`);
      /** How many times `text` says the limit's line. */
      const limitLines = (text: string) => lines.reduce((n, l) => n + text.split(l).length - 1, 0);
      const expectKeptWaits = async () => {
        expect((await rowOf())?.label).toBe(
          "Accepted · pull request opens once GitHub's limit lifts",
        );
        const summary = await client.projectSummary(project.id);
        const next = summary.next ?? [];
        expect(
          next.filter((n) =>
            lifts.some(
              (l) => n === `"${KEPT}": its pull request opens at your next Start after ${l}.`,
            ),
          ),
          next.join("\n"),
        ).toHaveLength(1);
        // The session's result: the new task done, the kept one's limit said once, and never
        // "Nothing left." while it waits to open.
        const result = (await client.session(id)).summary ?? "";
        expect(result.split("\n")[0], result).toMatch(new RegExp(`^Did 1 task: "${NEW}"\\. `));
        expect(limitLines(result), result).toBe(1);
        expect(result).not.toMatch(/Nothing left/);
        // The Overview's Last result beside Next: the kept one's wait once and short.
        const last = summary.lastSession?.summary ?? "";
        expect(last, last).toContain(
          `"${KEPT}": its pull request waits for GitHub's limit to lift.`,
        );
        expect(limitLines(last), last).toBe(0);
        expect(last).not.toMatch(/Nothing left/);
      };
      await expectKeptWaits();
      // The daemon starts again on the same home: the stored result reads the same.
      await rt.close();
      ({ rt, client } = await w.compose());
      await expectKeptWaits();

      // The kept work goes (its hold file removed by hand): the stored limit sentence no longer
      // promises its pull request, as the "once GitHub answers" one does not (W8g-sm2-holdgone).
      // Before: the Last result still said it opens at your next Start once the limit lifts.
      rmSync(join(rt.dirs.worktrees, kept.id, ".git", PUSH_HELD_FILE));
      expect((await client.startCheck(project.id)).pullRequestsWaiting ?? []).toEqual([]);
      expect((await rowOf())?.label).toBe("Accepted · its kept work is gone");
      const summary = await client.projectSummary(project.id);
      const last = summary.lastSession?.summary ?? "";
      expect(last.split("\n")[0], last).toBe(
        `Did 1 task: "${NEW}". "${KEPT}": the work kept here for GitHub is not on this computer any more, so no pull request opens; Redo does it again.`,
      );
      expect(last).not.toMatch(/limit|opens at your next Start|Nothing left/);
    } finally {
      w.host.secondaryLimit = null;
      await settleSessions(rt);
      await rt.close();
      await w.host.stop();
      rmSync(w.work, { recursive: true, force: true });
    }
  }, 300_000);
});

// live-early fixup 5 (W8j-stf-sourcewords, the fourth review's finding): one GitHub limit holds
// four kept pull requests, so the result's limit sentence names three, then "and 1 more"
// (`prLimitResultLines`). Its readers never matched that form (the names had to end on a quote
// right before " did not open"): beside Next, which says when each opens, the Overview's Last
// result said the whole sentence a second time, and once the kept work was gone the Last result
// and the session page still said the pull requests open at the next Start once the limit lifts.
//
// The flake of 2026-12-20 (the review's UI run at 80353051): the Start asked GitHub for all four
// pull requests, and each refusal's time came from its own answer's Retry-After, so four answers
// that fell on both sides of a minute said "until 13:14" for two tasks and "until 13:15" for the
// other two: two sentences, never "and 1 more". Here each refused open makes the next answer's
// Retry-After a minute longer, so a Start that asks GitHub again always gets a second time. Now
// the first refusal holds the Start's other kept pull requests: GitHub is asked for no other while
// its limit holds, and all four wait for its one time.
describe("live-early fixup 5: one GitHub limit holds four kept pull requests (W8j-stf-sourcewords)", () => {
  it("four tasks' work kept while GitHub did not answer; at the next Start GitHub's secondary limit refuses the first pull request and the Start asks GitHub for none of the other three while it holds, so the log, the session page and Next say one time for all four (GitHub's answers a minute apart): the Overview's Last result says their wait once and short beside Next, which names three and '1 more'; when one task's kept work goes, the session page and the Last result say it is gone and the other three still wait; when all four are gone, they say so for all four and promise no pull request, also after a restart", async () => {
    let off = false;
    const unreachable = () =>
      new ForerunnerError(
        "provider_error",
        "GitHub API unreachable at http://127.0.0.1:9: connection refused",
        { retryable: true },
      );
    /** The branches GitHub was asked to open a pull request for, in order. */
    const opensAsked: string[] = [];
    const w = await limitWorld(
      "limitfour",
      { "README.md": "# limitfour\n" },
      (gh) =>
        new Proxy(gh, {
          get(target, prop) {
            const value = Reflect.get(target, prop);
            if (typeof value !== "function") return value;
            return (...args: unknown[]) => {
              if (off) return Promise.reject(unreachable());
              const answer = (value as (...a: unknown[]) => unknown).apply(target, args);
              if (prop !== "createPullRequest") return answer;
              opensAsked.push(String((args[1] as { head?: unknown } | undefined)?.head ?? ""));
              // GitHub's limit refused it: its next answer says a minute later.
              return (answer as Promise<unknown>).catch((e: unknown) => {
                const limit = w.host.secondaryLimit;
                if (limit?.retryAfterSec !== undefined) limit.retryAfterSec += 60;
                throw e;
              });
            };
          },
        }) as GitHubHost,
    );
    let { rt, client } = await w.compose();
    const start = async (projectId: string): Promise<string> => {
      const agentId = (await client.agents())[0]?.id ?? "";
      const started = await client.startSession({ agentId, projectId });
      expect(started.result).toBe("started");
      const id = started.session?.id ?? "";
      await eventually(
        async () => (await client.session(id)).status !== "running",
        "the session to end (at least 120 s)",
        async () => (await client.tasks(projectId)).map((t) => `${t.title}=${t.status}`).join(", "),
        120_000,
      );
      await settleSessions(rt);
      return id;
    };
    try {
      const project = await client.createProject({
        name: "Kite club",
        goal: "The club's pages",
        repos: ["alice/limitfour"],
      });
      // A first task runs with GitHub answering, so this computer has the project's copy.
      await client.createTask(project.id, {
        title: "Write kite/about.txt about the club",
        outcome: "kite/about.txt tells the club's story",
        riskTier: 1,
        specialist: "coder",
      });
      await start(project.id);
      const TITLES = ["one", "two", "three", "four"].map((n) => `Write kite/${n}.txt`);
      const kept: { id: string; title: string }[] = [];
      for (const title of TITLES) {
        const t = await client.createTask(project.id, {
          title,
          outcome: `${title.slice(6)} holds one line`,
          riskTier: 1,
          specialist: "coder",
        });
        kept.push({ id: t.id, title });
      }
      // GitHub does not answer: the four tasks' work is kept on this computer and accepted.
      off = true;
      await start(project.id);
      off = false;
      for (const t of await client.tasks(project.id))
        if (TITLES.includes(t.title))
          expect(t.display?.label, t.title).toBe(
            "Accepted · pull request opens once GitHub answers",
          );
      const pullsOpen = async () =>
        (await w.github.listPullRequests(w.REPO, { state: "open" })).map((p) => p.title);
      const openBefore = (await pullsOpen()).length;

      // GitHub answers again, but its secondary limit refuses every pull request the Start asks
      // it to open: a 403 with a Retry-After of an hour on the open (a change), a minute longer
      // at each later answer (the Proxy above).
      w.host.secondaryLimit = {
        status: 403,
        retryAfterSec: HOUR,
        method: "POST",
        path: /\/repos\/alice\/limitfour\/pulls$/,
      };
      const askedBefore = opensAsked.length;
      const before = Date.now();
      const id = await start(project.id);
      const after = Date.now();
      w.host.secondaryLimit = null;
      expect(await pullsOpen()).toHaveLength(openBefore);

      const q = TITLES.map((t) => `"${t}"`);
      const clauses = liftedLines(
        before,
        after,
        (at) => `GitHub's limit on changes is reached until ${at}`,
      );
      const lifts = liftedLines(before, after, (at) => `GitHub's limit on changes lifts at ${at}`);
      const limitNext = (title: string) =>
        lifts.map((l) => `"${title}": its pull request opens at your next Start after ${l}.`);
      const GONE_ONE = `${q[0]}: the work kept here for GitHub is not on this computer any more, so no pull request opens; Redo does it again.`;
      const GONE_ALL = `${q[0]}, ${q[1]}, ${q[2]} and 1 more: the work kept here for GitHub is not on this computer any more, so no pull requests open; Redo does them again.`;

      // 1. All four wait. The session page keeps the whole sentence; the Overview's Last result
      // sits beside Next, which says when each opens: there it says the wait once and short.
      const page = (await client.session(id)).summary ?? "";
      expect(
        clauses.map(
          (c) =>
            `${c}, so the pull requests of ${q[0]}, ${q[1]}, ${q[2]} and 1 more did not open: they open at your next Start once the limit lifts.`,
        ),
        page,
      ).toContain(page.split("\n")[0]);
      // One time for all four, the one GitHub said: the session log says each task's refusal
      // with it, and Next says it for each.
      const one = clauses.findIndex((c) => page.startsWith(`${c}, `));
      const said = (await client.sessionEvents(id))
        .filter((e) => e.audience === "person")
        .map((e) => e.text);
      expect(
        said.filter((l) => l.includes(", so the pull request of ")),
        said.join("\n"),
      ).toEqual(
        q.map(
          (t) =>
            `${clauses[one]}, so the pull request of ${t} did not open: it opens at your next Start once the limit lifts.`,
        ),
      );
      let summary = await client.projectSummary(project.id);
      let next = summary.next ?? [];
      expect(next, next.join("\n")).toHaveLength(4);
      for (const [i, title] of TITLES.slice(0, 3).entries())
        expect(next[i], next.join("\n")).toBe(limitNext(title)[one]);
      expect(next[3]).toBe("and 1 more");
      // GitHub was asked for one pull request: its limit holds the other three (before: four
      // asks, each refusal with its own time).
      expect(opensAsked.slice(askedBefore), opensAsked.join("\n")).toHaveLength(1);
      let last = summary.lastSession?.summary ?? "";
      expect(last.split("\n")[0], last).toBe(
        `${q[0]}, ${q[1]}, ${q[2]} and 1 more: their pull requests wait for GitHub's limit to lift.`,
      );
      expect(last).not.toMatch(/did not open|opens? at your next Start|Nothing left/);
      // The Sessions row of that Start: what waits, in one sentence of at most 100 characters.
      const gistOf = async () =>
        (await client.projectSessions(project.id)).rows.find((r) => r.id === id)?.gist ?? "";
      let gist = await gistOf();
      expect(gist).toMatch(/: their pull requests wait for GitHub's limit to lift\.$/);
      expect(gist).toContain("one.txt");

      // 2. One task's kept work goes (its hold file removed by hand). The other three still wait:
      // two named and the one not named, so the count stays four in all.
      rmSync(join(rt.dirs.worktrees, kept[0]?.id ?? "", ".git", PUSH_HELD_FILE));
      expect(
        ((await client.startCheck(project.id)).pullRequestsWaiting ?? []).map((p) => p.title),
      ).toEqual(TITLES.slice(1));
      const pageOne = (await client.session(id)).summary ?? "";
      expect(
        clauses.map(
          (c) =>
            `${c}, so the pull requests of ${q[1]}, ${q[2]} and 1 more did not open: they open at your next Start once the limit lifts. ${GONE_ONE}`,
        ),
        pageOne,
      ).toContain(pageOne.split("\n")[0]);
      summary = await client.projectSummary(project.id);
      next = summary.next ?? [];
      expect(next, next.join("\n")).toHaveLength(3);
      last = summary.lastSession?.summary ?? "";
      expect(last.split("\n")[0], last).toBe(
        `${q[1]}, ${q[2]} and 1 more: their pull requests wait for GitHub's limit to lift. ${GONE_ONE}`,
      );
      // fixup 5, the sweep: the Sessions row names only the three that still wait (before: all
      // four, one of them gone).
      gist = await gistOf();
      expect(gist).toMatch(/: their pull requests wait for GitHub's limit to lift\.$/);
      expect(gist).not.toContain("one.txt");

      // 3. All four go: nothing waits any more, and nothing promises their pull requests.
      for (const t of kept.slice(1)) rmSync(join(rt.dirs.worktrees, t.id, ".git", PUSH_HELD_FILE));
      expect((await client.startCheck(project.id)).pullRequestsWaiting ?? []).toEqual([]);
      const expectAllGone = async () => {
        for (const t of await client.tasks(project.id))
          if (TITLES.includes(t.title))
            expect(t.display?.label, t.title).toBe("Accepted · its kept work is gone");
        const now = await client.projectSummary(project.id);
        expect((now.next ?? []).join("\n")).not.toMatch(/limit|pull request/);
        const lastNow = now.lastSession?.summary ?? "";
        const pageNow = (await client.session(id)).summary ?? "";
        for (const text of [lastNow, pageNow]) {
          expect(text.split("\n")[0], text).toBe(GONE_ALL);
          expect(text).not.toMatch(/limit|opens? at your next Start|of {1,2}and|"" and/);
        }
        // fixup 5, the sweep: the Sessions row says their kept work is gone, as their rows do
        // (before: "...: their pull requests wait for GitHub's limit to lift.").
        const gistNow = await gistOf();
        expect(gistNow).toMatch(/: their kept work is gone\.$/);
        expect(gistNow).not.toMatch(/wait|limit/);
      };
      await expectAllGone();
      // The daemon starts again on the same home: the stored result reads the same.
      await rt.close();
      ({ rt, client } = await w.compose());
      await expectAllGone();
    } finally {
      w.host.secondaryLimit = null;
      await settleSessions(rt);
      await rt.close();
      await w.host.stop();
      rmSync(w.work, { recursive: true, force: true });
    }
  }, 300_000);
});

// U-110 (W8j-lce-paidlimit): GitHub's rate limit (the primary one: a 403 with
// x-ratelimit-remaining 0 and a reset an hour away) on the pull request of a finished, paid
// task. Before, the task was marked failed ("GitHub's limit on changes is reached until ..., so
// this run stopped."), though its work was done and committed on this computer, and running it
// again paid for it twice. Now its work is kept, the critic reviews it, the task is accepted and
// says its pull request opens once the limit lifts, and the next Start after the limit opens the
// pull request with no model call.
describe("U-110: GitHub's rate limit on the pull request of a finished, paid task (W8j-lce-paidlimit)", () => {
  it("the stand-in GitHub answers its primary limit (a 403 with x-ratelimit-remaining 0 and a reset an hour away) on the pull request's open: the task is never failed, its work is kept and accepted, the log says the limit and when it lifts once, the Tasks row says its pull request opens once the limit lifts (also after a restart), and the next Start after the limit opens it with no model call", async () => {
    const w = await limitWorld("paidlimit", { "README.md": "# paidlimit\n" });
    let composed = await w.compose();
    let { rt, client } = composed;
    const start = async (projectId: string): Promise<string> => {
      const agentId = (await client.agents())[0]?.id ?? "";
      const started = await client.startSession({ agentId, projectId });
      expect(started.result).toBe("started");
      const id = started.session?.id ?? "";
      await eventually(
        async () => (await client.session(id)).status !== "running",
        "the session to end (at least 60 s)",
        async () => (await client.tasks(projectId)).map((t) => `${t.title}=${t.status}`).join(", "),
        60_000,
      );
      await settleSessions(rt);
      return id;
    };
    try {
      const project = await youPressMerge(
        rt,
        await client.createProject({
          name: "Kite club",
          goal: "The club's pages",
          repos: ["alice/paidlimit"],
        }),
      );
      // A first task runs with GitHub answering: its pull request and the docs one open.
      await client.createTask(project.id, {
        title: "Write kite/about.txt about the club",
        outcome: "kite/about.txt tells the club's story",
        riskTier: 1,
        specialist: "coder",
      });
      await start(project.id);
      const pullsOpen = async () =>
        (await w.github.listPullRequests(w.REPO, { state: "open" })).map((p) => p.title);
      const openBefore = (await pullsOpen()).length;
      const PAID = "Write kite/dues.txt about the yearly dues";
      const paid = await client.createTask(project.id, {
        title: PAID,
        outcome: "kite/dues.txt says what the yearly dues are",
        riskTier: 1,
        specialist: "coder",
      });

      // GitHub's primary limit on opening a pull request, an hour long (longer than the GitHub
      // host waits by itself).
      w.host.primaryLimit = {
        status: 403,
        resetSec: HOUR,
        method: "POST",
        path: /\/repos\/alice\/paidlimit\/pulls$/,
      };
      const before = Date.now();
      const id = await start(project.id);
      const after = Date.now();
      // Never failed for the limit (before: "failed", "..., so this run stopped.").
      const ended = (await client.tasks(project.id)).find((t) => t.id === paid.id);
      expect(ended?.status, JSON.stringify(ended?.display)).toBe("done");
      // One paid run and one review, never run again (paid twice).
      const runs = (await client.task(paid.id)).runs;
      expect(
        runs.map((r) => r.kind),
        JSON.stringify(runs.map((r) => [r.kind, r.outcome])),
      ).toEqual(["review", "work"]);
      expect(await pullsOpen()).toHaveLength(openBefore);

      const line = (at: string) =>
        `GitHub's limit on changes is reached until ${at}, so the pull request of "${PAID}" did not open: it opens at your next Start once the limit lifts.`;
      const lines = [...new Set(liftedLines(before, after, line))];
      const lifts = liftedLines(before, after, (at) => `GitHub's limit on changes lifts at ${at}`);
      const limitLines = (text: string) => lines.reduce((n, l) => n + text.split(l).length - 1, 0);
      // The log says the limit once, and never that the run stopped or failed.
      const said = (await client.sessionEvents(id))
        .filter((e) => e.audience === "person")
        .map((e) => e.text);
      expect(
        said.filter((l) => lines.includes(l)),
        said.join("\n"),
      ).toHaveLength(1);
      expect(said.join("\n")).not.toMatch(/so this run stopped|did not answer|once GitHub answers/);

      /** What the person reads of the task and the session, checked after a restart too. */
      const expectKeptForLimit = async () => {
        const task = (await client.tasks(project.id)).find((t) => t.id === paid.id);
        expect(task?.status).toBe("done");
        expect(task?.display?.label).toBe(
          "Accepted · pull request opens once GitHub's limit lifts",
        );
        expect(
          lifts.map(
            (l) =>
              `Its work is kept on this computer, and your next Start after ${l} opens its pull request.`,
          ),
        ).toContain(task?.display?.detail);
        const result = (await client.session(id)).summary ?? "";
        expect(result.split("\n")[0]).toMatch(new RegExp(`^Did 1 task: "${PAID}"\\. `));
        expect(limitLines(result), result).toBe(1);
        expect(result).not.toMatch(/Nothing left|so this run stopped|failed/);
        // The Start that opens it is offered, with when the limit lifts.
        const waiting = (await client.startCheck(project.id)).pullRequestsWaiting ?? [];
        expect(waiting.map((p) => ({ taskId: p.taskId, title: p.title }))).toEqual([
          { taskId: paid.id, title: PAID },
        ]);
        expect(lifts).toContain(waiting[0]?.lifts);
      };
      await expectKeptForLimit();
      // The join with U-107 and U-112: while its work is not on GitHub, the Overview offers no
      // Merge for it, so no press can be made or held for it.
      expect(
        (await client.projectPullRequests(project.id)).waiting.map((r) => r.taskId),
      ).not.toContain(paid.id);
      // The daemon starts again on the same home: the task reads the same.
      await rt.close();
      composed = await w.compose();
      ({ rt, client } = composed);
      await expectKeptForLimit();

      // The limit is gone: the next Start opens the pull request, with no specialist and no
      // critic call (nothing is paid twice).
      w.host.primaryLimit = null;
      const third = await start(project.id);
      expect(await pullsOpen()).toContain(PAID);
      expect(composed.specialistCalls).toHaveLength(0);
      expect(composed.criticCalls).toHaveLength(0);
      const row = (await client.tasks(project.id)).find((t) => t.id === paid.id);
      expect(row?.status).toBe("done");
      expect(row?.display?.label).not.toMatch(/limit|GitHub answers/);
      expect(
        (await client.sessionEvents(third))
          .filter((e) => e.audience === "person")
          .map((e) => e.text)
          .join("\n"),
      ).not.toMatch(/limit/);

      // The join with U-107 and U-112 (2026-12-15): the accept that kept the work and the Start
      // that opened it opened one pull request between them; the Overview lists it once with its
      // Merge, and the person's Merge (the press U-112 counts for Quit, merged in the background
      // as U-107's presses are) merges it. Nothing is left for a later Start to open.
      const paidPulls = async () =>
        (await w.github.listPullRequests(w.REPO, { state: "all" })).filter((p) => p.title === PAID);
      expect(await paidPulls()).toHaveLength(1);
      const number = (await paidPulls())[0]?.number ?? 0;
      const rows = (await client.projectPullRequests(project.id)).waiting.filter(
        (r) => r.number === number,
      );
      expect(rows, JSON.stringify(rows)).toHaveLength(1);
      expect(rows[0]?.merge?.canMerge).toBe(true);
      const pressed = await client.mergePullRequest(project.id, number);
      expect(pressed.state, pressed.sentence).toBe("queued");
      expect(pressed.order).toContain(number);
      await eventually(
        async () => (await paidPulls())[0]?.merged === true,
        "the paid task's pull request to be merged on GitHub",
        async () => JSON.stringify(await paidPulls()),
        60_000,
      );
      expect((await client.startCheck(project.id)).pullRequestsWaiting ?? []).toEqual([]);
      expect(await paidPulls()).toHaveLength(1);
    } finally {
      w.host.primaryLimit = null;
      await settleSessions(rt);
      await rt.close();
      await w.host.stop();
      rmSync(w.work, { recursive: true, force: true });
    }
  }, 300_000);
});
