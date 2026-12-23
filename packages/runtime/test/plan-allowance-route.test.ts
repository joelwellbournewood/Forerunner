import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, describe, expect, it } from "vitest";
import type { QueryLike } from "../src/agent/sdk.ts";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { createDaemonApp } from "../src/daemon/server.ts";
import type { PlanAllowanceView } from "../src/setup/types.ts";
import { configPath, runSetup, SECRET_NAMES, type SetupConfig } from "../src/setup/wizard.ts";

/**
 * U-052: the Claude subscription's allowance was fixed at the default on an installed
 * app (only `fr setup --plan-usd-monthly`, an environment variable or a hand-edited config.json
 * could change it), so a Max subscriber's tasks stopped early. Settings now has a field: the
 * person enters dollars a month, the daemon stores them where the runtime reads them (config.json
 * and the subscription billing row), in force at once and after a restart.
 */
const REGISTRY = join(process.cwd(), "evals", "registry");
const OAUTH = ["sk-ant-oat01-", "allowance", "0".repeat(40)].join(""); // not-a-secret
const noSdk: QueryLike = () => ({
  async *[Symbol.asyncIterator]() {
    // never called
  },
});

describe("Settings → Claude subscription allowance (U-052)", () => {
  const runtimes: RuntimeApp[] = [];
  const vault = new MemoryVault({ [SECRET_NAMES.anthropicOauth]: OAUTH });
  const home = mkdtempSync(join(tmpdir(), "fr-allowance-"));
  const start = async (env: Record<string, string> = {}) => {
    const dirs = appDirs({ env: { FORERUNNER_HOME: home } });
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: home, ...env },
      dirs,
      clock: new SimulatedClock("2026-10-31T09:00:00Z"),
      stateUrl: `sqlite:${join(dirs.data, "state.sqlite")}`,
      vault,
      sdkQuery: noSdk,
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.1.0-test",
    });
    runtimes.push(rt);
    const { app, token } = createDaemonApp(rt);
    const req = async (method: string, body?: unknown) => {
      const r = await app.request("/settings/plan-allowance", {
        method,
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      return { status: r.status, body: (await r.json()) as Record<string, unknown> };
    };
    const rowAllowance = async () =>
      (await rt.billing.sources()).find((s) => s.kind === "subscription")?.limits.planUsdMicro;
    return { rt, dirs, req, rowAllowance };
  };
  afterAll(async () => {
    for (const rt of runtimes) await rt.close().catch(() => undefined);
  });

  it("shows the default in dollars, stores what the person enters, and keeps it after a restart", async () => {
    const first = await start();
    const before = (await first.req("GET")).body as PlanAllowanceView;
    expect(before).toMatchObject({
      subscription: true,
      usdMonthly: 40,
      origin: "default",
      overridden: false,
      stopShare: 0.95,
    });

    // A Max subscriber enters $160 a month.
    const saved = await first.req("POST", { usdMonthly: 160 });
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({ usdMonthly: 160, origin: "config" });
    expect(await first.rowAllowance()).toBe(160_000_000);
    expect(first.rt.billing.planAllowance).toMatchObject({ usdMonthly: 160, origin: "config" });
    const file = JSON.parse(readFileSync(configPath(first.dirs), "utf8")) as SetupConfig;
    expect(file.subscription).toEqual({ planUsdMonthly: 160 });

    // An amount that is not one is refused in words, and nothing changes.
    const refused = await first.req("POST", { usdMonthly: -5 });
    expect(refused.status).toBe(400);
    expect(String(refused.body.message)).toContain("positive amount of dollars per month");
    expect(await first.rowAllowance()).toBe(160_000_000);
    // A01 fixup1 (W8j-lce-budgetround): more than two decimals is refused in the one sentence and
    // keeps nothing (before, 160.005 was kept as $160.01).
    const decimals = await first.req("POST", { usdMonthly: 160.005 });
    expect(decimals.status).toBe(400);
    expect(decimals.body).toMatchObject({
      code: "validation",
      message: "A dollar amount has at most two decimals, like 0.01 or 0.02.",
      details: { reason: "usd_decimals" },
    });
    expect(await first.rowAllowance()).toBe(160_000_000);
    expect(
      (JSON.parse(readFileSync(configPath(first.dirs), "utf8")) as SetupConfig).subscription,
    ).toEqual({ planUsdMonthly: 160 });

    await first.rt.close();
    const second = await start();
    expect(second.rt.billing.planAllowance).toMatchObject({ usdMonthly: 160, origin: "config" });
    expect(await second.rowAllowance()).toBe(160_000_000);
    expect(((await second.req("GET")).body as PlanAllowanceView).usdMonthly).toBe(160);
    await second.rt.close();

    // FORERUNNER_PLAN_USD_MONTHLY decides when it is set: the field says so and stores nothing.
    const third = await start({ FORERUNNER_PLAN_USD_MONTHLY: "300" });
    expect((await third.req("GET")).body).toMatchObject({
      usdMonthly: 300,
      origin: "env",
      overridden: true,
    });
    const blocked = await third.req("POST", { usdMonthly: 400 });
    expect(blocked.status).toBe(409);
    expect(String(blocked.body.message)).toContain("FORERUNNER_PLAN_USD_MONTHLY");
  }, 120_000);
});

