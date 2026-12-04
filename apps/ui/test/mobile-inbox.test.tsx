import type { HumanRequestView } from "@forerunner/runtime/daemon/api-types";
import { requestWords } from "@forerunner/runtime/daemon/request-words";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

// The real shell port (`shellBiometric`) runs over a mocked Tauri bridge in the refusal cases.
const bridge = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: bridge.invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));

import {
  type BiometricAssertion,
  type BiometricPort,
  BiometricRefusedError,
  WebCryptoSigner,
} from "../src/api/state-signing.ts";
import { intakeCardOf, intakeCardTotal } from "../src/lib/intake-card.ts";
import { shellBiometric } from "../src/mobile/shell-bridge.ts";
import { answerPromptText } from "../src/mobile/store.tsx";
import { FAKE_REQUESTS } from "./fake-state-service.ts";
import { createHarness, renderApp } from "./helpers.tsx";
import {
  ADMIN_TOKEN,
  createMobileHarness,
  type MobileHarness,
  postedCalls,
  renderMobile,
} from "./mobile-helpers.tsx";

describe("Inbox screen", () => {
  it("names the task and the project of a card (U-073)", async () => {
    const h = await createMobileHarness();
    renderMobile("/inbox", h);
    const requests = await screen.findAllByTestId("m-request");
    const merge = requests.find((r) => r.getAttribute("data-request-id") === "req_merge");
    expect(within(merge as HTMLElement).getByText("PharmaWatch")).toBeInTheDocument();
    expect(within(merge as HTMLElement).getByTestId("m-request-task")).toHaveTextContent(
      "Task: Write the feed parser",
    );
  });

  it("lists approvals first (blocking, then newest) and posts a signed option answer", async () => {
    const h = await createMobileHarness();
    const user = userEvent.setup();
    renderMobile("/inbox", h);
    await screen.findByRole("heading", { name: "Inbox" });
    const requests = await screen.findAllByTestId("m-request");
    expect(requests.map((r) => r.getAttribute("data-request-id"))).toEqual([
      "req_merge",
      "req_cap",
      "req_name",
    ]);
    expect(requests[0]).toHaveAttribute("data-blocking", "true");
    // w8j-plain-words (W8i-mb-phoneraw): the desktop's "Needs you (N)", every open card;
    // before: a "1 blocking" badge.
    expect(screen.getByTestId("m-needs-you-heading")).toHaveTextContent("Needs you (3)");
    await user.click(within(requests[0] as HTMLElement).getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(screen.getAllByTestId("m-request")).toHaveLength(2));
    const call = postedCalls(h, "/requests/req_merge/answer")[0];
    expect(call).toMatchObject({
      signed: true,
      biometric: false,
      body: { version: 1, answer: "Approve" },
    });
    await waitFor(() =>
      expect(screen.getByTestId("m-needs-you-heading")).toHaveTextContent("Needs you (2)"),
    );
    // w8j-plain-words fixup (review B1): the nav badge counts what the heading counts; before,
    // it counted only the blocking cards and was gone here beside "Needs you (2)".
    expect(screen.getByTestId("m-inbox-badge")).toHaveTextContent("2");
  });

  it("asks for biometrics on a high-risk request; confirm sends the flag, cancel sends nothing", async () => {
    const h = await createMobileHarness();
    const user = userEvent.setup();
    renderMobile("/inbox", h);
    const requests = await screen.findAllByTestId("m-request");
    const high = requests[1] as HTMLElement;
    expect(high).toHaveAttribute("data-risk", "high");
    expect(within(high).getByTestId("m-request-high")).toHaveTextContent(/fingerprint or face/);
    // w8j-plain-words fixup (review B2): the change lines are the card's Details, as on the
    // desktop; before, a raw block of them (`m-request-card`) above Details said them again.
    expect(within(high).getByTestId("m-request-details")).toHaveTextContent(
      "From CHF 150.00 to CHF 250.00",
    );
    expect(within(high).queryByTestId("m-request-card")).toBeNull();
    // w8j-plain-words (W8i-mb-fakeceiling): the fake files the row the executor files for a
    // raised monthly cap, so the card reads as the real one: its question and the buttons the
    // daemon words (W8i-mb-capbuttons). Before: "Raise the monthly hard ceiling from ...", with
    // "Confirm" and "Decline", words the service never sends ("ceiling", design section 5).
    expect(within(high).getByTestId("m-request-title")).toHaveTextContent(
      "Raise the monthly cap to CHF 250.00?",
    );
    expect(
      within(high)
        .getAllByTestId("m-option")
        .map((b) => b.textContent),
    ).toEqual(["Approve", "Reject"]);
    expect(
      within(high)
        .getAllByTestId("m-option-explain")
        .map((b) => b.textContent),
    ).toEqual(["Makes the change now.", "Nothing changes."]);
    expect(high.textContent ?? "").not.toMatch(/ceiling|approve on device/i);
    await user.click(within(high).getByRole("button", { name: "Approve" }));
    const dialog = await screen.findByTestId("m-biometric-dialog");
    expect(dialog).toHaveTextContent(/Simulated biometric prompt/);
    await user.click(screen.getByTestId("m-biometric-cancel"));
    await waitFor(() =>
      expect(within(high).getByTestId("m-request-error")).toHaveTextContent(
        /biometric confirmation/,
      ),
    );
    expect(postedCalls(h, "/requests/req_cap/answer")).toHaveLength(0);
    await user.click(within(high).getByRole("button", { name: "Approve" }));
    await screen.findByTestId("m-biometric-dialog");
    await user.click(screen.getByTestId("m-biometric-confirm"));
    await waitFor(() => expect(screen.getAllByTestId("m-request")).toHaveLength(2));
    const call = postedCalls(h, "/requests/req_cap/answer")[0];
    expect(call).toMatchObject({
      signed: true,
      biometric: true,
      body: { version: 1, answer: "Approve" },
    });
    expect(h.service.state.requests.find((r) => r.id === "req_cap")?.status).toBe("answered");
  });

  it("sends a free-text answer and marks a message read with a signed receipt", async () => {
    const h = await createMobileHarness();
    const user = userEvent.setup();
    renderMobile("/inbox", h);
    const requests = await screen.findAllByTestId("m-request");
    const decision = requests[2] as HTMLElement;
    await user.type(within(decision).getByTestId("m-free-text"), "Call it Harbour");
    await user.click(within(decision).getByTestId("m-send-free-text"));
    await waitFor(() => expect(postedCalls(h, "/requests/req_name/answer")).toHaveLength(1));
    expect(postedCalls(h, "/requests/req_name/answer")[0]?.body).toEqual({
      version: 1,
      answer: "Call it Harbour",
    });
    const messages = screen.getAllByTestId("m-message");
    expect(messages[0]).toHaveAttribute("data-read", "false");
    await user.click(screen.getByTestId("m-mark-read"));
    await waitFor(() =>
      expect(screen.getAllByTestId("m-message")[0]).toHaveAttribute("data-read", "true"),
    );
    expect(postedCalls(h, "/messages/msg_handoff/receipt")[0]).toMatchObject({
      signed: true,
      body: { state: "read" },
    });
  });

  it("reloads when the live change feed reports a new request, with an in-app notice", async () => {
    const h = await createMobileHarness({ env: { live: true } });
    renderMobile("/inbox", h);
    await screen.findAllByTestId("m-request");
    await h.service.app.request("http://state.test/__test/request", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${h.service.adminToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        id: "req_new",
        why: "Deploy to staging?",
        blocking: true,
        risk: "medium",
      }),
    });
    await waitFor(() => expect(screen.getAllByTestId("m-request")).toHaveLength(4), {
      timeout: 3000,
    });
    expect(screen.getAllByTestId("m-request")[0]).toHaveAttribute("data-request-id", "req_new");
    await waitFor(() =>
      expect(screen.getByTestId("m-push-notice")).toHaveTextContent(/Approval needed/),
    );
  });
});

