import { clockTime } from "@forerunner/runtime/session/credential-wait";
import { PR_WAITS_REASON } from "@forerunner/runtime/session/github-wait";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { SessionView } from "../src/api/client.ts";
import { planSentence } from "../src/pages/project/StartSessionDialog.tsx";
import { createHarness, type Harness, postedCalls, renderApp } from "./helpers.tsx";

/**
 * w8g-start-money, wave 8 (W8g): every start tells the money truth once and in plain words, on
 * the screens the person uses (the fake daemon answers as the daemon does; each case has its
 * real-daemon twin in real-daemon-*.test.ts).
 */

/** proj_atlas with every task done and nothing open, so only what a case sets can run. */
function quietAtlas(): Harness {
  const harness = createHarness();
  harness.daemon.state.requests = harness.daemon.state.requests.filter(
    (r) => r.projectId !== "proj_atlas",
  );
  harness.daemon.state.sessions = harness.daemon.state.sessions.filter(
    (x) => x.projectId !== "proj_atlas" || !["planned", "running", "paused"].includes(x.status),
  );
  for (const t of harness.daemon.state.tasks.filter((x) => x.projectId === "proj_atlas")) {
    t.status = "done";
    t.dependsOn = [];
    t.riskTier = 1;
  }
  return harness;
}

const titleOf = (h: Harness, id: string) =>
  h.daemon.state.tasks.find((t) => t.id === id)?.title ?? "";

async function openStart(harness: Harness) {
  const user = userEvent.setup();
  renderApp("/projects/proj_atlas", harness);
  await screen.findByTestId("summary");
  await user.click(screen.getByTestId("start-session"));
  return { user, dialog: await screen.findByTestId("start-session-dialog") };
}

/**
 * W8g-ghw-B3 (never cut: a false sentence the person reads): a done task whose pull request
 * waits for GitHub says "your next Start once GitHub answers opens its pull request"; with
 * nothing else ready the Start was refused ("Nothing can run: no task is ready."). A waiting
 * pull request is something a Start does at no cost: the dialog says so and Start is on.
 */
describe("one total for the same estimates", () => {
  it("three tasks of $0.0475 are $0.05 and 2 more at $0.10, as the log's $0.15 says", () => {
    const task = (n: number) => ({
      taskId: `t${n}`,
      title: `Page ${n}`,
      estimate: { usdMicro: 47_500 },
    });
    const check = { runnable: [task(1), task(2), task(3)], later: [], blocked: [] };
    expect(planSentence(check as never)).toContain(
      'This session runs "Page 1" (about $0.05) and 2 more (about $0.10)',
    );
  });
});

describe("w8g-start-money, wave 8: a pull request that waits for GitHub is a Start of its own (W8g-ghw-B3)", () => {
  it("one accepted task kept for GitHub and nothing ready: the dialog says the session opens its waiting pull request at no cost, Start is on, and its press sends POST /sessions", async () => {
    const harness = quietAtlas();
    const task = harness.daemon.state.tasks.find((t) => t.id === "task_3");
    if (!task) throw new Error("no task_3");
    task.reason = PR_WAITS_REASON;
    const { user, dialog } = await openStart(harness);
    await waitFor(() =>
      expect(within(dialog).getByTestId("start-session-plan").textContent).toBe(
        `This session opens the waiting pull request of "${titleOf(harness, "task_3")}" if GitHub answers; it costs nothing.`,
      ),
    );
    expect(within(dialog).queryByTestId("start-session-cannot-run")).toBeNull();
    expect(within(dialog).queryByTestId("start-session-no-work")).toBeNull();
    const start = within(dialog).getByTestId("confirm-start-session");
    expect(start).toBeEnabled();
    await user.click(start);
    await waitFor(() => expect(postedCalls(harness, "/sessions")).toHaveLength(1));
    expect(postedCalls(harness, "/sessions")[0]?.body).toMatchObject({ projectId: "proj_atlas" });
  });

  it("two kept, nothing ready: both are named in one sentence", async () => {
    const harness = quietAtlas();
    for (const id of ["task_1", "task_3"]) {
      const t = harness.daemon.state.tasks.find((x) => x.id === id);
      if (t) t.reason = PR_WAITS_REASON;
    }
    const { dialog } = await openStart(harness);
    const names = harness.daemon.state.tasks
      .filter((t) => t.projectId === "proj_atlas" && t.reason === PR_WAITS_REASON)
      .map((t) => `"${t.title}"`);
    expect(names).toHaveLength(2);
    await waitFor(() =>
      expect(within(dialog).getByTestId("start-session-plan").textContent).toBe(
        `This session opens the waiting pull requests of ${names[0]} and ${names[1]} if GitHub answers; it costs nothing.`,
      ),
    );
    expect(within(dialog).getByTestId("confirm-start-session")).toBeEnabled();
  });

  it("nothing kept and nothing ready: still refused with 'Nothing can run: no task is ready.'", async () => {
    const harness = quietAtlas();
    const { dialog } = await openStart(harness);
    expect((await within(dialog).findByTestId("start-session-blocked")).textContent).toBe(
      "Nothing can run: no task is ready.",
    );
    expect(within(dialog).getByTestId("confirm-start-session")).toBeDisabled();
  });
});

