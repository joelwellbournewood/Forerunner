import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { saidByName } from "@forerunner/critic";
import { dirname, join } from "@forerunner/platform/paths";
import { afterEach, describe, expect, it } from "vitest";
// @ts-expect-error: the repository's secret scan is a plain module without types
import { PATTERNS } from "../../../scripts/secret-scan.mjs";
import type { RunContext } from "../src/enforcement/hooks.ts";
import {
  afterSessionCauseOf,
  agentChoices,
  listingTokens,
  parseSkillFrontmatter,
  RepoSkills,
  RunSkillBook,
  readSkill,
  resolveRunSkills,
  resolveRunSkillsFor,
  SKILL_SECRET_SHAPES,
  type SkillEntry,
  sessionSkills,
  skillAfterSessionLine,
  skillUsesRefusal,
  USE_SKILL_DESCRIPTION,
  usedInLine,
  useSkillTool,
} from "../src/skills/index.ts";
import { budget, harness, issue } from "./helpers.ts";

const dirs: string[] = [];
function tmp(): string {
  const d = mkdtempSync(join(tmpdir(), "fr-skills-"));
  dirs.push(d);
  return d;
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
function put(root: string, rel: string, text: string): void {
  const p = join(root, ...rel.split("/"));
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, text);
}
const md = (name: string, description: string, extra = "") =>
  `---\nname: ${name}\ndescription: ${description}\n${extra}---\n\n# ${name}\n\nDo the thing.\n`;
// A test key shape, built so the repository's own scan does not flag this file.
const AWS_KEY = `AKIA${"ABCDEFGHIJKLMNOP"}`;

describe("skills-run, SK: the skill reader (SK-4, SK-11)", () => {
  it("reads name, description, license and version, keeps every other key as text, and reads CRLF as LF", () => {
    const d = tmp();
    put(
      d,
      "SKILL.md",
      "---\r\nname: release-notes\r\ndescription: >\r\n  Write the release notes\r\n  from the merged PRs.\r\nlicense: MIT\r\nversion: '2'\r\nallowed-tools: Bash(git:*)\r\nmetadata:\r\n  owner: ada\r\n---\r\nBody\r\n",
    );
    put(d, "reference/style.md", "Short lines.\n");
    const r = readSkill(d, "release-notes");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.skill).toMatchObject({
      name: "release-notes",
      description: "Write the release notes from the merged PRs.",
      license: "MIT",
      version: "2",
      other: { "allowed-tools": "Bash(git:*)", metadata: "owner: ada" },
      files: ["SKILL.md", "reference/style.md"],
    });
    expect(r.skill.text).not.toContain("\r");
  });

  it("refuses a skill without a name or description, with a name that fails the rule, or named unlike its folder", () => {
    const a = tmp();
    put(a, "SKILL.md", "---\nname: x\n---\nno description\n");
    expect(readSkill(a)).toMatchObject({
      ok: false,
      problem: expect.stringMatching(/name and a description/),
    });
    const b = tmp();
    put(b, "SKILL.md", md("Release Notes", "d"));
    expect(readSkill(b)).toMatchObject({
      ok: false,
      problem: expect.stringMatching(/not a skill name/),
    });
    const c = tmp();
    put(c, "SKILL.md", md("pdf", "d"));
    expect(readSkill(c, "docx")).toMatchObject({
      ok: false,
      problem: expect.stringMatching(/not its folder's name/),
    });
  });

  it("leaves a link out (never followed) and refuses a skill over a cap", () => {
    const d = tmp();
    const outside = tmp();
    put(outside, "secret.txt", "outside");
    put(d, "SKILL.md", md("pdf", "Fill PDF forms."));
    try {
      symlinkSync(join(outside, "secret.txt"), join(d, "linked.txt"));
    } catch {
      // Windows without the right to make links: the case below still runs
    }
    const r = readSkill(d, "pdf");
    expect(r.ok && r.skill.files).toEqual(["SKILL.md"]);
    const big = tmp();
    put(big, "SKILL.md", `${md("big", "d")}${"x".repeat(201 * 1024)}`);
    expect(readSkill(big)).toMatchObject({ ok: false, problem: expect.stringMatching(/200 KB/) });
  });

  it("SK-11: a file with a credential shape is left out and named in one sentence; a key in SKILL.md refuses the skill", () => {
    const d = tmp();
    put(d, "SKILL.md", md("deploy", "Deploy the site."));
    put(d, "scripts/env.sh", `export AWS_ACCESS_KEY_ID=${AWS_KEY}\n`);
    const r = readSkill(d, "deploy");
    expect(r.ok && r.skill.files).toEqual(["SKILL.md"]);
    expect(r.ok && r.skill.leftOut).toEqual([{ path: "scripts/env.sh", why: "secret" }]);
    const e = tmp();
    put(e, "SKILL.md", md("deploy", `Uses ${AWS_KEY}.`));
    expect(readSkill(e)).toMatchObject({
      ok: false,
      problem: expect.stringMatching(/holds a key/),
    });
  });

  it("checks the same credential shapes as the repository's secret scan", () => {
    const ours = SKILL_SECRET_SHAPES.map(([n, r]) => [n, r.source]);
    const scan = (PATTERNS as [string, RegExp][]).map(([n, r]) => [n, r.source]);
    expect(ours).toEqual(scan);
  });

  it("reads frontmatter leniently: quoted values, '|' blocks, no frontmatter at all", () => {
    expect(parseSkillFrontmatter('---\nname: "a"\ndescription: |\n  one\n  two\n---\n')).toEqual({
      name: "a",
      description: "one\ntwo",
    });
    expect(parseSkillFrontmatter("# no frontmatter")).toEqual({});
  });
});

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@x", ...args], {
    cwd,
    encoding: "utf8",
  });
}

