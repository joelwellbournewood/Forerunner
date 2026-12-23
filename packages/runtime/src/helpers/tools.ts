import {
  CLAUDE_CODE_TOOL_EQUIVALENTS,
  RUN_COMMAND_TOOL,
  WEB_FETCH_TOOL,
  WEB_SEARCH_TOOL,
} from "../registry/tools.ts";

/**
 * helpers-core (HL-1, HL-7; ADR 0125): what a helper may hold, as a closed list by tool identity.
 * Action classes cannot be the filter: `routine_reversible` holds opening a pull request, a
 * comment, a push through a connector, a browser click and an email draft (autonomy.ts,
 * extensions/mcp.ts), so no class rule can tell a draft in the helper's own copy from a write to
 * the world. This module is a leaf (only the registry's names): the token issuer reads it.
 */

/** The tool a specialist's run calls to hand one piece of work to a helper. */
export const ASK_HELPER_TOOL = "ask_helper";

/**
 * The session event a helper's end writes (HL-4, HL-11). helpers-visible: its line is the
 * person's and carries the helper's cost as the event's own (its payload's `costUsdMicro` too);
 * the asker's `task.finished` carries only its own run's (`ownUsdMicro`), so each amount is on one
 * line and the person's lines add up to the session's spend.
 */
export const HELPER_FINISHED_EVENT = "helper.finished";

/** helpers-visible (HL-11): a helper started (who asked it, on which model, its cap). */
export const HELPER_STARTED_EVENT = "helper.started";

/** helpers-visible (HL-11, HL-12): what the asker did with a helper's result, after its run. */
export const HELPER_USED_EVENT = "helper.used";

/** helpers-visible (HL-11): an ask refused before anything started, in plain words. */
export const HELPER_REFUSED_EVENT = "helper.refused";

/** `use_skill` (skills/tool.ts `USE_SKILL_TOOL`), named here so this module stays a leaf. */
const USE_SKILL = "use_skill";
const CC = "cc:";

/** Forerunner's read tools a helper may hold (on the loop driver). */
export const HELPER_READ_TOOLS: readonly string[] = [
  "read_file",
  "list_dir",
  WEB_FETCH_TOOL,
  WEB_SEARCH_TOOL,
  USE_SKILL,
];

/** Claude Code's read tools a helper may hold (on the subscription). */
export const HELPER_CC_READ_TOOLS: readonly string[] = [
  "cc:Read",
  "cc:NotebookRead",
  "cc:Glob",
  "cc:Grep",
  "cc:LS",
  "cc:WebSearch",
  "cc:TodoWrite",
];

/** Drafting in the helper's own copy; none when its parent writes no file (the reviewer). */
export const HELPER_DRAFT_TOOLS: readonly string[] = [
  "write_file",
  "cc:Write",
  "cc:Edit",
  "cc:MultiEdit",
  "cc:NotebookEdit",
];

/**
 * The closed list: every name a helper's token may hold besides a bridged or capability tool
 * whose decided class is read. `run_command` is in it, offered only on a container lease (the
 * executor's decision, HL-5); on the subscription it is Forerunner's own command tool served on
 * that lease, never Claude Code's Bash.
 */
export const HELPER_TOOLS: ReadonlySet<string> = new Set([
  ...HELPER_READ_TOOLS,
  ...HELPER_CC_READ_TOOLS,
  ...HELPER_DRAFT_TOOLS,
  RUN_COMMAND_TOOL,
]);

/**
 * Never a helper's, whatever its class or what its parent holds: GitHub writes, the merge, the
 * browser's clicks and typing, email, asking the person, starting a helper, Claude Code's own
 * shell, sub-agents and page reader. A read-class tool of a capability or an extension named
 * here stays out too.
 */
export const HELPER_NEVER: ReadonlySet<string> = new Set([
  ASK_HELPER_TOOL,
  "ask_person",
  "answer_person",
  "merge_pr",
  "push_files",
  "create_or_update_file",
  "create_pull_request",
  "browser_click",
  "browser_type",
  "email_send",
  "email_draft",
  "cc:Bash",
  "cc:Task",
  "cc:Agent",
  "cc:WebFetch",
  "cc:Skill",
]);

/** A bridged tool's or a capability's name ends in one of these: a write to the world. */
const NEVER_SUFFIX = /(?:^|__|_)(push_files|create_or_update_file|create_pull_request)$/;

/** Whether a name is never a helper's (`HELPER_NEVER`, or a connector's GitHub write). */
export function neverForHelper(name: string): boolean {
  return HELPER_NEVER.has(name) || NEVER_SUFFIX.test(name);
}

