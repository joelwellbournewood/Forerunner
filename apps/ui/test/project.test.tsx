import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { EventSourceLike, StreamOptions } from "../src/api/sse.ts";
import { acceptedWords } from "../src/pages/project/CostsTab.tsx";
import { milestonesFromTasks } from "../src/pages/project/PlanTab.tsx";
import { money, PROJECTS, SUMMARIES, TASKS } from "./fixtures.ts";
import { createHarness, type Harness, postedCalls, renderApp } from "./helpers.tsx";

/** An `/events` EventSource wired to the fake daemon's listeners, open at once. */
function liveEvents(harness: Harness): StreamOptions {
  const factory = (_url: string): EventSourceLike => {
    const listeners = new Map<string, Array<(ev: MessageEvent) => void>>();
    const fromDaemon = (event: string, data: unknown) => {
      for (const l of listeners.get(event) ?? []) l({ data: JSON.stringify(data) } as MessageEvent);
    };
    const es: EventSourceLike & { readyState: number } = {
      readyState: 0,
      onerror: null,
      onopen: null,
      addEventListener(type, listener) {
        listeners.set(type, [...(listeners.get(type) ?? []), listener]);
      },
      close() {
        es.readyState = 2;
        harness.daemon.state.listeners.delete(fromDaemon);
      },
    };
    harness.daemon.state.listeners.add(fromDaemon);
    queueMicrotask(() => {
      es.readyState = 1;
      es.onopen?.(new Event("open"));
    });
    return es;
  };
  return { eventSource: factory, setTimer: () => 0, clearTimer: () => {} };
}

