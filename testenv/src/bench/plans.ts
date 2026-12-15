import { slug } from "./roles.ts";

/**
 * What the stand-in project manager plans and what the stand-in specialists write. Plausible,
 * small and deterministic: the same brief gives the same plan, so a journey can be repeated.
 * None of it is a judgement of what a real model would plan.
 */

export interface PlanTaskOut {
  key: string;
  title: string;
  outcome: string;
  acceptanceCriteria: string[];
  priority: "low" | "medium" | "high";
  dependsOn: string[];
  specialist: string;
  riskTier?: number;
}

export interface PlanShape {
  milestone: string;
  successCriteria: string[];
  tasks: PlanTaskOut[];
  decision: { slug: string; title: string; body: string };
  /**
   * What the person's changes did to the plan ("Change the plan", design §3.3), in words, for
   * the plan's reason: the tasks removed and added, and the words it could not place.
   */
  changed: string[];
  /**
   * w8g-journey-tail (W8f-left-40, -41): the titles of the brief's tasks the plan-only block
   * already holds (a line of the same title, any case), left out of the plan. The reply's reason
   * quotes them
   * (NOTHING_NEW_RULE: an empty plan quotes the block's titles that hold the brief), so a partly
   * held brief plans only its new part and an empty plan says whose lines hold it.
   */
  held: string[];
}

export interface PlanOptions {
  /** `chain`: seven tasks, each waiting on the one before (FORERUNNER_BENCH_PLAN=chain). */
  kind: "default" | "chain";
  /**
   * Add a researcher task whose brief names a web address (FORERUNNER_BENCH_PLAN=research,
   * alone or with chain: `chain,research`), so the plan card's "Cannot read the web on this
   * computer" and the research path can be walked (ADR 0107).
   */
  research?: boolean;
  /** Add a task only the person can answer (FORERUNNER_BENCH_PERSON=1). */
  personTask: boolean;
  /** Tasks whose title contains one of these get risk tier 2 (FORERUNNER_BENCH_RISK2). */
  risk2: readonly string[];
  /**
   * skills-agents (SK-26): which skills the plan names per task, from the planning request's
   * "## Skills per specialist" section (FORERUNNER_BENCH_PLAN_SKILLS): `off` (default) names
   * none, so every task gets every skill on for its specialist; `first` gives each task whose
   * specialist has a line the first skill of that line only; `mixed` gives the first
   * specialist task every name of the section (one may not be its specialist's, so the card
   * drops it), the second "skills": [], and the rest no key.
   */
  skills?: "off" | "first" | "mixed";
  /**
   * U-110 (X-6): the three-page site's sitemap and README criteria name the home page's
   * index.html again, with no wait on the home task, as the plan did before W8j-ci-sc10retries
   * (FORERUNNER_BENCH_PLAN=sibling-files), so the plan check before Approve can be walked.
   */
  siblingFiles?: boolean;
  /**
   * U-110 fixup (X-6): the three-page site's pages name each other (FORERUNNER_BENCH_PLAN=
   * sibling-loop): "index.html links about.html and contact.html", and each of the other two
   * pages "links index.html". The plan check cannot make both sides wait (a loop), so one side's
   * check says where the file comes from.
   */
  siblingLoop?: boolean;
}

export interface IntakeInput {
  project: string;
  goal: string;
  /** The brief alone, without the person's changes after it. */
  brief: string;
  /** The request asked for "Plan size: small" (a short brief). */
  smallProject: boolean;
  /**
   * The person's words from "Change the plan" (design §3.3), in the order they asked; the
   * later one wins where they differ. Empty for a plan from the brief alone.
   */
  changes?: readonly string[];
  /**
   * w8-status-read (W8-read-3): the titles the plan-only form's block says the project already
   * has: its own tasks, and what another Forerunner announced or merged on GitHub. The stand-in
   * leaves a task of the same title out, as a model told "Plan only work that is not already in
   * the project" would.
   */
  leaveOut?: readonly string[];
  /**
   * skills-agents (SK-26): the planning request's "## Skills per specialist" lines, by
   * specialist (the registry's name), each skill name in the line's order. Empty when the
   * request has no such section.
   */
  specialistSkills?: Readonly<Record<string, readonly string[]>>;
}

/**
 * skills-agents (SK-26): the "## Skills per specialist" section of a planning request, by
 * specialist: its "- writer-marketing: release-notes, pdf" lines up to the next blank line.
 */
export function specialistSkillsIn(text: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const at = text.indexOf("## Skills per specialist\n");
  if (at < 0) return out;
  const block = text.slice(at).split("\n\n")[0] ?? "";
  for (const line of block.split("\n")) {
    const m = /^- ([a-z0-9-]+): (.+)$/.exec(line);
    if (m?.[1] && m[2])
      out[m[1]] = m[2]
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
  }
  return out;
}

/** The quoted titles of the plan-only form's block (`<<<TASKS ... TASKS>>>`), lowercased. */
export function titlesInBlock(text: string): string[] {
  const block = /<<<TASKS\n([\s\S]*?)\nTASKS>>>/.exec(text)?.[1] ?? "";
  const out: string[] = [];
  for (const line of block.split("\n")) {
    const m = /^- (?:(?:Announced on GitHub by [^:]+|Merged on GitHub): )?"([^"]+)"/.exec(line);
    if (m) out.push((m[1] as string).trim().toLowerCase());
  }
  return out;
}

/**
 * How the intake writes the person's changes after the brief (`briefWithChanges` in
 * packages/runtime/src/session/intake.ts): one change in a sentence, several as a numbered list.
 */
const ONE_CHANGE = /\n\nThe person read the first plan and asked for this change: ([\s\S]*)$/;
const MANY_CHANGES =
  /\n\nThe person read the earlier plans and asked for these changes, in order; the later one wins where they differ:\n([\s\S]*)$/;

