import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { existsSync as fileExists, mkdirSync } from "node:fs";
import {
  aboutUsd,
  type BillingSource,
  type BillingSourceProbe,
  BUILTIN_PRICING,
  CapChecker,
  type CapCheckOptions,
  CostLedger,
  credentialPolicyOf,
  DEFAULT_MONTHLY_CAP_USD,
  defaultSessionCapUsdMicro,
  grantOf,
  loadPricing,
  PRICING_FILE_NAME,
  type PricingTable,
  usdMicro,
  usdWords,
  WEB_SEARCH_RESULT_TOKENS,
  WEB_SEARCH_USD_MICRO,
} from "@forerunner/billing";
import {
  type email as agentEmail,
  browser,
  cloudflare,
  desktop,
  type GitHost,
  GitHubHost,
  GitOps,
  gitAuthFor,
  githubHostForSecretRef,
  LOCAL_ONLY_DIR,
  MemoryGitHost,
  MIRROR_APPROVE_OPTION,
  type MirrorApprovalAnswer,
  type MirrorApprovalRequest,
  type MirrorHumanPort,
  type MirrorRunResult,
  mirrorSettingsOf,
  mirrorStartHandler,
  ProjectsMirror,
  PrTaskExecutor,
  type RepoRef,
  resolveGitToken,
  scheduleMirror,
  web,
} from "@forerunner/capabilities";
import { type CommandCall, removedProjectRefusal } from "@forerunner/commands";
import { criticSettingsOf } from "@forerunner/critic";
import {
  type AppDirs,
  appDirs,
  type Clock,
  currentPlatform,
  type ErrorCode,
  errorMessage,
  ForerunnerError,
  join,
  log,
  newId,
  osFacts,
  type Platform,
  redact as redactLogText,
  run as runProcess,
  safeSegment,
  systemClock,
} from "@forerunner/platform";
import {
  type DeviceRow,
  type HumanRow,
  type JsonObject,
  type JsonValue,
  type NewAuditLog,
  openStore,
  type ProjectRow,
  REVIEW_VERDICTS,
  type ReviewVerdict,
  type StateStore,
  type TaskRow,
  type TaskSkillsSeen,
} from "@forerunner/state";

import {
  ensureInstallWrapKey,
  openVault,
  parseSecretRef,
  redactValues,
  SecretResolver,
  type Vault,
} from "@forerunner/vault";
import { claudeCodeToolNames } from "../agent/cc-tools.ts";
import { LoopAgentDriver, type RunEvent, type RunPricing } from "../agent/loop.ts";
import { type QueryLike, SdkAgentDriver, type SdkToolServerFactory } from "../agent/sdk.ts";
import { ToolRegistry, type ToolSpec } from "../agent/tools.ts";
import { createCloudApi } from "../cloud/api.ts";
import { withCloudWork } from "../cloud/executor.ts";
import { CLOUD_NEEDS_KEY_LINE, cloudCheckView, cloudFacts, cloudWorkView } from "../cloud/view.ts";
import {
  CLOUD_LOOK_MS,
  CLOUD_SHOWN_MS,
  type CloudPort,
  type CloudWiring,
  createCloudWork,
  pickNow,
} from "../cloud/wire.ts";
import type { CloudWork } from "../cloud/work.ts";
import {
  DEFAULT_HEADROOM_PORT,
  type HeadroomPort,
  headroomFromEnv,
  ManagedHeadroomProcess,
} from "../context/headroom.ts";
import { ContextManager } from "../context/manager.ts";
import { contextSettingsFrom } from "../context/pipeline.ts";
import { ConversationAgent } from "../conversation/agent.ts";
import { arrivedText, ChatTurns } from "../conversation/chat-turns.ts";
import { conversationOfCard } from "../conversation/transcript.ts";
import { DataAssets } from "../data/assets.ts";
import { DataImporter } from "../data/import.ts";
import { registerDataTools } from "../data/tools.ts";
import type { DataLimits } from "../data/types.ts";
import { DeviceManager } from "../devices/index.ts";
import type { OuterLine } from "../enforcement/budget.ts";
import type { EnforcementHooks, HookDeps, RunBilling, RunContext } from "../enforcement/hooks.ts";
import { clearKillRequest, KillFileWatcher, writeKillRequest } from "../enforcement/killfile.ts";
import { KillSwitch } from "../enforcement/killswitch.ts";
import type { CapDecision, CapScope, CapsBilling, CapsPort } from "../enforcement/ports.ts";
import { TokenIssuer } from "../enforcement/token.ts";
import { EstimateModel, githubSectionsTokens, planEstimateUsdMicro } from "../estimates/model.ts";
import { HumanRequestExtensionApprovals } from "../extensions/approvals.ts";
import { catalogUrlFromEnv, ExtensionCatalog, loadBuiltinCatalog } from "../extensions/catalog.ts";
import { ExtensionGate, GatedEnforcementHooks } from "../extensions/gate.ts";
import {
  DefaultMcpConnectorFactory,
  isBridgedTool,
  type McpConnectorFactory,
} from "../extensions/mcp.ts";
import { ExtensionRegistry } from "../extensions/registry.ts";
import { githubLimitOf } from "../github-limit-words.ts";
import { helpersRootOf, sweepHelperCopies } from "../helpers/copy.ts";
import { ASK_HELPER_TOOL } from "../helpers/tools.ts";
import { helpersPlanLine, helpersSwitchedOn } from "../helpers/words.ts";
import {
  CALIBRATION_AGENT_ID,
  CalibrationJob,
  calibrationRunUsdMicro,
  calibrationSettingsOf,
  HandoverJob,
  isCalibrationRequest,
  isHandoverRequest,
  SeedOnlyPlanner,
  scheduleCalibration,
  syncHandoverSchedules,
} from "../jobs/index.ts";
import {
  expireOrphanedCards,
  lapsedCardUpdate,
  syncAnsweredCards,
} from "../loop/answered-cards.ts";
import { CommandLoop, sessionCapFromSettings, sessionCommandPorts } from "../loop/commands.ts";
import { CriticLoop } from "../loop/critic.ts";
import { docsPullRequestNamesProject, ProjectDocs, projectWorkspaceDir } from "../loop/docs.ts";
import { DocsRepair } from "../loop/docs-repair.ts";
import { FolderGitHub } from "../loop/folder-github.ts";
import { FolderWriters } from "../loop/folder-writers.ts";
import { keptWorkChecker } from "../loop/kept-work-check.ts";
import {
  isMemoryConsolidationRequest,
  MemoryLoop,
  memoryCommandPort,
  openPrivateIndex,
  privateIndexUrl,
  scheduleMemoryConsolidation,
} from "../loop/memory.ts";
import { MERGE_PR_TOOL, ReviewedPrMerge } from "../loop/merge.ts";
import {
  folderLinkRefusal,
  linkedFolderHold,
  linkedFolderOf,
  projectFolderOf,
  syncedRepositoryOf,
} from "../loop/project-folder.ts";
import { RepoCreator, RepoProposals } from "../loop/repo-create.ts";
import { StatusBoard } from "../loop/status-board.ts";
import {
  doneElsewhereReason,
  markedDoneLine,
  markedDoneUndoLine,
} from "../loop/status-board-words.ts";
import { briefGitHubSections } from "../loop/status-read.ts";
import { TaskTakeOut } from "../loop/take-out.ts";
import { evidenceRootOf, keepOnlyThisTry, type TryItPort } from "../loop/try-it.ts";
import { LoopEvalRunner } from "../models/eval-runner.ts";
import { DEFAULT_CEILING, modelIdFor } from "../models/ladder.ts";
import {
  FetchPriceListSource,
  type PriceListSource,
  priceListUrlFromEnv,
  UnconfiguredPriceListSource,
} from "../models/price-list.ts";
import { modeOverride, parseAgentModelConfig, resolveRunSettings } from "../models/run-settings.ts";
import { type EffectiveModelConfig, FileModelSettingsStore } from "../models/settings.ts";
import {
  type EvalRunnerPort,
  isModelWatchReminderRequest,
  isModelWatchRequest,
  ModelWatch,
  modelWatchSettingsOf,
  StateModelWatchApprovals,
  scheduleModelWatch,
  scheduleModelWatchReminders,
} from "../models/watch.ts";
import {
  bindProducers,
  DesktopChannel,
  EmailChannel,
  NotificationEmitter,
  Notifier,
  notificationConfigFrom,
  type ProducerHooks,
  producers,
  type SessionEndFacts,
  SignalChannel,
  sessionEndIsNews,
  speakThrough,
  TelegramChannel,
  type TelegramFetch,
  VOICE_IN_CONVERSATION,
  VOICE_NO_PLAYER,
  VoiceChannel,
} from "../notifications/index.ts";
import { isQuietAt, quietHoursEndAt, resolvePrefs } from "../notifications/prefs.ts";
import type { QuietHours } from "../notifications/types.ts";
import { AnthropicMessagesProvider } from "../provider/anthropic.ts";
import { ClaudeCodeProvider } from "../provider/claude-code.ts";
import { ProviderRegistry } from "../provider/registry.ts";
import { RoutedProvider } from "../provider/routed.ts";
import {
  DEFAULT_PROVIDER_CAPABILITIES,
  type ModelProvider,
  type ModelTier,
  providerCapabilities,
} from "../provider/types.ts";
import { SpecialistApprovals, type SpecialistSyncResult } from "../registry/approval.ts";
import {
  type DroppedTool,
  loadRegistry,
  loopToolsFor,
  type Registry,
  resolveRegistryDir,
  type SpecialistDef,
  type SpecialistDriver,
  seedRegistry,
  TOOL_UNMAPPED_AUDIT,
  WEB_SEARCH_TOOL,
} from "../registry/index.ts";
import { canonicalSpecialistName } from "../registry/specialist-names.ts";
import { WEB_FETCH_TOOL, writesNoFile } from "../registry/tools.ts";
import { CLAUDE_CODE_PREFIX } from "../registry/types.ts";
import {
  DesktopPresence,
  RemoteCommandWatcher,
  readDesktopDeviceKey,
  registerDesktopDevice,
} from "../remote/index.ts";
import type { EngineDetection } from "../sandbox/detect.ts";
import type { RunFn, WhichFn } from "../sandbox/types.ts";
import {
  type ProposedSharedSecret,
  proposeSharedSecret,
  SHARED_SECRET_AUDIT,
  type SharedGrantView,
  SharedSecretVault,
  StoreSharedSecretService,
  sharedSecretNamesFor,
} from "../secrets/index.ts";
import {
  BILLING_SWITCH_EVENT,
  CODE_COMMANDS_SETTING,
  codeCommandsOf,
  type TaskBillingPort,
} from "../session/billing.ts";
import {
  type BudgetStopSyncResult,
  retitleOpenBudgetCards,
  syncBudgetStopAnswers,
  wakeBudgetWaitsDetailed,
  wokenLine,
} from "../session/budget-card.ts";
import { type CannotRunSyncResult, syncCannotRunAnswers } from "../session/cannot-run-card.ts";
import {
  ensureAskCard,
  recordWait,
  settleAsks,
  syncAskAnswers,
} from "../session/credential-ask.ts";
import {
  type AbilityTable,
  abilityTable,
  credentialChoiceFor,
  hasDependenciesToInstall,
  needsOf,
} from "../session/credential-choice.ts";
import {
  askCardOpen,
  askShown,
  asStopWait,
  CREDENTIAL_WAIT_REASON,
  type CredentialWait,
  clockTime,
  credentialWaitOf,
  keptStartLine,
  needsWaitWords,
  saveLink,
  startKeepsWaitSentence,
  waitSentence,
  waitThenStartSentence,
} from "../session/credential-wait.ts";
import { allowanceRaisedLine, switchNotificationWords } from "../session/credential-words.ts";
import { DependentBranches } from "../session/dependent-branches.ts";
import { LoopTaskExecutor, type RunSandboxPort, type SpecialistSpec } from "../session/executor.ts";
import {
  type BlockedSyncResult,
  type SignoffSyncResult,
  syncBlockedByFindings,
  syncReviewFailedAnswers,
  syncSignoffAnswers,
} from "../session/findings.ts";
import {
  DEFAULT_GITHOST_POLL_MS,
  fileCursorStore,
  GitHostWatcher,
} from "../session/githost-watcher.ts";
import { waitedForCredential } from "../session/grant-readmit.ts";
import { IntakeService, type IntakeSyncResult } from "../session/intake.ts";
import { type LateApprovalSyncResult, syncLateApprovals } from "../session/late-approval.ts";
import { LiveClaims } from "../session/live-claims.ts";
import { LiveSessions } from "../session/live-sessions.ts";
import { ANSWER_PERSON_TOOL } from "../session/person-messages.ts";
import {
  askPersonTool,
  decisionRecordForProject,
  type PersonQuestionsSyncResult,
  syncPersonQuestions,
} from "../session/person-questions.ts";
import {
  type PlanApprovalSyncResult,
  reportingPlanStartFailures,
  syncPlanApprovals,
} from "../session/plan-approval.ts";
import { answeredCardsWatermark, syncPrAnswers } from "../session/pr-answers.ts";
import {
  dropStartPending,
  dropStartsOwed,
  type PrepareDeps,
  type PreparedContext,
  type PreparedContextDeps,
  type PrepareRequest,
  type PrepareResult,
  preparedContextOf,
  prepareWork,
  previewWork,
  settleStartsOwed,
  startPendingOf,
  startsByItself,
  startsByItselfFor,
} from "../session/prepared-work.ts";
import { promisedTaskIds } from "../session/promise.ts";
import { pushUnfinishedOf } from "../session/push-unfinished.ts";
import { lapseClaims, recoverInterruptedSessions } from "../session/recovery.ts";
import {
  forgetGoneKeptWork as forgetGoneKeptWorkIn,
  lastRunHere,
} from "../session/review-pending.ts";
import {
  SessionRunner,
  type SessionRunnerDeps,
  type SessionStartOptions,
  StaticPlanner,
  type TaskExecutor,
} from "../session/runner.ts";
import { syncSessionReviewAnswers } from "../session/session-review-answers.ts";
import {
  inFlightWork,
  type StartCheck,
  startCheck,
  waitingWorkUsdMicro,
} from "../session/start-check.ts";
import { dropStartMissed, noteStartMissed } from "../session/start-missed.ts";
import { taskReasonForStop } from "../session/stop-words.ts";
import { type TaskCheckDeps, callsOf as taskChangeCalls } from "../session/task-check.ts";
import { fileTaskProposal, syncTaskProposals } from "../session/task-proposal.ts";
import {
  fileFiredKeys,
  Scheduler,
  type StartRequest,
  startBudgetOf,
  startByOf,
} from "../session/triggers.ts";
import { tellAutomaticMerging } from "../setup/automatic-merging.ts";
import { francsToDollars } from "../setup/francs-to-dollars.ts";
import { readInstallRecord } from "../setup/install-record.ts";
import { NO_MODEL_CREDENTIAL } from "../setup/no-model.ts";
import {
  describePlanAllowance,
  PLAN_USD_MONTHLY_ENV,
  type PlanAllowance,
  resolvePlanAllowance,
} from "../setup/plan-allowance.ts";
import { readConfig, rememberBoundHuman, SECRET_NAMES, type SetupConfig } from "../setup/wizard.ts";
import {
  AGENT_CHAT,
  AGENT_CRITIC,
  AGENT_PLANNING,
  afterSessionCauseOf,
  githubTokenHome,
  LIST_WAIT_MS,
  listingTokens,
  namedSkillsNow,
  RepoSkills,
  RunSkillBook,
  resolveRunSkills,
  resolveRunSkillsFor,
  SkillCatalog,
  SkillCopies,
  type SkillEntry,
  SkillLibrary,
  SkillSources,
  SourceReader,
  type SpecialistSkills,
  sessionSkills,
  skillClaim,
  skillsOnFor,
  USE_SKILL_TOOL,
  useSkillTool,
} from "../skills/index.ts";
import { reviewSkillList, reviewSkillsTokens, reviewSkillTexts } from "../skills/review.ts";
import { workSkillTexts } from "../skills/work.ts";
import { SourceDiscovery } from "../sources/discovery.ts";
import { repoHostsFor, repositoryOfLink, typedLink } from "../sources/locators.ts";
import { markerIn } from "../sources/marker.ts";
import { chatLinkCheck, chatTogetherOffer, RepositoryUse } from "../sources/repository-use.ts";
import { composeUpdateManager } from "../update/compose.ts";
import { type UpdateConfig, updateConfigOrClosed } from "../update/config.ts";
import type { UpdateManager } from "../update/install.ts";
import type { Restarter } from "../update/ports.ts";
import { SchemaSync } from "../update/sync.ts";
import { APP_VERSION } from "../version.ts";
import {
  buildVoiceRegistry,
  resolveVoicePreferences,
  SpeakSessions,
  type VoicePreferences,
  VoiceRelay,
  VoiceSessions,
  vaultHasSecret,
  voiceExtensionRows,
} from "../voice/index.ts";
import type { VoiceProcRunner } from "../voice/install.ts";
import { VoiceInstallJobs } from "../voice/install-routes.ts";
import { LocalVoice, VOICE_INSTALL_RUNNING_REASON } from "../voice/local-profile.ts";
import {
  type AudioSink,
  type LatencyTargets,
  type SttProvider,
  type TtsProvider,
  VoiceProviderRegistry,
} from "../voice/pkg.ts";
import {
  type ChooserFacts,
  capabilitiesOf,
  dropKeptStart,
  keepContinuation,
  keepStartAtReset,
  keptContinuationOf,
  keptStartOf,
  keptStartWaits,
  planUsageOf,
  policyOf,
  RouterTaskBilling,
  refusedSince,
  restingUntilOf,
  sdkHostCommandsEnabled,
  seedBillingSources,
  waitingOf,
} from "../wiring/billing-pick.ts";
import {
  credentialFor,
  pricingFor,
  StateLedgerStore,
  stateSources,
} from "../wiring/billing-ports.ts";
import {
  BROWSER_CAPABILITY_NAME,
  type BrowserMode,
  browserBindingResolver,
  browserModeFor,
  browserPresence,
  browserSettingsOf,
  type CapabilityPresence,
} from "../wiring/browser-ports.ts";
import {
  BusIndicator,
  desktopBindingResolver,
  GuardedAllowlistStore,
  UnavailableDesktopAdapter,
} from "../wiring/desktop-ports.ts";
import { type AgentEmailPorts, agentEmailPorts, emailPresence } from "../wiring/email-ports.ts";
import { readEffectiveModelConfig } from "../wiring/model-config.ts";
import {
  AuditedNotificationHumans,
  notificationEmailPort,
  SecretCheckedChannel,
} from "../wiring/notification-ports.ts";
import { assertAnswerAccepted, isChatOnlyCard } from "../wiring/request-answers.ts";
import { sessionPausePorts } from "../wiring/session-ports.ts";
import { specialistCommandPort } from "../wiring/specialist-ports.ts";
import { statePorts } from "../wiring/state-ports.ts";
import {
  webFetchEnabled,
  webReadRulesResolver,
  webSearchEnabled,
  webSearchListsResolver,
} from "../wiring/web-ports.ts";
import { WebSearchMarks } from "../wiring/web-search.ts";
import {
  AGENT_NAME_FOLLOWS_MARK,
  AGENT_RENAME_AUDIT_TOOL,
  agentNameRecord,
  CommitEmail,
  commitAuthorName,
  defaultAgentName,
  isDefaultAgentName,
  LEGACY_DEFAULT_AGENT_NAME,
  NEUTRAL_AGENT_NAME,
} from "./agent-name.ts";
import {
  KILL_ACTIVE_START_MESSAGE,
  type RunningView,
  type SpeakStartedView,
  type StartCheckView,
} from "./api-types.ts";
import { createFinishing, type Finishing } from "./closing.ts";
import { conversationSessionId } from "./conversation-session.ts";
import { createProjectRecord, scaffoldProjectDocs } from "./create-project.ts";
import { GitHubFeed } from "./github-feed.ts";
import { heldByOthersWhy } from "./held-by-others.ts";
import { PLACEHOLDER_HUMAN_NAME } from "./human-name.ts";
import {
  bindInstallHuman,
  firstDesktopOf,
  humanMadeHere,
  type InstallIdentity,
  installIdentitySelectors,
  pickPrincipal,
  readInstallHumanRecord,
  writeInstallHumanRecord,
} from "./identity.ts";
import { type JoinDeps, joinRefusal, togetherJoinRefusal } from "./join-preview.ts";
import { leftToGoOnWith } from "./left-money.ts";
import { oversizedWarning } from "./oversize-view.ts";
import { planFiguresOf, planTaskViews } from "./plan-tasks.ts";
import { isIntakeSession } from "./project-status.ts";
import { ProjectPullRequests, repoWebUrl } from "./pull-requests.ts";
import { changeNotAppliedWords } from "./request-words.ts";
import { DaemonRestarter, processExit, type RestartRequestFile } from "./restart.ts";
import {
  isCalibrationSession,
  RUN_CHANGED_EVENT,
  type RunIndicatorDeps,
  type RunWait,
  resultAfterWait,
  runFoldsOf,
  runViews,
  type WaitingContinuation,
} from "./run-indicator.ts";
import { type ComposedSandbox, composeSandbox, installMark } from "./sandbox-wiring.ts";
import { ShellPresence } from "./shells.ts";
import { busyHere, startBlocked as startBlockedReason } from "./start-blocked.ts";
import { createStartGate, type GatePassed, type StartGate } from "./start-gate.ts";
import {
  byHandYes,
  FOLDER_BACK_LATER_WORDS,
  folderPartlyBackWords,
  type TakeOutTask,
} from "./take-out-words.ts";
import { credentialWaitRow, monthStopOf } from "./task-display.ts";
import { fileTools } from "./tools.ts";
import { requestContexts, requestViews } from "./views.ts";

/** The approvals poll (`ComposeOptions.approvalsPollMs`): answers from other devices within 5 s. */
export const DEFAULT_APPROVALS_POLL_MS = 5_000;

export interface ComposeOptions {
  env?: NodeJS.ProcessEnv;
  dirs?: AppDirs;
  config?: SetupConfig | null;
  clock?: Clock;
  stateUrl?: string;
  /**
   * w8-own-devices (W8-own-4, ADR 0123): the device row this runtime claims tasks as. The cloud
   * runner passes its own `runner` row; without it the desktop's row (registered below when the
   * daemon runs its services, remote control or the status board) is used, else none (null).
   */
  claimDeviceId?: string;
  /**
   * The private memory index (ADR 0083): a `sqlite:` URL, or null for none. Default
   * `privateIndexUrl(stateUrl, dirs)`: none for a `sqlite:` state, `<data>/memory/private.sqlite`
   * for a shared one. Tests force an index next to an in-memory state.
   */
  privateIndexUrl?: string | null;
  vault?: Vault;
  /** Injected model provider (tests); otherwise Anthropic from the vault credential. */
  provider?: ModelProvider;
  /** Injected git host (tests); otherwise GitHub from the vault token, else an in-memory host. */
  gitHost?: GitHost;
  /**
   * C2-left-10 (tests): how long a link's check waits on GitHub before it counts the read as
   * failed (`RepositoryUse` `readWaitMs`); default `READ_WAIT_MS`.
   */
  githubReadWaitMs?: number;
  /**
   * F19 (tests): the merge's waits while GitHub refuses it with the pull request still at the
   * head being merged ("Base branch was modified"; `MergePrToolDeps.hostSettleMs`); default
   * `HOST_SETTLE_MS`, 15 s in all. F18 round 4: also `DocsRepair`'s waits for GitHub to work out
   * whether a docs pull request merges.
   */
  mergeSettleMs?: readonly number[];
  /** Injected Headroom port (tests); otherwise the adapter from FORERUNNER_HEADROOM_* (ADR 0003). */
  headroom?: HeadroomPort;
  registryDir?: string;
  appVersion?: string;
  /**
   * Who this install is (ADR 0082). `humanId` (an id or an email) binds the install to that
   * human ahead of `FORERUNNER_HUMAN` and `config.json`; the cloud runner passes the human it
   * resolved. `email` finds the human by email or names the one created on first run (ahead of
   * `config.json` `humanEmail`). `humanName` and `timezone` are used only when the human is
   * created; `agentId` is the principal agent a caller resolved itself (the cloud runner's),
   * which must be one of the human's own principals or the start is `not_found`; else
   * `agentName` picks among the human's own by name (created with that name when there is none).
   */
  identity?: {
    humanId?: string;
    humanName?: string;
    email?: string;
    timezone?: string;
    agentId?: string;
    agentName?: string;
  };
  /** MCP connector factory (tests use an in-memory transport). */
  connectors?: McpConnectorFactory;
  /** Extension catalog; default: the built-in one plus FORERUNNER_EXTENSION_CATALOG_URL. */
  catalog?: ExtensionCatalog;
  /** fetch for the release feed, the price list and the remote catalog (tests use 127.0.0.1). */
  fetchImpl?: typeof fetch;
  /**
   * The page reader's development seam ('sites'): research may read this computer's loopback, so
   * a stand-in page on 127.0.0.1 can be read. Set only by the scripted development modes
   * (`fr daemon --provider bench` and `bench-api`, `cli/main.ts` `webReadLoopbackFor`) and by
   * tests; never by `--provider bench-live`, an environment variable, `config.json` or a setting.
   * It opens the loopback only, never the local network.
   */
  webReadLoopback?: boolean;
  /** Eval runner for the model watch; default: the registry's eval sets through the loop driver. */
  evalRunner?: EvalRunnerPort;
  /** Price list URL; default FORERUNNER_PRICE_LIST_URL, else no price list (nothing is guessed). */
  priceListUrl?: string;
  /** Sandbox port for task commands; default: container when reachable, else the process stand-in. */
  sandbox?: RunSandboxPort;
  /**
   * "Try it" for the critic's review (ADR 0104): pages a task made or changed are opened in a
   * headless Chromium, the network off, and what a person would meet is evidence. Default: the
   * capabilities package's `tryPages` with the Chromium this environment has (none found: the
   * review says the work was not tried). `false` turns it off; tests hand in a stand-in.
   */
  tryIt?: TryItPort | false;
  /** Pre-computed engine detection (tests never probe docker). */
  sandboxDetection?: EngineDetection;
  sandboxRun?: RunFn;
  sandboxWhich?: WhichFn;
  /**
   * Tests only (U-079): every task, at every risk tier, runs in the process stand-in and the
   * sandbox reads as ready. No setting, file or environment variable sets it; the app never does.
   */
  sandboxProcessForEveryTier?: boolean;
  /** "Update and restart"; default: write the restart request and exit with RESTART_EXIT_CODE. */
  restarter?: Restarter;
  /** How the daemon ends the process on a restart request (tests record the code). */
  exit?: (code: number) => void;
  updateConfig?: UpdateConfig;
  /**
   * Start the background services: connect the enabled connectors, run the scheduler and the
   * kill-file watcher. Default true (the daemon); CLI one-shots pass false and only use the
   * composed objects.
   */
  startServices?: boolean;
  /**
   * End the sessions a dead process left running (design §4.10, `session/recovery.ts`): at
   * start nothing of this install runs, so every running or paused work session of its agents
   * is a ghost. Default: `startServices` (the daemon; a CLI one-shot composes beside a running
   * daemon whose sessions are live and must not end them).
   */
  recoverSessions?: boolean;
  /**
   * The install's one live process for its status comments (w8-status-write, ADR 0122): at start
   * it sends the status text a stopped daemon left waiting for GitHub (`StatusBoard.resumeAll`),
   * and its close (Quit) clears this install's Working on now lines. Default: `recoverSessions`
   * (the daemon); a CLI one-shot composes beside a running daemon whose lines are live and
   * leaves both alone. A test that composes a daemon without its services passes true.
   */
  statusDaemon?: boolean;
  /**
   * Notification channel seams (tests): the OS tools the desktop and Signal channels run, the
   * fetch the Telegram channel uses, the platform, and the agent mailbox the email channel
   * sends through. Production uses the platform's `run`/`which`, `globalThis.fetch` and
   * `ImapSmtpMailbox` from the agent's email settings. `osNotifier` decides whether the
   * desktop channel falls back to the OS notifier (`notify-send`, a PowerShell toast) when no
   * shell holds `/events`; default: on for a set-up install (a `config.json` exists) unless
   * `FORERUNNER_OS_NOTIFY=0`, and `FORERUNNER_OS_NOTIFY=1` turns it on anywhere (ADR 0038).
   */
  notifications?: {
    run?: RunFn;
    which?: WhichFn;
    platform?: Platform;
    fetch?: TelegramFetch;
    mailboxFactory?: (config: agentEmail.MailboxConfig) => Promise<agentEmail.Mailbox>;
    osNotifier?: boolean;
  };
  /**
   * Desktop control seams (tests): the adapter in place of platform detection (a
   * `FakeDesktopAdapter`), the detection itself, the allowlist store (default
   * `<config>/desktop-allowlist.json`) and an extra indicator next to the bus event.
   * Production detects the adapter once at compose (`detectAdapter`) and, when this machine
   * has no usable desktop, installs one that refuses every action (ADR 0039).
   */
  desktop?: {
    adapter?: desktop.DesktopAdapter;
    detect?: () => Promise<desktop.AdapterDetection>;
    allowlist?: desktop.DesktopAllowlistStore;
    indicator?: desktop.Indicator;
  };
  /** Data assets (spec L.1): the projects root (default `<data>/projects`) and limit overrides. */
  data?: {
    projectsRoot?: string;
    limits?: Partial<DataLimits>;
    /**
     * github.com's address (tests: a fake host or a closed port). Default `https://github.com`.
     * It is where a skill source's `owner/name` is read from, and, on an install set up for
     * GitHub itself, where a repository import resolves `owner/name` and the one origin the
     * install's own GitHub token is sent to (ADR 0069). On an install set up for another GitHub
     * server (`githubApiBase`), the import resolves `owner/name` there and the token goes only
     * there (`githubTokenHome`, U-108).
     */
    gitRemoteBase?: string;
  };
  /**
   * The schema sync gate's view of this install (tests): the schema version the code ships
   * (default `MIGRATIONS.length`) and the oldest one the release supports (default 1).
   */
  schemaSync?: {
    localSchemaVersion?: number;
    minSchema?: number;
  };
  /**
   * Remote commands from paired devices and the PC's presence row (spec R.4, R.8; ADR 0041).
   * `enabled` overrides `remoteCommandsEnabled` (on when the background services run and the
   * state is shared, i.e. not a `sqlite:` URL; `FORERUNNER_REMOTE_COMMANDS=1|0` overrides too);
   * `pollMs` (`FORERUNNER_REMOTE_POLL_MS`, default 500) is the command poll, `heartbeatMs`
   * (`FORERUNNER_PRESENCE_HEARTBEAT_MS`, default 60 000) the desktop heartbeat, `deviceName`
   * (`FORERUNNER_DEVICE_NAME`, default the host name) names the daemon's device row.
   */
  remote?: {
    enabled?: boolean;
    pollMs?: number;
    heartbeatMs?: number;
    deviceName?: string;
  };
  /**
   * Settings -> Devices (spec R.2): the state service the daemon starts pairings at and
   * revokes through with its admin token. Defaults: `FORERUNNER_STATE_API_URL` and the vault
   * secret named by `FORERUNNER_STATE_API_ADMIN_TOKEN_REF` (default `secret:state_api_admin`);
   * `serviceUrl: null` turns the service off (list and revoke over the store, no pairing).
   * `adminToken` and `fetch` replace the vault read and the network (tests).
   */
  devices?: {
    serviceUrl?: string | null;
    adminToken?: string;
    fetch?: typeof fetch;
  };
  /**
   * How often answered approvals are applied from the shared state
   * (`FORERUNNER_APPROVALS_POLL_MS`, default `DEFAULT_APPROVALS_POLL_MS`): an answer given on
   * the phone or in the web approvals reaches no route of this daemon, so `syncApprovals()`
   * runs on this poll wherever answers can arrive from another device (the same condition
   * as the remote commands: shared state, services running).
   */
  approvalsPollMs?: number;
  /**
   * CI results and PR comments start sessions (spec E.1, ADR 0075): the git host poller over
   * the open PRs of this install's agent. `enabled` overrides `githostWatchEnabled` (on when
   * the background services run and a real git host is configured, i.e. the vault holds the
   * GitHub token or a host was injected; `FORERUNNER_GITHOST_WATCH=1|0` overrides too);
   * `pollMs` (`FORERUNNER_GITHOST_POLL_MS`, default `DEFAULT_GITHOST_POLL_MS`, a minute) is
   * the poll; `cursorPath` (default `<data>/githost/cursor-<agent>.json`) is where the
   * cursor survives a restart.
   */
  githostWatch?: {
    enabled?: boolean;
    pollMs?: number;
    cursorPath?: string;
  };
  /**
   * Per-task billing and the Agent SDK path (ADR 0044). `personalRunner`: whether this
   * install is the human's own runner (the PC: true; `FORERUNNER_RUNNER_PERSONAL=0` says no);
   * `probe` replaces the vault-and-ledger probe (tests); `hostCommands` lets `cc:Bash` run
   * where the Claude Code subprocess runs (`FORERUNNER_SDK_HOST_COMMANDS=1`; default off);
   * `sdkQuery` replaces the SDK's `query` so a test never spawns Claude Code.
   */
  billing?: {
    personalRunner?: boolean;
    /** Where this runtime runs, for the routing policy of its calls (the cloud runner: "cloud"). */
    runner?: "pc" | "cloud";
    probe?: BillingSourceProbe;
    hostCommands?: boolean;
    /** The subscription's plan allowance in USD per month, ahead of the environment and `config.json`. */
    planUsdMonthly?: number;
    /**
     * Test seam (U-078, the chooser): what this install offers each credential, over what the
     * composition reads (`chooserFacts`), e.g. search on the API key and pages on the
     * subscription before 'web-search' and 'sites' land.
     */
    facts?: Partial<ChooserFacts>;
  };
  sdkQuery?: QueryLike;
  /**
   * Test seam ('sites'): replaces the Agent SDK's in-process tool server, through which a
   * subscription run is offered Forerunner's page reader, so a test can call its tools.
   */
  sdkToolServer?: SdkToolServerFactory;
  /**
   * helpers-core (HL-2, ADR 0125): whether a specialist's task run is offered `ask_helper`.
   * helpers-visible (HL-22): on by default, now that each helper is a line of the session log
   * and an entry of the task drawer (HL-11), each measured specialist has its switch in
   * Settings (HL-13) and every specialist file says when a helper pays off (HL-14). A run is
   * offered one only when its specialist's switch is on, and the unmeasured specialists' is off
   * until step F measures them (`helpersSwitchedOn`). Unset, the daemon reads
   * `FORERUNNER_HELPERS=0` as off for the whole install; the cloud runner passes false (HL-19).
   */
  helpers?: { offered?: boolean };
  /**
   * The sandboxed browser (ADR 0047): `mode` ahead of `FORERUNNER_BROWSER_MODE` and the
   * Chromium probe (`static` never launches Chromium: the page reader over HTTP; tests pass
   * it), `fetch` the static mode's fetch (tests reach their loopback servers; default
   * `fetchImpl`, else `globalThis.fetch`), `launchTimeoutMs` Playwright's launch limit.
   */
  browser?: {
    mode?: BrowserMode;
    fetch?: browser.FetchLike;
    launchTimeoutMs?: number;
  };
  /**
   * Voice (spec O; ADR 0012, ADR 0048). Production registers the local helpers and the cloud
   * providers by secret reference (`buildVoiceRegistry`) and prefers what the Extensions
   * panel's enabled `voice-*` rows name, with `FORERUNNER_VOICE_STT` / `FORERUNNER_VOICE_TTS`
   * as the override, read at every session start (`resolveVoicePreferences`); tests inject
   * the fake providers (`stt`, `tts`) or a whole `registry`, fixed `preferred` names in place
   * of the panel, and a `sink` in place of the paced one. `storeAudio`
   * (`FORERUNNER_VOICE_STORE_AUDIO=1`) writes WAVs under `<data>/voice/<session>`; off by default.
   */
  voice?: {
    stt?: SttProvider;
    tts?: TtsProvider;
    registry?: VoiceProviderRegistry;
    preferred?: VoicePreferences;
    sink?: (clock: Clock) => AudioSink;
    storeAudio?: boolean;
    targets?: Partial<LatencyTargets>;
    maxSessions?: number;
    /** Stopped sessions kept for a late `GET` or stream (default 8) and for how long (default 10 min). */
    keepStopped?: number;
    retainStoppedMs?: number;
    /** How long a read-aloud waits for its player's stream before playing (default 1.5 s). */
    awaitListenerMs?: number;
    /** The process runner of `POST /voice/install` (tests pass a fake one; ADR 0090). */
    installRunner?: VoiceProcRunner;
  };
}

/** The runtime bus's `session` events as `startSession` emits them. */
interface SessionBusEvent {
  type: string;
  payload?: Record<string, unknown>;
  agentId?: string;
  projectId?: string;
}

function isReviewVerdict(v: string): v is ReviewVerdict {
  return (REVIEW_VERDICTS as readonly string[]).includes(v);
}

/** `FORERUNNER_OS_NOTIFY`: "1" forces the OS notifier on, "0" off; else on for a set-up install. */
export function osNotifierEnabled(
  env: NodeJS.ProcessEnv,
  config: SetupConfig | null,
  override?: boolean,
): boolean {
  if (override !== undefined) return override;
  const flag = env.FORERUNNER_OS_NOTIFY?.trim();
  if (flag === "1") return true;
  if (flag === "0") return false;
  return config !== null;
}

/**
 * Whether the daemon consumes `target: "pc"` remote commands and heartbeats its desktop row:
 * only when the background services run; then `override` (tests), else
 * `FORERUNNER_REMOTE_COMMANDS` ("1" on, "0" off), else on exactly when the state is shared (a
 * phone reaches the daemon only through the state service over a shared Postgres; a local
 * `sqlite:` state has no remote devices).
 */
export function remoteCommandsEnabled(
  env: NodeJS.ProcessEnv,
  stateUrl: string,
  services: boolean,
  override?: boolean,
): boolean {
  if (!services) return false;
  if (override !== undefined) return override;
  const flag = env.FORERUNNER_REMOTE_COMMANDS?.trim();
  if (flag === "1") return true;
  if (flag === "0") return false;
  return !stateUrl.trim().toLowerCase().startsWith("sqlite");
}

/**
 * Whether the daemon polls the git host for CI results and PR comments (spec E.1, ADR 0075):
 * only when the background services run; then `override` (tests), else
 * `FORERUNNER_GITHOST_WATCH` ("1" on, "0" off), else on exactly when a real host is there (the
 * GitHub token in the vault or an injected host; the in-memory stand-in has nothing to poll).
 */
export function githostWatchEnabled(
  env: NodeJS.ProcessEnv,
  services: boolean,
  realHost: boolean,
  override?: boolean,
): boolean {
  if (!services) return false;
  if (override !== undefined) return override;
  const flag = env.FORERUNNER_GITHOST_WATCH?.trim();
  if (flag === "1") return true;
  if (flag === "0") return false;
  return realHost;
}

/** What a manual mirror sync came back with: the run, or the approval it waits on. */
export type MirrorSyncOutcome =
  | { state: "done"; result: MirrorRunResult }
  | { state: "pending"; projectId: string; requestId: string };

/**
 * fixup2 of helpers-visible (item G): a task the Start dialog or the plan card prices, as
 * `RuntimeApp.helpers.lineFor` reads its room for a helper (a task row, or a plan task before it
 * is written: no attempt yet, nothing spent).
 */
export type HelperRoomTask = Pick<
  TaskRow,
  "risk_tier" | "attempt" | "budget_usd_micro" | "actual_cost_usd_micro"
> &
  Partial<
    Pick<TaskRow, "project_id" | "est_cost_usd_micro" | "title" | "outcome" | "acceptance_criteria">
  >;

export interface RuntimeApp {
  dirs: AppDirs;
  config: SetupConfig | null;
  /** The environment this runtime composed with (the setup assistant's routes read it). */
  env: NodeJS.ProcessEnv;
  /** The fetch the runtime was given (tests), else the global one. */
  fetchImpl?: typeof fetch;
  clock: Clock;
  store: StateStore;
  vault: Vault;
  tokens: TokenIssuer;
  kill: KillSwitch;
  hooks: EnforcementHooks;
  /** The outer caps every model call is checked against (the human's month, the project's budget). */
  caps: CapsPort;
  /**
   * R0-16 (U-116, spec I.5): this month's cap or the project's budget whose 80% line the spend
   * has reached now, read with nothing cached (`outerLineOf`); null while both are under theirs.
   * The Tasks route's ready rows and the runner's task boundary read it. Absent in a world that
   * does not wire it: no row says the line.
   */
  outerLine?: (projectId: string) => Promise<OuterLine | null>;
  driver: LoopAgentDriver;
  providers: ProviderRegistry;
  provider: ModelProvider | null;
  /**
   * The provider this runtime was started with when its calls do not go through the person's
   * saved credentials (an injected one: the bench's stand-in, `--provider fake`, a test); null on
   * a normal install, whose calls the router bills to the saved credentials. Settings says so
   * instead of "no Claude credential is saved" while the model answers (U-078).
   */
  startedWith: string | null;
  registry: Registry;
  /**
   * The driver specialists run on by default; decides how the registry's `cc:` tool names
   * are mapped (ADR 0043). Per task the executor may pick the other one (ADR 0044): a task
   * billed to a subscription runs on the Agent SDK driver with the names as written.
   */
  specialistDriver: SpecialistDriver;
  /**
   * A runnable registry entry as the executor sees it: `allowed_tools` mapped for
   * `specialistDriver`, or for the driver named as the second argument.
   */
  specialists: (name: string, driver?: SpecialistDriver) => SpecialistSpec | undefined;
  /**
   * Whether a specialist can read the web on this install (ADR 0107): the web page reader
   * (`web_fetch`, unless `FORERUNNER_WEB_FETCH=off`), on the API key and, through the Agent
   * SDK's tool server, on a Claude subscription ('sites'). False: the intake plans no web work,
   * and Settings and the plan card say which specialists cannot do their work here.
   */
  webAccess: () => boolean;
  /**
   * The credential chooser here (U-078, the owner's decision of 2026-11-02, ADR 0100 amended):
   * `facts()` what this install offers each credential (`capabilitiesOf`'s inputs); `forTask`
   * where a task of the specialist would run now (for the project, whose dependencies the words
   * read, and with the task's own words when there is one) and the sentence the plan card and New
   * task show, null for a specialist this install does not have; `table()` Settings' "What each
   * can do here".
   */
  chooser: {
    facts: () => ChooserFacts;
    forTask(input: {
      specialist: string;
      projectId?: string | null;
      task?: { title: string; outcome: string; acceptance_criteria: readonly string[] } | null;
      /** l4-cred-screens (L4-creds-26): where the line shows (the plan card names its button). */
      on?: "plan" | "new_task";
    }): Promise<{ kind: string; line: string | null } | null>;
    /**
     * R-inboxperf: `forTask` for one request that asks it many times (GET /inbox, a plan card's
     * tasks): the web search marks, the saved credentials (the vault), the person's settings and
     * each project's dependencies are read once for the batch.
     */
    batch(): ((input: {
      specialist: string;
      projectId?: string | null;
      task?: { title: string; outcome: string; acceptance_criteria: readonly string[] } | null;
      on?: "plan" | "new_task";
    }) => Promise<{ kind: string; line: string | null } | null>) & {
      /**
       * d1109-cred-screens (CS-4, R-inboxperf): the billing view the batch reads the credentials
       * through (the vault asked once per credential), for the plan card's foot line in the same
       * request. Absent outside the daemon's composition.
       */
      billing?: RouterTaskBilling;
    };
    table(): Promise<AbilityTable>;
  };
  tools: ToolRegistry;
  executor: TaskExecutor;
  runner: SessionRunner;
  /**
   * What a session of the project started now would plan (U-040): the tasks it would run, the
   * ones left out for budget and the ones waiting on another task, priced and cut as the
   * runner does, with the cap a start without a budget gets (the project's session cap).
   */
  startCheck(
    projectId: string,
    budgetUsdMicro?: number,
    /** A start that goes on with a session, or is for some tasks only (`StartRequest`). */
    of?: Pick<StartRequest, "continues" | "taskIds">,
  ): Promise<StartCheck>;
  /**
   * w8g-start-tail (W8g-sm2-holdgone): the project's accepted tasks whose work was kept here for
   * GitHub (`PR_WAITS_REASON`) but whose task folder keeps it no more (the executor's
   * `keepsWorkFor`) get `PR_KEPT_GONE_REASON`, so nothing promises their pull request again. Read
   * by the start check, the Tasks list and the Overview; skipped while a session of the project
   * runs (it opens kept work itself, and says it when its hold is gone).
   */
  forgetGoneKeptWork?(projectId: string): Promise<void>;
  /**
   * w8-start-money (L4i-left-1, ADR 0118 amended 2026-11-30): the one start check every start
   * passes (`start-gate.ts`): POST /sessions, chat, the phone, Approve and start, Continue.
   */
  readonly startGate: StartGate;
  /**
   * w8-start-money (W8c-left-1): the tokens of the brief's GitHub sections a task of the project
   * would be given now (the plan card prices them as the Start dialog and the runner do).
   */
  githubBriefTokens(projectId: string): number;
  /**
   * PM intake (spec A.2, ADR 0055): the brief as one proposal in the inbox (plan, doc set,
   * first-session plan), applied on the approving answer by `syncApprovals`.
   */
  intake: IntakeService;
  /**
   * F18 (U-107, round 3): Forerunner's own docs pull requests rebuilt so they never conflict
   * with a task's branch or with main (`loop/docs-repair.ts`): at a task's start (the PR
   * executor's `beforeBranch`) and on the Overview's Merge of one that conflicts.
   */
  docsRepair: DocsRepair;
  /**
   * Proposed specialists (spec C.5, ADR 0071): `propose` writes `proposed/<name>/` and files
   * the approval request; the approving answer (inbox through `syncApprovals`, or
   * `fr specialists approve`) runs the eval set and promotes the file only on a pass.
   */
  specialistApprovals: SpecialistApprovals;
  scheduler: Scheduler;
  /**
   * The person's quiet hours as the scheduler holds starts by them (d1109-starts-engine S-1):
   * `refresh` after a settings change, `endsAt` for a line that says when a held start runs.
   */
  quietHours: {
    refresh(): Promise<void>;
    isQuiet(now: number): boolean;
    endsAt(now: number): string | null;
  };
  /**
   * d1109-starts-engine (S-10): the person's session kept to go on after its Claude credential
   * wait, or a Start kept for the reset. `waiting` says when it goes on ("Your session of 14:05
   * goes on by itself at 15:40."), null when none waits; `cancel` drops it (Cancel).
   */
  continuations: {
    waiting(projectId: string): Promise<string | null>;
    cancel(projectId: string): Promise<boolean>;
    /** Stop all: every kept continuation and start is dropped. */
    dropAll(): Promise<void>;
    /**
     * "Start at 15:40" (S-10): a Start the person pressed while the Claude credential the work
     * needs is out (its usage limit) and nothing is kept for the project: one person start is
     * kept on the wait and starts once at the stop's end (by the person: quiet hours do not hold
     * it), also after a restart. The sentence that says when ("A session of Quote page starts at
     * 15:40."); null when nothing waits for a reset now (the Start then runs as usual).
     */
    keepStart(
      projectId: string,
      agentId: string,
      opts: {
        /** w8j-start-truth (W8j-chf-queuedstart): the budget as typed, in micro-dollars. */
        budgetUsdMicro?: number;
        continues?: string;
        note?: string;
        /** fixup-l4-starts-carried: the kept start's own id (chat's start, for its Undo). */
        id?: string;
      },
    ): Promise<string | null>;
  };
  /**
   * d1109-starts-engine (S-9): what work prepared for a project meets now (its running session,
   * the person's waiting session, "Start a session by itself", Stop all, the quiet hours), read
   * when a card is shown, so an option that prepares work says what pressing it does.
   */
  preparedContext(projectId: string): Promise<PreparedContext>;
  /**
   * l4-starts-sessions (L4-money-204): make ready the tasks paused at a limit that changed and
   * has room now (as the scheduler's tick does), before a start check reads the tasks. Never
   * throws; starts nothing (the hands-off setting as built aside).
   */
  wakeLimitWaits(): Promise<{
    wentOn: number;
    prepared: { projectId: string; taskIds: string[]; result: PrepareResult | null }[];
  }>;
  /**
   * l4-starts-carried (L4d-left-2; the session lead's decision of 2026-11-23, the owner can
   * overrule): the sentence a person's start of the project meets while the Claude credential
   * its work needs was refused, the Start dialog's ("Nothing can run until you save a new API
   * key in Settings."), or null. `POST /sessions` (the dialog, Continue, the API) and the
   * phone's start refuse with it, also with no session kept; before, they started a session that
   * only met the refusal and ended to wait. fixup-l4-starts-carried: with Stop all on it is null
   * (Stop all's own answer comes first, as in the Start dialog), unless `evenStopped` (the
   * phone's Start, which lifts Stop all only when it can start).
   */
  refusedStart(projectId: string, opts?: { evenStopped?: boolean }): Promise<string | null>;
  /**
   * d1109-run-visible (V-1): the run indicator. `views` is `GET /running` (what runs now, in the
   * daemon's words); `poke` asks for a fresh `run.changed` frame (debounced to one a second, sent
   * only when the list changed); `close` stops it with the daemon.
   */
  running: {
    views(): Promise<RunningView[]>;
    poke(): void;
    /** Stop now on the critic's monthly check (its session row): true when it was running. */
    stopCalibration(sessionId: string): Promise<boolean>;
    close(): void;
  };
  conversation: ConversationAgent | null;
  gitHost: GitHost;
  human: { id: string; name: string; timezone: string };
  /** How `human` was chosen (ADR 0082): the selector and where it came from. */
  identity: InstallIdentity;
  /**
   * w8f-own-devices (W8e-left-25): this install made the human (`humanMadeHere`: created at this
   * start, named by the install's record, or, with no record, bound on its own default store;
   * off it, its own desktop row is the human's first on the store, or, where the human has no
   * desktop row there, it is bound from its own config.json). False on the person's other
   * device, whose row on that store came later, however it binds: `POST /setup/profile` then
   * renames nobody.
   */
  humanMadeHere: boolean;
  /**
   * w8f-own-devices (W8e-left-27): the store compose opened (`opts.stateUrl`, else
   * FORERUNNER_STATE_URL, else config.json's, else the default SQLite file), unredacted; `GET
   * /health` shows it redacted. Before, /health read config.json's and said "sqlite" while the
   * daemon ran on the store FORERUNNER_STATE_URL named.
   */
  stateUrl: string;
  /**
   * w8f-own-devices (W8e-left-26): the device row this runtime's sessions name (the desktop's
   * row once registered, the cloud runner's `runner` row), null without one. Stop now, Stop
   * after this task and the crash recovery end as dead only a row of this device
   * (`sessionOfThisDevice`).
   */
  sessionDeviceId: () => string | null;
  /**
   * The install's principal agent. One record for the whole process: `/me`, the commit author
   * of the PR executor, the docs and the intake (`<name> (Forerunner)`) and the session-end
   * notifications all read `name` from it, so `POST /agents/:id/rename` (U-025) sets `name`
   * here after the store's update and every one of them shows the new name without a restart.
   */
  agent: { readonly id: string; name: string };
  /**
   * The source the loop paths are billed to (the critic, chat, the model watch's evals): the
   * API key when the vault has one, else the subscription, else the fake source. Task runs
   * pick their own source through `billing.pick` (ADR 0044).
   */
  billingSourceId: string;
  /**
   * Per-task billing (ADR 0044): the human's sources (both when both credentials exist), the
   * router's pick per task, and the Agent SDK driver a subscription pick runs on.
   */
  billing: {
    sources: () => Promise<BillingSource[]>;
    pick: TaskBillingPort;
    sdk: SdkAgentDriver;
    /** Whether `cc:Bash` is granted on the SDK path (see `ComposeOptions.billing.hostCommands`). */
    hostCommands: boolean;
    /** The plan allowance the subscription row was seeded with, and where it came from. */
    planAllowance: PlanAllowance;
    /**
     * Work waiting for a Claude credential (U-078): `wake()` starts a session of every project
     * whose wait is over (the credential's rest ended, or a new one was saved), as the scheduler
     * does before every tick; `credentialSaved(kind)` ends a refusal of that kind at once and
     * wakes its waiting work (the setup assistant calls it when a key or sign-in is stored).
     */
    waits: {
      wake(): Promise<number>;
      credentialSaved(kind: "api_key" | "subscription"): Promise<number>;
      /**
       * l4-cred-engine L4-creds-1 (CE-6): the person raised the subscription's allowance in
       * Settings. When that ended the share's stop, the work that waited for it goes on as the
       * wake decides (the person's waiting session now, or at the end of their quiet hours;
       * other work at their next Start), and the change line says which; null otherwise.
       */
      allowanceRaised(): Promise<string | null>;
      /**
       * R-startcred: when no ready task of the project can run now because its credential rests
       * or was refused, the wait's sentence and where to save a new credential; else null. Only
       * reads (TR-2): `startable` when no Start kept the wait of a resting credential yet, so a
       * Start still does something (its session keeps the wait), and `text` says so in full.
       */
      now(projectId: string): Promise<{
        text: string;
        save: { label: string; to: string } | null;
        startable?: boolean;
        /** S-10: the person's session (or a Start) is kept on the wait: Cancel drops it. */
        kept?: boolean;
        /** S-10, with `startable`: the Start button's words ("Start at 15:40"). */
        startLabel?: string;
        /** S-10: a kept person Start: "Starts at 15:40 (your subscription's limit)". */
        startsAt?: string;
        /**
         * l4-cred-screens (L4-creds-26, C6L-8): under "ask" with the other credential able to run,
         * the stop in a few words ("your subscription is at its limit until 02:51"): the header
         * says Start asks first, not that nothing runs (the Start dialog offers Use API key).
         */
        askFirst?: string;
        /**
         * d1109-cred-screens (CS-7): while the one ask card of the stop is open (`text` is then its
         * "Waits for your answer: ..." form), the wait's own sentence with its time ("Waits until
         * 15:40 (your subscription's limit); then your session goes on.") and the card to open.
         */
        asking?: { plain: string; to: string };
      } | null>;
      /**
       * w8-l4-leftovers (L4i-left-32): the ready tasks of the project whose own pick meets a
       * credential wait now while others can run (read only, as `now` reads): under "then the
       * other one" the Start dialog names what waits for the stopped credential and gives no
       * figure for it. Empty when every task runs, or none does (`now` says that).
       */
      waitingTasks?(projectId: string): Promise<{ id: string; title: string }[]>;
    };
  };
  /** Context layer per session: policy, Headroom probe, pipeline, savings (ADR 0003). */
  context: ContextManager;
  /** The billing ledger over the store; the cost view prices savings through it. */
  costLedger: CostLedger;
  events: EventEmitter;
  appVersion: string;
  startedAt: number;
  /** Extensions panel backend; its gate sits in front of every tool call. */
  extensions: ExtensionRegistry;
  gate: ExtensionGate;
  /** The critic in the loop (spec H): task reviews at their tier, the session review. */
  critic: CriticLoop;
  /** The critic AgentRow (kind `critic`): author of reviews, findings and critic lessons. */
  criticAgent: { id: string; name: string };
  /** Memory in the loop (spec G): recall under budget, lessons at session end, consolidation, views. */
  memory: MemoryLoop;
  /**
   * The local private memory index when the state is shared (`<data>/memory/private.sqlite`,
   * ADR 0083): the only store that holds this install's `agent_private` rows. Null in solo mode,
   * where `store` holds every scope.
   */
  privateMemory: StateStore | null;
  /**
   * Project docs (spec G.5): the standard doc set scaffolded at project creation (a branch and
   * pull request with a repository, the data dir without) and `docs/status.md` updated at
   * session end.
   */
  docs: ProjectDocs;
  /**
   * The status issue (w8-status-write, ADR 0122): this install's comment on each project's
   * pinned status issue, the body rebuilt from the writers' comments, the old status pull
   * request closed (`closeOwnStatusPullRequest`, the one GitHub write w8-together's join makes).
   */
  statusBoard: StatusBoard;
  /**
   * w8-github-feed: the other Forerunner's work from GitHub (the 'On GitHub' block, its poller and
   * the Updates lines); closed with the runtime, so nothing of it runs after Quit.
   */
  githubFeed: GitHubFeed;
  /**
   * The merge of a reviewed PR after an accepting review (spec J.9, ADR 0062): one `merge_pr`
   * call through the daemon's hooks; the project's merge mode or the person's Merge decides, no
   * autonomy level merges (merge-in-app), else the PR stays open.
   */
  merge: ReviewedPrMerge;
  /**
   * Dependent branches kept true (ADR 0111): the git host watcher's reports, the rebuilds of
   * the tasks that build on a merged, closed or redone one, and their merge records.
   */
  dependentBranches: DependentBranches;
  /**
   * A repository project's waiting pull requests and the person's Merge in the app
   * (merge-in-app): `view` for GET /projects/:id/pull-requests, `merge` for the click.
   */
  pullRequests: ProjectPullRequests;
  /** "Take this work out" on a merged task (merged-actions): POST /tasks/:id/take-out. */
  takeOut: TaskTakeOut;
  /** ADR 0135: a project's folder and its GitHub repository kept in step. */
  folderGitHub: FolderGitHub;
  /** ADR 0138: a project's work in Anthropic's cloud. */
  cloud: CloudPort;
  /**
   * The grant a session of this agent on `projectId` starts with (ADR 0044), as `startSession`
   * computes it: the tools (`merge_pr` among them, J.9), the worktrees root, the git host's and
   * the project's domains, the granted secret names.
   */
  sessionGrant(projectId?: string | null): Promise<SessionStartOptions["grant"]>;
  /**
   * skills-run (SK-5, SK-6; ADR 0124): every skill this install knows (the routes' catalog:
   * each project's repository skills read from the default branch's head, and the skills
   * added from elsewhere) and the specialists a skill can be used by.
   */
  skills: {
    catalog: SkillCatalog;
    specialists(): string[];
    /**
     * SK-10: the tokens of the skill listing a task's run would be given now (its project's
     * skills on for its specialist, from the catalog's last read for the project), and that
     * read again for a price (`SkillCatalog.forPrice`: no fetch when the repository was read).
     */
    tokens(task: {
      project_id: string | null;
      specialist: string | null;
      /** SK-26, SK-27: the skills the plan named for the task; null or absent for every one. */
      skills?: readonly string[] | null;
    }): number;
    /**
     * skills-agents (SK-26, SK-32): the names of the skills on now for a specialist in a project
     * (from the catalog's last read for the project), the list a planned task's skills are kept
     * within on the plan card and the task drawer.
     */
    onFor(projectId: string, specialist: string): string[];
    /**
     * The project's skills read again for a price; never throws. F20 fixup: false when the read
     * failed and none is kept since the daemon started (`onFor` then gives nothing).
     */
    readForPrice(projectId: string): Promise<boolean>;
    /** skills-find: the trusted sources, search, Fetch, updates and removal. */
    library: SkillLibrary;
    /** skills-find (W8j-skrv-panelcommit): the person's time zone for the panel's words. */
    timeZone(): Promise<string | undefined>;
  };
  /**
   * helpers-core (HL-8, ADR 0125): the Start dialog's and the plan card's sentence for a
   * specialist of the plan that may use helpers (`helpersPlanLine`, with its helper share from the
   * learned estimates), or null: the composition does not offer helpers
   * (`ComposeOptions.helpers.offered`), the registry ships no helper prompt, the specialist's
   * switch is off for the agent, or this install has no such specialist. fixup2 of
   * helpers-visible (item G): given the tasks of that specialist the dialog or the card prices,
   * also null when none of them has room for a helper (`HelperRoomTask`, the executor's
   * `helperRoomAtStart`: a quarter of its run's cap below the least a helper's first call
   * costs, the run capped by the session's work budget `at.sessionWorkUsdMicro`, the project's
   * budget and this month's cap, on the driver its billing pick gives it), so the sentence
   * never promises a helper that `ask_helper` would refuse.
   */
  helpers: {
    lineFor(
      specialist: string,
      tasks?: readonly HelperRoomTask[],
      /**
       * The session's work budget the tasks would run in (the start check's, or the project's
       * for a plan card): a run's cap is never above it, so neither is its helper's room.
       * `billing`: the request's billing view (GET /inbox's chooser batch, R-inboxperf), so the
       * helper room's pick asks the vault no more than the card's other lines.
       */
      at?: { sessionWorkUsdMicro?: number; billing?: Pick<TaskBillingPort, "pick"> },
    ): Promise<string | null>;
    /** helpers-visible (HL-13): whether this install offers helpers at all (Settings' rows). */
    offered(): boolean;
  };
  /** The command registry (spec Q): the only way chat, voice, the UI and the phone change state. */
  commands: CommandLoop;
  /**
   * Voice sessions (spec O; ADR 0048): the voice loop over the conversation agent behind the
   * `/voice` routes; `status()` says whether a provider pair is usable and why not.
   */
  voice: VoiceSessions;
  /**
   * Read aloud (spec A.6, L.6; ADR 0063): the project and session summaries and urgent
   * notifications through the registry's TTS, behind the `/speak` routes, the `summary.speak`
   * command and the voice notification channel. Needs no model credential.
   */
  speech: SpeakSessions;
  /**
   * The local voice helpers as the voice profile says (ADR 0090): read from voice.json at
   * every use; `release()` stops them before `POST /voice/install` deletes their venv.
   */
  localVoice: LocalVoice;
  /** Settings -> Voice's install and switch jobs behind `/voice/install` (ADR 0090). */
  voiceInstall: VoiceInstallJobs;
  /** Signed updates (spec M) over this process's store. */
  updates: UpdateManager;
  /** Why update.json was ignored at start (updates are then off), or null. */
  updateConfigError: string | null;
  updateConfig: UpdateConfig;
  restarter: Restarter;
  /**
   * The schema sync gate (spec M, last bullet): evaluated at compose, by every peer feed and
   * after an update's health check; a session start, `syncApprovals`, `mirrorSync`, the
   * scheduler's mirror runs and the peer feed are refused (`unavailable`) while it is paused.
   * The model watch and the memory consolidation are local jobs and are not held.
   */
  schemaSync: SchemaSync;
  /**
   * w8j-quit-wait (W8i-cm-quitwait): the pushes to GitHub (the PR executor's) and the syncs with
   * GitHub (mirror runs) under way. `POST /shutdown` asks the process to end once they are done,
   * and `GET /health` says what it finishes (`closing`) meanwhile.
   */
  finishing: Finishing;
  /** Weekly model watch (spec D) on the registered providers. */
  modelWatch: ModelWatch;
  /**
   * The ladder and effort table in force (spec D, ADR 0039): built-ins plus the adopted
   * `<config>/models.json`, replaced in place when the model watch adopts a change. Every
   * run and chat turn reads it at start.
   */
  modelConfig: () => EffectiveModelConfig;
  /** The pricing table in force: built-ins plus `<config>/pricing.json`, replaced on an adopt. */
  pricingTable: () => PricingTable;
  /** Estimate-versus-actual learning the planner consumes (spec I). */
  estimates: EstimateModel;
  /**
   * w8i-tests-carried (W8h-st5-ba7): fold what changed since the estimates last read the store,
   * before a figure is priced; inside `oneEstimateRead`, once for the whole read.
   */
  refreshEstimates: () => Promise<void>;
  /**
   * w8i-redo-minor-b (W8i-tc-tidy NB7): runs `fn` as one read of the store: the estimates are
   * refreshed at its first start check, plan card or reader and not again inside it (the daemon
   * wraps each GET in it). Before, GET /inbox refreshed them once for its plan cards and once per
   * card's start check on every poll, and GET /kill once per stopped project. The read ends when
   * `fn` settles (w8j-chf-budgets, W8i-mb-estscope): an SSE stream's body or a timer it started
   * runs on after the answer and refreshes for itself.
   */
  oneEstimateRead: <T>(fn: () => Promise<T>) => Promise<T>;
  /**
   * Desktop control (spec L.4, S.32; ADR 0021): the one controller per daemon behind the six
   * `desktop_*` tools, the per-human allowlist store and the adapter detection the status
   * route reports.
   */
  desktop: {
    controller: desktop.DesktopController;
    allowlist: desktop.DesktopAllowlistStore;
    detect: () => Promise<desktop.AdapterDetection>;
  };
  /** Files and data (spec L.1, A.3): the registry behind the Data tab routes and the data tools. */
  data: {
    assets: DataAssets;
    importer: DataImporter;
  };
  /**
   * Source discovery (spec A.4, ADR 0056): the one `SourceDiscovery` behind the `/sources`
   * routes and `fr sources`; a GitHub source's host comes from the vault by the source's
   * credential reference at scan time (an injected `gitHost` stands in for every source).
   */
  sources: SourceDiscovery;
  /**
   * d1109-onerepo-link (ADR 0117): which project a link already is, on this computer and in the
   * repository itself; every creation checks it before anything is written.
   */
  repositoryUse: RepositoryUse;
  /**
   * d1109-onerepo-join (ADR 0117 amended): what Make one project reads (the shared link, the
   * dialog's facts, why a join waits): `join-preview.ts`'s deps, the same for the routes and
   * `project.join`'s port.
   */
  joinDeps: JoinDeps;
  /** One-way GitHub Projects mirror. */
  mirror: ProjectsMirror;
  /**
   * The sandbox (ADR 0007, U-079): the port every run opens a lease on, the readiness check and
   * download behind Settings → Sandbox (Docker), and the session runner's gate.
   */
  sandbox: ComposedSandbox;
  /**
   * Notifications (spec R.6, ADR 0017): the one notifier behind the daemon routes, and the
   * producer hooks bound to it (what the request path, the session runner, the kill switch, the
   * updater and the extension approvals call).
   */
  notifier: Notifier;
  notifications: ProducerHooks;
  /**
   * The toast-showing shells holding `/events` (`server.ts` attaches the streams that qualify,
   * `shells.ts` says which do); the desktop channel falls back to the OS notifier at zero.
   */
  shells: ShellPresence;
  /**
   * The `/events` streams that play speech (`?speech=play`, ADR 0063: the UI where it has Web
   * Audio); the voice channel speaks and `summary.speak` reads aloud only with one attached.
   */
  speechPlayers: ShellPresence;
  /**
   * This PC as a device and the remote control of it (spec R.4, R.8; ADR 0030, ADR 0041):
   * the daemon's own `desktop` device row (registered on every store: it is the paired device
   * a high-risk change from the desktop app is confirmed on, and `GET /me` names its id;
   * null only in a hand-built runtime), the watcher that executes the phone's `target: "pc"`
   * commands and the heartbeat the cloud runner's PC-wins rule reads, both null when
   * `remoteCommandsEnabled` said no.
   */
  remote: {
    enabled: boolean;
    device: DeviceRow | null;
    watcher: RemoteCommandWatcher | null;
    presence: DesktopPresence | null;
  };
  /**
   * CI results and PR comments as session triggers (spec E.1, ADR 0075): the git host poller
   * firing `ci` and `pr_comment` through the scheduler, or null when `githostWatchEnabled`
   * said no.
   */
  githostWatcher: GitHostWatcher | null;
  /**
   * Settings -> Devices (spec R.2): the human's paired devices, a new pairing through the
   * state service (its admin token stays here) and the immediate revocation.
   */
  devices: DeviceManager;
  /**
   * Shared secrets (spec S.13, ADR 0065): the vault the hooks resolve through (this install's
   * own vault, then the wrapped copies for this agent), the service over the shared store, the
   * owner-side calls the `/secrets/shared` routes expose, and the names active for this agent.
   */
  sharedSecrets: {
    vault: SharedSecretVault;
    service: StoreSharedSecretService;
    propose(input: {
      name: string;
      agentIds: string[];
      why?: string;
      kind?: string;
    }): Promise<ProposedSharedSecret>;
    revoke(grantId: string): Promise<SharedGrantView>;
    list(): Promise<SharedGrantView[]>;
    names(): Promise<string[]>;
  };
  /**
   * The sandboxed browser and agent email inside the daemon (spec L.2, L.3; ADR 0047): the
   * browser mode and session manager, the email ports the tools and the notifier share, the
   * presence switches (`enabled()`: whether the next run is offered the tools), the project
   * site allowlists in force, and `refresh()`, which re-reads all of them (every session
   * start does).
   */
  capabilities: {
    browser: {
      mode: BrowserMode;
      manager: browser.BrowserSessionManager;
      presence: CapabilityPresence;
    };
    email: { ports: AgentEmailPorts; presence: CapabilityPresence };
    /** Every project's `settings.browser.allowedDomains`, as read at the last refresh. */
    browserDomains(): readonly string[];
    refresh(): Promise<void>;
  };
  /**
   * The tool registry a run starts with: the built-in tools, the capability tools whose
   * presence switch is on, plus the bridged extension tools.
   */
  toolsForRun(): ToolRegistry;
  /**
   * Apply answered human requests: extension grants, model watch decisions, memory
   * consolidations, the rework/accept/cancel answers for tasks blocked by open findings, the
   * accept/revise/cancel answers to critic sign-offs, the approve/reject answers to session
   * plans (an approved plan is handed to the scheduler as a start bound to it, ADR 0053; only
   * while the services run, a CLI one-shot starts no session), the yes/no answers to hooks
   * approvals whose session has ended (the task back at `ready` and one start that consumes
   * the answer, ADR 0088; the same one-shot rule) and the approve/reject answers to intake
   * proposals (ADR 0055). Runs after every answer given through this daemon's route, when a
   * session ends and, where answers can arrive from another device, on the approvals poll
   * (`approvalsPollMs`).
   */
  syncApprovals(): Promise<{
    extensions: { approved: string[]; denied: string[] };
    modelWatch: number;
    memory: { applied: number; skipped: number };
    /** Answered cross-project offers applied (spec G.6). */
    memoryOffers: { accepted: number; dismissed: number; stale: number };
    findings: BlockedSyncResult;
    /**
     * Answered cards of a critic review that failed (U-045): rework, accept or cancel. Optional
     * for the harnesses that compose a partial sync (`tests/e2e/src/gate5-daemon.ts`).
     */
    reviewFailed?: BlockedSyncResult;
    signoffs: SignoffSyncResult;
    /**
     * Answered cards of tasks stopped at their own budget (live walk 2, B2). Optional for the
     * harnesses that compose a partial sync.
     */
    budgetStops?: BudgetStopSyncResult;
    /**
     * Answered cards of tasks a run left waiting without asking anything (live walk 4): Try
     * again or Cancel task. Optional for the harnesses that compose a partial sync.
     */
    cannotRun?: CannotRunSyncResult;
    plans: PlanApprovalSyncResult;
    /**
     * Hooks approvals answered after their session ended (ADR 0088): the task back at `ready`
     * and one `message` start per approval, which consumes the answer; a refusal consumed.
     */
    late: LateApprovalSyncResult;
    intake: IntakeSyncResult;
    /**
     * Questions only the person can answer (U-022, ADR 0095): planned person tasks filed as
     * Inbox questions, answers written to the decision doc and the task done or continued.
     */
    personQuestions: PersonQuestionsSyncResult;
    /** Answered specialist proposals (ADR 0071): the daemon runs them in the background; a one-shot applies none. */
    specialists: SpecialistSyncResult;
    /** Answered repository proposals (U-037, ADR 0097): created, declined, failed. */
    repos?: { created: number; declined: number; failed: number };
    /** d1109-selftasks-run: the agent's suggested task changes answered (ADR 0119). */
    taskProposals?: { applied: number; kept: number; failed: number };
    /** Docker cards answered with Cancel task (design §3.8): the task cancelled. */
    sandbox?: { cancelled: number };
  }>;
  /** Add or drop mirror schedules after a project's settings changed. */
  refreshMirrorSchedules(): Promise<string[]>;
  /**
   * The monthly jobs (ADR 0060): the critic calibration (spec H.7, on by default, day and
   * time from `human.notify_prefs.calibration`) and the handover test (spec P.15, per project
   * whose `settings.handover.enabled` is true, off until one is). Their schedules are re-read
   * from the settings before every scheduler tick and by `refreshSchedules()`.
   */
  jobs: {
    calibration: CalibrationJob;
    handover: HandoverJob;
    refreshSchedules(): Promise<JobSchedules>;
  };
  /**
   * Run the mirror for a project now. Resolves with the run, or with the open approval request
   * as soon as the mirror asks the human (the run goes on in the background and finishes when
   * the request is answered in the inbox); a second call while a run is in flight joins it.
   */
  mirrorSync(projectId: string, opts?: { full?: boolean }): Promise<MirrorSyncOutcome>;
  close(): Promise<void>;
}

/** The longest a plan waits for the repository's copy before it reads what is there (ADR 0132). */
const PLAN_COPY_WAIT_MS = 60_000;
/** CE-9: the one-off "Use API key" in chat is priced as one quick answer of this size. */
const ONE_OFF_CHAT_INPUT_TOKENS = 4_000;
const ONE_OFF_CHAT_OUTPUT_TOKENS = 800;

/** What `jobs.refreshSchedules()` answers: the calibration's switch and the handover projects. */
export interface JobSchedules {
  calibration: boolean;
  handover: string[];
}

/**
 * How `specialistSpecFrom` turns a registry entry's `allowed_tools` into the names a run token
 * carries (ADR 0043). The registry names Claude Code tools (`cc:Read`, ...) for the Agent SDK
 * driver; on the loop driver the token gets their built-in equivalents (`loopToolsFor`),
 * resolved against the tools registered at the moment of the lookup (bridged extension tools
 * come and go), so the hooks check the names the driver actually calls.
 */
export interface SpecialistSpecOptions {
  /** The driver the executor runs specialists on: "sdk" keeps `cc:` names as written. */
  driver: SpecialistDriver;
  /** The loop driver's tool names right now (`toolsForRun().names()`). */
  tools: () => readonly string[];
  /** Tools the provider runs itself that this runtime offers ('web-search': `web_search`). */
  serverTools?: () => readonly string[];
  /**
   * 'sites': whether this runtime's page reader (`web_fetch`) is registered. On the "sdk" form an
   * entry's `cc:WebFetch` is then Forerunner's reader (offered through the SDK's tool server,
   * Claude Code's own reader off); without it the entry gets neither `cc:WebFetch` nor
   * `cc:WebSearch` (a search alone sources nothing). Absent: the "sdk" form as written.
   */
  pageReader?: () => boolean;
  /** Whether the entry may get `run_command` (`cc:Bash`); default: when it requires a sandbox. */
  commands?: (d: SpecialistDef) => boolean;
  /** Told at every lookup about each name the loop driver will not offer; never silent. */
  onDropped?: (specialist: string, drop: DroppedTool) => void;
  /**
   * Domains added to an entry's own `allowed_domains` at lookup, given the tool names the run
   * will carry (ADR 0047: an entry that names a browser tool gets the projects' site
   * allowlists; the session token caps them to the session's project when the run token is
   * derived, so nothing is widened beyond the session grant).
   */
  extraDomains?: (d: SpecialistDef, tools: readonly string[]) => readonly string[];
}

/**
 * The registry's runnable entries as the executor's `SpecialistSpec`s, their `allowed_tools`
 * in the form of the driver the options name (see `SpecialistSpecOptions`). The driver is
 * never defaulted: a caller that names none gets an error at the call, not the SDK form on a
 * loop-driver executor. Executors built outside `composeRuntime` take `RuntimeApp.specialists`.
 */
export function specialistSpecFrom(
  registry: Registry,
  opts: SpecialistSpecOptions,
): (name: string, driver?: SpecialistDriver) => SpecialistSpec | undefined {
  const defaultDriver: SpecialistDriver | undefined = opts?.driver;
  if (defaultDriver !== "loop" && defaultDriver !== "sdk") {
    throw new ForerunnerError(
      "validation",
      'specialistSpecFrom needs the driver the executor runs specialists on ("loop" or "sdk")',
    );
  }
  // The second argument is the executor's per-task choice (ADR 0044): a subscription run asks
  // for the "sdk" form of the same entry; anything else gets the composition's default.
  return (name, driver = defaultDriver) => {
    const d = registry.specialists.get(name);
    if (!d?.runnable) return undefined;
    let allowedTools = [...d.allowed_tools];
    if (driver === "loop") {
      const mapping = loopToolsFor(d.allowed_tools, {
        available: opts.tools(),
        commands: opts.commands ? opts.commands(d) : d.requires_sandbox,
        ...(opts.serverTools ? { serverTools: opts.serverTools() } : {}),
      });
      for (const drop of mapping.dropped) opts.onDropped?.(d.name, drop);
      allowedTools = mapping.tools;
    } else if (opts.pageReader && allowedTools.includes(`${CLAUDE_CODE_PREFIX}WebFetch`)) {
      allowedTools = opts.pageReader()
        ? allowedTools.map((t) => (t === `${CLAUDE_CODE_PREFIX}WebFetch` ? WEB_FETCH_TOOL : t))
        : allowedTools.filter(
            (t) => t !== `${CLAUDE_CODE_PREFIX}WebFetch` && t !== `${CLAUDE_CODE_PREFIX}WebSearch`,
          );
    }
    const extra = opts.extraDomains?.(d, allowedTools) ?? [];
    return {
      name: d.name,
      prompt: d.prompt,
      promptVersion: d.promptVersion,
      defaultTier: d.default_tier,
      defaultEffort: d.default_effort,
      maxEffort: d.max_effort,
      allowedTools,
      allowedDomains: extra.length
        ? [...new Set([...d.allowed_domains, ...extra])]
        : d.allowed_domains,
      maxBudgetUsdMicro: Math.round(d.max_budget_usd * 1_000_000),
      maxTurns: d.max_turns,
      timeoutMs: d.timeout_minutes * 60_000,
      // The D.4 settings the file names (ADR 0072); absent ones come from the effort table.
      ...(d.max_tokens !== undefined ? { maxTokens: d.max_tokens } : {}),
      ...(d.speed_mode !== undefined ? { speedMode: d.speed_mode } : {}),
      ...(d.temperature !== undefined ? { temperature: d.temperature } : {}),
      // For the choice of a stand-in (U-044): what the entry is for and the tools it names.
      description: d.description,
      registryTools: [...d.allowed_tools],
    };
  };
}

/** The audit row kind for a registry tool a run will not offer (ADR 0043); declared in the registry module. */
export { TOOL_UNMAPPED_AUDIT };

/**
 * The audit row kind of an `injection_flagged` run event (ADR 0047): one per run and tool,
 * `allowed: true` (the content was wrapped as data and ignored, nothing was refused), the
 * source, the rules and the score in the summaries, never the flagged passages.
 */
export const INJECTION_FLAGGED_AUDIT = "injection.flagged";

/**
 * Audit rows for the names `specialistSpecFrom` drops: one row per specialist and tool for the
 * life of the composition (a later lookup that drops a name already on record adds nothing),
 * each naming the specialist and the tool, `allowed: false`, the reason as `denied_reason`.
 * `flush()` waits for the rows in flight; compose calls it after looking every runnable entry
 * up once, so every drop is on record before the first run.
 */
export function droppedToolAudit(deps: {
  audit: { append(row: NewAuditLog): Promise<unknown> };
  agentId: string;
  humanId: string;
  warn?: (message: string, context: Record<string, unknown>) => void;
}): { onDropped: (specialist: string, drop: DroppedTool) => void; flush: () => Promise<void> } {
  const seen = new Set<string>();
  const pending: Promise<void>[] = [];
  const onDropped = (specialist: string, drop: DroppedTool): void => {
    const key = `${specialist}\n${drop.tool}`;
    if (seen.has(key)) return;
    seen.add(key);
    deps.warn?.("specialist tool not offered on the loop driver", {
      specialist,
      tool: drop.tool,
      reason: drop.reason,
    });
    pending.push(
      deps.audit
        .append({
          agent_id: deps.agentId,
          human_id: deps.humanId,
          tool: TOOL_UNMAPPED_AUDIT,
          input_summary: `${specialist}: ${drop.tool}`,
          result_summary: `dropped (${drop.reason})`,
          allowed: false,
          denied_reason: `tool_not_allowed: ${drop.message}`,
        })
        .then(
          () => undefined,
          (e: unknown) => {
            deps.warn?.("could not record the dropped tool", {
              specialist,
              tool: drop.tool,
              error: errorMessage(e),
            });
          },
        ),
    );
  };
  return {
    onDropped,
    flush: async () => {
      await Promise.all(pending.splice(0));
    },
  };
}

/**
 * Outer caps per call: the human's monthly cap and the project's budget looked up live (an
 * unset or zero cap is unbounded). Exported for its tests.
 */
export class DynamicCaps implements CapsPort {
  constructor(
    private readonly store: StateStore,
    private readonly checker: CapChecker,
  ) {}
  async check(
    scope: CapScope,
    estimateUsdMicro: number,
    opts: { phase: "work" | "review"; billing?: CapsBilling },
  ): Promise<CapDecision> {
    const r = await this.checker.check(scope, estimateUsdMicro, await this.options(scope, opts));
    return {
      decision: r.decision,
      level: r.level ?? undefined,
      spentUsdMicro: r.spent,
      capUsdMicro: r.cap,
      remainingUsdMicro: r.remaining,
      message: r.message,
    };
  }

  /**
   * The checker's room over the human's month and the project's budget (CapsPort.roomUsdMicro).
   * The session level here is unbounded (SessionBudget enforces it in-process), so it is never
   * the smallest.
   */
  async roomUsdMicro(
    scope: CapScope,
    opts: { phase: "work" | "review"; billing?: CapsBilling },
  ): Promise<number | undefined> {
    return this.checker.room(scope, await this.options(scope, opts));
  }

  private async options(
    scope: CapScope,
    opts: { phase: "work" | "review"; billing?: CapsBilling },
  ): Promise<CapCheckOptions> {
    // Read at every check: a budget set in Chat holds for the very next message (it stood in a
    // minute's cache before, and an answer was paid past the project's new budget).
    const human = await this.store.human.get(scope.humanId);
    const project = scope.projectId ? await this.store.project.get(scope.projectId) : undefined;
    const caps = {
      // W8i-chf-anchor: the dollar figure the person set (0: none set).
      monthUsdMicro: human?.monthly_cap_usd_micro ?? 0,
      projectUsdMicro: project?.budget_usd_micro ?? 0,
    };
    // A subscription run adds the plan level (spec I.1, ADR 0044): the share the run reports
    // against the source's cap; at 80% of it finish the current task, at the cap stop.
    const plan = opts.billing?.kind === "subscription" ? opts.billing : undefined;
    return {
      phase: opts.phase,
      caps: {
        monthUsdMicro: caps.monthUsdMicro > 0 ? caps.monthUsdMicro : Number.MAX_SAFE_INTEGER,
        projectUsdMicro: caps.projectUsdMicro > 0 ? caps.projectUsdMicro : undefined,
        sessionUsdMicro: Number.MAX_SAFE_INTEGER, // the session cap is enforced in-process by SessionBudget
        ...(plan?.planShareCap !== undefined ? { planShareCap: plan.planShareCap } : {}),
      },
      ...(plan && typeof plan.planUsageShare === "number"
        ? { planUsageShare: plan.planUsageShare, sourceKind: "subscription" as const }
        : {}),
    };
  }
}

/**
 * The registry directory `resolveRegistryDir` names; the runtime a desktop installer carries
 * first copies its read-only registry there (ADR 0092).
 */
function seededRegistryDir(env: NodeJS.ProcessEnv): string {
  const resolved = resolveRegistryDir(env);
  if (resolved.seed) {
    const report = seedRegistry(resolved.seed, resolved.dir);
    log("compose").info("registry seeded from the installer", { dir: resolved.dir, ...report });
  }
  return resolved.dir;
}

/**
 * Composition root for one install: opens the store and the vault, picks the model provider,
 * wires enforcement, sessions, the conversation agent, the scheduler and the kill switch. The
 * daemon server, the CLI and the tests all go through this so there is exactly one wiring.
 */
export async function composeRuntime(opts: ComposeOptions = {}): Promise<RuntimeApp> {
  const logger = log("compose");
  const env = opts.env ?? process.env;
  // helpers-core (HL-2, ADR 0125), helpers-visible (HL-22): the composition's choice, else on
  // unless `FORERUNNER_HELPERS=0` when the daemon starts.
  const helpersOffered = opts.helpers?.offered ?? env.FORERUNNER_HELPERS?.trim() !== "0";
  const dirs = opts.dirs ?? appDirs({ env });
  let config = opts.config === undefined ? readConfig(dirs) : opts.config;
  const clock = opts.clock ?? systemClock;
  const defaultStateUrl = `sqlite:${join(dirs.data, "state.sqlite")}`;
  const stateUrl = opts.stateUrl ?? env.FORERUNNER_STATE_URL ?? config?.stateUrl ?? defaultStateUrl;
  const store = await openStore({ url: stateUrl, clock });
  // Private memory stays on this PC (spec "never leave that PC", ADR 0002): next to a shared
  // state the agent_private scope lives in a local index; the shared store never sees it.
  const indexUrl =
    opts.privateIndexUrl === undefined ? privateIndexUrl(stateUrl, dirs) : opts.privateIndexUrl;
  let privateStore: StateStore | null = null;
  if (indexUrl) {
    try {
      privateStore = await openPrivateIndex(indexUrl, clock);
    } catch (e) {
      await store.close().catch(() => undefined);
      throw e;
    }
  }
  const vault = opts.vault ?? (await openVault({ profile: config?.profile ?? "default", env }));
  const events = new EventEmitter();
  events.setMaxListeners(100);

  // Identity (ADR 0082): this install's own human, by selector (the caller's, FORERUNNER_HUMAN,
  // config.json's id, then its email), never the store's first row: on a shared store that row
  // is another person. Created on first run only when nothing names one and the store holds
  // none (or none with the configured email); several humans and no selector refuse the start.
  // w8-own-devices (W8-own-1, W8-own-2; D9): a store holds one person's data. The human this
  // install created is recorded in its own settings folder, and `only` binds the store's one
  // human only when it is that one (or, with no record, on the install's own default store);
  // anything else is another person's Forerunner data, refused in words before anything is
  // written.
  // w8f-own-devices (W8e-left-32): an install from before the record on a store of its own that is
  // not its default one (its own Postgres) is known by its own device row there (the row its
  // identity file names): that row's human is its own, never refused as another person's data.
  const recordedHuman = readInstallHumanRecord(dirs);
  const ownStore = stateUrl === defaultStateUrl || stateUrl === "sqlite::memory:";
  let ranHereAs: string | undefined;
  // The install's own device key, read only where the store's rows are the evidence (no record,
  // not its own default store); firstDesktopOf reads it again below.
  const ownDeviceKey = recordedHuman === undefined && !ownStore ? readDesktopDeviceKey(dirs) : null;
  if (ownDeviceKey) {
    const row = await store.device.byPublicKey(ownDeviceKey).catch(() => undefined);
    if (row && !row.revoked && row.kind === "desktop") ranHereAs = row.owner_human_id;
  }
  const identitySelectors = installIdentitySelectors({
    humanId: opts.identity?.humanId,
    email: opts.identity?.email,
    env,
    config,
    createdHumanId: recordedHuman,
    ownStore,
    ranHereAs,
  });
  let human: HumanRow;
  let identity: InstallIdentity;
  try {
    ({ human, identity } = await bindInstallHuman(store, identitySelectors, (email) =>
      store.human.insert({
        name:
          opts.identity?.humanName ??
          config?.humanName ??
          env.USERNAME ??
          env.USER ??
          PLACEHOLDER_HUMAN_NAME,
        email: email ?? "",
        timezone: opts.identity?.timezone ?? config?.timezone ?? "UTC",
        notify_prefs: {},
        default_autonomy: 2,
        monthly_cap_usd_micro: usdMicro(DEFAULT_MONTHLY_CAP_USD),
        locale: "en",
      }),
    ));
  } catch (e) {
    // A refused start closes what it opened: the store and the private index next to it.
    await privateStore?.close().catch(() => undefined);
    await store.close().catch(() => undefined);
    throw e;
  }
  logger.info("install identity", { humanId: human.id, source: identity.source });
  // The creating install records its human at first start (W8-own-1's hardening), and an
  // install from before the record adopts the one human of its own default store once.
  // W8e-left-32: one bound only by its device row on another store records nothing; whether it
  // made the human is read from the store's desktop rows at every start (humanMadeHere below).
  if (
    (identity.source === "created" || (identity.source === "only" && ownStore)) &&
    stateUrl !== "sqlite::memory:"
  ) {
    try {
      if (writeInstallHumanRecord(dirs, human.id))
        logger.info("install identity recorded in the settings folder", { humanId: human.id });
    } catch (e) {
      logger.warn("install identity not recorded", { error: errorMessage(e) });
    }
  }
  // w8f-own-devices (W8e-left-25): whether this install made the human; the person's other
  // device, bound by a selector to a store another install made, renames nobody in setup.
  // fixup-w8f-own-devices: without a record and off its own default store, the human's first
  // desktop row on the store says which computer made them (identity.ts firstDesktopOf).
  let recordedNow = readInstallHumanRecord(dirs);
  const firstDesktop =
    identity.source !== "created" && recordedNow === undefined && !ownStore
      ? await firstDesktopOf(store, human.id, ownDeviceKey)
      : undefined;
  /**
   * w8g-own-devices (W8f-left-9): a start whose row is the human's first on the store (this
   * install made them) writes the install record, so the answer outlives the row: after the
   * person revokes this computer's row in Settings > Devices it registers a new row and key, and
   * the record still says made here. Nothing is written on the in-memory store.
   */
  const recordMadeHere = () => {
    if (stateUrl === "sqlite::memory:") return;
    try {
      if (writeInstallHumanRecord(dirs, human.id)) {
        recordedNow = human.id;
        logger.info("install identity recorded: this computer's row is its human's first", {
          humanId: human.id,
        });
      }
    } catch (e) {
      logger.warn("install identity not recorded", { error: errorMessage(e) });
    }
  };
  if (firstDesktop === "this") recordMadeHere();
  let madeHere = humanMadeHere({
    identity,
    recordedHumanId: recordedNow,
    ownStore,
    firstDesktop,
  });
  /**
   * l4-cred-engine L4-creds-3: the person's time zone as stored now, for a sentence that names a
   * time (a zone changed in Settings applies at once; the composed row keeps the one at start).
   */
  const zoneNow = async (): Promise<string | undefined> =>
    (await store.human.get(human.id).catch(() => undefined))?.timezone ?? human.timezone;
  if (identity.staleConfigHumanId) {
    // The recorded id named nobody in this store (the install moved, or the row is gone with a
    // lost data folder): the configured email decided, or, on a store that held nobody, the
    // human was created again (U-050); the id is re-recorded below.
    logger.warn(
      identity.source === "created" && !identitySelectors.email
        ? "config.json humanId names nobody in this store (the data folder is new); the human and agent are created again"
        : "config.json humanId names nobody in this store; bound by the configured email",
      {
        staleHumanId: identity.staleConfigHumanId,
        humanId: human.id,
        source: identity.source,
      },
    );
  }
  // An install started from its config.json records the human it found or created there, so
  // a later email change in the store never rebinds it; an override from the environment or
  // the caller is for this start only and is never written.
  if (
    opts.config === undefined &&
    config &&
    (identity.source === "email" || identity.source === "only" || identity.source === "created") &&
    rememberBoundHuman(dirs, human.id)
  ) {
    logger.info("install identity recorded in config.json", { humanId: human.id });
  }
  const principals = await store.agent.principals(human.id);
  // A caller that resolved the agent itself (the cloud runner) names it by id; the pick must be
  // that agent, never another of the human's or anyone else's.
  const wantedAgentId = opts.identity?.agentId?.trim() || undefined;
  const picked = pickPrincipal(principals, {
    id: wantedAgentId,
    name: opts.identity?.agentName ?? env.FORERUNNER_AGENT_NAME,
  });
  if (wantedAgentId && picked?.id !== wantedAgentId) {
    await privateStore?.close().catch(() => undefined);
    await store.close().catch(() => undefined);
    throw new ForerunnerError(
      "not_found",
      `agent ${wantedAgentId} is not one of human ${human.name}'s active principal agents`,
      { details: { agentId: wantedAgentId, humanId: human.id } },
    );
  }
  // w8-shared-repo (W8-repo-2, W8a-left-13; D-W8-41): the agent's default name is the person's
  // ("Ada's agent", from the name the setup gave), or "Agent" while the person has none (the
  // placeholder "me" and the computer's account name name no one on GitHub); never "Alice" for
  // everyone. A name the caller or FORERUNNER_AGENT_NAME gives is kept.
  const namedAgent = opts.identity?.agentName ?? env.FORERUNNER_AGENT_NAME;
  const setupName = opts.identity?.humanName ?? config?.humanName ?? null;
  let agent =
    picked ??
    (await store.agent.insert({
      name: namedAgent ?? defaultAgentName(setupName),
      owner_human_id: human.id,
      model_config: {},
      memory_location: join(dirs.data, "memory", "agents"),
      status: "active",
      kind: "principal",
    }));
  // w8-carried-tail (W8d-left-15): a name the caller or FORERUNNER_AGENT_NAME gave is a choice,
  // recorded so: a later start without it (or a Save of the person's name) never replaces it.
  if (!picked && namedAgent) {
    await store.auditLog
      .append({
        tool: AGENT_RENAME_AUDIT_TOOL,
        allowed: true,
        human_id: human.id,
        agent_id: agent.id,
        input_summary: redactLogText(`(new) -> ${JSON.stringify(agent.name)}`),
        result_summary: `version ${agent.version}`,
      })
      .catch((e: unknown) =>
        logger.warn("the agent's chosen name was not recorded", { error: errorMessage(e) }),
      );
  }
  // w8-carried-tail (W8d-left-15): an install from before the default name keeps "Alice" until
  // the person renamed it or saved their name; now a default nobody chose (no rename record of a
  // choice: "Alice", "Agent", or a name Forerunner made follow the person's) follows the person's
  // name here too. A name the caller, FORERUNNER_AGENT_NAME or the person chose is never replaced
  // (the rename record says so: a person who named the agent "Alice" in Settings keeps it).
  // fixup-w8-carried-tail: only a name the person gave counts (the setup assistant's profile
  // step and Settings' Your name write it to config.json; the caller's identity); `human.name` of
  // an install whose person never named themselves is the computer's account name ("JSmith"),
  // which names no one on GitHub. Without a given name the legacy "Alice" becomes "Agent" and
  // any other name stays as it is.
  if (picked && !namedAgent) {
    const record = await agentNameRecord(store, picked, env.FORERUNNER_AGENT_NAME);
    const wanted =
      setupName !== null
        ? defaultAgentName(setupName)
        : picked.name.trim() === LEGACY_DEFAULT_AGENT_NAME && record === null
          ? NEUTRAL_AGENT_NAME
          : picked.name;
    const taken = principals.some(
      (p) => p.id !== picked.id && p.name.toLowerCase() === wanted.toLowerCase(),
    );
    if (!taken && wanted !== picked.name && isDefaultAgentName(picked.name, undefined, record)) {
      agent = await store
        .transaction(async (tx) => {
          const after = await tx.agent.update(picked.id, picked.version, {
            name: wanted,
            author_human: human.id,
          });
          await tx.auditLog.append({
            tool: AGENT_RENAME_AUDIT_TOOL,
            allowed: true,
            human_id: human.id,
            agent_id: after.id,
            input_summary: redactLogText(
              `${JSON.stringify(picked.name)} -> ${JSON.stringify(wanted)}`,
            ),
            result_summary: `version ${after.version}; ${AGENT_NAME_FOLLOWS_MARK}`,
          });
          return after;
        })
        .catch((e: unknown) => {
          logger.warn("the agent's default name was not updated", { error: errorMessage(e) });
          return picked;
        });
    }
  }
  // ADR 0128: limits an earlier version kept in francs become dollars, once, before anything reads
  // a limit. A failure refuses the start: work must not run on limits nobody set.
  try {
    ({ human, config } = await francsToDollars({
      store,
      human,
      agentId: agent.id,
      config,
      dirs: opts.config === undefined ? dirs : null,
      env,
    }));
  } catch (e) {
    await privateStore?.close().catch(() => undefined);
    await store.close().catch(() => undefined);
    throw e;
  }
  await tellAutomaticMerging(store, human.id, agent.id).catch((e: unknown) =>
    logger.warn("the notice about automatic merging was not filed", { error: errorMessage(e) }),
  );
  // The principal as this process shows it (`RuntimeApp.agent`): a rename from Settings
  // (U-025) updates `name` in place, so nothing below keeps a copy of the name it started with.
  const principal: RuntimeApp["agent"] = { id: agent.id, name: agent.name };
  // The critic is its own agent (spec H.1): a clean context, its own token, its own rows.
  const criticAgent =
    (
      await store.agent.list({ owner_human_id: human.id, kind: "critic" } as never, { limit: 1 })
    )[0] ??
    (await store.agent.insert({
      name: "Critic",
      owner_human_id: human.id,
      model_config: {},
      memory_location: join(dirs.data, "memory", "critic"),
      status: "active",
      kind: "critic",
    }));

  // Schema compatibility with the shared state (spec M): the store's applied migration version
  // against the one this code ships. A mismatch pauses every sync below from here on, audits
  // it and files one inbox item; the peer feed and the update health check re-evaluate.
  const schemaSync = new SchemaSync({
    store,
    clock,
    humanId: human.id,
    localSchemaVersion: opts.schemaSync?.localSchemaVersion,
    minSchema: opts.schemaSync?.minSchema,
  });
  await schemaSync.refresh("startup");

  // Billing (ADR 0044): the human's sources from the vault, both when both credentials exist
  // (a `subscription` row for the OAuth token, an `api_key` row for the key; a `fake` row only
  // when nothing else exists), the pick per task through the router (below), and the source
  // the loop paths (critic, chat, evals) name by default: the key when there is one. Their
  // calls are booked to the source that paid, which the routed provider (below) chooses.
  // The plan allowance (`limits.planUsdMicro`): the option, the environment, config.json,
  // else the default, so the plan share cap is never silently absent.
  // `let`: Settings changes it while the daemon runs (`billing.planAllowance` below), and a
  // credential saved later seeds its row with the allowance in force then, not this one.
  let planAllowance = resolvePlanAllowance([
    { value: opts.billing?.planUsdMonthly, origin: "option" },
    { value: env[PLAN_USD_MONTHLY_ENV], origin: "env" },
    { value: config?.subscription?.planUsdMonthly, origin: "config" },
  ]);
  const billingRows = await seedBillingSources({
    store,
    vault,
    humanId: human.id,
    env,
    planAllowance,
  });
  const rowFor = (ref: string) => billingRows.find((r) => r.credential_ref === ref && r.enabled);
  const hasKey = await vault.has(SECRET_NAMES.anthropic);
  const hasOauth = await vault.has(SECRET_NAMES.anthropicOauth);
  // TR-10: whether a Claude subscription is saved now, for the sessions' grant (Claude Code's
  // tools): set at the start and when one is saved in the setup assistant (`credentialSaved`),
  // so a subscription saved while the daemon runs is served without a restart.
  let subscriptionSaved = hasOauth;
  const billingSourceId =
    (hasKey ? rowFor(SECRET_NAMES.anthropic)?.id : undefined) ??
    (hasOauth ? rowFor(SECRET_NAMES.anthropicOauth)?.id : undefined) ??
    billingRows.find((r) => r.enabled)?.id ??
    billingRows[0]?.id ??
    "";
  const personalRunner =
    opts.billing?.personalRunner ?? env.FORERUNNER_RUNNER_PERSONAL?.trim() !== "0";
  // Anthropic's web search on the API key ('web-search', the owner's decision of 2026-11-02):
  // on unless `FORERUNNER_WEB_SEARCH=off`; the marks a refusal leaves on the key's billing
  // source (search switched off for the account, a project's lists refused), read at the start,
  // after a refusal and on the scheduler's tick.
  const webSearchOn = webSearchEnabled(env);
  const webSearchMarks = new WebSearchMarks({ store, vault, clock, humanId: human.id });
  await webSearchMarks.refresh();
  // What this install offers each credential (U-078, the chooser's `capabilitiesOf` inputs): the
  // page reader, host commands and Docker, read at every pick (the three are declared below and
  // read only once a pick is made); 'web-search' and 'sites' add theirs here.
  const chooserFacts = (): ChooserFacts => ({
    webFetch: webFetchOn,
    // 'web-search': the API key searches unless this install or the account switched it off.
    keySearch: webSearchOn && !webSearchMarks.keySearchOff(),
    keySearchOff: webSearchMarks.keySearchOff(),
    // 'sites': the page reader runs on the subscription too, through the SDK's tool server.
    subscriptionPages: webFetchOn,
    hostCommands: sdkHostCommands,
    dockerReady: (() => {
      try {
        const r = sandbox.readiness.current();
        return r ? r.state === "ready" : null;
      } catch {
        return null;
      }
    })(),
    ...(opts.billing?.facts ?? {}),
  });
  /**
   * Whether Docker is ready now, asked again: the last answer may be from before Docker Desktop
   * had started (both start with Windows), or from before it was closed.
   */
  const dockerReadyNow = async (): Promise<boolean> => {
    const known = chooserFacts().dockerReady === true;
    await sandbox.readiness.check({ force: !known }).catch(() => null);
    return chooserFacts().dockerReady === true;
  };
  const taskBilling = new RouterTaskBilling({
    store,
    vault,
    clock,
    humanId: human.id,
    personalRunner,
    ...(opts.billing?.probe ? { probe: opts.billing.probe } : {}),
    facts: chooserFacts,
    // d1109-cred-engine CE-7 (ADR 0120): under 'Subscription first, then ask' the one card per
    // stop, priced as the Start check prices the waiting work (never above a session's work
    // budget); called only after the composition is complete.
    ask: async (stop) => {
      const row = await store.billingSource.get(stop.sourceId).catch(() => undefined);
      const projects = new Set([
        stop.projectId,
        ...waitingOf((row?.limits ?? {}) as Record<string, unknown>).map((w) => w.projectId),
      ]);
      // w8i-carried-minor (W8i-tc-estlag, never cut): the card's figure from the estimates the
      // Start dialog reads (a Redo since the session started is no sample any more).
      await refreshEstimates();
      let estimateUsdMicro = 0;
      for (const projectId of projects) {
        const project = await store.project.get(projectId).catch(() => undefined);
        if (!project) continue;
        const cap = sessionCapNow(project.settings);
        const check = await startCheck(
          { store, estimates, defaultEstimateUsdMicro: 500_000, sandbox: sandbox.gate },
          projectId,
          cap,
        ).catch(() => null);
        // l4-cred-screens (L4-creds-15): the one figure the Start dialog and the plan card show
        // too: the promise (runnable tasks and their followers, each with its review part) and
        // what is left of the task whose run met the stop (claimed while the card is filed,
        // d1109-cred-screens CS-8), within the work budget. Before, the card priced the claimed
        // task at its raw estimate and left out its review part and its followers.
        const inFlight = await inFlightWork(
          { store, estimates, defaultEstimateUsdMicro: 500_000 },
          projectId,
        );
        if (check) estimateUsdMicro += waitingWorkUsdMicro(check, inFlight);
      }
      // "Use API key" is offered only when the caps have room for it: with the month cap
      // reached, the key could do nothing, so no card asks (the work waits as under 'wait').
      const capOf = await store.human.get(human.id).catch(() => undefined);
      const monthCap = capOf?.monthly_cap_usd_micro ?? 0;
      if (monthCap && monthCap > 0) {
        const room = await checker
          .room(
            { humanId: human.id },
            {
              phase: "work",
              caps: { monthUsdMicro: monthCap, sessionUsdMicro: Number.MAX_SAFE_INTEGER },
            },
          )
          .catch(() => null);
        if (typeof room === "number" && room <= 0) return;
      }
      const filed = await ensureAskCard(
        { store, clock, humanId: human.id, estimateUsdMicro },
        stop,
      );
      if (filed) events.emit("inbox", {});
    },
  });

  // Model provider: injected (tests), else the routed provider over the person's credentials,
  // else none (chat and sessions refuse). Every call outside a task run asks the router which
  // credential pays, in the person's order (U-078, ADR 0100; without one, ADR 0098's choice:
  // the key when there is one), and runs on the provider that credential is for: an API key or
  // plan credits on the Messages API, the subscription's token in Claude Code only (U-048,
  // ADR 0098), each read from the vault per call (U-049).
  const sourceProviders = new Map<string, ModelProvider>();
  const providerForSource = async (source: BillingSource): Promise<ModelProvider | null> => {
    const known = sourceProviders.get(source.id);
    if (known) return known;
    let built: ModelProvider | null = null;
    if (source.kind === "subscription") {
      built = new ClaudeCodeProvider({
        token: () => vault.get(source.credentialRef),
        cwd: join(dirs.cache, "claude-code"),
        baseURL: config?.anthropicApiBase,
        ...(opts.sdkQuery ? { query: opts.sdkQuery } : {}),
        clientApp: `forerunner/${opts.appVersion ?? env.FORERUNNER_VERSION ?? APP_VERSION}`,
        clock,
      });
    } else if (source.kind === "api_key" || source.kind === "plan_credits") {
      const key = await vault.get(source.credentialRef);
      if (!key) return null;
      built = new AnthropicMessagesProvider({
        apiKey: key,
        // Read before every request (U-049): a key replaced in the app is used at once.
        apiKeySource: () => vault.get(source.credentialRef),
        ...(opts.fetchImpl ? { fetch: opts.fetchImpl } : {}),
        baseURL: config?.anthropicApiBase,
        defaultHeaders: config?.anthropicWorkspaceId
          ? { "anthropic-workspace-id": config.anthropicWorkspaceId }
          : undefined,
        clock,
      });
    }
    if (built) sourceProviders.set(source.id, built);
    return built;
  };
  const routed =
    !opts.provider && (hasKey || hasOauth)
      ? new RoutedProvider(
          {
            billing: taskBilling,
            providerFor: providerForSource,
            sources: () => stateSources(store)(human.id),
            humanId: human.id,
            agentId: agent.id,
            runner: opts.billing?.runner ?? "pc",
            clock,
            store,
            // The table in force at the call (declared below; read only when a call is made).
            pricing: (modelId) => pricingFor(modelId, pricingTable),
            // CE-4 (ADR 0120): no order of its own; the person's policy, read at every pick.
            fastMode: hasKey,
            // CE-11: the session log names a reset in the person's clock.
            timezone: async () => (await store.human.get(human.id).catch(() => null))?.timezone,
            // CE-8: a refused key is asked nothing (the model list, an output limit) until a
            // different one is saved.
            refused: async (source) => !!(await refusedSince(source, vault).catch(() => null)),
          },
          "chat",
        )
      : null;
  const provider: ModelProvider | null = opts.provider ?? routed;
  // The critic's, the intake's and the model watch's own purposes (the policy's per-purpose
  // kinds); an injected provider serves them all as before.
  const criticProvider: ModelProvider | null = routed?.withPurpose("critic") ?? provider;
  const intakeProvider: ModelProvider | null = routed?.withPurpose("interactive") ?? provider;
  const batchProvider: ModelProvider | null = routed?.withPurpose("batch") ?? provider;
  const providers = new ProviderRegistry();
  if (batchProvider) providers.register(batchProvider);
  const criticProviders = new ProviderRegistry();
  if (criticProvider) criticProviders.register(criticProvider);
  const sdkHostCommands = sdkHostCommandsEnabled(env, opts.billing?.hostCommands);
  /**
   * w8i-redo-words (W8i-chf-sessiondefault, ADR 0008 point 2): the session cap a project's
   * settings give now, in USD micro-units: the dollar figure set (an override, the project's
   * budget) or the default $5.00. Every reader of a session's cap (the Start dialog, a start, the
   * ask card, the kept start, chat) reads this one helper, so the amount the person reads is the
   * amount a session may spend.
   */
  const sessionCapNow = (settings: JsonObject | null | undefined): number =>
    sessionCapFromSettings(settings, clock.now(), defaultSessionCapUsdMicro()).usdMicro;
  const ledgerStore = new StateLedgerStore(store);
  // The pricing table in force: built-ins plus <config>/pricing.json; the model watch's
  // onAdopted replaces it (below) so the next run is priced at the adopted rows.
  let pricingTable: PricingTable = await loadPricing(join(dirs.config, PRICING_FILE_NAME));
  const costLedger = new CostLedger({
    sink: ledgerStore,
    query: ledgerStore,
    runs: ledgerStore,
    sessions: ledgerStore,
    clock,
    pricing: pricingTable,
  });

  // Context layer (ADR 0003): the native pipeline is always on; the Headroom proxy is probed
  // only for projects whose settings.context.compression is "headroom", never assumed.
  let headroom: HeadroomPort;
  if (opts.headroom) headroom = opts.headroom;
  else {
    const resolved = headroomFromEnv(env, { clock });
    if (resolved.error) logger.warn("headroom disabled", { error: resolved.error.message });
    headroom = resolved.port;
  }
  const managedHeadroom =
    !opts.headroom && env.FORERUNNER_HEADROOM_MANAGED === "1" && headroom.url
      ? new ManagedHeadroomProcess({
          port: Number(new URL(headroom.url).port) || DEFAULT_HEADROOM_PORT,
          logDir: dirs.logs,
          env,
        })
      : null;
  if (managedHeadroom && !managedHeadroom.start())
    logger.warn("headroom proxy could not be started; continuing without it");
  /** Work in the cloud (ADR 0138), made once what it needs is there. */
  let cloudWork: CloudWork | null = null;
  const context = new ContextManager({
    clock,
    headroom,
    originalsDir: join(dirs.cache, "context"),
    countTokens: (t) => (provider ?? unavailableProvider()).countTokens(t),
    settingsFor: async (projectId) =>
      contextSettingsFrom(projectId ? (await store.project.get(projectId))?.settings : undefined),
    onNotice: (sessionId, sel) =>
      logger.warn("headroom not in use", { sessionId, notice: sel.notice }),
  });
  // ADR 0138: what the cloud's running work may still cost counts as spent for the caps.
  const checker = new CapChecker({
    query: {
      list: (f) => ledgerStore.list(f),
      sum: async (f) => {
        const s = await ledgerStore.sum(f);
        if (f.sessionId || f.taskId || f.runId) return s;
        const held = cloudWork?.heldUsdMicro(f.projectId) ?? 0;
        return held ? { ...s, usd_micro: s.usd_micro + held } : s;
      },
    },
    clock,
    caps: { monthUsdMicro: Number.MAX_SAFE_INTEGER, sessionUsdMicro: Number.MAX_SAFE_INTEGER },
  });
  const caps = new DynamicCaps(store, checker);
  /**
   * R0-16 (U-116, spec I.5): the month's cap or the project's budget whose 80% line the spend has
   * reached, read now with nothing cached (a raise counts at once, unlike the calls' minute
   * cache) and no estimate. The month first, as the caps checker orders them. A limit at or past
   * its cap is not a line here: a task then starts and its first call meets the cap's stop (the
   * pause with its card, ADR 0112), as before. While either is at or past its cap there is no
   * line at all (review of fix/s4-eighty, nit 1): the cap that binds speaks with its own stop.
   * Before, a month past its cap was skipped and the project's 80% line returned, so the row
   * and the session said to raise the project's budget, which would not have let anything run.
   */
  const outerLineOf = async (scope: {
    humanId: string;
    projectId: string;
  }): Promise<OuterLine | null> => {
    const person = await store.human.get(scope.humanId);
    const project = await store.project.get(scope.projectId);
    const monthUsdMicro = person?.monthly_cap_usd_micro ?? 0;
    const projectUsdMicro = project?.budget_usd_micro ?? 0;
    if (!(monthUsdMicro > 0) && !(projectUsdMicro > 0)) return null;
    const r = await checker.check(scope, 0, {
      phase: "work",
      caps: {
        monthUsdMicro: monthUsdMicro > 0 ? monthUsdMicro : Number.MAX_SAFE_INTEGER,
        ...(projectUsdMicro > 0 ? { projectUsdMicro } : {}),
        sessionUsdMicro: Number.MAX_SAFE_INTEGER,
      },
    });
    const counted = (l: { level: string }) =>
      (l.level === "month" && monthUsdMicro > 0) || (l.level === "project" && projectUsdMicro > 0);
    if (r.levels.some((l) => l.decision === "stop" && counted(l))) return null;
    for (const l of r.levels) {
      if (l.decision !== "finish_current") continue;
      if (l.level === "month" && monthUsdMicro > 0)
        return { level: "month", capUsdMicro: l.cap, spentUsdMicro: l.spent };
      if (l.level === "project")
        return { level: "project", capUsdMicro: l.cap, spentUsdMicro: l.spent };
    }
    return null;
  };

  /** F128 (ADR 0131): what counts against the month's cap or the project's budget, read now. */
  const outerSpentOf = async (
    scope: { humanId: string; projectId: string },
    level: "month" | "project",
  ): Promise<number | undefined> => {
    const r = await checker.check(scope, 0, {
      phase: "work",
      caps: {
        monthUsdMicro: Number.MAX_SAFE_INTEGER,
        projectUsdMicro: Number.MAX_SAFE_INTEGER,
        sessionUsdMicro: Number.MAX_SAFE_INTEGER,
      },
    });
    return r.levels.find((l) => l.level === level)?.spent;
  };

  // Enforcement.
  const tokens = new TokenIssuer({ now: () => clock.now() });
  const kill = new KillSwitch(
    tokens,
    async (scope, _reason, by) => {
      // Freeze claims: release every claim held by the stopped agent(s) so peers can continue.
      // The task's reason says whose stop it was (design §4.9): "Forerunner was closed" for
      // Quit, "Stopped: Stop all" for the kill switch, never "kill switch".
      // Only the signed-in human's agents (U-063): this switch ends this install's runs only,
      // so on a shared store another person's claims are theirs, held by runs this daemon
      // neither stopped nor can stop. That holds for Quit (`POST /shutdown`), Stop all and a
      // kill scoped to an agent alike.
      const own = (await store.agent.forOwner(human.id, { limit: 100 })).map((a) => a.id);
      const agents =
        scope === "all" ? own : scope.agentId && own.includes(scope.agentId) ? [scope.agentId] : [];
      // W8-own-4: and only the claims this runtime holds: the person's cloud runner runs as
      // the same agent, and its claims are its own runs', which this stop neither stopped nor
      // can stop.
      for (const id of agents)
        for (const t of await store.task.claimedBy(id)) {
          if (t.claimed_device && t.claimed_device !== claimHolder.deviceId) continue;
          await store.task
            .releaseClaim(t.id, id, taskReasonForStop(by ?? "stop_all"), t.claimed_device ?? null)
            .catch(() => undefined);
        }
    },
    // Whatever lifts the kill (Resume in the header or the tray, a start from the phone, a
    // plan that starts a session) also removes `kill.json`, so the next start does not apply
    // it again (U-019, U-032).
    () => clearKillRequest(dirs.runtime),
  );
  // A managed proxy dies with the global stop, like every other child process (ADR 0003).
  managedHeadroom?.bindKillSwitch(kill);
  const ports = statePorts(store);
  // Shared secrets (spec S.13, ADR 0065): the resolver reads this install's own vault first
  // and then the wrapped copy the shared state holds for this agent on this install, bound
  // once the daemon's device row exists (below, with the remote presence). Nothing is cached
  // in clear; every unwrap for a tool call is an audit row naming the secret, never the value.
  const sharedSecretService = new StoreSharedSecretService(store, { clock, installId: null });
  const sharedSecrets = new SharedSecretVault({
    local: vault,
    source: sharedSecretService,
    agentId: agent.id,
    onResolved: async (info) => {
      await store.auditLog.append({
        tool: SHARED_SECRET_AUDIT.resolved,
        human_id: human.id,
        agent_id: agent.id,
        input_summary: `name=${info.name} grant=${info.grantId} owner=${info.ownerHumanId}`,
        result_summary: "unwrapped for a tool call on this install",
        allowed: true,
        occurred_at: clock.nowIso(),
      });
    },
  });
  const secrets = new SecretResolver(sharedSecrets);

  // The ladder and effort table in force (spec D, ADR 0039): the built-ins with the adopted
  // <config>/models.json applied; a malformed file is ignored with an audit row. The holder is
  // replaced in place when the model watch adopts a change (onAdopted, below), so the next run
  // and the next chat turn pick the adopted rung and effort without a restart.
  const modelSettings = new FileModelSettingsStore({
    configDir: dirs.config,
    nowIso: () => clock.nowIso(),
  });
  const modelConfig = await readEffectiveModelConfig({
    settings: modelSettings,
    audit: store.auditLog,
    clock,
    humanId: human.id,
  });
  /**
   * The rung model of a tier on the provider, from the tables in force; `ladder.ts` is the
   * one source of model ids, so a provider the ladder does not know throws here as it does
   * in the executor (the closures below call this per run, never at compose).
   */
  const rungModelFor = (p: ModelProvider, tier: ModelTier): string =>
    modelIdFor(tier, p.name, modelConfig.get().ladder);
  /** Pricing closures that follow the tables in force, so an adopted change prices the next call. */
  const cloudModel = (tier: ModelTier) => modelIdFor(tier, "anthropic", modelConfig.get().ladder);
  const livePricing = (p: ModelProvider, modelOf: () => string): RunPricing => ({
    estimate: (inputTokens, maxOutputTokens, cachedInputTokens) =>
      pricingForProvider(p, modelOf(), pricingTable).estimate(
        inputTokens,
        maxOutputTokens,
        cachedInputTokens,
      ),
    searches: (n) => pricingForProvider(p, modelOf(), pricingTable).searches?.(n) ?? 0,
    cost: (usage) => pricingForProvider(p, modelOf(), pricingTable).cost(usage),
  });

  // Extensions (spec K, L): the registry behind the panel and the gate in front of every tool
  // call. A disabled, pending, removed or errored extension's tool is refused in code.
  const catalog =
    opts.catalog ??
    new ExtensionCatalog(loadBuiltinCatalog(), {
      remoteUrl: catalogUrlFromEnv(env),
      fetch: opts.fetchImpl,
    });
  const extensions = new ExtensionRegistry({
    extensions: store.extension,
    audit: store.auditLog,
    clock,
    catalog,
    approvals: new HumanRequestExtensionApprovals(store.humanRequest),
    connectors: opts.connectors ?? new DefaultMcpConnectorFactory(),
    secrets,
    tokens,
    fetch: opts.fetchImpl,
    // Capability modules that charge through the ledger name the extension in the
    // `specialist` column as `extension:<id>`. Bridged MCP calls report no price of their
    // own, so a connector's cost reads 0 until a capability module charges through the ledger
    // (runtime.md, "Extension cost").
    ledgerCost: async (id) => {
      const key = `extension:${id}`;
      const buckets = await store.costLedger.breakdown("specialist");
      return buckets.find((b) => b.key === key)?.usd_micro ?? 0;
    },
    events: (e) => events.emit("extension", e),
  });
  const gate = new ExtensionGate({ registry: extensions, clock, audit: store.auditLog });
  const hookDeps: HookDeps = {
    tokens,
    caps,
    secrets,
    kill,
    clock,
    ledger: ports.ledger,
    audit: ports.audit,
    approvals: ports.approvals,
  };
  const writers = new FolderWriters();
  const hooks = new DaemonHooks(hookDeps, gate, extensions, writers);
  const driver = new LoopAgentDriver({ hooks, kill, clock });
  // The Agent SDK driver (ADR 0004): the same hooks, kill switch and clock; `queryImpl` is
  // the test seam so no test spawns Claude Code. A task picks it when its billing source is a
  // subscription (ADR 0044); the credential is read from the vault at that run's start.
  const sdkDriver = new SdkAgentDriver({
    hooks,
    kill,
    clock,
    // L4-creds-10: a subscription's task runs use the configured API address, as chat does.
    ...(config?.anthropicApiBase ? { baseURL: config.anthropicApiBase } : {}),
    ...(opts.sdkQuery ? { queryImpl: opts.sdkQuery } : {}),
    ...(opts.sdkToolServer ? { toolServer: opts.sdkToolServer } : {}),
  });
  // The driver specialists run on by default (ADR 0004, ADR 0043): the in-process loop
  // driver built above, on an API-style source. The registry names Claude Code tools and
  // each driver maps them, so the default is set here, next to the drivers, and
  // `specialistSpecFrom` follows it: "loop" maps `cc:` names to the built-ins, "sdk" passes
  // them through unchanged. Per task the executor asks for the "sdk" form when the billing
  // pick names a subscription (ADR 0044).
  const specialistDriver: SpecialistDriver = "loop";

  // Registry and tools. A run starts with the built-in tools plus whatever the enabled
  // connectors bridge at that moment; the gate covers runs already in flight.
  const registryDir = opts.registryDir ?? env.FORERUNNER_REGISTRY_DIR ?? seededRegistryDir(env);
  const tools = fileTools();
  // U-022 (ADR 0095): every specialist on the loop driver may ask the person; the questions go
  // to the Inbox and the run ends (the executor adds the name to each run's allowlist).
  tools.register(askPersonTool({ store }));
  // skills-run (SK-1, ADR 0124): use_skill reads a run's skills from the versions it started
  // with; the hooks admit a call only for a skill in the run's token that is still switched on.
  const skillBook = new RunSkillBook();
  // skills-find (SK-8): a run's skills copied into its working folder (removed at its end); a
  // copy a crash left behind goes at this start, before any run.
  const skillCopies = new SkillCopies({ recordFile: join(dirs.data, "skill-copies.json") });
  try {
    for (const gone of skillCopies.sweep())
      logger.info("a run's skills copy left by a crash was removed", { folder: gone });
  } catch (e) {
    logger.warn("skills copies not swept", { error: errorMessage(e) });
  }
  // helpers-core (HL-3, HL-9): every helper's copy and git data a crash left behind go at this
  // start, before any run (a helper's copy lives only while its helper runs).
  const helpersRoot = helpersRootOf(dirs.worktrees);
  const helpersSwept = await sweepHelperCopies(helpersRoot).catch((e: unknown) => {
    logger.warn("helper copies not swept", { error: errorMessage(e) });
    return 0;
  });
  if (helpersSwept > 0)
    logger.info("helper copies left by a crash were removed", { count: helpersSwept });
  tools.register(
    useSkillTool({
      book: skillBook,
      switchedOn: (projectId, name) => skillCatalog.switchedOn(projectId, name),
    }),
  );
  // Web research (ADR 0107, the owner's decision of 2026-11-01): the loop driver's `cc:WebFetch`,
  // so the researcher and the science-evaluator run on an API key too, and on a subscription
  // the same reader through the Agent SDK's tool server ('sites'). Public pages only, never this
  // computer or the local network, GET without credentials, size and time limits, the project's
  // "Web pages research may read" read at every call; each refusal is an audit row with its
  // reason. `FORERUNNER_WEB_FETCH=off` leaves it out, and then the intake plans no web work and
  // the plan card says so.
  const webFetchOn = webFetchEnabled(env);
  // 'web-search': the lists a run's search is sent with, read per run.
  const webSearchLists = webSearchListsResolver(store.project);
  if (webFetchOn)
    tools.register(
      web.webFetchTool({
        rules: webReadRulesResolver(store.project),
        audit: ports.audit,
        clock,
        env,
        // The development seam: only the scripted bench modes and tests (see the option).
        ...(opts.webReadLoopback === true ? { loopback: true } : {}),
      }),
    );
  // Cloudflare deploys (spec J.9, J.10, S.5, S.6, ADR 0035): the four tools go through the
  // same hooks and gate as every other tool; the deployer reads `project.settings.cloudflare`
  // per call, resolves the token by reference from the vault and asks the human through
  // `human_request` rows (production below autonomy 4, money at every level).
  cloudflare.registerCloudflareTools(
    tools,
    cloudflare.cloudflareToolDeps({
      projects: store.project,
      vault,
      approvals: new cloudflare.HumanRequestCloudflareApprovals(store.humanRequest, clock),
      audit: store.auditLog,
      clock,
      fetchImpl: opts.fetchImpl,
    }),
  );
  // Files and data (spec L.1, A.3, K.2): the registry behind the Data tab routes and the four
  // data tools. The tools run behind the hooks like any other; `data_register` outside the
  // run's allowed roots (or a URI) asks the human through the same approval port the hooks
  // use. Nothing under the projects root is ever a worktree.
  const dataAssets = new DataAssets({
    store,
    clock,
    projectsRoot: opts.data?.projectsRoot ?? join(dirs.data, "projects"),
    ...(opts.data?.limits ? { limits: opts.data.limits } : {}),
  });
  // A GitHub repository import (A.3, ADR 0069) resolves its token from the vault by reference
  // (the install's own `secret:github_token` when the request names none and the URL is on the
  // GitHub server the token belongs to) and hands it to git through the process environment;
  // the clone lands under `<data>/projects/<id>/repos`. U-108 (W8j-skfind-importtoken): that
  // server is the one setup names (`githubTokenHome`), so `owner/name` on a company server's
  // install is read there with its token, and github.com never receives that token.
  const importHome = githubTokenHome({
    githubApiBase: config?.githubApiBase,
    gitRemoteBase: opts.data?.gitRemoteBase,
  });
  const dataImporter = new DataImporter({
    assets: dataAssets,
    store,
    clock,
    vault,
    defaultTokenRef: `secret:${SECRET_NAMES.github}`,
    ...(importHome ? { gitRemoteBase: importHome } : {}),
    // d1109-onerepo-link (OR-04): read at the import, once the runtime is composed.
    repositoryUse: { checkHere: (repos, except) => repositoryUse.checkHere(repos, except) },
  });
  registerDataTools(tools, { assets: dataAssets, approvals: ports.approvals });
  // Desktop control (spec L.4, S.32; ADR 0021, ADR 0039): one controller per daemon behind the
  // six desktop_* tools. The gate inside every tool reads the binding per call: the
  // `desktop-control` extension row (off until a human installs and enables it), the project's
  // autonomy level and the human's allowlist. A machine without a usable desktop gets an
  // adapter that refuses every action in code. The indicator is a runtime bus event the
  // attached shells render as a banner; the log line is the fallback.
  const desktopDetect = opts.desktop?.detect ?? (() => desktop.detectAdapter({ env }));
  const desktopDetection = opts.desktop?.adapter ? null : await desktopDetect();
  // The file store guarded: a hand-edited file that does not read is a `validation` error
  // naming the file (every action refused, one audit row per refused read), never
  // `internal` with the parser's message.
  const desktopAllowlistFile = join(dirs.config, desktop.DESKTOP_ALLOWLIST_FILE);
  const desktopAllowlist =
    opts.desktop?.allowlist ??
    new GuardedAllowlistStore(
      new desktop.FileAllowlistStore({ path: desktopAllowlistFile }),
      desktopAllowlistFile,
      { audit: store.auditLog, clock },
    );
  const desktopController = new desktop.DesktopController({
    adapter:
      opts.desktop?.adapter ??
      desktopDetection?.adapter ??
      new UnavailableDesktopAdapter(
        desktopDetection ?? { platform: currentPlatform(), missing: ["desktop adapter"] },
      ),
    binding: desktopBindingResolver({
      extensions: store.extension,
      projects: store.project,
      humans: store.human,
      allowlist: desktopAllowlist,
    }),
    indicator: new desktop.CompositeIndicator([
      new BusIndicator(events),
      ...(opts.desktop?.indicator ? [opts.desktop.indicator] : []),
      new desktop.LogIndicator(),
    ]),
    audit: ports.audit,
    clock,
    kill,
    approvals: new desktop.HumanRequestDesktopApprovals(store.humanRequest),
    // Under the data dir of this install (never a worktree); `dirs` honours FORERUNNER_HOME.
    screenshotDir: (agentId) =>
      join(dirs.data, "desktop", safeSegment(agentId, "agent"), "screenshots"),
  });
  desktopController.attachKillSwitch(kill);
  desktopController.attachExtensionRegistry(extensions);
  desktop.registerDesktopTools(tools, desktopController);
  // Sandboxed browser (spec L.2, S.30, S.31; ADR 0014, ADR 0047): one session manager per
  // daemon behind the eight browser_* tools. The binding per run is the run token's domains
  // (the hooks refused a URL outside them already; the session policy covers subresources,
  // redirects and WebSockets), the project's block list and autonomy level. Chromium through
  // Playwright when the probe finds one, else the static page reader over HTTP with the same
  // policy, the same hop cap and the same extractor (`FORERUNNER_BROWSER_MODE` decides too).
  // The tools are offered to a run only while the `browser` capability row is installed and
  // enabled (added from the catalog, approved in the inbox); the gate refuses a run in flight
  // when it is toggled off, and the manager revokes its sessions at once.
  const browserProbe = browser.resolveChromiumExecutable(env);
  const browserMode = browserModeFor(env, browserProbe, opts.browser?.mode);
  const browserBinding = browserBindingResolver({
    claims: (runId) => tokens.claimsForRun(runId),
    projects: store.project,
    humans: store.human,
  });
  const browserManager = new browser.BrowserSessionManager({
    binding: browserBinding,
    approvals: new browser.HumanRequestApprovalPort(store.humanRequest, clock),
    audit: ports.audit,
    clock,
    launch: {
      appDirs: { env },
      ...(browserProbe.executablePath ? { executablePath: browserProbe.executablePath } : {}),
      timeoutMs: opts.browser?.launchTimeoutMs ?? 60_000,
    },
  });
  browserManager.attachKillSwitch(kill);
  const realBrowserTools = browser.browserTools(browserManager);
  const browserToolSpecs: ToolSpec[] =
    browserMode === "chromium"
      ? realBrowserTools
      : browser.staticBrowserTools(realBrowserTools, {
          binding: browserBinding,
          audit: ports.audit,
          clock,
          fetch: opts.browser?.fetch ?? opts.fetchImpl,
        });
  const browserToolNames = new Set(browserToolSpecs.map((t) => t.name));
  const browserOn = browserPresence(store.extension);
  extensions.onEvent((e) => {
    if (e.name !== BROWSER_CAPABILITY_NAME) return;
    browserOn.refresh().catch((err: unknown) => {
      logger.warn("browser capability presence not refreshed", { error: errorMessage(err) });
    });
    if (e.type === "extension.disabled" || e.type === "extension.removed") {
      browserManager
        .revoke(
          "all",
          `${BROWSER_CAPABILITY_NAME} ${e.type === "extension.removed" ? "removed" : "disabled"} in the Extensions panel`,
        )
        .catch((err: unknown) => {
          logger.warn("browser revoke after extension change failed", { error: errorMessage(err) });
        });
    }
  });
  // Agent email (spec S.15 to S.29; ADR 0013, ADR 0047): the four email_* tools over the
  // capability's ports (settings row, identity, sent log, approvals, policy, the mailbox
  // opened by reference from the vault), which the notifier's email channel shares below.
  // The mode, the caps and the blocked content are the policy's per call; the tools are
  // offered to a run only while the agent's settings name a mailbox and the mode is not off.
  const emailPorts = agentEmailPorts({
    store,
    clock,
    vault,
    agentId: agent.id,
    ...(opts.notifications?.mailboxFactory
      ? { mailboxFactory: opts.notifications.mailboxFactory }
      : {}),
  });
  const emailOn = emailPresence(emailPorts);
  // The projects' site allowlists (`settings.browser.allowedDomains`), read at compose and at
  // every session start: the session grant carries its project's; a registry entry that
  // names a browser tool gets the union, which the derived run token caps to the session's.
  let browserDomains: readonly string[] = [];
  const refreshBrowserDomains = async (): Promise<void> => {
    const projects = await store.project.list({}, { limit: 1000 });
    browserDomains = [
      ...new Set(projects.flatMap((p) => browserSettingsOf(p.settings).allowedDomains)),
    ].sort();
  };
  const refreshCapabilities = async (): Promise<void> => {
    await Promise.all([browserOn.refresh(), emailOn.refresh(), refreshBrowserDomains()]);
  };
  await refreshCapabilities();
  /** The capability tools the next run is offered: those whose presence switch is on now. */
  const capabilityTools = (): ToolSpec[] => [
    ...(browserOn.enabled() ? browserToolSpecs : []),
    ...(emailOn.enabled() ? emailPorts.tools : []),
  ];
  const registry = loadRegistry(registryDir, {
    toolNames: [...tools.names(), ...browserToolNames, ...emailPorts.tools.map((t) => t.name)],
  });
  const toolsForRun = (): ToolRegistry => {
    const out = new ToolRegistry();
    for (const name of tools.names()) {
      const t = tools.get(name);
      if (t) out.register(t);
    }
    for (const t of capabilityTools()) {
      if (!out.get(t.name)) out.register(t);
    }
    for (const t of extensions.bridgedTools()) {
      if (!out.get(t.name)) out.register(t);
    }
    return out;
  };

  // Sandbox (ADR 0007, U-079): a container when the sandbox is ready (Docker running Linux
  // containers and the runner image here), else the process stand-in for tiers 0 and 1; tier
  // 2+ tasks wait for it. Checked once here, again before every plan and on Check again.
  const sandbox = await composeSandbox({
    env,
    clock,
    store,
    humanId: human.id,
    home: installMark(dirs.data),
    clearLeft: opts.recoverSessions ?? opts.startServices !== false,
    ...(opts.sandboxDetection ? { detection: opts.sandboxDetection } : {}),
    ...(opts.sandboxRun ? { run: opts.sandboxRun } : {}),
    ...(opts.sandboxWhich ? { which: opts.sandboxWhich } : {}),
    ...(opts.sandboxProcessForEveryTier ? { pinProcessForEveryTier: true } : {}),
    onInbox: () => events.emit("inbox", {}),
  });
  const sandboxReadiness = await sandbox.readiness.check();
  const sandboxPort: RunSandboxPort = opts.sandbox ?? sandbox.port;

  // Specialists (ADR 0043): the registry entries as the executor's `SpecialistSpec`s, their
  // `allowed_tools` mapped for the driver in use against the tools registered at each run
  // start. Every name the loop driver will not offer is an audit row
  // (`registry.tool_unmapped`) naming the specialist and the tool: once per pair, for every
  // runnable entry before the first run, and for a bridged tool that is gone at a later run
  // start.
  const droppedTools = droppedToolAudit({
    audit: store.auditLog,
    agentId: agent.id,
    humanId: human.id,
    warn: (message, context) => logger.warn(message, context),
  });
  const specialists = specialistSpecFrom(registry, {
    driver: specialistDriver,
    tools: () => toolsForRun().names(),
    // The daemon sandboxes every command, so `cc:Bash` yields `run_command` whether or not
    // the entry says `requires_sandbox`: `makeLoop` below hands the executor `sandboxPort`,
    // a run with a worktree opens a lease on it and pins `run_command` to that sandbox
    // (`withSandboxedCommands`; a lease the port refuses, a tier 2+ task with no engine and no
    // `allowProcessSandbox`, ends the run before any command), and without a worktree the
    // daemon's `run_command` refuses to run with no working directory. No command reaches the
    // host either way, which is the promise `commands` stands for.
    commands: () => true,
    // 'web-search': `cc:WebSearch` is Anthropic's web search on an API key, offered while this
    // install has it on; the executor grants it per run only where the run can search.
    serverTools: () => (webSearchOn ? [WEB_SEARCH_TOOL] : []),
    // 'sites': on a subscription the entry's page reader is Forerunner's own.
    pageReader: () => toolsForRun().get(WEB_FETCH_TOOL) !== undefined,
    onDropped: droppedTools.onDropped,
    extraDomains: (_d, mapped) =>
      mapped.some((t) => browserToolNames.has(t)) ? browserDomains : [],
  });
  for (const d of registry.runnableSpecialists()) specialists(d.name);
  await droppedTools.flush();

  // Estimates (spec I): learned from finished tasks in the store; cold start from the registry.
  const estimates = await EstimateModel.fromStore(store, {
    defaults: (name) => {
      const d = registry.specialists.get(name);
      return d ? { maxBudgetUsd: d.max_budget_usd, timeoutMinutes: d.timeout_minutes } : undefined;
    },
    // d1116-budget-all: an estimate holds the task's review at the tier the critic will use, never
    // below its specialist's registry floor (a deploy or a migration gets the full review).
    reviewFloor: (name) => registry.specialists.get(name)?.risk_tier_floor,
  });
  /**
   * w8i-tests-carried (W8h-st5-ba7): fold what changed since the estimates last read the store (a
   * task closed outside a session, one that Redo or Try again opened again) before a figure is
   * priced. A failure is logged; the figures then stay as they were.
   */
  // w8i-redo-minor-b (W8i-tc-tidy NB7): one refresh per read (a GET), whatever it prices.
  // w8j-chf-budgets (W8i-mb-estscope): the read ends with its answer. What the GET starts
  // inherits the AsyncLocalStorage store (an SSE stream's body, which Hono runs on after it
  // answers; a timer set during it): such work reads later and refreshes for itself. Before, a
  // stream left open priced every later frame from the refresh made when it opened.
  const estimateReads = new AsyncLocalStorage<{ refreshed?: Promise<void>; answered?: boolean }>();
  const refreshEstimates = async (): Promise<void> => {
    const inRead = estimateReads.getStore();
    const read = inRead && !inRead.answered ? inRead : undefined;
    if (read?.refreshed) return read.refreshed;
    const refreshed = (async () => {
      try {
        await estimates.refresh(store);
      } catch (e) {
        logger.warn("the estimates were not refreshed", { error: errorMessage(e) });
      }
    })();
    if (read) read.refreshed = refreshed;
    return refreshed;
  };
  const oneEstimateRead = async <T>(fn: () => Promise<T>): Promise<T> => {
    const read: { refreshed?: Promise<void>; answered?: boolean } = {};
    try {
      return await estimateReads.run(read, fn);
    } finally {
      read.answered = true;
    }
  };

  // Git host and the PR executor.
  const ghToken = await vault.get(SECRET_NAMES.github);
  // Every git step (clone, fetch, push) reads the token when it runs, as the API client does
  // (U-049): a token replaced in the setup assistant is used at once. Read once, it kept
  // pushing as the old token's owner while the API worked as the new one (U-082).
  const githubTokenNow = async (): Promise<string | undefined> =>
    (await vault.get(SECRET_NAMES.github)) ?? undefined;
  const gitHost: GitHost =
    opts.gitHost ??
    (ghToken
      ? new GitHubHost({
          token: ghToken,
          // Read before every request (U-049): a token replaced in the app is used at once.
          tokenSource: () => vault.get(SECRET_NAMES.github),
          baseUrl: config?.githubApiBase,
          clock,
          ...(opts.fetchImpl ? { fetchImpl: opts.fetchImpl } : {}),
        })
      : new MemoryGitHost(human.name));
  // d1109-onerepo-link (ADR 0117): one repository, one project. Every creation, the chat's
  // project.create, Sources and the Data tab's import ask it first. GitHub is read with the
  // configured host and token only (no token: the repository's own check is skipped, never
  // guessed); an injected host stands for one in tests.
  const repositoryUse = new RepositoryUse({
    store,
    clock,
    host: async () => (opts.gitHost || (await githubTokenNow()) ? gitHost : null),
    hosts: repoHostsFor({
      githubApiBase: config?.githubApiBase,
      gitRemoteBase: opts.data?.gitRemoteBase,
    }),
    timezone: async () => (await store.human.get(human.id))?.timezone ?? null,
    // OR-07: the Overview reads this computer's copy of the repository (made further down).
    // ADR 0137: a project in a folder kept in step with GitHub has its marker in the folder.
    copyMarker: (project) =>
      syncedRepositoryOf(project)
        ? markerIn(projectFolderOf(dataAssets.projectsRoot, project))
        : docs.copyMarker(project.id),
    folderRefusal: (folder) => folderLinkRefusal(folder, { data: dirs.data }),
    ...(opts.githubReadWaitMs !== undefined ? { readWaitMs: opts.githubReadWaitMs } : {}),
  });
  const appVersion = opts.appVersion ?? env.FORERUNNER_VERSION ?? APP_VERSION;

  // Memory (spec G): one root under the data directory; lessons per agent, critic and shared.
  // With a shared state the private scope is routed to the local index opened above.
  const memory = new MemoryLoop({
    store,
    ...(privateStore ? { privateStore } : {}),
    clock,
    root: join(dirs.data, "memory"),
    humanId: human.id,
  });
  // The critic (spec H): the registry critic prompt, the task's tier, the project's ceiling,
  // the diff from the task's worktree, the project's check commands, the session pipeline for
  // the compression bypass, critic memory for repeat findings.
  // "Try it" (ADR 0104): screenshots under `<data>/evidence/<task>/<review>/`, read back by
  // `GET /tasks/:id/evidence` for the task drawer; a task keeps only its latest review's
  // (`keepOnlyThisTry` before each try, phase E C-20), whichever port tries the page.
  const tryPort: TryItPort | undefined =
    opts.tryIt === false
      ? undefined
      : (opts.tryIt ?? {
          tryPages: (req) =>
            browser.tryPages({
              root: req.root,
              pages: req.pages,
              outDir: join(evidenceRootOf(dirs), safeSegment(req.taskId), req.reviewKey),
              filePrefix: `${req.reviewKey}/`,
              env,
              // ADR 0110: a full review's page only in a browser whose own sandbox runs.
              ...(req.fullReview ? { requireBrowserSandbox: true } : {}),
              ...(req.signal ? { signal: req.signal } : {}),
            }),
        });
  const tryIt: TryItPort | undefined = tryPort && {
    tryPages: (req) => {
      keepOnlyThisTry(dirs, req.taskId, req.reviewKey);
      return tryPort.tryPages(req);
    },
  };
  const critic = new CriticLoop({
    store,
    clock,
    tokens,
    driver,
    // L4-other-1 (D-4): the brief's and the review's criterion for a specialist that writes no file.
    writesNoFile: (name) => {
      const d =
        registry.specialists.get(name) ?? registry.specialists.get(canonicalSpecialistName(name));
      return d ? writesNoFile(d.allowed_tools ?? []) : false;
    },
    // The critic's calls follow the person's order for purpose `critic` (ADR 0100).
    providers: criticProviders,
    providerName: criticProvider?.name ?? "none",
    prompt: {
      prompt: registry.critic.prompt,
      promptVersion: registry.critic.promptVersion,
      max_effort: registry.critic.max_effort,
    },
    pricing: (modelId) => pricingForProvider(provider, modelId, pricingTable),
    billingSourceId,
    criticAgentId: criticAgent.id,
    context,
    memory,
    worktreeRoot: dirs.worktrees,
    // ADR 0104: the project's build, lint and tests run in the task's sandbox (never on the
    // host), pages are tried, and a specialist's registry floor sets the least review.
    sandbox: sandboxPort,
    ...(tryIt ? { tryIt } : {}),
    specialistFloor: (name) => registry.specialists.get(name)?.risk_tier_floor,
    // The tables in force at every review's pick (ADR 0039): an adopted sonnet or opus rung
    // moves the tier-1 and tier-2/3 reviews with the executor and the chat.
    modelConfig: () => modelConfig.get(),
    // Opus fast mode (spec D.20, ADR 0057): the project's flag reaches the Opus reviews when
    // the source the critic is billed to is API-style, priced from the table in force.
    // With routing, the source a review would use now (fast mode is API only, ADR 0100).
    fastMode: async () => ({
      sourceKind:
        (routed
          ? (await routed.withPurpose("critic").peek())?.kind
          : (await store.billingSource.get(billingSourceId))?.kind) ?? null,
      pricing: pricingTable,
    }),
    // skills-agents (SK-31; ADR 0124): the skills on for the critic in a project, by the one
    // resolver; a task review lists them and reads them with use_skill from the same book.
    // U-112 (W8j-sg-skillreadwait): a review's price (`price`) reads them as a price does
    // (`forPrice`: the last read, never a wait for GitHub); the review reads them now.
    ...(tools.get(USE_SKILL_TOOL)
      ? {
          skills: {
            forReview: async (projectId: string, o?: { price?: boolean }) =>
              resolveRunSkills(
                await (o?.price
                  ? skillCatalog.forPrice(projectId, { waitMs: 0 })
                  : skillCatalog.forProject(projectId)
                ).catch(() => skillCatalog.last(projectId)),
                { projectId, agent: AGENT_CRITIC, agentLabel: "the critic", declared: null },
              ).skills,
            // F24 part B: the work run's skills (its record's names), each still on in the
            // project (the session's set), and those a task's run would be given now.
            forWork: async (projectId: string, names: readonly string[]) =>
              sessionSkills(
                await skillCatalog.forProject(projectId).catch(() => skillCatalog.last(projectId)),
                projectId,
              ).filter((s) => names.includes(s.name)),
            forTask: async (task: TaskRow, specialist?: string, o?: { price?: boolean }) =>
              task.project_id
                ? taskSkillsNow(
                    { ...task, specialist: specialist || task.specialist },
                    await (o?.price
                      ? skillCatalog.forPrice(task.project_id, { waitMs: 0 })
                      : skillCatalog.forProject(task.project_id)
                    ).catch(() => skillCatalog.last(task.project_id as string)),
                  )
                : [],
            tool: tools.get(USE_SKILL_TOOL) as ToolSpec,
            book: skillBook,
          },
        }
      : {}),
  });
  // helpers-core (HL-10): the shipped helper role prompt (evals/registry/helper/helper.md).
  const helperDef = registry.helper;
  // `withMemory: false` is the handover test's executor (spec P.15 "only the repo and docs",
  // ADR 0060): its specialists get no lesson, the shared scope included.
  // W1 (ADR 0127): a project's folder on this computer, the person's own when they linked one.
  const folderOfProject = async (projectId: string): Promise<string> => {
    const project = await store.project.get(projectId);
    return project
      ? projectFolderOf(dataAssets.projectsRoot, project)
      : projectWorkspaceDir(dataAssets.projectsRoot, projectId);
  };
  const makeLoop = (worktree?: string, withMemory = true) =>
    new LoopTaskExecutor({
      store,
      clock,
      // W8a-left-11: a person task a session reaches first files the card the sync would: it
      // names the record its answers go to (the project's workspace), and where it is.
      decisionRecord: async (projectId) =>
        decisionRecordForProject(
          store,
          await folderOfProject(projectId),
          projectId,
          clock.nowIso(),
        ),
      tokens,
      driver,
      provider: provider ?? unavailableProvider(),
      // Priced at the sonnet rung in force; the tables follow an adopt (ADR 0039).
      pricing: provider
        ? livePricing(provider, () => rungModelFor(provider, "sonnet"))
        : { estimate: () => 0, cost: () => 0 },
      // Every loop run priced by the model its records name, from the table in force: its own
      // rung, or the fast-mode variant of the Opus rung (spec D.20, ADR 0057).
      ...(provider
        ? { pricingFor: (modelId: string) => pricingForProvider(provider, modelId, pricingTable) }
        : {}),
      pricingTable: () => pricingTable,
      // skills-run (SK-1, ADR 0124): each run's skills, read fresh for its project once at its
      // start (both specialists' sets when another one now runs the task: amendment "one read
      // per run"); use_skill reads them from the book.
      skills: {
        forRun: async (input) => {
          const projectId = input.projectId;
          if (!projectId) return resolveRunSkillsFor([], input);
          let readFailed = false;
          const entries = await skillCatalog.forProject(projectId).catch(() => {
            readFailed = true;
            return skillCatalog.last(projectId);
          });
          // U-112 (W8j-sg-skillreadwait): a read that could not reach the repository (the run
          // has the last list read, or none) is a failed read, as the session's own read says.
          const read = repoSkills.last(projectId);
          if (read?.unreachable === true || read?.cannotRead) readFailed = true;
          return { ...resolveRunSkillsFor(entries, input), readFailed };
        },
        book: skillBook,
        copies: skillCopies,
        // skills-agents (W8j-skdoc-afterstartline): what the person did to a skill since the
        // session started, from the audit rows the skills routes and the registry write.
        afterSessionCause: async ({ key, since }) =>
          afterSessionCauseOf(
            (
              await Promise.all(
                ["skills.enable", "extensions.enable", "skills.uses"].map((tool) =>
                  store.auditLog.list({ tool, from: since }, { limit: 500 }),
                ),
              )
            ).flat(),
            key,
          ),
      },
      tools,
      toolsFor: toolsForRun,
      sandbox: sandboxPort,
      context,
      billingSourceId,
      // Per-task billing (ADR 0044): the router picks the source; a subscription pick runs on
      // the SDK driver with the OAuth token read from the vault by the source's reference,
      // priced from the table in force for the Anthropic model id the ladder names.
      billing: taskBilling,
      // A loop pick runs on the provider of the picked source (its own key), never re-routed.
      ...(routed ? { providerFor: providerForSource } : {}),
      // 'web-search': the project's lists in the server's form, unless search is off for the
      // run's key or those lists; a refusal leaves its mark on the key's billing source.
      ...(webSearchOn
        ? {
            webSearch: {
              listsFor: async ({
                sourceId,
                projectId,
              }: {
                sourceId: string;
                projectId: string;
              }) => {
                // The chooser's view follows what this run finds (a key saved since the mark).
                await webSearchMarks.refresh();
                if (await webSearchMarks.offFor(sourceId)) return null;
                const lists = await webSearchLists(projectId);
                // 'sites': a rule web search cannot be told in one request: no search this run.
                if (lists.withheld) {
                  logger.info("web search left out of the run", {
                    projectId,
                    why: lists.withheld,
                  });
                  return null;
                }
                return (await webSearchMarks.listsRefused(sourceId, projectId, lists))
                  ? null
                  : lists;
              },
              refused: (input: Parameters<WebSearchMarks["refused"]>[0]) =>
                webSearchMarks.refused(input),
            },
          }
        : {}),
      sdk: {
        driver: sdkDriver,
        credential: (source) => credentialFor(source, vault),
        workRoot: join(dirs.worktrees, "sdk-runs"),
        pricing: (modelId) => pricingFor(modelId, pricingTable),
        hostCommands: sdkHostCommands,
        sandboxCommands: dockerReadyNow,
      },
      specialists,
      specialistNames: () => registry.runnableSpecialists().map((d) => d.name),
      // helpers-core (HL-2, HL-10): helpers when the composition offers them and the registry
      // ships the helper prompt; their copies go under the worktrees root (the grant's paths).
      ...(helperDef
        ? {
            helpers: {
              offered: helpersOffered,
              root: helpersRoot,
              prompt: () => ({ text: helperDef.prompt, version: helperDef.promptVersion }),
            },
          }
        : {}),
      ...(withMemory ? { memory } : {}),
      modelConfig: () => modelConfig.get(),
      // The project's escalation ceiling (`critic_ceiling`, spec D.3): a retry climbs the
      // ladder under it, never under the default ceiling.
      projectCeiling: (settings) => criticSettingsOf(settings).ceiling,
      // The speed-versus-quality slider (spec D.16) is not a dependency: the executor reads
      // `speed_quality_offset` from the project row it loads per run, as the conversation agent
      // (chat and voice) does per turn, the intake per planning session and the critic per
      // review, so a slider change applies to the next one without a restart.
      ...(worktree ? { worktreeFor: async () => worktree } : {}),
      onEvent: (taskId, ev) => {
        events.emit("run", { taskId, ev });
        // The run's teardown: the desktop indicator goes off when nothing else is active.
        if (ev.type === "run_end")
          desktopController.endRun(taskId).catch((e: unknown) => {
            logger.warn("desktop indicator did not turn off", { taskId, error: errorMessage(e) });
          });
      },
    });
  // A project's repository (`repos[0]`, as owner/name or a clone URL) on the git host: the
  // PR executor's target and the project docs' target are the same resolution. A folder linked
  // on this computer, in any system's form, is none (`repositoryOfLink`, U-115).
  const repoOfProject = async (project: ProjectRow | null | undefined) => {
    const ref = repositoryOfLink(project?.repos[0]);
    if (!ref) return null;
    const info = await gitHost.getRepo(ref);
    return { clone: info.cloneUrl, repo: ref, base: info.defaultBranch };
  };
  // Read per command (`GitOps` passes `-c user.name=` on every call): a rename from Settings
  // (U-025) is the author of the next commit.
  // w8-shared-repo (W8-repo-2, D-W8-36): the author is the agent's name, and the author and
  // committer email the token account's GitHub noreply address ("<id>+<login>@users.noreply.
  // github.com"), read once per token before the first commit (`ready`), else
  // "forerunner@localhost"; the setup email (human.email) never goes into a commit.
  const commitEmail = new CommitEmail({
    account: async () => (opts.gitHost || (await githubTokenNow()) ? await gitHost.whoAmI() : null),
    tokenKey: async () => {
      if (opts.gitHost) return "injected";
      const token = await githubTokenNow();
      return token ? createHash("sha256").update(token).digest("hex").slice(0, 16) : null;
    },
    now: () => clock.now(),
  });
  const gitIdentity = {
    get name() {
      return commitAuthorName(principal.name);
    },
    get email() {
      return commitEmail.current();
    },
    ready: () => commitEmail.refresh(),
  };
  // w8j-quit-wait (W8i-cm-quitwait): the pushes and syncs with GitHub Quit waits for.
  const finishing = createFinishing();
  // w8j-carried-rest (W8i-ma-syncpage): how far this daemon's syncs have read the person's
  // answered decision cards; in memory, so the first sync after each start reads them all.
  const prAnswersSince = answeredCardsWatermark();
  /** The person's own API key: work in the cloud is paid with nothing else. */
  const cloudKeySource = async () => {
    for (const s of await stateSources(store)(human.id))
      if (s.kind === "api_key" && s.credentialRef && (await vault.get(s.credentialRef))) return s;
    return null;
  };
  /** Set once the parts it needs are there, below; Chat asks for it only later. */
  let cloudNow: CloudPort | null = null;
  const cloudPort = (): CloudPort => {
    if (!cloudNow) throw new ForerunnerError("not_supported", "The cloud is not ready yet.");
    return cloudNow;
  };
  const cloudHolds = (projectId: string): string | null =>
    cloudWork?.live(projectId)
      ? "The cloud works on this project now: a session here starts once it has ended, or stop it first."
      : null;
  const prExecutor = (withMemory: boolean): PrTaskExecutor =>
    new PrTaskExecutor({
      store,
      clock,
      host: gitHost,
      whilePushing: (work) => finishing.around("push", work),
      inner: {
        execute: (ctx) => makeLoop(undefined, withMemory).execute(ctx),
        // Who runs the next attempt, before the log says who started (U-044, later #75).
        chooseSpecialist: (ctx) => makeLoop(undefined, withMemory).chooseSpecialist(ctx),
        // ADR 0138: a task the cloud finished takes its change in place of an agent's run.
        withWorktree: (dir) =>
          cloudWork
            ? withCloudWork(makeLoop(dir, withMemory), dir, {
                cloud: cloudWork,
                store,
                billingSourceId: async () => (await cloudKeySource())?.id ?? null,
              })
            : makeLoop(dir, withMemory),
      },
      repoFor: async (task) => {
        const project = await store.project.get(task.project_id);
        // A local folder linked by a source scan or New project (spec A.4) is not a host
        // repository (`repoOfProject` is null for it, U-115): the inner executor runs without the
        // branch-and-PR flow, as for a project without one.
        return repoOfProject(project);
      },
      // U-037: a project without a repository works in its workspace folder (where the intake
      // writes its docs); the session grant carries the folder, so the run token keeps it. A
      // project linked to the person's own folder works in that folder (W1, ADR 0127).
      workspaceFor: async (task) => {
        const project = await store.project.get(task.project_id);
        if (!project || (project.repos.length > 0 && !linkedFolderOf(project))) return null;
        return projectFolderOf(dataAssets.projectsRoot, project);
      },
      workspaceHold: async (task) => {
        const project = await store.project.get(task.project_id);
        return project ? linkedFolderHold(project, { data: dirs.data }) : null;
      },
      folderSteps: writers,
      folderWorkIs: async (taskId, state, left) => {
        await store.task.setFolderWork(taskId, state, left);
        // ADR 0135: work that was taken out, put back or set aside reaches GitHub too.
        folderGitHub.soon((await store.task.get(taskId))?.project_id);
      },
      beforeFolderRun: (task): Promise<void> =>
        folderGitHub.round(task.project_id, { forTask: task.id }),
      worktreeRoot: dirs.worktrees,
      token: githubTokenNow,
      identity: gitIdentity,
      // w8-shared-repo (W8-repo-1, D-W8-10): a repository this account can only read, or cannot
      // see, is said in one sentence before the clone and at a refused push; the task waits.
      accessHold: async (task) => {
        const project = await store.project.get(task.project_id);
        return project ? repositoryUse.accessHold(project) : null;
      },
      // merged-copy (ADR 0113): the project's Local only folder, in its copy on this computer,
      // goes into each run's worktree and back after it.
      localOnlyFor: async (task) => {
        const project = await store.project.get(task.project_id);
        return project ? docs.localOnlyFolder(project) : null;
      },
      // budget-resume: the project's "Push unfinished work to GitHub" (off by default).
      pushUnfinishedFor: async (task) =>
        pushUnfinishedOf((await store.project.get(task.project_id))?.settings),
      // F18 (U-107, round 3): before a task's branch, a docs pull request of Forerunner's that
      // changes a standard doc the task writes is rebuilt without it (`DocsRepair`, made below).
      beforeBranch: (task): Promise<void> => docsRepair.beforeTaskBranch(task),
    });
  const executor = prExecutor(true);
  const folderGitHub: FolderGitHub = new FolderGitHub({
    store,
    clock,
    host: gitHost,
    executor,
    projectsRoot: dataAssets.projectsRoot,
    dataDir: dirs.data,
    humanId: human.id,
    agentId: agent.id,
    connected: async () => opts.gitHost !== undefined || !!(await githubTokenNow()),
    accessHold: (project) => repositoryUse.accessHold(project),
    held: () => schemaSync.paused || kill.isFrozen({ agentId: agent.id }),
    changed: (projectId) => {
      events.emit("project", { id: projectId });
      events.emit("inbox", {});
    },
    webUrl: (ref) => repoWebUrl(config?.githubApiBase, ref),
    timeZone: zoneNow,
  });
  // W1 (ADR 0127): what a run the app died in left in a project's folder is kept as that task's
  // work now, before the person or another task changes the folder further.
  for (const project of await store.project.list()) {
    if (project.repos.length > 0 && !linkedFolderOf(project)) continue;
    if (linkedFolderHold(project, { data: dirs.data })) continue;
    await executor
      .settleFolder(projectFolderOf(dataAssets.projectsRoot, project))
      .catch((e: unknown) =>
        logger.warn("a project's folder was not settled at the start", {
          projectId: project.id,
          error: errorMessage(e),
        }),
      );
  }
  // A repository for a project that has none (U-037, ADR 0097): the `repo.create` command's
  // port, with the person's GitHub token; the project's agent proposes one (`repoProposals`,
  // below) when a plan holds code work.
  const repoCreator = new RepoCreator({
    store,
    clock,
    host: gitHost,
    token: githubTokenNow,
    identity: gitIdentity,
    projectsRoot: dataAssets.projectsRoot,
    worktreeRoot: dirs.worktrees,
    onLinked: (projectId) => {
      events.emit("project", { id: projectId });
      // ADR 0135: a project in the person's folder: its files go there now. The person said yes to
      // that with the repository.
      void folderGitHub.linked(projectId, true);
      // merged-copy (W6-25): this computer's copy of the new repository, made at once.
      void refreshProjectCopy(projectId);
    },
    // live-early fixup 2 (W8j-stf-sourcewords): when GitHub's rate limit lifts.
    timeZone: zoneNow,
  });
  // Assigned once the command loop exists (the runner is built before it).
  let repoProposals: RepoProposals | null = null;
  /** Code work: the specialist's entry edits files and runs commands (coder, tester, ...). */
  const isCodeWork = (specialist: string): boolean => {
    const d =
      registry.specialists.get(specialist) ??
      registry.specialists.get(canonicalSpecialistName(specialist));
    const t = d?.allowed_tools ?? [];
    return t.includes("cc:Bash") && (t.includes("cc:Edit") || t.includes("cc:MultiEdit"));
  };
  // Project docs (spec G.5, ADR 0058): the standard doc set on a branch and PR of the
  // project's repository, or under the project's data dir without one.
  const docs = new ProjectDocs({
    store,
    clock,
    host: gitHost,
    repoFor: repoOfProject,
    worktreeRoot: join(dirs.worktrees, "docs"),
    projectsRoot: dataAssets.projectsRoot,
    token: githubTokenNow,
    identity: gitIdentity,
  });
  // merged-copy: a run's Local only copy the app left when it closed or crashed during the run is
  // copied back now, before any session starts: into each project's own Local only folder only
  // (U-114, `localOnlyFor` above, which asks `docs`).
  await executor
    .recoverLocalOnly()
    .catch((e: unknown) =>
      logger.warn("Local only copies not recovered at the start", { error: errorMessage(e) }),
    );
  // w8-status-write (ADR 0122; the owner's status design of 2026-11-02): one pinned status issue
  // per project, this install's own comment on it. The writer is this runtime's device row (made
  // further down: `registerDevice` holds whenever the board is wired) and the token's login; it
  // writes only with the configured host and a saved token (an injected host stands for one).
  // It is wired when this runtime can reach GitHub (a saved token, or a host a test injects),
  // except on the cloud runner (`billing.runner: "cloud"`), whose runner row is its own writer
  // and which writes no status comment yet.
  const statusBoardWired =
    opts.billing?.runner !== "cloud" && (opts.gitHost !== undefined || !!ghToken);
  /**
   * w8-status-read (W8-read-6): the head commit messages of the repository's `fr/` branches that
   * are work-in-progress commits (another Forerunner's paused task pushed with "Push unfinished
   * work to GitHub"), read in this computer's copy after one fetch, under the copy's lock. Read
   * only: no branch is checked out or built on; at most 200 branches, 4000 characters each.
   */
  const readWipNotes = async (project: ProjectRow) => {
    const target = await repoOfProject(project).catch(() => null);
    if (!target) return [];
    return docs.withCopy(project.id, async (dir) => {
      if (!fileExists(join(dir, ".git"))) return [];
      const auth = gitAuthFor(await resolveGitToken(githubTokenNow), target.clone);
      const git = new GitOps({ cwd: dir, auth, untranslated: true, timeoutMs: 30_000 });
      await git.fetch("origin");
      const out: { branch: string; message: string }[] = [];
      for (const r of (await git.refsUnder("refs/remotes/origin/fr/")).slice(0, 200)) {
        const shown = await runProcess(["git", "log", "-1", "--format=%B", r.sha], {
          cwd: dir,
          timeoutMs: 10_000,
        });
        const message = shown.stdout.slice(0, 4000);
        if (!message.startsWith("Work in progress: ")) continue;
        out.push({ branch: r.ref.replace(/^refs\/remotes\//, ""), message });
      }
      return out;
    });
  };
  const statusDaemon = opts.statusDaemon ?? opts.recoverSessions ?? opts.startServices !== false;
  const guideRefreshes = new Set<Promise<unknown>>();
  const statusBoard = new StatusBoard({
    store,
    clock,
    host: async () =>
      statusBoardWired && (opts.gitHost || (await githubTokenNow())) ? gitHost : null,
    writerId: () => remoteDevice?.id ?? null,
    onGitHub: (project, taskId, files) => folderGitHub.has(project, taskId, files),
    agentName: async () => (await store.agent.get(principal.id))?.name ?? principal.name,
    projectsRoot: dataAssets.projectsRoot,
    // live-early fixup 2 (W8j-stf-sourcewords): when GitHub's rate limit lifts.
    timeZone: zoneNow,
    tell: async (projectId, body) => {
      await store.message.send({
        from_agent_id: principal.id,
        to_human_id: human.id,
        project_id: projectId,
        type: "info",
        body,
        requires_ack: false,
        author_agent: principal.id,
      });
      events.emit("inbox", {});
    },
    // D-W8-44: the status issue's state is one of the guide's facts; a change refreshes it.
    onStateChange: (projectId) => {
      const p = (async () => {
        const project = await store.project.get(projectId);
        if (!project) return;
        // sk-carried-nc (W8j-fxpw-docslag): a guide that went to a docs pull request is counted.
        if ((await docs.refreshGuide(project)).changed) await recountDocs(projectId);
      })().catch((e: unknown) =>
        logger.warn("repository guide not refreshed", { projectId, error: errorMessage(e) }),
      );
      guideRefreshes.add(p);
      void p.finally(() => guideRefreshes.delete(p));
    },
    ...(env.FORERUNNER_STATUS_BODY_MS?.trim()
      ? { bodyIntervalMs: Math.max(0, Number(env.FORERUNNER_STATUS_BODY_MS) || 0) }
      : {}),
    // fixup-w8-status-read (W8-read-7): the lower writer's wait in a same-second tie.
    ...(env.FORERUNNER_STATUS_SETTLE_MS?.trim()
      ? { announceSettleMs: Math.max(0, Number(env.FORERUNNER_STATUS_SETTLE_MS) || 0) }
      : {}),
    // w8-status-read (W8-read-6): another Forerunner's work-in-progress commits on GitHub, read
    // from this computer's copy after a fetch (read only: nothing is built on them).
    wipNotes: (project) => readWipNotes(project),
  });
  /** The person redoes a done task: it is theirs to do here, and what it did so far is accepted. */
  const redone = (task: { id: string; project_id: string }): void => {
    statusBoard.markRedone(task.project_id, task.id);
    cloudWork?.redone(task.id);
    void store.task
      .get(task.id)
      .then((row) => row && executor.acceptWork(row))
      .catch((e: unknown) =>
        logger.warn("the task's work so far was not kept as accepted", {
          taskId: task.id,
          error: errorMessage(e),
        }),
      );
  };
  docs.statusIssueState = (project) =>
    statusBoard.guideState(project as Pick<ProjectRow, "id" | "settings">);
  // merged-copy (ADR 0113, the owner's decision of 2026-11-02): this computer's copy of a
  // repository project follows every merge, so Files, Open folder and the chat's docs search
  // show the merged work: after each merge the app makes or hears of (`merge.onMerged`, below),
  // at the watcher's read of the default branch's head (a merge by anyone, on GitHub's website
  // too), when a repository is linked and after the intake wrote its docs. Under the copy's lock
  // (`ProjectDocs.withCopy`), which every docs write takes too. A refresh that changed the copy
  // tells the project's screens; a failure is logged and the copy is read as it was.
  /** Copy refreshes nobody awaits (after Merge in the app): the close waits for them. */
  const copyRefreshes = new Set<Promise<void>>();
  // skills-run (SK-4, ADR 0124): a project's own skills, read from its copy's last fetch of the
  // default branch (one fetch at every read; never a task branch), cached by the head commit;
  // a project linked to a local folder reads them in place. With GitHub out of reach the copy's
  // last fetch is read; the default branch's name and the clone address are kept on disk with
  // the last list read (skills-find, W8j-skrv-restartnone), so a restart while GitHub cannot be
  // reached still reads them. skills-find (W8j-skrv-repoauth): each fetch carries the token
  // scoped to that project's own clone address, never another project's.
  const repoSkills = new RepoSkills({
    cacheRoot: join(dirs.cache, "skills", "repository"),
    now: () => clock.nowIso(),
    timeZone: zoneNow,
    ports: {
      copy: async (p, remembered) => {
        const project = await store.project.get(p.id);
        if (!project || !repositoryOfLink(project.repos[0])) return null;
        const dir = docs.copyDir(project.id);
        const target = await repoOfProject(project).catch((e: unknown) => {
          if (remembered && fileExists(join(dir, ".git"))) return null;
          throw e;
        });
        if (!fileExists(join(dir, ".git"))) await docs.refreshCopy(project);
        if (!fileExists(join(dir, ".git"))) return null;
        if (target) return { dir, base: target.base, clone: target.clone };
        return remembered ? { dir, base: remembered.base, clone: remembered.clone } : null;
      },
      fetch: async (dir, _base, clone) => {
        const auth = clone ? gitAuthFor(await resolveGitToken(githubTokenNow), clone) : undefined;
        const git = new GitOps({ cwd: dir, auth, untranslated: true, timeoutMs: 30_000 });
        await git.fetch("origin");
      },
      withCopy: (projectId, fn) => docs.withCopy(projectId, fn),
    },
    warn: (message, context) => logger.warn(message, context),
  });
  // Every skill this install knows (GET /skills) and each run's set (`resolveRunSkills`).
  const catalogProject = (p: ProjectRow) => ({
    id: p.id,
    name: p.name,
    repos: p.repos,
    settings: p.settings,
  });
  const skillCatalog = new SkillCatalog({
    repo: repoSkills,
    project: async (id) => {
      const p = await store.project.get(id);
      return p ? catalogProject(p) : null;
    },
    projects: async () =>
      (await store.project.list({}, { limit: 1000 }))
        .filter((p) => p.status !== "archived")
        .map(catalogProject),
    fetchedRows: async () =>
      (await store.extension.list({ kind: "skill" }, { limit: 500 }))
        .filter((r) => r.kind === "skill")
        .map((r) => ({
          id: r.id,
          name: r.name,
          enabled: r.enabled,
          config: (r.config ?? {}) as Record<string, unknown>,
          source_url: r.source_url ?? null,
        })),
    // W8j-win-skfindred: a project's read the skills list stopped waiting for has ended: the
    // panel that said "still being read" looks again (`extension.changed`).
    readDone: (p) =>
      events.emit("extension", { type: "skills.read", extensionId: `repo:${p.id}`, name: p.name }),
  });
  // skills-find (SK-16..SK-23; ADR 0124 amendment 2026-12-05): the person's trusted sources
  // (skill-sources.json in the data folder), their reader on the daemon's git (a shallow copy per
  // commit under the cache; the GitHub token only for the GitHub base), and the library of
  // fetched skills (immutable versions under <data>/skills, an extension row each). Stored
  // versions no row names go at this start (a run holds none yet).
  const skillLibrary = new SkillLibrary({
    sources: new SkillSources({
      file: join(dirs.data, "skill-sources.json"),
      now: () => clock.nowIso(),
    }),
    reader: new SourceReader({
      cacheRoot: join(dirs.cache, "skills", "sources"),
      githubBase: opts.data?.gitRemoteBase ?? "https://github.com",
      // The token goes only to the host it belongs to: a stand-in's or GitHub Enterprise's never
      // to github.com (anthropics/skills is then read without it).
      tokenHome: githubTokenHome({
        githubApiBase: config?.githubApiBase,
        gitRemoteBase: opts.data?.gitRemoteBase,
      }),
      token: githubTokenNow,
      now: () => clock.nowIso(),
    }),
    storeRoot: join(dirs.data, "skills"),
    rows: {
      list: async () =>
        (await store.extension.list({ kind: "skill" }, { limit: 500 }))
          .filter((r) => r.kind === "skill")
          .map((r) => ({
            id: r.id,
            name: r.name,
            enabled: r.enabled,
            config: (r.config ?? {}) as Record<string, unknown>,
          })),
      install: async (input) => extensions.installSkill(input, { humanId: human.id }),
      replace: async (id, input) => {
        await extensions.replaceSkill(id, input, { humanId: human.id });
      },
      remove: async (id) => extensions.remove(id, { humanId: human.id }),
    },
    timeZone: zoneNow,
  });
  void skillLibrary
    .pruneStore()
    .catch((e: unknown) =>
      logger.warn("stored skill versions not pruned", { error: errorMessage(e) }),
    );
  /**
   * The session token's skills (ADR 0124): every one on in the project for any agent, read now;
   * `readFailed` when the repository could not be read (the list is then the last one read).
   */
  const sessionSkillRead = async (
    projectId: string | null,
  ): Promise<{ claims: string[]; readFailed: boolean }> => {
    if (!projectId) return { claims: [], readFailed: false };
    let readFailed = false;
    const entries = await skillCatalog.forProject(projectId).catch(() => {
      readFailed = true;
      return skillCatalog.last(projectId);
    });
    // sk-carried-rest (W8j-wf-firstfail): a read that failed with nothing kept is a failed read,
    // never "none is on".
    const read = repoSkills.last(projectId);
    if (read?.unreachable === true || read?.cannotRead) readFailed = true;
    return {
      claims: sessionSkills(entries, projectId).map((s) => skillClaim(s.name, s.version)),
      readFailed,
    };
  };
  const sessionSkillClaims = async (projectId: string | null): Promise<string[]> =>
    (await sessionSkillRead(projectId)).claims;
  const refreshProjectCopy = async (
    projectId: string,
    at?: { head: string; base: string },
  ): Promise<void> => {
    try {
      const project = await store.project.get(projectId);
      if (!project) return;
      const done = await docs.refreshCopy(project, at ?? {});
      if (done.refreshed) events.emit("project", { id: projectId });
    } catch (e) {
      logger.warn("this computer's copy of the repository not refreshed", {
        projectId,
        error: errorMessage(e),
      });
    }
  };
  // The merge of a reviewed PR (spec J.9, ADR 0062 and 0111): after an accepting review the
  // reviewed commit is pinned in the task's merge record, then one `merge_pr` call through the
  // gate and the hooks, with a merge commit, after the branch's rules; the merge mode (or the
  // person's Merge) merges once the
  // host's checks pass, below it the PR stays open for the person with one sentence. A merge
  // whose checks still run keeps its record: the git host watcher retries it on its own narrow
  // token, and the start below resumes one a dead daemon left merging. Only this install's
  // agent's records. `FORERUNNER_MERGE_CHECKS_WAIT_MS` bounds the wait inside a session (the
  // bench sets 0: the retry finishes it).
  const mergeWaitEnv = Number(env.FORERUNNER_MERGE_CHECKS_WAIT_MS?.trim() ?? "");
  const merge = new ReviewedPrMerge({
    store,
    clock,
    tokens,
    hooks,
    audit: ports.audit,
    host: gitHost,
    worktreeRoot: dirs.worktrees,
    token: githubTokenNow,
    identity: gitIdentity,
    agentIds: [agent.id],
    allowedDomains: [hostOf(config?.githubApiBase ?? "https://api.github.com"), "github.com"],
    // Stop all holds the retries too.
    stopped: (agentId) => kill.isFrozen({ agentId }),
    // F19 fixup: a merge outside a session is a run Stop all and Quit end (its waits on GitHub
    // end at once, and no further merge call is made).
    register: (run) => kill.register(run),
    // live-early fixup 2 (W8j-stf-sourcewords): when GitHub's rate limit lifts, in the
    // person's zone, in a merge record's sentence.
    timeZone: zoneNow,
    ...(env.FORERUNNER_MERGE_CHECKS_WAIT_MS?.trim() &&
    Number.isFinite(mergeWaitEnv) &&
    mergeWaitEnv >= 0
      ? { checksWaitMs: Math.floor(mergeWaitEnv) }
      : {}),
    ...(env.FORERUNNER_MERGE_CHECKS_POLL_MS?.trim()
      ? { checksPollMs: positiveMs(env.FORERUNNER_MERGE_CHECKS_POLL_MS, 30_000) }
      : {}),
    ...(opts.mergeSettleMs ? { hostSettleMs: opts.mergeSettleMs } : {}),
  });
  // Every merge the step makes (a session's, a retry's, a resumed one): the project's screens
  // refresh and the daemon log names the record. 'dependent-branches' and 'merged-copy'
  // subscribe here too.
  merge.onMerged(({ task, mergeSha, method }) => {
    logger.info("pull request merged", { taskId: task.id, mergeSha, method });
    events.emit("project", { id: task.project_id });
  });
  // Dependent branches stay true (ADR 0111, 'dependent-branches'): a task PR the git host
  // watcher sees merged on GitHub marks its record merged (with the merge commit and the method)
  // and is heard through `onMerged`; every merge and every close rebuilds the dependents that
  // hold that work, settling their records before the push (a review that read work which is
  // gone is left to the person); the default branch's head once per poll retries a rebuild that
  // could not run and drops a dependency redone or cancelled; the session's merge port rebuilds
  // an accepted task that holds work which went away while it was reviewed.
  const dependentBranches = new DependentBranches({
    store,
    clock,
    merge,
    executor,
    // L3-github-2: a merged pull request's cards closed; the Inbox and its count follow.
    cardsClosed: () => events.emit("inbox", {}),
  });
  merge.onMerged((e) => dependentBranches.dependencyMerged(e));
  // W8d-left-13 (w8-feed-tail): this writer's status comment follows a merge made outside a
  // session (its Waiting for Merge line goes), never waiting for the next session's end.
  merge.onMerged(({ task }) => statusBoard.merged(task.project_id));
  // L3-github-1 (R-lock): the person's Merge, a card's Merge and the retry check the branch
  // against what it builds on right before they merge, as the session's merge port does.
  merge.checkBranchesWith((task, o) => dependentBranches.checkBeforeMerge(task, o));
  // The Overview's pull requests and the person's Merge in the app (merge-in-app): what each
  // waiting pull request's Merge does (from its merge record and the repository's rules), and
  // the click, answered at once, the merges in dependency order through the merge step above.
  // Without a saved GitHub token the view says so and asks GitHub nothing (C-56); a git host
  // a test injects stands for one.
  const pullRequests = new ProjectPullRequests({
    store,
    host: gitHost,
    ...(config?.githubApiBase ? { apiBase: config.githubApiBase } : {}),
    ...(opts.gitHost ? {} : { hasToken: async () => !!(await githubTokenNow()) }),
    merge,
    // w8j-carried-rest (W8j-rvquit-heldwrites, never cut): a Merge pressed in the app is waited
    // for by Quit and named in its closing window (`merge`, `merge_again`); before, the daemon's
    // close held it at most 8 s and then cut it with no word.
    whileMerging: (kind, work) => finishing.around(kind, work),
    // U-112 fixup: a press that ends without its approval while Quit waits is said on its row
    // after the restart (its answer went to the window Quit hid).
    closing: () => finishing.closing,
    agentId: agent.id,
    // d1109-onerepo-link: W15-01's ownership reads this computer's copy's marker too.
    copyMarker: (projectId) => docs.copyMarker(projectId),
    // w8f-feed-tail (W8e-left-60): the person's other computer's pull requests are said so.
    ownLogin: (projectId) => statusBoard.read(projectId).login,
    // live-early fixup (W8j-stf-sourcewords): when GitHub's rate limit lifts, in the person's zone.
    timeZone: zoneNow,
    // F18 (U-107, round 3): Merge on Forerunner's own docs pull request that conflicts rebuilds
    // it on main first (`DocsRepair`, made once the intake exists).
    docsRepair: {
      own: (project, pr) => docsRepair.own(project, pr),
      beforeMerge: (project, pr) => docsRepair.beforeMerge(project, pr),
      rebuild: (project, pr) => docsRepair.rebuild(project, pr),
    },
    // fixup-w8-feed-tail (W8d-left-8): the header's docs count survives a restart.
    projectsRoot: dataAssets.projectsRoot,
    // U-105 (F15): when a docs or take-out pull request merged as it is merged (the chat says it).
    now: () => clock.nowIso(),
    // L4-github-124 (a): a pull request the pressed chain builds on, read closed at the press,
    // is settled there (its row reads closed at once), as the watcher's report settles it.
    // Its cards closing tell the Inbox (`cardsClosed`); the project's screens read again here.
    closedAtPress: async (task, info) => {
      await dependentBranches.closedAtPress(task, info);
      if (task.project_id) events.emit("project", { id: task.project_id });
    },
    changed: (projectId) => {
      events.emit("project", { id: projectId });
      // merged-copy with merge-in-app: a docs pull request merged on the click has no task, so
      // `merge.onMerged` below does not bring the copy along; this does (a task's merge was
      // refreshed already, so the copy is where main is and the refresh changes nothing).
      const refresh: Promise<void> = refreshProjectCopy(projectId).finally(() =>
        copyRefreshes.delete(refresh),
      );
      copyRefreshes.add(refresh);
    },
    // w8i-redo-minor-a (W8h-wr7-doneline, W8d-left-8): the header reads the listing's docs count.
    docsCounted: (projectId) => events.emit("project", { id: projectId }),
    // merged-actions: "Open this version" of a waiting pull request, beside the copy and under
    // its lock (`ProjectDocs.previewPullRequest`).
    previews: docs,
    // merged-actions: the take-out pull requests that wait are listed with Merge.
    takeOuts: {
      openOf: (p) => takeOut.openOf(p),
      settle: (p, o) => takeOut.settle(p, o),
      merged: (p, n) => takeOut.merged(p, n),
    },
  });
  /**
   * sk-carried-nc (W8j-fxpw-docslag, never cut: a wrong count): the project's pull requests read
   * again after Forerunner's own docs work may have opened or updated its docs pull request (a
   * session's docs step, a guide refresh), so the header's "and the docs one" counts it now: the
   * listing keeps the count (`docsWaiting`) and tells the screens when it changed
   * (`docsCounted`). Before, the count waited for the Overview's next listing, about a minute
   * after the session ended on the bench. A project without a repository reads nothing.
   */
  const recountDocs = async (projectId: string): Promise<void> => {
    const project = await store.project.get(projectId);
    if (project) await pullRequests.view(project);
  };
  // merged-actions: "Take this work out" on a merged task (POST /tasks/:id/take-out): a branch
  // from main that reverts its merge by the way it was merged, with a pull request that names
  // the tasks that built on it; the PR executor does the git, in a clone of its own.
  const aboutByHand = (task: TaskRow, work: TakeOutTask): string => {
    const { usdMicro } = estimates.estimate({
      specialist: task.specialist ?? null,
      risk_tier: task.risk_tier,
      est_cost_usd_micro: 0,
      budget_usd_micro: 0,
      outcome: work.outcome,
      acceptance_criteria: work.criteria,
    });
    return aboutUsd(usdMicro);
  };
  const byHandTask = (task: TaskRow, work: TakeOutTask) => ({
    name: "task.create",
    params: {
      title: work.title,
      outcome: work.outcome,
      acceptance_criteria: work.criteria,
      ...(task.specialist ? { specialist: task.specialist } : {}),
      takes_out: task.id,
      project: task.project_id,
    },
  });
  const takeOut = new TaskTakeOut({
    store,
    host: gitHost,
    git: executor,
    folderHold: async (task) => {
      const project = await store.project.get(task.project_id);
      return project ? linkedFolderHold(project, { data: dirs.data }) : null;
    },
    inFolder: async (task) => {
      const project = await store.project.get(task.project_id);
      return !!project && (project.repos.length === 0 || !!linkedFolderOf(project));
    },
    humanId: human.id,
    agentId: agent.id,
    changed: (projectId) => events.emit("project", { id: projectId }),
    // live-early fixup 2 (W8j-stf-sourcewords): when GitHub's rate limit lifts.
    timeZone: zoneNow,
    // ADR 0130 item 6: a new task as a question in the Inbox that waits for its answer; Yes makes
    // the task as Chat makes one (in Changes, with its Undo).
    askForTask: async (task, work) => {
      const [tasks, cards] = await Promise.all([
        store.task.list({ project_id: task.project_id } as never, { limit: 10_000 }),
        store.humanRequest.list({ status: "open", project_id: task.project_id } as never, {
          limit: 500,
        }),
      ]);
      const asks = (card: unknown) =>
        ((card as { calls?: CommandCall[] } | null)?.calls ?? []).some(
          (c) => (c.params as { title?: unknown } | null)?.title === work.title,
        );
      if (
        tasks.some((t) => t.title === work.title && t.status !== "done" && t.status !== "cancelled")
      )
        return "there";
      if (cards.some((c) => asks(c.change_card))) return "asked";
      const ctx = await commands.contextFor(
        { ...proposalTurn(task.project_id), source: "text", recordsRead: true },
        { actor: { kind: "agent", id: principal.id } },
      );
      const r = await commands.executor.execute({ ...byHandTask(task, work), ctx });
      if (r.status === "refused") logger.warn("take-out task not asked for", { reason: r.reason });
      if (r.status !== "pending") return null;
      // Its Yes says that it adds a task, and about what that costs (the walk of 2026-12-23).
      const row = await store.humanRequest.get(r.pendingId);
      if (row?.change_card)
        await store.humanRequest.patch(row.id, {
          change_card: { ...row.change_card, yes: byHandYes(aboutByHand(task, work)) },
        });
      return "asked";
    },
    about: aboutByHand,
    // The walk of 2026-12-23: the question before it offers the same task, made on the click.
    addTask: async (task, work) => {
      const r = await commands.execute(
        byHandTask(task, work),
        { ...proposalTurn(task.project_id), wordsUsed: `Take out: ${task.title}` },
        { confirmation: { kind: "tap", by: { kind: "human", id: human.id } } },
      );
      if (r.status !== "done" && r.status !== "partial")
        throw new ForerunnerError(
          (r.code ?? "validation") as ErrorCode,
          r.reason ?? "the task was not added",
        );
      return { sentence: r.sentence ?? "" };
    },
  });
  merge.onMerged(({ task, record }) =>
    takeOut.doneByHand(task, { number: record.pr_number, url: record.pr_url }),
  );
  // merged-copy: the copy follows every merge (a session's, a retry's, Merge in the app, one
  // the watcher saw on GitHub).
  merge.onMerged(({ task }) => refreshProjectCopy(task.project_id));
  // merged-actions: a pull request's preview goes once it is merged (here) or closed (the
  // watcher's onPullRequestState, below); the Overview's read drops one GitHub merged or closed
  // before either said so (a docs pull request has no task).
  const dropPreviewOf = (projectId: string | null, number: number): Promise<void> =>
    projectId
      ? docs.dropPreview(projectId, number).then(
          () => undefined,
          (e: unknown) =>
            logger.warn("pull request preview not removed", {
              projectId,
              error: errorMessage(e),
            }),
        )
      : Promise.resolve();
  merge.onMerged(({ task, record }) => dropPreviewOf(task.project_id, record.pr_number));
  // The repository projects the watcher reads the default branch of (onDefaultBranchHead).
  const repositoryProjects = async (): Promise<{ projectId: string; repo: RepoRef }[]> => {
    const out: { projectId: string; repo: RepoRef }[] = [];
    for (const p of await store.project.list({ active: true } as never, { limit: 500 })) {
      const ref = repositoryOfLink(p.repos[0]);
      if (ref) out.push({ projectId: p.id, repo: ref });
    }
    return out;
  };
  // The runner's ports; the handover job builds a second runner over the same ones (below).
  /**
   * The sessions running now, one per project (d1109-starts-engine S-7): the runner registers a
   * handle, and prepared work asks it whether it may join (option C).
   */
  const liveSessions = new LiveSessions();
  /**
   * d1109-selftasks-run (ADR 0119): the agent's task check, one planning call routed as the
   * intake's (purpose interactive). The session's boundary and chat's "fix the tasks"
   * (d1109-selftasks-chat) use these same deps. C5-left-7: its model is chosen as the intake's is:
   * the planning mode's row, the principal's own planning override, under the project's highest
   * model (before, the planning row's tier alone).
   */
  // skills-agents (SK-29; ADR 0124): the skills on for the project manager in a project now,
  // whose text planning and the task check carry (one resolver for every agent).
  const planningSkillsNow = async (projectId: string) =>
    resolveRunSkills(
      await skillCatalog.forProject(projectId).catch(() => skillCatalog.last(projectId)),
      {
        projectId,
        agent: AGENT_PLANNING,
        agentLabel: "the project manager",
        declared: null,
      },
    ).skills;
  // skills-agents (SK-26, SK-27): each runnable specialist's skills on in a project now, by name:
  // the planning call lists them and the approval keeps a task's planned names within them.
  // F20 fixup: a read that fails gives the last one that ended; with none since the daemon
  // started it fails too, never "no skill on" (what the approval stores as seen would be false).
  const specialistSkillsNow = async (projectId: string): Promise<SpecialistSkills[]> => {
    const entries = await skillCatalog.forProject(projectId).catch((e: unknown) => {
      const kept = skillCatalog.kept(projectId);
      if (kept) return kept;
      throw e;
    });
    return registry
      .runnableSpecialists()
      .map((d) => ({ specialist: d.name, skills: skillsOnFor(entries, projectId, d.name) }));
  };
  const taskCheckDeps: TaskCheckDeps | null =
    intakeProvider && provider
      ? {
          store,
          clock,
          tokens,
          planningSkills: planningSkillsNow,
          driver,
          provider: () => intakeProvider,
          model: async (project: ProjectRow, p: ModelProvider) => {
            const config = modelConfig.get();
            const planning = resolveRunSettings({
              mode: "planning",
              modeDefaults: config.modeDefaults,
              override: modeOverride(
                parseAgentModelConfig((await store.agent.get(principal.id))?.model_config).config,
                "planning",
              ),
              capabilities: providerCapabilities(p),
              ceiling: criticSettingsOf(project.settings).ceiling ?? DEFAULT_CEILING,
            });
            return modelIdFor(planning.tier, p.name, config.ladder);
          },
          pricing: (model: string) => livePricing(provider, () => model),
          billingSourceId,
          ...(registry.principals.get("project-manager")?.prompt
            ? { rolePrompt: registry.principals.get("project-manager")?.prompt as string }
            : {}),
          specialists: () =>
            registry
              .runnableSpecialists()
              .map((d) => ({ name: d.name, tools: [...(d.allowed_tools ?? [])] })),
        }
      : null;
  /**
   * w8-start-money (W8c-left-1): the tokens of the brief's GitHub sections a task of the project
   * would be given now: `briefGitHubSections` over the project's last good status read, as the
   * runner's `githubBriefFor` builds them. One figure for the plan card, the Start dialog and the
   * runner's price; 0 without a status board or a read.
   */
  const githubTokensNow = (projectId: string): number => {
    if (!statusBoardWired) return 0;
    const read = statusBoard.read(projectId).lastRead;
    if (!read) return 0;
    const text = briefGitHubSections(
      statusBoard.mergedSince(projectId, read),
      read.announced,
      clock.now(),
    ).join("\n");
    return githubSectionsTokens(text);
  };
  /**
   * skills-run (SK-10, ADR 0124): the tokens of the brief's '## Skills you may use' listing a
   * task's run would be given now: its project's skills on for its specialist (the run's set
   * before the session token, `resolveRunSkills` over the catalog's last read), counted as the
   * brief's GitHub sections are. One figure for the plan card, the Start dialog and the runner's
   * price; 0 for a task with no skill (its 'none' every sample paid for). The readers read the
   * project again first (`skillsReadForPrice`).
   */
  type TaskSkillsInput = {
    project_id: string | null;
    specialist: string | null;
    skills?: readonly string[] | null;
    skills_seen?: TaskSkillsSeen | null;
  };
  /**
   * The skills a task's run would be given now (`entries`: the project's catalog, its last read
   * by default): those the plan named for it (all on for its specialist when it named none);
   * F20: with every skill on for it that was not on when the list was named.
   */
  const taskSkillsNow = (
    task: TaskSkillsInput,
    entries: readonly SkillEntry[] = task.project_id ? skillCatalog.last(task.project_id) : [],
  ): SkillEntry[] => {
    if (!task.project_id) return [];
    // The specialist the plan names for it (a task with none is the coder's, as planned).
    const agent = canonicalSpecialistName(task.specialist ?? "coder");
    return resolveRunSkills(entries, {
      projectId: task.project_id,
      agent,
      agentLabel: agent,
      declared: namedSkillsNow(
        task.skills ?? null,
        task.skills_seen ?? null,
        agent,
        skillsOnFor(entries, task.project_id, agent),
      ),
    }).skills;
  };
  const skillTokensNow = (task: TaskSkillsInput): number => {
    if (!task.project_id) return 0;
    // skills-agents (SK-26, SK-27): the listing of the skills its run would be given, and
    // (U-109) their text, quoted in its brief within the review's caps.
    const skills = taskSkillsNow(task);
    // skills-agents (SK-31), F24 part B: the review's skills section (the texts of the task's
    // skills and the critic's own), input of the review's calls, in the task's figure the same
    // way (the review samples' fold takes it out).
    const critic = resolveRunSkills(skillCatalog.last(task.project_id), {
      projectId: task.project_id,
      agent: AGENT_CRITIC,
      agentLabel: "the critic",
      declared: null,
    }).skills;
    return (
      listingTokens(workSkillTexts(skills)) +
      reviewSkillsTokens(reviewSkillTexts(reviewSkillList(skills, critic)))
    );
  };
  /**
   * The project's skills read for a price (`forPrice`); never throws. F20 fixup: true when they
   * were read now or an earlier read is kept, false when none was (`onFor` then says none on,
   * which is not what is on: POST /projects/:id/plan stores no `skills_seen` from it).
   * U-112 (W8j-stf-startgate, W8j-sg-skillreadwait): with `waitMs`, the first read since the
   * daemon started is waited for at most that long; one still going on then prices from what is
   * kept (false when nothing is).
   */
  const skillsReadForPrice = async (projectId: string, waitMs?: number): Promise<boolean> => {
    try {
      await skillCatalog.forPrice(projectId, { waitMs });
      return skillCatalog.kept(projectId) !== null;
    } catch (e) {
      logger.warn("skills not read for a price", { projectId, error: errorMessage(e) });
      return skillCatalog.kept(projectId) !== null;
    }
  };
  // W8-own-4: the device a claim names beside the agent; the desktop's row is known only once
  // it is registered (below), so the runner reads it at each claim.
  const claimHolder: { deviceId: string | null } = { deviceId: opts.claimDeviceId ?? null };
  // w8g-own-devices (W8f-left-7): the claims every runner of this process holds now, which the
  // start gate renews before it lapses anything.
  const liveClaims = new LiveClaims();
  const runnerDeps: Omit<SessionRunnerDeps, "planner"> = {
    claimDevice: () => claimHolder.deviceId,
    liveClaims,
    store,
    clock,
    tokens,
    kill,
    executor,
    // w8-start-money (W8b-left-44): a review under the project's budget or the month's cap is
    // sized to what is left of it (the hooks' own reading, as the executor caps a run).
    outerRemainder: (scope, ceiling) => hooks.outerRemainder(scope, ceiling),
    // R0-16 (U-116): the month's and the project's 80% lines, read at each task boundary.
    outerLine: outerLineOf,
    outerSpent: outerSpentOf,
    live: liveSessions,
    // d1109-selftasks-run (ADR 0119): the agent keeps its task list right between tasks: one
    // planning call routed as the intake's (purpose interactive), changes through the command
    // registry as the agent's own (source 'session'), or one suggestion card. `commands` is
    // made below; these run only once a session runs.
    ...(taskCheckDeps
      ? {
          taskCheck: {
            deps: taskCheckDeps,
            changes: {
              run: async (calls, ctx) => {
                const base = await commands.contextFor({
                  humanId: human.id,
                  agentId: principal.id,
                  activeProjectId: ctx.projectId,
                  sessionId: ctx.sessionId ?? "",
                  source: "ui",
                  wordsUsed: "",
                });
                // The session admits what it made itself (the admit rule, D7); nothing here
                // prepares or starts work.
                const { prepareWork: _p, previewWork: _v, ...ports } = base.ports;
                const r = await commands.executor.compose(calls as CommandCall[], {
                  ...base,
                  actor: { kind: "agent", id: principal.id },
                  source: "session",
                  sessionId: ctx.sessionId,
                  planFix: { level: ctx.level },
                  ports,
                });
                if (r.status === "done" || r.status === "partial")
                  return {
                    status: "done" as const,
                    changeLogId: r.changeLogId,
                    sentence: r.sentence,
                  };
                if (r.status === "pending") {
                  await commands.executor.cancel(r.pendingId, { kind: "agent", id: principal.id });
                  return { status: "refused" as const, reason: "it would wait for your yes" };
                }
                return {
                  status: "refused" as const,
                  reason: r.status === "refused" ? r.reason : "it was cancelled",
                };
              },
            },
            propose: (input) =>
              fileTaskProposal(store, {
                ...input,
                callsOf: (f) => taskChangeCalls(store, input.project, f),
              }),
          },
        }
      : {}),
    // S-10: a person's session that ended to wait for its Claude credential keeps its
    // continuation on the project's wait; the wake makes it once at the stop's end.
    continuation: { keep: (projectId, kept) => keepContinuation(store, projectId, kept) },
    context,
    critic,
    memory,
    docs,
    // sk-carried-nc (W8j-fxpw-docslag): after the session's docs step, before `session.ended`.
    docsSettled: (projectId) => recountDocs(projectId),
    statusBoard,
    // w8-status-read (W8-read-1, -2, -4, -5, -7): the status issue and the merged pull requests
    // read at the session's start and before every task, with the configured host and token only
    // (reads: no model money); wired where the status board is.
    ...(statusBoardWired ? { githubStatus: statusBoard } : {}),
    // The merge of an accepted task, after its branch was checked against what it builds on
    // (dependent-branches): work that went away while it was reviewed voids the review.
    merge: dependentBranches.mergePort(merge),
    schemaSync,
    // U-079: full-review tasks wait while the container sandbox is not ready.
    sandboxGate: sandbox.gate,
    // d1109-oversize-pause (OP-2): the project's own checks on a paused run's kept work, in the
    // task's sandbox the critic uses (no network), no model; their output redacted (the vault's
    // values, then the platform's patterns) before it is stored.
    keptWorkCheck: keptWorkChecker({
      store,
      sandbox: sandboxPort,
      clock,
      redact: async (text) => {
        const values: string[] = [];
        for (const name of await vault.list().catch(() => [] as string[])) {
          const v = await vault.get(name).catch(() => null);
          if (v) values.push(v);
        }
        return redactLogText(redactValues(text, values));
      },
    }),
    // U-037: a plan with code work on a project without a repository gets the agent's
    // proposal of one (a card, or the repository itself at Autopilot).
    onPlanned: async ({ sessionId, projectId, plan }) => {
      if (!projectId || !repoProposals || plan.items.length === 0) return;
      await repoProposals.consider({ projectId, sessionId, items: plan.items });
    },
    // Actual versus estimate feeds the next plan (spec I). d1116-budget-all (BA-7): the runner
    // calls this once, at the task's close (done, failed after its tries, cancelled; after the
    // verdict that closes it), so its sample holds its reviews and every try, as the fold's does.
    onTaskFinished: async ({ task, item, result }) => {
      // The same sample the fold builds after a restart ('cost', L-22): measured against the
      // task's own estimate (or its kind's starting one), never the plan item's figure, which
      // the learner already corrected (that fed the correction back into itself). And built
      // from the task's Run rows and ledger rows as the fold builds it, with its rule for which
      // tasks are samples: a run that stopped at a budget (ADR 0112), even before a raise or a
      // Continue, makes what the task spent a lower bound, never a sample (review of 'cost': the
      // live feed skipped only a call that itself paused, so a raised task was learned from
      // until the next restart, and its figures moved with the restart).
      await estimates.observeTaskRuns(
        store,
        { ...task, specialist: item.specialist },
        clock.nowIso(),
        result.outcome,
      );
    },
  };
  const runner = new SessionRunner({
    ...runnerDeps,
    planner: new StaticPlanner(
      500_000,
      estimates,
      (projectId) => githubTokensNow(projectId),
      // skills-run (SK-10): the skill listing, as the Start dialog and the plan card price it.
      (task) => skillTokensNow(task),
    ),
  });

  // PM intake (spec A.2, ADR 0055): one planning-rung call through the loop driver and the
  // hooks, the proposal as one blocking request; the approving answer writes the plan through
  // `applyProjectPlan`, the docs through the executor's branch-and-PR flow on `gitHost` (or
  // into the project's workspace under the projects root) and the first-session plan onto the
  // summary cache and the queue. Without a provider `propose` is `unavailable`.
  const intake = new IntakeService({
    planningSkills: planningSkillsNow,
    specialistSkills: specialistSkillsNow,
    store,
    clock,
    tokens,
    // w8j-carried-rest (W8j-rvquit-heldwrites): Quit waits for the first plan's documents pull
    // request; one it cut is sent again at the next start (`resumeDocs`).
    whileWritingDocs: (work) => finishing.around("docs", work),
    beforeDraft: (projectId) => folderGitHub.round(projectId),
    driver,
    // R-planningstart: a start asked for while a planning call runs waits for it in the
    // scheduler's queue (the scheduler is made below: a planning call before it exists, while
    // the daemon composes, holds nothing).
    holdAgent: (agentId) => {
      try {
        return scheduler.hold(agentId);
      } catch {
        return () => undefined;
      }
    },
    // The planning call follows the person's order for purpose `interactive` (ADR 0100).
    provider: intakeProvider,
    // U-078: planning that meets a refused or resting credential waits for it like task work
    // (kept on the source's `limits.waiting`), and `credentialWaits.wake` drafts it again by
    // itself once the credential serves: a new key saved, or the limit's reset.
    ...(routed
      ? {
          credentialWait: {
            now: () => routed.withPurpose("interactive").waitNow(),
            note: (wait: CredentialWait, projectId: string) =>
              taskBilling.noteWait(wait.sourceId, projectId, principal.id),
          },
        }
      : {}),
    pricing: provider
      ? livePricing(provider, () =>
          rungModelFor(provider, modelConfig.get().modeDefaults.planning.tier),
        )
      : null,
    // Priced as the model the call uses: the principal's planning rung may differ (spec D.4).
    ...(provider ? { pricingFor: (model: string) => livePricing(provider, () => model) } : {}),
    // The planning rung stays under the project's ceiling, as a specialist run does (D.3).
    projectCeiling: (settings) => criticSettingsOf(settings).ceiling,
    billingSourceId,
    modelConfig: () => modelConfig.get(),
    // sk-carried-nc (W8j-pm5-phoneplan): each task's figure as GET /inbox prices the card (the
    // learned estimate with the brief's GitHub sections), kept on the card for the phone, whose
    // state service has no learned estimates.
    planFigures: async (card, project) => {
      await refreshEstimates();
      await skillsReadForPrice(project.id);
      return planFiguresOf(
        await planTaskViews(
          { change_card: card, project_id: project.id, status: "open" },
          {
            has: () => true,
            forTask: async () => null,
            estimate: {
              project,
              of: (t) =>
                planEstimateUsdMicro(
                  estimates,
                  t as TaskRow,
                  null,
                  githubTokensNow(project.id),
                  skillTokensNow(t as TaskRow),
                ),
            },
          },
        ),
      );
    },
    prompt: registry.principals.get("project-manager")?.prompt,
    maxEffort: registry.principals.get("project-manager")?.max_effort,
    promptVersion: registry.principals.get("project-manager")?.promptVersion,
    human: { id: human.id },
    agent: principal,
    gitHost,
    gitToken: githubTokenNow,
    identity: gitIdentity,
    projectsRoot: dataAssets.projectsRoot,
    worktreeRoot: dirs.worktrees,
    // A rejected proposal ends the deferral of a creation with `intake: true` (spec G.5): the
    // standard set from the templates, through the same scaffold the create path runs.
    docs,
    // ADR 0132: the planning call is shown the files there are. A repository's copy is made or
    // fetched first, for at most PLAN_COPY_WAIT_MS (a large one goes on in the background and
    // this plan reads what is there); its Local only folder is never in a plan, whose documents
    // go to GitHub.
    projectFolder: async (project) => {
      if (!repositoryOfLink(project.repos[0]))
        return {
          root: projectFolderOf(dataAssets.projectsRoot, project),
          what: "What the project's folder holds now",
        };
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        docs.refreshCopy(project).catch((e: unknown) =>
          logger.warn("a plan reads the repository's copy as it was: it was not refreshed", {
            projectId: project.id,
            error: errorMessage(e),
          }),
        ),
        new Promise<void>((done) => {
          timer = setTimeout(done, PLAN_COPY_WAIT_MS);
        }),
      ]);
      clearTimeout(timer);
      const root = docs.copyDir(project.id);
      return fileExists(join(root, ".git"))
        ? { root, what: "What the repository holds now", skipTop: [LOCAL_ONLY_DIR] }
        : null;
    },
    // U-044, ADR 0107: specialists reach the web through the page reader, on an API key and,
    // through the Agent SDK's tool server, on a subscription ('sites'); without it the intake
    // plans no task that needs the web (a subscription alone is not offered search either).
    webSpecialists: () => webFetchOn,
    commandsRun: async () => {
      const kinds = await taskBilling.savedKinds();
      const me = await store.human.get(human.id);
      const keyFirst =
        codeCommandsOf(me?.notify_prefs?.[CODE_COMMANDS_SETTING]) === "api_key" &&
        kinds.includes("api_key");
      const first = keyFirst ? "api_key" : kinds[0];
      await dockerReadyNow();
      return !first || capabilitiesOf(first, chooserFacts()).commands;
    },
    // w8-status-read (W8-read-3): GitHub's status read before the plan (inside the planning, so
    // Add to never waits on GitHub): another Forerunner's announced and merged work, as data.
    ...(statusBoardWired
      ? {
          githubStatus: async (project: ProjectRow) => {
            const r = await statusBoard.readBoard(project, { wip: true });
            return r.read ? { announced: r.read.announced, merged: r.read.merged } : null;
          },
        }
      : {}),
    // "Approve and start" (design §3.3): the approved plan starts through the scheduler, only
    // while the services run (a one-shot writes the plan and starts nothing).
    ...(opts.startServices !== false ? { start: (req: StartRequest) => personStart(req) } : {}),
    // The draft ended (filed or failed): the screens re-read the project's status sentence.
    onDrafted: (projectId) => events.emit("project", { id: projectId }),
    // U-105 with U-107: when the approved plan's docs pull request replaces an older one (closed
    // with "Replaced by #N"), the header and the chat stop counting the closed one at once.
    docsClosed: (projectId, url) => pullRequests.docsClosedHere(projectId, url),
  });
  // F18 (U-107, round 3): Forerunner's own docs pull requests rebuilt at a task's start (the PR
  // executor's `beforeBranch`) and on the person's Merge of one that conflicts (`pullRequests`).
  const docsRepair: DocsRepair = new DocsRepair({
    store,
    host: gitHost,
    repoFor: repoOfProject,
    docs,
    intake,
    // F18 round 4: the waits for GitHub's answer are the merge step's (tests shorten them).
    ...(opts.mergeSettleMs ? { settleMs: opts.mergeSettleMs } : {}),
    // U-105 with U-107: one a rebuild closed with nothing left stops counting at once.
    closed: (projectId, url) => pullRequests.docsClosedHere(projectId, url),
  });

  // GitHub Projects mirror: the host comes from the vault by the secret reference in the
  // project's settings (default secret:github_token) unless a host was injected. The approval
  // port tells the daemon which request a project waits on and wakes on an inbox answer.
  const mirrorApprovals = new DaemonMirrorApprovals(store, clock, { pollMs: 2_000 });
  const mirror = new ProjectsMirror({
    store,
    clock,
    vault,
    githubApiBase: config?.githubApiBase,
    fetchImpl: opts.fetchImpl,
    human: mirrorApprovals,
    humanId: human.id,
    // U-031: a no turned the mirror off for the project; its 15-minute schedule goes with it
    // (as after `PUT /projects/:id/settings`), and the screens hear the project changed.
    onDisabled: async (projectId) => {
      await refreshMirrorSchedules();
      events.emit("project", { id: projectId });
    },
    ...(opts.gitHost ? { hostFor: () => gitHost } : {}),
  });
  const mirrorRuns = new Map<string, Promise<MirrorRunResult>>();
  const mirrorSync = async (
    projectId: string,
    o: { full?: boolean } = {},
  ): Promise<MirrorSyncOutcome> => {
    await schemaSync.assertCanSync("mirror.sync");
    let running = mirrorRuns.get(projectId);
    if (!running) {
      // w8j-quit-wait (W8i-cm-quitwait): a sync with GitHub Quit waits for.
      running = finishing.around("sync", () =>
        mirror.sync(projectId, {
          full: o.full === true,
          trigger: "manual",
          agentId: agent.id,
        }),
      );
      mirrorRuns.set(projectId, running);
      running.then(
        (r) => {
          mirrorRuns.delete(projectId);
          events.emit("project", { id: r.projectId });
        },
        (e: unknown) => {
          mirrorRuns.delete(projectId);
          logger.warn("mirror sync failed", { projectId, error: errorMessage(e) });
        },
      );
    }
    // The caller gets whichever comes first: the run, or the approval the mirror filed.
    const pendingNow = mirrorApprovals.pendingRequest(projectId);
    const asked = pendingNow
      ? Promise.resolve(pendingNow)
      : new Promise<string>((resolve) => {
          const off = mirrorApprovals.onAsked((pid, requestId) => {
            if (pid !== projectId) return;
            off();
            resolve(requestId);
          });
          void running?.then(off, off);
        });
    return Promise.race([
      running.then((result) => ({ state: "done" as const, result })),
      asked.then((requestId) => ({ state: "pending" as const, projectId, requestId })),
    ]);
  };

  // Model watch (spec D): providers, pricing (built-in plus <config>/pricing.json), a price
  // list only when one is configured, the eval sets through the loop driver, decisions as
  // human requests. Nothing changes a ladder or a price without a recorded "adopt"; after one,
  // `onAdopted` swaps the tables in force so the next run uses them (ADR 0039).
  const priceListUrl = opts.priceListUrl ?? priceListUrlFromEnv(env);
  const priceList: PriceListSource = priceListUrl
    ? new FetchPriceListSource({ url: priceListUrl, fetch: opts.fetchImpl })
    : new UnconfiguredPriceListSource();
  const evalWorkRoot = join(dirs.cache, "model-watch");
  // Paid evals need the human's consent (ADR 0089): the settings are read at each use, so a
  // change through `settings.set model_watch` applies at the next run without a restart.
  const watchSettings = async () =>
    modelWatchSettingsOf((await store.human.get(human.id))?.notify_prefs);
  // The daemon's stop: close() aborts every model watch run and waits for it to end.
  const modelWatchStop = new AbortController();
  // How the eval runs' source bills, read before every eval task: its kind, and for a
  // subscription the month's plan share and its cap, so the caps check the plan level too.
  const evalBilling = async (): Promise<RunBilling | undefined> => {
    const source = (await stateSources(store)(human.id)).find((s) => s.id === billingSourceId);
    if (!source) return undefined;
    if (source.kind === "subscription") {
      const plan = await planUsageOf(store, clock, source);
      return {
        kind: "subscription",
        planShareCap: plan.cap,
        planUsageShare: () => plan.share,
      };
    }
    return { kind: source.kind === "plan_credits" ? "plan_credits" : "api" };
  };
  const evalRunner =
    opts.evalRunner ??
    new LoopEvalRunner({
      registry,
      driver,
      providers,
      tokens,
      clock,
      humanId: human.id,
      agentId: agent.id,
      billingSourceId,
      workRoot: evalWorkRoot,
      tools: () => fileTools(),
      // Evals run commands where task runs do: inside a lease over the work directory, and
      // never in the process stand-in unless the human allowed it (ADR 0089).
      sandbox: sandboxPort,
      allowProcessSandbox: async () => (await watchSettings()).allowProcessSandbox,
      // The human's month and its 80% line apply before every eval task, as to new work, with
      // the plan level of a subscription source.
      caps,
      billing: evalBilling,
    });
  // Proposed specialists (spec C.5, ADR 0071): the approving answer runs the proposal's eval
  // set through the same eval runner as the model watch (every call under the hooks, charged
  // to this human, the run capped by the approval eval budget before the first call) on the
  // rung of the proposal's default tier; a pass moves it to specialists/ and the live
  // registry picks it up at once, so the executor's next lookup finds it runnable.
  const specialistApprovals = new SpecialistApprovals({
    store,
    clock,
    registryDir,
    humanId: human.id,
    agentId: agent.id,
    evals: evalRunner,
    loadOptions: {
      toolNames: [...tools.names(), ...browserToolNames, ...emailPorts.tools.map((t) => t.name)],
    },
    target: (def) =>
      provider
        ? {
            provider: provider.name,
            model: rungModelFor(provider, def.default_tier),
            effort: def.default_effort,
            pricing: pricingTable,
          }
        : null,
    onPromoted: (def) => {
      registry.specialists.set(def.name, def);
    },
  });
  const modelWatch = new ModelWatch({
    clock,
    store,
    providers,
    priceList,
    evals: evalRunner,
    approvals: new StateModelWatchApprovals(store, { agentId: agent.id }),
    settings: modelSettings,
    humanId: human.id,
    agentId: agent.id,
    pricing: BUILTIN_PRICING,
    ...(provider ? { evalProvider: provider.name } : {}),
    autoEvals: async () => (await watchSettings()).runEvals,
    signal: modelWatchStop.signal,
    // The human consented to the evals a report withheld: run them now, in the background.
    onEvalsRequested: (ev) => {
      logger.info("model watch evals requested", { reportId: ev.reportId, by: ev.by });
      // The answered report's own candidates are named, so they are evaluated even when a
      // baseline (seeded on an upgraded install) no longer counts them as news (ADR 0089).
      void modelWatch.run({ evals: true, forReport: ev.reportId }).catch((e: unknown) => {
        logger.warn("model watch evals did not complete", { error: errorMessage(e) });
      });
    },
    onAdopted: (ev) => {
      modelConfig.adopt(ev.config);
      pricingTable = ev.pricing;
      logger.info("model settings adopted", { reportId: ev.reportId, applied: ev.applied });
    },
  });

  // Updates (spec M) over this process's store; a bad update.json is reported, not fatal.
  const restarter =
    opts.restarter ??
    new DaemonRestarter({ dirs, clock, events, exit: opts.exit ?? processExit() });
  // A broken update.json turns updates off (no feed, no trusted key) and says why on the
  // Updates screen; it never falls back to the built-in feed and key (ADR 0015 amendment).
  let updateConfig: UpdateConfig;
  let updateConfigError: string | null = null;
  if (opts.updateConfig) updateConfig = opts.updateConfig;
  else {
    const r = updateConfigOrClosed(dirs, env);
    updateConfig = r.config;
    updateConfigError = r.error;
    if (r.error) logger.warn("update.json ignored; updates are off", { error: r.error });
  }
  const updates = await composeUpdateManager({
    dirs,
    env,
    clock,
    store,
    humanId: human.id,
    runningVersion: appVersion,
    restarter,
    fetchImpl: opts.fetchImpl,
    config: updateConfig,
  });

  // Notifications (spec R.6, E.5, O.8, S.8; ADR 0017, ADR 0038). Channels in the fallback
  // order of ADR 0017; secrets by reference (the Telegram token is resolved through the vault
  // at send time); the human's preferences and quiet hours come from `human.notify_prefs`.
  // Desktop delivery is the SSE event `notification` on `/events` (the shells show the toast,
  // ADR 0031), else the OS notifier when `osNotifierEnabled`; a headless composition
  // (`startServices: false`: the CLI one-shots, the cloud runner) has no shell and no OS
  // notifier, so it carries no desktop channel at all.
  const notifyConfig = notificationConfigFrom(config, env);
  const notificationEmitter = new NotificationEmitter();
  const osTools = { run: opts.notifications?.run, which: opts.notifications?.which };
  const osNotifier = osNotifierEnabled(env, config, opts.notifications?.osNotifier);
  const emailPort = await notificationEmailPort({
    store,
    clock,
    vault,
    agentId: agent.id,
    humanId: human.id,
    ports: emailPorts,
  });
  // Only the `/events` streams that show toasts count as shells (`shells.ts`): the UI's own
  // EventSource, the phone's web view and a browser tab receive the frame but show nothing,
  // so with none of the shells attached the OS notifier runs.
  const shells = new ShellPresence();
  // The clients that play `speak.started` utterances (ADR 0063); without one nothing is heard,
  // so the voice channel skips and `summary.speak` answers with the text.
  const speechPlayers = new ShellPresence();
  // The voice loop's sessions are composed later; an alert never talks over an open one.
  let voiceBusy: () => string | null = () => null;
  // The bot token is checked for existence (never read here) so the settings screen says so
  // and the notifier skips the channel instead of failing every send before the fallback.
  const telegram = new SecretCheckedChannel(
    new TelegramChannel({
      fetch: opts.notifications?.fetch ?? opts.fetchImpl ?? globalThis.fetch,
      secrets,
      tokenRef: notifyConfig.telegramTokenRef,
      apiBase: notifyConfig.telegramApiBase,
    }),
    vault,
    { name: parseSecretRef(notifyConfig.telegramTokenRef), label: "bot token" },
  );
  // The speaker (ADR 0063) is composed after the command registry and the voice registry;
  // the voice channel and the `speak` command port reach it through this binding, and a
  // request before it exists (none in practice: nothing dispatches during compose) is refused.
  let speech: SpeakSessions | null = null;
  const speaker = (): SpeakSessions => {
    if (!speech) throw new ForerunnerError("unavailable", "the speaker is not composed yet");
    return speech;
  };
  const notifier = new Notifier({
    clock,
    channels: [
      ...(opts.startServices !== false
        ? [
            new DesktopChannel({
              emitter: notificationEmitter,
              shellsConnected: () => shells.count(),
              platform: opts.notifications?.platform,
              osFallback: osNotifier,
              ...osTools,
            }),
            // Urgent alerts read aloud on top of the toast, with a shell attached and outside
            // quiet hours, when the human turned voice alerts on (ADR 0063).
            new VoiceChannel({
              clock,
              playersConnected: () => speechPlayers.count(),
              busy: () => voiceBusy(),
              speak: speakThrough(speaker),
            }),
          ]
        : []),
      telegram,
      new SignalChannel({ account: notifyConfig.signalAccount, ...osTools }),
      new EmailChannel(emailPort),
    ],
    humans: new AuditedNotificationHumans(store, clock, { beforeRead: () => telegram.refresh() }),
    audit: store.auditLog,
    events: store.event,
    emitter: notificationEmitter,
  });
  notificationEmitter.on("notification", (payload) => events.emit("notification", payload));
  const notifications = bindProducers(notifier);
  const notifyLater = (p: Promise<unknown>, what: string): void => {
    p.catch((e: unknown) => logger.warn("notification not sent", { what, error: errorMessage(e) }));
  };
  // leftovers7-merge2: a merge the app made by itself (the watcher's retry pass, the resume at
  // the start) is a notification too, beside its Inbox Update (design §3.8).
  merge.onMergedLater(async ({ task, record }) => {
    const projectId = record.project_id ?? task.project_id ?? null;
    const projectName = projectId ? ((await store.project.get(projectId))?.name ?? null) : null;
    notifyLater(
      notifications.prMerged(human.id, {
        projectId,
        projectName,
        taskTitle: task.title,
        prNumber: record.pr_number,
        recordId: record.id,
      }),
      `merged #${record.pr_number}`,
    );
  });
  // Producers: every human request this human gets (approvals from the hooks, the extension
  // registry, the mirror, the Cloudflare deployer, the critic, the updater, ...) is one insert
  // on the repo, so the hook lives there: blocking requests are urgent, the rest normal.
  const insertHumanRequest = store.humanRequest.insert.bind(store.humanRequest);
  store.humanRequest.insert = async (input) => {
    const row = await insertHumanRequest(input);
    // The chat's read-back of an answer to a card (`isChatOnlyCard`) is asked in the chat the
    // person is typing in, and the Inbox does not show it: no notification points there for it
    // (phase E review: before, "Try again (...)? Answer it in the Inbox." was sent).
    if (row.human_id === human.id && !isChatOnlyCard(row)) {
      // The notification names the project and the task (design §5, "Notification"). The
      // names are read before the insert returns, so the notification is recorded by then, as
      // it was before it named them.
      // l4-cred-engine L4-creds-3: the context the Inbox reads for the card (`requestContexts`,
      // read now: the person's time zone, a refused card's category and rule, an ask card's
      // filing time), so the notification says what the card says; before, only the names,
      // and an ask card's reset was said in UTC.
      let names: Parameters<typeof notifications.requestOpened>[2] = {
        projectName: null,
        taskTitle: null,
      };
      try {
        names = (await requestContexts(store, [row])).get(row.id) ?? names;
      } catch {
        try {
          if (row.project_id)
            names.projectName = (await store.project.get(row.project_id))?.name ?? null;
          if (row.task_id) names.taskTitle = (await store.task.get(row.task_id))?.title ?? null;
        } catch {
          // without the names the notification still goes, titled by the card alone
        }
      }
      notifyLater(notifications.requestOpened(row, human.id, names), `request ${row.id}`);
      events.emit("inbox", {});
    }
    return row;
  };
  // ADR 0081: a mode change to off turns email commands off in the settings store; the
  // owner hears it here whoever changed the mode (the audit row is the store's).
  emailPorts.settings.onCommandsSwitchedOff((e) =>
    notifyLater(notifications.emailCommandsOff(human.id, e), "email commands off"),
  );
  kill.onStop((report, reason, by) => {
    // A person's own Stop now on one session is their click, not news (design §5.11): the
    // session says "Stopped by you"; Stop all and Quit are still told.
    if (by === "you") return;
    notifyLater(notifications.killSwitch(human.id, report, reason, by ?? undefined), "kill switch");
  });
  events.on("restart", (r: RestartRequestFile) => {
    // A restart after the setup assistant stored a credential is no update (ADR 0092).
    if (r.reason === "setup") return;
    notifyLater(
      notifications.updateApplied(human.id, {
        reason: r.reason,
        targetVersion: r.targetVersion,
        fromVersion: r.fromVersion,
      }),
      `update ${r.reason}`,
    );
  });
  // A critic escalation that hands work to the person and filed no request of its own (the
  // request's notification is the one otherwise) is raised to normal so it does not wait for
  // the digest. A retry one rung up is an attempt inside the session, not news (design §4.3:
  // "the person hears once, not once per attempt"; phase E #87: one failing task sent "the
  // critic sent it back", then its card, then the session end). The bus event names no
  // session; the review row the critic wrote does, so the delivery is logged on the session it
  // came from (as the session-end notification is).
  const escalate = async (e: SessionBusEvent, p: Record<string, unknown>): Promise<void> => {
    const verdict = typeof p.verdict === "string" ? p.verdict : "";
    if (!isReviewVerdict(verdict)) return;
    const reviewId = typeof p.reviewId === "string" ? p.reviewId : `${e.type}:${clock.now()}`;
    const review = typeof p.reviewId === "string" ? await store.review.get(reviewId) : undefined;
    const sessionId = typeof p.sessionId === "string" ? p.sessionId : (review?.session_id ?? null);
    const taskId = typeof p.taskId === "string" ? p.taskId : (review?.task_id ?? null);
    const n = producers.criticVerdict(
      human.id,
      {
        id: reviewId,
        verdict,
        grade: typeof p.grade === "number" ? p.grade : (review?.grade ?? 0),
        task_id: taskId,
        session_id: sessionId,
        summary: typeof p.summary === "string" ? p.summary : (review?.summary ?? ""),
      },
      e.projectId ?? null,
      {
        projectName: e.projectId ? ((await store.project.get(e.projectId))?.name ?? null) : null,
        taskTitle: taskId ? ((await store.task.get(taskId))?.title ?? null) : null,
      },
    );
    await notifier.notify({ ...n, urgency: "normal" });
  };
  // d1109-cred-screens (C5-left-2, CE-12; the owner's 7a: "in a transparent way"): when the
  // person's choice moved work onto the API key by itself (`billing.switch` by the policy, the
  // first line of its stop, to the key), they hear it once per stop, with what is left of the
  // session's work at its cost. A move they said yes to (a grant) is no news; the stop's audit
  // row keeps it once across sessions and restarts.
  const SWITCH_NOTICE_AUDIT_TOOL = "billing.switch_notice";
  const noticeSwitch = async (e: SessionBusEvent, p: Record<string, unknown>): Promise<void> => {
    const stopKey = typeof p.stopKey === "string" ? p.stopKey : "";
    const taskId = typeof p.taskId === "string" ? p.taskId : "";
    if (!stopKey || !taskId) return;
    const told = await store.auditLog.list(
      { humanId: human.id, tool: SWITCH_NOTICE_AUDIT_TOOL },
      { limit: 500 },
    );
    if (told.some((r) => r.input_summary === JSON.stringify({ stopKey }))) return;
    const runs = await store.run.forTask(taskId);
    const run = runs.find((r) => r.outcome === "running") ?? runs[runs.length - 1];
    const session = run?.session_id ? await store.session.get(run.session_id) : undefined;
    // What is left: the session's planned tasks not done yet, at their estimates, never more than
    // what is left of its budget (the key cannot spend past it).
    const items = ((session?.plan as { items?: unknown } | null)?.items ?? []) as {
      taskId?: unknown;
      estimateUsdMicro?: unknown;
    }[];
    let leftUsd = 0;
    for (const i of items) {
      if (typeof i.taskId !== "string" || typeof i.estimateUsdMicro !== "number") continue;
      const t = await store.task.get(i.taskId).catch(() => undefined);
      if (t && t.status !== "done" && t.status !== "cancelled") leftUsd += i.estimateUsdMicro;
    }
    if (session)
      leftUsd = Math.min(
        leftUsd,
        Math.max(0, session.budget_cap_usd_micro - session.spent_usd_micro),
      );
    const projectId = e.projectId ?? session?.project_id ?? null;
    const projectName = projectId
      ? ((await store.project.get(projectId).catch(() => undefined))?.name ?? "Your project")
      : "Your project";
    const from = typeof p.from === "string" ? p.from : "subscription";
    const reason =
      p.stop === "refused" || p.stop === "share" || p.stop === "key_month" ? p.stop : "limit";
    const until =
      typeof p.until === "string" ? clockTime(p.until, await zoneNow(), clock.now()) : null;
    await store.auditLog.append({
      tool: SWITCH_NOTICE_AUDIT_TOOL,
      allowed: true,
      human_id: human.id,
      session_id: session?.id ?? null,
      input_summary: JSON.stringify({ stopKey }),
      result_summary: "the person's choice moved work onto the API key; they are told once",
      occurred_at: clock.nowIso(),
    });
    await notifications.credentialSwitch(human.id, {
      words: switchNotificationWords({
        projectName,
        wait: { reason, kind: from as never },
        until,
        estimateUsd: aboutUsd(leftUsd).replace(/^about /, ""),
      }),
      sessionId: session?.id ?? null,
      projectId,
      stopKey,
    });
  };
  events.on("session", (e: SessionBusEvent) => {
    if (e.type !== BILLING_SWITCH_EVENT) return;
    const p = e.payload ?? {};
    if (p.repeat === true || p.by !== "policy" || p.to !== "api_key") return;
    notifyLater(noticeSwitch(e, p), `switch ${String(p.stopKey ?? "")}`);
  });
  events.on("session", (e: SessionBusEvent) => {
    const p = e.payload;
    if (p?.escalation !== true || p.humanRequestId) return;
    if (e.type !== "critic.verdict" && e.type !== "critic.session_review") return;
    if (e.type === "critic.verdict" && p.decision !== "human" && p.verdict !== "human") return;
    notifyLater(escalate(e, p), `escalation ${String(p.reviewId ?? e.type)}`);
  });
  // ADR 0135: a task that ended, or a review: accepted work goes to GitHub at once.
  events.on("session", (e: SessionBusEvent) => {
    if (e.type === "task.finished" || e.type === "session.ended" || e.type === "critic.verdict")
      folderGitHub.soon(e.projectId);
  });
  // ADR 0137: what is planned here, for the other person's Forerunner (an approved plan too).
  if (statusBoardWired) {
    events.on("project", (e: { id?: string }) => e.id && statusBoard.tasksChanged(e.id));
    events.on("session", (e: SessionBusEvent) => {
      if (e.projectId && e.type === "session.ended") statusBoard.tasksChanged(e.projectId);
    });
  }
  // Prompt injection seen and ignored (spec S.2, S.25; ADR 0047): every `injection_flagged`
  // run event of either driver (the hooks scanned an untrusted tool result and wrapped it as
  // data) is one audit row and one urgent notification, once per run and tool. The report's
  // rules, counts and score travel; the flagged passages never leave the session log.
  const flaggedByTask = new Map<string, Set<string>>();
  const flagInjection = async (
    taskId: string,
    ev: Extract<RunEvent, { type: "injection_flagged" }>,
  ): Promise<void> => {
    // One run of a task at a time: the task's set is the run's, cleared at its `run_end`.
    const seen = flaggedByTask.get(taskId) ?? new Set<string>();
    if (seen.has(ev.tool)) return;
    seen.add(ev.tool);
    flaggedByTask.set(taskId, seen);
    const runs = await store.run.forTask(taskId);
    const run = runs.find((r) => r.outcome === "running") ?? runs[runs.length - 1];
    const task = await store.task.get(taskId);
    const rules = [...new Set(ev.report.matches.map((m) => m.rule))].sort();
    await store.auditLog.append({
      session_id: run?.session_id ?? null,
      run_id: run?.id ?? null,
      agent_id: agent.id,
      human_id: human.id,
      tool: INJECTION_FLAGGED_AUDIT,
      input_summary: `${ev.tool}: ${ev.report.source}`,
      result_summary: `ignored: ${ev.report.matches.length} instruction-like passage(s), rules ${rules.join(", ")}, score ${ev.report.score}; the human was notified`,
      allowed: true,
      occurred_at: clock.nowIso(),
    });
    await notifications.injectionFlagged(human.id, ev.report, {
      origin: ev.tool,
      sessionId: run?.session_id,
      projectId: task?.project_id ?? null,
    });
  };
  events.on("run", (e: { taskId: string; ev: RunEvent }) => {
    if (e.ev.type === "run_end") {
      // A retry of the task is a new run: its flags count again.
      flaggedByTask.delete(e.taskId);
      return;
    }
    if (e.ev.type !== "injection_flagged") return;
    notifyLater(flagInjection(e.taskId, e.ev), `injection flagged in ${e.ev.tool}`);
  });
  const agentNameOf = async (agentId: string): Promise<string | undefined> =>
    agentId === principal.id ? principal.name : (await store.agent.get(agentId))?.name;

  // The session grant (ADR 0044): the loop tools, the bridged tools and, when a subscription
  // source exists, the Claude Code names, so a run token derived for the SDK path can carry
  // the registry's `cc:` names (a derived token only narrows); the loop driver never offers a
  // `cc:` name, so an install without the OAuth token declares none. The SDK work root sits
  // under the worktrees root, which the grant's paths cover.
  // The capability tools present at this start join the grant; the project's own site
  // allowlist (`settings.browser.allowedDomains`) joins the domains (ADR 0047).
  // The shared secrets active for this agent join the grant by name (spec S.13): the hooks'
  // granted-names rule is unchanged, the resolver finds the value by reference.
  const sessionGrant = (
    project: { id: string; repos: string[]; settings: JsonObject } | null,
    sharedNames: string[],
  ) => ({
    allowedTools: [
      ...tools.names(),
      ...capabilityTools().map((t) => t.name),
      ...extensions.bridgedTools().map((t) => t.name),
      ...(subscriptionSaved ? claudeCodeToolNames() : []),
      // Anthropic's web search on an API key ('web-search'): the provider runs it, so it is no
      // registered tool; a run token carries it only where the executor offers the run search.
      ...(webSearchOn ? [WEB_SEARCH_TOOL] : []),
      // The runtime's merge step (J.9, ADR 0062); no model is offered it (no registry has it).
      MERGE_PR_TOOL,
      // helpers-core (HL-2): a task run's token holds it only when the executor offers helpers.
      // helpers-visible (review of helpers-core): the session's grant holds it only where this
      // install offers helpers at all; before, every session's grant held it.
      ...(helpersOffered && registry.helper ? [ASK_HELPER_TOOL] : []),
      // ADR 0129: a task's run answers what the person tells its agent (bound to each run).
      ANSWER_PERSON_TOOL,
    ],
    // The project's workspace folder joins the paths (U-037): a project without a repository
    // runs its tasks there, and a run token derived from this grant keeps only paths inside it.
    allowedPaths: [
      dirs.worktrees,
      ...(project ? [projectFolderOf(dataAssets.projectsRoot, project)] : []),
    ],
    allowedDomains: [
      ...new Set([
        hostOf(config?.githubApiBase ?? "https://api.github.com"),
        "github.com",
        ...browserSettingsOf(project?.settings).allowedDomains,
      ]),
    ],
    grantedSecrets: [...(ghToken ? [SECRET_NAMES.github] : []), ...sharedNames],
    maxDepth: 2,
  });
  // Monthly jobs (ADR 0060). The calibration runs the critic over the registry's eval sets
  // under a budget from the human's settings; the handover runs ONE session of a fresh agent
  // on the flagged project, planned over the seeded task alone and without a memory port
  // (`runSession` below is that session: the same ports, grant and gate as any other).
  // d1109-run-visible: the run indicator's poke, set once the indicator is composed below (the
  // monthly check's row is made and ended out of the session runner, so it pokes by itself).
  let pokeRunIndicator: () => void = () => undefined;
  const calibrationJob = new CalibrationJob({
    store,
    clock,
    tokens,
    critic: critic.service,
    registry,
    outDir: join(dirs.data, "critic"),
    notifier,
    humanId: human.id,
    agentId: agent.id,
    // It runs as the critic agent (CalibrationJob), and only with a model to run it (ADR 0102).
    criticAgentId: criticAgent.id,
    modelAvailable: () => provider !== null,
    settings: async () => calibrationSettingsOf((await store.human.mustGet(human.id)).notify_prefs),
    // The once-a-month check is the human's local month, as the schedule's (ADR 0060).
    timezone: async () => (await store.human.mustGet(human.id)).timezone,
    // Its row made and ended: the bar shows it while it runs and takes it away after.
    onRowChanged: () => pokeRunIndicator(),
    // w8g-own-devices (W8f-left-11): the row names this runtime's device (known once registered).
    deviceId: () => claimHolder.deviceId,
  });
  // d1109-run-visible (V-1): the critic's monthly check shows on the run indicator with Stop now
  // and Stop all, so its run can be stopped: Stop all through the kill switch, Stop now through
  // `running.stopCalibration` (the job itself is unchanged; it ends its row when stopped).
  let calibrationRun: AbortController | null = null;
  const runCalibration = async () => {
    const controller = new AbortController();
    calibrationRun = controller;
    const off = kill.register({
      agentId: criticAgent.id,
      sessionId: CALIBRATION_AGENT_ID,
      controller,
      label: "the critic's monthly check",
    });
    try {
      return await calibrationJob.run({ signal: controller.signal });
    } finally {
      off();
      if (calibrationRun === controller) calibrationRun = null;
    }
  };
  const handoverJob = new HandoverJob({
    store,
    // The fresh agent's memory is checked where private rows live (the index, ADR 0083).
    lessons: memory.ctx.repo,
    clock,
    humanId: human.id,
    agentId: agent.id,
    reportDir: join(dirs.data, "handover"),
    notifier,
    timezone: async () => (await store.human.mustGet(human.id)).timezone,
    runSession: async ({ agentId, projectId, taskId, budgetCapUsdMicro }) => {
      await schemaSync.assertCanSync("session.start");
      if (!provider) throw new ForerunnerError("provider_auth", NO_MODEL_CREDENTIAL);
      // W15B-02: `fr jobs handover` runs the job without `startSession`; a removed project's
      // handover is refused here too.
      await refuseRemovedProject(projectId);
      const project = await store.project.mustGet(projectId);
      await refreshCapabilities();
      // No memory anywhere in the session (spec P.15 "only the repo and docs", ADR 0060):
      // neither the runner's lessons block nor the executor's per-task recall.
      const handoverRunner = new SessionRunner({
        ...runnerDeps,
        executor: prExecutor(false),
        memory: undefined,
        planner: new SeedOnlyPlanner(taskId, new StaticPlanner(500_000, estimates)),
      });
      return handoverRunner.start({
        agentId,
        projectId,
        trigger: "schedule",
        // w8h-start-tests (W8f-left-44): the test ends when this session returns (the job cancels
        // its seed and retires its agent), so a credential wait in it keeps no continuation.
        // Before ('S-10: a schedule the person set goes on'), it kept one, and at the reset the
        // retired handover agent went on with the project's other ready work, paid, with nobody's
        // Start (only the person's own session goes on by itself). ADR 0118's amendment of
        // 2026-12-02, confirmed by the session lead.
        by: "schedule",
        // Fix-up of the review: the session is the test's, so it takes its seed alone and says a
        // credential stop as the test's ("The handover test stopped at ... Nothing waits; the
        // test runs again next month."), never "then it runs at your next Start".
        handoverTest: { seedTaskId: taskId },
        budgetCapUsdMicro,
        appVersion,
        // W8e-left-26: the row names the device that runs it.
        ...(claimHolder.deviceId ? { deviceId: claimHolder.deviceId } : {}),
        grant: sessionGrant(project, await sharedSecretNamesFor(store, agentId)),
        // sk-stopfix (W8j-sgfu-laterow): read by the run once its row is in the Sessions list
        // and Stop can end it (before: awaited here, before the row, as long as GitHub took).
        readSkills: () => sessionSkillRead(project?.id ?? null),
        onEvent: (type, payload) => events.emit("session", { type, payload, agentId, projectId }),
      });
    },
  });
  /**
   * The jobs' schedules from the settings as they stand: the calibration's day, time and
   * switch from the human's prefs, one handover entry per flagged project. Run at compose,
   * before every scheduler tick (so a settings change by any route, command or device takes
   * effect at the next tick) and by the project settings route.
   *
   * w8i-redo-minor-b (W8i-ma-jobzone): the weekly model watch, its reminders and the memory
   * consolidation are registered here too, with the zone as it is now. Before, compose
   * registered them once with the zone the person row had at start. Their due time reads no
   * zone ("every N minutes"; the last run is kept apart, so registering again is safe), but the
   * registered zone is what the scheduler lists for them.
   */
  const refreshJobSchedules = async (target: Scheduler): Promise<JobSchedules> => {
    const h = await store.human.mustGet(human.id);
    scheduleModelWatch(target, { timezone: h.timezone });
    // A model watch report the human put off ("remind me") is asked again when due (U-035).
    scheduleModelWatchReminders(target, { timezone: h.timezone });
    // Weekly memory consolidation (spec G.4): report only; the human applies it from the inbox.
    scheduleMemoryConsolidation(target, { timezone: h.timezone });
    const cal = calibrationSettingsOf(h.notify_prefs);
    scheduleCalibration(target, {
      timezone: h.timezone,
      day: cal.day,
      time: cal.time,
      enabled: cal.enabled,
    });
    // W15B-02: a removed project (its creation undone) has no handover: its schedule goes.
    const projects = (await store.project.list({}, { limit: 1000 })).filter(
      (p) => p.status !== "archived",
    );
    return {
      calibration: cal.enabled,
      handover: syncHandoverSchedules(target, projects, h.timezone),
    };
  };
  /** w8-start-money: the one start check, built once its ports exist (below). */
  let startGate: StartGate | null = null;
  const startGateNow = (): StartGate => {
    if (!startGate) throw new ForerunnerError("internal", "the start check is not ready yet");
    return startGate;
  };
  /** W8g-sm2-holdgone: see `RuntimeApp.forgetGoneKeptWork`. Never throws for the reader. */
  const forgetGoneKeptWork = async (projectId: string): Promise<void> => {
    try {
      // Only work this computer kept: the other computer's is there, not gone.
      await forgetGoneKeptWorkIn(store, projectId, {
        keepsWorkFor: (taskId) => executor.keepsWorkFor(taskId),
        deviceId: claimHolder.deviceId,
      });
    } catch (e) {
      logger.info("kept work not checked", { projectId, error: errorMessage(e) });
    }
  };
  /**
   * The composed start check, the Start dialog's figures (`RuntimeApp.startCheck`): the cap is
   * the one `runSession` gives a start without a budget; the pricing is the composed planner's.
   * U-112 (W8j-stf-startgate, W8j-sg-skillreadwait): `skillsWaitMs` is how long it waits for the
   * project's first skills read since the daemon started (GitHub): `LIST_WAIT_MS` by default (the
   * Start dialog's figures, as the skills list waits), 0 for a start pressed (the session's own
   * read, once its row is written, says it reads them and waits for GitHub in the open).
   */
  const heldByOthersNow = (id: string, tasks: readonly TaskRow[]) => {
    const board = statusBoard.read(id);
    return heldByOthersWhy(tasks, board.lastRead?.announced ?? [], clock.now(), {
      readFailed: !!board.lastReadFailed,
      // w8h-github-work-rest (W8f-left-2): the same work merged by another Forerunner.
      merged: board.lastRead?.merged ?? [],
      // fixup-w8h-github-work-rest: a task the person redid here is never held by it.
      mine: (task) => statusBoard.announcerOf(id, task),
      redone: new Set(board.redone ?? []),
    });
  };
  const startCheckNow = async (
    projectId: string,
    budgetUsdMicro?: number,
    opts: { skillsWaitMs?: number } & Pick<StartRequest, "continues" | "taskIds"> = {},
  ) => {
    const project = await store.project.mustGet(projectId);
    const earlier = opts.continues ? await store.session.get(opts.continues) : undefined;
    const taskIds = opts.taskIds ?? promisedTaskIds(earlier);
    // w8i-tests-carried (W8h-st5-ba7): every start check (the dialog, POST /sessions, chat, the
    // phone, the bar) prices with the learned state a restart would fold.
    await refreshEstimates();
    // skills-run (SK-10): and with the skills on in the project now.
    await skillsReadForPrice(project.id, opts.skillsWaitMs ?? LIST_WAIT_MS);
    // W8g-sm2-holdgone: a waiting pull request whose kept work is gone is promised no more.
    await forgetGoneKeptWork(project.id);
    const cap =
      budgetUsdMicro ??
      (earlier && (await leftToGoOnWith(store, earlier)).usdMicro) ??
      sessionCapNow(project.settings);
    return startCheck(
      {
        store,
        estimates,
        defaultEstimateUsdMicro: 500_000,
        sandbox: sandbox.gate,
        // C4b-left-5: one critic call's worst case, as the runner keeps room for it.
        reviewCallUsdMicro: (task, specialist) => critic.reviewCallUsdMicro(task, specialist),
        reviewPartUsdMicro: (task) => estimates.estimate(task).reviewUsdMicro ?? 0,
        firstStepUsdMicro: async (task) =>
          (await nextRunProbe.firstStepAtStart(task, agent.id, 0, { ownerHumanId: human.id }))
            ?.worstUsdMicro ?? null,
        // W8h-od3-estimate: a kept review is priced at its review part only where its work is.
        reviewWorktreeHere: (task) => executor.reviewWorktreeHere(task),
        // fixup-w8g-start-tail (review blocking 1): a waiting pull request is promised only on
        // the computer that kept its work (the other one's Start cannot open it).
        opensHere: async (task) =>
          executor.keepsWorkFor(task.id) &&
          (await lastRunHere(store, task.id, claimHolder.deviceId)),
        // W8c-left-1: the brief's GitHub sections, as the runner prices them.
        githubTokens: (id) => githubTokensNow(id),
        // skills-run (SK-10): the skill listing, as the runner prices it.
        skillTokens: (task) => skillTokensNow(task),
        // w8f-start-money (W8e-left-94): the ready tasks another Forerunner's work holds, from
        // the status board's last read (no GitHub call), as Next and the runner read them.
        // w8f-feed-tail (W8g-ghw2-lapsed): a kept wait while GitHub cannot be read too.
        heldByOthers: heldByOthersNow,
      },
      project.id,
      cap,
      undefined,
      taskIds ? new Set(taskIds) : null,
    );
  };
  /**
   * w8-start-money (L4i-left-1): a person's own start from a card or the plan (Approve and
   * start, Continue on a budget card, the phone) passes the one start check first; a refusal
   * throws its sentence (marked `startRefused`, so the card's Done line says it).
   */
  const personStart = async (req: StartRequest, opts: { evenStopped?: boolean } = {}) => {
    if (req.projectId) {
      // A card's start names no budget when it runs with the project's session budget, as the
      // Start dialog's default does: it is measured at that budget, as the dialog measures it.
      const project = await store.project.get(req.projectId).catch(() => undefined);
      const budget = startBudgetOf(req) ?? (project ? sessionCapNow(project.settings) : undefined);
      const why = await startGateNow().refusalOf(
        {
          agentId: req.agentId,
          projectId: req.projectId,
          ...(budget ? { budgetUsdMicro: budget } : {}),
          ...(req.continues ? { continues: req.continues } : {}),
          ...(req.taskIds ? { taskIds: req.taskIds } : {}),
        },
        opts,
      );
      if (why)
        throw new ForerunnerError("validation", why, {
          details: { startRefused: true, projectId: req.projectId },
        });
    }
    return scheduler.requestStart(req);
  };
  /**
   * w8-start-money: a start nobody pressed at this moment (prepared work, the hands-off sweep, a
   * kept start firing, the resume after a credential came back, the plan-approval and late-answer
   * syncs) asks the scheduler only when the money refusals let it (one log line otherwise).
   */
  const quietStart = async (req: StartRequest, caller: string) => {
    const why =
      (req.projectId ? cloudHolds(req.projectId) : null) ??
      (await startGateNow().moneyRefusal(req, caller));
    if (why)
      throw new ForerunnerError("validation", why, {
        details: { cause: "start_money_refused", projectId: req.projectId ?? null },
      });
    return scheduler.requestStart(req);
  };
  /**
   * W15B-02: every start passes here (a press, the chat, an answer's resume, a plan's Approve, a
   * credential's wake, a budget's resume, a handover job), so a removed project starts nothing
   * from any of them: the start is refused in one sentence before any session row or spend.
   */
  const refuseRemovedProject = async (projectId: string | undefined | null) => {
    if (!projectId) return;
    const project = await store.project.get(projectId);
    const refusal = project ? removedProjectRefusal(project) : null;
    if (refusal)
      throw new ForerunnerError("validation", refusal, {
        details: { cause: "project_removed", projectId },
      });
  };
  const startSession = async (req: StartRequest) => {
    // The model watch, the memory consolidation and the monthly jobs are local jobs (this
    // install's providers and this human's memory); only a session syncs with peers, so only
    // it waits on the gate (the handover's own session does, inside the job).
    if (isModelWatchRequest(req)) return modelWatch.run();
    if (isModelWatchReminderRequest(req)) return modelWatch.fileDueReminders();
    if (isMemoryConsolidationRequest(req)) return memory.propose();
    if (isCalibrationRequest(req)) return runCalibration();
    await refuseRemovedProject(req.projectId);
    // ADR 0138: one place at a time works on a project.
    const inCloud = req.projectId ? cloudHolds(req.projectId) : null;
    if (inCloud)
      throw new ForerunnerError("validation", inCloud, {
        details: { cause: "cloud_works", projectId: req.projectId ?? null },
      });
    if (isHandoverRequest(req)) return handoverJob.run(req.projectId as string);
    // w8-start-money (L4i-left-1): a start nobody pressed (a schedule, the hands-off setting, a
    // continuation, a late answer) never runs a session above what is left of the month's cap;
    // the person's own starts passed the one start check where they pressed them.
    if (req.by !== "person") {
      const why = await startGateNow().moneyRefusal(req, `start ${req.trigger}`);
      if (why)
        throw new ForerunnerError("validation", why, {
          details: { cause: "start_money_refused", projectId: req.projectId ?? null },
        });
    }
    // w8f-start-money (W8e-left-9): a start of the project that passed: the words of a kept start
    // the month's cap refused are no longer true.
    if (req.projectId) await dropStartMissed(store, req.projectId).catch(() => undefined);
    // S-10: a kept continuation or person start that starts now leaves the wait, so it is made
    // once; a start that then fails puts it back (the wake's `keep`).
    if (req.projectId && req.trigger === "budget_reset" && req.by)
      await dropKeptStart(store, req.projectId).catch(() => undefined);
    // S-5: one start per preparation: a hands-off start that begins (the scheduler's own, held
    // through quiet hours, or the sweep's) clears the start kept on its project, so the sweep
    // never starts a second one for what is left after it.
    if (req.projectId && req.by === "hands_off")
      await dropStartPending(store, req.projectId).catch(() => undefined);
    // ADR 0132: work of an approved plan that no question holds any more runs in this session.
    if (req.projectId) await settleStartsOwed(store, req.projectId).catch(() => undefined);
    return runSession(req);
  };
  // The scheduler runs a start in the background and only logs a rejection: one bound to an
  // approved plan is reported on the plan request and the human is warned (ADR 0053).
  const runSession = reportingPlanStartFailures(
    { store, clock, humanId: human.id, agentId: agent.id },
    async (req: StartRequest) => {
      await schemaSync.assertCanSync("session.start");
      if (!provider) throw new ForerunnerError("provider_auth", NO_MODEL_CREDENTIAL);
      const project = req.projectId ? await store.project.mustGet(req.projectId) : null;
      // What the run is offered is decided now: the capability rows and settings as they stand.
      await refreshCapabilities();
      // w8i-tests-carried (W8h-st5-ba7): the session's planner prices with what the Start dialog
      // read (a task closed outside a session learned, one Redo or Try again opened taken out).
      await refreshEstimates();
      // The cap the command registry wrote (a temporary override while its window is open, else
      // the permanent setting), so a session the scheduler starts honours "give it 20 dollars
      // tonight" exactly as one started by the command (spec Q.12).
      const cap = sessionCapNow(project?.settings);
      // A start bound to an approved plan carries the filing session's cap (`syncPlanApprovals`).
      const budgetUsdMicro = startBudgetOf(req) ?? cap;
      const result = await runner.start({
        agentId: req.agentId,
        projectId: req.projectId,
        trigger: req.trigger,
        // S-1: who asked is on the session's event and plan (the Sessions list words it).
        ...(startByOf(req) ? { by: startByOf(req) } : {}),
        ...(req.continues ? { continues: req.continues } : {}),
        ...(req.taskIds ? { taskIds: req.taskIds } : {}),
        budgetCapUsdMicro: budgetUsdMicro,
        // The approved plan's id from the inbox answer (`syncPlanApprovals`); never a bare true.
        ...(req.planApproved ? { planApproved: req.planApproved } : {}),
        // The person's note for this session reaches every task's brief (design §4.6).
        ...(req.note ? { note: req.note } : {}),
        appVersion,
        // w8f-own-devices (W8e-left-26): the row names the device that runs it, so another of
        // the person's runtimes on this store never ends it as dead.
        ...(claimHolder.deviceId ? { deviceId: claimHolder.deviceId } : {}),
        grant: sessionGrant(project, await sharedSecretNamesFor(store, req.agentId)),
        // sk-stopfix (W8j-sgfu-laterow, ADR 0124 amended 2026-12-06): the project's skills are
        // read by the run once its row is in the Sessions list and Stop can end it; before,
        // they were awaited here, so a Start on a project whose GitHub answered slowly showed
        // no session and could not be stopped for as long as GitHub took.
        readSkills: () => sessionSkillRead(project?.id ?? null),
        onEvent: (type, payload) =>
          events.emit("session", { type, payload, agentId: req.agentId, projectId: req.projectId }),
      });
      // Session end (spec E.5 "notify human"): what the result says beyond the open cards; a
      // budget stop becomes the urgent `budget_stop` (the producer decides by `stopReason`).
      // One notification per outcome (design §4.3, §5.10, §5.11): a card was told when it was
      // filed, so a session whose only news is its cards, or the person's own stop, sends none.
      const ended: SessionEndFacts = {
        sessionId: result.sessionId,
        status: result.status,
        stopReason: result.stopReason,
        ...(result.stopCapUsdMicro !== undefined
          ? { stopCapUsdMicro: result.stopCapUsdMicro }
          : {}),
        ...(result.stopUsedUsdMicro !== undefined
          ? { stopUsedUsdMicro: result.stopUsedUsdMicro }
          : {}),
        ...(result.stopLimitLowered ? { stopLimitLowered: true } : {}),
        summary: result.summary,
        news: result.news,
        spentUsdMicro: result.spentUsdMicro,
        completed: result.completed,
        needsHuman: result.needsHuman,
        ...(result.paused ? { paused: result.paused } : {}),
        failed: result.failed,
        retried: result.retried,
        inReview: result.inReview,
        skipped: result.skipped,
        projectId: req.projectId ?? null,
        projectName: req.projectId
          ? ((await store.project.get(req.projectId))?.name ?? null)
          : null,
        agentName: await agentNameOf(req.agentId),
      };
      if (sessionEndIsNews(ended))
        notifyLater(
          notifications.sessionEnded(human.id, ended),
          `session ${result.sessionId} ended`,
        );
      // An answer that came while the session ran, for a call it did not re-make (a task it
      // had already moved past), is late now (ADR 0088): apply it at once rather than at the
      // next answer or poll. The result stands whatever the sync does.
      if (!schemaSync.paused) {
        await syncApprovals().catch((e: unknown) =>
          logger.warn("answers not applied at session end", {
            sessionId: result.sessionId,
            error: errorMessage(e),
          }),
        );
      }
      return result;
    },
  );
  // Mirror requests run the mirror, the model watch its weekly check, everything else a session.
  // The scheduler's mirror runs go through the gate like `mirrorSync` (same audit site): a
  // paused install keeps its schedules but no run reads the shared state or pushes to GitHub.
  const gatedMirror: Pick<ProjectsMirror, "sync"> = {
    sync: async (projectId, o) => {
      await schemaSync.assertCanSync("mirror.sync");
      return finishing.around("sync", () => mirror.sync(projectId, o));
    },
  };
  /**
   * The person's quiet hours as the scheduler reads them (d1109-starts-engine S-1): the window and
   * the time zone of `notify_prefs`, cached for the scheduler's synchronous port and read again
   * (`refresh`) before every tick, before every start the person did not press (the wake of a
   * credential wait, a hands-off start, the kept hands-off starts) and before every sentence that
   * names their end, so a change in Settings holds the next such start and its words at once ("No notifications and no sessions that start on their own between these times").
   */
  const quietHours = (() => {
    let window: { quiet: QuietHours | null; timezone: string } = {
      quiet: null,
      timezone: human.timezone,
    };
    return {
      refresh: async () => {
        const h = await store.human.get(human.id).catch(() => undefined);
        if (!h) return;
        const prefs = resolvePrefs(h);
        window = { quiet: prefs.quiet_hours, timezone: prefs.timezone };
      },
      isQuiet: (now: number) => isQuietAt(window.quiet, window.timezone, now),
      /** When the window holding now ends, as an ISO time; null outside it. */
      endsAt: (now: number): string | null => quietHoursEndAt(window.quiet, window.timezone, now),
    };
  })();
  await quietHours.refresh();
  const scheduler = new Scheduler({
    clock,
    start: mirrorStartHandler(gatedMirror, startSession, { agentId: agent.id }),
    // The fired day or month of every schedule survives a restart (a monthly job on a live
    // model must not run twice because the daemon came back after its time, ADR 0060).
    fired: fileFiredKeys(join(dirs.data, "scheduler-fired.json")),
    // S-1: quiet hours hold every start the person did not ask for (a schedule, the hands-off
    // setting, a continuation); a person's own start runs at once.
    isQuietHours: (_agentId, now) => quietHours.isQuiet(now),
    refresh: async (target) => {
      await quietHours.refresh();
      await refreshJobSchedules(target);
      // U-078: work that waited for a Claude credential starts by itself once it can serve
      // (its rest ended, a new key was saved), within a tick, after a restart too.
      await credentialWaits
        .wake()
        .catch((e: unknown) =>
          logger.warn("work waiting for a credential not started", { error: errorMessage(e) }),
        );
      // 'web-search': a key saved since search was switched off for the old one ends the mark.
      await webSearchMarks.refresh();
      // budget-resume: a task paused at this month's cap, the project's budget or the
      // subscription's share goes on by itself once that limit changed (raised in Settings, a
      // new month) and has room; room alone never wakes it (the review of budget-resume).
      // l4-starts-sessions (L4-money-204): the write itself wakes them (`wakeLimitWaits` from
      // budget.set and the start check); this tick stays the fallback (a new month, a share).
      await wakeLimitWaits();
      // S-5: a hands-off start that could not start (quiet hours, another session) is kept on
      // its project and asked again here once nothing holds it, after a restart too.
      await sweepStartPending().catch((e: unknown) =>
        logger.warn("a kept hands-off start was not asked again", { error: errorMessage(e) }),
      );
    },
  });
  /**
   * Prepared work (d1109-starts-engine S-2, ADR 0118): every answer, Tasks-row action, chat
   * change, raised or reset limit and late approval that makes work runnable comes here. It joins
   * the project's running session if it fits (option C), else it waits for the person's next
   * Start; with the project's "Start a session by itself" on, a session starts (`hands_off`).
   */
  const prepareDeps: PrepareDeps = {
    store,
    live: liveSessions,
    start: async (req) => {
      await quietHours.refresh();
      // w8-start-money: a hands-off start passes the money refusals (silently) first.
      return quietStart(req, "prepared work");
    },
    // ADR 0132: the start the person gave with a plan that waited for their answers.
    startOwed: (req) => personStart(req),
    frozen: (agentId) => kill.isFrozen({ agentId }),
    startedFor: (agentId, projectId) => scheduler.activeStart(agentId)?.req.projectId === projectId,
    // S-10: the person's session waits to go on: it takes the prepared work then, if it fits.
    continuationWaits: async (projectId) => !!(await keptContinuationOf(store, projectId)),
    now: () => clock.nowIso(),
  };
  const prepareWorkPort = (req: PrepareRequest) => prepareWork(prepareDeps, req);
  /** `RuntimeApp.refusedStart` (L4d-left-2): the refused credential's sentence for a start. */
  const refusedStart = async (
    projectId: string,
    opts: { evenStopped?: boolean } = {},
  ): Promise<string | null> => {
    const project = await store.project.get(projectId).catch(() => undefined);
    if (!project) return null;
    // U-112: part of a start pressed (the start gate): never waits for GitHub's skills read.
    const check = await startCheckNow(project.id, undefined, { skillsWaitMs: 0 });
    if (!(check.runnable.length > 0 || check.oversized)) return null;
    const wait = await credentialWaits.now(projectId).catch(() => null);
    // A refused credential's wait links where a new one is saved; a resting one keeps its Start
    // ("Start at 15:40") or its session goes on by itself.
    if (!wait || wait.startable || wait.save?.to !== "/setup") return null;
    const blocked = startBlockedReason(check, {
      stopped: !opts.evenStopped && kill.isFrozen({ agentId: agent.id }),
      hasModel: true,
      busy: busyHere(scheduler.activeStart(agent.id), projectId),
      projectId,
      credentialWait: wait,
    });
    return blocked?.kind === "nothing_runnable" ? blocked.sentence : null;
  };
  /**
   * budget-resume, S-3 and l4-starts-sessions (L4-money-204): the tasks paused at this month's
   * cap, the project's budget or the subscription's share whose limit changed and has room are
   * made ready again and prepared (they join the running session if they fit, else wait for the
   * person's next Start; the hands-off setting may start one as built). Called by the scheduler's
   * tick, by budget.set right after it writes a limit (CommandPorts.limitChanged) and by the
   * start check before it reads the tasks, so the Start dialog never reads a card the raise
   * already answered. Never throws.
   */
  const wakeLimitWaits = () =>
    wakeBudgetWaitsDetailed({
      store,
      clock,
      humanId: human.id,
      agentId: agent.id,
      limitNow: async (source, projectId) => {
        const person = source === "project" ? undefined : await store.human.get(human.id);
        const usdMicro =
          source === "project"
            ? (await store.project.get(projectId))?.budget_usd_micro
            : person
              ? person.monthly_cap_usd_micro
              : 0;
        // An unset or zero cap is no limit (`DynamicCaps`).
        return usdMicro && usdMicro > 0 ? usdMicro : Number.POSITIVE_INFINITY;
      },
      roomFor: async (projectId) =>
        (await caps.check({ humanId: human.id, projectId }, 1, { phase: "work" })).decision ===
        "allow",
      // S-3 (ADR 0118 amending 0112): the work made ready again is prepared; a raised or
      // reset limit starts no session by itself.
      prepare: (req) => prepareWorkPort(req),
    })
      .then((woken) => {
        if (woken.wentOn > 0) {
          events.emit("inbox", {});
          for (const p of woken.prepared) events.emit("project", { id: p.projectId });
        }
        return woken;
      })
      .catch((e: unknown) => {
        logger.warn("paused work at a limit not made ready again", { error: errorMessage(e) });
        return {
          wentOn: 0,
          prepared: [] as Awaited<ReturnType<typeof wakeBudgetWaitsDetailed>>["prepared"],
        };
      });
  /**
   * S-9: what prepared work meets now, read-only, as `prepareWork` would meet it: a card's
   * explain (`preparedContextOf`) and chat's read-back of a move (`previewWork`, w8f-chat-tail
   * W8g-sm2-preview: before, the read-back read neither Stop all, quiet hours nor another session).
   */
  const preparedReadDeps: PreparedContextDeps = {
    ...prepareDeps,
    cloudHolds,
    runningOther: (agentId, id) => {
      const active = scheduler.activeStart(agentId)?.req.projectId;
      return (!!active && active !== id) || liveSessions.all().some((h) => h.projectId !== id);
    },
    quietNow: async () => {
      await quietHours.refresh();
      return quietHours.isQuiet(clock.now());
    },
  };
  const preparedContext = (projectId: string) =>
    preparedContextOf(preparedReadDeps, { agentId: agent.id, projectId });
  /**
   * S-5: the hands-off starts kept on their projects (`summary_cache.start_pending`): each is asked
   * again once quiet hours ended, sessions are allowed and no session of the agent runs or
   * waits; dropped when the setting was turned off, the project removed, or nothing can run.
   */
  const sweepStartPending = async () => {
    await quietHours.refresh();
    const projects = await store.project.list({ status: "active" }, { limit: 1000 });
    for (const p of projects) {
      if (!startPendingOf(p)) continue;
      if (!startsByItself(p) || removedProjectRefusal(p)) {
        await dropStartPending(store, p.id);
        continue;
      }
      const now = clock.now();
      if (quietHours.isQuiet(now) || kill.isFrozen({ agentId: agent.id })) continue;
      if (scheduler.activeStart(agent.id) || scheduler.pendingStarts(agent.id).length) continue;
      if (scheduler.isHeld(agent.id)) continue;
      // w8g-start-money (W8g-ghw2-handsoff): a task that waits for GitHub is the person's next
      // Start's (`startsByItselfFor`); with only such work the kept start is dropped.
      const work = (await store.task.readyTasks(p.id, { limit: 100 }).catch(() => [])).filter(
        startsByItselfFor,
      );
      if (!work.length) {
        await dropStartPending(store, p.id);
        continue;
      }
      const req: StartRequest = {
        agentId: agent.id,
        projectId: p.id,
        trigger: "message",
        by: "hands_off",
        reason: "work you made ready can run (kept while it could not start)",
      };
      // w8-start-money: above the month's cap the kept start is dropped (one log line); the
      // work waits for the person's next Start.
      if (await startGateNow().moneyRefusal(req, "start by itself")) {
        await dropStartPending(store, p.id);
        continue;
      }
      const entry = await scheduler.requestStart(req);
      if (entry.result === "started") await dropStartPending(store, p.id);
    }
  };
  /**
   * The chooser's `forTask` over one batch of questions (R-inboxperf): what does not change
   * between the tasks of one request (the web search marks, the saved credentials, the person's
   * settings, a project's dependencies) is read once, on first use. Before, GET /inbox read them
   * for every task of every open plan card on every poll (each a vault lookup per source).
   */
  const chooserBatch = () => {
    let shared: Promise<{
      kinds: Awaited<ReturnType<typeof taskBilling.savedKinds>>;
      blocked: Awaited<ReturnType<typeof taskBilling.blockedKinds>>;
      /** A stopped kind the person said yes for, for this stop: the kind that serves meanwhile. */
      granted: Map<BillingSource["kind"], BillingSource["kind"]>;
      prefs: Record<string, unknown> | undefined;
    }> | null = null;
    const deps = new Map<string, Promise<boolean>>();
    // One view of the billing per batch: the vault is asked once per credential (R-inboxperf),
    // also by the plan card's foot line that reads the same credentials in the same request.
    const billing = taskBilling.withVaultMemo();
    const load = () => {
      shared ??= (async () => {
        // 'web-search': a key saved since search was switched off for the old one ends the mark.
        await webSearchMarks.refresh();
        const blocked = await billing.blockedKinds();
        // d1109-cred-screens (CS-4; the review of the fix-up): the person's yes for a stop (the
        // ask card's or the Start dialog's Use API key: `limits.grant` for the stop it is at
        // now) lets the next credential serve, as the pick honours it.
        const granted = new Map<BillingSource["kind"], BillingSource["kind"]>();
        for (const [kind, wait] of blocked) {
          const row = await store.billingSource.get(wait.sourceId).catch(() => undefined);
          const grant = grantOf((row?.limits as Record<string, unknown> | undefined)?.grant);
          if (!grant) continue;
          const stop = await billing.currentStopOf(wait.sourceId).catch(() => null);
          if (stop && stop.stopKey === grant.stopKey)
            granted.set(kind, grant.to as BillingSource["kind"]);
        }
        return {
          kinds: await billing.savedKinds(),
          blocked,
          granted,
          prefs: (await store.human.get(human.id).catch(() => undefined))?.notify_prefs,
        };
      })();
      return shared;
    };
    const choose = async ({
      specialist,
      projectId,
      task,
      on,
    }: {
      specialist: string;
      projectId?: string | null;
      task?: { title: string; outcome: string; acceptance_criteria: readonly string[] } | null;
      on?: "plan" | "new_task";
    }) => {
      const name = canonicalSpecialistName(specialist);
      const spec = specialists(name);
      if (!spec) return null;
      const { kinds, blocked, granted, prefs } = await load();
      let dependencies: Promise<boolean> = Promise.resolve(false);
      if (projectId) {
        const known = deps.get(projectId);
        dependencies =
          known ??
          (async () => {
            const project = await store.project.get(projectId).catch(() => null);
            return project ? hasDependenciesToInstall(docs.docsDirsFor(project)[0]) : false;
          })();
        if (!known) deps.set(projectId, dependencies);
      }
      const taskNeeds = needsOf({
        registryTools: spec.registryTools ?? spec.allowedTools,
        task: task ?? null,
        codeCommands: codeCommandsOf(prefs?.[CODE_COMMANDS_SETTING]),
      });
      const choice = credentialChoiceFor({
        kindsInOrder: kinds,
        needs: taskNeeds,
        facts: chooserFacts(),
        specialist: name,
        dependencies: await dependencies,
      });
      // R-runsonrefused: the credential it would run on is refused or rests now: the line says
      // the wait (the words a waiting task's session result uses), never "Runs on your API key".
      const wait = choice ? blocked.get(choice.kind as BillingSource["kind"]) : undefined;
      // d1109-cred-screens (CS-10's walk): under a preset that goes on with the next credential
      // when the first runs out ("Subscription first, then API key"), the task runs on the next
      // one that can do it now, as the pick does; the card's foot line says why. With the
      // person's yes standing for this stop, the credential they said yes to does (the review of
      // the fix-up: before, the line said "Waits until 15:40" while the key ran it at once).
      // Under "then wait" and "ask" without a yes the wait stays the line.
      const yesTo = choice ? granted.get(choice.kind as BillingSource["kind"]) : undefined;
      if (choice && wait && (yesTo || credentialPolicyOf(prefs).rule.whenStopped === "next")) {
        const next = credentialChoiceFor({
          kindsInOrder: kinds.filter(
            (k) =>
              k !== choice.kind &&
              !blocked.has(k as BillingSource["kind"]) &&
              (!yesTo || k === yesTo),
          ),
          needs: taskNeeds,
          facts: chooserFacts(),
          specialist: name,
          dependencies: await dependencies,
        });
        // fixup-l4-cred-screens (the review of L4-creds-17's sibling): the next credential takes
        // the task only when it can do every hard need the resting one does here, as the pick
        // holds such work for the credential that can (CE-3, a `needs` wait). Before, with the
        // API key first and resting and commands set to the key, New task and the plan card said
        // "Runs on your Claude subscription, where commands cannot run: ..." for a task that
        // waits for the key; the wait stays the line.
        const facts = chooserFacts();
        const stoppedCan = capabilitiesOf(choice.kind as BillingSource["kind"], facts, taskNeeds);
        const nextCan = next
          ? capabilitiesOf(next.kind as BillingSource["kind"], facts, taskNeeds)
          : null;
        if (next && nextCan && taskNeeds.hard.every((n) => !stoppedCan[n] || nextCan[n]))
          return next;
      }
      return choice && wait
        ? {
            ...choice,
            // W15-66: creating the task keeps no wait, so nothing starts by itself (TR-2).
            // l4-cred-screens (L4-creds-26): the plan card names its own button.
            line: waitThenStartSentence(wait, {
              timezone: await zoneNow(),
              nowMs: clock.now(),
              ...(on ? { on } : {}),
              ...(on === "plan" && credentialPolicyOf(prefs).rule.whenStopped === "ask"
                ? { ask: true }
                : {}),
            }),
          }
        : choice;
    };
    return Object.assign(choose, { billing });
  };
  /**
   * Whether a task of the project would run now, as its own pick would decide (R-refusedstays,
   * R-startcred): the billing pick of each ready task, read-only, with the request its next run
   * makes (TR-3: the executor's `nextRunBillingRequest`: its specialist and the ladder's
   * stand-in, the tier that attempt starts on, its needs with the person's answers, the person's
   * 'When my first choice runs out mid-session'). `runs`: a task's pick succeeded now; `wait`:
   * the wait the first of them meets when none can run. A task that gets no billing request (a
   * task for the person, an unknown specialist) says nothing either way and is skipped, and a
   * request or pick that fails otherwise is unknown, never "runs" (W15-22: either decided the
   * whole project "can run", so the Start check said nothing of the wait and a wake took the
   * project off the resting source).
   */
  const nextRunProbe = makeLoop(undefined, false);
  const runNowProbe = async (
    projectId: string,
  ): Promise<{ runs: boolean; wait: CredentialWait | null }> => {
    const ready = await store.task.readyTasks(projectId, { limit: 20 }).catch(() => []);
    let first: CredentialWait | null = null;
    for (const task of ready) {
      const request = await nextRunProbe
        .nextRunBillingRequest(task, { agentId: agent.id, ownerHumanId: human.id })
        .catch(() => undefined);
      // Unknown (the request failed) or none (no billing): this task decides nothing.
      if (!request) continue;
      try {
        await taskBilling.pick(request);
        return { runs: true, wait: null };
      } catch (e) {
        const wait = credentialWaitOf(e);
        if (wait) first ??= wait;
      }
    }
    return { runs: false, wait: first };
  };
  const credentialWaitNow = async (projectId: string): Promise<CredentialWait | null> =>
    (await runNowProbe(projectId)).wait;
  /**
   * w8-l4-leftovers (L4i-left-32): each ready task whose own pick meets a credential wait now
   * (read only), when at least one other ready task's pick succeeds; else none.
   */
  const waitingTasksNow = async (projectId: string): Promise<{ id: string; title: string }[]> => {
    const ready = await store.task.readyTasks(projectId, { limit: 20 }).catch(() => []);
    const waiting: { id: string; title: string }[] = [];
    let runs = false;
    for (const task of ready) {
      const request = await nextRunProbe
        .nextRunBillingRequest(task, { agentId: agent.id, ownerHumanId: human.id })
        .catch(() => undefined);
      if (!request) continue;
      try {
        await taskBilling.pick(request);
        runs = true;
      } catch (e) {
        if (credentialWaitOf(e)) waiting.push({ id: task.id, title: task.title });
      }
    }
    return runs ? waiting : [];
  };
  /**
   * S-10: when a kept continuation goes on, if the person's quiet hours hold it past the stop's
   * end: the end of the quiet hours (every sentence names the later time).
   */
  const goesOnAtOf = (
    wait: CredentialWait,
    kept: { by: string } | undefined,
  ): { goesOnAt?: string } => {
    if (kept?.by !== "continuation" || !wait.until) return {};
    const at = Date.parse(wait.until);
    if (!Number.isFinite(at)) return {};
    const ends = quietHours.endsAt(at);
    return ends ? { goesOnAt: ends } : {};
  };
  /**
   * The kept continuation or person start of a project and when it goes on ("at 15:40", or once
   * its Claude credential is back), the later of the stop's end and the quiet hours' end for a
   * continuation; null when none is kept. d1109-onerepo-join's refusal reads the same "when".
   */
  const keptWait = async (projectId: string) => {
    await quietHours.refresh();
    const found =
      (await keptContinuationOf(store, projectId)) ?? (await keptStartOf(store, projectId));
    if (!found) return null;
    const source = await store.billingSource.get(found.sourceId).catch(() => undefined);
    // l4-cred-engine L4-creds-1: the share's stop and a key's monthly cap end at the month's
    // start (UTC), as the run indicator says (CS-7); before, "once its Claude credential is back".
    const until = source
      ? (restingUntilOf({ limits: source.limits as never }, clock.now()) ??
        (await monthStopOf(store, source as never, clock.now()).catch(() => null))?.until ??
        null)
      : null;
    let at = until ?? null;
    if (found.kept.by === "continuation" && at) {
      const ends = quietHours.endsAt(Date.parse(at));
      if (ends) at = ends;
    }
    const words = { timezone: await zoneNow(), nowMs: clock.now() };
    // l4-cred-screens (L4a-left-2, design §5 rule 8): a refused credential's wait names the
    // person's step (before: "once its Claude credential is back", which named none).
    const refused =
      typeof (source?.limits as { refusedAt?: unknown } | undefined)?.refusedAt === "string";
    const when = at
      ? `at ${clockTime(at, words.timezone, words.nowMs)}`
      : refused
        ? source?.kind === "subscription"
          ? "once you sign in again in Settings"
          : "once you save a new API key in Settings"
        : "once its Claude credential is back";
    return { found, when, words, at };
  };
  // w8-github-feed (W8-feed-1, -4, -5, -6): the other Forerunner's work from GitHub, read with the
  // configured host and token only (the status board's reader), polled while the daemon runs.
  const githubFeed = new GitHubFeed({
    store,
    clock,
    board: statusBoard,
    projectsRoot: dataAssets.projectsRoot,
    changed: (projectId) => events.emit("project", { id: projectId }),
    tell: async (projectId, body) => {
      await store.message.send({
        from_agent_id: principal.id,
        to_human_id: human.id,
        project_id: projectId,
        type: "info",
        body,
        requires_ack: false,
        author_agent: principal.id,
      });
      events.emit("inbox", {});
    },
    pollMs: Math.max(1000, Number(env.FORERUNNER_GITHUB_POLL_MS?.trim() || "") || 60_000),
    // w8f-feed-tail (W8e-left-64): the block's times in the person's zone.
    zone: human.timezone,
    timezone: zoneNow,
  });
  if (statusDaemon && statusBoardWired) githubFeed.start();
  /**
   * S-10: one wait per project: the sentence that says when the person's waiting session goes
   * on (the later of the stop's end and the end of their quiet hours, in their time zone), and
   * Cancel.
   */
  const continuations: RuntimeApp["continuations"] = {
    waiting: async (projectId) => {
      const kept = await keptWait(projectId);
      if (!kept) return null;
      const { found, when, words } = kept;
      if (found.kept.by === "continuation") {
        const earlier = found.kept.continues
          ? await store.session.get(found.kept.continues).catch(() => undefined)
          : undefined;
        const of = earlier?.started_at
          ? ` of ${clockTime(earlier.started_at, words.timezone, words.nowMs)}`
          : "";
        return `Your session${of} goes on by itself ${when}.`;
      }
      const name =
        (await store.project.get(projectId).catch(() => undefined))?.name ?? "the project";
      return `A session of ${name} starts ${when}.`;
    },
    // w8-github-feed (W8c-left-4): a cancelled wait leaves no Waiting for Claude line on GitHub.
    cancel: async (projectId) => {
      const dropped = await dropKeptStart(store, projectId);
      statusBoard.claudeWaiting(projectId, null);
      return dropped;
    },
    dropAll: async () => {
      for (const p of await store.project.list({}, { limit: 1000 })) {
        await dropKeptStart(store, p.id);
        await dropStartsOwed(store, p.id);
        statusBoard.claudeWaiting(p.id, null);
      }
    },
    keepStart: async (projectId, agentId, opts) => {
      // Only where the Start check says "Press Start and the work starts then" (TR-2): the
      // credential rests (a refusal needs a new one saved first), nothing is kept for the
      // project, and no session of it runs or waits in line.
      if (busyHere(scheduler.activeStart(agentId), projectId)) return null;
      if (scheduler.pendingStarts(agentId).some((p) => p.req.projectId === projectId)) return null;
      // l4-cred-screens (L4-creds-18, C6L-2): the share's stop and a key's monthly cap keep a start
      // for the month's start as a limit keeps one for its reset ("Start on 1 Dec"); before, only
      // a limit did, and the dialog's "Start on 1 Dec" started a session that stopped at once.
      const found = await credentialWaitNow(projectId);
      const wait = found ? asStopWait(found) : null;
      if (!wait || !["limit", "share", "key_month"].includes(wait.reason) || !wait.sourceId)
        return null;
      if ((await keptContinuationOf(store, projectId)) || (await keptStartOf(store, projectId)))
        return null;
      // d1109-cred-screens (CS-3; the review of the fix-up): under "ask before API key", "Start
      // at 15:40" is the person's Wait for this stop, recorded before the wait is noted: the
      // wait's own ask (CE-7, `noteWait`) then files no card, here, at the wake and after a
      // restart, and a card of the stop already open is answered Wait (before, the card "Use
      // your API key until 15:40?" followed their own choice).
      if ((await policyOf(store, human.id)).rule.whenStopped === "ask") {
        const stop = await taskBilling.currentStopOf(wait.sourceId).catch(() => null);
        if (stop) {
          const { closedCard } = await recordWait(
            { store, clock, humanId: human.id },
            { sourceId: wait.sourceId, stopKey: stop.stopKey },
          ).catch(() => ({ closedCard: false }));
          if (closedCard) events.emit("inbox", {});
        }
      }
      await taskBilling.noteWait(wait.sourceId, projectId, agentId);
      const kept = await keepStartAtReset(store, projectId, {
        at: clock.nowIso(),
        ...(opts.budgetUsdMicro ? { budgetUsdMicro: opts.budgetUsdMicro } : {}),
        ...(opts.continues ? { continues: opts.continues } : {}),
        ...(opts.note?.trim() ? { note: opts.note.trim() } : {}),
        ...(opts.id ? { id: opts.id } : {}),
      });
      if (!kept) return null;
      events.emit("project", { id: projectId });
      return continuations.waiting(projectId);
    },
  };
  /**
   * l4-starts-carried (L4a-left-5): when a person's start of the project now is kept for its
   * Claude credential's reset ("at 15:40", "on 1 Dec", the Start dialog's "Start at 15:40"), or
   * null when a start now runs as usual: the work's credential rests (a refusal is refused in
   * words instead), nothing is kept or runs for the project, Stop all is off, and something
   * would run. Read-only; chat's start reads it back and the hold reply says it.
   */
  const startKeptWhen = async (projectId: string | null | undefined): Promise<string | null> => {
    if (!projectId || kill.isFrozen({ agentId: agent.id })) return null;
    if (busyHere(scheduler.activeStart(agent.id), projectId)) return null;
    if (await continuations.waiting(projectId)) return null;
    const w = await credentialWaits.now(projectId).catch(() => null);
    if (!w?.startable || !w.startLabel) return null;
    const project = await store.project.get(projectId).catch(() => undefined);
    if (!project) return null;
    // w8i-carried-minor (W8i-tc-estlag): whether a kept start has work, as the dialog reads it.
    // sk-carried-nc (W8j-rvpw-floorpaths): through the dialog's own check (`startCheckNow`).
    // U-112: chat's answer to a start: never waits for GitHub's skills read.
    const check = await startCheckNow(project.id, undefined, { skillsWaitMs: 0 });
    if (!(check.runnable.length > 0 || check.oversized)) return null;
    const when = w.startLabel.replace(/^Start /, "");
    return /^(at|on) \S/.test(when) ? when : null;
  };
  // d1109-run-visible (V-1, ADR 0118 point 12): the run indicator. Its words are the daemon's
  // (`run-indicator.ts`): the running sessions from their logs (only the events after the last
  // read), the critic's monthly check, the person's starts waiting behind another project's
  // session, and the person's sessions kept to go on after a credential wait. `run.changed` is
  // emitted on the events stream when the list changes, at most once a second, after every
  // session event, project change and start the scheduler queued or dropped.
  const runFolds = runFoldsOf(store);
  const runIndicatorDeps: RunIndicatorDeps = {
    store,
    criticAgentId: criticAgent.id,
    folds: runFolds,
    // w8g-own-devices (W8f-left-8): another device's session says where it runs, and when its
    // computer was last seen once that is longer ago than the claim's TTL.
    here: async () => ({
      deviceId: claimHolder.deviceId,
      timezone: await zoneNow(),
      nowMs: clock.now(),
    }),
    // l4-cred-engine L4-creds-9: the person's own session that goes on after a credential wait
    // (by "continuation") waits in line as their start does, and is named as next too.
    pendingPersonStarts: () =>
      scheduler
        .pendingStarts(agent.id)
        .filter((e) => {
          const by = startByOf(e.req);
          return by === "person" || by === "continuation";
        })
        .map((e) => ({ agentId: e.req.agentId, projectId: e.req.projectId })),
    waitingContinuations: async () => {
      await quietHours.refresh();
      const nowMs = clock.now();
      const out: WaitingContinuation[] = [];
      for (const row of await store.billingSource.list({}, { limit: 100 })) {
        const limits = row.limits as Record<string, unknown>;
        for (const w of waitingOf(limits)) {
          if (w.kept?.by !== "continuation" || out.some((o) => o.projectId === w.projectId))
            continue;
          let wait: RunWait = { kind: "other" };
          if (typeof limits.refusedAt === "string")
            wait = {
              kind: "refused",
              what: row.kind === "subscription" ? "a new Claude sign-in" : "a new API key",
            };
          else {
            const until = restingUntilOf({ limits: limits as never }, nowMs);
            if (until) {
              const ends = quietHours.endsAt(Date.parse(until));
              wait = ends
                ? { kind: "quiet", at: clockTime(ends, await zoneNow(), nowMs) }
                : { kind: "limit", at: clockTime(until, await zoneNow(), nowMs) };
            } else {
              // d1109-cred-screens (CS-7): the share and a key's monthly cap end at the month's
              // start (UTC), said in the person's clock, or the end of their quiet hours if later.
              const month = await monthStopOf(store, row as never, nowMs).catch(() => null);
              if (month) {
                const ends = quietHours.endsAt(Date.parse(month.until));
                wait = {
                  kind: month.reason,
                  at: clockTime(ends ?? month.until, await zoneNow(), nowMs),
                };
              }
            }
          }
          // CS-7: while the one ask card of its stop is open, the bar's Answer opens it.
          const asking = (limits as { asking?: { requestId?: unknown } }).asking;
          const answer =
            typeof asking?.requestId === "string" &&
            (await askCardOpen(store, row.id).catch(() => false))
              ? `/inbox#card-${encodeURIComponent(asking.requestId)}`
              : null;
          out.push({
            projectId: w.projectId,
            sessionId: w.kept.continues ?? w.sessionId ?? null,
            since: w.kept.at || w.since || null,
            wait,
            ...(answer ? { answer } : {}),
            // l4-cred-screens (L4-creds-16): why it waits for this credential, when only it can
            // do the work here ("Only your API key can read web pages here.").
            ...(w.needs?.length ? { why: needsWaitWords(row.kind, w.needs).why } : {}),
          });
        }
      }
      return out;
    },
    // d1109-cred-screens (CS-7): the project's tasks that wait for the person's answer on the
    // one ask card (their rows read "Waits for your answer: use your API key?"), with the card.
    askWaiting: async (projectId) => {
      const row = await credentialWaitRow(store, projectId);
      if (!row?.ask) return null;
      const count = (
        await store.task.forProject(projectId, { status: "ready" }, { limit: 500 })
      ).filter((t) => t.reason === CREDENTIAL_WAIT_REASON).length;
      return count > 0 ? { count, to: row.save?.to ?? "/inbox" } : null;
    },
    calibration: async (sessionId) => {
      const h = await store.human.get(human.id).catch(() => undefined);
      // The credential its calls run on: the one its booked calls used, else the loop's source.
      const paid = (await store.costLedger.sumsBySessionAndSource([sessionId]).catch(() => []))
        .filter((r) => r.sourceKind)
        .sort((a, b) => b.entries - a.entries)[0]?.sourceKind;
      const kind =
        paid ?? (await store.billingSource.get(billingSourceId).catch(() => undefined))?.kind;
      return {
        budgetUsdMicro: calibrationRunUsdMicro(h?.notify_prefs),
        onPlan: kind === "subscription",
      };
    },
  };
  const running: RuntimeApp["running"] = (() => {
    let last = "[]";
    let lastAt = Number.NEGATIVE_INFINITY;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let closed = false;
    /** Where each listed session runs as last sent ("here", "running" or "gone" elsewhere). */
    let lastWhere = new Map<string, { where: string; projectId: string | null }>();
    const views = () => runViews(runIndicatorDeps);
    const emitNow = async () => {
      timer = null;
      if (closed) return;
      lastAt = clock.monotonic();
      const now = await views().catch((e: unknown) => {
        logger.warn("the run indicator was not read", { error: errorMessage(e) });
        return null;
      });
      if (!now || closed) return;
      const said = JSON.stringify(now);
      if (said === last) return;
      last = said;
      // w8f-words-fake fixup (W8h-od3-stale): a session that changed where it runs (the other
      // computer went quiet, or is seen again) moves its project's screens too (Next, the
      // project's line, the Tasks tab read it from the daemon, which words it from the same
      // fact): `project.changed`. Nothing else on this daemon changes then. A session first
      // listed here as gone counts as moved (the screens may have read it while it was seen); a
      // new session is a new entry, which the screens follow from the list itself.
      const where = new Map<string, { where: string; projectId: string | null }>();
      for (const v of now)
        if (v.sessionId)
          where.set(v.sessionId, { where: v.elsewhere ?? "here", projectId: v.projectId });
      const moved = new Set<string>();
      for (const [id, w] of where) {
        const was = lastWhere.get(id);
        if (w.projectId && (was ? was.where !== w.where : w.where === "gone"))
          moved.add(w.projectId);
      }
      lastWhere = where;
      events.emit(RUN_CHANGED_EVENT, now);
      for (const projectId of moved) events.emit("project", { id: projectId });
    };
    const poke = () => {
      if (timer || closed) return;
      timer = setTimeout(
        () => void emitNow(),
        Math.max(0, Math.min(1000, lastAt + 1000 - clock.monotonic())),
      );
      timer.unref?.();
    };
    events.on("session", poke);
    events.on("project", poke);
    // A start the scheduler queued (a person's Start behind another project's session) or
    // dropped moves the indicator's ' · then Garden site'. The scheduler's own promise is
    // returned as it is (the poke rides beside it): an async wrapper added a step to every
    // start, the scheduler's internal ones too, and changed the order a start and the job
    // before it finished in (sync-gate.test.ts's consolidation read "queued").
    // A start that waits (queued behind a session, held by the quiet hours) or is dropped also
    // changes its own project's line ('Starts after the session on "Quote page"'): the project
    // event tells the screens to read it again (the review of d1109-run-visible: it read
    // "Ready: ..." until a reload, since a queued start changes no session).
    const projectMoved = (projectId: string | null | undefined) => {
      if (projectId && !closed) events.emit("project", { id: projectId });
    };
    const requestStartOf = scheduler.requestStart.bind(scheduler);
    scheduler.requestStart = (...args) => {
      const started = requestStartOf(...args);
      started.then((entry) => {
        poke();
        if (entry.result === "queued" || entry.result === "deferred")
          projectMoved(entry.req.projectId);
      }, poke);
      return started;
    };
    const cancelPendingOf = scheduler.cancelPending.bind(scheduler);
    scheduler.cancelPending = (...args) => {
      const dropped = cancelPendingOf(...args);
      poke();
      projectMoved(dropped?.projectId);
      return dropped;
    };
    pokeRunIndicator = poke;
    return {
      views,
      poke,
      stopCalibration: async (sessionId) => {
        const row = await store.session.get(sessionId).catch(() => undefined);
        if (!row || !calibrationRun || !isCalibrationSession(row, criticAgent.id)) return false;
        calibrationRun.abort(new ForerunnerError("killed", "stopped by you"));
        return true;
      },
      close: () => {
        closed = true;
        if (timer) clearTimeout(timer);
        timer = null;
        events.off("session", poke);
        events.off("project", poke);
      },
    };
  })();
  // d1109-onerepo-join (ADR 0117 amended): what Make one project reads, for its routes and for
  // `project.join`'s port: the one index of links, and when a kept session of a project goes on
  // (read only: a join waits for it, d1109-starts-engine's accessors).
  const joinDeps: JoinDeps = {
    store,
    humanId: human.id,
    agentId: agent.id,
    index: () => repositoryUse.index(),
    identities: (repos) => {
      try {
        return repositoryUse.identities(repos);
      } catch {
        return [];
      }
    },
    keptWaitWhen: async (projectId) => {
      const kept = await keptWait(projectId);
      if (!kept) return undefined;
      return kept.at ? kept.when : null;
    },
    // w8-together (OJ-11): Work together for a project already here reads the repository's
    // project from GitHub (the configured host and token only) and the project's own old status
    // pull request, the join's one write (`StatusBoard.closeOwnStatusPullRequest`).
    togetherFacts: (projectId) => repositoryUse.togetherJoinFacts(projectId),
    oldStatusPr: async (project) =>
      (await statusBoard.findOwnStatusPullRequest(project))?.number ?? null,
    // w8-shared-repo (W8b-left-25): where each project's status is, for the dialog's line.
    statusPlace: (project) => statusBoard.place(project),
  };
  /**
   * w8f-start-money (W8e-left-9): a kept start (or the person's session waiting to go on) the
   * month's cap refuses when its time comes starts nothing: it is dropped, one log line is written
   * (`moneyRefusal`), and the project's line and Next say it did not start and why until its next
   * session starts (`noteStartMissed`). Before, it was dropped with the log line only, and the
   * project's line went back to "Ready: 1 task waits for your Start" with no word of why.
   * fixup-w8f-start-money: only the fact is recorded (when, whose, the budget); the words are
   * computed when shown from what is left then (`startMissedNow`, server.ts). The resume after a
   * credential came back (`onGrant`, caller "credential back") goes through here too.
   */
  const missKeptStart = async (
    projectId: string,
    agentId: string,
    kept: { by?: string | undefined; budgetUsdMicro?: number | undefined },
    caller?: string,
  ): Promise<boolean> => {
    const gate = startGateNow();
    const keptUsd = startBudgetOf(kept) ?? undefined;
    const why = await gate.moneyRefusal(
      {
        agentId,
        projectId,
        ...(keptUsd ? { budgetUsdMicro: keptUsd } : {}),
      },
      caller ?? (kept.by === "continuation" ? "continuation" : "kept start"),
    );
    if (!why) return false;
    await dropKeptStart(store, projectId).catch(() => undefined);
    const project = await store.project.get(projectId).catch(() => undefined);
    const left = await gate.monthLeftUsdMicro().catch(() => null);
    const budget = project ? (keptUsd ?? sessionCapNow(project.settings)) : 0;
    // Only the month's cap's refusal is said this way (a removed project says nothing).
    if (project && left !== null && budget > left && !removedProjectRefusal(project)) {
      await noteStartMissed(store, projectId, {
        at: clock.nowIso(),
        continuation: kept.by === "continuation",
        budgetUsdMicro: budget,
      }).catch((e: unknown) =>
        logger.warn("the start that did not run was not recorded", { error: errorMessage(e) }),
      );
    }
    events.emit("project", { id: projectId });
    return true;
  };
  /**
   * Work waiting for a Claude credential (U-078, ADR 0100 amended): the waits are kept on the
   * billing sources (`limits.waiting`), so they survive a restart; each project whose wait is
   * over gets one session start through the scheduler (`budget_reset`: a limit reset), and only
   * while it still has ready work; a plan from the brief that waited is drafted again (the
   * review of credential-limits: before, planning that met a refusal stayed "Planning failed").
   */
  const credentialWaits: RuntimeApp["billing"]["waits"] = {
    wake: async () => {
      await quietHours.refresh();
      // d1109-cred-engine CE-7: before the waits are taken, a grant whose stop is over ends and
      // an open ask card whose stop ended (or whose preset is no longer 'ask') closes.
      await settleAsks({
        store,
        humanId: human.id,
        currentStop: (sourceId) => taskBilling.currentStopOf(sourceId),
        rule: async () => (await policyOf(store, human.id)).rule.whenStopped,
        // An open card whose other credential cannot serve any more (refused, at its own limit
        // or cap) closes: its yes could move nothing.
        otherServes: async (sourceId) => {
          const other = await taskBilling
            .pick({
              agentId: agent.id,
              agentOwnerHumanId: human.id,
              runner: "pc",
              modelTier: "sonnet",
              purpose: "session",
              allowSwitch: true,
            })
            .catch(() => null);
          return !!other && other.source.id !== sourceId;
        },
      }).catch((e: unknown) =>
        logger.warn("the ask cards were not settled", { error: errorMessage(e) }),
      );
      // R-refusedstays: a project kept on a source that cannot serve is taken too when another
      // credential serves its work now (a subscription saved while the only key is refused).
      const ready = await taskBilling.takeReady(async (projectId) => {
        // W15B-02: a removed project's wait is taken (and dropped below) even while the
        // credential still cannot serve, so it never waits on the source again.
        const project = await store.project.get(projectId).catch(() => undefined);
        if (project && removedProjectRefusal(project)) return true;
        const work = await store.task.readyTasks(projectId, { limit: 1 }).catch(() => []);
        return work.length > 0 && (await runNowProbe(projectId)).runs;
      });
      let started = 0;
      const plans: { projectId: string; sourceId: string; agentId: string }[] = [];
      for (const projectId of [...new Set(ready.map((w) => w.projectId))]) {
        const entry = ready.find((w) => w.projectId === projectId);
        const project = await store.project.get(projectId).catch(() => undefined);
        // W15B-02: a removed project's wait was taken above and is not kept: nothing of it
        // starts, and no later tick tries it again.
        if (!entry || !project || removedProjectRefusal(project)) continue;
        const plan = await intake.status(projectId).catch(() => null);
        if (plan?.state === "waiting") {
          plans.push({ projectId, sourceId: entry.sourceId, agentId: entry.agentId });
          continue;
        }
        const work = await store.task.readyTasks(projectId, { limit: 1 }).catch(() => []);
        const kept = entry.kept;
        // d1109-starts-engine (S-10, ADR 0118 amending 0100; the owner, 2026-11-09: "A session the
        // person started keeps going by itself until its work is done, including after a
        // credential wait inside it"): only the person's own session that waited goes on by
        // itself (a continuation), or a Start they pressed while the credential was out; every
        // other wait prepares its work (it joins a running session if it fits, else it waits
        // for the person's next Start, or the hands-off setting starts one).
        if (!kept) {
          if (work.length)
            await prepareWorkPort({
              agentId: entry.agentId,
              projectId,
              reason: "a Claude credential it waited for can serve again",
              by: "system",
            });
          continue;
        }
        if (!work.length) continue;
        // The continuation or start goes back on the wait (R-wakeorder): it leaves the source
        // only once its start is known to run, so it comes again after a restart, never twice.
        const keep = () =>
          taskBilling
            .noteWait(entry.sourceId, projectId, entry.agentId, entry.sessionId, kept)
            .catch((e: unknown) =>
              logger.warn("the wait for a credential was not kept", { error: errorMessage(e) }),
            );
        // Stop all drops a kept continuation; the work stays ready for the person's next Start.
        if (kill.isFrozen({ agentId: entry.agentId })) {
          await taskBilling.noteWait(entry.sourceId, projectId, entry.agentId);
          continue;
        }
        // Quiet hours hold a continuation (no session starts on its own in them); it goes on
        // once they end. A person's kept Start runs at the time they chose.
        if (kept.by === "continuation" && quietHours.isQuiet(clock.now())) {
          await keep();
          continue;
        }
        if (scheduler.activeStart(entry.agentId)?.req.projectId === projectId) {
          await keep();
          continue;
        }
        if (scheduler.pendingStarts(entry.agentId).some((p) => p.req.projectId === projectId)) {
          await keep();
          continue;
        }
        // w8-start-money (L4i-left-1): a kept start firing nobody pressed now: a removed project
        // or a budget above what is left of the month's cap starts nothing (one log line); the
        // kept start is left out and the work waits for the person's next Start.
        // W8e-left-9: the project's line and Next say it did not start and why.
        if (await missKeptStart(projectId, entry.agentId, kept)) continue;
        const start = await scheduler.requestStart({
          agentId: entry.agentId,
          projectId,
          trigger: "budget_reset",
          by: kept.by,
          ...(kept.continues ? { continues: kept.continues } : {}),
          ...(kept.budgetUsdMicro ? { budgetUsdMicro: kept.budgetUsdMicro } : {}),
          // A kept Start's note, as the person gave it to the Start dialog (quoted as data).
          ...(kept.note ? { note: kept.note } : {}),
          reason:
            kept.by === "continuation"
              ? "your session goes on: the Claude credential it waited for can serve again"
              : "the Start you pressed while the Claude credential was out",
        });
        if (start.result === "started")
          void scheduler.runOutcome(start.id)?.then((o) => (o.ok ? undefined : keep()));
        else await keep();
        started++;
      }
      // The plans that waited are drafted again, in the background as at creation; if the
      // credential still cannot serve one, it waits again. A planning call holds the agent's
      // one session (the runner refuses a start while it runs), so with a session just asked
      // for they keep their wait for the next tick instead of racing that start.
      const sessions = started;
      for (const p of plans) {
        if (sessions > 0) {
          await taskBilling.noteWait(p.sourceId, p.projectId, p.agentId);
          continue;
        }
        try {
          await intake.retry(p.projectId);
          events.emit("project", { id: p.projectId });
          started++;
        } catch (e) {
          await taskBilling.noteWait(p.sourceId, p.projectId, p.agentId);
          logger.warn("the plan that waited for a credential was not drafted again", {
            projectId: p.projectId,
            error: errorMessage(e),
          });
        }
      }
      if (started) logger.info("work that waited for a credential starts again", { started });
      return started;
    },
    credentialSaved: async (kind) => {
      // R-refusedstays: a credential of a kind this install had no row for (a subscription
      // saved while only a refused key was) gets its row now, as at the next start; before, it
      // could serve nothing until Forerunner started again.
      await seedBillingSources({ store, vault, humanId: human.id, env, planAllowance }).catch(
        (e: unknown) =>
          logger.warn("the new credential's billing row was not added", {
            error: errorMessage(e),
          }),
      );
      if (kind === "subscription") subscriptionSaved = true;
      await taskBilling.credentialSaved(kind);
      return credentialWaits.wake();
    },
    allowanceRaised: async () => {
      const sub = (await store.billingSource.list({ human_id: human.id }, { limit: 100 })).find(
        (s) => s.kind === "subscription",
      );
      if (!sub) return null;
      const entries = waitingOf(sub.limits);
      // Only a stop that ended now: the subscription stopped by nothing else (a usage limit, a
      // refusal) and its share under the cap again.
      if (!entries.length || (await taskBilling.currentStopOf(sub.id).catch(() => null)))
        return null;
      await quietHours.refresh();
      const nowMs = clock.now();
      const kept = entries.find((w) => w.kept?.by === "continuation");
      const words = { timezone: await zoneNow(), nowMs };
      let line: string | null;
      if (kept?.kept) {
        const earlier = kept.kept.continues
          ? await store.session.get(kept.kept.continues).catch(() => undefined)
          : undefined;
        line = allowanceRaisedLine(
          {
            session: { startedAt: earlier?.started_at ?? null },
            quietUntil: quietHours.endsAt(nowMs) ?? null,
          },
          words,
        );
      } else {
        let readyTasks = 0;
        for (const w of entries)
          readyTasks += (
            await store.task.forProject(w.projectId, { status: "ready" }, { limit: 500 })
          ).filter((t) => t.reason === CREDENTIAL_WAIT_REASON).length;
        line = allowanceRaisedLine({ readyTasks }, words);
      }
      // The wake does what the line says: the waiting session goes on (S-10), nothing else.
      await credentialWaits.wake();
      return line;
    },
    waitingTasks: (projectId) => waitingTasksNow(projectId),
    now: async (projectId) => {
      const found = await credentialWaitNow(projectId);
      if (!found) return null;
      // d1109-cred-engine fix-up: the 'ask' form only while the stop's one card is open.
      const wait = await askShown(store, found).catch(() => found);
      await quietHours.refresh();
      // TR-2: looking records nothing (the Start dialog's check, the stopped bar's read). A
      // wait a Start or a session already kept on its source starts by itself, and says so; a
      // reset nobody kept a wait for says what Start does, and Start stays pressable: it keeps
      // one person start for the reset ("Start at 15:40", `continuations.keepStart`, S-10).
      const words = { timezone: await zoneNow(), nowMs: clock.now() };
      const source = await store.billingSource.get(wait.sourceId).catch(() => undefined);
      // S-10: only a kept continuation or person start goes on by itself; a Start pressed now is
      // kept for the reset.
      const kept = source
        ? waitingOf(source.limits).find((w) => w.projectId === projectId)?.kept
        : undefined;
      if (wait.reason !== "refused" && !kept) {
        // l4-cred-screens (L4-creds-26, C6L-8): under "ask", with the other credential saved
        // and serving, the Start dialog offers Use API key: the header says Start asks first.
        const stop = asStopWait(wait);
        const policy = await policyOf(store, human.id).catch(() => null);
        const other: BillingSource["kind"] =
          stop.kind === "subscription" ? "api_key" : "subscription";
        const otherServes =
          policy?.rule.whenStopped === "ask" &&
          policy.rule.kinds.includes(other) &&
          (await taskBilling.savedKinds().catch(() => [] as string[])).includes(other) &&
          !(await taskBilling.blockedKinds().catch(() => new Map())).has(other);
        const askFirst =
          otherServes && stop.until && ["limit", "share", "key_month"].includes(stop.reason)
            ? `${stop.kind === "subscription" ? "your subscription" : "your API key"} ${
                stop.reason === "share"
                  ? "has used its share"
                  : stop.reason === "key_month"
                    ? "is at its monthly cap"
                    : "is at its limit"
              } until ${clockTime(stop.until, words.timezone, words.nowMs)}`
            : null;
        return {
          text: startKeepsWaitSentence(wait, words),
          save: null,
          startable: true,
          // S-10: a Start now is kept for the reset ("Start at 15:40").
          ...(wait.until
            ? { startLabel: `Start at ${clockTime(wait.until, words.timezone, words.nowMs)}` }
            : {}),
          ...(askFirst ? { askFirst } : {}),
        };
      }
      // CS-7: under 'ask' with the card open, the plain wait with its time and the card.
      const askingId = (source?.limits as { asking?: { requestId?: unknown } } | undefined)?.asking
        ?.requestId;
      const asking =
        wait.ask && wait.reason !== "refused" && typeof askingId === "string"
          ? {
              plain: waitSentence(
                { ...wait, ask: false },
                { ...words, goesOn: !!kept, ...goesOnAtOf(wait, kept) },
              ),
              to: `/inbox#card-${encodeURIComponent(askingId)}`,
            }
          : null;
      return {
        text: waitSentence(wait, { ...words, goesOn: !!kept, ...goesOnAtOf(wait, kept) }),
        save: wait.reason === "refused" ? saveLink(wait.kind) : null,
        ...(kept ? { kept: true } : {}),
        ...(asking ? { asking } : {}),
        // S-10: the person's kept Start, as the project's status says it.
        ...(kept?.by === "person" && keptStartLine(wait, words)
          ? { startsAt: keptStartLine(wait, words) as string }
          : {}),
      };
    },
  };
  /**
   * w8-start-money (L4i-left-1, D-W8-21; ADR 0118 amended 2026-11-30): the one start check every
   * start passes (`start-gate.ts`). The starts the person pressed (POST /sessions, chat's
   * session.start, the phone, Approve and start, Continue on a budget card) are refused in the
   * same sentence; the starts nobody pressed run its money refusals silently.
   */
  startGate = createStartGate({
    store,
    clock,
    humanId: human.id,
    agentId: agent.id,
    wakeLimitWaits,
    // sk-carried-nc (W8j-rvpw-floorpaths): with the amount set, the one amount-first check.
    // U-112 (W8j-stf-startgate): a start pressed never waits for GitHub's first skills read; the
    // session reads them once its row is written, and says so while GitHub answers.
    startCheck: (projectId, budgetUsdMicro, of) =>
      startCheckNow(projectId, budgetUsdMicro, { ...of, skillsWaitMs: 0 }),
    sessionCapOf: (project) => sessionCapNow(project.settings),
    refusedCredential: (projectId, o) => refusedStart(projectId, o),
    continuations,
    wakeCredentialWaits: () => credentialWaits.wake(),
    frozen: () => kill.isFrozen({ agentId: agent.id }),
    hasModel: () => !!provider,
    activeStart: (agentId) => scheduler.activeStart(agentId),
    cloudHeldUsdMicro: (projectId) => cloudWork?.heldUsdMicro(projectId) ?? 0,
    cloudHolds,
    intakeStatus: (projectId) => intake.status(projectId),
    credentialWaitNow: (projectId) => credentialWaits.now(projectId),
    log: logger,
    // w8f-own-devices (W8e-left-33): lapsed claims of the person's agents back to ready before
    // the one start check counts what is ready. w8g-own-devices (W8f-left-7, money): first every
    // claim a run or review of this process holds is renewed, so a computer that slept through
    // a review never puts its own task under review back to ready (another device's lapsed
    // claim still lapses).
    lapseClaims: async () => {
      await liveClaims.renewAll();
      return lapseClaims({
        store,
        clock,
        agentIds: (await store.agent.forOwner(human.id, { limit: 100 })).map((a) => a.id),
      });
    },
  });
  // The weekly model watch, its reminders and the memory consolidation are registered with the
  // other jobs, in the zone as it is now, by `refreshJobSchedules` (at compose, below, and before
  // every tick; W8i-ma-jobzone).
  // The command registry (spec Q): every change by chat, voice, the UI or the phone runs here.
  // session.start reports the scheduler's outcome; the undo of a start that only queued drops
  // the waiting request (ADR 0036), of a start still running stops that session only, and of
  // a start whose session ended is a no-op the loop refuses with the reason (RT-P5-2).
  // Phase E: a start from chat waits for its run as POST /sessions does (`START_WAIT_MS`).
  const { startUndoState, ...sessionPorts } = sessionCommandPorts({
    scheduler,
    // A Stop all said in chat or voice ("stop everything") freezes as the header's does: it
    // is written to the runtime's kill file, so the next start applies it again until the
    // person resumes (U-019; phase E: before, it held in this process only, and a restart
    // let sessions run again). Resume clears the file (the kill switch's `onResume`). As in
    // POST /kill, the file keeps the sessions it ended, so Continue where it stopped starts
    // them again after a restart too (later #60).
    kill: {
      stop: async (scope, reason, opts) => {
        const report = await kill.stop(scope, reason, opts);
        // S-10 (ADR 0118): Stop all drops every session kept to go on after its credential wait.
        if (opts?.by === "stop_all") await continuations.dropAll().catch(() => undefined);
        if (opts?.by === "stop_all") await cloudWork?.stopAll();
        if (opts?.by === "stop_all") {
          const sessions = kill.stoppedSessions();
          writeKillRequest(
            {
              scope,
              reason,
              requestedAt: clock.nowIso(),
              requestedBy: "daemon",
              ...(sessions.length ? { sessions } : {}),
            },
            dirs.runtime,
          );
        }
        return report;
      },
    },
    store,
    wait: { events, clock },
  });
  /** `CommandPorts.startBlocked`: why a Start now would do nothing, in the dialog's sentence. */
  const startBlockedNow = async (
    projectId: string,
    budgetUsdMicro: number,
    opts?: { evenStopped?: boolean },
  ): Promise<string | null> => {
    const evenStopped = opts?.evenStopped === true ? { evenStopped: true } : {};
    // The dialog's button, said in words for the chat.
    const nextOf = (b: StartCheckView["blocked"] | undefined) =>
      b?.kind === "stopped"
        ? ' Say "resume" to allow sessions again.'
        : b?.kind === "no_model"
          ? " Connect Claude in Settings."
          : b?.action?.label === "Open it"
            ? " Answer it in the Inbox."
            : b?.action?.label === "Review the plan"
              ? " Review it in the Inbox."
              : "";
    let passed: Awaited<ReturnType<StartGate["check"]>>;
    try {
      passed = await startGateNow().check(
        {
          agentId: agent.id,
          projectId,
          budgetUsdMicro,
        },
        evenStopped,
      );
    } catch (e) {
      if (e instanceof ForerunnerError && (e.code === "validation" || e.code === "claim_conflict"))
        return `${e.message}${nextOf((e.details as { blocked?: StartCheckView["blocked"] }).blocked)}`;
      throw e;
    }
    if (!passed.check) return null;
    // l4-cred-engine L4-creds-8: only a refused credential refuses chat's start (the gate
    // said it); a resting one keeps the dialog's Start ("Start at 15:40").
    const blocked = await startGateNow().blocked(passed.check, projectId, agent.id, {
      credentialWait: "refused",
      ...evenStopped,
    });
    if (!blocked) return null;
    return `${blocked.sentence}${nextOf(blocked)}`;
  };
  const commands = new CommandLoop({
    store,
    clock,
    startUndoState,
    // fixup-l4-starts-carried: the Undo of a start kept from chat is refused once that start ran
    // at the reset or was cancelled (before, it said "Undone" and dropped any later wait).
    keptStartWaits: (projectId, keptId) => keptStartWaits(store, projectId, keptId),
    ...(statusBoardWired ? { onChanged: (id) => statusBoard.tasksChanged(id) } : {}),
    // l4-selftasks-carried (L4f-left-1): every card that leaves the executor (a yes, a no, a Yes
    // refused because what it named changed, a lapse), whatever route answered it (chat, the
    // Inbox, Changes, a settings screen, the phone, an email), is told once: the Inbox count,
    // the project's status line, and the conversation it was read back in. That conversation's
    // own turn tells it when the card was answered there (no second event).
    onClosed: async (card) => {
      events.emit("inbox", {});
      if (card.projectId) events.emit("project", { id: card.projectId });
      // A chat or voice read-back's own conversation (Home's Talk may read back a card of a
      // project); any other card's project conversation, as before.
      const said = card.source === "chat" || card.source === "voice";
      const where =
        said && card.sessionId
          ? await conversationOfCard(store, card.sessionId, card.id).catch(() => undefined)
          : undefined;
      const shown = where === undefined ? card.projectId : where;
      const turns = conversation.turnsOf();
      if (!turns.inFlight(shown)) turns.touched(shown);
    },
    // l4-selftasks-chat (L4-selftasks-117): a confirmation that still lapses (a settings-screen or
    // email card; a chat read-back waits until it is answered) leaves one Update that says nothing
    // changed. The screens hear it through onClosed, which the executor tells after this
    // (fixup-l4-selftasks-carried: with the Update in the Inbox already, so they read it once;
    // before, this emitted inbox.changed a second time).
    onExpired: async (card) => {
      await store.message.send({
        from_agent_id: agent.id,
        to_human_id: card.humanId,
        project_id: card.projectId,
        type: "warning",
        body: lapsedCardUpdate(card.what, card.change),
        requires_ack: false,
        author_agent: agent.id,
      });
    },
    ports: {
      // The prices in force for an effect that quotes one (fast_mode, ADR 0057).
      pricingTable: () => pricingTable,
      ...sessionPorts,
      // session.pause is the graceful stop: the row reads `paused` at once and a session
      // running in this process ends at the next task boundary (the runner reads the pause
      // message between tasks); its undo withdraws the message (wiring/session-ports.ts).
      ...sessionPausePorts({ store, kill, agentId: agent.id, humanId: human.id }),
      // A pause, stop or cancel of a RUNNING task by chat or voice stops its run at once, as
      // the Tasks tab's route does (U-039); the session goes on with the rest. Whether a live
      // run or review was stopped is what a cancel's sentence says of its work (phase C).
      stopTask: (taskId, reason) => kill.stopTask(taskId, reason).stoppedRuns > 0,
      // What `stopTask` would stop: a cancel's read-back promises its work is removed only
      // when a run or review of it goes on here (L-7).
      liveWork: (taskId) => kill.hasTask(taskId),
      // Undo of the cancel of a task that ran (phase C): what the session took out of the
      // folder when the person cancelled it goes back in (`PrTaskExecutor.bringBack`).
      bringBackWork: async (taskId) => {
        const task = await store.task.mustGet(taskId);
        const back = await executor.bringBack(task);
        if (back.result === "stuck") return { said: FOLDER_BACK_LATER_WORDS };
        if (back.result === "restored" && back.kept)
          return { said: folderPartlyBackWords({ files: back.files, kept: back.kept }) };
        return back.result;
      },
      // budget-resume: the cancel of a paused task sets its work in progress aside (Undo and
      // Reopen bring it back); in the project's folder only while no later task built on it.
      setAsideWork: async (taskId) => executor.setAsideWork(await store.task.mustGet(taskId)),
      // fixup-w8h-github-work-rest (W8f-left-2): the Redo of a done task is recorded on the
      // status board, so no merged pull request for the same work holds it again (the runner,
      // the screens and the start check read the record).
      redone,
      // Mark done's check (`task.mark_done`): the runner's rule over the board's last good read,
      // as the row shows it (no GitHub call).
      doneElsewhere: async (taskId) => {
        const task = await store.task.mustGet(taskId);
        const tasks = await store.task.forProject(task.project_id, {}, { limit: 10_000 });
        const board = statusBoard.read(task.project_id);
        const why = heldByOthersWhy(tasks, board.lastRead?.announced ?? [], clock.now(), {
          readFailed: !!board.lastReadFailed,
          mine: (id) => statusBoard.announcerOf(task.project_id, id),
          merged: board.lastRead?.merged ?? [],
          redone: new Set(board.redone ?? []),
        }).get(task.id);
        if (why?.why !== "same_work_merged" || why.number === undefined) return null;
        const line = { ...why, number: why.number };
        return {
          reason: doneElsewhereReason(line),
          sentence: markedDoneLine(task.title, line),
          undone: markedDoneUndoLine(task.title, line),
        };
      },
      // session.resume ("resume", "allow sessions again", design §3.1): Stop all lifted, as
      // POST /kill/resume does (kill.json removed by `onResume`), the header told.
      allowSessions: () => {
        const wasStopped = kill.isFrozen({ agentId: agent.id });
        kill.resume();
        events.emit("session", { type: "kill.resumed", payload: {} });
        return { wasStopped };
      },
      // l4-chat-answers (L4-chat-103): chat's "summary" reads the last result as it holds now.
      resultNow: (projectId, since, text) =>
        // fixup-w8g-start-tail: a pull request the person's other computer kept opens there.
        resultAfterWait(store, projectId, since, text, { deviceId: claimHolder.deviceId }),
      // l4-starts-sessions (L4-money-204): a raised limit wakes its paused tasks at the write; the
      // change's sentence says how many and when they run.
      limitChanged: async (projectId) => {
        const woken = await wakeLimitWaits();
        const mine = projectId
          ? woken.prepared.filter((p) => p.projectId === projectId)
          : woken.prepared;
        const count = mine.reduce((n, p) => n + p.taskIds.length, 0);
        return wokenLine(count, mine.length === 1 ? mine[0]?.result : null);
      },
      // session.start refuses in words what the Start dialog refuses (design §3.6, §3.9).
      // w8-start-money (L4i-left-1): through the one start check, in POST /sessions' order (the
      // removed project, the refused credential, one wait per project, the month's cap, nothing
      // to run); then Stop all and a missing Claude connection, the dialog's own buttons.
      // fixup-w8-start-money: `evenStopped` for the phone's plan start, which lifts Stop all once
      // it passes (`CommandLoop.compose`'s `startLiftsStop`): every refusal but Stop all stands.
      startBlocked: startBlockedNow,
      cloud: {
        look: async (projectId, limitUsdMicro) => {
          const c = await cloudPort().check(projectId);
          const limit = limitUsdMicro ?? c.suggestedLimit.usdMicro;
          return {
            why: c.why ?? (await cloudPort().refusal(projectId, limit)),
            tasks: c.tasks.map((t) => t.title),
            leftOut: c.leftOut,
            limitUsdMicro: limit,
          };
        },
        start: (projectId, limitUsdMicro) => cloudPort().start(projectId, limitUsdMicro),
        stop: (projectId) => cloudPort().stop(projectId),
        live: async () => {
          const names = [];
          for (const id of cloudPort().liveProjects())
            names.push({ id, name: (await store.project.get(id))?.name ?? "a project" });
          return names;
        },
      },
      // d1109-starts-engine (S-9, S-10): a command that made a task ready prepares it and says
      // what happens next; chat's read-back previews it; a start while the person's session
      // waits to go on says when it does and starts nothing.
      prepareWork: async ({ projectId, taskIds, by }) =>
        (
          await prepareWorkPort({
            agentId: agent.id,
            projectId,
            taskIds,
            reason: "a task change made it ready",
            by,
          })
        )?.line ?? null,
      previewWork: ({ projectId, by, taskIds, afterWaits }) =>
        previewWork(preparedReadDeps, {
          agentId: agent.id,
          projectId,
          by,
          ...(taskIds ? { taskIds } : {}),
          ...(afterWaits ? { afterWaits } : {}),
        }),
      startWaits: (projectId) => continuations.waiting(projectId),
      // l4-starts-carried (L4a-left-5): chat's start during a rest is kept for the reset, as the
      // Start dialog's "Start at 15:40" keeps it, with its own read-back and an Undo.
      startKeptWhen: (projectId) => startKeptWhen(projectId),
      // fixup-l4-starts-carried: the start is kept with its own id, so its Undo drops that start
      // only (never the person's session waiting to go on, or a Start kept later) and is
      // refused once it ran or was cancelled (`CommandLoop`'s `keptStartWaits`).
      keepStart: async (projectId, budgetUsdMicro) => {
        if (!(await startKeptWhen(projectId))) return null;
        const keptId = newId(clock.now());
        const sentence = await continuations.keepStart(projectId, agent.id, {
          ...(budgetUsdMicro > 0 ? { budgetUsdMicro } : {}),
          id: keptId,
        });
        return sentence ? { sentence, keptId } : null;
      },
      cancelKeptStart: async (projectId, keptId) => {
        const dropped = await dropKeptStart(store, projectId, { id: keptId });
        if (dropped) events.emit("project", { id: projectId });
        return dropped;
      },
      // D4 (d1109-oversize-start): the chat's start reads back the Start dialog's warning when
      // the session would take a task larger than its work budget; it never refuses it.
      // w8i-carried-minor (W8i-tc-estlag): from the estimates the Start dialog reads.
      // sk-carried-nc (W8j-rvpw-floorpaths, never cut: money): the Start dialog's own check
      // (`startCheckNow`: its pricing and its figures), so both say the same work budget.
      // U-112: read back after the start, which never waited for GitHub's skills read.
      startWarning: async (projectId, budgetUsdMicro) =>
        oversizedWarning(await startCheckNow(projectId, budgetUsdMicro, { skillsWaitMs: 0 })),
      // An answer by chat, voice, the palette or the phone applies at once, as the inbox
      // route's does (an approved plan starts its follow-up, ADR 0053). The answer stands
      // when the sync fails: the next sync (an answer, the poll, a restart) applies it.
      requestAnswered: async (requestId) => {
        if (schemaSync.paused) return;
        try {
          await syncApprovals();
        } catch (e) {
          logger.warn("answer not applied yet", { requestId, error: errorMessage(e) });
        }
      },
      // U-034: the answer routes' check, so a word a structured card cannot act on is refused
      // in chat and voice too, with the card's options, and the card stays open.
      checkAnswer: (request, answer) => assertAnswerAccepted(request, answer),
      // Phase E: a card answered in chat or voice is read back in the Inbox's own words (its
      // title, the option and what it does) and its Done line is the reply once it is applied.
      cardWords: async (request) => {
        // S-9: the options say what pressing them does now, as the Inbox says it.
        const [view] = await requestViews(store, [request], preparedContext);
        return view
          ? {
              title: view.title ?? request.why,
              choices: (view.choices ?? []).map((c) => ({
                label: c.label,
                explain: c.explain,
                input: c.input ?? null,
              })),
              outcome: view.outcome ?? null,
            }
          : null;
      },
      // project.create by chat, voice or the palette (spec G.5, ADR 0058): the standard doc
      // set the dashboard's create scaffolds, in the background so the reply does not wait
      // for a clone; the outcome lands on the row (`summary_cache.docs`) as it does there.
      projectCreated: async (projectId) => {
        const project = await store.project.get(projectId);
        if (project) void scaffoldProjectDocs({ docs }, project);
        await folderGitHub.linked(projectId);
      },
      // w8-shared-repo (W8b-left-24): the status issue switch (Settings, chat, its Undo) brings
      // the guide's status fact up to date at once, the call the board's state change makes
      // (`onStateChange`), in the background so the press does not wait for a push; the board's
      // next write then finds the guide current (one docs pull request, never two).
      statusIssueChanged: async (projectId) => {
        const p = (async () => {
          const project = await store.project.get(projectId);
          if (!project) return;
          // sk-carried-nc (W8j-fxpw-docslag): a guide that went to a docs pull request is counted.
          if ((await docs.refreshGuide(project)).changed) await recountDocs(projectId);
        })().catch((e: unknown) =>
          logger.warn("repository guide not refreshed", { projectId, error: errorMessage(e) }),
        );
        guideRefreshes.add(p);
        void p.finally(() => guideRefreshes.delete(p));
      },
      // d1109-onerepo-link (ADR 0117): project.create by chat, voice or the palette is refused on
      // a link another project uses, before its read-back; the answer says how to work on it
      // together. w8-together (W8-join-4): `together: true` reads the repository's project from
      // GitHub for its read-back and again at the yes, and makes it as the dialog does.
      repositoryUse: {
        check: (repos) => chatLinkCheck(repositoryUse, repos),
        together: async (repos) => ({
          name: (await chatTogetherOffer(repositoryUse, repos)).name,
        }),
        createTogether: async (input): Promise<ProjectRow> => {
          const offer = await chatTogetherOffer(repositoryUse, input.repos);
          // The command makes it the active project itself (`switch`), as with any creation.
          return createProjectRecord(
            {
              store,
              clock,
              human: { id: human.id },
              agent: { id: agent.id },
              events,
              docs,
              repositoryUse,
              folderGitHub,
            },
            {
              name: input.name,
              goal: input.goal,
              repos: input.repos,
              together: { project: offer.id },
            },
          );
        },
      },
      // OR-07: repo.take_over reads GitHub at the press; its marker goes in this project's docs
      // pull request (the scaffold run again replaces exactly the taken-over marker).
      repositoryTakeOver: {
        check: (projectId) => repositoryUse.takeOverFacts(projectId),
        writeMarker: async (projectId) => {
          if (syncedRepositoryOf(await store.project.mustGet(projectId))) {
            folderGitHub.soon(projectId);
            return { prUrl: null };
          }
          try {
            const out = await docs.scaffoldProject(await store.project.mustGet(projectId));
            // L4-github-102: the take-over landed only when a docs pull request of this project
            // carries its marker; none opened (another project's open scaffold pull request, no
            // branch of its own) or the marker left as another's is said as not opened.
            if (!docsPullRequestNamesProject(out))
              return { prUrl: out.prUrl ?? null, failed: true };
            return { prUrl: out.prUrl ?? null };
          } catch {
            // C2-left-11: said in the take-over's sentence, not swallowed (the scaffold records
            // the error on the project).
            return { prUrl: null, failed: true };
          }
        },
        undoBlocked: (projectId, since, prUrl) =>
          repositoryUse.takeOverUndoBlocked(projectId, since, prUrl),
      },
      // d1109-onerepo-join (ADR 0117 amended): project.join asks what holds a join now, in the
      // dialog's words (`join-preview.ts`), before anything moves.
      projectJoin: {
        refusal: async (keepId, closeIds) => {
          const keep = await store.project.mustGet(keepId);
          const close = [];
          for (const id of closeIds) close.push(await store.project.mustGet(id));
          return joinRefusal(joinDeps, { keep, close });
        },
        // w8-together (OJ-11, W8-join-1, -2): Work together for a project already here.
        together: {
          refusal: async (projectId) =>
            togetherJoinRefusal(joinDeps, await store.project.mustGet(projectId)),
          facts: (projectId) => repositoryUse.togetherJoinFacts(projectId),
          closeOldStatus: async (project) =>
            (await statusBoard.closeOwnStatusPullRequest(project)).closed,
        },
      },
      // memory.record (spec O.2, ADR 0061): a lesson stated in chat or voice goes into the
      // principal's private memory through the same loop the sessions use.
      memory: memoryCommandPort(memory),
      // specialist.propose (spec C.5, ADR 0071): the PM's proposal, by the model path's tool
      // or the palette, goes through the approval gate above: the file under proposed/ (never
      // runnable) and the human's blocking request; approve runs the eval set, a pass promotes.
      specialists: specialistCommandPort({ approvals: specialistApprovals, registryDir }),
      // summary.speak (spec A.6): the speaker over the registry's TTS; without a usable
      // provider the command answers with the text instead (the reason comes back here).
      speak: async (req) => {
        // Nothing would play it: the command answers with the text instead of a silent "aloud".
        if (speechPlayers.count() <= 0) return { spoken: false, reason: VOICE_NO_PLAYER };
        try {
          const u = await speaker().say({
            text: req.text,
            subject: { kind: "project", id: req.projectId, name: req.projectName },
            source: req.source,
          });
          return { spoken: true, id: u.id };
        } catch (e) {
          return { spoken: false, reason: errorMessage(e) };
        }
      },
      // model.settings.set (spec D.4, ADR 0072): the runnable specialists and what the
      // provider in use accepts, read per command (a temperature is refused where it would
      // never be sent).
      modelSettings: {
        specialists: () => registry.runnableSpecialists().map((d) => d.name),
        maxEffort: (name) => registry.specialists.get(name)?.max_effort,
        // l4-selftasks-carried (L4-other-1 D-6): chat's read-back of a task for it says so.
        writesNoFile: (name) => {
          const d =
            registry.specialists.get(name) ??
            registry.specialists.get(canonicalSpecialistName(name));
          return d ? writesNoFile(d.allowed_tools ?? []) : false;
        },
        capabilities: () =>
          provider ? providerCapabilities(provider) : { ...DEFAULT_PROVIDER_CAPABILITIES },
      },
      // email.mode.set goes through the capability's settings store (ADR 0081): a change to
      // off turns email commands off there, with its audit row and the owner's notification
      // (the `onCommandsSwitchedOff` listener above); its undo turns them back on.
      emailMode: async ({ agentId, mode, authorHuman, restoreCommands }) => {
        const before = await emailPorts.settings.get(agentId);
        const next = await emailPorts.settings.update(
          agentId,
          { settings: { mode }, ...(restoreCommands ? { commands: { enabled: true } } : {}) },
          { authorHuman },
        );
        return { commandsSwitchedOff: before.commands.enabled && !next.commands.enabled };
      },
      // repo.create (U-037, ADR 0097): the project page's button, Chat ("create a repository")
      // and the agent's proposal create the repository through the git host.
      repos: repoCreator,
      // ADR 0135: repo.link and repo.unlink.
      folderGitHub: {
        check: async (projectId, repository) => {
          const project = await store.project.mustGet(projectId);
          const said = `"${project.name}"`;
          if (!linkedFolderOf(project))
            throw new ForerunnerError(
              "validation",
              `${said} does not work in a folder of yours, so there is nothing to keep in step with a repository.`,
            );
          if (project.repos.length > 1)
            throw new ForerunnerError(
              "validation",
              `The folder of ${said} is already kept in step with ${project.repos[1]}.`,
            );
          const link = typedLink(repository);
          const ref = repositoryOfLink(link);
          if (!ref)
            throw new ForerunnerError(
              "validation",
              `"${repository}" is not a GitHub repository. Write it as owner/name.`,
            );
          await repositoryUse.check([link], { except: projectId });
          return { link, fullName: `${ref.owner}/${ref.name}` };
        },
        usedBy: (projectId, link) => repositoryUse.usedBy(projectId, link),
        linked: async (projectId) => {
          events.emit("project", { id: projectId });
          await folderGitHub.linked(projectId);
        },
        unlinked: async (projectId) => {
          await folderGitHub.unlinked(projectId);
          events.emit("project", { id: projectId });
        },
      },
    },
  });
  repoProposals = new RepoProposals({
    store,
    clock,
    creator: repoCreator,
    commands,
    // w8j-carried-rest (W8j-rvquit-heldwrites): Quit waits for the repository an answer creates.
    whileCreating: (work) => finishing.around("repo", work),
    humanId: human.id,
    agentId: agent.id,
    isCodeWork,
  });
  const mirrorSchedules = new Set<string>();
  const refreshMirrorSchedules = async (): Promise<string[]> => {
    const projects = await store.project.list({}, { limit: 1000 });
    const wanted = new Set(projects.filter((p) => mirrorSettingsOf(p)).map((p) => p.id));
    for (const id of [...mirrorSchedules]) {
      if (wanted.has(id)) continue;
      scheduler.remove(`mirror:${id}`);
      mirrorSchedules.delete(id);
    }
    for (const id of wanted) {
      if (mirrorSchedules.has(id)) continue;
      scheduleMirror(scheduler, { projectId: id });
      mirrorSchedules.add(id);
    }
    return [...mirrorSchedules];
  };
  const syncSpecialistApprovals = async (): Promise<SpecialistSyncResult> => {
    const out = await specialistApprovals.syncAnswers({ background: true });
    await specialistApprovals.fileMissing().catch((e: unknown) => {
      logger.warn("specialist proposals not filed", { error: errorMessage(e) });
    });
    return out;
  };
  // One sync at a time: the answer route, the command registry's request.answer, the poll and
  // the compose-time call each read the answered requests and then act, so two that overlap
  // would both find the same answer unapplied (the plan mark is conditional as well).
  let syncChain: Promise<unknown> = Promise.resolve();
  const syncApprovals = () => {
    // fixup-w8j-quit-wait (W8i-cm-quitwait, the review's blocking finding): Quit lets a sync
    // under way, or one waiting its turn, finish before the daemon ends (`finishing.holding`:
    // from the call, so no gap between two syncs ends it); what it does with GitHub counts as a
    // sync while it runs (`syncingWithGitHub` below), so `/health` says so. Before, `/shutdown`
    // asked the process to end 100 ms after its answer while this still ran, and its take-out
    // was cut.
    const run = finishing.holding(() => syncChain.then(() => syncApprovalsOnce()));
    syncChain = run.catch(() => undefined);
    return run;
  };
  /**
   * fixup-w8j-quit-wait: the approvals sync's own GitHub work that Quit waits for and names "a
   * sync with GitHub" (`FINISHING_LINE.sync`): a Take this work out answered in the Inbox, and
   * one a crash or Quit now cut short (`finishTakeOuts`, at the next start's sync, which is what
   * `QUIT_NOW_LINE.sync` says).
   */
  const syncingWithGitHub = <T>(work: () => Promise<T>): Promise<T> =>
    finishing.around("sync", work);
  /** Resolves once no sync runs or waits its turn (close waits for it; never rejects). */
  const syncSettled = async () => {
    let seen: Promise<unknown>;
    do {
      seen = syncChain;
      await seen;
    } while (seen !== syncChain);
  };
  /** The person's answer to a suggestion card, as a command turn (the Inbox's own source). */
  const proposalTurn = (projectId: string | null) => ({
    humanId: human.id,
    agentId: principal.id,
    activeProjectId: projectId,
    sessionId: "",
    source: "ui" as const,
    wordsUsed: "Make these changes",
  });
  const syncApprovalsOnce = async () => {
    await schemaSync.assertCanSync("approvals.sync");
    // S-2: an answer prepares the work it made runnable (`prepare`); only the person's own
    // starts on a card (Continue on a budget card) use the scheduler (`start`).
    const resumeStart =
      opts.startServices !== false
        ? {
            // w8-start-money: Continue on a budget card passes the one start check.
            start: (req: StartRequest) => personStart(req),
            prepare: (req: PrepareRequest) => prepareWorkPort(req),
          }
        : {};
    const acceptedVersion = (task: TaskRow) => merge.acceptedVersion(task, agent.id);
    const out = {
      // A change card from Chat, voice, the palette or the phone answered in the Inbox (U-029):
      // yes runs the change, no cancels it, on every install (the remote watcher, only built
      // on a shared state, drains the same path). A high-risk card is confirmed as this PC's
      // desktop row; an approval the executor refuses is told to the human.
      cards: await syncAnsweredCards({
        store,
        commands,
        humanId: human.id,
        deviceId: remoteDevice?.id ?? null,
        onRefused: async (card, r, seen) => {
          // w8i-words-nc (W8e-left-67, design section 5 rule 10): the card's answered line says
          // its Yes was not applied; this Update only when that could not be recorded on it.
          if (seen.recorded) return;
          await store.message.send({
            from_agent_id: agent.id,
            to_human_id: human.id,
            project_id:
              typeof card.cardJson.projectId === "string" ? card.cardJson.projectId : null,
            type: "warning",
            // W14-4 (polish-words): the card as the Inbox showed it, never "the change card".
            body: changeNotAppliedWords(card.cardJson, r.reason ?? ""),
            requires_ack: false,
            author_agent: agent.id,
          });
        },
      }),
      // d1109-cred-engine CE-7 (ADR 0120): Use API key grants this stop and lets the waiting
      // work go on (a running session takes its waiting tasks back; the person's session that
      // ended to wait goes on now as their start); Wait moves nothing.
      credentialAsks: await syncAskAnswers({
        store,
        clock,
        humanId: human.id,
        currentStop: (sourceId) => taskBilling.currentStopOf(sourceId),
        onGrant: async (_sourceId, projectIds, apply) => {
          let goesOn = false;
          for (const projectId of projectIds) {
            // L4-creds-11: an apply of this yes that Forerunner's close cut off already started
            // the person's session (one began since the apply did): the kept start it went on
            // from is dropped, and nothing starts twice.
            if (apply?.again) {
              const began = (await store.session.forProject(projectId, { limit: 20 })).some(
                (s) => s.created_at >= apply.since && !isIntakeSession(s),
              );
              if (began) {
                await dropKeptStart(store, projectId);
                goesOn = true;
                continue;
              }
            }
            const handle = liveSessions.forProject(projectId);
            if (handle) {
              // l4-cred-screens (L4-creds-15, C5L-6): only the tasks that waited for this stop
              // inside the running session; other ready work joins only if it fits (option C).
              handle.readmit(await waitedForCredential(store, projectId));
              goesOn = true;
              continue;
            }
            // The person's session that ended to wait goes on now, and so does a Start they
            // pressed during the stop (kept for its end, "Start at 15:40"): either is the
            // person's own session waiting for this stop (d1109-cred-engine fix-up; before, a
            // kept Start was left for the wake, which started it seconds later while the Done
            // line said the work runs at the next Start).
            const kept =
              (await keptContinuationOf(store, projectId)) ?? (await keptStartOf(store, projectId));
            if (!kept) continue;
            // w8-start-money: the resume after a credential came back passes the money refusals.
            // fixup-w8-start-money: a refused one is left out, as a kept start firing at its
            // reset is (the card's line then says the waiting work runs at the next Start, which
            // holds: nothing goes on by itself at the reset either).
            // fixup-w8f-start-money (rule 8 sibling of W8e-left-9): its project's line and Next
            // say it did not start and why, as the wake's own refusal does.
            if (await missKeptStart(projectId, kept.entry.agentId, kept.kept, "credential back"))
              continue;
            const start = await scheduler.requestStart({
              agentId: kept.entry.agentId,
              projectId,
              trigger: "manual",
              by: "person",
              ...(kept.kept.continues ? { continues: kept.kept.continues } : {}),
              ...(kept.kept.budgetUsdMicro ? { budgetUsdMicro: kept.kept.budgetUsdMicro } : {}),
              // A kept Start's note, as the person gave it to the Start dialog (quoted as data).
              ...(kept.kept.note ? { note: kept.kept.note } : {}),
              reason: "your yes: your API key does the work until your subscription can again",
            });
            if (start.result === "started" || start.result === "queued") {
              await dropKeptStart(store, projectId);
              goesOn = true;
            }
          }
          return goesOn;
        },
      }),
      extensions: await extensions.syncApprovals({ humanId: human.id }),
      modelWatch: await modelWatch.syncPendingAnswers(),
      memory: await memory.syncApprovals(),
      memoryOffers: await memory.syncOffers(),
      // Answering resumes work (design §3.8): Try again and Mark done anyway start a session
      // of the project when a task of it can run (only while the services run, as the plans).
      findings: await syncBlockedByFindings({
        store,
        clock,
        humanId: human.id,
        agentId: agent.id,
        acceptedVersion,
        ...resumeStart,
      }),
      // A critic review that failed (U-045): each option of its card does what it says.
      reviewFailed: await syncReviewFailedAnswers({
        store,
        clock,
        humanId: human.id,
        agentId: agent.id,
        acceptedVersion,
        ...resumeStart,
      }),
      signoffs: await syncSignoffAnswers({
        store,
        clock,
        humanId: human.id,
        agentId: agent.id,
        acceptedVersion,
        ...resumeStart,
      }),
      // A task stopped at its own budget (live walk 2, B2): Raise the budget raises it and a
      // session tries again; Cancel task cancels it.
      budgetStops: await syncBudgetStopAnswers({
        store,
        clock,
        humanId: human.id,
        agentId: agent.id,
        ...resumeStart,
        // budget-resume: Cancel task sets the work in progress aside (Reopen brings it back).
        setAside: (task) => executor.setAsideWork(task),
      }),
      // A task a run left waiting without asking anything (live walk 4): Try again starts a
      // session that tries again; Cancel task cancels it.
      cannotRun: await syncCannotRunAnswers({
        store,
        clock,
        humanId: human.id,
        agentId: agent.id,
        ...resumeStart,
      }),
      // A rebase conflict and a reviewed PR left open (U-028): each option does what it says;
      // a rebuild's card merges through the merge step or redoes the task (R-rebuildcard).
      pullRequests: await syncPrAnswers({
        store,
        clock,
        humanId: human.id,
        agentId: agent.id,
        // w8j-carried-rest (W8j-rvquit-heldwrites): the Inbox's Merge is waited for by Quit as
        // the app's Merge is (its approval is on the records: the next start finishes a cut one).
        merge: {
          approveInOrder: (chain, humanId) => merge.approveInOrder(chain, humanId),
          mergeApproved: (records, humanId) =>
            finishing.around("merge", () => merge.mergeApproved(records, humanId)),
        },
        // L4-github-112: a merged-through card's Take this work out, as the Tasks row's button.
        // fixup-w8j-quit-wait: its push and pull request are a sync with GitHub Quit waits for.
        takeOut: { takeOut: (taskId) => syncingWithGitHub(() => takeOut.takeOut(taskId)) },
        // w8i-redo-minor-a: a rebuild card's Redo is recorded as the Tasks row's Redo is.
        redone,
        since: prAnswersSince,
        ...resumeStart,
      }),
      // A session review that needed the human (U-033): acknowledge, or correct the summary.
      // w8i-redo-minor-b (W8i-ma-reviewusd): its correction says money.
      sessionReviews: await syncSessionReviewAnswers({
        store,
        clock,
        humanId: human.id,
      }),
      // An approved session plan (spec J.6, J.7; ADR 0053) becomes a "message" start bound to
      // that plan; the scheduler keeps one session per agent. A CLI one-shot
      // (`startServices: false`) is no place to start a session from: the daemon does it.
      plans:
        opts.startServices !== false
          ? await syncPlanApprovals({
              store,
              clock,
              humanId: human.id,
              agentId: agent.id,
              // w8-start-money: the plan-approval sync passes the money refusals first.
              start: (req) => quietStart(req, "plan approval"),
            })
          : { started: 0, rejected: 0, skipped: 0 },
      // A hooks approval answered after its session ended (ADR 0088): the task goes back to
      // `ready` and one "message" start of the project consumes the answer; a refusal is
      // consumed with nothing run. The same one-shot rule as the plans above.
      late:
        opts.startServices !== false
          ? await syncLateApprovals({
              store,
              clock,
              humanId: human.id,
              agentId: agent.id,
              // S-2 (ADR 0118 amending 0088): a late approval prepares its task.
              prepare: (req) => prepareWorkPort(req),
            })
          : { started: 0, refused: 0, skipped: 0 },
      intake: await intake.syncAnswers(),
      // U-022 (ADR 0095), after the intake so an approved plan's person tasks are asked at
      // once: their questions are filed, and answers are written to the decision doc in the
      // project's workspace; a task paused by a specialist's questions goes on in a session
      // of its project (only while the services run, as the plans above).
      personQuestions: await syncPersonQuestions({
        store,
        clock,
        humanId: human.id,
        agentId: agent.id,
        // The record of a folder the person linked stays in the app, as a repository's does.
        workspaceDir: (projectId) => intake.workspaceDir(projectId),
        ...(opts.startServices !== false
          ? { prepare: (req: PrepareRequest) => prepareWorkPort(req) }
          : {}),
      }),
      // Proposed specialists (ADR 0071): the daemon claims an approved proposal's answer here
      // and runs its eval set (minutes, real spend) in the background, recovers evaluations
      // that ended without a result, and files requests for proposals that reached disk
      // without one. A one-shot (`startServices: false`: every `fr` command, the cloud runner)
      // leaves inbox answers to the daemon, as it does plan approvals; `fr specialists
      // approve` applies its own request.
      specialists:
        opts.startServices !== false
          ? await syncSpecialistApprovals()
          : { promoted: 0, failed: 0, rejected: 0, skipped: 0, running: 0 },
      // A repository proposal answered in the Inbox (U-037): created through `repo.create`
      // with the answer as the confirmation, or "Not now" remembered on the project.
      repos: repoProposals ? await repoProposals.sync() : { created: 0, declined: 0, failed: 0 },
      // d1109-selftasks-run (ADR 0119): the agent's suggested task changes answered in the Inbox:
      // "Make these changes" as one change of the person's with one Undo; nothing starts.
      taskProposals: await syncTaskProposals({
        store,
        clock,
        humanId: human.id,
        check: async (calls) => {
          try {
            await commands.executor.planCompose(
              calls as CommandCall[],
              await commands.contextFor(proposalTurn(null)),
            );
            return null;
          } catch (e) {
            return errorMessage(e);
          }
        },
        apply: async (calls, ctx) => {
          const base = await commands.contextFor(proposalTurn(ctx.projectId));
          const { prepareWork: _p, previewWork: _v, ...ports } = base.ports;
          const r = await commands.executor.compose(
            calls as CommandCall[],
            { ...base, ports },
            { confirmation: { kind: "tap", by: { kind: "human", id: human.id } } },
          );
          return r.status === "done" || r.status === "partial"
            ? { changeLogId: r.changeLogId }
            : { refused: r.status === "refused" ? r.reason : "it was not made" };
        },
        // The approved tasks are the person's preparation: they join the running session by the
        // admit rule (added to what it may run); with none running they wait for the next Start.
        admit: async (projectId, taskIds) => {
          const handle = liveSessions.forProject(projectId);
          if (!handle) return false;
          await handle.admit(taskIds, "person");
          return true;
        },
      }),
      // A project's Docker card answered with Cancel task (design §3.8): the task is cancelled.
      sandbox: await sandbox.syncAnswers(),
      // ADR 0135: what the person said about their folder and GitHub.
      inStep: await folderGitHub.syncAnswers(),
    };
    // A mirror run waiting on its approval re-reads the request now, not at the next poll.
    mirrorApprovals.wake();
    return out;
  };
  // d1109-chat-depth: the chat turns in flight, from this daemon's start (a person's line older
  // than it without a reply was cut off by a restart: "Forerunner closed before answering this.").
  const chatTurns = new ChatTurns(clock.nowIso());
  // ADR 0129: an agent read the person's message or answered it: the conversations show it now.
  // A session that ended: the conversation it was started from says what came of it.
  events.on("session", (e: SessionBusEvent) => {
    if (
      e.type !== "task.answered" &&
      e.type !== "session.ended" &&
      !(e.type === "task.notes" && e.payload?.live === true)
    )
      return;
    const { title, text } = e.payload ?? {};
    const arrived =
      e.type === "task.answered" && typeof title === "string" && typeof text === "string"
        ? { from: "agent" as const, title, text: arrivedText(text) }
        : undefined;
    chatTurns.touched(e.projectId ?? null, arrived);
    if (e.projectId) chatTurns.touched(null);
  });
  // U-047: Chat exists without a model too. The commands its parser understands ("add a task:
  // …", "make this a task", "skip the … task", "switch to …") need no model and run (a session
  // start says Claude is not connected, `startBlocked`); a line
  // only the model can answer is told the key is missing and where the setup assistant is.
  const conversation = new ConversationAgent({
    inStep: (project) => folderGitHub.view(project),
    cloud: async (project) => cloudFacts(await cloudPort().view(project.id)),
    cloudShort: async (projectId) => {
      const v = await cloudPort().view(projectId);
      return v?.live ? `${v.short} (${v.money} on the API key)` : null;
    },
    store,
    clock,
    tokens,
    kill,
    provider,
    // The text_chat rung in force (haiku by default); the tables follow an adopt.
    pricing: provider
      ? livePricing(provider, () =>
          rungModelFor(provider, modelConfig.get().modeDefaults.text_chat.tier),
        )
      : { estimate: () => 0, cost: () => 0 },
    // A turn is priced as the model it calls: the principal's chat rung may differ (D.4).
    ...(provider ? { pricingFor: (model: string) => livePricing(provider, () => model) } : {}),
    billingSourceId,
    hooksDriver: driver,
    // skills-agents (SK-30, ADR 0124 amendment 2026-12-05): the skills on for chat in the turn's
    // project (outside any project: those used in all projects), from the one resolver; the
    // turn's token holds them and use_skill reads them on both billing paths (chat's own loop).
    ...(tools.get(USE_SKILL_TOOL)
      ? {
          skills: {
            forChat: async (projectId: string | null) =>
              resolveRunSkills(
                await skillCatalog
                  .forProject(projectId)
                  .catch(() => (projectId ? skillCatalog.last(projectId) : [])),
                { projectId, agent: AGENT_CHAT, agentLabel: "the chat", declared: null },
              ).skills,
            tool: tools.get(USE_SKILL_TOOL) as ToolSpec,
            book: skillBook,
          },
        }
      : {}),
    startSession: (req) => scheduler.request(req),
    prompt: registry.principals.get("conversation-agent")?.prompt,
    maxEffort: registry.principals.get("conversation-agent")?.max_effort,
    modelConfig: () => modelConfig.get(),
    commands,
    // Spec J.1, O.2 (ADR 0061): the principal's lessons and the project's doc sections
    // for the question, each under its token budget, in the volatile context.
    memory,
    // w8-status-read (W8-read-8): recall's status kind reads the status issue and what was merged.
    ...(statusBoardWired
      ? {
          githubStatus: async (projectId: string) => {
            const project = await store.project.get(projectId);
            return project ? (await statusBoard.readBoard(project)).read : null;
          },
        }
      : {}),
    docsDirs: async (projectId) => {
      const project = await store.project.get(projectId);
      return project ? docs.docsDirsFor(project) : [];
    },
    // w8h-own-devices-rest (W8g-od2-sessionpage): chat says where another device's session runs.
    sessionDevice: () => claimHolder.deviceId,
    pcDevice: () => remoteDevice?.id ?? null,
    startPreview: async (projectId) => {
      if (busyHere(scheduler.activeStart(agent.id), projectId)) return null;
      const project = await store.project.get(projectId);
      if (!project || (await intake.status(projectId)).state === "drafting") return null;
      const blocked = await startBlockedNow(projectId, sessionCapNow(project.settings));
      if (blocked) return { blocked };
      return { check: await startCheckNow(projectId, undefined, { skillsWaitMs: 0 }) };
    },
    runLimit: (name) => {
      const d = registry.specialists.get(name);
      return d?.runnable ? Math.round(d.max_budget_usd * 1_000_000) : undefined;
    },
    // w8i-words-nc (W8h-st2-grouped): chat reads gone kept work as the screens do.
    keptWorkSweep: (projectId) => forgetGoneKeptWork(projectId),
    // U-105 (F15): the docs pull requests the header counts and the merges as it is done with
    // the app's Merge (no merge record keeps those), from what the Overview's listing kept.
    docsPullRequests: (projectId) => pullRequests.docsFacts(projectId),
    // L-17: which done tasks' pull requests are still open on the host, asked only when the
    // chat's files_list is called (d1109-chat-guard: no turn waits on GitHub; the facts read the
    // app's merge records).
    openPullRequests: async (projectId) => {
      const project = await store.project.get(projectId);
      const ref = repositoryOfLink(project?.repos[0]);
      if (!ref) return null;
      try {
        return (await gitHost.listPullRequests(ref, { state: "open" })).map((p) => p.htmlUrl);
      } catch (e) {
        // live-early fixup 2 (W8j-stf-sourcewords): GitHub's rate limit goes on to files_list,
        // which says it is GitHub's limit and when it lifts.
        if (githubLimitOf(e)) throw e;
        return null;
      }
    },
    // Design §3.9: the chat sees each task's status in the person's words ("Waiting for
    // Docker" needs the sandbox's state) and the money in dollars.
    sandboxReady: () => {
      try {
        const r = sandbox.readiness.current();
        return r ? r.state === "ready" : null;
      } catch {
        return null;
      }
    },
    // Design §3.3, §3.9: the plan from the brief drafted, waiting, failed (and why), rejected;
    // the live run of 2026-11-01 answered "no tasks yet… I can add tasks" after a failure.
    intakeStatus: (projectId) => intake.status(projectId),
    // d1109-chat-depth (C3, ADR 0114): the turns in flight (the conversation's answering line,
    // Stop, conversation.changed), the outer room a longer pass may take (the month cap and the
    // project's budget as the caps checker reads them per call; the one that binds names the cap
    // line), and the credential chat would use now (the first-credential rule; d1109-cred-engine
    // answers it from the policy in C5).
    turns: chatTurns,
    // d1109-selftasks-chat (ADR 0119): "fix the tasks" runs the session's own task check.
    ...(taskCheckDeps ? { taskCheck: taskCheckDeps } : {}),
    chatRoom: async (scope) => {
      const who = await store.human.get(scope.humanId);
      const project = scope.projectId ? await store.project.get(scope.projectId) : undefined;
      // W8i-chf-anchor: the dollar figure the person set.
      const month = who?.monthly_cap_usd_micro ?? 0;
      const budget = project?.budget_usd_micro ?? 0;
      const roomOf = (caps: { monthUsdMicro: number; projectUsdMicro?: number }) =>
        checker.room(
          { humanId: scope.humanId, ...(scope.projectId ? { projectId: scope.projectId } : {}) },
          {
            phase: "work",
            caps: { ...caps, sessionUsdMicro: Number.MAX_SAFE_INTEGER },
          },
        );
      const monthRoom = month > 0 ? await roomOf({ monthUsdMicro: month }) : undefined;
      const projectRoom =
        budget > 0
          ? await roomOf({ monthUsdMicro: Number.MAX_SAFE_INTEGER, projectUsdMicro: budget })
          : undefined;
      // l4-cred-engine L4-creds-6 (C3-left-6): while chat answers on the subscription, the share
      // of the plan Forerunner may use bounds a longer answer too (its API-price figures against
      // what is left of the allowance's share), so the plan's cap line and ask line can show.
      const planRoom = await (async () => {
        if (!routed) return undefined;
        const model = rungModelFor(routed, modelConfig.get().modeDefaults.text_chat.tier);
        const now = await routed.peek(model).catch(() => null);
        if (now?.kind !== "subscription") return undefined;
        const usage = await planUsageOf(store, clock, now);
        if (!usage.allowanceUsdMicro) return undefined;
        return Math.max(0, Math.floor((usage.cap - (usage.share ?? 0)) * usage.allowanceUsdMicro));
      })().catch(() => undefined);
      const rooms = [
        ...(monthRoom !== undefined ? [{ usdMicro: monthRoom, level: "month" as const }] : []),
        ...(projectRoom !== undefined
          ? [{ usdMicro: projectRoom, level: "project" as const }]
          : []),
        ...(planRoom !== undefined ? [{ usdMicro: planRoom, level: "plan" as const }] : []),
      ];
      if (!rooms.length) return null;
      // The cap that binds: the smallest room (the month's on a tie, as before).
      return rooms.reduce((a, b) => (b.usdMicro < a.usdMicro ? b : a));
    },
    ...(routed
      ? {
          // d1109-cred-engine CE-9 (ADR 0120): chat follows the person's credential policy too.
          credentialHold: async ({
            oneOff,
            projectId,
          }: {
            oneOff: boolean;
            projectId?: string | null;
          }) => {
            const model = rungModelFor(routed, modelConfig.get().modeDefaults.text_chat.tier);
            // L4-creds-3: the person's time zone and monthly cap are read now, never the ones
            // the daemon was composed with (a zone changed in Settings applies at once).
            const person = (await store.human.get(human.id).catch(() => undefined)) ?? human;
            const untilOf = (until: string | null) =>
              until ? clockTime(until, person.timezone, clock.now()) : null;
            const held = await routed.holdNow(model);
            if (held) {
              // The person's press: this one question answers on the credential that serves.
              if (oneOff && held.switchTo)
                return {
                  held: false,
                  wait: held.wait,
                  untilText: untilOf(held.wait.until),
                  answersOn: held.switchTo.kind,
                };
              // The one-off is offered only when another credential serves now and the month
              // cap has room for one quick answer (its worst case at the day's prices).
              let offer: { kind: BillingSource["kind"]; estimateUsdMicro: number } | null = null;
              if (held.switchTo) {
                const estimate = pricingFor(model, pricingTable).estimate(
                  ONE_OFF_CHAT_INPUT_TOKENS,
                  ONE_OFF_CHAT_OUTPUT_TOKENS,
                );
                const cap = person.monthly_cap_usd_micro;
                const room =
                  cap > 0
                    ? await checker.room(
                        { humanId: human.id },
                        {
                          phase: "work",
                          caps: { monthUsdMicro: cap, sessionUsdMicro: Number.MAX_SAFE_INTEGER },
                        },
                      )
                    : Number.MAX_SAFE_INTEGER;
                if ((room ?? Number.MAX_SAFE_INTEGER) >= estimate)
                  offer = { kind: held.switchTo.kind, estimateUsdMicro: estimate };
              }
              // L4a-left-5: a Start of the chat's project now is kept for the reset: say when.
              const startsWhen =
                held.wait.reason === "refused"
                  ? null
                  : await startKeptWhen(projectId).catch(() => null);
              return {
                held: true,
                wait: held.wait,
                untilText: untilOf(held.wait.until),
                oneOff: offer,
                ...(startsWhen ? { startsWhen } : {}),
              };
            }
            // Not held: another credential answers while the first choice is stopped (a standing
            // grant, or "then the API key"); the reply's note says so once per stop.
            const first = await taskBilling.firstChoiceStop().catch(() => null);
            if (!first) return null;
            const now = await routed.peek(model).catch(() => null);
            if (!now || now.kind === first.kind) return null;
            return {
              held: false,
              wait: first,
              untilText: untilOf(first.until),
              answersOn: now.kind,
            };
          },
          chatCredential: async () => {
            const now = await routed
              .peek(rungModelFor(routed, modelConfig.get().modeDefaults.text_chat.tier))
              .catch(() => null);
            return now ? { kind: now.kind } : null;
          },
        }
      : {}),
  });
  // Voice (spec O; ADR 0012, ADR 0048): the loop over the conversation agent, behind the
  // daemon's /voice routes. The providers are the local helpers and the cloud ones by secret
  // reference; none is probed here. Which one is preferred is the Extensions panel's choice
  // (the enabled `voice-*` rows, spec O.4) under the environment override, read at every
  // status read and session start so a toggle applies at the next session. Without a usable
  // pair, or without a model credential, `voice.status()` reports why and a session start is
  // refused with `unavailable`.
  // The local helpers follow the voice profile (ADR 0090: voice.json, read at every use).
  // While an install runs, new local sessions and sentences are refused (the venv may be
  // replaced under them); the ones running finish on the helpers they have.
  let installRunning: () => boolean = () => false;
  const localVoice = new LocalVoice({
    dirs,
    env,
    clock,
    blocked: () => (installRunning() ? VOICE_INSTALL_RUNNING_REASON : null),
  });
  const voiceRegistry =
    opts.voice?.registry ??
    (opts.voice?.stt || opts.voice?.tts
      ? injectedVoiceRegistry(opts.voice.stt, opts.voice.tts)
      : buildVoiceRegistry({ env, vault, clock, local: localVoice }));
  const fixedVoicePreferences = opts.voice?.preferred;
  const voiceRows = voiceExtensionRows(extensions);
  // One source of the preferred providers for the voice sessions and the speaker (below), so
  // the TTS chosen in the Extensions panel is the one that reads summaries and alerts too.
  const voicePreferenceSource = fixedVoicePreferences
    ? () => fixedVoicePreferences
    : () =>
        resolveVoicePreferences({
          env,
          extensions: voiceRows,
          hasSecret: vaultHasSecret(vault),
          registered: { stt: voiceRegistry.sttNames(), tts: voiceRegistry.ttsNames() },
        });
  const voice = new VoiceSessions({
    registry: voiceRegistry,
    preferences: voicePreferenceSource,
    hasSecret: vaultHasSecret(vault),
    // Voice needs the model for every reply: without one it is unavailable and says why.
    conversation: () => (provider ? conversation : null),
    commands,
    store,
    clock,
    humanId: human.id,
    agentId: agent.id,
    ...(opts.voice?.sink ? { sink: opts.voice.sink } : {}),
    storeAudio: opts.voice?.storeAudio ?? env.FORERUNNER_VOICE_STORE_AUDIO?.trim() === "1",
    audioDir: join(dirs.data, "voice"),
    env,
    ...(opts.voice?.targets ? { targets: opts.voice.targets } : {}),
    ...(opts.voice?.maxSessions ? { maxSessions: opts.voice.maxSessions } : {}),
    ...(opts.voice?.keepStopped !== undefined ? { keepStopped: opts.voice.keepStopped } : {}),
    ...(opts.voice?.retainStoppedMs !== undefined
      ? { retainStoppedMs: opts.voice.retainStoppedMs }
      : {}),
  });
  voiceBusy = () => (voice.open().length > 0 ? VOICE_IN_CONVERSATION : null);
  // Settings -> Voice (ADR 0090): install, switch or remove the local voice stack as a job.
  // Refused while a voice session is open; the helpers are stopped before a venv is deleted.
  const voiceInstall = new VoiceInstallJobs({
    dirs,
    env,
    clock,
    ...(opts.voice?.installRunner ? { run: opts.voice.installRunner } : {}),
    busy: () =>
      voice.open().length > 0
        ? "a voice session is open: stop it before switching the voice profile"
        : localVoice.inUse() > 0
          ? "local voice is speaking or listening: wait for it to finish before switching the voice profile"
          : null,
    release: () => localVoice.release(),
  });
  installRunning = () => voiceInstall.running;
  // Read aloud (spec A.6, L.6; ADR 0063): one speaker over the same registry, TTS only, no
  // model call; one voice at a time. Every utterance is announced on the bus (`speak`, the
  // `speak.started` frame on `/events`, with who plays it) so a speech player (the UI with
  // `/events?speech=play`) attaches to its stream and plays it; playback waits for that.
  const speechSessions = new SpeakSessions({
    registry: voiceRegistry,
    // Read per utterance from the same source as the voice sessions' providers, so the TTS
    // the human chose for the voice chat (the Extensions panel, spec O.4) is the one that
    // reads summaries and alerts.
    preferences: voicePreferenceSource,
    hasSecret: vaultHasSecret(vault),
    store,
    clock,
    humanId: human.id,
    agentId: agent.id,
    sessionIdFor: () => conversationSessionId({ conversation, agent, store, clock }),
    ...(opts.voice?.sink ? { sink: opts.voice.sink } : {}),
    ...(opts.voice?.awaitListenerMs !== undefined
      ? { awaitListenerMs: opts.voice.awaitListenerMs }
      : {}),
    onStart: (u) => {
      const payload: SpeakStartedView = {
        id: u.id,
        subject: u.subject,
        source: u.source,
        player: u.player,
        sentences: u.sentences.length,
      };
      events.emit("speak", payload);
    },
  });
  speech = speechSessions;
  // The phone's push-to-talk turns (ADR 0080) arrive as remote commands and run through the
  // same sessions, one held per phone between turns.
  const voiceRelay = new VoiceRelay(voice, { clock });
  // Background services: the daemon starts them; a CLI one-shot (startServices: false) only
  // uses the composed objects and never connects a connector or ticks the scheduler.
  const services = opts.startServices !== false;
  // Remote control of this PC (spec R.4, R.8; ADR 0032 item 4, ADR 0033 items 8b and 9, ADR
  // 0041): on a shared state the daemon heartbeats its desktop row (the cloud runner's
  // PC-wins rule reads it) and polls the phone's `target: "pc"` commands. The store's pick-up
  // is keyed on this agent's owner; the watcher checks the issuing device again and runs
  // plans through the command registry, chat through the conversation agent, and the plain
  // verbs through the kill switch and scheduler.
  const remoteEnabled = remoteCommandsEnabled(env, stateUrl, services, opts.remote?.enabled);
  let remoteDevice: DeviceRow | null = null;
  let remoteWatcher: RemoteCommandWatcher | null = null;
  let presence: DesktopPresence | null = null;
  // This PC as a paired device (ADR 0030: a high-risk change from the desktop app is
  // confirmed on the desktop's own device row, ADR 0041 item 6): the daemon registers itself
  // as a `desktop` device of the human on every store, shared or local. `GET /me` names the
  // row's id, the settings screen sends it with a high-risk confirmation and the registry's
  // policy checks the row like any other device. The row is also where the install's
  // wrapping key lives (spec S.13, ADR 0065). It is registered whenever the daemon runs its
  // services, remote control is on, or it was asked for explicitly (a test, a one-shot); the
  // watcher and the heartbeat still need remote control. The cloud runner composes without
  // services or the option and keeps its own `runner` row. The identity file under the
  // config dir keeps the row stable across restarts.
  // w8-status-write (W8-write-3): also whenever the status board is wired, so every runtime that
  // writes a status comment (a one-shot and the tests' homes too) has its install id.
  const registerDevice =
    services || remoteEnabled || opts.remote?.enabled === true || statusBoardWired;
  if (registerDevice) {
    // The install's wrapping key: created in the vault on first use and registered on the
    // device row, so a peer can wrap a shared secret to this install.
    const wrapKey = await ensureInstallWrapKey(vault);
    remoteDevice = await registerDesktopDevice({
      store,
      dirs,
      humanId: human.id,
      name: opts.remote?.deviceName ?? env.FORERUNNER_DEVICE_NAME?.trim() ?? osFacts(env).hostname,
      platform: currentPlatform(),
      wrapPublicKey: wrapKey.publicKey,
    });
    sharedSecretService.installId = remoteDevice.id;
    if (opts.claimDeviceId === undefined) claimHolder.deviceId = remoteDevice.id;
    sharedSecrets.bind({
      deviceId: remoteDevice.id,
      // Read from the vault at every unwrap: the vault is the only holder of the private key.
      privateKey: async () => (await ensureInstallWrapKey(vault)).privateKey,
    });
    // w8g-own-devices (W8f-left-10): where the human had no desktop row on the store (a store
    // only command-line one-shots used), this start's row is now their first: this computer made
    // them, by the first-row rule every later start reads, and the record keeps it. Before, a
    // start bound by FORERUNNER_HUMAN or by the caller read "not made here" and Settings > Your
    // name named an "other computer" that did not exist. A start that registers no row (a
    // one-shot, a test home) is unchanged.
    if (!madeHere && firstDesktop === undefined && recordedNow === undefined && !ownStore) {
      const nowFirst = await firstDesktopOf(store, human.id, readDesktopDeviceKey(dirs)).catch(
        () => undefined,
      );
      if (nowFirst === "this") {
        recordMadeHere();
        madeHere = true;
      }
    }
  }
  // w8g-own-devices (W8f-left-8): the heartbeat runs whenever the services run with this
  // install's row, on any store (before: only with remote commands on, so off on a `sqlite:`
  // store). It is how the person's other computer on the same store tells this computer's
  // running session from a session whose computer is gone (`elsewhereOf`).
  if ((services || remoteEnabled) && remoteDevice) {
    presence = new DesktopPresence({
      store,
      clock,
      deviceId: remoteDevice.id,
      intervalMs: positiveMs(
        opts.remote?.heartbeatMs ?? env.FORERUNNER_PRESENCE_HEARTBEAT_MS,
        60_000,
      ),
    });
  }
  if (remoteEnabled && remoteDevice) {
    const pcDeviceId = remoteDevice.id;
    remoteWatcher = new RemoteCommandWatcher({
      store,
      clock,
      kill,
      // The entry, not the bare outcome: its id is the start's identity the row's result
      // carries for the undo (ADR 0049).
      start: (req) => scheduler.requestStart(req),
      // L4d-left-2: the phone's Start under a refused credential is refused in words, as the
      // Start dialog's and POST /sessions' are (the row fails with that sentence).
      // fixup-l4-starts-carried: asked before the phone's Start lifts Stop all, so a refused
      // start lifts nothing (before, Stop all was lifted and then nothing started).
      // w8-start-money (L4i-left-1): the one start check, as POST /sessions asks it (the month's
      // cap, nothing to run, one wait per project, the refused credential), with its sentence.
      // w8f-start-money (W8e-left-23): one check's answer, reused by the keep after Stop all is
      // lifted; W8e-left-8: with the month's cap pause sentence for a start that names no budget.
      checkStart: async (projectId, o) => {
        let passed: GatePassed;
        try {
          passed = await startGateNow().check(
            {
              agentId: agent.id,
              projectId,
              ...(o?.budgetUsdMicro ? { budgetUsdMicro: o.budgetUsdMicro } : {}),
            },
            { evenStopped: true },
          );
        } catch (e) {
          if (
            e instanceof ForerunnerError &&
            (e.code === "validation" || e.code === "claim_conflict")
          )
            return { refused: e.message };
          throw e;
        }
        return {
          refused: null,
          monthPause: passed.monthPause,
          monthKept: passed.monthKept ?? null,
          keep: () => startGateNow().keep(passed),
        };
      },
      commands,
      // U-047: the phone's chat runs commands without a model too, as the desktop's does.
      chat: (req) => conversation.chat(req),
      voice: (req) => voiceRelay.turn(req),
      conversationSessionId: () =>
        conversation
          ? conversation.conversationSessionId(agent.id, null)
          : ensureConversationSession(store, clock, agent.id),
      deviceId: pcDeviceId,
      agentId: agent.id,
      humanId: human.id,
      pollMs: positiveMs(opts.remote?.pollMs ?? env.FORERUNNER_REMOTE_POLL_MS, 500),
    });
  }
  // CI results and PR comments reach the next session (spec E.1, ADR 0075 amended by 0118): the
  // agent's open PRs (the task rows' `pr_url`) are polled on the clock; a failed check or a
  // green head, a comment or review by anyone but the agent, is delivered to the agent's inbox
  // and audited (`waits_start`); none starts a session. The comment reaches the agent's inbox quoted as data; an
  // instruction-like one is audited and reported like any flagged content. Quiet hours are the
  // human's notification window (`notify_prefs.quiet_hours`): the PRs wait until it ends.
  const githostWatcher = githostWatchEnabled(
    env,
    services,
    ghToken !== null || opts.gitHost !== undefined,
    opts.githostWatch?.enabled,
  )
    ? new GitHostWatcher({
        store,
        clock,
        host: gitHost,
        agentIds: [agent.id],
        humanId: human.id,
        // S-4 (ADR 0118): CI results and pull request comments reach the agent's inbox and the
        // next session; they start none.
        cursorStore: fileCursorStore(
          opts.githostWatch?.cursorPath ??
            join(dirs.data, "githost", `cursor-${safeSegment(agent.id, "agent")}.json`),
        ),
        isQuietHours: async (_agentId, now) => {
          const h = await store.human.get(human.id);
          if (!h) return false;
          const prefs = resolvePrefs(h);
          return isQuietAt(prefs.quiet_hours, prefs.timezone, now);
        },
        // A paused install reads nothing from the shared state and starts nothing.
        enabled: () => !schemaSync.paused,
        // ADR 0111: the merges that wait (checks still running, a sleep, a restart) are tried
        // once per poll with no session, on their own narrow token.
        retryMerges: () => merge.retryWaiting(),
        // dependent-branches: what the watcher reads of each task PR (a merge on GitHub by any
        // method, a close), and the default branch's head once per poll and project.
        onPullRequestState: async (pr, info) => {
          await dependentBranches.pullRequestState(pr, info);
          if (info.state !== "open") await dropPreviewOf(pr.projectId, pr.number);
          if (info.state !== "open" && pr.projectId) events.emit("project", { id: pr.projectId });
        },
        repositoryProjects,
        // merged-copy: and this computer's copy brought to that head (a merge by anyone, a docs
        // PR merged on GitHub's website); a copy already there is not fetched again.
        onDefaultBranchHead: async (project, sha) => {
          await Promise.all([
            // leftovers7-merge2 (R-conflict): a pull request that stopped merging cleanly was
            // said (or merges again): the Overview reads its rows again.
            dependentBranches.sweep(project.projectId).then((said) => {
              if (said) events.emit("project", { id: project.projectId });
            }),
            refreshProjectCopy(project.projectId, { head: sha, base: project.branch }),
            // merged-actions: a take-out merged or closed on GitHub is read here (the host is
            // asked only while one is open), so its task's row says "Taken out in #9".
            takeOut.settle(project.projectId, null).catch((e: unknown) =>
              logger.warn("take-outs not settled", {
                projectId: project.projectId,
                error: errorMessage(e),
              }),
            ),
          ]);
        },
        onInjection: async (report, origin, projectId) => {
          const rules = [...new Set(report.matches.map((m) => m.rule))].sort();
          await store.auditLog.append({
            agent_id: agent.id,
            human_id: human.id,
            tool: INJECTION_FLAGGED_AUDIT,
            input_summary: `githost: ${origin}`,
            result_summary: `ignored: ${report.matches.length} instruction-like passage(s), rules ${rules.join(", ")}, score ${report.score}; quoted as data in the inbox; the human was notified`,
            allowed: true,
            occurred_at: clock.nowIso(),
          });
          notifyLater(
            notifications.injectionFlagged(human.id, report, { origin, projectId }),
            `injection flagged in ${origin}`,
          );
        },
        pollMs: positiveMs(
          opts.githostWatch?.pollMs ?? env.FORERUNNER_GITHOST_POLL_MS,
          DEFAULT_GITHOST_POLL_MS,
        ),
      })
    : null;
  const cloudWiring = {
    dir: join(dirs.data, "cloud"),
    store,
    clock,
    api: createCloudApi({
      key: async () => {
        const source = await cloudKeySource();
        return source ? await vault.get(source.credentialRef) : null;
      },
      ...(config?.anthropicApiBase ? { baseURL: config.anthropicApiBase } : {}),
      ...(config?.anthropicWorkspaceId
        ? { defaultHeaders: { "anthropic-workspace-id": config.anthropicWorkspaceId } }
        : {}),
      ...(opts.fetchImpl ? { fetch: opts.fetchImpl } : {}),
    }),
    humanId: human.id,
    agentId: agent.id,
    ledger: costLedger,
    keySource: cloudKeySource,
    source: async (project: ProjectRow) => {
      if (project.repos.length > 0 && !linkedFolderOf(project)) {
        await docs.refreshCopy(project);
        const target = await repoOfProject(project);
        if (!target)
          throw new ForerunnerError("validation", "The project's repository cannot be read now.");
        return {
          gitDir: join(docs.copyDir(project.id), ".git"),
          rev: `refs/remotes/origin/${target.base}`,
        };
      }
      const hold = linkedFolderHold(project, { data: dirs.data });
      if (hold) throw new ForerunnerError("validation", hold);
      return executor.folderNow(projectFolderOf(dataAssets.projectsRoot, project));
    },
    specialist: (name: string) => specialists(name, "loop"),
    modelOf: async (spec: SpecialistSpec) => ({
      model: cloudModel(spec.defaultTier),
      effort: spec.defaultEffort,
    }),
    // It hands out and saves; the agents do the work.
    lead: async () => ({ model: cloudModel("sonnet"), effort: "low" as const }),
    reviewer: async () => ({ model: cloudModel("sonnet"), effort: "medium" as const }),
    skillsFor: async (projectId: string, name: string) =>
      resolveRunSkillsFor(
        await skillCatalog.forProject(projectId).catch(() => skillCatalog.last(projectId)),
        { projectId, agent: name, agentLabel: `the ${name}`, planned: null },
      ).skills,
    heldByOthers: heldByOthersNow,
    startHere: async (projectId: string, taskIds: string[]) => {
      await scheduler.requestStart({
        agentId: agent.id,
        projectId,
        trigger: "manual",
        by: "person",
        taskIds,
        reason: "adding what the cloud finished",
      });
    },
    busyHere: (projectId: string) => busyHere(scheduler.activeStart(agent.id), projectId),
    changed: (projectId: string) => events.emit("project", { id: projectId }),
  } satisfies CloudWiring;
  const cloudService = createCloudWork(cloudWiring);
  cloudWork = cloudService;
  let cloudStarts: Promise<void> = Promise.resolve();
  const cloud: CloudPort = {
    view: async (projectId) => {
      const w = cloudService.latest(projectId);
      const over = w?.endedAt ? clock.now() - Date.parse(w.endedAt) : 0;
      if (!w || over > CLOUD_SHOWN_MS) return null;
      return cloudWorkView(w, {
        waiting: (await cloudService.waitingHere(w)).length,
        adding:
          busyHere(scheduler.activeStart(agent.id), projectId) &&
          (await cloudService.stillComing(w)),
        // Behind another project's session it starts by itself once that one has ended.
        comes: w.handedOver && !!scheduler.activeStart(agent.id),
        left: await cloudService.leftOutHere(w),
      });
    },
    check: async (projectId) => {
      const pick = await pickNow(cloudWiring, projectId, (t) => cloudService.waitsHere(t));
      let estimateUsdMicro = 0;
      for (const t of pick.tasks) estimateUsdMicro += estimates.estimate(t).usdMicro ?? 0;
      const lefts = [
        (await startGateNow().monthLeftMoney?.())?.usdMicro,
        (await startGateNow().projectLeftMoney(projectId))?.usdMicro,
      ].filter((n): n is number => n !== undefined);
      return cloudCheckView({
        hasKey: !!(await cloudKeySource()),
        pick,
        live: !!cloudService.live(projectId),
        busy: busyHere(scheduler.activeStart(agent.id), projectId),
        estimateUsdMicro,
        leftUsdMicro: lefts.length ? Math.min(...lefts) : null,
      });
    },
    refusal: async (projectId, limitUsdMicro) => {
      if (kill.isFrozen({ agentId: agent.id })) return KILL_ACTIVE_START_MESSAGE;
      if (!(await cloudKeySource())) return CLOUD_NEEDS_KEY_LINE;
      const over = await startGateNow().monthRefusal(limitUsdMicro);
      if (over) return over;
      const left = await startGateNow().projectLeftMoney(projectId);
      return left && limitUsdMicro > left.usdMicro
        ? `Only ${usdWords(left.usdMicro)} of the project's budget is left: set a lower limit.`
        : null;
    },
    liveProjects: () => cloudService.liveProjects(),
    start: async (projectId, limitUsdMicro) => {
      const project = await store.project.mustGet(projectId);
      await refuseRemovedProject(projectId);
      // One after the other: the second start on another project sees the first one's limit held.
      const begun = cloudStarts.then(async () => {
        const why = await cloud.refusal(projectId, limitUsdMicro);
        if (why)
          throw new ForerunnerError(
            why === KILL_ACTIVE_START_MESSAGE ? "killed" : "validation",
            why,
          );
        await cloudService.start({ project, limitUsdMicro });
      });
      cloudStarts = begun.catch(() => undefined);
      await begun;
    },
    giveUp: async (projectId) => !!(await cloudService.giveUp(projectId)),
    stop: async (projectId) => !!(await cloudService.stop(projectId)),
    stopAll: () => cloudService.stopAll(),
    look: () => cloudService.tick(),
  };
  cloudNow = cloud;
  let cloudTimer: (() => void) | null = null;
  if (services) {
    const tick = async () => {
      await cloudService
        .tick()
        .catch((e: unknown) => logger.warn("cloud work", { error: errorMessage(e) }));
      if (cloudTimer) cloudTimer = clock.setTimeout(tick, CLOUD_LOOK_MS);
    };
    cloudTimer = clock.setTimeout(tick, 2_000);
  }
  // ADR 0135: about once a minute, every folder that is kept in step with GitHub.
  let inStepTimer: (() => void) | null = null;
  if (services) {
    const every = positiveMs(
      opts.githostWatch?.pollMs ?? env.FORERUNNER_GITHOST_POLL_MS,
      DEFAULT_GITHOST_POLL_MS,
    );
    const tick = async () => {
      await folderGitHub
        .poll()
        .catch((e: unknown) =>
          logger.warn("folders not brought in step", { error: errorMessage(e) }),
        );
      if (inStepTimer) inStepTimer = clock.setTimeout(tick, every);
    };
    inStepTimer = clock.setTimeout(tick, every);
  }
  // Settings -> Devices (spec R.2): the admin token is read from the vault per call and
  // never reaches the app; without a service URL the list and the revocation use the store.
  const deviceServiceUrl =
    opts.devices?.serviceUrl === undefined
      ? env.FORERUNNER_STATE_API_URL?.trim() || null
      : opts.devices.serviceUrl;
  const adminTokenName = parseSecretRef(
    env.FORERUNNER_STATE_API_ADMIN_TOKEN_REF?.trim() || "secret:state_api_admin",
  );
  const devices = new DeviceManager({
    store,
    clock,
    humanId: human.id,
    agentId: agent.id,
    currentDeviceId: () => remoteDevice?.id ?? null,
    // What Settings -> Devices says pairing needs (U-055), with the setup guide of the
    // repository this install's releases come from.
    setup: {
      adminSecretName: adminTokenName,
      adminSecretStored: () => vault.has(adminTokenName),
      guideUrl: pairingGuideUrl(updateConfig.feed),
    },
    service: deviceServiceUrl
      ? {
          baseUrl: deviceServiceUrl,
          adminToken: async () => opts.devices?.adminToken ?? (await vault.get(adminTokenName)),
          ...(opts.devices?.fetch ? { fetch: opts.devices.fetch } : {}),
        }
      : null,
  });
  const killWatcher = new KillFileWatcher(kill, clock, dirs.runtime);
  if (services) killWatcher.start();
  mkdirSync(evalWorkRoot, { recursive: true });
  // Rows of catalog entries another screen now owns (U-023: local voice, the model provider)
  // leave the panel before anything reconnects; a later start finds none.
  await extensions.retireEntries({ humanId: human.id }).catch((e: unknown) => {
    logger.warn("retired extension rows not removed", { error: errorMessage(e) });
  });
  if (services) await extensions.start();
  // The command table and the reverts of temporary changes whose window is still open.
  await commands.start();
  // A paused install still composes (the updates screen is how it gets fixed); the answered
  // approvals it would apply from the shared state wait for the resume.
  if (schemaSync.paused) logger.warn("sync paused at compose", { ...schemaSync.status() });
  else {
    // An intake session a dead daemon left `running` past its deadline (ADR 0055): closed
    // first, so the runner's one-session rule is not held by a call that no longer exists.
    await intake.closeExpired().catch((e: unknown) => {
      logger.warn("expired intake sessions not closed", { error: errorMessage(e) });
    });
    // A work session a dead daemon left running (design §4.10): ended as interrupted, its
    // tasks back to ready, one Update; before, it held the one-session rule for good.
    if (opts.recoverSessions ?? services) {
      await recoverInterruptedSessions({
        store,
        clock,
        agentIds: (await store.agent.forOwner(human.id, { limit: 100 })).map((a) => a.id),
        humanId: human.id,
        principalId: agent.id,
        claimDeviceId: claimHolder.deviceId,
        // W8e-left-26: only this install's rows end as interrupted.
        deviceId: claimHolder.deviceId,
        isLive: (sessionId) => kill.activeCount({ sessionId }) > 0,
        keepCutShortWork: (task) => executor.keepCutShortWork(task),
        clashedWithTheFolder: (taskId) => executor.clashedWithTheFolder(taskId),
      }).catch((e: unknown) => {
        logger.warn("interrupted sessions not ended", { error: errorMessage(e) });
      });
      // A merge a dead daemon left in the middle (ADR 0111): settled by what the host says
      // (merged there, closed, or back to waiting for the watcher's retry).
      await merge.resumeAtStart().catch((e: unknown) => {
        logger.warn("merge records not resumed", { error: errorMessage(e) });
      });
      // w8j-carried-rest (W8j-rvquit-heldwrites): a first plan's documents a Quit now (or a
      // crash) cut short are sent again, as its closing window said. GitHub's answer never holds
      // the start; Quit waits for it as for the approval's write (`whileWritingDocs`).
      void intake.resumeCutDocs().catch((e: unknown) => {
        logger.warn("cut plan documents not sent again", { error: errorMessage(e) });
      });
    }
    // Change cards a stopped daemon showed have no closure behind them any more (U-029): they
    // leave the Inbox and the human hears once that the change was not made. Only the daemon
    // does this; a one-shot composes beside a running daemon whose cards are live.
    if (services) {
      await expireOrphanedCards({
        store,
        clock,
        commands,
        humanId: human.id,
        agentId: agent.id,
      }).catch((e: unknown) => {
        logger.warn("orphaned change cards not expired", { error: errorMessage(e) });
      });
    }
    // W8b-left-22: an open budget card filed before L4i-left-28 is worded again from its own
    // facts, so every screen that shows its title says what was spent (local writes only).
    await retitleOpenBudgetCards(store).catch((e: unknown) => {
      logger.warn("open budget cards not worded again", { error: errorMessage(e) });
    });
    await syncApprovals();
    // An install upgraded from before the baseline rule (ADR 0089) closes the requests its
    // seeded baseline covers now, not at the next weekly run: local reads and writes only.
    await modelWatch.seedBaselinesAtStart().catch((e: unknown) => {
      logger.warn("model watch baseline not seeded at start", { error: errorMessage(e) });
    });
  }
  await refreshMirrorSchedules();
  const jobSchedules = await refreshJobSchedules(scheduler);
  if (services) scheduler.start();
  // The PC's heartbeat and the phone's commands (only built when the services run).
  presence?.start();
  remoteWatcher?.start();
  githostWatcher?.start();
  // w8-status-write (ADR 0122 point 5, "it updates when GitHub answers"): a status text a
  // stopped daemon left waiting (Quit or a lost connection) goes out now, with no screen asking;
  // GitHub still out, the board's retry timer sends it once it answers. Not awaited past the
  // store's read: GitHub's answer never holds the start.
  if (statusBoardWired && statusDaemon)
    await statusBoard.resumeAll().catch((e: unknown) => {
      logger.warn("waiting status texts not resumed", { error: errorMessage(e) });
    });
  // Answers given on another device (the phone, the web approvals) land in the shared state
  // and reach no route of this daemon: the approvals poll applies them within
  // `approvalsPollMs`, the way the remote watcher picks up the phone's commands. Only where
  // answers can come from elsewhere; the daemon's answer route and the `request.answer`
  // command (chat, voice, the palette: the `requestAnswered` port) apply at once.
  const approvalsPollMs = positiveMs(
    opts.approvalsPollMs ?? env.FORERUNNER_APPROVALS_POLL_MS,
    DEFAULT_APPROVALS_POLL_MS,
  );
  let approvalsTimer: (() => void) | null = null;
  const stopApprovalsPoll = () => {
    approvalsTimer?.();
    approvalsTimer = null;
  };
  if (services && remoteEnabled) {
    const tick = async () => {
      if (!schemaSync.paused) {
        try {
          await syncApprovals();
        } catch (e) {
          logger.warn("approvals poll failed", { error: errorMessage(e) });
        }
      }
      if (approvalsTimer) approvalsTimer = clock.setTimeout(tick, approvalsPollMs);
    };
    approvalsTimer = clock.setTimeout(tick, approvalsPollMs);
  }
  // Quiet-hours holds and the daily digest are flushed on the clock; a one-shot sends at once
  // or holds in memory and never ticks.
  const stopNotifier = services ? notifier.start() : () => undefined;

  // Source discovery (spec A.4, ADR 0056): a GitHub source's host from the vault by the
  // source's own credential reference (never a value in the row), an injected host standing
  // in for every source in tests; an accepted proposal creates the project the way
  // POST /projects does; the install record tells a scanned folder that is this checkout. A
  // repository URL may name the install's git hosts only (the API base and the git remote
  // base): one on another host is refused, never read from GitHub under its owner and name.
  const sources = new SourceDiscovery({
    store,
    clock,
    repoHosts: repoHostsFor({
      githubApiBase: config?.githubApiBase,
      gitRemoteBase: opts.data?.gitRemoteBase,
    }),
    hostFor: async (source) =>
      opts.gitHost ??
      githubHostForSecretRef({
        vault,
        ref: source.credential_ref ?? undefined,
        baseUrl: config?.githubApiBase,
        clock,
        fetchImpl: opts.fetchImpl,
        audit: (name) => {
          void store.auditLog.append({
            human_id: human.id,
            tool: "secret.resolve",
            input_summary: `secret:${name} for source ${source.id}`,
            result_summary: "github host",
            allowed: true,
            occurred_at: clock.nowIso(),
          });
        },
      }),
    createProject: async (input) => {
      // The dashboard's path, the standard doc set included (spec G.5): an accepted repository
      // gets its docs pull request and install marker like a typed-in one.
      const p = await createProjectRecord(
        {
          store,
          clock,
          human: { id: human.id },
          agent: { id: agent.id },
          events,
          conversation,
          docs,
          repositoryUse,
          folderGitHub,
        },
        {
          name: input.name,
          goal: input.goal,
          repos: input.repos,
          ...(input.autonomyLevel !== undefined ? { autonomyLevel: input.autonomyLevel } : {}),
          ...(input.budgetUsdMicro !== undefined ? { budgetUsdMicro: input.budgetUsdMicro } : {}),
          ...(input.takeOver ? { takeOver: input.takeOver } : {}),
          ...(input.together ? { together: input.together } : {}),
        },
      );
      return { id: p.id, name: p.name };
    },
    installRecord: () => readInstallRecord(dirs),
  });
  logger.info("runtime composed", {
    stateUrl: stateUrl.replace(/\/\/[^@]*@/, "//[REDACTED]@"),
    vault: vault.backend,
    provider: provider?.name ?? "none",
    registry: registryDir,
    human: human.name,
    agent: agent.name,
    critic: criticAgent.name,
    sandbox: `${sandboxReadiness.state} (${sandboxReadiness.engine}, ${sandboxReadiness.image})`,
    browser: browserMode,
    email: emailOn.enabled() ? "on" : "off",
    billingSources: billingRows.filter((r) => r.enabled).map((r) => r.kind),
    planAllowance: describePlanAllowance(planAllowance),
    sdkHostCommands,
    bridgedTools: extensions.bridgedTools().length,
    mirrors: mirrorSchedules.size,
    calibration: jobSchedules.calibration ? "monthly" : "off",
    handoverProjects: jobSchedules.handover.length,
    services,
    desktopDevice: remoteDevice?.name ?? "none",
    remote: remoteEnabled ? "on" : "off",
  });

  return {
    dirs,
    config,
    env,
    ...(opts.fetchImpl ? { fetchImpl: opts.fetchImpl } : {}),
    clock,
    store,
    vault,
    tokens,
    kill,
    hooks,
    caps,
    outerLine: (projectId) => outerLineOf({ humanId: human.id, projectId }),
    driver,
    providers,
    provider,
    startedWith: opts.provider ? opts.provider.name : null,
    registry,
    specialistDriver,
    specialists,
    // 'sites': the page reader runs on both credentials; without it no specialist reads the web
    // (a search alone sources nothing, so the subscription is not offered one either).
    webAccess: () => webFetchOn,
    chooser: {
      facts: chooserFacts,
      forTask: (input) => chooserBatch()(input),
      batch: () => chooserBatch(),
      table: async () => {
        await webSearchMarks.refresh();
        return abilityTable(chooserFacts(), await taskBilling.savedKinds());
      },
    },
    tools,
    executor,
    runner,
    // The cap is the one `runSession` gives a start without a budget; the pricing is the
    // composed planner's (`StaticPlanner(500_000, estimates)`).
    startCheck: (projectId, budgetUsdMicro, of) => startCheckNow(projectId, budgetUsdMicro, of),
    forgetGoneKeptWork: (projectId) => forgetGoneKeptWork(projectId),
    get startGate() {
      return startGateNow();
    },
    githubBriefTokens: (projectId) => githubTokensNow(projectId),
    scheduler,
    quietHours,
    continuations,
    preparedContext,
    wakeLimitWaits,
    refusedStart,
    running,
    conversation,
    gitHost,
    human: { id: human.id, name: human.name, timezone: human.timezone },
    identity,
    humanMadeHere: madeHere,
    stateUrl,
    sessionDeviceId: () => claimHolder.deviceId,
    agent: principal,
    billingSourceId,
    billing: {
      sources: () => stateSources(store)(human.id),
      pick: taskBilling,
      sdk: sdkDriver,
      hostCommands: sdkHostCommands,
      get planAllowance() {
        return planAllowance;
      },
      set planAllowance(a: PlanAllowance) {
        planAllowance = a;
      },
      waits: credentialWaits,
    },
    context,
    costLedger,
    critic,
    criticAgent: { id: criticAgent.id, name: criticAgent.name },
    memory,
    privateMemory: privateStore,
    docs,
    statusBoard,
    githubFeed,
    merge,
    dependentBranches,
    pullRequests,
    takeOut,
    folderGitHub,
    cloud,
    sessionGrant: async (projectId) => ({
      ...sessionGrant(
        projectId ? await store.project.mustGet(projectId) : null,
        await sharedSecretNamesFor(store, agent.id),
      ),
      allowedSkills: await sessionSkillClaims(projectId ?? null),
    }),
    skills: {
      catalog: skillCatalog,
      specialists: () => registry.runnableSpecialists().map((d) => d.name),
      tokens: (task) => skillTokensNow(task),
      onFor: (projectId, specialist) =>
        skillsOnFor(skillCatalog.last(projectId), projectId, specialist),
      readForPrice: (projectId) => skillsReadForPrice(projectId),
      library: skillLibrary,
      timeZone: zoneNow,
    },
    helpers: {
      offered: () => helpersOffered && !!registry.helper,
      lineFor: async (specialist, tasks, at) => {
        if (!helpersOffered || !registry.helper) return null;
        if (!registry.runnableSpecialists().some((d) => d.name === specialist)) return null;
        const row = await store.agent.get(agent.id).catch(() => undefined);
        if (!helpersSwitchedOn(row?.model_config, specialist)) return null;
        // fixup2 of helpers-visible (item G): only when at least one of its tasks has room for
        // a helper (a failed read counts as no room: the sentence promises nothing it cannot keep).
        if (tasks && tasks.length > 0) {
          let room = false;
          for (const t of tasks) {
            const task = { ...t, specialist } as TaskRow;
            // The room its review keeps in its budget (BA-4), as the runner prices it
            // (`reviewRoomOf`: the estimate's review part and one critic call's worst case).
            const review =
              estimates.estimate({
                specialist,
                risk_tier: t.risk_tier,
                est_cost_usd_micro: t.est_cost_usd_micro ?? 0,
                budget_usd_micro: t.budget_usd_micro,
                outcome: t.outcome ?? "",
                acceptance_criteria: t.acceptance_criteria ?? [],
              }).reviewUsdMicro ?? 0;
            const call = await critic
              .reviewCallUsdMicro(task, specialist)
              .then((p) => p.worstUsdMicro)
              .catch(() => null);
            if (call === null) continue;
            const r = await nextRunProbe
              .helperRoomAtStart(task, agent.id, Math.max(0, Math.round(review + call)), {
                ...(at?.sessionWorkUsdMicro !== undefined
                  ? { sessionWorkUsdMicro: at.sessionWorkUsdMicro }
                  : {}),
                ...(at?.billing ? { billing: at.billing } : {}),
                ownerHumanId: human.id,
              })
              .catch(() => null);
            if (r && r.capUsdMicro >= r.floorUsdMicro) {
              room = true;
              break;
            }
          }
          if (!room) return null;
        }
        return helpersPlanLine(specialist, estimates.helperShare(specialist));
      },
    },
    commands,
    voice,
    speech: speechSessions,
    localVoice,
    voiceInstall,
    events,
    appVersion,
    startedAt: clock.now(),
    extensions,
    gate,
    updates: updates.manager,
    updateConfigError,
    updateConfig,
    restarter,
    schemaSync,
    modelWatch,
    modelConfig: () => modelConfig.get(),
    pricingTable: () => pricingTable,
    estimates,
    refreshEstimates,
    oneEstimateRead,
    desktop: { controller: desktopController, allowlist: desktopAllowlist, detect: desktopDetect },
    data: { assets: dataAssets, importer: dataImporter },
    sources,
    repositoryUse,
    joinDeps,
    mirror,
    sandbox: { ...sandbox, port: sandboxPort },
    notifier,
    notifications,
    shells,
    speechPlayers,
    remote: {
      enabled: remoteEnabled,
      device: remoteDevice,
      watcher: remoteWatcher,
      presence,
    },
    githostWatcher,
    devices,
    sharedSecrets: {
      vault: sharedSecrets,
      service: sharedSecretService,
      propose: (input) =>
        proposeSharedSecret({
          vault,
          service: sharedSecretService,
          ownerHumanId: human.id,
          name: input.name,
          agentIds: input.agentIds,
          ...(input.why !== undefined ? { why: input.why } : {}),
          ...(input.kind !== undefined ? { kind: input.kind } : {}),
        }),
      revoke: (grantId) => sharedSecretService.revoke(grantId, human.id),
      list: () => sharedSecretService.list(human.id),
      names: () => sharedSecretNamesFor(store, agent.id),
    },
    capabilities: {
      browser: { mode: browserMode, manager: browserManager, presence: browserOn },
      email: { ports: emailPorts, presence: emailOn },
      browserDomains: () => browserDomains,
      refresh: refreshCapabilities,
    },
    toolsForRun,
    syncApprovals,
    finishing,
    refreshMirrorSchedules,
    jobs: {
      calibration: calibrationJob,
      handover: handoverJob,
      refreshSchedules: () => refreshJobSchedules(scheduler),
    },
    mirrorSync,
    intake,
    docsRepair,
    specialistApprovals,
    async close() {
      // First: no model watch run (and no paid eval) outlives the daemon (ADR 0089).
      modelWatchStop.abort(new ForerunnerError("killed", "daemon stopping"));
      await modelWatch.settled();
      // A running voice install is cancelled (its process killed, nothing recorded; ADR 0090).
      await voiceInstall.cancel();
      // So is a sandbox download (U-079): the engine keeps the layers it has.
      await sandbox.close();
      await voiceRelay.close();
      await voice.close();
      await speechSessions.close();
      stopApprovalsPoll();
      await specialistApprovals.settled();
      remoteWatcher?.stop();
      githostWatcher?.stop();
      inStepTimer?.();
      inStepTimer = null;
      cloudTimer?.();
      cloudTimer = null;
      await cloudWork?.close();
      await folderGitHub.close();
      // w8i-carried-minor (W8i-win-takeout): a sync already running (the poll's tick, an
      // answer's) finishes on the open store; before, it read and wrote a closed one ("approvals
      // poll failed: sqlite database is closed") and a take-out it asked was left half done.
      await syncSettled();
      // w8-status-write: Quit clears this install's Working on now lines, best effort; then
      // nothing of the writer runs.
      // w8-github-feed: nothing of the poller runs after Quit.
      await githubFeed.close();
      await statusBoard.close({ clearWorking: statusDaemon });
      await Promise.allSettled([...guideRefreshes]);
      // A Merge pressed in the app finishes its call before the store closes (merge-in-app);
      // the records of the merges not started yet stay queued for the next start.
      await pullRequests.idle();
      await Promise.allSettled([...copyRefreshes]);
      // ci-win-skillsauth: a project's skills read going on (the skills list stops waiting for
      // it after 3 s, and it goes on) ends here, with the store still open, and none starts
      // after: no git of it runs in the project's copy once the daemon closed. Before, the close
      // neither waited for one nor kept one from starting (CI job 151631306331: the test home
      // could not be removed on Windows after rt.close()).
      await repoSkills.close();
      await browserManager.closeAll().catch((e: unknown) => {
        logger.warn("browser sessions did not close cleanly", { error: errorMessage(e) });
      });
      presence?.stop();
      running.close();
      scheduler.stop();
      stopNotifier();
      killWatcher.stop();
      commands.stop();
      context.close();
      managedHeadroom?.stop();
      await desktopController.close().catch((e: unknown) => {
        logger.warn("desktop controller did not close cleanly", { error: errorMessage(e) });
      });
      await extensions.close();
      await updates.close();
      await store.close();
      await privateStore?.close();
    },
  };
}

/**
 * The daemon's mirror approval port. Like `HumanRequestMirrorPort` it files one human request
 * before a board is created and waits for the answer through the clock, but it also tells the
 * daemon which request a project waits on (so `POST /projects/:id/mirror/sync` answers 202
 * instead of blocking until the human decides), wakes when a request is answered in the inbox
 * instead of waiting for the next poll, and reuses an open request for the same project (a
 * second sync, or a daemon restart, never files a duplicate). A timeout withdraws the request
 * and counts as `unanswered` (as does a request withdrawn or expired elsewhere): nothing is
 * created and, unlike the person's no (U-031), nothing is switched off.
 */
export class DaemonMirrorApprovals implements MirrorHumanPort {
  private readonly pending = new Map<string, string>();
  private readonly wakers = new Set<() => void>();
  private readonly askListeners = new Set<(projectId: string, requestId: string) => void>();

  constructor(
    private readonly store: Pick<StateStore, "humanRequest">,
    private readonly clock: Clock,
    private readonly opts: { pollMs?: number; timeoutMs?: number } = {},
  ) {}

  /** The open approval request a project's mirror run waits on, if any. */
  pendingRequest(projectId: string): string | undefined {
    return this.pending.get(projectId);
  }

  /** Called with the request id when `ask` has filed (or found) the request; returns the off switch. */
  onAsked(listener: (projectId: string, requestId: string) => void): () => void {
    this.askListeners.add(listener);
    return () => {
      this.askListeners.delete(listener);
    };
  }

  /** Re-read every awaited request now (an answer arrived in the inbox). */
  wake(): void {
    for (const w of [...this.wakers]) w();
  }

  async ask(req: MirrorApprovalRequest): Promise<MirrorApprovalAnswer> {
    const open = await this.store.humanRequest.open(
      { projectId: req.projectId, ...(req.humanId ? { humanId: req.humanId } : {}) },
      { limit: 50 },
    );
    const row =
      open.find((r) => r.kind === "approval" && r.options[0] === MIRROR_APPROVE_OPTION) ??
      (await this.store.humanRequest.insert({
        human_id: req.humanId,
        project_id: req.projectId,
        session_id: null,
        kind: "approval",
        why: req.why,
        steps: [
          `Forerunner will create the GitHub project "${req.title}" under ${req.owner}`,
          "Tasks are mirrored one way; edits on GitHub never change Forerunner",
        ],
        options: req.options,
        blocking: false,
        risk: "low",
      }));
    this.pending.set(req.projectId, row.id);
    for (const l of [...this.askListeners]) l(req.projectId, row.id);
    try {
      const pollMs = Math.max(100, this.opts.pollMs ?? 5_000);
      const deadline = this.clock.now() + (this.opts.timeoutMs ?? 24 * 60 * 60_000);
      while (this.clock.now() < deadline) {
        await this.sleepOrWake(pollMs);
        const cur = await this.store.humanRequest.mustGet(row.id);
        if (cur.status === "answered") return mirrorDecision(cur.answer, req.options);
        if (cur.status !== "open") return "unanswered";
      }
      try {
        const cur = await this.store.humanRequest.mustGet(row.id);
        if (cur.status === "open") await this.store.humanRequest.withdraw(cur.id, cur.version);
      } catch {
        // unanswered either way
      }
      return "unanswered";
    } finally {
      this.pending.delete(req.projectId);
    }
  }

  private sleepOrWake(ms: number): Promise<void> {
    return new Promise<void>((resolve) => {
      const ac = new AbortController();
      const wake = () => {
        this.wakers.delete(wake);
        ac.abort();
        resolve();
      };
      this.wakers.add(wake);
      this.clock.sleep(ms, ac.signal).then(
        () => {
          this.wakers.delete(wake);
          resolve();
        },
        () => undefined,
      );
    });
  }
}

function mirrorDecision(answer: JsonValue | null, options: string[]): MirrorApprovalAnswer {
  const chosen =
    typeof answer === "string"
      ? answer
      : answer && typeof answer === "object" && !Array.isArray(answer)
        ? String(
            (answer as Record<string, JsonValue>).choice ??
              (answer as Record<string, JsonValue>).option ??
              "",
          )
        : "";
  if (chosen === options[0] || /^(approve|approved|yes|create)/i.test(chosen.trim()))
    return "approve";
  return "deny";
}

/**
 * The daemon's hooks: the extension gate in front of every tool call, and the cost of a
 * bridged tool call booked on its extension afterwards (kept here, not in hooks.ts). Bridged
 * MCP calls carry no price, so `recordCost` books nothing for them (it ignores 0): a
 * connector's cost column stays 0 until a capability module charges through the ledger.
 */
class DaemonHooks extends GatedEnforcementHooks {
  constructor(
    deps: HookDeps,
    gate: ExtensionGate,
    private readonly extensions: ExtensionRegistry,
    private readonly writers: FolderWriters,
  ) {
    super(deps, gate);
  }

  /** The steps that can write, going on now, by run and call (W1, `FolderWriters`). */
  private readonly writing = new Map<string, (() => Promise<void>)[]>();

  override async beforeModelCall(
    ...args: Parameters<EnforcementHooks["beforeModelCall"]>
  ): ReturnType<EnforcementHooks["beforeModelCall"]> {
    this.writers.passed(args[0].cwd);
    return super.beforeModelCall(...args);
  }

  override async beforeToolCall(
    ctx: RunContext,
    tool: ToolSpec,
    rawInput: unknown,
  ): ReturnType<EnforcementHooks["beforeToolCall"]> {
    const d = await super.beforeToolCall(ctx, tool, rawInput);
    if (d.allowed && ctx.cwd && tool.actionClass !== "read") {
      const input = (rawInput ?? {}) as Record<string, unknown>;
      const writes = WRITES_ONE_FILE.has(tool.name)
        ? (tool.pathFields ?? []).map((f) => input[f]).filter((p) => typeof p === "string")
        : undefined;
      const end = await this.writers.step(ctx.cwd, writes, {
        staysOpen: input.run_in_background === true,
      });
      const key = stepKey(ctx, tool, rawInput);
      this.writing.set(key, [...(this.writing.get(key) ?? []), end]);
    }
    return d;
  }

  /** A step that failed has ended too: what changes from now on is not its work. */
  override async toolCallFailed(
    ctx: RunContext,
    tool: ToolSpec,
    input: unknown,
    error?: string,
  ): Promise<void> {
    await this.stepEnded(ctx, tool, input);
    await super.toolCallFailed(ctx, tool, input, error);
  }

  private async stepEnded(ctx: RunContext, tool: ToolSpec, input: unknown): Promise<void> {
    const key = stepKey(ctx, tool, input);
    const [end, ...rest] = this.writing.get(key) ?? [];
    if (rest.length) this.writing.set(key, rest);
    else this.writing.delete(key);
    await end?.();
  }

  override async afterToolCall(
    ctx: RunContext,
    tool: ToolSpec,
    input: unknown,
    result: Parameters<EnforcementHooks["afterToolCall"]>[3],
    opts?: Parameters<EnforcementHooks["afterToolCall"]>[4],
  ): ReturnType<EnforcementHooks["afterToolCall"]> {
    await this.stepEnded(ctx, tool, input);
    const out = await super.afterToolCall(ctx, tool, input, result, opts);
    if (isBridgedTool(tool)) {
      await this.extensions.recordCost(tool.extensionId, result.costUsdMicro ?? 0);
    }
    return out;
  }
}

/** The tools of both drivers that write the file they name and nothing else (`FolderWriters`). */
const WRITES_ONE_FILE = new Set(["write_file", "Write", "Edit", "MultiEdit", "NotebookEdit"]);

/** One tool call of a run, before and after it (the same input is given to both hooks). */
function stepKey(ctx: RunContext, tool: ToolSpec, input: unknown): string {
  return `${ctx.token.claims.runId}\n${tool.name}\n${JSON.stringify(input) ?? ""}`;
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

/** A positive integer number of milliseconds from an option or an environment value, else the default. */
function positiveMs(value: number | string | undefined, fallback: number): number {
  const n = typeof value === "string" ? Number(value.trim()) : value;
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

/**
 * The principal's conversation session without a conversation agent (no model credential):
 * the activity log a remote plan's sentence goes to. The same row `server.ts` uses.
 */
async function ensureConversationSession(
  store: StateStore,
  clock: Clock,
  agentId: string,
): Promise<string> {
  const existing = await store.session.list(
    { agent_id: agentId, trigger: "manual", summary: "conversation" } as never,
    { limit: 1 },
  );
  if (existing[0]) return existing[0].id;
  const row = await store.session.insert({
    agent_id: agentId,
    project_id: null,
    trigger: "manual",
    plan: {},
    budget_cap_usd_micro: 0,
    step_cap: 1_000_000,
    spent_usd_micro: 0,
    steps: 0,
    started_at: clock.nowIso(),
    status: "planned",
    summary: "conversation",
    handoff: {},
    runner: "pc",
    author_agent: agentId,
  });
  return row.id;
}

/**
 * Real providers price from the billing table in force (built-ins plus the adopted
 * overrides); fake providers count one micro-USD per token, every token: a stand-in that
 * reports a prompt cache (the bench's) splits the input into cache reads and writes, and they
 * are tokens too ('cost': before, a cached token cost nothing on a stand-in).
 */
function pricingForProvider(
  p: ModelProvider | null,
  modelId: string,
  table?: PricingTable,
): RunPricing {
  if (p && p.name === "anthropic") return pricingFor(modelId, table);
  return {
    estimate: (i: number, o: number) => i + o,
    // A search is a search's price and its result tokens, one micro-USD each ('web-search').
    searches: (n: number) => n * (WEB_SEARCH_USD_MICRO + WEB_SEARCH_RESULT_TOKENS),
    cost: (u) =>
      u.input_tokens +
      (u.cache_read_input_tokens ?? 0) +
      (u.cache_creation_input_tokens ?? 0) +
      u.output_tokens +
      (u.server_tool_use?.web_search_requests ?? 0) * WEB_SEARCH_USD_MICRO,
  };
}

/**
 * The setup guide's section on the shared state service (U-055), in the repository the
 * install's release feed names on github.com; null for another feed or none.
 */
export function pairingGuideUrl(feed: UpdateConfig["feed"]): string | null {
  if (feed?.kind !== "github" || feed.apiBase) return null;
  return `https://github.com/${encodeURIComponent(feed.owner)}/${encodeURIComponent(feed.repo)}/blob/HEAD/docs/setup-guide.md#what-to-set-up-first-the-shared-state-service`;
}

function unavailableProvider(): ModelProvider {
  const fail = () => {
    throw new ForerunnerError("provider_auth", NO_MODEL_CREDENTIAL);
  };
  return {
    name: "none",
    listModels: async () => [],
    countTokens: (t) => Math.ceil(t.length / 4),
    stream: async function* () {
      yield* [];
      fail();
    },
    complete: async () => fail(),
  };
}

/** A registry of the injected providers only (tests): a missing side makes voice unavailable. */
function injectedVoiceRegistry(stt?: SttProvider, tts?: TtsProvider): VoiceProviderRegistry {
  const registry = new VoiceProviderRegistry();
  if (stt) registry.registerStt(stt);
  if (tts) registry.registerTts(tts);
  return registry;
}
