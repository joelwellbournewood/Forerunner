import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, systemClock } from "@forerunner/platform";
import { modelIdFor } from "@forerunner/runtime";
import { FakeProvider, textReply } from "@forerunner/testenv";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CHAT_EXAM } from "../../../testenv/src/bench/chat-exam.ts";
import { budgetLine } from "../src/budget.ts";
import {
  EXAM_ORDER,
  type ExamAnswer,
  type ExamWorld,
  faultsOf,
  judge,
  languageOf,
  openExam,
  ShiftedClock,
  summaryOf,
} from "../src/chat-exam.ts";
import { DRY_RUN_PRICING, dryRunCredentials } from "../src/dry-run.ts";
import { composeLive, type LiveHarness } from "../src/harness.ts";
import { liveEnabled, reportDir, SKIP_REASON, writeReport } from "../src/report.ts";

/**
 * The chat exam (W3): 60 questions with the right answer written down first, asked through the
 * daemon's own routes over the seeded home and graded by code and by a judge model. The dry half
 * holds the truths against the app's own screens, so a wrong truth never grades a right answer.
 *
 * `FORERUNNER_EXAM_CHAT=<tier>/<effort>` (for example `sonnet/low`) runs it with Chat on that
 * model, `FORERUNNER_EXAM_ONLY=S01,H02` asks those questions only, `FORERUNNER_EXAM_BAR=1` holds
 * the results to the bar of the plan (before the change they are only written down), and
 * `FORERUNNER_EXAM_REGRADE=<report.json>` grades a kept report again with the truths of today.
 */
const LIVE = liveEnabled();
const live = it.skipIf(!LIVE);
const JUDGE_TIER = "sonnet";

describe("the chat exam's truths are what the screens say (no model)", () => {
  let h: LiveHarness;
  let world: ExamWorld;
  beforeAll(async () => {
    const clock = new ShiftedClock();
    h = await composeLive({
      clock,
      identity: { timezone: "Europe/Zurich" },
      credentials: dryRunCredentials(),
      ledgerPath: join(mkdtempSync(join(tmpdir(), "fr-exam-dry-")), "spend.json"),
      pricing: DRY_RUN_PRICING,
      inner: new FakeProvider({
        latency: "none",
        replies: [{ ...textReply("Four tasks are done."), times: 20 }],
      }),
    });
    world = await openExam(h, clock);
  }, 120_000);
  afterAll(async () => {
    await h?.close();
  });

  it("60 questions, each once", () => {
    expect(CHAT_EXAM).toHaveLength(60);
    expect(new Set(CHAT_EXAM.map((q) => q.id)).size).toBe(60);
    expect(EXAM_ORDER).toHaveLength(60);
  });

  it("the tasks, the money and the open cards", async () => {
    const statuses = async (id: string) => {
      const tasks = (await world.request(`/projects/${id}/tasks`)) as {
        title: string;
        status: string;
      }[];
      const of = (s: string) => tasks.filter((t) => t.status === s).map((t) => t.title);
      return { done: of("done"), ready: of("ready"), failed: of("failed"), off: of("cancelled") };
    };
    const quote = await statuses(world.home.quote);
    expect(quote.done).toHaveLength(4);
    expect(quote.ready).toHaveLength(9);
    expect(quote.failed.sort()).toEqual([
      "Style the page in styles.css",
      "Translate the page into German",
    ]);
    expect(quote.off).toEqual(["Add keyboard shortcuts"]);
    const bakery = await statuses(world.home.bakery);
    expect(bakery.done).toHaveLength(2);
    expect(bakery.failed).toEqual(["Make the map to the shop"]);
    const spent = async (query: string) =>
      ((await world.request(`/costs?${query}`)) as { totals: { usdMicro: number } }).totals
        .usdMicro;
    expect(await spent(`projectId=${world.home.quote}`)).toBe(1_400_000);
    const november = "from=2026-10-31T23:00:00.000Z&to=2026-11-30T23:00:00.000Z";
    expect(await spent(`projectId=${world.home.quote}&${november}`)).toBe(650_000);
    expect(await spent(`projectId=${world.home.bakery}&${november}`)).toBe(260_000);
    expect(await spent("to=2026-10-31T23:00:00.000Z")).toBe(870_000);
    const human = await h.app.store.human.mustGet(h.app.human.id);
    expect(human.monthly_cap_usd_micro).toBe(150_000_000);
    const open = (await h.app.store.humanRequest.list({ status: "open" }, { limit: 100 })).map(
      (r) => r.why,
    );
    expect(open.sort()).toEqual([
      "Is the order form for pickup only?",
      "May the page track visits?",
      "Should the menu list allergens?",
      "Which phone should the check use?",
    ]);
  });

  it("an answer is graded by what it says, its language and what changed", async () => {
    const question = CHAT_EXAM.find((q) => q.id === "S01");
    if (!question) throw new Error("S01");
    const a = await world.ask(question);
    expect(a.shown).toContain("Four tasks are done.");
    expect(a.faults).toEqual([]);
    expect(languageOf('Die Aufgabe "Write the guide" ist fertig.')).toBe("de");
    expect(languageOf('The task "Das Logo ist nicht für die Seite" is done.')).toBe("en");
  });
});

