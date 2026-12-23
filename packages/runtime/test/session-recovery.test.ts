import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { formatUsd } from "@forerunner/billing";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import { MemoryVault } from "@forerunner/vault";
import { afterEach, describe, expect, it, vi } from "vitest";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { endQuitStoppedSessions, quitEndDeps, sessionsQuitStops } from "../src/daemon/quit-ends.ts";
import { resultAfterWait } from "../src/daemon/run-indicator.ts";
import { createDaemonApp } from "../src/daemon/server.ts";
import { recoverInterruptedSessions } from "../src/session/recovery.ts";
import { INTERRUPTED_UPDATE_LEAD } from "../src/session/recovery-words.ts";
import { keepPending } from "../src/session/review-pending.ts";
import { QUIT_REASON, sessionStatusText } from "../src/session/stop-words.ts";
import { ScriptedProvider } from "./helpers.ts";

/**
 * Core-experience design §4.10 (crash recovery): a daemon that died while a session ran left
 * the session `running`, its run `running` and its task `in_progress` under a claim nobody
 * renews. Before, every later Start answered "agent Alice already has an active session
 * <uuid>" (409) for good, Stop on the ghost did nothing and a restart did not clear it. Now
 * the next daemon start ends the ghost as interrupted, puts the task back to ready, posts one
 * Update, and the next Start works the first time. Composed twice on one home: the state a dead
 * process left is what the second start reads.
 */
const REGISTRY = join(process.cwd(), "evals", "registry");
const HOUR = 60 * 60 * 1000;

