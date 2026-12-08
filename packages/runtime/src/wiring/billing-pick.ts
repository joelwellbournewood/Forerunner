import { createHash } from "node:crypto";
import {
  BillingRouter,
  type BillingSource,
  type BillingSourceKind,
  type BillingSourceProbe,
  type BillingSourceStatus,
  billingOrderOf,
  type CredentialPolicy,
  credentialPolicyOf,
  DEFAULT_ROUTING_POLICY,
  grantOf,
  monthWindow,
  type RouteSkip,
  type RoutingPolicy,
  type StopReason,
  stopOf,
  type WhenStopped,
} from "@forerunner/billing";
import type { Clock } from "@forerunner/platform";
import { errorMessage, ForerunnerError, log, redact } from "@forerunner/platform";
import type { BillingSourceRow, JsonObject, StateStore } from "@forerunner/state";
import { BUDGET_FILL_CHF_PER_USD, budgetChfOfUsd } from "@forerunner/state/budget-chf";
import type { Vault } from "@forerunner/vault";
import { restUntil } from "../provider/usage-limit.ts";
import {
  type CredentialAbilities,
  type PlanUsage,
  type RunSwitch,
  TASK_NEEDS,
  type TaskBillingPick,
  type TaskBillingPort,
  type TaskBillingRequest,
  type TaskNeed,
  type TaskNeeds,
} from "../session/billing.ts";
import type { CredentialWait } from "../session/credential-wait.ts";
import {
  BILLING_REFUSED_AUDIT_TOOL,
  closeRefusedCards,
  fileRefusedCard,
  openRefusedCards,
} from "../session/credential-wait.ts";
import { refusalCategoryOf } from "../session/credential-words.ts";
import {
  chfPerUsdOfEnv,
  isEarlierDefault,
  PLAN_USD_MONTHLY_ENV,
  type PlanAllowance,
  resolvePlanAllowance,
} from "../setup/plan-allowance.ts";
import { SECRET_NAMES } from "../setup/wizard.ts";
import { stateSources } from "./billing-ports.ts";

/**
 * Per-task billing for the daemon (ADR 0044): the human's sources seeded from the vault, a
 * probe that reads the vault and the ledger, and the router's pick for one task.
 */

/** The plan share cap the seeded subscription row carries (the policy default, spec I.1). */
export const SEEDED_PLAN_SHARE_CAP = 0.95;

export interface SeedBillingSourcesOptions {
  store: Pick<StateStore, "billingSource">;
  vault: Pick<Vault, "has">;
  humanId: string;
  env?: NodeJS.ProcessEnv;
  /**
   * The subscription's plan allowance (`limits.planUsdMicro`; ADR 0044), resolved by the
   * caller from its inputs (`resolvePlanAllowance`: the composition's option, the
   * environment, `config.json`, else the default). Absent: the environment, else the default.
   */
  planAllowance?: PlanAllowance;
}

/**
 * The human's billing sources from what the vault holds: a `subscription` row for
 * `anthropic_subscription_token` and an `api_key` row for `anthropic_api_key`, both when both
 * exist (the router then picks per task), each once (a row whose `credential_ref` names the
 * secret is kept, enabled or not; the subscription row's `limits.planUsdMicro` follows the
 * allowance in force when the human set one, and gets the default only when it has none), a
 * `fake` row only when nothing else exists so the fake provider has a source, and an earlier
 * `fake` row disabled as soon as a real source is enabled (the router never bills real work
 * to a stand-in). Returns every row of the human after seeding.
 */
export async function seedBillingSources(
  opts: SeedBillingSourcesOptions,
): Promise<BillingSourceRow[]> {
  const { store, vault, humanId } = opts;
  const allowance =
    opts.planAllowance ??
    resolvePlanAllowance(
      [{ value: opts.env?.[PLAN_USD_MONTHLY_ENV], origin: "env" }],
      chfPerUsdOfEnv(opts.env ?? {}),
    );
  const existing = await store.billingSource.list({ human_id: humanId }, { limit: 100 });
  const byRef = (ref: string) => existing.find((r) => r.credential_ref === ref);
  const hasOauth = await vault.has(SECRET_NAMES.anthropicOauth);
  const hasKey = await vault.has(SECRET_NAMES.anthropic);
  const added: BillingSourceRow[] = [];
  const subscription = byRef(SECRET_NAMES.anthropicOauth);
  if (hasOauth && !subscription) {
    added.push(
      await store.billingSource.insert({
        human_id: humanId,
        kind: "subscription",
        label: "Claude subscription",
        credential_ref: SECRET_NAMES.anthropicOauth,
        limits: {
          planShareCap: SEEDED_PLAN_SHARE_CAP,
          planUsdMicro: allowance.usdMicro,
          // w8j-chf-budgets: the CHF set in Settings is the value kept (the store builds the USD).
          ...(allowance.chfMicro ? { planChfMicro: allowance.chfMicro } : {}),
        },
        enabled: true,
        priority: 1,
      }),
    );
  } else if (hasOauth && subscription) {
    // A human-set allowance wins over the row; the default only fills a row that has none
    // (a value edited on the row itself stands).
    const current = subscription.limits.planUsdMicro;
    const currentChf = subscription.limits.planChfMicro;
    // sk-carried-nc (W8j-rvcr-allowdefault): an earlier version's default (USD 50 with no CHF)
    // is not a value of the row's own: the CHF default replaces it, its USD at the day's rate.
    const hasOwn =
      typeof current === "number" && current > 0 && !isEarlierDefault(subscription.limits);
    const set = allowance.origin !== "default" || !hasOwn;
    // w8j-chf-budgets: an allowance set in CHF keeps its CHF on the row; one given in USD (a
    // flag, the environment, the default) drops a CHF an earlier Settings save left, so the
    // USD given is the one in force.
    if (
      set &&
      (allowance.usdMicro !== current || (allowance.chfMicro ?? null) !== (currentChf ?? null))
    ) {
      const { planChfMicro: _chf, ...rest } = subscription.limits;
      const patched = await store.billingSource.patch(subscription.id, {
        limits: {
          ...rest,
          planUsdMicro: allowance.usdMicro,
          ...(allowance.chfMicro ? { planChfMicro: allowance.chfMicro } : {}),
        },
      });
      existing[existing.indexOf(subscription)] = patched;
    }
  }
  if (hasKey && !byRef(SECRET_NAMES.anthropic)) {
    added.push(
      await store.billingSource.insert({
        human_id: humanId,
        kind: "api_key",
        label: "Anthropic API key",
        credential_ref: SECRET_NAMES.anthropic,
        limits: {},
        enabled: true,
        priority: 2,
      }),
    );
  }
  if (existing.length === 0 && added.length === 0) {
    added.push(
      await store.billingSource.insert({
        human_id: humanId,
        kind: "fake",
        label: "No credential (fake provider)",
        credential_ref: "none",
        limits: {},
        enabled: true,
        priority: 9,
      }),
    );
  }
  const realEnabled = [...existing, ...added].some((r) => r.kind !== "fake" && r.enabled);
  if (realEnabled) {
    for (const [i, row] of existing.entries()) {
      if (row.kind === "fake" && row.enabled) {
        existing[i] = await store.billingSource.patch(row.id, { enabled: false });
      }
    }
  }
  return [...existing, ...added];
}

/**
 * The daemon's probe: a source is available when the vault holds its credential (the fake
 * source needs none); a subscription reports the plan share this month, which is the larger
 * of the share the month's ledger rows carry (`MAX(plan_usage_share)`, what the last run or a
 * probe reported; only the rows since the allowance was last set in Settings, L4-creds-1) and
 * the month's API-equivalent spend over the source's allowance (`limits.planUsdMicro`) when it
 * has one; an API-style source reports the month's spend so
 * the router can apply `limits.monthlyUsdMicro`.
 */
export class VaultLedgerProbe implements BillingSourceProbe {
  constructor(
    private readonly deps: {
      /** `get` reads the credential a refusal named (U-078): a new one ends the mark. */
      vault: Pick<Vault, "has"> & Partial<Pick<Vault, "get">>;
      store: Pick<StateStore, "costLedger">;
      clock: Clock;
    },
  ) {}

