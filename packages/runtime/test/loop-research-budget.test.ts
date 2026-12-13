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
 *
 * The review of 2026-12-13 found the drop could still fall on the wrap-up where one step adds many
 * pages (it was priced at the size of the call before it, not its own), that no case reached a
 * large context with the offer still standing, and that a pause of more than 4.5 minutes (a slow
 * tool, a helper) made the reserve two uncached steps and the wrap-up came at a fifth of the cap.
 * The cases below cover those: two searches on every offered call with six or eight pages a step
 * at run caps of USD 0.45 to 1.00, and a run with one page read that takes five minutes. The
 * recheck of 2026-12-13 found that searches that find nothing hid the largest step's tool results
 * in the drop's price, and that a first step of many pages can make the drop the wrap-up: cases
 * with searches whose results stay in the conversation cover both.
 */

const KEY = ["sk-ant-api03-", "research-q-", "7".repeat(40)].join(""); // not-a-secret
const MODEL = "claude-sonnet-5-5";
const PRICING = pricingFor(MODEL);
const FILE = "docs/calendar-research.md";
/** The run cap of task Q: CHF 0.36 of a CHF 0.48 task, about USD 0.45. */
const RUN_CAP = 450_000;
/** Searches per offered call, in order (then 2): the fourth call searches twice. */
const SEARCH_PLAN = [1, 0, 0, 2];
/** Pages read in one step (task Q: about four). */
const PAGES_PER_STEP = 4;
/** A search's results as the stand-in bills them: well inside the worst case the loop counts. */
const RESULT_TOKENS = 20_000;
/**
 * A search that finds something (recheck of 2026-12-13): five results of about 7,000 tokens
 * together, billed so by the stand-in and kept in the conversation like a page read.
 */
const HIT_TOKENS = 7_000;
/** The address every search result has, to count the results a call carries. */
const HIT_URL = /https:\/\/found\d\.example\.com\/[^"\\]+/g;

/** Five results for a search, `tokens` tokens together (about four characters a token). */
const hitsFor = (query: string, tokens: number) =>
  Array.from({ length: 5 }, (_, j) => ({
    url: `https://found${j}.example.com/${encodeURIComponent(query)}`,
    title: `${query}: result ${j} on calendar files. `
      .repeat(Math.ceil((tokens * 4) / 5 / 30))
      .slice(0, Math.floor((tokens * 4) / 5)),
  }));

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
const hitsCarried = (r: ModelRequest) => new Set(textOf(r).match(HIT_URL) ?? []).size;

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
  /** Search results the call's conversation carries. */
  hits: number;
}

interface QOptions {
  finishStep: boolean;
  /** The run cap in USD micro-units (default task Q's). */
  cap?: number;
  /** Searches per offered call, in order, then 2. */
  searchPlan?: number[];
  pagesPerStep?: number;
  /** False: web search is not offered at all. */
  search?: boolean;
  /** The page read (counted from 1) that takes five minutes, past the cache's lifetime. */
  slowRead?: number;
  /**
   * Tokens of results each search brings back into the conversation (five results), billed so
   * by the stand-in. Unset: a search finds nothing and is billed `RESULT_TOKENS`.
   */
  hitTokens?: number;
}

