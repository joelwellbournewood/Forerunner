// @vitest-environment node
import { dirname } from "@forerunner/platform/paths";
import type { RuntimeApp } from "@forerunner/runtime/daemon/compose";
import { afterEach, describe, expect, it } from "vitest";
import {
  chfMicro,
  DEFAULT_SESSION_CAP_CHF,
  defaultSessionCapUsdMicro,
  formatChf,
} from "../../../packages/billing/src/index.ts";
import { removeHomes, settleSessions } from "../../../packages/runtime/test/helpers.ts";
import { setupSpendingWords } from "../src/pages/SetupPage.tsx";
import { composeWithRolePlayer, setMonthlyCapChf } from "./real-daemon-harness.ts";

/**
 * live-early (W8j-lce-setupcap, never cut: a false money sentence). The setup assistant's Done
 * step said 'CHF 150 a month and CHF 5 per session to start with' while this install's monthly
 * cap was CHF 23.06: fixed text in SetupPage.tsx, which never read the cap GET /me returns. The
 * screen test (setup-assistant.test.tsx 'live-early') walks the assistant to Done and reads the
 * sentence; this case reads the figure from the real daemon after budget.set lowered the cap.
 */
describe("the setup assistant's Done step names this install's monthly cap (W8j-lce-setupcap)", () => {
  let rt: RuntimeApp | undefined;
  const homes: string[] = [];
  afterEach(async () => {
    if (rt) {
      await settleSessions(rt);
      await rt.close();
    }
    rt = undefined;
    removeHomes(homes.splice(0));
  });

  it("after budget.set lowers the cap to CHF 23.06, the sentence reads 'CHF 23.06 a month' from GET /me", async () => {
    const world = await composeWithRolePlayer({});
    rt = world.rt;
    homes.push(dirname(world.rt.dirs.data));
    const { client } = world;
    await setMonthlyCapChf(client, 23.06, world.rt);
    const me = await client.me();
    expect(me.monthlyCap.chfMicro).toBe(23_060_000);
    expect(setupSpendingWords(me.monthlyCap, me.sessionCapDefault)).toBe(
      "Spending is capped by the program, not by the agent: CHF 23.06 a month, and CHF 5.00 per session for each new project. Change both in Settings: Monthly spending cap, and Budget per session for each project. For safer coding tasks, install Docker Desktop; Forerunner works without it.",
    );
    // The default the sentence names is the one a new project's session starts with.
    const project = await client.createProject({ name: "Cap check", goal: "A page" });
    const settings = await client.settings();
    const sessionBudget = JSON.stringify(settings).match(
      new RegExp(
        `The most one session on ${project.name} may spend \\(CHF (\\d+\\.\\d\\d) unless set\\)`,
      ),
    );
    expect(sessionBudget?.[1]).toBe("5.00");
  }, 60_000);

  /**
   * fixup2 live-early (N6): the session budget the Done step names is the one GET /me answers,
   * billing's `DEFAULT_SESSION_CAP_CHF` (the constant the daemon's own session cap, Settings and
   * the Start check use), its USD at the daemon's rate. Before, SetupPage.tsx kept its own
   * `SESSION_DEFAULT_CHF_MICRO = 5_000_000` and /me said nothing of it: the two could drift with
   * no case to tell. The figure is checked against what a new project's session gets.
   */
  it("the session budget the sentence names is the daemon's default a new project's session starts with", async () => {
    const world = await composeWithRolePlayer({});
    rt = world.rt;
    homes.push(dirname(world.rt.dirs.data));
    const { client } = world;
    const me = await client.me();
    const shared = chfMicro(DEFAULT_SESSION_CAP_CHF);
    expect(me.sessionCapDefault).toEqual({
      chfMicro: shared,
      usdMicro: defaultSessionCapUsdMicro(world.rt.chfPerUsd()),
    });
    expect(setupSpendingWords(me.monthlyCap, me.sessionCapDefault)).toContain(
      `, and ${formatChf(shared)} per session for each new project.`,
    );
    // A new project's session starts with that budget: the Start check's figure and Settings'.
    const project = await client.createProject({ name: "Default check", goal: "A page" });
    const check = await client.startCheck(project.id);
    expect(check.sessionBudget.chfMicro).toBe(me.sessionCapDefault?.chfMicro);
    expect(JSON.stringify(await client.settings())).toContain(
      `The most one session on ${project.name} may spend (${formatChf(shared)} unless set)`,
    );
  }, 60_000);

  // fixup2 live-early (N6): with no /me read, no session figure either (the page has none of its own).
  it("names no cap figure when /me could not be read", () => {
    expect(setupSpendingWords(null, null)).toMatch(
      /^Spending is capped by the program, not by the agent: a monthly cap, and a budget per session for each new project\./,
    );
  });
});
