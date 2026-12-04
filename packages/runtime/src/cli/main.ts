#!/usr/bin/env node
import { existsSync } from "node:fs";
import { createInterface, type Interface } from "node:readline/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  BUILTIN_PRICING,
  canonicalModelId,
  costOf,
  fastModeVariantId,
  loadPricing,
  type ModelPrice,
  PRICING_FILE_NAME,
  priceFor,
} from "@forerunner/billing";
import { registerMirrorCli } from "@forerunner/capabilities";
import {
  appDirs,
  errorMessage,
  ForerunnerError,
  isForerunnerError,
  join,
  log,
  osFacts,
  run,
  which,
} from "@forerunner/platform";
import { openStore, parseStoreUrl } from "@forerunner/state";
import { openVault } from "@forerunner/vault";
import { Command, Option } from "commander";
import type { RuntimeApp } from "../daemon/compose.ts";
import {
  describeIdentityCheck,
  EMPTY_HUMAN_STORE,
  installIdentitySelectors,
  lookupInstallHuman,
} from "../daemon/identity.ts";
import type { RunningDaemon } from "../daemon/server.ts";
import { writeKillRequest } from "../enforcement/killfile.ts";
import { registerJobsCli } from "../jobs/cli.ts";
import { registerModelWatchCli } from "../models/watch-cli.ts";
import type { ModelProvider, Usage } from "../provider/types.ts";
import { registerRunnerKeyCli } from "../secrets/runner-key-cli.ts";
import { describePlanAllowance } from "../setup/plan-allowance.ts";
import {
  ensureDirs,
  readConfig,
  runSetup,
  type SetupConfig,
  type SetupReport,
} from "../setup/wizard.ts";
import { registerSourcesCli } from "../sources/cli.ts";
import { registerUpdateCli } from "../update/cli.ts";
import { composeUpdateManager } from "../update/compose.ts";
import { APP_VERSION } from "../version.ts";
import type { VoiceProcRunner } from "../voice/install.ts";
import { registerVoiceCli, voiceSetupStep } from "../voice/install-cli.ts";
import { registerAuditCli } from "./audit.ts";
import { registerSpecialistsCli } from "./specialists.ts";
import { registerVaultCli, type SecretInput } from "./vault.ts";

/**
 * `fr`: the Forerunner command line. Used by the setup wizard, the fresh-install scripts, the
 * tray and the tests. Every subcommand works on Windows and Linux. `buildProgram()` is what
 * the tests inspect; the module runs it only when it is the entry point.
 */
export { APP_VERSION };

/**
 * Upper bound on the graceful stop before `fr daemon` ends the process on a restart request
 * or a signal: the server's bounded stop (open SSE streams are ended, then the connections
 * closed) plus closing the store. The process always exits with the requested code.
 */
export const EXIT_DEADLINE_MS = 8_000;

/** Settle `work` or give up after `ms`; never throws (the caller exits either way). */
function bounded(work: () => Promise<void>, ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    work()
      .catch((e: unknown) => log("fr").warn(`shutdown step failed: ${errorMessage(e)}`))
      .finally(() => {
        clearTimeout(timer);
        resolve();
      });
  });
}

export interface CliDeps {
  env?: NodeJS.ProcessEnv;
  /** Composes the runtime for the commands that need the whole product (models, mirror, daemon). */
  compose?: (opts: Record<string, unknown>) => Promise<RuntimeApp>;
  out?: (line: string) => void;
  /** Where relative output paths land; the process's working directory by default. */
  cwd?: () => string;
  /** Where `fr vault set` reads the value from; the process's stdin by default. */
  stdin?: SecretInput;
  /** `fr voice` and the voice step of `fr setup`: the process runner and OS (tests fake them). */
  voice?: { run?: VoiceProcRunner; platform?: "windows" | "linux" | "macos" };
}