describe("Project page", () => {
  it("opens on the Overview: the tabs are Overview, Tasks, Chat, Files and More; Last result, Next computed now, Your files (design §3.4, §6)", async () => {
    renderApp("/projects/proj_atlas");
    const summary = await screen.findByTestId("summary");
    expect(summary).toHaveTextContent("Indexed the docs and opened a PR for the search box.");
    // Next is the tasks as they are now, not the titles the last session captured.
    expect(within(summary).getByTestId("next")).toHaveTextContent(
      '"Add the search box to the header": Being reviewed',
    );
    expect(summary).not.toHaveTextContent("Review PR #12");
    // Atlas is linked to org/atlas: its files are the repository and the PRs that wait for
    // the person (ADR 0106), not this computer's copy of the default branch.
    const files = within(summary).getByTestId("your-files");
    expect(files).toHaveTextContent("On GitHub: org/atlas");
    expect(await within(files).findByTestId("pr-waiting")).toHaveTextContent(
      '"Index the documentation pages" · pull request #11',
    );
    const tabs = screen.getByTestId("project-tabs");
    const primary = within(tabs)
      .getAllByRole("link")
      .filter((l) => !l.closest("details"))
      .map((l) => l.textContent);
    expect(primary).toEqual(["Overview", "Tasks", "Chat", "Files"]);
    expect(
      within(screen.getByTestId("tab-more"))
        .getAllByRole("link")
        .map((l) => l.textContent),
    ).toEqual(["Sessions", "Plan", "Docs", "Reviews", "Costs", "Data"]);
    // The Overview's own cards: this project's open ones, each with Answer.
    expect(await screen.findAllByTestId("overview-card")).toHaveLength(2);
    expect(screen.getByTestId("read-aloud")).toBeEnabled();
    expect(screen.getByTestId("read-aloud")).toHaveTextContent("Read aloud");
  });

  it("Read aloud asks the daemon to speak the summary, shows the text being read, and Stop cancels it", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/projects/proj_atlas", harness);
    await screen.findByTestId("summary");
    await user.click(screen.getByTestId("read-aloud"));
    // The daemon's voice provider reads it (spec A.6): the button posts to the speak route
    // and the echoed text is shown while it reads.
    const text = await screen.findByTestId("read-aloud-text");
    expect(text).toHaveTextContent("Atlas is in the build stage.");
    expect(text).toHaveTextContent("One question waits for you.");
    expect(postedCalls(harness, "/projects/proj_atlas/speak")).toHaveLength(1);
    expect(screen.getByTestId("read-aloud")).toHaveTextContent("Stop reading");
    expect(screen.getByTestId("read-aloud")).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByTestId("read-aloud"));
    await waitFor(() => expect(postedCalls(harness, "/speak/speak_1/cancel")).toHaveLength(1));
    expect(screen.queryByTestId("read-aloud-text")).not.toBeInTheDocument();
    expect(screen.getByTestId("read-aloud")).toHaveTextContent("Read aloud");
  });

  it("leaving the page while it reads stops the daemon too (nobody is left to hear it)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    const view = renderApp("/projects/proj_atlas", harness);
    await screen.findByTestId("summary");
    await user.click(screen.getByTestId("read-aloud"));
    await screen.findByTestId("read-aloud-text");
    expect(postedCalls(harness, "/speak/speak_1/cancel")).toHaveLength(0);
    view.unmount();
    await waitFor(() => expect(postedCalls(harness, "/speak/speak_1/cancel")).toHaveLength(1));
  });

  it("without a voice provider the button says why (jsdom has no browser speech either)", async () => {
    const user = userEvent.setup();
    const harness = createHarness({ voiceUnavailable: true });
    renderApp("/projects/proj_atlas", harness);
    await screen.findByTestId("summary");
    await user.click(screen.getByTestId("read-aloud"));
    const notice = await screen.findByTestId("read-aloud-notice");
    expect(notice).toHaveTextContent("Voice unavailable: no TTS provider available");
    expect(screen.queryByTestId("read-aloud-text")).not.toBeInTheDocument();
    expect(screen.getByTestId("read-aloud")).toHaveTextContent("Read aloud");
  });

  it("derives milestones from the card and the tasks (the fallback without a milestones route)", () => {
    const rows = milestonesFromTasks(PROJECTS[0] as (typeof PROJECTS)[number], TASKS.slice(0, 3));
    expect(rows.map((r) => [r.id, r.tasks.length, r.done])).toEqual([
      ["ms_search", 2, 1],
      ["__none", 1, 0],
    ]);
  });

  it("shows costs by model, specialist and task with savings apart", async () => {
    renderApp("/projects/proj_atlas/costs");
    expect(await screen.findByTestId("cost-total")).toHaveTextContent("$25.00");
    expect(screen.getByTestId("cost-by-model")).toHaveTextContent("Sonnet 5.5");
    expect(screen.getByTestId("cost-by-specialist")).toHaveTextContent("tester");
    expect(screen.getByTestId("cost-by-task")).toHaveTextContent(
      "Add the search box to the header",
    );
    expect(screen.getByTestId("cost-savings")).toHaveTextContent("Savings (not spend)");
    expect(screen.getByTestId("cost-savings")).toHaveTextContent("$2.30");
    // Every list adds up to the total here, so nothing is said about rounding.
    expect(screen.queryByTestId("cost-rounded")).toBeNull();
    // The period in words (design §5), never "— → —" or an ISO time.
    expect(screen.getByTestId("cost-period")).toHaveTextContent(
      /^\d{1,2} (Sept?|Oct) to \d{1,2} Oct$/,
    );
  });

  it("fills every tab: docs, reviews and data are no longer placeholders", async () => {
    renderApp("/projects/proj_atlas/docs");
    expect(await screen.findByTestId("docs")).toBeInTheDocument();
    renderApp("/projects/proj_atlas/reviews");
    expect(await screen.findByTestId("reviews")).toBeInTheDocument();
    renderApp("/projects/proj_atlas/data");
    expect(await screen.findByTestId("data")).toBeInTheDocument();
    expect(screen.queryByTestId("placeholder")).not.toBeInTheDocument();
  });

  it("warns before a start that no task is ready and says how to give the agent work (U-009)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    // proj_beacon's only task is a draft: a session would plan nothing and end at once.
    renderApp("/projects/proj_beacon", harness);
    await screen.findByTestId("summary");
    await user.click(screen.getByTestId("start-session"));
    const dialog = await screen.findByTestId("start-session-dialog");
    const warning = await within(dialog).findByTestId("start-session-no-work");
    // Design §3.6: the reason in one sentence, the button that unblocks it, and Start refused.
    expect(warning).toHaveTextContent("Nothing can run: no task is ready.");
    expect(within(warning).getByTestId("start-session-unblock")).toHaveAttribute(
      "href",
      "/projects/proj_beacon/tasks",
    );
    expect(warning).toHaveTextContent(/Tasks tab/);
    expect(warning).toHaveTextContent(/add a task: write the README/);
    expect(within(dialog).getByTestId("confirm-start-session")).toBeDisabled();
    // U-046: no plan from a brief was asked for, so the dialog does not send the person to
    // the Inbox for one (it did, for every project).
    expect(warning).not.toHaveTextContent(/Inbox/);
  });

  it("while the agent is in another project's session, Start stays refused on a project with nothing to run; on the busy project it waits its turn (later #38)", async () => {
    // Before: any running session enabled Start ("Starts after the current session…") on a
    // project with nothing ready, and the queued start became a session that ran nothing.
    const user = userEvent.setup();
    const elsewhere = createHarness({ startOutcome: "queued", busyProjectId: "proj_atlas" });
    renderApp("/projects/proj_beacon", elsewhere);
    await screen.findByTestId("summary");
    await user.click(screen.getByTestId("start-session"));
    let dialog = await screen.findByTestId("start-session-dialog");
    expect(await within(dialog).findByTestId("start-session-no-work")).toHaveTextContent(
      "Nothing can run: no task is ready.",
    );
    expect(within(dialog).getByTestId("confirm-start-session")).toBeDisabled();
    expect(dialog).not.toHaveTextContent("Starts after the current session");
    cleanup();

    const here = createHarness({ startOutcome: "queued", busyProjectId: "proj_beacon" });
    renderApp("/projects/proj_beacon", here);
    await screen.findByTestId("summary");
    await user.click(screen.getByTestId("start-session"));
    dialog = await screen.findByTestId("start-session-dialog");
    await waitFor(() => expect(within(dialog).getByTestId("confirm-start-session")).toBeEnabled());
    expect(dialog).toHaveTextContent("Starts after the current session");
    expect(within(dialog).queryByTestId("start-session-no-work")).not.toBeInTheDocument();
  });

  describe("the plan from the brief (U-046)", () => {
    const intake = (state: "drafting" | "pending" | "failed", error: string | null = null) => ({
      projectId: "proj_beacon",
      state,
      requestId: state === "pending" ? "req_intake" : null,
      outcome: null,
      appliedAt: null,
      docs: null,
      error,
    });
    const FAILURE = "The model's reply was not a plan: no JSON object in it.";

    it("a failed intake shows on the project page with what failed, and Retry drafts it again", async () => {
      const user = userEvent.setup();
      const harness = createHarness();
      harness.daemon.state.intake.proj_beacon = intake("failed", FAILURE);
      renderApp("/projects/proj_beacon", harness);
      const banner = await screen.findByTestId("intake-banner");
      expect(banner).toHaveAttribute("data-state", "failed");
      // Design §3.3: "Planning failed: <reason in words>. [Try again]", one line (wave 2: the
      // reason stood on a line of its own under "Planning failed. Nothing was written.").
      expect(within(banner).getByTestId("intake-error")).toHaveTextContent(
        /^Planning failed: the model's reply was not a plan: no JSON object in it\.$/,
      );
      expect(banner).not.toHaveTextContent("Nothing was written");
      expect(within(banner).getByTestId("intake-retry")).toHaveTextContent("Try again");
      await user.click(within(banner).getByTestId("intake-retry"));
      await waitFor(() =>
        expect(postedCalls(harness, "/projects/proj_beacon/intake/retry")).toHaveLength(1),
      );
      await waitFor(() =>
        expect(screen.getByTestId("intake-banner")).toHaveAttribute("data-state", "drafting"),
      );
      // later #30: and how long it usually takes.
      expect(screen.getByTestId("intake-banner")).toHaveTextContent(
        "Drafting the plan from your brief… This usually takes about a minute, then it waits in your Inbox for you to approve.",
      );
      // The daemon files the plan: the page follows without a reload.
      harness.daemon.state.intake.proj_beacon = intake("pending");
      await waitFor(
        () => expect(screen.getByTestId("intake-banner")).toHaveAttribute("data-state", "pending"),
        { timeout: 6000 },
      );
      expect(screen.getByTestId("intake-banner")).toHaveTextContent(
        "Waiting for you: approve the plan.",
      );
      // U-111 (W8j-lce-plan-answer): the button says what it opens, and opens the plan's card
      // (before: "Open" to the whole Inbox).
      expect(
        within(screen.getByTestId("intake-banner")).getByRole("link", { name: "Open the plan" }),
      ).toHaveAttribute("href", "/inbox#card-req_intake");
    }, 15_000);

    // Sibling of the review of fix/progress-navigation (bench, --provider none): the banner kept
    // "Try again", which the daemon refuses (503) while no Claude credential is in force.
    it("without Claude the failed plan's button is Connect Claude, not a Try again that is refused", async () => {
      const harness = createHarness({ me: { provider: null } });
      harness.daemon.state.intake.proj_beacon = intake(
        "failed",
        "Planning from the brief needs a Claude key or subscription. Add one in the app: Settings → Accounts and keys → Open the setup assistant, then retry.",
      );
      renderApp("/projects/proj_beacon", harness);
      const banner = await screen.findByTestId("intake-banner");
      expect(banner).toHaveAttribute("data-state", "failed");
      expect(within(banner).queryByTestId("intake-retry")).toBeNull();
      expect(within(banner).getByRole("link", { name: "Connect Claude" })).toHaveAttribute(
        "href",
        "/setup",
      );
    });

    it("a rejected plan says so, and Draft a new plan drafts one again from the brief (design §3.3)", async () => {
      const user = userEvent.setup();
      const harness = createHarness();
      harness.daemon.state.intake.proj_beacon = {
        ...intake("pending"),
        state: "rejected" as never,
        outcome: "rejected",
      };
      renderApp("/projects/proj_beacon", harness);
      const banner = await screen.findByTestId("intake-banner");
      expect(banner).toHaveAttribute("data-state", "rejected");
      expect(banner).toHaveTextContent("You rejected the plan. Nothing from it was written.");
      // No request id, no time stamp (design §5).
      expect(banner).not.toHaveTextContent(/req_|T\d\d:\d\d/);
      await user.click(within(banner).getByRole("button", { name: "Draft a new plan" }));
      await waitFor(() =>
        expect(postedCalls(harness, "/projects/proj_beacon/intake/retry")).toHaveLength(1),
      );
      await waitFor(() =>
        expect(screen.getByTestId("intake-banner")).toHaveAttribute("data-state", "drafting"),
      );
    });

    it("a project without an intake shows no banner", async () => {
      renderApp("/projects/proj_atlas");
      await screen.findByTestId("summary");
      expect(screen.queryByTestId("intake-banner")).toBeNull();
    });

    for (const [state, text] of [
      ["pending", /^Nothing can run yet: the plan from your brief waits for your approval\.$/],
      ["drafting", /^Nothing can run yet: the plan from your brief is being drafted\.$/],
    ] as const) {
      it(`the Start dialog names the plan as it stands in one sentence, said once: ${state} (wave 2 handoff)`, async () => {
        const user = userEvent.setup();
        const harness = createHarness();
        harness.daemon.state.intake.proj_beacon = intake(state, null);
        renderApp("/projects/proj_beacon", harness);
        await screen.findByTestId("summary");
        await user.click(screen.getByTestId("start-session"));
        const dialog = await screen.findByTestId("start-session-dialog");
        expect(await within(dialog).findByTestId("start-session-blocked")).toHaveTextContent(text);
        // Not again in other words, and not "add a task on the Tasks tab".
        expect(within(dialog).queryByTestId("start-session-intake")).toBeNull();
        expect(dialog).not.toHaveTextContent(/Give your agent work first/);
      });
    }

    it("the Start dialog names the plan as it stands: failed", async () => {
      const user = userEvent.setup();
      const harness = createHarness();
      harness.daemon.state.intake.proj_beacon = intake("failed", FAILURE);
      renderApp("/projects/proj_beacon", harness);
      await screen.findByTestId("summary");
      await user.click(screen.getByTestId("start-session"));
      const dialog = await screen.findByTestId("start-session-dialog");
      expect(await within(dialog).findByTestId("start-session-intake")).toHaveTextContent(
        /plan from your brief could not be drafted; the project page says why/,
      );
    });

    // U-078 (the review of credential-limits): planning that met a refused key waited, but the
    // page said "Planning failed: ... [Try again]", and Try again cannot work while the key is
    // refused; the card promised the work would start by itself, and nothing restarted it.
    const waiting = (reason: "refused" | "limit") => ({
      ...intake("failed"),
      state: "waiting" as const,
      error: null,
      wait:
        reason === "refused"
          ? {
              reason,
              kind: "api_key",
              until: null,
              text: "Planning waits for a new API key: save one in Settings.",
              short: "Planning waits for a new API key",
              save: { label: "Save a new key", to: "/setup" },
            }
          : {
              reason,
              kind: "api_key",
              until: "2026-11-03T15:40:00.000Z",
              text: "Planning waits until 16:40 (your API key's limit) and starts by itself.",
              short: "Planning waits until 16:40, your API key's limit",
              save: null,
            },
    });

    it("a plan that waits for a new key says so, links to where it is saved, and offers no Try again; saving it drafts the plan (U-078)", async () => {
      const harness = createHarness();
      harness.daemon.state.intake.proj_beacon = waiting("refused");
      renderApp("/projects/proj_beacon", harness, liveEvents(harness));
      const banner = await screen.findByTestId("intake-banner");
      expect(banner).toHaveAttribute("data-state", "waiting");
      expect(within(banner).getByTestId("intake-wait")).toHaveTextContent(
        /^Planning waits for a new API key: save one in Settings\.$/,
      );
      expect(banner).not.toHaveTextContent(/failed/i);
      expect(within(banner).queryByTestId("intake-retry")).toBeNull();
      expect(within(banner).getByRole("link", { name: "Save a new key" })).toHaveAttribute(
        "href",
        "/setup",
      );
      // The setup assistant saves a new key (as the daemon's `credentialSaved`): the plan is
      // drafted by itself, and the page follows without a reload.
      const saved = await harness.client.setupAnthropic("sk-ant-api03-new");
      expect(saved.ok).toBe(true);
      await waitFor(
        () => expect(screen.getByTestId("intake-banner")).toHaveAttribute("data-state", "drafting"),
        { timeout: 6000 },
      );
    }, 15_000);

    it("a plan that waits for a usage limit says until when and that it starts by itself, with no button (U-078)", async () => {
      const harness = createHarness();
      harness.daemon.state.intake.proj_beacon = waiting("limit");
      renderApp("/projects/proj_beacon", harness);
      const banner = await screen.findByTestId("intake-banner");
      expect(banner).toHaveAttribute("data-state", "waiting");
      expect(banner).toHaveTextContent(
        "Planning waits until 16:40 (your API key's limit) and starts by itself.",
      );
      expect(within(banner).queryByRole("button")).toBeNull();
      expect(within(banner).queryByRole("link")).toBeNull();
    });

    it("the Start dialog names a plan that waits for a new key, with where to save one (U-078)", async () => {
      const user = userEvent.setup();
      const harness = createHarness();
      harness.daemon.state.intake.proj_beacon = waiting("refused");
      renderApp("/projects/proj_beacon", harness);
      await screen.findByTestId("summary");
      await user.click(screen.getByTestId("start-session"));
      const dialog = await screen.findByTestId("start-session-dialog");
      expect(await within(dialog).findByTestId("start-session-blocked")).toHaveTextContent(
        /^Nothing can run yet\. Planning waits for a new API key: save one in Settings\.$/,
      );
      expect(within(dialog).getByTestId("start-session-unblock")).toHaveTextContent(
        "Save a new key",
      );
      expect(dialog).not.toHaveTextContent(/Give your agent work first|could not be drafted/);
    });

    // R-startcred (leftovers7-web): tasks are ready, but the only key is refused.
    it("with ready tasks whose only key is refused, the Start dialog says they wait for a new key, not what the session runs", async () => {
      const user = userEvent.setup();
      const harness = createHarness();
      harness.daemon.state.credentialWaitNow.proj_atlas = {
        text: "Waits for a new API key: save one in Settings.",
        save: { label: "Save a new key", to: "/setup" },
      };
      renderApp("/projects/proj_atlas", harness);
      await screen.findByTestId("summary");
      await user.click(screen.getByTestId("start-session"));
      const dialog = await screen.findByTestId("start-session-dialog");
      // W15-78: one sentence with a subject (before: "Nothing can run yet. Waits for a new API
      // key: save one in Settings.").
      expect(await within(dialog).findByTestId("start-session-blocked")).toHaveTextContent(
        /^Nothing can run until you save a new API key in Settings\.$/,
      );
      expect(within(dialog).getByTestId("start-session-unblock")).toHaveTextContent(
        "Save a new key",
      );
      // Before: 'This session runs "..." (about $...)', and Start ended at once with the wait.
      expect(within(dialog).queryByTestId("start-session-plan")).toBeNull();
      expect(dialog).not.toHaveTextContent("This session runs");
    });
  });

  it("a task that only does not fit after the tasks before it is named as such, priced within its own budget (live walk 2, B3)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    const tasks = harness.daemon.state.tasks;
    const ready = tasks.find((t) => t.id === "task_3");
    if (!ready) throw new Error("fixture changed");
    // The default session's work budget is $4.00. Two tasks of about $2.49 each (their
    // review part included, d1116-budget-all; before: 2.40): the first runs, the second does not
    // fit after it although it is smaller than the budget.
    ready.estimate = money(2_400_000);
    tasks.push({
      ...ready,
      id: "task_about",
      title: "About page",
      estimate: money(2_400_000),
      priority: "low",
    });
    // A task whose own budget ($0.80) is below its estimate costs at most its budget.
    tasks.push({
      ...ready,
      id: "task_small",
      title: "Contact page",
      estimate: money(8_000_000),
      budget: money(800_000),
      priority: "low",
    });
    renderApp("/projects/proj_atlas", harness);
    await screen.findByTestId("summary");
    await user.click(screen.getByTestId("start-session"));
    const dialog = await screen.findByTestId("start-session-dialog");
    // later #48: "Contact page" is ready now ("and 1 more"), not one that becomes ready.
    expect(await within(dialog).findByTestId("start-session-plan")).toHaveTextContent(
      'This session runs "Decide the versioning scheme" (about $2.49) and 1 more (about $0.80).',
    );
    const left = within(dialog).getByTestId("start-session-over-budget");
    // C-45: only "Decide" runs before "About page"; "Contact page" runs after it.
    expect(left).toHaveTextContent(
      '"About page" (about $2.49) may be left for next time: the tasks that run first take about $2.49 of this session\'s work budget of $4.00 (the budget less a fifth kept for reviews). Give the session a larger budget to be sure it runs.',
    );
    // Not the old sentence, which said 2.40 (now 2.49) is more than 4.00.
    expect(left).not.toHaveTextContent("more than this session's work budget");
  });

  it("warns when ready tasks exist but none can run: what each waits on, what the budget leaves out (U-040)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    const tasks = harness.daemon.state.tasks;
    const ready = tasks.find((t) => t.id === "task_3");
    if (!ready) throw new Error("fixture changed");
    // The one ready task of proj_atlas is larger than the default session's work budget.
    ready.estimate = money(8_000_000);
    tasks.push(
      { ...ready, id: "task_old", title: "Try the old approach", status: "cancelled" },
      {
        ...ready,
        id: "task_follow",
        title: "Write the migration guide",
        estimate: money(0),
        dependsOn: ["task_old"],
      },
    );
    renderApp("/projects/proj_atlas", harness);
    await screen.findByTestId("summary");
    await user.click(screen.getByTestId("start-session"));
    const dialog = await screen.findByTestId("start-session-dialog");
    // d1109-oversize-start (D4): the task larger than the work budget runs anyway, with the
    // warning, so Start is on (before: "Nothing can run: ..." with Start off and the larger task
    // told to shrink). The stuck task is still named, in the same note.
    const warning = await within(dialog).findByTestId("start-session-oversized-note");
    expect(within(dialog).queryByTestId("start-session-cannot-run")).toBeNull();
    expect(within(dialog).queryByTestId("start-session-no-work")).toBeNull();
    expect(within(dialog).getByTestId("start-session-plan")).toHaveTextContent(
      'This session works on "Decide the versioning scheme" until its work budget is used.',
    );
    expect(within(warning).getByTestId("start-session-oversized")).toHaveTextContent(
      // d1116-budget-all (BA-10): with its review part (before: 8.00).
      '"Decide the versioning scheme" needs about $8.09, more than this session\'s work budget of $4.00: it works until that budget is used, keeps its work, and asks you to continue.',
    );
    expect(within(dialog).getByTestId("confirm-start-session")).toBeEnabled();
    // later #69: the state in words, not "(cancelled)".
    expect(within(warning).getByTestId("start-session-waiting")).toHaveTextContent(
      '"Write the migration guide" waits on "Try the old approach", which was cancelled, so it cannot run. Change what it waits for on the Tasks tab.',
    );
    expect(within(warning).queryByTestId("start-session-over-budget")).toBeNull();
    // The real default is filled in (design §3.6), not hidden behind "leave empty".
    const budget = within(dialog).getByLabelText(/Session budget/);
    expect(budget).toHaveValue("5.00");
    // A larger budget lets the large task in: the dialog says what runs; the stuck one is named.
    await user.clear(budget);
    await user.type(budget, "20");
    await waitFor(() =>
      expect(within(dialog).queryByTestId("start-session-oversized-note")).toBeNull(),
    );
    expect(within(dialog).queryByTestId("start-session-cannot-run")).toBeNull();
    expect(within(dialog).getByTestId("start-session-plan")).toHaveTextContent(
      'This session runs "Decide the versioning scheme" (about $8.09).',
    );
    const blockers = within(dialog).getByTestId("start-session-blockers");
    expect(blockers).toHaveTextContent(
      '"Write the migration guide" waits on "Try the old approach"',
    );
    expect(within(blockers).queryByTestId("start-session-over-budget")).toBeNull();
    // 0, a negative amount and more than is left this month are refused in words.
    for (const [typed, said] of [
      // W15B-16 (w15-words): amounts with their two decimals.
      ["0", "The budget must be more than $0.00."],
      ["-5", "The budget must be more than $0.00."],
      // w8g-start-money (W8f-left-30): the daemon's words, with what to do.
      [
        "1000000",
        "That is more than what is left of your monthly cap ($120.00). Give the session less, or raise the cap in Settings.",
      ],
    ] as const) {
      await user.clear(budget);
      await user.type(budget, typed);
      expect(within(dialog).getByTestId("start-session-budget-error")).toHaveTextContent(said);
      expect(within(dialog).getByTestId("confirm-start-session")).toBeDisabled();
    }
  });

  it("says a start is queued instead of opening a session that does not exist yet (U-003)", async () => {
    const user = userEvent.setup();
    const harness = createHarness({ startOutcome: "queued" });
    renderApp("/projects/proj_atlas", harness);
    await screen.findByTestId("summary");
    await user.click(screen.getByTestId("start-session"));
    const dialog = await screen.findByTestId("start-session-dialog");
    await waitFor(() => expect(within(dialog).getByTestId("confirm-start-session")).toBeEnabled());
    await user.click(within(dialog).getByTestId("confirm-start-session"));
    expect(await within(dialog).findByTestId("start-session-notice")).toHaveTextContent(
      /Queued: your agent is in another session/,
    );
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByTestId("session-header")).not.toBeInTheDocument();
  });

  it("a second queued start says how many wait before it, since waiting starts run in order (U-043)", async () => {
    const user = userEvent.setup();
    const harness = createHarness({ startOutcome: "queued" });
    renderApp("/projects/proj_atlas", harness);
    await screen.findByTestId("summary");
    await user.click(screen.getByTestId("start-session"));
    const dialog = await screen.findByTestId("start-session-dialog");
    await waitFor(() => expect(within(dialog).getByTestId("confirm-start-session")).toBeEnabled());
    await user.click(within(dialog).getByTestId("confirm-start-session"));
    expect(await within(dialog).findByTestId("start-session-notice")).toHaveTextContent(
      "Queued: your agent is in another session. This one starts when that one ends.",
    );
    // P7-16: after a start the dialog has no second Start; a second start opens it again.
    expect(within(dialog).queryByTestId("confirm-start-session")).toBeNull();
    await user.click(within(dialog).getByText("Close"));
    await user.click(screen.getByTestId("start-session"));
    const again = await screen.findByTestId("start-session-dialog");
    await waitFor(() => expect(within(again).getByTestId("confirm-start-session")).toBeEnabled());
    await user.click(within(again).getByTestId("confirm-start-session"));
    await waitFor(() =>
      expect(within(again).getByTestId("start-session-notice")).toHaveTextContent(
        "Queued: your agent is in another session, and 1 other start waits before this one; they run one after the other, in order. This one starts after them.",
      ),
    );
    expect(postedCalls(harness, "/sessions")).toHaveLength(2);
  });

  it("starts a session from the dialog, stays where it was, and the session can be opened from there (design §3.6)", async () => {
    const user = userEvent.setup();
    const harness = createHarness({ eventDelayMs: 10 });
    renderApp("/projects/proj_atlas", harness);
    await screen.findByTestId("summary");
    await user.click(screen.getByTestId("start-session"));
    const dialog = await screen.findByTestId("start-session-dialog");
    await waitFor(() => expect(within(dialog).getByTestId("confirm-start-session")).toBeEnabled());
    // proj_atlas has a ready task: no warning.
    expect(within(dialog).queryByTestId("start-session-no-work")).not.toBeInTheDocument();
    // It says what will run before anything starts.
    expect(within(dialog).getByTestId("start-session-plan")).toHaveTextContent(
      /^This session runs "Decide the versioning scheme"/,
    );
    const budget = within(dialog).getByLabelText(/Session budget/);
    await user.clear(budget);
    await user.type(budget, "4");
    await user.type(within(dialog).getByLabelText(/Note for this session/), "try the plan");
    await user.click(within(dialog).getByTestId("confirm-start-session"));
    await waitFor(() => expect(postedCalls(harness, "/sessions")).toHaveLength(1));
    // The note travels as the session's note (it reaches every brief), the budget in dollars as
    // typed (w8j-start-truth, W8j-chf-queuedstart: before, turned into another currency at the press).
    expect(postedCalls(harness, "/sessions")[0]?.body).toEqual({
      agentId: "agent_alice",
      projectId: "proj_atlas",
      trigger: "manual",
      budgetUsdMicro: 4_000_000,
      note: "try the plan",
    });
    // The person stays on the project page; the dialog says it started and links the session.
    expect(await within(dialog).findByTestId("start-session-notice")).toHaveTextContent(
      "Started: the session works until nothing more can run, the budget is used, or you stop it.",
    );
    // Said once: not also "Starts after the current session" about the session it just began.
    await waitFor(() => expect(within(dialog).queryByTestId("start-session-explain")).toBeNull());
    expect(dialog).not.toHaveTextContent("Starts after the current session");
    expect(screen.queryByTestId("session-header")).not.toBeInTheDocument();
    await user.click(within(dialog).getByTestId("start-session-open"));
    const header = await screen.findByTestId("session-header");
    // Design §3.7: named by its project and when it began, never its id.
    expect(header).toHaveTextContent(/Atlas · session at /);
    expect(header).not.toHaveTextContent(/sess_/);
    // The first event arrives over SSE after the session page mounts; CI runners have needed more than 4 s.
    await waitFor(() => expect(screen.getAllByTestId("event-row").length).toBeGreaterThan(0), {
      timeout: 15_000,
    });
  });
});

