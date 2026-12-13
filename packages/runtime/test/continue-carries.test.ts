import { mkdtempSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import { FakeProvider, textReply, toolReply } from "@forerunner/testenv";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WRAP_UP_MARK } from "../src/agent/loop.ts";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { createDaemonApp } from "../src/daemon/server.ts";
import type { ChatMessage, ModelRequest } from "../src/provider/types.ts";
import { removeHomes, settleSessions } from "./helpers.ts";
import { closingReply, submitReply } from "./loop-helpers.ts";

/**
 * F8 (the owner's real project of 10 Dec 2026, task Q): a research task read about 20 pages,
 * stopped at its budget with nothing written, and Continue started a run that read the same pages
 * again and stopped the same way. Its brief carried only the newest paused run's note (none, after
 * a hard stop) and files (none): not the pages either run had read, not run 1 at all, not the last
 * words of a run that stopped before it could write a note. Now the brief of the run that goes on
 * names what every paused run since the task last finished did: the pages they read (from the
 * `webSources` each Run row keeps), their notes or last words, the files they changed, and says to
 * read a page again only for a passage it needs.
 *
 * Through the composed runtime and its routes, with the stand-in model and a page server on this
 * computer; the person answers the Inbox cards with the options the Inbox shows.
 */
const REGISTRY = join(process.cwd(), "evals", "registry");
type Json = Record<string, unknown>;
type Req = (path: string, init?: RequestInit) => Response | Promise<Response>;
const WHERE = "## Where the last run stopped";
const PREVIOUS = "## The previous attempt";
const NOTE = "Write calendar.md now from what was found; read no page twice.";
const REDO = "Add the iPhone's needs too.";
// Model-facing words, asserted exactly.
const CARRIED_PAGES_LINE =
  "Read a page again only for a passage you need, and write the answer file from what you already found.";
const WEB_WRITE_AS_YOU_GO_LINE =
  "Write the file this task delivers early, after the first few sources, and add to it as you read: if this run is stopped, the next one goes on from it. That file is the work, not a scratch note.";
/** The web search run 1 of "Calendar needs" makes (Anthropic's server tool on an API key). */
const SEARCH = "what Google Calendar needs from an ics file";
/** A long specification: its header, then 2,000 numbered lines, about 20,000 characters. */
const RFC_TEXT = `RFC 5545: Internet Calendaring and Scheduling Core Object Specification (iCalendar).\n${Array.from({ length: 2_000 }, (_, i) => `line ${String(i).padStart(4, "0")}\n`).join("")}`;

const textOf = (m: ChatMessage) =>
  typeof m.content === "string"
    ? m.content
    : m.content.map((b) => (b.type === "text" ? b.text : "")).join("\n");
const heardWrapUp = (r: ModelRequest) =>
  r.messages.some((m) => m.role === "user" && textOf(m).includes(WRAP_UP_MARK));
/** The run's brief: its first user message. */
const briefOf = (r: ModelRequest) => {
  const m = r.messages.find((x) => x.role === "user");
  return m ? textOf(m) : "";
};
/** How many times `needle` occurs in `text`. */
const count = (text: string, needle: string) => text.split(needle).length - 1;

/** Polls in real time; the error says what was seen last. */
async function waitFor<T>(
  probe: () => Promise<T | undefined>,
  what: () => Promise<string>,
  ms = 30_000,
): Promise<T> {
  const deadline = Date.now() + ms;
  for (;;) {
    const v = await probe();
    if (v !== undefined) return v;
    if (Date.now() > deadline) throw new Error(`timed out waiting: ${await what()}`);
    await new Promise((r) => setTimeout(r, 25));
  }
}

