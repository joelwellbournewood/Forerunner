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
 * U-052: the Claude subscription's allowance was fixed at the USD 50 default on an installed
 * app (only `fr setup --plan-usd-monthly`, an environment variable or a hand-edited config.json
 * could change it), so a Max subscriber's tasks stopped early. Settings now has a field: the
 * person enters CHF a month, the daemon stores USD where the runtime reads it (config.json and
 * the subscription billing row), in force at once and after a restart.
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
      chfPerUsd: 0.8,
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

  it("shows the default in CHF, stores what the person enters in USD, and keeps it after a restart", async () => {
    const first = await start();
    const before = (await first.req("GET")).body as PlanAllowanceView;
    expect(before).toMatchObject({
      subscription: true,
      usdMonthly: 50,
      chfMonthly: 40,
      chfPerUsd: 0.8,
      origin: "default",
      overridden: false,
      stopShare: 0.95,
    });

    // A Max subscriber enters CHF 160 a month.
    const saved = await first.req("POST", { chfMonthly: 160 });
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({ usdMonthly: 200, chfMonthly: 160, origin: "config" });
    expect(await first.rowAllowance()).toBe(200_000_000);
    expect(first.rt.billing.planAllowance).toMatchObject({ usdMonthly: 200, origin: "config" });
    const file = JSON.parse(readFileSync(configPath(first.dirs), "utf8")) as SetupConfig;
    // w8j-chf-budgets: the CHF set is kept beside the USD (an earlier version reads the USD).
    expect(file.subscription).toEqual({ planUsdMonthly: 200, planChfMonthly: 160 });

    // An amount that is not one is refused in words, and nothing changes.
    const refused = await first.req("POST", { chfMonthly: -5 });
    expect(refused.status).toBe(400);
    expect(String(refused.body.message)).toContain("positive amount of CHF per month");
    expect(await first.rowAllowance()).toBe(200_000_000);

    await first.rt.close();
    const second = await start();
    expect(second.rt.billing.planAllowance).toMatchObject({ usdMonthly: 200, origin: "config" });
    expect(await second.rowAllowance()).toBe(200_000_000);
    expect(((await second.req("GET")).body as PlanAllowanceView).chfMonthly).toBe(160);
    await second.rt.close();

    // FORERUNNER_PLAN_USD_MONTHLY decides when it is set: the field says so and stores nothing.
    const third = await start({ FORERUNNER_PLAN_USD_MONTHLY: "300" });
    expect((await third.req("GET")).body).toMatchObject({
      usdMonthly: 300,
      origin: "env",
      overridden: true,
    });
    const blocked = await third.req("POST", { chfMonthly: 400 });
    expect(blocked.status).toBe(409);
    expect(String(blocked.body.message)).toContain("FORERUNNER_PLAN_USD_MONTHLY");
  }, 120_000);
});