/**
 * android.yml run 39952987240 (API 30 emulator, no fingerprint enrolled): after Confirm on the
 * high-risk card, `m-request-error` never appeared. Each case below drives the Inbox screen
 * with a biometric port that fails the way the real path can (brief candidates 1 to 5) and
 * asserts what the emulator smoke asserts: the refusal names the biometric step, it carries
 * the `m-request-error` test id inside the card that holds `m-request-high`, and no answer
 * leaves the phone. The harness polls the inbox every 40 ms, so every case also runs with the
 * card re-rendered underneath the refusal.
 */
describe("Inbox screen: a high-risk answer on a phone that cannot confirm is refused", () => {
  function port(assert: BiometricPort["assert"]): BiometricPort {
    return { available: async () => false, assert };
  }

  /** The card the runner's locator picks: the `m-request` that contains `m-request-high`. */
  function highCard(): HTMLElement {
    const cards = screen
      .getAllByTestId("m-request")
      .filter((c) => within(c).queryByTestId("m-request-high") !== null);
    expect(cards).toHaveLength(1);
    return cards[0] as HTMLElement;
  }

  async function confirmAndExpectRefusal(
    biometric: BiometricPort,
    options: { biometricTimeoutMs?: number; text?: RegExp } = {},
  ): Promise<{ h: MobileHarness; card: HTMLElement; error: HTMLElement }> {
    const h = await createMobileHarness({
      env: { biometric, biometricTimeoutMs: options.biometricTimeoutMs ?? 5_000 },
    });
    const user = userEvent.setup();
    renderMobile("/inbox", h);
    await screen.findAllByTestId("m-request");
    const card = highCard();
    expect(card).toHaveAttribute("data-request-id", "req_cap");
    await user.click(within(card).getByRole("button", { name: "Approve" }));
    const error = await within(card).findByTestId("m-request-error", {}, { timeout: 4_000 });
    expect(error).toHaveTextContent(/biometric/i);
    if (options.text) expect(error).toHaveTextContent(options.text);
    // The same card (not a remount) holds exactly one refusal; the buttons are usable again.
    expect(card.isConnected).toBe(true);
    expect(highCard()).toBe(card);
    expect(within(card).getAllByTestId("m-request-error")).toHaveLength(1);
    await waitFor(() =>
      expect(within(card).getByRole("button", { name: "Approve" })).toBeEnabled(),
    );
    expect(postedCalls(h, "/requests/req_cap/answer")).toHaveLength(0);
    expect(h.service.state.requests.find((r) => r.id === "req_cap")?.status).toBe("open");
    return { h, card, error };
  }

  it("candidate 1: a port that resolves null (status not available) shows the refusal", async () => {
    const assert = vi.fn(async (_reason: string): Promise<BiometricAssertion | null> => null);
    const { h } = await confirmAndExpectRefusal(port(assert), {
      text: /needs a biometric confirmation/,
    });
    expect(assert).toHaveBeenCalledTimes(1);
    // sk-carried-nc (W8j-pm5-phonebiometric): the answer tapped, not "Confirm: ...?".
    expect(assert.mock.calls[0]?.[0]).toBe("Approve: Raise the monthly cap to CHF 250.00");
    h.controller.close();
  });

  it("candidate 1, real shell port: assert_biometric resolves `asserted: false, reason: Biometrics not enrolled.`", async () => {
    bridge.invoke.mockReset();
    bridge.invoke.mockImplementation(async (cmd: string) => {
      if (cmd === "assert_biometric") {
        return {
          asserted: false,
          at: "2026-10-20T10:00:00.000Z",
          method: "unavailable",
          reason: "Biometrics not enrolled.",
        };
      }
      throw new Error(`unexpected command ${cmd}`);
    });
    const { h } = await confirmAndExpectRefusal(shellBiometric, {
      text: /biometric confirmation \(Biometrics not enrolled\.\)/,
    });
    expect(bridge.invoke).toHaveBeenCalledWith("assert_biometric", {
      reason: "Approve: Raise the monthly cap to CHF 250.00",
    });
    h.controller.close();
  });

  it("candidate 2: a rejection with the plugin's error object, a string, an Error, or a synchronous throw", async () => {
    const failures: Array<[BiometricPort["assert"], RegExp]> = [
      [
        async () => Promise.reject({ message: "not confirmed: user cancel", code: "userCancel" }),
        /not confirmed: user cancel/,
      ],
      [async () => Promise.reject("not confirmed: authentication failed"), /authentication failed/],
      [
        async () => Promise.reject(new BiometricRefusedError("Biometrics not enrolled.")),
        /Biometrics not enrolled\./,
      ],
      [
        () => {
          throw new TypeError("the plugin is not ready");
        },
        /the plugin is not ready/,
      ],
    ];
    for (const [assert, text] of failures) {
      const { h, card } = await confirmAndExpectRefusal(port(assert), { text });
      expect(card).toBeInTheDocument();
      h.controller.close();
      document.body.innerHTML = "";
    }
  });

  it("candidate 3: a prompt that never settles ends in the refusal after the bounded wait", async () => {
    const assert = vi.fn(() => new Promise<BiometricAssertion | null>(() => {}));
    const h = await createMobileHarness({
      env: { biometric: port(assert), biometricTimeoutMs: 300 },
    });
    const user = userEvent.setup();
    renderMobile("/inbox", h);
    await screen.findAllByTestId("m-request");
    const card = highCard();
    await user.click(within(card).getByRole("button", { name: "Approve" }));
    // While the prompt is open: busy, no refusal yet, nothing sent.
    expect(within(card).getByRole("button", { name: "Approve" })).toBeDisabled();
    expect(within(card).queryByTestId("m-request-error")).toBeNull();
    const error = await within(card).findByTestId("m-request-error", {}, { timeout: 3_000 });
    expect(error).toHaveTextContent(
      /needs a biometric confirmation \(the prompt did not answer within 300 ms\)/,
    );
    expect(within(card).getByRole("button", { name: "Approve" })).toBeEnabled();
    expect(postedCalls(h, "/requests/req_cap/answer")).toHaveLength(0);
    h.controller.close();
  });

  it("candidate 3, simulated prompt: the bound closes the open dialog with the refusal", async () => {
    // The web build's visible stand-in waits for the human; when the bound runs out the card
    // refuses, and the dialog must not stay up asking to confirm what was already refused.
    const h = await createMobileHarness({ env: { biometricTimeoutMs: 300 } });
    const user = userEvent.setup();
    renderMobile("/inbox", h);
    await screen.findAllByTestId("m-request");
    const card = highCard();
    await user.click(within(card).getByRole("button", { name: "Approve" }));
    expect(await screen.findByTestId("m-biometric-dialog")).toHaveTextContent(
      /Simulated biometric prompt/,
    );
    const error = await within(card).findByTestId("m-request-error", {}, { timeout: 3_000 });
    expect(error).toHaveTextContent(/the prompt did not answer within 300 ms/);
    expect(screen.queryByTestId("m-biometric-dialog")).toBeNull();
    expect(h.controller.state.biometricPrompt).toBeNull();
    expect(postedCalls(h, "/requests/req_cap/answer")).toHaveLength(0);
    // The card's buttons work again: a second Confirm opens a fresh dialog that can pass.
    await user.click(within(card).getByRole("button", { name: "Approve" }));
    await user.click(await screen.findByTestId("m-biometric-confirm"));
    await waitFor(() => expect(postedCalls(h, "/requests/req_cap/answer")).toHaveLength(1));
    expect(postedCalls(h, "/requests/req_cap/answer")[0]).toMatchObject({ biometric: true });
    h.controller.close();
  });

  it("candidate 3, default limit: the wait is bounded at 60 s, inside the smoke's 180 s", async () => {
    const { BIOMETRIC_TIMEOUT_MS } = await import("../src/mobile/store.tsx");
    expect(BIOMETRIC_TIMEOUT_MS).toBe(60_000);
    expect(BIOMETRIC_TIMEOUT_MS).toBeLessThan(180_000);
  });

  it("candidate 3, late success: an assertion that arrives after the limit is dropped and sends nothing", async () => {
    let late: (a: BiometricAssertion) => void = () => {};
    const signer = await WebCryptoSigner.generate();
    const assert = () =>
      new Promise<BiometricAssertion | null>((resolve) => {
        late = resolve;
      });
    const h = await createMobileHarness({
      env: { signer, biometric: port(assert), biometricTimeoutMs: 200 },
    });
    const user = userEvent.setup();
    renderMobile("/inbox", h);
    await screen.findAllByTestId("m-request");
    const card = highCard();
    await user.click(within(card).getByRole("button", { name: "Approve" }));
    await within(card).findByTestId("m-request-error", {}, { timeout: 3_000 });
    late({
      asserted: true,
      at: "2026-10-20T10:00:00.000Z",
      method: "android-biometric",
      ticket: signer.tickets?.issue() ?? "",
    });
    await new Promise((r) => setTimeout(r, 150));
    expect(postedCalls(h, "/requests/req_cap/answer")).toHaveLength(0);
    expect(within(card).getByTestId("m-request-error")).toHaveTextContent(/biometric/);
    h.controller.close();
  });

  it("candidate 4: the refusal carries the m-request-error test id and survives inbox reloads", async () => {
    const { h, card, error } = await confirmAndExpectRefusal(port(async () => null));
    // A reload from the change feed or a Refresh re-renders the list; the card keeps its refusal.
    await h.controller.loadInbox();
    await h.controller.refresh();
    await new Promise((r) => setTimeout(r, 120)); // three poll cycles of the harness
    expect(highCard()).toBe(card);
    expect(within(card).getByTestId("m-request-error")).toBe(error);
    expect(error).toHaveAttribute("role", "alert");
    expect(error).toHaveTextContent(/biometric/i);
    h.controller.close();
  });

  it("candidate 5: the shell's IPC rejects with a permission error; the refusal names it, nothing is swallowed", async () => {
    bridge.invoke.mockReset();
    bridge.invoke.mockImplementation(async () => {
      throw "biometric.status not allowed. Permissions associated with this command: biometric:allow-status";
    });
    const { h } = await confirmAndExpectRefusal(shellBiometric, {
      text: /the shell's prompt failed: biometric\.status not allowed/,
    });
    h.controller.close();
  });

  it("happy path: an enrolled phone whose prompt passes sends the answer signed with the assertion", async () => {
    const signer = await WebCryptoSigner.generate();
    const assert = vi.fn(
      async (): Promise<BiometricAssertion> => ({
        asserted: true,
        at: "2026-10-20T10:00:00.000Z",
        method: "android-biometric",
        ticket: signer.tickets?.issue() ?? "",
      }),
    );
    const h = await createMobileHarness({ env: { signer, biometric: port(assert) } });
    const user = userEvent.setup();
    renderMobile("/inbox", h);
    await screen.findAllByTestId("m-request");
    await user.click(within(highCard()).getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(postedCalls(h, "/requests/req_cap/answer")).toHaveLength(1));
    expect(postedCalls(h, "/requests/req_cap/answer")[0]).toMatchObject({
      signed: true,
      biometric: true,
      body: { version: 1, answer: "Approve" },
    });
    await waitFor(() => expect(screen.getAllByTestId("m-request")).toHaveLength(2));
    expect(screen.queryByTestId("m-request-error")).toBeNull();
    h.controller.close();
  });
});

