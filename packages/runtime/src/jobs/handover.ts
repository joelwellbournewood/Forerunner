/**
 * The monthly handover test (spec P.15: "Monthly, a fresh agent with only the repo and docs
 * makes a small seeded change. Where it gets stuck becomes a docs task."; ADR 0060).
 *
 * On a project whose `settings.handover.enabled` is true, once per month (`Schedule` kind
 * "monthly", off until a project is flagged), the job:
 *
 * 1. creates a NEW principal agent row for the human (`Handover <date>`): no lesson row names
 *    it, so its private memory is empty, and in the daemon the session runs without a memory
 *    port and with an executor that recalls no lessons (nothing from the shared scope either:
 *    the docs alone must carry it);
 * 2. files the seeded change as a task (`settings.handover.seed`, else `defaultHandoverSeed`)
 *    and runs ONE session of the fresh agent on the project through `runSession`, whose
 *    planner is `SeedOnlyPlanner` so the session touches no other ready task;
 * 3. reads the fresh agent's audit rows of that session and turns every stuck place into
 *    a line (`stuckPlaces`): a file read more than once, a tool call that failed, a call the
 *    hooks refused, the task ending needs_human or failed or anywhere short of done or in
 *    review, the session ending failed; instruction-shaped tool output stays out (data). A stop
 *    for a Claude credential (`HANDOVER_CLAUDE_STOP`: the subscription's limit, a refused key)
 *    is no stuck place: the seed's end short of done then says Claude was not available, not
 *    that the docs fell short, so it files no docs task and the report says the test stopped
 *    (w8h-words-redo, the session lead's decision of 2026-12-02);
 * 4. files ONE docs task on the project with the file names in its description
 *    (`docsTaskFor`), when there was any stuck place;
 * 5. writes the report under `<data dir>/handover/<project>/handover-<date>.json`, sends it
 *    to the human's inbox as a message from the fresh agent, raises a `handover_report`
 *    notification, writes a `handover.run` audit row, cancels the seeded task if the session
 *    left it active (it never becomes regular work) and retires the fresh agent.
 *
 * A report started in the same local month (the human's zone, as the schedule) is the
 * dedupe across restarts (the scheduler's fired keys are the first line); `force` runs again. A project below autonomy 2 is skipped with the reason
 * (a level 0 or 1 session only files its plan and runs nothing).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { DEFAULT_CHF_PER_USD, formatChf, usdToChfMicro } from "@forerunner/billing";
import {
  type Clock,
  errorMessage,
  ForerunnerError,
  isGitFolderRefusal,
  join,
  log,
  safeSegment,
} from "@forerunner/platform";
import {
  ACTIVE_TASK_STATUSES,
  type AuditLogRow,
  type JsonObject,
  type LessonRepo,
  type ProjectRow,
  type SessionStatus,
  type StateStore,
  type TaskRow,
  type TaskStatus,
} from "@forerunner/state";
import { scanForInjection } from "../injection/scan.ts";
import { MERGE_PR_TOOL } from "../loop/merge.ts";
import type { NotifierLike } from "../notifications/producers.ts";
import { handoverReport as handoverReportNotification } from "../notifications/producers.ts";
import { TOOL_UNMAPPED_AUDIT } from "../registry/tools.ts";
import { HANDOVER_CLAUDE_STOP } from "../session/credential-wait.ts";
import { prNumberOfUrl } from "../session/github-wait.ts";
import { moneyWords } from "../session/money-words.ts";
import type { Planner, PlannerContext, SessionPlan, SessionResult } from "../session/runner.ts";
import {
  localParts,
  type Schedule,
  type Scheduler,
  type StartRequest,
} from "../session/triggers.ts";
import { jobBudgetUsdMicro, jobDefaultUsdMicro } from "./calibration.ts";
import { defaultHandoverSeed, type HandoverSeed, handoverSeedOf } from "./handover-seed.ts";

/**
 * The prefix of the scheduler entries' sentinel agent ids, like the model watch's. Each
 * project gets its own (`handoverAgentId`): the scheduler keeps one waiting line per agent
 * and folds an equal start asked again into the waiting one, so each project keeps its own.
 */
export const HANDOVER_AGENT_ID = "handover-test";

export function handoverAgentId(projectId: string): string {
  return `${HANDOVER_AGENT_ID}:${projectId}`;
}
export const HANDOVER_SETTINGS_KEY = "handover";
export const HANDOVER_AUDIT_TOOL = "handover.run";
export const DEFAULT_HANDOVER_DAY = 1;
export const DEFAULT_HANDOVER_TIME = "07:00";
/**
 * w8j-carried-rest (W8j-chf-jobdefaults; ADR 0008 point 2): the handover run's cap when the
 * person set none is CHF 4.00, its USD built at the day's rate (`jobDefaultUsdMicro`). Before, a
 * USD 5 constant (CHF 6.25 at 1.25, CHF 3.50 at 0.70).
 */