  async status(source: BillingSource): Promise<BillingSourceStatus> {
    const checkedAt = this.deps.clock.nowIso();
    if (source.kind === "fake") return { available: true, checkedAt };
    let present = false;
    try {
      present = source.credentialRef ? await this.deps.vault.has(source.credentialRef) : false;
    } catch {
      present = false;
    }
    if (!present) {
      return {
        available: false,
        reason: `no credential ${source.credentialRef || "(none)"} in the vault`,
        checkedAt,
      };
    }
    const usage = await planUsageOf(this.deps.store, this.deps.clock, source);
    const resting = restingUntilOf(source, this.deps.clock.now());
    const refused = await refusedSince(source, this.deps.vault);
    return {
      available: true,
      checkedAt,
      monthSpentUsdMicro: usage.monthUsdMicro,
      ...(usage.share !== null ? { planUsageShare: usage.share } : {}),
      ...(resting ? { restingUntil: resting } : {}),
      ...(refused ? { refused } : {}),
    };
  }
}

/**
 * A credential's fingerprint for the refused mark (U-078): the first 16 hex characters of its
 * SHA-256. It tells "the credential that was refused" from "a new one" and is never the value.
 */
export function credentialFingerprint(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 16);
}

/**
 * When Anthropic refused the source's credential (`limits.refusedAt`, U-078), while the vault
 * still holds the credential that was refused; null when it is not refused, or a new credential
 * was saved since (whichever way: the app's setup, `fr setup`, another install's vault).
 */
export function refusedNow(
  source: Pick<BillingSource, "limits">,
  current: string | null | undefined,
): string | null {
  const at = source.limits.refusedAt;
  if (typeof at !== "string") return null;
  const key = source.limits.refusedKey;
  if (typeof key === "string" && typeof current === "string" && current)
    return credentialFingerprint(current) === key ? at : null;
  return at;
}

/** `refusedNow` with the vault's credential read (only for a source that carries the mark). */
export async function refusedSince(
  source: Pick<BillingSource, "limits" | "credentialRef">,
  vault: Partial<Pick<Vault, "get">>,
): Promise<string | null> {
  if (typeof source.limits.refusedAt !== "string") return null;
  const current =
    vault.get && source.credentialRef
      ? await vault.get(source.credentialRef).catch(() => null)
      : null;
  return refusedNow(source, current);
}

/**
 * The time a source rests until after a usage limit (`limits.restingUntil`, ADR 0100), when it
 * is still ahead of `nowMs`; null when the source does not rest (or no longer).
 */
export function restingUntilOf(
  source: Pick<BillingSource, "limits">,
  nowMs: number,
): string | null {
  const until = source.limits.restingUntil;
  if (typeof until !== "string") return null;
  const t = Date.parse(until);
  return Number.isFinite(t) && t > nowMs ? until : null;
}

/**
 * The person's order of their credentials (U-078, ADR 0100): `human.notify_prefs.billing_order`
 * as `settings.set billing_order` stores it, null when none is chosen (or it is malformed).
 */
export const BILLING_ORDER_SETTING = "billing_order";

export async function personOrderOf(
  store: Pick<StateStore, "human">,
  humanId: string,
): Promise<BillingSourceKind[] | null> {
  const human = await store.human.get(humanId).catch(() => null);
  return billingOrderOf(human?.notify_prefs?.[BILLING_ORDER_SETTING]);
}

/**
 * The person's credential policy (CE-1, ADR 0120), read at every pick so a change in Settings
 * applies to the next call: the stored preset, else their earlier choice read as one, else the
 * default preset (subscription first, then wait) for every call. There is no other order: the
 * non-task calls' own order (`CALL_FALLBACK_ORDER`, ADR 0098's API key first) is gone (the
 * owner's answer 4 of 2026-11-09).
 */
export async function policyOf(
  store: Pick<StateStore, "human">,
  humanId: string,
): Promise<CredentialPolicy> {
  const human = await store.human.get(humanId).catch(() => null);
  return credentialPolicyOf(human?.notify_prefs as Record<string, unknown> | null | undefined);
}

/** The audit row a rest after a usage limit writes (ADR 0100). */
export const BILLING_REST_AUDIT_TOOL = "billing.rest";

/**
 * What this install offers each credential (U-078, the chooser; ADR 0100 amended): the inputs of
 * `capabilitiesOf`, read by the composition (`RuntimeApp.chooserFacts`).
 */
export interface ChooserFacts {
  /** The loop driver's page reader is registered (`web_fetch`, unless `FORERUNNER_WEB_FETCH=off`). */
  webFetch: boolean;
  /**
   * Anthropic's web search on the API key ('web-search', the owner's decision of 2026-11-02): on
   * unless `FORERUNNER_WEB_SEARCH=off` or the account switched it off for every saved key (the
   * mark `wiring/web-search.ts` keeps on the key's billing source).
   */
  keySearch: boolean;
  /**
   * The account switched web search off for every saved API key (the mark a refusal leaves;
   * `keySearch` is then false): only the words read it, to say why ('web-search', review).
   */
  keySearchOff?: boolean;
  /**
   * Forerunner's page reader on the subscription ('sites', the owner's decision of 2026-11-02):
   * offered through the Agent SDK's tool server wherever the page reader is registered.
   */
  subscriptionPages: boolean;
  /** `cc:Bash` on the SDK path (`FORERUNNER_SDK_HOST_COMMANDS`): commands outside the sandbox. */
  hostCommands: boolean;
  /** Whether the Docker sandbox is ready (null: not known); only the words read it. */
  dockerReady?: boolean | null;
}

/**
 * The facts of an install with nothing switched (the page reader and web search on the API key,
 * no host commands).
 */
export const DEFAULT_CHOOSER_FACTS: ChooserFacts = Object.freeze({
  webFetch: true,
  keySearch: true,
  subscriptionPages: true,
  hostCommands: false,
  dockerReady: null,
});

/**
 * What a credential can do for a task on this install (U-078, the owner's decision of
 * 2026-11-02): the one place 'web-search' and 'sites' change for their kind.
 *
 * - **API key** (and plan credits; the loop driver): reads web pages when the page reader is on,
 *   searches with Anthropic's web search beside it unless search is switched off ('web-search',
 *   `keySearch`; never without the page reader, since a search result alone sources nothing),
 *   runs commands in the sandbox (Docker for a full review, which waits for it; ADR 0101), and
 *   can ask the person (`ask_person`, ADR 0095).
 * - **Claude subscription** (Claude Code through the Agent SDK): searches the web, opens no page
 *   until 'sites' lands (the hooks refuse every page: an entry's domain list is empty), runs no
 *   command unless host commands are on (no sandbox lease covers the subprocess), and cannot ask
 *   the person while it works (it lists its questions in its report).
 * - **fake** (an install without credentials): the loop driver, as the API key, without search
 *   (the stand-in model runs no server tool).
 */
export function capabilitiesOf(kind: BillingSourceKind, facts: ChooserFacts): CredentialAbilities {
  if (kind === "subscription")
    return {
      webRead: facts.subscriptionPages,
      // 'sites': Claude Code's search is offered only beside the page reader, as on the key: a
      // search result alone sources nothing.
      webSearch: facts.subscriptionPages,
      commands: facts.hostCommands,
      askPerson: false,
    };
  return {
    webRead: facts.webFetch,
    // A search is offered only beside the page reader: a result alone sources nothing.
    webSearch: kind !== "fake" && facts.keySearch && facts.webFetch,
    commands: true,
    askPerson: true,
  };
}

/**
 * How well a credential meets a task's hard needs, as a list compared item by item (higher is
 * better): how many it meets, then page reading, then search, then asking, then commands (the
 * owner's rule: "ranked by what it can do when none can do everything").
 */
export function needsScore(abilities: CredentialAbilities, needs: TaskNeeds): number[] {
  const met = (n: TaskNeed) => (needs.hard.includes(n) && abilities[n] ? 1 : 0);
  return [needs.hard.filter((n) => abilities[n]).length, ...TASK_NEEDS.map(met)];
}

