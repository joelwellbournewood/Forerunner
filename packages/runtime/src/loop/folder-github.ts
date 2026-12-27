import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import {
  type BranchRules,
  type FolderInStep,
  type GitHost,
  githubDidNotAnswer,
  IN_STEP_BRANCH,
  type InStepAnswer,
  type InStepConflict,
  type InStepGoneAnswer,
  type InStepRound,
  type InStepStays,
  type PrTaskExecutor,
  pushFailure,
  type RepoInfo,
  type RepoRef,
} from "@forerunner/capabilities";
import { type Clock, dirname, errorMessage, join, log, safeSegment } from "@forerunner/platform";
import type {
  HumanRequestRow,
  JsonObject,
  ProjectRow,
  StateStore,
  TaskRow,
} from "@forerunner/state";
import { githubLimitOf, limitClause } from "../github-limit-words.ts";
import {
  INSTALL_MARKER_FILE,
  markerIn,
  parseInstallMarker,
  writeInstallMarker,
} from "../sources/marker.ts";
import { JOINED_FROM_KEY, tookOverOf } from "../sources/repository-words.ts";
import { answerWord } from "../wiring/request-answers.ts";
import { isKeyFile } from "./folder-read.ts";
import {
  CONFLICT_OPTIONS,
  carriedSentence,
  conflictCard,
  FIRST_OPTIONS,
  type FirstWhy,
  filesNamed,
  firstCard,
  GONE_OPTIONS,
  goneCard,
  IN_STEP_CONFLICT_KEY,
  IN_STEP_FIRST_KEY,
  IN_STEP_GONE_KEY,
  IN_STEP_KEYS,
  type InStepCardWords,
  inStepCommitMessage,
  staysWords,
} from "./in-step-words.ts";
import { mergeChecked } from "./merge.ts";
import { mergeModeOf } from "./merge-mode.ts";
import { linkedFolderHold, projectFolderOf, syncedRepositoryOf } from "./project-folder.ts";

/**
 * Runs the rounds that keep a project's folder and its GitHub repository in step (ADR 0135,
 * `FolderInStep`): when one happens, what the person is asked, and what the project says about it.
 */

/** How the two stand. `reason` is the sentence to it. */
export type InStepState =
  | "in_step"
  /** No round ended yet. */
  | "starting"
  /** The person is asked in the Inbox before anything is copied. */
  | "asks"
  | "declined"
  /** Tried again by itself. */
  | "waits"
  /** Needs the person. */
  | "stopped";

interface Kept {
  /** The repository this is about; another one starts from nothing. */
  repository: string;
  state: InStepState;
  reason: string | null;
  /** The last round that ended with both in step. */
  at: string | null;
  /** Why nothing is copied right now although nothing is wrong; it goes on by itself. */
  paused?: string | null;
  approved?: boolean;
  /** The person linked the two themselves; anything else in the project's links is asked about. */
  linked?: boolean;
  /** They said yes to files where everyone can read them. */
  openTo?: boolean;
  /** The repository was made anew on GitHub. */
  remade?: boolean;
  /** Files that stay on one side, and why. */
  stays: { file: string; side: "folder" | "github"; why: InStepStays }[];
  /** Files that wait for a task's review. */
  waiting: string[];
  conflicts: InStepConflict[];
  answers: InStepAnswer[];
  gone?: InStepGoneAnswer | null;
  /** The files the open question about many gone ones is about. */
  goneAsked?: { side: "folder" | "github"; files: string[] } | null;
  pull: {
    number: number;
    url: string;
    note: string | null;
    commit: string;
    closed?: boolean;
    /** Somebody else's changes are in it too. */
    others?: boolean;
  } | null;
  /** ADR 0137: the project's marker was put into the folder; one the person removes stays away. */
  marked?: boolean;
  /** The projects it was taken over from when the marker was last put. */
  markedOver?: string;
  /** GitHub refused a direct commit once: the changes go through a pull request. */
  onlyPulls?: boolean;
  /** Tasks whose accepted work is on GitHub. */
  sent: string[];
}

export interface InStepView {
  repository: { fullName: string; url: string };
  state: InStepState;
  reason: string | null;
  at: string | null;
  /** Nothing is copied for the moment, and why; it goes on by itself. */
  paused: string | null;
  /** A round goes on now. */
  working: boolean;
  stays: { file: string; side: "folder" | "github"; why: string }[];
  waiting: string[];
  asked: string[];
  pull: { number: number; url: string; note: string | null } | null;
}

export interface FolderGitHubDeps {
  store: StateStore;
  clock: Clock;
  host: GitHost;
  executor: Pick<PrTaskExecutor, "withFolderInStep">;
  projectsRoot: string;
  dataDir?: string;
  humanId: string;
  agentId: string;
  /** Whether a GitHub token is saved. */
  connected: () => Promise<boolean>;
  /** The sentence of what this account must ask for on the repository, or null. */
  accessHold: (project: ProjectRow) => Promise<string | null>;
  /** No new work with GitHub: Stop all, Quit, or a store that must be updated first. */
  held: () => boolean;
  changed: (projectId: string) => void;
  /** The repository's page. */
  webUrl: (ref: RepoRef) => string;
  timeZone?: () => Promise<string | undefined>;
}

