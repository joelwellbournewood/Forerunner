import { spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "@forerunner/platform/paths";

/**
 * A stand-in for Anthropic's Managed Agents: the calls Forerunner's work in the cloud makes, over
 * HTTP, in the shapes of the API's reference and of the real answers seen on 2026-12-26. Its
 * "agent" runs the scripts that were sent, for real, and `work` in place of a model: it changes
 * the project's copy and gives its report, or null for a task it does not finish.
 */
export interface FakeCloudTask {
  /** 1 for the first task of the list. */
  n: number;
  title: string;
  text: string;
  /** The project's copy "in the cloud". */
  dir: string;
}
export interface FakeCloudOptions {
  work(task: FakeCloudTask): Promise<string | null> | string | null;
  /** What each task costs, in cents. */
  taskCents?: number;
  /** What `save.sh` said when it refused; without this a refusal ends the test's cloud. */
  saveFailed?(said: string): void;
}

interface Session {
  id: string;
  body: Record<string, unknown> & {
    metadata?: Record<string, string>;
    budget?: { max_list_cost?: { amount: string } };
    resources?: { file_id: string; mount_path: string }[];
  };
  createdAt: string;
  status: "running" | "idle" | "terminated";
  stop: string | null;
  cents: number;
  last: string | null;
  interrupted: boolean;
  home: string;
}

export interface FakeCloud {
  url: string;
  /** Every request, "POST /v1/sessions". */
  calls: string[];
  /** What was sent to make something, by path. */
  sent: { path: string; body: Record<string, unknown> }[];
  sessions: Session[];
  /** The ids of the uploads that are still there. */
  uploads(): string[];
  /**
   * What the next requests with this "METHOD /path" start get instead: "drop" does the work and
   * then cuts the line, a number refuses with that status.
   */
  fail(call: string, how: "drop" | number, times?: number): void;
  options: FakeCloudOptions;
  close(): Promise<void>;
}

const read = async (req: IncomingMessage) => {
  const parts: Buffer[] = [];
  for await (const p of req) parts.push(p as Buffer);
  return Buffer.concat(parts);
};

function script(file: string, args: string[], env: Record<string, string>): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = spawn("bash", [file, ...args], {
      env: { ...process.env, ...env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
    });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    p.on("error", reject);
    p.on("close", (code) => (code ? reject(new Error(`${file}: ${out}`)) : resolve(out)));
  });
}

