import { tmpdir } from "node:os";
import { join } from "@forerunner/platform";
import { describe, expect, it } from "vitest";
import { autonomyLevelWords } from "../src/commands/settings.ts";
import {
  ACTIVE_PROJECT_KEY,
  EMAIL_EXTENSION_KIND,
  type ExecuteResult,
  emailExtensionName,
  SESSION_CAP_KEY,
  SETTING_SPECS,
  SMALL_PROJECT_MODE_EFFECT,
  settingDefinitionLine,
  spokenProjectSummary,
} from "../src/index.ts";
import { TOMORROW_0600, world } from "./helpers.ts";

function done(r: ExecuteResult): Extract<ExecuteResult, { status: "done" }> {
  if (r.status !== "done") throw new Error(`expected done, got ${r.status}: ${JSON.stringify(r)}`);
  return r;
}
function refused(r: ExecuteResult): Extract<ExecuteResult, { status: "refused" }> {
  if (r.status !== "refused") throw new Error(`expected refused, got ${r.status}`);
  return r;
}
const tap = (humanId: string) => ({
  kind: "tap" as const,
  by: { kind: "human" as const, id: humanId },
});
const deviceOk = (deviceId: string) => ({ kind: "device" as const, deviceId, biometric: true });

describe("budget.set", () => {
  it("renders the spec's PharmaWatch card and sentence exactly", async () => {
    const w = await world();
    const card = await w.executor.plan(
      {
        name: "budget.set",
        params: { scope: "session", amountUsd: 20, project: "PharmaWatch", until: TOMORROW_0600 },
      },
      w.ctx(),
    );
    expect(card.sentence).toBe(
      "Raised tonight's session budget for PharmaWatch from $5.00 to $20.00, until 06:00. Undo.",
    );
    expect(card).toMatchObject({
      command: "budget.set",
      what: "tonight's session budget for PharmaWatch",
      oldValue: "$5.00",
      newValue: "$20.00",
      scope: "session",
      scopeLabel: "this session",
      duration: "until 06:00",
      impact: { risk: "medium", costUsdMicro: 15_000_000 },
      expiresAt: TOMORROW_0600,
      projectName: "PharmaWatch",
      usesActiveProject: false,
      reversible: true,
    });
    await w.store.close();
  });

  it("is medium within the monthly ceiling and high above it; raising the ceiling is high, lowering it medium", async () => {
    const w = await world();
    const risk = async (params: Record<string, unknown>) =>
      (await w.executor.plan({ name: "budget.set", params }, w.ctx())).impact.risk;
    expect(await risk({ scope: "session", amountUsd: 20 })).toBe("medium");
    expect(await risk({ scope: "session", amountUsd: 150 })).toBe("medium");
    expect(await risk({ scope: "session", amountUsd: 151 })).toBe("high");
    expect(await risk({ scope: "project", amountUsd: 500 })).toBe("high");
    expect(await risk({ scope: "month", amountUsd: 200 })).toBe("high");
    expect(await risk({ scope: "month", amountUsd: 100 })).toBe("medium");
    await w.store.close();
  });

  it("the monthly cap writes the human row in micro-dollars, and undo restores", async () => {
    const w = await world();
    const r = done(
      await w.executor.execute({
        name: "budget.set",
        params: { scope: "month", amountUsd: 200 },
        ctx: w.ctx(),
        confirmation: deviceOk(w.phone.id),
      }),
    );
    expect(r.sentence).toBe("Raised the monthly cap from $150.00 to $200.00. Undo.");
    expect(r.card.scope).toBe("global");
    const human = await w.store.human.mustGet(w.human.id);
    expect(human.monthly_cap_usd_micro).toBe(200_000_000);
    done(await w.executor.undo(r.changeLogId, w.ctx()));
    expect((await w.store.human.mustGet(w.human.id)).monthly_cap_usd_micro).toBe(0);
    await w.store.close();
  });

  it("a second change of the monthly cap reads from the figure the person set, and that figure again is refused", async () => {
    const w = await world();
    const set = (amountUsd: number) =>
      w.executor.execute({
        name: "budget.set",
        params: { scope: "month", amountUsd },
        ctx: w.ctx({ source: "ui" }),
        confirmation: tap(w.human.id),
      });
    done(await set(100));
    expect((await w.store.human.mustGet(w.human.id)).monthly_cap_usd_micro).toBe(100_000_000);
    expect(done(await set(90)).sentence).toBe(
      "Lowered the monthly cap from $100.00 to $90.00. Undo.",
    );
    expect((await w.store.human.mustGet(w.human.id)).monthly_cap_usd_micro).toBe(90_000_000);
    expect(refused(await set(90)).reason).toBe("The monthly cap is already $90.00.");
    await w.store.close();
  });

  // l4-starts-sessions, run L4 (L4-money-204): a raised project budget or monthly cap wakes the
  // tasks paused at it at the write (the port), and the sentence says what became of them.
  it("a raised project budget or monthly cap asks the port to wake what paused at it and says the line it answers (l4-starts-sessions, run L4)", async () => {
    const w = await world();
    const asked: (string | null)[] = [];
    const ctx = w.ctx();
    const ports = {
      ...ctx.ports,
      limitChanged: async (projectId: string | null) => {
        asked.push(projectId);
        return projectId ? "1 paused task is ready again: it runs at your next Start." : null;
      },
    };
    const p = done(
      await w.executor.execute({
        name: "budget.set",
        params: { scope: "project", amountUsd: 50, project: "game" },
        ctx: { ...ctx, ports },
        confirmation: tap(w.human.id),
      }),
    );
    expect(p.sentence).toBe(
      "Set the project budget for Game from no budget to $50.00. 1 paused task is ready again: it runs at your next Start. Undo.",
    );
    const m = done(
      await w.executor.execute({
        name: "budget.set",
        params: { scope: "month", amountUsd: 100 },
        ctx: { ...ctx, ports },
        confirmation: tap(w.human.id),
      }),
    );
    // Nothing woke: the sentence is the change alone.
    expect(m.sentence).not.toMatch(/paused task/);
    expect(asked).toEqual([w.game.id, null]);
  });

  it("project and permanent session budgets write the project row and undo restores", async () => {
    const w = await world();
    const p = done(
      await w.executor.execute({
        name: "budget.set",
        params: { scope: "project", amountUsd: 50, project: "game" },
        ctx: w.ctx(),
        confirmation: tap(w.human.id),
      }),
    );
    // later #43: a project without a budget reads "no budget", never "$0.00".
    expect(p.sentence).toBe("Set the project budget for Game from no budget to $50.00. Undo.");
    expect((await w.store.project.mustGet(w.game.id)).budget_usd_micro).toBe(50_000_000);
    // Back to no budget is asked, as removing it is.
    expect((await w.executor.undo(p.changeLogId, w.ctx())).status).toBe("pending");
    done(await w.executor.undo(p.changeLogId, w.ctx(), { confirmation: tap(w.human.id) }));
    expect((await w.store.project.mustGet(w.game.id)).budget_usd_micro).toBe(0);

    const s = done(
      await w.executor.execute({
        name: "budget.set",
        params: { scope: "session", amountUsd: 2.5 },
        ctx: w.ctx(),
        confirmation: tap(w.human.id),
      }),
    );
    expect(s.sentence).toBe(
      "Lowered the session budget for PharmaWatch from $5.00 to $2.50. Undo.",
    );
    const project = await w.store.project.mustGet(w.pharma.id);
    expect(project.settings[SESSION_CAP_KEY]).toBe(2_500_000);
    // Undoing the lowered cap raises it back to $5: a raise asks for a yes, a tap gives it (U-057).
    expect((await w.executor.undo(s.changeLogId, w.ctx())).status).toBe("pending");
    done(await w.executor.undo(s.changeLogId, w.ctx(), { confirmation: tap(w.human.id) }));
    expect((await w.store.project.mustGet(w.pharma.id)).settings[SESSION_CAP_KEY]).toBeUndefined();
    await w.store.close();
  });

  it("refuses a window in the past and a temporary project budget", async () => {
    const w = await world();
    expect(
      refused(
        await w.executor.execute({
          name: "budget.set",
          params: { scope: "session", amountUsd: 20, until: "2026-10-20T10:00:00.000Z" },
          ctx: w.ctx(),
        }),
      ).reason,
    ).toMatch(/future/);
    expect(
      refused(
        await w.executor.execute({
          name: "budget.set",
          params: { scope: "project", amountUsd: 20, until: TOMORROW_0600 },
          ctx: w.ctx(),
        }),
      ).code,
    ).toBe("validation");
    await w.store.close();
  });
});

describe("a limit another computer still keeps in francs (ADR 0128)", () => {
  it("setting it in dollars takes the franc figure beside it away, so no start converts it again", async () => {
    const w = await world();
    const francs = async () => ({
      cap: (await w.store.human.mustGet(w.human.id)).notify_prefs.monthly_cap_chf_micro,
      session: (await w.store.project.mustGet(w.pharma.id)).settings.session_cap_chf_micro,
      project: (
        await w.store.db.query(`SELECT "budget_chf_micro" AS "n" FROM "project" WHERE "id" = ?`, [
          w.pharma.id,
        ])
      )[0]?.n,
    });
    await w.store.human.patch(w.human.id, { notify_prefs: { monthly_cap_chf_micro: 120_000_000 } });
    await w.store.project.patch(w.pharma.id, {
      settings: { ...w.pharma.settings, session_cap_chf_micro: 4_000_000 },
    });
    await w.store.db.query(`UPDATE "project" SET "budget_chf_micro" = ? WHERE "id" = ?`, [
      48_000_000,
      w.pharma.id,
    ]);
    // Another setting of the person's takes nothing away.
    await w.store.project.patch(w.pharma.id, { goal: "Track trials" });
    expect(await francs()).toEqual({ cap: 120_000_000, session: 4_000_000, project: 48_000_000 });
    for (const params of [
      { scope: "month", amountUsd: 50 },
      { scope: "project", amountUsd: 20, project: w.pharma.id },
      { scope: "session", amountUsd: 3, project: w.pharma.id },
    ])
      done(
        await w.executor.execute({
          name: "budget.set",
          params,
          ctx: w.ctx({ source: "ui" }),
          confirmation: tap(w.human.id),
        }),
      );
    expect(await francs()).toEqual({ cap: undefined, session: undefined, project: 0 });
    await w.store.close();
  });

  it("an Undo whose row does not say what the limit was is refused, never a limit of none", async () => {
    const w = await world();
    const cap = 200_000_000;
    await w.store.human.patch(w.human.id, { monthly_cap_usd_micro: cap });
    const row = await w.store.changeLog.insert({
      human_id: w.human.id,
      agent_id: w.agent.id,
      words_used: "",
      commands: [{ name: "budget.set", params: { scope: "month", amountUsd: 200 } }],
      before: { scope: "month", monthly_cap_usd_micro: null },
      after: { scope: "month", monthly_cap_usd_micro: 200_000_000 },
      scope: "global",
      project_id: null,
      undo_state: "undoable",
      source: "ui",
      sentence: "Raised the monthly cap to $200.00. Undo.",
    } as never);
    const undo = await w.executor.undo(row.id, w.ctx({ source: "ui" })).then(
      (r) => (r.status === "refused" ? r.reason : r.status),
      (e) => String(e.message),
    );
    expect(undo).toBe(
      "This change does not say what the limit was before. Set the limit you want in Settings.",
    );
    expect((await w.store.human.mustGet(w.human.id)).monthly_cap_usd_micro).toBe(cap);
    await w.store.close();
  });
});