const NOT_CONNECTED = "Connect GitHub in Settings: without it nothing can be copied.";
/** How long what GitHub said about the repository and its rules is used again. */
const FACTS_MS = 10 * 60_000;
/** Changes nobody asked for are told together for this long. */
const TOLD_TOGETHER_MS = 60 * 60_000;
export const IN_STEP_CHANGE = "folder.in_step";
const BUSY = ["claimed", "in_progress", "in_review"];
const TASK_AT_WORK =
  "A task is at work in the folder, or its work is being reviewed. What changed since then goes when it is done.";
const ALL_STOPPED = "Everything is stopped: nothing is copied until you continue.";

export class FolderGitHub {
  private readonly logger = log("folder-github");
  /** One round per project at a time; `again`: something happened during it. */
  private readonly running = new Map<
    string,
    { round: Promise<void>; again: boolean; seen?: boolean }
  >();
  private readonly facts = new Map<string, { at: number; info: RepoInfo; rules: BranchRules }>();

  private closed = false;

  constructor(private readonly deps: FolderGitHubDeps) {}

  /** Whether an accepted task's work is on GitHub's default branch: nothing of it is held back. */
  has(project: ProjectRow, taskId: string, files: readonly string[]): boolean {
    const ref = syncedRepositoryOf(project);
    if (!ref) return false;
    const kept = this.kept(project, ref);
    const held = new Set([...kept.waiting, ...kept.conflicts.map((c) => c.file)]);
    return kept.sent.includes(taskId) && !kept.pull && !files.some((f) => held.has(f));
  }

  /** What the project's page shows; null for a project that is not in both places. */
  view(project: ProjectRow): InStepView | null {
    const ref = syncedRepositoryOf(project);
    if (!ref) return null;
    const kept = this.kept(project, ref);
    const fullName = `${ref.owner}/${ref.name}`;
    const now = this.running.get(project.id);
    // Whoever read "a round goes on" is told when it ended, also when nothing changed.
    if (now) now.seen = true;
    return {
      repository: { fullName, url: this.deps.webUrl(ref) },
      ...{ state: kept.state, reason: kept.reason, at: kept.at },
      paused: this.deps.held() ? ALL_STOPPED : (kept.paused ?? null),
      working: now !== undefined,
      stays: kept.stays.map((s) => ({ file: s.file, side: s.side, why: staysWords(s) })),
      waiting: kept.waiting,
      asked: kept.conflicts.map((c) => c.file),
      pull: kept.pull,
    };
  }

  /** Something happened that a round would carry; never waited for. */
  soon(projectId: string | null | undefined): void {
    if (!projectId) return;
    const now = this.running.get(projectId);
    if (now) now.again = true;
    else
      void this.round(projectId).catch((e: unknown) =>
        this.logger.warn("round failed", { projectId, error: errorMessage(e) }),
      );
  }

  /**
   * The person linked the two; `goAhead`: and said yes to the files going there. Kept before this
   * answers, so no other round takes the repository for one that nobody linked; the round follows.
   */
  async linked(projectId: string, goAhead = false): Promise<void> {
    await this.running.get(projectId)?.round.catch(() => undefined);
    const project = await this.deps.store.project.get(projectId);
    const ref = project && syncedRepositoryOf(project);
    if (!project || !ref) return;
    this.save(projectId, { ...this.kept(project, ref), linked: true });
    void this.round(projectId, { goAhead }).catch((e: unknown) =>
      this.logger.warn("round failed", { projectId, error: errorMessage(e) }),
    );
  }

  /** About once a minute: every project in both places. */
  async poll(): Promise<void> {
    for (const p of await this.deps.store.project.list({ status: "active" } as never, {
      limit: 1000,
    }))
      if (syncedRepositoryOf(p) && !this.running.has(p.id)) this.soon(p.id);
  }

  /** The app closes: no round starts any more, and the one that goes on ends. */
  async close(): Promise<void> {
    this.closed = true;
    while (this.running.size)
      await Promise.all([...this.running.values()].map((r) => r.round.catch(() => undefined)));
  }

  /**
   * One round now, or after the one that goes on. `forTask`: the task that is about to work in the
   * folder. `goAhead`: they said yes to the files going
   * there too. `askAgain`: they said no before and pressed the button now.
   */
  async round(projectId: string, o: RoundOptions = {}): Promise<void> {
    for (let now = this.running.get(projectId); now; now = this.running.get(projectId))
      await now.round.catch(() => undefined);
    const entry: { round: Promise<void>; again: boolean; seen?: boolean } = {
      round: Promise.resolve(),
      again: false,
    };
    this.running.set(projectId, entry);
    entry.round = this.once(projectId, o);
    try {
      await entry.round;
    } finally {
      this.running.delete(projectId);
      if (entry.seen) this.deps.changed(projectId);
      if (entry.again) this.soon(projectId);
    }
  }

