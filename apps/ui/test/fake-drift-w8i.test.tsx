import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ApiError, createClient, type DaemonClient, type TaskView } from "../src/api/client.ts";
import { createFakeDaemon } from "./fake-daemon.ts";
import { TASKS } from "./fixtures.ts";
import { createHarness, fetchFromApp, type Harness, renderApp, testConfig } from "./helpers.tsx";

/**
 * w8i-fake-drift, wave 8: the fake daemon answers as the real one does, so the UI's own suite
 * tests what the person meets (validation rule 3). Each case names its real-daemon twin in
 * apps/ui/test/real-daemon-*.test.ts ('w8i-fake-drift, wave 8: ...').
 */

const clientOf = (daemon: ReturnType<typeof createFakeDaemon>): DaemonClient =>
  createClient(testConfig("tok"), fetchFromApp(daemon.app));

/** budget.set month as Settings sends it: a lowering with a tap, a raise confirmed on this PC. */
async function setMonth(client: DaemonClient, amountChf: number): Promise<void> {
  const raise = amountChf * 1_000_000 > (await client.me()).monthlyCap.chfMicro;
  const sent = await client.executeCommands({
    commands: [{ name: "budget.set", params: { scope: "month", amountChf } }],
    source: "ui",
    ...(raise ? {} : { confirm: "tap" as const }),
  });
  const done =
    sent.status === "pending"
      ? await client.confirmCommand(sent.pendingId ?? "", { answer: "device" })
      : sent;
  expect(done.status, JSON.stringify(done)).toBe("done");
}

const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: unknown) => (e instanceof ApiError ? e.message : String(e)),
  );

/**
 * W8i-chf-anchor and W8h-wf6-fakerate (money): the fake's monthly cap is the CHF figure the person
 * set, its USD at the daemon's rate (`state.chfPerUsd`), and every sentence about what is left of
 * it is said at that rate. Before, the fake kept the USD amount of 0.80 and said every figure at
 * 0.80 whatever the rate (real twin: 'w8i-fake-drift, wave 8: the fake's month figures at 1.25').
 */
describe("w8i-fake-drift, wave 8: the fake's monthly cap and what is left of it at the daemon's rate (W8i-chf-anchor, W8h-wf6-fakerate)", () => {
  it("CHF 100 set, then the rate moves to 1.25: GET /me says CHF 100.00 (USD 80), and a start above what is left is refused at 1.25 (CHF 70.00 left)", async () => {
    const daemon = createFakeDaemon({ token: "tok" });
    const client = clientOf(daemon);
    await setMonth(client, 100);
    expect((await client.me()).monthlyCap).toEqual({
      usdMicro: 125_000_000,
      chfMicro: 100_000_000,
    });
    daemon.state.chfPerUsd = 1.25;
    // Before: { usdMicro: 125_000_000, chfMicro: 100_000_000 } at any rate.
    expect((await client.me()).monthlyCap).toEqual({ usdMicro: 80_000_000, chfMicro: 100_000_000 });
    const [project] = await client.projects();
    const agentId = (await client.agents())[0]?.id ?? "";
    // sk-carried-nc (W8j-mg4-loglines): CHF 100 less the CHF 30.00 booked with the month's
    // USD 37.50 (spent at 0.80): CHF 70.00 left, USD 56 at 1.25. Before: USD 80 less USD 37.50
    // spent, CHF 53.13 at 1.25: the spend read at today's rate.
    const check = await client.startCheck(project?.id ?? "");
    expect(check.monthLeft).toEqual({ usdMicro: 56_000_000, chfMicro: 70_000_000 });
    // USD 56 (CHF 70.00) is what is left: it starts; a cent more is refused in the same CHF.
    const start = (budgetUsdMicro: number) =>
      refusal(
        client.startSession({
          agentId,
          projectId: project?.id ?? "",
          trigger: "manual",
          budgetUsdMicro,
        }),
      );
    expect(await start(56_010_000)).toBe(
      // Before: "(CHF 120.00)": USD 150 left at 0.80, whatever the rate.
      "That is more than what is left of your monthly cap (CHF 70.00). Give the session less, or raise the cap in Settings.",
    );
    expect(await start(56_000_000)).toBeNull();
  });

  it("the Start dialog at 1.25 after the cap was set at CHF 100: 'Left this month: CHF 70.00.'", async () => {
    const harness = createHarness();
    await setMonth(harness.client, 100);
    harness.daemon.state.chfPerUsd = 1.25;
    const user = userEvent.setup();
    renderApp("/projects/proj_atlas", harness);
    await screen.findByTestId("summary");
    await user.click(screen.getByTestId("start-session"));
    const dialog = await screen.findByTestId("start-session-dialog");
    // sk-carried-nc (W8j-mg4-loglines): the month's spend keeps the CHF booked at 0.80.
    await waitFor(() => expect(dialog).toHaveTextContent("Left this month: CHF 70.00."));
    expect(within(dialog).queryByText(/CHF 120\.00/)).toBeNull();
  });
});

