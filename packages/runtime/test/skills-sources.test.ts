import { execFileSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import { gitForWindowsRefuses } from "@forerunner/testenv";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { createDaemonApp } from "../src/daemon/server.ts";
import { RepoSkills, resolveRunSkills, SourceReader } from "../src/skills/index.ts";
import {
  readSkill,
  type SkillReadResult,
  secretLeftOutLine,
  windowsUnsafePaths,
} from "../src/skills/skill.ts";
import { removeHomes, ScriptedProvider, settleSessions } from "./helpers.ts";

/**
 * skills-find (SK-16, SK-17, SK-18 never cut, SK-19 never cut, SK-21; ADR 0124 amendment
 * 2026-12-05): the person's trusted skill sources, the reader on the daemon's git, the search
 * over every source's index, and Fetch with one press, through the daemon's own routes on a
 * composed runtime. The source is a repository on this computer (a bare repository holding
 * skills/pdf and skills/docx); the scripted provider records every model request, and none is
 * made while sources are read, searched or fetched from.
 */
const REGISTRY = join(process.cwd(), "evals", "registry");
const md = (name: string, description: string, license?: string) =>
  `---\nname: ${name}\ndescription: ${description}\n${license ? `license: ${license}\n` : ""}---\nUse ${name}.\n`;

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@x", ...args], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function write(root: string, files: Record<string, string>): void {
  for (const [rel, text] of Object.entries(files)) {
    const abs = join(root, ...rel.split("/"));
    mkdirSync(join(abs, ".."), { recursive: true });
    writeFileSync(abs, text);
  }
}

/** A bare repository at `bare` whose main holds `files`; returns the work tree to commit more. */
function makeSource(root: string, name: string, files: Record<string, string>) {
  const work = join(root, `${name}-work`);
  const bare = join(root, `${name}.git`);
  mkdirSync(work, { recursive: true });
  git(work, "init", "-q", "-b", "main");
  write(work, files);
  git(work, "add", "-A");
  git(work, "commit", "-q", "-m", "skills");
  git(root, "clone", "-q", "--bare", work, bare);
  git(work, "remote", "add", "origin", bare);
  return {
    bare,
    work,
    commit(more: Record<string, string>, message: string): string {
      write(work, more);
      git(work, "add", "-A");
      git(work, "commit", "-q", "-m", message);
      git(work, "push", "-q", "origin", "main");
      return git(work, "rev-parse", "HEAD");
    },
    head: () => git(bare, "rev-parse", "HEAD"),
  };
}

type Json = Record<string, unknown>;

async function compose(home: string, clock: SimulatedClock, provider: ScriptedProvider) {
  const dirs = appDirs({ env: { FORERUNNER_HOME: home } });
  mkdirSync(dirs.config, { recursive: true });
  const rt: RuntimeApp = await composeRuntime({
    env: { FORERUNNER_HOME: home },
    dirs,
    config: null,
    clock,
    stateUrl: `sqlite:${join(home, "state.sqlite")}`,
    vault: new MemoryVault({}),
    provider,
    registryDir: REGISTRY,
    // No GitHub here: the default source (anthropics/skills) resolves under a closed port.
    data: { gitRemoteBase: "http://127.0.0.1:9" },
    identity: { humanName: "Ada", timezone: "Europe/Zurich", agentName: "Alice" },
    appVersion: "1.0.0",
    sandboxDetection: { engine: "none", reason: "test: no engine", checkedAt: clock.nowIso() },
    startServices: false,
  });
  const { app, token } = createDaemonApp(rt);
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await app.request(path, {
      method,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: res.status, json: (await res.json()) as Json };
  };
  return { rt, dirs, call };
}

