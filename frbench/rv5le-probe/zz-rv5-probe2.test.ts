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


import { appendFileSync, readFileSync, writeFileSync } from "node:fs";

const OUT = process.env.RV5_OUT ?? "/tmp/frbench/rv5le-probe/out.txt";
const log = (k: string, v: unknown) => appendFileSync(OUT, `${k} ${JSON.stringify(v)}\n`);

async function shown(client: DaemonClient, projectId: string, sessionId: string, tag: string) {
  log(`${tag} SUMMARY`, (await client.session(sessionId)).summary ?? "");
  const summary = await client.projectSummary(projectId);
  log(`${tag} LAST`, summary.lastSession?.summary ?? "");
  log(`${tag} NEXT`, summary.next ?? []);
  log(`${tag} HEADER`, (await client.project(projectId)).statusLine?.text ?? null);
  const rows = await client.tasks(projectId);
  log(`${tag} ROWS`, rows.filter((t) => /kite\/(one|two|three|four)/.test(t.title)).map((t) => `${t.title} = ${t.display?.label}`));
  log(`${tag} SESSIONROW`, (await client.projectSessions(projectId)).rows.filter((r) => r.id === sessionId).map((r) => r.gist));
  log(`${tag} STARTCHECK`, ((await client.startCheck(projectId)).pullRequestsWaiting ?? []).map((p) => `${p.title} lifts=${p.lifts ?? ""}`));
}

function offWrap(state: { off: boolean }) {
  const unreachable = () => new ForerunnerError("provider_error", "GitHub API unreachable at http://127.0.0.1:9: connection refused", { retryable: true });
  return (gh: GitHubHost) =>
    new Proxy(gh, {
      get(target, prop) {
        const value = Reflect.get(target, prop);
        if (typeof value !== "function") return value;
        return (...args: unknown[]) => (state.off ? Promise.reject(unreachable()) : (value as (...a: unknown[]) => unknown).apply(target, args));
      },
    }) as GitHubHost;
}

const TITLES = ["one", "two", "three", "four"].map((n) => `Write kite/${n}.txt`);


