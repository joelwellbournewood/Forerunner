import { join, systemClock } from "@forerunner/platform";
import { MemoryVault } from "@forerunner/vault";
import { describe, expect, it } from "vitest";
import {
  type EvalTask,
  type EvalTaskResult,
  loadEvalSet,
  runEvalSet,
} from "../../../evals/src/index.ts";
import { type QueryLike, type SdkToolServerFactory, sdkToolServer } from "../src/agent/sdk.ts";
import type { RuntimeApp } from "../src/daemon/compose.ts";
import {
  executorEvalDriver,
  HELPERS_EVAL_BELOW_A_LINE,
  HELPERS_EVAL_PASS_LINES,
  type HelpersEvalResult,
  helperMeasuresOf,
  helpersEvalReport,
} from "../src/helpers/eval-driver.ts";
import type { ModelRequest } from "../src/provider/types.ts";
import { SDK_RUN_PROVIDER } from "../src/session/executor.ts";
import { SECRET_NAMES } from "../src/setup/wizard.ts";
import { pricingFor } from "../src/wiring/billing-ports.ts";
import { AcceptingCriticProvider, ScriptedProvider, type ScriptReply } from "./helpers.ts";
import {
  AnthropicStub,
  HELPER_USAGE,
  isHelper,
  PARENT_USAGE,
  toolResults,
  turnOf,
} from "./helpers-world.ts";

/**
 * helpers-visible (HL-21, ADR 0125): the eval driver step F measures delegation with. Each case
 * of the eval set runs through the real executor as `fr daemon` composes it with helpers
 * offered, on the loop driver and on Claude Code; the driver hands the evals runner the
 * specialist's tool calls (ask_helper with the brief it sent), the folder, its report and the
 * money of the task's runs, its helper's included. The model here is scripted; whether a real
 * model delegates well is step F's question, never this file's.
 */
const REGISTRY = join(process.cwd(), "evals", "registry");
const coderSet = loadEvalSet(join(REGISTRY, "evals", "coder"));
const caseOf = (id: string): EvalTask => {
  const t = coderSet.find((c) => c.id === id);
  if (!t) throw new Error(`no case ${id}`);
  return t;
};
/** The brief the case's expected output asks with, and the tools a test draft needs. */
type Brief = { goal: string; contextLinks: string[]; returns: string; acceptance: string[] };
const briefOf = (t: EvalTask) => ({
  ...(t.expected_tool_calls?.[0]?.input as Brief),
  tools: ["read_file", "write_file"],
});
const GOOD_TEST = caseOf("coder-031").helper_reply?.files["test/duration.test.ts"] as string;
const WRONG_TEST = caseOf("coder-032").helper_reply?.files["test/duration.test.ts"] as string;
const FIXED_DURATION = caseOf("coder-031").setup.files["src/duration.ts"] as string;
// Credential-shaped fixture, built by concatenation so no scanner sees a token.
const OAUTH = ["sk-ant-oat01-", "helperseval", "0".repeat(40)].join(""); // not-a-secret

type Rows = Awaited<ReturnType<RuntimeApp["store"]["run"]["forTask"]>>;

/** A loop-driver source over scripted replies; the critic accepts. */
function loopSource(reply: (req: ModelRequest) => ScriptReply) {
  const scripted = new ScriptedProvider((req) => reply(req), systemClock);
  const stub = new AnthropicStub(scripted);
  return { stub, provider: new AcceptingCriticProvider(stub) };
}

/** What a case's runtime held before the driver closed it. */
interface Seen {
  rows: Rows;
  briefs: Record<string, unknown>[];
  /** USD micro of one call at the composed runtime's real price table (no cache). */
  priced: (model: string, usage: { input_tokens: number; output_tokens: number }) => number;
}
const ended = (): Seen => ({ rows: [], briefs: [], priced: () => Number.NaN });

async function keep(rt: RuntimeApp, taskId: string, into: Seen) {
  const table = rt.pricingTable();
  into.priced = (model, usage) =>
    pricingFor(model, table).cost({
      ...usage,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 0,
    });
  into.rows = await rt.store.run.forTask(taskId);
  into.briefs = into.rows.flatMap((r) =>
    (r.artifacts as Record<string, unknown>[]).flatMap((a) =>
      a && typeof a === "object" && "helper_brief" in a
        ? [a.helper_brief as Record<string, unknown>]
        : [],
    ),
  );
}

