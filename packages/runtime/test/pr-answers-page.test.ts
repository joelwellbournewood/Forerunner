import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import { type HumanRequestRow, openStore, type StateStore } from "@forerunner/state";
import { FakeProvider, textReply } from "@forerunner/testenv";
import { MemoryVault } from "@forerunner/vault";
import { describe, expect, it } from "vitest";
import { composeRuntime } from "../src/daemon/compose.ts";
import { MERGE_LEFT_OPEN_KEY } from "../src/loop/merge.ts";
import { MERGED_THROUGH } from "../src/loop/merge-mode.ts";
import { syncPrAnswers } from "../src/session/pr-answers.ts";
import { seedWorld } from "./context-helpers.ts";
import { harness, removeHomes, settleSessions } from "./helpers.ts";

/**
 * w8j-carried-rest, wave 8 (W8i-ma-syncpage): the pull-request answers sync (`syncPrAnswers`, at
 * every approvals sync: each answer, the approvals poll, a start) read every answered decision
 * card the person ever had, at every sync, though nearly all were applied long ago. Now a daemon
 * keeps a watermark in memory (the newest card write seen, less a few minutes) and reads only the
 * cards written since; the first sync after a start reads them all, so a take-out a crash cut
 * short is still found.
 */

const REGISTRY = join(process.cwd(), "evals", "registry");
const HOUR = 60 * 60_000;

/**
 * Counts the rows of these cards the pull-request answers sync reads. `only` limits it to its own
 * read (`answeredDecisions`); otherwise every read of `human_request` counts (the sync before this
 * fix read them with `list`).
 */
function countReads(store: StateStore, ids: ReadonlySet<string>, only?: "answeredDecisions") {
  const counter = { read: 0 };
  const repo = store.humanRequest as unknown as Record<
    string,
    (...a: unknown[]) => Promise<HumanRequestRow[]>
  >;
  const method = only ?? "rows";
  const real = repo[method]?.bind(store.humanRequest);
  if (!real) return counter;
  repo[method] = async (...a: unknown[]) => {
    const out = await real(...a);
    for (const r of out) if (ids.has(r.id)) counter.read++;
    return out;
  };
  return counter;
}

/** `n` answered cards whose answer was applied long ago ("Keep it" on a merged-through card). */
async function appliedCards(
  store: StateStore,
  w: { human: string; project: string },
  taskId: string,
  n: number,
  at: string,
): Promise<HumanRequestRow[]> {
  return store.humanRequest.insertMany(
    Array.from({ length: n }, (_, i) => ({
      human_id: w.human,
      project_id: w.project,
      task_id: taskId,
      kind: "decision",
      why: `Old card ${i + 1}.`,
      steps: [],
      options: ["Take this work out", "Keep it"],
      blocking: false,
      risk: "low",
      status: "answered",
      answer: "Keep it",
      answered_at: at,
      change_card: { key: MERGE_LEFT_OPEN_KEY, applied_at: at, outcome: "kept" },
    })),
  );
}

