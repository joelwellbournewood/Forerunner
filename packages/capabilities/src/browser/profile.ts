import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import {
  type AppDirsOptions,
  appDirs,
  currentPlatform,
  errorMessage,
  ForerunnerError,
  join,
  type Logger,
  log,
  safeSegment,
  stripAnsi,
} from "@forerunner/platform";
import { type BrowserContext, chromium } from "playwright";

/**
 * One isolated, persistent Chromium profile per agent under the app data directory. Never the
 * human's own browser profile: the agent's cookies and logins (agent-owned accounts) live
 * here and nowhere else. Headless by default; downloads land in a per-agent sandbox directory;
 * no geolocation, clipboard, notification or other permission is ever granted; the user agent
 * carries a fixed suffix that identifies the agent as an AI agent.
 */
export const AI_AGENT_UA_SUFFIX = "Forerunner-AI-Agent/1.0 (automated; acting for a named human)";

export const BROWSER_EXECUTABLE_ENV = "FORERUNNER_BROWSER_EXECUTABLE";

export interface BrowserProfileDirs {
  /** `<data>/browser/<agent>` */
  root: string;
  /** Chromium user data dir. */
  profile: string;
  /** Downloads sandbox. */
  downloads: string;
  /** Screenshots. */
  screenshots: string;
}

export function browserProfileDirs(agentId: string, dirs: AppDirsOptions = {}): BrowserProfileDirs {
  const root = join(appDirs(dirs).data, "browser", safeSegment(agentId, "agent"));
  return {
    root,
    profile: join(root, "profile"),
    downloads: join(root, "downloads"),
    screenshots: join(root, "screenshots"),
  };
}

export function ensureProfileDirs(d: BrowserProfileDirs): BrowserProfileDirs {
  for (const p of [d.root, d.profile, d.downloads, d.screenshots])
    mkdirSync(p, { recursive: true });
  return d;
}

export interface ChromiumProbe {
  ok: boolean;
  /** Set when a specific executable (override or discovered) should be passed to Playwright. */
  executablePath?: string;
  reason: string;
}

const LINUX_CANDIDATES = [
  ["chrome-linux", "chrome"],
  ["chrome-linux64", "chrome"],
  ["chrome-linux", "headless_shell"],
  ["chrome-headless-shell-linux64", "chrome-headless-shell"],
];
const WINDOWS_CANDIDATES = [
  ["chrome-win", "chrome.exe"],
  ["chrome-win64", "chrome.exe"],
  ["chrome-headless-shell-win64", "chrome-headless-shell.exe"],
];
const MAC_CANDIDATES = [
  ["chrome-mac", "Chromium.app", "Contents", "MacOS", "Chromium"],
  ["chrome-mac-arm64", "Chromium.app", "Contents", "MacOS", "Chromium"],
  ["chrome-headless-shell-mac", "chrome-headless-shell"],
];

function browsersRoot(env: NodeJS.ProcessEnv): string {
  if (env.PLAYWRIGHT_BROWSERS_PATH && env.PLAYWRIGHT_BROWSERS_PATH !== "0")
    return env.PLAYWRIGHT_BROWSERS_PATH;
  const platform = currentPlatform();
  const home = env.HOME ?? env.USERPROFILE ?? os.homedir();
  if (platform === "windows")
    return join(env.LOCALAPPDATA ?? join(home, "AppData", "Local"), "ms-playwright");
  if (platform === "macos") return join(home, "Library", "Caches", "ms-playwright");
  return join(env.XDG_CACHE_HOME ?? join(home, ".cache"), "ms-playwright");
}

/**
 * Find a Chromium Playwright can drive, without ever running `playwright install`:
 * 1. `FORERUNNER_BROWSER_EXECUTABLE` when set (must exist);
 * 2. the revision Playwright pins, when it is installed;
 * 3. any `chromium-*` or `chromium_headless_shell-*` under the browsers path (newest first;
 *    the full browser before the headless shell), for the case where the installed revision
 *    and the Playwright version drifted apart.
 */
