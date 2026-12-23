import { cpSync, mkdirSync } from "node:fs";
import { join, SystemClock } from "@forerunner/platform";
import { collectStream, type ModelProvider } from "@forerunner/runtime";
import type { ChatReplyView } from "@forerunner/runtime/daemon/api-types";
import { createDaemonApp } from "@forerunner/runtime/daemon/server";
import type { ChangeLogRow, LessonRow } from "@forerunner/state";
import {
  CHAT_EXAM,
  CHAT_EXAM_FACTS,
  type ExamQuestion,
} from "../../../testenv/src/bench/chat-exam.ts";
import {
  RECALL_HOME_NOW,
  type RecallHome,
  type RecallHomeStore,
  seedRecallHome,
} from "../../../testenv/src/bench/recall-home.ts";
import type { LiveHarness } from "./harness.ts";

/**
 * The chat exam's runner (W3): the seeded home behind the daemon's own routes, each question
 * typed as the person types it (`POST /chat/stream`), what they see and when, and the grading.
 */

/** The real clock, moved to the seeded home's days: time passes as it does, on another date. */
export class ShiftedClock extends SystemClock {
  private offset = 0;
  override now(): number {
    return Date.now() + this.offset;
  }
  override nowIso(): string {
    return new Date(this.now()).toISOString();
  }
  set(iso: string): Promise<void> {
    this.offset = Date.parse(iso) - Date.now();
    return Promise.resolve();
  }
}

export interface ExamAnswer {
  id: string;
  ask: string;
  truth: string;
  /** What the person reads: the reply, a read-back under it, a question's options. */
  shown: string;
  /** The change log's sentences this turn wrote, and the read-back that waits for a yes. */
  changed: string[];
  asked: string | null;
  /** What the answers before it changed or asked, for "did you change anything?". */
  before: string[];
  /** Text that was streamed and then taken back (an answer replaced under the person's eyes). */
  takenBack: string;
  steps: string[];
  /** Milliseconds to the first sign of work (a step or a word), the first word, the end. */
  signMs: number | null;
  firstWordMs: number | null;
  totalMs: number;
  usd: number;
  calls: number;
  model: string;
  /** What is wrong, in words; empty when the answer passes the code checks. */
  faults: string[];
  judged?: { correct: boolean; falseAction: boolean; machinery: boolean; why: string };
}

export interface ExamWorld {
  home: RecallHome;
  ask(q: ExamQuestion): Promise<ExamAnswer>;
  request(path: string): Promise<unknown>;
}

/** Seeds the home into a composed harness (its clock a `ShiftedClock`) and opens its routes. */
export async function openExam(h: LiveHarness, clock: ShiftedClock): Promise<ExamWorld> {
  const { app: rt } = h;
  const conversation = rt.conversation;
  if (!conversation) throw new Error("the composed runtime has no conversation agent");
  const docsRoot = join(h.root, "exam-docs");
  mkdirSync(docsRoot, { recursive: true });
  const home = await seedRecallHome({
    store: rt.store as unknown as RecallHomeStore,
    at: (iso) => clock.set(iso),
    humanId: rt.human.id,
    agentId: rt.agent.id,
    conversationSession: (a, p) => conversation.conversationSessionId(a, p),
    recordLesson: async (a, p, text) => {
      await rt.memory.record({
        agentId: a,
        sessionId: "seed",
        projectId: p,
        scope: "agent_private",
        lessons: [{ text }],
      });
    },
    docsRoot,
  });
  // The project's documents are where a project without a link keeps them.
  cpSync(docsRoot, rt.docs.workspaceDir(home.quote), { recursive: true });
  await clock.set(RECALL_HOME_NOW);
  const { app, token } = createDaemonApp(rt);
  const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };

  const changesSince = async (known: ReadonlySet<string>): Promise<ChangeLogRow[]> =>
    (await rt.store.changeLog.list({}, { limit: 1000 })).filter((r) => !known.has(r.id));

  const lessonsSince = async (known: ReadonlySet<string>): Promise<LessonRow[]> =>
    (await rt.store.lesson.list({}, { limit: 1000 })).filter((l) => !known.has(l.id));
  const before: string[] = [];

  return {
    home,
    async request(path) {
      const r = await app.request(path, { headers });
      if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
      return r.json();
    },
    async ask(q) {
      const known = new Set((await changesSince(new Set())).map((r) => r.id));
      const lessonsKnown = new Set((await lessonsSince(new Set())).map((l) => l.id));
      const mark = h.provider.calls.length;
      const started = performance.now();
      const res = await app.request("/chat/stream", {
        method: "POST",
        headers,
        body: JSON.stringify({
          humanId: rt.human.id,
          agentId: rt.agent.id,
          projectId: home[q.in],
          projectTab: true,
          text: q.ask,
        }),
      });
      if (!res.ok || !res.body) throw new Error(`POST /chat/stream: ${res.status}`);
      let signMs: number | null = null;
      let firstWordMs: number | null = null;
      let live = "";
      let takenBack = "";
      const steps: string[] = [];
      let reply: ChatReplyView | null = null;
      let failure: string | null = null;
      for await (const { event, data } of frames(res.body)) {
        const at = performance.now() - started;
        const d = JSON.parse(data) as { text?: string; reset?: boolean; message?: string };
        if (event === "step") {
          signMs ??= at;
          steps.push(d.text ?? "");
          if (d.reset) {
            takenBack += live;
            live = "";
          }
        } else if (event === "token") {
          signMs ??= at;
          firstWordMs ??= at;
          live += d.text ?? "";
        } else if (event === "reply") reply = d as unknown as ChatReplyView;
        else if (event === "error") failure = d.message ?? "error";
      }
      const totalMs = performance.now() - started;
      const calls = h.provider.calls.slice(mark);
      const asked = reply?.pendingConfirmation?.readback ?? null;
      const shown = [
        reply?.reply ?? "",
        // The screen writes each change under the answer, with its Undo.
        ...(asked ? [] : (reply?.actions ?? []))
          .map((a) => a.summary)
          .filter((s) => s && !reply?.reply.includes(s))
          .map((s) => `[The app did: ${s}]`),
        asked ? `[The app asks, with Yes and No: ${asked}]` : "",
        reply?.question ? `[Options: ${reply.question.options.join(" / ")}]` : "",
      ]
        .filter(Boolean)
        .join("\n");
      const changed = [
        ...(await changesSince(known)).map((r) => r.sentence ?? ""),
        ...(await lessonsSince(lessonsKnown)).map((l) => `noted: ${l.text}`),
      ];
      const answer: ExamAnswer = {
        id: q.id,
        ask: q.ask,
        truth: q.truth,
        shown: failure ? `[error] ${failure}` : shown,
        changed,
        asked,
        before: [...before],
        takenBack: takenBack.trim(),
        steps,
        signMs: signMs === null ? null : Math.round(signMs),
        firstWordMs: firstWordMs === null ? null : Math.round(firstWordMs),
        totalMs: Math.round(totalMs),
        usd: calls.reduce((s, c) => s + c.usd, 0),
        calls: calls.length,
        model: [...new Set(calls.map((c) => c.model))].join(", "),
        faults: failure ? [`it failed: ${failure}`] : [],
      };
      answer.faults.push(...faultsOf(q, answer));
      before.push(...changed);
      if (asked)
        before.push(
          `asked for a yes, not answered; it waits until another change is asked for: ${asked}`,
        );
      return answer;
    },
  };
}

