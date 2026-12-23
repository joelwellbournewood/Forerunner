import { describe, expect, it } from "vitest";
import { CommandExecutor, defaultRegistry, IntentParser } from "../src/index.ts";
import { START, TZ, world } from "./helpers.ts";

/**
 * l4-chat-depth (run L4), in the commands: a dependency change says when the task runs
 * (L4-chat-207, ADR 0118 point 3), with the prepared line the runtime's ports give.
 */

const task = (w: Awaited<ReturnType<typeof world>>, title: string, over = {}) =>
  w.store.task.insert({
    project_id: w.game.id,
    title,
    outcome: `${title}.`,
    acceptance_criteria: [],
    risk_tier: 0,
    status: "ready",
    priority: 5,
    reason: "",
    ...over,
  });

describe("l4-chat-depth, run L4: a dependency change says when the task runs (L4-chat-207)", () => {
  it("removing the last undone dependency prepares the task: with a session running it joins, and the line says so", async () => {
    const w = await world();
    const prepared: { taskIds: string[] }[] = [];
    w.ports.prepareWork = async (req) => {
      prepared.push({ taskIds: req.taskIds });
      return "It joins the session that is running.";
    };
    w.ports.previewWork = async () =>
      "Ready: it joins this session if budget is left after its own tasks, else your next Start.";
    const readme = await task(w, "Write the README");
    const faq = await task(w, "Write the FAQ", { depends_on: [readme.id] });
    const r = await w.executor.execute({
      name: "task.dependencies",
      params: { task: faq.id, depends_on: [] },
      ctx: w.ctx({ source: "ui", activeProjectId: w.game.id }),
    });
    expect(r.status).toBe("done");
    expect(r.status === "done" ? r.sentence : "").toBe(
      '"Write the FAQ" waits for no other task now. It joins the session that is running.',
    );
    expect(prepared).toEqual([{ taskIds: [faq.id] }]);
  });

  it("a task that still waits says after what and when, read-only: in this session if budget is left, else the next Start; nothing is prepared", async () => {
    const w = await world();
    const prepared: unknown[] = [];
    w.ports.prepareWork = async (req) => {
      prepared.push(req);
      return "It joins the session that is running.";
    };
    w.ports.previewWork = async () =>
      "Ready: it joins this session if budget is left after its own tasks, else your next Start.";
    const readme = await task(w, "Write the README");
    const faq = await task(w, "Write the FAQ");
    const r = await w.executor.execute({
      name: "task.dependencies",
      params: { task: faq.id, add: [readme.id] },
      ctx: w.ctx({ source: "ui", activeProjectId: w.game.id }),
    });
    expect(r.status === "done" ? r.sentence : "").toBe(
      '"Write the FAQ" now waits for "Write the README". It runs after it is done, in this session if budget is left, else your next Start.',
    );
    expect(prepared).toEqual([]);
  });

  it("a paused task's dependency change says nothing about when it runs", async () => {
    const w = await world();
    w.ports.previewWork = async () => "Ready: it runs at your next Start.";
    const readme = await task(w, "Write the README");
    const faq = await task(w, "Write the FAQ", { status: "needs_human", reason: "Paused by you" });
    const r = await w.executor.execute({
      name: "task.dependencies",
      params: { task: faq.id, add: [readme.id] },
      ctx: w.ctx({ source: "ui", activeProjectId: w.game.id }),
    });
    expect(r.status === "done" ? r.sentence : "").toBe(
      '"Write the FAQ" now waits for "Write the README".',
    );
  });

  it("'let the FAQ run on its own' and 'make X wait for nothing' are a dependency change that empties the list", async () => {
    const p = new IntentParser(defaultRegistry());
    for (const line of [
      "let the FAQ run on its own",
      "let the FAQ task run by itself",
      "make the FAQ wait for nothing",
      "the FAQ should not wait for anything",
    ]) {
      const parsed = await p.parse(line, {
        source: "chat",
        timezone: TZ,
        now: Date.parse(START),
        activeProjectId: "p-game",
        projects: [{ id: "p-game", name: "Game" }],
      });
      expect(parsed.commands, line).toEqual([
        { name: "task.dependencies", params: { task: expect.any(String), depends_on: [] } },
      ]);
    }
  });
});

