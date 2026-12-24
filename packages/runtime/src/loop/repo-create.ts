import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import {
  excludeCommandCaches,
  type GitHost,
  GitOps,
  gitAuthFor,
  githubDidNotAnswer,
  type RepoInfo,
  TRY_DIR,
} from "@forerunner/capabilities";
import type { RepoCommandPort, RepoPreview } from "@forerunner/commands";
import {
  basename,
  type Clock,
  errorMessage,
  ForerunnerError,
  join,
  log,
  redact,
  safeSegment,
} from "@forerunner/platform";
import type { HumanRequestRow, JsonObject, ProjectRow, StateStore } from "@forerunner/state";
import { REPO_OFFER_BODY, repoOfferQuestion } from "../daemon/request-words.ts";
import { ANSWER_CARD_KEYS, repoProposalAnswer } from "../wiring/request-answers.ts";
import { projectWorkspaceDir } from "./docs.ts";
import type { CommandResultView } from "./ports.ts";
import { linkedFolderOf, syncedRepositoryOf } from "./project-folder.ts";
import { createRefusedSentence, firstPushFailedSentence } from "./repo-create-words.ts";

/**
 * A repository for a project that has none (U-037, ADR 0097). Two pieces:
 *
 * - `RepoCreator`, the `repo.create` command's port: names the repository (from the project's
 *   name, private by default, under the person's GitHub account or an organization), creates it
 *   with the person's GitHub token through the git host, pushes the project's workspace folder
 *   as the first commit and links the repository to the project (`repos[0]`, what "Repository
 *   link" in New project sets). From then on the project's tasks run on branches of clones
 *   with pull requests (`PrTaskExecutor`).
 * - `RepoProposals`: when a session plans code work on a project without a repository, the
 *   project's agent proposes one: one Inbox card per project, at every autonomy level (options
 *   "Create the repository" / "Not now"; the card says the name, the account or organization
 *   and that it is private). The person's yes runs the same command, through the change log;
 *   "Not now" is remembered on the project, so the agent does not ask again (the project page's
 *   button still works). Nothing is created without a yes, at Autopilot too (the owner's
 *   decision of 2026-11-02, "Autopilot asks before creating a repository"; before, at level 4
 *   the agent ran `repo.create` itself with no card). The offer asks nothing of a task, so the
 *   project's status line does not count it as a question (`holdsTask`, C-60).
 */

/**
 * Whether a change card of the command executor (a `human_request` the executor filed for a
 * `repo.create` asked in Chat, by voice or on the project page, `CommandExecutor.createPending`)
 * asks for a repository for the project. `alone`: only a card of that one command, not a plan of
 * several that holds it (withdrawing that would drop its other changes too).
 */
export function asksForRepository(
  card: unknown,
  projectId: string,
  opts: { alone?: boolean } = {},
): boolean {
  const c = card as JsonObject | null;
  if (!c || typeof c !== "object" || typeof c.email_token !== "string") return false;
  if (c.decision !== "needs_yes" && c.decision !== "needs_device") return false;
  const one = (p: unknown) =>
    (p as JsonObject | null)?.command === "repo.create" &&
    (p as JsonObject | null)?.projectId === projectId;
  if (one(c)) return true;
  return (
    !opts.alone && c.command === "compose" && Array.isArray(c.parts) && c.parts.some((p) => one(p))
  );
}

/** The project a card asks a repository for: the agent's offer or a `repo.create` change card. */
function repoCardProject(row: Pick<HumanRequestRow, "change_card" | "project_id">): string | null {
  const card = row.change_card as JsonObject | null;
  const key = card?.key;
  if (typeof key === "string" && key.startsWith(ANSWER_CARD_KEYS.repoCreatePrefix))
    return key.slice(ANSWER_CARD_KEYS.repoCreatePrefix.length);
  return row.project_id && asksForRepository(card, row.project_id, { alone: true })
    ? row.project_id
    : null;
}

/**
 * Withdraws every open card that asks for a repository for a project that has one now
 * (R-repooffer, leftovers7-merge and its fix-up): the agent's offer and the `repo.create` change
 * cards of Chat, voice and the project page (one previewed and left). The Inbox then says
 * "Closed: it no longer needs you." and no answer to them can fail with a warning any more.
 * Before, only the offer was withdrawn, so a Chat card filed first stayed open beside the linked
 * repository and its Yes posted "was not applied". The executor's closure behind a withdrawn
 * change card is dropped by `RepoProposals.withdrawLinked`. Returns how many were withdrawn.
 */
