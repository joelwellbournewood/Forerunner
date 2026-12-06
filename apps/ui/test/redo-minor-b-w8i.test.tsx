import {
  PR_KEPT_GONE_REASON,
  PR_WAITS_REASON,
  prWaitsNext,
} from "@forerunner/runtime/session/github-wait";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ApiError, createClient, type DaemonClient } from "../src/api/client.ts";
import { createFakeDaemon } from "./fake-daemon.ts";
import { SUMMARIES } from "./fixtures.ts";
import { createHarness, fetchFromApp, postedCalls, renderApp, testConfig } from "./helpers.tsx";

/**
 * w8i-redo-minor-b, wave 8: the fake daemon answers as the real one does, so the UI's own suite
 * tests what the person meets (validation rule 3). Each case names its real-daemon twin in
 * apps/ui/test/real-daemon-*.test.ts ('w8i-redo-minor-b, wave 8: ...').
 */

const clientOf = (daemon: ReturnType<typeof createFakeDaemon>): DaemonClient =>
  createClient(testConfig("tok"), fetchFromApp(daemon.app));

/** The intake status as the daemon's `intakeStatusView` always sends it: every key, no gaps. */
const intakeView = (projectId: string, state: string) => ({
  projectId,
  state,
  requestId: null,
  outcome: null,
  appliedAt: null,
  docs: null,
  error: null,
  wait: null,
  note: null,
  closed: false,
});

/**
 * W8g-jt2-fakeclosed: the daemon's intake status always says `closed` (false unless the person
 * closed the nothing-new line), `note` and `wait` (null when there is none). Before, the fake's
 * status for a project with no plan yet, a plan being drafted, a filed plan card and a Retry left
 * the three out, so a screen that read `closed === false` passed against the real daemon only.
 * Real twin: 'w8i-redo-minor-b, wave 8: the intake status always says closed, note and wait'.
 */
describe("w8i-redo-minor-b, wave 8: the fake's intake status always says closed, note and wait (W8g-jt2-fakeclosed)", () => {
  it("no plan yet, Close on no nothing-new line, Add to it (drafting, then its card filed) and Retry each answer closed: false with note and wait null", async () => {
    const daemon = createFakeDaemon({ token: "tok" });
    const client = clientOf(daemon);
    const id = "proj_atlas";
    daemon.state.requests = daemon.state.requests.filter((r) => r.projectId !== id);
    delete daemon.state.intake[id];
    expect(await client.intakeStatus(id)).toEqual(intakeView(id, "none"));
    // Close with no nothing-new line: the status as it stands.
    expect(await client.closeIntakeNote(id)).toEqual(intakeView(id, "none"));
    // Retry of a plan never drafted: drafting at once.
    expect(await client.retryIntake(id)).toEqual(intakeView(id, "drafting"));
    // Add to it: drafting until the card is filed, then pending with the card's request.
    delete daemon.state.intake[id];
    daemon.state.holdDrafting[id] = true;
    expect(await client.proposeIntakeInBackground(id, { brief: "A page for the club" })).toEqual(
      intakeView(id, "drafting"),
    );
    expect(await client.intakeStatus(id)).toEqual(intakeView(id, "drafting"));
    daemon.state.finishDrafting[id]?.();
    const filed = await client.intakeStatus(id);
    expect(filed).toEqual({ ...intakeView(id, "pending"), requestId: filed.requestId });
    expect(filed.requestId).toEqual(expect.any(String));
  });
});

/**
 * W8h-ghw3-fakecode: a task action the row does not offer is refused by the daemon with 409 and,
 * by its error mapping (ADR 0025), the code "conflict", the runtime's own code ("validation") in
 * `details.cause`, `details.reason: "not_offered"` and the task as it is now in `details.task`,
 * so the Tasks tab's dialog shows the row as it is now. Before, the fake's Mark done refusal
 * answered the code "validation" and every other refusal "conflict", neither with the cause, the
 * reason or the task. Real twin: 'w8i-redo-minor-b, wave 8: a task action the row does not offer'.
 */
