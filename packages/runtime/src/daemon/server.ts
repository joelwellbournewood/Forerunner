import { randomBytes, timingSafeEqual } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import {
  credentialPolicyOf,
  defaultSessionCapUsdMicro,
  formatUsd,
  TWO_DECIMALS,
} from "@forerunner/billing";
import { email as agentEmail, cloudflare, desktop, web } from "@forerunner/capabilities";
import { removedProjectRefusal, SETTING_SPECS } from "@forerunner/commands";
import {
  type ErrorCode,
  errorMessage,
  ForerunnerError,
  join,
  log,
  osFacts,
  redact,
} from "@forerunner/platform";
import type {
  AgentRow,
  EventRow,
  LessonStatus,
  MilestoneRow,
  ProjectRow,
  SessionRow,
  TaskRow,
} from "@forerunner/state";
import { serve } from "@hono/node-server";
import { type Context, Hono, type MiddlewareHandler } from "hono";
import { cors } from "hono/cors";
import { type SSEStreamingApi, streamSSE } from "hono/streaming";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { ZodType, z } from "zod";
import { cloudTaskLabels } from "../cloud/view.ts";
import { agentLines, agentMessages, messageOf } from "../conversation/agent-messages.ts";
import { NOT_DONE_LEAD, WRAP_UP_STEP } from "../conversation/answer-words.ts";
import { cardFate } from "../conversation/card-fate.ts";
import { sessionLines } from "../conversation/session-lines.ts";
import {
  readTranscript,
  TRANSCRIPT_SHOW_LIMIT,
  type TranscriptAction,
} from "../conversation/transcript.ts";
import { createDataRoutes } from "../data/routes.ts";
import { createDeviceRoutes } from "../devices/routes.ts";
import { readKillRequest, writeKillRequest } from "../enforcement/killfile.ts";
import { planEstimateUsdMicro } from "../estimates/model.ts";
import { estimateAccuracyView } from "../estimates/view.ts";
import { createExtensionsRoutes, type DeviceConfirmation } from "../extensions/routes.ts";
import type { ExtensionView } from "../extensions/types.ts";
import { specialistsInOrder } from "../helpers/words.ts";
import { sessionOfStart } from "../loop/commands.ts";
import type { CommandResultView, CommandTurn } from "../loop/ports.ts";
import { evidenceFileOf } from "../loop/try-it.ts";
import { parseAgentModelConfig } from "../models/run-settings.ts";
import { createModelWatchRoutes } from "../models/watch-routes.ts";
import type { NotificationEventPayload } from "../notifications/emitter.ts";
import { createNotificationRoutes } from "../notifications/routes.ts";
import { providerCapabilities } from "../provider/types.ts";
import { canonicalSpecialistName } from "../registry/specialist-names.ts";
import { createSharedSecretRoutes } from "../secrets/routes.ts";
import { createRunnerUnlockRoutes } from "../secrets/runner-unlock-routes.ts";
import { applySharedGrantAnswer } from "../secrets/shared-grants.ts";
import { createSecretStoreRoutes } from "../secrets/store-routes.ts";
import { atWorkNow } from "../session/at-work.ts";
import { sideBySideOf } from "../session/beside.ts";
import { CODE_COMMANDS_DEFAULT } from "../session/billing.ts";
import { grantForStart } from "../session/credential-ask.ts";
import { needsOf } from "../session/credential-choice.ts";
import { sessionSwitches, switchSpend } from "../session/credential-switch.ts";
import { CREDENTIAL_WAIT_STOP } from "../session/credential-wait.ts";
import { usdWords } from "../session/money-words.ts";
import { buildPeerFeed } from "../session/peers.ts";
import { isPersonTask } from "../session/person-questions.ts";
import {
  type PreparedContext,
  preparedExplain,
  startPendingOf,
  undoneDependencies,
} from "../session/prepared-work.ts";
import {
  applyProjectPlan,
  describeMilestoneChange,
  MILESTONE_AUDIT_TOOL,
  milestoneChangeSentence,
  ProjectPlanBody,
} from "../session/project-plan.ts";
import {
  elsewhereOf,
  endDeadSession,
  goneComputerStatus,
  INTERRUPTED_STOP_REASON,
  isIntakeSession,
  namesOf,
  runsElsewhereSentence,
  sessionOfThisDevice,
} from "../session/recovery.ts";
import { defaultPeers } from "../session/runner.ts";
import { inFlightWork, waitingWorkUsdMicro } from "../session/start-check.ts";
import { startMissedNow, startMissedOf } from "../session/start-missed.ts";
import {
  QUIT_REASON,
  STOP_ALL_REASON,
  STOP_NOW_REASON,
  STOPPED_AFTER_TASK,
  taskReasonForStop,
} from "../session/stop-words.ts";
import type { StartRequest } from "../session/triggers.ts";
import { startBudgetOf, startByOf } from "../session/triggers.ts";
import { NO_MODEL_CREDENTIAL } from "../setup/no-model.ts";
import { createPlanAllowanceRoutes } from "../setup/plan-allowance-routes.ts";
import { createSetupRoutes } from "../setup/routes.ts";
import { namedSkillsNow, taskSkillsNow } from "../skills/plan.ts";
import { createSkillsRoutes } from "../skills/routes.ts";
import { isLinkRefusal, isLinkRefusalCause, type LinkCheck } from "../sources/repository-use.ts";
import { createSourcesRoutes } from "../sources/routes.ts";
import { projectTimeline } from "../timeline/timeline.ts";
import { createUpdateRoutes } from "../update/screen.ts";
import type { SchemaSyncStatus } from "../update/sync.ts";
import type { VoiceBridgeEntry } from "../voice/bridge.ts";
import { createVoiceInstallRoutes } from "../voice/install-routes.ts";
import type { AudioChunk } from "../voice/pkg.ts";
import type { SpeakEntry } from "../voice/speak.ts";
import {
  decodePcm,
  speakEventView,
  speakView,
  voiceAnswerView,
  voiceEventView,
  voiceSessionView,
  voiceStatusView,
  voiceTurnView,
} from "../voice/views.ts";
import {
  dropKeptStart,
  keptContinuationOf,
  keptStartOf,
  RouterTaskBilling,
} from "../wiring/billing-pick.ts";
import { DESKTOP_INDICATOR_EVENT, type DesktopIndicatorPayload } from "../wiring/desktop-ports.ts";
import { assertAnswerAccepted, isChatOnlyCard, NOT_AN_OPTION } from "../wiring/request-answers.ts";
import { sessionPausePorts } from "../wiring/session-ports.ts";
import { DecisionLog, StateAudit } from "../wiring/state-ports.ts";
import { moveLegacyBlocks } from "../wiring/web-access.ts";
import { ModelWatchUpdates, RegistryConnectorCatalog } from "./adapters.ts";
import { AGENT_NAME_FOLLOWS_MARK, AGENT_RENAME_AUDIT_TOOL, agentNameRecord } from "./agent-name.ts";
import {
  AnswerOfferBody,
  AnswerRequestBody,
  ChangeMilestoneBody,
  type ChatAnswerNowView,
  type ChatReplyView,
  ChatRequestBody,
  type ChatStepFrame,
  type ChatStopView,
  type ChatTurnFrame,
  CommandConfirmBody,
  CommandExecuteBody,
  CommandParseBody,
  type CommandParseView,
  type CommandResultJson,
  type CommandSourceBody,
  type ConsolidationProposalView,
  type ConsolidationRunView,
  type ContinuationCancelView,
  type ConversationView,
  CreateProjectBody,
  CreateTaskBody,
  type CredentialRunsOn,
  type DecisionView,
  type EventView,
  type HealthView,
  type IntakeProposalView,
  IntakeRequestBody,
  type IntakeStatusView,
  KILL_ACTIVE_START_MESSAGE,
  KillBody,
  type KillStateView,
  type LessonOfferView,
  type MemoryScopeView,
  type MemoryView,
  type MirrorRunView,
  MirrorSyncBody,
  type MirrorSyncPendingView,
  NO_SUCH_PROJECT,
  NOT_YOUR_AGENT_START,
  type OnGitHubView,
  PERFORMANCE_DEFAULT_DAYS,
  PERFORMANCE_MAX_DAYS,
  type PeerFeedView,
  type PendingChangeView,
  PinLessonBody,
  type PlanProjectView,
  type ProjectTimelineView,
  RenameAgentBody,
  type RunningView,
  type SessionView,
  SetTaskDependenciesBody,
  SpeakBody,
  type SpeakStartedView,
  type StartCheckView,
  StartCloudBody,
  StartSessionBody,
  type StartSessionView,
  StartVoiceSessionBody,
  type SyncHealth,
  TaskActionBody,
  type TaskEvidenceFileView,
  type TaskTakeOutAnswer,
  TaskTakeOutBody,
  type TaskTakeOutLook,
  type TaskTransitionView,
  type TaskView,
  TransitionTaskBody,
  UpdateLessonBody,
  UpdateProjectSettingsBody,
  UpdateTaskBody,
  VoiceAnswerBody,
  VoiceAudioBody,
  VoiceHeardBody,
  VoiceHeardView,
  VoicePressBody,
  VoiceTextBody,
} from "./api-types.ts";
import { createAuditRoutes } from "./audit-export.ts";
import { createBillingOrderRoutes } from "./billing-order-routes.ts";
import { changeRowViews } from "./change-rows.ts";
import { closingHealth, HELD_AT_MOST_MS } from "./closing.ts";
import type { RuntimeApp } from "./compose.ts";
import { conversationSessionId } from "./conversation-session.ts";
import { createProjectRecord } from "./create-project.ts";
import { createCredentialPolicyRoutes } from "./credential-policy-routes.ts";
import { resultSwitchLine, sessionSwitchLine } from "./credential-policy-view.ts";
import { planCredentialLine, startCredential } from "./credential-start.ts";
import { decisionViews } from "./decision-views.ts";
import { createDocsRoutes } from "./docs-routes.ts";
import { type HeldByOther, heldByOthers, heldByOthersWhy } from "./held-by-others.ts";
import { heldDisplay } from "./held-display.ts";
import { heldDependency } from "./held-words.ts";
import { joinPreview, sharesRepositoryWith, togetherPreview } from "./join-preview.ts";
import { joinedIntoOf } from "./join-words.ts";
import { sessionLeftOf } from "./left-money.ts";
import { mergesWaiting } from "./merges-waiting.ts";
import { buildModelSettingsView } from "./model-settings-view.ts";
import { overBudgetView, oversizedView } from "./oversize-view.ts";
import { reviewMayWaitLine, tooSmallLine } from "./oversize-words.ts";
import { ownsProject, ownsSession } from "./ownership.ts";
import { planHelperLines, planTaskViews } from "./plan-tasks.ts";
import type { StartsWait } from "./project-status.ts";
import { projectRepository } from "./pull-requests.ts";
import { createQueueRoutes } from "./queue-routes.ts";
import { endQuitStoppedSessions, quitEndDeps, sessionsQuitStops } from "./quit-ends.ts";
import type { RestartRequestFile } from "./restart.ts";
import {
  CANCEL_LINE_EXPLAIN,
  CANCEL_WAIT_EXPLAIN,
  RUN_CHANGED_EVENT,
  resultAfterWait,
  runningHealth,
} from "./run-indicator.ts";
import { sandboxHealth } from "./sandbox-port.ts";
import { createSandboxRoutes } from "./sandbox-routes.ts";
import {
  planningFactsOf,
  projectSessionsView,
  sessionSpends,
  sessionTasksView,
} from "./session-list.ts";
import { settingsBodyRefusal } from "./settings-route.ts";
import { settingsView } from "./settings-view.ts";
import { CLIENT_HEADER, isShellStream, isSpeechPlayerStream } from "./shells.ts";
import { standingRuleIn } from "./standing-rule.ts";
import { heldFacts, runsWork } from "./start-blocked.ts";
import { START_REFUSED } from "./start-gate.ts";
import { retryTakeOverDocs } from "./take-over-retry.ts";
import {
  ACTION_FROM,
  ACTION_WORDS,
  changesTasks,
  credentialWaitRow,
  loadTaskDisplayContext,
  runOrder,
  taskCheck,
  taskDetail,
  taskDisplay,
} from "./task-display.ts";
import { shortTitle, type TaskDisplayContext } from "./task-words.ts";
import {
  agentView,
  bookedMoney,
  commandDefView,
  costView,
  crashContinueOf,
  effortCapsOf,
  eventView,
  eventViews,
  interruptedLeft,
  lessonView,
  messageView,
  milestoneView,
  money,
  namesUnreadReview,
  performanceView,
  projectCard,
  projectSummary,
  requestView,
  requestViews,
  reviewCostsOf,
  reviewsView,
  runView,
  sessionView,
  stillBlocked,
  taskView,
} from "./views.ts";

/**
 * The local daemon API (ADR 0011): Hono over the composed runtime, bearer token, SSE streams.
 * Bound to 127.0.0.1 only. `daemon.json` in the runtime directory tells the shells where it is.
 */
export interface DaemonServerOptions {
  token?: string;
  host?: string;
  port?: number;
  /**
   * `POST /shutdown` (U-018, ADR 0094): how the process ends once the route has stopped every
   * run. `fr daemon` closes the server and the runtime and exits 0. Without it (tests, embedded
   * uses) the route refuses with 409, so nothing is stopped by a call that cannot end the
   * process.
   */
  onShutdown?: () => void;
}

/** How long `POST /shutdown` waits after answering before it ends the process. */
export const SHUTDOWN_DELAY_MS = 100;

/** How many answered or withdrawn cards `GET /inbox` lists under Answered (design §3.8). */
export const INBOX_ANSWERED_KEPT = 20;

/** `tool` of the audit row `POST /agents/:id/rename` writes (U-025): the old and new name. */
export { AGENT_RENAME_AUDIT_TOOL };

/**
 * How long `RunningDaemon.stop()` waits for in-flight responses after the SSE streams were
 * ended before it closes the remaining connections itself. The restart contract (ADR 0029)
 * needs a bounded stop: an attached shell holds `/events` open for as long as it runs.
 */
export const STOP_TIMEOUT_MS = 3_000;

/**
 * l4-chat-depth (L4-chat-204, ADR 0117): the 409 body a route that would give new work to a
 * project closed by Make one project (or removed) answers with: the joined sentence ('"Kite club"
 * joined "Site", so its work runs there.'), its cause, nothing written. Null for an open project.
 */
function closedProjectAnswer(project: ProjectRow) {
  const refusal = removedProjectRefusal(project);
  if (!refusal) return null;
  return {
    code: "conflict",
    message: refusal,
    details: {
      cause: joinedIntoOf(project) ? "project_joined" : "project_removed",
      projectId: project.id,
    },
  };
}

/** The schema sync gate as `/health` reports it (spec M); the refusal counter stays internal. */
function syncHealth(s: SchemaSyncStatus): SyncHealth {
  return {
    paused: s.paused,
    local: s.local,
    peer: s.peer,
    minSchema: s.minSchema,
    action: s.action,
    message: s.message,
    checkedAt: s.checkedAt,
  };
}

/**
 * Origins the shells and the dev server use; anything else gets no CORS headers. The opaque
 * origin `null` (sandboxed iframes, `file://` pages, some redirects) is not one: no shell sends
 * it and allowing it is the CWE-942 anti-pattern (security-daemon.test.ts).
 */
export function isLocalOrigin(origin: string | undefined): boolean {
  if (!origin) return false;
  if (origin === "tauri://localhost") return true;
  try {
    const u = new URL(origin);
    const host = u.hostname;
    return (
      (u.protocol === "http:" || u.protocol === "https:" || u.protocol === "tauri:") &&
      (host === "localhost" ||
        host === "127.0.0.1" ||
        host === "[::1]" ||
        host === "::1" ||
        host === "tauri.localhost" ||
        host.endsWith(".localhost"))
    );
  } catch {
    return false;
  }
}

/** How long `POST /sessions` waits for a started run to create its session (U-003). */
export const SESSION_START_WAIT_MS = 15_000;

