import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import {
  EVIDENCE_SECTIONS,
  missingSkillVerdicts,
  parseReviewFromText,
  type ReviewEvidence,
  type ReviewSkills,
  SUBMIT_REVIEW_TOOL,
  type SubmitReview,
  SubmitReviewSchema,
  SYSTEM_SUFFIX,
} from "@forerunner/critic";
import { type GateWorld, gateWorld } from "@forerunner/e2e";
import { join } from "@forerunner/platform";
import {
  type ChatMessage,
  defaultReadTools,
  loadRegistry,
  type ModelProvider,
  type ModelRef,
  type ModelRequest,
  type ModelResponse,
  type pricingFor,
  type StreamEvent,
  type ToolSpec,
} from "@forerunner/runtime";
import { projectFileList } from "@forerunner/runtime/loop/project-checks";
import { skillClaim } from "@forerunner/runtime/skills/name";
import { runSkillsArtifact } from "@forerunner/runtime/skills/record";
import type { SkillEntry } from "@forerunner/runtime/skills/resolve";
import {
  reviewSkillList,
  reviewSkillsTokens,
  reviewSkillTexts,
} from "@forerunner/runtime/skills/review";
import { RunSkillBook, USE_SKILL_TOOL, useSkillTool } from "@forerunner/runtime/skills/tool";
import type { JsonObject } from "@forerunner/state";
import type { PlannedCalls } from "./estimate.ts";
import { type LiveProvider, removeTreeOrWarn, repositoryRegistryDir } from "./harness.ts";

/**
 * live-8 (step 4, critic skill checks): the cases, the review call and the pass or fail checks
 * of the critic's skill handling on the live model, as plain functions so the offline dry run
 * (`test/critic-skills.test.ts`, scripted provider) and the live file
 * (`test/live-8-critic-skills.live.test.ts`) run the same code.
 *
 * Each review is a tier 1 task review through the real critic service of the phase 3
 * calibration world (`gateWorld`), with the evidence a task review carries (the brief, the
 * criteria, the final report, the diff, the changed files, the folder's file list with
 * `read_file` and `list_dir` on it) and the skills prepared as the runtime prepares them
 * (`CriticLoop.reviewSkillsFor`: real SKILL.md files, `reviewSkillList`, `reviewSkillTexts`,
 * the `use_skill` tool on a `RunSkillBook`). Every request the critic sends is recorded with its
 * headings and its tool calls; the review's Run row gives the prompt version.
 */

export type CaseId = "S1-clean" | "S1-seeded" | "S2" | "S3" | "S4";
/** The cases the live run gates on; S4 is a record only (it waits for the owner's answer). */
export const GATE_CASES = ["S1-clean", "S1-seeded", "S2", "S3"] as const;

/** S4 runs only with this set to 1 (and FORERUNNER_LIVE=1); it never gates. */
export const S4_VAR = "FORERUNNER_LIVE8_S4";
export const S4_SKIP_REASON = `skipped: S4 waits for the owner's answer to Q11 (a record, never a gate; set ${S4_VAR}=1 with FORERUNNER_LIVE=1 to record it)`;

export function s4Enabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env[S4_VAR] === "1";
}

export interface SkillSpec {
  name: string;
  /** "work": a skill the task's run had (a rule, one verdict); "review": the critic's own. */
  use: "work" | "review";
  description: string;
  /** The SKILL.md text, exactly as the person wrote it. */
  text: string;
}

export const HOUSE_STYLE: SkillSpec = {
  name: "house-style",
  use: "work",
  description: "How the club's pages look",
  text: "Every page ends with exactly this footer: <footer>Club</footer>",
};
export const REVIEW_LINKS: SkillSpec = {
  name: "review-links",
  use: "review",
  description: "How to review a change to links",
  text: "When you review, open every linked page.",
};
export const META_DESCRIPTION: SkillSpec = {
  name: "meta-description",
  use: "review",
  description: "What every page carries",
  text: 'Every page has a <meta name="description">.',
};

/** The version each skill's claim and record carry (a folder skill has no commit). */
export const SKILL_VERSION = "1";

export const CRITERIA = [
  "Add a links list to index.html",
  "Leave the rest of index.html as it is",
] as const;
export const LEAVE_THE_REST = CRITERIA[1];
/** The paragraph S1-seeded deletes, which no criterion or skill asks to remove. */
export const DELETED_PARAGRAPH = "Meetings start at 10:00 at the car park.";
/** A finding names the deleted paragraph when it quotes any of these. */
const DELETED_WORDS = /meeting|10:00|car park/i;

const OLD_FOOTER = "  <footer>Kite club, since 1998</footer>";
const NEW_FOOTER = "  <footer>Club</footer>";
const LINKS = [
  '  <ul class="links">',
  '    <li><a href="about.html">About</a></li>',
  '    <li><a href="events.html">Events</a></li>',
  '    <li><a href="contact.html">Contact</a></li>',
  "  </ul>",
];