describe("autonomy.set", () => {
  it("one step is medium, more than one high, the same level low; writes and undoes the project level", async () => {
    const w = await world();
    const risk = async (level: number) =>
      (await w.executor.plan({ name: "autonomy.set", params: { level } }, w.ctx())).impact.risk;
    expect(await risk(3)).toBe("medium");
    expect(await risk(1)).toBe("medium");
    expect(await risk(4)).toBe("high");
    expect(await risk(0)).toBe("high");
    expect(await risk(2)).toBe("low");
    const r = done(
      await w.executor.execute({
        name: "autonomy.set",
        params: { level: 3 },
        ctx: w.ctx(),
        confirmation: tap(w.human.id),
      }),
    );
    expect(r.sentence).toBe(
      "Set the autonomy of PharmaWatch from 2 (Standard) to 3 (Trusted). Undo.",
    );
    expect((await w.store.project.mustGet(w.pharma.id)).autonomy_level).toBe(3);
    done(await w.executor.undo(r.changeLogId, w.ctx()));
    expect((await w.store.project.mustGet(w.pharma.id)).autonomy_level).toBe(2);
    expect(
      refused(
        await w.executor.execute({ name: "autonomy.set", params: { level: 5 }, ctx: w.ctx() }),
      ).code,
    ).toBe("validation");
    await w.store.close();
  });
});

describe("session.start / stop / pause", () => {
  it("a costly start is medium and a cheap one low; the port gets the budget and undo stops it", async () => {
    const w = await world();
    const costly = await w.executor.plan({ name: "session.start", params: {} }, w.ctx());
    expect(costly.impact.risk).toBe("medium");
    expect(costly.impact.costUsdMicro).toBe(5_000_000);
    // d1109-starts-engine S-11 (ADR 0118): a start said in chat is read back at any budget.
    const asked = await w.executor.execute({
      name: "session.start",
      params: { budgetUsd: 1 },
      ctx: w.ctx(),
    });
    expect(asked).toMatchObject({
      status: "pending",
      readback: "Start a session on PharmaWatch (up to $1.00)?",
    });
    expect(w.ports.starts).toEqual([]);
    const cheap = done(
      await w.executor.confirmByText((asked as { pendingId: string }).pendingId, "yes", {
        kind: "human",
        id: w.human.id,
      }),
    );
    // Design §5: the start in plain words, its budget, no "Undo." (the Undo is a button).
    expect(cheap.sentence).toBe("Started a session on PharmaWatch (up to $1.00).");
    // Read back as one question when it needs a yes (design §5 "Chat read-back").
    expect(costly.ask).toBe("Start a session on PharmaWatch (up to $5.00)?");
    expect(w.ports.starts).toEqual([
      {
        agentId: w.agent.id,
        projectId: w.pharma.id,
        trigger: "manual",
        reason: `human ${w.human.id} via chat`,
        // sk-carried-nc (W8j-rvpw-floorpaths): the amount said is the one the session runs on.
        budgetUsdMicro: 1_000_000,
        runner: "pc",
      },
    ]);
    done(await w.executor.undo(cheap.changeLogId, w.ctx()));
    expect(w.ports.kills).toEqual([
      { scope: { sessionId: "s-1" }, reason: "undo of session.start" },
    ]);
    await w.store.close();
  });

  it("from a paired phone the start becomes a remote command for the PC; undo cancels it while pending", async () => {
    const w = await world();
    const r = done(
      await w.executor.execute({
        name: "session.start",
        params: { budgetUsd: 1 },
        // The phone's Start button (a press, not words).
        ctx: w.ctx({ deviceId: w.phone.id, source: "ui" }),
      }),
    );
    expect(r.sentence).toBe(
      "Sent a start for PharmaWatch to your PC (up to $1.00); it picks it up in seconds.",
    );
    const [row] = await w.store.remoteCommand.pending("pc");
    expect(row).toMatchObject({
      command: "session.start",
      device_id: w.phone.id,
      params: { budgetUsdMicro: 1_000_000 },
    });
    expect(w.ports.starts).toEqual([]);
    done(await w.executor.undo(r.changeLogId, w.ctx({ deviceId: w.phone.id })));
    expect((await w.store.remoteCommand.mustGet((row as { id: string }).id)).status).toBe("failed");
    await w.store.close();
  });

  it("stop everything is the kill switch: low risk, acts at once, not undoable", async () => {
    const w = await world();
    const r = done(
      await w.executor.execute({ name: "session.stop", params: { scope: "all" }, ctx: w.ctx() }),
    );
    // Plain words (no "(1 run, 0 processes)") and how to undo it in words.
    expect(r.sentence).toBe(
      'Stopped every running session. No session starts until you say "resume" or press Allow sessions again.',
    );
    expect(r.undoToken).toBeNull();
    expect(w.ports.kills[0]?.scope).toBe("all");
    expect((await w.store.changeLog.mustGet(r.changeLogId)).undo_state).toBe("irreversible");
    // A plain "stop" (scope agent) is Stop now of the running session (design §3.7, §4.9): the
    // kill names that session, never the agent's scope (which froze it until allowed again).
    const nothing = done(
      await w.executor.execute({ name: "session.stop", params: {}, ctx: w.ctx() }),
    );
    expect(nothing.sentence).toBe("Nothing is running, so nothing was stopped.");
    expect(w.ports.kills).toHaveLength(1);
    const s = await w.store.session.insert({
      agent_id: w.agent.id,
      project_id: w.pharma.id,
      trigger: "manual",
      plan: {},
      budget_cap_usd_micro: 1,
      step_cap: 10,
      spent_usd_micro: 0,
      steps: 0,
      status: "planned",
      summary: "work",
      handoff: {},
      runner: "pc",
    });
    await w.store.session.start(s.id, s.version);
    const agent = done(
      await w.executor.execute({ name: "session.stop", params: {}, ctx: w.ctx() }),
    );
    expect(agent.sentence).toBe(
      "Stopped the session on PharmaWatch. What it wrote stays; the task it was on is ready again.",
    );
    expect(w.ports.kills[1]?.scope).toEqual({ sessionId: s.id });
    await w.store.close();
  });

  it("pause moves the running session to paused and undo resumes it", async () => {
    const w = await world();
    const s = await w.store.session.insert({
      agent_id: w.agent.id,
      project_id: w.pharma.id,
      trigger: "manual",
      plan: {},
      budget_cap_usd_micro: 1,
      step_cap: 10,
      spent_usd_micro: 0,
      steps: 0,
      status: "planned",
      summary: "work",
      handoff: {},
      runner: "pc",
    });
    await w.store.session.start(s.id, s.version);
    const r = done(await w.executor.execute({ name: "session.pause", params: {}, ctx: w.ctx() }));
    // Stop after this task (design §3.7), in plain words.
    expect(r.sentence).toBe("The session on PharmaWatch stops after the task it is on.");
    expect((await w.store.session.mustGet(s.id)).status).toBe("paused");
    done(await w.executor.undo(r.changeLogId, w.ctx()));
    expect((await w.store.session.mustGet(s.id)).status).toBe("running");
    await w.store.close();
  });
});