  private async once(projectId: string, o: RoundOptions): Promise<void> {
    const project = await this.deps.store.project.get(projectId);
    const ref = project && syncedRepositoryOf(project);
    if (!project || !ref || project.status === "archived" || this.closed || this.deps.held())
      return;
    const kept = this.kept(project, ref);
    const before = JSON.stringify(kept);
    await this.takeAnswers(project.id, kept);
    if (o.askAgain && kept.state === "declined") kept.state = "starting";
    if (o.goAhead) Object.assign(kept, { state: "starting", reason: null });
    /** The person can stop it, or Stop all, while it goes on. */
    const still = async () => {
      const now = await this.deps.store.project.get(projectId);
      const to = now && now.status !== "archived" ? syncedRepositoryOf(now) : null;
      return !!to && nameOf(to) === nameOf(ref) && !this.closed && !this.deps.held();
    };
    // A no is kept as any other outcome (saved below), and no round runs after it.
    if (kept.state !== "declined")
      try {
        await this.go(project, ref, kept, o, still);
      } catch (e) {
        this.logger.warn("folder and GitHub not brought in step", {
          projectId,
          error: errorMessage(e),
        });
        const [state, reason] = await this.why(project, e);
        Object.assign(kept, { state, reason });
      }
    // Not linked any more: what the round found says nothing about the project as it is now.
    if (!(await still())) return;
    if (JSON.stringify(kept) !== before) {
      this.save(project.id, kept);
      this.deps.changed(project.id);
    }
  }

  private async go(
    project: ProjectRow,
    ref: RepoRef,
    kept: Kept & { other?: true },
    o: RoundOptions,
    still: () => Promise<boolean>,
  ): Promise<void> {
    const { store, deps } = { store: this.deps.store, deps: this.deps };
    const stop = (reason: string, state: InStepState = "stopped") => {
      Object.assign(kept, { state, reason });
    };
    const hold = linkedFolderHold(project, deps.dataDir ? { data: deps.dataDir } : {});
    if (hold) return stop(hold);
    if (!(await deps.connected())) return stop(NOT_CONNECTED);
    const facts = await this.factsOf(ref);
    const { info, rules } = facts;
    if (o.goAhead) Object.assign(kept, { approved: true, openTo: !info.private });
    const dir = projectFolderOf(deps.projectsRoot, project);
    const busy = async () =>
      (
        await store.task.list({ project_id: project.id, status: BUSY } as never, { limit: 100 })
      ).some((t) => t.id !== o.forTask);
    const ends: (() => Promise<void>)[] = [];
    const took = new Set((tookOverOf(project)?.projects ?? []).map((id) => id.toLowerCase()));
    let markOnly = false;
    const byPull =
      kept.onlyPulls === true || rulesNeedPull(rules) || mergeModeOf(project.settings) === "you";
    const done = await deps.executor.withFolderInStep(dir, info.cloneUrl, busy, async (work) => {
      // Read with the folder held: which work is accepted cannot change under the round.
      const tasks = await store.task.list({ project_id: project.id } as never, { limit: 10_000 });
      if (kept.other) await work.forgetInStep();
      kept.other = undefined;
      const wasInStep = await work.wasInStep();
      const told = this.toTell(tasks, kept);
      const req = {
        url: info.cloneUrl,
        branch: info.defaultBranch,
        viaPullRequest: byPull,
        notCounted: [INSTALL_MARKER_FILE],
        owner: {
          file: INSTALL_MARKER_FILE,
          ours: (text: string) => names(text) === project.id.toLowerCase(),
          replaces: (text: string) => took.has(names(text)),
        },
        notAccepted: tasks
          .filter((t) => t.folder_work === "in" && t.status !== "done")
          .map((t) => t.id),
        holdsKeys: isKeyFile,
        answers: kept.answers,
        ...(kept.gone ? { manyGone: kept.gone } : {}),
        goOn: async () => {
          if (!(await still())) return false;
          if (kept.openTo || !info.private || deps.clock.now() - facts.at < 60_000) return true;
          // Made public since GitHub was last asked? Then the person is asked first.
          this.facts.delete(nameOf(ref).toLowerCase());
          return (await this.factsOf(ref)).info.private;
        },
        pull: () => this.pullState(info, kept),
        message: (files: readonly string[]) => {
          if (markOnly && files.some((f) => f !== INSTALL_MARKER_FILE))
            throw new Error("more than the project's mark would go up; the next round asks");
          return inStepCommitMessage({ ...told, files: theirs(files) });
        },
      };
      const first = !wasInStep && !kept.approved;
      const open = !info.private && !kept.openTo;
      if (first || open) {
        const dry = await work.round({ ...req, dry: true });
        if (dry.result === "done" && (dry.up.length || dry.down.length || dry.conflicts.length)) {
          // The person's take-over is the yes for the one file that says so.
          markOnly = took.size > 0 && dry.up.every((f) => f === INSTALL_MARKER_FILE);
          const why: FirstWhy | null =
            open && dry.up.length && !markOnly
              ? "public"
              : !first
                ? null
                : kept.remade
                  ? "remade"
                  : !dry.common
                    ? "apart"
                    : !kept.linked
                      ? "found"
                      : null;
          if (why) {
            const words = firstCard({
              ...{ repository: info.fullName, why },
              ...{ up: theirs(dry.up), down: theirs(dry.down) },
              conflicts: dry.conflicts.length,
            });
            const about = { public: why === "public" };
            ends.push(() => this.ask(project, IN_STEP_FIRST_KEY, words, FIRST_OPTIONS, about));
            stop("Nothing is copied yet: your Inbox asks you first.", "asks");
            return;
          }
        }
      }
      let r: InStepRound;
      try {
        r = await work.round(req);
      } catch (e) {
        // A rule only the push shows (a ruleset this token cannot read).
        if (byPull || !wantsPull(e)) throw e;
        kept.onlyPulls = true;
        r = await work.round({ ...req, viaPullRequest: true });
      }
      if (r.result === "held") {
        this.soon(project.id);
        return;
      }
      if (r.result === "done") Object.assign(kept, { approved: true, remade: false });
      await this.take(project, info, kept, r, { work, told, tasks, byPull, ends, stop });
    });
    kept.paused = done === null ? TASK_AT_WORK : null;
    if (done === null || !(await still())) return;
    for (const end of ends) await end();
    if (kept.pull) await this.lookAtPull(project, info, kept);
  }

