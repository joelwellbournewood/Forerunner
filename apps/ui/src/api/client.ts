import {
  type AcceptCandidateBody,
  type AcceptCandidateView,
  AcceptCandidateView as AcceptCandidateViewSchema,
  type AddSourceBody,
  AgentView as AgentViewSchema,
  type BillingOrderKind,
  type BillingOrderSourceView,
  type BillingOrderView,
  BillingOrderView as BillingOrderViewSchema,
  type ChangeLogView,
  ChangeLogView as ChangeLogViewSchema,
  type ChangeMilestoneBody as ChangeMilestoneBodySchema,
  type ChatAnswerNowView,
  ChatAnswerNowView as ChatAnswerNowViewSchema,
  type ChatReplyView,
  ChatReplyView as ChatReplyViewSchema,
  type ChatRequestBody,
  type ChatStopView,
  ChatStopView as ChatStopViewSchema,
  type CloudCheckView,
  CloudCheckView as CloudCheckViewSchema,
  type CloudWorkAnswer,
  CloudWorkAnswer as CloudWorkAnswerSchema,
  type CloudWorkView,
  type CommandConfirmBody,
  type CommandDefView,
  CommandDefView as CommandDefViewSchema,
  type CommandExecuteBody,
  type CommandParseBody,
  type CommandParseView,
  CommandParseView as CommandParseViewSchema,
  type CommandResultJson,
  CommandResultViewSchema,
  type ConsolidationProposalView,
  ConsolidationProposalView as ConsolidationProposalViewSchema,
  type ConsolidationRunView,
  ConsolidationRunView as ConsolidationRunViewSchema,
  type ContinuationCancelView,
  ContinuationCancelView as ContinuationCancelViewSchema,
  type ConversationActionView,
  type ConversationTurnView,
  type ConversationView,
  ConversationView as ConversationViewSchema,
  type CostView,
  CostView as CostViewSchema,
  type CreateProjectBody as CreateProjectBodySchema,
  type CreateTaskBody as CreateTaskBodySchema,
  type CredentialPolicyView,
  CredentialPolicyView as CredentialPolicyViewSchema,
  DAEMON_ROUTES,
  type DaemonDeviceView,
  type DecisionView,
  DecisionView as DecisionViewSchema,
  type DesktopAllowEntryView,
  type DesktopAllowlistView,
  DesktopAllowlistView as DesktopAllowlistViewSchema,
  type DesktopControlView,
  type DesktopRevokeView,
  DesktopRevokeView as DesktopRevokeViewSchema,
  type DesktopStatusView,
  DesktopStatusView as DesktopStatusViewSchema,
  type DeviceListView,
  DeviceListView as DeviceListViewSchema,
  type EmailCommandRowView,
  type EmailCommandsView,
  EmailCommandsView as EmailCommandsViewSchema,
  type EmailMarkerView,
  EmailMarkerView as EmailMarkerViewSchema,
  type EmailMode,
  type EmailPausedView,
  EmailPausedView as EmailPausedViewSchema,
  type EmailSentRowView,
  type EmailSentView,
  EmailSentView as EmailSentViewSchema,
  type EmailSettingsPatchBody,
  type EmailSettingsView,
  EmailSettingsView as EmailSettingsViewSchema,
  ErrorBody,
  type EventView,
  EventView as EventViewSchema,
  type FetchSkillBody,
  type HealthView,
  HealthView as HealthViewSchema,
  type HumanRequestView,
  HumanRequestView as HumanRequestViewSchema,
  HumanView as HumanViewSchema,
  type InboxView,
  InboxView as InboxViewSchema,
  type IntakeProposalView,
  IntakeProposalView as IntakeProposalViewSchema,
  type IntakeStatusView,
  IntakeStatusView as IntakeStatusViewSchema,
  type JoinPreviewView,
  JoinPreviewView as JoinPreviewViewSchema,
  type KillBody as KillBodySchema,
  type KillStateView,
  KillStateView as KillStateViewSchema,
  type LessonOfferView,
  LessonOfferView as LessonOfferViewSchema,
  type LessonView,
  LessonView as LessonViewSchema,
  type MemoryScopeView,
  MemoryScopeView as MemoryScopeViewSchema,
  type MemoryView,
  MemoryView as MemoryViewSchema,
  type MessageView,
  MessageView as MessageViewSchema,
  type MirrorSyncView,
  MirrorSyncView as MirrorSyncViewSchema,
  type ModelSettingsView,
  ModelSettingsView as ModelSettingsViewSchema,
  type OnGitHubView,
  OnGitHubView as OnGitHubViewSchema,
  type PairingStartView,
  PairingStartView as PairingStartViewSchema,
  type PeerFeedView,
  PeerFeedView as PeerFeedViewSchema,
  type PendingChangeView,
  PendingChangeView as PendingChangeViewSchema,
  type PerformanceModeView,
  type PerformanceView,
  PerformanceView as PerformanceViewSchema,
  type PlanAllowanceView,
  PlanAllowanceView as PlanAllowanceViewSchema,
  type ProjectCard,
  ProjectCard as ProjectCardSchema,
  type ProjectFileContentView,
  ProjectFileContentView as ProjectFileContentViewSchema,
  type ProjectFileEntryView,
  type ProjectFilesView,
  ProjectFilesView as ProjectFilesViewSchema,
  type ProjectPullRequestsView,
  ProjectPullRequestsView as ProjectPullRequestsViewSchema,
  type ProjectPullRequestView,
  type ProjectSessionRowView,
  type ProjectSessionsView,
  ProjectSessionsView as ProjectSessionsViewSchema,
  type ProjectSummary,
  ProjectSummary as ProjectSummarySchema,
  type ProjectTimelineView,
  ProjectTimelineView as ProjectTimelineViewSchema,
  type PullRequestCloseAnswer,
  PullRequestCloseAnswer as PullRequestCloseAnswerSchema,
  type PullRequestMergeAnswer,
  PullRequestMergeAnswer as PullRequestMergeAnswerSchema,
  type PullRequestPreviewAnswer,
  PullRequestPreviewAnswer as PullRequestPreviewAnswerSchema,
  type RemoveSourceView,
  RemoveSourceView as RemoveSourceViewSchema,
  type RenameAgentBody,
  type ReviewsView,
  ReviewsView as ReviewsViewSchema,
  type ReviewView,
  type RevokeDeviceView,
  RevokeDeviceView as RevokeDeviceViewSchema,
  type RunnerKeyStatusView,
  RunnerKeyStatusView as RunnerKeyStatusViewSchema,
  type RunnerUnlockAnswerView,
  RunnerUnlockAnswerView as RunnerUnlockAnswerViewSchema,
  type RunnerUnlockWrapBody,
  type RunningView,
  RunningView as RunningViewSchema,
  type RunView,
  RunView as RunViewSchema,
  type ScanResultView,
  ScanResultView as ScanResultViewSchema,
  type SessionTasksView,
  SessionTasksView as SessionTasksViewSchema,
  type SessionTaskView,
  type SessionView,
  SessionView as SessionViewSchema,
  type SetTaskDependenciesBody,
  type SetTaskDependenciesBody as SetTaskDependenciesBodySchema,
  SettingView as SettingViewSchema,
  type SetupCheckView,
  SetupCheckView as SetupCheckViewSchema,
  type SetupFinishView,
  SetupFinishView as SetupFinishViewSchema,
  type SetupGitHubBody,
  type SetupProfileBody,
  type SetupStatusView,
  SetupStatusView as SetupStatusViewSchema,
  type SkillSearchView,
  SkillSearchView as SkillSearchViewSchema,
  type SkillSourcesView,
  SkillSourcesView as SkillSourcesViewSchema,
  type SkillSourceView,
  SkillSourceView as SkillSourceViewSchema,
  type SkillsView,
  SkillsView as SkillsViewSchema,
  type SkillUpdatesView,
  SkillUpdatesView as SkillUpdatesViewSchema,
  type SkillUseView,
  type SkillView,
  SkillView as SkillViewSchema,
  type SourceCandidateStatus,
  type SourceCandidateView,
  SourceCandidateView as SourceCandidateViewSchema,
  type SourceView,
  SourceView as SourceViewSchema,
  type SpeakBody,
  type SpeakView,
  SpeakView as SpeakViewSchema,
  type StartCheckView,
  StartCheckView as StartCheckViewSchema,
  type StartPairingBody,
  type StartSessionBody as StartSessionBodySchema,
  type StartSessionView,
  StartSessionView as StartSessionViewSchema,
  type StoredSecretsView,
  StoredSecretsView as StoredSecretsViewSchema,
  type StoreSecretView,
  StoreSecretView as StoreSecretViewSchema,
  type TakeOverRetryAnswer,
  TakeOverRetryAnswer as TakeOverRetryAnswerSchema,
  type TaskAction,
  type TaskActionBody,
  type TaskCheck,
  type TaskDetailView,
  TaskDetailView as TaskDetailViewSchema,
  type TaskDisplay,
  type TaskEvidenceFileView,
  TaskEvidenceFileView as TaskEvidenceFileViewSchema,
  type TaskReviewEvidence,
  type TaskTakeOutAnswer,
  TaskTakeOutAnswer as TaskTakeOutAnswerSchema,
  type TaskTakeOutLook,
  TaskTakeOutLook as TaskTakeOutLookSchema,
  type TaskTransitionView,
  TaskTransitionView as TaskTransitionViewSchema,
  type TaskView,
  TaskView as TaskViewSchema,
  type TransitionTaskBody as TransitionTaskBodySchema,
  type UpdateLessonBody,
  type UpdateProjectSettingsBody,
  type UpdateTaskBody as UpdateTaskBodySchema,
  type VoiceAudioAckView,
  VoiceAudioAckView as VoiceAudioAckViewSchema,
  type VoiceAudioBody,
  type VoiceHeardBody,
  type VoiceHeardView,
  VoiceHeardView as VoiceHeardViewSchema,
  type VoiceSessionView,
  VoiceSessionView as VoiceSessionViewSchema,
  type VoiceStatusView,
  VoiceStatusView as VoiceStatusViewSchema,
  type VoiceTurnView,
} from "@forerunner/runtime/daemon/api-types";
import {
  type SandboxStatusView,
  SandboxStatusView as SandboxStatusViewSchema,
} from "@forerunner/runtime/sandbox/readiness-types";
import { z } from "zod";
import type { DaemonConfig } from "./config.ts";
import {
  type AddExtensionInput,
  type ApplyUpdateResult,
  ApplyUpdateResult as ApplyUpdateResultSchema,
  type ApproveExtensionInput,
  type CatalogView,
  CatalogView as CatalogViewSchema,
  DataAssetList,
  type DataAssetView,
  DataAssetView as DataAssetViewSchema,
  type DocContentView,
  DocContentView as DocContentViewSchema,
  DocList,
  type DocView,
  type EnqueueInput,
  type EstimateAccuracyView,
  EstimateAccuracyView as EstimateAccuracyViewSchema,
  ExtensionList,
  type ExtensionView,
  ExtensionView as ExtensionViewSchema,
  type ImportInput,
  type ImportResultView,
  ImportResultView as ImportResultViewSchema,
  MilestoneList,
  type MilestoneView,
  MilestoneView as MilestoneViewSchema,
  type ModelWatchAnswerInput,
  type ModelWatchAnswerView,
  ModelWatchAnswerView as ModelWatchAnswerViewSchema,
  type ModelWatchReportsView,
  ModelWatchReportsView as ModelWatchReportsViewSchema,
  type ModelWatchReportView,
  ModelWatchReportView as ModelWatchReportViewSchema,
  type ModelWatchRunView,
  ModelWatchRunView as ModelWatchRunViewSchema,
  ModelWatchSyncView,
  OkView,
  type ProjectSettingsView,
  ProjectSettingsView as ProjectSettingsViewSchema,
  type QueueItemView,
  QueueItemView as QueueItemViewSchema,
  QueueList,
  type RegisterDataAssetInput,
  type RollbackResult,
  RollbackResult as RollbackResultSchema,
  type UpdatePermissionsInput,
  type UpdatesView,
  UpdatesView as UpdatesViewSchema,
} from "./contracts.ts";

