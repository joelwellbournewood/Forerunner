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
