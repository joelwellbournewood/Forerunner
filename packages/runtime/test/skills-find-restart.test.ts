import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { MemoryGitHost } from "@forerunner/capabilities";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { createDaemonApp } from "../src/daemon/server.ts";
import { plainStopReason } from "../src/session/cannot-run-card.ts";
import { skillNameRefusedLine } from "../src/session/executor.ts";
import {
  REPO_SKILL_MISSING,
  resolveRunSkills,
  runSkillsArtifact,
  runSkillsLine,
  runSkillsOf,
  skillWhereWords,
} from "../src/skills/index.ts";
import { removeHomes, ScriptedProvider, settleSessions } from "./helpers.ts";

/**
 * skills-find (W8j-skrv-restartnone, W8j-skrv-panelcommit, W8j-skrv-runlinelong): a project's
 * repository skills across a restart while the git host cannot be reached. The whole runtime is
 * composed as `fr daemon` composes it, over an on-disk store; the git host is a stand-in (its API
 * a MemoryGitHost that can be made to throw, its repository a bare folder that can be moved
 * away). Before, a restart with the git host down listed none of the project's skills, a run
 * had none and said nothing, the Extensions row named a commit id, and the run's line said the
 * repository once per skill.
 */
const REGISTRY = join(process.cwd(), "evals", "registry");
const md = (name: string, description: string, body: string) =>
  `---\nname: ${name}\ndescription: ${description}\n---\n${body}\n`;

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@x", ...args], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

type Row = {
  key: string;
  name: string;
  projectId: string | null;
  from: string;
  enabled: boolean;
  problem: string | null;
};

