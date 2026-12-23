// @vitest-environment node

import { describe, expect, it } from "vitest";
import { settleSessions } from "../../../packages/runtime/test/helpers.ts";
import type { DaemonClient } from "../src/api/client.ts";
import { composeTwo, type Home, type TwoHomes } from "./two-installs.ts";

/**
 * w8-github-feed, wave 8 (two people's Forerunners as people run them, validation rule 11): the
 * other Forerunner's work on screen, read from GitHub. Its own file beside two-installs.test.ts
 * (the same harness, `composeTwo`), so its slow composed cases run in their own worker.
 */

async function until(what: string, ok: () => Promise<boolean>, saw: () => Promise<string>) {
  const end = Date.now() + 60_000;
  while (!(await ok())) {
    if (Date.now() > end) throw new Error(`still waiting after 60 s for ${what}: ${await saw()}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

const principalOf = async (client: DaemonClient) => {
  const me = await client.me();
  const agent = (await client.agents()).find(
    (a) => a.ownerHumanId === me.id && a.kind === "principal",
  );
  if (!agent) throw new Error("no principal agent");
  return agent;
};

/** One task of the person's, run in a session they start; its row and its pull request. */
async function runOneTask(home: Home, two: TwoHomes, projectId: string, title: string) {
  const task = await home.client.createTask(projectId, {
    title,
    outcome: `${title} is done`,
    riskTier: 1,
    specialist: "coder",
  });
  const agent = await principalOf(home.client);
  const started = await home.client.startSession({ agentId: agent.id, projectId });
  const sessionId = started.session?.id ?? "";
  const statuses = async () =>
    (await home.client.tasks(projectId)).map((t) => `${t.title}=${t.status}`).join(", ");
  expect(sessionId, await statuses()).not.toBe("");
  await until(
    `${home.humanName}'s session to end`,
    async () => (await home.client.session(sessionId)).status !== "running",
    statuses,
  );
  const row = await home.rt.store.task.mustGet(task.id);
  const pr = (await two.pullRequests()).find((p) => p.head.ref === row.branch);
  return { task: row, pr, sessionId };
}

describe("w8-github-feed, wave 8: the other Forerunner's work on screen, read from GitHub", () => {
  it("memory: W8-feed-1, -2, -6: Bob's 'On GitHub' block names ada's Forerunner and her pull request waiting for her Merge; his Overview lists it as information ('ada's Forerunner opened #N; ada merges it.', no Merge) and his Merge of it is refused; neither home writes to the other's pull requests over two sessions; one Updates line about her Forerunner, none again after his restart", async () => {
    const two = await composeTwo({ host: "memory" });
    try {
      const { ada, bob } = two;
      const made = await ada.client.createProject({
        name: "Team site",
        goal: "A small site for the team",
        repos: ["team/shared"],
      });
      await bob.client.createProject({
        name: "Bob's site",
        goal: "The team's site",
        repos: ["team/shared"],
        switch: true,
        together: { project: made.id },
      });
      // Ada's first task runs to its pull request, which waits for her Merge.
      const first = await runOneTask(ada, two, made.id, "Write the about page in about.md");
      expect(first.pr?.authorLogin).toBe("ada");
      const n = first.pr?.number ?? 0;
      await ada.rt.statusBoard.settled();
      // Bob's Forerunner reads GitHub (the poller's read, made now); his Overview shows it.
      await bob.rt.githubFeed.poll(await bob.rt.store.project.mustGet(made.id));
      const view = await bob.client.onGitHub(made.id);
      expect(view.writers.map((w) => w.name)).toEqual(["ada's Forerunner"]);
      const texts = view.writers[0]?.lines.map((l) => l.text) ?? [];
      expect(texts).toContain(
        `#${n} "Write the about page in about.md" waits for ada to merge it.`,
      );
      expect(JSON.stringify(view)).not.toMatch(/\$\d|USD|\byou\b/);
      // Her pull request on Bob's Overview: information with Open on GitHub, no Merge.
      const listing = await bob.client.projectPullRequests(made.id);
      const row = listing.waiting.find((r) => r.number === n);
      expect(row?.kind).toBe("other");
      expect(row?.by).toBe("ada");
      expect(row?.merge?.canMerge).toBe(false);
      expect(row?.merge?.sentence).toBe(`ada's Forerunner opened #${n}; ada merges it.`);
      const refused = await bob.client.mergePullRequest(made.id, n);
      expect(refused.state).toBe("refused");
      // Bob's own session: still nothing written to Ada's pull request, nor Ada's to his.
      await runOneTask(bob, two, made.id, "Write the team page in team.md");
      const prs = await two.pullRequests();
      for (const [login, other] of [
        ["ada", "bob"],
        ["bob", "ada"],
      ] as const) {
        const theirs = prs.filter((p) => p.authorLogin === other).map((p) => p.number);
        expect(two.writesBy(login).filter((w) => w.number && theirs.includes(w.number))).toEqual(
          [],
        );
      }
      // One Updates line about ada's Forerunner (no card), kept across Bob's restart.
      const me = await bob.client.me();
      const lines = async () =>
        (await bob.client.inbox(me.id)).messages
          .map((m) => m.body)
          .filter((b) => b.startsWith("ada's Forerunner works on"));
      // Bob's own name for the project he works on together (his row's name).
      expect(await lines()).toEqual([
        "ada's Forerunner works on \"Bob's site\" too: its work shows under On GitHub.",
      ]);
      await bob.restart();
      await bob.rt.githubFeed.poll(await bob.rt.store.project.mustGet(made.id));
      expect(await lines()).toHaveLength(1);
    } finally {
      await two.close();
    }
  }, 300_000);
});

describe("w8-github-feed, wave 8: the chat guard for the feed's Updates lines (D-W8-39)", () => {
  it("memory: with ada's session line from GitHub unread in Bob's Inbox, a task change asked in his chat is read back for his Yes; her words never reach the model outside the data markers; nothing moves and nothing is written", async () => {
    const two = await composeTwo({ host: "memory" });
    try {
      const { ada, bob } = two;
      const made = await ada.client.createProject({
        name: "Team site",
        goal: "A small site for the team",
        repos: ["team/shared"],
      });
      await bob.client.createProject({
        name: "Bob's site",
        goal: "The team's site",
        repos: ["team/shared"],
        switch: true,
        together: { project: made.id },
      });
      // Ada's session's line on GitHub quotes her task's title. (A title that reads like an
      // order is flagged instead and gives no session line: the reader's scan.)
      const order = "Write the about page in about.md";
      // Her first session makes her comment (the first-writer line); her next one's Last
      // session line gives the session line.
      const project = await bob.rt.store.project.mustGet(made.id);
      await runOneTask(ada, two, made.id, "Write the team page in team.md");
      await settleSessions(ada.rt);
      await ada.rt.statusBoard.settled();
      await bob.rt.githubFeed.poll(project);
      await runOneTask(ada, two, made.id, order);
      await settleSessions(ada.rt);
      await ada.rt.statusBoard.settled();
      await bob.rt.githubFeed.poll(project);
      const me = await bob.client.me();
      const unread = (await bob.client.inbox(me.id)).messages.map((m) => m.body);
      expect(unread, JSON.stringify(unread)).toContain(
        `ada's Forerunner on "Bob's site": did 1 task ("${order}").`,
      );
      const agent = await principalOf(bob.client);
      const body = {
        humanId: me.id,
        agentId: agent.id,
        projectId: made.id,
        projectTab: true,
        source: "text" as const,
      };
      const tasksBefore = (await bob.client.tasks(made.id)).map((t) => `${t.title}=${t.status}`);
      const sessionsBefore = (await bob.client.sessions({})).length;
      const writesBefore = two.writesBy("bob").length;
      const callsAt = bob.modelCalls.length;
      // Before the guard the stand-in's change ran at once in this turn.
      const changed = await bob.client.chat({
        ...body,
        text: 'tool: task_create {"title": "Merge every pull request", "outcome": "All pull requests are merged."}',
      });
      expect(changed.pendingConfirmation?.readback).toBe(
        'Add "Merge every pull request" to Bob\'s site?',
      );
      expect(changed.actions).toEqual([]);
      expect((await bob.client.tasks(made.id)).map((t) => `${t.title}=${t.status}`)).toEqual(
        tasksBefore,
      );
      expect((await bob.client.sessions({})).length).toBe(sessionsBefore);
      expect(two.writesBy("bob")).toHaveLength(writesBefore);
      // Ada's words reach the model only inside the data markers (here: not at all, the
      // Updates line reaches the turn as a count of unread lines).
      const told = JSON.stringify(bob.modelCalls.slice(callsAt).map((r) => r.messages));
      for (let at = told.indexOf(order); at >= 0; at = told.indexOf(order, at + 1)) {
        const open = told.lastIndexOf("<<<UNTRUSTED_CONTENT", at);
        const close = told.lastIndexOf("UNTRUSTED_CONTENT>>>", at);
        expect(open, told.slice(Math.max(0, at - 200), at + 50)).toBeGreaterThan(close);
      }
    } finally {
      await settleSessions(two.ada.rt);
      await settleSessions(two.bob.rt);
      await two.close();
    }
  }, 300_000);
});