/**
 * W8f-left-28: with "Start a session by itself" on, a change to what a task waits for says when it
 * runs in plain words within 100 characters; a task the change makes runnable is prepared work, so
 * its line is the prepared hands-off one, as the daemon's (before, the fake said "It runs at your
 * next Start." for it).
 */
describe("w8g-start-money, wave 8: the line after a dependency change with 'Start a session by itself' on (W8f-left-28)", () => {
  const rowOf = async (id: string) =>
    (await screen.findAllByTestId("task-row")).find(
      (r) => r.getAttribute("data-task-id") === id,
    ) as HTMLElement;

  async function changeWaits(harness: Harness, tick: RegExp) {
    const user = userEvent.setup();
    renderApp("/projects/proj_atlas/tasks", harness);
    await user.click(within(await rowOf("task_3")).getByTestId("task-title"));
    await user.click(
      await within(await screen.findByTestId("task-drawer")).findByTestId(
        "drawer-action-dependencies",
      ),
    );
    const dialog = await screen.findByTestId("dependencies-dialog");
    await user.click(within(dialog).getByLabelText(tick));
    await user.click(within(dialog).getByTestId("save-dependencies"));
  }

  it("a task the change makes runnable: 'A session started for it (this project starts by itself when work is ready).'", async () => {
    const harness = createHarness();
    harness.daemon.state.settingValues["start_by_itself:proj_atlas"] = true;
    const t3 = harness.daemon.state.tasks.find((t) => t.id === "task_3");
    if (!t3) throw new Error("no task_3");
    t3.status = "ready";
    t3.dependsOn = ["task_2"];
    await changeWaits(harness, /Add the search box to the header/);
    await waitFor(() =>
      expect(screen.getByTestId("task-moved-sentence").textContent).toBe(
        `"${t3.title}" waits for no other task now. A session started for it (this project starts by itself when work is ready).`,
      ),
    );
  });

  it("a task that still waits: 'It runs after it is done, at your next Start or when you make other work ready.'", async () => {
    const harness = createHarness();
    harness.daemon.state.settingValues["start_by_itself:proj_atlas"] = true;
    const t3 = harness.daemon.state.tasks.find((t) => t.id === "task_3");
    if (!t3) throw new Error("no task_3");
    t3.status = "ready";
    t3.dependsOn = [];
    await changeWaits(harness, /Add the search box to the header/);
    await waitFor(() =>
      expect(screen.getByTestId("task-moved-sentence").textContent).toBe(
        `"${t3.title}" now waits for "Add the search box to the header". It runs after it is done, at your next Start or when you make other work ready.`,
      ),
    );
  });
});