describe("skills-find, SK-16/SK-17/SK-18: trusted sources, their reader and the search", () => {
  const homes: string[] = [];
  let root = "";

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "fr-skills-src-"));
  });
  afterAll(() => {
    removeHomes(homes);
    rmSync(root, { recursive: true, force: true });
  });

  it("lists Anthropic's skills first, adds a repository, finds pdf by its description and license, reads a new commit on refresh, keeps the last list when the source is out of reach and across a restart, and asks no model", async () => {
    const src = makeSource(root, "team-skills", {
      "skills/pdf/SKILL.md": md("pdf", "Fill and read PDF forms.", "Apache-2.0"),
      "skills/pdf/scripts/hello.sh": "echo hello\n",
      "skills/docx/SKILL.md": md("docx", "Write Word documents.", "MIT"),
      "README.md": "Team skills.\n",
    });
    const home = mkdtempSync(join(tmpdir(), "fr-skills-src-home-"));
    homes.push(home);
    const clock = new SimulatedClock("2026-12-05T09:00:00Z");
    const provider = new ScriptedProvider([{ text: "Done." }], clock);
    const one = await compose(home, clock, provider);
    let sourceId = "";
    try {
      // SK-16: a new install starts with Anthropic's public skills, which can be removed.
      const first = await one.call("GET", "/skills/sources");
      expect(first.status).toBe(200);
      const sources = first.json.sources as Json[];
      expect(sources.map((s) => s.label)).toEqual(["anthropics/skills"]);
      expect(sources[0]?.status).toBe("Not read yet.");
      const removed = await one.call("DELETE", `/skills/sources/${sources[0]?.id}`);
      expect(removed).toEqual({ status: 200, json: { removed: "anthropics/skills" } });

      // An address with a token in it is refused in one sentence; nothing is written.
      const tokened = await one.call("POST", "/skills/sources", {
        address: "https://ada:secret@example.test/skills.git",
      });
      expect(tokened.status).toBe(400);
      expect(tokened.json.message).toBe(
        "A source's address cannot hold a password or a token; Forerunner uses your GitHub token for GitHub.",
      );

      const added = await one.call("POST", "/skills/sources", {
        address: src.bare,
        folder: "skills",
      });
      expect(added.status).toBe(201);
      expect(added.json).toMatchObject({
        label: `${src.bare}, folder skills`,
        local: true,
        folder: "skills",
        status: "Read 5 December 10:00.",
        skills: 2,
      });
      sourceId = added.json.id as string;
      const again = await one.call("POST", "/skills/sources", {
        address: src.bare,
        folder: "skills",
      });
      expect(again.json.message).toBe("That source is already in the list.");

      // SK-18: search by a word of the description; the result names its source and license.
      const found = await one.call("GET", "/skills/search?q=pdf%20forms");
      expect(found.status).toBe(200);
      expect(found.json.results).toEqual([
        {
          sourceId,
          source: `${src.bare}, folder skills`,
          name: "pdf",
          description: "Fill and read PDF forms.",
          license: "Apache-2.0",
          folder: "pdf",
          fetchedKey: null,
          takenFrom: null,
        },
      ]);
      const all = await one.call("GET", "/skills/search?q=");
      expect((all.json.results as Json[]).map((r) => r.name)).toEqual(["docx", "pdf"]);

      // SK-17: a commit made at the source is read when the person presses Check for updates
      // (POST /skills/sources/refresh), not before (the copy is younger than an hour).
      const xlsxCommit = src.commit(
        { "skills/xlsx/SKILL.md": md("xlsx", "Read spreadsheets.") },
        "xlsx",
      );
      expect(((await one.call("GET", "/skills/search?q=xlsx")).json.results as Json[]).length).toBe(
        0,
      );
      clock.advance(60_000);
      const refreshed = await one.call("POST", "/skills/sources/refresh");
      expect(refreshed.status).toBe(200);
      expect((refreshed.json.sources as Json[])[0]).toMatchObject({
        status: "Read 5 December 10:01.",
        skills: 3,
      });
      expect(
        ((await one.call("GET", "/skills/search?q=xlsx")).json.results as Json[]).map(
          (r) => r.name,
        ),
      ).toEqual(["xlsx"]);
      expect(xlsxCommit).toBe(src.head());

      // Out of reach: the last list stays, with one sentence saying when it was read and why
      // not now. Finding skills two hours later reads again first (the copy is old), fails,
      // and still answers from the last list.
      renameSync(src.bare, `${src.bare}.away`);
      clock.advance(2 * 60 * 60 * 1000);
      const away = await one.call("GET", "/skills/search?q=pdf");
      expect((away.json.results as Json[]).map((r) => r.name)).toEqual(["pdf"]);
      expect((away.json.sources as Json[])[0]?.status).toBe(
        `${src.bare}, folder skills cannot be read now: the folder is not on this computer; the list is from 5 December 10:01.`,
      );
    } finally {
      await settleSessions(one.rt);
      await one.rt.close();
    }

    // SK-16, SK-17: the list and the last read are kept across a restart.
    const two = await compose(home, clock, provider);
    try {
      const sources = (await two.call("GET", "/skills/sources")).json.sources as Json[];
      expect(sources.map((s) => s.id)).toEqual([sourceId]);
      expect(sources[0]?.status).toBe(
        `${src.bare}, folder skills cannot be read now: the folder is not on this computer; the list is from 5 December 10:01.`,
      );
      const found = await two.call("GET", "/skills/search?q=pdf");
      expect((found.json.results as Json[]).map((r) => r.name)).toEqual(["pdf"]);
      expect(
        JSON.parse(readFileSync(join(two.dirs.data, "skill-sources.json"), "utf8")).sources,
      ).toHaveLength(1);
    } finally {
      await settleSessions(two.rt);
      await two.rt.close();
    }
    // SK-18: nothing of reading, searching or listing sources reached a model.
    expect(provider.calls).toHaveLength(0);
  }, 120_000);
});

