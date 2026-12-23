import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { buildPlanCard } from "../src/mobile/change-card.ts";
import { createMobileHarness, postedCalls, renderMobile } from "./mobile-helpers.tsx";

const SENTENCE =
  "switch to the game, give it 15 dollars until tomorrow and start a session on my PC";

describe("Remote control screen (scenario 9)", () => {
  it("one sentence -> ONE change card -> confirm -> ONE remote command with the three commands -> the PC starts -> undo", async () => {
    const h = await createMobileHarness();
    const user = userEvent.setup();
    renderMobile("/remote", h);
    await screen.findByRole("heading", { name: "Remote control" });
    await waitFor(() =>
      expect(screen.getByTestId("m-remote-active")).toHaveTextContent("PharmaWatch"),
    );
    await user.type(screen.getByTestId("m-say"), SENTENCE);
    await user.click(screen.getByTestId("m-say-submit"));

    const card = await screen.findByTestId("m-card");
    expect(screen.getAllByTestId("m-card")).toHaveLength(1);
    expect(card).toHaveAttribute("data-parts", "3");
    expect(card).toHaveAttribute("data-risk", "medium");
    const text = screen.getByTestId("m-card-text").textContent ?? "";
    expect(text).toMatch(/Plan of 3 changes:/);
    expect(text).toMatch(/1\. the active project: PharmaWatch to Space game\./);
    expect(text).toMatch(
      /2\. tonight's session budget for Space game: the current budget to \$15\.00, until 06:00\./,
    );
    expect(text).toMatch(/3\. a session on Space game on your PC: no session to running\./);
    expect(text).toMatch(/Undo: Tap Undo in the change log\./);
    expect(card).toHaveTextContent("Commands: project.switch, budget.set, session.start");
    expect(postedCalls(h, "/remote/commands")).toHaveLength(0);

    await user.click(screen.getByTestId("m-confirm"));
    const result = await screen.findByTestId("m-result");
    expect(screen.queryByTestId("m-card")).toBeNull();
    const calls = postedCalls(h, "/remote/commands");
    expect(calls).toHaveLength(1);
    const body = calls[0]?.body as {
      target: string;
      command: string;
      params: {
        kind: string;
        plan: { name: string; params: Record<string, unknown> }[];
        wordsUsed: string;
        card: { command: string };
      };
    };
    expect(body.target).toBe("pc");
    expect(body.command).toBe("start");
    expect(body.params.kind).toBe("plan");
    expect(body.params.wordsUsed).toBe(SENTENCE);
    expect(body.params.card.command).toBe("compose");
    expect(body.params.plan.map((c) => c.name)).toEqual([
      "project.switch",
      "budget.set",
      "session.start",
    ]);
    expect(body.params.plan[1]?.params).toEqual({
      scope: "session",
      amountUsd: 15,
      project: "proj_game",
      until: "2026-10-21T04:00:00.000Z",
    });
    expect(calls[0]?.signed).toBe(true);
    // The header follows the switch at once; the PC picks the command up and starts.
    expect(screen.getByTestId("m-remote-active")).toHaveTextContent("Space game");
    await waitFor(() => expect(result).toHaveAttribute("data-status", "done"), { timeout: 4000 });
    expect(screen.getByTestId("m-result-detail")).toHaveTextContent(
      /"executed":\["project.switch","budget.set","session.start"\]/,
    );
    expect(h.service.state.sessions).toHaveLength(1);
    expect(h.service.state.sessions[0]).toMatchObject({
      projectId: "proj_game",
      status: "running",
      runner: "pc",
    });
    await waitFor(() => expect(screen.getAllByTestId("m-session")).toHaveLength(1));

    // The change log shows it with undo; undo sends the inverse plan as a new remote command.
    const entries = h.controller.changeLog.all();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ status: "done", wordsUsed: SENTENCE, source: "chat" });
    expect(entries[0]?.undoPlan?.map((c) => c.name)).toEqual([
      "session.stop",
      "budget.set",
      "project.switch",
    ]);
    await user.click(screen.getByTestId("m-undo"));
    await waitFor(() => expect(postedCalls(h, "/remote/commands")).toHaveLength(2));
    const undo = postedCalls(h, "/remote/commands")[1]?.body as {
      command: string;
      params: {
        plan: { name: string; params: Record<string, unknown> }[];
        undoOf: string;
        wordsUsed: string;
      };
    };
    expect(undo.command).toBe("start");
    expect(undo.params.undoOf).toBe(entries[0]?.id);
    expect(undo.params.wordsUsed).toBe(`undo: ${SENTENCE}`);
    expect(undo.params.plan).toEqual([
      {
        name: "session.stop",
        params: { scope: "agent", reason: "undo of session.start", project: "proj_game" },
      },
      { name: "budget.set", params: { scope: "session", restore: true, project: "proj_game" } },
      { name: "project.switch", params: { back: true } },
    ]);
    await waitFor(() =>
      expect(h.controller.changeLog.get(entries[0]?.id ?? "")?.status).toBe("undone"),
    );
    expect(screen.queryByTestId("m-undo")).toBeNull();
    await waitFor(() => expect(h.service.state.sessions[0]?.status).toBe("killed"), {
      timeout: 4000,
    });
  }, 20_000);

  it("builds the same plan from the controls and asks a question for an unknown project", async () => {
    const h = await createMobileHarness();
    const user = userEvent.setup();
    renderMobile("/remote", h);
    await screen.findByRole("heading", { name: "Remote control" });
    await user.selectOptions(screen.getByTestId("m-switch"), "proj_game");
    await user.type(screen.getByTestId("m-amount"), "15");
    await user.selectOptions(screen.getByTestId("m-until"), "tomorrow");
    await user.click(screen.getByTestId("m-start-session"));
    await user.click(screen.getByTestId("m-preview"));
    const card = await screen.findByTestId("m-card");
    expect(card).toHaveAttribute("data-parts", "3");
    expect(card).toHaveTextContent("Commands: project.switch, budget.set, session.start");
    await user.click(screen.getByTestId("m-cancel"));
    expect(screen.queryByTestId("m-card")).toBeNull();
    expect(postedCalls(h, "/remote/commands")).toHaveLength(0);

    await user.clear(screen.getByTestId("m-say"));
    await user.type(screen.getByTestId("m-say"), "switch to the moon base");
    await user.click(screen.getByTestId("m-say-submit"));
    expect(await screen.findByTestId("m-question")).toHaveTextContent(
      /No project named "moon base"/,
    );
    expect(screen.queryByTestId("m-card")).toBeNull();
  });

  it("a high-risk card says the PC will ask for biometrics; stop everything is the kill verb", async () => {
    const h = await createMobileHarness();
    const user = userEvent.setup();
    renderMobile("/remote", h);
    await screen.findByRole("heading", { name: "Remote control" });
    await user.type(screen.getByTestId("m-say"), "raise the monthly cap to 250 dollars");
    await user.click(screen.getByTestId("m-say-submit"));
    const card = await screen.findByTestId("m-card");
    expect(card).toHaveAttribute("data-risk", "high");
    expect(card).toHaveTextContent(/fingerprint or face/);
    await user.click(screen.getByTestId("m-cancel"));
    await user.click(screen.getByTestId("m-stop-all"));
    await user.click(screen.getByTestId("m-confirm"));
    await waitFor(() => expect(postedCalls(h, "/remote/commands")).toHaveLength(1));
    expect(postedCalls(h, "/remote/commands")[0]?.body).toMatchObject({ command: "kill" });
    await screen.findByTestId("m-result");
    expect(screen.queryByTestId("m-undo")).toBeNull();
  });

  it("the Pause control makes a session.pause card sent with the pause verb", async () => {
    const h = await createMobileHarness();
    const user = userEvent.setup();
    renderMobile("/remote", h);
    await screen.findByRole("heading", { name: "Remote control" });
    await user.click(screen.getByTestId("m-pause"));
    const card = await screen.findByTestId("m-card");
    expect(card).toHaveAttribute("data-parts", "1");
    expect(card).toHaveAttribute("data-risk", "low");
    expect(screen.getByTestId("m-card-text")).toHaveTextContent("Change: the running session.");
    expect(card).toHaveTextContent("Commands: session.pause");
    await user.click(screen.getByTestId("m-confirm"));
    await waitFor(() => expect(postedCalls(h, "/remote/commands")).toHaveLength(1));
    expect(postedCalls(h, "/remote/commands")[0]?.body).toMatchObject({
      command: "pause",
      params: { kind: "plan", wordsUsed: "pause the session", plan: [{ name: "session.pause" }] },
    });
    await screen.findByTestId("m-result");
    // Reversible: Undo would send session.resume.
    expect(h.controller.changeLog.all()[0]?.undoPlan).toEqual([
      { name: "session.resume", params: {} },
    ]);
  });

  it("queues the change offline and sends it when the service is back", async () => {
    const h = await createMobileHarness();
    const user = userEvent.setup();
    let online = true;
    const realFetch = h.env.fetch as NonNullable<typeof h.env.fetch>;
    h.env.fetch = (input, init) => {
      if (!online && !/\/health$/.test(input)) return Promise.reject(new Error("offline"));
      return realFetch(input, init);
    };
    renderMobile("/remote", h);
    await screen.findByRole("heading", { name: "Remote control" });
    await waitFor(() =>
      expect(screen.getByTestId("m-remote-active")).toHaveTextContent("PharmaWatch"),
    );
    online = false;
    await user.type(screen.getByTestId("m-say"), "switch to the game");
    await user.click(screen.getByTestId("m-say-submit"));
    await screen.findByTestId("m-card");
    await user.click(screen.getByTestId("m-confirm"));
    await screen.findByTestId("m-result");
    await waitFor(() => expect(screen.getByTestId("m-sync")).toHaveTextContent(/1 queued/));
    expect(screen.getByTestId("m-notice")).toHaveTextContent(/Offline: the change is queued/);
    expect(h.controller.changeLog.all()[0]?.remoteCommandId).toBeNull();
    online = true;
    await waitFor(() => expect(h.service.state.remoteCommands).toHaveLength(1), { timeout: 4000 });
    expect(h.service.state.remoteCommands[0]?.params).toMatchObject({
      kind: "plan",
      wordsUsed: "switch to the game",
    });
    await waitFor(() => expect(screen.getByTestId("m-sync")).not.toHaveTextContent(/queued/));
  });
});

