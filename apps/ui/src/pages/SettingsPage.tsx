import { shownHumanName } from "@forerunner/runtime/daemon/human-name";
import { type FormEvent, useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import { type CommandResultJson, describeError, type SettingView } from "../api/client.ts";
import { CommandResult } from "../components/ChangeCardDialog.tsx";
import { Dialog } from "../components/Dialog.tsx";
import {
  Badge,
  Button,
  buttonClassName,
  EmptyState,
  ErrorBanner,
  Field,
  INPUT_CLASS,
  Loading,
  Money,
} from "../components/ui.tsx";
import {
  chfInputProblem,
  chfToMicro,
  floorToCents,
  formatAmount,
  type MoneyLike,
} from "../lib/money.ts";
import { formatDuration } from "../lib/time.ts";
import { useAsync } from "../lib/use-async.ts";
import { useScrollToHash } from "../lib/use-hash-scroll.ts";
import { HotkeySettings } from "../shell/HotkeySettings.tsx";
import { refreshIdentity, useClient, useUiState, useUiStore } from "../store/context.tsx";
import type { ThemePreference, UiState } from "../store/store.ts";
import { AgentNameSection } from "./AgentNameSection.tsx";
import { AbilityTable } from "./BillingOrderSection.tsx";
import { CredentialPolicySection } from "./CredentialPolicySection.tsx";
import { DesktopAllowlistSection } from "./DesktopAllowlistSection.tsx";
import { DevicesSection } from "./DevicesSection.tsx";
import { ModelSettingsSection } from "./ModelSettingsSection.tsx";
import { PlanAllowanceSection } from "./PlanAllowanceSection.tsx";
import { SandboxSettingsCard } from "./SandboxSettingsCard.tsx";
import {
  AUTONOMY_OPTIONS,
  describeSetting,
  type FieldSpec,
  FieldsInput,
  leafOf,
  settingLabel,
  structuredCommand,
} from "./SettingsFields.tsx";
import { SourcesSection } from "./SourcesSection.tsx";
import { VoiceSettingsCard } from "./VoiceSettingsCard.tsx";
import { WebAccessInput } from "./WebAccessInput.tsx";

type Scope = SettingView["scope"];
const SCOPES: readonly Scope[] = ["global", "human", "agent", "project"];
const SCOPE_LABELS: Record<Scope, string> = {
  global: "Global",
  human: "Per human",
  agent: "Per agent",
  project: "Per project",
};

export function groupByScope(settings: SettingView[]): Record<Scope, SettingView[]> {
  const groups: Record<Scope, SettingView[]> = { global: [], human: [], agent: [], project: [] };
  for (const s of settings) groups[s.scope].push(s);
  return groups;
}

/** A setting's scope as the person reads it: "you", the agent's or the project's name (U-074). */
export function scopeName(
  s: Pick<SettingView, "scope" | "scopeId">,
  names: Pick<UiState, "me" | "agents" | "projects">,
): string {
  if (!s.scopeId || s.scope === "global") return s.scope === "global" ? "everyone" : s.scope;
  if (s.scope === "human") return s.scopeId === names.me?.id ? "you" : "another person";
  if (s.scope === "agent") return names.agents.find((a) => a.id === s.scopeId)?.name ?? "an agent";
  return names.projects.find((p) => p.id === s.scopeId)?.name ?? "a project";
}

export function isMoney(value: unknown): value is MoneyLike {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as MoneyLike).usdMicro === "number" &&
    typeof (value as MoneyLike).chfMicro === "number"
  );
}

function renderValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "string") return value;
  if (isMoney(value)) return `CHF ${formatAmount(value.chfMicro)}`;
  return JSON.stringify(value);
}

/** Keys `settings.set` accepts (mirror of `SETTING_SPECS` in `@forerunner/commands`). */
export const SETTING_KEYS = [
  "speed_quality_offset",
  "critic_ceiling",
  "session_reserve_share",
  "small_project_mode",
  "fast_mode",
  "status_issue",
  "merge_mode",
  "push_unfinished_work",
  "start_by_itself",
  "shared_with",
  "quiet_hours",
  "notify_channel",
  "code_commands",
  "web_access",
  "voice_alerts",
  "default_autonomy",
  "language",
  "calibration",
  "model_watch",
  "handover",
  // d1109-chat-depth: the amount above which one chat answer asks first.
  "chat_ask_above",
] as const;

/**
 * Stored settings no run reads yet (U-060, validation rule 7): shown as information, with no
 * control, until something uses them. The daemon's description says so.
 */
export const INFORMATION_ONLY: readonly string[] = ["language", "session_reserve_share"];

/**
 * The speed-versus-quality slider's three positions (spec D.16): the value `settings.set`
 * writes to the project's `speed_quality_offset`, its name and what it does. The runtime reads
 * the value per run, chat or voice turn and planning session; the daemon's change card and
 * change log sentence say the same in words.
 */
export const SPEED_QUALITY_POSITIONS = [
  { value: -1, label: "speed", effect: "every mode's effort one step lower: faster and cheaper" },
  { value: 0, label: "balanced", effect: "every mode at its default effort" },
  {
    value: 1,
    label: "quality",
    effect: "every mode's effort one step higher: slower, more thorough",
  },
] as const;
export type SpeedQualityPosition = (typeof SPEED_QUALITY_POSITIONS)[number];

/** The position of a slider value; anything but -1 or +1 (unset included) is balanced, as the runtime reads it. */
export function speedQualityPosition(value: unknown): SpeedQualityPosition {
  const v = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return (
    SPEED_QUALITY_POSITIONS.find((p) => p.value === v && p.value !== 0) ??
    SPEED_QUALITY_POSITIONS[1]
  );
}

/** "quality (+1)": the position's name with the value it writes. */
export function speedQualityLabel(value: unknown): string {
  const p = speedQualityPosition(value);
  return `${p.label} (${p.value > 0 ? "+" : ""}${p.value})`;
}

const isSlider = (key: string) =>
  (key.includes(".") ? key.split(".").pop() : key) === "speed_quality_offset";

