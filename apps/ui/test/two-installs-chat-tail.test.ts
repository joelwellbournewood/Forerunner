// @vitest-environment node

import { describe, expect, it } from "vitest";
import type { MemoryGitHost } from "../../../packages/capabilities/src/githost/memory.ts";
import { readStatusIssueKey } from "../../../packages/runtime/src/loop/status-board-words.ts";
import { settleSessions } from "../../../packages/runtime/test/helpers.ts";
import { detectRole } from "../../../testenv/src/bench/roles.ts";
import type { DaemonClient } from "../src/api/client.ts";
import { composeTwo, type Home, type TwoHomes } from "./two-installs.ts";

/**
 * w8f-chat-tail, wave 8 (two people's Forerunners as people run them, validation rule 11): what
 * chat and the briefs tell the model about the other Forerunner of a project. Its own file
 * beside two-installs-feed-tail.test.ts (the same harness, `composeTwo`), so its composed cases
 * run in their own worker. Each later area appends its own describe block, '<key>, wave 8'.
 */

/** Polls until `ok`; after 60 s fails with what it saw last. */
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

/** Ada's project on team/shared and the second home's together with it. */
async function teamSite(two: TwoHomes) {
  const made = await two.ada.client.createProject({
    name: "Team site",
    goal: "A small site for the team",
    repos: ["team/shared"],
  });
  await two.bob.client.createProject({
    name: "Bob's site",
    goal: "The team's site",
    repos: ["team/shared"],
    switch: true,
    together: { project: made.id },
  });
  return made;
}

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
  await settleSessions(home.rt);
  const row = await home.rt.store.task.mustGet(task.id);
  const pr = (await two.pullRequests()).find((p) => p.head.ref === row.branch);
  return { task: row, pr, sessionId };
}

const memoryOf = (two: TwoHomes) => two.memory as MemoryGitHost;
const statusIssue = async (two: TwoHomes) =>
  (await memoryOf(two).listIssues(two.repo, { state: "open" })).find(
    (i) => readStatusIssueKey(i.body) !== null,
  );
const commentsOf = async (two: TwoHomes) => {
  const issue = await statusIssue(two);
  if (!issue) return [];
  return (await memoryOf(two).listIssueComments(two.repo, issue.number)).comments;
};

/**
 * w8f-chat-tail (W8g-feed2-recall-login, never cut; W8e-left-60's sibling through the model): one
 * person on two computers (two installs of the GitHub login ada, `logins: { bob: "ada" }`; `bob`
 * is her second computer). Her screens already said "your other computer" for the other install's
 * work (fixup-w8f-feed-tail), but what the model reads still named it by her login: chat's recall
 * records ('ada's Forerunner works on "X"'), the brief's announced lines ('- ada's Forerunner:
 * "X"') and the plan-only block ('- Announced on GitHub by ada's Forerunner: "X"'), so chat could
 * answer her 'ada's Forerunner works on X'. Now each says "your other computer"; the status
 * comment on GitHub keeps the login (everyone reads GitHub).
 */