  /** What a round gave, as the project says it. */
  private async take(
    project: ProjectRow,
    info: RepoInfo,
    kept: Kept,
    r: InStepRound,
    c: {
      work: FolderInStep;
      told: Told;
      tasks: readonly TaskRow[];
      byPull: boolean;
      ends: (() => Promise<void>)[];
      stop: (reason: string, state?: InStepState) => void;
    },
  ): Promise<void> {
    const { stop, ends } = c;
    if (r.result === "held") return;
    if (r.result === "new_history") {
      // What was agreed is forgotten; the next round is a first one, and asks.
      const anew = { approved: false, openTo: false, remade: true, pull: null, sent: [] };
      Object.assign(kept, { ...anew, conflicts: [], answers: [], stays: [], waiting: [] });
      this.facts.delete(info.fullName.toLowerCase());
      this.soon(project.id);
      return stop(`${info.fullName} was made anew on GitHub. Nothing in your folder was changed.`);
    }
    if (r.result === "many_gone") {
      const words = goneCard(r.side, theirs(r.files).length, r.of, info.fullName);
      const about = { side: r.side, gone: r.files.length };
      kept.goneAsked = { side: r.side, files: r.files };
      ends.push(() => this.ask(project, IN_STEP_GONE_KEY, words, GONE_OPTIONS, about));
      return stop(`${words.title}. Your Inbox asks what to do.`, "asks");
    }
    if (r.result === "stuck")
      return stop(
        `"${r.file}" could not be written: it may be open in another program. It is tried again by itself.`,
        "waits",
      );
    if (r.result === "lfs")
      return stop(
        `${info.fullName} keeps large files with Git LFS, which Forerunner cannot keep in step with a folder.`,
      );
    if (r.result === "branch_gone") {
      this.facts.delete(info.fullName.toLowerCase());
      return stop(
        `The branch "${info.defaultBranch}" is not on GitHub any more. Nothing in your folder was changed.`,
      );
    }
    // Another person's Forerunner finds the project by it. Only now: GitHub's own came down first.
    // No pull request is opened for it alone.
    // Its name says which project this is: where everyone can read it, only after the person's yes.
    const took = (tookOverOf(project)?.projects ?? []).length > 0;
    if (took || ((!c.byPull || r.up.length) && (info.private || kept.openTo)))
      await this.mark(project, kept, r.strayOwner === true);
    // In a pull request the files are not removed there yet: the answer holds until they are.
    if (!r.pull) kept.gone = null;
    kept.goneAsked = null;
    Object.assign(kept, {
      ...{ state: "in_step", reason: null, at: this.deps.clock.nowIso() },
      ...{ stays: r.stays, waiting: r.waiting, conflicts: r.conflicts },
      // An answer is used once; one about other versions says nothing any more.
      answers: [],
    });
    const lines = new Map<string, string[]>();
    for (const x of r.conflicts.slice(0, 20)) lines.set(x.file, await c.work.difference(x));
    // Pushed, or an earlier round pushed it and the pull request could not be opened then.
    // The marker alone waits for the person's next change: no pull request is opened for it.
    const some = r.up.some((f) => took || f !== INSTALL_MARKER_FILE);
    const opens = r.pull && some && r.commit !== null && (r.pushed || !kept.pull);
    if (opens) {
      const made = { commit: r.commit as string, others: r.others };
      ends.push(() => this.openPull(info, kept, made, c.told, r.up));
    }
    // After the pull request has their names: one that could not be opened keeps them.
    ends.push(async () => {
      kept.sent = c.tasks
        .filter((t) => t.folder_work === "in" && t.status === "done")
        .map((t) => t.id);
      await this.withdraw(project.id, [IN_STEP_FIRST_KEY, IN_STEP_GONE_KEY]);
      await this.askConflicts(project, info.fullName, r.conflicts, lines);
    });
    if (!some && kept.pull) ends.push(() => this.dropPull(info, kept));
    const [up, down] = [r.pushed || opens ? r.up : [], r.down].map((files) =>
      files.filter((f) => f !== INSTALL_MARKER_FILE),
    ) as [string[], string[]];
    if (up.length || down.length) {
      const gone = new Set(r.removed);
      const went = { up, down, gone: [...up, ...down].filter((f) => gone.has(f)) };
      ends.push(() => this.tell(project, went, c.told, r.pull ? () => kept.pull : null));
    }
  }