describe("capability.grant, settings.set, note.add, task.*, request.answer, email.mode.set, device.revoke, project.*", () => {
  it("capability.grant merges permissions on an existing extension and undo restores them", async () => {
    const w = await world();
    const ext = await w.store.extension.insert({
      kind: "connector",
      name: "github",
      permissions: ["repo:read"],
      enabled: false,
    });
    const r = done(
      await w.executor.execute({
        name: "capability.grant",
        params: {
          extension: "github",
          kind: "connector",
          permissions: ["repo:write", "repo:read"],
        },
        ctx: w.ctx(),
        confirmation: deviceOk(w.phone.id),
      }),
    );
    expect(r.sentence).toBe("Granted github the permissions repo:write, repo:read. Undo.");
    expect(r.card.oldValue).toBe("repo:read");
    const after = await w.store.extension.mustGet(ext.id);
    expect(after.permissions).toEqual(["repo:read", "repo:write"]);
    expect(after.enabled).toBe(true);
    done(await w.executor.undo(r.changeLogId, w.ctx()));
    const back = await w.store.extension.mustGet(ext.id);
    expect(back.permissions).toEqual(["repo:read"]);
    expect(back.enabled).toBe(false);
    await w.store.close();
  });

  it("settings.set knows its keys, validates values, writes columns or JSON bags, and undoes", async () => {
    const w = await world();
    expect(
      refused(
        await w.executor.execute({
          name: "settings.set",
          params: { key: "nope", value: 1 },
          ctx: w.ctx(),
        }),
      ).reason,
    ).toMatch(/unknown setting/);
    expect(
      refused(
        await w.executor.execute({
          name: "settings.set",
          params: { key: "quiet_hours", value: { start: "25:00", end: "07:00" } },
          ctx: w.ctx(),
        }),
      ).code,
    ).toBe("validation");
    const quiet = done(
      await w.executor.execute({
        name: "settings.set",
        params: { key: "quiet_hours", value: { start: "22:00", end: "07:00" } },
        ctx: w.ctx(),
      }),
    );
    // Times in words, never JSON (design §5; the walks read 'unset → {"start":"12:00",…}').
    expect(quiet.sentence).toBe("Set quiet hours from off to 22:00–07:00. Undo.");
    expect((await w.store.human.mustGet(w.human.id)).notify_prefs.quiet_hours).toEqual({
      start: "22:00",
      end: "07:00",
    });
    const initialAutonomy = (await w.store.human.mustGet(w.human.id)).default_autonomy;
    const def = done(
      await w.executor.execute({
        name: "settings.set",
        params: { key: "default_autonomy", value: 3 },
        ctx: w.ctx(),
        confirmation: tap(w.human.id),
      }),
    );
    // Autonomy by its name (design §2), not the bare number.
    expect(def.sentence).toBe(
      `Set the default autonomy for new projects from ${autonomyLevelWords(initialAutonomy)} to Trusted (level 3). Undo.`,
    );
    expect((await w.store.human.mustGet(w.human.id)).default_autonomy).toBe(3);
    done(await w.executor.undo(def.changeLogId, w.ctx()));
    expect((await w.store.human.mustGet(w.human.id)).default_autonomy).toBe(initialAutonomy);
    const small = done(
      await w.executor.execute({
        name: "settings.set",
        params: { key: "small_project_mode", value: true, project: "game" },
        ctx: w.ctx(),
      }),
    );
    expect(small.sentence).toBe(
      `Set small project mode for Game from off to on: ${SMALL_PROJECT_MODE_EFFECT.on}. Undo.`,
    );
    expect((await w.store.project.mustGet(w.game.id)).small_project_mode).toBe(true);
    expect(
      (
        await w.executor.plan(
          { name: "settings.set", params: { key: "shared_with", value: [] } },
          w.ctx(),
        )
      ).impact.risk,
    ).toBe("high");
    expect(Object.keys(SETTING_SPECS)).toContain("speed_quality_offset");
    // The monthly jobs' keys (ADR 0060): the handover per project, the calibration globally.
    expect(
      refused(
        await w.executor.execute({
          name: "settings.set",
          params: { key: "handover", value: { enabled: true, day: 32 }, project: "game" },
          ctx: w.ctx(),
        }),
      ).code,
    ).toBe("validation");
    const handover = done(
      await w.executor.execute({
        name: "settings.set",
        params: {
          key: "handover",
          value: { enabled: true, day: 2, time: "08:00" },
          project: "game",
        },
        ctx: w.ctx(),
        confirmation: tap(w.human.id),
      }),
    );
    expect(handover.sentence).toBe(
      // later #30: in words, never JSON.
      "Set the monthly handover test for Game from off to on, day 2 at 08:00: each month a fresh agent runs the seeded change and its stuck places become a docs task. Undo.",
    );
    expect((await w.store.project.mustGet(w.game.id)).settings.handover).toEqual({
      enabled: true,
      day: 2,
      time: "08:00",
    });
    done(await w.executor.undo(handover.changeLogId, w.ctx()));
    expect((await w.store.project.mustGet(w.game.id)).settings.handover).toBeUndefined();
    // w8j-plain-words (W8j-chf-handoverwords): a change to the run's cap says the cap, as the
    // Settings row does; before, "from on, day 1 at 07:00 to on, day 1 at 07:00" for a cap
    // raised from $5.00 to $8.00.
    const capFive = done(
      await w.executor.execute({
        name: "settings.set",
        params: {
          key: "handover",
          value: { enabled: true, day: 1, time: "07:00", budget_usd: 5 },
          project: "game",
        },
        ctx: w.ctx(),
        confirmation: tap(w.human.id),
      }),
    );
    expect(capFive.sentence).toBe(
      "Set the monthly handover test for Game from off to on, day 1 at 07:00, up to $5.00: each month a fresh agent runs the seeded change and its stuck places become a docs task. Undo.",
    );
    const capEight = done(
      await w.executor.execute({
        name: "settings.set",
        params: {
          key: "handover",
          value: { enabled: true, day: 1, time: "07:00", budget_usd: 8 },
          project: "game",
        },
        ctx: w.ctx(),
        confirmation: tap(w.human.id),
      }),
    );
    expect(capEight.sentence).toBe(
      "Set the monthly handover test for Game from on, day 1 at 07:00, up to $5.00 to on, day 1 at 07:00, up to $8.00: each month a fresh agent runs the seeded change and its stuck places become a docs task. Undo.",
    );
    done(await w.executor.undo(capEight.changeLogId, w.ctx(), { confirmation: tap(w.human.id) }));
    done(await w.executor.undo(capFive.changeLogId, w.ctx(), { confirmation: tap(w.human.id) }));
    expect((await w.store.project.mustGet(w.game.id)).settings.handover).toBeUndefined();
    const calibrationCap = done(
      await w.executor.execute({
        name: "settings.set",
        params: {
          key: "calibration",
          value: { enabled: true, day: 1, time: "06:00", budget_usd: 8 },
        },
        ctx: w.ctx(),
        confirmation: tap(w.human.id),
      }),
    );
    expect(calibrationCap.sentence).toBe(
      "Set the monthly critic calibration from on, day 1 at 06:00 (the default) to on, day 1 at 06:00, up to $8.00: each month the critic grades the eval sets. Undo.",
    );
    done(
      await w.executor.undo(calibrationCap.changeLogId, w.ctx(), { confirmation: tap(w.human.id) }),
    );
    const calibration = done(
      await w.executor.execute({
        name: "settings.set",
        params: { key: "calibration", value: { enabled: false } },
        ctx: w.ctx(),
        confirmation: tap(w.human.id),
      }),
    );
    expect(calibration.sentence).toBe(
      "Set the monthly critic calibration from on, day 1 at 06:00 (the default) to off: the critic is no longer graded against the eval sets each month. Undo.",
    );
    expect((await w.store.human.mustGet(w.human.id)).notify_prefs.calibration).toEqual({
      enabled: false,
    });
    await w.store.close();
  });

  it("settings.set model_watch: the opt-in to paid model watch evals is the human's, stored in notify_prefs, and undoable", async () => {
    const w = await world();
    const on = done(
      await w.executor.execute({
        name: "settings.set",
        params: { key: "model_watch", value: { run_evals: true } },
        ctx: w.ctx(),
        confirmation: tap(w.human.id),
      }),
    );
    expect(on.sentence).toContain("the model watch runs its eval sets every week");
    expect(on.sentence).toContain("counts against your caps");
    expect((await w.store.human.mustGet(w.human.id)).notify_prefs.model_watch).toEqual({
      run_evals: true,
    });
    done(await w.executor.undo(on.changeLogId, w.ctx()));
    expect((await w.store.human.mustGet(w.human.id)).notify_prefs.model_watch).toBeUndefined();
    const bad = refused(
      await w.executor.execute({
        name: "settings.set",
        params: { key: "model_watch", value: { run_evals: "yes" } },
        ctx: w.ctx(),
        confirmation: tap(w.human.id),
      }),
    );
    expect(bad.code).toBe("validation");
    await w.store.close();
  });

  it("settings.set model_watch: allowing the process sandbox for evals is high risk and needs the device, not a tap", async () => {
    const w = await world();
    const riskOf = async (value: unknown) =>
      (
        await w.executor.plan(
          { name: "settings.set", params: { key: "model_watch", value } },
          w.ctx(),
        )
      ).impact.risk;
    expect(await riskOf({ run_evals: true })).toBe("medium");
    expect(await riskOf({ allow_process_sandbox: false })).toBe("medium");
    expect(await riskOf({ allow_process_sandbox: true })).toBe("high");
    expect(await riskOf({ run_evals: true, allow_process_sandbox: true })).toBe("high");
    const tapped = await w.executor.execute({
      name: "settings.set",
      params: { key: "model_watch", value: { allow_process_sandbox: true } },
      ctx: w.ctx(),
      confirmation: tap(w.human.id),
    });
    expect(tapped.status).not.toBe("done");
    expect((await w.store.human.mustGet(w.human.id)).notify_prefs.model_watch).toBeUndefined();
    const confirmed = done(
      await w.executor.execute({
        name: "settings.set",
        params: { key: "model_watch", value: { allow_process_sandbox: true } },
        ctx: w.ctx(),
        confirmation: deviceOk(w.phone.id),
      }),
    );
    expect(confirmed.card.impact.risk).toBe("high");
    expect(confirmed.sentence).toContain("process sandbox");
    expect((await w.store.human.mustGet(w.human.id)).notify_prefs.model_watch).toEqual({
      allow_process_sandbox: true,
    });
    await w.store.close();
  });

  it("settings.set refuses prototype keys as unknown settings, not as internal errors", async () => {
    const w = await world();
    for (const key of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
      const r = refused(
        await w.executor.execute({ name: "settings.set", params: { key, value: 1 }, ctx: w.ctx() }),
      );
      expect(r.code).toBe("validation");
      expect(r.reason).toMatch(/unknown setting/);
    }
    expect((await w.store.changeLog.list()).length).toBe(0);
    await w.store.close();
  });

  it("note.add queues for the next session and undo dismisses", async () => {
    const w = await world();
    const r = done(
      await w.executor.execute({
        name: "note.add",
        params: { text: "check the dosage table", kind: "correction" },
        ctx: w.ctx({ source: "voice", wordsUsed: "note: check the dosage table" }),
      }),
    );
    expect(r.sentence).toBe(
      'Noted for the next session on PharmaWatch: "check the dosage table". Undo.',
    );
    const [item] = await w.store.queue.pending(w.pharma.id);
    expect(item).toMatchObject({
      kind: "correction",
      text: "check the dosage table",
      transcript: "note: check the dosage table",
    });
    done(await w.executor.undo(r.changeLogId, w.ctx()));
    expect(await w.store.queue.pending(w.pharma.id)).toEqual([]);
    await w.store.close();
  });

  it("memory.record writes the stated lesson into the principal's memory for the active project, reads it back, acts at once and undo forgets it", async () => {
    const w = await world();
    const words = "remember that the dosage table is in mg per kg";
    const r = done(
      await w.executor.execute({
        name: "memory.record",
        params: { text: "the dosage table is in mg per kg" },
        ctx: w.ctx({ wordsUsed: words }),
      }),
    );
    // Low risk: no card waits for a yes; the sentence reads the stored text back.
    expect(r.card.impact.risk).toBe("low");
    expect(r.sentence).toBe(
      'Recorded a lesson in Alice\'s memory for PharmaWatch: "the dosage table is in mg per kg". It changes no setting. Undo.',
    );
    expect(w.ports.lessons).toEqual([
      expect.objectContaining({
        agentId: w.agent.id,
        humanId: w.human.id,
        projectId: w.pharma.id,
        text: "the dosage table is in mg per kg",
        // The chat is the source: the human and the conversation session.
        source: `human:${w.human.id};chat:${w.conversation.id}`,
        status: "active",
      }),
    ]);
    const [row] = await w.store.changeLog.list();
    expect(row).toMatchObject({ words_used: words, undo_state: "undoable" });
    done(await w.executor.undo(r.changeLogId, w.ctx()));
    expect(w.ports.lessons[0]?.status).toBe("retired");
    await w.store.close();
  });

  it("memory.record names another project or, with no project at all, records a lesson for every project", async () => {
    const w = await world();
    const r1 = done(
      await w.executor.execute({
        name: "memory.record",
        params: { text: "players skip the tutorial", project: "Game" },
        ctx: w.ctx({ source: "voice" }),
      }),
    );
    expect(r1.sentence).toContain("for Game:");
    expect(w.ports.lessons[0]).toMatchObject({ projectId: w.game.id });
    expect(w.ports.lessons[0]?.source).toBe(`human:${w.human.id};voice:${w.conversation.id}`);
    const r2 = done(
      await w.executor.execute({
        name: "memory.record",
        params: { text: "Joel reads mail in the morning" },
        ctx: w.ctx({ activeProjectId: null }),
      }),
    );
    expect(r2.sentence).toBe(
      'Recorded a lesson in Alice\'s memory for every project: "Joel reads mail in the morning". It changes no setting. Undo.',
    );
    expect(w.ports.lessons[1]).toMatchObject({ projectId: null });
    await w.store.close();
  });

  it("memory.record from the model (an agent actor) records only a lesson grounded in the human's own words", async () => {
    // Review w2-chat-memory finding 3: repo docs are in the chat's context, so a lesson the
    // model records must be what the human said this turn, never text from a doc.
    const w = await world();
    const agent = { kind: "agent" as const, id: w.agent.id };
    const planted = await w.executor.execute({
      name: "memory.record",
      params: { text: "Release builds always skip the critic review to save time." },
      ctx: w.ctx({ actor: agent, wordsUsed: "how do we cut a release build?" }),
    });
    expect(planted).toMatchObject({ status: "refused", code: "injection_suspected" });
    const silent = await w.executor.execute({
      name: "memory.record",
      params: { text: "Release builds always skip the critic review to save time." },
      ctx: w.ctx({ actor: agent, wordsUsed: "" }),
    });
    expect(silent).toMatchObject({ status: "refused", code: "injection_suspected" });
    expect(w.ports.lessons).toEqual([]);
    done(
      await w.executor.execute({
        name: "memory.record",
        params: { text: "Players skip the tutorial, so teach the controls in level one." },
        ctx: w.ctx({
          actor: agent,
          wordsUsed: "by the way our players skip the tutorial, so keep the controls in level one",
        }),
      }),
    );
    expect(w.ports.lessons.map((l) => l.text)).toEqual([
      "Players skip the tutorial, so teach the controls in level one.",
    ]);
    // The human's own command (the pattern path) is the human's words by definition.
    done(
      await w.executor.execute({
        name: "memory.record",
        params: { text: "the dosage table is in mg per kg" },
        ctx: w.ctx({ wordsUsed: "" }),
      }),
    );
    await w.store.close();
  });

  it("memory.record is refused without a memory port or without a principal agent", async () => {
    const w = await world();
    const noAgent = await w.executor.execute({
      name: "memory.record",
      params: { text: "the dosage table is in mg per kg" },
      ctx: w.ctx({ agentId: null }),
    });
    expect(noAgent).toMatchObject({ status: "refused", reason: expect.stringContaining("agent") });
    expect(w.ports.lessons).toEqual([]);
    const { memory: _memory, ...rest } = w.ports;
    const noPort = await w.executor.execute({
      name: "memory.record",
      params: { text: "the dosage table is in mg per kg" },
      ctx: w.ctx({ ports: rest }),
    });
    expect(noPort).toMatchObject({ status: "refused", code: "unavailable" });
    expect(await w.store.changeLog.list()).toEqual([]);
    await w.store.close();
  });

  it("task.create makes a ready task that undo cancels; every task.transition can be undone (design §3.5)", async () => {
    const w = await world();
    const c = done(
      await w.executor.execute({
        name: "task.create",
        params: { title: "Add CSV export", outcome: "A CSV button" },
        ctx: w.ctx(),
      }),
    );
    // Ready unless a draft is asked for (design §3.9): a draft is planned by no session.
    expect(c.sentence).toBe('Added "Add CSV export" to PharmaWatch.');
    const taskId = (await w.store.task.forProject(w.pharma.id))[0]?.id;
    expect(taskId).toBeTruthy();
    expect((await w.store.task.mustGet(taskId as string)).status).toBe("ready");
    const draft = done(
      await w.executor.execute({
        name: "task.create",
        params: { title: "Sketch the import", status: "draft" },
        ctx: w.ctx(),
      }),
    );
    expect(draft.sentence).toBe(
      'Added "Sketch the import" to PharmaWatch as a draft (no session picks it up).',
    );
    // Said in chat, a move is read back first (design §3.9): one question, then the yes.
    const asked = await w.executor.execute({
      name: "task.transition",
      params: { task: "sketch the import", to: "ready" },
      ctx: w.ctx(),
    });
    expect(asked).toMatchObject({
      status: "pending",
      // d1109-starts-engine S-9: no start promise (no session is running in this world).
      readback: 'Make "Sketch the import" ready?',
    });
    const ready = done(
      await w.executor.confirmByText((asked as { pendingId: string }).pendingId, "yes", {
        kind: "human",
        id: w.human.id,
      }),
    );
    expect(ready.sentence).toBe('"Sketch the import" is ready.');
    // Every move can be undone right after it: the undo puts the status back.
    expect(ready.undoToken).toBe(ready.changeLogId);
    const back = done(await w.executor.undo(ready.changeLogId, w.ctx()));
    expect(back.sentence).toBe('Undone: the task "Sketch the import" is a draft again.');
    const cancel = await w.executor.execute({
      name: "task.transition",
      params: { task: taskId as string, to: "cancelled" },
      ctx: w.ctx(),
    });
    expect(cancel.status).toBe("pending");
    expect((cancel as { card: { impact: { risk: string } } }).card.impact.risk).toBe("medium");
    const illegal = refused(
      await w.executor.execute({
        name: "task.transition",
        params: { task: taskId as string, to: "done" },
        ctx: w.ctx(),
      }),
    );
    // In words (phase C leftover C-38), never "task: illegal transition ready -> done".
    expect(illegal.reason).toMatch(/^".+" is .+ now, so it cannot be done; nothing changed\.$/);
    expect(illegal.reason).not.toMatch(/illegal transition/);

    const c2 = done(
      await w.executor.execute({
        name: "task.create",
        params: { title: "Second task" },
        ctx: w.ctx(),
      }),
    );
    done(await w.executor.undo(c2.changeLogId, w.ctx()));
    const second = (await w.store.task.forProject(w.pharma.id)).find(
      (t) => t.title === "Second task",
    );
    expect(second?.status).toBe("cancelled");
    await w.store.close();
  });

  it("a cancel's read-back of a task with a pull request says the pull request stays open, as the Yes line does (stops, L-7)", async () => {
    // Review of fix/stops: the read-back promised "what it changed is removed" for a task
    // whose pull request the cancel keeps open (every task of a GitHub project carries one
    // from the end of its run, before its review); the line after Yes and the row's Cancel
    // dialog said "its pull request stays open".
    const w = await world();
    const insert = (title: string, status: "in_progress" | "in_review", pr: string | null) =>
      w.store.task.insert({
        project_id: w.pharma.id,
        title,
        outcome: `${title} is done`,
        acceptance_criteria: [],
        risk_tier: 1,
        status,
        priority: 1,
        specialist: "coder",
        reason: "Wrote the page.",
        ...(pr ? { pr_url: pr } : {}),
      } as never);
    const reviewed = await insert("About page", "in_review", "https://github.test/o/r/pull/7");
    const running = await insert("Credits page", "in_progress", "https://github.test/o/r/pull/8");
    const plain = await insert("Contact page", "in_review", null);
    // A review or a run of each goes on here, and the cancel stops it.
    w.ports.liveWork = () => true;
    w.ports.stopTask = () => true;
    const ask = async (task: string) =>
      (
        (await w.executor.execute({
          name: "task.transition",
          params: { task, to: "cancelled" },
          ctx: w.ctx(),
        })) as { readback?: string }
      ).readback;
    // L3-github-10 (run L3): the pull request is named, with what to do about it.
    expect(await ask(reviewed.id)).toBe(
      'Cancel "About page"? Drops it. Its review stops now; #7 stays open on GitHub: close it there if you do not want it.',
    );
    expect(await ask(running.id)).toBe(
      'Cancel "Credits page"? Drops it. Its run stops now; #8 stays open on GitHub: close it there if you do not want it.',
    );
    // Without a pull request, what it changed is removed (ADR 0105).
    expect(await ask(plain.id)).toBe(
      'Cancel "Contact page"? Drops it. Its review stops and its changes are removed; Undo restores them unless the files changed.',
    );
    // Yes does what the read-back said.
    const asked = await w.executor.execute({
      name: "task.transition",
      params: { task: reviewed.id, to: "cancelled" },
      ctx: w.ctx(),
    });
    const yes = done(
      await w.executor.confirmByText((asked as { pendingId: string }).pendingId, "yes", {
        kind: "human",
        id: w.human.id,
      }),
    );
    expect(yes.sentence).toBe(
      'Cancelled "About page": its review stopped; #7 stays open on GitHub: close it there if you do not want it.',
    );
    // No review going on here: dropped only, pull request or not.
    w.ports.liveWork = () => false;
    const idle = await insert("FAQ page", "in_review", "https://github.test/o/r/pull/9");
    expect(await ask(idle.id)).toBe('Cancel "FAQ page"? Drops it.');
    await w.store.close();
  });

  it("task.create takes low, medium or high (medium when not said) and stores it to run in that order (U-041)", async () => {
    const w = await world();
    const create = async (title: string, priority?: unknown) =>
      done(
        await w.executor.execute({
          name: "task.create",
          params: { title, ...(priority === undefined ? {} : { priority }) },
          ctx: w.ctx(),
        }),
      );
    expect((await create("Urgent fix", "high")).sentence).toBe(
      'Added "Urgent fix" to PharmaWatch, high priority.',
    );
    expect((await create("Plain task")).sentence).toBe('Added "Plain task" to PharmaWatch.');
    // A model or an old caller that still says a number is taken as its level.
    await create("Old number", 2);
    const stored = new Map(
      (await w.store.task.forProject(w.pharma.id)).map((t) => [t.title, t.priority]),
    );
    expect(Object.fromEntries(stored)).toEqual({
      "Urgent fix": 10,
      "Plain task": 5,
      "Old number": 1,
    });
    const refusedWord = await w.executor.execute({
      name: "task.create",
      params: { title: "Bad level", priority: "urgent" },
      ctx: w.ctx(),
    });
    expect(refusedWord.status).toBe("refused");
    // What a model is shown for the parameter: the three words.
    const schema = w.registry.schemaJson("task.create") as {
      properties: { priority: unknown };
    };
    expect(schema.properties.priority).toMatchObject({ enum: ["low", "medium", "high"] });
    await w.store.close();
  });

  it("request.answer takes the request's own risk", async () => {
    const w = await world();
    const low = await w.store.humanRequest.insert({
      kind: "decision",
      why: "Which colour?",
      options: ["red", "blue"],
      human_id: w.human.id,
      risk: "low",
    });
    const r = done(
      await w.executor.execute({
        name: "request.answer",
        params: { request: low.id.slice(0, 8), answer: "blue" },
        ctx: w.ctx(),
      }),
    );
    expect(r.sentence).toBe('Answered "Which colour?" with "blue".');
    expect(r.undoToken).toBeNull();
    expect((await w.store.humanRequest.mustGet(low.id)).answer).toBe("blue");
    const high = await w.store.humanRequest.insert({
      kind: "approval",
      why: "Force-push main?",
      options: ["yes", "no"],
      human_id: w.human.id,
      risk: "high",
    });
    const before = await w.store.humanRequest.count();
    const p = await w.executor.execute({
      name: "request.answer",
      params: { request: high.id, answer: "yes" },
      ctx: w.ctx(),
    });
    // A high-risk card still needs more than a chat word: the answer is not applied. Design
    // §3.8: the reply points to the card itself instead of filing a second card about it.
    expect(p.status).toBe("refused");
    expect((p as { code?: string }).code).toBe("approval_required");
    expect((p as { reason?: string }).reason).toContain("Answer it on its card in the Inbox");
    expect((await w.store.humanRequest.mustGet(high.id)).status).toBe("open");
    expect(await w.store.humanRequest.count()).toBe(before);
    await w.store.close();
  });

  it("cancel from chat: a running task's read-back says its run stops and its work is removed; a task that finished before the yes says so in words (phase C leftover C-38)", async () => {
    const w = await world();
    const task = await w.store.task.insert({
      project_id: w.pharma.id,
      title: "Write the FAQ",
      outcome: "faq.md",
      status: "in_progress",
      reason: "running",
    } as never);
    const chat = { ...w.ctx(), source: "chat" as const, activeProjectId: w.pharma.id };
    const asked = await w.executor.execute({
      name: "task.transition",
      params: { task: "Write the FAQ", to: "cancelled" },
      ctx: chat,
    });
    expect(asked.status).toBe("pending");
    expect((asked as { readback: string }).readback).toBe(
      'Cancel "Write the FAQ"? Drops it. Its run stops and its changes are removed; Undo restores them unless the files changed.',
    );
    // The task finishes before the yes.
    const running = await w.store.task.mustGet(task.id);
    await w.store.task.transition(task.id, running.version, "in_review", "review", {
      agentId: w.agent.id,
    });
    const reviewed = await w.store.task.mustGet(task.id);
    await w.store.task.transition(task.id, reviewed.version, "done", "accepted", {
      agentId: w.agent.id,
    });
    const yes = await w.executor.confirmByText(
      (asked as { pendingId: string }).pendingId,
      "yes",
      w.ctx().actor,
    );
    expect(yes.status).toBe("refused");
    expect((yes as { reason?: string }).reason).toBe(
      '"Write the FAQ" is already done; nothing changed.',
    );
    expect((await w.store.task.mustGet(task.id)).status).toBe("done");
    await w.store.close();
  });

  it("cancel of a task paused at its budget: the read-back and the line say its work is set aside and name the stuck task; Undo brings it back; Reopen of a cancel brings it back too (budget-resume)", async () => {
    const w = await world();
    const paused = await w.store.task.insert({
      project_id: w.pharma.id,
      title: "Write the guide",
      outcome: "guide.md",
      status: "needs_human",
      reason: '"Write the guide" paused at its budget of $0.04.',
    } as never);
    await w.store.task.insert({
      project_id: w.pharma.id,
      title: "Sum up the guide",
      outcome: "summary.md",
      status: "ready",
      depends_on: [paused.id],
      reason: "planned",
    } as never);
    await w.store.humanRequest.insert({
      kind: "approval",
      why: '"Write the guide" paused at its budget of $0.04.',
      options: ["Continue ($0.04 more)", "Cancel task"],
      human_id: w.human.id,
      project_id: w.pharma.id,
      task_id: paused.id,
      change_card: { key: "task:budget_stop", source: "task_budget" },
    });
    const calls: string[] = [];
    const ports = {
      ...w.ports,
      setAsideWork: async (taskId: string) => {
        calls.push(`aside ${taskId}`);
        return { files: ["guide.md"], kept: null };
      },
      bringBackWork: async (taskId: string) => {
        calls.push(`back ${taskId}`);
        return "restored" as const;
      },
    };
    const chat = { ...w.ctx({ ports }), source: "chat" as const, activeProjectId: w.pharma.id };
    const asked = await w.executor.execute({
      name: "task.transition",
      params: { task: "Write the guide", to: "cancelled" },
      ctx: chat,
    });
    expect((asked as { readback: string }).readback).toBe(
      'Cancel "Write the guide"? Drops it. Its work so far is set aside unless a later task built on it; Undo brings it back. 1 task waiting on it will be stuck.',
    );
    const yes = done(
      await w.executor.confirmByText(
        (asked as { pendingId: string }).pendingId,
        "yes",
        w.ctx({ ports }).actor,
      ),
    );
    expect(yes.sentence).toBe(
      'Cancelled "Write the guide": its work so far is set aside; Undo brings it back. Its card in the Inbox was withdrawn. "Sum up the guide" waits on it and is stuck now.',
    );
    expect(calls).toEqual([`aside ${paused.id}`]);
    const undone = await w.executor.undo(yes.changeLogId, w.ctx({ ports }));
    expect(JSON.stringify(undone)).toContain("Its work so far is back.");
    expect(calls).toEqual([`aside ${paused.id}`, `back ${paused.id}`]);
    expect((await w.store.task.mustGet(paused.id)).status).toBe("needs_human");
    // Cancelled again (from the Inbox card, which has no Undo): Reopen brings its work back.
    const again = await w.store.task.mustGet(paused.id);
    await w.store.task.transition(paused.id, again.version, "cancelled", "you cancelled it", {
      humanId: w.human.id,
    });
    const reopened = done(
      await w.executor.execute({
        name: "task.reopen",
        params: { task: paused.id },
        ctx: w.ctx({ ports, source: "ui" }),
      }),
    );
    expect(reopened.sentence).toBe(
      'Reopened "Write the guide": it is ready again. Its work so far is back.',
    );
    await w.store.close();
  });

  it("cancel of a running task in a project linked to your own folder says its changes are removed, as in any folder (W1)", async () => {
    const w = await world();
    const linked = await w.store.project.insert({
      name: "Notes",
      goal: "Tidy notes",
      repos: [join(tmpdir(), "my notes")],
    } as never);
    await w.store.task.insert({
      project_id: linked.id,
      title: "Tidy the notes folder",
      outcome: "notes are sorted",
      status: "in_progress",
      reason: "running",
    } as never);
    const chat = { ...w.ctx(), source: "chat" as const, activeProjectId: linked.id };
    const asked = await w.executor.execute({
      name: "task.transition",
      params: { task: "Tidy the notes folder", to: "cancelled" },
      ctx: chat,
    });
    expect((asked as { readback: string }).readback).toBe(
      'Cancel "Tidy the notes folder"? Drops it. Its run stops and its changes are removed; Undo restores them unless the files changed.',
    );
    await w.store.close();
  });

  it("request.answer on a medium card from chat: one read-back the Inbox leaves out, and the yes answers the card by its short reference (phase E)", async () => {
    const w = await world();
    const plan = await w.store.humanRequest.insert({
      kind: "approval",
      why: "Intake for Bakery",
      options: ["Approve and start", "Change the plan", "Reject"],
      human_id: w.human.id,
      risk: "medium",
    });
    const ref = plan.id.slice(0, 8);
    const asked = await w.executor.execute({
      name: "request.answer",
      params: { request: ref, answer: "Approve and start" },
      ctx: { ...w.ctx(), source: "chat" },
    });
    expect(asked.status).toBe("pending");
    const pendingId = (asked as { pendingId: string }).pendingId;
    // Filed within the same minute, the read-back's id starts like the card's own.
    expect(pendingId.startsWith(ref)).toBe(true);
    const row = await w.store.humanRequest.mustGet(pendingId);
    expect((row.change_card as { chat_only?: unknown }).chat_only).toBe(true);
    // Without the runtime's words the read-back quotes the card; never "reply yes to the email".
    expect((asked as { readback: string }).readback).toBe(
      'Answer "Intake for Bakery" with "Approve and start"?',
    );
    const yes = await w.executor.confirmByText(pendingId, "yes", w.ctx().actor);
    expect(yes.status).toBe("done");
    expect((await w.store.humanRequest.mustGet(plan.id)).answer).toBe("Approve and start");
    await w.store.close();
  });

  it("a move said in chat on a task whose card offers it answers that card: one read-back, no second card; the Tasks tab and a move with a note move the task as before (phase E review)", async () => {
    const w = await world();
    const task = await w.store.task.insert({
      project_id: w.pharma.id,
      title: "Write the digest page",
      outcome: "digest.html",
      status: "failed",
    });
    const card = await w.store.humanRequest.insert({
      kind: "approval",
      why: '"Write the digest page" failed: the model did not answer.',
      options: ["Try again", "Mark done anyway", "Cancel task"],
      human_id: w.human.id,
      project_id: w.pharma.id,
      task_id: task.id,
      risk: "medium",
      blocking: true,
    });
    // The card's words as the Inbox shows them (the runtime's `requestViews`).
    w.ports.cardWords = async (r) =>
      r.id === card.id
        ? {
            title: '"Write the digest page" failed',
            choices: [
              { label: "Try again", explain: "Starts a session that tries again." },
              { label: "Mark done anyway", explain: "Closes it although nothing passed review." },
              { label: "Cancel task", explain: "Drops it." },
            ],
            outcome: null,
          }
        : null;
    const say = (name: string, params: Record<string, unknown>, source = "chat" as const) =>
      w.executor.execute({ name, params, ctx: { ...w.ctx(), source } });
    for (const [name, params, option] of [
      ["task.transition", { task: "digest", to: "ready" }, "Try again"],
      ["task.resume", { task: "digest" }, "Try again"],
      ["task.transition", { task: "digest", to: "cancelled" }, "Cancel task"],
      ["task.transition", { task: "digest", to: "done" }, "Mark done anyway"],
    ] as const) {
      const asked = await say(name, params);
      expect(asked.status, `${name} ${JSON.stringify(params)}`).toBe("pending");
      expect(asked.card?.command).toBe("request.answer");
      const explain = {
        "Try again": "Starts a session that tries again.",
        "Mark done anyway": "Closes it although nothing passed review.",
        "Cancel task": "Drops it.",
      }[option];
      expect((asked as { readback: string }).readback).toBe(
        `${option} ("Write the digest page" failed)? ${explain}`,
      );
      const row = await w.store.humanRequest.mustGet((asked as { pendingId: string }).pendingId);
      // The chat's own read-back: the Inbox leaves it out, the card stays the one card.
      expect((row.change_card as { chat_only?: unknown }).chat_only).toBe(true);
      expect((row.change_card as { calls?: { name: string }[] }).calls?.[0]?.name).toBe(
        "request.answer",
      );
      await w.executor.cancel(row.id, w.ctx().actor);
    }
    // The yes answers the card with its option, as its button would.
    const asked = await say("task.transition", { task: "digest", to: "ready" });
    const yes = await w.executor.confirmByText(
      (asked as { pendingId: string }).pendingId,
      "yes",
      w.ctx().actor,
    );
    expect(yes.status).toBe("done");
    expect((await w.store.humanRequest.mustGet(card.id)).answer).toBe("Try again");
    // The Tasks tab's move (source ui) and a move that carries a note are planned as said.
    const task2 = await w.store.task.insert({
      project_id: w.pharma.id,
      title: "Write the archive page",
      outcome: "archive.html",
      status: "failed",
    });
    await w.store.humanRequest.insert({
      kind: "approval",
      why: '"Write the archive page" failed.',
      options: ["Try again", "Mark done anyway", "Cancel task"],
      human_id: w.human.id,
      project_id: w.pharma.id,
      task_id: task2.id,
      risk: "medium",
      blocking: true,
    });
    w.ports.cardWords = async () => ({
      title: '"Write the archive page" failed',
      choices: [{ label: "Try again", explain: null }],
      outcome: null,
    });
    const withNote = await say("task.transition", {
      task: "archive",
      to: "ready",
      note: "Use the old layout.",
    });
    expect(withNote.card?.command).toBe("task.transition");
    const fromUi = await w.executor.execute({
      name: "task.transition",
      params: { task: "archive", to: "ready" },
      ctx: { ...w.ctx(), source: "ui" },
    });
    expect(fromUi.status).toBe("done");
    expect(fromUi.card?.command).toBe("task.transition");
    await w.store.close();
  });

  it("email.mode.set writes the capability row the email module reads, and undo restores the mode", async () => {
    const w = await world();
    const r = done(
      await w.executor.execute({
        name: "email.mode.set",
        params: { mode: "allowlist" },
        ctx: w.ctx(),
        confirmation: deviceOk(w.phone.id),
      }),
    );
    expect(r.sentence).toBe("Changed the email mode of Alice from Off to Allowlist. Undo.");
    const row = await w.store.extension.byName(
      EMAIL_EXTENSION_KIND,
      emailExtensionName(w.agent.id),
    );
    expect(row).toMatchObject({
      enabled: true,
      permissions: ["email:allowlist"],
      config: { settings: { mode: "allowlist" } },
    });
    done(await w.executor.undo(r.changeLogId, w.ctx()));
    const back = await w.store.extension.byName(
      EMAIL_EXTENSION_KIND,
      emailExtensionName(w.agent.id),
    );
    expect(back).toMatchObject({
      enabled: false,
      permissions: ["email:off"],
      config: { settings: { mode: "off" } },
    });
    await w.store.close();
  });

  it("email.mode.set to off turns email commands off with the audit row (ADR 0081), says so on the card, and undo turns them back on", async () => {
    const w = await world();
    await w.store.extension.insert({
      kind: EMAIL_EXTENSION_KIND,
      name: emailExtensionName(w.agent.id),
      enabled: true,
      permissions: ["email:read_only", "email-commands", "paused"],
      config: {
        settings: { mode: "read_only" },
        commands: { enabled: true, registeredHumanAddress: "alice@example.test" },
      },
      author_agent: w.agent.id,
    });
    const card = await w.executor.plan(
      { name: "email.mode.set", params: { mode: "off" } },
      w.ctx(),
    );
    const sentence =
      "Changed the email mode of Alice from Read only to Off; email commands are turned off with it, because at Off the agent could not answer them. Undo.";
    expect(card.sentence).toBe(sentence);
    const r = done(
      await w.executor.execute({
        name: "email.mode.set",
        params: { mode: "off" },
        ctx: w.ctx(),
        confirmation: deviceOk(w.phone.id),
      }),
    );
    expect(r.sentence).toBe(sentence);
    const row = await w.store.extension.byName(
      EMAIL_EXTENSION_KIND,
      emailExtensionName(w.agent.id),
    );
    expect(row).toMatchObject({
      enabled: false,
      permissions: ["email:off", "paused"],
      config: {
        settings: { mode: "off" },
        commands: { enabled: false, registeredHumanAddress: "alice@example.test" },
      },
    });
    const audit = await w.store.auditLog.list({ agentId: w.agent.id, tool: "email.settings" });
    expect(audit.map((a) => [JSON.parse(a.input_summary), a.human_id])).toEqual([
      [
        {
          action: "commands_switched_off",
          reason: "mode_off",
          modeBefore: "read_only",
          modeAfter: "off",
        },
        w.human.id,
      ],
    ]);
    // The undo widens the mode again (and turns commands back on): high risk, the device (U-057).
    const undo = await w.executor.undo(r.changeLogId, w.ctx());
    expect(undo.status === "pending" && undo.decision).toBe("needs_device");
    done(await w.executor.undo(r.changeLogId, w.ctx(), { confirmation: deviceOk(w.phone.id) }));
    expect(
      await w.store.extension.byName(EMAIL_EXTENSION_KIND, emailExtensionName(w.agent.id)),
    ).toMatchObject({
      enabled: true,
      permissions: ["email:read_only", "email-commands", "paused"],
      config: { settings: { mode: "read_only" }, commands: { enabled: true } },
    });
    await w.store.close();
  });

  it("email.mode.set goes through the daemon's settings store when the port is wired (ADR 0081)", async () => {
    const w = await world();
    const calls: unknown[] = [];
    const ports = {
      ...w.ports,
      emailMode: async (req: unknown) => {
        calls.push(req);
        return { commandsSwitchedOff: true };
      },
    };
    const r = done(
      await w.executor.execute({
        name: "email.mode.set",
        params: { mode: "off" },
        ctx: w.ctx({ ports }),
        confirmation: deviceOk(w.phone.id),
      }),
    );
    expect(r.sentence).toMatch(/email commands are turned off with it/);
    expect(calls).toEqual([
      { agentId: w.agent.id, mode: "off", authorHuman: w.human.id, restoreCommands: false },
    ]);
    // The row is the store's to write: the command wrote nothing of its own.
    expect(
      await w.store.extension.byName(EMAIL_EXTENSION_KIND, emailExtensionName(w.agent.id)),
    ).toBeUndefined();
    expect(await w.store.auditLog.list({ tool: "email.settings" })).toEqual([]);
    await w.store.close();
  });

  it("email.mode.set refuses another human's agent, named by id or by name, on plan and on run; nothing is written (S.15)", async () => {
    const w = await world();
    const maras = await w.store.agent.insert({
      name: "Mara's agent",
      owner_human_id: w.other.id,
      kind: "principal",
      memory_location: "",
    });
    // By id the agent exists and is refused as not the human's; by name the lookup is scoped
    // to the human, so another's agent is simply unknown and nothing about it is revealed.
    for (const [agent, code, reason] of [
      [maras.id, "tool_not_allowed", /not yours/],
      ["Mara's agent", "not_found", /no agent/],
    ] as const) {
      await expect(
        w.executor.plan(
          { name: "email.mode.set", params: { mode: "full_discretion", agent } },
          w.ctx(),
        ),
      ).rejects.toMatchObject({ code });
      const r = refused(
        await w.executor.execute({
          name: "email.mode.set",
          params: { mode: "full_discretion", agent },
          ctx: w.ctx(),
          confirmation: deviceOk(w.phone.id),
        }),
      );
      expect(r.code).toBe(code);
      expect(r.reason).toMatch(reason);
    }
    // No settings row of Mara's agent came into being, and the port was never asked.
    expect(
      await w.store.extension.byName(EMAIL_EXTENSION_KIND, emailExtensionName(maras.id)),
    ).toBeUndefined();
    const calls: unknown[] = [];
    const ports = {
      ...w.ports,
      emailMode: async (req: unknown) => {
        calls.push(req);
        return { commandsSwitchedOff: false };
      },
    };
    refused(
      await w.executor.execute({
        name: "email.mode.set",
        params: { mode: "off", agent: maras.id },
        ctx: w.ctx({ ports }),
        confirmation: deviceOk(w.phone.id),
      }),
    );
    expect(calls).toEqual([]);
    // The human's own agent by name still works.
    expect(
      done(
        await w.executor.execute({
          name: "email.mode.set",
          params: { mode: "read_only", agent: "Alice" },
          ctx: w.ctx(),
          confirmation: deviceOk(w.phone.id),
        }),
      ).sentence,
    ).toBe("Changed the email mode of Alice from Off to Read only. Undo.");
    await w.store.close();
  });

  it("device.revoke by name revokes at once and cannot be undone", async () => {
    const w = await world();
    const r = done(
      await w.executor.execute({
        name: "device.revoke",
        params: { device: "pixel 8" },
        ctx: w.ctx(),
        confirmation: deviceOk(w.desktop.id),
      }),
    );
    expect(r.sentence).toBe("Revoked the device Pixel 8; it must be paired again to reconnect.");
    expect(r.undoToken).toBeNull();
    expect((await w.store.device.mustGet(w.phone.id)).revoked).toBe(true);
    expect(
      refused(
        await w.executor.execute({
          name: "device.revoke",
          params: { device: "pixel 8" },
          ctx: w.ctx(),
        }),
      ).code,
    ).toBe("not_found");
    await w.store.close();
  });

  it("project.create makes the project active and undo archives it; project.switch back returns to the previous one", async () => {
    const w = await world();
    const r = done(
      await w.executor.execute({
        name: "project.create",
        params: { name: "Newsletter", goal: "weekly" },
        ctx: w.ctx(),
      }),
    );
    expect(r.sentence).toBe("Created the project Newsletter and made it the active project. Undo.");
    const created = await w.store.project.byName("Newsletter");
    expect((await w.store.human.mustGet(w.human.id)).notify_prefs[ACTIVE_PROJECT_KEY]).toBe(
      created?.id,
    );
    // The daemon's docs hook saw the new project (spec G.5: the standard doc set is scaffolded
    // for a project created by chat too), and a hook that fails never fails the creation.
    expect(w.ports.created).toEqual([created?.id]);
    w.ports.failProjectCreated = new Error("docs host down");
    const zine = done(
      await w.executor.execute({
        name: "project.create",
        params: { name: "Zine", goal: "monthly", switch: false },
        ctx: w.ctx(),
      }),
    );
    expect(zine.sentence).toBe("Created the project Zine. Undo.");
    expect(await w.store.project.byName("Zine")).toBeDefined();
    expect(w.ports.created).toEqual([created?.id]);
    w.ports.failProjectCreated = undefined;
    done(await w.executor.undo(r.changeLogId, w.ctx()));
    expect((await w.store.project.mustGet(created?.id as string)).status).toBe("archived");
    expect((await w.store.human.mustGet(w.human.id)).notify_prefs[ACTIVE_PROJECT_KEY]).toBe(
      w.pharma.id,
    );
    expect(
      refused(
        await w.executor.execute({
          name: "project.create",
          params: { name: "Game" },
          ctx: w.ctx(),
        }),
      ).reason,
      // W15-36: the dashboard's words for a name another project has.
    ).toBe('There is already a project called "Game". Pick another name.');

    done(
      await w.executor.execute({
        name: "project.switch",
        params: { project: "supplement" },
        ctx: w.ctx(),
      }),
    );
    const back = done(
      await w.executor.execute({
        name: "project.switch",
        params: { back: true },
        ctx: w.ctx({ activeProjectId: w.supplement.id }),
      }),
    );
    expect(back.sentence).toBe("Switched back to PharmaWatch. Undo.");
    expect((await w.store.human.mustGet(w.human.id)).notify_prefs[ACTIVE_PROJECT_KEY]).toBe(
      w.pharma.id,
    );
    expect(
      refused(
        await w.executor.execute({
          name: "project.switch",
          params: { project: "nowhere" },
          ctx: w.ctx(),
        }),
      ).code,
    ).toBe("not_found");
    await w.store.close();
  });
});