/** The brief and the person's changes after it, as the intake request carries them. */
export function splitChanges(text: string): { brief: string; changes: string[] } {
  const one = ONE_CHANGE.exec(text);
  if (one) return { brief: text.slice(0, one.index).trim(), changes: [one[1]?.trim() ?? ""] };
  const many = MANY_CHANGES.exec(text);
  if (many)
    return {
      brief: text.slice(0, many.index).trim(),
      changes: (many[1] ?? "")
        .split("\n")
        .map((l) => /^\s*\d+\.\s+(.*)$/.exec(l)?.[1]?.trim() ?? "")
        .filter(Boolean),
    };
  return { brief: text, changes: [] };
}

const WEB = /\b(web\s?site|web\s?page|webpage|html|landing page|site|page)\b/i;

export function isWebBrief(text: string): boolean {
  return WEB.test(text);
}

function webTasks(quotes: boolean): PlanTaskOut[] {
  const what = quotes ? "a random quote and its author" : "the main content";
  return [
    {
      key: "page",
      title: "Create the page skeleton in index.html",
      outcome: `index.html is a valid HTML5 page that loads styles.css and script.js and has a place for ${what}.`,
      // Only what this task's own run makes: styles.css and script.js are written by the tasks
      // after it, so a criterion that the page links them could not be met here (C-10).
      acceptanceCriteria: [
        "index.html exists and is valid HTML5",
        `index.html has a place for ${what}`,
      ],
      priority: "high",
      dependsOn: [],
      specialist: "coder",
    },
    {
      key: "logic",
      title: quotes
        ? "Show a random quote on every load in script.js"
        : "Add the page behaviour in script.js",
      outcome: quotes
        ? "script.js holds at least ten quotes and puts a random one, with its author, into the page each time it is opened."
        : "script.js fills the page when it is opened.",
      acceptanceCriteria: quotes
        ? [
            "script.js contains at least ten quotes with authors",
            "Opening index.html shows one of them, picked at random",
          ]
        : ["script.js runs without errors when index.html is opened"],
      priority: "high",
      dependsOn: ["page"],
      specialist: "coder",
    },
    {
      key: "style",
      title: "Style the page in styles.css",
      outcome: "styles.css centres the content, uses a readable font size and works on a phone.",
      acceptanceCriteria: [
        "styles.css exists and index.html uses it",
        "The text is readable on a narrow screen",
      ],
      priority: "medium",
      dependsOn: ["page"],
      specialist: "designer",
    },
    {
      key: "check",
      title: "Check that index.html, styles.css and script.js work together",
      outcome: "A short check confirms the three files load together without errors.",
      acceptanceCriteria: [
        "node --check passes on script.js",
        "Every file index.html references exists",
      ],
      priority: "medium",
      dependsOn: ["logic", "style"],
      specialist: "tester",
    },
    {
      key: "readme",
      title: "Write the README: what the page does and how to open it",
      outcome: "README.md says in a few lines what the page does and how to open it locally.",
      acceptanceCriteria: ["README.md explains how to open index.html in a browser"],
      priority: "low",
      dependsOn: ["logic"],
      specialist: "writer-marketing",
    },
  ];
}

/**
 * w8f-journey (W8e-left-47, the two-person journey's step 2): a brief that names three pages ("a
 * home page, an about page and a contact page") is planned as a site of six tasks: two pairs that
 * wait on nothing (the about and contact pages; the sitemap and the README) and one task that
 * waits on another (the styles wait on the home page). The brief's "a guide for <readers>" adds
 * "Write the guide for <readers>" and its "a random quote on the home page" adds the quote task,
 * so a second Forerunner's plan of the same site names them as the first one's do. Null when the
 * brief names fewer than three pages: the other plans stay as they were.
 */
export function pagesOf(text: string): string[] | null {
  const m = /\ban? ([a-z]+) page, an? ([a-z]+) page,? and an? ([a-z]+) page\b/i.exec(text);
  return m ? [m[1], m[2], m[3]].map((w) => (w as string).toLowerCase()) : null;
}

