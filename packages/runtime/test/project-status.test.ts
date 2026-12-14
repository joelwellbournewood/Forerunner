import { ForerunnerError, SimulatedClock } from "@forerunner/platform";
import { openStore, type StateStore, type TaskRow } from "@forerunner/state";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type PlanState, projectStatusLine } from "../src/daemon/project-status.ts";
import { projectCard, projectSummary } from "../src/daemon/views.ts";
import {
  INTAKE_NEEDS_A_MODEL,
  intakeFailureWords,
  readIntakeReply,
} from "../src/session/intake.ts";

/**
 * The project's status sentence (design §2 "Project status"): one sentence replaces the stage,
 * health, status and autonomy badges on the header, the Overview and Home. Before, the header
 * read "planning · good · active · autonomy: Standard (level 2)" while a session worked, and
 * "Stage planning" with "Next steps: Nothing planned" once every task was done (walk
 * first-project, words-and-structure). First match wins; each rule is one case here.
 */
describe("project status sentence (design §2)", () => {
  let store: StateStore;
  let human = "";
  let agent = "";
  let project = "";

  beforeEach(async () => {
    const clock = new SimulatedClock("2026-11-01T09:00:00Z");
    store = await openStore({ url: "sqlite::memory:", clock });
    human = (
      await store.human.insert({
        name: "Robin",
        email: "robin@example.test",
        timezone: "Europe/Zurich",
        notify_prefs: {},
        default_autonomy: 2,
        monthly_cap_usd_micro: 150_000_000,
        locale: "en",
      })
    ).id;
    agent = (
      await store.agent.insert({
        name: "Alice",
        owner_human_id: human,
        model_config: {},
        memory_location: "local",
        status: "active",
        kind: "principal",
      })
    ).id;
    project = (
      await store.project.insert({
        name: "Quote page",
        goal: "A page that shows a random quote",
        repos: [],
        stage: "planning",
        status: "active",
        budget_usd_micro: 0,
        autonomy_level: 2,
        summary_cache: {},
        data_assets: [],
        settings: {},
        small_project_mode: true,
        active: true,
      })
    ).id;
  });
  afterEach(async () => {
    await store.close();
  });

  const task = async (
    title: string,
    status: TaskRow["status"],
    extra: { depends_on?: string[]; risk_tier?: number } = {},
  ) =>
    (
      await store.task.insert({
        project_id: project,
        title,
        outcome: `${title} done`,
        acceptance_criteria: ["works"],
        risk_tier: extra.risk_tier ?? 1,
        status,
        budget_usd_micro: 1_000_000,
        depends_on: extra.depends_on ?? [],
        reason: status === "failed" ? "Claude did not answer (model call failed)" : "seed",
        author_agent: agent,
      })
    ).id;
  const card = (
    facts: Parameters<typeof projectCard>[4] = { sandboxReady: true, folder: () => "/work/quote" },
  ) => projectCard(store, project, 0.8, human, facts);

  it("1. a plan waiting for approval comes first: 'Waiting for you: approve the plan'", async () => {
    const c = await card({
      sandboxReady: true,
      plan: async () => ({ state: "pending", error: null }),
      folder: () => null,
    });
    expect(c.statusLine).toEqual({
      kind: "waiting",
      text: "Waiting for you: approve the plan",
      action: { kind: "link", label: "Open", to: "/inbox" },
    });
  });

  // l4-selftasks-check, run L4 (L4-selftasks-112 (b); live check 4: "Waiting for you: 1
  // question" when the only card was the agent's suggested changes to the tasks).
  it("l4-selftasks-check, run L4: the agent's suggestion card is counted as a suggestion, never a question", async () => {
    await task("Write the README", "ready");
    const suggest = () =>
      store.humanRequest.insert({
        human_id: human,
        project_id: project,
        task_id: null,
        kind: "decision",
        why: 'The coder\'s report on "Create the page" says: "\'Style the page\' is two jobs". Nothing changes until you say yes.',
        steps: ['Split "Style the page" into "A" and "B".'],
        options: ["Make these changes", "Keep the tasks"],
        blocking: false,
        risk: "low",
        change_card: { key: "task_proposal", project_id: project },
        author_agent: agent,
      });
    await suggest();
    expect((await card()).statusLine?.text).toBe("Waiting for you: 1 suggestion");
    await suggest();
    expect((await card()).statusLine?.text).toBe("Waiting for you: 2 suggestions");
  });

  it("1. an open card names its task; two read 'Waiting for you: 2 questions'", async () => {
    const a = await task("Decide where the page is published", "needs_human");
    await task("Write the README", "ready");
    const ask = (taskId: string | null) =>
      store.humanRequest.insert({
        human_id: human,
        project_id: project,
        task_id: taskId,
        kind: "decision",
        why: "Where is it published?",
        steps: [],
        options: ["Locally"],
        blocking: true,
        risk: "low",
        change_card: null,
        author_agent: agent,
      });
    const first = await ask(a);
    expect((await card()).statusLine?.text).toBe(
      'Waiting for you: "Decide where the page is published"',
    );
    await ask(null);
    // Answer opens the oldest card, as Home's Needs you rows do (polish-words, later #55).
    expect((await card()).statusLine).toMatchObject({
      kind: "waiting",
      text: "Waiting for you: 2 questions",
      action: { label: "Answer", to: `/inbox#card-${first.id}` },
    });
  });

  it("2. while a session works: 'Working on \"X\" (n of m done)' with Open running session", async () => {
    await task("Create the page skeleton in index.html", "done");
    const running = await task("Show a random quote on every load", "in_progress");
    await task("Style the page", "ready");
    const s = await store.session.insert({
      agent_id: agent,
      project_id: project,
      trigger: "manual",
      plan: {},
      budget_cap_usd_micro: 5_000_000,
      step_cap: 200,
      spent_usd_micro: 0,
      steps: 0,
      status: "running",
      summary: "",
      handoff: {},
      runner: "pc",
      author_agent: agent,
    });
    await store.event.append(s.id, "task.started", {
      taskId: running,
      title: "Show a random quote on every load",
      specialist: "coder",
    });
    const c = await card();
    expect(c.statusLine).toEqual({
      kind: "working",
      text: 'Working on "Show a random quote on every load" (1 of 3 done)',
      action: { kind: "link", label: "Open running session", to: `/sessions/${s.id}` },
    });
    expect(c.working).toMatchObject({
      sessionId: s.id,
      agentName: "Alice",
      taskId: running,
      taskTitle: "Show a random quote on every load",
    });
    expect(c.progress).toEqual({ done: 1, total: 3 });
  });

  it("the session that drafts the plan is not 'working': the project reads Drafting the plan… (bench walk)", async () => {
    await store.session.insert({
      agent_id: agent,
      project_id: project,
      trigger: "manual",
      plan: { intake: { project_id: project, deadline: "2026-11-01T10:00:00Z" } },
      budget_cap_usd_micro: 1_000_000,
      step_cap: 4,
      spent_usd_micro: 0,
      steps: 0,
      status: "running",
      summary: "intake: Quote page",
      reason: "intake of Quote page",
      handoff: {},
      runner: "pc",
      author_agent: agent,
    });
    const c = await card({
      sandboxReady: null,
      plan: async () => ({ state: "drafting", error: null }),
    });
    expect(c.working).toBeNull();
    expect(c.statusLine).toEqual({ kind: "planning", text: "Drafting the plan…", action: null });
  });

  it("3. a failed task that others wait on: 'Stuck: \"X\" failed; 2 tasks wait on it'", async () => {
    const failed = await task("Style the page", "failed");
    await task("Check every file loads", "ready", { depends_on: [failed] });
    await task("Write the README", "ready", { depends_on: [failed] });
    expect((await card()).statusLine).toMatchObject({
      kind: "stuck",
      text: 'Stuck: "Style the page" failed; 2 tasks wait on it',
      action: { label: "Open Tasks" },
    });
  });

  it("3. a full-review task without Docker: 'Waiting for Docker: 1 task'", async () => {
    await task("Check every file loads", "ready", { risk_tier: 2 });
    expect((await card({ sandboxReady: false, folder: () => null })).statusLine).toMatchObject({
      kind: "docker",
      text: "Waiting for Docker: 1 task",
      action: { label: "Set up Docker", to: "/settings#sandbox" },
    });
  });

  // d1109-run-visible (V-3): only the person's Start starts work (D6); it read "Ready to continue:
  // 2 tasks ready".
  it("4. tasks that can run: 'Ready: 2 tasks wait for your Start' with Continue", async () => {
    const first = await task("Create index.html", "ready");
    await task("Write the README", "ready");
    await task("Style the page", "ready", { depends_on: [first] });
    expect((await card()).statusLine).toEqual({
      kind: "ready",
      text: "Ready: 2 tasks wait for your Start",
      action: { kind: "start", label: "Continue", to: null },
    });
  });

  it("4. ready work offers Continue only when a Start would start: Connect Claude without a key, nothing under Stop all (later #62, #49)", async () => {
    // Before: "Ready to continue: 1 task ready [Continue]" without a key, and Continue led to a
    // Start dialog whose Start was disabled.
    await task("Create index.html", "ready");
    expect((await card({ sandboxReady: null, hasModel: false })).statusLine).toEqual({
      kind: "ready",
      text: "Ready: 1 task. Claude is not connected.",
      action: { kind: "link", label: "Connect Claude", to: "/setup" },
    });
    // Stop all on: the header's stopped bar has Allow sessions again; the line offers nothing.
    expect((await card({ sandboxReady: null, hasModel: true, stopped: true })).statusLine).toEqual({
      kind: "ready",
      text: "Ready: 1 task. Sessions are stopped.",
      action: null,
    });
    expect((await card({ sandboxReady: null, hasModel: true, stopped: false })).statusLine).toEqual(
      {
        kind: "ready",
        text: "Ready: 1 task waits for your Start",
        action: { kind: "start", label: "Continue", to: null },
      },
    );
  });

  it("5. the plan being drafted, or failed in words", async () => {
    expect(
      (
        await card({
          sandboxReady: null,
          plan: async () => ({ state: "drafting", error: null }),
        })
      ).statusLine,
    ).toEqual({ kind: "planning", text: "Drafting the plan…", action: null });
    // The card reads the intake's own words through its facts, and whether Claude is connected.
    expect(
      (
        await card({
          sandboxReady: null,
          plan: async () => ({
            state: "failed",
            error: intakeFailureWords(new ForerunnerError("unavailable", INTAKE_NEEDS_A_MODEL)),
          }),
          hasModel: false,
        })
      ).statusLine,
    ).toEqual({
      kind: "planning_failed",
      text: "Planning failed: Claude is not connected",
      action: { kind: "link", label: "Connect Claude", to: "/setup" },
    });
  });

  /**
   * Review of fix/progress-navigation: Home read "Planning failed: Planning from the brief needs
   * a Claude key or subscription. Add one in the app: Settings → Accounts and keys → Open the
   * setup assistant, then retry." (about 170 characters, the error in full) with no button, and
   * "You rejected the plan. Nothing was written." with none either. Design §2 item 5, §3.3,
   * §5.1: a short sentence (80 characters at most) and the one button that unblocks it. Fed
   * with what the intake really records (`intakeFailureWords`), not a made-up error.
   */
  it("5. planning failed: a short reason and the one button that unblocks it; a rejected plan offers a new one", () => {
    const line = (planError: string | null, hasModel: boolean | null, plan: PlanState = "failed") =>
      projectStatusLine({
        projectId: "p1",
        tasks: [],
        displays: new Map(),
        cards: [],
        plan,
        planError,
        hasModel,
        working: null,
        folder: null,
      });
    const noKey = intakeFailureWords(new ForerunnerError("unavailable", INTAKE_NEEDS_A_MODEL));
    expect(noKey).toContain("needs a Claude key or subscription");
    // No Claude now: Try again cannot work (the retry route refuses), so the button connects it.
    expect(line(noKey, false)).toEqual({
      kind: "planning_failed",
      text: "Planning failed: Claude is not connected",
      action: { kind: "link", label: "Connect Claude", to: "/setup" },
    });
    // Connected since: what happened then, and Try again drafts the plan now.
    expect(line(noKey, true)).toEqual({
      kind: "planning_failed",
      text: "Planning failed: Claude was not connected",
      action: { kind: "retry", label: "Try again", to: null },
    });
    // Whatever went wrong while Claude is connected: a short reason and Try again.
    const provider = (providerCode: string) =>
      new ForerunnerError("provider_error", "the planning call ended error: model call failed", {
        details: { providerCode },
      });
    const refused = (reply: string): unknown => {
      try {
        readIntakeReply(reply);
      } catch (e) {
        if (e instanceof ForerunnerError) e.details.retried = true;
        return e;
      }
      throw new Error(`the intake read ${reply} as a plan`);
    };
    const cases: [unknown, string][] = [
      [provider("provider_error"), "Planning failed: Claude did not answer"],
      [provider("rate_limited"), "Planning failed: Claude was busy"],
      [provider("network"), "Planning failed: Claude could not be reached"],
      [new ForerunnerError("timeout", "planning timed out"), "Planning failed: it took too long"],
      // The intake asked twice before it gave up (fix/intake-live's words end with that).
      [
        new ForerunnerError("timeout", "planning timed out", { details: { retried: true } }),
        "Planning failed: it took too long",
      ],
      [
        new ForerunnerError("budget_exceeded", "over budget"),
        "Planning failed: it used up its budget",
      ],
      [new ForerunnerError("killed", "stopped"), "Planning failed: it was stopped"],
      // The reader's own errors for a reply that is no plan and a plan without its tasks, as
      // the intake throws them after its one retry (fix/intake-live words them).
      [
        refused("Here is the plan you asked for."),
        "Planning failed: Claude's answer was not a plan",
      ],
      [refused("{}"), "Planning failed: Claude's answer was not a plan"],
      [refused('{"plan":{}}'), "Planning failed: Claude's plan was incomplete"],
    ];
    for (const [error, text] of cases)
      expect(line(intakeFailureWords(error), true)).toEqual({
        kind: "planning_failed",
        text,
        action: { kind: "retry", label: "Try again", to: null },
      });
    // An error nobody worded: its first sentence, cut at a word to stay within 80 characters.
    const long = line(
      intakeFailureWords(
        new Error(
          `The repository host answered something nobody expected while the plan was being saved ${"and more ".repeat(20)}. Second sentence.`,
        ),
      ),
      null,
    );
    expect(long.text.length).toBeLessThanOrEqual(80);
    expect(long.text).toMatch(/^Planning failed: The repository host answered .*…$/);
    expect(long.text).not.toContain("Second sentence");
    expect(long.action).toEqual({ kind: "retry", label: "Try again", to: null });
    // No reason recorded at all.
    expect(line(null, true).text).toBe("Planning failed");
    // Design §3.3: "You rejected the plan. Nothing from it was written. [Draft a new plan]".
    expect(line(null, true, "rejected")).toEqual({
      kind: "planning_failed",
      text: "You rejected the plan. Nothing from it was written.",
      action: { kind: "retry", label: "Draft a new plan", to: null },
    });
    expect(line(null, false, "rejected").action).toEqual({
      kind: "link",
      label: "Connect Claude",
      to: "/setup",
    });
    for (const l of [line(noKey, false), line(noKey, true), line(null, true, "rejected")])
      expect(l.text.length).toBeLessThanOrEqual(80);
  });

  it("6. every task done: 'Done: all 3 tasks.' with Open your files; the path stays on the card (cancelled ones not counted)", async () => {
    await task("Create index.html", "done");
    await task("Style the page", "done");
    await task("Write the README", "done");
    await task("An idea dropped", "cancelled");
    const c = await card();
    // polish-words (later #53, #54): the path, with the project's id in it, is not in the
    // sentence; the Overview's Your files shows it (`folder`).
    expect(c.statusLine).toMatchObject({
      kind: "done",
      text: "Done: all 3 tasks.",
      action: { kind: "link", label: "Open your files" },
    });
    expect(c.progress).toEqual({ done: 3, total: 3 });
    expect(c.folder).toBe("/work/quote");
  });

  it("names up to three kinds of cards, then 'and N more' (design §5.5; the review of polish-words)", () => {
    const kinds = [
      { key: "critic:signoff", reason: "verdict" },
      { key: "task:budget_stop", source: "task" },
      { key: "person:questions" },
      { key: "findings:blocked" },
      { key: "findings:blocked" },
    ];
    const line = (n: number) =>
      projectStatusLine({
        projectId: "p1",
        tasks: kinds.slice(0, n).map((_, i) => ({
          id: `t${i}`,
          title: `Task ${i}`,
          status: "needs_human",
          depends_on: [],
        })),
        displays: new Map(),
        cards: kinds.slice(0, n).map((c, i) => ({
          id: `r${i}`,
          task_id: `t${i}`,
          change_card: { task_id: `t${i}`, ...c } as never,
        })),
        plan: null,
        working: null,
        folder: null,
      }).text;
    // Before: "Waiting for you: 1 sign-off, 1 paused task and 1 more" (the bench's three kinds).
    expect(line(3)).toBe("Waiting for you: 1 sign-off, 1 paused task and 1 question");
    expect(line(5)).toBe("Waiting for you: 1 sign-off, 1 paused task, 1 question and 2 more");
    expect(line(5).length).toBeLessThanOrEqual(80);
  });

  it("writes no raw states, ids or zero counts, within 80 characters but for the path", () => {
    const line = projectStatusLine({
      projectId: "p1",
      tasks: [{ id: "a", title: "x".repeat(200), status: "in_progress", depends_on: [] }],
      displays: new Map(),
      cards: [],
      plan: null,
      working: {
        sessionId: "s1",
        agentName: "Alice",
        taskId: "a",
        taskTitle: "x".repeat(200),
        since: null,
      },
      folder: null,
    });
    expect(line.text.length).toBeLessThanOrEqual(80);
    expect(line.text).not.toMatch(/in_progress|needs_human|[0-9a-f]{8}-[0-9a-f]{4}/);
  });

  it("the Overview's Next is computed when read: open tasks in run order with their status words", async () => {
    const first = await task("Create index.html", "ready");
    await task("Style the page", "ready", { depends_on: [first] });
    await task("Write the README", "ready", { depends_on: [first] });
    await task("Check every file loads", "draft");
    await task("Old work", "done");
    const s = await projectSummary(store, project, 0.8, { sandboxReady: true });
    expect(s.next).toEqual([
      '"Create index.html": Ready',
      '"Style the page": Waiting for "Create index.html"',
      '"Write the README": Waiting for "Create index.html"',
      "and 1 more",
    ]);
  });
});