/** A running session of proj_atlas that Stop all then ends (the fake's kill switch records it). */
async function stoppedAtlas(harness: Harness) {
  const base = harness.daemon.state.sessions[0] as SessionView;
  harness.daemon.state.sessions.push({
    ...base,
    id: "sess_stopped",
    projectId: "proj_atlas",
    status: "running",
    endedAt: null,
    startedAt: new Date(Date.now() - 60_000).toISOString(),
  });
  await harness.client.kill({ scope: "all", reason: "stop all from the UI" });
}

const RESTING =
  "Nothing can run until 09:30 (your API key's limit). Press Start at 09:30 and the work starts then.";

/**
 * W8f-left-25: a stopped project whose Continue where it stopped is kept for a credential's reset
 * ("Start at 09:30"), with this month's cap below its session budget: the stopped bar says, before
 * the press, when and on what condition it starts (GET /kill, the daemon's one sentence). Before,
 * it said nothing and the person learned it only after the reset.
 */
describe("w8g-start-money, wave 8: the stopped bar says a kept Continue's money condition (W8f-left-25)", () => {
  it("the bar shows 'Continue starts Atlas at 09:30 if this month's cap has $5.00 left ($2.40 now).' before Continue (w8g-start-tail, W8g-sm2-monthkept); Continue is sent naming no budget", async () => {
    const harness = createHarness({ monthLeftUsdMicro: 2_400_000 });
    await stoppedAtlas(harness);
    harness.daemon.state.credentialWaitNow.proj_atlas = {
      text: RESTING,
      save: null,
      startable: true,
    };
    const user = userEvent.setup();
    renderApp("/", harness, { pollIntervalMs: 40 });
    const bar = await screen.findByTestId("kill-banner");
    expect((await within(bar).findByTestId("kill-month-pause")).textContent).toBe(
      "Continue starts Atlas at 09:30 if this month's cap has $5.00 left ($2.40 now).",
    );
    expect(postedCalls(harness, "/sessions")).toEqual([]);
    await user.click(within(bar).getByTestId("kill-continue"));
    await waitFor(() => expect(postedCalls(harness, "/sessions")).toHaveLength(1));
    const body = (postedCalls(harness, "/sessions")[0]?.body ?? {}) as Record<string, unknown>;
    expect(body.projectId).toBe("proj_atlas");
    expect(body.budgetUsdMicro).toBeUndefined();
  });

  it("with the cap above the project's budget the bar says nothing of the cap", async () => {
    const harness = createHarness();
    await stoppedAtlas(harness);
    harness.daemon.state.credentialWaitNow.proj_atlas = {
      text: RESTING,
      save: null,
      startable: true,
    };
    renderApp("/", harness, { pollIntervalMs: 40 });
    const bar = await screen.findByTestId("kill-banner");
    await waitFor(() => expect(harness.daemon.state.gets).toContain("/kill"));
    expect(within(bar).queryByTestId("kill-month-pause")).toBeNull();
  });
});

/**
 * W8f-left-26 and W8f-left-27: the fake computes a missed kept start's line and Next as the
 * daemon does (from the fact and what is left of the cap now): the line says what to do, with
 * Open Settings, after a Stuck task's line; Next says the fact first.
 */