export function resolveChromiumExecutable(env: NodeJS.ProcessEnv = process.env): ChromiumProbe {
  const override = env[BROWSER_EXECUTABLE_ENV];
  if (override) {
    if (existsSync(override))
      return { ok: true, executablePath: override, reason: `${BROWSER_EXECUTABLE_ENV}` };
    return { ok: false, reason: `${BROWSER_EXECUTABLE_ENV}=${override} does not exist` };
  }
  let pinned = "";
  try {
    pinned = chromium.executablePath();
  } catch {
    pinned = "";
  }
  if (pinned && existsSync(pinned)) return { ok: true, reason: "playwright pinned revision" };

  const root = browsersRoot(env);
  if (!existsSync(root)) {
    return {
      ok: false,
      reason: `no Chromium: ${pinned || "no pinned path"} missing and ${root} does not exist`,
    };
  }
  const platform = currentPlatform();
  const candidates =
    platform === "windows"
      ? WINDOWS_CANDIDATES
      : platform === "macos"
        ? MAC_CANDIDATES
        : LINUX_CANDIDATES;
  let entries: string[] = [];
  try {
    entries = readdirSync(root);
  } catch {
    entries = [];
  }
  const revisions = entries
    .map((name) => /^(chromium|chromium_headless_shell)-(\d+)$/.exec(name))
    .filter((m): m is RegExpExecArray => !!m)
    .map((m) => ({ name: m[0], kind: m[1] ?? "", rev: Number(m[2]) }))
    .sort((a, b) => b.rev - a.rev || (a.kind === "chromium" ? -1 : 1));
  for (const r of revisions) {
    for (const c of candidates) {
      const p = join(root, r.name, ...c);
      if (existsSync(p))
        return { ok: true, executablePath: p, reason: `discovered ${r.name} under ${root}` };
    }
  }
  return {
    ok: false,
    reason: `no Chromium: ${pinned || "no pinned path"} missing and nothing usable under ${root}`,
  };
}

/**
 * Where Edge, Chrome or Chromium is when the person installed it (ADR 0134). Until then only
 * Playwright's own folder was looked at, which an ordinary computer does not have, so no page was
 * ever opened in a review there while the review said that no Edge or Chrome was found.
 */
export function installedBrowserPaths(
  env: NodeJS.ProcessEnv,
  platform: ReturnType<typeof currentPlatform> = currentPlatform(),
): string[] {
  if (platform === "windows") {
    const roots = [
      env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)",
      env.ProgramFiles ?? "C:\\Program Files",
      ...(env.LOCALAPPDATA ? [env.LOCALAPPDATA] : []),
    ];
    return [
      ["Microsoft", "Edge", "Application", "msedge.exe"],
      ["Google", "Chrome", "Application", "chrome.exe"],
      ["Chromium", "Application", "chrome.exe"],
    ].flatMap((p) => roots.map((r) => [r, ...p].join("\\")));
  }
  if (platform === "macos")
    return ["Google Chrome", "Microsoft Edge", "Chromium"].map(
      (n) => `/Applications/${n}.app/Contents/MacOS/${n}`,
    );
  return [
    "google-chrome-stable",
    "google-chrome",
    "microsoft-edge-stable",
    "microsoft-edge",
    "chromium",
    "chromium-browser",
  ].map((n) => `/usr/bin/${n}`);
}

/**
 * The browsers that may open a task's pages in its review, in the order they are started: the one
 * Playwright knows, then the person's own Edge, Chrome or Chromium, always with an empty profile
 * of its own. The next one is for a browser that does not start (a company rule on Edge). Empty
 * when there is none; an executable the person named is the only one.
 */
export function tryBrowsers(
  env: NodeJS.ProcessEnv = process.env,
  exists: (path: string) => boolean = existsSync,
  platform?: ReturnType<typeof currentPlatform>,
): ChromiumProbe[] {
  const known = resolveChromiumExecutable(env);
  if (env[BROWSER_EXECUTABLE_ENV]) return known.ok ? [known] : [];
  return [
    ...(known.ok ? [known] : []),
    ...installedBrowserPaths(env, platform)
      .filter((p) => exists(p))
      .map((p) => ({ ok: true, executablePath: p, reason: `installed: ${p}` })),
  ];
}

export interface LaunchProfileOptions {
  agentId: string;
  /** Default true. Headed mode is for a human watching the agent, never the default. */
  headless?: boolean;
  executablePath?: string;
  env?: NodeJS.ProcessEnv;
  appDirs?: AppDirsOptions;
  viewport?: { width: number; height: number };
  locale?: string;
  /** Launch timeout in ms (default 60 s). */
  timeoutMs?: number;
  logger?: Logger;
  /** Test seam: replaces Playwright's `chromium.launchPersistentContext`. */
  launchContext?: (
    userDataDir: string,
    options: Parameters<typeof chromium.launchPersistentContext>[1],
  ) => Promise<BrowserContext>;
}

export interface LaunchedProfile {
  context: BrowserContext;
  dirs: BrowserProfileDirs;
  userAgent: string;
  executablePath?: string;
  headless: boolean;
  /**
   * Why Chromium runs without its own sandbox here (W6-30), or null when it runs with it: it is
   * launched with `chromiumSandbox: true` and falls back only where that cannot start (Linux as
   * root, a kernel without user namespaces), saying so in the log.
   */
  unsandboxed: string | null;
}

