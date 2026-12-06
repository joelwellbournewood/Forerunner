import { describe, expect, it } from "vitest";
import { createClient, describeError } from "../src/api/client.ts";
import { createFakeDaemon } from "./fake-daemon.ts";
import { fetchFromApp, testConfig } from "./helpers.tsx";

// w8-own-devices, wave 8 (W8-own-9): the fake daemon refuses the keys settings.set and
// budget.set own on PUT /projects/:id/settings with the daemon's words (real-daemon-core.test.ts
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

// w8f-own-devices, wave 8 (W8e-left-24): the planning call's budget and the project's
// ownership and link records, as the daemon refuses them (real-daemon-core.test.ts
// 'w8f-own-devices, wave 8: PUT /projects/:id/settings refuses money and ownership records').
describe("w8f-own-devices, wave 8: the fake refuses the planning budget and the ownership records", () => {
  it("refuses intake_budget_usd_micro, members and took_over in the daemon's words", async () => {
    const daemon = createFakeDaemon({ token: "tok" });
    const client = createClient(testConfig("tok"), fetchFromApp(daemon.app));
    const [project] = await client.projects();
    const id = project?.id ?? "";
    const refusal = (settings: Record<string, unknown>) =>
      client.updateProjectSettings(id, { version: 1, settings }).then(
        () => null,
        (e: unknown) => e,
      );
    const money = await refusal({ intake_budget_usd_micro: 99_000_000 });
    expect(money).toMatchObject({ status: 403 });
    expect(describeError(money)).toBe(
      "The planning call's budget is not changed here; the monthly cap in Settings bounds what planning spends.",
    );
    expect(describeError(await refusal({ members: ["someone-else"] }))).toBe(
      "Who a project belongs to is set when it is made or joined, never written here.",
    );
    expect(describeError(await refusal({ took_over: { projects: ["p-other"] } }))).toBe(
      "How a project was linked, taken over or joined is recorded when you do it, never written here.",
    );
  });
});