describe("w8g-start-money, wave 8: a missed kept start on the Overview (W8f-left-26, W8f-left-27)", () => {
  const AT = "2026-10-31T09:02:00.000Z";

  function missedAtlas() {
    // $1.60 left; the start would have run with $4.00.
    const harness = createHarness({ monthLeftUsdMicro: 1_600_000 });
    harness.daemon.state.requests = harness.daemon.state.requests.filter(
      (r) => r.projectId !== "proj_atlas",
    );
    harness.daemon.state.sessions = harness.daemon.state.sessions.filter(
      (x) => x.projectId !== "proj_atlas" || !["planned", "running", "paused"].includes(x.status),
    );
    for (const t of harness.daemon.state.tasks.filter((x) => x.projectId === "proj_atlas")) {
      t.status = t.id === "task_3" ? "ready" : "done";
      t.dependsOn = [];
      t.riskTier = 1;
    }
    harness.daemon.state.startMissed.proj_atlas = {
      at: AT,
      continuation: false,
      budgetUsdMicro: 4_000_000,
    };
    return harness;
  }

  it("the project line reads 'Not started at …: raise this month's cap in Settings' with Open Settings, and Next says the figure left now first", async () => {
    const harness = missedAtlas();
    const when = clockTime(AT, (await harness.client.me()).timezone ?? undefined, Date.now());
    renderApp("/projects/proj_atlas", harness);
    await screen.findByTestId("summary");
    await waitFor(() =>
      expect(screen.getAllByTestId("project-status")[0]?.textContent).toBe(
        `Not started at ${when}: raise this month's cap in Settings`,
      ),
    );
    const action = screen.getAllByTestId("project-status-action")[0];
    expect(action?.textContent).toBe("Open Settings");
    expect(action?.getAttribute("href")).toBe("/settings");
    const next = await screen.findByTestId("next");
    await waitFor(() =>
      expect(within(next).getAllByRole("listitem")[0]?.textContent).toBe(
        `Your Start at ${when} did not run: this month's cap has $1.60 left, below its $4.00 budget.`,
      ),
    );
  });

  it("W8f-left-27: a start that names no budget is measured at the project's own session budget, as the daemon's: below what is left of the cap no month's-cap sentence, at the default above it the sentence", async () => {
    // $1.60 left of the month; the default session budget is $5.00.
    const harness = createHarness({ monthLeftUsdMicro: 1_600_000 });
    const pause =
      "This month's cap has $1.60 left: the work pauses there until you raise the cap or the month ends.";
    expect((await harness.client.startCheck("proj_atlas")).monthPause).toBe(pause);
    // The project's session budget lowered to $1.50, as Settings sends it.
    const set = await harness.client.executeCommands({
      commands: [
        { name: "budget.set", params: { scope: "session", project: "proj_atlas", amountUsd: 1.5 } },
      ],
      source: "ui",
    });
    if (set.status === "pending")
      await harness.client.confirmCommand(set.pendingId ?? "", { answer: "yes" });
    const check = await harness.client.startCheck("proj_atlas");
    expect(check.sessionBudget.usdMicro).toBe(1_500_000);
    expect(check.monthPause).toBeNull();
    const agentId = (await harness.client.agents())[0]?.id ?? "";
    const started = await harness.client.startSession({ agentId, projectId: "proj_atlas" });
    expect(started.monthPause ?? null).toBeNull();
  });

  it("a Stuck task's line is not hidden behind it; Next keeps the missed fact first", async () => {
    const harness = missedAtlas();
    const [first, waiter] = harness.daemon.state.tasks.filter((x) => x.projectId === "proj_atlas");
    if (!first || !waiter) throw new Error("two tasks of proj_atlas");
    first.status = "failed";
    waiter.status = "ready";
    waiter.dependsOn = [first.id];
    const when = clockTime(AT, (await harness.client.me()).timezone ?? undefined, Date.now());
    renderApp("/projects/proj_atlas", harness);
    await screen.findByTestId("summary");
    await waitFor(() =>
      expect(screen.getAllByTestId("project-status")[0]?.textContent).toMatch(/^Stuck: /),
    );
    const next = await screen.findByTestId("next");
    await waitFor(() =>
      expect(within(next).getAllByRole("listitem")[0]?.textContent).toBe(
        `Your Start at ${when} did not run: this month's cap has $1.60 left, below its $4.00 budget.`,
      ),
    );
  });
});

/**
 * W8f-left-31 (W8e-left-15, W8b-left-20): one waiter on a held dependency is said once: the box's
 * sentence names the blocker, and its list line says only what to do. Before, the list said the
 * same blocker again ('"B" waits on "A", which you paused, so it cannot run. Resume "A", ...').
 */
