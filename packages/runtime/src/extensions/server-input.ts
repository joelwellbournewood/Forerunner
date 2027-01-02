import { ForerunnerError } from "@forerunner/platform";
import { isSecretRef } from "@forerunner/vault";
import { z } from "zod";
import { type CatalogEntry, type ConnectorTransport, parseCatalogEntry } from "./catalog.ts";
import { EMPTY_PERMISSIONS } from "./types.ts";

/**
 * What a person pastes to add an MCP server (ADR 0094, U-020): a command (`uvx some-server`)
 * or the JSON block most servers' instructions give (`{"mcpServers": {"name": {...}}}`). It
 * becomes an ordinary connector entry, so it goes through the same two approvals as one from
 * a URL. The command is split into an argv here and never reaches a shell.
 */

const fail = (message: string): never => {
  throw new ForerunnerError("validation", message);
};

const ServerJson = z.looseObject({
  command: z.union([z.string().min(1), z.array(z.string()).min(1)]).optional(),
  args: z.array(z.string()).default([]),
  env: z.record(z.string(), z.coerce.string()).default({}),
  cwd: z.string().optional(),
  url: z.string().optional(),
  headers: z.record(z.string(), z.string()).default({}),
});

/** Split a command line: spaces separate, quotes group, a backslash is a plain character (Windows paths). */
export function splitCommand(line: string): string[] {
  const out: string[] = [];
  let word = "";
  let open = false;
  let quote: string | null = null;
  for (const ch of line.trim()) {
    if (quote) {
      if (ch === quote) quote = null;
      else word += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      open = true;
    } else if (/\s/.test(ch)) {
      if (open) out.push(word);
      word = "";
      open = false;
    } else {
      if (/[|&;<>]/.test(ch))
        fail(`"${ch}" is shell syntax; give one program and its arguments, without a shell`);
      word += ch;
      open = true;
    }
  }
  if (quote) fail("a quote in the command is not closed");
  if (open) out.push(word);
  return out;
}

const RUNNERS = new Set([
  "uvx",
  "npx",
  "bunx",
  "pipx",
  "uv",
  "docker",
  "cmd",
  "node",
  "python",
  "py",
]);

/** A short name from the command: the package for a runner (`uvx mcp-for-blender`), else the program. */
function nameFromCommand(argv: readonly string[]): string {
  const base = (s: string) =>
    (s.split(/[\\/]/).pop() ?? s).replace(/\.(exe|cmd|bat|js|mjs|py)$/i, "").replace(/@[^@]*$/, "");
  const program = base(argv[0] ?? "");
  if (!RUNNERS.has(program.toLowerCase())) return program;
  const arg = argv
    .slice(1)
    .find((a) => !/^[-/]/.test(a) && !/^(run|exec|tool|x)$/.test(a) && !RUNNERS.has(a));
  return arg ? base(arg) : program;
}

function slug(name: string): string {
  const s = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return /^[a-z]/.test(s) ? s : `server-${s || "local"}`;
}

const CREDENTIAL_RE = /(key|token|secret|passw(or)?d|credential|authorization)/i;

/** A value that looks like a credential is never stored in a row: it must be a vault reference. */
function refusePlainCredentials(values: Record<string, string>): void {
  for (const [k, v] of Object.entries(values))
    if (v && CREDENTIAL_RE.test(k) && !isSecretRef(v))
      fail(
        `${k} looks like a secret, and this form does not keep secrets: store it with "fr vault set <name>", then write "secret:<name>" as its value here`,
      );
}

function parseJson(text: string): { name: string | null; server: z.infer<typeof ServerJson> } {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    try {
      // Instructions often show only the inner part: "blender": { ... }
      json = JSON.parse(`{${text.replace(/,\s*$/, "")}}`);
    } catch {
      return fail("this looks like JSON but is not valid; paste the whole block");
    }
  }
  let body = json as Record<string, unknown>;
  for (const key of ["mcpServers", "servers", "mcp"]) {
    const inner = body[key];
    if (inner && typeof inner === "object") {
      body = inner as Record<string, unknown>;
      break;
    }
  }
  let name: string | null = null;
  let raw: unknown = body;
  if (body.command === undefined && body.url === undefined) {
    const entries = Object.entries(body);
    if (entries.length !== 1)
      fail(
        entries.length === 0
          ? "no server in this JSON"
          : `this JSON has ${entries.length} servers (${entries.map(([k]) => k).join(", ")}); add them one at a time`,
      );
    [name, raw] = entries[0] as [string, unknown];
  }
  const parsed = ServerJson.safeParse(raw);
  if (!parsed.success) return fail("this JSON does not describe an MCP server (command or url)");
  return { name, server: parsed.data };
}

/** The connector entry for a pasted command or JSON block. Throws `validation` in plain words. */
export function parseServerInput(text: string): CatalogEntry {
  const input = text.trim();
  if (!input) fail("paste a web address, a command or the server's JSON");
  if (/^(claude|codex|gemini)\s+mcp\s+add\b/i.test(input))
    fail(
      "that command adds the server to another app; paste only the part that starts it, for example: uvx some-server",
    );
  let name: string;
  let transport: ConnectorTransport;
  // A block starts with a brace, or with a quoted name when only its inner part was copied.
  if (input.startsWith("{") || /^"[^"]*"\s*:/.test(input)) {
    const { name: given, server } = parseJson(input);
    refusePlainCredentials({ ...server.env, ...server.headers });
    if (server.url !== undefined) {
      if (!/^https?:\/\//i.test(server.url) || !URL.canParse(server.url))
        fail("the server's url must be an http(s) address");
      transport = { type: "http", url: server.url, headers: server.headers };
      name = given ?? new URL(server.url).hostname;
    } else if (server.command !== undefined) {
      // A single string is the program; some instructions put the whole line in it.
      const argv = [
        ...(Array.isArray(server.command)
          ? server.command
          : server.args.length
            ? [server.command]
            : splitCommand(server.command)),
        ...server.args,
      ];
      transport = {
        type: "stdio",
        command: argv[0] as string,
        args: argv.slice(1),
        env: server.env,
        ...(server.cwd ? { cwd: server.cwd } : {}),
      };
      name = given ?? nameFromCommand(argv);
    } else return fail("this JSON does not describe an MCP server (command or url)");
  } else {
    const argv = splitCommand(input);
    transport = { type: "stdio", command: argv[0] as string, args: argv.slice(1), env: {} };
    name = nameFromCommand(argv);
  }
  const id = slug(name);
  return parseCatalogEntry(
    {
      id: `local-${id}`,
      kind: "connector",
      name: id,
      description:
        transport.type === "http"
          ? `MCP server at ${transport.url}`
          : `MCP server on this PC: ${[transport.command, ...transport.args].join(" ")}`,
      version: "",
      transport,
      permissions: { ...EMPTY_PERMISSIONS },
    },
    "pasted server",
  );
}