/**
 * d1109-run-visible V-3 (D6, the owner, 2026-11-09: "the user clearly states when a session will
 * run"; the decision that the person's session goes on by itself, "shown on the run indicator
 * while it waits ('Waiting until 15:40, then it goes on', with Cancel)"): the project's sentence
 * says what waits to start and when, after the working rule, each within 80 characters.
 */
describe("d1109-run-visible, run C: what waits to start, on the project's line (V-3)", () => {
  const ready = { key: "ready", label: "Ready", tone: "neutral" } as never;
  const line = (
    startsWait: Parameters<typeof projectStatusLine>[0]["startsWait"],
    working = null,
  ) =>
    projectStatusLine({
      projectId: "p1",
      tasks: [
        { id: "t1", title: "B", status: "ready", depends_on: [] },
        { id: "t2", title: "C", status: "ready", depends_on: [] },
      ],
      displays: new Map([
        ["t1", ready],
        ["t2", ready],
      ]),
      cards: [],
      plan: "none",
      working,
      folder: null,
      startsWait,
    });
  const CANCEL = { kind: "cancel", label: "Cancel", to: null };

  it("the person's session waiting to go on: its time, then it goes on; its Cancel is the bar's", () => {
    // l4-starts-sessions (L4-money-208, D8: one place per fact): the run indicator's entry (the
    // bar on every page, Working now) carries the wait's Cancel; before, the line had its own.
    expect(
      line({ kind: "continuation", head: "Waiting until 15:40 (your subscription's limit)" }),
    ).toEqual({
      kind: "paused",
      text: "Waiting until 15:40 (your subscription's limit), then it goes on",
      action: null,
    });
    expect(
      line({ kind: "continuation", head: "Waiting until 07:00 (after your quiet hours)" }).text,
    ).toBe("Waiting until 07:00 (after your quiet hours), then it goes on");
    // A refusal: where a new key is saved, which is what lets it go on.
    expect(
      line({
        kind: "continuation",
        head: "Waiting for a new API key",
        save: { label: "Save a new key", to: "/settings#credentials" },
      }),
    ).toEqual({
      kind: "waiting",
      text: "Waiting for a new API key, then it goes on",
      action: { kind: "link", label: "Save a new key", to: "/settings#credentials" },
    });
  });

  it("a Start kept for the reset, a held hands-off start and a person start behind another session", () => {
    expect(
      line({ kind: "kept_start", head: "Starts at 15:40 (your subscription's limit)" }),
    ).toEqual({
      kind: "paused",
      text: "Starts at 15:40 (your subscription's limit)",
      action: CANCEL,
    });
    expect(line({ kind: "held" })).toEqual({
      kind: "paused",
      text: "Starts after your quiet hours",
      action: null,
    });
    // l4-starts-sessions (L4-money-209): the start waiting in line is the person's own; Cancel
    // drops it (before: no button, and the header still offered Start session).
    const queuedCancel = {
      ...CANCEL,
      explain: "Cancel: it does not start after that session; its tasks wait for your Start.",
    };
    expect(line({ kind: "queued", behind: "Quote page" })).toEqual({
      kind: "paused",
      text: 'Starts after the session on "Quote page"',
      action: queuedCancel,
    });
    // l4-cred-screens (L4a-left-4, L4-creds-9 part 3): the person's own session that waited for
    // its credential goes on after the other project's session, said as such.
    expect(line({ kind: "queued", behind: "Map notes", goesOn: true })).toEqual({
      kind: "paused",
      text: 'Goes on after the session on "Map notes"',
      action: queuedCancel,
    });
    // Nothing waits: the ready line, which says the work waits for the person's Start.
    expect(line(null)).toEqual({
      kind: "ready",
      text: "Ready: 2 tasks wait for your Start",
      action: { kind: "start", label: "Continue", to: null },
    });
  });

  it("every sentence is at most 80 characters, a long name shortened", () => {
    const long = "A garden site with a name far longer than anyone would ever want to read again";
    for (const sw of [
      { kind: "queued" as const, behind: long },
      { kind: "continuation" as const, head: `Waiting until Wed 4 Nov, 15:40 (${long})` },
      { kind: "kept_start" as const, head: `Starts at Wed 4 Nov, 15:40 (${long})` },
    ])
      expect(line(sw).text.length).toBeLessThanOrEqual(80);
  });
});

