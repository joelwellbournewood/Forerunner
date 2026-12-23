import type { AgentView, HealthView, HumanView, ProjectCard, RunningView } from "../api/client.ts";
import type { DaemonConfig } from "../api/config.ts";
import type {
  Arrived,
  DesktopIndicatorEventData,
  RestartRequested,
  StreamMode,
} from "../api/sse.ts";
import { type KeyValueStore, storageKey } from "../lib/storage.ts";
import { setPersonZone } from "../lib/time.ts";
import { type ConversationState, EMPTY_CONVERSATION, type UnsentLine } from "./conversation.ts";

/**
 * The one piece of app-wide state: projects, the active project, inbox count, daemon health,
 * theme. A plain reducer behind `subscribe`/`getSnapshot` so React reads it through
 * `useSyncExternalStore`; no external state library. Page-local data (a task list, a session
 * log) stays in the page.
 */

export type ConnectionStatus = "connecting" | "connected" | "disconnected";
export type ThemePreference = "system" | "light" | "dark";
/** An answer the person has not seen: which conversation it is in (`key`), and what it says. */
export interface ArrivedNotice extends Arrived {
  key: string;
  projectId: string | null;
}

/** How the agent replies in the conversation panel's voice turns: spoken, or as text only. */
export type VoiceReplyMode = "voice" | "text";

export interface ConnectionState {
  status: ConnectionStatus;
  health: HealthView | null;
  /** Short text for the status line; null when fine. */
  error: string | null;
  streamMode: StreamMode;
  lastHeartbeatAt: string | null;
  /**
   * Bumped by "Retry" in the header (U-071): the provider reads the install-wide state again
   * and reopens the `/events` stream.
   */
  attempt: number;
}

export interface UiState {
  config: DaemonConfig;
  connection: ConnectionState;
  me: HumanView | null;
  agents: AgentView[];
  projects: ProjectCard[];
  projectsLoaded: boolean;
  activeProjectId: string | null;
  blockingCount: number;
  killActive: boolean;
  theme: ThemePreference;
  /** The conversation panel's "Reply: voice / text", remembered per install; default voice. */
  voiceReply: VoiceReplyMode;
  /** Set when the daemon announced a restart ("Update and restart"); cleared on reconnect. */
  restart: RestartRequested | null;
  /** Bumped on every `extension.changed` frame so the Extensions panel reloads. */
  extensionsVersion: number;
  /**
   * Desktop control's on-screen indicator (spec S.32): the latest `desktop.indicator` frame,
   * or the status view re-read when the stream (re)opens. The shell's banner shows while
   * `active`; null until the daemon said anything.
   */
  desktopControl: DesktopControlState | null;
  /**
   * The order of what set `desktopControl` (ADR 0067): every frame or fresh answer and every
   * status read started takes the next number; a read lands only when nothing that came
   * after it started (a frame, or a later read) has been applied, so a status read that was
   * answered before a newer frame never overwrites it.
   */
  desktopOrder: { next: number; applied: number };
  /**
   * The conversations the daemon keeps (design §3.9, U-071), by project id ("" outside any
   * project): what the Chat tab and Talk show, with the line being sent and its streamed reply.
   * Nothing is kept in the browser: a reload reads them again from the daemon.
   */
  conversations: Record<string, ConversationState>;
  /** How many places of this window show each conversation now (the Chat tab, Talk). */
  conversationsOnScreen: Record<string, number>;
  /**
   * ADR 0129: answers that came into a conversation this window does not show, the newest of each,
   * until the person opens it or puts the notice away.
   */
  arrived: ArrivedNotice[];
  /**
   * d1109-run-visible (V-2): what runs now, the run indicator's list in the daemon's words
   * (`GET /running` at bootstrap and on reconnect, then every `run.changed` frame, polling too).
   * The header's bar, Home, the Overview and Talk read it; empty when nothing runs or waits.
   */
  running: RunningView[];
}

/** What the desktop-control banner shows. */
export interface DesktopControlState {
  active: boolean;
  app: string | null;
  sessionId: string | null;
  agentId: string | null;
  since: string | null;
  /**
   * Desktop control was stopped (the banner, the tray or the revoke route) and refuses until
   * resumed: the banner offers "Resume". A revoke by the Extensions panel (the capability
   * disabled or removed) is not counted: the panel is where that is undone.
   */
  revoked: boolean;
}

/**
 * The controller's reason when the Extensions panel revoked it
 * (`DesktopController.attachExtensionRegistry`: "<name> disabled in the Extensions panel",
 * "<name> removed in the Extensions panel").
 */
