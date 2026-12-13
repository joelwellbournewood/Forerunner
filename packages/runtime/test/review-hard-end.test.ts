import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { GitHubHost } from "@forerunner/capabilities";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import { FakeGitHost } from "@forerunner/testenv";
import { MemoryVault } from "@forerunner/vault";
import { afterEach, describe, expect, it } from "vitest";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { createDaemonApp } from "../src/daemon/server.ts";
import type { ModelProvider, ModelRequest } from "../src/provider/types.ts";
import { SECRET_NAMES } from "../src/setup/wizard.ts";
import { removeHomes, ScriptedProvider, settleSessions } from "./helpers.ts";

/**
 * w8h-own-devices-rest, wave 8 (W8h-ghwd-recovery, never cut: money; W8h-ghw3-stopreview's
 * sibling). The runner kept a finished run's result for the review-only pass only when a stop
 * it saw ended the review (Stop now, Stop all, Quit). An end nothing in the process can catch
 * while the critic reviews (the process killed, a power cut, a Windows update restart) left the
 * task in review; the next start's recovery (`reviewBackToReady`), or a start check that found
 * the review's claim lapsed, put it back to Ready with nothing kept, and the next session ran the
 * specialist again: the work was paid for twice (bench walk 5 of the github-words review: coder
 * calls went from 3 to 7). Now the result is kept on its run row before the review starts.
 *
 * The hard end is composed as the bench's `restart-daemon --hard` does it: the second daemon
 * starts on the same home while the first one is still inside the critic's call and never
 * finishes (a killed process writes nothing more). GitHub is the stand-in host.
 */
const REGISTRY = join(process.cwd(), "evals", "registry");
const T0 = "2026-12-02T08:00:00.000Z";
const FULL = "ada/club";
const TITLE = "Write the welcome note in welcome.md";

type Json = Record<string, unknown>;

const isReview = (r: ModelRequest) => (r.tools ?? []).some((t) => t.name === "submit_review");

const accept = {
  tools: [
    {
      name: "submit_review",
      input: {
        grade: 92,
        confidence: "high",
        verdict: "accept",
        summary: "welcome.md says welcome.",
        findings: [],
        criteria: [],
        checks_run: [],
      },
    },
  ],
};

/**
 * The person's model: the specialist's calls and the critic's calls from their own scripts (so
 * a second specialist run is seen as one, whatever order the calls come in). `holdReview` holds
 * the first critic call until `release()`, or until its request is aborted (the daemon closed).
 */
function personModel(clock: SimulatedClock, opts: { holdReview: boolean }) {
  const work = new ScriptedProvider(
    [
      { tools: [{ name: "write_file", input: { path: "welcome.md", content: "Welcome!\n" } }] },
      { text: "Wrote welcome.md." },
    ],
    clock,
  );
  const critic = new ScriptedProvider([accept, { text: "Accepted." }], clock);
  let release: () => void = () => undefined;
  const released = new Promise<void>((r) => {
    release = r;
  });
  let reviewing = false;
  let holdNext = opts.holdReview;
  const provider: ModelProvider = {
    name: work.name,
    listModels: () => work.listModels(),
    countTokens: (t) => work.countTokens(t),
    async *stream(r) {
      if (!isReview(r)) {
        yield* work.stream(r);
        return;
      }
      reviewing = true;
      if (holdNext) {
        holdNext = false;
        await new Promise<void>((resolve) => {
          released.then(resolve);
          r.signal?.addEventListener("abort", () => resolve(), { once: true });
        });
      }
      yield* critic.stream(r);
    },
    complete: (r) => (isReview(r) ? critic.complete(r) : work.complete(r)),
  };
  return {
    provider,
    workCalls: () => work.calls.length,
    reviewCalls: () => critic.calls.length,
    /** The critic's requests, the first message holding the review's evidence. */
    reviewRequests: () => critic.calls,
    reviewing: () => reviewing,
    release: () => release(),
  };
}

