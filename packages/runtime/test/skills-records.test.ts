import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import { MemoryVault } from "@forerunner/vault";
import { afterEach, describe, expect, it } from "vitest";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { createDaemonApp } from "../src/daemon/server.ts";
import { SKILLS_ARTIFACT_KEY, skillListingUsdMicro } from "../src/estimates/model.ts";
import { listingTokens } from "../src/skills/index.ts";
import { reviewSkillList, reviewSkillsTokens, reviewSkillTexts } from "../src/skills/review.ts";
import { workSkillTexts } from "../src/skills/work.ts";
import {
  AcceptingCriticProvider,
  removeHomes,
  ScriptedProvider,
  settleSessions,
} from "./helpers.ts";

/**
 * skills-run (U-089, SK-9, SK-10; ADR 0124): the whole runtime, composed as `fr daemon` composes
 * it over an on-disk store, with a scripted stand-in model (nothing is spawned). Project P is a
 * folder whose .claude/skills holds a, b and c; the person's choices put a and b on for the coder
 * and c on for the writer. A coder task of P:
 *
 * - the Start dialog's figure (GET /projects/:id/start-check) includes the price of the listing
 *   the run would be given (a and b), and drops it when the person switches both off in the
 *   Skills panel (POST /skills/:key/toggle);
 * - the session's start line for the task names that same figure;
 * - the run's Run row keeps a and b with their versions and where they came from, and the
 *   listing's tokens;
 * - the session log says 'Skills for this run, from this project's folder: a, b.' and 'Read the
 *   a skill.' as person lines, and says the same after a restart.
 */
const REGISTRY = join(process.cwd(), "evals", "registry");
const homes: string[] = [];
const open: RuntimeApp[] = [];

afterEach(async () => {
  const failures: unknown[] = [];
  for (const rt of open.splice(0)) {
    await settleSessions(rt).catch((e: unknown) => failures.push(e));
    await rt.close().catch(() => undefined);
  }
  try {
    removeHomes(homes.splice(0));
  } catch (e) {
    failures.push(e);
  }
  if (failures.length > 0) throw failures[0];
});

function skillFolder(root: string, name: string, description: string, body: string): void {
  const dir = join(root, ".claude", "skills", name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "SKILL.md"),
    `---\nname: ${name}\ndescription: ${description}\n---\n${body}\n`,
  );
}

async function compose(home: string, clock: SimulatedClock, provider: ScriptedProvider) {
  const dirs = appDirs({ env: { FORERUNNER_HOME: home } });
  mkdirSync(dirs.config, { recursive: true });
  const rt = await composeRuntime({
    env: { FORERUNNER_HOME: home },
    dirs,
    config: null,
    clock,
    stateUrl: `sqlite:${join(home, "state.sqlite")}`,
    vault: new MemoryVault(),
    provider: new AcceptingCriticProvider(provider),
    registryDir: REGISTRY,
    identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
    appVersion: "0.1.0-test",
    sandboxDetection: { engine: "none", reason: "test: no engine", checkedAt: clock.nowIso() },
    startServices: false,
  });
  open.push(rt);
  const { app, token } = createDaemonApp(rt);
  const call = async <T>(path: string, init: RequestInit = {}) => {
    const res = await app.request(path, {
      ...init,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    });
    return { status: res.status, json: (await res.json()) as T };
  };
  return { rt, call };
}

type Line = { type: string; text: string; audience: string };
type Check = { runnable: { taskId: string; estimate: { usdMicro: number } }[] };

