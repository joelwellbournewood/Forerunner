import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { type AppDirs, ForerunnerError, join } from "@forerunner/platform";
import type { AgentRow, HumanRow, StateStore } from "@forerunner/state";
import type { SetupConfig } from "../setup/wizard.ts";

/**
 * Which human an install is: the binding of a daemon (or the cloud runner) to one row of the
 * `human` table (ADR 0082). On a shared store (ADR 0024: every PC's daemon is a direct client
 * of the shared Postgres) the store holds every member's human, so "the first row" is another
 * person's identity, their agent, their vault keys, their cap and their inbox. An install
 * therefore names its human: the caller (the runner passes the human it resolved), the
 * environment (`FORERUNNER_HUMAN`, id or email), `config.json` (`humanId`, written by
 * `fr setup --human-id` or recorded by the daemon at its first bind; else `humanEmail` from
 * `fr setup --email`, which finds the row by email or names the one created at first start).
 * Without any of these the store must hold at most one human: none is the first run (the
 * human is created), one is a solo install, more is `identity_ambiguous` and the daemon does
 * not start. The store's dialect plays no part: two profiles can share one `sqlite:` file.
 *
 * w8-own-devices (W8-own-1, W8-own-2; D9, D-W8-1, ADR 0123): a store holds one person's data.
 * `only` never binds a human this install did not create: the creating install records the
 * human's id in its own settings folder at first start (`INSTALL_HUMAN_FILE`), and without that
 * record only the install's own default store (`sqlite:<data>/state.sqlite`, an install from
 * before the record) counts as its own. A second person pointed at someone's store is refused
 * in words (`IDENTITY_FOREIGN_SENTENCE`), and no path through the lookup creates a human on a
 * store that already holds one: an email that names nobody there is the same refusal, never a
 * third human. The person's own other device binds by naming its human (an id or the email the
 * row has), as before.
 */

/**
 * D-W8-1's words, the one sentence the setup state and `/health` give when this install points
 * at another person's Forerunner data (exact text tested).
 */
export const IDENTITY_FOREIGN_SENTENCE =
  "This computer points at another person's Forerunner data. Use your own Forerunner, link the repository and choose Work together.";

/**
 * w8g-own-devices (W8f-left-68): what the person sets to open their own data, added to D-W8-1's
 * sentence where nothing tells their own install from before the record from another person's
 * install (no record in the settings folder, no config.json selector, no device row of this
 * install on the store): the refusal stands and nothing is bound until they set it.
 * w8h-own-devices-rest (W8g-od2-humanhint, the session lead's decision on the W8g review): the
 * hint names the exact value, the id the data has for its one person, as the one exception to
 * "names, not ids" (it is a value the person must type, and it is shown only on this computer's
 * refused screen, `fr doctor` and the daemon's start line). Before, it asked for "the email or id
 * it has for you", but the setup assistant records no email (U-050) and the refused app never
 * showed the id. The value only binds when the person sets it, as before (D-W8-1 stands).
 */
export function identityOwnDataHint(humanId: string): string {
  return `If this is your own data from an earlier Forerunner, set FORERUNNER_HUMAN to ${humanId}, your id there, then start Forerunner again.`;
}

/** D-W8-1's sentence with the hint (exact text tested; the fake daemon's copy says the same). */
export function identityForeignOwnDataSentence(humanId: string): string {
  return `${IDENTITY_FOREIGN_SENTENCE} ${identityOwnDataHint(humanId)}`;
}

/** The file in the install's settings folder that names the human this install created. */
export const INSTALL_HUMAN_FILE = "install-human.json";

/** The human this install recorded as its own (created here), or undefined. */
export function readInstallHumanRecord(dirs: Pick<AppDirs, "config">): string | undefined {
  const file = join(dirs.config, INSTALL_HUMAN_FILE);
  if (!existsSync(file)) return undefined;
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as { humanId?: unknown };
    return typeof parsed.humanId === "string" && parsed.humanId.trim() !== ""
      ? parsed.humanId.trim()
      : undefined;
  } catch {
    return undefined;
  }
}