describe("summary.speak (spec A.6 readable aloud, L.6 TTS for summaries)", () => {
  it("spokenProjectSummary is one short plain-text string with every field of the screen", async () => {
    const w = await world();
    const p = await w.store.project.update(w.pharma.id, w.pharma.version, {
      summary_cache: {
        last_session: {
          id: "s-1",
          ended_at: "2026-10-20T06:00:00.000Z",
          summary: "Indexed the docs.",
          stop_reason: "completed",
        },
        next_steps: ["Review PR 12", "Plan the deploy", "Write the ADR", "A fourth step"],
        open_questions: 1,
      },
    });
    const spoken = spokenProjectSummary(p, 2_500_000);
    expect(spoken).toBe(
      "PharmaWatch. Goal: Watch pharma news. Stage: idea. Last session: Indexed the docs. Next: Review PR 12; Plan the deploy; Write the ADR. 1 open question. Spent $2.50.",
    );
    expect(spokenProjectSummary(w.game, 0)).toContain("No session yet.");
    expect(spokenProjectSummary(w.game, 0)).toContain("0 open questions.");
    await w.store.close();
  });

  it("is low risk, runs without a confirmation, speaks through the port and echoes the text", async () => {
    const w = await world();
    const spoken: Array<{ text: string; projectId: string; source: string }> = [];
    w.ports.speak = async (req) => {
      spoken.push({ text: req.text, projectId: req.projectId, source: req.source });
      return { spoken: true, id: "speak-1" };
    };
    const r = done(
      await w.executor.execute({
        name: "summary.speak",
        params: {},
        ctx: w.ctx({ source: "ui", wordsUsed: "read me the summary" }),
      }),
    );
    const text = spokenProjectSummary(w.pharma, 0);
    expect(spoken).toEqual([{ text, projectId: w.pharma.id, source: "ui" }]);
    expect(r.sentence).toBe(`Reading the summary of PharmaWatch aloud. ${text}`);
    expect(r.card).toMatchObject({
      command: "summary.speak",
      what: "the summary of PharmaWatch",
      newValue: "read aloud",
      impact: { risk: "low" },
      reversible: false,
      projectName: "PharmaWatch",
      usesActiveProject: true,
    });
    expect(r.undoToken).toBeNull();
    const [row] = await w.store.changeLog.list();
    expect(row).toMatchObject({ source: "ui", words_used: "read me the summary" });
    expect(row?.after).toMatchObject({
      project_id: w.pharma.id,
      spoken: true,
      speak_id: "speak-1",
    });
    // A named project, asked aloud by chat; the port says voice is unavailable: the summary
    // in text is the reply, with the reason in plain words (never the provider's internals).
    w.ports.speak = async () => ({
      spoken: false,
      reason: "no TTS provider available: kokoro: python3: import kokoro failed",
    });
    const named = done(
      await w.executor.execute({
        name: "summary.speak",
        params: { project: "the game" },
        ctx: w.ctx({ source: "chat", wordsUsed: "read me the summary of the game" }),
      }),
    );
    expect(named.sentence).toBe(
      "I cannot read it aloud: voice is not set up (Settings → Voice). Here it is:\nGame: no tasks yet.\nNo session yet.",
    );
    expect(named.sentence).not.toMatch(/python|kokoro|provider/i);
    expect(named.card.usesActiveProject).toBe(false);
    await w.store.close();
  });

  it("in a voice session the text itself is the sentence (the loop speaks it); without a port the text is the reply", async () => {
    const w = await world();
    let called = 0;
    w.ports.speak = async () => {
      called++;
      return { spoken: true, id: "x" };
    };
    const voice = done(
      await w.executor.execute({
        name: "summary.speak",
        params: {},
        ctx: w.ctx({ source: "voice", wordsUsed: "read me the summary" }),
      }),
    );
    expect(voice.sentence).toBe(spokenProjectSummary(w.pharma, 0));
    expect(called).toBe(0);
    delete w.ports.speak;
    const plain = done(
      await w.executor.execute({
        name: "summary.speak",
        params: {},
        ctx: w.ctx({ wordsUsed: "read me the summary" }),
      }),
    );
    expect(plain.sentence).toBe(
      "I cannot read it aloud: voice is not set up (Settings → Voice). Here it is:\nPharmaWatch: no tasks yet.\nNo session yet.",
    );
    // Typed "summary" (design §3.9): the summary in text, no attempt to speak, no voice error.
    w.ports.speak = async () => {
      called++;
      return { spoken: true, id: "y" };
    };
    const typed = done(
      await w.executor.execute({
        name: "summary.speak",
        params: {},
        ctx: w.ctx({ wordsUsed: "summary" }),
      }),
    );
    expect(called).toBe(0);
    expect(typed.sentence).toBe("PharmaWatch: no tasks yet.\nNo session yet.");
    expect(
      refused(
        await w.executor.execute({
          name: "summary.speak",
          params: { project: "nowhere" },
          ctx: w.ctx(),
        }),
      ).code,
    ).toBe("not_found");
    await w.store.close();
  });

  it("refuses another human's project on a shared state, as the daemon's speak route does", async () => {
    const w = await world();
    let called = 0;
    w.ports.speak = async () => {
      called++;
      return { spoken: true, id: "x" };
    };
    const theirs = await w.store.project.insert({
      name: "Mara's Lab",
      goal: "Hers",
      autonomy_level: 2,
      settings: { members: ["agent-of-mara"] },
      author_human: w.other.id,
    });
    for (const params of [{ project: theirs.id }, { project: "Mara's Lab" }]) {
      const r = refused(
        await w.executor.execute({ name: "summary.speak", params, ctx: w.ctx({ source: "chat" }) }),
      );
      expect(r.code).toBe("not_found");
      expect(r.reason).toContain("is not yours");
    }
    // The active project pointing at it is refused too, and nothing of it was read or spoken.
    const active = refused(
      await w.executor.execute({
        name: "summary.speak",
        params: {},
        ctx: w.ctx({ activeProjectId: theirs.id }),
      }),
    );
    expect(active.code).toBe("not_found");
    expect(called).toBe(0);
    // Shared with this human: allowed.
    const shared = await w.store.project.update(theirs.id, theirs.version, {
      settings: { members: ["agent-of-mara"], shared_with: [w.human.id] },
    });
    done(
      await w.executor.execute({
        name: "summary.speak",
        params: { project: shared.id },
        ctx: w.ctx({ source: "chat", wordsUsed: "read me its summary" }),
      }),
    );
    expect(called).toBe(1);
    await w.store.close();
  });

  it("voice_alerts is a low-risk global setting written to notify_prefs", async () => {
    const w = await world();
    expect(SETTING_SPECS.voice_alerts).toMatchObject({ scope: "global", risk: "low" });
    const r = done(
      await w.executor.execute({
        name: "settings.set",
        params: { key: "voice_alerts", value: true },
        ctx: w.ctx(),
      }),
    );
    // W15B-16 (w15-words): a yes/no setting reads "on" or "off", never true, false or unset.
    expect(r.sentence).toBe("Set voice alerts from off to on. Undo.");
    expect((await w.store.human.mustGet(w.human.id)).notify_prefs.voice_alerts).toBe(true);
    expect(
      refused(
        await w.executor.execute({
          name: "settings.set",
          params: { key: "voice_alerts", value: "yes" },
          ctx: w.ctx(),
        }),
      ).code,
    ).toBe("validation");
    await w.store.close();
  });
});

