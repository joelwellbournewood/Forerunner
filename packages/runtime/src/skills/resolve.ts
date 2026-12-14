import type { TaskSkillsSeen } from "@forerunner/state";
import { isSkillName } from "./name.ts";
import { namedSkillsNow, notOnNowLine } from "./plan.ts";
import type { RepoSkills, RepoSkillsProject, RepoSkillsView } from "./repo.ts";
import { readSkill, secretLeftOutLine } from "./skill.ts";
import { repoSkillChoice, rowUses, type SkillUse, usedInProject, usesCover } from "./uses.ts";

/**
 * skills-run (SK-1, SK-4, SK-5; ADR 0124): every skill this Forerunner knows, and the one way a
 * run's set is decided. A run's set is: switched on, a use covering this project and this agent,
 * (for a run another agent started) named in its brief, and inside the session token; read
 * fresh at each run's start.
 */
export interface SkillEntry {
  /** `repo:<project id>:<name>` for a repository skill, the extension row's id for a fetched one. */
  key: string;
  name: string;
  description: string;
  version: string;
  origin: "repository" | "folder" | "fetched";
  /** A repository skill's project, else null. */
  projectId: string | null;
  enabled: boolean;
  uses: SkillUse[];
  /** Where use_skill reads the skill's files; null for one that cannot be used. */
  folder: string | null;
  files: string[];
  /** Why the skill cannot be used, in one sentence, or null. */
  problem: string | null;
  /** SK-11: the files left out because they look like they hold a key, in one sentence. */
  note: string | null;
  /** A fetched skill's source, in words; null for a repository skill. */
  source: string | null;
  /**
   * skills-find (W8j-skrv-panelcommit, W8j-skrv-restartnone): a repository skill's list was
   * read at this time (ISO-8601 UTC), kept across a restart; absent for another skill.
   */
  readAt?: string | null;
  /** skills-find (W8j-skrv-restartnone): the repository could not be read now (the last list). */
  unreachable?: boolean;
  /**
   * skills-find (W8j-skrv-restartnone): a skill of the last list read whose files this computer
   * does not keep, while the repository cannot be read: named, never loaded.
   */
  missing?: boolean;
}

export interface CatalogProject extends RepoSkillsProject {
  name: string;
  settings: unknown;
}

export interface FetchedSkillRow {
  id: string;
  name: string;
  enabled: boolean;
  config: Record<string, unknown>;
  source_url: string | null;
}

export const REPO_KEY_PREFIX = "repo:";

/** skills-find (W8j-skrv-repoauth): how long the skills list waits for one project's read. */
export const LIST_WAIT_MS = 3_000;

/**
 * skills-find (W8j-skrv-restartnone): the row's problem for a skill of the last list read whose
 * files this computer does not keep while the repository cannot be read.
 */
export const REPO_SKILL_MISSING =
  "Its files are not on this computer, and this project's repository cannot be read now.";

/**
 * W8j-win-skfindred: the row's problem for a skill of the last list kept whose files this
 * computer does not keep, while the repository is still being read (not known to be out of
 * reach).
 */
export const REPO_SKILL_READING =
  "Its files are not on this computer yet; this project's repository is still being read.";

/**
 * skills-find (W8j-skrv-restartnone): the session log's one sentence when a run lacks skills
 * the project's repository lists because it cannot be read and this computer does not keep
 * their files: "release-notes and check-links are not in this run: this project's repository
 * cannot be read now, and this computer does not keep their files."
 */
export function repoSkillsMissingLine(names: readonly string[]): string {
  const one = names.length === 1;
  return `${joinNames(names)} ${one ? "is" : "are"} not in this run: this project's repository cannot be read now, and this computer does not keep ${one ? "its" : "their"} files.`;
}

const EMPTY_VIEW: RepoSkillsView = {
  origin: null,
  commit: null,
  skills: [],
  problems: [],
  leftOut: {},
};

