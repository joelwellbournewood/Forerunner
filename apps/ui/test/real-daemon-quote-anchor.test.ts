// @vitest-environment node
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "@forerunner/platform";
import { dirname } from "@forerunner/platform/paths";
import type { RuntimeApp } from "@forerunner/runtime/daemon/compose";
import { afterEach, describe, expect, it } from "vitest";
import { removeHomes, settleSessions } from "../../../packages/runtime/test/helpers.ts";
import type { DaemonClient, EventView } from "../src/api/client.ts";
import { usdWords } from "../src/lib/money.ts";
import { sessionTaskWords, shownFigures } from "../src/pages/SessionPage.tsx";
import { composeWithRolePlayer, eventually } from "./real-daemon-harness.ts";

/**
 * A01 (W8j-lce-quotematch, rule cost-quote-anchor; W8j-lce-stopquote), through the real daemon and the session page's own functions. A line's dollar quote,
 * the place the page says the line's part of the session's spend, is the figure the runner's own
 * sentence wrote, never a task's title that reads like it ("Fix: it spent $9.99"). Read again by
 * a restarted daemon (the quote is found where the run's sentence wrote it). The stand-in's runs always write the runner's sentence after the title, so this case guards the
 * path the person has; the lines that broke before (a pause line of an older wording whose only
 * figure is its title's, a failed run whose words end "($0.01).", "this run spent $0.13,
 * $0.13 in all") are the daemon's view in packages/runtime/test/quote-anchor.test.ts, the
 * page's in session-log-figures.test.ts and the rendered page in session.test.tsx.
 */