describe("w8j-chf-budgets, wave 8: the allowance is the amount set", () => {
  const runtimes: RuntimeApp[] = [];
  const vault = new MemoryVault({ [SECRET_NAMES.anthropicOauth]: OAUTH });
  const home = mkdtempSync(join(tmpdir(), "fr-allowance-chf-"));
  const start = async (env: Record<string, string> = {}, now = "2026-12-03T11:00:00Z") => {
    const dirs = appDirs({ env: { FORERUNNER_HOME: home } });
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: home, ...env },
      dirs,
      clock: new SimulatedClock(now),
      stateUrl: `sqlite:${join(dirs.data, "state.sqlite")}`,
      vault,
      sdkQuery: noSdk,
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.1.0-test",
    });
    runtimes.push(rt);
    const { app, token } = createDaemonApp(rt);
    const req = async (method: string, body?: unknown) => {
      const r = await app.request("/settings/plan-allowance", {
        method,
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      return { status: r.status, body: (await r.json()) as PlanAllowanceView };
    };
    const row = async () => (await rt.billing.sources()).find((s) => s.kind === "subscription");
    return { rt, dirs, req, row };
  };
  afterAll(async () => {
    for (const rt of runtimes) await rt.close().catch(() => undefined);
  });

  it("$160 set reads $160.00 after a restart, and the share is worked out on it", async () => {
    const first = await start();
    const saved = await first.req("POST", { usdMonthly: 160 });
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({ usdMonthly: 160 });
    expect((await first.row())?.limits).toMatchObject({ planUsdMicro: 160_000_000 });
    const setAt = (await first.row())?.limits.planAllowanceSetAt;
    expect(typeof setAt).toBe("string");
    const file = JSON.parse(readFileSync(configPath(first.dirs), "utf8")) as SetupConfig;
    expect(file.subscription).toEqual({ planUsdMonthly: 160 });
    await first.rt.close();

    const later = await start();
    expect((await later.req("GET")).body).toMatchObject({ usdMonthly: 160, origin: "config" });
    // What the next pick and the plan share read.
    expect((await later.row())?.limits).toMatchObject({
      planUsdMicro: 160_000_000,
      planAllowanceSetAt: setAt,
    });
    expect(later.rt.billing.planAllowance).toMatchObject({
      usdMicro: 160_000_000,
      origin: "config",
    });
    await later.rt.close();

    // The same amount saved again an hour later is no new allowance: the month's shares stand.
    const again = await start({}, "2026-12-03T12:00:00Z");
    expect((await again.req("POST", { usdMonthly: 160 })).body).toMatchObject({ usdMonthly: 160 });
    expect((await again.row())?.limits.planAllowanceSetAt).toBe(setAt);
    await again.rt.close();

    // FORERUNNER_PLAN_USD_MONTHLY decides while it is set, and the amount set in Settings is in
    // force again once it is removed.
    const env = await start({ FORERUNNER_PLAN_USD_MONTHLY: "300" });
    expect((await env.row())?.limits.planUsdMicro).toBe(300_000_000);
    await env.rt.close();
    const back = await start();
    expect((await back.row())?.limits).toMatchObject({ planUsdMicro: 160_000_000 });
    expect((await back.req("GET")).body.usdMonthly).toBe(160);
    await back.rt.close();
  }, 120_000);
});

