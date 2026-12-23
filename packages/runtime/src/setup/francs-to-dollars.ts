import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { DEFAULT_MONTHLY_CAP_USD, DEFAULT_SESSION_CAP_USD } from "@forerunner/billing";
import { formatAmount, formatUsd } from "@forerunner/billing/cents";
import { email as agentEmail } from "@forerunner/capabilities";
import {
  CHAT_ASK_ABOVE_DEFAULT_USD,
  CHAT_ASK_ABOVE_SETTING,
  SESSION_CAP_KEY,
  SESSION_OVERRIDE_KEY,
} from "@forerunner/commands";
import { type AppDirs, errorMessage, log } from "@forerunner/platform";
import {
  convertSessionCaps,
  francBudgets,
  type HumanRow,
  hasFrancSessions,
  type JsonObject,
  lastBookedFrancRate,
  type StateStore,
  storeConvertedBudget,
} from "@forerunner/state";
import { DOLLARS_NOTICE_KEY } from "../daemon/dollars-notice.ts";
import { DEFAULT_CALIBRATION_RUN_USD } from "../jobs/calibration.ts";
import { DEFAULT_HANDOVER_RUN_USD } from "../jobs/handover.ts";
import { convertRecords, limitInDollars } from "./francs-in-records.ts";
import { DEFAULT_PLAN_USD_MONTHLY } from "./plan-allowance.ts";
import { configPath, type SetupConfig } from "./wizard.ts";

/**
 * An install that counted in Swiss francs, turned into dollars once (ADR 0128, point 4).
 *
 * Before ADR 0128 every limit was the franc figure the person set, kept beside a dollar one built
 * at an exchange rate. This version reads the dollars only. As the daemon starts, each franc
 * figure still in the store or in `config.json` becomes dollars and is taken away in the same
 * step, so a second start finds none: the franc figure itself is the mark that something is left
 * to convert, and no flag can say otherwise. A new install never writes one.
 *
 * Dollars are the francs over the rate the app used, to the nearest cent. A limit still at the
 * figure the app came with keeps that number in dollars ("CHF 150.00" becomes "$150.00", the
 * usual limit now). What changed is told once, in the Inbox.
 */

/** The setting an install in francs could name its rate with; read here only. */
export const FRANCS_PER_DOLLAR_ENV = "FORERUNNER_CHF_PER_USD";
/** The rate such an install used when nothing named one. */
const USUAL_FRANCS_PER_DOLLAR = 0.8;
/** An allowance the app came with in an even earlier version, as dollars with no francs beside. */
const EARLIER_PLAN_DEFAULT_USD_MICRO = 50_000_000;
/**
 * The cap release 1.0.4 gave a new install: CHF 150.00 in whole dollars at 0.80, with no franc
 * figure beside it.
 */
const EARLIER_MONTHLY_CAP_USD_MICRO = 188_000_000;
/** Lines the notice shows before it counts the rest. */
const NOTICE_LINES = 12;

const MICRO = 1_000_000;
const ALLOWANCE = "Claude subscription allowance a month";

interface Converted {
  /** One line per limit a person can change: "Monthly spending cap: CHF 120.00 is now $150.00". */
  lines: string[];
  /** Task budgets of finished tasks, converted; told as a number, not one by one. */
  tasks: number;
  /** Questions about an amount in francs that still waited for a yes, taken back. */
  questions: string[];
}

type Franc = (francMicro: number, usualUsd?: number, rate?: number) => number;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const amount = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;

function rateOf(v: unknown): number | null {
  const n = typeof v === "string" ? Number(v.trim().replace(",", ".")) : v;
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null;
}

