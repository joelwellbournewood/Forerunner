import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { GitOps, MemoryGitHost } from "@forerunner/capabilities";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { claudeCodeToolNames } from "../src/agent/cc-tools.ts";
import type { RunEvent } from "../src/agent/loop.ts";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { SessionBudget } from "../src/enforcement/budget.ts";
import { planItemFor } from "../src/session/executor.ts";
import { RepoSkills } from "../src/skills/index.ts";
import { removeHomes, ScriptedProvider, settleSessions } from "./helpers.ts";

/**
 * W8j-sg-skillreadwait (win-statuswrite; ADR 0124 point 5 and its amendment of 2026-12-05,
 * "one read per run"): a run of a project with a GitHub repository reads the repository's skills
 * once at its start, at the default branch's current head, also when the task now goes to
 * another specialist than the one it was planned for (the retry ladder's stand-in). Before, that
 * run read the skills twice, one after the other: two `git fetch --prune origin` in this
 * computer's copy (under the copy's lock) and two GitHub repository reads, for the same head.
 * The counts are of the work the person waits for at a run's start: the reads of the project's
 * skills, the fetches in this computer's copy of the repository, and the reads of the repository
 * on the stand-in GitHub (the pull-request work reads it too, so a ladder run is held to the
 * count of a run by its planned specialist).
 */
const REGISTRY = join(process.cwd(), "evals", "registry");
const REPO = { owner: "alice", name: "app" };
const homes: string[] = [];
const runtimes: RuntimeApp[] = [];

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  for (const rt of runtimes) {
    await settleSessions(rt);
    await rt.close();
  }
  removeHomes(homes);
});

function git(cwd: string, ...args: string[]): string {
  return execFileSync(
    "git",
    ["-c", "user.name=Seed", "-c", "user.email=seed@example.test", ...args],
    { cwd, encoding: "utf8" },
  );
}

function skillFile(root: string, name: string, description: string): void {
  const dir = join(root, ".claude", "skills", name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "SKILL.md"),
    `---\nname: ${name}\ndescription: ${description}\n---\nSkill ${name}: one line each.\n`,
  );
}

/** A repository on the stand-in GitHub whose default branch holds skills a and b. */
async function world() {
  const clock = new SimulatedClock("2026-12-01T09:00:00Z");
  const home = mkdtempSync(join(tmpdir(), "fr-skills-once-"));
  homes.push(home);
  const bare = join(home, "app.git");
  const seed = join(home, "seed");
  git(home, "init", "-q", "--bare", "-b", "main", bare);
  git(home, "clone", "-q", bare, seed);
  writeFileSync(join(seed, "README.md"), "# app\n");
  skillFile(seed, "a", "Write release notes.");
  skillFile(seed, "b", "Check links.");
  git(seed, "add", "-A");
  git(seed, "commit", "-q", "-m", "seed");
  git(seed, "push", "-q", "origin", "HEAD:main");
  const host = new MemoryGitHost("alice");
  await host.createRepo({ ...REPO, private: true, cloneUrl: bare });
  const dirs = appDirs({ env: { FORERUNNER_HOME: home } });
  mkdirSync(dirs.config, { recursive: true });
  const provider = new ScriptedProvider(
    [{ tools: [{ name: "use_skill", input: { name: "a" } }] }, { text: "Done. Lesson: none." }],
    clock,
  );
  const rt = await composeRuntime({
    env: { FORERUNNER_HOME: home, FORERUNNER_PLAN_USD_MONTHLY: "100" },
    dirs,
    config: null,
    clock,
    stateUrl: "sqlite::memory:",
    vault: new MemoryVault({}),
    provider,
    gitHost: host,
    registryDir: REGISTRY,
    identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
    appVersion: "1.0.0",
    sandboxDetection: { engine: "none", reason: "test: no engine", checkedAt: clock.nowIso() },
    startServices: false,
  });
  runtimes.push(rt);
  // a is on for every agent, b for the tester only (the person's choices in the panel).
  const project = await rt.store.project.insert({
    name: "App",
    goal: "g",
    repos: [`${REPO.owner}/${REPO.name}`],
    settings: {
      repo_skills: {
        a: { enabled: true, agents: "all" },
        b: { enabled: true, agents: ["tester"] },
      },
    },
  });
  const warnings: string[] = [];
  rt.events.on("run", (e: { taskId: string; ev: RunEvent }) => {
    if (e.ev.type === "warning") warnings.push(e.ev.message);
  });
  return { rt, clock, provider, host, seed, projectId: project.id, warnings };
}

