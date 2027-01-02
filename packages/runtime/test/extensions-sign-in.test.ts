import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Logger, type LogRecord, SimulatedClock } from "@forerunner/platform";
import { openStore } from "@forerunner/state";
import { MemoryVault, SecretResolver } from "@forerunner/vault";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TokenIssuer } from "../src/enforcement/token.ts";
import {
  createExtensionsRoutes,
  DefaultMcpConnectorFactory,
  ExtensionRegistry,
  type ExtensionView,
  McpOAuth,
  MemoryExtensionApprovals,
  mcpOauthSecretName,
} from "../src/extensions/index.ts";
import { buildFakeMcpServer, testCatalog } from "./extensions-helpers.ts";

/**
 * Browser sign-in for remote MCP servers (ADR 0094, U-019), against a server on 127.0.0.1 that
 * behaves as OpenArt's does: 401 with `resource_metadata`, an authorization server with dynamic
 * registration, public clients, PKCE S256, and refresh tokens that are single use.
 */

const body = async (req: IncomingMessage) => {
  let text = "";
  for await (const c of req) text += c;
  return text;
};

async function oauthServer(opts: { registration?: boolean } = {}) {
  const codes = new Map<string, string>();
  const valid = { access: new Set<string>(), refresh: new Set<string>() };
  const counts = { register: 0, refresh: 0 };
  let n = 0;
  let base = "";
  const issue = () => {
    n += 1;
    const access = ["access", "value", "for", "tests", n].join("-"); // not-a-secret
    const refresh = ["refresh", "value", "for", "tests", n].join("-"); // not-a-secret
    valid.access.clear();
    valid.access.add(access);
    valid.refresh.add(refresh);
    return {
      access_token: access,
      refresh_token: refresh,
      token_type: "Bearer",
      expires_in: 3600,
      scope: "full_access",
    };
  };
  const server: Server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", base);
    const json = (status: number, value: unknown, headers: Record<string, string> = {}) => {
      res.writeHead(status, { "content-type": "application/json", ...headers });
      res.end(JSON.stringify(value));
    };
    if (url.pathname === "/mcp") {
      const token = (req.headers.authorization ?? "").replace("Bearer ", "");
      if (!valid.access.has(token))
        return json(
          401,
          { error: "invalid_token" },
          {
            "www-authenticate": `Bearer error="invalid_token", resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"`,
          },
        );
      const mcp = buildFakeMcpServer();
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      await mcp.connect(transport);
      return transport.handleRequest(req, res);
    }
    if (url.pathname === "/.well-known/oauth-protected-resource/mcp")
      return json(200, {
        resource: `${base}/mcp`,
        authorization_servers: [base],
        scopes_supported: ["full_access"],
      });
    if (url.pathname === "/.well-known/oauth-authorization-server")
      return json(200, {
        issuer: base,
        authorization_endpoint: `${base}/authorize`,
        token_endpoint: `${base}/token`,
        ...(opts.registration === false ? {} : { registration_endpoint: `${base}/register` }),
        response_types_supported: ["code"],
        grant_types_supported: ["authorization_code", "refresh_token"],
        code_challenge_methods_supported: ["S256"],
        token_endpoint_auth_methods_supported: ["none"],
      });
    if (url.pathname === "/register" && opts.registration !== false) {
      counts.register += 1;
      const meta = JSON.parse(await body(req)) as Record<string, unknown>;
      return json(201, { ...meta, client_id: `client-${counts.register}` });
    }
    if (url.pathname === "/token") {
      const form = new URLSearchParams(await body(req));
      if (form.get("grant_type") === "authorization_code") {
        const challenge = codes.get(form.get("code") ?? "");
        codes.delete(form.get("code") ?? "");
        const got = createHash("sha256")
          .update(form.get("code_verifier") ?? "")
          .digest("base64url");
        return challenge === got ? json(200, issue()) : json(400, { error: "invalid_grant" });
      }
      counts.refresh += 1;
      const old = form.get("refresh_token") ?? "";
      return valid.refresh.delete(old) ? json(200, issue()) : json(400, { error: "invalid_grant" });
    }
    return json(404, { error: "not found" });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    url: `${base}/mcp`,
    valid,
    counts,
    /** The human signs in on the authorization page: what the browser is sent back with. */
    visit(authorizeUrl: string): string {
      const u = new URL(authorizeUrl);
      expect(u.pathname).toBe("/authorize");
      expect(u.searchParams.get("code_challenge_method")).toBe("S256");
      const code = `code-${codes.size + 1}-${n}`;
      codes.set(code, u.searchParams.get("code_challenge") ?? "");
      const back = new URL(u.searchParams.get("redirect_uri") ?? "");
      back.searchParams.set("code", code);
      back.searchParams.set("state", u.searchParams.get("state") ?? "");
      return back.href;
    },
    close: () =>
      new Promise<void>((r) => {
        server.closeAllConnections();
        server.close(() => r());
      }),
  };
}

