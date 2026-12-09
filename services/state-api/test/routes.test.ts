import { readdir } from "node:fs/promises";
import { join } from "@forerunner/platform";
import type { MessageView } from "@forerunner/runtime/daemon/api-types";
import { resultAfterWait } from "@forerunner/runtime/daemon/run-indicator";
import { crashContinueOf, requestContexts, requestView } from "@forerunner/runtime/daemon/views";
import { PR_KEPT_GONE_REASON, prWaitsNext } from "@forerunner/runtime/session/github-wait";
import { INTERRUPTED_STOP_REASON } from "@forerunner/runtime/session/recovery";
import { INTERRUPTED_UPDATE_LEAD } from "@forerunner/runtime/session/recovery-words";
import { DecisionLog, isYes } from "@forerunner/runtime/wiring/state-ports";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// sk-carried-nc (W8j-fxpw-approvalsraw): the approvals web page's own schema for the service's
// answers (a browser bundle with no package of its own to import; read here by path).
import {
  InboxView as ApprovalsInboxView,
  needsYouOf as approvalsNeedsYouOf,
} from "../../../apps/approvals-web/src/api/types.ts";
import { AGENT_NAME_TTL_MS } from "../src/http.ts";
import { PHONE_CONTINUE_LINE } from "../src/views.ts";
import { ADMIN_TOKEN, type DeviceClient, type Harness, harness, json } from "./helpers.ts";