describe("w8i-redo-minor-b, wave 8: the fake refuses a task action the row does not offer as the daemon does (W8h-ghw3-fakecode)", () => {
  it("Mark done and Redo on a ready task: 409 'conflict', cause 'validation', reason 'not_offered', the task as it is now", async () => {
    const daemon = createFakeDaemon({ token: "tok" });
    const client = clientOf(daemon);
    const task = daemon.state.tasks.find((t) => t.id === "task_3");
    if (!task) throw new Error("fixture task_3");
    task.status = "ready";
    const row = (await client.tasks("proj_atlas")).find((t) => t.id === "task_3");
    for (const action of ["mark_done", "redo"] as const) {
      const refused = await client
        .taskAction("task_3", { version: row?.version ?? 0, action })
        .then(
          () => null,
          (e: unknown) => e,
        );
      expect(refused, action).toBeInstanceOf(ApiError);
      const e = refused as ApiError;
      expect(e.status, action).toBe(409);
      expect(e.code, action).toBe("conflict");
      expect(e.message, action).toBe(
        `"${task.title}" is Ready: ${action === "redo" ? "Redo" : "Mark done"} is not offered for it.`,
      );
      expect(e.details, action).toMatchObject({
        cause: "validation",
        reason: "not_offered",
        taskId: "task_3",
        action,
        task: { id: "task_3", version: row?.version, status: "ready" },
      });
    }
  });

  it("the person's Mark done on a row whose hold went meanwhile: the dialog says the refusal and the row reads Ready, with no Mark done", async () => {
    const user = userEvent.setup();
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
      t.riskTier = 1;
    }
    harness.daemon.state.heldByOthers = { proj_atlas: { task_3: "ada" } };
    harness.daemon.state.heldWhy = {
      proj_atlas: { task_3: { login: "ada", why: "same_work_merged", number: 7 } },
    };
    const title = harness.daemon.state.tasks.find((t) => t.id === "task_3")?.title ?? "";
    renderApp("/projects/proj_atlas/tasks", harness);
    const rowOf = async () =>
      (await screen.findAllByTestId("task-row")).find(
        (r) => r.getAttribute("data-task-id") === "task_3",
      ) as HTMLElement;
    await user.click(within(await rowOf()).getByTestId("action-mark_done"));
    const dialog = await screen.findByTestId("action-dialog");
    // Meanwhile the hold went (GitHub no longer says the same work was merged).
    harness.daemon.state.heldByOthers = {};
    harness.daemon.state.heldWhy = {};
    await user.click(within(dialog).getByTestId("confirm-action"));
    await waitFor(() => expect(postedCalls(harness, "/tasks/task_3/action")).toHaveLength(1));
    await waitFor(() =>
      expect(screen.getByTestId("action-dialog")).toHaveTextContent(
        `"${title}" is Ready: Mark done is not offered for it.`,
      ),
    );
    // The row and the dialog show the task as it is now: no Mark done to press again.
    await waitFor(async () => expect((await rowOf()).getAttribute("data-status")).toBe("ready"));
    expect(within(await rowOf()).queryByTestId("action-mark_done")).toBeNull();
    expect(within(screen.getByTestId("action-dialog")).queryByTestId("confirm-action")).toBeNull();
    expect(postedCalls(harness, "/sessions")).toHaveLength(0);
  });
});

/**
 * w8i-redo-minor-b, wave 8 (W8i-wnc-notapplied; design section 5 rule 10, W8e-left-67's sibling):
 * a Yes its change could no longer take says so in the card's own place in amber, with no
 * "Done:" (words-nc-w8i.test.tsx). Once the card moved to Inbox > Answered, the same line showed
 * in the list's plain grey, like any answer that was done (evidence: w8i-words-nc fixup,
 * 05-inbox-answered-chat-yes-refused-1280.png).
 */
