import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, SimulatedClock } from "@forerunner/platform";
import { openStore, type StateStore } from "@forerunner/state";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  RECALL_GOLDEN,
  RECALL_HOME_NOW,
  type RecallHome,
  type RecallHomeStore,
  seedRecallHome,
} from "../../../testenv/src/bench/recall-home.ts";
import { RecallScope, recallTools } from "../src/conversation/recall.ts";
import { MemoryLoop } from "../src/loop/memory.ts";

/**
 * d1109-chat-recall (run C, ADR 0114), CR-7: the ranking's golden set. Recall ranks in code
 * (BM25 fused with the letter patterns of titles, boosts, strong or weak); over a seeded home of
 * four weeks (testenv/src/bench/recall-home.ts: 2 projects, 24 tasks with 3 renames and 2
 * cancels, 6 sessions, 14 cards, 5 decisions, 5 lessons, a docs folder, 120 conversation lines in
 * English and German, and another person's records) the 24 questions a person asks find their
 * record in the first three hits (recall@3 at least 0.9) and early (MRR at least 0.75); a dated
 * question's hits lie in its window; no hit is another person's or from a project not named.
 */

const folders: string[] = [];
let store: StateStore;
let home: RecallHome;
let clock: SimulatedClock;
let human: string;
let alice: string;
let memory: MemoryLoop;
let docs: string;

beforeAll(async () => {
  clock = new SimulatedClock("2026-10-19T06:00:00.000Z");
  store = await openStore({ url: "sqlite::memory:", clock });
  human = (
    await store.human.insert({
      name: "Robin",
      email: "robin@example.test",
      timezone: "Europe/Zurich",
    } as never)
  ).id;
  alice = (
    await store.agent.insert({ name: "Alice", owner_human_id: human, kind: "principal" } as never)
  ).id;
  const root = mkdtempSync(join(tmpdir(), "fr-recall-rank-mem-"));
  docs = mkdtempSync(join(tmpdir(), "fr-recall-rank-docs-"));
  folders.push(root, docs);
  memory = new MemoryLoop({ store, clock, root, humanId: human });
  home = await seedRecallHome({
    store: store as unknown as RecallHomeStore,
    at: (iso) => clock.set(iso),
    humanId: human,
    agentId: alice,
    conversationSession: async (agentId, projectId) =>
      (
        await store.session.insert({
          agent_id: agentId,
          project_id: projectId,
          trigger: "manual",
          plan: {},
          status: "planned",
          summary: "conversation",
          handoff: {},
          runner: "pc",
        } as never)
      ).id,
    recordLesson: async (agentId, projectId, text) => {
      await memory.record({
        agentId,
        sessionId: "seed",
        projectId,
        scope: "agent_private",
        lessons: [{ text }],
      });
    },
    docsRoot: docs,
  });
  expect(clock.nowIso()).toBe(RECALL_HOME_NOW);
});

afterAll(async () => {
  await store.close();
  for (const f of folders) rmSync(f, { recursive: true, force: true });
});

async function ask(input: Record<string, unknown>, projectId: string = home.quote) {
  const [recall] = recallTools({
    store,
    humanId: human,
    agent: await store.agent.mustGet(alice),
    projectId,
    scope: new RecallScope(),
    timeZone: "Europe/Zurich",
    nowMs: clock.now(),
    line: "x",
    countTokens: (t) => Math.ceil(t.length / 4),
    memory,
    docsDirs: async (id) => (id === home.quote ? [docs] : []),
  });
  const out = await recall?.execute(input as never, {} as never);
  return String(out?.content ?? "")
    .split("\n")
    .filter((l) => /^r\d+ \[/.test(l));
}

const DAY = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Zurich",
    weekday: "short",
    day: "numeric",
    month: "short",
  })
    .format(new Date(iso))
    .replace(",", "");