describe("A01: a line's dollar quote is the figure its own sentence wrote, read through the real daemon (W8j-lce-quotematch)", () => {
  const homes: string[] = [];
  const open: RuntimeApp[] = [];
  afterEach(async () => {
    for (const rt of open.splice(0)) {
      await settleSessions(rt);
      await rt.close();
    }
    removeHomes(homes.splice(0));
  });

  const cents = (words: string) =>
    /^less than /.test(words)
      ? 0
      : Math.round(Number(words.replace(/^\$/, "").replace(/,/g, "")) * 100);
  const payloadOf = (e: EventView) => (e.payload ?? {}) as Record<string, unknown>;

  /** What the person reads of the log (Details off), checked line by line. */
  async function read(client: DaemonClient, id: string, when: string) {
    const spent = (await client.session(id)).spent;
    const events = await client.sessionEvents(id);
    const person = events.filter((e) => e.audience === "person");
    const figures = shownFigures(person, false);
    const told = person
      .filter((e) => figures.has(e.id))
      .map((e) => `${figures.get(e.id)?.words}: ${figures.get(e.id)?.text}`)
      .join("\n");
    const where = `${when}:\n${told}`;
    const paused = person.find(
      (e) => e.type === "task.finished" && payloadOf(e).outcome === "paused",
    );
    if (!paused) throw new Error(`no paused line: ${where}`);
    // Each line's quote is in its own sentence, after the task's name, never in the title.
    for (const e of person) {
      if (e.costQuote === undefined) continue;
      const title = payloadOf(e).title;
      const name = typeof title === "string" ? e.text.indexOf(`"${title}"`) : -1;
      if (name >= 0)
        expect(e.costQuoteAt ?? -1, where).toBeGreaterThan(name + String(title).length + 1);
      expect(e.text.startsWith(e.costQuote, e.costQuoteAt ?? -1), where).toBe(true);
    }
    // The paused run's title stays as the person wrote it; its figure is the one its sentence
    // says it spent, the same as beside the line.
    const shown = figures.get(paused.id);
    expect(shown?.text, where).toMatch(
      /^"Fix: it spent \$9\.99" paused before its budget of \$\d+\.\d\d ran out: it spent /,
    );
    const said = /ran out: it spent ((?:less than )?\$[\d,]+\.\d\d)/.exec(shown?.text ?? "")?.[1];
    expect(said, where).toBe(shown?.words);
    // "Tasks in this session" says the same figure for the task.
    const tasks = (await client.sessionTasks(id)).tasks;
    const fix = tasks.find((t) => t.title === "Fix: it spent $9.99");
    expect(sessionTaskWords(events, tasks).get(fix?.id ?? ""), where).toBe(said);
    // The figures beside the lines add up to the session's spend, as the header says it.
    expect(
      [...figures.values()].reduce((s, f) => s + cents(f.words), 0),
      where,
    ).toBe(cents(usdWords(spent.usdMicro)));
  }

  it("a paused run titled like its sentence, as it ends and after a restart", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fr-ui-quote-anchor-"));
    homes.push(dir);
    const stateUrl = `sqlite:${join(dir, "state.sqlite")}`;
    const env = {
      FORERUNNER_BENCH_LONG: "Fix: it spent",
      // 16 000 tokens at the stand-in's price (1 micro-dollar a token): $0.016.
      FORERUNNER_BENCH_USAGE: "Price list:16000",
      FORERUNNER_BENCH_CRITIC_USAGE: "Fix: it spent:11000",
    };
    const first = await composeWithRolePlayer(env, { stateUrl });
    open.push(first.rt);
    homes.push(dirname(first.rt.dirs.data));
    const { client } = first;
    const agentId = (await client.agents())[0]?.id ?? "";
    const project = await client.createProject({ name: "Price list", goal: "A price list" });
    await client.createTask(project.id, {
      title: "Price list",
      outcome: "prices.md lists the prices",
      acceptanceCriteria: ["prices.md exists"],
      priority: "high",
      status: "ready",
      dependsOn: [],
      specialist: "coder",
      riskTier: 1,
    });
    await client.createTask(project.id, {
      title: "Fix: it spent $9.99",
      outcome: "fix.md says what changed",
      acceptanceCriteria: ["fix.md exists"],
      priority: "medium",
      status: "ready",
      dependsOn: [],
      budgetUsdMicro: 50_000,
      specialist: "coder",
      riskTier: 1,
    });
    const started = await client.startSession({ agentId, projectId: project.id });
    const id = started.session?.id ?? "";
    expect(id).toBeTruthy();
    await eventually(
      async () => !["running", "paused", "planned"].includes((await client.session(id)).status),
      "the session to end",
      async () => (await client.session(id)).status,
      60_000,
    );
    await read(client, id, "as it ended");
    await settleSessions(first.rt);
    await first.rt.close();
    open.splice(open.indexOf(first.rt), 1);

    // The person's daemon starts again on its own home (the same person's data): the log is read
    // as before.
    const home = dirname(first.rt.dirs.data);
    const second = await composeWithRolePlayer(env, {
      stateUrl,
      env: { FORERUNNER_HOME: home },
      dirs: first.rt.dirs,
    });
    open.push(second.rt);
    homes.push(dirname(second.rt.dirs.data));
    await read(second.client, id, "after the restart");
  }, 120_000);

  /**
   * A01 fix-up 2 (W8j-lce-reviewround and W8j-lce-quotematch, never cut: money, a false sentence;
   * the review of fix-up 1, B1 and B2). The session review the person reads on the Reviews tab
   * and in the session log: a session that booked a fraction of a cent said "cost $0.00"
   * and "the ledger shows $0.00", and the review read the paused task's title "Fix: it spent
   * $9.99" in the summary as the summary's own claim: "Summary claims a cost of $9.99 but
   * the ledger shows $0.00", a finding that lowered the grade. Now the review says "less than
   * $0.01" and files no cost finding, and reads the same after a restart.
   */
  async function reviewOf(client: DaemonClient, projectId: string, id: string, when: string) {
    const reviews = (await client.reviews(projectId)).reviews;
    const review = reviews.find((r) => r.taskId === null && r.sessionId === id);
    const events = await client.sessionEvents(id);
    const line = events.find((e) => e.type === "critic.session_review")?.text ?? "";
    const where = `${when}: ${JSON.stringify(review)}\n${line}`;
    expect(review, where).toBeDefined();
    const words = [
      review?.summary ?? "",
      ...(review?.findings ?? []).map((f) => `${f.description} ${f.requiredAction ?? ""}`),
      line,
    ];
    for (const w of words) {
      expect(w, where).not.toContain("$0.00");
      expect(w, where).not.toContain("$9.99");
      expect(w, where).not.toMatch(/claims a cost/);
    }
    expect(review?.summary, where).toMatch(/\bcost less than \$0\.01\b/);
    // The Reviews tab lists the evidence: the session's budget is the $5.00 it was given.
    const plan = (review?.evidence ?? []).find((e) => String(e).startsWith("plan: "));
    expect(String(plan), where).toMatch(/, budget \$5\.00$/);
    return review;
  }

  it("a session under a cent with a task titled like a cost: its review, as written and after a restart", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fr-ui-review-cent-"));
    homes.push(dir);
    const stateUrl = `sqlite:${join(dir, "state.sqlite")}`;
    const env = { FORERUNNER_BENCH_LONG: "Fix: it spent" };
    const first = await composeWithRolePlayer(env, { stateUrl });
    open.push(first.rt);
    homes.push(dirname(first.rt.dirs.data));
    const { client } = first;
    const agentId = (await client.agents())[0]?.id ?? "";
    const project = await client.createProject({ name: "Fix list", goal: "A fix list" });
    await client.createTask(project.id, {
      title: "Fix: it spent $9.99",
      outcome: "fix.md says what changed",
      acceptanceCriteria: ["fix.md exists"],
      priority: "medium",
      status: "ready",
      dependsOn: [],
      budgetUsdMicro: 10_000,
      specialist: "coder",
      riskTier: 1,
    });
    const started = await client.startSession({ agentId, projectId: project.id });
    const id = started.session?.id ?? "";
    expect(id).toBeTruthy();
    await eventually(
      async () => !["running", "paused", "planned"].includes((await client.session(id)).status),
      "the session to end",
      async () => (await client.session(id)).status,
      60_000,
    );
    // The stand-in's calls are tiny: the session booked a fraction of a cent.
    const spent = (await client.session(id)).spent.usdMicro;
    expect(spent).toBeGreaterThan(0);
    expect(spent).toBeLessThan(10_000);
    // The summary the review read names the task, figure and all, in its quotes.
    expect((await client.session(id)).summary ?? "").toContain('"Fix: it spent $9.99"');
    await eventually(
      async () =>
        (await client.reviews(project.id)).reviews.some(
          (r) => r.taskId === null && r.sessionId === id,
        ),
      "the session review",
      async () => String((await client.reviews(project.id)).reviews.length),
      30_000,
    );
    const review = await reviewOf(client, project.id, id, "as written");
    await settleSessions(first.rt);
    await first.rt.close();
    open.splice(open.indexOf(first.rt), 1);
    // Read again by the person's daemon after a restart: the same words.
    const home = dirname(first.rt.dirs.data);
    const second = await composeWithRolePlayer(env, {
      stateUrl,
      env: { FORERUNNER_HOME: home },
      dirs: first.rt.dirs,
    });
    open.push(second.rt);
    homes.push(dirname(second.rt.dirs.data));
    const again = await reviewOf(second.client, project.id, id, "after the restart");
    expect(again?.summary).toBe(review?.summary);
    expect(again?.grade).toBe(review?.grade);
  }, 120_000);
});