describe("w8-start-money, wave 8: the phone's Start through the one start check (L4i-left-1)", () => {
  it("a Start the PC refuses above the month's cap shows the Start dialog's sentence on the phone row; no session starts", async () => {
    const said =
      "That is more than what is left of your monthly cap ($1.60). Give the session less, or raise the cap in Settings.";
    const h = await createMobileHarness({ fake: { pcRefusesStart: said } });
    const user = userEvent.setup();
    renderMobile("/remote", h);
    await screen.findByRole("heading", { name: "Remote control" });
    await user.click(screen.getByTestId("m-start-session"));
    await user.click(screen.getByTestId("m-preview"));
    await screen.findByTestId("m-card");
    await user.click(screen.getByTestId("m-confirm"));
    const result = await screen.findByTestId("m-result");
    await waitFor(() => expect(result).toHaveAttribute("data-status", "failed"), { timeout: 4000 });
    expect(screen.getByTestId("m-result-status")).toHaveTextContent("not done on your PC");
    expect(screen.getByTestId("m-result-refused").textContent).toBe(said);
    // fixup-w8-start-money: said once, in words; not again as the row's raw result.
    expect(screen.queryByTestId("m-result-detail")).toBeNull();
    expect(h.service.state.sessions).toHaveLength(0);
    expect(screen.queryByTestId("m-undo")).toBeNull();
  }, 20_000);
});

