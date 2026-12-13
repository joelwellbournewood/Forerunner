import http from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { web } from "@forerunner/capabilities";
import { type JsonObject, openStore, type StateStore } from "@forerunner/state";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { LoopAgentDriver } from "../src/agent/loop.ts";
import type { ToolRegistry } from "../src/agent/tools.ts";
import { DEFAULT_MAX_TOKENS } from "../src/context/truncate.ts";
import { specialistSpecFrom } from "../src/daemon/compose.ts";
import { SessionBudget } from "../src/enforcement/budget.ts";
import { MemoryAudit } from "../src/enforcement/ports.ts";
import { loadRegistry } from "../src/registry/loader.ts";
import { WEB_FETCH_TOOL } from "../src/registry/tools.ts";
import {
  hostsNamedIn,
  LoopTaskExecutor,
  NO_WEB_ACCESS_LINE,
  NO_WEB_SEARCH_LINE,
  REFUSED_PAGE_ACTION,
  retryConstraints,
  WEB_RULE_WINS_LINE,
  WEB_WRITE_AS_YOU_GO_LINE,
  webRuleRefuses,
} from "../src/session/executor.ts";
import { stepLine } from "../src/session/runner.ts";
import { webSourceEvidence } from "../src/session/web-sources.ts";
import { webAccessOf } from "../src/wiring/web-access.ts";
import { webReadRulesResolver } from "../src/wiring/web-ports.ts";
import {
  flatPricing,
  harness,
  issue,
  registry,
  ScriptedProvider,
  type ScriptReply,
} from "./helpers.ts";

/**
 * Research on an API key (ADR 0107, the owner's decision of 2026-11-01). Live (2026-11-02) the
 * researcher and the science-evaluator were refused at once on an API key: the loop driver
 * offered no web tool, the executor routed the task to "the person" with no card, and nothing
 * ran, even for a data-only science check. Now `cc:WebFetch` is the web capability's
 * `web_fetch` on the loop driver: the researcher keeps its task, reads the page, and the critic
 * gets the page text it read; where a runtime offers no web reader the specialist still runs and
 * is told it has no web access.
 */
const REGISTRY = fileURLToPath(new URL("../../../evals/registry", import.meta.url));
const shipped = loadRegistry(REGISTRY);

const PAGE = `<!doctype html><html><head><title>Static site generators compared</title></head>
<body><main><h1>Static site generators compared</h1>
<p>Hugo builds a 10,000-page site in about 2 seconds.</p>
<p>Eleventy needs Node.js 18 or newer.</p></main></body></html>`;

/** A long plain-text specification (F8): 4,000 numbered lines of 10 characters, 40,000 in all. */
const SPEC = Array.from({ length: 4_000 }, (_, i) => `line ${String(i).padStart(4, "0")}\n`).join(
  "",
);

