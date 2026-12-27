import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "@forerunner/platform/paths";
import type { ProjectRow, TaskRow } from "@forerunner/state";
import { type FakeCloud, type FakeCloudTask, putFiles, startFakeCloud } from "@forerunner/testenv";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCloudApi } from "../src/cloud/api.ts";
import { cloudEndedUpdate, cloudWorkView } from "../src/cloud/view.ts";
import { CloudWork, type CloudWorkDeps, type CloudWorkRecord } from "../src/cloud/work.ts";
import { harness } from "./helpers.ts";

/** Work in the cloud from Start to the finished files (ADR 0138): the real calls and scripts. */
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@localhost", ...args], {
    ...{ cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  }).trim();
const project = { id: "p1", name: "Tea room" } as ProjectRow;
const task = (id: string, title: string) =>
  ({
    ...{ id, title, outcome: `${title}, in full.`, acceptance_criteria: ["It is there."] },
    ...{ status: "ready", attempt: 0, specialist: "coder", risk_tier: 1 },
  }) as unknown as TaskRow;

let root: string;
let cloud: FakeCloud;
let tasks: TaskRow[];
let booked: { key: string; usdMicro: number; tokens: number }[];
let told: CloudWorkRecord[];
let started: string[][];
let key: string | null;
let world: { busy: boolean; removed: boolean };
const h = harness();
const open: CloudWork[] = [];

const app = (more: Partial<CloudWorkDeps> = {}) => {
  const w = new CloudWork({
    dir: join(root, "cloud"),
    clock: h.clock,
    api: createCloudApi({ key: async () => key, baseURL: cloud.url }),
    source: async () => ({ gitDir: join(root, "project", ".git"), rev: "HEAD" }),
    pick: async () => ({ tasks, leftOut: [], waitsOn: new Map([["t2", ["t1"]]]) }),
    agentOf: () => "coder",
    role: async () => ({
      ...{ prompt: "You code.", description: "Codes", model: "m" },
      effort: "low",
    }),
    lead: async () => ({ model: "lead-model", effort: "low" }),
    reviewer: async () => ({ model: "m", effort: "low" }),
    skills: async () => [
      { name: "tidy", files: [{ path: "SKILL.md", bytes: Buffer.from("# tidy") }] },
    ],
    book: async (b) => {
      const there = booked.find((x) => x.key === b.key);
      if (there) return there.usdMicro;
      booked.push({ key: b.key, usdMicro: b.usdMicro, tokens: b.usage?.tokensIn ?? 0 });
      return b.usdMicro;
    },
    task: async (id) => tasks.find((t) => t.id === id),
    goesOn: async () => !world.removed,
    startHere: async (_p, ids) => void started.push(ids),
    busyHere: () => world.busy,
    tell: async (w) => void told.push(structuredClone(w)),
    changed: () => {},
    wait: async () => {},
    ...more,
  });
  open.push(w);
  return w;
};
const until = async (cond: () => boolean, what: string) => {
  for (let i = 0; !cond(); i++) {
    if (i > 400) throw new Error(`waited too long: ${what}`);
    await new Promise((r) => setTimeout(r, 25));
  }
};
const spent = () => booked.reduce((n, b) => n + b.usdMicro, 0) / 10_000;
const page = (t: FakeCloudTask) => {
  putFiles(t.dir, { [`page-${t.n}.md`]: `${t.title}\n` });
  return `Wrote page ${t.n}.`;
};

beforeEach(async () => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "cloud work ")));
  mkdirSync(join(root, "project"));
  writeFileSync(join(root, "project", "README.md"), "hello\n");
  git(join(root, "project"), "init", "-q", "-b", "main");
  git(join(root, "project"), "add", "-A");
  git(join(root, "project"), "commit", "-qm", "all");
  tasks = [task("t1", "Write the menu"), task("t2", "Write the prices")];
  booked = [];
  told = [];
  started = [];
  key = "k";
  world = { busy: false, removed: false };
  cloud = await startFakeCloud({ work: page });
});
afterEach(async () => {
  for (const w of open.splice(0)) await w.close();
  await cloud.close();
  rmSync(root, { recursive: true, force: true });
});

const start = (w: CloudWork, usd = 2) => w.start({ project, limitUsdMicro: usd * 1_000_000 });
const view = (w: CloudWorkRecord) => cloudWorkView(w, { waiting: 0, adding: false }).sentence;