/**
 * leftovers7-tailrun, wave 13 (TR-2): looking at the Start check records nothing, so a reset no
 * Start kept a wait for says what Start does, and Start stays pressable: the Start is kept for the
 * reset and starts once then (d1109-starts-engine S-10, "Start at 09:30").
 */
describe("leftovers7-tailrun, wave 13: Start keeps a credential wait, looking does not (TR-2)", () => {
  it("the dialog says what Start does and Start sends the start", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    harness.daemon.state.credentialWaitNow.proj_atlas = {
      // W15-65: the daemon's words (before: "... Press Start and it runs then.").
      text: "Nothing can run until 09:30 (your API key's limit). Press Start at 09:30 and the work starts then.",
      save: null,
      startable: true,
    };
    renderApp("/projects/proj_atlas", harness);
    await screen.findByTestId("summary");
    await user.click(screen.getByTestId("start-session"));
    const dialog = await screen.findByTestId("start-session-dialog");
    expect(await within(dialog).findByTestId("start-session-blocked")).toHaveTextContent(
      /^Nothing can run until 09:30 \(your API key's limit\)\. Press Start at 09:30 and the work starts then\.$/,
    );
    expect(within(dialog).queryByTestId("start-session-plan")).toBeNull();
    // Before: Start was off whenever the check named a wait, so nothing kept it and the work
    // never started by itself.
    const start = within(dialog).getByTestId("confirm-start-session");
    await waitFor(() => expect(start).toBeEnabled());
    // d1109-starts-engine S-10 (ADR 0118): the button says when the start runs, and the Start is
    // kept for the reset (no session now); the notice says when, in the daemon's words.
    expect(start).toHaveTextContent(/^Start at 09:30$/);
    await user.click(start);
    await waitFor(() => expect(postedCalls(harness, "/sessions")).toHaveLength(1));
    expect(postedCalls(harness, "/sessions")[0]?.body).toMatchObject({
      projectId: "proj_atlas",
      trigger: "manual",
    });
    expect(await within(dialog).findByTestId("start-session-notice")).toHaveTextContent(
      /^A session of Atlas starts at 09:30\.\s*$/,
    );
    expect(within(dialog).queryByTestId("start-session-open")).toBeNull();
  });

  it("a wait already kept says the person's session goes on, and Start stays off", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    harness.daemon.state.credentialWaitNow.proj_atlas = {
      text: "Waits until 09:30 (your API key's limit); then your session goes on.",
      save: null,
    };
    renderApp("/projects/proj_atlas", harness);
    await screen.findByTestId("summary");
    await user.click(screen.getByTestId("start-session"));
    const dialog = await screen.findByTestId("start-session-dialog");
    // W15-78: one sentence with a subject (before: "Nothing can run yet. Waits until 09:30 ...
    // and starts by itself.").
    expect(await within(dialog).findByTestId("start-session-blocked")).toHaveTextContent(
      /^Nothing can run until 09:30 \(your API key's limit\); then your session goes on\.$/,
    );
    expect(within(dialog).getByTestId("confirm-start-session")).toBeDisabled();
  });

  // d1109-starts-engine S-10 (ADR 0118): the person's session that waits to go on can be
  // cancelled from the Start dialog; its tasks then wait for the next Start.
  it("the person's session waiting to go on offers Cancel the wait; after it the work waits for the next Start", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    harness.daemon.state.credentialWaitNow.proj_atlas = {
      text: "Waits until 09:30 (your API key's limit); then your session goes on.",
      save: null,
      kept: true,
    };
    renderApp("/projects/proj_atlas", harness);
    await screen.findByTestId("summary");
    await user.click(screen.getByTestId("start-session"));
    const dialog = await screen.findByTestId("start-session-dialog");
    await user.click(await within(dialog).findByTestId("start-session-cancel-wait"));
    expect(await within(dialog).findByTestId("start-session-wait-cancelled")).toHaveTextContent(
      "Cancelled: nothing goes on by itself; its tasks run at your next Start.",
    );
    expect(postedCalls(harness, "/projects/proj_atlas/continuation/cancel")).toHaveLength(1);
    await waitFor(() =>
      expect(within(dialog).getByTestId("start-session-blocked")).toHaveTextContent(
        "Nothing can run until 09:30 (your API key's limit); then it runs at your next Start.",
      ),
    );
    expect(within(dialog).queryByTestId("start-session-cancel-wait")).toBeNull();
  });
});

