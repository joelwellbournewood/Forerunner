import { SimulatedClock } from "@forerunner/platform";
import { openStore, type StateStore, type TaskRow } from "@forerunner/state";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { tasksBlock } from "../src/conversation/project-facts.ts";
import { overviewNext } from "../src/daemon/project-status.ts";
import { resultAfterWait } from "../src/daemon/run-indicator.ts";
import { loadTaskDisplayContext, taskDisplay } from "../src/daemon/task-display.ts";
import {
  lastResultBesideNext,
  PR_KEPT_GONE_REASON,
  PR_WAITS_DETAIL,
  PR_WAITS_LABEL,
  PR_WAITS_REASON,
  PR_WAITS_THERE_DETAIL,
  PR_WAITS_THERE_LABEL,
  prWaitsNext,
  prWaitsResultLine,
  prWaitsThereNext,
} from "../src/session/github-wait.ts";
import { keptThereOf, lastRunHere } from "../src/session/review-pending.ts";
import { startCheck } from "../src/session/start-check.ts";
import { type SeededWorld, seedWorld } from "./context-helpers.ts";

/**
 * fixup-w8g-start-tail, wave 8 (review blocking 1; W8g-sm2-holdgone's two-computer edge). One
 * person, two computers on one store, each with its own folders. Work the laptop kept for GitHub
 * (`PR_WAITS_REASON`) is opened only by a Start on the laptop (the desk's executor answers `none`
 * for it). Before, the desk's start check listed it in `pullRequestsWaiting` (so its Start
 * dialog promised "This session opens the waiting pull request ..." and its Start was not
 * refused), and its row, Next and Last result said "kept on this computer" and "your next
 * Start". Now: the start check lists only what this computer can open (`opensHere`), and the
 * readers given this install's device say where it opens. The composed twin is
 * real-daemon-github-waits.test.ts "holdgone, two computers".
 */
