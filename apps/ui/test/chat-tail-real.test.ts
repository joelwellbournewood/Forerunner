// @vitest-environment node
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { appDirs, join, SystemClock } from "@forerunner/platform";
import { conversationOfCard } from "@forerunner/runtime/conversation/transcript";
import { composeRuntime } from "@forerunner/runtime/daemon/compose";
import { createDaemonApp } from "@forerunner/runtime/daemon/server";
import { GITHUB_WAIT_REASON } from "@forerunner/runtime/session/github-wait";
import {
  GITHUB_WAIT_PREPARED,
  prepareWork,
  previewWork,
} from "@forerunner/runtime/session/prepared-work";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, describe, expect, it } from "vitest";
import { removeHomes, settleSessions } from "../../../packages/runtime/test/helpers.ts";
import { ModelCallLog } from "../../../testenv/src/bench/call-log.ts";
import { benchOptionsFromEnv, createRolePlayer } from "../../../testenv/src/bench/role-player.ts";
import { createClient } from "../src/api/client.ts";

/**
 * w8f-chat-tail, wave 8: chat's carried work at the boundary the person uses, the UI's own client
 * against the real daemon (validation rules 1 and 3) with the bench stand-in model. Each later
 * area appends its own describe block, '<key>, wave 8'.
 */

const REGISTRY = fileURLToPath(new URL("../../../evals/registry", import.meta.url));
const NO_ENGINE = {
  engine: "none" as const,
  problem: "not_installed" as const,
  reason: "test: no engine",
  checkedAt: "2026-03-05T08:00:00.000Z",
};

const homes: string[] = [];
afterAll(() => removeHomes(homes));

async function open(prefix: string, opts: { home?: string; env?: Record<string, string> } = {}) {
  const dir = opts.home ?? mkdtempSync(join(tmpdir(), prefix));
  if (!opts.home) homes.push(dir);
  const log = new ModelCallLog({ file: join(dir, "model-calls.jsonl") });
  const provider = createRolePlayer(
    benchOptionsFromEnv({ FORERUNNER_BENCH_DELAY_MS: "0", ...opts.env }, log),
  );
  const rt = await composeRuntime({
    env: { FORERUNNER_HOME: dir },
    dirs: appDirs({ env: { FORERUNNER_HOME: dir } }),
    config: null,
    clock: new SystemClock(),
    stateUrl: `sqlite:${join(dir, "state.sqlite")}`,
    vault: new MemoryVault(),
    provider,
    registryDir: REGISTRY,
    identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
    appVersion: "0.0.0-ui-contract",
    sandboxDetection: NO_ENGINE,
    startServices: false,
  });
  const { app, token } = createDaemonApp(rt);
  const client = createClient(
    {
      baseUrl: "http://daemon.test",
      token,
      source: "env",
      installId: null,
      platform: null,
      shellVersion: null,
    },
    (input, init) => Promise.resolve(app.request(input, init)),
  );
  const me = await client.me();
  const agentId = (await client.agents())[0]?.id ?? "";
  const chat = (projectId: string, text: string) =>
    client.chat({ humanId: me.id, agentId, projectId, projectTab: true, text, source: "text" });
  return { rt, client, me, agentId, chat, home: dir };
}
type Opened = Awaited<ReturnType<typeof open>>;

/** "When work is ready: Start a session by itself", as Settings sends it: a yes, then done. */
async function startByItself(a: Opened, projectId: string) {
  const asked = await a.client.executeCommands({
    commands: [
      { name: "settings.set", params: { key: "start_by_itself", value: true, project: projectId } },
    ],
    source: "ui",
  });
  expect((await a.client.confirmCommand(asked.pendingId ?? "", { answer: "yes" })).status).toBe(
    "done",
  );
}

/** The person's own clock now in their zone (HH:MM), moved by `minutes`. */
function zurichClock(minutes: number): string {
  const d = new Date(Date.now() + minutes * 60_000);
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: "Europe/Zurich",
  }).format(d);
}

const draftBody = (title: string) => ({
  title,
  outcome: `${title} is done`,
  acceptanceCriteria: ["it is done"],
  riskTier: 1,
  specialist: "coder",
  status: "draft" as const,
});