const rowOf = async (id: string) =>
  (await screen.findAllByTestId("task-row")).find(
    (r) => r.getAttribute("data-task-id") === id,
  ) as HTMLElement;

/** A task of the fixtures' project in a given state, added to the fake daemon. */
function addTask(harness: Harness, id: string, title: string, extra: Partial<TaskView> = {}) {
  harness.daemon.state.tasks.push({
    ...(TASKS[2] as TaskView),
    id,
    title,
    projectId: "proj_atlas",
    riskTier: 1,
    prUrl: null,
    dependsOn: [],
    ...extra,
  });
}

/**
 * W8f-left-36 (W8e-left-20, W8c-left-17): a draft's Make ready says what a ready task meets now,
 * in the daemon's `preparedExplain` words from the fake's own state, as `preparedContextOf` reads
 * the daemon's. Before, the fake read only a session of the project running: with the hands-off
 * setting on, Stop all, quiet hours, a waiting continuation or another project's session it still
 * said "it runs at your next Start". Real twin: real-daemon-tasks.test.ts 'w8i-words-nc, wave 8: an
 * action's explain reads the task's own waits' ("a session starts for it by itself").
 */
/**
 * W8i-chf-anchor's sibling (the session budget): the project's session budget is the CHF figure the
 * person set, its USD at the daemon's rate. Before, the fake kept the USD amount at 0.80 (USD 10
 * for CHF 8), so at 1.25 its Start dialog said CHF 12.50. Real twin: real-daemon-budgets.test.ts 'a
 * project's session budget set at CHF 8.00 at 0.80, started at 1.25'.
 */
describe("w8i-fake-drift, wave 8: the fake's session budget is the CHF figure set, at the daemon's rate (W8i-chf-anchor)", () => {
  it("CHF 8.00 set at 0.80, then the rate moves to 1.25: the start check's session budget is USD 6.40, CHF 8.00", async () => {
    const daemon = createFakeDaemon({ token: "tok" });
    const client = clientOf(daemon);
    const [project] = await client.projects();
    const projectId = project?.id ?? "";
    const sent = await client.executeCommands({
      commands: [
        { name: "budget.set", params: { scope: "session", amountChf: 8, project: projectId } },
      ],
      source: "ui",
      confirm: "tap",
      projectId,
    });
    expect(sent.status, JSON.stringify(sent)).toBe("done");
    expect((await client.startCheck(projectId)).sessionBudget).toEqual({
      usdMicro: 10_000_000,
      chfMicro: 8_000_000,
    });
    daemon.state.chfPerUsd = 1.25;
    // Before: { usdMicro: 10_000_000, chfMicro: 12_500_000 }.
    expect((await client.startCheck(projectId)).sessionBudget).toEqual({
      usdMicro: 6_400_000,
      chfMicro: 8_000_000,
    });
  });
});

