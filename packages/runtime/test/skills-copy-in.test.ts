import { execFileSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { MemoryGitHost } from "@forerunner/capabilities";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import { relative, toPosix } from "@forerunner/platform/paths";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, describe, expect, it } from "vitest";
import { claudeCodeToolNames } from "../src/agent/cc-tools.ts";
import type { QueryLike, SdkServerTool, SdkToolServerFactory } from "../src/agent/sdk.ts";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { SessionBudget } from "../src/enforcement/budget.ts";
import type { ModelProvider } from "../src/provider/types.ts";
import { planItemFor } from "../src/session/executor.ts";
import { SECRET_NAMES } from "../src/setup/wizard.ts";
import {
  NO_SKILL_COMMANDS_LINE,
  SKILLS_COPY_DIR,
  SkillCopies,
  skillScriptsLine,
} from "../src/skills/copy-in.ts";
import { inOtherRunsCopy, runCopyKey } from "../src/skills/copy-path.ts";
import { removeHomes, ScriptedProvider, settleSessions } from "./helpers.ts";

/**
 * skills-find (SK-8; ADR 0124 amendment 2026-12-05): a run's skills in its working folder, so
 * their scripts can run where the run may run commands. A fetched skill pdf (SKILL.md and
 * scripts/hello.sh) is on for the coder in Invoices, a project without a repository (its runs
 * work in the project's workspace folder). On an API key the run's command runs in the sandbox
 * lease and reads the copied script; on a subscription Claude Code's Bash is offered only with
 * sdk.hostCommands on, and by default the run is told exactly that it cannot run the scripts.
 * The copy is files (never a link), only while the run runs, and a copy a crash left behind goes
 * at the next start. The stand-in model is a ScriptedProvider or a fake `query`; nothing is
 * spawned but the sandbox stand-in's one command.
 */
const REGISTRY = join(process.cwd(), "evals", "registry");
const OAUTH = ["sk-ant-oat01-", "skillscopy", "0".repeat(40)].join(""); // not-a-secret
const homes: string[] = [];
const runtimes: RuntimeApp[] = [];

afterAll(async () => {
  for (const rt of runtimes) {
    await settleSessions(rt);
    await rt.close();
  }
  removeHomes(homes);
});

const SKILL_MD =
  "---\nname: pdf\ndescription: Fill PDF forms.\nlicense: Apache-2.0\n---\nRun scripts/hello.sh.\n";
const SCRIPT = "echo hello from pdf\n";

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@x", ...args], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

const NOTES_MD =
  "---\nname: release-notes\ndescription: Write release notes.\nlicense: Apache-2.0\n---\nList what changed.\n";

/**
 * A bare repository holding skills/pdf (SKILL.md and scripts/hello.sh) and
 * skills/release-notes (SKILL.md), the person's source.
 */
function teamSkills(home: string): string {
  const work = join(home, "team-skills-work");
  mkdirSync(join(work, "skills", "pdf", "scripts"), { recursive: true });
  writeFileSync(join(work, "skills", "pdf", "SKILL.md"), SKILL_MD);
  writeFileSync(join(work, "skills", "pdf", "scripts", "hello.sh"), SCRIPT);
  mkdirSync(join(work, "skills", "release-notes"), { recursive: true });
  writeFileSync(join(work, "skills", "release-notes", "SKILL.md"), NOTES_MD);
  git(work, "init", "-q", "-b", "main");
  git(work, "add", "-A");
  git(work, "commit", "-q", "-m", "skills");
  const bare = join(home, "team-skills.git");
  git(home, "clone", "-q", "--bare", work, bare);
  return bare;
}