describe("skills-run, SK: a project's repository skills (SK-4)", () => {
  it("reads .claude/skills from the default branch's head only, and a merge is read at the next read", async () => {
    const root = tmp();
    const bare = join(root, "origin.git");
    git(root, "init", "--bare", "-b", "main", bare);
    const seed = join(root, "seed");
    git(root, "clone", bare, seed);
    put(
      seed,
      ".claude/skills/release-notes/SKILL.md",
      md("release-notes", "Write the release notes."),
    );
    put(seed, ".claude/skills/release-notes/template.md", "## Changes\n");
    put(seed, ".claude/skills/Bad Name/SKILL.md", md("bad", "d"));
    git(seed, "add", "-A");
    git(seed, "commit", "-m", "seed");
    git(seed, "push", "origin", "HEAD:main");
    // A task branch's skill is never read.
    git(seed, "checkout", "-b", "fr/task-1");
    put(seed, ".claude/skills/draft-only/SKILL.md", md("draft-only", "Unmerged."));
    git(seed, "add", "-A");
    git(seed, "commit", "-m", "draft");
    git(seed, "push", "origin", "fr/task-1");
    const copy = join(root, "copy");
    git(root, "clone", bare, copy);
    const warned: string[] = [];
    const repo = new RepoSkills({
      cacheRoot: join(root, "cache"),
      ports: {
        copy: async () => ({ dir: copy, base: "main" }),
        fetch: async (dir) => {
          git(dir, "fetch", "origin");
        },
        withCopy: (_id, fn) => fn(copy),
      },
      warn: (m, c) => warned.push(`${m} ${JSON.stringify(c)}`),
    });
    const project = { id: "p1", repos: ["o/r"] };
    const first = await repo.read(project);
    expect(warned).toEqual([]);
    expect(first.origin).toBe("repository");
    expect(first.skills.map((s) => s.name)).toEqual(["release-notes"]);
    expect(first.skills[0]?.skill.files).toEqual(["SKILL.md", "template.md"]);
    expect(first.problems.map((p) => p.name)).toEqual(["Bad Name"]);
    const head1 = git(bare, "rev-parse", "main").trim();
    expect(first.commit).toBe(head1);
    // Merged later: the next read lists it, no restart.
    git(seed, "checkout", "main");
    put(seed, ".claude/skills/pdf/SKILL.md", md("pdf", "Fill PDF forms."));
    git(seed, "add", "-A");
    git(seed, "commit", "-m", "pdf");
    git(seed, "push", "origin", "HEAD:main");
    const second = await repo.read(project);
    expect(second.skills.map((s) => s.name)).toEqual(["pdf", "release-notes"]);
    expect(second.commit).not.toBe(head1);
    // GitHub out of reach: the copy's last fetch is read as it was.
    const offline = new RepoSkills({
      cacheRoot: join(root, "cache"),
      ports: {
        copy: async () => ({ dir: copy, base: "main" }),
        fetch: async () => {
          throw new Error("unreachable");
        },
        withCopy: (_id, fn) => fn(copy),
      },
    });
    expect((await offline.read(project)).skills.map((s) => s.name)).toEqual([
      "pdf",
      "release-notes",
    ]);
  });
});

