import { ANSWER_CARD_KEYS } from "@forerunner/runtime/wiring/request-answers";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { actionsFor } from "../src/lib/task-actions.ts";
import {
  intakeCardOf,
  PERSON_QUESTIONS_KEY_PREFIX,
  sortMessages,
  sortRequests,
} from "../src/pages/InboxPage.tsx";
import { accessHoldCard } from "./fake-daemon.ts";
import { MESSAGES, money, REQUESTS } from "./fixtures.ts";
import { createHarness, postedCalls, renderApp } from "./helpers.tsx";

describe("Inbox", () => {
  it("sorts blocking requests first, then newest; unread messages first", () => {
    expect(sortRequests(REQUESTS).map((r) => r.id)).toEqual(["req_1", "req_2"]);
    expect(sortMessages(MESSAGES).map((m) => m.id)).toEqual(["msg_1", "msg_2"]);
  });

  it("Needs you lists the cards blocking first, each with its options; no risk or kind badges, no change-card JSON (design §3.8)", async () => {
    renderApp("/inbox");
    const requests = await screen.findAllByTestId("request");
    expect(requests).toHaveLength(2);
    expect(requests[0]).toHaveAttribute("data-blocking", "true");
    expect(requests[0]).toHaveAttribute("data-request-id", "req_1");
    expect(requests[1]).toHaveAttribute("data-blocking", "false");
    const first = within(requests[0] as HTMLElement);
    // The card's title is its first sentence, the rest its body.
    expect(first.getByTestId("request-title")).toHaveTextContent(
      "Deploy the search preview to staging",
    );
    expect(first.getByTestId("request-body")).toHaveTextContent(
      "This costs about $0.40 of runner time.",
    );
    expect(first.getAllByTestId("option").map((b) => b.textContent)).toEqual([
      "Approve",
      "Reject",
      "Ask me later",
    ]);
    // Risk and kind are not badges any more; the card JSON is never shown.
    expect(first.queryByText("medium risk")).toBeNull();
    expect(first.queryByText("approval")).toBeNull();
    expect(screen.queryByText("Change card")).toBeNull();
    expect(screen.queryByText(/"reversible"/)).toBeNull();
    // Every open card needs you, and the heading counts them all.
    expect(screen.getByTestId("needs-you-heading")).toHaveTextContent("Needs you (2)");
  });

  it("finished work that waits for a Merge is said under Needs you, with the way to it; 'Nothing needs you' only when neither is there", async () => {
    const harness = createHarness();
    harness.daemon.state.requests = [];
    const first = renderApp("/inbox", harness);
    const line = await screen.findByTestId("merges-waiting");
    expect(line).toHaveTextContent("Atlas: 1 pull request waits for you to merge.");
    expect(within(line).getByRole("link")).toHaveAttribute("href", "/projects/proj_atlas");
    expect(screen.queryByTestId("no-requests")).toBeNull();
    first.unmount();
    harness.daemon.state.pullRequests = {};
    renderApp("/inbox", harness);
    expect(await screen.findByTestId("no-requests")).toHaveTextContent("Nothing needs you.");
    expect(screen.queryByTestId("merges-waiting")).toBeNull();
  });

  it("a refused API key is one card with no answer to give: its title names the key, its link opens the setup assistant (U-078)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    harness.daemon.state.requests.unshift({
      id: "req_refused",
      projectId: null,
      projectName: null,
      taskId: null,
      taskTitle: null,
      sessionId: null,
      kind: "info",
      why: "Anthropic refused your API key. Save a new one in Settings.",
      steps: [],
      options: [],
      blocking: true,
      risk: "low",
      changeCard: {
        key: "credential:refused",
        source_id: "bs_api_key_1",
        credential_kind: "api_key",
        title: "Anthropic refused your API key",
      },
      status: "open",
      answer: null,
      createdAt: "2026-11-03T14:00:00.000Z",
      version: 1,
    });
    renderApp("/inbox", harness);
    const requests = await screen.findAllByTestId("request");
    const card = requests.find(
      (r) => r.getAttribute("data-request-id") === "req_refused",
    ) as HTMLElement;
    expect(within(card).getByTestId("request-title")).toHaveTextContent(
      "Anthropic refused your API key",
    );
    expect(within(card).getByTestId("request-body")).toHaveTextContent(
      "Anthropic did not accept it. Save a new one in Settings; until then the work waits.",
    );
    // Nothing to answer: no options and no text box, one link to where a new key is pasted.
    expect(within(card).queryAllByTestId("option")).toHaveLength(0);
    expect(within(card).queryByTestId("free-text")).toBeNull();
    const link = within(card).getByTestId("option-link");
    expect(link).toHaveTextContent("Save a new key");
    expect(link).toHaveAttribute("href", "/setup");
    expect(card).toHaveTextContent("The setup assistant checks it with Anthropic and saves it.");
    await user.click(link);
    expect(await screen.findByTestId("setup-page")).toBeInTheDocument();
  });

  it("the ask card's Done line reads one 'Done:' after Use API key and after Wait (d1109-cred-engine, run C)", async () => {
    for (const [index, done] of [
      [0, "Done: Your API key does the work until 15:00; your session goes on now."],
      [1, "Done: Nothing moves until 15:00; then your session goes on."],
    ] as const) {
      const user = userEvent.setup();
      const harness = createHarness();
      harness.daemon.state.requests.unshift({
        id: "req_ask",
        projectId: null,
        projectName: null,
        taskId: null,
        taskTitle: null,
        sessionId: null,
        kind: "approval",
        why: "Use your API key until your Claude subscription can work again?",
        steps: [],
        options: ["Use API key", "Wait"],
        blocking: true,
        risk: "medium",
        changeCard: {
          key: "credential:ask",
          source_id: "bs_subscription_1",
          stop_key: "limit:bs_subscription_1:2026-10-31T14:00:00.000Z",
          credential_kind: "subscription",
          reason: "limit",
          until: "2026-10-31T14:00:00.000Z",
          estimate_usd_micro: 400_000,
          filed_at: "2026-10-31T09:00:00.000Z",
          applied_at: null,
        },
        status: "open",
        answer: null,
        createdAt: "2026-10-31T09:00:00.000Z",
        version: 1,
      });
      const { unmount } = renderApp("/inbox", harness);
      const requests = await screen.findAllByTestId("request");
      const card = requests.find(
        (r) => r.getAttribute("data-request-id") === "req_ask",
      ) as HTMLElement;
      expect(within(card).getByTestId("request-title")).toHaveTextContent(
        "Use your API key until 15:00?",
      );
      const options = within(card).getAllByTestId("option");
      expect(options.map((b) => b.textContent)).toEqual(["Use API key", "Wait"]);
      await user.click(options[index] as HTMLElement);
      const line = await screen.findByTestId("done-line");
      expect(line.textContent).toBe(done);
      expect(line.textContent).not.toMatch(/Done: Done:/);
      unmount();
    }
  });

  it("a text box only where free text is accepted: a question takes words, an approval only its options (design §3.8)", async () => {
    renderApp("/inbox");
    const requests = await screen.findAllByTestId("request");
    const byId = (id: string) =>
      requests.find((r) => r.getAttribute("data-request-id") === id) as HTMLElement;
    expect(within(byId("req_1")).queryByTestId("free-text")).toBeNull();
    expect(within(byId("req_2")).getByTestId("free-text")).toBeInTheDocument();
  });

  it("every card names its task and its project (U-073)", async () => {
    renderApp("/inbox");
    const requests = await screen.findAllByTestId("request");
    const byId = (id: string) =>
      requests.find((r) => r.getAttribute("data-request-id") === id) as HTMLElement;
    expect(within(byId("req_1")).getByTestId("request-task")).toHaveTextContent(
      "Task: Add the search box to the header",
    );
    expect(within(byId("req_2")).getByTestId("request-task")).toHaveTextContent(
      "Task: Decide the versioning scheme",
    );
    for (const r of requests) {
      expect(within(r).getByRole("link", { name: "Atlas" })).toHaveAttribute(
        "href",
        "/projects/proj_atlas",
      );
    }
    // The task opens its drawer on the project's Tasks tab.
    expect(
      within(within(byId("req_1")).getByTestId("request-task")).getByRole("link"),
    ).toHaveAttribute("href", "/projects/proj_atlas/tasks?task=task_2");
  });

  it("a rebuild's card offers Merge and Redo, each with what it does, never 'I merged it' while the pull request is open; Merge sends that option (R-rebuildcard)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    const sentence =
      "#8 was rebuilt without #4, which was closed. It was reviewed with #4's changes, so it waits for you: look at it, then merge it or redo the task.";
    harness.daemon.state.requests.unshift({
      id: "req_rebuilt",
      projectId: "proj_atlas",
      projectName: "Atlas",
      taskId: "task_1",
      taskTitle: "Index the documentation pages",
      sessionId: null,
      kind: "decision",
      why: `The critic accepted "Index the documentation pages", but pull request #8 was not merged. ${sentence}`,
      steps: [],
      options: ["Merge", "Redo"],
      blocking: false,
      risk: "medium",
      changeCard: {
        key: "merge:left_open",
        task_id: "task_1",
        pr_url: "https://example.test/org/atlas/pull/8",
        status: "head_moved",
        sentence,
        rebuild: "rebuilt_without",
        without: [4],
        applied_at: null,
      },
      status: "open",
      answer: null,
      createdAt: "2026-11-08T14:00:00.000Z",
      version: 1,
    });
    renderApp("/inbox", harness);
    const requests = await screen.findAllByTestId("request");
    const card = requests.find(
      (r) => r.getAttribute("data-request-id") === "req_rebuilt",
    ) as HTMLElement;
    expect(within(card).getByTestId("request-title")).toHaveTextContent(
      '"Index the documentation pages" was rebuilt without pull request #4',
    );
    const options = within(card).getAllByTestId("option");
    expect(options.map((o) => o.textContent)).toEqual(["Merge", "Redo"]);
    expect(card).not.toHaveTextContent("I merged it");
    expect(card).toHaveTextContent("Merges #8 as it is now, as Merge on the Overview does.");
    expect(card).toHaveTextContent("The task is done again from main; it runs at your next Start.");
    await user.click(within(card).getByRole("button", { name: "Merge" }));
    await waitFor(() =>
      expect(postedCalls(harness, "/requests/req_rebuilt/answer")[0]?.body).toEqual({
        version: 1,
        answer: "Merge",
      }),
    );
  });

  it("a pull request that stopped merging cleanly into main is one card titled by its task, with Redo and Leave it open; Redo sends that option (R-conflict)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    const sentence =
      "#8 conflicts with main in index.html: resolve the conflict on GitHub, or redo the task.";
    harness.daemon.state.requests.unshift({
      id: "req_conflict",
      projectId: "proj_atlas",
      projectName: "Atlas",
      taskId: "task_1",
      taskTitle: "Index the documentation pages",
      sessionId: null,
      kind: "decision",
      why: `The critic accepted "Index the documentation pages", but pull request #8 was not merged. ${sentence}`,
      steps: [],
      options: ["Redo", "Leave it open"],
      blocking: false,
      risk: "medium",
      changeCard: {
        key: "merge:left_open",
        task_id: "task_1",
        pr_url: "https://example.test/org/atlas/pull/8",
        status: "conflict",
        sentence,
        notice: "conflict",
        base: "main",
        applied_at: null,
      },
      status: "open",
      answer: null,
      createdAt: "2026-11-08T14:00:00.000Z",
      version: 1,
    });
    renderApp("/inbox", harness);
    const requests = await screen.findAllByTestId("request");
    const card = requests.find(
      (r) => r.getAttribute("data-request-id") === "req_conflict",
    ) as HTMLElement;
    expect(within(card).getByTestId("request-title")).toHaveTextContent(
      '"Index the documentation pages" conflicts with main',
    );
    expect(card).toHaveTextContent(sentence);
    const options = within(card).getAllByTestId("option");
    expect(options.map((o) => o.textContent)).toEqual(["Redo", "Leave it open"]);
    expect(card).not.toHaveTextContent("I merged it");
    expect(card).toHaveTextContent("The task is done again from main; it runs at your next Start.");
    expect(card).toHaveTextContent("Closes this card; the pull request stays open on GitHub.");
    await user.click(within(card).getByRole("button", { name: "Redo" }));
    await waitFor(() =>
      expect(postedCalls(harness, "/requests/req_conflict/answer")[0]?.body).toEqual({
        version: 1,
        answer: "Redo",
      }),
    );
  });

  it("posts the chosen option with the request version; the card is replaced by its Done line and listed under Answered", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/inbox", harness);
    const requests = await screen.findAllByTestId("request");
    await user.click(within(requests[0] as HTMLElement).getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(postedCalls(harness, "/requests/req_1/answer")).toHaveLength(1));
    expect(postedCalls(harness, "/requests/req_1/answer")[0]?.body).toEqual({
      version: 1,
      answer: "Approve",
    });
    await waitFor(() => expect(screen.getAllByTestId("request")).toHaveLength(1));
    expect(screen.getByTestId("done-line")).toHaveTextContent('Done: You answered "Approve".');
    expect(screen.getByTestId("needs-you-heading")).toHaveTextContent("Needs you (1)");
    expect(screen.getByTestId("inbox-badge")).toHaveTextContent("1");
    // What was answered stays readable under Answered.
    const answered = within(screen.getByTestId("answered"));
    expect(answered.getByText("Answered (1)")).toBeInTheDocument();
    expect(answered.getByTestId("answered-request")).toHaveTextContent(
      "Deploy the search preview to staging",
    );
    expect(answered.getByTestId("answered-request")).toHaveTextContent('You answered "Approve".');
  });

  it("sends a free-text answer", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/inbox", harness);
    const requests = await screen.findAllByTestId("request");
    const second = within(requests[1] as HTMLElement);
    await user.type(second.getByTestId("free-text"), "Use dates, please");
    await user.click(second.getByTestId("send-free-text"));
    await waitFor(() => expect(postedCalls(harness, "/requests/req_2/answer")).toHaveLength(1));
    expect(postedCalls(harness, "/requests/req_2/answer")[0]?.body).toEqual({
      version: 1,
      answer: "Use dates, please",
    });
  });

  it("an answer the card cannot act on shows its options under the card, which stays open (U-034)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/inbox", harness);
    const requests = await screen.findAllByTestId("request");
    const card = requests[0] as HTMLElement;
    expect(card).toHaveAttribute("data-request-id", "req_1");
    // An approval takes only its options: there is no box to type something else into.
    expect(within(card).queryByTestId("free-text")).toBeNull();
    // The card changed behind the page (another device): the clicked option is none of its
    // options now, and the daemon refuses it with the ones it has.
    const stored = harness.daemon.state.requests.find((r) => r.id === "req_1");
    if (stored) stored.options = ["Approve now", "Reject", "Later"];
    await user.click(within(card).getByRole("button", { name: "Approve" }));
    // The person reads what happened and what to do, under the card they answered.
    expect(await within(card).findByRole("alert")).toHaveTextContent(
      "Choose one of: Approve now, Reject, Later",
    );
    expect(postedCalls(harness, "/requests/req_1/answer")[0]?.body).toEqual({
      version: 1,
      answer: "Approve",
    });
    expect(harness.daemon.state.requests.find((r) => r.id === "req_1")?.status).toBe("open");
    expect(screen.getAllByTestId("request")).toHaveLength(2);
    expect(screen.getByTestId("needs-you-heading")).toHaveTextContent("Needs you (2)");
  });

  it("reloads when the install stream reports a new count", async () => {
    const harness = createHarness();
    renderApp("/inbox", harness);
    expect(await screen.findAllByTestId("request")).toHaveLength(2);
    // Answered elsewhere (phone, chat): the daemon state changes behind the page's back ...
    const answered = await harness.daemon.app.fetch(
      new Request("http://127.0.0.1:9/requests/req_1/answer", {
        method: "POST",
        headers: { Authorization: "Bearer test-token", "Content-Type": "application/json" },
        body: JSON.stringify({ version: 1, answer: "Approve" }),
      }),
    );
    expect(answered.status).toBe(200);
    expect(screen.getAllByTestId("request")).toHaveLength(2);
    // ... and the only signal the UI gets is `inbox.changed` on /events, which the provider
    // turns into this dispatch.
    harness.store.dispatch({ type: "blockingCount", count: 1 });
    await waitFor(() => expect(screen.getAllByTestId("request")).toHaveLength(1));
    expect(screen.getByTestId("needs-you-heading")).toHaveTextContent("Needs you (1)");
    expect(screen.getAllByTestId("request")[0]).toHaveAttribute("data-request-id", "req_2");
  });

  it("the plan card shows the plan once: the tasks in order, who does each, the cost, Needs Docker; options that say what they do (design §3.3)", async () => {
    // Docker is not running on this computer: a full-review task says it needs it.
    const harness = createHarness({ sandbox: { state: "not_running" } });
    harness.daemon.state.requests.unshift({
      id: "req_intake",
      projectId: "proj_atlas",
      projectName: "Atlas",
      taskId: null,
      sessionId: "sess_9",
      kind: "approval",
      why: 'Intake for "Atlas": 1 milestone(s), 2 task(s), 2 doc(s) and a first-session plan.',
      steps: ["Milestone: Foundations (2 task(s), by 2026-11-01)"],
      options: ["approve", "reject"],
      blocking: true,
      risk: "medium",
      changeCard: {
        key: "intake:proj_atlas",
        project_id: "proj_atlas",
        docs_target: "repository",
        cost_usd_micro: 12_000,
        applied_at: null,
        proposal: {
          plan: {
            reason: "planned from the brief",
            milestones: [
              {
                name: "Foundations",
                successCriteria: ["CI green"],
                targetDate: "2026-11-01",
                tasks: [
                  {
                    key: "scaffold",
                    title: "Scaffold the repository",
                    outcome: "skeleton",
                    acceptanceCriteria: [],
                    priority: 8,
                    dependsOn: [],
                    specialist: "coder",
                  },
                  {
                    key: "ci",
                    title: "Set up CI",
                    outcome: "tests run",
                    acceptanceCriteria: [],
                    priority: 6,
                    dependsOn: ["scaffold"],
                    riskTier: 2,
                  },
                ],
              },
            ],
            tasks: [],
          },
          docs: { "README.md": "# Atlas\n", "docs/overview.md": "# Overview\n" },
          firstSession: {
            summary: "Scaffold first.",
            items: [
              { key: "scaffold", estimateUsdMicro: 320_000 },
              { key: "ci", estimateUsdMicro: 200_000 },
            ],
          },
        },
      },
      status: "open",
      answer: null,
      createdAt: "2026-10-19T22:00:00.000Z",
      version: 1,
    });
    renderApp("/inbox", harness);
    const card = await screen.findByTestId("intake-card");
    const request = card.closest('[data-testid="request"]') as HTMLElement;
    expect(request).toHaveAttribute("data-request-id", "req_intake");
    // Design §3.3: the card names the project and says nothing is written before approval.
    expect(within(request).getByTestId("request-title")).toHaveTextContent(
      'Plan for "Atlas": 2 tasks',
    );
    expect(within(request).getByTestId("request-body")).toHaveTextContent(
      "Nothing is written until you approve it.",
    );
    // The plan once: the tasks in order, who does each, what each costs (U-074), what it
    // comes after, and "Needs Docker" beside a full-review task while Docker is not ready.
    // skills-agents (SK-32): each task's line ends with the skills its run gets (Atlas has
    // release-notes on for every agent; a task with no specialist named runs as the coder).
    const tasks = within(card).getAllByTestId("intake-task");
    expect(tasks.map((t) => t.textContent)).toEqual([
      "Scaffold the repository · coder · about $0.32Skills: release-notes",
      'Set up CI · the agent chooses who · about $0.20 · after "Scaffold the repository" · Needs DockerSkills: release-notes',
    ]);
    expect(within(card).getByTestId("intake-total")).toHaveTextContent(
      "About $0.52 for the 2 tasks; the docs go to the project's repository as a pull request.",
    );
    // Not three times (the steps, the milestones, the first session), no doc list, no JSON.
    expect(request).not.toHaveTextContent("Milestone:");
    expect(request).not.toHaveTextContent("First session");
    expect(request).not.toHaveTextContent("docs/overview.md");
    expect(request).not.toHaveTextContent("USD");
    expect(within(request).queryByText("Change card")).toBeNull();
    // Each option says what it does (design §3.3).
    const options = within(request).getAllByTestId("option");
    expect(options.map((b) => b.textContent)).toEqual([
      "Approve and start",
      "Change the plan",
      "Reject",
    ]);
    expect(
      within(request)
        .getAllByTestId("option-explain")
        .map((e) => e.textContent),
    ).toEqual([
      "Writes these 2 tasks and starts working on them now.",
      "Tell the agent what to change; it drafts a new plan for you to approve.",
      // U-107 (E): a rejected plan on a repository still opens the standard docs it lacks.
      "Nothing from this plan is written. Forerunner opens a pull request with any standard docs the repository lacks. You can draft a new plan later from the project page.",
    ]);
    // Other requests render no intake card.
    expect(screen.getAllByTestId("intake-card")).toHaveLength(1);
  });

  it("the plan card names a task this install cannot run as planned, in the daemon's words (phase C, ADR 0107)", async () => {
    const withPlan = (harness: ReturnType<typeof createHarness>) => {
      harness.daemon.state.requests.unshift({
        id: "req_intake_web",
        projectId: "proj_atlas",
        projectName: "Atlas",
        taskId: null,
        taskTitle: null,
        sessionId: null,
        kind: "approval",
        why: 'Intake for "Atlas": 1 milestone(s), 2 task(s), 1 doc(s) and a first-session plan.',
        steps: [],
        options: ["approve", "reject"],
        blocking: true,
        risk: "medium",
        changeCard: {
          key: "intake:proj_atlas",
          project_id: "proj_atlas",
          docs_target: "workspace",
          cost_usd_micro: 0,
          applied_at: null,
          proposal: {
            plan: {
              reason: "planned from the brief",
              milestones: [
                {
                  name: "Pick a generator",
                  successCriteria: ["a choice"],
                  targetDate: null,
                  tasks: [
                    {
                      key: "research",
                      title: "Compare two static site generators",
                      outcome: "docs/research.md",
                      acceptanceCriteria: [],
                      priority: "high",
                      dependsOn: [],
                      specialist: "researcher",
                    },
                    {
                      key: "build",
                      title: "Build the docs site",
                      outcome: "index.html",
                      acceptanceCriteria: [],
                      priority: "medium",
                      dependsOn: ["research"],
                      specialist: "coder",
                    },
                  ],
                },
              ],
              tasks: [],
            },
            docs: { "README.md": "# Atlas\n" },
            firstSession: {
              summary: "Research first.",
              items: [
                { key: "research", estimateUsdMicro: 400_000 },
                { key: "build", estimateUsdMicro: 400_000 },
              ],
            },
          },
        },
        status: "open",
        answer: null,
        createdAt: "2026-10-19T22:00:00.000Z",
        version: 1,
      });
      return harness;
    };
    // Where each task runs and why, in the daemon's words (U-078, the credential chooser): its
    // sentence takes the place of the limitation chip, which said the same in fewer words.
    const runsOnLines = (card: HTMLElement) =>
      within(card)
        .getAllByTestId("intake-task")
        .map((t) => within(t).queryByTestId("intake-task-runs-on")?.textContent ?? null);
    // An install without web access (no subscription, the page reader turned off).
    const view = renderApp("/inbox", withPlan(createHarness({ noWebAccess: true })));
    let card = await screen.findByTestId("intake-card");
    await waitFor(() =>
      expect(runsOnLines(card)).toEqual([
        "Runs on your API key, where it cannot read web pages: the researcher works from the project's files and the sources the brief gives.",
        null,
      ]),
    );
    expect(within(card).getAllByTestId("intake-task")[1]?.textContent).toBe(
      'Build the docs site · coder · about $0.40 · after "Compare two static site generators"Skills: release-notes',
    );
    expect(within(card).queryByTestId("intake-task-cannot-run")).toBeNull();
    // A Claude subscription and no API key: since 'sites' the researcher reads pages there too
    // (Forerunner's reader through the Agent SDK's tool server), so nothing needs saying. Before
    // (C-64): "it can search the web here but not open pages yet".
    view.unmount();
    const subscription = renderApp("/inbox", withPlan(createHarness({ subscriptionOnly: true })));
    card = await screen.findByTestId("intake-card");
    await waitFor(() => expect(within(card).getAllByTestId("intake-task")).toHaveLength(2));
    expect(runsOnLines(card)).toEqual([null, null]);
    expect(within(card).queryByTestId("intake-task-cannot-run")).toBeNull();
    // Both credentials, the subscription first (no order chosen): both read pages and search
    // now, so the person's order decides and the card needs no line. Before ('web-search'):
    // "Runs on your API key: only it can read web pages here."
    subscription.unmount();
    renderApp("/inbox", withPlan(createHarness()));
    card = await screen.findByTestId("intake-card");
    await waitFor(() => expect(within(card).getAllByTestId("intake-task")).toHaveLength(2));
    expect(runsOnLines(card)).toEqual([null, null]);
    expect(within(card).getAllByTestId("intake-task")[0]?.textContent).toContain(
      "Compare two static site generators · researcher · about $0.40",
    );
    expect(within(card).queryByTestId("intake-task-cannot-run")).toBeNull();
  });

  it("the plan card says where a coder's task runs on a project with dependencies, and that a specialist it does not have makes the task wait (U-078, C-68)", async () => {
    const harness = createHarness({ projectDependencies: ["proj_atlas"] });
    harness.daemon.state.requests.unshift({
      id: "req_intake_code",
      projectId: "proj_atlas",
      projectName: "Atlas",
      taskId: null,
      taskTitle: null,
      sessionId: null,
      kind: "approval",
      why: 'Intake for "Atlas": 2 task(s).',
      steps: [],
      options: ["approve", "reject"],
      blocking: true,
      risk: "medium",
      changeCard: {
        key: "intake:proj_atlas",
        project_id: "proj_atlas",
        docs_target: "workspace",
        cost_usd_micro: 0,
        applied_at: null,
        proposal: {
          plan: {
            reason: "planned from the brief",
            milestones: [],
            tasks: [
              {
                key: "footer",
                title: "Add a footer",
                outcome: "index.html has a footer",
                acceptanceCriteria: [],
                priority: "medium",
                dependsOn: [],
                specialist: "coder",
              },
              {
                key: "art",
                title: "Draw the logo",
                outcome: "logo.svg",
                acceptanceCriteria: [],
                priority: "low",
                dependsOn: [],
                specialist: "illustrator",
              },
            ],
          },
          docs: {},
          firstSession: {
            summary: "Footer first.",
            items: [
              { key: "footer", estimateUsdMicro: 400_000 },
              { key: "art", estimateUsdMicro: 400_000 },
            ],
          },
        },
      },
      status: "open",
      answer: null,
      createdAt: "2026-10-19T22:00:00.000Z",
      version: 1,
    });
    renderApp("/inbox", harness);
    const card = await screen.findByTestId("intake-card");
    // The subscription first (no order chosen): the coder stays on it, and its tests will not run.
    await waitFor(() =>
      expect(within(card).getAllByTestId("intake-task-runs-on")[0]).toHaveTextContent(
        "On your subscription this task's tests will not run: commands cannot run there.",
      ),
    );
    // C-68: a specialist this install does not have: the task will wait for the person.
    const art = within(card).getAllByTestId("intake-task")[1] as HTMLElement;
    expect(within(art).getByTestId("intake-task-cannot-run")).toHaveTextContent(
      'No specialist here is named "illustrator": this task will wait for you; change who does it after you approve',
    );
  });

  it("the plan card shows the drafted decision as text, never raw markdown, before you approve (U-073, design §3.3)", async () => {
    const harness = createHarness();
    const decision =
      "# 0001: Stack and hosting\n\nWe use **TypeScript** with Hono, hosted on Cloudflare Workers,\nbecause the brief asks for a small API close to its users.\n\n## Why\n\n- Small\n- Close to users";
    harness.daemon.state.requests.unshift({
      id: "req_intake_doc",
      projectId: "proj_atlas",
      projectName: "Atlas",
      taskId: null,
      taskTitle: null,
      sessionId: null,
      kind: "approval",
      why: 'Intake for "Atlas": 1 milestone(s), 1 task(s), 2 doc(s) and a first-session plan.',
      steps: [],
      options: ["approve", "reject"],
      blocking: true,
      risk: "medium",
      changeCard: {
        key: "intake:proj_atlas",
        docs_target: "workspace",
        applied_at: null,
        proposal: {
          plan: {
            milestones: [{ name: "Start", tasks: [{ key: "a", title: "Scaffold", priority: 5 }] }],
            tasks: [],
          },
          docs: {
            "README.md": "# Atlas\n\nA search for the docs.",
            "docs/decisions/0001-stack.md": decision,
          },
          firstSession: { summary: "Scaffold.", items: [{ key: "a", estimateUsdMicro: 80_000 }] },
        },
      },
      status: "open",
      answer: null,
      createdAt: "2026-10-19T23:00:00.000Z",
      version: 1,
    });
    const user = userEvent.setup();
    renderApp("/inbox", harness);
    const card = await screen.findByTestId("intake-card");
    // The decision is readable without a click, in one or two sentences, as text.
    expect(within(card).getByTestId("intake-decision-line")).toHaveTextContent(
      "Decision: We use TypeScript with Hono, hosted on Cloudflare Workers, because the brief asks for a small API close to its users.",
    );
    // The full record is one click away, as text, never raw markdown.
    const record = within(card).getByTestId("intake-decision");
    expect(record).not.toHaveAttribute("open");
    await user.click(within(record).getByText("The full decision record"));
    expect(record).toHaveAttribute("open");
    expect(within(record).getByText(/hosted on Cloudflare Workers/)).toBeVisible();
    expect(record).toHaveTextContent("0001: Stack and hosting");
    expect(record).toHaveTextContent("• Small");
    expect(record).not.toHaveTextContent("#");
    expect(record).not.toHaveTextContent("**");
    // The other drafted docs are scaffolded without being listed.
    expect(card).not.toHaveTextContent("A search for the docs.");
  });

  it("the live plan card: every task has its cost or says it is not known, the total says what it covers, the decision in a line (live check of 2026-11-01)", async () => {
    // The plan the real model drafted for "Quote page" (live line 3): the publish task waits on
    // the person's answers and has no estimate; the decision record opens with a status line
    // and ends with an answers placeholder.
    const user = userEvent.setup();
    const harness = createHarness({ sandbox: { state: "not_running" } });
    const record = [
      "# 0001: Static page stack, quote source and hosting",
      "",
      "Status: proposed. The human reads this before approving.",
      "",
      "## Settled by the brief",
      "",
      "- Plain HTML, CSS and JavaScript.",
      "- One page, no build step.",
      "",
      "## Choices made in the plan",
      "",
      "1. **Quotes are bundled in `quotes.js` as a global array.**",
      "   - Why: it works from `file://`, offline, and with no API key or network.",
      "2. **Random pick avoids repeating the last quote**, using `localStorage`.",
      "",
      "## Needs the human's answer (task `decide-hosting`)",
      "",
      "- Where should the page be hosted?",
      "",
      "Answers: _pending_. They will be recorded here.",
    ].join("\n");
    const task = (key: string, title: string, specialist: string, extra = {}) => ({
      key,
      title,
      outcome: "o",
      acceptanceCriteria: [],
      priority: "medium",
      dependsOn: [],
      specialist,
      ...extra,
    });
    harness.daemon.state.requests.unshift({
      id: "req_live",
      projectId: "proj_atlas",
      projectName: "Quote page",
      taskId: null,
      taskTitle: null,
      sessionId: null,
      kind: "approval",
      why: 'Intake for "Quote page".',
      steps: [],
      options: ["Approve and start", "Change the plan", "Reject"],
      blocking: true,
      risk: "medium",
      changeCard: {
        key: "intake:proj_atlas",
        docs_target: "workspace",
        applied_at: null,
        proposal: {
          plan: {
            milestones: [
              {
                name: "Page works locally",
                tasks: [
                  task("build-page", "Build the quote page", "coder", { riskTier: 1 }),
                  task("test-page", "Test the pick logic and page rendering", "tester", {
                    riskTier: 1,
                    dependsOn: ["build-page"],
                  }),
                ],
              },
              {
                name: "Published",
                tasks: [
                  task(
                    "decide-hosting",
                    "Human decisions: hosting, repository, quote source",
                    "person",
                  ),
                  task("publish-page", "Publish the page and write the runbook", "ops-deploy", {
                    riskTier: 2,
                    dependsOn: ["decide-hosting", "test-page"],
                  }),
                ],
              },
            ],
            tasks: [],
          },
          docs: { "README.md": "# Quote page", "docs/decisions/0001-static-page-stack.md": record },
          firstSession: {
            summary: "Build, then test.",
            items: [
              { key: "decide-hosting", estimateUsdMicro: 0 },
              { key: "build-page", estimateUsdMicro: 640_000 },
              { key: "test-page", estimateUsdMicro: 400_000 },
            ],
          },
        },
      },
      status: "open",
      answer: null,
      createdAt: "2026-11-01T22:35:00.000Z",
      version: 1,
    });
    renderApp("/inbox", harness);
    const card = await screen.findByTestId("intake-card");
    expect(
      within(card)
        .getAllByTestId("intake-task")
        .map((t) => t.textContent),
    ).toEqual([
      "Build the quote page · coder · about $0.64Skills: release-notes",
      'Test the pick logic and page rendering · tester · about $0.40 · after "Build the quote page"Skills: release-notes',
      // skills-agents (SK-32): the person's own task names no skill.
      "Human decisions: hosting, repository, quote source · you: answer its questions",
      // W15-43 (w15-words): the specialist in words, never its registry key (before: "ops-deploy").
      'Publish the page and write the runbook · deployment specialist · cost not known · after "Human decisions: hosting, repository, quote source", "Test the pick logic and page rendering" · Needs DockerSkills: release-notes',
    ]);
    expect(within(card).getByTestId("intake-total")).toHaveTextContent(
      "About $1.04 for 2 of the 3 tasks the agent does; the other one has no estimate yet.",
    );
    // The decision in a line; no status line, no answers placeholder, no markdown on the card.
    expect(within(card).getByTestId("intake-decision-line")).toHaveTextContent(
      "Decision: Quotes are bundled in quotes.js as a global array.",
    );
    expect(within(card).getByText(/^Status: proposed/)).not.toBeVisible();
    expect(within(card).getByText(/^Answers: /)).not.toBeVisible();
    expect(card).not.toHaveTextContent("_pending_");
    // The full record one click away, as text.
    await user.click(within(card).getByText("The full decision record"));
    expect(within(card).getByText(/^Status: proposed/)).toBeVisible();
    expect(within(card).getByTestId("intake-decision")).toHaveTextContent(
      "Answers: pending. They will be recorded here.",
    );
    expect(within(card).getByTestId("intake-decision")).not.toHaveTextContent("_pending_");
  });

  describe("questions only you can answer (U-022)", () => {
    /** The card the daemon files for a planned person task, as `/inbox` serves it. */
    const questionsCard = () => ({
      id: "req_questions",
      projectId: "proj_atlas",
      projectName: "Atlas",
      taskId: "task_1",
      sessionId: null,
      kind: "decision",
      why: '"Choose the hosting" needs your answers. No specialist works on it: answer the questions below.',
      steps: ["Which hosting provider should the site use?", "Which domain should it live on?"],
      options: ["Cancel the task"],
      blocking: true,
      risk: "low" as const,
      changeCard: {
        key: `${ANSWER_CARD_KEYS.personQuestionsPrefix}task_1`,
        task_id: "task_1",
        task_title: "Choose the hosting",
        questions: [
          "Which hosting provider should the site use?",
          "Which domain should it live on?",
        ],
        source: "planned",
        on_answer: "done",
        context: null,
        applied_at: null,
      },
      status: "open",
      answer: null,
      createdAt: "2026-10-31T09:00:00.000Z",
      version: 1,
    });

    it("uses the runtime's card key", () => {
      expect(PERSON_QUESTIONS_KEY_PREFIX).toBe(ANSWER_CARD_KEYS.personQuestionsPrefix);
    });

    it("shows one answer field per question and sends the answers the person typed", async () => {
      const user = userEvent.setup();
      const harness = createHarness();
      harness.daemon.state.requests.unshift(questionsCard());
      renderApp("/inbox", harness);
      const form = await screen.findByTestId("person-questions");
      const request = form.closest('[data-testid="request"]') as HTMLElement;
      // The card names the task as it is now (its title on the Tasks tab).
      expect(request).toHaveTextContent('"Index the documentation pages" needs your answers');
      const fields = within(form).getAllByTestId("person-answer");
      expect(fields).toHaveLength(2);
      expect(within(form).getByText("Which hosting provider should the site use?")).toBeVisible();
      // Nothing typed, nothing to send; the generic one-line answer is not offered here.
      expect(within(form).getByTestId("send-answers")).toBeDisabled();
      expect(within(request).queryByTestId("free-text")).toBeNull();
      await user.type(fields[0] as HTMLElement, "Cloudflare Pages");
      await user.type(fields[1] as HTMLElement, "atlas.example");
      await user.click(within(form).getByTestId("send-answers"));
      await waitFor(() =>
        expect(postedCalls(harness, "/requests/req_questions/answer")).toHaveLength(1),
      );
      expect(postedCalls(harness, "/requests/req_questions/answer")[0]?.body).toEqual({
        version: 1,
        answer: {
          answers: [
            { question: "Which hosting provider should the site use?", answer: "Cloudflare Pages" },
            { question: "Which domain should it live on?", answer: "atlas.example" },
          ],
        },
      });
      await waitFor(() => expect(screen.queryByTestId("person-questions")).toBeNull());
      expect(harness.daemon.state.tasks.find((t) => t.id === "task_1")?.status).toBe("done");
    });

    it("Send answers closes the task; the Done line says the task waiting on it started, and says nothing of a session when none can run (design §3.8)", async () => {
      const user = userEvent.setup();
      const harness = createHarness();
      harness.daemon.state.requests.unshift(questionsCard());
      const task = (id: string) => harness.daemon.state.tasks.find((t) => t.id === id);
      const t1 = task("task_1");
      if (t1) t1.status = "needs_human";
      // "Add the search box to the header" waits on it; nothing else can run.
      const after = task("task_2");
      if (after) {
        after.dependsOn = ["task_1"];
        after.status = "ready";
      }
      const other = task("task_3");
      if (other) other.status = "done";
      renderApp("/inbox", harness);
      const form = await screen.findByTestId("person-questions");
      const fields = within(form).getAllByTestId("person-answer");
      await user.type(fields[0] as HTMLElement, "Cloudflare Pages");
      await user.click(within(form).getByTestId("send-answers"));
      expect(await screen.findByTestId("done-line")).toHaveTextContent(
        // d1109-starts-engine S-2: the answer prepares what waited on the task; no session starts.
        'Done: Answers saved in the decision record; "Index the documentation pages" is done; what waits on it runs at your next Start.',
      );
    });

    it("Send answers on a task nothing waits on: the Done line says it is done, and no session is promised", async () => {
      const user = userEvent.setup();
      const harness = createHarness();
      harness.daemon.state.requests.unshift(questionsCard());
      const task = (id: string) => harness.daemon.state.tasks.find((t) => t.id === id);
      const t1 = task("task_1");
      if (t1) t1.status = "needs_human";
      const other = task("task_3");
      if (other) other.status = "done";
      renderApp("/inbox", harness);
      const form = await screen.findByTestId("person-questions");
      await user.type(within(form).getAllByTestId("person-answer")[0] as HTMLElement, "Cloudflare");
      await user.click(within(form).getByTestId("send-answers"));
      const line = await screen.findByTestId("done-line");
      expect(line).toHaveTextContent(
        'Done: Answers saved in the decision record; "Index the documentation pages" is done.',
      );
      expect(line).not.toHaveTextContent("session");
    });

    it("Cancel task asks once, names what waits on the task, then sends the option and cancels it (design §3.8)", async () => {
      const user = userEvent.setup();
      const harness = createHarness();
      harness.daemon.state.requests.unshift(questionsCard());
      // "Add the search box to the header" waits on the task.
      const after = harness.daemon.state.tasks.find((t) => t.id === "task_2");
      if (after) after.dependsOn = ["task_1"];
      const t1 = harness.daemon.state.tasks.find((t) => t.id === "task_1");
      if (t1) t1.status = "needs_human";
      renderApp("/inbox", harness);
      const form = await screen.findByTestId("person-questions");
      const request = form.closest('[data-testid="request"]') as HTMLElement;
      // A planned question for you: no specialist to go ahead without the answers.
      const options = within(request).getAllByTestId("option");
      expect(options.map((b) => b.textContent)).toEqual(["Cancel task"]);
      expect(within(request).getByTestId("option-explain")).toHaveTextContent(
        'Drops it; "Add the search box to the header" after it will be stuck.',
      );
      await user.click(options[0] as HTMLElement);
      // Asked once, with what it does to what waits; nothing is sent yet.
      expect(within(request).getByTestId("choice-confirm")).toHaveTextContent(
        'Cancel "Index the documentation pages"? "Add the search box to the header" waits on it and will be stuck.',
      );
      expect(postedCalls(harness, "/requests/req_questions/answer")).toHaveLength(0);
      await user.click(within(request).getByTestId("choice-confirm-yes"));
      await waitFor(() =>
        expect(postedCalls(harness, "/requests/req_questions/answer")[0]?.body).toEqual({
          version: 1,
          answer: "Cancel task",
        }),
      );
      await waitFor(() =>
        expect(harness.daemon.state.tasks.find((t) => t.id === "task_1")?.status).toBe("cancelled"),
      );
      expect(await screen.findByTestId("done-line")).toHaveTextContent(
        'Done: "Index the documentation pages" was cancelled.',
      );
    });

    it("a specialist's questions offer Go ahead without, which sends the option and the task goes on (design §3.8)", async () => {
      const user = userEvent.setup();
      const harness = createHarness();
      const card = questionsCard();
      harness.daemon.state.requests.unshift({
        ...card,
        changeCard: {
          ...card.changeCard,
          source: "specialist",
          on_answer: "ready",
          context: "I need to know where the site will be hosted before I write the config.",
        },
      });
      const t1 = harness.daemon.state.tasks.find((t) => t.id === "task_1");
      if (t1) t1.status = "needs_human";
      renderApp("/inbox", harness);
      const form = await screen.findByTestId("person-questions");
      const request = form.closest('[data-testid="request"]') as HTMLElement;
      // The specialist's own words, once.
      expect(within(request).getByTestId("request-body")).toHaveTextContent(
        'The specialist said: "I need to know where the site will be hosted before I write the config."',
      );
      expect(within(request).getAllByText(/where the site will be hosted before/).length).toBe(1);
      const options = within(request).getAllByTestId("option");
      expect(options.map((b) => b.textContent)).toEqual(["Go ahead without", "Cancel task"]);
      expect(within(request).getAllByTestId("option-explain")[0]).toHaveTextContent(
        // L4-money-202 (S-9 extended): it says what pressing it does now.
        "The specialist decides and says what it assumed; it runs at your next Start.",
      );
      await user.click(options[0] as HTMLElement);
      await waitFor(() =>
        expect(postedCalls(harness, "/requests/req_questions/answer")[0]?.body).toEqual({
          version: 1,
          answer: "Go ahead without",
        }),
      );
      await waitFor(() =>
        expect(harness.daemon.state.tasks.find((t) => t.id === "task_1")?.status).toBe("ready"),
      );
      expect(await screen.findByTestId("done-line")).toHaveTextContent(
        'Done: "Index the documentation pages" goes on without your answers: it runs at your next Start.',
      );
    });

    it("asked again after Go ahead without (the input is missing), the card offers no Go ahead without, here or on the Tasks tab (live L-3)", async () => {
      const harness = createHarness();
      const card = questionsCard();
      harness.daemon.state.requests.unshift({
        ...card,
        steps: ["Please add data/members.csv to the project's folder."],
        changeCard: {
          ...card.changeCard,
          questions: ["Please add data/members.csv to the project's folder."],
          source: "critic",
          on_answer: "ready",
          context: "No chart: data/members.csv is missing.",
          go_ahead: false,
        },
      });
      const t1 = harness.daemon.state.tasks.find((t) => t.id === "task_1");
      if (t1) t1.status = "needs_human";
      renderApp("/inbox", harness);
      const form = await screen.findByTestId("person-questions");
      const request = form.closest('[data-testid="request"]') as HTMLElement;
      expect(within(request).getByTestId("request-body")).toHaveTextContent(
        'The specialist said: "No chart: data/members.csv is missing."',
      );
      const options = within(request).getAllByTestId("option");
      expect(options.map((b) => b.textContent)).toEqual(["Cancel task"]);
      // The Tasks tab offers what the card offers: Answer and Cancel.
      const row = (await harness.client.tasks("proj_atlas")).find((t) => t.id === "task_1");
      expect(row?.display).toMatchObject({
        key: "answer",
        blocker: { kind: "card", cardKind: "questions", goAhead: false },
      });
      expect(actionsFor("answer", row)).toEqual(["answer", "cancel"]);
    });
  });

  it("answers that came after their task finished: the Answered entry says so and offers Redo with these answers (design §3.8)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    // task_1 is done; its questions were answered after it finished.
    harness.daemon.state.requests.unshift({
      id: "req_late",
      projectId: "proj_atlas",
      projectName: "Atlas",
      taskId: "task_1",
      taskTitle: "Index the documentation pages",
      sessionId: null,
      kind: "decision",
      why: "Which pages first?",
      steps: ["Which pages first?"],
      options: ["Cancel the task"],
      blocking: true,
      risk: "low",
      changeCard: {
        key: "person_questions:task_1",
        task_id: "task_1",
        questions: ["Which pages first?"],
        source: "specialist",
        on_answer: "ready",
        applied_at: "2026-10-31T10:00:00.000Z",
        outcome: "task_moved_on",
      },
      status: "answered",
      answer: { answers: [{ question: "Which pages first?", answer: "The guides." }] },
      createdAt: "2026-10-31T09:00:00.000Z",
      version: 2,
    });
    renderApp("/inbox", harness);
    await user.click(await screen.findByText(/^Answered \(\d+\)$/));
    const entry = (await screen.findAllByTestId("answered-request")).find(
      (e) => e.getAttribute("data-request-id") === "req_late",
    ) as HTMLElement;
    expect(entry).toHaveTextContent(
      'Your answers came after "Index the documentation pages" had finished.',
    );
    await user.click(within(entry).getByTestId("follow-up"));
    await waitFor(() => expect(postedCalls(harness, "/tasks/task_1/action")).toHaveLength(1));
    expect(postedCalls(harness, "/tasks/task_1/action")[0]?.body).toMatchObject({ action: "redo" });
    expect(await within(entry).findByTestId("follow-up-done")).toBeInTheDocument();
  });

  describe("a task that failed after its tries (design §3.8)", () => {
    /** The retry card the critic files after the last try, as `/inbox` serves it. */
    const retryCard = () => ({
      id: "req_retry",
      projectId: "proj_atlas",
      projectName: "Atlas",
      taskId: "task_3",
      taskTitle: "Decide the versioning scheme",
      sessionId: "sess_1",
      kind: "approval",
      why: '"Decide the versioning scheme" failed 4 times. The writer said: "The work needs something I do not have here."',
      steps: ["[high] The worker changed nothing: Do the work the brief asks for."],
      options: ["Try again", "Mark done anyway", "Cancel task"],
      blocking: true,
      risk: "high" as const,
      changeCard: {
        key: "critic:signoff",
        task_id: "task_3",
        review_id: "rev_1",
        run_id: "run_1",
        finding_ids: ["f_1"],
        reason: "retry_ladder_exhausted",
        title: '"Decide the versioning scheme" failed 4 times',
        said: "The work needs something I do not have here.",
        said_by: "writer",
        applied_at: null,
      },
      status: "open",
      answer: null,
      createdAt: "2026-10-31T09:00:00.000Z",
      version: 1,
    });
    const setUp = () => {
      const harness = createHarness();
      harness.daemon.state.requests.unshift(retryCard());
      const t3 = harness.daemon.state.tasks.find((t) => t.id === "task_3");
      if (t3) t3.status = "needs_human";
      // "Add the search box to the header" waits on it.
      const t2 = harness.daemon.state.tasks.find((t) => t.id === "task_2");
      if (t2) {
        t2.dependsOn = ["task_1", "task_3"];
        t2.status = "ready";
      }
      return harness;
    };
    const cardOf = async () =>
      (await screen.findAllByTestId("request")).find(
        (r) => r.getAttribute("data-request-id") === "req_retry",
      ) as HTMLElement;

    it("names the task and how often it failed, quotes the specialist, says what waits; each option says what it does", async () => {
      renderApp("/inbox", setUp());
      const card = await cardOf();
      expect(within(card).getByTestId("request-title")).toHaveTextContent(
        '"Decide the versioning scheme" failed 4 times',
      );
      expect(within(card).getByTestId("request-body")).toHaveTextContent(
        'The writer said: "The work needs something I do not have here." "Add the search box to the header" waits on it.',
      );
      expect(card).not.toHaveTextContent(/ladder|ceiling|attempt\(s\)|\[high\]|high risk/i);
      expect(
        within(card)
          .getAllByTestId("option")
          .map((b) => b.textContent),
      ).toEqual(["Try again", "Mark done anyway", "Cancel task"]);
      expect(
        within(card)
          .getAllByTestId("option-explain")
          .map((e) => e.textContent),
      ).toEqual([
        // d1109-starts-engine S-2: an answer prepares the work; only Start starts a session.
        "Tries again with your note, if any; it runs at your next Start.",
        'Closes it although nothing passed review. "Add the search box to the header" after it will run.',
        'Drops it; "Add the search box to the header" after it will be stuck.',
      ]);
      // The critic's findings are under Details, in plain words; no reply box.
      expect(within(card).getByTestId("request-details")).toHaveTextContent(
        "The worker changed nothing: Do the work the brief asks for.",
      );
      expect(within(card).queryByTestId("free-text")).toBeNull();
    });

    it("Try again sends the note with it; the card is replaced by its Done line and a session starts", async () => {
      const user = userEvent.setup();
      const harness = setUp();
      renderApp("/inbox", harness);
      const card = await cardOf();
      await user.type(within(card).getByTestId("choice-note"), "Use dates.");
      await user.click(within(card).getByRole("button", { name: "Try again" }));
      await waitFor(() =>
        expect(postedCalls(harness, "/requests/req_retry/answer")[0]?.body).toEqual({
          version: 1,
          answer: { choice: "Try again", note: "Use dates." },
        }),
      );
      expect(await screen.findByTestId("done-line")).toHaveTextContent(
        'Done: Trying "Decide the versioning scheme" again: it runs at your next Start.',
      );
      expect(
        screen.queryAllByTestId("request").map((r) => r.getAttribute("data-request-id")),
      ).not.toContain("req_retry");
      expect(harness.daemon.state.tasks.find((t) => t.id === "task_3")?.status).toBe("ready");
    });

    it("Mark done anyway asks once, then the task is Done: accepted without review", async () => {
      const user = userEvent.setup();
      const harness = setUp();
      renderApp("/inbox", harness);
      const card = await cardOf();
      await user.click(within(card).getByRole("button", { name: "Mark done anyway" }));
      expect(within(card).getByTestId("choice-confirm")).toHaveTextContent(
        'Mark "Decide the versioning scheme" done although nothing passed review?',
      );
      expect(postedCalls(harness, "/requests/req_retry/answer")).toHaveLength(0);
      await user.click(within(card).getByTestId("choice-confirm-yes"));
      await waitFor(() =>
        expect(postedCalls(harness, "/requests/req_retry/answer")[0]?.body).toEqual({
          version: 1,
          answer: "Mark done anyway",
        }),
      );
      expect(await screen.findByTestId("done-line")).toHaveTextContent(
        // d1109-starts-engine S-2: the ready work after it waits for the next Start.
        'Done: "Decide the versioning scheme" is done: accepted without review; what comes after it runs at your next Start.',
      );
      // The Tasks tab says so too (design §2).
      const tasks = await harness.client.tasks("proj_atlas");
      expect(tasks.find((t) => t.id === "task_3")?.display?.label).toBe(
        "Done: accepted without review",
      );
    });

    it("on the Tasks tab the task reads Needs your decision and offers Answer, Try again and Cancel, never Go ahead without", async () => {
      const harness = setUp();
      const tasks = await harness.client.tasks("proj_atlas");
      const row = tasks.find((t) => t.id === "task_3");
      expect(row?.display).toMatchObject({
        key: "answer",
        label: "Needs your decision",
        blocker: { kind: "card", requestId: "req_retry", cardKind: "retry" },
      });
      expect(actionsFor("answer", row)).toEqual(["answer", "try_again", "cancel"]);
    });
  });

  describe("a task paused at its budget (budget-resume, ADR 0112 amended)", () => {
    /** The card the runner files when a run pauses at the task's own budget, as `/inbox` serves it. */
    const budgetCard = () => ({
      id: "req_budget",
      projectId: "proj_atlas",
      projectName: "Atlas",
      taskId: "task_3",
      taskTitle: "Decide the versioning scheme",
      sessionId: "sess_1",
      kind: "approval",
      why: '"Decide the versioning scheme" paused at its budget of $0.40.',
      steps: [],
      options: ["Continue ($0.40 more)", "Cancel task"],
      blocking: true,
      risk: "medium" as const,
      changeCard: {
        key: "task:budget_stop",
        task_id: "task_3",
        task_title: "Decide the versioning scheme",
        title: '"Decide the versioning scheme" paused at its budget of $0.40',
        run_id: "run_1",
        source: "task_budget",
        specialist: "writer",
        cap_usd_micro: 400_000,
        spent_usd_micro: 336_000,
        continue_usd_micro: 400_000,
        stopped_by: "wrap_up",
        done: "versioning.md compares three schemes.",
        left: ["pick one", "write the decision"],
        applied_at: null,
      },
      status: "open",
      answer: null,
      createdAt: "2026-11-01T09:00:00.000Z",
      version: 1,
    });
    const setUp = () => {
      const harness = createHarness();
      harness.daemon.state.requests.unshift(budgetCard());
      const t3 = harness.daemon.state.tasks.find((t) => t.id === "task_3");
      if (t3) {
        t3.status = "needs_human";
        t3.budget = money(400_000);
        t3.actual = money(336_000);
        t3.reason = '"Decide the versioning scheme" paused at its budget of $0.40.';
      }
      // W15-56: its run wrote versioning.md before the pause (the daemon reads the run).
      harness.daemon.state.taskMeta.heldWork?.add("task_3");
      return harness;
    };
    const cardOf = async () =>
      (await screen.findAllByTestId("request")).find(
        (r) => r.getAttribute("data-request-id") === "req_budget",
      ) as HTMLElement;

    it("names the limit in dollars, what it did and what is left, with Continue ($N more) and Cancel task", async () => {
      renderApp("/inbox", setUp());
      const card = await cardOf();
      expect(within(card).getByTestId("request-title")).toHaveTextContent(
        '"Decide the versioning scheme" paused at its budget of $0.40',
      );
      // $0.336 spent, to the nearest cent.
      // Before: "So far it spent $0.34; its next step would have gone over the budget."
      // L3-research-2: what it spent, then where it stopped and what is left as lists, each item
      // whole (before: "Done: versioning.md compares three schemes; left: pick one, write the
      // decision.").
      expect(within(card).getByTestId("request-body")).toHaveTextContent(
        /^It spent \$0\.34 of its budget of \$0\.40\.$/,
      );
      expect(
        within(card)
          .getAllByTestId("request-list")
          .map((l) => [
            within(l).getByTestId("request-list-label").textContent,
            within(l)
              .getAllByTestId("request-list-item")
              .map((i) => i.textContent),
          ]),
      ).toEqual([
        ["Where it stopped", ["versioning.md compares three schemes."]],
        ["Left to do", ["pick one", "write the decision"]],
      ]);
      expect(card).not.toHaveTextContent(/USD/);
      expect(
        within(card)
          .getAllByTestId("option")
          .map((b) => b.textContent),
      ).toEqual(["Continue ($0.40 more)", "Cancel task"]);
      expect(
        within(card)
          .getAllByTestId("option-explain")
          .map((e) => e.textContent),
      ).toEqual([
        "Adds $0.40 to its budget and goes on with the session it paused in, on what that had left.",
        "Drops it; its work is set aside unless a later task built on it.",
      ]);
      expect(within(card).queryByTestId("option-link")).toBeNull();
      expect(within(card).queryByTestId("free-text")).toBeNull();
    });

    it("Continue sends the option the card shows; its Done line says what it gave, the task is ready with that much more", async () => {
      const user = userEvent.setup();
      const harness = setUp();
      renderApp("/inbox", harness);
      const card = await cardOf();
      await user.click(within(card).getByRole("button", { name: "Continue ($0.40 more)" }));
      await waitFor(() =>
        expect(postedCalls(harness, "/requests/req_budget/answer")[0]?.body).toEqual({
          version: 1,
          answer: "Continue ($0.40 more)",
        }),
      );
      expect(await screen.findByTestId("done-line")).toHaveTextContent(
        'Done: Gave "Decide the versioning scheme" $0.40 more: a session started.',
      );
      const task = harness.daemon.state.tasks.find((t) => t.id === "task_3");
      expect(task?.status).toBe("ready");
      // What its budget covered ($0.40) and the $0.40 the button named.
      expect(task?.budget.usdMicro).toBe(800_000);
    });

    it("on the Tasks tab the task reads Paused before its budget ran out, with Answer, Edit and Cancel (ADR 0112, L3-left-3)", async () => {
      const harness = setUp();
      const tasks = await harness.client.tasks("proj_atlas");
      const view = tasks.find((t) => t.id === "task_3");
      expect(view?.display).toMatchObject({
        key: "answer",
        // ADR 0112: a stop at a budget is a pause (before: "Needs your decision: its budget is used").
        // L3-left-3 (d1109-oversize-pause): its run heard the wrap-up, so it paused before its
        // budget ran out, as its card says (before: "Paused at its budget").
        label: "Paused before its budget ran out",
        // budget-resume: what to do, in the words of its card (before: "raise its budget").
        detail: "Continue or cancel in the Inbox.",
        blocker: { kind: "card", requestId: "req_budget", cardKind: "budget" },
      });
      expect(actionsFor("answer", view)).toEqual(["answer", "edit", "cancel"]);
      // What the person sees: the row says it, with Answer and Cancel (Edit is in the drawer);
      // never "Paused" and Resume, which only started the same stop again (live walk 2, B2).
      renderApp("/projects/proj_atlas/tasks?task=task_3", harness);
      const row = (await screen.findAllByTestId("task-row")).find(
        (r) => r.getAttribute("data-task-id") === "task_3",
      ) as HTMLElement;
      expect(within(row).getByTestId("task-status")).toHaveTextContent(
        "Paused before its budget ran out",
      );
      expect(
        within(row)
          .getAllByRole("button")
          .map((b) => b.textContent)
          .filter((t) => t !== "Decide the versioning scheme"),
      ).toEqual(["Answer", "Cancel"]);
      const drawer = await screen.findByTestId("task-drawer");
      expect(within(drawer).getByTestId("drawer-action-edit")).toBeInTheDocument();
      expect(within(drawer).queryByTestId("drawer-action-resume")).toBeNull();
      // ADR 0112: it says it is paused at its budget (before, the word "Paused" was banned here,
      // because it read "Paused" with Resume) and what to do; never "Paused by you", never Resume.
      expect(drawer).toHaveTextContent("Paused before its budget ran out");
      expect(drawer).toHaveTextContent("Continue or cancel in the Inbox.");
      expect(drawer).not.toHaveTextContent(/USD|Paused by you|Press Resume/);
    });

    it("on the Tasks tab Cancel's dialog says its work is set aside, and Undo brings it back", async () => {
      const user = userEvent.setup();
      const harness = setUp();
      renderApp("/projects/proj_atlas/tasks", harness);
      const row = (await screen.findAllByTestId("task-row")).find(
        (r) => r.getAttribute("data-task-id") === "task_3",
      ) as HTMLElement;
      expect(within(row).getByTestId("task-status")).toHaveTextContent(
        "Paused before its budget ran out",
      );
      expect(row).not.toHaveTextContent(/USD|Paused by you|Press Resume/);
      await user.click(within(row).getByTestId("action-cancel"));
      const dialog = await screen.findByTestId("action-dialog");
      // W6-7: one line of at most 100 characters after "Drops it.".
      const explain = within(dialog).getByTestId("action-explain").textContent ?? "";
      expect(explain).toBe(
        "Drops it. Its work so far is set aside unless a later task built on it; Undo brings it back.",
      );
      expect(explain.length).toBeLessThanOrEqual(100);
      await user.click(within(dialog).getByTestId("confirm-action"));
      expect(await screen.findByTestId("task-moved-sentence")).toHaveTextContent(
        'Cancelled "Decide the versioning scheme": its work so far is set aside; Undo brings it back.',
      );
      await user.click(screen.getByTestId("task-moved-undo"));
      await waitFor(() =>
        expect(harness.daemon.state.tasks.find((t) => t.id === "task_3")?.status).toBe(
          "needs_human",
        ),
      );
      expect(await screen.findByText(/Its work so far is back\./)).toBeInTheDocument();
    });
  });

  describe("a task paused at this month's cap (budget-resume)", () => {
    const monthCard = () => ({
      id: "req_month",
      projectId: "proj_atlas",
      projectName: "Atlas",
      taskId: "task_3",
      taskTitle: "Decide the versioning scheme",
      sessionId: "sess_1",
      kind: "approval",
      // fixup-w8-l4-leftovers (L4i-left-28): the title the runner files now (before: '... paused
      // at this month's cap of $150.00'); an outer limit is never passed.
      why: '"Decide the versioning scheme" paused before this month\'s cap ran out.',
      steps: [],
      options: ["Cancel task"],
      blocking: true,
      risk: "medium" as const,
      changeCard: {
        key: "task:budget_stop",
        task_id: "task_3",
        task_title: "Decide the versioning scheme",
        title: '"Decide the versioning scheme" paused before this month\'s cap ran out',
        run_id: "run_1",
        source: "month",
        specialist: "writer",
        cap_usd_micro: 150_000_000,
        spent_usd_micro: 336_000,
        continue_usd_micro: null,
        stopped_by: "budget",
        done: "",
        left: [],
        resets_at: "2026-12-01T00:00:00.000Z",
        applied_at: null,
      },
      status: "open",
      answer: null,
      createdAt: "2026-11-02T09:00:00.000Z",
      version: 1,
    });

    it("offers no Continue: it says how it gets ready again, links Settings and offers Cancel task", async () => {
      // The review of budget-stop: Raise the budget started a session that stopped at once at the
      // same cap and filed the same card again.
      const harness = createHarness();
      harness.daemon.state.requests.unshift(monthCard());
      const t3 = harness.daemon.state.tasks.find((t) => t.id === "task_3");
      if (t3) t3.status = "needs_human";
      // W15-56: its run wrote something before the cap stopped it (the daemon reads the run).
      harness.daemon.state.taskMeta.heldWork?.add("task_3");
      renderApp("/inbox", harness);
      const card = (await screen.findAllByTestId("request")).find(
        (r) => r.getAttribute("data-request-id") === "req_month",
      ) as HTMLElement;
      expect(within(card).getByTestId("request-body")).toHaveTextContent(
        // d1109-starts-engine (ADR 0118 amending 0112): a raised cap prepares it for the next Start.
        "It stopped before it could say where it stood; its work so far is kept. Ready again once you raise the monthly cap in Settings, or on 1 December; it runs at your next Start.",
      );
      expect(
        within(card)
          .getAllByTestId("option")
          .map((b) => b.textContent),
      ).toEqual(["Cancel task"]);
      const link = within(card).getByTestId("option-link");
      expect(link).toHaveTextContent("Open Settings");
      expect(link).toHaveAttribute("href", "/settings");
      const view = (await harness.client.tasks("proj_atlas")).find((t) => t.id === "task_3");
      // fixup-w8-l4-leftovers (L4i-left-28): before, "Paused at this month's cap" while part of
      // the cap was left (a run under it is capped at what is left, less its review's reserve).
      expect(view?.display).toMatchObject({
        label: "Paused before this month's cap ran out",
        detail:
          "Ready again once that limit is raised or resets, for your next Start; or cancel it.",
      });
    });
  });

  describe("a task the run left waiting without asking anything (live walk 4)", () => {
    const reason =
      "The researcher works from the web, but runs billed to an API key get no web tools, and no other specialist has them there, so nothing ran. Add a Claude subscription in the setup assistant (its runs have web tools) and try again, or cancel it.";
    /** The card the runner files, as `/inbox` serves it. */
    const cannotRunCard = () => ({
      id: "req_cannot",
      projectId: "proj_atlas",
      projectName: "Atlas",
      taskId: "task_3",
      taskTitle: "Decide the versioning scheme",
      sessionId: "sess_1",
      kind: "approval",
      why: `"Decide the versioning scheme" could not run. ${reason}`,
      steps: [],
      options: ["Try again", "Cancel task"],
      blocking: true,
      risk: "medium" as const,
      changeCard: {
        key: "task:cannot_run",
        task_id: "task_3",
        task_title: "Decide the versioning scheme",
        title: '"Decide the versioning scheme" could not run',
        reason,
        run_id: null,
        applied_at: null,
      },
      status: "open",
      answer: null,
      createdAt: "2026-11-02T09:00:00.000Z",
      version: 1,
    });
    const setUp = () => {
      const harness = createHarness();
      harness.daemon.state.requests.unshift(cannotRunCard());
      const t3 = harness.daemon.state.tasks.find((t) => t.id === "task_3");
      if (t3) {
        t3.status = "needs_human";
        t3.reason =
          "The researcher works from the web, but runs billed to an API key get no web tools, and no other specialist has them there, so nothing ran.";
      }
      return harness;
    };
    const cardOf = async () =>
      (await screen.findAllByTestId("request")).find(
        (r) => r.getAttribute("data-request-id") === "req_cannot",
      ) as HTMLElement;

    it("says why in at most two sentences, without tool names; Try again sends the option and it runs at the next Start", async () => {
      const user = userEvent.setup();
      const harness = setUp();
      renderApp("/inbox", harness);
      const card = await cardOf();
      expect(within(card).getByTestId("request-title")).toHaveTextContent(
        '"Decide the versioning scheme" could not run',
      );
      expect(within(card).getByTestId("request-body")).toHaveTextContent(reason);
      expect(card).not.toHaveTextContent(/cc:|Press Resume/);
      expect(
        within(card)
          .getAllByTestId("option-explain")
          .map((e) => e.textContent),
      ).toEqual([
        "Tries again; fix what stopped it first, with Edit; it runs at your next Start.",
        "Drops it. Nothing waits on it.",
      ]);
      await user.click(within(card).getByRole("button", { name: "Try again" }));
      await waitFor(() =>
        expect(postedCalls(harness, "/requests/req_cannot/answer")[0]?.body).toEqual({
          version: 1,
          answer: "Try again",
        }),
      );
      expect(await screen.findByTestId("done-line")).toHaveTextContent(
        'Done: Trying "Decide the versioning scheme" again: it runs at your next Start.',
      );
      expect(harness.daemon.state.tasks.find((t) => t.id === "task_3")?.status).toBe("ready");
    });

    it("on the Tasks tab the row reads Needs your decision: it could not run, with Answer and Cancel; Edit in the drawer, no Resume", async () => {
      const harness = setUp();
      renderApp("/projects/proj_atlas/tasks?task=task_3", harness);
      const row = (await screen.findAllByTestId("task-row")).find(
        (r) => r.getAttribute("data-task-id") === "task_3",
      ) as HTMLElement;
      expect(within(row).getByTestId("task-status")).toHaveTextContent(
        "Needs your decision: it could not run",
      );
      expect(
        within(row)
          .getAllByRole("button")
          .map((b) => b.textContent)
          .filter((t) => t !== "Decide the versioning scheme"),
      ).toEqual(["Answer", "Cancel"]);
      const drawer = await screen.findByTestId("task-drawer");
      expect(within(drawer).getByTestId("drawer-action-edit")).toBeInTheDocument();
      expect(within(drawer).queryByTestId("drawer-action-resume")).toBeNull();
      expect(drawer).not.toHaveTextContent(/cc:|Paused|Press Resume/);
    });
  });

  // fixup-w8-feed-tail (W8d-left-4, -10): a task whose account lost push access waits on the
  // could-not-run card; its fix is on GitHub, never "with Edit", and when the run's finished work
  // is kept the next Start pushes it rather than doing it again (exact text, the fake daemon's
  // card worded by the daemon's requestWords).
  describe("w8-feed-tail, wave 8: the access hold's Try again (W8d-left-4, -10)", () => {
    const setUp = (keptBranch?: string) => {
      const harness = createHarness();
      harness.daemon.state.requests.unshift(
        accessHoldCard({
          id: "req_access",
          taskId: "task_3",
          taskTitle: "Decide the versioning scheme",
          repository: "team/shared",
          ...(keptBranch ? { keptBranch } : {}),
        }),
      );
      const t3 = harness.daemon.state.tasks.find((t) => t.id === "task_3");
      if (t3) {
        t3.status = "needs_human";
        t3.reason = "You can read team/shared but not push to it.";
      }
      return harness;
    };
    const cardOf = async () =>
      (await screen.findAllByTestId("request")).find(
        (r) => r.getAttribute("data-request-id") === "req_access",
      ) as HTMLElement;

    it("with the work kept: Try again says the fix is on GitHub and that the next Start pushes the work already done; its Done line says the same", async () => {
      const user = userEvent.setup();
      const harness = setUp("fr/decide-the-versioning-scheme");
      renderApp("/inbox", harness);
      const card = await cardOf();
      expect(within(card).getByTestId("request-body")).toHaveTextContent(
        /^You can read team\/shared but not push to it\. Ask its owner to add you on GitHub\.$/,
      );
      expect(
        within(card)
          .getAllByTestId("option-explain")
          .map((e) => e.textContent),
      ).toEqual([
        "Tries again once you can push to team/shared on GitHub; your next Start pushes the work already done, or does it again if this computer no longer has it.",
        "Drops it. Nothing waits on it.",
      ]);
      expect(card).not.toHaveTextContent(/with Edit/);
      await user.click(within(card).getByRole("button", { name: "Try again" }));
      expect(await screen.findByTestId("done-line")).toHaveTextContent(
        /^Done: Trying "Decide the versioning scheme" again: your next Start pushes the work already done\.(Start|$)/,
      );
    });

    it("with nothing kept: Try again says the fix is on GitHub and that it runs at the next Start", async () => {
      const user = userEvent.setup();
      const harness = setUp();
      renderApp("/inbox", harness);
      const card = await cardOf();
      expect(within(card).getAllByTestId("option-explain")[0]?.textContent).toBe(
        "Tries again once you can push to team/shared on GitHub; it runs at your next Start.",
      );
      await user.click(within(card).getByRole("button", { name: "Try again" }));
      expect(await screen.findByTestId("done-line")).toHaveTextContent(
        /^Done: Trying "Decide the versioning scheme" again: it runs at your next Start\.(Start|$)/,
      );
    });
  });

  it("intakeCardOf reads only intake cards that carry a proposal", () => {
    expect(intakeCardOf(null)).toBeNull();
    expect(intakeCardOf({ target: "staging", reversible: true })).toBeNull();
    expect(intakeCardOf({ key: "intake:p", proposal: "not an object" })).toBeNull();
    const view = intakeCardOf({
      key: "intake:p",
      proposal: {
        plan: { milestones: [], tasks: [{ title: "Loose", priority: 3 }] },
        docs: {},
        firstSession: { summary: "s", items: [{ key: "ghost", estimateUsdMicro: 5 }] },
      },
    });
    expect(view?.looseTasks.map((t) => t.title)).toEqual(["Loose"]);
    expect(view?.firstSession.items).toEqual([
      { key: "ghost", title: "ghost", estimateUsdMicro: 5 },
    ]);
    expect(view?.docsTarget).toBeNull();
    expect(view?.costUsdMicro).toBeNull();
  });

  it("marks a message read", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/inbox", harness);
    const messages = await screen.findAllByTestId("message");
    expect(messages[0]).toHaveAttribute("data-read", "false");
    await user.click(within(messages[0] as HTMLElement).getByTestId("mark-read"));
    await waitFor(() => expect(postedCalls(harness, "/messages/msg_1/read")).toHaveLength(1));
    await waitFor(() =>
      expect(screen.getAllByTestId("message")[0]).toHaveAttribute("data-read", "true"),
    );
  });

  it("marks every unread message read with one click (U-020)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    // A second unread message beside msg_1; msg_2 is already read.
    const second = { ...MESSAGES[0], id: "msg_3", readAt: null } as (typeof MESSAGES)[number];
    harness.daemon.state.messages.push(second);
    renderApp("/inbox", harness);
    await screen.findAllByTestId("message");
    await user.click(screen.getByTestId("mark-all-read"));
    await waitFor(() => {
      expect(postedCalls(harness, "/messages/msg_1/read")).toHaveLength(1);
      expect(postedCalls(harness, "/messages/msg_3/read")).toHaveLength(1);
    });
    // A message that was already read is left alone.
    expect(postedCalls(harness, "/messages/msg_2/read")).toHaveLength(0);
    await waitFor(() => {
      for (const m of screen.getAllByTestId("message"))
        expect(m).toHaveAttribute("data-read", "true");
    });
    // Nothing unread is left, so the button goes away.
    expect(screen.queryByTestId("mark-all-read")).toBeNull();
  });
});

