import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import {
  CloudCopy,
  type CloudCopyMade,
  type CloudCopySource,
  type CloudFileChange,
} from "@forerunner/capabilities";
import { type Clock, errorMessage, ForerunnerError, log } from "@forerunner/platform";
import { join } from "@forerunner/platform/paths";
import type { ProjectRow, TaskRow } from "@forerunner/state";
import { isKeyFile } from "../loop/folder-read.ts";
import {
  type CloudApi,
  type CloudEffort,
  type CloudSessionState,
  isGone,
  keyRefused,
  wasCloudsFault,
  wasRefused,
} from "./api.ts";
import {
  BEGIN_SCRIPT,
  CLOUD_FILES,
  type CloudLeftOut,
  type CloudPick,
  firstMessage,
  leadSpec,
  reviewerSpec,
  SAVE_SCRIPT,
  savedName,
  taskPrint,
  tasksFile,
  workerSpec,
} from "./order.ts";
import { canGiveUp, isLive } from "./view.ts";

/**
 * Work in the cloud (ADR 0138): sends a project's copy and its tasks out, watches the session,
 * fetches what it finished and hands that to a session on this computer. Each piece of work has a
 * folder of its own (`<dir>/<id>/`) with its record, so everything goes on after a restart.
 */

const CENT = 10_000;
/** How long a session that may have been made without our hearing of it is looked for. */
const LOOK_FOR_MS = 2 * 60_000;
/** The newest saved files can be listed a moment after the session went idle. */
const LIST_LAG_MS = 4_000;
const KEEP_DAYS = 30;
const MAX_BUNDLE_BYTES = 200 * 1024 * 1024;
const MAX_REPORT_BYTES = 100_000;
/** The clock here may be wrong: a session is looked for by its mark, a day further back. */
const LOOK_BACK_MS = 86_400_000;
const OTHER_KEY =
  "Anthropic does not know this work under the API key in Settings now: put the earlier key back.";

export type CloudWorkState =
  /** The copy is made and sent. */
  | "sending"
  | "working"
  /** It ended; what it finished is fetched. */
  | "fetching"
  /** Everything is here: the finished tasks are added by a session on this computer. */
  | "here"
  /** Nothing was sent. */
  | "failed";
export type CloudWorkEnd = "finished" | "stopped" | "limit" | "broke";

export interface CloudWorkTask {
  id: string;
  title: string;
  /** What the cloud worked from (`taskPrint`). */
  print: string;
  /** Saved by the cloud as its n-th; `report` in its words. */
  saved?: { n: number; report: string };
  /** Why the saved work cannot be used. */
  bad?: string;
  /** The task's attempt its work was put into the project for. */
  usedFor?: number;
  /** Why its work was left out, for the person (`usedFor` -1). */
  leftWhy?: string;
}

export interface CloudWorkRecord {
  id: string;
  projectId: string;
  state: CloudWorkState;
  startedAt: string;
  endedAt: string | null;
  end: CloudWorkEnd | null;
  limitCents: number;
  costCents: number;
  bookedCents: number;
  model: string;
  tasks: CloudWorkTask[];
  leftOut: CloudLeftOut[];
  /** What stayed here, and what could not go along. */
  notes: string[];
  sessionId: string | null;
  /** When the session was asked for: from then on one may exist. */
  askedAt: string | null;
  uploads: string[];
  stopAsked: boolean;
  /** The lead's last words. */
  lastMessage: string | null;
  /** Why nothing was sent, or what stands in the way now. */
  problem: string | null;
  /** The session here that adds the finished work was asked for. */
  handedOver: boolean;
  /** Everything at Anthropic is deleted. */
  cleaned: boolean;
  /** Tells the key it was sent with from another one (`CloudApi.keyPrint`). */
  keyPrint?: string | null;
  /** The key is missing, refused or another account's: only the person can change that. */
  keyTrouble?: boolean;
  /** `problem` is a fault on the way, gone once the next step works. */
  passing?: boolean;
  /** The person let it go: what it cost beyond `bookedCents` is not known. */
  gaveUp?: boolean;
}

