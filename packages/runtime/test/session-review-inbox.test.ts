import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { costOf, formatChf, usdToChfMicro } from "@forerunner/billing";
import { SESSION_REVIEW_KEY } from "@forerunner/critic";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import { FakeProvider, textReply } from "@forerunner/testenv";
import { MemoryVault } from "@forerunner/vault";
import { afterEach, describe, expect, it } from "vitest";
import { type HumanRequestView, InboxView } from "../src/daemon/api-types.ts";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { SESSION_REVIEW_CARD_KEY } from "../src/daemon/request-words.ts";
import { createDaemonApp } from "../src/daemon/server.ts";
import { SessionBudget } from "../src/enforcement/budget.ts";

/**
 * U-033: a session review that needs the person (the summary they received says more tasks
 * were done than the records show) filed its request for nobody (`human_id: null`), so no
 * inbox listed it, and its options ("acknowledge", "cancel") had no reader. Here a session
 * ends with such a summary, the critic reviews it the way the session runner asks, the Inbox
 * lists the request, and each option is clicked with the string the Inbox shows.
 */
const REGISTRY = join(process.cwd(), "evals", "registry");
const opened: RuntimeApp[] = [];
afterEach(async () => {
  for (const rt of opened.splice(0)) await rt.close();
});

async function daemon(opts: { chfPerUsd?: number } = {}) {
  const home = mkdtempSync(join(tmpdir(), "fr-u033-"));
  const clock = new SimulatedClock("2026-10-31T20:00:00Z");
  const rt = await composeRuntime({
    env: {
      FORERUNNER_HOME: home,
      ...(opts.chfPerUsd ? { FORERUNNER_CHF_PER_USD: String(opts.chfPerUsd) } : {}),
    },
    dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
    config: null,
    clock,
    stateUrl: "sqlite::memory:",
    vault: new MemoryVault(),
    provider: new FakeProvider({ replies: [textReply("Noted.")], clock, latency: "none" }),
    registryDir: REGISTRY,
    identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
    appVersion: "0.1.0-test",
    startServices: false,
  });
  opened.push(rt);
  const { app, token } = createDaemonApp(rt);
  const req = (path: string, init: RequestInit = {}) =>
    Promise.resolve(
      app.request(path, {
        ...init,
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
          ...(init.headers ?? {}),
        },
      }),
    );
  return { rt, req, clock };
}

type Daemon = Awaited<ReturnType<typeof daemon>>;

/**
 * A finished session whose summary says "Done: 2" while one of its two planned tasks is done,
 * reviewed through the runtime's critic port as the session runner does at session end.
 */
async function untrueSession(
  d: Daemon,
  said: { summary?: string; spentUsdMicro?: number } = {},
): Promise<{ sessionId: string; requestId: string }> {
  const { rt, clock } = d;
  const project = await rt.store.project.insert({
    name: "PharmaWatch",
    goal: "Watch pharma news",
    settings: { members: [rt.agent.id] },
  });
  const task = (title: string, status: "done" | "in_review") =>
    rt.store.task.insert({
      project_id: project.id,
      title,
      acceptance_criteria: ["works"],
      status,
      owner_agent_id: rt.agent.id,
    });
  const done = await task("Fetch the feed", "done");
  const open = await task("Parse the feed", "in_review");
  const session = await rt.store.session.insert({
    agent_id: rt.agent.id,
    project_id: project.id,
    trigger: "manual",
    plan: {
      items: [done, open].map((t) => ({ taskId: t.id, title: t.title, estimateUsdMicro: 1000 })),
      estimateUsdMicro: 2000,
      summary: "two tasks",
    },
    budget_cap_usd_micro: 5_000_000,
    status: "completed",
    summary: said.summary ?? "Session completed. Done: 2. In review: 0. Spent $0.00.",
    ...(said.spentUsdMicro ? { spent_usd_micro: said.spentUsdMicro } : {}),
    // A plan write carries its reason and author (spec B.5).
    reason: "planned by the session",
    author_agent: rt.agent.id,
  });
  const token = rt.tokens.issue({
    runId: "r-review",
    sessionId: session.id,
    agentId: rt.agent.id,
    ownerHumanId: rt.human.id,
    projectId: project.id,
    allowedTools: [],
    allowedPaths: [],
    allowedDomains: [],
    grantedSecrets: [],
    budgetUsdMicro: 1_000_000,
    depth: 0,
    maxDepth: 2,
    autonomy: 2,
    planApproved: false,
    expiresAt: new Date(clock.now() + 3_600_000).toISOString(),
  });
  const review = await rt.critic.reviewSession({
    sessionId: session.id,
    token,
    budget: new SessionBudget({
      sessionId: session.id,
      budgetUsdMicro: 1_000_000,
      stepCap: 10,
      deadlineMs: clock.now() + 3_600_000,
      reserveShare: 0.1,
    }),
    agentId: rt.agent.id,
    projectId: project.id,
  });
  expect(review.verdict).toBe("human");
  expect(review.humanRequestId).toBeDefined();
  return { sessionId: session.id, requestId: review.humanRequestId as string };
}

