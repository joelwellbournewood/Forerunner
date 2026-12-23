import {
  DesktopIndicatorEventData,
  type EventView,
  EventView as EventViewSchema,
  type RunningView,
  RunningView as RunningViewSchema,
  type SessionView,
  SessionView as SessionViewSchema,
  SpeakStartedView as SpeakStartedSchema,
  type SpeakStartedView,
} from "@forerunner/runtime/daemon/api-types";
import { z } from "zod";
import { type DaemonClient, routePath } from "./client.ts";

/**
 * Realtime from the daemon (ADR 0011, ADR 0025). Two streams: `/events` for the whole
 * install (inbox counts, session and project changes) and `/sessions/:id/events` for one
 * live log. Both use EventSource when the browser has it; EventSource cannot send headers, so
 * the bearer token travels as the `token` query parameter on these two routes only. When
 * EventSource is missing or gives up (readyState CLOSED, e.g. a 401 or a proxy that buffers),
 * the helper polls the JSON routes every `pollIntervalMs` (5 s) and retries SSE later, so the
 * UI never sits on a silent spinner.
 */

export type { DesktopIndicatorEventData };

export type StreamMode = "connecting" | "sse" | "polling" | "closed";

export interface ExtensionChanged {
  type: string;
  id: string;
  name: string;
}
/** "Update and restart": the daemon is going down and comes back as `targetVersion`. */
export interface RestartRequested {
  reason: string;
  targetVersion: string;
  fromVersion: string;
  exitCode: number;
}

export type DaemonEvent =
  | { event: "session.event"; data: EventView }
  | {
      event: "inbox.changed";
      data: {
        blockingCount: number;
        needsYouCount?: number;
        /**
         * Polling only (fixup-l4-selftasks-carried): the open cards the poll read, as their ids
         * in order, so a card that closed while another arrived is told although the count is
         * the same. The live stream names the closed card's conversation instead.
         */
        openCards?: string;
      };
    }
  | { event: "session.changed"; data: SessionView }
  /**
   * Something happened in a session (a task began, a step, the session ended): the install-wide
   * `/events` stream's `session.changed` frame, which carries the event's `{ type, payload }`,
   * not a session view. The shell re-reads the project cards on a session's start and end.
   */
  | { event: "session.activity"; data: SessionActivity }
  /** Polling only: the sessions running now, read on every poll (a session that ended is gone). */
  | { event: "sessions.running"; data: SessionView[] }
  | { event: "project.changed"; data: { id: string } }
  /**
   * d1109-chat-depth: a chat turn started, took a step or ended in this conversation (null: the
   * one outside any project); its screens re-read it (the answering line, the reply). `arrived`:
   * an answer came with it, which a window that does not show the conversation tells.
   */
  | { event: "conversation.changed"; data: { projectId: string | null; arrived?: Arrived } }
  /** An agent was renamed (U-025): `/me` and `/agents` are read again. */
  | { event: "agent.changed"; data: { id: string; name: string } }
  | { event: "extension.changed"; data: ExtensionChanged }
  | { event: "restart.requested"; data: RestartRequested }
  /** Desktop control's on-screen indicator (spec S.32): the banner shows while `on`. */
  | { event: "desktop.indicator"; data: DesktopIndicatorEventData }
  /** Something is being read aloud (ADR 0063); a speech player plays `player: "any"` ones. */
  | { event: "speak.started"; data: SpeakStartedView }
  | { event: "heartbeat"; data: { at: string } }
  /**
   * d1109-run-visible (V-1): what runs now changed; the run indicator's whole list (`GET
   * /running`). Polling reads `/running` on every tick and hands it on as this frame.
   */
  | { event: "run.changed"; data: RunningView[] };

/** What the daemon's `/events` stream says happened in a session (server.ts `onSession`). */
export interface SessionActivity {
  type: string;
  payload: Record<string, unknown>;
}
const SessionActivitySchema = z.object({
  type: z.string(),
  payload: z.record(z.string(), z.unknown()).default({}),
});