  /** `.forerunner/project.json` in the folder: which project the repository is (ADR 0137). */
  private async mark(project: ProjectRow, kept: Kept, stray: boolean): Promise<void> {
    const took = tookOverOf(project)?.projects ?? [];
    const over = took.join(" ");
    if (kept.marked && !stray && (kept.markedOver ?? "") === over) return;
    const dir = projectFolderOf(this.deps.projectsRoot, project);
    // One left in the folder by a project that is not the repository's.
    const left = stray ? names(markerIn(dir) ?? "") : "";
    const said = { project: project.id, name: project.name };
    const put = await writeInstallMarker(dir, said, { replace: left ? [...took, left] : took });
    kept.marked = put.status !== "other_project" && put.status !== "linked";
    if (kept.marked) kept.markedOver = over;
    if (put.status === "created" || put.status === "replaced") this.soon(project.id);
  }

  // --- the pull request, where the default branch takes no direct commit -------------------

  private async openPull(
    info: RepoInfo,
    kept: Kept,
    made: { commit: string; others: boolean },
    told: Told,
    files: readonly string[],
  ): Promise<void> {
    const { host } = this.deps;
    const [title = "", ...rest] = inStepCommitMessage({ ...told, files: theirs(files) }).split(
      "\n",
    );
    const body = [...rest, `Changes from the project's folder: ${filesNamed(theirs(files), 20)}.`]
      .join("\n")
      .trim();
    const open = (await host.listPullRequests(info, { state: "open", head: IN_STEP_BRANCH }))[0];
    const pr =
      open ??
      (await host.createPullRequest(info, {
        ...{ title, body, head: IN_STEP_BRANCH, base: info.defaultBranch },
      }));
    kept.pull = { number: pr.number, url: pr.htmlUrl, note: null, ...made };
  }

  /** The folder and GitHub hold the same without it: merged, or its changes were taken back. */
  private async dropPull(info: RepoInfo, kept: Kept): Promise<void> {
    if (!kept.pull) return;
    const pr = await this.deps.host.getPullRequest(info, kept.pull.number);
    // What somebody else added to it is theirs to decide about.
    if (pr.state === "open" && pr.head.sha === kept.pull.commit && !kept.pull.others)
      await this.deps.host.updatePullRequest(info, pr.number, { state: "closed" });
    kept.pull = null;
  }

  /** The pull request on GitHub now; it can be closed, opened again or merged there by hand. */
  private async readPull(info: RepoInfo, pull: NonNullable<Kept["pull"]>) {
    const pr = await this.deps.host.getPullRequest(info, pull.number);
    pull.closed = !pr.merged && pr.state !== "open";
    if (pull.closed)
      pull.note =
        "It was closed without merging. Its changes stay in your folder and go up with your next change.";
    return pr;
  }

  private async pullState(info: RepoInfo, kept: Kept): Promise<"open" | "closed" | "none"> {
    if (kept.pull) {
      const pr = await this.readPull(info, kept.pull);
      if (!pr.merged) return kept.pull.closed ? "closed" : "open";
      kept.pull = null;
    }
    const open = await this.deps.host.listPullRequests(info, {
      ...{ state: "open", head: IN_STEP_BRANCH },
    });
    return open.length ? "open" : "none";
  }

  private async lookAtPull(project: ProjectRow, info: RepoInfo, kept: Kept): Promise<void> {
    const pull = kept.pull;
    if (!pull) return;
    const pr = await this.readPull(info, pull);
    if (pr.merged) {
      kept.pull = null;
      this.soon(project.id);
      return;
    }
    if (pull.closed) return;
    if (mergeModeOf(project.settings) === "you") {
      pull.note = "You press Merge, on GitHub.";
      return;
    }
    const merged = await mergeChecked(
      { host: this.deps.host, clock: this.deps.clock, checksWaitMs: 0, hostSettleMs: [] },
      { pr_url: pr.htmlUrl, head_sha: pr.head.sha },
      { signal: new AbortController().signal },
    );
    if (merged.status === "merged" || merged.alreadyMerged) {
      kept.pull = null;
      this.soon(project.id);
    } else pull.note = merged.sentence ?? null;
  }

  // --- what the person is asked ---------------------------------------------------------------

  private async cards(projectId: string, status: "open" | "answered"): Promise<HumanRequestRow[]> {
    const rows = await this.deps.store.humanRequest.list(
      { project_id: projectId, status } as never,
      { limit: 1000 },
    );
    return rows.filter((r) => (IN_STEP_KEYS as readonly unknown[]).includes(cardOf(r).key));
  }

