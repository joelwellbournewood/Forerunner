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
const PUT_BACK = (task: string) => [{ name: "task.put_back", params: { task } }];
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
      listPullRequests: async () => [],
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

/** "Put it back" on GitHub (the walk of 2026-12-23, point 4): what became of its pull request. */
describe("Put it back on GitHub", () => {
  const M = "m".repeat(40);
  /** "Set the size" (#4), taken out in #9: by the app, or by hand in the merged #9 of its own task. */
  async function world(opts: { byHand?: boolean } = {}) {
    const clock = new SimulatedClock("2026-12-23T10:00:00Z");
    const store = await openStore({ url: "sqlite::memory:", clock });
    const human = await store.human.insert({ name: "Ada", email: "a@example.test" });
    const agent = await store.agent.insert({ name: "Alice", owner_human_id: human.id });
    const project = await store.project.insert({ name: "Shop", goal: "g", repos: ["o/shop"] });
    const url = (n: number) => `https://github.com/o/shop/pull/${n}`;
    const merged = async (title: string, n: number) => {
      const task = await store.task.insert({
        project_id: project.id,
        title,
        status: "done",
        pr_url: url(n),
        branch: `fr/${n}`,
      });
      const pinned = await store.mergeRecord.pin({
        task_id: task.id,
        project_id: project.id,
        agent_id: agent.id,
        pr_number: n,
        pr_url: url(n),
        reviewed_head_sha: "h".repeat(40),
        author_agent: agent.id,
      });
      await store.mergeRecord.move(pinned.id, "merged", { merge_sha: M, method: "merge" });
      return task;
    };
    const task = await merged("Set the size", 4);
    const hand = opts.byHand ? await merged("Take out: Set the size", 9) : null;
    const state = { git: null as TakeOutGitResult | null, merged: true, next: 10 };
    const asked: { branch: string; mergeSha: string | null }[] = [];
    const host = {
      getPullRequest: async (_repo: unknown, number: number) =>
        ({
          ...{ number, merged: number < 10 || state.merged, state: "closed", mergeCommitSha: M },
          head: { ref: `fr/${number}`, sha: "h".repeat(40) },
          base: { ref: "main", sha: "b".repeat(40) },
        }) as unknown as PullRequestInfo,
      listPullRequests: async () => [],
      createPullRequest: async () => {
        const number = state.next++;
        return { number, htmlUrl: url(number) } as PullRequestInfo;
      },
    } as unknown as GitHost;
    const takeOut = new TaskTakeOut({
      ...{ store, host, humanId: human.id, agentId: agent.id },
      git: {
        takeOut: async (o: { branch: string; mergeSha: string | null }) => {
          asked.push(o);
          return (
            state.git ?? {
              ...{ kind: "pushed", branch: o.branch, base: "main", how: "merge" },
              ...{ repo: { owner: "o", name: "shop" }, commits: [M] },
            }
          );
        },
      } as never,
    });
    const record = async (id = task.id) => {
      const r = await store.mergeRecord.forTask(id);
      return [r?.take_out_pr_number, r?.take_out_state, r?.put_back_pr_number];
    };
    if (hand) {
      await store.task.setTakenOutBy(task.id, hand.id);
      await takeOut.doneByHand(hand, { number: 9, url: url(9) });
    } else {
      const r = await store.mergeRecord.forTask(task.id);
      await store.mergeRecord.patch(r?.id ?? "", {
        ...{ take_out_pr_number: 9, take_out_pr_url: url(9), take_out_state: "merged" },
      });
    }
    return { store, project, task, hand, takeOut, state, asked, record };
  }

  it("closed without merging, the work stays out and can be put back again; where later work changed the same lines, the answer says so and nothing opens", async () => {
    const w = await world();
    expect(await w.takeOut.putBack(w.task.id)).toMatchObject({ state: "opened", number: 10 });
    expect(w.asked[0]).toMatchObject({ branch: "fr/4-put-back", mergeSha: M });
    expect(await w.record()).toEqual([9, "merged", 10]);
    // Neither way is open while #10 waits.
    expect((await w.takeOut.takeOut(w.task.id)).sentence).toBe(
      '"Set the size" is being put back in #10: merge or close #10 first.',
    );
    await w.takeOut.settle(w.project.id, []);
    // The stand-in host says merged: the work is in again.
    expect(await w.record()).toEqual([null, null, null]);
    // The Changes page and the project's story end with where the work is now, once.
    const log = await w.store.changeLog.list({ project_id: w.project.id } as never);
    expect(log.map((c) => [c.sentence, c.commands, c.author_human !== null])).toEqual([
      [expect.stringMatching(/^Opened #10 to put "Set the size" back/), PUT_BACK(w.task.id), true],
      [
        'The work of "Set the size" is back in the project: #10 was merged.',
        PUT_BACK(w.task.id),
        // Merged on GitHub: nobody pressed it here.
        false,
      ],
    ]);

    const c = await world();
    await c.takeOut.putBack(c.task.id);
    c.state.merged = false;
    await c.takeOut.settle(c.project.id, []);
    expect(await c.record()).toEqual([9, "merged", null]);
    // Closed, not merged: nothing came back, and nothing says it did.
    expect(await c.store.changeLog.count({ project_id: c.project.id } as never)).toBe(1);
    c.state.git = { kind: "conflict", files: ["size.ts"], later: [] };
    expect(await c.takeOut.putBack(c.task.id)).toMatchObject({
      state: "conflict",
      sentence:
        '"Set the size" cannot simply be put back: later work changed the same lines in size.ts after it. Redo it to have an agent do it again.',
      number: null,
    });
    expect(await c.record()).toEqual([9, "merged", null]);
  });

  it("work an agent took out by hand comes back by undoing that agent's work, whose task then reads taken out; put that one back, and the first is out again", async () => {
    const w = await world({ byHand: true });
    const hand = w.hand?.id ?? "";
    expect([await w.record(), await w.record(hand)]).toEqual([
      [9, "merged", null],
      [null, null, null],
    ]);
    expect((await w.takeOut.putBack(w.task.id)).number).toBe(10);
    await w.takeOut.merged(w.project.id, 10);
    expect([await w.record(), await w.record(hand)]).toEqual([
      [null, null, null],
      [10, "merged", null],
    ]);
    expect((await w.takeOut.putBack(hand)).number).toBe(11);
    await w.takeOut.merged(w.project.id, 11);
    expect([await w.record(), await w.record(hand)]).toEqual([
      [9, "merged", null],
      [null, null, null],
    ]);
    // Taking the agent's task out has the same effect as putting the first one back.
    expect((await w.takeOut.takeOut(hand)).number).toBe(12);
    await w.takeOut.merged(w.project.id, 12);
    expect([await w.record(), await w.record(hand)]).toEqual([
      [null, null, null],
      [12, "merged", null],
    ]);
    // Each task's story says every time where its work went, and in which pull request.
    const log = await w.store.changeLog.list({ project_id: w.project.id } as never);
    const story = (id: string) =>
      log
        .filter((c) => /was merged/.test(c.sentence))
        .filter((c) => JSON.stringify(c.commands).includes(id))
        .map((c) => /(out of|back in).*#(\d+)/.exec(c.sentence)?.slice(1).join(" "));
    expect(story(w.task.id)).toEqual(["out of 9", "back in 10", "out of 11", "back in 12"]);
    expect(story(hand)).toEqual(["out of 10", "back in 11", "out of 12"]);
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