/**
 * w8j-chf-budgets, wave 8 (the old-store check of 2026-12-04): an allowance an earlier version
 * kept in francs, in config.json and on the subscription's row. The first start writes both in
 * dollars (ADR 0128; the figures are francs-to-dollars.test.ts's): Settings, the row and the
 * running allowance say the same amount, and the next start changes nothing.
 */
describe("w8j-chf-budgets, wave 8: an allowance an earlier version saved reads the dollars it became", () => {
  const runtimes: RuntimeApp[] = [];
  const vault = new MemoryVault({ [SECRET_NAMES.anthropicOauth]: OAUTH });
  const start = async (home: string) => {
    const dirs = appDirs({ env: { FORERUNNER_HOME: home } });
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs,
      clock: new SimulatedClock("2026-12-04T01:00:00Z"),
      stateUrl: `sqlite:${join(dirs.data, "state.sqlite")}`,
      vault,
      sdkQuery: noSdk,
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.1.0-test",
    });
    runtimes.push(rt);
    const { app, token } = createDaemonApp(rt);
    const req = async (method: string, body?: unknown) => {
      const r = await app.request("/settings/plan-allowance", {
        method,
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      return { status: r.status, body: (await r.json()) as PlanAllowanceView };
    };
    const row = async () => (await rt.billing.sources()).find((s) => s.kind === "subscription");
    return { rt, dirs, req, row };
  };
  /** An allowance saved in Settings, then kept as the earlier version kept it: 160 beside 200. */
  const oldStore = async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-allowance-old-"));
    const first = await start(home);
    expect((await first.req("POST", { usdMonthly: 160 })).status).toBe(200);
    const row = await first.row();
    if (!row) throw new Error("no subscription row");
    await first.rt.store.billingSource.patch(row.id, {
      limits: { ...row.limits, planUsdMicro: 200_000_000, planChfMicro: 160_000_000 } as never,
    });
    const file = JSON.parse(readFileSync(configPath(first.dirs), "utf8")) as SetupConfig;
    writeFileSync(
      configPath(first.dirs),
      `${JSON.stringify({ ...file, subscription: { planUsdMonthly: 200, planChfMonthly: 160 } }, null, 2)}\n`,
    );
    await first.rt.close();
    return { home, setAt: row.limits.planAllowanceSetAt };
  };
  afterAll(async () => {
    for (const rt of runtimes) await rt.close().catch(() => undefined);
  });

  it("the 160 kept beside 200 reads $200.00 from the first start on, in Settings, config.json and the row", async () => {
    const { home, setAt } = await oldStore();
    expect(typeof setAt).toBe("string");
    for (let i = 0; i < 2; i++) {
      const later = await start(home);
      expect((await later.req("GET")).body).toMatchObject({ usdMonthly: 200, origin: "config" });
      const limits = (await later.row())?.limits;
      // The same allowance in another currency is no new allowance: the month's shares stand.
      expect(limits).toMatchObject({ planUsdMicro: 200_000_000, planAllowanceSetAt: setAt });
      expect(limits).not.toHaveProperty("planChfMicro");
      expect(later.rt.billing.planAllowance).toMatchObject({ usdMicro: 200_000_000 });
      const file = JSON.parse(readFileSync(configPath(later.dirs), "utf8")) as SetupConfig;
      expect(file.subscription).toEqual({ planUsdMonthly: 200 });
      await later.rt.close();
    }
  }, 120_000);

  it("an allowance given after the save (fr setup --plan-usd-monthly 300) stays the one given", async () => {
    const { home } = await oldStore();
    const dirs = appDirs({ env: { FORERUNNER_HOME: home } });
    await (await start(home)).rt.close();
    const file = JSON.parse(readFileSync(configPath(dirs), "utf8")) as SetupConfig;
    writeFileSync(
      configPath(dirs),
      `${JSON.stringify({ ...file, subscription: { planUsdMonthly: 300 } }, null, 2)}\n`,
    );
    const later = await start(home);
    expect((await later.req("GET")).body).toMatchObject({ usdMonthly: 300, origin: "config" });
    expect((await later.row())?.limits.planUsdMicro).toBe(300_000_000);
    expect(
      (JSON.parse(readFileSync(configPath(dirs), "utf8")) as SetupConfig).subscription,
    ).toEqual({ planUsdMonthly: 300 });
    await later.rt.close();
  }, 120_000);
});