/** Converts what is left in francs; returns the person and the configuration in dollars. */
export async function francsToDollars(opts: {
  store: StateStore;
  human: HumanRow;
  agentId: string;
  config: SetupConfig | null;
  /** Where `config.json` is; null when the caller gave the configuration itself. */
  dirs: AppDirs | null;
  env: Record<string, string | undefined>;
}): Promise<{ human: HumanRow; config: SetupConfig | null }> {
  const said: Converted = { lines: [], tasks: 0, questions: [] };
  const rate =
    rateOf(opts.env[FRANCS_PER_DOLLAR_ENV]) ??
    (await lastBookedFrancRate(opts.store.db)) ??
    USUAL_FRANCS_PER_DOLLAR;
  const dollars: Franc = (francMicro, usualUsd, own) =>
    limitInDollars(francMicro, own ?? rate, usualUsd);
  const say = (what: string, francMicro: number, usdMicro: number) => {
    if (francMicro > 0)
      said.lines.push(`${what}: CHF ${formatAmount(francMicro)} is now ${formatUsd(usdMicro)}`);
  };

  const inConfig = configInDollars(opts.config, dollars);
  const human = await opts.store.transaction(async (tx) => {
    const mine = await convertPerson(tx, opts.human.id, dollars, say);
    const told = await convertBilling(
      tx,
      mine.human.id,
      opts.config,
      mine.wasInFrancs,
      dollars,
      say,
    );
    if (inConfig && !told) say(ALLOWANCE, inConfig.francMicro, inConfig.usdMicro);
    said.tasks = await convertProjects(tx, dollars, say);
    const inFrancs =
      mine.wasInFrancs || said.lines.length + said.tasks > 0 || (await hasFrancSessions(tx.db));
    await convertSessionCaps(tx.db, rate);
    if (inFrancs) said.questions = await convertRecords(tx, rate);
    await convertEmail(tx, opts.agentId, dollars, say);
    // With the figures, or not at all: what changed is never left untold.
    if (said.lines.length + said.tasks + said.questions.length > 0)
      await tell(tx, mine.human.id, opts.agentId, said, rate);
    return mine.human;
  });
  if (inConfig && opts.dirs) writeAllowance(opts.dirs, inConfig.subscription);
  if (said.lines.length + said.tasks > 0)
    log("dollars").info("limits set in francs are dollars now", {
      rate,
      limits: said.lines.length,
      taskBudgets: said.tasks,
    });
  return {
    human,
    config:
      opts.config && inConfig
        ? { ...opts.config, subscription: inConfig.subscription }
        : opts.config,
  };
}

type Say = (what: string, francMicro: number, usdMicro: number) => void;

/**
 * This person's monthly cap, "Chat asks first" and monthly calibration's cap. Another person on a
 * shared store has their own Forerunner, which converts theirs and tells them.
 */
async function convertPerson(
  tx: StateStore,
  humanId: string,
  dollars: Franc,
  say: Say,
): Promise<{ human: HumanRow; wasInFrancs: boolean }> {
  const human = await tx.human.mustGet(humanId);
  const {
    monthly_cap_chf_micro: cap,
    monthly_cap_default_usd_micro: _mark,
    ...prefs
  } = (human.notify_prefs ?? {}) as JsonObject;
  let francs = amount(cap);
  // The sessions tell release 1.0.4's own default from a cap of $188.00 set in dollars since.
  if (
    francs === null &&
    human.monthly_cap_usd_micro === EARLIER_MONTHLY_CAP_USD_MICRO &&
    (await hasFrancSessions(tx.db))
  )
    francs = DEFAULT_MONTHLY_CAP_USD * MICRO;
  const next: JsonObject = { ...prefs };
  let monthly = human.monthly_cap_usd_micro;
  // Every later daemon that counted in francs kept the cap's franc figure from its first start on,
  // so its absence says the person's other amounts are dollars already.
  if (francs !== null) {
    // A cap at 0 stays as it is stored.
    if (francs > 0) monthly = dollars(francs, DEFAULT_MONTHLY_CAP_USD);
    say("Monthly spending cap", francs, monthly);
    const above = amount(prefs[CHAT_ASK_ABOVE_SETTING]);
    if (above !== null && above > 0) {
      const micro = Math.round(above * MICRO);
      const usd = dollars(micro, CHAT_ASK_ABOVE_DEFAULT_USD);
      next[CHAT_ASK_ABOVE_SETTING] = usd / MICRO;
      say("Chat asks first above", micro, usd);
    }
  }
  const calibration = runCapIn(prefs.calibration, DEFAULT_CALIBRATION_RUN_USD, dollars, (f, u) =>
    say("Monthly critic calibration, at most", f, u),
  );
  if (calibration) next.calibration = calibration;
  if (francs === null && calibration === null) return { human, wasInFrancs: false };
  const saved = await tx.human.patch(human.id, {
    monthly_cap_usd_micro: monthly,
    notify_prefs: next,
  });
  return { human: saved, wasInFrancs: francs !== null };
}

/**
 * The subscription's allowance, an API key's monthly limit, and the starts kept for a reset;
 * returns whether the allowance was told.
 */