function entry(over: Partial<SkillEntry> & { name: string }): SkillEntry {
  return {
    key: `repo:p1:${over.name}`,
    description: `${over.name} skill`,
    version: "abc1234",
    origin: "repository",
    projectId: "p1",
    enabled: true,
    uses: [{ project: "p1", agents: "all" }],
    folder: "/x",
    files: ["SKILL.md"],
    problem: null,
    note: null,
    source: null,
    ...over,
  };
}

describe("skills-run, SK: Use in and a run's set (SK-1, SK-5)", () => {
  const choices = agentChoices(["coder", "tester"]);
  it("says where a skill is used in words, names not ids", () => {
    const name = (id: string) => (id === "p1" ? "Invoices" : null);
    // skills-agents (W8j-skdoc-cloudrunner): a line that names a specialist says the cloud
    // runner's tasks use none; one that names only the project manager, chat or critic does not.
    expect(usedInLine([{ project: "p1", agents: "all" }], name, choices)).toBe(
      "Invoices: every agent (not on the cloud runner yet)",
    );
    expect(
      usedInLine(
        [{ project: "p1", agents: ["planning", "chat", "coder", "tester"] }],
        name,
        choices,
      ),
    ).toBe("Invoices: every agent but the critic (not on the cloud runner yet)");
    expect(usedInLine([{ project: "all", agents: ["coder", "critic"] }], name, choices)).toBe(
      "All projects: the coder and the critic (not on the cloud runner yet)",
    );
    expect(usedInLine([{ project: "all", agents: ["chat", "critic"] }], name, choices)).toBe(
      "All projects: the chat and the critic",
    );
    expect(usedInLine([], name, choices)).toBe("Not used by any agent yet.");
  });

  it("a run's set: on, used here by this agent, declared, repository over fetched, at most 20", () => {
    const entries = [
      entry({ name: "a" }),
      entry({ name: "b", uses: [{ project: "p1", agents: ["coder"] }] }),
      entry({ name: "c", uses: [{ project: "p1", agents: ["writer"] }] }),
      entry({ name: "off", enabled: false }),
      entry({ name: "broken", problem: "x", folder: null }),
      entry({
        name: "a",
        key: "ext-1",
        origin: "fetched",
        projectId: null,
        uses: [{ project: "all", agents: "all" }],
        source: "github.com/acme/skills",
      }),
    ];
    const coder = resolveRunSkills(entries, {
      projectId: "p1",
      agent: "coder",
      agentLabel: "Coder",
      declared: null,
    });
    expect(coder.skills.map((s) => [s.name, s.origin])).toEqual([
      ["a", "repository"],
      ["b", "repository"],
    ]);
    expect(coder.dropped.map((d) => d.line)).toEqual([
      "The a skill you added from github.com/acme/skills is left out: this project's repository has its own a skill.",
    ]);
    expect(
      resolveRunSkills(entries, {
        projectId: "p1",
        agent: "writer",
        agentLabel: "Writer",
        declared: null,
      }).skills.map((s) => s.name),
    ).toEqual(["a", "c"]);
    expect(
      resolveRunSkills(entries, {
        projectId: "q",
        agent: "coder",
        agentLabel: "Coder",
        declared: null,
      }).skills.map((s) => s.name),
    ).toEqual(["a"]);
    expect(
      resolveRunSkills(entries, {
        projectId: "p1",
        agent: "coder",
        agentLabel: "Coder",
        declared: [],
      }).skills,
    ).toEqual([]);
    const retry = resolveRunSkills(entries, {
      projectId: "p1",
      agent: "tester",
      agentLabel: "the tester",
      declared: ["a", "b"],
    });
    expect(retry.skills.map((s) => s.name)).toEqual(["a"]);
    expect(retry.dropped.at(-1)?.line).toBe(
      "b is not switched on for the tester, which this task now goes to.",
    );
    // W8j-sg-skillreadwait (ADR 0124 amendment "one read per run"): the same set from one call
    // over the same entries, the planned coder's set taken from them first.
    expect(
      resolveRunSkillsFor(entries, {
        projectId: "p1",
        agent: "tester",
        agentLabel: "the tester",
        planned: "coder",
      }),
    ).toEqual(retry);
    expect(
      resolveRunSkillsFor(entries, {
        projectId: "p1",
        agent: "coder",
        agentLabel: "Coder",
        planned: null,
      }),
    ).toEqual(coder);
    expect(
      resolveRunSkillsFor(entries, {
        projectId: "p1",
        agent: "coder",
        agentLabel: "Coder",
        planned: "coder",
      }),
    ).toEqual(coder);
    const many = Array.from({ length: 22 }, (_, i) =>
      entry({ name: `s${String(i).padStart(2, "0")}` }),
    );
    const capped = resolveRunSkills(many, {
      projectId: "p1",
      agent: "coder",
      agentLabel: "Coder",
      declared: null,
    });
    expect(capped.skills).toHaveLength(20);
    expect(capped.dropped.at(-1)?.line).toBe(
      "s20 and s21 are left out of this run: a run lists at most 20 skills.",
    );
    expect(sessionSkills(entries, "p1").map((s) => s.name)).toEqual(["a", "b", "c"]);
  });

  it("the listing's tokens are 0 for none and the section's count otherwise", () => {
    expect(listingTokens([])).toBe(0);
    expect(listingTokens([{ name: "a", description: "x".repeat(400) }])).toBeGreaterThan(100);
  });
});

