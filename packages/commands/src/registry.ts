import { ForerunnerError } from "@forerunner/platform";
import type { ActionClass, ToolExecutionContext, ToolResult, ToolSpec } from "@forerunner/runtime";
import type { CommandRow, JsonObject, StateStore } from "@forerunner/state";
import { z } from "zod";
import { renderChangeCard } from "./change-card.ts";
import type { CommandContext, CommandDef, Risk } from "./types.ts";

/**
 * One command registry (spec Q.1). Commands are registered once at startup, validated by
 * their zod schema on every call, persisted into the `command` table (idempotent) and turned
 * into runtime ToolSpecs so the conversation agent calls the same commands as the buttons.
 */
// Dotted lower-case words; a word may join two with an underscore ("repo.take_over",
// d1109-onerepo-link), as the tool name already does for the dots ("repo_take_over").
const NAME_RE = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*(\.[a-z][a-z0-9]*(?:_[a-z0-9]+)*)+$/;

/**
 * An amount in francs (`amountChf`, `budgetChf`, `budget_chf_micro`), as a phone page or a client
 * from before ADR 0128 sends it. Left to the schema it would be dropped as an unknown field, and a
 * session started with "CHF 2.00" would run on the usual budget.
 */
const namesFrancs = (params: unknown): boolean =>
  typeof params === "object" &&
  params !== null &&
  Object.entries(params).some(
    ([k, v]) => /Chf(?:Micro)?$|_chf(?:_micro)?$/.test(k) || namesFrancs(v),
  );
const FRANCS_REFUSED =
  "Forerunner counts in US dollars now, and this page still asks in francs. Reload it and ask again.";

export class CommandRegistry {
  private readonly defs = new Map<string, CommandDef<unknown>>();

  register<P>(def: CommandDef<P>): this {
    if (!NAME_RE.test(def.name)) {
      throw new ForerunnerError(
        "validation",
        `command name must be dotted lower case: ${def.name}`,
        {
          details: { name: def.name },
        },
      );
    }
    if (this.defs.has(def.name)) {
      throw new ForerunnerError("validation", `command already registered: ${def.name}`, {
        details: { name: def.name },
      });
    }
    this.defs.set(def.name, def as CommandDef<unknown>);
    return this;
  }

  get(name: string): CommandDef<unknown> | undefined {
    return this.defs.get(name);
  }

  has(name: string): boolean {
    return this.defs.has(name);
  }

  mustGet(name: string): CommandDef<unknown> {
    const def = this.defs.get(name);
    if (!def) {
      throw new ForerunnerError("not_found", `unknown command ${name}`, {
        details: { name, known: this.names() },
      });
    }
    return def;
  }