export const DEFAULT_HANDOVER_RUN_CHF = 4;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const STUCK_KINDS = [
  "reread",
  "failed",
  "refused",
  "task_needs_human",
  "task_failed",
  "task_unfinished",
  "session_failed",
] as const;
/** The seeded task's ends that mean the change was made (merged or waiting in its PR). */
const FINISHED: readonly TaskStatus[] = ["done", "in_review"];

export function handoverScheduleId(projectId: string): string {
  return `handover:${projectId}`;
}

export interface HandoverSettings {
  enabled: true;
  day: number;
  time: string;
  budgetUsdMicro: number;
  /** The seed the project names; null means `defaultHandoverSeed(date)`. */
  seed: HandoverSeed | null;
}

/** `settings.handover` of a project; null unless `enabled` is exactly true (off by default). */
export function handoverSettingsOf(
  settings: JsonObject | null | undefined,
  chfPerUsd?: number,
): HandoverSettings | null {
  const raw = settings?.[HANDOVER_SETTINGS_KEY];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const s = raw as Record<string, unknown>;
  if (s.enabled !== true) return null;
  const day =
    typeof s.day === "number" && Number.isFinite(s.day)
      ? Math.min(31, Math.max(1, Math.trunc(s.day)))
      : DEFAULT_HANDOVER_DAY;
  const time = typeof s.time === "string" && HHMM.test(s.time) ? s.time : DEFAULT_HANDOVER_TIME;
  // w8j-chf-budgets: the CHF typed in Settings at the day's rate, else the stored USD; none set,
  // CHF 4.00 at the day's rate (W8j-chf-jobdefaults).
  const budgetUsdMicro =
    jobBudgetUsdMicro(s, chfPerUsd) ?? jobDefaultUsdMicro(DEFAULT_HANDOVER_RUN_CHF, chfPerUsd);
  return { enabled: true, day, time, budgetUsdMicro, seed: handoverSeedOf(s.seed) };
}

export function scheduleHandover(
  scheduler: Scheduler,
  opts: { projectId: string; timezone: string; day?: number; time?: string; enabled?: boolean },
): Schedule {
  const schedule: Schedule = {
    id: handoverScheduleId(opts.projectId),
    agentId: handoverAgentId(opts.projectId),
    projectId: opts.projectId,
    kind: "monthly",
    dayOfMonth: opts.day ?? DEFAULT_HANDOVER_DAY,
    time: opts.time ?? DEFAULT_HANDOVER_TIME,
    timezone: opts.timezone,
    enabled: opts.enabled ?? true,
  };
  scheduler.add(schedule);
  return schedule;
}

/**
 * One monthly schedule per project whose settings enable the handover, none for the rest:
 * entries of projects that disabled it or are gone are removed. Returns the scheduled ids.
 */
export function syncHandoverSchedules(
  scheduler: Scheduler,
  projects: readonly Pick<ProjectRow, "id" | "settings">[],
  timezone: string,
): string[] {
  const wanted = new Map<string, HandoverSettings>();
  for (const p of projects) {
    const s = handoverSettingsOf(p.settings);
    if (s) wanted.set(p.id, s);
  }
  for (const s of scheduler.list()) {
    if (!s.id.startsWith("handover:")) continue;
    if (!s.projectId || !wanted.has(s.projectId)) scheduler.remove(s.id);
  }
  for (const [projectId, s] of wanted)
    scheduleHandover(scheduler, { projectId, timezone, day: s.day, time: s.time });
  return [...wanted.keys()];
}

export function isHandoverRequest(req: StartRequest): boolean {
  return !!req.projectId && req.agentId === handoverAgentId(req.projectId);
}

/** The planner of a handover session: the seeded task alone, nothing else the project holds. */
export class SeedOnlyPlanner implements Planner {
  constructor(
    private readonly taskId: string,
    private readonly inner: Planner,
  ) {}
  plan(ctx: PlannerContext): Promise<SessionPlan> {
    return this.inner.plan({
      ...ctx,
      readyTasks: ctx.readyTasks.filter((t) => t.id === this.taskId),
    });
  }
  wholeEstimateOf(task: TaskRow): number | undefined {
    return this.inner.wholeEstimateOf?.(task);
  }
}

export type StuckKind = (typeof STUCK_KINDS)[number];

export interface StuckPlace {
  kind: StuckKind;
  /** The files involved (the path of the call, or the seed's files for a task or session end). */
  files: string[];
  tool?: string;
  /** For `reread`: how many times the file was read. */
  count?: number;
  /**
   * For `failed` and `refused`: the error or the hooks' reason, cut short; for
   * `task_unfinished`: the status the seeded task was left in.
   */
  detail?: string;
}

/**
 * The words of a handover session that stopped for a Claude credential, as its result says them
 * ("The handover test stopped at your subscription's limit. Nothing waits; the test runs again
 * next month."); null for any other end.
 */
export function claudeStopOf(result: Pick<SessionResult, "stopReason" | "handoff">): string | null {
  if (result.stopReason !== HANDOVER_CLAUDE_STOP) return null;
  const outcome = result.handoff?.outcome as { credentialWait?: unknown } | undefined;
  return typeof outcome?.credentialWait === "string" && outcome.credentialWait.trim()
    ? outcome.credentialWait.trim()
    : "The handover test stopped when Claude was not available. Nothing waits; the test runs again next month.";
}