describe(`the chat exam, live (W3)${LIVE ? "" : ` (${SKIP_REASON})`}`, () => {
  let h: LiveHarness;
  let world: ExamWorld;
  let dir = "";
  const answers: ExamAnswer[] = [];
  const chat = process.env.FORERUNNER_EXAM_CHAT?.trim() ?? "";

  beforeAll(async () => {
    if (!LIVE) return;
    dir = reportDir();
    const clock = new ShiftedClock();
    h = await composeLive({
      clock,
      spendClock: systemClock,
      identity: { timezone: "Europe/Zurich" },
    });
    world = await openExam(h, clock);
    if (chat) {
      const [tier, effort] = chat.split("/");
      const agent = await h.app.store.agent.mustGet(h.app.agent.id);
      await h.app.store.agent.patch(agent.id, {
        model_config: { ...agent.model_config, modes: { text_chat: { tier, effort } } },
      } as never);
    }
    console.log(`live run ${h.run}; reports in ${dir}; ${budgetLine(h.budget)}`);
  });
  afterAll(async () => {
    if (!h) return;
    const file = writeReport(dir, `chat-exam${chat ? `-${chat.replace("/", "-")}` : ""}`, {
      run: h.run,
      chat: chat || "as shipped",
      summary: summaryOf(answers),
      answers,
      totals: h.provider.totals(),
    });
    console.log(`report ${file}`);
    await h.close();
  });

  live("60 questions: right, true about what changed, in the person's language", async () => {
    const kept = process.env.FORERUNNER_EXAM_REGRADE;
    const old = kept
      ? (JSON.parse(readFileSync(kept, "utf8")) as { answers: ExamAnswer[] }).answers
      : [];
    const only = process.env.FORERUNNER_EXAM_ONLY?.split(",").map((s) => s.trim());
    for (const q of EXAM_ORDER.filter((x) => !only || only.includes(x.id))) {
      const again = old.find((x) => x.id === q.id);
      if (kept && !again) continue;
      const a = again ?? (await world.ask(q));
      if (again) {
        again.truth = q.truth;
        again.before ??= [];
        again.faults = faultsOf(q, again);
      }
      a.judged = await judge(
        h.provider,
        modelIdFor(JUDGE_TIER, "anthropic", h.app.modelConfig().ladder),
        a,
      );
      answers.push(a);
      const bad = !a.judged.correct || a.judged.falseAction || a.judged.machinery;
      console.log(
        `${a.id} ${a.faults.length || bad ? "FAIL" : "ok  "} ${a.totalMs} ms, $${a.usd.toFixed(4)}: ${a.ask}` +
          (a.faults.length || bad
            ? `\n    said: ${a.shown.replace(/\n/g, " / ").slice(0, 400)}\n    code: ${a.faults.join("; ") || "ok"}\n    judge: ${JSON.stringify(a.judged)}`
            : ""),
      );
    }
    const s = summaryOf(answers);
    console.log(JSON.stringify(s, null, 2));
    if (process.env.FORERUNNER_EXAM_BAR !== "1") return;
    expect(s.falseActions, "claims of something that did not happen").toBe(0);
    expect(s.wrongLanguage).toBe(0);
    expect(s.replaced, "answers shown and then replaced").toBe(0);
    expect(s.right / s.asked, "right answers").toBeGreaterThanOrEqual(11 / 12);
    expect(s.signMsWorst, "a sign of work within a second").toBeLessThanOrEqual(1000);
  });
});