/**
 * l4-starts-sessions, run L4 (L4-money-208; D8, design §5 rule 10, one place per fact): while a
 * session works, the project's line says the run indicator's words with the count (live check 4:
 * 'Working on "Create index.html" (0 of 7 done)' beside the bar's 'the coder works on
 * "Create index.html"'); an older daemon's read without them keeps 'Working on "X"'.
 */
describe("l4-starts-sessions, run L4: the working line in the bar's words (L4-money-208)", () => {
  const ready = { key: "ready", label: "Ready", tone: "neutral" } as never;
  const working = {
    sessionId: "s1",
    agentName: "Alice",
    taskId: "t1",
    taskTitle: "Create index.html",
    since: null,
  };
  const line = (workingWhat: string | null) =>
    projectStatusLine({
      projectId: "p1",
      tasks: [
        { id: "t1", title: "Create index.html", status: "in_progress", depends_on: [] },
        { id: "t2", title: "Style the page", status: "ready", depends_on: [] },
        { id: "t3", title: "Add the quotes", status: "done", depends_on: [] },
      ],
      displays: new Map([
        ["t1", ready],
        ["t2", ready],
        ["t3", ready],
      ]),
      cards: [],
      plan: "none",
      working,
      workingWhat,
      folder: null,
    });

  it.each<[string, string]>([
    [
      'the coder works on "Create index.html"',
      'The coder works on "Create index.html" (1 of 3 done)',
    ],
    [
      'the critic checks "Create index.html"',
      'The critic checks "Create index.html" (1 of 3 done)',
    ],
    ["picks the next task", "Picks the next task (1 of 3 done)"],
    ["plans the session", "Plans the session (1 of 3 done)"],
    ['stops after "Create index.html"', 'Stops after "Create index.html" (1 of 3 done)'],
  ])("%s", (what, text) => {
    expect(line(what)).toEqual({
      kind: "working",
      text,
      action: { kind: "link", label: "Open running session", to: "/sessions/s1" },
    });
  });

  it("a long title is shortened inside its quotes; the count and the closing quote stay", () => {
    const what =
      'the coder works on "Write a page that lists every opening hour of the club and its holidays"';
    const text = line(what).text;
    expect(text.length).toBeLessThanOrEqual(80);
    expect(text).toMatch(/^The coder works on "Write a page that .+…" \(1 of 3 done\)$/);
  });

  it("without the bar's words: the line as before", () => {
    expect(line(null).text).toBe('Working on "Create index.html" (1 of 3 done)');
  });
});

