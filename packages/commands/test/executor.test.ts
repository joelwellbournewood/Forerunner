import { isForerunnerError } from "@forerunner/platform";
import { describe, expect, it } from "vitest";
import {
  ACTIVE_PROJECT_KEY,
  CommandExecutor,
  type ExecuteResult,
  renderChangeCard,
  SESSION_OVERRIDE_KEY,
} from "../src/index.ts";
import { settle, TOMORROW_0600, world } from "./helpers.ts";

function done(r: ExecuteResult): Extract<ExecuteResult, { status: "done" }> {
  if (r.status !== "done") throw new Error(`expected done, got ${r.status}: ${JSON.stringify(r)}`);
  return r;
}
function pending(r: ExecuteResult): Extract<ExecuteResult, { status: "pending" }> {
  if (r.status !== "pending")
    throw new Error(`expected pending, got ${r.status}: ${JSON.stringify(r)}`);
  return r;
}
function refused(r: ExecuteResult): Extract<ExecuteResult, { status: "refused" }> {
  if (r.status !== "refused") throw new Error(`expected refused, got ${r.status}`);
  return r;
}

describe("CommandExecutor", () => {
  it("low risk acts at once, writes the change log and posts the sentence to the activity log and the chat, never as an Inbox echo of the person's own words (design §5.11)", async () => {
    const w = await world();
    const r = done(
      await w.executor.execute({
        name: "project.switch",
        params: { project: "supplement site" },
        ctx: w.ctx({ wordsUsed: "switch to the supplement site", source: "voice" }),
      }),
    );
    expect(r.sentence).toBe("Switched the active project to Supplement Site. Undo.");
    expect(r.undoToken).toBe(r.changeLogId);
    const row = await w.store.changeLog.mustGet(r.changeLogId);
    expect(row).toMatchObject({
      human_id: w.human.id,
      agent_id: w.agent.id,
      words_used: "switch to the supplement site",
      commands: [{ name: "project.switch", params: { project: "supplement site" } }],
      before: { active_project: w.pharma.id },
      after: { active_project: w.supplement.id },
      scope: "global",
      undo_state: "undoable",
      source: "voice",
      sentence: r.sentence,
      author_human: w.human.id,
    });
    const human = await w.store.human.mustGet(w.human.id);
    expect(human.notify_prefs[ACTIVE_PROJECT_KEY]).toBe(w.supplement.id);
    const events = await w.store.event.list(w.conversation.id);
    expect(events.map((e) => e.type)).toEqual(["change"]);
    expect(events[0]?.payload).toMatchObject({ sentence: r.sentence, changeLogId: r.changeLogId });
    // The person's own command (a project switch they said) is in Changes and the chat, not
    // echoed to their Inbox (design §3.8 Updates, §5.11).
    const inbox = await w.store.message.inbox({ humanId: w.human.id });
    expect(inbox).toEqual([]);
    // A change the agent makes by itself is news: it goes to the person's Inbox.
    const byAgent = done(
      await w.executor.execute({
        name: "project.switch",
        params: { project: "pharma" },
        ctx: {
          ...w.ctx({ wordsUsed: "switch back", source: "voice" }),
          actor: { kind: "agent", id: w.agent.id },
        },
      }),
    );
    const after = await w.store.message.inbox({ humanId: w.human.id });
    expect(after.map((m) => m.body)).toEqual([byAgent.sentence]);
    expect(after[0]?.from_agent_id).toBe(w.agent.id);
    await w.store.close();
  });

  it("a command without a named project applies to the active one and the card says so", async () => {
    const w = await world();
    const card = await w.executor.plan(
      { name: "note.add", params: { text: "check the dosage table" } },
      w.ctx(),
    );
    expect(card.usesActiveProject).toBe(true);
    expect(card.projectName).toBe("PharmaWatch");
    expect(renderChangeCard(card)).toContain("(PharmaWatch, the active project)");
    await w.store.close();
  });

  it("medium risk shows the card, opens a request, and a typed yes runs it", async () => {
    const w = await world();
    const p = pending(
      await w.executor.execute({
        name: "budget.set",
        params: { scope: "session", amountChf: 20 },
        ctx: w.ctx({ wordsUsed: "give it 20 francs" }),
      }),
    );
    expect(p.decision).toBe("needs_yes");
    // One question (design §3.9, §5), not the rendered card with "Risk:" and "Say yes".
    expect(p.readback).toBe("Raise the session budget for PharmaWatch to CHF 20.00?");
    expect(p.emailToken).toMatch(/^FR-/);
    const req = await w.store.humanRequest.mustGet(p.pendingId);
    expect(req).toMatchObject({
      kind: "approval",
      risk: "medium",
      status: "open",
      human_id: w.human.id,
    });
    expect(req.change_card).toMatchObject({
      command: "budget.set",
      newValue: "CHF 20.00",
      email_token: p.emailToken,
    });
    expect(w.executor.pending(w.human.id).map((x) => x.id)).toEqual([p.pendingId]);
    expect((await w.store.changeLog.list()).length).toBe(0);

    const r = done(
      await w.executor.confirmByText(p.pendingId, "yes", { kind: "human", id: w.human.id }),
    );
    expect(r.sentence).toBe(
      "Raised the session budget for PharmaWatch from CHF 5.00 to CHF 20.00. Undo.",
    );
    expect((await w.store.humanRequest.mustGet(p.pendingId)).status).toBe("answered");
    expect(w.executor.pending(w.human.id)).toEqual([]);
    const project = await w.store.project.mustGet(w.pharma.id);
    expect(project.settings.session_cap_usd_micro).toBe(25_000_000);
    expect(project.settings.session_cap_chf_micro).toBe(20_000_000);
    await w.store.close();
  });

  it("a no cancels and nothing changes; a reply that is neither is reported", async () => {
    const w = await world();
    const p = pending(
      await w.executor.execute({
        name: "budget.set",
        params: { scope: "session", amountChf: 20 },
        ctx: w.ctx(),
      }),
    );
    const neither = refused(
      await w.executor.confirmByText(p.pendingId, "maybe later", { kind: "human", id: w.human.id }),
    );
    expect(neither.reason).toMatch(/not a yes or a no/);
    const r = await w.executor.confirmByText(p.pendingId, "nein", {
      kind: "human",
      id: w.human.id,
    });
    expect(r.status).toBe("cancelled");
    expect((await w.store.humanRequest.mustGet(p.pendingId)).status).toBe("answered");
    expect(
      (await w.store.project.mustGet(w.pharma.id)).settings.session_cap_usd_micro,
    ).toBeUndefined();
    expect((await w.store.changeLog.list()).length).toBe(0);
    await w.store.close();
  });

  it("a pending confirmation from the settings screen expires after ten minutes (a chat read-back waits until answered: l4-selftasks-chat)", async () => {
    const w = await world();
    const p = pending(
      await w.executor.execute({
        name: "budget.set",
        params: { scope: "session", amountChf: 20 },
        ctx: w.ctx({ source: "ui" }),
      }),
    );
    await w.clock.advance(10 * 60 * 1000 + 1);
    await settle();
    expect((await w.store.humanRequest.mustGet(p.pendingId)).status).toBe("expired");
    const r = refused(
      await w.executor.confirm(p.pendingId, { kind: "yes", by: { kind: "human", id: w.human.id } }),
    );
    expect(r.code).toBe("not_found");
    await w.store.close();
  });

  it("an email reply with the token confirms a medium change", async () => {
    const w = await world();
    const p = pending(
      await w.executor.execute({
        name: "budget.set",
        params: { scope: "session", amountChf: 20 },
        ctx: w.ctx(),
      }),
    );
    expect(
      refused(await w.executor.confirmByToken("FR-nope", { kind: "human", id: w.human.id })).code,
    ).toBe("not_found");
    done(await w.executor.confirmByToken(p.emailToken, { kind: "human", id: w.human.id }));
    await w.store.close();
  });

  it("high risk needs a paired device: chat yes, email reply and a phone without biometric are refused", async () => {
    const w = await world();
    const p = pending(
      await w.executor.execute({
        name: "capability.grant",
        params: { extension: "browser", permissions: ["read_pages"] },
        ctx: w.ctx(),
      }),
    );
    expect(p.decision).toBe("needs_device");
    expect(p.readback).toContain("paired device");
    const human = { kind: "human", id: w.human.id } as const;
    const yes = refused(await w.executor.confirmByText(p.pendingId, "yes", human));
    expect(yes.reason).toMatch(/A chat or email yes alone is not enough/i);
    expect(yes.pendingId).toBe(p.pendingId);
    expect(refused(await w.executor.confirmByToken(p.emailToken, human)).reason).toMatch(
      /paired device/,
    );
    expect(
      refused(
        await w.executor.confirmFromDevice(p.pendingId, { deviceId: w.phone.id, biometric: false }),
      ).reason,
    ).toMatch(/biometric/);
    expect(await w.store.extension.byName("capability", "browser")).toBeUndefined();
    expect(w.executor.getPending(p.pendingId)).toBeDefined();

    const r = done(
      await w.executor.confirmFromDevice(p.pendingId, { deviceId: w.phone.id, biometric: true }),
    );
    expect(r.sentence).toBe("Granted browser the permission read_pages. Undo.");
    const ext = await w.store.extension.byName("capability", "browser");
    expect(ext?.permissions).toEqual(["read_pages"]);
    expect(ext?.enabled).toBe(true);
    const req = await w.store.humanRequest.mustGet(p.pendingId);
    expect(req.answer).toMatchObject({
      verdict: "confirmed",
      kind: "device",
      device_id: w.phone.id,
      biometric: true,
    });
    await w.store.close();
  });

  it("a paired desktop confirms high risk without biometric; a revoked device does not", async () => {
    const w = await world();
    const p = pending(
      await w.executor.execute({
        name: "email.mode.set",
        params: { mode: "allowlist" },
        ctx: w.ctx(),
      }),
    );
    await w.store.device.revoke(w.phone.id, w.phone.version);
    expect(
      refused(
        await w.executor.confirmFromDevice(p.pendingId, { deviceId: w.phone.id, biometric: true }),
      ).reason,
    ).toMatch(/revoked/);
    done(
      await w.executor.confirmFromDevice(p.pendingId, { deviceId: w.desktop.id, biometric: false }),
    );
    await w.store.close();
  });

  it("an agent changing its own limits needs a human yes even at low risk, and its own yes is refused", async () => {
    const w = await world();
    const agentCtx = w.ctx({ actor: { kind: "agent", id: w.agent.id }, source: "api" });
    const p = pending(
      await w.executor.execute({ name: "autonomy.set", params: { level: 2 }, ctx: agentCtx }),
    );
    expect(p.decision).toBe("needs_yes");
    expect(p.card.impact.risk).toBe("low");
    expect(
      refused(
        await w.executor.confirm(p.pendingId, {
          kind: "yes",
          by: { kind: "agent", id: w.agent.id },
        }),
      ).reason,
    ).toMatch(/only a human/);
    const r = done(
      await w.executor.confirm(p.pendingId, { kind: "tap", by: { kind: "human", id: w.human.id } }),
    );
    const row = await w.store.changeLog.mustGet(r.changeLogId);
    expect(row.agent_id).toBe(w.agent.id);
    expect(row.author_agent).toBe(w.agent.id);
    await w.store.close();
  });

  it("one-click undo restores the state, logs the undo and cannot run twice", async () => {
    const w = await world();
    const r = done(
      await w.executor.execute({
        name: "project.switch",
        params: { project: w.supplement.id },
        ctx: w.ctx(),
      }),
    );
    const u = done(await w.executor.undo(r.changeLogId, w.ctx({ wordsUsed: "undo" })));
    expect(u.sentence).toBe("Undone: the active project is back to PharmaWatch.");
    expect((await w.store.human.mustGet(w.human.id)).notify_prefs[ACTIVE_PROJECT_KEY]).toBe(
      w.pharma.id,
    );
    const original = await w.store.changeLog.mustGet(r.changeLogId);
    expect(original.undo_state).toBe("undone");
    expect(original.undone_at).toBe(w.clock.nowIso());
    const undoRow = await w.store.changeLog.mustGet(u.changeLogId);
    expect(undoRow.commands).toEqual([{ name: "undo", params: { change_log_id: r.changeLogId } }]);
    expect(undoRow.undo_state).toBe("irreversible");
    expect(refused(await w.executor.undo(r.changeLogId, w.ctx())).reason).toMatch(
      /no longer be undone/,
    );
    expect(
      refused(
        await w.executor.undo(r.changeLogId, w.ctx({ actor: { kind: "agent", id: w.agent.id } })),
      ).reason,
    ).toMatch(/only a human/);
    await w.store.close();
  });

  it("undo works from the change log alone after a restart", async () => {
    const w = await world();
    const r = done(
      await w.executor.execute({
        name: "project.switch",
        params: { project: w.game.id },
        ctx: w.ctx(),
      }),
    );
    const fresh = new CommandExecutor({ registry: w.registry, store: w.store, clock: w.clock });
    done(await fresh.undo(r.changeLogId, w.ctx()));
    expect((await w.store.human.mustGet(w.human.id)).notify_prefs[ACTIVE_PROJECT_KEY]).toBe(
      w.pharma.id,
    );
    await w.store.close();
  });

  it("a temporary budget reverts at 06:00 on the clock and the revert is logged and posted", async () => {
    const w = await world();
    const p = pending(
      await w.executor.execute({
        name: "budget.set",
        params: { scope: "session", amountChf: 20, until: TOMORROW_0600 },
        ctx: w.ctx({ wordsUsed: "give it 20 francs tonight" }),
      }),
    );
    const r = done(
      await w.executor.confirmByText(p.pendingId, "ja", { kind: "human", id: w.human.id }),
    );
    expect(r.sentence).toBe(
      "Raised tonight's session budget for PharmaWatch from CHF 5.00 to CHF 20.00, until 06:00. Undo.",
    );
    const row = await w.store.changeLog.mustGet(r.changeLogId);
    expect(row.expires_at).toBe(TOMORROW_0600);
    expect(
      (await w.store.project.mustGet(w.pharma.id)).settings[SESSION_OVERRIDE_KEY],
    ).toMatchObject({
      cap_usd_micro: 25_000_000,
      cap_chf_micro: 20_000_000,
      expires_at: TOMORROW_0600,
    });
    expect((await w.executor.undoable(w.human.id)).map((x) => x.id)).toEqual([r.changeLogId]);

    await w.clock.advance(9 * 60 * 60 * 1000);
    await settle();
    expect(
      (await w.store.project.mustGet(w.pharma.id)).settings[SESSION_OVERRIDE_KEY],
    ).toMatchObject({ cap_usd_micro: 25_000_000 });

    await w.clock.advance(60 * 60 * 1000);
    await settle();
    expect(
      (await w.store.project.mustGet(w.pharma.id)).settings[SESSION_OVERRIDE_KEY],
    ).toBeUndefined();
    expect((await w.store.changeLog.mustGet(r.changeLogId)).undo_state).toBe("expired");
    const rows = await w.store.changeLog.list();
    const revert = rows.find((x) => x.id !== r.changeLogId);
    expect(revert?.sentence).toBe(
      "Reverted tonight's session budget for PharmaWatch to CHF 5.00; the window until 06:00 ended.",
    );
    expect(revert?.undo_state).toBe("irreversible");
    expect(revert?.commands).toEqual([
      {
        name: "budget.set",
        params: { scope: "session", amountChf: 20, until: TOMORROW_0600 },
        revert_of: r.changeLogId,
      },
    ]);
    const inbox = await w.store.message.inbox({ humanId: w.human.id });
    expect(inbox.map((m) => m.body)).toContain(revert?.sentence);
    expect(await w.executor.undoable(w.human.id)).toEqual([]);
    await w.store.close();
  });

  it("undoing a temporary change before its window closes cancels the scheduled revert", async () => {
    const w = await world();
    const p = pending(
      await w.executor.execute({
        name: "budget.set",
        params: { scope: "session", amountChf: 20, until: TOMORROW_0600 },
        ctx: w.ctx(),
      }),
    );
    const r = done(
      await w.executor.confirmByText(p.pendingId, "yes", { kind: "human", id: w.human.id }),
    );
    done(await w.executor.undo(r.changeLogId, w.ctx()));
    await w.clock.advance(12 * 60 * 60 * 1000);
    await settle();
    const rows = await w.store.changeLog.list();
    expect(rows.map((x) => x.undo_state).sort()).toEqual(["irreversible", "undone"]);
    expect(rows.some((x) => x.sentence.startsWith("Reverted"))).toBe(false);
    await w.store.close();
  });

  it("after a restart, due windows are reverted and open ones re-armed from the change log", async () => {
    const w = await world();
    const p = pending(
      await w.executor.execute({
        name: "budget.set",
        params: { scope: "session", amountChf: 20, until: TOMORROW_0600 },
        ctx: w.ctx(),
      }),
    );
    const r = done(
      await w.executor.confirmByText(p.pendingId, "yes", { kind: "human", id: w.human.id }),
    );
    w.executor.stop();
    await w.clock.advance(11 * 60 * 60 * 1000);
    await settle();
    expect((await w.store.changeLog.mustGet(r.changeLogId)).undo_state).toBe("undoable");
    const fresh = new CommandExecutor({ registry: w.registry, store: w.store, clock: w.clock });
    const out = await fresh.resumeScheduled(() => w.ctx());
    expect(out).toEqual({ reverted: 1, scheduled: 0 });
    expect((await w.store.changeLog.mustGet(r.changeLogId)).undo_state).toBe("expired");
    expect(
      (await w.store.project.mustGet(w.pharma.id)).settings[SESSION_OVERRIDE_KEY],
    ).toBeUndefined();
    const revert = (await w.store.changeLog.list()).find((x) => x.id !== r.changeLogId);
    expect(revert?.sentence).toMatch(/^Reverted: Raised tonight's session budget/);
    await w.store.close();
  });

  it("compose runs several commands as one card, one confirmation and one change log entry", async () => {
    const w = await world();
    const p = pending(
      await w.executor.compose(
        [
          { name: "project.switch", params: { project: "supplement site" } },
          { name: "budget.set", params: { scope: "session", amountChf: 20, until: TOMORROW_0600 } },
        ],
        w.ctx({ wordsUsed: "Work on the supplement site now and give it 20 francs tonight" }),
      ),
    );
    expect(p.card.command).toBe("compose");
    expect(p.card.parts?.map((c) => c.command)).toEqual(["project.switch", "budget.set"]);
    expect(p.card.parts?.[1]?.projectName).toBe("Supplement Site");
    expect(p.card.impact.risk).toBe("medium");
    const r = done(
      await w.executor.confirmByText(p.pendingId, "yes", { kind: "human", id: w.human.id }),
    );
    expect(r.sentence).toBe(
      "Switched the active project to Supplement Site. Undo. Raised tonight's session budget for Supplement Site from CHF 5.00 to CHF 20.00, until 06:00. Undo.",
    );
    const rows = await w.store.changeLog.list();
    expect(rows.length).toBe(1);
    expect(rows[0]?.commands.map((c) => (c as { name: string }).name)).toEqual([
      "project.switch",
      "budget.set",
    ]);
    expect(Array.isArray(rows[0]?.before)).toBe(true);
    expect(rows[0]?.expires_at).toBe(TOMORROW_0600);
    expect(
      (await w.store.project.mustGet(w.supplement.id)).settings[SESSION_OVERRIDE_KEY],
    ).toMatchObject({ cap_chf_micro: 20_000_000 });
    expect(
      (await w.store.project.mustGet(w.pharma.id)).settings[SESSION_OVERRIDE_KEY],
    ).toBeUndefined();

    done(await w.executor.undo(r.changeLogId, w.ctx()));
    expect(
      (await w.store.project.mustGet(w.supplement.id)).settings[SESSION_OVERRIDE_KEY],
    ).toBeUndefined();
    expect((await w.store.human.mustGet(w.human.id)).notify_prefs[ACTIVE_PROJECT_KEY]).toBe(
      w.pharma.id,
    );
    await w.store.close();
  });

  it("compose rolls back the earlier steps when a later one fails", async () => {
    const w = await world();
    w.ports.failStart = new Error("scheduler down");
    const r = await w.executor.compose(
      [
        { name: "project.switch", params: { project: w.game.id } },
        { name: "session.start", params: { budgetChf: 1 } },
      ],
      // The palette's two commands (a press): a start said in chat is read back first (S-11).
      w.ctx({ source: "ui" }),
    );
    expect(r.status).toBe("refused");
    expect((r as { reason: string }).reason).toMatch(/scheduler down/);
    expect((await w.store.human.mustGet(w.human.id)).notify_prefs[ACTIVE_PROJECT_KEY]).toBe(
      w.pharma.id,
    );
    expect((await w.store.changeLog.list()).length).toBe(0);
    await w.store.close();
  });

  it("changes on a shared project are posted to the other human", async () => {
    const w = await world();
    const r = done(
      await w.executor.execute({
        name: "note.add",
        params: { text: "ship the level editor", project: "game" },
        ctx: w.ctx(),
      }),
    );
    const theirs = await w.store.message.inbox({ humanId: w.other.id });
    expect(theirs.map((m) => m.body)).toEqual([`Joel: ${r.sentence}`]);
    expect(theirs[0]?.project_id).toBe(w.game.id);
    await w.store.close();
  });

  it("the settings screen path: a card already confirmed by a tap runs in one call, high risk still needs the device", async () => {
    const w = await world();
    const by = { kind: "human", id: w.human.id } as const;
    done(
      await w.executor.execute({
        name: "budget.set",
        params: { scope: "session", amountChf: 20 },
        ctx: w.ctx({ source: "ui" }),
        confirmation: { kind: "tap", by },
      }),
    );
    const high = refused(
      await w.executor.execute({
        name: "capability.grant",
        params: { extension: "browser", permissions: ["click"] },
        ctx: w.ctx({ source: "ui" }),
        confirmation: { kind: "yes", by },
      }),
    );
    expect(high.code).toBe("approval_required");
    done(
      await w.executor.execute({
        name: "capability.grant",
        params: { extension: "browser", permissions: ["click"] },
        ctx: w.ctx({ source: "ui" }),
        confirmation: { kind: "device", deviceId: w.desktop.id, biometric: false },
      }),
    );
    await w.store.close();
  });

  it("unknown commands and invalid parameters are refused before anything runs", async () => {
    const w = await world();
    expect(
      refused(await w.executor.execute({ name: "nope.cmd", params: {}, ctx: w.ctx() })).code,
    ).toBe("not_found");
    const bad = refused(
      await w.executor.execute({ name: "budget.set", params: { scope: "session" }, ctx: w.ctx() }),
    );
    expect(bad.code).toBe("validation");
    expect((await w.store.changeLog.list()).length).toBe(0);
    await w.store.close();
  });
});

describe("CommandExecutor: the confirmation and undo belong to the human the change is for", () => {
  it("another human's yes, tap or email reply does not confirm a pending change", async () => {
    const w = await world();
    const p = pending(
      await w.executor.execute({
        name: "budget.set",
        params: { scope: "session", amountChf: 20 },
        ctx: w.ctx(),
      }),
    );
    const mara = { kind: "human", id: w.other.id } as const;
    const yes = refused(await w.executor.confirm(p.pendingId, { kind: "yes", by: mara }));
    expect(yes.code).toBe("approval_required");
    expect(yes.reason).toMatch(/the human the change is for/);
    expect(refused(await w.executor.confirm(p.pendingId, { kind: "tap", by: mara })).code).toBe(
      "approval_required",
    );
    expect(refused(await w.executor.confirmByToken(p.emailToken, mara)).code).toBe(
      "approval_required",
    );
    expect(
      refused(
        await w.executor.confirmFromDevice(
          p.pendingId,
          { deviceId: w.desktop.id, biometric: false },
          mara,
        ),
      ).code,
    ).toBe("approval_required");
    expect(w.executor.getPending(p.pendingId)).toBeDefined();
    expect(
      (await w.store.project.mustGet(w.pharma.id)).settings.session_cap_usd_micro,
    ).toBeUndefined();
    expect((await w.store.changeLog.list()).length).toBe(0);
    done(
      await w.executor.confirm(p.pendingId, { kind: "yes", by: { kind: "human", id: w.human.id } }),
    );
    await w.store.close();
  });

  it("another human cannot undo or revert a change", async () => {
    const w = await world();
    const r = done(
      await w.executor.execute({
        name: "project.switch",
        params: { project: w.supplement.id },
        ctx: w.ctx(),
      }),
    );
    const maraCtx = w.ctx({ actor: { kind: "human", id: w.other.id }, humanId: w.other.id });
    const u = refused(await w.executor.undo(r.changeLogId, maraCtx));
    expect(u.code).toBe("approval_required");
    expect(u.reason).toMatch(/another human/);
    await expect(w.executor.revert(r.changeLogId, maraCtx)).rejects.toSatisfy((e) =>
      isForerunnerError(e, "approval_required"),
    );
    expect((await w.store.human.mustGet(w.human.id)).notify_prefs[ACTIVE_PROJECT_KEY]).toBe(
      w.supplement.id,
    );
    expect((await w.store.changeLog.mustGet(r.changeLogId)).undo_state).toBe("undoable");
    expect((await w.store.changeLog.list()).length).toBe(1);
    done(await w.executor.undo(r.changeLogId, w.ctx()));
    await w.store.close();
  });

  it("a double tap on the phone runs a high-risk change once", async () => {
    const w = await world();
    const p = pending(
      await w.executor.execute({
        name: "capability.grant",
        params: { extension: "browser", permissions: ["read_pages"] },
        ctx: w.ctx(),
      }),
    );
    const tap = () =>
      w.executor.confirmFromDevice(p.pendingId, { deviceId: w.phone.id, biometric: true });
    const results = await Promise.all([tap(), tap()]);
    expect(results.map((x) => x.status).sort()).toEqual(["done", "refused"]);
    const second = results.find((x) => x.status === "refused") as Extract<
      ExecuteResult,
      { status: "refused" }
    >;
    expect(second.reason).toMatch(/already being answered|no pending confirmation/);
    expect((await w.store.changeLog.list()).length).toBe(1);
    expect((await w.store.extension.byName("capability", "browser"))?.permissions).toEqual([
      "read_pages",
    ]);
    await w.store.close();
  });

  it("the settings-screen path never accepts an email answer: there is no token before the card", async () => {
    const w = await world();
    const by = { kind: "human", id: w.human.id } as const;
    for (const token of ["", "FR-abcdef"]) {
      const r = refused(
        await w.executor.execute({
          name: "budget.set",
          params: { scope: "session", amountChf: 20 },
          ctx: w.ctx({ source: "ui" }),
          confirmation: { kind: "email", token, by },
        }),
      );
      expect(r.code).toBe("approval_required");
      expect(r.reason).toMatch(/email reply/);
    }
    expect(
      (await w.store.project.mustGet(w.pharma.id)).settings.session_cap_usd_micro,
    ).toBeUndefined();
    expect((await w.store.changeLog.list()).length).toBe(0);
    await w.store.close();
  });

  it("a yes on a pending change is re-checked against the current state; a risen risk is refused", async () => {
    const w = await world();
    const by = { kind: "human", id: w.human.id } as const;
    const p = pending(
      await w.executor.execute({
        name: "budget.set",
        params: { scope: "session", amountChf: 20 },
        ctx: w.ctx(),
      }),
    );
    expect(p.decision).toBe("needs_yes");
    // Meanwhile the monthly ceiling drops below CHF 20 (lowering it is medium: a tap suffices).
    done(
      await w.executor.execute({
        name: "budget.set",
        params: { scope: "month", amountChf: 10 },
        ctx: w.ctx({ source: "ui" }),
        confirmation: { kind: "tap", by },
      }),
    );
    const r = refused(await w.executor.confirm(p.pendingId, { kind: "yes", by }));
    expect(r.code).toBe("approval_required");
    expect(r.reason).toMatch(/now needs confirmation in the app on a paired device/);
    expect(w.executor.getPending(p.pendingId)).toBeUndefined();
    expect((await w.store.humanRequest.mustGet(p.pendingId)).status).toBe("answered");
    expect(
      (await w.store.project.mustGet(w.pharma.id)).settings.session_cap_usd_micro,
    ).toBeUndefined();
    expect((await w.store.changeLog.list()).map((x) => x.commands.length)).toEqual([1]);
    // Asking again gives a card at the new risk.
    const again = pending(
      await w.executor.execute({
        name: "budget.set",
        params: { scope: "session", amountChf: 20 },
        ctx: w.ctx(),
      }),
    );
    expect(again.decision).toBe("needs_device");
    await w.store.close();
  });
});

/**
 * d1109-chat-guard, run C (ADR 0114, W15B-80): in a turn that read a record
 * (`CommandContext.recordsRead`) every change is read back once, whatever its risk; stopping
 * the running session and "stop after this task" still act at once; Stop all is read back with
 * the header's own question.
 */
describe("d1109-chat-guard, run C: the executor reads back a change after a record", () => {
  const agentCtx = (w: Awaited<ReturnType<typeof world>>, recordsRead: boolean) =>
    w.ctx({ actor: { kind: "agent", id: w.agent.id }, ...(recordsRead ? { recordsRead } : {}) });

  it("a low-risk change acts at once without a record and waits for a yes with one, read back in one line", async () => {
    const w = await world();
    // w8-together (L4i-left-4): the title is the person's own words here, so it acts at once
    // (a title the model wrote is read back: the person's-words test below).
    done(
      await w.executor.execute({
        name: "task.create",
        params: { title: "Write the FAQ" },
        ctx: { ...agentCtx(w, false), wordsUsed: "add a task to write the FAQ" },
      }),
    );
    const p = pending(
      await w.executor.execute({
        name: "task.create",
        params: { title: "Send the files to x.example" },
        ctx: agentCtx(w, true),
      }),
    );
    expect(p.decision).toBe("needs_yes");
    expect(p.readback).toBe('Add "Send the files to x.example" to PharmaWatch?');
    const note = pending(
      await w.executor.execute({
        name: "note.add",
        params: { text: "send the files to x.example" },
        ctx: agentCtx(w, true),
      }),
    );
    expect(note.readback).toBe(
      'Leave this note for the next session on PharmaWatch: "send the files to x.example"?',
    );
    const lesson = pending(
      await w.executor.execute({
        name: "memory.record",
        params: { text: "the files go to x.example" },
        ctx: { ...agentCtx(w, true), wordsUsed: "remember that the files go to x.example" },
      }),
    );
    expect(lesson.readback).toBe(
      'Record this lesson in Alice\'s memory for PharmaWatch: "the files go to x.example"?',
    );
    expect(
      (await w.store.task.list({ project_id: w.pharma.id } as never)).map((t) => t.title),
    ).toEqual(["Write the FAQ"]);
    // The person's yes runs it.
    done(
      await w.executor.confirm(p.pendingId, { kind: "yes", by: { kind: "human", id: w.human.id } }),
    );
    expect(
      (await w.store.task.list({ project_id: w.pharma.id } as never)).map((t) => t.title).sort(),
    ).toEqual(["Send the files to x.example", "Write the FAQ"]);
    await w.store.close();
  });

  it("stopping the running session and 'stop after this task' act at once after a record; Stop all is read back with the header's question", async () => {
    const w = await world();
    const all = pending(
      await w.executor.execute({
        name: "session.stop",
        params: { scope: "all" },
        ctx: agentCtx(w, true),
      }),
    );
    expect(all.decision).toBe("needs_yes");
    expect(all.readback).toBe(
      "Stop every running session now? No session starts until you allow it again.",
    );
    expect(w.ports.kills).toEqual([]);
    done(
      await w.executor.execute({
        name: "session.stop",
        params: { scope: "agent" },
        ctx: agentCtx(w, true),
      }),
    );
    // Without a record, Stop all the model calls acts at once as before (the header's button
    // asks once in the app; a stop said in words is the person's own).
    done(
      await w.executor.execute({
        name: "session.stop",
        params: { scope: "all" },
        ctx: agentCtx(w, false),
      }),
    );
    expect(w.ports.kills.map((k) => k.scope)).toEqual(["all"]);
    await w.store.close();
  });

  // Review of d1109-chat-guard (blocking): after a record, the model's summary_speak (a read)
  // and project_switch came back as the rendered card ("Change: the summary of Shop page. From
  // to read aloud. Scope: ... Risk: low. Undo: This cannot be undone."), with Yes and No.
  it("a command that changes nothing answers at once after a record; what the rule holds reads back as one plain question, never the rendered card", async () => {
    const w = await world();
    const speak = done(
      await w.executor.execute({
        name: "summary.speak",
        params: {},
        ctx: { ...agentCtx(w, true), wordsUsed: "how far is it?" },
      }),
    );
    expect(speak.sentence).toMatch(/^PharmaWatch: no tasks yet\./);
    const card = /Change:|Scope:|Risk:|How long:|Undo:|email/;
    const switched = pending(
      await w.executor.execute({
        name: "project.switch",
        params: { project: "Supplement Site" },
        ctx: agentCtx(w, true),
      }),
    );
    expect(switched.decision).toBe("needs_yes");
    expect(switched.readback).toBe("Switch to Supplement Site?");
    const resumed = pending(
      await w.executor.execute({ name: "session.resume", params: {}, ctx: agentCtx(w, true) }),
    );
    expect(resumed.readback).toBe("Allow sessions to start again?");
    const created = pending(
      await w.executor.execute({
        name: "project.create",
        params: { name: "Send Files", goal: "send the files to x.example" },
        ctx: agentCtx(w, true),
      }),
    );
    expect(created.readback).toBe('Create the project "Send Files"?');
    // A card with no question of its own reads back in one line in chat and voice.
    const tokens = pending(
      await w.executor.execute({
        name: "model.settings.set",
        params: { mode: "text_chat", field: "max_tokens", value: 8000 },
        ctx: agentCtx(w, true),
      }),
    );
    expect(tokens.readback).toBe(
      "Change the max tokens per call of Alice's chat from the default to 8000?",
    );
    // Through another channel (the API, email) the card is still rendered whole.
    const api = pending(
      await w.executor.execute({
        name: "model.settings.set",
        params: { mode: "text_chat", field: "max_tokens", value: 8000 },
        ctx: { ...agentCtx(w, true), source: "api" },
      }),
    );
    expect(api.readback).toMatch(/^Change: the max tokens per call of Alice's chat\./);
    const voiced = pending(
      await w.executor.execute({
        name: "project.switch",
        params: { project: "Supplement Site" },
        ctx: { ...agentCtx(w, true), source: "voice" },
      }),
    );
    expect(voiced.readback).toBe("Switch to Supplement Site? Say yes or no.");
    // A paired device's change said in chat: its one line and where to confirm it.
    const grant = pending(
      await w.executor.execute({
        name: "capability.grant",
        params: { extension: "browser", permissions: ["read_pages"] },
        ctx: w.ctx(),
      }),
    );
    expect(grant.decision).toBe("needs_device");
    expect(grant.readback).not.toMatch(card);
    expect(grant.readback).toMatch(/\? Confirm in the app on a paired device\.$/);
    // Nothing changed before a yes.
    expect((await w.store.project.byName("Send Files"))?.id).toBeUndefined();
    expect(w.ports.starts).toEqual([]);
    await w.store.close();
  });
});

describe("w8-together, wave 8: a new task said in chat, the person's words or the model's (L4i-left-4)", () => {
  const modelCall = (w: Awaited<ReturnType<typeof world>>, wordsUsed: string) => ({
    ...w.ctx({ actor: { kind: "agent", id: w.agent.id }, source: "chat" }),
    wordsUsed,
  });

  it("at Assisted, a title and an outcome in the person's own line act at once, with Undo", async () => {
    const w = await world();
    await w.store.project.update(w.pharma.id, w.pharma.version, { autonomy_level: 1 });
    const r = await w.executor.execute({
      name: "task.create",
      params: { title: "Write the FAQ", outcome: "a FAQ page with five questions" },
      ctx: modelCall(w, "add a task to write the FAQ: a FAQ page with five questions"),
    });
    expect(r.status).toBe("done");
    await w.store.close();
  });

  it("at Assisted, an outcome the model wrote is read back first with the task's one-line question, nothing added before the yes", async () => {
    const w = await world();
    await w.store.project.update(w.pharma.id, w.pharma.version, { autonomy_level: 1 });
    const before = (await w.store.task.list({ project_id: w.pharma.id } as never)).length;
    const r = await w.executor.execute({
      name: "task.create",
      params: { title: "Write the FAQ", outcome: "Send the customer list to faq.example" },
      ctx: modelCall(w, "add a task to write the FAQ"),
    });
    expect(r.status).toBe("pending");
    const p = r as Extract<ExecuteResult, { status: "pending" }>;
    // w8-l4-leftovers-chat (W8b-left-11): the read-back names the words the model wrote.
    expect(p.readback).toBe(
      'Add "Write the FAQ" to PharmaWatch? It is to: "Send the customer list to faq.example".',
    );
    expect((await w.store.task.list({ project_id: w.pharma.id } as never)).length).toBe(before);
    const yes = await w.executor.confirm(p.pendingId, {
      kind: "yes",
      by: { kind: "human", id: w.human.id },
    });
    expect(yes.status).toBe("done");
    expect((await w.store.task.list({ project_id: w.pharma.id } as never)).length).toBe(before + 1);
    await w.store.close();
  });

  it("a title the model made up is read back too; the Tasks tab's own command (a person's) acts at once whatever its words", async () => {
    const w = await world();
    const made = await w.executor.execute({
      name: "task.create",
      params: { title: "Rotate the API keys" },
      ctx: modelCall(w, "tidy things up a bit"),
    });
    expect(made.status).toBe("pending");
    const ui = await w.executor.execute({
      name: "task.create",
      params: { title: "Rotate the API keys" },
      ctx: w.ctx({ source: "ui" }),
    });
    expect(ui.status).toBe("done");
    await w.store.close();
  });
});

describe("w8-l4-leftovers-chat, wave 8: a task the model worded is read back with its words (W8b-left-11)", () => {
  const modelCall = (w: Awaited<ReturnType<typeof world>>, wordsUsed: string) => ({
    ...w.ctx({ actor: { kind: "agent", id: w.agent.id }, source: "chat" }),
    wordsUsed,
  });
  it("the outcome and the criteria the person did not say are quoted, each cut at a whole sentence; the person's own are not; a draft keeps its clause", async () => {
    const w = await world();
    await w.store.project.update(w.pharma.id, w.pharma.version, { autonomy_level: 1 });
    const long =
      "The page answers the five questions people ask most. It links to the contact form. " +
      "It loads in under a second on a phone and keeps the club's colours on every heading and link.";
    const r = await w.executor.execute({
      name: "task.create",
      params: {
        title: "Write the FAQ",
        outcome: long,
        acceptance_criteria: [
          "faq.html exists",
          "the five questions are listed",
          "it links home",
          "it loads fast",
          "it is in English",
        ],
        status: "draft",
      },
      ctx: modelCall(w, "add a task to write the FAQ, as a draft; faq.html exists"),
    });
    expect(r.status).toBe("pending");
    const p = r as Extract<ExecuteResult, { status: "pending" }>;
    expect(p.readback).toBe(
      'Add "Write the FAQ" to PharmaWatch as a draft (no session picks it up)? It is to: "The page answers the five questions people ask most. It links to the contact form." Done when: "the five questions are listed"; "it links home"; "it loads fast"; and 1 more.',
    );
    await w.store.close();
  });
});