/**
 * skills-agents (W8j-skrun-useinnames, W8j-skrv-labelcase, W8j-skdoc-afterstartline): Use in
 * names each agent one way, the way the rest of the app does; a name that is no agent is
 * refused with the agents there are and is never said to use a skill; and the session log says
 * what the person did to a skill a session did not hold at its start.
 */
describe("skills-agents, SK: Use in's names and the after-start line (W8j-skrun-useinnames, W8j-skrv-labelcase, W8j-skdoc-afterstartline)", () => {
  const registry = readdirSync(join(process.cwd(), "evals", "registry", "specialists"));
  const choices = agentChoices(registry);
  const name = (id: string) => (id === "p1" ? "Invoices" : null);

  it("every registry specialist is named as the cards name it, one form ('the coder', 'the writer'), then the project manager, the chat and the critic", () => {
    expect(registry).toContain("writer-marketing");
    expect(choices.map((c) => c.label)).toEqual([
      ...[...registry].sort().map((s) => `the ${saidByName(s)}`),
      "the project manager",
      "the chat",
      "the critic",
    ]);
    expect(choices.find((c) => c.id === "writer-marketing")?.label).toBe("the writer");
    expect(choices.find((c) => c.id === "ops-deploy")?.label).toBe("the deployment specialist");
    // Before: "Coder", "Writer marketing" beside "the critic".
    for (const c of choices) expect(c.label).toMatch(/^the [a-z][a-z ]*$/);
    const all = choices.map((c) => c.id);
    expect(
      usedInLine([{ project: "p1", agents: all.filter((id) => id !== "coder") }], name, choices),
    ).toBe("Invoices: every agent but the coder (not on the cloud runner yet)");
    expect(
      usedInLine([{ project: "p1", agents: ["writer-marketing", "critic"] }], name, choices),
    ).toBe("Invoices: the writer and the critic (not on the cloud runner yet)");
  });

  it("a name that is no agent ('writer') is refused with the agents there are, and a stored one is never said", () => {
    const two = agentChoices(["coder", "writer-marketing"]);
    expect(skillUsesRefusal([{ project: "p1", agents: ["writer"] }], name, two)).toBe(
      '"writer" is not one of your agents; they are the coder, the writer, the project manager, the chat and the critic.',
    );
    expect(
      skillUsesRefusal([{ project: "p1", agents: ["coder", "writer-marketing"] }], name, two),
    ).toBeNull();
    // A row stored before the check (or a specialist since removed): its name is not an agent,
    // so no run uses it and the line never says it does.
    expect(usedInLine([{ project: "p1", agents: ["writer"] }], name, two)).toBe(
      "Invoices: no agent",
    );
    expect(usedInLine([{ project: "p1", agents: ["writer", "coder"] }], name, two)).toBe(
      "Invoices: the coder (not on the cloud runner yet)",
    );
  });

  it("the after-start line says what the person did: switched on, added to the repository or the folder, added from elsewhere, or set to be used by the agent", () => {
    const row = (tool: string, input: Record<string, unknown>) => ({
      tool,
      input_summary: JSON.stringify(input),
    });
    const key = "repo:p1:release-notes";
    expect(afterSessionCauseOf([], key)).toBe("added");
    expect(afterSessionCauseOf([row("skills.uses", { key, name: "release-notes" })], key)).toBe(
      "agent",
    );
    expect(
      afterSessionCauseOf(
        [
          row("skills.uses", { key, name: "release-notes" }),
          row("skills.enable", { key, name: "release-notes" }),
        ],
        key,
      ),
    ).toBe("switched_on");
    expect(afterSessionCauseOf([row("extensions.enable", { extensionId: "ext-1" })], "ext-1")).toBe(
      "switched_on",
    );
    // Another skill's rows say nothing about this one.
    expect(afterSessionCauseOf([row("skills.enable", { key: "repo:p1:pdf" })], key)).toBe("added");
    const tail = "after this session started; it is used from the next session.";
    expect(skillAfterSessionLine("release-notes", "switched_on")).toBe(
      `release-notes was switched on ${tail}`,
    );
    expect(skillAfterSessionLine("check-links", "added", { origin: "repository" })).toBe(
      `check-links was added to this project's repository ${tail}`,
    );
    expect(skillAfterSessionLine("check-links", "added", { origin: "folder" })).toBe(
      `check-links was added to this project's folder ${tail}`,
    );
    expect(skillAfterSessionLine("pdf", "added", { origin: "fetched" })).toBe(
      `pdf was added ${tail}`,
    );
    expect(skillAfterSessionLine("pdf", "agent", { agentLabel: "the coder" })).toBe(
      `pdf was set to be used by the coder ${tail}`,
    );
  });
});