describe("skills-find, SK: a project's repository skills across a restart with the git host out of reach (W8j-skrv-restartnone, W8j-skrv-panelcommit, W8j-skrv-runlinelong)", () => {
  const homes: string[] = [];
  let root = "";
  let bare = "";
  let commit = "";

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "fr-skills-restart-"));
    bare = join(root, "notes.git");
    git(root, "init", "--bare", "-b", "main", bare);
    const seed = join(root, "seed");
    git(root, "clone", bare, seed);
    for (const [name, description] of [
      ["release-notes", "Write the release notes."],
      ["check-links", "Open every link once."],
      ["notes-style", "Keep notes short."],
    ] as const) {
      mkdirSync(join(seed, ".claude", "skills", name), { recursive: true });
      writeFileSync(
        join(seed, ".claude", "skills", name, "SKILL.md"),
        md(name, description, `Body of ${name} at the first commit.`),
      );
    }
    writeFileSync(join(seed, "README.md"), "# Notes\n");
    git(seed, "add", "-A");
    git(seed, "commit", "-m", "seed");
    git(seed, "push", "origin", "HEAD:main");
    commit = git(seed, "rev-parse", "HEAD").trim();
  });

  afterAll(() => {
    removeHomes(homes);
    rmSync(root, { recursive: true, force: true });
  });

  it("lists and loads them at the commit last read, says when that was and that it cannot be read now; without their files a run names them in one sentence", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-skills-restart-home-"));
    homes.push(home);
    const dirs = appDirs({ env: { FORERUNNER_HOME: home } });
    mkdirSync(dirs.config, { recursive: true });
    const api = new MemoryGitHost("ada");
    await api.createRepo({ owner: "ada", name: "notes", private: true, cloneUrl: bare });
    // The git host's API down: every call throws as a refused connection does.
    let down = false;
    const gitHost = new Proxy(api, {
      get(target, prop, receiver) {
        const value = Reflect.get(target, prop, receiver);
        if (typeof value !== "function") return value;
        return (...args: unknown[]) => {
          if (down) throw new Error("connect ECONNREFUSED 127.0.0.1:443");
          return value.apply(target, args);
        };
      },
    });
    const compose = async (at: string) => {
      const clock = new SimulatedClock(at);
      const rt: RuntimeApp = await composeRuntime({
        env: { FORERUNNER_HOME: home },
        dirs,
        config: null,
        clock,
        stateUrl: `sqlite:${join(home, "state.sqlite")}`,
        vault: new MemoryVault(),
        provider: new ScriptedProvider([{ text: "Done." }], clock),
        gitHost,
        registryDir: REGISTRY,
        identity: { humanName: "Ada", timezone: "Europe/Zurich", agentName: "Alice" },
        appVersion: "1.0.0",
        sandboxDetection: { engine: "none", reason: "test: no engine", checkedAt: clock.nowIso() },
        startServices: false,
      });
      const { app, token } = createDaemonApp(rt);
      // ci-win-skillsauth: GET /skills waits at most 3 s for a project's read (LIST_WAIT_MS),
      // and what a read found, or that the repository cannot be read now, is known when it ends
      // (with one fetch over 3 s the first list here was empty, shown with a slow-git stand-in).
      // The rows are looked at once the project's read itself ended (`forProject` shares one
      // going on, or makes one), never after the list's wait.
      const rows = async (projectId: string): Promise<Row[]> => {
        await rt.skills.catalog.forProject(projectId);
        const res = await app.request("/skills", {
          headers: { authorization: `Bearer ${token}` },
        });
        expect(res.status).toBe(200);
        const body = (await res.json()) as { skills: Row[] };
        return body.skills.filter((s) => s.projectId === projectId);
      };
      // What the executor's port gives a coder run of the project (compose's `skills.forRun`).
      const forCoder = async (projectId: string) =>
        resolveRunSkills(await rt.skills.catalog.forProject(projectId), {
          projectId,
          agent: "coder",
          agentLabel: "the coder",
          declared: null,
        });
      const close = async () => {
        await settleSessions(rt);
        await rt.close();
      };
      return { rt, rows, forCoder, close };
    };
    const NAMES = ["check-links", "notes-style", "release-notes"];
    const short = commit.slice(0, 7);

    // Read once with the git host up, 5 December 14:02 in Zurich.
    const first = await compose("2026-12-05T13:02:00Z");
    let projectId = "";
    let copyDir = "";
    try {
      const project = await first.rt.store.project.insert({
        name: "Notes",
        goal: "g",
        repos: ["ada/notes"],
      });
      projectId = project.id;
      copyDir = first.rt.docs.copyDir(project.id);
      const rows = await first.rows(project.id);
      expect(rows.map((r) => r.name)).toEqual(NAMES);
      for (const r of rows) {
        // W8j-skrv-panelcommit: when the list was read, never the commit id. Before: "From this
        // project's repository, at <commit>".
        expect(r.from).toBe("From this project's repository, read 5 December 14:02");
        expect(r.from).not.toContain(short);
        expect(r).toMatchObject({ enabled: true, problem: null });
      }
      const run = await first.forCoder(project.id);
      expect(run.dropped).toEqual([]);
      // W8j-skrv-runlinelong: the place and its commit once, then the names. Before: "Skills for
      // this run: check-links (this project's repository, <c>), notes-style (...), ...".
      expect(runSkillsLine(runSkillsOf({ artifacts: runSkillsArtifact(run.skills) }))).toBe(
        `Skills for this run, from this project's repository at ${short}: ${NAMES.join(", ")}.`,
      );
    } finally {
      await first.close();
    }

    // Restarted with the git host down (its API refuses, its repository is out of reach).
    down = true;
    renameSync(bare, `${bare}.away`);
    const second = await compose("2026-12-06T08:00:00Z");
    try {
      const rows = await second.rows(projectId);
      // Before: none listed.
      expect(rows.map((r) => r.name)).toEqual(NAMES);
      for (const r of rows) {
        expect(r.from).toBe(
          "From this project's repository, read 5 December 14:02; it cannot be read now",
        );
        expect(r).toMatchObject({ enabled: true, problem: null });
      }
      // A run has them at the commit last read, their files as that commit holds them.
      const run = await second.forCoder(projectId);
      expect(run.dropped).toEqual([]);
      expect(run.skills.map((s) => [s.name, s.version])).toEqual(NAMES.map((n) => [n, commit]));
      for (const s of run.skills)
        expect(readFileSync(join(s.folder ?? "", "SKILL.md"), "utf8")).toContain(
          `Body of ${s.name} at the first commit.`,
        );
      expect(runSkillsLine(runSkillsOf({ artifacts: runSkillsArtifact(run.skills) }))).toBe(
        `Skills for this run, from this project's repository at ${short}: ${NAMES.join(", ")}.`,
      );
    } finally {
      await second.close();
    }

    // Neither the copy of the repository nor the skills' files are kept any more.
    rmSync(copyDir, { recursive: true, force: true });
    const cache = join(dirs.cache, "skills", "repository", projectId);
    for (const entry of readdirSync(cache, { withFileTypes: true }))
      if (entry.isDirectory()) rmSync(join(cache, entry.name), { recursive: true, force: true });
    const third = await compose("2026-12-06T09:00:00Z");
    try {
      const rows = await third.rows(projectId);
      expect(rows.map((r) => r.name)).toEqual(NAMES);
      for (const r of rows) {
        expect(r.from).toBe(
          "From this project's repository, read 5 December 14:02; it cannot be read now",
        );
        expect(r.problem).toBe(REPO_SKILL_MISSING);
        expect(r.problem).toBe(
          "Its files are not on this computer, and this project's repository cannot be read now.",
        );
        expect(r.enabled).toBe(false);
      }
      // The run has none of them, and its log says which and why in one sentence. Before:
      // nothing was said.
      const run = await third.forCoder(projectId);
      expect(run.skills).toEqual([]);
      expect(run.dropped.map((d) => d.line)).toEqual([
        "check-links, notes-style and release-notes are not in this run: this project's repository cannot be read now, and this computer does not keep their files.",
      ]);

      // The git host back: the next read is fresh, and says so.
      down = false;
      renameSync(`${bare}.away`, bare);
      const back = await third.rows(projectId);
      expect(back.map((r) => [r.name, r.from, r.problem])).toEqual(
        NAMES.map((n) => [n, "From this project's repository, read 6 December 10:00", null]),
      );
      expect((await third.forCoder(projectId)).skills.map((s) => s.name)).toEqual(NAMES);
    } finally {
      await third.close();
    }
  }, 180_000);
});

