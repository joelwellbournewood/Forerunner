import { formatChf, usdToChfMicro } from "@forerunner/billing";
import { emptyChangeSummary } from "@forerunner/capabilities/githost/pr-executor";
import { signoffCard } from "@forerunner/critic";
import type { HumanRequestRow, TaskRow } from "@forerunner/state";
import { describe, expect, it } from "vitest";
import { eventAudience, REVIEW_RESUMED_EVENT } from "../src/daemon/event-audience.ts";
import { personLine } from "../src/daemon/event-lines.ts";
import { projectStatusLine } from "../src/daemon/project-status.ts";
import { leftOpenCardTitle, requestWords } from "../src/daemon/request-words.ts";
import { startBlocked } from "../src/daemon/start-blocked.ts";
import { runOutcomeWords } from "../src/daemon/task-display.ts";
import {
  LEFT_TO_YOU_LABELS,
  type TaskDisplayContext,
  taskDisplay,
  WAITING_FOR_YOUR_MERGE,
} from "../src/daemon/task-words.ts";
import { describeEvent } from "../src/daemon/views.ts";
import { headMovedSentence, leftOpenSteps } from "../src/loop/merge.ts";
import { OWED_FOLDER_LABEL } from "../src/loop/merge-mode.ts";
import { budgetStopTitle, continueLabel } from "../src/session/budget-card.ts";
import { limitWords, wrapUpSentWords } from "../src/session/budget-pause.ts";
import {
  nothingRunsYetSentence,
  startKeepsWaitSentence,
  waitSentence,
  waitThenStartSentence,
} from "../src/session/credential-wait.ts";
import { flaggedSearchNote } from "../src/session/executor.ts";
import { aboutWords } from "../src/session/money-words.ts";
import { sessionResultLines, stopWords } from "../src/session/result.ts";
import { blockedOfHandoff, endedStatusText } from "../src/session/stop-words.ts";

/** USD micro to CHF text at the test's rate, as the executor's chfText (before moneyWords). */
const chf = (usdMicro: number) => formatChf(usdToChfMicro(usdMicro, 0.8));

/**
 * w15-words (wave 15 run B): each sentence a person reads, at the function that writes it
 * (design §5). The screens' and routes' cases are in apps/ui/test (real-daemon-core.test.ts and the
 * UI suites), each in a block of the same name.
 */
