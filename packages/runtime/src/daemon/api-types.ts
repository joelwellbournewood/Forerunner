import { isWholeCents, TWO_DECIMALS } from "@forerunner/billing/cents";
import { z } from "zod";
import { DEVICES_ROUTES } from "../devices/types.ts";
import { DEFAULT_TASK_PRIORITY, TASK_PRIORITIES, TaskPrioritySchema } from "../priority.ts";
import { SANDBOX_ROUTES, SandboxStateSchema } from "../sandbox/readiness-types.ts";
import { SECRET_STORE_ROUTES } from "../secrets/store-types.ts";
import { PLAN_ALLOWANCE_ROUTES, SETUP_ROUTES } from "../setup/types.ts";
import { VOICE_INSTALL_ROUTES } from "../voice/install-types.ts";
import { BILLING_ORDER_ROUTES } from "./billing-order-types.ts";
import { CREDENTIAL_POLICY_ROUTES } from "./credential-policy-types.ts";

/** Settings -> Devices shapes (spec R.2): the daemon's `/devices` routes' bodies and answers. */
export {
  DaemonDeviceView,
  DEVICES_ROUTES,
  DeviceListView,
  PAIRING_KINDS,
  type PairingKind,
  PairingSetupView,
  PairingStartView,
  RevokeDeviceView,
  StartPairingBody,
} from "../devices/types.ts";
/** Settings -> Sandbox (Docker) shapes (U-079, ADR 0101): readiness, steps, the download. */
export {
  DOCKER_DESKTOP_URL,
  LOCAL_IMAGE_BUILD_COMMAND,
  SANDBOX_ROUTES,
  SANDBOX_SETTINGS_PLACE,
  SANDBOX_STATES,
  SANDBOX_WHY,
  SandboxPullEntryView,
  SandboxPullEvent,
  SandboxPullJobView,
  type SandboxState,
  SandboxStateSchema,
  SandboxStatusView,
  sandboxNextStep,
  sandboxWords,
  sizeWords,
} from "../sandbox/readiness-types.ts";
/** Secrets the app stores (U-054): the mailbox passwords and the cloud voice keys. */
export {
  isStorableSecretName,
  MAILBOX_PASSWORD_PATTERN,
  mailboxPasswordName,
  SECRET_STORE_ROUTES,
  STORABLE_SECRET_NAMES,
  STORABLE_SECRETS,
  type StorableSecretName,
  StoredSecretsView,
  StoreSecretBody,
  StoreSecretView,
  storableSecretInfo,
} from "../secrets/store-types.ts";
/** The setup assistant's shapes (ADR 0092): the `/setup` routes' bodies and answers. */
export {
  PLAN_ALLOWANCE_ROUTES,
  PlanAllowanceBody,
  PlanAllowanceView,
  SETUP_ROUTES,
  SetupAnthropicBody,
  SetupCheckView,
  SetupFinishView,
  SetupGitHubBody,
  SetupProfileBody,
  SetupStatusView,
} from "../setup/types.ts";
export type {
  SourceCandidateStatus,
  SourceKind,
} from "../sources/types.ts";
/** Source discovery shapes (spec A.4): the `/sources` routes' bodies and answers. */
export {
  AcceptCandidateBody,
  AcceptCandidateView,
  AddSourceBody,
  RemoveSourceView,
  ScanResultView,
  ScanSummary,
  SOURCE_CANDIDATE_STATUSES,
  SOURCES_ROUTES,
  SourceCandidateStatusSchema,
  SourceCandidateView,
  SourceKindSchema,
  SourceView,
  SUPPORTED_SOURCE_KINDS,
} from "../sources/types.ts";
/** Settings -> Voice shapes (ADR 0090): the voice profile, its install job and its progress. */
export {
  GpuView,
  VOICE_INSTALL_ROUTES,
  VOICE_PROFILE_INFO,
  VOICE_PROFILES,
  VoiceDeviceView,
  VoiceInstallBody,
  VoiceInstallEntryView,
  VoiceInstallEvent,
  VoiceInstallJobView,
  VoiceInstallView,
  type VoiceProfile,
  type VoiceProfileInfo,
  VoiceProfileSchema,
  voiceInstallCommand,
} from "../voice/install-types.ts";
/** Settings -> Claude: which to use first (U-078, ADR 0100): the person's order of credentials. */
export {
  BILLING_ORDER_ROUTES,
  BillingOrderBody,
  BillingOrderKind,
  BillingOrderSourceView,
  BillingOrderView,
} from "./billing-order-types.ts";
/** d1109-cred-screens CS-1: Settings -> Basics -> "Which Claude does the work". */
export {
  CREDENTIAL_POLICY_ROUTES,
  CredentialPolicyPresetId,
  CredentialPolicyPresetView,
  CredentialPolicyRowView,
  CredentialPolicyView,
} from "./credential-policy-types.ts";

/**
 * Local daemon API contract (ADR 0011). The desktop and Android shells, the approvals web
 * page and the CLI talk to the runtime through this API; the UI never touches the database.
 * Every shape is a zod schema so both sides validate. Money is whole
 * micro-dollars.
 */

export const Money = z.object({ usdMicro: z.number().int() });
export type Money = z.infer<typeof Money>;

/** One piece of a project's work in the cloud, as its card shows it. */
export const CloudWorkView = z.object({
  id: z.string(),
  projectId: z.string(),
  /** The cloud has the project now: no session starts here meanwhile. */
  live: z.boolean(),
  state: z.enum(["sending", "working", "fetching", "here", "failed"]),
  sentence: z.string(),
  /** The same for a card on Home. */
  short: z.string(),
  problem: z.string().nullable(),
  /** "$0.42 of $4.00". */
  money: z.string(),
  source: z.string(),
  startedAt: z.string(),
  endedAt: z.string().nullable(),
  canStop: z.boolean(),
  /** The API key is missing, refused or another account's. */
  keyTrouble: z.boolean().optional(),
  /** Set when it cannot go on without the person: what letting it go means. */
  giveUp: z.string().nullable(),
  tasks: z.array(
    z.object({
      taskId: z.string(),
      title: z.string(),
      done: z.boolean(),
      note: z.string().nullable(),
    }),
  ),
  notes: z.array(z.string()),
  lastMessage: z.string().nullable(),
});
export type CloudWorkView = z.infer<typeof CloudWorkView>;

export const ProjectCard = z.object({
  id: z.string(),
  name: z.string(),
  goal: z.string(),
  stage: z.string(),
  status: z.string(),
  autonomyLevel: z.number().int().min(0).max(4),
  nextMilestone: z
    .object({ id: z.string(), name: z.string(), targetDate: z.string().nullable() })
    .nullable(),
  /**
   * `blocked` only while something waits on the human in the Inbox (an open blocking request,
   * or a needs-human task with its card); see `needsYou` for a task that needs them without
   * one (U-071).
   */
  health: z.enum(["good", "attention", "blocked", "idle"]),
  /**
   * The first task marked as needing the human that has no Inbox card: the card says
   * "needs you: <title>" and links to it (U-071). Absent on a card the state service serves.
   */
  needsYou: z.object({ taskId: z.string(), title: z.string() }).nullable().optional(),
  spend: Money,
  budget: Money,
  waitingOnYou: z.number().int(),
  latestCriticGrade: z.number().int().min(0).max(100).nullable(),
  lastSessionAt: z.string().nullable(),
  active: z.boolean(),
  /**
   * Small-project mode (spec B.6): one milestone, a flat task list, new tasks at critic tier 0.
   * Absent on a card the state service serves, which does not carry the flag yet.
   */
  smallProjectMode: z.boolean().optional(),
  /** The tier a new task of this project gets when it names none (`defaultRiskTier`). */
  defaultRiskTier: z.number().int().min(0).max(3).optional(),
  /**
   * The project's repository links (`owner/name`, a clone URL or a linked local folder); empty
   * for a project without one, which the project page offers to create a repository for
   * (U-037). Absent on a card the state service serves.
   */
  repos: z.array(z.string()).optional(),
  /**
   * The project's state in one sentence (design §2 "Project status", `project-status.ts`),
   * computed when read: what waits for the person, the task being worked on, what is stuck,
   * what is ready, the plan, or done with where the files are. It replaces the stage, health,
   * status and autonomy badges on the header, the Overview and Home. `action` is the one button
   * it offers: a link, `start` (Continue: the Start dialog), or `retry` (Try again / Draft a new
   * plan after a failed or rejected plan: `POST /projects/:id/intake/retry`). Absent on a card
   * the state service serves.
   */
  statusLine: z
    .object({
      kind: z.enum([
        "waiting",
        "working",
        "stuck",
        "docker",
        "ready",
        "planning",
        "planning_failed",
        "done",
        "empty",
        "paused",
        "joined",
      ]),
      text: z.string(),
      action: z
        .object({
          kind: z.enum(["link", "start", "retry", "cancel"]),
          label: z.string(),
          to: z.string().nullable(),
          /**
           * l4-starts-sessions (L4-money-209): what pressing it does, when it differs from a
           * wait's Cancel ("Cancel: it does not start after that session; ...").
           */
          explain: z.string().optional(),
          /** Continue: the session a crash cut, with what is left of its budget (ADR 0131). */
          continues: z.object({ sessionId: z.string(), budgetLeft: Money }).optional(),
        })
        .nullable(),
    })
    .optional(),
  /**
   * l4-starts-sessions (L4-money-209): the project whose session this project's start waits
   * behind (a person's Start queued while another project's session runs); the header then
   * offers no second Start. Null or absent when none waits.
   */
  startsAfter: z.string().nullable().optional(),
  /** ADR 0138: its work in the cloud, running or ended within the last day. */
  cloud: CloudWorkView.nullable().optional(),
  /**
   * l4-starts-carried (L4g-left-4): the project's own start waits: its session goes on by itself
   * after its Claude credential is back (`goes_on`, the run indicator carries it with Cancel), or
   * a Start was kept for the reset (`kept`, the project's line carries it with Cancel). A start
   * then keeps nothing new and starts nothing (`POST /sessions` answers 409 with when it goes
   * on), so the header offers no Start session. Null or absent when none waits.
   */
  startWait: z.enum(["goes_on", "kept"]).nullable().optional(),
  /** "3 of 7 done": the tasks not cancelled, and the ones done. */
  progress: z.object({ done: z.number().int(), total: z.number().int() }).optional(),
  /**
   * The session working on the project now (design §3.2 "Working now"): its agent, the task in
   * flight and when it began; null when none runs.
   */
  working: z
    .object({
      sessionId: z.string(),
      agentName: z.string().nullable(),
      taskId: z.string().nullable(),
      taskTitle: z.string().nullable(),
      since: z.string().nullable(),
      /**
       * w8h-own-devices-rest (W8g-od2-sessionpage's sibling): the session runs on another of the
       * person's devices: 'running' while it was seen lately, 'gone' when its computer was not
       * seen within the claim's TTL (the header and the status line then offer "Open the
       * session", never "Open running session"). Absent: this computer's, or an older daemon.
       */
      elsewhere: z.enum(["running", "gone"]).optional(),
    })
    .nullable()
    .optional(),
  /**
   * The folder the project's files are in on this computer (design §3.10): its workspace or the
   * linked local folder; null before anything was written, and for a project linked to a
   * repository, whose work is on the repository (`repository`) and in its pull requests.
   */
  folder: z.string().nullable().optional(),
  /** The repository the project is linked to, with its page; null without one (ADR 0106). */
  repository: z.object({ fullName: z.string(), url: z.string() }).nullable().optional(),
  /**
   * ADR 0135: the GitHub repository the project's folder is kept in step with, and how they stand;
   * null for a project in one place. `repository` stays null then: the work is in the folder.
   */
  inStep: z
    .object({
      repository: z.object({ fullName: z.string(), url: z.string() }),
      state: z.enum(["in_step", "starting", "asks", "declined", "waits", "stopped"]),
      /** Why, in one sentence; null while they are in step. */
      reason: z.string().nullable(),
      /** The last time both were the same but for what is listed here. */
      at: z.string().nullable(),
      /** Nothing is copied for the moment, and why; it goes on by itself. */
      paused: z.string().nullable(),
      working: z.boolean(),
      /** Files that stay on one side, and why. */
      stays: z.array(
        z.object({ file: z.string(), side: z.enum(["folder", "github"]), why: z.string() }),
      ),
      /** Files that go to GitHub once their task's work is accepted. */
      waiting: z.array(z.string()),
      /** Files the Inbox asks about. */
      asked: z.array(z.string()),
      /** Where the changes wait when the branch takes them only through a pull request. */
      pull: z
        .object({ number: z.number(), url: z.string(), note: z.string().nullable() })
        .nullable(),
    })
    .nullable()
    .optional(),
  /**
   * What research may read on the web, in one line for the Overview ('sites', the owner's
   * decision of 2026-11-02): "Research reads: any public website", "Research reads: only
   * developer.mozilla.org". From "Web pages research may read" (`researchReadsLine`). Absent on a
   * card the state service serves.
   */
  researchReads: z.string().optional(),
  /**
   * w8-together (W8a-left-22): the repository guide could not go out because every scaffold
   * branch the project may write on holds someone else's pull request ('The repository guide on
   * GitHub was not updated: ...', `guideStoppedLine`); null otherwise. Absent on a card the
   * state service serves.
   */
  guideStopped: z.string().nullable().optional(),
  /**
   * d1109-onerepo-link (ADR 0117, OR-07): the Overview's line about the repository. `elsewhere`:
   * this computer's copy of the repository names a Forerunner project that is not on this
   * computer ('o/kite is also the Forerunner project "Kite club", which is not on this
   * computer.'), with Take it over (`repo.take_over`) unless another GitHub account worked on it
   * within 14 days; `together`: worked on together with another Forerunner (D9). Null without a
   * line; absent on a card the state service serves.
   */
  repositoryElsewhere: z
    .object({
      kind: z.enum(["elsewhere", "together"]),
      text: z.string(),
      /**
       * w8-together (OJ-11): Work together on this project already here, before Take it over
       * (the together form of the join's dialog, `?together=1`); absent on any other line.
       */
      canWorkTogether: z.boolean().optional(),
      /** Work together's consequence line (at most 100 characters); absent without it. */
      togetherLine: z.string().optional(),
      canTakeOver: z.boolean(),
      takeOverLine: z.string().nullable(),
      details: z.string().nullable(),
      /**
       * l4-github-carried (L4e-left-4): the line is a take-over's outcome ('Took over o/kite
       * from "Kite club" here, but the docs pull request ... could not be opened, ...'), not
       * OR-07's offer; the Docs tab shows only such a line. Absent on any other line.
       */
      outcome: z.enum(["took_over_no_pull_request"]).optional(),
      /**
       * L4e-left-1 (owner question OQ-L4e-1's default): Try again's consequence line beside the
       * outcome line (`POST /projects/:id/take-over/retry`); absent without the button.
       */
      tryAgainLine: z.string().optional(),
    })
    .nullable()
    .optional(),
  /**
   * d1109-onerepo-join (ADR 0117 amended, OJ-01): other projects on this computer work in the
   * same repository or folder (made before one repository was one project): the Overview's line
   * '"Site" and "Kite club" both work in o/site.' with Make one project, and the others by name.
   * Null for a project alone on its link; absent on a card the state service serves.
   */
  sharesRepositoryWith: z
    .object({
      text: z.string(),
      projects: z.array(z.object({ id: z.string(), name: z.string() })),
    })
    .nullable()
    .optional(),
  /**
   * OJ-06: a project closed into another by Make one project: where its work went and when,
   * with the status sentence 'Joined into "Site" on 9 Nov.' (its sessions, changes, costs and
   * chat stay readable here). Null for any other project.
   */
  joinedInto: z
    .object({ projectId: z.string(), name: z.string(), at: z.string(), text: z.string() })
    .nullable()
    .optional(),
  /** OJ-06: the kept project's line 'Includes the work of "Kite club".', with each one's page. */
  includesWorkOf: z
    .object({
      text: z.string(),
      projects: z.array(z.object({ id: z.string(), name: z.string() })),
    })
    .nullable()
    .optional(),
});
export type ProjectCard = z.infer<typeof ProjectCard>;

export const ProjectSummary = z.object({
  goal: z.string(),
  stage: z.string(),
  lastSession: z
    .object({
      id: z.string(),
      endedAt: z.string().nullable(),
      summary: z.string(),
      stopReason: z.string(),
      /** The files the session's tasks changed (design §3.4 "Your files"). */
      changedFiles: z.array(z.string()).optional(),
      /**
       * What became of the tasks the session left waiting for the person, computed when read
       * (design §5 rule 4; C-54): 'Since then: "Write the README" is Done.' for each that moved
       * on, at most three, then "and N more". The summary stays the record of the session's
       * end. Absent when none moved on, and from an older service.
       */
      since: z.array(z.string()).optional(),
      /**
       * w8i-carried-minor (W8i-wnc-waitfield): the summary's own sentence that says the person's
       * session waits to go on ("Waits until 09:30 (your API key's limit); then your session goes
       * on."), exactly as it stands in `summary`, while it does; the Overview points it to
       * Working now by this text, never by a pattern. Absent otherwise and from an older service.
       */
      waitsToGoOn: z.string().optional(),
    })
    .nullable(),
  /** The task titles the last session left for later, as it ended (kept for the chat). */
  nextSteps: z.array(z.string()),
  /**
   * Design §3.4 "Next", computed when read: the open tasks in run order with their status in
   * words ('"Style the page": Waiting for "Create index.html"'), at most three, then "and N
   * more". Absent from an older daemon.
   */
  next: z.array(z.string()).optional(),
  openQuestions: z.number().int(),
  spend: Money,
  /** Plain text for TTS. */
  spoken: z.string(),
  /**
   * How many sessions the project's Sessions list holds (d1109-sessions, ADR 0116): the
   * Overview's Last result links "All 3 sessions" from two on. Absent from an older daemon.
   */
  sessionCount: z.number().int().optional(),
});
export type ProjectSummary = z.infer<typeof ProjectSummary>;

/**
 * A task's status as a person reads it (design §2, core-experience.md): one map, computed by
 * the daemon from the stored state, what it waits for, the Docker sandbox and its open Inbox
 * cards, used by the badge, the filter, the Start dialog and the chat. Raw states never show.
 */
export const TASK_DISPLAY_KEYS = [
  "draft",
  "ready",
  "waiting",
  "stuck",
  "docker",
  "running",
  "review",
  "answer",
  "paused",
  "failed",
  "done",
  "cancelled",
  // w8g-github-work (W8f-left-4, appended): a ready task another Forerunner's work holds (it
  // waits for that Forerunner's pull request, or while it works on it); no Start runs it now.
  "held",
  // w8h-github-words (W8g-ghw2-filter, appended): a ready task that could not begin because
  // GitHub did not answer ("Waiting for GitHub"); before, it was "waiting", which the Status
  // filter calls "Waiting for a task".
  "github",
  // w8f-words-fake (W8h-od3-taskrunning, appended): a task a session of the person's other
  // computer holds while that computer was not seen lately ("On your other computer, last seen
  // at 05:06"); before, it read "Running", which nothing here knows.
  "gone",
  // w8f-words-fake (W8h-ghwd-credfilter, appended): a ready task that waits for a Claude
  // credential ("Waits until 15:40 (your subscription's limit)", "Waits for a new API key");
  // before, it was "waiting", which the Status filter calls "Waiting for a task".
  "claude",
  // R0-16 (U-116, appended): a ready task no session starts because this month's cap or the
  // project's budget is past its 80% line ("Waits: this month's cap is past 80%"); before, it
  // said "Ready" while no Start would run it.
  "cap",
] as const;
export type TaskDisplayKey = (typeof TASK_DISPLAY_KEYS)[number];

/** What the Tasks tab's Status filter offers, in this order, with these words. */
export const TASK_DISPLAY_FILTERS: ReadonlyArray<{ key: TaskDisplayKey; label: string }> = [
  { key: "running", label: "Running" },
  { key: "review", label: "Being reviewed" },
  { key: "answer", label: "Needs your answer" },
  { key: "ready", label: "Ready" },
  { key: "waiting", label: "Waiting for a task" },
  { key: "stuck", label: "Stuck" },
  { key: "docker", label: "Waiting for Docker" },
  { key: "paused", label: "Paused" },
  { key: "failed", label: "Failed" },
  { key: "draft", label: "Draft" },
  { key: "done", label: "Done" },
  { key: "cancelled", label: "Cancelled" },
  // w8g-github-work (W8f-left-4, appended).
  { key: "held", label: "In the cloud or with another Forerunner" },
  // w8h-github-words (W8g-ghw2-filter, appended).
  { key: "github", label: "Waiting for GitHub" },
  // w8f-words-fake (W8h-od3-taskrunning, appended): the heading Home and the Overview give such
  // a session ("Not seen lately").
  { key: "gone", label: "Not seen lately" },
  // w8f-words-fake (W8h-ghwd-credfilter, appended).
  { key: "claude", label: "Waiting for Claude" },
  // R0-16 (U-116, appended).
  { key: "cap", label: "Waiting at 80% of a limit" },
];

export const TaskDisplay = z.object({
  key: z.enum(TASK_DISPLAY_KEYS),
  /** The badge: "Ready", "Waiting for "Write the README"", "Failed: the model call failed". */
  label: z.string(),
  tone: z.enum(["neutral", "good", "warn", "bad", "info"]),
  /** One more plain sentence where there is one (why it waits, why it failed); null otherwise. */
  detail: z.string().nullable(),
  /** Running: the name of the agent that runs it (never an id) and when its run began. */
  agentName: z.string().nullable(),
  since: z.string().nullable(),
  /**
   * What holds it, for the row's link: the task it waits for, Docker, its Inbox card, or (R0-16,
   * U-116) a limit past its 80% line, whose `settings` names where it is raised.
   */
  blocker: z
    .object({
      kind: z.enum(["task", "docker", "card", "limit"]),
      taskId: z.string().nullable(),
      requestId: z.string().nullable(),
      title: z.string().nullable(),
      /**
       * A card's kind (design §3.8): `retry`, the decision after failed tries (Try again, Mark
       * done anyway, Cancel task); `questions`, a card that asks (answer, or go ahead without);
       * `budget`, a task stopped at its own budget (Raise the budget, Cancel task);
       * `cannot_run`, a task a run left waiting without asking anything (Try again, Cancel
       * task); `signoff`, accepted work waiting on the person's sign-off (Accept the work, Send
       * it back, Cancel task; C-21). Absent from an older service.
       */
      cardKind: z.enum(["retry", "signoff", "questions", "budget", "cannot_run"]).optional(),
      /**
       * False on a questions card that offers no Go ahead without: the person went ahead without
       * answering on this task before (live L-3), so the Tasks tab offers Answer and Cancel.
       * Absent: the card's own options apply.
       */
      goAhead: z.boolean().optional(),
      /**
       * U-111 (W8j-lce-captask-answer): a `budget` card for a limit no answer lifts (this month's
       * cap, the project's budget, the subscription's share; `outerLimitHold`) offers only Open
       * Settings and Cancel task, so the Tasks tab offers Open Settings (this link) and Cancel,
       * never Answer. Absent for a card that asks (the task's own budget) and from an older
       * service. R0-16 (U-116): a `limit` blocker's Settings link too ("/settings" for this
       * month's cap, "/settings#other-settings" for the project's budget).
       */
      settings: z.string().optional(),
    })
    .nullable(),
  /**
   * Being reviewed: whether its review goes on in this app now, which Cancel stops at once
   * (and then takes its work out of the folder). False for a task left in review with no review
   * going on (L-7: the Cancel dialog promised a removal that never came). Absent for the other
   * statuses (a running task's run stops wherever it runs) and from an older service.
   */
  live: z.boolean().optional(),
  /**
   * What Cancel does to its work, in the line the Cancel dialog shows after "Drops it."
   * (budget-resume, `cancel-words.ts`): its run or review stops and its changes are removed, its
   * pull request stays open, or a paused task's work so far is set aside. Absent when Cancel changes no work, and from an older
   * service (the dialog then words it from the status).
   */
  cancelWork: z.string().optional(),
  /**
   * "Take this work out" on a merged task (merged-actions, the owner's decision of 2026-11-02):
   * `offered`, its work is in main and the row offers the action; `open`, the pull request that
   * takes it out waits for the person to merge it (`number`, `url`); `merged`, that pull
   * request is merged and the work is out of main. Absent for any other task and from an older
   * service. W1 (ADR 0127): with `where: "folder"`, its work is in the project's folder on this
   * computer: `offered`, Take this work out takes it out at once; `out`, it is out and the row
   * offers Put it back, with `left` the files that still hold some of it (then Take this work out
   * is offered for them too). The walk of 2026-12-23: `merged` offers Put it back as well;
   * `putting_back`, the pull request that brings it back waits (`number`, `url`); `by_hand`, a
   * task takes it out by hand.
   */
  takeOut: z
    .object({
      state: z.enum(["offered", "open", "merged", "out", "putting_back", "by_hand"]),
      number: z.number().int().nullable(),
      url: z.string().nullable(),
      where: z.literal("folder").optional(),
      left: z.array(z.string()).optional(),
    })
    .optional(),
  /**
   * w8h-github-work-rest (W8f-left-2, appended): a ready task (key `held`) whose same work another
   * Forerunner's pull request did and is merged on GitHub: that pull request's number. No Start
   * runs it again; the row offers Mark done (`mark_done`). Absent for any other task and from an
   * older service.
   */
  mergedPr: z.number().int().optional(),
});
export type TaskDisplay = z.infer<typeof TaskDisplay>;

/**
 * How a done task's work was checked (ADR 0104): "Reviewed and tried" when the critic reviewed
 * it and it was tried as a person would use it (a page opened in a browser, a command run, a
 * server started and called; ADR 0110), "Reviewed" when the critic reviewed it. Null for a
 * task that is not done, or was closed without a review ("Done: accepted without review").
 */
export const TaskCheck = z.object({
  label: z.enum(["Reviewed", "Reviewed and tried"]),
  tried: z.boolean(),
  /**
   * F24 (U-104): "Accepted, with 2 points from the critic" when the review that accepted the
   * work left points (findings of low and above, and earlier ones it closed without naming them
   * fixed); absent when it left none or only notes, and from an older service.
   */
  pointsLine: z.string().optional(),
});
export type TaskCheck = z.infer<typeof TaskCheck>;

/**
 * What the runtime ran and tried for the critic's last review of a task (ADR 0104), for the
 * drawer: each check with the end of its output, each page tried with what happened and its
 * screenshots (read with `GET /tasks/:id/evidence?file=`), and what could not be run and why.
 */
export const TaskReviewEvidence = z.object({
  checks: z.array(
    z.object({
      name: z.string(),
      passed: z.boolean(),
      output: z.string(),
      /** ADR 0130: it failed the same way before the task began, so it is not held against it. */
      failedBefore: z.literal(true).optional(),
      /** ADR 0132: it passed, after a run that failed as it does now and then without this task. */
      unsteady: z.literal(true).optional(),
      /**
       * U-104 (F24): the files of the project the check's run wrote, every one, with what became
       * of it ("content changed, put back as it was", "rewritten with the same content", "new,
       * removed again"), and a sentence that counts them. Absent when it wrote none.
       */
      wrote: z
        .object({
          summary: z.string(),
          files: z.array(z.object({ path: z.string(), what: z.string() })),
        })
        .optional(),
    }),
  ),
  tried: z.array(
    z.object({
      /**
       * What was tried (ADR 0110): a page opened in a browser, a command run with sample input,
       * a server started and called. A try kept before ADR 0110 reads as a page.
       */
      kind: z.enum(["page", "command", "server"]),
      what: z.string(),
      target: z.string(),
      ok: z.boolean(),
      output: z.string(),
      screenshots: z.array(z.object({ label: z.string(), file: z.string() })),
    }),
  ),
  notChecked: z.array(z.string()),
});
export type TaskReviewEvidence = z.infer<typeof TaskReviewEvidence>;

/** `GET /tasks/:id/evidence?file=`: one screenshot of the task's review, base64. */
export const TaskEvidenceFileView = z.object({
  file: z.string(),
  contentType: z.string(),
  base64: z.string(),
});
export type TaskEvidenceFileView = z.infer<typeof TaskEvidenceFileView>;