describe("w8i-redo-minor-b, wave 8: Inbox > Answered shows a Yes that was not applied in amber (W8i-wnc-notapplied)", () => {
  for (const width of [375, 1280])
    it(`at ${width} px: the answered card's line says the Yes was not applied, in amber, with no "Done:"; a card that was done stays grey`, async () => {
      window.innerWidth = width;
      const user = userEvent.setup();
      const harness = createHarness();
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
          refuses:
            "Who merges accepted work for Atlas is already Merge automatically after review.",
        },
        status: "open",
        answer: null,
        createdAt: "2026-12-03T08:00:00.000Z",
        version: 1,
      });
      renderApp("/inbox", harness);
      const requests = await screen.findAllByTestId("request");
      const card = requests.find(
        (r) => r.getAttribute("data-request-id") === "req_merge",
      ) as HTMLElement;
      const yes = within(card)
        .getAllByTestId("option")
        .find((b) => /^yes$/i.test(b.textContent ?? "")) as HTMLElement;
      await user.click(yes);
      await screen.findByTestId("done-line");
      // Inbox > Answered, as the person finds it after the page is read again.
      await user.click(screen.getByRole("button", { name: "Refresh" }));
      const answered = await screen.findByTestId("answered");
      await user.click(within(answered).getByText(/^Answered/));
      const row = await waitFor(() => {
        const r = within(answered)
          .getAllByTestId("answered-request")
          .find((a) => a.getAttribute("data-request-id") === "req_merge");
        expect(r).toBeDefined();
        return r as HTMLElement;
      });
      const line = within(row).getByTestId("answered-line");
      expect(line.textContent).toBe(
        "Your Yes was not applied: Who merges accepted work for Atlas is already Merge automatically after review.",
      );
      expect(line.textContent).not.toMatch(/Done:/);
      // Before: the list's grey ("text-neutral-700"), as for an answer that was done.
      expect(line.className).toMatch(/amber/);
      expect(line.className).not.toMatch(/neutral/);
      expect(line).toHaveAttribute("data-not-applied", "true");
      // An answer that was done keeps the list's grey.
      const done = within(answered)
        .getAllByTestId("answered-request")
        .find((a) => a.getAttribute("data-request-id") !== "req_merge");
      if (done) {
        const plain = within(done).getByTestId("answered-line");
        expect(plain.className).toMatch(/neutral/);
        expect(plain).not.toHaveAttribute("data-not-applied");
      }
    });
});

/**
 * w8i-redo-minor-b, wave 8 (W8i-wnc-answered, design section 3.8: a Done line says what happened
 * or what happens next): a change card's Yes in the Inbox read 'Done: You answered "yes".'. The
 * line is the change's sentence now, as a Yes in Chat reads; a No says nothing changed. Real
 * twin: real-daemon-tasks.test.ts 'w8i-redo-minor-b, wave 8: a change card's Yes in the Inbox says
 * what changed'.
 */