/**
 * leftovers7-tailrun, wave 13 (TR-12): while the agent drafts a plan (a New project's brief),
 * the Start dialog said "This session runs ..." as if it started at once (the check's `busy` did
 * not count the planning call's hold), and after Start "Queued: your agent is in another
 * session", while the person sees "Drafting the plan", not a session.
 */
describe("leftovers7-tailrun, wave 13: Start while a plan is drafted (TR-12)", () => {
  it("the dialog says the plan is being drafted, and after Start that this one starts when it is ready", async () => {
    const user = userEvent.setup();
    const harness = createHarness({ startOutcome: "queued", agentPlanning: true });
    renderApp("/projects/proj_atlas", harness);
    await screen.findByTestId("summary");
    await user.click(screen.getByTestId("start-session"));
    const dialog = await screen.findByTestId("start-session-dialog");
    expect(await within(dialog).findByTestId("start-session-plan")).toHaveTextContent(
      // W15-39 (w15-words): the plan, not "it" (before: "starts once it is ready").
      /^Your agent is drafting a plan; this session starts once the plan is ready\.$/,
    );
    // Before: 'This session runs "..." (about $...)' and "Starts after the current session".
    expect(dialog).not.toHaveTextContent("This session runs");
    expect(dialog).not.toHaveTextContent("Starts after the current session");
    await user.click(within(dialog).getByTestId("confirm-start-session"));
    expect(await within(dialog).findByTestId("start-session-notice")).toHaveTextContent(
      "Queued: your agent is drafting a plan. This one starts when the plan is ready.",
    );
    expect(dialog).not.toHaveTextContent("your agent is in another session");
  });
});

