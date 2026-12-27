import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { BillingSource, CostLedger } from "@forerunner/billing";
import { removedProjectRefusal } from "@forerunner/commands";
import { type Clock, errorMessage, log, treePathUnder } from "@forerunner/platform";
import { join } from "@forerunner/platform/paths";
import type { StateStore, TaskRow } from "@forerunner/state";
import type { CloudCheckView, CloudWorkView } from "../daemon/api-types.ts";
import { canonicalSpecialistName } from "../registry/specialist-names.ts";
import type { SpecialistSpec } from "../session/executor.ts";
import { reviewWaitsFor } from "../session/review-pending.ts";
import type { SkillEntry } from "../skills/resolve.ts";
import type { CloudApi, CloudEffort } from "./api.ts";
import { type CloudPick, pickCloudTasks } from "./order.ts";
import { cloudEndedUpdate } from "./view.ts";
import { CloudWork, type CloudWorkDeps } from "./work.ts";

/** Cloud work on the app's own stores (ADR 0138). */
export interface CloudWiring {
  dir: string;
  store: StateStore;
  clock: Clock;
  api: CloudApi;
  humanId: string;
  agentId: string;
  ledger: CostLedger;
  /** The person's API key as a billing source; null without one. */
  keySource(): Promise<BillingSource | null>;
  source: CloudWorkDeps["source"];
  specialist(name: string): SpecialistSpec | undefined;
  modelOf(spec: SpecialistSpec): Promise<{ model: string; effort: CloudEffort }>;
  lead: CloudWorkDeps["lead"];
  reviewer: CloudWorkDeps["reviewer"];
  skillsFor(projectId: string, agent: string): Promise<SkillEntry[]>;
  /** Ready tasks another Forerunner's work holds, with its reason. */
  heldByOthers(projectId: string, tasks: readonly TaskRow[]): ReadonlyMap<string, unknown>;
  startHere: CloudWorkDeps["startHere"];
  busyHere: CloudWorkDeps["busyHere"];
  changed: CloudWorkDeps["changed"];
}

/** What the routes and the chat ask of work in the cloud. */
export interface CloudPort {
  view(projectId: string): Promise<CloudWorkView | null>;
  check(projectId: string): Promise<CloudCheckView>;
  /** What stands in the way of a start with this limit, in words; null when nothing does. */
  refusal(projectId: string, limitUsdMicro: number): Promise<string | null>;
  /** The projects it works on now. */
  liveProjects(): string[];
  /** Throws, in words, what stands in the way. */
  start(projectId: string, limitUsdMicro: number): Promise<void>;
  stopAll(): Promise<void>;
  /** False when nothing of the project is in the cloud. */
  stop(projectId: string): Promise<boolean>;
  /** Lets go of work that cannot go on; false when there is none that may be. */
  giveUp(projectId: string): Promise<boolean>;
  /** Looks at all work there now; the app does it by itself every `CLOUD_LOOK_MS`. */
  look(): Promise<void>;
}

/** How often the app looks at running work. */
export const CLOUD_LOOK_MS = 30_000;

/** How long the screens show work that ended. */
export const CLOUD_SHOWN_MS = 86_400_000;

/** A skill larger than this does not go along. */
const SKILL_MAX_BYTES = 20 * 1024 * 1024;

export async function pickNow(
  o: Pick<CloudWiring, "store" | "specialist" | "heldByOthers">,
  projectId: string,
  /** Finished in the cloud already, and only to be added here. */
  waitsHere: (t: TaskRow) => boolean,
): Promise<CloudPick & { waitsOn: Map<string, string[]> }> {
  const ready = await o.store.task.readyTasks(projectId, { limit: 200 });
  const waiting = await o.store.task.waitingTasks(projectId);
  const held = new Map<string, string>();
  for (const id of o.heldByOthers(projectId, ready).keys()) held.set(id, "is worked on elsewhere");
  for (const t of ready) if (waitsHere(t)) held.set(t.id, "is finished and waits to be added here");
  for (const t of ready)
    if (!held.has(t.id) && (await reviewWaitsFor(o.store, t).catch(() => false)))
      held.set(t.id, "only waits for its review here");
  const needsWeb = new Set<string>();
  for (const t of [...ready, ...waiting.map((w) => w.task)]) {
    const spec = o.specialist(agentOf(t));
    if (spec?.registryTools?.some((n) => /^cc:Web(?:Fetch|Search)$/.test(n)))
      needsWeb.add(spec.name);
  }
  const waitsOn = new Map(waiting.map((w) => [w.task.id, w.waitsOn.map((x) => x.id)]));
  return {
    ...pickCloudTasks({
      ready,
      waiting: waiting.map((w) => ({ task: w.task, on: waitsOn.get(w.task.id) ?? null })),
      held,
      needsWeb,
    }),
    waitsOn,
  };
}