export function repoSkillKey(projectId: string, name: string): string {
  return `${REPO_KEY_PREFIX}${projectId}:${name}`;
}

export function parseRepoSkillKey(key: string): { projectId: string; name: string } | null {
  if (!key.startsWith(REPO_KEY_PREFIX)) return null;
  const rest = key.slice(REPO_KEY_PREFIX.length);
  const at = rest.lastIndexOf(":");
  if (at <= 0) return null;
  return { projectId: rest.slice(0, at), name: rest.slice(at + 1) };
}

export class SkillCatalog {
  private readonly lastEntries = new Map<string, SkillEntry[]>();
  /** W8j-win-skfindred: projects whose read a list stopped waiting for, until it ends. */
  private readonly readingNow = new Set<string>();

  constructor(
    private readonly deps: {
      repo: RepoSkills;
      project(id: string): Promise<CatalogProject | null>;
      projects(): Promise<CatalogProject[]>;
      /** Extension rows of kind `skill` (fetched by skills-find). */
      fetchedRows(): Promise<FetchedSkillRow[]>;
      /** skills-find: how long GET /skills waits for a project's read (default 3 s). */
      listWaitMs?: number;
      /**
       * W8j-win-skfindred: told once when a read the list stopped waiting for ends (the panel
       * that said "still being read" looks again: the daemon's `extension.changed` frame).
       */
      readDone?: (project: CatalogProject) => void;
    },
  ) {}

  /** One project's repository skills (read now) and every fetched skill. */
  async forProject(projectId: string | null): Promise<SkillEntry[]> {
    const project = projectId ? await this.deps.project(projectId) : null;
    const repo = project ? await this.repoEntries(project) : [];
    const entries = [...repo, ...(await this.fetchedEntries())];
    if (projectId) this.lastEntries.set(projectId, entries);
    return entries;
  }