export interface CloudRoleSource {
  prompt: string;
  description: string;
  model: string;
  effort: CloudEffort;
}

export interface CloudWorkDeps {
  /** Forerunner's own folder for the cloud's work. */
  dir: string;
  clock: Clock;
  api: CloudApi;
  /** The project's files as they are now. */
  source(project: ProjectRow): Promise<CloudCopySource>;
  pick(projectId: string): Promise<CloudPick & { waitsOn: Map<string, string[]> }>;
  /** The specialist's name for a task, and its role. */
  agentOf(task: TaskRow): string;
  role(name: string): Promise<CloudRoleSource>;
  /** The lead's and the reviewer's model. */
  lead(): Promise<{ model: string; effort: CloudEffort }>;
  reviewer(): Promise<{ model: string; effort: CloudEffort }>;
  skills(
    projectId: string,
    agent: string,
  ): Promise<{ name: string; files: { path: string; bytes: Buffer }[] }[]>;
  /**
   * Writes what it cost since the last time into the ledger, once for one `key`; answers the
   * amount that stands there under it.
   */
  book(entry: {
    key: string;
    projectId: string;
    usdMicro: number;
    model: string;
    usage: Pick<CloudSessionState, "tokensIn" | "tokensOut" | "cacheRead" | "cacheWrite"> | null;
  }): Promise<number>;
  task(id: string): Promise<TaskRow | undefined>;
  /** False once the project is removed: its work in the cloud then stops. */
  goesOn(projectId: string): Promise<boolean>;
  /** Asks for a session on this computer that takes exactly these tasks. */
  startHere(projectId: string, taskIds: string[]): Promise<void>;
  busyHere(projectId: string): boolean;
  /** The work ended: tell the person. */
  tell(work: CloudWorkRecord): Promise<void>;
  changed(projectId: string): void;
  wait?(ms: number): Promise<void>;
}

const hash = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** The file as a whole or as it was, whenever the app ends. */
function writeWhole(file: string, text: string): void {
  writeFileSync(`${file}.tmp`, text);
  renameSync(`${file}.tmp`, file);
}

/** What went wrong, for the person. */
function problemOf(e: unknown): string {
  if (e instanceof ForerunnerError) return e.message;
  if ((e as { code?: unknown } | null)?.code === "ENOSPC") return "This PC's disk is full.";
  if (!wasCloudsFault(e)) return "Something went wrong on this PC with the project's files.";
  if (!wasRefused(e)) return "Anthropic's cloud cannot be reached now.";
  const said = /"message":\s*"([^"]{3,200})"/.exec(errorMessage(e))?.[1] ?? errorMessage(e);
  return `Anthropic refused it: ${said.slice(0, 200)}`;
}

export class CloudWork {
  private readonly works = new Map<string, CloudWorkRecord>();
  private readonly busy = new Map<string, Promise<void>>();
  private readonly logger = log("cloud");
  private closed = false;

  constructor(private readonly deps: CloudWorkDeps) {
    mkdirSync(deps.dir, { recursive: true });
    const old = deps.clock.now() - KEEP_DAYS * 86_400_000;
    for (const id of readdirSync(deps.dir)) {
      const file = join(deps.dir, id, "work.json");
      if (!existsSync(file)) continue;
      try {
        const w = JSON.parse(readFileSync(file, "utf8")) as CloudWorkRecord;
        if (!isLive(w) && w.cleaned && Date.parse(w.endedAt ?? w.startedAt) < old)
          rmSync(join(deps.dir, id), { recursive: true, force: true });
        else this.works.set(w.id, w);
      } catch (e) {
        this.logger.warn("a cloud work's record cannot be read", { id, error: errorMessage(e) });
      }
    }
  }

  // --- what the rest of the app asks ----------------------------------------------------------