export function createDaemonApp(
  rt: RuntimeApp,
  opts: DaemonServerOptions = {},
): { app: Hono; token: string; closeStreams: () => void } {
  const token = opts.token ?? randomBytes(24).toString("base64url");
  const app = new Hono();
  const logger = log("daemon");
  /**
   * d1116-budget-all (BA-7): fold tasks closed since the estimates last read the store (one
   * sample per task, replaced when a task is read again), before a Start dialog or a plan card
   * prices. A failure is logged; the figures then stay as they were.
   */
  const refreshEstimates = () => rt.refreshEstimates();
  /** A card that holds a plan proposal (an intake's plan card), whose tasks the Inbox prices. */
  const isRecordWithProposal = (card: unknown): boolean =>
    !!card &&
    typeof card === "object" &&
    !!(card as { proposal?: unknown }).proposal &&
    typeof (card as { proposal?: unknown }).proposal === "object";
  const chatReplyView = (
    r: Awaited<ReturnType<NonNullable<RuntimeApp["conversation"]>["chat"]>>,
  ): ChatReplyView => ({
    reply: r.reply,
    actions: r.actions,
    pendingConfirmation: r.pendingConfirmation
      ? {
          id: r.pendingConfirmation.id,
          readback: r.pendingConfirmation.readback,
          estimate: money(r.pendingConfirmation.costUsdMicro ?? 0),
          commands: r.pendingConfirmation.commands,
          decision: r.pendingConfirmation.decision ?? null,
        }
      : null,
    question: r.question,
    ttftMs: r.ttftMs,
    cost: money(r.costUsdMicro),
    transcriptId: r.transcriptId,
    activeProjectId: r.activeProjectId,
    // d1109-chat-recall: the records the reply rests on.
    ...(r.sources?.records?.length ? { sources: r.sources.records } : {}),
    footer: r.footer ?? null,
    // C5-left-3 (CE-9): the hold reply's "Use API key" for this one question.
    oneOff: r.oneOff ?? null,
    // w8f-chat-tail (L4-chat-104, W8e-left-76): where the reply points in the app.
    link: r.link ?? null,
  });

  // Every open SSE stream registers how to end it: `server.close()` waits for in-flight
  // responses and an EventSource never finishes on its own, so a stop (and "Update and
  // restart") first ends the streams, then closes the server.
  const streams = new Set<() => void>();
  const closeStreams = () => {
    for (const close of [...streams]) close();
  };
  /** Tick every `tickMs` until the client goes away, the daemon stops or `onTick` returns false. */
  const streamUntilClosed = async (
    stream: SSEStreamingApi,
    tickMs: number,
    onTick: () => Promise<boolean | undefined>,
  ): Promise<void> => {
    let open = true;
    let wake: (() => void) | null = null;
    const close = () => {
      open = false;
      wake?.();
    };
    stream.onAbort(close);
    streams.add(close);
    try {
      while (open) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(() => {
            wake = null;
            resolve();
          }, tickMs);
          wake = () => {
            clearTimeout(timer);
            wake = null;
            resolve();
          };
        });
        if (!open) break;
        if ((await onTick()) === false) break;
      }
    } finally {
      streams.delete(close);
    }
  };
  /**
   * A numbered event stream as SSE: replay what the stream missed after `afterSeq`, then go
   * live; events that arrive during the replay are held and written in order once, never
   * twice. Ends with the source (a stopped voice session, an ended utterance) or the client.
   */
  const streamNumbered = <E extends { seq: number }>(
    c: Parameters<typeof streamSSE>[0],
    source: {
      eventsAfter(seq: number): E[];
      subscribe(listener: (entry: E) => void): () => void;
      ended(): boolean;
    },
    afterSeq: number,
    frame: (entry: E) => { event: string; data: string },
  ) =>
    streamSSE(c, async (stream) => {
      const write = (entry: E) => stream.writeSSE({ ...frame(entry), id: String(entry.seq) });
      let replaying = true;
      let last = afterSeq;
      const held: E[] = [];
      const unsubscribe = source.subscribe((entry) => {
        if (replaying) {
          held.push(entry);
          return;
        }
        if (entry.seq <= last) return;
        last = entry.seq;
        void write(entry);
      });
      try {
        for (const entry of source.eventsAfter(afterSeq)) {
          last = entry.seq;
          await write(entry);
        }
        replaying = false;
        for (const entry of held.splice(0)) {
          if (entry.seq <= last) continue;
          last = entry.seq;
          await write(entry);
        }
        let ticks = 0;
        await streamUntilClosed(stream, 1000, async () => {
          if (++ticks % 15 === 0)
            await stream.writeSSE({
              event: "heartbeat",
              data: JSON.stringify({ at: rt.clock.nowIso() }),
            });
          return !source.ended();
        });
      } finally {
        unsubscribe();
      }
    });
  /**
   * The resume point of a numbered stream: `?afterSeq=` (one that is not a number is refused)
   * or the `Last-Event-ID` header, whichever is later. An EventSource reconnects to the URL it
   * was given, so its `afterSeq` stays that of the first subscription, and sends the id of the
   * last frame it received (every frame's `id` is its seq) in the header: without the header a
   * reconnect would replay what the client already acted on (a `barge_in` that silences the
   * reply playing now). A header that is not a non-negative integer is ignored: the browser
   * sends whatever id it last saw, and the query still bounds the replay.
   */
  const afterSeqOf = (c: {
    req: { query(name: string): string | undefined; header(name: string): string | undefined };
  }): number => {
    const rawAfter = c.req.query("afterSeq");
    const afterSeq = rawAfter === undefined || rawAfter === "" ? 0 : Number(rawAfter);
    if (!Number.isFinite(afterSeq) || afterSeq < 0)
      throw new ForerunnerError("validation", "afterSeq must be a non-negative number");
    const rawLast = c.req.header("last-event-id")?.trim() ?? "";
    const lastEventId = /^\d{1,15}$/.test(rawLast) ? Number(rawLast) : 0;
    return Math.max(afterSeq, lastEventId);
  };

  app.onError((err, c) => {
    if (err instanceof ForerunnerError) {
      const status =
        err.code === "not_found"
          ? 404
          : err.code === "validation" &&
              (err.details?.reason === "bad_query" ||
                err.details?.reason === NOT_AN_OPTION ||
                err.details?.reason === START_REFUSED)
            ? 400
            : err.code === "validation" ||
                err.code === "version_conflict" ||
                err.code === "claim_conflict" ||
                err.code === "killed"
              ? 409
              : err.code === "approval_required" || err.code === "autonomy_insufficient"
                ? 403
                : err.code === "injection_suspected"
                  ? 422
                  : err.code === "provider_auth" || err.code === "unavailable"
                    ? 503
                    : 500;
      // ADR 0025: a stale version or a lost claim is reported as "conflict"; the runtime's own
      // code stays in the details for the log. A text the injection gate refused (a lesson
      // proposed for the shared store, spec G.6) is the client's input, not a daemon failure:
      // 422 with the code, so the page shows the reason instead of a server error.
      // The kill switch keeps its own code, so a screen can tell it from a version conflict.
      const code = status === 409 && err.code !== "killed" ? "conflict" : err.code;
      // w8f-own-devices-tail (W8e-left-38): a project this computer does not have is said in
      // words, without its id, by every route (before: "project 01a2… not found" on the page).
      const message =
        err.code === "not_found" && err.details?.table === "project"
          ? NO_SUCH_PROJECT
          : err.message;
      return c.json(
        { code, message, details: { ...(err.details ?? {}), cause: err.code } },
        status,
      );
    }
    logger.error("unhandled", { error: errorMessage(err) });
    return c.json({ code: "internal", message: errorMessage(err) }, 500);
  });

  // The shells run the UI from another origin (the dev server, Playwright, tauri://localhost):
  // allow local origins only, with the headers the client sends (ADR 0025).
  app.use(
    "*",
    cors({
      origin: (origin) => (isLocalOrigin(origin) ? origin : ""),
      // Last-Event-ID: an EventSource from the UI's origin resends it when it reconnects.
      allowHeaders: ["Authorization", "Content-Type", "Accept", "Last-Event-ID"],
      allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
      // The audit export names its file in Content-Disposition; the UI reads it cross-origin.
      exposeHeaders: ["Content-Disposition"],
      maxAge: 600,
    }),
  );

  // Bearer token on every route. EventSource cannot set headers, so the SSE routes also
  // accept the token as a query parameter; nothing else does, and query strings of those
  // routes are never logged.
  app.use("*", async (c, next) => {
    if (c.req.path === "/health" || c.req.method === "OPTIONS") return next();
    const header = c.req.header("authorization") ?? "";
    const sseRoute =
      c.req.method === "GET" &&
      (c.req.path === "/events" ||
        /^\/sessions\/[^/]+\/events$/.test(c.req.path) ||
        /^\/voice\/sessions\/[^/]+\/events$/.test(c.req.path) ||
        /^\/speak\/[^/]+\/events$/.test(c.req.path));
    const got = header.startsWith("Bearer ")
      ? header.slice(7)
      : sseRoute
        ? (c.req.query("token") ?? "")
        : "";
    const a = Buffer.from(got);
    const b = Buffer.from(token);
    if (a.length !== b.length || !timingSafeEqual(a, b))
      return c.json({ code: "unauthorized", message: "missing or invalid daemon token" }, 401);
    return next();
  });

  // w8i-redo-minor-b (W8i-tc-tidy NB7): a GET is one read of the store, so the estimates are
  // refreshed at most once in it (before: GET /inbox once for its plan cards and once per card's
  // start check, on every poll; GET /kill once per stopped project). A write is never inside one.
  app.use("*", (c, next) => (c.req.method === "GET" ? rt.oneEstimateRead(() => next()) : next()));

  // w8g-own-devices (W8f-left-13, rule W8g-13): one guard for every route that names a project:
  // in its path (the project routes, their sub-apps and Cloudflare's) or in POST /sessions' body,
  // before any route reads its body or its store. A project this computer does not have (an old
  // link, a project of the person's other computer) is 404 NO_SUCH_PROJECT through onError, in
  // words and without its id. Before, such routes answered 200 with nothing (the runs), a body
  // refusal, or the sub-app's own "no project <id>". No route body is changed; a new project
  // route is covered by its path.
  const knownProject = async (id: string | undefined) => {
    if (id) await rt.store.project.mustGet(id);
  };
  app.use("/projects/:id", async (c, next) => {
    await knownProject(c.req.param("id"));
    return next();
  });
  app.use("/projects/:id/*", async (c, next) => {
    await knownProject(c.req.param("id"));
    return next();
  });
  app.use("/cloudflare/projects/:projectId/*", async (c, next) => {
    await knownProject(c.req.param("projectId"));
    return next();
  });
  app.use("/sessions", async (c, next) => {
    if (c.req.method === "POST") {
      const body = (await c.req.json().catch(() => ({}))) as { projectId?: unknown };
      if (typeof body.projectId === "string") await knownProject(body.projectId);
    }
    return next();
  });

  const parse = async <T>(
    c: { req: { json(): Promise<unknown> } },
    schema: ZodType<T>,
  ): Promise<T> => {
    const body = await c.req.json().catch(() => ({}));
    const r = schema.safeParse(body);
    if (!r.success) {
      // A01 (W8j-lce-budgetround): a dollar budget with more than two decimals is refused in the
      // one sentence the fields say, never with the field's path.
      if (r.error.issues.some((i) => i.message === TWO_DECIMALS))
        throw new ForerunnerError("validation", TWO_DECIMALS, {
          details: { reason: "usd_decimals" },
        });
      throw new ForerunnerError(
        "validation",
        r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
      );
    }
    return r.data;
  };

  // Numbers in list queries (`?limit=`, `?afterSeq=`) go through one validator, as the state
  // service's `intParam` does: anything but a non-negative integer is a 400 before any store
  // call, never a NaN that fails in SQL and comes back as a 500 carrying the driver's text.
  const intQuery = (
    c: { req: { query(name: string): string | undefined } },
    name: string,
    fallback: number,
    max: number,
  ): number => {
    const raw = c.req.query(name);
    if (raw === undefined || raw === "") return fallback;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 0)
      throw new ForerunnerError("validation", `${name} must be a non-negative integer`, {
        details: { reason: "bad_query", param: name },
      });
    return Math.min(n, max);
  };

  // Rows of another human on a shared state (ADR 0041 item 4): the daemon reads and answers
  // as its own human only, the way the state service forces a device's own human.
  const NOT_YOURS = { code: "forbidden" } as const;

  app.get("/health", async (c) => {
    const active = await rt.store.session.active(rt.agent.id);
    const extensions = await rt.extensions.list();
    // d1109-run-visible (V-1, V-7): what runs now, in the run indicator's words, for the shells
    // that read only health (the tray, the window title); a plan being drafted is no session.
    const running = await rt.running.views().catch(() => []);
    const view: HealthView = {
      ok: true,
      version: rt.appVersion,
      profile: rt.config?.profile ?? "default",
      uptimeMs: rt.clock.now() - rt.startedAt,
      platform: osFacts().platform,
      // w8f-own-devices (W8e-left-27): the store compose opened, redacted (it read config.json's
      // and said "sqlite" while FORERUNNER_STATE_URL named another store).
      stateUrl: rt.stateUrl.replace(/\/\/[^@]*@/, "//[REDACTED]@"),
      vaultBackend: rt.vault.backend,
      // w8f-words-fake (W8h-od4-quit, never cut): only this computer's sessions. The desktop's
      // Quit asks from this count ("A session is running on this computer. Quitting stops it");
      // before, a session of the person's other computer (or the cloud runner) on the same store
      // was counted, and Quit asked to stop work that quitting here leaves running.
      activeSessions: active.filter(
        (s) =>
          s.summary !== "conversation" &&
          !isIntakeSession(s) &&
          sessionOfThisDevice(
            s,
            typeof rt.sessionDeviceId === "function" ? rt.sessionDeviceId() : null,
          ),
      ).length,
      killActive: rt.kill.isFrozen({ agentId: rt.agent.id }),
      sandbox: sandboxHealth(
        rt.sandbox.readiness.current() ?? (await rt.sandbox.readiness.ensureChecked()),
      ),
      extensions: {
        enabled: extensions.filter((e) => e.status === "enabled").length,
        pending: extensions.filter((e) => e.status === "pending_approval").length,
      },
      sync: syncHealth(rt.schemaSync.status()),
      running: runningHealth(running),
      // w8j-quit-wait (W8i-cm-quitwait): Quit began; what it finishes before the daemon ends.
      ...(rt.finishing.closing ? { closing: closingHealth(rt.finishing) } : {}),
    };
    return c.json(view);
  });

  // d1109-run-visible (V-1): the run indicator, what runs now in the daemon's words (the header's
  // bar, Home, the Overview, Talk, the phone later); `run.changed` on /events carries the same.
  app.get("/running", async (c) => c.json(await rt.running.views()));

  // Module sub-apps behind the same bearer check: the Extensions panel (spec K.6, L.5), the
  // updates screen (spec M) and the model watch (spec D). Each keeps its own error mapping.
  app.route(
    "/",
    createExtensionsRoutes({
      registry: rt.extensions,
      actor: () => ({ humanId: rt.human.id }),
      // Add in the panel is confirmed there (U-026, ADR 0096) at the bar of every high-risk
      // change on this PC: the command registry's policy on a paired device row.
      confirmOnDevice: (answer, extension) => confirmGrantOnDevice(rt, answer, extension),
    }),
  );
  // skills-run (SK-5, SK-6; ADR 0124): the panel's Skills group. A repository skill's choice
  // is written into its project's settings, another skill's into its row; one audit row each.
  app.route(
    "/",
    createSkillsRoutes({
      catalog: rt.skills.catalog,
      projects: {
        get: (id) => rt.store.project.get(id),
        update: (id, version, patch) => rt.store.project.update(id, version, patch),
        list: async () =>
          (await rt.store.project.list({}, { limit: 1000 }))
            .filter((p) => p.status !== "archived")
            .map((p) => ({ id: p.id, name: p.name })),
      },
      extensions: {
        get: (id) => rt.store.extension.get(id),
        update: (id, version, patch) => rt.store.extension.update(id, version, patch),
        toggle: (id, enabled) => rt.extensions.toggle(id, enabled, { humanId: rt.human.id }),
      },
      specialists: () => rt.skills.specialists(),
      library: rt.skills.library,
      timeZone: () => rt.skills.timeZone(),
      audit: async (tool, input, result) => {
        await rt.store.auditLog.append({
          tool,
          allowed: true,
          denied_reason: null,
          agent_id: rt.agent.id,
          human_id: rt.human.id,
          input_summary: JSON.stringify(input),
          result_summary: result,
          cost_usd_micro: 0,
          occurred_at: rt.clock.nowIso(),
          author_agent: rt.agent.id,
        });
      },
    }),
  );
  app.route(
    "/",
    createUpdateRoutes({
      manager: rt.updates,
      clock: rt.clock,
      configError: rt.updateConfigError,
      extensions: rt.store.extension,
      catalog: new RegistryConnectorCatalog(rt.extensions.catalog),
      modelWatch: new ModelWatchUpdates(rt.modelWatch),
      // skills-find (SK-22): Skill updates; Check for updates reads the skill sources again.
      skills: rt.skills.library,
      humanId: rt.human.id,
    }),
  );
  app.route("/model-watch", createModelWatchRoutes({ watch: rt.modelWatch }));
  // Settings -> Voice (ADR 0090): the voice profile and its install job with progress.
  app.route("/", createVoiceInstallRoutes({ jobs: rt.voiceInstall }));
  // Settings -> Sandbox (Docker) (U-079, ADR 0101): readiness, Check again, the download.
  app.route("/", createSandboxRoutes({ sandbox: rt.sandbox }));
  // Notifications (spec R.6, ADR 0017, ADR 0038): preferences, a test send, the recent list.
  app.route(
    "/",
    createNotificationRoutes({ notifier: rt.notifier, actor: () => ({ humanId: rt.human.id }) }),
  );
  // Cloudflare panel routes (spec S.5, ADR 0035): the project's settings with the secret by
  // reference, and the token's real scopes. Structural handlers, adapted to Hono's context;
  // the API base comes from the project's settings (the stand-in sets it to 127.0.0.1).
  for (const route of cloudflare.cloudflareRoutes({
    projects: rt.store.project,
    vault: rt.vault,
    clock: rt.clock,
  })) {
    app.get(route.path, (c) =>
      route.handler({
        req: { param: (name) => c.req.param(name as never) as string | undefined },
        json: (body, status) => c.json(body, (status ?? 200) as ContentfulStatusCode),
      }),
    );
  }
  // Desktop control (spec L.4, S.32; ADR 0021, ADR 0039): status with what is installed and
  // missing, the signed-in human's allowlist, live revoke (open to any caller) and resume (the
  // daemon's human). Structural handlers adapted to Hono's context, as for Cloudflare.
  for (const route of desktop.desktopRouteTable({
    controller: rt.desktop.controller,
    allowlist: rt.desktop.allowlist,
    clock: rt.clock,
    detect: rt.desktop.detect,
    audit: new StateAudit(rt.store),
    humanFor: () => rt.human.id,
  })) {
    app.on(route.method, route.path, (c) =>
      route.handler({
        req: {
          param: (name) => c.req.param(name as never) as string | undefined,
          query: (name) => c.req.query(name),
          json: () => c.req.json(),
          header: (name) => c.req.header(name),
        },
        json: (body, status) => c.json(body, (status ?? 200) as ContentfulStatusCode),
      }),
    );
  }
  // Agent email (spec S.15, S.28, S.29, T.14; ADR 0066): the Settings -> Capabilities -> Email
  // routes (settings per agent, the sent log, pause and resume for the tray, marker rotation,
  // the command audit) over the capability's own ports. The daemon's human is the signed-in
  // human and the identity port the owner check: another human's agent answers 403 before
  // any read or write. Every change is one `email.settings` audit row; the policy reads the
  // settings row per call, so a changed mode or a pause holds the very next send. The sending
  // mode is not the route's to change: it is the registry's `email.mode.set` (spec Q, high
  // risk: a change card, a confirmation on a paired device, one change log row with undo,
  // `POST /commands/execute`), so a PUT that would change it is a 403 naming the command.
  for (const route of agentEmail.emailRouteTable({
    settings: rt.capabilities.email.ports.settings,
    sentLog: rt.capabilities.email.ports.sentLog,
    identity: rt.capabilities.email.ports.identity,
    clock: rt.clock,
    audit: rt.store.auditLog,
    commandAudit: agentEmail.emailCommandAudit({ auditLog: rt.store.auditLog, clock: rt.clock }),
    humanFor: () => rt.human.id,
    modeChangeCommand: "email.mode.set",
  })) {
    app.on(route.method, route.path, (c) =>
      route.handler({
        req: {
          param: (name) => c.req.param(name as never) as string | undefined,
          query: (name) => c.req.query(name),
          json: () => c.req.json(),
          header: (name) => c.req.header(name),
        },
        json: (body, status) => c.json(body, (status ?? 200) as ContentfulStatusCode),
      }),
    );
  }
  // Files and data (spec L.1, A.3, K.2): the Data tab routes (list, register or upload, import,
  // describe, sample, delete); the daemon's human is the actor, so DELETE always has one.
  // l4-chat-depth (L4-chat-204): the Data tab's Add and Import on a project closed by Make one
  // project (or removed) are refused with the joined sentence, 409, nothing written.
  const refuseClosedData: MiddlewareHandler = async (c, next) => {
    if (c.req.method !== "POST") return next();
    const project = await rt.store.project.get(c.req.param("id") ?? "");
    const closed = project ? closedProjectAnswer(project) : null;
    if (closed) return c.json(closed, 409);
    return next();
  };
  app.use("/projects/:id/data", refuseClosedData);
  app.use("/projects/:id/data/import", refuseClosedData);
  app.route(
    "/",
    createDataRoutes({
      assets: rt.data.assets,
      importer: rt.data.importer,
      actor: () => ({ humanId: rt.human.id }),
    }),
  );
  // The project page's Next session panel (spec J.2, U-004) and Docs tab (spec G.5, U-005): the
  // daemon's human's queue items, and the standard doc set as this install has it.
  const daemonWho = () => ({ humanId: rt.human.id, agentId: rt.agent.id });
  app.route("/", createQueueRoutes({ store: rt.store, who: daemonWho, events: rt.events }));
  app.route(
    "/",
    createDocsRoutes({
      store: rt.store,
      docsDirsFor: (project) => rt.docs.docsDirsFor(project),
      docsInPullRequests: (project) => rt.docs.docsInPullRequests(project),
      // C-57: a repository project's status kept in the app is the Status the tab shows.
      statusDocRoot: (project) => rt.docs.statusDocRoot(project),
      // w8-status-write: the Status row says where the status is on GitHub (the status issue).
      // w8i-redo-minor-a (W8g-feed2-zone's sibling): its time ("last updated 14:05") in the
      // person's zone as stored now; before, the zone of the daemon's start until a restart.
      statusNote: async (project) =>
        rt.statusBoard.words(
          project,
          (await rt.store.human.get(rt.human.id).catch(() => undefined))?.timezone ??
            rt.human.timezone,
        ).docsNote,
      // w8i-carried-minor (W8e-left-78 b): the Status row's link to the status issue.
      statusIssue: (project) => {
        // The issue's number only (no time of day): the zone does not change it.
        const issue = rt.statusBoard.words(project, rt.human.timezone).issue;
        const repository = rt.pullRequests.repositoryOf(project);
        return issue && repository
          ? { number: issue, url: `${repository.url}/issues/${issue}` }
          : null;
      },
      // merge-in-app: each waiting pull request says what Merge does, and the person's Merge
      // (POST /projects/:id/pull-requests/:number/merge) is answered at once.
      pullRequests: (project) => rt.pullRequests.view(project),
      mergePullRequest: (project, number) => rt.pullRequests.merge(project, number, rt.human.id),
      // merged-actions: "Open this version" of a waiting pull request, beside the copy.
      previewPullRequest: (project, number) => rt.pullRequests.preview(project, number),
      // L4-github-130: Close on a cancelled task's pull request still open on GitHub.
      closePullRequest: (project, number) => rt.pullRequests.close(project, number),
      // merged-copy: when the copy was last brought to what is merged; its Local only folder.
      copyView: (project) => rt.docs.copyView(project),
      who: daemonWho,
    }),
  );
  // Source discovery (spec A.4, ADR 0056): connected sources, scans, proposals and accepts;
  // the daemon's human is the actor and another human's source answers 403 forbidden.
  app.route(
    "/",
    createSourcesRoutes({ discovery: rt.sources, actor: () => ({ humanId: rt.human.id }) }),
  );
  // Audit log export (spec S.9, ADR 0050): `GET /audit/export` streams the install's human's
  // rows and their agents' in pages, as JSON lines or CSV, with the summaries as stored.
  app.route(
    "/",
    createAuditRoutes({ store: rt.store, clock: rt.clock, humanId: () => rt.human.id }),
  );
  // Shared secrets (spec S.13, ADR 0065): the owner proposes, lists and revokes grants of a
  // secret in this install's vault; the value is wrapped here and never in a body.
  app.route("/", createSharedSecretRoutes({ sharedSecrets: rt.sharedSecrets }));
  // The mailbox passwords and cloud voice keys typed in the app (U-054): an allowlist, the
  // value to the vault only.
  app.route(
    "/",
    createSecretStoreRoutes({
      vault: rt.vault,
      clock: rt.clock,
      store: rt.store,
      humanId: rt.human.id,
    }),
  );
  // Cloud runner vault unlock (spec S.12, ADR 0068): the inbox's unlock card has the runner's
  // vault key wrapped to the challenge here, where the OS keyring is; the key never leaves.
  app.route(
    "/",
    createRunnerUnlockRoutes({
      vault: rt.vault,
      clock: rt.clock,
      auditLog: rt.store.auditLog,
      requests: rt.store.humanRequest,
      humanId: () => rt.human.id,
    }),
  );
  // Settings -> Devices (spec R.2): list, start a pairing (code, expiry, the fr:// link of the
  // QR) and revoke at once; the state service's admin token stays in this process.
  app.route("/", createDeviceRoutes({ devices: rt.devices }));
  // The setup assistant (ADR 0092): credentials pasted in the app, checked and stored like
  // `fr setup`; `finish` restarts the daemon when the runtime must pick up a new credential.
  app.route(
    "/",
    createSetupRoutes({
      dirs: rt.dirs,
      vault: rt.vault,
      env: rt.env,
      clock: rt.clock,
      store: rt.store,
      humanId: rt.human.id,
      // w8f-own-devices (W8e-left-25): the person's other device renames nobody in setup.
      humanMadeHere: rt.humanMadeHere,
      // w8f-own-devices-tail (W8e-left-35): a saved name or zone reaches every open window: they
      // read /me again on agent.changed, as after a rename.
      onProfileSaved: async () => {
        const row = await rt.store.agent.get(rt.agent.id);
        rt.events.emit("agent", { id: rt.agent.id, name: row?.name ?? rt.agent.name });
      },
      appVersion: rt.appVersion,
      restarter: rt.restarter,
      ...(rt.fetchImpl ? { fetchImpl: rt.fetchImpl } : {}),
      // U-078: a new key or sign-in ends its refusal and starts the work that waited for it.
      onClaudeCredentialSaved: (kind) => rt.billing.waits.credentialSaved(kind),
      // w8-shared-repo (W8-repo-2): the profile step names the agent, as Settings' rename does.
      agent: {
        name: async () => (await rt.store.agent.get(rt.agent.id))?.name ?? rt.agent.name,
        // w8-carried-tail (W8d-left-15): whether the person (or FORERUNNER_AGENT_NAME) chose it.
        record: async () => {
          const row = await rt.store.agent.get(rt.agent.id);
          return agentNameRecord(
            rt.store,
            { id: rt.agent.id, name: row?.name ?? rt.agent.name },
            rt.env.FORERUNNER_AGENT_NAME,
          );
        },
        rename: async (name, how) => {
          const parsed = RenameAgentBody.safeParse({ name });
          if (!parsed.success)
            throw new ForerunnerError(
              "validation",
              parsed.error.issues[0]?.message ?? "the agent needs a name",
            );
          await renamePrincipal(await rt.store.agent.mustGet(rt.agent.id), parsed.data.name, how);
        },
      },
    }),
  );
  // Settings -> Claude subscription allowance (U-052).
  app.route(
    "/",
    createPlanAllowanceRoutes({
      dirs: rt.dirs,
      env: rt.env,
      vault: rt.vault,
      clock: rt.clock,
      store: rt.store,
      humanId: rt.human.id,
      current: () => rt.billing.planAllowance,
      onChanged: (a) => {
        rt.billing.planAllowance = a;
      },
      onRaised: () => rt.billing.waits.allowanceRaised(),
    }),
  );

  app.get("/me", async (c) => {
    const h = await rt.store.human.mustGet(rt.human.id);
    return c.json({
      id: h.id,
      name: h.name,
      email: h.email,
      timezone: h.timezone,
      defaultAutonomy: h.default_autonomy,
      monthlyCap: money(h.monthly_cap_usd_micro),
      // fixup2 live-early (N6): the budget a new project's session starts with, billing's one
      // constant (the setup assistant's Done step names it; the page keeps no copy).
      sessionCapDefault: {
        usdMicro: defaultSessionCapUsdMicro(),
      },
      // This PC's own device row: what a high-risk confirmation from the desktop app names.
      desktopDeviceId: rt.remote.device?.id ?? null,
      agent: rt.agent,
      // The registry's record wins (a switch by chat, voice or the UI all land there).
      activeProjectId:
        (await rt.commands.activeProject(h.id)) ?? rt.conversation?.getActiveProject(h.id) ?? null,
      provider: rt.provider?.name ?? null,
    });
  });

  app.get("/agents", async (c) => {
    const rows = await rt.store.agent.list(undefined, { limit: 100 });
    return c.json(rows.map(agentView));
  });

  // Settings -> Your agent (U-025): the signed-in human renames their principal agent. Another
  // human's agent is 403 before the body is read; the name is checked by `RenameAgentBody`
  // (trimmed, 1 to 60 characters, no control characters) and against the human's other agents
  // here, case-insensitively (the store's unique index is per owner and exact). The versioned
  // update and its audit row are one write; then the process's own record of the principal
  // (`rt.agent`: `/me`, commit authors, notifications) takes the name and the shells re-read
  // `/me` and `/agents` on `agent.changed`. Rows that name the agent by id (sessions, messages,
  // peers, email) read the name when they are shown, so they follow without a write.
  app.post("/agents/:id/rename", async (c) => {
    const existing = await rt.store.agent.mustGet(c.req.param("id"));
    if (existing.owner_human_id !== rt.human.id)
      return c.json({ ...NOT_YOURS, message: "not your agent" }, 403);
    if (existing.kind !== "principal")
      throw new ForerunnerError(
        "validation",
        `${existing.name} is your ${existing.kind} agent; only your principal agent is renamed here`,
        { details: { agentId: existing.id, kind: existing.kind } },
      );
    const { name } = await parse(c, RenameAgentBody);
    return c.json(agentView(await renamePrincipal(existing, name)));
  });

  /**
   * The rename of the person's principal agent (U-025), shared by Settings' rename and the setup
   * assistant's profile step (w8-shared-repo, W8-repo-2): another of the person's agents with the
   * name refuses it; the update and its audit row are one write; `rt.agent` takes the name.
   */
  // w8-carried-tail (W8d-left-15): `how` is the rename record its audit row keeps: "default" for
  // Forerunner's own follow of the person's name, so a later Save of the name knows the person
  // never chose it; every other rename was chosen and is kept.
  const renamePrincipal = async (
    existing: AgentRow,
    name: string,
    how: "chosen" | "default" = "chosen",
  ): Promise<AgentRow> => {
    if (name === existing.name) return existing;
    const wanted = name.toLowerCase();
    const taken = (await rt.store.agent.forOwner(rt.human.id)).find(
      (a) => a.id !== existing.id && a.name.toLowerCase() === wanted,
    );
    if (taken)
      throw new ForerunnerError(
        "validation",
        `you already have an agent named ${taken.name}; choose another name`,
        { details: { agentId: existing.id, takenBy: taken.id } },
      );
    const renamed = await rt.store.transaction(async (tx) => {
      const after = await tx.agent.update(existing.id, existing.version, {
        name,
        author_human: rt.human.id,
      });
      await tx.auditLog.append({
        tool: AGENT_RENAME_AUDIT_TOOL,
        allowed: true,
        human_id: rt.human.id,
        agent_id: after.id,
        input_summary: redact(`${JSON.stringify(existing.name)} -> ${JSON.stringify(after.name)}`),
        result_summary:
          how === "default"
            ? `version ${after.version}; ${AGENT_NAME_FOLLOWS_MARK}`
            : `version ${after.version}`,
      });
      return after;
    });
    if (renamed.id === rt.agent.id) rt.agent.name = renamed.name;
    rt.events.emit("agent", { id: renamed.id, name: renamed.name });
    return renamed;
  };

  // A project's card with its status sentence (design §2): the sandbox's readiness, the plan
  // from the brief and the folder its files are in.
  const sandboxNow = (): boolean | null => {
    try {
      const r = rt.sandbox.readiness.current();
      return r ? r.state === "ready" : null;
    } catch {
      return null;
    }
  };
  /**
   * fixup-w8g-start-tail (review blocking 1): this install's device, for the readers that say
   * where work the person's other computer kept opens its pull request. A world without the port
   * (the phase 5 harness) reads every such task as kept here, as before.
   */
  const hereNow = (): { deviceId: string | null } | undefined =>
    typeof rt.sessionDeviceId === "function" ? { deviceId: rt.sessionDeviceId() } : undefined;
  /**
   * w8f-words-fake (W8h-od3-taskrunning): `hereNow` with now and the person's zone, for the words
   * of a task a gone computer's session holds ("On your other computer, last seen at 05:06").
   */
  const runHereNow = async () => {
    const here = hereNow();
    if (!here) return undefined;
    const timezone = (await rt.store.human.get(rt.human.id).catch(() => undefined))?.timezone;
    return { ...here, nowMs: rt.clock.now(), timezone };
  };
  /**
   * fixup-w8-feed-tail (W8d-left-9): the ready tasks another Forerunner's fresh line holds, from
   * the status board's last good read (no GitHub call), for Next and the Ready line.
   */
  // w8f-feed-tail (W8g-ghw2-lapsed): while the board's last read could not reach GitHub, a kept
  // same-work or needs-files wait holds too, as the runner holds it (never "Ready").
  // w8h-github-work-rest (W8f-left-2): and what the last good read saw merged, so a task whose
  // same work another Forerunner's merged pull request did says so (never "Ready" for a Start).
  // fixup-w8h-github-work-rest: and the tasks the person redid here, which no merged pull
  // request holds (the board's record, kept across restarts), as the runner reads them.
  const boardNow = (projectId: string) => {
    const s = rt.statusBoard.read(projectId);
    return {
      announced: s.lastRead?.announced ?? [],
      opts: {
        readFailed: !!s.lastReadFailed,
        merged: s.lastRead?.merged ?? [],
        redone: new Set(s.redone ?? []),
        mine: (task: string) => rt.statusBoard.announcerOf(projectId, task),
      },
    };
  };
  const heldByOthersNow = (projectId: string, tasks: readonly TaskRow[]) => {
    const b = boardNow(projectId);
    return heldByOthers(tasks, b.announced, rt.clock.now(), b.opts);
  };
  // w8f-feed-nc (W8e-left-6, -43): why, for the words of Next and the Ready line.
  const heldWhyNow = (projectId: string, tasks: readonly TaskRow[]) => {
    const b = boardNow(projectId);
    return heldByOthersWhy(tasks, b.announced, rt.clock.now(), b.opts);
  };
  /** Where the subscription's allowance is raised (Settings), as the share's wait links it. */
  const ALLOWANCE_TO = "/settings#plan-allowance";
  /** L4-money-209: the person's start (or their session going on) of a project waiting in line. */
  const personStartInLine = (projectId: string) =>
    rt.scheduler
      .pendingStarts(rt.agent.id)
      .find(
        (e) =>
          e.result === "queued" &&
          e.req.projectId === projectId &&
          (startByOf(e.req) === "person" || startByOf(e.req) === "continuation"),
      );
  /** The start under way or in line that goes on with this ended session (its Continue). */
  const continueOf = (sessionId: string) =>
    [rt.scheduler.activeStart(rt.agent.id), ...rt.scheduler.pendingStarts(rt.agent.id)].find(
      (e) => e?.req.continues === sessionId,
    );
  /**
   * d1109-run-visible (V-3): what waits to start for a project, for its status sentence: the
   * person's session kept to go on after its credential wait (the wait's own words), a Start kept
   * for the reset, a person start waiting behind another project's session, a hands-off start
   * the quiet hours hold. Read only (d1109-starts-engine's accessors).
   */
  const startsWaitOf = async (projectId: string): Promise<StartsWait | null> => {
    const now = () => rt.billing.waits.now(projectId).catch(() => null);
    if (await keptContinuationOf(rt.store, projectId)) {
      // l4-cred-screens (L4-creds-16): work only one credential can do here says why it waits.
      const needs = await credentialWaitRow(rt.store, projectId).catch(() => null);
      if (needs?.why)
        return {
          kind: "continuation",
          head: needs.line,
          ...(needs.save ? { save: needs.save } : {}),
        };
      const wait = await now();
      const text = wait?.text ?? "";
      const until = /^Waits (until .+); then your session goes on\.$/.exec(text);
      // l4-cred-screens (L4-creds-18, C6L-5): the share's wait offers Change the allowance here
      // too, as the bar and the row do.
      if (until)
        return {
          kind: "continuation",
          head: `Waiting ${until[1]}`,
          ...(needs?.save?.to === ALLOWANCE_TO ? { save: needs.save } : {}),
        };
      const saved = /^Waits for (.+?): save one in Settings/.exec(text);
      if (saved)
        return { kind: "continuation", head: `Waiting for ${saved[1]}`, save: wait?.save ?? null };
      return { kind: "continuation", head: "Waiting for Claude" };
    }
    if (await keptStartOf(rt.store, projectId)) {
      const wait = await now();
      return { kind: "kept_start", head: wait?.startsAt ?? "Starts once Claude is back" };
    }
    const pending = rt.scheduler.pendingStarts(rt.agent.id);
    const active = rt.scheduler.activeStart(rt.agent.id)?.req.projectId;
    // l4-cred-screens (L4a-left-4, L4-creds-9 part 3): the person's own session going on after
    // its credential wait (by "continuation") waits in line too, and its line says it goes on.
    const inLine = pending.find(
      (e) =>
        e.req.projectId === projectId &&
        (startByOf(e.req) === "person" || startByOf(e.req) === "continuation"),
    );
    if (active && active !== projectId && inLine) {
      const behind = (await rt.store.project.get(active).catch(() => undefined))?.name;
      if (behind)
        return {
          kind: "queued",
          behind,
          ...(startByOf(inLine.req) === "continuation" ? { goesOn: true } : {}),
        };
    }
    const held = pending.some((e) => e.req.projectId === projectId && e.result === "deferred");
    const project = await rt.store.project.get(projectId).catch(() => undefined);
    if (held || (startPendingOf(project) && rt.quietHours.isQuiet(rt.clock.now())))
      return { kind: "held" };
    // w8f-start-money (W8e-left-9): a kept start the month's cap refused at its time, while what
    // is left now is still below its budget (fixup: computed when shown, `missedWordsOf`).
    const missed = await missedWordsOf(project);
    if (missed?.status) return { kind: "missed", head: missed.status };
    return null;
  };
  /**
   * fixup-w8f-start-money (design §5 rule 4): the words of a kept start the month's cap refused,
   * computed now from what is left of the cap now, in the person's zone (`startMissedNow`).
   */
  async function missedWordsOf(
    project: ProjectRow | undefined,
  ): Promise<{ status: string | null; next: string } | null> {
    const missed = startMissedOf(project);
    if (!missed) return null;
    return startMissedNow(missed, {
      leftUsdMicro: await rt.startGate.monthLeftUsdMicro().catch(() => null),
      timezone: (await rt.store.human.get(rt.human.id).catch(() => undefined))?.timezone,
      nowMs: rt.clock.now(),
      // A01 fix-up 2: above zero under a cent "less than $0.01", never "$0.00".
      formatUsd: (usd) => usdWords(usd),
    });
  }
  const projectCardOf = (
    id: string,
    plan?: { state: "drafting" | "pending" | null; error: string | null },
  ) =>
    projectCard(rt.store, id, rt.human.id, {
      sandboxReady: sandboxNow(),
      plan: async (projectId) => {
        if (plan) return plan;
        try {
          const s = await rt.intake.status(projectId);
          // U-078: a plan that waits for a credential says so, with where to save a new one.
          return {
            state: s.state,
            error: s.error,
            wait: s.wait ? { short: s.wait.short, save: s.wait.save } : null,
          };
        } catch {
          return { state: null, error: null };
        }
      },
      folder: (project) => rt.docs.docsDirsFor(project)[0] ?? null,
      repository: (project) => projectRepository(project, rt.config?.githubApiBase),
      inStep: (project) => rt.folderGitHub.view(project),
      // A failed plan's button: Try again while Claude is connected, else Connect Claude.
      hasModel: !!rt.provider,
      // A ready project offers Continue only when the Start dialog would start (later #62).
      stopped: rt.kill.isFrozen({ agentId: rt.agent.id }),
      // W15-67: the ready line names a credential wait now, kept or not (as the Start check).
      credentialWaitNow: (projectId) => rt.billing.waits.now(projectId),
      // R0-16 (U-116): ready tasks past an 80% line wait; the status line and Next say so.
      moneyLine: (projectId) => moneyLineOf(projectId),
      // W8a-left-8: the docs pull requests the last listing offered with Merge (no GitHub call).
      docsWaiting: (projectId) => rt.pullRequests.docsWaiting(projectId),
      // fixup-w8-feed-tail (W8d-left-9): ready tasks another Forerunner's fresh line holds.
      heldByOthers: heldByOthersNow,
      heldWhy: heldWhyNow,
      // OR-07 (d1109-onerepo-link): the repository is also a project not on this computer.
      repositoryElsewhere: (project) => rt.repositoryUse.overviewOf(project),
      // OJ-01 (d1109-onerepo-join): other projects here on the same repository or folder.
      sharesRepositoryWith: (project) => sharesRepositoryWith(rt.joinDeps, project),
      cloud: (projectId) => rt.cloud.view(projectId),
      cloudTasks: async (projectId) => cloudTaskLabels(await rt.cloud.view(projectId)),
      // d1109-run-visible (V-3): what waits to start, said with when.
      startsWait: startsWaitOf,
      // l4-starts-sessions (L4-money-208): the working line in the run indicator's words.
      workingWhat: async (sessionId) =>
        (await rt.running.views()).find((v) => v.sessionId === sessionId && v.state !== "waiting")
          ?.what ?? null,
      // w8h-own-devices-rest: another device's session, from the same entry.
      workingElsewhere: async (sessionId) =>
        (await rt.running.views()).find((v) => v.sessionId === sessionId)?.elsewhere ?? null,
    });
  // Chat says how a project stands in the header's own sentence (ADR 0129).
  if (rt.conversation) rt.conversation.projectCardOf = (id) => projectCardOf(id);
  app.get("/projects", async (c) => {
    const rows = await rt.store.project.active({ limit: 100 });
    return c.json(await Promise.all(rows.map((p) => projectCardOf(p.id))));
  });

  /**
   * W15-36: the New project dialog's create as one change: `project.create` (switch on) in the
   * registry, whose port is this route's own creation, so the change log has one row ("Created
   * the project X and made it the active project.") and its Undo archives the project and puts
   * the previous active project back, from the row alone (after a restart too).
   */
  const createAndSwitch = async (
    body: z.infer<typeof CreateProjectBody>,
  ): Promise<Awaited<ReturnType<typeof createProjectRecord>>> => {
    const turn: CommandTurn = {
      humanId: rt.human.id,
      agentId: rt.agent.id,
      activeProjectId: (await rt.commands.activeProject(rt.human.id)) ?? null,
      sessionId: await conversationSessionId(rt),
      source: "ui",
      wordsUsed: `New project: ${body.name}`,
      deviceId: null,
    };
    let made: Awaited<ReturnType<typeof createProjectRecord>> | null = null;
    // d1109-onerepo-link: the link is checked once for the click (the command's plan asks, the
    // creation goes on with that answer), with the offer's Take it over or Work together.
    let checked: LinkCheck | null = null;
    const check = async (): Promise<LinkCheck> => {
      checked ??= await rt.repositoryUse.check(body.repos ?? [], {
        takeOver: body.takeOver,
        together: body.together,
        withBrief: !!body.brief?.trim(),
      });
      return checked;
    };
    const r = await rt.commands.execute(
      {
        name: "project.create",
        params: { name: body.name, goal: body.goal, repos: body.repos ?? [], switch: true },
      },
      turn,
      {
        ports: {
          repositoryUse: {
            check: async () => {
              await check();
            },
          },
          createProject: async () => {
            made = await createProjectRecord({ ...rt, repositoryUse: { check } }, body);
            return made;
          },
        },
      },
    );
    if (r.status !== "done" || !made) {
      // d1109-onerepo-link: a link another project uses keeps its offer (the details) whether
      // the command's plan or its port refused it.
      if (isLinkRefusalCause(r.details?.cause))
        throw new ForerunnerError("validation", r.reason ?? "", { details: r.details });
      throw new ForerunnerError(
        (r.code as ErrorCode | undefined) ?? "validation",
        r.reason ?? "The project was not created.",
        {
          details: {
            ...(r.reason?.startsWith("There is already a project called")
              ? { cause: "duplicate_name" }
              : {}),
          },
        },
      );
    }
    return made;
  };

  app.post("/projects", async (c) => {
    const body = await parse(c, CreateProjectBody);
    try {
      if (!body.goal.trim()) {
        // W7: the second person's repository is offered to them before a goal is asked for.
        if (body.repos?.length)
          await rt.repositoryUse.check(body.repos, { together: body.together, withBrief: false });
        if (!body.together)
          throw new ForerunnerError(
            "validation",
            "Give a goal or a brief: the agent plans from them.",
          );
        body.goal = `Work on ${body.name} together.`;
      }
      return await createProjectRoute(c, body);
    } catch (e) {
      // d1109-onerepo-link (ADR 0117): the offer of a link another project uses, a URL on another
      // host, or Work together refused: 409 with its cause and the offer's facts (no id is ever
      // shown to the person; the buttons send them back).
      if (isLinkRefusal(e)) {
        const { untrusted: _data, ...details } = e.details;
        return c.json({ code: "conflict", message: e.message, details }, 409);
      }
      throw e;
    }
  });

  const createProjectRoute = async (c: Context, body: z.infer<typeof CreateProjectBody>) => {
    // The same path an accepted source proposal takes, and the chat's `project.create` through
    // its port (create-project.ts, spec A.4, G.5): the row, the brief, and the standard doc
    // set as a pull request on the linked repository or the project's workspace (deferred to
    // the intake's approval with `intake: true`); the creation never fails on the docs.
    // W15-36: `switch: true` (the New project dialog) makes it the active project in the same
    // change: `project.create` in the change log, this creation as its port, one row whose Undo
    // removes it and makes the previous project active again (also after a restart).
    const p = body.switch ? await createAndSwitch(body) : await createProjectRecord(rt, body);
    // PM intake (spec A.2): asked for, the proposal is drafted in the background and lands in
    // the inbox; the card answers now. A failure is recorded on the project (the status route).
    // The card is read first, saying the plan is being drafted, so the draft starts as the
    // answer goes out (as before the status sentence) and not after the card's reads.
    const card = await projectCardOf(
      p.id,
      body.intake === true ? { state: "drafting", error: null } : undefined,
    );
    if (body.intake === true) void rt.intake.enqueue(p.id).catch(() => undefined);
    return c.json(card, 201);
  };

  // PM intake (spec A.2, ADR 0055): one model call on the planning rung, one blocking approval
  // request with the whole proposal; nothing is written until the inbox answers it (the answer
  // route's `syncApprovals` applies it). The project is looked up first so an unknown project
  // is 404 whatever the body.
  app.post("/projects/:id/intake", async (c) => {
    const project = await rt.store.project.mustGet(c.req.param("id"));
    const body = await parse(c, IntakeRequestBody);
    // w8-together (L4i-left-48): Add to it answers at once; the plan is drafted in the
    // background and the project page says "Drafting the plan..." until its card is filed.
    if (body.background === true) {
      const s = await rt.intake.proposeInBackground(
        project.id,
        body.brief !== undefined ? { brief: body.brief } : {},
      );
      rt.events.emit("project", { id: project.id });
      return c.json(intakeStatusView(s), 202);
    }
    const r = await rt.intake.propose(
      project.id,
      body.brief !== undefined ? { brief: body.brief } : {},
    );
    rt.events.emit("project", { id: project.id });
    // w8f-journey (W8e-left-42): the planner left all of the brief out because the project, the
    // other Forerunner or GitHub already holds it: the sentence that says so, no card.
    const view: IntakeProposalView = r.pending
      ? {
          pending: true,
          projectId: r.projectId,
          requestId: r.requestId,
          reused: r.reused,
          summary: r.summary,
          estimateUsdMicro: r.estimateUsdMicro,
          costUsdMicro: r.costUsdMicro,
          docsTarget: r.docsTarget,
        }
      : {
          pending: false,
          projectId: r.projectId,
          nothingNew: r.nothingNew,
          costUsdMicro: r.costUsdMicro,
        };
    return c.json(view, 202);
  });
  const intakeStatusView = (s: Awaited<ReturnType<RuntimeApp["intake"]["status"]>>) =>
    ({
      projectId: s.projectId,
      state: s.state,
      requestId: s.requestId,
      outcome: s.outcome,
      appliedAt: s.appliedAt,
      docs: s.docs,
      error: s.error,
      wait: s.wait,
      // w8f-journey (W8e-left-42): the sentence of `nothing_new`.
      note: s.note ?? null,
      // w8g-journey-tail (W8f-left-42): the person closed that sentence.
      closed: s.closed ?? false,
    }) satisfies IntakeStatusView;
  app.get("/projects/:id/intake", async (c) =>
    c.json(intakeStatusView(await rt.intake.status(c.req.param("id")))),
  );
  // w8g-journey-tail (W8f-left-42): Close on the project page's "Nothing new to plan: ..." line,
  // recorded so it stays closed on every tab and after a restart; the status as it stands now.
  app.post("/projects/:id/intake/close", async (c) => {
    const project = await rt.store.project.mustGet(c.req.param("id"));
    const s = await rt.intake.closeNothingNew(project.id);
    rt.events.emit("project", { id: project.id });
    return c.json(intakeStatusView(s));
  });
  // U-046: the project page's Retry after a failed intake. The draft runs in the background
  // as at creation; the answer is the status at once (`drafting`), which the page follows.
  app.post("/projects/:id/intake/retry", async (c) => {
    const s = await rt.intake.retry(c.req.param("id"));
    rt.events.emit("project", { id: s.projectId });
    return c.json(intakeStatusView(s), 202);
  });
  // L4e-left-1 (l4-github-carried; owner question OQ-L4e-1's default): Try again beside the
  // take-over's line that says its docs pull request could not be opened. The scaffold runs
  // again with its own rules (`retryTakeOverDocs`); answered once it ran.
  app.post("/projects/:id/take-over/retry", async (c) => {
    const project = await rt.store.project.mustGet(c.req.param("id"));
    // w8f-own-devices (W8e-left-29, L4i-left-11): another person's project is 403 before the
    // retry reads its repository or opens anything on GitHub, as the take-out and close routes.
    if (!ownsProject(project, { humanId: rt.human.id, agentId: rt.agent.id }))
      return c.json({ ...NOT_YOURS, message: "not your project" }, 403);
    const answer = await retryTakeOverDocs(
      {
        overviewOf: (p) => rt.repositoryUse.overviewOf(p),
        scaffold: async (p) => rt.docs.scaffoldProject(await rt.store.project.mustGet(p.id)),
        locatorOf: (p) => rt.repositoryUse.locatorOf(p),
        // w8-shared-repo (W8a-left-23): the plan's own docs pull request, opened again unchanged.
        retryIntake: async (p) => {
          const out = await rt.intake.retryDocsPullRequest(p.id);
          if (!out) return null;
          if ("error" in out)
            return { error: out.error, ...("cause" in out ? { cause: out.cause } : {}) };
          return { prUrl: "prUrl" in out ? (out.prUrl ?? null) : null };
        },
        // live-early fixup 2 (W8j-stf-sourcewords): when GitHub's rate limit lifts, in the
        // person's zone.
        timeZone: () => rt.skills.timeZone(),
      },
      project,
    );
    rt.events.emit("project", { id: project.id });
    return c.json(answer);
  });

  app.get("/projects/:id", async (c) => c.json(await projectCardOf(c.req.param("id"))));
  // OJ-05 (d1109-onerepo-join): the Make one project dialog's facts, read only.
  app.get("/projects/:id/join-preview", async (c) => {
    const project = await rt.store.project.mustGet(c.req.param("id"));
    // w8-together (OJ-11): the together form, for a project already here whose repository is
    // another Forerunner's project (GitHub read now; still nothing written).
    if (c.req.query("together") === "1") return c.json(await togetherPreview(rt.joinDeps, project));
    const withIds = (c.req.query("with") ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    return c.json(await joinPreview(rt.joinDeps, project, withIds));
  });
  app.get("/projects/:id/summary", async (c) => {
    // fixup-w8f-start-money: a missed kept start's Next line, computed when shown.
    const project = await rt.store.project.get(c.req.param("id")).catch(() => undefined);
    // W8g-sm2-holdgone: Next never promises a pull request whose kept work is gone.
    if (project) await rt.forgetGoneKeptWork?.(project.id);
    const missed = await missedWordsOf(project);
    return c.json(
      await projectSummary(rt.store, c.req.param("id"), {
        sandboxReady: sandboxNow(),
        heldByOthers: heldByOthersNow,
        heldWhy: heldWhyNow,
        startMissedNext: missed?.next ?? null,
        // fixup-w8g-start-tail: work the person's other computer kept opens at a Start there.
        here: hereNow(),
        // R0-16 (U-116): Next says a ready task waits at an 80% line, as its row does.
        moneyLine: (projectId) => moneyLineOf(projectId),
        cloudTasks: async (projectId) => cloudTaskLabels(await rt.cloud.view(projectId)),
      }),
    );
  });

  // A runnable specialist's per-run limit (registry `max_budget_usd`): a task's cap without a
  // budget of its own (U-042).
  const specialistLimit = (name: string): number | undefined => {
    const d = rt.registry.specialists.get(name);
    return d?.runnable ? Math.round(d.max_budget_usd * 1_000_000) : undefined;
  };
  // --- Tasks (design §3.5, ADR 0102) --------------------------------------------------------
  // Every view carries the status in words (`display`, design §2) and the run order; every
  // change a person makes from the Tasks tab goes through a registry command, so it is in
  // Changes with its Undo, and answers the change log entry with the task.
  // Not known (no check yet, or a runtime without the sandbox, like the phase 5 harness): no
  // task is said to wait for Docker.
  const sandboxReady = (): boolean | null => {
    try {
      const r = rt.sandbox.readiness.current();
      return r ? r.state === "ready" : null;
    } catch {
      return null;
    }
  };
  /**
   * R0-16 (U-116, spec I.5): this month's cap or the project's budget whose 80% line the spend has
   * reached now, with its amount in dollars, for the ready rows; null while both are
   * under theirs, or when it cannot be read (the row then says "Ready", as before).
   */
  const moneyLineOf = async (projectId: string): Promise<TaskDisplayContext["moneyLine"]> => {
    const line = await rt.outerLine?.(projectId).catch(() => null);
    if (!line || line.level === "plan") return null;
    return {
      level: line.level,
      ...(line.capUsdMicro > 0 ? { capUsdMicro: line.capUsdMicro } : {}),
    };
  };
  const projectTaskViews = async (projectId: string): Promise<TaskView[]> => {
    // w8g-start-tail (W8g-sm2-holdgone): a row never promises a pull request whose kept work is
    // gone from this computer.
    await rt.forgetGoneKeptWork?.(projectId);
    const rows = await rt.store.task.forProject(projectId, {}, { limit: 10_000 });
    // Whether a run or review of each goes on here (L-7): what Stop and Cancel stop at once.
    const ctx = {
      // fixup-w8g-start-tail (review blocking 1): work the person's other computer kept for
      // GitHub says so on the row and in the drawer, never "kept on this computer".
      ...(await loadTaskDisplayContext(rt.store, rows, sandboxReady(), hereNow())),
      live: (taskId: string) => rt.kill.hasTask(taskId),
      // R0-16 (U-116): past 80% of this month's cap or the project's budget a ready task waits.
      moneyLine: await moneyLineOf(projectId),
      cloud: cloudTaskLabels(await rt.cloud.view(projectId)),
    };
    // W15-20: what each task cost, its reviews included, as Costs > By task reads the ledger.
    // d1116-budget-all (BA-9): every row of each task now in the project, whatever project the
    // row names (a task Make one project moved keeps its earlier rows on the closed project).
    const booked = new Map(
      (await rt.store.costLedger.byTaskOf(projectId).catch(() => []))
        .filter((b) => b.key !== null && b.entries > 0)
        .map((b) => [b.key as string, bookedMoney(b)]),
    );
    // W8b-left-14: what a task made ready meets now, read once for the project (read-only).
    // W8f-left-6: every world that serves this route wires the port (compose, and the e2e worlds
    // since w8f-journey, W8e-left-49); a runtime without it reads the next Start's words.
    const prepared =
      (await rt.preparedContext?.(projectId).catch(() => undefined)) ?? ({} as PreparedContext);
    // w8i-words-nc (W8h-ct8-explainwaits): each task's own waits, read with its row: a task that
    // waits for one not done runs only once it is (before, the project's words for every row).
    const byId = new Map(rows.map((r) => [r.id, r] as const));
    const readyClauseOf = (t: TaskRow) =>
      preparedExplain({ ...prepared, waitsOn: undoneDependencies(t, byId) });
    // w8g-github-work (W8f-left-4): a ready task another Forerunner's work holds says so in
    // Next's words, from the board's last good read (no GitHub call; a world without a status
    // board holds nothing), with no "it runs at your next Start".
    let held = new Map<string, HeldByOther>();
    try {
      held = heldWhyNow(projectId, rows);
    } catch {
      held = new Map();
    }
    return runOrder(rows).map((t, i) => {
      const base = taskDisplay(t, ctx);
      const why = held.get(t.id);
      const display = why && base.key === "ready" ? heldDisplay(t.title, why, base) : base;
      return taskView(t, specialistLimit, {
        display,
        runOrder: i,
        check: taskCheck(t, ctx.reviews?.get(t.id), ctx.points?.get(t.id)),
        // sk-carried-nc (W8j-mg4-loglines): the amount booked for it, at each entry's own rate.
        ...(booked.has(t.id)
          ? {
              spentUsdMicro: booked.get(t.id)?.usdMicro,
            }
          : {}),
        ...(display.key === "held" ? {} : { readyClause: readyClauseOf(t) }),
      });
    });
  };
  const oneTaskView = async (t: TaskRow): Promise<TaskView> =>
    (await projectTaskViews(t.project_id)).find((v) => v.id === t.id) ??
    taskView(t, specialistLimit);
  /** The task as the screen showed it, or a 409 that says what it is now (design §3.5). */
  const taskAsShown = async (id: string, version: number): Promise<TaskRow> => {
    const task = await rt.store.task.mustGet(id);
    if (task.version !== version) {
      const now = await oneTaskView(task);
      throw new ForerunnerError(
        "version_conflict",
        `This task changed: it is now ${now.display?.label ?? task.status}.`,
        { details: { taskId: task.id, expected: version, actual: task.version, task: now } },
      );
    }
    return task;
  };
  /** A person's change to a task from the app: the registry's command, tapped in the app. */
  const taskCommand = async (
    projectId: string,
    name: string,
    params: Record<string, unknown>,
    words: string,
  ) => {
    const turn = await turnFor({ wordsUsed: words, source: "ui", projectId });
    const r = await rt.commands.execute({ name, params }, turn, {
      confirmation: { kind: "tap", by: { kind: "human", id: rt.human.id } },
    });
    if (r.status !== "done" && r.status !== "partial") {
      throw new ForerunnerError(
        (r.code ?? "validation") as ErrorCode,
        r.reason ?? `the task was not changed (${r.status})`,
        { details: { name } },
      );
    }
    return r;
  };
  /**
   * U-134: what a note says for the whole project is kept as a rule of it (`memory.record`, in
   * Changes with its own Undo), and the answer says so. The note's own change stands without it.
   */
  const keepRuleIn = async <R extends { sentence?: string | null }>(
    projectId: string,
    note: string | undefined,
    r: R,
  ): Promise<R> => {
    const rule = standingRuleIn(note);
    if (!rule) return r;
    try {
      await taskCommand(projectId, "memory.record", { text: rule, project: projectId }, rule);
    } catch (e) {
      logger.warn("a rule in a note was not kept", { projectId, error: errorMessage(e) });
      return r;
    }
    return {
      ...r,
      sentence:
        `${r.sentence ?? ""} "${rule}" is told to every task of this project from now on (Changes has its Undo).`.trim(),
    };
  };
  const changeView = async (
    taskId: string,
    r: { changeLogId?: string | null; undoToken?: string | null; sentence?: string | null },
  ): Promise<TaskTransitionView> => {
    const t = await rt.store.task.mustGet(taskId);
    rt.events.emit("project", { id: t.project_id });
    return {
      ...(await oneTaskView(t)),
      change: r.changeLogId
        ? { changeLogId: r.changeLogId, undoToken: r.undoToken ?? null, sentence: r.sentence ?? "" }
        : null,
    };
  };

  app.get("/projects/:id/tasks", async (c) => {
    const status = c.req.query("status");
    const limit = intQuery(c, "limit", 200, 1000);
    const project = await rt.store.project.mustGet(c.req.param("id"));
    const views = await projectTaskViews(project.id);
    return c.json((status ? views.filter((v) => v.status === status) : views).slice(0, limit));
  });

  // New task (design §3.5): `task.create`, logged with its Undo; "Me" makes a person task.
  app.post("/projects/:id/tasks", async (c) => {
    const body = await parse(c, CreateTaskBody);
    const project = await rt.store.project.mustGet(c.req.param("id"));
    // U-040: a dependency that is no task of the project (a typo) or a cancelled one would
    // keep the task from ever running; it is refused with the names (and the reason in the
    // details), nothing is written.
    await rt.store.task.checkDependencies(project.id, null, body.dependsOn);
    const r = await taskCommand(
      project.id,
      "task.create",
      {
        title: body.title,
        outcome: body.outcome,
        acceptance_criteria: body.acceptanceCriteria,
        ...(body.riskTier !== undefined ? { risk_tier: body.riskTier } : {}),
        priority: body.priority,
        status: body.status,
        depends_on: body.dependsOn,
        ...(body.budgetUsdMicro !== undefined ? { budget_usd_micro: body.budgetUsdMicro } : {}),
        ...(body.specialist !== undefined ? { specialist: body.specialist } : {}),
        ...(body.milestoneId ? { milestone_id: body.milestoneId } : {}),
        project: project.id,
      },
      `New task: ${body.title}`,
    );
    const row = r.changeLogId ? await rt.store.changeLog.get(r.changeLogId) : undefined;
    const taskId = (row?.after as { task_id?: unknown } | undefined)?.task_id;
    if (typeof taskId !== "string") throw new ForerunnerError("internal", "the task was not added");
    // A task only the person can do ("Me: ask me in the Inbox", or a title such as "… with me")
    // is a question card at once (design §3.8), not at the next poll, and no session runs it.
    const added = await rt.store.task.get(taskId);
    if (added && added.status === "ready" && isPersonTask(added)) {
      await rt.syncApprovals();
      rt.events.emit("inbox", {});
    }
    return c.json(await changeView(taskId, r), 201);
  });

  // The task drawer (design §3.5): what it asks, waits for, its runs, review, cards and PR.
  app.get("/tasks/:id", async (c) => {
    const t = await rt.store.task.mustGet(c.req.param("id"));
    const views = await projectTaskViews(t.project_id);
    const view = views.find((v) => v.id === t.id) ?? taskView(t, specialistLimit);
    const detail = await taskDetail(rt.store, view, t, views);
    // skills-agents (SK-32): the skills its next run would get, as the plan card said them (the
    // project's skills read once if they were not since the daemon started; a task with no
    // specialist is the coder's, as the executor runs it).
    let skills: string[] | null = null;
    if (t.project_id && !isPersonTask(t)) {
      await rt.skills.readForPrice(t.project_id);
      const runsAs = canonicalSpecialistName(t.specialist ?? "coder");
      const on = rt.skills.onFor(t.project_id, runsAs);
      // F20: with every skill on for it that was not on when the plan named its list.
      skills = taskSkillsNow(namedSkillsNow(t.skills, t.skills_seen, runsAs, on), on).skills;
    }
    return c.json({ ...detail, skills });
  });

  // ADR 0104: a screenshot the critic's review of the task kept ("Reviewed and tried"), for
  // the drawer. Only a file of the task's own evidence folder, named as its review names it.
  app.get("/tasks/:id/evidence", async (c) => {
    const t = await rt.store.task.mustGet(c.req.param("id"));
    const file = c.req.query("file") ?? "";
    const abs = evidenceFileOf(rt.dirs, t.id, file);
    if (!abs || !existsSync(abs))
      throw new ForerunnerError("not_found", "This screenshot is not kept for this task.");
    const view: TaskEvidenceFileView = {
      file,
      contentType: "image/png",
      base64: readFileSync(abs).toString("base64"),
    };
    return c.json(view);
  });

  // Edit (design §3.5): `task.update`, logged with its Undo.
  app.put("/tasks/:id", async (c) => {
    const body = await parse(c, UpdateTaskBody);
    const task = await taskAsShown(c.req.param("id"), body.version);
    const r = await taskCommand(
      task.project_id,
      "task.update",
      {
        task: task.id,
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.outcome !== undefined ? { outcome: body.outcome } : {}),
        ...(body.acceptanceCriteria !== undefined
          ? { acceptance_criteria: body.acceptanceCriteria }
          : {}),
        ...(body.priority !== undefined ? { priority: body.priority } : {}),
        ...(body.riskTier !== undefined ? { risk_tier: body.riskTier } : {}),
        ...(body.budgetUsdMicro !== undefined ? { budget_usd_micro: body.budgetUsdMicro } : {}),
        ...(body.specialist !== undefined ? { specialist: body.specialist } : {}),
        ...(body.note ? { note: body.note } : {}),
        project: task.project_id,
      },
      body.note ?? `Edit ${task.title}`,
    );
    return c.json(await changeView(task.id, r));
  });

  // The person's actions on a task (design §3.5, ADR 0102): each one a registry command, so it
  // is logged with its Undo. Stop and Cancel on a running task stop its run now (U-039).
  /**
   * w8h-github-work-rest (W8f-left-2, never cut: money): the person's Mark done of a ready task
   * whose same work another Forerunner's pull request did and is merged (the board's last good
   * read, by the runner's rule: `heldWhyNow`). It closes along the workflow's own edges (ready,
   * claimed, in progress, in review, done; nothing observes the steps between), with the reason
   * that names that pull request, so its row reads "Done in bob's merged pull request #7". No
   * session, no run, no cost; Redo brings it back to be done here. Refused (409, in words) for a
   * task that is not held so now.
   *
   * fixup-w8h-github-work-rest (review blocking 2; design §3.5, §5 rule 11): the close is the
   * registry command `task.mark_done` (the same check again, `ports.doneElsewhere`), so it is in
   * Changes as the person's click with one Undo right after it, which puts the task back as it
   * was (still left to the person). Before, it moved the task directly: no line, no Undo, nothing
   * in Changes.
   */
  const markDoneElsewhere = async (task: TaskRow): Promise<TaskTransitionView> => {
    const rows = await rt.store.task.forProject(task.project_id, {}, { limit: 10_000 });
    let why: HeldByOther | undefined;
    try {
      why = heldWhyNow(task.project_id, rows).get(task.id);
    } catch {
      why = undefined;
    }
    if (task.status !== "ready" || why?.why !== "same_work_merged" || why.number === undefined) {
      const now = await oneTaskView(task);
      throw new ForerunnerError(
        "validation",
        `"${task.title}" is ${now.display?.label ?? task.status}: ${ACTION_WORDS.mark_done} is not offered for it.`,
        { details: { taskId: task.id, action: "mark_done", task: now, reason: "not_offered" } },
      );
    }
    const r = await taskCommand(
      task.project_id,
      "task.mark_done",
      { task: task.id, project: task.project_id },
      ACTION_WORDS.mark_done,
    );
    rt.events.emit("inbox", {});
    return changeView(task.id, r);
  };

  app.post("/tasks/:id/action", async (c) => {
    const body = await parse(c, TaskActionBody);
    const task = await taskAsShown(c.req.param("id"), body.version);
    // w8h-github-work-rest (W8f-left-2): Mark done closes a ready task whose same work another
    // Forerunner's merged pull request did (as the row shows it now), with no run and no cost.
    if (body.action === "mark_done") return c.json(await markDoneElsewhere(task));
    const note = body.note ? { note: body.note } : {};
    const ref = { task: task.id, project: task.project_id, ...note };
    const [name, params]: [string, Record<string, unknown>] =
      body.action === "make_ready" || body.action === "try_again"
        ? ["task.transition", { ...ref, to: "ready" }]
        : body.action === "cancel"
          ? ["task.transition", { ...ref, to: "cancelled" }]
          : body.action === "pause" || body.action === "stop"
            ? ["task.pause", ref]
            : body.action === "resume" || body.action === "go_ahead"
              ? ["task.resume", { ...ref, without_answers: body.action === "go_ahead" }]
              : ["task.reopen", ref];
    const offered = ACTION_FROM[body.action];
    if (!offered.includes(task.status)) {
      const now = await oneTaskView(task);
      throw new ForerunnerError(
        "validation",
        `"${task.title}" is ${now.display?.label ?? task.status}: ${ACTION_WORDS[body.action]} is not offered for it.`,
        { details: { taskId: task.id, action: body.action, task: now, reason: "not_offered" } },
      );
    }
    // Changes shows what the person said: their note, else the button they pressed.
    const r = await taskCommand(
      task.project_id,
      name,
      params,
      body.note ?? ACTION_WORDS[body.action],
    );
    // A task being reviewed is stopped too: a cancelled task is never reviewed (phase C).
    if (["claimed", "in_progress", "in_review"].includes(task.status))
      rt.kill.stopTask(task.id, `${ACTION_WORDS[body.action]} by you`);
    // A withdrawn card leaves the Inbox: its count and the header follow.
    rt.events.emit("inbox", {});
    return c.json(await changeView(task.id, await keepRuleIn(task.project_id, body.note, r)));
  });

  // "Take this work out" on a merged task (merged-actions, the owner's decision of 2026-11-02):
  // a branch from main that reverts its merge by the way its pull request was merged, pushed
  // with a pull request that names the tasks built on it; never a push to main. The answer
  // says what happened in one or two sentences.
  // The walk of 2026-12-23: what it would do, for the question before it. Nothing changes.
  app.get("/tasks/:id/take-out", async (c) => {
    const task = await rt.store.task.mustGet(c.req.param("id"));
    const project = await rt.store.project.mustGet(task.project_id);
    if (!ownsProject(project, { humanId: rt.human.id, agentId: rt.agent.id }))
      return c.json({ code: "forbidden", message: "not your project" }, 403);
    const look: TaskTakeOutLook = await rt.takeOut.look(task.id);
    return c.json(look);
  });

  app.post("/tasks/:id/take-out", async (c) => {
    const { byHand } = await parse(c, TaskTakeOutBody);
    const task = await rt.store.task.mustGet(c.req.param("id"));
    const project = await rt.store.project.mustGet(task.project_id);
    if (!ownsProject(project, { humanId: rt.human.id, agentId: rt.agent.id }))
      return c.json({ code: "forbidden", message: "not your project" }, 403);
    // fixup-w8j-quit-wait (the sibling of the Inbox's Take this work out): nothing takes a cut
    // one up again at the next start (the row offers it again), so it is not "a sync with
    // GitHub" whose Quit now says "Forerunner syncs again when it starts".
    // w8j-carried-rest (W8j-rvquit-heldwrites, never cut): Quit waits for it to the end and its
    // closing window says so (`take_out`), with Quit now's "press Take this work out again".
    // Before, it was held with no word (`finishing.holding`) at most 8 s and then cut.
    const kind = !task.pr_url && task.folder_work ? "folder" : "take_out";
    const answer: TaskTakeOutAnswer = await rt.finishing.around(kind, () =>
      rt.takeOut.takeOut(task.id, { byHand: byHand === true }),
    );
    rt.events.emit("project", { id: task.project_id });
    if (answer.state === "conflict" && task.pr_url) rt.events.emit("inbox", {});
    return c.json(answer);
  });

  app.post("/projects/:id/in-step", async (c) => {
    const project = await rt.store.project.mustGet(c.req.param("id"));
    if (!ownsProject(project, { humanId: rt.human.id, agentId: rt.agent.id }))
      return c.json({ code: "forbidden", message: "not your project" }, 403);
    await rt.folderGitHub.round(project.id, { askAgain: true });
    return c.json(await projectCardOf(project.id));
  });

  // W1 (ADR 0127): "Put it back" on a task whose work was taken out: of the project's folder at
  // once, on GitHub by a pull request that reverts the take-out.
  app.post("/tasks/:id/put-back", async (c) => {
    const task = await rt.store.task.mustGet(c.req.param("id"));
    const project = await rt.store.project.mustGet(task.project_id);
    if (!ownsProject(project, { humanId: rt.human.id, agentId: rt.agent.id }))
      return c.json({ code: "forbidden", message: "not your project" }, 403);
    const kind = task.pr_url ? "take_out" : "folder";
    const answer: TaskTakeOutAnswer = await rt.finishing.around(kind, () =>
      rt.takeOut.putBack(task.id),
    );
    rt.events.emit("project", { id: task.project_id });
    return c.json(answer);
  });

  // The plan writer (spec B.6): a plan becomes milestone and task rows shaped by the project's
  // mode; one milestone and a flat task list in small-project mode. The project is looked up
  // first so an unknown project is 404 whatever the body.
  app.post("/projects/:id/plan", async (c) => {
    const project = await rt.store.project.mustGet(c.req.param("id"));
    // l4-chat-depth (L4-chat-204): a project closed by Make one project (or removed) takes no
    // new work: 409 with the joined sentence, nothing written.
    const closed = closedProjectAnswer(project);
    if (closed) return c.json(closed, 409);
    const body = await parse(c, ProjectPlanBody);
    // skills-agents (SK-26, SK-27): a task's planned skills are kept within those on now for its
    // specialist, as an approved plan card's are (the project's skills read once if need be).
    // F20 fixup: when they cannot be read (and none is kept), the lists are stored as written
    // and nothing as seen: "nothing on" would drop every name and let every skill join later.
    const read = await rt.skills.readForPrice(project.id);
    const applied = await applyProjectPlan(
      rt.store,
      project,
      body,
      { humanId: rt.human.id },
      read ? { skillsOn: (specialist) => rt.skills.onFor(project.id, specialist) } : {},
    );
    rt.events.emit("project", { id: project.id });
    const view: PlanProjectView = {
      milestones: applied.milestones.map(milestoneView),
      reusedMilestone: applied.reusedMilestone ? milestoneView(applied.reusedMilestone) : null,
      merged: applied.merged,
      tasks: applied.tasks.map((t) => taskView(t, specialistLimit)),
    };
    return c.json(view, 201);
  });

  // Milestones (spec B.5): the rows with the reason and author of their last change, and a
  // change from the app that records the human's reason with the version check; each change
  // also leaves its history (before -> after, the reason) as one audit row in the same
  // transaction, so a refused change leaves none.
  app.get("/projects/:id/milestones", async (c) => {
    const project = await rt.store.project.mustGet(c.req.param("id"));
    const rows = await rt.store.milestone.forProject(project.id);
    return c.json(rows.map(milestoneView));
  });

  app.post("/milestones/:id", async (c) => {
    const body = await parse(c, ChangeMilestoneBody);
    const patch: Partial<MilestoneRow> = {};
    if (body.name !== undefined) patch.name = body.name;
    if (body.successCriteria !== undefined) patch.success_criteria = body.successCriteria;
    if (body.targetDate !== undefined) patch.target_date = body.targetDate;
    if (body.status !== undefined) patch.status = body.status;
    const m = await rt.store.transaction(async (tx) => {
      const before = await tx.milestone.mustGet(c.req.param("id"));
      const after = await tx.milestone.change(before.id, body.version, patch, body.reason, {
        humanId: rt.human.id,
      });
      await tx.auditLog.append({
        tool: MILESTONE_AUDIT_TOOL,
        allowed: true,
        human_id: rt.human.id,
        agent_id: null,
        input_summary: redact(describeMilestoneChange(before, after)),
        result_summary: redact(`reason: ${after.reason}`),
      });
      const sentence = milestoneChangeSentence(before, after);
      if (sentence)
        // Undone by changing the stage again: the page keeps it, a stage off the plan too.
        await tx.changeLog.record({
          human_id: rt.human.id,
          agent_id: rt.agent.id,
          commands: [{ name: MILESTONE_AUDIT_TOOL, params: { stage: after.id } }],
          scope: "project",
          project_id: after.project_id,
          undo_state: "irreversible",
          source: "ui",
          sentence,
          author_human: rt.human.id,
        });
      return after;
    });
    rt.events.emit("project", { id: m.project_id });
    return c.json(milestoneView(m));
  });

  // A move by the workflow's own words (U-061), for API clients and the e2e worlds; the Tasks
  // tab sends `POST /tasks/:id/action`. The registry's `task.transition`, so the move is in the
  // change log as `ui` with its Undo; a stale version is a 409 that says what the task is now.
  app.post("/tasks/:id/transition", async (c) => {
    const body = await parse(c, TransitionTaskBody);
    const task = await taskAsShown(c.req.param("id"), body.version);
    const r = await taskCommand(
      task.project_id,
      "task.transition",
      {
        task: task.id,
        to: body.to,
        ...(body.reason ? { reason: body.reason } : {}),
        ...(body.note ? { note: body.note } : {}),
        project: task.project_id,
      },
      body.reason ?? body.note ?? `move to ${body.to}`,
    );
    // A person's move stops the task's run if one is going; the session goes on with its
    // other tasks and leaves the task as set (U-039).
    rt.kill.stopTask(task.id, `${body.to} by you${body.reason ? `: ${body.reason}` : ""}`);
    rt.events.emit("inbox", {});
    return c.json(await changeView(task.id, r));
  });

  // What a task waits for (U-040), changed after it was created: the `task.dependencies`
  // command (logged, with its Undo), checked as at creation, plus the task itself and a cycle.
  app.post("/tasks/:id/dependencies", async (c) => {
    const body = await parse(c, SetTaskDependenciesBody);
    const task = await rt.store.task.mustGet(c.req.param("id"));
    // A refused dependency (a cycle, a cancelled task) is named whatever the version.
    await rt.store.task.checkDependencies(task.project_id, task.id, body.dependsOn);
    await taskAsShown(task.id, body.version);
    const r = await taskCommand(
      task.project_id,
      "task.dependencies",
      {
        task: task.id,
        depends_on: body.dependsOn,
        ...(body.reason ? { reason: body.reason } : {}),
        ...(body.note ? { note: body.note } : {}),
        project: task.project_id,
      },
      body.reason ?? body.note ?? "Change what it waits for",
    );
    return c.json(await changeView(task.id, r));
  });

  // What a session started now would plan (U-040): the Start dialog names the tasks that would
  // run, those left out for budget and those waiting on another task.
  /** What is left of the month's cap (the one start check reads it, `start-gate.ts`). */
  const monthLeftUsdMicro = () => rt.startGate.monthLeftUsdMicro();
  /** A session budget above what is left this month is refused in words (design §3.6). */
  const refuseOverMonth = async (budgetUsdMicro: number | undefined) => {
    const why = await rt.startGate.monthRefusal(budgetUsdMicro);
    if (why)
      throw new ForerunnerError("validation", why, {
        details: { cause: "budget_over_month", leftUsdMicro: (await monthLeftUsdMicro()) ?? 0 },
      });
  };
  /**
   * d1109-cred-screens (CS-3): which Claude does the work, as the Start dialog says it, and the
   * stop its "Use API key" acts on (`credential-start.ts`). The figure is the runnable work's
   * estimate, never above the session's work budget.
   */
  const credentialAtStart = async (
    r: Awaited<ReturnType<RuntimeApp["startCheck"]>>,
    projectId: string,
  ) => {
    // w8-l4-leftovers (L4i-left-32): the tasks that wait for the stopped credential while the
    // rest runs on the other one: named in the line, and no figure for them.
    // w8i-fake-drift (W8f-left-38): read only where the line names them: the first choice stopped
    // under "then the other one" (`startCredential`'s `next` branch; elsewhere none waits while
    // others run). The read picks a source for every ready task; before, every open of the Start
    // dialog did, logging "billing source picked" once per ready task.
    const namesWaiting = async (): Promise<boolean> => {
      if (!(rt.billing.pick instanceof RouterTaskBilling) || !rt.billing.waits.waitingTasks)
        return false;
      const first = await rt.billing.pick.firstChoiceStop().catch(() => null);
      if (!first || first.reason === "needs" || !first.stopKey) return false;
      const human = await rt.store.human.get(rt.human.id).catch(() => undefined);
      const policy = credentialPolicyOf((human?.notify_prefs ?? {}) as Record<string, unknown>);
      return policy.rule.whenStopped === "next";
    };
    const waitingTasks: { id: string; title: string }[] =
      rt.billing.waits.waitingTasks && (await namesWaiting())
        ? await rt.billing.waits.waitingTasks(projectId).catch(() => [])
        : [];
    const waitingIds = new Set(waitingTasks.map((t) => t.id));
    const runsHere = waitingIds.size
      ? { ...r, runnable: r.runnable.filter((t) => !waitingIds.has(t.taskId)) }
      : r;
    return startCredential(
      {
        store: rt.store,
        clock: rt.clock,
        humanId: rt.human.id,
        billing: rt.billing.pick instanceof RouterTaskBilling ? rt.billing.pick : null,
        monthLeftUsdMicro,
      },
      projectId,
      // l4-cred-screens (L4-creds-15): the one figure of the waiting work the ask card and the
      // plan card show too (the promise with its followers and review parts, plus what is left
      // of a task a session holds), within the work budget. Before: the runnable tasks alone.
      waitingWorkUsdMicro(
        runsHere,
        await inFlightWork({ store: rt.store, estimates: rt.estimates }, projectId).catch(() => []),
      ),
      // "Use API key" only for a start that runs something and that Stop all does not refuse.
      // fixup-l4-cred-screens (L4-creds-17): under "then the other one", whether the work can
      // run at all now (each ready task's own pick, read only), as the blocked sentence reads it.
      {
        runsWork: runsWork(r),
        stopped: rt.kill.isFrozen({ agentId: rt.agent.id }),
        waitsNow: async () => !!(await rt.billing.waits.now(projectId)),
        waitingTitles: waitingTasks.map((t) => t.title),
      },
    ).catch(() => ({ view: null, offer: null }));
  };
  /**
   * Why a Start now would do nothing (design §3.6; `start-blocked.ts`, the chat says the same).
   * `agentId`'s running session makes a start wait rather than refuse only when it can make
   * this project's tasks ready (`busyHere`, later #38).
   */
  const startBlocked = async (
    r: Awaited<ReturnType<RuntimeApp["startCheck"]>>,
    projectId: string,
    agentId: string,
    /**
     * R-startcred: the Start dialog's check names a credential wait. `POST /sessions` asks for
     * it only through `rt.refusedStart` (a refused credential is refused in words, L4d-left-2);
     * a resting one keeps the person's Start for the reset ("Start at 15:40", S-10).
     */
    opts: {
      credentialWait?: boolean;
      /** fixup-l4-starts-carried: `heldFacts` already read for this check (read once). */
      held?: Awaited<ReturnType<typeof heldFacts>> | null;
    } = {},
  ): Promise<StartCheckView["blocked"]> =>
    // w8-start-money: one reading of the blocker for the dialog, POST /sessions, chat and the
    // phone (`start-gate.ts`).
    rt.startGate.blocked(r, projectId, agentId, {
      ...(opts.credentialWait ? { credentialWait: true } : {}),
      ...(opts.held !== undefined ? { held: opts.held } : {}),
    });

  // ADR 0138: a project's work in Anthropic's cloud.
  app.get("/projects/:id/cloud-check", async (c) => {
    await rt.store.project.mustGet(c.req.param("id"));
    await rt.wakeLimitWaits();
    await refreshEstimates();
    return c.json(await rt.cloud.check(c.req.param("id")));
  });
  app.post("/projects/:id/cloud", async (c) => {
    const id = c.req.param("id");
    await rt.cloud.start(id, (await parse(c, StartCloudBody)).limitUsdMicro);
    return c.json({ work: await rt.cloud.view(id) });
  });
  app.post("/projects/:id/cloud/stop", async (c) => {
    const id = c.req.param("id");
    await rt.cloud.stop(id);
    return c.json({ work: await rt.cloud.view(id) });
  });

  app.post("/projects/:id/cloud/give-up", async (c) => {
    const id = c.req.param("id");
    await rt.cloud.giveUp(id);
    return c.json({ work: await rt.cloud.view(id) });
  });

  app.get("/projects/:id/start-check", async (c) => {
    const budget = intQuery(c, "budgetUsdMicro", 0, Number.MAX_SAFE_INTEGER) ?? 0;
    // L4-money-204: a task paused at a limit the person raised is ready before the check reads
    // it (before, its card was read as "needs your answer" until the scheduler's next tick).
    await rt.wakeLimitWaits();
    // d1116-budget-all (BA-7): a task closed outside a session (the Inbox, chat, the merge
    // watcher) is learned before the Start dialog prices, as the fold after a restart learns it.
    await refreshEstimates();
    // w8f-own-devices (W8e-left-33): lapsed claims back to ready before the dialog's count, as
    // the one start check's refusals read them (a lapsed claim left Start with nothing to run).
    await rt.startGate.lapseClaims();
    // w8h-github-words (W8h-ghw3-dialogstale, never cut): what another Forerunner's work holds
    // is read from GitHub again when the board's last read is older than a few seconds, as the
    // session's start reads it (no model money), so the dialog never promises a run the session
    // then holds.
    const checked = await rt.store.project.get(c.req.param("id")).catch(() => undefined);
    if (checked) await rt.githubFeed.fresh(checked).catch(() => undefined);
    const continues = c.req.query("continues");
    const r = await rt.startCheck(
      c.req.param("id"),
      budget > 0 ? budget : undefined,
      continues ? { continues } : undefined,
    );
    const named = (t: { taskId: string; title: string; estimateUsdMicro: number }) => ({
      taskId: t.taskId,
      title: t.title,
      estimate: money(t.estimateUsdMicro),
    });
    const projectId = c.req.param("id");
    const monthLeftUsd = await monthLeftUsdMicro();
    // w8f-start-money (W8e-left-8): asked without a budget (a start that names none runs with
    // the project's), the sentence that says the month's cap pauses its work there.
    const monthPause =
      budget > 0 ? null : await rt.startGate.monthPause({ agentId: rt.agent.id, projectId });
    // Busy: a Start waits for the running session ("Starts after the current session"), on
    // whichever project it runs; whether that is a reason to wait or to refuse is the blocker's.
    // TR-12: a planning call holds the agent too (R-planningstart), and a Start waits for it:
    // `planning` says so, so the dialog names the plan, not a session.
    const sessionRuns = rt.scheduler.isActive(rt.agent.id);
    const planning = !sessionRuns && rt.scheduler.isHeld(rt.agent.id);
    const busy = sessionRuns || planning;
    // fixup-l4-starts-carried: what holds the tasks that wait on the person, read once for the
    // blocker and the waiting list (each dependency says what holds it).
    const held =
      r.ready === 0 || r.waiting.length > 0
        ? await heldFacts(rt.store, projectId).catch(() => null)
        : null;
    const found = await startBlocked(r, projectId, rt.agent.id, { credentialWait: true, held });
    const credential = await credentialAtStart(r, projectId);
    // CS-3: the project's own session already waits to go on (one wait per project): the dialog
    // says when it goes on by itself, beside its "Use API key".
    const goesOn = credential.view?.runOut?.goesOnLine ?? null;
    // With "Use API key" and "Start at 15:40" offered, the sentence above them says the stop
    // alone ("Nothing can run until 15:40" would not be true; each button says what it does).
    const stoppedLine = credential.view?.runOut?.stoppedLine ?? null;
    const blocked =
      found && goesOn
        ? { ...found, sentence: goesOn }
        : found?.startable && stoppedLine
          ? { ...found, sentence: stoppedLine }
          : found;
    const view: StartCheckView = {
      projectId: r.projectId,
      sessionBudget: money(r.sessionBudgetUsdMicro),
      workBudget: money(r.workBudgetUsdMicro),
      ready: r.ready,
      runnable: r.runnable.map(named),
      // C-45 (polish-screens): what the tasks before each left-out one take; D4: why each is
      // left out of the work that fits, in the daemon's one sentence (`oversize-words.ts`).
      overBudget: overBudgetView(r),
      later: r.later.map(named),
      laterBeyond: r.laterBeyond.map(named),
      blocked,
      busy,
      planning,
      // sk-carried-nc (W8j-mg4-loglines): the amount set less the amount booked this month.
      monthLeft:
        monthLeftUsd === null
          ? null
          : ((await rt.startGate.monthLeftMoney?.().catch(() => null)) ?? money(monthLeftUsd)),
      projectLeft: await rt.startGate.projectLeftMoney(projectId).catch(() => null),
      monthPause,
      waiting: r.waiting.map((w) => ({
        taskId: w.taskId,
        title: w.title,
        waitsOn: w.waitsOn.map((d) => {
          const h = d.status === "needs_human" ? held?.held[d.id] : undefined;
          return {
            taskId: d.id,
            title: d.title,
            status: d.status,
            ...(h ? { held: heldDependency(h) } : {}),
          };
        }),
      })),
      // U-079: the full-review tasks that wait for the Docker sandbox, with the step to take.
      waitingForSandbox: r.waitingForSandbox
        ? {
            state: r.waitingForSandbox.state,
            headline: r.waitingForSandbox.headline,
            step: r.waitingForSandbox.step,
            tasks: r.waitingForSandbox.tasks.map(named),
          }
        : null,
      // D4 (d1109-oversize-start): the task larger than the work budget the session takes after
      // the work that fits, with the warning the Start dialog shows; Start is not refused for it.
      oversized: oversizedView(r),
      credential: credential.view,
      // w8g-start-money (W8g-ghw-B3): kept work a Start opens the pull request of, at no cost.
      pullRequestsWaiting: r.pullRequestsWaiting ?? [],
      // C4b-left-5: a task whose own budget may leave too little for its review.
      // The walk of 2026-12-23: first those whose budget no step fits.
      reviewMayWait: [
        ...(r.tooSmall ?? []).map((t) => ({
          taskId: t.taskId,
          title: t.title,
          line: tooSmallLine(t),
        })),
        ...(r.reviewMayWait ?? []).map((t) => ({
          taskId: t.taskId,
          title: t.title,
          line: reviewMayWaitLine(t.title, {
            usdMicro: t.budgetUsdMicro,
            text: formatUsd(t.budgetUsdMicro),
          }),
        })),
      ],
      // helpers-core (HL-8): a sentence for each specialist of the tasks the session takes
      // that may use helpers here; nothing it prices or refuses changes.
      helpers: await startHelperLines(
        [
          ...r.runnable.map((t) => t.taskId),
          ...(r.oversized ? [r.oversized.taskId] : []),
          ...r.later.map((t) => t.taskId),
        ],
        r.workBudgetUsdMicro,
      ),
    };
    return c.json(view);
  });

  /**
   * HL-8: the Start dialog's helper sentences for the session's tasks, each specialist once;
   * fixup2 of helpers-visible (item G): only for a specialist one of whose tasks here has room
   * for a helper, its run capped by the session's work budget the check read.
   */
  const startHelperLines = async (
    taskIds: readonly string[],
    sessionWorkUsdMicro: number,
  ): Promise<string[]> => {
    const specialists: string[] = [];
    const tasksOf = new Map<string, TaskRow[]>();
    for (const id of taskIds) {
      const task = await rt.store.task.get(id).catch(() => undefined);
      if (!task) continue;
      const specialist = canonicalSpecialistName(task.specialist ?? "coder");
      specialists.push(specialist);
      tasksOf.set(specialist, [...(tasksOf.get(specialist) ?? []), task]);
    }
    const out: string[] = [];
    for (const specialist of specialistsInOrder(specialists)) {
      const line = await rt.helpers
        .lineFor(specialist, tasksOf.get(specialist) ?? [], { sessionWorkUsdMicro })
        .catch(() => null);
      if (line) out.push(line);
    }
    return out;
  };

  app.get("/projects/:id/runs", async (c) => {
    const limit = intQuery(c, "limit", 200, 2000);
    const tasks = await rt.store.task.list({ project_id: c.req.param("id") } as never, {
      limit: 2000,
    });
    const byId = new Map(tasks.map((t) => [t.id, t]));
    const runs = (
      await rt.store.run.list({} as never, {
        orderBy: [{ column: "created_at", direction: "desc" }],
        limit: 5000,
      })
    )
      .filter((r) => r.task_id && byId.has(r.task_id))
      .slice(0, limit);
    const out = [];
    for (const r of runs) {
      const review = r.task_id ? await rt.store.review.latestForTask(r.task_id) : undefined;
      out.push(
        runView(
          r,
          r.task_id ? byId.get(r.task_id) : undefined,
          review ? { id: review.id, verdict: review.verdict } : null,
        ),
      );
    }
    return c.json(out);
  });

  app.get("/sessions", async (c) => {
    const agentId = c.req.query("agentId");
    const projectId = c.req.query("projectId");
    const status = c.req.query("status");
    const rows = await rt.store.session.list(
      {
        ...(agentId ? { agent_id: agentId } : {}),
        ...(projectId ? { project_id: projectId } : {}),
        ...(status ? { status } : {}),
      } as never,
      { orderBy: [{ column: "created_at", direction: "desc" }], limit: 100 },
    );
    const names = new Map<string, string>();
    const out = [];
    const listed = rows.filter((r) => r.summary !== "conversation");
    // d1109-sessions: each session's one figure is the ledger's sum (one query for the page),
    // and a planning call says what became of its plan, never "intake: <name> (completed)".
    const spends = await sessionSpends(
      rt.store,
      listed.map((r) => r.id),
    );
    for (const s of listed) {
      if (!names.has(s.agent_id))
        names.set(s.agent_id, (await rt.store.agent.get(s.agent_id))?.name ?? s.agent_id);
      const spend = spends.get(s.id);
      out.push(
        sessionView(
          s,
          names.get(s.agent_id) ?? s.agent_id,
          [],
          await stillBlocked(rt.store, s.handoff),
          {
            ...(spend ? { spend } : {}),
            ...(isIntakeSession(s) ? { planning: await planningFactsOf(rt.store, s) } : {}),
          },
        ),
      );
    }
    return c.json(out);
  });

  // A project lists its sessions (the owner's decision D2, d1109-sessions, ADR 0116): what each
  // did, spent and how it ended, a page at a time, every word and figure the daemon's.
  app.get("/projects/:id/sessions", async (c) => {
    const limit = intQuery(c, "limit", 20, 50);
    const before = c.req.query("before") ?? null;
    return c.json(
      await projectSessionsView(rt.store, c.req.param("id"), {
        limit,
        before,
        blockedNow: (handoff) => stillBlocked(rt.store, handoff),
        // w8g-own-devices (W8f-left-8): another device's session whose computer is gone.
        here: {
          deviceId: rt.sessionDeviceId(),
          timezone: (await rt.store.human.get(rt.human.id).catch(() => undefined))?.timezone,
          nowMs: rt.clock.now(),
        },
      }),
    );
  });
  // The session page's "Tasks in this session" (d1109-sessions, U-086): what each task did here.
  app.get("/sessions/:id/tasks", async (c) =>
    // w8f-words-fake (W8h-od3-taskrunning): a gone computer's task reads when it was last seen.
    c.json(await sessionTasksView(rt.store, c.req.param("id"), await runHereNow())),
  );

  // The start dialog opens the session it started (U-003): a started run is waited for until its
  // `session.started` (its row exists then), its end, or SESSION_START_WAIT_MS. A run that fails
  // before its session begins (the kill switch, no model credential) answers that error.
  // d1109-starts-engine (S-10, ADR 0118): Cancel on the person's session that waits to go on
  // after its Claude credential (or a Start kept for the reset): nothing starts at the reset; the
  // tasks wait for the next Start.
  app.post("/projects/:id/continuation/cancel", async (c) => {
    const project = await rt.store.project.mustGet(c.req.param("id"));
    const cancelled = await rt.continuations.cancel(project.id);
    // l4-starts-sessions (L4-money-209): else the person's start (or their session going on)
    // that waits in line behind another project's session: dropped, nothing runs for it.
    const inLine = cancelled ? undefined : personStartInLine(project.id);
    const dropped = inLine
      ? !!rt.scheduler.cancelPending(rt.agent.id, "cancelled by you", inLine.id)
      : false;
    const view: ContinuationCancelView = {
      cancelled: cancelled || dropped,
      sentence: cancelled
        ? "Cancelled: nothing goes on by itself; its tasks run at your next Start."
        : dropped
          ? `Cancelled: the session of ${project.name} does not start; its tasks wait for your Start.`
          : "Nothing waits to go on for this project.",
    };
    rt.events.emit("project", { id: project.id });
    return c.json(view);
  });

  /**
   * l4-cred-screens (L4-creds-21, C6L-9): a start refused in words (nothing to run, a refused
   * credential, "Use API key" not offered) answers 400 with code `validation`, as a bad request
   * does; before, the generic mapping answered 409 "conflict" for a refusal that is no conflict.
   */
  app.post("/sessions", async (c) => {
    const body = await parse(c, StartSessionBody);
    // w8f-own-devices (W8e-left-28): the agent is this person's before anything else is read or
    // written (a raised limit's wake, the start check's prelude, a yes for the API key): another
    // person's or an unknown agent id is 403 in words, the same words for both.
    const startAgent = await rt.store.agent.get(body.agentId);
    if (!startAgent || startAgent.owner_human_id !== rt.human.id)
      return c.json({ ...NOT_YOURS, message: NOT_YOUR_AGENT_START }, 403);
    // L4-money-204: a raised limit's paused tasks are ready before the start is checked.
    await rt.wakeLimitWaits();
    body.budgetUsdMicro = startBudgetOf(body) ?? undefined;
    // w8-start-money (L4i-left-1): the one start check's first steps (`start-gate.ts`): Continue
    // goes on with the rest of the earlier session's budget (refused when none is left), and a
    // removed project starts nothing, before any yes for "Use API key" is written.
    {
      const pre = await rt.startGate.prelude({
        agentId: body.agentId,
        projectId: body.projectId,
        budgetUsdMicro: body.budgetUsdMicro,
        continues: body.continues,
      });
      if (pre.projectId) body.projectId = pre.projectId;
      if (pre.budgetUsdMicro !== undefined) body.budgetUsdMicro = pre.budgetUsdMicro;
    }
    // d1109-cred-screens (CS-3): the Start dialog's "Use API key" under "ask" or "wait" with the
    // first choice out: the person's yes for this stop (the ask card's grant, by "start"; an open
    // card closed with its Done line), then their start, or their waiting session goes on now.
    // Refused in words when the facts do not allow it; it never raises a budget. The yes is
    // written only after every refusal (the review of the fix-up: a start refused for nothing to
    // run or for Stop all wrote it first, and the key then served every project's next pick).
    let yesForStop: { sourceId: string; stopKey: string } | null = null;
    const writeYes = async (stop: { sourceId: string; stopKey: string }) => {
      await grantForStart({ store: rt.store, clock: rt.clock, humanId: rt.human.id }, stop, true);
      rt.events.emit("inbox", {});
    };
    if (body.useOtherCredential && body.projectId) {
      // sk-carried-nc (W8j-rvpw-floorpaths): with the amount set, as the Start dialog asks it.
      const check = await rt.startCheck(body.projectId, body.budgetUsdMicro);
      const { offer } = await credentialAtStart(check, body.projectId);
      if (!offer) {
        // Why the dialog offers none: Stop all, nothing to run (its own sentence), or the facts
        // changed since it was opened.
        if (rt.kill.isFrozen({ agentId: rt.agent.id }))
          throw new ForerunnerError("killed", KILL_ACTIVE_START_MESSAGE, {
            details: { cause: "use_other_not_offered" },
          });
        const blocked = await startBlocked(check, body.projectId, body.agentId);
        if (blocked?.kind === "nothing_runnable" && !runsWork(check))
          throw new ForerunnerError("validation", blocked.sentence, {
            details: { blocked, reason: START_REFUSED },
          });
        throw new ForerunnerError(
          "validation",
          "Use API key is not offered for this start now: open Start again to see what it does.",
          { details: { cause: "use_other_not_offered", reason: START_REFUSED } },
        );
      }
      // The money checks come before the yes: a start refused for its budget writes no yes for
      // the stop (before, the yes stood and the key served the next pick, although nothing ran).
      await refuseOverMonth(body.budgetUsdMicro);
      const kept =
        (await keptContinuationOf(rt.store, body.projectId)) ??
        (await keptStartOf(rt.store, body.projectId));
      yesForStop = { sourceId: offer.sourceId, stopKey: offer.stopKey };
      if (kept) {
        await writeYes(yesForStop);
        // The project's own session that waited (or a Start kept for the reset) goes on now, on
        // the key, as the person's start; nothing new is kept.
        const entry = await rt.scheduler.requestStart({
          agentId: kept.entry.agentId,
          projectId: body.projectId,
          trigger: "manual",
          by: "person",
          ...(kept.kept.continues ? { continues: kept.kept.continues } : {}),
          ...(kept.kept.budgetUsdMicro ? { budgetUsdMicro: kept.kept.budgetUsdMicro } : {}),
          ...(kept.kept.note ? { note: kept.kept.note } : {}),
          reason: "your yes in the Start dialog: your API key does the work until the stop ends",
        } as StartRequest);
        if (entry.result === "started" || entry.result === "queued")
          await dropKeptStart(rt.store, body.projectId);
        rt.events.emit("project", { id: body.projectId });
        const view: StartSessionView = { result: entry.result, startId: entry.id, session: null };
        return c.json(view, 202);
      }
    }
    // w8-start-money (L4i-left-1): the one start check's refusals, in this order: a refused
    // credential the work needs (unless the person said yes to the other one), one wait per
    // project, a budget above what is left of the month's cap, nothing a session could run. The
    // phone, chat, Approve and start and Continue on a card ask the same (`start-gate.ts`).
    const passed = await rt.startGate.refusals(
      {
        agentId: body.agentId,
        projectId: body.projectId,
        budgetUsdMicro: body.budgetUsdMicro,
        continues: body.continues,
      },
      yesForStop ? { yesForOther: true } : {},
    );
    // w8f-start-money (W8e-left-8): a start that names no budget (an API caller, which has no
    // earlier screen) is told in its answer when the month's cap pauses its work there.
    const pause = passed.monthPause ? { monthPause: passed.monthPause } : {};
    // S-10 (ADR 0118), "Start at 15:40": the Claude credential the work needs is out (its usage
    // limit) and nothing is kept for the project, so the person's Start is kept for the reset.
    // Not for "Use API key": the person chose the key now.
    if (!yesForStop) {
      const kept = await rt.startGate.keep(passed, body.note ? { note: body.note } : {});
      if (kept) {
        // d1109-cred-screens (CS-3): under "ask before API key", "Start at 15:40" is the
        // person's Wait for this stop: `keepStart` records it before the wait is noted, so no
        // ask card follows their own choice.
        const view: StartSessionView = {
          result: "kept",
          startId: "",
          session: null,
          sentence: kept,
          // fixup-w8f-start-money: a kept start is measured at its time, not paused at the cap.
          ...(passed.monthKept ? { monthPause: passed.monthKept } : {}),
        };
        return c.json(view, 202);
      }
    }
    // l4-starts-sessions (L4-money-209): a start of this project already waits in line behind
    // another project's session: a second press keeps that one start (before, each press queued
    // one more), said in one sentence.
    // Only behind another project's session: starts behind the project's own session keep
    // their order, one after the other (U-043).
    const behindId = rt.scheduler.activeStart(body.agentId)?.req.projectId;
    // The review of 2026-12-23: a Continue is answered so too, whatever is before it: its budget
    // is all that was left of the ended session, so a second one in line had that again.
    const ofProject =
      body.projectId && body.agentId === rt.agent.id && behindId && behindId !== body.projectId
        ? personStartInLine(body.projectId)
        : undefined;
    const already = (body.continues ? continueOf(body.continues) : undefined) ?? ofProject;
    if (already?.result === "started") {
      const row = await sessionOfStart(rt.store, body.agentId, already);
      const view: StartSessionView = {
        result: "started",
        startId: already.id,
        session: row
          ? sessionView(row, (await rt.store.agent.get(row.agent_id))?.name ?? row.agent_id)
          : null,
        ...pause,
      };
      return c.json(view, 202);
    }
    if (already) {
      const projectId = already.req.projectId ?? body.projectId;
      const name =
        (projectId ? await rt.store.project.get(projectId) : undefined)?.name ?? "This project";
      const behind = behindId
        ? (await rt.store.project.get(behindId).catch(() => undefined))?.name
        : undefined;
      const view: StartSessionView = {
        result: "queued",
        startId: already.id,
        session: null,
        ahead: rt.scheduler.waitingAhead(body.agentId, already.id) ?? 0,
        sentence: behind
          ? `A session of ${name} already starts after the session on "${shortTitle(behind, 40)}".`
          : `A session of ${name} already waits to start.`,
        ...pause,
      };
      return c.json(view, 202);
    }
    // "Use API key": every refusal has passed; the yes for this stop, then the start.
    if (yesForStop) await writeYes(yesForStop);
    let begun: () => void = () => undefined;
    const sessionBegun = new Promise<"begun">((resolve) => {
      begun = () => resolve("begun");
    });
    const onSession = (e: { type?: string; agentId?: string }) => {
      if (e.type === "session.started" && e.agentId === body.agentId) begun();
    };
    // Listen before asking: the run can begin before `requestStart` returns.
    rt.events.on("session", onSession);
    const waited = new AbortController();
    try {
      const entry = await rt.scheduler.requestStart({
        agentId: body.agentId,
        projectId: body.projectId,
        trigger: body.trigger,
        // S-1: the person pressed Start (the app, the palette, the phone): it runs inside quiet
        // hours too, and the session's plan says who asked.
        by: "person",
        ...(body.continues ? { continues: body.continues } : {}),
        reason: body.reason ?? "started from the app",
        ...(body.note?.trim() ? { note: body.note.trim() } : {}),
        ...(body.budgetUsdMicro ? { budgetUsdMicro: body.budgetUsdMicro } : {}),
      } as StartRequest);
      let session: StartSessionView["session"] = null;
      if (entry.result === "started") {
        const ended = rt.scheduler.runOutcome(entry.id) ?? new Promise<never>(() => undefined);
        const timedOut = rt.clock.sleep(SESSION_START_WAIT_MS, waited.signal).then(
          () => "timeout" as const,
          () => "timeout" as const,
        );
        const first = await Promise.race([sessionBegun, ended, timedOut]);
        if (typeof first === "object" && !first.ok) throw first.error;
        const row = await sessionOfStart(rt.store, body.agentId, entry);
        if (row) {
          const name = (await rt.store.agent.get(row.agent_id))?.name ?? row.agent_id;
          session = sessionView(row, name);
        }
      }
      // A waiting start says how many wait before it (U-043): they run in order.
      const ahead =
        entry.result === "started" ? undefined : rt.scheduler.waitingAhead(body.agentId, entry.id);
      const view: StartSessionView = {
        result: entry.result,
        startId: entry.id,
        session,
        ...(ahead === undefined ? {} : { ahead }),
        ...pause,
      };
      return c.json(view, 202);
    } catch (e) {
      // Stop all refuses the run before its session begins: a 409 that says what to do (U-077).
      if (e instanceof ForerunnerError && e.code === "killed") {
        throw new ForerunnerError("killed", KILL_ACTIVE_START_MESSAGE, {
          details: { ...(e.details ?? {}), reason: e.message },
        });
      }
      throw e;
    } finally {
      waited.abort();
      rt.events.off("session", onSession);
    }
  });

  app.get("/sessions/:id", async (c) =>
    c.json(await liveSessionView(await rt.store.session.mustGet(c.req.param("id")))),
  );
  /**
   * d1109-run-visible (V-5): what comes next for a session that ended to wait for its Claude
   * credential, in one block with its one button; null for any other session, or once a later
   * session of its project began (that one went on with the work).
   */
  const waitBlockOf = async (s: SessionRow): Promise<SessionView["waitBlock"]> => {
    const handoff = (s.handoff ?? {}) as { stop_reason?: unknown };
    const cut = handoff.stop_reason === INTERRUPTED_STOP_REASON;
    if ((!cut && handoff.stop_reason !== CREDENTIAL_WAIT_STOP) || !s.project_id || !s.ended_at)
      return null;
    const projectId = s.project_id;
    // A removed project, or one that joined another, starts nothing: nothing of it is offered.
    const project = await rt.store.project.get(projectId);
    if (!project || removedProjectRefusal(project)) return null;
    const later = await rt.store.session.forProject(projectId, { limit: 20 });
    if (
      later.some((r) => r.id !== s.id && r.created_at > (s.ended_at ?? "") && !isIntakeSession(r))
    )
      return null;
    // F102 (ADR 0131): a session a crash or a forced close cut goes on from its own page too.
    if (cut) {
      const rest = await interruptedLeft(rt.store, s);
      if (!rest) return null;
      const more = rest.titles.length - 1;
      // Its Continue was pressed and waits behind another project's session: said, not offered.
      if (continueOf(s.id)) {
        const active = rt.scheduler.activeStart(rt.agent.id)?.req.projectId;
        const behind = active
          ? (await rt.store.project.get(active).catch(() => undefined))?.name
          : undefined;
        return {
          state: "goes_on",
          text: `Goes on with "${shortTitle(rest.titles[0] ?? "", 40)}"${more ? ` and ${more} more` : ""} after the session ${behind ? `on "${shortTitle(behind, 40)}"` : "that works now"}.`,
          action: "cancel",
          explain: CANCEL_LINE_EXPLAIN,
          projectId,
          budgetLeft: rest.budgetLeft,
        };
      }
      return {
        state: "stopped",
        text: `Forerunner closed while this ran: "${shortTitle(rest.titles[0] ?? "", 40)}"${more ? ` and ${more} more wait` : " waits"}.`,
        action: "continue",
        explain: `Opens Start with the rest of this session and the ${formatUsd(rest.budgetLeft.usdMicro)} left of its budget.`,
        projectId,
        budgetLeft: rest.budgetLeft,
      };
    }
    const left = runOrder(await rt.store.task.readyTasks(projectId, { limit: 200 }));
    const names = left.length
      ? `"${shortTitle(left[0]?.title ?? "", 40)}"${left.length > 1 ? ` and ${left.length - 1} more` : ""}`
      : null;
    // A01 (SK-hv-2): the figure the session's continuation was kept with (`sessionLeftOf`).
    const budgetLeft = sessionLeftOf(
      s,
      await rt.store.costLedger.sum({ sessionId: s.id }).catch(() => null),
    );
    const wait = await rt.billing.waits.now(projectId).catch(() => null);
    // l4-cred-screens (L4-creds-18, C6L-5): the share's wait offers Change the allowance beside
    // the block's own button, as the bar does (the ask card's Answer comes first while it is open).
    const row = await credentialWaitRow(rt.store, projectId).catch(() => null);
    const allowance =
      row?.save?.to === ALLOWANCE_TO ? { answer: { label: row.save.label, to: row.save.to } } : {};
    // d1109-cred-screens (CS-7): under 'ask' with its card open, the wait's own time and stop
    // (before: "Waiting for Claude, then it goes on with ..."), and Answer opening the card.
    const text = wait?.asking?.plain ?? wait?.text ?? "";
    const until = /until (.+?) \((.+?)\)/.exec(text);
    const continuation = await keptContinuationOf(rt.store, projectId);
    if (continuation?.kept.continues === s.id && names) {
      const head = until ? `Waiting until ${until[1]} (${until[2]})` : "Waiting for Claude";
      return {
        state: "goes_on",
        text: `${head}, then it goes on with ${names}.`,
        action: "cancel",
        explain: CANCEL_WAIT_EXPLAIN,
        projectId,
        budgetLeft,
        ...(wait?.asking ? { answer: { label: "Answer", to: wait.asking.to } } : allowance),
      };
    }
    if ((await keptStartOf(rt.store, projectId)) && names) {
      const at = /^Starts at (.+?) \(/.exec(wait?.startsAt ?? "")?.[1];
      return {
        state: "starts_again",
        text: at ? `Starts again at ${at} with ${names}.` : `Starts again with ${names}.`,
        action: "cancel",
        explain: CANCEL_WAIT_EXPLAIN,
        projectId,
        budgetLeft,
        ...allowance,
      };
    }
    if (!names || budgetLeft.usdMicro <= 0) return null;
    const why = until
      ? `Stopped to wait for ${until[2]} until ${until[1]}`
      : "Stopped to wait for Claude";
    return {
      state: "stopped",
      text: `${why}: ${names} ${left.length > 1 ? "wait" : "waits"}.`,
      action: "continue",
      explain: `Opens Start with the rest of this session and the ${formatUsd(budgetLeft.usdMicro)} left of its budget.`,
      projectId,
      budgetLeft,
      ...allowance,
    };
  };
  /**
   * C5-left-1, CS-6 (d1109-cred-screens): the session page's line of a session that moved to
   * another credential, from its log's first switch and the ledger: under the spend while it
   * works ('On your API key since 14:20 (your subscription's limit): $0.42 so far.'), its
   * result line once it ended ('Your API key took over at 14:20 (...): $0.42 of $0.62.');
   * null for a session that never moved.
   */
  const switchLineOf = async (s: SessionRow, spentUsdMicro: number): Promise<string | null> => {
    const { first } = await sessionSwitches(rt.store, s.id);
    if (!first) return null;
    const onIt = await switchSpend(rt.store, s.id, first);
    const tz = (await rt.store.human.get(rt.human.id).catch(() => undefined))?.timezone;
    const opts = { ...(tz ? { timezone: tz } : {}), nowMs: rt.clock.now() };
    const from = { kind: first.from, reason: first.stop };
    return s.ended_at
      ? resultSwitchLine(
          first.to,
          from,
          first.at,
          usdWords(onIt.usdMicro),
          usdWords(spentUsdMicro),
          opts,
        )
      : sessionSwitchLine(first.to, from, first.at, usdWords(onIt.usdMicro), opts);
  };
  /** The live view's session: the row, the agent's name and the task in flight. */
  const liveSessionView = async (s: SessionRow) => {
    const name = (await rt.store.agent.get(s.agent_id))?.name ?? s.agent_id;
    const current = ["completed", "stopped", "failed", "killed"].includes(s.status)
      ? []
      : (await atWorkNow((types, limit) => rt.store.event.ofTypes(s.id, types, { limit }))).map(
          (t) => ({ id: t.taskId, title: t.title, specialist: t.specialist ?? "" }),
        );
    // L-21: "Ended: 1 task needs you" only while that task still waits on the person.
    // d1109-sessions: its one figure (the ledger's sum, read now), and a planning call's words.
    const spend = (await sessionSpends(rt.store, [s.id])).get(s.id);
    const view = sessionView(s, name, current, await stillBlocked(rt.store, s.handoff), {
      ...(spend ? { spend } : {}),
      ...(isIntakeSession(s) ? { planning: await planningFactsOf(rt.store, s) } : {}),
    });
    const waitBlock = await waitBlockOf(s).catch(() => null);
    // C3-left-8: the stored result's promise follows what is kept now: after Cancel nothing says
    // the session goes on ("Waits until 02:23 (...); then your session goes on." read on), as
    // the Overview's Last result and the Inbox's Update line read it (`resultAfterWait`).
    const summary = await resultAfterWait(
      rt.store,
      s.project_id,
      s.ended_at ?? s.created_at,
      view.summary,
      // fixup-w8g-start-tail: a pull request the person's other computer kept opens there.
      hereNow(),
    ).catch(() => view.summary);
    const switchLine = await switchLineOf(s, view.spent.usdMicro).catch(() => null);
    // w8h-own-devices-rest (W8g-od2-sessionpage, never cut): another device's working session
    // says where it runs (the sentence Stop on it answers, the run bar's open menu too), and one
    // whose computer was not seen within the claim's TTL reads the run bar's words, never
    // "Working". Before, the page read "Working" and "Live" and offered Stop after this task and
    // Stop now for a gone computer's session.
    const away = await elsewhereNow(s).catch(() => null);
    return {
      ...view,
      summary,
      waitBlock,
      switchLine,
      ...(away
        ? {
            elsewhere: {
              state: away.seen.gone ? ("gone" as const) : ("running" as const),
              text: runsElsewhereSentence(s, away.seen, away.clock),
            },
            ...(away.seen.gone ? { statusText: goneComputerStatus(away.seen, away.clock) } : {}),
          }
        : {}),
    };
  };
  /**
   * w8g-own-devices (W8f-left-8): where another device's working session runs and whether its
   * computer was seen within the claim's TTL, with the person's zone and now; null for this
   * device's own sessions and ended ones.
   */
  const elsewhereNow = async (s: SessionRow) => {
    const nowMs = rt.clock.now();
    const seen = await elsewhereOf(rt.store, s, { deviceId: rt.sessionDeviceId(), nowMs });
    if (!seen) return null;
    const timezone = (await rt.store.human.get(rt.human.id).catch(() => undefined))?.timezone;
    return { seen, clock: { timezone, nowMs } };
  };

  /**
   * d1109-selftasks-chat (SC-6): a change line of a session's log names its change log row and
   * whether its Undo works now, read when the log is read (after a restart too); the Undo is
   * POST /changes/:id/undo, as on Changes.
   */
  const withUndo = async (views: EventView[]): Promise<EventView[]> => {
    // l4-chat-carried (L4-selftasks-129): an undone line keeps the undo's own sentence, read from
    // the undo's change log row (`commands[0]` is "undo" with the change's id), once per project.
    const undoRows = new Map<string, Promise<Map<string, string>>>();
    const undoSentence = async (projectId: string | null, changeId: string) => {
      if (!projectId) return undefined;
      let rows = undoRows.get(projectId);
      if (!rows) {
        rows = rt.store.changeLog
          .forProject(projectId, { limit: 500 })
          .then((list) => {
            const out = new Map<string, string>();
            for (const r of list) {
              const step = (r.commands as { name?: unknown; params?: unknown }[] | null)?.[0];
              const of = (step?.params as { change_log_id?: unknown } | undefined)?.change_log_id;
              if (step?.name === "undo" && typeof of === "string" && r.sentence && !out.has(of))
                out.set(of, r.sentence);
            }
            return out;
          })
          .catch(() => new Map<string, string>());
        undoRows.set(projectId, rows);
      }
      return (await rows).get(changeId);
    };
    return Promise.all(
      views.map(async (v) => {
        const id = (v.payload as { changeLogId?: unknown } | null)?.changeLogId;
        if (v.type !== "change" || typeof id !== "string") return v;
        const row = await rt.store.changeLog.get(id).catch(() => undefined);
        if (!row) return v;
        const now = rt.clock.nowIso();
        const open = row.undo_state === "undoable" && (!row.expires_at || row.expires_at > now);
        const blocked = open ? await rt.commands.undoBlocked(row) : null;
        const undone = row.undo_state === "undone";
        const said = undone ? await undoSentence(row.project_id, row.id) : undefined;
        return {
          ...v,
          changeId: row.id,
          undoable: open && !blocked,
          undoBlocked: blocked,
          undone,
          ...(said ? { undoneSentence: said } : {}),
        };
      }),
    );
  };
  app.get("/sessions/:id/events", async (c) => {
    const id = c.req.param("id");
    // fixup live-early (B2): the review costs the session's "Critic review" lines show, so a line
    // that names the same review shows under Details only what is beyond it; read from the log
    // only when a line names a review whose own line is not among the lines read.
    const reviewCostsFor = async (rows: readonly EventRow[], known: Map<string, number>) => {
      for (const [k, v] of reviewCostsOf(rows)) known.set(k, v);
      if (namesUnreadReview(rows, known)) {
        const all = await rt.store.event
          .ofTypes(id, ["critic.review"], { limit: 2000 })
          .catch(() => []);
        for (const [k, v] of reviewCostsOf(all)) known.set(k, v);
      }
      return known;
    };
    const afterSeq = intQuery(c, "afterSeq", 0, Number.MAX_SAFE_INTEGER);
    const accept = c.req.header("accept") ?? "";
    if (!accept.includes("text/event-stream")) {
      const rows = await rt.store.event.list(id, afterSeq, 2000);
      // Lines name their task (design §5): an older line takes it from its task's start line.
      return c.json(await withUndo(eventViews(rows, await reviewCostsFor(rows, new Map()))));
    }
    return streamSSE(c, async (stream) => {
      let seq = afterSeq;
      // The row's steps, spend and status as last sent: a change is one `session.changed` frame
      // (design §4.14), so the page's steps and spend move while a task runs.
      let shown = "";
      /** Where the session runs as last read ("" here, "seen" or "gone" elsewhere). */
      let shownWhere: string | null = null;
      /** The review costs this stream has read (fixup live-early, B2). */
      const reviewed = new Map<string, number>();
      const flush = async () => {
        const rows = await rt.store.event.list(id, seq, 500);
        if (rows.length) await reviewCostsFor(rows, reviewed);
        for (const e of rows) {
          seq = e.seq;
          await stream.writeSSE({
            event: "session.event",
            data: JSON.stringify((await withUndo([eventView(e, reviewed)]))[0]),
            id: String(e.seq),
          });
        }
        const row = await rt.store.session.get(id);
        // The ledger's entries too (d1109-sessions): a booking only the ledger gets (the
        // critic's review) moves the page's spend, which reads the ledger's sum.
        const booked = row ? (await rt.store.costLedger.sum({ sessionId: id })).entries : 0;
        // w8f-words-fake (W8h-od3-stale, never cut): and whether the other computer that runs it
        // was seen within the claim's TTL, so a page left open turns to the gone words ("On your
        // other computer, last seen at 09:05") when that computer goes quiet; before, nothing on
        // the row changed then, and the page kept "Working", "Live" and "it keeps running".
        const away = row ? await elsewhereNow(row).catch(() => null) : null;
        const where = away ? (away.seen.gone ? "gone" : "seen") : "";
        const key = row
          ? `${row.status}:${row.steps}:${row.spent_usd_micro}:${booked}:${where === "gone" ? "gone" : ""}`
          : "";
        // w8f-words-fake fixup (W8h-od3-stale): where it runs changed (the other computer went
        // quiet, or is seen again): the run indicator is read again too, so the run bar of every
        // window says it with the page (on the bench the bar kept 'the writer works on ...' for
        // 30 s), and its project's screens follow (`project.changed`, see `running` in compose).
        if (row && shownWhere !== null && where !== shownWhere) rt.running.poke();
        if (row) shownWhere = where;
        if (row && key !== shown) {
          const first = shown === "";
          shown = key;
          if (!first)
            await stream.writeSSE({
              event: "session.changed",
              data: JSON.stringify(await liveSessionView(row)),
            });
        }
      };
      await flush();
      const listener = () => {
        void flush();
      };
      rt.events.on("session", listener);
      try {
        let ticks = 0;
        await streamUntilClosed(stream, 1000, async () => {
          await flush();
          if (++ticks % 15 === 0)
            await stream.writeSSE({
              event: "heartbeat",
              data: JSON.stringify({ at: rt.clock.nowIso() }),
            });
          const s = await rt.store.session.get(id);
          if (s && ["completed", "stopped", "failed", "killed"].includes(s.status)) {
            await flush();
            return false;
          }
          return true;
        });
      } finally {
        rt.events.off("session", listener);
      }
    });
  });

  // The live view's Stop: end this session's runs and freeze nothing. A kill the person set
  // with Stop all stays in force, here and after a restart (U-032: this was a stop followed by
  // `resume()`, which lifted it). The answer is the session, the shape the live view reads; it
  // was the kill report, which the view refused as a malformed answer.
  // Stop now (design §3.7): the task in flight stops at once and goes back to ready with the
  // reason "Stopped by you"; what it wrote stays in the folder (ADR 0102). A session nothing in
  // this process runs (a ghost a dead daemon left, design §4.10) is ended here: before, Stop on
  // it changed nothing and it held the agent's one session for good.
  // w8g-own-devices (W8f-left-8): what Stop now and Stop after this task answer for another
  // device's session: where it runs while that computer was seen within the claim's TTL, else
  // when it was last seen and what ends its session (never "keeps running").
  const elsewhereStopWords = async (s: SessionRow) => {
    const away = await elsewhereNow(s);
    return runsElsewhereSentence(s, away?.seen ?? null, away?.clock);
  };
  app.post("/sessions/:id/stop", async (c) => {
    const s = await rt.store.session.mustGet(c.req.param("id"));
    // d1109-run-visible: Stop now on the critic's monthly check stops its run (it ends its row).
    if (await rt.running.stopCalibration(s.id))
      return c.json(await liveSessionView(await rt.store.session.mustGet(s.id)));
    const live = rt.kill.activeCount({ sessionId: s.id }) > 0;
    // w8f-own-devices (W8e-left-26): a session another of the person's devices runs (the cloud
    // runner, the other computer) is not a ghost here: it is never ended from this computer, and
    // the answer says where it runs.
    if (
      !live &&
      ["running", "paused", "planned"].includes(s.status) &&
      !sessionOfThisDevice(s, rt.sessionDeviceId())
    )
      throw new ForerunnerError("validation", await elsewhereStopWords(s), {
        details: { reason: "runs_elsewhere" },
      });
    if (live)
      await rt.kill.stop({ sessionId: s.id }, STOP_NOW_REASON, { freeze: false, by: "you" });
    else if (["running", "paused", "planned"].includes(s.status) && !isIntakeSession(s)) {
      await endDeadSession(rt, s, {
        stopReason: "you",
        taskReason: taskReasonForStop("you"),
        summary: (titles) =>
          titles.length
            ? `Stopped by you. ${namesOf(titles)} ${titles.length === 1 ? "is" : "are"} ready again.`
            : "Stopped by you.",
      });
      rt.events.emit("session", {
        type: "session.ended",
        payload: { sessionId: s.id, status: "stopped", stopReason: "you" },
        agentId: s.agent_id,
        projectId: s.project_id,
      });
      if (s.project_id) rt.events.emit("project", { id: s.project_id });
    }
    return c.json(await liveSessionView(await rt.store.session.mustGet(s.id)));
  });

  // Stop after this task (design §3.7, the default stop): the pause port marks the row paused
  // and tells the runner, which finishes the task in flight and starts no other. A session
  // nothing in this process runs is ended at once (it has no task in flight to finish).
  app.post("/sessions/:id/pause", async (c) => {
    const s = await rt.store.session.mustGet(c.req.param("id"));
    const live = rt.kill.activeCount({ sessionId: s.id }) > 0;
    // w8f-own-devices (W8e-left-26): as Stop now, another device's session is left running.
    if (
      !live &&
      ["running", "paused", "planned"].includes(s.status) &&
      !sessionOfThisDevice(s, rt.sessionDeviceId())
    )
      throw new ForerunnerError("validation", await elsewhereStopWords(s), {
        details: { reason: "runs_elsewhere" },
      });
    if (live && s.status === "running") {
      await sessionPausePorts({
        store: rt.store,
        kill: rt.kill,
        agentId: s.agent_id,
        humanId: rt.human.id,
      }).pauseSession?.(s.id, "stop after this task, asked in the app");
      rt.events.emit("session", {
        type: "session.pausing",
        payload: { sessionId: s.id },
        agentId: s.agent_id,
        projectId: s.project_id,
      });
    } else if (
      !live &&
      ["running", "paused", "planned"].includes(s.status) &&
      !isIntakeSession(s)
    ) {
      await endDeadSession(rt, s, {
        stopReason: STOPPED_AFTER_TASK,
        taskReason: taskReasonForStop("you"),
        summary: (titles) =>
          titles.length
            ? `Stopped by you. ${namesOf(titles)} ${titles.length === 1 ? "is" : "are"} ready again.`
            : "Stopped by you.",
      });
      if (s.project_id) rt.events.emit("project", { id: s.project_id });
    }
    return c.json(await liveSessionView(await rt.store.session.mustGet(s.id)));
  });

  // Stop all (the header, the tray, the palette): whatever words the caller sends (the header
  // sends "stop all from the UI", the tray "kill switch from the tray"), this route is the
  // person's Stop all, and the sessions it ends say so (design §4.9), never "killed".
  app.post("/kill", async (c) => {
    const body = await parse(c, KillBody);
    const report = await rt.kill.stop(body.scope, body.reason ?? STOP_ALL_REASON, {
      by: "stop_all",
    });
    // S-10 (ADR 0118): Stop all drops every session kept to go on after its credential wait.
    await rt.continuations.dropAll().catch(() => undefined);
    await rt.cloud.stopAll();
    const killActive = rt.kill.isFrozen({ agentId: rt.agent.id });
    // The sessions it ended go with the request, so Continue where it stopped starts those
    // again after a restart too (later #60).
    const sessions = rt.kill.stoppedSessions();
    writeKillRequest(
      {
        scope: body.scope,
        reason: body.reason ?? STOP_ALL_REASON,
        requestedAt: rt.clock.nowIso(),
        requestedBy: "daemon",
        ...(sessions.length ? { sessions } : {}),
      },
      rt.dirs.runtime,
    );
    rt.events.emit("session", { type: "kill", payload: report });
    return c.json({ killActive, ...report });
  });
  // The desktop shell's Quit (U-018, ADR 0094): stop every run and the processes it started
  // (as the kill switch does, but nothing is written to kill.json, so the next start is not
  // stopped), answer, then end the process the way a SIGTERM does. Exit code 0 means "stopped
  // on purpose" to every shell, so nothing restarts it.
  //
  // w8j-quit-wait (W8i-cm-quitwait): a push to GitHub or a sync with GitHub under way is finished
  // first (`rt.finishing`): the answer says which (`finishing`), `/health` says it in the
  // closing window's words (`closing`), and the process is asked to end once it is done. The
  // desktop shell waits for it, with Quit now in its closing window. Before, the shell ended
  // the daemon 15 s after this answer whatever was in flight, and said nothing.
  //
  // fixup-w8j-quit-wait: an approvals sync under way (an answer in the Inbox) is held too, with
  // no word until it does something with GitHub (`rt.finishing.holding`; at most
  // HELD_AT_MOST_MS once nothing counted runs), so `/health` keeps answering and says "sync"
  // when its Take this work out reaches GitHub. Counted work that begins in the last
  // SHUTDOWN_DELAY_MS is waited for as well. Before, the process was asked to end 100 ms after
  // this answer while the sync ran, and its take-out was cut with no word.
  app.post("/shutdown", async (c) => {
    const onShutdown = opts.onShutdown;
    if (!onShutdown)
      return c.json({ code: "conflict", message: "this daemon cannot be stopped over HTTP" }, 409);
    rt.finishing.beginClosing();
    // w8j-carried-rest (W8j-quit-interrupted): the sessions this Quit stops, read before the
    // stop unregisters their runs. Each writes its end before the process ends (below); before,
    // the process ended 100 ms after the push was through while the session still wrote its end,
    // and the restart said "Interrupted: Forerunner closed while this session ran." of a Quit.
    const quitEnds = quitEndDeps(rt);
    const quitStops = await sessionsQuitStops(quitEnds).catch((e: unknown) => {
      logger.warn("the sessions Quit stops were not read", { error: errorMessage(e) });
      return [];
    });
    const report = await rt.kill.stop("all", QUIT_REASON, { by: "quit" });
    const finishing = rt.finishing.now();
    logger.info("shutdown requested", { ...report, finishing });
    void (async () => {
      do {
        await rt.finishing.settled({ heldAtMostMs: HELD_AT_MOST_MS });
        // Each session Quit stopped writes its end (at most SESSION_END_AT_MOST_MS; one still
        // open then is ended here as stopped by Quit), so the restart says the person quit.
        await endQuitStoppedSessions(quitEnds, quitStops).catch((e: unknown) => {
          logger.warn("the sessions Quit stopped were not ended", { error: errorMessage(e) });
        });
        await new Promise((resolve) => setTimeout(resolve, SHUTDOWN_DELAY_MS));
      } while (rt.finishing.now());
      if (finishing) logger.info("shutdown: what Quit waited for is done", { finishing });
      onShutdown();
    })();
    return c.json({ stopping: true, finishing, ...report }, 202);
  });
  /**
   * What the stop ended: the projects whose sessions Stop all stopped, in this process or (from
   * kill.json) before a restart. The stopped bar's Continue where it stopped starts those again,
   * and no other (later #60).
   */
  const stoppedProjectsNow = async (): Promise<string[]> => {
    const sessionIds = new Set([
      ...rt.kill.stoppedSessions(),
      ...(readKillRequest(rt.dirs.runtime)?.sessions ?? []),
    ]);
    const stoppedProjects: string[] = [];
    for (const id of sessionIds) {
      const s = await rt.store.session.get(id);
      if (!s?.project_id || s.summary === "conversation" || isIntakeSession(s)) continue;
      if (!stoppedProjects.includes(s.project_id)) stoppedProjects.push(s.project_id);
    }
    return stoppedProjects;
  };
  // fixup-w8f-start-money (W8e-left-8; the session lead's decision (b) of 2026-11-30, ADR 0118
  // amended 2026-11-30): what the stopped bar says BEFORE Continue where it stopped. Continue's
  // starts name no budget, so they are not refused above what is left of the month's cap; the
  // bar says, beside the button, that the cap pauses their work there. Read as the bar's
  // Continue reads each project after the resume (`ShellBars.tsx`): a project starts again when
  // nothing but Stop all holds it and it has work to run. A start kept for a credential's reset
  // is not paused at the cap: it is measured when its time comes (`missKeptStart`), and the
  // project's line says so then. Before, the bar said nothing and started a session above what
  // was left (the review of w8f-start-money).
  app.get("/kill", async (c) => {
    const agentId = rt.agent.id;
    const killActive = rt.kill.isFrozen({ agentId });
    const stoppedProjects = killActive ? await stoppedProjectsNow() : [];
    let monthPause: string | null = null;
    for (const projectId of stoppedProjects) {
      const check = await rt.startCheck(projectId).catch(() => null);
      if (!check || !runsWork(check)) continue;
      const found = await rt.startGate
        .blocked(check, projectId, agentId, { credentialWait: true, evenStopped: true })
        .catch(() => null);
      // w8g-start-money (W8f-left-25): Continue keeps this project's start for a credential's
      // reset (TR-2, "Start at 09:30"); it is measured then at its budget, so the bar says when
      // and on what condition it starts (before: nothing, and the reset's missed line told it).
      if (found?.startable && found.startLabel) {
        monthPause = await rt.startGate.monthKeptAt({ agentId, projectId }, found.startLabel);
        if (monthPause) break;
        continue;
      }
      if (found) continue;
      monthPause = await rt.startGate.monthPause({ agentId, projectId });
      if (monthPause) break;
    }
    const view: KillStateView = { killActive, stoppedProjects, monthPause };
    return c.json(view);
  });
  app.post("/kill/resume", async (c) => {
    // What the stop ended, read before the resume forgets it (`stoppedProjectsNow`).
    const stoppedProjects = await stoppedProjectsNow();
    // The request file makes a kill survive a crash; once resumed it must not come back on the
    // next start (U-019). The daemon's kill switch removes it on every resume (`onResume` in
    // compose.ts), so the phone's start lifts it the same way (U-032).
    rt.kill.resume();
    rt.events.emit("session", { type: "kill.resumed", payload: {} });
    return c.json({
      killActive: rt.kill.isFrozen({ agentId: rt.agent.id }),
      ok: true,
      stoppedProjects,
    });
  });

  app.get("/inbox", async (c) => {
    // The inbox is the daemon's human's own; `?humanId=` naming anyone else is refused.
    const humanId = rt.human.id;
    const asked = c.req.query("humanId");
    if (asked !== undefined && asked !== "" && asked !== humanId)
      return c.json({ ...NOT_YOURS, message: "not your inbox" }, 403);
    // The chat's read-back of an answer to a card is the conversation's, never a second card
    // about the first (design §3.8, phase E): left out here and from the counts.
    const requests = (await rt.store.humanRequest.open({ humanId }, { limit: 200 })).filter(
      (r) => !isChatOnlyCard(r),
    );
    // Design §3.8 "Answered": what was answered or withdrawn lately, newest first, so the
    // person sees what they answered and what came of it.
    const answered = (
      await rt.store.humanRequest.list(
        { human_id: humanId, status: ["answered", "withdrawn"] } as never,
        { orderBy: [{ column: "updated_at", direction: "desc" }], limit: INBOX_ANSWERED_KEPT },
      )
    ).filter((r) => !isChatOnlyCard(r));
    const messages = await rt.store.message.inbox(
      { humanId },
      { limit: 200, orderBy: [{ column: "created_at", direction: "desc" }] },
    );
    const names = new Map<string, string>();
    // U-073: every card names its task beside its project; design §3.8: what waits on it now.
    // S-9: an option that prepares work says what pressing it does now.
    const reqViews = await requestViews(rt.store, [...requests, ...answered], rt.preparedContext);
    // U-078, C-68: an open plan card's tasks as this install would run them now (who does each,
    // where it runs and why), so the card says it before the person approves. One chooser batch
    // per request: the credentials and settings are read once, not per task (R-inboxperf).
    // Made on the first plan task, so a poll with no plan card asks nothing of the chooser.
    let batch: ReturnType<RuntimeApp["chooser"]["batch"]> | null = null;
    const chooseFor: ReturnType<RuntimeApp["chooser"]["batch"]> = (input) => {
      batch ??= rt.chooser.batch();
      // l4-cred-screens (L4-creds-26): the plan card's lines name its button (Approve and start).
      return batch({ ...input, on: "plan" });
    };
    // d1116-budget-all (BA-7): an open plan card prices with what the Start dialog learns from.
    // skills-run (SK-10): with the skills on in each plan's project now (no fetch on a poll).
    const openPlans = requests.filter(
      (r) => r.status === "open" && isRecordWithProposal(r.change_card),
    );
    if (openPlans.length) {
      await refreshEstimates();
      const planProjects = new Set(openPlans.map((r) => r.project_id).filter((p) => !!p));
      for (const id of planProjects) await rt.skills.readForPrice(id as string);
    }
    for (const [i, row] of requests.entries()) {
      // The figure each plan task shows is the one the Start dialog shows once it is written
      // (the learned estimate over the plan's guess; the leftovers of wave 7).
      const planProject = row.project_id
        ? await rt.store.project.get(row.project_id).catch(() => undefined)
        : undefined;
      // w8-start-money (L4i-left-61): the project's work budget is read from one start check per
      // plan card (before: two, each pricing every ready task, on every poll of the Inbox).
      let workBudgetRead: Promise<number> | null = null;
      const workBudgetOf = (projectId: string) => {
        workBudgetRead ??= rt.startCheck(projectId).then((r) => r.workBudgetUsdMicro);
        return workBudgetRead;
      };
      const planTasks = await planTaskViews(row, {
        has: (name) => rt.specialists(name) !== undefined,
        forTask: (input) => chooseFor(input),
        // skills-agents (SK-26, SK-32): each task's skills within those on for its specialist
        // (the project's skills were read above, as for the price).
        skillsOn: (projectId, specialist) => rt.skills.onFor(projectId, specialist),
        // W15B-07: who reads web pages, as the credential chooser reads the registry entry.
        readsWeb: (name) => {
          const spec = rt.specialists(name);
          return (
            !!spec &&
            needsOf({
              registryTools: spec.registryTools ?? spec.allowedTools,
              codeCommands: CODE_COMMANDS_DEFAULT,
            }).hard.includes("webRead")
          );
        },
        ...(planProject
          ? {
              agentsAtOnce: sideBySideOf(planProject.settings),
              estimate: {
                project: planProject,
                // W8c-left-1: with the brief's GitHub sections, as the Start dialog prices it.
                of: (t) =>
                  planEstimateUsdMicro(
                    rt.estimates,
                    t as TaskRow,
                    null,
                    rt.githubBriefTokens(planProject.id),
                    // skills-run (SK-10): with the skill listing, as the runner prices it.
                    rt.skills.tokens(t as TaskRow),
                  ),
              },
              // D4 (d1109-oversize-start): the project's session work budget, as the Start
              // dialog's default: a task larger than it is noted under the task.
              workBudget: {
                usdMicro: () => workBudgetOf(planProject.id),
              },
            }
          : {}),
      });
      const view = reqViews[i];
      if (planTasks && view) view.planTasks = planTasks;
      // helpers-core (HL-8): the plan's specialists that may use helpers, as the Start dialog
      // says them once its tasks are written.
      if (planTasks && view) {
        // R-inboxperf: the helper room's billing read goes through this request's chooser batch.
        batch ??= rt.chooser.batch();
        const memo = batch.billing;
        const planHelpers = await planHelperLines(row, {
          has: (name) => rt.specialists(name) !== undefined,
          // fixup2 of helpers-visible (item G): in the project's session work budget, as the
          // Start dialog's default.
          helpersLine: async (specialist, tasks) =>
            rt.helpers.lineFor(specialist, tasks, {
              ...(planProject ? { sessionWorkUsdMicro: await workBudgetOf(planProject.id) } : {}),
              ...(memo ? { billing: memo } : {}),
            }),
          ...(planProject ? { project: planProject } : {}),
        });
        if (planHelpers.length > 0) view.planHelpers = planHelpers;
      }
      // d1109-cred-screens (CS-4): the plan card's foot line, computed when shown.
      if (planTasks && view) {
        // R-inboxperf: through this request's chooser batch, so the vault is asked once.
        batch ??= rt.chooser.batch();
        // l4-cred-screens (L4-creds-15): the plan's work at the one figure of the waiting work
        // (its tasks as each is priced on the card, within the session's work budget), which
        // the ask card and the Start dialog say once its tasks are written.
        const planUsdMicro = planProject
          ? waitingWorkUsdMicro({
              runnable: planTasks.map((t) => ({
                taskId: t.key ?? t.title,
                title: t.title,
                estimateUsdMicro: t.estimateUsdMicro ?? 0,
              })),
              later: [],
              overBudget: [],
              oversized: null,
              workBudgetUsdMicro: await workBudgetOf(planProject.id),
            })
          : undefined;
        view.planCredentialLine = await planCredentialLine(
          {
            store: rt.store,
            clock: rt.clock,
            humanId: rt.human.id,
            billing:
              batch.billing ??
              (rt.billing.pick instanceof RouterTaskBilling ? rt.billing.pick : null),
          },
          planUsdMicro,
          // w8-l4-leftovers (L4i-left-32): the tasks whose runs-on line waits for the stopped
          // first choice (the chooser's kind is the credential it waits for).
          (kind) => {
            const placed = planTasks.filter((t) => t.runsOn);
            const held = placed.filter((t) => t.runsOn?.kind === kind);
            return {
              titles: held.map((t) => t.title),
              usdMicro: held.reduce((n, t) => n + (t.estimateUsdMicro ?? 0), 0),
              all: held.length > 0 && held.length === placed.length,
            };
          },
        ).catch(() => null);
      }
    }
    const msgViews = [];
    for (const m of messages) {
      if (!names.has(m.from_agent_id))
        names.set(
          m.from_agent_id,
          (await rt.store.agent.get(m.from_agent_id))?.name ?? m.from_agent_id,
        );
      // C3-left-8: a session's Update line that promised it goes on says what is true now.
      const body = await resultAfterWait(
        rt.store,
        m.project_id,
        m.created_at,
        m.body,
        hereNow(),
      ).catch(() => m.body);
      // L4-money-207: a restart's Update about an interrupted session offers Continue.
      const action = await crashContinueOf(rt.store, m, {
        projectWorks: async (projectId) =>
          (await rt.store.session.active(rt.agent.id)).some((s) => s.project_id === projectId),
        waitsInLine: (sessionId) => !!continueOf(sessionId),
      }).catch(() => undefined);
      msgViews.push({
        ...messageView({ ...m, body }, names.get(m.from_agent_id) ?? m.from_agent_id),
        ...(action ? { action } : {}),
      });
    }
    return c.json({
      requests: reqViews,
      messages: msgViews,
      blockingCount: requests.filter((r) => r.blocking).length,
      needsYouCount: requests.length,
      mergesWaiting: await mergesWaiting(rt.store, (id) => rt.pullRequests.docsWaiting(id)),
    });
  });

  app.post("/requests/:id/answer", async (c) => {
    const body = await parse(c, AnswerRequestBody);
    // A request addressed to another human (shared Postgres) is not this human's to answer.
    const asked = await rt.store.humanRequest.mustGet(c.req.param("id"));
    if (asked.human_id !== null && asked.human_id !== rt.human.id)
      return c.json({ ...NOT_YOURS, message: "not your request" }, 403);
    // U-034: an answer the card cannot act on (none of its options, for a card whose answer
    // must be one) is refused with the options, 400, and the request stays open; before, it
    // closed the card and the sync recorded `unrecognized_answer`, stranding the task.
    if (asked.status === "open") assertAnswerAccepted(asked, body.answer);
    // The answer, its decision-log entry and, for a shared-secret card (spec S.13, ADR 0065),
    // the grant it moves are one write, as in the state service's answer route.
    const r = await rt.store.transaction(async (tx) => {
      const answered = await tx.humanRequest.answer(
        c.req.param("id"),
        body.version,
        body.answer as never,
        rt.human.id,
      );
      await new DecisionLog(tx).recordAnswer(answered, rt.human.id);
      await applySharedGrantAnswer(tx, answered, rt.human.id, {
        clock: rt.clock,
        installId: rt.remote.device?.id ?? null,
      });
      return answered;
    });
    // An answered extension grant or model watch decision is applied at once.
    await rt.syncApprovals();
    rt.events.emit("inbox", {});
    // Design §3.8: the answer comes back as the card now, with the line of what happens next
    // (the sync above applied it), which the Inbox shows in the card's place.
    const [view] = await requestViews(
      rt.store,
      [await rt.store.humanRequest.mustGet(r.id)],
      rt.preparedContext,
    );
    return c.json(view ?? requestView(r, null));
  });

  // Project settings (mirror, sandbox and other switches); the mirror schedule follows the
  // settings, so enabling the mirror here registers its run and disabling removes it.
  app.put("/projects/:id/settings", async (c) => {
    const body = await parse(c, UpdateProjectSettingsBody);
    const current = await rt.store.project.mustGet(c.req.param("id"));
    // 'sites': "Web pages research may read" goes through `settings.set`, which asks a yes
    // before a change widens what research reads; this route would skip that.
    // w8-own-devices (W8-own-9, D-W8-43): so does every other key `settings.set` or `budget.set`
    // owns (the caps, the highest model, start by itself, the handover's run budget, the status
    // issue's switch): refused in words naming the command, before anything is written.
    // w8f-own-devices (W8e-left-24): and the planning call's budget, the ownership records and
    // the link history, which no command writes through this route (settings-route.ts).
    const refusedKey = settingsBodyRefusal(body.settings, SETTING_SPECS);
    if (refusedKey)
      throw new ForerunnerError("approval_required", refusedKey.message, {
        details: { key: refusedKey.key, command: refusedKey.command },
      });
    let merged: Record<string, unknown> = { ...(current.settings as Record<string, unknown>) };
    for (const [k, v] of Object.entries(body.settings)) {
      const prev = merged[k];
      merged[k] =
        v && typeof v === "object" && !Array.isArray(v) && prev && typeof prev === "object"
          ? { ...(prev as Record<string, unknown>), ...(v as Record<string, unknown>) }
          : v;
    }
    // 'sites': one stored block list. Blocks written here as `browser.blockedDomains` are taken
    // into "Web pages research may read"'s never list in the same write, with an audit row, so
    // every block in force is enforced by the reader and the agent browser and shown on the row.
    const moved = moveLegacyBlocks(merged);
    if (moved) merged = moved.settings;
    const updated = await rt.store.project.update(current.id, body.version, {
      settings: merged as never,
    });
    if (moved?.moved.length)
      await rt.store.auditLog.append({
        tool: "project.settings",
        allowed: true,
        denied_reason: null,
        agent_id: rt.agent.id,
        human_id: rt.human.id,
        input_summary: JSON.stringify({ projectId: current.id, blockedDomains: moved.moved }),
        result_summary: `browser.blockedDomains taken into web_access.never: ${moved.moved.join(", ")}`,
        cost_usd_micro: 0,
        occurred_at: rt.clock.nowIso(),
        author_agent: rt.agent.id,
      });
    const mirrors = await rt.refreshMirrorSchedules();
    // The handover schedule follows `settings.handover` the same way (ADR 0060).
    const jobs = await rt.jobs.refreshSchedules();
    rt.events.emit("project", { id: updated.id });
    return c.json({
      id: updated.id,
      version: updated.version,
      settings: updated.settings,
      mirrorScheduled: mirrors.includes(updated.id),
      handoverScheduled: jobs.handover.includes(updated.id),
    });
  });

  // A manual run answers at once: the run's counts, or 202 with the approval request the
  // mirror filed (the run goes on in the background and finishes once the inbox answers it).
  app.post("/projects/:id/mirror/sync", async (c) => {
    const body = await parse(c, MirrorSyncBody);
    const r = await rt.mirrorSync(c.req.param("id"), { full: body.full === true });
    if (r.state === "pending") {
      const view: MirrorSyncPendingView = {
        pending: true,
        projectId: r.projectId,
        requestId: r.requestId,
      };
      return c.json(view, 202);
    }
    return c.json(r.result satisfies MirrorRunView);
  });

  // w8-github-feed (W8-feed-1): the 'On GitHub' block, from the last read of GitHub (no GitHub
  // call here); the project counts as shown, so the feed reads it again within about a minute.
  app.get("/projects/:id/github", async (c) => {
    const project = await rt.store.project.mustGet(c.req.param("id"));
    return c.json((await rt.githubFeed.view(project)) satisfies OnGitHubView);
  });

  app.get("/projects/:id/peers", async (c) => {
    const projectId = c.req.param("id");
    await rt.store.project.mustGet(projectId);
    const peerIds = await defaultPeers(rt.store)(rt.agent.id, projectId);
    const feed = await buildPeerFeed({
      store: rt.store,
      clock: rt.clock,
      agentId: rt.agent.id,
      projectId,
      peerIds,
      schemaSync: rt.schemaSync,
    });
    return c.json(feed satisfies PeerFeedView);
  });

  app.get("/projects/:id/timeline", async (c) => {
    // ADR 0129 (W3b): the one list Chat and the agents read too (`timeline/timeline.ts`).
    const project = await rt.store.project.mustGet(c.req.param("id"));
    const here = await runHereNow();
    const [story, spent] = await Promise.all([
      projectTimeline({
        store: rt.store,
        project,
        nowMs: rt.clock.now(),
        humanId: rt.human.id,
        timeZone: (await rt.store.human.get(rt.human.id))?.timezone ?? null,
        ...(here ? { here } : {}),
        waits: { sandboxReady: sandboxReady(), moneyLine: await moneyLineOf(project.id) },
        docsDirs: rt.docs.docsDirsFor(project),
      }),
      rt.store.costLedger.sum({ projectId: project.id }),
    ]);
    const view: ProjectTimelineView = { ...story, spentUsdMicro: spent.usd_micro };
    return c.json(view);
  });

  app.get("/projects/:id/decisions", async (c) => {
    // Design §3.4: plain question and answer pairs with who and when, the approved plan and
    // the decision records in the project's folder (`daemon/decision-views.ts`).
    const project = await rt.store.project.mustGet(c.req.param("id"));
    const views: DecisionView[] = await decisionViews(
      rt.store,
      project,
      rt.docs.docsDirsFor(project),
    );
    return c.json(views);
  });

  app.post("/messages/:id/read", async (c) => {
    // Receipts come from the addressee only (spec F.2): the human the message names, or the
    // owner of the agent it names. An addressee the store cannot resolve is nobody's.
    const existing = await rt.store.message.mustGet(c.req.param("id"));
    const addressee =
      existing.to_human_id ??
      (existing.to_agent_id
        ? ((await rt.store.agent.get(existing.to_agent_id))?.owner_human_id ?? "")
        : null);
    if (addressee !== null && addressee !== rt.human.id)
      return c.json({ ...NOT_YOURS, message: "only the addressee marks a message read" }, 403);
    const m = await rt.store.message.markRead(existing.id);
    rt.events.emit("inbox", {});
    return c.json(messageView(m, ""));
  });

  // The conversation is the signed-in human's (spec O.9: a line said to this daemon speaks for
  // its human's agent and may stop or reach that agent's live session, never another human's);
  // a body naming another human is refused before anything is parsed, as `/inbox` refuses.
  const notYourConversation = (c: Context, humanId: string) =>
    humanId === rt.human.id
      ? null
      : c.json({ ...NOT_YOURS, message: "not your conversation" }, 403);

  // U-047: the daemon composes the conversation agent with or without a model, so a line
  // reaches the command parser first ("add a task: …" needs no model) and only a line the model
  // must answer is told the key is missing (the agent's own reply). The refusal below is for a
  // composition with no conversation at all, and names the setup assistant, never `fr setup`.
  /**
   * What a chat turn changed, said to the screens as `POST /commands/execute` says it (W15-29):
   * each change's project (its change log row) is `project.changed`, a card waiting for a yes is
   * `inbox.changed`. Before, a site rule changed in Talk reached the Overview only on a reload.
   * A card the turn answered (a yes, a no, or a Yes refused because what it named changed) is
   * told by the executor's close (`onClosed` in compose, l4-selftasks-carried L4f-left-1), as
   * every other route's answer is.
   */
  const heardChat = async (
    r: Awaited<ReturnType<NonNullable<RuntimeApp["conversation"]>["chat"]>>,
  ) => {
    const projects = new Set<string>();
    for (const a of r.actions) {
      const row = a.id ? await rt.store.changeLog.get(a.id).catch(() => undefined) : undefined;
      if (row?.project_id) projects.add(row.project_id);
    }
    for (const id of projects) rt.events.emit("project", { id });
    if (r.pendingConfirmation) rt.events.emit("inbox", {});
  };

  app.post("/chat", async (c) => {
    const body = await parse(c, ChatRequestBody);
    const refused = notYourConversation(c, body.humanId);
    if (refused) return refused;
    // fixup-w8f-own-devices-tail (W8e-left-38): a line about a project this computer does not
    // have answers 404 NO_SUCH_PROJECT (before: 500 "FOREIGN KEY constraint failed").
    if (body.projectId) await rt.store.project.mustGet(body.projectId);
    if (!rt.conversation) throw new ForerunnerError("provider_auth", NO_MODEL_CREDENTIAL);
    const r = await rt.conversation.chat({
      humanId: body.humanId,
      agentId: body.agentId,
      projectId: body.projectId,
      ...(body.projectTab ? { projectTab: true } : {}),
      text: body.text,
      source: body.source,
      ...(body.oneOff ? { oneOffSwitch: true } : {}),
      // l4-cred-screens (L4-creds-19): the held turn the one-off press answers in its place.
      ...(body.oneOff && body.heldTurn ? { heldTurn: body.heldTurn } : {}),
      ...(body.card ? { card: body.card } : {}),
      ...(body.shown !== undefined ? { shown: body.shown } : {}),
    });
    await heardChat(r);
    return c.json(chatReplyView(r));
  });

  app.post("/chat/stream", async (c) => {
    const body = await parse(c, ChatRequestBody);
    const refused = notYourConversation(c, body.humanId);
    if (refused) return refused;
    // fixup-w8f-own-devices-tail (W8e-left-38): as POST /chat, before the stream opens.
    if (body.projectId) await rt.store.project.mustGet(body.projectId);
    if (!rt.conversation) throw new ForerunnerError("provider_auth", NO_MODEL_CREDENTIAL);
    const conv = rt.conversation;
    return streamSSE(c, async (stream) => {
      // d1109-chat-depth: a dropped stream (a reload, a closed Talk panel) never stops the turn:
      // its frames go nowhere and the reply is stored as always. A write to a closed stream is
      // dropped, never thrown into the turn.
      const send = (event: string, data: unknown) =>
        void stream.writeSSE({ event, data: JSON.stringify(data) }).catch(() => undefined);
      let r: Awaited<ReturnType<typeof conv.chat>>;
      try {
        r = await conv.chat({
          humanId: body.humanId,
          agentId: body.agentId,
          projectId: body.projectId,
          ...(body.projectTab ? { projectTab: true } : {}),
          text: body.text,
          source: body.source,
          ...(body.oneOff ? { oneOffSwitch: true } : {}),
          ...(body.oneOff && body.heldTurn ? { heldTurn: body.heldTurn } : {}),
          ...(body.card ? { card: body.card } : {}),
          ...(body.shown !== undefined ? { shown: body.shown } : {}),
          // The turn's id first (for Stop), then what it is doing at each step, then the tokens.
          onTurn: (t) => send("turn", t satisfies ChatTurnFrame),
          onStep: (text, o) =>
            send("step", {
              text,
              at: rt.clock.nowIso(),
              ...(o?.reset ? { reset: true } : {}),
            } satisfies ChatStepFrame),
          onToken: (t) => send("token", { text: t }),
        });
      } catch (e) {
        const code = e instanceof ForerunnerError ? e.code : "internal";
        await stream
          .writeSSE({
            event: "error",
            data: JSON.stringify({ code, message: errorMessage(e) }),
          })
          .catch(() => undefined);
        return;
      }
      await heardChat(r);
      await stream
        .writeSSE({ event: "reply", data: JSON.stringify(chatReplyView(r)) })
        .catch(() => undefined);
    });
  });

  /**
   * Stop (d1109-chat-depth; the owner's words: "knowing that this will take more time to reply"):
   * the turn's runs end as killed, the late usage is booked, the changes it made stay with their
   * Undo, and its reply keeps its complete sentences and says what it cost. The turn's own human
   * only (another's 403); a turn that ended answers {stopped: false}.
   */
  const turnOf = async (c: Context) => {
    const id = c.req.param("id") ?? "";
    const body = (await c.req.json().catch(() => ({}))) as { humanId?: unknown };
    const asker = typeof body.humanId === "string" ? body.humanId : rt.human.id;
    const entry = rt.conversation?.turnsOf().get(id);
    // The asker must be this daemon's human, and the turn theirs.
    const refused =
      notYourConversation(c, asker) ??
      (entry && entry.humanId !== asker
        ? c.json({ ...NOT_YOURS, message: "not your conversation" }, 403)
        : null);
    return { id, entry, refused };
  };
  app.post("/chat/turns/:id/stop", async (c) => {
    const { id, entry, refused } = await turnOf(c);
    if (refused) return refused;
    if (!entry) return c.json({ stopped: false } satisfies ChatStopView);
    return c.json({ stopped: rt.conversation?.turnsOf().stop(id) ?? false } satisfies ChatStopView);
  });
  /** Answer now: the next call finishes the answer with what it has. */
  app.post("/chat/turns/:id/answer-now", async (c) => {
    const { id, entry, refused } = await turnOf(c);
    if (refused) return refused;
    const done = entry?.answerNow?.() ?? false;
    // Said at once: the call that runs now may take some seconds to end.
    if (done) rt.conversation?.turnsOf().step(id, WRAP_UP_STEP);
    return c.json({ done } satisfies ChatAnswerNowView);
  });

  // One conversation per project (design §3.9): the Chat tab and Talk read the same turns from
  // here, so a reload, a restart and either surface show the same lines, Yes/No card included.
  const conversationView = async (
    projectId: string | null,
    limit: number,
  ): Promise<ConversationView> => {
    const sessionId = await conversationSessionId(rt);
    const turns = await readTranscript(rt.store, sessionId, projectId, { limit });
    // d1109-chat-depth: the turn being answered now, and when this daemon started (a line older
    // than that without a reply was cut off by a restart).
    const chatTurns = rt.conversation?.turnsOf() ?? null;
    const inFlight = chatTurns?.inFlight(projectId) ?? null;
    // The change still waiting for a yes: the newest read-back whose card the registry holds.
    const askedAt = turns.findLastIndex((t) => t.reply?.pendingId);
    // Several changes of one line wait one after the other: one answered in the Inbox makes way.
    const asked = turns[askedAt]?.reply;
    const lastAsked =
      [asked?.pendingId, ...(asked?.nextPending ?? [])].find(
        (id) => id && rt.commands.pendingCard(id),
      ) ?? null;
    const live = lastAsked ? rt.commands.pendingCard(lastAsked) : null;
    // What became of each read-back: its request row says whether it was answered and how
    // (`cardFate`: an Inbox "no" is a no, a yes the registry refused is still your yes).
    const cardStates = new Map<string, "waiting" | "yes" | "no" | "expired">();
    for (const t of turns) {
      const id = t.reply?.pendingId;
      if (!id || cardStates.has(id)) continue;
      const row = await rt.store.humanRequest.get(id);
      cardStates.set(id, cardFate(row, !!live && id === lastAsked).state);
    }
    const undoable = new Map<string, boolean>();
    // The session a chat start began (phase E: its change log's `after.session_id`, known
    // once the start waited for its run), so the turn links it.
    const startedSession = new Map<string, string>();
    // ADR 0129: the messages to agents sent from this conversation, by their change; `only`: the
    // change was the message and nothing else.
    const sentMessage = new Map<string, { id: string; only: boolean }>();
    for (const t of turns)
      for (const a of t.reply?.actions ?? t.did ?? [])
        if (a.id && !undoable.has(a.id)) {
          const row = await rt.store.changeLog.get(a.id);
          undoable.set(a.id, row?.undo_state === "undoable");
          const after = row?.after;
          const session =
            after && typeof after === "object" && !Array.isArray(after)
              ? (after as { session_id?: unknown }).session_id
              : undefined;
          if (typeof session === "string" && session) startedSession.set(a.id, session);
          const sent = messageOf(after);
          if (sent) sentMessage.set(a.id, sent);
        }
    const messages = await agentMessages(
      rt.store,
      projectId
        ? { projectId, humanId: rt.human.id }
        : { ids: [...sentMessage.values()].map((m) => m.id) },
    );
    // A message the agent has read cannot be taken back, so it offers no Undo.
    const read = new Set(messages.filter((m) => m.readAt).map((m) => m.id));
    for (const [change, m] of sentMessage)
      if (m.only && read.has(m.id)) undoable.set(change, false);
    const actionViews = (actions: readonly TranscriptAction[]) =>
      actions.map((a) => ({
        kind: a.kind,
        sentence: a.summary,
        changeId: a.id ?? null,
        canUndo: !!a.id && a.kind !== "undo" && undoable.get(a.id) === true,
        sessionId: (a.id ? startedSession.get(a.id) : undefined) ?? null,
      }));
    return {
      projectId,
      turns: turns.map((t, i) => {
        const r = t.reply;
        const newest = i === turns.length - 1;
        const answeringNow = inFlight?.turnId === t.transcriptId;
        // The reply's text ends with the read-back the card shows: it is shown once, there.
        const above =
          r?.readback && r.text.endsWith(r.readback)
            ? r.text.slice(0, -r.readback.length).trim()
            : (r?.text ?? "");
        // "Not done yet:" went with the person's yes; the reply to that yes says what was done.
        const lead = NOT_DONE_LEAD.trim();
        const text =
          r?.pendingId && cardStates.get(r.pendingId) === "yes" && above.endsWith(lead)
            ? above.slice(0, -lead.length).trim()
            : above;
        return {
          id: t.transcriptId,
          at: t.at,
          said: t.human.text,
          source: t.human.source,
          reply: r
            ? {
                text,
                actions: actionViews(r.actions),
                question: r.question,
                notice: r.notice,
                readback: r.readback ?? (r.pendingId ? text : null),
                // One place has Yes and No: the newest it was asked in (it is asked again when the
                // person says yes after something else was said).
                waiting: !!live && i === askedAt,
                card: r.pendingId ? (cardStates.get(r.pendingId) ?? "expired") : null,
                // d1109-chat-recall: the records the reply rests on, as its row keeps them.
                ...(r.sources.length ? { sources: r.sources } : {}),
                footer: r.footer ?? null,
                // C5-left-3: the newest hold reply's "Use API key" (an older one's question
                // has moved on: a press would answer it out of turn).
                oneOff: newest && r.oneOff ? r.oneOff : null,
                // w8f-chat-tail: where the reply points in the app, as its row keeps it.
                link: r.link ?? null,
              }
            : null,
          // A line with no reply that is not being answered: Forerunner closed before answering
          // it (older than this daemon's start), or its answer failed while it ran.
          ...(!r && !answeringNow && chatTurns
            ? t.at < chatTurns.startedAt
              ? { interrupted: true }
              : { failed: true }
            : {}),
          // What it had changed by then stands, each with its Undo.
          ...(!r && !answeringNow && t.did ? { did: actionViews(t.did) } : {}),
          ...(r?.failed ? { failed: true } : {}),
        };
      }),
      agentLines: agentLines(messages, turns),
      sessionLines: await sessionLines(rt.store, [...startedSession.values()], turns),
      answering: inFlight
        ? {
            turnId: inFlight.turnId,
            step: inFlight.step,
            since: inFlight.since,
          }
        : null,
      waiting:
        live && lastAsked
          ? {
              id: lastAsked,
              readback: live.readback,
              estimate: money(live.costUsdMicro ?? 0),
              commands: live.commands,
              decision: live.decision ?? null,
            }
          : null,
    };
  };
  app.get("/projects/:id/conversation", async (c) => {
    const project = await rt.store.project.mustGet(c.req.param("id"));
    return c.json(
      await conversationView(project.id, intQuery(c, "limit", TRANSCRIPT_SHOW_LIMIT, 500)),
    );
  });
  app.get("/conversation", async (c) =>
    c.json(await conversationView(null, intQuery(c, "limit", TRANSCRIPT_SHOW_LIMIT, 500))),
  );

  // -------------------------------------------------------------------------------------
  // Reviews tab (spec H, K.2): findings, grades, verdicts, grade trend

  app.get("/projects/:id/reviews", async (c) => {
    const projectId = c.req.param("id");
    await rt.store.project.mustGet(projectId);
    const limit = intQuery(c, "limit", 200, 1000);
    return c.json(await reviewsView(rt.store, { projectId, limit }));
  });
  app.get("/tasks/:id/reviews", async (c) => {
    const taskId = c.req.param("id");
    await rt.store.task.mustGet(taskId);
    return c.json(await reviewsView(rt.store, { taskId }));
  });

  // -------------------------------------------------------------------------------------
  // Memory views (spec G, K.5): per scope, search, edit, delete, pin, consolidation

  app.get("/memory/scopes", async (c) => {
    const out: MemoryScopeView[] = [];
    const count = async (scope: "agent_private" | "critic" | "shared", owner?: string) => {
      const rows = await rt.memory.list({ scope, ownerAgentId: owner, limit: 10_000 });
      return { active: rows.length, pinned: rows.filter((l) => l.pinned).length };
    };
    for (const a of await rt.store.agent.principals(rt.human.id))
      out.push({
        scope: "agent_private",
        ownerAgentId: a.id,
        label: a.name,
        ...(await count("agent_private", a.id)),
      });
    out.push({ scope: "critic", ownerAgentId: null, label: "Critic", ...(await count("critic")) });
    out.push({ scope: "shared", ownerAgentId: null, label: "Shared", ...(await count("shared")) });
    return c.json(out);
  });

  app.get("/memory", async (c) => {
    const scope = c.req.query("scope") ?? "shared";
    if (scope !== "agent_private" && scope !== "critic" && scope !== "shared")
      throw new ForerunnerError("validation", `unknown memory scope ${scope}`);
    const ownerAgentId = c.req.query("agentId") || undefined;
    const projectId = c.req.query("projectId");
    const text = c.req.query("q") || undefined;
    const tag = c.req.query("tag");
    const status = c.req.query("status") as LessonStatus | undefined;
    if (status && status !== "active" && status !== "retired" && status !== "proposed")
      throw new ForerunnerError("validation", `unknown lesson status ${status}`);
    const rows = await rt.memory.list({
      scope,
      ...(ownerAgentId ? { ownerAgentId } : {}),
      ...(projectId ? { projectId } : {}),
      ...(text ? { text } : {}),
      ...(tag ? { tags: [tag] } : {}),
      ...(status ? { status } : {}),
      limit: intQuery(c, "limit", 200, 1000),
    });
    const view: MemoryView = {
      scope,
      ownerAgentId: ownerAgentId ?? null,
      query: text ?? "",
      lessons: rows.map(lessonView),
    };
    return c.json(view);
  });

  app.put("/memory/lessons/:id", async (c) => {
    const body = await parse(c, UpdateLessonBody);
    const row = await rt.memory.edit(c.req.param("id"), body, { humanId: rt.human.id });
    return c.json(lessonView(row));
  });
  app.post("/memory/lessons/:id/pin", async (c) => {
    const body = await parse(c, PinLessonBody);
    return c.json(lessonView(await rt.memory.pin(c.req.param("id"), body.pinned)));
  });
  app.delete("/memory/lessons/:id", async (c) =>
    c.json(lessonView(await rt.memory.remove(c.req.param("id")))),
  );

  // Cross-project sharing (spec G.6): the human proposes, the critic decides at the next
  // session end, the offers are answered here or in the inbox (applied either way).
  app.post("/memory/lessons/:id/propose", async (c) =>
    c.json(lessonView(await rt.memory.proposeSharing(c.req.param("id")))),
  );
  app.get("/memory/promotions", async (c) =>
    c.json((await rt.memory.pendingProposals()).map(lessonView)),
  );
  app.get("/memory/offers", async (c) => {
    const rows = await rt.memory.offers({ limit: intQuery(c, "limit", 100, 1000) });
    return c.json(rows satisfies LessonOfferView[]);
  });
  app.post("/memory/offers/:id/answer", async (c) => {
    const body = await parse(c, AnswerOfferBody);
    const view = await rt.memory.answerOffer(c.req.param("id"), body.answer);
    rt.events.emit("inbox", {});
    return c.json(view satisfies LessonOfferView);
  });

  app.get("/memory/consolidation", async (c) => {
    const rows = await rt.memory.proposals({
      limit: intQuery(c, "limit", 50, 200),
    });
    return c.json(rows satisfies ConsolidationProposalView[]);
  });
  app.post("/memory/consolidation/run", async (c) => {
    const run = await rt.memory.propose();
    if (run.requestId) rt.events.emit("inbox", {});
    return c.json(run satisfies ConsolidationRunView);
  });

  // -------------------------------------------------------------------------------------
  // Commands (spec Q): the registry, parse, execute, confirm, the change log, undo. The UI,
  // the palette and the phone call the same commands chat and voice do; the daemon builds
  // the turn (the human, the principal, the active project, the device) itself.

  const turnFor = async (body: {
    source?: CommandSourceBody;
    projectId?: string;
    deviceId?: string;
    wordsUsed?: string;
  }): Promise<CommandTurn> => {
    const active = (await rt.commands.activeProject(rt.human.id)) ?? body.projectId ?? null;
    return {
      humanId: rt.human.id,
      agentId: rt.agent.id,
      activeProjectId: body.projectId ?? active,
      sessionId: await conversationSessionId(rt),
      source: body.source ?? "text",
      wordsUsed: body.wordsUsed ?? "",
      deviceId: body.deviceId ?? null,
    };
  };
  const commandResult = (r: CommandResultView): CommandResultJson => {
    const { costUsdMicro, ...rest } = r;
    const projectId = (r.card as { projectId?: unknown } | null | undefined)?.projectId;
    if ((r.status === "done" || r.status === "partial") && typeof projectId === "string")
      rt.events.emit("project", { id: projectId });
    if (r.status === "pending") rt.events.emit("inbox", {});
    return {
      ...rest,
      ...(typeof costUsdMicro === "number" ? { cost: money(costUsdMicro) } : {}),
    };
  };

  // Settings -> Claude: which to use first (U-078, ADR 0100). d1109-cred-screens (CS-2,
  // C5-left-4): the route keeps answering, and an order is stored as the credential policy it
  // maps onto (`settings.set credential_policy`, the person's own tap: Changes lists it with
  // Undo); the router reads the policy at every pick.
  const billingOrderDeps = {
    store: rt.store,
    vault: rt.vault,
    clock: rt.clock,
    humanId: rt.human.id,
    startedWith: rt.startedWith,
    setPolicy: async (preset: string) => {
      const turn = await turnFor({
        source: "ui",
        wordsUsed: `Settings: Which Claude does the work to ${preset}`,
      });
      const r = await rt.commands.execute(
        { name: "settings.set", params: { key: "credential_policy", value: preset } },
        turn,
        { confirmation: { kind: "tap", by: { kind: "human", id: rt.human.id } } },
      );
      if (r.status !== "done" && r.status !== "partial")
        throw new ForerunnerError(
          (r.code ?? "validation") as ErrorCode,
          r.reason ?? `the choice was not saved (${r.status})`,
        );
    },
  };
  app.route("/", createBillingOrderRoutes(billingOrderDeps));
  // d1109-cred-screens CS-1: Settings -> Basics -> "Which Claude does the work" (GET), and the end
  // of a standing yes ("Stop using it"); a choice goes through POST /commands/execute.
  app.route(
    "/",
    createCredentialPolicyRoutes({
      ...billingOrderDeps,
      currentStopOf: (sourceId) =>
        rt.billing.pick instanceof RouterTaskBilling
          ? rt.billing.pick.currentStopOf(sourceId)
          : Promise.resolve(null),
      changed: () => rt.events.emit("inbox", {}),
    }),
  );

  app.get("/commands", (c) =>
    c.json(
      rt.commands.registry
        .list()
        .map((def) => commandDefView(def, rt.commands.registry.schemaJson(def.name))),
    ),
  );
  app.post("/commands/parse", async (c) => {
    const body = await parse(c, CommandParseBody);
    const turn = await turnFor({ ...body, wordsUsed: body.text });
    const parsed = await rt.commands.parse(body.text, turn);
    const view: CommandParseView = {
      commands: parsed.commands,
      question: parsed.question ?? null,
      matched: parsed.matched,
    };
    return c.json(view);
  });
  app.post("/commands/execute", async (c) => {
    const body = await parse(c, CommandExecuteBody);
    const turn = await turnFor(body);
    const by = { kind: "human", id: rt.human.id } as const;
    const calls = body.commands.map((cmd) => ({ name: cmd.name, params: cmd.params ?? {} }));
    const r = await rt.commands.compose(calls, turn, {
      ...(body.confirm === "tap" ? { confirmation: { kind: "tap", by } } : {}),
    });
    return c.json(commandResult(r));
  });
  app.get("/commands/pending", (c) => {
    const rows: PendingChangeView[] = rt.commands.pending(rt.human.id).map((p) => ({
      id: p.id,
      humanId: p.humanId,
      card: p.cardJson,
      decision: p.decision,
      createdAt: p.createdAt,
      expiresAt: p.expiresAt,
      readback: p.readback,
      wordsUsed: p.wordsUsed,
    }));
    return c.json(rows);
  });
  app.post("/commands/:id/confirm", async (c) => {
    const body = await parse(c, CommandConfirmBody);
    const by = { kind: "human", id: rt.human.id } as const;
    const id = c.req.param("id");
    let r: CommandResultView;
    if (body.answer === "device") {
      // The bearer of the daemon token is the human at this PC, and this PC is a paired
      // device (its row, `/me.desktopDeviceId`). An answer that names no device is answered
      // by that row, noted in the audit log, and so is the literal `desktop` an older settings
      // screen sent when the shell had no install id; any other id is checked as given, so a
      // foreign, revoked or unknown id is refused by the registry's policy.
      const thisPc = !body.deviceId || body.deviceId === "desktop";
      const deviceId = thisPc ? rt.remote.device?.id : body.deviceId;
      if (!deviceId) {
        throw new ForerunnerError(
          "validation",
          "deviceId is required: this daemon has no desktop device row to answer for",
        );
      }
      r = await rt.commands.confirm(id, {
        kind: "device",
        deviceId,
        biometric: body.biometric === true,
        by,
      });
      // The substitution is audited after the registry answered, with its outcome: a mapped
      // answer for a card that does not exist or that the policy refused is not "allowed".
      if (thisPc) {
        const accepted = r.status !== "refused";
        await rt.store.auditLog.append({
          tool: "daemon.confirm_device",
          allowed: accepted,
          denied_reason: accepted ? null : `${r.code ?? "refused"}: ${r.reason ?? ""}`,
          agent_id: rt.agent.id,
          human_id: rt.human.id,
          input_summary: JSON.stringify({ pendingId: id, deviceId, given: body.deviceId ?? null }),
          result_summary: `device answer naming no device row: this PC's own desktop row answered; ${r.status}`,
          cost_usd_micro: 0,
          occurred_at: rt.clock.nowIso(),
          author_agent: rt.agent.id,
        });
      }
    } else {
      r = await rt.commands.confirm(id, { kind: body.answer, by });
    }
    rt.events.emit("inbox", {});
    return c.json(commandResult(r));
  });
  app.post("/commands/:id/cancel", async (c) => {
    const r = await rt.commands.cancel(c.req.param("id"), { kind: "human", id: rt.human.id });
    rt.events.emit("inbox", {});
    return c.json(commandResult(r));
  });
  app.get("/changes", async (c) => {
    const rows = await rt.commands.changeLog({
      humanId: rt.human.id,
      ...(c.req.query("projectId") ? { projectId: c.req.query("projectId") } : {}),
      undoable: c.req.query("undoable") === "true",
      limit: intQuery(c, "limit", 100, 1000),
    });
    const now = rt.clock.nowIso();
    // W15-36: each row's project and people in words (changeRowViews, which chat's recall of
    // changes words its rows with too, d1109-chat-recall).
    // U-061: Undo is offered only when it would work; otherwise the row says why.
    const views = await Promise.all(
      (await changeRowViews(rt.store, rows, now)).map(async (view, i) => {
        if (!view.undoable) return view;
        const blocked = await rt.commands.undoBlocked(rows[i] as (typeof rows)[number]);
        return blocked ? { ...view, undoable: false, undoBlockedReason: blocked } : view;
      }),
    );
    const projectId = c.req.query("projectId");
    return c.json(
      views.filter(
        (v) =>
          (c.req.query("undoable") !== "true" || v.undoable) &&
          (!projectId || v.projectId === projectId),
      ),
    );
  });
  // The Changes screen's, the settings dialog's and the email page's Undo: logged as `ui`
  // (U-061), confirmed like the change it makes (U-057: a raise comes back pending).
  app.post("/changes/:id/undo", async (c) => {
    const turn = await turnFor({ wordsUsed: "undo", source: "ui" });
    const result = commandResult(await rt.commands.undo(c.req.param("id"), turn));
    // An undo may bring a withdrawn card back (or take one away): the header's count and the
    // Inbox follow at once (design §3.8: the counts agree at every step).
    rt.events.emit("inbox", {});
    return c.json(result);
  });

  app.get("/costs", async (c) =>
    c.json(
      await costView(
        rt.store,
        {
          projectId: c.req.query("projectId"),
          from: c.req.query("from"),
          to: c.req.query("to"),
          humanId: rt.human.id,
        },
        rt.costLedger,
      ),
    ),
  );

  // Estimate accuracy (spec I): what the Performance screen shows next to the cost view.
  // w8i-carried-minor (W8i-tc-estlag, never cut): read as the Start dialog reads them. Before,
  // after a Redo it still counted the task's sample until another screen refreshed the model.
  app.get("/costs/estimates", async (c) => {
    await refreshEstimates();
    return c.json(estimateAccuracyView(rt.estimates, rt.clock.nowIso()));
  });

  // Performance (spec D.7, D.19): per mode the time to first token and total time against
  // target, from the Run rows and the chat and voice turns of the window, and the effort in
  // force. `?days=` is a positive integer (7 by default, at most 90); an unknown project is 404.
  app.get("/performance", async (c) => {
    const raw = c.req.query("days");
    let days = PERFORMANCE_DEFAULT_DAYS;
    if (raw !== undefined && raw !== "") {
      // Decimal digits only: Number() would also take "0x10", "1e1", " 7" or "7.0".
      const n = /^[0-9]+$/.test(raw) ? Number(raw) : Number.NaN;
      if (!Number.isInteger(n) || n < 1)
        throw new ForerunnerError("validation", "days must be a positive integer", {
          details: { reason: "bad_query", param: "days" },
        });
      days = Math.min(n, PERFORMANCE_MAX_DAYS);
    }
    return c.json(
      await performanceView(rt.store, {
        humanId: rt.human.id,
        projectId: c.req.query("projectId") || null,
        days,
        nowIso: rt.clock.nowIso(),
        modelConfig: rt.modelConfig(),
        effortCaps: effortCapsOf(rt.registry),
        // The principal's D.4 effort overrides (spec D.4, ADR 0072), read per request so a
        // `model.settings.set` change shows at once; a malformed document applies none, as the
        // runs read it.
        agentModelConfig: parseAgentModelConfig(
          (await rt.store.agent.get(rt.agent.id))?.model_config,
        ).config,
      }),
    );
  });

  // Every setting with a plain label (U-060): settings-view.ts lists them; each row is changed
  // by the command chat and voice use, through POST /commands/execute.
  app.get("/settings", async (c) => {
    const human = await rt.store.human.mustGet(rt.human.id);
    const projects = await rt.store.project.active({ limit: 100 });
    return c.json(
      settingsView({
        human,
        projects,
        providerName: rt.provider?.name ?? null,
        registryDir: rt.registry.dir,
        pricing: rt.pricingTable(),
        // 'sites': the row says when the page reader cannot read through this PC's proxy.
        proxied: web.proxySetIn(rt.env),
        // w8-status-write: where each project's status is on GitHub, in one sentence.
        statusIssue: (p) => rt.statusBoard.words(p, human.timezone),
      }),
    );
  });

  // Model settings per agent and specialist (spec D.4, ADR 0072): what the settings screen
  // shows; every change goes through `model.settings.set` on POST /commands/execute.
  app.get("/settings/models", async (c) => {
    const principal = await rt.store.agent.mustGet(rt.agent.id);
    const config = rt.modelConfig();
    // U-078 (the credential chooser): where a task of each specialist runs here and why, for the
    // project `?project=` names (New task asks for its own), and Settings' table.
    const projectId = c.req.query("project") || null;
    // TR-11 (R-newtaskwords): New task sends the words typed so far (`title`, `outcome`, the
    // criteria one per line), so the line says where a task with these words runs (its words may
    // need the person's answers, which only a credential that can ask meets); without them, the
    // specialist's line as before.
    const typed = {
      title: (c.req.query("title") ?? "").slice(0, 500),
      outcome: (c.req.query("outcome") ?? "").slice(0, 2000),
      acceptance_criteria: (c.req.query("criteria") ?? "")
        .slice(0, 4000)
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean),
    };
    const task = typed.title || typed.outcome || typed.acceptance_criteria.length ? typed : null;
    const specialists = rt.registry.runnableSpecialists();
    const runsOn = new Map<string, CredentialRunsOn | null>();
    for (const d of specialists)
      runsOn.set(
        d.name,
        await rt.chooser.forTask({ specialist: d.name, projectId, ...(task ? { task } : {}) }),
      );
    return c.json(
      buildModelSettingsView({
        provider: rt.provider
          ? { name: rt.provider.name, capabilities: providerCapabilities(rt.provider) }
          : null,
        ladder: config.ladder,
        modeDefaults: config.modeDefaults,
        principal,
        others: [{ id: rt.criticAgent.id, name: rt.criticAgent.name, kind: "critic" }],
        specialists,
        webAccess: rt.webAccess(),
        runsOn,
        credentials: await rt.chooser.table(),
        // l4-selftasks-carried (L4-other-1 D-5): the typed words name a file to write.
        words: [typed.outcome, ...typed.acceptance_criteria],
        // helpers-visible (HL-13): each specialist's helpers and their switch.
        helpersOffered: rt.helpers.offered(),
      }),
    );
  });

  // -------------------------------------------------------------------------------------
  // Voice (spec O, Q.4; ADR 0012, ADR 0048): the voice loop over the conversation agent. A
  // shell opens a session, pushes captured audio (push-to-talk press, chunks, release) or a
  // typed line, streams the loop's events (first audio, read-back = approval needed, done)
  // and answers a read-back by voice (a spoken turn) or by tap. Every state change goes
  // through the command registry with the read-back rules; `voice.turn` and `voice.approval`
  // rows land on the conversation session, the session's start, stop and approval decisions
  // in the audit log. Without a provider pair the status says why and a start is 503.

  const voiceAudioMeta = VoiceAudioBody.omit({ pcm: true });

  app.get("/voice/status", async (c) => c.json(voiceStatusView(await rt.voice.status())));

  app.post("/voice/sessions", async (c) => {
    const body = await parse(c, StartVoiceSessionBody);
    // fixup-w8f-own-devices-tail (W8e-left-38): no voice session about a project this computer
    // does not have (404 NO_SUCH_PROJECT through onError), as Talk offers no voice there.
    if (body.projectId) await rt.store.project.mustGet(body.projectId);
    const session = await rt.voice.start(body);
    return c.json(voiceSessionView(session), 201);
  });

  app.get("/voice/sessions/:id", (c) =>
    c.json(voiceSessionView(rt.voice.mustGet(c.req.param("id")), { recent: true })),
  );

  app.post("/voice/sessions/:id/stop", async (c) => {
    const session = await rt.voice.stop(c.req.param("id"));
    return c.json(voiceSessionView(session));
  });

  app.post("/voice/sessions/:id/press", async (c) => {
    const session = rt.voice.mustGet(c.req.param("id"));
    const body = await parse(c, VoicePressBody);
    // A press always counts: one that came while the last turn transcribes is queued by the
    // loop and answered once the new turn listens (or the session stopped).
    if (body.pressed) await session.bridge.pressAndWait(body.replyMode, c.req.raw.signal);
    else session.bridge.press(false, body.replyMode);
    return c.json(voiceSessionView(session));
  });

  // One captured chunk: JSON with base64 PCM, or the raw bytes as octet-stream with the
  // format in the query (the shell's cheaper path). Nothing of it is stored or logged.
  app.post("/voice/sessions/:id/audio", async (c) => {
    const session = rt.voice.mustGet(c.req.param("id"));
    const type = c.req.header("content-type") ?? "";
    let chunk: AudioChunk;
    if (type.includes("application/octet-stream")) {
      const meta = voiceAudioMeta.safeParse({
        sampleRate: Number(c.req.query("sampleRate")),
        channels: Number(c.req.query("channels") ?? 1),
        timestampMs: Number(c.req.query("timestampMs") ?? 0),
      });
      if (!meta.success)
        throw new ForerunnerError(
          "validation",
          meta.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
        );
      chunk = decodePcm(Buffer.from(await c.req.arrayBuffer()), meta.data);
    } else {
      const body = await parse(c, VoiceAudioBody);
      chunk = decodePcm(Buffer.from(body.pcm, "base64"), body);
    }
    session.bridge.push(chunk);
    const b = session.bridge;
    return c.json({ id: session.id, state: b.state, turn: b.currentTurn, lastSeq: b.lastSeq });
  });

  // The text fallback (shells without audio capture): one turn through the same loop, the
  // same approval rules and TTS; answers once the turn has ended.
  app.post("/voice/sessions/:id/text", async (c) => {
    const session = rt.voice.mustGet(c.req.param("id"));
    const body = await parse(c, VoiceTextBody);
    const turn = await session.bridge.text(body.text, body.replyMode);
    if (turn.pending || turn.approval) rt.events.emit("inbox", {});
    return c.json(voiceTurnView(turn));
  });

  // What the human heard (the panel's player): release to the first reply chunk at the
  // speaker, measured in the page. One figure per turn; the daemon-side figure stays as it was.
  app.post("/voice/sessions/:id/heard", async (c) => {
    const session = rt.voice.mustGet(c.req.param("id"));
    const body = await parse(c, VoiceHeardBody);
    return c.json(VoiceHeardView.parse(session.bridge.heard(body.turn, body.heardFirstAudioMs)));
  });

  // A tap confirms the read-back through the registry as a tap; "no" cancels the card.
  app.post("/voice/sessions/:id/answer", async (c) => {
    const session = rt.voice.mustGet(c.req.param("id"));
    const body = await parse(c, VoiceAnswerBody);
    const r = await session.bridge.answer(body.answer, { kind: "human", id: rt.human.id });
    rt.events.emit("inbox", {});
    return c.json(voiceAnswerView(r, body.answer));
  });

  app.get("/voice/sessions/:id/events", async (c) => {
    const session = rt.voice.mustGet(c.req.param("id"));
    const bridge = session.bridge;
    const afterSeq = afterSeqOf(c);
    const accept = c.req.header("accept") ?? "";
    if (!accept.includes("text/event-stream")) {
      return c.json(bridge.eventsAfter(afterSeq).map((e) => voiceEventView(e)));
    }
    return streamNumbered<VoiceBridgeEntry>(
      c,
      {
        eventsAfter: (seq) => bridge.eventsAfter(seq),
        subscribe: (l) => bridge.subscribe(l),
        ended: () => bridge.ended,
      },
      afterSeq,
      (entry) => ({ event: "voice.event", data: JSON.stringify(voiceEventView(entry)) }),
    );
  });

  // -------------------------------------------------------------------------------------
  // Read aloud (spec A.6, L.6; ADR 0063): the project summary or a session summary through
  // the registry's TTS, streamed as a voice turn's reply is. No model call; another human's
  // project or session is refused; one voice at a time; the text is echoed; one `voice.speak`
  // row and audit row per utterance, never audio.

  const who = () => ({ humanId: rt.human.id, agentId: rt.agent.id });

  app.post("/projects/:id/speak", async (c) => {
    const body = await parse(c, SpeakBody);
    const p = await rt.store.project.mustGet(c.req.param("id"));
    if (!ownsProject(p, who())) return c.json({ ...NOT_YOURS, message: "not your project" }, 403);
    // fixup-w8g-start-tail: the Last result read aloud as the Overview shows it on this computer.
    const summary = await projectSummary(rt.store, p.id, {
      sandboxReady: sandboxNow(),
      here: hereNow(),
    });
    const u = await rt.speech.say({
      text: summary.spoken,
      subject: { kind: "project", id: p.id, name: p.name },
      source: "ui",
      player: "requester",
      ...(body.language ? { language: body.language } : {}),
    });
    return c.json(speakView(u), 201);
  });

  app.post("/sessions/:id/speak", async (c) => {
    const body = await parse(c, SpeakBody);
    const s = await rt.store.session.mustGet(c.req.param("id"));
    const agent = await rt.store.agent.get(s.agent_id);
    if (!ownsSession(s, agent, who()))
      return c.json({ ...NOT_YOURS, message: "not your session" }, 403);
    const text = s.summary === "conversation" ? "" : s.summary.trim();
    if (!text) throw new ForerunnerError("validation", "the session has no summary yet");
    const u = await rt.speech.say({
      text,
      subject: { kind: "session", id: s.id, projectId: s.project_id },
      source: "ui",
      player: "requester",
      ...(body.language ? { language: body.language } : {}),
    });
    return c.json(speakView(u), 201);
  });

  app.get("/speak/:id", (c) => c.json(speakView(rt.speech.mustGet(c.req.param("id")))));

  app.post("/speak/:id/cancel", async (c) =>
    c.json(speakView(await rt.speech.cancel(c.req.param("id")))),
  );

  app.get("/speak/:id/events", async (c) => {
    const u = rt.speech.mustGet(c.req.param("id"));
    const afterSeq = afterSeqOf(c);
    const accept = c.req.header("accept") ?? "";
    if (!accept.includes("text/event-stream")) {
      return c.json(u.eventsAfter(afterSeq).map((e) => speakEventView(e)));
    }
    return streamNumbered<SpeakEntry>(
      c,
      {
        eventsAfter: (seq) => u.eventsAfter(seq),
        subscribe: (l) => u.subscribe(l),
        ended: () => u.ended,
      },
      afterSeq,
      (entry) => ({ event: "speak.event", data: JSON.stringify(speakEventView(entry)) }),
    );
  });

  app.get("/events", (c) =>
    streamSSE(c, async (stream) => {
      const onSession = (e: {
        type: string;
        payload: Record<string, unknown>;
        projectId?: string | null;
      }) => {
        void stream.writeSSE({
          event: "session.changed",
          data: JSON.stringify({ type: e.type, payload: e.payload }),
        });
        // A session moved a task (began it, finished it, the critic took it): the project's
        // screens (the Tasks tab, the header) re-read it, so rows follow the work live.
        if (e.projectId && changesTasks(e.type))
          void stream.writeSSE({
            event: "project.changed",
            data: JSON.stringify({ id: e.projectId }),
          });
        void onInboxMoved();
      };
      // The open cards this stream was last told of.
      let toldCards: string | null = null;
      const onInbox = async (onlyWhenMoved = false) => {
        const open = (
          await rt.store.humanRequest.open({ humanId: rt.human.id }, { limit: 500 })
        ).filter((r) => !isChatOnlyCard(r));
        const cards = open.map((r) => r.id).join(" ");
        if (onlyWhenMoved && cards === toldCards) return;
        toldCards = cards;
        void stream.writeSSE({
          event: "inbox.changed",
          data: JSON.stringify({
            blockingCount: open.filter((r) => r.blocking).length,
            // Design §3.8: every open card counts; the header's badge shows this.
            needsYouCount: open.length,
          }),
        });
      };
      // ADR 0132: read again after each step of a session and on each heartbeat, and sent when a
      // card came or went, whoever moved it. On the installed app (2026-12-23) a pause card that
      // the next session closed by taking its task (`closeByStart`) stayed on Home, in the badge
      // and in the Inbox of the open window until the app was started again.
      const onInboxMoved = () => onInbox(true).catch(() => undefined);
      const onInboxEvent = () => onInbox();
      const onProject = (p: { id: string }) =>
        void stream.writeSSE({ event: "project.changed", data: JSON.stringify(p) });
      // A renamed agent (U-025): the shells re-read `/me` and `/agents`.
      const onAgent = (a: { id: string; name: string }) =>
        void stream.writeSSE({
          event: "agent.changed",
          data: JSON.stringify({ id: a.id, name: a.name }),
        });
      const onExtension = (e: { type: string; extensionId: string; name: string }) =>
        void stream.writeSSE({
          event: "extension.changed",
          data: JSON.stringify({ type: e.type, id: e.extensionId, name: e.name }),
        });
      // "Update and restart": the UI learns the daemon is going down before the stream ends.
      const onRestart = (r: RestartRequestFile) =>
        void stream.writeSSE({
          event: "restart.requested",
          data: JSON.stringify({
            reason: r.reason,
            targetVersion: r.targetVersion,
            fromVersion: r.fromVersion,
            exitCode: r.exitCode,
          }),
        });
      // The desktop channel's delivery (ADR 0031 point 2): `{ title, body, level, route }` plus
      // the record id and kind. Every stream gets the frame; only a shell (one that shows it
      // as a toast, `shells.ts`) counts as attached for the channel's OS fallback.
      const onNotification = (p: NotificationEventPayload) =>
        void stream.writeSSE({ event: "notification", data: JSON.stringify(p) });
      // The desktop control indicator (spec S.32): the shells show a banner while `on` is true.
      const onDesktopIndicator = (p: DesktopIndicatorPayload) =>
        void stream.writeSSE({ event: DESKTOP_INDICATOR_EVENT, data: JSON.stringify(p) });
      // Something is being read aloud (ADR 0063): a speech player attaches to
      // `/speak/:id/events`; a stream that declared `?speech=play` counts as one.
      const onSpeak = (p: SpeakStartedView) =>
        void stream.writeSSE({ event: "speak.started", data: JSON.stringify(p) });
      // d1109-run-visible (V-1): what runs now changed (a task began, its review, a stop asked
      // for, a start queued, a wait kept or cancelled): the run indicator's whole list.
      const onRun = (views: RunningView[]) =>
        void stream
          .writeSSE({ event: "run.changed", data: JSON.stringify(views) })
          .catch(() => undefined);
      // d1109-chat-depth: a chat turn started, took a step or ended: the conversation's screens
      // re-read it (the answering line after a reload, the reply on the other surface).
      const offConversation =
        rt.conversation?.turnsOf().on((projectId, arrived) => {
          void stream
            .writeSSE({
              event: "conversation.changed",
              data: JSON.stringify({ projectId, ...(arrived ? { arrived } : {}) }),
            })
            .catch(() => undefined);
        }) ?? (() => undefined);
      const detachShell = isShellStream({
        client: c.req.query("client"),
        clientHeader: c.req.header(CLIENT_HEADER),
        bearerHeader: (c.req.header("authorization") ?? "").startsWith("Bearer "),
      })
        ? rt.shells.attach()
        : () => undefined;
      const detachPlayer = isSpeechPlayerStream({ speech: c.req.query("speech") })
        ? rt.speechPlayers.attach()
        : () => undefined;
      rt.events.on("session", onSession);
      rt.events.on("inbox", onInboxEvent);
      rt.events.on("project", onProject);
      rt.events.on("agent", onAgent);
      rt.events.on("extension", onExtension);
      rt.events.on("restart", onRestart);
      rt.events.on("notification", onNotification);
      rt.events.on(DESKTOP_INDICATOR_EVENT, onDesktopIndicator);
      rt.events.on("speak", onSpeak);
      rt.events.on(RUN_CHANGED_EVENT, onRun);
      try {
        await onInbox();
        await streamUntilClosed(stream, 15_000, async () => {
          await stream.writeSSE({
            event: "heartbeat",
            data: JSON.stringify({ at: rt.clock.nowIso() }),
          });
          // w8f-words-fake fixup (W8h-od3-stale): what runs now is read again on each heartbeat
          // (sent only when it changed): a session of the person's other computer whose computer
          // stops being seen changes nothing on this daemon, so a run bar, Home or Overview left
          // open kept 'the writer works on ...' after the run bar's own words had turned.
          rt.running.poke();
          await onInboxMoved();
          return true;
        });
      } finally {
        rt.events.off("session", onSession);
        rt.events.off("inbox", onInboxEvent);
        rt.events.off("project", onProject);
        rt.events.off("agent", onAgent);
        rt.events.off("extension", onExtension);
        rt.events.off("restart", onRestart);
        rt.events.off("notification", onNotification);
        rt.events.off(DESKTOP_INDICATOR_EVENT, onDesktopIndicator);
        rt.events.off("speak", onSpeak);
        rt.events.off(RUN_CHANGED_EVENT, onRun);
        offConversation();
        detachShell();
        detachPlayer();
      }
    }),
  );

  return { app, token, closeStreams };
}