export interface SettingCommand {
  name: "autonomy.set" | "budget.set" | "settings.set" | "model.settings.set";
  /** Parameters for the typed value, or null when the value is not valid for this setting. */
  params: (value: string) => Record<string, unknown> | null;
  /**
   * `slider`: a range over `positions` (the speed-versus-quality slider), not a typed value;
   * `fields`: labelled inputs (`fields`) for a structured value such as quiet hours (U-060).
   */
  inputType: "number" | "text" | "slider" | "fields" | "money" | "sites";
  /** The labelled inputs of a `fields` setting; the dialog keeps their values as JSON. */
  fields?: readonly FieldSpec[];
  /** The named stops of a slider, lowest first. */
  positions?: readonly SpeedQualityPosition[];
  /** How the chosen value reads in words (the change log's words used); the raw value otherwise. */
  display?: (value: string) => string;
  /** A fixed set of values: the dialog shows a select instead of a free input. */
  options?: readonly { value: string; label: string }[];
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  /** The current value as the input shows it. */
  initial: (current: unknown) => string;
  /**
   * Money fields (design §6, later #43): what 0 means where it is taken ("0 means no budget:
   * only the monthly cap limits it."), or why it is refused where it is not.
   */
  zero?: { allowed: true; means: string } | { allowed: false; refused: string };
}

/** A project's budget: 0 is none (the caps hook reads 0 as no project cap). */
export const PROJECT_BUDGET_ZERO = {
  allowed: true,
  means: "0 means no budget: only the monthly cap limits it.",
} as const;
/** d1109-chat-depth: 0 is taken for the amount above which chat asks first. */
export const CHAT_ASK_ABOVE_ZERO = {
  allowed: true,
  means: "0 means chat asks before every longer answer.",
} as const;
/** The monthly cap stays positive: it is the limit enforced in code (U-074 owner question). */
export const MONTHLY_CAP_ZERO = {
  allowed: false,
  refused:
    "The monthly cap must be more than CHF 0.00: it is the limit that stops all spending, so it cannot be turned off. Enter the most you want to spend in a month.",
} as const;

const asInt = (value: string): number | null => {
  const n = Number(value);
  return Number.isInteger(n) ? n : null;
};
/**
 * An amount in CHF as typed (design §6): any amount with a point or a comma ("12.30",
 * "150.40", "1,50", "CHF 5"), never only steps of 0.50 or whole francs, which the number
 * input's `step` enforced (walk lifecycle: the default cap it showed, 150.40, was refused).
 */
export const asChf = (value: string): number | null => {
  const micro = chfToMicro(value);
  return micro === null || micro <= 0 ? null : micro / 1_000_000;
};

/**
 * Why a typed amount cannot be sent, in words; null when it can. `zero` says what 0 means for
 * this field: taken (a project's budget: no budget) or refused with why (the monthly cap).
 */
