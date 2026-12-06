import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { MemoryGitHost } from "@forerunner/capabilities";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import { FakeGitHost, type IssuedToken, locateHttpBackend } from "@forerunner/testenv";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { SECRET_NAMES } from "../src/setup/wizard.ts";
import { type CatalogProject, RepoSkills, SkillCatalog } from "../src/skills/index.ts";
import { removeHomes, ScriptedProvider, settleSessions } from "./helpers.ts";

/**
 * skills-find (W8j-skrv-repoauth, never cut; skills-run review NB8): a project's repository
 * skills are fetched with that project's own credential, never another project's. Before, the
 * fetch took the clone URL of the first project whose default branch had the same name, so a
 * project whose repository lives under another address got a credential scoped to the other
 * project's (git then sent none): its private repository answered 401 and a skill merged there
 * never showed, without a word. Two projects on "main", one repository under each of two
 * addresses of the stand-in git host; the stand-in records the credential of every git request.
 */
const REGISTRY = join(process.cwd(), "evals", "registry");
const backend = await locateHttpBackend();
const md = (name: string, description: string) =>
  `---\nname: ${name}\ndescription: ${description}\n---\nUse ${name}.\n`;

describe("skills-find, SK: each project's repository skills are read with its own credential (W8j-skrv-repoauth)", () => {
  const homes: string[] = [];
  let root = "";
  let host: FakeGitHost;
  let token: IssuedToken;

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), "fr-skills-auth-"));
    host = await FakeGitHost.start({ rootDir: join(root, "host") });
    host.createUser({ login: "ada", name: "Ada", email: "ada@example.test" });
    token = host.createToken({ owner: "ada", kind: "classic", scopes: ["repo"] });
    for (const name of ["alpha", "beta"])
      await host.createRepo({
        owner: "ada",
        name,
        private: true,
        initialFiles: { [`.claude/skills/${name}-notes/SKILL.md`]: md(`${name}-notes`, "Notes.") },
      });
  }, 60_000);

  afterAll(async () => {
    await host?.stop();
    removeHomes(homes);
    rmSync(root, { recursive: true, force: true });
  });

  it.skipIf(!backend)(
    "a project read after another on 'main' fetches with its own repository's credential and sees the skill merged there",
    async () => {
      const home = mkdtempSync(join(tmpdir(), "fr-skills-auth-home-"));
      homes.push(home);
      const clock = new SimulatedClock("2026-12-05T09:00:00Z");
      const dirs = appDirs({ env: { FORERUNNER_HOME: home } });
      mkdirSync(dirs.config, { recursive: true });
      // The git host's API (one login, one token) names beta's clone address under another
      // origin of the same stand-in (localhost), alpha's under 127.0.0.1.
      const api = new MemoryGitHost("ada");
      const alphaClone = host.repo("ada/alpha")?.cloneUrl ?? "";
      const betaClone = (host.repo("ada/beta")?.cloneUrl ?? "").replace("127.0.0.1", "localhost");
      await api.createRepo({ owner: "ada", name: "alpha", private: true, cloneUrl: alphaClone });
      await api.createRepo({ owner: "ada", name: "beta", private: true, cloneUrl: betaClone });
      const rt: RuntimeApp = await composeRuntime({
        env: { FORERUNNER_HOME: home },
        dirs,
        config: null,
        clock,
        stateUrl: "sqlite::memory:",
        vault: new MemoryVault({ [SECRET_NAMES.github]: token.token }),
        provider: new ScriptedProvider([{ text: "Done." }], clock),
        gitHost: api,
        registryDir: REGISTRY,
        identity: { humanName: "Ada", timezone: "Europe/Zurich", agentName: "Alice" },
        appVersion: "1.0.0",
        sandboxDetection: { engine: "none", reason: "test: no engine", checkedAt: clock.nowIso() },
        startServices: false,
      });
      try {
        // Beta is read first, so it is the first project on "main" this install knows.
        const beta = await rt.store.project.insert({
          name: "Beta",
          goal: "g",
          repos: ["ada/beta"],
        });
        const first = await rt.skills.catalog.all();
        expect(first.entries.filter((e) => e.projectId === beta.id).map((e) => e.name)).toEqual([
          "beta-notes",
        ]);
        const alpha = await rt.store.project.insert({
          name: "Alpha",
          goal: "g",
          repos: ["ada/alpha"],
        });
        await rt.skills.catalog.all();
        // Merged into alpha's main on the host: alpha's next read fetches it.
        await host.seedCommit(
          "ada/alpha",
          { ".claude/skills/alpha-more/SKILL.md": md("alpha-more", "More notes.") },
          "alpha-more",
        );
        const before = host.requests().length;
        const again = await rt.skills.catalog.all();
        expect(again.entries.filter((e) => e.projectId === alpha.id).map((e) => e.name)).toEqual([
          "alpha-more",
          "alpha-notes",
        ]);
        // Every git request of that read carried the token's login (its own credential), and
        // none was refused for want of one.
        const git = host.requests().slice(before);
        const alphaReqs = git.filter((r) => r.path.startsWith("/ada/alpha.git/"));
        const betaReqs = git.filter((r) => r.path.startsWith("/ada/beta.git/"));
        expect(alphaReqs.length, "alpha was fetched").toBeGreaterThan(0);
        expect(betaReqs.length, "beta was fetched").toBeGreaterThan(0);
        for (const r of [...alphaReqs, ...betaReqs]) {
          expect(r.auth?.login, `${r.method} ${r.path} ${r.status}`).toBe("ada");
          expect(r.status, `${r.method} ${r.path}`).toBeLessThan(400);
        }
      } finally {
        await settleSessions(rt);
        await rt.close();
      }
    },
    120_000,
  );
});

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@x", ...args], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function put(dir: string, path: string, text: string): void {
  const file = join(dir, ...path.split("/"));
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, text);
}

