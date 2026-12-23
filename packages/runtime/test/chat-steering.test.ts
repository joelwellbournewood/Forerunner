import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { createDaemonApp } from "../src/daemon/server.ts";
import { removeHomes, ScriptedProvider } from "./helpers.ts";

/**
 * w8f-chat-tail (W8e-left-53, L4i-left-56): every home a describe makes is removed after it
 * (before, the two mkdtemp homes stayed behind on the disk).
 */
const homes: string[] = [];
afterAll(() => removeHomes(homes));

/**
 * Steering by chat on the composed daemon (design §3.9; the 2026-11-01 walk, acceptance c, d
 * and e of the synthesis area "chat"): "start working now" went to the model, "make the FAQ
 * task depend on the README task" and "skip the LICENSE task" had no command, a chat "stop"
 * froze the agent ("Sessions are stopped") so a later "start a session" answered "Started a
 * session ... Undo." while nothing started, and "resume" had neither a command nor a tool.
 * Every line here goes through `POST /chat` as the Chat tab sends it; no model is called.
 */
const REGISTRY = join(process.cwd(), "evals", "registry");

/**
 * ADR 0129, found with the real model: "raise my monthly limit to $160" was read back with "Confirm
 * in the app on a paired device", and the "yes" typed in the app itself was refused as "not enough",
 * while the Yes button under the same question worked. Typed at this PC it is the same person.
 */
describe("a high-risk change confirmed in the app's own chat", () => {
  let rt: RuntimeApp;
  let say: (
    text: string,
    source?: string,
    card?: string,
  ) => Promise<{ reply: string; pendingConfirmation: { id: string; readback: string } | null }>;
  const cap = async () => (await rt.store.human.mustGet(rt.human.id)).monthly_cap_usd_micro;

  beforeAll(async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-chat-yes-"));
    homes.push(home);
    const clock = new SimulatedClock("2026-12-22T09:00:00Z");
    rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      stateUrl: "sqlite::memory:",
      vault: new MemoryVault(),
      provider: new ScriptedProvider([], clock),
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.1.0-test",
      startServices: false,
      remote: { enabled: true, deviceName: "J's PC" },
    });
    const { app, token } = createDaemonApp(rt);
    say = async (text, source = "text", card) => {
      const res = await app.request("/chat", {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ humanId: rt.human.id, agentId: rt.agent.id, text, source, card }),
      });
      expect(res.status).toBe(200);
      return (await res.json()) as never;
    };
  }, 120_000);
  afterAll(async () => {
    await rt?.close();
  });

  it("a typed yes raises the monthly limit; the question sends the person nowhere else", async () => {
    const asked = await say("raise the monthly cap to 160");
    expect(asked.pendingConfirmation?.readback).toBe("Raise the monthly cap to $160.00?");
    expect(await cap()).toBe(150_000_000);
    const yes = await say("yes");
    expect(yes.reply).toBe("Raised the monthly cap from $150.00 to $160.00. Undo.");
    expect(await cap()).toBe(160_000_000);
  });

  it("a yes after something else was said asks the waiting question again, and changes nothing", async () => {
    const asked = await say("raise the monthly cap to 165");
    expect(asked.pendingConfirmation?.readback).toBe("Raise the monthly cap to $165.00?");
    // Another line and its answer: the question no longer stands right above the yes.
    await say("what waits for me?");
    const again = await say("yes");
    expect(again.reply).toBe("To be sure you mean this: Raise the monthly cap to $165.00?");
    expect(again.pendingConfirmation?.id).toBe(asked.pendingConfirmation?.id);
    expect(await cap()).toBe(160_000_000);
    expect((await say("yes")).reply).toBe("Raised the monthly cap from $160.00 to $165.00. Undo.");
    expect(await cap()).toBe(165_000_000);
  });

  it("the Yes button answers the change it stands under, whatever was said since, or none", async () => {
    const asked = await say("raise the monthly cap to 166");
    await say("what waits for me?");
    const old = asked.pendingConfirmation?.id as string;
    expect((await say("yes", "text", old)).reply).toBe(
      "Raised the monthly cap from $165.00 to $166.00. Undo.",
    );
    // Pressed again, on a window that had not caught up, while another change waits: neither runs.
    const next = await say("raise the monthly cap to 167");
    expect(next.pendingConfirmation?.readback).toBe("Raise the monthly cap to $167.00?");
    for (const word of ["yes", "no"])
      expect((await say(word, "text", old)).reply).toBe(
        "That question no longer waits for an answer, so nothing changed. This one does: Raise the monthly cap to $167.00?",
      );
    expect(await cap()).toBe(166_000_000);
    const id = next.pendingConfirmation?.id as string;
    expect((await say("yes", "text", id)).reply).toBe(
      "Raised the monthly cap from $166.00 to $167.00. Undo.",
    );
  });

  it("a spoken yes still does not: the question says where to confirm", async () => {
    const asked = await say("raise the monthly cap to 170", "voice");
    expect(asked.pendingConfirmation?.readback).toBe(
      "Raise the monthly cap to $170.00? Confirm in the app on a paired device.",
    );
    expect((await say("yes", "voice")).reply).toContain("confirm in the app on a paired device");
    expect(await cap()).toBe(167_000_000);
  });
});