/**
 * The browser's own line saying its sandbox could not start (Linux as root, a kernel or a
 * container without user namespaces, Playwright's own "Chromium sandboxing failed!"), or null
 * when the launch failed for another reason (a timeout, a profile another Chromium holds, a
 * missing library). R-sandbox: only such a refusal lets the browser run without its sandbox.
 * The markers are the ones Chromium and Playwright print when the sandbox cannot start; a line
 * that merely mentions the sandbox (Chromium's "InitializeSandbox() called with multiple
 * threads" warning, a profile path in the call log's `<launching>` command line) is not one.
 * Playwright's own first line is never read as the browser's words. Each line is read without
 * its terminal escape codes: where colour is forced Playwright dims its call log
 * ("\u001b[2m  - <launching> ..."), and the `<launching>` filter must hold under colour too
 * (TR-8); the line said is plain text.
 */
export function sandboxRefusalOf(e: unknown): string | null {
  const said = errorMessage(e)
    .split("\n")
    .map((l) => stripAnsi(l).trim())
    .filter(Boolean)
    .find(
      (l) => !/^browserType\./.test(l) && !/^-?\s*<launching>/.test(l) && SANDBOX_REFUSED.test(l),
    );
  return said ? said.slice(0, 200) : null;
}

const SANDBOX_REFUSED =
  /No usable sandbox|sandboxing failed|without --no-sandbox|crbug\.com\/(?:638180|357670)|SUID sandbox|setuid sandbox|move to new namespace/i;

interface UaCache {
  executable: string;
  version: string;
  userAgent: string;
}

const UA_CACHE_FILE = "ua.json";

function readUaCache(root: string): UaCache | null {
  try {
    const parsed = JSON.parse(readFileSync(join(root, UA_CACHE_FILE), "utf8")) as Partial<UaCache>;
    if (
      typeof parsed.executable === "string" &&
      typeof parsed.version === "string" &&
      typeof parsed.userAgent === "string"
    )
      return parsed as UaCache;
  } catch {
    // no cache
  }
  return null;
}

function writeUaCache(root: string, cache: UaCache): void {
  try {
    writeFileSync(join(root, UA_CACHE_FILE), JSON.stringify(cache, null, 2));
  } catch {
    // best effort
  }
}

/**
 * The Chromium features Playwright itself disables (`chromiumSwitches` in playwright-core),
 * copied here because Chromium honours only the last `--disable-features` flag on its command
 * line and Playwright does not merge a caller's flag into its own. Every entry Playwright adds
 * or removes must be mirrored; `browser-profile.test.ts` compares this list with the installed
 * Playwright's and fails when they drift.
 */
export const PLAYWRIGHT_DISABLED_FEATURES: readonly string[] = [
  "AvoidUnnecessaryBeforeUnloadCheckSync",
  "DestroyProfileOnBrowserClose",
  "DialMediaRouteProvider",
  "GlobalMediaControls",
  "HttpsUpgrades",
  "LensOverlay",
  "MediaRouter",
  "PaintHolding",
  "ThirdPartyStoragePartitioning",
  "BlockOriginHeaderModificationOnRedirect",
  "AvoidCorsURLLoaderRestartOnRedirect",
  "Translate",
  "AutoDeElevate",
  "OptimizationHints",
  "NetworkTimeServiceQuerying",
  "AimEnabled",
  "msForceBrowserSignIn",
  "msEdgeUpdateLaunchServicesPreferredVersion",
];

/**
 * Features Forerunner disables on top. `LocalNetworkAccessChecks`: the policy route answers
 * every HTTP(S) request from interception (see policy.ts), so a document carries no network
 * address and Chromium would treat it as public and refuse the real connections that remain
 * (WebSockets, event streams) to loopback and LAN hosts such as a local dev server. The site
 * policy decides what a page may reach; the check would only add a second, blunter rule.
 */
export const FORERUNNER_DISABLED_FEATURES: readonly string[] = ["LocalNetworkAccessChecks"];

export const DISABLE_FEATURES_ARG = `--disable-features=${[...PLAYWRIGHT_DISABLED_FEATURES, ...FORERUNNER_DISABLED_FEATURES].join(",")}`;

/** Chromium flags on top of Playwright's defaults; each one removes a way out of the sandbox. */
export const HARDENING_ARGS = [
  "--block-new-web-contents", // no popups or new windows: every page is one we opened and route
  "--deny-permission-prompts", // geolocation, camera, microphone, clipboard: prompts are denied
  "--disable-notifications",
  "--no-first-run",
  "--no-default-browser-check",
  "--disable-background-networking",
  "--disable-sync",
  "--disable-component-update",
  "--disable-client-side-phishing-detection",
  "--password-store=basic", // never the OS keychain of the human
  "--use-mock-keychain",
  DISABLE_FEATURES_ARG,
];