export async function withdrawRepoOffers(
  store: Pick<StateStore, "humanRequest" | "project">,
  projectId: string,
): Promise<number> {
  if (((await store.project.get(projectId))?.repos.length ?? 0) === 0) return 0;
  const open = await store.humanRequest.list({ status: "open", project_id: projectId } as never, {
    limit: 200,
  });
  let n = 0;
  for (const row of open)
    if (repoCardProject(row) === projectId) {
      await store.humanRequest.withdraw(row.id, row.version);
      n++;
    }
  return n;
}

/** Audit row kind of a repository creation (and of a first push that failed). */
export const REPO_CREATE_AUDIT_TOOL = "repo.create";

/** The proposal card's key prefix (`ANSWER_CARD_KEYS.repoCreatePrefix`) and options. */
export const REPO_PROPOSAL_KEY_PREFIX = ANSWER_CARD_KEYS.repoCreatePrefix;
export const REPO_PROPOSAL_OPTIONS = ["Create the repository", "Not now"] as const;

/** The project setting that remembers "Not now" (U-031's lesson: a no is not asked again). */
export const REPO_PROPOSAL_SETTING = "repo_proposal";

/**
 * w8j-carried-rest (W8j-rvquit-heldwrites): the repository this project's `repo.create` asked
 * GitHub for, written on the project before the call and cleared once it is linked. A create cut
 * short (Quit now, a crash) leaves it, so the retry takes the repository GitHub made then (it
 * exists under this name) instead of being refused as existing.
 */
export const REPO_CREATING_SETTING = "repo_creating";

/** A repository name from a project's name: lower case, letters, digits, '.', '_' and '-'. */
export function repoNameFor(projectName: string, projectId: string): string {
  const slug = projectName
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "")
    .slice(0, 100)
    .replace(/[-.]+$/g, "");
  return slug || `project-${projectId.slice(0, 8).toLowerCase()}`;
}

export interface RepoCreatorDeps {
  store: StateStore;
  clock: Clock;
  host: GitHost;
  /** The person's GitHub token, read when needed (U-082); null: no repository can be created. */
  token: () => Promise<string | null | undefined> | string | null | undefined;
  identity?: { name: string; email: string };
  /** `<data>/projects`: the workspace pushed as the first commit lives under it. */
  projectsRoot: string;
  /** Scratch clones for the first commit go under `<worktreeRoot>/repo-init`. */
  worktreeRoot: string;
  /** Called once the project is linked (the daemon tells the screens). */
  onLinked?: (projectId: string) => void;
  /**
   * live-early fixup 2 (W8j-stf-sourcewords): the person's time zone now, for when GitHub's rate
   * limit lifts in a refusal.
   */
  timeZone?: () => Promise<string | undefined>;
}

const NO_TOKEN =
  "Creating a repository uses your GitHub token, and none is set: add one in the setup assistant (the GitHub step), then try again.";

/**
 * w8-shared-repo (W8-repo-3, D-W8-11): the line after "Create the repository" that says how a
 * second person gets in on GitHub (exact text per case). Forerunner adds nobody itself: it does
 * not know the other person's account, and where it creates is unchanged (the token's own
 * account, or the organization named on the card).
 */
export function secondPersonLine(accountKind: "account" | "organization", owner: string): string {
  return accountKind === "organization"
    ? `To work on it with someone, give them write access in the organization ${owner} on GitHub, or add them under the repository's Settings, Collaborators.`
    : "To work on it with someone, add them on GitHub under the repository's Settings, Collaborators.";
}

export class RepoCreator implements RepoCommandPort {
  private readonly logger = log("repo-create");
  private readonly linkedListeners = new Set<(projectId: string) => Promise<unknown>>();

  constructor(private readonly deps: RepoCreatorDeps) {}

  /**
   * Called once a repository this creator made is linked, after the open cards asking for one
   * were withdrawn (`RepoProposals` drops the executor's closures behind them here).
   */
  whenLinked(listener: (projectId: string) => Promise<unknown>): void {
    this.linkedListeners.add(listener);
  }

