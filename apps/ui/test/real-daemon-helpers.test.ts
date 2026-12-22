// @vitest-environment node
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "@forerunner/platform/paths";
import type { RuntimeApp } from "@forerunner/runtime/daemon/compose";
import { HELPER_FINISHED_EVENT } from "@forerunner/runtime/helpers/tools";
import { HELPERS_MEASURED } from "@forerunner/runtime/helpers/words";
import { projectWorkspaceDir } from "@forerunner/runtime/loop/docs";
import type { ModelRequest, StreamEvent } from "@forerunner/runtime/provider/types";
import { afterEach, describe, expect, it } from "vitest";
import { GitOps } from "../../../packages/capabilities/src/githost/git.ts";
import { MemoryGitHost } from "../../../packages/capabilities/src/githost/memory.ts";
import { removeHomes, settleSessions } from "../../../packages/runtime/test/helpers.ts";
import { pastToolCalls } from "../../../testenv/src/bench/roles.ts";
import type { DaemonClient, EventView } from "../src/api/client.ts";
import { formatChf } from "../src/lib/money.ts";
import { goalFromBrief } from "../src/pages/NewProjectDialog.tsx";
import { shownCost } from "../src/pages/SessionPage.tsx";
import { composeWithRolePlayer, eventually } from "./real-daemon-harness.ts";

/**
 * helpers-core (HL-2, HL-4, HL-8, ADR 0125): a specialist's helper through the real daemon, read
 * with the UI's own client, as the Start dialog, the plan card, the task row and the session
 * page read it. The model is the bench's role player (`FORERUNNER_BENCH_HELPER`): the coder
 * hands a draft to one helper; the helper looks at its copy, tries to write into the project's
 * folder by its absolute path, and drafts the test in its copy.
 *
 * What these cases hold, whatever the stand-in says: the task's spent figure is every run's row
 * (the helper's included) and every ledger row of the task; the session's spent is its ledger;
 * the person's lines, with Details off and on, add up to the session's spent; the project's
 * folder is changed only by the coder's own writes (its git config and hooks byte for byte); a
 * helper's write past its copy is refused; Stop ends both runs and keeps what the helper spent.
 */
const TITLE = "Draft tests for src/sum.js";
const OUTCOME = "src/sum.js has tests for each case";
const SUM_JS = "export function sum(a, b) {\n  return a + b;\n}\n";

/** Every file under `dir` (its .git included), by relative path, to a hash of its bytes. */
function snapshot(dir: string, at = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of readdirSync(join(dir, at))) {
    const rel = at ? `${at}/${name}` : name;
    const full = join(dir, rel);
    const st = statSync(full);
    if (st.isDirectory()) Object.assign(out, snapshot(dir, rel));
    else if (st.isFile()) out[rel] = createHash("sha256").update(readFileSync(full)).digest("hex");
  }
  return out;
}

/** The paths whose bytes differ between two snapshots (added and removed included). */
function changed(a: Record<string, string>, b: Record<string, string>): string[] {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].filter((k) => a[k] !== b[k]).sort();
}

const isHelperCall = (req: ModelRequest) => (req.origin?.label ?? "").startsWith("coder-helper ");
const isCoderCall = (req: ModelRequest) => (req.origin?.label ?? "").startsWith("coder on ");

/** The paths the coder's own write_file calls named (what may change in its folder). */
function coderWrites(calls: readonly ModelRequest[]): Set<string> {
  const out = new Set<string>();
  for (const req of calls.filter(isCoderCall))
    for (const c of pastToolCalls(req.messages))
      if (c.name === "write_file" && typeof c.input.path === "string") out.add(c.input.path);
  return out;
}

/** The tool results the helper's calls carried (what it was told). */
function helperResults(calls: readonly ModelRequest[]): string[] {
  const last = calls.filter(isHelperCall).at(-1);
  return last ? pastToolCalls(last.messages).map((c) => `${c.name}: ${c.result ?? ""}`) : [];
}

