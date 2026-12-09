import {
  chfMicro,
  chfToUsdMicro,
  DEFAULT_MONTHLY_CAP_CHF,
  DEFAULT_SESSION_CAP_CHF,
  defaultSessionCapUsdMicro,
  usdToChfMicro,
} from "@forerunner/billing";
import { CHF_TWO_DECIMALS, numberHasMoreThanTwoDecimals } from "@forerunner/billing/cents";
import { ForerunnerError } from "@forerunner/platform";
import type { HumanRow, JsonObject, ProjectRow } from "@forerunner/state";
// The subpath: the UI bundles this module (its fake daemon), and the package root loads node:sqlite.
import { budgetAt } from "@forerunner/state/budget-chf";
import { z } from "zod";
import { buildCard } from "../change-card.ts";
import { describeUntil, isIsoInstant, windowAdjective } from "../time.ts";
import type { CommandContext, CommandDef, CommandOutcome, CommandScope, Risk } from "../types.ts";
import {
  asObject,
  authorOf,
  chfExact as chf,
  patchHumanPrefs,
  patchProjectSettings,
  type ResolvedProject,
  resolveProject,
} from "./shared.ts";

/**
 * budget.set (spec I, Q): session, project and monthly caps in CHF, stored in USD micro-units
 * with the CHF figure beside it. A session budget "until 06:00" is a temporary override in
 * project.settings.session_budget_override that the executor reverts on time. Risk: raising a
 * budget within the monthly hard ceiling is medium; above it, or raising the ceiling itself,
 * is high. The ceiling is human.monthly_cap_usd_micro (the spec default CHF 150 when unset).
 */
export const SESSION_OVERRIDE_KEY = "session_budget_override";
export const SESSION_CAP_KEY = "session_cap_usd_micro";
export const SESSION_CAP_CHF_KEY = "session_cap_chf_micro";
export const PROJECT_BUDGET_CHF_KEY = "budget_chf_micro";
export const MONTHLY_CAP_CHF_KEY = "monthly_cap_chf_micro";
/**
 * The key an earlier version (w8i-carried-minor, W8i-wnc-capsibling) stored beside the default cap
 * as its mark: the USD amount the first start stored the default at. Since W8i-chf-anchor the cap
 * is the CHF figure whatever the mark says, so nothing reads it: the daemon's start takes it off a
 * store that has it, and budget.set and its Undo still clear it (harmless for a store without it).
 */
export const MONTHLY_CAP_DEFAULT_KEY = "monthly_cap_default_usd_micro";

/**
 * w8i-fake-drift (W8i-chf-anchor, never cut: money; ADR 0008 point 2 and the session lead's
 * decision of 2026-12-03 08:15 UTC): the monthly cap is the CHF figure the person set (or the
 * default CHF 150.00), and the USD amount it allows is built from that figure at `rate` (CHF per
 * USD, the day's rate) wherever a cap is built: the start check, a session's start and every
 * budget check. So the CHF figure the person set is never passed and every screen says it. Before,
 * a cap kept its stored USD amount: CHF 100.00 set at 0.80 (USD 125) allowed CHF 156.25 at 1.25.
 *
 * A row with no CHF figure (a store from before later #28, or a test's own row) keeps its USD
 * amount, said at the rate; the daemon's start stores that figure once (`monthlyCapAtStart`). A
 * USD amount of 0 is no cap set: `usdMicro` 0, as every reader took it before.
 */
export function monthlyCapAt(
  human: Pick<HumanRow, "monthly_cap_usd_micro" | "notify_prefs">,
  rate: number,
): { usdMicro: number; chfMicro: number } {
  const usd = human.monthly_cap_usd_micro;
  if (!(usd > 0)) return { usdMicro: 0, chfMicro: 0 };
  const chfSet = human.notify_prefs?.[MONTHLY_CAP_CHF_KEY];
  if (typeof chfSet === "number" && Number.isInteger(chfSet) && chfSet > 0)
    return { usdMicro: chfToUsdMicro(chfSet, rate), chfMicro: chfSet };
  return { usdMicro: usd, chfMicro: usdToChfMicro(usd, rate) };
}

export interface SessionBudgetOverride {
  cap_usd_micro: number;
  cap_chf_micro: number;
  rate_chf_per_usd: number;
  expires_at: string;
}

export interface BudgetValue {
  usdMicro: number;
  chfMicro: number;
  origin: "override" | "project" | "human" | "default";
  expiresAt: string | null;
}