describe("state service routes", () => {
  let h: Harness;
  let phone: DeviceClient;
  beforeEach(async () => {
    h = await harness();
    phone = await h.pairDevice(h.seed.ada.id);
  });
  afterEach(() => h.close());

  it("GET /health reports version, schema state and time without authentication", async () => {
    const res = await h.anonymous.get("/health");
    expect(res.status).toBe(200);
    const body = await json<{
      ok: boolean;
      version: string;
      schema: { code: number; applied: number; state: string };
      time: string;
      dialect: string;
    }>(res);
    expect(body.ok).toBe(true);
    expect(body.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(body.schema.applied).toBe(body.schema.code);
    expect(body.schema.state).toBe("current");
    expect(body.time).toBe(h.clock.nowIso());
    expect(body.dialect).toBe("sqlite");
  });

  it("unknown routes answer 404 with the error shape", async () => {
    const res = await h.admin.get("/nothing-here");
    expect(res.status).toBe(404);
    expect((await json(res)).code).toBe("not_found");
  });

  it("lists projects as ProjectCards with spend, budget, waiting count and health", async () => {
    await h.store.costLedger.record({
      human_id: h.seed.ada.id,
      project_id: h.seed.project.id,
      kind: "api",
      usd_micro: 1_000_000,
      chf_micro: 800_000,
      rate_chf_per_usd: 0.8,
      model: "fake-haiku",
    });
    await h.store.humanRequest.insert({
      human_id: h.seed.ada.id,
      project_id: h.seed.project.id,
      kind: "decision",
      why: "pick",
      blocking: true,
    });
    const body = await json<{ projects: Record<string, unknown>[] }>(await phone.get("/projects"));
    expect(body.projects).toHaveLength(1);
    const card = body.projects[0] as {
      name: string;
      spend: { usdMicro: number; chfMicro: number };
      budget: { usdMicro: number; chfMicro: number };
      waitingOnYou: number;
      health: string;
      nextMilestone: { name: string } | null;
    };
    expect(card.name).toBe("Demo");
    expect(card.spend).toEqual({ usdMicro: 1_000_000, chfMicro: 800_000 });
    expect(card.budget).toEqual({ usdMicro: 50_000_000, chfMicro: 40_000_000 });
    expect(card.waitingOnYou).toBe(1);
    expect(card.health).toBe("blocked");
    expect(card.nextMilestone?.name).toBe("First cut");
    expect((await phone.get(`/projects/${h.seed.project.id}`)).status).toBe(200);
    expect((await phone.get("/projects/missing")).status).toBe(404);
  });

  it("lists, gets and transitions tasks with the version check", async () => {
    const list = await json<{ tasks: { id: string; status: string; version: number }[] }>(
      await phone.get(`/projects/${h.seed.project.id}/tasks?status=ready`),
    );
    expect(list.tasks.map((t) => t.id).sort()).toEqual([h.seed.task1.id, h.seed.task2.id].sort());
    const one = await json<{ id: string; version: number; status: string }>(
      await phone.get(`/tasks/${h.seed.task1.id}`),
    );
    expect(one.status).toBe("ready");

    const stale = await phone.post(`/tasks/${h.seed.task1.id}/transition`, {
      version: one.version + 5,
      to: "cancelled",
      reason: "no longer needed",
    });
    expect(stale.status).toBe(409);
    expect((await json(stale)).code).toBe("version_conflict");

    const illegal = await phone.post(`/tasks/${h.seed.task1.id}/transition`, {
      version: one.version,
      to: "done",
      reason: "skip",
    });
    expect(illegal.status).toBe(400);

    const ok = await phone.post(`/tasks/${h.seed.task1.id}/transition`, {
      version: one.version,
      to: "cancelled",
      reason: "dropped",
    });
    expect(ok.status).toBe(200);
    const after = await json<{ status: string; version: number }>(ok);
    expect(after.status).toBe("cancelled");
    expect(after.version).toBe(one.version + 1);
    expect(
      (await phone.post("/tasks/missing/transition", { version: 1, to: "ready", reason: "x" }))
        .status,
    ).toBe(404);
    expect((await phone.get(`/projects/${h.seed.project.id}/milestones`)).status).toBe(200);
  });

  it("inbox, send and receipts: delivered < read < acted, first receipt wins, other humans refused", async () => {
    const sent = await json<{ id: string }>(
      await h.admin.post("/messages", {
        fromAgentId: h.seed.alice.id,
        toHumanId: h.seed.ada.id,
        projectId: h.seed.project.id,
        type: "question",
        body: "Ship on Friday?",
        requiresAck: true,
      }),
    );
    const inbox = await json<{
      messages: { id: string; fromAgentName: string; readAt: string | null }[];
      requests: unknown[];
      blockingCount: number;
    }>(await phone.get("/inbox"));
    expect(inbox.messages.map((m) => m.id)).toEqual([sent.id]);
    expect(inbox.messages[0]?.fromAgentName).toBe("Alice");

    const delivered = await json<{ deliveredAt: string | null; readAt: string | null }>(
      await phone.post(`/messages/${sent.id}/receipt`, { state: "delivered" }),
    );
    expect(delivered.deliveredAt).toBe(h.clock.nowIso());
    expect(delivered.readAt).toBeNull();
    await h.clock.advance(1000);
    const read = await json<{ deliveredAt: string; readAt: string }>(
      await phone.post(`/messages/${sent.id}/receipt`, { state: "read" }),
    );
    expect(read.deliveredAt).toBe(delivered.deliveredAt);
    expect(read.readAt).toBe(h.clock.nowIso());
    await h.clock.advance(1000);
    const acted = await json<{ actedAt: string; readAt: string }>(
      await phone.post(`/messages/${sent.id}/receipt`, { state: "acted" }),
    );
    expect(acted.readAt).toBe(read.readAt);
    expect(acted.actedAt).toBe(h.clock.nowIso());
    const unread = await json<{ messages: unknown[] }>(await phone.get("/inbox?unreadOnly=1"));
    expect(unread.messages).toHaveLength(0);

    const bobPhone = await h.pairDevice(h.seed.bob.id);
    expect((await bobPhone.post(`/messages/${sent.id}/receipt`, { state: "read" })).status).toBe(
      403,
    );
    expect((await bobPhone.get(`/inbox?humanId=${h.seed.ada.id}`)).status).toBe(403);
    expect(
      (
        await bobPhone.post("/messages", {
          fromAgentId: h.seed.alice.id,
          toHumanId: h.seed.bob.id,
          body: "as alice",
        })
      ).status,
    ).toBe(403);
    expect(
      (await phone.post("/messages", { fromAgentId: h.seed.alice.id, body: "nobody" })).status,
    ).toBe(400);
    expect((await phone.post("/messages/missing/receipt", { state: "read" })).status).toBe(404);
  });

  it("receipts come only from the addressee: the sender's device is refused, reads stay allowed", async () => {
    const bobPhone = await h.pairDevice(h.seed.bob.id);
    // Ada's phone sends Alice -> Bob with requires_ack; Ada's phone must not acknowledge it herself.
    const sent = await json<{ id: string }>(
      await phone.post("/messages", {
        fromAgentId: h.seed.alice.id,
        toHumanId: h.seed.bob.id,
        type: "handoff",
        body: "over to you",
        requiresAck: true,
      }),
    );
    for (const state of ["delivered", "read", "acted"] as const) {
      const forged = await phone.post(`/messages/${sent.id}/receipt`, { state });
      expect(forged.status).toBe(403);
    }
    const untouched = await h.store.message.mustGet(sent.id);
    expect(untouched.delivered_at).toBeNull();
    expect(untouched.acted_at).toBeNull();
    // The sender may still read what it sent.
    expect((await phone.get(`/messages/${sent.id}`)).status).toBe(200);
    // The same rule applies through the offline outbox.
    const batch = await json<{ results: { status: string; code?: string }[] }>(
      await phone.post("/sync/outbox", {
        actions: [
          {
            clientId: "forge-receipt-1",
            kind: "message.receipt",
            payload: { id: sent.id, state: "read" },
            createdAt: h.clock.nowIso(),
          },
        ],
      }),
    );
    expect(batch.results[0]).toMatchObject({ status: "rejected", code: "forbidden" });
    // The addressee's phone acknowledges.
    expect((await bobPhone.post(`/messages/${sent.id}/receipt`, { state: "acted" })).status).toBe(
      200,
    );
    // A message to Bob's agent: only Bob's devices (or the runtime) may receipt it.
    const toAgent = await json<{ id: string }>(
      await phone.post("/messages", {
        fromAgentId: h.seed.alice.id,
        toAgentId: h.seed.bobAgent.id,
        body: "to bobby",
      }),
    );
    expect(
      (await phone.post(`/messages/${toAgent.id}/receipt`, { state: "delivered" })).status,
    ).toBe(403);
    expect(
      (await bobPhone.post(`/messages/${toAgent.id}/receipt`, { state: "delivered" })).status,
    ).toBe(200);
    expect((await h.admin.post(`/messages/${toAgent.id}/receipt`, { state: "read" })).status).toBe(
      200,
    );
  });

  it("helpers-core (HL-9): a running session's task names the specialist whose run it is, never its helper's row", async () => {
    const run = (specialist: string, more: Record<string, unknown> = {}) =>
      h.store.run.insert({
        task_id: h.seed.task1.id,
        session_id: h.seed.session.id,
        specialist,
        model: "m",
        provider: "fake",
        effort: "medium",
        prompt_version: "v1",
        billing_source_id: null,
        outcome: "running",
        ...more,
      } as never);
    const parent = await run("coder");
    await h.clock.advance(60_000);
    // The helper's row is written after its parent's: the session's newest run row.
    await run("coder-helper", { id: `${parent.id}-h1`, parent_run_id: parent.id, depth: 2 });
    const view = await json<{ currentTask: { id: string; specialist: string } | null }>(
      await phone.get(`/sessions/${h.seed.session.id}`),
    );
    expect(view.currentTask).toMatchObject({ id: h.seed.task1.id, specialist: "coder" });
  });

  it("sessions are scoped to the device's human's agents; unaddressed requests are the runtime's", async () => {
    const bobPhone = await h.pairDevice(h.seed.bob.id);
    const bobs = await json<{ sessions: unknown[] }>(await bobPhone.get("/sessions"));
    expect(bobs.sessions).toEqual([]);
    expect((await bobPhone.get(`/sessions/${h.seed.session.id}`)).status).toBe(403);
    expect((await bobPhone.get(`/sessions?agentId=${h.seed.alice.id}`)).status).toBe(403);
    const adas = await json<{ sessions: { id: string }[] }>(await phone.get("/sessions"));
    expect(adas.sessions.map((s) => s.id)).toEqual([h.seed.session.id]);
    expect((await phone.get(`/sessions/${h.seed.session.id}`)).status).toBe(200);
    const all = await json<{ sessions: { id: string }[] }>(await h.admin.get("/sessions"));
    expect(all.sessions.map((s) => s.id)).toEqual([h.seed.session.id]);

    const unaddressed = await h.store.humanRequest.insert({
      human_id: null,
      project_id: h.seed.project.id,
      kind: "decision",
      why: "anyone?",
      options: ["a", "b"],
    });
    expect((await phone.get(`/requests/${unaddressed.id}`)).status).toBe(403);
    const list = await json<{ requests: { id: string }[] }>(await phone.get("/requests"));
    expect(list.requests.map((r) => r.id)).not.toContain(unaddressed.id);
    expect(
      (
        await phone.post(`/requests/${unaddressed.id}/answer`, {
          version: unaddressed.version,
          answer: "a",
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await h.admin.post(`/requests/${unaddressed.id}/answer`, {
          version: unaddressed.version,
          answer: "a",
        })
      ).status,
    ).toBe(200);
  });

  it("agent inbox for the runtime and unacknowledged handoffs", async () => {
    await h.admin.post("/messages", {
      fromAgentId: h.seed.bobAgent.id,
      toAgentId: h.seed.alice.id,
      type: "handoff",
      body: "done: parser; next: docs",
      requiresAck: true,
    });
    const inbox = await json<{ messages: { type: string }[] }>(
      await h.admin.get(`/inbox?agentId=${h.seed.alice.id}`),
    );
    expect(inbox.messages.map((m) => m.type)).toEqual(["handoff"]);
    const mine = await json<{ messages: { type: string }[] }>(
      await phone.get(`/inbox?agentId=${h.seed.alice.id}`),
    );
    expect(mine.messages).toHaveLength(1);
    const bobPhone = await h.pairDevice(h.seed.bob.id);
    expect((await bobPhone.get(`/inbox?agentId=${h.seed.alice.id}`)).status).toBe(403);
  });

  it("human requests: open list, answer with version, 409 on a stale version, 404 unknown", async () => {
    const r = await h.store.humanRequest.insert({
      human_id: h.seed.ada.id,
      project_id: h.seed.project.id,
      kind: "decision",
      why: "Which database?",
      options: ["sqlite", "postgres"],
      blocking: true,
    });
    const open = await json<{
      requests: { id: string; projectName: string; options: string[] }[];
      blockingCount: number;
    }>(await phone.get("/requests"));
    expect(open.requests.map((x) => x.id)).toEqual([r.id]);
    expect(open.requests[0]?.projectName).toBe("Demo");
    expect(open.requests[0]?.options).toEqual(["sqlite", "postgres"]);
    expect(open.blockingCount).toBe(1);
    // U-073: a card about a task names it beside the project; one about none names none.
    const task = await h.store.task.insert({
      project_id: h.seed.project.id,
      title: "Pick the database",
      outcome: "chosen",
      status: "needs_human",
      reason: "seed",
    });
    const about = await h.store.humanRequest.insert({
      human_id: h.seed.ada.id,
      project_id: h.seed.project.id,
      task_id: task.id,
      kind: "approval",
      why: "Critic sign-off needed",
      options: ["accept", "revise", "cancel"],
      blocking: true,
    });
    const named = await json<{ requests: { id: string; taskTitle: string | null }[] }>(
      await phone.get("/requests"),
    );
    expect(named.requests.find((x) => x.id === about.id)?.taskTitle).toBe("Pick the database");
    expect(named.requests.find((x) => x.id === r.id)?.taskTitle).toBeNull();
    await h.store.humanRequest.withdraw(about.id, about.version);
    const stale = await phone.post(`/requests/${r.id}/answer`, {
      version: r.version + 1,
      answer: "postgres",
    });
    expect(stale.status).toBe(409);
    const ok = await json<{ status: string; answer: unknown }>(
      await phone.post(`/requests/${r.id}/answer`, { version: r.version, answer: "postgres" }),
    );
    expect(ok.status).toBe("answered");
    expect(ok.answer).toBe("postgres");
    const twice = await phone.post(`/requests/${r.id}/answer`, {
      version: r.version + 1,
      answer: "sqlite",
    });
    expect(twice.status).toBe(400);
    expect((await phone.post("/requests/missing/answer", { version: 1, answer: "x" })).status).toBe(
      404,
    );
    const bobPhone = await h.pairDevice(h.seed.bob.id);
    expect((await bobPhone.get(`/requests/${r.id}`)).status).toBe(403);
  });

  it("answering a decision request writes the decision-log entry: who, what, when, from which device; supersede through the outbox; nothing for an approval", async () => {
    const why = "Which database?";
    const r = await h.store.humanRequest.insert({
      human_id: h.seed.ada.id,
      project_id: h.seed.project.id,
      kind: "decision",
      why,
      options: ["sqlite", "postgres"],
      blocking: true,
    });
    await h.clock.advance(5 * 60_000);
    const res = await phone.post(`/requests/${r.id}/answer`, {
      version: r.version,
      answer: "postgres",
    });
    expect(res.status).toBe(200);
    const answeredAt = h.clock.nowIso();
    // The same entry the daemon's answer route writes: one current decision on the project.
    const current = await h.store.decision.current(h.seed.project.id);
    expect(current).toHaveLength(1);
    const first = current[0] as (typeof current)[number];
    expect(first).toMatchObject({
      project_id: h.seed.project.id,
      question: why,
      options: ["sqlite", "postgres"],
      chosen: "postgres",
      decided_by: h.seed.ada.id,
      author_human: h.seed.ada.id,
      created_at: answeredAt,
      supersedes: null,
      superseded_by: null,
    });
    // From which device, and for which request (the row has no device column).
    expect(first.rationale).toBe(
      `request ${r.id} answered from device ${phone.deviceId} (phone) through the state service`,
    );
    expect(await h.store.decision.findAnswered(h.seed.project.id, "which database")).toMatchObject({
      id: first.id,
    });
    // The service lists it, and the change feed carried it.
    const listed = await json<{ decisions: { id: string; decidedBy: string }[] }>(
      await phone.get(`/projects/${h.seed.project.id}/decisions`),
    );
    expect(listed.decisions.map((d) => d.id)).toEqual([first.id]);
    const events = h.api.bus.since(0, (e) => e.type === "decision.changed") ?? [];
    expect(events.map((e) => e.payload)).toEqual([
      { id: first.id, version: first.version, requestId: r.id },
    ]);

    // An answered approval is not a decision: nothing is written.
    const approval = await h.store.humanRequest.insert({
      human_id: h.seed.ada.id,
      project_id: h.seed.project.id,
      kind: "approval",
      why: "Merge the PR?",
      options: ["yes", "no"],
      blocking: true,
    });
    expect(
      (
        await phone.post(`/requests/${approval.id}/answer`, {
          version: approval.version,
          answer: "yes",
        })
      ).status,
    ).toBe(200);
    expect(await h.store.decision.current(h.seed.project.id)).toHaveLength(1);

    // A different answer to the same question through the outbox supersedes the first entry.
    const again = await h.store.humanRequest.insert({
      human_id: h.seed.ada.id,
      project_id: h.seed.project.id,
      kind: "decision",
      why,
      options: ["sqlite", "postgres"],
      blocking: true,
    });
    await h.clock.advance(60_000);
    const sync = await phone.post("/sync/outbox", {
      actions: [
        {
          clientId: "22222222-1",
          kind: "request.answer",
          payload: { id: again.id, version: again.version, answer: "sqlite" },
          createdAt: h.clock.nowIso(),
        },
      ],
    });
    expect(sync.status).toBe(200);
    const after = await h.store.decision.current(h.seed.project.id);
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({
      chosen: "sqlite",
      decided_by: h.seed.ada.id,
      supersedes: first.id,
      created_at: h.clock.nowIso(),
    });
    expect(after[0]?.rationale).toContain(
      `request ${again.id} answered from device ${phone.deviceId}`,
    );
    expect((await h.store.decision.mustGet(first.id)).superseded_by).toBe(after[0]?.id);

    // The runtime answering an unaddressed request through the service is logged as the
    // runtime, naming its install.
    const unaddressed = await h.store.humanRequest.insert({
      project_id: h.seed.project.id,
      kind: "decision",
      why: "Which region?",
      options: ["eu", "us"],
      blocking: false,
    });
    const byRuntime = await h.admin.post(
      `/requests/${unaddressed.id}/answer`,
      { version: unaddressed.version, answer: "eu" },
      { headers: { "x-forerunner-install": "pc-ada" } },
    );
    expect(byRuntime.status).toBe(200);
    const region = await h.store.decision.findAnswered(h.seed.project.id, "Which region?");
    expect(region).toMatchObject({ chosen: "eu", decided_by: "runtime", author_human: "runtime" });
    expect(region?.rationale).toBe(
      `request ${unaddressed.id} answered from the runtime (install pc-ada) through the state service`,
    );
    expect(await h.store.decision.current(h.seed.project.id)).toHaveLength(2);
  });

  it("the answer and its decision-log entry are one write: a failed decision write leaves the request open and the retry succeeds", async () => {
    const r = await h.store.humanRequest.insert({
      human_id: h.seed.ada.id,
      project_id: h.seed.project.id,
      kind: "decision",
      why: "Which queue?",
      options: ["redis", "postgres"],
      blocking: true,
    });
    const spy = vi
      .spyOn(DecisionLog.prototype, "recordAnswer")
      .mockRejectedValueOnce(new Error("decision table unavailable"));
    try {
      const failed = await phone.post(`/requests/${r.id}/answer`, {
        version: r.version,
        answer: "postgres",
      });
      expect(failed.status).toBe(500);
      expect(spy).toHaveBeenCalledTimes(1);
      // Rolled back together: the request is still open at its version, no decision row, and
      // nothing went on the change feed.
      expect(await h.store.humanRequest.get(r.id)).toMatchObject({
        status: "open",
        version: r.version,
        answer: null,
      });
      expect(await h.store.decision.current(h.seed.project.id)).toEqual([]);
      expect(
        h.api.bus.since(
          0,
          (e) => e.type === "human_request.changed" || e.type === "decision.changed",
        ) ?? [],
      ).toEqual([]);
      // The retry at the same version (re-signed a moment later, as a client would) goes
      // through and writes both.
      await h.clock.advance(1_000);
      const retry = await phone.post(`/requests/${r.id}/answer`, {
        version: r.version,
        answer: "postgres",
      });
      expect(retry.status).toBe(200);
      expect(await h.store.humanRequest.get(r.id)).toMatchObject({
        status: "answered",
        answer: "postgres",
      });
      expect(await h.store.decision.current(h.seed.project.id)).toMatchObject([
        { question: "Which queue?", chosen: "postgres", decided_by: h.seed.ada.id },
      ]);
    } finally {
      spy.mockRestore();
    }
  });

  it("records and lists decisions, with supersede", async () => {
    const first = await json<{ id: string; chosen: string; decidedBy: string }>(
      await phone.post(`/projects/${h.seed.project.id}/decisions`, {
        question: "Which DB?",
        options: ["a", "b"],
        chosen: "a",
        rationale: "simpler",
      }),
    );
    expect(first.decidedBy).toBe(h.seed.ada.id);
    const second = await json<{ id: string; supersedes: string }>(
      await phone.post(`/projects/${h.seed.project.id}/decisions`, {
        question: "Which DB?",
        chosen: "b",
        supersedes: first.id,
      }),
    );
    expect(second.supersedes).toBe(first.id);
    const current = await json<{ decisions: { id: string }[] }>(
      await phone.get(`/projects/${h.seed.project.id}/decisions`),
    );
    expect(current.decisions.map((d) => d.id)).toEqual([second.id]);
    const all = await json<{ decisions: { id: string }[] }>(
      await phone.get(`/projects/${h.seed.project.id}/decisions?all=1`),
    );
    expect(all.decisions).toHaveLength(2);
    expect(
      (await phone.post("/projects/missing/decisions", { question: "q", chosen: "c" })).status,
    ).toBe(404);
  });

  it("queues notes, tasks and ideas from the phone for the next session", async () => {
    const note = await json<{ id: string; kind: string; humanId: string; status: string }>(
      await phone.post(`/projects/${h.seed.project.id}/queue`, {
        kind: "idea",
        text: "Try a cache",
        priority: 2,
      }),
    );
    expect(note.kind).toBe("idea");
    expect(note.humanId).toBe(h.seed.ada.id);
    expect(note.status).toBe("queued");
    const pending = await h.store.queue.pending(h.seed.project.id);
    expect(pending.map((q) => q.id)).toEqual([note.id]);
    const list = await json<{ items: { id: string }[] }>(
      await phone.get(`/projects/${h.seed.project.id}/queue`),
    );
    expect(list.items.map((i) => i.id)).toEqual([note.id]);
    expect((await phone.post(`/projects/${h.seed.project.id}/queue`, { text: "" })).status).toBe(
      400,
    );
    expect(
      (await h.admin.post(`/projects/${h.seed.project.id}/queue`, { text: "no human" })).status,
    ).toBe(400);
    expect(
      (
        await h.admin.post(`/projects/${h.seed.project.id}/queue?humanId=${h.seed.ada.id}`, {
          text: "ok",
        })
      ).status,
    ).toBe(201);
  });

  it("costs: totals by project for the device's own human only", async () => {
    for (const [human, usd] of [
      [h.seed.ada.id, 2_000_000],
      [h.seed.bob.id, 5_000_000],
    ] as const) {
      await h.store.costLedger.record({
        human_id: human,
        project_id: h.seed.project.id,
        kind: "api",
        usd_micro: usd,
        chf_micro: Math.round(usd * 0.8),
        rate_chf_per_usd: 0.8,
        model: "fake-sonnet",
        specialist: "coder",
      });
    }
    const mine = await json<{
      totals: { usdMicro: number };
      byProject: { label: string }[];
      byModel: { key: string }[];
    }>(await phone.get("/costs"));
    expect(mine.totals.usdMicro).toBe(2_000_000);
    expect(mine.byProject[0]?.label).toBe("Demo");
    expect(mine.byModel[0]?.key).toBe("fake-sonnet");
    expect((await phone.get(`/costs?humanId=${h.seed.bob.id}`)).status).toBe(403);
    const all = await json<{ totals: { usdMicro: number } }>(
      await h.admin.get(`/costs?projectId=${h.seed.project.id}`),
    );
    expect(all.totals.usdMicro).toBe(7_000_000);
    expect((await phone.get("/costs?from=notadate")).status).toBe(400);
  });

  it("reviews: list with findings, comment becomes a message, approve answers the approval request", async () => {
    await h.store.task.patch(h.seed.task1.id, { owner_agent_id: h.seed.alice.id });
    const review = await h.store.review.insert({
      task_id: h.seed.task1.id,
      session_id: h.seed.session.id,
      critic_model: "fake-opus",
      tier: 2,
      grade: 72,
      confidence: 0.8,
      verdict: "human",
      summary: "Needs a look",
    });
    await h.store.finding.insert({
      review_id: review.id,
      task_id: h.seed.task1.id,
      severity: "medium",
      description: "No tests for errors",
      required_action: "add tests",
    });
    const approval = await h.store.humanRequest.insert({
      human_id: h.seed.ada.id,
      project_id: h.seed.project.id,
      task_id: h.seed.task1.id,
      kind: "approval",
      why: "Merge?",
      risk: "medium",
    });
    const list = await json<{
      reviews: { id: string; taskTitle: string; findings: { severity: string }[] }[];
    }>(await phone.get(`/reviews?projectId=${h.seed.project.id}`));
    expect(list.reviews).toHaveLength(1);
    expect(list.reviews[0]?.taskTitle).toBe("Write the parser");
    expect(list.reviews[0]?.findings.map((f) => f.severity)).toEqual(["medium"]);
    expect((await phone.get(`/reviews/${review.id}`)).status).toBe(200);

    const comment = await json<{ messageId: string }>(
      await phone.post(`/reviews/${review.id}/comment`, { body: "Looks fine to me" }),
    );
    const message = await h.store.message.mustGet(comment.messageId);
    expect(message.to_agent_id).toBe(h.seed.alice.id);
    expect(message.from_agent_id).toBe(h.seed.alice.id);
    expect(message.body).toContain("Looks fine to me");

    const approved = await json<{ messageId: string; answeredRequestId: string | null }>(
      await phone.post(`/reviews/${review.id}/approve`, { body: "ship it" }),
    );
    expect(approved.answeredRequestId).toBe(approval.id);
    const request = await h.store.humanRequest.mustGet(approval.id);
    expect(request.status).toBe("answered");
    // A card without options is answered with the verdict's word, which the readers take as a
    // yes (U-027: the former `{ decision }` object read as a no; review-verdict.test.ts covers
    // the cards with options).
    expect(request.answer).toBe("approve");
    expect(isYes(request.answer)).toBe(true);
    const decision = await h.store.message.mustGet(approved.messageId);
    expect(decision.type).toBe("decision");
    expect(decision.requires_ack).toBe(true);
    expect((await phone.post("/reviews/missing/reject", {})).status).toBe(404);
  });

  it("a refused review verdict leaves no decision message; another human's approval is not answered", async () => {
    await h.store.task.patch(h.seed.task1.id, { owner_agent_id: h.seed.alice.id });
    const review = await h.store.review.insert({
      task_id: h.seed.task1.id,
      session_id: h.seed.session.id,
      critic_model: "fake-opus",
      tier: 3,
      grade: 70,
      confidence: 0.7,
      verdict: "human",
      summary: "Deploys to production",
    });
    const high = await h.store.humanRequest.insert({
      human_id: h.seed.ada.id,
      project_id: h.seed.project.id,
      task_id: h.seed.task1.id,
      kind: "approval",
      why: "Merge the deploy PR?",
      risk: "high",
    });
    const decisions = async () =>
      (await h.store.message.list()).filter((m) => m.type === "decision").length;
    const path = `/reviews/${review.id}/approve`;
    // High risk without the biometric flag: 403, the request open, no message to the agent.
    const refused = await phone.post(path, { body: "ship it" });
    expect(refused.status).toBe(403);
    expect((await json(refused)).code).toBe("biometric_required");
    expect((await h.store.humanRequest.mustGet(high.id)).status).toBe("open");
    expect(await decisions()).toBe(0);
    // A stale version: 409, still nothing sent.
    await h.clock.advance(1_000);
    const stale = await phone.post(path, { requestVersion: high.version + 5 }, { biometric: true });
    expect(stale.status).toBe(409);
    expect(await decisions()).toBe(0);
    // With the flag: answered, then exactly one decision message.
    await h.clock.advance(1_000);
    const ok = await json<{ answeredRequestId: string | null }>(
      await phone.post(path, { requestVersion: high.version }, { biometric: true }),
    );
    expect(ok.answeredRequestId).toBe(high.id);
    expect(await decisions()).toBe(1);

    // Bob's approval on the same task (a shared project) is Bob's to answer: Ada's verdict
    // is the message only, never a 403 on someone else's request.
    const bobs = await h.store.humanRequest.insert({
      human_id: h.seed.bob.id,
      project_id: h.seed.project.id,
      task_id: h.seed.task1.id,
      kind: "approval",
      why: "Bob: merge?",
      risk: "high",
    });
    await h.clock.advance(1_000);
    const res = await phone.post(`/reviews/${review.id}/reject`, { body: "not yet" });
    expect(res.status).toBe(200);
    expect((await json<{ answeredRequestId: string | null }>(res)).answeredRequestId).toBeNull();
    expect((await h.store.humanRequest.mustGet(bobs.id)).status).toBe("open");
    expect(await decisions()).toBe(2);
  });

  it("sessions: list, get and the JSON event page", async () => {
    await h.store.event.append(h.seed.session.id, "task.started", { text: "Write the parser" });
    await h.store.event.append(h.seed.session.id, "budget.warning", { message: "80% used" }, 1200);
    const list = await json<{ sessions: { id: string; agentName: string; status: string }[] }>(
      await phone.get(`/sessions?projectId=${h.seed.project.id}`),
    );
    expect(list.sessions.map((s) => s.id)).toEqual([h.seed.session.id]);
    expect(list.sessions[0]?.agentName).toBe("Alice");
    const events = await json<{ events: { seq: number; level: string; text: string }[] }>(
      await phone.get(`/sessions/${h.seed.session.id}/events?afterSeq=1`),
    );
    expect(events.events.map((e) => e.seq)).toEqual([2]);
    expect(events.events[0]?.level).toBe("warning");
    expect(events.events[0]?.text).toContain("80% used");
    const bobPhone = await h.pairDevice(h.seed.bob.id);
    expect((await bobPhone.get(`/sessions/${h.seed.session.id}/events`)).status).toBe(403);
    expect((await phone.get("/sessions/missing")).status).toBe(404);
  });

  it("an agent renamed in the desktop app shows on the phone once the cached name expires (U-025)", async () => {
    const agentNameOnPhone = async () =>
      (
        await json<{ sessions: { agentName: string }[] }>(
          await phone.get(`/sessions?projectId=${h.seed.project.id}`),
        )
      ).sessions[0]?.agentName;
    expect(await agentNameOnPhone()).toBe("Alice");
    // The daemon's route writes the shared store; the service reads names through its cache,
    // whose entries last AGENT_NAME_TTL_MS (30 s) on the store's clock.
    const alice = await h.store.agent.mustGet(h.seed.alice.id);
    await h.store.agent.update(alice.id, alice.version, { name: "Robin" });
    await h.clock.advance(29_999);
    expect(await agentNameOnPhone()).toBe("Alice");
    await h.clock.advance(1);
    expect(await agentNameOnPhone()).toBe("Robin");
    expect(AGENT_NAME_TTL_MS).toBe(30_000);
  });

  it("uploads a file to a project: data_asset row, file on disk, metadata only in the response", async () => {
    const boundary = "----forerunner-test-boundary";
    const content = "hello,world\n1,2\n";
    const body = new TextEncoder().encode(
      [
        `--${boundary}`,
        'Content-Disposition: form-data; name="kind"',
        "",
        "csv",
        `--${boundary}`,
        'Content-Disposition: form-data; name="file"; filename="../../evil name.csv"',
        "Content-Type: text/csv",
        "",
        content,
        `--${boundary}--`,
        "",
      ].join("\r\n"),
    );
    const res = await phone.send("POST", `/projects/${h.seed.project.id}/uploads`, body, {
      "content-type": `multipart/form-data; boundary=${boundary}`,
    });
    expect(res.status).toBe(201);
    const asset = await json<{
      id: string;
      name: string;
      sizeBytes: number;
      kind: string;
      projectIds: string[];
    }>(res);
    expect(asset.sizeBytes).toBe(content.length);
    expect(asset.kind).toBe("csv");
    expect(asset.name).not.toContain("..");
    expect(JSON.stringify(asset)).not.toContain(h.api.config.uploadsDir);
    // The harness writes under its own temp directory, never the developer's data directory.
    expect(h.api.config.uploadsDir.startsWith(h.dir)).toBe(true);
    expect(h.api.config.serviceStateDir.startsWith(h.dir)).toBe(true);
    const row = await h.store.dataAsset.mustGet(asset.id);
    expect(row.owner_device_id).toBe(phone.deviceId);
    const files = await readdir(join(h.api.config.uploadsDir, h.seed.project.id));
    expect(files.some((f) => f.startsWith(asset.id))).toBe(true);
    const listed = await json<{ uploads: { id: string }[] }>(
      await phone.get(`/projects/${h.seed.project.id}/uploads`),
    );
    expect(listed.uploads.map((u) => u.id)).toEqual([asset.id]);
  });

  it("an upload with a clientId is applied once and the list reports the cap", async () => {
    const boundary = "----forerunner-test-boundary";
    const clientId = "0f6c2a4e-upload-retry-1";
    const form = (id: string) =>
      new TextEncoder().encode(
        [
          `--${boundary}`,
          'Content-Disposition: form-data; name="clientId"',
          "",
          id,
          `--${boundary}`,
          'Content-Disposition: form-data; name="file"; filename="photo.jpg"',
          "Content-Type: image/jpeg",
          "",
          "jpeg-bytes",
          `--${boundary}--`,
          "",
        ].join("\r\n"),
      );
    const headers = { "content-type": `multipart/form-data; boundary=${boundary}` };
    const path = `/projects/${h.seed.project.id}/uploads`;
    const before = await json<{ uploads: unknown[] }>(await phone.get(path));
    const first = await phone.send("POST", path, form(clientId), headers);
    expect(first.status).toBe(201);
    const asset = await json<{ id: string }>(first);
    // The resend after a lost answer (signed afresh): same asset, 200, no second file.
    await h.clock.advance(1_000);
    const again = await phone.send("POST", path, form(clientId), headers);
    expect(again.status).toBe(200);
    expect((await json<{ id: string }>(again)).id).toBe(asset.id);
    const listed = await json<{ uploads: { id: string }[]; maxBytes: number }>(
      await phone.get(path),
    );
    expect(listed.uploads).toHaveLength(before.uploads.length + 1);
    expect(listed.maxBytes).toBe(h.api.config.uploadMaxBytes);
    const files = await readdir(join(h.api.config.uploadsDir, h.seed.project.id));
    expect(files.filter((f) => f.startsWith(asset.id))).toHaveLength(1);
    await h.clock.advance(1_000);
    const bad = await phone.send("POST", path, form("no spaces allowed"), headers);
    expect(bad.status).toBe(400);
  });

  it("refuses uploads over the cap and without a file field", async () => {
    const boundary = "----forerunner-test-boundary";
    const big = "x".repeat(70 * 1024);
    const body = new TextEncoder().encode(
      [
        `--${boundary}`,
        'Content-Disposition: form-data; name="file"; filename="big.bin"',
        "",
        big,
        `--${boundary}--`,
        "",
      ].join("\r\n"),
    );
    const res = await phone.send("POST", `/projects/${h.seed.project.id}/uploads`, body, {
      "content-type": `multipart/form-data; boundary=${boundary}`,
    });
    expect(res.status).toBe(413);
    const noFile = new TextEncoder().encode(
      [
        `--${boundary}`,
        'Content-Disposition: form-data; name="kind"',
        "",
        "csv",
        `--${boundary}--`,
        "",
      ].join("\r\n"),
    );
    const bad = await phone.send("POST", `/projects/${h.seed.project.id}/uploads`, noFile, {
      "content-type": `multipart/form-data; boundary=${boundary}`,
    });
    expect(bad.status).toBe(400);
  });

  it("admin token is accepted on every route the runtime needs", async () => {
    expect(ADMIN_TOKEN.length).toBeGreaterThan(10);
    for (const path of [
      "/projects",
      `/projects/${h.seed.project.id}/tasks`,
      `/inbox?humanId=${h.seed.ada.id}`,
      "/sessions",
      "/devices",
      "/reviews",
    ]) {
      expect((await h.admin.get(path)).status, path).toBe(200);
    }
  });
});

/**
 * w8j-chf-budgets, wave 8 (W8j-chf-project, W8j-chf-task; ADR 0008's amendment of 2026-12-03):
 * the phone reads a project's and a task's budget from the state service. A budget is the CHF the
 * person set; what it allows in USD follows the rate. Before, the views converted the stored USD
 * at the service's rate: a project budget set as CHF 40.00 at 0.80 read CHF 62.50 once the
 * ledger's rate was 1.25, and a task budget of CHF 2.00 read CHF 3.13.
 */
describe("w8j-chf-budgets, wave 8: the phone's budgets are the CHF set", () => {
  let h: Harness;
  let phone: DeviceClient;
  beforeEach(async () => {
    h = await harness();
    phone = await h.pairDevice(h.seed.ada.id);
  });
  afterEach(() => h.close());

  it("at a ledger rate of 1.25, GET /projects and GET /tasks/:id say the CHF set and the USD it allows", async () => {
    await h.store.project.patch(h.seed.project.id, {
      budget_chf_micro: 40_000_000,
      budget_usd_micro: 50_000_000,
    });
    const task = (await h.store.task.forProject(h.seed.project.id))[0];
    if (!task) throw new Error("the seed has a task");
    await h.store.task.patch(task.id, { budget_chf_micro: 2_000_000, budget_usd_micro: 2_500_000 });
    await h.store.costLedger.record({
      human_id: h.seed.ada.id,
      project_id: h.seed.project.id,
      kind: "api",
      usd_micro: 100_000,
      chf_micro: 125_000,
      rate_chf_per_usd: 1.25,
      model: "fake-haiku",
    });
    const card = (
      await json<{ projects: { budget: { usdMicro: number; chfMicro: number } }[] }>(
        await phone.get("/projects"),
      )
    ).projects[0];
    expect(card?.budget).toEqual({ usdMicro: 32_000_000, chfMicro: 40_000_000 });
    const view = await json<{
      budget: { usdMicro: number; chfMicro: number };
      cap: { usdMicro: number; chfMicro: number };
      capSource: string;
    }>(await phone.get(`/tasks/${task.id}`));
    expect(view.budget).toEqual({ usdMicro: 1_600_000, chfMicro: 2_000_000 });
    expect({ cap: view.cap, capSource: view.capSource }).toEqual({
      cap: { usdMicro: 1_600_000, chfMicro: 2_000_000 },
      capSource: "task_budget",
    });
  });
});

describe("w8j-start-truth, wave 8: the phone's session cap is the CHF set (W8j-rvchf-sessioncap)", () => {
  let h: Harness;
  let phone: DeviceClient;
  beforeEach(async () => {
    h = await harness();
    phone = await h.pairDevice(h.seed.ada.id);
  });
  afterEach(() => h.close());

  it("a session set to CHF 8.00 at 0.80, read at a ledger rate of 1.25: GET /sessions/:id says CHF 8.00 and USD 6.40", async () => {
    await h.store.session.patch(h.seed.session.id, {
      budget_cap_chf_micro: 8_000_000,
      budget_cap_usd_micro: 10_000_000,
    });
    await h.store.costLedger.record({
      human_id: h.seed.ada.id,
      project_id: h.seed.project.id,
      kind: "api",
      usd_micro: 100_000,
      chf_micro: 125_000,
      rate_chf_per_usd: 1.25,
      model: "fake-haiku",
    });
    const view = await json<{ budgetCap: { usdMicro: number; chfMicro: number } }>(
      await phone.get(`/sessions/${h.seed.session.id}`),
    );
    // Before: the stored USD 10.00 at 1.25, CHF 12.50.
    expect(view.budgetCap).toEqual({ usdMicro: 6_400_000, chfMicro: 8_000_000 });
  });
});

/**
 * w8j-plain-words, wave 8 (W8i-mb-phoneraw; design §5, no raw states): the phone's Inbox reads
 * its cards from the state service, and the service sent the raw row (the agent's `why`, its
 * steps, the risk and the kind) where the daemon sends the card's words (`requestWords`): the
 * phone showed "medium risk", "approval" and the steps where the desktop shows a title, a body
 * and buttons each with its line. The service's view now carries the daemon's words, read with
 * the daemon's own context (`requestContexts`, without what only the daemon knows: whether a
 * session runs now).
 */
describe("w8j-plain-words, wave 8: the state service's cards carry the desktop's words (W8i-mb-phoneraw)", () => {
  let h: Harness;
  let phone: DeviceClient;
  beforeEach(async () => {
    h = await harness();
    phone = await h.pairDevice(h.seed.ada.id);
  });
  afterEach(() => h.close());

  it("GET /inbox, /requests and /requests/:id: a sign-off card's title, body, buttons and details are the daemon's requestView words", async () => {
    const task = await h.store.task.insert({
      project_id: h.seed.project.id,
      title: "Pick the database",
      outcome: "chosen",
      status: "needs_human",
      reason: "seed",
    });
    await h.store.task.insert({
      project_id: h.seed.project.id,
      title: "Write the migrations",
      outcome: "written",
      status: "ready",
      reason: "seed",
      depends_on: [task.id],
    });
    const row = await h.store.humanRequest.insert({
      human_id: h.seed.ada.id,
      project_id: h.seed.project.id,
      task_id: task.id,
      kind: "approval",
      why: `Retry ladder exhausted for "Pick the database" after 4 failed attempt(s) (ceiling opus) on task ${task.id}`,
      steps: ["[high] No tests for errors", "[low] Typo in the readme"],
      options: ["Try again", "Mark done anyway", "Cancel task"],
      blocking: true,
      risk: "medium",
      change_card: {
        key: "critic:signoff",
        title: '"Pick the database" failed 4 times',
        said: "I could not complete this task. The work needs something I do not have here.",
        said_by: "designer",
        reason: "failed",
      },
    });
    const contexts = await requestContexts(h.store, [row]);
    const { projectName, taskTitle, ...rest } = contexts.get(row.id) ?? {
      projectName: null,
      taskTitle: null,
    };
    const desktop = requestView(row, projectName, taskTitle, rest);
    expect(desktop.title).toBeTruthy();
    const words = (v: Record<string, unknown>) => ({
      title: v.title,
      body: v.body,
      choices: v.choices,
      links: v.links,
      reply: v.reply,
      details: v.details,
      outcome: v.outcome,
    });
    const inbox = await json<{ requests: Record<string, unknown>[] }>(await phone.get("/inbox"));
    const fromInbox = inbox.requests.find((x) => x.id === row.id);
    expect(fromInbox && words(fromInbox)).toEqual(words(desktop as never));
    const list = await json<{ requests: Record<string, unknown>[] }>(await phone.get("/requests"));
    const fromList = list.requests.find((x) => x.id === row.id);
    expect(fromList && words(fromList)).toEqual(words(desktop as never));
    const one = await json<Record<string, unknown>>(await phone.get(`/requests/${row.id}`));
    expect(words(one)).toEqual(words(desktop as never));
    // No raw state in what the phone shows: the buttons are the daemon's labels, not "accept".
    const labels = (one.choices as { label: string }[]).map((c) => c.label);
    expect(labels).toEqual((desktop.choices ?? []).map((c) => c.label));
    expect(JSON.stringify(words(one))).not.toMatch(/\[high\]|\[low\]|\breq_|"medium"/);
  });

  /**
   * sk-carried-nc (W8j-fxpw-approvalsraw, W8j-fxfu-approvalscount): the approvals web page reads
   * the same `GET /inbox` with its own schema (`apps/approvals-web/src/api/types.ts`). Its cards
   * carry the words through that schema, and its count is the service's `needsYouCount`, every
   * open card. Before, the page's schema had no words (they were dropped on parse) and the page
   * counted the blocking cards alone.
   */
  it("the approvals web page's schema reads the service's cards with their words and the needs-you count", async () => {
    const signoff = await h.store.humanRequest.insert({
      human_id: h.seed.ada.id,
      project_id: h.seed.project.id,
      kind: "approval",
      why: 'Retry ladder exhausted for "Write the parser" after 4 failed attempt(s) (ceiling opus)',
      steps: ["[high] No tests for errors"],
      options: ["Try again", "Mark done anyway", "Cancel task"],
      blocking: true,
      risk: "medium",
      change_card: {
        key: "critic:signoff",
        title: '"Write the parser" failed 4 times',
        said: "I could not complete this task.",
        said_by: "designer",
        reason: "failed",
      },
    });
    const info = await h.store.humanRequest.insert({
      human_id: h.seed.ada.id,
      project_id: h.seed.project.id,
      kind: "info",
      why: "Release notes name the launch time zone.",
      steps: [],
      options: [],
      blocking: false,
      risk: "low",
    });
    const body = await json<unknown>(await phone.get("/inbox"));
    const page = ApprovalsInboxView.parse(body);
    const raw = body as { needsYouCount: number; requests: { id: string }[] };
    expect(approvalsNeedsYouOf(page)).toBe(raw.needsYouCount);
    expect(approvalsNeedsYouOf(page)).toBe(raw.requests.length);
    expect(page.blockingCount).toBeLessThan(approvalsNeedsYouOf(page));
    for (const row of [signoff, info]) {
      const contexts = await requestContexts(h.store, [row]);
      const { projectName, taskTitle, ...rest } = contexts.get(row.id) ?? {
        projectName: null,
        taskTitle: null,
      };
      const desktop = requestView(row, projectName, taskTitle, rest);
      const card = page.requests.find((r) => r.id === row.id);
      expect(card?.title).toBe(desktop.title);
      expect(card?.body).toBe(desktop.body);
      expect(card?.choices).toEqual(desktop.choices);
      expect(card?.reply).toBe(desktop.reply);
      expect(card?.details).toEqual(desktop.details);
    }
    const shown = page.requests.find((r) => r.id === signoff.id);
    expect(shown?.title).toBe('"Write the parser" failed 4 times');
    expect(JSON.stringify(shown?.details)).not.toMatch(/\[high\]/);
    expect(page.requests.find((r) => r.id === info.id)?.choices?.map((c) => c.label)).toEqual([
      "Got it",
    ]);
  });
});

/**
 * sk-carried-nc (W8j-fxpw-phoneinbox, never cut: a stale sentence on the phone). The phone's
 * Inbox read each Update's stored text from the state service, where the desktop's Inbox reads it
 * as it holds now (`resultAfterWait`) and offers Continue on the restart's Update about an
 * interrupted session (`crashContinueOf`). So after a wait resolved the phone still said "then
 * your session goes on" (or promised a pull request whose kept work was gone), and after a crash
 * it offered no way on. One case per rewrite, each reading the sentence the desktop's helper reads.
 */
describe("sk-carried-nc: the phone's Updates say what the desktop's say now (W8j-fxpw-phoneinbox)", () => {
  let h: Harness;
  let phone: DeviceClient;
  beforeEach(async () => {
    h = await harness();
    phone = await h.pairDevice(h.seed.ada.id);
  });
  afterEach(() => h.close());

  const update = async (body: string) => {
    // After the seed's session began: a later session would be one that went on.
    h.clock.advance(60_000);
    return h.store.message.send({
      from_agent_id: h.seed.alice.id,
      to_human_id: h.seed.ada.id,
      project_id: h.seed.project.id,
      type: "info",
      body,
      requires_ack: false,
      author_agent: h.seed.alice.id,
    } as never);
  };
  const phoneUpdate = async (id: string) =>
    (await json<{ messages: MessageView[] }>(await phone.get("/inbox"))).messages.find(
      (m) => m.id === id,
    );

  it("a wait that no longer holds: the phone reads 'then it runs at your next Start' and a gone pull request's own sentence, as the desktop does", async () => {
    const promise = "Waits until 15:40 (your subscription's limit); then your session goes on.";
    const waited = await update(promise);
    const desktop = await resultAfterWait(h.store, h.seed.project.id, waited.created_at, promise);
    expect(desktop).toBe(
      "Waits until 15:40 (your subscription's limit); then it runs at your next Start.",
    );
    expect((await phoneUpdate(waited.id))?.body).toBe(desktop);

    // The pull request kept for GitHub whose kept work is gone from the computer.
    await h.store.task.patch(h.seed.task2.id, { status: "done", reason: PR_KEPT_GONE_REASON });
    const kept = `Did 1 task: "Write the docs". ${prWaitsNext("Write the docs")}`;
    const prUpdate = await update(kept);
    const desktopPr = await resultAfterWait(h.store, h.seed.project.id, prUpdate.created_at, kept);
    expect(desktopPr).not.toBe(kept);
    expect(desktopPr).not.toContain("once GitHub answers");
    expect((await phoneUpdate(prUpdate.id))?.body).toBe(desktopPr);
    // GET /messages/:id is the stored row (its receipts), unchanged.
  });

  it("the restart's Update about an interrupted session offers Continue with what is left of its budget, as the desktop's; gone once a session of the project works", async () => {
    await h.store.costLedger.record({
      human_id: h.seed.ada.id,
      project_id: h.seed.project.id,
      session_id: h.seed.session.id,
      kind: "api",
      usd_micro: 1_000_000,
      chf_micro: 800_000,
      rate_chf_per_usd: 0.8,
      model: "fake-haiku",
    } as never);
    await h.store.session.patch(h.seed.session.id, {
      status: "stopped",
      ended_at: h.clock.nowIso(),
      budget_cap_usd_micro: 5_000_000,
      spent_usd_micro: 1_000_000,
      handoff: { stop_reason: INTERRUPTED_STOP_REASON, released: [h.seed.task1.id] },
    } as never);
    const crash = await update(`${INTERRUPTED_UPDATE_LEAD} "Write the parser" is ready again.`);
    const desktop = await crashContinueOf(h.store, crash, {
      chfPerUsd: 0.8,
      projectWorks: async () => false,
    });
    expect(desktop).toMatchObject({ kind: "continue", label: "Continue" });
    const onPhone = await phoneUpdate(crash.id);
    expect(onPhone?.body).toBe(crash.body);
    expect(onPhone?.action).toEqual({ ...desktop, explain: PHONE_CONTINUE_LINE });
    expect(onPhone?.action?.budgetLeft.chfMicro).toBeGreaterThan(0);
    // Design §5: one sentence, no raw ids or states.
    expect(PHONE_CONTINUE_LINE).toMatch(/^[A-Z][^.]*\.$/);

    // A session of the project works now (the Continue's own, or a Start): nothing to continue.
    await h.store.session.insert({
      agent_id: h.seed.alice.id,
      project_id: h.seed.project.id,
      trigger: "manual",
      status: "running",
      started_at: h.clock.nowIso(),
    });
    expect((await phoneUpdate(crash.id))?.action).toBeUndefined();
  });
});

/**
 * A01 (W8j-mgsk-leftcent, never cut: money; ADR 0008's amendment of 2026-12-09). After a crash
 * with 4,986,712 micro-CHF left, the desktop's Update said "the CHF 4.99 left" (half-up) while the
 * phone's card said CHF 4.98 (floored on the phone): one figure is built by the daemon's
 * `leftMoney`, cut to whole centimes, and the phone's Continue carries it as it is.
 */
describe("A01: the phone's Continue carries the CHF left cut to whole centimes (W8j-mgsk-leftcent)", () => {
  for (const rate of [0.7, 0.8, 1.25]) {
    it(`at ${rate}: 4,986,712 micro-CHF left after a long history booked at 0.80 is 4,980,000 on the phone and the desktop`, async () => {
      const h = await harness({ chfPerUsd: rate });
      try {
        const phone = await h.pairDevice(h.seed.ada.id);
        // 40 calls at real prices booked at 0.80 (a half-centime every third), CHF 5.013288 in all.
        let booked = 0;
        let spentUsd = 0;
        for (let i = 0; i < 40; i++) {
          const usd = i < 39 ? 100_000 + i * 2_011 + (i % 3 === 0 ? 6_250 : 0) : 0;
          const chf = i < 39 ? Math.round(usd * 0.8) : 5_013_288 - booked;
          const usdOf = i < 39 ? usd : Math.round(chf / 0.8);
          booked += chf;
          spentUsd += usdOf;
          await h.store.costLedger.record({
            human_id: h.seed.ada.id,
            project_id: h.seed.project.id,
            session_id: h.seed.session.id,
            kind: "api",
            usd_micro: usdOf,
            chf_micro: chf,
            rate_chf_per_usd: 0.8,
            model: "fake-haiku",
          } as never);
        }
        expect(booked).toBe(5_013_288);
        // Today's call, elsewhere, booked at the day's rate: the service reads its rate from it.
        h.clock.advance(60_000);
        await h.store.costLedger.record({
          human_id: h.seed.ada.id,
          kind: "api",
          usd_micro: 10_000,
          chf_micro: Math.round(10_000 * rate),
          rate_chf_per_usd: rate,
          model: "fake-haiku",
        } as never);
        await h.store.session.patch(h.seed.session.id, {
          status: "stopped",
          ended_at: h.clock.nowIso(),
          budget_cap_usd_micro: 12_500_000,
          budget_cap_chf_micro: 10_000_000,
          spent_usd_micro: spentUsd,
          handoff: { stop_reason: INTERRUPTED_STOP_REASON, released: [h.seed.task1.id] },
        } as never);
        h.clock.advance(60_000);
        const crash = await h.store.message.send({
          from_agent_id: h.seed.alice.id,
          to_human_id: h.seed.ada.id,
          project_id: h.seed.project.id,
          type: "info",
          body: `${INTERRUPTED_UPDATE_LEAD} "Write the parser" is ready again.`,
          requires_ack: false,
          author_agent: h.seed.alice.id,
        } as never);
        const desktop = await crashContinueOf(h.store, crash, {
          chfPerUsd: rate,
          projectWorks: async () => false,
        });
        expect(desktop?.explain).toBe(
          "Opens Start with the rest of your last session and the CHF 4.98 left of its budget.",
        );
        const onPhone = (
          await json<{ messages: MessageView[] }>(await phone.get("/inbox"))
        ).messages.find((m) => m.id === crash.id);
        expect(onPhone?.action?.budgetLeft).toEqual({
          chfMicro: 4_980_000,
          usdMicro: Math.round(4_980_000 / rate),
        });
        expect(onPhone?.action?.budgetLeft).toEqual(desktop?.budgetLeft);
      } finally {
        await h.close();
      }
    });
  }
});

/**
 * A01 (SK-hv-17, never cut: money): what a task and a session spent, on the phone, is the CHF the
 * ledger booked for it at each entry's own rate, as the desktop says it (`bookedMoney`). Before,
 * the service priced the task's USD and the session's counter at its own rate (the latest entry's),
 * so after a long history booked at 0.80 the phone said another CHF once the rate moved, and the
 * session page's log shares, which read at the session's spend, moved with it.
 */
describe("A01: the phone's spent figures are the CHF the ledger booked (SK-hv-17)", () => {
  for (const rate of [0.7, 1.25]) {
    it(`at ${rate}: 40 calls booked at 0.80 read their booked CHF on the task and the session`, async () => {
      const h = await harness({ chfPerUsd: rate });
      try {
        const phone = await h.pairDevice(h.seed.ada.id);
        let bookedChf = 0;
        let bookedUsd = 0;
        for (let i = 0; i < 40; i++) {
          // Real prices: a Sonnet call of 20k in and 1.2k out is USD 0.078; every third a
          // half-centime more.
          const usd = 78_000 + i * 1_013 + (i % 3 === 0 ? 6_250 : 0);
          const chf = Math.round(usd * 0.8);
          bookedChf += chf;
          bookedUsd += usd;
          await h.store.costLedger.record({
            human_id: h.seed.ada.id,
            project_id: h.seed.project.id,
            session_id: h.seed.session.id,
            task_id: h.seed.task1.id,
            kind: "api",
            usd_micro: usd,
            chf_micro: chf,
            rate_chf_per_usd: 0.8,
            model: "fake-sonnet",
          } as never);
        }
        await h.store.task.patch(h.seed.task1.id, { actual_cost_usd_micro: bookedUsd } as never);
        await h.store.session.patch(h.seed.session.id, { spent_usd_micro: bookedUsd } as never);
        // Today's call, elsewhere, at the day's rate: the service reads its rate from it.
        h.clock.advance(60_000);
        await h.store.costLedger.record({
          human_id: h.seed.ada.id,
          kind: "api",
          usd_micro: 10_000,
          chf_micro: Math.round(10_000 * rate),
          rate_chf_per_usd: rate,
          model: "fake-haiku",
        } as never);
        const want = { usdMicro: bookedUsd, chfMicro: bookedChf };
        const tasks = await json<{ tasks: { id: string; spent?: unknown }[] }>(
          await phone.get(`/projects/${h.seed.project.id}/tasks`),
        );
        expect(tasks.tasks.find((t) => t.id === h.seed.task1.id)?.spent).toEqual(want);
        const one = await json<{ spent?: unknown }>(await phone.get(`/tasks/${h.seed.task1.id}`));
        expect(one.spent).toEqual(want);
        const session = await json<{ spent: unknown }>(
          await phone.get(`/sessions/${h.seed.session.id}`),
        );
        expect(session.spent).toEqual(want);
        // Never the USD at the service's rate (the figure before).
        expect(bookedChf).not.toBe(Math.round(bookedUsd * rate));
      } finally {
        await h.close();
      }
    });

    // A01 part (b): the phone's session log read each line's USD at the service's rate while the
    // desktop's reads it at the rate its session booked at (ADR 0008's amendment of 2026-12-04,
    // point 2), so a review's cost said another CHF on the phone than beside the meter.
    it(`at ${rate}: a session's log lines read at the rate it booked at, 0.80, as the desktop's do`, async () => {
      const h = await harness({ chfPerUsd: rate });
      try {
        const phone = await h.pairDevice(h.seed.ada.id);
        let bookedUsd = 0;
        let bookedChf = 0;
        for (let i = 0; i < 40; i++) {
          const usd = 78_000 + i * 1_013 + (i % 3 === 0 ? 6_250 : 0);
          bookedUsd += usd;
          bookedChf += Math.round(usd * 0.8);
          await h.store.costLedger.record({
            human_id: h.seed.ada.id,
            project_id: h.seed.project.id,
            session_id: h.seed.session.id,
            task_id: h.seed.task1.id,
            kind: "api",
            usd_micro: usd,
            chf_micro: Math.round(usd * 0.8),
            rate_chf_per_usd: 0.8,
            model: "fake-sonnet",
          } as never);
        }
        // A review of USD 0.066 (Sonnet at USD 2 in and 10 out per million: 18k in, 3k out):
        // CHF 0.05 at 0.80, CHF 0.04 at 0.70, CHF 0.08 at 1.25.
        const reviewUsd = 66_000;
        await h.store.event.append(
          h.seed.session.id,
          "critic.verdict",
          { text: "Critic review of the work" },
          reviewUsd,
        );
        h.clock.advance(60_000);
        await h.store.costLedger.record({
          human_id: h.seed.ada.id,
          kind: "api",
          usd_micro: 10_000,
          chf_micro: Math.round(10_000 * rate),
          rate_chf_per_usd: rate,
          model: "fake-haiku",
        } as never);
        const booked = bookedChf / bookedUsd;
        const events = await json<{ events: { type: string; cost: { chfMicro: number } }[] }>(
          await phone.get(`/sessions/${h.seed.session.id}/events`),
        );
        const review = events.events.find((e) => e.type === "critic.verdict");
        expect(review?.cost.chfMicro).toBe(Math.round(reviewUsd * booked));
        // The centime the phone shows differs from the one at the service's rate (the figure before).
        const centimes = (micro: number) => Math.floor(micro / 10_000);
        expect(centimes(Math.round(reviewUsd * booked))).toBe(5);
        expect(centimes(Math.round(reviewUsd * rate))).not.toBe(5);
      } finally {
        await h.close();
      }
    });
  }
});

/**
 * sk-carried-nc (W8j-pm5-phoneplan, never cut): the phone's plan card showed a count of tasks and
 * the button, with no task, no figure and no decision, because the service's view of a plan card
 * had empty details and no `planTasks` (the desktop draws the plan from the change card, with the
 * daemon's `planTasks`). The view now carries each task with the figure the daemon priced the card
 * at when it filed it (`change_card.plan_figures`), in CHF at the service's rate; never the plan's
 * own bounded guess (BA-6).
 */
describe("sk-carried-nc: the state service's plan card carries each task's figure (W8j-pm5-phoneplan)", () => {
  let h: Harness;
  let phone: DeviceClient;
  beforeEach(async () => {
    h = await harness();
    phone = await h.pairDevice(h.seed.ada.id);
  });
  afterEach(() => h.close());

  const planCard = (figures: Record<string, number> | null) => ({
    key: `intake:${h.seed.project.id}`,
    project_id: h.seed.project.id,
    docs_target: "workspace",
    applied_at: null,
    ...(figures ? { plan_figures: figures } : {}),
    proposal: {
      plan: {
        reason: "planned from the brief",
        milestones: [],
        tasks: [
          { key: "check", title: "Check the page loads", specialist: "tester", dependsOn: [] },
          { key: "readme", title: "Write the README", specialist: "writer", dependsOn: [] },
          { key: "ask", title: "Answer the questions", specialist: "person", dependsOn: [] },
        ],
      },
      docs: { "docs/decisions/0001-phone-check.md": "Decision: Keep it plain HTML.\n" },
      firstSession: {
        summary: "Check first.",
        items: [
          { key: "check", estimateUsdMicro: 400_000 },
          { key: "readme", estimateUsdMicro: 300_000 },
        ],
      },
    },
  });

  it("GET /requests/:id and GET /inbox at a ledger rate of 1.25: each task's title and its figure in CHF at the rate; the person's costs nothing", async () => {
    await h.store.costLedger.record({
      human_id: h.seed.ada.id,
      project_id: h.seed.project.id,
      kind: "api",
      usd_micro: 100_000,
      chf_micro: 125_000,
      rate_chf_per_usd: 1.25,
      model: "fake-haiku",
    });
    const row = await h.store.humanRequest.insert({
      human_id: h.seed.ada.id,
      project_id: h.seed.project.id,
      kind: "approval",
      why: 'Intake for "Phone check": 0 milestones, 3 tasks, 1 doc and a first-session plan of 2 tasks.',
      steps: [],
      options: ["Approve and start", "Change the plan", "Reject"],
      blocking: true,
      risk: "medium",
      change_card: planCard({ check: 137_500, readme: 150_000 }) as never,
    });
    const expected = [
      ["Check the page loads", { usdMicro: 137_500, chfMicro: 171_875 }],
      ["Write the README", { usdMicro: 150_000, chfMicro: 187_500 }],
      ["Answer the questions", { usdMicro: 0, chfMicro: 0 }],
    ];
    const one = await json<{ planTasks?: { title: string; estimate: unknown }[] }>(
      await phone.get(`/requests/${row.id}`),
    );
    expect(one.planTasks?.map((t) => [t.title, t.estimate])).toEqual(expected);
    const inbox = await json<{
      requests: { id: string; planTasks?: { title: string; estimate: unknown }[] }[];
    }>(await phone.get("/inbox"));
    const fromInbox = inbox.requests.find((r) => r.id === row.id);
    expect(fromInbox?.planTasks?.map((t) => [t.title, t.estimate])).toEqual(expected);
  });

  it("a plan card filed with no figures (before they were kept) carries no planTasks", async () => {
    const old = await h.store.humanRequest.insert({
      human_id: h.seed.ada.id,
      project_id: h.seed.project.id,
      kind: "approval",
      why: "Intake",
      steps: [],
      options: ["Approve and start", "Change the plan", "Reject"],
      blocking: true,
      risk: "medium",
      change_card: planCard(null) as never,
    });
    const one = await json<{ planTasks?: unknown }>(await phone.get(`/requests/${old.id}`));
    expect(one.planTasks).toBeUndefined();
  });
});