/**
 * w8j-plain-words, wave 8 (W8i-mb-phoneraw; design §5, no raw states): the phone's Inbox showed
 * the agent's raw `why` ("Retry ladder exhausted ... attempt(s) (ceiling opus) on task <id>"),
 * the steps with their "[high]" labels, and "medium risk", "approval" and "blocking" badges,
 * where the desktop's Inbox shows the card's words: a title, a body, its buttons each with a line
 * of what happens, and the steps under Details. At 375 px, the phone card shows what the desktop
 * card shows for the same card (`requestView`, the daemon's and now the service's words).
 */
describe("w8j-plain-words, wave 8: the phone's card says what the desktop's says (W8i-mb-phoneraw)", () => {
  const width = Object.getOwnPropertyDescriptor(window, "innerWidth");
  afterEach(() => {
    if (width) Object.defineProperty(window, "innerWidth", width);
  });

  const signoff: HumanRequestView = {
    id: "req_signoff",
    projectId: "proj_pharma",
    projectName: "PharmaWatch",
    taskId: "task_1",
    taskTitle: "Write the feed parser",
    sessionId: null,
    kind: "approval",
    why: 'Retry ladder exhausted for "Write the feed parser" after 4 failed attempt(s) (ceiling opus) on task task_1',
    steps: ["[high] No tests for errors", "[low] Typo in the readme"],
    options: ["Try again", "Mark done anyway", "Cancel task"],
    blocking: true,
    risk: "medium",
    changeCard: {
      key: "critic:signoff",
      title: '"Write the feed parser" failed 4 times',
      said: "I could not complete this task. The work needs something I do not have here.",
      said_by: "designer",
      reason: "failed",
    },
    status: "open",
    answer: null,
    createdAt: "2026-10-20T08:00:00.000Z",
    version: 1,
  };

  it("at 375 px: the title, body, buttons and their lines are the desktop's; no raw why, step labels, risk, kind or blocking badge", async () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 375 });
    const h = await createMobileHarness();
    h.service.state.requests.unshift(structuredClone(signoff));
    // The words the desktop's Inbox renders for this card (`requestView` fills them from
    // `requestWords`; services/state-api's routes case checks the service sends the same).
    const desktop = requestWords(
      {
        kind: "approval",
        why: signoff.why,
        steps: signoff.steps,
        options: signoff.options,
        change_card: signoff.changeCard as never,
        status: "open",
        answer: null,
      },
      { projectName: "PharmaWatch", taskTitle: "Write the feed parser" },
    );
    const user = userEvent.setup();
    renderMobile("/inbox", h);
    const cards = await screen.findAllByTestId("m-request");
    const card = cards.find(
      (c) => c.getAttribute("data-request-id") === "req_signoff",
    ) as HTMLElement;
    expect(within(card).getByTestId("m-request-title")).toHaveTextContent(
      '"Write the feed parser" failed 4 times',
    );
    expect(within(card).getByTestId("m-request-title").textContent).toBe(desktop.title);
    expect(within(card).getByTestId("m-request-body").textContent).toBe(desktop.body);
    expect(
      within(card)
        .getAllByTestId("m-option")
        .map((b) => b.textContent),
    ).toEqual((desktop.choices ?? []).map((c) => c.label));
    expect(
      within(card)
        .getAllByTestId("m-option-explain")
        .map((e) => e.textContent),
    ).toEqual((desktop.choices ?? []).flatMap((c) => (c.explain ? [c.explain] : [])));
    // The steps are under Details, in words, as on the desktop.
    expect(within(card).getByTestId("m-request-details")).not.toHaveAttribute("open");
    expect(
      within(card)
        .getAllByTestId("m-request-detail")
        .map((d) => d.textContent),
    ).toEqual(desktop.details);
    const text = card.textContent ?? "";
    expect(text).not.toMatch(/Retry ladder|attempt\(s\)|ceiling|task_1|\[high\]|\[low\]/);
    expect(text).not.toMatch(/medium risk|\bapproval\b|not blocking|\bblocking\b/);
    // This card takes only its buttons (`reply: "none"`): no text box.
    expect(desktop.reply).toBe("none");
    expect(within(card).queryByTestId("m-free-text")).toBeNull();
    // The header counts what needs the person, as the desktop's does.
    expect(screen.getByTestId("m-needs-you-heading")).toHaveTextContent("Needs you (4)");
    expect(screen.queryByTestId("m-blocking-count")).toBeNull();
    // Cancel task is asked once, with the desktop's sentence, before anything is sent.
    await user.click(within(card).getByRole("button", { name: "Cancel task" }));
    const cancel = (desktop.choices ?? []).find((c) => c.label === "Cancel task");
    expect(within(card).getByTestId("m-choice-confirm")).toHaveTextContent(cancel?.confirm ?? "");
    expect(postedCalls(h, "/requests/req_signoff/answer")).toHaveLength(0);
    await user.click(within(card).getByTestId("m-choice-confirm-yes"));
    await waitFor(() => expect(postedCalls(h, "/requests/req_signoff/answer")).toHaveLength(1));
    expect(postedCalls(h, "/requests/req_signoff/answer")[0]?.body).toEqual({
      version: 1,
      answer: "Cancel task",
    });
  }, 20_000);

  /**
   * w8j-plain-words fixup (review B1): the heading counted every open card ("Needs you (3)")
   * while the nav badge beside it still counted only the blocking ones ("Inbox 1", read as
   * "1 blocking"). The desktop's badge counts what its heading counts. With a blocking card and
   * two that do not block open at once, the phone's badge says the heading's number, in words.
   */
  it("the nav badge counts what the Needs you heading counts, with blocking and other cards open at once", async () => {
    const h = await createMobileHarness();
    const user = userEvent.setup();
    renderMobile("/inbox", h);
    const cards = await screen.findAllByTestId("m-request");
    expect(cards.map((c) => c.getAttribute("data-blocking"))).toEqual(["true", "false", "false"]);
    const heading = () => screen.getByTestId("m-needs-you-heading").textContent ?? "";
    const badge = () => screen.getByTestId("m-inbox-badge");
    expect(heading()).toBe("Needs you (3)");
    await waitFor(() => expect(badge()).toHaveTextContent("3"));
    expect(badge()).toHaveAttribute("aria-label", "3 need you");
    // A card that does not block, answered: both say 2.
    const name = cards.find((c) => c.getAttribute("data-request-id") === "req_name") as HTMLElement;
    await user.type(within(name).getByTestId("m-free-text"), "Harbour");
    await user.click(within(name).getByTestId("m-send-free-text"));
    await waitFor(() => expect(heading()).toBe("Needs you (2)"));
    expect(badge()).toHaveTextContent("2");
    expect(badge()).toHaveAttribute("aria-label", "2 need you");
    // The blocking card, answered: one card is left, and the badge still says it.
    const merge = screen
      .getAllByTestId("m-request")
      .find((c) => c.getAttribute("data-request-id") === "req_merge") as HTMLElement;
    await user.click(within(merge).getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(heading()).toBe("Needs you (1)"));
    expect(badge()).toHaveTextContent("1");
    expect(badge()).toHaveAttribute("aria-label", "1 needs you");
    expect(screen.getByTestId("m-nav").textContent ?? "").not.toMatch(/blocking/);
    h.controller.close();
  }, 20_000);

  /**
   * w8j-plain-words fixup (review B2): a change card (the monthly cap's) showed its raw
   * `renderCard` lines in an always-open monospace block above Details, which then said the
   * same change again; the desktop shows the title, Details (closed) with the change lines and
   * the buttons with their lines. At 375 px the phone card reads as the desktop's card for the
   * same request, word for word; the one line it adds says what the phone itself does before
   * it sends the answer (the fingerprint), with no risk label (the risk is in Details).
   */
  it("at 375 px: a change card reads as the desktop's card for the same request, with no raw block", async () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 375 });
    const cap = structuredClone(FAKE_REQUESTS.find((r) => r.id === "req_cap") as HumanRequestView);
    // Text a person sees on a card: the time beside it is left out (each screen reads its own
    // clock), so is a phone-only line the case names.
    const seen = (card: HTMLElement, leave: string[] = []): string => {
      const copy = card.cloneNode(true) as HTMLElement;
      for (const n of copy.querySelectorAll("span.ml-auto")) n.remove();
      for (const id of leave)
        for (const n of copy.querySelectorAll(`[data-testid="${id}"]`)) n.remove();
      return copy.textContent ?? "";
    };

    // The desktop's Inbox for this request.
    const desk = createHarness();
    desk.daemon.state.requests.splice(0, desk.daemon.state.requests.length, structuredClone(cap));
    renderApp("/inbox", desk);
    const deskCard = (await screen.findAllByTestId("request")).find(
      (c) => c.getAttribute("data-request-id") === "req_cap",
    ) as HTMLElement;
    const deskText = seen(deskCard);
    const deskDetails = within(deskCard).getByTestId("request-details");
    expect(deskDetails).not.toHaveAttribute("open");
    expect(within(deskCard).getByTestId("request-title")).toHaveTextContent(
      "Raise the monthly cap to CHF 250.00?",
    );
    expect(deskText).toContain("From CHF 150.00 to CHF 250.00.");
    cleanup();

    // The phone's Inbox for the same request.
    const h = await createMobileHarness();
    h.service.state.requests.splice(0, h.service.state.requests.length, structuredClone(cap));
    renderMobile("/inbox", h);
    const card = (await screen.findAllByTestId("m-request")).find(
      (c) => c.getAttribute("data-request-id") === "req_cap",
    ) as HTMLElement;
    // No raw block: no monospace text, and each change line is said once, under Details.
    expect(within(card).queryByTestId("m-request-card")).toBeNull();
    expect(card.querySelector("pre")).toBeNull();
    const details = within(card).getByTestId("m-request-details");
    expect(details).not.toHaveAttribute("open");
    expect((card.textContent ?? "").split("From CHF 150.00 to CHF 250.00.").length - 1).toBe(1);
    expect(details).toHaveTextContent("From CHF 150.00 to CHF 250.00.");
    // Word for word the desktop's card, but for the phone's own fingerprint line.
    expect(seen(card, ["m-request-high"])).toBe(deskText);
    expect(within(card).getByTestId("m-request-high").textContent).toBe(
      "This phone asks for your fingerprint or face before it sends your answer.",
    );
    expect(card.textContent ?? "").not.toMatch(/High risk:/);
    h.controller.close();
  }, 20_000);

  it("the next case sees the window's own width again", () => {
    expect(window.innerWidth).not.toBe(375);
  });
});