/** Record the human this install created (or adopted on its own default store); true when written. */
export function writeInstallHumanRecord(dirs: Pick<AppDirs, "config">, humanId: string): boolean {
  if (readInstallHumanRecord(dirs) === humanId) return false;
  mkdirSync(dirs.config, { recursive: true });
  writeFileSync(
    join(dirs.config, INSTALL_HUMAN_FILE),
    `${JSON.stringify({ humanId }, null, 2)}\n`,
    {
      mode: 0o600,
    },
  );
  return true;
}

/** `FORERUNNER_HUMAN`: the human this start binds to, as an id or an email; ahead of `config.json`. */
export const HUMAN_ENV = "FORERUNNER_HUMAN";

/** How many of the store's humans an ambiguity report names. */
const AMBIGUITY_LIST_LIMIT = 10;

/** Where the binding came from: `fr doctor`, the logs and the tests read it. */
export type IdentitySource =
  /** `ComposeOptions.identity.humanId`: the caller resolved the human (the cloud runner). */
  | "option"
  /** `FORERUNNER_HUMAN`. */
  | "env"
  /** `config.json` `humanId`. */
  | "config"
  /** `config.json` `humanEmail` (or `identity.email`) matched a row. */
  | "email"
  /** No selector and the store holds exactly one human. */
  | "only"
  /** No human for this install yet: created at this start. */
  | "created";

export interface InstallIdentity {
  humanId: string;
  source: IdentitySource;
  /** The id or email that selected the human; null for `only` and `created`. */
  selector: string | null;
  /**
   * `config.json`'s `humanId` when it named nobody in this store and the configured email
   * decided instead (the id was recorded on another store, or the row is gone): the daemon
   * re-records the human it bound. Absent otherwise.
   */
  staleConfigHumanId?: string;
}

/**
 * w8f-own-devices (W8e-left-25): `POST /setup/profile`'s answer to a new name on an install that
 * did not make the human (exact text tested; the fake daemon answers alike).
 */
export const NAME_MADE_ELSEWHERE_SENTENCE =
  "This computer uses Forerunner data made on your other computer, so your name is changed there.";

/**
 * Whose desktop device row was the human's first on the store: "this" when it is this install's
 * own row (the one its identity file in the settings folder names, revoked or not), "other" when
 * it is another install's, undefined when the human has no desktop row there. Every desktop app
 * registers its row at each start (compose), so the human's first row is the computer that made
 * them (fixup-w8f-own-devices).
 *
 * w8g-own-devices (W8f-left-9): a revoked first row is still the maker's when its key is this
 * install's own. Before, the person revoking this computer's row in Settings > Devices made their
 * own computer read "made on your other computer" (it registers a new row and key at its next
 * start). Compose reads this before that registration, with the key the identity file still
 * names, and keeps the answer in the install record (`writeInstallHumanRecord`), so the new key
 * changes nothing. A computer the person revoked that did not make them stays "other": its row
 * is not the first.
 */
export type FirstDesktop = "this" | "other";

/** Read `FirstDesktop` for a human on a store, given this install's own device key (or null). */
export async function firstDesktopOf(
  store: { device: Pick<StateStore["device"], "list"> },
  humanId: string,
  ownDeviceKey: string | null,
): Promise<FirstDesktop | undefined> {
  // The repository lists oldest first (created_at, then id); revoked rows count, so a revoked
  // first row never hands "first" to a later computer.
  const [first] = await store.device.list(
    { owner_human_id: humanId, kind: "desktop" },
    { limit: 1 },
  );
  if (!first) return undefined;
  return ownDeviceKey !== null && first.public_key === ownDeviceKey ? "this" : "other";
}

/**
 * Whether the install made the human it bound (`RuntimeApp.humanMadeHere`): created at this
 * start, named by the install's record, or, with no record, bound on the install's own default
 * store; off it, the human's first desktop row on the store decides (`firstDesktop`), and only
 * when the human has none there does the bind's source.
 */