describe("skills-run, wave 8: a run's skills on its Run row, in the session log and in every estimate (U-089, SK-9, SK-10)", () => {
  it("the Start dialog prices the listing, the start line names that figure, the Run row keeps the skills and the log says them, after a restart too", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-skills-records-"));
    homes.push(home);
    const clock = new SimulatedClock("2026-12-01T09:00:00Z");
    const provider = new ScriptedProvider(
      [{ tools: [{ name: "use_skill", input: { name: "a" } }] }, { text: "Done. Lesson: none." }],
      clock,
    );
    const first = await compose(home, clock, provider);
    const folder = join(home, "club-site");
    skillFolder(folder, "a", "Write release notes.", "Skill a: list each change in one line.");
    skillFolder(folder, "b", "Check links.", "Skill b: open every link once.");
    skillFolder(folder, "c", "Edit prose.", "Skill c: short sentences.");
    const project = await first.rt.store.project.insert({
      name: "Club site",
      goal: "g",
      autonomy_level: 2,
      repos: [folder],
      settings: {
        repo_skills: {
          a: { enabled: true, agents: ["coder"] },
          b: { enabled: true, agents: ["coder"] },
          c: { enabled: true, agents: ["writer-marketing"] },
        },
      },
    });
    const task = await first.rt.store.task.insert({
      project_id: project.id,
      title: "Write the release notes",
      outcome: "CHANGELOG.md has the release notes",
      acceptance_criteria: ["CHANGELOG.md names each change"],
      risk_tier: 0,
      status: "ready",
      priority: 5,
      specialist: "coder",
      est_cost_usd_micro: 100_000,
      reason: "seed",
    });
    const entries = await first.rt.skills.catalog.forProject(project.id);
    const ab = entries.filter((e) => e.name === "a" || e.name === "b");
    expect(ab.map((e) => [e.name, e.origin])).toEqual([
      ["a", "folder"],
      ["b", "folder"],
    ]);
    // U-109: the run's brief lists a and b and quotes their text.
    const tokens = listingTokens(workSkillTexts(ab));
    expect(tokens).toBeGreaterThan(listingTokens(ab));

    // The Start dialog's figure includes the listing's price; with a and b off, it does not.
    const figure = async () => {
      const r = await first.call<Check>(`/projects/${project.id}/start-check`);
      expect(r.status).toBe(200);
      const t = r.json.runnable.find((x) => x.taskId === task.id);
      expect(t, "the task is in the Start dialog's plan").toBeDefined();
      return t?.estimate.usdMicro ?? 0;
    };
    const withSkills = await figure();
    const toggle = async (name: string, enabled: boolean) => {
      const key = encodeURIComponent(`repo:${project.id}:${name}`);
      const r = await first.call(`/skills/${key}/toggle`, {
        method: "POST",
        body: JSON.stringify({ enabled }),
      });
      expect(r.status).toBe(200);
    };
    await toggle("a", false);
    await toggle("b", false);
    const without = await figure();
    // F24 part B: and the review of its work quotes a's and b's text (no skill is on for the
    // critic here), priced the same way.
    const quotedTokens = reviewSkillsTokens(reviewSkillTexts(reviewSkillList(ab, [])));
    expect(quotedTokens).toBeGreaterThan(0);
    expect(withSkills - without).toBe(skillListingUsdMicro(tokens + quotedTokens));
    // The writer's c is not the coder's: switching it off changes nothing.
    await toggle("a", true);
    await toggle("b", true);
    await toggle("c", false);
    expect(await figure()).toBe(withSkills);
    await toggle("c", true);
    expect(await first.rt.startCheck(project.id)).toMatchObject({
      runnable: [{ taskId: task.id, estimateUsdMicro: withSkills }],
    });

    // The session runs the task; its start line names the same figure.
    const grant = await first.rt.sessionGrant(project.id);
    const result = await first.rt.runner.start({
      agentId: first.rt.agent.id,
      projectId: project.id,
      trigger: "manual",
      budgetCapUsdMicro: 5_000_000,
      grant,
    });
    await settleSessions(first.rt);
    const doneRow = await first.rt.store.task.mustGet(task.id);
    expect(doneRow.status, doneRow.reason ?? "").toBe("done");
    const events = await first.rt.store.event.list(result.sessionId, 0, 1000);
    const started = events.find(
      (e) => e.type === "task.started" && (e.payload as { taskId?: string }).taskId === task.id,
    );
    expect(started?.payload).toMatchObject({ estimateUsdMicro: withSkills });

    // The Run row keeps a and b, their versions and where they came from, and the tokens.
    const work = (await first.rt.store.run.forTask(task.id)).filter(
      (r) => r.specialist !== "critic",
    );
    expect(work).toHaveLength(1);
    const skillsArtifact = (work[0]?.artifacts ?? []).find(
      (a) => !!a && typeof a === "object" && SKILLS_ARTIFACT_KEY in (a as object),
    );
    expect(skillsArtifact).toEqual({
      skills: {
        list: ab.map((e) => ({
          name: e.name,
          version: e.version,
          origin: "folder",
          source: null,
          full: true,
        })),
        tokens,
      },
    });

    // The session log says which skills the run had and the skill it read, as person lines.
    // skills-find (W8j-skrv-runlinelong): the place is said once for its skills.
    const SKILLS_LINE =
      "Skills for this run, from this project's folder: a, b. The agent got each skill's full text.";
    const READ_LINE = "Read the a skill.";
    const personLines = async (call: typeof first.call) => {
      const r = await call<Line[]>(`/sessions/${result.sessionId}/events`);
      expect(r.status).toBe(200);
      return r.json.filter((l) => l.audience === "person").map((l) => l.text);
    };
    const before = await personLines(first.call);
    expect(before.filter((l) => l === SKILLS_LINE)).toHaveLength(1);
    expect(before.filter((l) => l === READ_LINE)).toHaveLength(1);
    expect(before.indexOf(SKILLS_LINE)).toBeGreaterThan(
      before.findIndex((l) => l.includes("started Write the release notes")),
    );
    expect(before.indexOf(READ_LINE)).toBeGreaterThan(before.indexOf(SKILLS_LINE));
    // The writer's c is never named.
    expect(before.join("\n")).not.toMatch(/\bc \(this project/);

    // After a restart the log and the Run row say the same.
    await settleSessions(first.rt);
    await first.rt.close();
    open.splice(open.indexOf(first.rt), 1);
    const second = await compose(home, clock, provider);
    expect(await personLines(second.call)).toEqual(before);
    const again = (await second.rt.store.run.forTask(task.id)).find(
      (r) => r.specialist !== "critic",
    );
    expect(again?.artifacts).toContainEqual(skillsArtifact);
  });
});