function pagesTasks(
  pages: readonly string[],
  text: string,
  siblingFiles = false,
  siblingLoop = false,
): PlanTaskOut[] {
  const [first, second, third] = pages as [string, string, string];
  /** sibling-loop: a page's criteria also say which other pages it links. */
  const linking = (file: string, ...others: string[]) =>
    siblingLoop ? [`${file} links ${others.join(" and ")}`] : [];
  const tasks: PlanTaskOut[] = [
    {
      key: "home",
      title: `Create the ${first} page in index.html`,
      outcome: `index.html is the site's ${first} page, a valid HTML5 page that links styles.css.`,
      acceptanceCriteria: [
        "index.html exists and is valid HTML5",
        ...linking("index.html", `${second}.html`, `${third}.html`),
      ],
      priority: "high",
      dependsOn: [],
      specialist: "coder",
    },
    {
      key: "style",
      title: "Style the site in styles.css",
      outcome: "styles.css gives the pages one readable look that works on a phone.",
      acceptanceCriteria: ["styles.css exists and index.html uses it"],
      priority: "medium",
      dependsOn: ["home"],
      specialist: "designer",
    },
    {
      key: second,
      title: `Write the ${second} page in ${second}.html`,
      outcome: `${second}.html is the site's ${second} page.`,
      acceptanceCriteria: [
        `${second}.html exists and is valid HTML5`,
        ...linking(`${second}.html`, "index.html"),
      ],
      priority: "medium",
      dependsOn: [],
      specialist: "coder",
    },
    {
      key: third,
      title: `Write the ${third} page in ${third}.html`,
      outcome: `${third}.html is the site's ${third} page.`,
      acceptanceCriteria: [
        `${third}.html exists and is valid HTML5`,
        ...linking(`${third}.html`, "index.html"),
      ],
      priority: "medium",
      dependsOn: [],
      specialist: "coder",
    },
    {
      key: "sitemap",
      title: "List the pages in sitemap.xml",
      outcome: "sitemap.xml lists the site's pages.",
      // W8j-ci-sc10retries (C-10): the sitemap and the README wait on nothing, so their criteria
      // name only the file their own run writes. They named index.html, which only the home
      // task's pull request holds: the stand-in critic sent each back on all 4 of its runs and both
      // ended needing the person (CI 47653778539, scenario 10 on Windows).
      acceptanceCriteria: [
        siblingFiles
          ? "sitemap.xml exists and names index.html"
          : "sitemap.xml exists and lists the site's pages",
      ],
      priority: "low",
      dependsOn: [],
      specialist: "coder",
    },
    {
      key: "readme",
      title: "Write the README: what the site holds and how to open it",
      outcome: "README.md says in a few lines what the site holds and how to open it locally.",
      acceptanceCriteria: [
        siblingFiles
          ? "README.md explains how to open index.html in a browser"
          : "README.md explains how to open the site in a browser",
      ],
      priority: "low",
      dependsOn: [],
      specialist: "writer-marketing",
    },
  ];
  const guide = /\ba guide for ([a-z ]+?)(?:[;,.]|$)/i.exec(text)?.[1]?.trim();
  if (guide)
    tasks.push({
      key: "guide",
      title: `Write the guide for ${guide}`,
      outcome: `The guide for ${guide} explains the site to them.`,
      acceptanceCriteria: ["The guide exists"],
      priority: "low",
      dependsOn: [],
      specialist: "coder",
    });
  if (/\bquotes?\b/i.test(text))
    tasks.push({
      key: "quote",
      title: `Show a random quote on the ${first} page in quote.js`,
      outcome: "quote.js holds at least ten quotes and shows a random one with its author.",
      acceptanceCriteria: ["quote.js contains at least ten quotes with authors"],
      priority: "medium",
      dependsOn: ["home"],
      specialist: "coder",
    });
  return tasks;
}

function genericTasks(goal: string): PlanTaskOut[] {
  return [
    {
      key: "scope",
      title: "Write down the scope in docs/scope.md",
      outcome: `docs/scope.md says what is in and out of scope for: ${goal.slice(0, 120)}`,
      acceptanceCriteria: ["docs/scope.md lists what is in scope and what is not"],
      priority: "high",
      dependsOn: [],
      specialist: "writer-marketing",
    },
    {
      key: "build",
      title: "Build the first working version in src/main.js",
      outcome: "src/main.js runs with node and does the smallest useful thing the brief asks for.",
      acceptanceCriteria: ["node src/main.js exits 0"],
      priority: "high",
      dependsOn: ["scope"],
      specialist: "coder",
    },
    {
      key: "test",
      title: "Add a check for src/main.js in test/main.test.js",
      outcome: "test/main.test.js checks the main behaviour of src/main.js.",
      acceptanceCriteria: ["node --check passes on test/main.test.js"],
      priority: "medium",
      dependsOn: ["build"],
      specialist: "tester",
    },
    {
      key: "readme",
      title: "Write the README with how to run it",
      outcome: "README.md says what the project does and how to run it.",
      acceptanceCriteria: ["README.md has a 'How to run' section"],
      priority: "low",
      dependsOn: ["build"],
      specialist: "writer-marketing",
    },
  ];
}

/**
 * "Plan size: small" (a short brief, design §3.3): one to three tasks, no reviewer, deploy or
 * marketing task; the README is a drafted doc, not a task.
 */
function smallTasks(web: boolean, quotes: boolean, goal: string): PlanTaskOut[] {
  if (web)
    return [
      {
        key: "build",
        title: quotes
          ? "Build the random quote page in index.html, styles.css and script.js"
          : "Build the page in index.html, styles.css and script.js",
        outcome: quotes
          ? "index.html loads styles.css and script.js; script.js holds at least ten quotes and shows a random one with its author each time the page is opened."
          : "index.html loads styles.css and script.js and shows the page's content.",
        acceptanceCriteria: [
          "index.html is valid HTML5 and links styles.css and script.js",
          quotes
            ? "Opening index.html shows one of at least ten quotes, picked at random"
            : "Opening index.html shows the content",
        ],
        priority: "high",
        dependsOn: [],
        specialist: "coder",
      },
      {
        key: "check",
        title: "Check that index.html, styles.css and script.js work together",
        outcome: "A short check confirms the three files load together without errors.",
        acceptanceCriteria: [
          "node --check passes on script.js",
          "Every file index.html references exists",
        ],
        priority: "medium",
        dependsOn: ["build"],
        specialist: "tester",
      },
    ];
  return [
    {
      key: "build",
      title: "Build the first working version in src/main.js",
      outcome: `src/main.js runs with node and does the smallest useful thing for: ${goal.slice(0, 120)}`,
      acceptanceCriteria: ["node src/main.js exits 0"],
      priority: "high",
      dependsOn: [],
      specialist: "coder",
    },
    {
      key: "test",
      title: "Add a check for src/main.js in test/main.test.js",
      outcome: "test/main.test.js checks the main behaviour of src/main.js.",
      acceptanceCriteria: ["node --check passes on test/main.test.js"],
      priority: "medium",
      dependsOn: ["build"],
      specialist: "tester",
    },
  ];
}

