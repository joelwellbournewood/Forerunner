import { webAccessWords } from "@forerunner/runtime/wiring/web-access";
import type { SettingView } from "../api/client.ts";
import { Field, INPUT_CLASS } from "../components/ui.tsx";
import {
  chfInputProblem,
  chfToMicro,
  floorToCents,
  formatAmount,
  formatChf,
} from "../lib/money.ts";
import { AUTONOMY_LEVELS } from "../lib/plain-words.ts";
import { reviewLevelName, reviewLevelValue } from "../lib/task-actions.ts";
import { webAccessDisplay, webAccessInitial, webAccessParams } from "./WebAccessInput.tsx";

/**
 * The review levels in words (ADR 0104: no tier numbers on a person's screen; a light review is
 * the least any task gets), for the calibration's and the handover's choice of level.
 */
const REVIEW_LEVEL_OPTIONS = [1, 2, 3].map((t) => ({
  value: String(t),
  label: reviewLevelName(t),
}));

/**
 * Settings as a person reads and changes them (U-060): a plain label for every key, a value in
 * words instead of JSON, and a proper control per setting (time fields for quiet hours, a list
 * for the notification channel, check boxes for the model watch, labelled fields for the
 * monthly calibration and the handover test). Every control still sends the command chat and
 * voice use (`settings.set`, `budget.set`, `autonomy.set`); `SettingsPage` runs it through the
 * same change card and change log.
 */

/** One input of a structured setting. The dialog keeps the values as JSON of name -> text. */
export interface FieldSpec {
  name: string;
  label: string;
  /** "money": a CHF amount as typed (a point or a comma), with its problem said under it. */
  kind: "checkbox" | "time" | "number" | "select" | "text" | "lines" | "money";
  options?: readonly { value: string; label: string }[];
  min?: number;
  max?: number;
  step?: number;
  hint?: string;
  /** Why the typed value cannot be sent, in one sentence under the field; null when it can. */
  problem?: (value: string) => string | null;
}

export type FieldValues = Record<string, string>;

export function readFields(raw: string): FieldValues {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as FieldValues) : {};
  } catch {
    return {};
  }
}

/** The plain name of a setting key when the daemon sends none (an older daemon). */
export const SETTING_LABELS: Record<string, string> = {
  default_autonomy: "Default autonomy for new projects",
  monthly_cap: "Monthly spending cap",
  timezone: "Time zone",
  language: "Language",
  quiet_hours: "Quiet hours",
  notify_channel: "Where notifications go",
  voice_alerts: "Read urgent notifications aloud",
  calibration: "Monthly critic calibration",
  model_watch: "Model watch evaluations",
  provider: "Model provider",
  registry: "Specialist registry",
  autonomy: "Autonomy",
  budget: "Project budget",
  session_cap: "Budget per session",
  critic_ceiling: "Highest model",
  small_project_mode: "Small-project mode",
  session_reserve_share: "Review reserve",
  handover: "Monthly handover test",
  fast_mode: "Opus fast mode",
  status_issue: "Status issue on GitHub",
  merge_mode: "Who merges accepted work",
  push_unfinished_work: "Push unfinished work to GitHub",
  start_by_itself: "When work is ready",
  speed_quality_offset: "Speed or quality",
  // d1109-cred-screens (CS-1): the one place for the choice (Settings -> Basics).
  credential_policy: "Which Claude does the work",
  code_commands: "Code tasks that need commands",
  web_access: "Web pages research may read",
};

export function leafOf(key: string): string {
  return key.includes(".") ? (key.split(".").pop() ?? key) : key;
}

/** "Quiet hours": the daemon's label, else the table's, else the key itself. */
export function settingLabel(s: Pick<SettingView, "key" | "label">): string {
  return s.label ?? SETTING_LABELS[leafOf(s.key)] ?? s.key;
}

/**
 * Autonomy by name (design §2, §6: "default autonomy (by name)"; one named control): the same
 * five names and meanings for the default and for each project's level. Before, the default's
 * list read "2 Standard" and "3 Trusted: asks only for risky actions" while each project's
 * level was a number from 0 to 4.
 */
export const AUTONOMY_OPTIONS: readonly { value: string; label: string }[] = AUTONOMY_LEVELS.map(
  (a) => ({ value: String(a.level), label: `${a.name}: ${a.means}` }),
);

export const ON_OFF = [
  { value: "true", label: "On" },
  { value: "false", label: "Off" },
] as const;