describe("skills-run, SK: use_skill (SK-1, SK-2)", () => {
  function ctxOf(h: ReturnType<typeof harness>, token: ReturnType<typeof issue>): RunContext {
    return {
      token,
      budget: budget("sess-1", 5_000_000, h.clock),
      signal: new AbortController().signal,
      runDeadlineMs: h.clock.now() + 60_000,
      phase: "work",
      model: "fake-haiku",
      provider: "fake",
      billingSourceId: "bs-1",
      approvals: new Set(),
    };
  }

  it("the model reads its exact description; the hooks refuse a skill outside the token and one switched off", async () => {
    expect(USE_SKILL_DESCRIPTION).toBe(
      "Read one of the skills listed in your brief under 'Skills you may use': its SKILL.md instructions, or one of its files. Give the skill's name; to read one of its files instead, also give the file's path as the skill lists it.",
    );
    const h = harness();
    let on = true;
    const book = new RunSkillBook();
    const tool = useSkillTool({ book, switchedOn: async () => on });
    const token = issue(h, { allowedTools: ["use_skill"], allowedSkills: ["release-notes@abc"] });
    const c = ctxOf(h, token);
    await expect(h.hooks.beforeToolCall(c, tool, { name: "pdf" })).rejects.toMatchObject({
      code: "skill_not_allowed",
      message: "pdf is not one of this run's skills",
    });
    expect(h.audit.entries.at(-1)).toMatchObject({
      tool: "use_skill",
      allowed: false,
      deniedReason: "skill_not_allowed: pdf is not one of this run's skills",
    });
    const ok = await h.hooks.beforeToolCall(c, tool, { name: "release-notes" });
    expect(ok.allowed).toBe(true);
    on = false;
    await expect(h.hooks.beforeToolCall(c, tool, { name: "release-notes" })).rejects.toMatchObject({
      code: "skill_not_allowed",
      message: "release-notes was switched off while this task ran",
    });
  });

  it("reads SKILL.md with its files listed, or one listed file; nothing else, and no untrusted mark", async () => {
    const d = tmp();
    put(d, "SKILL.md", md("pdf", "Fill PDF forms."));
    put(d, "forms.md", "Field names.\n");
    put(d, "notes.md", "not kept by the reader");
    const book = new RunSkillBook();
    book.set("run-1", [{ name: "pdf", version: "1", folder: d, files: ["SKILL.md", "forms.md"] }]);
    const tool = useSkillTool({ book, switchedOn: async () => true });
    const base = {
      runId: "run-1",
      sessionId: "s",
      agentId: "a",
      humanId: "h",
      allowedPaths: [],
      signal: new AbortController().signal,
    };
    const read = await tool.execute({ name: "pdf" }, base);
    expect(read.content).toContain("Do the thing.");
    expect(read.content.endsWith("Files in this skill:\n- forms.md")).toBe(true);
    expect(read.untrusted).toBeUndefined();
    expect((await tool.execute({ name: "pdf", file: "forms.md" }, base)).content).toBe(
      "Field names.\n",
    );
    const refused = await tool.execute({ name: "pdf", file: "../notes.md" }, base);
    expect(refused.isError).toBe(true);
    expect((await tool.execute({ name: "pdf", file: "notes.md" }, base)).isError).toBe(true);
    expect((await tool.execute({ name: "pdf" }, { ...base, runId: "run-2" })).isError).toBe(true);
  });
});
