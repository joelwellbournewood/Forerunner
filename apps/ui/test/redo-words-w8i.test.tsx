import { PR_KEPT_GONE_REASON } from "@forerunner/runtime/session/github-wait";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { SessionView } from "../src/api/client.ts";
import { createHarness, postedCalls, renderApp } from "./helpers.tsx";

/**
 * w8i-redo-words, wave 8: the words the W8h areas left, and the money the person reads (never
 * cut). Each case clicks what the person clicks and asserts what appears and what is sent; the
 * daemon's own words are asserted at the real daemon in real-daemon-budgets.test.ts
 * ('w8i-redo-words, wave 8: ...').
 */

/**
 * Never cut: money. A project with no session budget of its own starts with $5.00. Real twin:
 * 'w8i-redo-words, wave 8: the default session budget is $5.00'.
 */
describe("w8i-redo-words, wave 8: the default session budget is $5.00", () => {
  it("the Start dialog fills in 5.00; Start sends no budget, and the session the daemon starts has $5.00", async () => {
    const harness = createHarness();
    const atlas = harness.daemon.state.projects.find((p) => p.id === "proj_atlas");
    if (!atlas) throw new Error("no proj_atlas");
    atlas.budget = { usdMicro: 0 };
    const user = userEvent.setup();
    renderApp("/projects/proj_atlas", harness);
    await screen.findByTestId("summary");
    await user.click(screen.getByTestId("start-session"));
    const dialog = await screen.findByTestId("start-session-dialog");
    const budget = within(dialog).getByRole("textbox", { name: /Session budget/ });
    await waitFor(() => expect(budget).toHaveValue("5.00"));
    const before = harness.daemon.state.sessions.length;
    await user.click(within(dialog).getByTestId("confirm-start-session"));
    await waitFor(() => expect(postedCalls(harness, "/sessions")).toHaveLength(1));
    // The default as filled in is the project's own: no budget is sent, the daemon's applies.
    expect(postedCalls(harness, "/sessions")[0]?.body).not.toHaveProperty("budgetUsdMicro");
    await waitFor(() => expect(harness.daemon.state.sessions.length).toBe(before + 1));
    const started = harness.daemon.state.sessions.at(-1);
    expect(started?.budgetCap).toEqual({ usdMicro: 5_000_000 });
  });
});

/**
 * W8i-wnc-usdtip (never cut: money): an amount is said once, in one way. The Session page's
 * meter's tooltip is its own line, and no figure carries a second one ("USD 0.50") in a tooltip.
 */
describe("w8i-redo-words, wave 8: an amount is said once, tooltips included (W8i-wnc-usdtip)", () => {
  for (const width of [375, 1280])
    it(`at ${width} px: the Session page's meter's tooltip is its own line, and nothing on the page has a USD tooltip`, async () => {
      window.innerWidth = width;
      const harness = createHarness();
      const ran = harness.daemon.state.sessions[0];
      if (!ran) throw new Error("no session");
      ran.spent = { usdMicro: 400_000 };
      renderApp("/sessions/sess_1", harness);
      const header = await screen.findByTestId("session-header");
      await waitFor(() =>
        expect(within(header).getByTestId("session-spend")).toHaveTextContent(
          "$0.40 of $5.00 (8%)",
        ),
      );
      const meter = within(header).getByTestId("session-spend");
      expect(meter.getAttribute("title")).toBe(
        "Spent of this session's budget: $0.40 of $5.00 (8%)",
      );
      await screen.findAllByTestId("event-row");
      const usd = [...document.querySelectorAll("[title]")]
        .map((e) => e.getAttribute("title") ?? "")
        .filter((t) => /USD/.test(t));
      expect(usd).toEqual([]);
    });

  it("the Costs and Tasks tabs and Settings: their dollar figures have no USD tooltip", async () => {
    const titles = () =>
      [...document.querySelectorAll("[title]")]
        .map((e) => e.getAttribute("title") ?? "")
        .filter((t) => /USD/.test(t));
    for (const path of ["/projects/proj_atlas/costs", "/projects/proj_atlas/tasks", "/settings"]) {
      renderApp(path, createHarness());
      await waitFor(() => expect(document.body.textContent).toMatch(/\$\d/));
      expect(titles(), path).toEqual([]);
      cleanup();
    }
  });
});

/**
 * W8h-st2-polish (review non-blocking 6 and 7): the words after the gone mark, and the stopped
 * bar's kept Continue. The daemon's Last result and Overview after the gone mark are asserted in
 * real-daemon-github-waits.test.ts ('w8g-start-tail, wave 8: kept work for GitHub that is gone
 * ...').
 */
describe("w8i-redo-words, wave 8: after the gone mark, and the stopped bar's project (W8h-st2-polish)", () => {
  const OFFLINE = "Write the offline note in offline.md";

  it("the Start dialog with only a task whose kept work is gone says Redo it in Tasks, never 'Give your agent work first'", async () => {
    const harness = createHarness();
    const s = harness.daemon.state;
    s.tasks = s.tasks.filter((t) => t.projectId !== "proj_atlas" || t.status === "done");
    const done = s.tasks.find((t) => t.projectId === "proj_atlas" && t.status === "done");
    if (!done) throw new Error("no done task");
    done.title = OFFLINE;
    done.reason = PR_KEPT_GONE_REASON;
    const user = userEvent.setup();
    renderApp("/projects/proj_atlas", harness);
    await screen.findByTestId("summary");
    await user.click(screen.getByTestId("start-session"));
    const dialog = await screen.findByTestId("start-session-dialog");
    const said = await within(dialog).findByTestId("start-session-cannot-run");
    expect(said).toHaveTextContent(
      `Nothing can run: the kept work of "${OFFLINE}" is gone; Redo it in Tasks.`,
    );
    // Before: "Nothing can run: no task is ready." and "Give your agent work first: add a task".
    expect(dialog).not.toHaveTextContent("Give your agent work first");
    expect(within(dialog).getByTestId("start-session-unblock")).toHaveTextContent("Open Tasks");
  });

  for (const width of [375, 1280])
    it(`at ${width} px: the stopped bar's kept Continue names the project when its reset is on another day`, async () => {
      window.innerWidth = width;
      const harness = createHarness({ monthLeftUsdMicro: 3_000_000 });
      const atlas = harness.daemon.state.projects.find((p) => p.id === "proj_atlas");
      if (!atlas) throw new Error("no proj_atlas");
      atlas.name = "The family recipe collection website";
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
      harness.daemon.state.credentialWaitNow.proj_atlas = {
        text: "Nothing can run until Tue 1 Dec, 09:30 (your API key's limit). Press Start at Tue 1 Dec, 09:30 and the work starts then.",
        save: null,
        startable: true,
      };
      renderApp("/", harness, { pollIntervalMs: 40 });
      const bar = await screen.findByTestId("kill-banner");
      // Before: "Continue starts at Tue 1 Dec, 09:30 if ..." with no project named.
      // At most 100 characters: the name is cut at a word so that what is left now fits too.
      expect((await within(bar).findByTestId("kill-month-pause")).textContent).toBe(
        "Continue starts The family… at Tue 1 Dec, 09:30 if this month's cap has $5.00 left ($3.00 now).",
      );
    });
});