describe("w8i-redo-minor-b, wave 8: a change card's Yes in the Inbox says what changed (W8i-wnc-answered)", () => {
  const changeCard = (harness: ReturnType<typeof createHarness>, id: string, project: string) =>
    harness.daemon.state.requests.unshift({
      id,
      projectId: project === "Atlas" ? "proj_atlas" : "proj_beacon",
      projectName: project,
      taskId: null,
      taskTitle: null,
      sessionId: null,
      kind: "approval",
      why: `Set who merges accepted work for ${project} to Merge automatically after review`,
      steps: [],
      options: ["yes", "no"],
      blocking: false,
      risk: "medium",
      changeCard: {
        command: "settings.set",
        what: `who merges accepted work for ${project}`,
        ask: `Set who merges accepted work for ${project} to Merge automatically after review?`,
        decision: "needs_yes",
        email_token: "tok",
        sentence: `Set who merges accepted work for ${project} from You press Merge to Merge automatically after review. Undo.`,
      },
      status: "open",
      answer: null,
      createdAt: "2026-12-03T08:00:00.000Z",
      version: 1,
    });

  for (const width of [375, 1280])
    it(`at ${width} px: Yes reads 'Done: Set who merges ... after review.' with no 'Undo.' as text, there and under Answered; No reads 'Done: You said no; nothing changed.'`, async () => {
      window.innerWidth = width;
      const user = userEvent.setup();
      const harness = createHarness();
      changeCard(harness, "req_yes", "Atlas");
      changeCard(harness, "req_no", "Beacon");
      renderApp("/inbox", harness);
      const answer = async (id: string, option: RegExp) => {
        const requests = await screen.findAllByTestId("request");
        const card = requests.find((r) => r.getAttribute("data-request-id") === id) as HTMLElement;
        const button = within(card)
          .getAllByTestId("option")
          .find((b) => option.test(b.textContent ?? "")) as HTMLElement;
        await user.click(button);
        return waitFor(() => {
          const line = screen
            .getAllByTestId("done-line")
            .find((d) => d.getAttribute("data-request-id") === id);
          expect(line).toBeDefined();
          return line as HTMLElement;
        });
      };
      // Before: 'Done: You answered "yes".'; then (review fixup B1, design section 5 rule 6) the
      // change's sentence with its spoken '... after review. Undo.' as text, with no link.
      const applied =
        "Set who merges accepted work for Atlas from You press Merge to Merge automatically after review.";
      expect((await answer("req_yes", /^yes$/i)).textContent).toBe(`Done: ${applied}`);
      // Before: 'Done: You answered "no".'
      expect((await answer("req_no", /^no$/i)).textContent).toBe(
        "Done: You said no; nothing changed.",
      );
      expect(screen.queryByText(/You answered/)).toBeNull();
      // Under Answered the same line, alone; nowhere "Undo." as text.
      const answeredLine = await waitFor(() => {
        const row = screen
          .getAllByTestId("answered-request")
          .find((r) => r.getAttribute("data-request-id") === "req_yes");
        expect(row).toBeDefined();
        return within(row as HTMLElement).getByTestId("answered-line");
      });
      expect(answeredLine.textContent).toBe(applied);
      expect(document.body.textContent ?? "").not.toMatch(/\bUndo\./);
    });
});

/**
 * W8i-rw-fakebeside: the daemon's GET /projects/:id/summary reads the Last result beside Next
 * (`lastResultBesideNext`, W8h-wr7-oneplace): a waiting pull request's sentence that Next says
 * word for word is said once, in Next, and the Last result keeps the fact in a shorter form. The
 * fake sent the stored text as it was, so the Overview the UI suite tests said it twice. Real
 * twin: 'w8i-redo-minor-b, wave 8: the Last result beside Next says a waiting pull request once'.
 */
describe("w8i-redo-minor-b, wave 8: the fake's Last result says a waiting pull request once, beside Next (W8i-rw-fakebeside)", () => {
  it("'Did 1 task: \"X\". Its pull request waits for GitHub.' on the Overview; Next says when it opens", async () => {
    const harness = createHarness();
    for (const t of harness.daemon.state.tasks.filter((x) => x.projectId === "proj_atlas")) {
      t.status = "done";
      t.dependsOn = [];
    }
    const task = harness.daemon.state.tasks.find((t) => t.id === "task_3");
    if (!task) throw new Error("no task_3");
    task.reason = PR_WAITS_REASON;
    const atlas = SUMMARIES.proj_atlas;
    if (!atlas?.lastSession) throw new Error("fixture changed");
    const was = atlas.lastSession.summary;
    const line = prWaitsNext(task.title);
    atlas.lastSession.summary = `Did 1 task: "${task.title}". ${line}`;
    try {
      // The route as the screens read it.
      const view = await harness.client.projectSummary("proj_atlas");
      expect(view.next).toContain(line);
      expect(view.lastSession?.summary).toBe(
        `Did 1 task: "${task.title}". Its pull request waits for GitHub.`,
      );
      // And on the Overview: the sentence once, in Next.
      renderApp("/projects/proj_atlas", harness);
      await waitFor(() =>
        expect(screen.getByTestId("last-result").textContent).toBe(
          `Did 1 task: "${task.title}". Its pull request waits for GitHub.`,
        ),
      );
      expect(screen.getByTestId("next").textContent).toContain(line);
      expect(screen.getByTestId("last-result").textContent).not.toContain(
        "opens at your next Start",
      );
    } finally {
      atlas.lastSession.summary = was;
    }
  });
});