function compareScores(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (b[i] ?? 0) - (a[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/**
 * The items grouped by how well their credential meets the task's hard needs, best first (U-078):
 * the first group meets every hard need when any credential does. The person's order decides
 * inside a group; a later group is used only when no credential of the earlier ones can serve.
 * Without hard needs: one group, the order alone.
 */
export function groupByNeeds<T>(
  items: readonly T[],
  kindOf: (item: T) => BillingSourceKind,
  needs: TaskNeeds | undefined,
  facts: ChooserFacts,
): T[][] {
  if (!needs || needs.hard.length === 0 || items.length === 0) return [[...items]];
  const scored = items.map((item) => ({
    item,
    score: needsScore(capabilitiesOf(kindOf(item), facts), needs),
  }));
  const scores = [...new Set(scored.map((s) => s.score.join(",")))]
    .map((k) => k.split(",").map(Number))
    .sort(compareScores);
  return scores.map((score) =>
    scored.filter((s) => s.score.join(",") === score.join(",")).map((s) => s.item),
  );
}

/**
 * The credential a task runs on among the saved kinds (in the person's order, first used first),
 * and what that means (U-078): the first kind of the best group, the person's first choice, the
 * hard needs only the chosen one meets (`onlyIt`, said when it is not the first choice), the hard
 * needs it lacks (`lacks`: none meets them all) and the needs that only make the work better
 * that it lacks (`lost`). Null without a saved kind. Availability (a rest, a refusal, a cap) is
 * the router's; this is what each can do.
 */
export interface CredentialChoice {
  kind: BillingSourceKind;
  first: BillingSourceKind;
  /** What the chosen credential can do here, and the task's hard needs. */
  can: CredentialAbilities;
  hard: readonly TaskNeed[];
  onlyIt: TaskNeed[];
  lacks: TaskNeed[];
  lost: TaskNeed[];
}

export function chooseAmong(
  kindsInOrder: readonly BillingSourceKind[],
  needs: TaskNeeds,
  facts: ChooserFacts,
): CredentialChoice | null {
  const first = kindsInOrder[0];
  if (!first) return null;
  const kind = groupByNeeds(kindsInOrder, (k) => k, needs, facts)[0]?.[0] ?? first;
  return describeChoice(kind, first, needs, facts);
}

/** `CredentialChoice` for a credential the router picked (its reason in the audit row). */
export function describeChoice(
  kind: BillingSourceKind,
  first: BillingSourceKind,
  needs: TaskNeeds,
  facts: ChooserFacts,
): CredentialChoice {
  const can = capabilitiesOf(kind, facts);
  const firstCan = capabilitiesOf(first, facts);
  return {
    kind,
    first,
    can,
    hard: needs.hard,
    onlyIt: kind === first ? [] : needs.hard.filter((n) => can[n] && !firstCan[n]),
    lacks: needs.hard.filter((n) => !can[n]),
    lost: needs.better.filter((n) => !can[n]),
  };
}

/** This month's ledger facts for a source (see `VaultLedgerProbe`). */
export async function planUsageOf(
  store: Pick<StateStore, "costLedger">,
  clock: Clock,
  source: BillingSource,
  policy: RoutingPolicy = DEFAULT_ROUTING_POLICY,
): Promise<PlanUsage> {
  const sum = await store.costLedger.sum({
    billingSourceId: source.id,
    ...monthWindow(clock.now()),
  });
  const allowance =
    typeof source.limits.planUsdMicro === "number" && source.limits.planUsdMicro > 0
      ? source.limits.planUsdMicro
      : null;
  // l4-cred-engine L4-creds-1 (CE-6, U-052): the shares the rows carry were worked out with the
  // allowance of their day, so once the person sets the allowance again (Settings,
  // `limits.planAllowanceSetAt`) only the rows since then count as reported; the month's spend
  // over the allowance in force now still counts whole. Before, the largest share of the month
  // held the share's stop until the month's end whatever the person raised the allowance to.
  const setAt = source.limits.planAllowanceSetAt;
  const window = monthWindow(clock.now());
  const since =
    typeof setAt === "string" && setAt > window.from && setAt < window.to ? setAt : null;
  const reportedSum = since
    ? await store.costLedger.sum({ billingSourceId: source.id, from: since, to: window.to })
    : sum;
  const reported =
    typeof reportedSum.plan_usage_share === "number" ? reportedSum.plan_usage_share : null;
  const estimated = allowance ? sum.usd_micro / allowance : null;
  const share =
    reported === null && estimated === null
      ? null
      : Math.round(Math.max(reported ?? 0, estimated ?? 0) * 1_000_000) / 1_000_000;
  return {
    share,
    monthUsdMicro: sum.usd_micro,
    ...(sum.entries > 0 && (sum.chf_micro > 0 || sum.usd_micro === 0)
      ? { monthChfMicro: sum.chf_micro }
      : {}),
    allowanceUsdMicro: allowance,
    cap: source.limits.planShareCap ?? policy.planShareCap,
  };
}

/**
 * The routing policy of this install: the package default, with subscriptions allowed off
 * the PC only on the human's personal runner (the PC itself is always theirs).
 */
export function pcRoutingPolicy(
  personalRunner: boolean,
  base: RoutingPolicy = DEFAULT_ROUTING_POLICY,
): RoutingPolicy {
  return personalRunner ? { ...base, subscriptionOnCloudRunner: "always" } : base;
}

export interface RouterTaskBillingOptions {
  /**
   * `human` for the person's order, `auditLog` for the rest's and the refusal's audit rows (ADR
   * 0100), `humanRequest` for the refused credential's one card (U-078).
   */
  store: Pick<StateStore, "billingSource" | "costLedger" | "human" | "auditLog"> &
    Partial<Pick<StateStore, "humanRequest">>;
  /** `get` (optional) fingerprints a refused credential, so a new one ends the mark (U-078). */
  vault: Pick<Vault, "has"> & Partial<Pick<Vault, "get">>;
  clock: Clock;
  /** The human whose sources this install pays with (the daemon's human). */
  humanId: string;
  /** Whether this install is that human's own runner (the PC: true). */
  personalRunner?: boolean;
  /** Test seam: the probe in place of the vault-and-ledger one. */
  probe?: BillingSourceProbe;
  /** Test seam: the policy in place of `pcRoutingPolicy`. */
  policy?: RoutingPolicy;
  /**
   * What this install offers each credential (U-078, `capabilitiesOf`), read at every pick; the
   * composition passes its page reader and host-commands flags. Absent: `DEFAULT_CHOOSER_FACTS`.
   */
  facts?: () => ChooserFacts;
  /**
   * CE-7 (ADR 0120): under 'Subscription first, then ask', work that waits on a stopped first
   * choice while another credential can serve now asks the person once per stop: the
   * composition files the one card (`ensureAskCard`, behind `limits.asking`).
   */
  ask?: (stop: {
    sourceId: string;
    stopKey: string;
    kind: BillingSourceKind;
    reason: StopReason;
    until: string | null;
    projectId: string;
  }) => Promise<void>;
}

/**
 * `BillingRouter.pick` for one task on this install (ADR 0044). Inputs: the runner kind and
 * whether it is the human's personal runner (policy), the agent's owner against the daemon's
 * human (another human's agent never sees a subscription: the row is withheld before the
 * router runs and reported as skipped `other_human`), and the plan share from the ledger
 * against the caps (the probe). A subscription pick names the "sdk" driver, everything else
 * the "loop" driver.
 */
export class RouterTaskBilling implements TaskBillingPort {
  private readonly logger = log("billing-pick");
  private readonly policy: RoutingPolicy;
  private readonly probe: BillingSourceProbe;
  private readonly sources: (humanId: string) => Promise<BillingSource[]>;
  /** What this install offers each credential now (U-078). */
  readonly facts: () => ChooserFacts;

  constructor(private readonly opts: RouterTaskBillingOptions) {
    this.facts = opts.facts ?? (() => DEFAULT_CHOOSER_FACTS);
    this.policy = opts.policy ?? pcRoutingPolicy(opts.personalRunner ?? true);
    this.probe =
      opts.probe ??
      new VaultLedgerProbe({ vault: opts.vault, store: opts.store, clock: opts.clock });
    this.sources = stateSources(opts.store as StateStore);
  }

  /**
   * R-inboxperf (d1109-cred-screens, CS-4): this billing for one request that reads the saved
   * credentials several times (GET /inbox: the plan tasks' runs-on lines and the card's foot
   * line): the vault is asked at most once per credential for the view's life. Not for a run's
   * pick; a read for a figure of the same view (`readOnly`: the plan card's helper room) may.
   */
  withVaultMemo(): RouterTaskBilling {
    const vault = this.opts.vault;
    const seen = new Map<string, Promise<boolean>>();
    const has = (name: string): Promise<boolean> => {
      let known = seen.get(name);
      if (!known) {
        known = vault.has(name);
        seen.set(name, known);
      }
      return known;
    };
    return new RouterTaskBilling({
      ...this.opts,
      vault: { has, ...(vault.get ? { get: (name: string) => vault.get?.(name) } : {}) } as Pick<
        Vault,
        "has"
      > &
        Partial<Pick<Vault, "get">>,
    });
  }

  async pick(req: TaskBillingRequest): Promise<TaskBillingPick> {
    const all = await this.sources(this.opts.humanId);
    const withheld: RouteSkip[] = [];
    const ownAgent = req.agentOwnerHumanId === this.opts.humanId;
    // A `fake` row is the stand-in of an install without credentials: beside a real source it
    // is never a candidate, so a subscription at its cap and an API key at its limit end in
    // "no source" rather than real work billed to a row that is no credential.
    const realSource = all.some((s) => s.kind !== "fake");
    const candidates = all.filter((s) => {
      if (s.kind === "subscription" && !ownAgent) {
        withheld.push({
          sourceId: s.id,
          kind: s.kind,
          code: "other_human",
          reason:
            "the agent belongs to another human; a subscription is only used for its owner's agent",
        });
        return false;
      }
      if (s.kind === "fake" && realSource) {
        withheld.push({
          sourceId: s.id,
          kind: s.kind,
          code: "unavailable",
          reason:
            "a fake source is a stand-in for an install without credentials; never used beside a real source",
        });
        return false;
      }
      return true;
    });
    // The person's credential policy (CE-1, CE-3, ADR 0120), read at every pick so a change in
    // Settings applies to the next call: one order and one rule at a stop for every purpose
    // (task runs, the critic, planning, the task check, chat, the background jobs).
    const policy = await policyOf(this.opts.store, this.opts.humanId);
    const order = policy.rule.order;
    const purpose = req.purpose ?? "session";
    // The rule at a stop: the request's own (a one-off "Use API key" in chat moves that one call,
    // never a background job's), else the person's; an older caller's `waitOnRest` reads as wait.
    const whenStopped: WhenStopped =
      req.allowSwitch && purpose !== "batch"
        ? "next"
        : (req.whenStopped ?? (req.waitOnRest ? "wait" : policy.rule.whenStopped));
    // CE-3: a source this very call saw stop goes to the router as held (it waits under 'wait'
    // and 'ask'), never withheld before it, so the hold can see it.
    const heldNow = [...(req.exclude ?? [])];
    // The chooser (U-078, the owner's decision of 2026-11-02): what the task needs against what
    // each credential can do here. The credentials that meet every hard need come first and the
    // person's order decides among them; another group only when none of the first can serve now
    // for a reason that is no stop (none saved, one turned off). At a stop the work waits for it,
    // under every rule (CE-3: before, 'use the other one' dropped a research task onto a
    // credential that cannot read pages here, against what the plan card said), and a group the
    // person's policy does not let serve makes the work wait too, with reason `needs`.
    const facts = this.facts();
    const groups = groupByNeeds(candidates, (s) => s.kind, req.needs, facts);
    const passed: RouteSkip[] = [];
    let decision: Awaited<ReturnType<BillingRouter["pick"]>> | null = null;
    let failed: ForerunnerError | null = null;
    for (const [i, group] of groups.entries()) {
      const router = new BillingRouter({ probe: this.probe, sources: group, policy: this.policy });
      try {
        decision = await router.pick({
          humanId: this.opts.humanId,
          agentId: req.agentId,
          runner: req.runner,
          purpose,
          modelTier: req.modelTier,
          order,
          kinds: policy.rule.kinds,
          whenStopped,
          heldNow,
          nowMs: this.opts.clock.now(),
        });
        break;
      } catch (e) {
        if (!(e instanceof ForerunnerError) || e.code !== "unavailable") throw e;
        const details = (e.details ?? {}) as { waitFor?: unknown; skipped?: RouteSkip[] };
        // 'Wait' and 'Ask' hold to the first choice that can do the task: nothing moves to a
        // group that can do less of it.
        if (details.waitFor) throw withSkipped(e, [...passed, ...(details.skipped ?? [])]);
        const skips = details.skipped ?? [];
        // CE-3: a group that cannot do less only when nothing in this one is stopped, or left out
        // by the person's policy: the work waits with reason `needs` (the plan card's "only it
        // can" stays true).
        const more = groups.length > i + 1 && req.needs && req.needs.hard.length > 0;
        const stopped = skips.find((s) => STOP_CODES.has(s.code));
        const left = skips.find((s) => s.code === "policy");
        if (more && (stopped || left)) {
          const at = stopped ?? left;
          // l4-cred-screens (L4-creds-16): what only this credential can do here, so the row
          // says why the work waits for it ("only it can read web pages here").
          const can = capabilitiesOf(at?.kind ?? "api_key", facts);
          const others = groups.slice(i + 1).flatMap((g) => g.map((s) => s.kind));
          const onlyIt = (req.needs?.hard ?? []).filter(
            (n) => can[n] && others.every((k) => !capabilitiesOf(k, facts)[n]),
          );
          throw new ForerunnerError(
            "unavailable",
            `the credential that can do this ${purpose} work cannot serve now; waiting for it`,
            {
              details: {
                skipped: [...passed, ...skips] as never,
                waitFor: {
                  sourceId: stopped ? at?.sourceId : "",
                  kind: at?.kind ?? "api_key",
                  reason: "needs",
                  until: stopped?.until ?? null,
                  stopKey: stopped ? `needs:${stopped.sourceId}:${stopped.until ?? ""}` : "needs",
                  ask: false,
                  ...(stopped ? { stop: STOP_REASON_OF[stopped.code] } : {}),
                  ...(onlyIt.length ? { needs: onlyIt } : {}),
                } as never,
              },
            },
          );
        }
        passed.push(...skips);
        failed = e;
      }
    }
    if (!decision) {
      throw failed
        ? withSkipped(failed, passed)
        : new ForerunnerError("unavailable", `no billing source available for ${purpose} work`, {
            details: { skipped: passed as never },
          });
    }
    const skipped = [...withheld, ...passed, ...decision.skipped];
    let reason = decision.reason;
    if (req.needs && (req.needs.hard.length || req.needs.better.length)) {
      const kinds = [...new Set(candidates.map((s) => s.kind))].sort(
        (a, b) =>
          kindRank(a, order, this.policy, purpose) - kindRank(b, order, this.policy, purpose),
      );
      const said = choiceReason(
        describeChoice(decision.source.kind, kinds[0] ?? decision.source.kind, req.needs, facts),
      );
      if (said) reason += `; ${said}`;
    }
    if (withheld.length) {
      reason += `; withheld ${withheld.map((s) => `${s.kind} ${s.sourceId}: ${s.reason}`).join(", ")}`;
    }
    const plan =
      decision.source.kind === "subscription"
        ? await planUsageOf(this.opts.store, this.opts.clock, decision.source, this.policy)
        : null;
    const driver = decision.source.kind === "subscription" ? "sdk" : "loop";
    const fields = {
      sourceId: decision.source.id,
      kind: decision.source.kind,
      driver,
      agentId: req.agentId,
      runner: req.runner,
      ...(plan?.share !== null && plan !== null ? { planUsageShare: plan.share } : {}),
    };
    // A read for a figure (the helper room the Start dialog checks) bills no run: it is no pick.
    if (req.readOnly) this.logger.debug("billing source read for a figure", fields);
    else this.logger.info("billing source picked", fields);
    return { source: decision.source, driver, reason, skipped, plan };
  }

  /**
   * The credential kinds a task of the human's own agent could run on here, in the order a task
   * pick uses (the person's, else the session policy's), first used first (U-078: the plan card,
   * New task and Settings say where work runs from this): enabled sources whose credential the
   * vault holds; never the fake stand-in. A rest or a refusal does not take a kind out: what each
   * can do is the chooser's question, whether it can serve now the router's.
   */
  async savedKinds(): Promise<BillingSourceKind[]> {
    const kinds: BillingSourceKind[] = [];
    for (const s of await this.sources(this.opts.humanId)) {
      if (s.kind === "fake" || kinds.includes(s.kind) || !s.credentialRef) continue;
      if (await this.opts.vault.has(s.credentialRef).catch(() => false)) kinds.push(s.kind);
    }
    const order = (await policyOf(this.opts.store, this.opts.humanId)).rule.order;
    return kinds.sort(
      (a, b) =>
        kindRank(a, order, this.policy, "session") - kindRank(b, order, this.policy, "session"),
    );
  }

  /**
   * CE-2: the stop a source is at now (its usage limit, a refusal, the share, a key's monthly
   * cap) with its key, as the router reads it; null when it is not stopped (or gone).
   */
  async currentStopOf(
    sourceId: string,
  ): Promise<{ reason: StopReason; until: string | null; stopKey: string } | null> {
    const source = (await this.sources(this.opts.humanId)).find((s) => s.id === sourceId);
    if (!source) return null;
    const status = await this.probe.status(source);
    if (!status.available) return null;
    return stopOf(source, status, this.opts.clock.now(), this.policy.planShareCap);
  }

  /**
   * C5-left-1 (CE-11): the switch `pick` makes: the person's first choice is stopped now and the
   * pick went to another kind (by the policy's 'next', or the person's yes for this stop: a
   * grant on the stopped source). Null when the pick is the first choice or the first serves.
   */
  async switchOf(pick: TaskBillingPick): Promise<RunSwitch | null> {
    const first = await this.firstChoiceStop();
    if (!first || first.kind === pick.source.kind || !first.stopKey) return null;
    const row = await this.opts.store.billingSource.get(first.sourceId).catch(() => null);
    const grant = grantOf((row?.limits as JsonObject | undefined)?.grant);
    const reason = first.reason === "needs" ? (first.stop ?? "limit") : first.reason;
    return {
      from: first.kind,
      fromSourceId: first.sourceId,
      to: pick.source.kind,
      toSourceId: pick.source.id,
      stop: reason === "refused" || reason === "share" || reason === "key_month" ? reason : "limit",
      until: first.until ?? null,
      stopKey: first.stopKey,
      by:
        grant && grant.stopKey === first.stopKey && grant.to === pick.source.kind
          ? "grant"
          : "policy",
    };
  }

  /**
   * CE-9, CE-11: the person's first choice (the first saved kind of their policy's order) when it
   * is stopped now, as a wait (whatever a grant or 'next' lets serve meanwhile); null when it
   * serves, or nothing is saved.
   */
  async firstChoiceStop(): Promise<CredentialWait | null> {
    const policy = await policyOf(this.opts.store, this.opts.humanId);
    const sources = (await this.sources(this.opts.humanId)).filter((s) => s.kind !== "fake");
    for (const kind of policy.rule.order) {
      const [first] = sources
        .filter((s) => s.kind === kind)
        .sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));
      if (!first || !(await this.opts.vault.has(first.credentialRef).catch(() => false))) continue;
      const stop = await this.currentStopOf(first.id);
      return stop
        ? {
            reason: stop.reason,
            sourceId: first.id,
            kind: first.kind,
            until: stop.until,
            stopKey: stop.stopKey,
            ...(policy.rule.whenStopped === "ask" ? { ask: true } : {}),
          }
        : null;
    }
    return null;
  }

  /**
   * R-runsonrefused: the saved credentials that cannot serve now, by kind (the first source of a
   * kind decides): refused (its refusal stands for the credential the vault holds) or resting
   * (until its reset). `savedKinds` keeps them on purpose (what each can do is the chooser's
   * question); the runs-on words ask this, so they never promise a credential that waits.
   */
  async blockedKinds(): Promise<Map<BillingSourceKind, CredentialWait>> {
    const out = new Map<BillingSourceKind, CredentialWait>();
    const now = this.opts.clock.now();
    for (const s of await this.sources(this.opts.humanId)) {
      if (s.kind === "fake" || out.has(s.kind) || !s.credentialRef) continue;
      if (await refusedSince(s, this.opts.vault)) {
        out.set(s.kind, { reason: "refused", sourceId: s.id, kind: s.kind, until: null });
        continue;
      }
      const until = restingUntilOf(s, now);
      if (until) out.set(s.kind, { reason: "limit", sourceId: s.id, kind: s.kind, until });
    }
    return out;
  }

  /**
   * The source met its provider's usage limit (ADR 0100): `limits.restingUntil` on its row
   * (the reported reset when it is ahead, else an hour), so every later pick, after a restart
   * too, skips it with `cooldown` until then; one `billing.rest` audit row. Returns the time.
   */
  async rest(sourceId: string, resetAt: string | undefined, why: string): Promise<string> {
    const until = restUntil(resetAt, this.opts.clock.now());
    const row = await updateSourceLimits(this.opts.store, sourceId, (limits) => ({
      ...limits,
      restingUntil: until,
    }));
    this.logger.warn("billing source rests after a usage limit", { sourceId, until });
    await this.opts.store.auditLog
      .append({
        tool: BILLING_REST_AUDIT_TOOL,
        allowed: true,
        human_id: this.opts.humanId,
        input_summary: JSON.stringify({
          sourceId,
          kind: row?.kind ?? null,
          resetAt: resetAt ?? null,
        }),
        result_summary: `rests until ${until}: ${why}`.slice(0, 500),
        occurred_at: this.opts.clock.nowIso(),
      })
      .catch(() => undefined);
    return until;
  }

  /**
   * Anthropic refused the source's credential (U-078: a 401 or 403 key, an expired sign-in):
   * `limits.refusedAt` with the refused credential's fingerprint, so every later pick skips it
   * (`refused`) until a new one is saved, after a restart too; one `billing.refused` audit row;
   * and one Inbox card per credential ("Anthropic refused your API key. Save a new one in
   * Settings."), filed once while the mark stands. A second refusal of the same credential
   * changes nothing.
   */
  async refuse(sourceId: string, why: string): Promise<void> {
    const row = await this.opts.store.billingSource.get(sourceId);
    if (!row) return;
    const current =
      this.opts.vault.get && row.credential_ref
        ? await this.opts.vault.get(row.credential_ref).catch(() => null)
        : null;
    const fingerprint = current ? credentialFingerprint(current) : undefined;
    const known = (limits: JsonObject) =>
      typeof limits.refusedAt === "string" &&
      (fingerprint === undefined || limits.refusedKey === fingerprint);
    const words = redact(current ? why.split(current).join("[REDACTED]") : why).slice(0, 300);
    // CE-8: the refusal's category, never the provider's words, is what the card shows.
    const category = refusalCategoryOf(row.kind, why);
    let marked = false;
    if (!known(row.limits as JsonObject))
      await updateSourceLimits(this.opts.store, row.id, (limits) => {
        // Another refusal of the same credential may have marked it meanwhile.
        marked = !known(limits);
        const at = this.opts.clock.nowIso();
        return marked
          ? {
              ...limits,
              refusedAt: at,
              ...(fingerprint ? { refusedKey: fingerprint } : {}),
              refusedWhy: words,
              refusedCategory: category,
              // CE-8: the one card is filed by the writer that set this mark, so two refusals
              // at the same instant (a task run and a chat call on one key) file one card.
              refusedCard: { refusedAt: at, open: true },
            }
          : null;
      });
    if (marked) {
      this.logger.warn("billing source refused: its credential was not accepted", {
        sourceId,
        kind: row.kind,
      });
      await this.opts.store.auditLog
        .append({
          tool: BILLING_REFUSED_AUDIT_TOOL,
          allowed: true,
          human_id: this.opts.humanId,
          input_summary: JSON.stringify({ sourceId, kind: row.kind }),
          result_summary: `refused: ${words}`.slice(0, 500),
          occurred_at: this.opts.clock.nowIso(),
        })
        .catch(() => undefined);
    }
    if (marked && this.opts.store.humanRequest && row.kind !== "fake")
      await fileRefusedCard(this.opts.store as Pick<StateStore, "humanRequest">, {
        humanId: this.opts.humanId,
        agentId: null,
        sourceId: row.id,
        kind: row.kind,
      }).catch((e: unknown) =>
        this.logger.warn("the refused credential's card was not filed", {
          sourceId,
          error: errorMessage(e),
        }),
      );
  }

  /**
   * l4-cred-screens (L4-creds-16): what only this source's credential can do for the project's
   * waiting work (`WaitEntry.needs`, the chooser's "only it can" list), on the project's one
   * entry (`noteWait` writes it first); an empty list clears it (a plain wait).
   */
  async noteNeeds(sourceId: string, projectId: string, needs: readonly string[]): Promise<void> {
    const wanted = needsOf([...needs]);
    await updateSourceLimits(this.opts.store, sourceId, (limits) => {
      const waiting = waitingOf(limits);
      const at = waiting.findIndex((w) => w.projectId === projectId);
      if (at < 0) return null;
      const { needs: had, ...entry } = waiting[at] as WaitEntry;
      if ((had ?? []).join(",") === wanted.join(",")) return null;
      const next: WaitEntry = { ...entry, ...(wanted.length ? { needs: wanted } : {}) };
      return { ...limits, waiting: waiting.map((w, i) => (i === at ? next : w)) as never };
    });
  }

  /**
   * A project's work waits for this source (its reset, or a new credential; U-078): kept on the
   * source (`limits.waiting`), so `takeReady` starts its session by itself once the source can
   * serve again, after a restart too. One entry per project.
   */
  async noteWait(
    sourceId: string,
    projectId: string,
    agentId: string,
    /** S-10: the session whose task met the wait (its continuation is kept on the entry). */
    sessionId?: string,
    /** S-10: a kept continuation or person start going back on the entry (the wake's keep). */
    kept?: KeptStart,
  ): Promise<void> {
    const row = await updateSourceLimits(this.opts.store, sourceId, (limits) => {
      const waiting = waitingOf(limits);
      const at = waiting.findIndex((w) => w.projectId === projectId);
      if (at >= 0) {
        const entry = waiting[at] as WaitEntry;
        // One wait per project: a later session's id or a kept start is added, never a second
        // entry; a kept start already there stays.
        const next: WaitEntry = {
          ...entry,
          ...(sessionId && !entry.sessionId ? { sessionId } : {}),
          ...(kept && !entry.kept ? { kept } : {}),
        };
        if (next.sessionId === entry.sessionId && next.kept === entry.kept) return null;
        return { ...limits, waiting: waiting.map((w, i) => (i === at ? next : w)) as never };
      }
      return {
        ...limits,
        waiting: [
          ...waiting,
          {
            projectId,
            agentId,
            since: this.opts.clock.nowIso(),
            ...(sessionId ? { sessionId } : {}),
            ...(kept ? { kept } : {}),
          },
        ] as never,
      };
    });
    // CE-7: under 'ask', work that waits on a stopped first choice asks the person once per stop,
    // when another credential can serve it now. CE-8 (the owner's 7c: "as if it has run out"): a
    // refusal is such a stop too, asked about once until a new credential is saved; its refused
    // card below stays the notification with the link to save one.
    if (row && this.opts.ask) await this.askFor(row, projectId, agentId);
    // TR-10: work waits on a refused credential again after its card was closed (another
    // credential had taken the work): the card that asks for a new one is filed again, once
    // (CE-8: only by the writer that opens `limits.refusedCard`, version-checked, so two waits
    // at the same instant file one card, after a restart too).
    if (row && this.opts.store.humanRequest && row.kind !== "fake") {
      const source = {
        limits: row.limits as BillingSource["limits"],
        credentialRef: row.credential_ref ?? "",
      };
      if (await refusedSince(source, this.opts.vault).catch(() => null)) {
        // A mark written before CE-8 has no `refusedCard`: its open card, if any, stands for it.
        const openCard = (
          await openRefusedCards(
            this.opts.store as Pick<StateStore, "humanRequest">,
            this.opts.humanId,
          )
        ).some((r) => (r.change_card as { source_id?: unknown }).source_id === row.id);
        let opened = false;
        await updateSourceLimits(this.opts.store, row.id, (limits) => {
          const card = limits.refusedCard as { open?: unknown } | undefined;
          opened = card ? card.open !== true : !openCard;
          return opened
            ? {
                ...limits,
                refusedCard: {
                  refusedAt: typeof limits.refusedAt === "string" ? limits.refusedAt : "",
                  open: true,
                },
              }
            : null;
        });
        if (opened)
          await fileRefusedCard(this.opts.store as Pick<StateStore, "humanRequest">, {
            humanId: this.opts.humanId,
            agentId: null,
            sourceId: row.id,
            kind: row.kind,
          }).catch(() => undefined);
      }
    }
  }

  /** CE-7: the one ask card for the stop `row` is at, when the policy asks and another serves. */
  private async askFor(row: BillingSourceRow, projectId: string, agentId: string): Promise<void> {
    try {
      const policy = await policyOf(this.opts.store, this.opts.humanId);
      if (policy.rule.whenStopped !== "ask") return;
      const stop = await this.currentStopOf(row.id);
      if (!stop) return;
      const other = await this.pick({
        agentId,
        agentOwnerHumanId: this.opts.humanId,
        runner: "pc",
        modelTier: "sonnet",
        purpose: "session",
        allowSwitch: true,
      }).catch(() => null);
      if (!other || other.source.id === row.id) return;
      await this.opts.ask?.({
        sourceId: row.id,
        stopKey: stop.stopKey,
        kind: row.kind as BillingSourceKind,
        reason: stop.reason,
        until: stop.until,
        projectId,
      });
    } catch (e) {
      this.logger.warn("the ask card was not filed", { error: errorMessage(e) });
    }
  }

  /**
   * The projects whose wait is over now (U-078): every source with waiting projects that serves
   * again (its rest ended, and no refusal stands: a new credential was saved). Their entries are
   * taken off the source, and a refusal a new credential ended is cleared with its card; the
   * caller starts each project's session. A source still resting or refused keeps its list,
   * except a project whose work another credential serves now (`servesNow`, R-refusedstays: a
   * subscription saved while the only key is refused; before, its tasks kept "Waits for a new
   * API key" and nothing started). `servesNow` asks the billing pick as the task runs would, so
   * 'Wait' still holds work to a first choice that rests or was refused.
   */
  async takeReady(
    servesNow?: (projectId: string) => Promise<boolean>,
  ): Promise<(WaitEntry & { sourceId: string })[]> {
    const rows = await this.opts.store.billingSource.list(
      { human_id: this.opts.humanId },
      { limit: 100 },
    );
    const out: (WaitEntry & { sourceId: string })[] = [];
    const now = this.opts.clock.now();
    for (const listed of rows) {
      // Read and written with the version check (R-limitsrmw): a wait noted, a rest or a
      // refusal written meanwhile is read again, so it is either taken here or kept.
      let taken: WaitEntry[] = [];
      let stale = false;
      // TR-10: the source stays refused and another credential took all the work that waited on
      // it: nothing waits on it any more, so its card ("The work that needs it waits ...") is
      // withdrawn ("Closed: it no longer needs you."); a later wait on it files the card again.
      let nothingWaits = false;
      if (typeof listed.limits.refusedAt !== "string" && !waitingOf(listed.limits).length) continue;
      // The credential the vault holds now (async, so read before the write). Whether the
      // source is refused is judged from the copy each write works on (TR-4): a refusal written
      // between the list above and the write is of the credential the vault holds, so it is
      // kept; before, it was judged from the listed copy, read as stale and cleared with its
      // card, and the work that waited started on the refused credential.
      const credentialRef = listed.credential_ref ?? "";
      const current =
        this.opts.vault.get && credentialRef
          ? await this.opts.vault.get(credentialRef).catch(() => null)
          : null;
      const refusedIn = (limits: JsonObject) =>
        refusedNow({ limits: limits as BillingSource["limits"] }, current) !== null;
      const refused = refusedIn(listed.limits as JsonObject);
      // l4-cred-engine L4-creds-1: the share's stop and a key's monthly cap hold their waits too
      // until the month's start or a raised allowance or cap (as the pick holds them, CE-2).
      // Before, a wait on the share was taken at every wake: the person's waiting session went
      // on, met the share at its pick and waited again, a new session each time.
      const monthStop = (await this.currentStopOf(listed.id).catch(() => null))?.reason;
      const monthStopped = monthStop === "share" || monthStop === "key_month";
      // A source that cannot serve: the projects whose work another credential serves now
      // (async, so asked before the write).
      const servedElsewhere = new Set<string>();
      const stuck =
        refused ||
        monthStopped ||
        !!restingUntilOf({ limits: listed.limits as BillingSource["limits"] }, now);
      if (stuck && servesNow)
        for (const w of waitingOf(listed.limits))
          if (await servesNow(w.projectId).catch(() => false)) servedElsewhere.add(w.projectId);
      await updateSourceLimits(this.opts.store, listed.id, (limits) => {
        const refusedHere = refusedIn(limits);
        stale = typeof limits.refusedAt === "string" && !refusedHere;
        const waiting = waitingOf(limits);
        const free =
          !refusedHere &&
          !monthStopped &&
          !restingUntilOf({ limits: limits as BillingSource["limits"] }, now);
        taken = free ? waiting : waiting.filter((w) => servedElsewhere.has(w.projectId));
        const kept = free ? [] : waiting.filter((w) => !servedElsewhere.has(w.projectId));
        nothingWaits = refusedHere && taken.length > 0 && kept.length === 0;
        if (!stale && !taken.length) return null;
        const {
          refusedAt: _a,
          refusedKey: _k,
          refusedWhy: _w,
          refusedCategory: _c,
          refusedCard: _r,
          waiting: _l,
          ...rest
        } = limits;
        return {
          ...rest,
          ...(refusedHere && limits.refusedAt ? { refusedAt: limits.refusedAt } : {}),
          ...(refusedHere && limits.refusedKey ? { refusedKey: limits.refusedKey } : {}),
          ...(refusedHere && limits.refusedWhy ? { refusedWhy: limits.refusedWhy } : {}),
          ...(refusedHere && limits.refusedCategory
            ? { refusedCategory: limits.refusedCategory }
            : {}),
          // CE-8: the card closes below when nothing waits any more; a later wait files it again.
          ...(refusedHere && limits.refusedCard
            ? {
                refusedCard: {
                  ...(limits.refusedCard as JsonObject),
                  ...(nothingWaits ? { open: false } : {}),
                },
              }
            : {}),
          ...(kept.length ? { waiting: kept } : {}),
        } as JsonObject;
      });
      const row = listed;
      if ((stale || nothingWaits) && this.opts.store.humanRequest)
        await closeRefusedCards(
          this.opts.store as Pick<StateStore, "humanRequest">,
          this.opts.humanId,
          row.id,
          // C5-left-5: its closed line says what became of the work only when work waited.
          { why: stale ? "saved" : "taken", workWaited: taken.length > 0 },
        ).catch(() => undefined);
      for (const w of taken) out.push({ ...w, sourceId: row.id });
    }
    return out;
  }

  /**
   * A new credential of `kind` was saved (the setup assistant, U-078): its source's refusal
   * ends at once, whatever the vault can tell (`takeReady` clears it on the next pass too).
   */
  async credentialSaved(kind: "api_key" | "subscription"): Promise<void> {
    const rows = await this.opts.store.billingSource.list(
      { human_id: this.opts.humanId },
      { limit: 100 },
    );
    for (const row of rows) {
      if (row.kind !== kind || typeof row.limits.refusedAt !== "string") continue;
      const workWaited = waitingOf(row.limits).length > 0;
      await updateSourceLimits(this.opts.store, row.id, (limits) => {
        if (typeof limits.refusedAt !== "string") return null;
        const {
          refusedAt: _a,
          refusedKey: _k,
          refusedWhy: _w,
          refusedCategory: _c,
          refusedCard: _r,
          ...rest
        } = limits;
        return rest;
      });
      if (this.opts.store.humanRequest)
        await closeRefusedCards(
          this.opts.store as Pick<StateStore, "humanRequest">,
          this.opts.humanId,
          row.id,
          { why: "saved", workWaited },
        ).catch(() => undefined);
    }
  }
}

/** The router's skip codes of a stopped source (CE-3), and the stop each one is. */
const STOP_CODES: ReadonlySet<string> = new Set([
  "cooldown",
  "refused",
  "plan_share",
  "monthly_limit",
]);
const STOP_REASON_OF: Record<string, "limit" | "refused" | "share" | "key_month"> = {
  cooldown: "limit",
  refused: "refused",
  plan_share: "share",
  monthly_limit: "key_month",
};

/** The router's "no source" again, with every group's skipped sources (the wait words read them). */
function withSkipped(e: ForerunnerError, skipped: readonly RouteSkip[]): ForerunnerError {
  return new ForerunnerError(e.code, e.message, {
    details: { ...((e.details ?? {}) as object), skipped: skipped as never },
  });
}

/** A kind's place in the order a pick uses: the person's (or the caller's), else the purpose's. */
function kindRank(
  kind: BillingSourceKind,
  order: readonly BillingSourceKind[] | null | undefined,
  policy: RoutingPolicy,
  purpose: NonNullable<TaskBillingRequest["purpose"]>,
): number {
  const pref = policy.preference[purpose] ?? [];
  const p = pref.indexOf(kind);
  const own = p >= 0 ? p : pref.length;
  if (!order?.length) return own;
  const i = order.indexOf(kind);
  return i >= 0 ? i : order.length + own;
}

/** What the needs did to a pick, for its audit row (the person reads `choiceLine`'s words). */
function choiceReason(c: CredentialChoice): string | null {
  const words = (ns: readonly TaskNeed[]) => ns.join(", ");
  const parts: string[] = [];
  if (c.onlyIt.length)
    parts.push(`only ${c.kind} meets ${words(c.onlyIt)} (first choice ${c.first})`);
  if (c.lacks.length)
    parts.push(`no credential meets every hard need; ${c.kind} lacks ${words(c.lacks)}`);
  if (c.lost.length)
    parts.push(`${c.kind} lacks ${words(c.lost)}, which only makes the work better`);
  return parts.length ? `chooser: ${parts.join("; ")}` : null;
}

/**
 * Change one billing source's `limits` with the store's version check (R-limitsrmw): `change`
 * gets the limits as stored now and returns the new ones (null: nothing to write); a write
 * another one beat is read again and changed again, so two writes landing together both stand
 * (before, each wrote back the copy it had read, and one was lost). Returns the row as written,
 * or undefined when it is gone. `change` may run more than once: it must not act, only compute.
 */
export async function updateSourceLimits(
  store: { billingSource: Pick<StateStore["billingSource"], "get" | "update"> },
  sourceId: string,
  change: (limits: JsonObject, row: BillingSourceRow) => JsonObject | null,
): Promise<BillingSourceRow | undefined> {
  for (let attempt = 1; ; attempt++) {
    const row = await store.billingSource.get(sourceId);
    if (!row) return undefined;
    const next = change({ ...(row.limits as JsonObject) }, row);
    if (next === null) return row;
    try {
      return await store.billingSource.update(row.id, row.version, { limits: next });
    } catch (e) {
      if (e instanceof ForerunnerError && e.code === "version_conflict" && attempt < LIMITS_TRIES)
        continue;
      throw e;
    }
  }
}

/** How often a limits write that another write beat is tried again (`updateSourceLimits`). */
const LIMITS_TRIES = 8;

/**
 * A start kept on a project's wait (d1109-starts-engine S-10, ADR 0118): the person's own session
 * that ended to wait for its Claude credential goes on by itself once (`continuation`), or a
 * Start the person pressed while the credential was out runs at the stop's end (`person`).
 * The budget is what the session it continues has left (its cap less its booked spend).
 */
export interface KeptStart {
  by: "continuation" | "person";
  /** The session it goes on with. */
  continues?: string;
  /**
   * w8j-start-truth (W8j-chf-queuedstart; ADR 0008's amendment of 2026-12-04): the budget as the
   * person typed it (a continuation's: the CHF its session had left), in micro-CHF. The session
   * runs on the USD it allows at the rate of the moment it starts. A start an earlier version
   * kept with USD only (`budgetUsdMicro`) reads as that USD at 0.80 (`BUDGET_FILL_CHF_PER_USD`).
   */
  budgetChfMicro?: number;
  /** When it was kept (ISO). */
  at: string;
  /** A kept person start: the note the person gave the Start dialog (for every task's brief). */
  note?: string;
  /**
   * fixup-l4-starts-carried: a kept person start's own identity (chat's start keeps one with
   * it), so its Undo drops that start only and is refused once it ran or was cancelled.
   */
  id?: string;
}

/** One project's wait on a source (`limits.waiting`, U-078; S-10's session and kept start). */
export interface WaitEntry {
  projectId: string;
  agentId: string;
  since: string;
  /** The session whose task met the wait (S-10). */
  sessionId?: string;
  /** The continuation or person start kept for the stop's end (S-10). */
  kept?: KeptStart;
  /**
   * l4-cred-screens (L4-creds-16, CS-5's needs form): what only this source's credential can do
   * for the waiting work here ("webRead": read web pages), when the work waits for it because no
   * other credential can (a `needs` wait); absent for a plain wait. Kept across a restart.
   */
  needs?: TaskNeed[];
}

function keptOf(v: unknown): KeptStart | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const k = v as Record<string, unknown>;
  if (k.by !== "continuation" && k.by !== "person") return undefined;
  const chf =
    typeof k.budgetChfMicro === "number" && k.budgetChfMicro > 0
      ? Math.round(k.budgetChfMicro)
      : typeof k.budgetUsdMicro === "number" && k.budgetUsdMicro > 0
        ? budgetChfOfUsd(k.budgetUsdMicro, BUDGET_FILL_CHF_PER_USD)
        : 0;
  return {
    by: k.by,
    ...(typeof k.continues === "string" ? { continues: k.continues } : {}),
    ...(chf > 0 ? { budgetChfMicro: chf } : {}),
    at: typeof k.at === "string" ? k.at : "",
    ...(typeof k.note === "string" && k.note.trim() ? { note: k.note } : {}),
    ...(typeof k.id === "string" && k.id ? { id: k.id } : {}),
  };
}