/**
 * sk-carried-nc (W8j-fxpw-phoneinbox, never cut): the restart's Update about an interrupted
 * session offers Continue on the phone, as on the desktop (the state service now sends the
 * desktop's `action`; services/state-api/test/routes.test.ts reads it). The press shows the
 * start's card on the Remote screen, with what is left of that session's budget, and sends it
 * only after Confirm. Before, the phone showed the Update's text and Mark read only.
 */
/** The state service's line (`PHONE_CONTINUE_LINE`, services/state-api/src/views.ts). */
const PHONE_CONTINUE_LINE =
  "Shows a start on your computer with what is left of that session's budget, for your yes.";

describe("sk-carried-nc: a crash Update's Continue on the phone (W8j-fxpw-phoneinbox)", () => {
  it("shows Continue with its line; the press shows the start's card with the CHF left and sends it after Confirm", async () => {
    const h = await createMobileHarness();
    h.service.state.messages.unshift({
      id: "msg_crash",
      fromAgentId: "agent_j",
      fromAgentName: "J's agent",
      toAgentId: null,
      toHumanId: "human_j",
      projectId: "proj_game",
      taskId: null,
      type: "info",
      body: 'Your last session was interrupted when Forerunner closed. "Draw the ship" is ready again.',
      requiresAck: false,
      deliveredAt: null,
      readAt: null,
      actedAt: null,
      createdAt: "2026-10-20T07:00:00.000Z",
      action: {
        kind: "continue",
        label: "Continue",
        explain: PHONE_CONTINUE_LINE,
        projectId: "proj_game",
        sessionId: "sess_cut",
        budgetLeft: { usdMicro: 4_000_000, chfMicro: 3_204_999 },
      },
    });
    const user = userEvent.setup();
    renderMobile("/inbox", h);
    const button = await screen.findByTestId("m-message-continue");
    expect(button).toHaveTextContent("Continue");
    expect(screen.getByTestId("m-message-continue-explain")).toHaveTextContent(PHONE_CONTINUE_LINE);
    // Only the crash Update offers it.
    expect(screen.getAllByTestId("m-message-continue")).toHaveLength(1);
    await user.click(button);

    const card = await screen.findByTestId("m-card");
    const text = screen.getByTestId("m-card-text").textContent ?? "";
    // Whole cents, never more than is left: CHF 3.20 of 3.204999.
    expect(text).toContain("Change: a session on Space game on your PC.");
    expect(text).toContain("From no session to running with a budget of CHF 3.20.");
    expect(card).toHaveTextContent("Commands: session.start");
    expect(postedCalls(h, "/remote/commands")).toHaveLength(0);

    await user.click(screen.getByTestId("m-confirm"));
    await screen.findByTestId("m-result");
    const calls = postedCalls(h, "/remote/commands");
    expect(calls).toHaveLength(1);
    const body = calls[0]?.body as {
      target: string;
      command: string;
      params: { plan: { name: string; params: Record<string, unknown> }[] };
    };
    expect(body.target).toBe("pc");
    expect(body.command).toBe("start");
    expect(body.params.plan).toEqual([
      {
        name: "session.start",
        params: {
          project: "proj_game",
          runner: "pc",
          reason: "Continue after Forerunner closed",
          budgetChf: 3.2,
        },
      },
    ]);
  });
});

