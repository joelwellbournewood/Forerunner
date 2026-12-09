import { CHF_TWO_DECIMALS, numberHasMoreThanTwoDecimals } from "@forerunner/billing/cents";
import { z } from "zod";

/**
 * The setup assistant's shapes (ADR 0092): the daemon's `/setup` routes' bodies and answers,
 * browser-safe (zod only) so the app imports them through `api-types.ts`.
 */

export const SetupCredentialsView = z.object({
  github: z.boolean(),
  anthropicApiKey: z.boolean(),
  subscription: z.boolean(),
});

export const SetupStatusView = z.object({
  /** GitHub and a model credential are stored (what `fr setup` calls complete). */
  complete: z.boolean(),
  /** The app opens the assistant: not complete, and not finished or closed before. */
  showAssistant: z.boolean(),
  name: z.string(),
  /**
   * w8-shared-repo (W8-repo-2, D-W8-41): the agent's name the profile step shows: the one it has,
   * or, while that is a default no one chose, the default of the person's name ("Ada's agent").
   */
  agentName: z.string(),
  /** The profile step's line under the agent's name: it is public on GitHub (exact text). */
  agentNameLine: z.string(),
  timezone: z.string(),
  credentials: SetupCredentialsView,
  /** A credential was stored after this daemon started; `finish` restarts it to use it. */
  restartNeeded: z.boolean(),
  links: z.object({ anthropicKeys: z.string(), githubToken: z.string() }),
  githubPermissions: z.array(z.string()),
});
export type SetupStatusView = z.infer<typeof SetupStatusView>;

export const SetupCheckView = z.object({
  /** The value passed its check and is stored in the vault. */
  ok: z.boolean(),
  /** `api_key`, `subscription` or `github`. */
  kind: z.string(),
  summary: z.string(),
  problems: z.array(z.string()),
  /** The GitHub account the token belongs to. */
  login: z.string().optional(),
  /**
   * The repositories a GitHub token reaches, with the access GitHub reports for each (U-051):
   * `write` is contents read and write, `read` read only, `admin` more than Forerunner needs.
   * Absent when the list could not be read (the problems say why).
   */
  repos: z
    .array(z.object({ fullName: z.string(), access: z.enum(["admin", "write", "read"]) }))
    .optional(),
  status: SetupStatusView,
});
export type SetupCheckView = z.infer<typeof SetupCheckView>;

export const SetupFinishView = z.object({
  status: SetupStatusView,
  /** The daemon restarts now so the runtime composes with the new credentials. */
  restarting: z.boolean(),
});
export type SetupFinishView = z.infer<typeof SetupFinishView>;

export const SetupProfileBody = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  timezone: z.string().trim().min(1).max(64).optional(),
  /**
   * w8-shared-repo (W8-repo-2): the agent's name as the profile step's field holds it; checked as
   * Settings' rename checks it. Without it a default name follows the person's new name.
   */
  agentName: z.string().trim().min(1).max(200).optional(),
});
export type SetupProfileBody = z.infer<typeof SetupProfileBody>;

export const SetupAnthropicBody = z.object({ value: z.string().min(1).max(4096) });
export type SetupAnthropicBody = z.infer<typeof SetupAnthropicBody>;

export const SetupGitHubBody = z.object({
  token: z.string().min(1).max(4096),
  repos: z
    .array(
      z
        .string()
        .trim()
        .regex(/^[\w.-]+\/[\w.-]+$/, "owner/name"),
    )
    .max(50)
    .optional(),
});
export type SetupGitHubBody = z.infer<typeof SetupGitHubBody>;

