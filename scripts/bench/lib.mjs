// Shared helpers of the test bench scripts (start, stop, restart-daemon). See README.md.
// Node only, no dependencies; works on Windows and Linux (paths via node:path).
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const IS_WINDOWS = process.platform === "win32";

/** Where benches live: FRBENCH_ROOT, else <tmp>/frbench (/tmp/frbench on Linux). */
export function benchRoot() {
  return process.env.FRBENCH_ROOT || path.join(tmpdir(), "frbench");
}

export function benchDir(name) {
  if (!/^[A-Za-z0-9._-]+$/.test(name ?? ""))
    fail(`--name must be letters, digits, . _ - (got ${JSON.stringify(name)})`);
  return path.join(benchRoot(), name);
}

export function benchFile(name) {
  return path.join(benchDir(name), "bench.json");
}

export function readBench(name) {
  const file = benchFile(name);
  if (!existsSync(file))
    fail(`no bench named ${name} (${file} does not exist); start one with scripts/bench/start.mjs`);
  return JSON.parse(readFileSync(file, "utf8"));
}

export function writeBench(name, bench) {
  writeFileSync(benchFile(name), `${JSON.stringify(bench, null, 2)}\n`);
}

export function fail(message) {
  console.error(`bench: ${message}`);
  process.exit(1);
}

/** `--key value` and `--flag` options; `--env` may repeat. */
export function parseArgs(argv) {
  const out = { env: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) fail(`unexpected argument ${a}`);
    const key = a.slice(2);
    const next = argv[i + 1];
    const value = next !== undefined && !next.startsWith("--") ? next : true;
    if (value !== true) i++;
    if (key === "env") out.env.push(String(value));
    else out[key] = value;
  }
  return out;
}

export function isAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function portFree(port) {
  return new Promise((resolve) => {
    const srv = createServer();
    srv.once("error", () => resolve(false));
    srv.listen(port, "127.0.0.1", () => srv.close(() => resolve(true)));
  });
}

/** Poll `check` until it returns a truthy value or `ms` passes; returns the value or null. */
export async function waitFor(check, ms, everyMs = 500) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      const v = await check();
      if (v) return v;
    } catch {
      // not yet
    }
    await sleep(everyMs);
  }
  return null;
}

/**
 * Start a detached process group (POSIX) or a hidden process (Windows) with its output
 * appended to `logFile`; returns its pid. The group lets stop.mjs end its children too.
 */
export function spawnLogged(argv, { cwd, env, logFile }) {
  mkdirSync(path.dirname(logFile), { recursive: true });
  const fd = openSync(logFile, "a");
  const child = spawn(argv[0], argv.slice(1), {
    cwd,
    env,
    detached: true,
    windowsHide: true,
    stdio: ["ignore", fd, fd],
  });
  child.unref();
  return child.pid;
}

/** End a process and everything it started; true when it is gone. `hard`: SIGKILL at once. */
export async function killTree(pid, { graceMs = 5000, hard = false } = {}) {
  if (!isAlive(pid)) return true;
  if (IS_WINDOWS) {
    spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
    return (await waitFor(() => !isAlive(pid), graceMs, 200)) !== null;
  }
  const signal = (sig) => {
    try {
      process.kill(-pid, sig); // the whole process group
    } catch {
      try {
        process.kill(pid, sig);
      } catch {
        // gone
      }
    }
  };
  if (!hard) {
    signal("SIGTERM");
    if ((await waitFor(() => !isAlive(pid), graceMs, 200)) !== null) return true;
  }
  signal("SIGKILL");
  return (await waitFor(() => !isAlive(pid), 3000, 200)) !== null;
}