/**
 * w8f-chat-tail (W8g-sm2-preview, never cut; the fixer's new problem in W8g-start-money): chat's
 * read-back of a move that makes a task ready said what prepared work does next by
 * `previewWork`, which read no task rows and no fact that holds a hands-off start: with "Start a
 * session by itself" on it always answered 'A session started for it (this project starts by
 * itself when work is ready).', while the Yes (`prepareWork`) started nothing for work that only
 * waits for GitHub (W8g-ghw2-handsoff), nothing while sessions are stopped, and held the start in
 * quiet hours. Now the read-back follows `prepareWork`'s steps, read-only.
 */
describe("w8f-chat-tail, wave 8: chat's read-back of a move says what the Yes does with 'Start a session by itself' on (W8g-sm2-preview)", () => {
  it("the person's own words: chat's 'make it ready' reads back that a session starts for it; the Yes says one started, and exactly one session ran it", async () => {
    const a = await open("fr-ui-chat-tail-preview-start-");
    try {
      const project = await a.client.createProject({ name: "Quote page", goal: "A quote page" });
      await startByItself(a, project.id);
      const task = await a.client.createTask(project.id, draftBody("Write the intro"));
      const asked = await a.chat(
        project.id,
        'tool: task_transition {"task": "Write the intro", "to": "ready"}',
      );
      expect(asked.pendingConfirmation?.readback).toBe(
        'Make "Write the intro" ready? A session starts for it (this project starts by itself when work is ready).',
      );
      // Nothing moved or started before the Yes.
      expect((await a.rt.store.task.mustGet(task.id)).status).toBe("draft");
      expect(await a.client.sessions({ projectId: project.id })).toEqual([]);
      const yes = await a.chat(project.id, "yes");
      expect(yes.reply).toContain(
        '"Write the intro" is ready. A session started for it (this project starts by itself when work is ready).',
      );
      await settleSessions(a.rt);
      expect((await a.client.sessions({ projectId: project.id })).length).toBe(1);
    } finally {
      await settleSessions(a.rt);
      await a.rt.close();
    }
  }, 60_000);

  it("the agent's own change (its turn read a record): the read-back says it runs at the next Start, and after the Yes no session starts", async () => {
    const a = await open("fr-ui-chat-tail-preview-agent-");
    try {
      const project = await a.client.createProject({ name: "Quote page", goal: "A quote page" });
      await startByItself(a, project.id);
      const task = await a.client.createTask(project.id, draftBody("Write the intro"));
      const asked = await a.chat(
        project.id,
        'tool: recall {"words": "intro"} then tool: task_transition {"task": "Write the intro", "to": "ready"}',
      );
      expect(asked.pendingConfirmation?.readback).toBe(
        'Make "Write the intro" ready? It runs at your next Start.',
      );
      const yes = await a.chat(project.id, "yes");
      expect(yes.reply).toContain('"Write the intro" is ready. It runs at your next Start.');
      expect((await a.rt.store.task.mustGet(task.id)).status).toBe("ready");
      await settleSessions(a.rt);
      expect(await a.client.sessions({ projectId: project.id })).toEqual([]);
    } finally {
      await settleSessions(a.rt);
      await a.rt.close();
    }
  }, 60_000);

  it("sessions stopped: chat's 'make it ready' reads back that sessions are stopped and it runs at the next Start once allowed; the Yes says the same and starts nothing", async () => {
    const a = await open("fr-ui-chat-tail-preview-stop-");
    try {
      const project = await a.client.createProject({ name: "Quote page", goal: "A quote page" });
      await startByItself(a, project.id);
      const task = await a.client.createTask(project.id, draftBody("Write the intro"));
      await a.client.kill({ scope: "all" });
      const asked = await a.chat(
        project.id,
        'tool: task_transition {"task": "Write the intro", "to": "ready"}',
      );
      expect(asked.pendingConfirmation?.readback).toBe(
        'Make "Write the intro" ready? Sessions are stopped; it runs at your next Start once you allow them again.',
      );
      const yes = await a.chat(project.id, "yes");
      expect(yes.reply).toContain(
        '"Write the intro" is ready. Sessions are stopped; it runs at your next Start once you allow them again.',
      );
      expect((await a.rt.store.task.mustGet(task.id)).status).toBe("ready");
      expect(await a.client.sessions({ projectId: project.id })).toEqual([]);
      expect(a.rt.scheduler.pendingFor(a.rt.agent.id)).toBeUndefined();
    } finally {
      await settleSessions(a.rt);
      await a.rt.close();
    }
  }, 60_000);

  it("quiet hours: chat's 'make it ready' reads back that it runs after the quiet hours, as the Yes then says; no session starts in them", async () => {
    const a = await open("fr-ui-chat-tail-preview-quiet-");
    try {
      const project = await a.client.createProject({ name: "Quote page", goal: "A quote page" });
      await startByItself(a, project.id);
      const quiet = await a.client.executeCommands({
        commands: [
          {
            name: "settings.set",
            params: {
              key: "quiet_hours",
              value: { start: zurichClock(-60), end: zurichClock(60) },
            },
          },
        ],
        source: "ui",
      });
      if (quiet.status === "pending")
        await a.client.confirmCommand(quiet.pendingId ?? "", { answer: "yes" });
      const task = await a.client.createTask(project.id, draftBody("Write the intro"));
      const asked = await a.chat(
        project.id,
        'tool: task_transition {"task": "Write the intro", "to": "ready"}',
      );
      expect(asked.pendingConfirmation?.readback).toBe(
        'Make "Write the intro" ready? It runs after your quiet hours.',
      );
      const yes = await a.chat(project.id, "yes");
      expect(yes.reply).toContain('"Write the intro" is ready. It runs after your quiet hours.');
      expect((await a.rt.store.task.mustGet(task.id)).status).toBe("ready");
      expect(await a.client.sessions({ projectId: project.id })).toEqual([]);
    } finally {
      await settleSessions(a.rt);
      await a.rt.close();
    }
  }, 60_000);

  it("a task that waits for GitHub: the read-back's line and the Yes's line are one sentence, 'Ready: it runs at your next Start once GitHub answers.', and neither starts a session", async () => {
    const a = await open("fr-ui-chat-tail-preview-github-");
    try {
      const project = await a.client.createProject({ name: "Quote page", goal: "A quote page" });
      await startByItself(a, project.id);
      const task = await a.client.createTask(project.id, draftBody("Write the intro"));
      // The state a session leaves when the task could not begin: ready, with the wait's reason.
      await a.rt.store.task.patch(task.id, { status: "ready", reason: GITHUB_WAIT_REASON });
      const starts: unknown[] = [];
      const deps = {
        store: a.rt.store,
        start: async (req: unknown) => {
          starts.push(req);
          return { id: "s", result: "started" as const };
        },
        now: () => new Date().toISOString(),
      };
      const req = {
        agentId: a.rt.agent.id,
        projectId: project.id,
        taskIds: [task.id],
        by: "person" as const,
      };
      expect(await previewWork(deps, req)).toBe(GITHUB_WAIT_PREPARED);
      expect(GITHUB_WAIT_PREPARED).toBe("Ready: it runs at your next Start once GitHub answers.");
      expect(await prepareWork(deps, { ...req, reason: "a task change made it ready" })).toEqual({
        outcome: "waits_start",
        line: GITHUB_WAIT_PREPARED,
      });
      expect(starts).toEqual([]);
      expect(await a.client.sessions({ projectId: project.id })).toEqual([]);
    } finally {
      await settleSessions(a.rt);
      await a.rt.close();
    }
  }, 60_000);

  /**
   * fixup-w8f-chat-tail (the review's blocking finding): the read-back reads the named task as it
   * will be once the move makes it ready, as the Yes's `prepareWork` does (`runnableNow`): a task
   * that waits for an unfinished task, or one planned for the person, is no work a session runs,
   * so neither the read-back nor the Yes says a session starts. Before the fix-up, both read back
   * 'A session starts for it (this project starts by itself when work is ready).' and the Yes said
   * only '"X" is ready.' with no session.
   */
  it("a task that waits for an unfinished task: the read-back promises no start, the Yes says the same, and no session starts", async () => {
    const a = await open("fr-ui-chat-tail-preview-waits-");
    try {
      const project = await a.client.createProject({ name: "Quote page", goal: "A quote page" });
      await startByItself(a, project.id);
      const outline = await a.client.createTask(project.id, draftBody("Write the outline"));
      const task = await a.client.createTask(project.id, {
        ...draftBody("Write the intro"),
        dependsOn: [outline.id],
      });
      const asked = await a.chat(
        project.id,
        'tool: task_transition {"task": "Write the intro", "to": "ready"}',
      );
      expect(asked.pendingConfirmation?.readback).toBe('Make "Write the intro" ready?');
      const yes = await a.chat(project.id, "yes");
      expect(yes.reply).toBe('"Write the intro" is ready.');
      expect((await a.rt.store.task.mustGet(task.id)).status).toBe("ready");
      expect(await a.client.sessions({ projectId: project.id })).toEqual([]);
      expect(a.rt.scheduler.pendingFor(a.rt.agent.id)).toBeUndefined();
    } finally {
      await settleSessions(a.rt);
      await a.rt.close();
    }
  }, 60_000);

  it("a task planned for the person: the read-back promises no start, the Yes says the same, and no session starts", async () => {
    const a = await open("fr-ui-chat-tail-preview-person-");
    try {
      const project = await a.client.createProject({ name: "Quote page", goal: "A quote page" });
      await startByItself(a, project.id);
      const task = await a.client.createTask(project.id, {
        ...draftBody("Call the printer"),
        specialist: "person",
      });
      const asked = await a.chat(
        project.id,
        'tool: task_transition {"task": "Call the printer", "to": "ready"}',
      );
      expect(asked.pendingConfirmation?.readback).toBe('Make "Call the printer" ready?');
      const yes = await a.chat(project.id, "yes");
      expect(yes.reply).toBe('"Call the printer" is ready.');
      expect((await a.rt.store.task.mustGet(task.id)).status).toBe("ready");
      expect(await a.client.sessions({ projectId: project.id })).toEqual([]);
      expect(a.rt.scheduler.pendingFor(a.rt.agent.id)).toBeUndefined();
    } finally {
      await settleSessions(a.rt);
      await a.rt.close();
    }
  }, 60_000);

  it("the siblings that share the read-back, Reopen and Resume of a task that waits for an unfinished task, promise no start either; without the setting the read-back no longer says 'It runs at your next Start.'", async () => {
    const a = await open("fr-ui-chat-tail-preview-siblings-");
    try {
      const project = await a.client.createProject({ name: "Quote page", goal: "A quote page" });
      const outline = await a.client.createTask(project.id, draftBody("Write the outline"));
      const intro = await a.client.createTask(project.id, {
        ...draftBody("Write the intro"),
        dependsOn: [outline.id],
      });
      const ending = await a.client.createTask(project.id, {
        ...draftBody("Write the ending"),
        dependsOn: [outline.id],
      });
      // The setting off: the Yes says no line, so the read-back says none.
      await a.rt.store.task.patch(intro.id, { status: "cancelled", reason: "Cancelled by you" });
      const off = await a.chat(project.id, 'tool: task_reopen {"task": "Write the intro"}');
      expect(off.pendingConfirmation?.readback).toBe(
        'Reopen "Write the intro"? It is ready again.',
      );
      await a.chat(project.id, "no");
      await startByItself(a, project.id);
      const reopen = await a.chat(project.id, 'tool: task_reopen {"task": "Write the intro"}');
      expect(reopen.pendingConfirmation?.readback).toBe(
        'Reopen "Write the intro"? It is ready again.',
      );
      const reopened = await a.chat(project.id, "yes");
      expect(reopened.reply).toBe('Reopened "Write the intro": it is ready again.');
      expect((await a.rt.store.task.mustGet(intro.id)).status).toBe("ready");
      await a.rt.store.task.patch(ending.id, { status: "needs_human", reason: "Paused by you" });
      const resume = await a.chat(project.id, 'tool: task_resume {"task": "Write the ending"}');
      expect(resume.pendingConfirmation?.readback).toBe(
        'Resume "Write the ending"? It is ready again.',
      );
      const resumed = await a.chat(project.id, "yes");
      expect(resumed.reply).toBe('"Write the ending" is ready again.');
      expect((await a.rt.store.task.mustGet(ending.id)).status).toBe("ready");
      expect(await a.client.sessions({ projectId: project.id })).toEqual([]);
      expect(a.rt.scheduler.pendingFor(a.rt.agent.id)).toBeUndefined();
    } finally {
      await settleSessions(a.rt);
      await a.rt.close();
    }
  }, 60_000);
});