export type {
  AcceptCandidateBody,
  AcceptCandidateView,
  AddSourceBody,
  ApplyUpdateResult,
  BillingOrderKind,
  BillingOrderSourceView,
  BillingOrderView,
  CatalogView,
  ChangeLogView,
  ChatReplyView,
  ChatRequestBody,
  CloudCheckView,
  CloudWorkView,
  CommandConfirmBody,
  CommandDefView,
  CommandExecuteBody,
  CommandParseBody,
  CommandParseView,
  CommandResultJson,
  ConsolidationProposalView,
  ConsolidationRunView,
  ConversationActionView,
  ConversationTurnView,
  ConversationView,
  CostView,
  CredentialPolicyView,
  DaemonDeviceView,
  DataAssetView,
  DecisionView,
  DesktopAllowEntryView,
  DesktopAllowlistView,
  DesktopControlView,
  DesktopRevokeView,
  DesktopStatusView,
  DeviceListView,
  DocContentView,
  DocView,
  EmailCommandRowView,
  EmailCommandsView,
  EmailMarkerView,
  EmailMode,
  EmailPausedView,
  EmailSentRowView,
  EmailSentView,
  EmailSettingsPatchBody,
  EmailSettingsView,
  EstimateAccuracyView,
  EventView,
  ExtensionView,
  FetchSkillBody,
  HealthView,
  HumanRequestView,
  ImportResultView,
  InboxView,
  IntakeStatusView,
  JoinPreviewView,
  KillStateView,
  LessonOfferView,
  LessonView,
  MemoryScopeView,
  MemoryView,
  MessageView,
  MilestoneView,
  MirrorSyncView,
  ModelSettingsView,
  ModelWatchAnswerView,
  ModelWatchReportsView,
  ModelWatchReportView,
  ModelWatchRunView,
  OnGitHubView,
  PairingStartView,
  PeerFeedView,
  PendingChangeView,
  PerformanceModeView,
  PerformanceView,
  PlanAllowanceView,
  ProjectCard,
  ProjectFileContentView,
  ProjectFileEntryView,
  ProjectFilesView,
  ProjectPullRequestsView,
  ProjectPullRequestView,
  ProjectSessionRowView,
  ProjectSessionsView,
  ProjectSettingsView,
  ProjectSummary,
  ProjectTimelineView,
  PullRequestCloseAnswer,
  PullRequestMergeAnswer,
  PullRequestPreviewAnswer,
  QueueItemView,
  RemoveSourceView,
  ReviewsView,
  ReviewView,
  RevokeDeviceView,
  RollbackResult,
  RunningView,
  RunView,
  SandboxStatusView,
  ScanResultView,
  SessionTasksView,
  SessionTaskView,
  SessionView,
  SetTaskDependenciesBody,
  SetupCheckView,
  SetupFinishView,
  SetupStatusView,
  SkillSearchView,
  SkillSourcesView,
  SkillSourceView,
  SkillsView,
  SkillUpdatesView,
  SkillUseView,
  SkillView,
  SourceCandidateStatus,
  SourceCandidateView,
  SourceView,
  SpeakView,
  StartCheckView,
  StartSessionView,
  StoredSecretsView,
  StoreSecretView,
  TakeOverRetryAnswer,
  TaskAction,
  TaskActionBody,
  TaskCheck,
  TaskDetailView,
  TaskDisplay,
  TaskEvidenceFileView,
  TaskReviewEvidence,
  TaskTakeOutAnswer,
  TaskTakeOutLook,
  TaskTransitionView,
  TaskView,
  UpdateLessonBody,
  UpdateProjectSettingsBody,
  UpdatesView,
  VoiceAudioBody,
  VoiceSessionView,
  VoiceStatusView,
  VoiceTurnView,
};

/** Types the contract defines only as schemas. */
export type AgentView = z.infer<typeof AgentViewSchema>;
export type HumanView = z.infer<typeof HumanViewSchema>;
export type SettingView = z.infer<typeof SettingViewSchema>;
export type CreateProjectBody = z.infer<typeof CreateProjectBodySchema>;
export type TransitionTaskBody = z.input<typeof TransitionTaskBodySchema>;
/** Edit (`PUT /tasks/:id`): the version the drawer showed and the fields that change. */
export type UpdateTaskInput = z.input<typeof UpdateTaskBodySchema>;
/** `POST /milestones/:id` (spec B.5): the change with the human's reason and the row's version. */
export type ChangeMilestoneInput = z.input<typeof ChangeMilestoneBodySchema>;
export type KillBody = z.infer<typeof KillBodySchema>;

/** Shapes the contract leaves open (ADR 0025): lists are bare arrays, kill reports its state. */
export const KillResult = z.looseObject({
  killActive: z.boolean(),
  /**
   * `POST /kill/resume`: the projects whose sessions Stop all ended, which Continue where it
   * stopped starts again (later #60). Absent from an older service.
   */
  stoppedProjects: z.array(z.string()).optional(),
});
export type KillResult = z.infer<typeof KillResult>;

export const ProjectList = z.array(ProjectCardSchema);
export const TaskList = z.array(TaskViewSchema);
export const RunList = z.array(RunViewSchema);
/** d1109-run-visible: `GET /running`, the run indicator's list. */
export const RunningList = z.array(RunningViewSchema);
export const DecisionList = z.array(DecisionViewSchema);
export const SessionList = z.array(SessionViewSchema);
export const EventList = z.array(EventViewSchema);
export const SettingList = z.array(SettingViewSchema);
export const AgentList = z.array(AgentViewSchema);
export const MemoryScopeList = z.array(MemoryScopeViewSchema);
export const ChangeLogList = z.array(ChangeLogViewSchema);
export const CommandDefList = z.array(CommandDefViewSchema);
export const PendingChangeList = z.array(PendingChangeViewSchema);
export const ConsolidationList = z.array(ConsolidationProposalViewSchema);
export const LessonList = z.array(LessonViewSchema);
export const OfferList = z.array(LessonOfferViewSchema);
export const SourceList = z.array(SourceViewSchema);
export const SourceCandidateList = z.array(SourceCandidateViewSchema);

/** Query of GET /memory; `agentId` is required for the private scope. */
export interface MemoryFilter {
  scope: MemoryView["scope"];
  agentId?: string;
  projectId?: string;
  q?: string;
  tag?: string;
  status?: string;
  limit?: number;
}

/** Request bodies are typed as what the UI sends; the daemon applies the zod defaults. */
export type CreateTaskInput = z.input<typeof CreateTaskBodySchema>;
export type StartSessionInput = z.input<typeof StartSessionBodySchema>;
export type AnswerRequestInput = { version: number; answer: unknown };

/** Error codes the client raises on its own, next to the daemon's `ErrorBody.code`. */
export type ClientErrorCode =
  | "ui.not_connected"
  | "ui.network"
  | "ui.invalid_response"
  | "ui.http_error"
  | "ui.aborted";

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details: Record<string, unknown> | undefined;
  constructor(
    code: string,
    message: string,
    status: number,
    details?: Record<string, unknown> | undefined,
  ) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

/**
 * True when the daemon has no such route (ADR 0032): a 404/405/501 that is not a typed
 * `not_found` about an entity. Hono's default answer is plain text (`ui.http_error`); the
 * daemon's and the fake's catch-all say "no route".
 */