/**
 * sk-carried-nc (W8j-pm5-phonebiometric, never cut: money). After the person tapped Reject on
 * "Raise the monthly cap to CHF 250.00?", the fingerprint or face prompt read "Confirm: Raise the
 * monthly cap to CHF 250.00?": the answer sent was Reject, but the person was asked to confirm the
 * raise they refused, and one who then tapped Cancel to block the raise sent nothing. The prompt
 * now says the answer it sends and the question it answers, by the button tapped: the web
 * build's prompt (the dialog the phone shows outside the shell) and the shell's (what
 * `assert_biometric` passes to the platform prompt), at 375 px, one case per answer.
 */
describe("sk-carried-nc: the fingerprint or face prompt says the answer it sends (W8j-pm5-phonebiometric)", () => {
  const width = Object.getOwnPropertyDescriptor(window, "innerWidth");
  afterEach(() => {
    if (width) Object.defineProperty(window, "innerWidth", width);
    bridge.invoke.mockReset();
  });

  function capCard(): HTMLElement {
    const card = screen
      .getAllByTestId("m-request")
      .find((c) => c.getAttribute("data-request-id") === "req_cap");
    expect(card).toBeDefined();
    return card as HTMLElement;
  }

  for (const [answer, other] of [
    ["Reject", "Approve"],
    ["Approve", "Reject"],
  ] as const) {
    it(`at 375 px, ${answer}: the prompt reads "${answer}: Raise the monthly cap to CHF 250.00" and ${answer} is sent once it passes`, async () => {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: 375 });
      const h = await createMobileHarness();
      const user = userEvent.setup();
      renderMobile("/inbox", h);
      await screen.findAllByTestId("m-request");
      await user.click(within(capCard()).getByRole("button", { name: answer }));
      const dialog = await screen.findByTestId("m-biometric-dialog");
      // Before: "Confirm: Raise the monthly cap to CHF 250.00?" for either answer.
      expect(dialog).toHaveTextContent(`${answer}: Raise the monthly cap to CHF 250.00`);
      expect(dialog.textContent ?? "").not.toMatch(/Confirm: /);
      expect(dialog.textContent ?? "").not.toContain(`${other}:`);
      expect(h.controller.state.biometricPrompt?.reason).toBe(
        `${answer}: Raise the monthly cap to CHF 250.00`,
      );
      // Cancel sends nothing, whichever answer was tapped.
      await user.click(screen.getByTestId("m-biometric-cancel"));
      await within(capCard()).findByTestId("m-request-error");
      expect(postedCalls(h, "/requests/req_cap/answer")).toHaveLength(0);
      // The same answer again, confirmed: the answer the prompt named is the one sent.
      await user.click(within(capCard()).getByRole("button", { name: answer }));
      expect(await screen.findByTestId("m-biometric-dialog")).toHaveTextContent(
        `${answer}: Raise the monthly cap to CHF 250.00`,
      );
      await user.click(screen.getByTestId("m-biometric-confirm"));
      await waitFor(() => expect(postedCalls(h, "/requests/req_cap/answer")).toHaveLength(1));
      expect(postedCalls(h, "/requests/req_cap/answer")[0]).toMatchObject({
        biometric: true,
        body: { version: 1, answer },
      });
      h.controller.close();
    }, 20_000);

    it(`at 375 px, ${answer} through the shell: assert_biometric is asked with "${answer}: Raise the monthly cap to CHF 250.00"`, async () => {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: 375 });
      bridge.invoke.mockImplementation(async (cmd: string) => {
        if (cmd === "assert_biometric") {
          return {
            asserted: false,
            at: "2026-12-04T10:00:00.000Z",
            method: "biometric",
            reason: "not confirmed: user cancel",
          };
        }
        throw new Error(`unexpected command ${cmd}`);
      });
      const h = await createMobileHarness({ env: { biometric: shellBiometric } });
      const user = userEvent.setup();
      renderMobile("/inbox", h);
      await screen.findAllByTestId("m-request");
      await user.click(within(capCard()).getByRole("button", { name: answer }));
      await within(capCard()).findByTestId("m-request-error");
      // Before: [{ reason: "Confirm: Raise the monthly cap to CHF 250.00?" }].
      expect(
        bridge.invoke.mock.calls.filter(([cmd]) => cmd === "assert_biometric").map(([, a]) => a),
      ).toEqual([{ reason: `${answer}: Raise the monthly cap to CHF 250.00` }]);
      expect(postedCalls(h, "/requests/req_cap/answer")).toHaveLength(0);
      h.controller.close();
    }, 20_000);
  }

  it("the prompt's words for typed words, a choice with words, and a cloud runner unlock", () => {
    const cap = {
      title: "Raise the monthly cap to CHF 250.00?",
      why: "the monthly cap",
      choices: [
        { label: "Approve", explain: null, tone: "primary", confirm: null, input: null },
        { label: "Reject", explain: null, tone: "secondary", confirm: null, input: null },
        { label: "Not now", explain: null, tone: "secondary", confirm: null, input: "text" },
      ],
      options: ["approve on device", "reject"],
    } as Pick<HumanRequestView, "title" | "why" | "choices" | "options">;
    expect(answerPromptText(cap, "Reject")).toBe("Reject: Raise the monthly cap to CHF 250.00");
    expect(answerPromptText(cap, { choice: "Not now", text: "next month" })).toBe(
      "Not now: Raise the monthly cap to CHF 250.00",
    );
    expect(answerPromptText(cap, "only to CHF 200")).toBe(
      'Send "only to CHF 200" as your answer to: Raise the monthly cap to CHF 250.00',
    );
    // An older service's card: its options are the buttons.
    expect(answerPromptText({ ...cap, choices: undefined }, "reject")).toBe(
      "reject: Raise the monthly cap to CHF 250.00",
    );
    const unlock = { ...cap, title: "Unlock the cloud runner's vault?", choices: [] };
    expect(answerPromptText(unlock, "deny", "Deny")).toBe("Deny: Unlock the cloud runner's vault");
    expect(answerPromptText(unlock, { wrapped: "…" }, "Unlock")).toBe(
      "Unlock: Unlock the cloud runner's vault",
    );
    expect(answerPromptText(unlock, { wrapped: "…" })).toBe(
      "Send your answer to: Unlock the cloud runner's vault",
    );
    // Never longer than the shell passes on (200 characters).
    const long = { ...cap, title: `${"A very long question ".repeat(20)}?` };
    expect(answerPromptText(long, "x".repeat(300)).length).toBeLessThanOrEqual(200);
  });
});