export async function rateOf(ctx: CommandContext): Promise<number> {
  return ctx.ports.chfPerUsd(ctx.clock.nowIso());
}

function overrideOf(project: ProjectRow): SessionBudgetOverride | null {
  const o = project.settings[SESSION_OVERRIDE_KEY];
  if (!o || typeof o !== "object" || Array.isArray(o)) return null;
  const r = o as Partial<SessionBudgetOverride>;
  if (typeof r.cap_usd_micro !== "number" || typeof r.expires_at !== "string") return null;
  return {
    cap_usd_micro: r.cap_usd_micro,
    cap_chf_micro: typeof r.cap_chf_micro === "number" ? r.cap_chf_micro : 0,
    rate_chf_per_usd: typeof r.rate_chf_per_usd === "number" ? r.rate_chf_per_usd : 0,
    expires_at: r.expires_at,
  };
}

/** The session budget that applies now: an unexpired override, the project's cap, or the default. */
export async function sessionBudgetOf(
  project: ProjectRow,
  ctx: CommandContext,
): Promise<BudgetValue> {
  const rate = await rateOf(ctx);
  const override = overrideOf(project);
  if (override && Date.parse(override.expires_at) > ctx.clock.now()) {
    // w8i-fake-drift (W8i-chf-anchor's sibling): the CHF figure set, its USD at the day's rate.
    return {
      usdMicro:
        override.cap_chf_micro > 0 && Number.isInteger(override.cap_chf_micro)
          ? chfToUsdMicro(override.cap_chf_micro, rate)
          : override.cap_usd_micro,
      chfMicro: override.cap_chf_micro || usdToChfMicro(override.cap_usd_micro, rate),
      origin: "override",
      expiresAt: override.expires_at,
    };
  }
  const capUsd = project.settings[SESSION_CAP_KEY];
  if (typeof capUsd === "number" && capUsd > 0) {
    const capChf = project.settings[SESSION_CAP_CHF_KEY];
    const figure = typeof capChf === "number" && Number.isInteger(capChf) && capChf > 0;
    return {
      usdMicro: figure ? chfToUsdMicro(capChf, rate) : capUsd,
      chfMicro: figure ? capChf : usdToChfMicro(capUsd, rate),
      origin: "project",
      expiresAt: null,
    };
  }
  // w8i-redo-words (W8i-chf-sessiondefault): the one default the daemon and the runner use too.
  return {
    usdMicro: defaultSessionCapUsdMicro(rate),
    chfMicro: chfMicro(DEFAULT_SESSION_CAP_CHF),
    origin: "default",
    expiresAt: null,
  };
}

/** The monthly hard ceiling of a human. */
export async function monthlyCeilingOf(human: HumanRow, ctx: CommandContext): Promise<BudgetValue> {
  const rate = await rateOf(ctx);
  if (human.monthly_cap_usd_micro > 0) {
    // W8i-chf-anchor: the CHF figure the person set, its USD amount at the day's rate.
    return { ...monthlyCapAt(human, rate), origin: "human", expiresAt: null };
  }
  const chfDefault = chfMicro(DEFAULT_MONTHLY_CAP_CHF);
  return {
    usdMicro: chfToUsdMicro(chfDefault, rate),
    chfMicro: chfDefault,
    origin: "default",
    expiresAt: null,
  };
}

/**
 * Why an amount of 0 (or less) is refused, by scope (design §6, later #43). A project's budget
 * of 0 is no budget: only the monthly cap limits it (the caps hook reads 0 as none). The
 * monthly cap is the limit enforced in code and stays positive (the owner's question in U-074;
 * built as recommended meanwhile); a session needs a budget to plan within.
 */
export const ZERO_REFUSED: Record<"session" | "month", string> = {
  month:
    "The monthly cap must be more than CHF 0.00: it is the limit that stops all spending, so it cannot be turned off. Enter the most you want to spend in a month.",
  // W15B-16: the amount with its decimals and what to do, as the monthly cap's says it.
  session:
    "The budget per session must be more than CHF 0.00: a session plans its work within it. Enter the most a session may spend.",
};

