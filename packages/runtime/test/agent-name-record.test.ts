import { SimulatedClock } from "@forerunner/platform";
import { openStore } from "@forerunner/state";
import { describe, expect, it } from "vitest";
import { agentNameRecord } from "../src/daemon/agent-name.ts";
import {
  AGENT_NAME_FOLLOWS_MARK,
  AGENT_RENAME_AUDIT_TOOL,
} from "../src/daemon/agent-name-words.ts";
import { seedWorld } from "./context-helpers.ts";

/**
 * w8i-carried-minor, wave 8 (W8e-left-79): `agentNameRecord` read at most 10,000 rename rows in
 * ascending order and took the last, so with more rows it read the 10,000th, not the newest. It
 * reads the newest row directly now (`AuditLogRepo.latest`).
 */
describe("w8i-carried-minor, wave 8: the agent's name record is its newest rename (W8e-left-79)", () => {
  it("10,000 renames to a chosen name, then one back to the default: the record says the name follows the person's", async () => {
    const clock = new SimulatedClock("2026-12-03T08:00:00.000Z");
    const store = await openStore({ url: "sqlite::memory:", clock });
    try {
      const seeded = await seedWorld(store, {}, { session: false });
      const agent = await store.agent.mustGet(seeded.agent);
      const rename = (result: string) =>
        store.auditLog.append({
          tool: AGENT_RENAME_AUDIT_TOOL,
          allowed: true,
          human_id: seeded.human,
          agent_id: agent.id,
          input_summary: '"A" -> "B"',
          result_summary: result,
        } as never);
      await store.transaction(async () => {
        for (let i = 0; i < 10_000; i++) {
          await rename(`version ${i + 2}`);
          await clock.advance(1);
        }
      });
      expect(await agentNameRecord(store, agent)).toBe("chosen");
      await clock.advance(1000);
      await rename(`version 10002; ${AGENT_NAME_FOLLOWS_MARK}`);
      // Before: "chosen" (the 10,000th row of the ascending read).
      expect(await agentNameRecord(store, agent)).toBe("default");
    } finally {
      await store.close();
    }
  }, 60_000);
});
