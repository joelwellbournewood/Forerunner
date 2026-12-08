import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "@forerunner/platform";
import { afterEach, describe, expect, it } from "vitest";
import type { RunEvent, RunPricing } from "../src/agent/loop.ts";
import { ToolRegistry } from "../src/agent/tools.ts";
import type { SessionBudget } from "../src/enforcement/budget.ts";
import { HELPER_RESULT_MAX_CHARS, HELPERS_PER_RUN } from "../src/helpers/limits.ts";
import {
  type HelperDriveOutcome,
  type HelperDriveRequest,
  type HelperFinished,
  type HelperParent,
  type HelperPorts,
  HelperRuns,
  type HelperStep,
  helpersFolderOf,
} from "../src/helpers/run.ts";
import { budget, harness, issue, readFileTool, writeTool } from "./helpers.ts";

/**
 * helpers-core (HL-2, HL-4; ADR 0125): `ask_helper`'s refusals before anything starts and every
 * way a started helper ends, on a real token issuer, a real session budget and a real copy of a
 * parent's folder, with the driver and the store as fakes that record what they were handed.
 */

const roots: string[] = [];
afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

const BRIEF = {
  goal: "Draft the tests for app.py so each case of add is covered",
  contextLinks: ["app.py"],
  returns: "a patch of test_app.py",
  acceptance: ["test_app.py checks add(1, 2) is 3"],
  tools: ["read_file", "write_file"],
};

/** One first call's worst case on the helper's model, as the fake driver would price it. */
const FIRST_CALL = 4_000;

/** Pennies per token, so a figure reads as tokens: one in, five out. */
const pricing: RunPricing = {
  estimate: (i, o) => i + 5 * o,
  cost: (u) => u.input_tokens + 5 * u.output_tokens,
};

const usage = (input: number, output: number) => ({
  input_tokens: input,
  output_tokens: output,
  cache_read_input_tokens: 0,
  cache_creation_input_tokens: 0,
});

const done = (over: Partial<HelperDriveOutcome> = {}): HelperDriveOutcome => ({
  outcome: "completed",
  finalText: "Drafted test_app.py.",
  usage: {
    input_tokens: 0,
    output_tokens: 0,
    cache_read_input_tokens: 0,
    cache_creation_input_tokens: 0,
  },
  costUsdMicro: 0,
  durationMs: 10,
  ...over,
});

function parentFolder(): { home: string; workDir: string } {
  const home = mkdtempSync(join(tmpdir(), "fr-helper-run-"));
  roots.push(home);
  const workDir = join(home, "worktrees", "task-1");
  mkdirSync(workDir, { recursive: true });
  const git = (...args: string[]) =>
    execFileSync("git", args, {
      cwd: workDir,
      env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1" },
    });
  git("init", "--quiet", "-b", "main");
  git("config", "user.email", "t@example.invalid");
  git("config", "user.name", "t");
  writeFileSync(join(workDir, "app.py"), "def add(a, b):\n    return a + b\n");
  git("add", "-A");
  git("commit", "--quiet", "-m", "base");
  return { home, workDir };
}

interface World {
  runs: HelperRuns;
  budget: SessionBudget;
  rows: Map<string, Record<string, unknown>>;
  inserts: string[];
  steps: HelperStep[];
  /** What each task's spent figure was given directly (a stopped helper's late report). */
  taskCosts: Map<string, number>;
  drives: HelperDriveRequest[];
  firstCalls: { model: string; system: string; prompt: string; tools: readonly string[] }[];
  copies: string;
  /** The parent's own folder (what the measure of its use reads, HL-12). */
  workDir: string;
  /** Every helper copy and git data folder still on disk. */
  leftOnDisk(): string[];
}