export function moneyProblem(value: string, zero?: SettingCommand["zero"]): string | null {
  if (!value.trim()) return null;
  // A01 (W8j-lce-budgetround): a CHF amount has at most two decimals, said as such.
  const decimals = chfInputProblem(value);
  if (decimals) return decimals;
  const micro = chfToMicro(value);
  if (micro === null)
    return value.trim().startsWith("-")
      ? "The amount must be CHF 0.00 or more."
      : "Type an amount in CHF, like 12.30 or 12,30.";
  // W15B-16: CHF with its two decimals (design §5 rule 7), never "CHF 0".
  if (micro < 0) return "The amount must be CHF 0.00 or more.";
  if (micro === 0) {
    if (zero?.allowed) return null;
    return zero && !zero.allowed ? zero.refused : "The amount must be more than CHF 0.00.";
  }
  return null;
}
const parseLoose = (value: string): unknown => {
  const t = value.trim();
  if (t === "true") return true;
  if (t === "false") return false;
  if (t !== "" && Number.isFinite(Number(t))) return Number(t);
  // Object settings (the monthly jobs' `calibration` and `handover`) are edited as the JSON
  // `initialPlain` shows; text that does not parse stays text and the schema answers.
  if (t.startsWith("{") || t.startsWith("[")) {
    try {
      return JSON.parse(t) as unknown;
    } catch {
      return t;
    }
  }
  return t;
};
const initialPlain = (current: unknown) =>
  isMoney(current)
    ? formatAmount(current.chfMicro).replace(/'/g, "")
    : current === null || current === undefined
      ? ""
      : typeof current === "string"
        ? current
        : JSON.stringify(current);

/**
 * The command behind a setting row (spec Q.1: nothing is UI-only). Autonomy and budgets have
 * their own commands; the keys of `SETTING_SPECS` go through `settings.set`; anything else is
 * read-only here (and in chat).
 */
export function commandForSetting(s: SettingView): SettingCommand | null {
  const key = s.key;
  const leaf = leafOf(key);
  if (INFORMATION_ONLY.includes(leaf)) return null;
  const projectParam = s.scope === "project" && s.scopeId ? { project: s.scopeId } : {};
  if (key === "project.autonomy" || key === "autonomy.level") {
    // By name, as the default autonomy (design §2, §6: one named autonomy control).
    return {
      name: "autonomy.set",
      inputType: "text",
      options: AUTONOMY_OPTIONS,
      initial: (current) => (typeof current === "number" ? String(current) : "2"),
      params: (v) => {
        const level = asInt(v);
        return level === null || level < 0 || level > 4 ? null : { level, ...projectParam };
      },
    };
  }
  if (key === "human.chat_ask_above") {
    // d1109-chat-depth: any amount in CHF with a point or a comma; 0 is taken (chat asks before
    // every longer answer). A lower amount acts at once, a higher one is read back (settings.set).
    return {
      name: "settings.set",
      inputType: "money",
      unit: "CHF",
      zero: CHAT_ASK_ABOVE_ZERO,
      // A01 (ADR 0008): a stored amount in whole centimes toward zero (before: `toFixed(2)`).
      initial: (current) =>
        typeof current === "number"
          ? (floorToCents(Math.round(Math.max(0, current) * 1_000_000)) / 1_000_000).toFixed(2)
          : "0.10",
      params: (v) => {
        const micro = v.trim() ? chfToMicro(v) : null;
        if (micro === null || micro < 0) return null;
        return { key: "chat_ask_above", value: micro / 1_000_000 };
      },
    };
  }
  if (key === "project.budget") {
    return {
      name: "budget.set",
      inputType: "money",
      unit: "CHF",
      zero: PROJECT_BUDGET_ZERO,
      initial: initialPlain,
      params: (v) => {
        // later #43: 0 is taken here, as no budget.
        const micro = v.trim() ? chfToMicro(v) : null;
        if (micro === null || micro < 0) return null;
        return { scope: "project", amountChf: micro / 1_000_000, ...projectParam };
      },
      display: (v) => (chfToMicro(v) === 0 ? "no budget" : v),
    };
  }
  if (key === "human.monthly_cap" || key === "budget.monthly_cap_chf") {
    return {
      name: "budget.set",
      inputType: "money",
      unit: "CHF",
      zero: MONTHLY_CAP_ZERO,
      initial: initialPlain,
      params: (v) => {
        const amountChf = asChf(v);
        return amountChf === null ? null : { scope: "month", amountChf };
      },
    };
  }
  if (leaf === "speed_quality_offset") {
    // The slider (spec D.16): three stops, -1 speed, 0 balanced, +1 quality.
    return {
      name: "settings.set",
      inputType: "slider",
      min: -1,
      max: 1,
      step: 1,
      positions: SPEED_QUALITY_POSITIONS,
      initial: (current) => String(speedQualityPosition(current).value),
      display: speedQualityLabel,
      params: (v) => {
        const value = asInt(v);
        return value === null || value < -1 || value > 1
          ? null
          : { key: leaf, value, ...projectParam };
      },
    };
  }
  // Quiet hours, the notification channel, the model watch, the monthly jobs, the highest
  // model, the per-session cap... (U-060): each with its own control and plain labels.
  const structured = structuredCommand(s);
  if (structured) return structured;
  if ((SETTING_KEYS as readonly string[]).includes(leaf)) {
    return {
      name: "settings.set",
      inputType: leaf === "default_autonomy" ? "number" : "text",
      ...(leaf === "default_autonomy" ? { min: 0, max: 4, step: 1 } : {}),
      initial: initialPlain,
      params: (v) =>
        v.trim() === "" ? null : { key: leaf, value: parseLoose(v), ...projectParam },
    };
  }
  return null;
}

/**
 * A setting with named stops (the speed-versus-quality slider, spec D.16): a range input over
 * the stops, the stop names under it (each one picks its stop), and what the chosen stop does.
 */
function SliderInput({
  command,
  current,
  value,
  onChange,
}: {
  command: SettingCommand;
  current: unknown;
  value: string;
  onChange: (value: string) => void;
}) {
  const positions = command.positions ?? [];
  const chosen = speedQualityPosition(value);
  return (
    <div className="space-y-1" data-testid="setting-slider">
      <Field label="Speed or quality" hint={`Current: ${speedQualityLabel(current)}`}>
        <input
          className="w-full accent-blue-600"
          type="range"
          min={command.min}
          max={command.max}
          step={command.step}
          value={value}
          aria-valuetext={chosen.label}
          onChange={(e) => onChange(e.target.value)}
          data-testid="setting-value"
        />
      </Field>
      <div className="flex justify-between text-xs" data-testid="slider-stops">
        {positions.map((p) => (
          <button
            key={p.value}
            type="button"
            className={
              p.value === chosen.value
                ? "font-semibold text-blue-700 dark:text-blue-300"
                : "text-neutral-500 hover:underline"
            }
            aria-pressed={p.value === chosen.value}
            onClick={() => onChange(String(p.value))}
            data-testid={`slider-stop-${p.label}`}
          >
            {p.label}
          </button>
        ))}
      </div>
      <output className="block text-xs" data-testid="slider-effect">
        {chosen.label}: {chosen.effect}, from the next run, chat or voice turn and planning session.
      </output>
    </div>
  );
}

/** The change dialog every settings row uses (also the model settings section, spec D.4). */
export function SettingChangeDialog({
  setting,
  command,
  onClose,
  onChanged,
}: {
  setting: SettingView;
  command: SettingCommand;
  onClose: () => void;
  onChanged: () => void;
}) {
  const client = useClient();
  // This PC's own device row as the daemon names it on `/me` (ADR 0030): the paired device a
  // high-risk change is confirmed on. The shell's install id is not a device the daemon knows.
  const desktopDeviceId = useUiState((s) => s.me?.desktopDeviceId ?? null);
  const scopeName = useUiState((s) =>
    setting.scope === "project"
      ? (s.projects.find((p) => p.id === setting.scopeId)?.name ?? setting.scopeId)
      : null,
  );
  const [value, setValue] = useState(() => command.initial(setting.value));
  const [result, setResult] = useState<CommandResultJson | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [undoNote, setUndoNote] = useState<string | null>(null);
  const params = command.params(value);

  const run = async (action: () => Promise<CommandResultJson>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      setResult(await action());
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!params) return;
    void run(() =>
      client.executeCommands({
        commands: [{ name: command.name, params }],
        wordsUsed: `Settings: ${settingLabel(setting)} to ${command.display ? command.display(value) : value}`,
        // The change log names the channel: this screen is `ui`, chat and voice are theirs.
        source: "ui",
        ...(setting.scope === "project" && setting.scopeId ? { projectId: setting.scopeId } : {}),
      }),
    );
  };

  // w8g-journey-tail (W8f-left-43's sibling): the change whose answer (Yes or No) is on its way;
  // closing the dialog then sends nothing more for it (before, a second "no" went out for the
  // same change, and either could reach the daemon first). Cleared when the answer failed.
  const answering = useRef<string | null>(null);
  // w8i-redo-words (W8g-jt2-stale): the answer on its way, so a close before it returns reads
  // the rows again once it is answered (before, they were read at the close, before the change,
  // and never again: the row kept the old value after the Yes was applied).
  const inFlight = useRef<Promise<unknown> | null>(null);
  const answerOnce = (pendingId: string, body: Parameters<typeof client.confirmCommand>[1]) => {
    if (busy) return;
    answering.current = pendingId;
    const sent = client.confirmCommand(pendingId, body).catch((e: unknown) => {
      if (answering.current === pendingId) answering.current = null;
      throw e;
    });
    inFlight.current = sent;
    void sent.then(
      () => {
        if (inFlight.current === sent) inFlight.current = null;
      },
      () => {
        if (inFlight.current === sent) inFlight.current = null;
      },
    );
    void run(() => sent);
  };

  const confirm = (answer: "yes" | "no") => {
    if (result?.status !== "pending" || !result.pendingId) return;
    const pendingId = result.pendingId;
    if (answer === "no") {
      answerOnce(pendingId, { answer: "no" });
      return;
    }
    // A tap in the app answers a medium-risk card; a high-risk card needs this paired device
    // (the desktop app is one, ADR 0030): the daemon checks the device row, not this screen.
    // Without an id (`/me` not loaded yet, or it failed) the device answer goes without one
    // and the daemon-token route answers with its own desktop row; a daemon that has no row
    // (its `/me` names none) refuses that, and the dialog shows the refusal.
    answerOnce(
      pendingId,
      result.decision === "needs_device"
        ? { answer: "device", ...(desktopDeviceId ? { deviceId: desktopDeviceId } : {}) }
        : { answer: "tap" },
    );
  };

  // Closing the dialog (x, Escape, Cancel) while a change waits for a Yes answers it "no", so
  // no confirmation card is left waiting in the Inbox (walk lifecycle: an "approval needed"
  // card stayed after the preview was closed); one already answered is left to that answer.
  const finish = () => {
    if (result?.status === "pending" && result.pendingId && result.pendingId !== answering.current)
      void client.confirmCommand(result.pendingId, { answer: "no" }).catch(() => {});
    const sent = inFlight.current;
    if (sent) void sent.then(onChanged, () => {});
    onChanged();
    onClose();
  };

  return (
    <Dialog
      open
      onClose={finish}
      // w8-journey (W8b-left-33): the label as written, in quotes ("GitHub" is a name); before,
      // lowercased: "Change status issue on github for Team site".
      title={`Change "${settingLabel(setting)}"${scopeName ? ` for ${scopeName}` : ""}`}
      testId="setting-dialog"
    >
      <div className="space-y-3 text-sm">
        <p className="text-xs text-neutral-600 dark:text-neutral-400">
          {/* One period after the description, whether or not it ends with one (fixup-d1109-chat-depth). */}
          {setting.description.replace(/[.!?]+$/, "")}. The same change chat and voice make, with
          the same change card and the same entry in Changes.
        </p>
        {result === null ? (
          <form onSubmit={submit} className="space-y-2">
            {command.inputType === "slider" ? (
              <SliderInput
                command={command}
                current={setting.value}
                value={value}
                onChange={setValue}
              />
            ) : command.inputType === "fields" ? (
              <FieldsInput specs={command.fields ?? []} value={value} onChange={setValue} />
            ) : command.inputType === "sites" ? (
              <WebAccessInput value={value} onChange={setValue} />
            ) : (
              <Field
                label={`New value${command.unit ? ` (${command.unit})` : ""}`}
                hint={`Current: ${describeSetting(setting) ?? renderValue(setting.value)}${
                  command.zero?.allowed ? `. ${command.zero.means}` : ""
                }`}
              >
                {command.options ? (
                  <select
                    className={INPUT_CLASS}
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    data-testid="setting-value"
                  >
                    {command.options.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    className={INPUT_CLASS}
                    type={command.inputType === "money" ? "text" : command.inputType}
                    {...(command.inputType === "money"
                      ? { inputMode: "decimal" as const }
                      : { min: command.min, max: command.max, step: command.step })}
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    data-testid="setting-value"
                  />
                )}
              </Field>
            )}
            {command.inputType === "money" && moneyProblem(value, command.zero) ? (
              <p
                className="text-sm text-red-700 dark:text-red-300"
                data-testid="setting-value-problem"
              >
                {moneyProblem(value, command.zero)}
              </p>
            ) : null}
            {error ? <ErrorBanner message={error} /> : null}
            <div className="flex gap-2">
              <Button
                type="submit"
                variant="primary"
                disabled={busy || !params}
                data-testid="setting-apply"
              >
                Preview and apply
              </Button>
              <Button variant="ghost" onClick={finish}>
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <>
            <CommandResult
              result={result}
              busy={busy}
              onConfirm={confirm}
              onUndo={(changeLogId) => {
                void (async () => {
                  setBusy(true);
                  try {
                    const r = await client.undoChange(changeLogId);
                    // An undo that raises a limit comes back with its card (U-057): the
                    // dialog shows it like any change waiting for a confirmation.
                    if (r.status === "pending") setResult(r);
                    else
                      setUndoNote(
                        r.status === "done"
                          ? (r.sentence ?? "Undone.")
                          : `Not undone: ${r.reason ?? r.status}`,
                      );
                  } catch (err) {
                    setError(describeError(err));
                  } finally {
                    setBusy(false);
                  }
                })();
              }}
              onDismiss={finish}
            />
            {undoNote ? (
              <output className="block text-sm" data-testid="setting-undone">
                {undoNote}
              </output>
            ) : null}
            {error ? <ErrorBanner message={error} /> : null}
            {result.status === "done" || result.status === "partial" ? (
              <p className="text-xs text-neutral-500">
                Logged in{" "}
                <Link to="/changes" className="text-blue-700 hover:underline dark:text-blue-300">
                  Changes
                </Link>
                .
              </p>
            ) : null}
          </>
        )}
      </div>
    </Dialog>
  );
}

/** The per-project Opus fast mode rows (spec D.20, ADR 0057) the daemon lists as `project.fast_mode`. */
export const FAST_MODE_KEY = "project.fast_mode";

export function fastModeRows(settings: SettingView[]): SettingView[] {
  return settings.filter((s) => s.key === FAST_MODE_KEY && s.scope === "project" && s.scopeId);
}

/**
 * The command that flips a project's fast mode: `settings.set` with the other value prefilled,
 * so the dialog's change card (the daemon's, with the effect and the surcharge for that
 * direction) is one click away. The UI computes no price: the daemon's texts carry it.
 */
export function fastModeToggle(s: SettingView): SettingCommand | null {
  const command = commandForSetting(s);
  if (!command) return null;
  return { ...command, initial: (current) => (current === true ? "false" : "true") };
}

/**
 * Opus fast mode (spec D.20): what the flag does and costs, both ways, in the daemon's words
 * (the row's description, priced from the table in force), and per project its state with a
 * button that runs the same `settings.set` command chat and voice use.
 */
function FastModeCard({
  rows,
  onToggle,
}: {
  rows: SettingView[];
  onToggle: (setting: SettingView, command: SettingCommand) => void;
}) {
  const projects = useUiState((s) => s.projects);
  if (rows.length === 0) return null;
  const description = rows[0]?.description ?? "";
  return (
    <div
      className="rounded border border-neutral-200 p-3 dark:border-neutral-800"
      data-testid="fast-mode-card"
    >
      <h2 className="font-semibold">Opus fast mode</h2>
      <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
        For urgent work. Off by default. Only API-key runs go fast; a subscription ignores the flag
        (API only) and every ignored run is noted in the audit log.
      </p>
      <p className="mt-1 text-sm" data-testid="fast-mode-effect">
        {description}
      </p>
      <ul className="mt-2 space-y-1 text-sm">
        {rows.map((s) => {
          const on = s.value === true;
          const name = projects.find((p) => p.id === s.scopeId)?.name ?? s.scopeId;
          const command = fastModeToggle(s);
          return (
            <li
              key={s.scopeId}
              className="flex flex-wrap items-center gap-2"
              data-testid="fast-mode-row"
              data-project={s.scopeId ?? ""}
            >
              <span className="font-medium">{name}</span>
              <Badge tone={on ? "warn" : "neutral"} testId="fast-mode-state">
                {on ? "on: Opus runs at the fast-mode rate" : "off: standard speed and rate"}
              </Badge>
              {command ? (
                <Button
                  variant="ghost"
                  onClick={() => onToggle(s, command)}
                  data-testid="fast-mode-toggle"
                >
                  {on ? "Turn off" : "Turn on"}
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * What Settings opens on (design §6, Basics), in this order after the names and the accounts:
 * budget per session (one row per project), the monthly cap, the default autonomy by name and
 * quiet hours; Docker's card closes Basics. Every other row is under Advanced.
 */
export const BASIC_SETTING_KEYS = [
  "project.session_cap",
  "human.monthly_cap",
  // d1109-chat-depth: beside the monthly cap (design §6: the money fields are in Basics).
  "human.chat_ask_above",
  "human.default_autonomy",
  "human.quiet_hours",
] as const;

export function isBasicSetting(s: Pick<SettingView, "key">): boolean {
  return (BASIC_SETTING_KEYS as readonly string[]).includes(s.key);
}

/** The Basics rows in the design's order (each project's budget per session first). */
export function basicSettings(settings: SettingView[]): SettingView[] {
  return BASIC_SETTING_KEYS.flatMap((key) => settings.filter((s) => s.key === key));
}

/**
 * The rows Settings lists: the ones a command changes (validation rule 7: a row that changes
 * nothing is removed). "Language … the stored choice changes nothing yet", "Review reserve …
 * sessions keep 20% whatever is stored here", the model provider and the registry directory
 * were read-only rows beside the monthly cap.
 */
export function changeableSettings(settings: SettingView[]): SettingView[] {
  return settings.filter((s) => commandForSetting(s) !== null);
}

/** One line under a Basics row: what the setting does (design §3: an explanation per action). */
const BASIC_EXPLAIN: Partial<Record<string, string>> = {
  "human.monthly_cap":
    "The most all your projects together may spend in a month; no model call goes past it.",
  "human.default_autonomy":
    "New projects start at this level; each project's own level is under Advanced.",
};

/** A setting's value as a row shows it: money in CHF, the slider's stop, else in words. */
function SettingValue({ setting }: { setting: SettingView }) {
  // later #43: a project's budget of 0 reads "no budget", never "CHF 0.00".
  const words = describeSetting(setting);
  if (isMoney(setting.value)) return <>{words || <Money value={setting.value} />}</>;
  if (isSlider(setting.key)) return <>{speedQualityLabel(setting.value)}</>;
  return <>{describeSetting(setting) ?? renderValue(setting.value)}</>;
}

/**
 * One Basics row: its name (and the project's, for a project's row), the value in words, Change
 * (the same command and change card as every other route) and one line saying what it does.
 */
function BasicSettingRow({
  setting,
  names,
  onChange,
}: {
  setting: SettingView;
  names: Pick<UiState, "me" | "agents" | "projects">;
  onChange: (setting: SettingView, command: SettingCommand) => void;
}) {
  const command = commandForSetting(setting);
  const explain = BASIC_EXPLAIN[setting.key] ?? setting.description;
  return (
    <li
      className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2"
      data-testid="setting-row"
      data-scope={setting.scope}
      data-key={setting.key}
    >
      <span className="font-medium" data-testid="setting-label">
        {settingLabel(setting)}
      </span>
      {setting.scope === "project" ? (
        <Badge testId="setting-scope">{scopeName(setting, names)}</Badge>
      ) : null}
      <span className="text-sm" data-testid="setting-value-cell">
        <SettingValue setting={setting} />
      </span>
      {command ? (
        <Button
          variant="ghost"
          onClick={() => onChange(setting, command)}
          data-testid="setting-change"
        >
          Change
        </Button>
      ) : null}
      <p
        className="w-full text-xs text-neutral-600 dark:text-neutral-400"
        data-testid="setting-explain"
      >
        {explain}
      </p>
    </li>
  );
}

/**
 * Settings → Basics → Your name: the name Forerunner calls you, saved through the setup
 * assistant's own route (`POST /setup/profile`, which writes the human row), then `/me` read
 * again so every place that names you follows.
 */
function YourNameSection() {
  const client = useClient();
  const store = useUiStore();
  // The placeholder the daemon gives a person it knows no name for is not a name (U-077).
  const current = useUiState((s) => shownHumanName(s.me?.name));
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const value = draft ?? current;
  const unchanged = value.trim() === "" || value.trim() === current;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || unchanged) return;
    const name = value.trim();
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      await client.setupProfile({ name });
      setSaved(`Saved. Forerunner calls you ${name}.`);
      await refreshIdentity(client, store).catch(() => {});
      setDraft(null);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="rounded border border-neutral-200 p-3 dark:border-neutral-800"
      data-testid="your-name-section"
    >
      <h3 className="font-semibold">Your name</h3>
      <form onSubmit={(e) => void save(e)} className="mt-2 space-y-2">
        <Field label="Name" hint="How your agent and the app address you.">
          <input
            className={INPUT_CLASS}
            value={value}
            maxLength={80}
            onChange={(e) => {
              setDraft(e.target.value);
              setSaved(null);
            }}
            data-testid="your-name-input"
          />
        </Field>
        {error ? <ErrorBanner message={error} testId="your-name-error" /> : null}
        {saved ? (
          <output className="block text-sm" data-testid="your-name-saved">
            {saved}
          </output>
        ) : null}
        <Button
          type="submit"
          variant="primary"
          disabled={busy || unchanged}
          data-testid="your-name-save"
        >
          {busy ? "Saving…" : "Save"}
        </Button>
      </form>
    </div>
  );
}

/** "API key", "subscription" or both: the Claude credentials the setup assistant stored. */
function claudeHow(c: { anthropicApiKey: boolean; subscription: boolean } | undefined): string {
  if (!c) return "";
  if (c.anthropicApiKey && c.subscription) return " (API key and subscription)";
  if (c.anthropicApiKey) return " (API key)";
  if (c.subscription) return " (subscription)";
  return "";
}

/**
 * Settings → Basics → Accounts and keys (design §6: Claude, GitHub): whether Claude is connected
 * now (`/me.provider`, which the header's no-key bar reads) and with which credential, whether a
 * GitHub token is stored (`GET /setup`), and the setup assistant that adds or replaces them.
 */
function AccountsSection() {
  const client = useClient();
  const provider = useUiState((s) => s.me?.provider);
  const setup = useAsync((signal) => client.setupStatus(signal), [client]);
  // U-078: a key or sign-in Anthropic refused is no connection (Settings' order says Refused).
  const order = useAsync((signal) => client.billingOrder(signal).catch(() => null), [client]);
  const refused = (order.data?.sources ?? []).filter((s) => s.blocked === "refused");
  const refusedKinds = new Set<string>(refused.map((s) => s.kind));
  const stored = setup.data?.credentials;
  // What still connects: the stored credentials less the refused ones.
  const creds = stored
    ? {
        ...stored,
        anthropicApiKey: stored.anthropicApiKey && !refusedKinds.has("api_key"),
        subscription: stored.subscription && !refusedKinds.has("subscription"),
      }
    : undefined;
  // A daemon that does not name its provider (an older one): the stored credentials say it.
  const claude =
    provider === undefined
      ? creds
        ? creds.anthropicApiKey || creds.subscription
        : null
      : provider !== null &&
        (!creds || creds.anthropicApiKey || creds.subscription || !refused.length);
  return (
    <div
      // w8f-chat-tail (W8e-left-76): chat's "Open Settings" under "Fixing the tasks needs Claude"
      // lands here (`/settings#accounts`), where Claude is connected.
      id="accounts"
      className="scroll-mt-4 rounded border border-neutral-200 p-3 dark:border-neutral-800"
      data-testid="settings-accounts"
    >
      <h3 className="font-semibold">Accounts and keys</h3>
      <ul className="mt-1 space-y-1 text-sm">
        {claude === null ? null : (
          <li data-testid="account-claude" className="flex flex-wrap items-center gap-2">
            <span>Claude: {claude ? `connected${claudeHow(creds)}` : "not connected"}</span>
            {claude || refused.length ? null : (
              <Link to="/setup" className={buttonClassName("primary")}>
                Connect Claude
              </Link>
            )}
          </li>
        )}
        {refused.map((s) => (
          <li
            key={s.id}
            data-testid="account-claude-refused"
            className="flex flex-wrap items-center gap-2 text-amber-800 dark:text-amber-200"
          >
            <span>
              {s.kind === "subscription"
                ? "Anthropic refused your Claude sign-in."
                : "Anthropic refused your API key."}
            </span>
            <Link to="/setup" className={buttonClassName("primary")}>
              {s.kind === "subscription" ? "Save a new sign-in" : "Save a new key"}
            </Link>
          </li>
        ))}
        {creds ? (
          <li data-testid="account-github">
            GitHub: {creds.github ? "connected" : "not connected"}
          </li>
        ) : null}
      </ul>
      <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
        The setup assistant checks a pasted key at once and keeps it in this computer's credential
        store.
      </p>
      <Link to="/setup" className={`${buttonClassName("secondary")} mt-2`}>
        Open the setup assistant
      </Link>
    </div>
  );
}

/** What Advanced holds, named on its summary so a pointer like "Settings → Voice" is found. */
const ADVANCED_CONTENTS =
  "models, what each Claude credential can do here, the subscription allowance, voice, devices, sources, email, desktop control, fast mode, appearance, shortcuts, the background service and every other setting";

/**
 * Settings (design §6; spec K.7, Q.1, R.2). It opens on **Basics**: your name and your agent's,
 * Claude and GitHub, budget per session, the monthly cap, the default autonomy by name, quiet
 * hours and Docker. Everything else (models, credential order, voice, devices, sources, the
 * background service, the desktop allowlist, fast mode, the other settings) is under
 * **Advanced**, collapsed. Every row runs the command chat and voice use, with the same change
 * card and Changes entry; rows that change nothing are not listed.
 */
export function SettingsPage() {
  const client = useClient();
  const store = useUiStore();
  const { theme, connection, config, me, agents, projects } = useUiState((s) => s);
  const settings = useAsync((signal) => client.settings(undefined, signal), [client]);
  const shown = changeableSettings(settings.data ?? []);
  const basics = basicSettings(shown);
  const groups = groupByScope(shown.filter((s) => !isBasicSetting(s)));
  const names = { me, agents, projects };
  const advancedRef = useRef<HTMLDetailsElement>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const { hash } = useLocation();
  // A link to a section under Advanced opens it before the page scrolls there.
  useLayoutEffect(() => {
    if (!hash || hash.length < 2) return;
    const el = document.getElementById(decodeURIComponent(hash.slice(1)));
    if (el && advancedRef.current?.contains(el)) {
      advancedRef.current.open = true;
      setAdvancedOpen(true);
    }
  }, [hash]);
  // "Set up Docker" (`/settings#sandbox`) and other in-app links land on their section, once
  // the rows are there (P7-12: scrolled before they loaded, the page stayed at its top).
  useScrollToHash(!settings.loading);
  const [editing, setEditing] = useState<{ setting: SettingView; command: SettingCommand } | null>(
    null,
  );
  const edit = (setting: SettingView, command: SettingCommand) => setEditing({ setting, command });

  return (
    <section aria-labelledby="settings-title" className="space-y-5">
      <h1 id="settings-title" className="text-xl font-semibold">
        Settings
      </h1>

      <section
        aria-labelledby="settings-basics-title"
        className="space-y-4"
        data-testid="settings-basics"
      >
        <h2 id="settings-basics-title" className="text-lg font-semibold">
          Basics
        </h2>
        <YourNameSection />
        <AgentNameSection />
        <AccountsSection />
        {/* d1109-cred-screens CS-1: the one place for which Claude does the work. */}
        <CredentialPolicySection />
        <div
          className="rounded border border-neutral-200 p-3 dark:border-neutral-800"
          data-testid="basic-settings"
        >
          <h3 className="font-semibold">Money, autonomy and quiet hours</h3>
          {settings.loading && !settings.data ? <Loading what="settings" /> : null}
          {settings.error ? (
            <ErrorBanner message={settings.error} onRetry={settings.reload} />
          ) : null}
          <ul className="divide-y divide-neutral-100 dark:divide-neutral-800">
            {basics.map((s) => (
              <BasicSettingRow
                key={`${s.scope}:${s.scopeId ?? ""}:${s.key}`}
                setting={s}
                names={names}
                onChange={edit}
              />
            ))}
          </ul>
        </div>
        <SandboxSettingsCard />
      </section>

      <details
        ref={advancedRef}
        open={advancedOpen}
        onToggle={(e) => setAdvancedOpen(e.currentTarget.open)}
        className="rounded border border-neutral-200 dark:border-neutral-800"
        data-testid="settings-advanced"
      >
        <summary className="cursor-pointer select-none p-3" data-testid="settings-advanced-summary">
          <span className="text-lg font-semibold">Advanced</span>
          <span className="ml-2 text-sm text-neutral-600 dark:text-neutral-400">
            {ADVANCED_CONTENTS}
          </span>
        </summary>
        <div className="space-y-5 p-3 pt-0">
          <PlanAllowanceSection />

          {/* CS-2: what each credential can do here; the choice itself is under Basics. */}
          <div
            className="rounded border border-neutral-200 p-3 dark:border-neutral-800"
            data-testid="credential-abilities"
          >
            <AbilityTable />
          </div>

          <div className="rounded border border-neutral-200 p-3 dark:border-neutral-800">
            <h2 className="font-semibold">Appearance</h2>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
              <span>Dark mode</span>
              <select
                aria-label="Theme"
                data-testid="theme-select"
                value={theme}
                onChange={(e) =>
                  store.dispatch({ type: "theme", theme: e.target.value as ThemePreference })
                }
                className="rounded border border-neutral-300 bg-white px-2 py-1 dark:border-neutral-700 dark:bg-neutral-900"
              >
                <option value="system">Follow the system</option>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
              <Badge>scope: this device</Badge>
            </div>
          </div>

          <HotkeySettings />

          <div
            className="rounded border border-neutral-200 p-3 dark:border-neutral-800"
            data-testid="daemon-status"
          >
            <h2 className="font-semibold">Daemon connection</h2>
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-neutral-500">Status</dt>
              <dd>
                <Badge
                  tone={
                    connection.status === "connected"
                      ? "good"
                      : connection.status === "connecting"
                        ? "warn"
                        : "bad"
                  }
                >
                  {connection.status}
                </Badge>{" "}
                {connection.error ? (
                  <span className="text-red-700 dark:text-red-300">{connection.error}</span>
                ) : null}
              </dd>
              <dt className="text-neutral-500">URL</dt>
              <dd>
                <code>{config.baseUrl}</code> <Badge>from {config.source}</Badge>
              </dd>
              <dt className="text-neutral-500">Token</dt>
              <dd>{config.token ? "present (never shown)" : "none"}</dd>
              <dt className="text-neutral-500">Realtime</dt>
              <dd>{connection.streamMode}</dd>
              {connection.health ? (
                <>
                  <dt className="text-neutral-500">Daemon</dt>
                  <dd>
                    v{connection.health.version} · {connection.health.profile} ·{" "}
                    {connection.health.platform} · up {formatDuration(connection.health.uptimeMs)} ·{" "}
                    <Link
                      to="/updates"
                      className="text-blue-700 hover:underline dark:text-blue-300"
                    >
                      updates
                    </Link>
                  </dd>
                  <dt className="text-neutral-500">State</dt>
                  <dd>
                    <code>{connection.health.stateUrl}</code>
                  </dd>
                  <dt className="text-neutral-500">Vault</dt>
                  <dd>{connection.health.vaultBackend}</dd>
                  <dt className="text-neutral-500">Sessions</dt>
                  <dd>
                    {connection.health.activeSessions} active
                    {connection.health.killActive ? " · kill switch active" : ""}
                  </dd>
                  <dt className="text-neutral-500">Sandbox</dt>
                  <dd data-testid="sandbox-health">
                    <Badge tone={connection.health.sandbox.available ? "good" : "warn"}>
                      {connection.health.sandbox.kind}
                      {connection.health.sandbox.available
                        ? ` via ${connection.health.sandbox.engine}`
                        : " stand-in"}
                    </Badge>{" "}
                    {connection.health.sandbox.reason}
                  </dd>
                  <dt className="text-neutral-500">Extensions</dt>
                  <dd data-testid="extensions-health">
                    {connection.health.extensions.enabled} enabled
                    {connection.health.extensions.pending > 0
                      ? ` · ${connection.health.extensions.pending} waiting for your approval`
                      : ""}{" "}
                    <Link
                      to="/extensions"
                      className="text-blue-700 hover:underline dark:text-blue-300"
                    >
                      open
                    </Link>
                  </dd>
                </>
              ) : null}
              {config.platform ? (
                <>
                  <dt className="text-neutral-500">Shell</dt>
                  <dd>
                    {config.platform}
                    {config.shellVersion ? ` · ${config.shellVersion}` : ""}
                  </dd>
                </>
              ) : null}
              {me ? (
                <>
                  <dt className="text-neutral-500">This PC</dt>
                  <dd data-testid="desktop-device">
                    {me.desktopDeviceId ? (
                      <>
                        paired device <code>{me.desktopDeviceId}</code>: confirms high-risk changes
                        here
                      </>
                    ) : (
                      "no device row registered by the daemon: high-risk changes cannot be confirmed on this PC (confirm on the phone with biometric)"
                    )}
                  </dd>
                </>
              ) : null}
            </dl>
          </div>

          <DevicesSection />

          <SourcesSection />

          <FastModeCard rows={fastModeRows(settings.data ?? [])} onToggle={edit} />
          <ModelSettingsSection />

          <VoiceSettingsCard />

          <DesktopAllowlistSection />

          <div
            className="rounded border border-neutral-200 p-3 dark:border-neutral-800"
            data-testid="capabilities-section"
          >
            <h2 className="font-semibold">Capabilities</h2>
            <ul className="mt-2 space-y-1 text-sm">
              <li>
                <Link
                  to="/settings/capabilities/email"
                  className="font-medium text-blue-700 hover:underline dark:text-blue-300"
                  data-testid="capability-email"
                >
                  Email
                </Link>
                <span className="text-neutral-600 dark:text-neutral-400">
                  {" "}
                  — a mailbox and a sending mode per agent, the limits that stay on, pause, the
                  command audit.
                </span>
              </li>
              <li className="text-neutral-600 dark:text-neutral-400">
                The browser and desktop control are switched on in{" "}
                <Link to="/extensions" className="text-blue-700 hover:underline dark:text-blue-300">
                  Extensions
                </Link>
                .
              </li>
            </ul>
          </div>

          {/* The Overview's "Merging: ... · Change" lands here (merge-in-app). */}
          <div id="other-settings">
            <div className="flex flex-wrap items-baseline gap-3">
              <h2 className="font-semibold">Other settings</h2>
              <span className="text-xs text-neutral-500" data-testid="edit-hint">
                Change a value here or by asking in chat or voice: every route runs the same
                command, shows the same change card and writes the same entry in{" "}
                <Link to="/changes" className="text-blue-700 hover:underline dark:text-blue-300">
                  Changes
                </Link>
                .
              </span>
            </div>
            {settings.data && settings.data.length === 0 ? (
              <EmptyState>The daemon reports no settings.</EmptyState>
            ) : null}
            {SCOPES.map((scope) =>
              groups[scope].length === 0 ? null : (
                <div key={scope} className="mt-3" data-testid={`scope-group-${scope}`}>
                  <h3 className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">
                    {SCOPE_LABELS[scope]}
                  </h3>
                  <table className="mt-1 w-full text-sm">
                    <thead className="text-left text-xs text-neutral-500">
                      <tr>
                        <th className="py-1 pr-2">Scope</th>
                        <th className="py-1 pr-2">Setting</th>
                        <th className="py-1 pr-2">Value</th>
                        <th className="py-1 pr-2">Description</th>
                        <th className="py-1" />
                      </tr>
                    </thead>
                    <tbody>
                      {groups[scope].map((s) => {
                        const command = commandForSetting(s);
                        return (
                          <tr
                            key={`${s.scope}:${s.scopeId ?? ""}:${s.key}`}
                            className="border-t border-neutral-100 dark:border-neutral-800"
                            data-testid="setting-row"
                            data-scope={s.scope}
                            data-key={s.key}
                          >
                            <td className="py-1 pr-2">
                              <Badge testId="setting-scope">{scopeName(s, names)}</Badge>
                            </td>
                            <td className="py-1 pr-2 font-medium" data-testid="setting-label">
                              {settingLabel(s)}
                            </td>
                            <td className="py-1 pr-2 text-xs" data-testid="setting-value-cell">
                              <SettingValue setting={s} />
                            </td>
                            <td className="py-1 pr-2 text-neutral-600 dark:text-neutral-400">
                              {s.description}
                            </td>
                            <td className="py-1 text-right">
                              {command ? (
                                <Button
                                  variant="ghost"
                                  onClick={() => edit(s, command)}
                                  data-testid="setting-change"
                                >
                                  Change
                                </Button>
                              ) : null}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ),
            )}
          </div>
        </div>
      </details>
      {editing ? (
        <SettingChangeDialog
          setting={editing.setting}
          command={editing.command}
          onClose={() => setEditing(null)}
          onChanged={settings.reload}
        />
      ) : null}
    </section>
  );
}
