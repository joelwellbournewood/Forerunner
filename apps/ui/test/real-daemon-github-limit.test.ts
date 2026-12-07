// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, join, SystemClock } from "@forerunner/platform";
import { SECRET_NAMES } from "@forerunner/runtime/setup/wizard";
import { MemoryVault } from "@forerunner/vault";
import { describe, expect, it } from "vitest";
import { GitHubHost } from "../../../packages/capabilities/src/githost/github.ts";
import { settleSessions } from "../../../packages/runtime/test/helpers.ts";
import { FakeGitHost } from "../../../testenv/src/githost/fake-git-host.ts";
import type { DaemonClient } from "../src/api/client.ts";
import { composeWithRolePlayer, eventually } from "./real-daemon-harness.ts";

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

/** A repository project's world on the stand-in GitHub, in the person's zone (Zurich). */
async function limitWorld(name: string, initialFiles: Record<string, string>) {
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
        gitHost: new GitHubHost({ token, baseUrl: host.baseUrl, clock }),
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
      const project = await client.createProject({
        name: "Kite club",
        goal: "The club's pages",
        repos: ["alice/limitclose"],
      });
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
      const project = await client.createProject({
        name: "Kite club",
        goal: "The club's pages",
        repos: ["alice/limitmerge"],
      });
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