export const TaskView = z.object({
  id: z.string(),
  projectId: z.string(),
  milestoneId: z.string().nullable(),
  title: z.string(),
  outcome: z.string(),
  acceptanceCriteria: z.array(z.string()),
  riskTier: z.number().int().min(0).max(3),
  status: z.string(),
  /** Low, medium or high (U-041): the stored number's level, higher runs first. */
  priority: z.enum(TASK_PRIORITIES),
  claimedBy: z.string().nullable(),
  claimExpires: z.string().nullable(),
  dependsOn: z.array(z.string()),
  /** ADR 0130: the other accepted tasks whose work its branch started from. */
  buildsOn: z.array(z.string()).default([]),
  budget: Money,
  estimate: Money,
  /**
   * What the task cost: its work runs, the critic's reviews and any fixes, the one figure its
   * budget counts (d1116-budget-all, the owner's answer of 2026-11-16; ADR 0112's amendment of
   * that date). Before it, the work runs only.
   */
  actual: Money,
  /**
   * The same figure as the cost ledger books it, every row of the task whatever project the row
   * names (d1116-budget-all, BA-9: a task Make one project moved keeps its earlier rows on the
   * closed project), as Costs > By task reads it: the figure the Tasks row and the drawer show,
   * equal to `actual`. It follows each model call while the task runs (W15-21). Optional for an
   * older daemon: then `actual`.
   */
  spent: Money.optional(),
  /**
   * What a run of the task stops at (U-042): what is left of `budget` (the budget less `actual`)
   * when the task has one, else its specialist's per-run limit. A work run may spend less, the
   * room its review needs being kept (BA-4). The estimate never caps a run.
   */
  cap: Money,
  capSource: z.enum(["task_budget", "specialist_limit", "unknown"]),
  specialist: z.string().nullable(),
  attempt: z.number().int(),
  prUrl: z.string().nullable(),
  branch: z.string().nullable(),
  reason: z.string(),
  updatedAt: z.string(),
  version: z.number().int(),
  /**
   * The status in words (design §2). Absent on a view the state service serves; the screens
   * then word the stored status themselves.
   */
  display: TaskDisplay.optional(),
  /** Where the task stands in the order a session runs the project's tasks (0 first). */
  runOrder: z.number().int().optional(),
  /** How its work was checked, for a done task (ADR 0104); absent from an older service. */
  check: TaskCheck.nullable().optional(),
  /**
   * d1109-selftasks-chat (SC-8, ADR 0119): what the project's agent did to the task when its
   * last change was the agent's, as the drawer says it ("Added by the agent: nothing checks the
   * links.", 'Split from "Style the page" by the agent.'; `agentChangeLine`). Absent otherwise
   * (the person's own moves, the plan's, the runner's) and from an older daemon.
   */
  agentChange: z.string().optional(),
  /**
   * w8-l4-leftovers-chat (W8b-left-14): what a task made ready now meets, as the Inbox's options
   * say it (`preparedExplain` on the project's prepared context): "it joins the running session
   * if it fits", "it runs at your next Start", ... The Tasks row's Make ready and Resume end with
   * it. Absent from an older daemon (the row then keeps its fixed line).
   */
  readyClause: z.string().optional(),
});
export type TaskView = z.infer<typeof TaskView>;

/**
 * Every change a person makes to a task from the Tasks tab (an action, an edit, what it waits
 * for, a new task): the task after it, and the change log entry it wrote, whose Undo the tab
 * offers while `undoToken` is set (U-061). `POST /tasks/:id/transition` answers it too.
 */
export const TaskTransitionView = TaskView.extend({
  change: z
    .object({
      changeLogId: z.string(),
      /** The change log id while the move can be undone (POST /changes/:id/undo); null for done. */
      undoToken: z.string().nullable(),
      sentence: z.string(),
    })
    .nullable(),
});
export type TaskTransitionView = z.infer<typeof TaskTransitionView>;
/** The same answer under the name the Tasks tab's actions use. */
export const TaskChangeView = TaskTransitionView;
export type TaskChangeView = TaskTransitionView;

/**
 * `GET /tasks/:id`: the task drawer (design §3.5). What it asks (outcome, criteria), what it
 * waits for and what waits on it, its runs (who ran it, what came of it, the files it changed,
 * its report or error in words), the review in plain words, its open Inbox cards and the PR.
 */
export const TaskDetailView = z.object({
  task: TaskView,
  waitsOn: z.array(
    z.object({
      taskId: z.string(),
      /** Null for a task that no longer exists. */
      title: z.string().nullable(),
      /** That task's status in words ("Done", "Failed: …"). */
      status: z.string(),
      done: z.boolean(),
    }),
  ),
  /** The open tasks that wait on this one (Cancel names them). */
  waitedOnBy: z.array(z.object({ taskId: z.string(), title: z.string() })),
  runs: z.array(
    z.object({
      id: z.string(),
      /**
       * `work`: a specialist's run, with its report and files; `review`: the critic's review of
       * the work (its verdict is in `review`), which carries no report or files of its own;
       * `helper` (helpers-core HL-9, ADR 0125): a helper one of the task's runs asked, its
       * `specialist` the asker's with `-helper`, which reports to that run, not here, and changes
       * no file of the project.
       */
      kind: z.enum(["work", "review", "helper"]),
      specialist: z.string(),
      startedAt: z.string(),
      durationMs: z.number().int().nullable(),
      cost: Money,
      /** "Finished", "Failed", "Stopped", "Running" … in words. */
      outcome: z.string(),
      /** The specialist's report, or what went wrong, cut to a few lines; null when none. */
      report: z.string().nullable(),
      /**
       * The whole report when `report` had to be cut (the drawer's "The whole report"); absent
       * when `report` is all of it, and from an older service.
       */
      fullReport: z.string().optional(),
      /** Files the run changed, relative to the project's folder. */
      files: z.array(z.string()),
      /**
       * The session the run belongs to: the drawer opens it, and follows its step lines while
       * the task runs (design §3.5). Absent from an older service.
       */
      sessionId: z.string().optional(),
      /**
       * The web pages the run read (ADR 0107), by address with their title, and those it could
       * not read with why in words (`refused`). Absent when it read none, and from an older
       * service.
       */
      webSources: z
        .array(
          z.object({
            url: z.string(),
            title: z.string().nullable(),
            refused: z.string().nullable(),
            /** helpers-visible (HL-16): read by the run's helper, shown "(read by its helper)". */
            byHelper: z.literal(true).optional(),
            /**
             * F8: a part of a long page read from this character on (absent: from its start).
             * The drawer lists the page once with where its parts started ("from character
             * 12,000"), so a run that read on is not taken for one that read it again.
             */
            offset: z.number().int().positive().optional(),
          }),
        )
        .optional(),
      /**
       * C5-left-1, CS-6 (d1109-cred-screens): a run the policy moved to another credential than
       * the stopped first choice: 'On your API key after your subscription's limit · $0.43'.
       * Absent for any other run, and from an older daemon.
       */
      switchLine: z.string().optional(),
    }),
  ),
  /** The critic's last review in words, null when none. */
  review: z
    .object({
      id: z.string(),
      verdict: z.string(),
      summary: z.string(),
      /** What the critic still asks for (open findings), in its words. */
      open: z.array(z.string()),
      /**
       * "Reviewed and tried" / "Reviewed" when the review accepted the work (ADR 0104); null
       * otherwise. Absent from an older service.
       */
      check: TaskCheck.nullable().optional(),
      /**
       * F24 (U-104): the points the accepting review left, at most three, the most serious
       * first, in its words; an earlier one it closed without naming it fixed ends "(from an
       * earlier review)". Absent when it left none, and from an older service.
       */
      points: z.array(z.string()).optional(),
      /** "and 2 more in the review": the points and notes not listed; absent when none. */
      pointsMore: z.string().optional(),
      /** What was run and tried for this review; absent from an older service or review. */
      evidence: TaskReviewEvidence.optional(),
    })
    .nullable(),
  /** Inbox cards about this task that are still open. */
  cards: z.array(z.object({ requestId: z.string(), question: z.string() })),
  /**
   * skills-agents (SK-32): the skills its next run would get now, by name, sorted, as the plan
   * card said them: those the plan named for it that are still on for its specialist, or every
   * one on when it named none; [] for none; null when its specialist has none on (and for the
   * person's own task). The drawer says "Skills: release-notes" first, nothing when none.
   * Absent from an older daemon.
   */
  skills: z.array(z.string()).nullable().optional(),
  /**
   * helpers-visible (HL-11, ADR 0125): the helpers the task's runs asked, oldest first, in words:
   * who asked, for what, on which model, what it cost and how long it took, how it ended, whether
   * it could run checks, what the asker kept of it (HL-12) and the text it returned. The drawer's
   * "Helpers" section, below "Skills:". Absent when none, and from an older daemon.
   */
  helpers: z
    .array(
      z.object({
        runId: z.string(),
        /** The asker in words: "coder". */
        asker: z.string(),
        /** What it was asked, one line ("Draft unit tests for parseDate in src/date.ts"). */
        ask: z.string(),
        /** "Haiku", "Sonnet", "Opus"; null for a model of another name. */
        model: z.string().nullable(),
        cost: Money,
        durationMs: z.number().int().nullable(),
        /** "Working", "Finished", "Stopped at its cap of $0.30", "Stopped", "Ran out of time", "Failed". */
        ended: z.string(),
        /** "Could not run checks here: no container sandbox", "Ran 3 commands without error", "Ran no checks". */
        checks: z.string(),
        /** "Used: 34 of 41 lines kept", "Not used: <its reason>", "Not said", "Not known yet". */
        used: z.string(),
        /** The text it returned (its answer and its draft's patch), as its asker read it; null when none. */
        returned: z.string().nullable(),
      }),
    )
    .optional(),
});
export type TaskDetailView = z.infer<typeof TaskDetailView>;

export const MILESTONE_STATUSES = ["planned", "active", "done", "cancelled"] as const;

export const MilestoneView = z.object({
  id: z.string(),
  projectId: z.string(),
  name: z.string(),
  successCriteria: z.array(z.string()),
  /** A calendar date (YYYY-MM-DD) or null. */
  targetDate: z.string().nullable(),
  status: z.enum(MILESTONE_STATUSES),
  orderIndex: z.number().int(),
  /** Reason for the last change, with its author (spec B.5): "" on a row never changed. */
  reason: z.string(),
  authorAgent: z.string().nullable(),
  authorHuman: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  version: z.number().int(),
});
export type MilestoneView = z.infer<typeof MilestoneView>;

/** Milestone target dates are calendar dates, the way the Timeline tab reads them. */
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * `POST /milestones/:id` (spec B.5): a change to a milestone made from the app. The reason is
 * the human's words and is required; the daemon records it on the row with the human as
 * author and the version check, so a stale `version` is a 409 conflict.
 */
export const ChangeMilestoneBody = z.object({
  version: z.number().int(),
  reason: z.string().trim().min(1).max(500),
  name: z.string().trim().min(1).max(200).optional(),
  successCriteria: z.array(z.string().trim().min(1)).max(50).optional(),
  targetDate: z.string().regex(DATE_ONLY, "a calendar date, YYYY-MM-DD").nullable().optional(),
  status: z.enum(MILESTONE_STATUSES).optional(),
});
export type ChangeMilestoneBody = z.infer<typeof ChangeMilestoneBody>;

/** `POST /projects/:id/plan` (spec B.6): the rows the plan became. */
export const PlanProjectView = z.object({
  /** Milestones written by this call, in order; one at most in small-project mode. */
  milestones: z.array(MilestoneView),
  /**
   * Small-project mode: the project's open milestone the tasks joined instead of a new one, as
   * it stands after `merged` was applied; null when this call created a milestone.
   */
  reusedMilestone: MilestoneView.nullable(),
  /**
   * What joining added to `reusedMilestone`: the plan's success criteria it did not have yet
   * (plan order, once each) and the plan's target date when later than its own, else null; the
   * milestone keeps its name. Null when nothing was added or a milestone was created.
   */
  merged: z
    .object({ successCriteria: z.array(z.string()), targetDate: z.string().nullable() })
    .nullable(),
  /** Tasks written by this call, dependencies before dependants. */
  tasks: z.array(TaskView),
});
export type PlanProjectView = z.infer<typeof PlanProjectView>;

export const RunView = z.object({
  id: z.string(),
  taskId: z.string().nullable(),
  taskTitle: z.string().nullable(),
  sessionId: z.string(),
  specialist: z.string(),
  model: z.string(),
  provider: z.string(),
  effort: z.string(),
  promptVersion: z.string(),
  billingSourceId: z.string().nullable(),
  tokensIn: z.number().int(),
  tokensOut: z.number().int(),
  cost: Money,
  ttftMs: z.number().nullable(),
  durationMs: z.number().nullable(),
  outcome: z.string(),
  verdict: z.string().nullable(),
  reviewId: z.string().nullable(),
  prUrl: z.string().nullable(),
  createdAt: z.string(),
});
export type RunView = z.infer<typeof RunView>;

export const SessionView = z.object({
  id: z.string(),
  agentId: z.string(),
  agentName: z.string(),
  projectId: z.string().nullable(),
  trigger: z.string(),
  status: z.string(),
  startedAt: z.string().nullable(),
  endedAt: z.string().nullable(),
  budgetCap: Money,
  spent: Money,
  stepCap: z.number().int(),
  steps: z.number().int(),
  currentTask: z.object({ id: z.string(), title: z.string(), specialist: z.string() }).nullable(),
  /** Every task whose agent works now (ADR 0136), in the order they began. */
  currentTasks: z
    .array(z.object({ id: z.string(), title: z.string(), specialist: z.string() }))
    .optional(),
  summary: z.string(),
  handoff: z.unknown().nullable(),
  runner: z.string(),
  /**
   * Why the session ended (`handoff.stop_reason`): `completed`, `you` (Stop now), `stop_all`,
   * `quit`, `interrupted` (a dead process, ended at the next start), `stopped_after_task`, ...;
   * null while it runs. Optional: the shared state service's rows do not carry it.
   */
  stopReason: z.string().nullable().optional(),
  /**
   * The status in the person's words (design §3.7): "Working", "Done", "Stopped by you",
   * "Interrupted: Forerunner closed", "Stopping after this task". Optional as `stopReason`.
   */
  statusText: z.string().optional(),
  /**
   * The plan from a brief's planning call (d1109-sessions): its page is titled "<project> ·
   * planning at 14:05" and lists no tasks. Absent from an older daemon.
   */
  planning: z.boolean().optional(),
  /**
   * C5-left-1, CS-6 (d1109-cred-screens): a session that moved to another credential than the
   * stopped first choice, from its log's first switch and the ledger: 'On your API key since
   * 14:20 (your subscription's limit): $0.42 so far.' while it works, 'Your API key took over
   * at 14:20 (your subscription's limit): $0.42 of $0.62.' once it ended; null when it
   * never moved. Absent from an older daemon.
   */
  switchLine: z.string().nullable().optional(),
  /**
   * w8h-own-devices-rest (W8g-od2-sessionpage): a working session another of the person's
   * devices runs (the other computer, the cloud runner), which this computer cannot stop:
   * 'running' while that device was seen within the claim's TTL, 'gone' when it was not; `text`
   * is the sentence Stop on it answers ('This session runs on your other computer, not on this
   * one, so it keeps running.', or when its computer was last seen and what ends its session).
   * A gone one's `statusText` reads 'On your other computer, last seen at 09:05'. The page then
   * offers no Stop after this task and no Stop now. Absent: this computer's session, an ended
   * one, or an older daemon.
   */
  elsewhere: z.object({ state: z.enum(["running", "gone"]), text: z.string() }).optional(),
  /**
   * d1109-run-visible (V-5): a session that ended to wait for its Claude credential says what
   * comes next, in one block: it goes on by itself ('Waiting until 15:40 (your subscription's
   * limit), then it goes on with "B" and 1 more.', `cancel`), a Start is kept for the reset
   * ('Starts again at 15:40 with "B" and 1 more.', `cancel`), or nothing is kept ('Stopped to wait
   * for your subscription's limit until 15:40: "B" and 1 more wait.', `continue`: the Start dialog
   * with `continues` and what is left of its budget). Null when it did not end so, or once a later
   * session of its project began. Absent from an older daemon.
   */
  waitBlock: z
    .object({
      state: z.enum(["goes_on", "starts_again", "stopped"]),
      text: z.string(),
      action: z.enum(["cancel", "continue"]),
      explain: z.string(),
      projectId: z.string(),
      budgetLeft: Money,
      /**
       * d1109-cred-screens (CS-7): while the one ask card of its stop is open, "Answer" opening
       * it beside Cancel; l4-cred-screens (L4-creds-18): for the share's wait, "Change the
       * allowance" opening Settings. Absent otherwise (and from an older daemon).
       */
      answer: z.object({ label: z.string(), to: z.string() }).optional(),
    })
    .nullable()
    .optional(),
});
export type SessionView = z.infer<typeof SessionView>;

/**
 * One row of a project's Sessions list (d1109-sessions, ADR 0116; `GET /projects/:id/sessions`):
 * every word is the daemon's. Line 1 is `gist`; line 2 is when (the screen's clock), how long
 * (`durationMs`, null while it works), `countsWords`, `endedWords`, `spentWords` and `startedBy`,
 * each left out when empty.
 */
export const ProjectSessionRowView = z.object({
  id: z.string(),
  startedAt: z.string().nullable(),
  endedAt: z.string().nullable(),
  /** How long it worked; for a session a dead process left, to the last thing it logged. */
  durationMs: z.number().nullable(),
  working: z.boolean(),
  planning: z.boolean(),
  /** What it did in one sentence of at most 100 characters; a working one, what it does now. */
  gist: z.string(),
  tasks: z.object({
    done: z.number().int(),
    failed: z.number().int(),
    paused: z.number().int(),
    /**
     * fixup-w8-l4-leftovers (L4i-left-31): done tasks whose review waits for room, counted
     * apart from `paused` ("1 review waits for room"); absent when none.
     */
    reviewWaits: z.number().int().optional(),
    needsYou: z.number().int(),
    cancelled: z.number().int(),
    /** An older row's tasks left waiting for the person ("2 left for you"). */
    leftForYou: z.number().int(),
  }),
  /** "2 done, 1 failed"; "" when it ended none. */
  countsWords: z.string(),
  /** How it ended ("Done", "Stopped by you", "Interrupted: Forerunner closed"); null while it works. */
  endedWords: z.string().nullable(),
  /** The cost ledger's figure for the session, as booked, read when shown. */
  spent: Money,
  /** "$0.80 on your API key", "$0.40 so far on your API key". */
  spentWords: z.string(),
  /** Why it started when the person did not press Start ("started on its schedule"), else null. */
  startedBy: z.string().nullable(),
  /**
   * w8h-own-devices-rest (W8g-od2-pulse): a working session another of the person's devices runs:
   * 'running' while that device was seen within the claim's TTL, 'gone' when it was not (the gist
   * then says when it was last seen, its length stops there, and nothing pulses). Absent: this
   * computer's session, an ended one, or an older daemon.
   */
  elsewhere: z.enum(["running", "gone"]).optional(),
});
export type ProjectSessionRowView = z.infer<typeof ProjectSessionRowView>;

export const ProjectSessionsView = z.object({
  projectId: z.string(),
  /** How many sessions the list holds in all (no total of money: the Costs tab has totals). */
  count: z.number().int(),
  /** The sessions working now, on the first page only. */
  working: z.array(ProjectSessionRowView),
  /** Ended sessions, newest first by start. */
  rows: z.array(ProjectSessionRowView),
  /** The cursor of the next page (`?before=`), null on the last. */
  next: z.string().nullable(),
  /** "Chat about this project: $0.30." when chat about it cost anything; first page only. */
  chat: z.object({ spent: Money, words: z.string() }).nullable(),
  /**
   * d1109-onerepo-join (OJ-10): the projects closed into this one by Make one project, whose
   * sessions stayed where they ran: '"Kite club" had 3 sessions before it joined.' with Open (its
   * own Sessions list); first page only, none without sessions. Absent from an older daemon.
   */
  joined: z
    .array(
      z.object({
        projectId: z.string(),
        name: z.string(),
        count: z.number().int(),
        words: z.string(),
      }),
    )
    .optional(),
});
export type ProjectSessionsView = z.infer<typeof ProjectSessionsView>;

/** A task a session worked on (`GET /sessions/:id/tasks`, the session page's "Tasks in this session"). */
export const SessionTaskView = z.object({
  id: z.string(),
  title: z.string(),
  projectId: z.string(),
  /** What happened to it in this session: "Done", "Failed", "Paused at its budget of $0.40". */
  here: z.string(),
  /** Its status now, when that differs ("Done"); null when it is still what happened here. */
  now: z.string().nullable(),
  /** What this session spent on it (the ledger's rows for the session and the task). */
  spent: Money,
  /** "$0.40", "less than $0.01"; empty when this session spent nothing on it. */
  spentWords: z.string(),
});
export type SessionTaskView = z.infer<typeof SessionTaskView>;

export const SessionTasksView = z.object({
  sessionId: z.string(),
  projectId: z.string().nullable(),
  tasks: z.array(SessionTaskView),
});
export type SessionTasksView = z.infer<typeof SessionTasksView>;

export const EventView = z.object({
  id: z.string(),
  sessionId: z.string(),
  seq: z.number().int(),
  type: z.string(),
  /** Human-readable line for the live view. */
  text: z.string(),
  payload: z.unknown(),
  cost: Money,
  /**
   * live-early (W8j-lce-retrylogcost): the figure the person's line shows when it differs from
   * the event's own `cost`: a critic's line that tells a run that could not do the work also
   * shows that run's spend (its own line is a detail). Details shows `detailCost`, else `cost`.
   */
  lineCost: Money.optional(),
  /**
   * fixup live-early (B2): the figure the line shows under Details when it differs from `cost`: a
   * line that names a review whose own line ("Critic review of the work … $x.") is in the log
   * (the critic's verdict, the session review's line) shows only what is beyond that review's
   * cost, so each figure is on one line and Details adds up to the session's spend too.
   */
  detailCost: Money.optional(),
  at: z.string(),
  /** Escalations and warnings are highlighted. */
  level: z.enum(["info", "warning", "escalation", "error"]),
  /**
   * Who the line is for (design §3.7): `person` lines are the session's log by default (a
   * task started, what it changed, how it ended, what the critic said, what needs you);
   * `detail` lines (the brief, memory, peers, each tool step, notifications) are under Details.
   */
  audience: z.enum(["person", "detail"]),
  /**
   * d1109-selftasks-chat (SC-6; the owner's D7: "each change shown with one Undo"): on a change
   * line, the change log row it names, whether its Undo works now (`undoable`), else why not in
   * words (`undoBlocked`), and whether it was undone. Read when the log is read.
   */
  changeId: z.string().optional(),
  undoable: z.boolean().optional(),
  undoBlocked: z.string().nullable().optional(),
  undone: z.boolean().optional(),
  /**
   * l4-chat-carried (L4-selftasks-129): on an undone change line, the undo's own sentence (its
   * change log row's), so a reload reads it as the click did, never "Undone." alone.
   */
  undoneSentence: z.string().optional(),
});
export type EventView = z.infer<typeof EventView>;

export const MessageView = z.object({
  id: z.string(),
  fromAgentId: z.string(),
  fromAgentName: z.string(),
  toAgentId: z.string().nullable(),
  toHumanId: z.string().nullable(),
  projectId: z.string().nullable(),
  taskId: z.string().nullable(),
  type: z.string(),
  body: z.string(),
  requiresAck: z.boolean(),
  deliveredAt: z.string().nullable(),
  readAt: z.string().nullable(),
  actedAt: z.string().nullable(),
  createdAt: z.string(),
  /**
   * l4-starts-sessions (L4-money-207, design §5's crash example): the restart's Update about an
   * interrupted session offers Continue while its released work can still run: the person's
   * Start that goes on with that session (POST /sessions with `continues`, the Start dialog
   * first), with what is left of its budget. Absent on other Updates and from an older daemon.
   */
  action: z
    .object({
      kind: z.literal("continue"),
      label: z.string(),
      explain: z.string(),
      projectId: z.string(),
      sessionId: z.string(),
      budgetLeft: Money,
    })
    .optional(),
});
export type MessageView = z.infer<typeof MessageView>;

/** Where a task runs and why (U-078, the credential chooser; `session/credential-choice.ts`). */
export const CredentialRunsOn = z.object({
  /** The credential kind: `api_key`, `subscription`, `plan_credits`. */
  kind: z.string(),
  /** The sentence the plan card, New task and Settings show; null when there is nothing to say. */
  line: z.string().nullable(),
});
export type CredentialRunsOn = z.infer<typeof CredentialRunsOn>;

export const HumanRequestView = z.object({
  id: z.string(),
  projectId: z.string().nullable(),
  projectName: z.string().nullable(),
  taskId: z.string().nullable(),
  /**
   * The title of the task the request is about (U-073: every card names its task and its
   * project); null when it names no task or in an answer's echo. `GET /inbox` fills it; absent
   * from a service older than the field.
   */
  taskTitle: z.string().nullable().optional(),
  sessionId: z.string().nullable(),
  kind: z.string(),
  why: z.string(),
  steps: z.array(z.string()),
  options: z.array(z.string()),
  blocking: z.boolean(),
  risk: z.enum(["low", "medium", "high"]),
  changeCard: z.unknown().nullable(),
  status: z.string(),
  answer: z.unknown().nullable(),
  createdAt: z.string(),
  version: z.number().int(),
  /**
   * Design §3.8: the card as the Inbox shows it (`daemon/request-words.ts`): a title naming its
   * task, one or two sentences of what and why, each option with its consequence line, a text
   * box only where free text is accepted, the longer detail apart, and once answered the line
   * of what happens next. Absent from a service older than the fields: the Inbox then words
   * the card from `why` and `options`.
   */
  title: z.string().nullable().optional(),
  body: z.string().nullable().optional(),
  choices: z
    .array(
      z.object({
        label: z.string(),
        explain: z.string().nullable(),
        tone: z.enum(["primary", "secondary", "danger"]),
        confirm: z.string().nullable(),
        input: z.enum(["note", "text"]).nullable(),
        /** The line the card shows while this answer is sent (L-20); absent: none. */
        working: z.string().nullable().optional(),
      }),
    )
    .optional(),
  links: z
    .array(z.object({ label: z.string(), to: z.string(), explain: z.string().nullable() }))
    .optional(),
  reply: z.enum(["none", "text", "form"]).optional(),
  details: z.array(z.string()).optional(),
  /** d1109-selftasks-chat (SC-9): the details are the card's subject: shown open. */
  openDetails: z.boolean().optional(),
  /**
   * Items the card lists whole under its body, each list with its label: a paused run's "Where it
   * stopped" and "Left to do" (L3-research-2; run together into one sentence they were cut in
   * mid-phrase). Absent on other cards and from an older daemon.
   */
  lists: z.array(z.object({ label: z.string(), items: z.array(z.string()) })).optional(),
  outcome: z.string().nullable().optional(),
  /**
   * d1109-run-visible (V-6): the answer readied work that runs at the person's next Start
   * (`run-words.ts` `startOfferOf`): the Inbox's Done line offers Start for the card's project
   * while no session of it runs. Absent otherwise and from an older daemon.
   */
  startOffer: z.boolean().optional(),
  answeredAt: z.string().nullable().optional(),
  /**
   * l4-starts-sessions (L4-money-202): a card with the questions form (`reply: 'form'`): its
   * button and the line under it, what pressing it does now ("The task goes on with your
   * answers; it runs at your next Start."). Absent on other cards and from an older daemon.
   */
  submit: z.object({ label: z.string(), explain: z.string() }).nullable().optional(),
  /** Answers that came after their task moved on: "Redo with these answers" (design §3.8). */
  followUp: z
    .object({
      label: z.string(),
      explain: z.string(),
      action: z.enum(["redo", "reopen", "try_again"]),
    })
    .nullable()
    .optional(),
  /**
   * An open plan card's tasks as this install would run them now (U-078, the credential
   * chooser; C-68), by the plan's key (the title when it has none): `specialist` the registry's
   * name for who the plan names (null for the person and for "the agent chooses"), `unknown` the
   * name as planned when this install has no specialist of that name (the task would wait for
   * the person), `runsOn` where it runs and why. Absent on other cards and from an older daemon.
   */
  planTasks: z
    .array(
      z.object({
        key: z.string().nullable(),
        title: z.string(),
        specialist: z.string().nullable(),
        unknown: z.string().nullable(),
        runsOn: CredentialRunsOn.nullable(),
        /**
         * What the task is estimated to cost now, as the Start dialog prices it once written
         * (the learned estimate over the plan's figure; the leftovers of wave 7); 0 for the
         * person's questions; null for a task the first session does not plan. Absent from an
         * older service (the card then shows the plan's own figure).
         */
        estimateUsdMicro: z.number().int().nullable().optional(),
        /**
         * w8g-start-tail (W8g-sm2-rate): `estimateUsdMicro` as money, the figure the card shows;
         * null where `estimateUsdMicro` is. Absent from an older service.
         */
        estimate: Money.nullable().optional(),
        /**
         * W15B-07: a limit of this project's that leaves the task unable to do its work as
         * planned, in one sentence for the card ("Reads no website: this project's "only these
         * websites" list is empty. ..."); null when none. Absent from an older service.
         */
        note: z.string().nullable().optional(),
        /**
         * D4 (d1109-oversize-start): the task's figure alone is more than the project's session
         * work budget, in one sentence for the card ("More than a session's work budget ($4.00): it pauses with its work kept and asks you to continue."); null when it fits.
         * Absent from an older service.
         */
        oversized: z.string().nullable().optional(),
        /**
         * ADR 0136: the titles of the plan's tasks it runs at the same time as; absent when it
         * runs alone, and from an older service.
         */
        beside: z.array(z.string()).optional(),
        /**
         * skills-agents (SK-26, SK-32): the skills the task's run would get now, by name, sorted:
         * those the plan names for it that are on for its specialist in the project, or every one
         * on when it names none; [] for none. The card says "Skills: release-notes", nothing
         * when none. Absent when its specialist has none on and the plan names none (and for the
         * person's questions), and from an older service.
         */
        skills: z.array(z.string()).nullable().optional(),
        /**
         * SK-26: the names the plan gave the task that are not on for its specialist, in one
         * sentence ("pdf is not switched on for the writer in this project, so this task goes
         * without it."). Absent when none, and from an older service.
         */
        skillsNote: z.string().nullable().optional(),
      }),
    )
    .nullable()
    .optional(),
  /**
   * d1109-cred-screens (CS-4): an open plan card's foot line of which Claude does the work,
   * computed when shown ("If your subscription runs out, you are asked before your API key is
   * used."; while the first choice is out "Your subscription is at its limit until 15:40: you
   * are asked before your API key is used."); null with one credential saved. Absent on other
   * cards and from an older daemon.
   */
  planCredentialLine: z.string().nullable().optional(),
  /**
   * helpers-core (HL-8, ADR 0125): an open plan card's sentence for each specialist of its tasks
   * that may use helpers here, as the Start dialog says it (`StartCheckView.helpers`). Absent
   * when none (helpers not offered), on other cards and from an older daemon.
   */
  planHelpers: z.array(z.string()).optional(),
});
export type HumanRequestView = z.infer<typeof HumanRequestView>;

