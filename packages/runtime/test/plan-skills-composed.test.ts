import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { MemoryGitHost } from "@forerunner/capabilities";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import type { TaskRow } from "@forerunner/state";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, describe, expect, it } from "vitest";
import { claudeCodeToolNames } from "../src/agent/cc-tools.ts";
import type { RunEvent } from "../src/agent/loop.ts";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { createDaemonApp } from "../src/daemon/server.ts";
import { SessionBudget } from "../src/enforcement/budget.ts";
import { planItemFor } from "../src/session/executor.ts";
import { removeHomes, ScriptedProvider, settleSessions } from "./helpers.ts";

/**
 * skills-agents (SK-26, SK-27, SK-32; ADR 0124's amendment of 2026-12-06): what a task keeps of
 * the skills the plan named for it, across a restart, and what that changes. The whole runtime
 * is composed as `fr daemon` composes it, over an on-disk store, twice; project P is linked to a
 * folder whose .claude/skills holds release-notes and check-links (on for the writer) and pdf
 * (on for the coder). A plan written through POST /projects/:id/plan keeps each list as written
 * once a name not on for the task's specialist is left out; a task a person or chat writes has
 * none (every skill on for its specialist); the task drawer says the list; the plan card's
 * figure prices it; and a run whose planned skill was switched off since leaves it out with a
 * line in its log.
 */
const REGISTRY = join(process.cwd(), "evals", "registry");
const homes: string[] = [];
afterAll(() => removeHomes(homes));

function skillFolder(root: string, name: string, description: string): void {
  const dir = join(root, ".claude", "skills", name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "SKILL.md"),
    `---\nname: ${name}\ndescription: ${description}\n---\nBody of ${name}.\n`,
  );
}

const REPO_SKILLS = {
  "release-notes": { enabled: true, agents: ["writer-marketing"] },
  "check-links": { enabled: true, agents: ["writer-marketing"] },
  pdf: { enabled: true, agents: ["coder"] },
};