/** GET/POST against the daemon with its token; returns { status, body }. */
export async function daemonFetch(bench, method, route, body) {
  const res = await fetch(`${bench.daemonUrl}${route}`, {
    method,
    headers: {
      authorization: `Bearer ${bench.token}`,
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(15_000),
  });
  const text = await res.text();
  let parsed = text;
  try {
    parsed = JSON.parse(text);
  } catch {
    // plain text
  }
  return { status: res.status, body: parsed };
}

/** Variables the bench never passes to the app (task rules): the environment's own tokens. */
export const NEVER_PASSED = [
  "GH_TOKEN",
  "GITHUB_TOKEN",
  "ANTHROPIC_BASE_URL",
  "FORERUNNER_GITHUB_TOKEN",
];
/**
 * Model credentials: never passed from this machine's environment. `--provider bench-live`
 * gets its key back as ANTHROPIC_API_KEY (`daemonEnv`), and `fr setup` as
 * FORERUNNER_ANTHROPIC_KEY (`setupEnv`).
 */
export const MODEL_CREDENTIALS = [
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "FORERUNNER_ANTHROPIC_KEY",
  "FORERUNNER_SUBSCRIPTION_TOKEN",
  "CLAUDE_CODE_OAUTH_TOKEN",
];

/** The key `--provider bench-live` uses: ANTHROPIC_API_KEY, else FORERUNNER_ANTHROPIC_KEY. */
export function liveKey(env = process.env) {
  return env.ANTHROPIC_API_KEY?.trim() || env.FORERUNNER_ANTHROPIC_KEY?.trim() || "";
}

/**
 * The daemon's environment: the bench's home, its vault a file in that home (never the OS
 * keyring, so a bench neither sees nor writes this machine's own credentials), and no model
 * credential except the key of `--provider bench-live`.
 */
export function daemonEnv({ home, provider, extra }) {
  const env = { ...process.env };
  const key = provider === "bench-live" ? liveKey(env) : "";
  for (const k of NEVER_PASSED) delete env[k];
  for (const k of MODEL_CREDENTIALS) delete env[k];
  for (const k of Object.keys(env)) if (k.startsWith("FORERUNNER_")) delete env[k];
  if (key) env.ANTHROPIC_API_KEY = key;
  env.FORERUNNER_HOME = home;
  env.FORERUNNER_VAULT_BACKEND = "file";
  for (const [k, v] of Object.entries(extra)) env[k] = v;
  return env;
}

/**
 * `--provider bench-live`: the key goes into the home's vault the way an install gets it, with
 * the app's own `fr setup --non-interactive` (it checks the key with Anthropic, then stores it),
 * so the setup assistant and Settings see Claude connected as on a real install with a key (the
 * live run of 2026-11-01 read "Claude is not connected yet" while the bench served the real
 * model from the environment). Ends the start with setup's own reason when the key is refused;
 * the key itself is never printed.
 */
export function storeLiveKey({ dir, home, extra = {} }) {
  const key = liveKey();
  if (!key) fail(LIVE_KEY_MISSING);
  const env = setupEnv({ home, extra });
  const r = spawnSync(
    process.execPath,
    [
      "--import",
      "tsx",
      path.join("packages", "runtime", "src", "cli", "main.ts"),
      "setup",
      "--non-interactive",
    ],
    { cwd: REPO, env, encoding: "utf8", timeout: 120_000, windowsHide: true },
  );
  const said = `${r.stdout ?? ""}${r.stderr ?? ""}`.split(key).join("[the key]");
  writeFileSync(path.join(dir, "setup.log"), said);
  if (r.status !== 0)
    fail(
      `fr setup refused the key for --provider bench-live (exit ${r.status ?? r.signal}); nothing was started. Last lines:\n${said.trim().split("\n").slice(-5).join("\n")}`,
    );
}

/**
 * `--api-key refused|limited|ok` (U-078): a key-shaped key of that kind written straight into
 * the home's file vault by `vault-key.ts` (the app's setup would check it first and refuse a
 * refused one), for `--provider bench-api`, whose stand-in answers the key by its kind. The
 * key is never printed.
 */
export function storeBenchKey({ dir, home, kind }) {
  const env = daemonEnv({ home, provider: "none", extra: {} });
  const r = spawnSync(
    process.execPath,
    [
      "--import",
      "tsx",
      path.join("scripts", "bench", "vault-key.ts"),
      "--home",
      home,
      "--kind",
      kind,
    ],
    { cwd: REPO, env, encoding: "utf8", timeout: 60_000, windowsHide: true },
  );
  writeFileSync(path.join(dir, "vault-key.log"), `${r.stdout ?? ""}${r.stderr ?? ""}`);
  if (r.status !== 0)
    fail(`the ${kind} API key was not written into the vault (exit ${r.status ?? r.signal})`);
}

/**
 * `fr setup`'s environment for `storeLiveKey`: the daemon's without a provider, the key as
 * FORERUNNER_ANTHROPIC_KEY, and the API base the start's `--env` names
 * (FORERUNNER_ANTHROPIC_API, else FORERUNNER_BENCH_LIVE_API, the daemon's), so a live start can
 * be dry-run against a local stand-in of the API without spending: setup checks the key where
 * the daemon will call. Without either, setup checks it with Anthropic.
 */
export function setupEnv({ home, extra = {} }) {
  const env = daemonEnv({ home, provider: "none", extra: {} });
  env.FORERUNNER_ANTHROPIC_KEY = liveKey();
  const base = extra.FORERUNNER_ANTHROPIC_API?.trim() || extra.FORERUNNER_BENCH_LIVE_API?.trim();
  if (base) env.FORERUNNER_ANTHROPIC_API = base;
  return env;
}

/**
 * `--githost <port>`: the fake git host of testenv (`githost-server.ts`) as the bench's GitHub,
 * with the repositories `bench/empty` (no commit, as one just created on GitHub) and
 * `bench/seeded` (a README on main). Returns `{ pid, url, token, repos }` once it serves.
 */
export async function startGithost({ dir, port, users, org, members, collaborators }) {
  const out = path.join(dir, "githost.json");
  const logFile = path.join(dir, "githost.log");
  // w8-two-homes: --users ada,bob [--org team] [--members ...] [--collaborators carol=read].
  const people = [];
  for (const [flag, value] of [
    ["--users", users],
    ["--org", org],
    ["--members", members],
    ["--collaborators", collaborators],
  ])
    if (typeof value === "string" && value) people.push(flag, value);
  const pid = spawnLogged(
    [
      process.execPath,
      "--import",
      "tsx",
      path.join("scripts", "bench", "githost-server.ts"),
      "--root",
      path.join(dir, "githost"),
      "--port",
      String(port),
      "--out",
      out,
      ...people,
    ],
    { cwd: REPO, env: { ...process.env }, logFile },
  );
  const info = await waitFor(() => {
    if (!isAlive(pid)) return { exited: true };
    return existsSync(out) ? JSON.parse(readFileSync(out, "utf8")) : null;
  }, 60_000);
  if (!info || info.exited) {
    await killTree(pid);
    fail(`the stand-in for GitHub did not start; see ${logFile}`);
  }
  return {
    pid,
    url: info.url,
    token: info.token,
    login: info.login,
    repos: info.repos,
    users: info.users ?? null,
    org: info.org ?? null,
  };
}

/**
 * w8-two-homes: the stand-in for GitHub another bench started (`start.mjs --githost-shared
 * <bench>`), read from that bench's githost.json; fails when it is not running. One GitHub for
 * two benches, as two people's Forerunners meet on one GitHub.
 */
export function sharedGithost(owner) {
  const dir = benchDir(owner);
  const file = path.join(dir, "githost.json");
  if (!existsSync(file))
    fail(
      `bench ${owner} has no stand-in for GitHub (${file}); start it with --githost <port> first`,
    );
  const info = JSON.parse(readFileSync(file, "utf8"));
  if (!isAlive(info.pid))
    fail(`the stand-in for GitHub of bench ${owner} is not running (pid ${info.pid})`);
  return {
    pid: info.pid,
    url: info.url,
    token: info.token,
    login: info.login,
    repos: info.repos,
    users: info.users ?? null,
    org: info.org ?? null,
    dir,
  };
}

/** The token of `login` on the stand-in (`--githost-user`), else the first user's. */
export function githostLogin(githost, login) {
  if (!login || login === true) return { login: githost.login, token: githost.token };
  const user = githost.users?.[login];
  if (!user)
    fail(
      `the stand-in for GitHub has no user ${login} (it has ${Object.keys(githost.users ?? { [githost.login]: 1 }).join(", ")}); start it with --users`,
    );
  return { login, token: user.token };
}

/**
 * w8-two-homes: this bench's own way to GitHub, a proxy `cut.mjs <bench> github off|on` can
 * close (scripts/bench/github-proxy.mjs); returns { pid, url, port }.
 */
export async function startGithubProxy({ dir, target }) {
  const port = await freePort();
  const logFile = path.join(dir, "github-proxy.log");
  const stateFile = path.join(dir, "github-proxy.json");
  const pid = spawnLogged(
    [
      process.execPath,
      path.join(REPO, "scripts", "bench", "github-proxy.mjs"),
      "--port",
      String(port),
      "--target",
      target,
      "--dir",
      dir,
    ],
    { cwd: REPO, env: { ...process.env }, logFile },
  );
  const up = await waitFor(() => {
    if (!isAlive(pid)) return { exited: true };
    if (!existsSync(stateFile)) return null;
    const s = JSON.parse(readFileSync(stateFile, "utf8"));
    return s.pid === pid && s.state === "on" ? s : null;
  }, 20_000);
  if (!up || up.exited) {
    await killTree(pid);
    fail(`the proxy to GitHub did not start; see ${logFile}`);
  }
  return { pid, url: `http://127.0.0.1:${port}`, port };
}

/** A port nothing listens on (the OS picks it). */
export function freePort() {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const p = srv.address().port;
      srv.close(() => resolve(p));
    });
  });
}