const params = z
  .object({
    scope: z.enum(["session", "project", "month"]).default("session"),
    // A01 (W8j-lce-budgetround): at most two decimals, refused in one sentence.
    amountChf: z
      .number()
      .nonnegative()
      .refine((n) => !numberHasMoreThanTwoDecimals(n), { message: CHF_TWO_DECIMALS })
      .optional(),
    amountUsdMicro: z.number().int().nonnegative().optional(),
    /** Project name or id (session and project scope); the active project when absent. */
    project: z.string().optional(),
    /** ISO instant until which a session budget applies; it reverts then. */
    until: z.string().optional(),
  })
  .refine((p) => p.amountChf !== undefined || p.amountUsdMicro !== undefined, {
    message: "an amount in CHF (amountChf) or USD micro-units (amountUsdMicro) is required",
  })
  // 0 is no budget for a project only (later #43); a session's and the month's are refused
  // with why, as the parameters' issue (chat asks which value was meant).
  .superRefine((p, ctx) => {
    if (p.scope === "project") return;
    const amount = p.amountChf ?? p.amountUsdMicro;
    if (amount !== undefined && amount <= 0)
      ctx.addIssue({ code: "custom", message: ZERO_REFUSED[p.scope], path: ["amountChf"] });
  })

  .refine((p) => p.until === undefined || isIsoInstant(p.until), {
    message: "until must be an ISO-8601 instant",
    path: ["until"],
  })
  .refine((p) => p.until === undefined || p.scope === "session", {
    message: "only a session budget can be temporary",
    path: ["until"],
  });
export type BudgetSetParams = z.infer<typeof params>;

interface BudgetPlan {
  human: HumanRow;
  resolved: ResolvedProject | null;
  old: BudgetValue;
  next: { usdMicro: number; chfMicro: number; rate: number };
  ceiling: BudgetValue;
  what: string;
  scope: CommandScope;
  untilText: string | null;
  risk: Risk;
  sentence: string;
  /** An amount as this scope says it ("no budget" for a project's 0). */
  amount: (chfMicro: number) => string;
}

async function describe(p: BudgetSetParams, ctx: CommandContext): Promise<BudgetPlan> {
  // 0 is no budget for a project only; elsewhere refused in words a person reads (later #43).
  if (p.scope !== "project" && (p.amountChf ?? p.amountUsdMicro ?? 0) <= 0) {
    throw new ForerunnerError("validation", ZERO_REFUSED[p.scope], {
      details: { scope: p.scope, zero: true },
    });
  }
  const human = await ctx.store.human.mustGet(ctx.humanId);
  const rate = await rateOf(ctx);
  const nextChf =
    p.amountChf !== undefined
      ? chfMicro(p.amountChf)
      : usdToChfMicro(p.amountUsdMicro as number, rate);
  const nextUsd =
    p.amountChf !== undefined ? chfToUsdMicro(nextChf, rate) : (p.amountUsdMicro as number);
  const next = { usdMicro: nextUsd, chfMicro: nextChf, rate };
  const ceiling = await monthlyCeilingOf(human, ctx);
  if (p.until !== undefined && Date.parse(p.until) <= ctx.clock.now()) {
    throw new ForerunnerError("validation", "until must be in the future", {
      details: { until: p.until },
    });
  }
  let resolved: ResolvedProject | null = null;
  let old: BudgetValue;
  let what: string;
  let scope: CommandScope;
  let untilText: string | null = null;
  if (p.scope === "month") {
    old = ceiling;
    what = "the monthly cap";
    scope = "global";
  } else {
    resolved = await resolveProject(ctx, p.project);
    if (p.scope === "project") {
      // w8j-chf-budgets (W8j-chf-project): the budget is its CHF figure (the project row's
      // `budget_chf_micro`, migration 0012), its USD what that allows at the day's rate.
      const at = budgetAt(resolved.project, rate);
      old = {
        usdMicro: at.usdMicro,
        chfMicro: at.chfMicro,
        origin: "project",
        expiresAt: null,
      };
      what = `the project budget for ${resolved.project.name}`;
      scope = "project";
    } else {
      old = await sessionBudgetOf(resolved.project, ctx);
      const adjective = p.until ? windowAdjective(p.until, ctx.clock.now(), ctx.timezone) : "the";
      what = `${adjective} session budget for ${resolved.project.name}`;
      scope = "session";
      if (p.until) untilText = describeUntil(p.until, ctx.clock.now(), ctx.timezone);
    }
  }
  const risk: Risk =
    p.scope === "month"
      ? next.usdMicro > old.usdMicro
        ? "high"
        : "medium"
      : next.usdMicro > ceiling.usdMicro
        ? "high"
        : "medium";
  // A cap set to what it already is changes nothing (design §5): refused in words, not logged.
  if (next.chfMicro === old.chfMicro && !p.until) {
    throw new ForerunnerError(
      "validation",
      `${what.charAt(0).toUpperCase()}${what.slice(1)} is already ${
        p.scope === "project" && old.chfMicro <= 0 ? "no budget" : chf(old.chfMicro)
      }.`,
      { details: { scope: p.scope, unchanged: true } },
    );
  }
  // later #43: a project's budget of 0 is none, said so (never "CHF 0.00", nor "Lowered").
  const noBudget = (chfMicro: number) => p.scope === "project" && chfMicro <= 0;
  const amount = (chfMicro: number) => (noBudget(chfMicro) ? "no budget" : chf(chfMicro));
  const verb =
    noBudget(next.chfMicro) || noBudget(old.chfMicro)
      ? "Set"
      : next.chfMicro > old.chfMicro
        ? "Raised"
        : next.chfMicro < old.chfMicro
          ? "Lowered"
          : "Set";
  const sentence = `${verb} ${what} from ${amount(old.chfMicro)} to ${amount(next.chfMicro)}${
    untilText ? `, until ${untilText}` : ""
  }${noBudget(next.chfMicro) ? ": only the monthly cap limits its spending" : ""}. Undo.`;
  return {
    human,
    resolved,
    old,
    next,
    ceiling,
    what,
    scope,
    untilText,
    risk,
    sentence,
    amount,
  };
}

