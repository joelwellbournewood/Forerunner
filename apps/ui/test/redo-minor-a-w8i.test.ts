// @vitest-environment node

import type { ModelRequest } from "@forerunner/runtime/provider/types";
import { describe, expect, it } from "vitest";
import { stampInZone } from "../../../packages/runtime/src/daemon/github-feed.ts";
import { parseLastSessionLine } from "../../../packages/runtime/src/loop/status-read.ts";
import { clockTime } from "../../../packages/runtime/src/session/credential-wait.ts";
import { REVIEW_PENDING_KEY } from "../../../packages/runtime/src/session/review-pending.ts";
import { settleSessions } from "../../../packages/runtime/test/helpers.ts";
import { detectRole } from "../../../testenv/src/bench/roles.ts";
import type { DaemonClient } from "../src/api/client.ts";
import { composeTwo, type Home, type TwoHomes } from "./two-installs.ts";

/**
 * w8i-redo-minor-a, wave 8 (sub-run W8i): the minor corners W8h's areas left, at the person's
 * boundary: two composed homes (Ada's and Bob's), each driven through the UI's client, against
 * one stand-in GitHub (validation rule 11).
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

describe("w8i-redo-minor-a, wave 8: a time zone changed in the app is used by the very next view (W8g-feed2-zone)", () => {
  it("memory, two homes: Ada reads Bob's Last session in her zone; she changes her zone (the setup assistant's profile step, through her client) and the very next 'On GitHub' read says the time in the new zone, not the old one once", async () => {
    const two = await composeTwo({ host: "memory" });
    const { ada, bob } = two;
    try {
      const made = await teamSite(two);
      const saw = async () =>
        `Bob's tasks: ${(await bob.client.tasks(made.id)).map((t) => `${t.title}=${t.status}`).join(", ")}`;
      await bob.client.createTask(made.id, {
        title: "Write the team page in team.md",
        outcome: "team.md names the team",
        riskTier: 1,
        specialist: "coder",
      });
      await startAndWait(bob, made.id, saw);
      await bob.rt.statusBoard.settled();
      const project = await ada.rt.store.project.mustGet(made.id);
      await ada.rt.githubFeed.poll(project);
      const bobsLine = ada.rt.statusBoard
        .read(made.id)
        .lastRead?.writers.find((w) => w.login === "bob")?.lastSession;
      const stamp = parseLastSessionLine(bobsLine ?? null)?.stamp ?? "";
      expect(stamp, String(bobsLine)).toMatch(/^\d{1,2} [A-Z][a-z]{2} \d{2}:\d{2} UTC$/);
      const lastLine = async () =>
        (await ada.client.onGitHub(made.id)).writers
          .find((w) => w.name === "bob's Forerunner")
          ?.lines.find((l) => l.kind === "last")?.text;
      const said = (zone: string) =>
        `Last session (${stampInZone(stamp, zone, Date.now())}): did 1 task ("Write the team page in team.md").`;
      expect(await lastLine()).toBe(said("Europe/Zurich"));
      // Tokyo is 8 hours from Zurich: the two times can never read the same.
      expect(said("Asia/Tokyo")).not.toBe(said("Europe/Zurich"));
      await ada.client.setupProfile({ timezone: "Asia/Tokyo" });
      expect((await ada.client.me()).timezone).toBe("Asia/Tokyo");
      // Before: this first read after the change still said the Zurich time (the feed read the
      // zone again only in the background); the next read was right.
      expect(await lastLine()).toBe(said("Asia/Tokyo"));
    } finally {
      await settleSessions(ada.rt);
      await settleSessions(bob.rt);
      await two.close();
    }
  }, 300_000);

  it("memory, sibling: while Ada's status waits for GitHub, the Docs tab's Status row says when it was last updated in the zone she set a moment ago (before: the zone of her app's start, until a restart)", async () => {
    const two = await composeTwo({ host: "memory" });
    const { ada } = two;
    try {
      const made = await teamSite(two);
      const saw = async () =>
        `Ada's tasks: ${(await ada.client.tasks(made.id)).map((t) => `${t.title}=${t.status}`).join(", ")}`;
      const oneTask = async (title: string) => {
        await ada.client.createTask(made.id, {
          title,
          outcome: `${title} is done`,
          riskTier: 1,
          specialist: "coder",
        });
        await startAndWait(ada, made.id, saw);
        await ada.rt.statusBoard.settled();
      };
      await oneTask("Write the about page in about.md");
      ada.githubOff();
      await oneTask("Write the news page in news.md");
      const sentAt = ada.rt.statusBoard.read(made.id).sentAt ?? "";
      expect(sentAt).not.toBe("");
      const statusRow = async () =>
        (await ada.client.docs(made.id)).find((d) => d.path === "docs/status.md")?.note;
      const said = (zone: string) =>
        `Status on GitHub: last updated ${clockTime(sentAt, zone, Date.now())}; it updates when GitHub answers.`;
      expect(await statusRow()).toBe(said("Europe/Zurich"));
      expect(said("Asia/Tokyo")).not.toBe(said("Europe/Zurich"));
      await ada.client.setupProfile({ timezone: "Asia/Tokyo" });
      expect(await statusRow()).toBe(said("Asia/Tokyo"));
    } finally {
      await settleSessions(ada.rt);
      await settleSessions(two.bob.rt);
      await two.close();
    }
  }, 300_000);
});

/**
 * w8i-redo-minor-a, wave 8 (W8h-ghw3-redomark, W8f-left-2's corner). Bob's pull request for the
 * same work is merged; Ada's task was held by it, she pressed Mark done and then Redo. The redo
 * fails (every try), the app restarts, and she presses Try again: the task's reason is no longer
 * 'Redo asked by you'. Before the fixup's Redo record (9ab9a204, `StatusBoard.markRedone`), the
 * merged pull request held it again here, and her Start ran nothing.
 */