  /**
   * Every project's repository skills and every fetched skill (GET /skills). skills-find
   * (W8j-skrv-repoauth): the projects are read side by side, each at most once at a time, and
   * the list waits at most `listWaitMs` for them: a project still being read then shows its last
   * list (its read goes on, and the next list has it). Projects that are gone are forgotten.
   * W8j-win-skfindred: such a project, when no read of it has ended since the daemon started,
   * is in `reading` (the list says its skills are still being read, never that it has none), a
   * last list kept on disk is not said to be out of reach (only the read's end knows), and
   * `readDone` is told when the read ends.
   * sk-carried-rest (W8j-wf-firstfail): a project whose last read failed with nothing kept is in
   * `unreadable` with why (`RepoSkillsView.cannotRead`), never listed as having no skills; a
   * later read that works lists its skills and takes it out.
   */
  async all(): Promise<{
    entries: SkillEntry[];
    projects: CatalogProject[];
    reading: string[];
    unreadable: { projectId: string; problem: string }[];
  }> {
    const projects = await this.deps.projects();
    const fetched = await this.fetchedEntries();
    this.deps.repo.forget(new Set(projects.map((p) => p.id)));
    for (const id of [...this.lastEntries.keys()])
      if (!projects.some((p) => p.id === id)) this.lastEntries.delete(id);
    const waitMs = this.deps.listWaitMs ?? LIST_WAIT_MS;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<"late">((resolve) => {
      timer = setTimeout(() => resolve("late"), waitMs);
    });
    const waitedOut = new Set<string>();
    try {
      const views = await Promise.all(
        projects.map(async (p) => {
          const reading = this.deps.repo.read(p);
          reading.catch(() => undefined);
          const got = await Promise.race([reading, late]);
          if (got !== "late") return got;
          // A read of it ended since the daemon started: its list as that read left it ("it
          // cannot be read now" included), as before; the panel is not told again, so a
          // repository that is always slow never makes it look again and again.
          const ended = this.deps.repo.last(p.id);
          if (ended) return ended;
          waitedOut.add(p.id);
          this.tellWhenRead(p, reading);
          const known = this.deps.repo.known(p.id);
          return known ? { ...known, unreachable: false } : EMPTY_VIEW;
        }),
      );
      const entries: SkillEntry[] = [];
      projects.forEach((p, i) => {
        const repo = this.repoEntriesOf(p, views[i] ?? EMPTY_VIEW, waitedOut.has(p.id));
        this.lastEntries.set(p.id, [...repo, ...fetched]);
        entries.push(...repo);
      });
      return {
        entries: [...entries, ...fetched],
        projects,
        reading: projects.filter((p) => waitedOut.has(p.id)).map((p) => p.id),
        unreadable: projects.flatMap((p, i) => {
          const problem = views[i]?.cannotRead;
          return problem ? [{ projectId: p.id, problem }] : [];
        }),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /** W8j-win-skfindred: `readDone` once per read a list stopped waiting for, when it ends. */
  private tellWhenRead(project: CatalogProject, reading: Promise<unknown>): void {
    if (this.readingNow.has(project.id)) return;
    this.readingNow.add(project.id);
    const done = () => {
      this.readingNow.delete(project.id);
      this.deps.readDone?.(project);
    };
    reading.then(done, done);
  }

  /** What the last read found for the project, without reading again (the price port). */
  last(projectId: string): SkillEntry[] {
    return this.lastEntries.get(projectId) ?? [];
  }

  /**
   * F20 fixup: what the last read found for the project, or null when no read of it has ended
   * since the daemon started. `last` gives [] for both, which a reader that stores what was on
   * (a task's `skills_seen`) must not take for "no skill on".
   */
  kept(projectId: string): SkillEntry[] | null {
    return this.lastEntries.get(projectId) ?? null;
  }

  /**
   * SK-10: the project's entries for a price (the Start dialog, the plan card, a session's plan):
   * the person's choices and the fetched rows read now, the repository's skills as its last read
   * found them (one read, with its fetch, only when there was none), so a poll prices without a
   * fetch. `last` reads the result.
   * U-112 (W8j-stf-startgate, W8j-sg-skillreadwait): with `waitMs`, that one read is waited for
   * at most that long (0: not at all); a read still going on then leaves what is kept as it is
   * (`last`, `kept`) and goes on (the next price, or the session's own read, has it). Absent:
   * waited for to its end.
   */
  async forPrice(projectId: string, opts: { waitMs?: number } = {}): Promise<SkillEntry[]> {
    const project = await this.deps.project(projectId);
    if (!project) return [];
    const view = this.deps.repo.last(project.id) ?? (await this.readWithin(project, opts.waitMs));
    if (!view) return this.last(projectId);
    const entries = [...this.repoEntriesOf(project, view), ...(await this.fetchedEntries())];
    this.lastEntries.set(projectId, entries);
    return entries;
  }

  /** U-112: the project's read, waited for at most `waitMs` (to its end when absent); null if later. */
  private async readWithin(
    project: CatalogProject,
    waitMs: number | undefined,
  ): Promise<RepoSkillsView | null> {
    const reading = this.deps.repo.read(project);
    if (waitMs === undefined) return reading;
    reading.catch(() => undefined);
    if (waitMs <= 0) return null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), waitMs);
    });
    try {
      return await Promise.race([reading, late]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** The entry for a key now (a repository skill's project is read again). */
  async byKey(key: string): Promise<SkillEntry | null> {
    const repo = parseRepoSkillKey(key);
    if (repo) {
      const entries = await this.forProject(repo.projectId);
      return entries.find((e) => e.key === key) ?? null;
    }
    return (await this.fetchedEntries()).find((e) => e.key === key) ?? null;
  }

  /**
   * Whether a skill a run holds is still switched on (use_skill reads it at every call). A
   * repository skill's switch is the project's `repo_skills` choice; a fetched one's, its row.
   */
  async switchedOn(projectId: string | undefined, name: string): Promise<boolean> {
    const project = projectId ? await this.deps.project(projectId) : null;
    if (project) {
      const view = this.deps.repo.last(project.id);
      if (view?.skills.some((s) => s.name === name)) {
        return repoSkillChoice(project.settings, name).enabled;
      }
    }
    const rows = await this.deps.fetchedRows();
    return rows.some((r) => r.name === name && r.enabled);
  }

  private async repoEntries(project: CatalogProject): Promise<SkillEntry[]> {
    return this.repoEntriesOf(project, await this.deps.repo.read(project));
  }

  private repoEntriesOf(
    project: CatalogProject,
    view: RepoSkillsView,
    reading = false,
  ): SkillEntry[] {
    const out: SkillEntry[] = [];
    for (const s of view.skills) {
      const choice = repoSkillChoice(project.settings, s.name);
      out.push({
        key: repoSkillKey(project.id, s.name),
        name: s.name,
        description: s.description,
        version: s.version,
        origin: s.origin,
        projectId: project.id,
        enabled: choice.enabled,
        uses: [{ project: project.id, agents: choice.agents }],
        folder: s.folder,
        files: s.skill.files,
        problem: null,
        note: secretLeftOutLine(s.skill.leftOut),
        source: null,
        ...this.readOf(view),
      });
    }
    // skills-find (W8j-skrv-restartnone): named, never loaded; a run that would have it says so.
    for (const name of view.missing ?? []) {
      const choice = repoSkillChoice(project.settings, name);
      out.push({
        key: repoSkillKey(project.id, name),
        name,
        description: "",
        version: view.commit ?? "",
        origin: "repository",
        projectId: project.id,
        enabled: choice.enabled,
        uses: [{ project: project.id, agents: choice.agents }],
        folder: null,
        files: [],
        problem: reading ? REPO_SKILL_READING : REPO_SKILL_MISSING,
        note: null,
        source: null,
        ...this.readOf(view),
        missing: true,
      });
    }
    for (const p of view.problems) {
      const choice = repoSkillChoice(project.settings, p.name);
      out.push({
        key: repoSkillKey(project.id, p.name),
        name: p.name,
        description: "",
        version: view.commit ?? "",
        origin: view.origin ?? "repository",
        projectId: project.id,
        enabled: choice.enabled,
        uses: [{ project: project.id, agents: choice.agents }],
        folder: null,
        files: [],
        problem: p.problem,
        note: null,
        source: null,
        ...this.readOf(view),
      });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }

  /** When a repository's list was read, and whether it could be read now (the row's words). */
  private readOf(view: RepoSkillsView): Pick<SkillEntry, "readAt" | "unreachable"> {
    if (view.origin !== "repository") return {};
    return { readAt: view.readAt ?? null, unreachable: view.unreachable === true };
  }

  private async fetchedEntries(): Promise<SkillEntry[]> {
    const rows = await this.deps.fetchedRows();
    return rows.map((r) => {
      const folder = typeof r.config.folder === "string" ? r.config.folder : null;
      const version = typeof r.config.version === "string" ? r.config.version : "1";
      const read = folder ? readSkill(folder, r.name) : null;
      return {
        key: r.id,
        name: r.name,
        description: read?.ok ? read.skill.description : String(r.config.description ?? ""),
        version,
        origin: "fetched" as const,
        projectId: null,
        enabled: r.enabled,
        uses: rowUses(r.config),
        folder: read?.ok ? folder : null,
        files: read?.ok ? read.skill.files : [],
        problem: !folder
          ? "Its files are not on this computer."
          : read && !read.ok
            ? read.problem
            : null,
        // skills-find (SK-14): with the files Windows could not hold, which were never stored.
        note: read?.ok
          ? secretLeftOutLine([...read.skill.leftOut, ...storedLeftOut(r.config)])
          : null,
        source: r.source_url,
      };
    });
  }
}

/** The listing's cap (ADR 0124): at most 20 skills in one run. */
export const RUN_SKILLS_CAP = 20;

export interface RunSkillsResult {
  skills: SkillEntry[];
  /** One log line for each skill left out, saying why and what follows. */
  dropped: { name: string; line: string }[];
  /**
   * A fetched row on for this agent here whose name fails the name rule (skills-find checks
   * the name before it writes the row, so this is a tampered row): the run does not start.
   */
  badName: string | null;
  /**
   * U-112 (W8j-sg-skillreadwait): the read of the project's repository for this run could not
   * reach it now (the run has the last list read, or none). Absent: read, or not known.
   */
  readFailed?: boolean;
}

/**
 * A run's exact set (SK-1): usable, switched on, used in this project by this agent; `declared`
 * null means every such skill, [] none, a list those names only (a name not on for this agent
 * is left out with the agent's name). A repository skill wins over a fetched one of the same
 * name. At most 20, by name.
 */
export function resolveRunSkills(
  entries: readonly SkillEntry[],
  input: {
    projectId: string | null;
    agent: string;
    /** The agent's words in a drop line ("the tester"). */
    agentLabel: string;
    declared: readonly string[] | null;
    /**
     * skills-agents (SK-26): the line for a declared name not on for the agent; absent, the
     * ladder's ("pdf is not switched on for the coder, which this task now goes to.").
     */
    dropLine?: (name: string) => string;
  },
): RunSkillsResult {
  const dropped: { name: string; line: string }[] = [];
  const badName =
    entries.find(
      (e) =>
        e.origin === "fetched" &&
        e.enabled &&
        !isSkillName(e.name) &&
        usesCover(e.uses, input.projectId, input.agent),
    )?.name ?? null;
  const on = entries.filter(
    (e) =>
      e.problem === null &&
      e.folder !== null &&
      e.enabled &&
      usesCover(e.uses, input.projectId, input.agent),
  );
  const byName = new Map<string, SkillEntry>();
  for (const e of on) {
    const held = byName.get(e.name);
    if (!held) {
      byName.set(e.name, e);
      continue;
    }
    const keep = held.origin !== "fetched" ? held : e;
    const left = keep === held ? e : held;
    byName.set(e.name, keep);
    dropped.push({
      name: e.name,
      line: `The ${e.name} skill you added${left.source ? ` from ${left.source}` : ""} is left out: this project's repository has its own ${e.name} skill.`,
    });
  }
  let chosen = [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
  // skills-find (W8j-skrv-restartnone): the repository's skills this run would have had, whose
  // files are not on this computer while it cannot be read: one sentence names them and why.
  const declaredSet = input.declared === null ? null : new Set(input.declared);
  const missing = [
    ...new Set(
      entries
        .filter(
          (e) =>
            e.missing === true &&
            e.enabled &&
            !byName.has(e.name) &&
            usesCover(e.uses, input.projectId, input.agent) &&
            (declaredSet === null || declaredSet.has(e.name)),
        )
        .map((e) => e.name),
    ),
  ].sort((a, b) => a.localeCompare(b));
  if (missing.length > 0)
    dropped.push({ name: missing.join(","), line: repoSkillsMissingLine(missing) });
  if (input.declared !== null) {
    const declared = new Set(input.declared);
    for (const name of input.declared) {
      if (missing.includes(name)) continue;
      if (!byName.has(name)) {
        dropped.push({
          name,
          line:
            input.dropLine?.(name) ??
            `${name} is not switched on for ${input.agentLabel}, which this task now goes to.`,
        });
      }
    }
    chosen = chosen.filter((e) => declared.has(e.name));
  }
  if (chosen.length > RUN_SKILLS_CAP) {
    const over = chosen.slice(RUN_SKILLS_CAP);
    chosen = chosen.slice(0, RUN_SKILLS_CAP);
    dropped.push({
      name: over.map((o) => o.name).join(","),
      line: `${joinNames(over.map((o) => o.name))} ${over.length === 1 ? "is" : "are"} left out of this run: a run lists at most ${RUN_SKILLS_CAP} skills.`,
    });
  }
  return { skills: chosen, dropped, badName };
}

/**
 * A run's set from one read of the project's skills (ADR 0124 amendment "one read per run",
 * W8j-sg-skillreadwait): for a task another specialist now runs than the one it was planned for,
 * the planned specialist's set and then those of its skills on for the one that runs, from the
 * same entries; otherwise `resolveRunSkills` for the one that runs. F20: a task's list (`declared`)
 * gains every skill on now for its planned specialist that was not on when the list was named
 * (`seen`, `namedSkillsNow`), from the same read.
 */
export function resolveRunSkillsFor(
  entries: readonly SkillEntry[],
  input: {
    projectId: string | null;
    agent: string;
    /** The agent's words in a drop line ("the tester"). */
    agentLabel: string;
    /** The specialist the task was planned for, when another one now runs it; else null. */
    planned: string | null;
    /**
     * skills-agents (SK-26, SK-27): the skills the plan named for the task (`task.skills`): null
     * or absent for every skill on, [] for none, a list for those names.
     */
    declared?: readonly string[] | null;
    /**
     * F20 (`task.skills_seen`): what was on for the planned specialist when `declared` was named;
     * a skill on for it now that was not joins the list. Null or absent: the list alone.
     */
    seen?: TaskSkillsSeen | null;
  },
): RunSkillsResult {
  const ladder = input.planned !== null && input.planned !== input.agent;
  const plannedFor = ladder ? (input.planned as string) : input.agent;
  const named = namedSkillsNow(
    input.declared ?? null,
    input.seen ?? null,
    plannedFor,
    input.projectId ? skillsOnFor(entries, input.projectId, plannedFor) : [],
  );
  const declared = ladder
    ? (named ??
      resolveRunSkills(entries, {
        projectId: input.projectId,
        agent: input.planned as string,
        agentLabel: input.planned as string,
        declared: null,
      }).skills.map((s) => s.name))
    : named;
  return resolveRunSkills(entries, {
    projectId: input.projectId,
    agent: input.agent,
    agentLabel: input.agentLabel,
    declared,
    // A name the plan gave the task that is no longer on for its own specialist: switched off
    // (or Use in changed) after the plan was approved.
    ...(ladder ? {} : { dropLine: (name: string) => notOnNowLine(name, input.agentLabel) }),
  });
}

/**
 * The session token's set (ADR 0124): every usable skill switched on in this project for any
 * agent, the project manager's authority to delegate (not its own use).
 */
export function sessionSkills(entries: readonly SkillEntry[], projectId: string): SkillEntry[] {
  const byName = new Map<string, SkillEntry>();
  for (const e of entries) {
    if (e.problem !== null || e.folder === null || !e.enabled) continue;
    if (!usedInProject(e.uses, projectId)) continue;
    const held = byName.get(e.name);
    if (!held || held.origin === "fetched") byName.set(e.name, e);
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** skills-find (SK-14): a fetched row's files left out at Fetch because Windows could not hold them. */
function storedLeftOut(config: Record<string, unknown>): { path: string; why: "windows" }[] {
  const paths = Array.isArray(config.leftOut) ? config.leftOut : [];
  return paths
    .filter((p): p is string => typeof p === "string")
    .map((path) => ({ path, why: "windows" as const }));
}

/**
 * skills-agents (SK-26, SK-32): the names of the skills on now for an agent in a project, what a
 * run of it may get when its task names none; the plan's lists are kept within these.
 */
export function skillsOnFor(
  entries: readonly SkillEntry[],
  projectId: string,
  agent: string,
): string[] {
  const names = entries
    .filter(
      (e) =>
        e.problem === null &&
        e.folder !== null &&
        e.enabled &&
        isSkillName(e.name) &&
        usesCover(e.uses, projectId, agent),
    )
    .map((e) => e.name);
  return [...new Set(names)].sort((a, b) => a.localeCompare(b));
}
