import { describe, expect, it } from "vitest";
import { createClient, describeError } from "../src/api/client.ts";
import { createFakeDaemon } from "./fake-daemon.ts";
import { fetchFromApp, testConfig } from "./helpers.tsx";

// w8f-own-devices, wave 8: the fake daemon answers the routes this area changed as the real
// daemon does (each case's twin is in real-daemon.test.ts, "w8f-own-devices, wave 8").

describe("w8f-own-devices, wave 8: the fake starts only your own agent (W8e-left-28)", () => {
  it("another person's agent and an unknown agent id are 403 in the daemon's words", async () => {
    const daemon = createFakeDaemon({ token: "tok" });
    const client = createClient(testConfig("tok"), fetchFromApp(daemon.app));
    const [project] = await client.projects();
    const before = daemon.state.sessions.length;
    for (const agentId of ["agent_bob", "no-such-agent"]) {
      const refused = await client
        .startSession({ agentId, projectId: project?.id ?? "", trigger: "manual" })
        .then(
          () => null,
          (e: unknown) => e,
        );
      expect(refused).toMatchObject({ status: 403 });
      expect(describeError(refused)).toBe(
        "That agent is not one of yours, so no session starts for it.",
      );
    }
    expect(daemon.state.sessions).toHaveLength(before);
  });
});

describe("w8f-own-devices, wave 8: the fake's /health names the store it opened (W8e-left-27)", () => {
  it("shows the store redacted, as the daemon does", async () => {
    const daemon = createFakeDaemon({ token: "tok" });
    daemon.state.stateUrl = "postgres://ada:secret@db.example:5432/forerunner";
    const client = createClient(testConfig("tok"), fetchFromApp(daemon.app));
    const health = await client.health();
    expect(health.stateUrl).toBe("postgres://[REDACTED]@db.example:5432/forerunner");
  });
});

describe("w8f-own-devices, wave 8: the fake's take-over retry and pull request routes answer as the daemon (W8e-left-29)", () => {
  it("an unknown project is 404 on the retry, merge, preview and close routes", async () => {
    const daemon = createFakeDaemon({ token: "tok" });
    const client = createClient(testConfig("tok"), fetchFromApp(daemon.app));
    for (const call of [
      () => client.retryTakeOver("no-such-project"),
      () => client.mergePullRequest("no-such-project", 3),
      () => client.previewPullRequest("no-such-project", 3),
      () => client.closePullRequest("no-such-project", 3),
    ]) {
      const missing = await call().then(
        () => null,
        (e: unknown) => e,
      );
      expect(missing).toMatchObject({ status: 404 });
    }
  });

  it("reads the take-over from the project's settings: one that succeeded has nothing to try again", async () => {
    const daemon = createFakeDaemon({ token: "tok" });
    const client = createClient(testConfig("tok"), fetchFromApp(daemon.app));
    const project = daemon.state.projects.find((p) => (p.repos ?? []).length > 0);
    if (!project) throw new Error("the fixtures have no project with a repository");
    expect(await client.retryTakeOver(project.id)).toEqual({
      state: "refused",
      sentence: "There is nothing to try again: this project took no repository over.",
      prUrl: null,
    });
    // A take-over that succeeded (its docs pull request opened) and was never tried again.
    daemon.state.projectSettings = {
      [project.id]: { took_over: { name: "Kite club", at: "2026-11-30T08:00:00Z" } },
    };
    expect(await client.retryTakeOver(project.id)).toEqual({
      state: "refused",
      sentence: "There is nothing to try again: a docs pull request already names this project.",
      prUrl: null,
    });
  });
});

// w8g-own-devices, wave 8 (W8f-left-13): the fake's commands refuse a project this computer does
// not have in the daemon's words (real-daemon.test.ts "w8g-own-devices, wave 8: a project this
// computer does not have is said in words on every route"); before: "no such project".
describe("w8g-own-devices, wave 8: the fake's commands say a project this computer does not have in words (W8f-left-13)", () => {
  it("a project name nobody has, and an active project that is gone", async () => {
    const daemon = createFakeDaemon({ token: "tok" });
    const client = createClient(testConfig("tok"), fetchFromApp(daemon.app));
    const named = await client.executeCommands({
      commands: [{ name: "project.switch", params: { project: "Nowhere" } }],
      wordsUsed: "switch to Nowhere",
      source: "ui",
    });
    expect(named.status).toBe("refused");
    expect(named.reason).toBe('This computer has no project named "Nowhere".');
    for (const p of daemon.state.projects) p.active = false;
    const active = await client.executeCommands({
      commands: [{ name: "project.switch", params: {} }],
      wordsUsed: "switch project",
      source: "ui",
    });
    expect(active.status).toBe("refused");
    expect(active.reason).toBe("This computer has no such project. Open one from Home.");
  });
});