  /** The answers given since the last round, each read once. */
  private async takeAnswers(projectId: string, kept: Kept): Promise<void> {
    for (const row of await this.cards(projectId, "answered")) {
      const card = cardOf(row);
      if (card.applied_at || card.repository !== kept.repository) continue;
      const word = answerWord(row.answer) ?? "";
      const choice = <T>(options: Record<string, T>): T | undefined =>
        Object.entries(options).find(([l]) => normal(l) === normal(word))?.[1];
      let outcome = "Closed.";
      if (card.key === IN_STEP_FIRST_KEY) {
        const yes = choice(FIRST_OPTIONS) === "yes";
        Object.assign(
          kept,
          yes
            ? {
                ...{ approved: true, state: "starting", reason: null },
                ...(card.public === true ? { openTo: true } : {}),
              }
            : { state: "declined", reason: "You chose not to copy anything yet." },
        );
        outcome = yes ? "Kept in step from now on." : "Nothing was copied.";
      } else if (card.key === IN_STEP_GONE_KEY) {
        const what = choice(GONE_OPTIONS);
        const files = kept.goneAsked?.files ?? [];
        // More went between the question and its answer: it is asked again, with them.
        if (what && files.length === card.gone)
          kept.gone = { side: card.side === "github" ? "github" : "folder", choice: what, files };
        outcome = what === "remove" ? "Removed on both sides." : "Put back.";
      } else {
        const what = choice(CONFLICT_OPTIONS);
        const files = conflictsOf(card);
        if (what)
          kept.answers = [
            ...kept.answers.filter((a) => !files.some((f) => f.file === a.file)),
            ...files.map((f) => ({ ...f, choice: what })),
          ];
        outcome =
          what === "folder"
            ? "The folder's version counts."
            : what === "github"
              ? "GitHub's version counts."
              : "Both are kept.";
      }
      // Before the card is marked: a crash in between takes the answer in again, never loses it.
      this.save(projectId, kept);
      await this.deps.store.humanRequest.update(row.id, row.version, {
        change_card: { ...card, applied_at: this.deps.clock.nowIso(), outcome },
      });
    }
  }

  /** After an answer anywhere: the projects it is about have their round. */
  async syncAnswers(): Promise<number> {
    const rows = await this.deps.store.humanRequest.list(
      { human_id: this.deps.humanId, status: "answered" } as never,
      { limit: 500, orderBy: [{ column: "answered_at", dir: "desc" }] } as never,
    );
    const ids = new Set(
      rows
        .filter((r) => {
          const c = cardOf(r);
          return (IN_STEP_KEYS as readonly unknown[]).includes(c.key) && !c.applied_at;
        })
        .map((r) => r.project_id),
    );
    for (const id of ids) this.soon(id);
    return ids.size;
  }

  private async withdraw(projectId: string, keys: readonly string[]): Promise<void> {
    for (const row of await this.cards(projectId, "open"))
      if (keys.includes(String(cardOf(row).key)))
        await this.deps.store.humanRequest.withdraw(row.id, row.version);
  }

  /** The repository is not linked any more: nothing is asked about it, and no yes holds. */
  async unlinked(projectId: string): Promise<void> {
    const project = await this.deps.store.project.get(projectId);
    const was = this.read(projectId);
    if (project && was) {
      const { approved: _a, openTo: _o, linked: _l, gone: _g, goneAsked: _q, ...rest } = was;
      const none = { conflicts: [], answers: [], stays: [], waiting: [], paused: null };
      this.save(projectId, { ...rest, ...none, state: "starting", reason: null });
    }
    await this.withdraw(projectId, IN_STEP_KEYS);
  }

  /** Answered cards nobody took in yet: given while this round went on. */
  private async unread(projectId: string, key: string, repository: string) {
    const rows = await this.cards(projectId, "answered");
    return rows
      .map(cardOf)
      .filter((c) => c.key === key && !c.applied_at && c.repository === repository);
  }

  /** One open card of this kind, as things are now. */
  private async ask(
    project: ProjectRow,
    key: string,
    words: InStepCardWords,
    options: Record<string, unknown>,
    about: JsonObject,
    row?: HumanRequestRow,
    steps: string[] = [],
  ): Promise<void> {
    const { store, humanId, agentId } = this.deps;
    const repo = syncedRepositoryOf(project);
    if (!row && (await this.unread(project.id, key, repo ? nameOf(repo) : "")).length)
      return this.soon(project.id);
    const change_card: JsonObject = {
      ...{ key, ...about, title: words.title, body: words.body, explain: words.explain },
      repository: repo ? nameOf(repo) : "",
    };
    const said = { why: `${words.title} ${words.body}`, steps, change_card };
    const open =
      row ?? (await this.cards(project.id, "open")).find((r) => cardOf(r).key === key && !row);
    if (open) {
      const now = (r: Pick<HumanRequestRow, "why" | "steps" | "change_card">) =>
        JSON.stringify([
          ...[r.why, r.steps, cardOf(r).side ?? null, cardOf(r).gone ?? null],
          ...conflictsOf(cardOf(r)).map((c) => [c.file, c.folder, c.github]),
        ]);
      if (now(open) !== now(said)) await store.humanRequest.update(open.id, open.version, said);
      return;
    }
    await store.humanRequest.insert({
      ...{ human_id: humanId, project_id: project.id, kind: "decision", ...said },
      ...{ options: Object.keys(options), blocking: false, risk: "low", author_agent: agentId },
    });
  }