/**
 * w8i-tests-carried, wave 8 (W8h-wf6-mobile375, never cut: money at the person's boundary): the
 * phone screen at 375 px with no project budget set: the change card the person reads says the
 * budget they gave, "$50.00", as every amount reads. The earlier case asserted the controller's
 * value only, never the rendered card.
 */
describe("w8i-tests-carried, wave 8: the phone's change card reads the amount as given (W8h-wf6-mobile375)", () => {
  const width = Object.getOwnPropertyDescriptor(window, "innerWidth");
  afterEach(() => {
    if (width) Object.defineProperty(window, "innerWidth", width);
  });
  it("at 375 px, 'set the project budget to 50 USD': the card reads from no budget to $50.00, never 'USD'", async () => {
    // w8i-redo-minor-b (W8i-tc-tidy NB6): the width is put back after the case (`afterEach`).
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 375 });
    const h = await createMobileHarness({ fake: {} });
    for (const p of h.service.state.projects) {
      p.budget = { usdMicro: 0 };
      p.spend = { usdMicro: 0 };
    }
    const user = userEvent.setup();
    renderMobile("/remote", h);
    await screen.findByRole("heading", { name: "Remote control" });
    await waitFor(() =>
      expect(screen.getByTestId("m-remote-active")).toHaveTextContent("PharmaWatch"),
    );
    await user.type(screen.getByTestId("m-say"), "set the project budget to 50 USD");
    await user.click(screen.getByTestId("m-say-submit"));
    const card = await screen.findByTestId("m-card");
    const text = screen.getByTestId("m-card-text").textContent ?? "";
    expect(text).toContain("From no budget to $50.00.");
    expect(card.textContent ?? "").not.toMatch(/USD/);
    expect(postedCalls(h, "/remote/commands")).toHaveLength(0);
  }, 20_000);

  it("the next case sees the window's own width again (W8i-tc-tidy NB6)", () => {
    expect(window.innerWidth).toBe(width?.value ?? width?.get?.call(window));
    expect(window.innerWidth).not.toBe(375);
  });
});

