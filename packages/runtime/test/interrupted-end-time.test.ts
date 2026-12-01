import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, describe, expect, it } from "vitest";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { createDaemonApp } from "../src/daemon/server.ts";
import { removeHomes, ScriptedProvider } from "./helpers.ts";

/**
 * w8f-own-devices, wave 8 (W8e-left-34, L4i-left-16): a session a dead daemon left running is
 * ended "Interrupted" at the next start, but its ended_at and its session.ended line carried the
 * restart's time (Monday morning), not the last moment the session worked (Friday): recovery
 * kept last_worked_at in the handoff and stamped the end with the clock. Both read the last
 * moment it worked now. Composed twice on one store: the first compose leaves the session, the
 * second (three days later) ends it.
 */
const REGISTRY = join(process.cwd(), "evals", "registry");
const FRIDAY = "2026-11-27T16:00:00.000Z";
const LAST_WORKED = "2026-11-27T16:05:00.000Z";

describe("w8f-own-devices, wave 8: an interrupted session ends when it last worked (W8e-left-34)", () => {
  const homes: string[] = [];
  const open: RuntimeApp[] = [];
  afterAll(async () => {
    for (const rt of open) await rt.close().catch(() => undefined);
    removeHomes(homes);
  });

  it("ended_at and the session.ended line read the last moment it worked, not the restart's", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-interrupted-at-"));
    homes.push(home);
    const stateUrl = `sqlite:${join(home, "state.sqlite")}`;
    const clock = new SimulatedClock(FRIDAY);
    const compose = async (recoverSessions: boolean) => {
      const rt = await composeRuntime({
        env: { FORERUNNER_HOME: home },
        dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
        config: null,
        clock,
        stateUrl,
        vault: new MemoryVault(),
        provider: new ScriptedProvider([{ text: "ok" }], clock),
        registryDir: REGISTRY,
        identity: { humanName: "Ada", agentName: "Alice" },
        appVersion: "0.1.0-test",
        startServices: false,
        recoverSessions,
        statusDaemon: false,
      });
      open.push(rt);
      return rt;
    };
    // Friday: a session works until 16:05, then the daemon dies (the row stays running).
    const friday = await compose(false);
    const project = await friday.store.project.insert({
      name: "Club site",
      goal: "Menus",
      autonomy_level: 2,
    });
    const row = await friday.store.session.insert({
      agent_id: friday.agent.id,
      project_id: project.id,
      trigger: "manual",
      plan: {} as never,
      budget_cap_usd_micro: 1_000_000,
      step_cap: 10,
      spent_usd_micro: 0,
      steps: 0,
      started_at: FRIDAY,
      status: "planned",
      summary: "",
      handoff: {},
      runner: "pc",
      device_id: null,
      author_agent: friday.agent.id,
    });
    await friday.store.session.start(row.id, row.version);
    clock.set(LAST_WORKED);
    await friday.store.event.append(row.id, "session.progress", { line: "working" } as never);
    await friday.close();

    // Monday: Forerunner starts again and ends it.
    clock.set("2026-11-30T08:00:00.000Z");
    const monday = await compose(true);
    const ended = await monday.store.session.mustGet(row.id);
    expect(ended.status).toBe("stopped");
    expect(ended.summary).toBe("Interrupted: Forerunner closed while this session ran.");
    expect(ended.ended_at).toBe(LAST_WORKED);
    const { app, token } = createDaemonApp(monday);
    const events = (await (
      await app.request(`/sessions/${row.id}/events`, {
        headers: { Authorization: `Bearer ${token}` },
      })
    ).json()) as { type: string; at: string }[];
    const end = events.find((e) => e.type === "session.ended");
    expect(end?.at).toBe(LAST_WORKED);
    // w8g-own-devices (W8f-left-12): the stored session.ended row itself carries the time it
    // last worked (a raw reader of the log: an export, the state service), not the restart's;
    // the seq still orders it last.
    const raw = (await monday.store.event.list(row.id)).find((e) => e.type === "session.ended");
    expect(raw?.created_at).toBe(LAST_WORKED);
    expect(raw?.seq).toBe((await monday.store.event.latestSeq(row.id)) || -1);
  }, 60_000);
});
