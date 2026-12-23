import type { GitHost, PullRequestInfo, TakeOutGitResult } from "@forerunner/capabilities";
import { SimulatedClock } from "@forerunner/platform";
import { openStore } from "@forerunner/state";
import { describe, expect, it } from "vitest";
import type { TakeOutTask } from "../src/daemon/take-out-words.ts";
import { TaskTakeOut } from "../src/loop/take-out.ts";

/**
 * TaskTakeOut (merged-actions) with the host and the git step stood in: a second press while
 * the first runs opens no second pull request, and a merge Forerunner has no record of (merged
 * before ADR 0111, or on GitHub before the watcher read it) gets one that keeps the take-out,
 * so the row says it after a restart. The git step itself is tested on the fake GitHub
 * (capabilities `take-out.test.ts`), the route and the screens in apps/ui.
 */
/** A later merge on main. */
const L = "l".repeat(40);

describe("TaskTakeOut", () => {
  async function world(
    opts: { title?: string; result?: (pushed: TakeOutGitResult) => TakeOutGitResult } = {},
  ) {
    const clock = new SimulatedClock("2026-11-08T10:00:00Z");
    const store = await openStore({ url: "sqlite::memory:", clock });
    const human = await store.human.insert({ name: "Ada", email: "a@example.test" });
    const agent = await store.agent.insert({ name: "Alice", owner_human_id: human.id });
    const project = await store.project.insert({ name: "Shop", goal: "g", repos: ["o/shop"] });
    const task = await store.task.insert({
      project_id: project.id,
      title: opts.title ?? "Add the cart",
      status: "done",
      pr_url: "https://github.com/o/shop/pull/4",
      branch: "fr/aaaa-add-the-cart",
    });
    const later = await store.task.insert({
      project_id: project.id,
      title: "Add the till",
      status: "done",
      depends_on: [task.id],
    });
    const opened: unknown[] = [];
    const host = {
      getPullRequest: async () =>
        ({
          number: 4,
          merged: true,
          state: "closed",
          mergeCommitSha: "m".repeat(40),
          head: { ref: "fr/aaaa-add-the-cart", sha: "h".repeat(40) },
          base: { ref: "main", sha: "b".repeat(40) },
        }) as unknown as PullRequestInfo,
      createPullRequest: async (_repo: unknown, opts: unknown) => {
        opened.push(opts);
        return { number: 9, htmlUrl: "https://github.com/o/shop/pull/9" } as PullRequestInfo;
      },
    } as unknown as GitHost;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const git = {
      takeOut: async (): Promise<TakeOutGitResult> => {
        await gate;
        const pushed: TakeOutGitResult = {
          kind: "pushed",
          branch: "fr/aaaa-add-the-cart-take-out",
          base: "main",
          repo: { owner: "o", name: "shop" },
          how: "squash",
          commits: ["m".repeat(40)],
        };
        return opts.result ? opts.result(pushed) : pushed;
      },
    };
    const asked: TakeOutTask[] = [];
    const takeOut = new TaskTakeOut({
      store,
      host,
      git,
      humanId: human.id,
      agentId: agent.id,
      askForTask: async (_task, work) => {
        asked.push(work);
        return "asked";
      },
    });
    return { store, task, later, takeOut, opened, release, host, human, agent, asked };
  }

  it("a second press while the first runs is refused; one pull request is opened, naming the task built on it; a record is made for a merge that had none", async () => {
    const w = await world();
    const first = w.takeOut.takeOut(w.task.id);
    const second = await w.takeOut.takeOut(w.task.id);
    expect(second).toMatchObject({
      state: "refused",
      sentence: "Its work is being taken out now: the answer comes in a moment.",
    });
    w.release();
    expect(await first).toEqual({
      state: "opened",
      sentence:
        'Opened #9 to take "Add the cart" out: merge it to remove the work and check "Add the till", which built on it, or close it to keep the work.',
      number: 9,
      url: "https://github.com/o/shop/pull/9",
      builtOn: ["Add the till"],
    });
    expect(w.opened).toHaveLength(1);
    expect(w.opened[0]).toMatchObject({
      title: "Take out: Add the cart",
      head: "fr/aaaa-add-the-cart-take-out",
      base: "main",
    });
    expect(String((w.opened[0] as { body: string }).body)).toContain(
      "(#4, squash-merged): it reverts that change",
    );
    expect(await w.store.mergeRecord.forTask(w.task.id)).toMatchObject({
      state: "merged",
      merge_sha: "m".repeat(40),
      method: "squash",
      take_out_pr_number: 9,
      take_out_state: "open",
    });
    // Asked again once it is open: refused with what is going on.
    expect((await w.takeOut.takeOut(w.task.id)).sentence).toBe(
      '"Add the cart" is being taken out in #9: merge #9 to finish it.',
    );
    // Merged on GitHub: the watcher's read of main's head settles it (no list of open pull
    // requests at hand: each open take-out is read from the host).
    (w.host as unknown as { getPullRequest: () => Promise<PullRequestInfo> }).getPullRequest =
      async () => ({ number: 9, merged: true, state: "closed" }) as unknown as PullRequestInfo;
    await w.takeOut.settle(w.task.project_id, null);
    expect((await w.store.mergeRecord.forTask(w.task.id))?.take_out_state).toBe("merged");
  });

  it("a pull request of one commit, whose squash and rebase git cannot tell apart, is said to be merged, not squash-merged (review of merged-actions)", async () => {
    const w = await world({ result: (pushed) => ({ ...pushed, sure: false }) });
    w.release();
    expect((await w.takeOut.takeOut(w.task.id)).state).toBe("opened");
    const body = String((w.opened[0] as { body: string }).body);
    expect(body).toContain("(#4, merged): it reverts that change");
    expect(body).not.toContain("squash");
  });

  it("work that cannot simply be undone names the later work and asks for a task that takes it out by hand (F111)", async () => {
    // The owner's page: the heading's task could not be taken out, and the app said "undo it on
    // GitHub by hand". Nothing said which later work stood in the way.
    const w = await world({
      title: "Change the heading",
      result: () => ({ kind: "conflict", files: ["index.html"], later: ["x".repeat(40), L] }),
    });
    const other = await w.store.task.insert({
      project_id: w.task.project_id,
      title: "Add the house number",
      status: "done",
    });
    await w.store.mergeRecord.insert({
      task_id: other.id,
      project_id: w.task.project_id,
      agent_id: w.agent.id,
      pr_number: 6,
      pr_url: "https://github.com/o/shop/pull/6",
      reviewed_head_sha: "r".repeat(40),
      state: "merged",
      approval: "mode",
      merge_sha: L,
      sentence: "",
    } as never);
    w.release();
    const answer = await w.takeOut.takeOut(w.task.id);
    expect(answer).toMatchObject({
      state: "conflict",
      sentence:
        '"Change the heading" cannot simply be undone: "Add the house number" changed the same lines in index.html after it. Your Inbox asks if an agent should take it out by hand.',
      // The task that waited for it, and the one that changed the same file after it.
      builtOn: ["Add the till", "Add the house number"],
    });
    expect(w.asked).toEqual([
      {
        title: "Take out: Change the heading",
        outcome:
          'Nothing of "Change the heading" (#4) is left in index.html. A plain undo does not fit, because the same lines changed after it: take its changes out by hand.',
        criteria: [
          "What #4 added or changed in index.html is gone.",
          'Kept as it is, and it works: what "Add the house number" changed there.',
        ],
      },
    ]);
  });

  it("a take-out that opens names what changed the same files after it, though it never waited for it", async () => {
    const w = await world({ result: (pushed) => ({ ...pushed, later: [L] }) });
    const other = await w.store.task.insert({
      project_id: w.task.project_id,
      title: "Add a voucher",
      status: "done",
    });
    await w.store.mergeRecord.insert({
      task_id: other.id,
      project_id: w.task.project_id,
      agent_id: w.agent.id,
      pr_number: 6,
      pr_url: "https://github.com/o/shop/pull/6",
      reviewed_head_sha: "r".repeat(40),
      state: "merged",
      approval: "mode",
      merge_sha: L,
      sentence: "",
    } as never);
    w.release();
    expect((await w.takeOut.takeOut(w.task.id)).sentence).toBe(
      'Opened #9 to take "Add the cart" out: merge it to remove the work and check "Add the till" and "Add a voucher", which built on it, or close it to keep the work.',
    );
  });
});