export const NOTIFY_CHANNELS = [
  { value: "desktop", label: "This computer (desktop notifications)" },
  { value: "email", label: "Email" },
  { value: "telegram", label: "Telegram" },
  { value: "signal", label: "Signal" },
  { value: "push", label: "The phone app (push)" },
] as const;

/**
 * "Who merges accepted work" (merge-in-app, the owner's decision of 2026-11-02): the person's
 * Merge on the Overview (the default), or Forerunner once the critic accepted the work. The
 * daemon's change card says what the second means before it is turned on.
 */
export const MERGE_MODES = [
  { value: "you", label: "You press Merge" },
  { value: "after_review", label: "Merge automatically after review" },
] as const;

/**
 * "When work is ready" (d1109-starts-engine S-5, ADR 0118; the owner, 2026-11-09: "Only when you
 * say so is the default"): wait for the person's Start (off, the default), or start a session by
 * itself when work the person made ready can run (on, a yes first).
 */
export const START_BY_ITSELF = [
  { value: "false", label: "Wait for my Start" },
  { value: "true", label: "Start a session by itself" },
] as const;

/**
 * "Code tasks that need commands" (U-078, the owner's decision of 2026-11-02): the first choice
 * anyway (the default; on a subscription their tests do not run) or the API key (money).
 */
export const CODE_COMMANDS = [
  {
    value: "first_choice",
    label: "My first choice anyway (on a subscription their tests do not run)",
  },
  { value: "api_key", label: "The API key (runs their tests; costs money)" },
] as const;

export const LANGUAGES = [
  { value: "en", label: "English" },
  { value: "de", label: "Deutsch" },
] as const;

export const MODEL_TIERS = [
  { value: "haiku", label: "haiku" },
  { value: "sonnet", label: "sonnet" },
  { value: "opus", label: "opus (the default)" },
  { value: "fable", label: "fable (the top model; costs the most)" },
] as const;

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const str = (v: unknown, fallback: string) =>
  typeof v === "string" ? v : typeof v === "number" ? String(v) : fallback;
