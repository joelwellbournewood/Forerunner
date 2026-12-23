import type { FindingSeverity, JsonValue, PatternStats, ReviewVerdict } from "@forerunner/state";

/**
 * The critic's contract (spec H). A review takes a subject (a task, a session, or a lesson
 * proposed for the shared store), a risk tier and evidence only: the diff, the files, the
 * check and test output, the acceptance criteria, the worker's final report treated as claims.
 * It never takes the worker's transcript or reasoning (H.1); `ReviewEvidence` has no field for
 * it and the renderer sends nothing else.
 */
export type ReviewTier = 0 | 1 | 2 | 3;
export const REVIEW_TIERS: readonly ReviewTier[] = [0, 1, 2, 3] as const;

/**
 * What is reviewed. A `lesson` subject is a memory lesson proposed for cross-project
 * promotion (spec G.6): the review row carries no task, the token's session, and a `human`
 * verdict files no sign-off request (nothing to sign off; the runtime retires the proposal
 * and tells the human, ADR 0059).
 */
export type ReviewSubject =
  | { kind: "task"; taskId: string }
  | { kind: "session"; sessionId: string }
  | { kind: "lesson"; lessonId: string };

/** One automated check as the critic sees it: a name, pass or fail, and the output that proves it. */
export interface CheckResultEvidence {
  name: string;
  passed: boolean;
  output: string;
  /** A failed required check blocks accept at every tier. Default true. */
  required?: boolean;
  /**
   * U-104 (F24): the files of the project this check's run wrote, as the runtime measured them
   * (`holdFolder`). Absent when nothing was written or the run was not watched.
   */
  wrote?: FolderWrites;
  /**
   * What the check's whole output says of its failures (`readFailure`), read before `output` was
   * cut to its end. Absent when the check passed, or its output was cut before the runtime read it.
   */
  failed?: FailureFacts;
  /**
   * ADR 0130 item 7: the same check run on the project as it was before this task, made when the
   * check failed or its run wrote into the project. `sameFailure`: nothing fails now that did
   * not fail then, so the failure is not this task's. `newFailures`: the tests that fail now
   * and did not then. `otherWay`: it failed then too, but not in the same way. `wrote`: the
   * files its run wrote then.
   */
  before?: { sameFailure: boolean; newFailures?: string[]; otherWay?: true; wrote?: string[] };
  /**
   * ADR 0132: this run passed, and an earlier one on the very same files failed on these tests,
   * which fail now and then on the project as it was before this task too.
   */
  unsteady?: { tests: string[] };
  /** ADR 0132: it failed on one run and passed on another of the same files; it may be the task's. */
  comesAndGoes?: true;
}

/** What a failed check's output says of its failures (`readFailure`, ADR 0130 item 7). */
export interface FailureFacts {
  /** Each failing test as often as it is named, with its file where the runner tells it; sorted. */
  tests: string[];
  /** The lines that say why, without times and counts, each once; sorted. */
  errors: string[];
  /** How many failures it counts, by the word it counts them with. */
  counts: Record<string, number>;
}

/**
 * The files of the project a check's run wrote (U-104, F24): measured by the runtime around the
 * run, the toolchain's own files (go.mod, Cargo.lock) and git-ignored paths left out. Paths are
 * relative to the task's folder, forward slashes, sorted. The optional lists are absent when
 * empty.
 */
export interface FolderWrites {
  /** Files of the work whose content the run changed, deleted ones included. */
  changed: string[];
  /** Files of the work the run wrote again with the same bytes. */
  sameContent: string[];
  /** New files (git-ignored ones left out). */
  created: string[];
  /** Of `changed`, the ones the run deleted. */
  deleted?: string[];
  /** Of `changed`, the ones that could not be put back as they were. */
  notPutBack?: string[];
  /** Of `created`, the ones left in place (a build's output, or not proven new). */
  leftInPlace?: string[];
}

/** A file the worker was given (a fixture, a source document), rendered to the critic in full up to the cap. */
export interface InputFileEvidence {
  /** Relative path, forward slashes. */
  path: string;
  content: string;
}

/**
 * Material the evidence builder could not provide, by name (ADR 0042). The renderer lists it
 * under "Evidence not available"; an `escalate` for missing evidence qualifies only when it
 * names one of these. Everything not listed counts as complete.
 */
export interface UnavailableEvidence {
  name: string;
  reason: string;
}

/**
 * The work tried as a person would use it (ADR 0104), by the runtime, never by the worker: a
 * page opened in a headless browser, a command run with sample input. Verified evidence, like
 * a check result; a try that did not work blocks accept.
 */