describe("skills-find, SK-19/SK-21: Fetch with one press, its checks, Replace", () => {
  const homes: string[] = [];
  let root = "";

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "fr-skills-fetch-"));
  });
  afterAll(() => {
    removeHomes(homes);
    rmSync(root, { recursive: true, force: true });
  });

  it("fetches pdf for the coder in Invoices: stored as files at its commit, listed on with its version and uses, no Inbox card, the coder's run lists it and the writer's does not, and it survives a restart", async () => {
    const src = makeSource(root, "fetch-skills", {
      "skills/pdf/SKILL.md": md("pdf", "Fill and read PDF forms.", "Apache-2.0"),
      "skills/pdf/scripts/hello.sh": "echo hello\n",
      "skills/keyed/SKILL.md": md("keyed", "Holds a key by mistake."),
      "skills/keyed/env.txt": `KEY=AKIA${"ABCDEFGHIJKLMNOP"}\n`,
      "skills/big/SKILL.md": md("big", "Too large to use."),
      "skills/big/data.bin": "x".repeat(11 * 1024 * 1024),
    });
    const other = join(root, "other-folder");
    write(other, { "pdf/SKILL.md": md("pdf", "Another PDF helper.") });
    const home = mkdtempSync(join(tmpdir(), "fr-skills-fetch-home-"));
    homes.push(home);
    const clock = new SimulatedClock("2026-12-05T09:00:00Z");
    const provider = new ScriptedProvider([{ text: "Done." }], clock);
    const one = await compose(home, clock, provider);
    let key = "";
    let storedAt = "";
    let invoicesId = "";
    try {
      const invoices = await one.rt.store.project.insert({
        name: "Invoices",
        goal: "g",
        repos: [],
      });
      invoicesId = invoices.id;
      const added = await one.call("POST", "/skills/sources", {
        address: src.bare,
        folder: "skills",
      });
      const sourceId = added.json.id as string;
      const inboxBefore = await one.call("GET", "/inbox");
      const before = (inboxBefore.json.requests as Json[]).length;

      const fetched = await one.call("POST", "/skills/fetch", {
        sourceId,
        folder: "pdf",
        uses: [{ project: invoices.id, agents: ["coder"] }],
      });
      expect(fetched.status).toBe(201);
      const commit = src.head();
      expect(fetched.json).toMatchObject({
        name: "pdf",
        origin: "fetched",
        enabled: true,
        version: commit.slice(0, 7),
        problem: null,
        uses: [{ project: invoices.id, agents: ["coder"] }],
      });
      expect(fetched.json.usedIn).toBe("Invoices: the coder (not on the cloud runner yet)");
      key = fetched.json.key as string;

      // The row's config carries the source's locator, the folder and the commit.
      const row = await one.rt.store.extension.get(key);
      expect(row?.kind).toBe("skill");
      expect(row?.enabled).toBe(true);
      expect(row?.status).toBe("installed");
      const config = row?.config as Json;
      expect(config).toMatchObject({
        source: { kind: "local", path: src.bare },
        sourceFolder: "pdf",
        commit,
        license: "Apache-2.0",
      });
      // Stored as a version that never changes: copies of the files, never a link.
      storedAt = join(one.dirs.data, "skills", "pdf", commit);
      expect(config.folder).toBe(storedAt);
      for (const f of ["SKILL.md", "scripts/hello.sh"]) {
        const st = lstatSync(join(storedAt, ...f.split("/")));
        expect(st.isFile() && !st.isSymbolicLink(), f).toBe(true);
      }
      // No Inbox card, no confirmation: a skill grants nothing.
      expect(((await one.call("GET", "/inbox")).json.requests as Json[]).length).toBe(before);
      // Listed at once.
      const listed = (await one.call("GET", "/skills")).json.skills as Json[];
      expect(listed.filter((s) => s.name === "pdf").map((s) => s.key)).toEqual([key]);

      // SK-19 (never cut): a skill holding a key-shaped file is not fetched at all.
      const keyed = await one.call("POST", "/skills/fetch", {
        sourceId,
        folder: "keyed",
        uses: [{ project: "all", agents: "all" }],
      });
      expect(keyed.status).toBe(400);
      expect(keyed.json.message).toBe(
        "env.txt looks like it holds a key, so keyed was not fetched.",
      );
      // Over the caps: refused in one sentence.
      const big = await one.call("POST", "/skills/fetch", {
        sourceId,
        folder: "big",
        uses: [{ project: "all", agents: "all" }],
      });
      expect(big.status).toBe(400);
      expect(big.json.message).toBe("big is larger than 10 MB, so it cannot be used.");
      expect(await one.rt.store.extension.list({ kind: "skill" })).toHaveLength(1);
      expect(existsSync(join(one.dirs.data, "skills", "keyed"))).toBe(false);
      expect(existsSync(join(one.dirs.data, "skills", "big"))).toBe(false);

      // SK-21: the same name from another source is refused with where the first is from...
      const plain = await one.call("POST", "/skills/sources", { address: other });
      const taken = await one.call("POST", "/skills/fetch", {
        sourceId: plain.json.id,
        folder: "pdf",
        uses: [{ project: "all", agents: "all" }],
      });
      expect(taken.status).toBe(409);
      expect(taken.json.message).toBe(
        `A skill named pdf is already fetched from ${src.bare}, folder skills.`,
      );
      expect((taken.json.details as Json).takenFrom).toBe(`${src.bare}, folder skills`);
      const search = await one.call("GET", "/skills/search?q=pdf");
      expect(search.json.results).toEqual([
        expect.objectContaining({
          source: `${src.bare}, folder skills`,
          fetchedKey: key,
          takenFrom: null,
        }),
        expect.objectContaining({
          source: other,
          fetchedKey: null,
          takenFrom: `${src.bare}, folder skills`,
        }),
      ]);

      // The coder's next run in Invoices lists pdf; the writer's does not.
      const entries = await one.rt.skills.catalog.forProject(invoices.id);
      const forAgent = (agent: string) =>
        resolveRunSkills(entries, {
          projectId: invoices.id,
          agent,
          agentLabel: agent,
          declared: null,
        }).skills.map((s) => s.name);
      expect(forAgent("coder")).toContain("pdf");
      expect(forAgent("writer")).not.toContain("pdf");
    } finally {
      await settleSessions(one.rt);
      await one.rt.close();
    }

    // Survives a restart: the row, its uses and its files.
    const two = await compose(home, clock, provider);
    try {
      const listed = (await two.call("GET", "/skills")).json.skills as Json[];
      const pdf = listed.find((s) => s.key === key);
      expect(pdf).toMatchObject({
        enabled: true,
        usedIn: "Invoices: the coder (not on the cloud runner yet)",
        problem: null,
      });
      expect(existsSync(join(storedAt, "SKILL.md"))).toBe(true);

      // ...and Replace gives the row the other source's version and keeps its uses.
      const plainId = ((await two.call("GET", "/skills/sources")).json.sources as Json[]).find(
        (s) => s.label === other,
      )?.id;
      const replaced = await two.call("POST", "/skills/fetch", {
        sourceId: plainId,
        folder: "pdf",
        uses: [{ project: "all", agents: "all" }],
        replace: true,
      });
      expect(replaced.status).toBe(200);
      expect(replaced.json).toMatchObject({
        key,
        description: "Another PDF helper.",
        uses: [{ project: invoicesId, agents: ["coder"] }],
        usedIn: "Invoices: the coder (not on the cloud runner yet)",
      });
      expect(replaced.json.from).toContain(other);
    } finally {
      await settleSessions(two.rt);
      await two.rt.close();
    }
    expect(provider.calls).toHaveLength(0);
  }, 120_000);
});