/** A stored list of needs (`WaitEntry.needs`), the known ones only. */
function needsOf(v: unknown): TaskNeed[] {
  return Array.isArray(v) ? v.filter((n): n is TaskNeed => TASK_NEEDS.includes(n as TaskNeed)) : [];
}

/** The projects that wait for a source (`limits.waiting`, U-078), well-formed entries only. */
export function waitingOf(limits: Record<string, unknown>): WaitEntry[] {
  const list = Array.isArray(limits.waiting) ? limits.waiting : [];
  return list.flatMap((w) => {
    if (!w || typeof w !== "object") return [];
    const { projectId, agentId, since, sessionId, kept, needs } = w as Record<string, unknown>;
    const k = keptOf(kept);
    const n = needsOf(needs);
    return typeof projectId === "string" && typeof agentId === "string"
      ? [
          {
            projectId,
            agentId,
            since: typeof since === "string" ? since : "",
            ...(typeof sessionId === "string" ? { sessionId } : {}),
            ...(k ? { kept: k } : {}),
            ...(n.length ? { needs: n } : {}),
          },
        ]
      : [];
  });
}

/**
 * The kept start of a project's wait, read-only (S-10; d1109-onerepo-join and d1109-run-visible
 * read it): the source it waits on, the entry and its kept start; null when none is kept.
 */