export const InboxView = z.object({
  /** The open requests, then (design §3.8 "Answered") the ones answered or withdrawn lately. */
  requests: z.array(HumanRequestView),
  messages: z.array(MessageView),
  blockingCount: z.number().int(),
  /**
   * Every open card that waits on the person (design §3.8: nothing else counts as "needs you"):
   * the Inbox's count, the header's badge and the sum of Home's per-project counts plus the
   * cards of no project. Absent from an older service (the screens then use `blockingCount`).
   */
  needsYouCount: z.number().int().optional(),
  /**
   * Finished work that waits for the person's Merge, one line per project ("2 pull requests wait
   * for you to merge."), under Needs you; it is no card, so the counts leave it out. Absent from
   * the state service and an older daemon.
   */
  mergesWaiting: z
    .array(z.object({ projectId: z.string(), projectName: z.string(), words: z.string() }))
    .optional(),
});
export type InboxView = z.infer<typeof InboxView>;

export const CostBucket = z.object({
  key: z.string(),
  label: z.string(),
  cost: Money,
  runs: z.number().int(),
  accepted: z.number().int().nullable(),
  /**
   * L4-money-301: the work runs the critic or the failure ladder judged: a run that paused (its
   * budget, the session's wrap-up) and that a later run of the same task continued is one try
   * with it, never a try the critic did not accept (ADR 0112 point 5). "Accepted" is read
   * against it. Absent from an older service (the screens then read `runs`).
   */
  tries: z.number().int().optional(),
  /**
   * W8b-left-23: the tries in progress, a paused run that no run continued yet (before the
   * period's end): read as "1 waiting to go on", never as a try the critic did not accept
   * ("0 / 1 (0%)"). Left out of `tries`. Absent from an older service.
   */
  waiting: z.number().int().optional(),
});
export const CostView = z.object({
  totals: Money,
  planUsageShare: z.number().nullable(),
  byModel: z.array(CostBucket),
  bySpecialist: z.array(CostBucket),
  byTask: z.array(CostBucket),
  byProject: z.array(CostBucket),
  savings: z.object({
    compressionTokens: z.number().int(),
    cacheTokens: z.number().int(),
    compression: Money,
    cache: Money,
  }),
  from: z.string(),
  to: z.string(),
  /**
   * d1109-onerepo-join (OJ-07): for a project's costs, what each project closed into it spent
   * before it joined, as booked (its rows stay booked to it): 'Spent in "Kite club" before it
   * joined: $3.20'. Absent without one.
   */
  joinedSpend: z
    .array(z.object({ projectId: z.string(), name: z.string(), spent: Money, words: z.string() }))
    .optional(),
  /**
   * CS-9 (d1109-cred-screens, CE-11's CostView.byCredential): the window's spend by the kind of
   * credential that paid it, largest first, adding up to `totals`: 'Your API key: $1.20',
   * 'Your Claude subscription: $2.10 (estimate, 12% of its allowance)'. Absent from an older
   * daemon.
   */
  byCredential: z
    .array(
      z.object({
        kind: z.string(),
        cost: Money,
        share: z.number().nullable(),
        words: z.string(),
      }),
    )
    .optional(),
});
export type CostView = z.infer<typeof CostView>;

export const ChatRequestBody = z.object({
  humanId: z.string(),
  agentId: z.string(),
  projectId: z.string().optional(),
  text: z.string().min(1),
  source: z.enum(["text", "voice", "phone"]).optional(),
  /**
   * The line was typed in a project's own Chat tab (U-056): its `projectId` is the turn's
   * project, whatever the active project is. Elsewhere (the conversation panel, voice, the
   * phone) the active project the registry recorded applies, so every channel uses one.
   */
  projectTab: z.boolean().optional(),
  /**
   * C5-left-3 (d1109-cred-screens, CE-9): the person's "Use API key" under a hold reply: this
   * one question may go to the next credential at the stop (no grant, no card, never a job).
   */
  oneOff: z.boolean().optional(),
  /**
   * l4-cred-screens (L4-creds-19): with `oneOff`, the held turn the press answers (its id): the
   * answer takes that turn's place, so the question shows once and reaches the model once, with
   * no hold reply before it. Ignored unless that turn is the conversation's newest held one with
   * the same words.
   */
  heldTurn: z.string().optional(),
  /**
   * ADR 0129: the id of the change this answers, when the line is the press of Yes or No under its
   * question. The press answers that change or none; a typed yes answers the question right above.
   */
  card: z.string().optional(),
  /**
   * The question on the screen when the person wrote the line (its change's id), null for none: a
   * typed yes answers that one alone, and with another waiting that one is asked first.
   */
  shown: z.string().nullable().optional(),
});
export type ChatRequestBody = z.infer<typeof ChatRequestBody>;

/** C5-left-3: the one-off press under a hold reply, with its consequence line. */
export const ChatOneOffView = z.object({ label: z.string(), explain: z.string() });

/**
 * w8f-chat-tail (L4-chat-104, W8e-left-76): a place in the app a reply points to, as a link under
 * it: its words ("Open Site", "Open Settings") and its path in the app ("/projects/<id>",
 * "/settings#accounts"); never an address outside the app. Absent from an older daemon.
 */
export const ChatLinkView = z.object({ label: z.string(), to: z.string() });
export type ChatLinkView = z.infer<typeof ChatLinkView>;

/** `POST /chat/stream`'s first frame (d1109-chat-depth): the turn's id, for Stop, and when it began. */
export const ChatTurnFrame = z.object({ turnId: z.string(), startedAt: z.string() });
export type ChatTurnFrame = z.infer<typeof ChatTurnFrame>;

/**
 * `POST /chat/stream`'s step frame (d1109-chat-depth): what chat is doing now, in code-written
 * words (at most 80 characters, no id); `reset`: the text streamed so far is dropped (no turn
 * sends it since ADR 0129: an answer that was shown is never taken back).
 */
export const ChatStepFrame = z.object({
  text: z.string(),
  at: z.string(),
  reset: z.boolean().optional(),
});
export type ChatStepFrame = z.infer<typeof ChatStepFrame>;

/** `POST /chat/turns/:id/stop` (d1109-chat-depth): false when the turn had ended already. */
export const ChatStopView = z.object({ stopped: z.boolean() });
export type ChatStopView = z.infer<typeof ChatStopView>;

/** `POST /chat/turns/:id/answer-now` (d1109-chat-depth): false when the turn had ended. */
export const ChatAnswerNowView = z.object({ done: z.boolean() });
export type ChatAnswerNowView = z.infer<typeof ChatAnswerNowView>;

export const ChatActionView = z.object({
  /** The command name(s) that ran ("project.switch+budget.set"), or "undo". */
  kind: z.string(),
  summary: z.string(),
  /** The change log id. */
  id: z.string().optional(),
  /** The change log id while the change can still be undone (POST /changes/:id/undo). */
  undoToken: z.string().nullable().optional(),
});
export type ChatActionView = z.infer<typeof ChatActionView>;

/** The change card read back by chat or voice; the human answers with a yes, a tap or the device. */
export const ChatPendingView = z.object({
  /** The pending change's id (also its HumanRequest row; POST /commands/:id/confirm). */
  id: z.string(),
  readback: z.string(),
  /** The card's cost impact (0 when it has none). */
  estimate: Money,
  commands: z.array(z.string()),
  decision: z.enum(["needs_yes", "needs_device"]).nullable(),
});
export type ChatPendingView = z.infer<typeof ChatPendingView>;

/**
 * A record a chat reply rests on (d1109-chat-recall, ADR 0114): one the reply names among those
 * recall_open opened in its turn, with where the person opens it (the task drawer, the session's
 * page, the Inbox's Answered list, the Overview's decision, the Changes page, the Docs tab).
 * d1109-chat-depth draws the reply's From line from it.
 */
export const RecordSourceView = z.object({
  /** session, task, card, decision, lesson, document, change, spending or conversation. */
  kind: z.string(),
  title: z.string(),
  /** Its date in the person's words ("4 Nov"). */
  date: z.string(),
  /** The app's own path that opens it; null when nothing does. */
  link: z.string().nullable(),
});
export type RecordSourceView = z.infer<typeof RecordSourceView>;

/** One change of a turn: a plain sentence, and `changeId` for its Undo while `canUndo`. */
export const ConversationActionView = z.object({
  kind: z.string(),
  sentence: z.string(),
  changeId: z.string().nullable(),
  canUndo: z.boolean(),
  /**
   * The session a start began (phase E: the chat's start waits for its run, as the Start dialog
   * does), which the turn links; null for any other change. Optional for a daemon from before.
   */
  sessionId: z.string().nullable().optional(),
});
export type ConversationActionView = z.infer<typeof ConversationActionView>;

/**
 * One turn of a conversation as the Chat tab and Talk show it (design §3.9): what the person
 * said and the reply, with the changes it made (each with whether its Undo still works) and
 * the read-back it showed, if any.
 */
export const ConversationTurnView = z.object({
  /** The turn's transcript id. */
  id: z.string(),
  /** When the person said it (ISO-8601 UTC). */
  at: z.string(),
  said: z.string(),
  /** How it was said: "text", "voice" or "phone". */
  source: z.string(),
  reply: z
    .object({
      /** The reply, without a read-back (that is `readback`). */
      text: z.string(),
      /** The changes it made, each a plain sentence; `changeId` for Undo while `canUndo`. */
      actions: z.array(ConversationActionView),
      question: z.object({ text: z.string(), options: z.array(z.string()) }).nullable(),
      /** A reply about the app (no Claude key, a refusal), not an answer. */
      notice: z.boolean(),
      /** The change it read back for a yes; null when it read back none. */
      readback: z.string().nullable(),
      /** That change still waits for the yes (it is `ConversationView.waiting`). */
      waiting: z.boolean(),
      /**
       * What became of the read-back: still waiting, answered yes or no, or not answered in time
       * (expired, or dropped for a newer change); null when the reply read back none.
       */
      card: z.enum(["waiting", "yes", "no", "expired"]).nullable().optional(),
      /** The records the reply rests on (d1109-chat-recall), at most three; absent for none. */
      sources: z.array(RecordSourceView).optional(),
      /** The muted line under the answer: "14 s · $0.03", or "You stopped this answer: $0.02 spent.". */
      footer: z.string().nullable().optional(),
      /**
       * C5-left-3: under the newest hold reply, "Use API key" with 'Answers this question on your
       * API key: about $0.02.'; null otherwise. Absent from an older daemon.
       */
      oneOff: ChatOneOffView.nullable().optional(),
      /** w8f-chat-tail (appended): where the reply points in the app; null for none. */
      link: ChatLinkView.nullable().optional(),
    })
    .nullable(),
  /** d1109-chat-depth: Forerunner closed before answering this line (a restart cut it off). */
  interrupted: z.boolean().optional(),
  /** d1109-chat-depth: the answer to this line failed while Forerunner ran. */
  failed: z.boolean().optional(),
  /** With no reply: what it had changed before it was cut off (ADR 0129), as `reply.actions`. */
  did: z.array(ConversationActionView).optional(),
});
export type ConversationTurnView = z.infer<typeof ConversationTurnView>;

/**
 * A project's conversation (`GET /projects/:id/conversation`), or the one outside any project
 * (`GET /conversation`): the newest turns, oldest first, and the change waiting for a yes.
 * Stored by the daemon, so a reload, a restart, the Chat tab and Talk show the same.
 */
export const ConversationView = z.object({
  projectId: z.string().nullable(),
  turns: z.array(ConversationTurnView),
  waiting: ChatPendingView.nullable(),
  /**
   * ADR 0129: what an agent did with the person's messages to it, each after the turn that was
   * the newest then (`afterTurn` null: before the first one shown): it read one (`read`), it
   * answered (`answer`, its own words, shown as text and never as formatting or links), or its
   * task ended first (`missed`). Absent from an older daemon.
   */
  agentLines: z
    .array(
      z.object({
        id: z.string(),
        at: z.string(),
        afterTurn: z.string().nullable(),
        kind: z.enum(["read", "answer", "missed"]),
        taskId: z.string(),
        title: z.string(),
        text: z.string(),
      }),
    )
    .optional(),
  /**
   * ADR 0129: the sessions the person started from this conversation that have ended, each with
   * its result, placed as `agentLines` are. Absent from an older daemon.
   */
  sessionLines: z
    .array(
      z.object({
        id: z.string(),
        at: z.string(),
        afterTurn: z.string().nullable(),
        sessionId: z.string(),
        text: z.string(),
      }),
    )
    .optional(),
  /**
   * d1109-chat-depth: the turn being answered now, so a reload or the other surface shows the same
   * waiting line and Stop: its id, what it does now (null before its first step) and since when.
   * Optional for an older daemon.
   */
  answering: z
    .object({
      turnId: z.string(),
      step: z.string().nullable(),
      since: z.string(),
    })
    .nullable()
    .optional(),
});
export type ConversationView = z.infer<typeof ConversationView>;

export const ChatReplyView = z.object({
  reply: z.string(),
  actions: z.array(ChatActionView),
  pendingConfirmation: ChatPendingView.nullable(),
  /** One short question with options when the request was unclear (spec Q.2). */
  question: z.object({ text: z.string(), options: z.array(z.string()) }).nullable(),
  ttftMs: z.number().nullable(),
  cost: Money,
  transcriptId: z.string(),
  activeProjectId: z.string().nullable(),
  /** The records the reply rests on (d1109-chat-recall), at most three; absent for none. */
  sources: z.array(RecordSourceView).optional(),
  /** The muted line under the answer: its time and cost, or the stopped line. */
  footer: z.string().nullable().optional(),
  /** C5-left-3: the hold reply's one-off press; null otherwise. Absent from an older daemon. */
  oneOff: ChatOneOffView.nullable().optional(),
  /** w8f-chat-tail (appended): where the reply points in the app; null for none. */
  link: ChatLinkView.nullable().optional(),
});
export type ChatReplyView = z.infer<typeof ChatReplyView>;

/**
 * What `POST /sessions` answers (409, code `killed`) while Stop all is on: what happened and
 * what to do, said as the start dialog shows it (U-077; it was a 500 with the runner's words).
 */
export const KILL_ACTIVE_START_MESSAGE =
  "Stop all is on, so no session can start. Press Resume at the top of the window, then start the session again.";

/**
 * w8f-own-devices (W8e-left-28): what `POST /sessions` answers (403, code `forbidden`) for an
 * agent id that is not one of this person's agents (another person's, or none), before anything
 * is read or written. The same words for both, so the answer tells nothing about other people.
 */
export const NOT_YOUR_AGENT_START = "That agent is not one of yours, so no session starts for it.";

/**
 * A01 (W8j-lce-budgetround, never cut: money; ADR 0008's amendment of 2026-12-09): a dollar budget a
 * person types has at most two decimals. A body's `budgetUsdMicro` off a whole cent is refused
 * in one sentence (`TWO_DECIMALS`); before, $0.015 was kept and read "$0.02".
 */
export const BudgetUsdMicro = z
  .number()
  .int()
  .nonnegative()
  .refine(isWholeCents, { message: TWO_DECIMALS });

/** Work in the cloud (ADR 0138): what Start offers beside "On this PC". */
export const CloudCheckView = z.object({
  /** A start in the cloud would do something now; else `why` says what stands in the way. */
  available: z.boolean(),
  needsKey: z.boolean(),
  why: z.string().nullable(),
  /** Which money pays: shown beside the choice, always. */
  paysLine: z.string(),
  tasks: z.array(z.object({ taskId: z.string(), title: z.string() })),
  /** A line for each reason tasks stay here. */
  leftOut: z.array(z.string()),
  suggestedLimit: Money,
});
export type CloudCheckView = z.infer<typeof CloudCheckView>;

export const StartCloudBody = z.object({
  limitUsdMicro: BudgetUsdMicro.refine((n) => n > 0),
});
export type StartCloudBody = z.infer<typeof StartCloudBody>;

export const CloudWorkAnswer = z.object({ work: CloudWorkView.nullable() });
export type CloudWorkAnswer = z.infer<typeof CloudWorkAnswer>;

export const StartSessionBody = z.object({
  agentId: z.string(),
  projectId: z.string().optional(),
  /** The session budget in micro-dollars, as the person typed it. */
  budgetUsdMicro: BudgetUsdMicro.refine((n) => n > 0).optional(),
  trigger: z.enum(["manual", "remote"]).default("manual"),
  reason: z.string().optional(),
  /**
   * The Start dialog's "Note for this session" (design §4.6): it reaches every task's brief of
   * the session it starts and is kept on its handoff. Up to 2,000 characters.
   */
  note: z.string().max(2_000).optional(),
  /**
   * d1109-starts-engine (S-10): a session's Continue: the ended session this one goes on with,
   * with the rest of its promise and its budget left (its cap less its booked spend; refused in
   * words when nothing is left). The budget sent, if any, is ignored for it.
   */
  continues: z.string().optional(),
  /**
   * d1109-cred-screens (CS-3): the Start dialog's "Use API key" while the first choice is out
   * under "ask" or "wait": the person's yes for this stop (the ask card's grant, by "start"), an
   * open ask card closed with its Done line, then the person's start (or the project's waiting
   * session goes on now). Refused in words when the policy or the facts do not allow it. Never
   * raises a budget.
   */
  useOtherCredential: z.boolean().optional(),
});
export type StartSessionBody = z.infer<typeof StartSessionBody>;

/**
 * `POST /projects/:id/continuation/cancel` (d1109-starts-engine S-10): the person's session that
 * waits to go on after its Claude credential, or a Start kept for the credential's reset, is
 * dropped; its tasks wait for the next Start. `cancelled` false: none was waiting.
 */
export const ContinuationCancelView = z.object({
  cancelled: z.boolean(),
  sentence: z.string(),
});
export type ContinuationCancelView = z.infer<typeof ContinuationCancelView>;

/**
 * The answer of `POST /sessions` (U-003): the scheduler's outcome, the start's id (what its
 * undo names), and the session the start began. `session` is null while the start is queued
 * behind a running session or deferred by quiet hours, and when the run has not created its
 * session within the wait (`SESSION_START_WAIT_MS`); the session list shows it then. `kept`
 * (d1109-starts-engine S-10, ADR 0118): the Claude credential the work needs is out (its usage
 * limit) and no session waits to go on, so the Start is kept for the reset: nothing runs now, it
 * starts once then (the person chose that time, so quiet hours do not hold it); `startId` is
 * empty, `session` null, and `sentence` says when ("A session of Quote page starts at 15:40.").
 */
export const StartSessionView = z.object({
  result: z.enum(["started", "queued", "deferred", "kept"]),
  startId: z.string(),
  session: SessionView.nullable(),
  /**
   * A waiting start (queued or deferred): how many of the agent's waiting starts come before it
   * (0: it starts when the running session ends). Waiting starts run in order, none replaced
   * (U-043). Absent for a start that began.
   */
  ahead: z.number().int().nonnegative().optional(),
  /** A kept start (S-10): when it starts, in one sentence. Absent otherwise. */
  sentence: z.string().optional(),
  /**
   * w8f-start-money (W8e-left-8, ADR 0118 amended 2026-11-30): a start that names no budget runs
   * with the project's session budget; when that is above what is left of the month's cap, the
   * cap pauses its work there, said in one sentence ("This month's cap has $1.60 left: the
   * work pauses there until you raise the cap or the month ends."). Absent otherwise (a start
   * that names a budget above what is left is refused instead).
   */
  monthPause: z.string().optional(),
});
export type StartSessionView = z.infer<typeof StartSessionView>;

// ---------------------------------------------------------------------------------------
// Next-session queue (spec J.2; U-004): notes, tasks, corrections and ideas the human leaves
// for the agent's next session. The literals mirror `QUEUE_KINDS` and `QUEUE_STATUSES` of
// @forerunner/state (this file stays importable by the browser); a test keeps them equal.

export const QUEUE_ITEM_KINDS = ["note", "task", "correction", "idea", "voice_note"] as const;
export const QUEUE_ITEM_STATUSES = ["queued", "consumed", "dismissed"] as const;

export const QueueItemView = z.object({
  id: z.string(),
  projectId: z.string(),
  humanId: z.string(),
  kind: z.enum(QUEUE_ITEM_KINDS),
  text: z.string(),
  priority: z.number().int(),
  status: z.enum(QUEUE_ITEM_STATUSES),
  consumedBySession: z.string().nullable(),
  createdAt: z.string(),
  version: z.number().int(),
});
export type QueueItemView = z.infer<typeof QueueItemView>;

export const EnqueueBody = z.object({
  kind: z.enum(QUEUE_ITEM_KINDS),
  text: z.string().trim().min(1).max(4000),
  /** 0 (lowest) to 9; the panel offers 1 to 9 and starts at 5. */
  priority: z.number().int().min(0).max(9).default(5),
});
export type EnqueueBody = z.infer<typeof EnqueueBody>;

// ---------------------------------------------------------------------------------------
// Project docs (spec G.5, K.2 Docs tab; U-005): the standard doc set as this install has it.

export const DocView = z.object({
  /** Repository-relative, as `STANDARD_DOCS` names it ("docs/decisions/" is a folder). */
  path: z.string(),
  title: z.string(),
  exists: z.boolean(),
  sizeBytes: z.number().int(),
  updatedAt: z.string().nullable(),
  /** An open critic finding names this doc as drifted. */
  drift: z.boolean(),
  /** The finding when it drifted, else where the doc was read or why it is missing. */
  note: z.string(),
  /**
   * A doc not on the repository's default branch yet that waits in one of Forerunner's docs
   * pull requests (the scaffold, the plan's docs, the status): the PR's number and link. The
   * note then says "waiting in pull request #1" (ADR 0106).
   */
  pullRequest: z.object({ number: z.number().int(), url: z.string() }).nullable().optional(),
  /**
   * A doc a together project does not have (D9, C2-left-13): it never writes docs, so the note
   * says who does and the row has no missing mark.
   */
  notWrittenHere: z.boolean().optional(),
  /**
   * w8i-carried-minor (W8e-left-78 b): the Status row before its first write (no session wrote
   * it yet): its note says where and when the status is written, so the row has no missing mark.
   */
  notYet: z.boolean().optional(),
  /**
   * w8i-carried-minor (W8e-left-78 b): the Status row's status issue on GitHub once written, for
   * its Open on GitHub link (the note says "issue #12"). Absent otherwise and from an older
   * service.
   */
  issue: z.object({ number: z.number().int(), url: z.string() }).nullable().optional(),
});
export type DocView = z.infer<typeof DocView>;

/** The repository a project is linked to, with its page (design §3.4 "Your files"). */
export const ProjectRepositoryView = z.object({
  /** `owner/name`. */
  fullName: z.string(),
  url: z.string(),
});
export type ProjectRepositoryView = z.infer<typeof ProjectRepositoryView>;

/** One pull request that waits for the person to merge it. */
export const ProjectPullRequestView = z.object({
  /**
   * A done task's work, one of Forerunner's docs PRs (scaffold, plan's docs, status), or the pull
   * request that takes a merged task's work out (`take_out`, merged-actions; `taskId` is that task)
   * or puts it back (`put_back`).
   * `cancelled` (L3-github-10): a cancelled task's pull request still open on GitHub, listed
   * under its own heading with Open and no Merge (`merge.canMerge` false, the sentence says to
   * close it there or reopen the task) until GitHub says it is closed; it waits for no merge.
   * `listed` (L4i-left-2, wave 8): a docs pull request that names no project, on the one project
   * here linked to the repository; it may be another Forerunner's or a person's, so it is listed
   * as information only, under its own heading ("Also open on GitHub"), titled "Docs pull
   * request #N", with Open and no Merge (`merge.canMerge` false, the sentence says it names no
   * project); it waits for no merge and nothing is written to it.
   */
  kind: z.enum(["task", "docs", "take_out", "put_back", "cancelled", "listed", "other"]),
  /**
   * w8-github-feed (W8-feed-2, D-W8-12): for `other`, the GitHub login whose Forerunner opened it
   * (the project's mark with a task mark this install does not own): information with Open on
   * GitHub only, never Merge, Stop or a page of this app; each Forerunner merges its own.
   */
  by: z.string().nullable().optional(),
  /**
   * w8f-feed-tail (W8e-left-60): for `other`, true when `by` is this install's own GitHub login:
   * the person's own pull request, opened on their other computer (merged there). Absent else.
   */
  yours: z.boolean().optional(),
  taskId: z.string().nullable(),
  /**
   * The task's title, or what the docs PR holds in words; for `listed`, "Docs pull request #N"
   * (it claims nothing about whose it is or what it holds).
   */
  title: z.string(),
  number: z.number().int(),
  url: z.string(),
  branch: z.string(),
  /**
   * Who checked a task's work (review, 2026-11-02: every PR was listed as "Reviewed by the
   * critic", Forerunner's docs PRs too): `critic`, the critic's last review of it accepted it;
   * `you`, the person accepted it at sign-off; `none`, it was marked done without the critic's
   * review (the card's Mark done anyway) or closed on its checks alone. Null for Forerunner's
   * docs PRs, which no critic reviews.
   */
  review: z.enum(["critic", "you", "none"]).nullable(),
  /**
   * What the Overview's Merge does for it (merge-in-app; absent from an older service):
   * `ready`, Merge is offered; `queued` / `merging`, the person pressed Merge (or the session
   * merges it) and it runs now; `waiting_checks`, it merges by itself once GitHub's checks pass, or,
   * pressed, once those of the pull requests it merges after pass (not in flight either way);
   * `left_to_you`, it waits for the person, and the sentence says why (Merge is offered when a
   * click can merge it); `blocked`, Forerunner cannot merge it here (a rule it cannot meet,
   * merge commits off, what it builds on is not accepted yet), and the sentence says what to do.
   */
  merge: z
    .object({
      state: z.enum(["ready", "queued", "merging", "waiting_checks", "left_to_you", "blocked"]),
      /** True when the row offers Merge. */
      canMerge: z.boolean(),
      /** One sentence for the row: why there is no button, or what happens; null when none is needed. */
      sentence: z.string().nullable(),
      /** The open pull requests Merge merges first, in order: what this one builds on. */
      first: z.array(z.number().int()),
    })
    .optional(),
  /**
   * Its version on this computer, made by "Open this version" (merged-actions, the owner's
   * decision of 2026-11-02, "pr_preview"): the folder and the one sentence the row says with it.
   * Absent (or null) when it has none; one pull request per project has
   * one at a time, and it goes when the pull request is merged or closed.
   */
  preview: z.object({ folder: z.string(), sentence: z.string() }).nullable().optional(),
  /**
   * W15-05 (w15-merge, wave 15): the task's folder on this computer while the merge waits for
   * what is left in it (the row's sentence says so: "#8 waits for changes left in its task's
   * folder: …"), shown with Open folder; absent (or null) otherwise. A Merge pressed on such a
   * row is kept and answered with that sentence; it goes on once the folder is clean.
   */
  folder: z.string().nullable().optional(),
  /**
   * l4-github-carried (L4-github-124 (c)): the task's pull request was rebuilt without one it
   * built on that was closed (its record says `rebuilt_without`), so the critic's review read
   * work that is no longer there: the Overview lists it apart, never under "Reviewed by the
   * critic". Absent otherwise.
   */
  rebuilt: z.boolean().optional(),
});
export type ProjectPullRequestView = z.infer<typeof ProjectPullRequestView>;

/**
 * `GET /projects/:id/github` (w8-github-feed, W8-feed-1): the 'On GitHub' block, what the other
 * Forerunners of the project say on its status issue and their pull requests, read from GitHub
 * (the status board's last good read; asking marks the project as shown, so it is read again
 * within about a minute). Names, never ids; titles quoted as data; no spend.
 */
export const OnGitHubView = z.object({
  writers: z.array(
    z.object({
      name: z.string(),
      login: z.string(),
      lapsed: z.string().nullable(),
      lines: z.array(
        z.object({
          kind: z.enum(["working", "planned", "waiting", "paused", "claude", "last", "merged"]),
          text: z.string(),
          url: z.string().nullable(),
        }),
      ),
    }),
  ),
  readLine: z.string().nullable(),
  /**
   * w8h-github-words (W8g-feed2-cutline, appended): while GitHub cannot be read (the board's
   * kept last-read-failed mark), one line that says so and since when, in the person's zone:
   * "GitHub cannot be read right now (since 14:05)."; left out once a read works, and by an
   * older service.
   */
  unreadLine: z.string().nullable().optional(),
});
export type OnGitHubView = z.infer<typeof OnGitHubView>;

