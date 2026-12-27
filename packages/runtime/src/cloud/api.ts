import { createHash } from "node:crypto";
import Anthropic, { toFile } from "@anthropic-ai/sdk";
import { ForerunnerError } from "@forerunner/platform";

/**
 * What the cloud service needs of Anthropic's Claude Managed Agents (ADR 0138), on the person's
 * API key. One place for every call, so a test stands in at the address, not at this file.
 */

const BETA = "managed-agents-2026-04-01" as const;
const LIST_BETAS = { betas: [BETA] };

export type CloudEffort = "low" | "medium" | "high" | "xhigh" | "max";

export interface CloudAgentSpec {
  name: string;
  /** What the lead reads to choose it. */
  description: string;
  model: string;
  effort: CloudEffort;
  system: string;
  skillIds: string[];
  /** Reads and runs only: the reviewer changes no file. */
  readsOnly?: boolean;
  /** The agents it may hand work to. */
  helpers?: { id: string; version: number }[];
}

export interface CloudSessionState {
  id: string;
  /** Working, or idle for a reason, or gone for good. */
  state: "working" | "idle" | "over";
  /** Why it is idle: `end_turn`, `budget_reached`, `requires_action`, `retries_exhausted`. */
  stopReason: string | null;
  /** What it cost so far by Anthropic's own count, in cents. */
  costCents: number;
  tokensIn: number;
  tokensOut: number;
  cacheRead: number;
  cacheWrite: number;
  /** The lead's last message, when it is idle. */
  lastMessage: string | null;
}

export interface CloudOutput {
  id: string;
  name: string;
  bytes: number;
}

export interface CloudApi {
  environment(name: string): Promise<string>;
  skill(name: string, files: { path: string; bytes: Buffer }[]): Promise<string>;
  agent(spec: CloudAgentSpec): Promise<{ id: string; version: number }>;
  upload(name: string, bytes: Buffer): Promise<string>;
  start(o: {
    agent: { id: string; version: number };
    environmentId: string;
    title: string;
    limitCents: number;
    files: { id: string; path: string }[];
    message: string;
    /** This app's own id for the work, to find the session by when the answer was lost. */
    mark: string;
  }): Promise<string>;
  /** The session with this mark, made at or after `since`; null when there is none. */
  find(mark: string, since: string): Promise<string | null>;
  state(sessionId: string): Promise<CloudSessionState>;
  interrupt(sessionId: string): Promise<void>;
  outputs(sessionId: string): Promise<CloudOutput[]>;
  download(fileId: string, maxBytes: number): Promise<Buffer>;
  /** Deletes the session with all it holds; false: it is not there (any more). */
  remove(sessionId: string): Promise<boolean>;
  removeFile(fileId: string): Promise<void>;
  /** Tells two keys apart without holding either; null without a key. */
  keyPrint(salt: string): Promise<string | null>;
}

const text = (blocks: unknown): string =>
  (Array.isArray(blocks) ? blocks : [])
    .map((b) => (b as { type?: string; text?: string }).text ?? "")
    .join("\n")
    .trim();

/** Whether the thing asked for is gone at Anthropic (deleted there, or another account's key). */
export function isGone(e: unknown): boolean {
  return e instanceof Anthropic.NotFoundError;
}

/** Whether Anthropic does not take the key: switched off there, or without the right. */
export function keyRefused(e: unknown): boolean {
  return e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError;
}

/** Whether Anthropic answered at all: a "no" is final for now, a lost line is not. */
export function wasRefused(e: unknown): boolean {
  return e instanceof Anthropic.APIError && typeof e.status === "number" && e.status < 500;
}

/** Whether Anthropic's service or the way to it failed, not this computer. */
export function wasCloudsFault(e: unknown): boolean {
  return e instanceof Anthropic.APIError;
}

