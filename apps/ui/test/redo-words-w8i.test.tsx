import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createHarness, postedCalls, renderApp } from "./helpers.tsx";

/**
 * w8i-redo-words, wave 8: the words the W8h areas left, and the money the person reads (never
 * cut). Each case clicks what the person clicks and asserts what appears and what is sent; the
 * daemon's own words are asserted at the real daemon in real-daemon.test.ts ('w8i-redo-words,
 * wave 8: ...').
 */

/**
 * W8i-chf-sessiondefault (never cut: money; ADR 0008 point 2): a project with no session budget of
 * its own starts with CHF 5.00 at the daemon's rate. Before, the default was USD 6.25 at any rate:
 * at 1.25 the Start dialog filled in 7.81 and the session ran with CHF 7.81. Real twin: 'w8i-redo-
 * words, wave 8: the default session budget is CHF 5.00 at any rate'.
 */
describe("w8i-redo-words, wave 8: the default session budget is CHF 5.00 at the daemon's rate (W8i-chf-sessiondefault)", () => {
  it("at 1.25 the Start dialog fills in 5.00; Start sends no budget, and the session the daemon starts has CHF 5.00 (USD 4.00)", async () => {
    const harness = createHarness();
    harness.daemon.state.chfPerUsd = 1.25;
    const atlas = harness.daemon.state.projects.find((p) => p.id === "proj_atlas");
    if (!atlas) throw new Error("no proj_atlas");
    atlas.budget = { usdMicro: 0, chfMicro: 0 };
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
    expect(started?.budgetCap).toEqual({ usdMicro: 4_000_000, chfMicro: 5_000_000 });
  });
});

/**
 * W8i-wnc-usdtip (never cut: money; design section 5 rule 7, "CHF everywhere ... Never USD"):
 * with something spent, the Session page's meter's tooltip read "USD 0.50 at the day's rate; cap
 * USD 6.25 at the day's rate", and every Money and AboutMoney figure carried a USD tooltip. Each
 * now says CHF only: the meter's tooltip is its own line, a figure has no USD tooltip.
 */
describe("w8i-redo-words, wave 8: no money the person reads is in USD, tooltips included (W8i-wnc-usdtip)", () => {
  for (const width of [375, 1280])
    it(`at ${width} px: the Session page's meter's tooltip says CHF, and nothing on the page has a USD tooltip`, async () => {
      window.innerWidth = width;
      const harness = createHarness();
      const ran = harness.daemon.state.sessions[0];
      if (!ran) throw new Error("no session");
      ran.spent = { usdMicro: 500_000, chfMicro: 400_000 };
      renderApp("/sessions/sess_1", harness);
      const header = await screen.findByTestId("session-header");
      await waitFor(() =>
        expect(within(header).getByTestId("session-spend")).toHaveTextContent(
          "CHF 0.40 of CHF 5.00 (8%)",
        ),
      );
      const meter = within(header).getByTestId("session-spend");
      // Before: "USD 0.50 at the day's rate; cap USD 6.25 at the day's rate".
      expect(meter.getAttribute("title")).toBe(
        "Spent of this session's budget: CHF 0.40 of CHF 5.00 (8%)",
      );
      await screen.findAllByTestId("event-row");
      const usd = [...document.querySelectorAll("[title]")]
        .map((e) => e.getAttribute("title") ?? "")
        .filter((t) => /USD/.test(t));
      expect(usd).toEqual([]);
    });

  it("the Costs and Tasks tabs and Settings: their CHF figures have no USD tooltip", async () => {
    const titles = () =>
      [...document.querySelectorAll("[title]")]
        .map((e) => e.getAttribute("title") ?? "")
        .filter((t) => /USD/.test(t));
    for (const path of ["/projects/proj_atlas/costs", "/projects/proj_atlas/tasks", "/settings"]) {
      renderApp(path, createHarness());
      await waitFor(() => expect(document.body.textContent).toMatch(/CHF \d/));
      expect(titles(), path).toEqual([]);
      cleanup();
    }
  });

});