export function buildProgram(deps: CliDeps = {}): Command {
  const env = deps.env ?? process.env;
  const out = deps.out ?? ((line: string) => console.log(line));
  const appVersion = env.FORERUNNER_VERSION ?? APP_VERSION;
  const program = new Command();
  // Positional: the program's own options (its --version) count only before a subcommand, so
  // `fr update manifest --version 1.0.0` is the release version (release.yml's manifest step;
  // rc.2's run 40243511397 printed the program's version and wrote no manifest).
  program
    .name("fr")
    .description("Forerunner command line")
    .version(appVersion)
    .enablePositionalOptions();

  // One composed runtime per invocation for the commands that need it, closed after the action.
  let runtime: RuntimeApp | null = null;
  const openRuntime = async (opts: Record<string, unknown> = {}): Promise<RuntimeApp> => {
    if (runtime) return runtime;
    const compose =
      deps.compose ??
      (async (o: Record<string, unknown>) =>
        (await import("../daemon/compose.ts")).composeRuntime(o));
    runtime = await compose({ env, appVersion, ...opts });
    return runtime;
  };
  const closeRuntime = async (): Promise<void> => {
    const rt = runtime;
    runtime = null;
    if (rt) await rt.close();
  };
  program.hook("postAction", async () => {
    await closeRuntime();
  });

  program
    .command("setup")
    .description("Guided setup: app directories, credentials (validated on paste), vault, config")
    .option("--non-interactive", "take values from flags or FORERUNNER_* env; never prompt", false)
    .option("--profile <name>", "install profile (lets two installs share one machine)")
    .option("--human-name <name>", "your name")
    .option(
      "--email <address>",
      "your email: on a shared store the human this install binds to (created at first start when nobody has it)",
    )
    .option(
      "--human-id <id>",
      "bind this install to an existing human of the shared store by id (FORERUNNER_HUMAN overrides for one start)",
    )
    .option("--timezone <tz>", "IANA time zone")
    .option("--github-token <token>", "GitHub fine-grained token (or FORERUNNER_GITHUB_TOKEN)")
    .option(
      "--anthropic-key <key>",
      "Anthropic API key or subscription token (or FORERUNNER_ANTHROPIC_KEY)",
    )
    .option(
      "--subscription-token <token>",
      "Claude subscription token from `claude setup-token` (or FORERUNNER_SUBSCRIPTION_TOKEN); format-checked, stored in the vault",
    )
    .option(
      "--plan-chf-monthly <chf>",
      "the subscription's plan allowance: API-equivalent usage per month in CHF, kept as the CHF given (as Settings keeps it; what it allows in USD follows the day's rate); the plan share cap stops subscription work at 95% of it",
    )
    .option(
      "--plan-usd-monthly <usd>",
      "an operator's explicit plan allowance in USD per month, kept as USD at every rate (or FORERUNNER_PLAN_USD_MONTHLY); give this or --plan-chf-monthly",
    )
    .option("--repos <list>", "comma separated owner/name repositories to verify access to")
    .option("--github-api <url>", "GitHub API base (fake git host in tests)")
    .option("--anthropic-api <url>", "Anthropic API base")
    .option(
      "--anthropic-workspace <id>",
      "Anthropic workspace id for a user-scoped key (or FORERUNNER_ANTHROPIC_WORKSPACE_ID)",
    )
    .option("--state-url <url>", "sqlite:<path> or postgres://...")
    .addOption(
      new Option(
        "--voice <profile>",
        "local voice: none (off), cpu (about 2.3 GB, any PC) or gpu (NVIDIA, about 8 GB, fastest); asked when interactive, installed with progress (ADR 0090)",
      ).choices(["none", "cpu", "gpu"]),
    )
    .action(async (opts) => {
      const profile: string = opts.profile ?? readConfig()?.profile ?? "default";
      const vault = await openVault({ profile });
      const io: { rl: Interface | null } = { rl: null };
      const prompt = opts.nonInteractive
        ? undefined
        : async (q: string) => {
            io.rl ??= createInterface({ input: process.stdin, output: process.stdout });
            return io.rl.question(q);
          };
      try {
        const report = await runSetup(vault, {
          nonInteractive: !!opts.nonInteractive,
          profile,
          humanName: opts.humanName,
          humanEmail: opts.email,
          humanId: opts.humanId,
          timezone: opts.timezone,
          githubToken: opts.githubToken,
          anthropicKey: opts.anthropicKey,
          subscriptionToken: opts.subscriptionToken,
          planUsdMonthly: opts.planUsdMonthly,
          planChfMonthly: opts.planChfMonthly,
          repos: opts.repos
            ? String(opts.repos)
                .split(",")
                .map((s: string) => s.trim())
                .filter(Boolean)
            : undefined,
          githubApiBase: opts.githubApi,
          anthropicApiBase: opts.anthropicApi,
          anthropicWorkspaceId: opts.anthropicWorkspace,
          stateUrl: opts.stateUrl,
          prompt,
        });
        out(`Config: ${report.configPath}`);
        out(`Identity: ${describeConfiguredIdentity(report.config)}`);
        out(`Install record: ${report.installRecordPath} (${report.installRecord.installDir})`);
        out(`Vault backend: ${vault.backend}`);
        for (const [k, r] of Object.entries(report.results)) {
          out(`${k}: ${r.ok ? "ok" : "needs changes"} - ${r.summary}`);
          for (const p of r.problems) out(`  - ${p}`);
        }
        if (report.stored.length) out(`Stored in vault: ${report.stored.join(", ")}`);
        out(`Billing sources: ${billingSourcesLine(report.sources)}`);
        if (report.skipped.length)
          out(`Not configured yet: ${report.skipped.join(", ")} (run fr setup again any time)`);
        out(report.complete ? "Setup complete." : "Setup saved; credentials can be added later.");
        // Voice (ADR 0090): the profile, asked or from --voice, installed with its progress.
        const voice = await voiceSetupStep(
          {
            voice: opts.voice,
            nonInteractive: !!opts.nonInteractive,
            ...(prompt ? { prompt: (q: string) => prompt(q) } : {}),
          },
          { env, out, ...(deps.voice ?? {}) },
        );
        if (voice && voice.exitCode !== 0) process.exitCode = voice.exitCode;
      } finally {
        io.rl?.close();
      }
    });

  program
    .command("status")
    .description("Show directories, config and which credentials exist (names only)")
    .option("--profile <name>")
    .option("--json", "machine readable", false)
    .action(async (opts) => {
      const dirs = appDirs();
      const config = readConfig(dirs);
      const vault = await openVault({ profile: opts.profile ?? config?.profile ?? "default" });
      const names = await vault.list();
      const result = { dirs, config, vault: { backend: vault.backend, names }, os: osFacts() };
      if (opts.json) out(JSON.stringify(result, null, 2));
      else {
        out(
          `Platform: ${result.os.platform} ${result.os.release} (${result.os.arch}), keychain: ${result.os.keychain}`,
        );
        out(
          `Config: ${config ? `profile ${config.profile}, state ${config.stateUrl}` : "not set up (run fr setup)"}`,
        );
        out(`Vault: ${vault.backend}, ${names.length} secret(s): ${names.join(", ") || "none"}`);
        for (const [k, v] of Object.entries(dirs)) out(`  ${k}: ${v}`);
      }
    });

  program
    .command("doctor")
    .description("Check prerequisites on this machine")
    .option("--json", "machine readable", false)
    .action(async (opts) => {
      const checks: { name: string; ok: boolean; detail: string }[] = [];
      const [major] = process.versions.node.split(".").map(Number);
      checks.push({ name: "node", ok: (major ?? 0) >= 22, detail: process.versions.node });
      for (const bin of ["git", "pnpm"]) {
        const p = await which(bin);
        checks.push({ name: bin, ok: !!p, detail: p ?? "not found" });
      }
      const docker = await which("docker");
      const podman = await which("podman");
      let engine = "none";
      if (docker) {
        const r = await run([docker, "info", "--format", "{{.ServerVersion}}"], {
          allowFailure: true,
          timeoutMs: 15_000,
        });
        engine = r.code === 0 ? `docker ${r.stdout.trim()}` : "docker (daemon not reachable)";
      } else if (podman) engine = "podman";
      checks.push({
        name: "container engine",
        ok: engine.startsWith("docker ") || engine === "podman",
        detail: engine,
      });
      try {
        const v = await openVault();
        checks.push({ name: "vault", ok: true, detail: v.backend });
      } catch (e) {
        checks.push({ name: "vault", ok: false, detail: String(e) });
      }
      const config = readConfig();
      checks.push({
        name: "config",
        ok: !!config,
        detail: config ? "present" : "run fr setup",
      });
      // Which human the next daemon start binds to (ADR 0082), read from the configured
      // store without creating anything; a set-up install only.
      if (config) checks.push(await identityCheck(env, config));
      if (opts.json) out(JSON.stringify(checks, null, 2));
      else for (const c of checks) out(`${c.ok ? "ok " : "!! "} ${c.name.padEnd(18)} ${c.detail}`);
      process.exitCode = checks.filter((c) => !c.ok && ["node", "git", "pnpm"].includes(c.name))
        .length
        ? 1
        : 0;
    });

  program
    .command("kill")
    .description("Stop all sessions (kill switch); optionally one agent or one session")
    .option("--agent <id>")
    .option("--session <id>")
    .option("--reason <text>", "why", "manual stop from the command line")
    .action((opts) => {
      const scope =
        opts.agent || opts.session ? { agentId: opts.agent, sessionId: opts.session } : "all";
      const p = writeKillRequest({
        scope,
        reason: opts.reason,
        requestedAt: new Date().toISOString(),
        requestedBy: "fr kill",
      });
      out(`Kill request written: ${p}`);
    });

  program
    .command("daemon")
    .description("Run the local runtime daemon (the desktop shell starts this as a sidecar)")
    .option("--port <n>", "port on 127.0.0.1 (default: random free port)")
    .option(
      "--provider <name>",
      "fake | anthropic (default: anthropic when a credential exists); in a repository checkout also bench | bench-live | bench-api (scripts/bench/README.md)",
    )
    .action(async (opts) => {
      // Picked before the lock and the runtime: a provider that cannot load (bench without
      // testenv/, bench-live without a key) ends the start with its reason, nothing composed.
      const injected = await daemonProvider(opts.provider, env);
      // bench-api (U-078): no injected provider; the routed one calls the Messages API stand-in.
      const standIn = await daemonFetch(opts.provider, env);
      // One daemon per data folder (U-065): refused before anything is composed when another
      // runs. The lock is held until the process ends; the operating system releases it.
      const { acquireDaemonLock } = await import("../daemon/instance-lock.ts");
      await acquireDaemonLock(appDirs({ env }));
      const { startDaemon } = await import("../daemon/server.ts");
      let daemon: RunningDaemon | null = null;
      let keep: RuntimeApp | null = null;
      // "Update and restart": end the streams and stop the server, close the store, then exit
      // with the restart code the shells react to (daemon/restart.ts). The stop is bounded by
      // EXIT_DEADLINE_MS so an attached UI (which holds /events open) can never keep the old
      // daemon alive. Never spawns anything.
      const exit = (code: number) => {
        void bounded(async () => {
          await daemon?.stop();
          await (keep ?? runtime)?.close();
        }, EXIT_DEADLINE_MS).then(() => process.exit(code));
      };
      let rt: RuntimeApp;
      try {
        rt = await openRuntime({
          exit,
          ...(injected ? { provider: injected } : {}),
          ...(standIn ? { fetchImpl: standIn } : {}),
          // 'sites': the page reader's loopback seam, for the scripted bench modes only.
          ...(webReadLoopbackFor(opts.provider) ? { webReadLoopback: true } : {}),
        });
      } catch (e) {
        // w8-own-devices (W8-own-1, D-W8-1): a start refused because this computer points at
        // another person's data still answers, so the app can say why in one sentence; nothing
        // was composed, bound, made or renamed.
        if (!isForerunnerError(e) || e.code !== "identity_foreign") throw e;
        const { startRefusedDaemon } = await import("../daemon/refused.ts");
        const dirs = appDirs({ env });
        const config = readConfig(dirs);
        const refused = await startRefusedDaemon({
          dirs,
          appVersion,
          profile: config?.profile ?? "default",
          stateUrl:
            env.FORERUNNER_STATE_URL ??
            config?.stateUrl ??
            `sqlite:${join(dirs.data, "state.sqlite")}`,
          sentence: e.message,
          port: opts.port ? Number(opts.port) : undefined,
          onShutdown: () => process.exit(0),
        });
        out(`Forerunner daemon listening on ${refused.url} (start refused: ${e.message})`);
        const stopRefused = async () => {
          await refused.stop();
          process.exit(0);
        };
        process.on("SIGINT", stopRefused);
        process.on("SIGTERM", stopRefused);
        return;
      }
      // Quit in the desktop shell (U-018, ADR 0094) asks over HTTP, which works the same on
      // Windows, where a process started without a console gets no SIGTERM.
      let shutdown: () => Promise<void> = async () => exit(0);
      daemon = await startDaemon(rt, {
        port: opts.port ? Number(opts.port) : undefined,
        onShutdown: () => void shutdown(),
      });
      out(`Forerunner daemon listening on ${daemon.url} (daemon.json in ${rt.dirs.runtime})`);
      // First start after an update: the health check verifies this build and rolls back on
      // failure (spec M.4). It does nothing unless current.json says one is pending.
      try {
        const health = await rt.updates.healthCheck();
        if (health.kind !== "not_pending") {
          out(`Update health check: ${health.kind}`);
          // After an update the schema sync gate is re-evaluated against the shared state
          // with the code that now runs (spec M: sync resumes once both sides match).
          const compat = await rt.schemaSync.refresh("update");
          if (!compat.compatible) out(`Sync paused: ${compat.message}`);
        }
      } catch (e) {
        log("fr").error(`update health check failed: ${errorMessage(e)}`);
      }
      // The daemon keeps running; the runtime is closed by the shutdown handlers, not the hook.
      keep = runtime;
      runtime = null;
      shutdown = async () => {
        await bounded(async () => {
          await daemon?.stop();
          await keep?.close();
        }, EXIT_DEADLINE_MS);
        process.exit(0);
      };
      process.on("SIGINT", shutdown);
      process.on("SIGTERM", shutdown);
    });

  program
    .command("dirs")
    .description("Print the application directories for this platform")
    .action(() => {
      for (const [k, v] of Object.entries(ensureDirs())) out(`${k}: ${v}`);
    });

  // Signed updates (spec M): check, apply, rollback, status, health, keygen, sign. The CLI
  // composes a manager of its own (no daemon needed); apply stages and asks for a restart.
  registerUpdateCli(program, {
    manager: () => composeUpdateManager({ env, runningVersion: appVersion }),
    out,
    err: (line) => console.error(line),
  });

  // Weekly model watch (spec D): run it now, read reports. A one-shot: the runtime is composed
  // without its background services (no connector is started, the scheduler never ticks).
  registerModelWatchCli(program, async () => ({
    watch: (await openRuntime({ startServices: false })).modelWatch,
    out,
  }));

  // Monthly jobs (ADR 0060): the critic calibration and the handover test by hand, their
  // reports. One-shots like the model watch (the runtime is closed by the hook).
  registerJobsCli(program, {
    open: async () => {
      const rt = await openRuntime({ startServices: false });
      return { jobs: rt.jobs, store: rt.store };
    },
    out,
  });

  // One-way GitHub Projects mirror: sync, enable, disable (the runtime is closed by the hook).
  registerMirrorCli(program, {
    open: async () => {
      const rt = await openRuntime({ startServices: false });
      return { store: rt.store, mirror: rt.mirror };
    },
    out,
  });

  // Source discovery (spec A.4): connect, scan, accept and remove sources through the same
  // SourceDiscovery as the daemon's /sources routes; a one-shot.
  registerSourcesCli(program, {
    open: async () => {
      const rt = await openRuntime({ startServices: false });
      return { sources: rt.sources, human: rt.human };
    },
    out,
  });

  // Audit log export (spec S.9): a one-shot over the store through the daemon's export module.
  registerAuditCli(program, {
    open: () => openRuntime({ startServices: false }),
    out,
    cwd: deps.cwd ?? (() => process.cwd()),
  });
  // The vault the daemon opens (compose.ts: the config's profile, this environment).
  registerRunnerKeyCli(program, {
    open: ({ profile }) =>
      openVault({
        profile: profile ?? readConfig(appDirs({ env }))?.profile ?? "default",
        env,
      }),
    out,
    cwd: deps.cwd ?? (() => process.cwd()),
  });

  // A connector's secret by name (adding-a-connector.md, "Secrets"): the value from a piped
  // stdin or a hidden prompt into the vault the daemon opens, with its audit row; a one-shot.
  registerVaultCli(program, {
    open: async () => {
      const rt = await openRuntime({ startServices: false });
      return { vault: rt.vault, store: rt.store, clock: rt.clock, human: rt.human };
    },
    out,
    input: deps.stdin,
  });

  // Local voice (ADR 0090): install, switch or remove the speech stack; no daemon needed.
  registerVoiceCli(program, { env, out, ...(deps.voice ?? {}) });

  // Proposed specialists (spec C.5, ADR 0071): approve runs the eval set and promotes on a
  // pass, reject withdraws; the same steps as an inbox answer, as a one-shot.
  registerSpecialistsCli(program, {
    open: () => openRuntime({ startServices: false }),
    out,
  });

  return program;
}