describe("w8j-chf-budgets, wave 8: the allowance is the CHF set", () => {
  const runtimes: RuntimeApp[] = [];
  const vault = new MemoryVault({ [SECRET_NAMES.anthropicOauth]: OAUTH });
  const home = mkdtempSync(join(tmpdir(), "fr-allowance-chf-"));
  const start = async (chfPerUsd: number, env: Record<string, string> = {}) => {
    const dirs = appDirs({ env: { FORERUNNER_HOME: home } });
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: home, ...env },
      dirs,
      clock: new SimulatedClock("2026-12-03T11:00:00Z"),
      stateUrl: `sqlite:${join(dirs.data, "state.sqlite")}`,
      vault,
      sdkQuery: noSdk,
      chfPerUsd,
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

  it("CHF 160 set at 0.70 reads CHF 160.00 at 1.25, 0.80 and 0.70, and the share is worked out on that CHF's USD", async () => {
    // Set at 0.70: the CHF typed, its USD at the day's rate.
    const first = await start(0.7);
    const saved = await first.req("POST", { chfMonthly: 160 });
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({ chfMonthly: 160, usdMonthly: 228.57, chfPerUsd: 0.7 });
    expect((await first.row())?.limits).toMatchObject({
      planUsdMicro: 228_571_429,
      planChfMicro: 160_000_000,
    });
    const setAt = (await first.row())?.limits.planAllowanceSetAt;
    expect(typeof setAt).toBe("string");
    const file = JSON.parse(readFileSync(configPath(first.dirs), "utf8")) as SetupConfig;
    expect(file.subscription).toEqual({ planUsdMonthly: 228.57, planChfMonthly: 160 });
    await first.rt.close();

    // Before: CHF 160 set at 0.70 was stored as USD 228.57 and read CHF 285.71 at 1.25.
    for (const [rate, usdMonthly, usdMicro] of [
      [1.25, 128, 128_000_000],
      [0.8, 200, 200_000_000],
      [0.7, 228.57, 228_571_429],
    ] as const) {
      const later = await start(rate);
      expect((await later.req("GET")).body).toMatchObject({
        chfMonthly: 160,
        usdMonthly,
        chfPerUsd: rate,
        origin: "config",
      });
      // What the next pick and the plan share read: the CHF's USD at this rate.
      expect((await later.row())?.limits).toMatchObject({
        planUsdMicro: usdMicro,
        planChfMicro: 160_000_000,
        planAllowanceSetAt: setAt,
      });
      expect(later.rt.billing.planAllowance).toMatchObject({
        usdMicro,
        chfMicro: 160_000_000,
        origin: "config",
      });
      await later.rt.close();
    }

    // The same CHF saved again at another rate is no new allowance: the month's shares stand.
    const again = await start(1.25);
    expect((await again.req("POST", { chfMonthly: 160 })).body).toMatchObject({
      chfMonthly: 160,
      usdMonthly: 128,
    });
    expect((await again.row())?.limits.planAllowanceSetAt).toBe(setAt);
    await again.rt.close();

    // FORERUNNER_PLAN_USD_MONTHLY decides in USD while it is set (the row drops the CHF), and
    // the CHF set in Settings is in force again once it is removed.
    const env = await start(1.25, { FORERUNNER_PLAN_USD_MONTHLY: "300" });
    expect((await env.row())?.limits.planUsdMicro).toBe(300_000_000);
    expect((await env.row())?.limits.planChfMicro).toBeUndefined();
    await env.rt.close();
    const back = await start(1.25);
    expect((await back.row())?.limits).toMatchObject({
      planUsdMicro: 128_000_000,
      planChfMicro: 160_000_000,
    });
    expect(((await back.req("GET")).body as PlanAllowanceView).chfMonthly).toBe(160);
    await back.rt.close();
  }, 120_000);
});

/**
 * w8j-chf-budgets, wave 8 (the old-store check of 2026-12-04): an allowance an earlier version's
 * Settings saved was kept as USD only (config.json's `planUsdMonthly` 200 for CHF 160 typed at
 * 0.80, the row's `planUsdMicro`), so opened at 1.25 the field read CHF 250.00. The CHF typed is
 * that save's audit row; the start writes it to config.json, and the row keeps it.
 */