describe("skills-agents, SK-27: a task keeps the skills the plan named, across a restart", () => {
  const home = mkdtempSync(join(tmpdir(), "fr-plan-skills-"));
  homes.push(home);
  const dirs = appDirs({ env: { FORERUNNER_HOME: home } });
  mkdirSync(dirs.config, { recursive: true });
  const folder = join(home, "club-site");
  skillFolder(folder, "release-notes", "Write the release notes.");
  skillFolder(folder, "check-links", "Open every link once.");
  skillFolder(folder, "pdf", "Read and fill PDF forms.");

  const compose = async (at: string, script: ConstructorParameters<typeof ScriptedProvider>[0]) => {
    const clock = new SimulatedClock(at);
    const provider = new ScriptedProvider(script, clock);
    const rt: RuntimeApp = await composeRuntime({
      env: { FORERUNNER_HOME: home, FORERUNNER_PLAN_USD_MONTHLY: "100" },
      dirs,
      config: null,
      clock,
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      vault: new MemoryVault(),
      provider,
      gitHost: new MemoryGitHost("alice"),
      registryDir: REGISTRY,
      identity: { humanName: "Ada", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "1.0.0",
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
      return { status: res.status, body: (await res.json()) as Record<string, unknown> };
    };
    const close = async () => {
      await settleSessions(rt);
      await rt.close();
    };
    return { rt, clock, provider, call, close };
  };

  const ids: Record<string, string> = {};
  let projectId = "";

  it("stored at the plan as written (null, [] and lists) once a name not on is left out; a person's and chat's task none; the drawer and the plan card's figure follow it", async () => {
    const first = await compose("2026-12-06T09:00:00Z", [{ text: "Done." }]);
    try {
      const { rt, call } = first;
      const project = await rt.store.project.insert({
        name: "Club site",
        goal: "g",
        repos: [folder],
        settings: { repo_skills: REPO_SKILLS },
      });
      projectId = project.id;
      const task = (key: string, title: string, specialist: string, skills?: unknown) => ({
        key,
        title,
        outcome: `${title} is done`,
        acceptanceCriteria: [`${title} is done`],
        specialist,
        ...(skills !== undefined ? { skills } : {}),
      });
      const planned = await call("POST", `/projects/${project.id}/plan`, {
        tasks: [
          // pdf is the coder's: left out of the writer's task.
          task("notes", "Write the release notes", "writer-marketing", ["release-notes", "pdf"]),
          task("links", "Check every link", "writer-marketing"),
          task("page", "Build the page", "coder", []),
          // One name alone is a list of one.
          task("form", "Fill the club form", "coder", "pdf"),
          task("summary", "Write the summary", "writer-marketing", [
            "check-links",
            "release-notes",
          ]),
        ],
      });
      expect(planned.status).toBe(201);
      const rows = await rt.store.task.forProject(project.id, {}, { limit: 20 });
      const byTitle = (title: string) => rows.find((r) => r.title === title) as TaskRow;
      ids.notes = byTitle("Write the release notes").id;
      ids.links = byTitle("Check every link").id;
      ids.page = byTitle("Build the page").id;
      ids.form = byTitle("Fill the club form").id;
      ids.summary = byTitle("Write the summary").id;
      expect(rows.map((r) => [r.title, r.skills])).toEqual(
        expect.arrayContaining([
          ["Write the release notes", ["release-notes"]],
          ["Check every link", null],
          ["Build the page", []],
          ["Fill the club form", ["pdf"]],
          ["Write the summary", ["check-links", "release-notes"]],
        ]),
      );

      // A task the person writes (New task) has none of its own: every skill on for its
      // specialist.
      const added = await call("POST", `/projects/${project.id}/tasks`, {
        title: "Write the newsletter",
        outcome: "The newsletter is written",
        specialist: "writer-marketing",
      });
      expect(added.status).toBe(201);
      // One chat writes: the same.
      if (!rt.conversation) throw new Error("no conversation agent");
      const turn = {
        humanId: rt.human.id,
        agentId: rt.agent.id,
        activeProjectId: project.id,
        sessionId: await rt.conversation.conversationSessionId(rt.agent.id, null),
        source: "text" as const,
        wordsUsed: "add a task to write the club's welcome page",
      };
      const chatAdded = await rt.commands.execute(
        {
          name: "task.create",
          params: {
            title: "Write the welcome page",
            outcome: "The welcome page is written",
            specialist: "writer-marketing",
            project: project.id,
          },
        },
        turn,
      );
      expect(chatAdded.status).not.toBe("refused");
      const all = await rt.store.task.forProject(project.id, {}, { limit: 20 });
      const newsletter = all.find((r) => r.title === "Write the newsletter") as TaskRow;
      const welcome = all.find((r) => r.title === "Write the welcome page") as TaskRow;
      expect(newsletter.skills).toBeNull();
      expect(welcome?.skills).toBeNull();
      ids.newsletter = newsletter.id;

      // The task drawer says what its run would get.
      expect((await call("GET", `/tasks/${ids.notes}`)).body.skills).toEqual(["release-notes"]);
      expect((await call("GET", `/tasks/${ids.links}`)).body.skills).toEqual([
        "check-links",
        "release-notes",
      ]);
      expect((await call("GET", `/tasks/${ids.page}`)).body.skills).toEqual([]);
      expect((await call("GET", `/tasks/${ids.newsletter}`)).body.skills).toEqual([
        "check-links",
        "release-notes",
      ]);

      // The plan card's figure prices the skills each task gets: the same writer's task costs
      // most with every skill, less with one, least with none.
      const plan = ["all", "one", "none"].map((key) => ({
        key,
        title: "Write the release notes",
        outcome: "CHANGELOG.md has the release notes",
        acceptanceCriteria: ["CHANGELOG.md names each merged change"],
        specialist: "writer-marketing",
        ...(key === "one" ? { skills: ["release-notes"] } : key === "none" ? { skills: [] } : {}),
      }));
      await rt.store.humanRequest.insert({
        human_id: rt.human.id,
        project_id: project.id,
        kind: "approval",
        why: "The plan for Club site",
        steps: [],
        options: ["Approve and start", "Approve only", "Change it"],
        blocking: true,
        risk: "low",
        change_card: {
          key: `intake:${project.id}`,
          applied_at: null,
          proposal: {
            plan: { tasks: plan },
            firstSession: {
              items: plan.map((t) => ({ key: t.key, estimateUsdMicro: 100_000 })),
            },
          },
        } as never,
      });
      const inbox = await call("GET", "/inbox");
      const card = (inbox.body.requests as { planTasks?: unknown }[]).find((r) => r.planTasks);
      if (!card) throw new Error("no plan card");
      const figures = Object.fromEntries(
        (card.planTasks as { key: string; estimateUsdMicro: number; skills?: string[] }[]).map(
          (t) => [t.key, [t.estimateUsdMicro, t.skills ?? null]],
        ),
      );
      expect(figures.all?.[1]).toEqual(["check-links", "release-notes"]);
      expect(figures.one?.[1]).toEqual(["release-notes"]);
      expect(figures.none?.[1]).toEqual([]);
      const [all3, one, none] = [figures.all?.[0], figures.one?.[0], figures.none?.[0]] as number[];
      expect(all3).toBeGreaterThan(one as number);
      expect(one).toBeGreaterThan(none as number);
      // The difference is the listing's price, as the runner books it.
      const tokens = (skills: string[] | null) =>
        rt.skills.tokens({ project_id: project.id, specialist: "writer-marketing", skills });
      expect(tokens(null)).toBeGreaterThan(tokens(["release-notes"]));
      expect(tokens(["release-notes"])).toBeGreaterThan(tokens([]));
    } finally {
      await first.close();
    }
  }, 120_000);

  /**
   * fixup-skills-agents (SK-27, "kept by edits and splits"): the person splits a planned task
   * (the read-back and its yes, as the UI sends them); every part the split adds keeps the
   * plan's list as stored: [] stays none, a list stays those names, null stays every skill on
   * for the specialist. Before, a part was stored NULL whatever the task had, so a task the
   * project manager gave no skill (or one) gave each new part every skill on.
   */
  it("a split keeps the plan's list in every part it adds (null, [] and a list as stored), through POST /commands/execute and its yes", async () => {
    const mid = await compose("2026-12-06T09:30:00Z", [{ text: "Done." }]);
    try {
      const { rt, call } = mid;
      const split = async (key: string, titles: readonly [string, string, string]) => {
        const row = await rt.store.task.mustGet(ids[key] as string);
        const asked = await call("POST", "/commands/execute", {
          commands: [
            {
              name: "task.split",
              params: {
                task: row.id,
                parts: [
                  { title: titles[0], acceptance_criteria: row.acceptance_criteria },
                  { title: titles[1], acceptance_criteria: [] },
                  { title: titles[2], acceptance_criteria: [] },
                ],
                order: "in_turn",
              },
            },
          ],
          projectId,
        });
        expect(asked.body, JSON.stringify(asked.body)).toMatchObject({ status: "pending" });
        const yes = await call("POST", `/commands/${String(asked.body.pendingId)}/confirm`, {
          answer: "yes",
        });
        expect(yes.body, JSON.stringify(yes.body)).toMatchObject({ status: "done" });
        const all = await rt.store.task.forProject(projectId, {}, { limit: 40 });
        for (const [i, title] of titles.entries())
          ids[`${key}.${i}`] = (all.find((r) => r.title === title) as TaskRow).id;
      };
      await split("page", ["Build the page layout", "Build the page footer", "Build the menu"]);
      await split("notes", ["Write the notes intro", "Write the notes list", "Write the thanks"]);
      await split("links", ["Check the inner links", "Check the outer links", "Check the images"]);
      const read = async (key: string) => (await rt.store.task.mustGet(ids[key] as string)).skills;
      for (const i of [0, 1, 2]) {
        expect(await read(`page.${i}`)).toEqual([]);
        expect(await read(`notes.${i}`)).toEqual(["release-notes"]);
        expect(await read(`links.${i}`)).toBeNull();
      }
      // The task drawer of a new part says what its run gets: none for the coder's part, though
      // pdf is on for the coder; release-notes alone for the writer's.
      for (const i of [1, 2]) {
        expect((await call("GET", `/tasks/${ids[`page.${i}`]}`)).body.skills).toEqual([]);
        expect((await call("GET", `/tasks/${ids[`notes.${i}`]}`)).body.skills).toEqual([
          "release-notes",
        ]);
        expect((await call("GET", `/tasks/${ids[`links.${i}`]}`)).body.skills).toEqual([
          "check-links",
          "release-notes",
        ]);
      }
    } finally {
      await mid.close();
    }
  }, 120_000);

  it("read back after the daemon starts again: the same lists, the drawer says the same; a planned skill switched off since is left out of the run with a line in its log", async () => {
    const second = await compose("2026-12-06T10:00:00Z", [{ text: "Done. Lesson: none." }]);
    try {
      const { rt, clock, provider, call } = second;
      const read = async (key: string) => (await rt.store.task.mustGet(ids[key] as string)).skills;
      expect(await read("notes")).toEqual(["release-notes"]);
      expect(await read("links")).toBeNull();
      expect(await read("page")).toEqual([]);
      expect(await read("form")).toEqual(["pdf"]);
      expect(await read("summary")).toEqual(["check-links", "release-notes"]);
      expect(await read("newsletter")).toBeNull();
      // The parts a split added keep their lists across the restart.
      for (const i of [1, 2]) {
        expect(await read(`page.${i}`)).toEqual([]);
        expect(await read(`notes.${i}`)).toEqual(["release-notes"]);
        expect(await read(`links.${i}`)).toBeNull();
        expect((await call("GET", `/tasks/${ids[`page.${i}`]}`)).body.skills).toEqual([]);
      }
      // The drawer, from the project's skills read once since this start.
      expect((await call("GET", `/tasks/${ids.notes}`)).body.skills).toEqual(["release-notes"]);
      expect((await call("GET", `/tasks/${ids.form}`)).body.skills).toEqual(["pdf"]);
      expect((await call("GET", `/tasks/${ids.links}`)).body.skills).toEqual([
        "check-links",
        "release-notes",
      ]);

      // check-links switched off after the plan was approved (the panel's switch).
      const off = await call(
        "POST",
        `/skills/${encodeURIComponent(`repo:${projectId}:check-links`)}/toggle`,
        {
          enabled: false,
        },
      );
      expect(off.status).toBe(200);
      expect((await call("GET", `/tasks/${ids.summary}`)).body.skills).toEqual(["release-notes"]);

      // The summary's run: release-notes only, and the log says why check-links is not there.
      const warnings: string[] = [];
      rt.events.on("run", (e: { taskId: string; ev: RunEvent }) => {
        if (e.taskId === ids.summary && e.ev.type === "warning") warnings.push(e.ev.message);
      });
      const task = await rt.store.task.mustGet(ids.summary as string);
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
        item: planItemFor(task, "writer-marketing"),
        signal: new AbortController().signal,
      });
      const brief = JSON.stringify(provider.calls[0]?.messages ?? []);
      expect(brief).toContain("- release-notes: Write the release notes.");
      expect(brief).not.toContain("- check-links:");
      expect(warnings).toContain(
        "check-links is not switched on for the writer now, so this run goes without it.",
      );
    } finally {
      await second.close();
    }
  }, 120_000);
});