/** The `fr setup` summary's identity line: the selector `config.json` carries, or what first start does. */
export function describeConfiguredIdentity(config: SetupConfig): string {
  if (config.humanId) return `bound to human ${config.humanId}`;
  if (config.humanEmail)
    return `${config.humanEmail} (found in the store at first start, or created then)`;
  return "the store's only human (created at first start; on a shared store run fr setup --email or --human-id)";
}

/**
 * `fr doctor`'s identity line: the lookup on the configured store, which the doctor never
 * creates or migrates (`migrate: false`; a `sqlite:` file that does not exist yet is not even
 * opened, since opening would create it: the lookup then answers as the daemon's first start
 * will, on an empty store). Closed again afterwards.
 */
async function identityCheck(
  env: NodeJS.ProcessEnv,
  config: SetupConfig,
): Promise<{ name: string; ok: boolean; detail: string }> {
  const name = "identity";
  const stateUrl = env.FORERUNNER_STATE_URL ?? config.stateUrl;
  const selectors = installIdentitySelectors({ env, config });
  try {
    const parsed = parseStoreUrl(stateUrl);
    if (
      parsed.dialect === "sqlite" &&
      parsed.location !== ":memory:" &&
      !existsSync(parsed.location)
    ) {
      const check = describeIdentityCheck(await lookupInstallHuman(EMPTY_HUMAN_STORE, selectors));
      return {
        name,
        ok: check.ok,
        detail: `no store yet (the daemon's first start creates it): ${check.detail}`,
      };
    }
    const store = await openStore({ url: stateUrl, migrate: false });
    try {
      const lookup = await lookupInstallHuman(store, selectors);
      return { name, ...describeIdentityCheck(lookup) };
    } finally {
      await store.close().catch(() => undefined);
    }
  } catch (e) {
    const reason = errorMessage(e).replace(/\/\/[^@\s]*@/g, "//[REDACTED]@");
    return { name, ok: false, detail: `state store not reachable: ${reason}` };
  }
}

