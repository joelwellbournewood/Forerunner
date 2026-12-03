import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import type { ProjectRow, TaskRow } from "@forerunner/state";
import { FakeProvider, type ModelRequest, textReply, toolReply } from "@forerunner/testenv";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, describe, expect, it } from "vitest";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { createDaemonApp } from "../src/daemon/server.ts";
import { removeHomes, settleSessions } from "./helpers.ts";

/**
 * w8f-chat-tail, wave 8 (W8e-left-54, L4-chat-105 first; ADR 0117's Make one project): a closed
 * project's lessons reach the project it joined. Memory retrieval kept a lesson only for the
 * request's one project (`r.project_id !== projectId`), so after Make one project the lessons the
 * closed project's sessions recorded never reached the kept project's sessions, task briefs or
 * chat. Now `MemoryLoop.recall` reads the kept project's `joined_from` at each recall and asks for
 * those projects too, so an Undo of the join stops them at once. Composed daemon on a file
 * database, the person's routes (POST /commands/execute, POST /changes/:id/undo, POST /chat), the
 * stand-in model; the runner's start as Start does.
 */
const REGISTRY = join(process.cwd(), "evals", "registry");
const LESSON = "Kite club pages carry the blue kite banner at the top of every club page.";

const homes: string[] = [];
afterAll(() => removeHomes(homes));