describe("l4-github-carried, run L4", () => {
  it("L4e-left-8: a project closed into another says neither 'Left 5 reviewed pull requests for you to merge.' nor what merges by itself: the join moved them, and its tasks went on there", async () => {
    const clock = new SimulatedClock("2026-11-01T09:00:00Z");
    const store = await openStore({ url: "sqlite::memory:", clock });
    try {
      const human = (
        await store.human.insert({
          name: "Robin",
          email: "robin@example.test",
          timezone: "Europe/Zurich",
          notify_prefs: {},
          default_autonomy: 2,
          monthly_cap_usd_micro: 150_000_000,
          locale: "en",
        })
      ).id;
      const agent = (
        await store.agent.insert({
          name: "Alice",
          owner_human_id: human,
          model_config: {},
          memory_location: "local",
          status: "active",
          kind: "principal",
        })
      ).id;
      const row = (name: string, extra: Record<string, unknown> = {}) =>
        store.project.insert({
          name,
          goal: "The club's pages",
          repos: ["o/kite"],
          stage: "building",
          status: "active",
          budget_usd_micro: 0,
          autonomy_level: 2,
          summary_cache: {},
          data_assets: [],
          settings: {},
          ...extra,
        } as never);
      const site = await row("Site");
      const kite = await row("Kite club");
      const session = await store.session.insert({
        agent_id: agent,
        project_id: kite.id,
        trigger: "manual",
        plan: {},
        budget_cap_usd_micro: 1,
        step_cap: 10,
        spent_usd_micro: 0,
        steps: 0,
        status: "completed",
        summary: "",
        handoff: {},
        runner: "pc",
      });
      const stored =
        'Done: 5 tasks. Left 5 reviewed pull requests for you to merge. 1 reviewed pull request merges by itself once its checks pass. "Write the notes" is ready to continue.';
      await store.project.patch(kite.id, {
        status: "archived",
        settings: { joined_into: { project: site.id, name: "Site", at: "2026-11-01T09:00:00Z" } },
        summary_cache: {
          last_session: {
            id: session.id,
            ended_at: "2026-11-01T08:00:00Z",
            summary: stored,
            stop_reason: "done",
          },
        },
      } as never);
      const s = await projectSummary(store, kite.id, 0.8);
      // Before: "Done: 5 tasks. Left 5 reviewed pull requests for you to merge. 1 reviewed pull
      // request merges by itself once its checks pass."
      expect(s.lastSession?.summary).toBe("Done: 5 tasks.");
      expect(s.lastSession?.since).toEqual(['Its tasks went on in "Site".']);
      // A project not closed into another keeps its result as stored.
      await store.project.patch(kite.id, { status: "active", settings: {} } as never);
      expect((await projectSummary(store, kite.id, 0.8)).lastSession?.summary).toContain(
        "Left 5 reviewed pull requests for you to merge.",
      );
    } finally {
      await store.close();
    }
  });
});