/** Where the bench's stand-in lives in a repository checkout; an installed app has no testenv/. */
const BENCH_ENTRY = new URL("../../../../testenv/src/bench/index.ts", import.meta.url);

/** What a bench model call cost by the app's price table (testenv's `CallPrice`). */
interface BenchCallPrice {
  usd: number | null;
  price: (ModelPrice & { model: string }) | null;
  priceError?: string;
}
type BenchPriceOf = (call: { model: string; speed?: string }, usage: Usage) => BenchCallPrice;

interface BenchModule {
  benchProvider(opts: { env: NodeJS.ProcessEnv; priceOf?: BenchPriceOf }): ModelProvider;
  benchApiFetch(opts: { env: NodeJS.ProcessEnv; priceOf?: BenchPriceOf }): typeof fetch;
  benchLiveProvider(
    inner: ModelProvider,
    opts: { env: NodeJS.ProcessEnv; secrets: readonly string[]; priceOf?: BenchPriceOf },
  ): ModelProvider;
}

/**
 * The bench's model-call log prices every line (`usd`, `price`) from the table the app itself
 * bills with: the built-in rows plus `<config>/pricing.json` (`loadPricing`), as the daemon
 * composes it. A model without a row (the stand-in's `fake-*` rungs) gets `usd: null` and why.
 */
