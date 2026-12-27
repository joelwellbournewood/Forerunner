import type { CloudCheckView, CloudWorkView } from "../daemon/api-types.ts";
import type { CloudPick } from "./order.ts";
import type { CloudWorkRecord } from "./work.ts";

/**
 * Whether only the person can help it on: by the earlier key, or by letting it go. Without this
 * its project would be held for good.
 */
export function canGiveUp(w: CloudWorkRecord): boolean {
  if (!isLive(w) || !w.problem) return false;
  return w.state === "fetching" || (w.stopAsked && !!w.keyTrouble);
}

export const isLive = (w: Pick<CloudWorkRecord, "state">) =>
  w.state === "sending" || w.state === "working" || w.state === "fetching";

/** What the screens and the chat say of work in the cloud (ADR 0138), one wording for all. */

/** Beside the choice, and wherever a Yes for the cloud is asked. */
export const CLOUD_PAYS_LINE =
  "In the cloud uses your API key and costs extra: your subscription does not cover it. Your PC can be off.";
export const CLOUD_NEEDS_KEY = "Needs an API key";
export const CLOUD_NEEDS_KEY_LINE =
  "Work in the cloud needs an Anthropic API key: your subscription does not cover it.";

const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;
const tasks = (n: number) => `${n} task${n === 1 ? "" : "s"}`;
const quoted = (t: readonly { title: string }[]) => {
  const named = t.slice(0, 3).map((x) => `"${x.title}"`);
  const more = t.length - named.length;
  if (more > 0) return `${named.join(", ")} and ${more} more`;
  return named.length > 1
    ? `${named.slice(0, -1).join(", ")} and ${named.at(-1)}`
    : (named[0] ?? "");
};

/** The tasks left out, one line for each reason. */
export function leftOutLines(leftOut: CloudPick["leftOut"]): string[] {
  const by = new Map<string, { title: string }[]>();
  for (const l of leftOut) by.set(l.why, [...(by.get(l.why) ?? []), l]);
  return [...by].map(([why, of]) =>
    of.length === 1
      ? `${quoted(of)} stays here: it ${why}.`
      : `${quoted(of)} stay here: each ${why}.`,
  );
}

/** What of the finished tasks is still to be added here, and whether a session does it now. */
export interface CloudHereNow {
  waiting: number;
  adding: boolean;
}

/** What its tasks' rows say meanwhile, by id: "Ready" invited a Start that is refused. */
export function cloudTaskLabels(work: CloudWorkView | null): Map<string, string> {
  if (!work?.live) return new Map();
  const first = work.tasks.find((t) => !t.done);
  return new Map(
    work.tasks.map((t) => [
      t.taskId,
      t.done
        ? "Done in the cloud, not added here yet"
        : t === first && work.state === "working"
          ? "In the cloud now"
          : "Waits for its turn in the cloud",
    ]),
  );
}

/** The one sentence for the state it is in. */
export function cloudSentence(w: CloudWorkRecord, here: CloudHereNow): string {
  const saved = w.tasks.filter((t) => t.saved);
  const used = saved.filter((t) => !t.bad);
  const of = `${saved.length} of ${tasks(w.tasks.length)}`;
  if (w.state === "sending") return w.stopAsked ? "Stopping." : "Sending the project to the cloud.";
  if (w.state === "working") {
    if (w.stopAsked) return "Stopping in the cloud: what is finished is kept.";
    const next = w.tasks.find((t) => !t.saved);
    return `Working in the cloud${next ? ` on "${next.title}"` : ""}: ${of} done.`;
  }
  if (w.state === "fetching") return "The cloud has ended. Your PC fetches its work now."; // How much is known once it is here.
  if (w.state === "failed")
    return w.stopAsked ? "Stopped before the cloud began." : "The cloud did not start.";
  if (w.gaveUp !== undefined)
    return w.gaveUp
      ? `You gave up this work in the cloud. It may have cost up to ${usd(w.limitCents)}: the amount below is what was known.`
      : "You gave up this work in the cloud. It is stopped there.";
  const how =
    w.end === "limit"
      ? `reached its limit of ${usd(w.limitCents)} with ${of} done`
      : w.end === "stopped"
        ? `was stopped with ${of} done`
        : w.end === "broke"
          ? `ended early with ${of} done`
          : `finished ${of}`;
  if (!used.length) return `The cloud ${how}.`;
  if (here.adding) return `The cloud ${how}. Your PC checks and adds them now.`;
  if (here.waiting)
    return `The cloud ${how}. ${here.waiting === 1 ? "One is" : `${here.waiting} are`} added at the next start on this PC.`;
  return `The cloud ${how}.`;
}

