import {
  FakeProvider,
  messagesApiStandIn,
  type ScriptedReply,
  standInFetch,
} from "@forerunner/testenv";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { LoopAgentDriver, type RunEvent, WRAP_UP_MARK, wrapUpText } from "../src/agent/loop.ts";
import { ToolRegistry, type ToolSpec } from "../src/agent/tools.ts";
import { AnthropicMessagesProvider } from "../src/provider/anthropic.ts";
import type { ModelRequest } from "../src/provider/types.ts";
import { pricingFor } from "../src/wiring/billing-ports.ts";
import { budget, harness, issue } from "./helpers.ts";

/**
 * F7 (task Q of the real project, 2026-12-12): a researcher with a CHF 0.48 task budget, CHF 0.11
 * kept for its review, so a run cap of CHF 0.36 (about USD 0.45). It searched, read about twenty
 * pages and its context grew to about 77,000 tokens; the call that dropped the search offer was
 * also its wrap-up, read nothing from the cache and wrote the whole context again (USD 0.20,
 * twice its reserve), and the run stopped at its budget before it wrote its file. Here the same
 * shape through the real loop, the Messages API stand-in and the prompt-cache stand-in, priced
 * at claude-sonnet-5-5: search offered, four pages a step, a step with two searches just before
 * the offer has to go.
 */

const KEY = ["sk-ant-api03-", "research-q-", "7".repeat(40)].join(""); // not-a-secret
const MODEL = "claude-sonnet-5-5";
const PRICING = pricingFor(MODEL);
const FILE = "docs/calendar-research.md";
/** The run cap of task Q: CHF 0.36 of a CHF 0.48 task, about USD 0.45. */
const RUN_CAP = 450_000;
/** Searches per offered call, in order (then 2): the fourth call searches twice. */
const SEARCH_PLAN = [1, 0, 0, 2];
/** A search's results as the stand-in bills them: well inside the worst case the loop counts. */
const RESULT_TOKENS = 20_000;

/** One page of a specification, about 4,000 tokens, its own words so nothing folds it away. */
const pageText = (url: string) =>
  Array.from(
    { length: 260 },
    (_, i) => `${url} line ${i}: DTSTART, RRULE and VTIMEZONE notes for calendar files.`,
  )
    .join("\n")
    .slice(0, 15_800);

const textOf = (r: ModelRequest) => JSON.stringify(r.messages);
const pagesRead = (r: ModelRequest) => (textOf(r).match(/line 0: DTSTART/g) ?? []).length;

interface CallRow {
  call: number;
  search: boolean;
  estimate: number;
  bill: number;
  cacheRead: number;
  cacheWrite: number;
  spentBefore: number;
  wrapUp: boolean;
  pages: number;
}