/** The `path` of an audit row's input summary, which may be cut short (`…(N chars)`). */
function pathOf(inputSummary: string): string | null {
  try {
    const parsed = JSON.parse(inputSummary) as { path?: unknown };
    return typeof parsed.path === "string" ? parsed.path : null;
  } catch {
    const m = /"path"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(inputSummary);
    return m?.[1] ? JSON.parse(`"${m[1]}"`) : null;
  }
}

function cut(s: string, max = 200): string {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length <= max ? t : `${t.slice(0, max - 1)}…`;
}

/**
 * Tool output, the hooks' reasons and the paths the model chose are data (AGENTS.md): they
 * go into a READY task that a later session hands to a specialist as its goal, so text that
 * reads as an instruction is withheld and only named (the audit row keeps the original).
 */
function asData(text: string, what: "text" | "path"): string {
  const report = scanForInjection(text, "tool_output");
  if (!report.suspicious) return text;
  if (what === "path") return "[withheld: instruction-shaped path]";
  const rules = [...new Set(report.matches.map((m) => m.rule))].join(", ");
  return `[withheld: instruction-shaped text (${rules}); see the audit row]`;
}

/**
 * The stuck-place rule (ADR 0060) over the audit rows of one session: only the fresh agent's
 * rows count (the critic's reads are its own business); a `read_file` of the same path more
 * than once is a re-read; an allowed call whose result starts with `ERROR:` failed; a row the
 * hooks refused is `refused` with the reason; then the seeded task's end and the session's end.
 *
 * One refusal is the autonomy rules working, not the agent stuck (ADR 0060 amendment of
 * 2026-10-25, citing ADR 0062): the merge step (`merge_pr`) refused as
 * `autonomy_insufficient` when the seeded task reached done or in review with its pull request
 * (`taskPrUrl`). Level 2 leaves the merge to a human on purpose. Every other refusal counts; a
 * merge refusal on a seed short of done or in review, or without a pull request, counts too
 * (and the seed's end counts through `task_unfinished` and the other task kinds).
 *
 * w8h-words-redo, wave 8 (W8h-st5-handoverdocs; the session lead's decision of 2026-12-02 16:45
 * UTC): two things are no stuck place, because docs could not have helped. (1) A stop for a
 * Claude credential (`claudeStopped`, the session ended `HANDOVER_CLAUDE_STOP`): the seed left
 * short of done or waiting for an answer says Claude was not available, not that the agent got
 * stuck (a seed that failed still counts). Before, "the seeded task ended ready, not done" filed
 * a docs task that the person's next Start ran and paid for. (2) A tool the registry withheld at
 * the run's start (`registry.tool_unmapped`, e.g. `cc:Bash` with no sandbox): the app's set-up
 * writes that row before the agent makes any call, so it is no call the hooks refused.
 */
export function stuckPlaces(
  rows: readonly AuditLogRow[],
  facts: {
    agentId: string;
    seedFiles: readonly string[];
    taskStatus: TaskStatus;
    sessionStatus: SessionStatus;
    /** The seeded task's pull request, when it has one (`task.pr_url`). */
    taskPrUrl?: string | null;
    /** The session stopped for a Claude credential (`HANDOVER_CLAUDE_STOP`). */
    claudeStopped?: boolean;
  },
): StuckPlace[] {
  const changeMade = FINISHED.includes(facts.taskStatus) && !!facts.taskPrUrl;
  const own = rows.filter((r) => r.agent_id === facts.agentId && r.tool !== TOOL_UNMAPPED_AUDIT);
  const reads = new Map<string, number>();
  const failed: StuckPlace[] = [];
  const refused: StuckPlace[] = [];
  for (const r of own) {
    const raw = pathOf(r.input_summary);
    const path = raw === null ? null : asData(raw, "path");
    if (!r.allowed) {
      if (changeMade && isMergeLeftToHuman(r)) continue;
      refused.push({
        kind: "refused",
        tool: r.tool,
        files: path ? [path] : [],
        detail: asData(cut(r.denied_reason ?? "refused"), "text"),
      });
      continue;
    }
    if (r.tool === "read_file" && path) reads.set(path, (reads.get(path) ?? 0) + 1);
    if (/^ERROR:/.test(r.result_summary))
      failed.push({
        kind: "failed",
        tool: r.tool,
        files: path ? [path] : [],
        detail: asData(cut(r.result_summary), "text"),
      });
  }
  const out: StuckPlace[] = [];
  for (const [file, count] of reads)
    if (count > 1) out.push({ kind: "reread", tool: "read_file", files: [file], count });
  out.push(...failed, ...refused);
  const seedFiles = [...facts.seedFiles];
  if (facts.taskStatus === "failed") out.push({ kind: "task_failed", files: seedFiles });
  // A stop for a Claude credential: the seed's end short of done is Claude's, not the docs'.
  if (facts.claudeStopped) return out;
  if (facts.taskStatus === "needs_human") out.push({ kind: "task_needs_human", files: seedFiles });
  // Any other end short of done or in review: the change was not made (sent back by the
  // critic, never planned, stopped by the budget). Never "stuck nowhere".
  if (
    facts.taskStatus !== "needs_human" &&
    facts.taskStatus !== "failed" &&
    !FINISHED.includes(facts.taskStatus)
  )
    out.push({ kind: "task_unfinished", files: seedFiles, detail: facts.taskStatus });
  if (facts.sessionStatus === "failed" || facts.sessionStatus === "killed")
    out.push({ kind: "session_failed", files: seedFiles });
  return out;
}

