import { afterEach, beforeEach, describe, expect, it } from "vitest";
// The daemon's own wording of a card, what the desktop's Inbox renders (a relative path: the
// runtime is not among this app's dependencies; only the tests read it).
import { requestWords } from "../../../packages/runtime/src/daemon/request-words.ts";
import type { HumanRequestView } from "../src/api/types.ts";
import {
  $,
  $$,
  bodyText,
  click,
  createHarness,
  type Harness,
  must,
  openFromLink,
  submit,
  type,
  waitFor,
} from "./harness.tsx";

async function openInbox(h: Harness, scopes?: string[]) {
  await openFromLink(h, { scopes });
  await waitFor(() => $$("request").length > 0, "requests");
}

describe("inbox", () => {
  let h: Harness;
  beforeEach(async () => {
    h = await createHarness();
  });
  afterEach(async () => {
    await h.close();
  });

  it("lists requests blocking first with the title, details, options and the blocking flag", async () => {
    await openInbox(h);
    const cards = $$("request");
    expect(cards.map((c) => c.dataset.requestId)).toEqual([
      "req-blocking",
      "req-approval",
      "req-high",
      "req-free",
      "req-cred",
    ]);
    const first = cards[0] as HTMLElement;
    expect(first.dataset.blocking).toBe("1");
    // sk-carried-nc (W8j-fxpw-approvalsraw): the card's words, as on the desktop; before, "Why
    // it matters: ...", the steps under "Context" and "Blocks work" / "Does not block" badges.
    expect(must("request-title", first).textContent).toBe(
      "The schema depends on it and nothing can be built before",
    );
    expect(must("request-details", first).textContent).toMatch(/Read the plan summary/);
    expect($$("option", first).map((b) => b.textContent)).toEqual(["Postgres", "SQLite"]);
    expect((cards[1] as HTMLElement).dataset.blocking).toBe("0");
    expect(bodyText()).toMatch(/PharmaWatch/);
    // U-073: a card about a task names it beside its project; one about none names none.
    expect(must("request-task", first).textContent).toBe("Task: Choose the database");
    expect($("request-task", cards[1] as HTMLElement)).toBeNull();
    // sk-carried-nc (W8j-fxfu-approvalscount): every card that needs you; before, "1 blocking".
    await waitFor(() => $("needs-you-badge") !== null, "badge");
    expect(must("needs-you-badge").textContent).toBe("5 need you");
    expect($$("message")).toHaveLength(2);
  });

  it("answers with the version, drops the request and never shows it again", async () => {
    await openInbox(h);
    const card = must("request");
    await click($$("option", card)[0] as HTMLElement);
    await waitFor(
      () => !$$("request").some((c) => c.dataset.requestId === "req-blocking"),
      "removed",
    );
    const call = h.fake.calls("/requests/req-blocking/answer")[0];
    expect(call?.body).toEqual({ version: 1, answer: "Postgres" });
    expect(call?.headers["x-device-signature"]).toBeTruthy();
    expect(h.fake.state.requests.find((r) => r.id === "req-blocking")?.status).toBe("answered");
    await waitFor(() => $("needs-you-badge")?.textContent === "4 need you", "badge follows");
    // A reload (the feed's poll) still does not bring it back.
    await waitFor(() => h.fake.calls("/inbox").length >= 3, "reloads");
    expect($$("request").some((c) => c.dataset.requestId === "req-blocking")).toBe(false);
  });

  it("takes a free-text answer where the card takes words and refuses credentials", async () => {
    await openInbox(h);
    // sk-carried-nc (W8j-fxpw-approvalsraw): the text box is where the desktop has one (the
    // card's `reply`); before, every card with no options had one, the info card included,
    // which the desktop answers with Got it.
    const free = $$("request").find((c) => c.dataset.requestId === "req-blocking") as HTMLElement;
    const input = must("free-text", free).querySelector("input") as HTMLInputElement;
    await type(input, "Europe/Zurich");
    await submit(must("free-text", free));
    await waitFor(
      () => !$$("request").some((c) => c.dataset.requestId === "req-blocking"),
      "answered",
    );
    expect(h.fake.calls("/requests/req-blocking/answer")[0]?.body).toEqual({
      version: 1,
      answer: "Europe/Zurich",
    });
    const info = $$("request").find((c) => c.dataset.requestId === "req-free") as HTMLElement;
    expect($("free-text", info)).toBeNull();
    const cred = $$("request").find((c) => c.dataset.requestId === "req-cred") as HTMLElement;
    expect($("credential-notice", cred)).not.toBeNull();
    expect(cred.querySelector("input")).toBeNull();
    expect($$("option", cred)).toHaveLength(0);
  });

  it("shows a cloud runner unlock read-only with the reason (no keyring on this page)", async () => {
    const template = h.fake.state.requests.find((r) => r.id === "req-cred");
    if (!template) throw new Error("fixture");
    h.fake.state.requests.push({
      ...template,
      id: "req-unlock",
      projectId: null,
      projectName: null,
      why: 'Cloud runner "runner-eu" needs the vault key to start.',
      options: ["unlock", "deny"],
      blocking: true,
      risk: "high",
      changeCard: {
        kind: "runner_vault_unlock",
        version: 1,
        runnerId: "runner-eu",
        challengeId: "challenge-0001",
        runnerPublicKey: "AAAA",
        nonce: "AAAA",
        expiresAt: new Date(Date.now() + 600_000).toISOString(),
      },
    });
    await openInbox(h);
    const card = $$("request").find((c) => c.dataset.requestId === "req-unlock") as HTMLElement;
    expect(must("unlock-readonly", card).textContent).toMatch(
      /Cloud runner "runner-eu" asks for its vault key\. This page has no OS keyring/,
    );
    expect($("credential-notice", card)).toBeNull();
    expect($$("option", card)).toHaveLength(0);
    expect(card.querySelector("input")).toBeNull();
  });

  it("shows a 409 as changed, with a reload that fetches the latest", async () => {
    // The feed polls the inbox when the stream is not live; a poll landing between the version
    // bump below and the click would hand the card the new version and the answer would succeed.
    // This case keeps the poll far away so the only reload is the explicit one it clicks.
    await openFromLink(h, { feed: { pollIntervalMs: 600_000 } });
    await waitFor(() => $$("request").length > 0, "requests");
    const target = h.fake.state.requests.find((r) => r.id === "req-approval");
    if (!target) throw new Error("fixture");
    // The refusal must not depend on which version the page holds when it answers (a feed refresh
    // can hand it the new one first), so the fake refuses this request's next answer outright. The
    // listing keeps version 1 until the banner is up: a refresh in between would remount the card
    // under a new version key and drop the banner with it.
    h.fake.state.conflictOnce.add("req-approval");
    const card = $$("request").find((c) => c.dataset.requestId === "req-approval") as HTMLElement;
    await click($$("option", card)[0] as HTMLElement);
    await waitFor(() => $("conflict") !== null, "conflict");
    expect(must("conflict").textContent).toMatch(/changed on another device/);
    expect($$("option", card)).toHaveLength(0);
    target.version = 2;
    const before = h.fake.calls("/inbox").length;
    await click(must("reload"));
    await waitFor(() => h.fake.calls("/inbox").length > before, "reloaded");
    await waitFor(() => $("conflict") === null, "conflict cleared");
    const fresh = $$("request").find((c) => c.dataset.requestId === "req-approval") as HTMLElement;
    await click($$("option", fresh)[1] as HTMLElement);
    await waitFor(
      () => !$$("request").some((c) => c.dataset.requestId === "req-approval"),
      "answered",
    );
    expect(h.fake.calls("/requests/req-approval/answer")[1]?.body).toEqual({
      version: 2,
      answer: "Reject",
    });
  });

  it("asks for a fresh code on a high-risk answer, rejects a wrong one and accepts the right one", async () => {
    await openInbox(h);
    const card = $$("request").find((c) => c.dataset.requestId === "req-high") as HTMLElement;
    expect($("high-risk", card)).not.toBeNull();
    await click($$("option", card)[0] as HTMLElement);
    await waitFor(() => $("confirm-form") !== null, "confirm dialog");
    expect(h.fake.calls("/requests/req-high/answer")).toHaveLength(0);
    expect(h.fake.calls("/confirm/challenge")[0]?.body).toEqual({ requestId: "req-high" });
    expect(must("confirm-dialog").textContent).toMatch(/sent to your phone/);
    const sentCode = h.fake.state.lastCode as string;
    expect(sentCode).toMatch(/^[A-Z2-9]{8}$/);
    await type(must("confirm-code") as HTMLInputElement, "WRONG234");
    await submit(must("confirm-form"));
    await waitFor(() => $("confirm-error") !== null, "wrong code");
    expect(must("confirm-error").textContent).toMatch(/wrong or has expired/);
    expect($$("request").some((c) => c.dataset.requestId === "req-high")).toBe(true);
    await type(must("confirm-code") as HTMLInputElement, sentCode.toLowerCase());
    await submit(must("confirm-form"));
    await waitFor(() => !$$("request").some((c) => c.dataset.requestId === "req-high"), "answered");
    const calls = h.fake.calls("/requests/req-high/answer");
    expect(calls).toHaveLength(2);
    expect(calls[1]?.body).toEqual({
      version: 1,
      answer: "Yes, raise it",
      confirmation: { challengeId: "ch-2", code: sentCode },
    });
    expect(calls.every((c) => c.headers["x-biometric-assertion"] === undefined)).toBe(true);
    expect(h.fake.state.requests.find((r) => r.id === "req-high")?.status).toBe("answered");
  });

  it("explains when the service cannot send confirmation codes", async () => {
    await h.close();
    h = await createHarness({ supportsConfirm: false });
    await openInbox(h);
    const card = $$("request").find((c) => c.dataset.requestId === "req-high") as HTMLElement;
    await click($$("option", card)[0] as HTMLElement);
    await waitFor(() => $("confirm-unavailable") !== null, "unavailable");
    expect(must("confirm-unavailable").textContent).toMatch(/cannot send confirmation codes yet/);
    expect(h.fake.calls("/requests/req-high/answer")).toHaveLength(0);
  });

  it("marks a message read and reloads when another device answers", async () => {
    await openInbox(h);
    await click($$("mark-read")[0] as HTMLElement);
    await waitFor(() => $$("read").length === 1, "read badge");
    expect(h.fake.calls("/messages/msg-1/receipt")[0]?.body).toEqual({ state: "read" });
    const r = h.fake.state.requests.find((x) => x.id === "req-blocking");
    if (!r) throw new Error("fixture");
    r.status = "answered";
    h.fake.emit({
      type: "human_request.changed",
      humanId: "h1",
      projectId: "proj-1",
      sessionId: null,
      payload: { id: r.id, version: 2, status: "answered", blocking: true },
    });
    await waitFor(
      () => !$$("request").some((c) => c.dataset.requestId === "req-blocking"),
      "reloaded",
    );
  });

  it("only shows requests when the link has no approvals scope", async () => {
    await openInbox(h, ["read"]);
    expect($$("option")).toHaveLength(0);
    expect($$("no-approvals-scope").length).toBeGreaterThan(0);
    expect($$("mark-read")).toHaveLength(0);
  });
});