describe("steering by chat (design §3.9)", () => {
  let rt: RuntimeApp;
  let app: ReturnType<typeof createDaemonApp>["app"];
  let token: string;
  let projectId = "";
  const clock = new SimulatedClock("2026-11-01T09:00:00Z");
  const req = (path: string, init: RequestInit = {}) =>
    app.request(path, {
      ...init,
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        ...(init.headers ?? {}),
      },
    });
  const say = async (text: string) => {
    const res = await req("/chat", {
      method: "POST",
      body: JSON.stringify({
        humanId: rt.human.id,
        agentId: rt.agent.id,
        projectId,
        projectTab: true,
        text,
        source: "text",
      }),
    });
    expect(res.status).toBe(200);
    return (await res.json()) as {
      reply: string;
      actions: { kind: string }[];
      pendingConfirmation: { readback: string } | null;
    };
  };
  const task = (title: string, over: Record<string, unknown> = {}) =>
    rt.store.task.insert({
      project_id: projectId,
      title,
      outcome: `${title}.`,
      acceptance_criteria: [],
      risk_tier: 0,
      status: "ready",
      priority: 5,
      depends_on: [],
      budget_usd_micro: 0,
      reason: "",
      ...over,
    });
  const titleOf = async (id: string) => (await rt.store.task.mustGet(id)).title;

  beforeAll(async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-chat-steering-"));
    homes.push(home);
    rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      stateUrl: "sqlite::memory:",
      vault: new MemoryVault(),
      // A model is configured, and never called: every line below is a command.
      provider: new ScriptedProvider([], clock),
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.1.0-test",
      startServices: false,
    });
    ({ app, token } = createDaemonApp(rt));
    projectId = (await rt.store.project.insert({ name: "Quote page", goal: "A quote a day" })).id;
  }, 120_000);
  afterAll(async () => {
    await rt?.close();
  });

  it("'make the FAQ task depend on the README task' makes the FAQ wait for the README at once, with Undo", async () => {
    const readme = await task("Write the README");
    const faq = await task("Write the FAQ");
    const made = await say("make the FAQ task depend on the README task");
    expect(made.pendingConfirmation).toBeNull();
    // l4-chat-depth (L4-chat-207): the sentence says when the task runs.
    expect(made.reply).toBe(
      '"Write the FAQ" now waits for "Write the README". It runs after it is done, at your next Start.',
    );
    expect((await rt.store.task.mustGet(faq.id)).depends_on).toEqual([readme.id]);
    // "make X wait for Y" adds to what X waits for; it never drops a dependency.
    const style = await task("Style the page");
    await say("make the FAQ wait for the style task");
    const deps = (await rt.store.task.mustGet(faq.id)).depends_on;
    expect(await Promise.all(deps.map(titleOf))).toEqual(["Write the README", "Style the page"]);
    void style;
    await say("undo");
    expect((await rt.store.task.mustGet(faq.id)).depends_on).toEqual([readme.id]);
  });

  it("'skip the LICENSE task for now' pauses it; 'resume the LICENSE task' brings it back", async () => {
    const license = await task("Add a LICENSE file");
    const asked = await say("skip the LICENSE task for now");
    expect(asked.pendingConfirmation).toBeNull();
    expect(asked.reply).toBe(
      'Paused "Add a LICENSE file": no session runs it until you press Resume.',
    );
    const paused = await rt.store.task.mustGet(license.id);
    expect(paused.status).toBe("needs_human");
    expect(paused.reason).toBe("Paused by you");
    const back = await say("resume the license task");
    expect(back.pendingConfirmation).toBeNull();
    expect((await rt.store.task.mustGet(license.id)).status).toBe("ready");
  });

  it("pausing a RUNNING task by chat stops its run at once (the stopTask port, U-039)", async () => {
    const running = await task("Build the quote list", { status: "in_progress" });
    const controller = new AbortController();
    const unregister = rt.kill.register({
      agentId: rt.agent.id,
      sessionId: "s-run",
      taskId: running.id,
      controller,
      label: "run",
    });
    await say("pause the quote list task");
    expect(controller.signal.aborted).toBe(true);
    expect((await rt.store.task.mustGet(running.id)).status).toBe("needs_human");
    unregister();
  });

  it("'stop' stops the running session without freezing; 'start a session' then starts one", async () => {
    const row = await rt.store.session.insert({
      agent_id: rt.agent.id,
      project_id: projectId,
      trigger: "manual",
      runner: "pc",
    });
    const live = await rt.store.session.start(row.id, row.version);
    const controller = new AbortController();
    const unregister = rt.kill.register({
      agentId: rt.agent.id,
      sessionId: live.id,
      controller,
      label: "run",
    });
    const stop = await say("stop");
    expect(stop.actions.map((a) => a.kind)).toEqual(["session.stop"]);
    expect(stop.reply).toBe(
      "Stopped the session on Quote page. What it wrote stays; the task it was on is ready again.",
    );
    expect(controller.signal.aborted).toBe(true);
    // Stop now, not Stop all: sessions may start (before, the agent was frozen).
    expect(rt.kill.isFrozen({ agentId: rt.agent.id })).toBe(false);
    unregister();
    const current = await rt.store.session.mustGet(live.id);
    await rt.store.session.setStatus(current.id, current.version, "stopped");
  });

  it("'stop everything' is Stop all; 'start a session' says why nothing starts; 'resume' allows sessions again", async () => {
    await task("Write index.html");
    const all = await say("stop everything");
    expect(all.reply).toBe(
      'Stopped every running session. No session starts until you say "resume" or press Allow sessions again.',
    );
    expect(rt.kill.isFrozen({ agentId: rt.agent.id })).toBe(true);
    // Before: "Started a session ... Undo." while nothing started. Now the reason, in words.
    const start = await say("start a session with 1 dollars");
    expect(start.reply).toBe(
      'Sessions are stopped (Stop all), so nothing can start. Say "resume" to allow sessions again.',
    );
    expect(start.actions).toEqual([]);
    // A start that needs a yes (the default budget) says the reason at once too: no Yes/No card
    // for a start that cannot happen (review of fix/chat: the card came first, the reason only
    // after Yes, because the check ran in session.start's run and not its plan).
    const asked = await say("start a session");
    expect(asked.pendingConfirmation).toBeNull();
    expect(asked.reply).toBe(
      'Sessions are stopped (Stop all), so nothing can start. Say "resume" to allow sessions again.',
    );
    expect(asked.actions).toEqual([]);
    const resume = await say("resume");
    expect(resume.actions.map((a) => a.kind)).toEqual(["session.resume"]);
    expect(resume.reply).toBe(
      'Sessions can start again. Say "start a session" to continue where it stopped.',
    );
    expect(rt.kill.isFrozen({ agentId: rt.agent.id })).toBe(false);
    // The same line asks for its yes once a session can start.
    const card = await say("start a session");
    expect(card.pendingConfirmation?.readback).toMatch(/^Start a session on Quote page \(up to /);
    expect((await say("no")).reply).toBe("All right, nothing was changed.");
  });

  it("typed 'summary' and 'summarise the last session' answer in text: no voice error, one spend figure", async () => {
    const p = await rt.store.project.mustGet(projectId);
    await rt.store.project.update(projectId, p.version, {
      summary_cache: {
        last_session: {
          id: "s-last",
          ended_at: "2026-11-01T08:00:00.000Z",
          summary: 'Did 2 tasks: "Write the README" and "Write index.html". $0.06.',
        },
        next_steps: ["Write the FAQ"],
      },
    });
    for (const line of ["summary", "summarise the last session"]) {
      const r = await say(line);
      expect(
        r.actions.map((a) => a.kind),
        line,
      ).toEqual(["summary.speak"]);
      expect(r.reply, line).toMatch(/^Quote page: \d+ of \d+ tasks done\.\n/);
      expect(r.reply, line).toContain(
        'Last session: Did 2 tasks: "Write the README" and "Write index.html". $0.06.',
      );
      expect(r.reply, line).toContain('Next: "Write the FAQ".');
      // Before: a voice-install error with Python module and secret names, and a second total.
      expect(r.reply, line).not.toMatch(/voice|python|secret|provider|dollars/i);
      expect(r.reply.match(/\$/g) ?? [], line).toHaveLength(1);
    }
  });

  it("'start working now' is a start, not a question for the model; it says what it did", async () => {
    const r = await say("start working now");
    // The default session budget is above the costly threshold: read back as one question.
    expect(r.pendingConfirmation?.readback).toMatch(
      /^Start a session on Quote page \(up to \$[\d.]+\)\?$/,
    );
    const yes = await say("yes");
    expect(yes.reply).toMatch(
      /^(?:Started a session on Quote page|A session of Quote page starts after the one running now) \(up to \$[\d.]+\)\.$/,
    );
    expect(yes.reply).not.toContain("Undo.");
  });
});