async function keptOn(
  store: { billingSource: Pick<StateStore["billingSource"], "list"> },
  projectId: string,
  by: KeptStart["by"],
): Promise<{ sourceId: string; entry: WaitEntry; kept: KeptStart } | null> {
  const rows = await store.billingSource.list({}, { limit: 100 });
  for (const row of rows)
    for (const w of waitingOf(row.limits as Record<string, unknown>))
      if (w.projectId === projectId && w.kept?.by === by)
        return { sourceId: row.id, entry: w, kept: w.kept };
  return null;
}

/** The person's session kept to go on by itself for this project (S-10), read-only. */
export function keptContinuationOf(
  store: { billingSource: Pick<StateStore["billingSource"], "list"> },
  projectId: string,
) {
  return keptOn(store, projectId, "continuation");
}

/** A Start the person pressed while the credential was out, kept for its stop's end (S-10). */
export function keptStartOf(
  store: { billingSource: Pick<StateStore["billingSource"], "list"> },
  projectId: string,
) {
  return keptOn(store, projectId, "person");
}

/**
 * Keep the person's session's continuation on the project's wait (S-10, version-checked): on every
 * source the project waits on; false when it waits on none (nothing to go on after). One per
 * project: a continuation already kept stays.
 */
export async function keepContinuation(
  store: { billingSource: Pick<StateStore["billingSource"], "list" | "get" | "update"> },
  projectId: string,
  kept: Omit<KeptStart, "by">,
): Promise<boolean> {
  return keepOnWait(store, projectId, { ...kept, by: "continuation" });
}