/**
 * The stand-in's token in the home's vault and its URL as the config's GitHub API base, with the
 * app's own `fr setup --non-interactive` (it checks the token against the API first), so
 * Settings shows GitHub connected and the daemon reaches the stand-in, as on an install.
 */
export function storeGithubToken({ dir, home, githost }) {
  const env = daemonEnv({ home, provider: "none", extra: {} });
  env.FORERUNNER_GITHUB_API = githost.url;
  env.FORERUNNER_GITHUB_TOKEN = githost.token;
  const r = spawnSync(
    process.execPath,
    [
      "--import",
      "tsx",
      path.join("packages", "runtime", "src", "cli", "main.ts"),
      "setup",
      "--non-interactive",
    ],
    { cwd: REPO, env, encoding: "utf8", timeout: 120_000, windowsHide: true },
  );
  const said = `${r.stdout ?? ""}${r.stderr ?? ""}`.split(githost.token).join("[the token]");
  writeFileSync(path.join(dir, "setup-githost.log"), said);
  if (r.status !== 0)
    fail(
      `fr setup refused the stand-in's GitHub token (exit ${r.status ?? r.signal}). Last lines:\n${said.trim().split("\n").slice(-5).join("\n")}`,
    );
}

export const LIVE_KEY_MISSING =
  "--provider bench-live needs ANTHROPIC_API_KEY (or FORERUNNER_ANTHROPIC_KEY) in the environment: it calls the real Messages API. Nothing was started.";