/**
 * w8j-carried-rest, wave 8 (W8j-chf-setupallowance, never cut: money). The setup question
 * (`fr setup`, interactive) asks for the allowance in dollars, and the amount typed is what
 * config.json keeps (`planUsdMonthly`), as a Settings save keeps it; `fr setup
 * --plan-usd-monthly` the same.
 */
describe("w8j-carried-rest, wave 8: an allowance typed at setup is the amount typed (W8j-chf-setupallowance)", () => {
  const runtimes: RuntimeApp[] = [];
  const start = async (home: string, vault: MemoryVault) => {
    const dirs = appDirs({ env: { FORERUNNER_HOME: home } });
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs,
      clock: new SimulatedClock("2026-12-04T10:00:00Z"),
      stateUrl: `sqlite:${join(dirs.data, "state.sqlite")}`,
      vault,
      sdkQuery: noSdk,
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.1.0-test",
    });
    runtimes.push(rt);
    const { app, token } = createDaemonApp(rt);
    const get = async () => {
      const r = await app.request("/settings/plan-allowance", {
        headers: { authorization: `Bearer ${token}` },
      });
      return (await r.json()) as PlanAllowanceView;
    };
    const row = async () => (await rt.billing.sources()).find((s) => s.kind === "subscription");
    return { rt, dirs, get, row };
  };
  afterAll(async () => {
    for (const rt of runtimes) await rt.close().catch(() => undefined);
  });
  const readsUsd160 = async (home: string, vault: MemoryVault) => {
    const later = await start(home, vault);
    expect(await later.get()).toMatchObject({ usdMonthly: 160, origin: "config" });
    // What the next pick and the plan share read.
    expect((await later.row())?.limits).toMatchObject({ planUsdMicro: 160_000_000 });
    expect(later.rt.billing.planAllowance).toMatchObject({ usdMicro: 160_000_000 });
    await later.rt.close();
  };

  it("$160 typed at the setup question reads $160 in Settings and on the subscription's row", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-allowance-setup-"));
    const vault = new MemoryVault({});
    const asked: string[] = [];
    const report = await runSetup(vault, {
      nonInteractive: false,
      installRecord: false,
      subscriptionToken: OAUTH,
      env: { FORERUNNER_HOME: home },
      prompt: async (question) => {
        asked.push(question);
        return question.trim().startsWith("Plan allowance") ? "160" : "";
      },
    });
    // The question asks in dollars and says the default (W8j-rvcr-allowdefault).
    const question = asked.find((q) => q.trim().startsWith("Plan allowance")) ?? "";
    expect(question).toMatch(/Enter an amount in dollars/);
    expect(question).toMatch(/the default, \$40\.00 a month \(/);
    expect(question).not.toMatch(/USD|CHF/);
    expect(report.results.planAllowance).toMatchObject({
      ok: true,
      summary: "Plan allowance $160.00 a month accepted.",
    });
    expect(report.sources.planAllowance).toMatchObject({
      usdMicro: 160_000_000,
      origin: "prompt",
    });
    const dirs = appDirs({ env: { FORERUNNER_HOME: home } });
    const file = JSON.parse(readFileSync(configPath(dirs), "utf8")) as SetupConfig;
    expect(file.subscription).toEqual({ planUsdMonthly: 160 });
    await readsUsd160(home, vault);
  }, 120_000);

  it("fr setup --plan-usd-monthly 160 keeps the amount the same way", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-allowance-setup-flag-"));
    const vault = new MemoryVault({});
    const report = await runSetup(vault, {
      nonInteractive: true,
      installRecord: false,
      subscriptionToken: OAUTH,
      planUsdMonthly: "160",
      env: { FORERUNNER_HOME: home },
    });
    expect(report.sources.planAllowance).toMatchObject({
      usdMicro: 160_000_000,
      origin: "flag",
    });
    const dirs = appDirs({ env: { FORERUNNER_HOME: home } });
    const file = JSON.parse(readFileSync(configPath(dirs), "utf8")) as SetupConfig;
    expect(file.subscription).toEqual({ planUsdMonthly: 160 });
    await readsUsd160(home, vault);
  }, 120_000);

  // A01 fixup1 (W8j-lce-budgetround): the allowance is an amount the person types, so it has at
  // most two decimals at the setup question and in the flag, as in Settings. Before, "160.005" was
  // kept as $160.01 and "99.999" as $100.00, above what was typed.
  it("160.005 at the setup question or in --plan-usd-monthly is refused in the one sentence and nothing is kept", async () => {
    const vault = new MemoryVault({});
    const home = mkdtempSync(join(tmpdir(), "fr-allowance-setup-dec-"));
    const report = await runSetup(vault, {
      nonInteractive: false,
      installRecord: false,
      subscriptionToken: OAUTH,
      env: { FORERUNNER_HOME: home },
      prompt: async (question) => (question.trim().startsWith("Plan allowance") ? "160.005" : ""),
    });
    expect(report.results.planAllowance).toMatchObject({
      ok: false,
      summary:
        "The plan allowance had more than two decimals; the default applies, $40.00 a month.",
      problems: [
        "A dollar amount has at most two decimals, like 0.01 or 0.02. Set it later in Settings, Claude subscription allowance.",
      ],
    });
    const dirs = appDirs({ env: { FORERUNNER_HOME: home } });
    const file = JSON.parse(readFileSync(configPath(dirs), "utf8")) as SetupConfig;
    expect(file.subscription?.planUsdMonthly).toBeUndefined();

    const fresh = new MemoryVault({});
    await expect(
      runSetup(fresh, {
        nonInteractive: true,
        installRecord: false,
        subscriptionToken: OAUTH,
        planUsdMonthly: "160.005",
        env: { FORERUNNER_HOME: mkdtempSync(join(tmpdir(), "fr-allowance-setup-decflag-")) },
      }),
    ).rejects.toThrow(
      "--plan-usd-monthly: A dollar amount has at most two decimals, like 0.01 or 0.02.",
    );
    expect(await fresh.list()).toEqual([]);
  }, 120_000);
});

