// Shared helpers of the real-daemon files (`real-daemon-*.test.ts`): each was a top-level
// declaration of `real-daemon.test.ts` before it was split into files vitest runs in
// parallel, and is exported here unchanged. A helper keeps no state between files.
import { mkdtempSync } from "node:fs";
import { createServer, request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { appDirs, join, SimulatedClock, SystemClock } from "@forerunner/platform";
import {
  type ComposeOptions,
  composeRuntime,
  type RuntimeApp,
} from "@forerunner/runtime/daemon/compose";
import { createProjectRecord } from "@forerunner/runtime/daemon/create-project";
import { createDaemonApp } from "@forerunner/runtime/daemon/server";
import type { ModelProvider, ModelRequest } from "@forerunner/runtime/provider/types";
import { MemoryVault } from "@forerunner/vault";
import { expect } from "vitest";
import {
  AcceptingCriticProvider,
  removeHomes,
  ScriptedProvider,
  type ScriptReply,
  settleSessions,
} from "../../../packages/runtime/test/helpers.ts";
import { ModelCallLog } from "../../../testenv/src/bench/call-log.ts";
import {
  type BenchOptions,
  benchOptionsFromEnv,
  createRolePlayer,
} from "../../../testenv/src/bench/role-player.ts";
import { detectRole } from "../../../testenv/src/bench/roles.ts";
import {
  ApiError,
  createClient,
  type DaemonClient,
  type FetchLike,
  isRouteMissing,
} from "../src/api/client.ts";
import { type EventSourceFactory, type EventSourceLike, SseParser } from "../src/api/sse.ts";

export const REGISTRY = fileURLToPath(new URL("../../../evals/registry", import.meta.url));

/**
 * The sandbox every composition here means (U-079): no container engine, whatever the machine
 * has, so a task at tier 0 or 1 runs in the process stand-in and CI's own Docker (no runner
 * image on Linux, Windows containers on Windows) never decides a result.
 */
export const NO_ENGINE = {
  engine: "none" as const,
  problem: "not_installed" as const,
  reason: "test: no engine",
  checkedAt: "2026-03-05T08:00:00.000Z",
};

/** One request a `recordingFront` received, with its Authorization header as it arrived. */
export interface FrontRequest {
  method: string;
  path: string;
  authorization: string | null;
}

export interface RecordingFront {
  /** `http://127.0.0.1:<port>`: the address the daemon is given for this server. */
  baseUrl: string;
  /** Every request, in order. */
  requests: FrontRequest[];
  close(): Promise<void>;
}

/**
 * U-108 (W8j-skfind-importtoken, W8j-skfind-httptokentest): a server on 127.0.0.1 in front of a
 * fake git host, standing for one GitHub server (a company's, or github.com), that keeps every
 * request's Authorization header as it arrived; the fake host's own log names only the tokens
 * it issued. Requests go on to `target` unchanged. A path under a key of `moves` is answered
 * with a 302 to the value with the rest of the path, as a server that moved a repository does.
 */
export async function recordingFront(
  target: string,
  moves: Record<string, string> = {},
): Promise<RecordingFront> {
  const requests: FrontRequest[] = [];
  const upstream = new URL(target);
  const server = createServer((req, res) => {
    const path = req.url ?? "/";
    const auth = req.headers.authorization;
    requests.push({ method: req.method ?? "GET", path, authorization: auth ?? null });
    const moved = Object.entries(moves).find(([from]) => path.startsWith(from));
    if (moved) {
      res.writeHead(302, { Location: `${moved[1]}${path.slice(moved[0].length)}` });
      res.end();
      return;
    }
    const out = httpRequest(
      {
        host: upstream.hostname,
        port: upstream.port,
        method: req.method,
        path,
        headers: { ...req.headers, host: upstream.host },
      },
      (answer) => {
        res.writeHead(answer.statusCode ?? 502, answer.headers);
        answer.pipe(res);
      },
    );
    out.on("error", () => {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
    req.pipe(out);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    requests,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

/** What a call came back with, when it is a mismatch between the screens and the daemon. */
export function mismatch(error: unknown): string | null {
  if (!(error instanceof ApiError)) return `threw ${String(error)}`;
  if (error.code === "ui.invalid_response") return error.message;
  if (isRouteMissing(error)) return `route missing: ${error.message}`;
  return null;
}

/**
 * l4-chat-answers (L4-chat-102): what a bare "yes" with nothing waiting gets, with its next step
 * (the daemon's YES_TO_WHAT_REPLY, word for word).
 */
export const YES_TO_WHAT_L4 =
  'Yes to what? Nothing is waiting for your yes. Say what you want done, for example "run it now" to start a session.';

/** A model call that waits an hour of simulated time that never passes: a task that runs. */
export const WAITING_CALL = { ttftMs: 3_600_000, text: "never sent" };

/**
 * The UI client's fetch over a daemon app in this process, with the request's signal carried as
 * a connection carries it: an abort after the answer came cancels the answer's body, as a
 * dropped connection does, so the daemon's stream ends, and the reader gets the abort as from a
 * browser's fetch; an abort before the answer came fails the fetch, as a browser's does.
 * `app.request` alone ignores an abort once it has answered: a stream a case aborted ran on in
 * the daemon (W8h-wf6-ssetest's CI run: an /events stream sent heartbeats for the rest of the
 * file, and a session's stream read the store after the case had closed it, "sqlite database is
 * closed"). A client whose case aborts a stream uses this.
 */
export function inProcessFetch(app: ReturnType<typeof createDaemonApp>["app"]): FetchLike {
  return async (input, init) => {
    const res = await app.request(input, init);
    const signal = init?.signal;
    if (!signal) return res;
    if (signal.aborted) {
      void res.body?.cancel(signal.reason).catch(() => undefined);
      throw signal.reason;
    }
    if (!res.body) return res;
    const reader = res.body.getReader();
    let ended = false;
    let out: ReadableStreamDefaultController<Uint8Array> | null = null;
    const drop = () => {
      if (ended) return;
      ended = true;
      out?.error(signal.reason);
      void reader.cancel(signal.reason).catch(() => undefined);
    };
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        out = c;
      },
      async pull(c) {
        const next = await reader.read().catch((error: unknown) => ({ error }));
        if (ended) return;
        if ("error" in next) {
          ended = true;
          c.error(next.error);
        } else if (next.done) {
          ended = true;
          c.close();
        } else c.enqueue(next.value);
        if (ended) signal.removeEventListener("abort", drop);
      },
      cancel(reason) {
        ended = true;
        signal.removeEventListener("abort", drop);
        return reader.cancel(reason);
      },
    });
    signal.addEventListener("abort", drop, { once: true });
    return new Response(body, {
      status: res.status,
      statusText: res.statusText,
      headers: res.headers,
    });
  };
}

/**
 * The UI client against a real daemon whose first specialist run waits until it is stopped.
 * By default model call 1 waits (each case's running task: W8h-flake-win, each case of "a task a
 * session is running" composes its own), call 2 answers (U-039's next task) and the later calls
 * wait; `script` replaces that.
 */
export async function composeWithWaitingRun(
  script: ConstructorParameters<typeof ScriptedProvider>[0] = [
    WAITING_CALL,
    { text: "Done." },
    WAITING_CALL,
    WAITING_CALL,
  ],
): Promise<WaitingRun> {
  const home = mkdtempSync(join(tmpdir(), "fr-ui-real-run-"));
  const clock = new SimulatedClock("2026-03-05T08:00:00Z");
  const provider = new ScriptedProvider(script, clock);
  const rt = await composeRuntime({
    env: { FORERUNNER_HOME: home },
    dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
    config: null,
    clock,
    stateUrl: "sqlite::memory:",
    vault: new MemoryVault(),
    // The critic reviews every task (ADR 0104), tier 0 too: it accepts here, so the script
    // (and `provider.calls`) sees only the specialists' calls it was written for.
    provider: new AcceptingCriticProvider(provider),
    registryDir: REGISTRY,
    identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
    appVersion: "0.0.0-ui-contract",
    // No Docker here, whatever the machine has (U-079): tasks at tier 0 and 1 run in the
    // process stand-in, as they do for a person without Docker.
    sandboxDetection: NO_ENGINE,
  });
  const { app, token } = createDaemonApp(rt);
  const client = createClient(
    {
      baseUrl: "http://daemon.test",
      token,
      source: "env",
      installId: null,
      platform: null,
      shellVersion: null,
    },
    inProcessFetch(app),
  );
  return { rt, client, provider, home };
}

/** A daemon of `composeWithWaitingRun`: its runtime, the UI's client, the script and its home. */
export interface WaitingRun {
  rt: RuntimeApp;
  client: DaemonClient;
  provider: ScriptedProvider;
  home: string;
}

/**
 * W8h-flake-win: ends what a case left on its daemon, so nothing it started reaches the next
 * case: every start that waits is dropped, every session still open gets Stop now, Stop all is
 * lifted, and the case waits until the agent is free (`settleSessions`, the scheduler's own
 * state). Before, a case whose wait ran out on a slow Windows runner left its session running,
 * so the next case's Start was queued behind it ('queued' instead of 'started').
 */
export async function endWhatRuns(rt: RuntimeApp, client: DaemonClient): Promise<void> {
  const agentId = rt.agent.id;
  for (const e of rt.scheduler.pendingStarts(agentId))
    rt.scheduler.cancelPending(agentId, "test cleanup", e.id);
  for (const s of await client.sessions({ agentId }))
    if (["planned", "running", "paused"].includes(s.status))
      await client.stopSession(s.id).catch(() => undefined);
  if ((await client.health()).killActive) await client.resume();
  await settleSessions(rt, async () => `${rt.scheduler.pendingStarts(agentId).length} waiting`);
}

/** W8h-flake-win: a case's own daemon ends: what runs stops, then it closes and its home goes. */
export async function closeWaitingRun(run: WaitingRun | undefined): Promise<void> {
  if (!run) return;
  await endWhatRuns(run.rt, run.client);
  await run.rt.close();
  removeHomes([run.home]);
}

/** Real-time poll for what the daemon does at once; `seen` says what it saw last. */
/**
 * d1109-onerepo-link (OR-13, ADR 0117): another project on a repository a project here already
 * uses, as one made before the rule (POST /projects refuses it now): the route's own creation
 * path (`createProjectRecord`: the row, the brief, the doc set) without the link's check. For the
 * cases that test what two such projects do, never how a project is made.
 */
export async function pairBeforeTheRule(
  rt: RuntimeApp,
  client: DaemonClient,
  body: Parameters<DaemonClient["createProject"]>[0],
): Promise<Awaited<ReturnType<DaemonClient["createProject"]>>> {
  const { repositoryUse: _theRule, ...deps } = rt;
  const made = await createProjectRecord(deps, body);
  return client.project(made.id);
}

/**
 * A project where the person presses Merge (ADR 0130: a new one merges after the review), for the
 * cases about what waits for them.
 */
export async function youPressMerge<T extends { id: string }>(
  rt: Pick<RuntimeApp, "store">,
  project: T,
): Promise<T> {
  const { settings } = await rt.store.project.mustGet(project.id);
  await rt.store.project.patch(project.id, { settings: { ...settings, merge_mode: "you" } });
  return project;
}

export async function eventually(
  cond: () => Promise<boolean>,
  what: string,
  seen: () => Promise<string> = async () => "",
  timeoutMs = 3000,
): Promise<void> {
  for (let i = 0; i < timeoutMs / 5; i++) {
    if (await cond()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error(`timed out waiting for ${what} (${await seen()})`);
}

/**
 * Desktop app run 47484019808 (windows-latest, on 38a13a69): "stop on a session nothing runs"
 * waited for its Start to end with `eventually`'s fixed 2000 polls (about 13 s on that runner).
 * That Start also runs the ready tasks earlier cases left, eight runs and about 150 git
 * processes: the case took up to 17.5 s on the Windows runner (104 Desktop app runs, median
 * 9.5 s), under 1 s on Linux. On that run the wait gave up at 13.4 s while the session still
 * worked, and the session ran on into the next case. A wait for the agent to be free is a wait
 * for a state, not for a speed: it goes on while the agent's work moves and fails only when
 * nothing moved for this long, the longest quiet spell a stuck session is allowed.
 */
export const AGENT_NO_PROGRESS_MS = 45_000;

/** With `endWhatRuns`' own 20 s, below the 120 s a case that waits here gives itself. */
export const AGENT_FREE_LIMIT_MS = 90_000;

/**
 * Waits in real time until the agent is free: no session of it runs and no start of it waits
 * (the scheduler's own state). Progress is what the person could see move: the agent's open
 * sessions (status, steps, spend, current task, status words, log length) and its waiting
 * starts. It fails when nothing moved for `AGENT_NO_PROGRESS_MS` or it waited past
 * `AGENT_FREE_LIMIT_MS`; then it first ends what runs (`endWhatRuns`), so nothing of it reaches
 * the next case, and says what it saw last.
 */
export async function untilAgentFree(rt: RuntimeApp, client: DaemonClient): Promise<void> {
  const agentId = rt.agent.id;
  const free = () =>
    !rt.scheduler.isActive(agentId) && rt.scheduler.pendingStarts(agentId).length === 0;
  const seen = async () => {
    const open = (await client.sessions({ agentId })).filter((s) =>
      ["planned", "running", "paused"].includes(s.status),
    );
    const sessions = await Promise.all(
      open.map(async (s) => ({
        id: s.id,
        status: s.status,
        steps: s.steps,
        spent: s.spent,
        task: s.currentTask?.title ?? null,
        statusText: s.statusText ?? null,
        events: (await client.sessionEvents(s.id)).length,
      })),
    );
    return JSON.stringify({
      active: rt.scheduler.isActive(agentId),
      waiting: rt.scheduler.pendingStarts(agentId).length,
      sessions,
    });
  };
  const started = Date.now();
  let last = "";
  let movedAt = started;
  for (;;) {
    if (free()) return;
    const at = await seen();
    const now = Date.now();
    if (at !== last) {
      last = at;
      movedAt = now;
    }
    const why =
      now - movedAt > AGENT_NO_PROGRESS_MS
        ? `nothing moved for ${Math.round((now - movedAt) / 1000)} s`
        : now - started > AGENT_FREE_LIMIT_MS
          ? `still working after ${Math.round((now - started) / 1000)} s`
          : null;
    if (why) {
      await endWhatRuns(rt, client);
      throw new Error(`timed out waiting for the agent to be free (${why}; ended what ran): ${at}`);
    }
    await new Promise((r) => setTimeout(r, 50));
  }
}

/**
 * w8h-start-tests (W8f-left-35): holds the first Messages API call until `release()`, so a case
 * can press Start through POST /sessions while that call (a planning call) is at the API and its
 * answer (a refused key) is not known yet. `reached` resolves when the call arrives.
 */
export interface FirstCallGate {
  reached: Promise<void>;
  release(): void;
  /** For `gatedFetch`: the first call waits here. */
  hold(): Promise<void>;
}

export function firstCallGate(): FirstCallGate {
  let arrived!: () => void;
  let letGo!: () => void;
  const reached = new Promise<void>((r) => {
    arrived = r;
  });
  const released = new Promise<void>((r) => {
    letGo = r;
  });
  let used = false;
  return {
    reached,
    release: () => letGo(),
    hold: () => {
      if (used) return Promise.resolve();
      used = true;
      arrived();
      return released;
    },
  };
}

/** `fetchImpl` whose first `/v1/messages` call waits for `gate` (none: as it is). */
export function gatedFetch(inner: typeof fetch, gate: FirstCallGate | null): typeof fetch {
  if (!gate) return inner;
  return (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    if (new Request(input, init).url.endsWith("/v1/messages")) await gate.hold();
    return inner(input, init);
  }) as typeof fetch;
}

/**
 * The system clock moved to another day: time passes as in the app (each run and each line of
 * a session's log has its own moment), from `start`.
 */
export class ShiftedClock extends SystemClock {
  private readonly offset: number;
  constructor(start: string) {
    super();
    this.offset = new Date(start).getTime() - Date.now();
  }
  override now(): number {
    return Date.now() + this.offset;
  }
  override nowIso(): string {
    return new Date(this.now()).toISOString();
  }
}

/**
 * The UI client against a real daemon whose model is the bench's role-playing stand-in, with
 * its failure injection (`FORERUNNER_BENCH_*`), on a clock that moves as in the app.
 */
export async function composeWithRolePlayer(
  env: Record<string, string>,
  over: Partial<ComposeOptions> = {},
  /** The daemon's own environment beside its home (`FORERUNNER_WEB_FETCH=off`, ...). */
  daemonEnv: Record<string, string> = {},
): Promise<{
  rt: RuntimeApp;
  client: DaemonClient;
  /** The stand-in's knobs, read at each call: a case can plant a failure for one step. */
  bench: BenchOptions;
  /** The intake calls the stand-in received, in order (what the planner was told). */
  intakeCalls: ModelRequest[];
  /** The chat turns' calls the stand-in received, in order (what the chat was told). */
  chatCalls: ModelRequest[];
  /** The critic's calls the stand-in received, in order (what each review was given). */
  criticCalls: ModelRequest[];
  /** The specialists' calls (merged-copy: what a run saw of its folder, tool results included). */
  specialistCalls: ModelRequest[];
  /** The daemon's app, for a case that opens its event stream (`daemonEventSource`). */
  app: ReturnType<typeof createDaemonApp>["app"];
  /**
   * The stand-in itself: a case can wrap its `stream` to hold one call until it is stopped
   * (helpers-core: Stop while a helper waits for its answer), with no wait on the clock.
   */
  provider: ModelProvider;
}> {
  const home = mkdtempSync(join(tmpdir(), "fr-ui-real-needs-me-"));
  const bench = benchOptionsFromEnv(
    { FORERUNNER_BENCH_DELAY_MS: "0", ...env },
    new ModelCallLog({ file: join(home, "model-calls.jsonl") }),
  );
  const provider = createRolePlayer(bench);
  const intakeCalls: ModelRequest[] = [];
  const chatCalls: ModelRequest[] = [];
  const criticCalls: ModelRequest[] = [];
  const specialistCalls: ModelRequest[] = [];
  const stream = provider.stream.bind(provider);
  provider.stream = (req) => {
    const role = detectRole(req).role;
    if (role === "intake") intakeCalls.push(req);
    if (role === "critic") criticCalls.push({ ...req, messages: structuredClone(req.messages) });
    if (role === "specialist")
      specialistCalls.push({ ...req, messages: structuredClone(req.messages) });
    // A copy: the loop appends the reply to the same messages after the call.
    if (role === "chat") chatCalls.push({ ...req, messages: structuredClone(req.messages) });
    return stream(req);
  };
  const rt = await composeRuntime({
    env: { FORERUNNER_HOME: home, ...daemonEnv },
    dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
    config: null,
    clock: new ShiftedClock("2026-03-05T08:00:00Z"),
    stateUrl: "sqlite::memory:",
    vault: new MemoryVault(),
    provider,
    registryDir: REGISTRY,
    identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
    appVersion: "0.0.0-ui-contract",
    sandboxDetection: NO_ENGINE,
    // The role-player is the bench's stand-in: composed as `fr daemon --provider bench` is, with
    // the page reader's loopback seam, so a research task reads the test's pages on 127.0.0.1
    // ('sites': no list opens this computer any more).
    webReadLoopback: true,
    ...over,
  });
  const { app, token } = createDaemonApp(rt);
  const client = createClient(
    {
      baseUrl: "http://daemon.test",
      token,
      source: "env",
      installId: null,
      platform: null,
      shellVersion: null,
    },
    inProcessFetch(app),
  );
  return {
    rt,
    client,
    bench,
    intakeCalls,
    chatCalls,
    criticCalls,
    specialistCalls,
    app,
    provider,
  };
}

/** A PNG of one pixel: what a try's screenshot file holds here. */
export const ONE_PIXEL_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

/**
 * A chat model that knows only what the app tells it (W15-29): for "only read <site> for
 * research" and "… any public website again" it calls settings_set when, and only when,
 * settings_set's definition documents web_access's value (`"mode": "any" | "only"` and the only
 * list); otherwise it records the line as a lesson, as the live model did on 2026-11-09. After a
 * tool result it says the tool's words back.
 */
export class DefinitionReader {
  readonly name = "fake";
  readonly calls: ModelRequest[] = [];
  constructor(private readonly clock: SystemClock) {}
  async listModels() {
    return [{ provider: "fake", id: "fake-haiku", tier: "haiku" as const }];
  }
  countTokens(text: string): number {
    return Math.ceil(text.length / 4);
  }
  private replyTo(req: ModelRequest): ScriptReply {
    const last = req.messages.at(-1);
    const blocks = Array.isArray(last?.content) ? last.content : [];
    const result = blocks.find((b) => (b as { type?: string }).type === "tool_result") as
      | { content?: unknown }
      | undefined;
    if (result) {
      const said =
        typeof result.content === "string" ? result.content : JSON.stringify(result.content ?? "");
      return { text: said.replace(/^Needs confirmation\..*$/s, "").slice(0, 300) };
    }
    const text =
      typeof last?.content === "string"
        ? last.content
        : blocks.map((b) => (b as { text?: string }).text ?? "").join("");
    const line = (text.split("\n\n")[0] ?? "").trim();
    const def = (req.tools ?? []).find((t) => t.name === "settings_set");
    const documented = (def?.description ?? "")
      .split("\n")
      .find((l) => l.startsWith("- web_access") && l.includes('"mode": "any" | "only"'));
    const only = /only read (\S+) for research/i.exec(line)?.[1];
    if (documented && only)
      return {
        tools: [
          {
            name: "settings_set",
            input: { key: "web_access", value: { mode: "only", only: [only] } },
          },
        ],
      };
    if (documented && /any public website/i.test(line))
      return {
        tools: [{ name: "settings_set", input: { key: "web_access", value: { mode: "any" } } }],
      };
    return { tools: [{ name: "memory_record", input: { text: line } }] };
  }
  stream(req: ModelRequest) {
    this.calls.push({ ...req, messages: structuredClone(req.messages) });
    return new ScriptedProvider([this.replyTo(req)], this.clock).stream(req);
  }
  complete(req: ModelRequest) {
    return new ScriptedProvider([this.replyTo(req)], this.clock).complete(req);
  }
}

/**
 * w8f-words-fake fixup (W8h-od3-stale): Ada's other computer runs a session on "Fix the menu"
 * (its model call held) on one store; this one watches. Shared with w8i-tests-carried's case
 * through the UI's own subscription (W8h-wf6-ssetest).
 */
export const GONE_T0 = "2026-11-30T08:00:00Z";

export async function goneDesktopsWorld(homes: string[], open: RuntimeApp[]) {
  const T0 = GONE_T0;
  const clientOf = (rt: RuntimeApp) => {
    const { app, token } = createDaemonApp(rt);
    return createClient(
      {
        baseUrl: "http://daemon.test",
        token,
        source: "env",
        installId: null,
        platform: null,
        shellVersion: null,
      },
      inProcessFetch(app),
    );
  };
  const dataDir = mkdtempSync(join(tmpdir(), "fr-ui-wfx-data-"));
  const homeA = mkdtempSync(join(tmpdir(), "fr-ui-wfx-desk-"));
  const homeB = mkdtempSync(join(tmpdir(), "fr-ui-wfx-other-"));
  homes.push(dataDir, homeA, homeB);
  const stateUrl = `sqlite:${join(dataDir, "state.sqlite")}`;
  const compose = (
    home: string,
    clock: SimulatedClock,
    extra: Partial<ComposeOptions>,
    script: ConstructorParameters<typeof ScriptedProvider>[0] = [{ text: "ok" }],
  ) =>
    composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      stateUrl,
      vault: new MemoryVault(),
      provider: new AcceptingCriticProvider(new ScriptedProvider(script, clock)),
      registryDir: REGISTRY,
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
      startServices: false,
      statusDaemon: false,
      ...extra,
    }).then((rt) => {
      open.push(rt);
      return rt;
    });
  const first = await compose(homeA, new SimulatedClock(T0), {
    identity: { humanName: "Ada", agentName: "Alice", timezone: "UTC" },
  });
  const ada = first.human.id;
  const agentId = first.agent.id;
  const project = await first.store.project.insert({
    name: "Club site",
    goal: "Menus that work",
    autonomy_level: 2,
  });
  await first.store.task.insert({
    project_id: project.id,
    title: "Fix the menu",
    outcome: "The menu opens on phones",
    acceptance_criteria: ["opens"],
    risk_tier: 0,
    status: "ready",
    priority: 5,
    est_cost_usd_micro: 100_000,
    reason: "seed",
  });
  const device = (name: string) =>
    first.store.device.register({
      owner_human_id: ada,
      name,
      platform: "linux",
      public_key: `${name}-public-key`,
      kind: "desktop",
    });
  const deskA = await device("ada-laptop");
  const deskB = await device("ada-desk");
  await first.close();
  const other = await compose(
    homeB,
    new SimulatedClock(T0),
    { identity: { humanId: ada, agentId }, claimDeviceId: deskB.id },
    [WAITING_CALL],
  );
  const started = await clientOf(other).startSession({
    agentId,
    projectId: project.id,
    trigger: "manual",
  });
  const sessionId = started.session?.id ?? "";
  await eventually(
    async () =>
      (await other.store.event.ofTypes(sessionId, ["task.started"], { limit: 1 })).length > 0,
    "the other computer's task to start",
    async () => JSON.stringify(started),
    15_000,
  );
  await other.store.device.seen(deskB.id, T0);
  const deskClock = new SimulatedClock(T0);
  const desk = await compose(homeA, deskClock, { claimDeviceId: deskA.id });
  const deskDaemon = createDaemonApp(desk);
  const client = createClient(
    {
      baseUrl: "http://daemon.test",
      token: deskDaemon.token,
      source: "env",
      installId: null,
      platform: null,
      shellVersion: null,
    },
    inProcessFetch(deskDaemon.app),
  );
  // Seen lately: the bar says what runs there, with no "last seen".
  const seen = await client.running();
  expect(seen.map((v) => v.sessionId)).toEqual([sessionId]);
  expect(seen[0]?.text).not.toContain("last seen");
  const done = async () => {
    await other.kill.stop({ sessionId }, "test over", { freeze: false, by: "you" });
    await settleSessions(other);
    await settleSessions(desk);
  };
  return {
    desk,
    client,
    deskApp: deskDaemon.app,
    deskClock,
    sessionId,
    projectId: project.id,
    done,
  };
}

/**
 * The browser's EventSource over a daemon app, for the UI's own stream code in node (which has
 * none): one GET of the stream's URL (its token in the query, as a browser sends it), each frame
 * passed to the listeners of its event name; `close()` cancels the response's body, as a browser
 * that closes its EventSource drops the connection, so the daemon's stream ends.
 */
export function daemonEventSource(
  app: ReturnType<typeof createDaemonApp>["app"],
): EventSourceFactory {
  return (url) => {
    const listeners = new Map<string, ((ev: MessageEvent) => void)[]>();
    let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
    const es: EventSourceLike & { readyState: number } = {
      readyState: 0,
      onopen: null,
      onerror: null,
      addEventListener(type, listener) {
        listeners.set(type, [...(listeners.get(type) ?? []), listener]);
      },
      close() {
        es.readyState = 2;
        void reader?.cancel().catch(() => undefined);
      },
    };
    void (async () => {
      try {
        const res = await app.request(url, { headers: { accept: "text/event-stream" } });
        if (!res.ok || !res.body) throw new Error(`the stream answered ${res.status}`);
        reader = res.body.getReader();
        if (es.readyState === 2) await reader.cancel();
        es.readyState = 1;
        es.onopen?.(new Event("open"));
        const decoder = new TextDecoder();
        const parser = new SseParser();
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          for (const f of parser.feed(decoder.decode(value, { stream: true })))
            for (const l of listeners.get(f.event) ?? [])
              l(new MessageEvent(f.event, { data: f.data }));
        }
      } catch {
        // closed by the case, or the stream failed: the UI's code then polls
      }
      if (es.readyState !== 2) {
        es.readyState = 2;
        es.onerror?.(new Event("error"));
      }
    })();
    return es;
  };
}

/**
 * w8i-fake-drift, wave 8 (never cut: money): the monthly cap as the person sets it, in dollars
 * through budget.set as Settings sends it (a lowering with a tap, a raise confirmed on this PC).
 */
export async function setMonthlyCapUsd(
  client: DaemonClient,
  amountUsd: number,
  rt?: RuntimeApp,
): Promise<void> {
  const me = await client.me();
  const raise = amountUsd * 1_000_000 > me.monthlyCap.usdMicro;
  const sent = await client.executeCommands({
    commands: [{ name: "budget.set", params: { scope: "month", amountUsd } }],
    source: "ui",
    ...(raise ? {} : { confirm: "tap" as const }),
  });
  // A raise waits for a paired computer's OK: this PC's own row, or (a world composed without
  // one) a desktop the person paired.
  const deviceId =
    me.desktopDeviceId ??
    (rt && sent.status === "pending"
      ? (
          await rt.store.device.register({
            owner_human_id: rt.human.id,
            name: "Desk",
            platform: "linux",
            public_key: ["pk-", "C".repeat(40)].join(""), // not-a-secret
            kind: "desktop",
          })
        ).id
      : undefined);
  const done =
    sent.status === "pending"
      ? await client.confirmCommand(sent.pendingId ?? "", {
          answer: "device",
          ...(deviceId ? { deviceId } : {}),
        })
      : sent;
  expect(done.status, JSON.stringify(done)).toBe("done");
}
