import { execFileSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { MemoryGitHost } from "@forerunner/capabilities";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, describe, expect, it } from "vitest";
import { claudeCodeToolNames } from "../src/agent/cc-tools.ts";
import type { QueryLike, SdkServerTool, SdkToolServerFactory } from "../src/agent/sdk.ts";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { SessionBudget } from "../src/enforcement/budget.ts";
import { planItemFor } from "../src/session/executor.ts";
import { SECRET_NAMES } from "../src/setup/wizard.ts";
import {
  NO_SKILL_COMMANDS_LINE,
  SKILLS_COPY_DIR,
  SkillCopies,
  skillScriptsLine,
} from "../src/skills/copy-in.ts";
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

/** A bare repository holding skills/pdf (SKILL.md and scripts/hello.sh), the person's source. */
function teamSkills(home: string): string {
  const work = join(home, "team-skills-work");
  mkdirSync(join(work, "skills", "pdf", "scripts"), { recursive: true });
  writeFileSync(join(work, "skills", "pdf", "SKILL.md"), SKILL_MD);
  writeFileSync(join(work, "skills", "pdf", "scripts", "hello.sh"), SCRIPT);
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
    provider,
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
  const { rt, clock, projectId } = w;
  const task = await rt.store.task.insert({
    project_id: projectId,
    title: "Fill the form",
    outcome: "the form is filled",
    acceptance_criteria: ["the form is filled"],
    risk_tier: 1,
    status: "in_progress",
    priority: 5,
    specialist: "coder",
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
    item: planItemFor(task, "coder"),
    signal: new AbortController().signal,
  });
  return { task, result };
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
        const script = join(cwd, SKILLS_COPY_DIR, "pdf", "scripts", "hello.sh");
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
                  "process.stdout.write('cwd='+process.cwd()+'|'+require('node:fs').readFileSync('.forerunner-skills/pdf/scripts/hello.sh','utf8'))",
                ],
              },
            },
          ],
        },
        { text: "Done. Lesson: none." },
      ],
    });
    const { result } = await runCoder(w);
    expect(result.outcome).toBe("done");
    const sent = sentTexts(w.provider);
    // use_skill named the folder and that its scripts can run there.
    const read = sent.find((t) => t.startsWith(SKILL_MD) && t.includes("Files in this skill:"));
    expect(read?.endsWith(`\n\n${skillScriptsLine(".forerunner-skills/pdf")}`)).toBe(true);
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
    await runCoder(w);
    expect(sdk.calls.at(-1)?.allowedTools).toContain("Bash");
    const seen = sdk.seen.at(-1);
    expect(seen?.read.endsWith(`\n\n${skillScriptsLine(".forerunner-skills/pdf")}`)).toBe(true);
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
    const copied = before.copyIn(work, [
      { name: "pdf", folder: skill, files: ["SKILL.md", "scripts/hello.sh"] },
    ]);
    expect(copied.rel).toEqual({ pdf: ".forerunner-skills/pdf" });
    expect(readFileSync(join(work, SKILLS_COPY_DIR, "pdf", "scripts", "hello.sh"), "utf8")).toBe(
      SCRIPT,
    );
    // The daemon dies here. A record entry that is not a skills copy is never removed.
    const keep = join(root, "keep");
    mkdirSync(keep);
    const held = JSON.parse(readFileSync(record, "utf8")) as string[];
    writeFileSync(record, JSON.stringify([...held, keep]));
    const after = new SkillCopies({ recordFile: record });
    expect(after.sweep()).toEqual([join(work, SKILLS_COPY_DIR)]);
    expect(existsSync(join(work, SKILLS_COPY_DIR))).toBe(false);
    expect(existsSync(keep)).toBe(true);
    expect(JSON.parse(readFileSync(record, "utf8"))).toEqual([]);
  });
});

describe("skills-find, SK-8: the copy itself", () => {
  it("is the folder NEVER_PUSHED names, holds files only (a link in the skill is never followed), and stays while another run in the same folder holds it", async () => {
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
    const one = copies.copyIn(work, [{ name: "pdf", folder: skill, files }]);
    const two = copies.copyIn(work, [{ name: "pdf", folder: skill, files }]);
    const copied = join(work, SKILLS_COPY_DIR, "pdf", "scripts", "hello.sh");
    expect(lstatSync(copied).isFile()).toBe(true);
    expect(existsSync(join(work, SKILLS_COPY_DIR, "pdf", "scripts", "link.txt"))).toBe(false);
    copies.remove(one);
    expect(readFileSync(copied, "utf8")).toBe(SCRIPT);
    copies.remove(two);
    expect(existsSync(join(work, SKILLS_COPY_DIR))).toBe(false);
  });
});