/**
 * sk-carried-nc, SK (W8j-rvcr-allowdefault, never cut: money; W8j-rvcr-allowformat). The default
 * allowance is $40.00 wherever it is said: in Settings, on the subscription's row and in the setup
 * question; an old install's row that holds the default of its version reads it too. The setup
 * summary says the amount typed as Settings says it: "$160.00 a month".
 */
describe("sk-carried-nc, SK: the default allowance is $40.00 (W8j-rvcr-allowdefault, W8j-rvcr-allowformat)", () => {
  const runtimes: RuntimeApp[] = [];
  const start = async (home: string, vault: MemoryVault) => {
    const dirs = appDirs({ env: { FORERUNNER_HOME: home } });
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs,
      clock: new SimulatedClock("2026-12-04T10:00:00Z"),
      stateUrl: `sqlite:${join(dirs.data, "state.sqlite")}`,
      vault,
      sdkQuery: noSdk,
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.1.0-test",
    });
    runtimes.push(rt);
    const { app, token } = createDaemonApp(rt);
    const get = async () => {
      const r = await app.request("/settings/plan-allowance", {
        headers: { authorization: `Bearer ${token}` },
      });
      return (await r.json()) as PlanAllowanceView;
    };
    const row = async () => (await rt.billing.sources()).find((s) => s.kind === "subscription");
    return { rt, dirs, get, row };
  };
  afterAll(async () => {
    for (const rt of runtimes) await rt.close().catch(() => undefined);
  });

  it("Settings and the subscription's row read the default as $40.00, after a restart too", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-allowance-default-"));
    const vault = new MemoryVault({ [SECRET_NAMES.anthropicOauth]: OAUTH });
    for (let i = 0; i < 2; i++) {
      const at = await start(home, vault);
      expect(await at.get()).toMatchObject({ usdMonthly: 40, origin: "default" });
      expect((await at.row())?.limits).toMatchObject({ planUsdMicro: 40_000_000 });
      expect(at.rt.billing.planAllowance).toMatchObject({
        usdMicro: 40_000_000,
        origin: "default",
      });
      await at.rt.close();
    }
  }, 120_000);

  it("an old install whose subscription row holds its version's $50 default reads $40.00", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-allowance-default-old-"));
    const vault = new MemoryVault({ [SECRET_NAMES.anthropicOauth]: OAUTH });
    const first = await start(home, vault);
    // An earlier version's seed: its default on the row, and its monthly cap's own figure on the
    // person (what tells such an install from one that chose $50.00 in dollars).
    const seeded = await first.row();
    if (!seeded) throw new Error("no subscription row");
    await first.rt.store.billingSource.patch(seeded.id, {
      limits: { ...seeded.limits, planUsdMicro: 50_000_000 },
    });
    const human = await first.rt.store.human.mustGet(first.rt.human.id);
    await first.rt.store.human.patch(human.id, {
      notify_prefs: { ...human.notify_prefs, monthly_cap_chf_micro: 150_000_000 } as never,
    });
    await first.rt.close();
    const later = await start(home, vault);
    expect(await later.get()).toMatchObject({ usdMonthly: 40, origin: "default" });
    expect((await later.row())?.limits).toMatchObject({ planUsdMicro: 40_000_000 });
    await later.rt.close();
  }, 120_000);

  it("fr setup offers the $40.00 Settings shows, and says an amount typed as Settings says it", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-allowance-default-setup-"));
    const vault = new MemoryVault({});
    const asked: string[] = [];
    const report = await runSetup(vault, {
      nonInteractive: false,
      installRecord: false,
      subscriptionToken: OAUTH,
      env: { FORERUNNER_HOME: home },
      prompt: async (question) => {
        asked.push(question);
        return question.trim().startsWith("Plan allowance") ? "160" : "";
      },
    });
    const question = asked.find((q) => q.trim().startsWith("Plan allowance")) ?? "";
    expect(question).toContain(
      "Enter an amount in dollars, or press Enter for the default, $40.00 a month (change it any time in Settings, Claude subscription allowance): ",
    );
    expect(question).not.toMatch(/today's rate|USD|CHF/);
    // Before: "Plan allowance $160/month accepted."
    expect(report.results.planAllowance).toMatchObject({
      ok: true,
      summary: "Plan allowance $160.00 a month accepted.",
    });

    // Enter for the default: the setup keeps nothing, and Settings reads $40.00.
    const enterHome = mkdtempSync(join(tmpdir(), "fr-allowance-default-enter-"));
    const enterVault = new MemoryVault({});
    await runSetup(enterVault, {
      nonInteractive: false,
      installRecord: false,
      subscriptionToken: OAUTH,
      env: { FORERUNNER_HOME: enterHome },
      prompt: async () => "",
    });
    const later = await start(enterHome, enterVault);
    expect(await later.get()).toMatchObject({ usdMonthly: 40, origin: "default" });
    await later.rt.close();

    // A typed text that is no amount: the default applies.
    const badHome = mkdtempSync(join(tmpdir(), "fr-allowance-default-bad-"));
    const bad = await runSetup(new MemoryVault({}), {
      nonInteractive: false,
      installRecord: false,
      subscriptionToken: OAUTH,
      env: { FORERUNNER_HOME: badHome },
      prompt: async (question) => (question.trim().startsWith("Plan allowance") ? "lots" : ""),
    });
    expect(bad.results.planAllowance).toMatchObject({
      ok: false,
      summary:
        "The plan allowance was not an amount of dollars; the default applies, $40.00 a month.",
    });
  }, 120_000);
});