/**
 * `POST /tasks/:id/take-out` (merged-actions): "Take this work out" on a merged task, a pull
 * request that reverts its merge by the way it was merged and names the done tasks that built on
 * it (`TaskTakeOut`, `loop/take-out.ts`). W1 (ADR 0127): on a task done in the project's folder,
 * its changes leave the folder at once, and `POST /tasks/:id/put-back` brings them back.
 */
export const TaskTakeOutAnswer = z.object({
  /**
   * `opened`: the pull request that takes the task's work out is open on the host and waits
   * for the person to merge it (`number`, `url`); main is untouched. `conflict`: later work
   * changed the same lines, nothing was pushed, and one Inbox card says so. `refused`: nothing
   * was done, and `sentence` says why. In the project's folder: `taken_out` (Put it back undoes
   * it), `put_back`; `conflict` there: later changes touched the same lines, so the files stay.
   * `task_added`: asked with `byHand`, the agent's task that takes it out by hand was added.
   */
  state: z.enum(["opened", "conflict", "refused", "taken_out", "put_back", "task_added"]),
  sentence: z.string(),
  number: z.number().int().nullable(),
  url: z.string().nullable(),
  /** The titles of the done tasks that built on it (named in the pull request too). */
  builtOn: z.array(z.string()),
});
export type TaskTakeOutAnswer = z.infer<typeof TaskTakeOutAnswer>;

/** `POST /tasks/:id/take-out`: `byHand`, add the agent's task that takes it out by hand instead. */
export const TaskTakeOutBody = z.object({ byHand: z.boolean().optional() });

/** `GET /tasks/:id/take-out`: what Take this work out would do, read before the person's yes. */
export const TaskTakeOutLook = z.object({
  /** `partly`: only in the folder, some files stay; `by_hand`: nothing comes out by itself. */
  result: z.enum(["whole", "partly", "by_hand", "refused"]),
  sentence: z.string(),
  /** The done tasks that built on it, or changed the same files after it. */
  builtOn: z.array(z.string()),
  /** The agent's task offered where not all of it comes out by itself, with about what it costs. */
  byHand: z.object({ title: z.string(), sentence: z.string() }).nullable(),
});
export type TaskTakeOutLook = z.infer<typeof TaskTakeOutLook>;

/**
 * `POST /projects/:id/pull-requests/:number/preview` (merged-actions): "Open this version" of a
 * pull request that waits to be merged. `ready`: its files are in `folder` on this computer, as
 * merging would give them (or as its branch has them, when it does not merge cleanly yet; the
 * sentence says which), replacing the project's earlier preview; nothing runs there and nothing
 * done there is kept. `refused`: no folder, and `sentence` says why.
 */
export const PullRequestPreviewAnswer = z.object({
  state: z.enum(["ready", "refused"]),
  sentence: z.string(),
  folder: z.string().nullable(),
  number: z.number().int(),
});
export type PullRequestPreviewAnswer = z.infer<typeof PullRequestPreviewAnswer>;

/**
 * `POST /projects/:id/pull-requests/:number/merge` (merge-in-app): the person's Merge, answered
 * at once. `queued`: the merges run now in the background, in `order` (the pull requests it
 * builds on first), each a merge commit through the merge step with the person's click as its
 * approval; the Overview reads GET pull-requests until the rows are gone (merged) or carry a
 * sentence. `refused`: nothing was started, and `sentence` says why (a rule, what it builds on,
 * no longer waiting). `closed` (F18 round 4): Forerunner's own docs pull request had nothing left
 * to add once rebuilt on the default branch, so it was closed, and `sentence` says so (an outcome,
 * not an error). Absent from an older daemon.
 */
export const PullRequestMergeAnswer = z.object({
  state: z.enum(["queued", "refused", "closed"]),
  sentence: z.string(),
  order: z.array(z.number().int()),
});
export type PullRequestMergeAnswer = z.infer<typeof PullRequestMergeAnswer>;

/**
 * `GET /projects/:id/pull-requests`: the repository and the open pull requests that wait for the
 * person (each done task's, Forerunner's docs PRs), read from the host when asked; `error` in
 * words when the host did not answer. A project without a repository answers `repository: null`.
 */
export const ProjectPullRequestsView = z.object({
  repository: ProjectRepositoryView.nullable(),
  waiting: z.array(ProjectPullRequestView),
  error: z.string().nullable(),
  /**
   * What `error` is about (C-56): `no_token`, no GitHub token is saved (GitHub was not asked);
   * `refused`, GitHub refused the saved token; `unreachable`, GitHub did not answer. Null
   * without an error; absent from an older service.
   */
  errorKind: z.enum(["no_token", "refused", "unreachable"]).nullable().optional(),
  /** Who merges the project's accepted work (merge-in-app), for the Overview's line. */
  mode: z.object({ key: z.enum(["you", "after_review"]), label: z.string() }).optional(),
  /**
   * F18 (U-107, round 5): Forerunner's docs pull requests a Merge closed in the background (its
   * rebuild left nothing to add), with the sentence to say instead of "Merged #N."; absent when
   * none, and from an older daemon.
   */
  closed: z.array(z.object({ number: z.number().int(), sentence: z.string() })).optional(),
});
export type ProjectPullRequestsView = z.infer<typeof ProjectPullRequestsView>;

export const DocContentView = z.object({
  path: z.string(),
  /** The file's text (cut at 512 KiB), or the list of files of the decisions folder. */
  content: z.string(),
  updatedAt: z.string().nullable(),
});
export type DocContentView = z.infer<typeof DocContentView>;

/** One file or folder of the project (design §3.10), its path relative to the folder. */
export const ProjectFileEntryView = z.object({
  /** Relative to the project's folder, with forward slashes ("site/index.html"). */
  path: z.string(),
  kind: z.enum(["file", "dir"]),
  sizeBytes: z.number().int(),
  updatedAt: z.string(),
});
export type ProjectFileEntryView = z.infer<typeof ProjectFileEntryView>;

/**
 * `GET /projects/:id/files` (design §3.10): the folder the project's files are in on this
 * computer (null before anything was written) and what is in it, read-only, without `.git`,
 * `node_modules` and the install marker; at most 2000 entries (`truncated` says when cut).
 */
export const ProjectFilesView = z.object({
  folder: z.string().nullable(),
  entries: z.array(ProjectFileEntryView),
  truncated: z.boolean(),
  /**
   * merged-copy (ADR 0113): a repository project's copy on this computer, which follows every
   * merge: `updatedAt` is when it was last brought to what is merged on the host (null before
   * the first time); `localOnly` is its Local only folder with the line the tab shows ("Never
   * uploaded. Agents can read and change it."), or `folder` null with the sentence when the
   * repository already has a folder of that name. Absent (or null) for a project without one.
   */
  copy: z
    .object({
      updatedAt: z.string().nullable(),
      localOnly: z.object({ folder: z.string().nullable(), line: z.string() }).nullable(),
      /**
       * leftovers7-merge2 (R-copystuck): present while the copy cannot be brought to what is
       * merged: why (`changed`, a file the person changed here that a merge changes too;
       * `in_the_way`, a file of theirs where a merge brings one; `other`), the files, and the
       * tab's line. `updatedAt` is then the time of its last real update. Absent otherwise.
       * U-110 (W8j-wf-wincopy): `names`, the repository holds names this computer cannot hold
       * (the files are those names); with `updatedAt` null, no copy was made at all.
       */
      stopped: z
        .object({
          reason: z.enum(["changed", "in_the_way", "other", "names"]),
          files: z.array(z.string()),
          line: z.string(),
        })
        .optional(),
    })
    .nullable()
    .optional(),
});
export type ProjectFilesView = z.infer<typeof ProjectFilesView>;

/** `GET /projects/:id/files/:path`: one file's text, read-only; null for a file that is not text. */
export const ProjectFileContentView = z.object({
  path: z.string(),
  content: z.string().nullable(),
  sizeBytes: z.number().int(),
  updatedAt: z.string(),
  binary: z.boolean(),
  /** The text was cut at 256 KiB. */
  truncated: z.boolean(),
});
export type ProjectFileContentView = z.infer<typeof ProjectFileContentView>;

export const KillBody = z.object({
  scope: z.union([
    z.literal("all"),
    z.object({ agentId: z.string().optional(), sessionId: z.string().optional() }),
  ]),
  reason: z.string().optional(),
});

/**
 * fixup-w8f-start-money (W8e-left-8, ADR 0118 amended 2026-11-30): `GET /kill`, what the stopped
 * bar says before Continue where it stopped. `stoppedProjects`: the projects whose sessions Stop
 * all ended (what `POST /kill/resume` names and Continue starts again; empty while sessions are
 * allowed). `monthPause`: Continue's starts name no budget, so they are not refused above what is
 * left of the month's cap; when one of them would start now on a project whose session budget is
 * above what is left, the one sentence that says the cap pauses its work there ("This month's cap
 * has $1.60 left: the work pauses there until you raise the cap or the month ends."); null
 * otherwise. w8g-start-money (W8f-left-25): for a stopped project whose start Continue would keep
 * for a Claude credential's reset, measured then at its budget, the same field says when and on
 * what condition it starts ("Continue starts Quote page at 09:30 if this month's cap has $5.00
 * left ($2.40 now).", `monthKeptAtSentence`, w8g-start-tail); the first stopped project
 * with a sentence speaks.
 */
export const KillStateView = z.object({
  killActive: z.boolean(),
  stoppedProjects: z.array(z.string()),
  monthPause: z.string().nullable(),
});
export type KillStateView = z.infer<typeof KillStateView>;

export const CreateProjectBody = z.object({
  name: z.string().min(1),
  /**
   * W7: may be empty with a repository in `repos`: one that is a Forerunner project already is
   * offered (Work together) before a goal is asked for, and joining it needs none.
   */
  goal: z.string(),
  brief: z.string().optional(),
  /** A folder, a GitHub repository, or one of each (ADR 0135: the folder is kept in step with it). */
  repos: z.array(z.string()).optional(),
  autonomyLevel: z.number().int().min(0).max(4).optional(),
  budgetUsdMicro: BudgetUsdMicro.optional(),
  /**
   * PM intake (spec A.2, ADR 0055): true runs the intake in the background once the project
   * exists, so the proposal (plan, doc set, first-session plan) lands in the inbox; the card
   * answers at once. Off by default: a client that wants the plan asks for it, or calls
   * `POST /projects/:id/intake` later.
   */
  intake: z.boolean().optional(),
  /**
   * W15-36: make it the active project in the same change (the New project dialog). The
   * creation is then `project.create` in the change log, one row whose Undo removes the project
   * and makes the previous one active again; before, the dialog sent a `project.switch` after
   * it, and Changes showed that row ("Switched the active project to …") for the click.
   */
  switch: z.boolean().optional(),
  /**
   * d1109-onerepo-link (ADR 0117): the offer's Take it over: the project ids the refusal named
   * (`details.projects`). Refused again unless they are what the repository names now and no
   * other GitHub account worked on them within 14 days.
   */
  takeOver: z.object({ projects: z.array(z.string().min(1)).min(1).max(20) }).optional(),
  /**
   * d1109-onerepo-link (D9): the offer's Work together: the id the refusal named. The id is read
   * again from the repository at the press; this only has to match it.
   */
  together: z.object({ project: z.string().min(1).max(64) }).optional(),
});

/** `POST /projects/:id/intake`: an optional brief in place of the one kept at creation. */
export const IntakeRequestBody = z.object({
  brief: z.string().optional(),
  /**
   * w8-together (L4i-left-48): answer at once with the intake's status (`drafting`, an
   * `IntakeStatusView`) and draft the plan in the background, as `POST /projects` with
   * `intake: true` does (Add to it). Without it the route answers once the plan is filed, as
   * before (`IntakeProposalView`).
   */
  background: z.boolean().optional(),
});

/** The intake filed (or reused) its proposal; the inbox holds the request (`202`). */
export const IntakeProposalFiledView = z.object({
  pending: z.literal(true),
  projectId: z.string(),
  requestId: z.string(),
  /** An open proposal for the project already existed; no model call was made. */
  reused: z.boolean(),
  summary: z.object({
    milestones: z.number().int(),
    tasks: z.number().int(),
    docs: z.number().int(),
    firstSessionTasks: z.number().int(),
  }),
  /** The first-session plan's estimate, USD micro-units. */
  estimateUsdMicro: z.number().int(),
  /** What the one planning call cost; 0 when reused. */
  costUsdMicro: z.number().int(),
  /**
   * Where the doc set goes on approval; null for the plan-only form (d1109-onerepo-link,
   * OR-08: a new brief for a project with work, or any plan of a project worked on together),
   * whose approval writes no document.
   */
  docsTarget: z.enum(["repository", "workspace"]).nullable(),
});

/**
 * w8f-journey (W8e-left-42): the plan-only form's planner left every piece of the brief out,
 * because the project's tasks, another Forerunner's announced work or the work merged on GitHub
 * already hold all of it. No card is filed and nothing is written; `nothingNew` is the person's
 * sentence ("Nothing new to plan: everything this brief asks for is already announced by ada's
 * Forerunner."), naming whose work holds it. Before, the intake refused such a plan and the
 * person read "Claude's plan was missing its tasks." (`202`).
 */
export const IntakeNothingNewView = z.object({
  pending: z.literal(false),
  projectId: z.string(),
  nothingNew: z.string(),
  /** What the one planning call cost. */
  costUsdMicro: z.number().int(),
});

/** `POST /projects/:id/intake`: the proposal filed (or reused), or nothing new to plan. */
export const IntakeProposalView = z.discriminatedUnion("pending", [
  IntakeProposalFiledView,
  IntakeNothingNewView,
]);
export type IntakeProposalView = z.infer<typeof IntakeProposalView>;

/** `GET /projects/:id/intake`: the project's latest intake and what became of it. */
export const IntakeStatusView = z.object({
  projectId: z.string(),
  /**
   * `drafting`: the plan is being drafted in the background now (U-046). `waiting` (U-078): the
   * planning call met a refused or resting Claude credential, the only one that may serve it;
   * the plan is drafted by itself once it serves (`wait` says what for). `nothing_new`
   * (w8f-journey, W8e-left-42): the latest brief added nothing the project, another Forerunner
   * or GitHub does not already hold; `note` says so and whose work holds it.
   */
  state: z.enum([
    "none",
    "drafting",
    "pending",
    "approved",
    "rejected",
    "skipped",
    "failed",
    "waiting",
    "nothing_new",
  ]),
  requestId: z.string().nullable(),
  /** The card's outcome once answered: `approved`, `rejected`, or why it was skipped. */
  outcome: z.string().nullable(),
  appliedAt: z.string().nullable(),
  /** Where the docs went on approval (target, paths written, kept and scaffolded, PR url). */
  docs: z.unknown().nullable(),
  /** Why the last automatic intake failed (`state: "failed"`). */
  error: z.string().nullable(),
  /**
   * w8f-journey (W8e-left-42): the sentence of `state: "nothing_new"` ("Nothing new to plan:
   * ..."); null otherwise. An older daemon leaves it out.
   */
  note: z.string().nullable().optional(),
  /**
   * w8g-journey-tail (W8f-left-42): the person closed the `nothing_new` sentence (`POST
   * /projects/:id/intake/close`), so the project page does not show it; a later brief's own
   * sentence is not closed. False otherwise; an older daemon leaves it out.
   */
  closed: z.boolean().optional(),
  /**
   * What planning waits for (`state: "waiting"`, U-078): a refusal (until a new key or sign-in
   * is saved, `save` links to the setup assistant) or a limit (`until`, its reset). `text` is
   * the project page's sentence, `short` the status sentence's. Null otherwise; an older daemon
   * leaves it out.
   */
  wait: z
    .object({
      reason: z.enum(["limit", "refused"]),
      kind: z.string(),
      until: z.string().nullable(),
      text: z.string(),
      short: z.string(),
      save: z.object({ label: z.string(), to: z.string() }).nullable(),
    })
    .nullable()
    .optional(),
});
export type IntakeStatusView = z.infer<typeof IntakeStatusView>;

export const CreateTaskBody = z.object({
  title: z.string().min(3),
  outcome: z.string().min(3),
  acceptanceCriteria: z.array(z.string()).default([]),
  /** Left out, the project's default applies: tier 0 in small-project mode, else 1 (B.6). */
  riskTier: z.number().int().min(0).max(3).optional(),
  /** Low, medium or high (U-041); an old client's number is read as its level. */
  priority: TaskPrioritySchema.default(DEFAULT_TASK_PRIORITY),
  milestoneId: z.string().optional(),
  dependsOn: z.array(z.string()).default([]),
  budgetUsdMicro: BudgetUsdMicro.default(0),
  status: z.enum(["draft", "ready"]).default("ready"),
  /**
   * Who does it (design §3.5 "Who does it"): a specialist's name, `person` ("Me: ask me in the
   * Inbox"), or left out to let the agent choose.
   */
  specialist: z.string().trim().min(1).max(80).nullable().optional(),
});

/** A person's note for the agent, sent with an action: it goes into the task's next brief. */
const TaskNote = z.string().trim().max(2000).optional();

export const TransitionTaskBody = z.object({
  version: z.number().int(),
  to: z.string(),
  /** Recorded on the row; left out, the move's plain words ("Cancelled by you"). */
  reason: z.string().min(1).optional(),
  note: TaskNote,
});

/**
 * The person's task actions (design §3.5, ADR 0102): what each button of the Tasks tab sends.
 * `stop` stops the task's run and pauses it; `go_ahead` takes a task that waits for answers
 * back to ready without them; `redo` reopens a done task, `reopen` a cancelled one.
 */
export const TASK_ACTIONS = [
  "make_ready",
  "pause",
  "resume",
  "stop",
  "try_again",
  "go_ahead",
  "cancel",
  "reopen",
  "redo",
  // w8h-github-work-rest (W8f-left-2, appended): a ready task whose same work another
  // Forerunner's merged pull request did (`TaskDisplay.mergedPr`) is closed here as done.
  "mark_done",
] as const;
export type TaskAction = (typeof TASK_ACTIONS)[number];

/** `POST /tasks/:id/action`: the action, the version the row showed, the optional note. */
export const TaskActionBody = z.object({
  version: z.number().int(),
  action: z.enum(TASK_ACTIONS),
  note: TaskNote,
});
export type TaskActionBody = z.infer<typeof TaskActionBody>;

/**
 * `PUT /tasks/:id`: Edit (design §3.5): the wording, criteria, priority, budget, review level
 * or specialist; only the fields given change. Refused while the task runs or once it is done
 * or cancelled (Redo or Reopen first).
 */
export const UpdateTaskBody = z.object({
  version: z.number().int(),
  title: z.string().trim().min(3).max(200).optional(),
  outcome: z.string().trim().min(3).optional(),
  acceptanceCriteria: z.array(z.string()).optional(),
  priority: TaskPrioritySchema.optional(),
  riskTier: z.number().int().min(0).max(3).optional(),
  budgetUsdMicro: BudgetUsdMicro.optional(),
  /** A specialist's name, `person`, or null to let the agent choose. */
  specialist: z.string().trim().min(1).max(80).nullable().optional(),
  note: TaskNote,
});
export type UpdateTaskBody = z.infer<typeof UpdateTaskBody>;

/**
 * `POST /tasks/:id/dependencies` (U-040): the tasks this task waits on, all of them (an empty
 * list removes every dependency), with the version the screen loaded. It goes through the
 * `task.dependencies` command, so it is in Changes with its Undo.
 */
export const SetTaskDependenciesBody = z.object({
  version: z.number().int(),
  dependsOn: z.array(z.string()),
  /** Recorded on the row; left out, "What it waits for changed". */
  reason: z.string().min(1).optional(),
  note: TaskNote,
});
export type SetTaskDependenciesBody = z.infer<typeof SetTaskDependenciesBody>;

/** A ready task as the start check names it: what the planner prices it at. */
export const StartCheckTaskView = z.object({
  taskId: z.string(),
  title: z.string(),
  estimate: Money,
  /**
   * `overBudget` only (C-45): what the tasks planned before it take of the work budget, the
   * reason it does not fit; tasks after it that still fit are not in it. Absent from an older
   * daemon.
   */
  ahead: Money.optional(),
  /**
   * `overBudget` only (D4, d1109-oversize-start): why it is not in the work that fits:
   * `oversized`, it is the task larger than the work budget the session takes at its place in the
   * plan's order (`StartCheckView.oversized`); `after_large`, it comes after that task and runs
   * only if it leaves budget (d1109-oversize-pause, OP-0; it replaced `one_large`, a second such
   * task, which an older daemon may still send); `no_room`, such a task the tasks before it leave
   * too little for; `after_others`, it fits the work budget but not after the tasks before it.
   * Absent from an older daemon.
   */
  why: z.enum(["oversized", "after_large", "one_large", "no_room", "after_others"]).optional(),
  /** `overBudget` only (D4): the daemon's one sentence about it (`daemon/oversize-words.ts`). */
  sentence: z.string().optional(),
});
export type StartCheckTaskView = z.infer<typeof StartCheckTaskView>;

/**
 * `GET /projects/:id/start-check`'s `oversized` (D4, d1109-oversize-start): the task larger than
 * the session's work budget a session started now takes after the work that fits, with the room
 * it gets, and the warning the Start dialog shows (`sentence`: '"Build the shop" needs about $6.00, more than this session's work budget of $4.00: it works until that budget is used,
 * keeps its work, and asks you to continue.'). Start is not refused for it.
 */
export const StartCheckOversizedView = z.object({
  taskId: z.string(),
  title: z.string(),
  /** What it needs: its estimate, or what is left of it after its kept work. */
  estimate: Money,
  /** What it works with: the work budget less what the tasks before it take. */
  room: Money,
  /** Tasks run before it in the session. */
  after: z.boolean(),
  /** What its kept work cost, when it resumes from it. */
  spent: Money.optional(),
  sentence: z.string(),
  /**
   * d1109-oversize-pause (OP-0): the titles of the tasks after it in the plan's order (they run
   * only if it leaves budget) and their one sentence ('"B" comes after it: it runs if "Build the
   * shop" leaves budget, else in your next session.'), shown after the warning. Empty and null
   * from an older daemon.
   */
  comesAfter: z.array(z.string()).default([]),
  afterSentence: z.string().nullable().default(null),
});
export type StartCheckOversizedView = z.infer<typeof StartCheckOversizedView>;

/**
 * `GET /projects/:id/start-check` (U-040): what a session started now would plan. `runnable`
 * would run; `overBudget` would be left out because it does not fit the work budget (the cap
 * less the review reserve); `waiting` waits on a task that is not done, each dependency with
 * its title and status (both null for a task that does not exist).
 */
export const StartCheckView = z.object({
  projectId: z.string(),
  sessionBudget: Money,
  workBudget: Money,
  ready: z.number().int().nonnegative(),
  runnable: z.array(StartCheckTaskView),
  overBudget: z.array(StartCheckTaskView),
  waiting: z.array(
    z.object({
      taskId: z.string(),
      title: z.string(),
      waitsOn: z.array(
        z.object({
          taskId: z.string(),
          title: z.string().nullable(),
          status: z.string().nullable(),
          /**
           * fixup-l4-starts-carried (L4g-left-1 on the waiting list): what holds a dependency
           * that waits on the person (`needs_human`), in the dialog's words (`heldDependency`):
           * `state` after its name ("paused at the project's budget of $0.06", "which you
           * paused", "which is paused", "which needs your answer") and `advice`, what to do.
           * Absent for any other status, or from an older daemon (the dialog then reads the
           * status alone).
           */
          held: z
            .object({
              why: z.enum(["answer", "limit", "paused"]),
              state: z.string(),
              advice: z.string(),
            })
            .optional(),
        }),
      ),
    }),
  ),
  /**
   * U-079: the ready tasks at tier 2+ a session would leave out while the Docker sandbox is
   * not ready, with what is wrong and the step to take; null when none waits (an older daemon
   * that does not send it reads as null).
   */
  waitingForSandbox: z
    .object({
      state: SandboxStateSchema,
      headline: z.string(),
      step: z.string(),
      tasks: z.array(StartCheckTaskView),
    })
    .nullable()
    .default(null),
  /**
   * Design §3.6: the waiting tasks a session started now would take as they become ready (what
   * they wait on runs in it), in plan order. Empty from an older daemon.
   */
  later: z.array(StartCheckTaskView).default([]),
  /**
   * d1109-starts-engine S-6 (ADR 0118): the waiting tasks that would become ready in the session
   * but that its work budget does not hold after the work it takes first: they wait for a later
   * Start, so the session promises them not. Empty from an older daemon.
   */
  laterBeyond: z.array(StartCheckTaskView).default([]),
  /**
   * Why a Start now would do nothing (design §3.6), in one sentence with the button that
   * unblocks it: sessions are stopped (Stop all), no Claude credential, or nothing can run.
   * Null when a session would work. `action.kind` says what the button does: `resume` (Allow
   * sessions again), `link` (open `action.to`). `startable` (TR-2): the work waits for a
   * credential's reset and no Start kept that wait yet; Start stays on, since its session keeps
   * the wait and the work then starts at the reset (the check itself records nothing).
   */
  blocked: z
    .object({
      kind: z.enum(["stopped", "no_model", "nothing_runnable"]),
      sentence: z.string(),
      action: z
        .object({
          kind: z.enum(["resume", "link"]),
          label: z.string(),
          to: z.string().nullable(),
        })
        .nullable(),
      startable: z.boolean().optional(),
      /**
       * d1109-starts-engine S-10: the person's session waits to go on after its Claude credential
       * (or a Start they pressed is kept for the reset): the dialog offers Cancel, which is `POST
       * /projects/:id/continuation/cancel`. Absent from an older daemon.
       */
      kept: z.boolean().optional(),
      /**
       * S-10, with `startable`: the Start button's words, "Start at 15:40": a Start now is kept
       * for the credential's reset and starts once then (`StartSessionView.result` "kept").
       */
      startLabel: z.string().optional(),
      /**
       * fixup-l4-starts-carried: a task of the project's own work holds it (its card asks, a
       * limit only Settings changes, or a pause): the work exists, so the dialog says no "Give
       * your agent work first" beside the sentence. Absent for any other blocker.
       * w8f-start-money (W8e-left-94): `others`, every task that could run is held by another
       * Forerunner's work (its fresh line, or its pull request that waits for Merge).
       * w8i-redo-words (W8h-st2-polish): `kept_gone`, no task is ready and accepted work kept here
       * for GitHub is gone: the sentence says Redo it in Tasks. `own_done`: a Continue whose
       * session has nothing left, while other tasks are ready.
       */
      holds: z.enum(["answer", "limit", "paused", "others", "kept_gone", "own_done"]).optional(),
      /**
       * w8i-redo-minor-b (W8i-rw-blockerlength): with `kept_gone`, how many of the project's
       * tasks are drafts: the dialog keeps its Make ready hint beside the Redo sentence. Absent
       * when none, and for any other blocker.
       */
      drafts: z.number().int().positive().optional(),
    })
    .nullable()
    .default(null),
  /** What is left of the person's monthly cap this month; a larger session budget is refused. */
  monthLeft: Money.nullable().default(null),
  /** F25 (ADR 0131): what is left of the project's own budget; null when it has none. */
  projectLeft: Money.nullable().default(null),
  /**
   * w8f-start-money (W8e-left-8, ADR 0118 amended 2026-11-30): asked without a budget, a start
   * runs with the project's session budget and is not refused above the month's cap; when that
   * budget is above what is left, this sentence says the cap pauses the work there ("This
   * month's cap has $1.60 left: the work pauses there until you raise the cap or the month
   * ends."). Null when asked with a budget (a larger one is refused), or from an older daemon.
   */
  monthPause: z.string().nullable().default(null),
  /**
   * The agent is in a session now: a Start waits for it ("Starts after the current session"),
   * and what that session finishes makes more tasks ready, so it is never "nothing can run".
   */
  busy: z.boolean().default(false),
  /**
   * TR-12: what makes it busy is a plan the agent drafts now (a New project's brief), not a
   * session: a Start waits for the plan, and the dialog says so. False from an older daemon.
   */
  planning: z.boolean().default(false),
  /**
   * D4 (d1109-oversize-start): the task larger than the work budget the session takes after the
   * work that fits, with its warning; null when none (an older daemon sends none).
   */
  oversized: StartCheckOversizedView.nullable().default(null),
  /**
   * d1109-cred-screens (CS-3): which Claude does the work, in the dialog: `line` one sentence
   * under the plan ("If your subscription runs out, you are asked before your API key is used.";
   * the run-out form under "then API key"; a standing yes); `runOut` under "ask" and "wait" with
   * the first choice out and the API key able to serve: "Use API key" and "Start at 15:40" with
   * their lines, the one the preset leans to first, or the project's waiting session's line in
   * place of the second. Null with one credential saved (an older daemon sends none).
   */
  credential: z
    .object({
      line: z.string().nullable(),
      runOut: z
        .object({
          use: z.object({ label: z.string(), explain: z.string() }),
          later: z.object({ label: z.string(), explain: z.string() }).nullable(),
          lean: z.enum(["use", "later"]),
          goesOnLine: z.string().nullable(),
          /**
           * The one line above the two buttons ("Your subscription is at its limit until
           * 15:40."), the dialog's sentence in place of "Nothing can run until 15:40 ...".
           * Absent from an older daemon.
           */
          stoppedLine: z.string().optional(),
        })
        .nullable(),
    })
    .nullable()
    .default(null),
  /**
   * C4b-left-5 (d1109-cred-screens, BA-12): the tasks the session takes whose own budget may
   * leave too little for their review, each with the dialog's line ('"X": its budget of $0.10
   * may leave too little for its review, which then waits for Continue.'), in run order; empty
   * from an older daemon. First, those whose budget no step fits ('"X": its budget of $0.05 is too
   * small to start with. It needs about $0.25.').
   */
  reviewMayWait: z
    .array(z.object({ taskId: z.string(), title: z.string(), line: z.string() }))
    .default([]),
  /**
   * w8g-start-money (W8g-ghw-B3): the accepted tasks whose work is kept on this computer because
   * GitHub did not answer: a Start opens their pull requests first, with no model call and no
   * cost, so it is not refused when nothing else would run; the dialog then says so
   * (`opensWaitingSentence` in session/github-wait.ts). Empty from an older daemon. live-early
   * fixup 3 (W8j-stf-sourcewords): `lifts` when GitHub's rate limit refused its pull request
   * ("GitHub's limit on changes lifts at 7 December 09:30"), so the dialog says the limit and
   * when it lifts, never "if GitHub answers".
   */
  pullRequestsWaiting: z
    .array(z.object({ taskId: z.string(), title: z.string(), lifts: z.string().optional() }))
    .default([]),
  /**
   * helpers-core (HL-8, ADR 0125): one sentence for each specialist of the tasks the session
   * takes (runnable, then later, in plan order) that may use helpers here ("The coder may use
   * helpers, paid from each task's budget; so far about 12% of its spend went to them."; before a
   * sample with a helper "... paid from each task's budget."). A helper spends inside its task's budget, so
   * no figure, cap or refusal of the check changes. Empty when helpers are not offered, and from
   * an older daemon.
   */
  helpers: z.array(z.string()).default([]),
});
export type StartCheckView = z.infer<typeof StartCheckView>;

