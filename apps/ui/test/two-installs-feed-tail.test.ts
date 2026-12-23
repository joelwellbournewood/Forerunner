// @vitest-environment node

import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, safeSegment } from "@forerunner/platform";
import type { ModelRequest } from "@forerunner/runtime/provider/types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GitHubHost } from "../../../packages/capabilities/src/githost/github.ts";
import { forerunnerMarker } from "../../../packages/capabilities/src/githost/pr-executor.ts";
import type { PullRequestInfo } from "../../../packages/capabilities/src/githost/types.ts";
import { FEED_IDLE_POLL_MS } from "../../../packages/runtime/src/daemon/github-feed.ts";
import { withoutAgentMark, writerFilter } from "../../../packages/runtime/src/loop/status-board.ts";
import {
  parseWriterComment,
  renderIssueBody,
  statusIssueMarker,
} from "../../../packages/runtime/src/loop/status-board-words.ts";
import {
  ACTIVE_WINDOW_MS,
  ANNOUNCED_BRIEF_RULE,
} from "../../../packages/runtime/src/loop/status-read.ts";
import { clockTime } from "../../../packages/runtime/src/session/credential-wait.ts";
import {
  GITHUB_WAIT_DETAIL,
  GITHUB_WAIT_LABEL,
  githubWaitLine,
  githubWaitNext,
  opensWaitingSentence,
  PR_WAITS_DETAIL,
  PR_WAITS_LABEL,
  prOpenedLine,
  prStillWaitsLine,
  prWaitsLine,
  prWaitsNext,
} from "../../../packages/runtime/src/session/github-wait.ts";
import { settleSessions } from "../../../packages/runtime/test/helpers.ts";
import { detectRole } from "../../../testenv/src/bench/roles.ts";
import type { FakeGitHost } from "../../../testenv/src/githost/fake-git-host.ts";
import { ApiError, type DaemonClient } from "../src/api/client.ts";
import { composeTwo, type Home, type TwoHomes } from "./two-installs.ts";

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

/** One session the person starts, waited for until it ends. */
async function startAndWait(home: Home, projectId: string, saw: () => Promise<string>) {
  const agent = await principalOf(home.client);
  const started = await home.client.startSession({ agentId: agent.id, projectId });
  const sessionId = started.session?.id ?? "";
  expect(sessionId, await saw()).not.toBe("");
  await until(
    `${home.humanName}'s session to end`,
    async () => (await home.client.session(sessionId)).status !== "running",
    saw,
  );
  await settleSessions(home.rt);
  return sessionId;
}

/**
 * w8f-feed-tail (W8f-left-21): a clock the test controls. The homes' clock is the system clock
 * (`SystemClock` reads Date), so the test fakes Date only (timers, sockets and the stores run as
 * before) and each call moves it on by the feed's idle interval, from where it keeps going with
 * real time. The describe's afterEach puts the real clock back. Before, the cases rewrote the
 * feed's private file to say the interval had passed.
 */
function intervalPasses(): () => Promise<void> {
  vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true });
  return async () => {
    vi.setSystemTime(Date.now() + FEED_IDLE_POLL_MS + 1000);
  };
}

/** Ada's project on team/shared and Bob's together with it. */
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

/**
 * w8-feed-tail, wave 8 (two people's Forerunners as people run them, validation rule 11): what
 * you see of the other person's Forerunner can be trusted. Its own file beside
 * two-installs-feed.test.ts (the same harness, `composeTwo`), so its composed cases run in their
 * own worker.
 */
describe("w8-feed-tail, wave 8: only people who can write to the repository count (W8d-left-2)", () => {
  it("memory: two forgers' pull requests with the project's and a task's marks (a NONE account's fork, a read-only collaborator's fork and the read-only collaborator's branch of the repository) reach neither home's rows, 'On GitHub' block, brief or plan-only read, and neither home writes to them", async () => {
    const two = await composeTwo({ host: "memory" });
    try {
      const { ada, bob } = two;
      const host = two.memory;
      if (!host) throw new Error("memory host");
      // The repository's roles as its Settings give them: ada and bob write, carol read only;
      // mallory has no role at all.
      host.setCollaboratorRole(two.repo, "ada", "write");
      host.setCollaboratorRole(two.repo, "bob", "write");
      host.setCollaboratorRole(two.repo, "carol", "read");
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
      const body = (task: string) =>
        `Write the about page in about.md.\n\n${forerunnerMarker({ project: made.id, task })}`;
      for (const login of ["mallory", "carol"]) {
        await host.asLogin(login).putFile(two.repo, {
          path: `${login}.md`,
          content: `# ${login}\n`,
          message: login,
          branch: `fr/${login}-about`,
        });
      }
      const forged = [
        await host.openForkPullRequest(two.repo, "mallory", {
          title: "Write the about page in about.md",
          body: body("t-mallory"),
          head: "fr/mallory-about",
        }),
        await host.openForkPullRequest(two.repo, "carol", {
          title: "Write the about page in about.md",
          body: body("t-carol"),
          head: "fr/carol-about",
        }),
      ];
      // The read-only collaborator's pull request from a branch of the repository itself.
      await host.asLogin("carol").putFile(two.repo, {
        path: "carol2.md",
        content: "# carol\n",
        message: "carol",
        branch: "fr/carol-team",
      });
      forged.push(
        await host.asLogin("carol").createPullRequest(two.repo, {
          title: "Write the team page in team.md",
          body: body("t-carol-2"),
          head: "fr/carol-team",
          base: "main",
        }),
      );
      expect(forged.map((p) => [p.authorAssociation, p.headRepo])).toEqual([
        ["NONE", "mallory/shared"],
        ["COLLABORATOR", "carol/shared"],
        ["COLLABORATOR", "team/shared"],
      ]);
      const numbers = forged.map((p) => p.number);
      for (const home of [ada, bob]) {
        const project = await home.rt.store.project.mustGet(made.id);
        // The Overview's rows: none of them, as 'other' or any other kind.
        const listing = await home.client.projectPullRequests(made.id);
        expect(
          listing.waiting.filter((r) => numbers.includes(r.number)),
          JSON.stringify(listing.waiting),
        ).toEqual([]);
        // The reader (the 'On GitHub' block, every brief, the plan-only block and the overlap
        // check all read this): no Waiting for Merge line of theirs.
        const read = await home.rt.statusBoard.readBoard(project);
        expect(
          (read.read?.announced ?? []).filter((l) => l.number && numbers.includes(l.number)),
        ).toEqual([]);
        await home.rt.githubFeed.poll(project);
        const view = await home.client.onGitHub(made.id);
        expect(JSON.stringify(view)).not.toMatch(/mallory|carol/);
      }
      for (const login of ["ada", "bob"])
        expect(two.writesBy(login).filter((w) => w.number && numbers.includes(w.number))).toEqual(
          [],
        );
    } finally {
      await two.close();
    }
  }, 300_000);
});

describe("w8-feed-tail, wave 8: a refused push never makes you pay twice (W8d-left-4, -10)", () => {
  it("http: Bob's access is lowered to read after the model's work: his task waits on a card whose Try again line says the fix is on GitHub and that the work already done is pushed; with write back, Try again and Start push the kept branch and open one pull request with no second specialist call and no cost of its own", async () => {
    const two = await composeTwo({ host: "http" });
    try {
      const { bob } = two;
      const host = two.http as FakeGitHost;
      const made = await teamSite(two);
      const title = "Write the about page in about.md";
      const task = await bob.client.createTask(made.id, {
        title,
        outcome: `${title} is done`,
        riskTier: 1,
        specialist: "coder",
      });
      const statuses = async () =>
        (await bob.client.tasks(made.id)).map((t) => `${t.title}=${t.status}`).join(", ");
      const specialistCalls = () =>
        bob.modelCalls.filter(
          (r) => detectRole(r).role === "specialist" && JSON.stringify(r.messages).includes(title),
        ).length;
      // Lowered while the specialist works: the clone went through, GitHub refuses the push.
      const held = bob.holdModelCalls(
        (r) => detectRole(r).role === "specialist" && JSON.stringify(r.messages).includes(title),
      );
      const agent = await principalOf(bob.client);
      const started = await bob.client.startSession({ agentId: agent.id, projectId: made.id });
      await held.waiting;
      host.removeMember("team", "bob");
      host.setCollaboratorRole("team/shared", "bob", "read");
      held.release();
      await until(
        "Bob's first session to end",
        async () => (await bob.client.session(started.session?.id ?? "")).status !== "running",
        statuses,
      );
      await settleSessions(bob.rt);
      expect((await bob.rt.store.task.mustGet(task.id)).status, await statuses()).toBe(
        "needs_human",
      );
      const firstCalls = specialistCalls();
      expect(firstCalls).toBeGreaterThan(0);
      const firstCost = (await bob.rt.store.run.list({ task_id: task.id } as never)).reduce(
        (n, r) => n + Number(r.cost_usd_micro ?? 0),
        0,
      );
      expect(firstCost).toBeGreaterThan(0);
      const me = await bob.client.me();
      const card = (await bob.client.inbox(me.id)).requests.find(
        (r) => r.taskId === task.id && r.status === "open",
      );
      // W8d-left-10: the fix is on GitHub, never "with Edit"; W8d-left-4: the work is kept.
      expect((card?.choices ?? []).map((c) => [c.label, c.explain])).toEqual([
        [
          "Try again",
          "Tries again once you can push to team/shared on GitHub; your next Start pushes the work already done, or does it again if this computer no longer has it.",
        ],
        ["Cancel task", expect.any(String)],
      ]);

      // Ada gives Bob write access back; his Try again and his next Start push the kept work.
      host.setCollaboratorRole("team/shared", "bob", "write");
      const logAt = host.requests().length;
      await bob.client.answerRequest(card?.id ?? "", {
        version: card?.version ?? 0,
        answer: "Try again",
      });
      await startAndWait(bob, made.id, statuses);
      const row = await bob.rt.store.task.mustGet(task.id);
      const after = host.requests().slice(logAt);
      expect(
        after.filter((r) => r.method === "POST" && r.path.endsWith("/git-receive-pack")),
      ).toHaveLength(1);
      expect(
        after.filter((r) => r.method === "POST" && r.path === "/repos/team/shared/pulls"),
      ).toHaveLength(1);
      const prs = (await two.pullRequests()).filter((p) => p.head.ref === row.branch);
      expect(
        prs.map((p) => p.authorLogin),
        await statuses(),
      ).toEqual(["bob"]);
      // No second specialist call; the second run costs nothing of its own.
      expect(specialistCalls()).toBe(firstCalls);
      const runs = await bob.rt.store.run.list({ task_id: task.id } as never);
      const specialistRuns = runs.filter((r) => r.specialist === "coder");
      expect(specialistRuns.reduce((n, r) => n + Number(r.cost_usd_micro ?? 0), 0)).toBe(firstCost);
    } finally {
      await settleSessions(two.ada.rt);
      await settleSessions(two.bob.rt);
      await two.close();
    }
  }, 300_000);
});

describe("w8-feed-tail, wave 8: what your Forerunner writes on GitHub follows a merge (W8d-left-13)", () => {
  it("memory: Bob's pull request is merged on GitHub with no session running and the watcher records it (merged-on-host): his status comment drops its Waiting for Merge line (one comment edit by bob), and neither home writes to the other's pull requests", async () => {
    const two = await composeTwo({ host: "memory" });
    try {
      const { bob } = two;
      const host = two.memory;
      if (!host) throw new Error("memory host");
      const made = await teamSite(two);
      const title = "Write the team page in team.md";
      await bob.client.createTask(made.id, {
        title,
        outcome: `${title} is done`,
        riskTier: 1,
        specialist: "coder",
      });
      const statuses = async () =>
        (await bob.client.tasks(made.id)).map((t) => `${t.title}=${t.status}`).join(", ");
      await startAndWait(bob, made.id, statuses);
      await bob.rt.statusBoard.settled();
      const pr = (await two.pullRequests()).find(
        (p) => p.authorLogin === "bob" && p.title === title,
      );
      expect(pr, await statuses()).toBeDefined();
      const issue = (await host.listIssues(two.repo, { state: "all" })).find((i) =>
        i.title.startsWith("Forerunner status:"),
      );
      const bobComment = async () =>
        (await host.listIssueComments(two.repo, issue?.number ?? 0)).comments.find(
          (c) => c.author === "bob",
        )?.body ?? "";
      expect(await bobComment()).toContain(`- #${pr?.number} "${title}"`);
      const edits = () => two.writesBy("bob").filter((w) => w.action === "comment.update").length;
      const before = edits();
      // Bob merges it on GitHub's page; his Forerunner's watcher sees it at its next poll (the
      // merge is recorded through merge.merged, heard by onMerged like the person's Merge).
      // (The two homes run no watcher; its merged-on-host step is done here as
      // dependent-branches.ts mergedOnHost does it: the record moves to merged, merge.merged.)
      await host.asLogin("bob").mergePullRequest(two.repo, pr?.number ?? 0);
      const row = (await bob.rt.store.task.list({ project_id: made.id } as never)).find(
        (t) => t.title === title,
      );
      const record = await bob.rt.store.mergeRecord.forTask(row?.id ?? "");
      if (!row || !record) throw new Error(`no merge record: ${await statuses()}`);
      const done = await bob.rt.store.mergeRecord.move(record.id, "merged", {
        merge_sha: null,
        method: "merge",
        sentence: "",
        last_outcome: "merged_on_host",
      });
      await bob.rt.merge.merged({ task: row, record: done, mergeSha: null, method: "merge" });
      // At once (no later timer: the body's trailing rebuild would write it 30 s on anyway).
      await bob.rt.statusBoard.settled();
      expect(await bobComment()).not.toContain("Waiting for Merge");
      expect(edits()).toBe(before + 1);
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
    } finally {
      await settleSessions(two.ada.rt);
      await settleSessions(two.bob.rt);
      await two.close();
    }
  }, 300_000);
});

describe("w8-feed-tail, wave 8: a ready task another Forerunner works on waits, in Next and the Ready line (W8d-left-9)", () => {
  it("memory: Ada's session works on 'Write the about page in about.md' (her fresh Working on now line); Bob's same ready task reads '\"Write the about page in about.md\" waits while ada's Forerunner works on it.' in his Overview's Next and 'Ready: 1 task waits while ada's Forerunner works on it' in his header, from his board's last read; neither home writes to the other's work", async () => {
    const two = await composeTwo({ host: "memory" });
    const { ada, bob } = two;
    let release: (() => void) | null = null;
    try {
      const made = await teamSite(two);
      const title = "Write the about page in about.md";
      await ada.client.createTask(made.id, {
        title,
        outcome: `${title} is done`,
        riskTier: 1,
        specialist: "coder",
      });
      const held = ada.holdModelCalls(
        (r) => detectRole(r).role === "specialist" && JSON.stringify(r.messages).includes(title),
      );
      release = () => held.release();
      const agent = await principalOf(ada.client);
      await ada.client.startSession({ agentId: agent.id, projectId: made.id });
      // Her claim is announced on GitHub before any work; the specialist waits here.
      await held.waiting;
      await ada.rt.statusBoard.settled();
      await bob.client.createTask(made.id, {
        title,
        outcome: `${title} is done`,
        riskTier: 1,
        specialist: "coder",
      });
      const bobProject = await bob.rt.store.project.mustGet(made.id);
      const read = await bob.rt.statusBoard.readBoard(bobProject);
      expect(
        (read.read?.announced ?? []).map((l) => [l.login, l.kind, l.title, l.files]),
      ).toContainEqual(["ada", "working", title, ["about.md"]]);
      const writesBefore = two.writesBy("bob").length;
      // Through the UI's client, as the Overview reads them.
      const summary = await bob.client.projectSummary(made.id);
      expect(summary.next).toEqual([`"${title}" waits while ada's Forerunner works on it.`]);
      const card = await bob.client.project(made.id);
      expect(card.statusLine?.text).toBe("Ready: 1 task waits while ada's Forerunner works on it");
      expect(card.statusLine?.action ?? null).toBeNull();
      // Reading them writes nothing and asks GitHub nothing new.
      expect(two.writesBy("bob").length).toBe(writesBefore);
    } finally {
      release?.();
      await settleSessions(ada.rt);
      await settleSessions(bob.rt);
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
      await two.close();
    }
  }, 300_000);
});

describe("w8-feed-tail, wave 8: a pull request that waits for Merge holds no files, two homes (W8d-left-6a)", () => {
  it("memory: Ada's pull request on index.html waits for her Merge; Bob's task on index.html runs with the heads-up in his session log, his brief says the waiting line holds no files (exact text), and his plan-only block says the same, with his plan keeping its tasks", async () => {
    const two = await composeTwo({ host: "memory" });
    const { ada, bob } = two;
    try {
      const made = await teamSite(two);
      const adaTitle = "Write the about page in index.html";
      await ada.client.createTask(made.id, {
        title: adaTitle,
        outcome: `${adaTitle} is done`,
        riskTier: 1,
        specialist: "coder",
      });
      await startAndWait(ada, made.id, async () => "ada's session");
      await ada.rt.statusBoard.settled();
      const adaPr = (await two.pullRequests()).find(
        (p) => p.authorLogin === "ada" && p.title === adaTitle,
      );
      expect(adaPr).toBeDefined();
      const bobTitle = "Write the contact section in index.html";
      await bob.client.createTask(made.id, {
        title: bobTitle,
        outcome: `${bobTitle} is done`,
        riskTier: 1,
        specialist: "coder",
      });
      const callsAt = bob.modelCalls.length;
      const statuses = async () =>
        (await bob.client.tasks(made.id)).map((t) => `${t.title}=${t.status}`).join(", ");
      const sessionId = await startAndWait(bob, made.id, statuses);
      // His task ran beside Ada's waiting pull request.
      const row = (await bob.client.tasks(made.id)).find((t) => t.title === bobTitle);
      expect(["in_review", "done"], await statuses()).toContain(row?.status);
      const lines = (await bob.client.sessionEvents(sessionId))
        .filter((e) => e.audience === "person")
        .map((e) => e.text);
      expect(lines).toContain(
        `Heads-up: "${bobTitle}" shares index.html with ada's Forerunner's pull request #${adaPr?.number}, which waits for Merge; it goes on.`,
      );
      // His brief, as the specialist received it (exact text, inside the data markers).
      const brief = JSON.stringify(
        bob.modelCalls.slice(callsAt).find((r) => detectRole(r).role === "specialist")?.messages,
      );
      const q = (text: string) => JSON.stringify(text).slice(1, -1);
      expect(brief).toContain(q(ANNOUNCED_BRIEF_RULE));
      expect(brief).toContain(
        q(`- ada's Forerunner: "${adaTitle}" (files index.html; waits for Merge; holds no files)`),
      );
      expect(brief).not.toContain("leave it to them");
      // His plan-only block says the same, and his plan keeps its tasks.
      const before = bob.modelCalls.length;
      const proposal = await bob.client.proposeIntake(made.id, {
        brief: "A one-page site for the team.",
      });
      // w8f-journey (W8e-left-42): the answer is a union now (a plan, or nothing new to plan).
      if (!proposal.pending) throw new Error(proposal.nothingNew);
      const intake = bob.modelCalls.slice(before).find((r) => detectRole(r).role === "intake");
      const text = JSON.stringify(intake?.messages ?? "");
      const block = /<<<TASKS\\n([\s\S]*?)\\nTASKS>>>/.exec(text)?.[1]?.split("\\n") ?? [];
      expect(block.filter((l) => l.includes("Announced on GitHub"))).toEqual([
        q(
          `- Announced on GitHub by ada's Forerunner: "${adaTitle}" (files index.html; waits for Merge; holds no files)`,
        ),
      ]);
      // The stand-in leaves out only a task of a title the block names (as a model told "Plan
      // only work that is not already in the project"), so its plan keeps its work on
      // index.html beside Ada's waiting pull request; the real model reads the words (live check).
      const me = await bob.client.me();
      const card = (await bob.client.inbox(me.id)).requests.find(
        (r) => r.id === proposal.requestId,
      );
      expect(proposal.summary.tasks).toBeGreaterThan(0);
      expect(JSON.stringify(card)).toMatch(/index\.html/);
      // Neither home wrote to the other's work.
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
    } finally {
      await settleSessions(ada.rt);
      await settleSessions(bob.rt);
      await two.close();
    }
  }, 300_000);
});

describe("w8-feed-tail, wave 8: a paused task's handoff reaches the other person's next brief (W8d-left-5)", () => {
  /** Ada's guide pauses at its budget (the stand-in writes one part per call until the wrap-up). */
  async function adaPauses(two: TwoHomes, projectId: string, pushUnfinished: boolean) {
    const { ada } = two;
    const turned = await ada.client.executeCommands({
      commands: [
        {
          name: "settings.set",
          params: { key: "push_unfinished_work", value: pushUnfinished, project: projectId },
        },
      ],
      source: "ui",
    });
    expect(turned.status).toBe("done");
    const title = "Write the guide for members";
    const task = await ada.client.createTask(projectId, {
      title,
      outcome: "members.md explains the club to members",
      acceptanceCriteria: ["members.md exists"],
      priority: "medium",
      status: "ready",
      dependsOn: [],
      budgetUsdMicro: 50_000,
      specialist: "coder",
      riskTier: 1,
    });
    const statuses = async () =>
      (await ada.client.tasks(projectId)).map((t) => `${t.title}=${t.status}`).join(", ");
    await startAndWait(ada, projectId, statuses);
    await ada.rt.statusBoard.settled();
    const view = (await ada.client.tasks(projectId)).find((t) => t.id === task.id);
    expect(view?.display?.label, await statuses()).toMatch(/^Paused/);
    return { title, task };
  }
  /** Bob's next session: one task of his own; his specialist's brief as it received it. */
  async function bobsBrief(two: TwoHomes, projectId: string) {
    const { bob } = two;
    await bob.client.createTask(projectId, {
      title: "Write the news page in news.md",
      outcome: "news.md lists the club's news",
      riskTier: 1,
      specialist: "coder",
    });
    const callsAt = bob.modelCalls.length;
    const statuses = async () =>
      (await bob.client.tasks(projectId)).map((t) => `${t.title}=${t.status}`).join(", ");
    await startAndWait(bob, projectId, statuses);
    const brief = JSON.stringify(
      bob.modelCalls.slice(callsAt).find((r) => detectRole(r).role === "specialist")?.messages,
    );
    return { brief, statuses };
  }

  it("memory: Ada's task pauses at its budget ('Push unfinished work to GitHub' on, then off); Bob's next brief quotes her paused line and its handoff (done and left) inside the data markers, exact text; his session leaves her paused task alone and neither home writes to the other's work", async () => {
    for (const pushUnfinished of [true, false]) {
      const two = await composeTwo({
        host: "memory",
        bench: { ada: { FORERUNNER_BENCH_LONG: "Write the guide for members" } },
      });
      const { ada, bob } = two;
      try {
        const made = await teamSite(two);
        const { title } = await adaPauses(two, made.id, pushUnfinished);
        const { brief, statuses } = await bobsBrief(two, made.id);
        const q = (text: string) => JSON.stringify(text).slice(1, -1);
        const start = brief.indexOf("<<<UNTRUSTED_CONTENT");
        const end = brief.indexOf("UNTRUSTED_CONTENT>>>");
        const inside = brief.slice(start, end);
        expect(start, brief.slice(0, 400)).toBeGreaterThanOrEqual(0);
        const paused = `- ada's Forerunner: ${JSON.stringify(title)} (no files named; paused)`;
        // Her handoff, quoted as data. Her status comment's Paused line carries it whatever the
        // setting (pausedLineText); with the setting on, her work-in-progress commit's notes,
        // read at Bob's session start (`readBoard(project, { wip: true })`), say the same here.
        // The stand-in writes one part a call until the wrap-up. At $0.05 that is 6 parts: with
        // its first look they cost $0.0253, and another step at its worst case could take the run
        // past its line at $0.0353. (A longer brief for the coder makes each call dearer.)
        const handoff =
          '; done: "members.md has 6 parts."; left: ["write the rest of members.md","check members.md against the criteria"]';
        expect(inside, `push unfinished work ${pushUnfinished}`).toContain(
          q(`${paused}${handoff}\n`),
        );
        // His session did his own task and left hers alone.
        const tasks = await bob.client.tasks(made.id);
        expect(
          tasks.map((t) => t.title),
          await statuses(),
        ).not.toContain(title);
        expect(["in_review", "done"], await statuses()).toContain(
          tasks.find((t) => t.title === "Write the news page in news.md")?.status,
        );
        // Neither home wrote to the other's work.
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
      } finally {
        await settleSessions(ada.rt);
        await settleSessions(bob.rt);
        await two.close();
      }
    }
  }, 600_000);
});

describe("w8-feed-tail, wave 8: merged pull requests are dated by when they merged, two homes (W8d-left-6c)", () => {
  it("memory: Ada's merged pull request is named once in Bob's next brief; edited on GitHub after his session (its updated time moves, its merge time stays), it is named in no later brief of his, after a compose twice too, and his mark is the merge time", async () => {
    const two = await composeTwo({ host: "memory" });
    const { ada, bob } = two;
    try {
      const host = two.memory;
      if (!host) throw new Error("memory host");
      const made = await teamSite(two);
      const adaTitle = "Build the page in index.html";
      await ada.client.createTask(made.id, {
        title: adaTitle,
        outcome: `${adaTitle} is done`,
        riskTier: 1,
        specialist: "coder",
      });
      await startAndWait(ada, made.id, async () => "ada's session");
      const adaPr = (await two.pullRequests()).find(
        (p) => p.authorLogin === "ada" && p.title === adaTitle,
      );
      if (!adaPr) throw new Error("no pull request of ada's");
      await host.asLogin("ada").mergePullRequest(two.repo, adaPr.number);
      const mergedAt = (await host.getPullRequest(two.repo, adaPr.number)).mergedAt;
      expect(mergedAt).toBeTruthy();
      const briefOf = async (title: string) => {
        await bob.client.createTask(made.id, {
          title,
          outcome: `${title} is done`,
          riskTier: 1,
          specialist: "coder",
        });
        const callsAt = bob.modelCalls.length;
        await startAndWait(bob, made.id, async () => "bob's session");
        return JSON.stringify(
          bob.modelCalls.slice(callsAt).find((r) => detectRole(r).role === "specialist")?.messages,
        );
      };
      const merged = `\\"${adaTitle}\\" (files index.html)`;
      const first = await briefOf("Write the team page in team.md");
      expect(first).toContain("## Merged on GitHub since your last session");
      expect(first).toContain(merged);
      // On GitHub her merged pull request is edited after Bob's session: updated, not merged again.
      await new Promise((r) => setTimeout(r, 1100));
      await host.asLogin("ada").updatePullRequest(two.repo, adaPr.number, {
        body: `${adaPr.body}\n\nThanks, all merged.`,
      });
      const edited = await host.getPullRequest(two.repo, adaPr.number);
      expect(Date.parse(edited.updatedAt ?? "")).toBeGreaterThan(Date.parse(mergedAt ?? ""));
      expect(edited.mergedAt).toBe(mergedAt);
      const second = await briefOf("Write the news page in news.md");
      expect(second).not.toContain(merged);
      await bob.restart();
      const third = await briefOf("Write the events page in events.md");
      expect(third).not.toContain(merged);
      expect(bob.rt.statusBoard.read(made.id).mergedMark).toBe(mergedAt);
    } finally {
      await settleSessions(ada.rt);
      await settleSessions(bob.rt);
      await two.close();
    }
  }, 300_000);
});

/**
 * w8f-feed-nc, wave 8 (W8f, appended): what the other person's Forerunner does reaches you as it
 * is and never costs you twice.
 */

/**
 * fixup-w8f-feed-nc (blocking 1): a task a Start left because it waits for the other's pull
 * request is said with Next's sentence wherever the session's result is read: the Overview's Last
 * result (`projectSummary.lastSession.summary`), the Session page's summary (`session().summary`)
 * and the Inbox Update of the session (GET /inbox messages); none says the other works on it.
 */