export function createCloudApi(o: {
  key: () => Promise<string | null>;
  baseURL?: string | undefined;
  defaultHeaders?: Record<string, string> | undefined;
  fetch?: typeof fetch | undefined;
}): CloudApi {
  const client = async (maxRetries = 2) => {
    const apiKey = await o.key();
    if (!apiKey)
      throw new ForerunnerError("provider_auth", "Work in the cloud needs an Anthropic API key.");
    return new Anthropic({
      apiKey,
      authToken: null,
      maxRetries,
      ...(o.baseURL ? { baseURL: o.baseURL } : {}),
      ...(o.defaultHeaders ? { defaultHeaders: o.defaultHeaders } : {}),
      ...(o.fetch ? { fetch: o.fetch } : {}),
    });
  };
  const ignoreGone = (e: unknown) => {
    if (!isGone(e)) throw e;
  };
  return {
    environment: async (name) =>
      (
        await (
          await client()
        ).beta.environments.create({
          name,
          description: "Where Forerunner's cloud work runs: package registries, no other site.",
          config: {
            type: "cloud",
            networking: { type: "limited", allowed_hosts: [], allow_package_managers: true },
          },
        })
      ).id,
    skill: async (name, files) =>
      (
        await (
          await client()
        ).skills.create({
          display_name: name.slice(0, 255),
          files: await Promise.all(files.map((f) => toFile(f.bytes, `${name}/${f.path}`))),
        })
      ).id,
    agent: async (s) => {
      const always = { permission_policy: { type: "always_allow" as const } };
      const made = await (await client()).beta.agents.create({
        name: s.name,
        description: s.description,
        model: { id: s.model, effort: s.effort },
        system: s.system,
        skills: s.skillIds.map((id) => ({
          type: "custom" as const,
          skill_id: id,
          version: "latest",
        })),
        tools: [
          {
            type: "agent_toolset_20260401",
            default_config: { enabled: true, ...always },
            configs: [
              { name: "web_fetch", enabled: false },
              { name: "web_search", enabled: false },
              ...(s.readsOnly
                ? [
                    { name: "write" as const, enabled: false },
                    { name: "edit" as const, enabled: false },
                  ]
                : []),
            ],
          },
        ],
        ...(s.helpers?.length
          ? {
              multiagent: {
                type: "multiagent_20261001" as const,
                subagents: {
                  type: "enabled" as const,
                  predefined_agents: s.helpers.map((h) => ({ type: "agent" as const, ...h })),
                  inline_agents: { type: "disabled" as const },
                },
                workflows: { type: "disabled" as const },
              },
            }
          : {}),
      });
      return { id: made.id, version: made.version };
    },
    upload: async (name, bytes) =>
      (await (await client()).files.upload({ file: await toFile(bytes, name) })).id,
    // Never sent twice: a second session would do, and cost, the same work again.
    start: async (s) =>
      (
        await (
          await client(0)
        ).beta.sessions.create({
          agent: { type: "agent", ...s.agent },
          environment_id: s.environmentId,
          title: s.title.slice(0, 200),
          budget: {
            type: "limit",
            max_list_cost: { amount: String(s.limitCents), currency: "USD" },
          },
          metadata: { forerunner: s.mark },
          resources: s.files.map((f) => ({
            type: "file" as const,
            file_id: f.id,
            mount_path: f.path,
          })),
          initial_events: [{ type: "user.message", content: [{ type: "text", text: s.message }] }],
        })
      ).id,
    find: async (mark, since) => {
      const sessions = (await client()).beta.sessions.list({ "created_at[gte]": since });
      for await (const s of sessions) if (s.metadata.forerunner === mark) return s.id;
      return null;
    },
    state: async (id) => {
      const c = await client();
      const s = await c.beta.sessions.retrieve(id);
      // The status alone does not tell a session that has not begun from one that has ended.
      let stopReason: string | null = null;
      let lastMessage: string | null = null;
      let ended = false;
      if (s.status === "idle") {
        const page = await c.beta.sessions.events.list(id, { order: "desc", limit: 50 });
        for (const e of page.data) {
          if (e.type === "session.status_running" && !ended) break;
          if (e.type === "session.status_idle" && !ended) {
            ended = true;
            stopReason = e.stop_reason.type;
          }
          if (e.type === "agent.message" && ended && lastMessage === null)
            lastMessage = text(e.content) || null;
        }
      }
      const cents = Number(s.usage.list_cost?.amount ?? 0);
      return {
        id,
        state: s.status === "terminated" ? "over" : ended ? "idle" : "working",
        stopReason,
        costCents: Number.isFinite(cents) ? cents : 0,
        tokensIn: s.usage.input_tokens ?? 0,
        tokensOut: s.usage.output_tokens ?? 0,
        cacheRead: s.usage.cache_read_input_tokens ?? 0,
        cacheWrite:
          (s.usage.cache_creation?.ephemeral_1h_input_tokens ?? 0) +
          (s.usage.cache_creation?.ephemeral_5m_input_tokens ?? 0),
        lastMessage,
      };
    },
    interrupt: async (id) => {
      await (await client()).beta.sessions.events.send(id, {
        events: [{ type: "user.interrupt" }],
      });
    },
    outputs: async (id) => {
      const out: CloudOutput[] = [];
      const files = (await client()).beta.files.list({ scope_id: id, ...LIST_BETAS });
      for await (const f of files)
        if (f.downloadable) out.push({ id: f.id, name: f.filename, bytes: f.size_bytes });
      return out;
    },
    download: async (id, maxBytes) => {
      const res = await (await client()).beta.files.download(id, LIST_BETAS);
      const bytes = Buffer.from(await res.arrayBuffer());
      if (bytes.length > maxBytes)
        throw new ForerunnerError("validation", "the cloud's file is too large");
      return bytes;
    },
    remove: async (id) => {
      try {
        await (await client()).beta.sessions.delete(id);
        return true;
      } catch (e) {
        ignoreGone(e);
        return false;
      }
    },
    removeFile: async (id) => {
      await (await client()).files.delete(id).catch(ignoreGone);
    },
    keyPrint: async (salt) => {
      const key = await o.key();
      return key ? createHash("sha256").update(`${salt}\n${key}`).digest("hex").slice(0, 16) : null;
    },
  };
}
