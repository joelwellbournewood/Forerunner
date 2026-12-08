/**
 * The settings screen's model section (spec D.4, ADR 0072): every agent mode and every
 * runnable specialist with the model, effort, max tokens, speed mode and timeout in force, the
 * default each falls back to (the effort table or the registry file) and where the value comes
 * from; temperature only when the provider in use accepts one. Pure: the route hands it rows.
 */

import {
  helpersMeasured,
  helpersSettingWords,
  helpersSwitch,
  helpersSwitchedOn,
} from "../helpers/words.ts";
import {
  DEFAULT_CEILING,
  type LadderRung,
  MODE_DEFAULTS,
  type Mode,
  type ModeDefault,
  specialistMode,
} from "../models/ladder.ts";
import {
  AGENT_SETTING_MODES,
  modeOverride,
  parseAgentModelConfig,
  type ResolvedRunSettings,
  type RunSettingField,
  resolveRunSettings,
  specialistOverride,
} from "../models/run-settings.ts";
import { DEFAULT_PROVIDER_CAPABILITIES, type ProviderCapabilities } from "../provider/types.ts";
import { needsWeb } from "../registry/alternates.ts";
import { fileTheWordsWrite, writesNoFile, writesNoFileLine } from "../registry/tools.ts";
import type { SpecialistDef } from "../registry/types.ts";
import type {
  CredentialRunsOn,
  CredentialTableView,
  ModelSettingsView,
  ModelSettingValueView,
  RunSettingsView,
} from "./api-types.ts";

export interface ModelSettingsViewInput {
  provider: { name: string; capabilities: ProviderCapabilities } | null;
  ladder: LadderRung[];
  modeDefaults: Record<Mode, ModeDefault>;
  /** The human's principal agent: its own modes and the specialist overrides it holds. */
  principal: { id: string; name: string; kind: string; model_config: unknown };
  /** Further agents of the human (the critic), shown read-only. */
  others: { id: string; name: string; kind: string }[];
  specialists: (Pick<
    SpecialistDef,
    | "name"
    | "description"
    | "default_tier"
    | "max_effort"
    | "max_tokens"
    | "speed_mode"
    | "timeout_minutes"
    | "temperature"
  > &
    /** The registry's tool names: an entry naming a web tool may lack the web here (ADR 0107). */
    Partial<Pick<SpecialistDef, "allowed_tools">>)[];
  /**
   * Whether a specialist can read the web on this install (`RuntimeApp.webAccess`, ADR 0107).
   * False: an entry that works from the web carries `NO_WEB_LIMITATION`. Absent: no limitation.
   */
  webAccess?: boolean;
  /**
   * Where a task of each specialist runs here and why (U-078, `RuntimeApp.chooser.forTask`), by
   * the specialist's name. Absent: no `runsOn`.
   */
  runsOn?: ReadonlyMap<string, CredentialRunsOn | null>;
  /**
   * l4-selftasks-carried (L4-other-1 D-5): the words New task or Edit typed (the outcome, then the
   * criteria), so the line of a specialist that writes no file names a file they ask for.
   */
  words?: readonly string[];
  /**
   * helpers-visible (HL-13): whether this install offers helpers (`ComposeOptions.helpers`, the
   * registry's helper prompt): each specialist's row then says its helpers and their switch.
   */
  helpersOffered?: boolean;
  /** Settings' "What each can do here" (`RuntimeApp.chooser.table`). */
  credentials?: CredentialTableView | null;
}

/**
 * What a specialist that works from the web (its entry names `cc:WebFetch` or `cc:WebSearch`)
 * cannot do on an install without web access (ADR 0107): the plan card shows it beside such a
 * task, New task beside the choice. The task still runs, from the project's files.
 */
export const NO_WEB_LIMITATION = "Cannot read the web on this computer";

const minutes = (ms: number) => Math.round((ms / 60_000) * 100) / 100;

/**
 * Where the highest model of a row comes from (U-059, spec D.3): the specialists, their
 * retries, planning and the critic run under the project's highest model (`critic_ceiling`,
 * opus unless a project sets it); a chat turn is no project's work and stays under opus.
 */
export const PROJECT_CEILING_NOTE = `Runs at most ${DEFAULT_CEILING} unless a project raises its highest model (Settings, per project: Highest model).`;
export const CHAT_CEILING_NOTE = `Chat runs at most ${DEFAULT_CEILING}; no setting raises it.`;
/** Chat turns and planning go at standard speed: neither has a fast-mode price (ADR 0072). */
export const STANDARD_SPEED_MODES: readonly string[] = ["text_chat", "chat_thorough", "planning"];

function ceilingOf(mode: string): RunSettingsView["ceiling"] {
  return mode === "text_chat"
    ? { tier: DEFAULT_CEILING, raisable: false, note: CHAT_CEILING_NOTE }
    : { tier: DEFAULT_CEILING, raisable: true, note: PROJECT_CEILING_NOTE };
}

function value(
  r: ResolvedRunSettings,
  field: RunSettingField,
  pick: (v: ResolvedRunSettings["defaults"]) => string | number | null,
): ModelSettingValueView {
  return {
    value: pick(r),
    default: pick(r.defaults),
    source: r.sources[field],
    defaultSource: r.defaultSources[field],
  };
}