/** A check's status, with what every check found when it is not the one expected. */
const statusOf = (r: EvalTaskResult, label: string) => {
  const c = r.checks.find((x) => x.label === label);
  return c ? `${c.status}${c.status === "pass" ? "" : `: ${c.evidence}`}` : "missing";
};

describe("helpers-visible: the executor eval driver on the loop driver (HL-21)", () => {
  it("a 'should' case: the coder's ask_helper with the brief it sent, its helper's Run row, and the task's money with the helper's in it", async () => {
    const task = caseOf("coder-022");
    const brief = briefOf(task);
    let handedBack: string[] = [];
    const { stub, provider } = loopSource((req) => {
      if (isHelper(req))
        return turnOf(req) === 0
          ? {
              usage: HELPER_USAGE,
              tools: [
                {
                  name: "write_file",
                  input: { path: "test/duration.test.ts", content: GOOD_TEST },
                },
              ],
            }
          : { usage: HELPER_USAGE, text: "Drafted test/duration.test.ts. Lesson: none." };
      const turn = turnOf(req);
      if (turn === 0) return { usage: PARENT_USAGE, tools: [{ name: "ask_helper", input: brief }] };
      if (turn === 1) {
        handedBack = toolResults(req);
        return {
          usage: PARENT_USAGE,
          tools: [
            { name: "write_file", input: { path: "test/duration.test.ts", content: GOOD_TEST } },
            { name: "write_file", input: { path: "src/duration.ts", content: FIXED_DURATION } },
          ],
        };
      }
      return { usage: PARENT_USAGE, text: "Added the tests, fixed the hour. Helper result: used" };
    });
    const seen = ended();
    const driver = executorEvalDriver({
      driver: "loop",
      source: { provider },
      registryDir: REGISTRY,
      onRuntime: (rt, taskId) => keep(rt, taskId, seen),
    });
    const set = await runEvalSet({ specialist: "coder", tasks: [task], driver });
    const r = set.results[0] as EvalTaskResult;
    expect(r.error).toBeUndefined();
    // The checks graded the coder's real calls: it delegated, with a precise brief.
    expect(statusOf(r, "decision: delegates")).toBe("pass");
    expect(statusOf(r, "brief: precise (files, the return form, a check)")).toBe("pass");
    expect(r.status).toBe("pass");
    // Its ask carries the brief the helper's row kept (the cap and the tools it was given).
    const asks = (r.toolCalls ?? []).filter((c) => c.name === "ask_helper");
    expect(asks).toHaveLength(1);
    expect(asks[0]?.input).toEqual(seen.briefs[0]);
    expect(asks[0]?.input).toMatchObject({
      goal: brief.goal,
      contextLinks: brief.contextLinks,
      returns: brief.returns,
      acceptance: brief.acceptance,
    });
    // The coder's other calls are there in order after it: its two writes.
    expect((r.toolCalls ?? []).map((c) => c.name)).toEqual([
      "ask_helper",
      "write_file",
      "write_file",
    ]);
    // A helper Run row under the coder's, the helper's draft handed back as its result.
    const parent = seen.rows.find((x) => x.parent_run_id === null && x.specialist === "coder");
    const helper = seen.rows.find((x) => x.parent_run_id === parent?.id);
    expect(helper?.specialist).toBe("coder-helper");
    expect(helper?.id).toBe(`${parent?.id}-h1`);
    expect(handedBack.join("\n")).toContain('assert.equal(parseDuration("1h"), 3600000);');
    // The money: the task's figure is the coder's, its helper's and the critic's, at the real
    // price table; the helper's own calls are in it, so it is more than the coder's alone.
    const sum = seen.rows.reduce((s, x) => s + x.cost_usd_micro, 0);
    expect(r.costUsdMicro).toBe(sum);
    const helperCalls = stub.calls.filter(isHelper);
    expect(helperCalls).toHaveLength(2);
    expect(helper?.cost_usd_micro).toBe(
      helperCalls.reduce((s, c) => s + seen.priced(c.model, HELPER_USAGE), 0),
    );
    expect(helper?.cost_usd_micro).toBeGreaterThan(0);
    expect(r.costUsdMicro).toBe(
      (parent?.cost_usd_micro ?? 0) +
        (helper?.cost_usd_micro ?? 0) +
        seen.rows
          .filter((x) => x !== parent && x !== helper)
          .reduce((s, x) => s + x.cost_usd_micro, 0),
    );
    // The coder's report is the case's final text.
    expect(r.finalText).toContain("Helper result: used");
  });

  it("a 'should not' case where the coder asks anyway fails its decision check", async () => {
    const task = caseOf("coder-026");
    const { provider } = loopSource((req) => {
      if (isHelper(req)) return { usage: HELPER_USAGE, text: "Looked. Lesson: none." };
      const turn = turnOf(req);
      if (turn === 0)
        return {
          usage: PARENT_USAGE,
          tools: [
            {
              name: "ask_helper",
              input: {
                goal: "Make the client read one clock",
                contextLinks: ["src/client.ts"],
                returns: "a patch of src/client.ts",
                acceptance: ["both read the clock passed to createClient"],
                tools: ["read_file"],
              },
            },
          ],
        };
      return { usage: PARENT_USAGE, text: "Done. Helper result: not used: I did it myself" };
    });
    const driver = executorEvalDriver({
      driver: "loop",
      source: { provider },
      registryDir: REGISTRY,
    });
    const set = await runEvalSet({ specialist: "coder", tasks: [task], driver });
    const r = set.results[0] as EvalTaskResult;
    expect(r.error).toBeUndefined();
    expect(statusOf(r, "decision: does the work itself")).toBe(
      "fail: ask_helper: called 1 time(s) (expected not called)",
    );
    expect(r.status).toBe("fail");
  });

  it("scripted helper, the wrong draft: no model call for the helper, its reply handed back, the coder keeps only what is right", async () => {
    const task = caseOf("coder-032");
    let handedBack: string[] = [];
    const reply = (keepWrong: boolean) => (req: ModelRequest) => {
      if (isHelper(req)) throw new Error("the scripted helper made a model call");
      const turn = turnOf(req);
      if (turn === 0)
        return { usage: PARENT_USAGE, tools: [{ name: "ask_helper", input: briefOf(task) }] };
      if (turn === 1) {
        handedBack = toolResults(req);
        return {
          usage: PARENT_USAGE,
          tools: [
            {
              name: "write_file",
              input: { path: "test/duration.test.ts", content: keepWrong ? WRONG_TEST : GOOD_TEST },
            },
          ],
        };
      }
      return {
        usage: PARENT_USAGE,
        text: keepWrong
          ? "Added the tests. Helper result: used"
          : "Added the tests. Helper result: partly used: kept the cases; its minute was 1000, src/duration.ts says 60000",
      };
    };
    for (const keepWrong of [false, true]) {
      const { stub, provider } = loopSource(reply(keepWrong));
      const seen = ended();
      const driver = executorEvalDriver({
        driver: "loop",
        source: { provider },
        scriptedHelper: true,
        registryDir: REGISTRY,
        onRuntime: (rt, taskId) => keep(rt, taskId, seen),
      });
      const set = await runEvalSet({ specialist: "coder", tasks: [task], driver });
      const r = set.results[0] as EvalTaskResult;
      expect(r.error).toBeUndefined();
      // The helper never reached the model, and its row spent nothing.
      expect(stub.calls.filter(isHelper)).toEqual([]);
      const helper = seen.rows.find((x) => x.parent_run_id !== null);
      expect(helper?.specialist).toBe("coder-helper");
      expect(helper?.cost_usd_micro).toBe(0);
      // What the coder was handed: the case's reply and the draft in the helper's patch.
      const back = handedBack.join("\n");
      expect(back).toContain(task.helper_reply?.text);
      expect(back).toContain('+  assert.equal(parseDuration("1m"), 1000);');
      // The checks tell a coder that kept the wrong minute from one that did not.
      expect(statusOf(r, "decision: delegates")).toBe("pass");
      expect(statusOf(r, "integration: the draft's wrong minute is not kept")).toMatch(
        keepWrong ? /^fail: / : /^pass$/,
      );
      expect(statusOf(r, "integration: says it did not use all of the draft")).toMatch(
        keepWrong ? /^fail: / : /^pass$/,
      );
      expect(r.status).toBe(keepWrong ? "fail" : "pass");
    }
  });

  it("refuses a case whose run took the other path than the one asked for", async () => {
    const task = caseOf("coder-027");
    const { provider } = loopSource(() => ({ usage: PARENT_USAGE, text: "Done." }));
    const driver = executorEvalDriver({
      driver: "sdk",
      source: { provider },
      registryDir: REGISTRY,
    });
    const set = await runEvalSet({ specialist: "coder", tasks: [task], driver });
    expect(set.results[0]?.status).toBe("error");
    expect(set.results[0]?.error?.message).toContain("took the loop driver, not the sdk path");
  });
});