describe("w8f-chat-tail, wave 8: a closed project's lessons reach the project it joined (L4-chat-105)", () => {
  it("before Make one project the kept project's recall, task brief and chat lack the closed project's lesson; after it they carry it, after a restart too; after Undo of the join, none does", async () => {
    const clock = new SimulatedClock("2026-12-02T08:00:00Z");
    const home = mkdtempSync(join(tmpdir(), "fr-join-lessons-"));
    homes.push(home);
    let rt = undefined as unknown as RuntimeApp;
    let app: ReturnType<typeof createDaemonApp>["app"];
    let token: string;
    let provider: FakeProvider;
    const compose = async () => {
      const reviewing = (req: ModelRequest) =>
        (req.tools ?? []).some((t) => t.name === "submit_review");
      const answered = (req: ModelRequest) =>
        JSON.stringify(req.messages.at(-1)?.content ?? "").includes("tool_result");
      provider = new FakeProvider({
        replies: [
          toolReply(
            "submit_review",
            {
              grade: 92,
              confidence: "high",
              verdict: "accept",
              summary: "The page is written.",
              findings: [],
              criteria: [],
              checks_run: [],
            },
            undefined,
            { when: (r) => reviewing(r) && !answered(r), times: Number.POSITIVE_INFINITY },
          ),
          textReply("Done as asked.", { times: Number.POSITIVE_INFINITY }),
        ],
        clock,
        latency: "none",
      });
      rt = await composeRuntime({
        env: { FORERUNNER_HOME: home },
        dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
        config: null,
        clock,
        stateUrl: `sqlite:${join(home, "state.sqlite")}`,
        vault: new MemoryVault(),
        provider,
        registryDir: REGISTRY,
        identity: { humanName: "Robin", timezone: "Europe/Zurich", agentName: "Alice" },
        appVersion: "0.1.0-test",
        sandboxDetection: { engine: "none", reason: "test: no engine", checkedAt: clock.nowIso() },
        startServices: false,
      });
      ({ app, token } = createDaemonApp(rt));
    };
    const close = async () => {
      await settleSessions(rt);
      await rt.close();
    };
    const post = async <T>(path: string, body: unknown = {}) => {
      const res = await app.request(path, {
        method: "POST",
        body: JSON.stringify(body),
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      });
      return { status: res.status, json: (await res.json()) as T };
    };
    /** The runner's recall for the kept project (the port the runner and the executor use). */
    const recalled = async (projectId: string) =>
      (
        await rt.memory.recall({
          agentId: rt.agent.id,
          kind: "principal",
          projectId,
          query: "Write the club page with its kite banner",
          maxTokens: 1500,
        })
      ).block;
    /** A ready task of the kept project, run in a session as Start does: its brief. */
    const briefOf = async (projectId: string, title: string): Promise<string> => {
      await rt.store.task.insert({
        project_id: projectId,
        title,
        outcome: `${title}: the club page shows the kite banner`,
        status: "ready",
        specialist: "coder",
        risk_tier: 0,
      } as never);
      const before = provider.calls.length;
      await rt.runner.start({
        agentId: rt.agent.id,
        projectId,
        trigger: "manual",
        budgetCapUsdMicro: 5_000_000,
        grant: {
          allowedTools: rt.toolsForRun().names(),
          allowedPaths: [],
          allowedDomains: [],
          grantedSecrets: [],
        },
      });
      await settleSessions(rt);
      const brief = provider.calls
        .slice(before)
        .map((c) => {
          const first = c.request.messages[0]?.content;
          return typeof first === "string" ? first : JSON.stringify(first ?? "");
        })
        .find((m) => m.startsWith("# Task brief") && m.includes(title));
      if (!brief) {
        const sessions = await rt.store.session.forProject(projectId, { limit: 5 });
        const tasks = await rt.store.task.forProject(projectId, {}, { limit: 20 });
        throw new Error(
          `no brief for ${title}: sessions ${JSON.stringify(sessions.map((s) => [s.status, s.summary]))}; tasks ${JSON.stringify(tasks.map((t) => [t.title, t.status, t.reason]))}`,
        );
      }
      return brief;
    };
    /** What chat's model reads for the person's question in the kept project's Chat tab. */
    const chatReads = async (projectId: string): Promise<string> => {
      const before = provider.calls.length;
      const r = await post<{ reply?: string }>("/chat", {
        humanId: rt.human.id,
        agentId: rt.agent.id,
        projectId,
        projectTab: true,
        text: "which banner do the club pages carry?",
        source: "text",
      });
      expect(r.status, JSON.stringify(r.json)).toBe(200);
      return JSON.stringify(provider.calls.slice(before).map((c) => c.request.messages));
    };

    await compose();
    const folder = join(home, "kites");
    mkdirSync(folder, { recursive: true });
    const site: ProjectRow = await rt.store.project.insert({
      name: "Site",
      goal: "A site",
      repos: [folder],
      autonomy_level: 3,
    });
    const kite: ProjectRow = await rt.store.project.insert({
      name: "Kite club",
      goal: "Kites",
      repos: [folder],
      autonomy_level: 3,
    });
    // A lesson the closed project's sessions recorded (the principal's own memory).
    const kept = await rt.memory.service.rememberFromSession({
      agentId: rt.agent.id,
      sessionId: "kite-session",
      projectId: kite.id,
      lessons: [{ text: LESSON, tags: ["club-page"] }],
    });
    expect(kept.rejected).toEqual([]);
    // In its own project the lesson is recalled; the kept project does not see it yet.
    expect(await recalled(kite.id)).toContain(LESSON);
    expect(await recalled(site.id)).not.toContain(LESSON);
    expect(await briefOf(site.id, "Write the club page")).not.toContain(LESSON);
    expect(await chatReads(site.id)).not.toContain(LESSON);

    // Make one project (the Overview's button sends this).
    const joined = await post<{ status: string; changeLogId?: string }>("/commands/execute", {
      commands: [{ name: "project.join", params: { keep: site.id, close: [kite.id] } }],
      wordsUsed: "Make one project (Overview)",
      source: "ui",
      confirm: "tap",
    });
    expect(joined.json.status, JSON.stringify(joined.json)).toBe("done");
    const changeId = joined.json.changeLogId ?? "";
    expect(recalledLine(await recalled(site.id))).toEqual([LESSON]);
    expect(await briefOf(site.id, "Write the club page again")).toContain(LESSON);
    expect(await chatReads(site.id)).toContain(LESSON);
    // The daemon starts again on the same home: the join is stored, so the lesson still comes.
    await close();
    await compose();
    expect(recalledLine(await recalled(site.id))).toEqual([LESSON]);

    // Undo on Changes: the closed project is back on its own and its lesson stays there.
    const undone = await post<{ status: string }>(`/changes/${changeId}/undo`);
    expect(undone.json.status, JSON.stringify(undone.json)).toBe("done");
    expect(await recalled(site.id)).not.toContain(LESSON);
    expect(await briefOf(site.id, "Write the club page a third time")).not.toContain(LESSON);
    expect(await chatReads(site.id)).not.toContain(LESSON);
    expect(await recalled(kite.id)).toContain(LESSON);
    const tasks: TaskRow[] = await rt.store.task.forProject(site.id, {}, { limit: 20 });
    expect(tasks.length).toBeGreaterThan(0);
    await close();
  }, 120_000);
});