describe("fixup-w8g-start-tail, wave 8: work your other computer kept for GitHub", () => {
  let clock: SimulatedClock;
  let store: StateStore;
  let w: SeededWorld;
  let laptop: string;
  let desk: string;
  const OFFLINE = "Write the offline note in offline.md";

  beforeEach(async () => {
    clock = new SimulatedClock("2026-12-02T07:00:00Z");
    store = await openStore({ url: "sqlite::memory:", clock });
    w = await seedWorld(store, {}, { session: false });
    const device = (name: string) =>
      store.device.register({
        owner_human_id: w.human,
        name,
        platform: "linux",
        public_key: `${name}-public-key`,
        kind: "desktop",
      });
    laptop = (await device("laptop")).id;
    desk = (await device("desk")).id;
  });
  afterEach(async () => {
    await store.close();
  });

  /** An accepted task whose work run ran in a session of `device` (null: a session naming none). */
  async function keptBy(device: string | null, title = OFFLINE): Promise<TaskRow> {
    const task = await store.task.insert({
      project_id: w.project,
      title,
      outcome: `${title} done`,
      acceptance_criteria: ["works"],
      risk_tier: 1,
      status: "done",
      priority: 5,
      est_cost_usd_micro: 100_000,
      reason: PR_WAITS_REASON,
    });
    const session = await store.session.insert({
      agent_id: w.agent,
      project_id: w.project,
      trigger: "manual",
      plan: {},
      budget_cap_usd_micro: 5_000_000,
      step_cap: 100,
      spent_usd_micro: 0,
      steps: 0,
      status: "completed",
      summary: "",
      handoff: {},
      runner: "pc",
      device_id: device,
    });
    await store.run.insert({
      task_id: task.id,
      session_id: session.id,
      specialist: "coder",
      model: "fake-sonnet",
      provider: "fake",
      effort: "medium",
      cost_usd_micro: 1000,
      duration_ms: 1000,
      outcome: "completed",
    });
    return task;
  }

  it("lastRunHere and keptThereOf: the laptop's run is here on the laptop and there on the desk; with no device known here, a run in a session that names a device is not here", async () => {
    const t = await keptBy(laptop);
    expect(await lastRunHere(store, t.id, laptop)).toBe(true);
    expect(await lastRunHere(store, t.id, desk)).toBe(false);
    // Before: a process with no device row counted it as here, so on a shared store it could
    // call the other computer's kept work gone.
    expect(await lastRunHere(store, t.id, null)).toBe(false);
    // w8h-start-tests (W8h-st2-nodevice): a run whose session names no device is here nowhere,
    // with a device known here or not (before: here for every process, so a process without its
    // device row, or the desk, could call it gone on a shared store). Nothing is kept with no run.
    const unnamed = await keptBy(null, "Write the help page in help.md");
    expect(await lastRunHere(store, unnamed.id, null)).toBe(false);
    expect(await lastRunHere(store, unnamed.id, desk)).toBe(false);
    expect(await lastRunHere(store, unnamed.id, laptop)).toBe(false);
    expect(await lastRunHere(store, "no-such-task", null)).toBe(true);
    const rows = await store.task.forProject(w.project, {}, { limit: 100 });
    expect(new Set(await keptThereOf(store, rows, desk))).toEqual(new Set([t.id, unnamed.id]));
    expect([...(await keptThereOf(store, rows, laptop))]).toEqual([unnamed.id]);
  });

  it("the start check lists a waiting pull request only where this computer can open it (`opensHere`): on the desk, nothing; the laptop, the task", async () => {
    const t = await keptBy(laptop);
    const opensOn =
      (device: string) =>
      async (task: TaskRow): Promise<boolean> =>
        lastRunHere(store, task.id, device);
    const onDesk = await startCheck({ store, opensHere: opensOn(desk) }, w.project, 5_000_000);
    expect(onDesk.pullRequestsWaiting).toEqual([]);
    const onLaptop = await startCheck({ store, opensHere: opensOn(laptop) }, w.project, 5_000_000);
    expect(onLaptop.pullRequestsWaiting).toEqual([{ taskId: t.id, title: OFFLINE }]);
    // A check built without the port lists it, as before.
    expect((await startCheck({ store }, w.project, 5_000_000)).pullRequestsWaiting).toEqual([
      { taskId: t.id, title: OFFLINE },
    ]);
  });

  it("the row, Next and the stored result read as this computer sees them, exact text; without a device, as before", async () => {
    const t = await keptBy(laptop);
    const rows = await store.task.forProject(w.project, {}, { limit: 100 });
    const seen = async (here?: { deviceId: string | null }) => {
      const ctx = await loadTaskDisplayContext(store, rows, null, here);
      const display = taskDisplay(t, ctx);
      return {
        label: display.label,
        detail: display.detail,
        next: overviewNext([{ task: t, display }]),
      };
    };
    expect(await seen({ deviceId: desk })).toEqual({
      label: "Accepted · pull request opens on your other computer",
      detail:
        "Its work is kept on your other computer; a Start there opens its pull request once GitHub answers.",
      next: [
        `"${OFFLINE}": its pull request opens at a Start on your other computer once GitHub answers.`,
      ],
    });
    expect(await seen({ deviceId: laptop })).toEqual({
      label: PR_WAITS_LABEL,
      detail: PR_WAITS_DETAIL,
      next: [prWaitsNext(OFFLINE)],
    });
    expect(await seen()).toEqual({
      label: PR_WAITS_LABEL,
      detail: PR_WAITS_DETAIL,
      next: [prWaitsNext(OFFLINE)],
    });
    expect([PR_WAITS_THERE_LABEL, PR_WAITS_THERE_DETAIL]).toEqual([
      "Accepted · pull request opens on your other computer",
      "Its work is kept on your other computer; a Start there opens its pull request once GitHub answers.",
    ]);
    // Design section 5 rule 1: the row's line under it is at most 100 characters.
    expect(PR_WAITS_THERE_DETAIL.length).toBeLessThanOrEqual(100);
    expect(prWaitsThereNext("x".repeat(90))).toMatch(
      /^"x{59}…": its pull request opens at a Start on your other computer once GitHub answers\.$/,
    );
    // The laptop's session result, as the desk's Overview, session page and Update read it.
    const stored = `Did 1 task: "${OFFLINE}". ${prWaitsNext(OFFLINE)}`;
    const since = clock.nowIso();
    expect(await resultAfterWait(store, w.project, since, stored, { deviceId: desk })).toBe(
      `Did 1 task: "${OFFLINE}". ${prWaitsThereNext(OFFLINE)}`,
    );
    expect(await resultAfterWait(store, w.project, since, stored, { deviceId: laptop })).toBe(
      stored,
    );
    expect(await resultAfterWait(store, w.project, since, stored)).toBe(stored);
  });

  it("the chat model's # Tasks block on the desk says where the pull request opens, exact text (model-facing)", async () => {
    await keptBy(laptop);
    const block = (here?: { deviceId: string | null }) =>
      tasksBlock(store, w.project, { heading: "# Tasks of P", ...(here ? { here } : {}) });
    expect(await block({ deviceId: desk })).toBe(
      [
        // live-early (W8j-lce-readycount, -quotedstatus, -factdates; changed for design).
        "# Tasks of P (run order; 1 in all: 1 done (1 pull request opens on your other computer))",
        `- "${OFFLINE}": status: accepted, pull request opens on your other computer; finished 2 Dec`,
      ].join("\n"),
    );
    expect(await block({ deviceId: laptop })).toBe(
      [
        "# Tasks of P (run order; 1 in all: 1 done (1 pull request opens once GitHub answers))",
        `- "${OFFLINE}": status: accepted, pull request opens once GitHub answers; finished 2 Dec`,
      ].join("\n"),
    );
  });
});