function chainTasks(web: boolean): PlanTaskOut[] {
  const steps = web
    ? [
        ["Create index.html", "index.html", "coder"],
        ["Add the quote list in quotes.js", "quotes.js", "coder"],
        ["Pick a random quote in script.js", "script.js", "coder"],
        ["Style the page in styles.css", "styles.css", "designer"],
        ["Add a 'New quote' button in button.js", "button.js", "coder"],
        // A tester writes its notes in checks/<its title as a slug>.md (role-player): the step
        // names that file. It named check-notes.md, which a tester never writes: the stand-in
        // critic sent the tester's runs back until the retry ladder gave the step to a coder,
        // three runs in all (W8j-ci-sc10retries, C-10).
        ["Check every file loads", `checks/${slug("Check every file loads")}.md`, "tester"],
        ["Write the README.md", "README.md", "writer-marketing"],
      ]
    : [1, 2, 3, 4, 5, 6, 7].map((n) => [
        `Step ${n} of 7: write part ${n} in parts/part-${n}.md`,
        `parts/part-${n}.md`,
        n % 2 ? "writer-marketing" : "coder",
      ]);
  return steps.map(([title, file, specialist], i) => ({
    key: `step${i + 1}`,
    title: title as string,
    outcome: `${file} exists and builds on the step before.`,
    acceptanceCriteria: [`${file} exists`],
    priority: "medium" as const,
    dependsOn: i === 0 ? [] : [`step${i}`],
    specialist: specialist as string,
  }));
}

/**
 * The researcher's task of FORERUNNER_BENCH_PLAN=research: its outcome names a web address, so
 * the stand-in researcher reads it with `web_fetch` when that is offered and writes the notes
 * from it (or says under "Uncertainty" that the page could not be read).
 */
function researchTask(): PlanTaskOut {
  return {
    key: "research",
    title: "Research the subject in research/notes.md",
    outcome:
      "research/notes.md says what the brief needs to know, each fact with the address of the page it came from, starting at https://example.com/.",
    acceptanceCriteria: ["research/notes.md cites the page each fact came from"],
    priority: "medium",
    dependsOn: [],
    specialist: "researcher",
  };
}

// ---------------------------------------------------------------------------------------
// "Change the plan" (design §3.3): the stand-in reads the person's words
// ---------------------------------------------------------------------------------------

const REMOVE = /^(?:please\s+)?(?:drop|remove|delete|skip|cut|omit|leave\s+out)\s+(.+)$/i;
const ADD = /^(?:please\s+)?(?:also\s+)?(?:add|include|insert)\s+(.+)$/i;
/** A clause starts at a verb the stand-in knows; "and", "then", commas and full stops join them. */
const CLAUSE_BREAK =
  /\s*(?:[,;.]\s*(?:and\s+|then\s+)?|\s+(?:and\s+then|and|then)\s+)(?=(?:please\s+)?(?:also\s+)?(?:drop|remove|delete|skip|cut|omit|leave\s+out|add|include|insert)\b)/i;
const NOT_A_NAME = new Set([
  "the",
  "a",
  "an",
  "one",
  "another",
  "and",
  "for",
  "with",
  "of",
  "task",
]);

/** "the check task." -> "check"; "a README task" -> "README". */
function objectOf(words: string): string {
  return words
    .replace(/[.!?]+$/, "")
    .replace(/^(?:the|a|an|one|another)\s+/i, "")
    .replace(/\s+(?:tasks?|steps?)$/i, "")
    .trim();
}

/** The tasks a name points at: the key, the title holding it, or every word of it (or its stem). */
function named(tasks: readonly PlanTaskOut[], name: string): PlanTaskOut[] {
  const n = name.toLowerCase();
  const words = n.split(/[^a-z0-9.]+/).filter((w) => w.length >= 3 && !NOT_A_NAME.has(w));
  const hit = (t: PlanTaskOut, stem: boolean) => {
    const title = t.title.toLowerCase();
    if (t.key === n || title.includes(n)) return true;
    return (
      words.length > 0 &&
      words.every((w) => title.includes(stem ? w.slice(0, Math.max(4, w.length - 3)) : w))
    );
  };
  const exact = tasks.filter((t) => hit(t, false));
  return exact.length ? exact : tasks.filter((t) => hit(t, true));
}

/** The task added for "add <name>": the stand-in's own README or check task, else the words. */
function addedTask(
  name: string,
  clause: string,
  tasks: readonly PlanTaskOut[],
  ctx: { web: boolean; quotes: boolean; goal: string },
): PlanTaskOut {
  const full = ctx.web ? webTasks(ctx.quotes) : genericTasks(ctx.goal);
  const template = /readme/i.test(name)
    ? full.find((t) => t.key === "readme")
    : /\b(?:checks?|tests?)\b/i.test(name)
      ? full.find((t) => t.key === "check" || t.key === "test")
      : undefined;
  const keys = new Set(tasks.map((t) => t.key));
  const first = tasks.find((t) => t.specialist !== "person")?.key;
  const base: PlanTaskOut = template ?? {
    key: slug(name, 20),
    title: `${clause.charAt(0).toUpperCase()}${clause.slice(1)}`
      .replace(/[.!?]+$/, "")
      .replace(/\s+(?:tasks?|steps?)$/i, ""),
    outcome: `${name}, as the person asked when they changed the plan.`,
    acceptanceCriteria: [`${name.charAt(0).toUpperCase()}${name.slice(1)} is done as asked`],
    priority: "medium",
    dependsOn: [],
    specialist: "coder",
  };
  let key = base.key;
  for (let i = 2; keys.has(key); i++) key = `${base.key}-${i}`;
  const deps = base.dependsOn.filter((d) => keys.has(d));
  return {
    ...base,
    key,
    dependsOn: deps.length ? deps : first ? [first] : [],
  };
}

