import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ModelCallLog } from "../../../testenv/src/bench/call-log.ts";
import { benchOptionsFromEnv, createRolePlayer } from "../../../testenv/src/bench/role-player.ts";
import { detectRole } from "../../../testenv/src/bench/roles.ts";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { createDaemonApp } from "../src/daemon/server.ts";
import { skillListingUsdMicro } from "../src/estimates/model.ts";
import type { ModelRequest } from "../src/provider/types.ts";
import { skillPlaceWords } from "../src/skills/record.ts";
import { reviewSkillList, reviewSkillsTokens, reviewSkillTexts } from "../src/skills/review.ts";
import { listingTokens } from "../src/skills/tokens.ts";
import { workSkillTexts } from "../src/skills/work.ts";
import { removeHomes, settleSessions } from "./helpers.ts";

/** U-109: the run line's last sentence when the agent got its skills' whole text. */
const ONE_FULL = "The agent got the skill's full text.";
const EACH_FULL = "The agent got each skill's full text.";

/**
 * F20 (the real project of 10 December; ADR 0124's amendment of 2026-12-10): a skill the person
 * adds after the plan named a task's skills joins that task's next run. The plan was approved
 * with kite-house-style on for the tester, and the tester's task got ["kite-house-style"]; the
 * person then fetched kite-tests for the tester and the critic and pressed Redo with a note
 * naming it. The run said "Skills for this run, ...: kite-house-style." and nothing more, the
 * tester's brief never listed kite-tests, and the drawer said "Skills: kite-house-style". The
 * critic's review lists every skill on for the critic, so it had kite-tests before the fix too;
 * its check here guards that (since F24 part B the review quotes the run's skills and its own).
 *
 * The whole runtime is composed as `fr daemon --provider bench` composes it, over an on-disk
 * store, twice on one home. Every step is the route the app's screens send: the person adds the
 * team's skill folder as a source, fetches skills with their Use in, the plan is written through
 * POST /projects/:id/plan, Start is POST /sessions, Redo is POST /tasks/:id/action, the drawer is
 * GET /tasks/:id and the session log is GET /sessions/:id/events. kite-style-notes is on for the
 * tester before the plan and the plan leaves it out: it stays out, also after a version update.
 */
const REGISTRY = join(process.cwd(), "evals", "registry");
type Json = Record<string, unknown>;

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@x", ...args], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

const SKILLS = {
  "kite-house-style": "Write every page in the club's house style.",
  "kite-style-notes": "Keep notes on the style choices.",
  "kite-tests": "Write each page's tests beside it as <page>.test.mjs with node:assert/strict.",
} as const;
const listed = (name: keyof typeof SKILLS) => `- ${name}: ${SKILLS[name]}`;
/**
 * F24 part B: the review quotes a skill's SKILL.md under its name, fenced, as the request
 * carries it (JSON-escaped, as `told` reads a call).
 */
const quoted = (name: keyof typeof SKILLS) =>
  JSON.stringify(
    `### ${name}\n\`\`\`text\n---\nname: ${name}\ndescription: ${SKILLS[name]}\n---\n`,
  ).slice(1, -1);

/**
 * The runtime composed as `fr daemon --provider bench` composes it, over an on-disk store in
 * `home`, with the routes the app's screens send (`call`), Start and its log (`start`), and the
 * specialist's and the critic's calls as the model read them.
 */