function world(
  over: {
    runCapUsdMicro?: number;
    sessionCapUsdMicro?: number;
    spentByParent?: number;
    workDir?: string | null;
    on?: boolean;
    outerRoom?: number;
    drive?: (req: HelperDriveRequest) => Promise<HelperDriveOutcome>;
    token?: (h: ReturnType<typeof harness>, paths: string[]) => ReturnType<typeof issue>;
    /** The secrets port's known values, as the executor wires it. */
    redact?: (text: string) => string;
  } = {},
): World {
  const h = harness();
  const { home, workDir } = parentFolder();
  const root = { copies: join(home, "worktrees", "helpers"), gitData: join(home, "helpers-git") };
  const b = budget("sess-1", over.sessionCapUsdMicro ?? 5_000_000, h.clock);
  if (over.spentByParent) b.record("run-1", over.spentByParent);
  const paths = [workDir, helpersFolderOf(root, "run-1")];
  const token =
    over.token?.(h, paths) ??
    issue(h, {
      runId: "run-1",
      taskId: "task-1",
      depth: 1,
      allowedTools: ["read_file", "write_file", "ask_helper"],
      allowedPaths: paths,
    });
  const tools = new ToolRegistry();
  tools.register(readFileTool);
  tools.register(writeTool);
  const w: Omit<World, "runs"> = {
    budget: b,
    rows: new Map(),
    taskCosts: new Map(),
    inserts: [],
    steps: [],
    drives: [],
    firstCalls: [],
    copies: root.copies,
    workDir,
    leftOnDisk: () =>
      [root.copies, root.gitData].flatMap((r) =>
        existsSync(r)
          ? readdirSync(r).flatMap((d) =>
              existsSync(join(r, d)) && readdirSync(join(r, d)).length ? [join(r, d)] : [],
            )
          : [],
      ),
  };
  const parent: HelperParent = {
    token,
    runId: "run-1",
    taskId: "task-1",
    title: "Tests for add",
    specialist: "coder",
    driver: "loop",
    tier: "sonnet",
    budget: b,
    runCapUsdMicro: over.runCapUsdMicro ?? 1_000_000,
    workDir: over.workDir === null ? undefined : (over.workDir ?? workDir),
    drafts: true,
    commandsHeld: false,
    skills: [],
  };
  const ports: HelperPorts = {
    store: {
      run: {
        insert: async (row) => {
          w.inserts.push(row.id as string);
          w.rows.set(row.id as string, { ...row });
          return { id: row.id as string };
        },
        patch: async (id, patch) => {
          w.rows.set(id, { ...w.rows.get(id), ...patch });
          return undefined;
        },
        get: async (id) => {
          const r = w.rows.get(id);
          if (!r) return undefined;
          const n = (k: string) => (typeof r[k] === "number" ? (r[k] as number) : 0);
          return {
            tokens_in: n("tokens_in"),
            tokens_out: n("tokens_out"),
            cache_read_tokens: n("cache_read_tokens"),
            cache_write_tokens: n("cache_write_tokens"),
            cost_usd_micro: n("cost_usd_micro"),
            artifacts: r.artifacts,
          };
        },
      },
      task: {
        addCost: async (id, usdMicro) => {
          w.taskCosts.set(id, (w.taskCosts.get(id) ?? 0) + usdMicro);
          return undefined;
        },
      },
    },
    tokens: h.tokens,
    clock: h.clock,
    root,
    prompt: {
      text: "# Helper\nYou help a specialist with one piece of work.",
      version: "helper@1.0.0",
    },
    modelFor: (tier) => `model-${tier}`,
    pricingFor: () => pricing,
    firstCallUsdMicro: (call) => {
      w.firstCalls.push(call);
      return FIRST_CALL;
    },
    provider: "fake",
    billingSourceId: "bs-1",
    helpersOn: async () => over.on ?? true,
    ...(over.outerRoom !== undefined ? { outerRoom: async () => over.outerRoom } : {}),
    tools: () => tools,
    classOf: (name) => tools.get(name)?.actionClass,
    drive: async (req) => {
      w.drives.push(req);
      return (over.drive ?? (async () => done()))(req);
    },
    onStep: (step) => w.steps.push(step),
    warn: () => undefined,
    ...(over.redact ? { redact: over.redact } : {}),
  };
  return Object.assign(w, { runs: new HelperRuns(parent, ports) });
}

/** A helper's live call, booked through its driver's events as the loop and the SDK book them. */
function call(req: HelperDriveRequest, costUsdMicro: number): void {
  req.onEvent({ type: "model_call_end", costUsdMicro } as unknown as RunEvent);
}