async function expectSaidOnce(home: Home, projectId: string, sessionId: string, said: string) {
  const last = (await home.client.projectSummary(projectId)).lastSession?.summary ?? "";
  expect(
    last.split("\n").filter((l) => l.startsWith(said)),
    last,
  ).toHaveLength(1);
  expect(last).not.toContain("works on it");
  const page = (await home.client.session(sessionId)).summary ?? "";
  expect(
    page.split("\n").filter((l) => l.startsWith(said)),
    page,
  ).toHaveLength(1);
  expect(page).not.toContain("works on it");
  const me = await home.client.me();
  const updates = (await home.client.inbox(me.id)).messages
    .filter((m) => m.projectId === projectId)
    .map((m) => m.body);
  expect(
    updates.filter((b) => b.includes(said)),
    updates.join(" | "),
  ).toHaveLength(1);
  expect(updates.join(" | ")).not.toContain("works on it");
}
describe("w8f-feed-nc, wave 8: a kept push is brought up to date and never paid again (W8e-left-4)", () => {
  const title = "Write the about page in about.md";

  /**
   * Bob's critic sends his task back once; while the rework's first model call is held, a
   * commit reaches main (the rework is rebased onto it, so its push replaces the open pull
   * request's branch) and Bob's access is lowered to read: the rework's push is refused and its
   * work kept. Returns what the case reads afterwards.
   */
  async function refusedRework(two: TwoHomes) {
    const { bob } = two;
    const host = two.http as FakeGitHost;
    const made = await teamSite(two);
    const task = await bob.client.createTask(made.id, {
      title,
      outcome: `${title} is done`,
      riskTier: 1,
      specialist: "coder",
    });
    const statuses = async () =>
      (await bob.client.tasks(made.id)).map((t) => `${t.title}=${t.status}`).join(", ");
    const isSpecialist = (r: ModelRequest) =>
      detectRole(r).role === "specialist" && JSON.stringify(r.messages).includes(title);
    const specialistCalls = () => bob.modelCalls.filter(isSpecialist).length;
    let reviewed = false;
    const held = bob.holdModelCalls((r) => {
      if (detectRole(r).role === "critic") reviewed = true;
      return reviewed && isSpecialist(r);
    });
    const agent = await principalOf(bob.client);
    const started = await bob.client.startSession({ agentId: agent.id, projectId: made.id });
    await held.waiting;
    const firstPr = (await two.pullRequests()).filter((p) => p.authorLogin === "bob");
    expect(firstPr.map((p) => p.title)).toEqual([title]);
    await host.seedCommit(two.repo, { "NEWS.md": "# News\n" }, "The news page", "main");
    host.removeMember("team", "bob");
    host.setCollaboratorRole("team/shared", "bob", "read");
    held.release();
    await until(
      "Bob's first session to end",
      async () => (await bob.client.session(started.session?.id ?? "")).status !== "running",
      statuses,
    );
    await settleSessions(bob.rt);
    expect((await bob.rt.store.task.mustGet(task.id)).status, await statuses()).toBe("needs_human");
    const callsBefore = specialistCalls();
    expect(callsBefore).toBeGreaterThan(1);
    const coderSpend = async () =>
      (await bob.client.costs({ projectId: made.id })).bySpecialist.find((b) => b.key === "coder")
        ?.cost.usdMicro ?? 0;
    const spentBefore = await coderSpend();
    expect(spentBefore).toBeGreaterThan(0);
    const me = await bob.client.me();
    const card = (await bob.client.inbox(me.id)).requests.find(
      (r) => r.taskId === task.id && r.status === "open",
    );
    expect((card?.choices ?? []).map((c) => c.label)).toEqual(["Try again", "Cancel task"]);
    /** Write back, Try again on the card, and the next Start (waited for until it ends). */
    const tryAgain = async () => {
      host.setCollaboratorRole("team/shared", "bob", "write");
      const logAt = host.requests().length;
      await bob.client.answerRequest(card?.id ?? "", {
        version: card?.version ?? 0,
        answer: "Try again",
      });
      await startAndWait(bob, made.id, statuses);
      return host.requests().slice(logAt);
    };
    return {
      host,
      task,
      me,
      statuses,
      specialistCalls,
      callsBefore,
      coderSpend,
      spentBefore,
      firstPr,
      tryAgain,
    };
  }

  it("http: Bob's critic sends his task back; while the rework runs, work reaches main and Bob's access is lowered, so the rework's push is refused; main moves again; with write back, Try again and Start bring the kept rework up to date and push it (one push, no new pull request, no specialist call after the refusal, the coder's spend in GET /costs unchanged)", async () => {
    const two = await composeTwo({
      host: "http",
      bench: {
        bob: { FORERUNNER_BENCH_CRITIC_REJECT: title, FORERUNNER_BENCH_CRITIC_REJECT_TIMES: "1" },
      },
    });
    try {
      const { bob } = two;
      const r = await refusedRework(two);
      // Main moves again before the access comes back.
      await r.host.seedCommit(two.repo, { "EVENTS.md": "# Events\n" }, "The events page", "main");
      const after = await r.tryAgain();
      expect(
        after.filter((q) => q.method === "POST" && q.path.endsWith("/git-receive-pack")),
        await r.statuses(),
      ).toHaveLength(1);
      expect(
        after.filter((q) => q.method === "POST" && q.path === "/repos/team/shared/pulls"),
      ).toEqual([]);
      const prs = (await two.pullRequests()).filter((p) => p.authorLogin === "bob");
      expect(prs.map((p) => [p.number, p.title, p.state])).toEqual([
        [r.firstPr[0]?.number, title, "open"],
      ]);
      // Its branch holds both commits that reached main and the rework: up to date with main.
      const row = await bob.rt.store.task.mustGet(r.task.id);
      const reader = new GitHubHost({
        token: r.host.createToken({ owner: "ada", kind: "classic", scopes: ["repo"] }).token,
        baseUrl: r.host.baseUrl,
      });
      for (const path of ["NEWS.md", "EVENTS.md", "about.md"])
        expect(
          await reader.getFile(two.repo, path, row.branch ?? ""),
          `${path} on ${row.branch}`,
        ).not.toBeNull();
      // No specialist call after the refusal; the coder's spend is what the two runs cost.
      expect(r.specialistCalls()).toBe(r.callsBefore);
      expect(await r.coderSpend()).toBe(r.spentBefore);
      expect(row.status, await r.statuses()).not.toBe("needs_human");
    } finally {
      await settleSessions(two.ada.rt);
      await settleSessions(two.bob.rt);
      await two.close();
    }
  }, 300_000);

  it("http: when what reached main since conflicts with the kept rework, Try again and Start file the conflict card (no specialist call, the coder's spend unchanged), never a run that pays again", async () => {
    const two = await composeTwo({
      host: "http",
      bench: {
        bob: { FORERUNNER_BENCH_CRITIC_REJECT: title, FORERUNNER_BENCH_CRITIC_REJECT_TIMES: "1" },
      },
    });
    try {
      const { bob } = two;
      const r = await refusedRework(two);
      await r.host.seedCommit(
        two.repo,
        { "about.md": "# About\n\nWritten on main by someone else.\n" },
        "Another about page",
        "main",
      );
      await r.tryAgain();
      expect(r.specialistCalls()).toBe(r.callsBefore);
      expect(await r.coderSpend()).toBe(r.spentBefore);
      expect((await bob.rt.store.task.mustGet(r.task.id)).status, await r.statuses()).toBe(
        "needs_human",
      );
      const open = (await bob.client.inbox(r.me.id)).requests.filter(
        (q) => q.taskId === r.task.id && q.status === "open",
      );
      expect(open.map((q) => q.title)).toEqual([`"${title}" conflicts with main`]);
      expect((open[0]?.choices ?? []).map((c) => c.label)).toEqual(
        expect.arrayContaining(["I resolved it"]),
      );
    } finally {
      await settleSessions(two.ada.rt);
      await settleSessions(two.bob.rt);
      await two.close();
    }
  }, 300_000);
});

describe("w8f-feed-nc, wave 8: the same work waiting for the other's Merge is not done twice (W8e-left-6)", () => {
  it("memory: Bob's pull request for 'Write the about page in about.md' waits for his Merge; Ada's same task (same title, same file) is left before its claim: no specialist call on her home, one pull request for the work, one session-log line, and her Next and Ready line say it waits for bob's pull request; neither home writes to the other's work", async () => {
    const two = await composeTwo({ host: "memory" });
    const { ada, bob } = two;
    try {
      const made = await teamSite(two);
      const title = "Write the about page in about.md";
      for (const home of [bob, ada])
        await home.client.createTask(made.id, {
          title,
          outcome: `${title} is done`,
          riskTier: 1,
          specialist: "coder",
        });
      await startAndWait(bob, made.id, async () => "bob's session");
      await bob.rt.statusBoard.settled();
      const bobPr = (await two.pullRequests()).find(
        (p) => p.authorLogin === "bob" && p.title === title,
      );
      if (!bobPr) throw new Error("no pull request of bob's");
      const statuses = async () =>
        (await ada.client.tasks(made.id)).map((t) => `${t.title}=${t.status}`).join(", ");
      const adaCalls = () =>
        ada.modelCalls.filter(
          (r) => detectRole(r).role === "specialist" && JSON.stringify(r.messages).includes(title),
        ).length;
      const sessionId = await startAndWait(ada, made.id, statuses);
      expect(adaCalls(), await statuses()).toBe(0);
      expect((await ada.client.tasks(made.id)).find((t) => t.title === title)?.status).toBe(
        "ready",
      );
      const prs = (await two.pullRequests()).filter((p) => p.title === title);
      expect(prs.map((p) => [p.authorLogin, p.number])).toEqual([["bob", bobPr.number]]);
      const said = `"${title}" waits for bob's pull request #${bobPr.number}, which does the same work.`;
      const lines = (await ada.client.sessionEvents(sessionId))
        .filter((e) => e.audience === "person")
        .map((e) => e.text);
      expect(lines.filter((l) => l === said)).toHaveLength(1);
      // Through the UI's client, as her Overview reads them.
      expect((await ada.client.projectSummary(made.id)).next).toEqual([said]);
      expect((await ada.client.project(made.id)).statusLine?.text).toBe(
        `Ready: 1 task waits for bob's pull request #${bobPr.number}`,
      );
      // fixup-w8f-feed-nc (blocking 1): her Last result, the Session page's summary and the
      // Inbox Update say the same sentence, never that bob's Forerunner works on it.
      await expectSaidOnce(ada, made.id, sessionId, said);
      for (const [login, other] of [
        ["ada", "bob"],
        ["bob", "ada"],
      ] as const) {
        const theirs = (await two.pullRequests())
          .filter((p) => p.authorLogin === other)
          .map((p) => p.number);
        expect(two.writesBy(login).filter((w) => w.number && theirs.includes(w.number))).toEqual(
          [],
        );
      }
    } finally {
      await settleSessions(ada.rt);
      await settleSessions(bob.rt);
      await two.close();
    }
  }, 300_000);

  it("memory: a task that only shares the file with the waiting pull request (another title) still goes on with the heads-up (D-W8-38)", async () => {
    const two = await composeTwo({ host: "memory" });
    const { ada, bob } = two;
    try {
      const made = await teamSite(two);
      const bobTitle = "Write the about page in about.md";
      const adaTitle = "Add the team list to about.md";
      await bob.client.createTask(made.id, {
        title: bobTitle,
        outcome: `${bobTitle} is done`,
        riskTier: 1,
        specialist: "coder",
      });
      await startAndWait(bob, made.id, async () => "bob's session");
      await bob.rt.statusBoard.settled();
      await ada.client.createTask(made.id, {
        title: adaTitle,
        outcome: `${adaTitle} is done`,
        riskTier: 1,
        specialist: "coder",
      });
      const sessionId = await startAndWait(ada, made.id, async () => "ada's session");
      const row = (await ada.client.tasks(made.id)).find((t) => t.title === adaTitle);
      expect(["in_review", "done"]).toContain(row?.status);
      const lines = (await ada.client.sessionEvents(sessionId))
        .filter((e) => e.audience === "person")
        .map((e) => e.text);
      expect(lines.some((l) => l.startsWith(`Heads-up: "${adaTitle}" shares about.md`))).toBe(true);
    } finally {
      await settleSessions(ada.rt);
      await settleSessions(bob.rt);
      await two.close();
    }
  }, 300_000);
});

describe("w8f-feed-nc, wave 8: a task that needs the other's unmerged files waits instead of paying for tries (W8e-left-43)", () => {
  it("memory: Ada's pull request adds index.html and waits for her Merge; Bob's task on script.js for index.html fails its one try (index.html is not in his folder) and then waits: one specialist run, Next and the Ready line say it waits for ada's pull request to be merged, kept across a restart; after her merge his next read makes it ready again", async () => {
    const two = await composeTwo({ host: "memory" });
    const { ada, bob } = two;
    try {
      const host = two.memory;
      if (!host) throw new Error("memory host");
      const made = await teamSite(two);
      const adaTitle = "Build the page in index.html";
      await ada.client.createTask(made.id, {
        title: adaTitle,
        outcome: `${adaTitle} is done`,
        riskTier: 1,
        specialist: "coder",
      });
      await startAndWait(ada, made.id, async () => "ada's session");
      await ada.rt.statusBoard.settled();
      const adaPr = (await two.pullRequests()).find(
        (p) => p.authorLogin === "ada" && p.title === adaTitle,
      );
      if (!adaPr) throw new Error("no pull request of ada's");
      const title = "Show a random quote on every load in script.js";
      const task = await bob.client.createTask(made.id, {
        title,
        outcome: "index.html loads script.js, which shows a random quote on every load",
        riskTier: 1,
        specialist: "coder",
      });
      const statuses = async () =>
        (await bob.client.tasks(made.id)).map((t) => `${t.title}=${t.status}`).join(", ");
      const sessionId = await startAndWait(bob, made.id, statuses);
      const runs = (await bob.rt.store.run.list({ task_id: task.id } as never)).filter(
        (r) => r.specialist === "coder",
      );
      expect(runs.length, await statuses()).toBe(1);
      const said = `"${title}" waits for ada's pull request #${adaPr.number} to be merged.`;
      const lines = (await bob.client.sessionEvents(sessionId))
        .filter((e) => e.audience === "person")
        .map((e) => e.text);
      expect(lines.filter((l) => l === said)).toHaveLength(1);
      expect((await bob.client.tasks(made.id)).find((t) => t.id === task.id)?.status).toBe("ready");
      expect((await bob.client.projectSummary(made.id)).next).toEqual([said]);
      expect((await bob.client.project(made.id)).statusLine?.text).toBe(
        `Ready: 1 task waits for ada's pull request #${adaPr.number}`,
      );
      // fixup-w8f-feed-nc (blocking 1): his Last result, the Session page's summary and the
      // Inbox Update say the same sentence, never that ada's Forerunner works on it.
      await expectSaidOnce(bob, made.id, sessionId, said);
      // Kept across a restart (the reason holds the files); a Start pays for no other try.
      await bob.restart();
      await bob.rt.statusBoard.readBoard(await bob.rt.store.project.mustGet(made.id));
      expect((await bob.client.projectSummary(made.id)).next).toEqual([said]);
      // w8f-start-money (W8e-left-94): the one start check leaves the held task out of what a
      // Start can run, so the second Start is refused before any session, in the same sentence
      // (before: a session started, ran nothing for it and said why in its log).
      const sessionsBefore = (await bob.client.sessions({ projectId: made.id })).length;
      const refused = await bob.client
        .startSession({ agentId: (await principalOf(bob.client)).id, projectId: made.id })
        .then(
          () => null,
          (e: unknown) => e,
        );
      expect(refused, await statuses()).toBeInstanceOf(ApiError);
      expect((refused as ApiError).message).toBe(said);
      expect((await bob.client.sessions({ projectId: made.id })).length).toBe(sessionsBefore);
      const after = (await bob.rt.store.run.list({ task_id: task.id } as never)).filter(
        (r) => r.specialist === "coder",
      );
      expect(after.length, await statuses()).toBe(1);
      // Ada merges it on GitHub; Bob's next read sees the merge, and his task is ready again.
      await host.asLogin("ada").mergePullRequest(two.repo, adaPr.number);
      await bob.rt.statusBoard.readBoard(await bob.rt.store.project.mustGet(made.id));
      expect((await bob.client.projectSummary(made.id)).next).toEqual([`"${title}": Ready`]);
    } finally {
      await settleSessions(ada.rt);
      await settleSessions(bob.rt);
      await two.close();
    }
  }, 300_000);
});

describe("w8f-feed-nc, wave 8: once her work waits for Merge, Bob's Next no longer says she works on it (W8e-left-7)", () => {
  it("memory: while Ada's session works on 'Add the contact page in contact.md' Bob's Next says it waits while she works on it; after her pull request opens (her Working on now line becomes Waiting for Merge) and Bob's next read, his Next and Ready line name her pull request instead, and never say she works on it", async () => {
    const two = await composeTwo({ host: "memory" });
    const { ada, bob } = two;
    let release: (() => void) | null = null;
    try {
      const made = await teamSite(two);
      const title = "Add the contact page in contact.md";
      for (const home of [ada, bob])
        await home.client.createTask(made.id, {
          title,
          outcome: `${title} is done`,
          riskTier: 1,
          specialist: "coder",
        });
      const held = ada.holdModelCalls(
        (r) => detectRole(r).role === "specialist" && JSON.stringify(r.messages).includes(title),
      );
      release = () => held.release();
      const agent = await principalOf(ada.client);
      const started = await ada.client.startSession({ agentId: agent.id, projectId: made.id });
      await held.waiting;
      await ada.rt.statusBoard.settled();
      const project = await bob.rt.store.project.mustGet(made.id);
      await bob.rt.statusBoard.readBoard(project);
      expect((await bob.client.projectSummary(made.id)).next).toEqual([
        `"${title}" waits while ada's Forerunner works on it.`,
      ]);
      held.release();
      await until(
        "Ada's session to end",
        async () => (await ada.client.session(started.session?.id ?? "")).status !== "running",
        async () => "ada's session",
      );
      await settleSessions(ada.rt);
      await ada.rt.statusBoard.settled();
      const pr = (await two.pullRequests()).find(
        (p) => p.authorLogin === "ada" && p.title === title,
      );
      if (!pr) throw new Error("no pull request of ada's");
      await bob.rt.statusBoard.readBoard(project);
      const next = (await bob.client.projectSummary(made.id)).next;
      expect(next).toEqual([
        `"${title}" waits for ada's pull request #${pr.number}, which does the same work.`,
      ]);
      expect((next ?? []).join(" ")).not.toContain("works on it");
      const line = (await bob.client.project(made.id)).statusLine?.text ?? "";
      expect(line).toBe(`Ready: 1 task waits for ada's pull request #${pr.number}`);
    } finally {
      release?.();
      await settleSessions(ada.rt);
      await settleSessions(bob.rt);
      await two.close();
    }
  }, 300_000);
});

/**
 * fixup-w8f-feed-nc (blocking 2): only files the failed try is missing hold a task for the other's
 * pull request (D-W8-38: a task that only shares files goes on). A file the task changed itself,
 * or one already on the base branch, never makes it wait, even after a send-back that names it.
 */
describe("w8f-feed-nc, wave 8 (fixup): a task that only shares files with the other's waiting pull request is never held by it, even after a send-back (W8e-left-43)", () => {
  it("memory: Bob's pull request for about.md waits for his Merge; Ada's 'Add the team list to about.md' goes on with the heads-up, changes about.md itself, is sent back once by her critic, and its rework runs: no wait line, no 'Needs ...' reason, two specialist runs", async () => {
    const adaTitle = "Add the team list to about.md";
    const two = await composeTwo({
      host: "memory",
      bench: {
        ada: {
          FORERUNNER_BENCH_CRITIC_REJECT: adaTitle,
          FORERUNNER_BENCH_CRITIC_REJECT_TIMES: "1",
        },
      },
    });
    const { ada, bob } = two;
    try {
      const made = await teamSite(two);
      const bobTitle = "Write the about page in about.md";
      await bob.client.createTask(made.id, {
        title: bobTitle,
        outcome: `${bobTitle} is done`,
        riskTier: 1,
        specialist: "coder",
      });
      await startAndWait(bob, made.id, async () => "bob's session");
      await bob.rt.statusBoard.settled();
      const bobPr = (await two.pullRequests()).find(
        (p) => p.authorLogin === "bob" && p.title === bobTitle,
      );
      if (!bobPr) throw new Error("no pull request of bob's");
      const task = await ada.client.createTask(made.id, {
        title: adaTitle,
        outcome: `${adaTitle} is done`,
        riskTier: 1,
        specialist: "coder",
      });
      const statuses = async () =>
        (await ada.client.tasks(made.id)).map((t) => `${t.title}=${t.status}`).join(", ");
      const sessionId = await startAndWait(ada, made.id, statuses);
      const lines = (await ada.client.sessionEvents(sessionId))
        .filter((e) => e.audience === "person")
        .map((e) => e.text);
      expect(
        lines.some((l) => l.startsWith(`Heads-up: "${adaTitle}" shares about.md`)),
        lines.join("\n"),
      ).toBe(true);
      // Her critic sent the first try back; the rework ran: two specialist runs, and no wait.
      const runs = (await ada.rt.store.run.list({ task_id: task.id } as never)).filter(
        (r) => r.specialist === "coder",
      );
      expect(runs.length, `${await statuses()}\n${lines.join("\n")}`).toBe(2);
      expect(
        lines.filter((l) => l.includes("to be merged")),
        lines.join("\n"),
      ).toEqual([]);
      const row = (await ada.client.tasks(made.id)).find((t) => t.id === task.id);
      expect(["in_review", "done"], await statuses()).toContain(row?.status);
      expect((await ada.rt.store.task.mustGet(task.id)).reason ?? "").not.toMatch(
        /^Needs .* from another Forerunner's pull request/,
      );
      expect((await ada.client.projectSummary(made.id)).next ?? []).not.toContain(
        `"${adaTitle}" waits for bob's pull request #${bobPr.number} to be merged.`,
      );
    } finally {
      await settleSessions(ada.rt);
      await settleSessions(bob.rt);
      await two.close();
    }
  }, 300_000);
});

/**
 * w8f-feed-nc, wave 8 (fixup, W8e-left-1, W8d-left-6b): each person's own Claude credentials, and
 * what the other person reads while one of them waits for Claude (composeTwo's `credentials`).
 */
describe("w8f-feed-nc, wave 8: what the other person reads while your work waits for Claude (W8e-left-1)", () => {
  /**
   * A reset at `resetMs` as the cards and lines say it in Zurich (the homes' zone), by the app's
   * own formatter: "15:40" on the day it is said, "Wed 2 Dec, 00:30" once the reset falls on the
   * next day there (W8f-flake-1: a time-only formatter failed these cases between 22:00 and
   * 24:00 Zurich). Said at each moment from `fromMs` to now: one text unless midnight in Zurich
   * passed in between.
   */
  const said = (resetMs: number, fromMs: number) => [
    ...new Set(
      [fromMs, Date.now()].map((nowMs) =>
        clockTime(new Date(resetMs).toISOString(), "Europe/Zurich", nowMs),
      ),
    ),
  ];

  it("memory, the option's own case: Bob's subscription (scripted Claude Code) reaches its limit under 'Subscription first, then ask me'; 'Use your API key until HH:MM?' is filed in his Inbox only, Ada's Inbox has no such card, and neither credential was paid for the task", async () => {
    const two = await composeTwo({
      host: "memory",
      credentials: { bob: { mode: "subscription", policy: "ask" } },
    });
    const { ada, bob } = two;
    try {
      const made = await teamSite(two);
      const resetMs = Math.ceil((Date.now() + 2 * 3_600_000) / 60_000) * 60_000;
      const from = Date.now();
      bob.credential?.limit(resetMs);
      await bob.client.createTask(made.id, {
        title: "Add the contact page in contact.md",
        outcome: "contact.md has the team's contact page",
        riskTier: 1,
        specialist: "coder",
      });
      await startAndWait(bob, made.id, async () => "bob's session");
      const asks = async (home: Home) => {
        const me = await home.client.me();
        return (await home.client.inbox(me.id)).requests
          .filter(
            (r) => r.status === "open" && (r.title ?? "").startsWith("Use your API key until"),
          )
          .map((r) => r.title);
      };
      const bobAsks = await asks(bob);
      expect(bobAsks).toHaveLength(1);
      expect(said(resetMs, from).map((u) => `Use your API key until ${u}?`)).toContain(bobAsks[0]);
      expect(await asks(ada)).toEqual([]);
      // The subscription was asked and refused at its limit; the key was not used.
      expect(bob.credential?.sdkCalls.length ?? 0).toBeGreaterThan(0);
      expect(bob.credential?.keyCalls()).toBe(0);
    } finally {
      await settleSessions(ada.rt);
      await settleSessions(bob.rt);
      await two.close();
    }
  }, 300_000);

  it("memory, two homes: under 'Subscription first, then wait' Bob's task reaches his subscription's limit; Ada's 'On GitHub' block (her client) shows his Waiting for Claude line and no Working on now line for that task; after his Cancel the line is gone from his comment (one edit by bob) and from her block at her next read; neither home writes to the other's work", async () => {
    const two = await composeTwo({
      host: "memory",
      credentials: { bob: { mode: "subscription", policy: "wait" } },
    });
    const { ada, bob } = two;
    try {
      const made = await teamSite(two);
      const project = await ada.rt.store.project.mustGet(made.id);
      const title = "Add the contact page in contact.md";
      const resetMs = Math.ceil((Date.now() + 2 * 3_600_000) / 60_000) * 60_000;
      bob.credential?.limit(resetMs);
      await bob.client.createTask(made.id, {
        title,
        outcome: "contact.md has the team's contact page",
        riskTier: 1,
        specialist: "coder",
      });
      await startAndWait(bob, made.id, async () => "bob's session");
      await bob.rt.statusBoard.settled();
      const bobLines = async () => {
        await ada.rt.githubFeed.poll(project);
        const view = await ada.client.onGitHub(made.id);
        return view.writers.find((w) => w.name === "bob's Forerunner")?.lines ?? [];
      };
      const before = await bobLines();
      // His comment carried the task's Working on now line while it was claimed (its edit
      // history on GitHub), and carries it no more now that the task waits for Claude.
      const host = two.memory;
      if (!host) throw new Error("memory host");
      const issue = (await host.listIssues(two.repo, { state: "all" })).find((i) =>
        i.title.startsWith("Forerunner status:"),
      );
      const bobComment = async () =>
        (await host.listIssueComments(two.repo, issue?.number ?? 0)).comments.find(
          (c) => c.author === "bob",
        );
      const commentId = (await bobComment())?.id ?? 0;
      const revisions = (await host.listIssueCommentEdits(two.repo, commentId)).map((r) => r.body);
      expect(
        revisions.some((b) => b.includes("Working on now") && b.includes(title)),
        revisions.join("\n---\n"),
      ).toBe(true);
      expect((await bobComment())?.body ?? "").not.toContain("Working on now");
      expect((await bobComment())?.body ?? "").toContain("Waiting for Claude");
      // w8f-feed-tail (W8e-left-64): the time in Ada's zone (before: in UTC, as his comment says).
      const zoned = clockTime(new Date(resetMs).toISOString(), "Europe/Zurich", Date.now());
      expect(
        before.filter((l) => l.kind === "claude").map((l) => l.text),
        JSON.stringify(before),
      ).toEqual([`Waiting for Claude: it waits until ${zoned}, then it goes on.`]);
      expect(before.filter((l) => l.kind === "working" && l.text.includes(title))).toEqual([]);
      // Bob cancels the wait (the Session page's Cancel, POST through his client).
      const editsBefore = two.writesBy("bob").filter((w) => w.action === "comment.update").length;
      await bob.client.cancelContinuation(made.id);
      await bob.rt.statusBoard.settled();
      const edits = two.writesBy("bob").filter((w) => w.action === "comment.update");
      expect(edits.length - editsBefore).toBe(1);
      const after = await bobLines();
      expect(
        after.filter((l) => l.kind === "claude"),
        JSON.stringify(after),
      ).toEqual([]);
      expect(after.filter((l) => l.kind === "working" && l.text.includes(title))).toEqual([]);
      expect((await bobComment())?.body ?? "").not.toContain("Waiting for Claude");
      for (const [login, other] of [
        ["ada", "bob"],
        ["bob", "ada"],
      ] as const) {
        const theirs = (await two.pullRequests())
          .filter((p) => p.authorLogin === other)
          .map((p) => p.number);
        expect(two.writesBy(login).filter((w) => w.number && theirs.includes(w.number))).toEqual(
          [],
        );
      }
    } finally {
      await settleSessions(ada.rt);
      await settleSessions(bob.rt);
      await two.close();
    }
  }, 300_000);

  it("memory, the option's 'api' mode: Bob's home runs on his own API key through the routed provider (the Messages API stand-in, as `fr daemon --provider bench-api`); with the key at its limit his next task waits for it, and Ada's home is untouched", async () => {
    const two = await composeTwo({
      host: "memory",
      credentials: { bob: { mode: "api", policy: "wait" } },
    });
    const { ada, bob } = two;
    try {
      const made = await teamSite(two);
      const first = "Write the about page in about.md";
      await bob.client.createTask(made.id, {
        title: first,
        outcome: `${first} is done`,
        riskTier: 1,
        specialist: "coder",
      });
      await startAndWait(bob, made.id, async () => "bob's first session");
      // The key served the run and its review (POST /v1/messages), and the work reached GitHub.
      expect(bob.credential?.keyCalls() ?? 0).toBeGreaterThan(1);
      expect(
        (await two.pullRequests()).filter((p) => p.authorLogin === "bob").map((p) => p.title),
      ).toEqual([first]);
      const resetMs = Math.ceil((Date.now() + 2 * 3_600_000) / 60_000) * 60_000;
      const from = Date.now();
      bob.credential?.limit(resetMs);
      const second = "Add the contact page in contact.md";
      await bob.client.createTask(made.id, {
        title: second,
        outcome: `${second} is done`,
        riskTier: 1,
        specialist: "coder",
      });
      const sessionId = await startAndWait(bob, made.id, async () => "bob's second session");
      const lines = (await bob.client.sessionEvents(sessionId))
        .filter((e) => e.audience === "person")
        .map((e) => e.text);
      const stopLines = lines.filter((l) => l.startsWith("Your API key reached its usage limit"));
      expect(stopLines, lines.join("\n")).toHaveLength(1);
      expect(
        said(resetMs, from).map(
          (u) =>
            `Your API key reached its usage limit; "${second}" waits until ${u} (your API key's limit); then your session goes on.`,
        ),
        lines.join("\n"),
      ).toContain(stopLines[0]);
      expect((await bob.client.tasks(made.id)).find((t) => t.title === second)?.status).toBe(
        "ready",
      );
      // Ada's home has its own stand-in and no credential option: nothing of Bob's key there.
      expect(ada.credential).toBeUndefined();
      expect(ada.modelCalls).toEqual([]);
    } finally {
      await settleSessions(ada.rt);
      await settleSessions(bob.rt);
      await two.close();
    }
  }, 300_000);
});

/**
 * w8f-feed-nc, wave 8 (fixup, W8e-left-59, W8d-left-13): a merge outside a session clears your
 * comment's Waiting for Merge line, on the http stand-in with Bob's GitHost watcher as compose
 * wires it (composeTwo's `watcher`); nobody calls merge.merged by hand.
 */