const int = (v: string | undefined, min: number, max: number): number | null => {
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
};
const lines = (v: string | undefined) =>
  (v ?? "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

/** How a setting's value reads on the screen: words, never JSON. */
export function describeSetting(s: Pick<SettingView, "key" | "value">): string | null {
  const leaf = leafOf(s.key);
  const v = s.value;
  const option = (list: readonly { value: string; label: string }[]) =>
    list.find((o) => o.value === String(v))?.label ?? String(v);
  switch (leaf) {
    case "quiet_hours": {
      const q = obj(v);
      return typeof q.start === "string" && typeof q.end === "string"
        ? `from ${q.start} to ${q.end}`
        : "off";
    }
    case "voice_alerts":
    case "small_project_mode":
    case "fast_mode":
    case "push_unfinished_work":
      return v === true ? "on" : "off";
    // w8-status-write: on unless turned off.
    case "status_issue":
      return v === false ? "off" : "on";
    case "notify_channel":
      return option(NOTIFY_CHANNELS);
    case "merge_mode":
      return v === "after_review" ? MERGE_MODES[1].label : MERGE_MODES[0].label;
    case "start_by_itself":
      return v === true ? START_BY_ITSELF[1].label : START_BY_ITSELF[0].label;
    case "code_commands":
      return v === "api_key" ? CODE_COMMANDS[1].label : CODE_COMMANDS[0].label;
    case "web_access":
      return webAccessWords(v);
    // later #43: a project's budget of 0 is none.
    case "budget":
      return v && typeof v === "object" && (v as { chfMicro?: unknown }).chfMicro === 0
        ? "no budget"
        : null;
    // d1109-chat-depth: "Chat asks first" before a stronger model or an answer over the amount.
    case "chat_ask_above":
      return typeof v === "number" && v <= 0
        ? "before every longer answer"
        : `before a stronger model or an answer over CHF ${chfOfNumber(typeof v === "number" ? v : 0.1)}`;
    case "language":
      return option(LANGUAGES);
    case "default_autonomy":
    case "autonomy":
      return option(AUTONOMY_OPTIONS);
    case "critic_ceiling":
      return typeof v === "string" ? v : "opus (the default)";
    case "session_reserve_share":
      return typeof v === "number" ? `${Math.round(v * 100)}% of each session` : "20% (default)";
    case "model_watch": {
      const m = obj(v);
      return `${m.run_evals === true ? "runs the paid evaluations without asking" : "asks before any paid evaluation"}; ${
        m.allow_process_sandbox === true
          ? "evaluations may run without a container"
          : "evaluations need a container"
      }`;
    }
    case "calibration": {
      const c = obj(v);
      if (c.enabled === false) return "off";
      const cap =
        typeof c.budget_chf === "number" ? `, up to CHF ${chfOfNumber(c.budget_chf)}` : "";
      return `on, day ${str(c.day, "1")} at ${str(c.time, "06:00")}${cap}, grades the ${reviewLevelName(Number(str(c.tier, "1"))).toLowerCase()}`;
    }
    // w8j-plain-words (W8j-chf-handoverwords): the run's cap, as the calibration's row says it;
    // before, the CHF set showed only under Change.
    case "handover": {
      const h = obj(v);
      if (h.enabled !== true) return "off";
      const seed = obj(h.seed);
      const cap =
        typeof h.budget_chf === "number" ? `, up to CHF ${chfOfNumber(h.budget_chf)}` : "";
      return `on, day ${str(h.day, "1")} at ${str(h.time, "07:00")}${cap}${
        typeof seed.title === "string" ? `, change: ${seed.title}` : ""
      }`;
    }
    default:
      return null;
  }
}

/** The command and control behind a structured or listed setting; null for the rest. */
export interface StructuredCommand {
  name: "settings.set" | "budget.set" | "autonomy.set";
  /** `sites`: "Web pages research may read" ('sites'), its own control (`WebAccessInput`). */
  inputType: "number" | "text" | "fields" | "money" | "sites";
  /** Money fields: what 0 means, or why it is refused (later #43; `SettingCommand.zero`). */
  zero?: { allowed: true; means: string } | { allowed: false; refused: string };
  options?: readonly { value: string; label: string }[];
  fields?: readonly FieldSpec[];
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  initial: (current: unknown) => string;
  params: (value: string) => Record<string, unknown> | null;
  display?: (value: string) => string;
}

const select = (
  key: string,
  options: readonly { value: string; label: string }[],
  parse: (v: string) => unknown,
  initial: (current: unknown) => string,
  projectParam: Record<string, string>,
): StructuredCommand => ({
  name: "settings.set",
  inputType: "text",
  options,
  initial,
  params: (v) =>
    options.some((o) => o.value === v) ? { key, value: parse(v), ...projectParam } : null,
  display: (v) => options.find((o) => o.value === v)?.label ?? v,
});

const fields = (
  specs: readonly FieldSpec[],
  initial: (current: unknown) => FieldValues,
  build: (values: FieldValues) => Record<string, unknown> | null,
  display: (values: FieldValues) => string,
): StructuredCommand => ({
  name: "settings.set",
  inputType: "fields",
  fields: specs,
  initial: (current) => JSON.stringify(initial(current)),
  params: (raw) => build(readFields(raw)),
  display: (raw) => display(readFields(raw)),
});

/** The most a monthly job's run may be given (the daemon's `MonthlyJobFields.budget_chf`). */
const RUN_CHF_MAX_MICRO = 1_000_000_000;

/**
 * A01 fixup1 (W8j-lce-budgetround, never cut; ADR 0008 amendment of 2026-12-09, point 3): why a
 * monthly job's run cap as typed cannot be sent, in one sentence under the field, as every other
 * money field in Settings says it. Before, 0.015 (and anything else the run cap refused) only
 * greyed out Apply, with no word of why; the number input's own validity was never shown.
 */
export function runChfProblem(value: string): string | null {
  if (!value.trim()) return null;
  const decimals = chfInputProblem(value);
  if (decimals) return decimals;
  const micro = chfToMicro(value);
  if (micro === null) return "Type an amount in CHF, like 8.00 or 8,00.";
  if (micro <= 0) return "The run's budget must be more than CHF 0.00.";
  if (micro > RUN_CHF_MAX_MICRO)
    return `The run's budget is at most ${formatChf(RUN_CHF_MAX_MICRO)}.`;
  return null;
}

const MONTH_FIELDS: readonly FieldSpec[] = [
  { name: "day", label: "Day of the month", kind: "number", min: 1, max: 31, step: 1 },
  { name: "time", label: "Time (your local time)", kind: "time" },
  {
    // CHF, never USD (later #38); sent as the stored `budget_usd` at the day's rate.
    name: "budget_chf",
    label: "Budget for the run (CHF)",
    kind: "money",
    hint: "The run stops at this amount; it counts against your caps.",
    problem: runChfProblem,
  },
];

/**
 * A monthly job's run cap as the dialog shows it (CHF, `budget_chf` from the daemon's view)
 * and how many USD one franc is (hidden), so it is sent as `budget_usd` (later #38). With no
 * figure from the daemon, the job's default CHF (CHF 8.00, CHF 4.00; W8j-chf-jobdefaults) and
 * its USD at the fill rate 0.80.
 */
function runChfInitial(c: Record<string, unknown>, defaultChf: number): FieldValues {
  const chf = Number(str(c.budget_chf, String(defaultChf)));
  const usd = Number(str(c.budget_usd, String(Math.round((chf / 0.8) * 100) / 100)));
  return {
    // A01 (W8j-lce-budgetround): a stored figure off a centime is shown cut to whole centimes.
    budget_chf: Number.isFinite(chf) ? chfOfNumber(chf, false) : "",
    usd_per_chf: String(chf > 0 && usd > 0 ? usd / chf : 1.25),
  };
}

/**
 * A01 (W8j-mgsk-leftcent, W8j-lce-budgetround): a CHF figure the daemon keeps as a number of
 * francs, in words with two decimals cut to whole centimes toward zero (never above the figure:
 * before, `toFixed(2)` rounded it). `grouped` false for a field's value ("1000.00").
 */
function chfOfNumber(chf: number, grouped = true): string {
  const micro = floorToCents(Math.round(chf * 1_000_000));
  return grouped ? formatAmount(micro) : (micro / 1_000_000).toFixed(2);
}

/**
 * w8j-chf-budgets: the run cap typed, in CHF (checked by `runUsdOf`). A01 fixup1: read as every
 * CHF field reads it (`chfToMicro`: a decimal comma, never more than two decimals).
 */
function runChfOf(v: FieldValues): number {
  return (chfToMicro(v.budget_chf ?? "") ?? 0) / 1_000_000;
}

/** The run cap typed in CHF as the USD it is stored in; null when `runChfProblem` names one. */
function runUsdOf(v: FieldValues): number | null {
  // A01 (W8j-lce-budgetround): a CHF amount has at most two decimals (before, 0.015 was taken
  // and kept as CHF 0.02, above what was typed); the field says why (`runChfProblem`).
  const typed = v.budget_chf ?? "";
  if (!typed.trim() || runChfProblem(typed) !== null) return null;
  const chf = runChfOf(v);
  const rate = Number(v.usd_per_chf ?? "1.25");
  if (!(chf > 0) || !(rate > 0)) return null;
  return Math.round(chf * rate * 100) / 100;
}

/** The command and control for the settings that need more than a number or free text. */
export function structuredCommand(s: SettingView): StructuredCommand | null {
  const leaf = leafOf(s.key);
  const projectParam: Record<string, string> =
    s.scope === "project" && s.scopeId ? { project: s.scopeId } : {};
  const asBool = (v: string) => v === "true";
  const boolInitial = (current: unknown) => (current === true ? "true" : "false");
  switch (leaf) {
    case "quiet_hours":
      return fields(
        [
          { name: "on", label: "Quiet hours on", kind: "checkbox" },
          { name: "start", label: "From", kind: "time" },
          { name: "end", label: "Until", kind: "time" },
        ],
        (current) => {
          const q = obj(current);
          return {
            on: typeof q.start === "string" ? "true" : "false",
            start: str(q.start, "22:00"),
            end: str(q.end, "07:00"),
          };
        },
        (v) => {
          if (v.on !== "true") return { key: "quiet_hours", value: null };
          if (!HHMM.test(v.start ?? "") || !HHMM.test(v.end ?? "")) return null;
          return { key: "quiet_hours", value: { start: v.start, end: v.end } };
        },
        (v) => (v.on === "true" ? `from ${v.start} to ${v.end}` : "off"),
      );
    case "notify_channel":
      return select(
        leaf,
        NOTIFY_CHANNELS,
        (v) => v,
        (c) => str(c, "desktop"),
        {},
      );
    case "voice_alerts":
      return select(leaf, ON_OFF, asBool, boolInitial, {});
    case "code_commands":
      return select(
        leaf,
        CODE_COMMANDS,
        (v) => v,
        (c) => (c === "api_key" ? "api_key" : "first_choice"),
        {},
      );
    case "small_project_mode":
    case "fast_mode":
    case "status_issue":
    case "push_unfinished_work":
      return select(leaf, ON_OFF, asBool, boolInitial, projectParam);
    case "merge_mode":
      return select(
        leaf,
        MERGE_MODES,
        (v) => v,
        (c) => (c === "after_review" ? "after_review" : "you"),
        projectParam,
      );
    case "start_by_itself":
      return select(leaf, START_BY_ITSELF, asBool, boolInitial, projectParam);
    case "web_access":
      // 'sites': the mode and the two lists, cleaned and shown back before saving.
      return {
        name: "settings.set",
        inputType: "sites",
        initial: webAccessInitial,
        params: (v) => webAccessParams(v, projectParam),
        display: webAccessDisplay,
      };
    case "critic_ceiling":
      return select(
        leaf,
        MODEL_TIERS,
        (v) => v,
        (c) => str(c, "opus"),
        projectParam,
      );
    case "default_autonomy":
      return select(leaf, AUTONOMY_OPTIONS, Number, (c) => str(c, "2"), {});
    case "session_cap":
      // Any amount in CHF with a point or a comma (design §6): "12.30" was refused by the
      // number input's step of 0.50, as the monthly cap was before (walk lifecycle).
      return {
        name: "budget.set",
        inputType: "money",
        unit: "CHF",
        zero: {
          allowed: false,
          // The daemon's words (`ZERO_REFUSED.session` in @forerunner/commands; W15B-16).
          refused:
            "The budget per session must be more than CHF 0.00: a session plans its work within it. Enter the most a session may spend.",
        },
        initial: (c) => {
          const m = obj(c);
          return typeof m.chfMicro === "number" ? chfOfNumber(m.chfMicro / 1_000_000, false) : "";
        },
        params: (v) => {
          const micro = chfToMicro(v);
          return micro !== null && micro > 0
            ? { scope: "session", amountChf: micro / 1_000_000, ...projectParam }
            : null;
        },
      };
    case "model_watch":
      return fields(
        [
          {
            name: "run_evals",
            label: "Run the paid evaluations every week without asking",
            kind: "checkbox",
            hint: "Off: the weekly check compares models and prices only and asks before any paid evaluation.",
          },
          {
            name: "allow_process_sandbox",
            label: "Let evaluation commands run without a container (weaker isolation)",
            kind: "checkbox",
            hint: "Only matters when no container engine is installed. Turning it on needs this PC's confirmation.",
          },
        ],
        (current) => {
          const m = obj(current);
          return {
            run_evals: m.run_evals === true ? "true" : "false",
            allow_process_sandbox: m.allow_process_sandbox === true ? "true" : "false",
          };
        },
        (v) => ({
          key: "model_watch",
          value: {
            run_evals: v.run_evals === "true",
            allow_process_sandbox: v.allow_process_sandbox === "true",
          },
        }),
        (v) =>
          `run evaluations without asking: ${v.run_evals === "true" ? "yes" : "no"}; without a container: ${
            v.allow_process_sandbox === "true" ? "yes" : "no"
          }`,
      );
    case "calibration":
      return fields(
        [
          { name: "enabled", label: "Grade the critic every month", kind: "checkbox" },
          ...MONTH_FIELDS,
          {
            name: "tier",
            label: "Review graded",
            kind: "select",
            options: REVIEW_LEVEL_OPTIONS,
          },
        ],
        (current) => {
          const c = obj(current);
          return {
            enabled: c.enabled === false ? "false" : "true",
            day: str(c.day, "1"),
            time: str(c.time, "06:00"),
            ...runChfInitial(c, 8),
            tier: str(c.tier, "1"),
          };
        },
        (v) => {
          const day = int(v.day, 1, 31);
          const tier = int(v.tier, 1, 3);
          const budget = runUsdOf(v);
          if (day === null || tier === null || !HHMM.test(v.time ?? "")) return null;
          if (budget === null) return null;
          return {
            key: "calibration",
            // w8j-chf-budgets: the CHF typed is the cap kept (the USD for an earlier version).
            value: {
              enabled: v.enabled === "true",
              day,
              time: v.time,
              budget_usd: budget,
              budget_chf: runChfOf(v),
              tier,
            },
          };
        },
        (v) => (v.enabled === "true" ? `on, day ${v.day} at ${v.time}` : "off"),
      );
    case "handover":
      return fields(
        [
          { name: "enabled", label: "Run the handover test every month", kind: "checkbox" },
          ...MONTH_FIELDS,
          {
            name: "title",
            label: "The change a fresh agent makes (title)",
            kind: "text",
            hint: "Leave empty to keep the change already set.",
          },
          { name: "outcome", label: "What done looks like", kind: "text" },
          { name: "criteria", label: "Acceptance criteria (one per line)", kind: "lines" },
          { name: "files", label: "Files it may touch (one per line)", kind: "lines" },
          {
            name: "riskTier",
            label: "Review level",
            kind: "select",
            options: REVIEW_LEVEL_OPTIONS,
          },
        ],
        (current) => {
          const h = obj(current);
          const seed = obj(h.seed);
          return {
            enabled: h.enabled === true ? "true" : "false",
            day: str(h.day, "1"),
            time: str(h.time, "07:00"),
            ...runChfInitial(h, 4),
            title: str(seed.title, ""),
            outcome: str(seed.outcome, ""),
            criteria: Array.isArray(seed.acceptanceCriteria)
              ? seed.acceptanceCriteria.join("\n")
              : "",
            files: Array.isArray(seed.files) ? seed.files.join("\n") : "",
            // A stored tier 0 reads as the light review (ADR 0104: every task is reviewed).
            riskTier: String(reviewLevelValue(Number(str(seed.riskTier, "1")))),
          };
        },
        (v) => {
          const day = int(v.day, 1, 31);
          const budget = runUsdOf(v);
          if (day === null || !HHMM.test(v.time ?? "")) return null;
          if (budget === null) return null;
          const value: Record<string, unknown> = {
            enabled: v.enabled === "true",
            day,
            time: v.time,
            budget_usd: budget,
            // w8j-chf-budgets: the CHF typed is the cap kept (the USD for an earlier version).
            budget_chf: runChfOf(v),
          };
          const title = (v.title ?? "").trim();
          if (title) {
            const criteria = lines(v.criteria);
            const files = lines(v.files);
            const riskTier = int(v.riskTier, 1, 3);
            if (!(v.outcome ?? "").trim() || criteria.length === 0 || files.length === 0)
              return null;
            if (riskTier === null) return null;
            value.seed = {
              title,
              outcome: (v.outcome ?? "").trim(),
              acceptanceCriteria: criteria,
              riskTier,
              files,
            };
          }
          return { key: "handover", value, ...projectParam };
        },
        (v) => (v.enabled === "true" ? `on, day ${v.day} at ${v.time}` : "off"),
      );
    default:
      return null;
  }
}

/** The inputs of a structured setting: labelled check boxes, times, numbers and lists. */
export function FieldsInput({
  specs,
  value,
  onChange,
}: {
  specs: readonly FieldSpec[];
  value: string;
  onChange: (value: string) => void;
}) {
  const values = readFields(value);
  const set = (name: string, v: string) => onChange(JSON.stringify({ ...values, [name]: v }));
  return (
    <div className="space-y-2" data-testid="setting-fields">
      {specs.map((f) => {
        const id = `setting-field-${f.name}`;
        if (f.kind === "checkbox") {
          return (
            <div key={f.name}>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={values[f.name] === "true"}
                  onChange={(e) => set(f.name, e.target.checked ? "true" : "false")}
                  data-testid={id}
                />
                <span>{f.label}</span>
              </label>
              {f.hint ? <p className="ml-6 text-xs text-neutral-500">{f.hint}</p> : null}
            </div>
          );
        }
        const problem = f.problem ? f.problem(values[f.name] ?? "") : null;
        return (
          <div key={f.name}>
            <Field label={f.label} {...(f.hint ? { hint: f.hint } : {})}>
              {f.kind === "select" ? (
                <select
                  className={INPUT_CLASS}
                  value={values[f.name] ?? ""}
                  onChange={(e) => set(f.name, e.target.value)}
                  data-testid={id}
                >
                  {(f.options ?? []).map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              ) : f.kind === "lines" ? (
                <textarea
                  className={`${INPUT_CLASS} min-h-16`}
                  value={values[f.name] ?? ""}
                  onChange={(e) => set(f.name, e.target.value)}
                  data-testid={id}
                />
              ) : f.kind === "money" ? (
                <input
                  className={INPUT_CLASS}
                  type="text"
                  inputMode="decimal"
                  value={values[f.name] ?? ""}
                  onChange={(e) => set(f.name, e.target.value)}
                  data-testid={id}
                />
              ) : (
                <input
                  className={INPUT_CLASS}
                  type={f.kind}
                  min={f.min}
                  max={f.max}
                  step={f.step}
                  value={values[f.name] ?? ""}
                  onChange={(e) => set(f.name, e.target.value)}
                  data-testid={id}
                />
              )}
            </Field>
            {problem ? (
              <p className="text-sm text-red-700 dark:text-red-300" data-testid={`${id}-problem`}>
                {problem}
              </p>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