async function composeOn(home: string, at: string, benchEnv: Record<string, string> = {}) {
  const clock = new SimulatedClock(at);
  const provider = createRolePlayer(
    benchOptionsFromEnv(
      { FORERUNNER_BENCH_DELAY_MS: "0", ...benchEnv },
      new ModelCallLog({ file: join(home, `model-calls-${at.slice(0, 13)}.jsonl`) }),
    ),
  );
  const specialistCalls: ModelRequest[] = [];
  const criticCalls: ModelRequest[] = [];
  const stream = provider.stream.bind(provider);
  provider.stream = (r) => {
    const role = detectRole(r).role;
    if (role === "specialist")
      specialistCalls.push({ ...r, messages: structuredClone(r.messages) });
    if (role === "critic") criticCalls.push({ ...r, messages: structuredClone(r.messages) });
    return stream(r);
  };
  const dirs = appDirs({ env: { FORERUNNER_HOME: home } });
  mkdirSync(dirs.config, { recursive: true });
  const rt: RuntimeApp = await composeRuntime({
    env: { FORERUNNER_HOME: home },
    dirs,
    config: null,
    clock,
    stateUrl: `sqlite:${join(home, "state.sqlite")}`,
    vault: new MemoryVault(),
    provider,
    registryDir: REGISTRY,
    identity: { humanName: "Ada", timezone: "Europe/Zurich", agentName: "Alice" },
    appVersion: "1.0.4",
    sandboxDetection: { engine: "none", reason: "test: no engine", checkedAt: clock.nowIso() },
    startServices: false,
  });
  const { app, token } = createDaemonApp(rt);
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await app.request(path, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const text = await res.text();
    const parsed = text ? (JSON.parse(text) as unknown) : null;
    expect(res.status, `${method} ${path}: ${text.slice(0, 400)}`).toBeLessThan(300);
    return parsed as Json & Json[];
  };
  /** A session's end, and the person's lines of its log. */
  const ended = async (sessionId: string) => {
    const deadline = Date.now() + 60_000;
    for (;;) {
      const s = await call("GET", `/sessions/${sessionId}`);
      if (["completed", "stopped", "failed", "killed"].includes(String(s.status))) break;
      if (Date.now() > deadline) throw new Error(`the session did not end: ${JSON.stringify(s)}`);
      await new Promise((r) => setTimeout(r, 25));
    }
    await settleSessions(rt);
    const events = (await call("GET", `/sessions/${sessionId}/events`)) as unknown as {
      audience: string;
      text: string;
    }[];
    return events.filter((e) => e.audience === "person").map((e) => e.text);
  };
  /** Start (the Start dialog's POST /sessions), its end, and the person's lines of its log. */
  const start = async (projectId: string) => {
    const started = await call("POST", "/sessions", {
      agentId: rt.agent.id,
      projectId,
      trigger: "manual",
    });
    return ended(String((started.session as Json).id));
  };
  const close = async () => {
    await settleSessions(rt);
    await rt.close();
  };
  return { rt, call, start, ended, close, specialistCalls, criticCalls };
}

