import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, type Clock, isForerunnerError, join, SimulatedClock } from "@forerunner/platform";
import { openStore, type StateStore } from "@forerunner/state";
import { FakeProvider, textReply } from "@forerunner/testenv";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { type ComposeOptions, composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import {
  describeIdentityCheck,
  EMPTY_HUMAN_STORE,
  HUMAN_ENV,
  installIdentitySelectors,
  lookupInstallHuman,
} from "../src/daemon/identity.ts";
import { createDaemonApp } from "../src/daemon/server.ts";
import { configPath, runSetup, type SetupConfig } from "../src/setup/wizard.ts";

// The private memory index (ADR 0083) as compose opens it, with every close recorded: a
// refused start must close what it opened (review finding 4). The wrapper is transparent.
const closedIndexes = vi.hoisted(() => [] as string[]);
vi.mock("../src/loop/memory.ts", async (importOriginal) => {
  const mod = await importOriginal<typeof import("../src/loop/memory.ts")>();
  return {
    ...mod,
    openPrivateIndex: async (url: string, clock: Clock) => {
      const store = await mod.openPrivateIndex(url, clock);
      return {
        ...store,
        close: async () => {
          closedIndexes.push(url);
          await store.close();
        },
      };
    },
  };
});

/**
 * Install identity on a shared store (triage 2026-10-23 P0 #2, ADR 0082): a daemon binds to
 * its own human, never to the store's first one. Two installs on one `sqlite:<file>` store
 * stand in for two PCs on the shared Postgres (ADR 0024): the store dialect is not what makes
 * a store shared, and the rule is the same on both.
 */
const REGISTRY = join(process.cwd(), "evals", "registry");

const HUMAN = {
  timezone: "Europe/Zurich",
  notify_prefs: {},
  default_autonomy: 2,
  monthly_cap_usd_micro: 100_000_000,
  locale: "en",
};

function home(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

function minimalConfig(stateUrl: string, over: Partial<SetupConfig> = {}): SetupConfig {
  return {
    version: 1,
    profile: "default",
    timezone: "UTC",
    githubApiBase: "http://gh.test",
    anthropicApiBase: "http://an.test",
    repos: [],
    credentials: { github: false, anthropic: false, anthropicSubscription: false },
    stateUrl,
    ...over,
  };
}

async function compose(
  installHome: string,
  stateUrl: string,
  clock: SimulatedClock,
  opts: Partial<ComposeOptions> = {},
): Promise<RuntimeApp> {
  const env = { FORERUNNER_HOME: installHome, ...(opts.env ?? {}) };
  return composeRuntime({
    env,
    dirs: appDirs({ env }),
    config: null,
    clock,
    stateUrl,
    vault: new MemoryVault(),
    provider: new FakeProvider({
      replies: [textReply("ok", { times: Number.POSITIVE_INFINITY })],
      clock,
      latency: "none",
    }),
    registryDir: REGISTRY,
    appVersion: "0.1.0-test",
    startServices: false,
    // Identity never needs a container engine: a fixed detection keeps every compose here off
    // the machine's `docker info`, which on a CI runner can take the whole probe timeout (15 s)
    // to answer its first call and push a test past its own limit (CI run 48433975771).
    sandboxDetection: { engine: "none", reason: "test: no engine", checkedAt: clock.nowIso() },
    ...opts,
  });
}

const code = (e: unknown): string | undefined => (isForerunnerError(e) ? e.code : undefined);

describe("install identity on a shared store", () => {
  const clock = new SimulatedClock("2026-10-23T08:00:00Z");
  let shared: string;
  let store: StateStore;
  let jId = "";
  let mId = "";
  const open: RuntimeApp[] = [];

  beforeAll(async () => {
    shared = `sqlite:${join(home("fr-identity-shared-"), "shared.sqlite")}`;
    store = await openStore({ url: shared, clock });
    jId = (await store.human.insert({ name: "J", email: "j@example.test", ...HUMAN })).id;
    mId = (await store.human.insert({ name: "M", email: "m@example.test", ...HUMAN })).id;
  });
  afterAll(async () => {
    for (const rt of open) await rt.close();
    await store.close();
  });

  it("two installs on one store each bind to their own human and agent", async () => {
    const rtJ = await compose(home("fr-identity-j-"), shared, clock, {
      identity: { humanId: jId, agentName: "Alice" },
    });
    open.push(rtJ);
    const rtM = await compose(home("fr-identity-m-"), shared, clock, {
      env: { [HUMAN_ENV]: "M@Example.test" },
      identity: { agentName: "Bob" },
    });
    open.push(rtM);

    expect(rtJ.human.id).toBe(jId);
    expect(rtJ.identity).toEqual({ humanId: jId, source: "option", selector: jId });
    expect(rtM.human.id).toBe(mId);
    expect(rtM.identity).toEqual({ humanId: mId, source: "env", selector: "M@Example.test" });

    // The agent and the critic are the human's own; the second install never takes the first's.
    const alice = await store.agent.mustGet(rtJ.agent.id);
    const bob = await store.agent.mustGet(rtM.agent.id);
    expect(alice.owner_human_id).toBe(jId);
    expect(bob.owner_human_id).toBe(mId);
    expect(bob.id).not.toBe(alice.id);
    expect((await store.agent.mustGet(rtJ.criticAgent.id)).owner_human_id).toBe(jId);
    expect((await store.agent.mustGet(rtM.criticAgent.id)).owner_human_id).toBe(mId);
    expect(await store.human.count()).toBe(2);
    // A restart of M's install finds the same rows again.
    const again = await compose(home("fr-identity-m2-"), shared, clock, {
      env: { [HUMAN_ENV]: mId },
    });
    open.push(again);
    expect(again.human.id).toBe(mId);
    expect(again.agent.id).toBe(bob.id);
    expect(await store.agent.count()).toBe(4);
  });

  it("an install naming no human on a store with two is refused before anything is written", async () => {
    const humans = await store.human.count();
    const agents = await store.agent.count();
    await expect(compose(home("fr-identity-none-"), shared, clock)).rejects.toSatisfy(
      (e: unknown) => code(e) === "identity_ambiguous",
    );
    expect(await store.human.count()).toBe(humans);
    expect(await store.agent.count()).toBe(agents);
  });

  it("a selector that names nobody is not_found, and nothing is created", async () => {
    const humans = await store.human.count();
    await expect(
      compose(home("fr-identity-nobody-"), shared, clock, { identity: { humanId: "nobody" } }),
    ).rejects.toSatisfy((e: unknown) => code(e) === "not_found");
    await expect(
      compose(home("fr-identity-nobody2-"), shared, clock, {
        env: { [HUMAN_ENV]: "x@example.test" },
      }),
    ).rejects.toSatisfy((e: unknown) => code(e) === "not_found");
    expect(await store.human.count()).toBe(humans);
  });

  it("config.json selects by id, then by email; an unknown email is refused, never a new human (W8-own-2)", async () => {
    const byId = await compose(home("fr-identity-cfg-id-"), shared, clock, {
      config: minimalConfig(shared, { humanId: mId, humanEmail: "j@example.test" }),
    });
    open.push(byId);
    expect(byId.human.id).toBe(mId);
    expect(byId.identity.source).toBe("config");

    const byEmail = await compose(home("fr-identity-cfg-email-"), shared, clock, {
      config: minimalConfig(shared, { humanEmail: "J@EXAMPLE.test" }),
    });
    open.push(byEmail);
    expect(byEmail.human.id).toBe(jId);
    expect(byEmail.identity).toEqual({ humanId: jId, source: "email", selector: "J@EXAMPLE.test" });

    // w8-own-devices (W8-own-2, D9): a PC whose email matches nobody used to "join" as a new
    // human on the store; a store holds one person's data now, so it is refused in words and
    // nothing is made (a second person uses their own Forerunner and Work together).
    const cfg = minimalConfig(shared, { humanName: "K", humanEmail: "k@example.test" });
    const joined = await compose(home("fr-identity-cfg-join-"), shared, clock, {
      config: cfg,
    }).then(
      () => null,
      (e: unknown) => e,
    );
    expect(code(joined)).toBe("identity_foreign");
    expect((joined as Error).message).toBe(
      "This computer points at another person's Forerunner data. Use your own Forerunner, link the repository and choose Work together.",
    );
    expect(await store.human.count()).toBe(2);
  });

  it("the environment selector wins over config.json", async () => {
    const rt = await compose(home("fr-identity-env-wins-"), shared, clock, {
      env: { [HUMAN_ENV]: jId },
      config: minimalConfig(shared, { humanId: mId }),
    });
    open.push(rt);
    expect(rt.human.id).toBe(jId);
    expect(rt.identity.source).toBe("env");
  });

  it("the agent is one of the human's own principals, by name when there are several", async () => {
    const zed = await store.agent.insert({
      name: "Zed",
      owner_human_id: jId,
      model_config: {},
      memory_location: "local",
      status: "active",
      kind: "principal",
    });
    const named = await compose(home("fr-identity-agent-"), shared, clock, {
      identity: { humanId: jId, agentName: "zed" },
    });
    open.push(named);
    expect(named.agent.id).toBe(zed.id);
    const unnamed = await compose(home("fr-identity-agent2-"), shared, clock, {
      identity: { humanId: jId },
    });
    open.push(unnamed);
    expect((await store.agent.mustGet(unnamed.agent.id)).owner_human_id).toBe(jId);
    expect(unnamed.agent.name).toBe("Alice");
    // Naming another human's agent never crosses over: M's install asking for "Zed" gets its own.
    const crossed = await compose(home("fr-identity-agent3-"), shared, clock, {
      identity: { humanId: mId, agentName: "Zed" },
    });
    open.push(crossed);
    expect((await store.agent.mustGet(crossed.agent.id)).owner_human_id).toBe(mId);
    expect(crossed.agent.name).toBe("Bob");
    // A caller that resolved the agent itself (the cloud runner) names it by id, ahead of the
    // name; another human's agent by id is refused, never adopted and never replaced by one
    // of the human's own (review finding 2).
    const byId = await compose(home("fr-identity-agent4-"), shared, clock, {
      identity: { humanId: jId, agentId: zed.id, agentName: "Alice" },
    });
    open.push(byId);
    expect(byId.agent.id).toBe(zed.id);
    const agents = await store.agent.count();
    await expect(
      compose(home("fr-identity-agent5-"), shared, clock, {
        identity: { humanId: mId, agentId: zed.id },
      }),
    ).rejects.toSatisfy((e: unknown) => code(e) === "not_found");
    expect(await store.agent.count()).toBe(agents);
  });

  it("lookupInstallHuman and the doctor's check describe the binding without creating anything", async () => {
    const env = { [HUMAN_ENV]: "" };
    const ambiguous = await lookupInstallHuman(
      store,
      installIdentitySelectors({ env, config: minimalConfig(shared) }),
    );
    expect(ambiguous.kind).toBe("ambiguous");
    const check = describeIdentityCheck(ambiguous);
    expect(check.ok).toBe(false);
    expect(check.detail).toContain("2 humans");
    expect(check.detail).toContain(HUMAN_ENV);
    expect(check.detail).toContain("j@example.test");

    const bound = await lookupInstallHuman(
      store,
      installIdentitySelectors({ env: { [HUMAN_ENV]: "m@example.test" }, config: null }),
    );
    expect(bound).toMatchObject({ kind: "bound", source: "env", human: { id: mId } });
    expect(describeIdentityCheck(bound)).toMatchObject({ ok: true });
    expect(describeIdentityCheck(bound).detail).toContain("M <m@example.test>");

    const joining = await lookupInstallHuman(
      store,
      installIdentitySelectors({ env, config: minimalConfig(shared, { humanEmail: "z@x.test" }) }),
    );
    // W8-own-2: an email that names nobody on a store that holds people is no new human.
    expect(joining).toEqual({ kind: "foreign", humans: 2, why: "email" });
    expect(describeIdentityCheck(joining)).toEqual({
      ok: false,
      detail:
        "This computer points at another person's Forerunner data. Use your own Forerunner, link the repository and choose Work together.",
    });

    const missing = await lookupInstallHuman(
      store,
      installIdentitySelectors({ env, config: minimalConfig(shared, { humanId: "ghost" }) }),
    );
    expect(missing).toEqual({ kind: "foreign", humans: 2, why: "config" });
    expect(describeIdentityCheck(missing).ok).toBe(false);
    expect(await store.human.count()).toBe(2);
  });

  it("a refused start closes the private memory index it opened", async () => {
    const indexUrl = `sqlite:${join(home("fr-identity-index-"), "private.sqlite")}`;
    await expect(
      compose(home("fr-identity-refused-index-"), shared, clock, { privateIndexUrl: indexUrl }),
    ).rejects.toSatisfy((e: unknown) => code(e) === "identity_ambiguous");
    expect(closedIndexes).toContain(indexUrl);
  });

  it("a recorded humanId that names nobody falls through to the configured email, never to another row", async () => {
    // The install that moved to this store (fr setup --state-url ... --email ...): config.json
    // still carries the id the daemon recorded on the old store. Its email binds the row that
    // has it, or creates the install's own human; the stale id is reported, never another row.
    const env = { [HUMAN_ENV]: "" };
    const humans = await store.human.count();
    const asM = await compose(home("fr-identity-stale-m-"), shared, clock, {
      config: minimalConfig(shared, { humanId: "stale-from-sqlite", humanEmail: "m@example.test" }),
    });
    open.push(asM);
    expect(asM.human.id).toBe(mId);
    expect(asM.identity).toEqual({
      humanId: mId,
      source: "email",
      selector: "m@example.test",
      staleConfigHumanId: "stale-from-sqlite",
    });
    const cfg = minimalConfig(shared, {
      humanName: "K2",
      humanEmail: "k2@example.test",
      humanId: "stale-from-sqlite",
    });
    // w8-own-devices (W8-own-2): an email that names nobody here makes no new human on a store
    // that holds people; the start is refused in words instead.
    await expect(
      compose(home("fr-identity-stale-join-"), shared, clock, { config: cfg }),
    ).rejects.toSatisfy((e: unknown) => code(e) === "identity_foreign");
    expect(await store.human.count()).toBe(humans);
    // Without an email the stale id stays a refusal: nothing names this install's human.
    await expect(
      compose(home("fr-identity-stale-none-"), shared, clock, {
        config: minimalConfig(shared, { humanId: "stale-from-sqlite" }),
      }),
    ).rejects.toSatisfy((e: unknown) => code(e) === "identity_foreign");
    // FORERUNNER_HUMAN is given per start and stays strict.
    await expect(
      compose(home("fr-identity-stale-env-"), shared, clock, {
        env: { [HUMAN_ENV]: "stale-from-sqlite" },
        config: minimalConfig(shared, { humanEmail: "m@example.test" }),
      }),
    ).rejects.toSatisfy((e: unknown) => code(e) === "not_found");
    expect(await store.human.count()).toBe(humans);
    // fr doctor says what the next start does, naming the stale id.
    const lookup = await lookupInstallHuman(
      store,
      installIdentitySelectors({
        env,
        config: minimalConfig(shared, {
          humanId: "stale-from-sqlite",
          humanEmail: "j@example.test",
        }),
      }),
    );
    expect(lookup).toMatchObject({
      kind: "bound",
      source: "email",
      human: { id: jId },
      staleConfigHumanId: "stale-from-sqlite",
    });
    const check = describeIdentityCheck(lookup);
    expect(check.ok).toBe(true);
    expect(check.detail).toContain("stale-from-sqlite");
    expect(check.detail).toContain("names nobody");
    expect(check.detail).toContain("J <j@example.test>");
    // Without a store yet (fr doctor before the daemon's first start, or the data folder lost):
    // config.json's recorded id names nobody and the start creates the human again, the id
    // reported (U-050); the environment's selector stays strict; an email or nothing is
    // "created at the daemon's first start".
    const noStore = await lookupInstallHuman(
      EMPTY_HUMAN_STORE,
      installIdentitySelectors({ env, config: minimalConfig(shared, { humanId: "h-123" }) }),
    );
    expect(noStore).toEqual({ kind: "none", email: null, humans: 0, staleConfigHumanId: "h-123" });
    expect(describeIdentityCheck(noStore)).toMatchObject({ ok: true });
    expect(
      await lookupInstallHuman(
        EMPTY_HUMAN_STORE,
        installIdentitySelectors({ env: { [HUMAN_ENV]: "h-123" }, config: null }),
      ),
    ).toEqual({ kind: "not_found", selector: "h-123", source: "env" });
    expect(
      await lookupInstallHuman(
        EMPTY_HUMAN_STORE,
        installIdentitySelectors({
          env,
          config: minimalConfig(shared, { humanEmail: "a@b.test" }),
        }),
      ),
    ).toEqual({ kind: "none", email: "a@b.test", humans: 0 });
    expect(
      await lookupInstallHuman(EMPTY_HUMAN_STORE, installIdentitySelectors({ env, config: null })),
    ).toEqual({ kind: "none", email: null, humans: 0 });
  });
  it("a refusal names only steps the installed app has, never an fr command (U-050)", async () => {
    // A recorded id that names nobody on a store that holds other people: another person's
    // data, refused in one sentence a person can follow (W8-own-2).
    const foreign = await compose(home("fr-identity-refusal-words-"), shared, clock, {
      config: minimalConfig(shared, { humanId: "stale-from-elsewhere" }),
    }).then(
      () => null,
      (e: unknown) => e,
    );
    expect(code(foreign)).toBe("identity_foreign");
    expect((foreign as Error).message).toBe(
      "This computer points at another person's Forerunner data. Use your own Forerunner, link the repository and choose Work together.",
    );
    // A FORERUNNER_HUMAN that names nobody stays not_found, with steps the installed app has.
    const refused = await compose(home("fr-identity-refusal-env-"), shared, clock, {
      env: { [HUMAN_ENV]: "stale-from-elsewhere" },
    }).then(
      () => null,
      (e: unknown) => e,
    );
    expect(code(refused)).toBe("not_found");
    const message = (refused as Error).message;
    expect(message).not.toMatch(/\bfr (setup|doctor)\b/);
    expect(message).toContain(HUMAN_ENV);
    expect(message).toContain("config.json");
    const ambiguous = await compose(home("fr-identity-refusal-ambiguous-"), shared, clock).then(
      () => null,
      (e: unknown) => e,
    );
    expect(code(ambiguous)).toBe("identity_ambiguous");
    expect((ambiguous as Error).message).not.toMatch(/\bfr (setup|doctor)\b/);
  });
});

describe("install identity on a single-human store", () => {
  const clock = new SimulatedClock("2026-10-23T09:00:00Z");
  const open: RuntimeApp[] = [];
  afterAll(async () => {
    for (const rt of open) await rt.close();
  });

  it("a solo install creates its human on first run and finds it again without a selector", async () => {
    const solo = `sqlite:${join(home("fr-identity-solo-"), "state.sqlite")}`;
    // w8-own-devices (W8-own-1): only the install that created the human finds it without a
    // selector (its record); before, any second install on the store bound it as "the only".
    const soloHome = home("fr-identity-solo-a-");
    const first = await compose(soloHome, solo, clock, {
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
    });
    open.push(first);
    expect(first.identity).toEqual({ humanId: first.human.id, source: "created", selector: null });
    expect(first.human.name).toBe("J");
    const second = await compose(soloHome, solo, clock);
    open.push(second);
    expect(second.human.id).toBe(first.human.id);
    expect(second.agent.id).toBe(first.agent.id);
    expect(second.identity).toEqual({ humanId: first.human.id, source: "only", selector: null });
    expect(await second.store.human.count()).toBe(1);
  });

  it("an install started from its config.json records the bound human there, never an override", async () => {
    const solo = `sqlite:${join(home("fr-identity-record-"), "state.sqlite")}`;
    const installHome = home("fr-identity-record-home-");
    const env = { FORERUNNER_HOME: installHome };
    const dirs = appDirs({ env });
    mkdirSync(dirs.config, { recursive: true });
    const file = configPath(dirs);
    writeFileSync(
      file,
      `${JSON.stringify(minimalConfig(solo, { humanName: "J", humanEmail: "j@solo.test" }))}\n`,
    );
    const rt = await compose(installHome, solo, clock, { config: undefined });
    open.push(rt);
    expect(rt.config?.humanEmail).toBe("j@solo.test");
    expect(rt.identity.source).toBe("created");
    const written = JSON.parse(readFileSync(file, "utf8")) as SetupConfig;
    expect(written.humanId).toBe(rt.human.id);
    expect(written.humanEmail).toBe("j@solo.test");

    // An override from the environment binds this start only; the file keeps its own id.
    const other = await rt.store.human.insert({ name: "Guest", email: "g@solo.test", ...HUMAN });
    const overridden = await compose(installHome, solo, clock, {
      config: undefined,
      env: { [HUMAN_ENV]: other.id },
    });
    open.push(overridden);
    expect(overridden.human.id).toBe(other.id);
    expect((JSON.parse(readFileSync(file, "utf8")) as SetupConfig).humanId).toBe(rt.human.id);
    // Without the override the recorded id binds, not the store's first row or the email.
    const back = await compose(installHome, solo, clock, { config: undefined });
    open.push(back);
    expect(back.human.id).toBe(rt.human.id);
    expect(back.identity.source).toBe("config");
  });

  it("a wiped store with a recorded humanId starts again by email and records the new id", async () => {
    // The data directory is gone, the config directory is not: config.json names a human the
    // fresh store does not hold. The start creates the install's own human from the configured
    // email and overwrites the stale id, instead of refusing until the file is edited by hand.
    const fresh = `sqlite:${join(home("fr-identity-wiped-"), "state.sqlite")}`;
    const installHome = home("fr-identity-wiped-home-");
    const env = { FORERUNNER_HOME: installHome };
    const dirs = appDirs({ env });
    mkdirSync(dirs.config, { recursive: true });
    const file = configPath(dirs);
    writeFileSync(
      file,
      `${JSON.stringify(minimalConfig(fresh, { humanName: "J", humanEmail: "j@solo.test", humanId: "stale-before-the-wipe" }))}\n`,
    );
    const rt = await compose(installHome, fresh, clock, { config: undefined });
    open.push(rt);
    expect(rt.identity.source).toBe("created");
    expect(rt.identity.staleConfigHumanId).toBe("stale-before-the-wipe");
    expect(rt.human.name).toBe("J");
    expect((await rt.store.human.mustGet(rt.human.id)).email).toBe("j@solo.test");
    expect(await rt.store.human.count()).toBe(1);
    expect((JSON.parse(readFileSync(file, "utf8")) as SetupConfig).humanId).toBe(rt.human.id);
    const again = await compose(installHome, fresh, clock, { config: undefined });
    open.push(again);
    expect(again.identity).toEqual({
      humanId: rt.human.id,
      source: "config",
      selector: rt.human.id,
    });
  });

  it("a lost data folder with the settings kept: the service recreates the human and agent and starts (U-050)", async () => {
    // The installed app: the setup assistant writes config.json without an email, the daemon
    // records the human it created there, then the data folder (state.sqlite) is lost. The next
    // start refused with "run fr setup --human-id", a command the installed app does not have.
    const installHome = home("fr-identity-lostdata-");
    const env = { FORERUNNER_HOME: installHome };
    const dirs = appDirs({ env });
    const stateUrl = `sqlite:${join(dirs.data, "state.sqlite")}`;
    mkdirSync(dirs.config, { recursive: true });
    mkdirSync(dirs.data, { recursive: true });
    const file = configPath(dirs);
    writeFileSync(file, `${JSON.stringify(minimalConfig(stateUrl, { humanName: "Joel" }))}\n`);
    const before = await compose(installHome, stateUrl, clock, { config: undefined });
    const lostHumanId = before.human.id;
    expect((JSON.parse(readFileSync(file, "utf8")) as SetupConfig).humanId).toBe(lostHumanId);
    await before.close();
    rmSync(dirs.data, { recursive: true, force: true });

    const after = await compose(installHome, stateUrl, clock, { config: undefined });
    open.push(after);
    expect(after.identity).toMatchObject({
      source: "created",
      staleConfigHumanId: lostHumanId,
    });
    expect(after.human.id).not.toBe(lostHumanId);
    expect(after.human.name).toBe("Joel");
    expect(after.agent.id).toEqual(expect.any(String));
    expect(await after.store.agent.principals(after.human.id)).toHaveLength(1);
    // The new id is recorded, so the start after this one binds by it.
    expect((JSON.parse(readFileSync(file, "utf8")) as SetupConfig).humanId).toBe(after.human.id);
    const third = await compose(installHome, stateUrl, clock, { config: undefined });
    open.push(third);
    expect(third.identity).toMatchObject({ source: "config", humanId: after.human.id });
  });

  it("fr setup persists the selector and keeps it across later runs", async () => {
    const installHome = home("fr-identity-setup-");
    const env = { FORERUNNER_HOME: installHome };
    const dirs = appDirs({ env });
    const first = await runSetup(new MemoryVault(), {
      nonInteractive: true,
      dirs,
      env,
      humanName: "J",
      humanEmail: "J@Example.test",
      humanId: "h-123",
    });
    expect(first.config.humanEmail).toBe("j@example.test");
    expect(first.config.humanId).toBe("h-123");
    expect(existsSync(configPath(dirs))).toBe(true);
    const later = await runSetup(new MemoryVault(), { nonInteractive: true, dirs, env });
    expect(later.config.humanEmail).toBe("j@example.test");
    expect(later.config.humanId).toBe("h-123");
    await expect(
      runSetup(new MemoryVault(), { nonInteractive: true, dirs, env, humanEmail: "not-an-email" }),
    ).rejects.toSatisfy((e: unknown) => code(e) === "validation");
  });
});

describe("w8-own-devices, wave 8: one person's data per store (W8-own-1, W8-own-2)", () => {
  // D9 (D-W8-1): every person runs their own Forerunner on their own computer; a second person
  // pointed at someone's store is refused in words, never bound as the store's one human, never
  // renamed into it, and following the words never makes a third person there.
  const clock = new SimulatedClock("2026-11-30T08:00:00Z");
  const open: RuntimeApp[] = [];
  afterAll(async () => {
    for (const rt of open) await rt.close();
  });

  /** An install in the app's order: the setup assistant's config.json, no store url option. */
  function installAt(prefix: string, config: Partial<SetupConfig>) {
    const installHome = home(prefix);
    const env = { FORERUNNER_HOME: installHome };
    const dirs = appDirs({ env });
    mkdirSync(dirs.config, { recursive: true });
    mkdirSync(dirs.data, { recursive: true });
    const ownStore = `sqlite:${join(dirs.data, "state.sqlite")}`;
    writeFileSync(configPath(dirs), `${JSON.stringify(minimalConfig(ownStore, config))}\n`);
    const start = (extraEnv: Record<string, string> = {}) =>
      compose(installHome, ownStore, clock, {
        stateUrl: undefined,
        config: undefined,
        env: { FORERUNNER_HOME: installHome, ...extraEnv },
      });
    return { installHome, dirs, ownStore, start };
  }

  const refusal = (e: unknown) => ({
    code: code(e),
    message: e instanceof Error ? e.message : String(e),
  });

  it("a second Forerunner pointed at Ada's data is refused in words; nothing is renamed or made, and Ada's own devices still bind", async () => {
    const ada = installAt("fr-own-ada-", { humanName: "Ada" });
    const first = await ada.start();
    expect(first.identity.source).toBe("created");
    const adaId = first.human.id;
    const adaAgent = first.agent.id;
    await first.close();

    // Bob's own Forerunner, set up with his name (the setup assistant records no email), and
    // FORERUNNER_STATE_URL pointed at Ada's store.
    const bob = installAt("fr-own-bob-", { humanName: "Bob" });
    const refused = await bob.start({ FORERUNNER_STATE_URL: ada.ownStore }).then(
      () => null,
      (e: unknown) => e,
    );
    // w8g-own-devices (W8f-left-68): Bob's install has no record yet, so nothing tells it from
    // Ada's own install from before the record: D-W8-1's sentence says what she would set.
    expect(refusal(refused)).toEqual({
      code: "identity_foreign",
      message: `This computer points at another person's Forerunner data. Use your own Forerunner, link the repository and choose Work together. If this is your own data from an earlier Forerunner, set FORERUNNER_HUMAN to ${adaId}, your id there, then start Forerunner again.`,
    });
    const adaStore = await openStore({ url: ada.ownStore, clock });
    try {
      expect(await adaStore.human.count()).toBe(1);
      expect((await adaStore.human.mustGet(adaId)).name).toBe("Ada");
      expect((await adaStore.agent.principals(adaId)).map((a) => a.id)).toEqual([adaAgent]);
      // Bob's settings record nobody: the refusal wrote nothing anywhere.
      expect((JSON.parse(readFileSync(configPath(bob.dirs), "utf8")) as SetupConfig).humanId).toBe(
        undefined,
      );
      expect(existsSync(join(bob.dirs.config, "install-human.json"))).toBe(false);

      // Following the old remedy (an email in config.json) never makes a third person: it is
      // the same refusal, and Ada's store still holds Ada alone.
      const cfg = JSON.parse(readFileSync(configPath(bob.dirs), "utf8")) as SetupConfig;
      writeFileSync(
        configPath(bob.dirs),
        `${JSON.stringify({ ...cfg, humanEmail: "bob@example.test" })}\n`,
      );
      const byEmail = await bob.start({ FORERUNNER_STATE_URL: ada.ownStore }).then(
        () => null,
        (e: unknown) => e,
      );
      expect(refusal(byEmail).code).toBe("identity_foreign");
      expect(await adaStore.human.count()).toBe(1);
      // fr doctor says the same sentence before any start.
      const check = describeIdentityCheck(
        await lookupInstallHuman(
          adaStore,
          installIdentitySelectors({ env: {}, config: { ...cfg, humanEmail: undefined } }),
        ),
      );
      expect(check).toEqual({
        ok: false,
        detail: `This computer points at another person's Forerunner data. Use your own Forerunner, link the repository and choose Work together. If this is your own data from an earlier Forerunner, set FORERUNNER_HUMAN to ${adaId}, your id there, then start Forerunner again.`,
      });

      // Following the words (his own Forerunner): his own store, his own person; Ada's unchanged.
      writeFileSync(configPath(bob.dirs), `${JSON.stringify(cfg)}\n`);
      const own = await bob.start();
      open.push(own);
      expect(own.identity.source).toBe("created");
      expect(own.human.name).toBe("Bob");
      expect(await own.store.human.count()).toBe(1);
      expect(await adaStore.human.count()).toBe(1);

      // Ada's own second computer names her and binds; her own restart binds by its record.
      const second = await compose(home("fr-own-ada-laptop-"), ada.ownStore, clock, {
        env: { [HUMAN_ENV]: adaId },
      });
      open.push(second);
      expect(second.human.id).toBe(adaId);
      expect(second.agent.id).toBe(adaAgent);
      const again = await ada.start();
      open.push(again);
      expect(again.human.id).toBe(adaId);
      expect(await adaStore.human.count()).toBe(1);
    } finally {
      await adaStore.close();
    }
  });

  it("the store's one human binds without a selector only for the install that created it", async () => {
    const shared = `sqlite:${join(home("fr-own-only-"), "state.sqlite")}`;
    const creatorHome = home("fr-own-only-a-");
    const first = await compose(creatorHome, shared, clock, { identity: { humanName: "Ada" } });
    expect(first.identity.source).toBe("created");
    await first.close();
    // Another install with no settings at all, handed the same store: not "the only human".
    const other = await compose(home("fr-own-only-b-"), shared, clock).then(
      () => null,
      (e: unknown) => e,
    );
    expect(refusal(other).code).toBe("identity_foreign");
    // The creator's own restart binds it again, from the record in its settings folder.
    const back = await compose(creatorHome, shared, clock);
    open.push(back);
    expect(back.identity).toEqual({ humanId: first.human.id, source: "only", selector: null });
    expect(await back.store.human.count()).toBe(1);
  });

  it("an install from before the record still binds the one human of its own default store and records it", async () => {
    const installHome = home("fr-own-legacy-");
    const env = { FORERUNNER_HOME: installHome };
    const dirs = appDirs({ env });
    mkdirSync(dirs.data, { recursive: true });
    const ownStore = `sqlite:${join(dirs.data, "state.sqlite")}`;
    const seeded = await openStore({ url: ownStore, clock });
    const ada = await seeded.human.insert({ name: "Ada", email: "", ...HUMAN });
    await seeded.close();
    const rt = await compose(installHome, ownStore, clock);
    open.push(rt);
    expect(rt.identity).toEqual({ humanId: ada.id, source: "only", selector: null });
    expect(
      JSON.parse(readFileSync(join(dirs.config, "install-human.json"), "utf8")) as unknown,
    ).toEqual({ humanId: ada.id });
  });
});

describe("w8f-own-devices, wave 8: an install from before the record on a store of its own binds its own human (W8e-left-32)", () => {
  // The identity guard's upgrade path: an install with no install-human.json, no humanId or
  // humanEmail in config.json and a store other than its default SQLite path (its own Postgres;
  // a second sqlite file stands in for it, ADR 0024) was refused as another person's data.
  const clock = new SimulatedClock("2026-11-30T08:00:00Z");
  const open: RuntimeApp[] = [];
  afterAll(async () => {
    for (const rt of open) await rt.close();
  });

  /** POST /setup/profile as Settings > Your name sends it, through the daemon's own app. */
  async function profile(rt: RuntimeApp, body: Record<string, unknown>) {
    const { app, token } = createDaemonApp(rt);
    const res = await app.request("/setup/profile", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  }

  /** The install's earlier life on its own store: it made Ada and registered this computer. */
  async function earlierLife(prefix: string) {
    const installHome = home(prefix);
    const storeUrl = `sqlite:${join(home(`${prefix}data-`), "own.sqlite")}`;
    const remote = { enabled: true, deviceName: "ada-laptop" };
    const first = await compose(installHome, storeUrl, clock, {
      identity: { humanName: "Ada" },
      remote,
    });
    const ada = first.human.id;
    const deviceId = first.sessionDeviceId();
    await first.close();
    // From before the record: no install-human.json.
    const dirs = appDirs({ env: { FORERUNNER_HOME: installHome } });
    rmSync(join(dirs.config, "install-human.json"), { force: true });
    return { installHome, storeUrl, remote, ada, deviceId, dirs };
  }

  it("no record and no selector: its own device row on the store binds its own human, never the refusal", async () => {
    const was = await earlierLife("fr-own-pg-");
    const again = await compose(was.installHome, was.storeUrl, clock, { remote: was.remote });
    open.push(again);
    expect(again.human.id).toBe(was.ada);
    expect(again.identity).toEqual({ humanId: was.ada, source: "only", selector: null });
    expect(again.sessionDeviceId()).toBe(was.deviceId);
    expect(await again.store.human.count()).toBe(1);
  });

  it("bound from config.json's humanId, as its earlier starts recorded it: bound, and its own name is its to change", async () => {
    const was = await earlierLife("fr-own-pg-cfg-");
    const again = await compose(was.installHome, was.storeUrl, clock, {
      config: minimalConfig(was.storeUrl, { humanId: was.ada }),
    });
    open.push(again);
    expect(again.identity).toEqual({ humanId: was.ada, source: "config", selector: was.ada });
    expect(again.humanMadeHere).toBe(true);
  });

  // fixup-w8f-own-devices (review finding 2): an install bound only by its own device row there
  // read humanMadeHere false, so Settings > Your name on the person's only computer said "made on
  // your other computer" and saved nothing, on every start. The human's first desktop row on the
  // store is the computer that made them: that install renames its person however it binds; the
  // person's other computer, whose row came later, renames nobody however it binds.
  it("bound by its own device row, the first its person has there: her name is hers to change, also after a restart", async () => {
    const was = await earlierLife("fr-own-pg-name-");
    const again = await compose(was.installHome, was.storeUrl, clock, { remote: was.remote });
    expect(again.identity).toEqual({ humanId: was.ada, source: "only", selector: null });
    expect(again.humanMadeHere).toBe(true);
    const saved = await profile(again, { name: "Ada Lovelace" });
    expect(saved).toMatchObject({ status: 200, body: { name: "Ada Lovelace" } });
    expect((await again.store.human.mustGet(was.ada)).name).toBe("Ada Lovelace");
    await again.close();
    // w8g-own-devices (W8f-left-9): a start whose row is her first records that this install made
    // her (before: nothing was recorded); the next start reads the record and says the same.
    expect(existsSync(join(was.dirs.config, "install-human.json"))).toBe(true);
    const restarted = await compose(was.installHome, was.storeUrl, clock, { remote: was.remote });
    open.push(restarted);
    expect(restarted.human.name).toBe("Ada Lovelace");
    expect(restarted.humanMadeHere).toBe(true);
    // Named by FORERUNNER_HUMAN for one start, it is still the computer that made her.
    const byEnv = await compose(was.installHome, was.storeUrl, clock, {
      remote: was.remote,
      env: { FORERUNNER_HOME: was.installHome, [HUMAN_ENV]: was.ada },
    });
    open.push(byEnv);
    expect(byEnv.identity.source).toBe("env");
    expect(byEnv.humanMadeHere).toBe(true);
  });

  it("her other computer, whose device row there came later, renames nobody however it binds", async () => {
    const was = await earlierLife("fr-own-pg-two-");
    const laptopHome = home("fr-own-pg-laptop-");
    const laptopRemote = { enabled: true, deviceName: "ada-laptop" };
    // Its first start names her for that start and registers its own desktop row.
    const firstStart = await compose(laptopHome, was.storeUrl, clock, {
      remote: laptopRemote,
      env: { FORERUNNER_HOME: laptopHome, [HUMAN_ENV]: was.ada },
    });
    expect(firstStart.human.id).toBe(was.ada);
    expect(firstStart.humanMadeHere).toBe(false);
    const laptopDevice = firstStart.sessionDeviceId();
    expect(laptopDevice).not.toBeNull();
    expect(laptopDevice).not.toBe(was.deviceId);
    await firstStart.close();
    // Later starts with no selector bind her through its own (later) row: still not made here.
    const byRow = await compose(laptopHome, was.storeUrl, clock, { remote: laptopRemote });
    expect(byRow.identity).toEqual({ humanId: was.ada, source: "only", selector: null });
    expect(byRow.humanMadeHere).toBe(false);
    const refused = await profile(byRow, { name: "Ada Lovelace" });
    expect(refused).toEqual({
      status: 403,
      body: {
        code: "tool_not_allowed",
        message:
          "This computer uses Forerunner data made on your other computer, so your name is changed there.",
        details: {},
      },
    });
    expect((await byRow.store.human.mustGet(was.ada)).name).toBe("Ada");
    await byRow.close();
    // Bound by config.json's humanId (what an app start records after such a bind): the same.
    const byConfig = await compose(laptopHome, was.storeUrl, clock, {
      remote: laptopRemote,
      config: minimalConfig(was.storeUrl, { humanId: was.ada }),
    });
    expect(byConfig.identity.source).toBe("config");
    expect(byConfig.humanMadeHere).toBe(false);
    expect((await profile(byConfig, { name: "Ada Lovelace" })).status).toBe(403);
    await byConfig.close();
    // The computer that made her still renames her with the laptop's row on the store.
    const maker = await compose(was.installHome, was.storeUrl, clock, { remote: was.remote });
    open.push(maker);
    expect(maker.humanMadeHere).toBe(true);
    expect((await profile(maker, { name: "Ada Lovelace" })).status).toBe(200);
  });

  it("a fresh install pointed at that store (no record, no device row there) is still refused in D-W8-1's words", async () => {
    const was = await earlierLife("fr-own-pg-other-");
    const stranger = home("fr-own-pg-stranger-");
    const refused = await compose(stranger, was.storeUrl, clock).then(
      () => null,
      (e: unknown) => e,
    );
    expect(code(refused)).toBe("identity_foreign");
    // w8g-own-devices (W8f-left-68): still refused, and since nothing tells this install from the
    // person's own install from before the record, the refusal says what to set to open it.
    expect((refused as Error).message).toBe(
      `This computer points at another person's Forerunner data. Use your own Forerunner, link the repository and choose Work together. If this is your own data from an earlier Forerunner, set FORERUNNER_HUMAN to ${was.ada}, your id there, then start Forerunner again.`,
    );
  });
});

// w8g-own-devices, wave 8 (W8f-left-9, W8f-left-10; never cut): the person's own computer read
// "not made here", and Settings > Your name answered "This computer uses Forerunner data made on
// your other computer, so your name is changed there.", (a) after the person revoked this
// computer's first desktop row in Settings > Devices (it registers a new row and key at its next
// start, and the first row then read as another computer's), and (W8f-left-10) where the human
// had no desktop row on the store and the app's start was bound by FORERUNNER_HUMAN. Now compose
// writes the install record at a start whose row is the human's first, the first row is compared
// by key whether revoked or not, and a start reads the first row again once its own row is
// registered. No store change (the mark lives in the settings folder).
describe("w8g-own-devices, wave 8: your own computer is never the other computer (W8f-left-9, W8f-left-10)", () => {
  const clock = new SimulatedClock("2026-12-01T08:00:00Z");
  const open: RuntimeApp[] = [];
  afterAll(async () => {
    for (const rt of open) await rt.close().catch(() => undefined);
  });
  const NAME_MADE_ELSEWHERE =
    "This computer uses Forerunner data made on your other computer, so your name is changed there.";

  /** POST /setup/profile as Settings > Your name sends it, through the daemon's own app. */
  async function profile(rt: RuntimeApp, body: Record<string, unknown>) {
    const { app, token } = createDaemonApp(rt);
    const res = await app.request("/setup/profile", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  }

  /** Ada's computer made her on a store of its own (its own Postgres), from before the record. */
  async function maker(prefix: string) {
    const installHome = home(prefix);
    const storeUrl = `sqlite:${join(home(`${prefix}data-`), "own.sqlite")}`;
    const remote = { enabled: true, deviceName: "ada-desk" };
    const first = await compose(installHome, storeUrl, clock, {
      identity: { humanName: "Ada" },
      remote,
    });
    const ada = first.human.id;
    const deviceId = first.sessionDeviceId() as string;
    await first.close();
    const dirs = appDirs({ env: { FORERUNNER_HOME: installHome } });
    rmSync(join(dirs.config, "install-human.json"), { force: true });
    // Its app recorded her id in config.json after its first bind.
    const config = minimalConfig(storeUrl, { humanId: ada });
    return { installHome, storeUrl, remote, ada, deviceId, dirs, config };
  }
  const recorded = (dirs: { config: string }) => {
    const file = join(dirs.config, "install-human.json");
    return existsSync(file)
      ? (JSON.parse(readFileSync(file, "utf8")) as { humanId?: string }).humanId
      : undefined;
  };

  it("a start whose row is her first writes the install record; after she revoked that row it still renames her, also after a restart", async () => {
    const was = await maker("fr-w8g-own-rec-");
    const again = await compose(was.installHome, was.storeUrl, clock, {
      remote: was.remote,
      config: was.config,
    });
    expect(again.humanMadeHere).toBe(true);
    // The record now says this install made her.
    expect(recorded(was.dirs)).toBe(was.ada);
    // Settings > Devices: she revokes this computer's row.
    const row = await again.store.device.mustGet(was.deviceId);
    await again.store.device.revoke(row.id, row.version);
    await again.close();
    // Its next start registers a new row; it still made her.
    const after = await compose(was.installHome, was.storeUrl, clock, {
      remote: was.remote,
      config: was.config,
    });
    open.push(after);
    expect(after.sessionDeviceId()).not.toBe(was.deviceId);
    expect(after.humanMadeHere).toBe(true);
    expect(await profile(after, { name: "Ada Lovelace" })).toMatchObject({
      status: 200,
      body: { name: "Ada Lovelace" },
    });
  });

  it("a first row revoked before this version (no record yet): the first start after it still made her, and keeps it", async () => {
    const was = await maker("fr-w8g-own-revoked-");
    // The revoke came before any start wrote a record: the identity file still names that row.
    const store = await openStore({ url: was.storeUrl, clock });
    const row = await store.device.mustGet(was.deviceId);
    await store.device.revoke(row.id, row.version);
    await store.close();
    const after = await compose(was.installHome, was.storeUrl, clock, {
      remote: was.remote,
      config: was.config,
    });
    expect(after.humanMadeHere).toBe(true);
    expect(after.sessionDeviceId()).not.toBe(was.deviceId);
    expect(recorded(was.dirs)).toBe(was.ada);
    expect((await profile(after, { name: "Ada L." })).status).toBe(200);
    await after.close();
    const restarted = await compose(was.installHome, was.storeUrl, clock, {
      remote: was.remote,
      config: was.config,
    });
    open.push(restarted);
    expect(restarted.humanMadeHere).toBe(true);
  });

  it("a computer she revoked that did not make her stays her other computer", async () => {
    const was = await maker("fr-w8g-own-laptop-");
    const laptopHome = home("fr-w8g-own-laptop-home-");
    const laptopRemote = { enabled: true, deviceName: "ada-laptop" };
    const laptop = await compose(laptopHome, was.storeUrl, clock, {
      remote: laptopRemote,
      config: was.config,
    });
    expect(laptop.humanMadeHere).toBe(false);
    const row = await laptop.store.device.mustGet(laptop.sessionDeviceId() as string);
    await laptop.store.device.revoke(row.id, row.version);
    await laptop.close();
    const again = await compose(laptopHome, was.storeUrl, clock, {
      remote: laptopRemote,
      config: was.config,
    });
    open.push(again);
    expect(again.humanMadeHere).toBe(false);
    expect(recorded(appDirs({ env: { FORERUNNER_HOME: laptopHome } }))).toBeUndefined();
    expect(await profile(again, { name: "Ada Lovelace" })).toMatchObject({
      status: 403,
      body: { message: NAME_MADE_ELSEWHERE },
    });
  });

  it("W8f-left-10: an app start bound by FORERUNNER_HUMAN on a store with no desktop row of hers registers its row first and renames her; a start with no row stays as it was", async () => {
    const dataHome = home("fr-w8g-own-env-data-");
    const storeUrl = `sqlite:${join(dataHome, "own.sqlite")}`;
    // A command-line one-shot made her there: no desktop row.
    const oneShot = await compose(home("fr-w8g-own-env-cli-"), storeUrl, clock, {
      identity: { humanName: "Ada" },
    });
    const ada = oneShot.human.id;
    expect(await oneShot.store.device.list({ owner_human_id: ada })).toEqual([]);
    await oneShot.close();
    // Another start with no desktop row of its own (a one-shot, a test home): unchanged.
    const cliHome = home("fr-w8g-own-env-cli2-");
    const cli = await compose(cliHome, storeUrl, clock, {
      env: { FORERUNNER_HOME: cliHome, [HUMAN_ENV]: ada },
    });
    expect(cli.humanMadeHere).toBe(false);
    await cli.close();
    // The desktop app's start: its own row is her first there.
    const deskHome = home("fr-w8g-own-env-desk-");
    const desk = await compose(deskHome, storeUrl, clock, {
      remote: { enabled: true, deviceName: "ada-desk" },
      env: { FORERUNNER_HOME: deskHome, [HUMAN_ENV]: ada },
    });
    open.push(desk);
    expect(desk.identity.source).toBe("env");
    expect(desk.humanMadeHere).toBe(true);
    expect(recorded(appDirs({ env: { FORERUNNER_HOME: deskHome } }))).toBe(ada);
    expect(await profile(desk, { name: "Ada Lovelace" })).toMatchObject({
      status: 200,
      body: { name: "Ada Lovelace" },
    });
  });
});

// w8g-own-devices, wave 8 (W8f-left-68, never cut): an install from before the install record, on
// a store of its own (its own Postgres), with no humanId or humanEmail in config.json and no
// desktop row of its own there, was refused only with D-W8-1's sentence, which told the person
// their own data was someone else's and gave no way to open it. Nothing tells that install from
// another person's, so the refusal stands and now says what to set; a record naming someone else
// and an email naming nobody keep D-W8-1's sentence alone; an install that names no human still
// opens nothing.
describe("w8g-own-devices, wave 8: your own data from before says what to set (W8f-left-68)", () => {
  const clock = new SimulatedClock("2026-12-01T09:00:00Z");
  const open: RuntimeApp[] = [];
  afterAll(async () => {
    for (const rt of open) await rt.close().catch(() => undefined);
  });
  const D_W8_1 =
    "This computer points at another person's Forerunner data. Use your own Forerunner, link the repository and choose Work together.";
  // w8h-own-devices-rest (W8g-od2-humanhint; changed for the design): the hint names the value.
  const withHint = (humanId: string) =>
    `This computer points at another person's Forerunner data. Use your own Forerunner, link the repository and choose Work together. If this is your own data from an earlier Forerunner, set FORERUNNER_HUMAN to ${humanId}, your id there, then start Forerunner again.`;
  const refusedWith = (p: Promise<unknown>) =>
    p.then(
      () => null,
      (e: unknown) => ({ code: code(e), message: e instanceof Error ? e.message : String(e) }),
    );

  it("her own store from before the record, with no settings naming her and no device row: refused with what to set; set, her project opens", async () => {
    const installHome = home("fr-w8g-own-data-");
    const storeUrl = `sqlite:${join(home("fr-w8g-own-data-store-"), "own.sqlite")}`;
    // Her earlier Forerunner made her there with no device row (no services ran).
    const first = await compose(installHome, storeUrl, clock, {
      identity: { humanName: "Ada", email: "ada@example.test" },
    });
    const ada = first.human.id;
    const project = await first.store.project.insert({ name: "Club site", goal: "Menus" });
    expect(await first.store.device.list({ owner_human_id: ada })).toEqual([]);
    await first.close();
    const dirs = appDirs({ env: { FORERUNNER_HOME: installHome } });
    rmSync(join(dirs.config, "install-human.json"), { force: true });

    expect(await refusedWith(compose(installHome, storeUrl, clock))).toEqual({
      code: "identity_foreign",
      message: withHint(ada),
    });
    // fr doctor says the same before any start; nothing was bound or recorded.
    const store = await openStore({ url: storeUrl, clock });
    try {
      expect(
        describeIdentityCheck(
          await lookupInstallHuman(store, installIdentitySelectors({ env: {} })),
        ),
      ).toEqual({ ok: false, detail: withHint(ada) });
      expect(await store.human.count()).toBe(1);
    } finally {
      await store.close();
    }
    expect(existsSync(join(dirs.config, "install-human.json"))).toBe(false);

    // She sets FORERUNNER_HUMAN to the id the refusal named: her project opens.
    const named = await compose(installHome, storeUrl, clock, {
      env: { FORERUNNER_HOME: installHome, [HUMAN_ENV]: ada },
    });
    open.push(named);
    expect(named.human.id).toBe(ada);
    expect((await named.store.project.mustGet(project.id)).name).toBe("Club site");
  });

  it("an install that made someone else, or names an email nobody has there, keeps D-W8-1's sentence alone", async () => {
    const adaHome = home("fr-w8g-own-data-ada-");
    const adaStore = `sqlite:${join(home("fr-w8g-own-data-ada-store-"), "own.sqlite")}`;
    await (await compose(adaHome, adaStore, clock, { identity: { humanName: "Ada" } })).close();
    // Bob's own Forerunner made Bob on his own store (its record names Bob).
    const bobHome = home("fr-w8g-own-data-bob-");
    const bobStore = `sqlite:${join(home("fr-w8g-own-data-bob-store-"), "own.sqlite")}`;
    await (await compose(bobHome, bobStore, clock, { identity: { humanName: "Bob" } })).close();
    expect(await refusedWith(compose(bobHome, adaStore, clock))).toEqual({
      code: "identity_foreign",
      message: D_W8_1,
    });
    const carolHome = home("fr-w8g-own-data-carol-");
    expect(
      await refusedWith(
        compose(carolHome, adaStore, clock, {
          config: minimalConfig(adaStore, { humanEmail: "carol@example.test" }),
        }),
      ),
    ).toEqual({ code: "identity_foreign", message: D_W8_1 });
  });
});