export const AnswerRequestBody = z.object({ version: z.number().int(), answer: z.unknown() });

/** Where task commands run on this machine (ADR 0007): a container when an engine is reachable. */
export const SandboxHealth = z.object({
  kind: z.enum(["container", "process"]),
  /** The container sandbox is ready (U-079: Linux containers and the image here). */
  available: z.boolean(),
  engine: z.enum(["docker", "podman", "none"]),
  reason: z.string(),
  /** U-079's readiness state; absent from an older daemon. */
  state: SandboxStateSchema.optional(),
});
export type SandboxHealth = z.infer<typeof SandboxHealth>;

export const ExtensionsHealth = z.object({
  enabled: z.number().int(),
  pending: z.number().int(),
});
export type ExtensionsHealth = z.infer<typeof ExtensionsHealth>;

/**
 * The schema sync gate (spec M): `paused` while this install and the shared state are on
 * different schema versions; `action` says which side has to update.
 */
export const SyncHealth = z.object({
  paused: z.boolean(),
  local: z.number().int(),
  peer: z.number().int().nullable(),
  minSchema: z.number().int(),
  action: z.enum(["none", "update_local", "update_peer"]),
  message: z.string(),
  checkedAt: z.string().nullable(),
});
export type SyncHealth = z.infer<typeof SyncHealth>;

/**
 * d1109-run-visible (V-1, V-7): what runs now, for a shell that reads only `/health` (the desktop
 * tray's tooltip and first item, the window's title): the first entry of `GET /running`, with its
 * words split as the tray says them ('Quote page: the coder works on "A"'). `waiting` marks a
 * person's session that only waits to go on (the title and the tray icon stay as when nothing
 * runs). `check` marks the critic's monthly check (on no project: the window title names it).
 * Null when nothing runs or waits.
 */
export const RunningHealth = z.object({
  projectName: z.string(),
  what: z.string(),
  text: z.string(),
  waiting: z.boolean(),
  check: z.boolean().optional(),
});
export type RunningHealth = z.infer<typeof RunningHealth>;

export const HealthView = z.object({
  ok: z.literal(true),
  version: z.string(),
  profile: z.string(),
  uptimeMs: z.number(),
  platform: z.string(),
  stateUrl: z.string(),
  vaultBackend: z.string(),
  activeSessions: z.number().int(),
  killActive: z.boolean(),
  sandbox: SandboxHealth,
  extensions: ExtensionsHealth,
  sync: SyncHealth.optional(),
  /** d1109-run-visible: what runs now in the run indicator's words (absent from an older daemon). */
  running: RunningHealth.nullable().optional(),
  /**
   * w8-own-devices (W8-own-1, D-W8-1): this install's start was refused because the computer
   * points at another person's Forerunner data; `sentence` is the one line the app shows.
   * Absent on every daemon that composed.
   */
  refused: z.object({ code: z.string(), sentence: z.string() }).optional(),
  /**
   * w8j-quit-wait (W8i-cm-quitwait): Quit began (`POST /shutdown`). `finishing` is what the
   * daemon finishes before it ends, a push to GitHub before a sync with GitHub; `line` the
   * closing window's sentence ("Finishing a push to GitHub; Forerunner quits when it is done.")
   * and `quitNow` what quitting at once leaves. All three null while nothing counted runs: the
   * process ends next, or once an approvals sync under way is done (fixup-w8j-quit-wait: it is
   * named "sync" only while it reaches GitHub). Absent while the daemon is not closing, and from
   * an older daemon.
   */
  closing: z
    .object({
      // w8j-carried-rest (W8j-rvquit-heldwrites): a merge, a new repository, the first plan's
      // documents and a Take this work out pressed on a Tasks row are waited for too.
      finishing: z
        .enum(["push", "merge", "merge_again", "repo", "docs", "take_out", "folder", "sync"])
        .nullable(),
      line: z.string().nullable(),
      quitNow: z.string().nullable(),
    })
    .optional(),
});
export type HealthView = z.infer<typeof HealthView>;

/**
 * Desktop control's on-screen indicator (spec S.32; ADR 0067): the `desktop.indicator` frame on
 * `GET /events`. `on` with the agent, session and app being controlled; `{ on: false }` when
 * control ends. A shell shows its banner while the latest frame is `on`.
 */
export const DesktopIndicatorEventData = z.object({
  on: z.boolean(),
  agentId: z.string().optional(),
  sessionId: z.string().optional(),
  runId: z.string().optional(),
  humanId: z.string().optional(),
  app: z.string().optional(),
  message: z.string().optional(),
  at: z.string().optional(),
});
export type DesktopIndicatorEventData = z.infer<typeof DesktopIndicatorEventData>;

/**
 * The indicator's state as `GET /desktop/status` reports it (`desktopControl`), which a shell
 * re-reads whenever its `/events` stream (re)opens so a frame missed while disconnected never
 * leaves the banner wrong. The names are null while `active` is false (and `app` while the
 * controlled application is not known yet).
 */
export const DesktopControlView = z.object({
  active: z.boolean(),
  app: z.string().nullable(),
  sessionId: z.string().nullable(),
  agentId: z.string().nullable(),
  since: z.string().nullable(),
});
export type DesktopControlView = z.infer<typeof DesktopControlView>;

/**
 * One entry of a human's desktop allowlist (spec L, `@forerunner/capabilities` desktop): a name
 * matches the executable or the window class; an object names `app`, `exe` or `windowClass`.
 */
export const DesktopAllowEntryView = z.union([
  z.string(),
  z.object({
    app: z.string().optional(),
    exe: z.string().optional(),
    windowClass: z.string().optional(),
    note: z.string().optional(),
  }),
]);
export type DesktopAllowEntryView = z.infer<typeof DesktopAllowEntryView>;

/**
 * The heading of the Settings section that edits the desktop allowlist (U-060): the desktop
 * approval card names it ("add it in Settings under …", `@forerunner/capabilities` desktop).
 */
export const DESKTOP_ALLOWLIST_CONTROL = "Desktop control: allowed applications";

/** `GET` and `PUT /desktop/allowlist/:humanId` (Settings → Desktop control, U-060). */
export const DesktopAllowlistView = z.object({
  humanId: z.string(),
  entries: z.array(DesktopAllowEntryView),
});
export type DesktopAllowlistView = z.infer<typeof DesktopAllowlistView>;

/** `GET /desktop/status` (and the body of `POST /desktop/resume`): the controller's status. */
export const DesktopStatusView = z.looseObject({
  capability: z.string(),
  adapter: z.string(),
  revoked: z.boolean(),
  revokedReason: z.string().nullable(),
  indicatorOn: z.boolean(),
  desktopControl: DesktopControlView,
  inFlight: z.number().int(),
  queued: z.number().int(),
  actions: z.number().int(),
});
export type DesktopStatusView = z.infer<typeof DesktopStatusView>;

/** `POST /desktop/revoke`: what was stopped, plus the status after it. */
export const DesktopRevokeView = z.looseObject({
  reason: z.string(),
  interrupted: z.number().int(),
  dropped: z.number().int(),
  status: DesktopStatusView,
});
export type DesktopRevokeView = z.infer<typeof DesktopRevokeView>;

/** Merge a patch into `project.settings` with a version check (mirror, sandbox and other switches). */
export const UpdateProjectSettingsBody = z.object({
  version: z.number().int(),
  settings: z.record(z.string(), z.unknown()),
});
export type UpdateProjectSettingsBody = z.infer<typeof UpdateProjectSettingsBody>;

export const MirrorSyncBody = z.object({ full: z.boolean().optional() });
export type MirrorSyncBody = z.infer<typeof MirrorSyncBody>;

/** A finished mirror run (`POST /projects/:id/mirror/sync`, 200). */
export const MirrorRunView = z.object({
  projectId: z.string(),
  githubProjectId: z.string(),
  githubProjectUrl: z.string(),
  scanned: z.number().int(),
  changed: z.number().int(),
  created: z.number().int(),
  updated: z.number().int(),
  archived: z.number().int(),
  deleted: z.number().int(),
  skipped: z.number().int(),
  errors: z.number().int(),
  stopped: z
    .object({ reason: z.literal("rate_limit"), retryAfterMs: z.number().nullable() })
    .nullable(),
  sessionId: z.string().nullable(),
  eventId: z.string().nullable(),
  durationMs: z.number(),
});
export type MirrorRunView = z.infer<typeof MirrorRunView>;

/**
 * The mirror asked the human before creating the board (`202`): the run finishes in the
 * background once the request is answered in the inbox; the UI follows `project.changed`.
 */
export const MirrorSyncPendingView = z.object({
  pending: z.literal(true),
  projectId: z.string(),
  requestId: z.string(),
});
export type MirrorSyncPendingView = z.infer<typeof MirrorSyncPendingView>;
export const MirrorSyncView = z.union([MirrorRunView, MirrorSyncPendingView]);
export type MirrorSyncView = z.infer<typeof MirrorSyncView>;

export const AgentView = z.object({
  id: z.string(),
  name: z.string(),
  ownerHumanId: z.string(),
  kind: z.string(),
  status: z.string(),
});
export type AgentView = z.infer<typeof AgentView>;

/** The longest name a principal agent can be given from Settings (U-025), in UTF-16 units. */
export const AGENT_NAME_MAX = 60;

/**
 * What an agent's name may not contain (U-025): control characters (line breaks, tabs, escape
 * sequences), line and paragraph separators, and the invisible marks that reorder text or make
 * two names look alike (bidi controls, the zero-width space, the byte order mark). The name
 * shows in headers, notifications, commit authors and email signatures.
 */
export const AGENT_NAME_FORBIDDEN =
  /[\p{Cc}\p{Zl}\p{Zp}\u200B\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/u;

/**
 * `POST /agents/:id/rename` (U-025): the new name of the signed-in human's principal agent,
 * NFC-normalized and trimmed before it is checked, 1 to AGENT_NAME_MAX characters, none of
 * AGENT_NAME_FORBIDDEN. That it differs from the human's other agents is the daemon's check.
 */
export const RenameAgentBody = z.object({
  name: z
    .string()
    .normalize("NFC")
    .trim()
    .min(1, "the agent needs a name")
    .max(AGENT_NAME_MAX, `a name has at most ${AGENT_NAME_MAX} characters`)
    .refine((s) => !AGENT_NAME_FORBIDDEN.test(s), {
      message: "a name cannot contain line breaks, tabs or other control characters",
    }),
});
export type RenameAgentBody = z.infer<typeof RenameAgentBody>;
export const HumanView = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  timezone: z.string(),
  defaultAutonomy: z.number().int(),
  monthlyCap: Money,
  /**
   * fixup2 live-early (N6): the budget one session of a new project may spend, billing's
   * `DEFAULT_SESSION_CAP_USD` ($5.00): the figure the setup
   * assistant's Done step names, so the page keeps no copy of its own. Absent from an older
   * daemon (the Done step then names no figure).
   */
  sessionCapDefault: Money.optional(),
  /**
   * The daemon's own `desktop` device row: the paired device this PC is (ADR 0030), which the
   * settings screen names when it confirms a high-risk change (`POST /commands/:id/confirm`
   * with `answer: "device"`). Null only when the daemon registered none.
   */
  desktopDeviceId: z.string().nullable(),
  /**
   * The one active project of every channel (U-056): what `project.switch` recorded, by the
   * header, the palette, chat, voice or the phone. The header shows it at start.
   */
  activeProjectId: z.string().nullable().optional(),
  /**
   * The model provider in force (`anthropic`, a stand-in), null without a working Claude
   * credential: the shell then says "Claude is not connected" (design §3.1). Absent from an
   * older daemon.
   */
  provider: z.string().nullable().optional(),
});

export const SettingView = z.object({
  key: z.string(),
  scope: z.enum(["global", "human", "agent", "project"]),
  scopeId: z.string().nullable(),
  value: z.unknown(),
  description: z.string(),
  risk: z.enum(["low", "medium", "high"]),
  /** The plain name the settings screen shows in place of the key (U-060), e.g. "Quiet hours". */
  label: z.string().optional(),
});

/**
 * One D.4 setting as the settings screen shows it (spec D.4, ADR 0072): the value in force,
 * the value without the agent's override, and where each comes from.
 */
export const ModelSettingValueView = z.object({
  value: z.union([z.string(), z.number()]).nullable(),
  default: z.union([z.string(), z.number()]).nullable(),
  source: z.enum(["table", "specialist", "agent"]),
  defaultSource: z.enum(["table", "specialist"]),
});
export type ModelSettingValueView = z.infer<typeof ModelSettingValueView>;

/**
 * The settings of one agent mode or one specialist: model (rung and the provider's model id),
 * effort, max tokens, speed mode, timeout in minutes, and `temperature` only when the
 * provider's capability flag `acceptsTemperature` is true (absent otherwise, never null).
 */
export const RunSettingsView = z.object({
  mode: z.string(),
  model: z.string().nullable(),
  tier: ModelSettingValueView,
  effort: ModelSettingValueView,
  maxTokens: ModelSettingValueView,
  speedMode: ModelSettingValueView,
  timeoutMinutes: ModelSettingValueView,
  temperature: ModelSettingValueView.optional(),
  /**
   * False where the runs always go at standard speed whatever is set (chat and planning: no
   * fast-mode price, ADR 0072), so the screen offers no speed choice there (U-059).
   */
  speedModeApplies: z.boolean().optional(),
  /**
   * The highest model the row's runs use whatever is chosen (U-059, spec D.3): `raisable` when
   * a project's highest model (`critic_ceiling`) lifts it, with the sentence the screen shows.
   */
  ceiling: z
    .object({ tier: z.string(), raisable: z.boolean(), note: z.string() })
    .nullable()
    .optional(),
});
export type RunSettingsView = z.infer<typeof RunSettingsView>;

/** Settings' "What each can do here" (U-078): `abilityTable` in `session/credential-choice.ts`. */
export const CredentialTableView = z.object({
  columns: z.array(
    z.object({ kind: z.enum(["api_key", "subscription"]), name: z.string(), saved: z.boolean() }),
  ),
  rows: z.array(
    z.object({
      need: z.string(),
      label: z.string(),
      cells: z.array(z.object({ can: z.boolean(), words: z.string() })),
    }),
  ),
});
export type CredentialTableView = z.infer<typeof CredentialTableView>;

export const ModelSettingsView = z.object({
  provider: z.object({
    name: z.string().nullable(),
    acceptsTemperature: z.boolean(),
    fastMode: z.boolean(),
  }),
  /** The effort table in force (D.8 to D.15) with the D.4 columns: where the defaults come from. */
  table: z.array(
    z.object({
      mode: z.string(),
      tier: z.string(),
      effort: z.string(),
      maxTokens: z.number().int(),
      speedMode: z.string(),
      timeoutMinutes: z.number(),
      targetMs: z.number().int(),
    }),
  ),
  /** The human's agents; `editable` false for the critic (its tiers set its model, spec H). */
  agents: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      kind: z.string(),
      editable: z.boolean(),
      note: z.string().nullable(),
      modes: z.array(RunSettingsView),
    }),
  ),
  /** Runnable specialists with the principal agent's overrides (`overridesAgentId`). */
  specialists: z.array(
    z.object({
      name: z.string(),
      description: z.string(),
      maxEffort: z.string(),
      overridesAgentId: z.string(),
      /**
       * What this specialist cannot do on this install, in words (ADR 0107: "Cannot read the web
       * on this computer" when it works from the web and the install has no web access; since
       * 'sites' the page reader runs on both credentials, so a subscription limits nothing); null
       * when nothing is missing. The plan card and New task show it.
       */
      limitation: z.string().nullable().default(null),
      settings: RunSettingsView,
      /**
       * Where a task of this specialist runs here and why (U-078, the credential chooser): the
       * credential kind and the sentence the plan card and New task show ("Runs on your API key:
       * only it can read web pages here."), for the project `?project=` names (whose
       * dependencies the words read); `line` null when there is nothing to say. Null without a
       * saved credential; an older daemon leaves it out.
       */
      runsOn: CredentialRunsOn.nullable().optional(),
      /**
       * l4-selftasks-chat (L4-other-1, D-2/D-3; ADR 0109): for a specialist whose registry entry
       * writes no file (today the reviewer), New task's and Edit's line under Who does it: "The
       * reviewer writes no file: its findings are its report, which you read in the task's
       * drawer."; null for every specialist with a write tool. An older daemon leaves it out.
       */
      writesNoFile: z.string().nullable().optional(),
      /**
       * helpers-visible (HL-13, HL-22; ADR 0125): the specialist's helpers here, when this
       * install offers helpers: Settings' words ("Helpers: On", "Helpers: Off", "Helpers: Off
       * until measured"), whether they are on, whether the person can switch them (a measured
       * specialist), and whether the switch is the person's own or the default (on). Absent when
       * helpers are not offered here, or from an older daemon.
       */
      helpers: z
        .object({
          words: z.string(),
          on: z.boolean(),
          switchable: z.boolean(),
          source: z.enum(["default", "agent"]),
        })
        .optional(),
    }),
  ),
  /** Why the principal's `model_config` was ignored, when it does not validate. */
  configError: z.string().nullable(),
  /**
   * Settings' "What each can do here" (U-078): one row per need, one column per credential (the
   * API key, the Claude subscription), from the chooser's `capabilitiesOf`. An older daemon
   * leaves it out.
   */
  credentials: CredentialTableView.nullable().optional(),
});
export type ModelSettingsView = z.infer<typeof ModelSettingsView>;

const TimelineLook = z.enum(["done", "bad", "waiting", "running", "plain"]);
/**
 * `GET /projects/:id/timeline` (ADR 0129, W3b): the project's story for the Timeline tab, as
 * `projectTimeline` builds it from the records and as Chat and the agents read it. Work that is
 * planned has a place in the order (`order`) and no date.
 */
export const ProjectTimelineView = z.object({
  projectId: z.string(),
  projectName: z.string(),
  now: z.string(),
  /** What the project cost in all, as Costs says it. */
  spentUsdMicro: z.number().int(),
  stages: z.array(
    z.object({
      /** A milestone's id; null for the work that belongs to none. */
      id: z.string().nullable(),
      name: z.string(),
      /** The date the plan or the person set (YYYY-MM-DD); null when none was set. */
      targetDate: z.string().nullable(),
      /** The person closed it themselves, whatever its tasks say. */
      closed: z.boolean(),
      done: z.number().int(),
      total: z.number().int(),
      costUsdMicro: z.number().int(),
    }),
  ),
  tasks: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      stageId: z.string().nullable(),
      /** The Tasks tab's own word for its state. */
      status: z.string(),
      look: TimelineLook,
      /** When it was worked on; `to` is null while that still goes on or waits. */
      spans: z.array(z.object({ from: z.string(), to: z.string().nullable(), look: TimelineLook })),
      /** 1 is next, begun or not; null for what no session takes. */
      order: z.number().int().nullable(),
      costUsdMicro: z.number().int(),
    }),
  ),
  /** Newest first. */
  entries: z.array(
    z.object({
      id: z.string(),
      at: z.string(),
      /** The record names the day alone: no time is shown. */
      dayOnly: z.boolean(),
      kind: z.enum(["work", "decisions", "questions", "changes", "sessions"]),
      look: z.enum(["done", "bad", "waiting", "running", "decision", "plain"]),
      text: z.string(),
      who: z.string().nullable(),
      taskId: z.string().nullable(),
      /** The stage a change of the plan is about. */
      stageId: z.string().nullable().default(null),
      sessionId: z.string().nullable(),
      costUsdMicro: z.number().int(),
      link: z.string().nullable(),
    }),
  ),
  /** Before this moment some entries are missing (more records than are read); null: all is here. */
  wholeSince: z.string().nullable(),
});
export type ProjectTimelineView = z.infer<typeof ProjectTimelineView>;

export const DecisionView = z.object({
  id: z.string(),
  projectId: z.string(),
  /**
   * `answer`: a question the person answered (`question`, `chosen` in their words); `plan`: the
   * plan they approved or turned down; `record`: a decision record in the project's folder
   * (`question` its title, `path` the file). Design §3.4: "Q? A. (Robin, 1 Nov)".
   */
  kind: z.enum(["answer", "plan", "record"]),
  question: z.string(),
  options: z.array(z.string()),
  chosen: z.string(),
  decidedBy: z.string(),
  /** The person's name ("Robin"; "you" when the install knows none), null for a record. */
  decidedByName: z.string().nullable(),
  rationale: z.string(),
  supersedes: z.string().nullable(),
  /** A record's file, relative to the project's folder; null otherwise. */
  path: z.string().nullable(),
  /**
   * When it was decided (ISO-8601 UTC). A record's is the day it names (YYYY-MM-DD: the day its
   * file name starts with, else its "Date:" line), "" when it names none; never the file's time
   * (live-early fixup 3, R2). The list is newest first, a record without a day last.
   */
  createdAt: z.string(),
});
export type DecisionView = z.infer<typeof DecisionView>;

export const PeerActivityView = z.object({
  agentId: z.string(),
  agentName: z.string(),
  online: z.boolean(),
  activeClaims: z.array(
    z.object({
      taskId: z.string(),
      title: z.string(),
      status: z.string(),
      expiresAt: z.string().nullable(),
    }),
  ),
  openPullRequests: z.array(z.object({ taskId: z.string(), title: z.string(), url: z.string() })),
  lastHandoff: z
    .object({
      at: z.string(),
      summary: z.string(),
      inFlight: z.array(z.string()),
      blocked: z.array(z.string()),
      next: z.array(z.string()),
    })
    .nullable(),
  inFlightFiles: z.record(z.string(), z.array(z.string())),
});
export type PeerActivityView = z.infer<typeof PeerActivityView>;
export const PeerFeedView = z.object({
  generatedAt: z.string(),
  projectId: z.string().nullable(),
  /** The shared store's schema version the feed was read at (spec M, the sync gate). */
  schemaVersion: z.number().int().optional(),
  peers: z.array(PeerActivityView),
});
export type PeerFeedView = z.infer<typeof PeerFeedView>;

// ---------------------------------------------------------------------------------------
// Reviews tab (spec H, K.2): findings, grades, verdicts, grade trend

export const FindingView = z.object({
  id: z.string(),
  reviewId: z.string(),
  taskId: z.string().nullable(),
  severity: z.string(),
  description: z.string(),
  requiredAction: z.string(),
  status: z.string(),
  resolvedByRun: z.string().nullable(),
  fingerprint: z.string(),
  createdAt: z.string(),
  version: z.number().int(),
});
export type FindingView = z.infer<typeof FindingView>;

export const ReviewView = z.object({
  id: z.string(),
  taskId: z.string().nullable(),
  taskTitle: z.string().nullable(),
  /**
   * The reviewed task's status now (null for a session review): a done or cancelled task's
   * findings are no open work (design §3.5); `openFindings` counts each finding once per task.
   */
  taskStatus: z.string().nullable(),
  sessionId: z.string().nullable(),
  criticModel: z.string(),
  tier: z.number().int().min(0).max(3),
  grade: z.number().int().min(0).max(100),
  confidence: z.number().min(0).max(1),
  verdict: z.string(),
  evidence: z.array(z.unknown()),
  summary: z.string(),
  findings: z.array(FindingView),
  openFindings: z.number().int(),
  createdAt: z.string(),
});
export type ReviewView = z.infer<typeof ReviewView>;

export const GradeTrendPoint = z.object({
  at: z.string(),
  grade: z.number().int(),
  reviewId: z.string(),
  taskId: z.string().nullable(),
  verdict: z.string(),
});
export type GradeTrendPoint = z.infer<typeof GradeTrendPoint>;

export const ReviewsView = z.object({
  projectId: z.string().nullable(),
  taskId: z.string().nullable(),
  reviews: z.array(ReviewView),
  openFindings: z.number().int(),
  /** Oldest first, for the chart. */
  gradeTrend: z.array(GradeTrendPoint),
  averageGrade: z.number().nullable(),
  verdicts: z.record(z.string(), z.number().int()),
});
export type ReviewsView = z.infer<typeof ReviewsView>;

// ---------------------------------------------------------------------------------------
// Performance view (spec D.7, D.19): time to first token and total time per mode against target

/** What a mode's target measures: first token, first audio, the whole run, or set by the task. */
export const PERFORMANCE_TARGET_KINDS = ["first_token", "first_audio", "total", "by_task"] as const;
export const EFFORT_LEVELS = ["low", "medium", "high", "xhigh", "max"] as const;
/** Where a measurement came from: a Run row, a `chat.reply` event, a `voice.turn` event. */
export const PERFORMANCE_SOURCES = ["run", "chat", "voice"] as const;
/** The window `GET /performance` covers without `?days=`, and the longest it accepts. */
export const PERFORMANCE_DEFAULT_DAYS = 7;
export const PERFORMANCE_MAX_DAYS = 90;

export const PerformanceModeView = z.object({
  /** One of the ladder's modes (ladder.ts `Mode`). */
  mode: z.string(),
  label: z.string(),
  /** 0 when the target is set by the task budget and timeout. */
  targetMs: z.number().int().nonnegative(),
  targetKind: z.enum(PERFORMANCE_TARGET_KINDS),
  /** The rung the mode starts on in the effort table in force. */
  tier: z.string(),
  /**
   * The mode's effort before the offset: the table's (built-ins plus the adopted models.json),
   * or the principal agent's D.4 override where it sets one (`effortSource: "agent"`).
   */
  baseEffort: z.enum(EFFORT_LEVELS),
  /**
   * Where `baseEffort` comes from (spec D.4, ADR 0072): `table`, or `agent` when the principal's
   * `model_config` sets the effort (`modes.planning`, `modes.text_chat`, `specialists.coder`,
   * `specialists.researcher`), as the intake, the conversation agent and the executor read it.
   */
  effortSource: z.enum(["table", "agent"]),
  /**
   * The effort in force: the base, shifted by the project's offset where the code applies it,
   * held at `maxEffort`.
   */
  effort: z.enum(EFFORT_LEVELS),
  /** True when the project's speed-versus-quality offset reaches this mode's runs today. */
  offsetApplied: z.boolean(),
  /**
   * The registry `max_effort` the mode's runs are held at (the specialist's, the conversation
   * agent's, the project manager's, the critic's); null when nothing caps the mode.
   */
  maxEffort: z.enum(EFFORT_LEVELS).nullable(),
  /**
   * The effort a risky task raises the mode to (`effortForTask`: the coder at risk tier 2 and
   * above runs at high, a tier 3 critic review at max), with the offset and the cap applied as
   * for `effort`; null when no risk tier changes the mode's effort.
   */
  riskEffort: z.enum(EFFORT_LEVELS).nullable(),
  /** The lowest risk tier `riskEffort` applies from; null with it. */
  riskTierFrom: z.number().int().min(0).max(3).nullable(),
  /** Measurements in the window. */
  samples: z.number().int().nonnegative(),
  /** Median and 90th percentile by nearest rank over the samples that carry the figure. */
  ttftP50Ms: z.number().nullable(),
  ttftP90Ms: z.number().nullable(),
  totalP50Ms: z.number().nullable(),
  totalP90Ms: z.number().nullable(),
  /** Share of the samples whose measured figure met the target; null without samples or target. */
  withinTargetShare: z.number().min(0).max(1).nullable(),
  /** The p90 of the measured figure at or under the target; null without samples or target. */
  met: z.boolean().nullable(),
  /** When the newest measurement in the window was taken; null without one. */
  lastAt: z.string().nullable(),
});
export type PerformanceModeView = z.infer<typeof PerformanceModeView>;