async function world(
  over: {
    sdkQuery?: QueryLike;
    toolServer?: SdkToolServerFactory;
    hostCommands?: boolean;
    script?: ConstructorParameters<typeof ScriptedProvider>[0];
    /** The model for every run instead of the scripted one (two runs at once). */
    provider?: ModelProvider;
    /** release-notes on for the writer in Invoices too. */
    writerSkill?: boolean;
  } = {},
) {
  const clock = new SimulatedClock("2026-12-05T09:00:00Z");
  const home = mkdtempSync(join(tmpdir(), "fr-skills-copy-"));
  homes.push(home);
  const dirs = appDirs({ env: { FORERUNNER_HOME: home } });
  mkdirSync(dirs.config, { recursive: true });
  const provider = new ScriptedProvider(
    over.script ?? [
      { tools: [{ name: "use_skill", input: { name: "pdf" } }] },
      { text: "Done. Lesson: none." },
    ],
    clock,
  );
  const rt = await composeRuntime({
    env: { FORERUNNER_HOME: home, FORERUNNER_PLAN_USD_MONTHLY: "100" },
    dirs,
    config: null,
    clock,
    stateUrl: "sqlite::memory:",
    vault: new MemoryVault(over.sdkQuery ? { [SECRET_NAMES.anthropicOauth]: OAUTH } : {}),
    provider: over.provider ?? provider,
    gitHost: new MemoryGitHost("alice"),
    registryDir: REGISTRY,
    data: { gitRemoteBase: "http://127.0.0.1:9" },
    identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
    appVersion: "1.0.0",
    sandboxDetection: { engine: "none", reason: "test: no engine", checkedAt: clock.nowIso() },
    startServices: false,
    ...(over.hostCommands ? { billing: { hostCommands: true } } : {}),
    ...(over.sdkQuery ? { sdkQuery: over.sdkQuery } : {}),
    ...(over.toolServer ? { sdkToolServer: over.toolServer } : {}),
  });
  runtimes.push(rt);
  const invoices = await rt.store.project.insert({ name: "Invoices", goal: "g", repos: [] });
  const library = rt.skills.library;
  const added = await library.addSource(teamSkills(home), "skills");
  await library.fetch({
    sourceId: added.id,
    folder: "pdf",
    uses: [{ project: invoices.id, agents: ["coder"] }],
  });
  if (over.writerSkill)
    await library.fetch({
      sourceId: added.id,
      folder: "release-notes",
      uses: [{ project: invoices.id, agents: ["writer-marketing"] }],
    });
  return { rt, clock, provider, home, dirs, projectId: invoices.id };
}

type World = Awaited<ReturnType<typeof world>>;

/** The working folder the run's command printed before the script's text. */
function commandCwd(provider: ScriptedProvider): string {
  for (const text of sentTexts(provider)) {
    const m = /cwd=([^|]+)\|echo hello from pdf/.exec(text);
    if (m?.[1]) return m[1];
  }
  return "";
}

/** Every text the model was sent (messages, tool results), as the model read it. */
function sentTexts(provider: ScriptedProvider): string[] {
  const out: string[] = [];
  const walk = (v: unknown): void => {
    if (typeof v === "string") out.push(v);
    else if (Array.isArray(v)) for (const x of v) walk(x);
    else if (v && typeof v === "object") for (const x of Object.values(v)) walk(x);
  };
  walk(provider.calls.map((c) => c.messages));
  return out;
}

async function runCoder(w: World) {
  return runAs(w, "coder", "Fill the form");
}