/** `KEY=VAL` pairs from repeated --env options. */
export function envPairs(list) {
  const out = {};
  for (const item of list) {
    const eq = item.indexOf("=");
    if (eq <= 0) fail(`--env expects KEY=VALUE (got ${item})`);
    out[item.slice(0, eq)] = item.slice(eq + 1);
  }
  return out;
}

/** `none`: no --provider flag, the install's own behaviour (no key in the vault: no model). */
export function daemonArgv(provider, port) {
  return [
    process.execPath,
    "--import",
    "tsx",
    path.join("packages", "runtime", "src", "cli", "main.ts"),
    "daemon",
    ...(provider === "none" ? [] : ["--provider", provider]),
    "--port",
    String(port),
  ];
}

/**
 * The daemon's argv under the bench's supervisor (`supervise.mjs`), which starts it again when it
 * exits to restart (code 86 with a restart request: finishing setup with a new credential, an
 * update), as the desktop shell does, and puts the new token into `benchFile`.
 */
export function supervisedArgv(provider, port, { home, benchFile }) {
  return [
    process.execPath,
    path.join(REPO, "scripts", "bench", "supervise.mjs"),
    "--home",
    home,
    "--bench",
    benchFile,
    "--",
    ...daemonArgv(provider, port),
  ];
}

/**
 * Start the daemon (under the supervisor), wait for daemon.json and /health; returns
 * { pid, nodePid, token, url }: `pid` is the supervisor's (its process group holds the daemon),
 * `nodePid` the daemon's own.
 */