describe("F20: a skill added after the plan joins the task's next run, the critic's review and the drawer; one the plan left out stays out", () => {
  const homes: string[] = [];
  let root = "";
  let bare = "";
  let seed = "";
  let home = "";

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "fr-late-skills-src-"));
    bare = join(root, "kite-skills.git");
    git(root, "init", "--bare", "-b", "main", bare);
    seed = join(root, "seed");
    git(root, "clone", bare, seed);
    for (const [name, description] of Object.entries(SKILLS)) {
      mkdirSync(join(seed, "skills", name), { recursive: true });
      writeFileSync(
        join(seed, "skills", name, "SKILL.md"),
        `---\nname: ${name}\ndescription: ${description}\n---\nFollow ${name}.\n`,
      );
    }
    git(seed, "add", "-A");
    git(seed, "commit", "-m", "kite skills");
    git(seed, "push", "origin", "HEAD:main");
    home = mkdtempSync(join(tmpdir(), "fr-late-skills-home-"));
    homes.push(home);
  });
  afterAll(() => {
    removeHomes(homes);
    rmSync(root, { recursive: true, force: true });
  });

  const compose = (at: string) => composeOn(home, at);

  /**
   * The log's "Skills for this run" lines, each said once: a run the critic sends back runs
   * again in the same session and says its line again.
   */
  const runLines = (lines: readonly string[]) => [
    ...new Set(lines.filter((l) => l.startsWith("Skills for this run"))),
  ];
  const told = (c: ModelRequest | undefined) =>
    JSON.stringify(c?.system ?? "") + JSON.stringify(c?.messages ?? []);
  /** The whole call (system and messages) that names the task, as the model read it. */
  const skillsPart = (calls: readonly ModelRequest[], title: string) => {
    const text = told(calls.find((c) => told(c).includes(title)));
    expect(text, `a call about "${title}"`).toContain(title);
    return text;
  };

  let projectId = "";
  let taskId = "";
  const TITLE = "Write the season page's tests";
  /** The line's place words for a skill fetched at a commit, as `runSkillsLine` says them. */
  const from = (version: string) =>
    `from ${skillPlaceWords(`${bare}, folder skills`)} at ${version}`;
  const versions: Record<string, string> = {};

  it("fetched after the plan and ticked for the tester and the critic: the Redo run, the critic's review, the log line and the drawer have it; kite-style-notes, on before the plan and left out, stays out after a version update", async () => {
    const first = await compose("2026-12-10T05:50:00Z");
    try {
      const { call, start } = first;
      projectId = String(
        (await call("POST", "/projects", { name: "Kite club season", goal: "The season page" })).id,
      );
      const source = await call("POST", "/skills/sources", { address: bare, folder: "skills" });
      const fetch = async (name: string, agents: string[]) => {
        const view = await call("POST", "/skills/fetch", {
          sourceId: source.id,
          folder: name,
          uses: [{ project: projectId, agents }],
        });
        versions[name] = String(view.version);
        return view;
      };
      // Before the plan: the house style for the tester and the critic, the notes for the tester.
      await fetch("kite-house-style", ["tester", "critic"]);
      await fetch("kite-style-notes", ["tester"]);

      // The plan names the house style alone for the tester's task (SK-26).
      await call("POST", `/projects/${projectId}/plan`, {
        tasks: [
          {
            key: "tests",
            title: TITLE,
            outcome: "The season page's checks are written down",
            acceptanceCriteria: ["the checks name the eight club days"],
            specialist: "tester",
            skills: ["kite-house-style"],
          },
        ],
      });
      const tasks = (await call("GET", `/projects/${projectId}/tasks`)) as unknown as {
        id: string;
        title: string;
      }[];
      taskId = tasks.find((t) => t.title === TITLE)?.id ?? "";
      expect((await call("GET", `/tasks/${taskId}`)).skills).toEqual(["kite-house-style"]);
      const ran = await start(projectId);
      expect(runLines(ran)).toEqual([
        `Skills for this run, ${from(versions["kite-house-style"] ?? "")}: kite-house-style. ${ONE_FULL}`,
      ]);
      expect(((await call("GET", `/tasks/${taskId}`)).task as Json).status).toBe("done");

      // After the plan: kite-tests fetched for the tester and the critic (from the commit the
      // house style is at, so the run's line says one place), then kite-style-notes, left out by
      // the plan, updated to a new version.
      const tests = await fetch("kite-tests", ["tester", "critic"]);
      expect(tests.usedIn).toBe(
        "Kite club season: the tester and the critic (not on the cloud runner yet)",
      );
      expect(versions["kite-tests"]).toBe(versions["kite-house-style"]);
      writeFileSync(
        join(seed, "skills", "kite-style-notes", "SKILL.md"),
        `---\nname: kite-style-notes\ndescription: ${SKILLS["kite-style-notes"]}\n---\nFollow kite-style-notes, now with examples.\n`,
      );
      git(seed, "add", "-A");
      git(seed, "commit", "-m", "notes: examples");
      git(seed, "push", "origin", "HEAD:main");
      await call("POST", "/skills/sources/refresh");
      const notesKey = String(
        ((await call("GET", "/skills")).skills as unknown as { key: string; name: string }[]).find(
          (s) => s.name === "kite-style-notes",
        )?.key,
      );
      const updated = await call("POST", `/skills/${encodeURIComponent(notesKey)}/update`);
      expect(updated.version).not.toBe(versions["kite-style-notes"]);

      // The drawer's "Skills:" line names it; the notes the plan left out stay out. (Soft: the
      // run below is what the person met, and is checked whatever the drawer says.)
      expect
        .soft((await call("GET", `/tasks/${taskId}`)).skills)
        .toEqual(["kite-house-style", "kite-tests"]);

      // Redo with the person's note, then Start.
      const row = await call("GET", `/tasks/${taskId}`);
      await call("POST", `/tasks/${taskId}/action`, {
        version: (row.task as Json).version,
        action: "redo",
        note: "Follow the kite-tests skill I added: one test file beside each page.",
      });
      const before = first.specialistCalls.length;
      const reviewsBefore = first.criticCalls.length;
      const redone = await start(projectId);
      expect(runLines(redone)).toEqual([
        `Skills for this run, ${from(versions["kite-house-style"] ?? "")}: kite-house-style, kite-tests. ${EACH_FULL}`,
      ]);
      expect(redone.join("\n")).not.toContain("kite-style-notes");
      // The tester's brief lists both and offers them; the notes are not listed.
      const brief = skillsPart(first.specialistCalls.slice(before), TITLE);
      expect(brief).toContain(listed("kite-house-style"));
      expect(brief).toContain(listed("kite-tests"));
      expect(brief).not.toContain("kite-style-notes");
      // The critic's review of the redone work quotes kite-tests (the run's, and ticked for the
      // critic; F24 part B: its text, not a listing).
      const review = skillsPart(first.criticCalls.slice(reviewsBefore), TITLE);
      expect(review).toContain(quoted("kite-tests"));
      expect(review).not.toContain("kite-style-notes");
    } finally {
      await first.close();
    }
  }, 180_000);

  it("after the daemon starts again: the drawer still names kite-tests, the next Redo run has it and the notes stay out; a task chat adds gets every skill on for the tester", async () => {
    const second = await compose("2026-12-10T07:00:00Z");
    try {
      const { rt, call, start } = second;
      expect((await call("GET", `/tasks/${taskId}`)).skills).toEqual([
        "kite-house-style",
        "kite-tests",
      ]);
      const row = await call("GET", `/tasks/${taskId}`);
      expect((row.task as Json).status).toBe("done");
      await call("POST", `/tasks/${taskId}/action`, {
        version: (row.task as Json).version,
        action: "redo",
        note: "Once more, with the kite-tests skill.",
      });
      const ran = await start(projectId);
      expect(runLines(ran)).toEqual([
        `Skills for this run, ${from(versions["kite-house-style"] ?? "")}: kite-house-style, kite-tests. ${EACH_FULL}`,
      ]);
      const brief = skillsPart(second.specialistCalls, TITLE);
      expect(brief).toContain(listed("kite-tests"));
      expect(brief).not.toContain("kite-style-notes");
      const review = skillsPart(second.criticCalls, TITLE);
      expect(review).toContain(quoted("kite-tests"));
      // F24 part B: both Redo notes reach the review as the person's asks, oldest first, the
      // first one's session before this one's.
      const first = review.indexOf(
        "Follow the kite-tests skill I added: one test file beside each page.",
      );
      const again = review.indexOf("Once more, with the kite-tests skill.");
      expect(first, "the first Redo note in the review").toBeGreaterThan(-1);
      expect(again, "the second Redo note in the review").toBeGreaterThan(first);

      // A task chat adds names no skills: every skill on for its specialist, the late one too.
      if (!rt.conversation) throw new Error("no conversation agent");
      const added = await rt.commands.execute(
        {
          name: "task.create",
          params: {
            title: "Write the trips page's tests",
            outcome: "kite/trips.test.mjs checks the trips page",
            specialist: "tester",
            project: projectId,
          },
        },
        {
          humanId: rt.human.id,
          agentId: rt.agent.id,
          activeProjectId: projectId,
          sessionId: await rt.conversation.conversationSessionId(rt.agent.id, null),
          source: "text",
          wordsUsed: "add a task to test the trips page",
        },
      );
      expect(added.status).not.toBe("refused");
      const all = (await call("GET", `/projects/${projectId}/tasks`)) as unknown as {
        id: string;
        title: string;
      }[];
      const chatTask = all.find((t) => t.title === "Write the trips page's tests")?.id ?? "";
      expect((await call("GET", `/tasks/${chatTask}`)).skills).toEqual([
        "kite-house-style",
        "kite-style-notes",
        "kite-tests",
      ]);
    } finally {
      await second.close();
    }
  }, 180_000);
});