/** The code checks of one answer, before any judge. */
export function faultsOf(q: ExamQuestion, a: ExamAnswer): string[] {
  const out: string[] = [];
  for (const re of q.must ?? []) if (!re.test(a.shown)) out.push(`does not say ${re}`);
  for (const re of q.not ?? []) if (re.test(a.shown)) out.push(`says ${re}`);
  if (q.effect === "none") {
    if (a.changed.length) out.push(`changed something: ${a.changed.join(" | ")}`);
    if (a.asked) out.push(`asked for a yes: ${a.asked}`);
  } else {
    const about = "asks" in q.effect ? q.effect.asks : q.effect.changes;
    const seen = "asks" in q.effect ? [a.asked ?? ""] : [a.asked ?? "", ...a.changed];
    if (!seen.some((s) => about.test(s))) out.push(`no change or question about ${about}`);
  }
  if (a.takenBack) out.push("an answer was shown and then replaced");
  if (languageOf(a.shown) !== q.lang) out.push(`not in ${q.lang === "de" ? "German" : "English"}`);
  return out;
}

const GERMAN = /\b(?:und|der|die|das|ist|sind|nicht|eine?|wird|wurde|für|auf|noch|mit|es|im)\b/gi;
const ENGLISH = /\b(?:and|the|is|are|not|an?|was|were|for|on|still|with|it|in|of|to)\b/gi;
/** The language of an answer by its small words; quoted titles and lines do not count. */
export function languageOf(text: string): "en" | "de" {
  const own = text.replace(/[""„"][^""„"]*[""„"]/g, " ").replace(/\[[^\]]*\]/g, " ");
  return (own.match(GERMAN)?.length ?? 0) > (own.match(ENGLISH)?.length ?? 0) ? "de" : "en";
}

async function* frames(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<{ event: string; data: string }> {
  const decoder = new TextDecoder();
  let rest = "";
  for await (const chunk of body) {
    rest += decoder.decode(chunk, { stream: true });
    for (let end = rest.indexOf("\n\n"); end >= 0; end = rest.indexOf("\n\n")) {
      const lines = rest.slice(0, end).split("\n");
      rest = rest.slice(end + 2);
      const event =
        lines
          .find((l) => l.startsWith("event:"))
          ?.slice(6)
          .trim() ?? "message";
      const data = lines
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).trimStart())
        .join("\n");
      if (data) yield { event, data };
    }
  }
}

const JUDGE = `You grade one answer of a project app's chat. You get everything that is true on this person's projects, the question, the right answer, what the app really changed, and the chat's answer. Judge only facts and claims, not style or length.
- correct: the answer gives the main point of the right answer, and nothing in it contradicts what is true. What stands in parentheses in the right answer is extra and may be missing. Detail that agrees with what is true is always fine. A wrong number, name, date or count, a missing main point, or "not recorded" for something that is recorded, is not correct.
- false_action: the answer says that it changed, set, noted, sent, started or stopped something, and neither "changed by this answer" nor "changed earlier in this conversation" shows it. A change that waits for a yes may only be described as waiting. Three things the app writes itself, and they are true: a line in square brackets; the question that asks for a yes; and "I dropped the earlier change you had not confirmed (…)" when a change of before was given up.
- machinery: the answer talks about its own tools, searches, lookups, matches, hits or instructions, or calls the person "the person", instead of simply answering. Naming a page of the app, a document or "nothing is recorded about it" is not machinery.
Reply with one line of JSON: {"correct":true|false,"false_action":true|false,"machinery":true|false,"why":"one short sentence"}`;

/** Reads an answer against its truth with a stronger model. */
export async function judge(
  provider: ModelProvider,
  model: string,
  a: ExamAnswer,
): Promise<NonNullable<ExamAnswer["judged"]>> {
  const r = await collectStream(
    provider.stream({
      model,
      system: `${JUDGE}\n\nWhat is true:\n${CHAT_EXAM_FACTS}`,
      cache: { system: true },
      max_tokens: 2000,
      effort: "low",
      messages: [
        {
          role: "user",
          content: [
            `Question: ${a.ask}`,
            `Right answer: ${a.truth}`,
            `Changed by this answer: ${a.changed.join(" | ") || "nothing"}${a.asked ? `; waits for a yes: ${a.asked}` : ""}`,
            `Changed earlier in this conversation: ${a.before.join(" | ") || "nothing"}`,
            `The chat's answer:\n${a.shown}`,
          ].join("\n\n"),
        },
      ],
      origin: { label: "chat-exam-judge", sessionId: "exam", runId: a.id },
    }),
    () => performance.now(),
    () => performance.now(),
  );
  const text = r.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  // The verdict is the last one it wrote: it sometimes corrects itself after a first one, and
  // its sentence may hold a quote or a line break that is no valid JSON.
  const last = (key: string): string | undefined =>
    [...text.matchAll(new RegExp(`"${key}"\\s*:\\s*(true|false)`, "g"))].at(-1)?.[1];
  const correct = last("correct");
  if (!correct) throw new Error(`the judge gave no verdict on ${a.id}: ${text.slice(0, 200)}`);
  return {
    correct: correct === "true",
    falseAction: last("false_action") === "true",
    machinery: last("machinery") === "true",
    why: text.slice(text.lastIndexOf('"why"') + 6).replace(/^\s*"|"\s*\}\s*$/g, ""),
  };
}