export async function startDaemon({ dir, home, provider, port, extra }) {
  const runtimeFile = path.join(home, "runtime", "daemon.json");
  const before = existsSync(runtimeFile) ? readFileSync(runtimeFile, "utf8") : "";
  const logFile = path.join(dir, "daemon.log");
  writeFileSync(
    logFile,
    `\n=== bench start ${new Date().toISOString()} provider=${provider} port=${port}\n`,
    { flag: "a" },
  );
  const pid = spawnLogged(
    supervisedArgv(provider, port, { home, benchFile: path.join(dir, "bench.json") }),
    {
      cwd: REPO,
      env: daemonEnv({ home, provider, extra }),
      logFile,
    },
  );
  // A daemon that ends during its start (a provider that cannot load, a lock held) ends the
  // wait at once with its log; before, the exit was swallowed and the start waited 120 s.
  const info = await waitFor(async () => {
    if (!isAlive(pid)) return { exited: true };
    if (!existsSync(runtimeFile)) return null;
    const raw = readFileSync(runtimeFile, "utf8");
    if (raw === before) return null;
    const d = JSON.parse(raw);
    const res = await fetch(`${d.url}/health`, { signal: AbortSignal.timeout(3000) });
    return res.ok ? d : null;
  }, 120_000);
  if (!info || info.exited) {
    const tail = readFileSync(logFile, "utf8").split("\n").slice(-25).join("\n");
    await killTree(pid);
    fail(
      `${info?.exited ? `the daemon exited during its start (pid ${pid})` : `the daemon did not come up within 120 s (pid ${pid}${isAlive(pid) ? "" : ", exited"})`}. Last lines of ${logFile}:\n${tail}`,
    );
  }
  return { pid, nodePid: info.pid, token: info.token, url: info.url };
}

/** How long a stop waits for a daemon that is not finishing anything to quit by itself. */
export const STOP_QUIT_MS = 10_000;
/** The most a stop waits while the daemon says it is finishing a write on GitHub. */
export const STOP_FINISHING_MAX_MS = 180_000;

/** The kind of GitHub write `/health` says the closing daemon finishes, or null. */
async function finishingNow(b) {
  try {
    const r = await daemonFetch(b, "GET", "/health");
    const kind = r.body?.closing?.finishing;
    return typeof kind === "string" && kind ? kind : null;
  } catch {
    return null;
  }
}

/**
 * Ask the daemon to quit (POST /shutdown, the app's Quit), then end its process group.
 * w8j-carried-rest (W8j-quit-benchstop): Quit finishes a push, a merge, a new repository, the
 * plan's documents, a take-out or a sync with GitHub first (`GET /health`'s `closing.finishing`),
 * as the app's closing window waits for it. The stop waits as long as the daemon says it is
 * finishing one, up to `maxMs` (STOP_FINISHING_MAX_MS), and STOP_QUIT_MS otherwise; before, the
 * group was ended 10 s after /shutdown and a slow write was cut. `hard` ends the group at once
 * without asking (a crash, a power cut), as restart-daemon.mjs --hard does.
 */
export async function stopDaemon(b, { hard = false, maxMs = STOP_FINISHING_MAX_MS } = {}) {
  const pid = b.pids?.daemon;
  if (!isAlive(pid)) return "daemon: not running";
  if (hard) {
    const ended = await killTree(pid, { hard: true });
    return `daemon: group ended without asking (${ended ? "gone" : "STILL ALIVE"})`;
  }
  let asked = "not asked";
  try {
    const r = await daemonFetch(b, "POST", "/shutdown", {});
    asked = `POST /shutdown -> ${r.status}`;
  } catch (e) {
    asked = `POST /shutdown failed (${e.message})`;
  }
  const start = Date.now();
  const node = b.daemonNodePid ?? pid;
  const finished = new Set();
  let quietSince = start;
  let gone = false;
  for (;;) {
    if (!isAlive(node)) {
      gone = true;
      break;
    }
    const kind = await finishingNow(b);
    if (kind) {
      finished.add(kind);
      quietSince = Date.now();
    }
    if (Date.now() - start >= maxMs) break;
    if (!kind && Date.now() - quietSince >= STOP_QUIT_MS) break;
    await sleep(250);
  }
  const waited = finished.size
    ? `; waited ${Math.round((Date.now() - start) / 1000)} s while it finished ${[...finished].join(", ")}`
    : "";
  const how = gone
    ? "quit by itself"
    : finished.size && Date.now() - start >= maxMs
      ? `still finishing after ${Math.round(maxMs / 1000)} s`
      : `did not quit in ${STOP_QUIT_MS / 1000} s`;
  const killed = await killTree(pid);
  return `daemon: ${asked}${waited}; ${how}; group ${killed ? "ended" : "STILL ALIVE"}`;
}