async function setup(opts: { registration?: boolean } = {}) {
  const remote = await oauthServer(opts);
  const clock = new SimulatedClock("2027-01-02T08:00:00Z");
  const store = await openStore({ url: "sqlite::memory:", clock });
  const vault = new MemoryVault({});
  const logs: LogRecord[] = [];
  const stopLogs = Logger.addSink((r) => logs.push(r));
  const approvals = new MemoryExtensionApprovals("pending");
  const build = () =>
    new ExtensionRegistry({
      extensions: store.extension,
      audit: store.auditLog,
      clock,
      catalog: testCatalog(),
      approvals,
      connectors: new DefaultMcpConnectorFactory(),
      secrets: new SecretResolver(vault),
      oauth: new McpOAuth({ vault, clock }),
      tokens: new TokenIssuer({ now: () => clock.now() }),
    });
  const registry = build();
  const app = createExtensionsRoutes({ registry, actor: () => ({ humanId: "h-1" }) });
  const post = async (path: string, value?: unknown) => {
    const res = await app.fetch(
      new Request(`http://127.0.0.1:4567${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(value ?? {}),
      }),
    );
    return { status: res.status, json: (await res.json()) as Record<string, unknown> };
  };
  const add = async () => {
    const r = await post("/extensions", { url: remote.url });
    return r.json as unknown as ExtensionView;
  };
  /** Add, allow the first start, sign in, and grant: the whole way a person goes. */
  const connect = async () => {
    const { id } = await add();
    await post(`/extensions/${id}/approve`);
    const begun = await post(`/extensions/${id}/sign-in`);
    await app.fetch(new Request(remote.visit(begun.json.authorizeUrl as string)));
    await post(`/extensions/${id}/approve`);
    return registry.get(id);
  };
  const call = (reg = registry) => {
    const tool = reg.bridgedTools().find((t) => t.name.endsWith(".fetch_page"));
    if (!tool) throw new Error("no tool");
    return tool.execute({ url: "https://example.com" }, {} as never);
  };
  return {
    remote,
    clock,
    store,
    vault,
    logs,
    registry,
    build,
    app,
    post,
    add,
    connect,
    call,
    close: async () => {
      stopLogs();
      await registry.close();
      await store.close();
      await remote.close();
    },
  };
}

describe("a remote MCP server that wants a browser sign-in", () => {
  let w: Awaited<ReturnType<typeof setup>>;
  beforeEach(async () => {
    w = await setup();
  });
  afterEach(() => w.close());

  it("says it needs a sign-in, opens one on the click, and goes on to the grant by itself", async () => {
    const added = await w.add();
    expect(added.signIn).toBeNull();
    // Before the human's first yes no sign-in can be started.
    expect((await w.post(`/extensions/${added.id}/sign-in`)).status).toBe(400);

    const allowed = await w.post(`/extensions/${added.id}/approve`);
    expect(allowed.status).toBe(202);
    expect(allowed.json).toMatchObject({
      status: "pending_approval",
      pendingStage: "discovery",
      signIn: "needed",
      error: expect.stringMatching(/needs you to sign in/),
    });

    const begun = await w.post(`/extensions/${added.id}/sign-in`);
    expect(begun.status).toBe(200);
    const back = w.remote.visit(begun.json.authorizeUrl as string);
    expect(back).toMatch(/^http:\/\/127\.0\.0\.1:4567\/extensions\/oauth\/callback\?/);
    const page = await w.app.fetch(new Request(back));
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("Signed in to");

    const reviewed = await w.registry.get(added.id);
    expect(reviewed).toMatchObject({ pendingStage: "grant", signIn: "done", error: null });
    expect(reviewed.review?.tools).toHaveLength(2);
    const granted = await w.post(`/extensions/${added.id}/approve`);
    expect(granted.json).toMatchObject({ status: "enabled", connected: true });
    expect((await w.call()).content).toContain("page at https://example.com");

    // The state is single use: the same address a second time is refused.
    expect((await w.app.fetch(new Request(back))).status).toBe(400);
  });

  it("keeps the sign-in in the vault only, survives a restart, and forgets it on remove", async () => {
    const view = await w.connect();
    const name = mcpOauthSecretName(view.id);
    const stored = await w.vault.get(name);
    const [access] = [...w.remote.valid.access];
    expect(stored).toContain(access);
    const seen = JSON.stringify([
      await w.store.extension.list(),
      await w.store.auditLog.list(),
      w.logs,
      view,
    ]);
    expect(seen).not.toContain("value-for-tests");

    await w.registry.close();
    const again = w.build();
    await again.start();
    expect(again.isConnected(view.id)).toBe(true);
    await again.remove(view.id);
    expect(await w.vault.get(name)).toBeNull();
  });

  it("renews an expired sign-in once for calls made at the same time", async () => {
    await w.connect();
    w.clock.advance(2 * 3600_000);
    w.remote.valid.access.clear();
    const results = await Promise.all([w.call(), w.call(), w.call()]);
    expect(results.every((r) => r.content.includes("page at"))).toBe(true);
    expect(w.remote.counts.refresh).toBe(1);
  });

  it("asks to sign in again when the server ends the sign-in, and reconnects after it", async () => {
    const view = await w.connect();
    w.remote.valid.access.clear();
    w.remote.valid.refresh.clear();
    await expect(w.call()).rejects.toMatchObject({
      code: "provider_auth",
      message: expect.stringMatching(/sign in again/),
    });
    await expect
      .poll(async () => (await w.registry.get(view.id)).signIn, { timeout: 3000 })
      .toBe("needed");
    expect((await w.registry.get(view.id)).status).toBe("error");
    const begun = await w.post(`/extensions/${view.id}/sign-in`);
    await w.app.fetch(new Request(w.remote.visit(begun.json.authorizeUrl as string)));
    expect(await w.registry.get(view.id)).toMatchObject({ status: "enabled", connected: true });
    // The same redirect address keeps its registration.
    expect(w.remote.counts.register).toBe(1);
  });

  it("refuses a made-up, cancelled or late answer and stores nothing", async () => {
    const added = await w.add();
    await w.post(`/extensions/${added.id}/approve`);
    const get = (url: string) => w.app.fetch(new Request(url));
    const cb = "http://127.0.0.1:4567/extensions/oauth/callback";
    expect((await get(`${cb}?code=x&state=made-up`)).status).toBe(400);
    const one = await w.post(`/extensions/${added.id}/sign-in`);
    const state = new URL(one.json.authorizeUrl as string).searchParams.get("state");
    const denied = await get(`${cb}?error=${encodeURIComponent("<b>no</b>")}&state=${state}`);
    expect(denied.status).toBe(400);
    expect(await denied.text()).not.toContain("<b>");
    const two = await w.post(`/extensions/${added.id}/sign-in`);
    w.clock.advance(11 * 60_000);
    expect((await get(w.remote.visit(two.json.authorizeUrl as string))).status).toBe(400);
    expect(await w.vault.list()).toEqual([]);
  });
});

it("says so when a server offers no registration for new apps", async () => {
  const w = await setup({ registration: false });
  try {
    const added = await w.add();
    await w.post(`/extensions/${added.id}/approve`);
    const r = await w.post(`/extensions/${added.id}/sign-in`);
    expect(r.status).toBe(503);
    expect(r.json.message).toMatch(/could not be started/);
  } finally {
    await w.close();
  }
});