describe("w8f-chat-tail, wave 8: what the model reads of your other computer's work names your other computer (W8g-feed2-recall-login)", () => {
  it("memory, ada on both homes: her first computer merged one pull request and works on another task; on her second computer chat's recall records, its answer, the next task's brief and the plan-only block say 'your other computer', never 'ada's Forerunner', after a restart too; the status comments on GitHub keep her login", async () => {
    const two = await composeTwo({ host: "memory", logins: { bob: "ada" } });
    const { ada, bob } = two;
    let release: (() => void) | null = null;
    try {
      const made = await teamSite(two);
      const FOOTER = "Add a footer in footer.html";
      const ABOUT = "Write the about page in about.md";
      // Her first computer's merged work.
      const footer = await runOneTask(ada, two, made.id, FOOTER);
      expect(footer.pr).toBeTruthy();
      await memoryOf(two)
        .asLogin("ada")
        .mergePullRequest(two.repo, footer.pr?.number ?? 0);
      // Her first computer works on the about page now (its specialist call held).
      const held = ada.holdModelCalls((req) => detectRole(req).role === "specialist");
      release = () => held.release();
      await ada.client.createTask(made.id, {
        title: ABOUT,
        outcome: "about.md says who the team is.",
        riskTier: 1,
        specialist: "coder",
      });
      const agent = await principalOf(ada.client);
      await ada.client.startSession({ agentId: agent.id, projectId: made.id });
      await held.waiting;
      await until(
        "her first computer's Working on now line on GitHub",
        async () => {
          await ada.rt.statusBoard.settled();
          return (await commentsOf(two)).some((c) =>
            c.body.includes(`Working on now\n- "${ABOUT}"`),
          );
        },
        async () => JSON.stringify((await commentsOf(two)).map((c) => c.body)),
      );
      await bob.rt.statusBoard.readBoard(await bob.rt.store.project.mustGet(made.id));

      const askChat = async () => {
        const me = await bob.client.me();
        const second = await principalOf(bob.client);
        const callsAt = bob.modelCalls.length;
        const asked = await bob.client.chat({
          humanId: me.id,
          agentId: second.id,
          projectId: made.id,
          projectTab: true,
          source: "text",
          text: "what did my other computer do?",
        });
        return {
          asked,
          told: JSON.stringify(bob.modelCalls.slice(callsAt).map((r) => r.messages)),
        };
      };
      const expectNamed = async () => {
        const { asked, told } = await askChat();
        // The records the model reads (exact text, JSON-quoted in the request).
        expect(told).toContain(`Your other computer works on \\"${ABOUT}\\" (files about.md).`);
        expect(told).toMatch(
          new RegExp(
            `Your other computer merged pull request #${String(footer.pr?.number)} \\\\"Add a footer in footer\\.html\\\\" \\(files footer\\.html\\) on \\w{3} [^.]+ \\d{2}:\\d{2}\\.`,
          ),
        );
        expect(told).toMatch(/r\d \[status line, [^\]]+\] [^\n]*\(your other computer\)/);
        expect(told).not.toContain("ada's Forerunner");
        // The answer she reads names her other computer.
        expect(asked.reply).toMatch(/Your other computer (?:works on|merged)/);
        expect(asked.reply).not.toContain("ada's Forerunner");
      };
      await expectNamed();

      // The next task's brief on her second computer.
      const callsAt = bob.modelCalls.length;
      const news = await bob.client.createTask(made.id, {
        title: "Write the news page in news.md",
        outcome: "news.md lists the news.",
        riskTier: 1,
        specialist: "coder",
      });
      const second = await principalOf(bob.client);
      const started = await bob.client.startSession({ agentId: second.id, projectId: made.id });
      await until(
        "her second computer's session to end",
        async () => (await bob.client.session(started.session?.id ?? "")).status !== "running",
        async () => (await bob.client.tasks(made.id)).map((t) => `${t.title}=${t.status}`).join(),
      );
      await settleSessions(bob.rt);
      expect(["in_review", "done"]).toContain((await bob.rt.store.task.mustGet(news.id)).status);
      const brief = JSON.stringify(
        bob.modelCalls.slice(callsAt).find((r) => detectRole(r).role === "specialist")?.messages,
      );
      expect(brief).toContain("## Announced on GitHub by another Forerunner");
      expect(brief).toContain(`- Your other computer: \\"${ABOUT}\\" (files about.md)`);
      expect(brief).not.toContain("ada's Forerunner");

      // The plan-only block of her next plan there.
      const before = bob.modelCalls.length;
      const proposal = await bob.client.proposeIntake(made.id, {
        brief: "A one-page site for the team.",
      });
      if (!proposal.pending) throw new Error(proposal.nothingNew);
      const intake = bob.modelCalls.slice(before).find((r) => detectRole(r).role === "intake");
      const text = JSON.stringify(intake?.messages ?? "");
      const block = /<<<TASKS\\n([\s\S]*?)\\nTASKS>>>/.exec(text)?.[1]?.split("\\n") ?? [];
      expect(block.filter((l) => l.startsWith("- Announced on GitHub"))).toEqual([
        `- Announced on GitHub by your other computer: \\"${ABOUT}\\" (files about.md)`,
      ]);
      expect(text).not.toContain("ada's Forerunner");

      // After a restart of her second computer, chat still says so.
      await bob.restart();
      await bob.rt.statusBoard.readBoard(await bob.rt.store.project.mustGet(made.id));
      await expectNamed();

      // GitHub keeps the login: both comments are ada's and name her agent, never "your".
      const comments = await commentsOf(two);
      expect(comments.map((c) => c.author)).toEqual(["ada", "ada"]);
      for (const c of comments) expect(c.body).not.toMatch(/your other computer/i);
    } finally {
      release?.();
      await settleSessions(ada.rt);
      await settleSessions(bob.rt);
      await two.close();
    }
  }, 300_000);
});