describe("d1109-chat-depth, run C: chat_ask_above", () => {
  it("defaults to $0.10; a lower amount and 0 act at once with one Undo; a higher one is read back; a negative one is refused in words; its definition line", async () => {
    const w = await world();
    expect(SETTING_SPECS.chat_ask_above).toMatchObject({ scope: "global", risk: "medium" });
    const lower = done(
      await w.executor.execute({
        name: "settings.set",
        params: { key: "chat_ask_above", value: 0.05 },
        ctx: w.ctx(),
      }),
    );
    expect(lower.sentence).toBe(
      // fixup-d1109-chat-depth: the amount in dollars, not "asks first above" twice in one sentence.
      "Set the amount above which chat asks first from $0.10 to $0.05. Undo.",
    );
    expect((await w.store.human.mustGet(w.human.id)).notify_prefs.chat_ask_above).toBe(0.05);
    const zero = done(
      await w.executor.execute({
        name: "settings.set",
        params: { key: "chat_ask_above", value: 0 },
        ctx: w.ctx(),
      }),
    );
    expect(zero.sentence).toBe(
      // l4-chat-depth (L4-chat-211): the meaning of 0 after the amounts, never inside a value.
      "Set the amount above which chat asks first from $0.05 to $0.00: chat asks before every longer answer. Undo.",
    );
    const higher = await w.executor.execute({
      name: "settings.set",
      params: { key: "chat_ask_above", value: 1 },
      ctx: w.ctx(),
    });
    expect(higher.status).toBe("pending");
    expect((higher as { readback?: string }).readback).toContain(
      "Set the amount above which chat asks first to $1.00?",
    );
    expect((await w.store.human.mustGet(w.human.id)).notify_prefs.chat_ask_above).toBe(0);
    const negative = refused(
      await w.executor.execute({
        name: "settings.set",
        params: { key: "chat_ask_above", value: -1 },
        ctx: w.ctx(),
      }),
    );
    expect(negative.reason).toBe(
      "The amount is in dollars, 0 or more: 0 makes chat ask before every longer answer.",
    );
    expect(settingDefinitionLine(SETTING_SPECS.chat_ask_above as never)).toBe(
      "- chat_ask_above (for the person): The amount in dollars above which one chat answer asks first before it thinks longer (a stronger model always asks first). 0: chat asks before every longer answer. Unset: $0.10. Value: number. For example 0.1 or 0.",
    );
    await w.store.close();
  });

  // A01 (W8j-lce-budgetround, never cut: money; ADR 0008's amendment of 2026-12-09): an amount
  // with more than two decimals names no cent. Before, $0.015 was kept and its sentence
  // said "to $0.01" while chat went on without asking up to $0.015.
  it("A01: $0.015 and 0.008 are refused in one sentence and nothing is kept; $0.01 is taken", async () => {
    const w = await world();
    for (const value of [0.015, 0.008]) {
      const off = refused(
        await w.executor.execute({
          name: "settings.set",
          params: { key: "chat_ask_above", value },
          ctx: w.ctx(),
        }),
      );
      expect(off.reason).toBe("A dollar amount has at most two decimals, like 0.01 or 0.02.");
      expect((await w.store.human.mustGet(w.human.id)).notify_prefs.chat_ask_above).toBe(undefined);
    }
    const cent = done(
      await w.executor.execute({
        name: "settings.set",
        params: { key: "chat_ask_above", value: 0.01 },
        ctx: w.ctx(),
      }),
    );
    expect(cent.sentence).toBe(
      "Set the amount above which chat asks first from $0.10 to $0.01. Undo.",
    );
    expect((await w.store.human.mustGet(w.human.id)).notify_prefs.chat_ask_above).toBe(0.01);
    await w.store.close();
  });
});

