/**
 * Scenario 4, "Collision" (spec, Phase 8): "Both agents try to take the same task. One wins the
 * claim, the other messages and moves on."
 *
 * w8f-journey (W8e-left-48, 2026-12-01; the owner's D9 of 2026-11-09: every person runs their
 * own Forerunner on their own PC and the two meet on GitHub): re-based on two homes. Before, the
 * scenario world put both people's agents in one shared store's `settings.members`
 * (tests/e2e/src/scenario-world.ts), a list the app never writes for two people, and the two
 * raced for a claim row in that store. Now Ada and Bob each run their own Forerunner (two
 * composed homes, each on its own SQLite store, credentials and GitHub login; one stand-in GitHub
 * with the users ada and bob and the organisation team: apps/ui/test/two-installs.ts, the harness
 * scenario 10 uses), work on "Team site" together and both press Start at the same moment on the
 * same work. Claims across Forerunners are announcements on the project's status issue (D-W8-6):
 * the earlier announcement keeps the work; the other home stops before its first commit, says so
 * in one line of its session's log ("messages") and goes on with its next task ("moves on").
 * Asserted through each person's client and on the host: one branch and one pull request for the
 * shared work, each home's next task done with its own pull request, no write by either login to
 * the other's pull requests, both sessions ended.
 *
 * Windows and Linux: the same code runs on both (composeTwo's homes and paths go through
 * @forerunner/platform); CI runs it in `pnpm test:e2e`.
 */
import { describe, expect, it } from "vitest";
import type { DaemonClient } from "../../../apps/ui/src/api/client.ts";
import { composeTwo, type Home } from "../../../apps/ui/test/two-installs.ts";
import { settleSessions } from "../../../packages/runtime/test/helpers.ts";

const SAME = "Write the contact page in contact.md";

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

const statusesOf = (home: Home, projectId: string) => async () =>
  (await home.client.tasks(projectId)).map((t) => `${t.title}=${t.status}`).join(", ");

/** One session the person starts, waited for until it ends. */
async function startAndWait(home: Home, projectId: string) {
  const agent = await principalOf(home.client);
  const started = await home.client.startSession({ agentId: agent.id, projectId });
  const sessionId = started.session?.id ?? "";
  expect(sessionId, await statusesOf(home, projectId)()).not.toBe("");
  await until(
    `${home.humanName}'s session to end`,
    async () => (await home.client.session(sessionId)).status !== "running",
    statusesOf(home, projectId),
  );
  await settleSessions(home.rt);
  await home.rt.statusBoard.settled();
  return sessionId;
}

describe("scenario 4: collision (two homes, D9)", () => {
  it("Ada and Bob press Start at the same moment on the same work: the earlier announcement keeps it, the other stops before its first commit with one line and moves on to its next task; one pull request per task, none written to by the other", async () => {
    const two = await composeTwo({ host: "memory" });
    try {
      const { ada, bob } = two;
      const made = await ada.client.createProject({
        name: "Team site",
        goal: "A small site for the team",
        repos: ["team/shared"],
      });
      await bob.client.createProject({
        name: "Team site",
        goal: "A small site for the team",
        repos: ["team/shared"],
        switch: true,
        together: { project: made.id },
      });
      const task = (title: string, file: string, priority: "high" | "medium") => ({
        title,
        outcome: `${file} holds what the title says.`,
        riskTier: 1 as const,
        specialist: "coder",
        priority,
      });
      // The same work in both homes (its title and file), first in both sessions; each person's
      // own next task after it.
      const adaSame = await ada.client.createTask(made.id, task(SAME, "contact.md", "high"));
      const bobSame = await bob.client.createTask(made.id, task(SAME, "contact.md", "high"));
      const adaNext = await ada.client.createTask(
        made.id,
        task("Write the FAQ page in faq.md", "faq.md", "medium"),
      );
      const bobNext = await bob.client.createTask(
        made.id,
        task("Write the team page in team.md", "team.md", "medium"),
      );
      const [adaSession, bobSession] = await Promise.all([
        startAndWait(ada, made.id),
        startAndWait(bob, made.id),
      ]);

      // One wins: exactly one home's copy of the shared work has a branch.
      const same = [
        { home: ada, login: "ada", row: await ada.rt.store.task.mustGet(adaSame.id) },
        { home: bob, login: "bob", row: await bob.rt.store.task.mustGet(bobSame.id) },
      ];
      const won = same.filter((s) => s.row.branch);
      const lost = same.filter((s) => !s.row.branch);
      expect(
        won.map((s) => s.login),
        same.map((s) => `${s.login}: ${s.row.status}`).join(", "),
      ).toHaveLength(1);
      const winner = won[0] as (typeof same)[number];
      const loser = lost[0] as (typeof same)[number];

      // The other says so in one line of its session's log, naming the other Forerunner and the
      // work (as the later announcement, or as work left to it; the same title is not said twice,
      // so no 'as "X"'), and made no commit for it. Seen: '"Write the contact page in contact.md"
      // left to ada's Forerunner: announced on GitHub.', its next task, then 'Session over: 1
      // done, 1 not started.'.
      const loserSession = loser.home === ada ? adaSession : bobSession;
      const lines = (await loser.home.client.sessionEvents(loserSession))
        .filter((e) => e.audience !== "detail")
        .map((e) => e.text);
      expect(
        lines.filter(
          (l) =>
            l ===
              `${winner.login}'s Forerunner announced "${SAME}" first; nothing was done here.` ||
            l === `"${SAME}" left to ${winner.login}'s Forerunner: announced on GitHub.` ||
            // ADR 0137: the plan the other wrote first is read before the start.
            l === `"${SAME}" left to ${winner.login}'s Forerunner: planned there first.`,
        ),
        lines.join("\n"),
      ).toHaveLength(1);

      // ... and moves on: each home's next task ran in the same session and waits for its own
      // person's Merge in a pull request of its own.
      const prs = await two.pullRequests();
      for (const [home, login, id] of [
        [ada, "ada", adaNext.id],
        [bob, "bob", bobNext.id],
      ] as const) {
        const row = await home.rt.store.task.mustGet(id);
        expect(["done", "in_review"], `${login}: ${row.title}=${row.status}`).toContain(row.status);
        const pr = prs.find((p) => p.head.ref === row.branch);
        expect(pr?.authorLogin, `${login}'s ${row.title}`).toBe(login);
      }
      // One pull request for the shared work, by the home that kept it.
      const samePrs = prs.filter((p) => p.title === SAME);
      expect(samePrs.map((p) => p.authorLogin)).toEqual([winner.login]);

      // Neither login wrote to the other's pull requests.
      for (const [login, other] of [
        ["ada", "bob"],
        ["bob", "ada"],
      ] as const) {
        const theirs = prs.filter((p) => p.authorLogin === other).map((p) => p.number);
        expect(two.writesBy(login).filter((w) => w.number && theirs.includes(w.number))).toEqual(
          [],
        );
      }
      // Both sessions ended.
      for (const [home, id] of [
        [ada, adaSession],
        [bob, bobSession],
      ] as const)
        expect((await home.client.session(id)).status).not.toBe("running");
    } finally {
      await settleSessions(two.ada.rt);
      await settleSessions(two.bob.rt);
      await two.close();
    }
  }, 300_000);
});