// l4-chat-depth (run L4, live check 4's L4-session-3): a dependency change says when the task
// runs, and removing the last one it waits for prepares it (ADR 0118 point 3).
describe("l4-chat-depth, run L4: a dependency change says when the task runs (L4-chat-207)", () => {
  let rt: RuntimeApp;
  let app: ReturnType<typeof createDaemonApp>["app"];
  let token: string;
  let projectId = "";
  const clock = new SimulatedClock("2026-11-17T09:00:00Z");
  const say = async (text: string) => {
    const res = await app.request("/chat", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({
        humanId: rt.human.id,
        agentId: rt.agent.id,
        projectId,
        projectTab: true,
        text,
        source: "text",
      }),
    });
    expect(res.status).toBe(200);
    return (await res.json()) as {
      reply: string;
      pendingConfirmation: { readback: string } | null;
    };
  };
  const task = (title: string, over: Record<string, unknown> = {}) =>
    rt.store.task.insert({
      project_id: projectId,
      title,
      outcome: `${title}.`,
      acceptance_criteria: [],
      risk_tier: 0,
      status: "ready",
      priority: 5,
      depends_on: [],
      budget_usd_micro: 0,
      reason: "",
      ...over,
    });

  beforeAll(async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-chat-steering-l4-"));
    homes.push(home);
    rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      stateUrl: "sqlite::memory:",
      vault: new MemoryVault(),
      provider: new ScriptedProvider([], clock),
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.1.0-test",
      startServices: false,
    });
    ({ app, token } = createDaemonApp(rt));
    projectId = (await rt.store.project.insert({ name: "Garden club", goal: "A page" })).id;
  }, 120_000);
  afterAll(async () => {
    await rt?.close();
  });

  it("'make the FAQ task depend on the README task': it says it runs after the README is done, at the next Start; 'let the FAQ run on its own': it runs at the next Start", async () => {
    const readme = await task("Write the README");
    const faq = await task("Write the FAQ");
    const waits = await say("make the FAQ task depend on the README task");
    expect(waits.reply).toBe(
      '"Write the FAQ" now waits for "Write the README". It runs after it is done, at your next Start.',
    );
    expect((await rt.store.task.mustGet(faq.id)).depends_on).toEqual([readme.id]);
    const own = await say("let the FAQ run on its own");
    expect(own.reply).toBe(
      '"Write the FAQ" waits for no other task now. It runs at your next Start.',
    );
    expect((await rt.store.task.mustGet(faq.id)).depends_on).toEqual([]);
    for (const line of [waits.reply, own.reply])
      for (const sentence of line.split(/(?<=\.) /)) expect(sentence.length).toBeLessThan(100);
  });

  it("a dependency that is done is not named: only the undone one is", async () => {
    const done = await task("Pick the colours", { status: "done" });
    const page = await task("Draw the page");
    const guide = await task("Write the style guide", { depends_on: [done.id] });
    const yes = await say("make the style guide task depend on the page task");
    expect(yes.reply).toBe(
      '"Write the style guide" now waits for "Pick the colours" and "Draw the page". It runs after "Draw the page" is done, at your next Start.',
    );
    void page;
    void guide;
  });
});