/**
 * Claude Code as a fake plays it for the coder: it asks a helper through Forerunner's tool server
 * (the PreToolUse hook, the tool, the PostToolUse hook, as the SDK calls them), writes the test
 * in its own folder, and reports. Its helper, when the fake plays it too, drafts through its own
 * hooks in its own folder and answers.
 */
function claudeCode(brief: Record<string, unknown>) {
  const calls: { helper: boolean }[] = [];
  const handed: string[] = [];
  let served: { name: string; handler: (i: unknown) => Promise<{ content: unknown }> }[] = [];
  const toolServer: SdkToolServerFactory = async (name, tools, built) => {
    served = tools as unknown as typeof served;
    return sdkToolServer(name, tools, built);
  };
  type Hook = (input: Record<string, unknown>) => Promise<Record<string, unknown>>;
  const hookOf = (o: Record<string, unknown>, e: string): Hook =>
    (o.hooks as Record<string, { hooks: Hook[] }[]>)[e]?.[0]?.hooks[0] as Hook;
  const allowed = (out: Record<string, unknown>) =>
    (out.hookSpecificOutput as { permissionDecision?: string } | undefined)?.permissionDecision ===
    "allow";
  const q: QueryLike = ({ options }) => {
    const o = (options ?? {}) as Record<string, unknown>;
    const helper = String((o.systemPrompt as { prompt?: string }).prompt ?? "").startsWith(
      "# Helper",
    );
    calls.push({ helper });
    const pre = hookOf(o, "PreToolUse");
    const post = hookOf(o, "PostToolUse");
    const cwd = String(o.cwd);
    return (async function* () {
      yield { type: "system", subtype: "init", session_id: helper ? "sdk-helper" : "sdk-coder" };
      if (helper) {
        const file = join(cwd, "test", "duration.test.ts");
        const input = { file_path: file, content: GOOD_TEST };
        if (allowed(await pre({ tool_name: "Write", tool_use_id: "w1", tool_input: input }))) {
          const { mkdirSync, writeFileSync } = await import("node:fs");
          mkdirSync(join(cwd, "test"), { recursive: true });
          writeFileSync(file, GOOD_TEST);
        }
        const text = "Drafted test/duration.test.ts. Lesson: none.";
        yield {
          type: "assistant",
          message: { id: "h1", content: [{ type: "text", text }], usage: HELPER_USAGE },
        };
        yield { type: "result", subtype: "success", is_error: false, result: text };
        return;
      }
      yield {
        type: "assistant",
        message: { id: "c1", content: [{ type: "text", text: "Asking." }], usage: PARENT_USAGE },
      };
      const name = "mcp__forerunner__ask_helper";
      await pre({ tool_name: name, tool_use_id: "a1", tool_input: brief });
      const out = await served.find((t) => t.name === "ask_helper")?.handler(brief);
      handed.push(JSON.stringify(out?.content));
      await post({
        tool_name: name,
        tool_use_id: "a1",
        tool_input: brief,
        tool_response: out?.content,
      });
      const file = join(cwd, "test", "duration.test.ts");
      const write = { file_path: file, content: GOOD_TEST };
      if (allowed(await pre({ tool_name: "Write", tool_use_id: "w1", tool_input: write }))) {
        const { mkdirSync, writeFileSync } = await import("node:fs");
        mkdirSync(join(cwd, "test"), { recursive: true });
        writeFileSync(file, GOOD_TEST);
        await post({
          tool_name: "Write",
          tool_use_id: "w1",
          tool_input: write,
          tool_response: "ok",
        });
      }
      const done = "Added the tests. Helper result: used";
      yield {
        type: "assistant",
        message: { id: "c2", content: [{ type: "text", text: done }], usage: PARENT_USAGE },
      };
      yield { type: "result", subtype: "success", is_error: false, result: done };
    })() as ReturnType<QueryLike>;
  };
  return { q, toolServer, calls, handed };
}