// The leftovers of wave 7 (R-estimates, leftovers7-session): the plan card showed the plan's
// bounded guess while the Start dialog showed that figure times the learned ratio, so after a
// few tasks of a kind the two screens gave different amounts for the same tasks. The card now
// shows the daemon's figure (`planTasks[].estimateUsdMicro`, as the Start dialog prices it).
describe("the plan card's figures (leftovers7-session)", () => {
  it("each task and the total show the figure the Start dialog will show, not the plan's own guess", async () => {
    const harness = createHarness();
    // What the estimates learned for these tasks: they cost half the plan's guess.
    harness.daemon.state.planEstimateRatio = 0.5;
    harness.daemon.state.requests.unshift({
      id: "req_intake_learned",
      projectId: "proj_atlas",
      projectName: "Atlas",
      taskId: null,
      sessionId: null,
      kind: "approval",
      why: 'Intake for "Atlas": 1 milestone(s), 2 task(s), 1 doc(s) and a first-session plan.',
      steps: [],
      options: ["approve", "reject"],
      blocking: true,
      risk: "medium",
      changeCard: {
        key: "intake:proj_atlas",
        project_id: "proj_atlas",
        docs_target: "workspace",
        cost_usd_micro: 12_000,
        applied_at: null,
        proposal: {
          plan: {
            reason: "planned from the brief",
            milestones: [
              {
                name: "Foundations",
                successCriteria: ["CI green"],
                targetDate: null,
                tasks: [
                  {
                    key: "scaffold",
                    title: "Scaffold the repository",
                    outcome: "skeleton",
                    acceptanceCriteria: [],
                    priority: 8,
                    dependsOn: [],
                    specialist: "coder",
                  },
                  {
                    key: "readme",
                    title: "Write the README",
                    outcome: "a README",
                    acceptanceCriteria: [],
                    priority: 6,
                    dependsOn: ["scaffold"],
                    specialist: "coder",
                  },
                ],
              },
            ],
            tasks: [],
          },
          docs: { "README.md": "# Atlas\n" },
          firstSession: {
            summary: "Scaffold first.",
            items: [
              { key: "scaffold", estimateUsdMicro: 320_000 },
              { key: "readme", estimateUsdMicro: 200_000 },
            ],
          },
        },
      },
      status: "open",
      answer: null,
      createdAt: "2026-10-19T22:00:00.000Z",
      version: 1,
    });
    renderApp("/inbox", harness);
    const card = await screen.findByTestId("intake-card");
    // Before: "about $0.32" and "about $0.20", the plan's guess.
    await waitFor(() =>
      expect(
        within(card)
          .getAllByTestId("intake-task")
          .map((t) => t.textContent),
      ).toEqual([
        "Scaffold the repository · coder · about $0.16Skills: release-notes",
        'Write the README · coder · about $0.10 · after "Scaffold the repository"Skills: release-notes',
      ]),
    );
    expect(within(card).getByTestId("intake-total")).toHaveTextContent(
      "About $0.26 for the 2 tasks",
    );
  });
});