const PANEL_REVOKE = /(disabled|removed) in the Extensions panel$/;

/** The store's state for a `GET /desktop/status` answer (bootstrap, a re-read, a stop). */
export function desktopControlFromStatus(status: {
  revoked: boolean;
  revokedReason: string | null;
  desktopControl: {
    active: boolean;
    app: string | null;
    sessionId: string | null;
    agentId: string | null;
    since: string | null;
  };
}): DesktopControlState {
  const c = status.desktopControl;
  return {
    active: c.active,
    app: c.active ? c.app : null,
    sessionId: c.active ? c.sessionId : null,
    agentId: c.active ? c.agentId : null,
    since: c.active ? c.since : null,
    revoked: status.revoked && !PANEL_REVOKE.test(status.revokedReason ?? ""),
  };
}

/** The store's state for one `desktop.indicator` frame; `revoked` is kept from before. */
export function desktopControlFromIndicator(
  data: DesktopIndicatorEventData,
  previous: DesktopControlState | null,
): DesktopControlState {
  return {
    active: data.on,
    app: data.on ? (data.app ?? null) : null,
    sessionId: data.on ? (data.sessionId ?? null) : null,
    agentId: data.on ? (data.agentId ?? null) : null,
    since: data.on ? (data.at ?? null) : null,
    revoked: data.on ? false : (previous?.revoked ?? false),
  };
}

export type UiAction =
  | { type: "connection"; patch: Partial<ConnectionState> }
  /** "Retry" in the header: connect again now (U-071). */
  | { type: "reconnect" }
  | { type: "me"; me: HumanView | null }
  | { type: "agents"; agents: AgentView[] }
  | { type: "projects"; projects: ProjectCard[] }
  | { type: "project.upsert"; project: ProjectCard }
  | { type: "activeProject"; id: string | null }
  | { type: "blockingCount"; count: number }
  | { type: "killActive"; active: boolean }
  | { type: "theme"; theme: ThemePreference }
  | { type: "voiceReply"; mode: VoiceReplyMode }
  | { type: "restart"; restart: RestartRequested | null }
  | { type: "extension.changed" }
  /**
   * A frame or a fresh answer (no `readToken`: always applied), or the answer of a status
   * read started with `desktopRead` (`readToken`: applied only if nothing newer landed).
   */
  | { type: "desktopControl"; desktopControl: DesktopControlState | null; readToken?: number }
  /** A status read starts: its token is `desktopOrder.next` after this action. */
  | { type: "desktopRead" }
  /**
   * A conversation as the daemon keeps it (design §3.9): the Chat tab and Talk read it from
   * `GET /projects/:id/conversation` (key: the project id; "" outside any project) and show it
   * from here, so both always show the same lines.
   */
  | { type: "conversation"; key: string; update: (c: ConversationState) => ConversationState }
  /** A place that shows a conversation opened or closed: opening it reads what arrived. */
  | { type: "conversation.screen"; key: string; open: boolean }
  /** An answer came into a conversation; kept only while no place shows it. */
  | { type: "arrived"; notice: ArrivedNotice }
  | { type: "arrived.dismiss"; key: string }
  /** d1109-run-visible: the run indicator's list from the daemon (a frame or a read). */
  | { type: "running"; running: RunningView[] };

export const STORAGE_NAMES = {
  activeProject: "activeProject",
  theme: "theme",
  voiceReply: "voiceReply",
  waiting: "chat-waiting",
} as const;

function isTheme(value: string | null): value is ThemePreference {
  return value === "system" || value === "light" || value === "dark";
}

/**
 * What the person typed and the daemon does not have yet, by conversation: the line that waits
 * for an answer to end, the one in the field and those that could not be sent. Kept in the
 * browser, so closing the window loses none of it.
 */
interface TypedLines {
  queued?: string | null;
  shown?: string | null;
  draft?: string | null;
  unsent?: readonly UnsentLine[];
}

const typedLines = (c: ConversationState): TypedLines | null =>
  c.queued || c.draft || c.unsent?.length
    ? {
        ...(c.queued ? { queued: c.queued, shown: c.queuedShown ?? null } : {}),
        ...(c.draft ? { draft: c.draft } : {}),
        ...(c.unsent?.length ? { unsent: c.unsent } : {}),
      }
    : null;