/** `needsYouCount` (design §3.8: every open card) is absent from an older daemon. */
const InboxChanged = z.object({
  blockingCount: z.number().int(),
  needsYouCount: z.number().int().optional(),
});
const ProjectChanged = z.object({ id: z.string() });
/** What came into a conversation that is new to the person (ADR 0129). */
const Arrived = z.object({
  from: z.enum(["chat", "agent"]),
  title: z.string().nullable(),
  text: z.string(),
  failed: z.boolean().optional(),
});
export type Arrived = z.infer<typeof Arrived>;
const ConversationChanged = z.object({
  projectId: z.string().nullable(),
  arrived: Arrived.optional(),
});
const AgentChanged = z.object({ id: z.string(), name: z.string() });
const ExtensionChangedSchema = z.object({ type: z.string(), id: z.string(), name: z.string() });
const RestartRequestedSchema = z.object({
  reason: z.string(),
  targetVersion: z.string(),
  fromVersion: z.string(),
  exitCode: z.number().int(),
});
const Heartbeat = z.object({ at: z.string() });

/** Parse one named SSE message into a typed event; null when the name or data is unknown. */
export function parseDaemonEvent(event: string, rawData: string): DaemonEvent | null {
  let data: unknown;
  try {
    data = JSON.parse(rawData);
  } catch {
    return null;
  }
  switch (event) {
    case "session.event": {
      const p = EventViewSchema.safeParse(data);
      return p.success ? { event, data: p.data } : null;
    }
    case "inbox.changed": {
      const p = InboxChanged.safeParse(data);
      return p.success ? { event, data: p.data } : null;
    }
    case "session.changed": {
      // One session's stream (and polling) sends the live view; the install-wide stream sends
      // what happened, `{ type, payload }`. Before, that frame failed the view's schema and
      // was dropped, so the shell never heard of a session in SSE mode.
      const p = SessionViewSchema.safeParse(data);
      if (p.success) return { event, data: p.data };
      const a = SessionActivitySchema.safeParse(data);
      return a.success ? { event: "session.activity", data: a.data } : null;
    }
    case "project.changed": {
      const p = ProjectChanged.safeParse(data);
      return p.success ? { event, data: p.data } : null;
    }
    case "conversation.changed": {
      const p = ConversationChanged.safeParse(data);
      return p.success ? { event, data: p.data } : null;
    }
    case "agent.changed": {
      const p = AgentChanged.safeParse(data);
      return p.success ? { event, data: p.data } : null;
    }
    case "extension.changed": {
      const p = ExtensionChangedSchema.safeParse(data);
      return p.success ? { event, data: p.data } : null;
    }
    case "restart.requested": {
      const p = RestartRequestedSchema.safeParse(data);
      return p.success ? { event, data: p.data } : null;
    }
    case "desktop.indicator": {
      const p = DesktopIndicatorEventData.safeParse(data);
      return p.success ? { event, data: p.data } : null;
    }
    case "speak.started": {
      const p = SpeakStartedSchema.safeParse(data);
      return p.success ? { event, data: p.data } : null;
    }
    case "heartbeat": {
      const p = Heartbeat.safeParse(data);
      return p.success ? { event, data: p.data } : null;
    }
    case "run.changed": {
      const p = z.array(RunningViewSchema).safeParse(data);
      return p.success ? { event, data: p.data } : null;
    }
    default:
      return null;
  }
}

export const DAEMON_EVENT_NAMES = [
  "session.event",
  "inbox.changed",
  "session.changed",
  "project.changed",
  "conversation.changed",
  "agent.changed",
  "extension.changed",
  "restart.requested",
  "desktop.indicator",
  "speak.started",
  "heartbeat",
  "run.changed",
] as const;

/** The subset of the EventSource interface the helpers use; injectable for tests. */
export interface EventSourceLike {
  readonly readyState: number;
  addEventListener(type: string, listener: (ev: MessageEvent) => void): void;
  close(): void;
  onerror: ((ev: Event) => void) | null;
  onopen: ((ev: Event) => void) | null;
}
export type EventSourceFactory = (url: string) => EventSourceLike;

export interface StreamHandlers {
  onEvent: (event: DaemonEvent) => void;
  onMode?: (mode: StreamMode) => void;
  /** Called with a short reason on every fallback or reconnect, for the status line. */
  onNotice?: (notice: string) => void;
  /**
   * The daemon did not answer a poll, or refused it (a 401 after a restart with a new token):
   * the shell shows "not connected" (U-071). Polling goes on, and `onUp` follows the next
   * answer.
   */
  onDown?: (error: unknown) => void;
  /** The daemon answered again: a poll went through, or the live stream (re)opened (U-071). */
  onUp?: () => void;
}