export async function startFakeCloud(options: FakeCloudOptions): Promise<FakeCloud> {
  const root = mkdtempSync(join(tmpdir(), "fake-cloud-"));
  const files = new Map<string, { name: string; bytes: Buffer }>();
  const failing: { call: string; how: "drop" | number; times: number }[] = [];
  const running = new Set<Promise<void>>();
  let count = 0;
  const id = (kind: string) => `${kind}_${String(++count).padStart(4, "0")}`;
  const cloud: FakeCloud = {
    url: "",
    calls: [],
    sent: [],
    sessions: [],
    uploads: () => [...files.keys()],
    fail: (call, how, times = 1) => void failing.push({ call, how, times }),
    options,
    close: async () => {
      for (const s of cloud.sessions) s.interrupted = true;
      await Promise.race([
        Promise.allSettled([...running]),
        new Promise((r) => setTimeout(r, 2_000).unref()),
      ]);
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
    },
  };

  const agent = async (s: Session) => {
    const at = (path: string) => join(s.home, "sent", basename(path));
    mkdirSync(join(s.home, "sent"), { recursive: true });
    for (const r of s.body.resources ?? [])
      writeFileSync(at(r.mount_path), files.get(r.file_id)?.bytes ?? Buffer.alloc(0));
    const dir = join(s.home, "project");
    const env = {
      FORERUNNER_SENT: join(s.home, "sent"),
      FORERUNNER_BACK: join(s.home, "outputs"),
      FORERUNNER_PROJECT: dir,
    };
    const limit = Number(s.body.budget?.max_list_cost?.amount ?? 0);
    await script(at("begin.sh"), [], env);
    const parts = readFileSync(at("tasks.md"), "utf8")
      .split(/^## Task (\d+): /m)
      .slice(1);
    for (let i = 0; i < parts.length && !s.interrupted; i += 2) {
      const [title = "", ...text] = (parts[i + 1] ?? "").split("\n");
      const n = Number(parts[i]);
      const report = await cloud.options.work({ n, title, text: text.join("\n").trim(), dir });
      s.cents += cloud.options.taskCents ?? 10;
      if (s.interrupted) break;
      if (limit && s.cents >= limit) {
        s.stop = "budget_reached";
        break;
      }
      if (report === null) continue;
      const file = join(s.home, `report-${n}.md`);
      writeFileSync(file, report);
      await script(at("save.sh"), [String(n), file], env).catch((e: Error) => {
        if (!cloud.options.saveFailed) throw e;
        cloud.options.saveFailed(e.message);
      });
    }
    s.last ??= s.stop ? null : "Everything on the list is done.";
    s.stop ??= "end_turn";
    s.status = "idle";
  };

  const outputs = (s: Session) => {
    const dir = join(s.home, "outputs");
    return existsSync(dir)
      ? readdirSync(dir).map((name) => ({ id: `${s.id}:${name}`, name, path: join(dir, name) }))
      : [];
  };

  const answer = async (
    method: string,
    path: string,
    query: URLSearchParams,
    raw: Buffer,
    type: string,
  ): Promise<{ status?: number; json?: unknown; bytes?: Buffer }> => {
    const gone = {
      status: 404,
      json: { type: "error", error: { type: "not_found_error", message: `Not found: ${path}` } },
    };
    const page = (data: unknown[]) => ({ json: { data, has_more: false, next_page: null } });
    if (method === "POST" && (path === "/v1/files" || path === "/v1/skills")) {
      const form = await new Response(new Uint8Array(raw), {
        headers: { "content-type": type },
      }).formData();
      if (path === "/v1/skills") {
        const names = form.getAll("files[]").map((f) => (f as File).name);
        cloud.sent.push({ path, body: { display_name: form.get("display_name"), files: names } });
        return { json: { id: id("skill"), type: "skill" } };
      }
      const file = form.get("file") as File;
      const made = id("file");
      files.set(made, { name: file.name, bytes: Buffer.from(await file.arrayBuffer()) });
      return { json: { id: made, type: "file", filename: file.name } };
    }
    const body = raw.length ? (JSON.parse(raw.toString("utf8")) as Session["body"]) : {};
    if (method === "POST" && !path.startsWith("/v1/sessions/")) cloud.sent.push({ path, body });
    if (method === "POST" && path === "/v1/environments") return { json: { id: id("env") } };
    if (method === "POST" && path === "/v1/agents")
      return { json: { id: id("agent"), version: 1 } };
    if (path === "/v1/sessions") {
      if (method === "GET")
        return page(
          cloud.sessions.map((s) => ({
            id: s.id,
            metadata: s.body.metadata ?? {},
            created_at: s.createdAt,
          })),
        );
      const s: Session = {
        ...{ id: id("sesn"), body, createdAt: new Date().toISOString(), status: "running" },
        ...{ stop: null, cents: 0, last: null, interrupted: false, home: "" },
      };
      s.home = join(root, s.id);
      mkdirSync(s.home);
      cloud.sessions.push(s);
      const job = agent(s).catch((e: unknown) => {
        s.last = String(e);
        s.stop = "retries_exhausted";
        s.status = "idle";
      });
      running.add(job);
      return { json: { id: s.id, status: "running" } };
    }
    if (path === "/v1/files") {
      const s = cloud.sessions.find((x) => x.id === query.get("scope_id"));
      return page(
        (s ? outputs(s) : []).map((o) => ({
          id: o.id,
          filename: o.name,
          size_bytes: readFileSync(o.path).length,
          downloadable: true,
        })),
      );
    }
    const file = /^\/v1\/files\/([^/]+)(\/content)?$/.exec(decodeURIComponent(path));
    if (file) {
      const key = file[1] as string;
      if (method === "DELETE") return files.delete(key) ? { json: { id: key } } : gone;
      const out = cloud.sessions.flatMap(outputs).find((o) => o.id === key);
      return out ? { bytes: readFileSync(out.path) } : gone;
    }
    const m = /^\/v1\/sessions\/([^/]+)(\/events)?$/.exec(path);
    const s = m && cloud.sessions.find((x) => x.id === m[1]);
    if (!m || !s) return gone;
    if (m[2] && method === "POST") {
      s.interrupted = true;
      return { json: { data: [] } };
    }
    if (m[2])
      return page([
        ...(s.stop
          ? [
              { id: "e3", type: "session.status_idle", stop_reason: { type: s.stop } },
              ...(s.last
                ? [{ id: "e2", type: "agent.message", content: [{ type: "text", text: s.last }] }]
                : []),
            ]
          : []),
        { id: "e1", type: "session.status_running" },
      ]);
    if (method === "DELETE") {
      cloud.sessions.splice(cloud.sessions.indexOf(s), 1);
      return { json: { id: s.id, type: "session_deleted" } };
    }
    return {
      json: {
        id: s.id,
        status: s.status,
        usage: {
          input_tokens: s.cents * 100,
          output_tokens: s.cents * 10,
          list_cost: { amount: String(s.cents), currency: "USD" },
        },
      },
    };
  };

  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? "/", "http://x");
    const call = `${req.method} ${url.pathname}`;
    cloud.calls.push(call);
    const raw = await read(req);
    const bad = failing.find((f) => f.times > 0 && call.startsWith(f.call));
    if (bad) bad.times--;
    const a =
      typeof bad?.how === "number"
        ? {
            status: bad.how,
            json: { type: "error", error: { type: "invalid_request_error", message: "Not now." } },
          }
        : await answer(
            req.method ?? "GET",
            url.pathname,
            url.searchParams,
            raw,
            String(req.headers["content-type"] ?? ""),
          );
    if (bad?.how === "drop") return void res.destroy();
    res.statusCode = a.status ?? 200;
    if (a.bytes) return void res.end(a.bytes);
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(a.json));
  };
  const server = createServer((req, res) => {
    handle(req, res).catch((e: unknown) => {
      res.statusCode = 500;
      res.end(JSON.stringify({ type: "error", error: { type: "api_error", message: String(e) } }));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  cloud.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return cloud;
}

/** For `work`: writes files into the project's copy. */
export function putFiles(dir: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
}