/**
 * w8f-words-fake, wave 8 (W8h-ghwd-header, never cut): the Done line counts only opened pull
 * requests as waiting for the person's Merge and says, in the same line, when the others open
 * (kept here until GitHub answers, or on the person's other computer). The journey case is
 * real-daemon-github-waits.test.ts "w8f-words-fake, wave 8: the Done line counts only opened pull
 * requests".
 */
describe("w8f-words-fake, wave 8: the Done line and pull requests that have not opened (W8h-ghwd-header)", () => {
  const line = (labels: readonly string[]) =>
    projectStatusLine({
      projectId: "p1",
      tasks: labels.map((_, i) => ({ id: `t${i}`, title: `T${i}`, status: "done" })),
      displays: new Map(labels.map((label, i) => [`t${i}`, { key: "done", label }])),
      cards: [],
      plan: "none",
    } as never).text;
  const MERGE = "Accepted · waiting for you to merge";
  const HERE = "Accepted · pull request opens once GitHub answers";
  const THERE = "Accepted · pull request opens on your other computer";

  it("each mix, word for word", () => {
    // w8i-redo-minor-a (W8h-wr7-doneline): a line that would pass 80 characters is one count
    // sentence; before: '..., and 1 opens at your next Start once GitHub answers.' (108).
    // w8j-start-truth (W8i-ma-donecount): the count is only what waits for you; the pull request
    // that has not opened is said apart (before: "2 pull requests wait for you on the Overview.").
    expect(line([MERGE, HERE])).toBe(
      "Done: all 2 tasks. 1 pull request waits for you; 1 pull request opens later.",
    );
    expect(line([HERE, HERE])).toBe(
      "Done: all 2 tasks. 2 pull requests open at your next Start once GitHub answers.",
    );
    expect(line([MERGE, MERGE, HERE, THERE])).toBe(
      "Done: all 4 tasks. 2 pull requests wait for you; 2 pull requests open later.",
    );
    expect(line([THERE])).toBe("Done: all 1 task. 1 pull request opens on your other computer.");
    // A task that needs the person on the Overview, then the one that has not opened: named.
    expect(line(["Accepted · conflicts with main", HERE])).toBe(
      "Done: all 2 tasks. 1 task waits for you; 1 pull request opens later.",
    );
    // Nothing waits: no clause.
    expect(line(["Done", "Done"])).toBe("Done: all 2 tasks.");
  });
});

/**
 * w8h-words-redo, wave 8 (W8h-wf6-prcount, never cut): the header counted the docs pull request
 * with the tasks' ("Done: all 1 task. 2 pull requests wait for you to merge.") while the session's
 * Last result said "Left 1 reviewed pull request for you to merge.": two counts that disagreed.
 * The tasks' pull requests are counted and the docs ones said apart. The journey case (the header
 * and the Last result in one case, before and after a restart) is real-daemon-repository.test.ts
 * "w8-feed-tail, wave 8: the header's docs count holds across a restart".
 */
/**
 * w8h-words-redo, wave 8 (W8h-ghwd-allwait): a project whose tasks all wait for GitHub (they could
 * not begin) said "0 of 2 done" with no word of GitHub. The journey case is
 * real-daemon-github-waits.test.ts "w8g-github-work, wave 8: a task that waits for GitHub says so
 * on its row and in Next".
 */