export function humanMadeHere(input: {
  identity: Pick<InstallIdentity, "humanId" | "source">;
  recordedHumanId: string | undefined;
  ownStore: boolean;
  /** Read only without a record and off the install's own default store (`firstDesktopOf`). */
  firstDesktop?: FirstDesktop | undefined;
}): boolean {
  if (input.identity.source === "created") return true;
  if (input.recordedHumanId !== undefined) return input.recordedHumanId === input.identity.humanId;
  if (input.ownStore) return true;
  // fixup-w8f-own-devices (review finding 2): an install from before the record on a store of
  // its own (its own Postgres) whose row is the human's first there made them, however this
  // start binds (its own device row, config.json, FORERUNNER_HUMAN): before, a bind through its
  // device row read false and its own rename was refused with a sentence naming an "other
  // computer" that did not exist. The person's other computer, whose row came later, made
  // nobody, also when bound by config.json's humanId (which an app start records after a bind
  // through its device row).
  if (input.firstDesktop !== undefined) return input.firstDesktop === "this";
  // W8e-left-32: no desktop row of the human on the store at all (a store no desktop app ran on
  // as them): bound from the install's own settings (config.json's humanId, which its earlier
  // binds recorded, or its email) counts as made here; a start pointed at the store for this
  // start only (the caller, FORERUNNER_HUMAN) does not.
  return input.identity.source === "config" || input.identity.source === "email";
}

/** The selectors in precedence order; the first one present decides. */
export interface IdentitySelectors {
  /** An id or email the caller resolved itself. */
  humanId?: string;
  /** `FORERUNNER_HUMAN`: an id or email. */
  env?: string;
  /** `config.json` `humanId`. */
  configHumanId?: string;
  /** An email that finds the human, else names the one created on first run. */
  email?: string;
  /**
   * w8-own-devices (W8-own-1): the human this install recorded creating (`INSTALL_HUMAN_FILE`).
   * Not a selector: it only lets `only` bind the store's one human when it is this one.
   */
  createdHumanId?: string;
  /**
   * The store is this install's own default store (`sqlite:<data>/state.sqlite`): without a
   * record, its one human is this install's (an install from before the record).
   */
  ownStore?: boolean;
  /**
   * w8f-own-devices (W8e-left-32): without a record, the human whose desktop device row on this
   * store is this install's own (the row its identity file in the settings folder names): the
   * install ran on this store as that human before (its own Postgres store, from before the
   * record), so `only` binds them. Not a selector.
   */
  ranHereAs?: string;
}

export type HumanSummary = Pick<HumanRow, "id" | "name" | "email">;

/** The reads the lookup needs: a `StateStore`'s `human` repository, or `EMPTY_HUMAN_STORE`. */
export type HumanLookupSource = Pick<StateStore["human"], "get" | "byEmail" | "count" | "list">;

/**
 * A store that holds nobody, for `fr doctor` on an install whose store does not exist yet: the
 * lookup answers as the daemon's first start will, without creating the store to ask it.
 */
export const EMPTY_HUMAN_STORE: { human: HumanLookupSource } = {
  human: {
    get: async () => undefined,
    byEmail: async () => undefined,
    count: async () => 0,
    list: async () => [],
  },
};

/** What the store holds for this install's selectors, without creating or throwing anything. */
export type InstallHumanLookup =
  | {
      kind: "bound";
      human: HumanRow;
      source: Exclude<IdentitySource, "created">;
      selector: string | null;
      /** `config.json`'s `humanId` when it named nobody and the email decided (see `InstallIdentity`). */
      staleConfigHumanId?: string;
    }
  /** No human for this install yet: the daemon creates one at its first start (with `email` when set). */
  | { kind: "none"; email: string | null; humans: number; staleConfigHumanId?: string }
  /** Several humans and no selector: refused. `rows` lists up to AMBIGUITY_LIST_LIMIT of them. */
  | { kind: "ambiguous"; humans: number; rows: HumanSummary[] }
  /** A selector that names nobody. */
  | { kind: "not_found"; selector: string; source: "option" | "env" | "config" }
  /**
   * w8-own-devices (W8-own-1, W8-own-2): the store holds another person's data and nothing names
   * this install's human there: `only` (one human this install did not create), `email` (the
   * configured email names nobody on a store that holds someone) or `config` (the recorded id
   * names nobody on a store that holds someone). Refused in IDENTITY_FOREIGN_SENTENCE's words.
   * w8g-own-devices (W8f-left-68): `unproven` when nothing tells the person's own install from
   * before the record from another person's (`only` with no record): the refusal then adds what
   * to set (`identityForeignOwnDataSentence`, with `humanId`, the store's one person's id:
   * W8g-od2-humanhint). A record naming someone else, a config.json id or an email naming nobody
   * keep D-W8-1's sentence alone.
   */
  | {
      kind: "foreign";
      humans: number;
      why: "only" | "email" | "config";
      unproven?: true;
      humanId?: string;
    };