/**
 * w8f-chat-tail (W8e-left-54, L4-chat-113; live check 4: "The session_last lookup also reported no
 * session"): a tool's name in a reply reaches the person in their words, in the reply and in the
 * conversation kept for the Chat tab.
 */
describe("w8f-chat-tail, wave 8: a chat reply names no tool (L4-chat-113)", () => {
  it("the model's 'The session_last lookup ...' reaches the person as 'The last session ...', in the reply and the stored conversation", async () => {
    const a = await open("fr-ui-chat-tail-toolname-");
    try {
      const project = await a.client.createProject({ name: "Quote page", goal: "A quote page" });
      const r = await a.chat(
        project.id,
        "tool: session_last {} then say: The session_last lookup also reported no session.",
      );
      expect(r.reply).toBe("[stand-in model] The last session also reported no session.");
      const kept = await a.client.conversation(project.id);
      // The person's own line keeps what they typed; the reply kept is the person's words.
      expect(kept.turns.at(-1)?.reply?.text).toBe(
        "[stand-in model] The last session also reported no session.",
      );
    } finally {
      await settleSessions(a.rt);
      await a.rt.close();
    }
  }, 60_000);
});

/**
 * w8f-chat-tail (W8e-left-77, W8c-left-23): a card chat files keeps the conversation it was read
 * back in, so the screens of that conversation are told when it closes without reading up to 400
 * chat.reply rows of the session; a card filed before keeps the scan.
 */