export const DAEMON_FILE = "daemon.json";

/**
 * Remove `daemon.json` at stop only while it still names this daemon (its pid and its token):
 * another daemon that started meanwhile wrote its own address there, and deleting that would
 * leave the shells with no way to find it (U-065). Returns whether the file was removed.
 */
export function removeOwnDaemonFile(file: string, own: { pid: number; token: string }): boolean {
  let recorded: { pid?: unknown; token?: unknown };
  try {
    recorded = JSON.parse(readFileSync(file, "utf8")) as typeof recorded;
  } catch {
    // Gone already, or not ours to judge: leave whatever is there.
    return false;
  }
  if (recorded.pid !== own.pid || recorded.token !== own.token) {
    log("daemon").warn("daemon.json names another daemon; leaving it", {
      file,
      pid: typeof recorded.pid === "number" ? recorded.pid : null,
    });
    return false;
  }
  try {
    unlinkSync(file);
    return true;
  } catch {
    return false;
  }
}

export interface RunningDaemon {
  url: string;
  token: string;
  port: number;
  /**
   * End the SSE streams, stop accepting connections and wait for in-flight responses; after
   * `timeoutMs` (default STOP_TIMEOUT_MS) the remaining connections are closed. Always returns.
   */
  stop(opts?: { timeoutMs?: number }): Promise<void>;
}