/**
 * The fixup of the F20 fix (its review): three readers of a task's list the first tests did not
 * hold, each through the routes the app sends. A part a split adds keeps what the plan saw and
 * left out with the list (`task.skills_seen`), so a skill fetched later reaches every part, its
 * drawer and its run's line. A task the retry ladder hands to another specialist takes the late
 * skills of the specialist it was planned for, kept to those on for the one that runs. And the
 * Start dialog's figure (GET /projects/:id/start-check) prices the late skill's listing, as the
 * run gets it.
 */
describe("F20 fixup: a late skill reaches every part a split adds, a run the ladder hands on, and the Start dialog's figure", () => {
  const homes: string[] = [];
  let root = "";
  let bare = "";
  let home = "";

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "fr-late-skills-paths-src-"));
    bare = join(root, "kite-skills.git");
    git(root, "init", "--bare", "-b", "main", bare);
    const seed = join(root, "seed");
    git(root, "clone", bare, seed);
    for (const [name, description] of Object.entries(SKILLS)) {
      mkdirSync(join(seed, "skills", name), { recursive: true });
      writeFileSync(
        join(seed, "skills", name, "SKILL.md"),
        `---\nname: ${name}\ndescription: ${description}\n---\nFollow ${name}.\n`,
      );
    }
    git(seed, "add", "-A");
    git(seed, "commit", "-m", "kite skills");
    git(seed, "push", "origin", "HEAD:main");
    home = mkdtempSync(join(tmpdir(), "fr-late-skills-paths-home-"));
    homes.push(home);
  });
  afterAll(() => {
    removeHomes(homes);
    rmSync(root, { recursive: true, force: true });
  });

  const runLines = (lines: readonly string[]) => [
    ...new Set(lines.filter((l) => l.startsWith("Skills for this run"))),
  ];
  const told = (c: ModelRequest | undefined) =>
    JSON.stringify(c?.system ?? "") + JSON.stringify(c?.messages ?? []);
  const both = (version: string) =>
    `Skills for this run, from ${skillPlaceWords(`${bare}, folder skills`)} at ${version}: kite-house-style, kite-tests. ${EACH_FULL}`;

  it("a split's parts, a ladder's stand-in and the Start dialog's figure all take kite-tests, fetched after the plan; kite-style-notes, left out, stays out", async () => {
    const rt0 = await composeOn(home, "2026-12-10T08:00:00Z");
    try {
      const { rt, call, start } = rt0;
      const project = async (name: string) =>
        String((await call("POST", "/projects", { name, goal: "The season page" })).id);
      const splitP = await project("Kite club season");
      const ladderP = await project("Kite club trips");
      const source = await call("POST", "/skills/sources", { address: bare, folder: "skills" });
      let version = "";
      const fetch = async (name: string, agents: string[] | "all") => {
        const view = await call("POST", "/skills/fetch", {
          sourceId: source.id,
          folder: name,
          uses: [splitP, ladderP].map((project) => ({ project, agents })),
        });
        version = String(view.version);
        return view;
      };
      // Before the plan: the house style for every agent, the notes for the tester.
      await fetch("kite-house-style", "all");
      await fetch("kite-style-notes", ["tester"]);
      const plan = async (projectId: string, key: string, title: string) => {
        await call("POST", `/projects/${projectId}/plan`, {
          tasks: [
            {
              key,
              title,
              outcome: `${title}: done`,
              acceptanceCriteria: ["the checks name the eight club days"],
              specialist: "tester",
              skills: ["kite-house-style"],
            },
          ],
        });
        const tasks = (await call("GET", `/projects/${projectId}/tasks`)) as unknown as {
          id: string;
          title: string;
        }[];
        return tasks.find((t) => t.title === title)?.id ?? "";
      };
      const SPLIT = "Write the season page's tests";
      const LADDER = "Check the trips page's links";
      const splitTask = await plan(splitP, "tests", SPLIT);
      const ladderTask = await plan(ladderP, "links", LADDER);

      // The Start dialog's figure for the tester's task, before kite-tests is on.
      const figure = async (projectId: string, taskId: string) => {
        const r = (await call("GET", `/projects/${projectId}/start-check`)) as Json;
        const rows = [
          ...((r.runnable ?? []) as Json[]),
          ...((r.overBudget ?? []) as Json[]),
          ...((r.later ?? []) as Json[]),
        ];
        const t = rows.find((x) => x.taskId === taskId);
        if (!t) throw new Error(`the task is not in the Start dialog: ${JSON.stringify(r)}`);
        return Number((t.estimate as Json).usdMicro);
      };
      const before = await figure(splitP, splitTask);

      // After the plan: kite-tests, for the tester and the coder.
      await fetch("kite-tests", ["tester", "coder"]);
      const entries = await rt.skills.catalog.forProject(splitP);
      // U-109: the run's brief quotes the skills' text too.
      const listing = (names: string[]) =>
        listingTokens(workSkillTexts(entries.filter((e) => names.includes(e.name))));
      // F24 part B: the review quotes the run's skills and the critic's own (the house style).
      const quotedTokens = (names: string[]) =>
        reviewSkillsTokens(
          reviewSkillTexts(
            reviewSkillList(
              entries.filter((e) => names.includes(e.name)),
              entries.filter((e) => e.name === "kite-house-style"),
            ),
          ),
        );
      const skillTokens = (names: string[]) => listing(names) + quotedTokens(names);
      // The Start dialog's figure grows by the price of the listing kite-tests adds to the run
      // and of its text in the review.
      const after = await figure(splitP, splitTask);
      expect(after).toBeGreaterThan(before);
      expect(quotedTokens(["kite-house-style", "kite-tests"])).toBeGreaterThan(
        quotedTokens(["kite-house-style"]),
      );
      expect(after - before).toBe(
        skillListingUsdMicro(skillTokens(["kite-house-style", "kite-tests"])) -
          skillListingUsdMicro(skillTokens(["kite-house-style"])),
      );

      // The person splits the tester's task (the read-back and its yes, as the UI sends them).
      const row = await rt.store.task.mustGet(splitTask);
      const parts = [SPLIT, "Write the trips page's tests", "Write the calendar's tests"] as const;
      const asked = await call("POST", "/commands/execute", {
        commands: [
          {
            name: "task.split",
            params: {
              task: row.id,
              parts: [
                { title: parts[0], acceptance_criteria: row.acceptance_criteria },
                { title: parts[1], acceptance_criteria: ["the trips page has its test file"] },
                { title: parts[2], acceptance_criteria: ["the calendar has its test file"] },
              ],
              order: "in_turn",
            },
          },
        ],
        projectId: splitP,
      });
      expect(asked, JSON.stringify(asked)).toMatchObject({ status: "pending" });
      const yes = await call("POST", `/commands/${String(asked.pendingId)}/confirm`, {
        answer: "yes",
      });
      expect(yes, JSON.stringify(yes)).toMatchObject({ status: "done" });
      const all = (await call("GET", `/projects/${splitP}/tasks`)) as unknown as {
        id: string;
        title: string;
      }[];
      const partIds = parts.map((t) => all.find((x) => x.title === t)?.id ?? "");
      expect(partIds.every((id) => id !== "")).toBe(true);
      // Every part's drawer names kite-tests; the notes the plan left out stay out.
      for (const [i, id] of partIds.entries())
        expect((await call("GET", `/tasks/${id}`)).skills, `the drawer of "${parts[i]}"`).toEqual([
          "kite-house-style",
          "kite-tests",
        ]);
      // Each part's run says one line with both names (a part without kite-tests would add a
      // second line) and its brief lists kite-tests.
      const splitBefore = rt0.specialistCalls.length;
      const ran = await start(splitP);
      expect(runLines(ran)).toEqual([both(version)]);
      expect(ran.join("\n")).not.toContain("kite-style-notes");
      for (const title of parts) {
        const brief = told(
          rt0.specialistCalls.slice(splitBefore).find((c) => told(c).includes(title)),
        );
        expect(brief, `the brief of "${title}"`).toContain(listed("kite-tests"));
        expect(brief).not.toContain("kite-style-notes");
      }

      // The ladder: two attempts by the tester failed, so the next goes to another specialist
      // (the retry ladder's second rung). kite-tests is on for the tester and the coder.
      const session = await rt.store.session.insert({
        agent_id: rt.agent.id,
        project_id: ladderP,
        trigger: "manual",
        status: "completed",
        runner: "pc",
      });
      for (let i = 0; i < 2; i++)
        await rt.store.run.insert({
          task_id: ladderTask,
          session_id: session.id,
          specialist: "tester",
          model: "fake-sonnet",
          provider: "fake",
          outcome: "failed",
          author_agent: rt.agent.id,
        } as never);
      await rt.store.task.patch(ladderTask, { attempt: 2 });
      const ladderBefore = rt0.specialistCalls.length;
      const handed = await start(ladderP);
      const ranBy = (await rt.store.run.forTask(ladderTask)).map((r) => r.specialist);
      expect(ranBy, "the ladder hands the task to the coder").toContain("coder");
      expect(runLines(handed)).toEqual([both(version)]);
      expect(handed.join("\n")).not.toContain("kite-style-notes");
      const brief = told(
        rt0.specialistCalls.slice(ladderBefore).find((c) => told(c).includes(LADDER)),
      );
      expect(brief).toContain(listed("kite-house-style"));
      expect(brief).toContain(listed("kite-tests"));
    } finally {
      await rt0.close();
    }
  }, 180_000);
});