export async function benchPriceOf(env: NodeJS.ProcessEnv): Promise<BenchPriceOf> {
  const table = await loadPricing(join(appDirs({ env }).config, PRICING_FILE_NAME)).catch(
    () => BUILTIN_PRICING,
  );
  return ({ model, speed }, usage) => {
    const id = speed === "fast" ? fastModeVariantId(model) : canonicalModelId(model);
    try {
      const row = priceFor(id, table);
      const micro = costOf(
        {
          tokens_in: usage.input_tokens,
          tokens_out: usage.output_tokens,
          cache_read_tokens: usage.cache_read_input_tokens,
          cache_write_tokens: usage.cache_creation_input_tokens,
          web_search_requests: usage.server_tool_use?.web_search_requests ?? 0,
        },
        id,
        table,
      );
      return { usd: micro / 1_000_000, price: { model: id, ...row } };
    } catch (e) {
      return { usd: null, price: null, priceError: errorMessage(e) };
    }
  };
}

/**
 * The provider `fr daemon --provider <name>` injects, or undefined for the install's own
 * (anthropic, or no flag: the routed provider over the vault's credentials). `fake` echoes
 * (demos, the fresh-install check). `bench` and `bench-live` are development options of the
 * test bench (scripts/bench/README.md): the role-playing stand-in model, or the real Messages
 * API with every call logged; both load testenv/ from a repository checkout and refuse with
 * the reason when it is not there, so an installed app never runs them.
 */
