import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { sessionRowLine } from "../src/pages/project/SessionsTab.tsx";
import { SUMMARIES } from "./fixtures.ts";
import { createHarness, renderApp } from "./helpers.tsx";

/**
 * w8i-words-nc, wave 8 (W8e-left-67, design section 5 rule 10: one place per fact): a Yes in the
 * Inbox that its change could not take any more read 'Done: You answered "Yes".' in the card's
 * place, then an Update saying the opposite ('was not applied'). The card's own line says it
 * now, once, and no "Done:" is put before it (real-daemon-tasks.test.ts 'w8i-words-nc, wave 8: a
 * refused card says once that its Yes was not applied').
 */
describe("w8i-words-nc, wave 8: a refused card says once that its Yes was not applied (W8e-left-67)", () => {
  const refusedCard = (harness: ReturnType<typeof createHarness>) =>
    harness.daemon.state.requests.unshift({
      id: "req_merge",
      projectId: "proj_atlas",
      projectName: "Atlas",
      taskId: null,
      taskTitle: null,
      sessionId: null,
      kind: "approval",
      why: "Set who merges accepted work for Atlas to Merge automatically after review",
      steps: [],
      options: ["yes", "no"],
      blocking: false,
      risk: "medium",
      changeCard: {
        command: "settings.set",
        what: "who merges accepted work for Atlas",
        ask: "Set who merges accepted work for Atlas to Merge automatically after review?",
        decision: "needs_yes",
        email_token: "tok",
        // The fake's knob: the executor refuses this Yes with this reason (the daemon's sync
        // then records it on the card as `not_applied`).
        refuses: "Who merges accepted work for Atlas is already Merge automatically after review.",
      },
      status: "open",
      answer: null,
      createdAt: "2026-12-03T08:00:00.000Z",
      version: 1,
    });

  for (const width of [375, 1280])
    it(`at ${width} px: Yes shows the card's one line that it was not applied; no Update repeats it`, async () => {
      window.innerWidth = width;
      const user = userEvent.setup();
      const harness = createHarness();
      refusedCard(harness);
      const before = harness.daemon.state.messages.length;
      renderApp("/inbox", harness);
      const requests = await screen.findAllByTestId("request");
      const card = requests.find(
        (r) => r.getAttribute("data-request-id") === "req_merge",
      ) as HTMLElement;
      const yes = within(card)
        .getAllByTestId("option")
        .find((b) => /^yes$/i.test(b.textContent ?? "")) as HTMLElement;
      await user.click(yes);
      const line = await screen.findByTestId("done-line");
      // Before: 'Done: You answered "Yes".'
      expect(line.textContent).toBe(
        "Your Yes was not applied: Who merges accepted work for Atlas is already Merge automatically after review.",
      );
      expect(line.textContent).not.toMatch(/^Done:/);
      // Not shown in the done colour (green) either.
      expect(line.className).toMatch(/amber/);
      expect(line.className).not.toMatch(/green/);
      expect(harness.daemon.state.messages.length).toBe(before);
      await waitFor(() => expect(screen.queryByText(/You answered "Yes"/)).not.toBeInTheDocument());
    });
});

/**
 * w8i-words-nc, wave 8 (W8e-left-67, design section 5 rule 10): on a waiting Overview the wait was
 * said in every block. A Start that waits in line behind another project's session: the
 * project's line says it with Cancel and, now, what Cancel does as visible text (before, only a
 * tooltip); the Last result points to it (before, "No session yet."). A session that waits to
 * go on: Working now says it with Cancel; the Last result points to it (before, it said the
 * wait again).
 */
describe("w8i-words-nc, wave 8: a waiting Overview says the wait in one place (W8e-left-67)", () => {
  for (const width of [375, 1280]) {
    it(`at ${width} px: a Start waiting in line: the line says it with Cancel and its consequence; Last result points to it`, async () => {
      window.innerWidth = width;
      const harness = createHarness();
      harness.daemon.state.startsWait.proj_beacon = { kind: "queued", behind: "Atlas" };
      renderApp("/projects/proj_beacon", harness);
      const header = await screen.findByTestId("project-header");
      await waitFor(() =>
        expect(within(header).getByTestId("project-status")).toHaveTextContent(
          /^Starts after the session on "Atlas"$/,
        ),
      );
      expect(within(header).getByTestId("project-status-action")).toHaveTextContent("Cancel");
      // Before: only the button's tooltip said this.
      expect(within(header).getByTestId("project-status-action-explain").textContent).toBe(
        "Cancel: it does not start after that session; its tasks wait for your Start.",
      );
      // Before: "No session yet.".
      expect((await screen.findByTestId("last-result-none")).textContent).toBe(
        "No session yet: yours waits to start (see above).",
      );
      // The wait's words are said once on the page (the line), not again under Last result.
      const summary = await screen.findByTestId("summary");
      expect(summary).not.toHaveTextContent(/Starts after/);
    });

    it(`at ${width} px: a session waiting to go on: Working now says the wait; Last result points to it`, async () => {
      window.innerWidth = width;
      const harness = createHarness();
      const atlas = SUMMARIES.proj_atlas;
      if (!atlas?.lastSession) throw new Error("fixture changed");
      const was = atlas.lastSession.summary;
      atlas.lastSession.summary =
        "Did 1 task: index.html.\nWaits until 09:30 (your API key's limit); then your session goes on.";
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
        const working = await screen.findByTestId("overview-working");
        expect(within(working).getByTestId("run-text")).toHaveTextContent(
          "waiting until 09:30, then it goes on",
        );
        expect(within(working).getByTestId("run-cancel")).toBeInTheDocument();
        // Before: the Last result said the wait again ("Waits until 09:30 ...; then your session
        // goes on."); now the rest of the result stays and the wait points to Working now.
        await waitFor(() =>
          expect(screen.getByTestId("last-result").textContent).toBe(
            "Did 1 task: index.html.\nIt waits to go on (see Working now).",
          ),
        );
      } finally {
        atlas.lastSession.summary = was;
      }
    });
  }
});

