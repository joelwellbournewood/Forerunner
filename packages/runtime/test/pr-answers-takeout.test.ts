import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "@forerunner/platform";
import { openStore } from "@forerunner/state";
import { describe, expect, it } from "vitest";
import { requestWords } from "../src/daemon/request-words.ts";
import { MERGE_LEFT_OPEN_KEY } from "../src/loop/merge.ts";
import { MERGED_THROUGH } from "../src/loop/merge-mode.ts";
import { syncPrAnswers } from "../src/session/pr-answers.ts";
import { seedWorld } from "./context-helpers.ts";
import { harness, removeHomes } from "./helpers.ts";

/**
 * l4-chat-final, run L4 (L4h-left-5; the review of l4-chat-carried, C4-left-7's sibling): the
 * merged-through card's Take this work out is marked 'taken_out' before the take-out runs, so a
 * second sync opens no second pull request. A crash between the mark and the take-out's answer
 * left the card at "Taking the work out: the answer comes in a moment." for good: nothing at the
 * next start looked at it again. The next sync finishes it, once.
 */
describe("l4-chat-final, run L4: a Take this work out cut short by a crash is finished at the next start (L4h-left-5)", () => {
  it("the next sync asks the take-out again and the Answered line says what came of it; a later sync asks nothing", async () => {
    const h = harness();
    const store = await openStore({ url: "sqlite::memory:", clock: h.clock });
    const seeded = await seedWorld(store, {}, { session: false });
    const task = await store.task.insert({
      project_id: seeded.project,
      title: "Add page",
      outcome: "page.html",
      status: "done",
      pr_url: "https://github.example/acme/site/pull/12",
    } as never);
    // w8i-words-nc (W8e-left-65): the merged-through record the card is filed from (as
    // dependent-branches' watcher files it); the scan reads only such tasks' cards.
    await store.mergeRecord.insert({
      task_id: task.id,
      project_id: seeded.project,
      agent_id: seeded.agent,
      pr_number: 12,
      pr_url: "https://github.example/acme/site/pull/12",
      reviewed_head_sha: "a".repeat(40),
      state: "merged",
      approval: "none",
      last_outcome: MERGED_THROUGH,
    } as never);
    const card = await store.humanRequest.insert({
      human_id: seeded.human,
      project_id: seeded.project,
      task_id: task.id,
      kind: "decision",
      why: '"Add page" reached main through #13.',
      steps: [],
      options: ["Take this work out", "Keep it"],
      blocking: false,
      risk: "low",
      change_card: { key: MERGE_LEFT_OPEN_KEY, pr_url: task.pr_url },
    } as never);
    const open = await store.humanRequest.mustGet(card.id);
    await store.humanRequest.answer(
      card.id,
      open.version,
      "Take this work out" as never,
      seeded.human,
    );
    // What a crash between the mark and the take-out's answer leaves: marked, no answer.
    const answered = await store.humanRequest.mustGet(card.id);
    await store.humanRequest.patch(card.id, {
      change_card: {
        ...(answered.change_card as Record<string, unknown>),
        applied_at: h.clock.nowIso(),
        outcome: "taken_out",
      },
    });
    const cut = await store.humanRequest.mustGet(card.id);
    expect(requestWords(cut).outcome).toBe("Taking the work out: the answer comes in a moment.");
    const asked: string[] = [];
    const deps = {
      store,
      clock: h.clock,
      humanId: seeded.human,
      agentId: seeded.agent,
      takeOut: {
        takeOut: async (id: string) => {
          asked.push(id);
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
    // w8i-words-nc (W8e-left-65): a card of a task that is not merged through (no such record)
    // is never read by the scan, whatever its change card says.
    const other = await store.task.insert({
      project_id: seeded.project,
      title: "Add footer",
      outcome: "footer.html",
      status: "done",
      pr_url: "https://github.example/acme/site/pull/15",
    } as never);
    await store.humanRequest.insert({
      human_id: seeded.human,
      project_id: seeded.project,
      task_id: other.id,
      kind: "decision",
      why: '"Add footer" waits for your merge.',
      steps: [],
      options: ["Take this work out", "Keep it"],
      blocking: false,
      risk: "low",
      status: "answered",
      answer: "Take this work out",
      change_card: {
        key: MERGE_LEFT_OPEN_KEY,
        pr_url: other.pr_url,
        applied_at: h.clock.nowIso(),
        outcome: "taken_out",
      },
    } as never);
    // The daemon started again: its first sync.
    await syncPrAnswers(deps as never);
    expect(asked).toEqual([task.id]);
    const done = await store.humanRequest.mustGet(card.id);
    expect(requestWords(done).outcome).toBe(
      'Opened #14 to take "Add page" out of main: merge it to finish.',
    );
    // Nothing is asked twice.
    await syncPrAnswers(deps as never);
    expect(asked).toEqual([task.id]);
    await store.close();
  });
});

/**
 * w8i-carried-minor, wave 8 (W8i-win-takeout): the take-outs a sync runs now were kept in one set
 * for the whole process, so a Forerunner composed again on the same home in one process (a test's
 * restart) skipped a cut take-out while the closed one's last sync still asked it, and the card
 * kept "Taking the work out: the answer comes in a moment." after the restart's sync (seen on the
 * Windows runner, 7544f56). The set belongs to the store a sync writes through: another store's
 * take-out in flight holds back nothing here.
 */
describe("w8i-carried-minor, wave 8: a take-out another store's sync is still asking is finished by this store's sync (W8i-win-takeout)", () => {
  it("the closed Forerunner's take-out still waits on GitHub; the new one's first sync asks it and the Answered line says what came of it", async () => {
    const h = harness();
    const home = mkdtempSync(join(tmpdir(), "fr-take-out-two-stores-"));
    const url = `sqlite:${join(home, "state.sqlite")}`;
    const before = await openStore({ url, clock: h.clock });
    let release: () => void = () => undefined;
    let inFlight: Promise<unknown> = Promise.resolve();
    try {
      const seeded = await seedWorld(before, {}, { session: false });
      const task = await before.task.insert({
        project_id: seeded.project,
        title: "Add page",
        outcome: "page.html",
        status: "done",
        pr_url: "https://github.example/acme/site/pull/12",
      } as never);
      await before.mergeRecord.insert({
        task_id: task.id,
        project_id: seeded.project,
        agent_id: seeded.agent,
        pr_number: 12,
        pr_url: "https://github.example/acme/site/pull/12",
        reviewed_head_sha: "a".repeat(40),
        state: "merged",
        approval: "none",
        last_outcome: MERGED_THROUGH,
      } as never);
      const card = await before.humanRequest.insert({
        human_id: seeded.human,
        project_id: seeded.project,
        task_id: task.id,
        kind: "decision",
        why: '"Add page" reached main through #13.',
        steps: [],
        options: ["Take this work out", "Keep it"],
        blocking: false,
        risk: "low",
        change_card: { key: MERGE_LEFT_OPEN_KEY, pr_url: task.pr_url },
      } as never);
      const open = await before.humanRequest.mustGet(card.id);
      await before.humanRequest.answer(
        card.id,
        open.version,
        "Take this work out" as never,
        seeded.human,
      );
      // What a crash between the mark and the take-out's answer leaves: marked, no answer.
      const answered = await before.humanRequest.mustGet(card.id);
      await before.humanRequest.patch(card.id, {
        change_card: {
          ...(answered.change_card as Record<string, unknown>),
          applied_at: h.clock.nowIso(),
          outcome: "taken_out",
        },
      });
      const opened = {
        state: "opened" as const,
        sentence: 'Opened #14 to take "Add page" out of main: merge it to finish.',
        number: 14,
        url: "https://github.example/acme/site/pull/14",
        builtOn: [],
      };
      // The Forerunner before the restart: its last sync's take-out still waits on GitHub.
      const held = new Promise<void>((r) => {
        release = r;
      });
      let reached: () => void = () => undefined;
      const asking = new Promise<void>((r) => {
        reached = r;
      });
      inFlight = syncPrAnswers({
        store: before,
        clock: h.clock,
        humanId: seeded.human,
        agentId: seeded.agent,
        takeOut: {
          takeOut: async () => {
            reached();
            await held;
            return opened;
          },
        },
      } as never);
      await asking;
      // The Forerunner after the restart, on the same home: its first sync.
      const after = await openStore({ url, clock: h.clock });
      try {
        const asked: string[] = [];
        await syncPrAnswers({
          store: after,
          clock: h.clock,
          humanId: seeded.human,
          agentId: seeded.agent,
          takeOut: {
            takeOut: async (id: string) => {
              asked.push(id);
              return opened;
            },
          },
        } as never);
        // Before: [] and the card still read 'Taking the work out: the answer comes in a moment.'
        expect(asked).toEqual([task.id]);
        expect(requestWords(await after.humanRequest.mustGet(card.id)).outcome).toBe(
          'Opened #14 to take "Add page" out of main: merge it to finish.',
        );
        release();
        await inFlight;
      } finally {
        await after.close();
      }
    } finally {
      release();
      await inFlight.catch(() => undefined);
      await before.close();
      removeHomes([home]);
    }
  });
});