/**
 * Nothing started: no Run row, no spend, no copy (HL-2, HL-4); the one step is the refusal's own
 * line (helpers-visible, HL-11), never a start or a priced call.
 */
function nothingStarted(w: World, code: string): void {
  expect(w.inserts).toEqual([]);
  expect(w.steps).toEqual([{ kind: "helper_refused", code, specialist: "coder" }]);
  expect(w.drives).toEqual([]);
  expect(w.runs.runIds).toEqual([]);
  expect(w.runs.spentUsdMicro).toBe(0);
  expect(w.leftOnDisk()).toEqual([]);
}

const signal = () => new AbortController().signal;

describe("helpers-core: ask_helper refuses before anything starts (HL-2, HL-3, HL-4)", () => {
  it("the centime edge: a share of exactly one first call starts a helper, one micro-dollar less refuses it before its copy", async () => {
    // A quarter of 16,000 is 4,000: exactly one first call at its worst.
    const at = world({ runCapUsdMicro: 16_000 });
    const ok = await at.runs.ask(BRIEF, signal());
    expect(ok.isError).toBeFalsy();
    expect(at.inserts).toEqual(["run-1-h1"]);
    expect(at.drives[0]?.token.claims.budgetUsdMicro).toBe(4_000);
    // The worst case was asked of the helper's own model, prompt and tools: one rung below.
    expect(at.firstCalls.length).toBeGreaterThan(0);
    for (const c of at.firstCalls) {
      expect(c.model).toBe("model-haiku");
      expect(c.system).toBe("# Helper\nYou help a specialist with one piece of work.");
      expect(c.tools).toEqual(["read_file", "write_file"]);
      expect(c.prompt).toContain("## Goal\nDraft the tests for app.py");
    }
    // floor(15,999 / 4) = 3,999: a micro-dollar short.
    const below = world({ runCapUsdMicro: 15_999 });
    const no = await below.runs.ask(BRIEF, signal());
    expect(no).toEqual({
      content:
        "helper_no_room: your run's budget has no room for a helper: its share is below one call",
      isError: true,
    });
    nothingStarted(below, "helper_no_room");
  });

  it("the parent's own spend and its helpers' come off its room first", async () => {
    const w = world({ runCapUsdMicro: 20_000, spentByParent: 4_001 });
    expect((await w.runs.ask(BRIEF, signal())).content).toBe(
      "helper_no_room: your run's budget has no room for a helper: its share is below one call",
    );
    nothingStarted(w, "helper_no_room");
  });

  it("the session's work budget below one call refuses, whatever the run's share", async () => {
    // 5,000 of work room less the reserve (a fifth) is 4,000; 1 spent leaves 3,999.
    const w = world({ sessionCapUsdMicro: 5_000, spentByParent: 1 });
    expect((await w.runs.ask(BRIEF, signal())).content).toBe(
      "helper_no_room: the session's budget has no room for a helper's call",
    );
    nothingStarted(w, "helper_no_room");
  });

  it("the project's budget or the month's cap below one call refuses", async () => {
    const w = world({ outerRoom: FIRST_CALL - 1 });
    expect((await w.runs.ask(BRIEF, signal())).content).toBe(
      "helper_no_room: the project's budget or this month's cap has no room for a helper",
    );
    nothingStarted(w, "helper_no_room");
  });

  it("a parent told to wrap up gets no helper", async () => {
    const w = world();
    w.budget.precheck("run-1", 1_000_000, 1_000, "work");
    w.budget.wrapUpNow("run-1");
    w.budget.precheck("run-1", 1_000_000, 1_000, "work");
    expect(w.budget.wrappedUp("run-1")).toBe(true);
    expect((await w.runs.ask(BRIEF, signal())).content).toBe(
      "helper_no_room: your run has been asked to wrap up; finish your own work instead",
    );
    nothingStarted(w, "helper_no_room");
  });

  it("a helper never takes its parent past the wrap-up line: its cap is what is left below the line when that is less than its share, and below one call there it is refused (fixup2 of helpers-visible, item E)", async () => {
    // The parent's first call fixes its line (ADR 0112): a cap of 100,000 with a first call of
    // 10,000 keeps a reserve of 20,000, so the line is at 80,000.
    const near = world({ runCapUsdMicro: 100_000 });
    near.budget.precheck("run-1", 100_000, 10_000, "work");
    expect(near.budget.wrapUpLineOf("run-1")?.lineUsdMicro).toBe(80_000);
    // 76,000 spent: a quarter of the 24,000 left is 6,000, but only 4,000 is below the line.
    near.budget.record("run-1", 76_000);
    const ok = await near.runs.ask(BRIEF, signal());
    expect(ok.isError).toBeFalsy();
    expect(near.drives[0]?.token.claims.budgetUsdMicro).toBe(4_000);
    expect(near.steps.find((s) => s.kind === "helper_started")).toMatchObject({
      capUsdMicro: 4_000,
    });
    // Whatever the helper spends, the parent with it stays at or below its line: the reserve the
    // run's start line names is whole when the parent hears its wrap-up.
    expect(near.budget.spentByRunId("run-1")).toBeLessThanOrEqual(80_000);
    // One micro-dollar more spent: 3,999 below the line, less than one first call (4,000).
    const over = world({ runCapUsdMicro: 100_000 });
    over.budget.precheck("run-1", 100_000, 10_000, "work");
    over.budget.record("run-1", 76_001);
    expect(await over.runs.ask(BRIEF, signal())).toEqual({
      content:
        "helper_no_room: your run is close to its wrap-up line: a helper would leave it less than the reserve it keeps to finish",
      isError: true,
    });
    nothingStarted(over, "helper_no_room");
    // A run with no line (a save-only budget, or none fixed yet) keeps its share alone.
    const share = world({ runCapUsdMicro: 100_000, spentByParent: 76_000 });
    expect((await share.runs.ask(BRIEF, signal())).isError).toBeFalsy();
    expect(share.drives[0]?.token.claims.budgetUsdMicro).toBe(6_000);
  });

  it("helpers switched off for the specialist refuse, and a run with no folder has nothing to copy", async () => {
    const off = world({ on: false });
    expect((await off.runs.ask(BRIEF, signal())).content).toBe(
      "helpers_off: helpers are switched off for the coder; do the work yourself",
    );
    nothingStarted(off, "helpers_off");
    const none = world({ workDir: null });
    expect((await none.runs.ask(BRIEF, signal())).content).toBe(
      "helper_no_room: this run has no working folder to copy for a helper",
    );
    nothingStarted(none, "helper_no_room");
  });

  it("an incomplete brief is refused naming what is missing", async () => {
    const w = world();
    const r = await w.runs.ask({ goal: BRIEF.goal }, signal());
    expect(r.isError).toBe(true);
    expect(r.content).toMatch(/^brief_incomplete: /);
    nothingStarted(w, "brief_incomplete");
  });

  it("a helper cannot ask for a helper, and a parent at the depth limit cannot either", async () => {
    const asHelper = world({
      token: (h, paths) =>
        h.tokens.derive(
          issue(h, {
            runId: "run-0",
            taskId: "task-1",
            depth: 0,
            allowedTools: ["read_file", "ask_helper"],
            allowedPaths: paths,
          }),
          { runId: "run-1", role: "helper", allowedTools: ["read_file"] },
        ),
    });
    expect((await asHelper.runs.ask(BRIEF, signal())).content).toBe(
      "depth_exceeded: a helper cannot start a helper",
    );
    nothingStarted(asHelper, "depth_exceeded");
    const atMax = world({
      token: (h, paths) =>
        issue(h, {
          runId: "run-1",
          taskId: "task-1",
          depth: 2,
          maxDepth: 2,
          allowedTools: ["read_file", "ask_helper"],
          allowedPaths: paths,
        }),
    });
    expect((await atMax.runs.ask(BRIEF, signal())).content).toBe(
      "depth_exceeded: a helper cannot start a helper",
    );
    nothingStarted(atMax, "depth_exceeded");
  });

  it("one helper at a time: a second ask while one runs is refused, and the first still finishes", async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((r) => {
      release = r;
    });
    const w = world({
      drive: async (req) => {
        call(req, 700);
        await held;
        return done({ costUsdMicro: 700 });
      },
    });
    const first = w.runs.ask(BRIEF, signal());
    // Wait for the first helper to be driving.
    while (w.drives.length === 0) await new Promise((r) => setImmediate(r));
    const second = await w.runs.ask(BRIEF, signal());
    expect(second).toEqual({
      content:
        "helper_busy: one helper already works for you; wait for its result before asking for another",
      isError: true,
    });
    expect(w.inserts).toEqual(["run-1-h1"]);
    release();
    expect((await first).isError).toBeFalsy();
    expect(w.steps.filter((s) => s.kind === "helper")).toHaveLength(1);
    // The next ask, after the first ended, starts the second.
    expect((await w.runs.ask(BRIEF, signal())).isError).toBeFalsy();
    expect(w.inserts).toEqual(["run-1-h1", "run-1-h2"]);
  });

  it(`${HELPERS_PER_RUN} helpers a run: the next is refused, and refusals before a start are not counted`, async () => {
    const w = world();
    expect((await w.runs.ask({ goal: "x" }, signal())).isError).toBe(true);
    for (let i = 0; i < HELPERS_PER_RUN; i++)
      expect((await w.runs.ask(BRIEF, signal())).isError).toBeFalsy();
    expect(w.inserts).toEqual(["run-1-h1", "run-1-h2", "run-1-h3", "run-1-h4"]);
    expect((await w.runs.ask(BRIEF, signal())).content).toBe(
      `helper_limit: this run has had its ${HELPERS_PER_RUN} helpers; do the rest yourself`,
    );
    expect(w.inserts).toHaveLength(HELPERS_PER_RUN);
    expect(w.leftOnDisk()).toEqual([]);
  });
});

