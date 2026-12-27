import { usdMicro } from "@forerunner/billing";
import { usdWords } from "@forerunner/billing/cents";
import { ForerunnerError } from "@forerunner/platform";
import { z } from "zod";
import { buildCard } from "../change-card.ts";
import type { CloudCommandPort, CommandContext, CommandDef } from "../types.ts";
import { asObject, resolveProject } from "./shared.ts";

/** Work in Anthropic's cloud, asked for in Chat (ADR 0138): always a Yes that names the limit. */
const startParams = z.object({
  project: z.string().optional(),
  limitUsd: z.number().positive().max(10_000).optional(),
});
export type CloudStartParams = z.infer<typeof startParams>;

function port(ctx: CommandContext): CloudCommandPort {
  if (ctx.deviceId || !ctx.ports.cloud)
    throw new ForerunnerError("not_supported", "Work in the cloud is started on your PC.");
  return ctx.ports.cloud;
}

const titles = (t: readonly string[]) => {
  const named = t.slice(0, 5).map((x) => `"${x}"`);
  const more = t.length - named.length;
  return `${named.join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
};

async function wanted(p: CloudStartParams, ctx: CommandContext) {
  const { project, usedActive } = await resolveProject(ctx, p.project);
  const limit = p.limitUsd === undefined ? undefined : usdMicro(p.limitUsd);
  const look = await port(ctx).look(project.id, limit);
  if (look.why)
    throw new ForerunnerError("validation", look.why, { details: { cause: "cloud_start" } });
  return { project, usedActive, look };
}

export const cloudStart: CommandDef<CloudStartParams> = {
  name: "cloud.start",
  description:
    "Send a project to Anthropic's cloud on the person's say-so, so its agents work there while the PC is off. Paid with the person's API key, never the subscription; limitUsd is the most it may cost. Only when the person asks for the cloud; read back for their yes.",
  params: startParams,
  askFromChat: true,
  risk: "medium",
  maxRisk: "medium",
  scope: "session",
  reversible: true,
  undoStrategy: "stop the work in the cloud; what it finished is kept",
  actionClass: "non_routine",
  async plan(p, ctx) {
    const { project, usedActive, look } = await wanted(p, ctx);
    const up = usdWords(look.limitUsdMicro);
    return buildCard({
      command: "cloud.start",
      what: `work on ${project.name} in the cloud`,
      oldValue: "not in the cloud",
      newValue: `up to ${up} on your API key`,
      scope: "session",
      risk: "medium",
      sentence: `Sent ${project.name} to the cloud, up to ${up} on your API key.`,
      reversible: true,
      projectId: project.id,
      projectName: project.name,
      usesActiveProject: usedActive,
      costUsdMicro: look.limitUsdMicro,
      ask: [
        `Send ${project.name} to the cloud, up to ${up} on your API key? Your subscription does not cover it.`,
        `Agents there do ${titles(look.tasks)}; your PC can be off.`,
        ...look.leftOut,
      ].join(" "),
    });
  },
  async run(p, ctx) {
    const { project, look } = await wanted(p, ctx);
    await port(ctx).start(project.id, look.limitUsdMicro);
    return {
      before: { cloud: false },
      after: { cloud: true, project_id: project.id, budget_usd_micro: look.limitUsdMicro },
      sentence: `Sent ${project.name} to the cloud, up to ${usdWords(look.limitUsdMicro)} on your API key. Its page shows how far it is.`,
      projectId: project.id,
    };
  },
  async undo(_p, _before, after, ctx) {
    const id = asObject(after).project_id;
    if (typeof id === "string" && !(await port(ctx).stop(id)))
      throw new ForerunnerError(
        "validation",
        "The cloud has ended already, so there is nothing to stop. What it finished can be taken out task by task, in Tasks.",
      );
  },
};

/** The project named, else the open one if the cloud works on it, else the only one it works on. */
async function toStop(ctx: CommandContext, named: string | undefined) {
  if (!named) {
    const live = await port(ctx).live();
    const one =
      live.find((p) => p.id === ctx.activeProjectId) ?? (live.length === 1 ? live[0] : undefined);
    if (one) return one;
    if (live.length)
      throw new ForerunnerError(
        "validation",
        `The cloud works on ${live.map((p) => p.name).join(" and ")}: say which one to stop.`,
      );
  }
  return (await resolveProject(ctx, named)).project;
}

const stopParams = z.object({ project: z.string().optional() });
export type CloudStopParams = z.infer<typeof stopParams>;

export const cloudStop: CommandDef<CloudStopParams> = {
  name: "cloud.stop",
  description:
    "Stop a project's work in Anthropic's cloud. What was finished there is kept and added to the project.",
  params: stopParams,
  risk: "low",
  scope: "session",
  reversible: false,
  undoStrategy: "start in the cloud again",
  actionClass: "routine_reversible",
  async plan(p, ctx) {
    const project = await toStop(ctx, p.project);
    return buildCard({
      command: "cloud.stop",
      what: `the work on ${project.name} in the cloud`,
      oldValue: "running",
      newValue: "stopped",
      scope: "session",
      risk: "low",
      sentence: `Stopping the work on ${project.name} in the cloud.`,
      reversible: false,
      projectId: project.id,
      projectName: project.name,
      ask: `Stop the work on ${project.name} in the cloud?`,
    });
  },
  async run(p, ctx) {
    const project = await toStop(ctx, p.project);
    const stopped = await port(ctx).stop(project.id);
    return {
      before: { cloud: stopped },
      after: { cloud: false },
      sentence: stopped
        ? `Stopping the work on ${project.name} in the cloud. What is finished is kept.`
        : `The cloud does not work on ${project.name}, so nothing was stopped.`,
      projectId: project.id,
    };
  },
};
