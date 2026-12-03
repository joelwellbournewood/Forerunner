// @vitest-environment node

import { describe, expect, it } from "vitest";
import { stampInZone } from "../../../packages/runtime/src/daemon/github-feed.ts";
import { parseLastSessionLine } from "../../../packages/runtime/src/loop/status-read.ts";
import { clockTime } from "../../../packages/runtime/src/session/credential-wait.ts";
import { settleSessions } from "../../../packages/runtime/test/helpers.ts";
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