  private async askConflicts(
    project: ProjectRow,
    repository: string,
    conflicts: readonly InStepConflict[],
    lines: ReadonlyMap<string, string[]>,
  ): Promise<void> {
    const left = new Map(conflicts.map((c) => [c.file, c]));
    const ref = syncedRepositoryOf(project);
    for (const card of await this.unread(project.id, IN_STEP_CONFLICT_KEY, ref ? nameOf(ref) : ""))
      for (const c of conflictsOf(card)) {
        left.delete(c.file);
        this.soon(project.id);
      }
    const file = (of: InStepConflict[], row?: HumanRequestRow) =>
      this.askAbout(project, repository, of, lines, row);
    for (const row of await this.cards(project.id, "open")) {
      if (cardOf(row).key !== IN_STEP_CONFLICT_KEY) continue;
      const now = conflictsOf(cardOf(row)).flatMap((c) => left.get(c.file) ?? []);
      for (const c of now) left.delete(c.file);
      if (now.length) await file(now, row);
      else await this.deps.store.humanRequest.withdraw(row.id, row.version);
    }
    const rest = [...left.values()];
    if (rest.length > 3) await file(rest);
    else for (const c of rest) await file([c]);
  }

  private async askAbout(
    project: ProjectRow,
    repository: string,
    of: InStepConflict[],
    lines: ReadonlyMap<string, string[]>,
    row?: HumanRequestRow,
  ): Promise<void> {
    const [one] = of;
    const differs = of.length === 1 && one ? (lines.get(one.file) ?? []) : [];
    const steps =
      of.length === 1
        ? differs.length
          ? ['"-" is your folder\'s version, "+" is GitHub\'s:', ...differs]
          : []
        : of.map((c) => c.file);
    const { store, humanId, agentId } = this.deps;
    const words = conflictCard(of, repository);
    if (row)
      return this.ask(project, IN_STEP_CONFLICT_KEY, words, {}, { files: plain(of) }, row, steps);
    const repo = syncedRepositoryOf(project);
    await store.humanRequest.insert({
      ...{ human_id: humanId, project_id: project.id, kind: "decision", steps },
      why: `${words.title} ${words.body}`,
      change_card: {
        ...{ key: IN_STEP_CONFLICT_KEY, files: plain(of), title: words.title, body: words.body },
        ...{ explain: words.explain, repository: repo ? nameOf(repo) : "" },
      },
      options: Object.keys(CONFLICT_OPTIONS),
      ...{ blocking: false, risk: "low", author_agent: agentId },
    });
  }

  // --- what it leaves behind ------------------------------------------------------------------

  /** Accepted work that is not on GitHub yet, and work that was taken out since. */
  private toTell(tasks: readonly TaskRow[], kept: Kept): Told {
    const sent = new Set(kept.sent);
    return {
      added: tasks
        .filter((t) => t.folder_work === "in" && t.status === "done" && !sent.has(t.id))
        .map((t) => t.title),
      takenOut: tasks.filter((t) => t.folder_work === "out" && sent.has(t.id)).map((t) => t.title),
    };
  }

  /** One line for the timeline; the person's own saving is told once an hour, not every minute. */
  private async tell(
    project: ProjectRow,
    went: Went,
    told: Told,
    pull: (() => Kept["pull"]) | null,
  ): Promise<void> {
    const { store, agentId, clock } = this.deps;
    const tasks = went.up.length
      ? [...told.added, ...told.takenOut.map((t) => `Take out: ${t}`)]
      : [];
    const last = (await store.changeLog.forProject(project.id, { limit: 1 }))[0];
    const was = last?.after as (Partial<Went> & { tasks?: string[] }) | null;
    const same =
      last &&
      (last.commands[0] as { name?: unknown } | undefined)?.name === IN_STEP_CHANGE &&
      !tasks.length &&
      !was?.tasks?.length &&
      clock.now() - Date.parse(last.created_at) < TOLD_TOGETHER_MS;
    const before = same ? was : null;
    const now = new Set([...went.up, ...went.down]);
    const both = (a: readonly string[] | undefined, b: readonly string[]) => [
      ...new Set([...(a ?? []), ...b]),
    ];
    const all: Went = {
      ...{ up: both(before?.up, went.up), down: both(before?.down, went.down) },
      // A file that was removed and is there again was not removed.
      gone: both(
        before?.gone?.filter((f) => !now.has(f)),
        went.gone,
      ),
    };
    const sentence = carriedSentence({ ...all, tasks, pull: pull?.()?.number ?? null });
    const after = { ...all, tasks };
    if (same) await store.changeLog.update(last.id, last.version, { sentence, after });
    else
      await store.changeLog.record({
        ...{ human_id: null, agent_id: agentId, author_agent: agentId, project_id: project.id },
        ...{ commands: [{ name: IN_STEP_CHANGE, params: {} }], scope: "project", sentence, after },
        ...{ undo_state: "irreversible", source: "session" },
      });
  }

