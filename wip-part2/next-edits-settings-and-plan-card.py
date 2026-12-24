def ed(P,pairs):
    s=open(P).read()
    for a,b in pairs:
        assert s.count(a)==1,(P,s.count(a),a[:100])
        s=s.replace(a,b)
    open(P,'w').write(s)
def imp(P,line):
    s=open(P).read(); i=s.index('import '); open(P,'w').write(s[:i]+line+'\n'+s[i:])
D='packages/runtime/src/daemon/'
ed(D+'api-types.ts',[('''        oversized: z.string().nullable().optional(),
        /**
         * skills-agents (SK-26, SK-32): the skills the''','''        oversized: z.string().nullable().optional(),
        /**
         * ADR 0136: the titles of the plan's tasks it runs at the same time as; absent when it
         * runs alone, and from an older service.
         */
        beside: z.array(z.string()).optional(),
        /**
         * skills-agents (SK-26, SK-32): the skills the''')])
P=D+'plan-tasks.ts'
ed(P,[('''  const out: PlanTaskView[] = [];
  for (const t of tasks) {
''','''  const together = shaped
    ? plannedTogether(
        [...shaped].map(([key, t]) => ({
          ...{ id: key, depends_on: t.dependsOn, files: t.files, specialist: t.specialist },
        })),
        deps.agentsAtOnce ?? 1,
      )
    : [];
  const besideOf = (key: string | null): string[] =>
    (together.find((g) => key !== null && g.includes(key)) ?? [])
      .filter((k) => k !== key)
      .flatMap((k) => shaped?.get(k)?.title ?? []);
  const out: PlanTaskView[] = [];
  for (const t of tasks) {
    const beside = besideOf(str(t.key));
'''),
('''      ...(oversized ? { oversized } : {}),
      // SK-26''','''      ...(oversized ? { oversized } : {}),
      ...(beside.length ? { beside } : {}),
      // SK-26'''),
('''  has(name: string): boolean;
  forTask(input: {''','''  has(name: string): boolean;
  /** ADR 0136: how many agents may work at once in the project; absent: one. */
  agentsAtOnce?: number;
  forTask(input: {''')])
imp(P,'import { plannedTogether } from "../session/beside.ts";')
ed(D+'server.ts',[('''        ...(planProject
          ? {
              estimate: {
                project: planProject,
''','''        ...(planProject
          ? {
              agentsAtOnce: sideBySideOf(planProject.settings),
              estimate: {
                project: planProject,
''')])
imp(D+'server.ts','import { sideBySideOf } from "../session/beside.ts";')
ed(D+'settings-view.ts',[('''        // 'sites' (the owner's decision of 2026-11-02): what research reads on the web, the same
''','''        // ADR 0136: the app decides what runs together, the person how many at most.
        project({
          key: `project.${SIDE_BY_SIDE_SETTING}`,
          label: "Agents at once",
          value: sideBySideOf(p.settings),
          description: `How many agents may work on ${p.name} at the same time. Forerunner itself starts two tasks together only when neither needs the other's result and each changes different files; the budget stays the same`,
          risk: "low",
        }),
        // 'sites' (the owner's decision of 2026-11-02): what research reads on the web, the same
''')])
imp(D+'settings-view.ts','import { SIDE_BY_SIDE_SETTING, sideBySideOf } from "../session/beside.ts";')
P='packages/commands/src/commands/task.ts'
ed(P,[
('''  /** Its own budget in micro-USD; 0: none (each run stops at its specialist's limit). */
  budget_usd_micro: budgetUsdParam.default(0),
  /** Who does it: a specialist,''','''  /**
   * The files and folders it will change, as paths in the project (ADR 0136): given when known,
   * it may run at the same time as a task that changes others.
   */
  files: filesParam.optional(),
  /** Its own budget in micro-USD; 0: none (each run stops at its specialist's limit). */
  budget_usd_micro: budgetUsdParam.default(0),
  /** Who does it: a specialist,'''),
('''      depends_on: dependsOn,
      budget_usd_micro: params.budget_usd_micro,
''','''      depends_on: dependsOn,
      files: params.files?.length ? params.files : null,
      budget_usd_micro: params.budget_usd_micro,
'''),
('''  specialist: z.string().trim().min(1).max(80).optional(),
});

const splitParams''','''  specialist: z.string().trim().min(1).max(80).optional(),
  /** The files and folders the part changes (ADR 0136); absent: it runs alone. */
  files: filesParam.optional(),
});

const splitParams'''),
('''          depends_on: params.order === "in_turn" ? [previous] : [...task.depends_on],
''','''          depends_on: params.order === "in_turn" ? [previous] : [...task.depends_on],
          files: part.files?.length ? part.files : null,
'''),
('and who does it (a specialist, or \'person\' for a question only the person can answer).",','and who does it (a specialist, or \'person\' for a question only the person can answer), and the files it will change when you know them (it can then run at the same time as a task that changes others).",'),
])
s=open(P).read(); i=s.index('const createParams'); j=s.rfind('\n\n',0,i); 
s=s[:j]+'\n\nconst filesParam = z.array(z.string()).max(200).transform(expectedFiles);'+s[j:]; open(P,'w').write(s)
imp(P,'import { expectedFiles } from "@forerunner/runtime/session/beside";')
P='packages/runtime/src/session/task-check.ts'
s=open(P).read()
def r(a,b,n=1):
    global s
    assert s.count(a)==n,(s.count(a),a[:90]); s=s.replace(a,b)