describe("w8j-chf-budgets, wave 8: an allowance an earlier version saved reads the CHF typed", () => {
  const runtimes: RuntimeApp[] = [];
  const vault = new MemoryVault({ [SECRET_NAMES.anthropicOauth]: OAUTH });
  const start = async (home: string, chfPerUsd: number) => {
    const dirs = appDirs({ env: { FORERUNNER_HOME: home } });
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs,
      clock: new SimulatedClock("2026-12-04T01:00:00Z"),
      stateUrl: `sqlite:${join(dirs.data, "state.sqlite")}`,
      vault,
      sdkQuery: noSdk,
      chfPerUsd,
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
  /** CHF 160 saved in Settings at 0.80, then kept as the earlier version kept it: USD only. */
  const oldStore = async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-allowance-old-"));
    const first = await start(home, 0.8);
    expect((await first.req("POST", { chfMonthly: 160 })).status).toBe(200);
    const row = await first.row();
    if (!row) throw new Error("no subscription row");
    const { planChfMicro: _chf, ...limits } = row.limits;
    await first.rt.store.billingSource.patch(row.id, { limits });
    const file = JSON.parse(readFileSync(configPath(first.dirs), "utf8")) as SetupConfig;
    writeFileSync(
      configPath(first.dirs),
      `${JSON.stringify({ ...file, subscription: { planUsdMonthly: 200 } }, null, 2)}\n`,
    );
    const setAt = (await first.row())?.limits.planAllowanceSetAt;
    expect((await first.row())?.limits.planChfMicro).toBeUndefined();
    await first.rt.close();
    return { home, setAt };
  };
  afterAll(async () => {
    for (const rt of runtimes) await rt.close().catch(() => undefined);
  });

  it("CHF 160 saved at 0.80 and kept as USD 200 reads CHF 160 at 1.25 and 0.70; config.json and the row keep the CHF from the first start on", async () => {
    const { home, setAt } = await oldStore();
    for (const [rate, usdMonthly, usdMicro] of [
      [1.25, 128, 128_000_000],
      [0.7, 228.57, 228_571_429],
    ] as const) {
      const later = await start(home, rate);
      // Before: CHF 250.00 at 1.25, CHF 140.00 at 0.70.
      expect((await later.req("GET")).body).toMatchObject({
        chfMonthly: 160,
        usdMonthly,
        chfPerUsd: rate,
        origin: "config",
      });
      expect((await later.row())?.limits).toMatchObject({
        planUsdMicro: usdMicro,
        planChfMicro: 160_000_000,
        // The same allowance read in the currency it was set in: no new allowance.
        planAllowanceSetAt: setAt,
      });
      expect(later.rt.billing.planAllowance).toMatchObject({ usdMicro, chfMicro: 160_000_000 });
      const file = JSON.parse(readFileSync(configPath(later.dirs), "utf8")) as SetupConfig;
      expect(file.subscription).toEqual({ planUsdMonthly: 200, planChfMonthly: 160 });
      await later.rt.close();
    }
  }, 120_000);

  it("a USD allowance given after the save (fr setup --plan-usd-monthly 300) stays the USD given", async () => {
    const { home } = await oldStore();
    const dirs = appDirs({ env: { FORERUNNER_HOME: home } });
    const file = JSON.parse(readFileSync(configPath(dirs), "utf8")) as SetupConfig;
    writeFileSync(
      configPath(dirs),
      `${JSON.stringify({ ...file, subscription: { planUsdMonthly: 300 } }, null, 2)}\n`,
    );
    const later = await start(home, 1.25);
    expect((await later.req("GET")).body).toMatchObject({
      chfMonthly: 375,
      usdMonthly: 300,
      origin: "config",
    });
    expect((await later.row())?.limits.planUsdMicro).toBe(300_000_000);
    expect((await later.row())?.limits.planChfMicro).toBeUndefined();
    expect(
      (JSON.parse(readFileSync(configPath(dirs), "utf8")) as SetupConfig).subscription,
    ).toEqual({ planUsdMonthly: 300 });
    await later.rt.close();
  }, 120_000);
});

/**
 * w8j-carried-rest, wave 8 (W8j-chf-setupallowance, never cut: money; ADR 0008 point 2). The
 * setup question (`fr setup`, interactive) asked for the allowance in USD and config.json kept
 * only that USD, so the CHF the person read moved with the rate until they saved it again in
 * Settings: USD 200 typed for CHF 160 at 0.80 read CHF 250.00 at 1.25 and CHF 140.00 at 0.70.
 * The question asks in CHF now and the CHF typed is what config.json keeps (`planChfMonthly`),
 * as a Settings save keeps it, its USD at the day's rate; `fr setup --plan-chf-monthly` the same.
 */
