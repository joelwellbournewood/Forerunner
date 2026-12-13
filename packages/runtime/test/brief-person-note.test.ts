import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import type { TaskRow, TaskStatus } from "@forerunner/state";
import { FakeProvider, type ModelRequest, textReply, toolReply } from "@forerunner/testenv";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ProjectCard, TaskTransitionView, TaskView } from "../src/daemon/api-types.ts";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { createDaemonApp } from "../src/daemon/server.ts";

/**
 * l3-small, run L3 (live check 3, L3-github-4): the brief told the agent '## The person's note
 * on this task "Redo"' after the person pressed Redo with the note field empty, and '"Edit
 * Write the kite guide in kite/guide/"' after they changed only a budget. `personNoteOn` read
 * the change log's `words_used`, which for a change in the app is the button's label when no
 * note was typed. What the person types reaches the brief once, as the queued note that names
 * the task, and is used up by the work that finished (design §4.6, §4.7). The moves go through
 * the Tasks tab's own routes; each brief is the specialist's first message the stand-in got.
 */
const REGISTRY = join(process.cwd(), "evals", "registry");
type Json = Record<string, unknown>;
/** F24 part B follow-up (b): the task, the person's chat line about it, and the two notes. */
const CHAT_TASK = "Write the club-day list as clubs/days.txt";
const CHAT_LINE = `Please keep in mind for "${CHAT_TASK}": one line per club day.`;
const CHAT_NOTE = `"${CHAT_TASK}": one line per club day.`;
const MADE_UP_NOTE = `"${CHAT_TASK}": sort the days by weekday name.`;

