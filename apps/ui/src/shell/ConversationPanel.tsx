import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import {
  ApiError,
  describeError,
  type VoiceSessionView,
  type VoiceTurnView,
} from "../api/client.ts";
import { Conversation } from "../components/Conversation.tsx";
import { Dialog } from "../components/Dialog.tsx";
import { Badge, Button, buttonClassName, Loading, SegmentedControl } from "../components/ui.tsx";
import { closedChatOf } from "../lib/closed-chat.ts";
import type { AudioOutput } from "../lib/speech.ts";
import { useAsync } from "../lib/use-async.ts";
import { useClient, useRealtime, useUiState, useUiStore } from "../store/context.tsx";
import type { VoiceReplyMode } from "../store/store.ts";
import { RunIndicator } from "./RunIndicator.tsx";
import type { MicCapture } from "./voice-capture.ts";
import { useCaptureFactory } from "./voice-capture.ts";
import {
  createVoiceOutput,
  followVoiceReply,
  type VoiceReplyPlayer,
  type VoiceStreamFrame,
} from "./voice-playback.ts";

/**
 * The conversation panel (spec O.1, ADR 0064): the global hotkey, the header's Talk button and
 * the palette open it. Each `voiceRequest` (a new number per hotkey press) toggles a
 * push-to-talk turn through the daemon's /voice routes: the first press opens a session in
 * push_to_talk mode, presses, and streams the microphone; the next press (or "Send") releases
 * and the turn's transcript and reply appear, the reply spoken as the daemon streams its audio
 * frames (`voice-playback.ts`, followed from the session's start until the panel closes). The
 * audio output is created and resumed synchronously when a turn starts (the Talk click, or the
 * hotkey press's render), before any await, and handed to the player; the release (Send or
 * the next press) tells the player to measure what the human hears of the reply. When voice is
 * unavailable (no provider, no model credential, no microphone) the panel says so in plain
 * words (U-075: never the provider's module or secret names) and focuses the text input.
 *
 * Typing is the shared `Conversation` (design §3.9): the conversation of the project on screen
 * (a project page's), or the one outside any project elsewhere, the same lines and Yes/No card
 * the project's Chat tab shows. Before, Talk kept its own lines, lost them on a reload, showed
 * read-backs as plain text and acted on the header's "active" project, not the one on screen.
 *
 * The text of a voice turn shows as it comes, from the frames of the same stream the player
 * follows (`onFrame`, each frame once whatever the reconnects): the human's words as the STT
 * recognises them (`transcript_partial`, then `transcript_final`), the reply as the model
 * generates it (`model_delta`; each finished `sentence` becomes its own span, the part of the
 * next one generated so far follows it), the sentence being heard marked (the player's
 * `onSpeaking`, when its first chunk starts at the speaker). When the reply is cut short
 * (a barge-in, a stop) its `turn_end` says what was heard and what was not: the unspoken part
 * follows a small muted "not spoken" pill and keeps its normal colour with a dotted underline,
 * so where speech stopped is visible and the words stay readable; a text reply that was
 * stopped says so. The turn's record
 * (`voice.turn`, or the polled session after the release) completes the lines and never adds
 * them twice (the lines of a voice turn are keyed by session and turn).
 *
 * For a screen reader the visible lines are not a live region (they change with every delta);
 * a visually hidden `role="log"` announces the human's final words, each finished sentence and
 * the end of each reply (cut short or not), once each.
 *
 * Without the event stream (no EventSource) the lines come from the polled session only: every
 * ended turn in its `recentTurns` is applied, so a turn cut short by a barge-in while the panel
 * waited for it still shows.
 *
 * The reply mode ("Reply: [Voice | Text]", a `radiogroup` of two radios with the chosen side a
 * raised pill; remembered per install, default Voice) is sent
 * with the session start and every press: in text the daemon calls no TTS and plays nothing, the reply streams as text
 * and the turn ends when it is complete. While a reply is generated or spoken Talk stays
 * available: the press is the barge-in (in text it stops the generation, as a typed stop does).
 */

/** Why voice is not there, in plain words (U-075: never module or secret names). */
export const VOICE_NOT_INSTALLED =
  "Voice is not installed. Install it in Settings → Voice, or type below.";
export const VOICE_NO_MIC_WINDOW = "This window cannot use the microphone. Type below.";
export const VOICE_MIC_FAILED = "The microphone did not start. Type below.";
export const VOICE_DID_NOT_START = "Voice did not start. Type below.";

const REPLY_OPTIONS = [
  { value: "voice", label: "Voice" },
  { value: "text", label: "Text" },
] as const satisfies readonly { value: VoiceReplyMode; label: string }[];

export type VoicePhase = "idle" | "starting" | "listening" | "waiting" | "unavailable";