describe("w8j-carried-rest, wave 8: an allowance typed at setup is the CHF typed (W8j-chf-setupallowance)", () => {
  const runtimes: RuntimeApp[] = [];
  const start = async (home: string, vault: MemoryVault, chfPerUsd: number) => {
    const dirs = appDirs({ env: { FORERUNNER_HOME: home } });
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs,
      clock: new SimulatedClock("2026-12-04T10:00:00Z"),
      stateUrl: `sqlite:${join(dirs.data, "state.sqlite")}`,
      vault,
      sdkQuery: noSdk,
      chfPerUsd,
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
  const readsChf160 = async (home: string, vault: MemoryVault) => {
    for (const [rate, usdMonthly, usdMicro] of [
      [1.25, 128, 128_000_000],
      [0.7, 228.57, 228_571_429],
      [0.8, 200, 200_000_000],
    ] as const) {
      const later = await start(home, vault, rate);
      // Before: CHF 200.00 at 1.25 and CHF 112.00 at 0.70 (the 160 typed kept as USD 160).
      expect(await later.get()).toMatchObject({
        chfMonthly: 160,
        usdMonthly,
        chfPerUsd: rate,
        origin: "config",
      });
      // What the next pick and the plan share read: the CHF's USD at this day's rate.
      expect((await later.row())?.limits).toMatchObject({
        planUsdMicro: usdMicro,
        planChfMicro: 160_000_000,
      });
      expect(later.rt.billing.planAllowance).toMatchObject({ usdMicro, chfMicro: 160_000_000 });
      await later.rt.close();
    }
  };

  it("CHF 160 typed at the setup question at 0.80 reads CHF 160 at 1.25, 0.70 and 0.80 in Settings and on the subscription's row", async () => {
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
    // The question asks in CHF (design: money is shown in CHF), and says the default in CHF.
    const question = asked.find((q) => q.trim().startsWith("Plan allowance")) ?? "";
    expect(question).toMatch(/Enter an amount of CHF/);
    expect(question).toMatch(/about CHF 40\.00 a month at today's rate/);
    expect(question).not.toMatch(/USD/);
    expect(report.results.planAllowance).toMatchObject({
      ok: true,
      summary: "Plan allowance CHF 160/month accepted.",
    });
    expect(report.sources.planAllowance).toMatchObject({
      chfMicro: 160_000_000,
      usdMicro: 200_000_000,
      origin: "prompt",
    });
    const dirs = appDirs({ env: { FORERUNNER_HOME: home } });
    const file = JSON.parse(readFileSync(configPath(dirs), "utf8")) as SetupConfig;
    expect(file.subscription).toEqual({ planUsdMonthly: 200, planChfMonthly: 160 });
    await readsChf160(home, vault);
  }, 120_000);

  it("fr setup --plan-chf-monthly 160 at 0.80 keeps the CHF the same way; --plan-usd-monthly stays the operator's USD", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-allowance-setup-flag-"));
    const vault = new MemoryVault({});
    const report = await runSetup(vault, {
      nonInteractive: true,
      installRecord: false,
      subscriptionToken: OAUTH,
      planChfMonthly: "160",
      env: { FORERUNNER_HOME: home },
    });
    expect(report.sources.planAllowance).toMatchObject({
      chfMicro: 160_000_000,
      usdMicro: 200_000_000,
      origin: "flag",
    });
    const dirs = appDirs({ env: { FORERUNNER_HOME: home } });
    const file = JSON.parse(readFileSync(configPath(dirs), "utf8")) as SetupConfig;
    expect(file.subscription).toEqual({ planUsdMonthly: 200, planChfMonthly: 160 });
    await readsChf160(home, vault);

    // The USD flag is an operator's explicit USD: kept as USD, said at the day's rate.
    const usdHome = mkdtempSync(join(tmpdir(), "fr-allowance-setup-usd-"));
    await runSetup(vault, {
      nonInteractive: true,
      installRecord: false,
      planUsdMonthly: "200",
      env: { FORERUNNER_HOME: usdHome },
    });
    const usdDirs = appDirs({ env: { FORERUNNER_HOME: usdHome } });
    expect(
      (JSON.parse(readFileSync(configPath(usdDirs), "utf8")) as SetupConfig).subscription,
    ).toEqual({ planUsdMonthly: 200 });
    const later = await start(usdHome, vault, 1.25);
    expect(await later.get()).toMatchObject({ chfMonthly: 250, usdMonthly: 200 });
    await later.rt.close();

    // Both at once is refused before anything is stored.
    const fresh = new MemoryVault({});
    await expect(
      runSetup(fresh, {
        nonInteractive: true,
        installRecord: false,
        subscriptionToken: OAUTH,
        planChfMonthly: "160",
        planUsdMonthly: "200",
        env: { FORERUNNER_HOME: mkdtempSync(join(tmpdir(), "fr-allowance-setup-both-")) },
      }),
    ).rejects.toThrow(/either --plan-chf-monthly or --plan-usd-monthly/);
    expect(await fresh.list()).toEqual([]);
  }, 120_000);
});