/**
 * skills-find (SK-14; ADR 0124 amendment 2026-12-05): a skill reads the same on every computer.
 * A name with a space or letters beyond ASCII is kept; a name Windows cannot hold (':' '?', a
 * device name, a trailing dot), a name another file has in other capitals and a path too long
 * for Windows are left out, said in one sentence on the skill's row, and never stored at Fetch.
 *
 * W8j-win-skfindred: no Windows disk can hold `what?.md`, so such a name reaches a person on
 * Windows only inside a git repository: a skill source (Find skills, Fetch) or a project's own
 * repository (`.claude/skills`), never a folder on their disk. The fixture is therefore a
 * repository built with git plumbing (hash-object, update-index --cacheinfo, write-tree,
 * commit-tree): nothing is checked out, so the same tree exists on every computer, as it does in
 * a skills repository on GitHub. Every case reads it on every computer, Linux and Windows, with
 * the same expected values. A folder on this disk holding the names is read too wherever the
 * disk holds each of them as its own file (`diskHolds`, a probe, not a platform check): there it
 * proves the same claim once more.
 */
describe("skills-find, SK-14: names Windows cannot hold", () => {
  const homes: string[] = [];
  let root = "";
  const LONG = `deep/${"x".repeat(150)}.md`;
  const FILES: Record<string, string> = {
    "tricky/SKILL.md": md("tricky", "Has files with every kind of name."),
    "tricky/notes with spaces.md": "spaces\n",
    "tricky/résumé.md": "accents\n",
    "tricky/README.md": "upper\n",
    "tricky/readme.md": "lower\n",
    "tricky/a:b.txt": "colon\n",
    "tricky/what?.md": "question\n",
    "tricky/CON.txt": "device\n",
    "tricky/trail.": "dot\n",
    [`tricky/${LONG}`]: "long\n",
  };
  const WINDOWS_LINE = `CON.txt, a:b.txt, ${LONG}, readme.md, trail. and what?.md are left out because Windows cannot hold them (a name with : ? * < > | or a quote, the same name in other capitals, or a path too long).`;

  /**
   * A bare repository whose main holds `files`, built with git plumbing only: no file is written
   * to this disk. `core.protectNTFS=false` lets Git for Windows put a name like `what?.md` in an
   * index (it refuses it there by default, as it refuses to check one out).
   */
  function plumbedRepo(name: string, files: Record<string, string>): string {
    const bare = join(root, `${name}.git`);
    git(root, "init", "-q", "--bare", "-b", "main", bare);
    const env = { ...process.env, GIT_INDEX_FILE: join(root, `${name}.index`) };
    for (const [path, text] of Object.entries(files)) {
      // Not a:b.txt at the root: Git for Windows refuses it even with core.protectNTFS off (a
      // drive prefix), so the case would fail on Windows only (testenv's stand-in, CI on 4775831f).
      expect(gitForWindowsRefuses(path), path).toBeNull();
      const oid = execFileSync("git", ["hash-object", "-w", "--stdin"], {
        cwd: bare,
        input: text,
        encoding: "utf8",
      }).trim();
      execFileSync(
        "git",
        [
          "-c",
          "core.protectNTFS=false",
          "update-index",
          "--add",
          "--cacheinfo",
          `100644,${oid},${path}`,
        ],
        { cwd: bare, env, stdio: ["ignore", "pipe", "pipe"] },
      );
    }
    const tree = execFileSync("git", ["write-tree"], { cwd: bare, env, encoding: "utf8" }).trim();
    git(bare, "update-ref", "refs/heads/main", git(bare, "commit-tree", tree, "-m", "skills"));
    rmSync(env.GIT_INDEX_FILE, { force: true });
    return bare;
  }

  /** Every file under `dir` (posix, walk order); a link fails the case. */
  const listing = (dir: string, rel = ""): string[] =>
    readdirSync(join(dir, ...rel.split("/").filter(Boolean)))
      .sort()
      .flatMap((n) => {
        const path = rel ? `${rel}/${n}` : n;
        const st = lstatSync(join(dir, ...path.split("/")));
        expect(st.isSymbolicLink()).toBe(false);
        return st.isDirectory() ? listing(dir, path) : [path];
      });

  /**
   * True when `files` written under `dir` read back as those files, each its own file with its
   * own text: a Linux disk. Windows refuses `what?.md` (and writes `a:b.txt` as a hidden stream);
   * a disk that folds capitals keeps one of README.md and readme.md.
   */
  function diskHolds(dir: string, files: Record<string, string>): boolean {
    try {
      write(dir, files);
      const found = listing(dir);
      return (
        JSON.stringify(found) === JSON.stringify(Object.keys(files).sort()) &&
        found.every((f) => readFileSync(join(dir, ...f.split("/")), "utf8") === files[f])
      );
    } catch {
      return false;
    }
  }

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "fr-skills-windows-"));
  });
  afterAll(() => {
    removeHomes(homes);
    rmSync(root, { recursive: true, force: true });
  });

  it("the reader keeps spaces and accents and leaves out the rest with one sentence", async () => {
    const reads: { route: string; read: SkillReadResult }[] = [];
    // A skill source (Find skills, Fetch): its reader writes the commit's files with no
    // checkout, and never a name Windows cannot hold (a checkout on Windows refuses what?.md and
    // failed the whole source); Fetch's reader names what it did not write.
    const reader = new SourceReader({
      cacheRoot: join(root, "sources"),
      now: () => "2026-12-05T09:00:00Z",
    });
    const source = {
      id: "src_tricky",
      locator: { kind: "local" as const, path: plumbedRepo("tricky-source", FILES) },
      folder: null,
      addedAt: null,
    };
    const snap = await reader.read(source);
    expect(snap.problem).toBeNull();
    expect(listing(String(snap.root))).toEqual([
      "tricky/README.md",
      "tricky/SKILL.md",
      `tricky/${LONG}`,
      "tricky/notes with spaces.md",
      "tricky/résumé.md",
    ]);
    reads.push({
      route: "skill source",
      read: readSkill(join(String(snap.root), "tricky"), "tricky", {
        absent: reader.leftOutAt(source, String(snap.commit), "tricky"),
      }),
    });
    // A project's own repository: read from its copy's objects (git ls-tree, git cat-file), never
    // from a checkout; the copy here is cloned with no checkout, as Windows could not make one.
    const project = plumbedRepo(
      "tricky-project",
      Object.fromEntries(Object.entries(FILES).map(([p, t]) => [`.claude/skills/${p}`, t])),
    );
    const copy = join(root, "tricky-project-copy");
    git(root, "clone", "-q", "--no-checkout", project, copy);
    const repo = new RepoSkills({
      cacheRoot: join(root, "repository"),
      ports: {
        copy: async () => ({ dir: copy, base: "main", clone: null }),
        fetch: async (dir) => {
          git(dir, "fetch", "-q", "origin");
        },
        withCopy: (_id, fn) => fn(copy),
      },
    });
    const view = await repo.read({ id: "p1", repos: ["ada/tricky"] });
    const fromRepo = view.skills.find((s) => s.name === "tricky");
    if (!fromRepo) throw new Error(JSON.stringify(view.problems));
    expect(listing(fromRepo.folder)).toEqual([
      "README.md",
      "SKILL.md",
      "notes with spaces.md",
      "résumé.md",
    ]);
    reads.push({ route: "project repository", read: { ok: true, skill: fromRepo.skill } });
    // A folder on this disk, where the disk holds every name as its own file.
    const folder = join(root, "read");
    if (diskHolds(folder, FILES))
      reads.push({ route: "folder", read: readSkill(join(folder, "tricky"), "tricky") });
    for (const { route, read } of reads) {
      if (!read.ok) throw new Error(`${route}: ${read.problem}`);
      expect(read.skill.files, route).toEqual([
        "SKILL.md",
        "README.md",
        "notes with spaces.md",
        "résumé.md",
      ]);
      expect(read.skill.leftOut, route).toEqual([
        { path: "CON.txt", why: "windows" },
        { path: "a:b.txt", why: "windows" },
        { path: LONG, why: "windows" },
        { path: "readme.md", why: "windows" },
        { path: "trail.", why: "windows" },
        { path: "what?.md", why: "windows" },
      ]);
      expect(secretLeftOutLine(read.skill.leftOut), route).toBe(WINDOWS_LINE);
    }
    expect(windowsUnsafePaths(["a b/ü.md", "A b/x.md", "COM1", "lpt9.txt", "nul.tar.gz"])).toEqual(
      new Set(["COM1", "lpt9.txt", "nul.tar.gz"]),
    );
    // A file and a folder whose names differ only in capitals cannot both be on Windows.
    expect(windowsUnsafePaths(["README/x.md", "readme", "Docs/a.md", "docs/b.md"])).toEqual(
      new Set(["readme"]),
    );
  });

  it("Fetch stores only what Windows can hold, as files, and the row says what was left out, also after a restart", async () => {
    // From a skill source that is a git repository on every computer (on Windows its reader
    // never checks the source out); from a folder on this disk where the disk holds the names.
    const addresses = [plumbedRepo("fetch-source", FILES)];
    const folder = join(root, "plain-source");
    if (diskHolds(folder, FILES)) addresses.push(folder);
    const clock = new SimulatedClock("2026-12-05T09:00:00Z");
    const provider = new ScriptedProvider([{ text: "Done." }], clock);
    for (const address of addresses) {
      const home = mkdtempSync(join(tmpdir(), "fr-skills-windows-home-"));
      homes.push(home);
      const one = await compose(home, clock, provider);
      let key = "";
      let stored = "";
      try {
        const added = await one.call("POST", "/skills/sources", { address });
        expect(added.status, address).toBe(201);
        const fetched = await one.call("POST", "/skills/fetch", {
          sourceId: added.json.id,
          folder: "tricky",
          uses: [{ project: "all", agents: "all" }],
        });
        expect(fetched.status, JSON.stringify(fetched.json)).toBe(201);
        key = fetched.json.key as string;
        expect(fetched.json.note).toBe(WINDOWS_LINE);
        const row = await one.rt.store.extension.get(key);
        stored = String(row?.config.folder);
        expect(listing(stored)).toEqual([
          "README.md",
          "SKILL.md",
          "notes with spaces.md",
          "résumé.md",
        ]);
        expect(readFileSync(join(stored, "README.md"), "utf8")).toBe("upper\n");
      } finally {
        await settleSessions(one.rt);
        await one.rt.close();
      }
      const two = await compose(home, clock, provider);
      try {
        const listed = (await two.call("GET", "/skills")).json.skills as Json[];
        expect(listed.find((s) => s.key === key)).toMatchObject({
          name: "tricky",
          problem: null,
          note: WINDOWS_LINE,
        });
      } finally {
        await settleSessions(two.rt);
        await two.rt.close();
      }
    }
    expect(provider.calls).toHaveLength(0);
  }, 120_000);
});