/**
 * w15-tail, wave 15 run B (W15B-02): a removed project (its creation undone) still offered Start
 * session and Create a repository on its page (from an old notification or a bookmark), and the
 * start went through and spent.
 */
describe("w15-tail, wave 15 run B: a removed project's page (W15B-02)", () => {
  it("says the project was removed and offers no Start session, no Create a repository and no status button; a start sent anyway is refused in one sentence", async () => {
    const harness = createHarness();
    const beacon = harness.daemon.state.projects.find((p) => p.id === "proj_beacon");
    if (!beacon) throw new Error("no proj_beacon fixture");
    // As GET /projects/:id answers it after the creation's Undo (W15-36).
    beacon.status = "archived";
    beacon.name = "Beacon (removed)";
    renderApp("/projects/proj_beacon", harness);
    expect(await screen.findByTestId("project-removed")).toHaveTextContent(
      /^This project was removed\.$/,
    );
    const header = screen.getByTestId("project-header");
    expect(within(header).queryByTestId("start-session")).toBeNull();
    expect(within(header).queryByTestId("create-repo")).toBeNull();
    expect(within(header).queryByTestId("project-status")).toBeNull();
    expect(within(header).queryByRole("button")).toBeNull();
    // What the daemon answers a start on it from any client (the fake as the real one).
    await expect(
      harness.client.startSession({ agentId: "agent_alice", projectId: "proj_beacon" }),
    ).rejects.toThrow('The project "Beacon" was removed, so nothing of it runs.');
  });
});

/**
 * l3-money-screens, run L3 (live check 3's L3-run-13): Costs of a project whose only spend was
 * planning read "Savings (not spend) / Context compression / $0.00 · 0 tokens" (design §5
 * rule 5: no zero counts). A line that saved nothing is left out, and so is the box when both did.
 */
describe("l3-money-screens, run L3", () => {
  it("L3-run-13: a Savings line that saved nothing is left out; the other stays with its amount and tokens", async () => {
    const harness = createHarness();
    const atlas = harness.daemon.state.costs.proj_atlas;
    if (!atlas) throw new Error("no costs for proj_atlas");
    // Nothing compressed; the prompt cache saved some.
    atlas.savings = {
      compressionTokens: 0,
      compression: money(0),
      cacheTokens: 1_200_000,
      cache: money(2_304_000),
    };
    renderApp("/projects/proj_atlas/costs", harness);
    const savings = await screen.findByTestId("cost-savings");
    expect(savings).toHaveTextContent("Savings (not spend)");
    expect(savings).toHaveTextContent("Prompt cache");
    expect(within(savings).getByTestId("cost-savings-cache")).toHaveTextContent(
      "$2.30 · 1,200,000 tokens",
    );
    expect(savings).not.toHaveTextContent("Context compression");
    expect(savings.textContent).not.toMatch(/\b0 tokens/);
    expect(savings.textContent).not.toContain("$0.00");
  });

  it("L3-run-13: a project that saved nothing (only planning ran) shows no Savings box", async () => {
    const harness = createHarness();
    const atlas = harness.daemon.state.costs.proj_atlas;
    if (!atlas) throw new Error("no costs for proj_atlas");
    atlas.savings = {
      compressionTokens: 0,
      compression: money(0),
      cacheTokens: 0,
      cache: money(0),
    };
    renderApp("/projects/proj_atlas/costs", harness);
    expect(await screen.findByTestId("cost-total")).toHaveTextContent("$25.00");
    expect(screen.queryByTestId("cost-savings")).toBeNull();
    expect(screen.getByTestId("costs")).not.toHaveTextContent("Savings");
    expect(screen.getByTestId("costs").textContent).not.toMatch(/\b0 tokens/);
  });

  it("L3-run-13: tokens read from the prompt cache that no price covers say the tokens, never '$0.00' beside them", async () => {
    const harness = createHarness();
    const atlas = harness.daemon.state.costs.proj_atlas;
    if (!atlas) throw new Error("no costs for proj_atlas");
    atlas.savings = {
      compressionTokens: 0,
      compression: money(0),
      cacheTokens: 63_793,
      cache: money(0),
    };
    renderApp("/projects/proj_atlas/costs", harness);
    const line = await screen.findByTestId("cost-savings-cache");
    expect(line).toHaveTextContent(/^63,793 tokens$/);
    expect(screen.getByTestId("cost-savings").textContent).not.toContain("$0.00");
    expect(screen.queryByTestId("cost-savings-compression")).toBeNull();
  });
});

/**
 * l4-chat-answers, run L4 (live check 4, L4-creds-8 / L4-chat-103): after Cancel on a session
 * waiting to go on, the Overview's Last result kept "...; then your session goes on." until the
 * page was reloaded: it read the summary again only when the status line or the progress
 * changed, and with a card open the status line stayed "Waiting for you".
 */
