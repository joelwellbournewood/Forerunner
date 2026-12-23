import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { email as agentEmail } from "@forerunner/capabilities";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import { type HumanRow, type JsonObject, openStore, type StateStore } from "@forerunner/state";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { requestWords } from "../src/daemon/request-words.ts";
import { francsToDollars } from "../src/setup/francs-to-dollars.ts";
import { configPath, type SetupConfig } from "../src/setup/wizard.ts";
import { waitingOf } from "../src/wiring/billing-pick.ts";

/**
 * ADR 0128, point 4 (the owner's decision D9): limits an earlier version kept in Swiss francs become
 * dollars once, and the Inbox says what each one is now. The rows are written here as that version
 * wrote them: the franc figure beside the dollars it was worth at 0.80. A real daemon started on
 * such a store, twice: apps/ui/test/real-daemon-dollars.test.ts.
 */
describe("limits set in francs become dollars once (ADR 0128)", () => {
  let store: StateStore;
  let human: HumanRow;
  let agentId = "";
  let dir = "";

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), "fr-dollars-"));
    store = await openStore({
      url: "sqlite::memory:",
      clock: new SimulatedClock("2026-12-22T09:00:00Z"),
    });
    human = await store.human.insert({
      name: "Robin",
      email: "robin@example.test",
      timezone: "Europe/Zurich",
      notify_prefs: {},
      default_autonomy: 2,
      monthly_cap_usd_micro: 150_000_000,
      locale: "en",
    });
    agentId = (
      await store.agent.insert({
        name: "Agent",
        owner_human_id: human.id,
        model_config: {},
        memory_location: "local",
        status: "active",
        kind: "principal",
      })
    ).id;
  });
  afterEach(async () => {
    await store.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const run = (env: Record<string, string> = {}, config: SetupConfig | null = null) =>
    francsToDollars({ store, human, agentId, config, dirs: null, env });
  const notices = () => store.humanRequest.list({ kind: "info" }, { limit: 50 });
  const items = async () => {
    const [card] = await notices();
    return card ? requestWords(card).lists?.[0]?.items : null;
  };
  async function monthly(francs: number, more: JsonObject = {}): Promise<void> {
    await store.human.patch(human.id, {
      monthly_cap_usd_micro: Math.round((francs * 1_000_000) / 0.8),
    });
    // As that version wrote it: this one takes the franc figure away when it writes the cap.
    human = await store.human.patch(human.id, {
      notify_prefs: { monthly_cap_chf_micro: francs * 1_000_000, ...more },
    });
  }
  async function project(name: string, settings: JsonObject, francs = 0) {
    const p = await store.project.insert({
      name,
      goal: "A site",
      repos: [],
      stage: "building",
      status: "active",
      budget_usd_micro: Math.round((francs * 1_000_000) / 0.8),
      autonomy_level: 2,
      summary_cache: {},
      data_assets: [],
      settings,
    } as never);
    await store.db.query(`UPDATE "project" SET "budget_chf_micro" = ? WHERE "id" = ?`, [
      francs * 1_000_000,
      p.id,
    ]);
    return p;
  }

  it("an install of release 1.0.4 that never set its cap: CHF 150.00 is $150.00, and $188.00 set since stays", async () => {
    // That release kept its default as whole dollars at 0.80 alone, and its sessions in dollars;
    // migration 0013 gives them their francs as this version opens the store.
    human = await store.human.patch(human.id, { monthly_cap_usd_micro: 188_000_000 });
    const session = await store.session.insert({
      agent_id: agentId,
      project_id: null,
      status: "completed",
      trigger: "manual",
      budget_cap_usd_micro: 6_250_000,
      spent_usd_micro: 3_000_000,
      handoff: {},
      runner: "pc",
    } as never);
    await store.db.query(`UPDATE "session" SET "budget_cap_chf_micro" = 5000000`, []);
    expect((await run()).human.monthly_cap_usd_micro).toBe(150_000_000);
    expect(await items()).toEqual(["Monthly spending cap: CHF 150.00 is now $150.00"]);
    expect((await store.session.mustGet(session.id)).budget_cap_usd_micro).toBe(6_250_000);

    human = await store.human.patch(human.id, { monthly_cap_usd_micro: 188_000_000 });
    expect((await run()).human.monthly_cap_usd_micro).toBe(188_000_000);
    expect(await notices()).toHaveLength(1);
  });

  it("a monthly limit of CHF 120.00 is $150.00, said once in the Inbox, and a second start changes nothing", async () => {
    await monthly(120, { monthly_cap_default_usd_micro: 187_500_000, voice: true });
    const first = await run();
    expect(first.human.monthly_cap_usd_micro).toBe(150_000_000);
    expect(first.human.notify_prefs).toEqual({ voice: true });
    const [card] = await notices();
    if (!card) throw new Error("no notice");
    const words = requestWords(card);
    expect(words.title).toBe("Forerunner now counts in US dollars");
    expect(words.body).toBe(
      "Your limits were converted once, at CHF 0.80 for one dollar; a limit still at the figure the app came with keeps that number in dollars. You can change each one in Settings.",
    );
    expect(words.lists).toEqual([
      { label: "Your limits", items: ["Monthly spending cap: CHF 120.00 is now $150.00"] },
    ]);
    expect(words.choices.map((c) => c.label)).toEqual(["Got it"]);
    expect(words.reply).toBe("none");

    human = first.human;
    const second = await run();
    expect(second.human).toEqual(first.human);
    expect(await notices()).toHaveLength(1);
  });

  it("limits still at the figures the app came with keep their numbers", async () => {
    await monthly(150, { chat_ask_above: 0.1, calibration: { enabled: true, budget_chf: 8 } });
    const p = await project("Site", {
      session_cap_chf_micro: 5_000_000,
      session_cap_usd_micro: 6_250_000,
      handover: { enabled: true, budget_chf: 4, budget_usd: 5 },
    });
    const r = await run();
    expect(r.human.monthly_cap_usd_micro).toBe(150_000_000);
    expect(r.human.notify_prefs).toEqual({
      chat_ask_above: 0.1,
      calibration: { enabled: true, budget_usd: 8 },
    });
    expect((await store.project.mustGet(p.id)).settings).toEqual({
      session_cap_usd_micro: 5_000_000,
      handover: { enabled: true, budget_usd: 4 },
    });
    expect(await items()).toEqual([
      "Monthly spending cap: CHF 150.00 is now $150.00",
      "Chat asks first above: CHF 0.10 is now $0.10",
      "Monthly critic calibration, at most: CHF 8.00 is now $8.00",
      '"Site", budget per session: CHF 5.00 is now $5.00',
      '"Site", monthly handover test, at most: CHF 4.00 is now $4.00',
    ]);
  });

  it("a project's budgets, its tasks' and a raise for a day: francs over the rate, to the nearest cent", async () => {
    const p = await project(
      "Site",
      {
        budget_chf_micro: 40_000_000,
        session_cap_chf_micro: 7_770_000,
        session_cap_usd_micro: 9_712_500,
        session_budget_override: {
          cap_usd_micro: 14_285_714,
          cap_chf_micro: 10_000_000,
          rate_chf_per_usd: 0.7,
          expires_at: "2026-12-23T09:00:00.000Z",
        },
      },
      40,
    );
    const task = await store.task.insert({
      project_id: p.id,
      title: "Create index.html",
      outcome: "A page",
      acceptance_criteria: [],
      status: "ready",
      priority: 1,
      risk_tier: 1,
      budget_usd_micro: 1_875_000,
      depends_on: [],
    } as never);
    await store.db.query(`UPDATE "task" SET "budget_chf_micro" = 1500000 WHERE "id" = ?`, [
      task.id,
    ]);
    const finished = await store.task.insert({
      project_id: p.id,
      title: "Old page",
      outcome: "A page",
      acceptance_criteria: [],
      status: "done",
      priority: 1,
      risk_tier: 1,
      budget_usd_micro: 1_875_000,
      depends_on: [],
    } as never);
    await store.db.query(`UPDATE "task" SET "budget_chf_micro" = 1500000 WHERE "id" = ?`, [
      finished.id,
    ]);
    await run();
    const after = await store.project.mustGet(p.id);
    expect(after.budget_usd_micro).toBe(50_000_000);
    expect(after.settings).toEqual({
      // CHF 7.77 / 0.80 = $9.7125.
      session_cap_usd_micro: 9_710_000,
      // At its own rate: CHF 10.00 / 0.70 = $14.2857.
      session_budget_override: {
        cap_usd_micro: 14_290_000,
        expires_at: "2026-12-23T09:00:00.000Z",
      },
    });
    // CHF 1.50 / 0.80 = $1.875, a half cent: up.
    expect((await store.task.mustGet(task.id)).budget_usd_micro).toBe(1_880_000);
    expect(await items()).toEqual([
      '"Site", project budget: CHF 40.00 is now $50.00',
      '"Site", budget per session: CHF 7.77 is now $9.71',
      '"Site", budget per session for a time: CHF 10.00 is now $14.29',
      'Task "Create index.html": CHF 1.50 is now $1.88',
      "1 budget of a finished task, converted the same way",
    ]);
  });

  it("the rate is the setting's, else the one the spend was last booked at, else 0.80", async () => {
    const booked = await store.costLedger.insert({
      kind: "api",
      occurred_at: "2026-12-20T09:00:00.000Z",
      human_id: human.id,
      billing_source_id: "b1",
      model: "a-model",
      usd_micro: 1_000,
    } as never);
    await store.db.query(`UPDATE "cost_ledger" SET "rate_chf_per_usd" = 0.96 WHERE "id" = ?`, [
      booked.id,
    ]);
    await monthly(120);
    await run();
    expect((await store.human.mustGet(human.id)).monthly_cap_usd_micro).toBe(125_000_000);

    await monthly(120);
    await store.db.query(`DELETE FROM "human_request"`);
    await run({ FORERUNNER_CHF_PER_USD: "0,75" });
    expect((await store.human.mustGet(human.id)).monthly_cap_usd_micro).toBe(160_000_000);
    expect(requestWords((await notices())[0] as never).body).toContain(
      "at CHF 0.75 for one dollar",
    );
  });

  it("a session keeps the dollars it ran with; one with francs only gets its dollars", async () => {
    const p = await project("Site", {});
    const insert = (usd: number) =>
      store.session.insert({
        project_id: p.id,
        agent_id: agentId,
        status: "completed",
        trigger: "manual",
        budget_cap_usd_micro: usd,
        spent_usd_micro: 0,
        handoff: {},
        runner: "pc",
      } as never);
    const ran = await insert(6_250_000);
    const bare = await insert(0);
    await store.db.query(`UPDATE "session" SET "budget_cap_chf_micro" = 5000000`);
    await run();
    expect((await store.session.mustGet(ran.id)).budget_cap_usd_micro).toBe(6_250_000);
    expect((await store.session.mustGet(bare.id)).budget_cap_usd_micro).toBe(6_250_000);
    const left = await store.db.query(
      `SELECT COUNT(*) AS "n" FROM "session" WHERE "budget_cap_chf_micro" > 0`,
    );
    expect(Number(left[0]?.n)).toBe(0);
    // Nothing a person can change changed: nothing to tell.
    expect(await notices()).toHaveLength(0);
  });

  it("the allowance, a key's monthly limit, a start kept for a reset, and an email's most", async () => {
    await monthly(150);
    const plan = await store.billingSource.insert({
      human_id: human.id,
      kind: "subscription",
      label: "Claude subscription",
      credential_ref: "anthropic_oauth",
      limits: {
        planShareCap: 0.5,
        planUsdMicro: 200_000_000,
        planChfMicro: 160_000_000,
        waiting: [
          {
            projectId: "p1",
            agentId,
            since: "2026-12-20T09:00:00.000Z",
            kept: { by: "person", budgetChfMicro: 4_000_000, at: "2026-12-20T09:00:00.000Z" },
          },
        ],
      },
      enabled: true,
      priority: 1,
    } as never);
    const key = await store.billingSource.insert({
      human_id: human.id,
      kind: "api_key",
      label: "Anthropic API key",
      credential_ref: "anthropic",
      limits: { monthlyUsdMicro: 25_000_000, monthlyChfMicro: 20_000_000 },
      enabled: true,
      priority: 2,
    } as never);
    const mail = await store.extension.insert({
      kind: agentEmail.EMAIL_EXTENSION_KIND,
      name: agentEmail.emailExtensionName(agentId),
      config: { mode: "off", commands: { enabled: false, perEmailCapChfMicro: 8_000_000 } },
      enabled: true,
    } as never);
    await run();
    const limits = (await store.billingSource.mustGet(plan.id)).limits as Record<string, unknown>;
    expect(limits).toMatchObject({ planShareCap: 0.5, planUsdMicro: 200_000_000 });
    expect(limits).not.toHaveProperty("planChfMicro");
    expect(waitingOf(limits)[0]?.kept).toEqual({
      by: "person",
      budgetUsdMicro: 5_000_000,
      at: "2026-12-20T09:00:00.000Z",
    });
    expect((await store.billingSource.mustGet(key.id)).limits).toEqual({
      monthlyUsdMicro: 25_000_000,
    });
    expect((await store.extension.mustGet(mail.id)).config).toEqual({
      mode: "off",
      commands: { enabled: false, perEmailCapUsdMicro: 10_000_000 },
    });
    expect(await items()).toEqual([
      "Monthly spending cap: CHF 150.00 is now $150.00",
      "Claude subscription allowance a month: CHF 160.00 is now $200.00",
      "Anthropic API key, at most a month: CHF 20.00 is now $25.00",
      "Work from one email, at most: CHF 8.00 is now $10.00",
    ]);
  });

  it("config.json's allowance is written in dollars, the rest of the file kept, and told once", async () => {
    const dirs = appDirs({ env: { FORERUNNER_HOME: dir } });
    mkdirSync(dirs.config, { recursive: true });
    const config = {
      profile: "default",
      timezone: "Europe/Zurich",
      subscription: { planUsdMonthly: 200, planChfMonthly: 160 },
    } as unknown as SetupConfig;
    writeFileSync(configPath(dirs), JSON.stringify(config));
    const start = (c: SetupConfig) =>
      francsToDollars({ store, human, agentId, config: c, dirs, env: {} });
    const r = await start(config);
    expect(r.config?.subscription).toEqual({ planUsdMonthly: 200 });
    const written = JSON.parse(readFileSync(configPath(dirs), "utf8"));
    expect(written).toEqual({
      profile: "default",
      timezone: "Europe/Zurich",
      subscription: { planUsdMonthly: 200 },
    });
    await start(written);
    // A file the app could not write reads francs again at the next start: converted, not told again.
    expect((await start(config)).config?.subscription).toEqual({ planUsdMonthly: 200 });
    expect(await notices()).toHaveLength(1);
    expect(await items()).toEqual([
      "Claude subscription allowance a month: CHF 160.00 is now $200.00",
    ]);
  });

  it("an install in dollars from its first start is left as it is, with no notice", async () => {
    human = await store.human.patch(human.id, {
      monthly_cap_usd_micro: 80_000_000,
      notify_prefs: { chat_ask_above: 0.25, calibration: { enabled: true, budget_usd: 6 } },
    });
    await store.project.insert({
      name: "Site",
      goal: "A site",
      repos: [],
      stage: "building",
      status: "active",
      budget_usd_micro: 12_340_000,
      autonomy_level: 2,
      summary_cache: {},
      data_assets: [],
      settings: { session_cap_usd_micro: 3_000_000 },
    } as never);
    const before = await store.project.list({}, { limit: 5 });
    const r = await run();
    expect(r.human).toEqual(human);
    expect(await store.project.list({}, { limit: 5 })).toEqual(before);
    expect(await notices()).toHaveLength(0);
  });

  const cardRow = (more: JsonObject) =>
    store.humanRequest.insert({
      human_id: human.id,
      project_id: null,
      task_id: null,
      session_id: null,
      kind: "approval",
      steps: [],
      options: ["yes", "no"],
      blocking: false,
      risk: "medium",
      ...more,
      author_agent: agentId,
    } as never);
  const changeRow = (more: JsonObject) =>
    store.changeLog.insert({
      human_id: human.id,
      agent_id: agentId,
      words_used: "",
      scope: "project",
      project_id: null,
      undo_state: "undoable",
      source: "ui",
      ...more,
    } as never);

  it("a paused task's card says dollars, and its title keeps the task's own words", async () => {
    await monthly(120);
    const card = (status: string) =>
      cardRow({
        why: '"Price CHF 49 on the page" paused at its budget of CHF 0.40.',
        options: ["Continue (CHF 0.40 more)", "Cancel task"],
        status,
        change_card: {
          key: "task:budget_stop",
          title: '"Price CHF 49 on the page" paused at its budget of CHF 0.40',
          task_title: "Price CHF 49 on the page",
          cap_usd_micro: 454_545,
          continue_usd_micro: 454_545,
          chf_per_usd: 0.88,
        },
      });
    const open = await card("open");
    const answered = await card("answered");
    await run();
    const now = await store.humanRequest.mustGet(open.id);
    expect(now.why).toBe('"Price CHF 49 on the page" paused at its budget of $0.45.');
    expect(now.options).toEqual(["Continue ($0.45 more)", "Cancel task"]);
    expect(now.change_card).toEqual({
      key: "task:budget_stop",
      title: '"Price CHF 49 on the page" paused at its budget of $0.45',
      task_title: "Price CHF 49 on the page",
      cap_usd_micro: 450_000,
      // What Continue adds is what its button says.
      continue_usd_micro: 450_000,
    });
    expect((await store.humanRequest.mustGet(answered.id)).why).toBe(answered.why);
  });

  it("a question about an amount in francs that waits for a yes is taken back, and the notice says so", async () => {
    await monthly(150);
    const asked = await cardRow({
      why: "the monthly cap",
      change_card: {
        command: "budget.set",
        email_token: "FR-1",
        oldValue: "CHF 150.00",
        newValue: "CHF 120.00",
        impact: { costChfMicro: -30_000_000 },
        ask: "Lower the monthly cap to CHF 120.00?",
        calls: [{ name: "budget.set", params: { scope: "month", amountChf: 120 } }],
      },
    });
    const undo = await cardRow({
      why: "take back",
      change_card: {
        command: "undo",
        email_token: "FR-2",
        oldValue: "CHF 150.00",
        newValue: "CHF 200.00",
        undo_of: "x",
        ask: "Put the monthly cap back to CHF 200.00?",
      },
    });
    const other = await cardRow({
      why: "a new task",
      change_card: {
        command: "task.create",
        email_token: "FR-3",
        impact: { costChfMicro: 0 },
        ask: 'Add "Say CHF 49 a month" to Site?',
        calls: [{ name: "task.create", params: { outcome: "The page says CHF 49 a month" } }],
      },
    });
    await run();
    expect((await store.humanRequest.mustGet(asked.id)).status).toBe("withdrawn");
    expect((await store.humanRequest.mustGet(undo.id)).status).toBe("withdrawn");
    const kept = await store.humanRequest.mustGet(other.id);
    expect(kept.status).toBe("open");
    expect(kept.change_card).toMatchObject({
      ask: 'Add "Say CHF 49 a month" to Site?',
      calls: [{ name: "task.create", params: { outcome: "The page says CHF 49 a month" } }],
    });
    expect((await items())?.slice(1)).toEqual([
      'Taken back, because it waited for your yes in francs: "Lower the monthly cap to CHF 120.00?" Ask it again in dollars.',
      'Taken back, because it waited for your yes in francs: "Put the monthly cap back to CHF 200.00?" Ask it again in dollars.',
    ]);
  });

  it("a session's result names the limit it paused at in dollars, and the person's own prices as they are", async () => {
    await monthly(120);
    const session = await store.session.insert({
      agent_id: agentId,
      project_id: null,
      status: "completed",
      trigger: "manual",
      budget_cap_usd_micro: 6_250_000,
      spent_usd_micro: 100_000,
      summary:
        '"Write that a year costs CHF 49" paused before its budget of CHF 0.10 ran out: continue or cancel it in the Inbox.\nDid 1 task: "Price list".\nCHF 0.08.',
      handoff: {
        outcome: {
          paused: [
            { id: "t", title: "Write that a year costs CHF 49", limit: "its budget of CHF 0.10" },
            { id: "u", title: "Page", limit: "this month's cap of CHF 150.00" },
          ],
          spentChfMicro: 80_000,
        },
      },
      runner: "pc",
    } as never);
    await run();
    const now = await store.session.mustGet(session.id);
    expect(now.summary).toBe(
      '"Write that a year costs CHF 49" paused before its budget of $0.13 ran out: continue or cancel it in the Inbox.\nDid 1 task: "Price list".\n$0.10.',
    );
    expect(now.handoff).toEqual({
      outcome: {
        paused: [
          { id: "t", title: "Write that a year costs CHF 49", limit: "its budget of $0.13" },
          { id: "u", title: "Page", limit: "this month's cap of $150.00" },
        ],
        spentUsdMicro: 100_000,
      },
    });
  });

  it("a change with its Undo has its amounts in dollars, as the limits were converted", async () => {
    await monthly(120);
    const task = await changeRow({
      commands: [{ name: "task.update", params: { budget_chf_micro: 2_000_000 } }],
      before: { fields: { budget_usd_micro: 1, budget_chf_micro: 1_000_000 } },
      // A budget from an estimate: no whole centimes, so the task's own became whole cents.
      after: { fields: { budget_usd_micro: 2, budget_chf_micro: 987_654 } },
      sentence: 'Changed "Page": budget to CHF 2.00, outcome to "Basic CHF 49, Pro CHF 99".',
    });
    // Release 1.0.4 had no franc figure for a limit nobody had set yet, and wrote null beside it.
    const cap = await changeRow({
      commands: [{ name: "budget.set", params: { scope: "month", amountChf: 200 } }],
      before: { scope: "month", monthly_cap_usd_micro: 188_000_000, monthly_cap_chf_micro: null },
      after: {
        scope: "month",
        monthly_cap_usd_micro: 250_000_000,
        monthly_cap_chf_micro: 200_000_000,
      },
      scope: "global",
      sentence: "Raised the monthly cap from CHF 150.00 to CHF 200.00. Undo.",
    });
    const words = await changeRow({
      commands: [{ name: "note.add", params: { text: "They pay CHF 1,200.00" } }],
      before: {},
      after: { text: "They pay CHF 1,200.00" },
      sentence: "Noted for the next session: They pay CHF 1,200.00",
    });
    await run();
    const now = await store.changeLog.mustGet(task.id);
    expect(now.before).toEqual({ fields: { budget_usd_micro: 1_250_000 } });
    expect(now.after).toEqual({ fields: { budget_usd_micro: 1_230_000 } });
    expect(now.sentence).toBe(
      'Changed "Page": budget to $2.50, outcome to "Basic CHF 49, Pro CHF 99".',
    );
    const capNow = await store.changeLog.mustGet(cap.id);
    expect(capNow.before).toEqual({ scope: "month", monthly_cap_usd_micro: 188_000_000 });
    expect(capNow.sentence).toBe("Raised the monthly cap from $150.00 to $250.00. Undo.");
    expect(await store.changeLog.mustGet(words.id)).toMatchObject({
      after: words.after,
      sentence: words.sentence,
    });
  });

  it("the person's own texts keep their prices: a mail that waits for a yes, a brief, a result", async () => {
    await monthly(120);
    const mail = { to: "client@example.test", body: "Our price is CHF 1,200.00, CHF 49 a month." };
    const asked = await cardRow({
      why: "Send an email to client@example.test?",
      change_card: { payload: { draft: mail }, costChfMicro: 0 },
    });
    const site = await project("Site", {});
    const outcome = { done: [{ title: "Prices, CHF 49" }], spentChfMicro: 17_498 };
    const summary = 'Did 1 task: "Prices, CHF 49". Basic costs CHF 49.00.\nNothing left. CHF 0.01.';
    await store.project.patch(site.id, {
      summary_cache: {
        brief: "Our plans cost CHF 49 and CHF 99.",
        last_session: { summary, outcome },
      },
    });
    await run();
    expect((await store.humanRequest.mustGet(asked.id)).change_card).toMatchObject({
      payload: { draft: mail },
    });
    expect((await store.project.mustGet(site.id)).summary_cache).toEqual({
      brief: "Our plans cost CHF 49 and CHF 99.",
      last_session: {
        summary: 'Did 1 task: "Prices, CHF 49". Basic costs CHF 49.00.\nNothing left. $0.02.',
        outcome: { done: [{ title: "Prices, CHF 49" }], spentUsdMicro: 21_873 },
      },
    });
  });

  it("config.json that could not be written is converted again and not told again", async () => {
    await monthly(120);
    const config = { subscription: { planChfMonthly: 160 } } as unknown as SetupConfig;
    await run({}, config);
    human = await store.human.mustGet(human.id);
    await run({}, config);
    expect(await notices()).toHaveLength(1);
  });
});