export interface StreamOptions {
  /** Polling cadence in the fallback; 5 s by default. */
  pollIntervalMs?: number;
  /** After this long in polling mode, try SSE again; 30 s by default. */
  retrySseMs?: number;
  /** EventSource constructor; `undefined` forces polling (jsdom has none). */
  eventSource?: EventSourceFactory | undefined;
  /** Timer functions, injectable for tests. */
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export interface StreamSubscription {
  close(): void;
  readonly mode: StreamMode;
}

const CLOSED = 2;

function defaultEventSourceFactory(): EventSourceFactory | undefined {
  if (typeof EventSource === "undefined") return undefined;
  return (url) => new EventSource(url);
}

interface Poller {
  tick(): Promise<void>;
  /**
   * w8j-carried-rest (W8i-rv8-connectedpill): one cheap read that says whether the daemon still
   * answers, asked as soon as the live stream drops. A browser's EventSource keeps reconnecting
   * by itself (each drop leaves it CONNECTING), so without it the shell said "connected" until
   * three drops in a row while the service was gone.
   */
  probe?(): Promise<unknown>;
}

/** Shared machinery: SSE first, polling fallback, periodic retry of SSE. */
function runStream(
  sseUrl: string,
  poller: Poller,
  handlers: StreamHandlers,
  options: StreamOptions,
): StreamSubscription {
  const pollIntervalMs = options.pollIntervalMs ?? 5000;
  const retrySseMs = options.retrySseMs ?? 30_000;
  const setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer =
    options.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  const factory =
    options.eventSource === undefined ? defaultEventSourceFactory() : options.eventSource;

  let mode: StreamMode = "connecting";
  let closed = false;
  let source: EventSourceLike | null = null;
  let pollHandle: unknown = null;
  let retryHandle: unknown = null;
  let sseFailures = 0;
  let probing = false;

  const setMode = (next: StreamMode) => {
    if (mode === next) return;
    mode = next;
    handlers.onMode?.(next);
  };

  const stopPolling = () => {
    if (pollHandle !== null) clearTimer(pollHandle);
    pollHandle = null;
    if (retryHandle !== null) clearTimer(retryHandle);
    retryHandle = null;
  };

  const startPolling = (reason: string) => {
    if (closed) return;
    if (source) {
      source.close();
      source = null;
    }
    setMode("polling");
    handlers.onNotice?.(reason);
    const loop = () => {
      if (closed || mode !== "polling") return;
      poller
        .tick()
        .then(
          () => {
            if (!closed) handlers.onUp?.();
          },
          (error: unknown) => {
            if (closed) return;
            handlers.onNotice?.("The last check did not answer; the page tries again.");
            handlers.onDown?.(error);
          },
        )
        .finally(() => {
          if (!closed && mode === "polling") pollHandle = setTimer(loop, pollIntervalMs);
        });
    };
    loop();
    if (factory) {
      retryHandle = setTimer(() => {
        if (closed) return;
        stopPolling();
        startSse();
      }, retrySseMs);
    }
  };

  const startSse = () => {
    if (closed) return;
    if (!factory) {
      startPolling("Live updates do not work here; the page checks every 5 s instead.");
      return;
    }
    setMode("connecting");
    let es: EventSourceLike;
    try {
      es = factory(sseUrl);
    } catch {
      startPolling("Live updates did not connect; the page checks every 5 s instead.");
      return;
    }
    source = es;
    es.onopen = () => {
      sseFailures = 0;
      setMode("sse");
      handlers.onUp?.();
    };
    for (const name of DAEMON_EVENT_NAMES) {
      es.addEventListener(name, (ev) => {
        if (closed) return;
        const parsed = parseDaemonEvent(name, String(ev.data));
        if (parsed) handlers.onEvent(parsed);
      });
    }
    es.onerror = () => {
      if (closed || source !== es) return;
      sseFailures += 1;
      if (es.readyState === CLOSED || sseFailures >= 3) {
        startPolling(
          "Live updates stopped; the page checks every 5 s and connects again by itself.",
        );
        return;
      }
      setMode("connecting");
      handlers.onNotice?.("Live updates are connecting again.");
      // W8i-rv8-connectedpill: ask the daemon now. No answer is "not connected" at once, and the
      // page polls (every 5 s) until it answers again; an answer leaves the browser to reconnect.
      if (!poller.probe || probing) return;
      probing = true;
      poller
        .probe()
        .then(
          () => undefined,
          (error: unknown) => {
            if (closed || source !== es) return;
            handlers.onDown?.(error);
            startPolling(
              "Live updates stopped; the page checks every 5 s and connects again by itself.",
            );
          },
        )
        .finally(() => {
          probing = false;
        });
    };
  };

  startSse();

  return {
    get mode() {
      return mode;
    },
    close() {
      if (closed) return;
      closed = true;
      stopPolling();
      if (source) source.close();
      source = null;
      setMode("closed");
    },
  };
}

/**
 * The indicator frame a status read stands for: what a shell that missed the frames (polling,
 * a reconnect) would have been told last. `on` carries the names the banner shows.
 */
export function indicatorFromStatus(control: {
  active: boolean;
  app: string | null;
  sessionId: string | null;
  agentId: string | null;
  since: string | null;
}): DesktopIndicatorEventData {
  if (!control.active) return { on: false };
  return {
    on: true,
    ...(control.app ? { app: control.app } : {}),
    ...(control.sessionId ? { sessionId: control.sessionId } : {}),
    ...(control.agentId ? { agentId: control.agentId } : {}),
    ...(control.since ? { at: control.since } : {}),
  };
}

/**
 * The install-wide stream. In polling mode it reads `/inbox` for the blocking count,
 * `/sessions?status=running` for session changes and `/desktop/status` for the desktop
 * control indicator (a daemon without the desktop routes leaves the indicator as it is).
 * `speechPlayer` declares this window a speech player (`?speech=play`, ADR 0063): the daemon
 * then counts it as someone who hears voice alerts and `summary.speak`, so pass it only where
 * the window plays the frames.
 */
export function subscribeDaemonEvents(
  client: DaemonClient,
  humanId: string,
  handlers: StreamHandlers,
  options: StreamOptions & { speechPlayer?: boolean } = {},
): StreamSubscription {
  // w8g-own-devices (W8f-left-17): what the last tick read of the person's name and zone and the
  // agents' names; a change (saved in another window) is passed on as agent.changed, the frame
  // on which a window reads /me and /agents again. Before, polling had no such frame, and a
  // name or zone saved elsewhere showed here only after a reload.
  let identitySeen: string | null = null;
  const poller: Poller = {
    async tick() {
      try {
        const [me, agents] = await Promise.all([client.me(), client.agents()]);
        const seen = JSON.stringify([
          me.name,
          me.timezone,
          agents.map((a) => [a.id, a.name]).sort(),
        ]);
        if (identitySeen !== null && seen !== identitySeen) {
          const principal = agents.find((a) => a.kind === "principal") ?? agents[0];
          handlers.onEvent({
            event: "agent.changed",
            data: { id: principal?.id ?? me.id, name: principal?.name ?? me.name },
          });
        }
        identitySeen = seen;
      } catch {
        // a transient failure: the next tick reads again
      }
      const inbox = await client.inbox(humanId);
      handlers.onEvent({
        event: "inbox.changed",
        data: {
          blockingCount: inbox.blockingCount,
          ...(inbox.needsYouCount !== undefined ? { needsYouCount: inbox.needsYouCount } : {}),
          openCards: inbox.requests
            .filter((r) => r.status === "open")
            .map((r) => r.id)
            .sort()
            .join(","),
        },
      });
      const running = await client.sessions({ status: "running" });
      for (const s of running) handlers.onEvent({ event: "session.changed", data: s });
      handlers.onEvent({ event: "sessions.running", data: running });
      // d1109-run-visible: the run indicator follows polling too (an older daemon has no route).
      try {
        handlers.onEvent({ event: "run.changed", data: await client.running() });
      } catch {
        // no /running on this daemon, or a transient failure: the next tick reads again
      }
      try {
        const desktop = await client.desktopStatus();
        handlers.onEvent({
          event: "desktop.indicator",
          data: indicatorFromStatus(desktop.desktopControl),
        });
      } catch {
        // no desktop routes on this daemon, or a transient failure: the next tick reads again
      }
      handlers.onEvent({ event: "heartbeat", data: { at: new Date().toISOString() } });
    },
    probe: () => client.health(),
  };
  const query = options.speechPlayer ? { speech: "play" } : undefined;
  return runStream(client.url(routePath("events"), query, true), poller, handlers, options);
}

/**
 * One session's live log. In polling mode it reads the JSON route with `afterSeq` so no
 * event is delivered twice, and re-reads the session header for status and spend.
 */
export function subscribeSessionEvents(
  client: DaemonClient,
  sessionId: string,
  handlers: StreamHandlers,
  options: StreamOptions & { afterSeq?: number } = {},
): StreamSubscription {
  let lastSeq = options.afterSeq ?? 0;
  const wrapped: StreamHandlers = {
    ...handlers,
    onEvent: (event) => {
      if (event.event === "session.event" && event.data.seq > lastSeq) lastSeq = event.data.seq;
      handlers.onEvent(event);
    },
  };
  const poller: Poller = {
    async tick() {
      const events = await client.sessionEvents(sessionId, lastSeq);
      for (const ev of events) {
        if (ev.seq <= lastSeq) continue;
        wrapped.onEvent({ event: "session.event", data: ev });
      }
      const session = await client.session(sessionId);
      wrapped.onEvent({ event: "session.changed", data: session });
    },
  };
  const url = client.url(routePath("sessionEvents", { id: sessionId }), undefined, true);
  return runStream(url, poller, wrapped, options);
}

/** One SSE frame. */
export interface SseFrame {
  event: string;
  data: string;
  id?: string;
}

/**
 * Incremental parser for `text/event-stream` bodies read through fetch (used by the chat
 * stream, which is a POST and cannot use EventSource). Feed chunks; collect frames.
 */
export class SseParser {
  private buffer = "";
  private event = "message";
  private data: string[] = [];
  private id: string | undefined;