  private async why(project: ProjectRow, e: unknown): Promise<[InStepState, string]> {
    const limit = githubLimitOf(e);
    if (limit) {
      const zone = await this.deps.timeZone?.().catch(() => undefined);
      return ["waits", `${limitClause(limit, limit.use ?? "reads", zone)}. It goes on by itself.`];
    }
    if (githubDidNotAnswer(e))
      return ["waits", "GitHub did not answer. It is tried again by itself."];
    if (NO_SECRETS.test(errorMessage(e)))
      return [
        "stopped",
        'GitHub found something that looks like a password or a key in a file and took nothing. Move it to a file called ".env" or to a folder "Local only".',
      ];
    const hold = await this.deps.accessHold(project).catch(() => null);
    if (hold) return ["stopped", hold];
    const failure = pushFailure(e);
    if (failure.kind === "refused")
      return [
        "stopped",
        failure.said
          ? `GitHub refused the files: "${failure.said}".`
          : "GitHub refused the files. Check the GitHub token in Settings.",
      ];
    return ["waits", "Your folder and GitHub could not be compared. It is tried again by itself."];
  }

  private async factsOf(ref: RepoRef): Promise<{ at: number; info: RepoInfo; rules: BranchRules }> {
    const key = nameOf(ref).toLowerCase();
    const known = this.facts.get(key);
    const now = this.deps.clock.now();
    if (known && now - known.at < FACTS_MS) return known;
    const info = await this.deps.host.getRepo(ref);
    const rules = await this.deps.host.getBranchRules(ref, info.defaultBranch);
    const facts = { at: now, info, rules };
    this.facts.set(key, facts);
    return facts;
  }

  // --- what is remembered on this computer ----------------------------------------------------

  private file(projectId: string): string {
    return join(this.deps.projectsRoot, safeSegment(projectId, "project"), "in-step.json");
  }

  /** null: the first time, or a file nobody can read; what is agreed is in the folder's history. */
  private read(projectId: string): Kept | null {
    try {
      return JSON.parse(readFileSync(this.file(projectId), "utf8")) as Kept;
    } catch {
      return null;
    }
  }

  private kept(project: ProjectRow, ref: RepoRef): Kept & { other?: true } {
    const repository = nameOf(ref);
    // A project that went into this one with its folder: what was said and agreed still holds.
    const joined = (project.settings as JsonObject | null)?.[JOINED_FROM_KEY];
    const from = (Array.isArray(joined) ? joined : [])
      .map((id) => this.read(String(id)))
      .find((k) => k?.repository.toLowerCase() === repository.toLowerCase());
    const was = this.read(project.id) ?? from ?? null;
    if (was?.repository.toLowerCase() === repository.toLowerCase()) return was;
    return {
      ...{ repository, state: "starting", reason: null, at: null, pull: null },
      ...{ stays: [], waiting: [], conflicts: [], answers: [], sent: [] },
      ...(was ? { other: true as const } : {}),
    };
  }

  private save(projectId: string, kept: Kept): void {
    const file = this.file(projectId);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(`${file}.new`, JSON.stringify(kept, null, 2));
    renameSync(`${file}.new`, file);
  }
}

interface RoundOptions {
  forTask?: string;
  goAhead?: boolean;
  askAgain?: boolean;
}

/** The project a marker's text names, in small letters; "" for none. */
const names = (text: string) => parseInstallMarker(text)?.project.toLowerCase() ?? "";

/** The files without the project's own marker, unless it is the only one. */
function theirs(files: readonly string[]): readonly string[] {
  const rest = files.filter((f) => f !== INSTALL_MARKER_FILE);
  return rest.length ? rest : files;
}

/** What a round carried; `gone`: of these files, the ones it removed. */
interface Went {
  up: string[];
  down: string[];
  gone: string[];
}

interface Told {
  added: string[];
  takenOut: string[];
}

const NO_SECRETS = /push cannot contain secrets|GH013[\s\S]*secret/i;
const WANTS_PULL = /GH006|GH013|protected branch|changes must be made through a pull request/i;
const wantsPull = (e: unknown): boolean =>
  WANTS_PULL.test(errorMessage(e)) && !NO_SECRETS.test(errorMessage(e));
const rulesNeedPull = (r: BranchRules): boolean =>
  r.pullRequest === true ||
  r.requiredApprovals > 0 ||
  r.codeOwnerReview ||
  r.requiredChecks.length > 0;

const nameOf = (r: RepoRef): string => `${r.owner}/${r.name}`;
const normal = (s: string): string => s.trim().toLowerCase().replace(/[’]/g, "'");
const cardOf = (r: Pick<HumanRequestRow, "change_card">): JsonObject =>
  (r.change_card as JsonObject | null) ?? {};
const conflictsOf = (card: JsonObject): InStepConflict[] =>
  Array.isArray(card.files) ? (card.files as unknown as InStepConflict[]) : [];
const plain = (of: readonly InStepConflict[]): JsonObject[] => of.map((c) => ({ ...c }));