/**
 * Keep a person start for the stop's end (S-10's "Start at 15:40": POST /sessions while the
 * credential is out and nothing is kept, `RuntimeApp.continuations.keepStart`); the project's
 * wait must be on the source already (`noteWait`). One per project: a kept one stays.
 */
export async function keepStartAtReset(
  store: { billingSource: Pick<StateStore["billingSource"], "list" | "get" | "update"> },
  projectId: string,
  kept: Omit<KeptStart, "by">,
): Promise<boolean> {
  return keepOnWait(store, projectId, { ...kept, by: "person" });
}

async function keepOnWait(
  store: { billingSource: Pick<StateStore["billingSource"], "list" | "get" | "update"> },
  projectId: string,
  kept: KeptStart,
): Promise<boolean> {
  let any = false;
  for (const row of await store.billingSource.list({}, { limit: 100 })) {
    if (!waitingOf(row.limits as Record<string, unknown>).some((w) => w.projectId === projectId))
      continue;
    await updateSourceLimits(store, row.id, (limits) => {
      const waiting = waitingOf(limits);
      const at = waiting.findIndex((w) => w.projectId === projectId);
      if (at < 0 || waiting[at]?.kept) return null;
      return {
        ...limits,
        waiting: waiting.map((w, i) => (i === at ? { ...w, kept } : w)) as never,
      };
    });
    any = true;
  }
  return any;
}

