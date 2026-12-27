// @vitest-environment node
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { appDirs, dirname, join, run, SimulatedClock } from "@forerunner/platform";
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
import { createClient, type DaemonClient } from "../src/api/client.ts";
import { actionsFor } from "../src/lib/task-actions.ts";
import {
  composeWithRolePlayer,
  endWhatRuns,
  eventually,
  inProcessFetch,
  NO_ENGINE,
  REGISTRY,
} from "./real-daemon-harness.ts";

/**
 * W1 (ADR 0127): a project that works in the person's own folder on this computer, through the
 * real daemon and the UI's own client: New project with the folder's path, two sessions, Take
 * this work out, a restart, Put it back, Cancel and its Undo. The folder's path has a space and
 * an umlaut, and the folder is under git of the person's own, which must stay as it is.
 */
const PAGE = "<h1>Bücherladen</h1>\n1\n2\n3\n4\n5\n6\n";
const NAV = "<nav>Menü</nav>\n";
const FOOTER = "<footer>Zürich</footer>\n";

/** The text of the page as `read_file` answered it, without the mark that it is data. */
const pageIn = (result: unknown) =>
  /^(<(?:nav|h1)>[\s\S]*?\n)\n?UNTRUSTED_CONTENT>>>/m.exec(String(result ?? ""))?.[1] ?? "";

const isRun = (req: ModelRequest, title: string) =>
  (req.origin?.label ?? "").startsWith(`coder on ${title}`);

