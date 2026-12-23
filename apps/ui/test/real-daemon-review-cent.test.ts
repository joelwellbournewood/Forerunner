// @vitest-environment node
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "@forerunner/platform";
import { dirname } from "@forerunner/platform/paths";
import type { RuntimeApp } from "@forerunner/runtime/daemon/compose";
import { afterEach, describe, expect, it } from "vitest";
import { removeHomes, settleSessions } from "../../../packages/runtime/test/helpers.ts";
import type { DaemonClient } from "../src/api/client.ts";
import { composeWithRolePlayer, eventually } from "./real-daemon-harness.ts";

/**
 * A01 fix-up 2 (W8j-lce-quotematch), through the real daemon: the review of a session that cost under
 * a cent never says "$0.00", and never takes a task's title that reads like a cost ("Fix: it spent
 * $9.99") for what the session's summary claims; the same after a restart.
 */
describe("A01: the review of a session under a cent, with a task titled like a cost", () => {
  const homes: string[] = [];
  const open: RuntimeApp[] = [];
  afterEach(async () => {
    for (const rt of open.splice(0)) {
      await settleSessions(rt);
      await rt.close();
    }
    removeHomes(homes.splice(0));
  });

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