/**
 * l4-starts-sessions (L4-money-204): a raised project budget or monthly cap wakes the tasks that
 * paused at it at the write (the port), not at the scheduler's next tick (up to 30 s later the
 * Start dialog still said the card "needs your answer"). A wake that fails is logged by the port
 * and the tick stays the fallback; the limit is written either way.
 */
async function wakeAfterLimit(
  ctx: CommandContext,
  projectId: string | null,
): Promise<string | null> {
  try {
    return (await ctx.ports.limitChanged?.(projectId)) ?? null;
  } catch {
    return null;
  }
}

/** The change's sentence and, when tasks were woken, the line that says so (before its Undo). */
function withWoken(sentence: string, woken: string | null): string {
  if (!woken) return sentence;
  const undo = / Undo\.$/.exec(sentence);
  return undo
    ? `${sentence.slice(0, undo.index)} ${woken}${undo[0]}`
    : `${sentence.replace(/\s+$/, "")} ${woken}`;
}

export const budgetSet: CommandDef<BudgetSetParams> = {
  name: "budget.set",
  description:
    "Set a session, project or monthly budget in CHF. A session budget can be temporary (until a time); it reverts on its own.",
  params,
  risk: async (p, ctx) => (await describe(p, ctx)).risk,
  maxRisk: "high",
  scope: (p) => (p.scope === "month" ? "global" : p.scope === "project" ? "project" : "session"),
  reversible: true,
  undoStrategy: "restore the previous cap (and override) stored in the change log",
  actionClass: "permission_change",
  limit: true,
  async plan(p, ctx) {
    const d = await describe(p, ctx);
    const none = p.scope === "project" && d.next.chfMicro <= 0;
    const ask = none
      ? `Remove ${d.what}? Only the monthly cap limits its spending then.`
      : `${
          d.next.chfMicro > d.old.chfMicro && !(p.scope === "project" && d.old.chfMicro <= 0)
            ? "Raise"
            : d.next.chfMicro < d.old.chfMicro
              ? "Lower"
              : "Set"
        } ${d.what} to ${chf(d.next.chfMicro)}${d.untilText ? ` until ${d.untilText}` : ""}?`;
    return buildCard({
      command: "budget.set",
      what: d.what,
      oldValue: d.amount(d.old.chfMicro),
      newValue: d.amount(d.next.chfMicro),
      scope: d.scope,
      // The per-session cap holds for every session of the project, not "this session" (the
      // walks); a cap until a time is the one session's.
      ...(p.scope === "session" && !p.until && d.resolved
        ? { scopeLabel: `every session of ${d.resolved.project.name}` }
        : {}),
      // The read-back in one line (design §3.9, §5), not the rendered card with its risk.
      ask,
      risk: d.risk,
      sentence: d.sentence,
      reversible: true,
      projectId: d.resolved?.project.id ?? null,
      projectName: d.resolved?.project.name ?? null,
      usesActiveProject: d.resolved?.usedActive ?? false,
      expiresAt: p.until ?? null,
      untilText: d.untilText ?? undefined,
      costUsdMicro: d.next.usdMicro - d.old.usdMicro,
      costChfMicro: d.next.chfMicro - d.old.chfMicro,
    });
  },
  async run(p, ctx): Promise<CommandOutcome> {
    const d = await describe(p, ctx);
    const author = authorOf(ctx);
    if (p.scope === "month") {
      const prevChf = d.human.notify_prefs[MONTHLY_CAP_CHF_KEY];
      await patchHumanPrefs(
        ctx.store,
        ctx.humanId,
        // The CHF figure is the cap (W8i-chf-anchor); an earlier version's mark goes with it.
        { [MONTHLY_CAP_CHF_KEY]: d.next.chfMicro, [MONTHLY_CAP_DEFAULT_KEY]: null },
        { monthly_cap_usd_micro: d.next.usdMicro, ...author },
      );
      const woken = await wakeAfterLimit(ctx, null);
      return {
        before: {
          scope: "month",
          monthly_cap_usd_micro: d.human.monthly_cap_usd_micro,
          monthly_cap_chf_micro: typeof prevChf === "number" ? prevChf : null,
        },
        after: {
          scope: "month",
          monthly_cap_usd_micro: d.next.usdMicro,
          monthly_cap_chf_micro: d.next.chfMicro,
        },
        sentence: withWoken(d.sentence, woken),
        projectId: null,
      };
    }
    const project = (d.resolved as ResolvedProject).project;
    if (p.scope === "project") {
      // w8j-chf-budgets (W8j-chf-project): the CHF set is the stored figure (the row's
      // `budget_chf_micro`); the USD beside it is what it allows at today's rate, rebuilt as the
      // row is read. The settings pair (W8i) is kept for a reader of an older version.
      const settings: JsonObject = {
        ...project.settings,
        [PROJECT_BUDGET_CHF_KEY]: d.next.chfMicro,
      };
      await ctx.store.project.update(project.id, project.version, {
        budget_usd_micro: d.next.usdMicro,
        budget_chf_micro: d.next.chfMicro,
        settings,
        ...author,
      });
      const woken = await wakeAfterLimit(ctx, project.id);
      return {
        before: {
          scope: "project",
          project_id: project.id,
          budget_usd_micro: project.budget_usd_micro,
          budget_chf_micro: project.budget_chf_micro,
        },
        after: {
          scope: "project",
          project_id: project.id,
          budget_usd_micro: d.next.usdMicro,
          budget_chf_micro: d.next.chfMicro,
        },
        sentence: withWoken(d.sentence, woken),
        projectId: project.id,
      };
    }
    if (p.until) {
      const previous = overrideOf(project);
      const override: SessionBudgetOverride = {
        cap_usd_micro: d.next.usdMicro,
        cap_chf_micro: d.next.chfMicro,
        rate_chf_per_usd: d.next.rate,
        expires_at: p.until,
      };
      await patchProjectSettings(
        ctx.store,
        project.id,
        { [SESSION_OVERRIDE_KEY]: override as never },
        author,
      );
      return {
        before: {
          scope: "session",
          project_id: project.id,
          [SESSION_OVERRIDE_KEY]: previous as never,
        },
        after: {
          scope: "session",
          project_id: project.id,
          [SESSION_OVERRIDE_KEY]: override as never,
        },
        sentence: d.sentence,
        expiresAt: p.until,
        projectId: project.id,
      };
    }
    const prevUsd = project.settings[SESSION_CAP_KEY];
    const prevChf = project.settings[SESSION_CAP_CHF_KEY];
    await patchProjectSettings(
      ctx.store,
      project.id,
      { [SESSION_CAP_KEY]: d.next.usdMicro, [SESSION_CAP_CHF_KEY]: d.next.chfMicro },
      author,
    );
    return {
      before: {
        scope: "session",
        project_id: project.id,
        [SESSION_CAP_KEY]: typeof prevUsd === "number" ? prevUsd : null,
        [SESSION_CAP_CHF_KEY]: typeof prevChf === "number" ? prevChf : null,
      },
      after: {
        scope: "session",
        project_id: project.id,
        [SESSION_CAP_KEY]: d.next.usdMicro,
        [SESSION_CAP_CHF_KEY]: d.next.chfMicro,
      },
      sentence: d.sentence,
      projectId: project.id,
    };
  },
  // U-057: putting the old cap back is a raise when the change lowered it. A raise asks as
  // the forward change would (the monthly ceiling, or a cap above it: the paired device; a
  // cap within it: a yes); an undo that lowers acts at once.
  async undoRisk(_p, before, _after, ctx): Promise<Risk> {
    const b = asObject(before);
    const human = await ctx.store.human.mustGet(ctx.humanId);
    const ceiling = await monthlyCeilingOf(human, ctx);
    if (b.scope === "month") {
      const restored = await monthlyCeilingOf(
        {
          ...human,
          monthly_cap_usd_micro:
            typeof b.monthly_cap_usd_micro === "number" ? b.monthly_cap_usd_micro : 0,
          notify_prefs: {
            ...human.notify_prefs,
            [MONTHLY_CAP_CHF_KEY]:
              typeof b.monthly_cap_chf_micro === "number" ? b.monthly_cap_chf_micro : null,
          },
        },
        ctx,
      );
      return restored.usdMicro > ceiling.usdMicro ? "high" : "low";
    }
    const projectId = typeof b.project_id === "string" ? b.project_id : null;
    const project = projectId ? await ctx.store.project.get(projectId) : undefined;
    if (!project) return "low";
    const raise = (restored: number, current: number): Risk =>
      restored <= current ? "low" : restored > ceiling.usdMicro ? "high" : "medium";
    if (b.scope === "project") {
      // w8j-chf-budgets: the budget it puts back at today's rate, against what it allows now.
      const restored =
        typeof b.budget_chf_micro === "number" && b.budget_chf_micro > 0
          ? chfToUsdMicro(b.budget_chf_micro, await rateOf(ctx))
          : typeof b.budget_usd_micro === "number"
            ? b.budget_usd_micro
            : 0;
      return raise(restored, project.budget_usd_micro);
    }
    const current = await sessionBudgetOf(project, ctx);
    const settings: JsonObject = { ...project.settings };
    for (const key of [SESSION_OVERRIDE_KEY, SESSION_CAP_KEY, SESSION_CAP_CHF_KEY]) {
      if (!(key in b)) continue;
      const v = b[key];
      if (v === null || v === undefined) delete settings[key];
      else settings[key] = v;
    }
    const restored = await sessionBudgetOf({ ...project, settings }, ctx);
    return raise(restored.usdMicro, current.usdMicro);
  },
  async undo(_p, before, _after, ctx) {
    const b = asObject(before);
    const author = authorOf(ctx);
    if (b.scope === "month") {
      await patchHumanPrefs(
        ctx.store,
        ctx.humanId,
        {
          [MONTHLY_CAP_CHF_KEY]:
            typeof b.monthly_cap_chf_micro === "number" ? b.monthly_cap_chf_micro : null,
          [MONTHLY_CAP_DEFAULT_KEY]: null,
        },
        {
          monthly_cap_usd_micro:
            typeof b.monthly_cap_usd_micro === "number" ? b.monthly_cap_usd_micro : 0,
          ...author,
        },
      );
      return;
    }
    const projectId = typeof b.project_id === "string" ? b.project_id : null;
    if (!projectId) return;
    if (b.scope === "project") {
      const project = await ctx.store.project.mustGet(projectId);
      const settings: JsonObject = { ...project.settings };
      if (typeof b.budget_chf_micro === "number")
        settings[PROJECT_BUDGET_CHF_KEY] = b.budget_chf_micro;
      else delete settings[PROJECT_BUDGET_CHF_KEY];
      // w8j-chf-budgets: the CHF it had comes back (a change made before 0012 kept the USD alone,
      // whose CHF the store stores at today's rate).
      await ctx.store.project.update(project.id, project.version, {
        budget_usd_micro: typeof b.budget_usd_micro === "number" ? b.budget_usd_micro : 0,
        ...(typeof b.budget_chf_micro === "number" ? { budget_chf_micro: b.budget_chf_micro } : {}),
        settings,
        ...author,
      });
      return;
    }
    if (SESSION_OVERRIDE_KEY in b) {
      await patchProjectSettings(
        ctx.store,
        projectId,
        { [SESSION_OVERRIDE_KEY]: b[SESSION_OVERRIDE_KEY] },
        author,
      );
      return;
    }
    await patchProjectSettings(
      ctx.store,
      projectId,
      { [SESSION_CAP_KEY]: b[SESSION_CAP_KEY], [SESSION_CAP_CHF_KEY]: b[SESSION_CAP_CHF_KEY] },
      author,
    );
  },
};