/**
 * The plan after the person's changes, in order: "drop|remove|delete|skip|cut|omit|leave out
 * <name>" removes the tasks it names (its key, a title holding it, or every word of it), "add|
 * include|insert <name>" adds a task (the stand-in's own README or check task for a README,
 * check or test, else a task titled with the person's words), and anything else is named as
 * words it could not place. The plan keeps at least one task; a task that waited on a removed
 * one waits on what that one waited on.
 */
export function applyChanges(
  tasks: readonly PlanTaskOut[],
  changes: readonly string[],
  ctx: { web: boolean; quotes: boolean; goal: string },
): { tasks: PlanTaskOut[]; changed: string[] } {
  let out = [...tasks];
  const changed: string[] = [];
  for (const change of changes) {
    for (const raw of change.split(CLAUSE_BREAK)) {
      const said = raw.trim();
      const clause = said.replace(/[.!?]+$/, "");
      if (!clause) continue;
      const remove = REMOVE.exec(clause);
      const add = remove ? null : ADD.exec(clause);
      if (remove?.[1]) {
        const hits = named(out, objectOf(remove[1]));
        if (!hits.length) {
          changed.push(`could not place "${said}": no task is called that`);
          continue;
        }
        let gone = hits;
        if (gone.length >= out.length) {
          const keep = gone.at(0) as PlanTaskOut;
          gone = gone.slice(1);
          changed.push(`kept "${keep.title}" so the plan has a task`);
        }
        const removed = new Map(gone.map((t) => [t.key, t]));
        const resolve = (key: string, seen = new Set<string>()): string[] => {
          const r = removed.get(key);
          if (!r) return [key];
          if (seen.has(key)) return [];
          seen.add(key);
          return r.dependsOn.flatMap((d) => resolve(d, seen));
        };
        out = out
          .filter((t) => !removed.has(t.key))
          .map((t) => ({ ...t, dependsOn: [...new Set(t.dependsOn.flatMap((d) => resolve(d)))] }));
        for (const t of gone) changed.push(`removed "${t.title}"`);
      } else if (add?.[1]) {
        const name = objectOf(add[1]);
        const task = addedTask(name, clause, out, ctx);
        const already = out.find((t) => t.title === task.title);
        if (already) {
          changed.push(`kept "${already.title}", which was already in the plan`);
          continue;
        }
        out = [...out, task];
        changed.push(`added "${task.title}"`);
      } else {
        changed.push(`could not place "${said}"`);
      }
    }
  }
  return { tasks: out, changed };
}

function personTask(web: boolean): PlanTaskOut {
  return {
    key: "decide",
    title: web ? "Decide where the page is published" : "Decide who the project is for",
    outcome: "The person's answers are in the decision record.",
    acceptanceCriteria: web
      ? [
          "Where should the page be published: GitHub Pages, Netlify, or only as a local file?",
          "Should the quotes be in English only?",
        ]
      : ["Who is the first user of this project?", "What must the first version do?"],
    priority: "high",
    dependsOn: [],
    specialist: "person",
  };
}

export function planFor(input: IntakeInput, opts: PlanOptions): PlanShape {
  const text = `${input.goal}\n${input.brief}`;
  const web = isWebBrief(text);
  const quotes = /\bquotes?\b/i.test(text);
  // w8f-journey (W8e-left-47): a brief naming three pages is a site of six tasks.
  const pages = opts.kind === "chain" ? null : pagesOf(input.brief);
  let tasks =
    opts.kind === "chain"
      ? chainTasks(web)
      : pages
        ? pagesTasks(pages, input.brief, opts.siblingFiles === true, opts.siblingLoop === true)
        : input.smallProject
          ? smallTasks(web, quotes, input.goal || input.brief)
          : web
            ? webTasks(quotes)
            : genericTasks(input.goal);
  if (opts.personTask) {
    const decide = personTask(web);
    const last = tasks.at(-1);
    tasks = [
      decide,
      ...tasks.slice(0, -1),
      ...(last ? [{ ...last, dependsOn: [...last.dependsOn, decide.key] }] : []),
    ];
  }
  if (opts.research) tasks = [...tasks, researchTask()];
  // The person's changes come last: they change the plan the brief gave (design §3.3).
  const asked = applyChanges(tasks, input.changes ?? [], {
    web,
    quotes,
    goal: input.goal || input.brief,
  });
  tasks = asked.tasks;
  // w8-status-read: what the project already has (or another Forerunner does) is left out.
  // w8-journey (W8c-left-24): every title, when the block names them all: a plan with no task,
  // as a model that leaves out what is already done or announced would answer. Before, it kept
  // the whole plan in that case. w8f-journey (W8e-left-42): the intake answers such a plan with
  // its nothing-new sentence ("Nothing new to plan: ..."); before, it refused it ("the plan has
  // no task", "Claude's plan was missing its tasks.").
  const known = new Set((input.leaveOut ?? []).map((t) => t.toLowerCase()));
  // w8g-journey-tail (W8f-left-40, -41): what the block holds is said in the reason.
  const held = tasks.filter((t) => known.has(t.title.toLowerCase())).map((t) => t.title);
  if (known.size) {
    const kept = tasks.filter((t) => !known.has(t.title.toLowerCase()));
    const keys = new Set(kept.map((t) => t.key));
    tasks = kept.map((t) => ({ ...t, dependsOn: t.dependsOn.filter((k) => keys.has(k)) }));
  }
  if (opts.risk2.length)
    tasks = tasks.map((t) =>
      opts.risk2.some((n) => n && t.title.toLowerCase().includes(n.toLowerCase()))
        ? { ...t, riskTier: 2 }
        : t,
    );
  const decision = web
    ? {
        slug: "plain-static-page",
        title: "A plain static page, no build step",
        body: [
          "Decision: a plain page in three files (index.html, styles.css, script.js), opened straight from the folder; no framework, no build step.",
          "",
          "## Decision",
          "",
          "The page is plain HTML, CSS and JavaScript in three files (index.html, styles.css,",
          "script.js), opened straight from the folder. No framework, no build step, no server.",
          "",
          "## Why",
          "",
          "- The brief asks for no build step and a single page.",
          quotes
            ? "- The quotes live in script.js as a list; no network call is needed to show one."
            : "- The content lives in the files themselves; no network call is needed.",
          "",
          "## Assumed",
          "",
          "- Hosting is not decided; the page works as a local file and on any static host.",
        ].join("\n"),
      }
    : {
        slug: "start-small",
        title: "Start with the smallest working version",
        body: [
          "Decision: the smallest version that does what the brief asks, in plain JavaScript run with Node.js.",
          "",
          "## Decision",
          "",
          "Build the smallest version that does what the brief asks, in plain JavaScript run with",
          "Node.js, before adding anything else.",
          "",
          "## Why",
          "",
          "- The brief does not name a stack; Node.js runs on Windows and Linux without setup.",
        ].join("\n"),
      };
  return {
    milestone: web ? "First working page" : "First working version",
    successCriteria: web
      ? ["Opening index.html shows the page with its content", "README.md says how to open it"]
      : ["The first version runs", "README.md says how to run it"],
    tasks,
    decision,
    changed: asked.changed,
    held,
  };
}