  /** The project's running piece of work, else its newest. */
  latest(projectId: string): CloudWorkRecord | null {
    return (
      this.live(projectId) ??
      [...this.works.values()]
        .filter((w) => w.projectId === projectId)
        .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0] ??
      null
    );
  }

  /** The piece of work the cloud has of this project now: no session starts here meanwhile. */
  live(projectId: string): CloudWorkRecord | null {
    for (const w of this.works.values()) if (w.projectId === projectId && isLive(w)) return w;
    return null;
  }

  /**
   * What the running work may still cost, and what given-up work of this month may have cost:
   * held back from the month's and the project's limits.
   */
  heldUsdMicro(projectId?: string): number {
    let cents = 0;
    const month = this.deps.clock.nowIso().slice(0, 7);
    for (const w of this.works.values())
      if (
        (isLive(w) || (w.gaveUp && w.endedAt?.startsWith(month))) &&
        (!projectId || w.projectId === projectId)
      )
        cents += Math.max(0, w.limitCents - w.bookedCents);
    return cents * CENT;
  }

  /** The cloud's finished work for this task as it reads now, unless this attempt had it. */
  finishedFor(task: TaskRow): { work: CloudWorkRecord; task: CloudWorkTask } | null {
    for (const w of [...this.works.values()].reverse()) {
      if (isLive(w)) continue;
      const t = w.tasks.find((x) => x.id === task.id);
      if (!t?.saved || t.bad || t.print !== taskPrint(task)) continue;
      if (t.usedFor === undefined || t.usedFor === task.attempt) return { work: w, task: t };
    }
    return null;
  }

  /** Whether its finished work is here and in no session yet: it is not sent out again. */
  waitsHere(task: TaskRow): boolean {
    const found = this.finishedFor(task);
    return !!found && found.task.usedFor === undefined;
  }

  /** The person redoes the task: what the cloud made of it is not put in again. */
  redone(taskId: string): void {
    for (const w of this.works.values())
      if (w.tasks.some((t) => t.id === taskId && t.saved))
        this.noteUsed(w, taskId, -1, "You had it done again here.");
  }

  /** Its finished tasks that no session here has taken up yet. */
  async waitingHere(w: CloudWorkRecord): Promise<TaskRow[]> {
    const out: TaskRow[] = [];
    for (const t of w.tasks) {
      if (!t.saved || t.bad || t.usedFor !== undefined) continue;
      const row = await this.deps.task(t.id);
      if (row && ["draft", "ready"].includes(row.status) && t.print === taskPrint(row))
        out.push(row);
    }
    return out;
  }

  /** Its finished work that does not come into the project, and why, by task id. */
  async leftOutHere(w: CloudWorkRecord): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    if (isLive(w)) return out;
    for (const t of w.tasks) {
      if (!t.saved || t.bad) continue;
      if (t.usedFor === -1) out.set(t.id, t.leftWhy ?? "It is done again here.");
      if (t.usedFor !== undefined) continue;
      const row = await this.deps.task(t.id);
      if (!row || row.status === "cancelled")
        out.set(t.id, "You cancelled it, so it is not added.");
      else if (["draft", "ready"].includes(row.status) && t.print !== taskPrint(row))
        out.set(t.id, "You changed this task meanwhile, so it is not added: it is done here.");
    }
    return out;
  }

  liveProjects(): string[] {
    return [...new Set([...this.works.values()].filter(isLive).map((w) => w.projectId))];
  }

  /** Whether a finished task is still on its way into the project: to be put in, or in work here. */
  async stillComing(w: CloudWorkRecord): Promise<boolean> {
    if ((await this.waitingHere(w)).length) return true;
    for (const t of w.tasks) {
      if (!t.saved || t.bad) continue;
      const status = (await this.deps.task(t.id))?.status;
      if (status === "claimed" || status === "in_progress") return true;
    }
    return false;
  }

  private copyOf(w: Pick<CloudWorkRecord, "id">): CloudCopy {
    return new CloudCopy(join(this.deps.dir, w.id), isKeyFile);
  }

  /** What the cloud changed for this task. */
  changesOf(w: CloudWorkRecord, t: CloudWorkTask): Promise<CloudFileChange[]> {
    return this.copyOf(w).changesOf(t.saved?.n ?? 0);
  }

  /** Makes the cloud's change in `dir`; the paths that do not go together otherwise. */
  putInto(dir: string, w: CloudWorkRecord, changes: readonly CloudFileChange[]) {
    return this.copyOf(w).put(dir, changes);
  }

  noteUsed(w: CloudWorkRecord, taskId: string, attempt: number, leftWhy?: string): void {
    const t = w.tasks.find((x) => x.id === taskId);
    if (!t) return;
    t.usedFor = attempt;
    if (leftWhy) t.leftWhy = leftWhy;
    this.save(w);
  }

  // --- start and stop --------------------------------------------------------------------------

  /** Begins to send the project; the answer comes at once, the sending goes on behind it. */
  async start(o: { project: ProjectRow; limitUsdMicro: number }): Promise<CloudWorkRecord> {
    const { project } = o;
    const refuse = (why: string) => {
      throw new ForerunnerError("validation", why, { details: { cause: "cloud_start" } });
    };
    const free = () => {
      if (this.live(project.id)) refuse(`The cloud already works on ${project.name}.`);
      if (this.deps.busyHere(project.id))
        refuse(`A session works on ${project.name} on this PC now: let it end, or stop it first.`);
    };
    free();
    const limitCents = Math.floor(o.limitUsdMicro / CENT);
    if (limitCents < 1) refuse("Set a limit of at least $0.01.");
    const pick = await this.deps.pick(project.id);
    if (!pick.tasks.length) refuse("There is no task now that the cloud can do.");
    const lead = await this.deps.lead();
    // Asked again after the reads above, with nothing awaited from here on: two presses at once start one.
    free();
    const w: CloudWorkRecord = {
      id: randomUUID(),
      projectId: project.id,
      state: "sending",
      startedAt: this.deps.clock.nowIso(),
      endedAt: null,
      end: null,
      limitCents,
      costCents: 0,
      bookedCents: 0,
      model: lead.model,
      tasks: pick.tasks.map((t) => ({ id: t.id, title: t.title, print: taskPrint(t) })),
      leftOut: pick.leftOut,
      notes: [],
      sessionId: null,
      askedAt: null,
      uploads: [],
      stopAsked: false,
      lastMessage: null,
      problem: null,
      handedOver: false,
      cleaned: false,
    };
    this.save(w);
    this.works.set(w.id, w);
    this.deps.changed(w.projectId);
    void this.alone(w, () => this.send(w, project, pick));
    return w;
  }

  /** Stops the work: what it saved until now is still fetched and added. */
  async stop(projectId: string): Promise<CloudWorkRecord | null> {
    const w = this.live(projectId);
    if (w) this.stopOne(w);
    return w;
  }

  private stopOne(w: CloudWorkRecord): void {
    if (!w.stopAsked) {
      w.stopAsked = true;
      this.save(w);
    }
    // Not waited for: Anthropic may take its time, and every round asks again.
    void this.alone(w, () => this.round(w));
  }

  /**
   * Lets go of work that cannot go on without the person's earlier key, or cannot be fetched:
   * nothing of it comes in. Its session is stopped and its cost booked if the key comes back.
   */
  async giveUp(projectId: string): Promise<CloudWorkRecord | null> {
    const w = this.live(projectId);
    if (!w || !canGiveUp(w)) return null;
    w.gaveUp = true;
    w.handedOver = true;
    w.end = "broke";
    w.endedAt ??= this.deps.clock.nowIso();
    w.problem = null;
    for (const t of w.tasks) delete t.saved;
    w.state = "here";
    this.save(w);
    return w;
  }

  /** Stop all: every piece of work. */
  async stopAll(): Promise<void> {
    for (const w of this.works.values()) if (isLive(w)) this.stopOne(w);
  }

  /** One look at every piece of work: at the start, every half minute, and after a stop. */
  async tick(): Promise<void> {
    if (this.closed) return;
    await Promise.all([...this.works.values()].map((w) => this.alone(w, () => this.round(w))));
  }

  /** Lets a step that is nearly done end; a long upload is given up and said at the next start. */
  async close(): Promise<void> {
    this.closed = true;
    const wait = new Promise<void>((r) => setTimeout(r, 3_000).unref());
    await Promise.race([Promise.all(this.busy.values()), wait]);
  }

  /** One step of a piece of work at a time; the next waits for the one before it. */
  private alone(w: CloudWorkRecord, step: () => Promise<void>): Promise<void> {
    const next = (this.busy.get(w.id) ?? Promise.resolve()).then(async () => {
      if (this.closed) return;
      try {
        await step();
        w.keyTrouble = false;
      } catch (e) {
        this.logger.warn("cloud work", { id: w.id, state: w.state, error: errorMessage(e) });
        w.keyTrouble = isKeyTrouble(e);
        try {
          // Once its work is taken up here, what is left to delete there is no news to the person.
          if (!w.handedOver && w.state !== "failed") {
            w.passing = true;
            this.setProblem(w, problemOf(e));
          }
        } catch (again) {
          // A full disk, a locked file: the next round tries once more, and nothing stops here.
          this.logger.warn("cloud work is not noted", { id: w.id, error: errorMessage(again) });
        }
      }
    });
    this.busy.set(w.id, next);
    return next;
  }

  /** Whether the key in use now is not the one the work was sent with. */
  private async otherKey(w: CloudWorkRecord): Promise<boolean> {
    return !!w.keyPrint && (await this.deps.api.keyPrint(w.id)) !== w.keyPrint;
  }

  private setProblem(w: CloudWorkRecord, problem: string | null): void {
    if (w.problem === problem) return;
    w.problem = problem;
    this.save(w);
  }

  private save(w: CloudWorkRecord): void {
    const dir = join(this.deps.dir, w.id);
    mkdirSync(dir, { recursive: true });
    writeWhole(join(dir, "work.json"), `${JSON.stringify(w, null, 1)}\n`);
    this.deps.changed(w.projectId);
  }

  // --- out -------------------------------------------------------------------------------------

  private async send(
    w: CloudWorkRecord,
    project: ProjectRow,
    pick: CloudPick & { waitsOn: Map<string, string[]> },
  ): Promise<void> {
    try {
      const made = await this.copyOf(w).make(await this.deps.source(project));
      w.notes.push(...stayedNotes(made));
      const { api } = this.deps;
      const file = async (path: string, bytes: Buffer) => {
        const id = await api.upload(path.split("/").at(-1) as string, bytes);
        w.uploads.push(id);
        this.save(w);
        return { id, path };
      };
      const files = [
        await file(CLOUD_FILES.bundle, readFileSync(made.bundle)),
        await file(CLOUD_FILES.begin, Buffer.from(BEGIN_SCRIPT)),
        await file(CLOUD_FILES.save, Buffer.from(SAVE_SCRIPT)),
        await file(
          CLOUD_FILES.tasks,
          Buffer.from(tasksFile(project.name, pick.tasks, pick.waitsOn, this.deps.agentOf)),
        ),
      ];
      rmSync(made.bundle, { force: true });
      await this.ask(w, project, pick.tasks, files);
    } catch (e) {
      // Once asked for, a session may exist whatever the answer was: the rounds look for it.
      if (w.askedAt && !wasRefused(e)) throw e;
      await this.nothingSent(w, problemOf(e));
    }
  }

  private async ask(
    w: CloudWorkRecord,
    project: ProjectRow,
    tasks: readonly TaskRow[],
    files: { id: string; path: string }[],
  ): Promise<void> {
    for (let again = false; ; again = true) {
      const made = new Made(join(this.deps.dir, "made.json"), again);
      try {
        const { agent, environmentId } = await this.agents(w, project, tasks, made);
        if (w.stopAsked) return await this.nothingSent(w, null);
        if (this.closed) return;
        w.askedAt = this.deps.clock.nowIso();
        w.keyPrint = await this.deps.api.keyPrint(w.id);
        this.save(w);
        w.sessionId = await this.deps.api.start({
          agent,
          environmentId,
          title: `Forerunner: ${project.name}`,
          limitCents: w.limitCents,
          files,
          message: firstMessage(tasks.length),
          mark: w.id,
        });
        w.state = "working";
        w.problem = null;
        this.save(w);
        return;
      } catch (e) {
        // An agent of an earlier start may be gone there, or be another account's.
        if (again || !made.usedOld || !wasRefused(e)) throw e;
        w.askedAt = null;
      }
    }
  }

  /** The agents, their skills and their place, made once each and used again. */
  private async agents(
    w: CloudWorkRecord,
    project: ProjectRow,
    tasks: readonly TaskRow[],
    made: Made,
  ) {
    const { api } = this.deps;
    const environmentId = await made.once(["environment", 1], () => api.environment("forerunner"));
    const agent = async (spec: Parameters<CloudApi["agent"]>[0]) =>
      JSON.parse(
        await made.once(["agent", spec], async () => JSON.stringify(await api.agent(spec))),
      ) as { id: string; version: number };
    const helpers: { id: string; version: number }[] = [];
    for (const name of new Set(tasks.map(this.deps.agentOf))) {
      const skillIds: string[] = [];
      for (const s of await this.deps.skills(project.id, name)) {
        const print = s.files.map((f) => [f.path, hash(f.bytes.toString("base64"))]);
        try {
          skillIds.push(
            await made.once(["skill", s.name, print], () => api.skill(s.name, s.files)),
          );
        } catch (e) {
          if (!wasRefused(e)) throw e;
          const line = `The skill ${s.name} did not go along: Anthropic did not take it.`;
          if (!w.notes.includes(line)) w.notes.push(line);
        }
      }
      helpers.push(await agent(workerSpec({ name, skillIds, ...(await this.deps.role(name)) })));
    }
    helpers.push(await agent(reviewerSpec(await this.deps.reviewer())));
    return {
      environmentId,
      agent: await agent({ ...leadSpec(await this.deps.lead()), helpers }),
    };
  }

  private async nothingSent(w: CloudWorkRecord, problem: string | null): Promise<void> {
    w.state = "failed";
    w.end = w.stopAsked ? "stopped" : "broke";
    w.endedAt = this.deps.clock.nowIso();
    w.problem = problem;
    this.save(w);
    if (!w.stopAsked) await this.deps.tell(w).catch(() => undefined);
    await this.clean(w);
  }

  // --- while it works --------------------------------------------------------------------------

  private async round(w: CloudWorkRecord): Promise<void> {
    if (isLive(w) && !w.stopAsked && !(await this.deps.goesOn(w.projectId))) {
      w.stopAsked = true;
      this.save(w);
    }
    if (w.state === "sending") {
      // `send` ended or died: only a session that was asked for can exist.
      const asked = w.askedAt ? Date.parse(w.askedAt) : null;
      if (asked === null)
        return this.nothingSent(w, "Forerunner was closed before the project was sent.");
      const found = await this.deps.api.find(w.id, new Date(asked - LOOK_BACK_MS).toISOString());
      if (!found) {
        if (await this.otherKey(w)) throw new ForerunnerError("provider_auth", OTHER_KEY);
        if (this.deps.clock.now() - asked < LOOK_FOR_MS) return;
        return this.nothingSent(w, "Anthropic's cloud did not take the work.");
      }
      w.sessionId = found;
      w.state = "working";
      w.problem = null;
      this.save(w);
    }
    if (w.state === "working") await this.look(w);
    if (w.state === "fetching") await this.fetch(w);
    if (w.state === "here" && !w.handedOver) await this.handOver(w);
    if (!isLive(w)) await this.clean(w);
  }

  private async look(w: CloudWorkRecord): Promise<void> {
    const { api } = this.deps;
    const id = w.sessionId as string;
    let s: CloudSessionState;
    try {
      s = await api.state(id);
    } catch (e) {
      if (!isGone(e)) throw e;
      if (await this.otherKey(w)) throw new ForerunnerError("provider_auth", OTHER_KEY);
      return this.ended(
        w,
        "broke",
        "The work is not at Anthropic any more: it was deleted there. What it cost since the last look is not known.",
      );
    }
    this.setProblem(w, null);
    if (s.state === "working") {
      await this.bookCost(w, s, false);
      if (w.stopAsked) await api.interrupt(id);
      const saved = new Set<number>();
      for (const f of await api.outputs(id)) {
        const n = savedName(f.name);
        if (n?.kind === "done") saved.add(n.task);
      }
      let news = false;
      for (const t of w.tasks) {
        const i = w.tasks.indexOf(t) + 1;
        if (saved.has(i) && !t.saved) {
          // Its report and its place in line come with the work itself.
          t.saved = { n: 0, report: "" };
          news = true;
        }
      }
      if (news) this.save(w);
      return;
    }
    w.lastMessage = s.lastMessage;
    const done = s.state === "idle" && s.stopReason === "end_turn";
    await this.ended(
      w,
      w.stopAsked
        ? "stopped"
        : done
          ? "finished"
          : s.stopReason === "budget_reached"
            ? "limit"
            : "broke",
      w.stopAsked || done || s.stopReason === "budget_reached"
        ? null
        : "Anthropic's service ended the work early. What is not done can be started again.",
    );
  }

  private async ended(w: CloudWorkRecord, end: CloudWorkEnd, problem: string | null) {
    w.end = end;
    w.endedAt = this.deps.clock.nowIso();
    w.problem = problem;
    w.state = "fetching";
    this.save(w);
  }

  /** `last`: the tokens go with it, once; before that they are not all counted. */
  private async bookCost(w: CloudWorkRecord, s: CloudSessionState, last: boolean): Promise<void> {
    for (let first = last; first || s.costCents > w.bookedCents; first = false) {
      const booked = await this.deps.book({
        key: hash([w.id, w.bookedCents, first]),
        projectId: w.projectId,
        usdMicro: Math.max(0, s.costCents - w.bookedCents) * CENT,
        model: w.model,
        usage: first ? s : null,
      });
      w.bookedCents += Math.round(booked / CENT);
      w.costCents = Math.max(s.costCents, w.bookedCents);
      this.save(w);
    }
  }

  // --- back ------------------------------------------------------------------------------------

  private async fetch(w: CloudWorkRecord): Promise<void> {
    const { api } = this.deps;
    await (this.deps.wait ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms))))(LIST_LAG_MS);
    // Read again: requests that were on their way when it ended cost something too.
    const s = await api.state(w.sessionId as string).catch(async (e: unknown) => {
      if (!isGone(e)) throw e;
      if (await this.otherKey(w)) throw new ForerunnerError("provider_auth", OTHER_KEY);
      return null;
    });
    if (s) await this.bookCost(w, s, true);
    const outputs = s ? await api.outputs(w.sessionId as string) : [];
    const parts = new Map<
      number,
      { task: number; files: Map<string, { id: string; bytes: number }> }
    >();
    for (const f of outputs) {
      const name = savedName(f.name);
      if (!name) continue;
      const part = parts.get(name.n) ?? { task: name.task, files: new Map() };
      if (part.task === name.task) part.files.set(name.kind, f);
      parts.set(name.n, part);
    }
    for (const t of w.tasks) {
      delete t.saved;
      delete t.bad;
    }
    const copy = this.copyOf(w);
    for (const [n, p] of [...parts].sort((a, b) => a[0] - b[0])) {
      const t = w.tasks[p.task - 1];
      const [done, bundle, md] = ["done", "bundle", "md"].map((k) => p.files.get(k));
      if (!t || t.saved || !done || !bundle) continue;
      const file = join(this.deps.dir, w.id, "task.bundle");
      t.saved = { n, report: "" };
      try {
        const sha = (await api.download(done.id, 1000)).toString("utf8").trim();
        if (md && md.bytes <= MAX_REPORT_BYTES)
          t.saved.report = (await api.download(md.id, MAX_REPORT_BYTES)).toString("utf8").trim();
        if (bundle.bytes > MAX_BUNDLE_BYTES)
          throw new ForerunnerError("validation", "its files are too large");
        writeFileSync(file, await api.download(bundle.id, MAX_BUNDLE_BYTES));
        await copy.take(n, file, sha);
        await copy.changesOf(n);
      } catch (e) {
        // A fault here (a full disk, a lost line) says nothing of the work: it stays there and is
        // fetched again. What the cloud handed back wrong is refused, never half used.
        const wrong = isGone(e) || (e instanceof ForerunnerError && e.code === "validation");
        if (!wrong) throw e;
        this.logger.warn("a task's work from the cloud is not used", {
          id: w.id,
          task: t.id,
          error: errorMessage(e),
        });
        t.bad = e instanceof ForerunnerError ? e.message : "it is not there any more";
      } finally {
        rmSync(file, { force: true });
      }
    }
    if (w.passing) {
      w.problem = null;
      w.passing = false;
    }
    w.state = "here";
    this.save(w);
    await this.deps
      .tell(w)
      .catch((e: unknown) =>
        this.logger.warn("the end of the cloud's work was not told", { error: errorMessage(e) }),
      );
  }

  private async handOver(w: CloudWorkRecord): Promise<void> {
    const rows = await this.waitingHere(w);
    if (rows.length)
      await this.deps.startHere(
        w.projectId,
        rows.map((t) => t.id),
      );
    w.handedOver = true;
    this.save(w);
  }

  /** Nothing of the project stays at Anthropic once its work is here. */
  private async clean(w: CloudWorkRecord): Promise<void> {
    if (w.cleaned) return;
    const { api } = this.deps;
    if (w.gaveUp && !w.sessionId && w.askedAt)
      w.sessionId = await api.find(
        w.id,
        new Date(Date.parse(w.askedAt) - LOOK_BACK_MS).toISOString(),
      );
    if (w.sessionId && w.gaveUp) {
      const s = await api.state(w.sessionId).catch((e: unknown) => {
        if (isGone(e)) return null;
        throw e;
      });
      if (s?.state === "working") return api.interrupt(w.sessionId);
      if (s) {
        await this.bookCost(w, s, true);
        w.gaveUp = false;
        this.save(w);
      }
    }
    // Under another account's key nothing is found there: it is tried again until the record goes.
    const old = this.deps.clock.now() - Date.parse(w.endedAt ?? w.startedAt);
    if (w.sessionId && !(await api.remove(w.sessionId)) && old < KEEP_DAYS * 86_400_000)
      if (await this.otherKey(w)) return;
    while (w.uploads.length) {
      await api.removeFile(w.uploads[0] as string);
      w.uploads.shift();
      this.save(w);
    }
    w.cleaned = true;
    this.save(w);
  }
}