/**
 * w8i-words-nc, wave 8 (W8e-left-73; design section 5 rule 5): a session that spent nothing named
 * money in two places beside a summary that names none: the Session page's meter "Spent of this
 * session's budget CHF 0.00 of CHF 5.00 (0%)" and the Sessions row's "CHF 0.00". The meter now
 * says it as a budget meter with no CHF 0.00 result; the row names no amount (the daemon's
 * `spentWords`, real-daemon-sessions.test.ts 'w8i-words-nc, wave 8: a session that spent nothing').
 */
describe("w8i-words-nc, wave 8: a session that spent nothing names no money (W8e-left-73)", () => {
  for (const width of [375, 1280])
    it(`at ${width} px: the Session page's meter reads 'Nothing spent of this session's budget of CHF 5.00'; with something spent, the figures`, async () => {
      window.innerWidth = width;
      const harness = createHarness();
      const session = harness.daemon.state.sessions[0];
      if (!session) throw new Error("no session");
      session.spent = { usdMicro: 0, chfMicro: 0 };
      renderApp("/sessions/sess_1", harness);
      const header = await screen.findByTestId("session-header");
      await waitFor(() =>
        expect(within(header).getByTestId("session-spend")).toHaveTextContent(
          "Nothing spent of this session's budget of CHF 5.00",
        ),
      );
      const meter = within(header).getByTestId("session-spend");
      // Before: "Spent of this session's budget CHF 0.00 of CHF 5.00 (0%)".
      expect(meter.textContent).toBe("Nothing spent of this session's budget of CHF 5.00");
      expect(meter.getAttribute("title")).toBe(
        "Nothing spent of this session's budget of CHF 5.00",
      );
      cleanup();
      // With something spent, the meter keeps its figures.
      const spent = createHarness();
      const ran = spent.daemon.state.sessions[0];
      if (!ran) throw new Error("no session");
      ran.spent = { usdMicro: 500_000, chfMicro: 400_000 };
      renderApp("/sessions/sess_1", spent);
      const again = await screen.findByTestId("session-header");
      await waitFor(() =>
        expect(within(again).getByTestId("session-spend").textContent).toBe(
          "Spent of this session's budgetCHF 0.40 of CHF 5.00 (8%)",
        ),
      );
    });

  it("the Sessions row of a session that spent nothing shows no amount", () => {
    const line = sessionRowLine(
      {
        id: "s",
        startedAt: "2026-12-03T08:00:00Z",
        endedAt: "2026-12-03T08:01:00Z",
        durationMs: 60_000,
        working: false,
        planning: false,
        gist: "Nothing finished.",
        tasks: { done: 0, failed: 0, paused: 0, needsYou: 0, cancelled: 0, leftForYou: 0 },
        countsWords: "",
        endedWords: "Stopped by you",
        spent: { usdMicro: 0, chfMicro: 0 },
        spentWords: "",
        startedBy: null,
      } as never,
      Date.parse("2026-12-03T09:00:00Z"),
    );
    expect(line).not.toContain("CHF");
    expect(line).toContain("Stopped by you");
  });
});

/**
 * w8i-carried-minor, wave 8 (W8i-wnc-waitfield): the Overview pointed the stored wait sentence to
 * Working now with a pattern ending at "; then your session goes on.", so a period inside the wait
 * clause left part of it behind. The daemon names the sentence (`lastSession.waitsToGoOn`) and the
 * Overview replaces exactly that.
 */
describe("w8i-carried-minor, wave 8: the Last result points the whole wait sentence to Working now (W8i-wnc-waitfield)", () => {
  it("a wait clause with a period inside it is replaced whole", async () => {
    const harness = createHarness();
    const atlas = SUMMARIES.proj_atlas;
    if (!atlas?.lastSession) throw new Error("fixture changed");
    const was = atlas.lastSession.summary;
    const wait =
      "Waits until 09:30 (your API key's limit. It resets then); then your session goes on.";
    atlas.lastSession.summary = `Did 1 task: index.html.\n${wait}`;
    try {
      harness.daemon.state.credentialWaitNow.proj_atlas = { text: wait, save: null, kept: true };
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
      await screen.findByTestId("overview-working");
      // Before: "Did 1 task: index.html.\nWaits until 09:30 (your API key's limit.It waits to go
      // on (see Working now)."
      await waitFor(() =>
        expect(screen.getByTestId("last-result").textContent).toBe(
          "Did 1 task: index.html.\nIt waits to go on (see Working now).",
        ),
      );
    } finally {
      atlas.lastSession.summary = was;
    }
  });
});