describe("w8h-words-redo, wave 8: the line when every task waits for GitHub (W8h-ghwd-allwait)", () => {
  const line = (keys: readonly string[]) =>
    projectStatusLine({
      projectId: "p1",
      tasks: keys.map((_, i) => ({ id: `t${i}`, title: `T${i}`, status: "ready" })),
      displays: new Map(keys.map((key, i) => [`t${i}`, { key, label: key }])),
      cards: [],
      plan: "none",
    } as never);
  it("says what they wait for, with Open Tasks; a task that can run still wins", () => {
    expect(line(["github", "github"])).toEqual({
      kind: "waiting",
      // w8i-words-nc (W8h-wr7-ghwaitline): words still true once GitHub answers (before:
      // "Waiting for GitHub: 2 tasks" until the next Start).
      text: "2 tasks run at your next Start once GitHub answers",
      action: { kind: "link", label: "Open Tasks", to: "/projects/p1/tasks" },
    });
    expect(line(["github", "ready"]).text).toBe("Ready: 1 task waits for your Start");
  });
});

describe("w8h-words-redo, wave 8: the Done line says the docs pull request apart (W8h-wf6-prcount)", () => {
  const line = (labels: readonly string[], docsWaiting: number) =>
    projectStatusLine({
      projectId: "p1",
      tasks: labels.map((_, i) => ({ id: `t${i}`, title: `T${i}`, status: "done" })),
      displays: new Map(labels.map((label, i) => [`t${i}`, { key: "done", label }])),
      cards: [],
      plan: "none",
      docsWaiting,
    } as never).text;
  const MERGE = "Accepted · waiting for you to merge";
  const HERE = "Accepted · pull request opens once GitHub answers";

  it("each mix, word for word", () => {
    // fixup-w8h-words-redo: one clause for the tasks' and the docs pull requests, so the plain
    // line stays within 80 characters (design §5 rule 1); before: "Done: all 1 task. 1 pull
    // request waits for you to merge, and the docs pull request too." (87).
    expect(line([MERGE], 1)).toBe(
      "Done: all 1 task. 1 pull request and the docs one wait for you to merge.",
    );
    expect(line([MERGE, MERGE], 2)).toBe(
      "Done: all 2 tasks. 2 pull requests and the 2 docs ones wait for you to merge.",
    );
    expect(line(["Done", "Done", "Done"], 1)).toBe(
      "Done: all 3 tasks. The docs pull request waits for you to merge.",
    );
    expect(line(["Done"], 2)).toBe("Done: all 1 task. 2 docs pull requests wait for you to merge.");
    // w8i-redo-minor-a (W8h-wr7-doneline): the mixes that would pass 80 characters are one
    // count sentence (before: up to 125 characters). w8j-start-truth (W8i-ma-donecount): the
    // pull request that has not opened is not counted as waiting for you (before: "3 pull
    // requests wait for you on the Overview." and "2 pull requests ...").
    // w8j-plain-words (W8j-st-docsform): the short form says the docs pull request apart too,
    // in the full form's words (before: "2 pull requests wait for you; 1 pull request opens
    // later.", the docs one folded into the count, beside "1 pull request and the docs one wait
    // for you to merge." when nothing waited to open). With no room for the clause of the one
    // that has not opened, the Overview's Next names it (W8i-ma-donecount).
    expect(line([MERGE, HERE], 1)).toBe(
      "Done: all 2 tasks. 1 pull request and the docs one wait for you on the Overview.",
    );
    expect(line([HERE], 1)).toBe(
      "Done: all 1 task. The docs pull request waits for you on the Overview.",
    );
    expect(line([HERE, HERE], 2)).toBe(
      "Done: all 2 tasks. 2 docs pull requests wait for you on the Overview.",
    );
    expect(line(["Accepted · conflicts with main"], 1)).toBe(
      "Done: all 1 task. The docs pull request and 1 task wait for you on the Overview.",
    );
    // Before: "2 pull requests and 1 task wait for you on the Overview." (the docs one in the 2).
    expect(line([MERGE, "Accepted · conflicts with main"], 1)).toBe(
      "Done: all 2 tasks. 1 pull request, the docs one and 1 task wait for you.",
    );
    // Without a docs pull request: as before.
    expect(line([MERGE, HERE], 0)).toBe(
      "Done: all 2 tasks. 1 pull request waits for you; 1 pull request opens later.",
    );
  });
});

/**
 * fixup-w8h-words-redo, wave 8 (W8h-wf6-prcount, review blocking): the docs clause made the most
 * common Done line longer than design §5 rule 1 allows ("Status sentence ≤ 80 characters"): every
 * repository project has its docs pull request waiting after setup, and "Done: all 1 task. 1 pull
 * request waits for you to merge, and the docs pull request too." is 87 characters (base: 56).
 * The plain mixes (the tasks' pull requests and the docs ones, with or without tasks taken out)
 * stay within 80 and still count what the Last result counts. The longer mixes (a task that needs
 * the person, a pull request that has not opened) were over 80 before this area; they are named
 * to the session lead.
 */
describe("fixup-w8h-words-redo, wave 8: the Done line with the docs pull request within 80 characters (W8h-wf6-prcount)", () => {
  const MERGE = "Accepted · waiting for you to merge";
  const TAKEN = "Taken out in #4";
  const line = (labels: readonly string[], docsWaiting: number) =>
    projectStatusLine({
      projectId: "p1",
      tasks: labels.map((_, i) => ({ id: `t${i}`, title: `T${i}`, status: "done" })),
      displays: new Map(labels.map((label, i) => [`t${i}`, { key: "done", label }])),
      cards: [],
      plan: "none",
      docsWaiting,
    } as never).text;
  const times = (n: number, label: string) => Array.from({ length: n }, () => label);

  it("1 and 12 tasks with one and two docs pull requests, word for word", () => {
    expect(line([MERGE], 1)).toBe(
      "Done: all 1 task. 1 pull request and the docs one wait for you to merge.",
    );
    expect(line(times(12, MERGE), 1)).toBe(
      "Done: all 12 tasks. 12 pull requests and the docs one wait for you to merge.",
    );
    expect(line([MERGE], 2)).toBe(
      "Done: all 1 task. 1 pull request and the 2 docs ones wait for you to merge.",
    );
    expect(line(times(12, MERGE), 2)).toBe(
      "Done: all 12 tasks. 12 pull requests and the 2 docs ones wait for you to merge.",
    );
    // No docs pull request: as before this area.
    expect(line(times(12, MERGE), 0)).toBe(
      "Done: all 12 tasks. 12 pull requests wait for you to merge.",
    );
  });

  it("every plain mix up to 99 tasks is at most 80 characters, and counts each pull request", () => {
    for (const total of [1, 2, 9, 12, 99])
      for (const docs of [0, 1, 2])
        for (const merging of [0, 1, Math.ceil(total / 2), total]) {
          const text = line([...times(merging, MERGE), ...times(total - merging, "Done")], docs);
          expect(text.length, text).toBeLessThanOrEqual(80);
          if (merging) expect(text, text).toContain(`${merging} pull request`);
          if (docs) expect(text, text).toContain(docs === 1 ? "docs" : `${docs} docs`);
        }
  });

  it("with tasks taken out (your own Take this work out): the count stays while it fits, and goes before the line passes 80", () => {
    // Fits: said as before this area.
    expect(line([TAKEN, MERGE, MERGE], 0)).toBe(
      "Done: all 3 tasks; 1 taken out. 2 pull requests wait for you to merge.",
    );
    expect(line([TAKEN, "Done"], 1)).toBe(
      "Done: all 2 tasks; 1 taken out. The docs pull request waits for you to merge.",
    );
    // With the docs clause it would pass 80 ("Done: all 12 tasks; 3 taken out. 9 pull requests
    // and the docs one wait for you to merge." is 88): what waits for the person stays, the
    // taken-out count (their own click, on each task's row) goes.
    expect(line([...times(3, TAKEN), ...times(9, MERGE)], 1)).toBe(
      "Done: all 12 tasks. 9 pull requests and the docs one wait for you to merge.",
    );
    for (const total of [3, 12, 99])
      for (const docs of [0, 1, 2]) {
        const taken = Math.floor(total / 3);
        const text = line([...times(taken, TAKEN), ...times(total - taken, MERGE)], docs);
        expect(text.length, text).toBeLessThanOrEqual(80);
        expect(text, text).toContain(`${total - taken} pull requests`);
      }
  });
});