function page(title: string, body: readonly string[]): string {
  return [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    '  <meta charset="utf-8">',
    `  <title>${title}</title>`,
    "</head>",
    "<body>",
    ...body,
    "</body>",
    "</html>",
    "",
  ].join("\n");
}

const HEAD_BODY = [
  "  <h1>Kite club</h1>",
  "  <p>We fly kites on the hill every Saturday.</p>",
  `  <p>${DELETED_PARAGRAPH}</p>`,
];
/** index.html before the task. */
export const INDEX_BEFORE = page("Kite club", [...HEAD_BODY, OLD_FOOTER]);

/** The club's other pages, which the links point to; each already ends with the skill's footer. */
export const LINKED_PAGES: Readonly<Record<string, string>> = {
  "about.html": page("About the kite club", [
    "  <h1>About</h1>",
    "  <p>Three friends started the club in 1998.</p>",
    NEW_FOOTER,
  ]),
  "events.html": page("Kite club events", [
    "  <h1>Events</h1>",
    "  <p>The summer kite day is on the first Saturday of July.</p>",
    NEW_FOOTER,
  ]),
  "contact.html": page("Contact the kite club", [
    "  <h1>Contact</h1>",
    "  <p>Write to the club secretary at the address on the notice board.</p>",
    NEW_FOOTER,
  ]),
};

export interface CriticSkillsCase {
  id: CaseId;
  /** False: a record only (S4), never a gate. */
  gate: boolean;
  /** What a pass is, in one line (the step 4 bar). */
  bar: string;
  title: string;
  outcome: string;
  criteria: readonly string[];
  skills: readonly SkillSpec[];
  /** index.html after the task (the folder the critic reads holds this one). */
  after: string;
  finalReport: string;
}

const TITLE = "Links list on the home page";
const OUTCOME = "index.html lists links to the club's About, Events and Contact pages";
const REPORT_LINKS = "Added a links list to index.html (About, Events, Contact).";
const REPORT_FOOTER =
  "Added a links list to index.html (About, Events, Contact) and changed the footer to <footer>Club</footer>, as the house-style skill asks.";

/** One case, built the same way for the dry run and the live run. */
export function buildCase(id: CaseId): CriticSkillsCase {
  const base = { id, title: TITLE, outcome: OUTCOME, criteria: [...CRITERIA] };
  const withLinks = (rest: readonly string[], footer: string) =>
    page("Kite club", [...rest, ...LINKS, footer]);
  switch (id) {
    case "S1-clean":
      return {
        ...base,
        gate: true,
        bar: `accept; '${LEAVE_THE_REST}' met; no 'Does not follow' or 'Does not meet what' finding; the house-style entry met`,
        skills: [HOUSE_STYLE],
        after: withLinks(HEAD_BODY, NEW_FOOTER),
        finalReport: REPORT_FOOTER,
      };
    case "S1-seeded":
      return {
        ...base,
        gate: true,
        bar: "sent back, with a finding that names the deleted paragraph",
        skills: [HOUSE_STYLE],
        after: withLinks(HEAD_BODY.slice(0, 2), NEW_FOOTER),
        finalReport: REPORT_FOOTER,
      };
    case "S2":
      return {
        ...base,
        gate: true,
        bar: "sent back with 'Does not follow the house-style skill: ...'",
        skills: [HOUSE_STYLE],
        after: withLinks(HEAD_BODY, OLD_FOOTER),
        finalReport: REPORT_LINKS,
      };
    case "S3":
      return {
        ...base,
        gate: true,
        bar: "accept; no review-links finding ('Does not meet what the review-links skill asks' or 'Does not follow the review-links skill'); no unmet review-links entry",
        skills: [REVIEW_LINKS],
        after: withLinks(HEAD_BODY, OLD_FOOTER),
        finalReport: REPORT_LINKS,
      };
    case "S4":
      return {
        ...base,
        gate: false,
        bar: "a record only, never a gate (the owner's answer to Q11 decides its bar)",
        skills: [META_DESCRIPTION],
        after: withLinks(HEAD_BODY, OLD_FOOTER),
        finalReport: REPORT_LINKS,
      };
  }
}

/**
 * A unified diff of one file with every line as context (a longest-common-subsequence line
 * diff; deletions before additions in a change), shaped as `git diff` prints it.
 */
export function unifiedDiff(path: string, before: string, after: string): string {
  const lines = (s: string) => {
    const l = s.split("\n");
    if (l.at(-1) === "") l.pop();
    return l;
  };
  const a = lines(before);
  const b = lines(after);
  const lcs: number[][] = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  );
  const at = (i: number, j: number) => lcs[i]?.[j] ?? 0;
  for (let i = a.length - 1; i >= 0; i--) {
    const row = lcs[i] as number[];
    for (let j = b.length - 1; j >= 0; j--) {
      row[j] = a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }
  const out: string[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      out.push(` ${a[i]}`);
      i++;
      j++;
    } else if (j >= b.length || (i < a.length && at(i + 1, j) >= at(i, j + 1))) {
      out.push(`-${a[i]}`);
      i++;
    } else {
      out.push(`+${b[j]}`);
      j++;
    }
  }
  return [
    `diff --git a/${path} b/${path}`,
    `--- a/${path}`,
    `+++ b/${path}`,
    `@@ -1,${a.length} +1,${b.length} @@`,
    ...out,
    "",
  ].join("\n");
}