/**
 * w8i-words-nc, wave 8 (W8h-st2-grouped, never cut): a session that kept several tasks' work for
 * GitHub stored one grouped sentence ('"A" and "B": their pull requests open at your next Start
 * once GitHub answers.', `prWaitsResultLine`). Before, `resultAfterWait` rewrote only the one-task
 * sentence, so the grouped one kept promising a pull request for work that was gone (or kept on
 * the other computer). Now each named task reads as it is now, exact text.
 */
describe("w8i-words-nc, wave 8: a grouped pull-request promise read as it is now (W8h-st2-grouped)", () => {
  let clock: SimulatedClock;
  let store: StateStore;
  let w: SeededWorld;
  let laptop: string;
  let desk: string;

  beforeEach(async () => {
    clock = new SimulatedClock("2026-12-03T07:00:00Z");
    store = await openStore({ url: "sqlite::memory:", clock });
    w = await seedWorld(store, {}, { session: false });
    const device = (name: string) =>
      store.device.register({
        owner_human_id: w.human,
        name,
        platform: "linux",
        public_key: `${name}-public-key`,
        kind: "desktop",
      });
    laptop = (await device("laptop")).id;
    desk = (await device("desk")).id;
  });
  afterEach(async () => {
    await store.close();
  });

  /** An accepted task whose work run ran on `device`, with `reason`. */
  async function accepted(title: string, reason: string, device = laptop): Promise<TaskRow> {
    const task = await store.task.insert({
      project_id: w.project,
      title,
      outcome: `${title} done`,
      acceptance_criteria: ["works"],
      risk_tier: 1,
      status: "done",
      priority: 5,
      est_cost_usd_micro: 100_000,
      reason,
    });
    const session = await store.session.insert({
      agent_id: w.agent,
      project_id: w.project,
      trigger: "manual",
      plan: {},
      budget_cap_usd_micro: 5_000_000,
      step_cap: 100,
      spent_usd_micro: 0,
      steps: 0,
      status: "completed",
      summary: "",
      handoff: {},
      runner: "pc",
      device_id: device,
    });
    await store.run.insert({
      task_id: task.id,
      session_id: session.id,
      specialist: "coder",
      model: "fake-sonnet",
      provider: "fake",
      effort: "medium",
      cost_usd_micro: 1000,
      duration_ms: 1000,
      outcome: "completed",
    });
    return task;
  }

  it("one of two gone: the other keeps its promise and the gone one says so; both gone: one sentence; untouched while all still wait", async () => {
    const A = "Write the offline note in offline.md";
    const B = "Write the help page in help.md";
    const a = await accepted(A, PR_WAITS_REASON);
    await accepted(B, PR_WAITS_REASON);
    const stored = `Did 2 tasks: "${A}" and "${B}". ${prWaitsResultLine([A, B])}`;
    expect(stored).toBe(
      `Did 2 tasks: "${A}" and "${B}". "${A}" and "${B}": their pull requests open at your next Start once GitHub answers.`,
    );
    const since = clock.nowIso();
    const here = { deviceId: laptop };
    expect(await resultAfterWait(store, w.project, since, stored, here)).toBe(stored);
    await store.task.patch(a.id, { reason: PR_KEPT_GONE_REASON });
    expect(await resultAfterWait(store, w.project, since, stored, here)).toBe(
      `Did 2 tasks: "${A}" and "${B}". "${B}": its pull request opens at your next Start once GitHub answers. "${A}": the work kept here for GitHub is not on this computer any more, so no pull request opens; Redo does it again.`,
    );
    // Without this computer's device too (the Inbox's Update line reads it so).
    expect(await resultAfterWait(store, w.project, since, stored)).toBe(
      `Did 2 tasks: "${A}" and "${B}". "${B}": its pull request opens at your next Start once GitHub answers. "${A}": the work kept here for GitHub is not on this computer any more, so no pull request opens; Redo does it again.`,
    );
    const b = (await store.task.forProject(w.project, {}, { limit: 10 })).find(
      (t) => t.title === B,
    );
    await store.task.patch(b?.id ?? "", { reason: PR_KEPT_GONE_REASON });
    // w8i-redo-minor-a (W8i-rw-gonenames): the Did line names them; the gone sentence does not
    // again. Before: '... "A" and "B". "A" and "B": the work kept here ...'.
    expect(await resultAfterWait(store, w.project, since, stored, here)).toBe(
      `Did 2 tasks: "${A}" and "${B}". Their work kept here for GitHub is not on this computer any more, so no pull requests open; Redo does them again.`,
    );
  });

  it("four named as three and 1 more: the one gone leaves the others' promise with 'and 1 more'; on the desk, the laptop's kept work opens there", async () => {
    const titles = ["Page one", "Page two", "Page three", "Page four"];
    const rows = [];
    for (const t of titles) rows.push(await accepted(t, PR_WAITS_REASON));
    const sentence = prWaitsResultLine(titles);
    expect(sentence).toBe(
      `"Page one", "Page two", "Page three" and 1 more: their pull requests open at your next Start once GitHub answers.`,
    );
    const since = clock.nowIso();
    await store.task.patch(rows[1]?.id ?? "", { reason: PR_KEPT_GONE_REASON });
    expect(await resultAfterWait(store, w.project, since, sentence, { deviceId: laptop })).toBe(
      `"Page one", "Page three" and 1 more: their pull requests open at your next Start once GitHub answers. "Page two": the work kept here for GitHub is not on this computer any more, so no pull request opens; Redo does it again.`,
    );
    // On the desk (one store, its own folders): the laptop's work opens at a Start there.
    expect(await resultAfterWait(store, w.project, since, sentence, { deviceId: desk })).toBe(
      `"Page one", "Page three" and 1 more: their pull requests open at a Start on your other computer once GitHub answers. "Page two": the work kept here for GitHub is not on this computer any more, so no pull request opens; Redo does it again.`,
    );
  });

  /**
   * live-early fixup 5, the sweep (W8j-stf-sourcewords): the task not named ("and 1 more") was
   * kept by the same session as the named ones, so it is in their state. Before, with all three
   * named ones gone it read "One other task: its pull request opens at your next Start once
   * GitHub answers." beside the gone sentence, and a Did line that lists "and 1 more" was not
   * read, so the gone sentence named the three again.
   */
  it("four named as three and 1 more: all three named gone, the one not named goes with them; two gone, it waits with the third; never 'One other task'", async () => {
    const titles = ["Page one", "Page two", "Page three", "Page four"];
    const rows = [];
    for (const t of titles) rows.push(await accepted(t, PR_WAITS_REASON));
    const sentence = prWaitsResultLine(titles);
    const did = `Did 4 tasks: "Page one", "Page two", "Page three" and 1 more. `;
    const since = clock.nowIso();
    const here = { deviceId: laptop };
    await store.task.patch(rows[0]?.id ?? "", { reason: PR_KEPT_GONE_REASON });
    await store.task.patch(rows[1]?.id ?? "", { reason: PR_KEPT_GONE_REASON });
    // Two named gone: the one not named waits with "Page three", here and on the desk.
    expect(await resultAfterWait(store, w.project, since, sentence, here)).toBe(
      `"Page three" and 1 more: their pull requests open at your next Start once GitHub answers. "Page one" and "Page two": the work kept here for GitHub is not on this computer any more, so no pull requests open; Redo does them again.`,
    );
    expect(await resultAfterWait(store, w.project, since, sentence, { deviceId: desk })).toBe(
      `"Page three" and 1 more: their pull requests open at a Start on your other computer once GitHub answers. "Page one" and "Page two": the work kept here for GitHub is not on this computer any more, so no pull requests open; Redo does them again.`,
    );
    // All three named gone: all four are.
    await store.task.patch(rows[2]?.id ?? "", { reason: PR_KEPT_GONE_REASON });
    expect(await resultAfterWait(store, w.project, since, sentence, here)).toBe(
      `"Page one", "Page two", "Page three" and 1 more: the work kept here for GitHub is not on this computer any more, so no pull requests open; Redo does them again.`,
    );
    // Right after the Did line that lists the same four: named once, there.
    expect(await resultAfterWait(store, w.project, since, `${did}${sentence}`, here)).toBe(
      `${did}Their work kept here for GitHub is not on this computer any more, so no pull requests open; Redo does them again.`,
    );
    // A Did line of other tasks keeps the names.
    const other = `Did 4 tasks: "Page one", "Page two", "Page four" and 1 more. `;
    expect(await resultAfterWait(store, w.project, since, `${other}${sentence}`, here)).toBe(
      `${other}"Page one", "Page two", "Page three" and 1 more: the work kept here for GitHub is not on this computer any more, so no pull requests open; Redo does them again.`,
    );
    for (const text of [sentence, `${did}${sentence}`])
      expect(await resultAfterWait(store, w.project, since, text, here)).not.toMatch(
        /One other task|other tasks|opens? at your next Start/,
      );
  });

  /**
   * w8i-redo-minor-a, wave 8 (W8i-wnc-quoteregex): the grouped sentence's names were read back
   * with a pattern that stops at the first double quote, so a title with one ('Fix the "Save"
   * button') was found mid-name (' button"'): with that task gone the promise stayed, and with
   * the other one gone the sentence read '"Fix the "Save" button": their pull requests open ...'.
   * Now the names are matched as the stored tasks' quoted titles.
   */
  it("a title with double quotes in it: the gone one is found by its whole name, and the one left keeps its own one-task sentence (W8i-wnc-quoteregex)", async () => {
    const A = 'Fix the "Save" button';
    const B = "Write the help page in help.md";
    const a = await accepted(A, PR_WAITS_REASON);
    const b = await accepted(B, PR_WAITS_REASON);
    const stored = `Did 2 tasks: "${A}" and "${B}". ${prWaitsResultLine([A, B])}`;
    expect(stored).toBe(
      `Did 2 tasks: "Fix the "Save" button" and "${B}". "Fix the "Save" button" and "${B}": their pull requests open at your next Start once GitHub answers.`,
    );
    const since = clock.nowIso();
    const here = { deviceId: laptop };
    expect(await resultAfterWait(store, w.project, since, stored, here)).toBe(stored);
    // The task with quotes in its title is gone. Before: left as written (the promise stayed).
    await store.task.patch(a.id, { reason: PR_KEPT_GONE_REASON });
    expect(await resultAfterWait(store, w.project, since, stored, here)).toBe(
      `Did 2 tasks: "Fix the "Save" button" and "${B}". "${B}": its pull request opens at your next Start once GitHub answers. "Fix the "Save" button": the work kept here for GitHub is not on this computer any more, so no pull request opens; Redo does it again.`,
    );
    // The other one is gone. Before: '"Fix the "Save" button": their pull requests open ...'.
    await store.task.patch(a.id, { reason: PR_WAITS_REASON });
    await store.task.patch(b.id, { reason: PR_KEPT_GONE_REASON });
    expect(await resultAfterWait(store, w.project, since, stored, here)).toBe(
      `Did 2 tasks: "Fix the "Save" button" and "${B}". "Fix the "Save" button": its pull request opens at your next Start once GitHub answers. "${B}": the work kept here for GitHub is not on this computer any more, so no pull request opens; Redo does it again.`,
    );
    // Beside Next, the Last result says a one-task wait once (W8h-wr7-oneplace) for this title
    // too. Before: the full sentence stayed in both places.
    const one = `Did 1 task: "${A}". ${prWaitsNext(A)}`;
    expect(lastResultBesideNext(one, [prWaitsNext(A)])).toBe(
      `Did 1 task: "Fix the "Save" button". Its pull request waits for GitHub.`,
    );
  });

  /**
   * w8i-redo-minor-a, wave 8 (W8i-rw-gonenames; design section 5: one place per fact): with two
   * or more tasks' kept work gone, the gone sentence named again the tasks the 'Did N tasks' line
   * right before it had just listed ('Did 2 tasks: "A" and "B". "A" and "B": the work kept here
   * ...'). Now, when it names exactly that list, it says "Their work ..." and each task is named
   * once; when the two lists differ, the names stay, as they say which tasks it means.
   */
  it("all the tasks the Did line lists are gone: they are named once; a gone list that differs keeps its names (W8i-rw-gonenames)", async () => {
    const A = "Write the offline note in offline.md";
    const B = "Write the help page in help.md";
    const C = "Write the about page in about.md";
    const a = await accepted(A, PR_WAITS_REASON);
    const b = await accepted(B, PR_WAITS_REASON);
    const since = clock.nowIso();
    const here = { deviceId: laptop };
    await store.task.patch(a.id, { reason: PR_KEPT_GONE_REASON });
    await store.task.patch(b.id, { reason: PR_KEPT_GONE_REASON });
    const stored = `Did 2 tasks: "${A}" and "${B}". ${prWaitsResultLine([A, B])}`;
    expect(await resultAfterWait(store, w.project, since, stored, here)).toBe(
      `Did 2 tasks: "${A}" and "${B}". Their work kept here for GitHub is not on this computer any more, so no pull requests open; Redo does them again.`,
    );
    // Listed the other way round in the Did line: the same tasks, named once.
    const swapped = `Did 2 tasks: "${B}" and "${A}". ${prWaitsResultLine([A, B])}`;
    expect(await resultAfterWait(store, w.project, since, swapped, here)).toBe(
      `Did 2 tasks: "${B}" and "${A}". Their work kept here for GitHub is not on this computer any more, so no pull requests open; Redo does them again.`,
    );
    // The Did line lists a third task whose pull request opened: the gone sentence names its two.
    await accepted(C, "");
    const three = `Did 3 tasks: "${A}", "${B}" and "${C}". ${prWaitsResultLine([A, B])}`;
    expect(await resultAfterWait(store, w.project, since, three, here)).toBe(
      `Did 3 tasks: "${A}", "${B}" and "${C}". "${A}" and "${B}": the work kept here for GitHub is not on this computer any more, so no pull requests open; Redo does them again.`,
    );
  });
});