/**
 * w15-tail, wave 15 run B (W15B-07; W15-33's plan-card line): under an empty "only these
 * websites" list the plan card showed a researcher task with no word that it can read no website.
 */
describe("w15-tail, wave 15 run B: the plan card says a research task can read no website (W15B-07)", () => {
  const withPlan = (harness: ReturnType<typeof createHarness>) => {
    harness.daemon.state.requests.unshift({
      id: "req_intake_sites",
      projectId: "proj_atlas",
      projectName: "Atlas",
      taskId: null,
      taskTitle: null,
      sessionId: null,
      kind: "approval",
      why: 'Intake for "Atlas": 1 milestone(s), 2 task(s), 1 doc(s) and a first-session plan.',
      steps: [],
      options: ["approve", "reject"],
      blocking: true,
      risk: "medium",
      changeCard: {
        key: "intake:proj_atlas",
        project_id: "proj_atlas",
        docs_target: "workspace",
        cost_usd_micro: 0,
        applied_at: null,
        proposal: {
          plan: {
            reason: "planned from the brief",
            milestones: [
              {
                name: "Pick a generator",
                successCriteria: ["a choice"],
                targetDate: null,
                tasks: [
                  {
                    key: "research",
                    title: "Compare two static site generators",
                    outcome: "docs/research.md",
                    acceptanceCriteria: [],
                    priority: "high",
                    dependsOn: [],
                    specialist: "researcher",
                  },
                  {
                    key: "build",
                    title: "Build the docs site",
                    outcome: "index.html",
                    acceptanceCriteria: [],
                    priority: "medium",
                    dependsOn: ["research"],
                    specialist: "coder",
                  },
                ],
              },
            ],
            tasks: [],
          },
          docs: { "README.md": "# Atlas\n" },
          firstSession: {
            summary: "Research first.",
            items: [
              { key: "research", estimateUsdMicro: 400_000 },
              { key: "build", estimateUsdMicro: 400_000 },
            ],
          },
        },
      },
      status: "open",
      answer: null,
      createdAt: "2026-10-19T22:00:00.000Z",
      version: 1,
    });
    return harness;
  };
  const notes = (card: HTMLElement) =>
    within(card)
      .getAllByTestId("intake-task")
      .map((t) => within(t).queryByTestId("intake-task-note")?.textContent ?? null);

  it("an empty 'only these websites' list: the researcher's task says it reads no website and what to do; the coder's says nothing; with a website listed, nothing", async () => {
    const harness = withPlan(createHarness());
    harness.daemon.state.settingValues["web_access:proj_atlas"] = { mode: "only", only: [] };
    const view = renderApp("/inbox", harness);
    const card = await screen.findByTestId("intake-card");
    await waitFor(() => expect(within(card).getAllByTestId("intake-task")).toHaveLength(2));
    // Before: no word under the task, which then read nothing and wrote from the brief alone.
    expect(notes(card)).toEqual([
      'Reads no website: this project\'s "only these websites" list is empty. Add websites in Settings, or Change the plan.',
      null,
    ]);
    view.unmount();
    const listed = withPlan(createHarness());
    listed.daemon.state.settingValues["web_access:proj_atlas"] = {
      mode: "only",
      only: ["example.com"],
    };
    renderApp("/inbox", listed);
    const again = await screen.findByTestId("intake-card");
    await waitFor(() => expect(within(again).getAllByTestId("intake-task")).toHaveLength(2));
    expect(notes(again)).toEqual([null, null]);
  });
});