describe("w8g-start-money, wave 8: the Start dialog says one waiter's blocker once (W8f-left-31)", () => {
  it('\'Nothing can run: "B" waits on "A", which you paused.\' then the list line \'Resume "A", or change what it waits for on the Tasks tab.\'', async () => {
    const harness = quietAtlas();
    const [held, waiter] = harness.daemon.state.tasks.filter((x) => x.projectId === "proj_atlas");
    if (!held || !waiter) throw new Error("two tasks of proj_atlas");
    held.status = "needs_human";
    harness.daemon.state.taskMeta.pausedByPerson.add(held.id);
    waiter.status = "ready";
    waiter.dependsOn = [held.id];
    const { dialog } = await openStart(harness);
    const box = await within(dialog).findByTestId("start-session-cannot-run");
    expect(within(box).getByTestId("start-session-blocked").textContent).toBe(
      `Nothing can run: "${waiter.title}" waits on "${held.title}", which you paused.`,
    );
    expect(
      within(box)
        .getAllByTestId("start-session-waiting")
        .map((l) => l.textContent),
    ).toEqual([`Resume "${held.title}", or change what it waits for on the Tasks tab.`]);
    expect(box.textContent?.split(`waits on "${held.title}"`).length).toBe(2);
  });

  it("with two waiters, the one the box names is said once and the other keeps its whole line", async () => {
    const harness = quietAtlas();
    const [held, waiter, other] = harness.daemon.state.tasks.filter(
      (x) => x.projectId === "proj_atlas",
    );
    if (!held || !waiter || !other) throw new Error("three tasks of proj_atlas");
    held.status = "needs_human";
    harness.daemon.state.taskMeta.pausedByPerson.add(held.id);
    for (const t of [waiter, other]) {
      t.status = "ready";
      t.dependsOn = [held.id];
    }
    const { dialog } = await openStart(harness);
    const box = await within(dialog).findByTestId("start-session-cannot-run");
    const sentence = within(box).getByTestId("start-session-blocked").textContent ?? "";
    // The box names the first waiter in the start check's order; the other keeps its whole line.
    const [named, rest] = sentence.includes(`"${waiter.title}" waits on`)
      ? [waiter, other]
      : [other, waiter];
    expect(sentence).toBe(
      `Nothing can run: "${named.title}" waits on "${held.title}", which you paused.`,
    );
    const lines = within(box)
      .getAllByTestId("start-session-waiting")
      .map((l) => l.textContent ?? "");
    expect(new Set(lines)).toEqual(
      new Set([
        `Resume "${held.title}", or change what it waits for on the Tasks tab.`,
        `"${rest.title}" waits on "${held.title}", which you paused, so it cannot run. Resume "${held.title}", or change what it waits for on the Tasks tab.`,
      ]),
    );
    expect(lines).toHaveLength(2);
  });
});

/**
 * W8f-left-30: a budget typed above what is left of the month's cap is refused in the dialog in
 * the daemon's own words, with what to do (`monthRefusalSentence`); before, the dialog said only
 * what was wrong. The widths are Playwright's (e2e/start-money-widths.spec.ts).
 */
describe("w8g-start-money, wave 8: the Start dialog refuses a budget above the cap in the daemon's words (W8f-left-30)", () => {
  it("'That is more than what is left of your monthly cap ($1.60). Give the session less, or raise the cap in Settings.' and Start off", async () => {
    const harness = createHarness({ monthLeftUsdMicro: 1_600_000 });
    const { user, dialog } = await openStart(harness);
    const budget = within(dialog).getByRole("textbox", { name: /Session budget/ });
    await user.clear(budget);
    await user.type(budget, "3");
    expect(within(dialog).getByTestId("start-session-budget-error").textContent).toBe(
      "That is more than what is left of your monthly cap ($1.60). Give the session less, or raise the cap in Settings.",
    );
    expect(within(dialog).getByTestId("confirm-start-session")).toBeDisabled();
  });
});