/**
 * Drop a project's kept continuation or start (S-10: Cancel, Stop all, the project's removal);
 * the wait itself stays (its work is prepared at the stop's end). True when one was kept.
 * fixup-l4-starts-carried: with `only`, just the person start kept with that id (`KeptStart.id`,
 * the Undo of chat's kept start); a continuation or another kept start stays.
 */
export async function dropKeptStart(
  store: { billingSource: Pick<StateStore["billingSource"], "list" | "get" | "update"> },
  projectId: string,
  only?: { id: string },
): Promise<boolean> {
  const mine = (w: WaitEntry) =>
    w.projectId === projectId &&
    !!w.kept &&
    (!only || (w.kept.by === "person" && w.kept.id === only.id));
  let dropped = false;
  for (const row of await store.billingSource.list({}, { limit: 100 })) {
    if (!waitingOf(row.limits as Record<string, unknown>).some(mine)) continue;
    await updateSourceLimits(store, row.id, (limits) => {
      const waiting = waitingOf(limits);
      if (!waiting.some(mine)) return null;
      dropped = true;
      return {
        ...limits,
        waiting: waiting.map((w) => {
          if (!mine(w)) return w;
          const { kept: _k, ...rest } = w;
          return rest;
        }) as never,
      };
    });
  }
  return dropped;
}

/**
 * fixup-l4-starts-carried: the person start kept with this id still waits for the stop's end
 * (`KeptStart.id`); false once it ran (the start leaves the wait), was cancelled or dropped.
 */
export async function keptStartWaits(
  store: { billingSource: Pick<StateStore["billingSource"], "list"> },
  projectId: string,
  id: string,
): Promise<boolean> {
  return (await keptStartOf(store, projectId))?.kept.id === id;
}

/** `FORERUNNER_SDK_HOST_COMMANDS`: "1" grants `cc:Bash` on the SDK path (see `SdkExecutorDeps.hostCommands`). */
export const SDK_HOST_COMMANDS_ENV = "FORERUNNER_SDK_HOST_COMMANDS";

/** Whether `cc:Bash` runs where the Claude Code subprocess runs: the option, else the env flag, else off. */
export function sdkHostCommandsEnabled(env: NodeJS.ProcessEnv, override?: boolean): boolean {
  if (override !== undefined) return override;
  return env[SDK_HOST_COMMANDS_ENV]?.trim() === "1";
}