async function qRun(opts: QOptions) {
  const cap = opts.cap ?? RUN_CAP;
  const plan = opts.searchPlan ?? SEARCH_PLAN;
  const perStep = opts.pagesPerStep ?? PAGES_PER_STEP;
  const h = harness();
  let n = 0;
  let reads = 0;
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
        const k = plan[offeredBefore] ?? 2;
        return {
          text: "Searching, then reading what it found.",
          searches: Array.from({ length: k }, (_, i) => {
            if (!opts.hitTokens) return { query: `ics file ${i}`, results: [] };
            const query = `ics file ${offeredBefore} ${i}`;
            return { query, results: hitsFor(query, opts.hitTokens) };
          }),
          get toolCalls() {
            return readCalls(perStep);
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
          toolCalls: readCalls(perStep),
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
    search: { resultTokens: opts.hitTokens ?? RESULT_TOKENS },
  });
  const written: string[] = [];
  const page: ToolSpec<{ url: string }> = {
    name: "web_fetch",
    description: "read one web page",
    schema: z.object({ url: z.string() }),
    actionClass: "read",
    risk: "low",
    async execute(input) {
      reads++;
      await h.clock.advance(reads === opts.slowRead ? 300_000 : 2_000);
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
      budgetUsdMicro: cap,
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
    ...(opts.search === false ? {} : { webSearch: { limit: 10 } }),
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
        hits: model.calls[i] ? hitsCarried(model.calls[i].request as ModelRequest) : 0,
      });
      wrapNext = false;
      spent += e.costUsdMicro;
    }
  }
  return { res, events, rows, written, spent };
}

/**
 * What every research run here must show: no call billed above the worst case the caps checked,
 * the search offer dropped on a call that is not the wrap-up and comes before it, and the run
 * finished with its file written within its cap. `dropMayBeWrapUp`: the run whose first step
 * reads many pages, where the drop may be the wrap-up itself; it still never comes after it.
 */
function expectHonestAndWritten(
  q: Awaited<ReturnType<typeof qRun>>,
  cap: number,
  {
    searched = true,
    dropMayBeWrapUp = false,
  }: { searched?: boolean; dropMayBeWrapUp?: boolean } = {},
): void {
  const { res, rows, written, spent, events } = q;
  const seen = JSON.stringify(rows);
  // Every call's price is honest: none was billed more than the worst case it was checked at,
  // the call that drops the search offer (and voids the cached conversation) included.
  expect(
    rows.filter((r) => r.bill > r.estimate),
    seen,
  ).toEqual([]);
  const wrapAt = rows.findIndex((r) => r.wrapUp);
  expect(events.some((e) => e.type === "wrap_up_sent")).toBe(true);
  expect(wrapAt, seen).toBeGreaterThan(0);
  if (searched) {
    // The offer was there at the start and was dropped, on a call before the wrap-up.
    expect(rows[0]?.search, seen).toBe(true);
    const drop = rows.findIndex((r, i) => i > 0 && !r.search && rows[i - 1]?.search);
    expect(drop, seen).toBeGreaterThan(0);
    if (dropMayBeWrapUp) expect(drop, seen).toBeLessThanOrEqual(wrapAt);
    else {
      expect(rows[drop]?.wrapUp, seen).toBe(false);
      expect(drop, seen).toBeLessThan(wrapAt);
    }
  }
  // The wrap-up came early enough: the run wrote its file and finished, within its cap.
  expect(res.outcome, JSON.stringify({ error: res.error, rows })).toBe("completed");
  expect(written).toEqual([FILE]);
  expect(spent).toBeLessThanOrEqual(cap);
}

