// @vitest-environment node
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, join, SystemClock } from "@forerunner/platform";
import { composeRuntime, type RuntimeApp } from "@forerunner/runtime/daemon/compose";
import { createDaemonApp } from "@forerunner/runtime/daemon/server";
import type { ModelRequest } from "@forerunner/runtime/provider/types";
import { MemoryVault } from "@forerunner/vault";
import { afterEach, describe, expect, it } from "vitest";
import {
  AcceptingCriticProvider,
  removeHomes,
  ScriptedProvider,
  type ScriptReply,
} from "../../../packages/runtime/test/helpers.ts";
import { pastToolCalls } from "../../../testenv/src/bench/roles.ts";
import {
  type FakeCloud,
  type FakeCloudTask,
  putFiles,
  startFakeCloud,
} from "../../../testenv/src/cloud/index.ts";
import { createClient, type DaemonClient } from "../src/api/client.ts";
import {
  endWhatRuns,
  eventually,
  inProcessFetch,
  NO_ENGINE,
  REGISTRY,
} from "./real-daemon-harness.ts";

/**
 * ADR 0138: work in the cloud through the real daemon and the UI's own client, with a stand-in
 * for Anthropic's service that runs the scripts it was sent for real. The project is in Ada's
 * own folder.
 */
describe("work in the cloud, through the real daemon (ADR 0138)", () => {
  const roots: string[] = [];
  let rt: RuntimeApp | undefined;
  let ui: DaemonClient | undefined;
  let far: FakeCloud | undefined;
  afterEach(async () => {
    if (rt && ui) {
      await endWhatRuns(rt, ui);
      await rt.close();
    }
    rt = undefined;
    await far?.close();
    far = undefined;
    removeHomes(roots.splice(0));
  });

  async function world(
    work: (t: FakeCloudTask) => Promise<string | null> | string | null,
    key = true,
  ) {
    far = await startFakeCloud({ work });
    const root = mkdtempSync(join(tmpdir(), "fr-ui-real-cloud-"));
    roots.push(root);
    const home = join(root, "home");
    const folder = join(root, "Teeladen");
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "index.html"), "<h1>Tee</h1>\n");
    const env = { FORERUNNER_HOME: home };
    // What an agent here does with a task: writes the file its title names. The runs are counted.
    const ranHere: string[] = [];
    const script = (req: ModelRequest): ScriptReply => {
      const file = /[\w-]+\.txt/.exec(req.origin?.label ?? "")?.[0] ?? "x.txt";
      const past = pastToolCalls(req.messages);
      if (past.length) return { text: `Wrote ${file}.\n\nLeft to do: nothing` };
      ranHere.push(file);
      return {
        text: "Writing.",
        tools: [{ name: "write_file", input: { path: file, content: "from here\n" } }],
      };
    };
    rt = await composeRuntime({
      env,
      dirs: appDirs({ env }),
      config: {
        version: 1,
        profile: "default",
        timezone: "UTC",
        githubApiBase: "http://gh.test",
        anthropicApiBase: far.url,
        repos: [],
        credentials: { github: false, anthropic: key, anthropicSubscription: false },
        stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      },
      clock: new SystemClock(),
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      vault: new MemoryVault(key ? { anthropic_api_key: "k-test" } : {}),
      provider: new AcceptingCriticProvider(new ScriptedProvider(script, new SystemClock())),
      registryDir: REGISTRY,
      identity: { humanName: "Ada", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
    });
    const { app, token } = createDaemonApp(rt);
    ui = createClient(
      {
        baseUrl: "http://daemon.test",
        token,
        source: "env",
        installId: null,
        platform: null,
        shellVersion: null,
      },
      inProcessFetch(app),
    );
    const client = ui;
    const project = await client.createProject({
      name: "Teeladen",
      goal: "A page",
      repos: [folder],
    });
    const add = (file: string, over: object = {}) =>
      client.createTask(project.id, {
        title: `Write ${file}`,
        outcome: `${file} is there`,
        acceptanceCriteria: [`${file} is there`],
        priority: "high",
        status: "ready",
        dependsOn: [],
        budgetUsdMicro: 1_000_000,
        specialist: "coder",
        riskTier: 0,
        ...over,
      } as never);
    const text = (file: string) =>
      existsSync(join(folder, file)) ? readFileSync(join(folder, file), "utf8") : null;
    const card = async () => (await client.project(project.id)).cloud;
    /** The app looks, as it does every 30 seconds, until `done`. */
    const lookUntil = (done: () => Promise<boolean>, what: string) =>
      eventually(
        async () => {
          await rt?.cloud.look();
          return done();
        },
        what,
        async () =>
          JSON.stringify([
            await card(),
            (await client.tasks(project.id)).map((t) => [t.title, t.status, t.reason]),
          ]),
        60_000,
      );
    const statuses = async () =>
      Object.fromEntries((await client.tasks(project.id)).map((t) => [t.title, t.status]));
    return { client, project, folder, add, text, card, lookUntil, statuses, ranHere };
  }

  const writes = (t: FakeCloudTask) => {
    const file = /[\w-]+\.txt/.exec(t.title)?.[0] ?? "x.txt";
    putFiles(t.dir, { [file]: "from the cloud\n" });
    return `Wrote ${file}.`;
  };

  it("Start in the cloud: the tasks come back into the folder in order, reviewed here and done, with what they cost on the API key and no agent run here", async () => {
    const w = await world(writes);
    const teas = await w.add("teas.txt");
    await w.add("prices.txt", { dependsOn: [teas.id] });
    const check = await w.client.cloudCheck(w.project.id);
    expect(check).toMatchObject({
      available: true,
      needsKey: false,
      why: null,
      tasks: [{ title: "Write teas.txt" }, { title: "Write prices.txt" }],
    });
    await w.client.startCloud(w.project.id, 2_000_000);
    expect(await w.card()).toMatchObject({ live: true, source: "Cloud · API key" });
    // Nothing starts here meanwhile.
    const agentId = (await w.client.agents())[0]?.id ?? "";
    await expect(w.client.startSession({ agentId, projectId: w.project.id })).rejects.toThrow(
      "The cloud works on this project now",
    );
    await expect(w.client.startCloud(w.project.id, 2_000_000)).rejects.toThrow("already works");
    await w.lookUntil(
      async () => Object.values(await w.statuses()).every((s) => s === "done"),
      "both tasks to be done here",
    );
    expect([w.text("teas.txt"), w.text("prices.txt")]).toEqual([
      "from the cloud\n",
      "from the cloud\n",
    ]);
    expect(w.ranHere).toEqual([]);
    expect(await w.card()).toMatchObject({
      live: false,
      state: "here",
      sentence: "The cloud finished 2 of 2 tasks.",
      money: "$0.20 of $2.00",
    });
    // The money is on the project and on the API key, once.
    const costs = await w.client.costs();
    expect(costs.totals.usdMicro).toBeGreaterThanOrEqual(200_000);
    const rows = (await rt?.store.costLedger.list({}))?.filter((r) => r.specialist === "cloud");
    expect(rows?.reduce((a, r) => a + r.usd_micro, 0)).toBe(200_000);
    // Nothing of the project is left at Anthropic.
    expect(far?.uploads()).toEqual([]);
  }, 120_000);

  it("the person wrote the same file meanwhile: theirs stays, and the task is done here instead", async () => {
    let folder = "";
    const w = await world((t) => {
      // Ada saves it after the copy went out.
      writeFileSync(join(folder, "teas.txt"), "Ada's own\n");
      return writes(t);
    });
    folder = w.folder;
    await w.add("teas.txt");
    await w.client.startCloud(w.project.id, 1_000_000);
    await w.lookUntil(
      async () => (await w.statuses())["Write teas.txt"] !== "ready" && !(await w.card())?.live,
      "the task to be done",
    );
    await eventually(
      async () => (await w.statuses())["Write teas.txt"] === "done",
      "the task to be done",
      async () => JSON.stringify(await w.client.tasks(w.project.id)),
      60_000,
    );
    expect(w.ranHere).toEqual(["teas.txt"]);
    expect(w.text("teas.txt")).not.toBe("from the cloud\n");
  }, 120_000);

  it("Stop keeps what was finished and leaves the rest ready", async () => {
    let second: () => void = () => {};
    const began = new Promise<void>((r) => {
      second = r;
    });
    const w = await world(async (t) => {
      if (t.n === 1) return writes(t);
      second();
      await eventually(
        async () => !!far?.sessions[0]?.interrupted,
        "the interrupt",
        async () => "",
        30_000,
      );
      return null;
    });
    await w.add("teas.txt");
    await w.add("prices.txt");
    await w.client.startCloud(w.project.id, 1_000_000);
    await w.lookUntil(async () => (far?.sessions.length ?? 0) > 0, "the cloud to begin");
    await began;
    await w.client.stopCloud(w.project.id);
    await w.lookUntil(
      async () => (await w.statuses())["Write teas.txt"] === "done",
      "the finished task to be added",
    );
    expect((await w.statuses())["Write prices.txt"]).toBe("ready");
    await w.lookUntil(
      async () => !(await w.card())?.sentence.includes("adds them now"),
      "the session here to have ended",
    );
    expect((await w.card())?.sentence).toBe("The cloud was stopped with 1 of 2 tasks done.");
    expect(w.text("prices.txt")).toBeNull();
  }, 120_000);

  it("without an API key it cannot be chosen, and says that the subscription does not cover it", async () => {
    const w = await world(writes, false);
    await w.add("teas.txt");
    const check = await w.client.cloudCheck(w.project.id);
    expect(check).toMatchObject({ available: false, needsKey: true });
    expect(check.why).toBe(
      "Work in the cloud needs an Anthropic API key: your subscription does not cover it.",
    );
    await expect(w.client.startCloud(w.project.id, 1_000_000)).rejects.toThrow(
      "needs an Anthropic API key",
    );
    expect(far?.calls).toEqual([]);
  }, 60_000);
});