/**
 * sk-carried-nc (W8j-fxpw-approvalsraw, design §3.8 and §5): the page showed each card's raw
 * fields, the agent's `why` ("Why it matters: Retry ladder exhausted ... attempt(s) (ceiling
 * opus) on task task_1"), the steps with their "[high]" labels under "Context", the kind
 * ("Approval"), "Blocks work" and "High risk" badges, and the stored option values ("approve on
 * device"), where the desktop's Inbox and the phone show the card's words: a title, a body, its
 * buttons each with a line of what happens, and the longer detail under Details. The state
 * service sends those words (W8i-mb-phoneraw); one case per kind of card reads them here against
 * the daemon's own wording of the same card (`requestWords`, what the desktop renders).
 */
describe("sk-carried-nc: the page's cards say what the desktop's say (W8j-fxpw-approvalsraw)", () => {
  let h: Harness;
  beforeEach(async () => {
    h = await createHarness();
  });
  afterEach(async () => {
    await h.close();
  });

  /** The words the desktop's Inbox renders for a card (`requestView` fills them from these). */
  function desktopWords(r: HumanRequestView) {
    return requestWords(
      {
        kind: r.kind as never,
        why: r.why,
        steps: r.steps,
        options: r.options,
        change_card: (r.changeCard ?? null) as never,
        status: "open",
        answer: null,
      },
      { projectName: r.projectName, taskTitle: r.taskTitle ?? null },
    );
  }

  function card(id: string): HTMLElement {
    const el = $$("request").find((c) => c.dataset.requestId === id);
    if (!el) throw new Error(`no card ${id}`);
    return el;
  }

  /** What the page shows of a card, read as the desktop's words are compared. */
  function shown(el: HTMLElement) {
    return {
      title: must("request-title", el).textContent,
      body: $("request-body", el)?.textContent ?? null,
      options: $$("option", el).map((b) => b.textContent),
      explains: $$("option-explain", el).map((e) => e.textContent),
      details: $$("request-detail", el).map((d) => d.textContent),
    };
  }

  function expected(r: HumanRequestView) {
    const w = desktopWords(r);
    return {
      title: w.title,
      body: w.body,
      options: w.choices.map((c) => c.label),
      explains: w.choices.flatMap((c) => (c.explain ? [c.explain] : [])),
      details: w.details,
    };
  }

  /** No raw field, label, risk, kind or blocking word anywhere on the card. */
  function expectNoRawWords(el: HTMLElement) {
    const text = el.textContent ?? "";
    expect(text).not.toMatch(/Why it matters|Context|\[high\]|\[low\]|\[medium\]/);
    expect(text).not.toMatch(/medium risk|High risk|Blocks work|Does not block|\bblocking\b/i);
    expect(text).not.toMatch(/^(Approval|Decision|Information|Credential)\b/);
    expect(text).not.toMatch(/[{}"]\w+":|budget\.set|approve on device|attempt\(s\)|task_1/);
  }

  const signoff: HumanRequestView = {
    id: "req-signoff",
    projectId: "proj-1",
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
    createdAt: new Date(Date.now() - 30_000).toISOString(),
    version: 1,
  };

  /** The row the commands executor files for a raised monthly cap (the phone's fake has it). */
  const cap: HumanRequestView = {
    id: "req-cap",
    projectId: null,
    projectName: null,
    taskId: null,
    taskTitle: null,
    sessionId: null,
    kind: "approval",
    why: "the monthly cap",
    steps: [
      "Change: the monthly cap.",
      "From CHF 150.00 to CHF 250.00.",
      "Scope: everything.",
      "How long: until reverted.",
      "Risk: high. Spend impact: +CHF 100.00.",
      "Undo: Say undo or tap Undo in the change log.",
    ],
    options: ["approve on device", "reject"],
    blocking: false,
    risk: "high",
    changeCard: {
      command: "budget.set",
      what: "the monthly cap",
      oldValue: "CHF 150.00",
      newValue: "CHF 250.00",
      scope: "global",
      scopeLabel: "everything",
      duration: "until reverted",
      impact: { risk: "high", costChfMicro: 100_000_000 },
      undoHint: "Say undo or tap Undo in the change log.",
      sentence: "Raised the monthly cap from CHF 150.00 to CHF 250.00. Undo.",
      projectId: null,
      projectName: null,
      usesActiveProject: false,
      expiresAt: null,
      reversible: true,
      ask: "Raise the monthly cap to CHF 250.00?",
      decision: "needs_device",
    },
    status: "open",
    answer: null,
    createdAt: new Date(Date.now() - 20_000).toISOString(),
    version: 1,
  };

  it("an agent's approval card (a task that failed its checks): the title, body, buttons with their lines and Details are the desktop's; Cancel task is asked once", async () => {
    h.fake.state.requests.unshift(structuredClone(signoff));
    await openInbox(h);
    const el = card("req-signoff");
    expect(shown(el)).toEqual(expected(signoff));
    expect(must("request-title", el).textContent).toBe('"Write the feed parser" failed 4 times');
    expect(must("request-details", el).hasAttribute("open")).toBe(false);
    expectNoRawWords(el);
    // Only its buttons answer it (`reply: "none"`): no text box.
    expect($("free-text", el)).toBeNull();
    // Cancel task is asked once, with the desktop's sentence, before anything is sent.
    const cancel = desktopWords(signoff).choices.find((c) => c.label === "Cancel task");
    expect(cancel?.confirm).toBeTruthy();
    await click($$("option", el).find((b) => b.textContent === "Cancel task") as HTMLElement);
    expect(must("choice-confirm", el).textContent).toBe(cancel?.confirm);
    expect(h.fake.calls("/requests/req-signoff/answer")).toHaveLength(0);
    await click(must("choice-confirm-yes", el));
    await waitFor(() => h.fake.calls("/requests/req-signoff/answer").length > 0, "answer");
    expect(h.fake.calls("/requests/req-signoff/answer")[0]?.body).toEqual({
      version: 1,
      answer: "Cancel task",
    });
  });

  it("a change card (the monthly cap, high risk): the question, Approve and Reject with their lines, the change as Details, never its JSON; Approve goes after a fresh code", async () => {
    h.fake.state.requests.unshift(structuredClone(cap));
    await openInbox(h);
    const el = card("req-cap");
    expect(shown(el)).toEqual(expected(cap));
    expect(must("request-title", el).textContent).toBe("Raise the monthly cap to CHF 250.00?");
    expect($$("option", el).map((b) => b.textContent)).toEqual(["Approve", "Reject"]);
    expect($$("request-detail", el).map((d) => d.textContent)).toContain(
      "From CHF 150.00 to CHF 250.00.",
    );
    expectNoRawWords(el);
    // The one line the desktop's card has not: what this page does before it sends.
    expect(must("high-risk", el).textContent).toBe(
      "This page asks for a fresh code before it sends your answer.",
    );
    await click($$("option", el)[0] as HTMLElement);
    await waitFor(() => $("confirm-form") !== null, "confirm dialog");
    expect(h.fake.calls("/requests/req-cap/answer")).toHaveLength(0);
    await type(must("confirm-code") as HTMLInputElement, h.fake.state.lastCode as string);
    await submit(must("confirm-form"));
    await waitFor(() => h.fake.calls("/requests/req-cap/answer").length > 0, "answer");
    expect(h.fake.calls("/requests/req-cap/answer")[0]?.body).toMatchObject({
      version: 1,
      answer: "Approve",
    });
  });

  it("a decision card: the question and the choices are the desktop's, the steps are Details, and an answer in words goes as typed", async () => {
    await openInbox(h);
    const r = h.fake.state.requests.find((x) => x.id === "req-blocking") as HumanRequestView;
    const el = card("req-blocking");
    expect(shown(el)).toEqual(expected(r));
    expect(must("request-title", el).textContent).toBe(
      "The schema depends on it and nothing can be built before",
    );
    expect($$("request-detail", el).map((d) => d.textContent)).toEqual([
      "Read the plan summary",
      "Pick a store",
    ]);
    expectNoRawWords(el);
    // It takes words too (`reply: "text"`), as on the desktop.
    expect(desktopWords(r).reply).toBe("text");
    await type(must("free-text", el).querySelector("input") as HTMLInputElement, "DuckDB");
    await submit(must("free-text", el));
    await waitFor(() => h.fake.calls("/requests/req-blocking/answer").length > 0, "answer");
    expect(h.fake.calls("/requests/req-blocking/answer")[0]?.body).toEqual({
      version: 1,
      answer: "DuckDB",
    });
  });

  it("a card that only tells: Got it with its line, and no text box", async () => {
    await openInbox(h);
    const r = h.fake.state.requests.find((x) => x.id === "req-free") as HumanRequestView;
    const el = card("req-free");
    expect(shown(el)).toEqual(expected(r));
    expect($$("option", el).map((b) => b.textContent)).toEqual(["Got it"]);
    expect($$("option-explain", el).map((b) => b.textContent)).toEqual(["Closes this card."]);
    expect($("free-text", el)).toBeNull();
    expectNoRawWords(el);
    await click($$("option", el)[0] as HTMLElement);
    await waitFor(() => !$$("request").some((c) => c.dataset.requestId === "req-free"), "answered");
    expect(h.fake.calls("/requests/req-free/answer")[0]?.body).toEqual({
      version: 1,
      answer: "Got it",
    });
  });

  it("a credential card: its title and Details are the desktop's, with no answer controls and no risk", async () => {
    await openInbox(h);
    const r = h.fake.state.requests.find((x) => x.id === "req-cred") as HumanRequestView;
    const el = card("req-cred");
    expect(shown(el)).toEqual(expected(r));
    expect(must("request-title", el).textContent).toBe(
      "Deploying the demo needs a Cloudflare token",
    );
    expectNoRawWords(el);
    expect($("credential-notice", el)).not.toBeNull();
    expect(el.querySelector("input, textarea")).toBeNull();
  });

  it("the Updates: who sent each and what it says, a warning by its colour, never the stored type as a word", async () => {
    const warning = h.fake.state.messages.find((m) => m.id === "msg-2");
    if (!warning) throw new Error("fixture");
    warning.type = "warning";
    await openInbox(h);
    expect(bodyText()).toMatch(/Updates/);
    const [first, second] = $$("message") as [HTMLElement, HTMLElement];
    expect(first.textContent).toMatch(/Alice's PM/);
    expect(first.textContent).toMatch(/Session 12 finished: three tasks done, one in review\./);
    // Before: an "info" and a "warning" badge, the stored types as words (design §5 rule 6).
    for (const m of [first, second])
      expect(m.textContent).not.toMatch(/\b(info|warning|handoff)\b/);
    expect($("message-tone", first)).toBeNull();
    expect(must("message-tone", second).getAttribute("aria-label")).toBe("Worth a look");
  });

  it("from a service older than the words: the reason, the options and the steps as Details, no kind or risk badge", async () => {
    await h.close();
    h = await createHarness({ wordedCards: false });
    await openInbox(h);
    const el = card("req-approval");
    expect(must("request-title", el).textContent).toBe("The demo needs a public repository.");
    expect($$("option", el).map((b) => b.textContent)).toEqual(["Approve", "Reject"]);
    expect($$("request-detail", el).map((d) => d.textContent)).toEqual([
      "Create the repository",
      "Push the demo",
    ]);
    expectNoRawWords(el);
    // As before the words: a card with no options takes words.
    expect($("free-text", card("req-free"))).not.toBeNull();
  });
});

/**
 * sk-carried-nc (W8j-fxfu-approvalscount, design §3.8): the page counted and labelled only the
 * blocking cards, "Requests (5, 1 blocking)" and "1 blocking" beside Inbox, while the desktop
 * and the phone count every card that needs the person: "Needs you (5)" and "5 need you".
 */
describe("sk-carried-nc: the page counts what needs you, as the desktop does (W8j-fxfu-approvalscount)", () => {
  let h: Harness;
  beforeEach(async () => {
    h = await createHarness();
  });
  afterEach(async () => {
    await h.close();
  });

  it("the heading and the Inbox badge say the cards that need you, blocking or not, and follow an answer", async () => {
    await openInbox(h);
    const heading = () => must("needs-you-heading").textContent;
    const badge = () => $("needs-you-badge")?.textContent ?? null;
    expect($$("request").map((c) => c.dataset.blocking)).toEqual(["1", "0", "0", "0", "0"]);
    expect(heading()).toBe("Needs you (5)");
    await waitFor(() => badge() === "5 need you", "badge");
    expect(bodyText()).not.toMatch(/\bblocking\b/);
    // A card that does not block, answered: both say 4.
    const free = $$("request").find((c) => c.dataset.requestId === "req-free") as HTMLElement;
    await click($$("option", free)[0] as HTMLElement);
    await waitFor(() => heading() === "Needs you (4)", "heading 4");
    await waitFor(() => badge() === "4 need you", "badge 4");
    // The blocking card, answered: 3 left, still said.
    const blocking = $$("request").find(
      (c) => c.dataset.requestId === "req-blocking",
    ) as HTMLElement;
    await click($$("option", blocking)[0] as HTMLElement);
    await waitFor(() => heading() === "Needs you (3)", "heading 3");
    await waitFor(() => badge() === "3 need you", "badge 3");
    expect(bodyText()).not.toMatch(/\bblocking\b/);
  });

  it("one card: the badge says it needs you; none: the heading has no number and nothing needs you", async () => {
    h.fake.state.requests.splice(
      0,
      h.fake.state.requests.length,
      ...h.fake.state.requests.filter((r) => r.id === "req-approval"),
    );
    await openInbox(h);
    expect(must("needs-you-heading").textContent).toBe("Needs you (1)");
    await waitFor(() => $("needs-you-badge")?.textContent === "1 needs you", "badge");
    await click($$("option", must("request"))[0] as HTMLElement);
    await waitFor(() => $$("request").length === 0, "answered");
    expect(must("needs-you-heading").textContent).toBe("Needs you");
    expect(must("no-requests").textContent).toBe("Nothing needs you.");
    await waitFor(() => $("needs-you-badge") === null, "badge gone");
  });
});