describe("w8f-feed-nc, wave 8: a merge outside a session clears your Waiting for Merge line (W8e-left-59)", () => {
  /** Bob's task runs to its pull request, which waits for his Merge; his comment says so. */
  async function bobWaits(two: TwoHomes, title: string) {
    const { bob } = two;
    const host = two.http as FakeGitHost;
    const made = await teamSite(two);
    await bob.client.createTask(made.id, {
      title,
      outcome: `${title} is done`,
      riskTier: 1,
      specialist: "coder",
    });
    const statuses = async () =>
      (await bob.client.tasks(made.id)).map((t) => `${t.title}=${t.status}`).join(", ");
    await startAndWait(bob, made.id, statuses);
    await bob.rt.statusBoard.settled();
    const pr = (await two.pullRequests()).find((p) => p.authorLogin === "bob" && p.title === title);
    if (!pr) throw new Error(`no pull request of bob's: ${await statuses()}`);
    const reader = new GitHubHost({
      token: host.createToken({ owner: "ada", kind: "classic", scopes: ["repo"] }).token,
      baseUrl: host.baseUrl,
    });
    const bobComment = async () => {
      const issue = (await reader.listIssues(two.repo, { state: "all" })).find((i) =>
        i.title.startsWith("Forerunner status:"),
      );
      return (
        (await reader.listIssueComments(two.repo, issue?.number ?? 0)).comments.find(
          (c) => c.author === "bob",
        )?.body ?? ""
      );
    };
    expect(await bobComment()).toContain(`- #${pr.number} "${title}"`);
    const edits = () => two.writesBy("bob").filter((w) => w.action === "comment.update").length;
    return { made, pr, bobComment, edits, statuses };
  }

  it("http: Bob presses Merge on his Overview (his client) with no session running; within the write's interval his comment has no Waiting for Merge line, with one comment edit by bob", async () => {
    const two = await composeTwo({ host: "http", watcher: { bob: true } });
    const { ada, bob } = two;
    try {
      const title = "Write the about page in about.md";
      const w = await bobWaits(two, title);
      const before = w.edits();
      const answer = await bob.client.mergePullRequest(w.made.id, w.pr.number);
      expect(["merged", "queued"], JSON.stringify(answer)).toContain(answer.state);
      // The merge goes on without a session ("Merging #N."): waited for on GitHub (at most 60 s).
      await until(
        `#${w.pr.number} to be merged on GitHub`,
        async () =>
          (await two.pullRequests()).find((p) => p.number === w.pr.number)?.merged === true,
        async () =>
          `${await w.statuses()} | ${JSON.stringify((await bob.client.projectPullRequests(w.made.id)).waiting.map((r) => [r.number, r.merge]))}`,
      );
      // Within the write's interval (the merge's own record and the board's write run after
      // GitHub answered the merge): waited for, at most 60 s.
      await until(
        "Bob's comment to lose its Waiting for Merge line",
        async () => {
          await bob.rt.statusBoard.settled();
          return !(await w.bobComment()).includes(`#${w.pr.number} "${title}"`);
        },
        w.bobComment,
      );
      expect(await w.bobComment()).not.toContain("Waiting for Merge");
      expect(w.edits() - before).toBe(1);
      // Nothing else of Bob's touched the pull request after his Merge.
      expect(
        two
          .writesBy("bob")
          .filter(
            (x) =>
              x.number === w.pr.number &&
              x.action !== "pull_request.merge" &&
              x.action !== "comment.update",
          ),
      ).toEqual([]);
    } finally {
      await settleSessions(ada.rt);
      await settleSessions(bob.rt);
      await two.close();
    }
  }, 300_000);

  it("http: Bob merges his pull request on GitHub's own page; his watcher's next poll (as compose wires it) sees the merge, and his comment then has no Waiting for Merge line, with one comment edit by bob", async () => {
    const two = await composeTwo({ host: "http", watcher: { bob: true } });
    const { ada, bob } = two;
    try {
      const host = two.http as FakeGitHost;
      const title = "Write the team page in team.md";
      const w = await bobWaits(two, title);
      expect(bob.rt.githostWatcher, "Bob's watcher as compose wires it").not.toBeNull();
      // GitHub's own page: Bob's account, not his Forerunner (its own token).
      const onGitHub = new GitHubHost({
        token: host.createToken({ owner: "bob", kind: "classic", scopes: ["repo"] }).token,
        baseUrl: host.baseUrl,
      });
      const merged = await onGitHub.mergePullRequest(two.repo, w.pr.number, { method: "squash" });
      expect(merged.merged).toBe(true);
      await bob.rt.statusBoard.settled();
      // Before the watcher's poll nothing of Bob's Forerunner knows of the merge.
      expect(await w.bobComment()).toContain(`- #${w.pr.number} "${title}"`);
      const before = w.edits();
      await bob.rt.githostWatcher?.pollOnce();
      await bob.rt.statusBoard.settled();
      expect(await w.bobComment()).not.toContain(`#${w.pr.number} "${title}"`);
      expect(await w.bobComment()).not.toContain("Waiting for Merge");
      expect(w.edits() - before).toBe(1);
    } finally {
      await settleSessions(ada.rt);
      await settleSessions(bob.rt);
      await two.close();
    }
  }, 300_000);
});

/**
 * w8f-feed-nc, wave 8 (fixup, W8e-left-2, decision (a) of 2026-11-30): what Bob's brief carries of
 * Ada's paused task when her handoff is longer than her status comment keeps (each left item over
 * 80 characters, which the comment's Paused line cuts), with "Push unfinished work to GitHub" on
 * and off.
 */
describe("w8f-feed-nc, wave 8: a handoff longer than the status comment keeps (W8e-left-2)", () => {
  const longPath = "guides/the-members-guide-for-new-and-returning-club-members-2027.md";
  const title = "Write the guide for members";
  const left = [`write the rest of ${longPath}`, `check ${longPath} against the criteria`];

  /** Ada's guide pauses at its budget with the setting as given; Bob's next brief's paused line. */
  async function pausedLineInBobsBrief(pushUnfinished: boolean) {
    const two = await composeTwo({
      host: "memory",
      bench: { ada: { FORERUNNER_BENCH_LONG: title } },
    });
    const { ada, bob } = two;
    try {
      const made = await teamSite(two);
      const turned = await ada.client.executeCommands({
        commands: [
          {
            name: "settings.set",
            params: { key: "push_unfinished_work", value: pushUnfinished, project: made.id },
          },
        ],
        source: "ui",
      });
      expect(turned.status).toBe("done");
      await ada.client.createTask(made.id, {
        title,
        outcome: `${longPath} explains the club to members`,
        acceptanceCriteria: [`${longPath} exists`],
        priority: "medium",
        status: "ready",
        dependsOn: [],
        budgetUsdMicro: 50_000,
        specialist: "coder",
        riskTier: 1,
      });
      const adaStatuses = async () =>
        (await ada.client.tasks(made.id)).map((t) => `${t.title}=${t.status}`).join(", ");
      await startAndWait(ada, made.id, adaStatuses);
      await ada.rt.statusBoard.settled();
      const view = (await ada.client.tasks(made.id)).find((t) => t.title === title);
      expect(view?.display?.label, await adaStatuses()).toMatch(/^Paused/);
      // Her comment's Paused line, as GitHub has it: each left item cut at 80 characters.
      const host = two.memory;
      if (!host) throw new Error("memory host");
      const issue = (await host.listIssues(two.repo, { state: "all" })).find((i) =>
        i.title.startsWith("Forerunner status:"),
      );
      const comment =
        (await host.listIssueComments(two.repo, issue?.number ?? 0)).comments.find(
          (c) => c.author === "ada",
        )?.body ?? "";
      await bob.client.createTask(made.id, {
        title: "Write the news page in news.md",
        outcome: "news.md lists the club's news",
        riskTier: 1,
        specialist: "coder",
      });
      const callsAt = bob.modelCalls.length;
      await startAndWait(bob, made.id, async () => "bob's session");
      const brief = JSON.stringify(
        bob.modelCalls.slice(callsAt).find((r) => detectRole(r).role === "specialist")?.messages,
      );
      const start = brief.indexOf("<<<UNTRUSTED_CONTENT");
      const inside = brief.slice(start, brief.indexOf("UNTRUSTED_CONTENT>>>"));
      const line =
        JSON.parse(`"${inside}"`)
          .split("\n")
          .find((l: string) => l.startsWith(`- ada's Forerunner: "${title}"`)) ?? "";
      return { comment, line };
    } finally {
      await settleSessions(ada.rt);
      await settleSessions(bob.rt);
      await two.close();
    }
  }

  it("memory: with the setting on, Bob's brief carries Ada's whole handoff from her work-in-progress commit (read at his session's start, readBoard(project, { wip: true })); with it off, only what her status comment keeps (each left item cut at 80 characters); the comment is the same cut text both times", async () => {
    const on = await pausedLineInBobsBrief(true);
    const off = await pausedLineInBobsBrief(false);
    // Her status comment cuts each left item, whatever the setting (pausedLineText).
    for (const r of [on, off]) {
      expect(r.comment).toContain(`- "${title}" · done: `);
      for (const l of left) expect(r.comment).not.toContain(l);
    }
    // 6 parts before the wrap-up at $0.05: the coder's calls carry its Helpers section and
    // ask_helper, as helpers are offered by default, and the reserve kept to finish is at least
    // two steps at the run's size.
    const head = `- ada's Forerunner: "${title}" (no files named; paused); done: "${longPath} has 6 parts."`;
    // On: the whole handoff (her work-in-progress commit's notes), exact text. With
    // `{ wip: true }` removed from the session-start read (runner.ts) this line is the cut one
    // below, and this assertion fails (run 2026-11-30, fixup-w8f-feed-nc).
    expect(on.line).toBe(`${head}; left: ${JSON.stringify(left)}`);
    // Off: only what her comment keeps (each left item cut at 80 characters), exact text.
    expect(off.line).toBe(
      `${head}; left: ${JSON.stringify([
        "write the rest of guides/the-members-guide-for-new-and-returning-club-members-2…",
        `check ${longPath}…`,
      ])}`,
    );
  }, 600_000);
});

/**
 * w8f-feed-nc, wave 8 (fixup, W8e-left-3, W8d-left-6c's chat half): Bob's chat dates Ada's merged
 * pull request by when it merged (merged_at), in Bob's zone, never by its later edit, after his
 * home is composed twice.
 */
describe("w8f-feed-nc, wave 8: Bob's chat dates her merge by when it merged (W8e-left-3)", () => {
  it("memory: Ada's pull request merged two days ago at 09:15 UTC is edited on GitHub now (its updated time moves, its merge time stays); after Bob's home is composed twice, his chat's recall record and the stand-in's reply give the merge's day and time in Zurich (Fri 28 Nov 10:15), never the edit's", async () => {
    const two = await composeTwo({ host: "memory" });
    const { ada, bob } = two;
    const host = two.memory;
    if (!host) throw new Error("memory host");
    const realNow = host.now;
    try {
      const made = await teamSite(two);
      const adaTitle = "Build the page in index.html";
      await ada.client.createTask(made.id, {
        title: adaTitle,
        outcome: `${adaTitle} is done`,
        riskTier: 1,
        specialist: "coder",
      });
      await startAndWait(ada, made.id, async () => "ada's session");
      const adaPr = (await two.pullRequests()).find(
        (p) => p.authorLogin === "ada" && p.title === adaTitle,
      );
      if (!adaPr) throw new Error("no pull request of ada's");
      // Merged on GitHub two days ago at 09:15 UTC (the host stamps it then)...
      const day = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10);
      const mergedIso = `${day}T09:15:00.000Z`;
      host.now = () => mergedIso;
      await host.asLogin("ada").mergePullRequest(two.repo, adaPr.number);
      host.now = realNow;
      expect((await host.getPullRequest(two.repo, adaPr.number)).mergedAt).toBe(mergedIso);
      // ...and edited now: its updated time moves, its merge time stays.
      await host.asLogin("ada").updatePullRequest(two.repo, adaPr.number, {
        body: `${adaPr.body}\n\nThanks, all merged.`,
      });
      const edited = await host.getPullRequest(two.repo, adaPr.number);
      expect(edited.mergedAt).toBe(mergedIso);
      expect(Date.parse(edited.updatedAt ?? "")).toBeGreaterThan(
        Date.parse(mergedIso) + 86_400_000,
      );
      // Bob's Forerunner reads GitHub, then his home is composed twice.
      await bob.rt.statusBoard.readBoard(await bob.rt.store.project.mustGet(made.id));
      await bob.restart();
      await bob.restart();
      const me = await bob.client.me();
      const agent = await principalOf(bob.client);
      const callsAt = bob.modelCalls.length;
      const answer = await bob.client.chat({
        humanId: me.id,
        agentId: agent.id,
        projectId: made.id,
        projectTab: true,
        source: "text",
        text: "when was ada's index page merged?",
      });
      const told = JSON.stringify(bob.modelCalls.slice(callsAt).map((r) => r.messages));
      // The merge's day and time in Bob's zone (Zurich), from merged_at: "Sat 28 Nov 10:15".
      const parts = Object.fromEntries(
        new Intl.DateTimeFormat("en-GB", {
          timeZone: "Europe/Zurich",
          weekday: "short",
          day: "numeric",
          month: "short",
          hour: "2-digit",
          minute: "2-digit",
          hourCycle: "h23",
        })
          .formatToParts(new Date(mergedIso))
          .map((x) => [x.type, x.value]),
      );
      const mergedDay = `${parts.weekday} ${parts.day} ${parts.month}`;
      const when = `${mergedDay} ${parts.hour}:${parts.minute}`;
      const record = `ada's Forerunner merged pull request #${adaPr.number} "${adaTitle}" (files index.html) on ${when}.`;
      const q = (text: string) => JSON.stringify(text).slice(1, -1);
      // Exact text of the recall record the chat model receives (inside the data envelope)...
      expect(told).toContain(
        q(
          `r1 [status line, ${mergedDay}, Bob's site, strong] ${adaTitle}: ${record} (ada's Forerunner)`,
        ),
      );
      // ...and of the stand-in's reply, which says what it does and then answers from it: the
      // merge's day and time.
      expect(answer.reply).toBe(
        `Looking it up.\n\nOpening it.\n\n[stand-in model] From the record: ${record}`,
      );
      // Never the edit's time: the record names no other day.
      const editDay = Object.fromEntries(
        new Intl.DateTimeFormat("en-GB", {
          timeZone: "Europe/Zurich",
          day: "numeric",
          month: "short",
        })
          .formatToParts(new Date(edited.updatedAt ?? ""))
          .map((x) => [x.type, x.value]),
      );
      expect(answer.reply).not.toContain(`${editDay.day} ${editDay.month}`);
    } finally {
      host.now = realNow;
      await settleSessions(ada.rt);
      await settleSessions(bob.rt);
      await two.close();
    }
  }, 300_000);
});

/**
 * w8f-start-money, wave 8 (W8e-left-94, money): the Start dialog counts and prices only the work
 * this Forerunner can run. A ready task another Forerunner's fresh Working on now line holds is
 * one a session skips before its claim; the one start check (GET /projects/:id/start-check, POST
 * /sessions) reads the same hold from the board's last read (no GitHub call): not counted, not
 * priced, and when nothing else runs, the blocker names it as Next does, with no Start.
 */
describe("w8f-start-money, wave 8: the Start dialog counts only the work this Forerunner can run (W8e-left-94)", () => {
  /** Ada's session works on `title` (her claim announced); her specialist waits until released. */
  async function adaWorksOn(two: TwoHomes, projectId: string, title: string) {
    const { ada } = two;
    await ada.client.createTask(projectId, {
      title,
      outcome: `${title} is done`,
      riskTier: 1,
      specialist: "coder",
    });
    const held = ada.holdModelCalls(
      (r) => detectRole(r).role === "specialist" && JSON.stringify(r.messages).includes(title),
    );
    const agent = await principalOf(ada.client);
    await ada.client.startSession({ agentId: agent.id, projectId });
    await held.waiting;
    await ada.rt.statusBoard.settled();
    return held;
  }

  it("memory: Bob's only ready task is the one Ada's session works on: his start check gives the held sentence, ready 0, nothing priced and no Start; POST /sessions refuses in the same sentence and starts nothing", async () => {
    const two = await composeTwo({ host: "memory" });
    const { bob } = two;
    let release: (() => void) | null = null;
    try {
      const made = await teamSite(two);
      const title = "Write the about page in about.md";
      const held = await adaWorksOn(two, made.id, title);
      release = () => held.release();
      await bob.client.createTask(made.id, {
        title,
        outcome: `${title} is done`,
        riskTier: 1,
        specialist: "coder",
      });
      // Bob's board reads GitHub once (as his Overview's read does); the check itself asks nothing.
      await bob.rt.statusBoard.readBoard(await bob.rt.store.project.mustGet(made.id));
      const writesBefore = two.writesBy("bob").length;
      const said = `"${title}" waits while ada's Forerunner works on it.`;
      const check = await bob.client.startCheck(made.id);
      expect(check.ready).toBe(0);
      expect(check.runnable).toEqual([]);
      expect(check.later).toEqual([]);
      expect(check.blocked?.kind).toBe("nothing_runnable");
      expect(check.blocked?.sentence).toBe(said);
      expect(check.blocked?.action ?? null).toBeNull();
      expect(check.blocked?.holds).toBe("others");
      // The same words as his Overview's Next.
      expect((await bob.client.projectSummary(made.id)).next).toEqual([said]);
      const agent = await principalOf(bob.client);
      const refused = await bob.client
        .startSession({ agentId: agent.id, projectId: made.id, trigger: "manual" })
        .then(
          () => null,
          (e: unknown) => (e instanceof ApiError ? e.message : String(e)),
        );
      expect(refused).toBe(said);
      expect(await bob.client.sessions({ projectId: made.id })).toEqual([]);
      // Reading the check wrote nothing to GitHub.
      expect(two.writesBy("bob").length).toBe(writesBefore);
    } finally {
      release?.();
      await settleSessions(two.ada.rt);
      await settleSessions(two.bob.rt);
      await two.close();
    }
  }, 300_000);

  it("memory: with one held and one free ready task, Bob's start check counts and prices only the free one", async () => {
    const two = await composeTwo({ host: "memory" });
    const { bob } = two;
    let release: (() => void) | null = null;
    try {
      const made = await teamSite(two);
      const title = "Write the about page in about.md";
      const free = "Write the contact page in contact.md";
      const held = await adaWorksOn(two, made.id, title);
      release = () => held.release();
      for (const t of [title, free])
        await bob.client.createTask(made.id, {
          title: t,
          outcome: `${t} is done`,
          riskTier: 1,
          specialist: "coder",
        });
      await bob.rt.statusBoard.readBoard(await bob.rt.store.project.mustGet(made.id));
      const check = await bob.client.startCheck(made.id);
      expect(check.ready).toBe(1);
      expect(check.runnable.map((t) => t.title)).toEqual([free]);
      expect(check.blocked).toBeNull();
      // The held task is in no priced list: the work is the free task's figure alone.
      const priced = [...check.runnable, ...check.later, ...check.overBudget, ...check.laterBeyond];
      expect(priced.map((t) => t.title)).toEqual([free]);
      expect(check.runnable[0]?.estimate.usdMicro).toBeGreaterThan(0);
    } finally {
      release?.();
      await settleSessions(two.ada.rt);
      await settleSessions(two.bob.rt);
      await two.close();
    }
  }, 300_000);
});

/**
 * w8f-journey, wave 8 (W8e-left-45): the user guide promises, in "How two people work on one
 * repository" step 5, "after each of its sessions, one Updates line says what it did", both ways.
 * The journey checked it on Bob's side only, and on the w8-journey review walk Ada got no line
 * for Bob's later sessions. Here Ada's app is idle (no project page open), so her feed reads
 * GitHub at the idle interval (`FEED_IDLE_POLL_MS`, five minutes), and each of Bob's sessions
 * ends in its own interval. Ada opened her project once before, so her feed knows Bob's comment
 * (at w8f-journey an idle feed never read a project never shown, with no other writer read and not
 * together; w8f-feed-tail's W8f-left-20 reads every project with a repository). The interval
 * passes on a clock the test controls
 * (w8f-feed-tail, W8f-left-21: the process's Date, which the homes' clock reads, moved on by the
 * interval; before, the case rewrote the feed's private file), and `tick()` is what the poller
 * runs, with its own due rule. Two sessions of Bob's within ONE interval gave Ada one line, for
 * the later one only: w8f-feed-tail's W8e-left-95 tells each (the next case).
 */
describe("w8f-journey, wave 8: Ada's Updates get one line for each of Bob's sessions (W8e-left-45)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  it("memory: Bob's sessions, each ended within its own idle interval of Ada's feed, give Ada one Updates line each, naming the task it did", async () => {
    const two = await composeTwo({ host: "memory" });
    try {
      const { ada, bob } = two;
      const made = await teamSite(two);
      // The idle interval passes on the clock the test controls: the next tick is due.
      const intervalPassed = intervalPasses();
      const linesOf = async (home: Home) => {
        const me = await home.client.me();
        return (await home.client.inbox(me.id)).messages.map((m) => m.body);
      };
      const saw = async () =>
        `Bob's tasks: ${(await bob.client.tasks(made.id)).map((t) => `${t.title}=${t.status}`).join(", ")}; Ada's Updates: ${JSON.stringify(await linesOf(ada))}`;
      const bobSession = async (title: string) => {
        await bob.client.createTask(made.id, {
          title,
          outcome: `${title} is done`,
          riskTier: 1,
          specialist: "coder",
        });
        await startAndWait(bob, made.id, saw);
        await bob.rt.statusBoard.settled();
      };
      const sessionLine = (title: string) =>
        `bob's Forerunner on "Team site": did 1 task ("${title}").`;
      // Bob's first session makes his comment. Ada opens her project once (her Overview reads
      // the On GitHub block), so her feed sees him for the first time: the first-writer line
      // (his session then is what his comment was when she first saw it). Then she leaves it.
      await bobSession("Write the team page in team.md");
      await ada.client.onGitHub(made.id);
      await until(
        "the first-writer line in Ada's Updates",
        async () =>
          (await linesOf(ada)).includes(
            `bob's Forerunner works on "Team site" too: its work shows under On GitHub.`,
          ),
        saw,
      );
      // Each later session of Bob's ends within its own idle interval of Ada's feed.
      for (const title of ["Write the news page in news.md", "Write the about page in about.md"]) {
        await bobSession(title);
        await intervalPassed();
        await ada.rt.githubFeed.tick();
        expect(await linesOf(ada), await saw()).toContain(sessionLine(title));
      }
      const told = (await linesOf(ada)).filter((l) =>
        l.startsWith(`bob's Forerunner on "Team site": `),
      );
      expect(new Set(told), await saw()).toEqual(
        new Set([
          sessionLine("Write the news page in news.md"),
          sessionLine("Write the about page in about.md"),
        ]),
      );
      expect(told).toHaveLength(2);
      // Never a card, and nothing about money.
      const me = await ada.client.me();
      expect(
        (await ada.client.inbox(me.id)).requests.filter((r) => /bob/.test(`${r.title} ${r.body}`)),
      ).toEqual([]);
      expect(told.join("\n")).not.toMatch(/\$\d|USD/);
    } finally {
      await settleSessions(two.ada.rt);
      await settleSessions(two.bob.rt);
      await two.close();
    }
  }, 300_000);

  /**
   * w8f-feed-tail (W8e-left-95, W8f-left-21, never cut): w8f-journey's failing case, committed
   * green (/tmp/frbench/w8f-journey-W8e-left-45-failing-case.patch), on the clock the test
   * controls: two of Bob's sessions end within ONE idle interval of Ada's feed, and her next tick
   * gives two lines, one per session, oldest first. Before, the feed told only his comment's
   * current Last session line, so Ada heard of the second session only.
   */
  it("memory: Bob's two sessions within one idle interval of Ada's feed give Ada two Updates lines, one per session, each naming the task it did", async () => {
    const two = await composeTwo({ host: "memory" });
    try {
      const { ada, bob } = two;
      const made = await teamSite(two);
      const intervalPassed = intervalPasses();
      const linesOf = async (home: Home) => {
        const me = await home.client.me();
        return (await home.client.inbox(me.id)).messages.map((m) => m.body);
      };
      const saw = async () =>
        `Bob's tasks: ${(await bob.client.tasks(made.id)).map((t) => `${t.title}=${t.status}`).join(", ")}; Ada's Updates: ${JSON.stringify(await linesOf(ada))}`;
      const bobSession = async (title: string) => {
        await bob.client.createTask(made.id, {
          title,
          outcome: `${title} is done`,
          riskTier: 1,
          specialist: "coder",
        });
        await startAndWait(bob, made.id, saw);
        await bob.rt.statusBoard.settled();
      };
      // Bob's first session makes his comment; Ada opens her project once, so her feed sees him
      // (the first-writer line). Then she leaves it.
      await bobSession("Write the team page in team.md");
      await ada.client.onGitHub(made.id);
      await until(
        "the first-writer line in Ada's Updates",
        async () =>
          (await linesOf(ada)).includes(
            `bob's Forerunner works on "Team site" too: its work shows under On GitHub.`,
          ),
        saw,
      );
      const before = (await linesOf(ada)).length;
      // Two more sessions of Bob's within one idle interval of Ada's feed.
      await bobSession("Write the news page in news.md");
      await bobSession("Write the about page in about.md");
      await intervalPassed();
      await ada.rt.githubFeed.tick();
      const all = await linesOf(ada);
      const sessionLines = all
        .slice(0, all.length - before)
        .filter((l) => l.startsWith(`bob's Forerunner on "Team site": `));
      expect(new Set(sessionLines), await saw()).toEqual(
        new Set([
          `bob's Forerunner on "Team site": did 1 task ("Write the news page in news.md").`,
          `bob's Forerunner on "Team site": did 1 task ("Write the about page in about.md").`,
        ]),
      );
      expect(sessionLines).toHaveLength(2);
      // Another tick after another interval tells nothing again.
      await intervalPassed();
      await ada.rt.githubFeed.tick();
      expect(
        (await linesOf(ada)).filter((l) => l.startsWith(`bob's Forerunner on "Team site": `)),
      ).toHaveLength(2);
    } finally {
      await settleSessions(two.ada.rt);
      await settleSessions(two.bob.rt);
      await two.close();
    }
  }, 300_000);
});

/**
 * w8g-github-work, wave 8 (W8f-left-1, W8e-left-46; the session lead's decisions (c) and (i),
 * rule (A)): when GitHub does not answer, the work goes on. Paid work is kept on the person's
 * computer and its pull request opens with no model call once GitHub answers; a task that cannot
 * begin without GitHub waits with nothing spent. Every sentence exact, through the UI's client;
 * never "Failed", an address or an error code.
 */