describe("w8j-carried-rest, wave 8: the pull-request answers sync reads only the cards written since its last read (W8i-ma-syncpage)", () => {
  it("450 cards applied long ago: the first sync reads them all, a later one reads only the card answered since, and applies it", async () => {
    const h = harness();
    const store = await openStore({ url: "sqlite::memory:", clock: h.clock });
    try {
      const w = await seedWorld(store, {}, { session: false });
      const done = await store.task.insert({
        project_id: w.project,
        title: "Old page",
        outcome: "old.html",
        status: "done",
      } as never);
      const old = await appliedCards(store, w, done.id, 450, h.clock.nowIso());
      // A day later, one more card applied: the newest write before the start.
      await h.clock.advance(24 * HOUR);
      await appliedCards(store, w, done.id, 1, h.clock.nowIso());
      const counter = countReads(store, new Set(old.map((r) => r.id)));
      // The daemon's watermark: none yet (the first sync after a start).
      const since = { at: null as string | null };
      const deps = { store, clock: h.clock, humanId: w.human, agentId: w.agent, since };
      await syncPrAnswers(deps as never);
      expect(counter.read).toBe(450);

      // An hour later the person answers a new card.
      await h.clock.advance(HOUR);
      const task = await store.task.insert({
        project_id: w.project,
        title: "Add page",
        outcome: "page.html",
        status: "done",
        pr_url: "https://github.example/acme/site/pull/12",
      } as never);
      const card = await store.humanRequest.insert({
        human_id: w.human,
        project_id: w.project,
        task_id: task.id,
        kind: "decision",
        why: '"Add page" reached main through #13.',
        steps: [],
        options: ["Take this work out", "Keep it"],
        blocking: false,
        risk: "low",
        change_card: { key: MERGE_LEFT_OPEN_KEY, pr_url: task.pr_url },
      } as never);
      await store.humanRequest.answer(card.id, card.version, "Keep it" as never, w.human);
      counter.read = 0;
      await syncPrAnswers(deps as never);
      // Before: 450 (every card the person ever answered, at every sync).
      expect(counter.read).toBe(0);
      expect(
        ((await store.humanRequest.mustGet(card.id)).change_card as { outcome?: string }).outcome,
      ).toBe("kept");
      // Nothing new: still none of the old cards.
      await h.clock.advance(HOUR);
      await syncPrAnswers(deps as never);
      expect(counter.read).toBe(0);
    } finally {
      await store.close();
    }
  });

  it("a take-out a crash cut short, among 250 old cards: the first sync after a start finds it, and one GitHub did not answer is asked again at the next sync however old its card", async () => {
    const h = harness();
    const store = await openStore({ url: "sqlite::memory:", clock: h.clock });
    try {
      const w = await seedWorld(store, {}, { session: false });
      const task = await store.task.insert({
        project_id: w.project,
        title: "Add page",
        outcome: "page.html",
        status: "done",
        pr_url: "https://github.example/acme/site/pull/12",
      } as never);
      await store.mergeRecord.insert({
        task_id: task.id,
        project_id: w.project,
        agent_id: w.agent,
        pr_number: 12,
        pr_url: task.pr_url,
        reviewed_head_sha: "a".repeat(40),
        state: "merged",
        approval: "none",
        last_outcome: MERGED_THROUGH,
      } as never);
      const old = await appliedCards(store, w, task.id, 250, h.clock.nowIso());
      // A day later: what a crash between the mark and the take-out's answer leaves: marked, no
      // answer.
      await h.clock.advance(24 * HOUR);
      const cut = await store.humanRequest.insert({
        human_id: w.human,
        project_id: w.project,
        task_id: task.id,
        kind: "decision",
        why: '"Add page" reached main through #13.',
        steps: [],
        options: ["Take this work out", "Keep it"],
        blocking: false,
        risk: "low",
        status: "answered",
        answer: "Take this work out",
        change_card: {
          key: MERGE_LEFT_OPEN_KEY,
          pr_url: task.pr_url,
          applied_at: h.clock.nowIso(),
          outcome: "taken_out",
        },
      } as never);
      // Later cards, so the newest write seen is well past the cut one's.
      await h.clock.advance(3 * HOUR);
      await appliedCards(store, w, task.id, 3, h.clock.nowIso());
      // The sync's own read (the take-out's mark and the checks below read the card too).
      const counter = countReads(
        store,
        new Set([...old.map((r) => r.id), cut.id]),
        "answeredDecisions",
      );
      const asked: string[] = [];
      let githubAnswers = false;
      const deps = {
        store,
        clock: h.clock,
        humanId: w.human,
        agentId: w.agent,
        since: { at: null as string | null },
        takeOut: {
          takeOut: async (id: string) => {
            asked.push(id);
            if (!githubAnswers) throw new Error("GitHub did not answer");
            return {
              state: "opened" as const,
              sentence: 'Opened #14 to take "Add page" out of main: merge it to finish.',
              number: 14,
              url: "https://github.example/acme/site/pull/14",
              builtOn: [],
            };
          },
        },
      };
      // The first sync after the start reads every card and asks the cut take-out again.
      await syncPrAnswers(deps as never);
      expect(counter.read).toBe(251);
      expect(asked).toEqual([task.id]);
      expect((await store.humanRequest.mustGet(cut.id)).change_card).not.toHaveProperty(
        "take_out_result",
      );
      // GitHub answers again an hour later: the next sync reads the cut card again (nothing
      // wrote it; the watermark stays at it) and finishes it, the old cards stay unread.
      await h.clock.advance(HOUR);
      githubAnswers = true;
      counter.read = 0;
      await syncPrAnswers(deps as never);
      expect(asked).toEqual([task.id, task.id]);
      expect(
        ((await store.humanRequest.mustGet(cut.id)).change_card as { take_out_result?: string })
          .take_out_result,
      ).toBe('Opened #14 to take "Add page" out of main: merge it to finish.');
      expect(counter.read).toBe(1);
      // Finished: the next sync asks nothing.
      await h.clock.advance(HOUR);
      await syncPrAnswers(deps as never);
      expect(asked).toEqual([task.id, task.id]);
    } finally {
      await store.close();
    }
  });

  it("a composed daemon's watermark lasts until it stops: a card its watermark has passed is applied by the next start's first sync", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-w8j-syncpage-"));
    const clock = new SimulatedClock("2026-12-04T09:00:00Z");
    const stateUrl = `sqlite:${join(home, "state.sqlite")}`;
    const daemon = () =>
      composeRuntime({
        env: { FORERUNNER_HOME: home },
        dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
        config: null,
        clock,
        stateUrl,
        vault: new MemoryVault(),
        provider: new FakeProvider({ replies: [textReply("Noted.")], clock, latency: "none" }),
        registryDir: REGISTRY,
        identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
        appVersion: "0.1.0-test",
        startServices: false,
      });
    const first = await daemon();
    let closed = false;
    try {
      const project = await first.store.project.insert({ name: "Sample", goal: "g" });
      const w = { human: first.human.id, project: project.id };
      const done = await first.store.task.insert({
        project_id: project.id,
        title: "Old page",
        outcome: "old.html",
        status: "done",
      });
      const old = await appliedCards(first.store, w, done.id, 300, clock.nowIso());
      await clock.advance(24 * HOUR);
      await appliedCards(first.store, w, done.id, 1, clock.nowIso());
      // The other answer syncs read the person's answered cards their own way; this counts the
      // pull-request answers' read.
      const counter = countReads(first.store, new Set(old.map((r) => r.id)), "answeredDecisions");
      await first.syncApprovals();
      expect(counter.read).toBe(300);
      await clock.advance(HOUR);
      counter.read = 0;
      await first.syncApprovals();
      expect(counter.read).toBe(0);

      // A card answered whose last write is older than the watermark (another computer on the
      // store with its clock a day behind, say): this daemon's syncs no longer read it.
      const task = await first.store.task.insert({
        project_id: project.id,
        title: "Add feature",
        outcome: "feature exists",
        status: "done",
        reason: "PR left open for you: check ci/test failed",
        pr_url: "https://github.example/o/sample/pull/7",
      });
      const card = await first.store.humanRequest.insert({
        human_id: first.human.id,
        project_id: project.id,
        task_id: task.id,
        kind: "decision",
        why: `The critic accepted "Add feature", but its pull request ${task.pr_url} was not merged.`,
        steps: [],
        options: ["I merged it", "Leave it open"],
        blocking: false,
        risk: "medium",
        change_card: { key: MERGE_LEFT_OPEN_KEY, pr_url: task.pr_url },
      });
      await first.store.humanRequest.answer(
        card.id,
        card.version,
        "Leave it open" as never,
        first.human.id,
      );
      const dayBefore = new Date(clock.now() - 24 * HOUR).toISOString();
      await first.store.db.query('UPDATE "human_request" SET "updated_at" = ? WHERE "id" = ?', [
        dayBefore,
        card.id,
      ]);
      await first.syncApprovals();
      // Before: applied at once (every sync read every card).
      expect((await first.store.task.mustGet(task.id)).reason).toBe(
        "PR left open for you: check ci/test failed",
      );
      await settleSessions(first);
      await first.close();
      closed = true;

      // The next start, on the same home: its first sync reads every card.
      const next = await daemon();
      try {
        expect((await next.store.task.mustGet(task.id)).reason).toMatch(
          /^left open by you: https:\/\/github\.example\/o\/sample\/pull\/7/,
        );
        const after = countReads(next.store, new Set(old.map((r) => r.id)), "answeredDecisions");
        await clock.advance(HOUR);
        await next.syncApprovals();
        expect(after.read).toBe(0);
      } finally {
        await settleSessions(next);
        await next.close();
      }
    } finally {
      if (!closed) {
        await settleSessions(first);
        await first.close();
      }
      removeHomes([home]);
    }
  });
});