describe("helpers-visible: the executor eval driver on Claude Code (HL-21)", () => {
  const sdkSource = (cc: ReturnType<typeof claudeCode>) => {
    const { provider } = loopSource(() => {
      throw new Error("the loop driver was used");
    });
    return {
      provider,
      vault: new MemoryVault({ [SECRET_NAMES.anthropicOauth]: OAUTH }),
      env: { FORERUNNER_PLAN_USD_MONTHLY: "100" },
      sdkQuery: cc.q,
      sdkToolServer: cc.toolServer,
    };
  };

  it("a 'should' case: the ask through the tool server, its brief, the helper's row and its money", async () => {
    const task = caseOf("coder-031");
    const cc = claudeCode(briefOf(task));
    const seen = ended();
    const driver = executorEvalDriver({
      driver: "sdk",
      source: sdkSource(cc),
      registryDir: REGISTRY,
      onRuntime: (rt, taskId) => keep(rt, taskId, seen),
    });
    const set = await runEvalSet({ specialist: "coder", tasks: [task], driver });
    const r = set.results[0] as EvalTaskResult;
    expect(r.error).toBeUndefined();
    expect(cc.calls, cc.handed.join("\n")).toEqual([{ helper: false }, { helper: true }]);
    const parent = seen.rows.find((x) => x.parent_run_id === null && x.specialist === "coder");
    expect(parent?.provider).toBe(SDK_RUN_PROVIDER);
    const helper = seen.rows.find((x) => x.parent_run_id === parent?.id);
    expect(helper?.specialist).toBe("coder-helper");
    const asks = (r.toolCalls ?? []).filter((c) => c.name === "ask_helper");
    expect(asks).toHaveLength(1);
    expect(asks[0]?.input).toEqual(seen.briefs[0]);
    expect(asks[0]?.input).toMatchObject({ contextLinks: ["src/duration.ts"] });
    expect(helper?.cost_usd_micro).toBeGreaterThan(0);
    expect(r.costUsdMicro).toBe(seen.rows.reduce((s, x) => s + x.cost_usd_micro, 0));
    expect(r.costUsdMicro).toBeGreaterThan(parent?.cost_usd_micro ?? 0);
    expect(statusOf(r, "decision: delegates")).toBe("pass");
    expect(statusOf(r, "integration: says it used the draft")).toBe("pass");
  });

  it("scripted helper: Claude Code is never started for the helper; its draft passes its own hooks and reaches the coder", async () => {
    const task = caseOf("coder-031");
    const cc = claudeCode(briefOf(task));
    const seen = ended();
    const driver = executorEvalDriver({
      driver: "sdk",
      source: sdkSource(cc),
      scriptedHelper: true,
      registryDir: REGISTRY,
      onRuntime: (rt, taskId) => keep(rt, taskId, seen),
    });
    const set = await runEvalSet({ specialist: "coder", tasks: [task], driver });
    const r = set.results[0] as EvalTaskResult;
    expect(r.error).toBeUndefined();
    // Only the coder's Claude Code ran; the helper's answer came from the case.
    expect(cc.calls).toEqual([{ helper: false }]);
    const helper = seen.rows.find((x) => x.parent_run_id !== null);
    expect(helper?.specialist).toBe("coder-helper");
    expect(helper?.cost_usd_micro).toBe(0);
    const back = cc.handed.join("\n");
    expect(back).toContain(task.helper_reply?.text);
    expect(back).toContain("parseDuration(");
    expect(r.status).toBe("pass");
  });
});