/** The merge step refused by the autonomy rules: `autonomy_insufficient` on `merge_pr` (ADR 0062). */
function isMergeLeftToHuman(r: AuditLogRow): boolean {
  return r.tool === MERGE_PR_TOOL && /^autonomy_insufficient(:|$)/.test(r.denied_reason ?? "");
}

/** "10:00": a time of day as the report says it. */
function hhmm(p: { hour: number; minute: number }): string {
  return `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
}

/**
 * One stuck place as a line of the docs task and the report. w8h-words-redo
 * (W8h-st5-handoverreport, design section 5 rule 6): the seed's and the session's ends in plain
 * words, never a raw state ("ended needs_human", "ended ready, not done").
 */
export function describeStuckPlace(p: StuckPlace): string {
  const files = p.files.join(", ");
  switch (p.kind) {
    case "reread":
      return `${files} read ${p.count} times`;
    case "failed":
      return `${p.tool}${files ? ` ${files}` : ""} failed: ${p.detail}`;
    case "refused":
      return `${p.tool}${files ? ` ${files}` : ""} refused: ${p.detail}`;
    case "task_needs_human":
      return `the seeded task ended waiting for an answer from a person (${files})`;
    case "task_failed":
      return `the seeded task failed (${files})`;
    case "task_unfinished":
      return `the seeded task was not finished: the change was not made (${files})`;
    case "session_failed":
      return `the session failed (${files})`;
  }
}

/**
 * w8i-redo-minor-a (W8h-wr7-handoverids, design section 5 rule 6): what a tool call did, as the
 * person reads it in the report ("Reading", "Running a command"); never the tool's name.
 */
const TOOL_ACTION: Record<string, string> = {
  read_file: "Reading",
  write_file: "Writing",
  list_dir: "Listing",
  run_command: "Running a command",
  [MERGE_PR_TOOL]: "Merging the pull request",
  "cc:Read": "Reading",
  "cc:Write": "Writing",
  "cc:Edit": "Changing",
  "cc:MultiEdit": "Changing",
  "cc:Glob": "Searching",
  "cc:Grep": "Searching",
  "cc:Bash": "Running a command",
  "cc:WebFetch": "Fetching a web page",
};

/** Why the hooks refused a call, in plain words, from the reason's code (absent: no reason said). */
const REFUSAL_WORDS: Record<string, string> = {
  path_not_allowed: "it is outside the project's folder",
  tool_not_allowed: "that tool is not allowed in this project",
  domain_not_allowed: "that site is not on the project's list",
  autonomy_insufficient: "it needs a person at this autonomy level",
};

/**
 * One stuck place as the person reads it in the report (the Inbox message, `fr jobs handover`):
 * what the agent could not do, in plain words, with the file. w8i-redo-minor-a
 * (W8h-wr7-handoverids, design section 5 rule 6): no tool name, no hook code, no error text
 * ("- Reading docs/missing.md did not work: the file is not there."). Before, the report said the
 * docs task's lines ("- read_file docs/missing.md failed: ERROR: ENOENT ...", "- read_file
 * ../outside.txt refused: path_not_allowed ..."); those stay the agent's detail, in the docs
 * task's brief only (`describeStuckPlace`).
 */
export function stuckPlaceWords(p: StuckPlace): string {
  const files = p.files.join(", ");
  const action = () => {
    const verb = (p.tool && TOOL_ACTION[p.tool]) ?? "One step";
    return `${verb}${files ? ` ${files}` : ""}`;
  };
  switch (p.kind) {
    case "reread":
      return `${files} was read ${p.count} times.`;
    case "failed": {
      const gone = /ENOENT|no such file/i.test(p.detail ?? "");
      return `${action()} did not work${gone ? ": the file is not there" : ""}.`;
    }
    case "refused": {
      const code = /^([a-z_]+)(?::|\s|$)/.exec(p.detail ?? "")?.[1];
      // U-114 (ADR 0126): a write into a git folder is inside the project's folder; it says so.
      const why =
        code === "path_not_allowed" && isGitFolderRefusal(p.detail)
          ? "git's own files are read-only for a task"
          : code
            ? REFUSAL_WORDS[code]
            : undefined;
      return `${action()} was not allowed${why ? `: ${why}` : ""}.`;
    }
    default: {
      const line = describeStuckPlace(p);
      return `${line.charAt(0).toUpperCase()}${line.slice(1)}.`;
    }
  }
}

/**
 * The session's end as `fr jobs reports` says it (w8i-redo-minor-a, W8h-wr7-handoverids): never
 * the raw state.
 */
export function handoverSessionWords(status: SessionStatus, claudeStop?: boolean): string {
  if (claudeStop) return "the session stopped to wait for Claude";
  switch (status) {
    case "failed":
      return "the session failed";
    case "killed":
    case "stopped":
      return "the session was stopped";
    case "paused":
      return "the session paused";
    case "planned":
    case "running":
      return "the session has not ended";
    default:
      return "the session ended";
  }
}

/** The docs task the stuck places become: the files in the description, one criterion each. */
export function docsTaskFor(
  stuck: readonly StuckPlace[],
  facts: { date: string; seedTitle: string },
): { title: string; outcome: string; acceptance_criteria: string[] } {
  const files = [...new Set(stuck.flatMap((p) => p.files))];
  const lines = stuck.map((p) => `- ${describeStuckPlace(p)}`);
  return {
    title: `Docs: where the handover agent got stuck (${facts.date})`,
    outcome: [
      `A fresh agent with only the repository and its docs ran "${facts.seedTitle}" on ${facts.date} and got stuck at ${stuck.length} place${stuck.length === 1 ? "" : "s"}:`,
      ...lines,
      "README.md or a file under docs/ says what the agent had to find out by trial, so the next one reads it once and does not fail there.",
    ].join("\n"),
    acceptance_criteria: [
      ...files.map(
        (f) => `README.md or a file under docs/ explains ${f} so a new agent reads it once`,
      ),
      "The next handover run has no stuck place at these files",
    ],
  };
}

export interface HandoverReport {
  /** The date of the run in the person's zone (file name, titles); UTC before 2026-12-03. */
  date: string;
  /** When the run started (ISO UTC): the order of the reports and the local month. */
  startedAt: string;
  /** The human's local `YYYY-MM` of the run: the job's once-a-month key. */
  monthKey: string;
  projectId: string;
  projectName: string;
  agentId: string;
  agentName: string;
  sessionId: string;
  taskId: string;
  seed: { title: string; files: string[]; source: "setting" | "default" };
  session: {
    status: SessionStatus;
    completed: string[];
    needsHuman: string[];
    failed: string[];
    /** The summary's other categories (U-072); absent on reports written before them. */
    retried?: string[];
    inReview?: string[];
    skipped?: string[];
    spentUsdMicro: number;
    /** The ledger's CHF for the spend (U-074); absent on reports written before it. */
    spentChfMicro?: number;
    summary: string;
  };
  task: { status: TaskStatus; prUrl: string | null };
  /** The lessons the session loaded; null when it ran without a memory port (always, ADR 0060). */
  memory: { tokens: number; lessons: number } | null;
  stuck: StuckPlace[];
  docsTaskId: string | null;
  file: string | null;
  /**
   * w8h-words-redo (W8h-st5-handoverdocs): the session stopped for a Claude credential, in its
   * result's words ("The handover test stopped at your subscription's limit. ..."): the test is
   * recorded as stopped, not as stuck, and runs again next month. Null (or absent on reports
   * written before it) for any other end.
   */
  claudeStop?: string | null;
  /**
   * w8h-words-redo (W8h-st5-handoverreport): the session's start in the person's zone ("10:00")
   * and the docs task's title, as the report names them; absent on reports written before.
   */
  sessionTime?: string;
  docsTaskTitle?: string | null;
}

export interface HandoverReportSummary {
  date: string;
  startedAt: string;
  file: string;
  projectId: string;
  stuck: number;
  docsTaskId: string | null;
  /**
   * w8i-redo-minor-a (W8h-wr7-handoverids): the docs task's title, as `fr jobs reports` names it
   * (a report written before its title was kept: the title it was filed with), and whether the
   * session stopped for Claude. Absent when there is no docs task / no such stop.
   */
  docsTaskTitle?: string;
  claudeStop?: boolean;
  sessionStatus: SessionStatus;
}

export interface HandoverRunResult {
  status: "ran" | "skipped" | "failed";
  reason?: string;
  monthKey: string;
  report: HandoverReport | null;
  messageId: string | null;
  notificationId: string | null;
}

export interface HandoverSessionRequest {
  agentId: string;
  projectId: string;
  taskId: string;
  budgetCapUsdMicro: number;
}

export interface HandoverJobDeps {
  /** w8j-chf-budgets: the day's rate the run's cap set in CHF is read at. */
  chfPerUsd?: () => number;
  store: StateStore;
  clock: Clock;
  humanId: string;
  /** The principal agent: author of the seeded task and the docs task. */
  agentId: string;
  /**
   * One session of the fresh agent on the project, planned over the seeded task alone and
   * without a memory port (`SeedOnlyPlanner`; the composition root builds that runner).
   */
  runSession: (req: HandoverSessionRequest) => Promise<SessionResult>;
  /** `<data dir>/handover`. */
  reportDir: string;
  /**
   * Where the fresh agent's private lessons would be: the memory loop's lesson store, which is
   * the local private index next to a shared state (ADR 0083). Default `store.lesson`, the
   * right store in solo mode only.
   */
  lessons?: Pick<LessonRepo, "search">;
  notifier?: NotifierLike;
  /**
   * The human's time zone, read at every run: the once-a-month check is the local month, the
   * same key the scheduler's monthly kind fires on. Default UTC.
   */
  timezone?: () => Promise<string> | string;
}

/**
 * The report as the person reads it in the Inbox (and `fr jobs handover` prints it).
 * w8h-words-redo (W8h-st5-handoverreport; design section 5 rules 3 and 6): names and plain words:
 * the session's time, what became of the change, the docs task's title. Before, it showed the
 * session's id, a raw state ("completed", "task ready"), the docs task's id and the report file's
 * path ('Session 01a23784-... completed: ...; task ready; CHF 0.00.', 'Docs task filed: 01a2...',
 * 'Report: /tmp/.../handover-2026-12-02.json'); the file and the ids stay in the report itself.
 */
export function formatHandoverReport(r: HandoverReport): string {
  const chf =
    r.session.spentChfMicro ??
    usdToChfMicro(Math.max(0, Math.round(r.session.spentUsdMicro)), DEFAULT_CHF_PER_USD);
  const cost = chf > 0 ? ` It cost ${moneyWords(formatChf(chf), chf)}.` : "";
  const at = r.sessionTime ?? (r.startedAt ?? `${r.date}T00:00`).slice(11, 16);
  const pr = prNumberOfUrl(r.task.prUrl);
  const lines = [
    `Handover test on ${r.projectName}: a fresh agent with no memory tried "${r.seed.title}" in the session of ${at}.`,
    r.claudeStop
      ? `${r.claudeStop}${cost}`
      : FINISHED.includes(r.task.status)
        ? `It made the change${pr !== null ? ` in pull request #${pr}` : ""}.${cost}`
        : `It did not make the change.${cost}`,
  ];
  if (r.stuck.length === 0)
    lines.push(
      r.claudeStop
        ? "No stuck place before it stopped, so no docs task."
        : "The agent got stuck nowhere: no stuck place, no docs task.",
    );
  else {
    lines.push(
      `${r.stuck.length} stuck place${r.stuck.length === 1 ? "" : "s"}${r.claudeStop ? " before it stopped" : ""}:`,
    );
    // w8i-redo-minor-a (W8h-wr7-handoverids): the person's words; the docs task keeps the detail.
    for (const p of r.stuck) lines.push(`- ${stuckPlaceWords(p)}`);
    if (r.docsTaskId)
      lines.push(
        `Filed the docs task "${r.docsTaskTitle ?? `Docs: where the handover agent got stuck (${r.date})`}"; it runs at your next Start.`,
      );
  }
  return lines.join("\n");
}

export class HandoverJob {
  private readonly logger = log("handover-job");

  constructor(private readonly deps: HandoverJobDeps) {}

  private projectDir(projectId: string): string {
    return join(this.deps.reportDir, safeSegment(projectId));
  }

  /**
   * This local month's report of the project, if one exists (the dedupe across restarts): a
   * report counts for the month its run started in, in the human's zone.
   */
  private reportThisMonth(projectId: string, monthKey: string, timezone: string): string | null {
    const hit = this.reports(projectId).find(
      (r) => localParts(Date.parse(r.startedAt), timezone).monthKey === monthKey,
    );
    return hit?.file ?? null;
  }

  /** The project's reports, newest first by when the run started. */
  reports(projectId: string): HandoverReportSummary[] {
    const dir = this.projectDir(projectId);
    if (!existsSync(dir)) return [];
    const out: HandoverReportSummary[] = [];
    for (const f of readdirSync(dir).filter(
      (f) => f.startsWith("handover-") && f.endsWith(".json"),
    )) {
      try {
        const r = JSON.parse(readFileSync(join(dir, f), "utf8")) as HandoverReport;
        out.push({
          date: r.date,
          // A report written before `startedAt` existed counts at noon UTC of its date.
          startedAt: r.startedAt ?? `${r.date}T12:00:00.000Z`,
          file: join(dir, f),
          projectId: r.projectId,
          stuck: r.stuck.length,
          docsTaskId: r.docsTaskId,
          ...(r.docsTaskId
            ? {
                docsTaskTitle:
                  r.docsTaskTitle ?? `Docs: where the handover agent got stuck (${r.date})`,
              }
            : {}),
          ...(r.claudeStop ? { claudeStop: true } : {}),
          sessionStatus: r.session.status,
        });
      } catch (e) {
        this.logger.warn("unreadable handover report", { file: f, error: errorMessage(e) });
      }
    }
    return out.sort((a, b) =>
      a.startedAt === b.startedAt
        ? b.file.localeCompare(a.file)
        : b.startedAt.localeCompare(a.startedAt),
    );
  }

  async run(
    projectId: string,
    opts: { force?: boolean; seed?: HandoverSeed } = {},
  ): Promise<HandoverRunResult> {
    const { store, clock } = this.deps;
    const now = clock.nowIso();
    const timezone = (await this.deps.timezone?.()) ?? "UTC";
    // w8i-carried-minor (W8h-wr7-minor, NB10): the run's date in the person's zone, as the
    // report's session time; before, the UTC date, which near midnight was another day than the
    // time beside it (notification title, docs task title, the agent's name, the file name).
    const { monthKey, dayKey: date } = localParts(clock.now(), timezone);
    const skip = (reason: string): HandoverRunResult => {
      this.logger.info("handover skipped", { projectId, reason });
      return {
        status: "skipped",
        reason,
        monthKey,
        report: null,
        messageId: null,
        notificationId: null,
      };
    };
    const project = await store.project.mustGet(projectId);
    const settings = handoverSettingsOf(project.settings, this.deps.chfPerUsd?.());
    if (!settings) return skip("not_enabled");
    if (!opts.force && this.reportThisMonth(projectId, monthKey, timezone))
      return skip("already_ran");
    if (project.autonomy_level < 2) return skip("autonomy_too_low");
    const seedSource = opts.seed ? "setting" : settings.seed ? "setting" : "default";
    const seed = opts.seed ?? settings.seed ?? defaultHandoverSeed(date);

    // 1. The fresh agent: a new row, nothing in memory names it. Agent names are unique per
    // human, so a second run on the same day (forced, or after a run that failed) counts up.
    let name = `Handover ${date}`;
    for (let n = 2; await store.agent.byName(this.deps.humanId, name); n++)
      name = `Handover ${date} (${n})`;
    const fresh = await store.agent.insert({
      name,
      owner_human_id: this.deps.humanId,
      model_config: {},
      memory_location: "local",
      status: "active",
      kind: "principal",
      author_agent: this.deps.agentId,
    });
    const lessons = await (this.deps.lessons ?? store.lesson).search({
      scope: "agent_private",
      ownerAgentId: fresh.id,
    });
    if (lessons.length > 0)
      throw new ForerunnerError("internal", "a new agent row already has lessons", {
        details: { agentId: fresh.id, lessons: lessons.length },
      });

    // 2. The seeded change as the one task of the session. Its budget is half the session
    // cap (the plan is cut to the cap minus the review reserve; a task budgeted at the whole
    // cap would never be planned) and its estimate a quarter.
    const task = await store.task.insert({
      project_id: projectId,
      title: seed.title,
      outcome: seed.outcome,
      acceptance_criteria: [...seed.acceptanceCriteria],
      risk_tier: seed.riskTier,
      status: "ready",
      priority: 10,
      depends_on: [],
      budget_usd_micro: Math.round(settings.budgetUsdMicro / 2),
      est_cost_usd_micro: Math.round(settings.budgetUsdMicro / 4),
      actual_cost_usd_micro: 0,
      attempt: 0,
      specialist: seed.specialist ?? null,
      reason: `handover test ${date}: the seeded change (${seedSource} seed)`,
      author_agent: this.deps.agentId,
    });
    let result: SessionResult;
    try {
      result = await this.deps.runSession({
        agentId: fresh.id,
        projectId,
        taskId: task.id,
        budgetCapUsdMicro: settings.budgetUsdMicro,
      });
    } catch (e) {
      const reason = errorMessage(e);
      this.logger.error("handover session failed to run", { projectId, error: reason });
      await this.cancelSeed(task.id, `handover test ${date}: the session did not run`);
      await this.retire(fresh.id);
      await store.auditLog.append({
        session_id: null,
        run_id: null,
        agent_id: fresh.id,
        human_id: this.deps.humanId,
        tool: HANDOVER_AUDIT_TOOL,
        input_summary: JSON.stringify({ projectId, taskId: task.id, seed: seed.title }),
        result_summary: "",
        allowed: false,
        denied_reason: reason,
        cost_usd_micro: 0,
        occurred_at: clock.nowIso(),
        token_id: null,
        author_agent: fresh.id,
      });
      return {
        status: "failed",
        reason,
        monthKey,
        report: null,
        messageId: null,
        notificationId: null,
      };
    }

    // 3. The stuck places off the audit rows of the fresh agent.
    const taskAfter = await store.task.mustGet(task.id);
    const rows = await store.auditLog.list({ sessionId: result.sessionId }, { limit: 10_000 });
    // w8h-words-redo (W8h-st5-handoverdocs): a stop for a Claude credential is no stuck place.
    const claudeStop = claudeStopOf(result);
    const stuck = stuckPlaces(rows, {
      agentId: fresh.id,
      seedFiles: seed.files,
      taskStatus: taskAfter.status,
      sessionStatus: result.status,
      taskPrUrl: taskAfter.pr_url,
      claudeStopped: claudeStop !== null,
    });

    // 4. One docs task with the file names, when the agent got stuck anywhere.
    let docsTaskId: string | null = null;
    let docsTaskTitle: string | null = null;
    if (stuck.length > 0) {
      const docs = docsTaskFor(stuck, { date, seedTitle: seed.title });
      const row = await store.task.insert({
        project_id: projectId,
        title: docs.title,
        outcome: docs.outcome,
        acceptance_criteria: docs.acceptance_criteria,
        risk_tier: 1,
        status: "ready",
        priority: 5,
        depends_on: [],
        budget_usd_micro: 0,
        est_cost_usd_micro: 0,
        actual_cost_usd_micro: 0,
        attempt: 0,
        reason: `handover test ${date}: the docs the fresh agent missed`,
        author_agent: this.deps.agentId,
      });
      docsTaskId = row.id;
      docsTaskTitle = row.title;
    }

    // 5. The report: a dated file, the inbox, a notification, an audit row; the agent retired.
    const report: HandoverReport = {
      date,
      startedAt: now,
      monthKey,
      projectId,
      projectName: project.name,
      agentId: fresh.id,
      agentName: fresh.name,
      sessionId: result.sessionId,
      taskId: task.id,
      seed: { title: seed.title, files: [...seed.files], source: seedSource },
      session: {
        status: result.status,
        completed: result.completed,
        needsHuman: result.needsHuman,
        failed: result.failed,
        retried: result.retried,
        inReview: result.inReview,
        skipped: result.skipped,
        spentUsdMicro: result.spentUsdMicro,
        ...(result.spentChfMicro !== undefined ? { spentChfMicro: result.spentChfMicro } : {}),
        summary: result.summary,
      },
      task: { status: taskAfter.status, prUrl: taskAfter.pr_url },
      memory: result.memory
        ? { tokens: result.memory.tokens, lessons: result.memory.lessons }
        : null,
      stuck,
      docsTaskId,
      file: null,
      claudeStop,
      sessionTime: hhmm(localParts(Date.parse(now), timezone)),
      docsTaskTitle,
    };
    report.file = this.write(report);
    const body = formatHandoverReport(report);
    const message = await store.message.send({
      from_agent_id: fresh.id,
      to_human_id: this.deps.humanId,
      project_id: projectId,
      type: "info",
      body,
      requires_ack: false,
      author_agent: fresh.id,
    });
    let notificationId: string | null = null;
    if (this.deps.notifier) {
      try {
        const rec = await this.deps.notifier.notify(
          handoverReportNotification(this.deps.humanId, {
            date,
            projectId,
            projectName: project.name,
            sessionId: result.sessionId,
            stuck: stuck.length,
            docsTaskId,
            status: result.status,
            summary: body,
          }),
        );
        notificationId = rec.id;
      } catch (e) {
        this.logger.warn("handover notification failed", { error: errorMessage(e) });
      }
    }
    await store.auditLog.append({
      session_id: result.sessionId,
      run_id: null,
      agent_id: fresh.id,
      human_id: this.deps.humanId,
      tool: HANDOVER_AUDIT_TOOL,
      input_summary: JSON.stringify({ projectId, taskId: task.id, seed: seed.title }),
      result_summary: JSON.stringify({
        session: result.status,
        task: taskAfter.status,
        stuck: stuck.length,
        docsTaskId,
        file: report.file,
      }),
      allowed: true,
      denied_reason: null,
      cost_usd_micro: result.spentUsdMicro,
      occurred_at: clock.nowIso(),
      token_id: null,
      author_agent: fresh.id,
    });
    // A seeded task the session left active (not planned, stopped by the budget) is cancelled:
    // the test is over and the principal's own sessions must not pick the seed up.
    await this.cancelSeed(task.id, `handover test ${date}: over, the seed is not regular work`);
    await this.retire(fresh.id);
    this.logger.info("handover finished", {
      projectId,
      sessionId: result.sessionId,
      stuck: stuck.length,
      docsTaskId,
    });
    return { status: "ran", monthKey, report, messageId: message.id, notificationId };
  }

  private async cancelSeed(taskId: string, reason: string): Promise<void> {
    try {
      const row = await this.deps.store.task.mustGet(taskId);
      if (!ACTIVE_TASK_STATUSES.includes(row.status)) return;
      await this.deps.store.task.update(taskId, row.version, {
        status: "cancelled",
        claimed_by: null,
        claimed_device: null,
        claim_expires: null,
        reason,
      });
    } catch (e) {
      this.logger.warn("could not cancel the seeded task", { taskId, error: errorMessage(e) });
    }
  }

  private async retire(agentId: string): Promise<void> {
    try {
      const row = await this.deps.store.agent.mustGet(agentId);
      await this.deps.store.agent.update(agentId, row.version, { status: "retired" });
    } catch (e) {
      this.logger.warn("could not retire the handover agent", { agentId, error: errorMessage(e) });
    }
  }

  private write(report: HandoverReport): string | null {
    const dir = this.projectDir(report.projectId);
    try {
      mkdirSync(dir, { recursive: true });
      let file = join(dir, `handover-${report.date}.json`);
      if (existsSync(file)) {
        const time = this.deps.clock.nowIso().slice(11, 19).replace(/:/g, "");
        file = join(dir, `handover-${report.date}-${time}.json`);
      }
      writeFileSync(file, `${JSON.stringify({ ...report, file }, null, 2)}\n`, "utf8");
      return file;
    } catch (e) {
      this.logger.warn("could not write the handover report", { error: errorMessage(e) });
      return null;
    }
  }
}