async function convertBilling(
  tx: StateStore,
  humanId: string,
  config: SetupConfig | null,
  wasInFrancs: boolean,
  dollars: Franc,
  say: Say,
): Promise<boolean> {
  let told = false;
  for (const row of await tx.billingSource.list({ human_id: humanId }, { limit: 1_000 })) {
    const { planChfMicro, monthlyChfMicro, ...limits } = row.limits as JsonObject;
    const plan = amount(planChfMicro);
    const monthly = amount(monthlyChfMicro);
    let changed = plan !== null || monthly !== null;
    if (plan !== null && plan > 0) {
      limits.planUsdMicro = dollars(plan, DEFAULT_PLAN_USD_MONTHLY);
      say(ALLOWANCE, plan, limits.planUsdMicro);
      told = true;
    } else if (
      wasInFrancs &&
      config?.subscription === undefined &&
      limits.planUsdMicro === EARLIER_PLAN_DEFAULT_USD_MICRO
    ) {
      limits.planUsdMicro = DEFAULT_PLAN_USD_MONTHLY * MICRO;
      changed = true;
    }
    if (monthly !== null && monthly > 0) {
      limits.monthlyUsdMicro = dollars(monthly);
      say(`${row.label}, at most a month`, monthly, limits.monthlyUsdMicro);
    }
    if (Array.isArray(limits.waiting)) {
      limits.waiting = limits.waiting.map((w) => {
        if (!isRecord(w) || !isRecord(w.kept) || amount(w.kept.budgetChfMicro) === null) return w;
        changed = true;
        const { budgetChfMicro, ...kept } = w.kept;
        const usd = dollars(amount(budgetChfMicro) ?? 0, DEFAULT_SESSION_CAP_USD);
        return { ...w, kept: { ...kept, ...(usd > 0 ? { budgetUsdMicro: usd } : {}) } };
      }) as never;
    }
    if (changed) await tx.billingSource.patch(row.id, { limits: limits as never });
  }
  return told;
}

/** Each project's budgets and its tasks'; returns how many finished tasks had one. */
async function convertProjects(tx: StateStore, dollars: Franc, say: Say): Promise<number> {
  const budgets = new Map((await francBudgets(tx.db, "project")).map((b) => [b.id, b]));
  for (const project of await tx.project.list({}, { limit: 10_000 })) {
    const {
      budget_chf_micro: _budget,
      session_cap_chf_micro: sessionCap,
      ...settings
    } = project.settings as JsonObject;
    let changed = _budget !== undefined || sessionCap !== undefined;
    const name = `"${project.name.replaceAll('"', "'")}"`;
    const budget = budgets.get(project.id);
    if (budget) {
      const usd = dollars(budget.francMicro);
      await storeConvertedBudget(tx.db, "project", project.id, usd);
      say(`${name}, project budget`, budget.francMicro, usd);
    }
    const cap = amount(sessionCap);
    if (cap !== null && cap > 0) {
      const usd = dollars(cap, DEFAULT_SESSION_CAP_USD);
      settings[SESSION_CAP_KEY] = usd;
      say(`${name}, budget per session`, cap, usd);
    }
    const override = settings[SESSION_OVERRIDE_KEY];
    if (isRecord(override) && "cap_chf_micro" in override) {
      const { cap_chf_micro: francs, rate_chf_per_usd: own, ...rest } = override;
      const micro = amount(francs) ?? 0;
      const usd = micro > 0 ? dollars(micro, undefined, rateOf(own) ?? undefined) : 0;
      settings[SESSION_OVERRIDE_KEY] = {
        ...rest,
        ...(usd > 0 ? { cap_usd_micro: usd } : {}),
      } as never;
      if (Date.parse(String(rest.expires_at)) > tx.clock.now())
        say(`${name}, budget per session for a time`, micro, usd);
      changed = true;
    }
    const handover = runCapIn(settings.handover, DEFAULT_HANDOVER_RUN_USD, dollars, (f, u) =>
      say(`${name}, monthly handover test, at most`, f, u),
    );
    if (handover) {
      settings.handover = handover;
      changed = true;
    }
    if (changed) await tx.project.patch(project.id, { settings });
  }
  const tasks = await francBudgets(tx.db, "task");
  let finished = 0;
  for (const budget of tasks) {
    const usd = dollars(budget.francMicro);
    await storeConvertedBudget(tx.db, "task", budget.id, usd);
    const task = await tx.task.get(budget.id);
    if (!task || ["done", "failed", "cancelled"].includes(task.status)) finished++;
    else say(`Task "${budget.name.replaceAll('"', "'")}"`, budget.francMicro, usd);
  }
  return finished;
}