describe("w8i-fake-drift, wave 8: Make ready says what the fake's own state meets, clause by clause (W8f-left-36)", () => {
  const cases: [string, (h: Harness) => void, string][] = [
    ["nothing runs and no setting", () => {}, "it runs at your next Start"],
    [
      "a session of the project runs",
      (h) => runningOn(h, "proj_atlas"),
      "it joins the running session if it fits",
    ],
    [
      "the person's own session waits to go on",
      (h) => {
        h.daemon.state.startsWait.proj_atlas = {
          kind: "continuation",
          head: "Waiting until 15:40 (your subscription's limit)",
        };
      },
      "it joins your session when it goes on, if it fits",
    ],
    [
      "'Start a session by itself' on, nothing runs",
      (h) => byItself(h),
      "a session starts for it by itself",
    ],
    [
      "'Start a session by itself' on, another project's session runs",
      (h) => {
        byItself(h);
        runningOn(h, "proj_beacon");
      },
      "a session starts for it after the current one",
    ],
    [
      "'Start a session by itself' on, in the quiet hours",
      (h) => {
        byItself(h);
        h.daemon.state.quietNow = true;
      },
      "a session starts for it after your quiet hours",
    ],
    [
      "'Start a session by itself' on, Stop all is on",
      (h) => {
        byItself(h);
        h.daemon.state.killActive = true;
      },
      "it runs at your next Start once you allow sessions again",
    ],
  ];
  function runningOn(h: Harness, projectId: string) {
    const session = template as (typeof h.daemon.state.sessions)[number];
    h.daemon.state.sessions.push({
      ...session,
      id: `sess_live_${projectId}`,
      projectId,
      status: "running",
      endedAt: null,
      summary: "",
    });
  }
  function byItself(h: Harness) {
    h.daemon.state.settingValues["start_by_itself:proj_atlas"] = true;
  }
  // A session row of the fixtures, the shape a running one is made from.
  const template = createHarness().daemon.state.sessions[0];
  for (const [name, arrange, clause] of cases) {
    it(`${name}: 'Ready to run: ${clause}.'`, async () => {
      const user = userEvent.setup();
      const harness = createHarness();
      harness.daemon.state.sessions.splice(0, Infinity);
      addTask(harness, "t_draft", "Sketch the import", { status: "draft", version: 1 });
      arrange(harness);
      renderApp("/projects/proj_atlas/tasks", harness);
      await user.click(within(await rowOf("t_draft")).getByTestId("action-make_ready"));
      const dialog = await screen.findByTestId("action-dialog");
      expect(within(dialog).getByTestId("action-explain").textContent).toBe(
        `Ready to run: ${clause}.`,
      );
    });
  }
});

/**
 * W8f-left-37 (W8e-left-21, L4i-left-37): while the project's own session waits to go on, a Start
 * of it is refused with the daemon's one sentence, "Your session of 09:00 goes on by itself at
 * 11:40." (real-daemon-core.test.ts 'S-10: the person's session that waited goes on once ...').
 * Before, the fake answered the wait's head: "Waiting until 11:40 (...); then your session goes
 * on."
 */