/**
 * w8f-start-money, wave 8 (W8e-left-13; W8b-left-28's answer, L4b-left-9): with "Start a session
 * by itself" on, the runtime's preview of a ready task says "A session started for it (...)".
 * After a dependency change that leaves the task as runnable as it was, no session starts (only
 * work the person makes ready starts one), so the line promises none and names what does start.
 */
describe("w8f-start-money, wave 8: a dependency change with 'Start a session by itself' on promises no start for a task ready already (W8e-left-13)", () => {
  const HANDS_OFF = "A session started for it (this project starts by itself when work is ready).";

  it("a task that could run before and still can: no session promised; the line names the next Start and a session new work starts; nothing is prepared", async () => {
    const w = await world();
    const prepared: unknown[] = [];
    w.ports.prepareWork = async (req) => {
      prepared.push(req);
      return HANDS_OFF;
    };
    w.ports.previewWork = async () => HANDS_OFF;
    const readme = await task(w, "Write the README", { status: "done" });
    const faq = await task(w, "Write the FAQ", { depends_on: [readme.id] });
    const r = await w.executor.execute({
      name: "task.dependencies",
      params: { task: faq.id, depends_on: [] },
      ctx: w.ctx({ source: "ui", activeProjectId: w.game.id }),
    });
    expect(r.status === "done" ? r.sentence : "").toBe(
      '"Write the FAQ" waits for no other task now. It runs at your next Start or when you make other work ready.',
    );
    expect(prepared).toEqual([]);
  });

  it("a task that still waits: after what, then the next Start or a session new work starts, never 'a session started'", async () => {
    const w = await world();
    const prepared: unknown[] = [];
    w.ports.prepareWork = async (req) => {
      prepared.push(req);
      return HANDS_OFF;
    };
    w.ports.previewWork = async () => HANDS_OFF;
    const readme = await task(w, "Write the README");
    const faq = await task(w, "Write the FAQ");
    const r = await w.executor.execute({
      name: "task.dependencies",
      params: { task: faq.id, add: [readme.id] },
      ctx: w.ctx({ source: "ui", activeProjectId: w.game.id }),
    });
    expect(r.status === "done" ? r.sentence : "").toBe(
      '"Write the FAQ" now waits for "Write the README". It runs after it is done, at your next Start or when you make other work ready.',
    );
    expect(prepared).toEqual([]);
  });

  it("removing the last undone dependency makes the task runnable: that is work made ready, so the setting's session is the prepared line", async () => {
    const w = await world();
    const prepared: { taskIds: string[] }[] = [];
    w.ports.prepareWork = async (req) => {
      prepared.push({ taskIds: req.taskIds });
      return HANDS_OFF;
    };
    w.ports.previewWork = async () => HANDS_OFF;
    const readme = await task(w, "Write the README");
    const faq = await task(w, "Write the FAQ", { depends_on: [readme.id] });
    const r = await w.executor.execute({
      name: "task.dependencies",
      params: { task: faq.id, depends_on: [] },
      ctx: w.ctx({ source: "ui", activeProjectId: w.game.id }),
    });
    expect(r.status === "done" ? r.sentence : "").toBe(
      `"Write the FAQ" waits for no other task now. ${HANDS_OFF}`,
    );
    expect(prepared).toEqual([{ taskIds: [faq.id] }]);
  });
});

/** Close "Game" into "PharmaWatch" as Make one project does (archived, joined_into). */
async function closeGameIntoPharma(w: Awaited<ReturnType<typeof world>>) {
  const game = await w.store.project.mustGet(w.game.id);
  await w.store.project.update(game.id, game.version, {
    status: "archived",
    settings: {
      ...(game.settings as Record<string, unknown>),
      joined_into: { project: w.pharma.id, name: "PharmaWatch", at: w.clock.nowIso() },
    },
  });
}