/** The lesson texts of a rendered block (each line ends with the lesson's text). */
function recalledLine(block: string): string[] {
  return block
    .split("\n")
    .filter((l) => l.startsWith("- ["))
    .map((l) => l.replace(/^- \[[^\]]+\] \([^)]*\) /, ""));
}

/**
 * w8i-carried-minor, wave 8 (W8h-ct8-minor, review NB7): `joinedFromOf` read one level only, so
 * after Kite club was joined into Site and Site into Club, Club's recall lacked Kite club's
 * lesson. The recall follows the chain of joins now, and an Undo anywhere in it stops it at once.
 */
describe("w8i-carried-minor, wave 8: a lesson follows a chain of joins (W8h-ct8-minor NB7)", () => {
  it("Kite club into Site, then Site into Club: Club's recall carries Kite club's lesson, after a restart too; after Undo of the second join it does not", async () => {
    const clock = new SimulatedClock("2026-12-03T08:00:00Z");
    const home = mkdtempSync(join(tmpdir(), "fr-join-chain-"));
    homes.push(home);
    let rt = undefined as unknown as RuntimeApp;
    let app: ReturnType<typeof createDaemonApp>["app"];
    let token: string;
    const compose = async () => {
      rt = await composeRuntime({
        env: { FORERUNNER_HOME: home },
        dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
        config: null,
        clock,
        stateUrl: `sqlite:${join(home, "state.sqlite")}`,
        vault: new MemoryVault(),
        provider: new FakeProvider({ replies: [textReply("Noted.")], clock, latency: "none" }),
        registryDir: REGISTRY,
        identity: { humanName: "Robin", timezone: "Europe/Zurich", agentName: "Alice" },
        appVersion: "0.1.0-test",
        sandboxDetection: { engine: "none", reason: "test: no engine", checkedAt: clock.nowIso() },
        startServices: false,
      });
      ({ app, token } = createDaemonApp(rt));
    };
    const post = async <T>(path: string, body: unknown = {}) => {
      const res = await app.request(path, {
        method: "POST",
        body: JSON.stringify(body),
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      });
      return { status: res.status, json: (await res.json()) as T };
    };
    const recalled = async (projectId: string) =>
      (
        await rt.memory.recall({
          agentId: rt.agent.id,
          kind: "principal",
          projectId,
          query: "Write the club page with its kite banner",
          maxTokens: 1500,
        })
      ).block;
    const joinInto = async (keep: string, close: string) => {
      const r = await post<{ status: string; changeLogId?: string }>("/commands/execute", {
        commands: [{ name: "project.join", params: { keep, close: [close] } }],
        wordsUsed: "Make one project (Overview)",
        source: "ui",
        confirm: "tap",
      });
      expect(r.json.status, JSON.stringify(r.json)).toBe("done");
      return r.json.changeLogId ?? "";
    };
    await compose();
    try {
      const folder = join(home, "kites");
      mkdirSync(folder, { recursive: true });
      const made = async (name: string) =>
        rt.store.project.insert({ name, goal: name, repos: [folder], autonomy_level: 3 });
      const kite: ProjectRow = await made("Kite club");
      const site: ProjectRow = await made("Site");
      const club: ProjectRow = await made("Club");
      await rt.memory.service.rememberFromSession({
        agentId: rt.agent.id,
        sessionId: "kite-session",
        projectId: kite.id,
        lessons: [{ text: LESSON, tags: ["club-page"] }],
      });
      await joinInto(site.id, kite.id);
      expect(recalledLine(await recalled(site.id))).toEqual([LESSON]);
      const second = await joinInto(club.id, site.id);
      // Before: [] (Club's joined_from names Site only, and Site's lesson list was empty).
      expect(recalledLine(await recalled(club.id))).toEqual([LESSON]);
      await settleSessions(rt);
      await rt.close();
      await compose();
      expect(recalledLine(await recalled(club.id))).toEqual([LESSON]);
      const undone = await post<{ status: string }>(`/changes/${second}/undo`);
      expect(undone.json.status, JSON.stringify(undone.json)).toBe("done");
      expect(await recalled(club.id)).not.toContain(LESSON);
      expect(recalledLine(await recalled(site.id))).toEqual([LESSON]);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);
});