describe("w8i-redo-minor-a, wave 8: a task you redid after Mark done stays yours through a failure, a restart and Try again (W8h-ghw3-redomark)", () => {
  const title = "Write the about page in about.md";
  const spec = {
    title,
    outcome: `${title} is done`,
    riskTier: 1,
    specialist: "coder",
  };
  const person = (events: { audience?: string; text: string }[]) =>
    events.filter((e) => e.audience === "person").map((e) => e.text);
  const MERGED = /merged pull request/;

  it("memory: Bob merges his pull request for the same work; Ada marks her held task done and presses Redo; the redo fails, her app restarts, and after Try again her Start runs it to done, with no line naming bob's merged pull request", async () => {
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
      const statuses = async () =>
        (await ada.client.tasks(made.id))
          .map((t) => `${t.title}=${t.status} (${t.display?.key}: ${t.display?.label}) ${t.reason}`)
          .join(", ");
      // Her first Start leaves it (done in bob's merged pull request); Mark done, then Redo.
      await startAndWait(ada, made.id, statuses);
      const held = (await ada.client.tasks(made.id)).find((t) => t.id === task.id);
      expect(held?.display?.mergedPr, await statuses()).toBe(bobPr.number);
      await ada.client.taskAction(task.id, {
        version: held?.version ?? 0,
        action: "mark_done",
      });
      const done = (await ada.client.tasks(made.id)).find((t) => t.id === task.id);
      expect(done?.status).toBe("done");
      await ada.client.taskAction(task.id, {
        version: done?.version ?? 0,
        action: "redo",
        note: "Write it our own way",
      });
      // The redo runs and fails at every try.
      ada.bench.fail = [title];
      ada.bench.failTimes = Number.POSITIVE_INFINITY;
      const failedRun = await startAndWait(ada, made.id, statuses);
      const failedLines = person(await ada.client.sessionEvents(failedRun));
      expect(
        failedLines.filter((l) => MERGED.test(l)),
        failedLines.join("\n"),
      ).toEqual([]);
      const failed = (await ada.client.tasks(made.id)).find((t) => t.id === task.id);
      expect(failed?.status, await statuses()).toBe("failed");
      ada.bench.fail = [];
      // A restart, then Try again: its reason is no longer 'Redo asked by you'.
      await ada.restart();
      const again = (await ada.client.tasks(made.id)).find((t) => t.id === task.id);
      await ada.client.taskAction(task.id, {
        version: again?.version ?? 0,
        action: "try_again",
      });
      const ready = (await ada.client.tasks(made.id)).find((t) => t.id === task.id);
      expect(
        {
          status: ready?.status,
          key: ready?.display?.key,
          mergedPr: ready?.display?.mergedPr ?? null,
          redoReason: /^Redo asked by you/.test(ready?.reason ?? ""),
        },
        await statuses(),
      ).toEqual({
        status: "ready",
        key: "ready",
        mergedPr: null,
        redoReason: false,
      });
      expect((await ada.client.startCheck(made.id)).blocked ?? null, await statuses()).toBeNull();
      expect(
        ((await ada.client.projectSummary(made.id)).next ?? []).filter((l) => MERGED.test(l)),
      ).toEqual([]);
      const ran = await startAndWait(ada, made.id, statuses);
      const lines = person(await ada.client.sessionEvents(ran));
      expect(
        lines.filter((l) => MERGED.test(l)),
        lines.join("\n"),
      ).toEqual([]);
      expect(
        lines.some((l) => l.startsWith(`The coder started "${title}"`)),
        lines.join("\n"),
      ).toBe(true);
      expect((await ada.rt.store.task.mustGet(task.id)).status, await statuses()).toBe("done");
    } finally {
      await settleSessions(two.ada.rt);
      await settleSessions(two.bob.rt);
      await two.close();
    }
  }, 300_000);
});