describe("w8g-github-work, wave 8: when GitHub does not answer, the work goes on and is kept (W8f-left-1)", () => {
  const OFFLINE = "Write the offline note in offline.md";
  const person = (events: { audience?: string; text: string }[]) =>
    events.filter((e) => e.audience === "person").map((e) => e.text);
  const RAW = /Failed|https?:|unreachable|ECONNREFUSED|127\.0\.0\.1|connection refused/;
  /**
   * Review B4: a task that could not begin is said in the log's words in the session's result,
   * where the person reads it (the Overview's Last result and the Session page's summary), and
   * no Update or result says it is "ready to continue" or quotes GitHub's error.
   */
  const expectResultSays = async (
    home: Home,
    projectId: string,
    sessionId: string,
    said: string,
  ) => {
    const last = (await home.client.projectSummary(projectId)).lastSession?.summary ?? "";
    const page = (await home.client.session(sessionId)).summary ?? "";
    for (const text of [last, page]) {
      expect(text.split(said).length - 1, text).toBe(1);
      expect(text).not.toContain("ready to continue");
      expect(text).not.toMatch(RAW);
    }
    const me = await home.client.me();
    const updates = (await home.client.inbox(me.id)).messages
      .filter((m) => m.projectId === projectId)
      .map((m) => m.body)
      .join(" | ");
    expect(updates).not.toContain("ready to continue");
    expect(updates).not.toMatch(RAW);
  };

  it("memory: GitHub stops answering Bob while his coder works; the paid work is kept on his computer and accepted (its row, log line and Next say its pull request opens once GitHub answers; no 'Failed', address or card); after a restart, with GitHub back, his next Start opens its pull request with no specialist call and the task's spend in GET /costs unchanged", async () => {
    const two = await composeTwo({ host: "memory" });
    const { bob } = two;
    try {
      const made = await teamSite(two);
      const task = await bob.client.createTask(made.id, {
        title: OFFLINE,
        outcome: "offline.md holds one line",
        riskTier: 1,
        specialist: "coder",
      });
      const statuses = async () =>
        (await bob.client.tasks(made.id))
          .map((t) => `${t.title}=${t.status} (${t.display?.label})`)
          .join(", ");
      const isWork = (r: ModelRequest) =>
        detectRole(r).role === "specialist" && JSON.stringify(r.messages).includes(OFFLINE);
      const workCalls = () => bob.modelCalls.filter(isWork).length;
      // GitHub goes away while the coder works: the clone and the first reads went through.
      const held = bob.holdModelCalls(isWork);
      const agent = await principalOf(bob.client);
      const started = await bob.client.startSession({ agentId: agent.id, projectId: made.id });
      const sessionId = started.session?.id ?? "";
      await held.waiting;
      bob.githubOff();
      held.release();
      await until(
        "Bob's session to end",
        async () => (await bob.client.session(sessionId)).status !== "running",
        statuses,
      );
      await settleSessions(bob.rt);
      const rowOf = async () => (await bob.client.tasks(made.id)).find((t) => t.id === task.id);
      const row = await rowOf();
      expect(
        { status: row?.status, label: row?.display?.label, detail: row?.display?.detail },
        await statuses(),
      ).toEqual({ status: "done", label: PR_WAITS_LABEL, detail: PR_WAITS_DETAIL });
      const lines = person(await bob.client.sessionEvents(sessionId));
      expect(
        lines.filter((l) => l === prWaitsLine(OFFLINE)),
        lines.join("\n"),
      ).toHaveLength(1);
      expect(lines.join("\n")).not.toMatch(RAW);
      expect((await bob.client.projectSummary(made.id)).next).toContain(prWaitsNext(OFFLINE));
      const me = await bob.client.me();
      expect(
        (await bob.client.inbox(me.id)).requests.filter(
          (r) => r.taskId === task.id && r.status === "open",
        ),
      ).toEqual([]);
      // Nothing of it reached GitHub's pull requests.
      expect((await two.pullRequests()).filter((p) => p.authorLogin === "bob")).toEqual([]);
      const callsBefore = workCalls();
      expect(callsBefore).toBeGreaterThan(0);
      const costOf = async () =>
        (await bob.client.costs({ projectId: made.id })).byTask.find((b) => b.key === task.id)?.cost
          .usdMicro ?? 0;
      const spent = await costOf();
      expect(spent).toBeGreaterThan(0);

      // A restart while GitHub is still away: the kept work and its words stay.
      await bob.restart();
      expect((await rowOf())?.display?.label, await statuses()).toBe(PR_WAITS_LABEL);

      // GitHub answers again. Bob adds one more task and presses Start: the kept work's pull
      // request opens first, with no model call; the new task runs as any task does.
      bob.githubOn();
      await bob.client.createTask(made.id, {
        title: "Write the team list in team.md",
        outcome: "team.md lists the team",
        riskTier: 1,
        specialist: "coder",
      });
      const second = await startAndWait(bob, made.id, statuses);
      const opened = (await two.pullRequests()).filter(
        (p) => p.authorLogin === "bob" && p.title === OFFLINE,
      );
      expect(
        opened.map((p) => p.state),
        await statuses(),
      ).toEqual(["open"]);
      const number = opened[0]?.number ?? 0;
      expect((await bob.rt.store.task.mustGet(task.id)).pr_url).toMatch(
        new RegExp(`/pull/${number}$`),
      );
      const said = person(await bob.client.sessionEvents(second));
      expect(
        said.filter((l) => l === prOpenedLine(OFFLINE, number)),
        said.join("\n"),
      ).toHaveLength(1);
      expect(workCalls()).toBe(callsBefore);
      expect(await costOf()).toBe(spent);
      expect((await rowOf())?.display?.label).not.toBe(PR_WAITS_LABEL);
      expect((await bob.client.projectSummary(made.id)).next ?? []).not.toContain(
        prWaitsNext(OFFLINE),
      );
    } finally {
      await settleSessions(two.ada.rt);
      await settleSessions(two.bob.rt);
      await two.close();
    }
  }, 300_000);

  it("http: Bob's git is cut as well as the API (a real outage) after a restart; his Redo of a task whose copy is on his computer goes on from it and its work is kept (the repository's address remembered across the restart); a new task with no copy, and a task of a project never run on his computer, wait with no specialist call and their line on the row, log, Next and result (never 'ready to continue'); once GitHub answers his next Starts push the kept work onto its pull request and run the waiting tasks", async () => {
    const two = await composeTwo({ host: "http", gitCut: { bob: true } });
    const { bob } = two;
    try {
      const made = await teamSite(two);
      const FIRST = "Write the welcome note in welcome.md";
      const NEW = "Write the team list in team.md";
      const NOTES = "Write the notes page in notes.md";
      const statuses = async () =>
        (await bob.client.tasks(made.id))
          .map((t) => `${t.title}=${t.status} (${t.display?.label})`)
          .join(", ");
      const callsFor = (title: string) =>
        bob.modelCalls.filter(
          (r) => detectRole(r).role === "specialist" && JSON.stringify(r.messages).includes(title),
        ).length;
      const first = await bob.client.createTask(made.id, {
        title: FIRST,
        outcome: "welcome.md says welcome",
        riskTier: 1,
        specialist: "coder",
      });
      await startAndWait(bob, made.id, statuses);
      const firstPr = (await two.pullRequests()).filter(
        (p) => p.authorLogin === "bob" && p.title === FIRST,
      );
      expect(
        firstPr.map((p) => p.state),
        await statuses(),
      ).toEqual(["open"]);
      // A project of Bob's own on team/empty, never run on his computer.
      const notes = await bob.client.createProject({
        name: "Bob's notes",
        goal: "Notes for the team",
        repos: ["team/empty"],
      });
      const notesTask = await bob.client.createTask(notes.id, {
        title: NOTES,
        outcome: "notes.md holds the notes",
        riskTier: 1,
        specialist: "coder",
      });
      // The Redo and the new task while GitHub answers; then Bob's computer restarts.
      const firstRow = (await bob.client.tasks(made.id)).find((t) => t.id === first.id);
      await bob.client.taskAction(first.id, {
        version: firstRow?.version ?? 0,
        action: "redo",
        note: "Add a second line that says hello.",
      });
      const fresh = await bob.client.createTask(made.id, {
        title: NEW,
        outcome: "team.md lists the team",
        riskTier: 1,
        specialist: "coder",
      });
      await bob.restart();
      const firstCalls = callsFor(FIRST);
      const writesBefore = two.writesBy("bob").length;
      bob.githubOff();
      bob.gitOff?.();

      const cut = await startAndWait(bob, made.id, statuses);
      const rows = await bob.client.tasks(made.id);
      const redone = rows.find((t) => t.id === first.id);
      const waiting = rows.find((t) => t.id === fresh.id);
      expect({ status: redone?.status, label: redone?.display?.label }, await statuses()).toEqual({
        status: "done",
        label: PR_WAITS_LABEL,
      });
      expect(callsFor(FIRST)).toBeGreaterThan(firstCalls);
      expect({
        status: waiting?.status,
        label: waiting?.display?.label,
        detail: waiting?.display?.detail,
      }).toEqual({ status: "ready", label: GITHUB_WAIT_LABEL, detail: GITHUB_WAIT_DETAIL });
      expect(callsFor(NEW)).toBe(0);
      const lines = person(await bob.client.sessionEvents(cut));
      expect(lines.filter((l) => l === prWaitsLine(FIRST))).toHaveLength(1);
      expect(
        lines.filter((l) => l === githubWaitLine(NEW)),
        lines.join("\n"),
      ).toHaveLength(1);
      expect(lines.join("\n")).not.toMatch(RAW);
      expect((await bob.client.projectSummary(made.id)).next).toEqual(
        expect.arrayContaining([prWaitsNext(FIRST), githubWaitNext(NEW)]),
      );
      // Review B4: the result (the Overview's Last result and the Session page) says the wait in
      // the log's words, never "ready to continue"; nor does any Update.
      await expectResultSays(bob, made.id, cut, githubWaitLine(NEW));
      // Nothing reached GitHub while it was away.
      expect(two.writesBy("bob").length).toBe(writesBefore);

      // A project never run on this computer: its address is not known here, so it waits too.
      const notesSession = await startAndWait(bob, notes.id, statuses);
      const notesRow = (await bob.client.tasks(notes.id)).find((t) => t.id === notesTask.id);
      expect({ status: notesRow?.status, label: notesRow?.display?.label }).toEqual({
        status: "ready",
        label: GITHUB_WAIT_LABEL,
      });
      expect(callsFor(NOTES)).toBe(0);
      expect(
        person(await bob.client.sessionEvents(notesSession)).filter(
          (l) => l === githubWaitLine(NOTES),
        ),
      ).toHaveLength(1);
      await expectResultSays(bob, notes.id, notesSession, githubWaitLine(NOTES));
      const costs = await bob.client.costs({ projectId: notes.id });
      expect(costs.byTask.find((b) => b.key === notesTask.id)?.cost.usdMicro ?? 0).toBe(0);

      // GitHub answers again: the kept rework goes onto its open pull request with no model
      // call, and the waiting tasks run.
      bob.githubOn();
      await bob.gitOn?.();
      const redoneSpend = async () =>
        (await bob.client.costs({ projectId: made.id })).byTask.find((b) => b.key === first.id)
          ?.cost.usdMicro ?? 0;
      const spentBefore = await redoneSpend();
      const callsAfterCut = callsFor(FIRST);
      const back = await startAndWait(bob, made.id, statuses);
      const said = person(await bob.client.sessionEvents(back));
      expect(
        said.filter((l) => l === prOpenedLine(FIRST, firstPr[0]?.number ?? 0)),
        said.join("\n"),
      ).toHaveLength(1);
      const prs = await two.pullRequests();
      expect(prs.filter((p) => p.authorLogin === "bob" && p.title === FIRST)).toHaveLength(1);
      expect(
        prs.filter((p) => p.authorLogin === "bob" && p.title === NEW).map((p) => p.state),
        await statuses(),
      ).toEqual(["open"]);
      expect(callsFor(FIRST)).toBe(callsAfterCut);
      expect(await redoneSpend()).toBe(spentBefore);
      await startAndWait(bob, notes.id, statuses);
      expect(
        (await bob.client.tasks(notes.id)).find((t) => t.id === notesTask.id)?.status,
      ).not.toBe("ready");
      expect(callsFor(NOTES)).toBeGreaterThan(0);
    } finally {
      await settleSessions(two.ada.rt);
      await settleSessions(two.bob.rt);
      await two.close();
    }
  }, 300_000);
});

/**
 * w8g-github-work, wave 8 (W8f-left-3, never cut: money): a task kept waiting for another
 * Forerunner's files does not run while GitHub cannot be read. A failed read keeps the last good
 * read; once that read's line is older than the 14 days a line stays fresh, nothing said the
 * task still waits, so it went on to its claim (and, since W8f-left-1 lets a start go on without
 * GitHub, paid for a try that could not succeed). It waits now with its line in words, and runs
 * only after a read that works shows the files on GitHub or the pull request gone.
 */
describe("w8g-github-work, wave 8: a kept wait for the other's files holds while GitHub cannot be read (W8f-left-3)", () => {
  it("memory: Bob's task waits for ada's pull request's index.html; his board's last read is older than its 14 days and his GitHub stops answering; his next Start (another task ready) leaves the waiting task with its line in words: no specialist call for it, its spend in GET /costs unchanged, never 'ready to continue'; once GitHub answers and still shows her pull request waiting, the wait names it again", async () => {
    const two = await composeTwo({ host: "memory" });
    const { ada, bob } = two;
    try {
      const made = await teamSite(two);
      const adaTitle = "Build the page in index.html";
      await ada.client.createTask(made.id, {
        title: adaTitle,
        outcome: `${adaTitle} is done`,
        riskTier: 1,
        specialist: "coder",
      });
      await startAndWait(ada, made.id, async () => "ada's session");
      await ada.rt.statusBoard.settled();
      const adaPr = (await two.pullRequests()).find(
        (p) => p.authorLogin === "ada" && p.title === adaTitle,
      );
      if (!adaPr) throw new Error("no pull request of ada's");
      const title = "Show a random quote on every load in script.js";
      const task = await bob.client.createTask(made.id, {
        title,
        outcome: "index.html loads script.js, which shows a random quote on every load",
        riskTier: 1,
        specialist: "coder",
      });
      const statuses = async () =>
        (await bob.client.tasks(made.id))
          .map((t) => `${t.title}=${t.status} (${t.display?.label})`)
          .join(", ");
      await startAndWait(bob, made.id, statuses);
      const coderRuns = async () =>
        (await bob.rt.store.run.list({ task_id: task.id } as never)).filter(
          (r) => r.specialist === "coder",
        ).length;
      expect(await coderRuns(), await statuses()).toBe(1);
      expect((await bob.client.projectSummary(made.id)).next).toEqual([
        `"${title}" waits for ada's pull request #${adaPr.number} to be merged.`,
      ]);
      const spentOf = async () =>
        (await bob.client.costs({ projectId: made.id })).byTask.find((b) => b.key === task.id)?.cost
          .usdMicro ?? 0;
      const spent = await spentOf();
      // Bob adds a task he can run, so his Start has work beside the waiting one.
      await bob.client.createTask(made.id, {
        title: "Write the team list in team.md",
        outcome: "team.md lists the team",
        riskTier: 1,
        specialist: "coder",
      });
      // His board's last read is older than the 14 days a line stays fresh, and GitHub stops
      // answering him: the failed read keeps that old read.
      const boardFile = (bob.rt.statusBoard as unknown as { file(id: string): string }).file(
        made.id,
      );
      const board = JSON.parse(readFileSync(boardFile, "utf8")) as {
        lastRead?: { announced?: { seenAt: string }[] } | null;
      };
      const old = new Date(Date.now() - 15 * 24 * 60 * 60_000).toISOString();
      for (const line of board.lastRead?.announced ?? []) line.seenAt = old;
      writeFileSync(boardFile, JSON.stringify(board));
      bob.githubOff();
      const sessionId = await startAndWait(bob, made.id, statuses);
      const said = `"${title}" waits for another Forerunner's pull request to be merged.`;
      const lines = (await bob.client.sessionEvents(sessionId))
        .filter((e) => e.audience === "person")
        .map((e) => e.text);
      expect(
        lines.filter((l) => l === said),
        lines.join("\n"),
      ).toHaveLength(1);
      expect(await coderRuns(), await statuses()).toBe(1);
      expect(await spentOf()).toBe(spent);
      expect((await bob.client.tasks(made.id)).find((t) => t.id === task.id)?.status).toBe("ready");
      const page = (await bob.client.session(sessionId)).summary ?? "";
      expect(page.split(said).length - 1, page).toBe(1);
      expect(page).not.toContain("ready to continue");
      // GitHub answers again and still shows her pull request waiting: the wait names it.
      bob.githubOn();
      await bob.rt.statusBoard.readBoard(await bob.rt.store.project.mustGet(made.id));
      expect((await bob.client.projectSummary(made.id)).next).toContain(
        `"${title}" waits for ada's pull request #${adaPr.number} to be merged.`,
      );
    } finally {
      await settleSessions(ada.rt);
      await settleSessions(bob.rt);
      await two.close();
    }
  }, 300_000);
  it("memory (the same-work wait, W8f-left-3's sibling): Bob's pull request for 'Write the about page in about.md' waits for his Merge and Ada's same task waits for it; her board's last read is older than its 14 days and her GitHub stops answering; her next Start (another task ready) leaves the same task in words: no specialist call for it, its spend unchanged, after a restart too", async () => {
    const two = await composeTwo({ host: "memory" });
    const { ada, bob } = two;
    try {
      const made = await teamSite(two);
      const title = "Write the about page in about.md";
      const made_ = { title, outcome: `${title} is done`, riskTier: 1, specialist: "coder" };
      await bob.client.createTask(made.id, made_);
      const adaTask = await ada.client.createTask(made.id, made_);
      await startAndWait(bob, made.id, async () => "bob's session");
      await bob.rt.statusBoard.settled();
      const bobPr = (await two.pullRequests()).find(
        (p) => p.authorLogin === "bob" && p.title === title,
      );
      if (!bobPr) throw new Error("no pull request of bob's");
      const statuses = async () =>
        (await ada.client.tasks(made.id))
          .map((t) => `${t.title}=${t.status} (${t.display?.label})`)
          .join(", ");
      // Her runs of that task (its brief carries his line about it as data in her other runs).
      const adaCalls = async () =>
        (await ada.rt.store.run.list({ task_id: adaTask.id } as never)).filter(
          (r) => r.specialist === "coder",
        ).length;
      // Her first Start runs another task (her computer knows the repository from then on) and
      // leaves the same one to his pull request.
      await ada.client.createTask(made.id, {
        title: "Write the news page in news.md",
        outcome: "news.md holds the news",
        riskTier: 1,
        specialist: "coder",
      });
      await startAndWait(ada, made.id, statuses);
      expect(await adaCalls(), await statuses()).toBe(0);
      await ada.client.createTask(made.id, {
        title: "Write the team list in team.md",
        outcome: "team.md lists the team",
        riskTier: 1,
        specialist: "coder",
      });
      // A restart, then her last read is older than 14 days and GitHub stops answering her.
      await ada.restart();
      const boardFile = (ada.rt.statusBoard as unknown as { file(id: string): string }).file(
        made.id,
      );
      const board = JSON.parse(readFileSync(boardFile, "utf8")) as {
        lastRead?: { announced?: { seenAt: string }[] } | null;
      };
      const old = new Date(Date.now() - 15 * 24 * 60 * 60_000).toISOString();
      for (const line of board.lastRead?.announced ?? []) line.seenAt = old;
      writeFileSync(boardFile, JSON.stringify(board));
      ada.githubOff();
      const sessionId = await startAndWait(ada, made.id, statuses);
      const said = `"${title}" waits for another Forerunner's pull request, which does the same work.`;
      const lines = (await ada.client.sessionEvents(sessionId))
        .filter((e) => e.audience === "person")
        .map((e) => e.text);
      expect(
        lines.filter((l) => l === said),
        lines.join("\n"),
      ).toHaveLength(1);
      expect(await adaCalls(), await statuses()).toBe(0);
      const page = (await ada.client.session(sessionId)).summary ?? "";
      expect(page.split(said).length - 1, page).toBe(1);
      expect(page).not.toContain("ready to continue");
      // GitHub answers again and still shows his pull request waiting: the wait names it.
      ada.githubOn();
      await ada.rt.statusBoard.readBoard(await ada.rt.store.project.mustGet(made.id));
      expect((await ada.client.projectSummary(made.id)).next).toContain(
        `"${title}" waits for bob's pull request #${bobPr.number}, which does the same work.`,
      );
    } finally {
      await settleSessions(ada.rt);
      await settleSessions(bob.rt);
      await two.close();
    }
  }, 300_000);
});

/**
 * w8g-github-work, wave 8 (W8f-left-4, never cut: a false sentence the person reads): a ready task
 * another Forerunner's work holds says so on its Tasks row and in its drawer (GET
 * /projects/:id/tasks and GET /tasks/:id), in Next's exact words, read from the board's last good
 * read (no GitHub call), with no "it runs at your next Start" (no readyClause). Before, its row
 * read "Ready" with Pause and Cancel and Pause's line said it runs at your next Start.
 */
describe("w8g-github-work, wave 8: a task the other's pull request holds says so on its Tasks row and drawer (W8f-left-4)", () => {
  it("memory: Bob's pull request for 'Write the about page in about.md' waits for his Merge; Ada's same task reads 'Waits for bob's pull request #N' with Next's sentence on GET /projects/:id/tasks and GET /tasks/:id, no readyClause, also after her restart; once his pull request is merged and read, it says the work is done in his merged pull request (W8f-left-2), never Ready", async () => {
    const two = await composeTwo({ host: "memory" });
    const { ada, bob } = two;
    try {
      const host = two.memory;
      if (!host) throw new Error("memory host");
      const made = await teamSite(two);
      const title = "Write the about page in about.md";
      const spec = { title, outcome: `${title} is done`, riskTier: 1, specialist: "coder" };
      await bob.client.createTask(made.id, spec);
      const task = await ada.client.createTask(made.id, spec);
      await startAndWait(bob, made.id, async () => "bob's session");
      await bob.rt.statusBoard.settled();
      const bobPr = (await two.pullRequests()).find(
        (p) => p.authorLogin === "bob" && p.title === title,
      );
      if (!bobPr) throw new Error("no pull request of bob's");
      await ada.rt.statusBoard.readBoard(await ada.rt.store.project.mustGet(made.id));
      const said = `"${title}" waits for bob's pull request #${bobPr.number}, which does the same work.`;
      const expectHeld = async () => {
        const row = (await ada.client.tasks(made.id)).find((t) => t.id === task.id);
        expect({
          status: row?.status,
          key: row?.display?.key,
          label: row?.display?.label,
          detail: row?.display?.detail,
          readyClause: row?.readyClause ?? null,
        }).toEqual({
          status: "ready",
          key: "held",
          label: `Waits for bob's pull request #${bobPr.number}`,
          detail: said,
          readyClause: null,
        });
        const detail = await ada.client.task(task.id);
        expect(detail.task.display?.label).toBe(`Waits for bob's pull request #${bobPr.number}`);
        expect(detail.task.display?.detail).toBe(said);
        expect((await ada.client.projectSummary(made.id)).next).toEqual([said]);
      };
      await expectHeld();
      await ada.restart();
      await expectHeld();
      // His pull request is merged on GitHub; her next read no longer sees it waiting.
      // w8h-github-work-rest (W8f-left-2, design change): the same work is now in main, so the
      // row no longer waits for it and never reads Ready for a Start that would pay for it again:
      // it says the work is done in his merged pull request and offers Mark done.
      await host.asLogin("bob").mergePullRequest(two.repo, bobPr.number);
      await ada.rt.statusBoard.readBoard(await ada.rt.store.project.mustGet(made.id));
      const after = (await ada.client.tasks(made.id)).find((t) => t.id === task.id);
      expect({
        key: after?.display?.key,
        label: after?.display?.label,
        detail: after?.display?.detail,
        mergedPr: after?.display?.mergedPr,
      }).toEqual({
        key: "held",
        label: `Done in bob's merged pull request #${bobPr.number}`,
        detail: `"${title}" is done in bob's merged pull request #${bobPr.number}: mark it done in Tasks.`,
        mergedPr: bobPr.number,
      });
      expect(after?.display?.detail).not.toBe(said);
    } finally {
      await settleSessions(ada.rt);
      await settleSessions(bob.rt);
      await two.close();
    }
  }, 300_000);
});

/**
 * w8g-github-work, wave 8 (fixup, the review's blocking finding on B5): work kept because GitHub
 * did not answer whose review waited for room. Before, a Start once GitHub answered opened its
 * pull request, and the later review-only pass that accepted it skipped the merge step: the row
 * read "Done", no "waits for you to merge it" line was written and no merge record pinned the
 * head the review read, so no merge mode ever merged it.
 */
describe("w8g-github-work, wave 8: kept work whose review waited is merged as any accepted work (W8f-left-1, review B5)", () => {
  const OFFLINE = "Write the offline note in offline.md";
  const TEAM = "Write the team list in team.md";
  const person = (events: { audience?: string; text: string }[]) =>
    events.filter((e) => e.audience === "person").map((e) => e.text);
  const leftOpen = (n: number) =>
    `Pull request #${n} waits for you to merge it: press Merge on the Overview.`;
  /** The head of the pull request's branch on GitHub (the stand-in's repository). */
  const headOnGitHub = async (two: TwoHomes, branch: string) => {
    const info = await two.memory?.getRepo(two.repo);
    return execFileSync(
      "git",
      ["--git-dir", info?.cloneUrl ?? "", "rev-parse", `refs/heads/${branch}`],
      {
        encoding: "utf8",
      },
    ).trim();
  };

  /**
   * The two homes, Bob's daemon with helpers off (`FORERUNNER_HELPERS=0`): the budget below is
   * sized for a coder without helpers. Since HL-22 helpers are offered by default and the coder's
   * Helpers section and ask_helper make each call's worst case dearer, so at $0.012 the run
   * stopped at its budget before its work was kept; this case is about kept work, not helpers.
   */
  const homesForKeptWork = () =>
    composeTwo({ host: "memory", daemonEnv: { bob: { FORERUNNER_HELPERS: "0" } } });

  /**
   * Bob's task with a budget of its own ($0.012) that lets the coder's run go and leaves too
   * little for its review; GitHub stops answering while the coder works. The paid work is kept
   * on his computer and the review waits for room (its card); then his computer restarts. The
   * budget is the store's row, as an earlier version kept one: a budget typed now is whole cents,
   * and none of those leaves this room (at $0.01 and $0.02 the coder pauses before it is done, at
   * $0.03 there is room for its review too).
   */
  async function keptWithReviewWaiting(two: TwoHomes) {
    const { bob } = two;
    const made = await teamSite(two);
    const task = await bob.client.createTask(made.id, {
      title: OFFLINE,
      outcome: "offline.md holds one line",
      riskTier: 1,
      specialist: "coder",
    });
    await bob.rt.store.task.patch(task.id, { budget_usd_micro: 12_000 });
    const statuses = async () =>
      (await bob.client.tasks(made.id))
        .map((t) => `${t.title}=${t.status} (${t.display?.label})`)
        .join(", ");
    const isWork = (r: ModelRequest) =>
      detectRole(r).role === "specialist" && JSON.stringify(r.messages).includes(OFFLINE);
    const workCalls = () => bob.modelCalls.filter(isWork).length;
    const held = bob.holdModelCalls(isWork);
    const agent = await principalOf(bob.client);
    const started = await bob.client.startSession({ agentId: agent.id, projectId: made.id });
    const sessionId = started.session?.id ?? "";
    await held.waiting;
    bob.githubOff();
    held.release();
    await until(
      "Bob's session to end",
      async () => (await bob.client.session(sessionId)).status !== "running",
      statuses,
    );
    await settleSessions(bob.rt);
    const lines = person(await bob.client.sessionEvents(sessionId));
    expect(
      lines.filter((l) => l === prWaitsLine(OFFLINE)),
      lines.join("\n"),
    ).toHaveLength(1);
    const me = await bob.client.me();
    const cardOf = async () =>
      (await bob.client.inbox(me.id)).requests.find(
        (r) => r.taskId === task.id && r.status === "open",
      );
    expect((await cardOf())?.body, await statuses()).toBe(
      "The work is done; its review waits for room in the budget.",
    );
    expect((await bob.rt.store.task.mustGet(task.id)).pr_url ?? null).toBeNull();
    expect((await two.pullRequests()).filter((p) => p.authorLogin === "bob")).toEqual([]);
    const calls = workCalls();
    expect(calls).toBeGreaterThan(0);
    // The kept work and its waiting review stay across a restart.
    await bob.restart();
    expect((await cardOf())?.status, await statuses()).toBe("open");
    /** Continue on the card, as the Inbox sends it; then Bob's Start runs the review. */
    const continueAndStart = async () => {
      const card = await cardOf();
      const label = card?.choices?.[0]?.label ?? "";
      expect(label).toMatch(/^Continue \(\$\d+\.\d\d more\)$/);
      const sessionsNow = async () => bob.client.sessions({ projectId: made.id });
      const before = new Set((await sessionsNow()).map((s) => s.id));
      await bob.client.answerRequest(card?.id ?? "", {
        version: card?.version ?? 0,
        answer: label,
      });
      await settleSessions(bob.rt);
      if ((await bob.rt.store.task.mustGet(task.id)).status === "ready")
        await startAndWait(bob, made.id, statuses);
      const ran = (await sessionsNow()).filter((s) => !before.has(s.id));
      expect(ran, await statuses()).toHaveLength(1);
      return ran[0]?.id ?? "";
    };
    return { made, task, statuses, workCalls, calls, continueAndStart };
  }

  it("memory: GitHub answers again and Bob's Start (another task ready) opens the kept work's pull request; his Continue and Start then review it with no specialist call, and the accept goes on to the merge step: its row reads 'Accepted · waiting for you to merge', the log says it waits for his merge, and the merge record holds the head the review read", async () => {
    const two = await homesForKeptWork();
    const { bob } = two;
    try {
      const k = await keptWithReviewWaiting(two);
      bob.githubOn();
      await bob.client.createTask(k.made.id, {
        title: TEAM,
        outcome: "team.md lists the team",
        riskTier: 1,
        specialist: "coder",
      });
      const second = await startAndWait(bob, k.made.id, k.statuses);
      const opened = (await two.pullRequests()).filter(
        (p) => p.authorLogin === "bob" && p.title === OFFLINE,
      );
      expect(
        opened.map((p) => p.state),
        await k.statuses(),
      ).toEqual(["open"]);
      const number = opened[0]?.number ?? 0;
      const said = person(await bob.client.sessionEvents(second));
      expect(
        said.filter((l) => l === prOpenedLine(OFFLINE, number)),
        said.join("\n"),
      ).toHaveLength(1);
      // Its review still waits: the pull request alone never merges it.
      expect((await bob.rt.store.task.mustGet(k.task.id)).status).toBe("needs_human");
      expect(said).not.toContain(leftOpen(number));

      const third = await k.continueAndStart();
      const lines = person(await bob.client.sessionEvents(third));
      expect(lines, lines.join("\n")).toContain(
        `The critic reviews "${OFFLINE}": its work was done in an earlier session.`,
      );
      expect(
        lines.filter((l) => l === leftOpen(number)),
        lines.join("\n"),
      ).toHaveLength(1);
      expect(k.workCalls()).toBe(k.calls);
      const row = (await bob.client.tasks(k.made.id)).find((t) => t.id === k.task.id);
      expect({ status: row?.status, label: row?.display?.label }, await k.statuses()).toEqual({
        status: "done",
        label: "Accepted · waiting for you to merge",
      });
      // The merge record pins the head the review read: the one on GitHub.
      const pr = (await two.pullRequests()).find((p) => p.number === number);
      const record = await bob.rt.store.mergeRecord.forTask(k.task.id);
      expect({ url: record?.pr_url, head: record?.reviewed_head_sha }).toEqual({
        url: (await bob.rt.store.task.mustGet(k.task.id)).pr_url,
        head: await headOnGitHub(two, pr?.head.ref ?? ""),
      });
      expect((await bob.client.projectSummary(k.made.id)).next ?? []).not.toContain(
        prWaitsNext(OFFLINE),
      );
    } finally {
      await settleSessions(two.ada.rt);
      await settleSessions(two.bob.rt);
      await two.close();
    }
  }, 300_000);

  it("memory: GitHub still does not answer at the review-only pass; the accepted work keeps its wait (row, Next) and no pull request; once GitHub answers, Bob's next Start opens it with no specialist call and goes on to the merge step", async () => {
    const two = await homesForKeptWork();
    const { bob } = two;
    try {
      const k = await keptWithReviewWaiting(two);
      const review = await k.continueAndStart();
      const lines = person(await bob.client.sessionEvents(review));
      expect(lines, lines.join("\n")).toContain(
        `The critic reviews "${OFFLINE}": its work was done in an earlier session.`,
      );
      const rowOf = async () => (await bob.client.tasks(k.made.id)).find((t) => t.id === k.task.id);
      const waiting = await rowOf();
      expect(
        { status: waiting?.status, label: waiting?.display?.label },
        await k.statuses(),
      ).toEqual({ status: "done", label: PR_WAITS_LABEL });
      expect((await bob.client.projectSummary(k.made.id)).next).toContain(prWaitsNext(OFFLINE));
      expect((await two.pullRequests()).filter((p) => p.authorLogin === "bob")).toEqual([]);
      expect(await bob.rt.store.mergeRecord.forTask(k.task.id)).toBeUndefined();
      await bob.restart();
      expect((await rowOf())?.display?.label, await k.statuses()).toBe(PR_WAITS_LABEL);

      bob.githubOn();
      await bob.client.createTask(k.made.id, {
        title: TEAM,
        outcome: "team.md lists the team",
        riskTier: 1,
        specialist: "coder",
      });
      const next = await startAndWait(bob, k.made.id, k.statuses);
      const opened = (await two.pullRequests()).filter(
        (p) => p.authorLogin === "bob" && p.title === OFFLINE,
      );
      expect(
        opened.map((p) => p.state),
        await k.statuses(),
      ).toEqual(["open"]);
      const number = opened[0]?.number ?? 0;
      const said = person(await bob.client.sessionEvents(next));
      expect(
        said.filter((l) => l === prOpenedLine(OFFLINE, number) || l === leftOpen(number)),
        said.join("\n"),
      ).toEqual([prOpenedLine(OFFLINE, number), leftOpen(number)]);
      expect(k.workCalls()).toBe(k.calls);
      const row = await rowOf();
      expect({ status: row?.status, label: row?.display?.label }, await k.statuses()).toEqual({
        status: "done",
        label: "Accepted · waiting for you to merge",
      });
      expect((await bob.rt.store.mergeRecord.forTask(k.task.id))?.reviewed_head_sha).toBe(
        await headOnGitHub(two, opened[0]?.head.ref ?? ""),
      );
    } finally {
      await settleSessions(two.ada.rt);
      await settleSessions(two.bob.rt);
      await two.close();
    }
  }, 300_000);
});