async function qRun(opts: { finishStep: boolean }) {
  const h = harness();
  let n = 0;
  let offeredBefore = 0;
  const readCalls = (k: number) =>
    Array.from({ length: k }, () => ({
      name: "web_fetch",
      input: { url: `https://spec${++n}.example.com/calendar` },
    }));
  const replies: ScriptedReply[] = [
    {
      when: (r) => textOf(r).includes(`wrote ${FILE}`),
      reply: {
        text: `Wrote ${FILE}.\n\nWhere I stopped: the file names what Google Calendar and the iPhone need.\n\nLeft to do: nothing`,
        usage: { output_tokens: 200 },
      },
      times: Number.POSITIVE_INFINITY,
    },
    // Told to wrap up, it first finishes the step it was on (one more page), as the researcher
    // of task Q did.
    {
      when: (r) =>
        opts.finishStep &&
        textOf(r).includes(WRAP_UP_MARK) &&
        !textOf(r).includes("finishing the step"),
      reply: {
        text: "finishing the step I was on",
        toolCalls: [{ name: "web_fetch", input: { url: "https://last.example.com/calendar" } }],
        usage: { output_tokens: 300 },
      },
      times: 1,
    },
    {
      when: (r) => textOf(r).includes(WRAP_UP_MARK),
      reply: {
        text: "Writing the answer now.",
        toolCalls: [{ name: "write_file", input: { path: FILE, content: "x".repeat(8_000) } }],
        usage: { output_tokens: 2_600 },
      },
      times: Number.POSITIVE_INFINITY,
    },
    {
      when: (r) => {
        if (!r.webSearch) return false;
        offeredBefore = (textOf(r).match(/Searching, then reading/g) ?? []).length;
        return true;
      },
      get reply() {
        const k = SEARCH_PLAN[offeredBefore] ?? 2;
        return {
          text: "Searching, then reading what it found.",
          searches: Array.from({ length: k }, (_, i) => ({ query: `ics file ${i}`, results: [] })),
          get toolCalls() {
            return readCalls(4);
          },
          usage: { output_tokens: 300 },
        };
      },
      times: Number.POSITIVE_INFINITY,
    },
    {
      get reply() {
        return {
          text: "Reading more pages.",
          toolCalls: readCalls(4),
          usage: { output_tokens: 300 },
        };
      },
      times: Number.POSITIVE_INFINITY,
    },
  ];
  const model = new FakeProvider({
    replies,
    latency: "none",
    clock: h.clock,
    onNoMatch: "throw",
    promptCache: true,
  });
  const standIn = messagesApiStandIn({
    model,
    clock: h.clock,
    search: { resultTokens: RESULT_TOKENS },
  });
  const written: string[] = [];
  const page: ToolSpec<{ url: string }> = {
    name: "web_fetch",
    description: "read one web page",
    schema: z.object({ url: z.string() }),
    actionClass: "read",
    risk: "low",
    async execute(input) {
      await h.clock.advance(2_000);
      return { content: pageText(input.url) };
    },
  };
  const write: ToolSpec<{ path: string; content: string }> = {
    name: "write_file",
    description: "write a file",
    schema: z.object({ path: z.string(), content: z.string() }),
    actionClass: "routine_reversible",
    risk: "low",
    async execute(input) {
      written.push(input.path);
      return { content: `wrote ${input.path}` };
    },
  };
  const events: RunEvent[] = [];
  const res = await new LoopAgentDriver({ hooks: h.hooks, kill: h.kill, clock: h.clock }).run({
    token: issue(h, {
      allowedTools: ["web_fetch", "web_search", "write_file"],
      budgetUsdMicro: RUN_CAP,
      taskId: "task-q",
    }),
    budget: budget("sess-1", 10_000_000, h.clock),
    provider: new AnthropicMessagesProvider({
      apiKey: KEY,
      fetch: standInFetch(standIn),
      maxRetries: 0,
      clock: h.clock,
    }),
    model: MODEL,
    billingSourceId: "bs",
    system: "You are the researcher. Read the sources, then write the answer file. ".repeat(40),
    messages: [
      {
        role: "user",
        content: `Find what Google Calendar and the iPhone need from a calendar file; write ${FILE}.`,
      },
    ],
    tools: new ToolRegistry().register(page).register(write),
    pricing: PRICING,
    timeoutMs: 3_600_000,
    wrapUp: wrapUpText,
    webSearch: { limit: 10 },
    onEvent: (ev) => events.push(ev),
  });
  const calls = standIn.requests.filter((r) => r.path === "/v1/messages" && r.status === 200);
  const rows: CallRow[] = [];
  let spent = 0;
  let est = 0;
  let wrapNext = false;
  for (const e of events) {
    if (e.type === "wrap_up_sent") wrapNext = true;
    if (e.type === "model_call_start") est = e.estimateUsdMicro;
    if (e.type === "model_call_end") {
      const i = rows.length;
      rows.push({
        call: i + 1,
        search: !!calls[i]?.webSearch,
        estimate: est,
        bill: e.costUsdMicro,
        cacheRead: e.usage.cache_read_input_tokens,
        cacheWrite: e.usage.cache_creation_input_tokens,
        spentBefore: spent,
        wrapUp: wrapNext,
        pages: model.calls[i] ? pagesRead(model.calls[i].request as ModelRequest) : 0,
      });
      wrapNext = false;
      spent += e.costUsdMicro;
    }
  }
  return { res, events, rows, written, spent };
}

describe("F7: a research run whose context grew still has the money to wrap up and write", () => {
  it.each([
    { finishStep: true, name: "finishes the step it was on, then writes" },
    { finishStep: false, name: "writes at once" },
  ])(
    "task Q's shape, the researcher $name: every price honest, the file written within the cap",
    async ({ finishStep }) => {
      const { res, rows, written, spent, events } = await qRun({ finishStep });
      // The run searched and read pages before it wrapped up, as task Q did.
      expect(rows[0]?.search).toBe(true);
      expect(Math.max(...rows.map((r) => r.pages))).toBeGreaterThanOrEqual(8);
      // Every call's price is honest: none was billed more than the worst case it was checked at,
      // the call that drops the search offer (and voids the cached conversation) included.
      const under = rows.filter((r) => r.bill > r.estimate);
      expect(under, JSON.stringify(rows)).toEqual([]);
      // The call that drops the search offer is never the wrap-up.
      const drop = rows.findIndex((r, i) => i > 0 && !r.search && rows[i - 1]?.search);
      if (drop >= 0) expect(rows[drop]?.wrapUp, JSON.stringify(rows)).toBe(false);
      // The wrap-up came early enough: the run wrote its file and finished, within its cap.
      expect(events.some((e) => e.type === "wrap_up_sent")).toBe(true);
      expect(res.outcome, JSON.stringify({ error: res.error, rows })).toBe("completed");
      expect(written).toEqual([FILE]);
      expect(spent).toBeLessThanOrEqual(RUN_CAP);
    },
  );
});