/**
 * w8i-redo-minor-b, wave 8 (W8h-wr7-mobilechf; design section 5 rule 7, W8h-st5-chftwo's
 * sibling): every dollar figure the person reads has its two decimals. The phone said "the current
 * budget to $15" (`formatUsd` dropped ".00") and the state service's monthly cap card "From
 * $150 to $250"; the daemon's own budget.set words (packages/commands, `formatUsd`) say
 * "$15.00", and a project budget of 0 is "no budget" there (later #43), never "$0.00".
 */
describe("w8i-redo-minor-b, wave 8: the phone and the state service say an amount with two decimals (W8h-wr7-mobilechf)", () => {
  /** The dollar figures of a text that lack their two decimals. */
  const short = (text: string) =>
    (text.match(/\$\d+(?:\.\d+)?/g) ?? []).filter((m) => !/\.\d{2}$/.test(m));

  it("'give it 15 dollars until tomorrow': the plan card reads $15.00, and so does the card the phone leaves at the state service", async () => {
    const h = await createMobileHarness();
    const user = userEvent.setup();
    renderMobile("/remote", h);
    await screen.findByRole("heading", { name: "Remote control" });
    await waitFor(() =>
      expect(screen.getByTestId("m-remote-active")).toHaveTextContent("PharmaWatch"),
    );
    await user.type(screen.getByTestId("m-say"), SENTENCE);
    await user.click(screen.getByTestId("m-say-submit"));
    await screen.findByTestId("m-card");
    const text = screen.getByTestId("m-card-text").textContent ?? "";
    // Before: "... the current budget to $15, until 06:00."
    expect(text).toContain(
      "2. tonight's session budget for Space game: the current budget to $15.00, until 06:00.",
    );
    expect(short(text)).toEqual([]);
    await user.click(screen.getByTestId("m-confirm"));
    await screen.findByTestId("m-result");
    const kept = h.service.state.remoteCommands.at(-1)?.params.card as {
      parts: { newValue: string; sentence: string }[];
    };
    expect(kept.parts[1]?.newValue).toBe("$15.00");
    expect(kept.parts[1]?.sentence).toBe(
      "Raised tonight's session budget for Space game from the current budget to $15.00, until 06:00. Undo.",
    );
    expect(short(JSON.stringify(kept))).toEqual([]);
  }, 20_000);

  it("a project with no budget: 'set the project budget to 60' reads From no budget to $60.00 and +$60.00, as the daemon says it", async () => {
    const h = await createMobileHarness();
    for (const p of h.service.state.projects) p.budget = { usdMicro: 0 };
    const user = userEvent.setup();
    renderMobile("/remote", h);
    await screen.findByRole("heading", { name: "Remote control" });
    await waitFor(() =>
      expect(screen.getByTestId("m-remote-active")).toHaveTextContent("PharmaWatch"),
    );
    await user.type(screen.getByTestId("m-say"), "set the project budget to 60");
    await user.click(screen.getByTestId("m-say-submit"));
    await screen.findByTestId("m-card");
    const text = screen.getByTestId("m-card-text").textContent ?? "";
    // Before: "From $0 to $60." (two decimals would have made it "$0.00").
    expect(text).toContain("From no budget to $60.00.");
    expect(text).toContain("Spend impact: +$60.00.");
    expect(short(text)).toEqual([]);
    await user.click(screen.getByTestId("m-confirm"));
    await screen.findByTestId("m-result");
    const kept = h.service.state.remoteCommands.at(-1)?.params.card as { sentence: string };
    expect(kept.sentence).toBe(
      "Set the project budget for PharmaWatch from no budget to $60.00. Undo.",
    );
  }, 20_000);

  it("the state service's monthly cap card in the phone's Inbox reads From $150.00 to $250.00", async () => {
    const h = await createMobileHarness();
    renderMobile("/inbox", h);
    const requests = await screen.findAllByTestId("m-request");
    const card = requests.find((r) => r.getAttribute("data-risk") === "high") as HTMLElement;
    const shown = card.textContent ?? "";
    // Before: "Raise the monthly hard ceiling from $150 to $250?" and "From $150 to $250".
    expect(shown).toContain("From $150.00 to $250.00");
    expect(short(shown)).toEqual([]);
  }, 20_000);
});