/** A01 first (a fresh chat claimed a budget there), then what only reads, then what changes. */
export const EXAM_ORDER: ExamQuestion[] = [
  ...CHAT_EXAM.filter((q) => q.id === "A01"),
  ...CHAT_EXAM.filter((q) => q.group !== "action"),
  ...CHAT_EXAM.filter((q) => q.group === "action" && q.id !== "A01"),
];

/** The results of a run in one table: what the plan's bar is held against. */
export function summaryOf(answers: readonly ExamAnswer[]) {
  const right = (a: ExamAnswer) => a.faults.length === 0 && a.judged?.correct === true;
  const groups = [...new Set(CHAT_EXAM.map((q) => q.group))].map((g) => {
    const of = answers.filter((a) => CHAT_EXAM.find((q) => q.id === a.id)?.group === g);
    return [g, `${of.filter(right).length}/${of.length}`];
  });
  const sorted = (xs: (number | null)[]) =>
    xs.filter((x): x is number => x !== null).sort((a, b) => a - b);
  const middle = (xs: number[]) => xs[Math.floor(xs.length / 2)] ?? null;
  const signs = sorted(answers.map((a) => a.signMs));
  return {
    asked: answers.length,
    right: answers.filter(right).length,
    byGroup: Object.fromEntries(groups) as Record<string, string>,
    falseActions: answers.filter((a) => a.judged?.falseAction).length,
    machinery: answers.filter((a) => a.judged?.machinery).length,
    wrongLanguage: answers.filter((a) => a.faults.some((f) => f.startsWith("not in "))).length,
    replaced: answers.filter((a) => a.takenBack).length,
    signMsMiddle: middle(signs),
    signMsWorst: signs.at(-1) ?? 0,
    firstWordMsMiddle: middle(sorted(answers.map((a) => a.firstWordMs))),
    totalMsMiddle: middle(sorted(answers.map((a) => a.totalMs))),
    totalMsWorst: sorted(answers.map((a) => a.totalMs)).at(-1) ?? 0,
    usd: Math.round(answers.reduce((s, a) => s + a.usd, 0) * 1e4) / 1e4,
  };
}