  feed(chunk: string): SseFrame[] {
    this.buffer += chunk.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    const frames: SseFrame[] = [];
    let idx = this.buffer.indexOf("\n");
    while (idx >= 0) {
      const line = this.buffer.slice(0, idx);
      this.buffer = this.buffer.slice(idx + 1);
      const frame = this.line(line);
      if (frame) frames.push(frame);
      idx = this.buffer.indexOf("\n");
    }
    return frames;
  }

  /** Flush a trailing frame without a final blank line. */
  end(): SseFrame[] {
    const frames = this.feed("\n");
    if (this.buffer.length > 0) {
      const frame = this.line(this.buffer);
      this.buffer = "";
      if (frame) frames.push(frame);
    }
    const last = this.dispatch();
    if (last) frames.push(last);
    return frames;
  }

  private line(line: string): SseFrame | null {
    if (line.length === 0) return this.dispatch();
    if (line.startsWith(":")) return null;
    const colon = line.indexOf(":");
    const field = colon < 0 ? line : line.slice(0, colon);
    let value = colon < 0 ? "" : line.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "event") this.event = value;
    else if (field === "data") this.data.push(value);
    else if (field === "id") this.id = value;
    return null;
  }

  private dispatch(): SseFrame | null {
    if (this.data.length === 0) {
      this.event = "message";
      return null;
    }
    const frame: SseFrame = { event: this.event, data: this.data.join("\n") };
    if (this.id !== undefined) frame.id = this.id;
    this.event = "message";
    this.data = [];
    this.id = undefined;
    return frame;
  }
}

/** Read a streamed Response body as SSE frames. */
export async function* readSseStream(res: Response): AsyncGenerator<SseFrame> {
  const body = res.body;
  if (!body) {
    const parser = new SseParser();
    for (const frame of parser.end()) yield frame;
    return;
  }
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const parser = new SseParser();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      for (const frame of parser.feed(decoder.decode(value, { stream: true }))) yield frame;
    }
    for (const frame of parser.end()) yield frame;
  } finally {
    reader.releaseLock();
  }
}