describe("l4-chat-answers, run L4: Last result after Cancel (L4-chat-103)", () => {
  it("Cancel on the waiting session: Last result reads '...; then it runs at your next Start.' with no remount", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    const atlas = SUMMARIES.proj_atlas;
    if (!atlas?.lastSession) throw new Error("fixture changed");
    const was = atlas.lastSession.summary;
    atlas.lastSession.summary =
      "Waits until 09:30 (your API key's limit); then your session goes on.";
    try {
      harness.daemon.state.credentialWaitNow.proj_atlas = {
        text: "Waits until 09:30 (your API key's limit); then your session goes on.",
        save: null,
        kept: true,
      };
      harness.daemon.state.runningExtra = [
        {
          key: "wait:proj_atlas",
          sessionId: "sess_1",
          projectId: "proj_atlas",
          projectName: "Atlas",
          state: "waiting",
          what: "waiting until 09:30, then it goes on",
          text: "Atlas · waiting until 09:30, then it goes on",
          since: new Date().toISOString(),
          stop: [],
          cancel: true,
          nextProject: null,
          explain: null,
        },
      ];
      renderApp("/projects/proj_atlas", harness);
      // w8i-words-nc (W8e-left-67, one place per fact): while Working now says the wait, the Last
      // result points to it (before: "Waits until 09:30 (your API key's limit); then your session
      // goes on." here too).
      expect(await screen.findByTestId("last-result")).toHaveTextContent(
        "It waits to go on (see Working now).",
      );
      const status = (await screen.findByTestId("project-status")).textContent;
      const section = await screen.findByTestId("overview-working");
      await user.click(within(section).getByTestId("run-cancel"));
      await waitFor(() =>
        expect(postedCalls(harness, "/projects/proj_atlas/continuation/cancel")).toHaveLength(1),
      );
      await waitFor(() =>
        expect(screen.getByTestId("last-result")).toHaveTextContent(
          "Waits until 09:30 (your API key's limit); then it runs at your next Start.",
        ),
      );
      expect(screen.getByTestId("last-result")).not.toHaveTextContent("then your session goes on");
      // The status line did not change: the reload came from the run entry going away.
      expect(screen.getByTestId("project-status").textContent).toBe(status);
    } finally {
      atlas.lastSession.summary = was;
    }
  });
});

describe("l4-github-merge, run L4", () => {
  it("L4-money-301: By task, By specialist and By model read accepted against tries: a run that paused and was continued is one try (1 / 1), as the daemon gives it", async () => {
    // fixup-l4-github-merge: the fake daemon's own Costs answer, as the real one gives it (no
    // bucket written by the test). "Write the members guide" paused once and a second run
    // continued it; the critic's one review accepted it: 2 runs, 1 try, 1 accepted.
    renderApp("/projects/proj_atlas/costs");
    const cellsOf = (row: HTMLElement) =>
      within(row.closest("tr") as HTMLElement)
        .getAllByRole("cell")
        .map((c) => c.textContent);
    const byTask = await screen.findByTestId("cost-by-task");
    // Before: "1 / 2 (50%)", a paused run read as a try the critic did not accept.
    expect(cellsOf(within(byTask).getByText("Write the members guide"))).toEqual(
      expect.arrayContaining(["2", "1 / 1 (100%)"]),
    );
    expect(cellsOf(within(byTask).getByText("Add the search box to the header"))).toEqual(
      expect.arrayContaining(["2", "0 / 2 (0%)"]),
    );
    // The coder's and the model's runs are one more than their tries: read against the tries.
    const bySpecialist = screen.getByTestId("cost-by-specialist");
    expect(cellsOf(within(bySpecialist).getByText("coder"))).toEqual(
      expect.arrayContaining(["7", "5 / 6 (83%)"]),
    );
    const byModel = screen.getByTestId("cost-by-model");
    expect(cellsOf(within(byModel).getByText("Sonnet 5.5"))).toEqual(
      expect.arrayContaining(["10", "7 / 9 (78%)"]),
    );
    // A bucket the critic does not judge has no figure.
    expect(cellsOf(within(byModel).getByText("Haiku 5.5"))).toEqual(
      expect.arrayContaining(["21", "—"]),
    );
    expect(
      screen.getAllByTitle("Accepted by the critic / tries; a run paused and continued is one try")
        .length,
    ).toBeGreaterThan(0);
  });
});

describe("Costs, to the cent", () => {
  const bucket = (label: string, usdMicro: number) => ({
    key: label,
    label,
    cost: { usdMicro },
    runs: 1,
    accepted: null,
  });
  it("eight tasks of $0.0214 read $0.02 each and $0.17 in all, and the page says why", async () => {
    const harness = createHarness();
    harness.client.costs = async () => ({
      ...(await createHarness().client.costs({ projectId: "proj_atlas" })),
      totals: { usdMicro: 171_200 },
      byModel: [bucket("m", 171_200)],
      bySpecialist: [bucket("s", 171_200)],
      byTask: Array.from({ length: 8 }, (_, i) => bucket(`Page ${i}`, 21_400)),
    });
    renderApp("/projects/proj_atlas/costs", harness);
    expect(await screen.findByTestId("cost-total")).toHaveTextContent("$0.17");
    expect(within(screen.getByTestId("cost-by-task")).getAllByText("$0.02")).toHaveLength(8);
    expect(screen.getByTestId("cost-rounded")).toHaveTextContent(
      "Each figure is rounded to the cent, so a list can differ from the total by a few cents.",
    );
  });
});

describe("w8-github-feed, wave 8", () => {
  it("W8b-left-23: a paused run no run continued yet reads '1 waiting to go on' on Costs, never '0 / 1 (0%)', as the daemon counts it", async () => {
    renderApp("/projects/proj_atlas/costs");
    const byTask = await screen.findByTestId("cost-by-task");
    const cells = within(
      within(byTask).getByText("Write the FAQ page").closest("tr") as HTMLElement,
    )
      .getAllByRole("cell")
      .map((c) => c.textContent);
    // Before: "0 / 1 (0%)" (tries read as runs) or "0 / 0 (0%)". Its cost, $0.096, reads
    // to the nearest cent.
    expect(cells).toEqual(["Write the FAQ page", "1", "1 waiting to go on", "—", "$0.10"]);
    // A bucket with tries and a try in progress says both.
    expect(
      acceptedWords({
        key: "coder",
        label: "the coder",
        cost: { usdMicro: 1 },
        runs: 4,
        accepted: 2,
        tries: 3,
        waiting: 1,
      }),
    ).toBe("2 / 3 (67%), 1 waiting to go on");
  });
});

/**
 * l4-starts-carried, run L4 (the review's blocking 1 and 2, L4g-left-1 on screen): with a task
 * paused at the project's budget, the Start dialog said the limit and Open Settings, then "Give
 * your agent work first: add a task ..." under it (the work exists; only the limit holds it), and
 * its waiting list said '"B" waits on "A", which needs your answer ... Answer it in the Inbox'
 * for a dependency paused at the budget and for one the person paused (no card asks).
 */