async function runAs(w: World, specialist: string, title: string) {
  const { rt, clock, projectId } = w;
  const task = await rt.store.task.insert({
    project_id: projectId,
    title,
    outcome: "the form is filled",
    acceptance_criteria: ["the form is filled"],
    risk_tier: 1,
    status: "in_progress",
    priority: 5,
    specialist,
    budget_usd_micro: 500_000,
    reason: "seed",
  });
  const session = await rt.store.session.insert({
    agent_id: rt.agent.id,
    project_id: projectId,
    trigger: "manual",
    status: "running",
    runner: "pc",
  });
  const grant = await rt.sessionGrant(projectId);
  const token = rt.tokens.issue({
    runId: `run-session-${task.id}`,
    sessionId: session.id,
    agentId: rt.agent.id,
    ownerHumanId: rt.human.id,
    projectId,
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
  const result = await rt.executor.execute({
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
  return { task, result };
}

/** The skills copy folder of the task's (only) run, as use_skill names it. */
async function copyRelOf(w: World, taskId: string, skill: string): Promise<string> {
  const [run] = await w.rt.store.run.forTask(taskId);
  return `${SKILLS_COPY_DIR}/${runCopyKey(run?.id ?? "")}/${skill}`;
}

/** A fake `query` that reads pdf with use_skill and looks at its working folder meanwhile. */
function sdkWorld() {
  const served: SdkServerTool[][] = [];
  const seen: { read: string; script: string | null; link: boolean | null; cwd: string }[] = [];
  const calls: Record<string, unknown>[] = [];
  const toolServer: SdkToolServerFactory = async (name, tools) => {
    served.push(tools);
    return { name };
  };
  const q: QueryLike = ({ options }) => {
    calls.push(options ?? {});
    const tools = served.at(-1) ?? [];
    const cwd = String(options?.cwd ?? "");
    return (async function* () {
      yield { type: "system", subtype: "init", session_id: "sdk-1" };
      const skill = tools.find((t) => t.name === "use_skill");
      if (skill) {
        const out = await skill.handler({ name: "pdf" });
        const read = out.content[0]?.text ?? "";
        const named = /Its files are also in (\S+) in your working folder/.exec(read)?.[1];
        const script = join(
          cwd,
          ...(named ?? `${SKILLS_COPY_DIR}/pdf`).split("/"),
          "scripts",
          "hello.sh",
        );
        seen.push({
          read: out.content[0]?.text ?? "",
          script: existsSync(script) ? readFileSync(script, "utf8") : null,
          link: existsSync(script) ? lstatSync(script).isSymbolicLink() : null,
          cwd,
        });
      }
      yield {
        type: "assistant",
        message: {
          content: [{ type: "text", text: "Done. Lesson: none." }],
          usage: { input_tokens: 100, output_tokens: 20 },
        },
      };
      yield {
        type: "result",
        subtype: "success",
        is_error: false,
        result: "Done. Lesson: none.",
        total_cost_usd: 0.001,
      };
    })();
  };
  return { q, toolServer, seen, calls };
}

describe("skills-find, SK-8: a run's skills in its working folder, for their scripts", () => {
  it("on an API key the copy is in the workspace while the run runs, its command reads the script in the sandbox, and it is gone after", async () => {
    const w = await world({
      script: [
        { tools: [{ name: "use_skill", input: { name: "pdf" } }] },
        {
          tools: [
            {
              name: "run_command",
              input: {
                argv: [
                  process.execPath,
                  "-e",
                  // The run's own folder under .forerunner-skills (its run key), and what git
                  // says of the working folder while the copy is in it.
                  "const fs=require('node:fs');const k=fs.readdirSync('.forerunner-skills')[0];let st='';try{st=require('node:child_process').execFileSync('git',['status','--porcelain','--untracked-files=all'],{encoding:'utf8'})}catch(e){st='git failed'}process.stdout.write('status=['+st+']|cwd='+process.cwd()+'|'+fs.readFileSync('.forerunner-skills/'+k+'/pdf/scripts/hello.sh','utf8'))",
                ],
              },
            },
          ],
        },
        { text: "Done. Lesson: none." },
      ],
    });
    const { task, result } = await runCoder(w);
    expect(result.outcome).toBe("done");
    const sent = sentTexts(w.provider);
    // use_skill named the run's own folder and that its scripts can run there.
    const rel = await copyRelOf(w, task.id, "pdf");
    expect(rel).toMatch(/^\.forerunner-skills\/[A-Za-z0-9._-]+\/pdf$/);
    const read = sent.find((t) => t.startsWith(SKILL_MD) && t.includes("Files in this skill:"));
    expect(read?.endsWith(`\n\n${skillScriptsLine(rel)}`)).toBe(true);
    // skills-agents (W8j-skfind-gitexclude): while the copy is in the working folder, git
    // status there shows nothing of it (the folder's info/exclude keeps it out).
    const status = sent
      .map((t) => /status=\[([^\]]*)\]\|cwd=/.exec(t)?.[1])
      .find((x) => x !== undefined);
    expect(status).toBeDefined();
    expect(status).not.toContain("git failed");
    expect(status).not.toContain(SKILLS_COPY_DIR);
    // The command ran in the run's working folder and read the copied script.
    expect(sent.some((t) => t.includes("|echo hello from pdf"))).toBe(true);
    // Gone after the run, and never committed in the workspace; no copy is recorded any more.
    const cwd = commandCwd(w.provider);
    expect(cwd).not.toBe("");
    expect(existsSync(join(cwd, SKILLS_COPY_DIR))).toBe(false);
    expect(git(cwd, "log", "--all", "--name-only", "--format=")).not.toContain(SKILLS_COPY_DIR);
    expect(readFileSync(join(cwd, ".git", "info", "exclude"), "utf8")).toContain(
      `/${SKILLS_COPY_DIR}/`,
    );
    expect(JSON.parse(readFileSync(join(w.dirs.data, "skill-copies.json"), "utf8"))).toEqual([]);
  });

  it("on a subscription with commands off (the default) the run is told exactly that it cannot run the scripts, and nothing is copied", async () => {
    const sdk = sdkWorld();
    const w = await world({ sdkQuery: sdk.q, toolServer: sdk.toolServer });
    await runCoder(w);
    expect(sdk.calls.at(-1)?.allowedTools).not.toContain("Bash");
    const seen = sdk.seen.at(-1);
    expect(seen?.read).toContain("Run scripts/hello.sh.");
    expect(seen?.read.endsWith(`\n\n${NO_SKILL_COMMANDS_LINE}`)).toBe(true);
    expect(NO_SKILL_COMMANDS_LINE).toBe(
      "This run cannot run the skill's scripts here: commands are not offered to Claude Code on this computer; you can still read its text and files.",
    );
    expect(seen?.script).toBeNull();
  });

  it("on a subscription with sdk.hostCommands on the copy is files in the run's folder while it runs, use_skill names it, and it is gone after", async () => {
    const sdk = sdkWorld();
    const w = await world({ sdkQuery: sdk.q, toolServer: sdk.toolServer, hostCommands: true });
    const { task } = await runCoder(w);
    expect(sdk.calls.at(-1)?.allowedTools).toContain("Bash");
    const seen = sdk.seen.at(-1);
    const rel = await copyRelOf(w, task.id, "pdf");
    expect(seen?.read.endsWith(`\n\n${skillScriptsLine(rel)}`)).toBe(true);
    expect(seen?.script).toBe(SCRIPT);
    expect(seen?.link).toBe(false);
    expect(existsSync(join(seen?.cwd ?? "", SKILLS_COPY_DIR))).toBe(false);
  });

  it("a copy a crash left behind goes at the next start, and a record naming any other folder removes nothing", async () => {
    const root = mkdtempSync(join(tmpdir(), "fr-skills-copy-crash-"));
    homes.push(root);
    const record = join(root, "data", "skill-copies.json");
    const work = join(root, "work");
    const skill = join(root, "pdf");
    mkdirSync(join(skill, "scripts"), { recursive: true });
    writeFileSync(join(skill, "SKILL.md"), SKILL_MD);
    writeFileSync(join(skill, "scripts", "hello.sh"), SCRIPT);
    const before = new SkillCopies({ recordFile: record });
    const copied = before.copyIn(
      work,
      [{ name: "pdf", folder: skill, files: ["SKILL.md", "scripts/hello.sh"] }],
      "run-1",
    );
    expect(copied.rel).toEqual({ pdf: ".forerunner-skills/run-1/pdf" });
    expect(
      readFileSync(join(work, SKILLS_COPY_DIR, "run-1", "pdf", "scripts", "hello.sh"), "utf8"),
    ).toBe(SCRIPT);
    // The daemon dies here. A record entry that is not a skills copy is never removed.
    const keep = join(root, "keep");
    mkdirSync(keep);
    const held = JSON.parse(readFileSync(record, "utf8")) as string[];
    writeFileSync(record, JSON.stringify([...held, keep]));
    const after = new SkillCopies({ recordFile: record });
    expect(after.sweep()).toEqual([join(work, SKILLS_COPY_DIR, "run-1")]);
    expect(existsSync(join(work, SKILLS_COPY_DIR))).toBe(false);
    expect(existsSync(keep)).toBe(true);
    expect(JSON.parse(readFileSync(record, "utf8"))).toEqual([]);
  });
});

describe("skills-find, SK-8: the copy itself", () => {
  it("is the folder NEVER_PUSHED names, holds files only (a link in the skill is never followed), and one run's removal leaves another run's copy in the same folder", async () => {
    const { NEVER_PUSHED, SKILLS_DIR } = await import("@forerunner/capabilities");
    expect(SKILLS_COPY_DIR).toBe(SKILLS_DIR);
    expect(NEVER_PUSHED).toContain(SKILLS_COPY_DIR);
    const root = mkdtempSync(join(tmpdir(), "fr-skills-copy-unit-"));
    homes.push(root);
    const skill = join(root, "pdf");
    mkdirSync(join(skill, "scripts"), { recursive: true });
    writeFileSync(join(skill, "SKILL.md"), SKILL_MD);
    writeFileSync(join(skill, "scripts", "hello.sh"), SCRIPT);
    const secret = join(root, "outside.txt");
    writeFileSync(secret, "not the skill's\n");
    let linked = true;
    try {
      symlinkSync(secret, join(skill, "scripts", "link.txt"));
    } catch {
      linked = false; // Windows without the right to make links: the rest still holds.
    }
    const copies = new SkillCopies({ recordFile: join(root, "data", "skill-copies.json") });
    const work = join(root, "work");
    const files = ["SKILL.md", "scripts/hello.sh", ...(linked ? ["scripts/link.txt"] : [])];
    const one = copies.copyIn(work, [{ name: "pdf", folder: skill, files }], "run-a");
    const two = copies.copyIn(work, [{ name: "pdf", folder: skill, files }], "run-b");
    const copied = join(work, SKILLS_COPY_DIR, "run-b", "pdf", "scripts", "hello.sh");
    expect(lstatSync(copied).isFile()).toBe(true);
    expect(existsSync(join(work, SKILLS_COPY_DIR, "run-b", "pdf", "scripts", "link.txt"))).toBe(
      false,
    );
    copies.remove(one);
    expect(existsSync(join(work, SKILLS_COPY_DIR, "run-a"))).toBe(false);
    expect(readFileSync(copied, "utf8")).toBe(SCRIPT);
    copies.remove(two);
    expect(existsSync(join(work, SKILLS_COPY_DIR))).toBe(false);
  });

  // Review of c0f4b8ab: a repository's tree can track `.forerunner-skills` as a link (a run in
  // the sandbox can also leave one), so the working folder holds it before a run copies in.
  // Before: the copy removed `<link's target>/<run key>` whole and wrote the skill's files
  // there, and the removal at the run's end (or the sweep at the next start) removed it again.
  // A junction is a link here too, and Windows makes one without any right.
  it("copies nothing and removes nothing through a link at .forerunner-skills, at the copy, at the run's end and at the next start", () => {
    const root = mkdtempSync(join(tmpdir(), "fr-skills-copy-link-"));
    homes.push(root);
    const skill = join(root, "pdf");
    mkdirSync(skill, { recursive: true });
    writeFileSync(join(skill, "SKILL.md"), SKILL_MD);
    const outside = join(root, "outside");
    mkdirSync(join(outside, "run-a"), { recursive: true });
    writeFileSync(join(outside, "run-a", "keep.txt"), "the person's\n");
    mkdirSync(join(outside, "run-b"));
    writeFileSync(join(outside, "run-b", "keep.txt"), "the person's\n");
    const listed = () =>
      readdirSync(outside, { recursive: true, encoding: "utf8" })
        .map((p) => p.replace(/\\/g, "/"))
        .sort();
    const before = listed();
    const record = join(root, "data", "skill-copies.json");
    const copies = new SkillCopies({ recordFile: record });
    const pdf = [{ name: "pdf", folder: skill, files: ["SKILL.md"] }];
    // A link before the copy: refused with the reason, nothing recorded.
    const work = join(root, "work");
    mkdirSync(work);
    symlinkSync(outside, join(work, SKILLS_COPY_DIR), "junction");
    let refused: Error | null = null;
    try {
      copies.copyIn(work, pdf, "run-a");
    } catch (e) {
      refused = e as Error;
    }
    expect(listed()).toEqual(before);
    expect(refused?.message).toBe(
      "`.forerunner-skills` in the working folder is a link, and Forerunner copies nothing through a link",
    );
    // A link made after the copy (by the run): the end's removal and the next start's sweep
    // remove the link at most, never what it points to.
    const work2 = join(root, "work2");
    const copied = copies.copyIn(work2, pdf, "run-b");
    const crashed = copies.copyIn(work2, pdf, "run-b-2");
    rmSync(join(work2, SKILLS_COPY_DIR), { recursive: true, force: true });
    symlinkSync(outside, join(work2, SKILLS_COPY_DIR), "junction");
    mkdirSync(join(outside, "run-b-2"));
    writeFileSync(join(outside, "run-b-2", "keep.txt"), "the person's\n");
    const withCrashed = listed();
    copies.remove(copied);
    expect(listed()).toEqual(withCrashed);
    expect(new SkillCopies({ recordFile: record }).sweep()).toEqual([]);
    expect(listed()).toEqual(withCrashed);
    expect(crashed.root).toBe(join(work2, SKILLS_COPY_DIR, "run-b-2"));
  });
});

/**
 * skills-agents (W8j-skfind-copyshared, W8j-skfind-gitexclude): each run's skills copy is its
 * own, and git never shows it. D10: each agent gets only the skills it was given.
 */
describe("skills-agents: one skills copy per run, never in git status", () => {
  it("two runs in one working folder each copy into their own folder; each holds only its skills", () => {
    const root = mkdtempSync(join(tmpdir(), "fr-skills-copy-runs-"));
    homes.push(root);
    const pdf = join(root, "pdf");
    mkdirSync(join(pdf, "scripts"), { recursive: true });
    writeFileSync(join(pdf, "SKILL.md"), SKILL_MD);
    writeFileSync(join(pdf, "scripts", "hello.sh"), SCRIPT);
    const notes = join(root, "release-notes");
    mkdirSync(notes, { recursive: true });
    writeFileSync(join(notes, "SKILL.md"), NOTES_MD);
    const copies = new SkillCopies({ recordFile: join(root, "data", "skill-copies.json") });
    const work = join(root, "workspace");
    const coder = copies.copyIn(
      work,
      [{ name: "pdf", folder: pdf, files: ["SKILL.md", "scripts/hello.sh"] }],
      "run-coder",
    );
    const writer = copies.copyIn(
      work,
      [{ name: "release-notes", folder: notes, files: ["SKILL.md"] }],
      "run-writer",
    );
    const listAll = (dir: string): string[] => {
      const out: string[] = [];
      const walk = (d: string): void => {
        for (const e of readdirSync(d, { withFileTypes: true })) {
          const f = join(d, e.name);
          if (e.isDirectory()) walk(f);
          else out.push(toPosix(relative(dir, f)));
        }
      };
      walk(dir);
      return out.sort();
    };
    expect(listAll(writer.root)).toEqual(["release-notes/SKILL.md"]);
    expect(listAll(coder.root)).toEqual(["pdf/SKILL.md", "pdf/scripts/hello.sh"]);
    expect(writer.rel).toEqual({ "release-notes": ".forerunner-skills/run-writer/release-notes" });
    // The hooks' rule: the coder's copy is another run's for the writer, its own is not.
    expect(inOtherRunsCopy(join(coder.root, "pdf", "SKILL.md"), "run-writer")).toBe(true);
    expect(inOtherRunsCopy(".forerunner-skills/run-coder/pdf/SKILL.md", "run-writer")).toBe(true);
    expect(inOtherRunsCopy(join(writer.root, "release-notes", "SKILL.md"), "run-writer")).toBe(
      false,
    );
    expect(inOtherRunsCopy(join(work, "notes.md"), "run-writer")).toBe(false);
    copies.remove(coder);
    copies.remove(writer);
    expect(existsSync(join(work, SKILLS_COPY_DIR))).toBe(false);
  });

  it("a coder and a writer run at the same time in one project with no repository: the writer lists none of the coder's skill files, its read of one is refused, and use_skill refuses pdf", async () => {
    const clock = new SimulatedClock("2026-12-05T09:00:00Z");
    let coderTaskId = "";
    let w!: World;
    const coderModel = new ScriptedProvider(
      [{ tools: [{ name: "use_skill", input: { name: "pdf" } }] }, { text: "Done. Lesson: none." }],
      clock,
    );
    let writerModel: ScriptedProvider | null = null;
    let writerRun: Promise<unknown> | null = null;
    let inWriter = false;
    const router: ModelProvider = {
      name: "fake",
      listModels: () => coderModel.listModels(),
      countTokens: (t: string) => coderModel.countTokens(t),
      async *stream(req) {
        if (inWriter && writerModel) {
          yield* writerModel.stream(req);
          return;
        }
        // The coder has read pdf (its copy is in the workspace): the writer runs now, whole.
        if (coderModel.calls.length === 1 && !writerRun) {
          const coderRel = await copyRelOf(w, coderTaskId, "pdf");
          writerModel = new ScriptedProvider(
            [
              { tools: [{ name: "list_dir", input: { path: ".", depth: 3 } }] },
              { tools: [{ name: "list_dir", input: { path: SKILLS_COPY_DIR, depth: 3 } }] },
              { tools: [{ name: "read_file", input: { path: `${coderRel}/SKILL.md` } }] },
              { tools: [{ name: "use_skill", input: { name: "pdf" } }] },
              { tools: [{ name: "use_skill", input: { name: "release-notes" } }] },
              { text: "Done. Lesson: none." },
            ],
            clock,
          );
          inWriter = true;
          writerRun = runAs(w, "writer-marketing", "Write the notes");
          await writerRun;
          inWriter = false;
        }
        yield* coderModel.stream(req);
      },
      complete: (req) => coderModel.complete(req),
    } as ModelProvider;
    w = await world({ provider: router, writerSkill: true });
    // The coder's task id is known before its first model call.
    const origInsert = w.rt.store.task.insert.bind(w.rt.store.task);
    w.rt.store.task.insert = (async (row: Parameters<typeof origInsert>[0]) => {
      const t = await origInsert(row);
      if (row.specialist === "coder") coderTaskId = t.id;
      return t;
    }) as typeof w.rt.store.task.insert;
    const coder = await runAs(w, "coder", "Fill the form");
    expect(coder.result.outcome).toBe("done");
    expect(writerRun).not.toBeNull();
    const writer = (await writerRun) as unknown as Awaited<ReturnType<typeof runAs>>;
    expect(writer.result.outcome).toBe("done");
    const coderRel = await copyRelOf(w, coder.task.id, "pdf");
    const coderKey = coderRel.split("/")[1] ?? "";
    expect(coderKey).not.toBe("");
    const writerSent = sentTexts(writerModel as unknown as ScriptedProvider);
    // The listings name none of the coder's copy (the writer has none of its own: its tools
    // run no command), and the read of the coder's SKILL.md is refused.
    expect(writerSent).toContain("(empty)");
    expect(writerSent.join("\n")).not.toContain("hello.sh");
    expect(writerSent.join("\n")).not.toContain("Run scripts/hello.sh.");
    expect(
      writerSent.some((t) => t.includes(`path in another run's skills copy: ${coderRel}/SKILL.md`)),
    ).toBe(true);
    // use_skill refuses pdf (not the writer's) and reads release-notes (its own).
    expect(writerSent.some((t) => t.includes("List what changed."))).toBe(true);
    // The coder read its own copy's line; nothing is left in the workspace after both.
    const coderSent = sentTexts(coderModel);
    expect(coderSent.some((t) => t.endsWith(skillScriptsLine(coderRel)))).toBe(true);
    expect(JSON.parse(readFileSync(join(w.dirs.data, "skill-copies.json"), "utf8"))).toEqual([]);
  });

  it("a linked worktree (a .git file): the copy's exclude line goes where git reads it, so git status shows nothing of it", () => {
    const root = mkdtempSync(join(tmpdir(), "fr-skills-copy-linked-"));
    homes.push(root);
    const repo = join(root, "repo");
    mkdirSync(repo, { recursive: true });
    writeFileSync(join(repo, "README.md"), "# r\n");
    git(repo, "init", "-q", "-b", "main");
    git(repo, "add", "-A");
    git(repo, "commit", "-q", "-m", "first");
    const linked = join(root, "linked");
    git(repo, "worktree", "add", "-q", "--detach", linked);
    expect(lstatSync(join(linked, ".git")).isFile()).toBe(true);
    const skill = join(root, "pdf");
    mkdirSync(join(skill, "scripts"), { recursive: true });
    writeFileSync(join(skill, "SKILL.md"), SKILL_MD);
    writeFileSync(join(skill, "scripts", "hello.sh"), SCRIPT);
    const copies = new SkillCopies({ recordFile: join(root, "data", "skill-copies.json") });
    const copied = copies.copyIn(
      linked,
      [{ name: "pdf", folder: skill, files: ["SKILL.md", "scripts/hello.sh"] }],
      "run-1",
    );
    expect(existsSync(join(linked, SKILLS_COPY_DIR, "run-1", "pdf", "SKILL.md"))).toBe(true);
    expect(git(linked, "status", "--porcelain", "--untracked-files=all")).toBe("");
    copies.remove(copied);
    expect(existsSync(join(linked, SKILLS_COPY_DIR))).toBe(false);
  });
});