export async function daemonProvider(
  name: string | undefined,
  env: NodeJS.ProcessEnv,
  benchEntry: URL = BENCH_ENTRY,
): Promise<ModelProvider | undefined> {
  if (name === undefined || name === "anthropic") return undefined;
  if (name === "fake") return (await import("../daemon/fake-provider-shim.ts")).fakeProvider();
  if (name !== "bench" && name !== "bench-live" && name !== "bench-api")
    throw new ForerunnerError(
      "validation",
      `unknown provider "${name}": use fake or anthropic (bench, bench-live and bench-api in a repository checkout)`,
    );
  // bench-api injects no provider: the routed one stays and `daemonFetch` points it at the
  // stand-in (U-078).
  if (name === "bench-api") return undefined;
  const bench = await loadBench(name, benchEntry);
  const priceOf = await benchPriceOf(env);
  if (name === "bench") return bench.benchProvider({ env, priceOf });
  const key = env.ANTHROPIC_API_KEY?.trim() || env.FORERUNNER_ANTHROPIC_KEY?.trim();
  if (!key)
    throw new ForerunnerError(
      "provider_auth",
      "--provider bench-live needs ANTHROPIC_API_KEY (or FORERUNNER_ANTHROPIC_KEY) in the environment",
    );
  const { AnthropicMessagesProvider } = await import("../provider/anthropic.ts");
  // The base URL is explicit: the SDK would otherwise take ANTHROPIC_BASE_URL from the
  // environment, which on a development machine may point at a proxy meant for something else.
  const inner = new AnthropicMessagesProvider({
    apiKey: key,
    baseURL: env.FORERUNNER_BENCH_LIVE_API?.trim() || "https://api.anthropic.com",
  });
  return bench.benchLiveProvider(inner, { env, secrets: [key], priceOf });
}