describe("a session a dead daemon left running is ended at the next start (design §4.10)", () => {
  const opened: RuntimeApp[] = [];
  afterEach(async () => {
    for (const rt of opened.splice(0)) await rt.close().catch(() => undefined);
  });
  const compose = async (home: string, clock: SimulatedClock, recover: boolean) => {
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      vault: new MemoryVault(),
      provider: new ScriptedProvider([{ text: "Done." }], clock),
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.1.0-test",
      startServices: false,
      recoverSessions: recover,
    });
    opened.push(rt);
    return rt;
  };

  /** What a daemon that died mid-task leaves: a running session, a running run, a held task. */
  const leaveAGhost = async (rt: RuntimeApp) => {
    const project = await rt.store.project.insert({
      name: "Quote page",
      goal: "A page with a quote",
      stage: "build",
      status: "active",
      budget_usd_micro: 50_000_000,
      autonomy_level: 2,
    });
    const task = await rt.store.task.insert({
      project_id: project.id,
      title: "Create the page skeleton",
      outcome: "index.html exists",
      acceptance_criteria: ["index.html exists"],
      risk_tier: 1,
      status: "ready",
      priority: 5,
    });
    const other = await rt.store.task.insert({
      project_id: project.id,
      title: "Write the README",
      outcome: "README.md exists",
      acceptance_criteria: ["README.md exists"],
      risk_tier: 1,
      status: "ready",
      priority: 1,
    });
    let session = await rt.store.session.insert({
      agent_id: rt.agent.id,
      project_id: project.id,
      trigger: "manual",
      plan: {},
      budget_cap_usd_micro: 5_000_000,
      step_cap: 200,
      spent_usd_micro: 0,
      steps: 0,
      status: "planned",
      summary: "",
      handoff: {},
      runner: "pc",
      author_agent: rt.agent.id,
    });
    session = await rt.store.session.start(session.id, session.version);
    const claim = await rt.store.task.claim(task.id, rt.agent.id, HOUR);
    if (!claim.ok) throw new Error("claim failed");
    await rt.store.task.transition(task.id, claim.task.version, "in_progress", "started work", {
      agentId: rt.agent.id,
    });
    await rt.store.run.insert({
      task_id: task.id,
      session_id: session.id,
      specialist: "coder",
      model: "fake",
      provider: "fake",
      effort: "low",
      prompt_version: "v1",
      billing_source_id: null,
      outcome: "running",
      author_agent: rt.agent.id,
    });
    return { project, task, other, session };
  };

  it("ends the ghost as interrupted, frees its task, posts one Update; the next Start works", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-recovery-"));
    const clock = new SimulatedClock("2026-11-01T12:00:00Z");
    const first = await compose(home, clock, false);
    const ghost = await leaveAGhost(first);
    // The first process dies here: nothing it held is released (no Quit, no kill).
    opened.splice(0);

    const rt = await compose(home, clock, true);
    const session = await rt.store.session.mustGet(ghost.session.id);
    expect(session.status).toBe("stopped");
    expect(session.summary).toBe(
      'Interrupted: Forerunner closed while this session ran. "Create the page skeleton" is ready again.',
    );
    expect((session.handoff as { stop_reason?: string }).stop_reason).toBe("interrupted");
    const task = await rt.store.task.mustGet(ghost.task.id);
    expect(task.status).toBe("ready");
    expect(task.claimed_by).toBeNull();
    expect(task.reason).toBe("Forerunner closed while it ran");
    const runs = await rt.store.run.forSession(ghost.session.id);
    expect(runs.map((r) => r.outcome)).toEqual(["killed"]);
    // One Update, in the person's words.
    const human = (await rt.store.human.list({}, { limit: 1 }))[0];
    const updates = (await rt.store.message.inbox({ humanId: human?.id ?? "" })).filter((m) =>
      /interrupted/.test(m.body),
    );
    expect(updates.map((m) => m.body)).toEqual([
      'Your last session was interrupted when Forerunner closed. On Quote page, "Create the page skeleton" is ready again.',
    ]);

    // The next Start works the first time: no 409, no "already has an active session".
    const { app, token } = createDaemonApp(rt);
    const res = await app.request("/sessions", {
      method: "POST",
      body: JSON.stringify({
        agentId: rt.agent.id,
        projectId: ghost.project.id,
        trigger: "manual",
      }),
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    });
    const body = await res.text();
    expect(body).not.toContain("already has an active session");
    expect(res.status).toBe(202);

    // A third start of the daemon finds nothing more to recover and posts nothing more (the
    // daemon lock keeps two daemons off one home, so the second ends before the third starts).
    // The person stops the new session first: left alone it works through its tasks and their
    // retries, which took longer than 5 s on Windows CI. A session that already ended is left
    // as it is.
    const started = JSON.parse(body) as { session?: { id?: string } | null };
    const newSessionId = started.session?.id;
    if (newSessionId) {
      const stop = await app.request(`/sessions/${newSessionId}/stop`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
      });
      expect(stop.status).toBe(200);
    }
    for (let i = 0; i < 1200 && (await rt.store.session.active(rt.agent.id)).length > 0; i++)
      await new Promise((r) => setTimeout(r, 25));
    expect(await rt.store.session.active(rt.agent.id)).toEqual([]);
    const again = await compose(home, clock, true);
    const more = (await again.store.message.inbox({ humanId: human?.id ?? "" })).filter((m) =>
      /interrupted/.test(m.body),
    );
    expect(more).toHaveLength(1);
  }, 120_000);

  it("what the cut run had written is said, listed on the session's page and told to the next run (the walk of 2026-12-23)", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-recovery-begun-"));
    const clock = new SimulatedClock("2026-11-01T12:00:00Z");
    const first = await compose(home, clock, false);
    const ghost = await leaveAGhost(first);
    const human = (await first.store.human.list({}, { limit: 1 }))[0];
    const ended = await recoverInterruptedSessions({
      store: first.store,
      clock,
      agentIds: [first.agent.id],
      humanId: human?.id ?? "",
      principalId: first.agent.id,
      keepCutShortWork: async (t) => (t.id === ghost.task.id ? ["index.html", "style.css"] : []),
    });
    expect(ended.map((e) => e.begun.map((t) => t.title))).toEqual([["Create the page skeleton"]]);
    const said = '"Create the page skeleton" is ready again: its work so far is kept.';
    const session = await first.store.session.mustGet(ghost.session.id);
    expect(session.summary).toBe(`Interrupted: Forerunner closed while this session ran. ${said}`);
    const updates = await first.store.message.inbox({ humanId: human?.id ?? "" });
    expect(updates.map((m) => m.body)).toEqual([
      `Your last session was interrupted when Forerunner closed. On Quote page, ${said}`,
    ]);
    // Once the task is done, the line says so.
    const read = () =>
      resultAfterWait(
        first.store,
        ghost.project.id,
        updates[0]?.created_at,
        updates[0]?.body ?? "",
      );
    expect(await read()).toBe(updates[0]?.body);
    let row = await first.store.task.mustGet(ghost.task.id);
    const claim = await first.store.task.claim(row.id, first.agent.id, HOUR);
    if (!claim.ok) throw new Error("claim failed");
    row = claim.task;
    for (const to of ["in_progress", "in_review", "done"] as const)
      row = await first.store.task.transition(row.id, row.version, to, "worked on");
    expect(await read()).toBe(
      'Your last session was interrupted when Forerunner closed. On Quote page, "Create the page skeleton" is done now.',
    );
    const events = await first.store.event.list(ghost.session.id, 0, 100);
    expect(events.filter((e) => e.type === "task.files").map((e) => e.payload)).toEqual([
      { taskId: ghost.task.id, files: ["index.html", "style.css"] },
    ]);
    expect(events.at(-1)?.payload).toMatchObject({ begun: 1 });
  });

  it("Stop on a session nothing runs ends it (no live run to stop)", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-recovery-stop-"));
    const clock = new SimulatedClock("2026-11-01T12:00:00Z");
    const first = await compose(home, clock, false);
    const ghost = await leaveAGhost(first);
    opened.splice(0);
    // A one-shot or a daemon that did not recover (the switch off) still has the ghost.
    const rt = await compose(home, clock, false);
    expect((await rt.store.session.mustGet(ghost.session.id)).status).toBe("running");
    const { app, token } = createDaemonApp(rt);
    const res = await app.request(`/sessions/${ghost.session.id}/stop`, {
      method: "POST",
      body: "{}",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    });
    expect(res.status).toBe(200);
    const view = (await res.json()) as { status: string; statusText?: string };
    expect(view.status).toBe("stopped");
    expect(view.statusText).toBe("Stopped by you");
    const task = await rt.store.task.mustGet(ghost.task.id);
    expect(task.status).toBe("ready");
    expect(task.reason).toBe("Stopped by you");
    expect(await rt.store.session.active(rt.agent.id)).toEqual([]);
  }, 120_000);

  it("a task the critic was reviewing when Forerunner closed is ready again; one whose card waits stays (phase C review)", async () => {
    // Releasing a claim puts back only a claimed or running task: one whose review was going
    // read "Being reviewed" for good, with no card, while the result said it was ready again,
    // and no session plans a task in review.
    const home = mkdtempSync(join(tmpdir(), "fr-recovery-review-"));
    const clock = new SimulatedClock("2026-11-01T12:00:00Z");
    const first = await compose(home, clock, false);
    const ghost = await leaveAGhost(first);
    const reviewing = await first.store.task.mustGet(ghost.task.id);
    await first.store.task.transition(reviewing.id, reviewing.version, "in_review", "Wrote it.", {
      agentId: first.agent.id,
    });
    // An earlier task of the same session whose review failed waits on its card (U-045).
    const waiting = await first.store.task.insert({
      project_id: ghost.project.id,
      title: "Style the page",
      outcome: "styles.css exists",
      acceptance_criteria: ["styles.css exists"],
      risk_tier: 1,
      status: "in_review",
      priority: 3,
    } as never);
    await first.store.run.insert({
      task_id: waiting.id,
      session_id: ghost.session.id,
      specialist: "coder",
      model: "fake",
      provider: "fake",
      effort: "low",
      prompt_version: "v1",
      billing_source_id: null,
      outcome: "success",
      author_agent: first.agent.id,
    });
    const human = (await first.store.human.list({}, { limit: 1 }))[0];
    await first.store.humanRequest.insert({
      human_id: human?.id ?? "",
      project_id: ghost.project.id,
      task_id: waiting.id,
      session_id: ghost.session.id,
      kind: "approval",
      why: '"Style the page" could not be reviewed.',
      steps: [],
      options: ["Try again", "Mark done anyway", "Cancel task"],
      blocking: true,
      risk: "medium",
      change_card: { key: "critic:review_failed", task_id: waiting.id },
      author_agent: first.agent.id,
    } as never);
    opened.splice(0);

    const rt = await compose(home, clock, true);
    const task = await rt.store.task.mustGet(ghost.task.id);
    expect(task.status).toBe("ready");
    expect(task.reason).toBe("Forerunner closed while it ran");
    expect((await rt.store.session.mustGet(ghost.session.id)).summary).toBe(
      'Interrupted: Forerunner closed while this session ran. "Create the page skeleton" is ready again.',
    );
    expect((await rt.store.task.mustGet(waiting.id)).status).toBe("in_review");
  }, 120_000);

  it("a task being reviewed when the person quit Forerunner is ready again at the next start (L-1)", async () => {
    // Live check of phase C (2026-11-02): Quit during "Being reviewed", then reopen. Quit's
    // stop released every claim (`POST /shutdown` -> the kill switch), and a released task in
    // review keeps its status; the process ended before the runner put the task back. The next
    // start ended the session but freed only the tasks still claimed ('{"tasks":[]}'), so the
    // task read "Being reviewed · The critic is checking the work." for good, Start had nothing
    // to run, and the Update said "Nothing was left half done."
    const home = mkdtempSync(join(tmpdir(), "fr-recovery-quit-review-"));
    const clock = new SimulatedClock("2026-11-01T12:00:00Z");
    const first = await compose(home, clock, false);
    const ghost = await leaveAGhost(first);
    const reviewing = await first.store.task.mustGet(ghost.task.id);
    await first.store.task.transition(reviewing.id, reviewing.version, "in_review", "Wrote it.", {
      agentId: first.agent.id,
    });
    // Quit: what the desktop shell's Quit asks of the daemon (POST /shutdown), then the
    // process ends before the session's own end is written.
    const quit = createDaemonApp(first, { onShutdown: () => undefined });
    const shutdown = await quit.app.request("/shutdown", {
      method: "POST",
      headers: { authorization: `Bearer ${quit.token}` },
    });
    expect(shutdown.status).toBe(202);
    const left = await first.store.task.mustGet(ghost.task.id);
    expect([left.status, left.claimed_by]).toEqual(["in_review", null]);
    opened.splice(0);

    const rt = await compose(home, clock, true);
    const task = await rt.store.task.mustGet(ghost.task.id);
    expect(task.status).toBe("ready");
    expect(task.reason).toBe("Forerunner closed while it ran");
    expect((await rt.store.session.mustGet(ghost.session.id)).summary).toBe(
      'Interrupted: Forerunner closed while this session ran. "Create the page skeleton" is ready again.',
    );
    const human = (await rt.store.human.list({}, { limit: 1 }))[0];
    const updates = (await rt.store.message.inbox({ humanId: human?.id ?? "" })).filter((m) =>
      /interrupted/.test(m.body),
    );
    expect(updates.map((m) => m.body)).toEqual([
      'Your last session was interrupted when Forerunner closed. On Quote page, "Create the page skeleton" is ready again.',
    ]);
    // What the Tasks tab and the Start dialog read: Ready, and Start runs it.
    const { app, token } = createDaemonApp(rt);
    const get = async (path: string) =>
      (await (
        await app.request(path, { headers: { authorization: `Bearer ${token}` } })
      ).json()) as Record<string, unknown>;
    const views = (await get(`/projects/${ghost.project.id}/tasks`)) as unknown as {
      id: string;
      display?: { label: string };
    }[];
    expect(views.find((v) => v.id === ghost.task.id)?.display?.label).toBe("Ready");
    const check = await get(`/projects/${ghost.project.id}/start-check`);
    expect((check.runnable as { taskId: string }[]).map((t) => t.taskId)).toContain(ghost.task.id);
  }, 120_000);

  it("w8j-quit-wait: a task whose run Quit stopped with its work kept says so, never 'Nothing was left half done.'", async () => {
    // Bench walk of w8j-quit-wait (2026-12-04): Quit while a task's push to GitHub was held, then
    // Quit now; the work stayed kept on this computer for the next Start, which reviewed it with
    // no specialist call and opened its pull request. The Update after the restart said "Your
    // last session was interrupted when Forerunner closed. Nothing was left half done.": Quit's
    // stop had given the task back, so the restart released nothing and named nothing.
    const home = mkdtempSync(join(tmpdir(), "fr-recovery-quit-kept-"));
    const clock = new SimulatedClock("2026-11-01T12:00:00Z");
    const first = await compose(home, clock, false);
    const ghost = await leaveAGhost(first);
    const run = (await first.store.run.forSession(ghost.session.id))[0];
    if (!run) throw new Error("no run");
    const task = await first.store.task.mustGet(ghost.task.id);
    // What the run kept ahead of its push (the runner's keepForReview).
    await keepPending(first.store, run.id, {
      attempt: task.attempt,
      specialist: "coder",
      summary: "Wrote index.html.",
      finalReport: "Wrote index.html.",
      changedFiles: ["index.html"],
      workHash: "kept",
    });
    // Quit (POST /shutdown): every run stops and every claim is released; the process ends
    // before the session's own end is written.
    const quit = createDaemonApp(first, { onShutdown: () => undefined });
    const shutdown = await quit.app.request("/shutdown", {
      method: "POST",
      headers: { authorization: `Bearer ${quit.token}` },
    });
    expect(shutdown.status).toBe(202);
    expect((await first.store.task.mustGet(ghost.task.id)).claimed_by).toBeNull();
    opened.splice(0);

    const rt = await compose(home, clock, true);
    const kept =
      '"Create the page skeleton" keeps its work on this computer; your next Start reviews it without running it again.';
    const human = (await rt.store.human.list({}, { limit: 1 }))[0];
    const updates = (await rt.store.message.inbox({ humanId: human?.id ?? "" }))
      .filter((m) => /interrupted/.test(m.body))
      .map((m) => m.body);
    expect(updates).toEqual([
      `Your last session was interrupted when Forerunner closed. On Quote page, ${kept}`,
    ]);
    expect((await rt.store.session.mustGet(ghost.session.id)).summary).toBe(
      `Interrupted: Forerunner closed while this session ran. ${kept}`,
    );
    expect((await rt.store.task.mustGet(ghost.task.id)).status).toBe("ready");
  }, 120_000);

  it("w8j-plain-words (W8j-rvquit-prword): a kept task whose pull request opened while Quit waited says the pull request, in one sentence", async () => {
    // Review NB5 of w8j-quit-wait: the push finished while Quit waited and #N opened, but the
    // restart's Update said only '"X" keeps its work on this computer; your next Start reviews
    // it without running it again.', leaving out that its pull request is already open.
    const home = mkdtempSync(join(tmpdir(), "fr-recovery-quit-kept-pr-"));
    const clock = new SimulatedClock("2026-11-01T12:00:00Z");
    const first = await compose(home, clock, false);
    const ghost = await leaveAGhost(first);
    const run = (await first.store.run.forSession(ghost.session.id))[0];
    if (!run) throw new Error("no run");
    const task = await first.store.task.mustGet(ghost.task.id);
    await keepPending(first.store, run.id, {
      attempt: task.attempt,
      specialist: "coder",
      summary: "Wrote index.html.",
      finalReport: "Wrote index.html.",
      changedFiles: ["index.html"],
      workHash: "kept",
    });
    // The push Quit waited for finished and opened the task's pull request.
    await first.store.task.patch(task.id, {
      pr_url: "https://github.com/ada/site/pull/7",
      version: task.version,
    } as never);
    const quit = createDaemonApp(first, { onShutdown: () => undefined });
    const shutdown = await quit.app.request("/shutdown", {
      method: "POST",
      headers: { authorization: `Bearer ${quit.token}` },
    });
    expect(shutdown.status).toBe(202);
    opened.splice(0);

    const rt = await compose(home, clock, true);
    const kept =
      '"Create the page skeleton" keeps its work in pull request #7; your next Start reviews it without running it again.';
    const human = (await rt.store.human.list({}, { limit: 1 }))[0];
    const updates = (await rt.store.message.inbox({ humanId: human?.id ?? "" }))
      .filter((m) => /interrupted/.test(m.body))
      .map((m) => m.body);
    expect(updates).toEqual([
      `Your last session was interrupted when Forerunner closed. On Quote page, ${kept}`,
    ]);
    expect((await rt.store.session.mustGet(ghost.session.id)).summary).toBe(
      `Interrupted: Forerunner closed while this session ran. ${kept}`,
    );
  }, 120_000);

  it("w8j-plain-words (W8j-rvquit-staleupdate): a second Quit's Update replaces the first one's for the same task; an Update about another task stays", async () => {
    // Review NB7 of w8j-quit-wait: after a second Quit the Inbox kept two kept-work Updates for
    // the same task, and the older one ('... keeps its work on this computer') was stale.
    const home = mkdtempSync(join(tmpdir(), "fr-recovery-quit-twice-"));
    const clock = new SimulatedClock("2026-11-01T12:00:00Z");
    const quitNow = async (rt: RuntimeApp) => {
      const quit = createDaemonApp(rt, { onShutdown: () => undefined });
      const shutdown = await quit.app.request("/shutdown", {
        method: "POST",
        headers: { authorization: `Bearer ${quit.token}` },
      });
      expect(shutdown.status).toBe(202);
    };
    const keepWork = async (rt: RuntimeApp, runId: string, attempt: number) =>
      keepPending(rt.store, runId, {
        attempt,
        specialist: "coder",
        summary: "Wrote index.html.",
        finalReport: "Wrote index.html.",
        changedFiles: ["index.html"],
        workHash: "kept",
      });
    const first = await compose(home, clock, false);
    const ghost = await leaveAGhost(first);
    const run = (await first.store.run.forSession(ghost.session.id))[0];
    if (!run) throw new Error("no run");
    await keepWork(first, run.id, (await first.store.task.mustGet(ghost.task.id)).attempt);
    await quitNow(first);
    opened.splice(0);

    // The restart writes the first Update. The person starts again; the run keeps its work for
    // the review again, its pull request opens, and the person quits a second time.
    clock.advance(60_000);
    const second = await compose(home, clock, true);
    const human = (await second.store.human.list({}, { limit: 1 }))[0];
    const humanId = human?.id ?? "";
    const interrupted = async (rt: RuntimeApp) =>
      (await rt.store.message.inbox({ humanId }))
        .filter((m) => m.body.startsWith(INTERRUPTED_UPDATE_LEAD))
        .map((m) => m.body);
    expect(await interrupted(second)).toEqual([
      `${INTERRUPTED_UPDATE_LEAD} On Quote page, "Create the page skeleton" keeps its work on this computer; your next Start reviews it without running it again.`,
    ]);
    // An earlier Update about another task of the project: not about the same task, so it stays.
    const readme = `${INTERRUPTED_UPDATE_LEAD} On Quote page, "Write the README" is ready again.`;
    await second.store.message.send({
      from_agent_id: second.agent.id,
      to_human_id: humanId,
      project_id: ghost.project.id,
      type: "info",
      body: readme,
      requires_ack: false,
      author_agent: second.agent.id,
    });
    clock.advance(60_000);
    let session = await second.store.session.insert({
      agent_id: second.agent.id,
      project_id: ghost.project.id,
      trigger: "manual",
      plan: {},
      budget_cap_usd_micro: 5_000_000,
      step_cap: 200,
      spent_usd_micro: 0,
      steps: 0,
      status: "planned",
      summary: "",
      handoff: {},
      runner: "pc",
      author_agent: second.agent.id,
    });
    session = await second.store.session.start(session.id, session.version);
    const claim = await second.store.task.claim(ghost.task.id, second.agent.id, HOUR);
    if (!claim.ok) throw new Error("claim failed");
    const working = await second.store.task.transition(
      ghost.task.id,
      claim.task.version,
      "in_progress",
      "started work",
      { agentId: second.agent.id },
    );
    const again = await second.store.run.insert({
      task_id: ghost.task.id,
      session_id: session.id,
      specialist: "coder",
      model: "fake",
      provider: "fake",
      effort: "low",
      prompt_version: "v1",
      billing_source_id: null,
      outcome: "running",
      author_agent: second.agent.id,
    });
    await keepWork(second, again.id, working.attempt);
    await second.store.task.patch(ghost.task.id, {
      pr_url: "https://github.com/ada/site/pull/7",
      version: working.version,
    } as never);
    await quitNow(second);
    opened.splice(0);

    clock.advance(60_000);
    const third = await compose(home, clock, true);
    // One Update for the task, the newer one; the one about the README is still there.
    expect(await interrupted(third)).toEqual([
      readme,
      `${INTERRUPTED_UPDATE_LEAD} On Quote page, "Create the page skeleton" keeps its work in pull request #7; your next Start reviews it without running it again.`,
    ]);
  }, 120_000);

  it("w8j-plain-words (W8j-rvquit-staleupdate): a hard end while the next Start reviews the kept work still says the work is kept, in the one Update", async () => {
    // Bench walk of w8j-plain-words (2026-12-04): a hard end once the task's pull request #2 was
    // open and the critic reviewed it, then a Start whose review-only pass the critic read, and a
    // second hard end. The second restart's Update replaced the first one's, but said
    // '"Create the page skeleton in index.html" is ready again.': the session that reviewed the
    // kept work ran no work run of its own, so the kept work was not looked for. The next Start
    // reviewed it again without running it ('its work was done in an earlier session').
    const home = mkdtempSync(join(tmpdir(), "fr-recovery-crash-review-"));
    const clock = new SimulatedClock("2026-11-01T12:00:00Z");
    const first = await compose(home, clock, false);
    const ghost = await leaveAGhost(first);
    const run = (await first.store.run.forSession(ghost.session.id))[0];
    if (!run) throw new Error("no run");
    const task = await first.store.task.mustGet(ghost.task.id);
    await keepPending(first.store, run.id, {
      attempt: task.attempt,
      specialist: "coder",
      summary: "Wrote index.html.",
      finalReport: "Wrote index.html.",
      changedFiles: ["index.html"],
      workHash: "kept",
    });
    await first.store.task.patch(task.id, {
      pr_url: "https://github.com/ada/site/pull/2",
      version: task.version,
    } as never);
    opened.splice(0);

    clock.advance(60_000);
    const second = await compose(home, clock, true);
    const human = (await second.store.human.list({}, { limit: 1 }))[0];
    const humanId = human?.id ?? "";
    const kept =
      '"Create the page skeleton" keeps its work in pull request #2; your next Start reviews it without running it again.';
    const interrupted = async (rt: RuntimeApp) =>
      (await rt.store.message.inbox({ humanId }))
        .filter((m) => m.body.startsWith(INTERRUPTED_UPDATE_LEAD))
        .map((m) => m.body);
    expect(await interrupted(second)).toEqual([
      `${INTERRUPTED_UPDATE_LEAD} On Quote page, ${kept}`,
    ]);

    // The next Start: its review-only pass claims the task and the critic reads the kept work;
    // no work run of this session. The process ends hard while the critic reads.
    clock.advance(60_000);
    let session = await second.store.session.insert({
      agent_id: second.agent.id,
      project_id: ghost.project.id,
      trigger: "manual",
      plan: {},
      budget_cap_usd_micro: 5_000_000,
      step_cap: 200,
      spent_usd_micro: 0,
      steps: 0,
      status: "planned",
      summary: "",
      handoff: {},
      runner: "pc",
      author_agent: second.agent.id,
    });
    session = await second.store.session.start(session.id, session.version);
    const claim = await second.store.task.claim(ghost.task.id, second.agent.id, HOUR);
    if (!claim.ok) throw new Error("claim failed");
    await second.store.task.transition(
      ghost.task.id,
      claim.task.version,
      "in_progress",
      "started work",
      { agentId: second.agent.id },
    );
    opened.splice(0);

    clock.advance(60_000);
    const third = await compose(home, clock, true);
    expect((await third.store.session.mustGet(session.id)).summary).toBe(
      `Interrupted: Forerunner closed while this session ran. ${kept}`,
    );
    expect(await interrupted(third)).toEqual([`${INTERRUPTED_UPDATE_LEAD} On Quote page, ${kept}`]);
    expect((await third.store.task.mustGet(ghost.task.id)).status).toBe("ready");
  }, 120_000);

  it("w8j-quit-wait: a task a crash left with its work kept is named once, as kept, not as ready again", async () => {
    // A power cut during the push: the task is still claimed, and its work was kept ahead of the
    // push. The restart releases it; the Update says what the next Start does with it.
    const home = mkdtempSync(join(tmpdir(), "fr-recovery-crash-kept-"));
    const clock = new SimulatedClock("2026-11-01T12:00:00Z");
    const first = await compose(home, clock, false);
    const ghost = await leaveAGhost(first);
    const run = (await first.store.run.forSession(ghost.session.id))[0];
    if (!run) throw new Error("no run");
    const task = await first.store.task.mustGet(ghost.task.id);
    await keepPending(first.store, run.id, {
      attempt: task.attempt,
      specialist: "coder",
      summary: "Wrote index.html.",
      finalReport: "Wrote index.html.",
      changedFiles: ["index.html"],
      workHash: "kept",
    });
    opened.splice(0);

    const rt = await compose(home, clock, true);
    const human = (await rt.store.human.list({}, { limit: 1 }))[0];
    const updates = (await rt.store.message.inbox({ humanId: human?.id ?? "" }))
      .filter((m) => /interrupted/.test(m.body))
      .map((m) => m.body);
    expect(updates).toEqual([
      'Your last session was interrupted when Forerunner closed. On Quote page, "Create the page skeleton" keeps its work on this computer; your next Start reviews it without running it again.',
    ]);
    expect((await rt.store.task.mustGet(ghost.task.id)).status).toBe("ready");
  }, 120_000);

  it("a background job's row (the critic's calibration) is ended without telling the person", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-recovery-critic-"));
    const clock = new SimulatedClock("2026-11-01T12:00:00Z");
    const first = await compose(home, clock, false);
    // What a daemon that died during the monthly calibration leaves: the critic's own row, on
    // no project (ADR 0102 decision 4).
    let calibration = await first.store.session.insert({
      agent_id: first.criticAgent.id,
      project_id: null,
      trigger: "schedule",
      plan: {},
      budget_cap_usd_micro: 5_000_000,
      step_cap: 200,
      spent_usd_micro: 0,
      steps: 0,
      status: "planned",
      summary: "",
      handoff: {},
      runner: "pc",
      author_agent: first.criticAgent.id,
    });
    calibration = await first.store.session.start(calibration.id, calibration.version);
    opened.splice(0);

    const rt = await compose(home, clock, true);
    // Ended, so it holds the critic's one session no longer.
    expect((await rt.store.session.mustGet(calibration.id)).status).toBe("stopped");
    expect(await rt.store.session.active(rt.criticAgent.id)).toEqual([]);
    // Not the person's session: no "Your last session was interrupted" Update for it.
    const human = (await rt.store.human.list({}, { limit: 1 }))[0];
    const updates = (await rt.store.message.inbox({ humanId: human?.id ?? "" })).filter((m) =>
      /interrupted/.test(m.body),
    );
    expect(updates).toEqual([]);
  }, 120_000);

  // The leftovers of wave 7 (R-recovery): a session that finished one task (accepted, its
  // spend booked) before the daemon died read "Interrupted: Forerunner closed: nothing done.
  // $0.00." on its page, and the Overview said "No session yet": the ended event carried no
  // counts or spend, and only the live runner wrote the project's last session.
  it("a session that finished a task before the crash says what it did and spent, and is the project's last session", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-recovery-done-"));
    const clock = new SimulatedClock("2026-11-01T12:00:00Z");
    const first = await compose(home, clock, false);
    const ghost = await leaveAGhost(first);
    // Before the crash the session finished "Write the README": its run, its review, its spend.
    await first.store.run.insert({
      task_id: ghost.other.id,
      session_id: ghost.session.id,
      specialist: "coder",
      model: "fake",
      provider: "fake",
      effort: "low",
      prompt_version: "v1",
      billing_source_id: null,
      outcome: "completed",
      cost_usd_micro: 40_000,
      author_agent: first.agent.id,
    });
    const claimed = await first.store.task.claim(ghost.other.id, first.agent.id, HOUR);
    if (!claimed.ok) throw new Error("claim failed");
    const by = { agentId: first.agent.id };
    let readme = await first.store.task.transition(
      ghost.other.id,
      claimed.task.version,
      "in_progress",
      "started work",
      by,
    );
    readme = await first.store.task.transition(
      readme.id,
      readme.version,
      "in_review",
      "did it",
      by,
    );
    readme = await first.store.task.releaseClaim(readme.id, first.agent.id, "reviewed");
    await first.store.task.transition(readme.id, readme.version, "done", "critic accepted", by);
    await first.store.session.recordSpend(ghost.session.id, 40_000, 3);
    // The first process dies here.
    opened.splice(0);

    const rt = await compose(home, clock, true);
    const { app, token } = createDaemonApp(rt);
    const get = async <T>(path: string) =>
      (await (
        await app.request(path, { headers: { authorization: `Bearer ${token}` } })
      ).json()) as T;
    // The session page's last line: what it did and what it spent.
    const lines = (
      await get<{ type: string; text: string; audience?: string }[]>(
        `/sessions/${ghost.session.id}/events`,
      )
    ).filter((e) => e.audience !== "detail");
    expect(lines.at(-1)?.text).toMatch(/^Interrupted: Forerunner closed: 1 done\. \$0\.0\d\.$/);
    expect(lines.at(-1)?.text).not.toContain("$0.00");
    // The Overview's last session is that session, not "No session yet".
    const summary = await get<{ lastSession: { id: string; stopReason: string } | null }>(
      `/projects/${ghost.project.id}/summary`,
    );
    expect(summary.lastSession?.id).toBe(ghost.session.id);
    expect(summary.lastSession?.stopReason).toBe("interrupted");
  }, 120_000);

  // The fix-up of R-recovery (its review): the end line took the cost ledger's sum, but the
  // session row kept the live counter, which the critic's review never adds to. After the
  // restart one session page read "Spent of this session's budget $0.00 of $5.00" above
  // "Interrupted: Forerunner closed: 1 done. $0.01.", and the session lists the stale amount.
  it("after the crash the session's spend is the ledger's: one amount on its page, in its list and on its end line", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-recovery-spend-"));
    const clock = new SimulatedClock("2026-11-01T12:00:00Z");
    const first = await compose(home, clock, false);
    const ghost = await leaveAGhost(first);
    const human = (await first.store.human.list({}, { limit: 1 }))[0];
    // The coder's run and the critic's review of it are both booked; the session row's live
    // counter holds only the coder's run (the review is booked to the ledger alone).
    const book = (specialist: string, usdMicro: number) =>
      first.store.costLedger.record({
        human_id: human?.id ?? "",
        agent_id: first.agent.id,
        project_id: ghost.project.id,
        session_id: ghost.session.id,
        task_id: ghost.other.id,
        run_id: null,
        billing_source_id: null,
        kind: "api",
        usd_micro: usdMicro,
        model: "fake",
        specialist,
        tokens_in: 100,
        tokens_out: 50,
        cache_read_tokens: 0,
        cache_write_tokens: 0,
        occurred_at: clock.nowIso(),
      });
    await book("coder", 40_000);
    await book("critic", 30_000);
    await first.store.session.recordSpend(ghost.session.id, 40_000, 3);
    // The first process dies here.
    opened.splice(0);

    const rt = await compose(home, clock, true);
    const { app, token } = createDaemonApp(rt);
    const get = async <T>(path: string) =>
      (await (
        await app.request(path, { headers: { authorization: `Bearer ${token}` } })
      ).json()) as T;
    // The session page: "Spent of this session's budget" and the last line say one amount.
    const page = await get<{ spent: { usdMicro: number } }>(`/sessions/${ghost.session.id}`);
    expect(page.spent.usdMicro).toBe(70_000);
    const lines = (
      await get<{ type: string; text: string; audience?: string }[]>(
        `/sessions/${ghost.session.id}/events`,
      )
    ).filter((e) => e.audience !== "detail");
    expect(lines.at(-1)?.text).toMatch(/^Interrupted: Forerunner closed: nothing done\. \$/);
    expect(lines.at(-1)?.text?.endsWith(` ${formatUsd(page.spent.usdMicro)}.`)).toBe(true);
    // The project's session list reads the same amount.
    const listed = await get<{ id: string; spent: { usdMicro: number } }[]>(
      `/sessions?projectId=${ghost.project.id}`,
    );
    expect(listed.find((s) => s.id === ghost.session.id)?.spent.usdMicro).toBe(70_000);
    opened.splice(0);

    // Persisted: the start after that reads the same amount from the row.
    const again = await compose(home, clock, true);
    expect((await again.store.session.mustGet(ghost.session.id)).spent_usd_micro).toBe(70_000);
  }, 120_000);

  // The same review: with no ledger rows the project's last session and the session page both take
  // the row's own count, so the chat's "Spent:" for the last session says the page's amount.
  it("with no ledger rows, the last session's amount is the session row's own count, as on the session page", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-recovery-no-ledger-"));
    const clock = new SimulatedClock("2026-11-01T12:00:00Z");
    const first = await compose(home, clock, false);
    const ghost = await leaveAGhost(first);
    await first.store.session.recordSpend(ghost.session.id, 40_000, 3);
    // The first process dies here.
    opened.splice(0);

    const rt = await compose(home, clock, true);
    const { app, token } = createDaemonApp(rt);
    const page = (await (
      await app.request(`/sessions/${ghost.session.id}`, {
        headers: { authorization: `Bearer ${token}` },
      })
    ).json()) as { spent: { usdMicro: number } };
    expect(page.spent).toEqual({ usdMicro: 40_000 });
    const project = await rt.store.project.mustGet(ghost.project.id);
    const last = (
      project.summary_cache as { last_session?: { outcome?: { spentUsdMicro?: number } } }
    ).last_session;
    expect(last?.outcome?.spentUsdMicro).toBe(page.spent.usdMicro);
  }, 120_000);

  // w8j-carried-rest, wave 8 (W8j-quit-interrupted, never cut): Quit (`POST /shutdown`) stops a
  // session, and that session writes its end before the process ends; a hard end (the process
  // killed, a crash: the first case of this file) is what the restart says was interrupted.
  // Before, `/shutdown` asked the process to end 100 ms after what it waited for was done,
  // while the stopped session still wrote its end: the row stayed running and the restart said
  // "Interrupted: Forerunner closed while this session ran." of a Quit.
  describe("w8j-carried-rest, wave 8: Quit writes the end of the session it stops before the process ends; a hard end stays 'Interrupted' (W8j-quit-interrupted)", () => {
    it("clean Quit: the process is asked to end only once the stopped session wrote its end; the restart reads it as stopped by Quit, with no 'interrupted' Update", async () => {
      const home = mkdtempSync(join(tmpdir(), "fr-quit-clean-"));
      const clock = new SimulatedClock("2026-11-01T12:00:00Z");
      const first = await compose(home, clock, false);
      const ghost = await leaveAGhost(first);
      // The session's run, as the runner holds it: stopped by Quit, it writes its end 0.6 s
      // later (a store with more in it, the end's reads and writes).
      const controller = new AbortController();
      first.kill.register({
        agentId: first.agent.id,
        sessionId: ghost.session.id,
        label: "the session's run",
        controller,
      });
      controller.signal.addEventListener("abort", () => {
        setTimeout(() => {
          void (async () => {
            const row = await first.store.session.mustGet(ghost.session.id);
            await first.store.session.setStatus(row.id, row.version, "killed", {
              summary: "Stopped: Forerunner was closed.",
              handoff: { stop_reason: "quit" },
            });
          })();
        }, 600);
      });
      const asked: { status?: string } = {};
      const { app, token } = createDaemonApp(first, {
        onShutdown: () => {
          void first.store.session.get(ghost.session.id).then((r) => {
            asked.status ??= r?.status ?? "gone";
          });
        },
      });
      const res = await app.request("/shutdown", {
        method: "POST",
        body: "{}",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      });
      expect(res.status).toBe(202);
      expect(controller.signal.aborted).toBe(true);
      await vi.waitFor(() => expect(asked.status).toBeDefined(), { timeout: 15_000, interval: 25 });
      // The session's end was written before the process was asked to end.
      expect(asked.status).toBe("killed");
      opened.splice(0);
      await first.close();

      const rt = await compose(home, clock, true);
      const session = await rt.store.session.mustGet(ghost.session.id);
      expect(session.summary).toBe("Stopped: Forerunner was closed.");
      const updates = await rt.store.message.inbox({ humanId: rt.human.id });
      expect(
        updates.map((m) => m.body).filter((b) => b.startsWith(INTERRUPTED_UPDATE_LEAD)),
      ).toEqual([]);
    }, 60_000);

    it("a session Quit stopped that does not end in time is ended as stopped by Quit before the process ends: its row, its result and its task say so, and the restart leaves it as it is", async () => {
      const home = mkdtempSync(join(tmpdir(), "fr-quit-stuck-"));
      const clock = new SimulatedClock("2026-11-01T12:00:00Z");
      const first = await compose(home, clock, false);
      const ghost = await leaveAGhost(first);
      // A run that never writes its end (stuck in a call that does not hear the stop).
      first.kill.register({
        agentId: first.agent.id,
        sessionId: ghost.session.id,
        label: "a stuck run",
        controller: new AbortController(),
      });
      const deps = quitEndDeps(first);
      const stops = await sessionsQuitStops(deps);
      expect(stops.map((s) => s.row.id)).toEqual([ghost.session.id]);
      await first.kill.stop("all", QUIT_REASON, { by: "quit" });
      expect(await endQuitStoppedSessions(deps, stops, { atMostMs: 300 })).toEqual([
        ghost.session.id,
      ]);
      const ended = await first.store.session.mustGet(ghost.session.id);
      expect(ended.status).toBe("stopped");
      // Quit's stop gave the task back already (its claim released with Quit's words), as the
      // runner's own end of a Quit says it: the result line is the runner's for a Quit.
      expect(ended.summary).toBe("Stopped: Forerunner was closed.");
      const stopReason = (ended.handoff as { stop_reason?: string }).stop_reason;
      expect(stopReason).toBe("quit");
      expect(sessionStatusText(ended.status, stopReason)).toBe("Stopped: Forerunner was closed");
      const task = await first.store.task.mustGet(ghost.task.id);
      expect(task.status).toBe("ready");
      expect(task.reason).toBe("Forerunner was closed");
      opened.splice(0);
      await first.close();

      // The restart finds nothing left running: no "Interrupted", no Update.
      const rt = await compose(home, clock, true);
      expect((await rt.store.session.mustGet(ghost.session.id)).summary).toBe(ended.summary);
      const updates = await rt.store.message.inbox({ humanId: rt.human.id });
      expect(
        updates.map((m) => m.body).filter((b) => b.startsWith(INTERRUPTED_UPDATE_LEAD)),
      ).toEqual([]);
    }, 60_000);
  });
});