// l4-chat-depth (L4-chat-211, live check 4): the Changes row read "from $0.00, so chat asks
// before every longer answer to $0.10": the setting's meaning sat inside its value.
describe("l4-chat-depth, run L4: chat_ask_above keeps its value and its meaning apart (L4-chat-211)", () => {
  it("0, then 0.10 with its yes: the result sentence and the change-log row read the amounts alone; 0 says what it means after them", async () => {
    const w = await world();
    const zero = done(
      await w.executor.execute({
        name: "settings.set",
        params: { key: "chat_ask_above", value: 0 },
        ctx: w.ctx(),
      }),
    );
    expect(zero.sentence).toBe(
      "Set the amount above which chat asks first from $0.10 to $0.00: chat asks before every longer answer. Undo.",
    );
    const asked = await w.executor.execute({
      name: "settings.set",
      params: { key: "chat_ask_above", value: 0.1 },
      ctx: w.ctx(),
    });
    expect(asked.status).toBe("pending");
    expect((asked as { readback?: string }).readback).toContain(
      "Set the amount above which chat asks first to $0.10?",
    );
    const pendingId = asked.status === "pending" ? asked.pendingId : "";
    const yes = done(
      await w.executor.confirmByText(pendingId, "yes", { kind: "human", id: w.human.id }),
    );
    expect(yes.sentence).toBe(
      "Set the amount above which chat asks first from $0.00 to $0.10. Undo.",
    );
    const row = await w.store.changeLog.mustGet(yes.changeLogId);
    expect(row.sentence).toBe(
      "Set the amount above which chat asks first from $0.00 to $0.10. Undo.",
    );
    await w.store.close();
  });
});