describe("w15-words, wave 15 run B", () => {
  describe("W15-56: a task paused before it wrote anything", () => {
    const paused = (): TaskRow =>
      ({
        id: "t1",
        title: "Write the guide for members",
        status: "needs_human",
        reason: '"Write the guide for members" paused at its budget of CHF 0.01.',
        depends_on: [],
        pr_url: null,
        author_agent: "agent_1",
        author_human: null,
      }) as unknown as TaskRow;
    const budgetCard = (extra: Record<string, unknown> = {}) =>
      ({
        id: "req_1",
        kind: "approval",
        why: '"Write the guide for members" paused at its budget of CHF 0.01.',
        steps: [],
        options: ["Continue (CHF 0.01 more)", "Cancel task"],
        status: "open",
        answer: null,
        change_card: {
          key: "task:budget_stop",
          task_id: "t1",
          title: '"Write the guide for members" paused at its budget of CHF 0.01',
          source: "task_budget",
          continue_usd_micro: 12_500,
          chf_per_usd: 0.8,
          done: "",
          left: [],
          ...extra,
        },
      }) as unknown as HumanRequestRow;
    const ctx = (heldWork?: Set<string>): TaskDisplayContext =>
      ({
        tasks: new Map([["t1", paused()]]),
        cards: new Map([["t1", budgetCard()]]),
        sandboxReady: true,
        runs: new Map(),
        agentNames: new Map(),
        ...(heldWork ? { heldWork } : {}),
      }) as unknown as TaskDisplayContext;

    it("the row says nothing is set aside unless its run wrote something", () => {
      const none = taskDisplay(paused(), ctx());
      expect(none.label).toBe("Paused at its budget");
      expect(none.cancelWork).toBeUndefined();
      const held = taskDisplay(paused(), ctx(new Set(["t1"])));
      expect(held.cancelWork).toBe(
        "Its work so far is set aside unless a later task built on it; Undo brings it back.",
      );
    });

    it("the card says it stopped before it wrote anything and Cancel only drops it", () => {
      const cancel = (w: ReturnType<typeof requestWords>) =>
        w.choices.find((c) => c.label === "Cancel task")?.explain;
      const empty = requestWords(budgetCard(), { heldWork: false });
      expect(empty.body).toBe("It stopped before it wrote anything.");
      expect(cancel(empty)).toBe("Drops it.");
      const waits = requestWords(budgetCard(), {
        heldWork: false,
        waiting: ["Check the guide reads well"],
      });
      expect(waits.body).toBe(
        'It stopped before it wrote anything. "Check the guide reads well" waits on it.',
      );
      expect(cancel(waits)).toBe('Drops it; "Check the guide reads well" will be stuck.');
      expect(cancel(requestWords(budgetCard(), { heldWork: false, waiting: ["A", "B"] }))).toBe(
        "Drops it; the 2 tasks after it will be stuck.",
      );
      // A run that wrote something keeps the set-aside line (and the kept work).
      const wrote = requestWords(budgetCard(), { heldWork: true });
      expect(wrote.body).toBe(
        "It stopped before it could say where it stood; its work so far is kept.",
      );
      expect(cancel(wrote)).toBe(
        "Drops it; its work is set aside unless a later task built on it.",
      );
      // Its own note is data and stays, whatever it wrote: listed whole under the body
      // (l3-handoff-checks, L3-research-2; before, the body's "Done: members.md has an outline.").
      const noted = requestWords(budgetCard({ done: "members.md has an outline" }), {
        heldWork: false,
      });
      expect(noted.lists).toEqual([
        { label: "Where it stopped", items: ["members.md has an outline"] },
      ]);
      expect(noted.body).toBeNull();
    });
  });

  describe("W15-74: an amount under a centime never reads CHF 0.00", () => {
    // USD 0.004 is CHF 0.0032 at the test's rate: above zero, under a centime.
    const tiny = 4_000;

    it("aboutWords: an estimate says 'about' only where it adds something", () => {
      expect(aboutWords("CHF 0.40", 400_000)).toBe("about CHF 0.40");
      expect(aboutWords("CHF 0.00", 3_200)).toBe("less than CHF 0.01");
      expect(aboutWords("CHF 0.00", 0)).toBe("about CHF 0.00");
    });

    it("the budget card's title, button and reasons", () => {
      const stop = { capUsdMicro: tiny, source: "task_budget" as const, specialist: "coder" };
      expect(budgetStopTitle({ title: "Write the note" }, stop, 0.8)).toBe(
        '"Write the note" paused at its budget of less than CHF 0.01',
      );
      expect(budgetStopTitle({ title: "Write the note" }, { ...stop, capUsdMicro: 0 }, 0.8)).toBe(
        '"Write the note" paused at its budget of CHF 0.00',
      );
      expect(continueLabel(tiny, 0.8)).toBe("Continue (less than CHF 0.01 more)");
      expect(continueLabel(12_500, 0.8)).toBe("Continue (CHF 0.01 more)");
      // The card's Continue line reads the same rule.
      const words = requestWords(
        {
          id: "r",
          kind: "approval",
          why: "",
          steps: [],
          options: ["Continue (less than CHF 0.01 more)", "Cancel task"],
          status: "open",
          answer: null,
          change_card: {
            key: "task:budget_stop",
            source: "task_budget",
            continue_usd_micro: tiny,
            chf_per_usd: 0.8,
            done: "",
            left: [],
          },
        } as unknown as HumanRequestRow,
        {},
      );
      expect(words.choices[0]?.explain).toBe(
        "Adds less than CHF 0.01 to its budget and starts a session that goes on from where it stopped.",
      );
    });

    it("the session log's start and plan lines, and the session's result", () => {
      const started = describeEvent(
        "task.started",
        { taskId: "t1", title: "Write the note", specialist: "coder", estimateUsdMicro: tiny },
        0.8,
      );
      expect(started).toContain("(less than CHF 0.01)");
      expect(started).not.toMatch(/CHF 0\.00|about less/);
      const planned = describeEvent("session.planned", { items: 1, estimateUsdMicro: tiny }, 0.8);
      expect(planned).toContain("less than CHF 0.01");
      expect(planned).not.toMatch(/CHF 0\.00|about less/);
      const base = {
        outcome: {
          done: [{ id: "t0", title: "Write the intro" }],
          failed: [],
          needsYou: [],
          leftOver: [],
          waiting: [],
          waitingForDocker: [],
          stopReason: "budget_exceeded",
          spentChfMicro: 3_000,
        },
        inReview: [],
        leftOutForBudget: [{ id: "t1", title: "Write the note", estimateChfMicro: 3_200 }],
        sessionCapChfMicro: 4_000,
        openTasks: 1,
      };
      const left = sessionResultLines(base as never).join(" ");
      expect(left).toContain(
        'Left for next time: "Write the note" (less than CHF 0.01); this session\'s less than CHF 0.01 was used.',
      );
      expect(left).not.toContain("CHF 0.00");
      // d1109-oversize-start (D4): a task larger than the work budget runs, so the W6-23 line
      // ('Nothing could run: "Write the note" needs less than CHF 0.01, more than this
      // session's work budget of less than CHF 0.01.') is gone; one the tasks before it leave too
      // little for says why it waits, with the same money rule (d1109-oversize-pause, OP-0: the
      // second larger task of before, "one_large", now comes after the first).
      const waits = sessionResultLines({
        ...base,
        leftOutForBudget: [
          { id: "t1", title: "Write the note", estimateChfMicro: 3_200, reason: "no_room" },
        ],
        workBudgetChfMicro: 3_000,
      } as never).join(" ");
      expect(waits).toContain(
        '"Write the note" needs less than CHF 0.01, more than this session\'s work budget: the tasks before it leave too little to start it, so it waits for the next session.',
      );
      expect(waits).not.toContain("CHF 0.00");
      expect(stopWords("budget_project", 3_000)).toBe(
        "Ended before the project's budget of less than CHF 0.01 ran out.",
      );
    });

    it("the Start check no longer refuses a task larger than the budget (d1109-oversize-start, D4)", () => {
      // Before: 'Nothing can run within this budget: "Write the note" needs less than CHF 0.01.'
      // with Start off. Now the session takes it (`oversized`), and the warning is the daemon's
      // sentence of it (oversize-words.test.ts says "less than CHF 0.01" for such an amount).
      const blocked = startBlocked(
        {
          runnable: [],
          ready: 1,
          waiting: [],
          overBudget: [
            { taskId: "t1", title: "Write the note", estimateUsdMicro: tiny, reason: "oversized" },
          ],
          oversized: {
            taskId: "t1",
            title: "Write the note",
            estimateUsdMicro: tiny,
            roomUsdMicro: tiny - 1,
            after: false,
          },
        } as never,
        { stopped: false, hasModel: true, projectId: "p1", chfPerUsd: 0.8 } as never,
      );
      expect(blocked).toBeNull();
    });

    it("the wrap-up note says 'less than CHF 0.01' at most once (W15B-77)", () => {
      const line = { capUsdMicro: 6_000, lineUsdMicro: 4_000, reserveUsdMicro: 2_000 } as never;
      const tinyAll = wrapUpSentWords("coder", 3_000, 6_000, line, chf);
      expect(tinyAll).toBe(
        "Told the coder to wrap up: it may spend less than CHF 0.01, and its next step could leave too little to finish.",
      );
      expect(tinyAll.match(/less than CHF 0\.01/g)).toHaveLength(1);
      expect(wrapUpSentWords("coder", 3_000, 6_000, undefined, chf)).toBe(
        "Told the coder to wrap up: it may spend less than CHF 0.01.",
      );
      // One amount under a centime: each amount said, that one once.
      expect(
        wrapUpSentWords(
          "coder",
          3_000,
          500_000,
          { capUsdMicro: 500_000, lineUsdMicro: 400_000, reserveUsdMicro: 100_000 } as never,
          chf,
        ),
      ).toBe(
        "Told the coder to wrap up: it spent less than CHF 0.01 of CHF 0.40, and its next step could take it past CHF 0.32.",
      );
    });
  });

  describe("W15B-12: the Done line counts every task whose accepted work needs the person", () => {
    const line = (...labels: string[]) => {
      const tasks = labels.map((_, i) => ({
        id: `t${i}`,
        title: `Task ${i}`,
        status: "done" as const,
        depends_on: [],
      }));
      return projectStatusLine({
        projectId: "p1",
        tasks,
        displays: new Map(
          labels.map((label, i) => [`t${i}`, { key: "done", label, tone: "good" } as never]),
        ),
        cards: [],
        plan: null,
        working: null,
        folder: "/work/p1",
      });
    };
    const overview = { kind: "link", label: "Open Overview", to: "/projects/p1" };

    it("plain waits keep their words; every other wait is said as needing the person", () => {
      expect(line(WAITING_FOR_YOUR_MERGE, WAITING_FOR_YOUR_MERGE)).toMatchObject({
        text: "Done: all 2 tasks. 2 pull requests wait for you to merge.",
        action: overview,
      });
      expect(
        line(WAITING_FOR_YOUR_MERGE, OWED_FOLDER_LABEL, "Accepted · pull request closed"),
      ).toMatchObject({
        // w8i-redo-minor-a (W8h-wr7-doneline): within 80 characters, a noun on every count.
        text: "Done: all 3 tasks. 1 pull request and 2 tasks wait for you on the Overview.",
        action: overview,
      });
    });

    it("one case per counted label: never 'waits to be merged' for a closed or unbuilt one", () => {
      const counted = [
        OWED_FOLDER_LABEL,
        "Accepted · conflicts with main",
        ...new Set(Object.values(LEFT_TO_YOU_LABELS)),
      ];
      for (const label of counted) {
        const said = line("Merged", label);
        expect(said.text, label).toBe("Done: all 2 tasks. 1 task needs you on the Overview.");
        expect(said.action, label).toEqual(overview);
        expect(said.text, label).not.toMatch(/merge\./);
      }
      expect(line("Merged", OWED_FOLDER_LABEL, "Accepted · a check failed").text).toBe(
        "Done: all 3 tasks. 2 tasks need you on the Overview.",
      );
    });

    it("work that merges by itself is not counted; W15-108's taken-out form stays", () => {
      expect(
        line("Merged", "Accepted · merging", "Accepted · merges when its checks pass"),
      ).toEqual({
        kind: "done",
        text: "Done: all 3 tasks.",
        action: { kind: "link", label: "Open your files", to: "/projects/p1/files" },
      });
      expect(line("Taken out in #4", "Merged").text).toBe("Done: all 2 tasks; 1 taken out.");
    });
  });

  describe("W15-66, W15-65, W15-78, W15-67: a credential wait promises only what is kept", () => {
    const words = { timezone: "Europe/Zurich", nowMs: Date.parse("2026-11-09T08:00:00Z") };
    const resting = {
      reason: "limit" as const,
      sourceId: "s1",
      kind: "api_key" as const,
      until: "2026-11-09T08:30:00Z",
    };
    const refused = {
      reason: "refused" as const,
      sourceId: "s1",
      kind: "api_key" as const,
      until: null,
    };

    it("W15-66: the runs-on line where no wait is recorded never says it starts by itself", () => {
      expect(waitThenStartSentence(resting, words)).toBe(
        "Waits until 09:30 (your API key's limit). Press Start and the work starts then.",
      );
      expect(waitThenStartSentence(refused, words)).toBe(
        "Waits for a new API key: save one in Settings.",
      );
      // Where a wait is recorded (a session met it), the sentence says what happens at the reset
      // (d1109-starts-engine S-10): the person's session goes on, other work waits for a Start.
      expect(waitSentence(resting, words)).toBe(
        "Waits until 09:30 (your API key's limit); then it runs at your next Start.",
      );
      expect(waitSentence(resting, { ...words, goesOn: true })).toBe(
        "Waits until 09:30 (your API key's limit); then your session goes on.",
      );
    });

    it("W15-65: the Start check's sentence names what starts", () => {
      // C3-left-9 (d1109-cred-screens): one sentence that names the button beside it.
      expect(startKeepsWaitSentence(resting, words)).toBe(
        "Nothing can run until 09:30 (your API key's limit). Press Start at 09:30 and the work starts then.",
      );
    });

    it("W15-78: the Start check's refusal has a subject; the run label names what was refused", () => {
      expect(nothingRunsYetSentence(waitSentence(resting, words))).toBe(
        "Nothing can run until 09:30 (your API key's limit); then it runs at your next Start.",
      );
      expect(nothingRunsYetSentence(waitSentence(resting, { ...words, goesOn: true }))).toBe(
        "Nothing can run until 09:30 (your API key's limit); then your session goes on.",
      );
      expect(nothingRunsYetSentence(waitSentence(refused, words))).toBe(
        "Nothing can run until you save a new API key in Settings.",
      );
      expect(
        nothingRunsYetSentence(waitSentence({ ...refused, kind: "subscription" }, words)),
      ).toBe("Nothing can run until you save a new Claude sign-in in Settings.");
      const blocked = startBlocked(
        { runnable: [{ taskId: "t1" }], ready: 1, waiting: [], overBudget: [] } as never,
        {
          stopped: false,
          hasModel: true,
          projectId: "p1",
          chfPerUsd: 0.8,
          credentialWait: { text: waitSentence(resting, words), save: null },
        } as never,
      );
      expect(blocked?.sentence).toBe(
        "Nothing can run until 09:30 (your API key's limit); then it runs at your next Start.",
      );
      expect(runOutcomeWords("credential_refused", "api_key")).toBe(
        "Stopped: Anthropic refused your API key",
      );
      expect(runOutcomeWords("credential_refused", "subscription")).toBe(
        "Stopped: Anthropic refused your subscription sign-in",
      );
      expect(runOutcomeWords("credential_refused", null)).toBe(
        "Stopped: Anthropic refused your key or sign-in",
      );
    });

    it("W15-67: the project's ready line names the wait and its time", () => {
      const ready = (
        credentialWaitNow: Parameters<typeof projectStatusLine>[0]["credentialWaitNow"],
      ) =>
        projectStatusLine({
          projectId: "p1",
          tasks: [{ id: "t1", title: "Write the note", status: "ready", depends_on: [] }],
          displays: new Map([["t1", { key: "ready", label: "Ready", tone: "neutral" } as never]]),
          cards: [],
          plan: null,
          working: null,
          folder: null,
          hasModel: true,
          credentialWaitNow,
        });
      // d1109-run-visible (V-3): the ready line says the work waits for the person's Start.
      expect(ready(null)).toMatchObject({ text: "Ready: 1 task waits for your Start" });
      expect(
        ready({ text: startKeepsWaitSentence(resting, words), save: null, startable: true }),
      ).toEqual({
        kind: "ready",
        text: "Ready: 1 task; nothing runs until 09:30 (your API key's limit)",
        action: { kind: "start", label: "Continue", to: null },
      });
      expect(ready({ text: waitSentence(resting, words), save: null })).toEqual({
        kind: "ready",
        text: "Ready: 1 task; nothing runs until 09:30 (your API key's limit)",
        action: null,
      });
      expect(
        ready({ text: waitSentence(resting, { ...words, goesOn: true }), save: null }),
      ).toEqual({
        kind: "ready",
        text: "Ready: 1 task; your session goes on at 09:30 (your API key's limit)",
        action: null,
      });
      expect(
        ready({
          text: waitSentence(refused, words),
          save: { label: "Save a new key", to: "/setup" },
        }),
      ).toEqual({
        kind: "ready",
        text: "Ready: 1 task; nothing runs until you save a new API key",
        action: { kind: "link", label: "Save a new key", to: "/setup" },
      });
    });
  });

  describe("W15B-11: the head-moved card", () => {
    it("is titled by what happened and its sentence names where each way out is", () => {
      const card = {
        key: "merge:left_open",
        status: "head_moved",
        pr_url: "https://github.example/o/r/pull/3",
        sentence: headMovedSentence(3),
      };
      expect(leftOpenCardTitle(card, "Write the page")).toBe(
        '"Write the page" changed after the review',
      );
      expect(headMovedSentence(3)).toBe(
        "#3 changed after the review: look at the new commits, then merge it yourself on GitHub, or redo the task from its row in Tasks.",
      );
      expect(leftOpenSteps("head_moved")).toEqual([
        "Look at the commits pushed after the review",
        "Merge it yourself on GitHub, or redo the task from its row in Tasks",
      ]);
      // Other left-open cards keep their titles.
      expect(leftOpenCardTitle({ ...card, status: "checks_failed" }, "Write the page")).toBe(
        'The critic accepted "Write the page", but pull request #3 was not merged',
      );
      expect(
        leftOpenCardTitle({ ...card, notice: "conflict", base: "main" }, "Write the page"),
      ).toBe('"Write the page" conflicts with main');
    });
  });

  describe("W15B-14 (+W15B-79): the session log's lines name the right card", () => {
    const verdict = (card: string | undefined, couldNot?: string) =>
      personLine(
        "critic.verdict",
        {
          taskId: "t1",
          title: "Write the page",
          specialist: "writer-marketing",
          decision: "human",
          verdict: "revise",
          ...(card ? { card } : {}),
          ...(couldNot !== undefined ? { couldNot } : {}),
        },
        0.8,
      );

    it("a questions card reads as its card does; a sign-off as one; a decision as a decision", () => {
      expect(verdict("questions")).toBe('"Write the page": the specialist asks you (Inbox).');
      expect(verdict("signoff")).toBe('"Write the page" needs your sign-off (Inbox).');
      expect(verdict("retry")).toBe('"Write the page" needs your decision (Inbox).');
      // An event written before the card kind was carried reads as before.
      expect(verdict(undefined)).toBe('"Write the page" needs your decision (Inbox).');
      const q = verdict("questions", "The work needs the club's prices.");
      expect(q).toMatch(/The specialist asks you \(Inbox\)\.$/);
      expect(q).not.toContain("needs your decision");
      expect(verdict("retry", "The work needs the club's prices.")).toMatch(
        /It needs your decision \(Inbox\)\.$/,
      );
    });

    it("the review-only pass has one line of its own, a person's line that is no task start", () => {
      expect(REVIEW_RESUMED_EVENT).not.toBe("task.started");
      expect(eventAudience(REVIEW_RESUMED_EVENT, { title: "Notes page" })).toBe("person");
      expect(
        personLine(
          REVIEW_RESUMED_EVENT,
          { taskId: "t1", title: "Notes page", specialist: "critic" },
          0.8,
        ),
      ).toBe('The critic reviews "Notes page": its work was done in an earlier session.');
      expect(describeEvent(REVIEW_RESUMED_EVENT, { title: "Notes page" }, 0.8)).toBe(
        'The critic reviews "Notes page": its work was done in an earlier session.',
      );
    });

    it("a run that ended waiting says 'has questions for you' only when it asked", () => {
      const finished = (summary: string) =>
        personLine(
          "task.finished",
          {
            taskId: "t1",
            title: "Write the footer",
            specialist: "coder",
            outcome: "needs_human",
            summary,
          },
          0.8,
        );
      expect(
        finished("The coder asked you 2 questions; the task waits for your answers in the Inbox."),
      ).toBe('The coder has questions for you about "Write the footer" (Inbox).');
      // A dependency base that could not be built (pr-executor's dependencyConflictWords).
      expect(
        finished(
          'The work it builds on, "Write the page" (pull request #2), conflicts with main in page.html. Resolve that pull request on GitHub, then press Try again.',
        ),
      ).toBe(
        '"Write the footer" could not run: the work it builds on, "Write the page" (pull request #2), conflicts with main in page.html (Inbox).',
      );
      // A hold of the kind w15-tail's W15B-01 adds (a commit in the task's folder).
      const hold = finished(
        "Its folder holds a commit that is not on GitHub: push it or undo it, then press Try again.",
      );
      expect(hold).toBe(
        '"Write the footer" could not run: its folder holds a commit that is not on GitHub: push it or undo it, then press Try again (Inbox).',
      );
      expect(hold).not.toContain("questions");
      expect(finished("")).toBe('"Write the footer" could not run; its card is in the Inbox.');
    });

    it("a task only you can do waits for your answers; it never 'could not run' (fixup)", () => {
      // The executor's summary of a person task (U-022): its questions went to the Inbox.
      const line = personLine(
        "task.finished",
        {
          taskId: "t2",
          title: "Confirm the colours with the human",
          specialist: "person",
          outcome: "needs_human",
          summary: "Waiting for your answers in the Inbox (2 question(s)); no specialist ran.",
        },
        0.8,
      );
      // Before: '"Confirm the colours with the human" could not run: Waiting for your answers in
      // the Inbox (2 questions); no specialist ran (Inbox).'
      expect(line).toBe('"Confirm the colours with the human" waits for your answers (Inbox).');
    });
  });

  describe("W15-57: the budget card quotes the run's note in plain words, each item ending at a word", () => {
    // l3-handoff-checks (L3-research-2): the note and the items are lists of whole items now,
    // never one sentence run together ("Done: ...; left: a, b and 2 more.").
    const card = (done: string, left: string[]) =>
      requestWords(
        {
          id: "r",
          kind: "approval",
          why: "",
          steps: [],
          options: ["Continue (CHF 0.20 more)", "Cancel task"],
          status: "open",
          answer: null,
          change_card: {
            key: "task:budget_stop",
            source: "task_budget",
            continue_usd_micro: 250_000,
            chf_per_usd: 0.8,
            done,
            left,
          },
        } as unknown as HumanRequestRow,
        { heldWork: true },
      ).lists ?? [];

    it("the live handoff of live check 2 (budget2.json): no backtick, no list mark, no cut word", () => {
      // As the card kept it: each item cut at 80 characters by `cardHandoff`, mid-word.
      const lists = card("I finished reading the repo and had not started writing", [
        "Write `src/elo.js` with `expectedScore`, `newRating` and `updateRatings` using upd…",
        "Write `src/swiss.js`:",
        "- Pair players by score descending, then rating descending",
        "Write the tests",
        "Run them",
      ]);
      expect(lists).toEqual([
        {
          label: "Where it stopped",
          items: ["I finished reading the repo and had not started writing"],
        },
        {
          label: "Left to do",
          items: [
            "Write src/elo.js with expectedScore, newRating and updateRatings using…",
            "Write src/swiss.js",
            "Pair players by score descending, then rating descending",
            "and 2 more",
          ],
        },
      ]);
      expect(JSON.stringify(lists)).not.toMatch(/`|\bupd…|(^|\s)- |:,/);
    });

    it("an item of 200 characters cut mid-word ends at a word; 'and N more' reads as before", () => {
      const long =
        `${"Check the pairing rounds(players and the tie breaks ".repeat(4)}rounds(players`.slice(
          0,
          199,
        );
      const lists = card("**the outline** is written", [`${long}…`, "b", "c", "d", "e"]);
      expect(lists[0]).toEqual({ label: "Where it stopped", items: ["the outline is written"] });
      const items = lists[1]?.items ?? [];
      expect(items.slice(1)).toEqual(["b", "c", "and 2 more"]);
      const first = items[0] ?? "";
      expect(first).toMatch(/^Check the pairing/);
      expect(first.length).toBeLessThanOrEqual(200);
      expect(first).toMatch(/ \S+…$/);
      expect(first).not.toMatch(/rounds\(players…$/);
    });
  });

  describe("W15-60 (+W15B-19): the session log's Details lines read as a person's", () => {
    // The events as live check 2 (RUN-11) recorded them, run through the daemon's words.
    it("a killed run, a retry's start, a finished run with its report, the plan line", () => {
      expect(
        describeEvent(
          "task.finished",
          {
            taskId: "t1",
            title: "Write the notes",
            specialist: "coder",
            outcome: "killed",
            costUsdMicro: 12_500,
            summary: "run stopped by its caller",
          },
          0.8,
        ),
      ).toBe('Stopped by you during "Write the notes" (CHF 0.01).');
      const retry = describeEvent(
        "task.started",
        {
          taskId: "t1",
          title: "Write the notes",
          specialist: "coder",
          estimateUsdMicro: 25_000,
          again: true,
        },
        0.8,
      );
      expect(retry).toBe('The coder started "Write the notes" (about CHF 0.02).');
      const done = describeEvent(
        "task.finished",
        {
          taskId: "t1",
          title: "Write the notes",
          specialist: "coder",
          outcome: "done",
          costUsdMicro: 75_000,
          summary: "**Summary**\nWrote notes.md with the three parts.",
        },
        0.8,
      );
      expect(done).toBe('The coder finished "Write the notes" (CHF 0.06).');
      expect(done).not.toMatch(/Summary|Wrote notes/);
      const plan = describeEvent(
        "session.planned",
        {
          items: 1,
          estimateUsdMicro: 25_000,
          summary: "the first session you approved with the project plan: 1 task in its order",
        },
        0.8,
      );
      expect(plan).toBe(
        "Plan: 1 task, about CHF 0.02. The first session you approved with the project plan: 1 task in its order.",
      );
      expect(plan).not.toContain("(s)");
    });

    it("W15B-19: the session review sets the work against the estimate and names the reviews apart", () => {
      expect(
        describeEvent(
          "critic.session_review_metrics",
          {
            metrics: {
              plannedDoneTasks: 1,
              plannedTasks: 2,
              actualUsdMicro: 125_000,
              workUsdMicro: 62_500,
              reviewsUsdMicro: 62_500,
              estimateUsdMicro: 287_500,
            },
          },
          0.8,
        ),
      ).toBe(
        "Session review measured: 1 of 2 planned tasks done; the work cost CHF 0.05 against an estimate of CHF 0.23, and the reviews CHF 0.05.",
      );
      // An event written before W15-18 has no split: it reads as before.
      expect(
        describeEvent(
          "critic.session_review_metrics",
          {
            metrics: {
              plannedDoneTasks: 1,
              plannedTasks: 1,
              actualUsdMicro: 125_000,
              estimateUsdMicro: 287_500,
            },
          },
          0.8,
        ),
      ).toBe(
        "Session review measured: 1 of 1 planned task done, CHF 0.10 spent of a CHF 0.23 estimate.",
      );
    });
  });
  describe("W15B-10: the session's chip says paused tasks as paused", () => {
    it("as the log's end line does", () => {
      expect(endedStatusText("completed", "completed", { needYou: 0, paused: 2 })).toBe(
        "Ended: 2 paused",
      );
      expect(endedStatusText("completed", "completed", { needYou: 1, paused: 2 })).toBe(
        "Ended: 1 task needs you, 2 paused",
      );
      expect(endedStatusText("completed", "completed", { needYou: 2, paused: 0 })).toBe(
        "Ended: 2 tasks need you",
      );
      expect(endedStatusText("completed", "completed", { needYou: 0, paused: 0 })).toBe("Done");
      // As the session left them (no store): the handoff's paused ids are said apart.
      expect(blockedOfHandoff({ blocked: ["a", "b", "c"], paused: ["b", "c"] })).toEqual({
        needYou: 1,
        paused: 2,
      });
    });
  });
  describe("W15-86: the plan card's subscription line names its tasks, one subject per clause", () => {
    it("the single-task lines", async () => {
      const { choiceLine } = await import("../src/session/credential-choice.ts");
      expect(
        choiceLine(
          { kind: "subscription", lacks: [], hard: [], onlyIt: [], lost: ["commands"] } as never,
          { specialist: "coder", dependencies: true },
        ),
      ).toBe("On your subscription this task's tests will not run: commands cannot run there.");
      const hard = choiceLine(
        {
          kind: "subscription",
          lacks: ["commands"],
          hard: ["commands"],
          onlyIt: [],
          lost: [],
        } as never,
        { specialist: "coder", dependencies: true },
      );
      expect(hard).toMatch(/, where commands cannot run: this task's tests will not run\.$/);
    });

    it("the merged line names up to three tasks, then 'and N more'", async () => {
      const { planTaskViews } = await import("../src/daemon/plan-tasks.ts");
      const line =
        "On your subscription this task's tests will not run: commands cannot run there.";
      const titles = ["Build the page", "Add the script", "Style the page", "Check every link"];
      const views = await planTaskViews(
        {
          status: "open",
          project_id: "p",
          change_card: {
            key: "intake:p",
            proposal: {
              plan: {
                tasks: titles.map((title, i) => ({ key: `t${i}`, title, specialist: "coder" })),
              },
            },
          } as never,
        },
        { has: () => true, forTask: async () => ({ kind: "subscription", line }) },
      );
      expect(views?.map((v) => v.runsOn?.line ?? null)).toEqual([
        'On your subscription the tests of "Build the page", "Add the script", "Style the page" and 1 more will not run: commands cannot run there.',
        null,
        null,
        null,
      ]);
    });
  });
  describe("W15-43 (+W15B-78): a specialist is named in words, never by its registry key", () => {
    it("the budget card, the limit, the wrap-up note and the flagged-search note", () => {
      const stop = {
        capUsdMicro: 500_000,
        source: "specialist_limit" as const,
        specialist: "writer-marketing",
      };
      expect(budgetStopTitle({ title: "Write the flyer" }, stop, 0.8)).toBe(
        '"Write the flyer" paused at the writer\'s limit of CHF 0.40 per run',
      );
      expect(limitWords("specialist_limit", 500_000, chf, "writer-marketing")).toBe(
        "the writer's limit of CHF 0.40 per run (it has no budget of its own)",
      );
      expect(wrapUpSentWords("writer-marketing", 100_000, 500_000, undefined, chf)).toBe(
        "Told the writer to wrap up: it spent CHF 0.08 of CHF 0.40.",
      );
      expect(wrapUpSentWords("data-analyst", 100_000, 500_000, undefined, chf)).toMatch(
        /^Told the data analyst to wrap up/,
      );
    });
    it("the flagged-search note names the specialist in words", () => {
      expect(flaggedSearchNote("writer-marketing")).toBe(
        "A web search result reads like instructions; the writer and the critic were told it is information only.",
      );
      expect(flaggedSearchNote("researcher")).toBe(
        "A web search result reads like instructions; the researcher and the critic were told it is information only.",
      );
    });
  });
  describe("W15-52: an empty change reads short on its card and on the Overview", () => {
    const report =
      "**Result: the check fails.** The page links `styles.css`, which `README.md` names, but this branch does not have it. So the check cannot pass until a later task adds it. I left the page as it was.";

    it("the failed-task card's body is two sentences at most", () => {
      const said = emptyChangeSummary(report);
      const words = requestWords(
        {
          why: `"Write the page" failed. ${said}`,
          steps: [],
          options: ["Try again", "Mark done anyway", "Cancel task"],
          change_card: signoffCard({
            taskId: "t",
            reviewId: null,
            runId: "r",
            findingIds: [],
            reason: "failed",
            title: '"Write the page" failed',
            said,
            saidBy: null,
          }),
          status: "open",
          answer: null,
        } as never,
        { taskTitle: "Write the page" },
      );
      expect(words.body).toBe(
        "What failed: The run changed no file. It reported: Result: the check fails.",
      );
      expect((words.body ?? "").split(/(?<=[.!?])\s+/).length).toBeLessThanOrEqual(2);
    });

    it("the session result's failed line ends in one mark, never '….'", () => {
      const long = `The run changed no file. It reported: ${"I read every page of the site and its notes and ".repeat(4)}found nothing to change.`;
      const lines = sessionResultLines({
        outcome: {
          done: [],
          failed: [{ id: "t", title: "Write the page", reason: long }],
          needsYou: [],
          leftOver: [],
          waiting: [],
          waitingForDocker: [],
          stopReason: "queue_empty",
          spentChfMicro: 20_000,
        },
        inReview: [],
        leftOutForBudget: [],
        sessionCapChfMicro: 1_000_000,
        openTasks: 1,
      } as never);
      const failed = lines.find((l) => l.startsWith('"Write the page" failed')) ?? "";
      expect(failed).toMatch(/…$/);
      expect(failed).not.toMatch(/…\./);
    });
  });
});

// l4-selftasks-check, run L4 (L4-selftasks-101; live check 4's LC-C30: the plan card said "about
// CHF 0.08" for a task whose budget of CHF 0.08 then left no room for its review; the owner's
// answer 8: "it should get a warning, but it should get done anyway").
describe("l4-selftasks-check, run L4: the plan card warns of a review that may wait", () => {
  it("a task whose budget is below its estimate with its review gets the Start dialog's line; one with room gets none", async () => {
    const { planTaskViews } = await import("../src/daemon/plan-tasks.ts");
    const views = await planTaskViews(
      {
        status: "open",
        project_id: "p",
        change_card: {
          key: "intake:p",
          proposal: {
            plan: {
              tasks: [
                {
                  key: "readme",
                  title: "Write the README",
                  outcome: "README.md says what the page is",
                  acceptanceCriteria: ["README.md exists"],
                  specialist: "coder",
                  budgetUsdMicro: 100_000,
                },
                {
                  key: "page",
                  title: "Build the page",
                  outcome: "index.html exists",
                  acceptanceCriteria: ["index.html exists"],
                  specialist: "coder",
                  budgetUsdMicro: 2_000_000,
                },
              ],
            },
            firstSession: {
              items: [
                { key: "readme", estimateUsdMicro: 60_000 },
                { key: "page", estimateUsdMicro: 300_000 },
              ],
            },
          },
        } as never,
      },
      {
        has: () => true,
        forTask: async () => null,
        // The work and its review: the plan's figure plus a review part of 60,000.
        estimate: {
          project: { name: "Lakeside Bakery", small_project_mode: false },
          of: (t) =>
            t.budget_usd_micro > 0
              ? Math.min(t.budget_usd_micro, t.est_cost_usd_micro + 60_000)
              : t.est_cost_usd_micro + 60_000,
        },
        workBudget: { usdMicro: async () => 4_000_000, chfPerUsd: 0.8 },
      },
    );
    // w8i-fake-drift (W8f-left-34): the note sits under the task's own row, so it no longer
    // repeats the title (`reviewMayWaitUnderRow`); the Start dialog keeps the title.
    expect(views?.map((v) => v.note)).toEqual([
      "Its budget of CHF 0.08 may leave too little for its review, which then waits for Continue.",
      null,
    ]);
  });
});