/**
 * W8i-rw-blockerlength: the Start dialog's blocker for accepted work whose kept copy is gone
 * names one task and a count within 100 characters (before, three names of up to 60 characters
 * each), and keeps its Make ready hint when the project has drafts (before, it went with "Give
 * your agent work first", so a person with a draft was told only to Redo). Real twin:
 * 'w8i-redo-minor-b, wave 8: the kept-gone blocker names one task and a count, and the drafts'.
 */
describe("w8i-redo-minor-b, wave 8: the kept-gone blocker is one line and keeps the Make ready hint (W8i-rw-blockerlength)", () => {
  const GONE = [
    "Write the offline note in offline.md",
    "Rewrite the whole help page so that every step has its own picture",
    "Move the photos of every recipe into one folder and rename them all",
    "Add a print button to each recipe page that prints only the recipe",
  ];

  /** proj_atlas with only `gone` accepted tasks whose kept work is gone, and `drafts` drafts. */
  const atlasWith = (gone: readonly string[], drafts: number) => {
    const harness = createHarness();
    const s = harness.daemon.state;
    const done = s.tasks.find((t) => t.projectId === "proj_atlas" && t.status === "done");
    const draft = s.tasks.find((t) => t.status === "draft");
    if (!done || !draft) throw new Error("no done or draft task");
    s.tasks = s.tasks.filter((t) => t.projectId !== "proj_atlas");
    for (const [i, title] of gone.entries())
      s.tasks.push({ ...done, id: `task_gone_${i}`, title, reason: PR_KEPT_GONE_REASON });
    for (let i = 0; i < drafts; i++)
      s.tasks.push({
        ...draft,
        id: `task_draft_${i}`,
        projectId: "proj_atlas",
        title: `Draft ${i + 1}`,
      });
    return harness;
  };

  const openStart = async (harness: ReturnType<typeof createHarness>) => {
    const user = userEvent.setup();
    renderApp("/projects/proj_atlas", harness);
    await screen.findByTestId("summary");
    await user.click(screen.getByTestId("start-session"));
    const dialog = await screen.findByTestId("start-session-dialog");
    const said = await within(dialog).findByTestId("start-session-cannot-run");
    return { dialog, said };
  };

  it("one task whose kept work is gone and one draft: Redo it, and the Make ready hint for the draft", async () => {
    const { dialog, said } = await openStart(atlasWith(GONE.slice(0, 1), 1));
    expect(said).toHaveTextContent(
      `Nothing can run: the kept work of "${GONE[0]}" is gone; Redo it in Tasks.`,
    );
    // Before: no hint, and the draft was not named as other work.
    expect(within(dialog).getByTestId("start-session-make-ready")).toHaveTextContent(
      "Or click Make ready on your draft on the Tasks tab.",
    );
    expect(dialog).not.toHaveTextContent("Give your agent work first");
  });

  it("four tasks whose kept work is gone and two drafts: one task and a count within 100 characters, and the hint counts the drafts", async () => {
    const harness = atlasWith(GONE, 2);
    const check = await harness.client.startCheck("proj_atlas");
    const sentence = check.blocked?.sentence ?? "";
    // Before: three names of up to 60 characters each, then "and 1 more": 222 characters.
    expect(sentence).toBe(
      'Nothing can run: the kept work of "Write the offline note…" and 3 more is gone; Redo them in Tasks.',
    );
    expect(sentence.length).toBeLessThanOrEqual(100);
    expect(check.blocked).toMatchObject({ holds: "kept_gone", drafts: 2 });
    const { dialog, said } = await openStart(harness);
    expect(said).toHaveTextContent(sentence);
    expect(within(dialog).getByTestId("start-session-make-ready")).toHaveTextContent(
      "Or click Make ready on one of your 2 drafts on the Tasks tab.",
    );
  });

  it("with no draft, the dialog says only Redo (no Make ready hint, no 'Give your agent work first')", async () => {
    const harness = atlasWith(GONE.slice(0, 2), 0);
    expect((await harness.client.startCheck("proj_atlas")).blocked?.drafts).toBeUndefined();
    const { dialog, said } = await openStart(harness);
    expect(said).toHaveTextContent(
      'Nothing can run: the kept work of "Write the offline note…" and 1 more is gone; Redo them in Tasks.',
    );
    expect(within(dialog).queryByTestId("start-session-make-ready")).toBeNull();
    expect(dialog).not.toHaveTextContent("Give your agent work first");
  });
});