describe("w8f-chat-tail, wave 8: a card finds its conversation without scanning (W8e-left-77)", () => {
  it("a read-back chat files keeps its conversation: found with no chat.reply row read, also past 400 later replies; an older card without it is found by the scan", async () => {
    const a = await open("fr-ui-chat-tail-cardconv-");
    try {
      const project = await a.client.createProject({ name: "Quote page", goal: "A quote page" });
      await a.client.createTask(project.id, draftBody("Write the intro"));
      const asked = await a.chat(
        project.id,
        'tool: task_transition {"task": "Write the intro", "to": "ready"}',
      );
      const cardId = asked.pendingConfirmation?.id ?? "";
      expect(cardId).not.toBe("");
      const card = await a.rt.store.humanRequest.mustGet(cardId);
      expect((card.change_card as { conversation?: unknown }).conversation).toBe(project.id);
      const sessionId = card.session_id ?? "";
      // 401 later replies in the same conversation session (more than the scan reads).
      for (let i = 0; i < 401; i++)
        await a.rt.store.event.append(sessionId, "chat.reply", {
          transcriptId: `later-${i}`,
          text: `reply ${i}`,
          conversationProjectId: null,
        } as never);
      let scanned = 0;
      const counting = {
        humanRequest: a.rt.store.humanRequest,
        event: {
          ofTypes: async (...args: Parameters<typeof a.rt.store.event.ofTypes>) => {
            const rows = await a.rt.store.event.ofTypes(...args);
            scanned += rows.length;
            return rows;
          },
        },
      };
      expect(await conversationOfCard(counting as never, sessionId, cardId)).toBe(project.id);
      expect(scanned).toBe(0);
      // A card filed before the field: the scan of the replies finds it (here, within its 400).
      const old = await a.rt.store.humanRequest.insert({
        human_id: a.me.id,
        project_id: project.id,
        session_id: sessionId,
        kind: "approval",
        why: "an older read-back",
        steps: [],
        options: ["yes", "no"],
        blocking: false,
        risk: "low",
        change_card: { what: "an older read-back" },
      } as never);
      await a.rt.store.event.append(sessionId, "chat.reply", {
        transcriptId: "old",
        text: "Make it so?",
        pendingId: old.id,
        conversationProjectId: project.id,
      } as never);
      scanned = 0;
      expect(await conversationOfCard(counting as never, sessionId, old.id)).toBe(project.id);
      expect(scanned).toBeGreaterThan(0);
    } finally {
      await settleSessions(a.rt);
      await a.rt.close();
    }
  }, 120_000);
});