describe("w8h-own-devices-rest, wave 8: a hard end during the critic's review never pays for the work again (W8h-ghwd-recovery)", () => {
  const homes: string[] = [];
  const open: RuntimeApp[] = [];
  const hosts: FakeGitHost[] = [];
  const releases: (() => void)[] = [];
  afterEach(async () => {
    for (const r of releases.splice(0)) r();
    for (const rt of open.splice(0)) await rt.close().catch(() => undefined);
    for (const h of hosts.splice(0)) await h.stop().catch(() => undefined);
    removeHomes(homes.splice(0));
  });

  async function world() {
    const clock = new SimulatedClock(T0);
    const home = mkdtempSync(join(tmpdir(), "fr-review-hard-end-"));
    homes.push(home);
    const host = await FakeGitHost.start({ rootDir: join(home, "host"), clock });
    hosts.push(host);
    host.createUser({ login: "ada", name: "Ada", email: "ada@example.test" });
    await host.createRepo({
      owner: "ada",
      name: "club",
      private: true,
      defaultBranch: "main",
      initialFiles: { "README.md": "# club\n" },
    });
    const ghToken = host.createToken({ owner: "ada", kind: "classic", scopes: ["repo"] }).token;
    const env = { FORERUNNER_HOME: home };
    const vault = new MemoryVault();
    await vault.set(SECRET_NAMES.github, ghToken);
    const stateUrl = `sqlite:${join(home, "state.sqlite")}`;
    const compose = async (
      provider: ModelProvider,
      opts: { recoverSessions: boolean; clock?: SimulatedClock },
    ) => {
      const at = opts.clock ?? clock;
      const rt = await composeRuntime({
        env,
        dirs: appDirs({ env }),
        config: {
          version: 1,
          profile: "default",
          timezone: "Europe/Zurich",
          githubApiBase: host.baseUrl,
          anthropicApiBase: "http://an.test",
          repos: [],
          credentials: { github: true, anthropic: false, anthropicSubscription: false },
          stateUrl,
        },
        clock: at,
        stateUrl,
        vault,
        gitHost: new GitHubHost({ token: ghToken, baseUrl: host.baseUrl, clock: at }),
        provider,
        registryDir: REGISTRY,
        identity: { humanName: "Ada", timezone: "Europe/Zurich", agentName: "Alice" },
        appVersion: "0.1.0-test",
        startServices: false,
        recoverSessions: opts.recoverSessions,
        tryIt: false,
        sandboxDetection: {
          engine: "none",
          problem: "not_installed",
          reason: "test: no engine",
          checkedAt: at.nowIso(),
        },
      });
      open.push(rt);
      const { app, token } = createDaemonApp(rt);
      const req = async (path: string, init: RequestInit = {}) => {
        const res = await app.request(path, {
          ...init,
          headers: {
            authorization: `Bearer ${token}`,
            "content-type": "application/json",
            ...(init.headers ?? {}),
          },
        });
        return { status: res.status, body: (await res.json().catch(() => null)) as Json };
      };
      return { rt, req };
    };
    return { clock, compose };
  }

  /**
   * The first daemon: a session whose coder finished and whose critic's call is under way.
   * `note`: the Start dialog's "Note for this session".
   */
  async function workedThenReviewing(w: Awaited<ReturnType<typeof world>>, note?: string) {
    const first = personModel(w.clock, { holdReview: true });
    releases.push(first.release);
    const a = await w.compose(first.provider, { recoverSessions: false });
    const project = await a.rt.store.project.insert({
      name: "Club site",
      goal: "A welcome page",
      repos: [FULL],
      stage: "build",
      status: "active",
      budget_usd_micro: 10_000_000,
      autonomy_level: 2,
      summary_cache: {},
      data_assets: [],
      settings: { members: [a.rt.agent.id] },
      small_project_mode: false,
      active: true,
    });
    const task = await a.rt.store.task.insert({
      project_id: project.id,
      title: TITLE,
      outcome: "welcome.md says welcome",
      acceptance_criteria: ["welcome.md exists"],
      risk_tier: 1,
      status: "ready",
      priority: 5,
      specialist: "coder",
      est_cost_usd_micro: 100_000,
      reason: "seed",
    });
    const started = await a.req("/sessions", {
      method: "POST",
      body: JSON.stringify({
        agentId: a.rt.agent.id,
        projectId: project.id,
        trigger: "manual",
        ...(note ? { note } : {}),
      }),
    });
    expect(started.status, JSON.stringify(started.body)).toBe(202);
    const sessionId = ((started.body.session as Json).id as string) ?? "";
    // Real time, at least 10 s: the coder's two calls, then the critic's call under way.
    const deadline = Date.now() + 30_000;
    for (;;) {
      const now = await a.rt.store.task.mustGet(task.id);
      if (first.reviewing() && now.status === "in_review") break;
      if (Date.now() > deadline)
        throw new Error(
          `timed out after 30 s waiting for the critic's review: ${first.workCalls()} coder calls, task ${now.status}`,
        );
      await new Promise((r) => setTimeout(r, 20));
    }
    expect(first.workCalls()).toBe(2);
    const coderRuns = async (req: typeof a.req) => {
      const costs = await req(`/costs?projectId=${encodeURIComponent(project.id)}`);
      const by = (costs.body.bySpecialist ?? []) as { key: string; runs: number }[];
      return by.find((b) => b.key === "coder")?.runs ?? 0;
    };
    expect(await coderRuns(a.req)).toBe(1);
    return { a, first, project, task, sessionId, coderRuns };
  }

  /** The next Start, through the route the Start dialog's button sends; waits for its end. */
  async function startAndWait(
    b: Awaited<ReturnType<Awaited<ReturnType<typeof world>>["compose"]>>,
    projectId: string,
    note?: string,
  ): Promise<string[]> {
    const again = await b.req("/sessions", {
      method: "POST",
      body: JSON.stringify({
        agentId: b.rt.agent.id,
        projectId,
        trigger: "manual",
        ...(note ? { note } : {}),
      }),
    });
    expect(again.status, JSON.stringify(again.body)).toBe(202);
    const id = (again.body.session as Json).id as string;
    const deadline = Date.now() + 30_000;
    for (;;) {
      const s = await b.rt.store.session.mustGet(id);
      if (!["planned", "running", "paused"].includes(s.status)) break;
      if (Date.now() > deadline)
        throw new Error(`timed out after 30 s waiting for the second session (${s.status})`);
      await new Promise((r) => setTimeout(r, 20));
    }
    await settleSessions(b.rt);
    const events = (await b.req(`/sessions/${id}/events`)).body as unknown as {
      audience?: string;
      text: string;
    }[];
    return events.filter((e) => e.audience === "person").map((e) => e.text);
  }

  it("the daemon ends hard while the critic reviews: the restart puts the task back to Ready, and the next Start reviews the kept work with no coder call; GET /costs shows one coder run", async () => {
    const w = await world();
    const { first, project, task, sessionId, coderRuns } = await workedThenReviewing(w);

    // The hard end: Forerunner starts again on the same home; the first daemon never finishes.
    const second = personModel(w.clock, { holdReview: false });
    const b = await w.compose(second.provider, { recoverSessions: true });
    const back = await b.rt.store.task.mustGet(task.id);
    expect([back.status, back.attempt]).toEqual(["ready", 0]);
    // w8j-quit-wait: the task's work is kept on this computer for its review, and the result says
    // what the next Start does with it (before: '"X" is ready again.', which said nothing of it).
    // w8j-plain-words (W8j-rvquit-prword): the coder opened its pull request before the review
    // was cut, so the result names it (before: "keeps its work on this computer", which hid it).
    expect((await b.req(`/sessions/${sessionId}`)).body.summary).toBe(
      `Interrupted: Forerunner closed while this session ran. "${TITLE}" keeps its work in pull request #2; your next Start reviews it without running it again.`,
    );

    const lines = await startAndWait(b, project.id);
    expect(lines, lines.join("\n")).toContain(
      `The critic reviews "${TITLE}": its work was done in an earlier session.`,
    );
    expect(
      lines.filter((l) => l.startsWith("The coder started")),
      lines.join("\n"),
    ).toEqual([]);
    expect(second.workCalls(), lines.join("\n")).toBe(0);
    expect(second.reviewCalls(), lines.join("\n")).toBeGreaterThan(0);
    expect((await b.rt.store.task.mustGet(task.id)).status).toBe("done");
    expect(await coderRuns(b.req)).toBe(1);
    expect(first.workCalls()).toBe(2);
  }, 120_000);

  it("the review's claim lapses after a hard end (no recovery ran: a one-shot start): the start check puts the task back to Ready priced as its review, and the next Start reviews it with no coder call", async () => {
    const w = await world();
    const { project, task, sessionId, coderRuns } = await workedThenReviewing(w);

    // A start that runs no recovery (`fr start` beside no daemon) half an hour later: the review's
    // claim lapsed (the dead daemon renews nothing: its own clock never moves again); the start
    // check puts the task back to Ready.
    const later = new SimulatedClock(new Date(Date.parse(T0) + 31 * 60_000).toISOString());
    const second = personModel(later, { holdReview: false });
    const b = await w.compose(second.provider, { recoverSessions: false, clock: later });
    const check = (await b.req(`/projects/${project.id}/start-check`)).body as {
      ready: number;
      runnable: { taskId: string; estimate: { usdMicro: number } }[];
    };
    expect(check.ready).toBe(1);
    const back = await b.rt.store.task.mustGet(task.id);
    expect([back.status, back.reason]).toEqual(["ready", "claim expired"]);
    // The Start dialog prices the review alone, not the whole task again.
    const priced = check.runnable.find((r) => r.taskId === task.id)?.estimate.usdMicro ?? 0;
    expect(priced).toBeGreaterThan(0);
    expect(priced).toBeLessThan(task.est_cost_usd_micro);

    // The session the dead daemon left is ended by the person's Stop (nothing runs it here).
    expect(
      (await b.req(`/sessions/${sessionId}/stop`, { method: "POST", body: "{}" })).status,
    ).toBe(200);
    const lines = await startAndWait(b, project.id);
    expect(lines, lines.join("\n")).toContain(
      `The critic reviews "${TITLE}": its work was done in an earlier session.`,
    );
    expect(second.workCalls(), lines.join("\n")).toBe(0);
    expect((await b.rt.store.task.mustGet(task.id)).status).toBe("done");
    expect(await coderRuns(b.req)).toBe(1);
  }, 120_000);

  it("F24 merge fixup: the review of work kept across a hard end is told the note of the session the work ran in, not the next Start's note", async () => {
    const w = await world();
    // The first Start's "Note for this session": the coder's brief carried it.
    const ranUnder = "Greet in English and in German.";
    const { task } = await workedThenReviewing(w, ranUnder);
    const second = personModel(w.clock, { holdReview: false });
    const b = await w.compose(second.provider, { recoverSessions: true });
    expect((await b.rt.store.task.mustGet(task.id)).status).toBe("ready");
    // The next Start has a note of its own; no brief of this work carried it.
    const later = "Keep every page under one screen.";
    const lines = await startAndWait(b, task.project_id, later);
    expect(lines, lines.join("\n")).toContain(
      `The critic reviews "${TITLE}": its work was done in an earlier session.`,
    );
    expect(second.workCalls(), lines.join("\n")).toBe(0);
    const review = second.reviewRequests().find((r) => isReview(r));
    expect(review, "the kept work was reviewed").toBeDefined();
    const sent = String(review?.messages[0]?.content ?? "");
    const gave = sent.slice(
      sent.indexOf("## What the person gave"),
      sent.indexOf("## Acceptance criteria"),
    );
    // The note survives the hard end on the first session's row, and the review holds the work
    // to the note its brief carried (before: no note at all reached a review).
    expect(gave).toContain(
      `The person's note for the session this work ran in: ${JSON.stringify(ranUnder)}`,
    );
    expect(sent).not.toContain(later);
    expect((await b.rt.store.task.mustGet(task.id)).status).toBe("done");
  }, 120_000);
});