export const PerformanceSampleView = z.object({
  /** The Run row id, or the event id of a chat or voice turn. */
  runId: z.string(),
  source: z.enum(PERFORMANCE_SOURCES),
  mode: z.string(),
  specialist: z.string(),
  model: z.string(),
  effort: z.string(),
  /** First token; for a voice turn, end of turn to first audio. */
  ttftMs: z.number().nullable(),
  durationMs: z.number().nullable(),
  at: z.string(),
});
export type PerformanceSampleView = z.infer<typeof PerformanceSampleView>;

export const PerformanceView = z.object({
  generatedAt: z.string(),
  projectId: z.string().nullable(),
  /** The window: the last `days` days, from `from` to `generatedAt`. */
  days: z.number().int().positive(),
  from: z.string(),
  /** The project's speed-versus-quality offset (-1, 0, +1); 0 for all projects. */
  effortOffset: z.number().int(),
  modes: z.array(PerformanceModeView),
  /** The newest measurements across modes, newest first. */
  recent: z.array(PerformanceSampleView),
});
export type PerformanceView = z.infer<typeof PerformanceView>;

// ---------------------------------------------------------------------------------------
// Memory views (spec G, K.5): one view per scope, search, edit, delete, pin, consolidation

export const LessonView = z.object({
  id: z.string(),
  scope: z.enum(["agent_private", "critic", "shared"]),
  ownerAgentId: z.string().nullable(),
  projectId: z.string().nullable(),
  text: z.string(),
  source: z.string(),
  tags: z.array(z.string()),
  confidence: z.number(),
  lastUsed: z.string().nullable(),
  hitCount: z.number().int(),
  supersededBy: z.string().nullable(),
  pinned: z.boolean(),
  status: z.string(),
  filePath: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  version: z.number().int(),
});
export type LessonView = z.infer<typeof LessonView>;

/** The memory views: one per principal (private), the critic, shared. */
export const MemoryScopeView = z.object({
  scope: z.enum(["agent_private", "critic", "shared"]),
  ownerAgentId: z.string().nullable(),
  label: z.string(),
  active: z.number().int(),
  pinned: z.number().int(),
});
export type MemoryScopeView = z.infer<typeof MemoryScopeView>;

export const MemoryView = z.object({
  scope: z.enum(["agent_private", "critic", "shared"]),
  ownerAgentId: z.string().nullable(),
  query: z.string(),
  lessons: z.array(LessonView),
});
export type MemoryView = z.infer<typeof MemoryView>;

export const UpdateLessonBody = z.object({
  text: z.string().min(1).optional(),
  tags: z.array(z.string()).optional(),
  confidence: z.number().min(0).max(1).optional(),
  pinned: z.boolean().optional(),
});
export type UpdateLessonBody = z.infer<typeof UpdateLessonBody>;

export const PinLessonBody = z.object({ pinned: z.boolean() });

/** A cross-project offer (spec G.6): a promoted lesson matched to another project by its tags. */
export const LessonOfferView = z.object({
  requestId: z.string(),
  status: z.string(),
  lessonId: z.string(),
  text: z.string(),
  tags: z.array(z.string()),
  confidence: z.number(),
  projectId: z.string(),
  projectName: z.string(),
  sharedTags: z.array(z.string()),
  createdAt: z.string(),
  answer: z.unknown().nullable(),
  appliedAt: z.string().nullable(),
  copyId: z.string().nullable(),
  version: z.number().int(),
});
export type LessonOfferView = z.infer<typeof LessonOfferView>;

export const AnswerOfferBody = z.object({ answer: z.enum(["accept", "dismiss"]) });
export type AnswerOfferBody = z.infer<typeof AnswerOfferBody>;

export const ConsolidationReportView = z.object({
  scope: z.enum(["agent_private", "critic", "shared"]),
  ownerAgentId: z.string().nullable(),
  ranAt: z.string(),
  applied: z.boolean(),
  merged: z.array(
    z.object({
      keptId: z.string(),
      retiredIds: z.array(z.string()),
      cosine: z.number(),
      projectId: z.string().nullable(),
    }),
  ),
  contradictions: z.array(
    z.object({ a: z.string(), b: z.string(), reason: z.string(), cosine: z.number() }),
  ),
  retired: z.array(z.string()),
  proposals: z.array(z.string()),
});
export type ConsolidationReportView = z.infer<typeof ConsolidationReportView>;

/** A consolidation proposal (one approval request in the inbox) and what became of it. */
export const ConsolidationProposalView = z.object({
  requestId: z.string(),
  status: z.string(),
  createdAt: z.string(),
  reports: z.array(ConsolidationReportView),
  proposals: z.array(z.string()),
  appliedAt: z.string().nullable(),
  answer: z.unknown().nullable(),
});
export type ConsolidationProposalView = z.infer<typeof ConsolidationProposalView>;

export const ConsolidationRunView = z.object({
  requestId: z.string().nullable(),
  proposals: z.number().int(),
  reports: z.array(ConsolidationReportView),
});
export type ConsolidationRunView = z.infer<typeof ConsolidationRunView>;

// ---------------------------------------------------------------------------------------
// Commands (spec Q): the registry, parse, execute, confirm, the change log, undo

export const CommandDefView = z.object({
  name: z.string(),
  description: z.string(),
  risk: z.enum(["low", "medium", "high"]),
  reversible: z.boolean(),
  undoStrategy: z.string(),
  limit: z.boolean(),
  schema: z.unknown(),
});
export type CommandDefView = z.infer<typeof CommandDefView>;

export const CommandCallBody = z.object({
  name: z.string().min(1),
  params: z.unknown().optional(),
});

/** The channel a command route is called from; the change log records chat, voice or ui. */
export const CommandSourceBody = z.enum(["text", "voice", "phone", "ui"]);
export type CommandSourceBody = z.infer<typeof CommandSourceBody>;

export const CommandParseBody = z.object({
  text: z.string().min(1),
  source: CommandSourceBody.optional(),
  projectId: z.string().optional(),
  deviceId: z.string().optional(),
});
export type CommandParseBody = z.infer<typeof CommandParseBody>;

export const CommandParseView = z.object({
  commands: z.array(z.object({ name: z.string(), params: z.unknown() })),
  question: z.object({ text: z.string(), options: z.array(z.string()) }).nullable(),
  matched: z.enum(["pattern", "model", "none"]),
});
export type CommandParseView = z.infer<typeof CommandParseView>;

export const CommandExecuteBody = z.object({
  /** One command, or several as one change card and one change log row (spec Q.9). */
  commands: z.array(CommandCallBody).min(1),
  wordsUsed: z.string().optional(),
  /** `ui` from the settings screen (logged as `ui`); absent means typed chat. */
  source: CommandSourceBody.optional(),
  projectId: z.string().optional(),
  deviceId: z.string().optional(),
  /** The settings screen showed the card and got a tap: run without a pending card. */
  confirm: z.enum(["tap"]).optional(),
});
export type CommandExecuteBody = z.infer<typeof CommandExecuteBody>;

export const CommandResultViewSchema = z.object({
  status: z.enum(["done", "partial", "pending", "cancelled", "refused"]),
  sentence: z.string().optional(),
  readback: z.string().optional(),
  pendingId: z.string().optional(),
  decision: z.enum(["needs_yes", "needs_device"]).optional(),
  expiresAt: z.string().optional(),
  changeLogId: z.string().optional(),
  undoToken: z.string().nullable().optional(),
  reason: z.string().optional(),
  code: z.string().optional(),
  card: z.unknown().nullable().optional(),
  cost: Money.optional(),
  commands: z.array(z.string()),
});
export type CommandResultJson = z.infer<typeof CommandResultViewSchema>;

export const CommandConfirmBody = z.object({
  answer: z.enum(["yes", "no", "tap", "device"]),
  /**
   * For `device`: the paired device that confirms (`/me.desktopDeviceId` for this PC); a
   * phone also needs `biometric: true`. Left out (or the literal `desktop` an older settings
   * screen sent), the daemon-token holder is the human at this PC and the daemon's own
   * desktop row answers (an audit row says so).
   */
  deviceId: z.string().optional(),
  biometric: z.boolean().optional(),
});
export type CommandConfirmBody = z.infer<typeof CommandConfirmBody>;

export const PendingChangeView = z.object({
  id: z.string(),
  humanId: z.string(),
  card: z.unknown(),
  decision: z.enum(["needs_yes", "needs_device"]),
  createdAt: z.string(),
  /**
   * When the card lapses unanswered; null for a chat, Talk or voice read-back, which waits until
   * it is answered (l4-selftasks-chat, L4-selftasks-117; the owner, 2026-11-17).
   */
  expiresAt: z.string().nullable(),
  readback: z.string(),
  wordsUsed: z.string(),
});
export type PendingChangeView = z.infer<typeof PendingChangeView>;

export const ChangeLogView = z.object({
  id: z.string(),
  humanId: z.string().nullable(),
  agentId: z.string().nullable(),
  wordsUsed: z.string(),
  commands: z.array(z.unknown()),
  before: z.unknown(),
  after: z.unknown(),
  scope: z.enum(["session", "project", "global"]),
  projectId: z.string().nullable(),
  expiresAt: z.string().nullable(),
  undoState: z.enum(["undoable", "undone", "expired", "irreversible"]),
  undoneAt: z.string().nullable(),
  source: z.string(),
  sentence: z.string(),
  /** True while POST /changes/:id/undo would work. */
  undoable: z.boolean(),
  /**
   * Why Undo would not work although the row is still `undoable` (U-061): the task moved on,
   * the note was read. Absent or null when Undo is offered or the row is no longer undoable.
   */
  undoBlockedReason: z.string().nullable().optional(),
  createdAt: z.string(),
  version: z.number().int(),
  /**
   * W15-36: the row's project and people in words (design §5 rule 3: never an id). The
   * project's name as it is now: a removed project (its creation undone) reads "<name>
   * (removed)", with `projectRemoved` true, and is shown without a link. Absent from an older
   * daemon; a screen then shows no project rather than its id.
   */
  projectName: z.string().nullable().optional(),
  projectRemoved: z.boolean().optional(),
  /** Who asked: the person's name (`humanId`), else the agent's (`agentId`). */
  humanName: z.string().nullable().optional(),
  agentName: z.string().nullable().optional(),
  /**
   * d1109-selftasks-chat (SC-7): the project's agent made the change (its own fix of the task
   * list, in a session or from chat): the row names the agent, never the person.
   */
  byAgent: z.boolean().optional(),
  /** With `byAgent`: it did so on the person's own line, in Chat, by voice or by email. */
  askedByYou: z.boolean().optional(),
  /**
   * l4-selftasks-carried (L4f-left-4): the agent's own fixes and a change the person named, read
   * back on one card and made at their yes: the row names both ("J and Alice"). Absent from an
   * older daemon.
   */
  byYouAndAgent: z.boolean().optional(),
});
export type ChangeLogView = z.infer<typeof ChangeLogView>;

// ---------------------------------------------------------------------------------------
// Voice (spec O, Q.4, Q.5; ADR 0012, ADR 0048): the voice loop over the conversation agent,
// reached by the shells through these routes. Audio travels as 16-bit PCM; the daemon never
// stores it unless audio storage is on, and the views never carry a key.

export const VOICE_MODES = ["push_to_talk", "open_mic"] as const;
export type VoiceModeName = (typeof VOICE_MODES)[number];
export const VOICE_STATES = ["idle", "listening", "transcribing", "thinking", "speaking"] as const;
/**
 * How the agent replies in a voice session: `voice` speaks the reply; `text` streams it as text
 * only (the `model_delta` and `sentence` frames): no TTS, no audio frames, no first audio and no
 * heard figure; the turn ends when the text is complete and a press stops the generation.
 */
export const VOICE_REPLY_MODES = ["voice", "text"] as const;
/** How many ended turns `VoiceSessionView.recentTurns` carries. */
export const VOICE_RECENT_TURNS = 8;
export type VoiceReplyModeName = (typeof VOICE_REPLY_MODES)[number];

/** The provider the registry's policy picked, with the reason the Extensions panel shows. */
export const VoiceProviderView = z.object({
  name: z.string(),
  kind: z.enum(["local", "cloud", "fake"]),
  policy: z.enum(["preferred", "local", "cloud", "fake"]),
  reason: z.string(),
});
export type VoiceProviderView = z.infer<typeof VoiceProviderView>;

/** One registered provider: availability and, for a cloud one, its key by reference only. */
export const VoiceProviderStatusView = z.object({
  name: z.string(),
  kind: z.enum(["local", "cloud", "fake"]),
  available: z.boolean(),
  reason: z.string(),
  secretRef: z.string().optional(),
  secretConfigured: z.boolean().optional(),
  selected: z.boolean(),
});
export type VoiceProviderStatusView = z.infer<typeof VoiceProviderStatusView>;

/** One side's preferred provider: the Extensions row that chose it, or the environment override. */
export const VoicePreferenceView = z.object({
  name: z.string(),
  source: z.enum(["env", "extension"]),
  extensionId: z.string().nullable(),
  /** The row's name (`voice-deepgram`); null for the environment override. */
  extension: z.string().nullable(),
  /**
   * Every registered provider the row stands for on this side, `name` first (`voice-local`:
   * kokoro, piper); the row is in force when the pick is any of them. The environment names one.
   */
  providers: z.array(z.string()),
});
export type VoicePreferenceView = z.infer<typeof VoicePreferenceView>;

/**
 * A voice row that is not in force for a side, with the reason the panel shows: switched off,
 * its key not granted or without a value, another row in force, an environment override, or
 * none of its providers registered.
 */
export const VoicePreferenceSkipView = z.object({
  extensionId: z.string(),
  extension: z.string(),
  side: z.enum(["stt", "tts"]),
  provider: z.string().nullable(),
  reason: z.string(),
});
export type VoicePreferenceSkipView = z.infer<typeof VoicePreferenceSkipView>;

/** What the Extensions panel chose (spec O.4), read afresh for every status and session. */
export const VoicePreferencesView = z.object({
  stt: VoicePreferenceView.nullable(),
  tts: VoicePreferenceView.nullable(),
  skipped: z.array(VoicePreferenceSkipView),
});
export type VoicePreferencesView = z.infer<typeof VoicePreferencesView>;

export const VoiceStatusView = z.object({
  available: z.boolean(),
  /** Why voice is unavailable (no provider, no key, no model credential), or how it was picked. */
  reason: z.string(),
  stt: VoiceProviderView.nullable(),
  tts: VoiceProviderView.nullable(),
  statuses: z.object({
    stt: z.array(VoiceProviderStatusView),
    tts: z.array(VoiceProviderStatusView),
  }),
  /** The panel's choice per side and every enabled voice row not in force, with the reason. */
  preferences: VoicePreferencesView,
  sessions: z.number().int(),
  maxSessions: z.number().int(),
  modes: z.array(z.enum(VOICE_MODES)),
});
export type VoiceStatusView = z.infer<typeof VoiceStatusView>;

export const StartVoiceSessionBody = z.object({
  projectId: z.string().optional(),
  /** BCP-47; the spoken approval rules and the providers use it. */
  language: z.string().optional(),
  mode: z.enum(VOICE_MODES).optional(),
  /** Default `voice`. */
  replyMode: z.enum(VOICE_REPLY_MODES).optional(),
});
export type StartVoiceSessionBody = z.infer<typeof StartVoiceSessionBody>;

/** `replyMode` sets how this turn's reply (and the next ones) go out; the session keeps it. */
export const VoicePressBody = z.object({
  pressed: z.boolean(),
  replyMode: z.enum(VOICE_REPLY_MODES).optional(),
});
export type VoicePressBody = z.infer<typeof VoicePressBody>;

/** Capture rates real devices produce; the loop resamples to 16 kHz, so an absurd rate is refused. */
export const VOICE_SAMPLE_RATE = { min: 8000, max: 192_000 } as const;

/** A captured chunk: 16-bit signed little-endian PCM, base64 in JSON (or raw as octet-stream). */
export const VoiceAudioBody = z.object({
  pcm: z.string().min(1),
  sampleRate: z.number().int().min(VOICE_SAMPLE_RATE.min).max(VOICE_SAMPLE_RATE.max),
  channels: z.number().int().min(1).max(8),
  /** Position of the first sample on the capture timeline, ms. */
  timestampMs: z.number().nonnegative(),
});
export type VoiceAudioBody = z.infer<typeof VoiceAudioBody>;

/**
 * What the human heard (`POST /voice/sessions/:id/heard`): the panel's player measures, per
 * turn, from the push-to-talk release (Send or the hotkey) to the moment its first chunk of
 * the reply reaches the speaker (the chunk's scheduled start in context time mapped to the
 * page's clock, plus the output device's latency), on the page's own clock. One per turn; it
 * lands on the turn's `voice.turn` row as `latency.heardFirstAudioMs`, or as a `voice.heard`
 * row when that row was already written.
 */
export const VOICE_HEARD_MAX_MS = 3_600_000;
export const VoiceHeardBody = z.object({
  turn: z.number().int().min(1),
  heardFirstAudioMs: z.number().min(0).max(VOICE_HEARD_MAX_MS),
});
export type VoiceHeardBody = z.infer<typeof VoiceHeardBody>;

export const VoiceHeardView = z.object({
  turn: z.number().int(),
  /** Rounded to the millisecond. */
  heardFirstAudioMs: z.number().int(),
  /** `voice.turn` when the turn was still running, `voice.heard` when its row was written. */
  recordedOn: z.enum(["voice.turn", "voice.heard"]),
});
export type VoiceHeardView = z.infer<typeof VoiceHeardView>;

export const VoiceTextBody = z.object({
  text: z.string().min(1),
  replyMode: z.enum(VOICE_REPLY_MODES).optional(),
});
export type VoiceTextBody = z.infer<typeof VoiceTextBody>;

/** The shell's answer to a read-back without speaking: a tap confirms, "no" cancels. */
export const VoiceAnswerBody = z.object({ answer: z.enum(["tap", "no"]) });
export type VoiceAnswerBody = z.infer<typeof VoiceAnswerBody>;

const VoiceLatencyStage = z.object({
  ms: z.number().nullable(),
  targetMs: z.number(),
  withinTarget: z.boolean(),
});

/** The per-stage latency report of one turn (spec O.5): each part measured, shown, compared. */
export const VoiceLatencyView = z.object({
  turn: z.number().int(),
  endOfTurnMs: z.number().nullable(),
  finalTranscriptMs: z.number().nullable(),
  modelFirstTokenMs: z.number().nullable(),
  firstAudioMs: z.number().nullable(),
  totalToFirstAudioMs: z.number().nullable(),
  stages: z.object({
    endOfTurn: VoiceLatencyStage,
    finalTranscript: VoiceLatencyStage,
    modelFirstToken: VoiceLatencyStage,
    firstAudio: VoiceLatencyStage,
    total: VoiceLatencyStage,
  }),
  withinTarget: z.boolean(),
  firstSentenceMs: z.number().nullable(),
  ttsFirstByteMs: z.number().nullable(),
  interrupted: z.boolean(),
  noResponse: z.boolean(),
  targets: z.object({
    endOfTurnMs: z.number(),
    finalTranscriptMs: z.number(),
    modelFirstTokenMs: z.number(),
    firstAudioMs: z.number(),
    totalToFirstAudioMs: z.number(),
  }),
});
export type VoiceLatencyView = z.infer<typeof VoiceLatencyView>;

/**
 * A spoken or tapped approval decision, logged with the exact transcript line (spec O.7) and
 * the registry's outcome: `approved` is what the human's answer meant, `status` what the
 * registry did with it (`pending` when the line was not an answer and the card still waits,
 * `done` / `partial` / `cancelled`, or `refused` with the `reason`: a card answered elsewhere
 * or expired, a high-risk card that needs the paired device).
 */
export const VoiceApprovalView = z.object({
  turn: z.number().int(),
  line: z.string(),
  approved: z.boolean(),
  matched: z.string().nullable(),
  blockedBy: z.enum(["negation", "question", "qualifier", "deferral", "ambiguous"]).nullable(),
  at: z.string(),
  subject: z.string().optional(),
  method: z.enum(["spoken", "tap", "no"]),
  pendingId: z.string(),
  commands: z.array(z.string()),
  status: z.enum(["done", "partial", "pending", "cancelled", "refused"]),
  reason: z.string().nullable(),
});
export type VoiceApprovalView = z.infer<typeof VoiceApprovalView>;

export const VoiceTurnView = z.object({
  turn: z.number().int(),
  source: z.enum(["audio", "text"]),
  /** How the reply went out; a `text` reply played nothing (no first audio, nothing heard). */
  replyMode: z.enum(VOICE_REPLY_MODES),
  /**
   * A press came while this turn transcribed: its words went on in the next turn (no reply of
   * its own). `carriedFrom` on that next turn names it: its model call got both utterances.
   */
  continued: z.boolean(),
  carriedFrom: z.number().int().nullable(),
  /** The final transcript. */
  said: z.string(),
  /** The assistant line that was played. */
  heard: z.string(),
  /**
   * The agent's reply; null when the bridge answered the line itself: a spoken answer to a
   * card (refused and read back again, or confirmed or cancelled through the registry).
   */
  reply: ChatReplyView.nullable(),
  approval: VoiceApprovalView.nullable(),
  /** The registry's result when this turn answered a card (its sentence, change log id, undo). */
  outcome: CommandResultViewSchema.nullable(),
  /** The card waiting after this turn: read back, needs a yes, a tap or the device. */
  pending: ChatPendingView.nullable(),
  latency: VoiceLatencyView,
  audioChunks: z.number().int(),
  audioStored: z.boolean(),
  interrupted: z.boolean(),
  unspokenText: z.string().nullable(),
  error: z.object({ code: z.string(), message: z.string() }).nullable(),
});
export type VoiceTurnView = z.infer<typeof VoiceTurnView>;

export const VoiceSessionView = z.object({
  id: z.string(),
  state: z.enum(VOICE_STATES),
  turn: z.number().int(),
  mode: z.enum(VOICE_MODES),
  /** How the next reply goes out (`StartVoiceSessionBody`, `VoicePressBody`). */
  replyMode: z.enum(VOICE_REPLY_MODES),
  language: z.string().nullable(),
  projectId: z.string().nullable(),
  /** The conversation session whose event log holds the chat, the approvals and the turns. */
  conversationSessionId: z.string(),
  providers: z.object({ stt: VoiceProviderView, tts: VoiceProviderView }),
  pending: ChatPendingView.nullable(),
  startedAt: z.string(),
  endedAt: z.string().nullable(),
  turns: z.number().int(),
  lastTurn: VoiceTurnView.nullable(),
  /**
   * The last `VOICE_RECENT_TURNS` ended turns, in the order they ended (`lastTurn` is the last
   * of them): a shell without the event stream that missed a turn (a barge-in while it waited
   * for the previous one) completes its lines from here. Only `GET /voice/sessions/:id`
   * carries it; the press, start and stop answers leave it out.
   */
  recentTurns: z.array(VoiceTurnView).optional(),
  /** The last event's seq, for `GET /voice/sessions/:id/events?afterSeq=`. */
  lastSeq: z.number().int(),
});
export type VoiceSessionView = z.infer<typeof VoiceSessionView>;

/** What a captured chunk's post answers: the session's state, nothing more (many per second). */
export const VoiceAudioAckView = z.object({
  id: z.string(),
  state: z.enum(VOICE_STATES),
  turn: z.number().int(),
  lastSeq: z.number().int(),
});
export type VoiceAudioAckView = z.infer<typeof VoiceAudioAckView>;

export const VoiceAnswerView = z.object({
  pendingId: z.string(),
  answer: z.enum(["tap", "no"]),
  result: CommandResultViewSchema,
  approval: VoiceApprovalView,
});
export type VoiceAnswerView = z.infer<typeof VoiceAnswerView>;

/**
 * One frame of `GET /voice/sessions/:id/events`. `type` is the loop's event type (`state`,
 * `turn_start`, `transcript_partial`, `transcript_final`, `model_delta`, `sentence`, `audio`,
 * `speaking_start`, `speaking_end`, `barge_in`, `turn_end`, `error`) or the bridge's
 * (`voice.first_audio`, `voice.readback` = approval needed, `voice.approval`, `voice.answer`,
 * `voice.turn` = done, `voice.stopped`); `data` holds the event's fields without `type` and
 * `turn`. An `audio` frame's data is `{ sentenceIndex, sampleRate, channels, timestampMs,
 * pcm }` with `pcm` base64 16-bit PCM; audio frames are never replayed on a resume.
 */
export const VoiceEventView = z.object({
  seq: z.number().int(),
  at: z.string(),
  type: z.string(),
  turn: z.number().int().nullable(),
  data: z.unknown(),
});
export type VoiceEventView = z.infer<typeof VoiceEventView>;

/** Server-sent event names on GET /voice/sessions/:id/events. */
export type VoiceSseEvent =
  | { event: "voice.event"; data: VoiceEventView }
  | { event: "heartbeat"; data: { at: string } };

// ---------------------------------------------------------------------------------------
// Read aloud (spec A.6 "readable aloud", L.6 "TTS for summaries and alerts"; ADR 0063): a text
// synthesised sentence by sentence through the registry's TTS and streamed to the shell the
// way a voice turn's reply is. No model call: it works without a model credential.

export const SPEAK_STATES = ["speaking", "done", "cancelled", "failed"] as const;

export const SpeakSubjectView = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("project"), id: z.string(), name: z.string() }),
  z.object({ kind: z.literal("session"), id: z.string(), projectId: z.string().nullable() }),
  z.object({ kind: z.literal("notification"), id: z.string(), notificationKind: z.string() }),
]);
export type SpeakSubjectView = z.infer<typeof SpeakSubjectView>;

export const SpeakBody = z.object({
  /** BCP-47 for the provider; default: the provider's own. */
  language: z.string().optional(),
});
export type SpeakBody = z.infer<typeof SpeakBody>;

export const SpeakView = z.object({
  id: z.string(),
  subject: SpeakSubjectView,
  /** Who asked: `ui` (the button), `chat` / `voice` (the `summary.speak` command), `notification`. */
  source: z.string(),
  state: z.enum(SPEAK_STATES),
  /** The whole text, echoed so the screen shows what is being read. */
  text: z.string(),
  sentences: z.array(z.string()),
  /** The sentences whose playback started (what the person heard so far). */
  heard: z.string(),
  unspokenText: z.string().nullable(),
  audioChunks: z.number().int(),
  audioStored: z.literal(false),
  firstAudioMs: z.number().nullable(),
  provider: VoiceProviderView,
  /** The session whose log carries the `voice.speak` row. */
  conversationSessionId: z.string(),
  startedAt: z.string(),
  endedAt: z.string().nullable(),
  error: z.object({ code: z.string(), message: z.string() }).nullable(),
  /** The last event's seq, for `GET /speak/:id/events?afterSeq=`. */
  lastSeq: z.number().int(),
});
export type SpeakView = z.infer<typeof SpeakView>;

/**
 * One frame of `GET /speak/:id/events`: `sentence` (every sentence up front, `{ index, text }`),
 * `audio` (the voice loop's frame: `{ sentenceIndex, sampleRate, channels, timestampMs, pcm }`,
 * live only), `speaking_start` (`{ firstAudioMs }`), `speaking_end`, `error`, `speak.done`
 * (`{ record }`).
 */
export const SpeakEventView = z.object({
  seq: z.number().int(),
  at: z.string(),
  type: z.string(),
  data: z.unknown(),
});
export type SpeakEventView = z.infer<typeof SpeakEventView>;

/**
 * The `speak.started` frame on `GET /events`: a speech player attaches to the utterance's
 * stream to play it. `player` says who plays it: `requester` (the Read aloud button that asked
 * follows it itself) or `any` (an alert, `summary.speak` by chat: every speech player plays it).
 */
export const SpeakStartedView = z.object({
  id: z.string(),
  subject: SpeakSubjectView,
  source: z.string(),
  player: z.enum(["requester", "any"]),
  sentences: z.number().int(),
});
export type SpeakStartedView = z.infer<typeof SpeakStartedView>;

export const ErrorBody = z.object({
  code: z.string(),
  message: z.string(),
  details: z.record(z.string(), z.unknown()).optional(),
});

/** Server-sent event names on GET /events and GET /sessions/:id/events. */
export type DaemonSseEvent =
  | { event: "session.event"; data: EventView }
  | { event: "inbox.changed"; data: { blockingCount: number; needsYouCount?: number } }
  | { event: "session.changed"; data: SessionView }
  | { event: "project.changed"; data: { id: string } }
  | { event: "extension.changed"; data: { type: string; id: string; name: string } }
  | {
      event: "restart.requested";
      data: { reason: string; targetVersion: string; fromVersion: string; exitCode: number };
    }
  /** Desktop control's on-screen indicator (spec S.32): the shells show a banner while `on`. */
  | { event: "desktop.indicator"; data: DesktopIndicatorEventData }
  | { event: "heartbeat"; data: { at: string } };