  async preview(req: {
    projectId: string;
    name?: string;
    owner?: string;
    private: boolean;
  }): Promise<RepoPreview> {
    const project = await this.deps.store.project.mustGet(req.projectId);
    // ADR 0135: a project in the person's own folder gets one its folder is kept in step with.
    const ownFolder = linkedFolderOf(project) !== null && !syncedRepositoryOf(project);
    if (project.repos.length > 0 && !ownFolder) {
      throw new ForerunnerError(
        "validation",
        syncedRepositoryOf(project)
          ? `The folder of ${project.name} is already kept in step with ${project.repos[1]}`
          : `${project.name} already has a repository (${project.repos[0]}); one is created only for a project without one`,
      );
    }
    if (!(await this.deps.token())) throw new ForerunnerError("unavailable", NO_TOKEN);
    const login = (await this.deps.host.whoAmI()).login;
    const owner = req.owner?.trim() || login;
    const name = req.name?.trim() || repoNameFor(project.name, project.id);
    return {
      projectId: project.id,
      projectName: project.name,
      owner,
      name,
      fullName: `${owner}/${name}`,
      private: req.private,
      accountKind: owner.toLowerCase() === login.toLowerCase() ? "account" : "organization",
      ...(ownFolder ? { ownFolder } : {}),
    };
  }

  async create(req: {
    projectId: string;
    name: string;
    owner?: string;
    private: boolean;
    humanId: string;
    agentId: string | null;
  }): Promise<{ fullName: string; htmlUrl: string; files: number; secondPerson: string }> {
    const { store } = this.deps;
    const preview = await this.preview(req);
    const project = await store.project.mustGet(req.projectId);
    // Read again for the push: the one the repository was created with (U-082).
    const token = (await this.deps.token()) as string;
    // w8j-carried-rest (W8j-rvquit-heldwrites): an earlier create of this very repository for this
    // project that was cut short (`REPO_CREATING_SETTING`): GitHub may have made it then.
    const creating = project.settings?.[REPO_CREATING_SETTING] as
      | { full_name?: unknown }
      | undefined;
    const madeBefore =
      typeof creating?.full_name === "string" &&
      creating.full_name.toLowerCase() === preview.fullName.toLowerCase();
    await store.project.patch(project.id, {
      settings: {
        ...project.settings,
        [REPO_CREATING_SETTING]: { full_name: preview.fullName, at: this.deps.clock.nowIso() },
      },
    });
    let info: RepoInfo;
    let adopted = false;
    try {
      info = await this.deps.host.createRepo({
        ...(preview.accountKind === "organization" ? { owner: preview.owner } : {}),
        name: preview.name,
        private: preview.private,
        description: project.goal.slice(0, 300),
        // Empty: the workspace is the first commit.
        autoInit: false,
      });
    } catch (e) {
      const made = madeBefore
        ? await this.deps.host
            .getRepo({ owner: preview.owner, name: preview.name })
            .catch(() => null)
        : null;
      if (made) {
        info = made;
        adopted = true;
        this.logger.info("the repository a cut create made is taken up", {
          repository: made.fullName,
        });
      } else {
        // w8-carried-tail (W8d-left-27, design section 5 rule 8): the person reads what went wrong
        // and what to do, never GitHub's method, path or status line (before: 'GitHub did not
        // create team/team-board: POST /orgs/team/repos -> 404: Not Found. ...').
        this.logger.warn("GitHub did not create the repository", {
          repository: preview.fullName,
          error: redact(errorMessage(e)).slice(0, 300),
        });
        // GitHub answered and made nothing: no later retry may take a repository of this name as
        // the one this create made. One that never answered may have made it: the mark stays.
        if (!githubDidNotAnswer(e))
          await store.project
            .mustGet(project.id)
            .then((p) => {
              const { [REPO_CREATING_SETTING]: _refused, ...settings } = p.settings ?? {};
              return store.project.patch(project.id, { settings });
            })
            .catch(() => undefined);
        const zone = await this.deps.timeZone?.().catch(() => undefined);
        throw new ForerunnerError("provider_error", createRefusedSentence(preview, e, zone), {
          cause: e,
        });
      }
    }
    let files = 0;
    try {
      if (!preview.ownFolder) files = await this.pushWorkspace(project, info, token, adopted);
    } catch (e) {
      const why = redact(errorMessage(e));
      await this.audit(req, project, info, false, `first push failed: ${why}`);
      // w8i-words-nc (W8e-left-72 c, design section 5 rule 8): what went wrong and what to do,
      // in words; git's own error stays in the log and the audit row (before, it was quoted in
      // the sentence: '... pushing the project's folder to it failed: git push main failed:
      // remote: Write access to repository not granted. ...').
      this.logger.warn("the repository's first push failed", {
        repository: info.fullName,
        error: why.slice(0, 300),
      });
      throw new ForerunnerError("provider_error", firstPushFailedSentence(info.fullName), {
        cause: e,
      });
    }
    const linked = await store.project.mustGet(project.id);
    const { [REPO_CREATING_SETTING]: _done, ...settings } = linked.settings ?? {};
    await store.project.patch(project.id, {
      repos: preview.ownFolder ? [project.repos[0] as string, info.fullName] : [info.fullName],
      settings,
    });
    await this.audit(req, project, info, true, `created and linked; ${files} file(s) pushed`);
    // R-repooffer: the agent's open offer for this project, and any other card asking for a
    // repository for it (Chat's, a previewed one of the project page), need nobody any more.
    await withdrawRepoOffers(store, project.id).catch((e) =>
      this.logger.warn("repository offer not withdrawn", { error: errorMessage(e) }),
    );
    for (const listener of this.linkedListeners)
      await listener(project.id).catch((e: unknown) =>
        this.logger.warn("repository cards not closed", { error: errorMessage(e) }),
      );
    this.deps.onLinked?.(project.id);
    this.logger.info("repository created and linked", {
      projectId: project.id,
      repo: info.fullName,
      files,
    });
    return {
      fullName: info.fullName,
      htmlUrl: info.htmlUrl,
      files,
      secondPerson: secondPersonLine(preview.accountKind, preview.owner),
    };
  }