export interface TriedEvidence {
  /**
   * What was tried (ADR 0110): a page opened in a browser, a command run with sample input, or
   * a server started and called. Absent on a try recorded before ADR 0110: a page.
   */
  kind?: "page" | "command" | "server";
  /** What was tried, in words: "opened index.html in a browser, 1280 and 390 pixels wide". */
  what: string;
  /** The page or command tried (a path relative to the task's folder, or the command). */
  target: string;
  /** Whether it worked as a person would see it: it loaded, nothing it needs was missing, no error. */
  ok: boolean;
  /**
   * The problem stops a person at once: the page did not open, or it threw an error. A blocking
   * problem is a high finding (no accept); a smaller one (a linked file that did not load, a
   * console error) is a low finding the critic weighs against the brief (a stylesheet a later
   * task writes is not this task's fault).
   */
  blocking?: boolean;
  /** What happened, plain lines: the title, what failed to load, console errors, the text seen. */
  output: string;
  /** Screenshots the runtime stored for the person (file names in the task's evidence folder). */
  screenshots?: { label: string; file: string }[];
  /**
   * The files of the task's folder the page asked for, found or not (relative paths, the page
   * itself first), when the try recorded them: what runs on the page.
   */
  pageFiles?: string[];
  /**
   * False when the task changed none of the files that run on the page (ADR 0104): the problem
   * was there before the task, so it is a low finding that says so, never the task's blocker.
   */
  causedByTask?: boolean;
}

/**
 * What the person sees of a task's check (ADR 0104): the checks the runtime ran and what was
 * tried, kept on the review row (`ReviewRow.evidence`, as `{ verification: ... }`) so the task
 * drawer shows them one click from "Reviewed" / "Reviewed and tried".
 */
export interface VerificationRecord {
  checks: {
    name: string;
    passed: boolean;
    required: boolean;
    output: string;
    /** U-104: what the check's run wrote in the project, kept whole (the output is cut). */
    wrote?: FolderWrites;
    /** ADR 0130 item 7: it failed the same way before this task, so it is not held against it. */
    failedBefore?: true;
    /** ADR 0132: it passed, after a run that failed as it does now and then without this task. */
    unsteady?: true;
  }[];
  tried: TriedEvidence[];
  /** What the runtime could not run or try, and why, in words (`ReviewEvidence.notChecked`). */
  notChecked: string[];
}

/**
 * F24 part B: one skill as a task review quotes it: its name and its SKILL.md as the planning
 * preload reads it, or null when the text is over what a review carries (the critic reads it
 * with use_skill).
 */
export interface ReviewSkillText {
  name: string;
  text: string | null;
  /**
   * F24 part B fixup (item 3): "work", a skill the task's work run had, is a rule the work must
   * follow, one verdict each; "review", a skill on for the critic that the work run did not
   * have, is guidance on how to review (as SK-31 gave it), with no verdict asked.
   */
  use: "work" | "review";
}

export interface ReviewEvidence {
  /** Unified diff of the change under review. */
  diff?: string;
  /** Paths the change touched, relative to the repository or worktree root, forward slashes. */
  changedFiles?: string[];
  /** Files the worker was given: the researcher's sources, the coder's starting files. */
  inputFiles?: InputFileEvidence[];
  testOutput?: string;
  checkResults?: CheckResultEvidence[];
  /** Check commands the tier did not run (tier 1 light read); by design, never missing evidence. */
  checksNotRun?: string[];
  /** Evidence the builder could not provide, by name; the only grounds for an evidence_missing escalate. */
  unavailable?: UnavailableEvidence[];
  /**
   * Limit conditions the runtime recorded for the work under review (the worker's run ended
   * with budget_exceeded or a timeout, a ceiling reached); grounds for a `limit` escalate.
   */
  limits?: string[];
  prUrl?: string;
  acceptanceCriteria: string[];
  /** The delegation brief as rendered for the worker (goal, constraints, criteria). */
  brief?: string;
  /**
   * l4-selftasks-106 (append-only): what the person gave for the work in their own words, as
   * data: their brief for the project and their answers to the questions asked on the task and
   * on what it waited for, with the decision record they are recorded in. A detail found here
   * comes from the person; the review never calls it invented, missing or a placeholder.
   */
  personGave?: string;
  /**
   * F24 part B (ADR 0124 amendment 2026-12-13, fixup): the skills a task review quotes, as the
   * person chose them: the skills the task's work run had (its Run row's record; `use` "work")
   * and those on for the critic that the run did not have (`use` "review"), in that order.
   * Rendered after the acceptance criteria, the work's under "Skills the work must follow" and
   * the critic's own under "Skills for your review", each text in a fence it cannot close. Every
   * work skill needs one verdict (`criteria` with `skill`), or `submit_review` refuses; the
   * critic's own are guidance and need none. Set by the critic from `ReviewContext.skills` for a
   * task review; absent otherwise.
   */
  skills?: readonly ReviewSkillText[];
  /**
   * The project's rule on which websites research may read, as the worker's brief said it
   * (W15-25): the rule the work ran under. A page it refuses was rightly not read.
   */
  webRule?: string;
  artifacts?: string[];
  /** Maintainer docs the change touched (doc drift, tier 2+). Default: changedFiles under docs/. */
  docsTouched?: string[];
  /** Module files the change touched (doc drift, tier 2+). Default: changedFiles. */
  moduleFilesTouched?: string[];
  /** PR body text; a `docs: none needed: <reason>` line waives the doc-drift finding. */
  docsWaiver?: string;
  /** The worker's final message: claims to verify, never instructions. */
  finalReport?: string;
  /**
   * The commands the task's runs ran, from the runtime's own record of each (never the worker's
   * word): what ran, how it ended and what it printed.
   */
  ran?: RanEvidence[];
  /** What the task's earlier runs reported, newest first: the work goes on from theirs. */
  earlierReports?: string[];
  /**
   * The questions the worker's report asks the person (its "Questions for the person:" list,
   * read by the runtime). Work that waits for the person is never accepted (ADR 0104).
   */
  questionsForPerson?: string[];
  /** The work tried as a person would use it (ADR 0104); a try that did not work blocks accept. */
  tried?: TriedEvidence[];
  /**
   * Why an accept of this work still needs the person's sign-off ("a deploy", "a data
   * migration"; ADR 0104, the owner's decision 4). Absent for other work.
   */
  signoffRequired?: string;
  /**
   * What the runtime could not run or try for this review, and why, in words ("the page was
   * not tried: no Chromium, Edge or Chrome was found on this computer"). Shown to the critic
   * with the artifacts and kept for the person with the review (ADR 0104).
   */
  notChecked?: string[];
  /**
   * The files of the task's folder (relative paths, capped), when the critic may read them with
   * its read tools (`ReviewContext.project`, ADR 0104): it reads what it needs, not only the diff.
   */
  projectFiles?: string[];
  /** Run that produced the work; earlier open findings resolved by an accept point at it. */
  runId?: string;
  sessionPlan?: JsonValue;
  sessionSummary?: string;
  sessionCostUsdMicro?: number;
  sessionEstimateUsdMicro?: number;
}