/**
 * Route table. Paths are relative to the daemon base URL (http://127.0.0.1:<port>); all need
 * `Authorization: Bearer <token>` where the token comes from the daemon file in the runtime
 * directory (desktop shell) or from a device pairing (phone, web).
 */
// ---------------------------------------------------------------------------------------------
// Agent email (spec S.15 to S.29, T.14): the Settings -> Capabilities -> Email page

export const EMAIL_MODES = [
  "off",
  "read_only",
  "draft_only",
  "allowlist",
  "full_discretion",
] as const;
export type EmailMode = (typeof EMAIL_MODES)[number];

/**
 * The agent's email configuration as `GET|PUT /agents/:agentId/email/settings` serve it: the
 * daemon's browser-safe copy of `AgentEmailConfigSchema` in
 * `packages/capabilities/src/email/types.ts` (which pulls `@forerunner/platform`). Field for
 * field; the mirror is more lenient (plain strings where the capability validates addresses,
 * domains, secret references and the marker) but never narrower.
 * `test/email-routes-wiring.test.ts` parses the daemon's answer with both and compares the
 * key sets so drift fails before a screen does. Mailbox credentials are secret references
 * (`secret:<name>`), never values: the capability refuses anything else on PUT.
 */
export const EmailImapView = z.object({
  host: z.string(),
  port: z.number().int(),
  secure: z.boolean(),
  user: z.string(),
  passwordRef: z.string(),
  folder: z.string(),
  draftsFolder: z.string(),
});
export const EmailSmtpView = z.object({
  host: z.string(),
  port: z.number().int(),
  secure: z.boolean(),
  user: z.string(),
  passwordRef: z.string(),
});
export const EmailMailboxView = z.object({
  /** The agent's own address, never the human's personal inbox (S.15). */
  address: z.string(),
  imap: EmailImapView.nullable(),
  smtp: EmailSmtpView.nullable(),
});
export type EmailMailboxView = z.infer<typeof EmailMailboxView>;
export const EmailSendingSettingsView = z.object({
  mode: z.enum(EMAIL_MODES),
  allowlist: z.object({ addresses: z.array(z.string()), domains: z.array(z.string()) }),
  dailySendCap: z.number().int().min(0),
  perRecipientDailyCap: z.number().int().min(0),
  signature: z.object({ enabled: z.boolean(), text: z.string() }),
  /** One-click pause (S.28): every send is held while true. */
  paused: z.boolean(),
  dailyDigest: z.boolean(),
  mailbox: EmailMailboxView.nullable(),
});
export const EmailCommandSettingsView = z.object({
  enabled: z.boolean(),
  registeredHumanAddress: z.string().nullable(),
  /** The private subject tag, e.g. "[FR-7k2q]"; `POST .../email/rotate-marker` replaces it. */
  marker: z.string(),
  pollIntervalMs: z.number().int(),
  perEmailCapUsdMicro: z.number().int().nullable(),
  dailyTaskCap: z.number().int(),
  autonomyLevel: z.number().int().min(0).max(4),
});
export const EmailSettingsView = z.object({
  settings: EmailSendingSettingsView,
  commands: EmailCommandSettingsView,
});
export type EmailSettingsView = z.infer<typeof EmailSettingsView>;

/** The PUT body: a partial on either half (`AgentEmailConfigPatch`); the capability merges and validates. */
export interface EmailSettingsPatchBody {
  settings?: Partial<
    Omit<z.infer<typeof EmailSendingSettingsView>, "mailbox"> & {
      mailbox: {
        address: string;
        imap: Partial<z.infer<typeof EmailImapView>> | null;
        smtp: Partial<z.infer<typeof EmailSmtpView>> | null;
      } | null;
    }
  >;
  commands?: Partial<z.infer<typeof EmailCommandSettingsView>>;
}

/** One sent copy as `GET /agents/:agentId/email/sent` lists it (S.26), newest first. */
export const EmailSentRowView = z.looseObject({
  id: z.string(),
  kind: z.string(),
  messageId: z.string(),
  to: z.array(z.string()),
  cc: z.array(z.string()),
  subject: z.string(),
  text: z.string(),
  mode: z.string(),
  signature: z.boolean(),
  toHuman: z.boolean(),
  sentAt: z.string(),
});
export type EmailSentRowView = z.infer<typeof EmailSentRowView>;
export const EmailSentView = z.object({ rows: z.array(EmailSentRowView), since: z.string() });
export type EmailSentView = z.infer<typeof EmailSentView>;

/**
 * One email command as `GET /agents/:agentId/email/commands` lists it (T.14): the email, its
 * interpretation and its result are one `email.command` audit row; `obeyed` false carries the
 * gate's reason in `deniedReason` (`ignored: <reason>`).
 */
export const EmailCommandRowView = z.object({
  id: z.string(),
  occurredAt: z.string(),
  obeyed: z.boolean(),
  deniedReason: z.string().nullable(),
  sessionId: z.string().nullable(),
  email: z.record(z.string(), z.unknown()),
  result: z.record(z.string(), z.unknown()),
});
export type EmailCommandRowView = z.infer<typeof EmailCommandRowView>;
export const EmailCommandsView = z.object({ rows: z.array(EmailCommandRowView) });
export type EmailCommandsView = z.infer<typeof EmailCommandsView>;
export const EmailPausedView = z.object({ paused: z.boolean() });
export type EmailPausedView = z.infer<typeof EmailPausedView>;
export const EmailMarkerView = z.object({ marker: z.string() });
export type EmailMarkerView = z.infer<typeof EmailMarkerView>;

// ---------------------------------------------------------------------------------------
// Cloud runner vault unlock, device side (spec S.12, ADR 0033, ADR 0068): the desktop inbox's
// unlock card asks the daemon, which holds the OS keyring, to wrap the runner's vault key to
// the challenge; the key never crosses this API, only the wrapped answer does.

/** Whether this computer can answer a runner's unlock: never the key, only its presence. */
export const RunnerKeyStatusView = z.object({
  runnerId: z.string(),
  available: z.boolean(),
  /** The vault backend the key would come from: keyring, file or memory. */
  backend: z.string(),
  /** Why the card is read-only here, when `available` is false. */
  reason: z.string().nullable(),
});
export type RunnerKeyStatusView = z.infer<typeof RunnerKeyStatusView>;

export const RunnerUnlockWrapBody = z.object({
  /**
   * The open unlock request the runner filed. The daemon reads the challenge from its own
   * store, never from the body, so a caller cannot have the key wrapped to a key pair of its
   * choosing.
   */
  requestId: z.string().min(1).max(200),
  /** Set (ISO-8601) or clear (null) the human's auto-unlock window with this answer. */
  autoUnlockUntil: z.string().nullable().optional(),
});
export type RunnerUnlockWrapBody = z.infer<typeof RunnerUnlockWrapBody>;

/** The answer the inbox sends to the request: ciphertext and public keys only. */
export const RunnerUnlockAnswerView = z.object({
  challengeId: z.string(),
  devicePublicKey: z.string(),
  iv: z.string(),
  ciphertext: z.string(),
  tag: z.string(),
  autoUnlockUntil: z.string().nullable().optional(),
});
export type RunnerUnlockAnswerView = z.infer<typeof RunnerUnlockAnswerView>;

/**
 * d1109-onerepo-join (OJ-05): the Make one project dialog's facts (GET /projects/:id/join-preview):
 * the projects that share the link with their figures, and, for each as the kept one, what moves,
 * what stays, the kept project's settings that differ and what holds the join now (null when
 * nothing does). `keepOnly`: a project worked on together with another Forerunner, which is the
 * one kept (OJ-11), with its line.
 */
export const JoinPreviewView = z.object({
  projectId: z.string(),
  shared: z
    .object({
      text: z.string(),
      projects: z.array(z.object({ id: z.string(), name: z.string() })),
    })
    .nullable(),
  projects: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      together: z.boolean(),
      lines: z.array(z.string()),
    }),
  ),
  ifKept: z.record(
    z.string(),
    z.object({
      moves: z.string(),
      stays: z.string(),
      settings: z.array(z.string()),
      refusal: z.string().nullable(),
    }),
  ),
  keepOnly: z.string().nullable(),
  keepOnlyLine: z.string().nullable(),
  /**
   * w8-together (OJ-11): the together form (`?together=1`), for a project already here whose
   * repository is another Forerunner's project: the name it becomes (read from GitHub now), the
   * press's one sentence, its one line on GitHub, what stays, and what holds it (GitHub not
   * answering among them). Null on Make one project's form; absent from an older daemon.
   */
  together: z
    .object({
      /** The project it becomes (the screen lands there after the press); never shown. */
      projectId: z.string().nullable(),
      name: z.string().nullable(),
      sentence: z.string().nullable(),
      github: z.string().nullable(),
      stays: z.string(),
      refusal: z.string().nullable(),
    })
    .nullable()
    .optional(),
});
export type JoinPreviewView = z.infer<typeof JoinPreviewView>;

/**
 * d1109-run-visible (V-1, ADR 0118 point 12; D8): one entry of the run indicator, `GET /running`
 * and the `run.changed` frame on `GET /events`. In the daemon's words (`daemon/run-indicator.ts`),
 * so the header's bar, Home, the Overview, Talk, the Sessions list, the tray and the window title
 * say the same: `text` is '<project> · <what>' within 80 characters ('Quote page · the coder
 * works on "Style the page"', 'Forerunner · the critic's monthly check on known examples', 'Quote
 * page · waiting until 15:40, then it goes on'). `stop` is what Stop offers ('after': Stop after
 * this task, 'now': Stop now, 'all': Stop all); a person's session waiting to go on after its
 * credential wait offers none and `cancel` (POST /projects/:id/continuation/cancel), and another
 * device's session (`elsewhere`) offers only 'all' (w8h-own-devices-rest, W8g-od2-stopmenu: this
 * computer cannot stop it). `nextProject` names a person start of another project waiting behind
 * it; `explain` is the open form's sentence of what the critic's monthly check does, or, for
 * another device's session, the sentence Stop on it answers (where it runs, or when its computer
 * was last seen). `key` is stable while the entry lasts.
 */
export const RUN_STATES = [
  "planning",
  "working",
  "reviewing",
  "between",
  "wrapping",
  "stopping",
  "calibrating",
  "waiting",
] as const;
export const RunningView = z.object({
  key: z.string(),
  sessionId: z.string().nullable(),
  projectId: z.string().nullable(),
  projectName: z.string(),
  state: z.enum(RUN_STATES),
  what: z.string(),
  text: z.string(),
  since: z.string().nullable(),
  stop: z.array(z.enum(["after", "now", "all"])),
  cancel: z.boolean(),
  nextProject: z.string().nullable(),
  explain: z.string().nullable(),
  /**
   * d1109-cred-screens (CS-7): links beside the entry, in the daemon's words: "Answer" (the open
   * ask card a task of the session, or the waiting session, waits on) and "Change the allowance"
   * (a session waiting on the subscription's share). Absent when none (and from an older daemon).
   */
  links: z.array(z.object({ label: z.string(), to: z.string() })).optional(),
  /**
   * w8g-own-devices (W8f-left-8): a session another of the person's devices runs: 'running'
   * while that device was seen within the claim's TTL, 'gone' when it was not (the text then
   * says when it was last seen, and nothing pulses or counts). Stop all stops this computer's
   * sessions only, and its line says so while such an entry is listed. Absent: this computer's.
   */
  elsewhere: z.enum(["running", "gone"]).optional(),
});
export type RunningView = z.infer<typeof RunningView>;

/**
 * skills-run (SK-5, SK-6; ADR 0124): the Extensions panel's Skills group. Every skill this
 * Forerunner knows: each project's repository skills (read from the default branch's head on
 * every GET) and the skills added from elsewhere, each with its switch, its "Used in" line in
 * words and its uses as the "Use in" editor sends them back (PutSkillUsesSchema).
 */
export const SkillUseView = z.object({
  project: z.string(),
  agents: z.union([z.literal("all"), z.array(z.string())]),
});
export type SkillUseView = z.infer<typeof SkillUseView>;
export const SkillView = z.object({
  /** `repo:<project id>:<name>` for a repository skill, the extension row's id for another. */
  key: z.string(),
  name: z.string(),
  description: z.string(),
  /** A repository skill's head commit or folder hash; another skill's version. */
  version: z.string(),
  origin: z.enum(["repository", "folder", "fetched"]),
  /** A repository skill's project, under which the panel lists it; null for another skill. */
  projectId: z.string().nullable(),
  projectName: z.string().nullable(),
  enabled: z.boolean(),
  uses: z.array(SkillUseView),
  /** "Invoices: every agent but the critic"; "All projects: Coder and the critic". */
  usedIn: z.string(),
  /** Where it comes from, in words: "From this project's repository, read 5 December 14:02". */
  from: z.string(),
  /** Why it cannot be used, in one sentence, or null. */
  problem: z.string().nullable(),
  /** The files left out because they look like they hold a key, in one sentence, or null. */
  note: z.string().nullable(),
});
export type SkillView = z.infer<typeof SkillView>;
export const SkillsView = z.object({
  skills: z.array(SkillView),
  /** The agents a skill can be used by, in the editor's order, with their names in words. */
  agents: z.array(z.object({ id: z.string(), label: z.string() })),
  /** The projects a skill added from elsewhere can be used in, by name. */
  projects: z.array(z.object({ id: z.string(), name: z.string() })),
  /**
   * W8j-win-skfindred: the projects whose repository is still being read when the list stopped
   * waiting for it (3 s), each with the panel's sentence ("This project's skills are still being
   * read from its repository; this list updates when the read ends."). Its skills, when a last
   * list is known, are in `skills`; the daemon sends `extension.changed` when the read ends.
   */
  reading: z.array(z.object({ projectId: z.string(), projectName: z.string(), line: z.string() })),
  /**
   * sk-carried-rest (W8j-wf-firstfail): the projects whose repository could not be read at the
   * last read, with nothing kept from an earlier one (out of reach, a refused credential, no
   * copy), each with the panel's sentence saying why ("This project's skills cannot be read now:
   * its repository could not be reached."). A project is never in both lists; a read that works
   * lists its skills and takes it out. Absent from an older daemon.
   */
  unreadable: z
    .array(z.object({ projectId: z.string(), projectName: z.string(), line: z.string() }))
    .default([]),
});
export type SkillsView = z.infer<typeof SkillsView>;
export const PutSkillUsesBody = z.object({ uses: z.array(SkillUseView) });
export type PutSkillUsesBody = z.infer<typeof PutSkillUsesBody>;
export const ToggleSkillBody = z.object({ enabled: z.boolean() });

/**
 * skills-find (SK-16..SK-23; ADR 0124 amendment 2026-12-05): the person's trusted skill
 * sources, the search over them, Fetch with one press, updates and removal. Search results and
 * source lists are shown to the person only: nothing of them reaches a model.
 */
export const SkillSourceView = z.object({
  id: z.string(),
  /** "anthropics/skills", "git.example.com/team/skills, folder skills", "/home/me/skills". */
  label: z.string(),
  locator: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("git"), url: z.string() }),
    z.object({ kind: z.literal("local"), path: z.string() }),
  ]),
  folder: z.string().nullable(),
  local: z.boolean(),
  readAt: z.string().nullable(),
  /** "Read 5 December 14:02." or why it cannot be read now and when the list is from. */
  status: z.string(),
  skills: z.number().int().nullable(),
});
export type SkillSourceView = z.infer<typeof SkillSourceView>;
export const SkillSourcesView = z.object({ sources: z.array(SkillSourceView) });
export type SkillSourcesView = z.infer<typeof SkillSourcesView>;
export const AddSkillSourceBody = z.object({
  /** owner/name, an https address or a folder on this computer. */
  address: z.string().min(1).max(1000),
  folder: z.string().max(500).nullable().optional(),
});
export type AddSkillSourceBody = z.infer<typeof AddSkillSourceBody>;
export const SkillSearchResultView = z.object({
  sourceId: z.string(),
  source: z.string(),
  name: z.string(),
  description: z.string(),
  license: z.string().nullable(),
  folder: z.string(),
  /** This source's skill is fetched already: its row's key. */
  fetchedKey: z.string().nullable(),
  /** Another fetched skill holds the name: where it is from. */
  takenFrom: z.string().nullable(),
});
export type SkillSearchResultView = z.infer<typeof SkillSearchResultView>;
export const SkillSearchView = z.object({
  results: z.array(SkillSearchResultView),
  sources: z.array(SkillSourceView),
});
export type SkillSearchView = z.infer<typeof SkillSearchView>;
export const FetchSkillBody = z.object({
  sourceId: z.string().min(1),
  folder: z.string().min(1).max(500),
  uses: z.array(SkillUseView).max(100),
  /** Replace the fetched skill of the same name (its uses are kept). */
  replace: z.boolean().optional(),
});
export type FetchSkillBody = z.infer<typeof FetchSkillBody>;
export const SkillUpdateView = z.object({
  key: z.string(),
  name: z.string(),
  source: z.string(),
  installed: z.string(),
  available: z.string(),
  changed: z.array(z.string()),
});
export type SkillUpdateView = z.infer<typeof SkillUpdateView>;
export const SkillUpdatesView = z.object({ updates: z.array(SkillUpdateView) });
export type SkillUpdatesView = z.infer<typeof SkillUpdatesView>;