/**
 * W8i-tc-replycut, review fixup (B2, design section 5 rule 1: a card body is at most two
 * sentences, longer detail elsewhere): a run that wrote no note and whose replies were cut off at
 * their length limit paused at the project's budget. Its card's body said the cut first, three
 * sentences ('Two of its replies were cut off at their length limit (CHF 0.07). It stopped before
 * it wrote anything. Ready again once ...'). The body says what happened and what is next; the cut
 * is the item under "Where it stopped", as after a note. Real twins: real-daemon-budgets.test.ts
 * 'w8i-redo-minor-b, wave 8: the budget card names a reply cut off at its length limit' and
 * budget-pause.test.ts (the same, through the runner).
 */
describe("w8i-redo-minor-b, wave 8: a paused card names cut replies under 'Where it stopped', its body two sentences (W8i-tc-replycut)", () => {
  for (const width of [375, 1280])
    it(`at ${width} px: the body is two sentences with no word of the cut; 'Where it stopped' says the two cut replies and their CHF`, async () => {
      window.innerWidth = width;
      const harness = createHarness();
      const template = harness.daemon.state.requests[0];
      if (!template) throw new Error("fixture changed");
      harness.daemon.state.requests.unshift({
        ...template,
        id: "req_cut",
        projectId: "proj_atlas",
        projectName: "Atlas",
        taskId: null,
        taskTitle: null,
        kind: "approval",
        status: "open",
        answer: null,
        why: "seed",
        steps: [],
        options: ["Continue", "Cancel task"],
        blocking: false,
        changeCard: {
          key: "task:budget_stop",
          source: "project",
          task_title: "Write the heron page",
          title: '"Write the heron page" paused before the project\'s budget ran out',
          done: null,
          left: [],
          chf_per_usd: 0.8,
          reply_cut: { times: 2, cost_usd_micro: 87_500 },
        } as never,
      });
      renderApp("/inbox", harness);
      const card = await waitFor(() => {
        const found = screen
          .getAllByTestId("request")
          .find((r) => r.getAttribute("data-request-id") === "req_cut");
        expect(found).toBeDefined();
        return found as HTMLElement;
      });
      const body = within(card).getByTestId("request-body").textContent ?? "";
      expect(body.split(/(?<=[.!?])\s+(?=[A-Z"])/).length, body).toBeLessThanOrEqual(2);
      expect(body).not.toContain("cut off");
      const lists = within(card).getAllByTestId("request-list");
      expect(lists).toHaveLength(1);
      expect(within(lists[0] as HTMLElement).getByTestId("request-list-label")).toHaveTextContent(
        "Where it stopped",
      );
      expect(
        within(lists[0] as HTMLElement)
          .getAllByTestId("request-list-item")
          .map((i) => i.textContent),
      ).toEqual(["Two of its replies were cut off at their length limit (CHF 0.07)."]);
    });
});