export async function startDaemon(
  rt: RuntimeApp,
  opts: DaemonServerOptions = {},
): Promise<RunningDaemon> {
  const { app, token, closeStreams } = createDaemonApp(rt, opts);
  const host = opts.host ?? "127.0.0.1";
  const server = serve({ fetch: app.fetch, hostname: host, port: opts.port ?? 0 });
  // Node's http.Server has these; the HTTP/2 server types do not, so they are optional here.
  const sockets = server as unknown as {
    closeIdleConnections?: () => void;
    closeAllConnections?: () => void;
  };
  const port = await new Promise<number>((resolve, reject) => {
    server.once("listening", () => {
      const a = server.address();
      resolve(typeof a === "object" && a ? a.port : Number(opts.port ?? 0));
    });
    server.once("error", reject);
  });
  mkdirSync(rt.dirs.runtime, { recursive: true });
  const file = join(rt.dirs.runtime, DAEMON_FILE);
  writeFileSync(
    file,
    JSON.stringify(
      {
        url: `http://${host}:${port}`,
        token,
        pid: process.pid,
        version: rt.appVersion,
        startedAt: rt.clock.nowIso(),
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
  log("daemon").info("listening", { url: `http://${host}:${port}`, file });
  return {
    url: `http://${host}:${port}`,
    token,
    port,
    async stop(stopOpts = {}) {
      const timeoutMs = stopOpts.timeoutMs ?? STOP_TIMEOUT_MS;
      closeStreams();
      await new Promise<void>((resolve) => {
        // A keep-alive socket whose SSE response has just ended is idle, not closed: sweep the
        // idle ones until the server reports closed, and close the rest at the deadline.
        const sweep = setInterval(() => sockets.closeIdleConnections?.(), 25);
        const done = () => {
          clearInterval(sweep);
          clearTimeout(timer);
          resolve();
        };
        const timer = setTimeout(() => {
          log("daemon").warn("connections still open at stop; closing them", { timeoutMs });
          sockets.closeAllConnections?.();
          done();
        }, timeoutMs);
        server.close(done);
        sockets.closeIdleConnections?.();
      });
      removeOwnDaemonFile(file, { pid: process.pid, token });
    },
  };
}

export type { EventView };

/**
 * The Extensions panel's confirmation of a grant (U-026, ADR 0096), checked exactly like a
 * high-risk change card's device answer (`POST /commands/:id/confirm`, ADR 0030): the command
 * registry's `ConfirmationPolicy` at `needs_device`, against the device row. An answer that
 * names no device (or the literal `desktop`) is answered by this PC's own desktop row; any other
 * id is checked as given, so a foreign, revoked or unknown device, a web page and a phone
 * without its biometric are refused. Every answer, accepted or refused, is an
 * `extensions.confirm_device` audit row; a refusal throws `approval_required` with the reason.
 */
export async function confirmGrantOnDevice(
  rt: RuntimeApp,
  answer: DeviceConfirmation,
  extension: Pick<ExtensionView, "id" | "name" | "kind">,
): Promise<void> {
  const thisPc = !answer.deviceId || answer.deviceId === "desktop";
  const deviceId = thisPc ? (rt.remote.device?.id ?? null) : answer.deviceId;
  let refused: string | null = null;
  try {
    if (!deviceId) {
      throw new ForerunnerError(
        "approval_required",
        "this PC has no paired device row to confirm with; restart Forerunner, then confirm again",
      );
    }
    const device = await rt.store.device.get(deviceId);
    rt.commands.executor.policy.check(
      "needs_device",
      {
        kind: "device",
        deviceId,
        biometric: answer.biometric,
        by: { kind: "human", id: rt.human.id },
      },
      { humanId: rt.human.id, emailToken: "", device },
    );
  } catch (e) {
    refused = errorMessage(e);
    throw e;
  } finally {
    await rt.store.auditLog.append({
      tool: "extensions.confirm_device",
      allowed: refused === null,
      denied_reason: refused,
      agent_id: null,
      human_id: rt.human.id,
      input_summary: JSON.stringify({
        extensionId: extension.id,
        name: extension.name,
        kind: extension.kind,
        deviceId,
        given: answer.deviceId,
      }),
      result_summary: refused === null ? "confirmed on a paired device" : "refused",
      cost_usd_micro: 0,
      occurred_at: rt.clock.nowIso(),
      author_human: rt.human.id,
    });
  }
}
