// @vitest-environment node
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { gunzipSync } from "node:zlib";
import { dirname, join } from "@forerunner/platform/paths";
import type { RuntimeApp } from "@forerunner/runtime/daemon/compose";
import { afterEach, describe, expect, it } from "vitest";
import { removeHomes, settleSessions } from "../../../packages/runtime/test/helpers.ts";
import { composeWithRolePlayer } from "./real-daemon-harness.ts";

/**
 * ADR 0128, point 4 (the owner's decision D9): an install that counted in Swiss francs, opened by this
 * version. The store is a real one: the version before this one (commit 047be6b) wrote it, at its rate of
 * 0.80, through the routes Settings uses: the monthly cap set to CHF 120.00, a project budget of
 * CHF 40.00 with CHF 7.77 a session, "Chat asks first" above CHF 0.40, a task with a budget of
 * CHF 1.50, and one session of CHF 3.00 that did the task.
 */
const OLD_HUMAN = "019cbd02-c040-767f-a03c-cd3fb080795c";
const OLD_INSTALL = new URL("./fixtures/install-in-francs.sqlite.gz", import.meta.url);

describe("an install in francs opened by this version (ADR 0128)", () => {
  const homes: string[] = [];
  let rt: RuntimeApp | undefined;
  const close = async () => {
    if (!rt) return;
    await settleSessions(rt);
    await rt.close();
    rt = undefined;
  };
  afterEach(async () => {
    await close();
    removeHomes(homes.splice(0));
  });
  const open = async (stateUrl: string) => {
    const world = await composeWithRolePlayer(
      {},
      { stateUrl, identity: { humanId: OLD_HUMAN, agentName: "Alice" } },
    );
    rt = world.rt;
    homes.push(dirname(world.rt.dirs.data));
    return world.client;
  };

  it("every limit is in dollars, the Inbox says once what each one is now, and no screen says CHF", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fr-ui-francs-"));
    homes.push(dir);
    const file = join(dir, "state.sqlite");
    writeFileSync(file, gunzipSync(readFileSync(OLD_INSTALL)));

    const client = await open(`sqlite:${file}`);
    const me = await client.me();
    expect(me.monthlyCap).toEqual({ usdMicro: 150_000_000 });
    const [project] = await client.projects();
    if (!project) throw new Error("no project");
    expect(project.budget).toEqual({ usdMicro: 50_000_000 });
    const settings = await client.settings();
    const settingOf = (key: string) => settings.find((s) => s.key.endsWith(key))?.value;
    expect(settingOf("human.monthly_cap")).toEqual({ usdMicro: 150_000_000 });
    // ADR 0129: chat asks before no answer any more, so there is no amount to ask above.
    expect(settingOf("chat_ask_above")).toBe(undefined);
    expect(settingOf(".budget")).toEqual({ usdMicro: 50_000_000 });
    expect(settingOf(".session_cap")).toEqual({ usdMicro: 9_710_000 });
    // What Start offers is what Settings says.
    expect((await client.startCheck(project.id)).sessionBudget).toEqual({ usdMicro: 9_710_000 });

    const inbox = await client.inbox(me.id);
    const cards = inbox.requests.filter((r) => r.status === "open");
    expect(cards.map((c) => c.title)).toEqual(["Forerunner now counts in US dollars"]);
    expect(cards[0]?.lists).toEqual([
      {
        label: "Your limits",
        items: [
          "Monthly spending cap: CHF 120.00 is now $150.00",
          '"Bookshop site", project budget: CHF 40.00 is now $50.00',
          '"Bookshop site", budget per session: CHF 7.77 is now $9.71',
          "1 budget of a finished task, converted the same way",
        ],
      },
    ]);

    // The session of before: the dollars it ran with, and its spend.
    const tasks = await client.tasks(project.id);
    expect(JSON.stringify(tasks)).not.toMatch(/CHF|chf/);
    expect(JSON.stringify(settings)).not.toMatch(/CHF|chf/);
    expect(JSON.stringify(project)).not.toMatch(/CHF|chf/);

    await close();
    const again = await open(`sqlite:${file}`);
    expect((await again.me()).monthlyCap).toEqual({ usdMicro: 150_000_000 });
    expect((await again.inbox(me.id)).requests.map((r) => r.title)).toEqual([
      "Forerunner now counts in US dollars",
    ]);
  }, 60_000);

  it("a change made in francs is undone in dollars, and the old session's result says its cost in dollars", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fr-ui-francs-"));
    homes.push(dir);
    const file = join(dir, "state.sqlite");
    writeFileSync(file, gunzipSync(readFileSync(OLD_INSTALL)));
    const client = await open(`sqlite:${file}`);
    const [project] = await client.projects();
    if (!project) throw new Error("no project");

    expect((await client.changes({ undoable: true })).map((c) => c.sentence)).toEqual([
      "Raised the session budget for Bookshop site from $5.00 to $9.71. Undo.",
      "Set the project budget for Bookshop site from no budget to $50.00. Undo.",
      "Lowered the monthly cap from $187.50 to $150.00. Undo.",
    ]);
    const undo = async (words: string) => {
      const change = (await client.changes({ undoable: true })).find((c) =>
        c.sentence.includes(words),
      );
      if (!change) throw new Error(`no change "${words}"`);
      let r = await client.undoChange(change.id);
      // Raising a limit asks first (U-057), and names the dollars.
      if (r.status === "pending" && r.pendingId) {
        expect(JSON.stringify(r)).not.toMatch(/CHF|chf/);
        r = await client.confirmCommand(r.pendingId, { answer: "yes" });
      }
      expect(r.status, words).toBe("done");
    };
    await undo("session budget");
    expect((await client.startCheck(project.id)).sessionBudget).toEqual({ usdMicro: 5_000_000 });
    await undo("project budget");
    expect((await client.projects())[0]?.budget).toEqual({ usdMicro: 0 });

    // The result the session wrote when it ended, on Home and in the list of sessions.
    const text = JSON.stringify([await client.projects(), await client.sessions()]);
    expect(text).toContain("$0.02");
    expect(text).not.toMatch(/CHF|chf/);
  }, 60_000);

  // The old install set "Chat asks first" (ADR 0129 took the setting out): its Undo has nothing
  // left to set, so Changes may not offer it.
  it("every change Changes offers to undo can be undone: none is of a setting this version no longer has", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fr-ui-francs-"));
    homes.push(dir);
    const file = join(dir, "state.sqlite");
    writeFileSync(file, gunzipSync(readFileSync(OLD_INSTALL)));
    const client = await open(`sqlite:${file}`);
    const refused: string[] = [];
    for (const change of await client.changes({ undoable: true })) {
      const r = await client.undoChange(change.id);
      if (r.status !== "done" && r.status !== "pending")
        refused.push(`${change.sentence} -> ${JSON.stringify(r)}`);
    }
    expect(refused).toEqual([]);
  }, 60_000);
});