describe("work in the cloud", () => {
  it("goes out, is done there, and comes back as the tasks' files; nothing stays at Anthropic", async () => {
    const w = app();
    const work = await start(w);
    expect(w.live("p1")?.id).toBe(work.id);
    expect(w.heldUsdMicro()).toBe(2_000_000);
    await until(() => cloud.sessions[0]?.status === "idle", "the cloud's end");
    await w.tick();
    expect(work).toMatchObject({
      lastMessage: "Everything on the list is done.",
      ...{ state: "here", end: "finished", costCents: 20, cleaned: true },
    });
    expect(work.tasks.map((t) => t.saved)).toEqual([
      { n: 1, report: "Wrote page 1." },
      { n: 2, report: "Wrote page 2." },
    ]);
    expect(started).toEqual([["t1", "t2"]]);
    expect(told).toHaveLength(1);
    expect(spent()).toBe(20);
    expect(booked.reduce((n, b) => n + b.tokens, 0)).toBe(2_000);
    expect(w.heldUsdMicro()).toBe(0);
    // Each task's own change, onto what is there now.
    const second = work.tasks[1];
    if (!second) throw new Error("no second task");
    const changes = await w.changesOf(work, second);
    expect(changes.map((c) => c.path)).toEqual(["page-2.md"]);
    const now = join(root, "now");
    mkdirSync(now);
    expect(await w.putInto(now, work, changes)).toEqual({ ok: true, files: ["page-2.md"] });
    expect(readFileSync(join(now, "page-2.md"), "utf8")).toBe("Write the prices\n");
    expect([cloud.sessions, cloud.uploads()]).toEqual([[], []]);
    expect(view(work)).toBe("The cloud finished 2 of 2 tasks.");
    expect(cloudEndedUpdate(work, "Tea room", { waiting: 2, adding: false, comes: true })).toBe(
      "Tea room: The cloud finished 2 of 2 tasks. Your PC checks and adds them next, after what runs now. It cost $0.20 on your API key.",
    );
  });

  it("sends the limit in cents, the order of the tasks and the skills; makes agents once", async () => {
    const w = app();
    await start(w, 1.239999);
    await until(() => cloud.sessions[0]?.status === "idle", "the cloud's end");
    const body = cloud.sessions[0]?.body as Record<string, unknown>;
    expect(body.budget).toEqual({
      type: "limit",
      max_list_cost: { amount: "123", currency: "USD" },
    });
    const home = cloud.sessions[0]?.home as string;
    expect(readFileSync(join(home, "sent", "tasks.md"), "utf8")).toBe(
      `# Tasks of the project "Tea room"\n\n## Task 1: Write the menu\nAgent: coder\n\nWrite the menu, in full.\n\nDone when:\n- It is there.\n\n## Task 2: Write the prices\nAgent: coder\nOnly after: task 1\n\nWrite the prices, in full.\n\nDone when:\n- It is there.`,
    );
    expect(cloud.sent.find((s) => s.path === "/v1/skills")?.body).toEqual({
      ...{ display_name: "tidy", files: ["tidy/SKILL.md"] },
    });
    await w.tick();
    const made = () =>
      cloud.calls.filter((c) => /POST .*(agents|skills|environments)/.test(c)).length;
    const before = made();
    expect(before).toBe(5);
    await start(w);
    await until(() => cloud.sessions[0]?.status === "idle", "the second end");
    expect(made()).toBe(before);
  });

  it("makes its agents again when they are gone there", async () => {
    const w = app();
    await start(w);
    await until(() => cloud.sessions[0]?.status === "idle", "the first end");
    await w.tick();
    cloud.fail("POST /v1/sessions", 404);
    const second = await start(w);
    await until(() => second.state === "working", "the second start");
    expect(second.problem).toBeNull();
  });

  it("shows what is done while it works, and Stop keeps it", async () => {
    let go = () => {};
    const held = new Promise<void>((r) => {
      go = r;
    });
    cloud.options.work = async (t) => {
      if (t.n === 2) await held;
      return page(t);
    };
    const w = app();
    const work = await start(w);
    await until(() => (cloud.sessions[0]?.cents ?? 0) === 10, "the first task");
    await until(
      () => existsSync(join(cloud.sessions[0]?.home ?? "", "outputs", "1-task-1.done")),
      "its save",
    );
    await w.tick();
    expect(view(work)).toBe('Working in the cloud on "Write the prices": 1 of 2 tasks done.');
    expect(spent()).toBe(10);
    expect(w.heldUsdMicro("p1")).toBe(1_900_000);
    await w.stop("p1");
    expect(view(work)).toBe("Stopping in the cloud: what is finished is kept.");
    await w.tick();
    expect(cloud.sessions[0]?.interrupted).toBe(true);
    go();
    await until(() => cloud.sessions[0]?.status === "idle", "the stop");
    await w.tick();
    expect(work).toMatchObject({ state: "here", end: "stopped" });
    expect(started).toEqual([["t1"]]);
    expect(spent()).toBe(20);
    expect(view(work)).toBe("The cloud was stopped with 1 of 2 tasks done.");
  });

  it("at its limit, hands back what was finished", async () => {
    cloud.options.taskCents = 60;
    const w = app();
    const work = await start(w, 1);
    await until(() => cloud.sessions[0]?.status === "idle", "the limit");
    await w.tick();
    expect(work.end).toBe("limit");
    expect(started).toEqual([["t1"]]);
    expect(view(work)).toBe("The cloud reached its limit of $1.00 with 1 of 2 tasks done.");
  });

  it("goes on after Forerunner was closed, with the PC off all the while", async () => {
    const first = app();
    await start(first);
    await until(() => first.live("p1")?.state === "working", "the start");
    await first.close();
    await until(() => cloud.sessions[0]?.status === "idle", "the end");
    const again = app();
    expect(again.live("p1")).not.toBeNull();
    await again.tick();
    expect(again.latest("p1")).toMatchObject({ state: "here", end: "finished" });
    expect(started).toEqual([["t1", "t2"]]);
    // A third start of the app does nothing twice.
    const third = app();
    await third.tick();
    expect([started.length, told.length, spent()]).toEqual([1, 1, 20]);
  });

  it("a start whose answer was lost is found again, never made twice", async () => {
    const w = app();
    cloud.fail("POST /v1/sessions", "drop");
    const work = await start(w);
    await until(() => work.problem !== null, "the lost answer");
    expect(work.state).toBe("sending");
    await w.tick();
    expect(work.sessionId).toBe(cloud.sessions[0]?.id ?? "gone after its end");
    await until(() => !cloud.sessions[0] || cloud.sessions[0].status === "idle", "the end");
    await w.tick();
    expect(work.state).toBe("here");
    expect(cloud.calls.filter((c) => c === "POST /v1/sessions")).toHaveLength(1);
  });

  it("a refused start says why, costs nothing and leaves nothing there", async () => {
    const w = app();
    cloud.fail("POST /v1/environments", 400);
    const work = await start(w);
    await until(() => work.cleaned, "the end");
    expect(work).toMatchObject({ state: "failed", problem: "Anthropic refused it: Not now." });
    expect(cloud.uploads()).toEqual([]);
    expect([spent(), w.heldUsdMicro(), started]).toEqual([0, 0, []]);
    expect(
      cloudEndedUpdate(told[0] as CloudWorkRecord, "Tea room", { waiting: 0, adding: false }),
    ).toBe(
      "Tea room: the cloud did not start, and nothing was spent there. Anthropic refused it: Not now.",
    );
  });

  it("Anthropic out of reach: it says so, and goes on when it is back", async () => {
    const w = app();
    const work = await start(w);
    await until(() => cloud.sessions[0]?.status === "idle", "the end");
    cloud.fail("GET /v1/sessions/", "drop", 3);
    await w.tick();
    expect(work).toMatchObject({
      state: "working",
      problem: "Anthropic's cloud cannot be reached now.",
    });
    await w.tick();
    expect(work).toMatchObject({ state: "here", problem: null });
  });

  it("a cost is booked once when the app ends between the ledger and its own record", async () => {
    let die = true;
    const w = app({
      book: async (b) => {
        if (!booked.some((x) => x.key === b.key))
          booked.push({ key: b.key, usdMicro: b.usdMicro, tokens: 0 });
        if (die) throw new Error("the app ended here");
        return booked.find((x) => x.key === b.key)?.usdMicro ?? 0;
      },
    });
    await start(w);
    await until(() => cloud.sessions[0]?.status === "idle", "the end");
    await w.tick();
    die = false;
    if (cloud.sessions[0]) cloud.sessions[0].cents = 25;
    await w.tick();
    expect(spent()).toBe(25);
  });

  it("refuses a second start, a start beside a session here, and one with nothing to do", async () => {
    const w = app();
    world.busy = true;
    await expect(start(w)).rejects.toThrow(/^A session works on Tea room on this PC now/);
    world.busy = false;
    const two = await Promise.allSettled([start(w), start(w)]);
    expect(two.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    await until(() => cloud.sessions[0]?.status === "idle", "the end");
    await w.tick();
    tasks = [];
    await expect(start(w)).rejects.toThrow("There is no task now that the cloud can do.");
  });

  it("a task changed here meanwhile is not taken in; one a session had is not taken twice", async () => {
    const w = app();
    const work = await start(w);
    await until(() => cloud.sessions[0]?.status === "idle", "the end");
    tasks[0] = { ...(tasks[0] as TaskRow), outcome: "Something else." };
    await w.tick();
    expect(started).toEqual([["t2"]]);
    expect(w.finishedFor(tasks[0] as TaskRow)).toBeNull();
    const t2 = tasks[1] as TaskRow;
    expect(w.finishedFor(t2)?.task.saved?.n).toBe(2);
    w.noteUsed(work, "t2", t2.attempt);
    expect(w.finishedFor(t2)).not.toBeNull();
    expect(w.finishedFor({ ...t2, attempt: 1 })).toBeNull();
  });

  it("a removed project's work is stopped", async () => {
    cloud.options.work = async (t) => {
      await until(() => cloud.sessions[0]?.interrupted === true, "the stop");
      return page(t);
    };
    const w = app();
    const work = await start(w);
    await until(() => work.state === "working", "the start");
    world.removed = true;
    await w.tick();
    expect(cloud.sessions[0]?.interrupted).toBe(true);
    expect(work.stopAsked).toBe(true);
  });

  it("keeps no copy of the project beside its record once it was sent", async () => {
    const w = app();
    const work = await start(w);
    await until(() => work.state === "working", "the start");
    expect(readdirSync(join(root, "cloud", work.id))).not.toContain("project.bundle");
  });

  const ended = async (w: CloudWork, usd?: number) => {
    const work = await start(w, usd);
    await until(() => cloud.sessions[0]?.status === "idle", "the end");
    return work;
  };

  it("files too large to fetch are said, never wait for ever: the project is free again", async () => {
    const w = app();
    const work = await ended(w);
    const real = (w as unknown as { deps: CloudWorkDeps }).deps.api;
    const outputs = real.outputs.bind(real);
    real.outputs = async (id) =>
      (await outputs(id)).map((f) =>
        f.name.endsWith("1-task-1.bundle") ? { ...f, bytes: 201 * 1024 * 1024 } : f,
      );
    await w.tick();
    expect(work.state).toBe("here");
    expect(work.tasks.map((t) => t.bad ?? null)).toEqual([
      "its files are too large",
      // Its bundle builds on the first one's.
      "the cloud's work cannot be read",
    ]);
    expect(w.heldUsdMicro()).toBe(0);
  });

  it("a fault of this computer while fetching loses nothing: it is fetched again, whole", async () => {
    const w = app();
    const work = await ended(w);
    // As often as the call is tried again by itself.
    cloud.fail("GET /v1/files/", 500, 3);
    await w.tick();
    expect(work).toMatchObject({ state: "fetching", cleaned: false });
    expect(work.problem).toBeTruthy();
    await w.tick();
    expect([work.state, work.problem]).toEqual(["here", null]);
    expect(work.tasks.every((t) => t.saved && !t.bad)).toBe(true);
    expect(started).toEqual([["t1", "t2"]]);
  });

  it("a record that cannot be written once stops nothing", async () => {
    const w = app();
    const work = await ended(w);
    const inner = w as unknown as { save(x: CloudWorkRecord): void };
    const save = inner.save.bind(w);
    inner.save = () => {
      throw new Error("ENOSPC: no space left on device");
    };
    await w.tick();
    inner.save = save;
    await w.tick();
    expect(work.state).toBe("here");
  });

  it("under another account's key the work is kept and said; the earlier key brings it in", async () => {
    const w = app();
    const work = await ended(w);
    key = "another account's";
    cloud.fail("GET /v1/sessions/", 404, 1);
    await w.tick();
    expect(work).toMatchObject({ state: "working", cleaned: false });
    expect(work.problem).toMatch(/put the earlier key back\.$/);
    key = "k";
    await w.tick();
    expect(work).toMatchObject({ state: "here", end: "finished", cleaned: true });
    expect(spent()).toBe(20);
  });

  it("with the key gone, the stopped work can be given up; its limit stays counted, and it is stopped there once the key is back", async () => {
    cloud.options.work = async (t) => {
      await until(() => cloud.sessions[0]?.interrupted === true, "the stop");
      return page(t);
    };
    const w = app();
    const work = await start(w);
    await until(() => work.state === "working", "the start");
    expect(await w.giveUp("p1")).toBeNull();
    key = null;
    await w.stop("p1");
    await w.tick();
    expect(cloudWorkView(work, { waiting: 0, adding: false }).giveUp).toContain("Up to $2.00 more");
    expect(await w.giveUp("p1")).not.toBeNull();
    expect(w.live("p1")).toBeNull();
    expect(w.heldUsdMicro()).toBe(2_000_000);
    expect(view(work)).toMatch(/^You gave up this work in the cloud\./);
    await w.tick();
    key = "k";
    await w.tick();
    expect(cloud.sessions[0]?.interrupted).toBe(true);
    await until(() => cloud.sessions[0]?.status === "idle", "the stop there");
    await w.tick();
    expect(work.cleaned).toBe(true);
    expect(w.heldUsdMicro()).toBe(0);
    expect(spent()).toBe(work.bookedCents);
    expect(started).toEqual([]);
  });

  it("a task the person redoes is not filled with the cloud's old work, and finished work is not sent out again", async () => {
    const w = app();
    const work = await ended(w);
    await w.tick();
    const t1 = tasks[0] as TaskRow;
    expect(w.waitsHere(t1)).toBe(true);
    w.noteUsed(work, "t1", t1.attempt);
    expect(w.waitsHere(t1)).toBe(false);
    w.redone("t1");
    expect(w.finishedFor(t1)).toBeNull();
  });

  it("with this computer's clock set back meanwhile, the running work is still the project's", async () => {
    const w = app();
    const first = await ended(w);
    await w.tick();
    first.startedAt = new Date(h.clock.now() + 3_600_000).toISOString();
    cloud.options.work = async (t) => {
      await until(() => cloud.sessions[0]?.interrupted === true, "the stop");
      return page(t);
    };
    const second = await start(w);
    expect(w.live("p1")?.id).toBe(second.id);
    expect(w.latest("p1")?.id).toBe(second.id);
    await expect(start(w)).rejects.toThrow("The cloud already works on Tea room.");
    expect((await w.stop("p1"))?.id).toBe(second.id);
  });

  it("a task that adds too much is told so while it can still be put right there", async () => {
    vi.stubEnv("FORERUNNER_MAX_BYTES", "2000");
    const said: string[] = [];
    cloud.options.work = (t) => {
      rmSync(join(t.dir, "big.bin"), { force: true });
      putFiles(t.dir, {
        ...(t.n === 1 ? { "big.bin": randomBytes(9_000).toString("hex") } : {}),
        [`page-${t.n}.md`]: "x\n",
      });
      return "Made it.";
    };
    cloud.options.saveFailed = (out) => void said.push(out);
    const w = app();
    const work = await ended(w);
    vi.unstubAllEnvs();
    await w.tick();
    expect(said).toEqual([expect.stringContaining("too large to hand back")]);
    expect(work.tasks.map((t) => !!t.saved && !t.bad)).toEqual([false, true]);
  });

  it("a repository made inside the project is refused at the save, so its files are not lost", async () => {
    let said = "";
    cloud.options.work = async (t) => {
      putFiles(t.dir, { [`app-${t.n}/index.js`]: "1\n" });
      git(join(t.dir, `app-${t.n}`), "init", "-q");
      git(join(t.dir, `app-${t.n}`), "add", "-A");
      git(join(t.dir, `app-${t.n}`), "commit", "-qm", "own");
      return "Made it.";
    };
    cloud.options.saveFailed = (out) => {
      said ||= out;
    };
    const w = app();
    const work = await ended(w);
    await w.tick();
    expect(said).toContain("repositories of their own");
    expect(work.tasks.some((t) => t.saved)).toBe(false);
  });
});