describe("helpers-core: every way a started helper ends writes its end once, with what it spent (HL-4)", () => {
  const finished = (w: World) => w.steps.filter((s): s is HelperFinished => s.kind === "helper");
  const booked = (w: World) =>
    w.steps.filter((s) => s.kind === "model").reduce((s, x) => s + x.costUsdMicro, 0);

  it("finished: each call booked live once, and a late-priced call once more, never twice", async () => {
    const w = world({
      drive: async (req) => {
        call(req, 300);
        call(req, 200);
        // The driver priced a last call only in its result (a late usage report).
        return done({ costUsdMicro: 650 });
      },
    });
    const r = await w.runs.ask(BRIEF, signal());
    expect(r.isError).toBeFalsy();
    expect(r.untrusted).toEqual({ source: "agent_output", origin: "helper:run-1-h1" });
    expect(w.steps.filter((s) => s.kind === "model").map((s) => s.costUsdMicro)).toEqual([
      300, 200, 150,
    ]);
    expect(booked(w)).toBe(650);
    expect(finished(w)).toEqual([
      expect.objectContaining({ ended: "finished", costUsdMicro: 650, stoppedBy: null }),
    ]);
    expect(w.rows.get("run-1-h1")).toMatchObject({ cost_usd_micro: 650, outcome: "completed" });
    expect(w.runs.spentUsdMicro).toBe(650);
    expect(w.leftOnDisk()).toEqual([]);
  });

  it("out of budget: the helper's cap stops it, said as its own share, its calls booked", async () => {
    const w = world({
      drive: async (req) => {
        call(req, 900);
        return done({
          outcome: "budget_exceeded",
          costUsdMicro: 900,
          error: { code: "budget_exceeded", message: "run budget would be exceeded", level: "run" },
        });
      },
    });
    const r = await w.runs.ask(BRIEF, signal());
    expect(String(r.content)).toMatch(
      /^The helper stopped at its own share of your budget; this is its partial draft/,
    );
    expect(finished(w)).toEqual([
      expect.objectContaining({
        ended: "stopped_at_cap",
        stoppedBy: "helper_share",
        costUsdMicro: 900,
      }),
    ]);
    expect(booked(w)).toBe(900);
  });

  it("a driver that fails ends the helper failed, with its calls before the failure booked once", async () => {
    const w = world({
      drive: async (req) => {
        call(req, 400);
        throw new Error("the provider broke");
      },
    });
    const r = await w.runs.ask(BRIEF, signal());
    expect(r.isError).toBe(true);
    expect(finished(w)).toEqual([expect.objectContaining({ ended: "failed", costUsdMicro: 400 })]);
    expect(booked(w)).toBe(400);
    expect(w.rows.get("run-1-h1")).toMatchObject({ cost_usd_micro: 400, outcome: "error" });
    expect(w.leftOnDisk()).toEqual([]);
  });

  it("stopped by the person: idle() resolves only once the helper has ended, its row and its end written and its copy gone (the parent's run waits for it)", async () => {
    const ac = new AbortController();
    let release: () => void = () => undefined;
    const held = new Promise<void>((r) => {
      release = r;
    });
    const w = world({
      drive: async (req) => {
        call(req, 250);
        // The driver hears the abort only later (a call in flight), as a real one does.
        await held;
        throw req.signal.reason;
      },
    });
    // The parent's driver returns at once on Stop, without awaiting its tool call.
    void w.runs.ask(BRIEF, ac.signal);
    while (w.drives.length === 0) await new Promise((r) => setImmediate(r));
    ac.abort(new Error("stopped by the person"));
    let idle = false;
    const waited = w.runs.idle().then(() => {
      idle = true;
    });
    for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
    expect(idle).toBe(false);
    expect(finished(w)).toEqual([]);
    release();
    await waited;
    expect(finished(w)).toEqual([expect.objectContaining({ ended: "stopped", costUsdMicro: 250 })]);
    expect(w.rows.get("run-1-h1")).toMatchObject({ cost_usd_micro: 250, outcome: "killed" });
    expect(w.leftOnDisk()).toEqual([]);
  });

  it("stopped by the person: a driver that throws once the parent's signal is aborted ends stopped, not failed", async () => {
    const ac = new AbortController();
    const w = world({
      drive: async (req) => {
        call(req, 250);
        ac.abort(new Error("stopped by the person"));
        throw req.signal.reason;
      },
    });
    await w.runs.ask(BRIEF, ac.signal);
    expect(finished(w)).toEqual([expect.objectContaining({ ended: "stopped", costUsdMicro: 250 })]);
    expect(booked(w)).toBe(250);
    expect(w.rows.get("run-1-h1")).toMatchObject({ cost_usd_micro: 250, outcome: "killed" });
    expect(w.leftOnDisk()).toEqual([]);
  });

  it("stopped by the person: what the helper's driver reports after it returned joins its Run row, its task and the log once, after its end (R-lateusage)", async () => {
    const ac = new AbortController();
    let late: Promise<void> | undefined;
    const w = world({
      drive: async (req) => {
        call(req, 250);
        ac.abort(new Error("stopped by the person"));
        // Claude Code winding down: its last message's usage is read after run() returned.
        const report = req.onLateUsage;
        late = new Promise<void>((resolve) =>
          setTimeout(() => {
            void report?.(usage(900, 100), 180).then(resolve);
          }, 0),
        );
        return done({ outcome: "killed", costUsdMicro: 250 });
      },
    });
    await w.runs.ask(BRIEF, ac.signal);
    await late;
    expect(w.rows.get("run-1-h1")).toMatchObject({
      cost_usd_micro: 430,
      tokens_in: 900,
      tokens_out: 100,
      outcome: "killed",
    });
    expect(w.taskCosts.get("task-1")).toBe(180);
    // Its start, the live call and the end, then the late report, each once; never a second
    // model step (helpers-visible, HL-11: the start is a line of its own).
    expect(w.steps.map((s) => s.kind)).toEqual(["helper_started", "model", "helper", "late"]);
    expect(w.steps.at(-1)).toEqual({
      kind: "late",
      runId: "run-1-h1",
      specialist: "coder-helper",
      costUsdMicro: 180,
    });
    expect(finished(w)).toEqual([expect.objectContaining({ ended: "stopped", costUsdMicro: 250 })]);
    expect(booked(w)).toBe(250);
  });

  it("a late report that comes before the helper's row is written waits for it, so the end's write never drops it", async () => {
    const w = world({
      drive: async (req) => {
        call(req, 120);
        await req.onLateUsage?.(usage(10, 20), 70);
        return done({ outcome: "killed", costUsdMicro: 120 });
      },
    });
    await w.runs.ask(BRIEF, signal());
    expect(w.rows.get("run-1-h1")).toMatchObject({ cost_usd_micro: 190 });
    expect(w.taskCosts.get("task-1")).toBe(70);
    expect(w.steps.map((s) => s.kind)).toEqual(["helper_started", "model", "helper", "late"]);
  });

  it("the helper's row keeps its brief and its result redacted and capped at 20,000 characters, and its parent's record names it with what it spent (HL-9)", async () => {
    const secret = `ghp_${"A1b2C3d4".repeat(5)}`;
    const w = world({
      drive: async (req) => {
        call(req, 700);
        // A long answer that quotes a token it read: what is kept never holds the token.
        return done({
          finalText: `Found ${secret} in the config.\n${"x".repeat(30_000)}`,
          costUsdMicro: 700,
        });
      },
    });
    const r = await w.runs.ask(BRIEF, signal());
    expect(r.isError).toBeFalsy();
    expect(String(r.content)).not.toContain(secret);
    const row = w.rows.get("run-1-h1") as { artifacts: Record<string, Record<string, unknown>>[] };
    const [briefArt, resultArt] = row.artifacts;
    expect(briefArt?.helper_brief).toMatchObject({
      goal: BRIEF.goal,
      returns: BRIEF.returns,
      tools: ["read_file", "write_file"],
    });
    const result = resultArt?.helper_result as { text: string; size: number; ended: string };
    expect(result.ended).toBe("finished");
    expect(result.text.length).toBe(HELPER_RESULT_MAX_CHARS);
    expect(result.size).toBe(HELPER_RESULT_MAX_CHARS);
    expect(JSON.stringify(row.artifacts)).not.toContain(secret);
    expect(result.text).toContain("[REDACTED]");
    // What it spent is its own row's figure, never a copy on the parent's record (helpers-visible,
    // review item 4: a late report reached the row and not the copy, and the two disagreed).
    expect(w.runs.usedArtifact()).toEqual([{ helper_used: { runs: ["run-1-h1"] } }]);
    expect(w.rows.get("run-1-h1")).toMatchObject({ cost_usd_micro: 700 });
    // A run whose only ask was refused started no helper and records none.
    const refused = world({ on: false });
    await refused.runs.ask(BRIEF, signal());
    expect(refused.runs.usedArtifact()).toEqual([]);
  });

  it("a secret value the parent was handed, which no credential pattern knows, is scrubbed from the helper's answer, its draft and its row (review of helpers-core)", async () => {
    // A vault value with no credential shape: only the secrets port knows it.
    const known = "correct-horse-battery-staple-4417";
    const w = world({
      redact: (t) => t.split(known).join("[REDACTED:db-password]"),
      drive: async (req) => {
        call(req, 500);
        // The helper read it in its copy, drafted it into a file and quoted it in its answer.
        mkdirSync(join(req.cwd, "src"), { recursive: true });
        writeFileSync(join(req.cwd, "src", "db.ts"), `export const password = "${known}";\n`);
        return done({ finalText: `The password is ${known}.`, costUsdMicro: 500 });
      },
    });
    const r = await w.runs.ask(BRIEF, signal());
    expect(r.isError).toBeFalsy();
    // The draft reached the coder as a patch, with the value scrubbed there too.
    expect(String(r.content)).toContain("src/db.ts");
    expect(String(r.content)).not.toContain(known);
    expect(String(r.content)).toContain("[REDACTED:db-password]");
    const row = w.rows.get("run-1-h1") as { artifacts: unknown[] };
    expect(JSON.stringify(row.artifacts)).not.toContain(known);
    // The brief record keeps every field the specialist sent (HL-21: the eval reads it).
    expect(row.artifacts[0]).toEqual({
      helper_brief: expect.objectContaining({
        goal: BRIEF.goal,
        contextLinks: BRIEF.contextLinks,
        returns: BRIEF.returns,
        acceptance: BRIEF.acceptance,
      }),
    });
  });

  it("stopped by the person: a driver that returns killed ends stopped too", async () => {
    const w = world({
      drive: async (req) => {
        call(req, 120);
        return done({ outcome: "killed", costUsdMicro: 120 });
      },
    });
    await w.runs.ask(BRIEF, signal());
    expect(finished(w)).toEqual([expect.objectContaining({ ended: "stopped", costUsdMicro: 120 })]);
    expect(booked(w)).toBe(120);
  });
});