/**
 * w8f-feed-tail, wave 8 (W8g-ghw2-lapsed, never cut: a false sentence the person reads): while
 * GitHub cannot be read and the last good read's line has lapsed (older than its 14 days), the
 * runner keeps a task's same-work or needs-files wait (W8f-left-3: a Start leaves it). Before,
 * the Tasks row, the Overview's Next and the header read "Ready", inviting a Start that leaves the
 * task ("Session over: 1 not started."): the screens read only fresh lines and had no record
 * that the last read failed. The status board now keeps that mark (status-issue.json, so a
 * restart keeps it), and while it is set the kept wait is said in Next's words without the login
 * and the number. A read that works clears it.
 *
 * w8i-redo-tests (W8g-feed2-tests): the failing read and the lapse come as they do for the
 * person: the clock the test controls moves past the 14 days a line stays fresh (the homes' and
 * the stand-in GitHub's clocks read Date, so the line lapses by GitHub's own time) and the read
 * is the feed's pass (`tick()`) or the Start dialog's check. Before, the cases called
 * `statusBoard.readBoard` directly and rewrote the board's status-issue.json to age the line.
 */
describe("w8f-feed-tail, wave 8: a kept wait is said, not 'Ready', while GitHub cannot be read (W8g-ghw2-lapsed)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  /** More than the 14 days a line stays fresh pass with no read (`ACTIVE_WINDOW_MS`). */
  const daysPass = () => {
    vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true });
    vi.setSystemTime(Date.now() + ACTIVE_WINDOW_MS + 24 * 60 * 60_000);
  };
  /** The feed's idle interval passes, so its next pass (or a Start's check) reads again. */
  const intervalPassed = () => {
    vi.setSystemTime(Date.now() + FEED_IDLE_POLL_MS + 1000);
  };
  /**
   * The other person's Forerunner writes its status comment again today (as it does whenever it
   * works on the project): GitHub dates the comment now, so its lines are fresh by GitHub's time.
   */
  const writesAgainToday = async (two: TwoHomes, login: string) => {
    const host = two.memory;
    if (!host) throw new Error("memory host");
    const as = host.asLogin(login);
    let wrote = 0;
    for (const issue of await host.listIssues(two.repo, { state: "all" }))
      for (const c of (await host.listIssueComments(two.repo, issue.number)).comments)
        if (c.author === login) {
          await as.updateIssueComment(two.repo, c.id, c.body);
          wrote++;
        }
    expect(wrote, `${login}'s status comments`).toBeGreaterThan(0);
  };
  /** What the person reads of the task: its row and drawer, Next and the header's Ready line. */
  const shown = async (home: Home, projectId: string, taskId: string) => {
    const row = (await home.client.tasks(projectId)).find((t) => t.id === taskId);
    const drawer = await home.client.task(taskId);
    return {
      status: row?.status,
      label: row?.display?.label,
      detail: row?.display?.detail,
      drawer: drawer.task.display?.detail,
      readyClause: row?.readyClause ?? null,
      next: (await home.client.projectSummary(projectId)).next,
      header: (await home.client.project(projectId)).statusLine?.text,
    };
  };

  it("memory (the same work): Ada's same task waits for bob's pull request; her last read lapses and GitHub stops answering her: her row, drawer, Next and header say it waits for another Forerunner's pull request (never 'Ready'), after a restart too; once GitHub answers, they name bob's pull request again", async () => {
    const two = await composeTwo({ host: "memory" });
    const { ada, bob } = two;
    try {
      const made = await teamSite(two);
      const title = "Write the about page in about.md";
      const spec = { title, outcome: `${title} is done`, riskTier: 1, specialist: "coder" };
      await bob.client.createTask(made.id, spec);
      const task = await ada.client.createTask(made.id, spec);
      await startAndWait(bob, made.id, async () => "bob's session");
      await bob.rt.statusBoard.settled();
      const bobPr = (await two.pullRequests()).find(
        (p) => p.authorLogin === "bob" && p.title === title,
      );
      if (!bobPr) throw new Error("no pull request of bob's");
      const statuses = async () =>
        (await ada.client.tasks(made.id))
          .map((t) => `${t.title}=${t.status} (${t.display?.label})`)
          .join(", ");
      // Her Start leaves the same task to his pull request: the wait is kept on the task.
      await ada.client.createTask(made.id, {
        title: "Write the news page in news.md",
        outcome: "news.md holds the news",
        riskTier: 1,
        specialist: "coder",
      });
      await startAndWait(ada, made.id, statuses);
      const named = `"${title}" waits for bob's pull request #${bobPr.number}, which does the same work.`;
      expect((await shown(ada, made.id, task.id)).next, await statuses()).toEqual([named]);
      // Fifteen days pass (her last good read's line lapses by GitHub's time) and GitHub stops
      // answering her: her feed's next pass cannot read the project.
      daysPass();
      ada.githubOff();
      await ada.rt.githubFeed.tick();
      await ada.rt.githubFeed.settled();
      const said = `"${title}" waits for another Forerunner's pull request, which does the same work.`;
      const kept = {
        status: "ready",
        label: "Waits for another Forerunner's pull request",
        detail: said,
        drawer: said,
        readyClause: null,
        next: [said],
        header: "Ready: 1 task waits for another Forerunner's pull request",
      };
      expect(await shown(ada, made.id, task.id), await statuses()).toEqual(kept);
      // The feed's pass read, and could not reach GitHub (the mark the screens read).
      expect(ada.rt.statusBoard.lastReadFailed(made.id)).toBe(true);
      // A restart keeps the mark (GitHub still does not answer).
      await ada.restart();
      expect(await shown(ada, made.id, task.id), await statuses()).toEqual(kept);
      // GitHub answers again and Bob's Forerunner works on the project today (its status comment
      // still says his pull request waits): her feed's next pass reads it and the wait names it.
      ada.githubOn();
      await writesAgainToday(two, "bob");
      intervalPassed();
      await ada.rt.githubFeed.tick();
      await ada.rt.githubFeed.settled();
      expect(ada.rt.statusBoard.lastReadFailed(made.id)).toBe(false);
      const back = await shown(ada, made.id, task.id);
      expect({ label: back.label, next: back.next, header: back.header }).toEqual({
        label: `Waits for bob's pull request #${bobPr.number}`,
        next: [named],
        header: `Ready: 1 task waits for bob's pull request #${bobPr.number}`,
      });
    } finally {
      await settleSessions(ada.rt);
      await settleSessions(bob.rt);
      await two.close();
    }
  }, 300_000);

  it("memory (the other's files): Bob's task waits for ada's pull request's index.html; his last read lapses and GitHub stops answering him: his row, drawer, Next and header say it waits for another Forerunner's pull request to be merged (never 'Ready'), after a restart too; a read that works clears the mark", async () => {
    const two = await composeTwo({ host: "memory" });
    const { ada, bob } = two;
    try {
      const made = await teamSite(two);
      const adaTitle = "Build the page in index.html";
      await ada.client.createTask(made.id, {
        title: adaTitle,
        outcome: `${adaTitle} is done`,
        riskTier: 1,
        specialist: "coder",
      });
      await startAndWait(ada, made.id, async () => "ada's session");
      await ada.rt.statusBoard.settled();
      const adaPr = (await two.pullRequests()).find(
        (p) => p.authorLogin === "ada" && p.title === adaTitle,
      );
      if (!adaPr) throw new Error("no pull request of ada's");
      const title = "Show a random quote on every load in script.js";
      const task = await bob.client.createTask(made.id, {
        title,
        outcome: "index.html loads script.js, which shows a random quote on every load",
        riskTier: 1,
        specialist: "coder",
      });
      const statuses = async () =>
        (await bob.client.tasks(made.id))
          .map((t) => `${t.title}=${t.status} (${t.display?.label})`)
          .join(", ");
      await startAndWait(bob, made.id, statuses);
      const named = `"${title}" waits for ada's pull request #${adaPr.number} to be merged.`;
      expect((await shown(bob, made.id, task.id)).next, await statuses()).toEqual([named]);
      // Fifteen days pass and GitHub stops answering him; he opens the Start dialog, whose check
      // reads the project first (W8h-ghw3-dialogstale) and cannot.
      daysPass();
      bob.githubOff();
      const check = await bob.client.startCheck(made.id);
      await bob.rt.githubFeed.settled();
      // The dialog offers nothing of the task to run: it is kept waiting.
      expect(check.runnable.map((t) => t.taskId)).not.toContain(task.id);
      const said = `"${title}" waits for another Forerunner's pull request to be merged.`;
      const kept = {
        status: "ready",
        label: "Waits for another Forerunner's pull request",
        detail: said,
        drawer: said,
        readyClause: null,
        next: [said],
        header: "Ready: 1 task waits for another Forerunner's pull request",
      };
      expect(await shown(bob, made.id, task.id), await statuses()).toEqual(kept);
      // The dialog's check read, and could not reach GitHub (the mark the screens read).
      expect(bob.rt.statusBoard.lastReadFailed(made.id)).toBe(true);
      await bob.restart();
      expect(await shown(bob, made.id, task.id), await statuses()).toEqual(kept);
      // GitHub answers again and Ada's Forerunner works on the project today; his Start dialog's
      // check reads it: the mark is cleared and the wait names her pull request.
      bob.githubOn();
      await writesAgainToday(two, "ada");
      intervalPassed();
      await bob.client.startCheck(made.id);
      await bob.rt.githubFeed.settled();
      expect(bob.rt.statusBoard.lastReadFailed(made.id)).toBe(false);
      expect((await shown(bob, made.id, task.id)).next).toEqual([named]);
    } finally {
      await settleSessions(ada.rt);
      await settleSessions(bob.rt);
      await two.close();
    }
  }, 300_000);
});

/**
 * w8f-feed-tail, wave 8 (W8f-left-20, never cut: a false sentence the person reads): before,
 * Ada's feed read a project only when a screen had shown it, it was worked on together, or its
 * last read had another writer; her own project, never opened since Bob joined, was never read,
 * so her Overview's Next said '"X": Ready' and her header 'Ready: 1 task waits for your Start'
 * while Bob's pull request already held the work (a Start then did nothing). Now every project
 * with a repository is read at the feed's start and at the idle interval. Through Ada's client,
 * her Overview never opened, on the clock the test controls.
 */
describe("w8f-feed-tail, wave 8: the other's pull request is named before anything is shown (W8f-left-20)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  it("memory: Ada never opens her project; her feed's pass reads it with no other writer yet; Bob's pull request for the same task opens; at her next pass after the idle interval her Next and header name his pull request, never 'Ready' for a Start", async () => {
    const two = await composeTwo({ host: "memory" });
    const { ada, bob } = two;
    try {
      const made = await teamSite(two);
      const intervalPassed = intervalPasses();
      const title = "Write the about page in about.md";
      const spec = { title, outcome: `${title} is done`, riskTier: 1, specialist: "coder" };
      await ada.client.createTask(made.id, spec);
      await bob.client.createTask(made.id, spec);
      // Her feed's pass while nothing of Bob's is on GitHub yet (her app is open, idle).
      const adaWrites = two.writesBy("ada").length;
      const adaCalls = ada.modelCalls.length;
      await ada.rt.githubFeed.tick();
      await startAndWait(bob, made.id, async () => "bob's session");
      await bob.rt.statusBoard.settled();
      const bobPr = (await two.pullRequests()).find(
        (p) => p.authorLogin === "bob" && p.title === title,
      );
      if (!bobPr) throw new Error("no pull request of bob's");
      // Her next pass, one idle interval later.
      await intervalPassed();
      await ada.rt.githubFeed.tick();
      const saw = async () =>
        JSON.stringify({
          next: (await ada.client.projectSummary(made.id)).next,
          header: (await ada.client.project(made.id)).statusLine?.text,
        });
      expect((await ada.client.projectSummary(made.id)).next, await saw()).toEqual([
        `"${title}" waits for bob's pull request #${bobPr.number}, which does the same work.`,
      ]);
      expect((await ada.client.project(made.id)).statusLine?.text, await saw()).toBe(
        `Ready: 1 task waits for bob's pull request #${bobPr.number}`,
      );
      // Reading GitHub wrote nothing and called no model on her side.
      expect(two.writesBy("ada").slice(adaWrites)).toEqual([]);
      expect(ada.modelCalls.length).toBe(adaCalls);
    } finally {
      await settleSessions(ada.rt);
      await settleSessions(bob.rt);
      await two.close();
    }
  }, 300_000);
});

/**
 * w8f-feed-tail, wave 8 (W8e-left-58, W8e-left-57's request-log case): the feed's reads are
 * cheap and only where they are wanted. On the stand-in GitHub's request log: Ada's feed reading
 * her project again with nothing changed gets GitHub's 304 for the pulls list (with the
 * If-None-Match; before, the pulls list was an unconditional GET every time), and once she turns
 * the project's status issue off, neither her Overview's 'On GitHub' block (the view) nor her
 * feed's pass reads anything of the repository for it (before, the view read at every look).
 */
describe("w8f-feed-tail, wave 8: the feed's reads are conditional, and none with the switch off (W8e-left-58)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  it("http: Ada's feed reads her project twice: the second pulls list is a 304 with the If-None-Match; with the status issue off, a view and a pass read nothing of team/shared", async () => {
    const two = await composeTwo({ host: "http" });
    const { ada } = two;
    try {
      const http = two.http;
      if (!http) throw new Error("http host");
      const made = await teamSite(two);
      const intervalPassed = intervalPasses();
      const adaReads = () =>
        http
          .requests()
          .filter(
            (r) =>
              r.auth?.login === "ada" &&
              r.method === "GET" &&
              r.path.startsWith("/repos/team/shared"),
          );
      const pulls = () => adaReads().filter((r) => r.path === "/repos/team/shared/pulls");
      await ada.rt.githubFeed.tick();
      const afterFirst = pulls().length;
      expect(afterFirst).toBeGreaterThan(0);
      await intervalPassed();
      await ada.rt.githubFeed.tick();
      const second = pulls().slice(afterFirst);
      expect(
        second.map((r) => [r.status, !!r.ifNoneMatch]),
        JSON.stringify(second),
      ).toEqual([[304, true]]);
      // She turns the project's status issue off (Settings): nothing is read for it any more.
      const off = await ada.client.executeCommands({
        commands: [
          { name: "settings.set", params: { key: "status_issue", value: false, project: made.id } },
        ],
        source: "ui",
      });
      expect(off.status).toBe("done");
      const before = adaReads().length;
      await intervalPassed();
      await ada.client.onGitHub(made.id);
      await ada.rt.githubFeed.tick();
      // Any read the view started has ended (none should have started).
      await ada.rt.githubFeed.settled();
      expect(adaReads().slice(before)).toEqual([]);
    } finally {
      await settleSessions(two.ada.rt);
      await settleSessions(two.bob.rt);
      await two.close();
    }
  }, 300_000);
});

/**
 * w8f-feed-tail, wave 8 (W8e-left-57, W8-feed-4's acceptance): on the stand-in GitHub's request
 * log, Ada's feed reading a project whose status issue Bob writes to: her second pass with
 * nothing changed gets GitHub's 304 for every read (the issue, its comments, Bob's permission and
 * the pulls list), each with its If-None-Match; and after her Quit nothing of her feed reads
 * GitHub (a pass or a view asked of the closed feed reads nothing); her next start reads again.
 * Before, 'nothing of the poller runs after Quit' was a unit case only, and no test read the log
 * for the 304s.
 */
describe("w8f-feed-tail, wave 8: the feed's repeated reads are 304s, and none after Quit (W8e-left-57)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  it("http: after Bob's session wrote his status comment, Ada's second pass reads the issue (her board lists the open issues: it never wrote one), the comments, his permission and the pulls list as 304s; after her Quit a pass and a view read nothing; her next start reads again", async () => {
    const two = await composeTwo({ host: "http" });
    const { ada, bob } = two;
    try {
      const http = two.http;
      if (!http) throw new Error("http host");
      const made = await teamSite(two);
      await bob.client.createTask(made.id, {
        title: "Write the team page in team.md",
        outcome: "team.md lists the team",
        riskTier: 1,
        specialist: "coder",
      });
      await startAndWait(bob, made.id, async () => "bob's session");
      await bob.rt.statusBoard.settled();
      const intervalPassed = intervalPasses();
      const adaGets = () =>
        http
          .requests()
          .filter(
            (r) =>
              r.auth?.login === "ada" &&
              r.method === "GET" &&
              r.path.startsWith("/repos/team/shared"),
          );
      await ada.rt.githubFeed.tick();
      await ada.rt.githubFeed.settled();
      const first = adaGets().length;
      await intervalPassed();
      await ada.rt.githubFeed.tick();
      const second = adaGets().slice(first);
      const kinds = (r: { path: string }) =>
        /\/issues\/\d+\/comments$/.test(r.path)
          ? "comments"
          : /\/issues(\/\d+)?$/.test(r.path)
            ? "issue"
            : /\/collaborators\/bob\/permission$/.test(r.path)
              ? "permission"
              : r.path.endsWith("/pulls")
                ? "pulls"
                : r.path;
      const seen = JSON.stringify(second.map((r) => [kinds(r), r.status, !!r.ifNoneMatch]));
      expect(new Set(second.map(kinds)), seen).toEqual(
        new Set(["issue", "comments", "permission", "pulls"]),
      );
      for (const r of second)
        expect([kinds(r), r.status, !!r.ifNoneMatch], seen).toEqual([kinds(r), 304, true]);
      // Quit: nothing of her feed reads GitHub after it.
      const feed = ada.rt.githubFeed;
      const project = await ada.rt.store.project.mustGet(made.id);
      await ada.quit();
      const atQuit = adaGets().length;
      await intervalPassed();
      await feed.tick();
      await feed.view(project);
      await feed.settled();
      expect(adaGets().slice(atQuit)).toEqual([]);
      // She starts the app again: its feed reads at its start.
      await ada.start();
      await intervalPassed();
      await ada.rt.githubFeed.tick();
      expect(adaGets().length).toBeGreaterThan(atQuit);
    } finally {
      await settleSessions(two.ada.rt);
      await settleSessions(two.bob.rt);
      await two.close();
    }
  }, 300_000);
});

/**
 * w8f-feed-tail, wave 8 (W8e-left-60; design §5: "you" only for the person looking): one person
 * on two computers (two installs of the GitHub login ada, `logins: { bob: "ada" }`). Before, each
 * computer's 'On GitHub' block named the other "ada's Forerunner" ('... waits for ada to merge
 * it.'), and its pull request rows said "ada's Forerunner opened #3; ada merges it." on Ada's own
 * screen. Now the other install is "Your other computer", its pull request 'Your other computer
 * opened #3; merge it there.', information only (no Merge: its task is that computer's), and no
 * Updates line is told about it.
 */