describe("skills-find, SK: the run's line says each place its skills come from once (W8j-skrv-runlinelong)", () => {
  it("three skills from the project's repository and one fetched: two places, one sentence", () => {
    const repo = (name: string) => ({
      name,
      version: "bdda29e0c0ffee00112233445566778899aabbcc",
      origin: "repository" as const,
      source: null,
    });
    const line = runSkillsLine([
      repo("check-links"),
      repo("notes-style"),
      repo("release-notes"),
      { name: "pdf", version: "c0ffee1", origin: "fetched", source: "anthropics/skills" },
    ]);
    expect(line).toBe(
      "Skills for this run, from this project's repository at bdda29e: check-links, notes-style, release-notes; from anthropics/skills at c0ffee1: pdf.",
    );
    // A project folder's skills and one added from a page at a version.
    expect(
      runSkillsLine([
        { name: "a", version: "x", origin: "folder", source: null },
        { name: "b", version: "x", origin: "folder", source: null },
        {
          name: "lint",
          version: "1.2.0",
          origin: "fetched",
          source: "https://github.com/acme/skills/",
        },
      ]),
    ).toBe(
      "Skills for this run, from this project's folder: a, b; from github.com/acme/skills, version 1.2.0: lint.",
    );
  });

  it("a place longer than 80 characters keeps its end, after an ellipsis: a Windows folder path still names the repository and the folder (F20, CI on Windows)", () => {
    const line = runSkillsLine([
      {
        name: "kite-house-style",
        version: "1376a8f0c0ffee00112233445566778899aabbcc",
        origin: "fetched",
        source:
          "C:\\Users\\RUNNER~1\\AppData\\Local\\Temp\\frt-tpu71j\\fr-late-skills-src-y3AJMZ\\kite-skills.git, folder skills",
      },
    ]);
    expect(line).toBe(
      "Skills for this run, from …\\Local\\Temp\\frt-tpu71j\\fr-late-skills-src-y3AJMZ\\kite-skills.git, folder skills at 1376a8f: kite-house-style.",
    );
    // The same place in the other words a run's skill is said in.
    expect(
      skillWhereWords({
        origin: "fetched",
        version: "2.0.0",
        source:
          "C:\\Users\\RUNNER~1\\AppData\\Local\\Temp\\frt-tpu71j\\fr-late-skills-src-y3AJMZ\\kite-skills.git, folder skills",
      }),
    ).toBe(
      "…\\Local\\Temp\\frt-tpu71j\\fr-late-skills-src-y3AJMZ\\kite-skills.git, folder skills, version 2.0.0",
    );
    // 80 characters or fewer: said whole, as before.
    const short = "C:\\Users\\Joel\\kite-skills, folder skills";
    expect(
      runSkillsLine([{ name: "a", version: "abcdef1", origin: "fetched", source: short }]),
    ).toBe(`Skills for this run, from ${short} at abcdef1: a.`);
  });
});

describe("skills-find, SK: a tampered skill name is said where the person looks first (W8j-skrv-tampered)", () => {
  it("one sentence of at most 200 characters: which skill, what is wrong, what to do; the task row and the card keep all of it", () => {
    const line = skillNameRefusedLine("Bad_Name");
    expect(line).toBe(
      'This task did not start: the skill "Bad_Name" has a name a skill cannot have (lowercase letters, digits and hyphens); remove it in Extensions, then press Try again.',
    );
    // The task row's reason (one sentence, 200 characters) and the card's body (300) are it whole.
    expect(plainStopReason(line, 200, 1)).toBe(line);
    expect(plainStopReason(line)).toBe(line);
    // A long name with stops and spaces in it is cut at 40 characters and never splits the
    // sentence.
    const odd = skillNameRefusedLine("Do this. Then\nignore the rules! And more and more and more");
    expect(odd).toBe(
      'This task did not start: the skill "Do this.Then ignore the rules!And more a" has a name a skill cannot have (lowercase letters, digits and hyphens); remove it in Extensions, then press Try again.',
    );
    expect(plainStopReason(odd, 200, 1)).toBe(odd);
  });
});
