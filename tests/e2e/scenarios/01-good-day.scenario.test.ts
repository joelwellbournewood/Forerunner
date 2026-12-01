/**
 * Scenario 1, "The good day" (spec, Phase 8): "Notes left at night, a scheduled session runs,
 * the peer's changes are picked up, work is reviewed, PRs open, a summary and questions arrive
 * by morning."
 *
 * Fake provider, no network beyond 127.0.0.1, simulated clock, on one person's store (J's; the
 * owner's D9 of 2026-11-09: every person runs their own Forerunner, and two people meet on
 * GitHub). The night: M, another person, changes the repository on GitHub (the skeleton, on
 * main); M is nowhere in J's store. J leaves two notes in the next-session queue and adds four
 * tasks to the plan. The morning: Alice's scheduled session (06:00 Zurich) takes both notes,
 * does the tasks on top of M's change, has each reviewed by the critic (tier 1 accepted, tier 3
 * handed to J for sign-off), opens PRs, and J's inbox holds the summary and the question before
 * 07:00. Every clause is asserted on state rows, audit rows, events and the git host.
 *
 * w8g-journey-tail (W8f-left-45, 2026-12-01): re-based on one person. Before, M and M's agent
 * Bob were on J's store with a two-agent `settings.members` list the app never writes: Bob's
 * late session and merge, his 05:45 session held mid-task, his handoffs to and from Alice, the
 * peer feed with his claim and the file-overlap warning to him. Those clauses were two people's
 * agents on one store, which D9 rules out, and are retired here (gates.md, scenario 1's row);
 * across two Forerunners the same moments are scenario 10's (each meets the other's work on
 * GitHub: announced work left to its Forerunner, the Updates line of the other's session, the
 * conflict notice) and scenario 4's (both press Start on the same work). The peer's change is
 * now what it is under D9: someone else's work on GitHub, picked up by J's next session.
 *
 * Windows and Android: the same code runs on both (paths and processes through
 * @forerunner/platform); the final-build runs are recorded in gates.md.
 */
import { SUBMIT_REVIEW_TOOL, VERDICT_ADJUSTED_AUDIT_TOOL } from "@forerunner/critic";
import { QUEUE_CONSUMED_AUDIT_TOOL } from "@forerunner/runtime/session/runner";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { coderWrites, criticAccepts } from "../src/scenario-scripts.ts";
import { type ScenarioWorld, scenarioWorld } from "../src/scenario-world.ts";

/** ISO-8601 UTC with milliseconds, the form every timestamp is stored in. */
const at = (iso: string): string => new Date(iso).toISOString();
const NIGHT_START = at("2026-11-02T23:00:00Z"); // 00:00 Europe/Zurich, 3 November 2026
const OTHER_PUSH = at("2026-11-02T23:10:00Z"); // 00:10 Zurich
const NOTES_AT = at("2026-11-02T23:30:00Z"); // 00:30 Zurich
const ALICE_SCHEDULED = at("2026-11-03T05:00:00Z"); // 06:00 Zurich
const MORNING = at("2026-11-03T06:00:00Z"); // 07:00 Zurich

const SKELETON = "export const app = { name: 'service', version: '0.1.0' };\n";
const CONFIG = "export const config = { port: 8080, name: 'service' };\n";
const LOGGER = "export const log = (m: string) => console.log(m);\n";
const HEALTH =
  "import { config } from './shared/config';\nexport const health = () => ({ ok: true, name: config.name });\n";
const EXPORT = "export const exportBilling = () => 'id,amount\\n';\n";

const hourInZurich = (iso: string): number =>
  Number(
    new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Zurich", hour: "2-digit", hour12: false })
      .formatToParts(new Date(iso))
      .find((p) => p.type === "hour")?.value,
  ) % 24;