describe("a project in the person's own folder, through the real daemon (W1)", () => {
  const roots: string[] = [];
  let rt: RuntimeApp | undefined;
  let ui: DaemonClient | undefined;
  afterEach(async () => {
    if (rt && ui) {
      await endWhatRuns(rt, ui);
      await rt.close();
    }
    rt = undefined;
    removeHomes(roots.splice(0));
  });

  /** Forerunner on a home that stays, and Ada's folder beside it, under git of Ada's own. */
  async function world(gitHost?: MemoryGitHost) {
    const root = mkdtempSync(join(tmpdir(), "fr-ui-real-folder-"));
    roots.push(root);
    const home = join(root, "home");
    const folder = join(root, "Adas Büro", "shop site");
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "index.html"), PAGE);
    writeFileSync(join(folder, "Preise für März.txt"), "Seife 3\n");
    const git = async (...args: string[]) =>
      (
        await run(["git", "-c", "user.name=Ada", "-c", "user.email=ada@example.test", ...args], {
          cwd: folder,
        })
      ).stdout.trim();
    await git("init", "-q", "-b", "main");
    await git("add", "index.html");
    await git("commit", "-q", "-m", "Ada's own commit");
    // Git replaces a file by removing it and writing it again: null in between.
    const page = () => {
      const file = join(folder, "index.html");
      return existsSync(file) ? readFileSync(file, "utf8") : null;
    };
    /** What a run does before its first write (Ada saves the page), and while it waits. */
    const during: { beforeWrite?: () => void; until?: (req: ModelRequest) => Promise<void> } = {};
    const clock = new SimulatedClock("2026-12-22T08:00:00Z");
    const script = (req: ModelRequest): ScriptReply => {
      const past = pastToolCalls(req.messages);
      const reads = past.filter((c) => c.name === "read_file").length;
      const last = past.at(-1);
      const read = {
        text: "Reading.",
        tools: [{ name: "read_file", input: { path: "index.html" } }],
      };
      const write = (content: string) => ({
        text: "Writing.",
        tools: [{ name: "write_file", input: { path: "index.html", content } }],
      });
      if (isRun(req, "Add a menu and a list")) {
        if (!reads) return read;
        if (last?.name === "read_file") return write(NAV + pageIn(last.result));
        if (past.length < 3)
          return {
            text: "Writing.",
            tools: [{ name: "write_file", input: { path: "Liste.txt", content: "Seife\n" } }],
          };
        return { text: "Added the menu to index.html and the list.\n\nLeft to do: nothing" };
      }
      if (isRun(req, "Take out: Add a menu") || isRun(req, "Change the menu")) {
        if (!reads) return read;
        const html = pageIn(last?.result);
        if (last?.name === "read_file")
          return write(
            isRun(req, "Change") ? html.replace("Menü", "Karte") : html.replace(/^<nav>.*\n/, ""),
          );
        return { text: "Changed index.html.\n\nLeft to do: nothing" };
      }
      if (isRun(req, "Add a menu")) {
        if (!reads) return read;
        if (last?.name === "read_file") {
          during.beforeWrite?.();
          during.beforeWrite = undefined;
          return write(NAV + pageIn(last.result));
        }
        // Refused: Ada saved the page since; it is read again and written with her change.
        if (String(last?.result ?? "").includes("changed since you read it")) return read;
        return { text: "Added the menu to index.html.\n\nLeft to do: nothing" };
      }
      if (isRun(req, "Add a footer")) {
        if (!reads) return read;
        if (last?.name === "read_file") return write(pageIn(last.result) + FOOTER);
        return { text: "Added the footer to index.html.\n\nLeft to do: nothing" };
      }
      if (isRun(req, "Rewrite the page")) {
        if (!reads) return read;
        if (last?.name === "read_file") return write("<h1>Neu</h1>\n");
        return { ttftMs: 3_600_000, text: "never sent" };
      }
      for (const file of ["prices.txt", "hours.txt"])
        if (isRun(req, `Write ${file}`))
          return past.length
            ? { text: `Wrote ${file}.\n\nLeft to do: nothing` }
            : {
                text: "Writing.",
                tools: [{ name: "write_file", input: { path: file, content: `${file}\n` } }],
              };
      return { text: "Done." };
    };
    /** The scripted agent answers at once; `during.until` makes it think as long as a test needs. */
    class Agent extends ScriptedProvider {
      override async *stream(req: ModelRequest) {
        await during.until?.(req);
        yield* super.stream(req);
      }
    }
    const provider = new Agent(script, clock);
    const start = async (): Promise<DaemonClient> => {
      const env = { FORERUNNER_HOME: home };
      rt = await composeRuntime({
        env,
        dirs: appDirs({ env }),
        config: null,
        clock,
        stateUrl: `sqlite:${join(home, "state.sqlite")}`,
        vault: new MemoryVault(),
        provider: new AcceptingCriticProvider(provider),
        registryDir: REGISTRY,
        identity: { humanName: "Ada", timezone: "Europe/Zurich", agentName: "Alice" },
        appVersion: "0.0.0-ui-contract",
        sandboxDetection: NO_ENGINE,
        ...(gitHost ? { gitHost } : {}),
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
      return ui;
    };
    mkdirSync(home, { recursive: true });
    return { root, home, folder, git, page, during, provider, start };
  }

  async function addTask(client: DaemonClient, projectId: string, title: string) {
    return client.createTask(projectId, {
      title,
      outcome: `${title}: index.html has it`,
      acceptanceCriteria: ["index.html has it"],
      priority: "high",
      status: "ready",
      dependsOn: [],
      budgetUsdMicro: 2_000_000,
      specialist: "coder",
      riskTier: 0,
    });
  }
  const taskOf = async (client: DaemonClient, projectId: string, id: string) => {
    const t = (await client.tasks(projectId)).find((x) => x.id === id);
    if (!t) throw new Error("no such task");
    return t;
  };
  async function startAndWait(client: DaemonClient, projectId: string) {
    const agentId = (await client.agents())[0]?.id ?? "";
    const id = (await client.startSession({ agentId, projectId })).session?.id ?? "";
    expect(id).toBeTruthy();
    await eventually(
      async () => !["running", "paused", "planned"].includes((await client.session(id)).status),
      "the session to end",
      async () =>
        (await client.sessionEvents(id))
          .slice(-6)
          .map((e) => e.text)
          .join(" | "),
      60_000,
    );
    return id;
  }

  it("agents change only what the task needs, keep what Ada saved meanwhile, and leave nothing of Forerunner's; the work goes out and comes back, also after a restart", async () => {
    const w = await world();
    let client = await w.start();
    const project = await client.createProject({
      name: "Bücherladen",
      goal: "A page for the shop",
      repos: [w.folder],
    });
    const before = readdirSync(w.folder).sort();
    const menu = await addTask(client, project.id, "Add a menu");
    // Ada saves the page between the agent's read and its write.
    w.during.beforeWrite = () =>
      writeFileSync(join(w.folder, "index.html"), PAGE.replace("Bücherladen", "Adas Bücher"));
    await startAndWait(client, project.id);
    const adas = PAGE.replace("Bücherladen", "Adas Bücher");
    expect(w.page()).toBe(NAV + adas);
    expect((await taskOf(client, project.id, menu.id)).display).toMatchObject({
      label: "Done",
      takeOut: { state: "offered", where: "folder" },
    });
    const footer = await addTask(client, project.id, "Add a footer");
    await startAndWait(client, project.id);
    expect(w.page()).toBe(NAV + adas + FOOTER);

    // Nothing of Forerunner's is left in the folder, and Ada's own git is as she left it.
    expect(readdirSync(w.folder).sort()).toEqual(before);
    expect(await w.git("log", "--format=%an %s")).toBe("Ada Ada's own commit");
    expect(await w.git("diff", "--cached", "--name-only")).toBe("");
    expect(await w.git("-c", "core.quotePath=false", "status", "--porcelain")).toBe(
      'M index.html\n?? "Preise für März.txt"',
    );

    // Take the first one out: the footer and Ada's title stay.
    expect(await client.takeOutTask(menu.id)).toMatchObject({
      state: "taken_out",
      sentence:
        'Took "Add a menu" out of the folder (1 file). Check "Add a footer": it came later and may need it.',
      builtOn: ["Add a footer"],
    });
    expect(w.page()).toBe(adas + FOOTER);

    // A restart keeps it: the row still says it is out, and Put it back works.
    await rt?.close();
    client = await w.start();
    const out = await taskOf(client, project.id, menu.id);
    expect(out.display).toMatchObject({
      label: "Taken out of the folder",
      takeOut: { state: "out", where: "folder" },
    });
    expect(actionsFor(out.display?.key as never, out)).toEqual(["redo", "put_back"]);
    expect(await client.putBackTask(menu.id)).toMatchObject({
      state: "put_back",
      sentence: '"Add a menu" is back in the folder (1 file).',
    });
    expect(w.page()).toBe(NAV + adas + FOOTER);
    // Both presses are on the Changes page (the walk of 2026-12-23, point 19).
    const [back, tookOut] = await client.changes({ projectId: project.id });
    expect([tookOut, back].map((c) => [c?.sentence, c?.humanName, c?.undoable])).toEqual([
      [
        'Took "Add a menu" out of the folder (1 file). Check "Add a footer": it came later and may need it.',
        "Ada",
        false,
      ],
      ['"Add a menu" is back in the folder (1 file).', "Ada", false],
    ]);
    expect((await taskOf(client, project.id, footer.id)).display?.takeOut?.state).toBe("offered");
    expect(readdirSync(w.folder).sort()).toEqual(before);
  }, 120_000);

  /** ADR 0135: `ada/shop` on GitHub: a bare repository Bo works in from another computer. */
  async function shopOnGitHub(files: Record<string, string>) {
    const root = mkdtempSync(join(tmpdir(), "fr-ui-real-hub-"));
    roots.push(root);
    const url = join(root, "hub.git");
    const bo = join(root, "bo");
    const git = async (cwd: string, ...args: string[]) =>
      (
        await run(["git", "-c", "user.name=Bo", "-c", "user.email=bo@example.test", ...args], {
          cwd,
        })
      ).stdout.trim();
    await git(root, "init", "-q", "--bare", "-b", "main", url);
    await git(root, "clone", "-q", url, bo);
    await git(bo, "checkout", "-q", "-B", "main");
    const boDoes = async (change: Record<string, string>) => {
      if (await git(bo, "ls-remote", "origin", "main"))
        await git(bo, "pull", "-q", "origin", "main");
      for (const [name, text] of Object.entries(change)) writeFileSync(join(bo, name), text);
      await git(bo, "add", "-A");
      await git(bo, "commit", "-q", "-m", "Bo's change");
      await git(bo, "push", "-q", "origin", "main");
    };
    if (Object.keys(files).length) await boDoes(files);
    const host = new MemoryGitHost("ada");
    await host.createRepo({ name: "shop", private: true, cloneUrl: url });
    const onGitHub = async (file: string) =>
      git(root, "--git-dir", url, "show", `main:${file}`).catch(() => null);
    const log = () => git(root, "--git-dir", url, "log", "--format=%s", "main");
    return { host, boDoes, onGitHub, log };
  }

  it("a folder and a GitHub repository: the project starts from both, accepted work and Ada's own changes go up, Bo's come down, a take-out goes up too, and Stop and its Undo work (ADR 0135)", async () => {
    const hub = await shopOnGitHub({ "index.html": PAGE, "about.html": "about\n" });
    const w = await world(hub.host);
    const client = await w.start();
    const project = await client.createProject({
      name: "Laden",
      goal: "A page",
      // Whatever order they are given in.
      repos: ["https://github.com/ada/shop", w.folder],
    });
    expect(project.repos).toEqual([w.folder, "https://github.com/ada/shop"]);
    const now = () => client.bringInStep(project.id);
    expect((await now()).inStep).toMatchObject({
      repository: { fullName: "ada/shop", url: "https://github.com/ada/shop" },
      state: "in_step",
      reason: null,
      waiting: [],
      asked: [],
    });
    expect(await hub.onGitHub("Preise für März.txt")).toBe("Seife 3");
    expect(readFileSync(join(w.folder, "about.html"), "utf8")).toBe("about\n");

    await hub.boDoes({ "about.html": "about Bo\n" });
    const menu = await addTask(client, project.id, "Add a menu");
    await startAndWait(client, project.id);
    // Bo's page was there before the task began; the task's work is on GitHub without a press.
    expect(readFileSync(join(w.folder, "about.html"), "utf8")).toBe("about Bo\n");
    await eventually(
      async () => (await hub.log()).startsWith("Add a menu"),
      "the accepted work on GitHub",
      () => hub.log(),
    );
    expect(`${await hub.onGitHub("index.html")}\n`).toBe(w.page());

    expect(await client.takeOutTask(menu.id)).toMatchObject({ state: "taken_out" });
    await eventually(
      async () => (await hub.log()).startsWith("Take out: Add a menu"),
      "the take-out on GitHub",
      () => hub.log(),
    );
    expect(`${await hub.onGitHub("index.html")}\n`).toBe(PAGE);

    // The same line on both sides: one question in the Inbox, and the answer counts.
    writeFileSync(join(w.folder, "about.html"), "about Ada\n");
    await hub.boDoes({ "about.html": "about us\n" });
    expect((await now()).inStep?.asked).toEqual(["about.html"]);
    const card = (await client.inbox(rt?.human.id ?? "")).requests.find((i) =>
      i.title?.includes("about.html"),
    );
    expect(card).toMatchObject({ title: expect.stringContaining('Which "about.html" counts?') });
    await client.answerRequest(card?.id ?? "", {
      version: card?.version ?? 0,
      answer: "Keep the folder's",
    });
    await eventually(
      async () => (await hub.onGitHub("about.html")) === "about Ada",
      "Ada's version on GitHub",
      () => hub.log(),
    );

    const run = (name: string) =>
      client.executeCommands({
        commands: [{ name, params: { project: project.id } }],
        wordsUsed: name,
        source: "ui",
        projectId: project.id,
        confirm: "tap",
      });
    expect(await run("repo.unlink")).toMatchObject({
      status: "done",
      sentence: expect.stringContaining('"Laden" works in its folder alone'),
    });
    expect((await client.project(project.id)).inStep ?? null).toBeNull();
    const [row] = await client.changes({ projectId: project.id });
    expect(row?.undoable).toBe(true);
    await client.undoChange(row?.id ?? "");
    expect((await now()).inStep).toMatchObject({ state: "in_step" });
    expect((await client.project(project.id)).inStep?.at).toBeTruthy();
  }, 120_000);

  it.each(["the folder", "the folder and GitHub", "GitHub"])(
    "two tasks that change different files work at the same time in %s, unless Ada wants one at a time (ADR 0136)",
    async (where) => {
      const hub = await shopOnGitHub({ "index.html": PAGE });
      const w = await world(hub.host);
      const client = await w.start();
      const repos = [
        ...(where.includes("folder") ? [w.folder] : []),
        ...(where.includes("GitHub") ? ["https://github.com/ada/shop"] : []),
      ];
      const project = await client.createProject({ name: "Laden", goal: "x", repos });
      const files = ["prices.txt", "hours.txt"];
      const twoTasks = async () => {
        const ids: string[] = [];
        for (const file of files) {
          const t = await addTask(client, project.id, `Write ${file}`);
          await rt?.store.task.patch(t.id, { files: [file] });
          ids.push(t.id);
        }
        return ids;
      };
      /** The session's starts and ends of work, in the order they happened. */
      const work = async () => {
        const id = await startAndWait(client, project.id);
        const all = await client.sessionEvents(id);
        return all.filter((e) => /^task\.(started|finished)$/.test(e.type)).map((e) => e.type);
      };
      const ids = await twoTasks();
      // An agent that answers at once is done before the other one is let in. Each waits here until
      // both work: if the app ran one after the other, this would never go on.
      const asked = new Set<string>();
      w.during.until = async (req) => {
        const file = files.find((f) => isRun(req, `Write ${f}`));
        if (!file) return;
        asked.add(file);
        await eventually(async () => asked.size === files.length, "both agents to be at work");
      };
      expect((await client.timeline(project.id)).tasks.map((t) => t.order)).toEqual([1, 1]);
      expect((await work()).slice(0, 2)).toEqual(["task.started", "task.started"]);
      for (const id of ids)
        expect((await taskOf(client, project.id, id)).display).toMatchObject({ key: "done" });
      for (const file of files) {
        if (where.includes("folder"))
          expect(readFileSync(join(w.folder, file), "utf8")).toBe(`${file}\n`);
        if (where.includes("folder and"))
          await eventually(
            async () => (await hub.onGitHub(file)) === file,
            `${file} on GitHub`,
            () => hub.log(),
          );
      }
      // Each on its own branch, in its own pull request.
      if (where === "GitHub") {
        const rows = await Promise.all(ids.map((id) => rt?.store.task.mustGet(id)));
        expect(new Set(rows.map((t) => t?.branch)).size).toBe(2);
        expect(new Set(rows.map((t) => t?.pr_url)).size).toBe(2);
      }
      // Her number is 1: one after the other.
      w.during.until = undefined;
      await client.executeCommands({
        commands: [
          { name: "settings.set", params: { key: "side_by_side", value: 1, project: project.id } },
        ],
        wordsUsed: "Settings",
        source: "ui",
        projectId: project.id,
        confirm: "tap",
      });
      await twoTasks();
      expect((await work()).slice(0, 2)).toEqual(["task.started", "task.finished"]);
    },
    120_000,
  );

  it("a project in Ada's folder is connected to a repository that exists, and to a new one (ADR 0135)", async () => {
    const hub = await shopOnGitHub({});
    const w = await world(hub.host);
    const client = await w.start();
    const project = await client.createProject({ name: "Laden", goal: "x", repos: [w.folder] });
    const link = (repository: string) =>
      client.executeCommands({
        commands: [{ name: "repo.link", params: { project: project.id, repository } }],
        wordsUsed: "Connect to GitHub",
        source: "ui",
        projectId: project.id,
        confirm: "tap",
      });
    expect(await link("C:\\shop")).toMatchObject({
      status: "refused",
      reason: expect.stringContaining("is not a GitHub repository"),
    });
    expect(await link("ada/shop")).toMatchObject({
      status: "done",
      sentence: 'The folder of "Laden" and ada/shop on GitHub are kept in step.',
    });
    await client.bringInStep(project.id);
    expect(`${await hub.onGitHub("index.html")}\n`).toBe(PAGE);
    expect(await link("ada/other")).toMatchObject({
      status: "refused",
      reason: 'The folder of "Laden" is already kept in step with ada/shop.',
    });
  }, 120_000);

  it("taking out a task whose line a later one changed: the question says what stays and why, nothing is left beside the page, and once the later one is out the rest goes too", async () => {
    const w = await world();
    const client = await w.start();
    const project = await client.createProject({
      name: "Laden",
      goal: "A page",
      repos: [w.folder],
    });
    const files = readdirSync(w.folder).sort();
    const first = await addTask(client, project.id, "Add a menu and a list");
    await startAndWait(client, project.id);
    const second = await addTask(client, project.id, "Change the menu");
    await startAndWait(client, project.id);
    const both = NAV.replace("Menü", "Karte") + PAGE;
    expect([w.page(), readdirSync(w.folder).sort()]).toEqual([
      both,
      [...files, "Liste.txt"].sort(),
    ]);

    const look = await client.takeOutLook(first.id);
    expect(look).toEqual({
      result: "partly",
      sentence:
        'Its changes come out of 1 file at once, not all of it. index.html stays as it is: "Change the menu" changed the same lines later. Take that work out first.',
      // Named in the sentence already.
      builtOn: [],
      byHand: {
        title: "Take out: Add a menu and a list",
        sentence: expect.stringMatching(
          / for about \$\d+\.(?!00)\d\d\. It keeps what came later\.$/,
        ),
      },
    });
    // Looking changed nothing.
    expect([w.page(), readdirSync(w.folder).sort()]).toEqual([
      both,
      [...files, "Liste.txt"].sort(),
    ]);

    const out = await client.takeOutTask(first.id);
    expect(out.state).toBe("taken_out");
    expect(readdirSync(w.folder).sort()).toEqual(files);
    expect(w.page()).toBe(both);
    const row = await taskOf(client, project.id, first.id);
    expect(row.display).toMatchObject({
      label: "Partly taken out of the folder",
      detail: "index.html still holds some of it: later work changed the same lines.",
      takeOut: { state: "out", left: ["index.html"] },
    });
    expect(actionsFor(row.display?.key as never, row)).toEqual(["redo", "take_out", "put_back"]);

    // The later one out first: then the rest of this one goes.
    expect((await client.takeOutTask(second.id)).state).toBe("taken_out");
    expect(w.page()).toBe(NAV + PAGE);
    expect((await client.takeOutLook(first.id)).result).toBe("whole");
    expect((await client.takeOutTask(first.id)).state).toBe("taken_out");
    expect(w.page()).toBe(PAGE);
    const whole = await taskOf(client, project.id, first.id);
    expect(whole.display?.label).toBe("Taken out of the folder");
    expect(actionsFor(whole.display?.key as never, whole)).toEqual(["redo", "put_back"]);
    // Put it back brings back all of it, and what followed it after.
    expect((await client.putBackTask(first.id)).state).toBe("put_back");
    expect([w.page(), existsSync(join(w.folder, "Liste.txt"))]).toEqual([NAV + PAGE, true]);
    expect((await client.putBackTask(second.id)).state).toBe("put_back");
    expect(w.page()).toBe(both);
    expect(readdirSync(w.folder).sort()).toEqual([...files, "Liste.txt"].sort());
  }, 120_000);

  it("a task that takes another's work out of the folder by hand: the first one reads taken out once it is done, and Put it back brings its work back", async () => {
    const w = await world();
    const client = await w.start();
    const project = await client.createProject({
      name: "Laden",
      goal: "A page",
      repos: [w.folder],
    });
    const first = await addTask(client, project.id, "Add a menu");
    await startAndWait(client, project.id);
    await addTask(client, project.id, "Change the menu");
    await startAndWait(client, project.id);
    const both = NAV.replace("Menü", "Karte") + PAGE;
    expect(w.page()).toBe(both);
    expect((await client.takeOutLook(first.id)).result).toBe("by_hand");
    expect((await client.takeOutTask(first.id, { byHand: true })).state).toBe("task_added");
    expect((await taskOf(client, project.id, first.id)).display?.takeOut?.state).toBe("by_hand");
    await startAndWait(client, project.id);
    expect(w.page()).toBe(PAGE);
    const row = await taskOf(client, project.id, first.id);
    expect(row.display).toMatchObject({
      label: "Taken out of the folder",
      takeOut: { state: "out", where: "folder" },
    });
    expect(actionsFor(row.display?.key as never, row)).toEqual(["redo", "put_back"]);
    expect(await client.putBackTask(first.id)).toMatchObject({
      state: "put_back",
      sentence: '"Add a menu" is back in the folder (1 file).',
    });
    expect(w.page()).toBe(both);
    expect((await taskOf(client, project.id, first.id)).display?.takeOut?.state).toBe("offered");
  }, 120_000);

  it("Cancel on a running task takes what it wrote out of the folder, and its Undo brings it back", async () => {
    const w = await world();
    const client = await w.start();
    const project = await client.createProject({
      name: "Bücherladen",
      goal: "A page for the shop",
      repos: [w.folder],
    });
    const task = await addTask(client, project.id, "Rewrite the page");
    const agentId = (await client.agents())[0]?.id ?? "";
    await client.startSession({ agentId, projectId: project.id });
    await eventually(async () => w.page() !== PAGE, "the run to write the page", undefined, 30_000);
    writeFileSync(join(w.folder, "Notizen.txt"), "Drucker anrufen\n");
    const running = await taskOf(client, project.id, task.id);
    expect(running.display?.cancelWork).toBe(
      "Its run stops and its changes are removed; Undo restores them unless the files changed.",
    );
    const answer = await client.taskAction(task.id, {
      action: "cancel",
      version: running.version,
    });
    await eventually(async () => w.page() === PAGE, "the page to be as before", undefined, 30_000);
    // What Ada wrote while it ran is hers.
    expect(readFileSync(join(w.folder, "Notizen.txt"), "utf8")).toBe("Drucker anrufen\n");
    expect(answer.change?.sentence).toBe(
      'Cancelled "Rewrite the page": its run stopped and its changes are removed; Undo restores them unless the files changed.',
    );
    const undone = await client.undoChange(answer.change?.undoToken ?? "");
    expect(undone.status).toBe("done");
    await eventually(
      async () => w.page() === "<h1>Neu</h1>\n",
      "its page to be back",
      undefined,
      30_000,
    );
    expect(existsSync(join(w.folder, "Notizen.txt"))).toBe(true);
  }, 120_000);

  it("Cancel says which page stays when Ada changed it on the same line while the task ran", async () => {
    const w = await world();
    const client = await w.start();
    const project = await client.createProject({
      name: "Bücherladen",
      goal: "A page for the shop",
      repos: [w.folder],
    });
    const task = await addTask(client, project.id, "Rewrite the page");
    const agentId = (await client.agents())[0]?.id ?? "";
    const { session } = await client.startSession({ agentId, projectId: project.id });
    const lines = async () =>
      (await client.sessionEvents(session?.id ?? "")).map((e) => e.text).join("\n");
    // The step has ended, not only written the file: what is saved from here on is Ada's.
    await eventually(
      async () => (await lines()).includes("wrote index.html"),
      "the run to write the page",
      lines,
      30_000,
    );
    const hers = "<h1>Neu, von Ada</h1>\n";
    writeFileSync(join(w.folder, "index.html"), hers);
    const running = await taskOf(client, project.id, task.id);
    await client.taskAction(task.id, { action: "cancel", version: running.version });
    await eventually(
      async () =>
        (await lines()).includes("Its files stay in the folder: index.html changed since."),
      "the session to say which page stays",
      lines,
      30_000,
    );
    expect(w.page()).toBe(hers);
  }, 120_000);

  it("a plan's card says that its documents go in the folder; Reject leaves nothing there, Approve only those", async () => {
    const root = mkdtempSync(join(tmpdir(), "fr-ui-real-folder-plan-"));
    roots.push(root);
    const home = join(root, "home");
    mkdirSync(home, { recursive: true });
    const env = { FORERUNNER_HOME: home };
    const made = await composeWithRolePlayer(
      {},
      {
        env,
        dirs: appDirs({ env }),
        config: null,
        stateUrl: `sqlite:${join(home, "state.sqlite")}`,
        vault: new MemoryVault(),
        tryIt: false,
      },
    );
    rt = made.rt;
    ui = made.client;
    const client = made.client;
    const planned = async (name: string) => {
      const folder = join(root, "Adas Büro", name);
      mkdirSync(folder, { recursive: true });
      writeFileSync(join(folder, "Preise.txt"), "Seife 3\n");
      const project = await client.createProject({
        name,
        goal: "A page for the shop",
        repos: [folder],
        brief: "A small static site for the shop: a home page and a contact page; plain HTML.",
        intake: true,
      });
      const me = await client.me();
      const open = async () =>
        (await client.inbox(me.id)).requests.find(
          (r) => r.projectId === project.id && r.status === "open",
        );
      await eventually(async () => !!(await open()), "the plan's card", undefined, 60_000);
      const card = await open();
      if (!card) throw new Error("no plan card");
      const explain = (label: string) =>
        card.choices?.find((c) => c.label === label)?.explain ?? "";
      return { folder, card, explain };
    };

    const no = await planned("Shop eins");
    expect(no.explain("Approve and start")).toContain(
      "The plan's documents go in your folder, under docs.",
    );
    expect(no.explain("Reject")).toBe(
      "Nothing is written in your folder. You can draft a new plan later from the project page.",
    );
    await client.answerRequest(no.card.id, { answer: "Reject", version: no.card.version });
    expect(readdirSync(no.folder)).toEqual(["Preise.txt"]);

    const yes = await planned("Shop zwei");
    await client.answerRequest(yes.card.id, {
      answer: "Approve and start",
      version: yes.card.version,
    });
    await eventually(
      async () => existsSync(join(yes.folder, "docs")),
      "the plan's documents",
      undefined,
      30_000,
    );
    expect(existsSync(join(yes.folder, ".git"))).toBe(false);
  }, 180_000);

  it("New project refuses the home folder and a folder that is not there, in words, and makes nothing; a folder that went away later stops the start and is not made again", async () => {
    const w = await world();
    const client = await w.start();
    const make = (folder: string) =>
      client.createProject({ name: "Shop", goal: "A page", repos: [folder] });
    await expect(make(homedir())).rejects.toThrow(
      `"${homedir()}" is your whole home folder. Link the folder of one project, so agents cannot change anything else.`,
    );
    const gone = join(dirname(w.folder), "weg");
    await expect(make(gone)).rejects.toThrow(
      `There is no folder "${gone}" on this computer. Make it first, or check the path.`,
    );
    expect(existsSync(gone)).toBe(false);
    expect(await client.projects()).toEqual([]);

    const project = await make(w.folder);
    const task = await addTask(client, project.id, "Add a menu");
    rmSync(w.folder, { recursive: true, force: true });
    const agentId = (await client.agents())[0]?.id ?? "";
    await client.startSession({ agentId, projectId: project.id }).catch(() => undefined);
    await eventually(
      async () => (await taskOf(client, project.id, task.id)).status !== "ready",
      "the task to stop",
      async () => JSON.stringify((await taskOf(client, project.id, task.id)).display),
      30_000,
    ).catch(() => undefined);
    expect(existsSync(w.folder)).toBe(false);
    const said = JSON.stringify([
      await taskOf(client, project.id, task.id),
      (await client.inbox((await client.me()).id)).requests,
    ]);
    expect(said).toContain("is not there now, so nothing was done");
  }, 120_000);
});