/** The refusal's sentence for a `foreign` lookup (W8f-left-68, W8g-od2-humanhint). */
export function foreignSentence(lookup: { unproven?: true; humanId?: string }): string {
  return lookup.unproven && lookup.humanId
    ? identityForeignOwnDataSentence(lookup.humanId)
    : IDENTITY_FOREIGN_SENTENCE;
}

/** The selectors of one start from the composition inputs: the caller's, the environment's, `config.json`'s. */
export function installIdentitySelectors(input: {
  humanId?: string;
  email?: string;
  env?: NodeJS.ProcessEnv;
  config?: SetupConfig | null;
  /** The human this install recorded creating (`readInstallHumanRecord`). */
  createdHumanId?: string;
  /** The store is this install's own default store. */
  ownStore?: boolean;
  /** The owner of this install's own desktop device row on the store (W8e-left-32). */
  ranHereAs?: string;
}): IdentitySelectors {
  const present = (v: string | undefined): string | undefined => {
    const t = v?.trim();
    return t ? t : undefined;
  };
  return {
    humanId: present(input.humanId),
    env: present(input.env?.[HUMAN_ENV]),
    configHumanId: present(input.config?.humanId),
    email: present(input.email) ?? present(input.config?.humanEmail),
    ...(present(input.createdHumanId) ? { createdHumanId: present(input.createdHumanId) } : {}),
    ...(input.ownStore ? { ownStore: true } : {}),
    ...(present(input.ranHereAs) ? { ranHereAs: present(input.ranHereAs) } : {}),
  };
}

function summary(h: HumanRow): HumanSummary {
  return { id: h.id, name: h.name, email: h.email };
}

/**
 * Resolve the selectors against the store: a named selector (id, then email, case-insensitive
 * on the email) binds or is `not_found`; an email binds or reports `none` with the email; no
 * selector binds the only human, reports `none` on an empty store, `ambiguous` otherwise.
 *
 * One exception to `not_found`: `config.json`'s `humanId` is the id the daemon recorded at an
 * earlier bind (or `fr setup --human-id` wrote), and an id never travels between stores. When
 * it names nobody here (the install moved to another store with `fr setup --state-url`, the
 * data directory was wiped, the row is gone) and the configuration carries an email, the email
 * decides as if the id were absent, and the result names the stale id so the daemon re-records
 * the human it bound and `fr doctor` can say so. That path still never adopts a row the
 * selectors do not name: the email binds its own row or creates one. Without an email, a store
 * that holds nobody at all (the data folder was lost and the settings kept, U-050: the setup
 * assistant records no email) is `none` with the stale id, so the daemon creates the human
 * again and records the new id; on a store that holds other people the stale id stays
 * `not_found`, since nothing names this install's human there. The environment's and the
 * caller's selectors are given per start and stay strict.
 */