const agentOf = (t: TaskRow) => (t.specialist ? canonicalSpecialistName(t.specialist) : "coder");

function skillFiles(s: SkillEntry): { path: string; bytes: Buffer }[] | null {
  if (!s.folder || s.problem) return null;
  const files: { path: string; bytes: Buffer }[] = [];
  let size = 0;
  for (const path of new Set(["SKILL.md", ...s.files])) {
    const abs = treePathUnder(s.folder, path);
    if (!abs) continue;
    const bytes = readFileSync(abs);
    size += bytes.length;
    if (size > SKILL_MAX_BYTES) return null;
    files.push({ path, bytes });
  }
  return files;
}

/** The same amount of the same work has the same id, so a crash never books it twice. */
function uuidOf(key: string): string {
  const h = createHash("sha256").update(key).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export function createCloudWork(o: CloudWiring): CloudWork {
  const { store } = o;
  const logger = log("cloud");
  const work: CloudWork = new CloudWork({
    dir: join(o.dir),
    clock: o.clock,
    api: o.api,
    source: o.source,
    pick: (projectId) => pickNow(o, projectId, (t) => work.waitsHere(t)),
    agentOf: (t) => (o.specialist(agentOf(t)) ? agentOf(t) : "coder"),
    role: async (name) => {
      const spec = o.specialist(name) as SpecialistSpec;
      return {
        prompt: spec.prompt,
        description: spec.description ?? name,
        ...(await o.modelOf(spec)),
      };
    },
    lead: o.lead,
    reviewer: o.reviewer,
    skills: async (projectId, agent) =>
      (await o.skillsFor(projectId, agent)).flatMap((s) => {
        try {
          const files = skillFiles(s);
          return files ? [{ name: s.name, files }] : [];
        } catch (e) {
          logger.warn("a skill cannot be read", { skill: s.name, error: errorMessage(e) });
          return [];
        }
      }),
    book: async (b) => {
      const id = uuidOf(b.key);
      const there = await store.costLedger.get(id);
      if (there) return there.usd_micro;
      const source = await o.keySource();
      if (!source) throw new Error("no API key to book the cloud's cost on");
      await o.ledger.record({
        id,
        source,
        scope: { humanId: o.humanId, agentId: o.agentId, projectId: b.projectId },
        model: b.model,
        specialist: "cloud",
        usage: {
          tokens_in: b.usage?.tokensIn ?? 0,
          tokens_out: b.usage?.tokensOut ?? 0,
          cache_read_tokens: b.usage?.cacheRead ?? 0,
          cache_write_tokens: b.usage?.cacheWrite ?? 0,
        },
        usdMicroActual: b.usdMicro,
      });
      return b.usdMicro;
    },
    task: (id) => store.task.get(id),
    goesOn: async (id) => {
      const project = await store.project.get(id);
      return !!project && !removedProjectRefusal(project);
    },
    startHere: o.startHere,
    busyHere: o.busyHere,
    tell: async (w) => {
      const name = (await store.project.get(w.projectId))?.name ?? "The project";
      await store.message.send({
        from_agent_id: o.agentId,
        to_human_id: o.humanId,
        project_id: w.projectId,
        type: w.state === "failed" || w.end === "broke" ? "warning" : "info",
        body: cloudEndedUpdate(w, name, {
          waiting: (await work.waitingHere(w)).length,
          adding: false,
          comes: true,
          left: await work.leftOutHere(w),
        }),
        requires_ack: false,
        author_agent: o.agentId,
      });
      o.changed(w.projectId);
    },
    changed: o.changed,
  });
  return work;
}