/** A monthly job's value with its run's cap in dollars, or null when it held no francs. */
function runCapIn(
  value: unknown,
  usualUsd: number,
  dollars: Franc,
  say: (francMicro: number, usdMicro: number) => void,
): JsonObject | null {
  if (!isRecord(value) || !("budget_chf" in value)) return null;
  const { budget_chf: francs, ...rest } = value;
  const micro = Math.round((amount(francs) ?? 0) * MICRO);
  if (!(micro > 0)) return rest as JsonObject;
  const usd = dollars(micro, usualUsd);
  say(micro, usd);
  return { ...rest, budget_usd: usd / MICRO } as JsonObject;
}

/** The most one task that came by email may cost. */
async function convertEmail(
  tx: StateStore,
  agentId: string,
  dollars: Franc,
  say: Say,
): Promise<void> {
  for (const row of await tx.extension.list(
    { kind: agentEmail.EMAIL_EXTENSION_KIND },
    { limit: 1_000 },
  )) {
    const commands = (row.config as JsonObject | null)?.commands;
    if (!isRecord(commands) || !("perEmailCapChfMicro" in commands)) continue;
    const { perEmailCapChfMicro: francs, ...rest } = commands;
    const micro = amount(francs) ?? 0;
    const usd = dollars(micro, agentEmail.DEFAULT_PER_EMAIL_CAP_USD_MICRO / MICRO);
    await tx.extension.patch(row.id, {
      config: { ...row.config, commands: { ...rest, perEmailCapUsdMicro: usd } } as never,
    });
    if (row.name === agentEmail.emailExtensionName(agentId))
      say("Work from one email, at most", micro, usd);
  }
}

interface AllowanceInDollars {
  francMicro: number;
  usdMicro: number;
  subscription: SetupConfig["subscription"];
}

/** The allowance the configuration names in francs, in dollars; null when it names none. */
function configInDollars(config: SetupConfig | null, dollars: Franc): AllowanceInDollars | null {
  const kept = config?.subscription as Record<string, unknown> | undefined;
  if (!kept || !("planChfMonthly" in kept)) return null;
  const { planChfMonthly, ...rest } = kept;
  const francMicro = Math.round((amount(planChfMonthly) ?? 0) * MICRO);
  const usdMicro = dollars(francMicro, DEFAULT_PLAN_USD_MONTHLY);
  const subscription = francMicro > 0 ? { ...rest, planUsdMonthly: usdMicro / MICRO } : rest;
  return { francMicro, usdMicro, subscription: subscription as SetupConfig["subscription"] };
}

/** Writes the allowance to `config.json`, whole or not at all; the next start tries again. */
function writeAllowance(dirs: AppDirs, subscription: SetupConfig["subscription"]): void {
  const path = configPath(dirs);
  try {
    const file = JSON.parse(readFileSync(path, "utf8")) as SetupConfig;
    writeFileSync(`${path}.new`, `${JSON.stringify({ ...file, subscription }, null, 2)}\n`);
    renameSync(`${path}.new`, path);
  } catch (e) {
    log("dollars").warn("config.json still names the allowance in francs", {
      error: errorMessage(e),
    });
  }
}

/** The one notice: what each limit was, and what it is now. */
async function tell(
  store: StateStore,
  humanId: string,
  agentId: string,
  said: Converted,
  rate: number,
): Promise<void> {
  // A `config.json` that could not be written is converted again; it is not told again.
  const told = new Set<unknown>();
  for (const row of await store.humanRequest.list({ kind: "info" }, { limit: 10_000 })) {
    const card = row.change_card as JsonObject | null;
    if (card?.key === DOLLARS_NOTICE_KEY && Array.isArray(card.items))
      for (const item of card.items) told.add(item);
  }
  const lines = said.lines.filter((line) => !told.has(line));
  if (lines.length + said.tasks + said.questions.length === 0) return;
  const more = lines.length - NOTICE_LINES;
  const items = [
    ...lines.slice(0, NOTICE_LINES),
    ...(more > 0 ? [`and ${more} more, converted the same way`] : []),
    ...(said.tasks > 0
      ? [
          `${said.tasks} ${said.tasks === 1 ? "budget of a finished task" : "budgets of finished tasks"}, converted the same way`,
        ]
      : []),
    ...said.questions.map(
      (q) =>
        `Taken back, because it waited for your yes in francs: "${q}" Ask it again in dollars.`,
    ),
  ];
  const why = `Forerunner now counts in US dollars. ${items.join("; ")}.`;
  await store.humanRequest.insert({
    human_id: humanId,
    project_id: null,
    task_id: null,
    session_id: null,
    kind: "info",
    why,
    steps: [],
    options: [],
    blocking: false,
    risk: "low",
    change_card: { key: DOLLARS_NOTICE_KEY, items, francs_per_dollar: rate },
    author_agent: agentId,
  });
}