/** The loop name a Claude Code name stands for (`cc:Read` is `read_file`), else undefined. */
function loopNameOf(name: string): string | undefined {
  if (!name.startsWith(CC)) return undefined;
  const short = name.slice(CC.length);
  return Object.hasOwn(CLAUDE_CODE_TOOL_EQUIVALENTS, short)
    ? CLAUDE_CODE_TOOL_EQUIVALENTS[short]
    : undefined;
}

/**
 * The names `name` stands for in its parent's form: itself when the parent holds it; a Claude
 * Code name's loop equivalent (`cc:Read` asked of a loop parent is `read_file`); a loop name's
 * Claude Code equivalents the parent holds (`read_file` asked of a subscription parent is
 * `cc:Read` and `cc:NotebookRead`). Two names keep their own form whatever the parent's: the
 * page reader (`web_fetch`, Forerunner's on both drivers) and `run_command` (Forerunner's own
 * command tool on the helper's container lease, never Claude Code's Bash). Empty when the
 * parent holds it in no form.
 */
export function heldThrough(name: string, parentTools: readonly string[]): string[] {
  const held = new Set(parentTools);
  if (name === RUN_COMMAND_TOOL || name === "cc:Bash")
    return held.has(RUN_COMMAND_TOOL) || held.has("cc:Bash") ? [RUN_COMMAND_TOOL] : [];
  if (name === WEB_FETCH_TOOL || name === "cc:WebFetch")
    return held.has(WEB_FETCH_TOOL) ? [WEB_FETCH_TOOL] : [];
  if (held.has(name)) return [name];
  const loop = loopNameOf(name);
  if (loop !== undefined) return held.has(loop) ? [loop] : [];
  return parentTools.filter((p) => p !== "cc:Bash" && loopNameOf(p) === name);
}

export interface HelperToolsInput {
  /** The brief's tools; undefined for the read tools only (HL-3's default). */
  requested: readonly string[] | undefined;
  /** What the parent's run token holds. */
  parentTools: readonly string[];
  /** False when the parent writes no file (`writesNoFile`): no drafting tool. */
  drafts: boolean;
  /** True only on a container lease where the parent may run commands (HL-5, HL-7). */
  commands: boolean;
  /** The decided class of a tool outside the closed list (a bridged or capability tool). */
  classOf: (name: string) => string | undefined;
}

export interface HelperToolsResult {
  tools: string[];
  /** A name the brief asked for that the rule left out, and why (one log line each). */
  dropped: { name: string; why: "never" | "not_held" | "no_drafts" | "no_commands" | "not_read" }[];
}

/**
 * HL-1, HL-7: a helper's tools. The brief's names (or, when it names none, the read tools) cut
 * to the closed list and to what the parent holds, each in the parent's form; a bridged or
 * capability tool only when its decided class is read; drafting only when the parent writes
 * files; `run_command` only on a container lease. Each name the brief asked for and the rule
 * dropped is said once (`dropped`); the read tools the default names are not.
 */
export function helperToolsFor(input: HelperToolsInput): HelperToolsResult {
  const asked = input.requested ?? [...HELPER_READ_TOOLS, ...HELPER_CC_READ_TOOLS];
  const out = new Set<string>();
  const dropped: HelperToolsResult["dropped"] = [];
  const drop = (name: string, why: HelperToolsResult["dropped"][number]["why"]) => {
    if (input.requested !== undefined && !dropped.some((d) => d.name === name))
      dropped.push({ name, why });
  };
  for (const name of asked) {
    if (neverForHelper(name) && name !== "cc:Bash") {
      drop(name, "never");
      continue;
    }
    const forms = heldThrough(name, input.parentTools);
    if (!forms.length) {
      drop(name, name === "cc:Bash" ? "never" : "not_held");
      continue;
    }
    for (const form of forms) {
      if (form === RUN_COMMAND_TOOL) {
        if (input.commands) out.add(form);
        else drop(name, "no_commands");
      } else if (HELPER_DRAFT_TOOLS.includes(form)) {
        if (input.drafts) out.add(form);
        else drop(name, "no_drafts");
      } else if (HELPER_TOOLS.has(form)) out.add(form);
      else if (!neverForHelper(form) && input.classOf(form) === "read") out.add(form);
      else drop(name, "not_read");
    }
  }
  return { tools: [...out].sort(), dropped };
}

/**
 * The hooks' second check (HL-1): whether a helper may call a tool at all. The closed list, or a
 * tool outside it whose class is read and that is never named in `HELPER_NEVER`.
 */
export function helperMayCall(tool: { name: string; actionClass: string }): boolean {
  if (neverForHelper(tool.name)) return false;
  if (HELPER_TOOLS.has(tool.name)) return true;
  return tool.actionClass === "read";
}