describe("w8i-fake-drift, wave 8: the fake's one-wait refusal in the daemon's words (W8f-left-37)", () => {
  it("POST /sessions while the session of 09:00 waits until 11:40, and while a Start is kept for 15:40", async () => {
    const daemon = createFakeDaemon({ token: "tok", me: { timezone: "UTC" } });
    const client = clientOf(daemon);
    const agentId = (await client.agents())[0]?.id ?? "";
    // Today, as the daemon names a session of today by its time alone.
    const today = new Date().toISOString().slice(0, 10);
    for (const s of daemon.state.sessions)
      if (s.projectId === "proj_atlas") s.startedAt = `${today}T08:00:00.000Z`;
    daemon.state.sessions.push({
      ...(daemon.state.sessions[0] as (typeof daemon.state.sessions)[number]),
      id: "sess_waits",
      projectId: "proj_atlas",
      status: "stopped",
      startedAt: `${today}T09:00:00.000Z`,
    });
    daemon.state.startsWait.proj_atlas = {
      kind: "continuation",
      head: "Waiting until 11:40 (your subscription's limit)",
    };
    const start = () => refusal(client.startSession({ agentId, projectId: "proj_atlas" }));
    expect(await start()).toBe("Your session of 09:00 goes on by itself at 11:40.");
    daemon.state.startsWait.proj_atlas = {
      kind: "kept_start",
      head: "Starts at 15:40 (your subscription's limit)",
    };
    expect(await start()).toBe("A session of Atlas starts at 15:40.");
    daemon.state.startsWait.proj_atlas = {
      kind: "continuation",
      head: "Waiting for a new API key",
    };
    expect(await start()).toBe(
      "Your session of 09:00 goes on by itself once you save a new API key in Settings.",
    );
  });
});

/**
 * W8f-left-39 (W8e-left-40's fake half, W8b-left-30): a raised limit wakes the tasks paused at it,
 * and budget.set says so before its Undo, as the daemon's `withWoken` and `wokenLine`
 * (packages/commands budget.ts, session/budget-card.ts; real twin: budget-pause.test.ts 'once the
 * month's cap has room again ...' and the start check's wake in compose.ts). Before, the fake's
 * budget.set changed the figure only: the task stayed paused and its card open.
 */
describe("w8i-fake-drift, wave 8: raising a limit wakes its paused task, in the fake as in the daemon (W8f-left-39)", () => {
  function pausedAtMonth(harness: Harness) {
    addTask(harness, "t_paused", "Write the long guide", { status: "needs_human" });
    harness.daemon.state.requests.push({
      ...(harness.daemon.state.requests[0] as (typeof harness.daemon.state.requests)[number]),
      id: "req_month",
      taskId: "t_paused",
      projectId: "proj_atlas",
      status: "open",
      why: "seed",
      changeCard: {
        key: "task:budget_stop",
        source: "month",
        // The month's cap when it paused: CHF 150 at 0.80.
        cap_usd_micro: 187_500_000,
      } as never,
    });
  }

  it("Settings: the monthly cap raised to CHF 200: 'Raised the monthly cap from CHF 150.00 to CHF 200.00. 1 paused task is ready again: it runs at your next Start.'; the card closes and the task is ready", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    harness.daemon.state.sessions.splice(0, Infinity);
    pausedAtMonth(harness);
    renderApp("/settings", harness);
    const rows = await screen.findAllByTestId("setting-row");
    const cap = rows.find((r) => r.dataset.key === "human.monthly_cap");
    await user.click(within(cap as HTMLElement).getByTestId("setting-change"));
    const dialog = await screen.findByTestId("setting-dialog");
    const input = within(dialog).getByTestId("setting-value");
    await user.clear(input);
    await user.type(input, "200");
    await user.click(within(dialog).getByTestId("setting-apply"));
    const pending = await within(dialog).findByTestId("command-pending");
    await user.click(within(pending).getByTestId("command-yes"));
    expect((await within(dialog).findByTestId("command-sentence")).textContent).toContain(
      "Raised the monthly cap from CHF 150.00 to CHF 200.00. 1 paused task is ready again: it runs at your next Start.",
    );
    expect(harness.daemon.state.tasks.find((t) => t.id === "t_paused")?.status).toBe("ready");
    expect(harness.daemon.state.requests.find((r) => r.id === "req_month")?.status).toBe(
      "withdrawn",
    );
  });

  it("the start check wakes it too once the limit is above the card's; the same limit leaves it paused", async () => {
    const daemon = createFakeDaemon({ token: "tok" });
    const client = clientOf(daemon);
    addTask({ daemon } as Harness, "t_paused", "Write the long guide", { status: "needs_human" });
    daemon.state.requests.push({
      ...(daemon.state.requests[0] as (typeof daemon.state.requests)[number]),
      id: "req_month",
      taskId: "t_paused",
      projectId: "proj_atlas",
      status: "open",
      why: "seed",
      changeCard: { key: "task:budget_stop", source: "month", cap_usd_micro: 187_500_000 } as never,
    });
    await client.startCheck("proj_atlas");
    expect(daemon.state.tasks.find((t) => t.id === "t_paused")?.status).toBe("needs_human");
    // The day's rate moved: CHF 150 is USD 214.29 at 0.70, above the card's USD 187.50 (as a
    // cap raised on another screen would be): the next start check wakes it.
    daemon.state.chfPerUsd = 0.7;
    await client.startCheck("proj_atlas");
    expect(daemon.state.tasks.find((t) => t.id === "t_paused")?.status).toBe("ready");
  });
});