  list(): CommandDef<unknown>[] {
    return [...this.defs.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  names(): string[] {
    return [...this.defs.keys()].sort();
  }

  /**
   * Parse and validate parameters; throws ForerunnerError("validation") with the issues. The
   * reason is the schema's own sentence when it has one (W15-35: "The monthly cap must be more
   * than $0.00: …" for budget.set with 0 for the month; before, every client that is not
   * chat read "budget.set: invalid parameters" with the words hidden in `details.issues`), else
   * the command and each field's issue.
   */
  validate(name: string, params: unknown): unknown {
    const def = this.mustGet(name);
    if (namesFrancs(params)) throw new ForerunnerError("validation", FRANCS_REFUSED);
    const parsed = def.params.safeParse(params ?? {});
    if (!parsed.success) {
      const issues = parsed.error.issues.map((i) => ({
        path: i.path.join("."),
        message: i.message,
      }));
      const said = issues.find((i) => isSentence(i.message))?.message;
      throw new ForerunnerError(
        "validation",
        said ??
          `${name}: invalid parameters (${issues
            .map((i) => (i.path ? `${i.path}: ${i.message}` : i.message))
            .join("; ")})`,
        { details: { name, issues } },
      );
    }
    return parsed.data;
  }

  /** JSON schema of a command's parameters (for the command table and tool definitions). */
  schemaJson(name: string): JsonObject {
    const def = this.mustGet(name);
    return z.toJSONSchema(def.params) as JsonObject;
  }

  /**
   * Insert or update every command in the `command` table. Safe to run at every start: the
   * repository upserts by name and nothing else reads the rows for behaviour.
   */
  async persist(store: StateStore): Promise<CommandRow[]> {
    const rows: CommandRow[] = [];
    for (const def of this.list()) {
      rows.push(
        await store.command.register({
          name: def.name,
          parameters_schema: this.schemaJson(def.name),
          risk: staticRisk(def),
          undo_strategy: def.reversible ? def.undoStrategy : `irreversible: ${def.undoStrategy}`,
          description: def.description,
        }),
      );
    }
    return rows;
  }
}

/**
 * A schema's own message written for a person: a whole sentence (a capital first, a full stop,
 * "!" or "?" last), as `ZERO_REFUSED` is; zod's defaults ("Invalid input: expected number,
 * received string") end without one.
 */
export function isSentence(message: string): boolean {
  const t = message.trim();
  return /^["“A-Z]/.test(t) && /[.!?]["”]?$/.test(t);
}

/** The risk shown for a command before its parameters are known. */
export function staticRisk(def: CommandDef<unknown>): Risk {
  return typeof def.risk === "function" ? (def.maxRisk ?? "high") : def.risk;
}

export function actionClassFor(def: CommandDef<unknown>): ActionClass {
  if (def.actionClass) return def.actionClass;
  switch (staticRisk(def)) {
    case "low":
      return "routine_reversible";
    case "medium":
      return "non_routine";
    default:
      return "permission_change";
  }
}

/** Tool names may not contain dots: "budget.set" -> "budget_set". */
export function toolNameFor(command: string): string {
  return command.replace(/\./g, "_");
}

export interface ToolBinding {
  /** Runs a command (the executor's execute). */
  execute(call: { name: string; params: unknown; ctx: CommandContext }): Promise<ToolOutcome>;
  /** Builds the command context for a tool call of the conversation agent. */
  ctxFor(tool: ToolExecutionContext, command: string): CommandContext | Promise<CommandContext>;
  /**
   * l4-selftasks-chat (L4-selftasks-126): a sentence after "Needs confirmation. The person is
   * asked: …" for the chat's model (the chat shows the question itself, with Yes and No).
   */
  pendingNote?: string;
}

/** The subset of an ExecuteResult a tool needs to answer the model. */
export interface ToolOutcome {
  status: "done" | "partial" | "pending" | "refused" | "cancelled";
  sentence?: string;
  reason?: string;
  /**
   * l4-chat-answers (L4-chat-112): the refusal is a set to the value already in force
   * (`details.unchanged`): nothing to change, not an error the model reads and retries.
   */
  unchanged?: boolean;
  card?: { sentence: string } & Parameters<typeof renderChangeCard>[0];
  pendingId?: string;
  /** The card's one-line read-back, for a pending change: what the person is asked. */
  readback?: string;
  /**
   * The sentence quotes text the person did not write (`CommandOutcome.untrusted`): the tool's
   * result carries the mark, so the hooks wrap it as data and scan it (d1109-chat-guard).
   */
  untrusted?: ToolResult["untrusted"];
}

/**
 * l4-chat-answers (L4-chat-112): what the model reads for a set to the value already in force:
 * "Nothing to change: research for Quote Page is already any public website." (the command's own
 * sentence, its first letter lower case unless it starts a name such as "API").
 */
export function nothingToChange(reason: string): string {
  const said = reason.trim();
  const first = /^[A-Z][a-z]/.test(said) ? `${said.charAt(0).toLowerCase()}${said.slice(1)}` : said;
  return `Nothing to change: ${first}`;
}

/**
 * One ToolSpec per command for the conversation agent: the command's schema, an action class
 * by risk, and an execute that goes through the executor (validation, card, confirmation,
 * change log). A pending confirmation is reported back as text for the agent to read out.
 */
export function toToolSpecs(registry: CommandRegistry, binding: ToolBinding): ToolSpec[] {
  // d1109-selftasks-run: a command marked `chatTool: false` is no tool of the chat's model.
  return registry
    .list()
    .filter((def) => def.chatTool !== false)
    .map((def) => {
      const spec: ToolSpec<unknown> = {
        name: toolNameFor(def.name),
        description: def.description,
        schema: def.params,
        actionClass: actionClassFor(def),
        risk: staticRisk(def),
        async execute(input: unknown, tool: ToolExecutionContext): Promise<ToolResult> {
          const ctx = await binding.ctxFor(tool, def.name);
          const out = await binding.execute({ name: def.name, params: input, ctx });
          switch (out.status) {
            case "done":
            case "partial":
              return {
                content: out.sentence ?? "done",
                ...(out.untrusted ? { untrusted: out.untrusted } : {}),
              };
            case "pending":
              // What the person is asked, in their words (the card's one-line read-back), never
              // the pending card's id: the model repeated ids to the person (live walk 2 #10,
              // "request 01a19958"; phase E). The runtime tracks the card itself.
              return {
                content: `${`Needs confirmation. The person is asked: ${
                  out.readback ?? (out.card ? renderChangeCard(out.card, { voice: true }) : "")
                }`.trim()}${binding.pendingNote ? ` ${binding.pendingNote}` : ""}`,
                // d1109-onerepo-link: a read-back quoting a repository's text goes as data.
                ...(out.card?.untrusted ? { untrusted: out.card.untrusted } : {}),
              };
            case "cancelled":
              return { content: "Cancelled; nothing was changed." };
            default:
              // l4-chat-answers (L4-chat-112): a set to the value in force is no refusal: before,
              // "Refused: …" with is_error told the model to read why and try again, and live
              // check 4's chat set it twice and told the person "the second call was refused".
              if (out.unchanged && out.reason) return { content: nothingToChange(out.reason) };
              return {
                content: `Refused: ${out.reason ?? "not allowed"}`,
                isError: true,
                // d1109-onerepo-link: a refusal that quotes a repository's text (a marker's name)
                // reaches the model inside the data envelope, scanned (ADR 0114).
                ...(out.untrusted ? { untrusted: out.untrusted } : {}),
              };
          }
        },
      };
      return spec as ToolSpec;
    });
}