/**
 * Launch (or relaunch) the agent's persistent context. The first launch per executable reads
 * Chromium's default user agent, caches it in the profile root and relaunches with the AI
 * agent suffix appended; later launches use the cache (re-detected when the version changed).
 */
export async function launchAgentBrowser(opts: LaunchProfileOptions): Promise<LaunchedProfile> {
  const logger = opts.logger ?? log("browser:profile");
  const env = opts.env ?? process.env;
  const dirs = ensureProfileDirs(browserProfileDirs(opts.agentId, opts.appDirs ?? { env }));
  const headless = opts.headless ?? true;
  let executablePath = opts.executablePath;
  if (!executablePath) {
    const probe = resolveChromiumExecutable(env);
    if (!probe.ok) {
      throw new ForerunnerError("unavailable", `browser unavailable: ${probe.reason}`, {
        details: { reason: probe.reason },
      });
    }
    executablePath = probe.executablePath;
  }
  const executableKey = executablePath ?? "playwright-default";

  const baseOptions = {
    headless,
    executablePath,
    acceptDownloads: true,
    downloadsPath: dirs.downloads,
    serviceWorkers: "block" as const,
    permissions: [] as string[],
    viewport: opts.viewport ?? { width: 1280, height: 900 },
    locale: opts.locale,
    ignoreHTTPSErrors: false,
    javaScriptEnabled: true,
    args: HARDENING_ARGS,
    timeout: opts.timeoutMs ?? 60_000,
    handleSIGINT: false,
    handleSIGTERM: false,
    handleSIGHUP: false,
  };

  // W6-30 (as C-17 did for the page try): Chromium's own sandbox on; Playwright's default is off.
  // Where the browser says its sandbox cannot start, the agent browser runs without it and the
  // log says why; any other launch failure is an error, never a reason to drop the sandbox
  // (R-sandbox).
  const launchContext =
    opts.launchContext ??
    ((dir: string, o: Parameters<typeof chromium.launchPersistentContext>[1]) =>
      chromium.launchPersistentContext(dir, o));
  let unsandboxed: string | null = null;
  const launch = async (userAgent?: string): Promise<BrowserContext> => {
    const options = { ...baseOptions, ...(userAgent ? { userAgent } : {}) };
    try {
      if (unsandboxed === null) {
        try {
          return await launchContext(dirs.profile, { ...options, chromiumSandbox: true });
        } catch (e) {
          const refusal = sandboxRefusalOf(e);
          if (refusal === null) throw e;
          unsandboxed = refusal;
          logger.warn(
            "the agent browser runs without Chromium's own sandbox on this computer: it could not start with it",
            { agentId: opts.agentId, why: unsandboxed },
          );
        }
      }
      return await launchContext(dirs.profile, { ...options, chromiumSandbox: false });
    } catch (e) {
      throw new ForerunnerError(
        "unavailable",
        `browser could not be launched: ${stripAnsi(errorMessage(e).split("\n")[0] ?? "")}`,
        {
          details: {
            executablePath: executablePath ?? "(playwright default)",
            profile: dirs.profile,
          },
          cause: e,
        },
      );
    }
  };

  const detect = async (): Promise<UaCache> => {
    const probeCtx = await launch();
    try {
      const page = await probeCtx.newPage();
      const ua = String(await page.evaluate("navigator.userAgent"));
      const version = probeCtx.browser()?.version() ?? "unknown";
      await page.close();
      return { executable: executableKey, version, userAgent: ua };
    } finally {
      await probeCtx.close().catch(() => undefined);
    }
  };

  let cache = readUaCache(dirs.root);
  if (!cache || cache.executable !== executableKey) {
    cache = await detect();
    writeUaCache(dirs.root, cache);
  }
  const withSuffix = (ua: string) =>
    ua.includes(AI_AGENT_UA_SUFFIX) ? ua : `${ua} ${AI_AGENT_UA_SUFFIX}`;
  let context = await launch(withSuffix(cache.userAgent));
  const version = context.browser()?.version() ?? "unknown";
  if (version !== cache.version) {
    await context.close().catch(() => undefined);
    cache = await detect();
    writeUaCache(dirs.root, cache);
    context = await launch(withSuffix(cache.userAgent));
  }
  await context.clearPermissions().catch(() => undefined);
  context.setDefaultNavigationTimeout(30_000);
  context.setDefaultTimeout(15_000);
  logger.info("launched", {
    agentId: opts.agentId,
    profile: dirs.profile,
    headless,
    executable: executableKey,
    version,
  });
  return {
    context,
    dirs,
    userAgent: withSuffix(cache.userAgent),
    executablePath,
    headless,
    unsandboxed,
  };
}
