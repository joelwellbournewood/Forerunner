// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { appDirs } from "@forerunner/platform";
import { dirname, join } from "@forerunner/platform/paths";
import type { RuntimeApp } from "@forerunner/runtime/daemon/compose";
import { projectWorkspaceDir } from "@forerunner/runtime/loop/docs";
import type { StreamEvent } from "@forerunner/runtime/provider/types";
import { afterEach, describe, expect, it } from "vitest";
import { removeHomes, settleSessions } from "../../../packages/runtime/test/helpers.ts";
import { pastToolCalls } from "../../../testenv/src/bench/roles.ts";
import type { DaemonClient, EventView } from "../src/api/client.ts";
import { formatChf } from "../src/lib/money.ts";
import { goalFromBrief } from "../src/pages/NewProjectDialog.tsx";
import { shownCost, shownFigures } from "../src/pages/SessionPage.tsx";
import { composeWithRolePlayer, eventually, ShiftedClock } from "./real-daemon-harness.ts";

/**
 * helpers-visible (HL-11, HL-12, ADR 0125): what a helper did, as the person reads it through the
 * real daemon and the UI's own client: the session log's lines (when the coder asked a helper,
 * how the helper ended and for what, what the coder kept of its draft), the drawer's Helpers
 * section, and money that agrees everywhere (each run's row, the person's lines with Details off
 * and on, the run's own sentence). The model is the bench's role player: the coder of a task that
 * says "draft tests for" hands the test to a helper and takes its draft (HL-17).
 *
 * Nothing here checks words the stand-in wrote: each figure is the store's (run rows, the
 * helper's patch, the project's folder at the end), each sentence the app's.
 */
const TITLE = "Draft tests for src/sum.js";
const OUTCOME = "src/sum.js has tests for each case";
const SUM_JS = "export function sum(a, b) {\n  return a + b;\n}\n";

const HELPER_LINES = ["helper.started", "helper.finished", "helper.used", "helper.refused"];

/** The lines a helper's patch added, by file (blank lines left out), as the test reads them. */
function patchAdded(text: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const at = text.indexOf("--- patch");
  if (at < 0) return out;
  let file: string | null = null;
  for (const line of text.slice(at).split("\n")) {
    if (line.startsWith("+++ ")) {
      const name = line.slice(4).trim();
      file = name.startsWith("b/") ? name.slice(2) : null;
      if (file) out.set(file, []);
    } else if (file && line.startsWith("+") && line.slice(1).trim())
      out.get(file)?.push(line.slice(1).trim());
  }
  return out;
}

/** The app's clock, moved on by a case: a minute passes without a wait. */
class SteppedClock extends ShiftedClock {
  ahead = 0;
  override now(): number {
    return super.now() + this.ahead;
  }
}