function settingsView(r: ResolvedRunSettings, input: ModelSettingsViewInput): RunSettingsView {
  const providerName = input.provider?.name;
  const rung = input.ladder.find((l) => l.tier === r.tier);
  return {
    mode: r.mode,
    model: providerName ? (rung?.models[providerName] ?? null) : null,
    tier: value(r, "tier", (v) => v.tier),
    effort: value(r, "effort", (v) => v.effort),
    maxTokens: value(r, "max_tokens", (v) => v.maxTokens),
    speedMode: value(r, "speed_mode", (v) => v.speedMode),
    timeoutMinutes: value(r, "timeout_minutes", (v) => minutes(v.timeoutMs)),
    // Temperature appears only for a provider that accepts it (spec D.4).
    ...(r.acceptsTemperature ? { temperature: value(r, "temperature", (v) => v.temperature) } : {}),
    speedModeApplies: !STANDARD_SPEED_MODES.includes(r.mode),
    ceiling: ceilingOf(r.mode),
  };
}

/** helpers-visible (HL-13): a specialist's helpers row, from the agent's switch. */
function helpersView(
  modelConfig: unknown,
  name: string,
): NonNullable<ModelSettingsView["specialists"][number]["helpers"]> {
  return {
    words: helpersSettingWords(modelConfig, name),
    on: helpersSwitchedOn(modelConfig, name),
    switchable: helpersMeasured(name),
    source: helpersSwitch(modelConfig, name) === null ? "default" : "agent",
  };
}

export function buildModelSettingsView(input: ModelSettingsViewInput): ModelSettingsView {
  const capabilities = input.provider?.capabilities ?? DEFAULT_PROVIDER_CAPABILITIES;
  const parsed = parseAgentModelConfig(input.principal.model_config);
  const modeDefaults = input.modeDefaults ?? MODE_DEFAULTS;
  const principalModes = AGENT_SETTING_MODES.map((mode) =>
    settingsView(
      resolveRunSettings({
        mode,
        modeDefaults,
        override: modeOverride(parsed.config, mode),
        capabilities,
        // What runs: the chat and the intake stay under the default ceiling (spec D.3).
        ceiling: DEFAULT_CEILING,
      }),
      input,
    ),
  );
  const critic = (mode: Mode) =>
    settingsView(resolveRunSettings({ mode, modeDefaults, capabilities }), input);
  return {
    provider: {
      name: input.provider?.name ?? null,
      acceptsTemperature: capabilities.acceptsTemperature,
      fastMode: capabilities.fastMode,
    },
    table: (Object.keys(modeDefaults) as Mode[]).map((mode) => {
      const row = modeDefaults[mode];
      return {
        mode,
        tier: row.tier,
        effort: row.effort,
        maxTokens: row.maxTokens,
        speedMode: row.speedMode,
        timeoutMinutes: minutes(row.timeoutMs),
        targetMs: row.targetMs,
      };
    }),
    agents: [
      {
        id: input.principal.id,
        name: input.principal.name,
        kind: input.principal.kind,
        editable: true,
        note: null,
        modes: principalModes,
      },
      ...input.others.map((a) => ({
        id: a.id,
        name: a.name,
        kind: a.kind,
        editable: false,
        note:
          a.kind === "critic"
            ? "The critic's model and effort follow the review: one for the light review, one for the full review."
            : "Runs with the effort table's defaults.",
        modes: a.kind === "critic" ? [critic("critic_t1"), critic("critic_t23")] : [],
      })),
    ],
    specialists: input.specialists.map((d) => ({
      name: d.name,
      description: d.description,
      maxEffort: d.max_effort,
      overridesAgentId: input.principal.id,
      limitation:
        // 'sites': the page reader runs on both credentials, so a subscription no longer limits
        // research (C-64's "searches but opens no page" is gone).
        input.webAccess === false && needsWeb({ registryTools: d.allowed_tools ?? [] })
          ? NO_WEB_LIMITATION
          : null,
      ...(input.runsOn ? { runsOn: input.runsOn.get(d.name) ?? null } : {}),
      // L4-other-1 (D-2, D-3): said under Who does it for a specialist that writes no file;
      // l4-selftasks-carried (D-5): naming the file the typed words ask for, if any.
      writesNoFile: writesNoFile(d.allowed_tools ?? [])
        ? writesNoFileLine(d.name, fileTheWordsWrite(input.words ?? []))
        : null,
      ...(input.helpersOffered
        ? { helpers: helpersView(input.principal.model_config, d.name) }
        : {}),
      settings: settingsView(
        resolveRunSettings({
          mode: specialistMode(d.name),
          modeDefaults,
          specialist: {
            tier: d.default_tier,
            maxEffort: d.max_effort,
            timeoutMs: d.timeout_minutes * 60_000,
            ...(d.max_tokens !== undefined ? { maxTokens: d.max_tokens } : {}),
            ...(d.speed_mode !== undefined ? { speedMode: d.speed_mode } : {}),
            ...(d.temperature !== undefined ? { temperature: d.temperature } : {}),
          },
          override: specialistOverride(parsed.config, d.name),
          capabilities,
        }),
        input,
      ),
    })),
    configError: parsed.error,
    ...(input.credentials !== undefined ? { credentials: input.credentials } : {}),
  };
}