export const SETUP_ROUTES = {
  setupStatus:
    "GET /setup (SetupStatusView: which credentials the vault holds, whether the app opens the setup assistant, the name and time zone, the links to create each credential; ADR 0092)",
  setupProfile:
    "POST /setup/profile { name?, timezone?, agentName? } (SetupStatusView: config.json and the human row; the agent's name (agentName, checked as the rename is), or, while the agent's name is a default no one chose, the default of the new name; 400 validation for an unknown IANA time zone or a name the rename refuses)",
  setupAnthropic:
    "POST /setup/anthropic { value } (SetupCheckView: an Anthropic API key checked with GET /v1/models, or a sk-ant-oat… subscription token checked for its format, as `fr setup` does; stored in the vault by name only when it passes; the value is never echoed; one setup.credential audit row with the name; 400 validation for a GitHub token)",
  setupGitHub:
    "POST /setup/github { token, repos?: owner/name[] } (SetupCheckView with the login and the repositories the token reaches with their access (GET /user, GET /user/repos; U-051): a token that reaches none or only reads is stored with a warning in the problems; each named repository's permissions, as `fr setup` does; stored only when it passes; 400 validation for an Anthropic credential or a malformed repository)",
  setupFinish:
    "POST /setup/finish (SetupFinishView: marks the assistant done in config.json; when a credential was stored since the daemon started it restarts (restart.json reason setup, exit 86) and the shell relaunches it)",
} as const;

/**
 * Settings → Claude subscription allowance (U-052; `plan-allowance-routes.ts`): the plan
 * allowance of ADR 0044, entered in CHF, stored in USD as the runtime expects.
 */
export const PlanAllowanceView = z.object({
  /** A Claude subscription token is saved: the allowance applies to it. */
  subscription: z.boolean(),
  /** USD of API-equivalent usage per month: the CHF set at `chfPerUsd` (w8j-chf-budgets). */
  usdMonthly: z.number(),
  /**
   * The CHF the person set (w8j-chf-budgets: kept as set); an allowance given in USD (a flag,
   * the environment, the default, an earlier version's field) at `chfPerUsd`.
   */
  chfMonthly: z.number(),
  chfPerUsd: z.number(),
  /** Where the value in force came from: `default`, `config` (this field), `env`, ... */
  origin: z.string(),
  /** `FORERUNNER_PLAN_USD_MONTHLY` (or the composition) sets it and the field cannot. */
  overridden: z.boolean(),
  /** The share of the allowance at which subscription work stops (the row's `planShareCap`). */
  stopShare: z.number(),
  /**
   * After a save that ended the share's stop (l4-cred-engine L4-creds-1, CE-6): what the work that
   * waited for it does now ("Your subscription's allowance is raised: your session of 14:05 goes
   * on now."); null or absent otherwise.
   */
  changeLine: z.string().nullable().optional(),
});
export type PlanAllowanceView = z.infer<typeof PlanAllowanceView>;

export const PlanAllowanceBody = z.object({
  /**
   * CHF per month: a positive amount, at most CHF 100,000, with at most two decimals (A01 fixup1,
   * ADR 0008 amendment of 2026-12-09, point 3: before, 160.005 was kept as CHF 160.01).
   */
  chfMonthly: z
    .number()
    .positive()
    .max(100_000)
    .refine((n) => !numberHasMoreThanTwoDecimals(n), { message: CHF_TWO_DECIMALS }),
});
export type PlanAllowanceBody = z.infer<typeof PlanAllowanceBody>;

export const PLAN_ALLOWANCE_ROUTES = {
  planAllowance:
    "GET /settings/plan-allowance (PlanAllowanceView: the Claude subscription's monthly allowance as the CHF set and in USD at the day's rate, where it comes from, whether the environment overrides it; U-052)",
  setPlanAllowance:
    "POST /settings/plan-allowance { chfMonthly } (PlanAllowanceView: the CHF kept in config.json and on the subscription billing row, its USD at the day's rate, in force for the next pick; 400 validation for a non-positive amount, and with details.reason chf_decimals for more than two decimals; 409 when FORERUNNER_PLAN_USD_MONTHLY decides)",
} as const;
