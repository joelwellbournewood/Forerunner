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
import type { ModelRequest } from "../src/provider/types.ts";
import { removeHomes, settleSessions } from "./helpers.ts";

/**
 * F20 (the real project of 10 December; ADR 0124's amendment of 2026-12-10): a skill the person
 * adds after the plan named a task's skills joins that task's next run. The plan was approved
 * with kite-house-style on for the tester, and the tester's task got ["kite-house-style"]; the
 * person then fetched kite-tests for the tester and the critic and pressed Redo with a note
 * naming it. The run said "Skills for this run, ...: kite-house-style." and nothing more, the
 * tester's brief never listed kite-tests, and the drawer said "Skills: kite-house-style". The
 * critic's review lists every skill on for the critic, so it had kite-tests before the fix too;
 * its check here guards that.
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

  const compose = async (at: string) => {
    const clock = new SimulatedClock(at);
    const provider = createRolePlayer(
      benchOptionsFromEnv(
        { FORERUNNER_BENCH_DELAY_MS: "0" },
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
    /** Start (the Start dialog's POST /sessions), its end, and the person's lines of its log. */
    const start = async (projectId: string) => {
      const started = await call("POST", "/sessions", {
        agentId: rt.agent.id,
        projectId,
        trigger: "manual",
      });
      const sessionId = String((started.session as Json).id);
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
    const close = async () => {
      await settleSessions(rt);
      await rt.close();
    };
    return { rt, call, start, close, specialistCalls, criticCalls };
  };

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
  const from = (version: string) => `from ${bare}, folder skills at ${version}`;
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
        `Skills for this run, ${from(versions["kite-house-style"] ?? "")}: kite-house-style.`,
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
        `Skills for this run, ${from(versions["kite-house-style"] ?? "")}: kite-house-style, kite-tests.`,
      ]);
      expect(redone.join("\n")).not.toContain("kite-style-notes");
      // The tester's brief lists both and offers them; the notes are not listed.
      const brief = skillsPart(first.specialistCalls.slice(before), TITLE);
      expect(brief).toContain(listed("kite-house-style"));
      expect(brief).toContain(listed("kite-tests"));
      expect(brief).not.toContain("kite-style-notes");
      // The critic's review of the redone work lists kite-tests (ticked for the critic).
      const review = skillsPart(first.criticCalls.slice(reviewsBefore), TITLE);
      expect(review).toContain(listed("kite-tests"));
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
        `Skills for this run, ${from(versions["kite-house-style"] ?? "")}: kite-house-style, kite-tests.`,
      ]);
      const brief = skillsPart(second.specialistCalls, TITLE);
      expect(brief).toContain(listed("kite-tests"));
      expect(brief).not.toContain("kite-style-notes");
      expect(skillsPart(second.criticCalls, TITLE)).toContain(listed("kite-tests"));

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