function keptLines(stored: string | null): Record<string, ConversationState> {
  const out: Record<string, ConversationState> = {};
  const text = (v: unknown) => (typeof v === "string" && v ? v : null);
  try {
    for (const [key, line] of Object.entries(JSON.parse(stored ?? "{}") as object)) {
      const { queued, shown, draft, unsent } = (line ?? {}) as Record<keyof TypedLines, unknown>;
      out[key] = {
        ...EMPTY_CONVERSATION,
        queued: text(queued),
        queuedShown: text(shown),
        draft: text(draft),
        unsent: (Array.isArray(unsent) ? unsent : []).filter(
          (u): u is UnsentLine => !!text(u?.said) && !!text(u?.at) && !!text(u?.error),
        ),
      };
    }
  } catch {
    // Nothing that can be read was kept.
  }
  return out;
}

export function initialState(config: DaemonConfig, storage: KeyValueStore): UiState {
  const storedTheme = storage.get(storageKey(config.installId, STORAGE_NAMES.theme));
  const storedReply = storage.get(storageKey(config.installId, STORAGE_NAMES.voiceReply));
  return {
    config,
    connection: {
      status: "connecting",
      health: null,
      error: null,
      streamMode: "closed",
      lastHeartbeatAt: null,
      attempt: 0,
    },
    me: null,
    agents: [],
    projects: [],
    projectsLoaded: false,
    activeProjectId: storage.get(storageKey(config.installId, STORAGE_NAMES.activeProject)),
    blockingCount: 0,
    killActive: false,
    theme: isTheme(storedTheme) ? storedTheme : "system",
    voiceReply: storedReply === "text" ? "text" : "voice",
    restart: null,
    extensionsVersion: 0,
    desktopControl: null,
    desktopOrder: { next: 0, applied: 0 },
    conversations: keptLines(storage.get(storageKey(config.installId, STORAGE_NAMES.waiting))),
    conversationsOnScreen: {},
    arrived: [],
    running: [],
  };
}

export function reduce(state: UiState, action: UiAction): UiState {
  switch (action.type) {
    case "connection":
      return { ...state, connection: { ...state.connection, ...action.patch } };
    case "reconnect":
      return {
        ...state,
        connection: { ...state.connection, attempt: state.connection.attempt + 1 },
      };
    case "me":
      // l4-cred-screens (L4-creds-20): every time on the screen is written in the person's zone;
      // the store's dispatch sets it from `me.timezone` before any screen reads the new state
      // (w8-two-homes, L4i-left-62: never from inside this reducer).
      return { ...state, me: action.me };
    case "agents":
      return { ...state, agents: action.agents };
    case "projects": {
      // The list is read again for any project's change (a card in the Inbox, a session): a card
      // that says the same keeps its object, so a screen that follows its own project's card
      // reads again only when that project changed (R-overviewcalls, leftovers7-merge: the
      // Overview read its pull requests from GitHub for every other project's change while a row
      // waited for its checks). `project.upsert` (the project's own change event) always
      // replaces it.
      const before = new Map(state.projects.map((p) => [p.id, p]));
      const projects = action.projects.map((p) => {
        const old = before.get(p.id);
        return old && JSON.stringify(old) === JSON.stringify(p) ? old : p;
      });
      let activeProjectId = state.activeProjectId;
      const stillThere = activeProjectId && projects.some((p) => p.id === activeProjectId);
      if (!stillThere) {
        activeProjectId = projects.find((p) => p.active)?.id ?? projects[0]?.id ?? null;
      }
      return { ...state, projects, projectsLoaded: true, activeProjectId };
    }
    case "project.upsert": {
      const exists = state.projects.some((p) => p.id === action.project.id);
      const projects = exists
        ? state.projects.map((p) => (p.id === action.project.id ? action.project : p))
        : [...state.projects, action.project];
      return { ...state, projects };
    }
    case "activeProject":
      return state.activeProjectId === action.id ? state : { ...state, activeProjectId: action.id };
    case "blockingCount":
      return state.blockingCount === action.count
        ? state
        : { ...state, blockingCount: action.count };
    case "killActive":
      return state.killActive === action.active ? state : { ...state, killActive: action.active };
    case "theme":
      return state.theme === action.theme ? state : { ...state, theme: action.theme };
    case "voiceReply":
      return state.voiceReply === action.mode ? state : { ...state, voiceReply: action.mode };
    case "restart":
      return { ...state, restart: action.restart };
    case "extension.changed":
      return { ...state, extensionsVersion: state.extensionsVersion + 1 };
    case "desktopControl": {
      const { next, applied } = state.desktopOrder;
      if (action.readToken !== undefined) {
        if (action.readToken <= applied) return state;
        return {
          ...state,
          desktopControl: action.desktopControl,
          desktopOrder: { next, applied: action.readToken },
        };
      }
      return {
        ...state,
        desktopControl: action.desktopControl,
        desktopOrder: { next: next + 1, applied: next + 1 },
      };
    }
    case "desktopRead":
      return {
        ...state,
        desktopOrder: { ...state.desktopOrder, next: state.desktopOrder.next + 1 },
      };
    case "conversation": {
      const prev = state.conversations[action.key] ?? EMPTY_CONVERSATION;
      return {
        ...state,
        conversations: { ...state.conversations, [action.key]: action.update(prev) },
      };
    }
    case "conversation.screen": {
      const shown = (state.conversationsOnScreen[action.key] ?? 0) + (action.open ? 1 : -1);
      return {
        ...state,
        conversationsOnScreen: { ...state.conversationsOnScreen, [action.key]: Math.max(0, shown) },
        arrived: action.open ? state.arrived.filter((a) => a.key !== action.key) : state.arrived,
      };
    }
    case "arrived":
      return state.conversationsOnScreen[action.notice.key]
        ? state
        : {
            ...state,
            arrived: [...state.arrived.filter((a) => a.key !== action.notice.key), action.notice],
          };
    case "arrived.dismiss":
      return { ...state, arrived: state.arrived.filter((a) => a.key !== action.key) };
    case "running":
      // A frame that says the same keeps the list's object (the bar does not re-render).
      return JSON.stringify(state.running) === JSON.stringify(action.running)
        ? state
        : { ...state, running: action.running };
    default:
      return state;
  }
}