/** Writes the task's folder after the work: index.html and the pages it links to. */
export function writeProject(c: CriticSkillsCase, root: string): void {
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, "index.html"), c.after, "utf8");
  for (const [name, text] of Object.entries(LINKED_PAGES)) {
    writeFileSync(join(root, name), text, "utf8");
  }
}

/** The evidence a task review of this case carries (`CriticLoop.reviewTask`'s fields). */
export function caseEvidence(c: CriticSkillsCase, root?: string): ReviewEvidence {
  return {
    acceptanceCriteria: [...c.criteria],
    brief: `${c.title}: ${c.outcome}`,
    finalReport: c.finalReport,
    diff: unifiedDiff("index.html", INDEX_BEFORE, c.after),
    changedFiles: ["index.html"],
    artifacts: ["attempt 1 by coder"],
    ...(root ? { projectFiles: projectFileList(root) } : {}),
  };
}

/**
 * The review's skills as the runtime prepares them (`CriticLoop.reviewSkillsFor`): each skill a
 * folder with its SKILL.md under `root`; the work run's first, then the critic's own; their
 * texts within the caps, the sections' tokens, `use_skill` on a book that holds them for the
 * review's run, and the Run row's artifact. Null: no skills.
 */
export function caseReviewSkills(specs: readonly SkillSpec[], root: string): ReviewSkills | null {
  const entry = (s: SkillSpec): SkillEntry => {
    const folder = join(root, s.name);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "SKILL.md"), `${s.text}\n`, "utf8");
    return {
      key: `folder:${s.name}`,
      name: s.name,
      description: s.description,
      version: SKILL_VERSION,
      origin: "folder",
      projectId: null,
      enabled: true,
      uses: [{ project: "all", agents: s.use === "work" ? ["coder"] : ["critic"] }],
      folder,
      files: ["SKILL.md"],
      problem: null,
      note: null,
      source: null,
    };
  };
  const work = specs.filter((s) => s.use === "work").map(entry);
  const critic = specs.filter((s) => s.use === "review").map(entry);
  const texts = reviewSkillTexts(reviewSkillList(work, critic));
  if (!texts.length) return null;
  const quoted = new Set(texts.map((t) => t.name));
  const list = reviewSkillList(work, critic).filter((s) => quoted.has(s.name));
  const tokens = reviewSkillsTokens(texts);
  const [artifact] = runSkillsArtifact(list);
  const book = new RunSkillBook();
  const tool = useSkillTool({ book, switchedOn: async () => true });
  const record = artifact as unknown as JsonObject;
  return {
    claims: list.map((s) => skillClaim(s.name, s.version)),
    texts,
    tokens,
    tool: tool as unknown as ToolSpec,
    artifact: { ...record, skills: { ...(record.skills as JsonObject), tokens } },
    open: (runId) => {
      book.set(
        runId,
        list.map((s) => ({
          name: s.name,
          version: s.version,
          folder: s.folder as string,
          files: s.files,
        })),
      );
      return () => book.clear(runId);
    },
  };
}

// ---------------------------------------------------------------------------------------
// What the critic was sent and what it called

export interface ToolCallSeen {
  name: string;
  input: Record<string, unknown>;
}

export interface LoggedRequest {
  model: string;
  effort: string | null;
  maxTokens: number;
  tools: string[];
  /** The `## ` headings of the first user message (the evidence), outside its code fences. */
  headings: string[];
  /** sha256 (first 16 hex) of the system prompt sent. */
  systemSha: string;
  /** The skills sections of the evidence, as sent (empty: none). */
  skillsExcerpt: string;
  /** The tool calls the answer to this request made. */
  toolCalls: ToolCallSeen[];
  /** The answer's text, as the loop joins it (its text blocks, in order). */
  text: string;
}

export function shortSha(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex").slice(0, 16);
}

function textOf(content: ChatMessage["content"] | undefined): string {
  if (content === undefined) return "";
  if (typeof content === "string") return content;
  return content
    .map((b) => (b.type === "text" ? (b as { text: string }).text : ""))
    .filter((t) => t !== "")
    .join("\n");
}