describe("l4-chat-depth, run L4: a closed project takes no new work, a yes after the join included (L4-chat-204)", () => {
  it("a change read back in chat before the join and answered yes after it is refused in words, and changes nothing", async () => {
    const w = await world();
    const readme = await task(w, "Write the README");
    const faq = await task(w, "Write the FAQ");
    const asked = await w.executor.execute({
      name: "task.dependencies",
      params: { task: faq.id, add: [readme.id] },
      // The line was a question, so the change waits for a yes.
      ctx: w.ctx({ source: "chat", activeProjectId: w.game.id, recordsRead: true }),
    });
    expect(asked.status).toBe("pending");
    const pendingId = asked.status === "pending" ? asked.pendingId : "";
    await closeGameIntoPharma(w);
    const yes = await w.executor.confirmByText(pendingId, "yes", {
      kind: "human",
      id: w.human.id,
    });
    expect(yes.status).toBe("refused");
    expect(yes.status === "refused" ? yes.reason : "").toBe(
      '"Game" joined "PharmaWatch", so its work runs there.',
    );
    expect((await w.store.task.mustGet(faq.id)).depends_on).toEqual([]);
  });

  it("after a restart the card is armed again and its yes is refused with the joined sentence; nothing changes", async () => {
    const w = await world();
    const readme = await task(w, "Write the README");
    const faq = await task(w, "Write the FAQ");
    const asked = await w.executor.execute({
      name: "task.dependencies",
      params: { task: faq.id, add: [readme.id] },
      ctx: w.ctx({ source: "chat", activeProjectId: w.game.id, recordsRead: true }),
    });
    const pendingId = asked.status === "pending" ? asked.pendingId : "";
    await closeGameIntoPharma(w);
    // A new process on the same store: the executor arms the open cards again.
    const again = new CommandExecutor({ registry: w.registry, store: w.store, clock: w.clock });
    const open = await w.store.humanRequest.list({ status: "open", kind: "approval" } as never, {
      limit: 50,
    });
    const armed = await again.restorePending(open, async (stored) => ({
      ...w.ctx(),
      actor: stored.actor,
      humanId: stored.humanId,
      agentId: stored.agentId,
      activeProjectId: stored.activeProjectId,
      source: stored.source,
      wordsUsed: stored.wordsUsed,
    }));
    expect(armed).toContain(pendingId);
    const yes = await again.confirmByText(pendingId, "yes", { kind: "human", id: w.human.id });
    expect(yes.status).toBe("refused");
    expect(yes.status === "refused" ? yes.reason : "").toBe(
      '"Game" joined "PharmaWatch", so its work runs there.',
    );
    expect((await w.store.task.mustGet(faq.id)).depends_on).toEqual([]);
    expect((await w.store.humanRequest.mustGet(pendingId)).status).toBe("answered");
  });
});

/**
 * w8g-start-money, wave 8 (W8f-left-28; W8e-left-13's words): the line after a dependency change
 * keeps afterDependenciesLine's own rule, every form within 100 characters (design section 5
 * rule 1), and the hands-off clause is plain: "at your next Start or when you make other work
 * ready". Before, the fallback with it read 'It runs after the tasks it waits for are done, at
 * your next Start or in a session that new work you make ready starts.' (118 characters).
 */