describe("d1109-chat-recall, run C: CR-7 the golden set", () => {
  it("24 questions: recall@3 at least 0.9 and MRR at least 0.75", async () => {
    expect(RECALL_GOLDEN).toHaveLength(24);
    let inThree = 0;
    let rr = 0;
    const misses: string[] = [];
    for (const g of RECALL_GOLDEN) {
      const hits = await ask(g.input);
      const at = hits.findIndex((h) => h.includes(g.expect));
      if (at >= 0 && at < 3) inThree++;
      if (at >= 0) rr += 1 / (at + 1);
      if (at < 0 || at > 0)
        misses.push(
          `${g.ask} -> ${at < 0 ? "not found" : `r${at + 1}`}: ${hits.slice(0, 3).join(" | ")}`,
        );
    }
    const recallAt3 = inThree / RECALL_GOLDEN.length;
    const mrr = rr / RECALL_GOLDEN.length;
    expect(recallAt3, misses.join("\n")).toBeGreaterThanOrEqual(0.9);
    expect(mrr, misses.join("\n")).toBeGreaterThanOrEqual(0.75);
  });

  it("every hit of a dated question lies in its window", async () => {
    for (const g of RECALL_GOLDEN.filter((q) => q.input.from || q.input.to)) {
      const from = Date.parse(`${g.input.from ?? "2026-01-01"}T00:00:00+01:00`);
      const to = Date.parse(`${g.input.to ?? "2026-12-31"}T23:59:59+01:00`);
      const days = new Set<string>();
      for (let t = from; t <= to; t += 3_600_000) days.add(DAY(new Date(t).toISOString()));
      for (const h of await ask(g.input)) {
        const date = /^r\d+ \[[a-z]+, ([^,]+),/.exec(h)?.[1] ?? "";
        expect(days.has(date), `${g.ask}: ${h}`).toBe(true);
      }
    }
  });

  it("no hit is another person's or from a project the question did not name", async () => {
    for (const g of RECALL_GOLDEN) {
      const named = g.input.project;
      for (const h of await ask(g.input)) {
        expect(h).not.toMatch(/Kim|Kai|garden/i);
        const project = /^r\d+ \[[a-z]+, [^,]+, ([^,]+),/.exec(h)?.[1];
        expect([named ?? "Quote Page", "no project"], `${g.ask}: ${h}`).toContain(project);
      }
    }
    for (const words of ["Kim plan logo garden", "garden photos private"])
      for (const h of await ask({ words, project: "all" })) expect(h).not.toMatch(/Kim|garden/i);
  });
});

describe("d1109-chat-recall, run C: the bench walk's finding", () => {
  it("a question is not matched to an earlier question for its question words alone ('what did we decide about the plan?' finds the plan's decision, not a newer 'what is left?')", async () => {
    const { rankRecords } = await import("../src/conversation/recall.ts");
    const record = (
      kind: "decisions" | "conversation",
      title: string,
      body: string,
      at: string,
    ) => ({
      kind,
      key: `${kind}:${title}`,
      at,
      projectId: "p",
      projectName: "Quote Page",
      title,
      earlier: [],
      body,
      who: null,
      open: async () => "",
      link: null,
    });
    const ranked = rankRecords(
      [
        record("decisions", "The plan for Quote Page", "Approved.", "2026-11-15T15:40:00.000Z"),
        record("conversation", "what is left?", "what is left?", "2026-11-15T15:42:00.000Z"),
      ],
      "what did we decide about the plan",
      [],
      { projectId: "p" },
    );
    expect(ranked[0]?.record.title).toBe("The plan for Quote Page");
    expect(ranked.map((h) => h.record.title)).not.toContain("what is left?");
  });
});

/**
 * w8f-chat-tail, wave 8 (W8e-left-54, W8c-left-30: the golden set was not re-run against
 * w8-status-read's 'status' kind): what another Forerunner of the project says on its status
 * issue and merged on GitHub, beside the seeded home's records. "what did ada's Forerunner do?"
 * (a model's recall words: "ada's Forerunner") finds her status records first, and an opened one
 * keeps GitHub's mark (issue_comment), as its search did.
 */
describe("w8f-chat-tail, wave 8: the golden set's status kind (W8e-left-54)", () => {
  const read = (projectId: string) =>
    projectId === home.quote
      ? ({
          at: RECALL_HOME_NOW,
          issue: 1,
          writers: [],
          announced: [
            {
              login: "ada",
              kind: "working",
              title: "Write the quote form in form.html",
              files: ["form.html"],
              seenAt: "2026-11-14T09:00:00.000Z",
              until: "2026-11-14T09:40:00.000Z",
              flagged: false,
            },
          ],
          merged: [
            {
              number: 3,
              title: "Add the price table in prices.html",
              files: ["prices.html"],
              mergedAt: "2026-11-13T15:00:00.000Z",
              login: "ada",
              flagged: false,
            },
          ],
        } as never)
      : null;

  async function search(input: Record<string, unknown>) {
    const scope = new RecallScope();
    const [recall, recallOpen] = recallTools({
      store,
      humanId: human,
      agent: await store.agent.mustGet(alice),
      projectId: home.quote,
      scope,
      timeZone: "Europe/Zurich",
      nowMs: clock.now(),
      line: "x",
      countTokens: (t) => Math.ceil(t.length / 4),
      memory,
      docsDirs: async (id) => (id === home.quote ? [docs] : []),
      githubStatus: async (id) => read(id),
    });
    const found = await recall?.execute(input as never, {} as never);
    return { found, open: (ref: string) => recallOpen?.execute({ ref } as never, {} as never) };
  }

  it("'what did ada's Forerunner do?' ranks her two status records first; the search and an opened status record are GitHub's text (issue_comment)", async () => {
    const { found, open } = await search({ words: "ada's Forerunner" });
    const hits = String(found?.content ?? "")
      .split("\n")
      .filter((l) => /^r\d+ \[/.test(l));
    expect(hits.slice(0, 2).map((h) => /^r\d+ \[([^,]+),/.exec(h)?.[1])).toEqual([
      "status line",
      "status line",
    ]);
    expect(hits.slice(0, 2).join("\n")).toContain("Write the quote form in form.html");
    expect(hits.slice(0, 2).join("\n")).toContain("Add the price table in prices.html");
    expect(found?.untrusted?.source).toBe("issue_comment");
    const opened = await open("r1");
    expect(opened?.untrusted?.source).toBe("issue_comment");
    expect(String(opened?.content ?? "")).toMatch(/ada's Forerunner (?:works on|merged)/);
  });

  it("the golden set holds its thresholds with the status records beside the seeded home's", async () => {
    let inThree = 0;
    let rr = 0;
    for (const g of RECALL_GOLDEN) {
      const { found } = await search(g.input);
      const hits = String(found?.content ?? "")
        .split("\n")
        .filter((l) => /^r\d+ \[/.test(l));
      const at = hits.findIndex((h) => h.includes(g.expect));
      if (at >= 0 && at < 3) inThree++;
      if (at >= 0) rr += 1 / (at + 1);
    }
    expect(inThree / RECALL_GOLDEN.length).toBeGreaterThanOrEqual(0.9);
    expect(rr / RECALL_GOLDEN.length).toBeGreaterThanOrEqual(0.75);
  });
});

/**
 * w8f-chat-tail, wave 8 (W8e-left-54, L4-chat-109): a card that asked several questions keeps
 * every answer on its hit line. Its questions took up to 120 characters of the line, and the
 * 160 characters of the snippet then cut its later answers.
 */
describe("w8f-chat-tail, wave 8: a three-question card's hit holds all three answers (L4-chat-109)", () => {
  it("the hit line of an answered card that asked three long questions shows each answer, within the snippet's 160 characters", async () => {
    const why = "Questions about the delivery service";
    const steps = [
      "Which streets does the delivery service reach on weekdays and on weekends?",
      "What does a delivery cost for an order below CHF 30?",
      "Until what time can a customer order a delivery for the same day?",
    ];
    const answers = ["Old town and the station quarter", "CHF 5.00", "Until 14:00"];
    const card = await store.humanRequest.insert({
      human_id: human,
      project_id: home.quote,
      kind: "decision",
      why,
      steps,
      options: [],
      blocking: false,
      risk: "low",
      change_card: { key: `person_questions:${why}`, outcome: "answered" },
    } as never);
    await store.humanRequest.answer(
      card.id,
      card.version,
      { answers: steps.map((question, i) => ({ question, answer: answers[i] })) } as never,
      human,
    );
    const hits = await ask({ words: "delivery service", kinds: ["cards"] });
    const line = hits.find((h) => h.includes("It asked:")) ?? "";
    for (const a of answers) expect(line, line).toContain(a);
    const snippet = line.slice(line.indexOf("It asked:")).replace(/ \(you\)$/, "");
    expect(snippet.length, snippet).toBeLessThanOrEqual(160);
  });
});

/**
 * w8i-carried-minor, wave 8 (W8h-ct8-minor, review NB6): a card that asked several questions
 * listed its answers as 'Answer: a1; a2; a3.' after its questions joined and cut as one, so once
 * the questions were cut a later answer stood with no question beside it. Each question and its
 * answer now carry the same number, every question cut to its share of the room.
 */
describe("w8i-carried-minor, wave 8: a questions card's hit pairs each answer with its question (W8h-ct8-minor NB6)", () => {
  it("three long questions: the hit line numbers each question and its answer alike, within 160 characters", async () => {
    const why = "Questions about the weekend market";
    const steps = [
      "Which stalls of the weekend market should the page list first, and in what order?",
      "Should the page show the opening hours of each stall or only of the whole market?",
      "Who answers questions sent through the contact form on weekends?",
    ];
    const answers = ["Bread and cheese first", "The whole market only", "Lea on Saturdays"];
    const card = await store.humanRequest.insert({
      human_id: human,
      project_id: home.quote,
      kind: "decision",
      why,
      steps,
      options: [],
      blocking: false,
      risk: "low",
      change_card: { key: `person_questions:${why}`, outcome: "answered" },
    } as never);
    await store.humanRequest.answer(
      card.id,
      card.version,
      { answers: steps.map((question, i) => ({ question, answer: answers[i] })) } as never,
      human,
    );
    const hits = await ask({ words: "weekend market", kinds: ["cards"] });
    const line = hits.find((h) => h.includes("It asked:")) ?? "";
    const snippet = line.slice(line.indexOf("It asked:")).replace(/ \(you\)$/, "");
    expect(snippet.length, snippet).toBeLessThanOrEqual(160);
    // Before: 'It asked: Which stalls ... | Should the page show the opening hours… Answer: Bread
    // and cheese first; The whole market only; Lea on Saturdays.' (the third question gone).
    expect(snippet, snippet).toMatch(/^It asked: 1\) Which.* 2\) Should.* 3\) Who.* Answers: /);
    expect(snippet).toContain(
      "Answers: 1) Bread and cheese first; 2) The whole market only; 3) Lea on Saturdays.",
    );
  });
});