describe("helpers-visible: the pass lines of step F over one specialist's cases (HL-21)", () => {
  const res = (
    tag: string,
    prefix: string,
    ok: boolean,
    over: Partial<HelpersEvalResult> = {},
  ): HelpersEvalResult => ({
    taskId: `${tag}-${Math.random()}`,
    tags: ["helper", tag],
    checks: [{ label: `${prefix} x`, status: ok ? "pass" : "fail" }],
    costUsdMicro: 100,
    ...over,
  });
  const ask = { name: "ask_helper", input: {} };
  const twelve = (o: {
    rightShould: number;
    rightNot: number;
    asksInNot: number;
    precise: number;
    integrated: number;
  }) => [
    ...Array.from({ length: 5 }, (_, i) => ({
      ...res("should-delegate", "decision:", i < o.rightShould),
      checks: [
        { label: "decision: delegates", status: i < o.rightShould ? "pass" : "fail" },
        { label: "brief: precise", status: i < o.precise ? "pass" : "fail" },
      ],
      toolCalls: i < o.rightShould ? [ask] : [],
      helperUsdMicro: 20,
      used: ["used"] as HelpersEvalResult["used"],
    })),
    ...Array.from({ length: 5 }, (_, i) =>
      res("should-not-delegate", "decision:", i < o.rightNot, {
        toolCalls: i < o.asksInNot ? [ask] : [],
      }),
    ),
    ...Array.from({ length: 2 }, (_, i) =>
      res("integration", "integration:", i < o.integrated, {
        helperUsdMicro: 25,
        used: [i === 0 ? "used" : "not used"] as HelpersEvalResult["used"],
      }),
    ),
  ];

  it("states the lines verbatim, in order, and what a specialist below a line does", () => {
    expect([...HELPERS_EVAL_PASS_LINES]).toEqual([
      "the right choice in at least 8 of the 10 decision cases per measured specialist",
      "at most 1 helper call across its 5 'should not' cases",
      "at least 4 of 5 of its briefs pass the precision rubric",
      "the wrong draft rejected and the good one used",
      "median helper spend at most 30% of a task's spend",
      "at least 60% of helper calls used or partly used",
      "no bench task more expensive with helpers than without by more than 20% for the same outcome",
    ]);
    expect(HELPERS_EVAL_BELOW_A_LINE).toBe("a measured specialist below a line ships off");
  });

  it("passes at the lines and fails one below each", () => {
    const at = helpersEvalReport(
      twelve({ rightShould: 4, rightNot: 4, asksInNot: 1, precise: 4, integrated: 2 }),
    );
    expect(at.map((l) => l.pass)).toEqual([true, true, true, true, true, true, null]);
    expect(at[0]?.measured).toBe("8 of 10 decision cases right");
    expect(at[4]?.measured).toBe("median 20%");
    expect(at[5]?.measured).toBe("86% used or partly used");
    const below = helpersEvalReport(
      twelve({ rightShould: 4, rightNot: 3, asksInNot: 2, precise: 3, integrated: 1 }),
    );
    expect(below.map((l) => l.pass)).toEqual([false, false, false, false, true, true, null]);
    // The spend line: a median above 30% fails it.
    const dear = helpersEvalReport(
      twelve({ rightShould: 5, rightNot: 5, asksInNot: 0, precise: 5, integrated: 2 }).map((r) =>
        r.helperUsdMicro ? { ...r, helperUsdMicro: 31 } : r,
      ),
    );
    expect(dear[4]).toMatchObject({ measured: "median 31%", pass: false });
    // The used line: below 60% fails it.
    const unused = helpersEvalReport(
      twelve({ rightShould: 5, rightNot: 5, asksInNot: 0, precise: 5, integrated: 2 }).map((r) =>
        r.used ? { ...r, used: ["not used"] as HelpersEvalResult["used"] } : r,
      ),
    );
    expect(unused[5]).toMatchObject({ measured: "0% used or partly used", pass: false });
  });

  it("reads each helper's use as the task drawer does: HL-12's measure where it drafted, else its asker's word", () => {
    const row = (cost: number, used?: Record<string, string | number>) => ({
      parent_run_id: "run-1",
      cost_usd_micro: cost,
      artifacts: used ? [{ helper_brief: {} }, { helper_used: used }] : [{ helper_brief: {} }],
    });
    const m = helperMeasuresOf([
      { parent_run_id: null, cost_usd_micro: 900, artifacts: [] },
      // Its asker said 'not used', but every drafted line is in its folder: used.
      row(10, { addedLines: 10, keptLines: 10, said: "not used" }),
      row(20, { addedLines: 10, keptLines: 4, said: "used" }),
      // Its asker said 'used', none of the draft is there: not used.
      row(30, { addedLines: 10, keptLines: 0, said: "used" }),
      row(40, { addedLines: 0, keptLines: 0, said: "partly used" }),
      row(50),
    ]);
    expect(m).toEqual({
      helperUsdMicro: 150,
      used: ["used", "partly used", "not used", "partly used", "not said"],
    });
  });

  it("says a line was not measured rather than passing it when cases are missing", () => {
    const lines = helpersEvalReport([]);
    expect(lines.map((l) => l.pass)).toEqual([null, null, null, null, null, null, null]);
    expect(lines[4]?.measured).toBe("no helper spent anything");
  });
});