/** The bench module of a repository checkout; refused with the reason in an installed app. */
async function loadBench(name: string, benchEntry: URL): Promise<BenchModule> {
  const entry = fileURLToPath(benchEntry);
  if (!existsSync(entry))
    throw new ForerunnerError(
      "unavailable",
      `--provider ${name} is a development option of the test bench and needs the repository checkout's testenv/ (not found: ${entry})`,
    );
  return (await import(benchEntry.href)) as BenchModule;
}

/**
 * The `fetch` `fr daemon --provider bench-api` composes with (U-078), else undefined: the
 * install's own routed provider over the vault's credentials, whose Anthropic API is the
 * Messages API stand-in of the bench (`testenv/src/provider/messages-api.ts`, the role-playing
 * model behind it), so the router, the billing sources, the refused and resting marks and a key
 * saved in the vault are all exercised; `--provider bench-live` bypasses them. Like bench, it
 * loads testenv/ from a repository checkout and refuses without it.
 */
export async function daemonFetch(
  name: string | undefined,
  env: NodeJS.ProcessEnv,
  benchEntry: URL = BENCH_ENTRY,
): Promise<typeof fetch | undefined> {
  if (name !== "bench-api") return undefined;
  const bench = await loadBench(name, benchEntry);
  return bench.benchApiFetch({ env, priceOf: await benchPriceOf(env) });
}