let server: http.Server;
let pageUrl = "";
const hits: string[] = [];
beforeAll(async () => {
  server = http.createServer((req, res) => {
    hits.push(`${req.method} ${req.url}`);
    if (req.url === "/spec.txt") {
      res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
      res.end(SPEC);
      return;
    }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(PAGE);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  pageUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/ssg.html`;
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((r) => server.close(() => r()));
});

const stores: StateStore[] = [];
afterEach(async () => {
  for (const s of stores.splice(0)) await s.close();
});

/**
 * The test tools plus, unless `noWeb`, the web capability's page reader as the daemon registers
 * it. The fixture runs on this computer, so the reader is built with the development seam
 * (`loopback`, as `fr daemon --provider bench` composes it) unless a test leaves it out to see
 * the real rule refuse the loopback.
 */
function toolsWith(
  store: StateStore,
  audit: MemoryAudit,
  h: ReturnType<typeof harness>,
  noWeb: boolean,
  loopback: boolean,
): ToolRegistry {
  const tools = registry();
  if (!noWeb)
    tools.register(
      web.webFetchTool({
        rules: webReadRulesResolver(store.project),
        audit,
        clock: h.clock,
        env: {},
        ...(loopback ? { loopback: true } : {}),
      }),
    );
  return tools;
}

async function world(opts: {
  specialist: string;
  replies: ScriptReply[];
  noWeb?: boolean;
  settings?: JsonObject;
  title?: string;
  /** The reader's development seam (default on: the fixture is on 127.0.0.1). */
  loopback?: boolean;
  /** The task's attempt (a retry) and the open findings of its last review. */
  attempt?: number;
  /** The clock's time when the run starts (W15-31). */
  clockAt?: string;
  /** The person's time zone (W15-31). */
  timezone?: string;
  findings?: { severity: string; description: string; required_action: string }[];
}) {
  const h = harness();
  if (opts.clockAt) await h.clock.set(opts.clockAt);
  const store = await openStore({ url: "sqlite::memory:", clock: h.clock });
  stores.push(store);
  const human = (
    await store.human.insert({
      name: "J",
      email: "j@x.test",
      ...(opts.timezone ? { timezone: opts.timezone } : {}),
    })
  ).id;
  const agent = (await store.agent.insert({ name: "Alice", owner_human_id: human })).id;
  // The fixture runs on this computer: the reader reaches it through the development seam
  // (`loopback`), never through a list ('sites': no list opens this computer).
  const project = (
    await store.project.insert({
      name: "Docs site",
      settings: opts.settings ?? {},
    })
  ).id;
  const session = await store.session.insert({
    agent_id: agent,
    project_id: project,
    trigger: "manual",
    status: "running",
    runner: "pc",
  });
  const task = await store.task.insert({
    project_id: project,
    title: opts.title ?? "Compare two static site generators",
    outcome: `docs/research.md says how fast Hugo builds, citing ${pageUrl}`,
    status: "in_progress",
    specialist: opts.specialist,
    budget_usd_micro: 2_000_000,
    ...(opts.attempt ? { attempt: opts.attempt } : {}),
  });
  if (opts.findings?.length) {
    const review = await store.review.insert({
      task_id: task.id,
      critic_model: "fake-sonnet",
      tier: 1,
      grade: 40,
      confidence: 0.8,
      verdict: "revise",
      evidence: [],
      summary: "Sent back.",
      author_agent: agent,
    });
    for (const [i, f] of opts.findings.entries())
      await store.finding.insert({
        review_id: review.id,
        task_id: task.id,
        severity: f.severity as never,
        description: f.description,
        required_action: f.required_action,
        status: "open",
        fingerprint: `fp-${i}`,
        author_agent: agent,
      });
  }
  const audit = new MemoryAudit();
  const tools = toolsWith(store, audit, h, opts.noWeb ?? false, opts.loopback ?? true);
  const specs = specialistSpecFrom(shipped, { driver: "loop", tools: () => tools.names() });
  const provider = new ScriptedProvider(opts.replies, h.clock);
  const events: string[] = [];
  const exec = new LoopTaskExecutor({
    store,
    clock: h.clock,
    tokens: h.tokens,
    driver: new LoopAgentDriver({ hooks: h.hooks, kill: h.kill, clock: h.clock }),
    provider,
    pricing: flatPricing,
    tools,
    billingSourceId: "bs",
    specialists: specs,
    specialistNames: () => shipped.runnableSpecialists().map((d) => d.name),
    onEvent: (_t, ev) => {
      if (ev.type === "warning") events.push(ev.message);
    },
  });
  const result = await exec.execute({
    task,
    session,
    token: issue(h, {
      agentId: agent,
      ownerHumanId: human,
      projectId: project,
      sessionId: session.id,
      allowedTools: tools.names(),
      budgetUsdMicro: 5_000_000,
    }),
    budget: new SessionBudget({
      sessionId: session.id,
      budgetUsdMicro: 5_000_000,
      stepCap: 100,
      deadlineMs: h.clock.now() + 3_600_000,
      reserveShare: 0.2,
    }),
    item: { taskId: task.id, title: task.title, specialist: opts.specialist, estimateUsdMicro: 1 },
    signal: new AbortController().signal,
  });
  const runs = await store.run.forTask(task.id);
  return { result, provider, events, runs, audit, specs, h };
}

/** Every tool_result block the specialist got back, as text. */
function toolResults(provider: ScriptedProvider): string {
  return JSON.stringify(provider.calls.map((c) => c.messages));
}

describe("the researcher runs on an API key and reads the web (ADR 0107)", () => {
  it("keeps its task on the loop driver, reads the page through web_fetch, and the result carries the page for the critic", async () => {
    hits.length = 0;
    const w = await world({
      specialist: "researcher",
      replies: [
        { tools: [{ name: WEB_FETCH_TOOL, input: { url: pageUrl } }] },
        { text: `Hugo builds 10,000 pages in about 2 seconds (${pageUrl}).` },
      ],
    });
    expect(w.result.outcome).toBe("done");
    // No hand-over and no refusal: the researcher ran, once, with the page reader offered.
    expect(w.events.join("\n")).not.toMatch(/web/);
    expect(w.runs.map((r) => r.specialist)).toEqual(["researcher"]);
    expect(w.provider.calls[0]?.tools?.map((t) => t.name)).toContain(WEB_FETCH_TOOL);
    // The brief says how to research without a search engine.
    expect(w.provider.calls[0]?.messages[0]?.content as string).toContain(NO_WEB_SEARCH_LINE);
    // The page reached the specialist as data, and the fixture saw one GET.
    expect(toolResults(w.provider)).toContain("Hugo builds a 10,000-page site in about 2 seconds.");
    expect(hits).toEqual(["GET /ssg.html"]);
    // The critic gets the page the specialist read (input files), the Run row its address.
    expect(w.result.webSources).toEqual([
      expect.objectContaining({
        url: pageUrl,
        status: 200,
        title: "Static site generators compared",
        text: expect.stringContaining("Eleventy needs Node.js 18 or newer."),
      }),
    ]);
    expect(webSourceEvidence(w.result.webSources).inputFiles).toEqual([
      // W15-31: the critic is told when the page was read.
      {
        path: `web page ${pageUrl} (read 2026-03-02 09:00 UTC)`,
        content: expect.stringContaining("Hugo builds"),
      },
    ]);
    expect(w.runs[0]?.artifacts).toContainEqual({
      webSources: [{ url: pageUrl, status: 200, title: "Static site generators compared" }],
    });
  });

  it("a page the network rules refuse comes back to the researcher in words, and the critic sees it was not read", async () => {
    hits.length = 0;
    // Without the development seam, as in an installed app: the loopback is this computer, and
    // no list opens it (before 'sites', '127.0.0.1' on the site list did).
    const w = await world({
      specialist: "researcher",
      settings: { browser: { allowedDomains: ["127.0.0.1"] } },
      loopback: false,
      replies: [
        { tools: [{ name: WEB_FETCH_TOOL, input: { url: pageUrl } }] },
        { text: "The page could not be read." },
      ],
    });
    expect(w.result.outcome).toBe("done");
    expect(hits).toEqual([]);
    expect(toolResults(w.provider)).toContain(
      "Refused: 127.0.0.1 is a private or local network address; research reads public web pages only",
    );
    const ev = webSourceEvidence(w.result.webSources);
    expect(ev.inputFiles).toEqual([]);
    expect(ev.artifacts).toEqual([
      expect.stringMatching(
        new RegExp(
          `^web page not read: ${pageUrl.replace(/[.]/g, "\\.")} \\(.*Refused: 127\\.0\\.0\\.1 is a private`,
        ),
      ),
    ]);
    // On record as a refusal by the rules, with the reason.
    expect(w.audit.entries).toEqual([
      expect.objectContaining({
        tool: WEB_FETCH_TOOL,
        allowed: false,
        deniedReason: expect.stringMatching(/^domain_not_allowed: Refused: /),
      }),
    ]);
  });

  it("the science-evaluator keeps a data-only task on the loop driver", async () => {
    const w = await world({
      specialist: "science-evaluator",
      title: "Check the 10% uplift claim against data/results.csv",
      replies: [{ text: "Not supported: the uplift is 10.58% with a CI of 4.9 to 16.7%." }],
    });
    expect(w.result.outcome).toBe("done");
    expect(w.runs.map((r) => r.specialist)).toEqual(["science-evaluator"]);
    expect(w.specs("science-evaluator")?.allowedTools).toContain(WEB_FETCH_TOOL);
  });

  it("where the runtime offers no web reader, the researcher still runs and is told it has no web access", async () => {
    const w = await world({
      specialist: "researcher",
      noWeb: true,
      replies: [{ text: "From the project's files only: nothing found about Hugo." }],
    });
    expect(w.result.outcome).toBe("done");
    expect(w.runs.map((r) => r.specialist)).toEqual(["researcher"]);
    expect(w.provider.calls).toHaveLength(1);
    expect(w.provider.calls[0]?.messages[0]?.content as string).toContain(NO_WEB_ACCESS_LINE);
    // No word about web_fetch on a run that has no page reader.
    expect(w.provider.calls[0]?.messages[0]?.content as string).not.toContain(NO_WEB_SEARCH_LINE);
    expect(w.events).toContain(
      "the researcher has no web access on this run (cc:WebFetch, cc:WebSearch not offered here); it works from what the project holds",
    );
  });
});

describe("one name for the page reader (ADR 0107)", () => {
  it("the capability's tool is the name the registry maps cc:WebFetch to", () => {
    expect(web.WEB_FETCH_TOOL_NAME).toBe(WEB_FETCH_TOOL);
    const tool = web.webFetchTool({
      rules: () => web.ANY_PUBLIC_WEBSITE,
      audit: new MemoryAudit(),
      clock: harness().clock,
    });
    expect(tool.name).toBe(WEB_FETCH_TOOL);
  });
});

describe("the session log names the page a run read (design §3.7)", () => {
  it("one short line with the host and path, never the page", () => {
    expect(
      stepLine({
        kind: "tool",
        name: "web_fetch",
        input: { url: "https://gohugo.io/about/?x=1#y" },
        isError: false,
        denied: false,
      }),
    ).toBe("read the web page gohugo.io/about/");
    expect(
      stepLine({
        kind: "tool",
        name: "web_fetch",
        input: { url: "http://10.0.0.7/" },
        isError: true,
        denied: false,
      }),
    ).toBe("read the web page 10.0.0.7 (failed)");
  });

  /**
   * Review of F8: a long page is read in parts (`offset`), and a later part read "read the web
   * page www.rfc-editor.org/rfc/rfc5545.txt", the same line as reading it again from the start,
   * so the person could not tell a run that goes on from one that starts over.
   */
  it("a later part of a long page names where it starts; the first part reads as before", () => {
    const rfc = "https://www.rfc-editor.org/rfc/rfc5545.txt";
    const step = (input: Record<string, unknown>, more: Record<string, unknown> = {}) =>
      stepLine({
        kind: "tool",
        name: "web_fetch",
        input,
        isError: false,
        denied: false,
        ...more,
      } as Parameters<typeof stepLine>[0]);
    expect(step({ url: rfc })).toBe("read the web page www.rfc-editor.org/rfc/rfc5545.txt");
    expect(step({ url: rfc, offset: 0 })).toBe(
      "read the web page www.rfc-editor.org/rfc/rfc5545.txt",
    );
    expect(step({ url: rfc, offset: 12_000 })).toBe(
      "read the web page www.rfc-editor.org/rfc/rfc5545.txt from character 12,000",
    );
    expect(step({ url: rfc, offset: 24_000 }, { isError: true })).toBe(
      "read the web page www.rfc-editor.org/rfc/rfc5545.txt from character 24,000 (failed)",
    );
    expect(
      step({ url: rfc, offset: 24_000 }, { denied: true, deniedCode: "domain_not_allowed" }),
    ).toBe(
      "was not allowed to read the web page www.rfc-editor.org/rfc/rfc5545.txt from character 24,000 (not a site this task may read)",
    );
    // Through the Agent SDK's tool server the name is prefixed; the line is the same.
    expect(
      stepLine({
        kind: "tool",
        name: "mcp__forerunner__web_fetch",
        input: { url: rfc, offset: 36_000 },
        isError: false,
        denied: false,
      }),
    ).toBe("read the web page www.rfc-editor.org/rfc/rfc5545.txt from character 36,000");
  });
});

describe("w15-review, wave 15", () => {
  const ONLY_IP = { web_access: { mode: "only", only: ["10.1.2.3"], never: [] } };
  const RULE =
    "This project's research reads only these websites and their subdomains: 10.1.2.3. Use no other source; say in the report which pages you could not read because of this rule.";

  it("W15-25: the run returns the site rule its brief carried, for the critic", async () => {
    const w = await world({
      specialist: "researcher",
      settings: ONLY_IP,
      replies: [
        { text: "The page is on developer.mozilla.org, which this project's rule keeps out." },
      ],
    });
    expect(w.provider.calls[0]?.messages[0]?.content as string).toContain(RULE);
    expect(w.result.webRule).toBe(RULE);
    // A project whose research may read any website has no rule to return.
    const any = await world({ specialist: "researcher", replies: [{ text: "Done." }] });
    expect(any.result.webRule).toBeUndefined();
  });

  it("W15-25: after Go ahead without, the next brief holds no order to read a page the site rule refuses", async () => {
    const w = await world({
      specialist: "researcher",
      settings: ONLY_IP,
      attempt: 1,
      findings: [
        {
          severity: "high",
          description: "dialog.md is missing; the refusal is probably wrong",
          required_action:
            "Fetch https://developer.mozilla.org/en-US/docs/Web/HTML/Element/dialog and write dialog.md",
        },
        {
          severity: "medium",
          description: "The summary has four bullets, not five",
          required_action: "Write five bullets in dialog.md",
        },
      ],
      replies: [{ text: "Nothing I may read covers the dialog element." }],
    });
    const brief = w.provider.calls[0]?.messages[0]?.content as string;
    expect(brief).not.toContain("developer.mozilla.org");
    expect(brief).not.toContain("Fetch https://");
    // The order the rule allows stays; the rule wins over any finding, and says so once.
    expect(brief).toContain(
      "- [medium] The summary has four bullets, not five -> Write five bullets in dialog.md",
    );
    // The finding itself stays (design §4.6): only its order to read a refused page is replaced.
    expect(brief).toContain(
      `- [high] dialog.md is missing; the refusal is probably wrong -> ${REFUSED_PAGE_ACTION}`,
    );
    expect(brief).toContain(WEB_RULE_WINS_LINE);
    expect(brief).toContain(RULE);
  });

  it("W15-25: under a site rule every finding reaches the retry brief; a host in a finding's words or an action that reads no page is no reason to drop it", async () => {
    // The reviewer's probe (fixup): the first finding names refused hosts in its description,
    // the second names a library that looks like a host ("socket.io"); neither action asks for
    // a page. Both were dropped, and the retry got no findings at all.
    const findings = [
      {
        severity: "high",
        description:
          "The free-tier figures for vercel.com and netlify.com have no source the run read: they come from memory.",
        required_action: "Remove those figures or mark them as not verified under Uncertainty.",
      },
      {
        severity: "high",
        description:
          "The report says socket.io is required but the brief asks for plain WebSocket.",
        required_action: "Drop socket.io from the recommendation.",
      },
    ];
    const w = await world({
      specialist: "researcher",
      settings: { web_access: { mode: "only", only: ["developer.mozilla.org"], never: [] } },
      attempt: 2,
      findings,
      replies: [{ text: "Removed the figures." }],
    });
    const brief = w.provider.calls[0]?.messages[0]?.content as string;
    expect(brief).toContain("Critic findings to resolve (each must be addressed with evidence):");
    for (const f of findings)
      expect(brief).toContain(`- [${f.severity}] ${f.description} -> ${f.required_action}`);
    expect(brief).toContain(WEB_RULE_WINS_LINE);
    // The same through the function, for each way an action may ask for a refused page.
    const refuses = webRuleRefuses(
      webAccessOf({ web_access: { mode: "only", only: ["developer.mozilla.org"], never: [] } }),
    );
    const orders = (required_action: string, description = "The pricing table has no source.") =>
      retryConstraints(1, [{ severity: "high", description, required_action }], {
        refusesHost: refuses,
      }).join("\n");
    for (const action of [
      "Fetch https://vercel.com/pricing and add its figures",
      "Read netlify.com/pricing and cite it",
      "Cite vercel.com for each figure",
      "Verify the figures against https://vercel.com/pricing",
      "Remove the figures; then open vercel.com/pricing and quote its table",
      "Take the free-tier figures from https://vercel.com/pricing",
    ])
      expect(orders(action), action).toContain(
        `- [high] The pricing table has no source. -> ${REFUSED_PAGE_ACTION}`,
      );
    for (const action of [
      "Remove the vercel.com figures",
      "Drop socket.io from the recommendation and read notes.md",
      "Fetch https://developer.mozilla.org/en-US/docs/Web/API/WebSocket and cite it",
      "Mark the vercel.com figure as not verified",
      "Remove the quote from vercel.com and the access dates for netlify.com",
      "Use plain WebSocket instead of socket.io on the server",
    ])
      expect(orders(action), action).toContain(
        `- [high] The pricing table has no source. -> ${action}`,
      );
  });

  it("W15-25: a finding naming a host is an order as before where the rule refuses nothing, and for a specialist that reads no pages", () => {
    const finding = {
      severity: "high",
      description: "The link to https://developer.mozilla.org/x is broken",
      required_action: "Fix the link to developer.mozilla.org",
    };
    const refuses = webRuleRefuses(webAccessOf(ONLY_IP));
    expect(refuses?.("developer.mozilla.org")).toBe(true);
    expect(refuses?.("10.1.2.3")).toBe(false);
    expect(webRuleRefuses(webAccessOf({}))).toBeNull();
    // Fixing a link reads no page: under the rule it stays an order too (fixup of W15-25).
    expect(retryConstraints(1, [finding], { refusesHost: refuses }).join("\n")).toContain(
      "Fix the link to developer.mozilla.org",
    );
    expect(retryConstraints(1, [finding], { refusesHost: null }).join("\n")).toContain(
      "Fix the link to developer.mozilla.org",
    );
    // File names are not hosts.
    expect(hostsNamedIn("Write dialog.md and wc.js; see index.html")).toEqual([]);
    expect(hostsNamedIn("read developer.mozilla.org and http://10.1.2.3/a")).toEqual([
      "10.1.2.3",
      "developer.mozilla.org",
    ]);
  });

  it("W15-31: the brief says today's date in the person's time zone, each page says when it was read, and the system prompt does not change", async () => {
    const w = await world({
      specialist: "researcher",
      clockAt: "2026-11-09T04:24:00Z",
      timezone: "Europe/Zurich",
      replies: [
        { tools: [{ name: WEB_FETCH_TOOL, input: { url: pageUrl } }] },
        { text: `Hugo builds 10,000 pages in about 2 seconds (${pageUrl}, accessed 2026-11-09).` },
      ],
    });
    const brief = w.provider.calls[0]?.messages[0]?.content as string;
    expect(brief).toContain("Today's date is 2026-11-09 (Europe/Zurich).");
    // The page the model got says when it was read.
    expect(toolResults(w.provider)).toContain(", read 2026-11-09 04:24 UTC");
    expect(w.result.webSources?.[0]?.readAt).toBe("2026-11-09T04:24:00.000Z");
    // The critic's source list says it too.
    expect(webSourceEvidence(w.result.webSources).inputFiles.map((f) => f.path)).toEqual([
      `web page ${pageUrl} (read 2026-11-09 04:24 UTC)`,
    ]);
    // The system prompt carries no date: the same on another day (prompt caching unchanged).
    const other = await world({
      specialist: "researcher",
      clockAt: "2026-11-10T22:00:00Z",
      replies: [{ text: "Done." }],
    });
    expect(other.provider.calls[0]?.system).toBe(w.provider.calls[0]?.system);
    expect(String(w.provider.calls[0]?.system)).not.toContain("2026-11-09");
    // No time zone known: UTC, and late in the UTC day the date is the UTC one.
    expect(String(other.provider.calls[0]?.messages[0]?.content)).toContain(
      "Today's date is 2026-11-10 (UTC).",
    );
  });
});

/**
 * F8 (the owner's real project, 10 Dec 2026): on an API key a long page went through two more
 * cuts after the reader's: the compressor kept its head and tail and dropped the middle, and the
 * loop capped it again, so the note at the top ("only the first 2048 KiB ... were read") was
 * wrong twice. Now the reader cuts a page into parts, says where, and nothing after it cuts again.
 */
describe("F8: a long page reaches the researcher in parts, under a note nothing contradicts", () => {
  const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  /** The tool_result text of the step-th call's last message (the reply to the step before). */
  function resultAt(provider: ScriptedProvider, call: number): string {
    const content = provider.calls[call]?.messages.at(-1)?.content;
    const blocks = Array.isArray(content) ? content : [];
    return blocks
      .filter((b) => (b as { type: string }).type === "tool_result")
      .map((b) => String((b as { content: unknown }).content))
      .join("\n");
  }

  it("each part arrives whole with its true note, the next part follows on, and the biggest part a call may ask for costs no more than one result did before", async () => {
    const specUrl = pageUrl.replace("/ssg.html", "/spec.txt");
    const w = await world({
      specialist: "researcher",
      replies: [
        { tools: [{ name: WEB_FETCH_TOOL, input: { url: specUrl } }] },
        // The most a call may ask for (review of F8: 50,000 characters was about 12,500 tokens,
        // three times what the compressor let through before, sent again on every later call).
        {
          tools: [
            {
              name: WEB_FETCH_TOOL,
              input: { url: specUrl, offset: 12_000, maxChars: web.WEB_MAX_CHARS },
            },
          ],
        },
        { tools: [{ name: WEB_FETCH_TOOL, input: { url: specUrl, offset: 27_000 } }] },
        { tools: [{ name: WEB_FETCH_TOOL, input: { url: specUrl, offset: 39_000 } }] },
        // The first part again: within one run it is referenced, not sent again.
        { tools: [{ name: WEB_FETCH_TOOL, input: { url: specUrl } }] },
        { text: "Done." },
      ],
    });
    expect(w.result.outcome).toBe("done");
    // The brief says to write the answer file early and grow it: a stopped run leaves part of it.
    const brief = w.provider.calls[0]?.messages[0]?.content as string;
    expect(brief).toContain(WEB_WRITE_AS_YOU_GO_LINE);
    expect(brief).toContain(
      "Write the file this task delivers early, after the first few sources, and add to it as you read: if this run is stopped, the next one goes on from it. That file is the work, not a scratch note.",
    );
    /** What one result costs the run, as the loop counts it (four characters a token). */
    const tokens = (text: string) => Math.ceil(text.length / 4);
    const first = resultAt(w.provider, 1);
    expect(first).toContain("[Cut at 12,000 of 40,000 characters: read on with offset 12000.]");
    // The whole part, its last line included: nothing cut its middle or its end.
    expect(first).toContain("line 0000\n");
    expect(first).toContain("line 0600\n");
    expect(first).toContain("line 1199");
    expect(first).not.toContain("line 1200");
    expect(first).not.toMatch(/omitted|\[truncated/);
    expect(tokens(first)).toBeLessThanOrEqual(DEFAULT_MAX_TOKENS);
    // The biggest part: whole, under its true note, and within what one result cost before.
    const biggest = resultAt(w.provider, 2);
    expect(biggest).toContain(
      "[Characters 12,000 to 27,000 of 40,000: read on with offset 27000.]",
    );
    expect(biggest).toContain("line 1200\n");
    expect(biggest).toContain("line 2699");
    expect(biggest).not.toContain("line 2700");
    expect(biggest).not.toMatch(/omitted|\[truncated/);
    expect(tokens(biggest)).toBeLessThanOrEqual(DEFAULT_MAX_TOKENS);
    const third = resultAt(w.provider, 3);
    expect(third).toContain("[Characters 27,000 to 39,000 of 40,000: read on with offset 39000.]");
    expect(third).toContain("line 2700\n");
    expect(third).toContain("line 3899");
    expect(third).not.toMatch(/omitted|\[truncated/);
    const last = resultAt(w.provider, 4);
    expect(last).toContain("[Characters 39,000 to 40,000 of 40,000: the end of the page.]");
    expect(last).toContain("line 3999");
    // The first part read again in the same run: its lines are referenced (ADR 0003's lossless
    // fold), never lost and never paid for twice.
    const again = resultAt(w.provider, 5);
    expect(again).toMatch(/\[same as tool result #1 lines /);
    expect(again).not.toMatch(/omitted|\[truncated/);
    // The critic gets each part it read, the second named by where it starts; the Run row keeps
    // where each read started.
    const files = webSourceEvidence(w.result.webSources).inputFiles;
    expect(files.map((f) => f.path)).toEqual([
      expect.stringMatching(new RegExp(`^web page ${escaped(specUrl)} \\(read `)),
      ...["12,000", "27,000", "39,000"].map((at) =>
        expect.stringMatching(
          new RegExp(`^web page ${escaped(specUrl)}, from character ${at} \\(read `),
        ),
      ),
    ]);
    expect(files[1]?.content).toContain("line 1200\n");
    expect(w.runs[0]?.artifacts).toContainEqual({
      webSources: [
        { url: specUrl, status: 200 },
        { url: specUrl, status: 200, offset: 12_000 },
        { url: specUrl, status: 200, offset: 27_000 },
        { url: specUrl, status: 200, offset: 39_000 },
        { url: specUrl, status: 200 },
      ],
    });
  });
});