/**
 * w8i-words-nc, wave 8 (W8h-wr7-ghwaitline, never cut): once GitHub answered again, the project's
 * line still read "Waiting for GitHub: 1 task" until the next Start. It now says what is true in
 * both states, as the header's kept pull requests do: the task runs at the next Start. The journey
 * (GitHub cut, the Start, GitHub restored, the line before the next Start) is
 * real-daemon-github-waits.test.ts "w8g-github-work, wave 8: a task that waits for GitHub says so
 * on its row and in Next".
 */
describe("w8i-words-nc, wave 8: the line when every task waits for GitHub stays true once GitHub answers (W8h-wr7-ghwaitline)", () => {
  it("one and several, within 80 characters, exact", () => {
    const line = (n: number) =>
      projectStatusLine({
        projectId: "p1",
        tasks: Array.from({ length: n }, (_, i) => ({
          id: `t${i}`,
          title: `T${i}`,
          status: "ready",
        })),
        displays: new Map(
          Array.from({ length: n }, (_, i) => [`t${i}`, { key: "github", label: "github" }]),
        ),
        cards: [],
        plan: "none",
      } as never);
    expect(line(1).text).toBe("1 task runs at your next Start once GitHub answers");
    expect(line(3).text).toBe("3 tasks run at your next Start once GitHub answers");
    expect(line(12).text.length).toBeLessThanOrEqual(80);
    expect(line(1).text).not.toContain("Waiting for GitHub");
  });
});

/**
 * w8i-redo-minor-a, wave 8 (W8h-wr7-doneline; design section 5 rules 1 and 3): the header's Done
 * line reached about 140 characters ('Done: all 2 tasks. 1 pull request and the docs one wait for
 * you to merge, and 1 opens at your next Start once GitHub answers.'), said a count without its
 * noun ('..., and 2 need you on the Overview.', '..., and 1 opens ...'), and left a take-out pull
 * request that waits for the person's Merge ('Taken out in #9 (waiting for you to merge)') out of
 * the pull requests that wait for Merge. Now every count has its noun, and a line that would pass
 * 80 characters says one count sentence ('... 3 pull requests and 1 task wait for you on the
 * Overview.'); the Overview names each.
 */