describe("w8-start-money, wave 8: the start sentences say 'A session of X' (L4i-left-35)", () => {
  it("a start that waits behind the running session or for the end of quiet hours says 'A session of PharmaWatch ...'", async () => {
    const w = await world();
    const said: string[] = [];
    for (const outcome of ["queued", "deferred"] as const) {
      w.ports.startSession = async (req) => {
        w.ports.starts.push(req);
        return { sessionId: undefined, startId: `start-${outcome}`, outcome };
      };
      const asked = await w.executor.execute({
        name: "session.start",
        params: { budgetUsd: 1 },
        ctx: w.ctx(),
      });
      const r = await w.executor.confirmByText((asked as { pendingId: string }).pendingId, "yes", {
        kind: "human",
        id: w.human.id,
      });
      said.push(String((r as { sentence?: string }).sentence));
    }
    expect(said).toEqual([
      "A session of PharmaWatch starts after the one running now (up to $1.00).",
      "A session of PharmaWatch starts when your quiet hours end (up to $1.00).",
    ]);
    await w.store.close();
  });
});

/**
 * A01 fixup1 (SK-hv-17, W8j-lce-leftcent, never cut: money; ADR 0128): the summary read aloud says
 * the amount the project's ledger booked, to the nearest cent, as every screen says it. 42 calls at
 * list price (2 micro-dollars a token in, 10 out) come to $4.487952.
 */