async function shown(d: Daemon, id: string): Promise<HumanRequestView | undefined> {
  const inbox = InboxView.parse(await (await d.req("/inbox")).json());
  return inbox.requests.find((r) => r.id === id && r.status === "open");
}

async function click(d: Daemon, card: HumanRequestView, option: string): Promise<void> {
  const r = await d.req(`/requests/${card.id}/answer`, {
    method: "POST",
    body: JSON.stringify({ version: card.version, answer: option }),
  });
  expect(r.status).toBe(200);
}

async function reviewFindings(d: Daemon, sessionId: string) {
  const reviews = await d.rt.store.review.forSession(sessionId);
  return d.rt.store.finding.forReview(reviews[0]?.id ?? "");
}

async function summaryOf(d: Daemon, sessionId: string): Promise<string> {
  const r = await d.req(`/sessions/${sessionId}`);
  expect(r.status).toBe(200);
  const body = (await r.json()) as { summary?: string; session?: { summary?: string } };
  return body.summary ?? body.session?.summary ?? "";
}

describe("a session review that needs the person reaches the Inbox (U-033)", () => {
  it("is listed in GET /inbox for the session's owner with options that each do something", async () => {
    const d = await daemon();
    const { requestId } = await untrueSession(d);
    const card = await shown(d, requestId);
    expect(card).toBeDefined();
    expect(card?.why).toContain("Session review needs your eyes");
    // w8i-redo-minor-b (W8i-ma-reviewusd): plurals in words (was "Summary claims 2 task(s) done").
    expect(card?.steps.join(" ")).toContain("Summary claims 2 tasks done but 1");
    expect(card?.options).toEqual(["Acknowledge", "Correct the summary"]);
  });

  it('"Acknowledge" closes it: the review\'s findings are marked seen, the summary stays as it was', async () => {
    const d = await daemon();
    const { sessionId, requestId } = await untrueSession(d);
    const before = await summaryOf(d, sessionId);
    const card = (await shown(d, requestId)) as HumanRequestView;
    await click(d, card, card.options[0] as string);
    expect(await shown(d, requestId)).toBeUndefined();
    const findings = await reviewFindings(d, sessionId);
    expect(findings.length).toBeGreaterThan(0);
    expect(findings.every((f) => f.status === "wontfix")).toBe(true);
    expect(await summaryOf(d, sessionId)).toBe(before);
    const row = await d.rt.store.humanRequest.mustGet(requestId);
    expect(row.change_card).toMatchObject({ outcome: "acknowledged" });
  });

  it('"Correct the summary" writes the true numbers into the session\'s summary and resolves the finding', async () => {
    const d = await daemon();
    const { sessionId, requestId } = await untrueSession(d);
    const card = (await shown(d, requestId)) as HumanRequestView;
    await click(d, card, card.options[1] as string);
    expect(await shown(d, requestId)).toBeUndefined();
    const summary = await summaryOf(d, sessionId);
    expect(summary).toContain("Session completed. Done: 2.");
    expect(summary).toContain("Corrected after the session review");
    // W8f-left-34: the plural in words (was "1 of the task(s) ... are done").
    expect(summary).toContain("1 of the tasks the session planned or ran is done");
    expect(summary).toContain("the summary said 2 done");
    // w8i-redo-minor-a (W8i-fd-requestid, design section 5): the person reads this on the
    // Sessions screen; it names no request id. Before: 'Corrected after the session review
    // (request 0193...): by the records, ...'.
    expect(summary).not.toContain(requestId);
    expect(summary).toBe(
      // w8i-redo-minor-b (W8i-ma-reviewusd): the summary's dollar claim said in CHF (was
      // 'a cost of USD 0.00').
      "Session completed. Done: 2. In review: 0. Spent $0.00. Corrected after the session review: by the records, 1 of the tasks the session planned or ran is done (1 of 2 planned) and it spent CHF 0.00; the summary said 2 done and a cost of CHF 0.00.",
    );
    const findings = await reviewFindings(d, sessionId);
    const lie = findings.find((f) => f.description.startsWith("Summary claims"));
    expect(lie?.status).toBe("resolved");
    expect(findings.every((f) => f.status !== "open")).toBe(true);
    // Applied once: another sync adds no second correction.
    await d.rt.syncApprovals();
    expect((await summaryOf(d, sessionId)).match(/Corrected after/g)).toHaveLength(1);
    // A correction stored before (with its request id) reads without it on the session page.
    const stored = await d.rt.store.session.mustGet(sessionId);
    await d.rt.store.session.patch(sessionId, {
      summary: stored.summary.replace(
        "Corrected after the session review:",
        `Corrected after the session review (request ${requestId}):`,
      ),
    });
    expect((await d.rt.store.session.mustGet(sessionId)).summary).toContain(requestId);
    expect(await summaryOf(d, sessionId)).toBe(summary);
  });
});

