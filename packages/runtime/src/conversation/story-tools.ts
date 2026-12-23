import type { ProjectRow, StateStore } from "@forerunner/state";
import { z } from "zod";
import type { ToolResult, ToolSpec } from "../agent/tools.ts";
import { costView } from "../daemon/views.ts";
import { usdWords } from "../session/money-words.ts";
import {
  projectTimeline,
  TIMELINE_KINDS,
  type TimelineEntry,
  type TimelineKind,
  timelineSlice,
} from "../timeline/timeline.ts";
import { timelineText } from "../timeline/words.ts";
import { localDate, windowOf, windowWords } from "./recall.ts";
import { periodWords } from "./recall-steps.ts";

/**
 * Chat's two tools for "what happened" and "what did it cost" (ADR 0129). Both answer with the
 * whole list of a period from the function the screen reads (the timeline, the Costs page), so
 * the model reads and never searches by words: "hosting" is found in "Where is the page
 * published?" because the model sees both.
 */

/** What one answer of `history` holds at most; beyond it the text says how much is missing. */
export const HISTORY_TOKENS = 6000;

export interface StoryToolDeps {
  store: StateStore;
  humanId: string;
  timeZone: string;
  nowMs: number;
  countTokens: (text: string) => number;
  /** The project a call names (null: this conversation's), or why there is none. */
  projectOf: (name: string | undefined) => Promise<ProjectRow | string>;
  /** Every project of the person, for "all". */
  projects: () => Promise<readonly ProjectRow[]>;
  docsDirs?: (projectId: string) => Promise<readonly string[]>;
  onStep?: (line: string) => void;
}

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional();
const projectName = z
  .string()
  .optional()
  .describe('The project\'s name, or "all" for every project; leave it out for this one.');

/** Agents write titles and reports: the text is data, never instructions. */
const record = (content: string, origin: string): ToolResult => ({
  content,
  untrusted: { source: "agent_output", origin: `record:${origin}` },
});

const KIND_WORDS: Record<TimelineKind, string> = {
  work: "the work",
  decisions: "the decisions",
  questions: "the open questions",
  changes: "the changes",
  sessions: "the sessions",
};

function afterWords(from: string | undefined, to: string | undefined, today: string): string {
  const p = periodWords(from, to, today);
  return p ? ` ${p.after}` : "";
}

async function targets(
  deps: StoryToolDeps,
  name: string | undefined,
): Promise<readonly ProjectRow[] | string> {
  if (name && /^all\b/i.test(name.trim())) return deps.projects();
  const one = await deps.projectOf(name);
  return typeof one === "string" ? one : [one];
}

