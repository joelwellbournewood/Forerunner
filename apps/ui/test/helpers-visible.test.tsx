import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createHarness, renderApp } from "./helpers.tsx";

/**
 * helpers-visible (HL-11, HL-12; ADR 0125): what a helper did, where the person looks. The
 * session's log has a line when the researcher asked a helper, one when it ended with its own
 * CHF, one for what the researcher kept of it, and "What it returned" one click away; the task's
 * drawer has a Helpers section below "Skills:" that says the same. The fake daemon words its
 * lines with the daemon's own `helperEventLine` and its entries with the daemon's `helperEntry`,
 * so these words are the daemon's.
 */

const STARTED =
  "The researcher asked a helper (Haiku) to find which versioning schemes the three largest libraries use and why; it may spend up to CHF 0.24 of this task's budget.";
// A01 (ADR 0008 amendment of 2026-12-09): USD 0.07 at 0.80 is CHF 0.056, cut to CHF 0.05 (before:
// CHF 0.06, half-up).
const FINISHED = "The researcher's helper finished in 2 min for CHF 0.05: an answer of 6 lines.";
const USED =
  "The researcher says it used part of the helper's answer: kept the two libraries that use calendar versions.";
const RETURNED =
  "Library A: semantic versions, for its plugin authors.\nLibrary B: calendar versions.\nLibrary C: calendar versions.";

async function sessionWithHelper(offered: boolean) {
  const harness = createHarness({ eventDelayMs: 20 });
  if (offered) harness.daemon.state.helpers = { offered: true, share: {} };
  const { session } = await harness.client.startSession({
    agentId: "agent_alice",
    projectId: "proj_atlas",
  });
  if (!session) throw new Error("the fake daemon started no session");
  return { harness, sessionId: session.id };
}

describe("helpers-visible (HL-11): the session's log says what a helper did", () => {
  it("three lines in order, the helper's CHF on its own line, and what it returned one click away", async () => {
    const user = userEvent.setup();
    const { harness, sessionId } = await sessionWithHelper(true);
    renderApp(`/sessions/${sessionId}`, harness, { pollIntervalMs: 30 });
    await waitFor(() => expect(screen.getByTestId("session-status")).toHaveTextContent("Done"), {
      timeout: 10_000,
    });
    const rows = await screen.findAllByTestId("event-row");
    const texts = rows.map((r) => r.textContent ?? "");
    const at = (want: string) => texts.findIndex((t) => t.includes(want));
    expect(at(STARTED)).toBeGreaterThan(-1);
    expect(at(FINISHED)).toBeGreaterThan(at(STARTED));
    expect(at(USED)).toBeGreaterThan(at(FINISHED));
    // Never the raw words of before: "Helper finished.", the tool's name, the helper's id.
    for (const t of texts) expect(t).not.toMatch(/Helper finished\.|ask.helper|-helper|-h1\b/);
    // Only the ended line offers what it returned; it is read when opened.
    const finished = rows[at(FINISHED)] as HTMLElement;
    expect(rows.filter((r) => within(r).queryByTestId("helper-returned"))).toHaveLength(1);
    const open = within(finished).getByTestId("helper-returned");
    expect(within(open).queryByTestId("helper-returned-text")).toBeNull();
    await user.click(within(open).getByText("What it returned"));
    expect(await within(open).findByTestId("helper-returned-text")).toHaveTextContent(
      /^Library A: semantic versions, for its plugin authors\. ?Library B: calendar versions\. ?Library C: calendar versions\.$/,
    );
    expect(within(open).getByTestId("helper-returned-text").textContent).toBe(RETURNED);
  });

  it("with helpers not offered the log has no helper line", async () => {
    const { harness, sessionId } = await sessionWithHelper(false);
    renderApp(`/sessions/${sessionId}`, harness, { pollIntervalMs: 30 });
    await waitFor(() => expect(screen.getByTestId("session-status")).toHaveTextContent("Done"), {
      timeout: 10_000,
    });
    const rows = await screen.findAllByTestId("event-row");
    expect(rows.map((r) => r.textContent).join("\n")).not.toMatch(/helper/i);
    expect(screen.queryByTestId("helper-returned")).toBeNull();
  });
});

describe("helpers-visible (HL-11, HL-12): the task's drawer has a Helpers section", () => {
  it("below Skills: who asked for what, how it ended with its CHF and time, its checks, what was kept, what it returned", async () => {
    const user = userEvent.setup();
    const { harness, sessionId } = await sessionWithHelper(true);
    // The helper's run is the task's once the session has run.
    await waitFor(
      () => expect(harness.daemon.state.runs.some((r) => r.id === `${sessionId}-h1`)).toBe(true),
      { timeout: 10_000 },
    );
    renderApp("/projects/proj_atlas/tasks?task=task_3", harness);
    const drawer = await screen.findByTestId("task-drawer");
    const section = await within(drawer).findByTestId("drawer-helpers");
    const entries = within(section).getAllByTestId("drawer-helper");
    expect(entries).toHaveLength(1);
    const e = entries[0] as HTMLElement;
    expect(within(e).getByTestId("drawer-helper-ask")).toHaveTextContent(
      "The researcher asked a helper (Haiku): Find which versioning schemes the three largest libraries use and why",
    );
    expect(e).toHaveTextContent("Finished · CHF 0.05 · 2 min");
    expect(within(e).getByTestId("drawer-helper-checks")).toHaveTextContent("Ran no checks");
    expect(within(e).getByTestId("drawer-helper-used")).toHaveTextContent(
      "Partly used, the researcher says: kept the two libraries that use calendar versions",
    );
    const returned = within(e).getByTestId("drawer-helper-returned");
    await user.click(within(returned).getByText("What it returned"));
    expect(returned.querySelector("pre")?.textContent).toBe(RETURNED);
    // Below "Skills:" when the task has skills, and never a raw state or id.
    const skills = within(drawer).queryByTestId("drawer-skills");
    if (skills)
      expect(
        skills.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    expect(section.textContent).not.toMatch(/-helper|-h1\b|partly_used|finished\b/);
    // The run list names its run as the researcher's helper, in words.
    const runs = within(drawer).getAllByTestId("drawer-run");
    expect(runs.map((r) => r.textContent).join("\n")).not.toMatch(/researcher-helper/);
  });

  it("a task none of whose runs asked a helper has no Helpers section", async () => {
    renderApp("/projects/proj_atlas/tasks?task=task_2", createHarness());
    const drawer = await screen.findByTestId("task-drawer");
    await waitFor(() =>
      expect(within(drawer).getAllByTestId("drawer-run").length).toBeGreaterThan(0),
    );
    expect(within(drawer).queryByTestId("drawer-helpers")).toBeNull();
  });
});