export async function lookupInstallHuman(
  store: { human: HumanLookupSource },
  sel: IdentitySelectors,
): Promise<InstallHumanLookup> {
  const named: [string | undefined, "option" | "env" | "config"][] = [
    [sel.humanId, "option"],
    [sel.env, "env"],
    [sel.configHumanId, "config"],
  ];
  const first = named.find(([value]) => value !== undefined && value.trim() !== "");
  const configuredEmail = sel.email?.trim();
  let stale: { staleConfigHumanId: string } | undefined;
  if (first) {
    const [value, source] = first;
    const selector = (value as string).trim();
    const byId = await store.human.get(selector);
    if (byId) return { kind: "bound", human: byId, source, selector };
    const byEmail = await store.human.byEmail(selector);
    if (byEmail) return { kind: "bound", human: byEmail, source, selector };
    if (source !== "config") return { kind: "not_found", selector, source };
    if (!configuredEmail) {
      // U-050: the recorded human is gone with the data folder; an empty store is this
      // install's own, so it starts again rather than refusing until a file is edited.
      const held = await store.human.count();
      if (held === 0) return { kind: "none", email: null, humans: 0, staleConfigHumanId: selector };
      // W8-own-2: the recorded id names nobody on a store that holds someone: another person's
      // data, refused in words (the old remedy, an email, made a third human there).
      return { kind: "foreign", humans: held, why: "config" };
    }
    stale = { staleConfigHumanId: selector };
  }
  if (configuredEmail) {
    const row = await store.human.byEmail(configuredEmail);
    if (row) {
      return { kind: "bound", human: row, source: "email", selector: configuredEmail, ...stale };
    }
    // W8-own-2: an email that names nobody creates the install's human only on an empty store;
    // on a store that holds someone it would be a second (or third) person there, never made.
    const held = await store.human.count();
    if (held > 0) return { kind: "foreign", humans: held, why: "email" };
    return { kind: "none", email: configuredEmail, humans: 0, ...stale };
  }
  const humans = await store.human.count();
  if (humans === 0) return { kind: "none", email: null, humans: 0 };
  if (humans === 1) {
    const [only] = await store.human.list(undefined, { limit: 1 });
    // W8-own-1: the store's one human binds only when this install created it (its record), or,
    // with no record at all, when the store is the install's own default store.
    // W8e-left-32: or, with no record, when this install's own device row there is that human's.
    const mine =
      only !== undefined &&
      (sel.createdHumanId !== undefined
        ? sel.createdHumanId === only.id
        : sel.ownStore === true || sel.ranHereAs === only.id);
    if (only && mine) return { kind: "bound", human: only, source: "only", selector: null };
    // W8f-left-68: with no record, nothing here tells the person's own install from before the
    // record (its own store, no device row of it there) from another person's install.
    if (only)
      return {
        kind: "foreign",
        humans: 1,
        why: "only",
        ...(sel.createdHumanId === undefined ? { unproven: true as const, humanId: only.id } : {}),
      };
  }
  const rows = await store.human.list(undefined, { limit: AMBIGUITY_LIST_LIMIT });
  return { kind: "ambiguous", humans, rows: rows.map(summary) };
}

const SOURCE_LABEL: Record<IdentitySource, string> = {
  option: "the caller",
  env: HUMAN_ENV,
  config: "config.json humanId",
  email: "config.json humanEmail",
  only: "the store's only human",
  created: "created at this start",
};

function describeHuman(h: HumanSummary): string {
  return `${h.name} <${h.email || "no email"}> (${h.id})`;
}

/**
 * The ways out of an ambiguous or missing binding, in steps the installed app has (U-050: it
 * has no `fr` command): the environment variable, or `config.json` in the settings folder.
 */
export const IDENTITY_REMEDY = `set the environment variable ${HUMAN_ENV} to your id or email, or in config.json in Forerunner's settings folder (Windows: %APPDATA%\\forerunner\\config; Linux: ~/.config/forerunner) set "humanEmail" to the email your own row in this store has; then start Forerunner again`;

/** What `fr doctor` adds to the remedy: the same through the command line of a source checkout. */
export const IDENTITY_REMEDY_CLI = "or run fr setup --human-id <id> or fr setup --email <address>";

/**
 * Bind this install to its human, creating one through `create` only when the store has none
 * for it (`kind: "none"`). Throws `identity_ambiguous` for several humans and no selector,
 * `not_found` for a selector that names nobody.
 */