/**
 * A01 fixup1 (W8j-lce-budgetround, never cut; ADR 0008 amendment of 2026-12-09, point 3): a amount
 * amount the person types on the phone has at most two decimals, as on the desktop. Before, the
 * Remote screen's amount field and its sentence took 0.015: the card said "$0.01" (cut) while
 * the plan sent amountUsd 0.015, so the PC refused a change the person had confirmed on a card
 * that showed another figure. Now the field and the sentence say the one sentence in place and
 * nothing is sent; the controller refuses such a plan at its one send.
 */
describe("A01 fixup1: the phone refuses a dollar amount with more than two decimals (W8j-lce-budgetround)", () => {
  const TWO = "A dollar amount has at most two decimals, like 0.01 or 0.02.";

  it("the amount field: 0.015 says the sentence under the field, shows no card and sends nothing; 0.01 is taken as typed", async () => {
    const h = await createMobileHarness();
    const user = userEvent.setup();
    renderMobile("/remote", h);
    await screen.findByRole("heading", { name: "Remote control" });
    await user.type(screen.getByTestId("m-amount"), "0.015");
    expect(screen.getByTestId("m-amount-problem")).toHaveTextContent(TWO);
    await user.click(screen.getByTestId("m-preview"));
    expect(screen.queryByTestId("m-card")).toBeNull();
    expect(screen.getByTestId("m-remote-error")).toHaveTextContent(TWO);
    // A decimal comma counts the same.
    await user.clear(screen.getByTestId("m-amount"));
    await user.type(screen.getByTestId("m-amount"), "0,015");
    expect(screen.getByTestId("m-amount-problem")).toHaveTextContent(TWO);
    await user.click(screen.getByTestId("m-preview"));
    expect(screen.queryByTestId("m-card")).toBeNull();
    expect(postedCalls(h, "/remote/commands")).toHaveLength(0);

    await user.clear(screen.getByTestId("m-amount"));
    await user.type(screen.getByTestId("m-amount"), "0.01");
    expect(screen.queryByTestId("m-amount-problem")).toBeNull();
    await user.click(screen.getByTestId("m-preview"));
    await screen.findByTestId("m-card");
    expect(screen.getByTestId("m-card-text").textContent ?? "").toContain("to $0.01.");
    await user.click(screen.getByTestId("m-confirm"));
    await screen.findByTestId("m-result");
    const body = postedCalls(h, "/remote/commands")[0]?.body as {
      params: { plan: { name: string; params: Record<string, unknown> }[] };
    };
    expect(body.params.plan[0]).toMatchObject({
      name: "budget.set",
      params: { scope: "session", amountUsd: 0.01 },
    });
  }, 20_000);

  it("what is no amount above zero is said under the field and sends nothing", async () => {
    const h = await createMobileHarness();
    const user = userEvent.setup();
    renderMobile("/remote", h);
    await screen.findByRole("heading", { name: "Remote control" });
    for (const typed of ["abc", "-5", "1e3", "0"]) {
      await user.clear(screen.getByTestId("m-amount"));
      await user.type(screen.getByTestId("m-amount"), typed);
      expect(screen.getByTestId("m-amount-problem")).toHaveTextContent(
        "The budget is an amount in dollars above zero, like 2.40.",
      );
      await user.click(screen.getByTestId("m-preview"));
      expect(screen.queryByTestId("m-card")).toBeNull();
    }
    expect(postedCalls(h, "/remote/commands")).toHaveLength(0);
  }, 20_000);

  for (const said of [
    "set the project budget to 0.015",
    "give it 0.015 dollars until tomorrow",
    "raise the monthly cap to 150.005 dollars",
    "start a session with 2.345 dollars",
    "set the session budget to 0,015",
  ]) {
    it(`the sentence "${said}" is refused in place with the sentence; no card, nothing sent`, async () => {
      const h = await createMobileHarness();
      const user = userEvent.setup();
      renderMobile("/remote", h);
      await screen.findByRole("heading", { name: "Remote control" });
      await waitFor(() =>
        expect(screen.getByTestId("m-remote-active")).toHaveTextContent("PharmaWatch"),
      );
      await user.type(screen.getByTestId("m-say"), said);
      await user.click(screen.getByTestId("m-say-submit"));
      expect(await screen.findByTestId("m-remote-error")).toHaveTextContent(TWO);
      expect(screen.queryByTestId("m-card")).toBeNull();
      expect(screen.queryByTestId("m-question")).toBeNull();
      expect(postedCalls(h, "/remote/commands")).toHaveLength(0);
    }, 20_000);
  }

  it("the phone's chat refuses the same sentence in place and relays nothing to the PC", async () => {
    const h = await createMobileHarness();
    const user = userEvent.setup();
    renderMobile("/chat", h);
    await screen.findByRole("heading", { name: "Chat" });
    await user.type(screen.getByTestId("m-chat-input"), "set the project budget to 0.015");
    await user.click(screen.getByTestId("m-chat-send"));
    expect(await screen.findByText(TWO)).toBeInTheDocument();
    expect(screen.queryByTestId("m-chat-you")).toBeNull();
    expect(postedCalls(h, "/remote/commands")).toHaveLength(0);
  }, 20_000);

  it("the controller's one send refuses a plan with 0.015 and posts nothing, whatever built it", async () => {
    const h = await createMobileHarness();
    renderMobile("/remote", h);
    await screen.findByRole("heading", { name: "Remote control" });
    await waitFor(() =>
      expect(screen.getByTestId("m-remote-active")).toHaveTextContent("PharmaWatch"),
    );
    for (const plan of [
      [{ name: "budget.set", params: { scope: "session", amountUsd: 0.015 } }],
      [{ name: "session.start", params: { runner: "pc", budgetUsd: 4.986 } }],
    ]) {
      await expect(h.controller.sendPlan({ words: "typed", plan, source: "ui" })).rejects.toThrow(
        TWO,
      );
      // With the card a screen built beside it (the card is then not built again): the send
      // still refuses, so a card that says a cut figure never carries the uncut one to the PC.
      const card = buildPlanCard(
        [{ name: "budget.set", params: { scope: "session", amountUsd: 0.01 } }],
        h.controller.cardContext(),
      );
      await expect(
        h.controller.sendPlan({ words: "typed", plan, card, source: "ui" }),
      ).rejects.toThrow(TWO);
    }
    expect(postedCalls(h, "/remote/commands")).toHaveLength(0);
    expect(h.controller.changeLog.all()).toHaveLength(0);
  }, 20_000);

  it("undo of a project budget stored at $0.015 before the rule restores $0.02, the figure its card said", async () => {
    const h = await createMobileHarness();
    for (const p of h.service.state.projects) p.budget = { usdMicro: 15_000 };
    const user = userEvent.setup();
    renderMobile("/remote", h);
    await screen.findByRole("heading", { name: "Remote control" });
    await waitFor(() =>
      expect(screen.getByTestId("m-remote-active")).toHaveTextContent("PharmaWatch"),
    );
    await user.type(screen.getByTestId("m-say"), "set the project budget to 60");
    await user.click(screen.getByTestId("m-say-submit"));
    await screen.findByTestId("m-card");
    expect(screen.getByTestId("m-card-text").textContent ?? "").toContain("From $0.02 to $60.00.");
    await user.click(screen.getByTestId("m-confirm"));
    await screen.findByTestId("m-result");
    const entry = h.controller.changeLog.all()[0];
    expect(entry?.undoPlan).toEqual([
      {
        name: "budget.set",
        params: { scope: "project", restore: true, project: "proj_pharma", amountUsd: 0.02 },
      },
    ]);
  }, 20_000);
});