describe("helpers through the real daemon and the UI's client (helpers-core HL-2, HL-4, HL-8)", () => {
  let rt: RuntimeApp | undefined;
  const homes: string[] = [];
  afterEach(async () => {
    if (rt) {
      await settleSessions(rt);
      await rt.close();
    }
    rt = undefined;
    removeHomes(homes.splice(0));
  });

  /** A world with helpers offered (or not), one project with src/sum.js in its folder. */
  async function world(offered: boolean, env: Record<string, string> = {}) {
    const w = await composeWithRolePlayer(
      {
        FORERUNNER_BENCH_HELPER: TITLE,
        // A long session's history on every call: the coder's and its helper's calls cost what
        // they would, and the person's figures are far from a rounding edge.
        FORERUNNER_BENCH_USAGE: `${TITLE}:40000`,
        ...env,
      },
      // The composition's choice, said either way: since HL-22 no choice means offered.
      { helpers: { offered } },
    );
    rt = w.rt;
    homes.push(dirname(w.rt.dirs.data));
    const { client } = w;
    const agentId = (await client.agents())[0]?.id ?? "";
    const project = await client.createProject({ name: "Sums", goal: "A sum module with tests" });
    const workspace = projectWorkspaceDir(w.rt.data.assets.projectsRoot, project.id);
    mkdirSync(join(workspace, "src"), { recursive: true });
    writeFileSync(join(workspace, "src", "sum.js"), SUM_JS);
    // The helper first tries the project's own folder by its absolute path.
    w.bench.helperEscape = join(workspace, "HACKED.md");
    return { ...w, agentId, projectId: project.id, workspace };
  }

  async function runToEnd(client: DaemonClient, agentId: string, projectId: string) {
    const started = await client.startSession({ agentId, projectId });
    const id = started.session?.id ?? "";
    expect(id).toBeTruthy();
    await eventually(
      async () => !["running", "paused"].includes((await client.session(id)).status),
      "the session to end",
      async () => "",
      60_000,
    );
    return id;
  }

  /** The money invariants, read through the UI's client and the store's own rows. */
  async function moneyAddsUp(
    w: { rt: RuntimeApp; client: DaemonClient; projectId: string },
    sessionId: string,
    taskId: string,
  ) {
    const { rt: app, client } = w;
    const { task } = await client.task(taskId);
    const runs = await app.store.run.forTask(taskId);
    const ledger = await app.store.costLedger.list({ task_id: taskId });
    const runsSum = runs.reduce((s, r) => s + r.cost_usd_micro, 0);
    const ledgerSum = ledger.reduce((s, r) => s + r.usd_micro, 0);
    // The task's figure (its row and the drawer) is every run of it, its helper's included, and
    // every ledger row of it.
    expect(task.actual.usdMicro).toBe(runsSum);
    expect(task.spent?.usdMicro).toBe(ledgerSum);
    expect(ledgerSum).toBe(runsSum);
    // The session's spent is its ledger, every helper call included.
    const session = await client.session(sessionId);
    const sessionLedger = await app.store.costLedger.list({ session_id: sessionId });
    expect(session.spent.usdMicro).toBe(sessionLedger.reduce((s, r) => s + r.usd_micro, 0));
    // The person's lines add up to it, with Details off and on.
    const events = await client.sessionEvents(sessionId);
    const told = (details: boolean) =>
      events
        .filter((e) => details || e.audience === "person")
        .map((e) => `${e.type} ${shownCost(e, details).usdMicro}: ${e.text}`)
        .join("\n");
    const sum = (details: boolean) =>
      events
        .filter((e) => details || e.audience === "person")
        .reduce((s, e: EventView) => s + shownCost(e, details).usdMicro, 0);
    expect(sum(false), told(false)).toBe(session.spent.usdMicro);
    expect(sum(true), told(true)).toBe(session.spent.usdMicro);
    return { task, runs, events, session };
  }

  it("a coder's helper: one helper runs, its cost is in the task's and the session's figures once, the person's lines add up, and the project's folder holds only the coder's writes", async () => {
    const w = await world(true);
    const { client, provider } = w;
    // The project's folder, .git included, when the helper's first call arrives and when the
    // coder's first call after the helper's answer arrives (before the coder writes anything).
    const seen: { before?: Record<string, string>; after?: Record<string, string> } = {};
    const inner = provider.stream.bind(provider);
    provider.stream = (req) => {
      if (isHelperCall(req) && !seen.before) seen.before = snapshot(w.workspace);
      if (
        isCoderCall(req) &&
        !seen.after &&
        pastToolCalls(req.messages).some((c) => c.name === "ask_helper" && c.result !== undefined)
      )
        seen.after = snapshot(w.workspace);
      return inner(req);
    };
    const created = await client.createTask(w.projectId, {
      title: TITLE,
      outcome: OUTCOME,
      riskTier: 1,
      specialist: "coder",
    });
    // The Start dialog says who may use helpers before any task has a sample.
    expect((await client.startCheck(w.projectId)).helpers).toEqual([
      "The coder may use helpers, paid from each task's budget.",
    ]);
    const sessionId = await runToEnd(client, w.agentId, w.projectId);

    const { runs, events } = await moneyAddsUp(w, sessionId, created.id);
    const parent = runs.find((r) => r.specialist === "coder" && r.parent_run_id === null);
    const helper = runs.find((r) => r.specialist === "coder-helper");
    expect(parent, "the coder's run").toBeDefined();
    expect(helper, "the helper's run").toBeDefined();
    if (!parent || !helper) return;
    expect(helper).toMatchObject({
      id: `${parent.id}-h1`,
      parent_run_id: parent.id,
      depth: parent.depth + 1,
      session_id: sessionId,
      outcome: "completed",
    });
    expect(helper.cost_usd_micro).toBeGreaterThan(0);
    // One helper, ended once: its own spend on its line, and the coder's end has only the
    // coder's (helpers-visible, review item 2: each line shows its own run).
    const ended = events.filter((e) => e.type === HELPER_FINISHED_EVENT);
    expect(ended).toHaveLength(1);
    expect(ended[0]?.cost.usdMicro).toBe(helper.cost_usd_micro);
    expect(runs.filter((r) => r.parent_run_id !== null)).toHaveLength(1);
    // HL-9: the drawer names the helper's run as the coder's helper, finished, with what it
    // spent, and pairs the coder's report with the coder's run, never with the helper's.
    const drawer = await client.task(created.id);
    const shown = drawer.runs.find((r) => r.id === helper.id);
    expect(shown).toMatchObject({
      kind: "helper",
      specialist: "coder-helper",
      outcome: "Finished",
      report: null,
      files: [],
    });
    expect(shown?.cost.usdMicro).toBe(helper.cost_usd_micro);
    const own = drawer.runs.find((r) => r.id === parent.id);
    expect(own?.kind).toBe("work");
    expect(own?.report).not.toBeNull();
    expect(drawer.runs.filter((r) => r.kind === "review").map((r) => r.specialist)).toEqual(
      drawer.runs.filter((r) => r.specialist === "critic").map((r) => r.specialist),
    );

    // The helper's write by the project folder's absolute path was refused, and said to it.
    const toldHelper = helperResults(w.specialistCalls);
    expect(
      toldHelper.some((t) => t.startsWith("write_file:") && t.includes("path_not_allowed")),
    ).toBe(true);
    // The project's folder, its .git (config, hooks, refs, index) included, byte for byte the
    // same from the helper's first call to the coder's next call after its answer.
    const { before, after: helperDone } = seen;
    if (!before || !helperDone) throw new Error("the helper's life was not seen");
    expect(Object.keys(before).some((k) => k.startsWith(".git/"))).toBe(true);
    expect(changed(before, helperDone)).toEqual([]);
    // At the end: changed only where the coder wrote; its git config and hooks the same bytes;
    // nothing of the helper's (its refused write, its draft) reached it.
    const after = snapshot(w.workspace);
    const wrote = coderWrites(w.specialistCalls);
    expect(wrote.has("src/sum.js")).toBe(true);
    // What the app itself writes at a session's end (the project's status note) is its own.
    const outside = changed(before, after).filter(
      (p) => !p.startsWith(".git/") && !wrote.has(p) && p !== "docs/status.md",
    );
    expect(outside).toEqual([]);
    for (const p of Object.keys(before).filter(
      (k) => k === ".git/config" || k.startsWith(".git/hooks/"),
    ))
      expect(after[p], p).toBe(before[p]);
    expect(existsSync(join(w.workspace, "HACKED.md"))).toBe(false);
    // The helper's draft reached the folder only as the coder's own write (helpers-visible,
    // HL-17: the role player's coder takes the draft of a "draft tests for" task).
    expect(wrote.has("test/sum.test.js")).toBe(true);
    expect(existsSync(join(w.workspace, "test", "sum.test.js"))).toBe(true);
    expect(Object.keys(after).filter((k) => /refs\/.*helper/.test(k))).toEqual([]);
    // Its copy and git data are gone.
    for (const root of ["helpers", "helpers-git"]) {
      const dir = join(w.rt.dirs.worktrees, root);
      if (existsSync(dir))
        for (const d of readdirSync(dir)) expect(readdirSync(join(dir, d))).toEqual([]);
    }

    // HL-8: the Start dialog now says what helpers cost the coder so far, from the task's runs.
    await client.createTask(w.projectId, {
      title: "Draft tests for src/other.js",
      outcome: "src/other.js has tests",
      riskTier: 1,
      specialist: "coder",
    });
    const work = runs
      .filter((r) => r.specialist !== "critic")
      .reduce((s, r) => s + r.cost_usd_micro, 0);
    const pct = Math.round((helper.cost_usd_micro / work) * 100);
    expect(pct).toBeGreaterThan(0);
    expect((await client.startCheck(w.projectId)).helpers).toEqual([
      `The coder may use helpers, paid from each task's budget; so far about ${pct}% of its spend went to them.`,
    ]);
  }, 120_000);

  it("Stop while the helper waits for its answer: both runs end, what the helper spent is in the task's and the session's figures, and the person's lines add up", async () => {
    const w = await world(true);
    const { client, provider } = w;
    // The helper's second call waits until it is stopped (no wait on the clock).
    let reached: () => void = () => {};
    let held: Record<string, string> = {};
    const atHelper = new Promise<void>((r) => {
      reached = r;
    });
    const inner = provider.stream.bind(provider);
    provider.stream = (req) => {
      if (!isHelperCall(req) || !pastToolCalls(req.messages).some((c) => c.name === "list_dir"))
        return inner(req);
      return (async function* (): AsyncIterable<StreamEvent> {
        yield { type: "message_start", model: req.model };
        held = snapshot(w.workspace);
        reached();
        await new Promise<void>((res) => {
          if (req.signal?.aborted) res();
          req.signal?.addEventListener("abort", () => res(), { once: true });
        });
        yield { type: "error", code: "aborted", message: "aborted", retryable: false };
      })();
    };
    const created = await client.createTask(w.projectId, {
      title: TITLE,
      outcome: OUTCOME,
      riskTier: 1,
      specialist: "coder",
    });
    const started = await client.startSession({ agentId: w.agentId, projectId: w.projectId });
    const sessionId = started.session?.id ?? "";
    await atHelper;
    await client.stopSession(sessionId);
    await eventually(
      async () => !["running", "paused"].includes((await client.session(sessionId)).status),
      "the session to end",
      async () => "",
      60_000,
    );
    await settleSessions(w.rt);

    const { runs, events } = await moneyAddsUp(w, sessionId, created.id);
    const parent = runs.find((r) => r.specialist === "coder");
    const helper = runs.find((r) => r.specialist === "coder-helper");
    expect(parent?.outcome).toBe("killed");
    expect(helper?.outcome).toBe("killed");
    // Its first call was answered and booked.
    expect(helper?.cost_usd_micro ?? 0).toBeGreaterThan(0);
    const ended = events.filter((e) => e.type === HELPER_FINISHED_EVENT);
    expect(ended).toHaveLength(1);
    expect(ended[0]?.cost.usdMicro).toBe(helper?.cost_usd_micro);
    // The task is back to ready, its figure holds both runs.
    const { task, runs: shownRuns } = await client.task(created.id);
    // HL-9: the drawer says the coder's run and its helper's were stopped; before, the helper's
    // read "Review by the critic", "Review stopped", with a reason about the review.
    expect(
      shownRuns.map((r) => [r.kind, r.specialist, r.outcome, r.report, r.cost.usdMicro]),
    ).toEqual([
      ["helper", "coder-helper", "Stopped", null, helper?.cost_usd_micro],
      ["work", "coder", "Stopped", expect.anything(), parent?.cost_usd_micro],
    ]);
    expect(task.status).toBe("ready");
    expect(task.actual.usdMicro).toBe(
      (parent?.cost_usd_micro ?? 0) + (helper?.cost_usd_micro ?? 0),
    );
    // Nothing reached the project's folder from the helper's call on: the coder never wrote.
    // Its files, refs, git config and hooks the same bytes (git's index is rewritten by the
    // app's own status reads at a stop, with the same entries).
    const kept = (p: string) =>
      !p.startsWith(".git/") ||
      p === ".git/config" ||
      p === ".git/HEAD" ||
      p === ".git/packed-refs" ||
      p.startsWith(".git/hooks/") ||
      p.startsWith(".git/refs/");
    // The one difference is the app's own mark of a run going on there, gone with the run (ADR 0127).
    const running = `.git/refs/forerunner/running/${created.id}`;
    const after = snapshot(w.workspace);
    expect(changed(held, after).filter(kept)).toEqual([running]);
    expect([running in held, running in after]).toEqual([true, false]);
    expect(
      Object.keys(held)
        .filter(kept)
        .some((p) => p.startsWith(".git/")),
    ).toBe(true);
  }, 120_000);

  /**
   * fixup2 of helpers-visible (item E): money with helpers on by default (no composition choice,
   * HL-22). A coder task with a budget of USD 0.04 asks for a helper again and again
   * (`FORERUNNER_BENCH_HELPER_ASKS`) until the room for one is gone. Every figure is the app's:
   * the run's line from its own `budget_line` event, the parent's calls from its
   * `model_call_end` events, each helper's cap from its `helper.started` line, each helper's
   * spend from its Run row. No usage is inflated: each call bills what it was sent, so it costs at
   * most its worst case, as with a real model.
   */
  it("helpers on by default, a coder that keeps asking under a task budget: the task's and the session's budgets are never passed, the wrap-up reserve is kept, each helper's cap is at most a quarter of what is left, the no-room line comes once room runs out, and the lines add up", async () => {
    const w = await composeWithRolePlayer({
      FORERUNNER_BENCH_HELPER: TITLE,
      FORERUNNER_BENCH_HELPER_ASKS: "9",
    });
    rt = w.rt;
    homes.push(dirname(w.rt.dirs.data));
    const { client } = w;
    const agentId = (await client.agents())[0]?.id ?? "";
    const project = await client.createProject({ name: "Sums", goal: "A sum module with tests" });
    const workspace = projectWorkspaceDir(w.rt.data.assets.projectsRoot, project.id);
    mkdirSync(join(workspace, "src"), { recursive: true });
    writeFileSync(join(workspace, "src", "sum.js"), SUM_JS);
    // The coder's run as the app saw it, in order: its line, its calls' cost, its asks.
    type Seen =
      | { kind: "line"; capUsdMicro: number; lineUsdMicro: number; reserveUsdMicro: number }
      | { kind: "call"; costUsdMicro: number }
      | { kind: "ask" };
    const seen: Seen[] = [];
    w.rt.events.on("run", (e: { taskId: string; ev: Record<string, unknown> }) => {
      if (e.ev.type === "budget_line" && !seen.some((s) => s.kind === "line"))
        seen.push({
          kind: "line",
          capUsdMicro: e.ev.capUsdMicro as number,
          lineUsdMicro: e.ev.lineUsdMicro as number,
          reserveUsdMicro: e.ev.reserveUsdMicro as number,
        });
      if (e.ev.type === "model_call_end")
        seen.push({ kind: "call", costUsdMicro: e.ev.costUsdMicro as number });
      if (e.ev.type === "tool_call" && e.ev.name === "ask_helper") seen.push({ kind: "ask" });
    });
    const budget = 40_000;
    const created = await client.createTask(project.id, {
      title: TITLE,
      outcome: OUTCOME,
      riskTier: 1,
      specialist: "coder",
      budgetUsdMicro: budget,
    });
    const sessionId = await runToEnd(client, agentId, project.id);
    // The money lines add up to the header's spent figure, Details off and on (moneyAddsUp).
    const { task, runs, events, session } = await moneyAddsUp(
      { rt: w.rt, client, projectId: project.id },
      sessionId,
      created.id,
    );
    // Helpers were offered by default: every call of the coder had ask_helper.
    const coderCalls = w.specialistCalls.filter(isCoderCall);
    expect(coderCalls.length).toBeGreaterThan(0);
    for (const c of coderCalls) expect((c.tools ?? []).map((t) => t.name)).toContain("ask_helper");

    // The task's budget and the session's are never passed.
    expect(task.budget?.usdMicro).toBe(budget);
    expect(task.actual.usdMicro).toBeLessThanOrEqual(budget);
    expect(session.spent.usdMicro).toBeLessThanOrEqual(session.budgetCap.usdMicro);

    const line = seen.find((s) => s.kind === "line");
    if (line?.kind !== "line") throw new Error("the coder's run said no budget line");
    const parent = runs.find((r) => r.specialist === "coder" && !r.parent_run_id);
    if (!parent) throw new Error("no coder run");
    const helpers = runs
      .filter((r) => r.parent_run_id === parent.id)
      .sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true }));
    const started = events.filter((e) => e.type === "helper.started");
    const finished = events.filter((e) => e.type === HELPER_FINISHED_EVENT);
    const refused = events.filter((e) => e.type === "helper.refused");
    // At least one helper ran before the room ran out.
    expect(helpers.length).toBeGreaterThanOrEqual(1);
    expect(started.map((e) => (e.payload as { helperRunId: string }).helperRunId)).toEqual(
      helpers.map((h) => h.id),
    );
    // The last ask found no room: the person's line says so once, after the last helper ended,
    // and nothing started or was spent for it.
    expect(refused.map((e) => [e.audience, e.text, e.cost.usdMicro])).toEqual([
      [
        "person",
        "The coder asked for a helper, but its budget has no room for one; it goes on without one.",
        0,
      ],
    ]);
    expect((refused[0]?.payload as { code?: string } | undefined)?.code).toBe("helper_no_room");
    const order = events.map((e) => e.type);
    expect(order.lastIndexOf(HELPER_FINISHED_EVENT)).toBeLessThan(order.indexOf("helper.refused"));
    expect(order.lastIndexOf("helper.started")).toBeLessThan(order.indexOf("helper.refused"));
    // The parent's spend, its helpers' included, when each ask was made.
    const asks: number[] = [];
    let own = 0;
    for (const s of seen) {
      if (s.kind === "call") own += s.costUsdMicro;
      if (s.kind === "ask") {
        const before = helpers.slice(0, asks.length).reduce((n, h) => n + h.cost_usd_micro, 0);
        asks.push(own + before);
      }
    }
    expect(asks.length).toBe(helpers.length + 1);
    for (const [k, h] of helpers.entries()) {
      const spentAtAsk = asks[k] ?? Number.NaN;
      const cap = (started[k]?.payload as { capUsdMicro?: number } | undefined)?.capUsdMicro ?? 0;
      // Each helper's cap is at most a quarter of what its parent's run had left.
      expect(cap, `helper ${k + 1}`).toBeLessThanOrEqual(
        Math.floor(0.25 * (line.capUsdMicro - spentAtAsk)),
      );
      expect(cap, `helper ${k + 1}`).toBeGreaterThan(0);
      // It spent within its cap, and the parent with it stayed below its wrap-up line: the
      // reserve the run's start line names was whole when the parent heard its wrap-up.
      expect(h.cost_usd_micro, `helper ${k + 1}`).toBeLessThanOrEqual(cap);
      expect(spentAtAsk + h.cost_usd_micro, `helper ${k + 1}`).toBeLessThanOrEqual(
        line.lineUsdMicro,
      );
      expect(finished[k]?.cost.usdMicro).toBe(h.cost_usd_micro);
    }
    // The run with its helpers within its cap, and the reserve still there after the helpers.
    const parentAndHelpers =
      parent.cost_usd_micro + helpers.reduce((n, h) => n + h.cost_usd_micro, 0);
    expect(parentAndHelpers).toBeLessThanOrEqual(line.capUsdMicro);
    const afterHelpers = asks.at(-1) ?? Number.NaN;
    expect(line.capUsdMicro - afterHelpers).toBeGreaterThanOrEqual(line.reserveUsdMicro);
    // Each helper's line names its cap as the person reads money.
    const rate = session.spent.chfMicro / session.spent.usdMicro;
    for (const [k, e] of started.entries()) {
      const cap = (e.payload as { capUsdMicro: number }).capUsdMicro;
      // A01 (the helper cap figure, ADR 0008 amendment of 2026-12-09): cut to whole centimes,
      // and a cap under a centime is "less than CHF 0.01" without "up to" (before: "up to less
      // than CHF 0.01").
      const shown = formatChf(Math.round(cap * rate));
      const words = shown === "CHF 0.00" ? "less than CHF 0.01" : `up to ${shown}`;
      expect(e.text, `helper ${k + 1}`).toContain(`; it may spend ${words} of this task's budget.`);
    }
  }, 120_000);

  /**
   * fixup3 of helpers-visible (item E, money, never cut): a coder that asks for its helper close
   * to its wrap-up line (ADR 0112). The coder keeps writing its file one part per call
   * (`FORERUNNER_BENCH_LONG`); it asks for a helper at the first call after which a quarter of
   * what its run has left would reach past its line (the test steers the stand-in there from the
   * run's own figures: its `budget_line`, each call's `model_call_end`). There the helper's room
   * is what is left below the line, not its share: a helper with that room starts with exactly
   * it as its cap, and below one helper call the ask is refused with the line's own reason. Two
   * task budgets put the ask on each side of one call: USD 0.29 starts a helper, USD 0.304 is
   * refused (USD 0.30 until U-104 part A: the coder's prompt grew by one line, so each call costs
   * a little more, and at USD 0.30 the last call it could ask in came before its share reached
   * past the line; USD 0.301 until U-114, whose brief line says git in the task folder reads
   * only: each call costs a little more again, and at USD 0.301 the ask came one call earlier,
   * with room for a helper. Measured at U-114: USD 0.3029 starts one, at USD 0.303 the coder
   * asks for none, USD 0.3033 to USD 0.3045 are refused, USD 0.3047 starts one again). Either
   * way the parent, with its helper, reaches its wrap-up with the reserve its start line names
   * whole. Each figure is the app's; no usage is inflated (each call bills
   * what it was sent, at most its worst case).
   */
  it("a coder that asks for a helper close to its wrap-up line: the helper's cap is what is left below the line, or the ask is refused there when that is less than one call; the reserve is whole at the wrap-up and the lines add up", async () => {
    const seenBranches: string[] = [];
    for (const budget of [290_000, 304_000]) {
      const w = await composeWithRolePlayer({ FORERUNNER_BENCH_LONG: TITLE });
      rt = w.rt;
      homes.push(dirname(w.rt.dirs.data));
      const { client } = w;
      const agentId = (await client.agents())[0]?.id ?? "";
      const project = await client.createProject({ name: "Sums", goal: "A sum module with tests" });
      const workspace = projectWorkspaceDir(w.rt.data.assets.projectsRoot, project.id);
      mkdirSync(join(workspace, "src"), { recursive: true });
      writeFileSync(join(workspace, "src", "sum.js"), SUM_JS);
      // The coder's run as the app reports it: its line, then each call's cost and its ask.
      const run = { cap: 0, line: 0, reserve: 0, spent: 0, costs: [] as number[] };
      let spentAtAsk: number | null = null;
      w.rt.events.on("run", (e: { taskId: string; ev: Record<string, unknown> }) => {
        if (e.ev.type === "budget_line" && run.cap === 0) {
          run.cap = e.ev.capUsdMicro as number;
          run.line = e.ev.lineUsdMicro as number;
          run.reserve = e.ev.reserveUsdMicro as number;
        }
        if (e.ev.type === "model_call_end") {
          run.spent += e.ev.costUsdMicro as number;
          run.costs.push(e.ev.costUsdMicro as number);
        }
        if (e.ev.type === "tool_call" && e.ev.name === "ask_helper" && spentAtAsk === null)
          spentAtAsk = run.spent;
      });
      // The stand-in asks for a helper (once) at the first coder call after which, as its last
      // calls grew, a quarter of what is left would reach past the line.
      w.bench.helper = [];
      const inner = w.provider.stream.bind(w.provider);
      w.provider.stream = (req) => {
        if (isCoderCall(req) && run.line > 0 && (w.bench.helper ?? []).length === 0) {
          const last = run.costs.at(-1) ?? 0;
          const next = last + (last - (run.costs.at(-2) ?? last));
          const below = run.line - run.spent - next;
          if (below < Math.floor(0.25 * (run.cap - run.spent - next))) w.bench.helper = [TITLE];
        }
        return inner(req);
      };
      const created = await client.createTask(project.id, {
        title: TITLE,
        outcome: OUTCOME,
        riskTier: 1,
        specialist: "coder",
        budgetUsdMicro: budget,
      });
      const sessionId = await runToEnd(client, agentId, project.id);
      const { task, runs, events, session } = await moneyAddsUp(
        { rt: w.rt, client, projectId: project.id },
        sessionId,
        created.id,
      );
      const at = spentAtAsk as number | null;
      if (at === null) throw new Error(`USD ${budget / 1e6}: the coder never asked for a helper`);
      const belowLine = run.line - at;
      const share = Math.floor(0.25 * (run.cap - at));
      // Where it asked, its share alone reaches past its line: the line decides the room.
      expect(belowLine, `USD ${budget / 1e6}`).toBeGreaterThanOrEqual(0);
      expect(share, `USD ${budget / 1e6}`).toBeGreaterThan(belowLine);
      // The session's work budget is far from binding (CHF 5).
      expect(session.budgetCap.usdMicro).toBeGreaterThan(10 * share);
      const parent = runs.find((r) => r.specialist === "coder" && !r.parent_run_id);
      if (!parent) throw new Error("no coder run");
      const helpers = runs.filter((r) => r.parent_run_id === parent.id);
      const started = events.filter((e) => e.type === "helper.started");
      const refused = events.filter((e) => e.type === "helper.refused");
      if (helpers.length > 0) {
        seenBranches.push("started");
        // The helper may spend exactly what is left below the line: never its share.
        expect(helpers).toHaveLength(1);
        expect(refused).toEqual([]);
        const cap = (started[0]?.payload as { capUsdMicro?: number } | undefined)?.capUsdMicro;
        expect(cap, `USD ${budget / 1e6}`).toBe(belowLine);
        const h = helpers[0];
        if (!h) throw new Error("no helper row");
        expect(h.cost_usd_micro).toBeLessThanOrEqual(belowLine);
        // The coder with its helper is at or below its line when it hears its wrap-up.
        expect(at + h.cost_usd_micro).toBeLessThanOrEqual(run.line);
        // The person reads that cap, in CHF at the session's rate.
        const rate = session.spent.chfMicro / session.spent.usdMicro;
        const shown = formatChf(Math.round(belowLine * rate));
        // A01: under a centime, "less than CHF 0.01" without "up to".
        expect(started[0]?.text).toContain(
          `; it may spend ${shown === "CHF 0.00" ? "less than CHF 0.01" : `up to ${shown}`} of this task's budget.`,
        );
      } else {
        seenBranches.push("refused");
        // Less than one helper call below the line: refused there, for that reason, and nothing
        // started or was spent for it.
        expect(started).toEqual([]);
        expect(refused.map((e) => [e.audience, e.text, e.cost.usdMicro])).toEqual([
          [
            "person",
            "The coder asked for a helper, but its budget has no room for one; it goes on without one.",
            0,
          ],
        ]);
        const told = w.specialistCalls
          .filter(isCoderCall)
          .flatMap((req) => pastToolCalls(req.messages))
          .filter((c) => c.name === "ask_helper")
          .map((c) => c.result);
        expect(told.at(-1)).toBe(
          "helper_no_room: your run is close to its wrap-up line: a helper would leave it less than the reserve it keeps to finish",
        );
      }
      // The coder heard its wrap-up with its reserve whole, and the task stayed in its budget.
      const wrapped = events.find((e) => e.type === "task.finished");
      expect(wrapped?.text).toMatch(/paused before its budget of CHF [\d.]+ ran out/);
      const helperSpend = helpers.reduce((n, h) => n + h.cost_usd_micro, 0);
      expect(parent.cost_usd_micro + helperSpend).toBeLessThanOrEqual(run.cap);
      expect(task.actual.usdMicro).toBeLessThanOrEqual(budget);
      expect(run.reserve).toBeGreaterThan(0);
      await settleSessions(w.rt);
      await w.rt.close();
      rt = undefined;
    }
    // One budget had room for one helper call below the line, the other did not.
    expect(seenBranches).toEqual(["started", "refused"]);
  }, 120_000);

  /**
   * fixup3 of helpers-visible (item E, the critic together; the owner's rule of 2026-11-16: a
   * task's figure is its work, its helpers and its reviews): a coder task with a budget of
   * USD 0.045 whose coder hands its test to a helper and finishes. Its review runs inside that
   * budget: the critic's review is booked to the task, and the task's figure is its coder's run,
   * its helper's run and the critic's review, at or below USD 0.045, read through the UI's client.
   * USD 0.045 since F7 (U-103), USD 0.04 before: the reserve kept to finish is now at least two
   * steps at the run's size, so at USD 0.04 the coder hears its wrap-up before its last step
   * (17,235 spent, a step of 8,280: past the line at 23,440, below the old one at 25,708).
   */
  it("a coder task with a budget whose coder has a helper and finishes: its review runs inside the budget, and the task's figure is the coder's run, the helper's and the critic's review together, at or below the budget", async () => {
    const w = await composeWithRolePlayer({ FORERUNNER_BENCH_HELPER: TITLE });
    rt = w.rt;
    homes.push(dirname(w.rt.dirs.data));
    const { client } = w;
    const agentId = (await client.agents())[0]?.id ?? "";
    const project = await client.createProject({ name: "Sums", goal: "A sum module with tests" });
    const workspace = projectWorkspaceDir(w.rt.data.assets.projectsRoot, project.id);
    mkdirSync(join(workspace, "src"), { recursive: true });
    writeFileSync(join(workspace, "src", "sum.js"), SUM_JS);
    const budget = 45_000;
    const created = await client.createTask(project.id, {
      title: TITLE,
      outcome: OUTCOME,
      riskTier: 1,
      specialist: "coder",
      budgetUsdMicro: budget,
    });
    const sessionId = await runToEnd(client, agentId, project.id);
    const { task, runs, events, session } = await moneyAddsUp(
      { rt: w.rt, client, projectId: project.id },
      sessionId,
      created.id,
    );
    // The task was done and reviewed, its review accepted.
    expect(task.status).toBe("done");
    const parent = runs.find((r) => r.specialist === "coder" && !r.parent_run_id);
    if (!parent) throw new Error("no coder run");
    const helpers = runs.filter((r) => r.parent_run_id === parent.id);
    const reviews = runs.filter((r) => r.specialist === "critic");
    expect(helpers).toHaveLength(1);
    expect(reviews.length).toBeGreaterThanOrEqual(1);
    expect(events.filter((e) => e.type === "critic.verdict").map((e) => e.audience)).toContain(
      "person",
    );
    // Every run of the task is one of the three, and the task's figure is the three together.
    expect(runs).toHaveLength(1 + helpers.length + reviews.length);
    const sum = (rows: { cost_usd_micro: number }[]) =>
      rows.reduce((n, r) => n + r.cost_usd_micro, 0);
    const work = parent.cost_usd_micro;
    const helped = sum(helpers);
    const reviewed = sum(reviews);
    expect(helped).toBeGreaterThan(0);
    expect(reviewed).toBeGreaterThan(0);
    expect(task.actual.usdMicro).toBe(work + helped + reviewed);
    // ... at or below the task's budget: the review ran in what the work and its helper left.
    expect(task.budget?.usdMicro).toBe(budget);
    expect(task.actual.usdMicro).toBeLessThanOrEqual(budget);
    expect(reviewed).toBeLessThanOrEqual(budget - work - helped);
    // The drawer's rows say the same three, each once, and the session spent them all.
    const drawer = await client.task(created.id);
    expect(drawer.runs.reduce((n, r) => n + r.cost.usdMicro, 0)).toBe(task.actual.usdMicro);
    expect(session.spent.usdMicro).toBe(task.actual.usdMicro);
  }, 120_000);

  it("helpers not offered (the daemon composed with helpers off): no line in the Start dialog or on the plan card, no helper runs", async () => {
    const w = await world(false);
    const { client } = w;
    const created = await client.createTask(w.projectId, {
      title: TITLE,
      outcome: OUTCOME,
      riskTier: 1,
      specialist: "coder",
    });
    expect((await client.startCheck(w.projectId)).helpers).toEqual([]);
    const sessionId = await runToEnd(client, w.agentId, w.projectId);
    const { runs, events } = await moneyAddsUp(w, sessionId, created.id);
    expect(runs.filter((r) => r.parent_run_id !== null)).toEqual([]);
    expect(events.filter((e) => e.type === HELPER_FINISHED_EVENT)).toEqual([]);
    expect(w.specialistCalls.filter(isHelperCall)).toEqual([]);
    // The coder was never offered ask_helper.
    expect(
      w.specialistCalls.some((req) => (req.tools ?? []).some((t) => t.name === "ask_helper")),
    ).toBe(false);
  }, 120_000);

  it("the plan card says, per specialist of its tasks, who may use helpers, as the Start dialog does", async () => {
    for (const offered of [true, false]) {
      const w = await composeWithRolePlayer(
        { FORERUNNER_BENCH_PLAN: "research" },
        { helpers: { offered } },
      );
      rt = w.rt;
      homes.push(dirname(w.rt.dirs.data));
      const { client } = w;
      const brief =
        "Compare two static site generators and write a page that summarises them for a club website.";
      const project = await client.createProject({
        name: "Club research",
        goal: goalFromBrief(brief),
        brief,
        intake: true,
      });
      await w.rt.intake.inFlight(project.id);
      const me = await client.me();
      const card = (await client.inbox(me.id)).requests.find(
        (r) => r.projectId === project.id && r.status === "open",
      );
      if (!card?.planTasks) throw new Error(`no plan card: ${JSON.stringify(card)}`);
      const specialists = [...new Set(card.planTasks.map((t) => t.specialist))];
      expect(specialists).toEqual(expect.arrayContaining(["researcher", "coder"]));
      // helpers-visible (HL-13): only a specialist whose helpers were measured may use one; the
      // plan's tester reads "Helpers: Off until measured" in Settings and gets no line here.
      expect(specialists).toContain("tester");
      if (offered)
        expect(card.planHelpers).toEqual(
          specialists
            .filter((s) => s !== null && HELPERS_MEASURED.includes(s))
            .map((s) => `The ${s} may use helpers, paid from each task's budget.`),
        );
      else expect(card.planHelpers ?? []).toEqual([]);
      await settleSessions(w.rt);
      await w.rt.close();
      rt = undefined;
    }
  }, 120_000);
});