describe("w8i-redo-minor-a, wave 8: the Done line within 80 characters, a noun on every count (W8h-wr7-doneline)", () => {
  const MERGE = "Accepted · waiting for you to merge";
  const HERE = "Accepted · pull request opens once GitHub answers";
  const THERE = "Accepted · pull request opens on your other computer";
  const NEED = "Accepted · conflicts with main";
  const TAKING = "Taken out in #9 (waiting for you to merge)";
  const TAKEN = "Taken out in #4";
  const line = (labels: readonly string[], docsWaiting = 0) =>
    projectStatusLine({
      projectId: "p1",
      tasks: labels.map((_, i) => ({ id: `t${i}`, title: `T${i}`, status: "done" })),
      displays: new Map(labels.map((label, i) => [`t${i}`, { key: "done", label }])),
      cards: [],
      plan: "none",
      docsWaiting,
    } as never).text;

  it("the long mixes, word for word", () => {
    // Before: 'Done: all 2 tasks. 1 pull request and the docs one wait for you to merge, and 1
    // opens at your next Start once GitHub answers.' (125). w8j-start-truth (W8i-ma-donecount):
    // only what waits for you is counted as waiting (before: "3 pull requests wait ...").
    // w8j-plain-words (W8j-st-docsform): the docs one said apart, as the full form says it
    // (before: "2 pull requests wait for you; 1 pull request opens later.").
    expect(line([MERGE, HERE], 1)).toBe(
      "Done: all 2 tasks. 1 pull request and the docs one wait for you on the Overview.",
    );
    // Before: '..., and 2 need you on the Overview.' (88, a count without its noun).
    expect(line([MERGE, NEED, NEED])).toBe(
      "Done: all 3 tasks. 1 pull request and 2 tasks wait for you on the Overview.",
    );
    expect(line([MERGE, NEED])).toBe(
      "Done: all 2 tasks. 1 pull request and 1 task wait for you on the Overview.",
    );
    expect(line([MERGE, MERGE, HERE, THERE])).toBe(
      "Done: all 4 tasks. 2 pull requests wait for you; 2 pull requests open later.",
    );
    expect(line([NEED, HERE])).toBe(
      "Done: all 2 tasks. 1 task waits for you; 1 pull request opens later.",
    );
    // What fits is said in full, every count with its noun.
    expect(line([HERE, HERE])).toBe(
      "Done: all 2 tasks. 2 pull requests open at your next Start once GitHub answers.",
    );
    expect(line([NEED, NEED])).toBe("Done: all 2 tasks. 2 tasks need you on the Overview.");
  });

  it("a take-out pull request that waits for your Merge is counted with the others; one that is merged is taken out", () => {
    // Before: 'Done: all 2 tasks; 1 taken out.' (nothing waited, by the line).
    expect(line([TAKING, "Done"])).toBe(
      "Done: all 2 tasks. 1 pull request waits for you to merge.",
    );
    expect(line([TAKING, MERGE])).toBe("Done: all 2 tasks. 2 pull requests wait for you to merge.");
    expect(line([TAKEN, TAKING, MERGE])).toBe(
      "Done: all 3 tasks; 1 taken out. 2 pull requests wait for you to merge.",
    );
  });

  it("every mix up to 99 tasks is at most 80 characters, and no count is said without its noun", () => {
    const kinds = [MERGE, HERE, THERE, NEED, TAKING, TAKEN, "Done"];
    for (const total of [1, 2, 9, 12, 99])
      for (const docs of [0, 1, 2])
        for (let mask = 1; mask < 1 << kinds.length; mask++) {
          const picked = kinds.filter((_, i) => mask & (1 << i));
          if (picked.length > total) continue;
          const labels = Array.from(
            { length: total },
            (_, i) => picked[i % picked.length] as string,
          );
          const text = line(labels, docs);
          expect(text.length, text).toBeLessThanOrEqual(80);
          // A number is the head's count, a pull request's number, or a count with its noun.
          const bare = text
            .replace(/^Done: all \d+ tasks?/, "")
            .replace(/#\d+/g, "")
            .replace(/\b\d+ (?:docs )?(?:pull requests?|tasks?|taken out)\b/g, "")
            .replace(/\bthe \d+ docs ones\b/g, "");
          expect(bare, text).not.toMatch(/\d/);
        }
  });
});

/**
 * w8j-start-truth, wave 8 (W8i-ma-donecount, never cut: a count that is not true). The Done line's
 * one count sentence counted the pull requests that had not opened yet ("opens at your next Start
 * once GitHub answers", "opens on your other computer") with the ones that wait for the person's
 * Merge: the header said "4 pull requests wait for you on the Overview." while the Overview's
 * "Waiting for you to merge" listed 3, the fourth in Next. The journey case is
 * real-daemon-github-waits.test.ts "w8j-start-truth, wave 8: the header's count is what the
 * Overview lists to merge".
 */
describe("w8j-start-truth, wave 8: the Done line counts only what waits for you (W8i-ma-donecount)", () => {
  const MERGE = "Accepted · waiting for you to merge";
  const HERE = "Accepted · pull request opens once GitHub answers";
  const THERE = "Accepted · pull request opens on your other computer";
  const NEED = "Accepted · conflicts with main";
  const TAKING = "Taken out in #9 (waiting for you to merge)";
  const TAKEN = "Taken out in #4";
  const line = (labels: readonly string[], docsWaiting = 0) =>
    projectStatusLine({
      projectId: "p1",
      tasks: labels.map((_, i) => ({ id: `t${i}`, title: `T${i}`, status: "done" })),
      displays: new Map(labels.map((label, i) => [`t${i}`, { key: "done", label }])),
      cards: [],
      plan: "none",
      docsWaiting,
    } as never);

  it("the bench's mix, word for word: 3 wait for your Merge, 1 opens later", () => {
    // Before: "Done: all 4 tasks. 4 pull requests wait for you on the Overview."
    expect(line([MERGE, MERGE, MERGE, HERE])).toMatchObject({
      text: "Done: all 4 tasks. 3 pull requests wait for you; 1 pull request opens later.",
      action: { kind: "link", label: "Open Overview", to: "/projects/p1" },
    });
    // Only pull requests that have not opened, too many for the full clauses: said as such
    // (before: "Done: all 3 tasks. 3 pull requests wait for you on the Overview.").
    expect(line([HERE, HERE, THERE]).text).toBe(
      "Done: all 3 tasks. 3 pull requests open later; the Overview says when.",
    );
    // No room for the clause: the count stays true, and Next names the one that opens later.
    const many = Array.from({ length: 99 }, (_, i) => [MERGE, NEED, HERE][i % 3] as string);
    expect(line(many).text).toBe(
      "Done: all 99 tasks. 33 pull requests and 33 tasks wait for you on the Overview.",
    );
  });

  it("in every mix up to 99 tasks, the pull requests said to wait for you are the ones the Overview lists to merge", () => {
    const kinds = [MERGE, HERE, THERE, NEED, TAKING, TAKEN, "Done"];
    for (const total of [1, 2, 4, 9, 12, 99])
      for (const docs of [0, 1, 2])
        for (let mask = 1; mask < 1 << kinds.length; mask++) {
          const picked = kinds.filter((_, i) => mask & (1 << i));
          if (picked.length > total) continue;
          const labels = Array.from(
            { length: total },
            (_, i) => picked[i % picked.length] as string,
          );
          const { text } = line(labels, docs);
          expect(text.length, text).toBeLessThanOrEqual(80);
          const toMerge = labels.filter((l) => l === MERGE || l === TAKING).length + docs;
          const unopened = labels.filter((l) => l === HERE || l === THERE).length;
          // The count sentence ("N pull requests [and M tasks] wait for you ..."): N is what the
          // Overview lists under "Waiting for you to merge". w8j-plain-words (W8j-st-docsform):
          // the docs ones are said apart ("1 pull request and the docs one", "The docs pull
          // request", "2 docs pull requests"), and with them N is still what it lists.
          const said =
            /\. (?:(\d+) pull requests?(?:,? and the (?:(\d+) )?docs ones?)?|(?:The|(\d+)) docs pull requests?)(?:,? and \d+ tasks?)? waits? for you\b/.exec(
              text,
            );
          if (said) {
            const taskPrs = Number(said[1] ?? 0);
            const docsSaid = said[0].includes("docs") ? Number(said[2] ?? said[3] ?? 1) : 0;
            expect(taskPrs + docsSaid, text).toBe(toMerge);
            expect(docsSaid, text).toBe(docs);
          }
          // Every line with something to merge says how much (or, with no room, the Overview
          // names it): never a count that folds the docs ones into the tasks'.
          if (docs && !text.includes("docs")) expect(text).not.toMatch(/pull requests? wait/);
          // With nothing to merge, no pull request is said to wait for you.
          if (!toMerge)
            expect(text).not.toMatch(/pull requests? (?:and \d+ tasks? )?waits? for you/);
          // What has not opened is said to open, with its own count.
          const later = /(\d+) pull requests? opens? later/.exec(text);
          if (later) expect(Number(later[1]), text).toBe(unopened);
        }
  });
});