/**
 * skills-find (SK-22, SK-23; ADR 0124 amendment 2026-12-05): Check for updates reads every skill
 * source again and "Skill updates" lists each fetched skill whose folder changed there, with the
 * version installed, the one available and the files that changed. Update gives the row the new
 * version and keeps where it is used; a run that started before keeps reading the version it
 * started with; the next start keeps the new version and deletes the stored versions no row
 * holds. Remove takes the row and its uses at once. A skill from a project's own folder follows
 * that folder and is never listed. No model is asked for any of it.
 */
describe("skills-find, SK-22/SK-23: Skill updates, Update and Remove", () => {
  const homes: string[] = [];
  let root = "";

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "fr-skills-update-"));
  });
  afterAll(() => {
    removeHomes(homes);
    rmSync(root, { recursive: true, force: true });
  });

  const pdfFor = (entries: Parameters<typeof resolveRunSkills>[0], projectId: string) =>
    resolveRunSkills(entries, {
      projectId,
      agent: "coder",
      agentLabel: "the coder",
      declared: null,
    }).skills.find((s) => s.name === "pdf");

  it("Check for updates reads the source again and lists pdf with what changed; Update keeps its uses, a run that started keeps the old version, and the next start keeps the new one and deletes the old", async () => {
    const src = makeSource(root, "update-skills", {
      "skills/pdf/SKILL.md": md("pdf", "Fill and read PDF forms."),
      "skills/pdf/scripts/hello.sh": "echo hello\n",
    });
    const club = join(root, "club-site");
    write(club, {
      ".claude/skills/release-notes/SKILL.md": md("release-notes", "Write release notes."),
    });
    const home = mkdtempSync(join(tmpdir(), "fr-skills-update-home-"));
    homes.push(home);
    const clock = new SimulatedClock("2026-12-05T09:00:00Z");
    const provider = new ScriptedProvider([{ text: "Done." }], clock);
    const first = src.head();
    let second = "";
    let key = "";
    let invoicesId = "";
    let oldFolder = "";
    let newFolder = "";
    const one = await compose(home, clock, provider);
    try {
      // A project whose own folder holds a skill: it follows that folder, never listed here.
      await one.rt.store.project.insert({
        name: "Club site",
        goal: "g",
        repos: [club],
        settings: { repo_skills: { "release-notes": { enabled: true, agents: "all" } } },
      });
      const invoices = await one.rt.store.project.insert({
        name: "Invoices",
        goal: "g",
        repos: [],
      });
      invoicesId = invoices.id;
      const added = await one.call("POST", "/skills/sources", {
        address: src.bare,
        folder: "skills",
      });
      const fetched = await one.call("POST", "/skills/fetch", {
        sourceId: added.json.id,
        folder: "pdf",
        uses: [{ project: invoices.id, agents: ["coder"] }],
      });
      expect(fetched.status).toBe(201);
      key = fetched.json.key as string;
      oldFolder = join(one.dirs.data, "skills", "pdf", first);
      expect((await one.call("GET", "/updates")).json.skills).toEqual([]);

      // The source changes (and so does the project's own skill).
      second = src.commit(
        {
          "skills/pdf/SKILL.md": md("pdf", "Fill, read and merge PDF forms."),
          "skills/pdf/scripts/fill.py": "print('fill')\n",
        },
        "pdf: merge",
      );
      write(club, {
        ".claude/skills/release-notes/SKILL.md": md("release-notes", "Shorter release notes."),
      });
      // Opening the screen reads no source: it shows what the last read found.
      expect((await one.call("GET", "/updates")).json.skills).toEqual([]);
      expect((await one.call("GET", "/skills/updates")).json.updates).toEqual([]);
      // Check for updates reads every source again.
      const checked = await one.call("POST", "/updates/check", {});
      expect(checked.status).toBe(200);
      const listed = {
        key,
        name: "pdf",
        source: `${src.bare}, folder skills`,
        installed: first.slice(0, 7),
        available: second.slice(0, 7),
        changed: ["SKILL.md", "scripts/fill.py"],
      };
      expect(checked.json.skills).toEqual([listed]);
      expect((await one.call("GET", "/updates")).json.skills).toEqual([listed]);
      expect((await one.call("GET", "/skills/updates")).json.updates).toEqual([listed]);

      // A run of the coder that started now holds the version it started with.
      const running = pdfFor(await one.rt.skills.catalog.forProject(invoices.id), invoices.id);
      expect(running?.folder).toBe(oldFolder);

      const updated = await one.call("POST", `/skills/${key}/update`);
      expect(updated.status).toBe(200);
      expect(updated.json).toMatchObject({
        key,
        name: "pdf",
        version: second.slice(0, 7),
        description: "Fill, read and merge PDF forms.",
        uses: [{ project: invoices.id, agents: ["coder"] }],
        usedIn: "Invoices: the coder (not on the cloud runner yet)",
      });
      newFolder = join(one.dirs.data, "skills", "pdf", second);
      expect((await one.rt.store.extension.get(key))?.config).toMatchObject({
        folder: newFolder,
        commit: second,
      });
      expect(readFileSync(join(newFolder, "scripts", "fill.py"), "utf8")).toBe("print('fill')\n");
      // The run already going keeps reading its version, unchanged.
      expect(readFileSync(join(oldFolder, "SKILL.md"), "utf8")).toContain(
        "Fill and read PDF forms.",
      );
      expect(existsSync(join(oldFolder, "scripts", "fill.py"))).toBe(false);
      // The next run gets the new one.
      const next = pdfFor(await one.rt.skills.catalog.forProject(invoices.id), invoices.id);
      expect(next?.folder).toBe(newFolder);
      // Nothing left to update; a second Update says so in one sentence.
      expect((await one.call("POST", "/updates/check", {})).json.skills).toEqual([]);
      const again = await one.call("POST", `/skills/${key}/update`);
      expect(again.status).toBe(400);
      expect(again.json.message).toBe("pdf is already the newest version.");
    } finally {
      await settleSessions(one.rt);
      await one.rt.close();
    }

    // A restart keeps the new version and its uses; the old version no run holds is deleted.
    const two = await compose(home, clock, provider);
    try {
      const pdf = ((await two.call("GET", "/skills")).json.skills as Json[]).find(
        (s) => s.key === key,
      );
      expect(pdf).toMatchObject({
        version: second.slice(0, 7),
        usedIn: "Invoices: the coder (not on the cloud runner yet)",
        problem: null,
      });
      expect(existsSync(join(newFolder, "SKILL.md"))).toBe(true);
      expect(existsSync(oldFolder)).toBe(false);
      expect(pdfFor(await two.rt.skills.catalog.forProject(invoicesId), invoicesId)?.folder).toBe(
        newFolder,
      );
      expect((await two.call("GET", "/updates")).json.skills).toEqual([]);
    } finally {
      await settleSessions(two.rt);
      await two.rt.close();
    }
    expect(provider.calls).toHaveLength(0);
  }, 120_000);

  it("Remove takes the row and its uses at once; a run that started keeps its version until the next start deletes it; a repository skill is refused in words", async () => {
    const src = makeSource(root, "remove-skills", {
      "skills/pdf/SKILL.md": md("pdf", "Fill and read PDF forms."),
    });
    const home = mkdtempSync(join(tmpdir(), "fr-skills-remove-home-"));
    homes.push(home);
    const clock = new SimulatedClock("2026-12-05T09:00:00Z");
    const provider = new ScriptedProvider([{ text: "Done." }], clock);
    let stored = "";
    const one = await compose(home, clock, provider);
    try {
      const invoices = await one.rt.store.project.insert({
        name: "Invoices",
        goal: "g",
        repos: [],
      });
      const added = await one.call("POST", "/skills/sources", {
        address: src.bare,
        folder: "skills",
      });
      const fetched = await one.call("POST", "/skills/fetch", {
        sourceId: added.json.id,
        folder: "pdf",
        uses: [{ project: invoices.id, agents: ["coder"] }],
      });
      const key = fetched.json.key as string;
      stored = join(one.dirs.data, "skills", "pdf", src.head());
      const running = pdfFor(await one.rt.skills.catalog.forProject(invoices.id), invoices.id);
      expect(running?.folder).toBe(stored);

      const removed = await one.call("DELETE", `/skills/${key}`);
      expect(removed.status).toBe(200);
      expect(removed.json).toEqual({ removed: "pdf" });
      // The row and its uses are gone at once: listed nowhere, booked for no new run.
      expect(await one.rt.store.extension.get(key)).toBeUndefined();
      expect(
        ((await one.call("GET", "/skills")).json.skills as Json[]).some((s) => s.name === "pdf"),
      ).toBe(false);
      expect(pdfFor(await one.rt.skills.catalog.forProject(invoices.id), invoices.id)).toBe(
        undefined,
      );
      const search = await one.call("GET", "/skills/search?q=pdf");
      expect(search.json.results).toEqual([expect.objectContaining({ fetchedKey: null })]);
      // The run already going keeps reading its version.
      expect(readFileSync(join(stored, "SKILL.md"), "utf8")).toContain("Fill and read PDF forms.");
      // A skill from a project's repository is removed in the repository.
      const repo = await one.call("DELETE", `/skills/${encodeURIComponent("repo:p1:notes")}`);
      expect(repo.status).toBe(400);
      expect(repo.json.message).toBe(
        "A skill from a project's repository is removed in the repository; switch it off here.",
      );
      const gone = await one.call("DELETE", `/skills/${key}`);
      expect(gone.status).toBe(404);
      expect(gone.json.message).toBe("That skill is not here any more.");
    } finally {
      await settleSessions(one.rt);
      await one.rt.close();
    }
    // The next start deletes the stored version no row holds.
    const two = await compose(home, clock, provider);
    try {
      expect(existsSync(stored)).toBe(false);
      expect(existsSync(join(two.dirs.data, "skills", "pdf"))).toBe(false);
    } finally {
      await settleSessions(two.rt);
      await two.rt.close();
    }
    expect(provider.calls).toHaveLength(0);
  }, 120_000);
});