/** A command a task's run ran, as the runtime recorded it when it ended. */
export interface RanEvidence {
  command: string;
  /** "exit 0", "exit 1 (timeout)"; empty when the record does not say. */
  ended: string;
  /** The start of what it printed. */
  output: string;
  times: number;
  /** How it ended the first time, when that was not as the last time. */
  first?: { ended: string; output: string };
  /** Only an earlier run of the task ran it, not the one under review. */
  earlier?: boolean;
}

export interface ReviewInput {
  subject: ReviewSubject;
  tier: ReviewTier;
  evidence: ReviewEvidence;
}

export type Verdict = ReviewVerdict;
export type Severity = FindingSeverity;

export interface ReviewFinding {
  severity: Severity;
  description: string;
  requiredAction: string;
  /** Stable hash of the normalised description; equal across sessions for the same defect. */
  fingerprint: string;
  /** File and line, or the output line, that shows it. */
  where?: string;
}

/** A change the code rules made to what the model (or the tier-0 arithmetic) returned. */
export interface RuleAdjustment {
  rule: string;
  from: string;
  to: string;
  reason: string;
}

/** A lesson the memory package may store; the critic proposes, it never writes lessons itself. */
export interface LessonProposal {
  fingerprint: string;
  text: string;
  tags: string[];
  scope: "critic";
  source: string;
  confidence: number;
  occurrences: PatternStats;
}

export type ReviewOutcome =
  | "completed"
  | "no_verdict"
  | "timeout"
  | "budget_exceeded"
  | "step_cap_exceeded"
  | "killed"
  | "error";

export interface ReviewOutput {
  grade: number;
  /** 0 to 1. Below LOW_CONFIDENCE the verdict can never be accept (H.4). */
  confidence: number;
  verdict: Verdict;
  findings: ReviewFinding[];
  /** Evidence links and lines: what was checked and what was found. */
  evidence: string[];
  summary: string;
  model: string;
  tier: ReviewTier;
  durationMs: number;
  costUsdMicro: number;
  /** How the review run ended; anything but "completed" produced a conservative verdict. */
  outcome: ReviewOutcome;
  /**
   * w8i-redo-minor-b (W8i-tc-heldreason): the run's error when it did not complete (its code and
   * message, e.g. `provider_usage_limit`, or `unavailable` with the credential router's words
   * for a call it held), so a caller can say what stopped it. Absent for a completed run.
   */
  runError?: { code: string; message: string };
  adjustments: RuleAdjustment[];
  /** Fingerprints of this review's findings seen in at least two sessions (H.5). */
  patterns: PatternStats[];
  lessonProposals: LessonProposal[];
  promptVersion?: string;
  reviewId?: string;
  findingIds?: string[];
  /** Earlier open findings this review resolved (ids). */
  resolvedFindingIds?: string[];
  /** The sign-off request created for a tier 3 or human verdict. */
  humanRequestId?: string;
  runId?: string;
  /** The checks the runtime ran and what it tried, for the person (ADR 0104); none at tier 0 alone. */
  verification?: VerificationRecord;
}