/**
 * W8h-wr7-fakeresolve (W8g-od2-lowercase's siblings): budget.set, repo.create, repo.take_over and
 * project.switch name their project as the daemon's `resolveProject` does: by id, else by its
 * words (one match is it; several are refused naming them), and with no name the open project,
 * else "No project is open; say which project it is for.". Before, the fake matched the exact name
 * only and said "This computer has no such project. Open one from Home." for every miss. Real
 * twin: real-daemon-core.test.ts 'w8i-fake-drift, wave 8: the commands name their project by its
 * words'.
 */
describe("w8i-fake-drift, wave 8: the fake's commands name their project as the daemon's do (W8h-wr7-fakeresolve)", () => {
  const SEVERAL = 'Several projects match "Kite": "Kite club" and "Kite shop". Say which one.';
  const run = (client: DaemonClient, name: string, params: Record<string, unknown>) =>
    client.executeCommands({
      commands: [{ name, params }],
      wordsUsed: name,
      source: "ui",
      confirm: "tap",
    });
  it("by its words, several, none named and none open", async () => {
    const daemon = createFakeDaemon({ token: "tok" });
    const client = clientOf(daemon);
    const atlas = daemon.state.projects.find((p) => p.id === "proj_atlas");
    if (!atlas) throw new Error("fixture changed");
    for (const name of ["Kite club", "Kite shop"])
      daemon.state.projects.push({
        ...atlas,
        id: `proj_${name.replace(" ", "_")}`,
        name,
        active: false,
      });
    // By its words: "atlas" is Atlas.
    const set = await run(client, "budget.set", {
      scope: "project",
      amountChf: 3,
      project: "atlas",
    });
    expect(set.status, JSON.stringify(set)).toBe("done");
    expect((set as { sentence?: string }).sentence).toMatch(/the project budget for Atlas/);
    // Several match: each command refuses naming them.
    for (const [name, params] of [
      ["budget.set", { scope: "project", amountChf: 3, project: "Kite" }],
      ["repo.create", { project: "Kite" }],
      ["repo.take_over", { project: "Kite" }],
      ["project.switch", { project: "Kite" }],
    ] as const) {
      const r = await run(client, name, params);
      expect(r.status, name).toBe("refused");
      expect((r as { reason?: string }).reason, name).toBe(SEVERAL);
    }
    // None open and none named.
    for (const p of daemon.state.projects) p.active = false;
    const none = await run(client, "budget.set", { scope: "project", amountChf: 3 });
    expect(none.status).toBe("refused");
    expect((none as { reason?: string }).reason).toBe(
      "No project is open; say which project it is for.",
    );
  });
});

/**
 * W8h-wr7-fakeplanning (W8g-sm2-runbar): the fake models a running session in its planning
 * phase, so the run bar's words are tested in the UI's own suite too: 'Atlas · plans the session',
 * and for the continuation of the person's session that waited, 'Atlas · goes on with your session
 * of 10:00' (real twin: real-daemon-core.test.ts 'w8h-words-redo, wave 8' W8g-sm2-runbar case: the
 * same text through GET /running). Before, a running session of the fake was working or between
 * tasks, never planning.
 */