describe("a helper the person can see (helpers-visible HL-11, HL-12)", () => {
  let rt: RuntimeApp | undefined;
  const homes: string[] = [];
  afterEach(async () => {
    if (rt) {
      await settleSessions(rt);
      await rt.close();
    }
    rt = undefined;
    removeHomes(homes.splice(0));
  });

  async function world(env: Record<string, string> = {}, home?: string, clock?: ShiftedClock) {
    // A restart opens the same home (its state, its identity) again.
    const own = home ? { env: { FORERUNNER_HOME: home } } : null;
    const w = await composeWithRolePlayer(
      { FORERUNNER_BENCH_HELPER: TITLE, ...env },
      {
        helpers: { offered: true },
        ...(clock ? { clock } : {}),
        ...(own
          ? { ...own, dirs: appDirs(own), stateUrl: `sqlite:${join(home ?? "", "state.sqlite")}` }
          : {}),
      },
    );
    rt = w.rt;
    homes.push(dirname(w.rt.dirs.data));
    const agentId = (await w.client.agents())[0]?.id ?? "";
    return { ...w, agentId };
  }

  async function project(w: Awaited<ReturnType<typeof world>>) {
    const p = await w.client.createProject({ name: "Sums", goal: "A sum module with tests" });
    const workspace = projectWorkspaceDir(w.rt.data.assets.projectsRoot, p.id);
    mkdirSync(join(workspace, "src"), { recursive: true });
    writeFileSync(join(workspace, "src", "sum.js"), SUM_JS);
    return { projectId: p.id, workspace };
  }

  async function runToEnd(client: DaemonClient, agentId: string, projectId: string) {
    const started = await client.startSession({ agentId, projectId });
    const id = started.session?.id ?? "";
    expect(id).toBeTruthy();
    await eventually(
      async () => !["running", "paused"].includes((await client.session(id)).status),
      "the session to end",
      async () => "",
      60_000,
    );
    return id;
  }

  /**
   * The money every way a helper ends keeps: the task's figure is its runs' rows (the helper's
   * included) and its ledger; each line's CHF, Details off and on, adds up to the session's spend;
   * the task's line is its own run's row, the helper's line the helper's row (each CHF once).
   */
  async function moneyAgrees(
    w: { rt: RuntimeApp; client: DaemonClient },
    sessionId: string,
    taskId: string,
  ) {
    const { task, runs: shown } = await w.client.task(taskId);
    const runs = await w.rt.store.run.forTask(taskId);
    const ledger = await w.rt.store.costLedger.list({ task_id: taskId });
    const runsSum = runs.reduce((s, r) => s + r.cost_usd_micro, 0);
    expect(task.actual.usdMicro).toBe(runsSum);
    expect(ledger.reduce((s, r) => s + r.usd_micro, 0)).toBe(runsSum);
    const session = await w.client.session(sessionId);
    const events = await w.client.sessionEvents(sessionId);
    const told = (details: boolean) =>
      events
        .filter((e) => details || e.audience === "person")
        .map((e) => `${e.type} ${shownCost(e, details).usdMicro}: ${e.text}`)
        .join("\n");
    for (const details of [false, true])
      expect(
        events
          .filter((e) => details || e.audience === "person")
          .reduce((s, e: EventView) => s + shownCost(e, details).usdMicro, 0),
        told(details),
      ).toBe(session.spent.usdMicro);
    // The drawer's rows are the runs' own rows: the coder's never holds its helper's spend.
    for (const r of runs)
      expect(shown.find((s) => s.id === r.id)?.cost.usdMicro, r.id).toBe(r.cost_usd_micro);
    // Each helper's line shows that helper's row, and the task's line its own run's row.
    for (const h of runs.filter((r) => r.parent_run_id)) {
      const line = events.find(
        (e) =>
          e.type === "helper.finished" &&
          (e.payload as { helperRunId?: string }).helperRunId === h.id,
      );
      expect(line?.audience, `the line of ${h.id}`).toBe("person");
      expect(line?.cost.usdMicro).toBe(h.cost_usd_micro);
    }
    const work = runs.filter((r) => !r.parent_run_id && r.specialist !== "critic");
    const finished = events.filter((e) => e.type === "task.finished");
    expect(finished.map((e) => e.cost.usdMicro)).toEqual(work.map((r) => r.cost_usd_micro));
    // Nothing in the log is a raw state, an id or a tool's name.
    for (const e of events.filter((x) => HELPER_LINES.includes(x.type) || x.type === "task.step")) {
      expect(e.text).not.toMatch(
        /Helper finished\.|ask helper|ask_helper|coder-helper|-h\d\b|\(failed\)/,
      );
      expect(e.text).not.toMatch(/\n/);
    }
    return { task, runs, events, session, shown };
  }

  it("the log says when the coder asked a helper, how it ended and what the coder kept; the drawer's Helpers section says the same; each CHF once", async () => {
    const w = await world();
    const { projectId, workspace } = await project(w);
    const created = await w.client.createTask(projectId, {
      title: TITLE,
      outcome: OUTCOME,
      riskTier: 1,
      specialist: "coder",
    });
    const sessionId = await runToEnd(w.client, w.agentId, projectId);
    const { runs, events, session } = await moneyAgrees(w, sessionId, created.id);
    const helper = runs.find((r) => r.parent_run_id);
    const parent = runs.find((r) => r.id === helper?.parent_run_id);
    if (!helper || !parent) throw new Error("no helper ran");
    const art = (helper.artifacts as Record<string, Record<string, unknown>>[]) ?? [];
    const brief = art.find((a) => a && "helper_brief" in a)?.helper_brief as {
      capUsdMicro: number;
    };
    const result = art.find((a) => a && "helper_result" in a)?.helper_result as { text: string };
    const added = patchAdded(result.text);
    const addedCount = [...added.values()].reduce((s, l) => s + l.length, 0);
    expect(addedCount).toBeGreaterThan(0);
    // What the coder kept: the helper's added lines in the project's folder at the end.
    let kept = 0;
    for (const [file, lines] of added) {
      const final = readFileSync(join(workspace, file), "utf8")
        .split("\n")
        .map((l) => l.trim());
      for (const l of lines) {
        const i = final.indexOf(l);
        if (i >= 0) {
          kept++;
          final.splice(i, 1);
        }
      }
    }
    expect(kept).toBe(addedCount);

    // The person's lines, in order, between the task's start and its end.
    const person = events.filter((e) => e.audience === "person");
    const order = person
      .map((e) => e.type)
      .filter((t) => t.startsWith("helper.") || t.startsWith("task."));
    expect(order.filter((t) => t !== "task.files")).toEqual([
      "task.started",
      "helper.started",
      "helper.finished",
      "helper.used",
      "task.finished",
    ]);
    const rate = session.spent.chfMicro / session.spent.usdMicro;
    const started = person.find((e) => e.type === "helper.started")?.text ?? "";
    const cap = /; it may spend up to (CHF \d+\.\d\d) of this task's budget\.$/.exec(started)?.[1];
    expect(started).toMatch(/^The coder asked a helper (\((Haiku|Sonnet|Opus)\) )?to \S/);
    expect(cap).toBe(formatChf(Math.round(brief.capUsdMicro * rate)));
    const end = person.find((e) => e.type === "helper.finished");
    // Its CHF as the person reads it: never "CHF 0.00" for a cost above nothing.
    const endChf = formatChf(end?.cost.chfMicro ?? 0);
    const endWords = (
      (end?.cost.usdMicro ?? 0) > 0 && endChf === "CHF 0.00" ? "less than CHF 0.01" : endChf
    ).replace(".", "\\.");
    expect(end?.cost.usdMicro).toBeGreaterThan(0);
    // The coder may run commands here (its own lease is this computer's process stand-in) and
    // asked its helper for them; this home has no container engine, so the helper's copy got no
    // command and its line says so (HL-5, HL-11; fixup of helpers-visible: never optional).
    const coderOffers = w.specialistCalls
      .filter((c) => (c.origin?.label ?? "").startsWith("coder on "))
      .map((c) => (c.tools ?? []).map((t) => t.name));
    expect(coderOffers[0], "the coder holds commands on the process stand-in").toContain(
      "run_command",
    );
    const asked = (
      w.specialistCalls
        .flatMap((c) => pastToolCalls(c.messages))
        .find((c) => c.name === "ask_helper")?.input as { tools?: string[] } | undefined
    )?.tools;
    expect(asked, "the coder asked its helper for commands").toContain("run_command");
    const helperOffers = w.specialistCalls
      .filter((c) => (c.origin?.label ?? "").startsWith("coder-helper "))
      .map((c) => (c.tools ?? []).map((t) => t.name));
    expect(helperOffers.length).toBeGreaterThan(0);
    for (const tools of helperOffers) expect(tools).not.toContain("run_command");
    expect(end?.text).toMatch(
      new RegExp(
        `^The coder's helper finished in (less than a minute|\\d+ min) for ${endWords}: a draft of ${addedCount} lines?; it could not run checks here: no container sandbox\\.$`,
      ),
    );
    expect(person.find((e) => e.type === "helper.used")?.text).toBe(
      `The coder used the helper's draft (${kept} of ${addedCount} ${addedCount === 1 ? "line" : "lines"} kept).`,
    );
    // The figures the page shows add up, the helper's CHF on its own line, once.
    const figures = shownFigures(person, false, session.spent);
    expect(figures.get(end?.id ?? "")?.text).toContain(" for ");

    // The drawer: the Helpers section says the same as the log.
    const drawer = await w.client.task(created.id);
    expect(drawer.helpers).toEqual([
      expect.objectContaining({
        runId: helper.id,
        asker: "coder",
        cost: expect.objectContaining({ usdMicro: helper.cost_usd_micro }),
        ended: "Finished",
        used: `Used: ${kept} of ${addedCount} ${addedCount === 1 ? "line" : "lines"} kept`,
        returned: result.text,
      }),
    ]);
    expect(drawer.helpers?.[0]?.checks).toBe("Could not run checks here: no container sandbox");
    // The helper's row keeps the measure (HL-12).
    const used = art.length; // its artifacts before the read below
    const row = await w.rt.store.run.get(helper.id);
    const measure = ((row?.artifacts ?? []) as Record<string, unknown>[]).find(
      (a) => a && "helper_used" in a,
    )?.helper_used;
    expect(used).toBeGreaterThan(0);
    expect(measure).toEqual({
      share: 1,
      addedLines: addedCount,
      keptLines: kept,
      said: "used",
      reason: expect.stringContaining("kept its draft"),
    });

    // The costs page names the helper's spend as the coder's helpers, in words, and never counts
    // its run as a try the critic accepts (review of helpers-core, item 5: "coder-helper").
    const costs = await w.client.costs({ projectId });
    const helpersRow = costs.bySpecialist.find((b) => b.key === "coder-helper");
    expect(helpersRow).toMatchObject({
      label: "the coder's helpers",
      accepted: null,
      cost: expect.objectContaining({ usdMicro: helper.cost_usd_micro }),
    });
    for (const b of costs.bySpecialist) expect(b.label).not.toMatch(/-helper\b|coder helper/);
  }, 120_000);

  it("the Start dialog's helper line names money (fixup2, item A): no figure on a fresh install; after a task whose helper ran, the helpers' part of what the coder spent, read from the ledger", async () => {
    const w = await world();
    const { projectId } = await project(w);
    const created = await w.client.createTask(projectId, {
      title: TITLE,
      outcome: OUTCOME,
      riskTier: 1,
      specialist: "coder",
    });
    // A fresh install: no task of the coder's has finished, so there is no figure.
    expect((await w.client.startCheck(projectId)).helpers).toEqual([
      "The coder may use helpers, paid from each task's budget.",
    ]);
    const sessionId = await runToEnd(w.client, w.agentId, projectId);
    await moneyAgrees(w, sessionId, created.id);
    expect((await w.client.task(created.id)).task.status).toBe("done");
    // The figure from the ledger's rows: what the helper's run booked over what the task's work
    // booked (the critic's reviews left out; the helper's rows are part of the work).
    const runs = await w.rt.store.run.forTask(created.id);
    const helperIds = new Set(runs.filter((r) => r.parent_run_id).map((r) => r.id));
    const reviewIds = new Set(runs.filter((r) => r.specialist === "critic").map((r) => r.id));
    expect(helperIds.size).toBe(1);
    const ledger = await w.rt.store.costLedger.list({ task_id: created.id });
    const helperUsd = ledger
      .filter((r) => r.run_id !== null && helperIds.has(r.run_id))
      .reduce((s, r) => s + r.usd_micro, 0);
    const workUsd = ledger
      .filter((r) => r.run_id === null || !reviewIds.has(r.run_id))
      .reduce((s, r) => s + r.usd_micro, 0);
    expect(helperUsd).toBeGreaterThan(0);
    expect(workUsd).toBeGreaterThan(helperUsd);
    const pct = Math.round((100 * helperUsd) / workUsd);
    expect(pct).toBeGreaterThan(0);
    await w.client.createTask(projectId, {
      title: "Draft tests for src/other.js",
      outcome: "src/other.js has tests",
      riskTier: 1,
      specialist: "coder",
    });
    expect((await w.client.startCheck(projectId)).helpers).toEqual([
      `The coder may use helpers, paid from each task's budget; so far about ${pct}% of its spend went to them.`,
    ]);
  }, 120_000);

  it("after a restart the log and the drawer say the same", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-helpers-restart-"));
    homes.push(home);
    const w = await world({}, home);
    const { projectId } = await project(w);
    const created = await w.client.createTask(projectId, {
      title: TITLE,
      outcome: OUTCOME,
      riskTier: 1,
      specialist: "coder",
    });
    const sessionId = await runToEnd(w.client, w.agentId, projectId);
    const before = (await w.client.sessionEvents(sessionId))
      .filter((e) => HELPER_LINES.includes(e.type))
      .map((e) => [e.type, e.audience, e.text, e.cost.usdMicro]);
    const drawerBefore = (await w.client.task(created.id)).helpers;
    expect(before.length).toBeGreaterThanOrEqual(3);
    expect(drawerBefore?.length).toBe(1);
    await settleSessions(w.rt);
    await w.rt.close();
    rt = undefined;
    const again = await world({}, home);
    const after = (await again.client.sessionEvents(sessionId))
      .filter((e) => HELPER_LINES.includes(e.type))
      .map((e) => [e.type, e.audience, e.text, e.cost.usdMicro]);
    expect(after).toEqual(before);
    expect((await again.client.task(created.id)).helpers).toEqual(drawerBefore);
  }, 120_000);

  it("Settings, Models, the coder's Helpers Off (HL-13): one change log row, kept across a restart; the coder's next run has no ask_helper, its Helpers section says helpers are off, and the log has no helper line", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-helpers-switch-"));
    homes.push(home);
    const w = await world({}, home);
    const coderRow = async (client: DaemonClient) =>
      (await client.modelSettings()).specialists.find((s) => s.name === "coder")?.helpers;
    expect(await coderRow(w.client)).toEqual({
      words: "Helpers: On",
      on: true,
      switchable: true,
      source: "default",
    });
    // What the Settings switch sends (settings-helpers.test.tsx walks the page).
    const rowsBefore = (await w.rt.store.changeLog.list()).length;
    const set = await w.client.executeCommands({
      commands: [
        {
          name: "model.settings.set",
          params: { agent: w.agentId, specialist: "coder", field: "helpers", value: false },
        },
      ],
      wordsUsed: "Settings: Helpers for the coder specialist to Off",
      source: "ui",
    });
    expect(set.status, JSON.stringify(set)).toBe("done");
    // fixup2 of helpers-visible (item H): the change's sentence names one switch, by name.
    expect(set.sentence).toBe(
      "Set the helpers switch of the coder specialist for Alice from the default (on) to off. Undo.",
    );
    expect((await w.rt.store.changeLog.list()).length).toBe(rowsBefore + 1);
    await settleSessions(w.rt);
    await w.rt.close();
    rt = undefined;
    const again = await world({}, home);
    expect(await coderRow(again.client)).toEqual({
      words: "Helpers: Off",
      on: false,
      switchable: true,
      source: "agent",
    });
    // An unmeasured specialist has no switch (HL-22).
    expect(
      (await again.client.modelSettings()).specialists.find((s) => s.name === "tester")?.helpers,
    ).toEqual({
      words: "Helpers: Off until measured",
      on: false,
      switchable: false,
      source: "default",
    });
    const { projectId } = await project(again);
    await again.client.createTask(projectId, {
      title: TITLE,
      outcome: OUTCOME,
      riskTier: 1,
      specialist: "coder",
    });
    const sessionId = await runToEnd(again.client, again.agentId, projectId);
    const coder = again.specialistCalls.filter((c) => (c.system ?? "").includes("# Coder"));
    expect(coder.length).toBeGreaterThan(0);
    for (const c of coder) {
      expect((c.tools ?? []).map((t) => t.name)).not.toContain("ask_helper");
      expect(c.system).toContain("## Helpers\n\nHelpers are off for you.\n");
      expect(c.system).not.toContain("ask_helper");
    }
    const events = await again.client.sessionEvents(sessionId);
    expect(events.filter((e) => HELPER_LINES.includes(e.type))).toEqual([]);

    // fixup2 of helpers-visible (item H): switched on again and that change undone, as the
    // Changes list's Undo sends it; the sentences the person reads are grammatical (one switch,
    // "is back to"), and Settings reads Off again.
    const on = await again.client.executeCommands({
      commands: [
        {
          name: "model.settings.set",
          params: { agent: again.agentId, specialist: "coder", field: "helpers", value: true },
        },
      ],
      wordsUsed: "Settings: Helpers for the coder specialist to On",
      source: "ui",
    });
    expect(on.status, JSON.stringify(on)).toBe("done");
    expect(on.sentence).toBe(
      "Set the helpers switch of the coder specialist for Alice from off to on. Undo.",
    );
    expect((await coderRow(again.client))?.words).toBe("Helpers: On");
    const undone = await again.client.undoChange(on.changeLogId ?? "");
    expect(undone.status, JSON.stringify(undone)).toBe("done");
    expect(undone.sentence).toBe(
      "Undone: the helpers switch of the coder specialist for Alice is back to off.",
    );
    expect(await coderRow(again.client)).toEqual({
      words: "Helpers: Off",
      on: false,
      switchable: true,
      source: "agent",
    });
    // An unmeasured specialist has no switch to set, through the same command (HL-22): the
    // refusal says so and promises none.
    const tester = await again.client.executeCommands({
      commands: [
        {
          name: "model.settings.set",
          params: { agent: again.agentId, specialist: "tester", field: "helpers", value: true },
        },
      ],
      wordsUsed: "Helpers for the tester specialist to On",
      source: "ui",
    });
    expect(tester).toMatchObject({
      status: "refused",
      code: "validation",
      reason: "the tester specialist's helpers are off until measured; there is no switch to set",
    });
    expect(
      (await again.client.modelSettings()).specialists.find((s) => s.name === "tester")?.helpers,
    ).toMatchObject({ words: "Helpers: Off until measured", switchable: false });
  }, 120_000);

  it("a coder that asks a fifth helper: four run, the fifth is refused and the line says a run may have at most four helpers (fixup2, item H)", async () => {
    const w = await world({ FORERUNNER_BENCH_HELPER_ASKS: "5" });
    const { projectId } = await project(w);
    const created = await w.client.createTask(projectId, {
      title: TITLE,
      outcome: OUTCOME,
      riskTier: 1,
      specialist: "coder",
    });
    const sessionId = await runToEnd(w.client, w.agentId, projectId);
    const { runs, events } = await moneyAgrees(w, sessionId, created.id);
    expect(runs.filter((r) => r.parent_run_id).length).toBe(4);
    const lines = events.filter((e) => HELPER_LINES.includes(e.type));
    expect(lines.filter((e) => e.type === "helper.started").length).toBe(4);
    expect(lines.filter((e) => e.type === "helper.finished").length).toBe(4);
    const refused = lines.filter((e) => e.type === "helper.refused");
    expect(refused.map((e) => [e.text, e.cost.usdMicro])).toEqual([
      [
        "The coder asked for another helper, but a run may have at most four helpers; it goes on without one.",
        0,
      ],
    ]);
    // The fifth ask came after the fourth helper ended, in the log's order.
    const order = lines.map((e) => e.type);
    expect(order.lastIndexOf("helper.finished")).toBeLessThan(order.indexOf("helper.refused"));
    // The coder heard the refusal as its tool's answer and did its own work.
    const asks = w.specialistCalls
      .filter((c) => (c.origin?.label ?? "").startsWith("coder on "))
      .flatMap((c) => pastToolCalls(c.messages))
      .filter((c) => c.name === "ask_helper");
    expect(asks.at(-1)?.isError).toBe(true);
    expect((await w.client.task(created.id)).helpers?.length).toBe(4);
  }, 120_000);

  it("a page the researcher's helper read: GET /tasks/:id lists it as read by its helper, beside the researcher's own read of it, and the drawer's Helpers section has that helper (fixup2, item D)", async () => {
    // A page on this computer (the page reader refuses private addresses, not this one).
    const server = createServer((_req, res) => {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(
        "<!doctype html><html><head><title>Quotes people like</title></head><body><main>" +
          "<p>Most people keep a favourite quote.</p></main></body></html>",
      );
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    try {
      const pageUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/quotes.html`;
      const title = "Find what quotes people like";
      const w = await world({ FORERUNNER_BENCH_HELPER: title });
      const p = await w.client.createProject({ name: "Quotes", goal: "Notes on quotes" });
      const created = await w.client.createTask(p.id, {
        title,
        outcome: `docs/research.md says what ${pageUrl} says`,
        riskTier: 1,
        specialist: "researcher",
      });
      await runToEnd(w.client, w.agentId, p.id);
      const detail = await w.client.task(created.id);
      const work = detail.runs.find((r) => r.kind === "work");
      // The researcher's helper read the page (its own read is marked), and so did the
      // researcher; nothing of the page's text is in the drawer.
      expect(work?.webSources).toEqual([
        { url: pageUrl, title: "Quotes people like", refused: null, byHelper: true },
        { url: pageUrl, title: "Quotes people like", refused: null },
      ]);
      expect(JSON.stringify(work?.webSources)).not.toContain("favourite quote");
      // The helper's read came from the helper's own call, not the researcher's.
      const helperFetches = w.specialistCalls
        .filter((c) => (c.origin?.label ?? "").startsWith("researcher-helper "))
        .flatMap((c) => pastToolCalls(c.messages))
        .filter((c) => c.name === "web_fetch");
      expect(helperFetches.map((c) => c.input.url)).toContain(pageUrl);
      expect(detail.helpers).toEqual([expect.objectContaining({ asker: "researcher" })]);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((r) => server.close(() => r()));
    }
  }, 120_000);

  it("Stop while the helper works: its line says it was stopped with the coder's run, the drawer says Stopped, each CHF once", async () => {
    const w = await world();
    const { projectId } = await project(w);
    let reached: () => void = () => {};
    const atHelper = new Promise<void>((r) => {
      reached = r;
    });
    const inner = w.provider.stream.bind(w.provider);
    w.provider.stream = (req) => {
      const helperCall = (req.origin?.label ?? "").startsWith("coder-helper ");
      if (!helperCall || !pastToolCalls(req.messages).some((c) => c.name === "list_dir"))
        return inner(req);
      return (async function* (): AsyncIterable<StreamEvent> {
        yield { type: "message_start", model: req.model };
        reached();
        await new Promise<void>((res) => {
          if (req.signal?.aborted) res();
          req.signal?.addEventListener("abort", () => res(), { once: true });
        });
        yield { type: "error", code: "aborted", message: "aborted", retryable: false };
      })();
    };
    const created = await w.client.createTask(projectId, {
      title: TITLE,
      outcome: OUTCOME,
      riskTier: 1,
      specialist: "coder",
    });
    const started = await w.client.startSession({ agentId: w.agentId, projectId });
    const sessionId = started.session?.id ?? "";
    await atHelper;
    await w.client.stopSession(sessionId);
    await eventually(
      async () => !["running", "paused"].includes((await w.client.session(sessionId)).status),
      "the session to end",
      async () => "",
      60_000,
    );
    await settleSessions(w.rt);
    const { events, runs } = await moneyAgrees(w, sessionId, created.id);
    const helper = runs.find((r) => r.parent_run_id);
    const end = events.find((e) => e.type === "helper.finished");
    expect(end?.audience).toBe("person");
    expect(end?.text).toMatch(
      /^The coder's helper was stopped with the coder's run after (less than a minute|\d+ min)( for (CHF \d+\.\d\d|less than CHF 0\.01))?\.$/,
    );
    expect(end?.cost.usdMicro).toBe(helper?.cost_usd_micro);
    const drawer = await w.client.task(created.id);
    expect(drawer.helpers?.map((h) => h.ended)).toEqual(["Stopped"]);
  }, 120_000);

  // fixup2 of helpers-visible (item C, HL-11's acceptance): a helper stopped by this month's cap
  // names the cap with its CHF figure, on its log line and in the drawer, as the session's own
  // end does. The person lowers the month's cap in Settings while the helper's first call is
  // answered (it was admitted under the old cap); a minute later (the caps are read once a
  // minute, `DynamicCaps`) the helper's next call meets the new one.
  it("a helper stopped by this month's cap: its line and the drawer name the cap with its CHF, as Settings shows it; each CHF once; the same after a restart", async () => {
    const clock = new SteppedClock("2026-03-05T08:00:00Z");
    const home = mkdtempSync(join(tmpdir(), "fr-ui-helpers-cap-"));
    homes.push(home);
    const w = await world({}, home, clock);
    const { projectId } = await project(w);
    // A first task this month, with its helper, so the month has booked more than CHF 0.01.
    await w.client.createTask(projectId, {
      title: TITLE,
      outcome: OUTCOME,
      riskTier: 1,
      specialist: "coder",
    });
    const before = await runToEnd(w.client, w.agentId, projectId);
    await settleSessions(w.rt);
    expect((await w.client.session(before)).spent.chfMicro).toBeGreaterThan(10_000);
    let lowered = null as Promise<unknown> | null;
    const inner = w.provider.stream.bind(w.provider);
    w.provider.stream = (req) => {
      const helperCall = (req.origin?.label ?? "").startsWith("coder-helper ");
      if (!helperCall || lowered) return inner(req);
      // As Settings sends a lowered monthly cap: CHF 0.01, below what the month has booked.
      lowered = w.client.executeCommands({
        commands: [{ name: "budget.set", params: { scope: "month", amountChf: 0.01 } }],
        source: "ui",
        confirm: "tap",
      });
      const first = lowered;
      return (async function* (): AsyncIterable<StreamEvent> {
        await first;
        // The helper's first answer takes a minute.
        clock.ahead += 61_000;
        yield* inner(req);
      })();
    };
    // The second task in a project of its own, so its helper finds no test drafted yet.
    const again = await w.client.createProject({ name: "Sums again", goal: "A sum module" });
    const againDir = projectWorkspaceDir(w.rt.data.assets.projectsRoot, again.id);
    mkdirSync(join(againDir, "src"), { recursive: true });
    writeFileSync(join(againDir, "src", "sum.js"), SUM_JS);
    const created = await w.client.createTask(again.id, {
      title: TITLE,
      outcome: OUTCOME,
      riskTier: 1,
      specialist: "coder",
    });
    const sessionId = await runToEnd(w.client, w.agentId, again.id);
    expect(lowered, "the helper made a call").not.toBeNull();
    expect(((await lowered) as { status?: string }).status).toBe("done");
    await settleSessions(w.rt);
    const { events, runs } = await moneyAgrees(w, sessionId, created.id);
    const helper = runs.find((r) => r.parent_run_id);
    expect(helper, "the helper ran").toBeDefined();
    // The cap's CHF as Settings shows it now.
    const capWords = formatChf((await w.client.me()).monthlyCap.chfMicro);
    expect(capWords).toBe("CHF 0.01");
    const end = events.find((e) => e.type === "helper.finished");
    expect(end?.audience).toBe("person");
    expect(end?.text).toMatch(
      new RegExp(
        `^The coder's helper stopped at this month's cap of ${capWords.replace(".", "\\.")} after (less than a minute|\\d+ min)( for (CHF \\d+\\.\\d\\d|less than CHF 0\\.01))?; (its partial (draft|answer) went back to the coder|it had nothing to hand back)\\.$`,
      ),
    );
    expect(end?.cost.usdMicro).toBe(helper?.cost_usd_micro);
    const drawer = await w.client.task(created.id);
    expect(drawer.helpers?.map((h) => h.ended)).toEqual([
      `Stopped at this month's cap of ${capWords}`,
    ]);

    // The daemon starts again on the same home (U-104 part A's suite run: the cap's CHF is kept
    // with the helper's line and its result, so the restart reads the same figure, never the
    // USD read back at the session's booked rate).
    await settleSessions(w.rt);
    await w.rt.close();
    rt = undefined;
    const restarted = await world({}, home, clock);
    const line = (await restarted.client.sessionEvents(sessionId)).find(
      (e) => e.type === "helper.finished",
    );
    expect(line?.text).toBe(end?.text);
    expect((await restarted.client.task(created.id)).helpers?.map((h) => h.ended)).toEqual([
      `Stopped at this month's cap of ${capWords}`,
    ]);
  }, 180_000);

  // A01 (W8j-lce-budgetround, ADR 0008 amendment of 2026-12-09): a CHF budget the person types
  // has at most two decimals, and the route refuses CHF 0.012 in words; a case at CHF 0.012 keeps
  // its figure as a budget stored before that rule (the store's row), the others go through the
  // route as New task sends them.
  const wholeCentimes = (chf: number) => Math.abs(Math.round(chf * 100) - chf * 100) < 1e-9;
  const storeBudgetIfOffCentime = async (
    w: Awaited<ReturnType<typeof world>>,
    taskId: string,
    chf: number | null,
  ) => {
    if (chf !== null && !wholeCentimes(chf))
      await w.rt.store.task.patch(taskId, { budget_chf_micro: Math.round(chf * 1_000_000) });
  };

  for (const chf of [0.06, 0.02, 0.012])
    it(`a task budget of CHF ${chf}: the coder's row, its line and its own sentence say the same CHF, the helper's CHF is on its own line, all add up`, async () => {
      const w = await world();
      const { projectId } = await project(w);
      const created = await w.client.createTask(projectId, {
        title: TITLE,
        outcome: OUTCOME,
        riskTier: 1,
        specialist: "coder",
        ...(wholeCentimes(chf) ? { budgetChfMicro: Math.round(chf * 1_000_000) } : {}),
      });
      await storeBudgetIfOffCentime(w, created.id, chf);
      const sessionId = await runToEnd(w.client, w.agentId, projectId);
      const { events, runs } = await moneyAgrees(w, sessionId, created.id);
      const work = runs.filter((r) => !r.parent_run_id && r.specialist !== "critic");
      // A paused run's own sentence ("this run spent CHF x") is its own row's CHF.
      for (const e of events.filter((x) => x.type === "task.finished")) {
        const said = /this run spent ((?:less than )?CHF [\d.]+)/.exec(e.text)?.[1];
        if (said) expect(said).toBe(e.costQuote);
      }
      expect(work.length).toBeGreaterThan(0);
      // A refused ask is said in plain words, never "used ask helper (failed)".
      for (const e of events.filter((x) => x.type === "helper.refused"))
        expect(e.text).toMatch(/^The coder asked for (a|another) helper/);
    }, 120_000);

  // fixup2 of helpers-visible (item G): the Start dialog's helper sentence ("The coder may use
  // helpers, ...") is said only where a task of the coder has room for a helper. At a budget too
  // small for one (CHF 0.012, CHF 0.02: a quarter of what the run has left after its first call
  // is below a helper's first call), the dialog says nothing of helpers and the run starts none;
  // wherever it says the sentence, the run's helper starts. Each figure is the store's (helper
  // run rows) and the session's own lines; the sentence is the daemon's.
  for (const chf of [0.012, 0.02, 0.03, 0.06, null])
    it(`a task budget of ${chf === null ? "none of its own" : `CHF ${chf}`}: the Start dialog promises a helper only if the run can start one`, async () => {
      const w = await world();
      const { projectId } = await project(w);
      const created = await w.client.createTask(projectId, {
        title: TITLE,
        outcome: OUTCOME,
        riskTier: 1,
        specialist: "coder",
        ...(chf === null || !wholeCentimes(chf)
          ? {}
          : { budgetChfMicro: Math.round(chf * 1_000_000) }),
      });
      await storeBudgetIfOffCentime(w, created.id, chf);
      const said = (await w.client.startCheck(projectId)).helpers;
      const sessionId = await runToEnd(w.client, w.agentId, projectId);
      const runs = await w.rt.store.run.forTask(created.id);
      const helpers = runs.filter((r) => r.parent_run_id);
      const events = await w.client.sessionEvents(sessionId);
      const started = events.some((e) => e.type === "helper.started");
      expect(started).toBe(helpers.length > 0);
      // Never a promise the run cannot keep.
      if (said.length > 0) expect(started).toBe(true);
      if (chf === 0.012 || chf === 0.02) {
        expect(said).toEqual([]);
        expect(started).toBe(false);
      } else {
        // Not dropped where there is room: the sentence and the helper both.
        expect(said).toEqual(["The coder may use helpers, paid from each task's budget."]);
        expect(started).toBe(true);
      }
    }, 120_000);

  // fixup2 of helpers-visible (item G, the second part): the session's budget caps every run of
  // it, so a coder task with no budget of its own, in a session the person gives CHF 0.02 in the
  // Start dialog, hears no helper sentence and its run starts none; the same task with the
  // project's own session budget hears it and its helper starts.
  for (const sessionChf of [0.02, null])
    it(`a coder task with no budget of its own in a session of ${sessionChf === null ? "the project's budget" : `CHF ${sessionChf}`}: the dialog promises a helper only if the session's run can start one`, async () => {
      const w = await world();
      const { projectId } = await project(w);
      const created = await w.client.createTask(projectId, {
        title: TITLE,
        outcome: OUTCOME,
        riskTier: 1,
        specialist: "coder",
      });
      const budget =
        sessionChf === null ? {} : { budgetChfMicro: Math.round(sessionChf * 1_000_000) };
      const said = (await w.client.startCheck(projectId, budget)).helpers;
      const startedSession = await w.client.startSession({
        agentId: w.agentId,
        projectId,
        ...budget,
      });
      const sessionId = startedSession.session?.id ?? "";
      expect(sessionId).toBeTruthy();
      await eventually(
        async () => !["running", "paused"].includes((await w.client.session(sessionId)).status),
        "the session to end",
        async () => "",
        60_000,
      );
      const helpers = (await w.rt.store.run.forTask(created.id)).filter((r) => r.parent_run_id);
      const events = await w.client.sessionEvents(sessionId);
      const started = events.some((e) => e.type === "helper.started");
      expect(started).toBe(helpers.length > 0);
      if (said.length > 0) expect(started).toBe(true);
      if (sessionChf === null) {
        expect(said).toEqual(["The coder may use helpers, paid from each task's budget."]);
        expect(started).toBe(true);
      } else {
        expect(said).toEqual([]);
        expect(started).toBe(false);
      }
    }, 120_000);

  // fixup3 of helpers-visible (item G): the plan card's helper lines (GET /inbox planHelpers)
  // follow the same room as the Start dialog's: its tasks' room in the project's session budget.
  // The stand-in's plan sets no task budget, so the session's budget is what caps each run.
  // A project whose sessions get CHF 0.02 has no room for a helper in any task of the plan, and
  // its card promises none; the same card under CHF 20 names the coder and the researcher; back
  // at CHF 0.02 it names none again. Before, only the fake daemon read the card's room: the
  // daemon's own call could drop the plan's tasks or the session's budget, and every test passed.
  it("the plan card promises helpers only where its tasks have room in the project's session budget: none at CHF 0.02, the coder and the researcher at CHF 20, none again at CHF 0.02 (fixup3, item G)", async () => {
    const w = await composeWithRolePlayer({ FORERUNNER_BENCH_PLAN: "research" });
    rt = w.rt;
    homes.push(dirname(w.rt.dirs.data));
    const { client } = w;
    const brief =
      "Compare two static site generators and write a page that summarises them for a club website.";
    const name = "Club research";
    const created = await client.createProject({
      name,
      goal: goalFromBrief(brief),
      brief,
      intake: true,
    });
    await w.rt.intake.inFlight(created.id);
    const me = await client.me();
    // As Settings, Budgets sends a project's session budget, and its yes when one is asked.
    const sessionBudget = async (amountChf: number) => {
      const set = await client.executeCommands({
        commands: [{ name: "budget.set", params: { scope: "session", amountChf, project: name } }],
        source: "ui",
        confirm: "tap",
      });
      const done =
        set.status === "pending" && set.pendingId
          ? await client.confirmCommand(set.pendingId, { answer: "tap" })
          : set;
      expect(done.status, JSON.stringify(done)).toBe("done");
      const check = await client.startCheck(created.id);
      expect(check.workBudget.chfMicro).toBeLessThan(Math.round(amountChf * 1_000_000));
    };
    const card = async () => {
      const found = (await client.inbox(me.id)).requests.find(
        (r) => r.projectId === created.id && r.status === "open" && r.planTasks,
      );
      if (!found?.planTasks) throw new Error("no plan card");
      return found;
    };
    const specialists = [...new Set((await card()).planTasks?.map((t) => t.specialist))];
    expect(specialists).toEqual(expect.arrayContaining(["researcher", "coder", "tester"]));
    // In the card's order; the tester's helpers were never measured (HL-22), so it has no line.
    const both = specialists
      .filter((s) => s === "researcher" || s === "coder")
      .map((s) => `The ${s} may use helpers, paid from each task's budget.`);
    for (const chf of [0.02, 20, 0.02]) {
      await sessionBudget(chf);
      const lines = (await card()).planHelpers ?? [];
      expect(lines, `CHF ${chf}`).toEqual(chf === 20 ? both : []);
    }
  }, 120_000);
});