describe("helpers-visible: what the coder kept of its helper's draft, measured from its folder (HL-12)", () => {
  /** 41 distinct lines of tests, as the helper drafts them in its own copy. */
  const DRAFT = Array.from({ length: 41 }, (_, i) => `    assert add(${i}, 1) == ${i + 1}`);
  const usedOf = (w: World) =>
    w.steps.filter(
      (s): s is Extract<HelperStep, { kind: "helper_used" }> => s.kind === "helper_used",
    );

  it("41 added, 34 kept: the helper's row keeps 0.83 and the coder's word, said once as a line", async () => {
    const w = world({
      drive: async (req) => {
        call(req, 300);
        writeFileSync(join(req.cwd, "test_app.py"), `${DRAFT.join("\n")}\n`);
        return done({ costUsdMicro: 300 });
      },
    });
    const r = await w.runs.ask(BRIEF, signal());
    expect(r.isError).toBeFalsy();
    // The coder keeps 34 of the draft's lines (re-indented) and writes 2 of its own.
    writeFileSync(
      join(w.workDir, "test_app.py"),
      [
        "def test_add():",
        ...DRAFT.slice(0, 34).map((l) => `\t${l.trim()}`),
        "    assert add(-1, 1) == 0",
        "    assert add(0, 0) == 0",
        "",
      ].join("\n"),
    );
    await w.runs.measureUse(
      "Wrote the tests.\n\nHelper result: partly used: kept the parsing tests",
    );
    // Once per run, whatever calls it again.
    await w.runs.measureUse("Helper result: used");
    const measure = {
      share: 0.83,
      addedLines: 41,
      keptLines: 34,
      said: "partly used",
      reason: "kept the parsing tests",
    };
    expect(usedOf(w)).toEqual([
      {
        kind: "helper_used",
        helperRunId: "run-1-h1",
        parentRunId: "run-1",
        specialist: "coder",
        ordinal: 1,
        of: 1,
        ...measure,
      },
    ]);
    const row = w.rows.get("run-1-h1") as { artifacts: Record<string, unknown>[] };
    expect(row.artifacts.filter((a) => "helper_used" in a)).toEqual([{ helper_used: measure }]);
  });

  it("the coder's word never moves the measure: 'used' with none of its lines kept is a share of 0", async () => {
    const w = world({
      drive: async (req) => {
        call(req, 300);
        writeFileSync(join(req.cwd, "test_app.py"), `${DRAFT.slice(0, 5).join("\n")}\n`);
        return done({ costUsdMicro: 300 });
      },
    });
    await w.runs.ask(BRIEF, signal());
    await w.runs.measureUse("Helper result: used: all of it");
    expect(usedOf(w)).toEqual([
      expect.objectContaining({ share: 0, addedLines: 5, keptLines: 0, said: "used" }),
    ]);
  });

  it("an answer with no draft has no share; a report that says nothing reads 'not said'; a refused ask has nothing to measure", async () => {
    const w = world({
      drive: async (req) => {
        call(req, 300);
        return done({ costUsdMicro: 300, finalText: "The three largest libraries use semver." });
      },
    });
    await w.runs.ask(BRIEF, signal());
    await w.runs.measureUse("Done.");
    expect(usedOf(w)).toEqual([
      expect.objectContaining({
        share: null,
        addedLines: 0,
        keptLines: 0,
        said: "not said",
        reason: null,
      }),
    ]);
    const refused = world({ on: false });
    await refused.runs.ask(BRIEF, signal());
    await refused.runs.measureUse("Helper result: used");
    expect(usedOf(refused)).toEqual([]);
  });
});