/**
 * Whether `fr daemon --provider <name>` composes with the page reader's loopback seam ('sites'):
 * only the scripted development modes, `bench` and `bench-api`, which load testenv/ from a
 * repository checkout (`daemonProvider` / `daemonFetch` refuse them without it, before this is
 * read) and play a scripted model whose stand-in pages run on 127.0.0.1. Never `bench-live`
 * (the real API), `fake`, `anthropic` or an installed app; no environment variable (not even
 * `FORERUNNER_BENCH_LIVE_API`), `config.json` field or setting turns it on.
 */
export function webReadLoopbackFor(provider: string | undefined): boolean {
  return provider === "bench" || provider === "bench-api";
}

export function billingSourcesLine(sources: SetupReport["sources"]): string {
  const allowance = sources.planAllowance
    ? `; ${describePlanAllowance(sources.planAllowance)}`
    : "";
  const parts = [
    ...(sources.subscription
      ? [`subscription (anthropic_subscription_token, Agent SDK${allowance})`]
      : []),
    ...(sources.apiKey ? ["API key (anthropic_api_key)"] : []),
  ];
  return parts.length
    ? `${parts.join(", ")}${parts.length === 2 ? "; the router picks per task, subscription first" : ""}`
    : "none yet (sessions need an API key or a subscription token)";
}

const isMain = (() => {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return import.meta.url === pathToFileURL(entry).href;
  } catch {
    return false;
  }
})();

if (isMain) {
  buildProgram()
    .parseAsync(process.argv)
    .catch((e) => {
      log("fr").error(e instanceof Error ? e.message : String(e));
      process.exitCode = 1;
    });
}
