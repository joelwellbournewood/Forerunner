import { randomBytes } from "node:crypto";
import { type Clock, errorMessage, ForerunnerError, log } from "@forerunner/platform";
import { redactValues, type Vault } from "@forerunner/vault";
import {
  auth,
  extractWWWAuthenticateParams,
  type OAuthClientProvider,
  type OAuthDiscoveryState,
  refreshAuthorization,
} from "@modelcontextprotocol/sdk/client/auth.js";
import {
  InvalidClientError,
  InvalidGrantError,
  UnauthorizedClientError,
} from "@modelcontextprotocol/sdk/server/auth/errors.js";
import type {
  OAuthClientInformationMixed,
  OAuthClientMetadata,
  OAuthTokens,
} from "@modelcontextprotocol/sdk/shared/auth.js";
import type { FetchLike } from "./catalog.ts";

/**
 * Browser sign-in for remote MCP servers (ADR 0094, U-019): the MCP authorization flow
 * (RFC 9728 discovery, dynamic client registration, authorization code with PKCE) started by
 * the human's click and finished on the daemon's loopback callback. What it yields lives in
 * one vault entry per extension under the reserved `forerunner.` prefix, so no extension,
 * token or agent can name it; rows, audit, events and logs never carry it. `fetchFor` is the
 * only thing that uses a token: it adds the header for the server's own origin and renews an
 * expired one, once however many calls are waiting (servers rotate refresh tokens).
 */

export const MCP_OAUTH_CALLBACK_PATH = "/extensions/oauth/callback";
/** A started sign-in the browser never came back from is forgotten after this long. */
export const SIGN_IN_TTL_MS = 10 * 60_000;
const RENEW_EARLY_MS = 60_000;
const REQUEST_TIMEOUT_MS = 20_000;

export function mcpOauthSecretName(extensionId: string): string {
  return `forerunner.mcp_oauth.${extensionId.toLowerCase()}`;
}

interface StoredSignIn {
  /** The server the tokens are for: an entry for another URL is never used. */
  serverUrl: string;
  client: OAuthClientInformationMixed;
  redirectUrl: string;
  tokens: OAuthTokens | null;
  expiresAt: number | null;
  discovery: OAuthDiscoveryState;
}

interface PendingSignIn<A> {
  extensionId: string;
  serverUrl: string;
  provider: InteractiveProvider;
  expiresAt: number;
  actor: A;
}

export interface McpOAuthDeps {
  vault: Pick<Vault, "get" | "set" | "delete">;
  clock: Clock;
  fetch?: FetchLike;
}

function isLoopback(host: string): boolean {
  return host === "127.0.0.1" || host === "localhost" || host === "[::1]" || host === "::1";
}

/** Sign-in pages and token endpoints: https, or http on this machine only. */
function assertSafeEndpoint(url: string | URL, what: string): void {
  const u = new URL(url);
  if (u.protocol === "https:" || (u.protocol === "http:" && isLoopback(u.hostname))) return;
  throw new ForerunnerError("validation", `the server's ${what} is not an https address`);
}

/** One sign-in in progress, for the SDK's `auth()`; everything stays in memory until it is done. */
class InteractiveProvider implements OAuthClientProvider {
  client: OAuthClientInformationMixed | undefined;
  received: OAuthTokens | null = null;
  discovery: OAuthDiscoveryState | undefined;
  authorizeUrl: URL | null = null;
  private verifier = "";

  constructor(
    readonly redirectUrl: string,
    private readonly stateValue: string,
    client: OAuthClientInformationMixed | undefined,
  ) {
    this.client = client;
  }

  get clientMetadata(): OAuthClientMetadata {
    const methods =
      this.discovery?.authorizationServerMetadata?.token_endpoint_auth_methods_supported;
    return {
      client_name: "Forerunner",
      redirect_uris: [this.redirectUrl],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method:
        !methods || methods.includes("none") ? "none" : (methods[0] as string),
    };
  }
  state(): string {
    return this.stateValue;
  }
  clientInformation(): OAuthClientInformationMixed | undefined {
    return this.client;
  }
  saveClientInformation(c: OAuthClientInformationMixed): void {
    this.client = c;
  }
  /** Never a stored token: this is a fresh sign-in. */
  tokens(): undefined {
    return undefined;
  }
  saveTokens(t: OAuthTokens): void {
    this.received = t;
  }
  redirectToAuthorization(url: URL): void {
    this.authorizeUrl = url;
  }
  saveCodeVerifier(v: string): void {
    this.verifier = v;
  }
  codeVerifier(): string {
    return this.verifier;
  }
  saveDiscoveryState(s: OAuthDiscoveryState): void {
    this.discovery = s;
  }
  discoveryState(): OAuthDiscoveryState | undefined {
    return this.discovery;
  }
  invalidateCredentials(scope: "all" | "client" | "tokens" | "verifier" | "discovery"): void {
    if (scope === "all" || scope === "client") this.client = undefined;
  }
}