describe("w8f-feed-tail, wave 8: your own other computer is named as yours (W8e-left-60)", () => {
  it("memory, ada on both homes: each home's block names the other 'Your other computer' with its pull request waiting for you to merge it there, each pull request row says 'Your other computer opened #N; merge it there.' with no Merge, no Updates line about it, and neither home writes to the other's pull request", async () => {
    const two = await composeTwo({ host: "memory", logins: { bob: "ada" } });
    const { ada, bob } = two;
    try {
      const host = two.memory;
      if (!host) throw new Error("memory host");
      const made = await teamSite(two);
      const titles = {
        ada: "Write the about page in about.md",
        bob: "Write the news page in news.md",
      };
      for (const home of [ada, bob]) {
        await home.client.createTask(made.id, {
          title: titles[home.key],
          outcome: `${titles[home.key]} is done`,
          riskTier: 1,
          specialist: "coder",
        });
        await startAndWait(home, made.id, async () => `${home.humanName}'s session`);
        await home.rt.statusBoard.settled();
      }
      const prs = await two.pullRequests();
      const numberOf = (title: string) => {
        const pr = prs.find((p) => p.title === title && p.authorLogin === "ada");
        if (!pr) throw new Error(`no pull request "${title}"`);
        return pr.number;
      };
      const n = { ada: numberOf(titles.ada), bob: numberOf(titles.bob) };
      const writesBefore = host.writes.length;
      for (const [home, other] of [
        [ada, bob],
        [bob, ada],
      ] as const) {
        const project = await home.rt.store.project.mustGet(made.id);
        await home.rt.githubFeed.poll(project);
        const block = await home.client.onGitHub(made.id);
        expect(block.writers.map((w) => w.name)).toEqual(["Your other computer"]);
        const lines = block.writers[0]?.lines.map((l) => l.text) ?? [];
        expect(lines, JSON.stringify(lines)).toContain(
          `#${n[other.key]} "${titles[other.key]}" waits for you to merge it on your other computer.`,
        );
        expect(lines.join("\n")).not.toMatch(/ada's Forerunner|waits for ada/);
        const rows = (await home.client.projectPullRequests(made.id)).waiting.filter(
          (r) => r.kind === "other",
        );
        expect(
          rows.map((r) => ({
            number: r.number,
            yours: r.yours,
            sentence: r.merge?.sentence,
            canMerge: r.merge?.canMerge,
          })),
        ).toEqual([
          {
            number: n[other.key],
            yours: true,
            sentence: `Your other computer opened #${n[other.key]}; merge it there.`,
            canMerge: false,
          },
        ]);
        // No Updates line about the person's own other computer.
        const me = await home.client.me();
        const told = (await home.client.inbox(me.id)).messages.map((m) => m.body);
        expect(told.filter((l) => /^ada's Forerunner (on|works on) /.test(l))).toEqual([]);
      }
      // Reading and listing wrote nothing (to the other's pull request or anything else).
      expect(host.writes.slice(writesBefore)).toEqual([]);
    } finally {
      await settleSessions(ada.rt);
      await settleSessions(bob.rt);
      await two.close();
    }
  }, 300_000);
});

/**
 * fixup-w8f-feed-tail, wave 8 (W8e-left-60's sibling, validation rule 8; design §5: "you" only for
 * the person looking): one person on two computers (two installs of the GitHub login ada,
 * `logins: { bob: "ada" }`; `bob` is her second computer). The 'On GitHub' block already named
 * that install "Your other computer", but a task its work holds said, on her first computer's own
 * screens, "Waits for ada's pull request #3" (row), '"X" waits for ada's pull request #3, which
 * does the same work.' (drawer, Next, Start check, session log, result), "Ready: 1 task waits for
 * ada's pull request #3" (header), and '"X" waits while ada's Forerunner works on it.' /
 * '"X" left to ada's Forerunner: announced on GitHub.' for her other computer's running work.
 * Now each says "your other computer".
 */
describe("w8f-feed-tail, wave 8 (fixup): a task your other computer's work holds names your other computer (W8e-left-60's sibling)", () => {
  const ABOUT = "Write the about page in about.md";
  const NEWS = "Write the news page in news.md";
  const spec = (title: string) => ({
    title,
    outcome: `${title} is done`,
    riskTier: 1,
    specialist: "coder",
  });

  it("memory, ada on both homes: her second computer's pull request for the same task waits for her Merge; on her first computer the task's row, drawer, Next, header and start check say it waits for your other computer's pull request #N, after a restart too; her Start (another task ready) leaves it with that line in the session log and its result, never 'ada's', and writes nothing to that pull request", async () => {
    const two = await composeTwo({ host: "memory", logins: { bob: "ada" } });
    const { ada, bob } = two;
    try {
      const made = await teamSite(two);
      await bob.client.createTask(made.id, spec(ABOUT));
      const task = await ada.client.createTask(made.id, spec(ABOUT));
      await startAndWait(bob, made.id, async () => "her second computer's session");
      await bob.rt.statusBoard.settled();
      const pr = (await two.pullRequests()).find((p) => p.title === ABOUT);
      if (!pr) throw new Error("no pull request of her second computer's");
      // Both computers write as ada; from here on, only her first computer acts.
      const writesBefore = two.writesBy("ada").length;
      await ada.rt.statusBoard.readBoard(await ada.rt.store.project.mustGet(made.id));
      const said = `"${ABOUT}" waits for your other computer's pull request #${pr.number}, which does the same work.`;
      const label = `Waits for your other computer's pull request #${pr.number}`;
      const expectHeld = async () => {
        const row = (await ada.client.tasks(made.id)).find((t) => t.id === task.id);
        expect({
          key: row?.display?.key,
          label: row?.display?.label,
          detail: row?.display?.detail,
        }).toEqual({ key: "held", label, detail: said });
        const detail = await ada.client.task(task.id);
        expect([detail.task.display?.label, detail.task.display?.detail]).toEqual([label, said]);
        expect((await ada.client.projectSummary(made.id)).next).toEqual([said]);
        expect((await ada.client.project(made.id)).statusLine?.text).toBe(
          `Ready: 1 task waits for your other computer's pull request #${pr.number}`,
        );
        expect((await ada.client.startCheck(made.id)).blocked?.sentence).toBe(said);
      };
      await expectHeld();
      await ada.restart();
      await expectHeld();
      // Her Start with another task ready leaves the held one, in the same words.
      await ada.client.createTask(made.id, spec(NEWS));
      const statuses = async () =>
        (await ada.client.tasks(made.id)).map((t) => `${t.title}=${t.status}`).join(", ");
      const sessionId = await startAndWait(ada, made.id, statuses);
      expect((await ada.rt.store.task.mustGet(task.id)).status, await statuses()).toBe("ready");
      const lines = (await ada.client.sessionEvents(sessionId))
        .filter((e) => e.audience === "person")
        .map((e) => e.text);
      expect(lines.filter((l) => l === said)).toHaveLength(1);
      // Her Last result and the Session page's summary say it once.
      const summary = await ada.client.projectSummary(made.id);
      for (const text of [
        summary.lastSession?.summary ?? "",
        (await ada.client.session(sessionId)).summary ?? "",
      ])
        expect(
          text.split("\n").filter((l) => l.startsWith(said)),
          text,
        ).toHaveLength(1);
      const me = await ada.client.me();
      // w8h-words-redo (W8g-feed2-inbox): the session's one Inbox Update names the task it left
      // too, after what it did. Before, a session that did a task named only that.
      const updates = (await ada.client.inbox(me.id)).messages
        .filter((m) => m.projectId === made.id)
        .map((m) => m.body);
      expect(
        updates.filter((b) => b.includes(said)),
        updates.join(" | "),
      ).toEqual([`Team site: did 1 task: "${NEWS}". ${said}`]);
      const everything = [
        ...lines,
        ...(summary.next ?? []),
        summary.lastSession?.summary ?? "",
        ...(await ada.client.inbox(me.id)).messages.map((m) => m.body),
      ].join("\n");
      expect(everything).not.toMatch(/ada's pull request|ada's Forerunner/);
      // Her first computer never wrote to her second computer's pull request.
      expect(
        two
          .writesBy("ada")
          .slice(writesBefore)
          .filter((w) => w.action.startsWith("pull_request") && w.number === pr.number),
      ).toEqual([]);
    } finally {
      await settleSessions(ada.rt);
      await settleSessions(bob.rt);
      await two.close();
    }
  }, 300_000);

  it("memory, ada on both homes: while her first computer's session works on the task, her second computer's same task reads 'Waits while your other computer works on it' on its row, drawer, Next, header and start check (a Start of it alone is refused in those words); a Start with another task ready leaves it with '\"X\" left to your other computer: announced on GitHub.' in the session log and the wait in its result", async () => {
    const two = await composeTwo({ host: "memory", logins: { bob: "ada" } });
    const { ada, bob } = two;
    let release: (() => void) | null = null;
    try {
      const made = await teamSite(two);
      await ada.client.createTask(made.id, spec(ABOUT));
      const held = ada.holdModelCalls(
        (r) => detectRole(r).role === "specialist" && JSON.stringify(r.messages).includes(ABOUT),
      );
      release = () => held.release();
      const agent = await principalOf(ada.client);
      await ada.client.startSession({ agentId: agent.id, projectId: made.id });
      // Her claim is announced on GitHub before any work; the specialist waits here.
      await held.waiting;
      await ada.rt.statusBoard.settled();
      const task = await bob.client.createTask(made.id, spec(ABOUT));
      await bob.rt.statusBoard.readBoard(await bob.rt.store.project.mustGet(made.id));
      const said = `"${ABOUT}" waits while your other computer works on it.`;
      const row = (await bob.client.tasks(made.id)).find((t) => t.id === task.id);
      expect({
        key: row?.display?.key,
        label: row?.display?.label,
        detail: row?.display?.detail,
      }).toEqual({
        key: "held",
        label: "Waits while your other computer works on it",
        detail: said,
      });
      expect((await bob.client.task(task.id)).task.display?.detail).toBe(said);
      expect((await bob.client.projectSummary(made.id)).next).toEqual([said]);
      expect((await bob.client.project(made.id)).statusLine?.text).toBe(
        "Ready: 1 task waits while your other computer works on it",
      );
      expect((await bob.client.startCheck(made.id)).blocked?.sentence).toBe(said);
      const second = await principalOf(bob.client);
      const refused = await bob.client
        .startSession({ agentId: second.id, projectId: made.id, trigger: "manual" })
        .then(
          () => null,
          (e: unknown) => (e instanceof ApiError ? e.message : String(e)),
        );
      expect(refused).toBe(said);
      // With another task ready, her Start leaves the held one in the session log and result.
      await bob.client.createTask(made.id, spec(NEWS));
      const statuses = async () =>
        (await bob.client.tasks(made.id)).map((t) => `${t.title}=${t.status}`).join(", ");
      const sessionId = await startAndWait(bob, made.id, statuses);
      const lines = (await bob.client.sessionEvents(sessionId))
        .filter((e) => e.audience === "person")
        .map((e) => e.text);
      expect(lines).toContain(`"${ABOUT}" left to your other computer: announced on GitHub.`);
      const result = (await bob.client.session(sessionId)).summary ?? "";
      expect(
        result.split("\n").filter((l) => l.startsWith(said)),
        result,
      ).toHaveLength(1);
      expect([...lines, result].join("\n")).not.toMatch(/ada's Forerunner|ada's pull request/);
    } finally {
      release?.();
      await settleSessions(ada.rt);
      await settleSessions(bob.rt);
      await two.close();
    }
  }, 300_000);
});

describe("w8g-start-money, wave 8: a pull request that waits for GitHub is a Start of its own, at no cost (W8g-ghw-B3)", () => {
  const OFFLINE = "Write the offline note in offline.md";
  const person = (events: { audience?: string; text: string }[]) =>
    events.filter((e) => e.audience === "person").map((e) => e.text);

  it("memory: GitHub stops answering Bob while his coder works, so the accepted work is kept on his computer; with nothing else ready his start check is not refused and says the Start opens the waiting pull request at no cost; a Start while GitHub is still away keeps it and says so; once GitHub answers his Start opens it with no specialist call, GET /costs unchanged, and the next start check is refused again; Ada's own open pull request is never written to, commented on, closed or rebuilt by Bob's Forerunner (w8g-start-tail, W8g-sm2-adaside)", async () => {
    const two = await composeTwo({ host: "memory" });
    const { ada, bob } = two;
    try {
      const made = await teamSite(two);
      // w8g-start-tail (W8g-sm2-adaside, never cut): Ada's own pull request is open on GitHub
      // before Bob's work starts, so what Bob's Start writes once GitHub answers can be checked
      // against it.
      await ada.client.createTask(made.id, {
        title: "Write the team list in team.md",
        outcome: "team.md lists the team",
        riskTier: 1,
        specialist: "coder",
      });
      await startAndWait(ada, made.id, async () => "ada's session");
      const adaShape = (p: PullRequestInfo) => ({
        number: p.number,
        state: p.state,
        merged: p.merged,
        title: p.title,
        head: p.head.sha,
      });
      const adasBefore = (await two.pullRequests()).filter((p) => p.authorLogin === "ada");
      expect(
        adasBefore.filter((p) => p.title === "Write the team list in team.md").map((p) => p.state),
        JSON.stringify(adasBefore.map((p) => p.title)),
      ).toEqual(["open"]);
      const adaNumbers = adasBefore.map((p) => p.number);
      const task = await bob.client.createTask(made.id, {
        title: OFFLINE,
        outcome: "offline.md holds one line",
        riskTier: 1,
        specialist: "coder",
      });
      const statuses = async () =>
        (await bob.client.tasks(made.id))
          .map((t) => `${t.title}=${t.status} (${t.display?.label})`)
          .join(", ");
      const isWork = (r: ModelRequest) =>
        detectRole(r).role === "specialist" && JSON.stringify(r.messages).includes(OFFLINE);
      const workCalls = () => bob.modelCalls.filter(isWork).length;
      const held = bob.holdModelCalls(isWork);
      const agent = await principalOf(bob.client);
      const started = await bob.client.startSession({ agentId: agent.id, projectId: made.id });
      const sessionId = started.session?.id ?? "";
      await held.waiting;
      bob.githubOff();
      held.release();
      await until(
        "Bob's session to end",
        async () => (await bob.client.session(sessionId)).status !== "running",
        statuses,
      );
      await settleSessions(bob.rt);
      const rowOf = async () => (await bob.client.tasks(made.id)).find((t) => t.id === task.id);
      expect((await rowOf())?.display?.label, await statuses()).toBe(PR_WAITS_LABEL);
      const callsBefore = workCalls();
      const costOf = async () =>
        (await bob.client.costs({ projectId: made.id })).byTask.find((b) => b.key === task.id)?.cost
          .usdMicro ?? 0;
      const spent = await costOf();
      expect(spent).toBeGreaterThan(0);
      const allSpent = async () => (await bob.client.costs({ projectId: made.id })).totals.usdMicro;
      const totalBefore = await allSpent();
      const modelCallsBefore = bob.modelCalls.length;

      // Nothing else is ready: the start check offers the Start, which opens the waiting pull
      // request and costs nothing (before: "Nothing can run: no task is ready.").
      const check = await bob.client.startCheck(made.id);
      expect(
        { blocked: check.blocked, ready: check.ready, runnable: check.runnable },
        await statuses(),
      ).toEqual({ blocked: null, ready: 0, runnable: [] });
      expect(check.pullRequestsWaiting).toEqual([{ taskId: task.id, title: OFFLINE }]);
      expect(opensWaitingSentence([OFFLINE])).toBe(
        `This session opens the waiting pull request of "${OFFLINE}" if GitHub answers; it costs nothing.`,
      );

      // GitHub is still away: the Start is not refused; the work stays kept and says so.
      const away = await startAndWait(bob, made.id, statuses);
      const awayLines = person(await bob.client.sessionEvents(away));
      expect(
        awayLines.filter((l) => l === prStillWaitsLine(OFFLINE)),
        awayLines.join("\n"),
      ).toHaveLength(1);
      // Its result (the Overview's Last result and the session page) says the same, never
      // "Nothing could run: no task is ready.".
      expect((await bob.client.session(away)).summary).toBe(prStillWaitsLine(OFFLINE));
      expect((await bob.client.projectSummary(made.id)).lastSession?.summary).toBe(
        prStillWaitsLine(OFFLINE),
      );
      expect((await rowOf())?.display?.label).toBe(PR_WAITS_LABEL);
      expect((await two.pullRequests()).filter((p) => p.authorLogin === "bob")).toEqual([]);
      expect(await allSpent()).toBe(totalBefore);

      // GitHub answers again: the same Start opens it, with no model call and no cost.
      bob.githubOn();
      expect((await bob.client.startCheck(made.id)).blocked).toBeNull();
      const second = await startAndWait(bob, made.id, statuses);
      const opened = (await two.pullRequests()).filter(
        (p) => p.authorLogin === "bob" && p.title === OFFLINE,
      );
      expect(
        opened.map((p) => p.state),
        await statuses(),
      ).toEqual(["open"]);
      const number = opened[0]?.number ?? 0;
      const said = person(await bob.client.sessionEvents(second));
      expect(
        said.filter((l) => l === prOpenedLine(OFFLINE, number)),
        said.join("\n"),
      ).toHaveLength(1);
      // The session did that much: its end line, status and result say so, never "nothing
      // could run".
      expect(said[said.length - 1]).toBe("Session over: 1 pull request opened.");
      expect((await bob.client.session(second)).status).toBe("completed");
      expect((await bob.client.session(second)).summary).toBe(
        `${prOpenedLine(OFFLINE, number)}\nThis session left 1 reviewed pull request for you to merge.`,
      );
      expect(workCalls()).toBe(callsBefore);
      expect(bob.modelCalls.length).toBe(modelCallsBefore);
      expect(await costOf()).toBe(spent);
      expect(await allSpent()).toBe(totalBefore);
      expect((await rowOf())?.display?.label).not.toBe(PR_WAITS_LABEL);
      // Nothing waits any more: a Start would do nothing, so it is refused again.
      const after = await bob.client.startCheck(made.id);
      expect(after.pullRequestsWaiting).toEqual([]);
      expect(after.blocked?.sentence).toBe("Nothing can run: no task is ready.");
      // After a restart the opened pull request stays opened and nothing waits.
      await bob.restart();
      expect((await bob.client.startCheck(made.id)).pullRequestsWaiting).toEqual([]);
      // W8g-sm2-adaside: Bob's Forerunner opened its own pull request (a write of its own), and
      // none of its writes names Ada's pull request: no update, comment, review, merge or close.
      // Hers is as she left it: open, unmerged, its title and its branch's head the same (no
      // rebuild pushed over it).
      const bobs = two.writesBy("bob");
      expect(bobs.some((w) => w.action === "pull_request.create" && w.number === number)).toBe(
        true,
      );
      expect(
        bobs.filter((w) => w.number !== undefined && adaNumbers.includes(w.number)),
        JSON.stringify(bobs),
      ).toEqual([]);
      expect(
        (await two.pullRequests()).filter((p) => adaNumbers.includes(p.number)).map(adaShape),
      ).toEqual(adasBefore.map(adaShape));
      // w8h-start-tests (W8h-st2-statusbody, never cut until shown safe). Bob's Forerunner also
      // writes the status issue's body (updateIssue, body only). ADR 0122 point 6 makes the body
      // a view any writer rebuilds from the writers' comments, quoting each writer's own lines;
      // no part of it is Bob's or Ada's to keep. What Bob writes on the status issue is his own
      // comment and that view: never Ada's comment (no edit, no delete), the issue's title,
      // state or labels; the body's first line is the project's marker, Ada's lines in it are
      // the ones her comment says (the body is exactly the view of the comments, so her own
      // Forerunner's next rebuild writes nothing new), and it carries no money or email.
      await bob.rt.statusBoard.settled();
      await ada.rt.statusBoard.settled();
      const memory = two.memory;
      if (!memory) throw new Error("memory host");
      const status = (await memory.listIssues(two.repo, { state: "all" })).find((i) =>
        i.title.startsWith("Forerunner status:"),
      );
      if (!status) throw new Error("no status issue");
      const comments = (await memory.listIssueComments(two.repo, status.number)).comments;
      const adaComments = comments.filter((c) => c.author === "ada");
      expect(adaComments.map((c) => parseWriterComment(c.body)?.login)).toEqual(["ada"]);
      const bobOnIssue = two.writesBy("bob").filter((w) => w.number === status.number);
      const kinds = bobOnIssue.map((w) =>
        w.action === "issue.update" ? `${w.action}:${w.detail}` : w.action,
      );
      expect(kinds, JSON.stringify(bobOnIssue)).toContain("issue.update:body");
      expect(
        kinds.filter((k) => !["comment", "comment.update", "issue.update:body"].includes(k)),
        JSON.stringify(bobOnIssue),
      ).toEqual([]);
      expect(
        bobOnIssue.filter((w) => adaComments.some((c) => String(c.id) === w.detail)),
        JSON.stringify(bobOnIssue),
      ).toEqual([]);
      expect(two.writesBy("bob").filter((w) => w.action === "comment.delete")).toEqual([]);
      const body = (await memory.getIssue(two.repo, status.number)).body ?? "";
      expect(body.split("\n")[0]).toBe(statusIssueMarker(made.id));
      // The view of the comments, built as every writer builds it (the newest comment of each
      // writer that passes the writer filter, by login).
      const roleOf = (login: string) => memory.getRepoPermission(two.repo, login);
      const writers: Parameters<typeof renderIssueBody>[1][number][] = [];
      const seen = new Set<string>();
      for (const c of [...comments].sort((a, b) => b.id - a.id)) {
        const parsed = await writerFilter(c, made.id, roleOf);
        if (!parsed || seen.has(`${c.author.toLowerCase()}:${parsed.writer}`)) continue;
        seen.add(`${c.author.toLowerCase()}:${parsed.writer}`);
        writers.push({
          login: c.author,
          agentName: parsed.agentName,
          updated: parsed.updated,
          working: parsed.working,
          waiting: parsed.waiting,
          paused: parsed.paused,
          lastSession: parsed.lastSession,
        });
      }
      writers.sort(
        (a, b) => a.login.localeCompare(b.login) || a.agentName.localeCompare(b.agentName),
      );
      expect(writers.map((w) => w.login)).toEqual(["ada", "bob"]);
      expect(withoutAgentMark(body)).toBe(withoutAgentMark(renderIssueBody(made.id, writers)));
      expect(body).not.toMatch(/\$\s?\d|USD|@example\.test/);
    } finally {
      await settleSessions(two.ada.rt);
      await settleSessions(two.bob.rt);
      await two.close();
    }
  }, 300_000);
});

/**
 * w8h-github-work-rest, wave 8 (W8f-left-2, never cut: money). Bob's pull request for the same
 * work as Ada's task (same title, same file) is merged on GitHub. Before, her board then no longer
 * saw it waiting, so her task read Ready again and her next Start paid her coder for work already
 * in main. Now her Start leaves it to her with one line, as Next says it; its row offers Mark
 * done, which closes it with no run and no cost; a Redo of it is done here again.
 */
describe("w8h-github-work-rest, wave 8: work the other person already merged is never paid for again (W8f-left-2)", () => {
  it("memory: Bob merges his pull request for 'Write the about page in about.md'; Ada's Start (another task ready) leaves her same task with one line and no specialist call or cost; its row, drawer, Next, header and start check say it is done in bob's merged pull request, also after her restart; her Mark done closes it as done with nothing paid; her Redo makes it ready to be done here; neither home writes to the other's work", async () => {
    const two = await composeTwo({ host: "memory" });
    const { ada, bob } = two;
    try {
      const host = two.memory;
      if (!host) throw new Error("memory host");
      const made = await teamSite(two);
      const title = "Write the about page in about.md";
      const spec = { title, outcome: `${title} is done`, riskTier: 1, specialist: "coder" };
      await bob.client.createTask(made.id, spec);
      await startAndWait(bob, made.id, async () => "bob's session");
      await bob.rt.statusBoard.settled();
      const bobPr = (await two.pullRequests()).find(
        (p) => p.authorLogin === "bob" && p.title === title,
      );
      if (!bobPr) throw new Error("no pull request of bob's");
      // Bob merges it on GitHub; then Ada adds the same task and another one.
      await host.asLogin("bob").mergePullRequest(two.repo, bobPr.number);
      const task = await ada.client.createTask(made.id, spec);
      const other = "Write the team list in team.md";
      await ada.client.createTask(made.id, {
        title: other,
        outcome: "team.md lists the team",
        riskTier: 1,
        specialist: "coder",
      });
      const statuses = async () =>
        (await ada.client.tasks(made.id))
          .map((t) => `${t.title}=${t.status} (${t.display?.label})`)
          .join(", ");
      // Her runs of the task (the other task's brief names Bob's merged work, so a call that
      // quotes the title is not one of this task's).
      const adaRuns = async () =>
        (await ada.rt.store.run.list({ task_id: task.id } as never)).length;
      const sessionId = await startAndWait(ada, made.id, statuses);
      expect(await adaRuns(), await statuses()).toBe(0);
      const said = `"${title}" is done in bob's merged pull request #${bobPr.number}: mark it done in Tasks.`;
      const lines = (await ada.client.sessionEvents(sessionId))
        .filter((e) => e.audience === "person")
        .map((e) => e.text);
      expect(
        lines.filter((l) => l === said),
        lines.join("\n"),
      ).toHaveLength(1);
      // Her Last result and the Session page's summary say it once.
      for (const text of [
        (await ada.client.projectSummary(made.id)).lastSession?.summary ?? "",
        (await ada.client.session(sessionId)).summary ?? "",
      ])
        expect(
          text.split("\n").filter((l) => l.startsWith(said)),
          text,
        ).toHaveLength(1);
      // w8h-words-redo (W8g-feed2-inbox): the session's one Inbox Update says it too, after the
      // team list it did (before, it named the team list only).
      const updates = (await ada.client.inbox((await ada.client.me()).id)).messages
        .filter((m) => m.projectId === made.id)
        .map((m) => m.body);
      expect(
        updates.filter((b) => b.includes(said)),
        updates.join(" | "),
      ).toEqual([`Team site: did 1 task: "${other}". ${said}`]);
      const costOf = async () =>
        (await ada.client.costs({ projectId: made.id })).byTask.find((b) => b.key === task.id)?.cost
          .usdMicro ?? 0;
      expect(await costOf()).toBe(0);
      const expectHeld = async () => {
        const row = (await ada.client.tasks(made.id)).find((t) => t.id === task.id);
        expect(
          {
            status: row?.status,
            key: row?.display?.key,
            label: row?.display?.label,
            detail: row?.display?.detail,
            mergedPr: row?.display?.mergedPr,
            readyClause: row?.readyClause ?? null,
          },
          await statuses(),
        ).toEqual({
          status: "ready",
          key: "held",
          label: `Done in bob's merged pull request #${bobPr.number}`,
          detail: said,
          mergedPr: bobPr.number,
          readyClause: null,
        });
        expect((await ada.client.task(task.id)).task.display?.detail).toBe(said);
        expect((await ada.client.projectSummary(made.id)).next).toContain(said);
        expect((await ada.client.project(made.id)).statusLine?.text).toBe(
          `1 task is done in bob's merged pull request #${bobPr.number}: mark it done`,
        );
        // A Start would run nothing: the start check is refused in Next's words.
        const check = await ada.client.startCheck(made.id);
        expect(check.blocked?.sentence, await statuses()).toBe(said);
      };
      await expectHeld();
      // Kept across a restart (the board's last good read keeps what was merged).
      await ada.restart();
      await expectHeld();
      const refused = await ada.client
        .startSession({ agentId: (await principalOf(ada.client)).id, projectId: made.id })
        .then(
          () => null,
          (e: unknown) => e,
        );
      expect(refused, await statuses()).toBeInstanceOf(ApiError);
      expect((refused as ApiError).message).toBe(said);
      // Mark done, as the row's button sends it: done, with nothing run or paid.
      const row = (await ada.client.tasks(made.id)).find((t) => t.id === task.id);
      const marked = await ada.client.taskAction(task.id, {
        version: row?.version ?? 0,
        action: "mark_done",
      });
      // fixup-w8h-github-work-rest (review blocking 2): with its line and one Undo, and in Changes.
      const markedLine = `Marked "${title}" done: bob's merged pull request #${bobPr.number} did its work.`;
      expect({
        status: marked.status,
        label: marked.display?.label,
        sentence: marked.change?.sentence ?? null,
        undo: !!marked.change?.undoToken,
      }).toEqual({
        status: "done",
        label: `Done in bob's merged pull request #${bobPr.number}`,
        sentence: markedLine,
        undo: true,
      });
      expect((await ada.client.projectSummary(made.id)).next ?? []).not.toContain(said);
      expect(await adaRuns()).toBe(0);
      expect(await costOf()).toBe(0);
      await ada.restart();
      expect((await ada.client.tasks(made.id)).find((t) => t.id === task.id)?.display?.label).toBe(
        `Done in bob's merged pull request #${bobPr.number}`,
      );
      expect(
        (await ada.client.changes({ projectId: made.id }))
          .filter((ch) => ch.id === marked.change?.changeLogId)
          .map((ch) => [ch.sentence, ch.wordsUsed, ch.undoable]),
      ).toEqual([[markedLine, "Mark done", true]]);
      // Its Undo after the restart: held again as before (row, drawer, Next, header, start check),
      // nothing run or paid; then Mark done again.
      const undone = await ada.client.undoChange(marked.change?.undoToken ?? "");
      expect({ status: undone.status, sentence: undone.sentence }).toEqual({
        status: "done",
        sentence: `Undone: "${title}" is open again; bob's merged pull request #${bobPr.number} did its work, so no Start runs it.`,
      });
      await expectHeld();
      expect(await adaRuns()).toBe(0);
      const again = (await ada.client.tasks(made.id)).find((t) => t.id === task.id);
      await ada.client.taskAction(task.id, { version: again?.version ?? 0, action: "mark_done" });
      // Mark done is offered only while that hold is shown: on the other (done) task it is 409.
      const otherRow = (await ada.client.tasks(made.id)).find((t) => t.title === other);
      const notOffered = await ada.client
        .taskAction(otherRow?.id ?? "", { version: otherRow?.version ?? 0, action: "mark_done" })
        .then(
          () => null,
          (e: unknown) => e,
        );
      expect(notOffered).toBeInstanceOf(ApiError);
      expect((notOffered as ApiError).status).toBe(409);
      // Her Redo says she wants it done here again: it is ready to run, not held.
      const done = (await ada.client.tasks(made.id)).find((t) => t.id === task.id);
      const redone = await ada.client.taskAction(task.id, {
        version: done?.version ?? 0,
        action: "redo",
      });
      expect({ status: redone.status, key: redone.display?.key }).toEqual({
        status: "ready",
        key: "ready",
      });
      for (const [login, otherLogin] of [
        ["ada", "bob"],
        ["bob", "ada"],
      ] as const) {
        const theirs = (await two.pullRequests())
          .filter((p) => p.authorLogin === otherLogin)
          .map((p) => p.number);
        expect(two.writesBy(login).filter((w) => w.number && theirs.includes(w.number))).toEqual(
          [],
        );
      }
    } finally {
      await settleSessions(ada.rt);
      await settleSessions(bob.rt);
      await two.close();
    }
  }, 300_000);
});

/**
 * w8h-github-work-rest, wave 8 (W8f-left-5, never cut: a missing test of W8e-left-4's line). A
 * kept push that GitHub refuses for a reason other than the account's access (here the
 * stand-in's pre-receive refusal, GitHub's GH007) ends the try failed in pushFailedWords' exact
 * sentence and keeps the work for the next try: no model call, nothing paid again. Before, no
 * case reached pushKept's non-access branch.
 */
describe("w8h-github-work-rest, wave 8: a kept push refused for another reason says so and keeps the work (W8f-left-5)", () => {
  it("http: Bob's access is lowered during his coder's run, so its push is refused and the work kept; with write back, GitHub's pre-receive refusal (GH007) refuses the kept push: Try again and Start leave the task failed with the exact pushFailedWords sentence, the kept work still in his folder, no specialist call and GET /costs unchanged", async () => {
    const two = await composeTwo({ host: "http" });
    try {
      const { bob } = two;
      const host = two.http as FakeGitHost;
      const made = await teamSite(two);
      const title = "Write the about page in about.md";
      const task = await bob.client.createTask(made.id, {
        title,
        outcome: `${title} is done`,
        riskTier: 1,
        specialist: "coder",
      });
      const statuses = async () =>
        (await bob.client.tasks(made.id))
          .map((t) => `${t.title}=${t.status} (${t.display?.label}: ${t.display?.detail})`)
          .join(", ");
      const isWork = (r: ModelRequest) =>
        detectRole(r).role === "specialist" && JSON.stringify(r.messages).includes(title);
      const workCalls = () => bob.modelCalls.filter(isWork).length;
      const held = bob.holdModelCalls(isWork);
      const agent = await principalOf(bob.client);
      const started = await bob.client.startSession({ agentId: agent.id, projectId: made.id });
      await held.waiting;
      host.removeMember("team", "bob");
      host.setCollaboratorRole("team/shared", "bob", "read");
      held.release();
      await until(
        "Bob's first session to end",
        async () => (await bob.client.session(started.session?.id ?? "")).status !== "running",
        statuses,
      );
      await settleSessions(bob.rt);
      expect((await bob.rt.store.task.mustGet(task.id)).status, await statuses()).toBe(
        "needs_human",
      );
      const calls = workCalls();
      expect(calls).toBeGreaterThan(0);
      const costOf = async () =>
        (await bob.client.costs({ projectId: made.id })).byTask.find((b) => b.key === task.id)?.cost
          .usdMicro ?? 0;
      const spent = await costOf();
      expect(spent).toBeGreaterThan(0);
      const kept = join(
        bob.rt.dirs.worktrees,
        safeSegment(task.id),
        ".git",
        "forerunner-push-held.json",
      );
      expect(existsSync(kept)).toBe(true);
      const me = await bob.client.me();
      const card = (await bob.client.inbox(me.id)).requests.find(
        (r) => r.taskId === task.id && r.status === "open",
      );
      // Write access back, but GitHub's pre-receive check now refuses Bob's commits (GH007, on
      // the noreply address his commits carry): a refusal that is not about his access.
      host.setCollaboratorRole("team/shared", "bob", "write");
      host.setEmailPrivate("bob", `${host.store.user("bob")?.id}+bob@users.noreply.github.com`);
      const logAt = host.requests().length;
      await bob.client.answerRequest(card?.id ?? "", {
        version: card?.version ?? 0,
        answer: "Try again",
      });
      await startAndWait(bob, made.id, statuses);
      const after = host.requests().slice(logAt);
      // The kept work was pushed (and refused), and no pull request was opened.
      expect(
        after.filter((q) => q.method === "POST" && q.path.endsWith("/git-receive-pack")).length,
        await statuses(),
      ).toBeGreaterThan(0);
      expect(
        after.filter((q) => q.method === "POST" && q.path === "/repos/team/shared/pulls"),
      ).toEqual([]);
      const said =
        'Forerunner could not push the work to team/shared: git said "GH007: Your push would publish a private email address". Press Try again; if it fails again, look at the repository on GitHub.';
      const row = await bob.rt.store.task.mustGet(task.id);
      expect({ status: row.status, reason: row.reason }, await statuses()).toEqual({
        status: "failed",
        reason: said,
      });
      // Its row leads with the sentence (cut to the row's length) and its card has it whole.
      const shown = (await bob.client.tasks(made.id)).find((t) => t.id === task.id);
      expect(shown?.display?.label, await statuses()).toMatch(
        /^Failed: Forerunner could not push the work to team\/shared: git said "GH007/,
      );
      const failedCard = (await bob.client.inbox(me.id)).requests.find(
        (r) => r.taskId === task.id && r.status === "open",
      );
      expect(JSON.stringify(failedCard), await statuses()).toContain(said.replace(/"/g, '\\"'));
      // The work is still kept for the next try; nothing ran or was paid again.
      expect(existsSync(kept)).toBe(true);
      expect(workCalls()).toBe(calls);
      expect(await costOf()).toBe(spent);
      expect((await two.pullRequests()).filter((p) => p.authorLogin === "bob")).toEqual([]);
    } finally {
      await settleSessions(two.ada.rt);
      await settleSessions(two.bob.rt);
      await two.close();
    }
  }, 300_000);
});

/**
 * w8h-github-work-rest, wave 8 (W8g-ghw-B5case, never cut: the missing composed case of review
 * B5). The W8g fixup's two cases above stop the review by its budget (the review waits for room);
 * this one stops it as the person does: GitHub drops while Bob's coder works, and his Stop now
 * ends the session while the critic reviews the kept work. The next Start, with GitHub still
 * down, reviews it with no specialist call and keeps it waiting for GitHub; once GitHub answers,
 * the next Start opens its pull request with no model call, and the work is never paid again.
 */
describe("w8h-github-work-rest, wave 8: kept work whose review was stopped is not paid again and opens once GitHub answers (W8g-ghw-B5case)", () => {
  const OFFLINE = "Write the offline note in offline.md";
  const person = (events: { audience?: string; text: string }[]) =>
    events.filter((e) => e.audience === "person").map((e) => e.text);

  it("memory: GitHub drops while Bob's coder works; his Stop now ends the session during the critic's review; a Start while GitHub is still down reviews the kept work with no specialist call and keeps its wait (row and Next), after a restart too; once GitHub answers his next Start opens its pull request with no model call and its spend in GET /costs unchanged", async () => {
    const two = await composeTwo({ host: "memory" });
    const { bob } = two;
    try {
      const made = await teamSite(two);
      const task = await bob.client.createTask(made.id, {
        title: OFFLINE,
        outcome: "offline.md holds one line",
        riskTier: 1,
        specialist: "coder",
      });
      const statuses = async () =>
        (await bob.client.tasks(made.id))
          .map((t) => `${t.title}=${t.status} (${t.display?.label})`)
          .join(", ");
      const isWork = (r: ModelRequest) =>
        detectRole(r).role === "specialist" && JSON.stringify(r.messages).includes(OFFLINE);
      const isReview = (r: ModelRequest) =>
        detectRole(r).role === "critic" && JSON.stringify(r.messages).includes(OFFLINE);
      const workCalls = () => bob.modelCalls.filter(isWork).length;
      const coder = bob.holdModelCalls(isWork);
      const agent = await principalOf(bob.client);
      const started = await bob.client.startSession({ agentId: agent.id, projectId: made.id });
      const first = started.session?.id ?? "";
      await coder.waiting;
      bob.githubOff();
      const critic = bob.holdModelCalls(isReview);
      coder.release();
      await critic.waiting;
      // The work is kept here (GitHub did not answer); the person stops the session during its
      // review.
      expect(
        person(await bob.client.sessionEvents(first)).filter((l) => l === prWaitsLine(OFFLINE)),
      ).toHaveLength(1);
      await bob.client.stopSession(first);
      critic.release();
      await until(
        "Bob's stopped session to end",
        async () => (await bob.client.session(first)).status !== "running",
        statuses,
      );
      await settleSessions(bob.rt);
      const calls = workCalls();
      expect(calls).toBeGreaterThan(0);
      expect((await two.pullRequests()).filter((p) => p.authorLogin === "bob")).toEqual([]);
      const costOf = async () =>
        (await bob.client.costs({ projectId: made.id })).byTask.find((b) => b.key === task.id)?.cost
          .usdMicro ?? 0;

      // GitHub is still down at the next Start: the review runs, no specialist call; the
      // accepted work keeps waiting for GitHub.
      const second = await startAndWait(bob, made.id, statuses);
      const reviewLines = person(await bob.client.sessionEvents(second));
      expect(reviewLines, reviewLines.join("\n")).toContain(
        `The critic reviews "${OFFLINE}": its work was done in an earlier session.`,
      );
      expect(workCalls(), await statuses()).toBe(calls);
      const rowOf = async () => (await bob.client.tasks(made.id)).find((t) => t.id === task.id);
      const waiting = await rowOf();
      expect({ status: waiting?.status, label: waiting?.display?.label }, await statuses()).toEqual(
        { status: "done", label: PR_WAITS_LABEL },
      );
      expect((await bob.client.projectSummary(made.id)).next).toContain(prWaitsNext(OFFLINE));
      expect((await two.pullRequests()).filter((p) => p.authorLogin === "bob")).toEqual([]);
      await bob.restart();
      expect((await rowOf())?.display?.label, await statuses()).toBe(PR_WAITS_LABEL);
      const spent = await costOf();
      expect(spent).toBeGreaterThan(0);

      // GitHub answers again: the next Start opens its pull request, with no model call.
      bob.githubOn();
      const modelCallsBefore = bob.modelCalls.length;
      const third = await startAndWait(bob, made.id, statuses);
      const opened = (await two.pullRequests()).filter(
        (p) => p.authorLogin === "bob" && p.title === OFFLINE,
      );
      expect(
        opened.map((p) => p.state),
        await statuses(),
      ).toEqual(["open"]);
      const number = opened[0]?.number ?? 0;
      expect(person(await bob.client.sessionEvents(third))).toContain(
        prOpenedLine(OFFLINE, number),
      );
      expect(workCalls()).toBe(calls);
      expect(bob.modelCalls.length).toBe(modelCallsBefore);
      expect(await costOf()).toBe(spent);
      const row = await rowOf();
      expect({ status: row?.status, label: row?.display?.label }, await statuses()).toEqual({
        status: "done",
        label: "Accepted · waiting for you to merge",
      });
    } finally {
      await settleSessions(two.ada.rt);
      await settleSessions(two.bob.rt);
      await two.close();
    }
  }, 300_000);
});

/**
 * w8h-github-work-rest, wave 8 (W8g-ghw-push, never cut: writing to the person's own work on
 * GitHub). Bob's task has its pull request open; its rework's work is kept on his computer
 * because GitHub stops answering, and meanwhile a commit is pushed to the task's branch on GitHub
 * (Bob from another place, or a teammate). Before, the Start once GitHub answered fetched first
 * and then pushed the kept work with --force-with-lease, which the fetch had just made agree with
 * GitHub: the pushed commit was overwritten. Now a commit on the branch that this computer did not
 * know when the work was kept is brought in by a merge first, so it survives.
 */
describe("w8h-github-work-rest, wave 8: kept work is pushed without overwriting a commit pushed to its branch meanwhile (W8g-ghw-push)", () => {
  const title = "Write the about page in about.md";

  /**
   * Bob's critic sends his task back; GitHub stops answering this computer during the rework,
   * whose work is kept; meanwhile `file` is committed to the task's branch on GitHub. Then
   * GitHub answers and Bob's Start (another task ready) pushes the kept rework.
   */
  async function keptWhileBranchMoved(
    two: TwoHomes,
    scratch: string,
    file: string,
    beforeStart?: (taskId: string) => void,
    /** The commit reaches GitHub after the session ended (the work already kept), not during. */
    afterSession = false,
  ) {
    const { bob } = two;
    const host = two.memory;
    if (!host) throw new Error("memory host");
    const made = await teamSite(two);
    const task = await bob.client.createTask(made.id, {
      title,
      outcome: `${title} is done`,
      riskTier: 1,
      specialist: "coder",
    });
    const statuses = async () =>
      (await bob.client.tasks(made.id))
        .map((t) => `${t.title}=${t.status} (${t.display?.label})`)
        .join(", ");
    let reviewed = false;
    const rework = bob.holdModelCalls((r) => {
      if (detectRole(r).role === "critic") reviewed = true;
      return (
        reviewed &&
        detectRole(r).role === "specialist" &&
        JSON.stringify(r.messages).includes(title)
      );
    });
    const agent = await principalOf(bob.client);
    const started = await bob.client.startSession({ agentId: agent.id, projectId: made.id });
    await rework.waiting;
    const [pr] = (await two.pullRequests()).filter((p) => p.authorLogin === "bob");
    if (!pr) throw new Error("no pull request of bob's");
    const branch = pr.head.ref;
    // GitHub stops answering this computer; a commit reaches the task's branch on GitHub.
    bob.githubOff();
    const bare = (await host.getRepo(two.repo)).cloneUrl;
    const pushTheirs = () => {
      execFileSync("git", ["clone", "-q", "-b", branch, bare, "copy"], { cwd: scratch });
      const copy = join(scratch, "copy");
      writeFileSync(join(copy, file), "# Added on GitHub while the work waited\n");
      const gc = (...args: string[]) =>
        execFileSync("git", ["-C", copy, ...args], { encoding: "utf8" }).trim();
      gc("add", file);
      gc(
        "-c",
        "user.name=Bob Ross",
        "-c",
        "user.email=bob@example.com",
        "commit",
        "-q",
        "-m",
        "A note pushed to the branch",
      );
      gc("push", "-q", "origin", branch);
      return gc("rev-parse", "HEAD");
    };
    let theirs = afterSession ? "" : pushTheirs();
    rework.release();
    await until(
      "Bob's first session to end",
      async () => (await bob.client.session(started.session?.id ?? "")).status !== "running",
      statuses,
    );
    await settleSessions(bob.rt);
    expect((await bob.rt.store.task.mustGet(task.id)).status, await statuses()).toBe("done");
    // The task's own runs (the other task's brief may quote this title).
    const runsOf = async () =>
      (await bob.rt.store.run.list({ task_id: task.id } as never)).filter(
        (r) => r.specialist === "coder",
      ).length;
    const runs = await runsOf();
    expect(runs).toBeGreaterThan(1);
    if (afterSession) theirs = pushTheirs();
    beforeStart?.(task.id);
    // GitHub answers again; Bob's Start (another task ready) pushes the kept rework.
    bob.githubOn();
    await bob.client.createTask(made.id, {
      title: "Write the team list in team.md",
      outcome: "team.md lists the team",
      riskTier: 1,
      specialist: "coder",
    });
    await startAndWait(bob, made.id, statuses);
    const onGitHub = (...args: string[]) => {
      try {
        return execFileSync("git", ["--git-dir", bare, ...args], { encoding: "utf8" }).trim();
      } catch {
        return null;
      }
    };
    return { task, pr, branch, theirs, onGitHub, runsOf, runs, statuses };
  }

  it("memory: Bob's critic sends his task back; GitHub stops answering during the rework, whose work is kept; meanwhile a commit is pushed to the task's branch on GitHub; once GitHub answers, his Start updates the same pull request with the kept rework and that commit survives on its branch, with no specialist call", async () => {
    const two = await composeTwo({
      host: "memory",
      bench: {
        bob: { FORERUNNER_BENCH_CRITIC_REJECT: title, FORERUNNER_BENCH_CRITIC_REJECT_TIMES: "1" },
      },
    });
    const scratch = mkdtempSync(join(tmpdir(), "fr-w8h-push-"));
    try {
      const k = await keptWhileBranchMoved(two, scratch, "PERSON.md", undefined, true);
      const head = k.onGitHub("rev-parse", `refs/heads/${k.branch}`) ?? "";
      // The commit pushed meanwhile is still on the branch, under the kept rework.
      expect(
        k.onGitHub("merge-base", "--is-ancestor", k.theirs, head),
        `${k.theirs} on ${k.branch} (${head}): ${k.onGitHub("log", "--oneline", "-5", head)}`,
      ).toBe("");
      expect(k.onGitHub("show", `${head}:PERSON.md`)).toContain("Added on GitHub");
      expect(k.onGitHub("show", `${head}:about.md`) ?? "").not.toBe("");
      // The same pull request, updated; no specialist call after the rework.
      const prs = (await two.pullRequests()).filter(
        (p) => p.authorLogin === "bob" && p.title === title,
      );
      expect(prs.map((p) => [p.number, p.state])).toEqual([[k.pr.number, "open"]]);
      expect(await k.runsOf()).toBe(k.runs);
    } finally {
      await settleSessions(two.ada.rt);
      await settleSessions(two.bob.rt);
      await two.close();
      rmSync(scratch, { recursive: true, force: true });
    }
  }, 300_000);

  it("memory: when the commit pushed meanwhile conflicts with the kept rework (both change about.md), the reviewed rework opens a pull request of its own and the branch with that commit is left exactly as it was: nothing forced over, no specialist call", async () => {
    const two = await composeTwo({
      host: "memory",
      bench: {
        bob: { FORERUNNER_BENCH_CRITIC_REJECT: title, FORERUNNER_BENCH_CRITIC_REJECT_TIMES: "1" },
      },
    });
    const scratch = mkdtempSync(join(tmpdir(), "fr-w8h-push-conflict-"));
    try {
      // The stand-in's rework writes what the first run wrote, so the kept rework is given a
      // change of its own to about.md here (a commit on its branch, kept as the work).
      const reworkChanges = (taskId: string) => {
        const dir = join(two.bob.rt.dirs.worktrees, safeSegment(taskId));
        const heldFile = join(dir, ".git", "forerunner-push-held.json");
        const held = JSON.parse(readFileSync(heldFile, "utf8")) as { branch: string; sha: string };
        const wt = (...args: string[]) =>
          execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" }).trim();
        wt("checkout", "-q", held.branch);
        writeFileSync(join(dir, "about.md"), "# About\n\nThe rework's own words.\n");
        wt("add", "about.md");
        wt(
          "-c",
          "user.name=Agent",
          "-c",
          "user.email=agent@example.com",
          "commit",
          "-q",
          "-m",
          "Rework",
        );
        writeFileSync(heldFile, `${JSON.stringify({ ...held, sha: wt("rev-parse", "HEAD") })}\n`);
      };
      const k = await keptWhileBranchMoved(two, scratch, "about.md", reworkChanges, true);
      // The branch with the commit pushed meanwhile is exactly as it was pushed.
      expect(k.onGitHub("rev-parse", `refs/heads/${k.branch}`), await k.statuses()).toBe(k.theirs);
      // The kept rework is on a pull request of its own, on a branch of its own.
      const row = await two.bob.rt.store.task.mustGet(k.task.id);
      expect(row.branch, `${await k.statuses()} reason=${row.reason} pr=${row.pr_url}`).not.toBe(
        k.branch,
      );
      const prs = (await two.pullRequests()).filter(
        (p) => p.authorLogin === "bob" && p.title === title,
      );
      expect(
        prs.map((p) => [p.head.ref, p.state]),
        await k.statuses(),
      ).toEqual([
        [k.branch, "open"],
        [row.branch, "open"],
      ]);
      expect(row.pr_url).toBe(prs[1]?.htmlUrl);
      expect(await k.runsOf()).toBe(k.runs);
    } finally {
      await settleSessions(two.ada.rt);
      await settleSessions(two.bob.rt);
      await two.close();
      rmSync(scratch, { recursive: true, force: true });
    }
  }, 300_000);

  // The sibling (the same bug class in the run's own push): GitHub answers all along, and a
  // commit reaches the task's branch while the rework runs. Before, the fetch ahead of the push
  // made --force-with-lease agree with GitHub and the rework's push overwrote it.
  it("memory (the run's own push): while Bob's rework runs, a commit is pushed to the task's branch on GitHub; the rework's push brings it in, so it survives under the rework on the same pull request", async () => {
    const two = await composeTwo({
      host: "memory",
      bench: {
        bob: { FORERUNNER_BENCH_CRITIC_REJECT: title, FORERUNNER_BENCH_CRITIC_REJECT_TIMES: "1" },
      },
    });
    const { bob } = two;
    const scratch = mkdtempSync(join(tmpdir(), "fr-w8h-push-run-"));
    try {
      const host = two.memory;
      if (!host) throw new Error("memory host");
      const made = await teamSite(two);
      await bob.client.createTask(made.id, {
        title,
        outcome: `${title} is done`,
        riskTier: 1,
        specialist: "coder",
      });
      const statuses = async () =>
        (await bob.client.tasks(made.id))
          .map((t) => `${t.title}=${t.status} (${t.display?.label})`)
          .join(", ");
      let reviewed = false;
      const rework = bob.holdModelCalls((r) => {
        if (detectRole(r).role === "critic") reviewed = true;
        return (
          reviewed &&
          detectRole(r).role === "specialist" &&
          JSON.stringify(r.messages).includes(title)
        );
      });
      const agent = await principalOf(bob.client);
      const started = await bob.client.startSession({ agentId: agent.id, projectId: made.id });
      await rework.waiting;
      const [pr] = (await two.pullRequests()).filter((p) => p.authorLogin === "bob");
      if (!pr) throw new Error("no pull request of bob's");
      const branch = pr.head.ref;
      const bare = (await host.getRepo(two.repo)).cloneUrl;
      execFileSync("git", ["clone", "-q", "-b", branch, bare, "copy"], { cwd: scratch });
      const copy = join(scratch, "copy");
      writeFileSync(join(copy, "PERSON.md"), "# Added on GitHub while the rework ran\n");
      const gc = (...args: string[]) =>
        execFileSync("git", ["-C", copy, ...args], { encoding: "utf8" }).trim();
      gc("add", "PERSON.md");
      gc(
        "-c",
        "user.name=Bob Ross",
        "-c",
        "user.email=bob@example.com",
        "commit",
        "-q",
        "-m",
        "A note pushed to the branch",
      );
      gc("push", "-q", "origin", branch);
      const theirs = gc("rev-parse", "HEAD");
      rework.release();
      await until(
        "Bob's session to end",
        async () => (await bob.client.session(started.session?.id ?? "")).status !== "running",
        statuses,
      );
      await settleSessions(bob.rt);
      const onGitHub = (...args: string[]) => {
        try {
          return execFileSync("git", ["--git-dir", bare, ...args], { encoding: "utf8" }).trim();
        } catch {
          return null;
        }
      };
      const head = onGitHub("rev-parse", `refs/heads/${branch}`) ?? "";
      expect(
        onGitHub("merge-base", "--is-ancestor", theirs, head),
        `${theirs} on ${branch} (${head}): ${onGitHub("log", "--oneline", "-5", head)}; ${await statuses()}`,
      ).toBe("");
      expect(onGitHub("show", `${head}:PERSON.md`)).toContain("Added on GitHub");
      const prs = (await two.pullRequests()).filter(
        (p) => p.authorLogin === "bob" && p.title === title,
      );
      expect(prs.map((p) => [p.number, p.state])).toEqual([[pr.number, "open"]]);
    } finally {
      await settleSessions(two.ada.rt);
      await settleSessions(two.bob.rt);
      await two.close();
      rmSync(scratch, { recursive: true, force: true });
    }
  }, 300_000);
});

/**
 * w8h-github-work-rest, wave 8 (W8g-ghw2-redo-branch, never cut until disproved). Bob's pull
 * request is merged on GitHub; he presses Redo while GitHub does not answer this computer. The
 * run goes on from the task's old branch (the last known pull request's), and its work is kept
 * while GitHub stays away. A run's own push gives a redo after a merge a fresh branch
 * (`freshBranch`); the kept push did not, so once GitHub answered the redo's pull request opened
 * on the branch of the merged one.
 */
describe("w8h-github-work-rest, wave 8: a redo kept while GitHub was away opens its pull request on a fresh branch (W8g-ghw2-redo-branch)", () => {
  it("memory: Bob's pull request is merged on GitHub; his Redo runs while GitHub does not answer and its work is kept; once GitHub answers, his Start opens the redo's pull request on a branch of its own (never the merged one's), with no specialist call", async () => {
    const two = await composeTwo({ host: "memory" });
    const { bob } = two;
    try {
      const host = two.memory;
      if (!host) throw new Error("memory host");
      const made = await teamSite(two);
      const title = "Write the about page in about.md";
      const task = await bob.client.createTask(made.id, {
        title,
        outcome: `${title} is done`,
        riskTier: 1,
        specialist: "coder",
      });
      const statuses = async () =>
        (await bob.client.tasks(made.id))
          .map((t) => `${t.title}=${t.status} (${t.display?.label})`)
          .join(", ");
      await startAndWait(bob, made.id, statuses);
      const [first] = (await two.pullRequests()).filter((p) => p.authorLogin === "bob");
      if (!first) throw new Error("no pull request of bob's");
      const oldBranch = first.head.ref;
      await host.asLogin("bob").mergePullRequest(two.repo, first.number);
      // Redo, as the row's button sends it, then GitHub stops answering this computer.
      const done = (await bob.client.tasks(made.id)).find((t) => t.id === task.id);
      await bob.client.taskAction(task.id, {
        version: done?.version ?? 0,
        action: "redo",
        note: "Add one line about the team",
      });
      bob.githubOff();
      await startAndWait(bob, made.id, statuses);
      const runsOf = async () =>
        (await bob.rt.store.run.list({ task_id: task.id } as never)).filter(
          (r) => r.specialist === "coder",
        ).length;
      const runs = await runsOf();
      expect(runs, await statuses()).toBe(2);
      const kept = (await bob.client.tasks(made.id)).find((t) => t.id === task.id);
      expect(kept?.display?.label, await statuses()).toBe(PR_WAITS_LABEL);
      // GitHub answers again; Bob's Start (another task ready) opens the redo's pull request.
      bob.githubOn();
      await bob.client.createTask(made.id, {
        title: "Write the team list in team.md",
        outcome: "team.md lists the team",
        riskTier: 1,
        specialist: "coder",
      });
      await startAndWait(bob, made.id, statuses);
      const row = await bob.rt.store.task.mustGet(task.id);
      const mine = (await two.pullRequests()).filter(
        (p) => p.authorLogin === "bob" && p.title === title,
      );
      expect(
        mine.map((p) => [
          p.number === first.number ? "first" : "redo",
          p.merged ? "merged" : p.state,
        ]),
        await statuses(),
      ).toEqual([
        ["first", "merged"],
        ["redo", "open"],
      ]);
      const redo = mine.find((p) => p.number !== first.number);
      expect(
        { head: redo?.head.ref, url: row.pr_url, branch: row.branch },
        `the merged pull request's branch is ${oldBranch}`,
      ).toEqual({ head: row.branch, url: redo?.htmlUrl, branch: expect.not.stringMatching(/^$/) });
      expect(redo?.head.ref).not.toBe(oldBranch);
      expect(await runsOf()).toBe(runs);
    } finally {
      await settleSessions(two.ada.rt);
      await settleSessions(two.bob.rt);
      await two.close();
    }
  }, 300_000);
});

/**
 * fixup-w8h-github-work-rest, wave 8 (W8f-left-2's siblings, review blocking 1). A task the person
 * redoes is done here: never held as 'done in a merged pull request', whatever follows the Redo
 * (the critic sends it back, Stop now during its review, a restart). Before:
 * - the task's own earlier pull request, once its redo moved to a fresh branch, read as
 *   "your other computer's merged pull request" (the board left out only the task's current
 *   branch and pull request), so the rework was dropped after 'Trying again.' and the next Start
 *   ran nothing;
 * - a Redo after Mark done held only while its reason still said 'Redo asked by you': the first
 *   send-back, Stop or Try again replaced it, and the task was held again.
 */
describe("w8h-github-work-rest, wave 8 (fixup): a task you redo is done here, never held by a merged pull request (W8f-left-2)", () => {
  const title = "Write the about page in about.md";
  const spec = { title, outcome: `${title} is done`, riskTier: 1, specialist: "coder" };
  const person = (events: { audience?: string; text: string }[]) =>
    events.filter((e) => e.audience === "person").map((e) => e.text);
  const MERGED = /merged pull request/;

  /**
   * The redo runs and the person presses Stop now during its review; after a restart the task is
   * Ready (row, start check, Next: nothing says a merged pull request did it), and the next Start
   * runs it: the critic sends it back once and the rework runs in the same session to its accept.
   */
  async function stoppedThenRedone(home: Home, projectId: string, taskId: string) {
    const statuses = async () =>
      (await home.client.tasks(projectId))
        .map((t) => `${t.title}=${t.status} (${t.display?.key}: ${t.display?.label}) ${t.reason}`)
        .join(", ");
    const isReview = (r: ModelRequest) =>
      detectRole(r).role === "critic" && JSON.stringify(r.messages).includes(title);
    const critic = home.holdModelCalls(isReview);
    const agent = await principalOf(home.client);
    const started = await home.client.startSession({ agentId: agent.id, projectId });
    const stopped = started.session?.id ?? "";
    expect(stopped, await statuses()).not.toBe("");
    await critic.waiting;
    await home.client.stopSession(stopped);
    critic.release();
    await until(
      `${home.humanName}'s stopped session to end`,
      async () => (await home.client.session(stopped)).status !== "running",
      statuses,
    );
    await settleSessions(home.rt);
    expect(person(await home.client.sessionEvents(stopped)).filter((l) => MERGED.test(l))).toEqual(
      [],
    );
    await home.restart();
    const row = (await home.client.tasks(projectId)).find((t) => t.id === taskId);
    expect(
      { status: row?.status, key: row?.display?.key, mergedPr: row?.display?.mergedPr ?? null },
      await statuses(),
    ).toEqual({ status: "ready", key: "ready", mergedPr: null });
    expect((await home.client.startCheck(projectId)).blocked ?? null, await statuses()).toBeNull();
    expect(
      ((await home.client.projectSummary(projectId)).next ?? []).filter((l) => MERGED.test(l)),
    ).toEqual([]);
    // The next Start runs it; the critic sends it back once and the rework goes on.
    home.bench.reject = [title];
    home.bench.rejectTimes = 1;
    const again = await startAndWait(home, projectId, statuses);
    const lines = person(await home.client.sessionEvents(again));
    expect(
      lines.filter((l) => MERGED.test(l)),
      lines.join("\n"),
    ).toEqual([]);
    expect(
      lines.some((l) => l.startsWith(`The coder started "${title}"`)),
      lines.join("\n"),
    ).toBe(true);
    expect(
      lines.some((l) => l.startsWith(`The critic sent "${title}" back`)),
      lines.join("\n"),
    ).toBe(true);
    expect(lines, lines.join("\n")).toContain(`The critic accepted "${title}".`);
    expect((await home.rt.store.task.mustGet(taskId)).status, await statuses()).toBe("done");
  }

  it("memory: Ada's own pull request for the task is merged on GitHub and she presses Redo; Stop now during the redo's review, a restart, and her next Start (sent back once by the critic) all keep it hers: it runs and is reworked, and nothing says your other computer's merged pull request did it", async () => {
    const two = await composeTwo({ host: "memory" });
    const { ada } = two;
    try {
      const host = two.memory;
      if (!host) throw new Error("memory host");
      const made = await teamSite(two);
      const task = await ada.client.createTask(made.id, spec);
      await startAndWait(ada, made.id, async () => "ada's first session");
      const first = (await two.pullRequests()).find(
        (p) => p.authorLogin === "ada" && p.title === title,
      );
      if (!first) throw new Error("no pull request of ada's");
      await host.asLogin("ada").mergePullRequest(two.repo, first.number);
      const done = (await ada.client.tasks(made.id)).find((t) => t.id === task.id);
      await ada.client.taskAction(task.id, {
        version: done?.version ?? 0,
        action: "redo",
        note: "Add a second paragraph",
      });
      await stoppedThenRedone(ada, made.id, task.id);
    } finally {
      await settleSessions(two.ada.rt);
      await settleSessions(two.bob.rt);
      await two.close();
    }
  }, 300_000);

  it("memory: Bob merges his pull request for the same work; Ada marks her task done and then presses Redo; Stop now during the redo's review, a restart, and her next Start (sent back once by the critic) all keep it hers: it runs and is reworked, never held by bob's merged pull request again", async () => {
    const two = await composeTwo({ host: "memory" });
    const { ada, bob } = two;
    try {
      const host = two.memory;
      if (!host) throw new Error("memory host");
      const made = await teamSite(two);
      await bob.client.createTask(made.id, spec);
      await startAndWait(bob, made.id, async () => "bob's session");
      await bob.rt.statusBoard.settled();
      const bobPr = (await two.pullRequests()).find(
        (p) => p.authorLogin === "bob" && p.title === title,
      );
      if (!bobPr) throw new Error("no pull request of bob's");
      await host.asLogin("bob").mergePullRequest(two.repo, bobPr.number);
      const task = await ada.client.createTask(made.id, spec);
      await ada.client.createTask(made.id, {
        title: "Write the team list in team.md",
        outcome: "team.md lists the team",
        riskTier: 1,
        specialist: "coder",
      });
      // Her Start leaves it (done in bob's merged pull request); she marks it done, then redoes it.
      await startAndWait(ada, made.id, async () => "ada's first session");
      const held = (await ada.client.tasks(made.id)).find((t) => t.id === task.id);
      expect(held?.display?.mergedPr).toBe(bobPr.number);
      await ada.client.taskAction(task.id, { version: held?.version ?? 0, action: "mark_done" });
      const done = (await ada.client.tasks(made.id)).find((t) => t.id === task.id);
      expect(done?.status).toBe("done");
      await ada.client.taskAction(task.id, {
        version: done?.version ?? 0,
        action: "redo",
        note: "Write it our own way",
      });
      await stoppedThenRedone(ada, made.id, task.id);
    } finally {
      await settleSessions(two.ada.rt);
      await settleSessions(two.bob.rt);
      await two.close();
    }
  }, 300_000);
});

/**
 * w8h-github-words, wave 8 (W8h-ghw3-stopreview, never cut: money; W8g-ghw-B5case's sibling).
 * The case above keeps the result of a stopped review only for work whose pull request waits for
 * GitHub. Any finished work is paid for once: when the person presses Stop now while the critic
 * reviews it, the next Start reviews the kept result with no specialist call (the review-only
 * pass), after a restart too, and GET /costs shows one coder run.
 */
describe("w8h-github-words, wave 8: work whose review you stopped is reviewed next time, never paid again (W8h-ghw3-stopreview)", () => {
  const NOTE = "Write the meeting note in meeting.md";
  const person = (events: { audience?: string; text: string }[]) =>
    events.filter((e) => e.audience === "person").map((e) => e.text);

  it("memory: Bob's Stop now during the critic's review puts the task back to Ready; after a restart his next Start reviews the kept work with no coder call, the review runs once, its pull request opens, and GET /costs shows one coder run", async () => {
    const two = await composeTwo({ host: "memory" });
    const { bob } = two;
    try {
      const made = await teamSite(two);
      const task = await bob.client.createTask(made.id, {
        title: NOTE,
        outcome: "meeting.md holds one line",
        riskTier: 1,
        specialist: "coder",
      });
      const statuses = async () =>
        (await bob.client.tasks(made.id))
          .map((t) => `${t.title}=${t.status} (${t.display?.label})`)
          .join(", ");
      const isWork = (r: ModelRequest) =>
        detectRole(r).role === "specialist" && JSON.stringify(r.messages).includes(NOTE);
      const isReview = (r: ModelRequest) =>
        detectRole(r).role === "critic" && JSON.stringify(r.messages).includes(NOTE);
      const workCalls = () => bob.modelCalls.filter(isWork).length;
      const runsOf = async (key: string) =>
        (await bob.client.costs({ projectId: made.id })).bySpecialist.find((b) => b.key === key)
          ?.runs ?? 0;
      const coderRuns = () => runsOf("coder");
      const critic = bob.holdModelCalls(isReview);
      const agent = await principalOf(bob.client);
      const started = await bob.client.startSession({ agentId: agent.id, projectId: made.id });
      const first = started.session?.id ?? "";
      await critic.waiting;
      // The coder finished; the person stops the session while the critic reviews its work.
      await bob.client.stopSession(first);
      critic.release();
      await until(
        "Bob's stopped session to end",
        async () => (await bob.client.session(first)).status !== "running",
        statuses,
      );
      await settleSessions(bob.rt);
      const calls = workCalls();
      expect(calls, await statuses()).toBeGreaterThan(0);
      const rowOf = async () => (await bob.client.tasks(made.id)).find((t) => t.id === task.id);
      expect((await rowOf())?.status, await statuses()).toBe("ready");
      expect(await coderRuns(), await statuses()).toBe(1);

      // The kept result survives a restart; the next Start reviews it, with no coder call.
      await bob.restart();
      const reviewsBefore = await runsOf("critic");
      const second = await startAndWait(bob, made.id, statuses);
      const lines = person(await bob.client.sessionEvents(second));
      expect(lines, lines.join("\n")).toContain(
        `The critic reviews "${NOTE}": its work was done in an earlier session.`,
      );
      expect(workCalls(), lines.join("\n")).toBe(calls);
      expect((await runsOf("critic")) - reviewsBefore, lines.join("\n")).toBe(1);
      expect(lines.filter((l) => l === `The critic accepted "${NOTE}".`)).toHaveLength(1);
      expect((await rowOf())?.status, await statuses()).toBe("done");
      expect(await coderRuns(), await statuses()).toBe(1);
      expect(
        (await two.pullRequests())
          .filter((p) => p.authorLogin === "bob" && p.title === NOTE)
          .map((p) => p.state),
      ).toEqual(["open"]);
    } finally {
      await settleSessions(two.ada.rt);
      await settleSessions(two.bob.rt);
      await two.close();
    }
  }, 300_000);
});

/**
 * w8h-github-words, wave 8 (W8h-ghw3-dialogstale, never cut: a false promise in the Start
 * dialog). The dialog's check priced and named the work from the board's earlier read, so it
 * said 'This session runs "X" (about $0.02)' for a task the session then held (another
 * Forerunner's pull request for the same work, read since), and the session ran nothing. The
 * check now reads GitHub again when its last read is older than a few seconds (a read costs no
 * model money), so the hold that appears between two reads is said before Start.
 */
describe("w8h-github-words, wave 8: the Start dialog reads GitHub again before it promises a run (W8h-ghw3-dialogstale)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  it("memory: Ada's dialog names her task; Bob opens his pull request for the same work; a minute later her dialog's check names his pull request in Next's words and promises no run, and her Start runs nothing", async () => {
    const two = await composeTwo({ host: "memory" });
    const { ada, bob } = two;
    try {
      const made = await teamSite(two);
      const title = "Write the office hours in hours.md";
      const spec = { title, outcome: `${title} is done`, riskTier: 1, specialist: "coder" };
      const task = await ada.client.createTask(made.id, spec);
      const statuses = async () =>
        (await ada.client.tasks(made.id))
          .map((t) => `${t.title}=${t.status} (${t.display?.label})`)
          .join(", ");
      // The first read: nothing holds it, and the dialog names it.
      const first = await ada.client.startCheck(made.id);
      expect(
        first.runnable.map((t) => t.title),
        await statuses(),
      ).toEqual([title]);
      expect(first.blocked ?? null).toBeNull();
      // Bob's Forerunner opens its pull request for the same work.
      await bob.client.createTask(made.id, spec);
      await startAndWait(bob, made.id, async () => "bob's session");
      await bob.rt.statusBoard.settled();
      const bobPr = (await two.pullRequests()).find(
        (p) => p.authorLogin === "bob" && p.title === title,
      );
      if (!bobPr) throw new Error("no pull request of bob's");
      // A minute later Ada opens the dialog again: its check reads GitHub again.
      const passes = intervalPasses();
      await passes();
      const said = `"${title}" waits for bob's pull request #${bobPr.number}, which does the same work.`;
      const second = await ada.client.startCheck(made.id);
      expect(
        second.runnable.map((t) => t.title),
        await statuses(),
      ).toEqual([]);
      expect(second.blocked?.sentence, await statuses()).toBe(said);
      // What the dialog said is what a Start does: nothing runs, nothing is paid.
      const refused = await ada.client
        .startSession({ agentId: (await principalOf(ada.client)).id, projectId: made.id })
        .then(
          () => null,
          (e: unknown) => e,
        );
      expect(refused, await statuses()).toBeInstanceOf(ApiError);
      expect((refused as ApiError).message).toBe(said);
      expect(await ada.rt.store.run.list({ task_id: task.id } as never)).toEqual([]);
    } finally {
      await settleSessions(two.ada.rt);
      await settleSessions(two.bob.rt);
      await two.close();
    }
  }, 300_000);
});

/**
 * w8h-github-words, wave 8 (W8g-ghw-guide, never cut: a false sentence the person reads). The
 * user guide said a task not begun on this computer cannot begin without GitHub and reads
 * "Waiting for GitHub". That holds only when git cannot reach GitHub either (the case above cuts
 * both). With only GitHub's API down, a new task's copy is fetched over git from the address
 * remembered here, and the task runs; its pull request waits, as for any work done while GitHub
 * does not answer. The guide now says both, and this case checks the first.
 */
describe("w8h-github-words, wave 8: with only GitHub's API down, a new task's copy comes over git and the task runs (W8g-ghw-guide)", () => {
  const person = (events: { audience?: string; text: string }[]) =>
    events.filter((e) => e.audience === "person").map((e) => e.text);

  it("http: after a restart Bob's API is cut but git answers; a new task with no copy on his computer is fetched over git from the address remembered here, runs, and is accepted with its pull request waiting (never 'Waiting for GitHub'); once GitHub answers his next Start opens it with no model call", async () => {
    const two = await composeTwo({ host: "http", gitCut: { bob: true } });
    const { bob } = two;
    try {
      const made = await teamSite(two);
      const FIRST = "Write the welcome note in welcome.md";
      const NEW = "Write the team list in team.md";
      const statuses = async () =>
        (await bob.client.tasks(made.id))
          .map((t) => `${t.title}=${t.status} (${t.display?.label})`)
          .join(", ");
      const callsFor = (title: string) =>
        bob.modelCalls.filter(
          (r) => detectRole(r).role === "specialist" && JSON.stringify(r.messages).includes(title),
        ).length;
      // A first session while GitHub answers: the repository's address is known here from now on.
      await bob.client.createTask(made.id, {
        title: FIRST,
        outcome: "welcome.md says welcome",
        riskTier: 1,
        specialist: "coder",
      });
      await startAndWait(bob, made.id, statuses);
      const fresh = await bob.client.createTask(made.id, {
        title: NEW,
        outcome: "team.md lists the team",
        riskTier: 1,
        specialist: "coder",
      });
      await bob.restart();
      const copy = join(bob.rt.dirs.worktrees, safeSegment(fresh.id));
      expect(existsSync(copy), "no copy of the new task on Bob's computer yet").toBe(false);
      const writesBefore = two.writesBy("bob").length;
      // Only GitHub's API is down: git still answers.
      bob.githubOff();
      const cut = await startAndWait(bob, made.id, statuses);
      const row = (await bob.client.tasks(made.id)).find((t) => t.id === fresh.id);
      expect({ status: row?.status, label: row?.display?.label }, await statuses()).toEqual({
        status: "done",
        label: PR_WAITS_LABEL,
      });
      expect(callsFor(NEW)).toBeGreaterThan(0);
      const lines = person(await bob.client.sessionEvents(cut));
      expect(lines.filter((l) => l === prWaitsLine(NEW))).toHaveLength(1);
      expect(lines).not.toContain(githubWaitLine(NEW));
      expect(two.writesBy("bob").length).toBe(writesBefore);
      expect((await two.pullRequests()).filter((p) => p.title === NEW)).toEqual([]);
      // GitHub answers: the next Start opens its pull request, with no model call.
      bob.githubOn();
      const calls = bob.modelCalls.length;
      await startAndWait(bob, made.id, statuses);
      expect(
        (await two.pullRequests())
          .filter((p) => p.authorLogin === "bob" && p.title === NEW)
          .map((p) => p.state),
        await statuses(),
      ).toEqual(["open"]);
      expect(bob.modelCalls.length).toBe(calls);
    } finally {
      await settleSessions(two.ada.rt);
      await settleSessions(two.bob.rt);
      await two.close();
    }
  }, 300_000);
});

/**
 * w8h-github-words, wave 8 (W8g-feed2-cutline, never cut: a false impression the person reads).
 * While GitHub cannot be read, the Overview's On GitHub block kept 'Read from GitHub 1 minute
 * ago.' and the old lines with no word that GitHub cannot be read now. Its block now says so in
 * one line with since when (the board's kept last-read-failed mark, so a restart keeps it), and
 * the line goes once a read works.
 */
describe("w8h-github-words, wave 8: the On GitHub block says when GitHub cannot be read now (W8g-feed2-cutline)", () => {
  it("memory: Ada sees bob's Forerunner under On GitHub; GitHub stops answering her: the block says 'GitHub cannot be read right now (since HH:MM).' above its last read's line, after a restart too; once GitHub answers the line is gone", async () => {
    const two = await composeTwo({ host: "memory" });
    const { ada, bob } = two;
    try {
      const made = await teamSite(two);
      await bob.client.createTask(made.id, {
        title: "Write the team page in team.md",
        outcome: "team.md lists the team",
        riskTier: 1,
        specialist: "coder",
      });
      await startAndWait(bob, made.id, async () => "bob's session");
      await bob.rt.statusBoard.settled();
      const project = await ada.rt.store.project.mustGet(made.id);
      expect((await ada.rt.statusBoard.readBoard(project)).ok).toBe(true);
      const before = await ada.client.onGitHub(made.id);
      expect(before.writers.map((w) => w.login)).toEqual(["bob"]);
      expect(before.unreadLine ?? null).toBeNull();
      // GitHub stops answering Ada: a read fails (as the feed's poll or a Start reads).
      ada.githubOff();
      expect((await ada.rt.statusBoard.readBoard(project)).ok).toBe(false);
      const failedAt = ada.rt.statusBoard.read(made.id).lastReadFailed ?? "";
      const zone = (await ada.rt.store.human.get(ada.rt.human.id))?.timezone ?? undefined;
      const line = `GitHub cannot be read right now (since ${clockTime(failedAt, zone, Date.now())}).`;
      const cut = await ada.client.onGitHub(made.id);
      expect(cut.unreadLine).toBe(line);
      // w8f-words-fake (W8h-ghwd-cutread): under that line, the last read's age says "Last read".
      expect(cut.readLine).toMatch(/^Last read from GitHub /);
      expect(cut.writers.map((w) => w.login)).toEqual(["bob"]);
      // A restart keeps the mark: the block still says it.
      await ada.restart();
      expect((await ada.client.onGitHub(made.id)).unreadLine).toBe(line);
      // GitHub answers again: a read works and the line is gone.
      ada.githubOn();
      expect(
        (await ada.rt.statusBoard.readBoard(await ada.rt.store.project.mustGet(made.id))).ok,
      ).toBe(true);
      const back = await ada.client.onGitHub(made.id);
      expect(back.unreadLine ?? null).toBeNull();
      expect(back.readLine).toMatch(/^Read from GitHub /);
    } finally {
      await settleSessions(ada.rt);
      await settleSessions(bob.rt);
      await two.close();
    }
  }, 300_000);
});

/**
 * w8h-github-words, wave 8 (W8g-feed2-firstsight, never cut: W8e-left-95's sibling, a sentence the
 * user guide promises: "after each of its sessions, one Updates line says what it did"). When Ada
 * first saw Bob's Forerunner its comment had no Last session line yet (his first session was
 * running), so nothing was told for him; then three of his sessions ended before her next read,
 * and the feed told only the comment's current line (the last session). Each session not yet
 * told is told, also after such a first sight.
 */
describe("w8h-github-words, wave 8: each of Bob's sessions is told after a first sight with no Last session line (W8g-feed2-firstsight)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  it("memory: Ada first sees bob's Forerunner while his first session runs; his three sessions end before her next read; her Updates get one line for each, naming its task, and nothing more at the read after", async () => {
    const two = await composeTwo({ host: "memory" });
    try {
      const { ada, bob } = two;
      const made = await teamSite(two);
      const intervalPassed = intervalPasses();
      const linesOf = async (home: Home) => {
        const me = await home.client.me();
        return (await home.client.inbox(me.id)).messages.map((m) => m.body);
      };
      const sessionLines = async () =>
        (await linesOf(ada)).filter((l) => l.startsWith(`bob's Forerunner on "Team site": `));
      const saw = async () =>
        `Bob's tasks: ${(await bob.client.tasks(made.id)).map((t) => `${t.title}=${t.status}`).join(", ")}; Ada's Updates: ${JSON.stringify(await linesOf(ada))}`;
      const add = (title: string) =>
        bob.client.createTask(made.id, {
          title,
          outcome: `${title} is done`,
          riskTier: 1,
          specialist: "coder",
        });
      const TITLES = [
        "Write the team page in team.md",
        "Write the news page in news.md",
        "Write the about page in about.md",
      ] as const;
      // Bob's first session runs: his comment says what he works on, with no Last session line.
      await add(TITLES[0]);
      const coder = bob.holdModelCalls(
        (r) =>
          detectRole(r).role === "specialist" && JSON.stringify(r.messages).includes(TITLES[0]),
      );
      const agent = await principalOf(bob.client);
      const started = await bob.client.startSession({ agentId: agent.id, projectId: made.id });
      const first = started.session?.id ?? "";
      await coder.waiting;
      await bob.rt.statusBoard.settled();
      // Ada's feed sees him for the first time: the first-writer line only.
      await intervalPassed();
      await ada.rt.githubFeed.tick();
      expect(await linesOf(ada), await saw()).toContain(
        `bob's Forerunner works on "Team site" too: its work shows under On GitHub.`,
      );
      expect(await sessionLines()).toEqual([]);
      // His three sessions end before her next read.
      coder.release();
      await until(
        "Bob's first session to end",
        async () => (await bob.client.session(first)).status !== "running",
        saw,
      );
      await settleSessions(bob.rt);
      await bob.rt.statusBoard.settled();
      for (const title of TITLES.slice(1)) {
        await add(title);
        await startAndWait(bob, made.id, saw);
        await bob.rt.statusBoard.settled();
      }
      await intervalPassed();
      await ada.rt.githubFeed.tick();
      const told = await sessionLines();
      expect(new Set(told), await saw()).toEqual(
        new Set(TITLES.map((t) => `bob's Forerunner on "Team site": did 1 task ("${t}").`)),
      );
      expect(told).toHaveLength(3);
      // The next read tells nothing again.
      await intervalPassed();
      await ada.rt.githubFeed.tick();
      expect(await sessionLines()).toHaveLength(3);
    } finally {
      await settleSessions(two.ada.rt);
      await settleSessions(two.bob.rt);
      await two.close();
    }
  }, 300_000);
});

