import { randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { type AppDirs, type Clock, join, log, osFacts, systemClock } from "@forerunner/platform";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { cors } from "hono/cors";
import type { HealthView } from "./api-types.ts";
import { IDENTITY_FOREIGN_SENTENCE } from "./identity.ts";
import { isLocalOrigin } from "./server.ts";

/**
 * w8-own-devices (W8-own-1, D-W8-1): the daemon of an install whose start was refused because it
 * points at another person's Forerunner data. Nothing is composed (no human is bound, made or
 * renamed); the process still answers, so the desktop shell attaches and the app shows why in
 * one sentence: `GET /health` carries `refused` with the sentence, and every other route (the
 * setup state, the setup assistant's Save, the projects, the events) answers 409 with the same
 * sentence. `POST /shutdown` still ends the process (Quit). The person follows the words: their
 * own Forerunner (no FORERUNNER_STATE_URL at someone else's store), then Work together on the
 * repository.
 */
export const REFUSED_CODE = "identity_foreign";

/** The daemon.json file name `startDaemon` writes (server.ts DAEMON_FILE). */
const DAEMON_FILE = "daemon.json";

export interface RefusedDaemonOptions {
  dirs: Pick<AppDirs, "runtime">;
  appVersion: string;
  profile: string;
  /** The store this computer was pointed at; shown redacted on /health as for a running daemon. */
  stateUrl: string;
  /** The refusal's sentence (IDENTITY_FOREIGN_SENTENCE). */
  sentence?: string;
  clock?: Clock;
  /** Quit in the desktop shell: POST /shutdown ends the process. */
  onShutdown?: () => void;
}

/** The redaction /health applies to a store address (a password never shows). */
export function redactStateUrl(url: string): string {
  return url.replace(/\/\/[^@]*@/, "//[REDACTED]@");
}

export function createRefusedDaemonApp(
  opts: RefusedDaemonOptions,
  token: string = randomBytes(32).toString("hex"),
): { app: Hono; token: string } {
  const clock = opts.clock ?? systemClock;
  const startedAt = clock.now();
  const sentence = opts.sentence ?? IDENTITY_FOREIGN_SENTENCE;
  const body = { code: REFUSED_CODE, message: sentence, details: {} };
  const app = new Hono();
  app.use(
    "*",
    cors({
      origin: (origin) => (isLocalOrigin(origin) ? origin : ""),
      allowHeaders: ["Authorization", "Content-Type", "Accept", "Last-Event-ID"],
      allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
      maxAge: 600,
    }),
  );
  app.get("/health", (c) => {
    const view: HealthView = {
      ok: true,
      version: opts.appVersion,
      profile: opts.profile,
      uptimeMs: clock.now() - startedAt,
      platform: osFacts().platform,
      stateUrl: redactStateUrl(opts.stateUrl),
      vaultBackend: "none",
      activeSessions: 0,
      killActive: false,
      // w8f-own-devices (W8e-left-31): the sentence is said once (`refused`); a screen that shows
      // the sandbox's reason does not repeat it.
      sandbox: { kind: "process", available: false, engine: "none", reason: "Not checked." },
      extensions: { enabled: 0, pending: 0 },
      running: null,
      refused: { code: REFUSED_CODE, sentence },
    };
    return c.json(view);
  });
  app.use("*", async (c, next) => {
    if (c.req.method === "OPTIONS") return next();
    const header = c.req.header("authorization") ?? "";
    const got = header.startsWith("Bearer ") ? header.slice(7) : (c.req.query("token") ?? "");
    if (got !== token)
      return c.json({ code: "unauthorized", message: "missing or invalid daemon token" }, 401);
    return next();
  });
  app.post("/shutdown", (c) => {
    if (!opts.onShutdown)
      return c.json({ code: "conflict", message: "this daemon cannot be stopped over HTTP" }, 409);
    setTimeout(opts.onShutdown, 50);
    return c.json({ stopping: true }, 202);
  });
  app.all("*", (c) => c.json(body, 409));
  return { app, token };
}

/** Serve the refused daemon on 127.0.0.1 and write daemon.json as `startDaemon` does. */
export async function startRefusedDaemon(
  opts: RefusedDaemonOptions & { port?: number; host?: string },
): Promise<{ url: string; token: string; port: number; stop(): Promise<void> }> {
  const { app, token } = createRefusedDaemonApp(opts);
  const host = opts.host ?? "127.0.0.1";
  const server = serve({ fetch: app.fetch, hostname: host, port: opts.port ?? 0 });
  const port = await new Promise<number>((resolve, reject) => {
    server.once("listening", () => {
      const a = server.address();
      resolve(typeof a === "object" && a ? a.port : Number(opts.port ?? 0));
    });
    server.once("error", reject);
  });
  const clock = opts.clock ?? systemClock;
  mkdirSync(opts.dirs.runtime, { recursive: true });
  const file = join(opts.dirs.runtime, DAEMON_FILE);
  writeFileSync(
    file,
    JSON.stringify(
      {
        url: `http://${host}:${port}`,
        token,
        pid: process.pid,
        version: opts.appVersion,
        startedAt: clock.nowIso(),
      },
      null,
      2,
    ),
  );
  try {
    chmodSync(file, 0o600);
  } catch {
    // best effort on Windows
  }
  log("daemon").warn("start refused: this computer points at another person's data", {
    url: `http://${host}:${port}`,
  });
  return {
    url: `http://${host}:${port}`,
    token,
    port,
    stop: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
      }),
  };
}