/** A bare repository with one skill on main, and a copy of it as the project's copy. */
function repoWithCopy(root: string, name: string): { bare: string; copy: string; seed: string } {
  const bare = join(root, `${name}.git`);
  git(root, "init", "--bare", "-b", "main", bare);
  const seed = join(root, `seed-${name}`);
  git(root, "clone", bare, seed);
  put(seed, `.claude/skills/${name}-notes/SKILL.md`, md(`${name}-notes`, "Notes."));
  git(seed, "add", "-A");
  git(seed, "commit", "-m", "seed");
  git(seed, "push", "origin", "HEAD:main");
  const copy = join(root, `copy-${name}`);
  git(root, "clone", bare, copy);
  return { bare, copy, seed };
}

describe("skills-find, SK: the skills list is never held up by one slow project, and keeps one entry per project (W8j-skrv-repoauth)", () => {
  const roots: string[] = [];
  afterAll(() => {
    for (const r of roots) rmSync(r, { recursive: true, force: true });
  });

  function world() {
    const root = mkdtempSync(join(tmpdir(), "fr-skills-slow-"));
    roots.push(root);
    const repos = { fast: repoWithCopy(root, "fast"), slow: repoWithCopy(root, "slow") };
    const fetches: string[] = [];
    const repo = new RepoSkills({
      cacheRoot: join(root, "cache"),
      ports: {
        copy: async (p) => ({
          dir: repos[p.id as "fast" | "slow"].copy,
          base: "main",
          clone: repos[p.id as "fast" | "slow"].bare,
        }),
        fetch: async (dir) => {
          fetches.push(dir);
          git(dir, "fetch", "origin");
        },
        withCopy: (_id, fn) => fn(_id === "fast" ? repos.fast.copy : repos.slow.copy),
      },
    });
    const projects: CatalogProject[] = [
      { id: "slow", name: "Slow", repos: ["o/slow"], settings: {} },
      { id: "fast", name: "Fast", repos: ["o/fast"], settings: {} },
    ];
    const catalog = new SkillCatalog({
      repo,
      project: async (id) => projects.find((p) => p.id === id) ?? null,
      projects: async () => projects,
      fetchedRows: async () => [],
      listWaitMs: 300,
    });
    return { root, repos, repo, catalog, projects, fetches };
  }

  it("a project whose read hangs shows its last list and the others are listed within the wait", async () => {
    const w = world();
    // First read: both lists are read, and kept on disk. W8j-win-skfindred: the list waits at
    // most 300 ms and its reads go on after it (on Windows even the fast one took longer), so
    // the setup waits for the reads themselves: a read still going on is shared, one done is
    // made again; either way both lists are on disk before the next start.
    await w.catalog.all();
    await Promise.all(w.projects.map((p) => w.repo.read(p)));
    // The next start: the slow project's fetch never answers.
    const slowCopy = w.repos.slow.copy;
    const fetched: string[] = [];
    const catalog = new SkillCatalog({
      repo: new RepoSkills({
        cacheRoot: join(w.root, "cache"),
        ports: {
          copy: async (p) => ({
            dir: w.repos[p.id as "fast" | "slow"].copy,
            base: "main",
            clone: w.repos[p.id as "fast" | "slow"].bare,
          }),
          fetch: async (dir) => {
            fetched.push(dir);
            if (dir === slowCopy) await new Promise(() => {});
            git(dir, "fetch", "origin");
          },
          withCopy: (id, fn) => fn(id === "fast" ? w.repos.fast.copy : slowCopy),
        },
      }),
      project: async (id) => w.projects.find((p) => p.id === id) ?? null,
      projects: async () => w.projects,
      fetchedRows: async () => [],
      listWaitMs: 300,
    });
    const started = Date.now();
    const view = await catalog.all();
    const waited = Date.now() - started;
    expect(fetched).toContain(slowCopy);
    expect(waited, "the list waited for the hung project").toBeLessThan(5_000);
    expect(view.entries.map((e) => `${e.projectId}:${e.name}`).sort()).toEqual([
      "fast:fast-notes",
      "slow:slow-notes",
    ]);
    // W8j-win-skfindred: the hung project is still being read: said so, and its kept list is
    // not said to be out of reach (only the read's end could know that). (The fast project's
    // read may outlast 300 ms on a slow computer too: then it is listed as being read as well.)
    expect(view.reading).toContain("slow");
    expect(view.entries.find((e) => e.projectId === "slow")?.unreachable).toBe(false);
  }, 30_000);

  it("a project whose first read outlasts the wait is listed as still being read, never as having no skills, and the list is told when the read ends", async () => {
    // W8j-win-skfindred: before, the list said nothing of such a project (the panel said "No
    // skills yet" when nothing else was there) and nothing told the panel to look again.
    const w = world();
    let release: () => void = () => undefined;
    let gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const told: string[] = [];
    const repo = new RepoSkills({
      cacheRoot: join(w.root, "cache-first"),
      ports: {
        copy: async (p) => ({
          dir: w.repos[p.id as "fast" | "slow"].copy,
          base: "main",
          clone: w.repos[p.id as "fast" | "slow"].bare,
        }),
        fetch: async (dir) => {
          if (dir === w.repos.slow.copy) await gate;
          git(dir, "fetch", "origin");
        },
        withCopy: (id, fn) => fn(id === "fast" ? w.repos.fast.copy : w.repos.slow.copy),
      },
    });
    // Only the slow project, whose first read waits for the gate: late on every computer.
    const slow = w.projects.filter((p) => p.id === "slow");
    const catalog = new SkillCatalog({
      repo,
      project: async (id) => slow.find((p) => p.id === id) ?? null,
      projects: async () => slow,
      fetchedRows: async () => [],
      listWaitMs: 300,
      readDone: (p) => told.push(p.id),
    });
    const first = await catalog.all();
    expect(first.reading).toEqual(["slow"]);
    expect(first.entries).toEqual([]);
    // A second look while the read goes on says the same; the end is told once, not twice.
    expect((await catalog.all()).reading).toEqual(["slow"]);
    expect(told).toEqual([]);
    release();
    await repo.read(slow[0] as CatalogProject);
    expect(told).toEqual(["slow"]);
    // The next look shows its skills (read again now, or, while that read goes on, the list
    // the first read kept).
    const next = await catalog.all();
    expect(next.entries.map((e) => `${e.projectId}:${e.name}`)).toEqual(["slow:slow-notes"]);
    // Its read ended once: a later slow read shows that list, is not said to be still being
    // read, and its end is not told again (a repository that is always slow never makes the
    // panel look again and again).
    await repo.read(slow[0] as CatalogProject);
    gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const later = await catalog.all();
    expect(later.reading).toEqual([]);
    expect(later.entries.map((e) => `${e.projectId}:${e.name}:${e.unreachable}`)).toEqual([
      "slow:slow-notes:false",
    ]);
    release();
    await repo.read(slow[0] as CatalogProject);
    expect(told).toEqual(["slow"]);
  }, 30_000);

  it("two lists asked at once read each project once", async () => {
    const w = world();
    await Promise.all([w.catalog.all(), w.catalog.all(), w.catalog.all()]);
    expect(w.fetches.filter((d) => d === w.repos.fast.copy)).toHaveLength(1);
    expect(w.fetches.filter((d) => d === w.repos.slow.copy)).toHaveLength(1);
  }, 30_000);

  it("keeps one view per project, and none for a project that is gone", async () => {
    const w = world();
    await w.catalog.all();
    put(w.repos.fast.seed, ".claude/skills/more/SKILL.md", md("more", "More."));
    git(w.repos.fast.seed, "add", "-A");
    git(w.repos.fast.seed, "commit", "-m", "more");
    git(w.repos.fast.seed, "push", "origin", "HEAD:main");
    await w.catalog.all();
    expect(w.repo.memoSize()).toBe(2);
    w.projects.splice(
      w.projects.findIndex((p) => p.id === "slow"),
      1,
    );
    await w.catalog.all();
    expect(w.repo.memoSize()).toBe(1);
    expect(w.repo.last("slow")).toBeNull();
  }, 30_000);
});
