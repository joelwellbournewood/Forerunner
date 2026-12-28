/**
 * A step that needs the person's yes (the hooks' approvals), in their words (U-133). Pure: the UI
 * bundles it through `daemon/request-words.ts`. Before, the card's title was "autonomy level 0
 * requires approval for routine_reversible" and its lines "Tool: cc:Write" and "Action class: ...".
 */

/** The tools that write the one file they name (Claude Code's own carry the `cc:` prefix). */
export const WRITES_ONE_FILE: ReadonlySet<string> = new Set([
  "write_file",
  "cc:Write",
  "cc:Edit",
  "cc:MultiEdit",
  "cc:NotebookEdit",
]);

/** The tools that run a command. */
export const RUNS_COMMANDS: ReadonlySet<string> = new Set(["run_command", "cc:Bash"]);

/**
 * What one yes covers for a reversible step of a task: the task's file changes, or its commands.
 * Null: the yes is for this very call (every other step, and always what cannot be taken back).
 */
export function taskWideStep(tool: string, actionClass: string): "files" | "commands" | null {
  if (actionClass !== "routine_reversible") return null;
  return WRITES_ONE_FILE.has(tool) ? "files" : RUNS_COMMANDS.has(tool) ? "commands" : null;
}

const MAY: Record<string, string> = {
  merge_pr: "merge this pull request",
  deploy_staging: "put this online to try it",
  deploy_production: "put this online",
  external_send: "send this",
  destructive: "delete or overwrite this",
  financial: "spend this money",
  credential: "use this sign-in",
  permission_change: "change what it is allowed to do",
  capability_grant: "add this ability",
};

const cut = (s: string, max: number) =>
  s.length > max ? `${s.slice(0, max - 1).replace(/\s+\S*$/, "")}…` : s;
const oneLine = (v: unknown) =>
  (typeof v === "string" ? v : (JSON.stringify(v) ?? "")).replace(/\s+/g, " ").trim();
const fieldsOf = (input: unknown): [string, string][] =>
  input && typeof input === "object" && !Array.isArray(input)
    ? Object.entries(input as Record<string, unknown>)
        .map(([k, v]): [string, string] => [k, oneLine(v)])
        .filter(([, v]) => v)
    : [];

export interface ApprovalWords {
  title: string;
  /**
   * The question where no card stands beside it (a task's status line, which a project on GitHub
   * may show to others): it names the step, never what is in it.
   */
  line: string;
  body: string;
  yes: string;
  no: string;
  details: string[];
}

export function approvalWords(o: {
  tool: string;
  actionClass: string;
  input: unknown;
}): ApprovalWords {
  const fields = fieldsOf(o.input);
  const value = (...names: string[]) => fields.find(([k]) => names.includes(k))?.[1] ?? null;
  const no = "The step does not run, and the task waits for you.";
  const wide = taskWideStep(o.tool, o.actionClass);
  if (wide === "files") {
    const file = value("file_path", "path", "notebook_path");
    return {
      title: "May the agent change files for this task?",
      line: "May the agent change files for this task?",
      body: file ? `The first one: ${file.split(/[\\/]/).pop()}.` : "It has changed nothing yet.",
      yes: "This task may change the project's files. Running commands is asked on its own.",
      no,
      details: fields.map(([k, v]) => `${k.replace(/_/g, " ")}: ${cut(v, 400)}`),
    };
  }
  if (wide === "commands") {
    const command = value("command");
    return {
      title: "May the agent run commands for this task?",
      line: "May the agent run commands for this task?",
      body: command ? `The first one: ${cut(command, 160)}` : "It has run nothing yet.",
      yes: "This task may run commands in the project's folder.",
      no,
      details: command ? [command.slice(0, 1_000)] : [],
    };
  }
  const name = o.tool.replace(/^cc:/, "").replace(/[_:]+/g, " ");
  const what = fields.map(([k, v]) => `${k.replace(/_/g, " ")} ${cut(v, 80)}`).join(", ");
  const title = `May the agent ${MAY[o.actionClass] ?? "take this step"}?`;
  return {
    title,
    line: `${title} The step: ${name}.`,
    body: `The step: ${name}${what ? ` (${cut(what, 240)})` : ""}.`,
    yes: "Allows this one step.",
    no,
    details: fields.map(([k, v]) => `${k.replace(/_/g, " ")}: ${cut(v, 400)}`),
  };
}