/**
 * l3-handoff-checks, run L3 (live check 3, L3-research-2): the card of a run that heard the
 * wrap-up cut its note and its items in mid-phrase and ran them together ("Two pages define
 * hint:…; left: Nothing is needed for the two criteria: each listed page gives its…, The list
 * isn't exhaustive. Pages I didn't open, such as popovertarget…."), and its title said "paused at
 * its budget of $0.15" while the session said "paused before its budget of $0.15 ran out:
 * it spent $0.09".
 */
describe("l3-handoff-checks, run L3", () => {
  /** The card the runner now files after a wrap-up pause, as the daemon stores it. */
  const pausedCard = () => ({
    id: "req_l3",
    projectId: "proj_atlas",
    projectName: "Atlas",
    taskId: "task_3",
    taskTitle: "Decide the versioning scheme",
    sessionId: "sess_1",
    kind: "approval",
    why: '"Decide the versioning scheme" paused before its budget ran out.',
    steps: [],
    options: ["Continue ($0.40 more)", "Cancel task"],
    blocking: true,
    risk: "medium" as const,
    changeCard: {
      key: "task:budget_stop",
      task_id: "task_3",
      task_title: "Decide the versioning scheme",
      title: '"Decide the versioning scheme" paused before its budget ran out',
      run_id: "run_1",
      source: "task_budget",
      specialist: "writer",
      cap_usd_micro: 400_000,
      spent_usd_micro: 336_000,
      continue_usd_micro: 400_000,
      stopped_by: "wrap_up",
      // Kept whole now (before: cut at 160 and at 80 characters).
      done: "versioning.md compares three schemes: calendar, semantic and date-based. The `semantic` part has its examples; the other two have none yet.",
      left: [
        "Add two examples to each of the calendar and date-based parts, with the tag each would give the next release.",
        "Pick one scheme and write the decision in docs/decisions/versioning.md.",
        "Check the links in versioning.md.",
        "Ask the team which tag the last release had.",
      ],
      applied_at: null,
    },
    status: "open",
    answer: null,
    createdAt: "2026-11-15T06:18:00.000Z",
    version: 1,
  });
  const setUp = () => {
    const harness = createHarness();
    harness.daemon.state.requests.unshift(pausedCard());
    const t3 = harness.daemon.state.tasks.find((t) => t.id === "task_3");
    if (t3) {
      t3.status = "needs_human";
      t3.budget = money(400_000);
      t3.actual = money(336_000);
      t3.reason = '"Decide the versioning scheme" paused before its budget ran out.';
    }
    harness.daemon.state.taskMeta.heldWork?.add("task_3");
    return harness;
  };
  const cardOf = async () =>
    (await screen.findAllByTestId("request")).find(
      (r) => r.getAttribute("data-request-id") === "req_l3",
    ) as HTMLElement;

  it("L3-research-2: the card says it paused before its budget ran out and what it spent, and lists where it stopped and each item left whole", async () => {
    renderApp("/inbox", setUp());
    const card = await cardOf();
    expect(within(card).getByTestId("request-title")).toHaveTextContent(
      '"Decide the versioning scheme" paused before its budget ran out',
    );
    // As the session's line: "paused before its budget of $0.40 ran out: it spent $0.34"
    // ($0.336, to the nearest cent).
    expect(within(card).getByTestId("request-body")).toHaveTextContent(
      /^It spent \$0\.34 of its budget of \$0\.40\.$/,
    );
    const lists = within(card).getAllByTestId("request-list");
    expect(lists.map((l) => within(l).getByTestId("request-list-label").textContent)).toEqual([
      "Where it stopped",
      "Left to do",
    ]);
    expect(
      within(lists[0] as HTMLElement)
        .getAllByTestId("request-list-item")
        .map((i) => i.textContent),
    ).toEqual(["versioning.md compares three schemes: calendar, semantic and date-based."]);
    // Each item whole, one per line; three, then how many more (design §5 rule 5).
    expect(
      within(lists[1] as HTMLElement)
        .getAllByTestId("request-list-item")
        .map((i) => i.textContent),
    ).toEqual([
      "Add two examples to each of the calendar and date-based parts, with the tag each would give the next release.",
      "Pick one scheme and write the decision in docs/decisions/versioning.md.",
      "Check the links in versioning.md.",
      "and 1 more",
    ]);
    expect(card).not.toHaveTextContent(/…|`|USD|; left:/);
    expect(
      within(card)
        .getAllByTestId("option")
        .map((b) => b.textContent),
    ).toEqual(["Continue ($0.40 more)", "Cancel task"]);
  });

  it("L3-research-2: Continue on that card sends the option the card shows", async () => {
    const user = userEvent.setup();
    const harness = setUp();
    renderApp("/inbox", harness);
    const card = await cardOf();
    await user.click(within(card).getByRole("button", { name: "Continue ($0.40 more)" }));
    await waitFor(() =>
      expect(postedCalls(harness, "/requests/req_l3/answer")[0]?.body).toEqual({
        version: 1,
        answer: "Continue ($0.40 more)",
      }),
    );
  });
});

/**
 * d1109-oversize-pause (OP-2, OP-4, OP-7; the owner's D4: "wrap up in an organized and error free
 * way such that the work can be continued in the next run"): the pause card says whether the
 * project's checks pass on the kept work, and after a pause that got no further it asks plainly,
 * with a note box on Continue that is sent with the choice.
 */
describe("d1109-oversize-pause, run C", () => {
  const card = (over: Record<string, unknown>) => ({
    id: "req_pause",
    projectId: "proj_atlas",
    projectName: "Atlas",
    taskId: "task_3",
    taskTitle: "Build the shop",
    sessionId: "sess_1",
    kind: "approval",
    why: '"Build the shop" paused before this session\'s budget ran out.',
    steps: [],
    options: ["Continue ($2.00 more)", "Cancel task"],
    blocking: true,
    risk: "medium" as const,
    changeCard: {
      key: "task:budget_stop",
      task_id: "task_3",
      task_title: "Build the shop",
      title: '"Build the shop" paused before this session\'s budget ran out',
      run_id: "run_1",
      source: "session",
      specialist: "coder",
      cap_usd_micro: 2_000_000,
      spent_usd_micro: 1_600_000,
      continue_usd_micro: 2_000_000,
      stopped_by: "wrap_up",
      done: "The cart works.",
      left: ["Finish checkout"],
      kept_checks: { passed: [], failed: ["test"] },
      estimate_usd_micro: 6_000_000,
      applied_at: null,
      ...over,
    },
    status: "open",
    answer: null,
    createdAt: "2026-11-10T09:00:00.000Z",
    version: 1,
  });
  const setUp = (over: Record<string, unknown> = {}) => {
    const harness = createHarness();
    harness.daemon.state.requests.unshift(card(over));
    const t3 = harness.daemon.state.tasks.find((t) => t.id === "task_3");
    if (t3) {
      t3.title = "Build the shop";
      t3.status = "needs_human";
    }
    harness.daemon.state.taskMeta.heldWork?.add("task_3");
    return harness;
  };
  const cardOf = async () =>
    (await screen.findAllByTestId("request")).find(
      (r) => r.getAttribute("data-request-id") === "req_pause",
    ) as HTMLElement;

  it("OP-2: the card's first sentence says the project's test fails on its work; never the check's output", async () => {
    renderApp("/inbox", setUp());
    const c = await cardOf();
    expect(within(c).getByTestId("request-body")).toHaveTextContent(
      /^This session's budget was \$2\.00; the project's test fails on its work\.$/,
    );
    expect(
      within(c)
        .getAllByTestId("option-explain")
        .map((e) => e.textContent),
    ).toEqual([
      "Starts a session now with $2.00; without it, your next Start takes it in its turn.",
      "Drops it; its work is set aside unless a later task built on it.",
    ]);
  });

  it("OP-4: after a pause that got no further it asks; Continue sends the note with the choice", async () => {
    const user = userEvent.setup();
    const harness = setUp({ no_progress: true, kept_checks: { passed: ["test"], failed: [] } });
    renderApp("/inbox", harness);
    const c = await cardOf();
    expect(within(c).getByTestId("request-title")).toHaveTextContent(
      '"Build the shop" paused again without getting further',
    );
    expect(within(c).getByTestId("request-body")).toHaveTextContent(
      "This session's budget was $2.00; the project's checks pass on its work. Its last run changed no file and left the same list: continue with a note on what to do differently, or cancel it.",
    );
    expect(within(c).getAllByTestId("option-explain")[0]).toHaveTextContent(
      "Starts a session of $2.00; your note goes into its next brief.",
    );
    await user.type(within(c).getByTestId("choice-note"), "use the existing parser");
    await user.click(within(c).getByRole("button", { name: "Continue ($2.00 more)" }));
    await waitFor(() =>
      expect(postedCalls(harness, "/requests/req_pause/answer")[0]?.body).toEqual({
        version: 1,
        answer: { choice: "Continue ($2.00 more)", note: "use the existing parser" },
      }),
    );
  });
});

/**
 * l4-selftasks-check, run L4 (L4-selftasks-101; live check 4's LC-C30; the owner's answer 8: "it
 * should get a warning, but it should get done anyway"): the plan card said "about $0.08" for
 * a task whose own budget of $0.08 then left no room for its review. The daemon words the line
 * (`planTaskViews`, which the fake daemon calls as the daemon does); the card shows it under the
 * task, where it shows the other limits a task meets as planned.
 */
describe("l4-selftasks-check, run L4: the plan card warns under a task whose budget may leave too little for its review", () => {
  const withPlan = (harness: ReturnType<typeof createHarness>) => {
    harness.daemon.state.requests.unshift({
      id: "req_intake_bakery",
      projectId: "proj_atlas",
      projectName: "Atlas",
      taskId: null,
      taskTitle: null,
      sessionId: null,
      kind: "approval",
      why: 'Intake for "Atlas": 1 milestone(s), 2 task(s), 1 doc(s) and a first-session plan.',
      steps: [],
      options: ["approve", "reject"],
      blocking: true,
      risk: "medium",
      changeCard: {
        key: "intake:proj_atlas",
        project_id: "proj_atlas",
        docs_target: "workspace",
        cost_usd_micro: 0,
        applied_at: null,
        proposal: {
          plan: {
            reason: "planned from the brief",
            milestones: [
              {
                name: "The page",
                successCriteria: ["the page works"],
                targetDate: null,
                tasks: [
                  {
                    key: "readme",
                    title: "Write the README",
                    outcome: "README.md says what the page is",
                    acceptanceCriteria: ["README.md exists"],
                    priority: "high",
                    dependsOn: [],
                    specialist: "coder",
                    // $0.08, as the live model's plan set it.
                    budgetUsdMicro: 80_000,
                  },
                  {
                    key: "build",
                    title: "Build the page",
                    outcome: "index.html",
                    acceptanceCriteria: [],
                    priority: "medium",
                    dependsOn: ["readme"],
                    specialist: "coder",
                    budgetUsdMicro: 4_000_000,
                  },
                ],
              },
            ],
            tasks: [],
          },
          docs: { "README.md": "# Atlas\n" },
          firstSession: {
            summary: "The README first.",
            items: [
              { key: "readme", estimateUsdMicro: 160_000 },
              { key: "build", estimateUsdMicro: 400_000 },
            ],
          },
        },
      },
      status: "open",
      answer: null,
      createdAt: "2026-10-19T22:00:00.000Z",
      version: 1,
    });
    return harness;
  };

  it("the README task's line says its budget of $0.08 may leave too little for its review; the task with room says nothing", async () => {
    renderApp("/inbox", withPlan(createHarness()));
    const card = await screen.findByTestId("intake-card");
    await waitFor(() => expect(within(card).getAllByTestId("intake-task")).toHaveLength(2));
    expect(
      within(card)
        .getAllByTestId("intake-task")
        .map((t) => within(t).queryByTestId("intake-task-note")?.textContent ?? null),
    ).toEqual([
      // W8f-left-34: under its own row, so its title is not said again.
      "Its budget of $0.08 may leave too little for its review, which then waits for Continue.",
      null,
    ]);
  });
});

describe("l4-money-pause, run L4: a card whose review waits says the work is done (L4-money-111)", () => {
  // Live check 4: the title and the notification read '"Search MDN ..." paused at its budget of
  // $0.15' while the body said "The work is done; its review waits for room in the budget."
  const setUp = () => {
    const harness = createHarness();
    harness.daemon.state.requests.unshift({
      id: "req_review_waits",
      projectId: "proj_atlas",
      projectName: "Atlas",
      taskId: "task_3",
      taskTitle: "Decide the versioning scheme",
      sessionId: "sess_1",
      kind: "approval",
      why: '"Decide the versioning scheme" is done; its review waits for room in its budget.',
      steps: [],
      options: ["Continue ($0.04 more)", "Cancel task"],
      blocking: true,
      risk: "medium" as const,
      changeCard: {
        key: "task:budget_stop",
        task_id: "task_3",
        task_title: "Decide the versioning scheme",
        title: '"Decide the versioning scheme" is done; its review waits for room in its budget',
        run_id: "run_1",
        source: "task_budget",
        specialist: "writer",
        cap_usd_micro: 187_500,
        spent_usd_micro: 80_000,
        continue_usd_micro: 40_000,
        stopped_by: "budget",
        review_waits: true,
        done: "",
        left: [],
        applied_at: null,
      },
      status: "open",
      answer: null,
      createdAt: "2026-11-17T06:18:00.000Z",
      version: 1,
    });
    const t3 = harness.daemon.state.tasks.find((t) => t.id === "task_3");
    if (t3) t3.status = "needs_human";
    return harness;
  };

  it("the title says the work is done and its review waits, above the body; nothing says it paused at its budget", async () => {
    renderApp("/inbox", setUp());
    const card = (await screen.findAllByTestId("request")).find(
      (r) => r.getAttribute("data-request-id") === "req_review_waits",
    ) as HTMLElement;
    const title = within(card).getByTestId("request-title");
    const body = within(card).getByTestId("request-body");
    expect(title).toHaveTextContent(
      '"Decide the versioning scheme" is done; its review waits for room in its budget',
    );
    expect(body).toHaveTextContent("The work is done; its review waits for room in the budget.");
    // The title comes before the body.
    expect(title.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(card).not.toHaveTextContent(/paused at its budget/);
  });
});

describe("l4-starts-sessions, run L4: the questions card says what Send answers does now (L4-money-202)", () => {
  // Live check 4 (LC-C18, LC-C19): Send answers had no line, and Go ahead without a fixed one,
  // while a session ran and while the hands-off setting was on alike.
  const specialistCard = () => ({
    id: "req_asks",
    projectId: "proj_atlas",
    projectName: "Atlas",
    taskId: "task_1",
    taskTitle: "Index the documentation pages",
    sessionId: "sess_1",
    kind: "decision",
    why: '"Index the documentation pages": the specialist asks you',
    steps: ["Which pages count as documentation?"],
    options: ["Go ahead without", "Cancel the task"],
    blocking: true,
    risk: "low" as const,
    changeCard: {
      key: `${ANSWER_CARD_KEYS.personQuestionsPrefix}task_1`,
      task_id: "task_1",
      task_title: "Index the documentation pages",
      questions: ["Which pages count as documentation?"],
      source: "specialist",
      on_answer: "ready",
      context: "I need to know which pages to index.",
      applied_at: null,
    },
    status: "open",
    answer: null,
    createdAt: "2026-11-17T06:18:00.000Z",
    version: 1,
  });
  const setUp = (byItself: boolean) => {
    const harness = createHarness();
    harness.daemon.state.requests.unshift(specialistCard());
    const t1 = harness.daemon.state.tasks.find((t) => t.id === "task_1");
    if (t1) t1.status = "needs_human";
    if (byItself) harness.daemon.state.settingValues["start_by_itself:proj_atlas"] = true;
    return harness;
  };

  it("nothing runs: Send answers and Go ahead without each say it runs at your next Start; the press sends the answers", async () => {
    const user = userEvent.setup();
    const harness = setUp(false);
    renderApp("/inbox", harness);
    const form = await screen.findByTestId("person-questions");
    const card = form.closest('[data-testid="request"]') as HTMLElement;
    expect(within(form).getByTestId("send-answers")).toHaveTextContent("Send answers");
    expect(within(form).getByTestId("send-answers-explain")).toHaveTextContent(
      "The task goes on with your answers; it runs at your next Start.",
    );
    const without = within(card)
      .getAllByTestId("option")
      .find((o) => o.textContent === "Go ahead without");
    expect(without?.parentElement).toHaveTextContent(
      "The specialist decides and says what it assumed; it runs at your next Start.",
    );
    await user.type(within(form).getByTestId("person-answer"), "The guides and the API pages");
    await user.click(within(form).getByTestId("send-answers"));
    await waitFor(() => expect(postedCalls(harness, "/requests/req_asks/answer")).toHaveLength(1));
    expect(postedCalls(harness, "/requests/req_asks/answer")[0]?.body).toEqual({
      version: 1,
      answer: {
        answers: [
          {
            question: "Which pages count as documentation?",
            answer: "The guides and the API pages",
          },
        ],
      },
    });
  });

  it("with 'Start a session by itself' on, both say a session starts for it by itself", async () => {
    renderApp("/inbox", setUp(true));
    const form = await screen.findByTestId("person-questions");
    expect(within(form).getByTestId("send-answers-explain")).toHaveTextContent(
      "The task goes on with your answers; a session starts for it by itself.",
    );
    const card = form.closest('[data-testid="request"]') as HTMLElement;
    expect(card).toHaveTextContent(
      "The specialist decides and says what it assumed; a session starts for it by itself.",
    );
  });
});

describe("l4-starts-sessions, run L4: the crash Update offers Continue (L4-money-207)", () => {
  // Live check 4 (LC-C6): 'Your last session was interrupted when Forerunner closed. "Write a
  // two-sentence welcome note for the bakery in welcome.md" is ready again.' with only Mark read;
  // design §5's example ends with [Continue].
  const setUp = () => {
    const harness = createHarness();
    const s = harness.daemon.state.sessions[0];
    if (s) {
      s.status = "stopped";
      s.stopReason = "interrupted";
      s.projectId = "proj_atlas";
      s.endedAt = "2026-11-17T08:36:56.000Z";
      // What is left of its budget: $4.20.
      s.spent = { usdMicro: s.budgetCap.usdMicro - 4_200_000 };
    }
    const t1 = harness.daemon.state.tasks.find((t) => t.id === "task_1");
    if (t1) t1.status = "ready";
    harness.daemon.state.messages.unshift({
      id: "msg_crash",
      fromAgentId: "agent_alice",
      fromAgentName: "Alice",
      toAgentId: null,
      toHumanId: "human_1",
      projectId: "proj_atlas",
      taskId: null,
      type: "info",
      body: 'Your last session was interrupted when Forerunner closed. "Index the documentation pages" is ready again.',
      requiresAck: false,
      deliveredAt: null,
      readAt: null,
      actedAt: null,
      createdAt: "2026-11-17T08:36:56.000Z",
    });
    return { harness, sessionId: s?.id ?? "" };
  };

  it("the Update shows Continue with what it does; the press opens Start, which goes on with the interrupted session", async () => {
    const user = userEvent.setup();
    const { harness, sessionId } = setUp();
    renderApp("/inbox", harness);
    const row = (await screen.findAllByTestId("message")).find((m) =>
      m.textContent?.includes("Your last session was interrupted"),
    ) as HTMLElement;
    const button = within(row).getByTestId("message-continue");
    expect(button).toHaveTextContent("Continue");
    expect(within(row).getByTestId("message-continue-explain")).toHaveTextContent(
      "Opens Start with the rest of your last session and the $4.20 left of its budget.",
    );
    await user.click(button);
    // The press marks the Update read (the review of run L4g: it stayed unread after the press).
    await waitFor(() => expect(postedCalls(harness, "/messages/msg_crash/read")).toHaveLength(1));
    const dialog = await screen.findByTestId("start-session-dialog");
    await user.click(within(dialog).getByTestId("confirm-start-session"));
    await waitFor(() => expect(postedCalls(harness, "/sessions")).toHaveLength(1));
    const body = postedCalls(harness, "/sessions")[0]?.body;
    expect(body).toMatchObject({ projectId: "proj_atlas", continues: sessionId });
    // Untouched, it goes on with exactly what is left, which the daemon knows.
    expect(body).not.toHaveProperty("budgetUsdMicro");
  });

  it("an amount typed in Continue's Start window is sent, beside what was left of that session's budget (the walk of 2026-12-23)", async () => {
    const user = userEvent.setup();
    const { harness, sessionId } = setUp();
    renderApp("/inbox", harness);
    await user.click(await screen.findByTestId("message-continue"));
    const dialog = await screen.findByTestId("start-session-dialog");
    const budget = within(dialog).getByLabelText(/Session budget/);
    await waitFor(() => expect(budget).toHaveValue("4.20"));
    expect(dialog).toHaveTextContent("What is left of that session's budget is filled in.");
    await user.clear(budget);
    await user.type(budget, "1.50");
    expect(dialog).toHaveTextContent("$4.20 is left of that session's budget.");
    await user.click(within(dialog).getByTestId("confirm-start-session"));
    await waitFor(() => expect(postedCalls(harness, "/sessions")).toHaveLength(1));
    expect(postedCalls(harness, "/sessions")[0]?.body).toMatchObject({
      continues: sessionId,
      budgetUsdMicro: 1_500_000,
    });
  });

  it("once a later session of the project began the Update offers no Continue, only Mark read (the review of run L4g)", async () => {
    // Bench walk 7: Continue, Stop now on the continuation, and the same Continue came back with
    // all of the interrupted session's budget again.
    const { harness, sessionId } = setUp();
    const later = structuredClone(harness.daemon.state.sessions[0]);
    if (later) {
      later.id = "sess_later";
      later.stopReason = "you";
      later.startedAt = "2026-11-17T08:40:00.000Z";
      later.endedAt = "2026-11-17T08:41:00.000Z";
      harness.daemon.state.sessions.push(later);
    }
    expect(sessionId).not.toBe("sess_later");
    renderApp("/inbox", harness);
    const row = (await screen.findAllByTestId("message")).find((m) =>
      m.textContent?.includes("Your last session was interrupted"),
    ) as HTMLElement;
    expect(within(row).queryByTestId("message-continue")).toBeNull();
    expect(within(row).getByTestId("mark-read")).toHaveTextContent("Mark read");
  });

  it("with nothing ready any more the Update offers no Continue", async () => {
    const { harness } = setUp();
    for (const t of harness.daemon.state.tasks) if (t.projectId === "proj_atlas") t.status = "done";
    renderApp("/inbox", harness);
    const row = (await screen.findAllByTestId("message")).find((m) =>
      m.textContent?.includes("Your last session was interrupted"),
    ) as HTMLElement;
    expect(within(row).queryByTestId("message-continue")).toBeNull();
  });
});

describe("w8-l4-leftovers-chat, wave 8: a question card for your own task names its decision record and where it is (W8a-left-11, W8a-left-24)", () => {
  // Bench review of 2026-11-29: the card read 'No specialist works on it: your answers are
  // written to the project's decision record and the task is done.', with no file and no place,
  // while only the phone's text named them.
  const record = "docs/decisions/2026-11-29-project-decisions.md";
  const personCard = (projectId: string, projectName: string) => ({
    id: "req_person",
    projectId,
    projectName,
    taskId: "task_1",
    taskTitle: "Choose the domain",
    sessionId: null,
    kind: "decision",
    why: '"Choose the domain" needs your answers.',
    steps: ["Which domain should the site use?"],
    options: ["Cancel the task"],
    blocking: true,
    risk: "low" as const,
    changeCard: {
      key: `${ANSWER_CARD_KEYS.personQuestionsPrefix}task_1`,
      task_id: "task_1",
      task_title: "Choose the domain",
      questions: ["Which domain should the site use?"],
      source: "planned",
      on_answer: "done",
      context: null,
      decision_doc: record,
      applied_at: null,
    },
    status: "open",
    answer: null,
    createdAt: "2026-11-29T09:00:00.000Z",
    version: 1,
  });
  const bodyOf = async () => {
    const form = await screen.findByTestId("person-questions");
    const card = form.closest('[data-testid="request"]') as HTMLElement;
    return within(card).getByTestId("request-body");
  };

  it("on a repository project: the record's file, kept in the app on this computer, not in the repository", async () => {
    const harness = createHarness();
    const atlas = harness.daemon.state.projects.find((p) => p.id === "proj_atlas");
    expect(atlas?.repos).toEqual(["org/atlas"]);
    harness.daemon.state.requests.unshift(personCard("proj_atlas", "Atlas"));
    renderApp("/inbox", harness);
    expect(await bodyOf()).toHaveTextContent(
      `No specialist works on it: your answers are written to the project's decision record (${record}), kept in the app on this computer, not in the repository, and the task is done.`,
    );
  });

  it("on a project with its own folder: the record's file, nothing about where else", async () => {
    const harness = createHarness();
    const own = harness.daemon.state.projects.find((p) => (p.repos ?? []).length === 0);
    expect(own).toBeTruthy();
    harness.daemon.state.requests.unshift(personCard(own?.id ?? "", own?.name ?? ""));
    renderApp("/inbox", harness);
    const body = await bodyOf();
    expect(body).toHaveTextContent(
      `No specialist works on it: your answers are written to the project's decision record (${record}) and the task is done.`,
    );
    expect(body).not.toHaveTextContent("kept in the app");
  });
});