/**
 * w8h-github-words, wave 8 (W8g-ghw2-lastresult): the Last result of a session whose task's pull
 * request waits for GitHub read 'Did 1 task: "X". Nothing left.' without the wait, while Next and
 * the row said it. It now says the wait in Next's words, and no "Nothing left." (the pull request
 * is still to open); the Session page's summary is the same text, after a restart too.
 */
describe("w8h-github-words, wave 8: the Last result says a done task's pull request waits for GitHub (W8g-ghw2-lastresult)", () => {
  it("memory: GitHub stops answering Bob while his coder works; his Session page and Next say '\"X\": its pull request opens at your next Start once GitHub answers.', his Last result 'Its pull request waits for GitHub.', never 'Nothing left.', after a restart too", async () => {
    const two = await composeTwo({ host: "memory" });
    const { bob } = two;
    try {
      const made = await teamSite(two);
      const TITLE = "Write the opening hours in open.md";
      await bob.client.createTask(made.id, {
        title: TITLE,
        outcome: "open.md lists the opening hours",
        riskTier: 1,
        specialist: "coder",
      });
      const statuses = async () =>
        (await bob.client.tasks(made.id))
          .map((t) => `${t.title}=${t.status} (${t.display?.label})`)
          .join(", ");
      const held = bob.holdModelCalls(
        (r) => detectRole(r).role === "specialist" && JSON.stringify(r.messages).includes(TITLE),
      );
      const agent = await principalOf(bob.client);
      const started = await bob.client.startSession({ agentId: agent.id, projectId: made.id });
      const sessionId = started.session?.id ?? "";
      await held.waiting;
      bob.githubOff();
      held.release();
      await until(
        "Bob's session to end",
        async () => (await bob.client.session(sessionId)).status !== "running",
        statuses,
      );
      await settleSessions(bob.rt);
      const said = prWaitsNext(TITLE);
      const expectSaid = async () => {
        const summary = await bob.client.projectSummary(made.id);
        const last = summary.lastSession?.summary ?? "";
        const page = (await bob.client.session(sessionId)).summary ?? "";
        for (const text of [last, page]) {
          expect(text, await statuses()).toContain(`Did 1 task: "${TITLE}".`);
          expect(text).not.toContain("Nothing left.");
        }
        // The session page says it once; on the Overview, Next says it and the Last result
        // beside it says the fact shorter (w8i-redo-words, W8h-wr7-oneplace: before, both).
        expect(page.split(said).length - 1, page).toBe(1);
        expect(summary.next).toContain(said);
        expect(last).toContain(`Did 1 task: "${TITLE}". Its pull request waits for GitHub.`);
        expect(last.split(said).length - 1, last).toBe(0);
      };
      await expectSaid();
      await bob.restart();
      await expectSaid();
    } finally {
      await settleSessions(two.ada.rt);
      await settleSessions(two.bob.rt);
      await two.close();
    }
  }, 300_000);
});