/**
 * w8i-redo-minor-a, wave 8 (W8h-od3-redowindow). While the critic reviews a run, its result is
 * kept on the run's row for the review-only pass (W8h-ghwd-recovery) and dropped once the review
 * returns. A process that ends between the verdict and that drop leaves the entry on a done task.
 * The person's Redo keeps the attempt, so before, the next Start reviewed the old work again with
 * no specialist call ('its work was done in an earlier session') instead of doing it again.
 */
describe("w8i-redo-minor-a, wave 8: a Redo always does the work again, even when a kept result was left behind (W8h-od3-redowindow)", () => {
  const title = "Write the contact page in contact.md";
  const person = (events: { audience?: string; text: string }[]) =>
    events.filter((e) => e.audience === "person").map((e) => e.text);

  it("memory: Ada's task is accepted, but her app ended before the kept result was dropped; she presses Redo and her next Start runs the coder again, never a review-only pass", async () => {
    const two = await composeTwo({ host: "memory" });
    const { ada } = two;
    try {
      const made = await teamSite(two);
      const task = await ada.client.createTask(made.id, {
        title,
        outcome: `${title} is done`,
        riskTier: 1,
        specialist: "coder",
      });
      const statuses = async () =>
        (await ada.client.tasks(made.id))
          .map((t) => `${t.title}=${t.status} (${t.display?.key}) ${t.reason}`)
          .join(", ");
      const isWork = (r: ModelRequest) =>
        detectRole(r).role === "specialist" && JSON.stringify(r.messages).includes(title);
      const isReview = (r: ModelRequest) =>
        detectRole(r).role === "critic" && JSON.stringify(r.messages).includes(title);
      const workRun = async () =>
        (await ada.rt.store.run.forTask(task.id))
          .filter((r) => r.specialist !== "critic" && !r.parent_run_id)
          .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
          .at(-1);
      const kept = (run: { artifacts?: unknown } | undefined) =>
        JSON.stringify(run?.artifacts ?? []).includes(REVIEW_PENDING_KEY);
      // While the critic reviews, the run's result is kept on its row.
      const critic = ada.holdModelCalls(isReview);
      const agent = await principalOf(ada.client);
      const started = await ada.client.startSession({ agentId: agent.id, projectId: made.id });
      const first = started.session?.id ?? "";
      await critic.waiting;
      const during = await workRun();
      expect(kept(during), JSON.stringify(during?.artifacts)).toBe(true);
      const leftBehind = during?.artifacts ?? [];
      critic.release();
      await until(
        "Ada's first session to end",
        async () => (await ada.client.session(first)).status !== "running",
        statuses,
      );
      await settleSessions(ada.rt);
      expect((await ada.rt.store.task.mustGet(task.id)).status, await statuses()).toBe("done");
      // The app ended between the verdict and the drop: the entry is still on the row.
      const run = await workRun();
      if (!run) throw new Error("no work run");
      await ada.rt.store.run.patch(run.id, { artifacts: leftBehind });
      expect(kept(await workRun())).toBe(true);
      await ada.restart();
      // Redo, as the Tasks row's button sends it.
      const done = (await ada.client.tasks(made.id)).find((t) => t.id === task.id);
      await ada.client.taskAction(task.id, {
        version: done?.version ?? 0,
        action: "redo",
        note: "Add the office address",
      });
      const calls = ada.modelCalls.filter(isWork).length;
      const again = await startAndWait(ada, made.id, statuses);
      const lines = person(await ada.client.sessionEvents(again));
      expect(lines, lines.join("\n")).not.toContain(
        `The critic reviews "${title}": its work was done in an earlier session.`,
      );
      expect(
        lines.some((l) => l.startsWith(`The coder started "${title}"`)),
        lines.join("\n"),
      ).toBe(true);
      expect(ada.modelCalls.filter(isWork).length, lines.join("\n")).toBeGreaterThan(calls);
      expect((await ada.rt.store.task.mustGet(task.id)).status, await statuses()).toBe("done");
    } finally {
      await settleSessions(two.ada.rt);
      await settleSessions(two.bob.rt);
      await two.close();
    }
  }, 300_000);
});