describe("l4-starts-carried, run L4", () => {
  const atBudget = (taskId: string, title: string) => ({
    id: `req_${taskId}`,
    projectId: "proj_atlas",
    projectName: "Atlas",
    taskId,
    taskTitle: title,
    sessionId: "sess_1",
    kind: "approval",
    why: `"${title}" paused at the project's budget of $0.06.`,
    steps: [],
    options: ["Cancel task"],
    blocking: true,
    risk: "medium" as const,
    changeCard: {
      key: "task:budget_stop",
      task_id: taskId,
      task_title: title,
      title: `"${title}" paused at the project's budget of $0.06`,
      run_id: "run_1",
      source: "project",
      specialist: "coder",
      cap_usd_micro: 75_000,
      spent_usd_micro: 75_000,
      stopped_by: "budget",
      done: "Half of it.",
      left: ["The rest"],
      no_progress: false,
      applied_at: null,
    },
    status: "open",
    answer: null,
    createdAt: "2026-11-10T09:00:00.000Z",
    version: 1,
  });
  /** The project's one ready task paused at the project's budget, with its card. */
  const pausedAtBudget = (harness: Harness) => {
    const t = harness.daemon.state.tasks.find((x) => x.id === "task_3");
    if (!t) throw new Error("fixture changed");
    t.status = "needs_human";
    harness.daemon.state.requests.unshift(atBudget(t.id, t.title) as never);
    // w8i-fake-drift (W8f-left-39): the project's budget is still the one the card names
    // ($0.06), as the daemon would have it; the fake now wakes a task whose limit was raised above
    // its card's, as the daemon's start check does.
    const atlas = harness.daemon.state.projects.find((p) => p.id === "proj_atlas");
    if (atlas) atlas.budget = { usdMicro: 60_000 };
    return t;
  };
  const openStart = async (harness: Harness) => {
    const user = userEvent.setup();
    renderApp("/projects/proj_atlas", harness);
    await screen.findByTestId("summary");
    await user.click(screen.getByTestId("start-session"));
    return screen.findByTestId("start-session-dialog");
  };

  it("L4g-left-1 (fixup): a task paused at the project's budget: the limit and Open Settings, never 'Give your agent work first'", async () => {
    const harness = createHarness();
    pausedAtBudget(harness);
    const dialog = await openStart(harness);
    const box = await within(dialog).findByTestId("start-session-cannot-run");
    expect(within(box).getByTestId("start-session-blocked")).toHaveTextContent(
      /^Nothing can run: "Decide the versioning scheme" paused at the project's budget of \$0\.06; raise it in Settings\.$/,
    );
    expect(within(box).getByTestId("start-session-unblock")).toHaveTextContent("Open Settings");
    expect(within(box).getByTestId("start-session-unblock")).toHaveAttribute(
      "href",
      "/settings#other-settings",
    );
    expect(within(dialog).queryByTestId("start-session-no-work")).toBeNull();
    expect(dialog).not.toHaveTextContent("Give your agent work first");
    expect(within(dialog).getByTestId("confirm-start-session")).toBeDisabled();
  });

  it("L4g-left-1 (fixup): the waiting list says what holds each dependency: the limit, your pause, a pause; 'needs your answer' only when a card asks", async () => {
    const harness = createHarness();
    const motto = pausedAtBudget(harness);
    const tasks = harness.daemon.state.tasks;
    const base = { ...motto, status: "ready" as const, estimate: money(80_000), dependsOn: [] };
    tasks.push(
      { ...base, id: "task_rules", title: "Write the club rules", dependsOn: [motto.id] },
      { ...base, id: "task_song", title: "Write the club song", status: "needs_human" },
      { ...base, id: "task_sing", title: "Sing the club song", dependsOn: ["task_song"] },
      { ...base, id: "task_flag", title: "Draw the club flag", status: "needs_human" },
      { ...base, id: "task_wave", title: "Wave the club flag", dependsOn: ["task_flag"] },
    );
    harness.daemon.state.taskMeta.pausedByPerson.add("task_song");
    const dialog = await openStart(harness);
    await within(dialog).findByTestId("start-session-cannot-run");
    expect(
      within(dialog)
        .getAllByTestId("start-session-waiting")
        .map((l) => l.textContent),
    ).toEqual([
      // w8g-start-money (W8f-left-31): the waiter the box's sentence names gets only what to do.
      "Raise the project's budget in Settings, or change what it waits for on the Tasks tab.",
      '"Sing the club song" waits on "Write the club song", which you paused, so it cannot run. Resume "Write the club song", or change what it waits for on the Tasks tab.',
      '"Wave the club flag" waits on "Draw the club flag", which is paused, so it cannot run. Resume "Draw the club flag", or change what it waits for on the Tasks tab.',
    ]);
    expect(dialog).not.toHaveTextContent("needs your answer");
    expect(dialog).not.toHaveTextContent("Give your agent work first");
    // A dependency whose card asks still needs the person's answer, in the Inbox.
    cleanup();
    const asks = createHarness();
    const logo = pausedAtBudget(asks);
    const card = asks.daemon.state.requests[0] as { changeCard?: Record<string, unknown> };
    if (!card?.changeCard) throw new Error("fixture changed");
    card.changeCard = { ...card.changeCard, source: "task_budget" };
    asks.daemon.state.tasks.push({
      ...logo,
      id: "task_print",
      title: "Print the club logo",
      status: "ready",
      dependsOn: [logo.id],
    });
    const again = await openStart(asks);
    expect(await within(again).findByTestId("start-session-waiting")).toHaveTextContent(
      /^"Print the club logo" waits on "Decide the versioning scheme", which needs your answer, so it cannot run\. Answer it in the Inbox, or change what it waits for on the Tasks tab\.$/,
    );
  });
});

/**
 * w8-feed-tail, wave 8 (W8d-left-8: W8a-left-8 and W8b-left-21's boundary cases): the project
 * header in the daemon's words (the fake daemon's `projectStatusLine` with its listing's docs
 * count, as the daemon's `docsWaiting`): the plan's docs pull request counts with the tasks', and
 * a task paused at the project's budget says the limit with Open Settings (exact text).
 */
describe("w8-feed-tail, wave 8: the project header's counts and holds (W8d-left-8)", () => {
  it("'Done: all 3 tasks. The docs pull request waits for you to merge.' names the plan's docs pull request that waits for the person's Merge (W8h-wf6-prcount: said apart from the tasks' pull requests)", async () => {
    const harness = createHarness();
    // Only this case's cards hold the project (the fixtures' open questions are dropped).
    harness.daemon.state.requests = harness.daemon.state.requests.filter(
      (r) => r.projectId !== "proj_atlas",
    );
    for (const t of harness.daemon.state.tasks.filter((x) => x.projectId === "proj_atlas")) {
      t.status = "done";
    }
    harness.daemon.state.pullRequests.proj_atlas = {
      waiting: [
        {
          kind: "docs",
          taskId: null,
          title: "The project's standard docs",
          number: 5,
          url: "https://example.test/org/atlas/pull/5",
          branch: "fr/docs-scaffold-atlas",
          review: null,
          merge: { state: "ready", canMerge: true, sentence: null, first: [] },
        },
      ],
      error: null,
    };
    renderApp("/projects/proj_atlas/summary", harness);
    const done = harness.daemon.state.tasks.filter((x) => x.projectId === "proj_atlas").length;
    expect(await screen.findByTestId("project-status")).toHaveTextContent(
      `Done: all ${done} tasks. The docs pull request waits for you to merge.`,
    );
  });

  it("a task paused at the project's budget: 'Waiting for you: raise the project's budget for \"Decide the versioning scheme\"' with Open Settings to Other settings", async () => {
    const harness = createHarness();
    // Only this case's cards hold the project (the fixtures' open questions are dropped).
    harness.daemon.state.requests = harness.daemon.state.requests.filter(
      (r) => r.projectId !== "proj_atlas",
    );
    const t3 = harness.daemon.state.tasks.find((t) => t.id === "task_3");
    if (!t3) throw new Error("task_3");
    t3.status = "needs_human";
    t3.reason = "Paused before the project's budget ran out";
    harness.daemon.state.requests.unshift({
      id: "req_project_budget",
      projectId: "proj_atlas",
      projectName: "Atlas",
      taskId: "task_3",
      taskTitle: t3.title,
      sessionId: "sess_1",
      kind: "approval",
      why: `"${t3.title}" paused before the project's budget ran out.`,
      steps: [],
      options: ["Cancel task"],
      blocking: true,
      risk: "medium",
      changeCard: {
        key: "task:budget_stop",
        task_id: "task_3",
        task_title: t3.title,
        source: "project",
        limit_usd_micro: 5_000_000,
        spent_usd_micro: 4_990_000,
        continue_usd_micro: null,
        stopped_by: "budget",
        done: "",
        left: [],
        applied_at: null,
      },
      status: "open",
      answer: null,
      createdAt: "2026-11-29T09:00:00.000Z",
      version: 1,
    } as never);
    // No session runs on the project, so the header shows its action.
    harness.daemon.state.sessions = harness.daemon.state.sessions.filter(
      (x) => x.projectId !== "proj_atlas" || !["planned", "running", "paused"].includes(x.status),
    );
    renderApp("/projects/proj_atlas/summary", harness);
    const status = await screen.findByTestId("project-status");
    await waitFor(() =>
      expect(status).toHaveTextContent(
        `Waiting for you: raise the project's budget for "${t3.title}"`,
      ),
    );
    const row = screen.getByTestId("project-status-row");
    const link = within(row).getByRole("link", { name: "Open Settings" });
    expect(link).toHaveAttribute("href", "/settings#other-settings");
    expect(within(row).queryByRole("button", { name: "Answer" })).toBeNull();
  });
});

/**
 * w8-feed-tail, wave 8 (W8d-left-9): a ready task another Forerunner's fresh line holds is
 * skipped by a Start while the line is fresh, so the Overview's Next says it waits, and the Ready
 * line does not count it (the fake daemon's `heldByOthers`, as the daemon's from the board's last
 * read). Before: '"X": Ready' and 'Ready: 1 task waits for your Start', inviting a Start that
 * skips it.
 */
