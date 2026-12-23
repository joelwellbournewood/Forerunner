import { DEFAULT_MONTHLY_CAP_USD, defaultSessionCapUsdMicro, usdMicro } from "@forerunner/billing";
import { formatUsd, numberHasMoreThanTwoDecimals, TWO_DECIMALS } from "@forerunner/billing/cents";
import { ForerunnerError } from "@forerunner/platform";
import type { HumanRow, JsonObject, ProjectRow } from "@forerunner/state";
import { z } from "zod";
import { buildCard } from "../change-card.ts";
import { describeUntil, isIsoInstant, windowAdjective } from "../time.ts";
import type { CommandContext, CommandDef, CommandOutcome, CommandScope, Risk } from "../types.ts";
import {
  asObject,
  authorOf,
  patchHumanPrefs,
  patchProjectSettings,
  type ResolvedProject,
  resolveProject,
} from "./shared.ts";

/**
 * budget.set (spec I, Q): session, project and monthly caps in US dollars, each stored once, in
 * micro-dollars (ADR 0128). A session budget "until 06:00" is a temporary override in
 * project.settings.session_budget_override that the executor reverts on time. Risk: raising a
 * budget within the monthly hard ceiling is medium; above it, or raising the ceiling itself,
 * is high. The ceiling is human.monthly_cap_usd_micro (the spec default $150 when unset).
 */
export const SESSION_OVERRIDE_KEY = "session_budget_override";
export const SESSION_CAP_KEY = "session_cap_usd_micro";

export interface SessionBudgetOverride {
  cap_usd_micro: number;
  expires_at: string;
}

export interface BudgetValue {
  usdMicro: number;
  origin: "override" | "project" | "human" | "default";
  expiresAt: string | null;
}

/** The limit a change log row kept from before the change; a row without one is not undone. */
function limitIn(v: unknown): number {
  if (typeof v === "number") return v;
  throw new ForerunnerError(
    "validation",
    "This change does not say what the limit was before. Set the limit you want in Settings.",
  );
}

function overrideOf(project: ProjectRow): SessionBudgetOverride | null {
  return overrideIn(project.settings[SESSION_OVERRIDE_KEY]);
}

function overrideIn(o: unknown): SessionBudgetOverride | null {
  if (!o || typeof o !== "object" || Array.isArray(o)) return null;
  const r = o as Partial<SessionBudgetOverride>;
  if (typeof r.cap_usd_micro !== "number" || typeof r.expires_at !== "string") return null;
  return {
    cap_usd_micro: r.cap_usd_micro,
    expires_at: r.expires_at,
  };
}

/** The session budget that applies now: an unexpired override, the project's cap, or the default. */
export async function sessionBudgetOf(
  project: ProjectRow,
  ctx: CommandContext,
): Promise<BudgetValue> {
  const override = overrideOf(project);
  if (override && Date.parse(override.expires_at) > ctx.clock.now()) {
    return {
      usdMicro: override.cap_usd_micro,
      origin: "override",
      expiresAt: override.expires_at,
    };
  }
  const capUsd = project.settings[SESSION_CAP_KEY];
  if (typeof capUsd === "number" && capUsd > 0) {
    return {
      usdMicro: capUsd,
      origin: "project",
      expiresAt: null,
    };
  }
  // w8i-redo-words (W8i-chf-sessiondefault): the one default the daemon and the runner use too.
  return {
    usdMicro: defaultSessionCapUsdMicro(),
    origin: "default",
    expiresAt: null,
  };
}

/** The monthly hard ceiling of a human. */
export function monthlyCeilingOf(human: Pick<HumanRow, "monthly_cap_usd_micro">): BudgetValue {
  const cap = human.monthly_cap_usd_micro;
  return cap > 0
    ? { usdMicro: cap, origin: "human", expiresAt: null }
    : { usdMicro: usdMicro(DEFAULT_MONTHLY_CAP_USD), origin: "default", expiresAt: null };
}

/**
 * Why an amount of 0 (or less) is refused, by scope (design §6, later #43). A project's budget
 * of 0 is no budget: only the monthly cap limits it (the caps hook reads 0 as none). The
 * monthly cap is the limit enforced in code and stays positive (the owner's question in U-074;
 * built as recommended meanwhile); a session needs a budget to plan within.
 */