/**
 * w8i-words-nc, wave 8 (W8h-ct8-waitkept, never cut: money and a false row). A ready task that
 * waits for GitHub (it could not begin, `GITHUB_WAIT_REASON`) lost that wait when the person
 * edited it or changed what it waits for: the edit's reason replaced it (the state layer's
 * changeAuthor kept the reason only for a paused or failed task). Its row then read "Ready" while
 * GitHub had not answered, and "Start a session by itself" counted it as work: a change that made
 * it runnable started a session that could only wait for GitHub again. Now the wait stays through
 * an edit (PUT /tasks/:id, the drawer's Save) and through chat's change of what it waits for,
 * also after a restart, and chat's answer says what the Yes did.
 */
describe("w8i-words-nc, wave 8: a task that waits for GitHub keeps its wait through an edit (W8h-ct8-waitkept)", () => {
  it("edited in the drawer, made to wait for another task in chat, the daemon started again, then let run in chat: the row says Waiting for GitHub throughout, chat's answer says it runs at your next Start once GitHub answers, and no session starts", async () => {
    let a = await open("fr-ui-w8i-waitkept-");
    try {
      const project = await a.client.createProject({ name: "Quote page", goal: "A quote page" });
      await startByItself(a, project.id);
      const task = await a.client.createTask(project.id, draftBody("Write the intro"));
      await a.client.createTask(project.id, draftBody("Write the outline"));
      // The state a session leaves when the task could not begin: ready, with the wait's reason.
      await a.rt.store.task.patch(task.id, { status: "ready", reason: GITHUB_WAIT_REASON });
      const rowOf = async (c: Opened) =>
        (await c.client.tasks(project.id)).find((t) => t.id === task.id);
      expect((await rowOf(a))?.display?.label).toBe("Waiting for GitHub");
      // The drawer's Save (PUT /tasks/:id), a new title: before, the row read "Ready".
      const row = await rowOf(a);
      await a.client.updateTask(task.id, {
        version: row?.version ?? 0,
        title: "Write the intro page",
        outcome: row?.outcome ?? "",
        acceptanceCriteria: row?.acceptanceCriteria ?? [],
        priority: row?.priority ?? "medium",
        riskTier: 1,
        specialist: "coder",
      });
      expect((await rowOf(a))?.display).toMatchObject({
        key: "github",
        label: "Waiting for GitHub",
        detail: "It runs at your next Start once GitHub answers.",
      });
      // Chat: make it wait for the outline too (a draft, so it is not runnable).
      const asked = await a.chat(
        project.id,
        'tool: task_dependencies {"task": "Write the intro page", "add": ["Write the outline"]}',
      );
      expect(asked.pendingConfirmation?.readback).toBe(
        'Make "Write the intro page" wait for "Write the outline"?',
      );
      await a.chat(project.id, "yes");
      expect((await rowOf(a))?.display?.label).toBe('Waiting for "Write the outline"');
      await settleSessions(a.rt);
      await a.rt.close();
      a = await open("fr-ui-w8i-waitkept-", { home: a.home });
      // Chat again, after the restart: let it run on its own. It still waits for GitHub, so the
      // hands-off setting starts nothing, and the answer says when it runs.
      const again = await a.chat(
        project.id,
        'tool: task_dependencies {"task": "Write the intro page", "depends_on": []}',
      );
      expect(again.pendingConfirmation?.readback).toBe(
        'Let "Write the intro page" run without waiting for another task?',
      );
      const yes = await a.chat(project.id, "yes");
      expect(yes.reply).toBe(
        '"Write the intro page" waits for no other task now. It runs at your next Start once GitHub answers.',
      );
      expect((await rowOf(a))?.display?.label).toBe("Waiting for GitHub");
      await settleSessions(a.rt);
      expect(await a.client.sessions({ projectId: project.id })).toEqual([]);
    } finally {
      await settleSessions(a.rt);
      await a.rt.close();
    }
  }, 90_000);
});