export const DAEMON_ROUTES = {
  health: "GET /health",
  me: "GET /me",
  agents: "GET /agents",
  renameAgent:
    "POST /agents/:id/rename { name } (RenameAgentBody -> AgentView: renames the signed-in human's principal agent, U-025; the name is NFC-normalized and trimmed, 1 to 60 characters, no control characters, and differs (case-insensitively) from the human's other agents, else 409 conflict with cause validation; the critic and other non-principal agents keep their names (409, cause validation); 403 forbidden for another human's agent, 404 for an unknown one; one agent.rename audit row and an agent.changed frame on /events; the same name answers the agent unchanged, nothing written)",
  projects: "GET /projects",
  createProject: "POST /projects",
  project: "GET /projects/:id",
  projectSummary: "GET /projects/:id/summary",
  conversation:
    "GET /projects/:id/conversation?limit= (ConversationView: the project's conversation as the Chat tab and Talk show it, design §3.9: the newest turns (default 100) oldest first, each with what the person said, the reply, the changes it made with whether their Undo still works, and the read-back it showed; `waiting` is the change still waiting for a yes; stored by the daemon, the same after a reload or a restart; 404 for an unknown project)",
  generalConversation:
    "GET /conversation?limit= (ConversationView: the conversation outside any project, as Talk shows it on a screen that is about no project)",
  tasks:
    "GET /projects/:id/tasks?status=&limit= (TaskView[] in run order: the order a session runs them, what a task waits for before it, then priority, then age; each with `display`, its status in words, and `runOrder`)",
  createTask:
    "POST /projects/:id/tasks (CreateTaskBody -> 201 TaskChangeView: through the `task.create` command, so it is in Changes with its Undo; dependsOn must name tasks of the project that are not cancelled, else 409 conflict with cause validation and a message naming them, U-040; `specialist: person` makes a task for the person)",
  task: "GET /tasks/:id (TaskDetailView: the task drawer; 404 for an unknown task)",
  taskEvidence:
    "GET /tasks/:id/evidence?file= (TaskEvidenceFileView: a screenshot the critic's review of the task kept, ADR 0104, named as the drawer's review evidence names it (`<review>/<name>.png`), base64; 404 for an unknown task or a file that is not one of the task's own)",
  updateTask:
    "PUT /tasks/:id (UpdateTaskBody -> TaskChangeView: Edit through the `task.update` command, logged with its Undo; refused 409 conflict with cause validation while the task runs, is being reviewed, is done or cancelled; a stale version is 409 conflict with the task's status now)",
  taskAction:
    "POST /tasks/:id/action (TaskActionBody { version, action, note? } -> TaskChangeView: a person's action on the Tasks tab, design §3.5: make_ready, pause, resume, stop (stops the run, pauses the task), try_again, go_ahead (back to ready without the answers its cards ask for), cancel, reopen (a cancelled task), redo (a done task), mark_done (a ready task whose same work another Forerunner's pull request did and is merged, display.mergedPr: closed as done with no run, no Undo; Redo brings it back); every other one logged with its Undo; a move out of waiting for answers withdraws the task's open Inbox cards; the note goes into the task's next brief; an action the task's status does not offer, or a stale version, is 409 conflict naming the status now)",
  takeOutLook:
    "GET /tasks/:id/take-out (TaskTakeOutLook: what Take this work out would do, with nothing changed, for the question before it: whole, partly (some files of the folder stay), by_hand (later work changed the same lines: the agent's task it offers, with about what it costs) or refused with the sentence why)",
  takeOutTask:
    "POST /tasks/:id/take-out (TaskTakeOutBody: byHand adds the agent's task that takes it out by hand, task_added; else TaskTakeOutAnswer: 'Take this work out' on a merged task, merged-actions: a branch from main that reverts the task's merge by the way its pull request was merged (a merge commit, a squash or a rebase, read from the merge record and the host), pushed with a pull request 'Take out: <title>' that names the done tasks that built on it; never pushes to main; opened with its number, conflict with one Inbox card, or refused with the sentence why; W1, on a task done in the project's folder: its changes leave the folder at once, keeping what was done since, taken_out or conflict)",
  bringInStep:
    "POST /projects/:id/in-step (ADR 0135: one round now that brings the project's folder and its GitHub repository in step; pressing it is also the yes to a first one that was declined; answers the project's card)",
  putBackTask:
    "POST /tasks/:id/put-back (TaskTakeOutAnswer: 'Put it back' on a task whose work was taken out: on GitHub a pull request 'Put back: <title>' that reverts the merged take-out, opened; of the project's folder at once, W1: put_back, conflict when later changes touched the same lines, or refused with the sentence why)",
  setTaskDependencies:
    "POST /tasks/:id/dependencies (SetTaskDependenciesBody { version, dependsOn, reason?, note? } -> TaskChangeView: the tasks it waits on, all of them, through the `task.dependencies` command (logged, with its Undo); an id that is no task of the project, the task itself, a cancelled task or a cycle is 409 conflict with cause validation and a message naming it, a stale version 409 conflict, nothing written; 404 for an unknown task; U-040)",
  cloudCheck:
    "GET /projects/:id/cloud-check (CloudCheckView: what a start in the cloud would do now, or why it cannot; ADR 0138)",
  startCloud:
    "POST /projects/:id/cloud (StartCloudBody { limitUsdMicro } -> CloudWorkAnswer: sends a copy of the project and its tasks to Anthropic's cloud, up to the limit, on the API key; 409 or 400 in words when it cannot)",
  stopCloud:
    "POST /projects/:id/cloud/stop (CloudWorkAnswer: the work in the cloud ends; what is finished is fetched and added)",
  giveUpCloud:
    "POST /projects/:id/cloud/give-up (CloudWorkAnswer: lets go of work that cannot go on without the person's earlier key or cannot be fetched; nothing of it comes in)",
  startCheck:
    "GET /projects/:id/start-check?budgetUsdMicro= (StartCheckView: what a session started now would plan: the ready tasks it would run, those left out for budget (each with `ahead`, what the tasks before it take, C-45) and those waiting on a task not done, priced and cut as the runner does; without a budget the project's session cap; waitingForSandbox: the tier 2+ tasks that wait while the Docker sandbox is not ready, with the step, U-079; 404 for an unknown project; U-040)",
  planProject:
    "POST /projects/:id/plan (ProjectPlanBody -> 201 PlanProjectView: the plan written as milestone and task rows; one milestone and a flat task list in small-project mode, spec B.6, where a later plan joins the project's open milestone (reusedMilestone), which keeps its name and takes the plan's new success criteria and a later target date (merged says what was added; an audit row project.plan carries the plan's reason); an unknown dependency, a cycle, an empty plan or one over the caps is refused as 409 conflict with cause validation (ADR 0025) and nothing is written, while a reason, a task title or a milestone name over its limit is shortened at a sentence or a word, never refused (ADR 0103); 404 for an unknown project)",
  transitionTask: "POST /tasks/:id/transition",
  queue:
    "GET /projects/:id/queue?status= (QueueItemView[]: this human's items of the project, newest first, up to 200; status narrows to queued, consumed or dismissed; 404 for an unknown project, 403 forbidden for another human's)",
  enqueue:
    "POST /projects/:id/queue { kind, text, priority? } (EnqueueBody -> 201 QueueItemView: queued for the agent's next session, which reads it at its start)",
  dismissQueueItem:
    "POST /queue/:id/dismiss (QueueItemView: dismissed; 409 conflict when it is no longer queued, 403 forbidden for another human's item)",
  docs: "GET /projects/:id/docs (DocView[]: the standard doc set in order, read from the project's linked folder, this install's docs clone or its workspace, without fetching; drift from the open critic findings)",
  doc: "GET /projects/:id/docs/:path (DocContentView: one doc of the set or a decision record docs/decisions/<name>.md, the path URL-encoded; 404 for a path outside them or a doc not written yet)",
  projectFiles:
    "GET /projects/:id/files (ProjectFilesView: the project's folder on this computer and its files and folders, read-only, without .git and node_modules; folder null before anything was written; for a repository project `copy` says when this computer's copy was last brought to what is merged and names its Local only folder with its line, ADR 0113; design §3.10)",
  onGitHub:
    "GET /projects/:id/github (OnGitHubView: the other Forerunners of the project as its status issue and their pull requests say, from the last read of GitHub; the project counts as shown, so it is read again within about a minute; w8-github-feed)",
  projectPullRequests:
    "GET /projects/:id/pull-requests (ProjectPullRequestsView: the linked repository with its page and the open pull requests that wait for the person: each done task's, with who checked it (review: critic, you or none), and Forerunner's docs PRs (review null), read from the git host when asked; error in words when the host does not answer; repository null without one; closed: the docs PRs a Merge closed in the background with the sentence to say, F18 round 5; ADR 0106)",
  mergePullRequest:
    "POST /projects/:id/pull-requests/:number/merge (PullRequestMergeAnswer, at once: queued with the order the merges run in, the pull requests it builds on first, each a merge commit through the merge step with the person's click as its approval; refused with the sentence why; closed with the sentence when Forerunner's own docs pull request had nothing left to add once rebuilt, F18 round 4; merge-in-app)",
  previewPullRequest:
    "POST /projects/:id/pull-requests/:number/preview (PullRequestPreviewAnswer: ready with the folder on this computer that holds the waiting pull request's version, as merging would give it, beside the project's copy and under its lock, replacing the project's earlier preview; refused with the sentence why; merged-actions)",
  projectFile:
    "GET /projects/:id/files/:path (ProjectFileContentView: one file's text under the folder, the path URL-encoded; content null for a file that is not text; 404 for a path that leaves the folder or does not exist)",
  milestones:
    "GET /projects/:id/milestones (MilestoneView[] in planning order, each with the reason and author of its last change, spec B.5; 404 for an unknown project)",
  changeMilestone:
    "POST /milestones/:id (ChangeMilestoneBody { version, reason, name?, successCriteria?, targetDate?, status? } -> MilestoneView: the change recorded with the human as author and the reason on the row, spec B.5; a missing or blank reason and a stale version are 409 conflict with cause validation / version_conflict, ADR 0025, and nothing moves; 404 for an unknown milestone)",
  runs: "GET /projects/:id/runs?limit=",
  sessions: "GET /sessions?agentId=&projectId=&status=",
  startSession:
    "POST /sessions (StartSessionBody -> 202 StartSessionView: started, queued behind the agent's running session, or deferred by quiet hours; a started one waits up to 15 s for its session and carries it; a waiting one carries `ahead`, the number of the agent's waiting starts before it, which run in order and are never replaced (U-043); a run that fails before its session begins answers that error; kept, with its sentence, when the Claude credential the work needs is out and no session waits to go on: the Start is kept for the reset and starts once then, d1109-starts-engine S-10; 409 with when it goes on while one waits; 403 forbidden with NOT_YOUR_AGENT_START for another person's or an unknown agent id, before anything else, w8f-own-devices W8e-left-28)",
  session: "GET /sessions/:id",
  cancelContinuation:
    "POST /projects/:id/continuation/cancel (-> ContinuationCancelView: d1109-starts-engine S-10, the person's session that waits to go on after its Claude credential, or a Start kept for the reset, is dropped and nothing starts at the reset; its tasks wait for the next Start; l4-starts-sessions L4-money-209: else the person's start of the project waiting in line behind another project's session is dropped; cancelled false when none waited; 404 for an unknown project)",
  sessionEvents: "GET /sessions/:id/events?afterSeq= (JSON) | Accept: text/event-stream (SSE)",
  stopSession:
    "POST /sessions/:id/stop (SessionView; Stop now: ends the session's runs and freezes nothing, a kill in force stays; the task goes back to ready with 'Stopped by you'; a session nothing in this process runs is ended there, design §4.10; a session's stop is registered before its row is written, so one that still prepares (its context step, the project's skills read) answers its row as it is, 'running', and its run ends it killed before any model call, sk-stopfix)",
  pauseSession:
    "POST /sessions/:id/pause (SessionView; Stop after this task: the task in flight finishes, no new one starts, the session ends 'Stopped after the task'; statusText 'Stopping after this task' meanwhile; a session nothing runs is ended at once, design §3.7)",
  kill: "POST /kill",
  killState:
    "GET /kill (KillStateView: whether sessions are stopped, the projects whose sessions Stop all ended (what Continue where it stopped starts again), and, when Continue would start a session there whose project's session budget is above what is left of the month's cap, the one sentence that says the cap pauses its work there; fixup-w8f-start-money, ADR 0118 amended 2026-11-30)",
  resume: "POST /kill/resume",
  shutdown:
    "POST /shutdown (202 { stopping, finishing, stoppedRuns, killedProcesses, revokedTokens, durationMs, scope }; stops every run, finishes a push, a merge, a new repository, the first plan's documents, a Take this work out or a sync with GitHub under way (`finishing`: push | merge | merge_again | repo | docs | take_out | folder | sync | null; GET /health's `closing` says it meanwhile) and lets an approvals sync under way finish (with no word until it reaches GitHub, at most 8 s once nothing counted runs), then the daemon exits 0; 409 when it cannot end its process; the desktop shell's Quit, ADR 0094)",
  inbox:
    "GET /inbox?humanId= (requests with the card's words, an open plan card's planTasks: who does each task here and where it runs, U-078; messages; counts)",
  answerRequest: "POST /requests/:id/answer",
  decisions: "GET /projects/:id/decisions",
  timeline:
    "GET /projects/:id/timeline (ProjectTimelineView: the project's stages, its tasks with the stretches they were worked on or their place in the order, and every entry of its story, newest first; ADR 0129; 404 for an unknown project)",
  peers: "GET /projects/:id/peers (what the other agents on the project are doing)",
  markRead: "POST /messages/:id/read",
  chat: "POST /chat (JSON) | POST /chat/stream (SSE: a turn frame {turnId, startedAt}, step frames {text, at, reset?} while it answers, tokens, then a final reply event; d1109-chat-depth); 404 NO_SUCH_PROJECT for a projectId this computer does not have (fixup-w8f-own-devices-tail)",
  chatStop:
    "POST /chat/turns/:id/stop (ChatStopView: Stop ends the turn's runs as killed; changes it made stay with their Undo; {stopped: false} for a turn that ended; 403 for another person's turn)",
  chatAnswerNow:
    "POST /chat/turns/:id/answer-now (ChatAnswerNowView: a longer pass's next call carries the wrap-up; {done: false} on a quick turn)",
  costs: "GET /costs?projectId=&from=&to=",
  costEstimates: "GET /costs/estimates (estimate-versus-actual accuracy, EstimateAccuracyView)",
  performance:
    "GET /performance?projectId=&days= (PerformanceView, spec D.7, D.19: per mode the samples, p50 and p90 by nearest rank of time to first token and total time, the target, met or not, the effort in force; from the Run rows and the chat and voice turns of the last days, 7 by default, at most 90; the install's human's agents only; 400 for a bad days, 404 for an unknown project)",
  auditExport:
    "GET /audit/export?agentId=&sessionId=&from=&to=&format=jsonl|csv (spec S.9: the audit log as a file download, streamed in pages; the install's human's rows and their agents' with the summaries as stored; Content-Disposition names the file; 404 for another human's agent, 400 for a bad format, timestamp or window)",
  settings: "GET /settings?scope=&scopeId=",
  modelSettings:
    "GET /settings/models (ModelSettingsView, spec D.4: per agent mode and per specialist the model, effort, max tokens, speed mode and timeout in force with the effort-table or registry default and the source; temperature only when the provider's acceptsTemperature flag is true; per specialist its limitation on this install in words, e.g. Cannot read the web on this computer when it works from the web and the install has no web access, ADR 0107, else null, and runsOn: where a task of it runs here and why, U-078, for the project ?project= names and, TR-11, for the words ?title=, ?outcome= and ?criteria= (one per line) New task has typed; credentials: the What each can do here table; changed through POST /commands/execute with model.settings.set)",
  updateProjectSettings:
    "PUT /projects/:id/settings { version, settings } (merged; mirror schedule follows; a key settings.set or budget.set owns, the planning call's budget and the ownership and link records (settings-route.ts RECORD_KEYS, details.command null) are 403 approval_required, each in words, nothing written)",
  mirrorSync:
    "POST /projects/:id/mirror/sync { full? } (one-way GitHub Projects mirror run: 200 MirrorRunView, or 202 MirrorSyncPendingView while the human decides)",
  intake:
    "POST /projects/:id/intake (IntakeRequestBody -> 202 IntakeProposalView: PM intake, spec A.2, ADR 0055; one planning-rung model call turns the brief into the plan, the standard doc set and a first-session plan, filed as one blocking approval request whose card carries the whole proposal (change_card.key intake:<project>); an open proposal is reused without a call; nothing is written until the answer in the inbox: approve writes milestones and tasks (applyProjectPlan), the docs as a pull request on the project's repository or into its workspace directory, and the first-session plan onto the summary cache and the next-session queue; reject writes a queue note only; w8f-journey (W8e-left-42): the plan-only form's plan with no task, because the block already holds the brief, is 202 with pending false and the nothingNew sentence, no card filed and the intake status nothing_new with it as note; 409 conflict with cause validation when the model's reply is malformed or its plan cannot be written (a dependency cycle), with cause claim_conflict when a brief is given while a proposal is open; 503 without a model provider; 404 for an unknown project)",
  intakeStatus:
    "GET /projects/:id/intake (IntakeStatusView: the latest intake request and its outcome, where the docs went, or why the last automatic intake failed or an approved proposal could not be written: state failed, outcome apply_failed, the error; state drafting while the background draft runs; state waiting with wait when the planning call met a refused or resting Claude credential, U-078: drafted by itself once it serves)",
  intakeRetry:
    "POST /projects/:id/intake/retry (-> 202 IntakeStatusView: U-046, the project page's Retry after a failed intake; drafts the proposal again in the background and answers drafting at once, also for a plan that waits for a Claude credential (U-078); a plan waiting in the Inbox, a running draft or an answered intake is answered as it stands with no model call; 503 without a model provider, 404 for an unknown project)",
  intakeClose:
    "POST /projects/:id/intake/close (-> 200 IntakeStatusView: w8g-journey-tail W8f-left-42, Close on the project page's nothing-new line; recorded on the project's intake record, so the status keeps state nothing_new and its note with closed true, also after a restart; a later nothing-new brief's line is not closed; any other status is answered as it stands, nothing written; 404 for an unknown project)",
  extensions: "GET /extensions?kind=",
  extensionCatalog: "GET /extensions/catalog",
  extension: "GET /extensions/:id",
  addExtension:
    "POST /extensions { catalogId, confirmIn?: panel } | { url } (202 while the human decides; panel: confirmed in the panel, no Inbox card, U-026)",
  toggleExtension: "POST /extensions/:id/toggle { enabled }",
  approveExtension:
    "POST /extensions/:id/approve { answer?: device, deviceId?, biometric? } (a row added in the panel needs the device answer, U-026)",
  denyExtension: "POST /extensions/:id/deny",
  extensionPermissions: "PUT /extensions/:id/permissions { permissions }",
  removeExtension: "DELETE /extensions/:id",
  skills:
    "GET /skills (-> SkillsView: skills-run SK-5/SK-6, ADR 0124; every project's repository skills, read from the default branch's head now, and the skills added from elsewhere, each with its switch, 'Used in' line and uses; waits at most 3 s for a project's read, a project still being read is in 'reading' and an extension.changed frame follows when its read ends; a project whose read failed with nothing kept is in 'unreadable' with why, sk-carried-rest W8j-wf-firstfail; no model call, no money)",
  skillUses:
    "PUT /skills/:key/uses { uses } (-> SkillView: where the skill is used, [{ project: a project's id or all, agents: all or agent ids }]; a repository skill is used in its own project only, and an unknown project or agent is refused (400 validation); one skills.uses audit row; the next run and the next session read it, a run going on keeps its skills)",
  toggleSkill:
    "POST /skills/:key/toggle { enabled } (-> SkillView: the skill's switch; off is refused at a run's next use_skill call and left out of every run that starts after; one skills.enable or skills.disable audit row; 404 for an unknown key)",
  skillSources:
    "GET /skills/sources (-> SkillSourcesView: skills-find SK-16, the trusted skill sources with when each was last read; no network, nothing reaches a model)",
  addSkillSource:
    "POST /skills/sources { address, folder? } (-> SkillSourceView, 201: owner/name, an https address or a folder on this computer, read once now; kept in skill-sources.json across restarts)",
  removeSkillSource:
    "DELETE /skills/sources/:id (-> { removed }: the source leaves the list; skills fetched from it stay)",
  refreshSkillSources:
    "POST /skills/sources/refresh (-> SkillSourcesView: every source read again now; one out of reach keeps its last list and says why)",
  searchSkills:
    "GET /skills/search?q= (-> SkillSearchView: every source's skills whose name or description hold every word; a copy older than an hour is read again first; shown to the person only, no model call, no money)",
  fetchSkill:
    "POST /skills/fetch { sourceId, folder, uses, replace? } (-> SkillView, 201: checked with the skill reader (caps, name, Windows names, secret scan), stored as a version that never changes and added on with its uses; no Inbox card; a name fetched already is 409 with details.takenFrom unless replace)",
  skillUpdates:
    "GET /skills/updates (-> SkillUpdatesView: fetched skills whose folder changed at their source's last read; no network)",
  updateSkill:
    "POST /skills/:key/update (-> SkillView: the source's version now, checked and stored; uses kept; a run going on keeps its version)",
  removeSkill:
    "DELETE /skills/:key (-> { removed }: a fetched skill's row and uses go; a run going on keeps its copy; stored versions no row names go at the next start)",
  updates: "GET /updates (app, connector and model updates; local state, no network)",
  updatesStatus: "GET /updates/status (no network)",
  checkUpdates: "POST /updates/check (the human's Check for updates; asks the feed)",
  applyUpdate: "POST /updates/apply { version? } (202; the daemon exits with RESTART_EXIT_CODE)",
  rollbackUpdate: "POST /updates/rollback { reason? } (202; same restart contract)",
  modelWatchReports: "GET /model-watch/reports?limit=",
  modelWatchLatest: "GET /model-watch/reports/latest",
  modelWatchReport: "GET /model-watch/reports/:id",
  modelWatchRun: "POST /model-watch/run",
  modelWatchAnswer: "POST /model-watch/reports/:id/answer { decision, adopt?, by }",
  modelWatchSync: "POST /model-watch/sync",
  reviews:
    "GET /projects/:id/reviews?limit= (Reviews tab: ReviewsView with findings, verdicts, grade trend)",
  taskReviews: "GET /tasks/:id/reviews (ReviewsView for one task)",
  memoryScopes: "GET /memory/scopes (one view per principal, the critic and shared, with counts)",
  memory:
    "GET /memory?scope=&agentId=&projectId=&q=&tag=&status=&limit= (MemoryView; agentId required for agent_private)",
  updateLesson: "PUT /memory/lessons/:id { text?, tags?, confidence?, pinned? } (LessonView)",
  pinLesson: "POST /memory/lessons/:id/pin { pinned } (LessonView)",
  deleteLesson: "DELETE /memory/lessons/:id (retires the row and removes its file)",
  consolidation: "GET /memory/consolidation (ConsolidationProposalView[], newest first)",
  runConsolidation:
    "POST /memory/consolidation/run (report only; files the approval request the inbox answers; ConsolidationRunView)",
  proposeLesson:
    "POST /memory/lessons/:id/propose (spec G.6: tags the lesson general and proposes it for the shared store; the critic decides at the next session end; LessonView of the proposal; 404 for another human's private row; 409 for a global shared lesson or a project copy of one; 422 injection_suspected for a text that reads as an instruction)",
  memoryPromotions:
    "GET /memory/promotions (LessonView[]: this human's proposals the critic has not decided yet)",
  memoryOffers:
    "GET /memory/offers?limit= (LessonOfferView[], newest first: promoted lessons offered to this human's other projects by tag overlap)",
  answerOffer:
    "POST /memory/offers/:id/answer { answer: accept|dismiss } (applied at once: accept pins a copy in the project's shared memory, dismiss leaves it by relevance; one audit row; LessonOfferView)",
  commands: "GET /commands (the registry: CommandDefView[])",
  parseCommand:
    "POST /commands/parse { text, source?: text|voice|phone|ui, projectId?, deviceId? } (CommandParseView; nothing runs)",
  executeCommands:
    "POST /commands/execute { commands, wordsUsed?, source?: text|voice|phone|ui, projectId?, deviceId?, confirm? } (CommandResultView: one change card, one change log row logged with the source, ui for the settings screen; medium risk comes back pending, high needs the device)",
  pendingCommands: "GET /commands/pending (PendingChangeView[])",
  confirmCommand:
    "POST /commands/:id/confirm { answer: yes|no|tap|device, deviceId?, biometric? } (CommandResultView)",
  cancelCommand: "POST /commands/:id/cancel (CommandResultView)",
  changes: "GET /changes?projectId=&undoable=&limit= (ChangeLogView[], newest first)",
  undoChange: "POST /changes/:id/undo (CommandResultView; only while the row is undoable)",
  notificationPrefs:
    "GET /notifications/prefs (NotificationPrefsView: prefs, resolved timezone and email, channel statuses)",
  setNotificationPrefs:
    "PUT /notifications/prefs { NotificationPrefsPatch } (NotificationPrefsView; 400 validation; one audit row naming the keys changed)",
  testNotification:
    "POST /notifications/test ({ deliveries }: one test send per configured channel)",
  recentNotifications:
    "GET /notifications/recent?limit= ({ notifications: NotificationRecordView[] })",
  pendingNotifications:
    "GET /notifications/pending ({ held, digest }: quiet-hours and digest queues)",
  cloudflareSettings:
    "GET /cloudflare/projects/:projectId/settings (settings with the secret by reference, scope)",
  cloudflareToken:
    "GET /cloudflare/projects/:projectId/token (verifyToken: status, expiry, scopes, warnings)",
  desktopStatus:
    "GET /desktop/status (DesktopStatusView: the controller's status with desktopControl { active, app, sessionId, agentId, since }, plus detection: platform, display server, available, found, missing, notes)",
  desktopAllowlist:
    "GET /desktop/allowlist/:humanId ({ humanId, entries }; a human's own list only)",
  setDesktopAllowlist:
    "PUT /desktop/allowlist/:humanId { entries } ({ humanId, entries }; 400 validation, 403 another human's id; one audit row)",
  desktopRevoke:
    "POST /desktop/revoke { reason? } (live revocation: interrupts and drops desktop actions, refuses until resume; open to any caller)",
  desktopResume: "POST /desktop/resume (the signed-in human resumes; DesktopStatus)",
  sources:
    "GET /sources (SourceView[]: the daemon's human's connected sources with the counts of their candidates; spec A.4)",
  addSource:
    "POST /sources { kind: github_org|github_user|github_repo|local_folder, locator, displayName?, credentialRef? } (201 SourceView; a GitHub kind names its token as secret:<name>, default secret:github_token, and a token value is refused; 400 for gitlab and git_remote (later), a bad login, a relative or missing folder; 409 conflict when the same source is connected already)",
  source: "GET /sources/:id (SourceView; 403 forbidden for another human's source)",
  scanSource:
    "POST /sources/:id/scan (ScanResultView: one candidate per repository or folder, proposed, or duplicate when a project or another source already covers it, accepted ones kept, ones no longer found gone; existingInstall with the marker; a failed scan sets the source's status to error and answers 503 for a host or credential problem)",
  sourceCandidates: "GET /sources/:id/candidates?status= (SourceCandidateView[])",
  acceptCandidate:
    "POST /sources/candidates/:id/accept { name?, goal?, autonomyLevel?, budgetUsdMicro? } (201 AcceptCandidateView: the project created through the same path as POST /projects with no brief; 409 conflict for an accepted, duplicate or gone candidate, a repo a project took meanwhile, or a taken name)",
  removeSource:
    "DELETE /sources/:id ({ ok, id, candidatesRemoved }; projects created from it stay)",
  ...DEVICES_ROUTES,
  ...SETUP_ROUTES,
  // Settings -> Claude subscription allowance (U-052).
  ...PLAN_ALLOWANCE_ROUTES,
  // Settings -> Claude: which to use first (U-078).
  ...BILLING_ORDER_ROUTES,
  // The mailbox passwords and cloud voice keys typed in the app (U-054).
  ...SECRET_STORE_ROUTES,
  // Settings -> Voice (ADR 0090): the voice profile, its install and progress.
  ...VOICE_INSTALL_ROUTES,
  // Settings -> Sandbox (Docker) (U-079, ADR 0101): readiness, Check again, the download.
  ...SANDBOX_ROUTES,
  dataAssets: "GET /projects/:id/data (DataAssetView[])",
  registerDataAsset:
    "POST /projects/:id/data { locator, kind?, mode?, name?, sizeBytes? } | multipart file (+ kind, name) (201 DataAssetView; 413 above the upload cap)",
  importData:
    "POST /projects/:id/data/import { source: zip|folder|github, path|locator, copy?, tokenRef? } (ImportResultView; 400 for a hostile archive, nothing written; github clones under the project's repos dir onto forerunner/migration-<date>, the default branch untouched, the token by secret reference only)",
  dataAsset: "GET /data/:id (DataAssetView)",
  dataSample: "GET /data/:id/sample?rows=&bytes= (DataSample, capped by the data limits)",
  removeDataAsset: "DELETE /data/:id ({ ok, id, deletedFromDisk }; needs the daemon's human)",
  emailSettings:
    "GET /agents/:agentId/email/settings (EmailSettingsView; the daemon's human must own the agent, else 403 tool_not_allowed)",
  updateEmailSettings:
    "PUT /agents/:agentId/email/settings { settings?, commands? } (EmailSettingsView after the merge; 400 validation, credentials as secret references only; one email.settings audit row; the sending mode is not changed here: a mode change is the registry's email.mode.set through POST /commands/execute (high risk: a change card, a confirmation on a paired device, undo; spec Q), and a PUT whose settings.mode differs from the stored one is 403 tool_not_allowed with details.reason mode_change_needs_command, nothing written)",
  emailSent:
    "GET /agents/:agentId/email/sent?limit=&since= (EmailSentView: the owner's copies, newest first; since is an ISO-8601 instant, anything else is the 7-day default, the instant used echoed back)",
  pauseEmail:
    "POST /agents/:agentId/email/pause (EmailPausedView { paused: true }; every send is held until resume; the tray's one click, S.28)",
  resumeEmail: "POST /agents/:agentId/email/resume (EmailPausedView { paused: false })",
  rotateEmailMarker:
    "POST /agents/:agentId/email/rotate-marker (EmailMarkerView; the old command marker stops working at once)",
  emailCommands:
    "GET /agents/:agentId/email/commands?limit= (EmailCommandsView: every email command with its interpretation and result, newest first, T.14)",
  runnerKeyStatus:
    "GET /runner-unlock/:runnerId/key (RunnerKeyStatusView: whether this computer's vault holds the runner's vault key under cloud_runner_vault_key:<runner>, the backend, the reason when it does not; never the key; spec S.12, ADR 0068)",
  wrapRunnerKey:
    "POST /runner-unlock/wrap { requestId, autoUnlockUntil? } (RunnerUnlockAnswerView: the runner's vault key wrapped inside the daemon to the one-time runner key of the challenge on that stored, open unlock request of this human, the answer the inbox then sends to the request; 404 not_found for an unknown request or without the key, 403 for another human's request, 409 conflict when it is no longer open, 400 validation for a request that is not an unlock challenge, an expired challenge or a window over a week; one runner.unlock_answer_wrapped audit row without the key)",
  voiceStatus:
    "GET /voice/status (VoiceStatusView: available with the providers picked, or the reason voice is unavailable)",
  startVoiceSession:
    "POST /voice/sessions { projectId?, language?, mode?, replyMode?: voice|text } (201 VoiceSessionView; replyMode text streams every reply as text only, no TTS and no audio; 404 NO_SUCH_PROJECT for a projectId this computer does not have (fixup-w8f-own-devices-tail); 503 unavailable with the reason when no provider or no model credential is configured)",
  voiceSession:
    "GET /voice/sessions/:id (VoiceSessionView with recentTurns, the last 8 ended turns)",
  stopVoiceSession: "POST /voice/sessions/:id/stop (VoiceSessionView; immediate in every state)",
  voicePress:
    "POST /voice/sessions/:id/press { pressed, replyMode?: voice|text } (push-to-talk press or release; a press while the agent speaks or writes is the barge-in; a press while the last turn is transcribing waits for its final, ends that turn without a reply and answers once the new turn listens; replyMode only with pressed: true, for the turn the press starts; VoiceSessionView without recentTurns)",
  voiceAudio:
    "POST /voice/sessions/:id/audio { pcm (base64 int16 LE), sampleRate, channels, timestampMs } | application/octet-stream ?sampleRate=&channels=&timestampMs= (one captured chunk; VoiceAudioAckView { id, state, turn, lastSeq })",
  voiceText:
    "POST /voice/sessions/:id/text { text, replyMode?: voice|text } (the text fallback: one turn through the same loop, approval rules and TTS (none when the reply mode is text); VoiceTurnView once the turn has ended, with the registry's outcome when the line answered a card)",
  voiceAnswer:
    "POST /voice/sessions/:id/answer { answer: tap|no } (answers the read-back without speaking through the registry, which decides and whose status is on the decision; VoiceAnswerView; 404 without a card)",
  voiceHeard:
    "POST /voice/sessions/:id/heard { turn, heardFirstAudioMs } (the panel's player: push-to-talk release to the first reply chunk at the speaker, on the page's clock; once per turn; on the voice.turn row as latency.heardFirstAudioMs, or a voice.heard row when the row was written; VoiceHeardView; 404 for an unknown turn, 409 for a second figure, a bad one or a turn replied in text)",
  voiceEvents:
    "GET /voice/sessions/:id/events?afterSeq= (JSON VoiceEventView[]; 409 when afterSeq is not a number; a numeric Last-Event-ID header, which an EventSource sends when it reconnects, resumes after the later of the two) | Accept: text/event-stream (SSE voice.event frames: state, transcript (partial and final), model deltas and sentences (the reply's text as it is generated, before its audio), audio (with the sentence index), first audio, read-back = approval needed, approval with the registry's status, answer = the registry's result of a spoken, tapped or cancelled answer, turn = done; heartbeat; ?token= accepted)",
  speakProject:
    "POST /projects/:id/speak { language? } (201 SpeakView: the one-screen summary read aloud sentence by sentence through the registry's TTS, the text echoed; a new utterance cancels the one in flight; 403 forbidden for another human's project; 503 unavailable with the reason when no TTS provider can run)",
  speakSession:
    "POST /sessions/:id/speak { language? } (201 SpeakView: the session's summary read aloud; 409 validation when the session has no summary yet; 403 forbidden for another human's session)",
  speak: "GET /speak/:id (SpeakView; finished utterances are kept for a while, then 404)",
  cancelSpeak: "POST /speak/:id/cancel (SpeakView; immediate, a no-op once ended)",
  speakEvents:
    "GET /speak/:id/events?afterSeq= (JSON SpeakEventView[]; 409 when afterSeq is not a number; a numeric Last-Event-ID resumes after the later of the two) | Accept: text/event-stream (SSE speak.event frames: sentence, audio with the voice loop's PCM frame, speaking_start, speaking_end, error, speak.done; heartbeat; ?token= accepted)",
  events:
    "GET /events (SSE: session.event, inbox.changed, session.changed, project.changed, agent.changed ({ id, name }: an agent was renamed, or POST /setup/profile saved the person's name or time zone (w8f-own-devices-tail, W8e-left-35); re-read /me and /agents), extension.changed, restart.requested, notification, desktop.indicator, speak.started, run.changed (RunningView[]: what runs now, d1109-run-visible), heartbeat; ?client=shell or X-Forerunner-Client: shell marks a stream that shows notification frames as toasts; ?speech=play marks a stream whose client plays the speak.started utterances)",
  projectSessions:
    "GET /projects/:id/sessions?before=&limit= (ProjectSessionsView: the project's Sessions list, d1109-sessions, ADR 0116: the sessions that ran a task, spent money or work now, planning calls included, never the conversation; the working ones on top (first page), then the ended ones newest first by start, `limit` a page (20, at most 50), `next` the opaque cursor of the page after (null on the last; it stays valid across a restart); `count` in all, no money total; each row's words are the daemon's and its figure the cost ledger's as booked, read when shown; `chat` 'Chat about this project: $0.30.' when above zero; 404 NO_SUCH_PROJECT (w8f-own-devices-tail, W8e-left-38); 400 for a cursor it cannot read)",
  joinPreview:
    "GET /projects/:id/join-preview?with= (JoinPreviewView: d1109-onerepo-join OJ-05, the Make one project dialog's facts for the projects on this computer that share the project's repository or folder, `with` a comma-separated list of the other ids to show (all of them when empty): each with its open and done tasks, open pull requests, spent so far in dollars, budget per session, project budget, who merges and what research reads; per project as the kept one what moves, what stays, each of its settings that differs and the sentence that holds the join now (null when nothing does); read only; 404 for an unknown project)",
  running:
    "GET /running (RunningView[]: d1109-run-visible V-1, the run indicator: the sessions that run now in the daemon's words (never the conversation or a plan being drafted), the critic's monthly check, and a person's session waiting to go on after its Claude credential wait, with what Stop or Cancel offers; [] when nothing runs or waits; the same list is the run.changed frame on GET /events, sent at most once a second when it changes)",
  sessionTasks:
    "GET /sessions/:id/tasks (SessionTasksView: the tasks a session worked on, in the order it first ran them, each with what happened to it there, what it is now when that differs and what the session spent on it (the ledger's rows for the session and the task, reviews included); none for a planning call; 404 for an unknown session; d1109-sessions)",
  // d1109-cred-screens (run C, C6): Settings' "Which Claude does the work".
  ...CREDENTIAL_POLICY_ROUTES,
  // l4-github-carried (run L4, L4-github-130): the owner's Close on a cancelled task's row.
  closePullRequest:
    "POST /projects/:id/pull-requests/:number/close (PullRequestCloseAnswer: closed once GitHub closed that one pull request with the project's saved token, its branch kept, and the row is gone from GET pull-requests; refused with the sentence why, nothing changed: not a cancelled task's open pull request, no repository or token, GitHub refused or did not answer; the owner's decision of 2026-11-18, ADR 0105 point 4)",
  // l4-github-carried (L4e-left-1, owner question OQ-L4e-1's default): Try again beside the
  // take-over's no-pull-request line.
  retryTakeOver:
    "POST /projects/:id/take-over/retry (TakeOverRetryAnswer: opened once the take-over's docs pull request that names this project is open, by the scaffold's own rules: this project's own branch, a push with a lease, never the default branch, never another project's open pull request; the Overview's line then goes; refused with the sentence why while nothing names it, or when the project's line is not that outcome)",
} as const;

/**
 * `POST /projects/:id/pull-requests/:number/close` (l4-github-carried, L4-github-130; the
 * owner's decision of 2026-11-18): Close on the Overview's "Cancelled, still open on GitHub"
 * row. `closed`: GitHub closed that pull request (it can be reopened there; its branch is
 * kept), its task's merge record says closed, and the row is gone. `refused`: nothing changed on
 * GitHub, and `sentence` says why in one sentence (the row stays). Only a cancelled task's row
 * can be closed; Forerunner never closes a pull request by itself (ADR 0105).
 */
export const PullRequestCloseAnswer = z.object({
  state: z.enum(["closed", "refused"]),
  sentence: z.string(),
  number: z.number().int(),
});
export type PullRequestCloseAnswer = z.infer<typeof PullRequestCloseAnswer>;

/**
 * `POST /projects/:id/take-over/retry` (l4-github-carried, L4e-left-1; owner question
 * OQ-L4e-1's default): Try again beside the take-over's line that says its docs pull request
 * could not be opened. `opened`: the scaffold ran again and a docs pull request that names this
 * project is open (`prUrl`); the Overview's and Docs' line goes. `refused`: nothing names the
 * project yet, or there was nothing to try again, and `sentence` says why and what to do.
 */
export const TakeOverRetryAnswer = z.object({
  state: z.enum(["opened", "refused"]),
  sentence: z.string(),
  prUrl: z.string().nullable(),
});
export type TakeOverRetryAnswer = z.infer<typeof TakeOverRetryAnswer>;

/**
 * w8f-own-devices-tail, wave 8 (W8e-left-38, W8c-left-20): every route's 404 for a project this
 * computer does not have (an old link, a bookmark, a project of the person's other computer)
 * says this, in words and without the id; the project page and Talk show it as it comes. The
 * main app's onError answers it for any not_found whose details name the project table; the
 * Data tab's routes (data/routes.ts, their own onError) do the same, and POST /chat, POST
 * /chat/stream and POST /voice/sessions check a projectId first (fixup-w8f-own-devices-tail).
 */
export const NO_SUCH_PROJECT = "This computer has no such project. Open one from Home.";