describe("w8g-start-money, wave 8: the line after a dependency change is plain and within 100 characters (W8f-left-28)", () => {
  const LONG_A = "Write the long introduction to the club's garden with every season";
  const LONG_B = "Write the long list of the club's tools with where each one is kept";
  const PREVIEWS: [string, string | null][] = [
    ["no session", null],
    [
      "Stop all",
      "Ready: sessions are stopped; it runs at your next Start once you allow them again.",
    ],
    [
      "a session runs",
      "Ready: it joins this session if budget is left after its own tasks, else your next Start.",
    ],
    [
      "the person's session goes on",
      "Ready: it joins your session when it goes on, if it fits, else your next Start.",
    ],
    ["quiet hours", "Ready: it runs after your quiet hours."],
    ["hands-off", "A session started for it (this project starts by itself when work is ready)."],
  ];

  /** A done task beside two long undone ones: the line names the undone ones, or cannot. */
  async function waitsForLong(preview: string | null) {
    const w = await world();
    w.ports.previewWork = async () => preview;
    const done = await task(w, "Write the README", { status: "done" });
    const a = await task(w, LONG_A);
    const b = await task(w, LONG_B);
    const faq = await task(w, "Write the FAQ");
    const r = await w.executor.execute({
      name: "task.dependencies",
      params: { task: faq.id, add: [done.id, a.id, b.id] },
      ctx: w.ctx({ source: "ui", activeProjectId: w.game.id }),
    });
    const sentence = r.status === "done" ? r.sentence : "";
    return sentence.slice(sentence.indexOf("It runs"));
  }

  for (const [what, preview] of PREVIEWS)
    it(`two long undone titles beside a done one (${what}): the line names no title and is within 100 characters`, async () => {
      const line = await waitsForLong(preview);
      expect(line.length, line).toBeLessThanOrEqual(100);
      expect(line).toMatch(/^It runs after those tasks are done, /);
    });

  it("hands-off: the exact line, for the long titles and for all of them undone", async () => {
    const handsOff = "A session started for it (this project starts by itself when work is ready).";
    expect(await waitsForLong(handsOff)).toBe(
      "It runs after those tasks are done, at your next Start or when you make other work ready.",
    );
    const w = await world();
    w.ports.previewWork = async () => handsOff;
    const readme = await task(w, "Write the README");
    const faq = await task(w, "Write the FAQ");
    const r = await w.executor.execute({
      name: "task.dependencies",
      params: { task: faq.id, add: [readme.id] },
      ctx: w.ctx({ source: "ui", activeProjectId: w.game.id }),
    });
    expect(r.status === "done" ? r.sentence : "").toBe(
      '"Write the FAQ" now waits for "Write the README". It runs after it is done, at your next Start or when you make other work ready.',
    );
  });
});

/**
 * w8i-redo-tests, wave 8 (W8h-st2-exact; the review of w8g-start-tail, non-blocking 9): the
 * fallback of the line after a dependency change, the whole sentence for every "when" it can say.
 * W8f-left-28's cases above assert its head ("It runs after those tasks are done, ") and its
 * length only, so a "when" worded wrong, or the undone names listed or cut differently in the
 * sentence before, passed; the real-daemon case (W8g-sm2-exacttext) reads one form of it whole.
 */
describe("w8i-redo-tests, wave 8: the dependency line's fallback, the whole sentence for each when (W8h-st2-exact)", () => {
  const LONG_A = "Write the long introduction to the club's garden with every season";
  const LONG_B = "Write the long list of the club's tools with where each one is kept";
  const HEAD =
    '"Write the FAQ" now waits for "Write the README", "Write the long introduction to the club\'s garden with every…" and "Write the long list of the club\'s tools with where each one…".';
  const CASES: [string, string | null, string][] = [
    ["no session", null, "It runs after those tasks are done, at your next Start."],
    [
      "Stop all",
      "Ready: sessions are stopped; it runs at your next Start once you allow them again.",
      "It runs after those tasks are done, at your next Start once you allow sessions again.",
    ],
    [
      "a session runs",
      "Ready: it joins this session if budget is left after its own tasks, else your next Start.",
      "It runs after those tasks are done, in this session if budget is left, else your next Start.",
    ],
    [
      "the person's session goes on",
      "Ready: it joins your session when it goes on, if it fits, else your next Start.",
      "It runs after those tasks are done, when your session goes on if it fits, else your next Start.",
    ],
    [
      "quiet hours",
      "Ready: it runs after your quiet hours.",
      "It runs after those tasks are done, once your quiet hours are over.",
    ],
    [
      "hands-off",
      "A session started for it (this project starts by itself when work is ready).",
      "It runs after those tasks are done, at your next Start or when you make other work ready.",
    ],
  ];

  for (const [what, preview, line] of CASES)
    it(`two long undone titles beside a done one (${what}): '${line}', the whole sentence`, async () => {
      const w = await world();
      w.ports.previewWork = async () => preview;
      const done = await task(w, "Write the README", { status: "done" });
      const a = await task(w, LONG_A);
      const b = await task(w, LONG_B);
      const faq = await task(w, "Write the FAQ");
      const r = await w.executor.execute({
        name: "task.dependencies",
        params: { task: faq.id, add: [done.id, a.id, b.id] },
        ctx: w.ctx({ source: "ui", activeProjectId: w.game.id }),
      });
      expect(r.status).toBe("done");
      expect(r.status === "done" ? r.sentence : "").toBe(`${HEAD} ${line}`);
      expect(line.length).toBeLessThanOrEqual(100);
    });
});