export class McpOAuth<A = unknown> {
  private readonly logger = log("extensions:oauth");
  private readonly pending = new Map<string, PendingSignIn<A>>();
  private readonly renewals = new Map<string, Promise<StoredSignIn | null>>();
  private readonly values = new Set<string>();

  constructor(private readonly deps: McpOAuthDeps) {}

  /** Start a sign-in: the address the human's browser opens. Only called on their click. */
  async begin(
    ext: { id: string; name: string; serverUrl: string },
    redirectUrl: string,
    actor: A,
  ): Promise<{ authorizeUrl: string }> {
    const now = this.deps.clock.now();
    for (const [state, p] of this.pending)
      if (p.expiresAt <= now || p.extensionId === ext.id) this.pending.delete(state);
    const stored = await this.read(ext.id, ext.serverUrl);
    const state = randomBytes(32).toString("base64url");
    const provider = new InteractiveProvider(
      redirectUrl,
      state,
      // A registration is for one redirect address; the daemon's port can change.
      stored?.redirectUrl === redirectUrl ? stored.client : undefined,
    );
    try {
      await auth(provider, {
        serverUrl: ext.serverUrl,
        fetchFn: this.fetchFn,
        ...(await this.challenge(ext.serverUrl)),
      });
    } catch (e) {
      const why = this.redact(errorMessage(e));
      this.logger.info("sign-in not offered", { extension: ext.name, error: why });
      throw new ForerunnerError(
        "unavailable",
        `${ext.name} asks for a sign-in, but its sign-in could not be started: ${why}. If the server gives you an API key instead, it needs a manifest that names the key (docs: adding a connector).`,
        { retryable: true, cause: e },
      );
    }
    if (!provider.authorizeUrl)
      throw new ForerunnerError("unavailable", `${ext.name} gave no sign-in page`);
    assertSafeEndpoint(provider.authorizeUrl, "sign-in page");
    const tokenEndpoint = provider.discovery?.authorizationServerMetadata?.token_endpoint;
    if (tokenEndpoint) assertSafeEndpoint(tokenEndpoint, "token endpoint");
    this.pending.set(state, {
      extensionId: ext.id,
      serverUrl: ext.serverUrl,
      provider,
      expiresAt: now + SIGN_IN_TTL_MS,
      actor,
    });
    return { authorizeUrl: provider.authorizeUrl.href };
  }

  /**
   * The browser came back. `state` is single use and unguessable: it is what lets the callback
   * route go without the daemon token.
   */
  async finish(reply: {
    state?: string;
    code?: string;
    error?: string;
    iss?: string;
  }): Promise<{ extensionId: string; actor: A }> {
    const p = reply.state ? this.pending.get(reply.state) : undefined;
    if (reply.state) this.pending.delete(reply.state);
    if (!p || p.expiresAt <= this.deps.clock.now())
      throw new ForerunnerError(
        "validation",
        "this sign-in is no longer waiting; start it again in Forerunner",
      );
    if (reply.error || !reply.code)
      throw new ForerunnerError(
        "validation",
        `the sign-in was not completed${reply.error ? ` (${reply.error.slice(0, 80)})` : ""}`,
      );
    const issuer = p.provider.discovery?.authorizationServerMetadata?.issuer;
    if (reply.iss && issuer && reply.iss !== issuer)
      throw new ForerunnerError("validation", "the sign-in answer came from another server");
    try {
      await auth(p.provider, {
        serverUrl: p.serverUrl,
        authorizationCode: reply.code,
        fetchFn: this.fetchFn,
      });
    } catch (e) {
      throw new ForerunnerError(
        "unavailable",
        `the server did not accept the sign-in: ${this.redact(errorMessage(e))}`,
        { retryable: true },
      );
    }
    const { client, received, discovery, redirectUrl } = p.provider;
    if (!client || !received || !discovery)
      throw new ForerunnerError("unavailable", "the server returned no sign-in");
    await this.write(p.extensionId, {
      serverUrl: p.serverUrl,
      client,
      redirectUrl,
      tokens: received,
      expiresAt: this.expiry(received),
      discovery,
    });
    return { extensionId: p.extensionId, actor: p.actor };
  }