interface Line {
  id: string;
  role: "human" | "agent";
  text: string;
  via: "voice" | "text";
  error?: string;
  /** A voice turn's line: `<session>:<turn>:<role>`, so frames and the record update it. */
  key?: string;
  /** Human: the STT's partial transcript, not final yet. */
  partial?: boolean;
  /** Human: these words go on from the turn before (a press came while it transcribed). */
  continued?: boolean;
  /** Agent: the reply's finished sentences, by index (each its own span). */
  sentences?: string[];
  /** Agent: what the model generated after the last finished sentence. */
  tail?: string;
  /** Agent: the sentence being heard now. */
  speaking?: number | null;
  /** Agent: generated but never spoken (the reply was cut short); `text` is what was heard. */
  unspoken?: string;
  /** Agent: cut short with nothing left unspoken (a text reply stopped by a press). */
  stopped?: boolean;
  /** Agent: how the reply went out. */
  reply?: VoiceReplyMode;
  /** The turn's record has been applied. */
  done?: boolean;
}

/** The tail after a finished sentence: what follows it in the generated text. */
function consume(tail: string, sentence: string): string {
  const t = tail.replace(/\r\n?/g, "\n");
  const at = t.indexOf(sentence);
  return at < 0 ? "" : t.slice(at + sentence.length).trimStart();
}

const str = (v: unknown): string => (typeof v === "string" ? v : "");

let counter = 0;
const nextId = () => `c${++counter}`;

