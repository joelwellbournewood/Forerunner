/**
 * w8-own-devices (W8-own-9, D-W8-43): `PUT /projects/:id/settings` is the raw write the mirror
 * and sandbox switches use. It merged any key into `project.settings` with no command, no
 * change row and no yes, so an API caller could raise the session cap, the highest model or
 * the monthly handover's run budget, or turn on "Start a session by itself", past `budget.set`
 * and `settings.set`. Every key those two commands own is refused here, in words that name the
 * command, before anything is written; the web access rule keeps its own sentence (it was the
 * first key refused). The fake daemon refuses the same keys with the same words.
 */
export const WEB_ACCESS_KEY = "web_access";

/**
 * The keys `budget.set` owns (packages/commands budget.ts: SESSION_CAP_KEY, SESSION_OVERRIDE_KEY;
 * settings-route.test.ts holds them equal) and the budgets a project's row and the person's hold,
 * with the cap each one is. The franc keys of an earlier version are refused too: the next start
 * would convert one written here into a limit nobody agreed to (ADR 0128). Literal here so the fake
 * daemon can share this module without the command registry's imports.
 */
export const BUDGET_SET_KEYS: Record<string, string> = {
  session_cap_usd_micro: "The session budget",
  session_budget_override: "The session budget",
  budget_usd_micro: "The project's budget",
  monthly_cap_usd_micro: "The monthly cap",
  session_cap_chf_micro: "The session budget",
  budget_chf_micro: "The project's budget",
};

/**
 * w8f-own-devices (W8e-left-24): keys no command writes through this route, refused in words.
 * The planning call's hard per-call cap (session/intake.ts reads it) is money no command owns:
 * the month's cap bounds planning. The ownership record `settings.members` (which `ownsProject`
 * reads; `shared_with` is settings.set's, refused with its words) is written when the project
 * is made or joined; the link history
 * (`took_over`, `together`, the join records and `removed_name`, project-join.ts' NOT_CARRIED)
 * when the person links, takes over, joins or removes a project. Literal here, like
 * BUDGET_SET_KEYS, so the fake daemon shares the module.
 */
export const RECORD_KEYS: Record<string, "money" | "owner" | "link"> = {
  intake_budget_usd_micro: "money",
  members: "owner",
  took_over: "link",
  together: "link",
  joined_from: "link",
  joined_into: "link",
  was_linked: "link",
  removed_name: "link",
};

const RECORD_WORDS: Record<"money" | "owner" | "link", string> = {
  money:
    "The planning call's budget is not changed here; the monthly cap in Settings bounds what planning spends.",
  owner: "Who a project belongs to is set when it is made or joined, never written here.",
  link: "How a project was linked, taken over or joined is recorded when you do it, never written here.",
};

/**
 * skills-run (SK-5, ADR 0124): a project's repository skills' switches and agents. They are set
 * in the Extensions panel's Skills group (PUT /skills/:key/uses, POST /skills/:key/toggle),
 * each with an audit row; this route would write them with none.
 */
export const REPO_SKILLS_KEY = "repo_skills";
const REPO_SKILLS_WORDS =
  "Which agents use this project's skills is set in Extensions, under Skills.";

/** `settings.set`'s registry as this module reads it (SETTING_SPECS: each key's label). */
export type SettingLabels = Record<string, { label: string }>;

const capitalized = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * The refusal for one key of a `PUT /projects/:id/settings` body, or null when the route may
 * write it (the mirror, the sandbox and other switches no command owns).
 */
export function settingsRouteRefusal(
  key: string,
  specs: SettingLabels,
): { key: string; command: "settings.set" | "budget.set" | null; message: string } | null {
  if (key === WEB_ACCESS_KEY)
    return {
      key,
      command: "settings.set",
      message:
        "Web pages research may read is changed in Settings (or with settings.set), which asks a yes before a change lets research read more.",
    };
  if (key === REPO_SKILLS_KEY) return { key, command: null, message: REPO_SKILLS_WORDS };
  const record = Object.hasOwn(RECORD_KEYS, key) ? RECORD_KEYS[key] : undefined;
  if (record) return { key, command: null, message: RECORD_WORDS[record] };
  const cap = Object.hasOwn(BUDGET_SET_KEYS, key) ? BUDGET_SET_KEYS[key] : undefined;
  if (cap)
    return {
      key,
      command: "budget.set",
      message: `${cap} is changed in Settings (or with budget.set), which asks a yes before it goes up.`,
    };
  const spec = Object.hasOwn(specs, key) ? specs[key] : undefined;
  if (spec)
    return {
      key,
      command: "settings.set",
      message: `${capitalized(spec.label)} is changed in Settings (or with settings.set), which asks a yes when the change needs one.`,
    };
  return null;
}

/** The first refused key of a body, in the body's order; null when every key may be written. */
export function settingsBodyRefusal(
  settings: Record<string, unknown>,
  specs: SettingLabels,
): ReturnType<typeof settingsRouteRefusal> {
  for (const key of Object.keys(settings)) {
    const refusal = settingsRouteRefusal(key, specs);
    if (refusal) return refusal;
  }
  return null;
}