describe("F8: Continue goes on from where the paused runs got to", () => {
  const clock = new SimulatedClock("2026-12-10T09:00:00Z");
  const home = mkdtempSync(join(tmpdir(), "fr-continue-carries-"));
  const calls: ModelRequest[] = [];
  const pages: Record<string, { type: string; body: string }> = {
    "/gcal.html": {
      type: "text/html; charset=utf-8",
      body: "<!doctype html><title>Import events into Google Calendar</title><main><p>Google Calendar imports one VEVENT per event, each with a UID.</p></main>",
    },
    "/iphone.html": {
      type: "text/html; charset=utf-8",
      body: "<!doctype html><title>Subscribe to calendars on iPhone</title><main><p>The iPhone reads VTIMEZONE and wants DTSTART with a time zone.</p></main>",
    },
    "/rfc5545.txt": { type: "text/plain; charset=utf-8", body: RFC_TEXT },
  };
  let server: http.Server;
  let base = "";
  let rt: RuntimeApp;
  let req: Req;
  let fake: FakeProvider;

  const researcherOn = (title: string) => (r: ModelRequest) =>
    (r.origin?.label ?? "") === `researcher on ${title}`;
  /** Whether this run itself asked for the page (its tool calls, not its brief). */
  const readHere = (r: ModelRequest, path: string) =>
    JSON.stringify(r.messages.filter((m) => m.role === "assistant")).includes(`${base}${path}`);
  const fetchOf = (path: string) => ({ url: `${base}${path}` });
  /** Whether this run itself read on from character 12,000 (its tool calls). */
  const readOn = (r: ModelRequest) =>
    JSON.stringify(r.messages.filter((m) => m.role === "assistant")).includes('"offset":12000');
  /** Every request of a researcher run on `title`, in order. */
  const runsOf = (title: string) => calls.filter(researcherOn(title));

  // The same report from each run that hears its wrap-up on "Calendar needs": the second pause
  // got no further than the first (as in the real project), so its card asks for a note.
  const SAME =
    "Summary: read the calendar pages.\n\nWhere I stopped: the pages are read; calendar.md is not written yet.\n\nLeft to do:\n- write calendar.md";
  const LAST_WORDS = "Found so far: Google Calendar needs a UID on every VEVENT.";

  async function compose() {
    const dirs = appDirs({ env: { FORERUNNER_HOME: home } });
    rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs,
      config: null,
      clock,
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      vault: new MemoryVault(),
      provider: fake,
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.1.0-test",
      sandboxDetection: { engine: "none", reason: "test: no engine", checkedAt: clock.nowIso() },
      // The fixture is on this computer: the page reader's development seam, as the bench uses.
      webReadLoopback: true,
    });
    const { app, token } = createDaemonApp(rt);
    req = (path: string, init: RequestInit = {}) =>
      app.request(path, {
        ...init,
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
          ...(init.headers ?? {}),
        },
      });
  }

  beforeAll(async () => {
    server = http.createServer((q, res) => {
      const page = pages[q.url ?? ""];
      res.writeHead(page ? 200 : 404, { "content-type": page?.type ?? "text/plain" });
      res.end(page?.body ?? "not found");
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const needs = researcherOn("Calendar needs");
    const stop = researcherOn("Calendar stop");
    const redo = researcherOn("Calendar redo");
    const work = { input_tokens: 30_000, output_tokens: 10 };
    fake = new FakeProvider({
      clock,
      latency: "none",
      onNoMatch: "echo",
      replies: [
        submitReply({}, { times: Number.POSITIVE_INFINITY }),
        closingReply(),
        // "Calendar needs": runs 1 and 2 read pages and pause with the same report; run 3 (the
        // person's note in its brief) writes the file.
        textReply("Wrote calendar.md from the pages already read.\n\nLeft to do: nothing", {
          when: (r) => needs(r) && briefOf(r).includes(NOTE),
          times: Number.POSITIVE_INFINITY,
        }),
        textReply(SAME, {
          when: (r) => needs(r) && heardWrapUp(r),
          times: Number.POSITIVE_INFINITY,
          usage: { input_tokens: 1_000, output_tokens: 50 },
        }),
        // Run 2 reads the iPhone page again, then the RFC.
        toolReply("web_fetch", fetchOf("/iphone.html"), "Reading the iPhone page.", {
          when: (r) => needs(r) && briefOf(r).includes(WHERE) && !readHere(r, "/iphone.html"),
          times: Number.POSITIVE_INFINITY,
          usage: work,
        }),
        toolReply("web_fetch", fetchOf("/rfc5545.txt"), "Reading the RFC.", {
          when: (r) => needs(r) && briefOf(r).includes(WHERE) && !readHere(r, "/rfc5545.txt"),
          times: Number.POSITIVE_INFINITY,
          usage: work,
        }),
        // The RFC is long: run 2 reads on from where its note says the first part was cut.
        toolReply(
          "web_fetch",
          { ...fetchOf("/rfc5545.txt"), offset: 12_000 },
          "Reading on in the RFC.",
          {
            when: (r) => needs(r) && briefOf(r).includes(WHERE) && !readOn(r),
            times: Number.POSITIVE_INFINITY,
            usage: work,
          },
        ),
        // Run 1 searches the web, then reads Google's page, the iPhone page and a page that is
        // not there.
        toolReply("web_fetch", fetchOf("/gcal.html"), "Reading Google's page.", {
          when: (r) => needs(r) && !briefOf(r).includes(WHERE) && !readHere(r, "/gcal.html"),
          times: Number.POSITIVE_INFINITY,
          usage: { ...work, server_tool_use: { web_search_requests: 1 } },
          searches: [
            {
              query: SEARCH,
              results: [{ url: `${base}/gcal.html`, title: "Import events into Google Calendar" }],
            },
          ],
        }),
        toolReply("web_fetch", fetchOf("/iphone.html"), "Reading the iPhone page.", {
          when: (r) => needs(r) && !briefOf(r).includes(WHERE) && !readHere(r, "/iphone.html"),
          times: Number.POSITIVE_INFINITY,
          usage: work,
        }),
        toolReply("web_fetch", fetchOf("/gone.html"), "Reading the old FAQ.", {
          when: (r) => needs(r) && !briefOf(r).includes(WHERE) && !readHere(r, "/gone.html"),
          times: Number.POSITIVE_INFINITY,
          usage: work,
        }),
        toolReply("list_dir", { path: "." }, "Looking at the folder.", {
          when: needs,
          times: Number.POSITIVE_INFINITY,
          usage: work,
        }),
        // "Calendar stop": run 1 reads two pages, then one step costs far more than planned and
        // its budget refuses the next one (a hard stop: no wrap-up, no note); run 2 finishes.
        textReply("Wrote calendar.md.\n\nLeft to do: nothing", {
          when: (r) => stop(r) && briefOf(r).includes(WHERE),
          times: Number.POSITIVE_INFINITY,
        }),
        toolReply("web_fetch", fetchOf("/gcal.html"), "Reading Google's page.", {
          when: (r) => stop(r) && !readHere(r, "/gcal.html"),
          times: Number.POSITIVE_INFINITY,
          usage: { input_tokens: 5_000, output_tokens: 10 },
        }),
        toolReply("web_fetch", fetchOf("/rfc5545.txt"), "Reading the RFC.", {
          when: (r) => stop(r) && !readHere(r, "/rfc5545.txt"),
          times: Number.POSITIVE_INFINITY,
          usage: { input_tokens: 5_000, output_tokens: 10 },
        }),
        toolReply("list_dir", { path: "." }, LAST_WORDS, {
          when: stop,
          times: Number.POSITIVE_INFINITY,
          usage: { input_tokens: 900_000, output_tokens: 10 },
        }),
        // "Calendar redo": run 1 reads Google's page and pauses; run 2 finishes and is done; the
        // person's Redo starts run 3, which reads the iPhone page and pauses; run 4 finishes.
        textReply("Wrote calendar.md.\n\nLeft to do: nothing", {
          when: (r) => redo(r) && briefOf(r).includes(WHERE),
          times: Number.POSITIVE_INFINITY,
        }),
        textReply(SAME, {
          when: (r) => redo(r) && heardWrapUp(r),
          times: Number.POSITIVE_INFINITY,
          usage: { input_tokens: 1_000, output_tokens: 50 },
        }),
        toolReply("web_fetch", fetchOf("/iphone.html"), "Reading the iPhone page.", {
          when: (r) => redo(r) && briefOf(r).includes(PREVIOUS) && !readHere(r, "/iphone.html"),
          times: Number.POSITIVE_INFINITY,
          usage: work,
        }),
        toolReply("web_fetch", fetchOf("/gcal.html"), "Reading Google's page.", {
          when: (r) => redo(r) && !briefOf(r).includes(PREVIOUS) && !readHere(r, "/gcal.html"),
          times: Number.POSITIVE_INFINITY,
          usage: work,
        }),
        toolReply("list_dir", { path: "." }, "Looking at the folder.", {
          when: redo,
          times: Number.POSITIVE_INFINITY,
          usage: work,
        }),
      ],
    });
    const stream = fake.stream.bind(fake);
    fake.stream = (r) => {
      calls.push({ ...r, messages: structuredClone(r.messages) });
      return stream(r);
    };
    await compose();
  }, 120_000);
  afterAll(async () => {
    if (rt) await settleSessions(rt);
    await rt?.close();
    server?.closeAllConnections();
    await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
    removeHomes([home]);
  });

  /** A researcher task, as New task sends it, and a session on its project. */
  async function researchTask(title: string, budgetUsdMicro = 300_000) {
    const projectId = (
      (await (
        await req("/projects", {
          method: "POST",
          body: JSON.stringify({ name: `${title} notes`, goal: "Calendar files for the club" }),
        })
      ).json()) as Json
    ).id as string;
    const created = await req(`/projects/${projectId}/tasks`, {
      method: "POST",
      body: JSON.stringify({
        title,
        outcome: "calendar.md says what Google Calendar and the iPhone need from a calendar file",
        acceptanceCriteria: ["Every claim names the page it was read from"],
        priority: "high",
        status: "ready",
        dependsOn: [],
        budgetUsdMicro,
        specialist: "researcher",
        riskTier: 1,
      }),
    });
    expect(created.status).toBe(201);
    const taskId = ((await created.json()) as Json).id as string;
    await start(projectId);
    return { projectId, taskId };
  }
  async function start(projectId: string) {
    const started = await req("/sessions", {
      method: "POST",
      body: JSON.stringify({ agentId: rt.agent.id, projectId, trigger: "manual" }),
    });
    expect(started.status, await started.clone().text()).toBe(202);
  }
  const idle = async () =>
    waitFor(
      async () => ((await rt.store.session.active(rt.agent.id)).length === 0 ? true : undefined),
      async () => "no session to be running",
    );
  /** The task's open Inbox card, as the Inbox shows it. */
  const cardOf = async (taskId: string, not?: string) =>
    waitFor(
      async () =>
        ((await (await req("/inbox")).json()) as { requests: Json[] }).requests.find(
          (q) => q.taskId === taskId && q.status === "open" && q.id !== not,
        ),
      async () => `a card for the task (${(await rt.store.task.mustGet(taskId)).status})`,
    );
  /** Continue on the card, as the Inbox sends it: the option, and the note where it has a box. */
  async function continueOn(card: Json, note?: string) {
    const choice = ((card.choices ?? []) as Json[])[0] as Json;
    expect(String(choice.label)).toMatch(/^Continue/);
    if (note) expect(choice.input).toBe("note");
    const answered = await req(`/requests/${String(card.id)}/answer`, {
      method: "POST",
      body: JSON.stringify({
        version: card.version,
        answer: note ? { choice: choice.value ?? choice.label, note } : choice.label,
      }),
    });
    expect(answered.status, await answered.clone().text()).toBeLessThan(300);
  }
  const workRuns = async (taskId: string) =>
    (await rt.store.run.forTask(taskId))
      .filter((r) => r.specialist !== "critic" && !r.parent_run_id)
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
  const doneOf = async (taskId: string) =>
    waitFor(
      async () => ((await rt.store.task.mustGet(taskId)).status === "done" ? true : undefined),
      async () => `the task to be done (${(await rt.store.task.mustGet(taskId)).status})`,
    );

  it("two paused runs read pages, then a restart and Continue with a note: the next brief names the pages of both runs once each, says to read a page again only for a passage, and has the note", async () => {
    const title = "Calendar needs";
    const { taskId } = await researchTask(title);
    // Run 1 reads three pages (one is not there) and pauses at its wrap-up.
    const first = await cardOf(taskId);
    await idle();
    expect((await workRuns(taskId)).map((r) => r.outcome)).toEqual(["paused"]);
    await clock.advance(60_000);
    await continueOn(first);
    // Run 2 reads the iPhone page again and the RFC, and pauses with the same report.
    const second = await cardOf(taskId, String(first.id));
    await idle();
    const two = await workRuns(taskId);
    expect(two.map((r) => r.outcome)).toEqual(["paused", "paused"]);
    expect(JSON.stringify(two[1]?.artifacts)).toContain(`${base}/rfc5545.txt`);
    expect(second.title).toBe(`"${title}" paused again without getting further`);
    // Run 2 read the RFC in two parts. The session log names the second by where it starts, and
    // the task drawer keeps where it started, so going on is not taken for reading it again.
    const host = base.replace(/^http:\/\//, "");
    const steps = ((await (await req(`/sessions/${two[1]?.session_id}/events`)).json()) as Json[])
      .filter((e) => e.type === "task.step")
      .map((e) => String((e.payload as Json | undefined)?.text ?? e.text ?? ""));
    expect(steps).toContain(`read the web page ${host}/rfc5545.txt`);
    expect(steps).toContain(`read the web page ${host}/rfc5545.txt from character 12,000`);
    const drawer = (await (await req(`/tasks/${taskId}`)).json()) as { runs: Json[] };
    const rfcRows = drawer.runs
      .flatMap((r) => (r.webSources ?? []) as Json[])
      .filter((w) => w.url === `${base}/rfc5545.txt`);
    expect(rfcRows.map((w) => w.offset ?? 0)).toEqual([0, 12_000]);

    // Quit and start again: what the next brief says is read from the stored Run rows.
    await clock.advance(60_000);
    await rt.close();
    await compose();
    const again = await cardOf(taskId);
    expect(again.id).toBe(second.id);
    await continueOn(again, NOTE);
    await doneOf(taskId);
    await idle();

    const third = runsOf(title).find((r) => briefOf(r).includes(NOTE));
    expect(third, "a run whose brief has the note").toBeDefined();
    const brief = briefOf(third as ModelRequest);
    expect(brief).toContain(WHERE);
    // Every page either paused run read, once each, with its title; and the one it could not.
    for (const path of ["/gcal.html", "/iphone.html", "/rfc5545.txt", "/gone.html"])
      expect(count(brief, `${base}${path}`), path).toBe(1);
    expect(brief).toContain("Import events into Google Calendar");
    expect(brief).toContain("Subscribe to calendars on iPhone");
    // The RFC once, with the two parts run 2 read.
    expect(brief).toContain(`- ${base}/rfc5545.txt (read from character 0, 12,000)`);
    // The pages are data: inside the untrusted-data envelope.
    const open = brief.indexOf("<<<UNTRUSTED_CONTENT source=web_page");
    expect(open).toBeGreaterThan(-1);
    const close = brief.indexOf("UNTRUSTED_CONTENT>>>", open);
    expect(brief.indexOf(`${base}/gcal.html`)).toBeGreaterThan(open);
    // Run 1's search, stored on its Run row before the restart, is listed once, inside it too.
    expect(count(brief, JSON.stringify(SEARCH))).toBe(1);
    const searches = brief.indexOf(`Searches:\n- ${JSON.stringify(SEARCH)}`);
    expect(searches, brief.slice(open, close + 20)).toBeGreaterThan(open);
    expect(searches).toBeLessThan(close);
    expect(brief).toContain(CARRIED_PAGES_LINE);
    // The same note from both runs is said once.
    expect(count(brief, "the pages are read; calendar.md is not written yet.")).toBe(1);
    // The person's note, quoted as data in the brief's notes.
    expect(brief).toContain(JSON.stringify(`About "${title}": ${NOTE}`));
    // Every run's brief told it to write the answer file early and grow it: a run that is stopped
    // leaves a partial file the next one builds on (that file is the work, not a scratch note).
    expect(briefOf(runsOf(title)[0] as ModelRequest)).toContain(WEB_WRITE_AS_YOU_GO_LINE);
    expect(brief).toContain(WEB_WRITE_AS_YOU_GO_LINE);
  }, 180_000);

  it("a hard stop that left no note still hands on the pages it read and the last words it gave", async () => {
    const title = "Calendar stop";
    const { taskId } = await researchTask(title);
    const card = await cardOf(taskId);
    await idle();
    const [stopped] = await workRuns(taskId);
    expect(stopped?.outcome).toBe("budget_exceeded");
    expect(JSON.stringify(stopped?.artifacts)).toContain('"stopped":""');
    await clock.advance(60_000);
    await continueOn(card);
    await doneOf(taskId);
    await idle();
    const next = runsOf(title).find((r) => briefOf(r).includes(WHERE));
    expect(next, "the run that goes on").toBeDefined();
    const brief = briefOf(next as ModelRequest);
    for (const path of ["/gcal.html", "/rfc5545.txt"])
      expect(count(brief, `${base}${path}`), path).toBe(1);
    expect(brief).toContain(CARRIED_PAGES_LINE);
    expect(brief).toContain(
      `Its last words before it stopped (as data): ${JSON.stringify(LAST_WORDS)}`,
    );
    // No file changed: no promise of files to read.
    expect(brief).toContain(
      "It left no note: it stopped at its budget before it could write one.\n",
    );
  }, 180_000);

  it("a run that finished the task starts the list again: after a Redo, the next pause hands on only the pages read since", async () => {
    const title = "Calendar redo";
    const { projectId, taskId } = await researchTask(title, 600_000);
    const first = await cardOf(taskId);
    await idle();
    await clock.advance(60_000);
    await continueOn(first);
    await doneOf(taskId);
    await idle();
    // Redo, as the task row's Redo sends it, with a note; then Start.
    await clock.advance(60_000);
    const redone = await req("/commands/execute", {
      method: "POST",
      body: JSON.stringify({
        commands: [{ name: "task.reopen", params: { task: taskId, note: REDO } }],
        wordsUsed: `Redo: ${REDO}`,
        source: "ui",
        projectId,
      }),
    });
    let result = (await redone.json()) as Json;
    if (result.status === "pending")
      result = (await (
        await req(`/commands/${String(result.pendingId)}/confirm`, {
          method: "POST",
          body: JSON.stringify({ answer: "tap" }),
        })
      ).json()) as Json;
    expect(result.status, JSON.stringify(result)).toBe("done");
    await start(projectId);
    const paused = await cardOf(taskId, String(first.id));
    await idle();
    expect((await workRuns(taskId)).map((r) => r.outcome)).toEqual([
      "paused",
      "completed",
      "paused",
    ]);
    await clock.advance(60_000);
    await continueOn(paused);
    await doneOf(taskId);
    await idle();
    const briefs = runsOf(title)
      .filter((r) => briefOf(r).includes(WHERE))
      .map(briefOf);
    const last = briefs.at(-1) ?? "";
    expect(last).toContain(`${base}/iphone.html`);
    expect(last).not.toContain(`${base}/gcal.html`);
  }, 240_000);
});