export function isRouteMissing(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  if (error.status !== 404 && error.status !== 405 && error.status !== 501) return false;
  if (error.code === "ui.http_error") return true;
  return /no route/i.test(error.message);
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** The audit export (spec S.9): the daemon's `GET /audit/export` as the page uses it. */
export type AuditExportFormat = "jsonl" | "csv";
export interface AuditExportFilter {
  agentId?: string;
  sessionId?: string;
  /** Inclusive lower bound on the time of the call (ISO-8601). */
  from?: string;
  /** Exclusive upper bound. */
  to?: string;
  format?: AuditExportFormat;
}
export interface AuditExportFile {
  /** The daemon's name for the file, base name only. */
  filename: string;
  contentType: string;
  text: string;
  /** Rows in the body (JSON lines, or CSV lines less the header). */
  rows: number;
}

/**
 * The file name of a `Content-Disposition` header, base name only: a server names the file,
 * never the directory it lands in.
 */
export function filenameFromDisposition(header: string | null): string | null {
  if (!header) return null;
  const m = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(header);
  if (!m?.[1]) return null;
  let name = m[1].trim();
  try {
    name = decodeURIComponent(name);
  } catch {
    // keep the raw name
  }
  const base = name.split(/[\\/]/).pop() ?? "";
  return base.length > 0 && base !== "." && base !== ".." ? base : null;
}

export function countExportRows(text: string, format: AuditExportFormat): number {
  const lines = text.split(/\r?\n/).filter((l) => l.length > 0).length;
  return format === "csv" ? Math.max(0, lines - 1) : lines;
}

export type Query = Record<string, string | number | null | undefined>;

export interface RawRequestOptions {
  method: "GET" | "POST" | "PUT" | "DELETE";
  path: string;
  query?: Query;
  body?: unknown;
  accept?: string;
  signal?: AbortSignal;
}

/** Route path with `:param` placeholders filled from `params`, URL-encoded. */
export function routePath(route: keyof typeof DAEMON_ROUTES, params: Record<string, string> = {}) {
  const spec = DAEMON_ROUTES[route];
  const afterVerb = spec.slice(spec.indexOf(" ") + 1);
  const pathOnly = afterVerb.split(/[ ?]/)[0] ?? afterVerb;
  return pathOnly.replace(/:([A-Za-z]+)/g, (_m, name: string) => {
    const value = params[name];
    if (value === undefined) throw new Error(`route ${route}: missing param ${name}`);
    return encodeURIComponent(value);
  });
}

export interface DaemonClient {
  readonly config: DaemonConfig;
  /** Absolute URL for a path and query; `withToken` adds the bearer token for EventSource. */
  url(path: string, query?: Query, withToken?: boolean): string;
  /** Low level request; returns the raw Response. Used by the SSE and chat-stream helpers. */
  raw(options: RawRequestOptions): Promise<Response>;

  health(signal?: AbortSignal): Promise<HealthView>;
  /**
   * d1109-run-visible (V-1): `GET /running`, what runs now in the daemon's words (the header's
   * bar, Home, the Overview, Talk); [] when nothing runs or waits.
   */
  running(signal?: AbortSignal): Promise<RunningView[]>;
  me(signal?: AbortSignal): Promise<HumanView>;
  agents(signal?: AbortSignal): Promise<AgentView[]>;
  /**
   * Settings -> Your agent (U-025): `POST /agents/:id/rename`, the human's principal agent
   * under a new name; the daemon trims and checks it and answers the agent as `/agents` lists it.
   */
  renameAgent(id: string, name: string): Promise<AgentView>;
  projects(signal?: AbortSignal): Promise<ProjectCard[]>;
  createProject(body: CreateProjectBody): Promise<ProjectCard>;
  /**
   * The project's plan from its brief (U-046): drafting, waiting in the Inbox, or failed with
   * the reason (`GET /projects/:id/intake`).
   */
  intakeStatus(projectId: string, signal?: AbortSignal): Promise<IntakeStatusView>;
  /** Retry a failed plan (U-046): drafted again in the background; answers `drafting`. */
  retryIntake(projectId: string): Promise<IntakeStatusView>;
  /**
   * w8g-journey-tail (W8f-left-42): Close on the "Nothing new to plan: ..." line (`POST
   * /projects/:id/intake/close`); the daemon records it and answers the status (`closed: true`).
   */
  closeIntakeNote(projectId: string): Promise<IntakeStatusView>;
  /**
   * d1109-onerepo-link (OR-08): a new brief for a project that exists (the New project offer's
   * Add to it): the intake plans only the new work and files its plan card in the Inbox
   * (`POST /projects/:id/intake`, 202).
   */
  proposeIntake(projectId: string, body: { brief: string }): Promise<IntakeProposalView>;
  /**
   * w8-together (L4i-left-48): Add to it. `POST /projects/:id/intake` with `background: true`
   * answers at once with the status (`drafting`); the plan card comes when the model is done.
   */
  proposeIntakeInBackground(projectId: string, body: { brief: string }): Promise<IntakeStatusView>;
  project(id: string, signal?: AbortSignal): Promise<ProjectCard>;
  projectSummary(id: string, signal?: AbortSignal): Promise<ProjectSummary>;
  /**
   * A project's conversation (design §3.9), or with `null` the one outside any project: the
   * turns the Chat tab and Talk show and the change still waiting for a yes.
   */
  conversation(projectId: string | null, signal?: AbortSignal): Promise<ConversationView>;
  /**
   * d1109-chat-depth: Stop on an answer being made (`POST /chat/turns/:id/stop`): its runs end,
   * the changes it made stay with their Undo; `{stopped: false}` when it had ended already.
   */
  stopChatTurn(turnId: string, humanId?: string): Promise<ChatStopView>;
  /** d1109-chat-depth: Answer now on a longer answer: its next step answers from what it has. */
  answerNow(turnId: string): Promise<ChatAnswerNowView>;
  // Read aloud (spec A.6, L.6; ADR 0063): the daemon's voice provider reads a summary;
  // `lib/speech.ts` follows the utterance's stream and plays the frames.
  speakProject(id: string, body?: SpeakBody): Promise<SpeakView>;
  speakSession(id: string, body?: SpeakBody): Promise<SpeakView>;
  speak(id: string, signal?: AbortSignal): Promise<SpeakView>;
  cancelSpeak(id: string): Promise<SpeakView>;
  tasks(
    projectId: string,
    filter?: { status?: string; limit?: number },
    signal?: AbortSignal,
  ): Promise<TaskView[]>;
  /** New task: the task and the change log entry with its Undo (design §3.5). */
  createTask(projectId: string, body: CreateTaskInput): Promise<TaskTransitionView>;
  /** The task after the move, and the change log entry it wrote with its Undo (U-061). */
  transitionTask(taskId: string, body: TransitionTaskBody): Promise<TaskTransitionView>;
  /**
   * A person's action on the Tasks tab (design §3.5): make ready, pause, resume, stop, try
   * again, go ahead without answers, cancel, reopen, redo; the task and its Undo.
   */
  taskAction(taskId: string, body: TaskActionBody): Promise<TaskTransitionView>;
  /**
   * "Take this work out" on a merged task (merged-actions): a pull request that reverts its merge,
   * waiting for the person to merge it; or why not, or the conflict with later work.
   */
  takeOutTask(taskId: string, opts?: { byHand?: boolean }): Promise<TaskTakeOutAnswer>;
  /** What that would do, for the question before it: nothing changes. */
  takeOutLook(taskId: string, signal?: AbortSignal): Promise<TaskTakeOutLook>;
  /** "Put it back": of the project's folder at once, on GitHub by a pull request to merge. */
  putBackTask(taskId: string): Promise<TaskTakeOutAnswer>;
  /** ADR 0135: bring the project's folder and its GitHub repository in step now. */
  bringInStep(projectId: string): Promise<ProjectCard>;
  /** ADR 0138: what a start in the cloud would do, the start itself and its stop. */
  cloudCheck(projectId: string, signal?: AbortSignal): Promise<CloudCheckView>;
  startCloud(projectId: string, limitUsdMicro: number): Promise<CloudWorkAnswer>;
  stopCloud(projectId: string): Promise<CloudWorkAnswer>;
  giveUpCloud(projectId: string): Promise<CloudWorkAnswer>;
  /** Edit: the fields that change, the version the drawer showed; the task and its Undo. */
  updateTask(taskId: string, body: UpdateTaskInput): Promise<TaskTransitionView>;
  /** The task drawer: what it asks, waits for, its runs, review and open cards. */
  task(taskId: string, signal?: AbortSignal): Promise<TaskDetailView>;
  /** A screenshot the critic's review of the task kept (ADR 0104), named as the review names it. */
  taskEvidence(taskId: string, file: string, signal?: AbortSignal): Promise<TaskEvidenceFileView>;
  /** The tasks a task waits on, all of them (U-040); refused for an unknown, cancelled or circular one. */
  setTaskDependencies(
    taskId: string,
    body: z.input<typeof SetTaskDependenciesBodySchema>,
  ): Promise<TaskTransitionView>;
  /** What a session started now would plan: runnable, left out for budget, waiting (U-040). */
  startCheck(
    projectId: string,
    /**
     * w8j-start-truth (W8j-chf-queuedstart): `budgetUsdMicro` is the amount the person typed;
     * `continues` the session a Continue goes on with (its tasks, on what it had left).
     */
    filter?: { budgetUsdMicro?: number; continues?: string },
    signal?: AbortSignal,
  ): Promise<StartCheckView>;
  runs(projectId: string, filter?: { limit?: number }, signal?: AbortSignal): Promise<RunView[]>;
  /** The project's story for the Timeline tab (ADR 0129). */
  timeline(projectId: string, signal?: AbortSignal): Promise<ProjectTimelineView>;
  /** Current decisions of a project (answered questions the agent never asks again). */
  decisions(projectId: string, signal?: AbortSignal): Promise<DecisionView[]>;
  /** What the other agents on the project are doing. */
  peers(projectId: string, signal?: AbortSignal): Promise<PeerFeedView>;
  sessions(
    filter?: { agentId?: string; projectId?: string; status?: string },
    signal?: AbortSignal,
  ): Promise<SessionView[]>;
  /** The start's outcome and, once its run has made it, the session (U-003). */
  startSession(body: StartSessionInput): Promise<StartSessionView>;
  /**
   * `POST /projects/:id/continuation/cancel` (d1109-starts-engine S-10): Cancel on the person's
   * session that waits to go on after its Claude credential; nothing starts at the reset.
   */
  cancelContinuation(projectId: string): Promise<ContinuationCancelView>;
  session(id: string, signal?: AbortSignal): Promise<SessionView>;
  sessionEvents(id: string, afterSeq?: number, signal?: AbortSignal): Promise<EventView[]>;
  stopSession(id: string, reason?: string): Promise<SessionView>;
  /** `POST /sessions/:id/pause`: Stop after this task (design §3.7). */
  pauseSession(id: string): Promise<SessionView>;
  /**
   * `GET /projects/:id/sessions` (d1109-sessions, ADR 0116): the project's Sessions list, the
   * working ones on top, then the ended ones newest first, a page at a time (`before` is the
   * page before's `next`).
   */
  projectSessions(
    projectId: string,
    page?: { before?: string | null; limit?: number },
    signal?: AbortSignal,
  ): Promise<ProjectSessionsView>;
  /** `GET /sessions/:id/tasks`: the session page's "Tasks in this session" (d1109-sessions). */
  sessionTasks(id: string, signal?: AbortSignal): Promise<SessionTasksView>;
  /**
   * `GET /projects/:id/join-preview` (d1109-onerepo-join OJ-05): the Make one project dialog's
   * facts for the projects that share the project's repository or folder (`withIds`: the others
   * to show; all of them when empty).
   */
  joinPreview(
    projectId: string,
    withIds?: readonly string[],
    signal?: AbortSignal,
  ): Promise<JoinPreviewView>;
  /**
   * `GET /projects/:id/join-preview?together=1` (w8-together, OJ-11): the together form of the
   * dialog for a project whose repository is another Forerunner's project (GitHub read now).
   */
  togetherPreview(projectId: string, signal?: AbortSignal): Promise<JoinPreviewView>;
  kill(body: KillBody): Promise<KillResult>;
  /**
   * `GET /kill` (fixup-w8f-start-money, W8e-left-8): whether sessions are stopped, the projects
   * Stop all stopped, and the month's cap sentence the stopped bar says before Continue where it
   * stopped (`monthPause`).
   */
  killState(signal?: AbortSignal): Promise<KillStateView>;
  resume(): Promise<KillResult>;
  /** `GET /desktop/status`: desktop control's state, with what the indicator shows (S.32). */
  desktopStatus(signal?: AbortSignal): Promise<DesktopStatusView>;
  /** `POST /desktop/revoke`: stop desktop control now; refused until resumed (S.8, S.32). */
  desktopRevoke(reason?: string): Promise<DesktopRevokeView>;
  /** `POST /desktop/resume`: allow desktop control again after a revoke. */
  desktopResume(): Promise<DesktopStatusView>;
  /** `GET /desktop/allowlist/:humanId`: the applications the agent may control (U-060). */
  desktopAllowlist(humanId: string, signal?: AbortSignal): Promise<DesktopAllowlistView>;
  /** `PUT /desktop/allowlist/:humanId`: replace the list (the daemon audits the change). */
  setDesktopAllowlist(
    humanId: string,
    entries: DesktopAllowEntryView[],
  ): Promise<DesktopAllowlistView>;
  inbox(humanId: string, signal?: AbortSignal): Promise<InboxView>;
  answerRequest(requestId: string, body: AnswerRequestInput): Promise<HumanRequestView>;
  markRead(messageId: string): Promise<MessageView>;
  chat(body: ChatRequestBody): Promise<ChatReplyView>;
  // Voice (spec O; the daemon's /voice routes): the conversation panel's push-to-talk turn;
  // `voiceStatus` (declared with the Extensions methods below) says whether voice is available.
  startVoiceSession(body: {
    projectId?: string;
    language?: string;
    mode?: "push_to_talk" | "open_mic";
    /** `text`: the agent replies in text only (no TTS, no audio); default `voice`. */
    replyMode?: "voice" | "text";
  }): Promise<VoiceSessionView>;
  voiceSession(id: string, signal?: AbortSignal): Promise<VoiceSessionView>;
  /**
   * Push-to-talk press (true) or release (false); a press while the agent speaks (or writes,
   * replying in text) barges in. `replyMode` sets how this turn's reply goes out, and the next.
   */
  voicePress(id: string, pressed: boolean, replyMode?: "voice" | "text"): Promise<VoiceSessionView>;
  /** One captured chunk of 16-bit PCM (base64). */
  voiceAudio(id: string, chunk: VoiceAudioBody): Promise<VoiceAudioAckView>;
  /** What the human heard: the player's release-to-speaker first audio of a turn (once per turn). */
  voiceHeard(id: string, body: VoiceHeardBody): Promise<VoiceHeardView>;
  stopVoiceSession(id: string): Promise<VoiceSessionView>;
  costs(
    filter?: { projectId?: string; from?: string; to?: string },
    signal?: AbortSignal,
  ): Promise<CostView>;
  /** Estimate-versus-actual accuracy (spec I.3), shown on the Performance page. */
  costEstimates(signal?: AbortSignal): Promise<EstimateAccuracyView>;
  settings(
    filter?: { scope?: string; scopeId?: string },
    signal?: AbortSignal,
  ): Promise<SettingView[]>;
  /**
   * Model settings per agent mode and per specialist (spec D.4, ADR 0072): model, effort, max
   * tokens, speed mode, timeout with their defaults; temperature only where the provider
   * accepts one. Changes go through `executeCommands` with `model.settings.set`. With a
   * project, each specialist's `runsOn` (U-078) is for that project (its dependencies).
   *
   * `words`: what New task has typed so far (TR-11), so each specialist's `runsOn` says where a
   * task with those words runs.
   */
  modelSettings(
    signal?: AbortSignal,
    projectId?: string,
    words?: { title?: string; outcome?: string; criteria?: string[] },
  ): Promise<ModelSettingsView>;
  /** Merge a patch into a project's settings with a version check. */
  updateProjectSettings(
    projectId: string,
    body: UpdateProjectSettingsBody,
  ): Promise<ProjectSettingsView>;
  /** One GitHub Projects mirror run; 202 while the human decides (MirrorSyncPendingView). */
  mirrorSync(projectId: string, full?: boolean): Promise<MirrorSyncView>;

  // Extensions panel (spec K.6, L.5)
  extensions(filter?: { kind?: string }, signal?: AbortSignal): Promise<ExtensionView[]>;
  extensionCatalog(signal?: AbortSignal): Promise<CatalogView>;
  extension(id: string, signal?: AbortSignal): Promise<ExtensionView>;
  /** 201 when installed at once, 202 (status `pending_approval`) while the human decides. */
  addExtension(body: AddExtensionInput): Promise<ExtensionView>;
  toggleExtension(id: string, enabled: boolean): Promise<ExtensionView>;
  /** A device answer (`confirmation`) for a row the panel confirms (U-026); none: a plain yes. */
  approveExtension(id: string, confirmation?: ApproveExtensionInput): Promise<ExtensionView>;
  denyExtension(id: string): Promise<void>;
  updateExtensionPermissions(
    id: string,
    permissions: UpdatePermissionsInput,
  ): Promise<ExtensionView>;
  removeExtension(id: string): Promise<void>;
  /**
   * skills-run (SK-5, SK-6; ADR 0124): the panel's Skills group. Every skill (each project's
   * repository skills, read now, and the skills added from elsewhere), where each is used, and
   * the agents and projects the "Use in" editor offers.
   */
  skills(signal?: AbortSignal): Promise<SkillsView>;
  /** Where a skill is used; the answer is the row as it now is ("Used in" in words). */
  setSkillUses(key: string, uses: SkillUseView[]): Promise<SkillView>;
  /** A skill's switch; the answer is the row as it now is. */
  toggleSkill(key: string, enabled: boolean): Promise<SkillView>;
  /**
   * skills-find (SK-16..SK-23; ADR 0124 amendment 2026-12-05): the trusted skill sources, the
   * search over them, Fetch with one press, updates and removal. Nothing of these reaches a model.
   */
  skillSources(signal?: AbortSignal): Promise<SkillSourcesView>;
  addSkillSource(address: string, folder?: string | null): Promise<SkillSourceView>;
  removeSkillSource(id: string): Promise<{ removed: string }>;
  refreshSkillSources(): Promise<SkillSourcesView>;
  searchSkills(q: string, signal?: AbortSignal): Promise<SkillSearchView>;
  fetchSkill(body: FetchSkillBody): Promise<SkillView>;
  skillUpdates(signal?: AbortSignal): Promise<SkillUpdatesView>;
  updateSkill(key: string): Promise<SkillView>;
  removeSkill(key: string): Promise<{ removed: string }>;
  /**
   * Voice providers (spec O.4): the pair the next voice session uses and what the panel's
   * `voice-*` rows chose, with the reason for every row that is not in force; the conversation
   * panel (spec O) reads from it whether a voice session can start and why not.
   */
  voiceStatus(signal?: AbortSignal): Promise<VoiceStatusView>;

  // Settings -> Sandbox (Docker) (U-079, ADR 0101); the download's progress is followed with
  // `followSandboxPull` in `api/sandbox.ts`.
  /** The Docker sandbox for full-review tasks: its state, the steps for it, the download. */
  sandboxStatus(signal?: AbortSignal): Promise<SandboxStatusView>;
  /** Check again: a fresh look at Docker and the image. */
  checkSandbox(): Promise<SandboxStatusView>;
  /** Download the sandbox (202): a running download is followed, not started twice. */
  pullSandbox(): Promise<SandboxStatusView>;

  // Updates screen (spec M)
  /** Local state with the last check's result; never asks the release feed. */
  updates(signal?: AbortSignal): Promise<UpdatesView>;
  /** What is known without the network. */
  updatesStatus(signal?: AbortSignal): Promise<UpdatesView>;
  /** The human's "Check for updates": the daemon asks the release feed (network). */
  checkUpdates(): Promise<UpdatesView>;
  /** 202: the daemon stages the version and exits with the restart code. */
  applyUpdate(version?: string): Promise<ApplyUpdateResult>;
  rollbackUpdate(reason?: string): Promise<RollbackResult>;

  // Model watch (spec D.6, M.5)
  modelWatchReports(limit?: number, signal?: AbortSignal): Promise<ModelWatchReportsView>;
  modelWatchLatest(signal?: AbortSignal): Promise<ModelWatchReportView>;
  modelWatchReport(id: string, signal?: AbortSignal): Promise<ModelWatchReportView>;
  modelWatchRun(): Promise<ModelWatchRunView>;
  modelWatchAnswer(id: string, body: ModelWatchAnswerInput): Promise<ModelWatchAnswerView>;
  modelWatchSync(): Promise<unknown>;

  // Reviews tab (spec H, K.2): every review with findings, the open count, the grade trend.
  reviews(
    projectId: string,
    filter?: { limit?: number },
    signal?: AbortSignal,
  ): Promise<ReviewsView>;
  taskReviews(taskId: string, signal?: AbortSignal): Promise<ReviewsView>;

  // Memory (spec G, K.5)
  memoryScopes(signal?: AbortSignal): Promise<MemoryScopeView[]>;
  memory(filter: MemoryFilter, signal?: AbortSignal): Promise<MemoryView>;
  updateLesson(id: string, body: UpdateLessonBody): Promise<LessonView>;
  pinLesson(id: string, pinned: boolean): Promise<LessonView>;
  /** Retires the lesson and removes its file; the retired row comes back. */
  deleteLesson(id: string): Promise<LessonView>;
  consolidation(signal?: AbortSignal): Promise<ConsolidationProposalView[]>;
  runConsolidation(): Promise<ConsolidationRunView>;
  // Cross-project sharing (spec G.6): propose, the pending proposals, the offers.
  /** Tags the lesson `general` and proposes it for every project; the critic decides at the next session end. */
  proposeLesson(id: string): Promise<LessonView>;
  memoryPromotions(signal?: AbortSignal): Promise<LessonView[]>;
  memoryOffers(signal?: AbortSignal): Promise<LessonOfferView[]>;
  /** Applied at once: accept pins a copy in the project's memory, dismiss leaves it by relevance. */
  answerOffer(id: string, answer: "accept" | "dismiss"): Promise<LessonOfferView>;

  // Commands and the change log (spec Q): the same registry chat and voice use.
  commandDefs(signal?: AbortSignal): Promise<CommandDefView[]>;
  parseCommand(body: CommandParseBody): Promise<CommandParseView>;
  /** One change card and one change log row; medium risk comes back `pending`. */
  executeCommands(body: CommandExecuteBody): Promise<CommandResultJson>;
  pendingCommands(signal?: AbortSignal): Promise<PendingChangeView[]>;
  confirmCommand(pendingId: string, body: CommandConfirmBody): Promise<CommandResultJson>;
  cancelCommand(pendingId: string): Promise<CommandResultJson>;
  changes(
    filter?: { projectId?: string; undoable?: boolean; limit?: number },
    signal?: AbortSignal,
  ): Promise<ChangeLogView[]>;
  undoChange(changeId: string): Promise<CommandResultJson>;

  // Agent email (spec S.15, S.28, S.29, T.14; ADR 0066): the Settings -> Capabilities -> Email
  // page; a daemon without the routes shows the "route not available" state.
  emailSettings(agentId: string, signal?: AbortSignal): Promise<EmailSettingsView>;
  updateEmailSettings(agentId: string, body: EmailSettingsPatchBody): Promise<EmailSettingsView>;
  emailSent(
    agentId: string,
    filter?: { limit?: number; since?: string },
    signal?: AbortSignal,
  ): Promise<EmailSentView>;
  pauseEmail(agentId: string): Promise<EmailPausedView>;
  resumeEmail(agentId: string): Promise<EmailPausedView>;
  rotateEmailMarker(agentId: string): Promise<EmailMarkerView>;
  emailCommands(
    agentId: string,
    filter?: { limit?: number },
    signal?: AbortSignal,
  ): Promise<EmailCommandsView>;

  // Cloud runner vault unlock (spec S.12, ADR 0068): the daemon holds the OS keyring and
  // wraps the runner's vault key to the challenge; the key never crosses this API.
  runnerKeyStatus(runnerId: string, signal?: AbortSignal): Promise<RunnerKeyStatusView>;
  wrapRunnerKey(body: RunnerUnlockWrapBody): Promise<RunnerUnlockAnswerView>;
  // The project page's panels (U-004 to U-006); pages still degrade when `isRouteMissing(error)`.
  queue(
    projectId: string,
    filter?: { status?: string },
    signal?: AbortSignal,
  ): Promise<QueueItemView[]>;
  enqueue(projectId: string, body: EnqueueInput): Promise<QueueItemView>;
  dismissQueueItem(id: string): Promise<QueueItemView>;
  milestones(projectId: string, signal?: AbortSignal): Promise<MilestoneView[]>;
  changeMilestone(id: string, body: ChangeMilestoneInput): Promise<MilestoneView>;
  dataAssets(projectId: string, signal?: AbortSignal): Promise<DataAssetView[]>;
  registerDataAsset(projectId: string, body: RegisterDataAssetInput): Promise<DataAssetView>;
  removeDataAsset(id: string): Promise<void>;
  importProject(projectId: string, body: ImportInput): Promise<ImportResultView>;
  docs(projectId: string, signal?: AbortSignal): Promise<DocView[]>;
  doc(projectId: string, path: string, signal?: AbortSignal): Promise<DocContentView>;
  /** The Files tab (design §3.10): the project's folder and what is in it, read-only. */
  projectFiles(projectId: string, signal?: AbortSignal): Promise<ProjectFilesView>;
  /**
   * A repository project's pull requests that wait for the person, with the repository's page
   * (design §3.4 "Your files", ADR 0106); read from the git host when asked.
   */
  projectPullRequests(projectId: string, signal?: AbortSignal): Promise<ProjectPullRequestsView>;
  /** w8-github-feed: the 'On GitHub' block (`GET /projects/:id/github`). */
  onGitHub(projectId: string, signal?: AbortSignal): Promise<OnGitHubView>;
  /**
   * The person's Merge on the Overview (merge-in-app): answered at once, the merges then run in
   * dependency order in the daemon; read `projectPullRequests` again to follow them.
   */
  mergePullRequest(projectId: string, number: number): Promise<PullRequestMergeAnswer>;
  /**
   * "Open this version" on a waiting pull request (merged-actions): its files in a folder on
   * this computer, replacing the project's earlier preview; the answer names the folder.
   */
  previewPullRequest(projectId: string, number: number): Promise<PullRequestPreviewAnswer>;
  /** One file of the project's folder, its text inline (null when it is not text). */
  projectFile(
    projectId: string,
    path: string,
    signal?: AbortSignal,
  ): Promise<ProjectFileContentView>;
  /** The Performance view (spec D.7, D.19); `days` is the window, 7 by default, at most 90. */
  performance(
    filter?: { projectId?: string; days?: number },
    signal?: AbortSignal,
  ): Promise<PerformanceView>;
  /**
   * The audit log as a file (spec S.9): the daemon streams it in pages; the body comes back
   * whole with the name the daemon gave it, ready for `saveTextFile`.
   */
  auditExport(filter?: AuditExportFilter, signal?: AbortSignal): Promise<AuditExportFile>;

  // Source discovery (spec A.4): connected sources, scans, proposals, accept and remove.
  sources(signal?: AbortSignal): Promise<SourceView[]>;
  addSource(body: AddSourceBody): Promise<SourceView>;
  scanSource(id: string): Promise<ScanResultView>;
  sourceCandidates(
    id: string,
    filter?: { status?: SourceCandidateStatus },
    signal?: AbortSignal,
  ): Promise<SourceCandidateView[]>;
  acceptCandidate(id: string, body?: AcceptCandidateBody): Promise<AcceptCandidateView>;
  removeSource(id: string): Promise<RemoveSourceView>;

  // Settings -> Devices (spec R.2): the daemon proxies the state service; the admin token
  // stays in the daemon.
  devices(signal?: AbortSignal): Promise<DeviceListView>;
  startPairing(body?: StartPairingBody): Promise<PairingStartView>;
  revokeDevice(id: string): Promise<RevokeDeviceView>;

  // The setup assistant (ADR 0092): credentials pasted in the app, checked and stored by the
  // daemon like `fr setup`; values go to the daemon once and never come back.
  setupStatus(signal?: AbortSignal): Promise<SetupStatusView>;
  setupProfile(body: SetupProfileBody): Promise<SetupStatusView>;
  setupAnthropic(value: string): Promise<SetupCheckView>;
  setupGitHub(body: SetupGitHubBody): Promise<SetupCheckView>;
  setupFinish(): Promise<SetupFinishView>;

  // Settings -> Claude subscription allowance (U-052), in dollars a month.
  planAllowance(signal?: AbortSignal): Promise<PlanAllowanceView>;
  setPlanAllowance(usdMonthly: number): Promise<PlanAllowanceView>;

  // Settings -> Claude: which to use first (U-078): the person's order of credentials.
  billingOrder(signal?: AbortSignal): Promise<BillingOrderView>;
  setBillingOrder(order: BillingOrderKind[]): Promise<BillingOrderView>;

  // d1109-cred-screens CS-1: Settings -> Basics -> "Which Claude does the work" (a choice goes
  // through executeCommands settings.set credential_policy), and "Stop using it" on a standing yes.
  credentialPolicy(signal?: AbortSignal): Promise<CredentialPolicyView>;
  endCredentialGrant(): Promise<CredentialPolicyView>;

  // The mailbox passwords and cloud voice keys typed in the app (U-054): sent once to the
  // daemon's vault, never read back (the list says only whether each is stored).
  storedSecrets(name?: string, signal?: AbortSignal): Promise<StoredSecretsView>;
  storeSecret(name: string, value: string): Promise<StoreSecretView>;

  /**
   * l4-github-carried (L4-github-130, the owner's decision of 2026-11-18): Close on the
   * Overview's "Cancelled, still open on GitHub" row, answered once GitHub closed that pull
   * request (it can be reopened there); read `projectPullRequests` again for the row's going.
   */
  closePullRequest(projectId: string, number: number): Promise<PullRequestCloseAnswer>;
  /**
   * l4-github-carried (L4e-left-1, owner question OQ-L4e-1's default): Try again beside the
   * take-over's line that says its docs pull request could not be opened.
   */
  retryTakeOver(projectId: string): Promise<TakeOverRetryAnswer>;
}

function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

export function createClient(config: DaemonConfig, fetchImpl?: FetchLike): DaemonClient {
  const doFetch: FetchLike =
    fetchImpl ??
    ((input, init) => {
      if (typeof fetch !== "function") {
        return Promise.reject(new ApiError("ui.network", "fetch is not available", 0));
      }
      return fetch(input, init);
    });

  function url(path: string, query?: Query, withToken = false): string {
    const u = new URL(path, `${config.baseUrl}/`);
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value === undefined || value === null || value === "") continue;
        u.searchParams.set(key, String(value));
      }
    }
    if (withToken && config.token) u.searchParams.set("token", config.token);
    return u.toString();
  }

  async function raw(options: RawRequestOptions): Promise<Response> {
    const headers: Record<string, string> = { Accept: options.accept ?? "application/json" };
    if (config.token) headers.Authorization = `Bearer ${config.token}`;
    const init: RequestInit = { method: options.method, headers };
    if (options.signal) init.signal = options.signal;
    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(options.body);
    }
    try {
      return await doFetch(url(options.path, options.query), init);
    } catch (error) {
      if (isAbort(error)) throw new ApiError("ui.aborted", "request aborted", 0);
      const message = error instanceof Error ? error.message : String(error);
      throw new ApiError("ui.network", `daemon unreachable at ${config.baseUrl}: ${message}`, 0);
    }
  }

  async function errorFromResponse(res: Response): Promise<ApiError> {
    let text = "";
    try {
      text = await res.text();
    } catch {
      text = "";
    }
    try {
      const body = JSON.parse(text) as unknown;
      // The daemon's own routes answer the ErrorBody flat; the capability routes it mounts
      // (email, desktop, Cloudflare) wrap the same fields under `error`.
      const nested = (body as { error?: unknown } | null)?.error;
      const parsed = ErrorBody.safeParse(body).success
        ? ErrorBody.safeParse(body)
        : ErrorBody.safeParse(nested);
      if (parsed.success) {
        return new ApiError(parsed.data.code, parsed.data.message, res.status, parsed.data.details);
      }
    } catch {
      // not JSON
    }
    const message =
      text.trim().length > 0 ? text.slice(0, 200) : res.statusText || "request failed";
    return new ApiError("ui.http_error", `${res.status}: ${message}`, res.status);
  }

  async function request<T>(options: RawRequestOptions, schema: z.ZodType<T>): Promise<T> {
    const res = await raw(options);
    if (!res.ok) throw await errorFromResponse(res);
    let json: unknown;
    try {
      json = await res.json();
    } catch (error) {
      throw new ApiError(
        "ui.invalid_response",
        `daemon returned a body that is not JSON for ${options.method} ${options.path}: ${
          error instanceof Error ? error.message : String(error)
        }`,
        res.status,
      );
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      const issues = parsed.error.issues
        .slice(0, 3)
        .map((i) => `${i.path.join(".") || "<root>"}: ${i.message}`)
        .join("; ");
      throw new ApiError(
        "ui.invalid_response",
        `daemon response for ${options.method} ${options.path} does not match the contract: ${issues}`,
        res.status,
        { issues: parsed.error.issues },
      );
    }
    return parsed.data;
  }

  const get = <T>(path: string, schema: z.ZodType<T>, query?: Query, signal?: AbortSignal) =>
    request({ method: "GET", path, query, signal }, schema);
  const post = <T>(path: string, schema: z.ZodType<T>, body?: unknown) =>
    request({ method: "POST", path, body: body ?? {} }, schema);
  const put = <T>(path: string, schema: z.ZodType<T>, body?: unknown) =>
    request({ method: "PUT", path, body: body ?? {} }, schema);
  const del = <T>(path: string, schema: z.ZodType<T>) =>
    request({ method: "DELETE", path }, schema);

  return {
    config,
    url,
    raw,
    health: (signal) => get(routePath("health"), HealthViewSchema, undefined, signal),
    running: (signal) => get(routePath("running"), RunningList, undefined, signal),
    me: (signal) => get(routePath("me"), HumanViewSchema, undefined, signal),
    agents: (signal) => get(routePath("agents"), AgentList, undefined, signal),
    renameAgent: (id, name) =>
      post(routePath("renameAgent", { id }), AgentViewSchema, { name } satisfies RenameAgentBody),
    projects: (signal) => get(routePath("projects"), ProjectList, undefined, signal),
    createProject: (body) => post(routePath("createProject"), ProjectCardSchema, body),
    intakeStatus: (id, signal) =>
      get(routePath("intakeStatus", { id }), IntakeStatusViewSchema, undefined, signal),
    retryIntake: (id) => post(routePath("intakeRetry", { id }), IntakeStatusViewSchema, {}),
    closeIntakeNote: (id) => post(routePath("intakeClose", { id }), IntakeStatusViewSchema, {}),
    proposeIntake: (id, body) => post(routePath("intake", { id }), IntakeProposalViewSchema, body),
    proposeIntakeInBackground: (id, body) =>
      post(routePath("intake", { id }), IntakeStatusViewSchema, { ...body, background: true }),
    project: (id, signal) =>
      get(routePath("project", { id }), ProjectCardSchema, undefined, signal),
    projectSummary: (id, signal) =>
      get(routePath("projectSummary", { id }), ProjectSummarySchema, undefined, signal),
    stopChatTurn: (turnId, humanId) =>
      post(routePath("chatStop", { id: turnId }), ChatStopViewSchema, humanId ? { humanId } : {}),
    answerNow: (turnId) =>
      post(routePath("chatAnswerNow", { id: turnId }), ChatAnswerNowViewSchema, {}),
    conversation: (projectId, signal) =>
      projectId
        ? get(
            routePath("conversation", { id: projectId }),
            ConversationViewSchema,
            undefined,
            signal,
          )
        : get(routePath("generalConversation"), ConversationViewSchema, undefined, signal),
    speakProject: (id, body) => post(routePath("speakProject", { id }), SpeakViewSchema, body),
    speakSession: (id, body) => post(routePath("speakSession", { id }), SpeakViewSchema, body),
    speak: (id, signal) => get(routePath("speak", { id }), SpeakViewSchema, undefined, signal),
    cancelSpeak: (id) => post(routePath("cancelSpeak", { id }), SpeakViewSchema),
    tasks: (projectId, filter, signal) =>
      get(
        routePath("tasks", { id: projectId }),
        TaskList,
        { status: filter?.status, limit: filter?.limit },
        signal,
      ),
    createTask: (projectId, body) =>
      post(routePath("createTask", { id: projectId }), TaskTransitionViewSchema, body),
    transitionTask: (taskId, body) =>
      post(routePath("transitionTask", { id: taskId }), TaskTransitionViewSchema, body),
    takeOutTask: (taskId, opts = {}) =>
      post(routePath("takeOutTask", { id: taskId }), TaskTakeOutAnswerSchema, opts),
    takeOutLook: (taskId, signal) =>
      get(routePath("takeOutLook", { id: taskId }), TaskTakeOutLookSchema, undefined, signal),
    putBackTask: (taskId) =>
      post(routePath("putBackTask", { id: taskId }), TaskTakeOutAnswerSchema, {}),
    cloudCheck: (projectId, signal) =>
      get(routePath("cloudCheck", { id: projectId }), CloudCheckViewSchema, undefined, signal),
    startCloud: (projectId, limitUsdMicro) =>
      post(routePath("startCloud", { id: projectId }), CloudWorkAnswerSchema, { limitUsdMicro }),
    stopCloud: (projectId) =>
      post(routePath("stopCloud", { id: projectId }), CloudWorkAnswerSchema, {}),
    giveUpCloud: (projectId) =>
      post(routePath("giveUpCloud", { id: projectId }), CloudWorkAnswerSchema, {}),
    bringInStep: (projectId) =>
      post(routePath("bringInStep", { id: projectId }), ProjectCardSchema, {}),
    taskAction: (taskId, body) =>
      post(routePath("taskAction", { id: taskId }), TaskTransitionViewSchema, body),
    updateTask: (taskId, body) =>
      put(routePath("updateTask", { id: taskId }), TaskTransitionViewSchema, body),
    task: (taskId, signal) =>
      get(routePath("task", { id: taskId }), TaskDetailViewSchema, undefined, signal),
    taskEvidence: (taskId, file, signal) =>
      get(routePath("taskEvidence", { id: taskId }), TaskEvidenceFileViewSchema, { file }, signal),
    setTaskDependencies: (taskId, body) =>
      post(routePath("setTaskDependencies", { id: taskId }), TaskTransitionViewSchema, body),
    startCheck: (projectId, filter, signal) =>
      get(
        routePath("startCheck", { id: projectId }),
        StartCheckViewSchema,
        { budgetUsdMicro: filter?.budgetUsdMicro, continues: filter?.continues },
        signal,
      ),
    runs: (projectId, filter, signal) =>
      get(routePath("runs", { id: projectId }), RunList, { limit: filter?.limit }, signal),
    timeline: (projectId, signal) =>
      get(routePath("timeline", { id: projectId }), ProjectTimelineViewSchema, undefined, signal),
    decisions: (projectId, signal) =>
      get(routePath("decisions", { id: projectId }), DecisionList, undefined, signal),
    peers: (projectId, signal) =>
      get(routePath("peers", { id: projectId }), PeerFeedViewSchema, undefined, signal),
    sessions: (filter, signal) =>
      get(
        routePath("sessions"),
        SessionList,
        { agentId: filter?.agentId, projectId: filter?.projectId, status: filter?.status },
        signal,
      ),
    startSession: (body) => post(routePath("startSession"), StartSessionViewSchema, body),
    cancelContinuation: (projectId) =>
      post(routePath("cancelContinuation", { id: projectId }), ContinuationCancelViewSchema, {}),
    session: (id, signal) =>
      get(routePath("session", { id }), SessionViewSchema, undefined, signal),
    sessionEvents: (id, afterSeq, signal) =>
      get(routePath("sessionEvents", { id }), EventList, { afterSeq }, signal),
    stopSession: (id, reason) =>
      post(routePath("stopSession", { id }), SessionViewSchema, reason ? { reason } : {}),
    pauseSession: (id) => post(routePath("pauseSession", { id }), SessionViewSchema, {}),
    projectSessions: (projectId, page, signal) =>
      get(
        routePath("projectSessions", { id: projectId }),
        ProjectSessionsViewSchema,
        { before: page?.before ?? undefined, limit: page?.limit },
        signal,
      ),
    sessionTasks: (id, signal) =>
      get(routePath("sessionTasks", { id }), SessionTasksViewSchema, undefined, signal),
    joinPreview: (projectId, withIds, signal) =>
      get(
        routePath("joinPreview", { id: projectId }),
        JoinPreviewViewSchema,
        { with: withIds?.length ? withIds.join(",") : undefined },
        signal,
      ),
    togetherPreview: (projectId, signal) =>
      get(
        routePath("joinPreview", { id: projectId }),
        JoinPreviewViewSchema,
        { together: "1" },
        signal,
      ),
    kill: (body) => post(routePath("kill"), KillResult, body),
    killState: (signal) => get(routePath("killState"), KillStateViewSchema, undefined, signal),
    resume: () => post(routePath("resume"), KillResult, {}),
    desktopStatus: (signal) =>
      get(routePath("desktopStatus"), DesktopStatusViewSchema, undefined, signal),
    desktopRevoke: (reason) =>
      post(routePath("desktopRevoke"), DesktopRevokeViewSchema, reason ? { reason } : {}),
    desktopResume: () => post(routePath("desktopResume"), DesktopStatusViewSchema, {}),
    desktopAllowlist: (humanId, signal) =>
      get(
        routePath("desktopAllowlist", { humanId }),
        DesktopAllowlistViewSchema,
        undefined,
        signal,
      ),
    setDesktopAllowlist: (humanId, entries) =>
      put(routePath("setDesktopAllowlist", { humanId }), DesktopAllowlistViewSchema, { entries }),
    inbox: (humanId, signal) => get(routePath("inbox"), InboxViewSchema, { humanId }, signal),
    answerRequest: (requestId, body) =>
      post(routePath("answerRequest", { id: requestId }), HumanRequestViewSchema, body),
    markRead: (messageId) => post(routePath("markRead", { id: messageId }), MessageViewSchema, {}),
    chat: (body) => post(routePath("chat"), ChatReplyViewSchema, body),
    startVoiceSession: (body) => post(routePath("startVoiceSession"), VoiceSessionViewSchema, body),
    voiceSession: (id, signal) =>
      get(routePath("voiceSession", { id }), VoiceSessionViewSchema, undefined, signal),
    voicePress: (id, pressed, replyMode) =>
      post(routePath("voicePress", { id }), VoiceSessionViewSchema, {
        pressed,
        ...(replyMode ? { replyMode } : {}),
      }),
    voiceAudio: (id, chunk) =>
      post(routePath("voiceAudio", { id }), VoiceAudioAckViewSchema, chunk),
    voiceHeard: (id, body) => post(routePath("voiceHeard", { id }), VoiceHeardViewSchema, body),
    stopVoiceSession: (id) =>
      post(routePath("stopVoiceSession", { id }), VoiceSessionViewSchema, {}),
    costs: (filter, signal) =>
      get(
        routePath("costs"),
        CostViewSchema,
        { projectId: filter?.projectId, from: filter?.from, to: filter?.to },
        signal,
      ),
    costEstimates: (signal) =>
      get(routePath("costEstimates"), EstimateAccuracyViewSchema, undefined, signal),
    settings: (filter, signal) =>
      get(
        routePath("settings"),
        SettingList,
        { scope: filter?.scope, scopeId: filter?.scopeId },
        signal,
      ),
    modelSettings: (signal, projectId, words) => {
      const query: Record<string, string> = {};
      if (projectId) query.project = projectId;
      if (words?.title?.trim()) query.title = words.title.trim();
      if (words?.outcome?.trim()) query.outcome = words.outcome.trim();
      const criteria = (words?.criteria ?? []).map((c) => c.trim()).filter(Boolean);
      if (criteria.length) query.criteria = criteria.join("\n");
      return get(
        routePath("modelSettings"),
        ModelSettingsViewSchema,
        Object.keys(query).length ? query : undefined,
        signal,
      );
    },
    updateProjectSettings: (projectId, body) =>
      put(routePath("updateProjectSettings", { id: projectId }), ProjectSettingsViewSchema, body),
    mirrorSync: (projectId, full) =>
      post(routePath("mirrorSync", { id: projectId }), MirrorSyncViewSchema, full ? { full } : {}),

    extensions: (filter, signal) =>
      get(routePath("extensions"), ExtensionList, { kind: filter?.kind }, signal),
    extensionCatalog: (signal) =>
      get(routePath("extensionCatalog"), CatalogViewSchema, undefined, signal),
    extension: (id, signal) =>
      get(routePath("extension", { id }), ExtensionViewSchema, undefined, signal),
    addExtension: (body) => post(routePath("addExtension"), ExtensionViewSchema, body),
    toggleExtension: (id, enabled) =>
      post(routePath("toggleExtension", { id }), ExtensionViewSchema, { enabled }),
    skills: (signal) => get(routePath("skills"), SkillsViewSchema, undefined, signal),
    setSkillUses: (key, uses) => put(routePath("skillUses", { key }), SkillViewSchema, { uses }),
    toggleSkill: (key, enabled) =>
      post(routePath("toggleSkill", { key }), SkillViewSchema, { enabled }),
    skillSources: (signal) =>
      get(routePath("skillSources"), SkillSourcesViewSchema, undefined, signal),
    addSkillSource: (address, folder) =>
      post(routePath("addSkillSource"), SkillSourceViewSchema, {
        address,
        ...(folder ? { folder } : {}),
      }),
    removeSkillSource: (id) =>
      del(routePath("removeSkillSource", { id }), z.object({ removed: z.string() })),
    refreshSkillSources: () => post(routePath("refreshSkillSources"), SkillSourcesViewSchema),
    searchSkills: (q, signal) =>
      get(routePath("searchSkills"), SkillSearchViewSchema, { q }, signal),
    fetchSkill: (body) => post(routePath("fetchSkill"), SkillViewSchema, body),
    skillUpdates: (signal) =>
      get(routePath("skillUpdates"), SkillUpdatesViewSchema, undefined, signal),
    updateSkill: (key) => post(routePath("updateSkill", { key }), SkillViewSchema),
    removeSkill: (key) => del(routePath("removeSkill", { key }), z.object({ removed: z.string() })),
    approveExtension: (id, confirmation) =>
      post(routePath("approveExtension", { id }), ExtensionViewSchema, confirmation ?? {}),
    denyExtension: async (id) => {
      await post(routePath("denyExtension", { id }), OkView, {});
    },
    voiceStatus: (signal) =>
      get(routePath("voiceStatus"), VoiceStatusViewSchema, undefined, signal),
    sandboxStatus: (signal) =>
      get(routePath("sandboxStatus"), SandboxStatusViewSchema, undefined, signal),
    checkSandbox: () => post(routePath("checkSandbox"), SandboxStatusViewSchema),
    pullSandbox: () => post(routePath("pullSandbox"), SandboxStatusViewSchema),
    updateExtensionPermissions: (id, permissions) =>
      put(routePath("extensionPermissions", { id }), ExtensionViewSchema, { permissions }),
    removeExtension: async (id) => {
      await del(routePath("removeExtension", { id }), OkView);
    },

    updates: (signal) => get(routePath("updates"), UpdatesViewSchema, undefined, signal),
    updatesStatus: (signal) =>
      get(routePath("updatesStatus"), UpdatesViewSchema, undefined, signal),
    checkUpdates: () => post(routePath("checkUpdates"), UpdatesViewSchema, {}),
    applyUpdate: (version) =>
      post(routePath("applyUpdate"), ApplyUpdateResultSchema, version ? { version } : {}),
    rollbackUpdate: (reason) =>
      post(routePath("rollbackUpdate"), RollbackResultSchema, reason ? { reason } : {}),

    modelWatchReports: (limit, signal) =>
      get(routePath("modelWatchReports"), ModelWatchReportsViewSchema, { limit }, signal),
    modelWatchLatest: (signal) =>
      get(routePath("modelWatchLatest"), ModelWatchReportViewSchema, undefined, signal),
    modelWatchReport: (id, signal) =>
      get(routePath("modelWatchReport", { id }), ModelWatchReportViewSchema, undefined, signal),
    modelWatchRun: () => post(routePath("modelWatchRun"), ModelWatchRunViewSchema, {}),
    modelWatchAnswer: (id, body) =>
      post(routePath("modelWatchAnswer", { id }), ModelWatchAnswerViewSchema, body),
    modelWatchSync: () => post(routePath("modelWatchSync"), ModelWatchSyncView, {}),

    reviews: (projectId, filter, signal) =>
      get(
        routePath("reviews", { id: projectId }),
        ReviewsViewSchema,
        { limit: filter?.limit },
        signal,
      ),
    taskReviews: (taskId, signal) =>
      get(routePath("taskReviews", { id: taskId }), ReviewsViewSchema, undefined, signal),
    memoryScopes: (signal) => get(routePath("memoryScopes"), MemoryScopeList, undefined, signal),
    memory: (filter, signal) =>
      get(
        routePath("memory"),
        MemoryViewSchema,
        {
          scope: filter.scope,
          agentId: filter.agentId,
          projectId: filter.projectId,
          q: filter.q,
          tag: filter.tag,
          status: filter.status,
          limit: filter.limit,
        },
        signal,
      ),
    updateLesson: (id, body) => put(routePath("updateLesson", { id }), LessonViewSchema, body),
    pinLesson: (id, pinned) => post(routePath("pinLesson", { id }), LessonViewSchema, { pinned }),
    deleteLesson: (id) => del(routePath("deleteLesson", { id }), LessonViewSchema),
    consolidation: (signal) =>
      get(routePath("consolidation"), ConsolidationList, undefined, signal),
    runConsolidation: () => post(routePath("runConsolidation"), ConsolidationRunViewSchema, {}),
    proposeLesson: (id) => post(routePath("proposeLesson", { id }), LessonViewSchema, {}),
    memoryPromotions: (signal) => get(routePath("memoryPromotions"), LessonList, undefined, signal),
    memoryOffers: (signal) => get(routePath("memoryOffers"), OfferList, undefined, signal),
    answerOffer: (id, answer) =>
      post(routePath("answerOffer", { id }), LessonOfferViewSchema, { answer }),
    commandDefs: (signal) => get(routePath("commands"), CommandDefList, undefined, signal),
    parseCommand: (body) => post(routePath("parseCommand"), CommandParseViewSchema, body),
    executeCommands: (body) => post(routePath("executeCommands"), CommandResultViewSchema, body),
    pendingCommands: (signal) =>
      get(routePath("pendingCommands"), PendingChangeList, undefined, signal),
    confirmCommand: (pendingId, body) =>
      post(routePath("confirmCommand", { id: pendingId }), CommandResultViewSchema, body),
    cancelCommand: (pendingId) =>
      post(routePath("cancelCommand", { id: pendingId }), CommandResultViewSchema, {}),
    changes: (filter, signal) =>
      get(
        routePath("changes"),
        ChangeLogList,
        {
          projectId: filter?.projectId,
          undoable: filter?.undoable ? "true" : undefined,
          limit: filter?.limit,
        },
        signal,
      ),
    undoChange: (changeId) =>
      post(routePath("undoChange", { id: changeId }), CommandResultViewSchema, {}),
    emailSettings: (agentId, signal) =>
      get(routePath("emailSettings", { agentId }), EmailSettingsViewSchema, undefined, signal),
    updateEmailSettings: (agentId, body) =>
      put(routePath("updateEmailSettings", { agentId }), EmailSettingsViewSchema, body),
    emailSent: (agentId, filter, signal) =>
      get(
        routePath("emailSent", { agentId }),
        EmailSentViewSchema,
        { limit: filter?.limit, since: filter?.since },
        signal,
      ),
    pauseEmail: (agentId) => post(routePath("pauseEmail", { agentId }), EmailPausedViewSchema, {}),
    resumeEmail: (agentId) =>
      post(routePath("resumeEmail", { agentId }), EmailPausedViewSchema, {}),
    rotateEmailMarker: (agentId) =>
      post(routePath("rotateEmailMarker", { agentId }), EmailMarkerViewSchema, {}),
    emailCommands: (agentId, filter, signal) =>
      get(
        routePath("emailCommands", { agentId }),
        EmailCommandsViewSchema,
        { limit: filter?.limit },
        signal,
      ),
    runnerKeyStatus: (runnerId, signal) =>
      get(routePath("runnerKeyStatus", { runnerId }), RunnerKeyStatusViewSchema, undefined, signal),
    wrapRunnerKey: (body) => post(routePath("wrapRunnerKey"), RunnerUnlockAnswerViewSchema, body),
    queue: (projectId, filter, signal) =>
      get(routePath("queue", { id: projectId }), QueueList, { status: filter?.status }, signal),
    enqueue: (projectId, body) =>
      post(routePath("enqueue", { id: projectId }), QueueItemViewSchema, body),
    dismissQueueItem: (id) => post(routePath("dismissQueueItem", { id }), QueueItemViewSchema, {}),
    milestones: (projectId, signal) =>
      get(routePath("milestones", { id: projectId }), MilestoneList, undefined, signal),
    changeMilestone: (id, body) =>
      post(routePath("changeMilestone", { id }), MilestoneViewSchema, body),
    dataAssets: (projectId, signal) =>
      get(routePath("dataAssets", { id: projectId }), DataAssetList, undefined, signal),
    registerDataAsset: (projectId, body) =>
      post(routePath("registerDataAsset", { id: projectId }), DataAssetViewSchema, body),
    removeDataAsset: async (id) => {
      await del(routePath("removeDataAsset", { id }), OkView);
    },
    // The daemon's import (U-006): the locator travels as `locator`, which it reads as the path.
    importProject: (projectId, body) =>
      post(routePath("importData", { id: projectId }), ImportResultViewSchema, {
        source: body.source,
        locator: body.locator,
      }),
    docs: (projectId, signal) =>
      get(routePath("docs", { id: projectId }), DocList, undefined, signal),
    doc: (projectId, path, signal) =>
      get(routePath("doc", { id: projectId, path }), DocContentViewSchema, undefined, signal),
    projectFiles: (projectId, signal) =>
      get(routePath("projectFiles", { id: projectId }), ProjectFilesViewSchema, undefined, signal),
    projectPullRequests: (projectId, signal) =>
      get(
        routePath("projectPullRequests", { id: projectId }),
        ProjectPullRequestsViewSchema,
        undefined,
        signal,
      ),
    onGitHub: (projectId, signal) =>
      get(routePath("onGitHub", { id: projectId }), OnGitHubViewSchema, undefined, signal),
    mergePullRequest: (projectId, number) =>
      post(
        routePath("mergePullRequest", { id: projectId, number: String(number) }),
        PullRequestMergeAnswerSchema,
        {},
      ),
    previewPullRequest: (projectId, number) =>
      post(
        routePath("previewPullRequest", { id: projectId, number: String(number) }),
        PullRequestPreviewAnswerSchema,
        {},
      ),
    projectFile: (projectId, path, signal) =>
      get(
        routePath("projectFile", { id: projectId, path }),
        ProjectFileContentViewSchema,
        undefined,
        signal,
      ),
    performance: (filter, signal) =>
      get(
        routePath("performance"),
        PerformanceViewSchema,
        { projectId: filter?.projectId, days: filter?.days },
        signal,
      ),
    sources: (signal) => get(routePath("sources"), SourceList, undefined, signal),
    addSource: (body) => post(routePath("addSource"), SourceViewSchema, body),
    scanSource: (id) => post(routePath("scanSource", { id }), ScanResultViewSchema, {}),
    sourceCandidates: (id, filter, signal) =>
      get(
        routePath("sourceCandidates", { id }),
        SourceCandidateList,
        { status: filter?.status },
        signal,
      ),
    acceptCandidate: (id, body) =>
      post(routePath("acceptCandidate", { id }), AcceptCandidateViewSchema, body ?? {}),
    removeSource: (id) => del(routePath("removeSource", { id }), RemoveSourceViewSchema),
    devices: (signal) => get(routePath("devices"), DeviceListViewSchema, undefined, signal),
    startPairing: (body) => post(routePath("startPairing"), PairingStartViewSchema, body ?? {}),
    revokeDevice: (id) => post(routePath("revokeDevice", { id }), RevokeDeviceViewSchema, {}),
    setupStatus: (signal) =>
      get(routePath("setupStatus"), SetupStatusViewSchema, undefined, signal),
    setupProfile: (body) => post(routePath("setupProfile"), SetupStatusViewSchema, body),
    setupAnthropic: (value) => post(routePath("setupAnthropic"), SetupCheckViewSchema, { value }),
    setupGitHub: (body) => post(routePath("setupGitHub"), SetupCheckViewSchema, body),
    setupFinish: () => post(routePath("setupFinish"), SetupFinishViewSchema, {}),
    planAllowance: (signal) =>
      get(routePath("planAllowance"), PlanAllowanceViewSchema, undefined, signal),
    setPlanAllowance: (usdMonthly) =>
      post(routePath("setPlanAllowance"), PlanAllowanceViewSchema, { usdMonthly }),
    billingOrder: (signal) =>
      get(routePath("billingOrder"), BillingOrderViewSchema, undefined, signal),
    setBillingOrder: (order) =>
      post(routePath("setBillingOrder"), BillingOrderViewSchema, { order }),
    credentialPolicy: (signal) =>
      get(routePath("credentialPolicy"), CredentialPolicyViewSchema, undefined, signal),
    endCredentialGrant: () => post(routePath("endCredentialGrant"), CredentialPolicyViewSchema, {}),
    storedSecrets: (name, signal) =>
      get(routePath("storedSecrets"), StoredSecretsViewSchema, name ? { name } : undefined, signal),
    storeSecret: (name, value) =>
      post(routePath("storeSecret"), StoreSecretViewSchema, { name, value }),
    closePullRequest: (projectId, number) =>
      post(
        routePath("closePullRequest", { id: projectId, number: String(number) }),
        PullRequestCloseAnswerSchema,
        {},
      ),
    retryTakeOver: (projectId) =>
      post(routePath("retryTakeOver", { id: projectId }), TakeOverRetryAnswerSchema, {}),
    auditExport: async (filter, signal) => {
      const format: AuditExportFormat = filter?.format ?? "jsonl";
      const res = await raw({
        method: "GET",
        path: routePath("auditExport"),
        query: {
          agentId: filter?.agentId,
          sessionId: filter?.sessionId,
          from: filter?.from,
          to: filter?.to,
          format,
        },
        accept: format === "csv" ? "text/csv" : "application/x-ndjson",
        signal,
      });
      if (!res.ok) throw await errorFromResponse(res);
      const text = await res.text();
      return {
        filename:
          filenameFromDisposition(res.headers.get("content-disposition")) ??
          `forerunner-audit.${format}`,
        contentType:
          res.headers.get("content-type") ??
          (format === "csv" ? "text/csv" : "application/x-ndjson"),
        text,
        rows: countExportRows(text, format),
      };
    },
  };
}

/** The background service did not answer (U-071: said as the person reads it). */
export const NOT_REACHABLE = "Forerunner's background service does not answer.";
/** The background service refused this window's key (a 401, e.g. after a restart). */
export const TOKEN_REFUSED =
  "Forerunner's background service refused this window's key: close Forerunner and open it again.";

/** Plain-language message for a banner; never leaks the token or the stack. */
export function describeError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "ui.network") return NOT_REACHABLE;
    if (error.status === 401) return TOKEN_REFUSED;
    // A typed 403 (a scope the human may not read, a grant that needs approval) keeps its
    // message; an untyped one is the token.
    if (error.status === 403 && (error.code === "ui.http_error" || error.code === "unauthorized")) {
      return TOKEN_REFUSED;
    }
    return error.message;
  }
  if (error instanceof Error) return error.message;
  return String(error);
}