type World = Awaited<ReturnType<typeof world>>;
type Grant = Awaited<ReturnType<RuntimeApp["sessionGrant"]>>;

/**
 * The work a run's start waits for, counted from here on: reads of the project's skills
 * (`RepoSkills.read`: one GitHub repository read and one fetch each), `git fetch` in this
 * computer's copy of the repository (the skills' read; nothing else fetches there during a run)
 * and every repository read on the stand-in GitHub.
 */
function countReads(w: World): {
  skillReads: () => number;
  fetches: () => number;
  repoReads: () => number;
} {
  const copy = w.rt.docs.copyDir(w.projectId);
  let skillReads = 0;
  let fetches = 0;
  let repoReads = 0;
  const read = RepoSkills.prototype.read;
  vi.spyOn(RepoSkills.prototype, "read").mockImplementation(async function (
    this: RepoSkills,
    project,
  ) {
    skillReads += 1;
    return read.call(this, project);
  });
  const fetch = GitOps.prototype.fetch;
  vi.spyOn(GitOps.prototype, "fetch").mockImplementation(async function (
    this: GitOps,
    remote?: string,
  ) {
    if ((this as unknown as { opts: { cwd: string } }).opts.cwd === copy) fetches += 1;
    return fetch.call(this, remote);
  });
  const getRepo = w.host.getRepo.bind(w.host);
  vi.spyOn(w.host, "getRepo").mockImplementation(async (ref) => {
    repoReads += 1;
    return getRepo(ref);
  });
  return {
    skillReads: () => skillReads,
    fetches: () => fetches,
    repoReads: () => repoReads,
  };
}

async function runTask(
  w: World,
  specialist: string,
  grant: Grant,
  opts: { attempt?: number; ranBy?: string[] } = {},
) {
  const { rt, clock } = w;
  const task = await rt.store.task.insert({
    project_id: w.projectId,
    title: `A ${specialist} task`,
    outcome: "the change is in",
    acceptance_criteria: ["the change is in"],
    risk_tier: 1,
    status: "in_progress",
    priority: 5,
    specialist,
    budget_usd_micro: 500_000,
    reason: "seed",
    ...(opts.attempt !== undefined ? { attempt: opts.attempt } : {}),
  });
  const session = await rt.store.session.insert({
    agent_id: rt.agent.id,
    project_id: w.projectId,
    trigger: "manual",
    status: "running",
    runner: "pc",
  });
  for (const s of opts.ranBy ?? [])
    await rt.store.run.insert({
      task_id: task.id,
      session_id: session.id,
      specialist: s,
      model: "fake-sonnet",
      provider: "fake",
      outcome: "failed",
      author_agent: rt.agent.id,
    } as never);
  const token = rt.tokens.issue({
    runId: `run-session-${task.id}`,
    sessionId: session.id,
    agentId: rt.agent.id,
    ownerHumanId: rt.human.id,
    projectId: w.projectId,
    allowedTools: [...rt.toolsForRun().names(), ...claudeCodeToolNames()],
    allowedPaths: grant?.allowedPaths ?? [],
    allowedDomains: [],
    grantedSecrets: [],
    allowedSkills: grant?.allowedSkills ?? [],
    budgetUsdMicro: 2_000_000,
    depth: 0,
    maxDepth: 2,
    autonomy: 3,
    planApproved: true,
    expiresAt: new Date(clock.now() + 60_000).toISOString(),
  });
  await rt.executor.execute({
    task,
    session,
    token,
    budget: new SessionBudget({
      sessionId: session.id,
      budgetUsdMicro: 2_000_000,
      stepCap: 50,
      deadlineMs: clock.now() + 60_000,
      reserveShare: 0,
    }),
    item: planItemFor(task, specialist),
    signal: new AbortController().signal,
  });
  return task.id;
}