/**
 * w8i-words-nc, wave 8 (W8e-left-65): a crash after the take-out pull request opened but before
 * its record was kept opened a second take-out pull request at the next try (the try read only the
 * record). Now the try finds the pull request open on the take-out branch and takes it as its own.
 * The host here records every call: the only write is the one pull request on this task's own
 * take-out branch (no write to anyone else's pull request).
 */
describe("w8i-words-nc, wave 8: a take-out cut by a crash after its pull request opened opens no second one (W8e-left-65)", () => {
  it("the record's write fails once after the open; the next try opens nothing, keeps #9 and says so; the host saw one write", async () => {
    const clock = new SimulatedClock("2026-12-03T10:00:00Z");
    const store = await openStore({ url: "sqlite::memory:", clock });
    const human = await store.human.insert({ name: "Ada", email: "a@example.test" });
    const agent = await store.agent.insert({ name: "Alice", owner_human_id: human.id });
    const project = await store.project.insert({ name: "Shop", goal: "g", repos: ["o/shop"] });
    const task = await store.task.insert({
      project_id: project.id,
      title: "Add the cart",
      status: "done",
      pr_url: "https://github.com/o/shop/pull/4",
      branch: "fr/aaaa-add-the-cart",
    });
    const calls: { op: string; head?: string }[] = [];
    const open: PullRequestInfo[] = [];
    const host = {
      getPullRequest: async () =>
        ({
          number: 4,
          merged: true,
          state: "closed",
          mergeCommitSha: "m".repeat(40),
          head: { ref: "fr/aaaa-add-the-cart", sha: "h".repeat(40) },
          base: { ref: "main", sha: "b".repeat(40) },
        }) as unknown as PullRequestInfo,
      listPullRequests: async (_repo: unknown, opts: { head?: string }) => {
        calls.push({ op: "listPullRequests", ...(opts.head ? { head: opts.head } : {}) });
        return open.filter((p) => !opts.head || p.head.ref === opts.head);
      },
      createPullRequest: async (_repo: unknown, opts: { head: string }) => {
        calls.push({ op: "createPullRequest", head: opts.head });
        const pr = {
          number: 9,
          htmlUrl: "https://github.com/o/shop/pull/9",
          state: "open",
          merged: false,
          head: { ref: opts.head, sha: "t".repeat(40) },
          base: { ref: "main", sha: "b".repeat(40) },
        } as unknown as PullRequestInfo;
        open.push(pr);
        return pr;
      },
    } as unknown as GitHost;
    const git = {
      takeOut: async (): Promise<TakeOutGitResult> => ({
        kind: "pushed",
        branch: "fr/aaaa-add-the-cart-take-out",
        base: "main",
        repo: { owner: "o", name: "shop" },
        how: "squash",
        commits: ["m".repeat(40)],
      }),
    };
    // The crash point: the record's first write fails, after the pull request opened.
    const insert = store.mergeRecord.insert.bind(store.mergeRecord);
    let crashed = false;
    store.mergeRecord.insert = (async (row: never) => {
      if (!crashed) {
        crashed = true;
        throw new Error("the process stopped here");
      }
      return insert(row);
    }) as typeof store.mergeRecord.insert;
    const takeOut = new TaskTakeOut({ store, host, git, humanId: human.id, agentId: agent.id });
    await expect(takeOut.takeOut(task.id)).rejects.toThrow("the process stopped here");
    expect(await store.mergeRecord.forTask(task.id)).toBeUndefined();
    // The next try (the next start's sync asks it again).
    const again = await takeOut.takeOut(task.id);
    expect(again).toMatchObject({ state: "opened", number: 9 });
    expect(again.sentence).toBe(
      'Opened #9 to take "Add the cart" out: merge it to remove the work, or close it to keep the work.',
    );
    expect(await store.mergeRecord.forTask(task.id)).toMatchObject({
      take_out_pr_number: 9,
      take_out_state: "open",
    });
    // One pull request opened in all, on this task's own take-out branch; nothing else written.
    expect(calls.filter((c) => c.op !== "listPullRequests")).toEqual([
      { op: "createPullRequest", head: "fr/aaaa-add-the-cart-take-out" },
    ]);
    await store.close();
  });
});