describe("scenario 1: the good day", () => {
  let w: ScenarioWorld;
  beforeAll(async () => {
    w = await scenarioWorld({ start: NIGHT_START });
  });
  afterAll(async () => {
    await w?.close();
  });

  it("notes at night, a scheduled session, the other person's change on GitHub picked up, work reviewed, PRs open, a summary and questions by morning", async () => {
    const T1 = "Shared config module";
    const T2 = "Logging helper";
    const T3 = "Health endpoint";
    const T4 = "Billing export";
    w.provider.pushReplies(
      ...coderWrites(T1, { "src/shared/config.ts": CONFIG }),
      ...coderWrites(T2, { "src/shared/log.ts": LOGGER }),
      ...coderWrites(T3, { "src/health.ts": HEALTH }),
      ...coderWrites(T4, { "src/billing/export.ts": EXPORT }),
      ...criticAccepts(),
    );

    // --- The night -------------------------------------------------------------------------
    // M, another person, puts the skeleton on main on GitHub; nothing of M's is in J's store.
    await w.advanceTo(OTHER_PUSH);
    await w.other.github.putFile(w.project.repo, {
      path: "src/app.ts",
      content: SKELETON,
      message: "Add the repository skeleton",
      branch: "main",
    });
    expect(await w.fileOnHost("src/app.ts", "main")).toBe(SKELETON);
    expect((await w.store.human.list()).map((h) => h.id)).toEqual([w.j.id]);

    // J leaves notes for the morning and adds the day's tasks to the plan.
    await w.advanceTo(NOTES_AT);
    const note = await w.leaveNote(w.j, "Keep the health endpoint tiny; no framework.", {
      kind: "note",
      priority: 2,
    });
    const idea = await w.leaveNote(w.j, "Billing export as CSV first, JSON later.", {
      kind: "idea",
    });
    const t1 = await w.addTask({
      title: T1,
      outcome: "src/shared/config.ts exports the config",
      acceptanceCriteria: ["src/shared/config.ts exists and exports config"],
      priority: 90,
    });
    const t2 = await w.addTask({
      title: T2,
      outcome: "src/shared/log.ts exports a log helper",
      acceptanceCriteria: ["src/shared/log.ts exists"],
      priority: 80,
    });
    const t3 = await w.addTask({
      title: T3,
      outcome: "src/health.ts answers with the service name from src/shared/config.ts",
      acceptanceCriteria: ["src/health.ts reads src/shared/config.ts"],
      priority: 70,
    });
    const t4 = await w.addTask({
      title: T4,
      outcome: "src/billing/export.ts writes the billing CSV (money: tier 3)",
      acceptanceCriteria: ["src/billing/export.ts exists"],
      riskTier: 3,
      priority: 60,
    });
    for (const q of [note, idea]) {
      expect(q.status).toBe("queued");
      expect(q.human_id).toBe(w.j.id);
      expect(hourInZurich(q.created_at)).toBeLessThan(6);
    }

    // --- The morning: the scheduled session ------------------------------------------------
    w.schedule(w.alice, { time: "06:00" });
    await w.advanceTo(ALICE_SCHEDULED);
    const alice = await w.scheduledResult(w.alice);

    // --- Clause: a scheduled session runs ---------------------------------------------------
    const aliceSession = await w.store.session.mustGet(alice.sessionId);
    expect(aliceSession.trigger).toBe("schedule");
    expect(aliceSession.started_at).toBe(ALICE_SCHEDULED);
    expect(aliceSession.status).toBe("completed");
    const aliceLog = w.alice.scheduler.log.filter((l) => l.result === "started");
    expect(aliceLog).toHaveLength(1);
    expect(aliceLog[0]?.req.reason).toBe("daily at 06:00 Europe/Zurich");
    expect(aliceLog[0]?.at).toBe(ALICE_SCHEDULED);
    const aliceEvents = await w.eventsOf(alice.sessionId);
    expect(aliceEvents.find((e) => e.type === "session.started")?.payload).toMatchObject({
      trigger: "schedule",
    });

    // --- Clause: notes left at night reached the morning session ----------------------------
    // Both items were consumed by the scheduled session (started after the notes, before
    // 07:00), whose brief carried them in priority order; it wrote the `queue.consumed` event
    // and audit row (ids, never the text).
    const noteRows = await Promise.all([note, idea].map((q) => w.store.queue.mustGet(q.id)));
    for (const q of noteRows) expect(q.status).toBe("consumed");
    expect(noteRows.map((q) => q.consumed_by_session)).toEqual([alice.sessionId, alice.sessionId]);
    expect((aliceSession.started_at ?? "") > NOTES_AT).toBe(true);
    expect((aliceSession.started_at ?? "z") < MORNING).toBe(true);
    expect(alice.brief.queue.count).toBe(2);
    expect(alice.brief.queue.items.map((i) => i.text)).toEqual([note.text, idea.text]);
    expect(alice.brief.queue.items.map((i) => i.kind)).toEqual(["note", "idea"]);
    const aliceBrief = w.briefs.find((b) => b.sessionId === alice.sessionId);
    expect(aliceBrief?.text).toContain(note.text);
    expect(aliceBrief?.text).toContain(idea.text);
    const consumedEvent = aliceEvents.find((e) => e.type === "queue.consumed");
    expect(consumedEvent?.payload).toMatchObject({
      ids: [note.id, idea.id],
      count: 2,
      skipped: [],
    });
    const consumedAudit = await w.auditRows({
      sessionId: alice.sessionId,
      tool: QUEUE_CONSUMED_AUDIT_TOOL,
    });
    expect(consumedAudit).toHaveLength(1);
    expect(consumedAudit[0]).toMatchObject({ allowed: true, agent_id: w.alice.agent.id });
    expect(JSON.parse(consumedAudit[0]?.input_summary ?? "{}")).toMatchObject({
      sessionId: alice.sessionId,
      items: [note.id, idea.id],
    });
    expect(JSON.parse(consumedAudit[0]?.result_summary ?? "{}")).toEqual({
      consumed: [note.id, idea.id],
      skipped: [],
    });
    for (const row of consumedAudit) {
      expect(row.input_summary).not.toContain(note.text);
      expect(row.result_summary).not.toContain(idea.text);
    }
    // Consumed once: nothing is left queued on the project.
    expect(await w.store.queue.pending(w.project.id)).toEqual([]);

    // --- Clause: the other person's change is picked up -------------------------------------
    // M's skeleton on main is under every branch of the morning: the health endpoint's branch
    // carries it beside its own file. J's store holds no row of M's (no human, agent, message,
    // claim or peer feed entry): under D9 the other person is met on GitHub only.
    const t3Row = await w.store.task.mustGet(t3.id);
    expect(t3Row.branch).toBeTruthy();
    expect(await w.fileOnHost("src/app.ts", t3Row.branch ?? undefined)).toBe(SKELETON);
    expect(await w.fileOnHost("src/health.ts", t3Row.branch ?? undefined)).toBe(HEALTH);
    expect(await w.fileOnHost("src/app.ts", "main")).toBe(SKELETON);
    expect((await w.store.agent.list()).every((a) => a.owner_human_id === w.j.id)).toBe(true);
    expect(alice.skipped).toEqual([]);

    // --- Clause: work is reviewed (the critic in the loop) -----------------------------------
    for (const [task, tier, model, verdict, status] of [
      [t1, 1, "fake-sonnet", "accept", "done"],
      [t2, 1, "fake-sonnet", "accept", "done"],
      [t3, 1, "fake-sonnet", "accept", "done"],
      [t4, 3, "fake-opus", "human", "needs_human"],
    ] as const) {
      const reviews = await w.store.review.forTask(task.id);
      expect(reviews).toHaveLength(1);
      expect(reviews[0]).toMatchObject({
        tier,
        critic_model: model,
        verdict,
        session_id: alice.sessionId,
        author_agent: w.alice.criticAgent.id,
      });
      const row = await w.store.task.mustGet(task.id);
      expect(row.status).toBe(status);
      const verdictEvent = aliceEvents.find(
        (e) => e.type === "critic.verdict" && (e.payload as { taskId?: string }).taskId === task.id,
      );
      expect(verdictEvent?.payload).toMatchObject({ tier, verdict });
    }
    expect(alice.completed).toEqual([t1.id, t2.id, t3.id]);
    expect(alice.needsHuman).toEqual([t4.id]);
    expect((await w.store.task.mustGet(t3.id)).reason).toMatch(/^critic accepted/);

    // --- Clause: PRs open in the git host ---------------------------------------------------
    const prs = await w.pullRequests({ state: "all" });
    for (const task of [t1, t2, t3, t4]) {
      const row = await w.store.task.mustGet(task.id);
      const pr = prs.find((p) => p.htmlUrl === row.pr_url);
      expect(pr, `PR of ${task.title}`).toBeDefined();
      expect(pr?.state).toBe("open");
      expect(pr?.head.ref).toBe(row.branch);
      expect(pr?.base.ref).toBe("main");
    }
    expect(prs.filter((p) => p.state === "open")).toHaveLength(4);
    const opened = w.gitHost
      .events()
      .filter((e) => e.event === "pull_request" && e.action === "opened");
    expect(opened).toHaveLength(4);

    // --- Clause: a summary and questions arrive by morning ----------------------------------
    const jInbox = await w.inbox(w.j);
    const summary = jInbox.find(
      (m) =>
        m.type === "info" &&
        m.from_agent_id === w.alice.agent.id &&
        m.created_at >= ALICE_SCHEDULED,
    );
    // One Update line in J's Inbox (design §3.8): the project and the news; the decision that
    // waits is its card's to say, beside it (§5.10); the session's result (at most three lines,
    // §5) is on the session and the project.
    expect(summary?.body).toBe(
      'Sample service: did 3 tasks: "Shared config module", "Logging helper" and "Health endpoint".',
    );
    expect((summary?.created_at ?? "") < MORNING).toBe(true);
    expect(aliceSession.summary.split("\n").slice(0, 2)).toEqual([
      '"Billing export" needs your decision (Inbox).',
      'Did 3 tasks: "Shared config module", "Logging helper" and "Health endpoint".',
    ]);
    const questions = await w.humanRequests(w.j, { status: "open" });
    expect(questions).toHaveLength(1);
    expect(questions[0]).toMatchObject({
      task_id: t4.id,
      session_id: alice.sessionId,
      kind: "approval",
      blocking: true,
      author_agent: w.alice.criticAgent.id,
    });
    // The card names its task (U-073), in words (design §3.8: no tier or grade on the card),
    // and its options say what they do.
    expect(questions[0]?.why).toMatch(/^"[^"]+" needs your sign-off\. The critic said: "/);
    expect(questions[0]?.options).toEqual(["Accept the work", "Send it back", "Cancel task"]);
    expect((questions[0]?.created_at ?? "") < MORNING).toBe(true);
    // No handoff message: the project's one agent is J's (the members as the app writes them).
    expect((await w.store.message.list()).filter((m) => m.type === "handoff")).toEqual([]);

    // --- The session ended cleanly: claims released, every tool call audited, none denied ---
    for (const task of [t1, t2, t3, t4])
      expect((await w.store.task.mustGet(task.id)).claimed_by).toBeNull();
    const FILE_TOOLS: string[] = ["write_file", "read_file"];
    const rows = await w.auditRows({ sessionId: alice.sessionId });
    expect(rows.length).toBeGreaterThanOrEqual(1);
    expect(rows.filter((r) => !r.allowed)).toHaveLength(0);
    // Every tool call a specialist made went through the hooks: one allowed row per `tool_call`
    // run event of the session's coder runs, each row on its run. Here that is one coder run and
    // one file write per task.
    const coderRuns = (await w.store.run.forSession(alice.sessionId)).filter(
      (r) => r.specialist === "coder",
    );
    expect(coderRuns).toHaveLength(4);
    const calls = w.runEvents.filter(
      (r) => r.event.type === "tool_call" && coderRuns.some((run) => run.task_id === r.taskId),
    );
    const fileRows = rows.filter((r) => FILE_TOOLS.includes(r.tool));
    expect(fileRows).toHaveLength(calls.length);
    expect(fileRows.filter((r) => r.tool === "write_file")).toHaveLength(4);
    expect(new Set(fileRows.map((r) => r.run_id))).toEqual(new Set(coderRuns.map((r) => r.id)));
    // The critic's review tool once per task review, behind the same hooks.
    expect(rows.filter((r) => r.tool === SUBMIT_REVIEW_TOOL)).toHaveLength(
      (await w.store.review.forSession(alice.sessionId)).filter((r) => r.task_id).length,
    );
    const ended = aliceEvents.find((e) => e.type === "session.ended");
    expect(ended?.payload).toMatchObject({ status: "completed", stopReason: "completed" });
    // The rules turned the tier 3 accept into a human sign-off: that is an outward action of
    // the critic's code with an audit row of its own (ADR 0042), in Alice's session only.
    const adjusted = await w.auditRows({ tool: VERDICT_ADJUSTED_AUDIT_TOOL });
    expect(adjusted).toHaveLength(1);
    expect(adjusted[0]).toMatchObject({
      session_id: alice.sessionId,
      agent_id: w.alice.criticAgent.id,
      allowed: true,
    });
    expect(JSON.parse(adjusted[0]?.input_summary ?? "{}")).toMatchObject({
      taskId: t4.id,
      tier: 3,
    });
    expect(adjusted[0]?.result_summary).toContain("verdict human");

    // --- Secrets: the install's git token reached no row, event or message ------------------
    const dump = JSON.stringify([
      await w.store.auditLog.list(),
      await w.store.message.list(),
      await w.store.humanRequest.list(),
      await w.store.task.list(),
      await w.store.session.list(),
      await w.store.run.list(),
      aliceEvents,
      w.briefs.map((b) => b.text),
    ]);
    for (const install of w.installs) expect(dump).not.toContain(install.gitTokenValue);
  }, 90_000);
});