export const ZERO_REFUSED: Record<"session" | "month", string> = {
  month:
    "The monthly cap must be more than $0.00: it is the limit that stops all spending, so it cannot be turned off. Enter the most you want to spend in a month.",
  // W15B-16: the amount with its decimals and what to do, as the monthly cap's says it.
  session:
    "The budget per session must be more than $0.00: a session plans its work within it. Enter the most a session may spend.",
};

const params = z
  .object({
    scope: z.enum(["session", "project", "month"]).default("session"),
    // A01 (W8j-lce-budgetround): at most two decimals, refused in one sentence.
    amountUsd: z
      .number()
      .nonnegative()
      .refine((n) => !numberHasMoreThanTwoDecimals(n), { message: TWO_DECIMALS })
      .optional(),
    amountUsdMicro: z.number().int().nonnegative().optional(),
    /** Project name or id (session and project scope); the active project when absent. */
    project: z.string().optional(),
    /** ISO instant until which a session budget applies; it reverts then. */
    until: z.string().optional(),
  })
  .refine((p) => p.amountUsd !== undefined || p.amountUsdMicro !== undefined, {
    message: "an amount in dollars (amountUsd) is required",
  })
  // 0 is no budget for a project only (later #43); a session's and the month's are refused
  // with why, as the parameters' issue (chat asks which value was meant).
  .superRefine((p, ctx) => {
    if (p.scope === "project") return;
    const amount = p.amountUsd ?? p.amountUsdMicro;
    if (amount !== undefined && amount <= 0)
      ctx.addIssue({ code: "custom", message: ZERO_REFUSED[p.scope], path: ["amountUsd"] });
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
  next: Pick<BudgetValue, "usdMicro">;
  ceiling: BudgetValue;
  what: string;
  scope: CommandScope;
  untilText: string | null;
  risk: Risk;
  sentence: string;
  /** An amount as this scope says it ("no budget" for a project's 0). */
  amount: (usdMicro: number) => string;
}

async function describe(p: BudgetSetParams, ctx: CommandContext): Promise<BudgetPlan> {
  // 0 is no budget for a project only; elsewhere refused in words a person reads (later #43).
  if (p.scope !== "project" && (p.amountUsd ?? p.amountUsdMicro ?? 0) <= 0) {
    throw new ForerunnerError("validation", ZERO_REFUSED[p.scope], {
      details: { scope: p.scope, zero: true },
    });
  }
  const human = await ctx.store.human.mustGet(ctx.humanId);
  const nextUsd = p.amountUsd !== undefined ? usdMicro(p.amountUsd) : (p.amountUsdMicro as number);
  const next = { usdMicro: nextUsd };
  const ceiling = monthlyCeilingOf(human);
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
      old = {
        usdMicro: resolved.project.budget_usd_micro,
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
  if (next.usdMicro === old.usdMicro && !p.until) {
    throw new ForerunnerError(
      "validation",
      `${what.charAt(0).toUpperCase()}${what.slice(1)} is already ${
        p.scope === "project" && old.usdMicro <= 0 ? "no budget" : formatUsd(old.usdMicro)
      }.`,
      { details: { scope: p.scope, unchanged: true } },
    );
  }
  // later #43: a project's budget of 0 is none, said so (never "$0.00", nor "Lowered").
  const noBudget = (usdMicro: number) => p.scope === "project" && usdMicro <= 0;
  const amount = (usdMicro: number) => (noBudget(usdMicro) ? "no budget" : formatUsd(usdMicro));
  const verb =
    noBudget(next.usdMicro) || noBudget(old.usdMicro)
      ? "Set"
      : next.usdMicro > old.usdMicro
        ? "Raised"
        : next.usdMicro < old.usdMicro
          ? "Lowered"
          : "Set";
  const sentence = `${verb} ${what} from ${amount(old.usdMicro)} to ${amount(next.usdMicro)}${
    untilText ? `, until ${untilText}` : ""
  }${noBudget(next.usdMicro) ? ": only the monthly cap limits its spending" : ""}. Undo.`;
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
    "Set a session, project or monthly budget in US dollars. A session budget can be temporary (until a time); it reverts on its own. For one task's own budget use task_update.",
  params,
  risk: async (p, ctx) => (await describe(p, ctx)).risk,
  maxRisk: "high",
  scope: (p) => (p.scope === "month" ? "global" : p.scope === "project" ? "project" : "session"),
  reversible: true,
  undoStrategy: "restore the previous cap (and override) stored in the change log",
  actionClass: "permission_change",
  limit: true,
  // A lowered limit, or a first one where there was none. One that is taken away is asked.
  smallFromChatWhen: async (p, ctx) => {
    const { old, next } = await describe(p, ctx);
    if (p.scope === "project" && next.usdMicro <= 0) return false;
    return next.usdMicro < old.usdMicro || (p.scope === "project" && old.usdMicro <= 0);
  },
  async plan(p, ctx) {
    const d = await describe(p, ctx);
    const none = p.scope === "project" && d.next.usdMicro <= 0;
    const ask = none
      ? `Remove ${d.what}? Only the monthly cap limits its spending then.`
      : `${
          d.next.usdMicro > d.old.usdMicro && !(p.scope === "project" && d.old.usdMicro <= 0)
            ? "Raise"
            : d.next.usdMicro < d.old.usdMicro
              ? "Lower"
              : "Set"
        } ${d.what} to ${formatUsd(d.next.usdMicro)}${d.untilText ? ` until ${d.untilText}` : ""}?`;
    return buildCard({
      command: "budget.set",
      what: d.what,
      oldValue: d.amount(d.old.usdMicro),
      newValue: d.amount(d.next.usdMicro),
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
    });
  },
  async run(p, ctx): Promise<CommandOutcome> {
    const d = await describe(p, ctx);
    const author = authorOf(ctx);
    if (p.scope === "month") {
      await patchHumanPrefs(
        ctx.store,
        ctx.humanId,
        {},
        { monthly_cap_usd_micro: d.next.usdMicro, ...author },
      );
      const woken = await wakeAfterLimit(ctx, null);
      return {
        before: {
          scope: "month",
          monthly_cap_usd_micro: d.human.monthly_cap_usd_micro,
        },
        after: {
          scope: "month",
          monthly_cap_usd_micro: d.next.usdMicro,
        },
        sentence: withWoken(d.sentence, woken),
        projectId: null,
      };
    }
    const project = (d.resolved as ResolvedProject).project;
    if (p.scope === "project") {
      await ctx.store.project.update(project.id, project.version, {
        budget_usd_micro: d.next.usdMicro,
        ...author,
      });
      const woken = await wakeAfterLimit(ctx, project.id);
      return {
        before: {
          scope: "project",
          project_id: project.id,
          budget_usd_micro: project.budget_usd_micro,
        },
        after: {
          scope: "project",
          project_id: project.id,
          budget_usd_micro: d.next.usdMicro,
        },
        sentence: withWoken(d.sentence, woken),
        projectId: project.id,
      };
    }
    if (p.until) {
      const previous = overrideOf(project);
      const override: SessionBudgetOverride = {
        cap_usd_micro: d.next.usdMicro,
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
    const previous = project.settings[SESSION_CAP_KEY];
    await patchProjectSettings(
      ctx.store,
      project.id,
      { [SESSION_CAP_KEY]: d.next.usdMicro },
      author,
    );
    return {
      before: {
        scope: "session",
        project_id: project.id,
        [SESSION_CAP_KEY]: typeof previous === "number" ? previous : null,
      },
      after: { scope: "session", project_id: project.id, [SESSION_CAP_KEY]: d.next.usdMicro },
      sentence: d.sentence,
      projectId: project.id,
    };
  },
  /** A limit set again since is never written over: the Undo says what the limit is now. */
  async undoBlocked(_p, _before, after, ctx) {
    const a = asObject(after);
    const human = await ctx.store.human.mustGet(ctx.humanId);
    /** What to say of a limit that is not what this change made it; null when it still is. */
    const compare = (what: string, now: number, set: unknown): string | null =>
      typeof set !== "number" || now === set
        ? null
        : `${what} is ${now > 0 ? formatUsd(now) : "no budget"} now, not the ${formatUsd(set)} of this change: it was changed again since`;
    if (a.scope === "month")
      return compare("The monthly cap", human.monthly_cap_usd_micro, a.monthly_cap_usd_micro);
    const project =
      typeof a.project_id === "string" ? await ctx.store.project.get(a.project_id) : undefined;
    if (!project) return null;
    if (a.scope === "project")
      return compare(
        `The project budget for ${project.name}`,
        project.budget_usd_micro,
        a.budget_usd_micro,
      );
    const what = `The session budget for ${project.name}`;
    const now = project.settings[SESSION_CAP_KEY];
    if (SESSION_CAP_KEY in a)
      return compare(what, typeof now === "number" ? now : 0, a[SESSION_CAP_KEY]);
    // A budget for a time that has run out left nothing behind to write over.
    const forNow = overrideOf(project);
    return forNow
      ? compare(what, forNow.cap_usd_micro, asObject(a[SESSION_OVERRIDE_KEY]).cap_usd_micro)
      : null;
  },
  // U-057: putting the old cap back is a raise when the change lowered it. A raise asks as
  // the forward change would (the monthly ceiling, or a cap above it: the paired device; a
  // cap within it: a yes); an undo that lowers acts at once.
  async undoRisk(_p, before, _after, ctx): Promise<Risk> {
    const b = asObject(before);
    const human = await ctx.store.human.mustGet(ctx.humanId);
    const ceiling = monthlyCeilingOf(human);
    if (b.scope === "month") {
      const restored = monthlyCeilingOf({
        monthly_cap_usd_micro: limitIn(b.monthly_cap_usd_micro),
      });
      return restored.usdMicro > ceiling.usdMicro ? "high" : "low";
    }
    const projectId = typeof b.project_id === "string" ? b.project_id : null;
    const project = projectId ? await ctx.store.project.get(projectId) : undefined;
    if (!project) return "low";
    const raise = (restored: number, current: number): Risk =>
      restored <= current ? "low" : restored > ceiling.usdMicro ? "high" : "medium";
    if (b.scope === "project") {
      const restored = limitIn(b.budget_usd_micro);
      // Back to no budget: nothing but the monthly cap limits it then, as when it is removed.
      if (restored <= 0) return project.budget_usd_micro > 0 ? "medium" : "low";
      return raise(restored, project.budget_usd_micro);
    }
    const current = await sessionBudgetOf(project, ctx);
    const settings: JsonObject = { ...project.settings };
    for (const key of [SESSION_OVERRIDE_KEY, SESSION_CAP_KEY]) {
      if (!(key in b)) continue;
      const v = b[key];
      if (v === null || v === undefined) delete settings[key];
      else settings[key] = v;
    }
    const restored = await sessionBudgetOf({ ...project, settings }, ctx);
    return raise(restored.usdMicro, current.usdMicro);
  },
  async undo(_p, before, after, ctx) {
    const b = asObject(before);
    const author = authorOf(ctx);
    if (b.scope === "month") {
      await patchHumanPrefs(
        ctx.store,
        ctx.humanId,
        {},
        { monthly_cap_usd_micro: limitIn(b.monthly_cap_usd_micro), ...author },
      );
      return;
    }
    const projectId = typeof b.project_id === "string" ? b.project_id : null;
    if (!projectId) return;
    if (b.scope === "project") {
      const project = await ctx.store.project.mustGet(projectId);
      await ctx.store.project.update(project.id, project.version, {
        budget_usd_micro: limitIn(b.budget_usd_micro),
        ...author,
      });
      return;
    }
    if (SESSION_OVERRIDE_KEY in b) {
      // Its time ran out while another budget for a time stands: that one stays.
      const now = overrideOf(await ctx.store.project.mustGet(projectId));
      const mine = overrideIn(asObject(after)[SESSION_OVERRIDE_KEY]);
      if (now && mine && now.expires_at !== mine.expires_at) return;
      await patchProjectSettings(
        ctx.store,
        projectId,
        { [SESSION_OVERRIDE_KEY]: overrideIn(b[SESSION_OVERRIDE_KEY]) as never },
        author,
      );
      return;
    }
    await patchProjectSettings(
      ctx.store,
      projectId,
      { [SESSION_CAP_KEY]: b[SESSION_CAP_KEY] },
      author,
    );
  },
};
