// @vitest-environment node
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, join, run, SystemClock } from "@forerunner/platform";
import { composeRuntime, type RuntimeApp } from "@forerunner/runtime/daemon/compose";
import { createDaemonApp } from "@forerunner/runtime/daemon/server";
import type { ModelRequest } from "@forerunner/runtime/provider/types";
import { MemoryVault } from "@forerunner/vault";
import { afterEach, describe, expect, it } from "vitest";
import { MemoryGitHost } from "../../../packages/capabilities/src/index.ts";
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
    /** The project is on GitHub only (`ada/tea`), in a repository git really has. */
    onGitHub = false,
  ) {
    far = await startFakeCloud({ work });
    const root = mkdtempSync(join(tmpdir(), "fr-ui-real-cloud-"));
    roots.push(root);
    const home = join(root, "home");
    const folder = join(root, "Teeladen");
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "index.html"), "<h1>Tee</h1>\n");
    const env = { FORERUNNER_HOME: home };
    const url = join(root, "hub.git");
    const git = async (cwd: string, ...args: string[]) =>
      (
        await run(["git", "-c", "user.name=Ada", "-c", "user.email=ada@example.test", ...args], {
          cwd,
        })
      ).stdout.trim();
    const gitHost = new MemoryGitHost("ada");
    if (onGitHub) {
      await git(root, "init", "-q", "--bare", "-b", "main", url);
      await git(folder, "init", "-q", "-b", "main");
      await git(folder, "add", "-A");
      await git(folder, "commit", "-q", "-m", "first");
      await git(folder, "push", "-q", url, "main");
      await gitHost.createRepo({ name: "tea", private: true, cloneUrl: url });
    }
    const inBranch = (branch: string, file: string) => git(url, "show", `${branch}:${file}`);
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
      ...(onGitHub ? { gitHost } : {}),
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
      repos: [onGitHub ? "https://github.com/ada/tea" : folder],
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
    return { client, project, folder, add, text, card, lookUntil, statuses, ranHere, inBranch };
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
    // Its tasks do not say "Ready", which invites a Start that is refused.
    expect((await w.client.tasks(w.project.id)).map((t) => t.display?.label)).toEqual([
      expect.stringMatching(/cloud/),
      "Waits for its turn in the cloud",
    ]);
    expect(JSON.stringify((await w.client.projectSummary(w.project.id)).next)).toContain(
      "Waits for its turn in the cloud",
    );
    // The Start window opened from elsewhere gives the reason, not a list of tasks.
    expect((await w.client.startCheck(w.project.id)).blocked).toMatchObject({
      sentence: expect.stringContaining("The cloud works on this project now"),
      action: { label: "Open the project" },
    });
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
    expect(costs.bySpecialist.map((b) => [b.label, b.cost.usdMicro])).toContainEqual([
      "Cloud (your API key)",
      200_000,
    ]);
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

  it("a task the person changed meanwhile is not added, and the card and the Update say why", async () => {
    let change: () => Promise<unknown> = async () => {};
    const w = await world(async (t) => {
      await change();
      return writes(t);
    });
    const t = await w.add("teas.txt");
    await w.client.startCloud(w.project.id, 1_000_000);
    change = async () => {
      const row = (await w.client.tasks(w.project.id)).find((x) => x.id === t.id);
      await w.client.updateTask(t.id, {
        ...{ version: row?.version ?? 0, outcome: "teas.txt lists six teas" },
      });
    };
    await w.lookUntil(async () => !(await w.card())?.live, "the cloud's end");
    const why = "You changed this task meanwhile, so it is not added: it is done here.";
    expect(await w.card()).toMatchObject({
      sentence: "The cloud finished 1 of 1 task.",
      tasks: [{ done: true, note: why }],
    });
    const me = await w.client.me();
    const updates = JSON.stringify(await w.client.inbox(me.id));
    expect(updates).toContain(why);
    expect(updates).not.toContain("Your PC checks and adds");
    expect(w.text("teas.txt")).toBeNull();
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

  it("a project on GitHub only: the cloud's work becomes a pull request, as an agent's here does", async () => {
    const w = await world(writes, true, true);
    const task = await w.add("teas.txt", { riskTier: 1 });
    await w.client.startCloud(w.project.id, 1_000_000);
    await w.lookUntil(
      async () => ["done", "in_review"].includes((await w.statuses())["Write teas.txt"] ?? ""),
      "the task's pull request",
    );
    expect(w.ranHere).toEqual([]);
    const row = await rt?.store.task.mustGet(task.id);
    expect(row?.branch).toBeTruthy();
    expect(await w.inBranch(row?.branch ?? "", "teas.txt")).toBe("from the cloud");
  }, 120_000);

  it("Chat: a start in the cloud is asked with its limit and what pays, begins at the yes, is told of when asked, and a stop ends it", async () => {
    const w = await world(async () => {
      await eventually(
        async () => !!far?.sessions[0]?.interrupted,
        "the interrupt",
        async () => "",
        30_000,
      );
      return null;
    });
    await w.add("teas.txt");
    const [humanId, agentId] = [(await w.client.me()).id, (await w.client.agents())[0]?.id ?? ""];
    const say = (text: string) =>
      w.client.chat({
        humanId,
        agentId,
        projectId: w.project.id,
        projectTab: true,
        text,
        source: "text",
      });
    const asked = await say("start with $2 in the cloud");
    expect(asked.reply).toBe(
      'Send Teeladen to the cloud, up to $2.00 on your API key? Your subscription does not cover it. Agents there do "Write teas.txt"; your PC can be off.',
    );
    expect(await w.card()).toBeNull();
    expect((await say("yes")).reply).toContain("Sent Teeladen to the cloud, up to $2.00");
    expect(await w.card()).toMatchObject({ live: true });
    await w.lookUntil(async () => (far?.sessions.length ?? 0) > 0, "the cloud to begin");
    expect((await say("stop")).reply).toContain("Stopping the work on Teeladen in the cloud.");
    await w.lookUntil(async () => !(await w.card())?.live, "the cloud to have ended");
    expect((await w.statuses())["Write teas.txt"]).toBe("ready");
  }, 120_000);

  it("Redo of a task the cloud did is done here, with the note, not filled with the cloud's old work again", async () => {
    const w = await world(writes);
    const t = await w.add("teas.txt");
    const status = async () => (await w.statuses())["Write teas.txt"];
    await w.client.startCloud(w.project.id, 2_000_000);
    await w.lookUntil(
      async () =>
        (await status()) === "done" && !(await w.card())?.sentence.includes("adds them now"),
      "the task and its session to end",
    );
    const row = await rt?.store.task.mustGet(t.id);
    await w.client.taskAction(t.id, {
      action: "redo",
      version: row?.version ?? 0,
      note: "List twelve teas, not one line.",
    });
    const agentId = (await w.client.agents())[0]?.id ?? "";
    await w.client.startSession({ agentId, projectId: w.project.id });
    await w.lookUntil(async () => w.ranHere.length > 0 && (await status()) === "done", "the redo");
    expect(w.ranHere).toEqual(["teas.txt"]);
  }, 120_000);

  it("finished work that no session here has added yet is not sent out, and paid, a second time", async () => {
    const w = await world(writes);
    await w.add("teas.txt");
    await w.client.startCloud(w.project.id, 2_000_000);
    // Not looked at meanwhile, else its files would be here already.
    await eventually(
      async () => far?.sessions[0]?.status === "idle",
      "the end there",
      async () => "",
      30_000,
    );
    const me = { kind: "agent", agentId: rt?.agent.id ?? "" } as const;
    await rt?.kill.stop(me, "Stop all", { by: "stop_all" });
    await w.lookUntil(async () => !(await w.card())?.live, "its files here");
    rt?.kill.resume();
    const check = await w.client.cloudCheck(w.project.id);
    expect(check.tasks).toEqual([]);
    expect(check.leftOut).toEqual([
      '"Write teas.txt" stays here: it is finished and waits to be added here.',
    ]);
  }, 120_000);

  it("two starts at once on two projects stay within the month's cap together", async () => {
    const w = await world(writes);
    await w.add("teas.txt");
    const other = await w.client.createProject({ name: "Kuchen", goal: "Cakes" });
    await w.client.createTask(other.id, {
      title: "Write cakes.txt",
      outcome: "cakes.txt is there",
      acceptanceCriteria: ["it is there"],
      priority: "high",
      status: "ready",
      dependsOn: [],
      budgetUsdMicro: 1_000_000,
      specialist: "coder",
      riskTier: 0,
    });
    const id = (await w.client.me()).id;
    const row = await rt?.store.human.get(id);
    await rt?.store.human.update(id, row?.version ?? 0, { monthly_cap_usd_micro: 5_000_000 });
    const two = await Promise.allSettled([
      rt?.cloud.start(w.project.id, 5_000_000),
      rt?.cloud.start(other.id, 5_000_000),
    ]);
    expect(two.map((r) => r.status)).toEqual(["fulfilled", "rejected"]);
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