function shortSentence(w: CloudWorkRecord): string {
  if (w.stopAsked && isLive(w)) return "Stopping in the cloud";
  if (w.state === "sending") return "Sending to the cloud";
  const done = `${w.tasks.filter((t) => t.saved).length} of ${tasks(w.tasks.length)} done`;
  return w.state === "fetching" ? "Fetching the work from the cloud" : `In the cloud: ${done}`;
}

export function cloudWorkView(w: CloudWorkRecord, here: CloudHereNow): CloudWorkView {
  const live = isLive(w);
  return {
    id: w.id,
    projectId: w.projectId,
    live,
    state: w.state,
    sentence: cloudSentence(w, here),
    short: shortSentence(w),
    problem: w.problem,
    money: `${usd(w.costCents)} of ${usd(w.limitCents)}`,
    source: "Cloud · API key",
    startedAt: w.startedAt,
    endedAt: w.endedAt,
    canStop: live && w.state !== "fetching" && !w.stopAsked,
    giveUp: canGiveUp(w)
      ? `Nothing of it comes into the project, and its tasks are done here instead. Up to ${usd(Math.max(0, w.limitCents - w.bookedCents))} more may be charged for it.`
      : null,
    tasks: w.tasks.map((t) => ({
      taskId: t.id,
      title: t.title,
      done: !!t.saved,
      note: t.bad
        ? "Its work could not be used: it is done here."
        : !live && !t.saved && w.state === "here"
          ? "Not done."
          : null,
    })),
    notes: [...leftOutLines(w.leftOut), ...w.notes],
    lastMessage: live ? null : w.lastMessage,
  };
}

/** What Chat is told of it, in lines it can answer from. */
export function cloudFacts(v: CloudWorkView | null): string {
  if (!v) return "";
  return [
    "# In the cloud",
    v.sentence,
    `Cost so far: ${v.money}, on the person's API key (their subscription does not cover the cloud).`,
    `Started ${v.startedAt}${v.endedAt ? `, ended ${v.endedAt}` : ""}.`,
    ...v.tasks.map(
      (t) => `- ${t.title}: ${t.done ? "done there" : "not done"}${t.note ? ` (${t.note})` : ""}`,
    ),
    ...(v.problem ? [v.problem] : []),
    ...v.notes,
    ...(v.live ? ["No session starts here on this project until it ends or is stopped."] : []),
  ].join("\n");
}

/** The Update when it ended. */
export function cloudEndedUpdate(w: CloudWorkRecord, projectName: string): string {
  if (w.state === "failed")
    return `${projectName}: the cloud did not start, and nothing was spent there. ${w.problem ?? ""}`.trim();
  const bad = w.tasks.filter((t) => t.bad);
  const waiting = w.tasks.filter((t) => t.saved && !t.bad).length;
  return [
    `${projectName}: ${cloudSentence(w, { waiting: 0, adding: waiting > 0 })} It cost ${usd(w.costCents)} on your API key.`,
    ...(bad.length ? [`${quoted(bad)} could not be used and is done here.`] : []),
    ...(w.problem ? [w.problem] : []),
    ...(w.lastMessage && w.end !== "finished" ? [w.lastMessage.slice(0, 600)] : []),
  ].join(" ");
}

export function cloudCheckView(o: {
  hasKey: boolean;
  pick: CloudPick;
  live: boolean;
  busy: boolean;
  estimateUsdMicro: number;
  leftUsdMicro: number | null;
}): CloudCheckView {
  const why = !o.hasKey
    ? CLOUD_NEEDS_KEY_LINE
    : o.live
      ? "The cloud already works on this project."
      : o.busy
        ? "A session works on this project on this PC now: let it end, or stop it first."
        : o.pick.tasks.length
          ? null
          : "There is no task now that the cloud can do.";
  // The review there and the lead come on top of what the tasks cost here; a round figure.
  const wanted = Math.max(1_000_000, Math.ceil((o.estimateUsdMicro * 1.5) / 1_000_000) * 1_000_000);
  const cents = (n: number) => Math.floor(n / 10_000) * 10_000;
  return {
    available: why === null,
    needsKey: !o.hasKey,
    why,
    paysLine: CLOUD_PAYS_LINE,
    tasks: o.pick.tasks.map((t) => ({ taskId: t.id, title: t.title })),
    leftOut: leftOutLines(o.pick.leftOut),
    suggestedLimit: {
      usdMicro:
        o.leftUsdMicro === null ? wanted : cents(Math.max(0, Math.min(wanted, o.leftUsdMicro))),
    },
  };
}