  /**
   * The workspace as one first commit on the default branch: a scratch repository gets a copy
   * of the folder (its own `.git`, the local history of earlier runs, left out), or a README
   * when the folder is empty, and pushes it. The workspace itself is not changed.
   */
  private async pushWorkspace(
    project: ProjectRow,
    info: RepoInfo,
    token: string,
    adopted = false,
  ): Promise<number> {
    const branch = info.defaultBranch || "main";
    const dir = join(this.deps.worktreeRoot, "repo-init", safeSegment(project.id, "project"));
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    try {
      const git = new GitOps({
        cwd: dir,
        auth: gitAuthFor(token, info.cloneUrl),
        ...(this.deps.identity ? { identity: this.deps.identity } : {}),
      });
      await git.init(branch);
      // W8j-lce-pycache-repo: the caches a run's commands left in the folder never go into the
      // new repository's first commit (the clone's own exclude file, not a .gitignore).
      excludeCommandCaches(dir);
      const workspace = projectWorkspaceDir(this.deps.projectsRoot, project.id);
      if (existsSync(workspace)) {
        // Neither the folder's history nor a review's try folder a dead daemon left (W6-26).
        cpSync(workspace, dir, {
          recursive: true,
          filter: (src) => basename(src) !== ".git" && basename(src) !== TRY_DIR,
        });
      }
      const files = countFiles(dir);
      if (files === 0) {
        writeFileSync(join(dir, "README.md"), `# ${project.name}\n\n${project.goal}\n`, "utf8");
      }
      await git.commitAll(`Start ${project.name} from its Forerunner workspace`);
      await git.setRemote("origin", info.cloneUrl);
      // w8j-carried-rest (W8j-rvquit-heldwrites): a repository a cut create made that already
      // has its first branch got the workspace then; it is not pushed over.
      if (adopted) {
        await git.fetch();
        if ((await git.remoteBranches()).includes(branch)) return Math.max(files, 1);
      }
      await git.push(branch);
      return Math.max(files, 1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  private async audit(
    req: { humanId: string; agentId: string | null },
    project: ProjectRow,
    info: RepoInfo,
    allowed: boolean,
    result: string,
  ): Promise<void> {
    try {
      await this.deps.store.auditLog.append({
        tool: REPO_CREATE_AUDIT_TOOL,
        allowed,
        ...(allowed ? {} : { denied_reason: result }),
        human_id: req.humanId,
        agent_id: req.agentId,
        input_summary: JSON.stringify({
          projectId: project.id,
          repo: info.fullName,
          private: info.private,
        }),
        result_summary: result,
        cost_usd_micro: 0,
        occurred_at: this.deps.clock.nowIso(),
      });
    } catch (e) {
      this.logger.warn("repository creation not audited", { error: errorMessage(e) });
    }
  }
}

function countFiles(dir: string): number {
  let n = 0;
  for (const e of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    const parent = (e as { parentPath?: string; path?: string }).parentPath ?? "";
    if (e.isFile() && !parent.split(/[\\/]/).includes(".git")) n++;
  }
  return n;
}

/** What `RepoProposals` needs of the command loop (`CommandLoop`). */
export interface RepoCommandRunner {
  execute(
    call: { name: string; params: unknown },
    turn: {
      humanId: string;
      agentId: string;
      activeProjectId: string | null;
      sessionId: string;
      source: "text" | "voice" | "phone" | "ui";
      wordsUsed: string;
    },
    opts?: {
      confirmation?: { kind: "tap"; by: { kind: "human" | "agent"; id: string } };
      actor?: { kind: "human" | "agent"; id: string };
    },
  ): Promise<CommandResultView>;
  /** The executor's change cards still waiting for a yes (`CommandLoop.pending`). */
  pending?(humanId?: string): readonly { id: string; cardJson: Record<string, unknown> }[];
  /** Drops one (`CommandLoop.cancel`): its card was withdrawn, so no yes may run it. */
  cancel?(pendingId: string, by: { kind: "human" | "agent"; id: string }): Promise<unknown>;
}

export interface RepoProposalsDeps {
  store: StateStore;
  clock: Clock;
  /** `whenLinked`: the creator says when it linked one, so the closed cards' closures go. */
  creator: Pick<RepoCreator, "preview"> & Partial<Pick<RepoCreator, "whenLinked">>;
  commands: RepoCommandRunner;
  humanId: string;
  agentId: string;
  /** Whether a plan item's specialist does code work (edits files and runs commands). */
  isCodeWork: (specialist: string) => boolean;
  /**
   * w8j-carried-rest (W8j-rvquit-heldwrites): an answer's `repo.create`, counted for Quit
   * (`Finishing.around("repo")`). A cut one stays unapplied and the next start's sync finishes
   * it (`REPO_CREATING_SETTING`). Absent: not counted.
   */
  whileCreating?: <T>(work: () => Promise<T>) => Promise<T>;
}

export type RepoProposalOutcome =
  | "filed"
  | "has_repository"
  | "no_code_work"
  | "declined_before"
  | "already_asked"
  | "unavailable";

export class RepoProposals {
  private readonly logger = log("repo-create");

  constructor(private readonly deps: RepoProposalsDeps) {
    deps.creator.whenLinked?.((projectId) => this.withdrawLinked(projectId));
  }

  /**
   * After a session planned (`SessionRunnerDeps.onPlanned`): a project without a repository
   * whose plan holds code work gets a proposal, once. The session goes on in the workspace
   * either way.
   */
  async consider(req: {
    projectId: string;
    sessionId: string;
    items: readonly { specialist: string }[];
  }): Promise<RepoProposalOutcome> {
    const { store } = this.deps;
    const project = await store.project.get(req.projectId);
    if (!project || project.repos.length > 0) return "has_repository";
    if (!req.items.some((i) => this.deps.isCodeWork(i.specialist))) return "no_code_work";
    if ((project.settings as JsonObject)[REPO_PROPOSAL_SETTING]) return "declined_before";
    const key = `${REPO_PROPOSAL_KEY_PREFIX}${project.id}`;
    const open = await store.humanRequest.open({ humanId: this.deps.humanId }, { limit: 500 });
    if (open.some((r) => (r.change_card as JsonObject | null)?.key === key)) return "already_asked";
    // Fix-up of R-repooffer: the person asked for one already (Chat, voice, a card the project
    // page previewed) and that card waits in the Inbox: it is the one card for this repository.
    // Before, the offer was filed beside it, and once either was answered the other's yes
    // posted "was not applied".
    if (open.some((r) => asksForRepository(r.change_card, project.id))) return "already_asked";
    let preview: RepoPreview;
    try {
      preview = await this.deps.creator.preview({ projectId: project.id, private: true });
    } catch (e) {
      // No token, or the host cannot be reached: nothing to propose; the work stays local.
      this.logger.info("no repository proposed", {
        projectId: project.id,
        error: errorMessage(e),
      });
      return "unavailable";
    }
    // Every level asks, Autopilot too (the owner's decision of 2026-11-02): no autonomy level
    // frees the creation of a repository under the person's account.
    await store.humanRequest.insert({
      human_id: this.deps.humanId,
      project_id: project.id,
      session_id: req.sessionId,
      kind: "approval",
      // The Inbox titles it by its question with the project's name read then and says the
      // sentence below it (`repoOfferCard`, request-words.ts); this is the one line for readers
      // that show one.
      why: `${repoOfferQuestion(project.name)} ${REPO_OFFER_BODY}`,
      steps: [
        `Repository: ${preview.fullName}`,
        `Under: ${preview.accountKind === "organization" ? `the organization ${preview.owner}` : `your GitHub account ${preview.owner}`}`,
        "Visibility: private",
        "The project's folder is pushed as the first commit; later tasks run on branches with pull requests.",
        "Not now: tasks keep running in the project's folder, and the agent does not ask again (Create a repository on the project page still works).",
      ],
      options: [...REPO_PROPOSAL_OPTIONS],
      blocking: false,
      risk: "medium",
      change_card: {
        key,
        project_id: project.id,
        name: preview.name,
        owner: preview.owner,
        account_kind: preview.accountKind,
        private: true,
      },
      author_agent: this.deps.agentId,
    });
    return "filed";
  }

  /**
   * Answered proposal cards: "Create the repository" runs `repo.create` with the person's
   * answer as the confirmation (the change log row and the sentence as for a tap in the app);
   * "Not now" is remembered on the project. Each card is applied once (`applied_at`).
   */
  async sync(): Promise<{ created: number; declined: number; failed: number }> {
    const { store, clock } = this.deps;
    const out = { created: 0, declined: 0, failed: 0 };
    await this.withdrawLinked();
    const rows = await store.humanRequest.list(
      { human_id: this.deps.humanId, status: "answered" } as never,
      { limit: 500 },
    );
    for (const row of rows) {
      const card = row.change_card as JsonObject | null;
      if (typeof card?.key !== "string" || !card.key.startsWith(REPO_PROPOSAL_KEY_PREFIX)) continue;
      if (card.applied_at) continue;
      const projectId = String(card.project_id ?? "");
      const answer = repoProposalAnswer(row.answer);
      // R-repooffer: linked meanwhile (Chat, the project page, a repository link): nothing to
      // create, and no warning that it was not.
      if (answer === "create" && ((await store.project.get(projectId))?.repos.length ?? 0) > 0) {
        await this.mark(row, { outcome: "already_linked" });
        continue;
      }
      if (answer === "decline") {
        const project = await store.project.get(projectId);
        if (project) {
          await store.project.patch(project.id, {
            settings: {
              ...project.settings,
              [REPO_PROPOSAL_SETTING]: { declined_at: clock.nowIso(), request_id: row.id },
            },
          });
        }
        await this.mark(row, { outcome: "declined" });
        out.declined++;
        continue;
      }
      if (answer !== "create") {
        await this.mark(row, { outcome: "unrecognized_answer" });
        continue;
      }
      const by = { kind: "human" as const, id: row.answered_by ?? this.deps.humanId };
      const counted = this.deps.whileCreating ?? (<T>(work: () => Promise<T>) => work());
      const r = await counted(() =>
        this.deps.commands.execute(
          {
            name: "repo.create",
            params: {
              project: projectId,
              ...(typeof card.name === "string" ? { name: card.name } : {}),
              ...(card.account_kind === "organization" && typeof card.owner === "string"
                ? { owner: card.owner }
                : {}),
              private: true,
            },
          },
          {
            humanId: this.deps.humanId,
            agentId: this.deps.agentId,
            activeProjectId: projectId,
            sessionId: row.session_id ?? "",
            source: "ui",
            wordsUsed: `${REPO_PROPOSAL_OPTIONS[0]} (Inbox)`,
          },
          { confirmation: { kind: "tap", by } },
        ),
      );
      if (r.status === "done") {
        await this.mark(row, { outcome: "created", sentence: r.sentence ?? "" });
        out.created++;
        continue;
      }
      out.failed++;
      const reason = r.reason ?? r.status;
      await this.mark(row, { outcome: "failed", reason });
      await store.message.send({
        from_agent_id: this.deps.agentId,
        to_human_id: this.deps.humanId,
        project_id: projectId || null,
        type: "warning",
        body: `The repository you asked for was not created: ${reason}`,
        requires_ack: false,
        author_agent: this.deps.agentId,
      });
    }
    return out;
  }

  /**
   * R-repooffer (leftovers7-merge and its fix-up): every open card asking for a repository for
   * a project that has one now (made from Chat, the project page or the offer, or linked another
   * way) is withdrawn: the agent's offer and the `repo.create` change cards. The Inbox says
   * "Closed: it no longer needs you." Before, they stayed open and their yes then failed with a
   * warning. The executor's closure behind each withdrawn change card is dropped too, so no yes in
   * Chat or the project page's dialog runs it later. Called by `sync` and by `RepoCreator` once
   * it linked one (`whenLinked`).
   */
  async withdrawLinked(projectId?: string): Promise<number> {
    const { store } = this.deps;
    let n = 0;
    const open = await store.humanRequest.open({ humanId: this.deps.humanId }, { limit: 500 });
    const projects = new Set<string>();
    for (const row of open) {
      const id = repoCardProject(row);
      if (id && (!projectId || id === projectId)) projects.add(id);
    }
    for (const id of projects) {
      try {
        n += await withdrawRepoOffers(store, id);
      } catch (e) {
        this.logger.warn("repository offer not withdrawn", {
          projectId: id,
          error: errorMessage(e),
        });
      }
    }
    await this.dropClosedClosures(projectId);
    return n;
  }

  /**
   * The executor's closures behind `repo.create` change cards that were withdrawn or expired:
   * dropped, so Chat no longer reads them back as waiting and no late yes runs them. An answered
   * card is left alone: the answered-cards sync applies it.
   */
  private async dropClosedClosures(projectId?: string): Promise<void> {
    const { commands, store } = this.deps;
    if (!commands.pending || !commands.cancel) return;
    for (const p of commands.pending(this.deps.humanId)) {
      const cardProject = p.cardJson.projectId;
      if (p.cardJson.command !== "repo.create" || typeof cardProject !== "string") continue;
      if (projectId && cardProject !== projectId) continue;
      const row = await store.humanRequest.get(p.id).catch(() => undefined);
      if (row && (row.status === "open" || row.status === "answered")) continue;
      await commands.cancel(p.id, { kind: "human", id: this.deps.humanId }).catch((e: unknown) =>
        this.logger.warn("closed repository card not dropped", {
          id: p.id,
          error: errorMessage(e),
        }),
      );
    }
  }

  /** The open offer for a project, if any (a chat's `repo.create` points to it). */
  async openOfferFor(projectId: string): Promise<HumanRequestRow | null> {
    const key = `${REPO_PROPOSAL_KEY_PREFIX}${projectId}`;
    const open = await this.deps.store.humanRequest.open(
      { humanId: this.deps.humanId },
      { limit: 500 },
    );
    return open.find((r) => (r.change_card as JsonObject | null)?.key === key) ?? null;
  }

  private async mark(row: HumanRequestRow, extra: JsonObject): Promise<void> {
    const fresh = await this.deps.store.humanRequest.mustGet(row.id);
    await this.deps.store.humanRequest.patch(row.id, {
      change_card: {
        ...((fresh.change_card as JsonObject | null) ?? {}),
        ...extra,
        applied_at: this.deps.clock.nowIso(),
      },
    });
  }
}

// w8i-words-nc (W8e-left-72): the sentences live in repo-create-words.ts (the fake daemon reads them).
export { createRefusedSentence, firstPushFailedSentence };