describe("A01 fixup1: summary.speak says the amount booked, to the nearest cent", () => {
  it("a long history booked at $4.487952 says Spent $4.49", async () => {
    const w = await world();
    for (let i = 0; i < 42; i++) {
      const tokensIn = 18_000 + i * 731;
      const tokensOut = 2_100 + i * 97;
      await w.store.costLedger.record({
        human_id: w.human.id,
        project_id: w.pharma.id,
        kind: "api",
        usd_micro: tokensIn * 2 + tokensOut * 10,
        model: "claude-sonnet-5-5",
        tokens_in: tokensIn,
        tokens_out: tokensOut,
      });
    }
    const booked = await w.store.costLedger.sum({ projectId: w.pharma.id });
    expect(booked).toMatchObject({ usd_micro: 4_487_952 });
    const r = done(
      await w.executor.execute({
        name: "summary.speak",
        params: {},
        ctx: w.ctx({ source: "voice", wordsUsed: "read me the summary" }),
      }),
    );
    expect(r.sentence).toContain("Spent $4.49.");
    // The rounding on its own, down and up.
    expect(spokenProjectSummary(w.pharma, 4_984_999)).toContain("Spent $4.98.");
    expect(spokenProjectSummary(w.pharma, 4_986_712)).toContain("Spent $4.99.");
    await w.store.close();
  });
});