r('"acceptanceCriteria": [string], "specialist"?: string }], "order"','"acceptanceCriteria": [string], "files"?: [path], "specialist"?: string }], "order"')
r('"acceptanceCriteria": [string], "specialist": string, "after"?','"acceptanceCriteria": [string], "files"?: [path], "specialist": string, "after"?')
r('''    "- A drop is only for a task''','''    "- files names the files or folders a new task or part will change, as paths in the project: only a task that names them can run at the same time as another one.",
    "- A drop is only for a task''')
r('''            acceptanceCriteria: criteria,
            specialist: z.string().trim().min(1).max(80).optional(),
''','''            acceptanceCriteria: criteria,
            files: z.array(z.string()).max(200).optional(),
            specialist: z.string().trim().min(1).max(80).optional(),
''')
r('''    acceptanceCriteria: criteria.default([]),
    specialist: z.string().trim().min(1).max(80),
''','''    acceptanceCriteria: criteria.default([]),
    files: z.array(z.string()).max(200).optional(),
    specialist: z.string().trim().min(1).max(80),
''')
r('add: ["kind", "title", "outcome", "acceptanceCriteria", "specialist",','add: ["kind", "title", "outcome", "acceptanceCriteria", "files", "specialist",')
r('''              acceptance_criteria: p.acceptanceCriteria,
''','''              acceptance_criteria: p.acceptanceCriteria,
              ...(p.files ? { files: p.files } : {}),
''')
r('''            acceptance_criteria: c.acceptanceCriteria,
            specialist: canonical''','''            acceptance_criteria: c.acceptanceCriteria,
            ...(c.files ? { files: c.files } : {}),
            specialist: canonical''')
open(P,'w').write(s)
# UI
ed('apps/ui/src/pages/InboxPage.tsx',[('''                {after.length ? ` · after ${after.map((a) => `"${a}"`).join(", ")}` : ""}
''','''                {after.length ? ` · after ${after.map((a) => `"${a}"`).join(", ")}` : ""}
                {here?.beside?.length
                  ? ` · at the same time as ${here.beside.map((b) => `"${b}"`).join(" and ")}`
                  : ""}
''')])
ed('apps/ui/src/pages/SettingsFields.tsx',[
('  start_by_itself: "When work is ready",\n','  start_by_itself: "When work is ready",\n  side_by_side: "Agents at once",\n'),
('''/**
 * "When work is ready" (d1109''','''/** "Agents at once" (ADR 0136): the most that may work at the same time; the app decides what does. */
export const AGENTS_AT_ONCE = [
  { value: "1", label: "One at a time" },
  { value: "2", label: "Up to 2" },
  { value: "3", label: "Up to 3" },
] as const;

/**
 * "When work is ready" (d1109'''),
('''    case "start_by_itself":
      return v === true ?''','''    case "side_by_side":
      return AGENTS_AT_ONCE.find((o) => o.value === String(v))?.label ?? AGENTS_AT_ONCE[1].label;
    case "start_by_itself":
      return v === true ?'''),
('''    case "start_by_itself":
      return select(''','''    case "side_by_side":
      return select(leaf, AGENTS_AT_ONCE, Number, (c) => String(c ?? 2), projectParam);
    case "start_by_itself":
      return select('''),
])
ed('apps/ui/src/pages/SettingsPage.tsx',[('  "start_by_itself",\n','  "start_by_itself",\n  "side_by_side",\n')])