/**
 * The plan's reason (in the model-call log, and read by the intake for an empty plan): what the
 * person's changes did, and (w8g-journey-tail, W8f-left-40, -41) the block's titles that hold
 * part or all of the brief, quoted, as NOTHING_NEW_RULE asks of an empty plan: "nothing new to
 * plan: the block already holds "A" and "B"", or for a plan of the new part "planned what the
 * block does not hold; left out "A"".
 */
function reasonOf(plan: PlanShape, name: string): string {
  const quoted = plan.held.map((t) => `"${t}"`).join(", ");
  const parts = [
    plan.tasks.length || !plan.held.length
      ? `planned from the brief for ${name}`
      : `nothing new to plan for ${name}: the block already holds ${quoted}`,
    plan.tasks.length && plan.held.length
      ? `planned what the block does not hold; left out ${quoted}`
      : null,
    plan.changed.length ? `the person's changes: ${plan.changed.join("; ")}` : null,
  ].filter((p): p is string => p !== null);
  return parts.join("; ").slice(0, 480);
}

/**
 * skills-agents (SK-26): the `skills` key each planned task carries, by task key, as
 * FORERUNNER_BENCH_PLAN_SKILLS says (`PlanOptions.skills`); a task absent from the map has none.
 */
function plannedSkillsOf(
  tasks: readonly PlanTaskOut[],
  lines: Readonly<Record<string, readonly string[]>>,
  mode: PlanOptions["skills"],
): Map<string, string[]> {
  const out = new Map<string, string[]>();
  if (!mode || mode === "off" || Object.keys(lines).length === 0) return out;
  const workers = tasks.filter((t) => t.specialist !== "person");
  if (mode === "first") {
    for (const t of workers) {
      const first = lines[t.specialist]?.[0];
      if (first) out.set(t.key, [first]);
    }
    return out;
  }
  const every = [...new Set(Object.values(lines).flat())].sort((a, b) => a.localeCompare(b));
  if (workers[0]) out.set(workers[0].key, every);
  if (workers[1]) out.set(workers[1].key, []);
  return out;
}

/** The intake reply object (IntakeProposalBody in packages/runtime/src/session/intake.ts). */
export function intakeProposal(input: IntakeInput, opts: PlanOptions): Record<string, unknown> {
  const plan = planFor(input, opts);
  const skillsOf = plannedSkillsOf(plan.tasks, input.specialistSkills ?? {}, opts.skills);
  const name = input.project || "the project";
  const goal = input.goal || input.brief.split("\n")[0] || name;
  // Every task a specialist does has an estimate, in run order; a person task needs none.
  const estimated = plan.tasks.filter((t) => t.specialist !== "person");
  const decisionDoc = {
    [`docs/decisions/0001-${plan.decision.slug}.md`]: `# 0001: ${plan.decision.title}\n\n${plan.decision.body}\n`,
  };
  // "Plan size: small": only the README and the decision; Forerunner writes the rest from
  // its templates (the intake's Size rules).
  const docs: Record<string, string> = input.smallProject
    ? {
        "README.md": `# ${name}\n\n${goal}\n\nPlanned by Forerunner (stand-in model).\n`,
        ...decisionDoc,
      }
    : {
        "README.md": `# ${name}\n\n${goal}\n\nPlanned by Forerunner (stand-in model). See docs/overview.md.\n`,
        "docs/overview.md": `# Overview\n\n${goal}\n\n## Brief\n\n${input.brief.slice(0, 1500) || "(no brief)"}\n`,
        "docs/architecture.md": `# Architecture\n\n${
          isWebBrief(`${input.goal}\n${input.brief}`)
            ? "Three static files: index.html (structure), styles.css (look), script.js (behaviour)."
            : "One Node.js entry point, src/main.js, with a check in test/."
        }\n`,
        ...decisionDoc,
      };
  return {
    plan: {
      // What the person's changes did, and what the block holds, in words (the plan's reason is
      // in the model-call log; an empty plan's is read by the intake, W8f-left-41).
      reason: reasonOf(plan, name),
      milestones: [
        {
          name: plan.milestone,
          successCriteria: plan.successCriteria,
          targetDate: null,
          tasks: plan.tasks.map((t) => ({
            key: t.key,
            title: t.title,
            outcome: t.outcome,
            acceptanceCriteria: t.acceptanceCriteria,
            priority: t.priority,
            dependsOn: t.dependsOn,
            specialist: t.specialist,
            ...(t.riskTier !== undefined ? { riskTier: t.riskTier } : {}),
            ...(skillsOf.has(t.key) ? { skills: skillsOf.get(t.key) } : {}),
          })),
        },
      ],
      tasks: [],
    },
    docs,
    firstSession: {
      summary: `Start with ${estimated[0]?.title ?? "the first task"} and the tasks that follow from it.`,
      // Every task in plan order, the person's questions at no cost, as the live model lists
      // them (packages/runtime/test/fixtures/intake-live1.json: estimateUsdMicro 0). Before
      // (R-testpaths, leftovers7-merge), the person's task was left out, so the stand-in never
      // reached a first session that starts with a question for the person.
      items: plan.tasks.map((t) => {
        const i = estimated.indexOf(t);
        return {
          key: t.key,
          estimateUsdMicro: t.specialist === "person" ? 0 : 150_000 + i * 25_000,
          rationale:
            t.specialist === "person"
              ? "a question for the person, no specialist cost"
              : i === 0
                ? "nothing else can start before it"
                : `follows ${t.dependsOn.join(", ") || "the plan order"}`,
        };
      }),
    },
  };
}

