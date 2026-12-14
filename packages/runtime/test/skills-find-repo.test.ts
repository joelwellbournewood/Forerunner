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
import {
  type CatalogProject,
  REPO_READ_CLOSING,
  RepoSkills,
  SkillCatalog,
} from "../src/skills/index.ts";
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
      // ci-win-skillsauth (CI job 151631306331, Windows): a list waits at most the app's 3 s
      // (LIST_WAIT_MS) and its reads go on after it. On the runner alpha's read at the new head
      // outlasted the list, which then showed what alpha's last read had found ("expected
      // ['alpha-notes'] to deeply equal ['alpha-more', 'alpha-notes']"): right for the person,
      // wrong for the case. The case waits for the reads themselves (`catalog.forProject` shares
      // a read still going on and makes a new one otherwise), never for the list's wait, and
      // waits for them before the merge on the host, so the reads after it are new ones.
      const readsEnded = (...ids: string[]) =>
        Promise.all(ids.map((id) => rt.skills.catalog.forProject(id)));
      const namesOf = (
        view: { entries: { projectId: string | null; name: string }[] },
        id: string,
      ) => view.entries.filter((e) => e.projectId === id).map((e) => e.name);
      try {
        // Beta is read first, so it is the first project on "main" this install knows.
        const beta = await rt.store.project.insert({
          name: "Beta",
          goal: "g",
          repos: ["ada/beta"],
        });
        // The list names beta's skills, or says they are still being read: never none.
        const first = await rt.skills.catalog.all();
        expect(namesOf(first, beta.id)).toEqual(
          first.reading.includes(beta.id) ? [] : ["beta-notes"],
        );
        await readsEnded(beta.id);
        expect(namesOf(await rt.skills.catalog.all(), beta.id)).toEqual(["beta-notes"]);
        const alpha = await rt.store.project.insert({
          name: "Alpha",
          goal: "g",
          repos: ["ada/alpha"],
        });
        const second = await rt.skills.catalog.all();
        expect(namesOf(second, alpha.id)).toEqual(
          second.reading.includes(alpha.id) ? [] : ["alpha-notes"],
        );
        await readsEnded(alpha.id, beta.id);
        // Merged into alpha's main on the host: alpha's next read fetches it.
        await host.seedCommit(
          "ada/alpha",
          { ".claude/skills/alpha-more/SKILL.md": md("alpha-more", "More notes.") },
          "alpha-more",
        );
        const before = host.requests().length;
        // Right after the merge the list shows alpha's new head, or, while that read goes on,
        // what alpha's last read found; never that it has none, never "still being read".
        const again = await rt.skills.catalog.all();
        expect(again.reading).toEqual([]);
        expect(namesOf(again, alpha.id)).toContain("alpha-notes");
        // Once that read ended, the next look lists the skill merged there.
        await readsEnded(alpha.id, beta.id);
        expect(namesOf(await rt.skills.catalog.all(), alpha.id)).toEqual([
          "alpha-more",
          "alpha-notes",
        ]);
        await readsEnded(alpha.id, beta.id);
        // Every git request of those reads carried the token's login (its own credential), and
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

  /**
   * ci-win-skillsauth (CI job 151631306331, never cut: what is left after Quit): the case above
   * then failed its afterAll with "could not remove 1 test home(s)" (EBUSY on the project's copy
   * under the home) after rt.close() had returned: the read the list stopped waiting for was
   * still running git in the copy. The runtime's close neither waited for a skills read going
   * on nor kept one from starting, so on Quit a read went on writing in the app's folder after
   * the daemon said it had closed. Now close() waits for the reads going on, as it waits for
   * the copy's refreshes, and starts none. The read is held on the git host's answer for its
   * repository (its first step), released by the case.
   */
  it.skipIf(!backend)(
    "Quit while a project's skills are read: close() ends only after the read, which keeps what it read",
    async () => {
      const home = mkdtempSync(join(tmpdir(), "fr-skills-close-home-"));
      homes.push(home);
      const clock = new SimulatedClock("2026-12-05T09:00:00Z");
      const dirs = appDirs({ env: { FORERUNNER_HOME: home } });
      mkdirSync(dirs.config, { recursive: true });
      const api = new MemoryGitHost("ada");
      await api.createRepo({
        owner: "ada",
        name: "beta",
        private: true,
        cloneUrl: host.repo("ada/beta")?.cloneUrl ?? "",
      });
      let reached: () => void = () => undefined;
      const atHost = new Promise<void>((resolve) => {
        reached = resolve;
      });
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const getRepo = api.getRepo.bind(api);
      api.getRepo = async (ref) => {
        reached();
        await gate;
        return getRepo(ref);
      };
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
      let closing: Promise<void> | null = null;
      try {
        const beta = await rt.store.project.insert({
          name: "Beta",
          goal: "g",
          repos: ["ada/beta"],
        });
        const order: string[] = [];
        const reading = rt.skills.catalog.forProject(beta.id).then((entries) => {
          order.push("read ended");
          return entries;
        });
        reading.catch(() => undefined);
        await atHost;
        closing = settleSessions(rt)
          .then(() => rt.close())
          .then(() => {
            order.push("closed");
          });
        // Watched for 1 s while the read is held: close() cannot end before the read does, so
        // the length decides only how surely a close that does not wait is caught.
        await Promise.race([closing, new Promise((resolve) => setTimeout(resolve, 1_000))]);
        expect(order, "close() ended while a skills read was going on").toEqual([]);
        release();
        await closing;
        expect(order).toEqual(["read ended", "closed"]);
        // The read ended with what it read: the runtime was still open for it.
        expect((await reading).filter((e) => e.projectId === beta.id).map((e) => e.name)).toEqual([
          "beta-notes",
        ]);
      } finally {
        release();
        if (closing) await closing.catch(() => undefined);
        else {
          await settleSessions(rt);
          await rt.close();
        }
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

  /**
   * sk-carried-rest (W8j-wf-firstfail, never cut: a false sentence the person reads): a project
   * whose FIRST read of its repository fails, with nothing kept from an earlier read, got an
   * empty view: the list said nothing of it, and the panel said "No skills yet" when no other
   * skill was there. Now the list names it in `unreadable` with why, in the words Find skills
   * uses for a source that cannot be read now; a later read that works lists its skills and the
   * project leaves `unreadable`.
   */
  function failingWorld(failure: {
    gone?: Error | null;
    noCopy?: boolean;
    refused?: Error | null;
  }) {
    const root = mkdtempSync(join(tmpdir(), "fr-skills-firstfail-"));
    roots.push(root);
    const repos = {
      gone: repoWithCopy(root, "gone"),
      nocopy: repoWithCopy(root, "nocopy"),
      refused: repoWithCopy(root, "refused"),
    };
    // A copy that cannot be made: a folder with no repository in it.
    const bareFolder = join(root, "not-a-copy");
    mkdirSync(bareFolder, { recursive: true });
    // A copy made, whose first fetch is refused: no default branch in it yet.
    const empty = join(root, "copy-refused-empty");
    git(root, "init", "-b", "main", empty);
    git(empty, "remote", "add", "origin", repos.refused.bare);
    const state = { ...failure };
    const dirOf = (id: string): string =>
      id === "gone"
        ? repos.gone.copy
        : id === "nocopy"
          ? state.noCopy
            ? bareFolder
            : repos.nocopy.copy
          : state.refused
            ? empty
            : repos.refused.copy;
    const repo = new RepoSkills({
      cacheRoot: join(root, "cache"),
      ports: {
        copy: async (p) => {
          if (p.id === "gone" && state.gone) throw state.gone;
          return {
            dir: dirOf(p.id),
            base: "main",
            clone: repos[p.id as keyof typeof repos].bare,
          };
        },
        fetch: async (dir) => {
          if (dir === empty && state.refused) throw state.refused;
          git(dir, "fetch", "origin");
        },
        withCopy: (id, fn) => fn(dirOf(id)),
      },
    });
    const projects: CatalogProject[] = [
      { id: "gone", name: "Gone", repos: ["o/gone"], settings: {} },
      { id: "nocopy", name: "No copy", repos: ["o/nocopy"], settings: {} },
      { id: "refused", name: "Refused", repos: ["o/refused"], settings: {} },
    ];
    const catalog = new SkillCatalog({
      repo,
      project: async (id) => projects.find((p) => p.id === id) ?? null,
      projects: async () => projects,
      fetchedRows: async () => [],
      listWaitMs: 300,
    });
    return { root, repos, repo, catalog, projects, state };
  }

  it("a project whose first read fails, with nothing kept, is listed as cannot be read now with why, never as having no skills, and its skills show once a read works (W8j-wf-firstfail)", async () => {
    const w = failingWorld({
      gone: new Error(
        "GitHub API unreachable at https://api.github.com: getaddrinfo ENOTFOUND api.github.com",
      ),
      noCopy: true,
      refused: new Error(
        "fatal: Authentication failed for 'https://github.com/o/refused.git/' (exit 128)",
      ),
    });
    // Each read fails at once; the case waits for the reads themselves before it looks (on a
    // slow computer the list's 300 ms could end first), never on a timer.
    await Promise.all(w.projects.map((p) => w.repo.read(p)));
    const first = await w.catalog.all();
    expect(first.entries).toEqual([]);
    expect(first.reading).toEqual([]);
    expect(first.unreadable).toEqual([
      { projectId: "gone", problem: "it could not be reached" },
      { projectId: "nocopy", problem: "this computer could not make a copy of it" },
      { projectId: "refused", problem: "it needs a sign-in this computer does not have" },
    ]);
    // The next look reads again: still failing, still said, with why.
    expect((await w.catalog.all()).unreadable.map((u) => u.projectId)).toEqual([
      "gone",
      "nocopy",
      "refused",
    ]);
    // The repositories can be read again: the next look lists their skills, and none of them is
    // said to be unreadable any more. ci-win-skillsmemo: a list's reads may go on after its
    // 300 ms (on a slow computer the refused copy's one git start did), so the case waits for
    // them before the change: the reads it waits for next are made after it, never shared with
    // a read that started while the repositories could not be read.
    await Promise.all(w.projects.map((p) => w.repo.read(p)));
    w.state.gone = null;
    w.state.noCopy = false;
    w.state.refused = null;
    await Promise.all(w.projects.map((p) => w.repo.read(p)));
    const later = await w.catalog.all();
    expect(later.unreadable).toEqual([]);
    expect(later.reading).toEqual([]);
    expect(later.entries.map((e) => `${e.projectId}:${e.name}:${e.unreachable}`)).toEqual([
      "gone:gone-notes:false",
      "nocopy:nocopy-notes:false",
      "refused:refused-notes:false",
    ]);
  }, 30_000);

  it("a project whose first read outlasts the wait and then fails is said to be still being read, then that it cannot be read now with why, never as having no skills (W8j-wf-firstfail)", async () => {
    const w = failingWorld({});
    let release: () => void = () => undefined;
    let gate: Promise<void> | null = new Promise<void>((resolve) => {
      release = resolve;
    });
    let fail: Error | null = new Error(
      "GitHub API unreachable at https://api.github.com: connect ECONNREFUSED 140.82.121.6:443",
    );
    const told: string[] = [];
    const repo = new RepoSkills({
      cacheRoot: join(w.root, "cache-slow-fail"),
      ports: {
        copy: async () => {
          if (gate) await gate;
          if (fail) throw fail;
          return { dir: w.repos.gone.copy, base: "main", clone: w.repos.gone.bare };
        },
        fetch: async (dir) => {
          git(dir, "fetch", "origin");
        },
        withCopy: (_id, fn) => fn(w.repos.gone.copy),
      },
    });
    const gone = w.projects.filter((p) => p.id === "gone");
    const catalog = new SkillCatalog({
      repo,
      project: async (id) => gone.find((p) => p.id === id) ?? null,
      projects: async () => gone,
      fetchedRows: async () => [],
      listWaitMs: 300,
      readDone: (p) => told.push(p.id),
    });
    const first = await catalog.all();
    expect(first.reading).toEqual(["gone"]);
    expect(first.unreadable).toEqual([]);
    expect(first.entries).toEqual([]);
    // The read ends in failure: the list is told, and the next look says the project's skills
    // cannot be read now and why; it is no longer said to be still being read.
    gate = null;
    release();
    await repo.read(gone[0] as CatalogProject);
    expect(told).toEqual(["gone"]);
    const next = await catalog.all();
    expect(next.reading).toEqual([]);
    expect(next.unreadable).toEqual([{ projectId: "gone", problem: "it could not be reached" }]);
    expect(next.entries).toEqual([]);
    // A later read that is slow again: the list says what the last read found (it cannot be
    // read now), not that it is still being read, and is not told again.
    await repo.read(gone[0] as CatalogProject);
    gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const slowAgain = await catalog.all();
    expect(slowAgain.reading).toEqual([]);
    expect(slowAgain.unreadable).toEqual([
      { projectId: "gone", problem: "it could not be reached" },
    ]);
    // That read works: the next look lists its skills and the sentence goes.
    fail = null;
    gate = null;
    release();
    await repo.read(gone[0] as CatalogProject);
    expect(told).toEqual(["gone"]);
    const works = await catalog.all();
    expect(works.unreadable).toEqual([]);
    expect(works.reading).toEqual([]);
    expect(works.entries.map((e) => `${e.projectId}:${e.name}`)).toEqual(["gone:gone-notes"]);
  }, 30_000);

  it("two lists asked at once read each project once", async () => {
    const w = world();
    await Promise.all([w.catalog.all(), w.catalog.all(), w.catalog.all()]);
    expect(w.fetches.filter((d) => d === w.repos.fast.copy)).toHaveLength(1);
    expect(w.fetches.filter((d) => d === w.repos.slow.copy)).toHaveLength(1);
  }, 30_000);

  it("keeps one view per project, and none for a project that is gone", async () => {
    // ci-win-skillsmemo: a list waits at most 300 ms and its reads go on after it; a view is
    // kept only when a read has its head's files. On the Windows runner both reads outlasted
    // both lists (memoSize() was 0, and the second list shared the first one's reads, so the
    // new head was never read). The case waits for the reads themselves, as the hang case's
    // setup does: a read still going on is shared, one done is made again.
    const w = world();
    await w.catalog.all();
    await Promise.all(w.projects.map((p) => w.repo.read(p)));
    put(w.repos.fast.seed, ".claude/skills/more/SKILL.md", md("more", "More."));
    git(w.repos.fast.seed, "add", "-A");
    git(w.repos.fast.seed, "commit", "-m", "more");
    git(w.repos.fast.seed, "push", "origin", "HEAD:main");
    await w.catalog.all();
    await Promise.all(w.projects.map((p) => w.repo.read(p)));
    // The fast project was read at its new head: still one view for it, not one per head.
    expect(w.repo.last("fast")?.skills.map((s) => s.name)).toEqual(["fast-notes", "more"]);
    expect(w.repo.memoSize()).toBe(2);
    w.projects.splice(
      w.projects.findIndex((p) => p.id === "slow"),
      1,
    );
    await w.catalog.all();
    expect(w.repo.memoSize()).toBe(1);
    expect(w.repo.last("slow")).toBeNull();
  }, 30_000);

  it("once closing (Quit), a read runs no git: the last read stands, and a project never read says why, never that it has none (ci-win-skillsauth)", async () => {
    // ci-win-skillsauth: the runtime's close waits for the reads going on (the case "Quit while
    // a project's skills are read" above); a read asked after it must not start git in a copy
    // the closing app is about to leave.
    const w = world();
    const fast = w.projects.find((p) => p.id === "fast");
    const slow = w.projects.find((p) => p.id === "slow");
    if (!fast || !slow) throw new Error("world without its projects");
    await w.repo.read(fast);
    expect(w.fetches).toHaveLength(1);
    await w.repo.close();
    const again = await w.repo.read(fast);
    const never = await w.repo.read(slow);
    expect(w.fetches, "a read after close fetched").toHaveLength(1);
    expect(again.skills.map((s) => s.name)).toEqual(["fast-notes"]);
    expect(never.skills).toEqual([]);
    expect(never.cannotRead).toBe(REPO_READ_CLOSING);
    expect(w.repo.last("slow")).toBeNull();
  }, 30_000);
});