export async function bindInstallHuman(
  store: StateStore,
  sel: IdentitySelectors,
  create: (email: string | null) => Promise<HumanRow>,
): Promise<{ human: HumanRow; identity: InstallIdentity }> {
  const lookup = await lookupInstallHuman(store, sel);
  switch (lookup.kind) {
    case "bound":
      return {
        human: lookup.human,
        identity: {
          humanId: lookup.human.id,
          source: lookup.source,
          selector: lookup.selector,
          ...(lookup.staleConfigHumanId ? { staleConfigHumanId: lookup.staleConfigHumanId } : {}),
        },
      };
    case "none": {
      const human = await create(lookup.email);
      return {
        human,
        identity: {
          humanId: human.id,
          source: "created",
          selector: null,
          ...(lookup.staleConfigHumanId ? { staleConfigHumanId: lookup.staleConfigHumanId } : {}),
        },
      };
    }
    case "ambiguous":
      throw new ForerunnerError(
        "identity_ambiguous",
        `the state store holds ${lookup.humans} humans and this install names none; ${IDENTITY_REMEDY}`,
        { details: { humans: lookup.humans, rows: lookup.rows } },
      );
    case "not_found":
      throw new ForerunnerError(
        "not_found",
        `no human with id or email ${lookup.selector} (from ${SOURCE_LABEL[lookup.source]}); ${IDENTITY_REMEDY}`,
        { details: { selector: lookup.selector, source: lookup.source } },
      );
    case "foreign":
      throw new ForerunnerError("identity_foreign", foreignSentence(lookup), {
        details: { humans: lookup.humans, why: lookup.why },
      });
  }
}

/** One `fr doctor` line for a lookup: whether the next start binds, and to whom. */
export function describeIdentityCheck(lookup: InstallHumanLookup): { ok: boolean; detail: string } {
  const stale =
    (lookup.kind === "bound" || lookup.kind === "none") && lookup.staleConfigHumanId
      ? `config.json humanId ${lookup.staleConfigHumanId} names nobody in this store (recorded on another store, or the row is gone); the email decides and the next start records the new id: `
      : "";
  switch (lookup.kind) {
    case "bound":
      return {
        ok: true,
        detail: `${stale}${describeHuman(lookup.human)}, from ${SOURCE_LABEL[lookup.source]}`,
      };
    case "none":
      return {
        ok: true,
        detail: `${stale}${
          lookup.email
            ? `no human with email ${lookup.email} yet: created at the daemon's first start${
                lookup.humans > 0
                  ? ` (the store holds ${lookup.humans} other${lookup.humans === 1 ? "" : "s"}; use --human-id to bind to one of them instead)`
                  : ""
              }`
            : "no human yet: created at the daemon's first start"
        }`,
      };
    case "ambiguous": {
      const listed = lookup.rows.map(describeHuman).join(", ");
      const more = lookup.humans > lookup.rows.length ? ", ..." : "";
      return {
        ok: false,
        detail: `${lookup.humans} humans in the store and this install names none: ${IDENTITY_REMEDY} (${IDENTITY_REMEDY_CLI}); the humans: ${listed}${more}`,
      };
    }
    case "not_found":
      return {
        ok: false,
        detail: `no human with id or email ${lookup.selector} (from ${SOURCE_LABEL[lookup.source]}): ${IDENTITY_REMEDY} (${IDENTITY_REMEDY_CLI})`,
      };
    case "foreign":
      return { ok: false, detail: foreignSentence(lookup) };
  }
}

/**
 * The install's principal agent among the human's own principals: the one with the given id
 * when it is among them, else the one named (case does not matter) when it exists, else the
 * first; undefined when the human has none yet. Another human's agent is never a candidate:
 * `principals` is already the owner's list. A caller that resolved the agent itself (the cloud
 * runner) passes the id and checks the pick is that agent: an id that is not among the human's
 * principals must be refused by the caller, never replaced by another agent.
 */
export function pickPrincipal(
  principals: AgentRow[],
  sel: { id?: string; name?: string } = {},
): AgentRow | undefined {
  const id = sel.id?.trim();
  if (id) {
    const byId = principals.find((a) => a.id === id);
    if (byId) return byId;
  }
  const wanted = sel.name?.trim().toLowerCase();
  if (wanted) {
    const named = principals.find((a) => a.name.toLowerCase() === wanted);
    if (named) return named;
  }
  return principals[0];
}