describe("rv5 probe 2", () => {
  it("S2b accept path: each of four tasks kept while GitHub did not answer, the limit at each critic's accept", async () => {
    const st = { off: false };
    const w = await limitWorld("rvfived", { "README.md": "# rvfived\n" }, offWrap(st));
    const composed = await w.compose();
    const { rt, client } = composed;
    let armed = false;
    const cpush = composed.criticCalls.push.bind(composed.criticCalls);
    composed.criticCalls.push = (...items) => {
      if (armed) {
        st.off = false;
        w.host.secondaryLimit = { status: 403, retryAfterSec: HOUR, method: "POST", path: /\/repos\/alice\/rvfived\/pulls$/ };
      }
      return cpush(...items);
    };
    const spush = composed.specialistCalls.push.bind(composed.specialistCalls);
    composed.specialistCalls.push = (...items) => {
      if (armed) st.off = true;
      return spush(...items);
    };
    const start = async (projectId: string) => {
      const agentId = (await client.agents())[0]?.id ?? "";
      const started = await client.startSession({ agentId, projectId });
      const id = started.session?.id ?? "";
      await eventually(async () => (await client.session(id)).status !== "running", "session end", async () => "", 120_000);
      await settleSessions(rt);
      return id;
    };
    try {
      const project = await client.createProject({ name: "Kite club", goal: "The club's pages", repos: ["alice/rvfived"] });
      await client.createTask(project.id, { title: "Write kite/about.txt about the club", outcome: "kite/about.txt tells the club's story", riskTier: 1, specialist: "coder" });
      await start(project.id);
      const ids: string[] = [];
      for (const title of TITLES) ids.push((await client.createTask(project.id, { title, outcome: `${title.slice(6)} holds one line`, riskTier: 1, specialist: "coder" })).id);
      armed = true;
      const id = await start(project.id);
      armed = false;
      st.off = false;
      w.host.secondaryLimit = null;
      log("S2b LOG", (await client.sessionEvents(id)).filter((e) => e.audience === "person").map((e) => e.text));
      await client.projectSummary(project.id);
      await shown(client, project.id, id, "S2b-ALL");
      rmSync(join(rt.dirs.worktrees, ids[0] ?? "", ".git", PUSH_HELD_FILE), { force: true });
      await client.projectSummary(project.id);
      await shown(client, project.id, id, "S2b-ONEGONE");
      for (const k of ids.slice(1)) rmSync(join(rt.dirs.worktrees, k, ".git", PUSH_HELD_FILE), { force: true });
      await client.projectSummary(project.id);
      await shown(client, project.id, id, "S2b-ALLGONE");
    } finally {
      w.host.secondaryLimit = null;
      await settleSessions(rt);
      await rt.close();
      await w.host.stop();
      rmSync(w.work, { recursive: true, force: true });
    }
  }, 300_000);

  it("S4/S5 the earlier session's page: PR opened since (S4), limit-held since (S5); S6 reads before any sweep after a restart", async () => {
    const st = { off: false };
    const w = await limitWorld("rvfivee", { "README.md": "# rvfivee\n" }, offWrap(st));
    let { rt, client } = await w.compose();
    const start = async (projectId: string) => {
      const agentId = (await client.agents())[0]?.id ?? "";
      const started = await client.startSession({ agentId, projectId });
      const id = started.session?.id ?? "";
      await eventually(async () => (await client.session(id)).status !== "running", "session end", async () => "", 120_000);
      await settleSessions(rt);
      return id;
    };
    try {
      const project = await client.createProject({ name: "Kite club", goal: "The club's pages", repos: ["alice/rvfivee"] });
      await client.createTask(project.id, { title: "Write kite/about.txt about the club", outcome: "kite/about.txt tells the club's story", riskTier: 1, specialist: "coder" });
      await start(project.id);
      // S4: one kept while off, then a Start with GitHub answering opens it.
      await client.createTask(project.id, { title: "Write kite/zero.txt", outcome: "kite/zero.txt holds one line", riskTier: 1, specialist: "coder" });
      st.off = true;
      const keptA = await start(project.id);
      st.off = false;
      const opened = await start(project.id);
      await shown(client, project.id, keptA, "S4-KEPTSESSION-AFTER-OPEN");
      log("S4 OPEN-SESSION SUMMARY", (await client.session(opened)).summary ?? "");
      // S5: four kept while off, then a Start under the limit.
      const ids: string[] = [];
      for (const title of TITLES) ids.push((await client.createTask(project.id, { title, outcome: `${title.slice(6)} holds one line`, riskTier: 1, specialist: "coder" })).id);
      st.off = true;
      const keptB = await start(project.id);
      st.off = false;
      w.host.secondaryLimit = { status: 403, retryAfterSec: HOUR, method: "POST", path: /\/repos\/alice\/rvfivee\/pulls$/ };
      const limited = await start(project.id);
      w.host.secondaryLimit = null;
      await shown(client, project.id, keptB, "S5-KEPTSESSION-AFTER-LIMIT");
      // S6: all four holds removed, the daemon restarted, the Sessions tab and the session page read first.
      for (const k of ids) rmSync(join(rt.dirs.worktrees, k, ".git", PUSH_HELD_FILE));
      await rt.close();
      ({ rt, client } = await w.compose());
      log("S6 SESSIONROW-FIRST", (await client.projectSessions(project.id)).rows.filter((r) => r.id === limited).map((r) => r.gist));
      log("S6 PAGE-FIRST", (await client.session(limited)).summary ?? "");
      await client.projectSummary(project.id);
      await shown(client, project.id, limited, "S6-AFTER-OVERVIEW");
    } finally {
      w.host.secondaryLimit = null;
      await settleSessions(rt);
      await rt.close();
      await w.host.stop();
      rmSync(w.work, { recursive: true, force: true });
    }
  }, 300_000);
});