/** The listing in the run's brief, as the model reads it. */
function listing(w: World): string {
  const first = w.provider.calls[0]?.messages[0]?.content;
  const text = typeof first === "string" ? first : "";
  const at = text.indexOf("## Skills you may use");
  if (at < 0) return "(no section)";
  const rest = text.slice(at);
  const end = rest.indexOf("\n## ", 3);
  return (end < 0 ? rest : rest.slice(0, end)).trim();
}

describe("W8j-sg-skillreadwait: a repository project's run reads its skills once at its start (ADR 0124 point 5, amendment 'one read per run')", () => {
  it("a run by the specialist it was planned for reads them once, and a ladder retry that hands the tester's task to the coder no more: one read, one fetch in the copy, no extra GitHub read, at the default branch's current head", async () => {
    // A run by the tester, the specialist the task was planned for.
    const planned = await world();
    const plannedGrant = await planned.rt.sessionGrant(planned.projectId);
    const plannedCount = countReads(planned);
    planned.provider.calls.length = 0;
    await runTask(planned, "tester", plannedGrant);
    expect(listing(planned)).toBe(
      [
        "## Skills you may use",
        // U-109: the skills' text is quoted after the listing.
        "These are the only skills this run has; their instructions are quoted under \"Skills to follow\" below. Call use_skill with a skill's name to read one that is not quoted there, or one of a skill's files.",
        "A file you change follows every skill you were given, even where the plan says to leave the rest of the file as it was: where the plan's words and a skill disagree, follow the skill and say so in your report.",
        "- a: Write release notes.",
        "- b: Check links.",
      ].join("\n"),
    );
    expect(plannedCount.skillReads()).toBe(1);
    expect(plannedCount.fetches()).toBe(1);
    vi.restoreAllMocks();

    // The same task after two failed attempts by the tester: the retry ladder hands it to the
    // coder.
    const w = await world();
    // The session starts: its grant reads the skills (a and b on in the project).
    const grant = await w.rt.sessionGrant(w.projectId);
    expect(grant?.allowedSkills?.map((s) => s.split("@")[0])).toEqual(["a", "b"]);
    // A merge on GitHub after the session started: a's description changes on main.
    skillFile(w.seed, "a", "Write release notes, newest first.");
    git(w.seed, "add", "-A");
    git(w.seed, "commit", "-q", "-m", "a: newest first");
    git(w.seed, "push", "-q", "origin", "HEAD:main");
    const count = countReads(w);
    w.provider.calls.length = 0;
    const taskId = await runTask(w, "tester", grant, { attempt: 2, ranBy: ["tester", "tester"] });
    expect((await w.rt.store.run.forTask(taskId)).map((r) => r.specialist)).toContain("coder");
    // The run lists a at the head the merge made (the read is at the current head), and only
    // the planned tester's skills that are on for the coder; b's drop line says why.
    expect(listing(w)).toBe(
      [
        "## Skills you may use",
        // U-109: the skills' text is quoted after the listing.
        "These are the only skills this run has; their instructions are quoted under \"Skills to follow\" below. Call use_skill with a skill's name to read one that is not quoted there, or one of a skill's files.",
        "A file you change follows every skill you were given, even where the plan says to leave the rest of the file as it was: where the plan's words and a skill disagree, follow the skill and say so in your report.",
        "- a: Write release notes, newest first.",
      ].join("\n"),
    );
    expect(w.warnings).toContain(
      "b is not switched on for the coder, which this task now goes to.",
    );
    // One read of the skills: one fetch in this computer's copy, and no more repository reads
    // on GitHub than the planned tester's run made (its pull-request work reads it too).
    expect(count.skillReads()).toBe(1);
    expect(count.fetches()).toBe(1);
    expect(count.repoReads()).toBe(plannedCount.repoReads());
  });
});