describe("l3-small, run L3: the brief carries what the person typed, never a button's label (L3-github-4)", () => {
  const clock = new SimulatedClock("2026-11-15T06:00:00Z");
  const home = mkdtempSync(join(tmpdir(), "fr-brief-note-"));
  let rt: RuntimeApp;
  let app: ReturnType<typeof createDaemonApp>["app"];
  let token: string;
  let provider: FakeProvider;

  const compose = async () => {
    // The critic accepts each run (its submit_review, then its last words); the coder reports.
    const reviewing = (req: ModelRequest) =>
      (req.tools ?? []).some((t) => t.name === "submit_review");
    const answered = (req: ModelRequest) =>
      JSON.stringify(req.messages.at(-1)?.content ?? "").includes("tool_result");
    // F24 part B follow-up (b): the chat's model, on the person's line that keeps a note in
    // mind for a task, adds the person's words as a note, then one it made up itself.
    const chatting = (req: ModelRequest) =>
      (req.tools ?? []).some((t) => t.name === "note_add") &&
      JSON.stringify(req.messages).includes("Please keep in mind for");
    provider = new FakeProvider({
      replies: [
        toolReply("note_add", { text: CHAT_NOTE, kind: "note", project: "Club notes" }, undefined, {
          when: (r) => chatting(r) && !answered(r),
          times: 1,
        }),
        toolReply(
          "note_add",
          { text: MADE_UP_NOTE, kind: "note", project: "Club notes" },
          undefined,
          { when: (r) => chatting(r) && answered(r), times: 1 },
        ),
        toolReply(
          "submit_review",
          {
            grade: 92,
            confidence: "high",
            verdict: "accept",
            summary: "The motto is set as asked.",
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
    });
    ({ app, token } = createDaemonApp(rt));
  };
  beforeAll(compose, 120_000);
  afterAll(async () => {
    await rt?.close();
  });

  const send = async (method: string, path: string, body: unknown = {}) => {
    const res = await app.request(path, {
      method,
      body: JSON.stringify(body),
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    });
    const json = (await res.json()) as Json;
    expect(res.status, `${method} ${path}: ${JSON.stringify(json)}`).toBeLessThan(300);
    return json;
  };
  const rowOf = async (projectId: string, taskId: string) => {
    const res = await app.request(`/projects/${projectId}/tasks`, {
      headers: { authorization: `Bearer ${token}` },
    });
    const row = TaskView.array()
      .parse(await res.json())
      .find((t) => t.id === taskId);
    if (!row) throw new Error(`no row for ${taskId}`);
    return row;
  };
  /** A task in the state the person sees before pressing the button (done, running). */
  const taskIn = async (projectId: string, title: string, status: TaskStatus) =>
    (await rt.store.task.insert({
      project_id: projectId,
      title,
      outcome: `${title} is written`,
      status,
      specialist: "coder",
      risk_tier: 0,
    } as never)) as TaskRow;
  /** Start a session as Start does and give back the specialist's first message for `title`. */
  const briefsFor = async (projectId: string, title: string): Promise<string[]> => {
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
    return provider.calls
      .slice(before)
      .map((c) => {
        const first = c.request.messages[0]?.content;
        return typeof first === "string" ? first : JSON.stringify(first ?? "");
      })
      .filter((m) => m.startsWith("# Task brief") && m.includes(title));
  };
  const project = async (name: string) =>
    ProjectCard.parse(await send("POST", "/projects", { name, goal: `${name} for the club` }));

  it("Redo with the note field empty gives no person's note: the label 'Redo' is not the person's words", async () => {
    const p = await project("Motto");
    const t = await taskIn(p.id, "Set the motto to Sunday wind", "done");
    const row = await rowOf(p.id, t.id);
    TaskTransitionView.parse(
      await send("POST", `/tasks/${t.id}/action`, { version: row.version, action: "redo" }),
    );
    const [brief] = await briefsFor(p.id, t.title);
    expect(brief, "the coder got a brief for the redone task").toBeDefined();
    expect(brief).not.toContain("## The person's note on this task");
    expect(brief).not.toContain('"Redo"');
  });

  it("Edit that changes only the budget, note empty, puts no 'Edit <title>' in the brief", async () => {
    const p = await project("Kite guide");
    const t = await taskIn(p.id, "Write the kite guide in kite/guide/", "ready");
    const row = await rowOf(p.id, t.id);
    // W8j-chf-tests: the drawer sends the CHF typed (CHF 0.72), never a USD figure.
    await send("PUT", `/tasks/${t.id}`, { version: row.version, budgetChfMicro: 720_000 });
    const [brief] = await briefsFor(p.id, t.title);
    expect(brief).toBeDefined();
    expect(brief).not.toContain("Edit Write the kite guide in kite/guide/");
    expect(brief).not.toContain("## The person's note on this task");
  });

  it("a typed note reaches the brief once, after a restart too, and a later run after that work finished does not carry it again", async () => {
    const p = await project("Strings");
    const t = await taskIn(p.id, "Set the motto to Strings tight", "done");
    const note = "Make the motto shorter";
    const row = await rowOf(p.id, t.id);
    await send("POST", `/tasks/${t.id}/action`, { version: row.version, action: "redo", note });
    // The note waits for the next session across a restart of the app.
    await rt.close();
    await compose();
    const [first] = await briefsFor(p.id, t.title);
    expect(first).toBeDefined();
    expect(first?.split(note).length, "the note is in the brief exactly once").toBe(2);
    // The work finished (the critic accepted it); the person presses Redo again, nothing typed.
    const again = await rowOf(p.id, t.id);
    expect(again.status).toBe("done");
    await send("POST", `/tasks/${t.id}/action`, { version: again.version, action: "redo" });
    const [second] = await briefsFor(p.id, t.title);
    expect(second).toBeDefined();
    expect(second).not.toContain(note);
  });

  it("Stop, then Resume, with nothing typed: neither 'Stop' nor 'Resume' reaches the brief as a note", async () => {
    const p = await project("Resume");
    const t = await taskIn(p.id, "Write the packing list", "in_progress");
    const row = await rowOf(p.id, t.id);
    const stopped = TaskTransitionView.parse(
      await send("POST", `/tasks/${t.id}/action`, { version: row.version, action: "stop" }),
    );
    await send("POST", `/tasks/${t.id}/action`, {
      version: stopped.version,
      action: "resume",
    });
    const [brief] = await briefsFor(p.id, t.title);
    expect(brief).toBeDefined();
    expect(brief).not.toContain("## The person's note on this task");
    expect(brief).not.toContain('"Resume"');
    expect(brief).not.toContain('"Stop"');
  });
  it("F24 part B fixup (item 2): the review's notes for a task are the person's own: the project brief once, never again as the intake's 'Project brief:' note, and no note an agent wrote", async () => {
    const BRIEF =
      "For our 2027 season, please make a season page, kite/season.html, with the nine club days, and add tests that run with node --test.";
    // The project as the New project dialog sends it: the route keeps the brief and queues it
    // as the intake's "Project brief:" note, which names no task, so every task of the first
    // session carries it.
    const p = ProjectCard.parse(
      await send("POST", "/projects", {
        name: "Kite season",
        goal: "The season page",
        brief: BRIEF,
      }),
    );
    const t = await taskIn(p.id, "Save the nine club-day lines as kite/season-2027.txt", "ready");
    // A note an agent wrote, as the intake queues one after the person rejects its plan
    // (intake.ts): author_agent, no author_human.
    await rt.store.queue.enqueue({
      project_id: p.id,
      human_id: rt.human.id,
      kind: "note",
      text: "The person rejected the plan drafted from the brief: nothing from it was written. A new plan can be drafted from the project page.",
      priority: 7,
      status: "queued",
      author_agent: rt.agent.id,
    } as never);
    // The person's own note about the task, as the Next session panel queues it.
    const own =
      'About "Save the nine club-day lines as kite/season-2027.txt": one line per club day.';
    await send("POST", `/projects/${p.id}/queue`, { kind: "note", text: own, priority: 1 });
    const before = provider.calls.length;
    const [brief] = await briefsFor(p.id, t.title);
    expect(brief, "the task ran in the first session").toBeDefined();
    const review = provider.calls
      .slice(before)
      .find(
        (c) =>
          (c.request.tools ?? []).some((x) => x.name === "submit_review") &&
          JSON.stringify(c.request.messages).includes(t.id),
      );
    const sent = String(review?.request.messages[0]?.content ?? "");
    const gave = sent.slice(
      sent.indexOf("## What the person gave"),
      sent.indexOf("## Acceptance criteria"),
    );
    expect(gave).toContain(`The person's brief for the project: ${JSON.stringify(BRIEF)}`);
    // The brief once in the whole request: not again as a note for this task.
    expect(sent.split("please make a season page").length, "the brief once").toBe(2);
    expect(sent).not.toContain("Project brief:");
    // The agent's note is not the person's: never under what the person gave.
    expect(sent).not.toContain("The person rejected the plan drafted from the brief");
    // The person's own note still is, as an ask to check.
    expect(gave).toContain(
      "The person's notes for this task (asks to check where this task covers them):",
    );
    expect(gave).toContain(`- note: ${JSON.stringify(own)}`);
  });
  it("F24 part B follow-up (b, c): a note the person gives in chat about a task reaches that task's review and comes under what the human left in the worker's brief; a note the chat's model made up does neither", async () => {
    const p = await project("Club notes");
    const t = await taskIn(p.id, CHAT_TASK, "ready");
    // The person's own line in chat; it is no "note ..." command, so the chat's model answers
    // and passes the note with its note_add tool (and then one it made up).
    const chat = await send("POST", "/chat", {
      humanId: rt.human.id,
      agentId: rt.agent.id,
      text: CHAT_LINE,
    });
    expect(chat.pendingConfirmation ?? null, "a note is added at once").toBeNull();
    const queued = await rt.store.queue.pending(p.id);
    expect(queued.map((q) => q.text).sort()).toEqual([CHAT_NOTE, MADE_UP_NOTE].sort());
    const before = provider.calls.length;
    const [brief] = await briefsFor(p.id, t.title);
    expect(brief, "the task ran").toBeDefined();
    // (c) The worker's brief says whose each note is: the person's words under what the human
    // left, the model's own under the agent's heading, never as the human's.
    const block = (heading: string) => {
      const at = brief?.indexOf(heading) ?? -1;
      if (at < 0) return "";
      const rest = brief?.slice(at + heading.length) ?? "";
      const end = rest.indexOf("\n## ");
      return end < 0 ? rest : rest.slice(0, end);
    };
    const human = block("## Left for this session by the human");
    expect(human).toContain(`- note (priority 3): ${JSON.stringify(CHAT_NOTE)}`);
    expect(human).not.toContain("sort the days by weekday name");
    const agent = block("## Queued for this session by the agent");
    expect(agent).toContain(`- note (priority 3): ${JSON.stringify(MADE_UP_NOTE)}`);
    expect(agent).not.toContain("one line per club day");
    const review = provider.calls
      .slice(before)
      .find(
        (c) =>
          (c.request.tools ?? []).some((x) => x.name === "submit_review") &&
          JSON.stringify(c.request.messages).includes(t.id),
      );
    expect(review, "the task was reviewed").toBeDefined();
    const sent = String(review?.request.messages[0]?.content ?? "");
    expect(sent, "the person gave a note for this task").toContain("## What the person gave");
    const gave = sent.slice(
      sent.indexOf("## What the person gave"),
      sent.indexOf("## Acceptance criteria"),
    );
    // The person's own words, which the model passed: an ask the review checks.
    expect(gave).toContain(`- note: ${JSON.stringify(CHAT_NOTE)}`);
    // Words the person never said are the agent's: never under what the person gave.
    expect(sent).not.toContain("sort the days by weekday name");
  });
  it("F24 merge fixup: the note the person types in the Start dialog reaches the review of the task the session ran, as it reaches the task's brief", async () => {
    const p = await project("Club motto");
    const t = await taskIn(p.id, "Write the packing list as kite/packing.txt", "ready");
    const note = "Every list ends with the club motto line.";
    const before = provider.calls.length;
    // The Start dialog's request: "Note for this session (optional)" goes in `note`.
    const started = await send("POST", "/sessions", {
      agentId: rt.agent.id,
      projectId: p.id,
      trigger: "manual",
      note,
    });
    expect(started.result).toBe("started");
    for (let i = 0; i < 400 && (await rt.store.session.active(rt.agent.id)).length > 0; i++)
      await new Promise((r) => setTimeout(r, 25));
    expect(await rt.store.session.active(rt.agent.id), "the session ended").toEqual([]);
    const calls = provider.calls.slice(before);
    const brief = calls
      .map((c) => {
        const first = c.request.messages[0]?.content;
        return typeof first === "string" ? first : JSON.stringify(first ?? "");
      })
      .find((m) => m.startsWith("# Task brief") && m.includes(t.title));
    // The worker is told the note is the person's.
    expect(brief, "the task ran").toBeDefined();
    expect(brief).toContain(`## Note for this session (from the person)\n${JSON.stringify(note)}`);
    const review = calls.find(
      (c) =>
        (c.request.tools ?? []).some((x) => x.name === "submit_review") &&
        JSON.stringify(c.request.messages).includes(t.id),
    );
    expect(review, "the task was reviewed").toBeDefined();
    const sent = String(review?.request.messages[0]?.content ?? "");
    // So is the critic, which checks the work against it (before: the review had no section of
    // what the person gave at all, and could accept work that ignored the note).
    expect(sent, "the person gave a note for this session").toContain("## What the person gave");
    const gave = sent.slice(
      sent.indexOf("## What the person gave"),
      sent.indexOf("## Acceptance criteria"),
    );
    expect(gave).toContain(
      `The person's note for the session this work ran in: ${JSON.stringify(note)}`,
    );
    expect(sent.split(note).length, "the note once in the review").toBe(2);
  });
});