/**
 * skills-find (SK-17; "GitHub is read and written only with the configured host and token"): the
 * person's GitHub token belongs to the GitHub this install is set up for. When that is not
 * github.com (the bench's stand-in, GitHub Enterprise), reading a source on github.com, such as
 * the default anthropics/skills, carries no token; a source at the configured host's own address
 * does. Before: the daemon's reader sent the token to github.com whatever the configured host.
 */
describe("skills-find, SK-17: the GitHub token goes only to the host it belongs to", () => {
  const TOKEN = "standin-skills-token";

  async function composedReader(home: string, githubApiBase: string | undefined) {
    const { SECRET_NAMES } = await import("../src/setup/wizard.ts");
    const dirs = appDirs({ env: { FORERUNNER_HOME: home } });
    mkdirSync(dirs.config, { recursive: true });
    const stateUrl = `sqlite:${join(home, "state.sqlite")}`;
    const clock = new SimulatedClock("2026-12-05T09:00:00Z");
    type Config = import("../src/setup/wizard.ts").SetupConfig;
    const baseConfig: Omit<Config, "githubApiBase"> = {
      version: 1,
      profile: "default",
      timezone: "UTC",
      anthropicApiBase: "http://an.test",
      repos: [],
      credentials: { github: true, anthropic: false, anthropicSubscription: false },
      stateUrl,
    };
    const rt: RuntimeApp = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs,
      // No API base: a config.json without the key, as readConfig hands it over unfilled.
      config: githubApiBase ? { ...baseConfig, githubApiBase } : (baseConfig as Config),
      clock,
      stateUrl,
      vault: new MemoryVault({ [SECRET_NAMES.github]: TOKEN }),
      provider: new ScriptedProvider([], clock),
      registryDir: REGISTRY,
      identity: { humanName: "Ada", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "1.0.0",
      sandboxDetection: { engine: "none", reason: "test: no engine", checkedAt: clock.nowIso() },
      startServices: false,
    });
    // The reader the daemon's routes use (SkillLibrary's own), as composeRuntime built it.
    const reader = (
      rt.skills.library as unknown as {
        deps: { reader: { tokenFor(url: string): Promise<string | undefined> } };
      }
    ).deps.reader;
    return { rt, reader };
  }

  it("a stand-in's or GitHub Enterprise's token is never sent to github.com; its own host gets it", async () => {
    const cases: [string | undefined, string, string | undefined][] = [
      // The bench's stand-in: its token stays with it.
      ["http://127.0.0.1:4010", "https://github.com/anthropics/skills.git", undefined],
      ["http://127.0.0.1:4010", "http://127.0.0.1:4010/team/skills.git", TOKEN],
      // GitHub Enterprise: its token goes to its own host, never to github.com.
      ["https://ghe.example.test/api/v3", "https://github.com/anthropics/skills.git", undefined],
      ["https://ghe.example.test/api/v3", "https://ghe.example.test/team/skills.git", TOKEN],
      // GitHub itself (no API base set, or api.github.com): github.com gets it, nothing else.
      [undefined, "https://github.com/anthropics/skills.git", TOKEN],
      [undefined, "https://gitlab.example.test/team/skills.git", undefined],
      ["https://api.github.com", "https://github.com/anthropics/skills.git", TOKEN],
    ];
    for (const [api, url, expected] of cases) {
      const home = mkdtempSync(join(tmpdir(), "fr-skills-tokenhome-"));
      try {
        const { rt, reader } = await composedReader(home, api);
        try {
          expect(await reader.tokenFor(url), `${api ?? "github.com"} reading ${url}`).toBe(
            expected,
          );
        } finally {
          await settleSessions(rt);
          await rt.close();
        }
      } finally {
        removeHomes([home]);
      }
    }
  }, 120_000);
});