describe("F7: a research run whose context grew still has the money to wrap up and write", () => {
  it.each([
    { finishStep: true, name: "finishes the step it was on, then writes" },
    { finishStep: false, name: "writes at once" },
  ])(
    "task Q's shape, the researcher $name: every price honest, the file written within the cap",
    async ({ finishStep }) => {
      const q = await qRun({ finishStep });
      // The run searched and read pages before it wrapped up, as task Q did.
      expect(Math.max(...q.rows.map((r) => r.pages))).toBeGreaterThanOrEqual(8);
      expectHonestAndWritten(q, RUN_CAP);
    },
  );

  // Review of 2026-12-13: with two searches on every offered call and six or eight pages a step,
  // the call after the last offered one is far larger than the call that decided the offer, and
  // on the first fix it was both the drop and the wrap-up (USD 0.75: 64,433 tokens written again
  // for USD 0.16 out of the reserve). Larger caps keep the offer while the context grows.
  it.each([
    { cap: 450_000, pagesPerStep: 8, searchPlan: [2], finishStep: true },
    { cap: 450_000, pagesPerStep: 8, searchPlan: [2], finishStep: false },
    { cap: 750_000, pagesPerStep: 8, searchPlan: [2], finishStep: true },
    { cap: 750_000, pagesPerStep: 8, searchPlan: [2], finishStep: false },
    { cap: 1_000_000, pagesPerStep: 6, searchPlan: [2], finishStep: true },
    { cap: 1_000_000, pagesPerStep: 6, searchPlan: [2], finishStep: false },
    { cap: 700_000, pagesPerStep: 4, searchPlan: SEARCH_PLAN, finishStep: true },
    { cap: 700_000, pagesPerStep: 4, searchPlan: SEARCH_PLAN, finishStep: false },
    { cap: 1_000_000, pagesPerStep: 4, searchPlan: SEARCH_PLAN, finishStep: true },
    { cap: 1_000_000, pagesPerStep: 4, searchPlan: SEARCH_PLAN, finishStep: false },
  ])(
    "a run cap of $cap µUSD, $pagesPerStep pages a step, searches $searchPlan (finishes its step first: $finishStep): the drop comes before the wrap-up, the file is written",
    async (o) => {
      expectHonestAndWritten(await qRun(o), o.cap);
    },
  );

  // Recheck of 2026-12-13: the cases above have searches that find nothing, so no search result
  // stays in the conversation, and the 20,000 tokens counted for each search hid a missing term:
  // the drop priced without the tool results of a step as large as the largest so far. Here each
  // search brings back five results (about 7,000 tokens) that stay in the conversation like a
  // page. Without that term, at a run cap of USD 1.30 with eight pages a step the drop fell on the
  // wrap-up: call 5 read nothing from the cache and wrote 127,883 tokens again (USD 0.32). The
  // cap cases above run here too, with their searches finding something.
  it.each([
    { cap: 1_300_000, pagesPerStep: 8, searchPlan: SEARCH_PLAN, finishStep: true },
    { cap: 1_300_000, pagesPerStep: 8, searchPlan: SEARCH_PLAN, finishStep: false },
    { cap: 750_000, pagesPerStep: 8, searchPlan: [2], finishStep: true },
    { cap: 750_000, pagesPerStep: 8, searchPlan: [2], finishStep: false },
    { cap: 1_000_000, pagesPerStep: 6, searchPlan: [2], finishStep: true },
    { cap: 1_000_000, pagesPerStep: 6, searchPlan: [2], finishStep: false },
    { cap: 700_000, pagesPerStep: 4, searchPlan: SEARCH_PLAN, finishStep: true },
    { cap: 700_000, pagesPerStep: 4, searchPlan: SEARCH_PLAN, finishStep: false },
    { cap: 1_000_000, pagesPerStep: 4, searchPlan: SEARCH_PLAN, finishStep: true },
    { cap: 1_000_000, pagesPerStep: 4, searchPlan: SEARCH_PLAN, finishStep: false },
  ])(
    "searches that find something, a run cap of $cap µUSD, $pagesPerStep pages a step, searches $searchPlan (finishes its step first: $finishStep): the drop comes before the wrap-up, no rewrite above its price, the file is written",
    async (o) => {
      const q = await qRun({ ...o, hitTokens: HIT_TOKENS });
      const { rows } = q;
      const seen = JSON.stringify(rows);
      // The search results stayed in the conversation: later calls carry them.
      expect(Math.max(...rows.map((r) => r.hits)), seen).toBeGreaterThanOrEqual(5);
      expectHonestAndWritten(q, o.cap);
      const drop = rows.findIndex((r, i) => i > 0 && !r.search && rows[i - 1]?.search);
      const wrap = rows.findIndex((r) => r.wrapUp);
      expect(drop, seen).not.toBe(wrap);
      // The drop wrote the conversation again, as it was priced (nothing read from the cache),
      // and no call that wrote it again was billed above the worst case it was checked at.
      expect(rows[drop]?.cacheRead, seen).toBe(0);
      expect(
        rows.filter((r, i) => i > 0 && r.cacheRead === 0 && r.bill > r.estimate),
        seen,
      ).toEqual([]);
    },
  );

  // Recheck of 2026-12-13: at the first call no step has been seen, so the drop is priced with no
  // tool results; a first step that reads many pages can then bring the drop and the wrap-up
  // together. At task Q's cap with eight pages a step and searches that find something, call 2
  // was both (32,709 tokens written again). The person's words say so: that step is priced in
  // full, with nothing read from the cache. The run still writes its file within its cap (with
  // the reserve fixed at the first call, as before F7, it stopped at its budget).
  it.each([{ finishStep: true }, { finishStep: false }])(
    "eight pages in the first step at task Q's cap, searches that find something (finishes its step first: $finishStep): the step that drops search is priced in full, at the wrap-up at the latest; the file is written",
    async ({ finishStep }) => {
      const q = await qRun({
        finishStep,
        pagesPerStep: 8,
        searchPlan: [2],
        hitTokens: HIT_TOKENS,
      });
      const { rows } = q;
      const seen = JSON.stringify(rows);
      expectHonestAndWritten(q, RUN_CAP, { dropMayBeWrapUp: true });
      const drop = rows.findIndex((r, i) => i > 0 && !r.search && rows[i - 1]?.search);
      expect(rows[drop]?.cacheRead, seen).toBe(0);
      expect(rows[drop]?.cacheWrite, seen).toBeGreaterThan(30_000);
      expect(rows[drop]?.bill, seen).toBeLessThanOrEqual(rows[drop]?.estimate ?? 0);
    },
  );

  // Review of 2026-12-13: a pause of more than 4.5 minutes between two calls (a slow page, a
  // command, a helper) lets the cache entry expire. That call is priced with nothing cached, as
  // it is billed; the calls after it read the cache again, so the reserve kept to finish is two
  // steps as they read it. Before, the reserve became two uncached steps: the wrap-up came after
  // a fifth of the cap, the reserve was 73% of it.
  it.each([
    { slowRead: 9, finishStep: true },
    { slowRead: 13, finishStep: true },
    { slowRead: 9, finishStep: false },
  ])(
    "a page read that takes five minutes (read $slowRead) leaves the reserve as it was: the wrap-up comes at most one call sooner, every price honest",
    async ({ slowRead, finishStep }) => {
      const quick = await qRun({ finishStep, search: false });
      const slow = await qRun({ finishStep, search: false, slowRead });
      expectHonestAndWritten(quick, RUN_CAP, { searched: false });
      expectHonestAndWritten(slow, RUN_CAP, { searched: false });
      // The call after the slow read rewrote the conversation (nothing read from the cache).
      const after = slow.rows.find((r, i) => i > 0 && r.cacheRead === 0);
      expect(after, JSON.stringify(slow.rows)).toBeDefined();
      // The pause costs one rewrite, so the wrap-up may come one call sooner, never more; the
      // reserve it keeps is two steps as the cache is read again, no more than without the pause.
      const wrapOf = (q: Awaited<ReturnType<typeof qRun>>) => {
        const e = q.events.find((x) => x.type === "wrap_up_sent");
        return {
          call: q.rows.findIndex((r) => r.wrapUp) + 1,
          reserve: e?.type === "wrap_up_sent" ? (e.reserveUsdMicro ?? Infinity) : Infinity,
        };
      };
      const [s, k] = [wrapOf(slow), wrapOf(quick)];
      const seen = JSON.stringify({ slow: s, quick: k, rows: slow.rows });
      expect(s.call, seen).toBeGreaterThanOrEqual(k.call - 1);
      expect(s.reserve, seen).toBeLessThanOrEqual(k.reserve);
    },
  );
});