/** How long to wait for a released turn to finish: 120 polls of 500 ms. */
const TURN_POLLS = 120;
const TURN_POLL_MS = 500;
/** Announcements kept in the hidden log (older ones have been read already). */
const ANNOUNCE_KEEP = 20;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function ConversationPanel({
  open,
  onClose,
  voiceRequest,
  chordLabel,
}: {
  open: boolean;
  onClose: () => void;
  /** Increments on every hotkey press (or Talk click); 0 opens without voice. */
  voiceRequest: number;
  /** The hotkey as it reads on this platform, null when there is none. */
  chordLabel: string | null;
}) {
  const client = useClient();
  // The project on screen (design §3.1, §3.9): Talk is about it, never a hidden active project.
  const location = useLocation();
  const onScreen = /^\/projects\/([^/]+)/.exec(location.pathname)?.[1];
  const projectOnScreen = onScreen ? decodeURIComponent(onScreen) : null;
  const projectName = useUiState((s) =>
    projectOnScreen ? (s.projects.find((p) => p.id === projectOnScreen)?.name ?? null) : null,
  );
  // l4-chat-carried (C4-left-9): a project closed into another (or removed) takes no new work, so
  // its conversation is kept to read here too, with the line its Chat tab shows (`closedChatOf`):
  // no message box, no voice turn. Before, Talk kept both and a change asked there was refused.
  const onScreenCard = useUiState((s) =>
    projectOnScreen ? (s.projects.find((p) => p.id === projectOnScreen) ?? null) : null,
  );
  // A closed project is not in the projects list (an archived one is left out): its card is read.
  const offList = useAsync(
    (signal) =>
      open && projectOnScreen && !onScreenCard
        ? client.project(projectOnScreen, signal)
        : Promise.resolve(null),
    [client, open, projectOnScreen, !!onScreenCard],
  );
  // A card read for another project (the page changed while it loaded) says nothing of this one.
  const offCard = offList.data && offList.data.id === projectOnScreen ? offList.data : null;
  const closedChat = closedChatOf(onScreenCard ?? offCard);
  const isClosed = closedChat !== null;
  // Review of 2026-11-23 (C4-left-9): whether the panel knows yet if the project on screen takes
  // words. A project not in the list is read first, and a voice request (the hotkey, the
  // palette's Talk) waits for its card: a joined project's turn would record with no sign of it.
  const closedKnown =
    !projectOnScreen || !!onScreenCard || !!offCard || (!offList.loading && !!offList.error);
  // w8f-own-devices-tail (W8e-left-38, W8c-left-20): Talk takes words only about a project it
  // knows. Until the card of a project not in the list arrives there is no message box (before,
  // the box showed at once and a line could go to a project the panel had not read); a project
  // this computer does not have says so in the daemon's words (NO_SUCH_PROJECT), with no box.
  const projectKnown = !projectOnScreen || !!onScreenCard || !!offCard;
  const unknownProject =
    projectOnScreen && !projectKnown && !offList.loading && offList.error ? offList.error : null;
  // fixup-w8f-own-devices-tail (review of 2026-12-01): no voice either until the project is
  // known, as for a closed one: no Talk button, no Reply switch, no "type below" over a panel
  // with no box, and a voice request (the hotkey, the palette's Talk) starts no turn about it.
  const voiceOffered = projectKnown && !isClosed;
  // Spoken turns from this opening on are shown by the voice lines below, not twice.
  const [openedAt, setOpenedAt] = useState(() => new Date().toISOString());
  useEffect(() => {
    if (open) setOpenedAt(new Date().toISOString());
  }, [open]);
  const captureFactory = useCaptureFactory();
  const realtime = useRealtime();
  const [phase, setPhase] = useState<VoicePhase>("idle");
  const [reason, setReason] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  // What the screen reader announces (finished sentences, final words, turn ends), newest last.
  const [announced, setAnnounced] = useState<Array<{ id: string; text: string }>>([]);
  const announce = useCallback((text: string) => {
    if (!text) return;
    setAnnounced((prev) => [...prev, { id: nextId(), text }].slice(-ANNOUNCE_KEEP));
  }, []);
  // The voice turns whose record has been applied (`<session>:<turn>`).
  const appliedRef = useRef(new Set<string>());
  // The newest turn the daemon named (a press, a poll, a frame): a press is taken when the
  // daemon answers with a newer turn that listens.
  const lastTurnRef = useRef(0);
  // How each turn replies, from its `turn_start` (`<session>:<turn>`): a spoken reply's
  // sentences are heard, so only a text reply's are announced.
  const turnModesRef = useRef(new Map<string, VoiceReplyMode>());
  const uiStore = useUiStore();
  const replyMode = useUiState((s) => s.voiceReply);
  const replyRef = useRef<VoiceReplyMode>(replyMode);
  replyRef.current = replyMode;
  // Bumped by every turn start: a release still polling for its turn stops when a press
  // (a barge-in) started the next one.
  const waitRef = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const sessionRef = useRef<VoiceSessionView | null>(null);
  const captureRef = useRef<MicCapture | null>(null);
  // Plays the session's reply audio (the daemon streams it; nothing else in the app plays it).
  const playerRef = useRef<VoiceReplyPlayer | null>(null);
  // An output made in the click or key handler, waiting for the session's player to take it.
  const outputRef = useRef<AudioOutput | null>(null);
  const phaseRef = useRef<VoicePhase>("idle");
  const turnsRef = useRef(0);
  // Bumped when the panel closes or unmounts: a turn that is still starting (status, session,
  // press, the microphone prompt) sees it after every await and undoes what it began, so the
  // microphone never stays on behind a closed panel.
  const epochRef = useRef(0);
  // The turn's audio posts, one after the other: the daemon appends chunks in arrival order and
  // drops audio that arrives after the release, so the release waits for this chain.
  const audioRef = useRef<Promise<void>>(Promise.resolve());

  const setPhaseBoth = useCallback((p: VoicePhase) => {
    phaseRef.current = p;
    setPhase(p);
  }, []);

  const focusInput = useCallback(() => {
    // After the dialog rendered.
    setTimeout(() => inputRef.current?.focus(), 0);
  }, []);

  const unavailable = useCallback(
    (why: string) => {
      setReason(why);
      setPhaseBoth("unavailable");
      focusInput();
    },
    [focusInput, setPhaseBoth],
  );

  /** Update (or add at the end) the line of a voice turn's role. */
  const upsertTurnLine = useCallback(
    (sessionId: string, turn: number, role: Line["role"], patch: (l: Line | null) => Line | null) =>
      setLines((prev) => {
        const key = `${sessionId}:${turn}:${role}`;
        const at = prev.findIndex((l) => l.key === key);
        const next = patch(at < 0 ? null : (prev[at] as Line));
        if (!next) return prev;
        if (at < 0) return [...prev, { ...next, key }];
        const copy = [...prev];
        copy[at] = { ...next, key };
        return copy;
      }),
    [],
  );

  /** The turn's record (the `voice.turn` frame or the polled session): completes its lines. */
  const applyRecord = useCallback(
    (sessionId: string, turn: VoiceTurnView) => {
      appliedRef.current.add(`${sessionId}:${turn.turn}`);
      // A turn whose model call got the words of the turn before (a press while it
      // transcribed) shows as continued, from the record as from the stream.
      const continued = typeof turn.carriedFrom === "number" ? { continued: true } : {};
      upsertTurnLine(sessionId, turn.turn, "human", (l) =>
        l
          ? {
              ...l,
              text: turn.said || l.text || "(nothing heard)",
              partial: false,
              done: true,
              ...continued,
            }
          : {
              id: nextId(),
              role: "human",
              text: turn.said || "(nothing heard)",
              via: "voice",
              done: true,
              ...continued,
            },
      );
      upsertTurnLine(sessionId, turn.turn, "agent", (l) => {
        const error = turn.error ? { error: turn.error.message } : {};
        // The mark stays until the window has played the sentence (`onSpeakingEnd`), unless the
        // reply was cut short.
        const speaking = turn.interrupted ? { speaking: null } : {};
        if (l) return { ...l, ...error, ...speaking, reply: turn.replyMode, done: true };
        const text = turn.heard || turn.reply?.reply || "";
        const unspoken = turn.interrupted && turn.unspokenText ? turn.unspokenText : "";
        // Nothing heard, no reply, no error: no empty "Agent:" line.
        if (!text && !unspoken && !turn.error) return null;
        return {
          id: nextId(),
          role: "agent",
          text,
          via: "voice",
          reply: turn.replyMode,
          ...(unspoken ? { unspoken } : {}),
          ...error,
          done: true,
        };
      });
    },
    [upsertTurnLine],
  );

  /** One frame of the session's stream: the text of its turns as it comes. */
  const onFrame = useCallback(
    (sessionId: string, f: VoiceStreamFrame) => {
      const turn = f.turn;
      if (turn === null) return;
      const data = (f.data ?? {}) as Record<string, unknown>;
      const modeKey = `${sessionId}:${turn}`;
      switch (f.type) {
        case "turn_start":
          lastTurnRef.current = Math.max(lastTurnRef.current, turn);
          if (data.replyMode === "text" || data.replyMode === "voice")
            turnModesRef.current.set(modeKey, data.replyMode);
          return;
        case "error":
          announce(`Error: ${str(data.message) || str(data.code) || "the turn failed"}`);
          return;
        case "transcript_partial":
          upsertTurnLine(sessionId, turn, "human", (l) => {
            // A final line is never taken back to a partial.
            if (l && !l.partial) return null;
            return l
              ? { ...l, text: str(data.text) }
              : { id: nextId(), role: "human", text: str(data.text), via: "voice", partial: true };
          });
          return;
        case "transcript_final":
          announce(`You: ${str(data.text) || "(nothing heard)"}`);
          upsertTurnLine(sessionId, turn, "human", (l) => ({
            ...(l ?? { id: nextId(), role: "human", via: "voice" }),
            text: str(data.text) || "(nothing heard)",
            partial: false,
            // The agent gets the turn before's words with these: show them as one utterance.
            ...(data.carried ? { continued: true } : {}),
          }));
          return;
        case "model_delta":
          // The conversation agent's sentence gate passes whole sentences and stamps the first
          // token with an empty piece: that piece shows nothing (no empty "Agent:" line).
          if (!str(data.text)) return;
          upsertTurnLine(sessionId, turn, "agent", (l) => {
            const base: Line = l ?? {
              id: nextId(),
              role: "agent",
              text: "",
              via: "voice",
              sentences: [],
              tail: "",
              reply: replyRef.current,
            };
            if (base.done || base.unspoken !== undefined) return null;
            return { ...base, tail: (base.tail ?? "") + str(data.text) };
          });
          return;
        case "sentence": {
          const index = typeof data.index === "number" ? data.index : -1;
          const text = str(data.text);
          if (index < 0) return;
          // A spoken reply is heard sentence by sentence: announcing it would talk over it.
          if ((turnModesRef.current.get(modeKey) ?? replyRef.current) === "text") announce(text);
          upsertTurnLine(sessionId, turn, "agent", (l) => {
            const base: Line = l ?? {
              id: nextId(),
              role: "agent",
              text: "",
              via: "voice",
              sentences: [],
              tail: "",
              reply: replyRef.current,
            };
            if (base.done || base.unspoken !== undefined) return null;
            const sentences = [...(base.sentences ?? [])];
            sentences[index] = text;
            return { ...base, sentences, tail: consume(base.tail ?? "", text) };
          });
          return;
        }
        case "turn_end": {
          const entry = (data.entry ?? null) as { text?: unknown; interrupted?: unknown } | null;
          const latency = (data.latency ?? null) as { interrupted?: unknown } | null;
          const unspoken = str(data.unspokenText);
          const interrupted = latency?.interrupted === true || entry?.interrupted === true;
          const reply: VoiceReplyMode | undefined =
            data.replyMode === "text" || data.replyMode === "voice" ? data.replyMode : undefined;
          // A turn whose words go on in the next (a press while it transcribed) had no reply to
          // stop: nothing to announce.
          if (data.continued === true) return;
          if (unspoken) announce("Reply interrupted; the rest was not spoken.");
          else if (interrupted) announce("Reply stopped.");
          else if (entry) announce("End of reply.");
          upsertTurnLine(sessionId, turn, "agent", (l) => {
            if (!l && !entry && !unspoken) return null;
            const base: Line = l ?? { id: nextId(), role: "agent", text: "", via: "voice" };
            // A reply that ended normally keeps its mark until the window has played it.
            const withMode = {
              ...base,
              ...(interrupted || unspoken ? { speaking: null } : {}),
              ...(reply ? { reply } : {}),
            };
            if (unspoken) return { ...withMode, text: str(entry?.text), unspoken };
            if (interrupted) return { ...withMode, stopped: true };
            if (!withMode.sentences && entry) return { ...withMode, text: str(entry.text) };
            return withMode;
          });
          return;
        }
        case "voice.turn": {
          const record = (data as { record?: VoiceTurnView }).record;
          if (record) applyRecord(sessionId, record);
          return;
        }
        default:
          return;
      }
    },
    [announce, applyRecord, upsertTurnLine],
  );

  // The window plays a reply after the daemon's turn ended (its buffer): the mark follows
  // what is heard, so a line already done still takes it.
  const onSpeaking = useCallback(
    (sessionId: string, turn: number, sentenceIndex: number) =>
      upsertTurnLine(sessionId, turn, "agent", (l) =>
        l && l.unspoken === undefined && !l.stopped ? { ...l, speaking: sentenceIndex } : null,
      ),
    [upsertTurnLine],
  );

  const onSpeakingEnd = useCallback(
    (sessionId: string, turn: number) =>
      upsertTurnLine(sessionId, turn, "agent", (l) =>
        l && l.speaking !== null && l.speaking !== undefined ? { ...l, speaking: null } : null,
      ),
    [upsertTurnLine],
  );

  /**
   * Wait for the released turn to end (polling the session), then complete the lines of every
   * ended turn not applied yet. Stops quietly when a press (a barge-in) started the next turn.
   */
  const waitForTurn = useCallback(
    async (session: VoiceSessionView, first: VoiceSessionView | null) => {
      setPhaseBoth("waiting");
      const wait = waitRef.current;
      // A press while the reply is generated or spoken (the barge-in) started the next turn.
      const superseded = () => waitRef.current !== wait || phaseRef.current !== "waiting";
      try {
        let view = first ?? (await client.voiceSession(session.id));
        for (let i = 0; i < TURN_POLLS; i++) {
          if (superseded()) return;
          lastTurnRef.current = Math.max(lastTurnRef.current, view.turn);
          if (view.turns > turnsRef.current && view.state === "idle") break;
          await sleep(TURN_POLL_MS);
          if (superseded()) return;
          view = await client.voiceSession(session.id);
        }
        // Only GET /voice/sessions/:id carries the recent turns (the press answers do not).
        if (view.recentTurns === undefined) view = await client.voiceSession(session.id);
        if (superseded()) return;
        sessionRef.current = view;
        turnsRef.current = view.turns;
        // Every ended turn not applied yet, not only the last: a turn cut short by a barge-in
        // while this panel waited for it is in there too. The stream usually showed them
        // already; the record completes them (never twice).
        const recent = view.recentTurns ?? (view.lastTurn ? [view.lastTurn] : []);
        for (const t of recent) {
          if (!appliedRef.current.has(`${session.id}:${t.turn}`)) applyRecord(session.id, t);
        }
        setPhaseBoth("idle");
      } catch (error) {
        if (superseded()) return;
        setReason(describeError(error));
        setPhaseBoth("idle");
      }
    },
    [applyRecord, client, setPhaseBoth],
  );

  const startTurn = useCallback(async () => {
    waitRef.current += 1;
    const epoch = epochRef.current;
    const closed = () => epochRef.current !== epoch;
    // A press while the reply runs (a barge-in) that the daemon does not take goes back to it.
    const wasWaiting = phaseRef.current === "waiting";
    // Before any await: a webview lets an AudioContext start only from the gesture's own task.
    // The session's player keeps its output; a new session gets the one made here.
    const keeps =
      playerRef.current !== null &&
      sessionRef.current !== null &&
      !sessionRef.current.endedAt &&
      playerRef.current.sessionId === sessionRef.current.id;
    // A press stops the reply this window still plays (the daemon's turn may already be over).
    const undoInterrupt = playerRef.current?.interrupt() ?? (() => undefined);
    if (keeps) playerRef.current?.resume();
    else if (!outputRef.current) outputRef.current = createVoiceOutput(realtime?.audio);
    setPhaseBoth("starting");
    setReason(null);
    const capture = captureFactory();
    if (!capture) {
      unavailable(VOICE_NO_MIC_WINDOW);
      return;
    }
    /** The session and its player: the live one, or a new one after a status read. */
    const ensureSession = async (): Promise<VoiceSessionView | null> => {
      let session = sessionRef.current;
      // A live session needs no status read: the press goes out first, so a barge-in reaches
      // the daemon without waiting for it.
      if (!session || session.endedAt) {
        const status = await client.voiceStatus();
        if (closed()) return null;
        if (!status.available) {
          unavailable(VOICE_NOT_INSTALLED);
          return null;
        }
        session = await client.startVoiceSession({
          mode: "push_to_talk",
          replyMode: replyRef.current,
          ...(projectOnScreen ? { projectId: projectOnScreen } : {}),
        });
        if (closed()) {
          // The panel closed while the session started: nobody will use it.
          void client.stopVoiceSession(session.id).catch(() => {});
          return null;
        }
        sessionRef.current = session;
        lastTurnRef.current = session.turn;
      }
      if (playerRef.current?.sessionId !== session.id) {
        playerRef.current?.close();
        const output = outputRef.current ?? createVoiceOutput(realtime?.audio);
        outputRef.current = null;
        const sessionId = session.id;
        playerRef.current = followVoiceReply(client, session, {
          ...(realtime && "eventSource" in realtime ? { eventSource: realtime.eventSource } : {}),
          output,
          onFrame: (f) => onFrame(sessionId, f),
          onSpeaking: (turn, index) => onSpeaking(sessionId, turn, index),
          onSpeakingEnd: (turn) => onSpeakingEnd(sessionId, turn),
          ...(realtime?.now ? { now: realtime.now } : {}),
        });
        // No EventSource: no player to own the output.
        if (!playerRef.current) void output?.close().catch(() => undefined);
      }
      return session;
    };
    try {
      let session = await ensureSession();
      if (!session) return;
      turnsRef.current = session.turns;
      let before = lastTurnRef.current;
      // Every press says how its turn replies.
      let pressedView: VoiceSessionView;
      try {
        pressedView = await client.voicePress(session.id, true, replyRef.current);
      } catch (error) {
        // The daemon no longer has the session (it restarted, or the session was stopped
        // elsewhere): forget it and start a new one, once.
        const gone =
          error instanceof ApiError &&
          (error.status === 404 || (error.status === 409 && /ended/.test(error.message)));
        if (!gone || closed()) throw error;
        sessionRef.current = null;
        // The output made in this click goes to the new session's player (one made after the
        // awaits may never start in a webview).
        const kept = playerRef.current?.detachOutput() ?? null;
        playerRef.current = null;
        if (kept && !outputRef.current) outputRef.current = kept;
        else void kept?.close().catch(() => undefined);
        session = await ensureSession();
        if (!session) return;
        turnsRef.current = session.turns;
        before = lastTurnRef.current;
        pressedView = await client.voicePress(session.id, true, replyRef.current);
      }
      if (closed()) return;
      const id = session.id;
      // A press counts only when the daemon opened a new turn for it (it queues a press that
      // comes while the last turn transcribes, and answers once the new turn listens).
      const taken = pressedView.state === "listening" && pressedView.turn > before;
      if (!taken) {
        undoInterrupt();
        if (wasWaiting) {
          void waitForTurn(session, pressedView);
        } else {
          setReason("the daemon did not take the press; try again");
          setPhaseBoth("idle");
        }
        return;
      }
      lastTurnRef.current = pressedView.turn;
      // The press started this turn: nothing of an earlier one plays any more.
      playerRef.current?.silenceBefore(pressedView.turn);
      audioRef.current = Promise.resolve();
      try {
        await capture.start((chunk) => {
          if (closed()) return;
          audioRef.current = audioRef.current
            .then(() => client.voiceAudio(id, chunk))
            .then(
              () => {},
              () => {},
            );
        });
      } catch (_error) {
        if (closed()) return;
        await client.voicePress(id, false).catch(() => {});
        unavailable(VOICE_MIC_FAILED);
        return;
      }
      if (closed()) {
        // The microphone opened after the panel closed: turn it off at once.
        capture.stop();
        return;
      }
      captureRef.current = capture;
      setPhaseBoth("listening");
    } catch (_error) {
      if (closed()) return;
      unavailable(VOICE_DID_NOT_START);
    }
  }, [
    projectOnScreen,
    captureFactory,
    client,
    onFrame,
    onSpeaking,
    onSpeakingEnd,
    realtime,
    setPhaseBoth,
    unavailable,
    waitForTurn,
  ]);

  const finishTurn = useCallback(async () => {
    // The release, as the human made it: what they hear of the reply is measured from here.
    playerRef.current?.turnEnded();
    const session = sessionRef.current;
    captureRef.current?.stop();
    captureRef.current = null;
    if (!session) {
      setPhaseBoth("idle");
      return;
    }
    setPhaseBoth("waiting");
    const wait = waitRef.current;
    try {
      // Every chunk of the turn first: the daemon drops audio that arrives after the release.
      await audioRef.current;
      const view = await client.voicePress(session.id, false);
      if (waitRef.current !== wait || phaseRef.current !== "waiting") return;
      await waitForTurn(session, view);
    } catch (error) {
      if (waitRef.current !== wait || phaseRef.current !== "waiting") return;
      setReason(describeError(error));
      setPhaseBoth("idle");
    }
  }, [client, setPhaseBoth, waitForTurn]);

  // Every new request toggles: start a turn, or end the one that is listening.
  const lastRequest = useRef(0);
  useEffect(() => {
    // A request seen while the panel is closed is spent: one left waiting for a card (below)
    // never starts a turn at the next opening by the header's Talk.
    if (!open) {
      lastRequest.current = voiceRequest;
      return;
    }
    if (voiceRequest === 0 || voiceRequest === lastRequest.current) return;
    // Review of 2026-11-23 (C4-left-9): the project on screen is read first.
    if (!closedKnown) return;
    lastRequest.current = voiceRequest;
    // A closed project's chat is kept to read: the hotkey and the palette start no voice turn
    // there (no microphone, no voice session), as Talk shows no Talk button. Nor on a project
    // whose read failed (fixup-w8f-own-devices-tail): the request is spent without a turn.
    if (!voiceOffered) return;
    const current = phaseRef.current;
    if (current === "listening") void finishTurn();
    // While the reply is generated or spoken a press is the barge-in.
    else if (current === "idle" || current === "unavailable" || current === "waiting")
      void startTurn();
  }, [open, voiceRequest, closedKnown, voiceOffered, startTurn, finishTurn]);

  // Closing ends the turn and the voice session.
  const endVoice = useCallback(() => {
    epochRef.current += 1;
    captureRef.current?.stop();
    captureRef.current = null;
    playerRef.current?.close();
    playerRef.current = null;
    void outputRef.current?.close().catch(() => undefined);
    outputRef.current = null;
    const session = sessionRef.current;
    sessionRef.current = null;
    if (session && !session.endedAt) void client.stopVoiceSession(session.id).catch(() => {});
  }, [client]);

  // Review of 2026-11-23 (C4-left-9): a turn that starts, listens or waits for its reply when
  // the project on screen is closed into another (from the phone, or chat) is ended, its words
  // sent to no chat: the microphone stops and the voice session ends. A reason such as "or type
  // below" goes too, as the panel has no message box then.
  // fixup-w8f-own-devices-tail: the same when the project on screen is no longer one Talk knows
  // (gone from this computer, or still being read): the voice row is gone then, so a listening
  // turn would keep the microphone on with no Send.
  useEffect(() => {
    if (voiceOffered) return;
    if (phaseRef.current === "idle" && !sessionRef.current && !captureRef.current) return;
    endVoice();
    setPhaseBoth("idle");
    setReason(null);
  }, [voiceOffered, endVoice, setPhaseBoth]);

  const close = useCallback(() => {
    endVoice();
    setPhaseBoth("idle");
    setReason(null);
    onClose();
  }, [endVoice, onClose, setPhaseBoth]);

  // Unmounting (the shell goes away) ends the capture and the session like closing does.
  const endVoiceRef = useRef(endVoice);
  endVoiceRef.current = endVoice;
  useEffect(() => () => endVoiceRef.current(), []);

  const phaseText: Record<VoicePhase, string> = {
    idle: chordLabel ? `Press ${chordLabel} or Talk to speak` : "Press Talk to speak",
    starting: "Starting voice…",
    listening: chordLabel ? `Listening… press ${chordLabel} or Send when done` : "Listening…",
    waiting: "Thinking…",
    unavailable: "Voice unavailable",
  };

  return (
    <Dialog open={open} onClose={close} title="Talk to your agent" testId="conversation" wide>
      <div className="space-y-3 text-sm">
        {/* d1109-run-visible (V-4): the panel covers the header, so its first line says what
            runs now, with the same Stop (the run indicator's compact form). */}
        <RunIndicator form="compact" />
        {closedChat ? (
          <p
            className="flex flex-wrap items-center gap-2 text-sm text-neutral-600 dark:text-neutral-400"
            data-testid="conversation-closed"
          >
            {closedChat.text}
            {closedChat.to ? (
              <Link to={closedChat.to} className={buttonClassName("secondary")}>
                Open it
              </Link>
            ) : null}
          </p>
        ) : null}
        {!voiceOffered ? null : (
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              tone={phase === "listening" ? "good" : phase === "unavailable" ? "warn" : "neutral"}
              testId="voice-phase"
            >
              {phaseText[phase]}
            </Badge>
            {phase === "listening" ? (
              <Button variant="primary" onClick={() => void finishTurn()} data-testid="voice-send">
                Send
              </Button>
            ) : (
              <Button
                onClick={() => void startTurn()}
                disabled={phase === "starting"}
                data-testid="voice-talk"
                title={
                  phase === "waiting"
                    ? replyMode === "text"
                      ? "Stop the reply and talk"
                      : "Interrupt the reply and talk"
                    : undefined
                }
              >
                Talk
              </Button>
            )}
            <SegmentedControl
              label="Reply"
              value={replyMode}
              options={REPLY_OPTIONS}
              onChange={(mode) => uiStore.dispatch({ type: "voiceReply", mode })}
              title="Voice: the agent speaks its answer. Text: it answers in text only, without speech. Applies from your next turn."
              testId="voice-reply-mode"
            />
          </div>
        )}
        {reason && voiceOffered ? (
          <output
            className="block text-xs text-amber-800 dark:text-amber-300"
            data-testid="voice-reason"
          >
            {reason}
          </output>
        ) : null}
        <div
          className={
            lines.length > 0
              ? "max-h-60 space-y-1 overflow-auto rounded border border-neutral-200 p-2 dark:border-neutral-800"
              : "hidden"
          }
          data-testid="conversation-lines"
        >
          {lines.map((l) => (
            <p
              key={l.id}
              data-testid={`conversation-${l.role}`}
              data-via={l.via}
              {...(l.partial ? { "data-partial": "true" } : {})}
              {...(l.continued ? { "data-continued": "true" } : {})}
              {...(l.reply ? { "data-reply": l.reply } : {})}
            >
              <span className="font-semibold">{l.role === "human" ? "You" : "Agent"}:</span>{" "}
              {l.continued ? <span className="text-xs text-neutral-500">(continued) </span> : null}
              <LineText line={l} />
              {l.error ? (
                <span className="text-red-700 dark:text-red-300"> ({l.error})</span>
              ) : null}
            </p>
          ))}
        </div>
        {/* What a screen reader hears: final words, finished sentences, turn ends (not deltas). */}
        <div className="sr-only" role="log" aria-live="polite" data-testid="conversation-announcer">
          {announced.map((a) => (
            <p key={a.id}>{a.text}</p>
          ))}
        </div>
        <p className="text-xs text-neutral-500" data-testid="conversation-about">
          {unknownProject
            ? unknownProject
            : projectOnScreen
              ? `About ${projectName ?? "this project"}: the same conversation as its Chat tab.`
              : "Not about one project. Open a project to talk about it."}
        </p>
        {/* A project this computer does not have leaves no empty conversation area under its
            sentence (fixup-w8f-own-devices-tail). */}
        {unknownProject ? null : (
          <div className="h-80">
            {projectKnown ? (
              <Conversation
                projectId={projectOnScreen}
                testIds="conversation"
                inputRef={inputRef}
                hideVoiceSince={openedAt}
                readOnly={!!closedChat}
              />
            ) : (
              <Loading what="the project" />
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}

/**
 * A line's text: plain, or a voice reply's sentences (the one being heard marked) followed by
 * the part generated so far; a reply cut short shows what was heard, then what was not.
 */
function LineText({ line }: { line: Line }) {
  if (line.partial) return <span className="italic text-neutral-500">{line.text}…</span>;
  if (line.unspoken !== undefined) {
    return (
      <>
        {line.text ? <span>{line.text}</span> : null}{" "}
        <span
          data-testid="conversation-unspoken"
          title="Generated but not spoken: you interrupted the reply"
        >
          <span
            className="whitespace-nowrap rounded-full bg-neutral-100 px-1.5 text-[0.7rem] text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400"
            data-testid="conversation-unspoken-marker"
          >
            not spoken
          </span>{" "}
          <span className="underline decoration-dotted decoration-neutral-400 underline-offset-2">
            {line.unspoken}
          </span>
        </span>
      </>
    );
  }
  const stopped = line.stopped ? (
    <span className="text-xs text-neutral-500" data-testid="conversation-stopped">
      {" "}
      (stopped)
    </span>
  ) : null;
  if (!line.sentences) {
    return (
      <>
        {line.text}
        {stopped}
      </>
    );
  }
  // Each sentence keeps its index from the stream (the audio frames' `sentenceIndex`).
  const sentences = line.sentences.flatMap((text, index) =>
    text === undefined ? [] : [{ index, text }],
  );
  const tail = line.tail ?? "";
  return (
    <>
      {sentences.map((s, n) => {
        const speaking = line.speaking === s.index;
        return (
          <Fragment key={s.index}>
            {n > 0 ? " " : null}
            <span
              {...(speaking ? { "data-speaking": "true", "aria-current": true } : {})}
              className={speaking ? "rounded bg-amber-100 dark:bg-amber-900/40" : undefined}
            >
              {s.text}
            </span>
          </Fragment>
        );
      })}
      {tail ? (
        <span className="text-neutral-600 dark:text-neutral-400">
          {sentences.length > 0 ? " " : ""}
          {tail}
        </span>
      ) : null}
      {stopped}
    </>
  );
}