/**
 * helpers-visible (review of helpers-core): the helper case on a project linked to a repository on
 * the stand-in GitHub (bare repositories behind the memory host, as the bench's --githost serves
 * them), with the daemon composed as it ships (helpers on by default, HL-22). The helper works in
 * its copy of the task's clone: while it runs nothing is pushed to the repository and nothing is
 * written on GitHub, and what the session writes there is what the same session writes with
 * helpers off (`FORERUNNER_HELPERS=0`): the project's own issue and the task's pull request,
 * nothing more, and nothing of the helper's copy on the branch.
 */
describe("a coder's helper on a repository project through the real daemon (review of helpers-core)", () => {
  let rt: RuntimeApp | undefined;
  const homes: string[] = [];
  afterEach(async () => {
    if (rt) {
      await settleSessions(rt);
      await rt.close();
    }
    rt = undefined;
    removeHomes(homes.splice(0));
  });

  /** Every ref of the bare repository with what it points at: what a push would change. */
  const refsOf = (bare: string) =>
    execFileSync(
      "git",
      [`--git-dir=${bare}`, "for-each-ref", "--format=%(refname) %(objectname)"],
      {
        encoding: "utf8",
      },
    );

  /** One session on a fresh repository; what GitHub and the repository held along the way. */
  async function onRepository(daemonEnv: Record<string, string>) {
    const dir = mkdtempSync(join(tmpdir(), "fr-ui-real-helper-repo-"));
    homes.push(dir);
    const bare = join(dir, "sums.git");
    execFileSync("git", ["init", "--quiet", "--bare", "-b", "main", bare]);
    const seed = new GitOps({
      cwd: join(dir, "seed"),
      identity: { name: "Seed", email: "seed@example.test" },
    });
    await seed.clone(bare);
    mkdirSync(join(dir, "seed", "src"), { recursive: true });
    writeFileSync(join(dir, "seed", "src", "sum.js"), SUM_JS);
    await seed.commitAll("seed");
    await seed.push("main");
    const host = new MemoryGitHost("alice");
    await host.createRepo({ owner: "o", name: "sums", private: true, cloneUrl: bare });

    const w = await composeWithRolePlayer(
      { FORERUNNER_BENCH_HELPER: TITLE, FORERUNNER_BENCH_USAGE: `${TITLE}:40000` },
      { gitHost: host },
      daemonEnv,
    );
    rt = w.rt;
    homes.push(dirname(w.rt.dirs.data));
    const { client, provider } = w;
    const project = await client.createProject({
      name: "Sums",
      goal: "A sum module with tests",
      repos: ["o/sums"],
    });
    // What GitHub and the repository hold when the helper's first call arrives, and when the
    // coder's first call after the helper's answer arrives.
    const at: { start?: [string, string]; end?: [string, string] } = {};
    const github = () => JSON.stringify(host.writes);
    const inner = provider.stream.bind(provider);
    provider.stream = (req) => {
      if (isHelperCall(req) && !at.start) at.start = [github(), refsOf(bare)];
      if (
        isCoderCall(req) &&
        !at.end &&
        pastToolCalls(req.messages).some((c) => c.name === "ask_helper" && c.result !== undefined)
      )
        at.end = [github(), refsOf(bare)];
      return inner(req);
    };
    const created = await client.createTask(project.id, {
      title: TITLE,
      outcome: OUTCOME,
      riskTier: 1,
      specialist: "coder",
    });
    const agentId = (await client.agents())[0]?.id ?? "";
    const started = await client.startSession({ agentId, projectId: project.id });
    const sessionId = started.session?.id ?? "";
    expect(sessionId).not.toBe("");
    await eventually(
      async () => !["running", "paused"].includes((await client.session(sessionId)).status),
      "the session to end",
      async () => "",
      90_000,
    );
    const runs = await w.rt.store.run.forTask(created.id);
    const { task } = await client.task(created.id);
    const events = await client.sessionEvents(sessionId);
    const prUrl = task.prUrl ?? "";
    const pr = prUrl
      ? await host.getPullRequest({ owner: "o", name: "sums" }, Number(prUrl.split("/").at(-1)))
      : null;
    const onBranch = pr
      ? execFileSync(
          "git",
          [`--git-dir=${bare}`, "ls-tree", "-r", "--name-only", `refs/heads/${pr.head.ref}`],
          { encoding: "utf8" },
        )
          .split("\n")
          .filter(Boolean)
      : [];
    // GitHub's writes as kinds: the issue and pull request numbers and branch names differ
    // between two sessions, the kinds of write and what they were on do not.
    const writes = host.writes.map((x) => `${x.repo} ${x.op}`);
    const branches = refsOf(bare)
      .split("\n")
      .filter(Boolean)
      .map((l) =>
        (l.split(" ")[0] as string).replace(/^refs\/heads\/fr\/.*$/, "refs/heads/fr/<task>"),
      );
    await settleSessions(w.rt);
    await w.rt.close();
    rt = undefined;
    return { at, runs, task, events, onBranch, writes, branches };
  }

  it("while the helper runs nothing is pushed or written on GitHub; afterwards GitHub holds what the same session writes with helpers off, and the task's branch holds nothing of the helper's copy", async () => {
    const on = await onRepository({});
    // The helper ran, inside the coder's run, and ended.
    const helper = on.runs.find((r) => r.specialist === "coder-helper");
    expect(helper?.outcome).toBe("completed");
    expect(on.events.filter((e) => e.type === HELPER_FINISHED_EVENT)).toHaveLength(1);
    // While it ran: not one write on GitHub, not one ref of the repository moved.
    expect(on.at.start).toBeDefined();
    expect(on.at.end).toEqual(on.at.start);
    expect(on.task.status).toBe("done");
    expect(on.task.prUrl ?? "").toMatch(/^memory:\/\/o\/sums\/pull\/\d+$/);
    // Nothing of the helper's copy or its git data reached the task's branch.
    expect(on.onBranch).toContain("src/sum.js");
    expect(
      on.onBranch.filter((f) => /(^|\/)helpers?(-git)?\//.test(f) || f === "HACKED.md"),
    ).toEqual([]);

    // The same session with helpers off: the same writes on GitHub, the same branches.
    const off = await onRepository({ FORERUNNER_HELPERS: "0" });
    expect(off.runs.filter((r) => r.parent_run_id !== null)).toEqual([]);
    expect(off.task.status).toBe("done");
    expect(on.writes).toEqual(off.writes);
    expect(on.branches).toEqual(off.branches);
  }, 240_000);
});