describe("w8i-fake-drift, wave 8: a running session in its planning phase on the run bar (W8h-wr7-fakeplanning)", () => {
  const planningSession = (harness: Harness) => {
    const base = harness.daemon.state.sessions[0] as (typeof harness.daemon.state.sessions)[number];
    harness.daemon.state.sessions.push({
      ...base,
      id: "sess_plans",
      projectId: "proj_atlas",
      status: "running",
      endedAt: null,
      startedAt: new Date(Date.now() - 60_000).toISOString(),
      currentTask: null,
    });
  };
  it("a session that plans: 'Atlas · plans the session'", async () => {
    const harness = createHarness();
    planningSession(harness);
    harness.daemon.state.runPlanning = { sess_plans: {} };
    renderApp("/", harness);
    const bar = await screen.findByTestId("run-indicator-bar");
    await waitFor(() =>
      expect(within(bar).getByTestId("run-text").textContent).toBe("Atlas · plans the session"),
    );
  });
  it("the continuation of your session of 10:00, while it plans: 'Atlas · goes on with your session of 10:00'", async () => {
    const harness = createHarness();
    planningSession(harness);
    harness.daemon.state.runPlanning = { sess_plans: { continues: { at: "10:00" } } };
    renderApp("/", harness);
    const bar = await screen.findByTestId("run-indicator-bar");
    await waitFor(() =>
      expect(within(bar).getByTestId("run-text").textContent).toBe(
        "Atlas · goes on with your session of 10:00",
      ),
    );
    const running = await harness.client.running();
    expect(running.find((v) => v.sessionId === "sess_plans")).toMatchObject({
      state: "planning",
      what: "goes on with your session of 10:00",
      text: "Atlas · goes on with your session of 10:00",
    });
  });
});

/**
 * W8h-ct8-fakesplit's second half (the 'there' words after a switch, L4c-left-10): as the
 * daemon's `switchedHere` (conversation/agent.ts), "there" is the project the newest switch of
 * this conversation made active, while that switch is not undone; with none, chat asks which
 * project. Before, the fake asked "Which project: ...?" even right after "switch to Beacon".
 * Real twin: the daemon's chat cases in real-daemon-*.test.ts and packages/runtime's chat tests
 * (L4c-left-10).
 */
describe("w8i-fake-drift, wave 8: 'there' after a switch in this conversation (W8h-ct8-fakesplit)", () => {
  it("'switch to Beacon', then 'add a task there: ...' adds it to Beacon without asking; after the switch is undone, it asks", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/projects/proj_atlas/chat", harness);
    const input = await screen.findByTestId("chat-input");
    await waitFor(() => expect(input).toBeEnabled());
    const say = async (text: string, n: number) => {
      await user.type(input, text);
      await user.click(screen.getByTestId("chat-send"));
      await waitFor(() => expect(screen.getAllByTestId("chat-agent")).toHaveLength(n));
      return screen.getAllByTestId("chat-agent")[n - 1] as HTMLElement;
    };
    await say("switch to Beacon", 1);
    const added = await say("add a task there: write the about page", 2);
    expect(added).toHaveTextContent('Added "Write the about page" to Beacon.');
    expect(added).not.toHaveTextContent("Which project");
    // The switch undone: "there" names no project any more, so chat asks.
    const sw = harness.daemon.state.changes.find(
      (c) => (c.commands[0] as { name?: string } | undefined)?.name === "project.switch",
    );
    if (!sw) throw new Error("no switch row");
    sw.undoState = "undone";
    const asked = await say("add a task there: write the contact page", 3);
    expect(asked).toHaveTextContent("Which project: Atlas or Beacon?");
  });
});