describe("w8i-redo-minor-b, wave 8: the session review says money in CHF and plurals in words (W8i-ma-reviewusd)", () => {
  // Design section 5 rules 6 and 7: CHF only, two decimals, at the day's rate; no "(s)" plurals,
  // no raw severity. Before: the correction said 'a cost of USD 0.00' and the card's Details
  // '[high] Summary claims 2 task(s) done but 1 of the 2 task(s) ...'.
  const FIX =
    "Report counts from the task states; every claim in the summary needs a record behind it";

  it("the card's Details say each finding in plain words: plurals as the number says, no severity mark", async () => {
    const d = await daemon();
    const { requestId } = await untrueSession(d);
    const card = (await shown(d, requestId)) as HumanRequestView;
    expect(card.details).toEqual([
      `Summary claims 2 tasks done but 1 of the 2 tasks the session planned or ran is done: ${FIX}`,
    ]);
    // The key the Inbox reads the card by is the critic's.
    expect(SESSION_REVIEW_CARD_KEY).toBe(SESSION_REVIEW_KEY);
    for (const line of [card.title ?? "", card.body ?? "", ...(card.details ?? [])]) {
      expect(line).not.toMatch(/\(s\)|\bUSD\b|\$\d/);
      expect(line).not.toMatch(/^\[(?:critical|high|medium|low)\]/);
    }
    // The stored steps carry the words too (the phone's Inbox lists them as they are).
    for (const step of card.steps) expect(step).not.toMatch(/\(s\)/);
  });

  it("a card stored with the old words reads them in words", async () => {
    const d = await daemon();
    const { requestId } = await untrueSession(d);
    const row = await d.rt.store.humanRequest.mustGet(requestId);
    await d.rt.store.humanRequest.patch(requestId, {
      steps: [
        "[high] Summary claims 2 task(s) done but 1 of the 2 task(s) the session planned or ran are done: Report counts from the task states; every claim in the summary needs a record behind it",
      ],
      version: row.version,
    } as never);
    const card = (await shown(d, requestId)) as HumanRequestView;
    // w8j-plain-words (W8i-mb-oldplural): the done count as the critic says it now, the verb as
    // the number says; before, '... but 1 of the 2 tasks the session planned or ran are done'.
    expect(card.details).toEqual([
      `Summary claims 2 tasks done but 1 of the 2 tasks the session planned or ran is done: ${FIX}`,
    ]);
    // One task in all, and none of it done, read as the critic says them now.
    const again = await d.rt.store.humanRequest.mustGet(requestId);
    await d.rt.store.humanRequest.patch(requestId, {
      steps: [
        "[high] Summary claims 1 task(s) done but 0 of the 1 task(s) the session planned or ran are done: Report counts from the task states; every claim in the summary needs a record behind it",
      ],
      version: again.version,
    } as never);
    expect(((await shown(d, requestId)) as HumanRequestView).details).toEqual([
      `Summary claims 1 task done but the one task the session planned or ran is not done: ${FIX}`,
    ]);
  });

  it("\"Correct the summary\" says the summary's dollar claim and the spend in CHF at the day's rate", async () => {
    // The day's rate is 0.90 here (the default is 0.80): a summary that said "Spent $1.00" of a
    // session that spent USD 0.50 by its own counter (no ledger row).
    const d = await daemon({ chfPerUsd: 0.9 });
    const { sessionId, requestId } = await untrueSession(d, {
      summary: "Session completed. Done: 2. Spent $1.00.",
      spentUsdMicro: 500_000,
    });
    const card = (await shown(d, requestId)) as HumanRequestView;
    // The cost finding is said at the same rate.
    expect(card.details).toContain(
      "Summary claims a cost of CHF 0.90 but the ledger shows CHF 0.45: Report the cost from the ledger",
    );
    await click(d, card, "Correct the summary");
    expect(await summaryOf(d, sessionId)).toBe(
      "Session completed. Done: 2. Spent $1.00. Corrected after the session review: by the records, 1 of the tasks the session planned or ran is done (1 of 2 planned) and it spent CHF 0.45; the summary said 2 done and a cost of CHF 0.90.",
    );
  });
  // A01 (W8j-lce-reviewround, never cut: money): the review's figures read the whole centimes
  // they hold, as every money line does (ADR 0008's amendment of 2026-12-09). Before, "Correct the
  // summary" wrote `toFixed(2)`: 449,999 micro-CHF read CHF 0.45, more than was spent.
  it("a spend of 449,999 micro-CHF reads CHF 0.44 on the card and in the corrected summary, never CHF 0.45", async () => {
    const d = await daemon({ chfPerUsd: 0.9 });
    const { sessionId, requestId } = await untrueSession(d, {
      summary: "Session completed. Done: 2. Spent $1.00.",
      // USD 0.499999 at 0.90: 449,999 micro-CHF.
      spentUsdMicro: 499_999,
    });
    const card = (await shown(d, requestId)) as HumanRequestView;
    expect(card.details).toContain(
      "Summary claims a cost of CHF 0.90 but the ledger shows CHF 0.44: Report the cost from the ledger",
    );
    await click(d, card, "Correct the summary");
    const summary = await summaryOf(d, sessionId);
    expect(summary).toContain("and it spent CHF 0.44;");
    expect(summary).not.toContain("CHF 0.45");
  });
  // A01 fix-up 2 (W8j-lce-reviewround, never cut: money, a false sentence): a spend above zero
  // under a centime reads "less than CHF 0.01" on the card and in the corrected summary, as the
  // session log says it; the floor rule made it "the ledger shows CHF 0.00" and "it spent CHF
  // 0.00" for money that was spent. Real prices: a light review on Haiku 5.5 (5,000 tokens in,
  // 600 out) and a short Sonnet 5.5 call (600 in, 90 out), USD 0.0029.
  for (const rate of [0.7, 0.8, 1.25])
    it(`a spend under a centime reads 'less than CHF 0.01' on the card and in the corrected summary, at ${rate}`, async () => {
      const spent =
        costOf({ tokens_in: 5_000, tokens_out: 600 }, "claude-haiku-5-5") +
        costOf({ tokens_in: 600, tokens_out: 90 }, "claude-sonnet-5-5");
      expect(spent).toBe(2_900);
      expect(usdToChfMicro(spent, rate)).toBeLessThan(10_000);
      const d = await daemon({ chfPerUsd: rate });
      const { sessionId, requestId } = await untrueSession(d, {
        summary: "Session completed. Done: 2. Spent $1.00.",
        spentUsdMicro: spent,
      });
      const claimed = formatChf(usdToChfMicro(1_000_000, rate));
      const card = (await shown(d, requestId)) as HumanRequestView;
      expect(card.details).toContain(
        `Summary claims a cost of ${claimed} but the ledger shows less than CHF 0.01: Report the cost from the ledger`,
      );
      for (const line of card.details ?? []) expect(line).not.toContain("CHF 0.00");
      await click(d, card, "Correct the summary");
      expect(await summaryOf(d, sessionId)).toBe(
        `Session completed. Done: 2. Spent $1.00. Corrected after the session review: by the records, 1 of the tasks the session planned or ran is done (1 of 2 planned) and it spent less than CHF 0.01; the summary said 2 done and a cost of ${claimed}.`,
      );
    });
});