export interface UiStore {
  getState(): UiState;
  subscribe(listener: () => void): () => void;
  dispatch(action: UiAction): void;
}

export function createStore(config: DaemonConfig, storage: KeyValueStore): UiStore {
  let state = initialState(config, storage);
  const listeners = new Set<() => void>();
  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispatch(action) {
      const next = reduce(state, action);
      if (next === state) return;
      // Persist the per-install conveniences; everything else lives in the daemon.
      if (next.activeProjectId !== state.activeProjectId) {
        const key = storageKey(config.installId, STORAGE_NAMES.activeProject);
        if (next.activeProjectId) storage.set(key, next.activeProjectId);
        else storage.remove(key);
      }
      if (next.theme !== state.theme) {
        storage.set(storageKey(config.installId, STORAGE_NAMES.theme), next.theme);
      }
      if (next.voiceReply !== state.voiceReply) {
        storage.set(storageKey(config.installId, STORAGE_NAMES.voiceReply), next.voiceReply);
      }
      if (next.conversations !== state.conversations) {
        const lines = Object.entries(next.conversations).flatMap(([key, c]) => {
          const typed = typedLines(c);
          return typed ? [[key, typed] as const] : [];
        });
        const kept = JSON.stringify(Object.fromEntries(lines));
        const key = storageKey(config.installId, STORAGE_NAMES.waiting);
        if ((storage.get(key) ?? "{}") !== kept) {
          if (lines.length) storage.set(key, kept);
          else storage.remove(key);
        }
      }
      // w8-two-homes (L4i-left-62): the person's zone, for every time on the screen, is set here
      // and not in the reducer, before the listeners run: `AppRoutes` reads `personZoneOf` and
      // draws every route again when it changes, so a screen already on show follows it.
      if (personZoneOf(next) !== personZoneOf(state)) setPersonZone(personZoneOf(next));
      state = next;
      for (const l of listeners) l();
    },
  };
}

/** The person's time zone from `GET /me` (null until it answers, or when it names none). */
export function personZoneOf(state: UiState): string | null {
  return state.me?.timezone ?? null;
}

/** The project shown in the header, or null. */
export function activeProject(state: UiState): ProjectCard | null {
  return state.projects.find((p) => p.id === state.activeProjectId) ?? null;
}

/**
 * The signed-in human's own principal agent (the one Settings -> Your agent renames, U-025);
 * null until `/me` and `/agents` answered, or when the human has none listed.
 */
export function ownPrincipal(state: UiState): AgentView | null {
  const humanId = state.me?.id;
  if (!humanId) return null;
  return state.agents.find((a) => a.ownerHumanId === humanId && a.kind === "principal") ?? null;
}

/** The agent chat and sessions use: the human's principal, else the first listed. */
export function defaultAgent(state: UiState): AgentView | null {
  const mine = state.me
    ? state.agents.find((a) => a.ownerHumanId === state.me?.id && a.kind === "principal")
    : undefined;
  return (
    mine ?? state.agents.find((a) => a.ownerHumanId === state.me?.id) ?? state.agents[0] ?? null
  );
}