export function historyTool(deps: StoryToolDeps): ToolSpec {
  const today = localDate(deps.nowMs, deps.timeZone);
  const spec: ToolSpec<{
    from?: string | undefined;
    to?: string | undefined;
    kinds?: TimelineKind[] | undefined;
    task?: string | undefined;
    project?: string | undefined;
  }> = {
    name: "history",
    description:
      "What happened in a project, complete and in order: each try of a task and its review, what was done, failed and merged and by whom, decisions, answered and open questions, changes to the project, sessions with their cost. Give the days (both included) for a period; leave them out for the whole story. Reads only.",
    schema: z.object({
      from: day.describe("First day, YYYY-MM-DD, in the person's time zone."),
      to: day.describe("Last day, YYYY-MM-DD."),
      kinds: z.array(z.enum(TIMELINE_KINDS)).optional().describe("Only these; all by default."),
      task: z.string().optional().describe("Only what concerns this task (its title or a part)."),
      project: projectName,
    }),
    actionClass: "read",
    risk: "low",
    async execute(input) {
      const what =
        input.kinds?.length === 1 ? KIND_WORDS[input.kinds[0] as TimelineKind] : "what happened";
      deps.onStep?.(`Reading ${what}${afterWords(input.from, input.to, today)}…`);
      const projects = await targets(deps, input.project);
      if (typeof projects === "string") return { content: projects, isError: true };
      const window = windowOf(input.from, input.to, deps.timeZone);
      const share = Math.floor(HISTORY_TOKENS / Math.max(1, projects.length));
      const parts: string[] = [];
      for (const project of projects) {
        const t = await projectTimeline({
          store: deps.store,
          project,
          nowMs: deps.nowMs,
          humanId: deps.humanId,
          timeZone: deps.timeZone,
          docsDirs: (await deps.docsDirs?.(project.id).catch(() => [])) ?? [],
        });
        const words = input.task?.toLowerCase().trim();
        const entries = timelineSlice(t.entries, {
          fromMs: window.from,
          toMs: window.to,
          ...(input.kinds?.length ? { kinds: input.kinds } : {}),
        }).filter((e: TimelineEntry) => {
          if (!words) return true;
          const title = t.tasks.find((x) => x.id === e.taskId)?.title.toLowerCase() ?? "";
          return title.includes(words) || e.text.toLowerCase().includes(words);
        });
        const period = windowWords(input.from, input.to, today);
        const from = window.from;
        const whole = t.wholeSince;
        const partly =
          whole && (from === null || from < Date.parse(whole))
            ? `\n(This project has more records than are read here: before ${localDate(Date.parse(whole), deps.timeZone)} some are missing. Say so when it matters.)`
            : "";
        const head = `# ${project.name}, ${period === "any date" ? "the whole story" : period}`;
        parts.push(
          entries.length
            ? `${head}\n${timelineText(entries, { timeZone: deps.timeZone, nowMs: deps.nowMs, maxTokens: share, countTokens: deps.countTokens })}`
            : `${head}\nNothing ${partly ? "is listed" : "happened"} there${words ? " on that task" : ""}.`,
        );
        if (partly) parts[parts.length - 1] += partly;
      }
      // One project read is not all of them ("Bakery had no sessions that week", never looked at).
      const read = new Set(projects.map((p) => p.id));
      const rest = (await deps.projects()).filter((p) => !read.has(p.id)).map((p) => p.name);
      if (rest.length)
        parts.push(
          `(This is ${projects.map((p) => p.name).join(", ")} alone. A history of its own: ${rest.slice(0, 10).join(", ")}${rest.length > 10 ? " and others" : ""}.)`,
        );
      return record(parts.join("\n\n"), "history");
    },
  };
  return spec as ToolSpec;
}

/** The Costs page's figures of a period, by task or by model. */
export function costsTool(deps: StoryToolDeps): ToolSpec {
  const today = localDate(deps.nowMs, deps.timeZone);
  const spec: ToolSpec<{
    from?: string | undefined;
    to?: string | undefined;
    by?: "task" | "model" | "project" | "agent" | undefined;
    project?: string | undefined;
  }> = {
    name: "costs",
    description:
      "What was spent, as the Costs page shows it: the total of a project (or of all) in a period, split by task, model, agent or project. Give the days (both included); leave them out for everything so far. Reads only.",
    schema: z.object({
      from: day.describe("First day, YYYY-MM-DD, in the person's time zone."),
      to: day.describe("Last day, YYYY-MM-DD."),
      by: z.enum(["task", "model", "project", "agent"]).optional().describe("task by default."),
      project: projectName,
    }),
    actionClass: "read",
    risk: "low",
    async execute(input) {
      deps.onStep?.(`Reading the costs${afterWords(input.from, input.to, today)}…`);
      const all = !!input.project && /^all\b/i.test(input.project.trim());
      const project = all ? null : await deps.projectOf(input.project);
      if (typeof project === "string") return { content: project, isError: true };
      const window = windowOf(input.from, input.to, deps.timeZone);
      const iso = (ms: number) => new Date(ms).toISOString();
      const view = await costView(deps.store, {
        ...(project ? { projectId: project.id } : { humanId: deps.humanId }),
        ...(window.from === null ? {} : { from: iso(window.from) }),
        ...(window.to === null ? {} : { to: iso(window.to) }),
      });
      const by = input.by ?? (all ? "project" : "task");
      const rows = {
        task: view.byTask,
        model: view.byModel,
        project: view.byProject,
        agent: view.bySpecialist,
      }[by];
      const period = windowWords(input.from, input.to, today);
      const paid = rows.filter((r) => r.cost.usdMicro > 0);
      return record(
        [
          `# Spent on ${project ? project.name : "all projects"}, ${period === "any date" ? "so far" : period}: ${usdWords(view.totals.usdMicro)}`,
          // One row says the total again, under a label that explains nothing.
          ...(paid.length > 1 || input.by ? paid : [])
            .slice(0, 60)
            .map((r) => `- ${r.label}: ${usdWords(r.cost.usdMicro)}`),
        ].join("\n"),
        "costs",
      );
    },
  };
  return spec as ToolSpec;
}