const isKeyTrouble = (e: unknown) =>
  (e instanceof ForerunnerError && e.code === "provider_auth") || keyRefused(e);

function stayedNotes(made: CloudCopyMade): string[] {
  const n = made.keptBack.length;
  if (!n) return [];
  const named = made.keptBack.slice(0, 3).join(", ");
  return [
    `${named}${n > 3 ? ` and ${plural(n - 3, "more file")}` : ""} stayed here: the name says it holds a key.`,
  ];
}

/** What was made at Anthropic once and is used again: agents, skills, their place. */
class Made {
  usedOld = false;
  private readonly ids: Record<string, string>;

  constructor(
    private readonly file: string,
    afresh: boolean,
  ) {
    let ids: Record<string, string> = {};
    try {
      if (!afresh) ids = JSON.parse(readFileSync(file, "utf8"));
    } catch {
      // None yet, or unreadable: made again.
    }
    this.ids = ids;
  }

  async once(what: unknown, make: () => Promise<string>): Promise<string> {
    const key = hash(what);
    const old = this.ids[key];
    if (old) {
      this.usedOld = true;
      return old;
    }
    const id = await make();
    this.ids[key] = id;
    writeWhole(this.file, `${JSON.stringify(this.ids, null, 1)}\n`);
    return id;
  }
}