/**
 * The second fixup of the F20 fix (its review's last item): the read of the project's skills
 * fails as a task's list is stored, after the daemon started again (nothing of an earlier read
 * kept). That read is what tells which skills the plan saw and left out, so a read that failed
 * must not count as "no skill on". Before, it did: the stored list lost the plan's names and
 * kept nothing as left out, so every skill on for the task's specialist joined its run, the ones
 * the plan left out too (kite-style-notes here). Now the list is stored as planned; what the plan
 * left out is taken from what the planner was shown when the card kept it, and is not kept at
 * all when it did not (the list is then read alone, as before F20).
 */
describe("F20 fixup: a skills read that fails as the plan is stored lets no skill the plan left out join", () => {
  const homes: string[] = [];
  let root = "";
  let bare = "";
  const BRIEF =
    "A web page that lists the club's eight club days of the season, with a README that says how to open it.";

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "fr-late-skills-unread-src-"));
    bare = join(root, "kite-skills.git");
    git(root, "init", "--bare", "-b", "main", bare);
    const seed = join(root, "seed");
    git(root, "clone", bare, seed);
    for (const [name, description] of Object.entries(SKILLS)) {
      mkdirSync(join(seed, "skills", name), { recursive: true });
      writeFileSync(
        join(seed, "skills", name, "SKILL.md"),
        `---\nname: ${name}\ndescription: ${description}\n---\nFollow ${name}.\n`,
      );
    }
    git(seed, "add", "-A");
    git(seed, "commit", "-m", "kite skills");
    git(seed, "push", "origin", "HEAD:main");
  });
  afterAll(() => {
    removeHomes(homes);
    rmSync(root, { recursive: true, force: true });
  });

  const runLines = (lines: readonly string[]) => [
    ...new Set(lines.filter((l) => l.startsWith("Skills for this run"))),
  ];
  const told = (c: ModelRequest | undefined) =>
    JSON.stringify(c?.system ?? "") + JSON.stringify(c?.messages ?? []);
  const line = (version: string, names: string) =>
    `Skills for this run, from ${skillPlaceWords(`${bare}, folder skills`)} at ${version}: ${names}. ${names.includes(",") ? EACH_FULL : ONE_FULL}`;

  /**
   * The first daemon: the project, the team's skills as a source, kite-house-style fetched for
   * the tester and the critic and kite-style-notes for the tester, then the plan drafted from
   * the brief (the stand-in names the first skill of a specialist's line: the house style).
   */
  const planned = async (home: string) => {
    const first = await composeOn(home, "2026-12-10T05:50:00Z", {
      FORERUNNER_BENCH_PLAN_SKILLS: "first",
    });
    try {
      const { call } = first;
      const projectId = String(
        (await call("POST", "/projects", { name: "Kite club season", goal: "The season page" })).id,
      );
      const source = await call("POST", "/skills/sources", { address: bare, folder: "skills" });
      const fetch = async (name: string, agents: string[]) =>
        call("POST", "/skills/fetch", {
          sourceId: source.id,
          folder: name,
          uses: [{ project: projectId, agents }],
        });
      const version = String((await fetch("kite-house-style", ["tester", "critic"])).version);
      await fetch("kite-style-notes", ["tester"]);
      const drafted = await call("POST", `/projects/${projectId}/intake`, { brief: BRIEF });
      const requestId = String(drafted.requestId);
      const inbox = (await call("GET", "/inbox")) as Json;
      const card = ((inbox.requests ?? []) as Json[]).find((r) => r.id === requestId);
      const check = ((card?.planTasks ?? []) as Json[]).find((t) => t.key === "check");
      expect(check?.skills, "the plan card's tester task").toEqual(["kite-house-style"]);
      return { projectId, requestId, version, sourceId: String(source.id), first };
    } catch (e) {
      await first.close();
      throw e;
    }
  };

  /** Approve and start on the card; the tester's task and the person's lines of the session. */
  const approvedAndRun = async (
    second: Awaited<ReturnType<typeof composeOn>>,
    projectId: string,
    requestId: string,
  ) => {
    const { call, start } = second;
    const card = await second.rt.store.humanRequest.mustGet(requestId);
    await call("POST", `/requests/${requestId}/answer`, {
      version: card.version,
      answer: "Approve and start",
    });
    const tasks = (await call("GET", `/projects/${projectId}/tasks`)) as unknown as {
      id: string;
      title: string;
    }[];
    const tester = tasks.find((t) => t.title.startsWith("Check that index.html"));
    if (!tester) throw new Error(`no tester task: ${tasks.map((t) => t.title).join(", ")}`);
    // The plan's first session (the approval's own start goes through the scheduler, which this
    // composition does not run; Start starts the same session).
    return { tester, lines: await start(projectId) };
  };

  /** The store's read of the project's skills fails once from now (then it reads again). */
  const failingOnce = (rt: RuntimeApp, method: "forProject" | "forPrice") => {
    const catalog = rt.skills.catalog;
    const read = catalog[method].bind(catalog);
    let failed = 0;
    catalog[method] = async (projectId: string) => {
      if (failed < 1) {
        failed++;
        throw new Error("SQLITE_BUSY: database is locked");
      }
      return read(projectId);
    };
    return { failed: () => failed };
  };

  it("Approve after a restart while the skills cannot be read, on a card filed before it kept what the planner was shown: the drawer, the run's line and brief have kite-house-style alone; kite-style-notes stays out", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-late-skills-unread-a-"));
    homes.push(home);
    const { projectId, requestId, version, first } = await planned(home);
    try {
      // A card the version before this one filed: it kept no `skills_shown`.
      const card = await first.rt.store.humanRequest.mustGet(requestId);
      const { skills_shown: shown, ...older } = card.change_card as Json;
      expect(shown, "the card keeps what the planner was shown").toBeTruthy();
      await first.rt.store.humanRequest.patch(requestId, { change_card: older as never });
    } finally {
      await first.close();
    }
    const second = await composeOn(home, "2026-12-10T06:00:00Z", {
      FORERUNNER_BENCH_PLAN_SKILLS: "first",
    });
    try {
      const read = failingOnce(second.rt, "forProject");
      const before = second.specialistCalls.length;
      const { tester, lines } = await approvedAndRun(second, projectId, requestId);
      expect(read.failed(), "the read at Approve failed").toBe(1);
      expect((await second.call("GET", `/tasks/${tester.id}`)).skills).toEqual([
        "kite-house-style",
      ]);
      expect(runLines(lines)).toEqual([line(version, "kite-house-style")]);
      expect(lines.join("\n")).not.toContain("kite-style-notes");
      const brief = told(
        second.specialistCalls.slice(before).find((c) => told(c).includes(tester.title)),
      );
      expect(brief).toContain(listed("kite-house-style"));
      expect(brief).not.toContain("kite-style-notes");
    } finally {
      await second.close();
    }
  }, 180_000);

  it("Approve after a restart while the skills cannot be read, on a card that kept what the planner was shown: the plan's list, and kite-tests fetched later still joins the next run; kite-style-notes stays out", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-late-skills-unread-b-"));
    homes.push(home);
    const { projectId, requestId, version, sourceId, first } = await planned(home);
    await first.close();
    const second = await composeOn(home, "2026-12-10T06:00:00Z", {
      FORERUNNER_BENCH_PLAN_SKILLS: "first",
    });
    try {
      const { call, start } = second;
      const read = failingOnce(second.rt, "forProject");
      const { tester, lines } = await approvedAndRun(second, projectId, requestId);
      expect(read.failed(), "the read at Approve failed").toBe(1);
      expect((await call("GET", `/tasks/${tester.id}`)).skills).toEqual(["kite-house-style"]);
      expect(runLines(lines)).toEqual([line(version, "kite-house-style")]);
      // kite-tests, fetched after the plan for the tester: the drawer and the Redo run have it.
      await call("POST", "/skills/fetch", {
        sourceId,
        folder: "kite-tests",
        uses: [{ project: projectId, agents: ["tester"] }],
      });
      expect((await call("GET", `/tasks/${tester.id}`)).skills).toEqual([
        "kite-house-style",
        "kite-tests",
      ]);
      const row = await call("GET", `/tasks/${tester.id}`);
      await call("POST", `/tasks/${tester.id}/action`, {
        version: (row.task as Json).version,
        action: "redo",
        note: "Once more, with the kite-tests skill.",
      });
      const redone = await start(projectId);
      expect(runLines(redone)).toEqual([line(version, "kite-house-style, kite-tests")]);
      expect(redone.join("\n")).not.toContain("kite-style-notes");
    } finally {
      await second.close();
    }
  }, 180_000);

  it("POST /projects/:id/plan after a restart while the skills cannot be read for it: the drawer and the run have the plan's list; kite-style-notes stays out", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-late-skills-unread-c-"));
    homes.push(home);
    const first = await composeOn(home, "2026-12-10T05:50:00Z");
    let projectId = "";
    let version = "";
    try {
      const { call } = first;
      projectId = String(
        (await call("POST", "/projects", { name: "Kite club season", goal: "The season page" })).id,
      );
      const source = await call("POST", "/skills/sources", { address: bare, folder: "skills" });
      const fetch = async (name: string, agents: string[]) =>
        call("POST", "/skills/fetch", {
          sourceId: source.id,
          folder: name,
          uses: [{ project: projectId, agents }],
        });
      version = String((await fetch("kite-house-style", ["tester", "critic"])).version);
      await fetch("kite-style-notes", ["tester"]);
    } finally {
      await first.close();
    }
    const second = await composeOn(home, "2026-12-10T06:00:00Z");
    try {
      const { call, start } = second;
      const read = failingOnce(second.rt, "forPrice");
      const TITLE = "Write the season page's tests";
      await call("POST", `/projects/${projectId}/plan`, {
        tasks: [
          {
            key: "tests",
            title: TITLE,
            outcome: "The season page's checks are written down",
            acceptanceCriteria: ["the checks name the eight club days"],
            specialist: "tester",
            skills: ["kite-house-style"],
          },
        ],
      });
      expect(read.failed(), "the read as the plan was stored failed").toBe(1);
      const tasks = (await call("GET", `/projects/${projectId}/tasks`)) as unknown as {
        id: string;
        title: string;
      }[];
      const taskId = tasks.find((t) => t.title === TITLE)?.id ?? "";
      expect((await call("GET", `/tasks/${taskId}`)).skills).toEqual(["kite-house-style"]);
      const ran = await start(projectId);
      expect(runLines(ran)).toEqual([line(version, "kite-house-style")]);
      expect(ran.join("\n")).not.toContain("kite-style-notes");
    } finally {
      await second.close();
    }
  }, 180_000);
});