  /** A fetch that carries the extension's sign-in, or undefined when it has none. */
  async fetchFor(extensionId: string, serverUrl: string): Promise<FetchLike | undefined> {
    if (!(await this.read(extensionId, serverUrl))?.tokens) return undefined;
    const origin = new URL(serverUrl).origin;
    const base = this.deps.fetch ?? globalThis.fetch;
    return async (input, init) => {
      if (new URL(input).origin !== origin) return base(input, init);
      const send = (token: string) => {
        const headers = new Headers(init?.headers);
        headers.set("authorization", `Bearer ${token}`);
        return base(input, { ...init, headers });
      };
      let s = await this.read(extensionId, serverUrl);
      if (
        s?.tokens &&
        s.expiresAt !== null &&
        s.expiresAt - RENEW_EARLY_MS <= this.deps.clock.now()
      )
        s = await this.renew(extensionId, serverUrl, s.tokens.access_token);
      if (!s?.tokens) return base(input, init);
      const used = s.tokens.access_token;
      const res = await send(used);
      if (res.status !== 401) return res;
      const next = await this.renew(extensionId, serverUrl, used);
      if (!next?.tokens || next.tokens.access_token === used) return res;
      await res.body?.cancel();
      return send(next.tokens.access_token);
    };
  }

  /** Forget an extension's sign-in (it was removed or refused). */
  async forget(extensionId: string): Promise<void> {
    for (const [state, p] of this.pending)
      if (p.extensionId === extensionId) this.pending.delete(state);
    await this.deps.vault.delete(mcpOauthSecretName(extensionId));
  }

  redact(text: string): string {
    return redactValues(text, this.values);
  }

  // ---------------------------------------------------------------------------------------

  private readonly fetchFn = (input: string | URL, init?: RequestInit): Promise<Response> =>
    (this.deps.fetch ?? globalThis.fetch)(String(input), {
      ...init,
      signal: init?.signal ?? AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

  /** What the server's own 401 says about where to sign in; empty when it says nothing. */
  private async challenge(
    serverUrl: string,
  ): Promise<{ resourceMetadataUrl?: URL; scope?: string }> {
    const res = await this.fetchFn(serverUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 0, method: "ping" }),
    });
    await res.body?.cancel();
    const { resourceMetadataUrl, scope } = extractWWWAuthenticateParams(res);
    return {
      ...(resourceMetadataUrl ? { resourceMetadataUrl } : {}),
      ...(scope ? { scope } : {}),
    };
  }

  private expiry(t: OAuthTokens): number | null {
    return t.expires_in === undefined ? null : this.deps.clock.now() + t.expires_in * 1000;
  }

  /** One renewal at a time per extension; a caller whose token was already replaced gets the new one. */
  private renew(
    extensionId: string,
    serverUrl: string,
    used: string,
  ): Promise<StoredSignIn | null> {
    const running = this.renewals.get(extensionId);
    if (running) return running;
    const p = this.renewOnce(extensionId, serverUrl, used).finally(() =>
      this.renewals.delete(extensionId),
    );
    this.renewals.set(extensionId, p);
    return p;
  }

  private async renewOnce(
    extensionId: string,
    serverUrl: string,
    used: string,
  ): Promise<StoredSignIn | null> {
    const s = await this.read(extensionId, serverUrl);
    if (!s?.tokens) return null;
    if (s.tokens.access_token !== used) return s;
    const refreshToken = s.tokens.refresh_token;
    if (!refreshToken) return null;
    try {
      const resource = s.discovery.resourceMetadata?.resource;
      const tokens = await refreshAuthorization(s.discovery.authorizationServerUrl, {
        metadata: s.discovery.authorizationServerMetadata,
        clientInformation: s.client,
        refreshToken,
        ...(resource ? { resource } : {}),
        fetchFn: this.fetchFn,
      });
      const next = { ...s, tokens, expiresAt: this.expiry(tokens) };
      // Removed while the renewal ran: nothing is stored again.
      if (!(await this.read(extensionId, serverUrl))) return null;
      await this.write(extensionId, next);
      return next;
    } catch (e) {
      if (
        e instanceof InvalidGrantError ||
        e instanceof InvalidClientError ||
        e instanceof UnauthorizedClientError
      ) {
        // The server ended it: keep the registration, drop the tokens, ask to sign in again.
        await this.write(extensionId, { ...s, tokens: null, expiresAt: null });
        return null;
      }
      throw new ForerunnerError(
        "unavailable",
        `the sign-in could not be renewed: ${this.redact(errorMessage(e))}`,
        { retryable: true },
      );
    }
  }

  private async read(extensionId: string, serverUrl: string): Promise<StoredSignIn | null> {
    const raw = await this.deps.vault.get(mcpOauthSecretName(extensionId));
    if (!raw) return null;
    try {
      const s = JSON.parse(raw) as StoredSignIn;
      this.remember(s);
      return s.serverUrl === serverUrl ? s : null;
    } catch {
      return null;
    }
  }

  private async write(extensionId: string, s: StoredSignIn): Promise<void> {
    this.remember(s);
    await this.deps.vault.set(mcpOauthSecretName(extensionId), JSON.stringify(s));
  }

  private remember(s: StoredSignIn): void {
    for (const v of [
      s.tokens?.access_token,
      s.tokens?.refresh_token,
      s.tokens?.id_token,
      s.client.client_secret,
    ])
      if (v) this.values.add(v);
  }
}