/**
 * U-105 (F6), review: the drawer's Edit line (PUT /tasks/:id) quotes a long criterion from where
 * it changed, as the daemon does. Real twin: 'U-105 (F6), review: a long criterion or outcome
 * with words added at its end ...' in real-daemon-tasks.test.ts.
 */
describe("U-105 (F6), review: the fake's Edit line quotes a long criterion and outcome from where they change, and the outcome's dropped words", () => {
  it("words added at the end of the real month-filter criterion and outcome show in the line", async () => {
    const daemon = createFakeDaemon({ token: "tok" });
    const client = clientOf(daemon);
    const [project] = await client.projects();
    const MONTH =
      "A labelled month filter has 'All months' plus March to October; picking a month shows only that month's club days; hidden items are hidden with the hidden attribute or a CSS class, not a style attribute";
    const ADDED = "; 'All months' is shown first and selected when the page opens";
    const OUTCOME =
      "kite/season.html, with its logic in a plain kite/season.js, lists the eight club days from window.KITE_CLUB_DAYS. It has a month filter, a Next club day line at the top and an Add to calendar link for each club day. It shows the contact email, and leader first names only if the person said yes.";
    const S = "Build kite/season.html with month filter and Next club day line";
    const t = await client.createTask(project?.id ?? "", {
      title: S,
      outcome: OUTCOME,
      acceptanceCriteria: [MONTH],
      riskTier: 1,
      priority: "normal",
      status: "ready",
    });
    const version = async () =>
      (await client.tasks(project?.id ?? "")).find((x) => x.id === t.id)?.version ?? 0;
    const criterion = await client.updateTask(t.id, {
      version: await version(),
      acceptanceCriteria: [`${MONTH}${ADDED}`],
    });
    expect(criterion.change?.sentence).toBe(
      `Changed "${S}": the criterion "…not a style attribute" to "…not a style attribute${ADDED}".`,
    );
    const outcome = await client.updateTask(t.id, {
      version: await version(),
      outcome: `${OUTCOME} The month filter shows "All months" first and selects it when the page opens.`,
    });
    expect(outcome.change?.sentence).toBe(
      `Changed "${S}": what done looks like to "…the person said yes. The month filter shows 'All months' first and selects it when the page opens".`,
    );
    // Join review: old words dropped are said too, after the criteria's words.
    const LAST = " It shows the contact email, and leader first names only if the person said yes.";
    const both = await client.updateTask(t.id, {
      version: await version(),
      outcome: OUTCOME.replace(LAST, ""),
      acceptanceCriteria: [`${MONTH}${ADDED}`, "Each club day has an Add to calendar link"],
    });
    expect(both.change?.sentence).toBe(
      `Changed "${S}": a new criterion "Each club day has an Add to calendar link" and what done looks like to "…for each club day", removing "It shows the contact email, and leader first names only if…".`,
    );
  });

  it("words that only move are not said as removed (join review)", async () => {
    const daemon = createFakeDaemon({ token: "tok" });
    const client = clientOf(daemon);
    const [project] = await client.projects();
    const S = "Write the season page";
    const t = await client.createTask(project?.id ?? "", {
      title: S,
      outcome: "The season page shows dates and the email.",
      acceptanceCriteria: [],
      riskTier: 1,
      priority: "normal",
      status: "ready",
    });
    const version = async () =>
      (await client.tasks(project?.id ?? "")).find((x) => x.id === t.id)?.version ?? 0;
    const moved = await client.updateTask(t.id, {
      version: await version(),
      outcome: "The season page shows the dates and email.",
    });
    expect(moved.change?.sentence).toBe(
      `Changed "${S}": what done looks like to "The season page shows the dates and email".`,
    );
    const dropped = await client.updateTask(t.id, {
      version: await version(),
      outcome: "The season page shows the dates.",
    });
    expect(dropped.change?.sentence).toBe(
      `Changed "${S}": what done looks like to "The season page shows the dates", removing "and email".`,
    );
  });
});