describe("w8-feed-tail, wave 8: a ready task held by another Forerunner (W8d-left-9)", () => {
  const setUp = (held: Record<string, string>, ready: string[]) => {
    const harness = createHarness();
    harness.daemon.state.requests = harness.daemon.state.requests.filter(
      (r) => r.projectId !== "proj_atlas",
    );
    harness.daemon.state.sessions = harness.daemon.state.sessions.filter(
      (x) => x.projectId !== "proj_atlas" || !["planned", "running", "paused"].includes(x.status),
    );
    for (const t of harness.daemon.state.tasks.filter((x) => x.projectId === "proj_atlas")) {
      t.status = ready.includes(t.id) ? "ready" : "done";
      t.dependsOn = [];
    }
    harness.daemon.state.heldByOthers = { proj_atlas: held };
    return harness;
  };
  const titleOf = (h: Harness, id: string) =>
    h.daemon.state.tasks.find((t) => t.id === id)?.title ?? "";

  it("every ready task held: Next reads '\"X\" waits while ada's Forerunner works on it.' and the header 'Ready: 1 task waits while ada's Forerunner works on it', with no Continue", async () => {
    const harness = setUp({ task_3: "ada" }, ["task_3"]);
    renderApp("/projects/proj_atlas/summary", harness);
    const status = await screen.findByTestId("project-status");
    await waitFor(() =>
      expect(status.textContent).toBe("Ready: 1 task waits while ada's Forerunner works on it"),
    );
    expect(status.textContent?.length ?? 0).toBeLessThanOrEqual(80);
    const row = screen.getByTestId("project-status-row");
    expect(within(row).queryByRole("button", { name: "Continue" })).toBeNull();
    const next = await screen.findByTestId("next");
    expect(
      within(next)
        .getAllByRole("listitem")
        .map((l) => l.textContent),
    ).toEqual([`"${titleOf(harness, "task_3")}" waits while ada's Forerunner works on it.`]);
  });

  it("one of two ready tasks held: the header counts the other only, 'Ready: 1 task waits for your Start', and Next says which one waits", async () => {
    const harness = setUp({ task_3: "ada" }, ["task_3", "task_1"]);
    renderApp("/projects/proj_atlas/summary", harness);
    const status = await screen.findByTestId("project-status");
    await waitFor(() => expect(status.textContent).toBe("Ready: 1 task waits for your Start"));
    const next = await screen.findByTestId("next");
    const lines = within(next)
      .getAllByRole("listitem")
      .map((l) => l.textContent);
    expect(lines).toContain(
      `"${titleOf(harness, "task_3")}" waits while ada's Forerunner works on it.`,
    );
    expect(lines).toContain(`"${titleOf(harness, "task_1")}": Ready`);
  });
});

describe("w8-start-money, wave 8: the Start dialog names a task you paused (L4i-left-34)", () => {
  it("with the project's one task paused by you and nothing else to run: 'Nothing can run: \"X\", which you paused.' with Open Tasks, never 'Give your agent work first'", async () => {
    const harness = createHarness();
    const t = harness.daemon.state.tasks.find((x) => x.id === "task_3");
    if (!t) throw new Error("fixture changed");
    t.status = "needs_human";
    harness.daemon.state.taskMeta.pausedByPerson.add(t.id);
    // No card asks about it: the person's own pause.
    harness.daemon.state.requests = harness.daemon.state.requests.filter((r) => r.taskId !== t.id);
    const user = userEvent.setup();
    renderApp("/projects/proj_atlas", harness);
    await screen.findByTestId("summary");
    await user.click(screen.getByTestId("start-session"));
    const dialog = await screen.findByTestId("start-session-dialog");
    const cannot = await within(dialog).findByTestId("start-session-cannot-run");
    expect(cannot).toHaveTextContent(`Nothing can run: "${t.title}", which you paused.`);
    expect(within(dialog).getByRole("link", { name: "Open Tasks" })).toHaveAttribute(
      "href",
      "/projects/proj_atlas/tasks",
    );
    expect(dialog).not.toHaveTextContent("Give your agent work first");
    expect(dialog).not.toHaveTextContent("no task is ready");
  });
});

/**
 * w8f-feed-nc, wave 8 (W8e-left-6, -43): a ready task held for another Forerunner's pull request
 * names it in Next and the Ready line (the fake daemon's `heldWhy`, as the daemon's
 * `heldByOthersWhy` from the board's last read). Before: '"X" waits while ada's Forerunner works
 * on it.' although her work only waited for her Merge.
 */
describe("w8f-feed-nc, wave 8: a ready task that waits for another Forerunner's pull request (W8e-left-6, -43)", () => {
  const setUp = (why: "same_work" | "needs_files") => {
    const harness = createHarness();
    harness.daemon.state.requests = harness.daemon.state.requests.filter(
      (r) => r.projectId !== "proj_atlas",
    );
    harness.daemon.state.sessions = harness.daemon.state.sessions.filter(
      (x) => x.projectId !== "proj_atlas" || !["planned", "running", "paused"].includes(x.status),
    );
    for (const t of harness.daemon.state.tasks.filter((x) => x.projectId === "proj_atlas")) {
      t.status = t.id === "task_3" ? "ready" : "done";
      t.dependsOn = [];
    }
    harness.daemon.state.heldByOthers = { proj_atlas: { task_3: "ada" } };
    harness.daemon.state.heldWhy = { proj_atlas: { task_3: { login: "ada", why, number: 7 } } };
    const title = harness.daemon.state.tasks.find((t) => t.id === "task_3")?.title ?? "";
    return { harness, title };
  };

  for (const [why, line] of [
    [
      "same_work",
      (t: string) => `"${t}" waits for ada's pull request #7, which does the same work.`,
    ],
    ["needs_files", (t: string) => `"${t}" waits for ada's pull request #7 to be merged.`],
  ] as const)
    it(`${why}: Next names ada's pull request #7 and the header reads 'Ready: 1 task waits for ada's pull request #7', with no Continue`, async () => {
      const { harness, title } = setUp(why);
      renderApp("/projects/proj_atlas/summary", harness);
      const status = await screen.findByTestId("project-status");
      await waitFor(() =>
        expect(status.textContent).toBe("Ready: 1 task waits for ada's pull request #7"),
      );
      const row = screen.getByTestId("project-status-row");
      expect(within(row).queryByRole("button", { name: "Continue" })).toBeNull();
      const next = await screen.findByTestId("next");
      expect(
        within(next)
          .getAllByRole("listitem")
          .map((l) => l.textContent),
      ).toEqual([line(title.length > 60 ? `${title.slice(0, 59)}…` : title)]);
    });
});

/**
 * w8f-start-money, wave 8 (W8e-left-94): the Start dialog counts and prices only the work this
 * Forerunner can run. A ready task another Forerunner's fresh line holds (the fake daemon's
 * `heldByOthers`, as the daemon's one start check reads the board's last read) is not counted or
 * priced; when nothing else runs, the dialog names it as Next does and Start stays off. Before:
 * the dialog counted it, priced it and offered a Start whose session skipped it.
 */
describe("w8f-start-money, wave 8: the Start dialog and another Forerunner's work (W8e-left-94)", () => {
  const setUp = (held: Record<string, string>, ready: string[]) => {
    const harness = createHarness();
    harness.daemon.state.requests = harness.daemon.state.requests.filter(
      (r) => r.projectId !== "proj_atlas",
    );
    harness.daemon.state.sessions = harness.daemon.state.sessions.filter(
      (x) => x.projectId !== "proj_atlas" || !["planned", "running", "paused"].includes(x.status),
    );
    for (const t of harness.daemon.state.tasks.filter((x) => x.projectId === "proj_atlas")) {
      t.status = ready.includes(t.id) ? "ready" : "done";
      t.dependsOn = [];
    }
    harness.daemon.state.heldByOthers = { proj_atlas: held };
    return harness;
  };
  const titleOf = (h: Harness, id: string) =>
    h.daemon.state.tasks.find((t) => t.id === id)?.title ?? "";
  const openStart = async (harness: Harness) => {
    const user = userEvent.setup();
    renderApp("/projects/proj_atlas", harness);
    await screen.findByTestId("summary");
    await user.click(screen.getByTestId("start-session"));
    return screen.findByTestId("start-session-dialog");
  };

  it("every ready task held: the dialog says '\"X\" waits while ada's Forerunner works on it.', Start is off, and no 'Give your agent work first'", async () => {
    const harness = setUp({ task_3: "ada" }, ["task_3"]);
    const dialog = await openStart(harness);
    const box = await within(dialog).findByTestId("start-session-cannot-run");
    expect(within(box).getByTestId("start-session-blocked").textContent).toBe(
      `"${titleOf(harness, "task_3")}" waits while ada's Forerunner works on it.`,
    );
    expect(within(box).queryByTestId("start-session-unblock")).toBeNull();
    expect(dialog).not.toHaveTextContent("Give your agent work first");
    expect(within(dialog).getByTestId("confirm-start-session")).toBeDisabled();
  });

  it("one of two ready tasks held: the dialog runs and prices the free one only", async () => {
    const harness = setUp({ task_3: "ada" }, ["task_3", "task_1"]);
    const dialog = await openStart(harness);
    await waitFor(() => expect(dialog).toHaveTextContent(titleOf(harness, "task_1")));
    expect(dialog).not.toHaveTextContent(titleOf(harness, "task_3"));
    expect(within(dialog).queryByTestId("start-session-cannot-run")).toBeNull();
    expect(within(dialog).getByTestId("confirm-start-session")).toBeEnabled();
  });
});