/**
 * sk-carried-nc (W8j-pm5-phoneplan, never cut: the phone's plan card no longer said what it writes
 * or what it costs). At d639a9e5 the phone showed 'Plan for "Phone check": 2 tasks', "Nothing is
 * written until you approve it." and the button, with no task, no figure and no decision, while
 * the desktop's card lists each task with its figure, the total and the decision. The phone's card
 * drew only the view's details, and the state service's view of a plan card has none: the desktop
 * draws the plan from the change card. The phone now reads the plan with the desktop's helper
 * (`lib/intake-card.ts`), and the service's view carries each task's figure as the daemon priced
 * the card when it filed it (`plan_figures`, `storedPlanTaskViews`), never the plan's own guess.
 */
describe("sk-carried-nc: the phone's plan card lists the tasks, their figures, the total and the decision (W8j-pm5-phoneplan)", () => {
  const width = Object.getOwnPropertyDescriptor(window, "innerWidth");
  afterEach(() => {
    if (width) Object.defineProperty(window, "innerWidth", width);
  });

  const plan: HumanRequestView = {
    id: "req_plan",
    projectId: "proj_pharma",
    projectName: "Phone check",
    taskId: null,
    taskTitle: null,
    sessionId: "sess_plan",
    kind: "approval",
    why: 'Intake for "Phone check": 0 milestones, 2 tasks, 2 docs and a first-session plan of 2 tasks.',
    steps: ["Docs: README.md, docs/decisions/0001-phone-check.md"],
    options: ["Approve and start", "Change the plan", "Reject"],
    blocking: true,
    risk: "medium",
    changeCard: {
      key: "intake:proj_pharma",
      project_id: "proj_pharma",
      docs_target: "workspace",
      cost_usd_micro: 12_000,
      applied_at: null,
      // What the daemon priced each task at when it filed the card (the desktop's figures then).
      plan_figures: { check: 137_500, readme: 150_000 },
      proposal: {
        plan: {
          reason: "planned from the brief",
          milestones: [],
          tasks: [
            {
              key: "check",
              title: "Check the page loads",
              outcome: "it loads",
              acceptanceCriteria: [],
              priority: "medium",
              dependsOn: [],
              specialist: "tester",
            },
            {
              key: "readme",
              title: "Write the README",
              outcome: "a README",
              acceptanceCriteria: [],
              priority: "low",
              dependsOn: [],
              specialist: "writer",
            },
          ],
        },
        docs: {
          "README.md": "# Phone check\n",
          "docs/decisions/0001-phone-check.md":
            "# 1. Phone check\n\nDecision: Keep the page plain HTML with no build step.\n",
        },
        firstSession: {
          summary: "Check first.",
          // The plan's own bounded guess: never a figure the card shows (BA-6).
          items: [
            { key: "check", estimateUsdMicro: 400_000 },
            { key: "readme", estimateUsdMicro: 300_000 },
          ],
        },
      },
    },
    status: "open",
    answer: null,
    createdAt: "2026-10-20T08:00:00.000Z",
    version: 1,
  };

  it("at 375 px: each task's title, who does it and its CHF, the total and the decision, as the desktop's card says them", async () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 375 });
    const h = await createMobileHarness();
    h.service.state.requests.unshift(structuredClone(plan));
    renderMobile("/inbox", h);
    const cards = await screen.findAllByTestId("m-request");
    const card = cards.find((c) => c.getAttribute("data-request-id") === "req_plan") as HTMLElement;
    expect(within(card).getByTestId("m-request-title")).toHaveTextContent(
      'Plan for "Phone check": 2 tasks',
    );
    // The desktop's card at the service's rate (0.80): about CHF 0.11 and 0.12, CHF 0.23 in all.
    expect(
      within(card)
        .getAllByTestId("m-plan-task")
        .map((t) => t.textContent),
    ).toEqual([
      "Check the page loads · tester · about CHF 0.11",
      "Write the README · writer · about CHF 0.12",
    ]);
    expect(within(card).getByTestId("m-plan-total")).toHaveTextContent(
      "About CHF 0.23 for the 2 tasks.",
    );
    expect(within(card).getByTestId("m-plan-decision")).toHaveTextContent(
      "Decision: Keep the page plain HTML with no build step.",
    );
    // The plan's own guess (CHF 0.32 and 0.24) is not a figure the card shows.
    expect(card.textContent ?? "").not.toMatch(/0\.32|0\.24|0\.56/);
    // The same tasks and figures the desktop's helper reads from the same view.
    const view = intakeCardOf(plan.changeCard);
    const body = (await (
      await h.service.app.request("/requests/req_plan", {
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      })
    ).json()) as HumanRequestView;
    expect(body.planTasks?.map((t) => [t.title, t.estimate?.chfMicro])).toEqual([
      ["Check the page loads", 110_000],
      ["Write the README", 120_000],
    ]);
    expect(view && intakeCardTotal(view, body.planTasks).totalWords).toBe(
      "About CHF 0.23 for the 2 tasks.",
    );
  }, 20_000);
});