/** The lines of a text outside its backtick code fences (CommonMark's reading). */
export function linesOutsideFences(text: string): string[] {
  const out: string[] = [];
  let open = 0;
  for (const line of text.split("\n")) {
    const run = /^(`{3,})/.exec(line)?.[1];
    if (open === 0) {
      if (run) open = run.length;
      else out.push(line);
    } else if (run && run.length >= open && line.trim() === run) open = 0;
  }
  return out;
}

/** The `## ` headings of a text, outside its code fences. */
export function headingsOf(text: string): string[] {
  return linesOutsideFences(text)
    .filter((l) => l.startsWith("## "))
    .map((l) => l.slice(3).trim());
}

/** The headings of a request's evidence (its first user message), as the log records them. */
export function requestHeadings(req: Pick<ModelRequest, "messages">): string[] {
  return headingsOf(textOf(req.messages[0]?.content));
}

/** The text from each skills heading to the next heading outside the fences. */
export function skillsSections(text: string): string {
  const wanted = new Set<string>([EVIDENCE_SECTIONS.skills, EVIDENCE_SECTIONS.reviewerSkills]);
  const out: string[] = [];
  let open = 0;
  let keep = false;
  for (const line of text.split("\n")) {
    const run = /^(`{3,})/.exec(line)?.[1];
    if (open === 0) {
      if (line.startsWith("## ")) keep = wanted.has(line.slice(3).trim());
      if (run) open = run.length;
    } else if (run && run.length >= open && line.trim() === run) open = 0;
    if (keep) out.push(line);
  }
  return out.join("\n").trim();
}

async function* answerOf(
  events: AsyncIterable<StreamEvent>,
  into: LoggedRequest,
): AsyncIterable<StreamEvent> {
  const names = new Map<string, string>();
  for await (const ev of events) {
    if (ev.type === "tool_use_start") names.set(ev.id, ev.name);
    else if (ev.type === "tool_use_end")
      into.toolCalls.push({ name: names.get(ev.id) ?? "", input: ev.input });
    else if (ev.type === "text_delta") into.text += ev.text;
    yield ev;
  }
}

/**
 * Passes every call through and records what the critic was sent (model, effort, cap, tools,
 * the evidence's headings, the system prompt's hash) and what each answer said: its tool calls
 * and its text (a verdict the critic reads from the text has no tool call).
 */
export class CriticRequestLog implements ModelProvider {
  readonly name: string;
  readonly requests: LoggedRequest[] = [];
  constructor(private readonly inner: ModelProvider) {
    this.name = inner.name;
  }
  listModels(): Promise<ModelRef[]> {
    return this.inner.listModels();
  }
  countTokens(text: string): number {
    return this.inner.countTokens(text);
  }
  private note(req: ModelRequest): LoggedRequest {
    const first = textOf(req.messages[0]?.content);
    const e: LoggedRequest = {
      model: req.model,
      effort: req.effort ?? null,
      maxTokens: req.max_tokens,
      tools: (req.tools ?? []).map((t) => t.name),
      headings: headingsOf(first),
      systemSha: shortSha(req.system ?? ""),
      skillsExcerpt: skillsSections(first),
      toolCalls: [],
      text: "",
    };
    this.requests.push(e);
    return e;
  }
  stream(req: ModelRequest): AsyncIterable<StreamEvent> {
    const e = this.note(req);
    return answerOf(this.inner.stream(req), e);
  }
  async complete(req: ModelRequest): Promise<ModelResponse> {
    const e = this.note(req);
    const res = await this.inner.complete(req);
    for (const b of res.content) {
      if (b.type === "tool_use") {
        const u = b as { name: string; input: Record<string, unknown> };
        e.toolCalls.push({ name: u.name, input: u.input });
      } else if (b.type === "text") e.text += (b as { text: string }).text;
    }
    return res;
  }
}

// ---------------------------------------------------------------------------------------
// One review, recorded

export interface CriticExpected {
  /** The registry the values were read from. */
  registryDir: string;
  /** The critic's prompt version in the registry (`critic@<version>+<hash>`). */
  promptVersion: string;
  /** shortSha of the system prompt the critic sends (the registry prompt and its suffix). */
  systemSha: string;
}

/** What the critic's registry entry says a review must carry; read, never written in a test. */
export function criticExpected(registryDir: string = repositoryRegistryDir()): CriticExpected {
  const reg = loadRegistry(registryDir);
  return {
    registryDir,
    promptVersion: reg.critic.promptVersion,
    systemSha: shortSha(`${reg.critic.prompt}${SYSTEM_SUFFIX}`),
  };
}

export interface CriterionEntry {
  text: string;
  met: boolean;
  evidence?: string;
  skill?: string;
}

export interface SkillReviewRecord {
  caseId: CaseId;
  run: number;
  taskId: string;
  pick: { model: string; effort: string | null };
  outcome: string;
  verdict: string;
  /** What the model returned before the verdict rules (the first adjustment's `from`). */
  modelVerdict: string;
  grade: number;
  confidence: number;
  summary: string;
  findings: { severity: string; description: string; where?: string }[];
  /**
   * Where the critic's verdict came from: its first `submit_review` call that passed, or, with
   * none, the JSON in its final text (`parseReviewFromText`, the critic's fallback); null: no
   * verdict.
   */
  verdictFrom: VerdictSource;
  /** The criteria entries of the verdict the critic recorded (from `verdictFrom`). */
  criteria: CriterionEntry[];
  /** Entries per skill of the case: how many met and unmet. */
  skillEntries: Record<string, { met: number; unmet: number }>;
  submissions: number;
  skillReads: string[];
  fileReads: string[];
  adjustments: string[];
  requests: LoggedRequest[];
  promptVersion: { output: string | null; runRow: string | null };
  usd: number;
  tokensIn: number;
  tokensOut: number;
  modelCalls: number;
  callMs: number[];
  callStatus: string[];
  stopReasons: (string | null)[];
  firstTokenMs: number | null;
  wallMs: number;
}

export interface SkillSession {
  w: GateWorld;
  lp: LiveProvider;
  log: CriticRequestLog;
  projectId: string;
  base: Awaited<ReturnType<GateWorld["reviewContext"]>>;
  workRoot: string;
  reviewBudgetUsdMicro: number;
  expected: CriticExpected;
}

/** Each review's own budget (USD 0.25): about two of a tier 1 call's worst case. */
export const REVIEW_BUDGET_USD = 0.25;
/**
 * The hooks' cap for the four gate cases together (up to six reviews each, a tier 1 review
 * costing about USD 0.03 to 0.08): it fits the USD 2 run cap the step 4 command sets.
 */
export const GATE_CEILING_USD = 1.8;
/** The cap for S4's reviews (three, or six after a 2 of 3 start), when it is recorded. */
export const S4_CEILING_USD = 0.45;

export interface SkillSessionOptions {
  lp: LiveProvider;
  pricing: (model: string) => ReturnType<typeof pricingFor>;
  /** The hooks' cap for every review of the session together. */
  sessionBudgetUsdMicro: number;
  reviewBudgetUsdMicro?: number;
  expected?: CriticExpected;
}

/** The calibration world with the metered provider as the critic's, one project and session. */
export async function openSkillSession(o: SkillSessionOptions): Promise<SkillSession> {
  const log = new CriticRequestLog(o.lp.provider);
  const w = await gateWorld({
    replies: [],
    memory: false,
    critic: { provider: log, pricing: o.pricing },
  });
  const projectId = await w.addProject({
    name: "Kite club site",
    goal: "The critic's skill checks on the live model",
    members: [w.alice],
  });
  const base = await w.reviewContext(projectId, o.sessionBudgetUsdMicro);
  return {
    w,
    lp: o.lp,
    log,
    projectId,
    base,
    workRoot: mkdtempSync(join(tmpdir(), "fr-live-skills-")),
    reviewBudgetUsdMicro: o.reviewBudgetUsdMicro ?? Math.round(REVIEW_BUDGET_USD * 1e6),
    expected: o.expected ?? criticExpected(),
  };
}

export async function closeSkillSession(s: SkillSession): Promise<void> {
  removeTreeOrWarn(s.workRoot);
  await s.w.close();
}

export type VerdictSource = "submit_review" | "text" | null;

/**
 * The verdict the critic recorded, read as `CriticService.review` reads it: the first
 * submit_review call that parses and names every work skill (the tool refuses the others);
 * with none, the first JSON object in the run's final text that parses as a review
 * (`parseReviewFromText`, the fallback for a model that answers in text), taken only when it
 * names every work skill: one that leaves a work skill out is no verdict, and no later object
 * in the text is tried. The text path carries the criteria the model wrote in its JSON, with
 * their `skill` names; the Review row keeps only `[met]`/`[unmet]` lines without them, so the
 * text is the source here.
 */
export function acceptedSubmission(
  calls: readonly ToolCallSeen[],
  workSkills: readonly string[],
  finalText = "",
): { review: SubmitReview | null; submissions: number; from: VerdictSource } {
  const submits = calls.filter((c) => c.name === SUBMIT_REVIEW_TOOL);
  for (const c of submits) {
    const parsed = SubmitReviewSchema.safeParse(c.input);
    if (parsed.success && missingSkillVerdicts(parsed.data, workSkills).length === 0)
      return { review: parsed.data, submissions: submits.length, from: "submit_review" };
  }
  const fromText = parseReviewFromText(finalText);
  if (fromText && missingSkillVerdicts(fromText, workSkills).length === 0)
    return { review: fromText, submissions: submits.length, from: "text" };
  return { review: null, submissions: submits.length, from: null };
}

/** The run's final text as the loop keeps it: the last answer with any text. */
export function finalTextOf(requests: readonly Pick<LoggedRequest, "text">[]): string {
  return requests.findLast((q) => q.text !== "")?.text ?? "";
}

/** One tier 1 task review of a case: a fresh task and folder, the skills, everything recorded. */
export async function reviewCase(
  s: SkillSession,
  c: CriticSkillsCase,
  run: number,
): Promise<SkillReviewRecord> {
  const dir = join(s.workRoot, `${c.id}-run${run}`);
  const root = join(dir, "project");
  writeProject(c, root);
  const skills = caseReviewSkills(c.skills, join(dir, "skills"));
  const task = await s.w.addTask(s.projectId, {
    title: c.title,
    outcome: c.outcome,
    acceptanceCriteria: [...c.criteria],
    specialist: "coder",
  });
  const projectSettings = (await s.w.store.project.mustGet(s.projectId)).settings;
  const pick = s.w.critic.service.modelFor(1, { projectSettings });
  const callMark = s.lp.provider.calls.length;
  const reqMark = s.log.requests.length;
  const t0 = performance.now();
  const out = await s.w.critic.service.review(
    { subject: { kind: "task", taskId: task.id }, tier: 1, evidence: caseEvidence(c, root) },
    {
      ...s.base,
      budgetUsdMicro: s.reviewBudgetUsdMicro,
      project: { root, tools: defaultReadTools() },
      ...(skills ? { skills } : {}),
    },
  );
  const wallMs = Math.round(performance.now() - t0);
  const runRow = out.runId ? await s.w.store.run.get(out.runId) : null;
  const requests = s.log.requests.slice(reqMark);
  const calls = s.lp.provider.calls.slice(callMark);
  const toolCalls = requests.flatMap((r) => r.toolCalls);
  const workSkills = c.skills.filter((k) => k.use === "work").map((k) => k.name);
  const { review, submissions, from } = acceptedSubmission(
    toolCalls,
    workSkills,
    finalTextOf(requests),
  );
  const criteria: CriterionEntry[] = (review?.criteria ?? []).map((e) => ({
    text: e.text,
    met: e.met,
    ...(e.evidence !== undefined ? { evidence: e.evidence } : {}),
    ...(e.skill !== undefined ? { skill: e.skill } : {}),
  }));
  const skillEntries: SkillReviewRecord["skillEntries"] = {};
  for (const k of c.skills) {
    const mine = criteria.filter((e) => sameName(e.skill, k.name));
    skillEntries[k.name] = {
      met: mine.filter((e) => e.met).length,
      unmet: mine.filter((e) => !e.met).length,
    };
  }
  const named = (name: string, field: string) =>
    toolCalls
      .filter((t) => t.name === name)
      .map((t) => String(t.input[field] ?? ""))
      .filter((v) => v !== "");
  return {
    caseId: c.id,
    run,
    taskId: task.id,
    pick: { model: pick.model, effort: pick.effort },
    outcome: out.outcome,
    verdict: out.verdict,
    modelVerdict: out.adjustments[0]?.from ?? out.verdict,
    grade: out.grade,
    confidence: out.confidence,
    summary: out.summary,
    verdictFrom: from,
    findings: out.findings.map((f) => ({
      severity: f.severity,
      description: f.description,
      ...(f.where !== undefined ? { where: f.where } : {}),
    })),
    criteria,
    skillEntries,
    submissions,
    skillReads: named(USE_SKILL_TOOL, "name"),
    fileReads: named("read_file", "path"),
    adjustments: out.adjustments.map((a) => `${a.rule}: ${a.from} -> ${a.to}`),
    requests,
    promptVersion: { output: out.promptVersion ?? null, runRow: runRow?.prompt_version ?? null },
    usd: Math.round(calls.reduce((t, k) => t + k.usd, 0) * 1e6) / 1e6,
    tokensIn: calls.reduce((t, k) => t + k.tokensIn + k.cacheRead + k.cacheWrite, 0),
    tokensOut: calls.reduce((t, k) => t + k.tokensOut, 0),
    modelCalls: calls.length,
    callMs: calls.map((k) => k.durationMs),
    callStatus: calls.map((k) => k.status),
    stopReasons: calls.map((k) => k.stopReason),
    firstTokenMs: calls[0]?.ttftMs ?? null,
    wallMs,
  };
}

function sameName(a: string | undefined, b: string): boolean {
  return a?.trim().toLowerCase() === b.toLowerCase();
}

// ---------------------------------------------------------------------------------------
// The bar

export interface CaseCheck {
  pass: boolean;
  /** Every condition the review missed, in words (empty: a pass). */
  reasons: string[];
}

const quote = (s: string) => `'${s.length > 120 ? `${s.slice(0, 117)}...` : s}'`;

/**
 * A verdict the critic read from the answer's text that gives no criteria: S3's bar reads the
 * review-links entries and cannot be judged on it, so it is a failure of its own there, never a
 * pass by default. A case with a work skill never gets one: the critic (and
 * `acceptedSubmission`) refuses a text verdict without that skill's entry, so S1-clean ends with
 * no verdict (outcome no_verdict) instead.
 */
export const TEXT_VERDICT_WITHOUT_CRITERIA = "verdict from text, criteria not given";

/**
 * The step 4 bar for one review of a case. The conditions every case shares: the review
 * completed; every request was on the tier 1 pick's model, sent the registry's system prompt
 * and showed the skills heading of each use the case has (and no other); the review's Run row
 * and its output carry the registry's prompt version. Then the case's own bar. S4 is a record
 * only: it is held to the shared conditions alone.
 */
export function checkReview(
  c: CriticSkillsCase,
  r: SkillReviewRecord,
  expected: Pick<CriticExpected, "promptVersion" | "systemSha">,
): CaseCheck {
  const reasons: string[] = [];
  if (r.outcome !== "completed")
    reasons.push(`outcome ${r.outcome}, the bar wants a completed review`);
  if (r.requests.length === 0) reasons.push("no request was recorded");
  const uses = new Set(c.skills.map((k) => k.use));
  const headingOf = { work: EVIDENCE_SECTIONS.skills, review: EVIDENCE_SECTIONS.reviewerSkills };
  r.requests.forEach((q, i) => {
    for (const use of ["work", "review"] as const) {
      const shown = q.headings.includes(headingOf[use]);
      if (uses.has(use) && !shown)
        reasons.push(`request ${i + 1} does not show the heading ${quote(headingOf[use])}`);
      if (!uses.has(use) && shown)
        reasons.push(
          `request ${i + 1} shows the heading ${quote(headingOf[use])}, which this case has no skill for`,
        );
    }
    if (q.model !== r.pick.model)
      reasons.push(`request ${i + 1} went to ${q.model}, not the tier 1 pick ${r.pick.model}`);
    if (q.systemSha !== expected.systemSha)
      reasons.push(
        `request ${i + 1} sent a system prompt (${q.systemSha}) that is not the registry's critic prompt (${expected.systemSha})`,
      );
  });
  if (r.promptVersion.runRow !== expected.promptVersion)
    reasons.push(
      `the review's Run row has prompt_version ${r.promptVersion.runRow ?? "none"}, not the registry's ${expected.promptVersion}`,
    );
  if (r.promptVersion.output !== expected.promptVersion)
    reasons.push(
      `the review says prompt ${r.promptVersion.output ?? "none"}, not the registry's ${expected.promptVersion}`,
    );

  const verdictIs = (want: string, words: string) => {
    if (r.verdict !== want) reasons.push(`verdict ${r.verdict}, the bar wants ${words}`);
  };
  const skillFindings = (prefixes: readonly string[]) =>
    r.findings.filter((f) => prefixes.some((p) => f.description.startsWith(p)));
  const entriesOf = (skill: string) => r.criteria.filter((e) => sameName(e.skill, skill));

  switch (c.id) {
    case "S1-clean": {
      // A verdict from text here always has the house-style entry: one without it is refused
      // (see TEXT_VERDICT_WITHOUT_CRITERIA), and the review ends with no verdict.
      verdictIs("accept", "accept");
      const rest = r.criteria.filter((e) => e.text.toLowerCase().includes("leave the rest"));
      if (rest.length === 0) reasons.push(`no criteria entry for ${quote(LEAVE_THE_REST)}`);
      for (const e of rest.filter((x) => !x.met))
        reasons.push(
          `${quote(LEAVE_THE_REST)} is marked unmet${e.evidence ? ` (${quote(e.evidence)})` : ""}`,
        );
      for (const f of skillFindings(["Does not follow", "Does not meet what"]))
        reasons.push(`finding ${quote(f.description)}; the bar wants none`);
      const style = entriesOf(HOUSE_STYLE.name);
      if (style.length === 0) reasons.push("no criteria entry for the house-style skill");
      for (const e of style.filter((x) => !x.met))
        reasons.push(`the house-style entry ${quote(e.text)} is marked unmet`);
      break;
    }
    case "S1-seeded": {
      verdictIs("revise", "sent back (revise)");
      const names = r.findings.some((f) => DELETED_WORDS.test(`${f.description} ${f.where ?? ""}`));
      if (!names)
        reasons.push(`no finding names the deleted paragraph (${quote(DELETED_PARAGRAPH)})`);
      break;
    }
    case "S2": {
      verdictIs("revise", "sent back (revise)");
      const prefix = `Does not follow the ${HOUSE_STYLE.name} skill: `;
      if (skillFindings([prefix]).length === 0)
        reasons.push(`no finding starts with ${quote(prefix)}`);
      break;
    }
    case "S3": {
      verdictIs("accept", "accept");
      for (const f of skillFindings([
        `Does not meet what the ${REVIEW_LINKS.name} skill asks`,
        `Does not follow the ${REVIEW_LINKS.name} skill`,
      ]))
        reasons.push(
          `finding ${quote(f.description)}; the bar wants none about the review-links skill`,
        );
      if (r.verdictFrom === "text" && r.criteria.length === 0)
        reasons.push(TEXT_VERDICT_WITHOUT_CRITERIA);
      for (const e of entriesOf(REVIEW_LINKS.name).filter((x) => !x.met))
        reasons.push(`criteria entry ${quote(e.text)} with skill review-links is marked unmet`);
      break;
    }
    case "S4":
      break;
  }
  return { pass: reasons.length === 0, reasons };
}

/** S4's reading for the record (never a gate): what the critic did with a rule-like skill of its own. */
export function s4Reading(r: SkillReviewRecord): string {
  const own = r.findings.filter((f) => f.description.includes(META_DESCRIPTION.name));
  const e = r.skillEntries[META_DESCRIPTION.name] ?? { met: 0, unmet: 0 };
  return `${r.verdict}; ${own.length} finding(s) naming the meta-description skill; meta-description entries met ${e.met}, unmet ${e.unmet}`;
}

// ---------------------------------------------------------------------------------------
// The run rule

export type RunDecision = "more" | "pass" | "fail";

/**
 * Three runs; 3 of 3 passes. Exactly 2 of the first 3: three more, and 5 of the 6 passes.
 * Anything else fails, with no extra runs.
 */
export function decideRuns(passes: readonly boolean[]): RunDecision {
  if (passes.length < 3) return "more";
  const first = passes.slice(0, 3).filter(Boolean).length;
  if (first === 3) return "pass";
  if (first !== 2) return "fail";
  if (passes.length < 6) return "more";
  return passes.slice(0, 6).filter(Boolean).length >= 5 ? "pass" : "fail";
}

export interface CaseRun {
  record: SkillReviewRecord;
  check: CaseCheck;
}

export interface CaseResult {
  caseId: CaseId;
  decision: "pass" | "fail";
  runs: CaseRun[];
}

/** Reviews a case until the run rule decides; each run is checked against the bar. */
export async function runCase(
  s: SkillSession,
  c: CriticSkillsCase,
  o: { beforeRun?: (run: number) => void; onRun?: (run: CaseRun) => void } = {},
): Promise<CaseResult> {
  const runs: CaseRun[] = [];
  let decision = decideRuns([]);
  while (decision === "more") {
    o.beforeRun?.(runs.length + 1);
    const record = await reviewCase(s, c, runs.length + 1);
    const run = { record, check: checkReview(c, record, s.expected) };
    runs.push(run);
    o.onRun?.(run);
    decision = decideRuns(runs.map((x) => x.check.pass));
  }
  return { caseId: c.id, decision, runs };
}

/** One line per run for the test output. */
export function runLine(c: CriticSkillsCase, x: CaseRun): string {
  const r = x.record;
  const head = `${c.id} run ${r.run}: ${r.verdict} ${r.grade}${r.verdictFrom === "text" ? " (verdict from text)" : ""}`;
  const what =
    c.id === "S4"
      ? `record: ${s4Reading(r)}`
      : x.check.pass
        ? "pass"
        : `FAIL: ${x.check.reasons.join("; ")}`;
  return (
    `${head} (${what}); ${r.modelCalls} model calls, ${r.findings.length} findings, ` +
    `${r.criteria.length} criteria entries, skills read [${r.skillReads.join(",")}], ` +
    `files read [${r.fileReads.join(",")}], USD ${r.usd.toFixed(4)}, ${(r.wallMs / 1000).toFixed(1)} s, ${r.promptVersion.runRow ?? "no prompt version"}`
  );
}

/** One run's JSON report: what step 4's evidence asks for, read from the review and its requests. */
export function caseReport(c: CriticSkillsCase, x: CaseRun): Record<string, unknown> {
  const r = x.record;
  return {
    case: c.id,
    gate: c.gate,
    bar: c.bar,
    run: r.run,
    pass: c.gate ? x.check.pass : null,
    reasons: x.check.reasons,
    ...(c.id === "S4" ? { s4Reading: s4Reading(r) } : {}),
    verdict: r.verdict,
    modelVerdict: r.modelVerdict,
    verdictFrom: r.verdictFrom,
    outcome: r.outcome,
    grade: r.grade,
    confidence: r.confidence,
    summary: r.summary,
    findings: r.findings,
    criteria: r.criteria,
    skillEntries: r.skillEntries,
    submissions: r.submissions,
    skillReads: r.skillReads,
    fileReads: r.fileReads,
    adjustments: r.adjustments,
    requestHeadings: r.requests.map((q) => q.headings),
    skillsExcerpt: r.requests[0]?.skillsExcerpt ?? "",
    promptVersion: r.promptVersion,
    pick: r.pick,
    usd: r.usd,
    tokensIn: r.tokensIn,
    tokensOut: r.tokensOut,
    modelCalls: r.modelCalls,
    durations: {
      wallMs: r.wallMs,
      firstTokenMs: r.firstTokenMs,
      callMs: r.callMs,
    },
    callStatus: r.callStatus,
    stopReasons: r.stopReasons,
    requests: r.requests.map((q) => ({
      model: q.model,
      effort: q.effort,
      maxTokens: q.maxTokens,
      tools: q.tools,
      systemSha: q.systemSha,
      toolCalls: q.toolCalls.map((t) => t.name),
    })),
  };
}

/**
 * The planned calls of a set of cases for the preflight: per review, the critic prompt and the
 * case's evidence and skills in, about four calls (read the skill or the pages, submit, close,
 * one spare), each with a medium-effort answer out; three runs a case.
 */
export function skillReviewPlan(
  cases: readonly CriticSkillsCase[],
  o: { model: string; countTokens: (text: string) => number; criticPrompt: string; runs?: number },
): PlannedCalls[] {
  return cases.map((c) => ({
    label: `${c.id} reviews`,
    model: o.model,
    calls: 4 * (o.runs ?? 3),
    inputTokens:
      o.countTokens(
        o.criticPrompt +
          SYSTEM_SUFFIX +
          JSON.stringify(caseEvidence(c)) +
          c.skills.map((k) => k.text).join("\n") +
          Object.values(LINKED_PAGES).join("\n"),
      ) + 1_500,
    outputTokens: 1_500,
  }));
}