/**
 * w8h-github-words, wave 8 (W8g-feed2-reads): the Overview's pull request listing read the
 * repository, its branch's rules and the branch unconditionally at every read (every minute while
 * shown). They are conditional reads now: the second listing's reads of them are 304s with
 * If-None-Match (free of GitHub's rate limit), and the listing says the same.
 */
describe("w8h-github-words, wave 8: the pull request listing's repository and rules reads are conditional (W8g-feed2-reads)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  it("http: Ada's pull request waits for her Merge; her Overview lists it twice; the second listing reads the repository, rules/branches/main and branches/main as 304s with If-None-Match", async () => {
    const two = await composeTwo({ host: "http" });
    const { ada } = two;
    try {
      const http = two.http;
      if (!http) throw new Error("http host");
      const made = await teamSite(two);
      await ada.client.createTask(made.id, {
        title: "Write the welcome note in welcome.md",
        outcome: "welcome.md says welcome",
        riskTier: 1,
        specialist: "coder",
      });
      await startAndWait(ada, made.id, async () => "ada's session");
      const intervalPassed = intervalPasses();
      const watched = new Set([
        "/repos/team/shared",
        "/repos/team/shared/rules/branches/main",
        "/repos/team/shared/branches/main",
      ]);
      const reads = () =>
        http
          .requests()
          .filter((r) => r.auth?.login === "ada" && r.method === "GET" && watched.has(r.path));
      const first = await ada.client.projectPullRequests(made.id);
      expect(first.waiting.length, JSON.stringify(first)).toBeGreaterThan(0);
      const afterFirst = reads().length;
      expect(new Set(reads().map((r) => r.path)), JSON.stringify(reads())).toEqual(watched);
      await intervalPassed();
      const again = await ada.client.projectPullRequests(made.id);
      expect(again.waiting.map((w) => w.number)).toEqual(first.waiting.map((w) => w.number));
      const second = reads().slice(afterFirst);
      expect(new Set(second.map((r) => r.path)), JSON.stringify(second)).toEqual(watched);
      for (const r of second)
        expect([r.path, r.status, !!r.ifNoneMatch], JSON.stringify(second)).toEqual([
          r.path,
          304,
          true,
        ]);
    } finally {
      await settleSessions(two.ada.rt);
      await settleSessions(two.bob.rt);
      await two.close();
    }
  }, 300_000);
});

/**
 * w8h-github-words, wave 8 (fixup, review blocking 1; design section 5 rule 5): the session's
 * result said every task that waits for GitHub in a sentence of its own: four tasks whose pull
 * requests waited made four sentences after "Did 4 tasks", and so did the pull requests a later
 * Start opened, or found GitHub still not answering for, and the tasks that could not begin. Each
 * is one sentence now that names up to three tasks, then "and 1 more", where the person reads the
 * result (the Overview's Last result and the Session page), after a restart too.
 */
describe("w8h-github-words, wave 8 (fixup): the result names up to three tasks that wait for GitHub, then 'and N more' (W8g-ghw2-lastresult)", () => {
  it("http: Bob's API is cut but git answers; four new tasks run and their pull requests wait; his next Starts (still cut, then GitHub back) and a project never run here say each wait in one sentence with three names and '1 more', never one sentence per task", async () => {
    const two = await composeTwo({ host: "http" });
    const { bob } = two;
    try {
      const made = await teamSite(two);
      const statuses = async () =>
        (await bob.client.tasks(made.id))
          .map((t) => `${t.title}=${t.status} (${t.display?.label})`)
          .join(", ");
      // The Overview's Last result is the session page's, read beside Next (`overview`).
      const resultOf = async (
        projectId: string,
        sessionId: string,
        overview: (page: string) => string = (page) => page,
      ) => {
        const last = (await bob.client.projectSummary(projectId)).lastSession?.summary ?? "";
        const page = (await bob.client.session(sessionId)).summary ?? "";
        expect(last).toBe(overview(page));
        return page;
      };
      // A first session while GitHub answers: the repository's address is known here from now on.
      await bob.client.createTask(made.id, {
        title: "Write the welcome note in welcome.md",
        outcome: "welcome.md says welcome",
        riskTier: 1,
        specialist: "coder",
      });
      await startAndWait(bob, made.id, statuses);
      const FOUR = ["Write a.md", "Write b.md", "Write c.md", "Write d.md"];
      for (const title of FOUR)
        await bob.client.createTask(made.id, {
          title,
          outcome: `${title.slice(6)} holds one line`,
          riskTier: 1,
          specialist: "coder",
        });
      const named = '"Write a.md", "Write b.md", "Write c.md" and 1 more';
      bob.githubOff();
      const cut = await startAndWait(bob, made.id, statuses);
      const waits = `${named}: their pull requests open at your next Start once GitHub answers.`;
      const expectWaits = async () => {
        // w8i-redo-minor-b (W8i-rw-groupedrepeat): the Overview's Last result says the grouped
        // wait once, beside Next's lines for the three it names (before: the same as the page).
        const text = await resultOf(made.id, cut, (page) =>
          page.replace(
            `Did 4 tasks: ${named}. ${waits}`,
            `Did 4 tasks: ${named}. Their pull requests wait for GitHub.`,
          ),
        );
        expect(text, await statuses()).toContain(`Did 4 tasks: ${named}. ${waits}`);
        for (const title of FOUR) expect(text).not.toContain(prWaitsNext(title));
        expect(text).not.toContain("Nothing left.");
      };
      await expectWaits();
      await bob.restart();
      await expectWaits();

      // Still cut: the next Start finds GitHub not answering for the four kept pull requests.
      const still = await startAndWait(bob, made.id, statuses);
      const stillText = await resultOf(made.id, still);
      expect(stillText, await statuses()).toContain(
        `GitHub still did not answer: the pull requests of ${named} open at your next Start once it does.`,
      );
      for (const title of FOUR) expect(stillText).not.toContain(prStillWaitsLine(title));

      // A project never run on this computer: its four tasks cannot begin.
      const notes = await bob.client.createProject({
        name: "Bob's notes",
        goal: "Notes for the team",
        repos: ["team/empty"],
      });
      for (const title of FOUR)
        await bob.client.createTask(notes.id, {
          title,
          outcome: `${title.slice(6)} holds one line`,
          riskTier: 1,
          specialist: "coder",
        });
      const notesSession = await startAndWait(bob, notes.id, statuses);
      const notesText = await resultOf(notes.id, notesSession);
      expect(notesText, await statuses()).toContain(
        `${named} could not begin because GitHub did not answer; they run at your next Start once GitHub answers.`,
      );
      for (const title of FOUR) expect(notesText).not.toContain(githubWaitLine(title));
      expect(notesText).not.toContain("ready to continue");

      // GitHub answers: the next Start opens the four pull requests, said in one sentence.
      bob.githubOn();
      const back = await startAndWait(bob, made.id, statuses);
      const opened = (await two.pullRequests()).filter(
        (p) => p.authorLogin === "bob" && FOUR.includes(p.title),
      );
      expect(
        opened.map((p) => p.state),
        await statuses(),
      ).toEqual(["open", "open", "open", "open"]);
      const backText = await resultOf(made.id, back);
      expect(backText).toContain(`GitHub answered: ${named} have their pull requests now.`);
      for (const p of opened) expect(backText).not.toContain(prOpenedLine(p.title, p.number));
    } finally {
      await settleSessions(two.ada.rt);
      await settleSessions(two.bob.rt);
      await two.close();
    }
  }, 300_000);
});

/**
 * w8i-redo-words, wave 8 (W8h-ghw3-repeat; review non-blocking 6 of w8h-github-work-rest): a hold
 * is said once in the log, by the Start that found it. Before, every Start in the project said
 * each held task's line again ('"X" is done in bob's merged pull request #N: mark it done in
 * Tasks.' in session after session; bench D1 and D2). A later Start keeps it in Details.
 */
describe("w8i-redo-words, wave 8: a held task's line is said once in the log, not at every Start (W8h-ghw3-repeat)", () => {
  it("memory: Bob merges the same work; Ada's first Start says the held line once; her second Start (another task ready) says it only in Details", async () => {
    const two = await composeTwo({ host: "memory" });
    const { ada, bob } = two;
    try {
      const host = two.memory;
      if (!host) throw new Error("memory host");
      const made = await teamSite(two);
      const title = "Write the about page in about.md";
      const spec = { title, outcome: `${title} is done`, riskTier: 1, specialist: "coder" };
      await bob.client.createTask(made.id, spec);
      await startAndWait(bob, made.id, async () => "bob's session");
      await bob.rt.statusBoard.settled();
      const bobPr = (await two.pullRequests()).find(
        (p) => p.authorLogin === "bob" && p.title === title,
      );
      if (!bobPr) throw new Error("no pull request of bob's");
      await host.asLogin("bob").mergePullRequest(two.repo, bobPr.number);
      await ada.client.createTask(made.id, spec);
      const statuses = async () =>
        (await ada.client.tasks(made.id))
          .map((t) => `${t.title}=${t.status} (${t.display?.label})`)
          .join(", ");
      const said = `"${title}" is done in bob's merged pull request #${bobPr.number}: mark it done in Tasks.`;
      const linesOf = async (sessionId: string) => {
        const events = await ada.client.sessionEvents(sessionId);
        return {
          person: events.filter((e) => e.audience === "person").map((e) => e.text),
          detail: events.filter((e) => e.audience !== "person").map((e) => e.text),
        };
      };
      for (const [i, other] of [
        "Write the team list in team.md",
        "Write the contact page in contact.md",
      ].entries()) {
        await ada.client.createTask(made.id, {
          title: other,
          outcome: `${other} is done`,
          riskTier: 1,
          specialist: "coder",
        });
        const sessionId = await startAndWait(ada, made.id, statuses);
        const lines = await linesOf(sessionId);
        // The first Start says it; the second only in Details (before: in both logs).
        expect(
          lines.person.filter((l) => l === said),
          `Start ${i + 1}: ${lines.person.join("\n")}`,
        ).toHaveLength(i === 0 ? 1 : 0);
        expect(
          lines.detail.filter((l) => l === said),
          `Start ${i + 1}: ${lines.detail.join("\n")}`,
        ).toHaveLength(i === 0 ? 0 : 1);
        // Next still says it on every read; the task is still held.
        expect((await ada.client.projectSummary(made.id)).next).toContain(said);
      }
    } finally {
      await settleSessions(two.ada.rt);
      await settleSessions(two.bob.rt);
      await two.close();
    }
  }, 300_000);
});

/**
 * w8i-redo-minor-a, wave 8 (W8i-rw-holdrepeat; area 5 fix's new problem): W8h-ghw3-repeat said
 * an unchanged hold once in the log, but the session's result (the Overview's Last result, the
 * session page) and the Inbox's Update still said the held task's line again for each Start that
 * met it. Now a hold an earlier session already said, unchanged, is left out of both; Next and
 * the task's row keep it.
 */
describe("w8i-redo-minor-a, wave 8: an unchanged hold is said once in the Last result and the Update (W8i-rw-holdrepeat)", () => {
  it("memory: Bob merges the same work; Ada's first Start says the held line in its result and Update; her second Start does not, while Next and the row keep it", async () => {
    const two = await composeTwo({ host: "memory" });
    const { ada, bob } = two;
    try {
      const host = two.memory;
      if (!host) throw new Error("memory host");
      const made = await teamSite(two);
      const title = "Write the about page in about.md";
      const spec = { title, outcome: `${title} is done`, riskTier: 1, specialist: "coder" };
      await bob.client.createTask(made.id, spec);
      await startAndWait(bob, made.id, async () => "bob's session");
      await bob.rt.statusBoard.settled();
      const bobPr = (await two.pullRequests()).find(
        (p) => p.authorLogin === "bob" && p.title === title,
      );
      if (!bobPr) throw new Error("no pull request of bob's");
      await host.asLogin("bob").mergePullRequest(two.repo, bobPr.number);
      await ada.client.createTask(made.id, spec);
      const statuses = async () =>
        (await ada.client.tasks(made.id))
          .map((t) => `${t.title}=${t.status} (${t.display?.label})`)
          .join(", ");
      const said = `"${title}" is done in bob's merged pull request #${bobPr.number}: mark it done in Tasks.`;
      const me = await ada.client.me();
      const updates = async () =>
        (await ada.client.inbox(me.id)).messages
          .filter((m) => m.projectId === made.id)
          .map((m) => m.body);
      for (const [i, other] of [
        "Write the team list in team.md",
        "Write the contact page in contact.md",
      ].entries()) {
        await ada.client.createTask(made.id, {
          title: other,
          outcome: `${other} is done`,
          riskTier: 1,
          specialist: "coder",
        });
        const sessionId = await startAndWait(ada, made.id, statuses);
        const overview = await ada.client.projectSummary(made.id);
        const last = overview.lastSession?.summary ?? "";
        const page = (await ada.client.session(sessionId)).summary ?? "";
        // The first Start's result says the hold; the second's does not (before: both did).
        expect(last.includes(said), `Start ${i + 1}: ${last}`).toBe(i === 0);
        expect(page.includes(said), `Start ${i + 1}: ${page}`).toBe(i === 0);
        // What the Start did is still said.
        expect(last, `Start ${i + 1}`).toContain(`"${other}"`);
        // One Update says it, the first Start's (before: one per Start).
        const bodies = await updates();
        expect(
          bodies.filter((b) => b.includes(said)),
          `Start ${i + 1}: ${bodies.join(" | ")}`,
        ).toHaveLength(1);
        // Next and the row keep it on every read.
        expect(overview.next).toContain(said);
        const row = (await ada.client.tasks(made.id)).find(
          (t) => t.title === title && t.status === "ready",
        );
        expect(row?.display?.label, await statuses()).toBe(
          `Done in bob's merged pull request #${bobPr.number}`,
        );
      }
    } finally {
      await settleSessions(two.ada.rt);
      await settleSessions(two.bob.rt);
      await two.close();
    }
  }, 300_000);
});

/**
 * w8i-redo-minor-b, wave 8 (W8i-ma-holdthin, W8i-rw-holdrepeat's sibling): a Start whose only
 * news is a hold an earlier session already said read "Nothing could run: no task is ready." (or
 * "Nothing ran.") while Next said why. The Start dialog refuses a Start when every ready task is
 * held, so such a session is one that did not pass it: a Start pressed while Ada's session ran,
 * which waits and leaves the waiting line when that one ends (`requestStart`, as the route's kept
 * start does), with only the held task ready then.
 */
describe("w8i-redo-minor-b, wave 8: a Start whose only news is a hold said before says the task still waits (W8i-ma-holdthin)", () => {
  it("memory: Bob merges the same work; Ada's Start does her other task and says the held line; the Start that waited for it says the task still waits, not 'Nothing could run'", async () => {
    const two = await composeTwo({ host: "memory" });
    const { ada, bob } = two;
    try {
      const host = two.memory;
      if (!host) throw new Error("memory host");
      const made = await teamSite(two);
      const title = "Write the about page in about.md";
      const spec = { title, outcome: `${title} is done`, riskTier: 1, specialist: "coder" };
      await bob.client.createTask(made.id, spec);
      await startAndWait(bob, made.id, async () => "bob's session");
      await bob.rt.statusBoard.settled();
      const bobPr = (await two.pullRequests()).find(
        (p) => p.authorLogin === "bob" && p.title === title,
      );
      if (!bobPr) throw new Error("no pull request of bob's");
      await host.asLogin("bob").mergePullRequest(two.repo, bobPr.number);
      await ada.client.createTask(made.id, spec);
      const other = "Write the team list in team.md";
      await ada.client.createTask(made.id, {
        title: other,
        outcome: `${other} is done`,
        riskTier: 1,
        specialist: "coder",
      });
      const statuses = async () =>
        (await ada.client.tasks(made.id))
          .map((t) => `${t.title}=${t.status} (${t.display?.label})`)
          .join(", ");
      const said = `"${title}" is done in bob's merged pull request #${bobPr.number}: mark it done in Tasks.`;
      const first = await startAndWait(ada, made.id, statuses);
      const firstLast = (await ada.client.projectSummary(made.id)).lastSession?.summary ?? "";
      expect(firstLast, await statuses()).toContain(said);
      expect(firstLast).toContain(`"${other}"`);
      // The Start Ada pressed while that session ran leaves the waiting line now.
      const agent = await principalOf(ada.client);
      const entry = await ada.rt.scheduler.requestStart({
        agentId: agent.id,
        projectId: made.id,
        trigger: "manual",
        by: "person",
        reason: "the Start that waited for the session before it",
      } as never);
      expect(entry.result, await statuses()).toBe("started");
      await until(
        "Ada's second session to end",
        async () => {
          const last = (await ada.client.projectSummary(made.id)).lastSession;
          return !!last?.id && last.id !== first && !!last.summary;
        },
        statuses,
      );
      await settleSessions(ada.rt);
      const overview = await ada.client.projectSummary(made.id);
      const last = overview.lastSession?.summary ?? "";
      const page = (await ada.client.session(overview.lastSession?.id ?? "")).summary ?? "";
      // Before: "Nothing ran." on both, while Next said the whole line.
      const still = `"${title}" still waits for you to mark it done in Tasks.`;
      expect(last, await statuses()).toBe(still);
      expect(page).toBe(still);
      // Next keeps the whole line; the Update still says nothing of a hold said before.
      expect(overview.next).toContain(said);
      const me = await ada.client.me();
      const bodies = (await ada.client.inbox(me.id)).messages
        .filter((m) => m.projectId === made.id)
        .map((m) => m.body);
      expect(
        bodies.filter((b) => b.includes(title)),
        bodies.join(" | "),
      ).toHaveLength(1);
      expect(bodies.some((b) => b.includes("still waits"))).toBe(false);
    } finally {
      await settleSessions(two.ada.rt);
      await settleSessions(two.bob.rt);
      await two.close();
    }
  }, 300_000);
});
