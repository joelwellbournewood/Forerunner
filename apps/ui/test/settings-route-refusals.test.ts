import { describe, expect, it } from "vitest";
import { createClient, describeError } from "../src/api/client.ts";
import { createFakeDaemon } from "./fake-daemon.ts";
import { fetchFromApp, testConfig } from "./helpers.tsx";

// w8-own-devices, wave 8 (W8-own-9): the fake daemon refuses the keys settings.set and
// budget.set own on PUT /projects/:id/settings with the daemon's words (real-daemon.test.ts
// 'w8-own-devices, wave 8: PUT /projects/:id/settings refuses the keys a command owns').
describe("w8-own-devices, wave 8: the fake refuses the settings route's command keys", () => {
  it("refuses a cap and the highest model as the daemon does, and saves the mirror switch", async () => {
    const daemon = createFakeDaemon({ token: "tok" });
    const client = createClient(testConfig("tok"), fetchFromApp(daemon.app));
    const [project] = await client.projects();
    const id = project?.id ?? "";
    const cap = await client
      .updateProjectSettings(id, { version: 1, settings: { session_cap_usd_micro: 50_000_000 } })
      .catch((e: unknown) => e);
    expect(describeError(cap)).toBe(
      "The session budget is changed in Settings (or with budget.set), which asks a yes before it goes up.",
    );
    const ceiling = await client
      .updateProjectSettings(id, { version: 1, settings: { critic_ceiling: "opus" } })
      .catch((e: unknown) => e);
    expect(describeError(ceiling)).toBe(
      "The highest model is changed in Settings (or with settings.set), which asks a yes when the change needs one.",
    );
    const saved = await client.updateProjectSettings(id, {
      version: 1,
      settings: { mirror: { enabled: true } },
    });
    expect(saved.version).toBe(2);
  });
});