// ---------------------------------------------------------------------------------------
// What a specialist writes
// ---------------------------------------------------------------------------------------

/** A file name in a brief, a dotted one too ("test/main.test.js"; before, it was not seen). */
const FILE_RE =
  /(?:^|[\s(`'"])((?:[\w-]+\/)*[\w-]+(?:\.[\w-]+)*\.(?:html|css|js|mjs|ts|md|json|txt|py|yml|yaml|csv|svg|xml))\b/gi;

/** Files a brief names (title, outcome, criteria), in order, at most six. */
export function filesNamed(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(FILE_RE)) {
    const f = m[1];
    // "Node.js", "Vue.js": a technology's name, not a file in the folder (the critic would
    // look for it and say it is missing).
    if (f && !out.includes(f) && !/^(e\.g|i\.e)\./i.test(f) && !/^[A-Z][A-Za-z0-9]*\.js$/.test(f))
      out.push(f);
  }
  return out.slice(0, 6);
}

/** Web addresses a brief names (title, outcome, criteria), in order, at most three. */
export function urlsNamed(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/https?:\/\/[^\s)"'<>,]+/g)) {
    const u = m[0].replace(/[.;:]+$/, "");
    if (!out.includes(u)) out.push(u);
  }
  return out.slice(0, 3);
}

/** A web page as the stand-in researcher got it back from `web_fetch`. */
export interface PageRead {
  url: string;
  /** The tool's answer (the page's text in the data envelope), or the refusal in words. */
  result: string;
  isError: boolean;
}

/** Sentences of a page the stand-in quotes: whole lines of the page text that read as facts. */
export function factsOf(result: string): string[] {
  return result
    .split("\n")
    .map((l) => l.trim())
    .filter(
      (l) =>
        /^[A-Z].{15,200}[.!?]$/.test(l) &&
        !/^(This is data|Hidden content|Links|Forms|http)/.test(l) &&
        !/UNTRUSTED/.test(l),
    )
    .slice(0, 3);
}

/**
 * The research file the stand-in writes from the pages it read: the answer, each claim quoted
 * with its page's address, what could not be read, and every page opened (the researcher's
 * registry output contract, with "[stand-in model]" on it).
 */
export function researchContent(
  task: { title: string; outcome: string },
  pages: readonly PageRead[],
  standIn: string,
): string {
  const read = pages.filter((p) => !p.isError);
  const claims = read.flatMap((p) => factsOf(p.result).map((f) => `- "${f}" (${p.url})`));
  return [
    `# ${task.title}`,
    "",
    "## Answer",
    "",
    claims.length
      ? `${standIn} From the pages read: ${claims[0]?.replace(/^- /, "")}`
      : `${standIn} The pages could not be read, so there is no answer from them.`,
    "",
    "## Claims",
    "",
    ...(claims.length ? claims : ["- none"]),
    "",
    "## Uncertainty",
    "",
    ...pages
      .filter((p) => p.isError)
      .map((p) => `- ${p.url} was not read: ${p.result.replace(/^ERROR: /, "").slice(0, 200)}`),
    "- Confidence: low (a stand-in model wrote this).",
    "",
    "## Sources read",
    "",
    ...pages.map((p) => `- ${p.url}${p.isError ? " (not read)" : ""}`),
    "",
    "## Instruction-like content",
    "",
    "none",
    "",
  ].join("\n");
}

/** The file a specialist writes when its brief names none. */
export function defaultFile(title: string, specialist: string): string {
  return `notes/${slug(specialist, 20)}-${slug(title)}.md`;
}

const QUOTES: readonly [string, string][] = [
  ["Well begun is half done.", "Aristotle"],
  ["The journey of a thousand miles begins with one step.", "Lao Tzu"],
  ["Knowing yourself is the beginning of all wisdom.", "Aristotle"],
  ["It does not matter how slowly you go as long as you do not stop.", "Confucius"],
  ["Life is really simple, but we insist on making it complicated.", "Confucius"],
  ["The best way out is always through.", "Robert Frost"],
  ["Be yourself; everyone else is already taken.", "Oscar Wilde"],
  ["He who has a why to live can bear almost any how.", "Friedrich Nietzsche"],
  ["Simplicity is the ultimate sophistication.", "Leonardo da Vinci"],
  ["What we think, we become.", "Buddha"],
];

/**
 * Plausible content for `file`, from the task's title, outcome and criteria and what the
 * specialist read in the folder (`seen`: the files it read, so a README writer that read
 * script.js knows the page shows quotes).
 */
export function contentFor(
  file: string,
  task: { title: string; outcome: string; criteria: string[] },
  seen = "",
  /**
   * The files a page may link: those in the folder or written in the same run. A page links
   * styles.css and script.js only when they are among them (ADR 0104: the page is tried as a
   * person would open it, and a link to a missing file is a problem the critic sees). Absent:
   * both are linked, as before.
   */
  present?: readonly string[],
): string {
  const lower = file.toLowerCase();
  const about = `${task.title}\n${task.outcome}\n${task.criteria.join("\n")}\n${seen}`;
  const quotes = /\bquotes?\b/i.test(about);
  if (lower.endsWith(".html")) {
    const has = (f: string) => !present || present.includes(f);
    // A page links the pages a criterion says it links ("about.html links index.html"), as a
    // worker writes what its check asks, whether or not the other page is there yet.
    const pageLinks = task.criteria.flatMap((c) => {
      const m = /^(\S+\.html) links (.+)$/i.exec(c);
      if (m?.[1]?.toLowerCase() !== lower) return [];
      return filesNamed(m[2] ?? "").filter((f) => f.toLowerCase().endsWith(".html"));
    });
    return [
      "<!doctype html>",
      '<html lang="en">',
      "  <head>",
      '    <meta charset="utf-8" />',
      '    <meta name="viewport" content="width=device-width, initial-scale=1" />',
      `    <title>${quotes ? "A random quote" : "Page"}</title>`,
      ...(has("styles.css") ? ['    <link rel="stylesheet" href="styles.css" />'] : []),
      ...(has("script.js") ? ['    <script src="script.js" defer></script>'] : []),
      "  </head>",
      "  <body>",
      "    <main>",
      quotes
        ? '      <blockquote id="quote">Loading a quote…</blockquote>\n      <p id="author"></p>'
        : '      <h1 id="title">Hello</h1>\n      <p id="content"></p>',
      ...(pageLinks.length
        ? [
            "      <nav>",
            ...[...new Set(pageLinks)].map((f) => `        <a href="${f}">${f}</a>`),
            "      </nav>",
          ]
        : []),
      "    </main>",
      "  </body>",
      "</html>",
      "",
    ].join("\n");
  }
  if (lower.endsWith(".css")) {
    return [
      "body {",
      "  margin: 0;",
      "  min-height: 100vh;",
      "  display: grid;",
      "  place-items: center;",
      "  font-family: Georgia, 'Times New Roman', serif;",
      "  background: #f7f4ee;",
      "  color: #222;",
      "}",
      "",
      "main {",
      "  max-width: 40rem;",
      "  padding: 2rem;",
      "  text-align: center;",
      "}",
      "",
      "blockquote {",
      "  font-size: clamp(1.4rem, 4vw, 2.2rem);",
      "  line-height: 1.4;",
      "  margin: 0 0 1rem;",
      "}",
      "",
      "#author {",
      "  font-style: italic;",
      "  color: #555;",
      "}",
      "",
    ].join("\n");
  }
  if (lower.endsWith(".js") || lower.endsWith(".mjs")) {
    if (quotes && !/test/.test(lower)) {
      return [
        "// Shows a random quote each time the page is opened.",
        "const QUOTES = [",
        ...QUOTES.map(
          ([q, a]) => `  { text: ${JSON.stringify(q)}, author: ${JSON.stringify(a)} },`,
        ),
        "];",
        "",
        "function pickQuote(list) {",
        "  return list[Math.floor(Math.random() * list.length)];",
        "}",
        "",
        "if (typeof document !== 'undefined') {",
        "  document.addEventListener('DOMContentLoaded', () => {",
        "    const quote = pickQuote(QUOTES);",
        "    document.getElementById('quote').textContent = quote.text;",
        "    document.getElementById('author').textContent = '— ' + quote.author;",
        "  });",
        "}",
        "",
      ].join("\n");
    }
    return [
      `// ${task.title}`,
      `// ${task.outcome}`,
      "function main() {",
      `  return ${JSON.stringify(task.outcome.slice(0, 80))};`,
      "}",
      "",
      "if (typeof process !== 'undefined' && process.argv[1] && process.argv[1].endsWith('main.js')) {",
      "  console.log(main());",
      "}",
      "",
    ].join("\n");
  }
  if (lower.endsWith(".json"))
    return `${JSON.stringify({ name: slug(task.title), private: true }, null, 2)}\n`;
  if (lower.endsWith(".py"))
    return `# ${task.title}\nprint(${JSON.stringify(task.outcome.slice(0, 80))})\n`;
  // W8j-ci-sc10retries: "List the pages in sitemap.xml" writes a sitemap (before, the .xml was
  // not seen as a file and the coder wrote notes/coder-list-the-pages-in-sitemap-xml.md).
  if (lower.endsWith(".xml"))
    return [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      "  <url><loc>index.html</loc></url>",
      "</urlset>",
      "",
    ].join("\n");
  if (lower.endsWith("readme.md")) {
    return [
      quotes ? "# A random quote" : `# ${task.title.replace(/^Write (the )?/i, "")}`,
      "",
      quotes
        ? "A one-page website that shows a random quote each time it is opened."
        : task.outcome,
      "",
      "## How to open it",
      "",
      "Open `index.html` in any web browser (double-click it). There is no build step and",
      "nothing to install.",
      "",
    ].join("\n");
  }
  return [
    `# ${task.title}`,
    "",
    task.outcome,
    "",
    "## Covers",
    "",
    ...task.criteria.map((c) => `- ${c}`),
    "",
  ].join("\n");
}
