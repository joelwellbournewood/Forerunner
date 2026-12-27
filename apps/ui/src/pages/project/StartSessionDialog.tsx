import { aboveLeft, monthRefusalSentence } from "@forerunner/runtime/daemon/month-words";
import { oversizedPlanClause } from "@forerunner/runtime/daemon/oversize-words";
import { opensAlsoSentence, opensWaitingSentence } from "@forerunner/runtime/session/github-wait";
import { type FormEvent, useEffect, useState } from "react";
import { Link } from "react-router";
import { describeError, type StartCheckView, type StartSessionView } from "../../api/client.ts";
import { Dialog } from "../../components/Dialog.tsx";
import {
  AboutMoney,
  Button,
  ErrorBanner,
  Field,
  INPUT_CLASS,
  Money,
} from "../../components/ui.tsx";
import {
  aboutUsd,
  amountProblem,
  formatAmount,
  type MoneyLike,
  parseUsd,
  rowsTotal,
  usdWords,
} from "../../lib/money.ts";
import { useAsync } from "../../lib/use-async.ts";
import { useClient, useIdentity, useUiState } from "../../store/context.tsx";
import { CloudStartForm, type Where, WhereChoice } from "./CloudWork.tsx";
import { useIntakeStatus } from "./IntakeBanner.tsx";

/**
 * The line in place of what the session runs while the agent drafts a plan (TR-12): a Start
 * waits for it, so saying "This session runs ..." read as if it started at once. W15-39: "it"
 * named the session or the plan; it names the plan.
 */
export const PLANNING_WAIT_LINE =
  "Your agent is drafting a plan; this session starts once the plan is ready.";

/**
 * What the dialog says when the start did not hand back a session to open (U-003). A waiting
 * start runs in order behind the ones already waiting, never replaced (U-043), so the notice
 * says how many come first. While the agent drafts a plan, that is what it waits for, with or
 * without starts ahead (W15-39: with one ahead it said "your agent is in another session").
 */
export function startNotice(
  result: StartSessionView["result"],
  ahead = 0,
  opts: { planning?: boolean } = {},
): string {
  const before =
    ahead === 1
      ? "1 other start waits before this one; they run one after the other, in order."
      : `${ahead} other starts wait before this one; they run one after the other, in order.`;
  switch (result) {
    case "queued":
      // TR-12: what it waits for is a plan the agent drafts, not a session the person can see.
      if (opts.planning)
        return ahead > 0
          ? `Queued: your agent is drafting a plan, and ${before} This one starts after them, once the plan is ready.`
          : "Queued: your agent is drafting a plan. This one starts when the plan is ready.";
      return ahead > 0
        ? `Queued: your agent is in another session, and ${before} This one starts after them.`
        : "Queued: your agent is in another session. This one starts when that one ends.";
    case "deferred":
      return ahead > 0
        ? `Deferred: it is quiet hours, and ${before} This one starts after them, once the quiet hours end.`
        : "Deferred: it is quiet hours. The session starts when they end.";
    // d1109-starts-engine S-10: the Start is kept for the credential's reset (the daemon's
    // sentence names the time; this is only for an answer without one).
    case "kept":
      return "Kept: the session starts when the Claude credential is back.";
    default:
      return "Started: the session works until nothing more can run, the budget is used, or you stop it.";
  }
}

/**
 * A dependency's state as a clause ("which failed"), never the stored status (later #69). One
 * that waits on the person says what holds it, in the daemon's words (fixup-l4-starts-carried:
 * "paused at the project's budget of $0.06", "which you paused"); before, every such one read
 * "which needs your answer", also with no card that asks.
 */
function stateClause(d: StartCheckView["waiting"][number]["waitsOn"][number]): string {
  if (d.held) return d.held.state;
  switch (d.status) {
    case "failed":
      return "which failed";
    case "cancelled":
      return "which was cancelled";
    case "needs_human":
      return "which needs your answer";
    case "in_progress":
    case "claimed":
      return "which is running";
    case "in_review":
      return "which is being reviewed";
    case "draft":
      return "which is a draft";
    case "done":
      return "which is done";
    default:
      return "which has not run yet";
  }
}

/**
 * How the dialog names what a waiting task waits on (U-040), in plain words: '"A", which
 * failed, and "B", which is a draft'. Before (later #69): '"A" (failed) and "B" (draft)', the
 * stored statuses in parentheses.
 */
export function waitsOnText(waitsOn: StartCheckView["waiting"][number]["waitsOn"]): string {
  const parts = waitsOn.map((d) =>
    d.title === null ? "a task that does not exist" : `"${d.title}", ${stateClause(d)}`,
  );
  return parts.length <= 1
    ? (parts[0] ?? "")
    : `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}`;
}

/** What to do about a stuck task, by what holds it: try the failed one, or answer, or re-wire. */
function stuckAdvice(w: StartCheckView["waiting"][number]): string {
  const failed = w.waitsOn.find((d) => d.status === "failed" && d.title !== null);
  if (failed) return `Try "${failed.title}" again, or change what it waits for on the Tasks tab.`;
  // fixup-l4-starts-carried: what to do about one that waits on the person is the daemon's (raise
  // the limit in Settings, Resume it, or answer its card).
  const held = w.waitsOn.find((d) => d.status === "needs_human");
  if (held?.held) return held.held.advice;
  if (held) return "Answer it in the Inbox, or change what it waits for on the Tasks tab.";
  return "Change what it waits for on the Tasks tab.";
}

/** True when a waiting task waits on one that never finishes by itself (U-040). */
function stuck(w: StartCheckView["waiting"][number]): boolean {
  return w.waitsOn.some(
    (d) =>
      d.status === null ||
      d.status === "cancelled" ||
      d.status === "failed" ||
      d.status === "needs_human",
  );
}

/**
 * The full-review tasks that wait for the Docker sandbox (U-079), with what is wrong and the
 * step to take: they are not failed, and they run in a session once the sandbox is ready.
 */
export function sandboxWaitingText(w: NonNullable<StartCheckView["waitingForSandbox"]>): string {
  const names = w.tasks.map((t) => `"${t.title}"`).join(", ");
  const one = w.tasks.length === 1;
  return `${names} ${one ? "needs" : "need"} a full review, which runs in the Docker sandbox, and it is not ready: ${w.headline} Next: ${w.step}. ${one ? "It waits" : "They wait"}; nothing fails and no retry is used.`;
}

/** "about $0.80" for some tasks' estimates, added up as every total of them is (`rowsTotal`). */
function about(values: readonly { estimate: MoneyLike }[]): string {
  return aboutUsd(rowsTotal(values.map((v) => v.estimate.usdMicro)));
}

/**
 * What a session started now does (design §3.6): "This session runs "X" (about $0.12) and
 * continues with up to 6 more as they become ready (about $0.80)." The tasks ready now are
 * counted apart from those that become ready ("and 1 more (about $0.40)"): before (later
 * #48), a task ready now was one of "up to N more as they become ready". Null when nothing runs.
 */
export function planSentence(check: StartCheckView): string | null {
  // D4: the task larger than the work budget the session takes at its place in the plan's order
  // (d1109-oversize-pause, OP-0, the owner's answer 5), named by the daemon's clause
  // (`oversizedPlanClause`): first in order, "This session works on "X" until its work budget is
  // used; "B" runs after it only if budget is left."; after the tasks before it, "..., then works
  // on "X" with what is left." The tasks that become ready meanwhile come after it too (the
  // daemon's `comesAfter`), so they are not counted before it.
  const big = check.oversized ?? null;
  const [first, ...rest] = check.runnable;
  // w8g-start-money (W8g-ghw-B3): with nothing else to run, a Start still opens the pull
  // requests of accepted work kept on this computer while GitHub did not answer, at no cost.
  const opens = (check.pullRequestsWaiting ?? []).map((p) => p.title);
  // live-early fixup 3 (W8j-stf-sourcewords): GitHub's limit and when it lifts, per task.
  const lifts = (check.pullRequestsWaiting ?? []).map((p) => p.lifts);
  if (!first && !big && opens.length > 0) return opensWaitingSentence(opens, lifts);
  // w8j-start-truth (W8i-ma-dialogopens): beside the work it runs, the session's start opens
  // them too; the dialog names them as the header and Next do (before, only the work was said).
  const also = opens.length > 0 ? ` ${opensAlsoSentence(opens, lifts)}` : "";
  if (!first)
    return big ? `${oversizedPlanClause(big.title, true, big.comesAfter ?? [])}${also}` : null;
  const head = `This session runs "${first.title}" (${about([first])})`;
  const now = rest.length > 0 ? ` and ${rest.length} more (${about(rest)})` : "";
  if (big) return `${head}${now}, ${oversizedPlanClause(big.title, false)}.${also}`;
  const runs =
    check.later.length === 0
      ? `${head}${now}`
      : `${head}${now}${now ? ", then" : " and"} continues with up to ${check.later.length} more as they become ready (${about(check.later)})`;
  // d1109-starts-engine S-6 (ADR 0118): what its work budget does not hold is not promised.
  const beyond = check.laterBeyond?.length ?? 0;
  const wait =
    beyond === 0 ? "" : `; ${beyond} more ${beyond === 1 ? "waits" : "wait"} for a later Start`;
  return `${runs}${wait}.${also}`;
}

/**
 * '"A" (about $6.00) and "B" (about $7.00)': at most three named, then "and N more"
 * (W15-38: the line named every task).
 */
function namesWithEstimates(tasks: readonly { title: string; estimate: MoneyLike }[]): string {
  const parts = tasks.map((t) => `"${t.title}" (${aboutUsd(t.estimate.usdMicro)})`);
  if (parts.length > 3) return `${parts.slice(0, 3).join(", ")} and ${parts.length - 3} more`;
  return parts.length <= 1
    ? (parts[0] ?? "")
    : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/**
 * The lines that name what holds work back and what to do (design §3.6): a task waiting on a
 * failed, cancelled or person-held task, a full-review task waiting for Docker, a task larger
 * than the budget. At most three, then "and N more". Tasks that only wait on this session's own
 * work are not listed: they run as it goes on.
 */
function BlockerLines({ check, said = null }: { check: StartCheckView; said?: string | null }) {
  const lines: { key: string; testId: string; node: React.ReactNode }[] = [];
  for (const w of check.waiting.filter(stuck))
    lines.push({
      key: `w-${w.taskId}`,
      testId: "start-session-waiting",
      // w8g-start-money (W8f-left-31): the waiter the box's sentence names already ('Nothing can
      // run: "B" waits on "A", which you paused.') gets only what to do here; before, its blocker
      // was said twice.
      node: said?.includes(`"${w.title}" waits on`) ? (
        stuckAdvice(w)
      ) : (
        <>
          "{w.title}" waits on {waitsOnText(w.waitsOn)}, so it cannot run. {stuckAdvice(w)}
        </>
      ),
    });
  if (check.waitingForSandbox && check.waitingForSandbox.tasks.length > 0)
    lines.push({
      key: "sandbox",
      testId: "start-session-sandbox",
      node: (
        <>
          {sandboxWaitingText(check.waitingForSandbox)}{" "}
          <Link to="/settings#sandbox" className="text-blue-700 hover:underline dark:text-blue-300">
            Open Settings → Sandbox (Docker)
          </Link>
        </>
      ),
    });
  // D4 (d1109-oversize-start): a task larger than the whole work budget is no longer refused or
  // told to shrink ("Give the session a larger budget, or the task a smaller one." is gone): the
  // one the session takes is said in the amber note (`start-session-oversized`), the tasks after
  // it there too (`afterSentence`, d1109-oversize-pause OP-0), and one the tasks before it leave
  // too little for in the daemon's sentence of why it waits (`overBudget[].sentence`).
  const others = check.overBudget.filter(
    (t) => t.why !== "oversized" && t.why !== "after_large" && t.taskId !== check.oversized?.taskId,
  );
  const waitsForNext = others.filter((t) => t.why === "one_large" || t.why === "no_room");
  for (const t of waitsForNext)
    lines.push({
      key: `b-${t.taskId}`,
      testId: "start-session-over-budget",
      node: <>{t.sentence}</>,
    });
  // An older daemon does not say what runs before a task: every task that runs, as before.
  const allFirst = rowsTotal(check.runnable.map((r) => r.estimate.usdMicro));
  // W15-38: the tasks that may be left for next time are one line (each had the same long
  // sentence), at most three named; "the tasks that run first" is what runs before the first of
  // them, which the others wait behind too. One task alone reads the daemon's sentence of it.
  const left = others.filter((x) => !waitsForNext.includes(x));
  const [firstLeft] = left;
  if (firstLeft && left.length === 1)
    lines.push({
      key: `b-${firstLeft.taskId}`,
      testId: "start-session-over-budget",
      node: firstLeft.sentence ? (
        firstLeft.sentence
      ) : (
        <>
          "{firstLeft.title}" (<AboutMoney value={firstLeft.estimate} />) may be left for next time:
          the tasks that run first take {aboutUsd(firstLeft.ahead?.usdMicro ?? allFirst)} of this
          session's work budget of <Money value={check.workBudget} /> (the budget less a fifth kept
          for reviews). Give the session a larger budget to be sure it runs.
        </>
      ),
    });
  else if (firstLeft)
    lines.push({
      key: "b-left",
      testId: "start-session-over-budget",
      node: (
        <>
          {namesWithEstimates(left)} may be left for next time: the tasks that run first take{" "}
          {aboutUsd(firstLeft.ahead?.usdMicro ?? allFirst)} of this session's work budget of{" "}
          <Money value={check.workBudget} /> (the budget less a fifth kept for reviews). Give the
          session a larger budget to be sure they run.
        </>
      ),
    });
  if (lines.length === 0) return null;
  return (
    <ul className="mt-1 list-disc pl-5" data-testid="start-session-blockers">
      {lines.slice(0, 3).map((l) => (
        <li key={l.key} data-testid={l.testId}>
          {l.node}
        </li>
      ))}
      {lines.length > 3 ? (
        <li data-testid="start-session-more">and {lines.length - 3} more</li>
      ) : null}
    </ul>
  );
}

/** The budget field's value refused in words (design §3.6), or null when it can be sent. */
export function budgetProblem(text: string, monthLeft: MoneyLike | null): string | null {
  if (!text.trim()) return null;
  // A01 (W8j-lce-budgetround): a dollar amount has at most two decimals, said as such.
  const decimals = amountProblem(text);
  if (decimals) return decimals;
  const usd = parseUsd(text);
  if (usd === null)
    return text.trim().startsWith("-")
      ? "The budget must be more than $0.00."
      : "The budget must be an amount in dollars, like 5.00.";
  // W15B-16: dollars with two decimals (design §5 rule 7), never "$0".
  if (usd <= 0) return "The budget must be more than $0.00.";
  // w8g-start-money (W8f-left-30): the daemon's own refusal, with what to do.
  if (monthLeft && aboveLeft(usd, monthLeft.usdMicro))
    return monthRefusalSentence(usdWords(monthLeft.usdMicro));
  return null;
}

/**
 * w8j-start-truth (W8i-ma-prefillwait): the budget field's first hint sentence (with its space),
 * true of what the field holds: the default while it is being filled in ("Filling in the
 * project's default…"), filled in, emptied by the person (the session then runs with it) or
 * beside another figure typed. Continue's figure is filled in at once; the person can set another
 * (the walk of 2026-12-23: it was dropped in silence).
 */
export function budgetHint(o: {
  continues: boolean;
  budget: string;
  touched: boolean;
  filledUsd: number | null;
}): string {
  const empty = !o.budget.trim();
  if (o.continues)
    return empty
      ? "Left empty, it goes on with what is left of that session's budget. "
      : o.touched && o.filledUsd !== null
        ? `${usdWords(o.filledUsd)} is left of that session's budget. `
        : "What is left of that session's budget is filled in. ";
  if (!o.touched)
    return empty ? "Filling in the project's default… " : "The project's default is filled in. ";
  if (empty) return "Left empty, the session runs with the project's default. ";
  return o.filledUsd !== null ? `The project's default is ${usdWords(o.filledUsd)}. ` : "";
}

/**
 * What is left of the limits above the session's own budget, and which of them ends the session
 * first (F25, ADR 0131: the dialog filled in $3.00 and said "Left this month: $39.99" while the
 * project's own budget had $0.50 left, and that ended the session).
 */
export function leftHint(
  sessionUsd: number | null,
  left: { monthLeft: MoneyLike | null; projectLeft: MoneyLike | null } | null | undefined,
): string {
  const month = left?.monthLeft?.usdMicro ?? null;
  const project = left?.projectLeft?.usdMicro ?? null;
  const first =
    project !== null &&
    (sessionUsd === null || project < sessionUsd) &&
    (month === null || project <= month);
  return [
    month === null ? "" : ` Left this month: ${usdWords(month)}.`,
    project === null ? "" : ` Left of this project's budget: ${usdWords(project)}`,
    project === null ? "" : first ? ", so the session stops there first." : ".",
  ].join("");
}

/**
 * Start a session for the project -> POST /sessions. Says first what the session will do, with
 * the real default budget filled in; refuses a start that would do nothing with the reason and
 * the button that unblocks it; after Start the person stays where they were (design §3.6).
 */
export function StartSessionDialog({
  open,
  onClose,
  projectId,
  continues,
}: {
  open: boolean;
  onClose: () => void;
  projectId: string;
  /**
   * C3-left-7 (d1109-run-visible): Continue on a session that ended to wait: the Start goes on
   * with that session (POST /sessions with `continues`), its budget what is left of the session's.
   */
  continues?: { sessionId: string; budget: MoneyLike & { usdMicro: number } };
}) {
  const client = useClient();
  const identity = useIdentity();
  // C3-left-7: a person start that waits behind another project's session names it ("Starts
  // after the session on "Quote page""), from the run indicator's list.
  const runningElsewhere = useUiState(
    (st) =>
      st.running.find(
        (r) => r.state !== "waiting" && r.projectId !== null && r.projectId !== projectId,
      )?.projectName ?? null,
  );
  // ADR 0138: on this PC, or in Anthropic's cloud on the API key. Continue goes on where it was.
  const [where, setWhere] = useState<Where>("pc");
  const cloudLook = useAsync(
    (signal) => (open && !continues ? client.cloudCheck(projectId, signal) : Promise.resolve(null)),
    [client, projectId, open, continues],
  );
  const cloud = cloudLook.data;
  const [budget, setBudget] = useState("");
  const [budgetTouched, setBudgetTouched] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [startedId, setStartedId] = useState<string | null>(null);
  const [checkTick, setCheckTick] = useState(0);
  const [cancelled, setCancelled] = useState<string | null>(null);
  // What a session would do, with the budget typed so far (the project's default while empty).
  const typedUsd = budgetTouched && budget.trim() ? parseUsd(budget) : null;
  const budgetUsdMicro = typedUsd !== null && typedUsd > 0 ? typedUsd : undefined;
  const check = useAsync(
    (signal) =>
      open
        ? client.startCheck(projectId, { budgetUsdMicro, continues: continues?.sessionId }, signal)
        : Promise.resolve(null),
    [client, projectId, open, budgetUsdMicro, checkTick, continues?.sessionId],
  );
  const data = check.data;
  // The real default, filled in once it is known (design §3.6: "$5.00", never a hidden one).
  // w8j-start-truth (W8i-ma-prefillwait, never cut): Continue's figure is the dialog's own (what
  // is left of that session's budget), filled in at once; the project's default comes with the
  // daemon's first start check, which can wait up to 5 s for GitHub, and the hint says it is
  // being filled in until it is (before, "The project's default is filled in." stood beside an
  // empty field). The default filled in is kept to name it beside another figure typed.
  const [filledUsd, setFilledUsd] = useState<number | null>(null);
  useEffect(() => {
    if (!open || budgetTouched || budget) return;
    const usd = continues ? continues.budget.usdMicro : (data?.sessionBudget.usdMicro ?? null);
    if (usd === null) return;
    setBudget(formatAmount(usd).replace(/,/g, ""));
    setFilledUsd(usd);
  }, [open, data, budgetTouched, budget, continues]);
  // w8f-words-fake (W8h-st5-refusedstarted, never cut): while the dialog stays open after a
  // Start, it follows that session; once it stopped (a refused key: it stops to wait for a new
  // one), the notice says what happened and what to do in the daemon's words, the first line of
  // the session's result ("Waits for a new API key: save one in Settings; then your session goes
  // on."). Before, "Started: the session works until ..." stayed although it had stopped.
  useEffect(() => {
    if (!open || !startedId) return;
    let stopped = false;
    const follow = async () => {
      const s = await client.session(startedId).catch(() => null);
      if (stopped || !s || ["planned", "running", "paused"].includes(s.status)) return;
      const line = (s.summary ?? "").split("\n")[0]?.trim();
      if (line) setNotice(line);
      stopped = true;
    };
    const timer = setInterval(() => void follow(), 1000);
    void follow();
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [client, open, startedId]);
  useEffect(() => {
    if (!open) {
      setNotice(null);
      setStartedId(null);
      setBudget("");
      setBudgetTouched(false);
      setFilledUsd(null);
      setNote("");
      setError(null);
      setCancelled(null);
      setWhere("pc");
    }
  }, [open]);
  const intake = useIntakeStatus(projectId, { enabled: open }).data?.state ?? null;
  const problem = budgetProblem(budget, data?.monthLeft ?? null);
  const blocked = data?.blocked ?? null;
  // leftovers7-tailrun TR-2: work that waits for a credential's reset no Start has kept a wait
  // for yet: the line says what Start does, and Start keeps the wait (looking records nothing).
  const stops = !!blocked && !blocked.startable;
  // What a session would run is said only when it can start: above "Claude is not connected"
  // or "Sessions are stopped", "This session runs ..." contradicted the disabled Start.
  // TR-12: while the agent drafts a plan, a Start waits for it: the line says that instead.
  const planning = !!data?.planning && !blocked;
  // l4-cred-screens (L4-creds-15, C6L-3): with the first choice out and "Use API key" offered,
  // the plan sentence stays beside the stop line: the figure under "Use API key" is for the
  // tasks it names (before, the stop line replaced it and the dialog named no task).
  // fixup-l4-cred-screens: also beside a kept Start ("Starts at 04:28 ...") while "Use API key"
  // is still offered: its figure is for the same tasks.
  const runOutOffered = (!!blocked?.startable || !!blocked?.kept) && !!data?.credential?.runOut;
  const plan =
    data && (!blocked || runOutOffered)
      ? planning
        ? PLANNING_WAIT_LINE
        : planSentence(data)
      : null;
  // While the plan from the brief waits for approval, is being drafted or waits for a Claude
  // credential (U-078), the daemon's one
  // sentence names it with its one link (startBlocked); nothing is said twice (wave 2 handoff:
  // three statements of one blocker, one pointing to the Tasks tab).
  const planBlocks = intake === "pending" || intake === "drafting" || intake === "waiting";
  // C2-left-2: a task that waits on the person's card is named with Open it (the Inbox): no
  // "Give your agent work first" beside it. fixup-l4-starts-carried: nor beside a task paused at
  // a limit (Open Settings) or paused (`holds`): the work exists; only that holds it.
  const noReadyTask =
    data !== null &&
    data.ready === 0 &&
    blocked?.kind === "nothing_runnable" &&
    !planBlocks &&
    !blocked.holds &&
    blocked.action?.to !== "/inbox";

  // d1109-cred-screens (CS-3): which Claude does the work, in the daemon's words: one line under
  // the plan, or with the first choice out under "ask" and "wait" the two buttons.
  const credential = data?.credential ?? null;
  const runOut = notice ? null : (credential?.runOut ?? null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    await start(false);
  };

  /** Start, or with `useOther` the dialog's "Use API key" (the person's yes for this stop). */
  const start = async (useOther: boolean) => {
    if (busy || notice || !identity || (stops && !useOther) || problem) return;
    const usd = budget.trim() ? parseUsd(budget) : null;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const started = await client.startSession({
        agentId: identity.agentId,
        projectId,
        trigger: "manual",
        // The default as filled in is the project's own: sent only when the person changed it.
        budgetUsdMicro: budgetTouched && usd !== null && usd > 0 ? usd : undefined,
        note: note.trim() || undefined,
        // C3-left-7: Continue goes on with the session that waited (its promise and its budget).
        ...(continues ? { continues: continues.sessionId } : {}),
        // CS-3: "Use API key": the daemon writes the yes for this stop, then starts.
        ...(useOther ? { useOtherCredential: true } : {}),
      });
      setNote("");
      // The person stays where they were (design §3.6); the session can be opened from here.
      // S-10: a Start kept for the credential's reset says when it starts, in the daemon's words.
      // L4-money-209: a start already waiting in line is kept once, in the daemon's sentence.
      setNotice(
        (started.result === "kept" || started.result === "queued") && started.sentence
          ? started.sentence
          : startNotice(started.result, started.ahead, { planning }),
      );
      setStartedId(started.session?.id ?? null);
      setCheckTick((n) => n + 1);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  };

  const resume = async () => {
    try {
      await client.resume();
      setCheckTick((n) => n + 1);
    } catch (err) {
      setError(describeError(err));
    }
  };

  return (
    <Dialog open={open} onClose={onClose} title="Start a session" testId="start-session-dialog">
      {continues || notice ? null : (
        <div className="mb-3">
          <WhereChoice
            where={where}
            onChange={setWhere}
            check={cloud}
            failed={cloudLook.error}
            onRetry={cloudLook.reload}
          />
        </div>
      )}
      {where === "cloud" && cloud ? (
        <CloudStartForm projectId={projectId} check={cloud} onClose={onClose} />
      ) : (
        <form onSubmit={submit} className="space-y-3">
          {/* After Start only what happened stays (the notice, Open the session, Close): the
            start check read again still said "This session runs …" for a session that would not
            start, above a budget and a note nothing would use (review of P7-16). */}
          {notice ? null : (
            <>
              {plan ? (
                <p className="text-sm" data-testid="start-session-plan">
                  {plan}
                </p>
              ) : null}
              {credential?.line ? (
                <p className="text-sm" data-testid="start-session-credential">
                  {credential.line}
                </p>
              ) : null}
              {/* helpers-core (HL-8, ADR 0125): which specialists of the plan may use helpers,
                paid from each task's budget, with their share of the work so far. */}
              {plan && (data?.helpers?.length ?? 0) > 0 ? (
                <div data-testid="start-session-helpers">
                  {(data?.helpers ?? []).map((line) => (
                    <p key={line} className="text-sm">
                      {line}
                    </p>
                  ))}
                </div>
              ) : null}
              {cancelled ? (
                <p className="text-sm" data-testid="start-session-wait-cancelled">
                  {cancelled}
                </p>
              ) : null}
              {blocked ? (
                <div
                  role="note"
                  className="rounded border border-amber-400 bg-amber-50 p-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
                  data-testid={noReadyTask ? "start-session-no-work" : "start-session-cannot-run"}
                >
                  <p className="font-medium" data-testid="start-session-blocked">
                    {blocked.sentence}
                  </p>
                  {/* d1109-starts-engine S-10: the person's session waits to go on by itself;
                    Cancel drops that, and its tasks wait for the next Start. */}
                  {blocked.kept ? (
                    <Button
                      onClick={() =>
                        void client
                          .cancelContinuation(projectId)
                          .then((r) => {
                            setCancelled(r.sentence);
                            setCheckTick((t) => t + 1);
                          })
                          .catch((e: unknown) => setError(describeError(e)))
                      }
                      data-testid="start-session-cancel-wait"
                    >
                      Cancel the wait
                    </Button>
                  ) : null}
                  {blocked.action ? (
                    blocked.action.kind === "resume" ? (
                      <Button onClick={() => void resume()} data-testid="start-session-unblock">
                        {blocked.action.label}
                      </Button>
                    ) : (
                      <Link
                        to={blocked.action.to ?? "/"}
                        className="text-blue-700 hover:underline dark:text-blue-300"
                        data-testid="start-session-unblock"
                        onClick={onClose}
                      >
                        {blocked.action.label}
                      </Link>
                    )
                  ) : null}
                  {noReadyTask ? (
                    <p className="mt-1">
                      Give your agent work first: add a task on the Tasks tab, click Make ready on a
                      draft there, or ask in Chat, for example "add a task: write the README".
                    </p>
                  ) : null}
                  {/* w8i-redo-minor-b (W8i-rw-blockerlength): beside the Redo sentence, a draft
                    is other work: its Make ready hint stays (before, it went with "Give your
                    agent work first"). */}
                  {blocked.holds === "kept_gone" && (blocked.drafts ?? 0) > 0 ? (
                    <p className="mt-1" data-testid="start-session-make-ready">
                      {blocked.drafts === 1
                        ? "Or click Make ready on your draft on the Tasks tab."
                        : `Or click Make ready on one of your ${blocked.drafts} drafts on the Tasks tab.`}
                    </p>
                  ) : null}
                  {noReadyTask && intake === "failed" ? (
                    <p className="mt-1" data-testid="start-session-intake">
                      The plan from your brief could not be drafted; the project page says why and
                      has a Retry.
                    </p>
                  ) : null}
                  {data ? <BlockerLines check={data} said={blocked.sentence} /> : null}
                </div>
              ) : data?.oversized ? (
                // D4 (d1109-oversize-start): the warning, with Start on: the task larger than the
                // work budget works with what is left, keeps its work and asks to continue.
                <div
                  role="note"
                  className="rounded border border-amber-400 bg-amber-50 p-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
                  data-testid="start-session-oversized-note"
                >
                  <p data-testid="start-session-oversized">{data.oversized.sentence}</p>
                  {data.oversized.afterSentence ? (
                    <p data-testid="start-session-comes-after">{data.oversized.afterSentence}</p>
                  ) : null}
                  <BlockerLines check={data} />
                </div>
              ) : data && plan ? (
                <BlockerLines check={data} />
              ) : null}
              {/* C4b-left-5 (BA-12): a task whose own budget may leave too little for its review
                (a task's budget counts its work, the critic's reviews and the fixes: the owner,
                2026-11-16); its review then waits for Continue. At most three named. */}
              {!blocked && plan && (data?.reviewMayWait?.length ?? 0) > 0 ? (
                <ul
                  className="list-disc pl-5 text-sm text-amber-900 dark:text-amber-100"
                  data-testid="start-session-review-may-wait"
                >
                  {(data?.reviewMayWait ?? []).slice(0, 3).map((t) => (
                    <li key={t.taskId}>{t.line}</li>
                  ))}
                  {(data?.reviewMayWait?.length ?? 0) > 3 ? (
                    <li>and {(data?.reviewMayWait?.length ?? 0) - 3} more</li>
                  ) : null}
                </ul>
              ) : null}
              <Field
                label="Session budget ($)"
                hint={`${budgetHint({
                  continues: !!continues,
                  budget,
                  touched: budgetTouched,
                  filledUsd,
                })}The session stops when it is used; a fifth is kept for reviews.${leftHint(
                  parseUsd(budget) ?? data?.sessionBudget.usdMicro ?? null,
                  data,
                )}`}
              >
                <input
                  className={INPUT_CLASS}
                  value={budget}
                  onChange={(e) => {
                    setBudget(e.target.value);
                    setBudgetTouched(true);
                  }}
                  inputMode="decimal"
                  name="budget"
                />
              </Field>
              {problem ? (
                <p
                  className="text-sm text-red-700 dark:text-red-300"
                  data-testid="start-session-budget-error"
                >
                  {problem}
                </p>
              ) : null}
              <Field
                label="Note for this session (optional)"
                hint="Goes into the brief of every task this session runs."
              >
                <input
                  className={INPUT_CLASS}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  name="note"
                />
              </Field>
            </>
          )}
          {!identity ? (
            <p className="text-xs text-neutral-500">Waiting for the daemon to report your agent…</p>
          ) : null}
          {error ? <ErrorBanner message={error} /> : null}
          {notice ? (
            <p
              role="status"
              className="rounded border border-blue-200 bg-blue-50 p-2 text-sm text-blue-900 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-200"
              data-testid="start-session-notice"
            >
              {notice}{" "}
              {startedId ? (
                <Link
                  to={`/sessions/${encodeURIComponent(startedId)}`}
                  className="text-blue-700 hover:underline dark:text-blue-300"
                  data-testid="start-session-open"
                  onClick={onClose}
                >
                  Open the session
                </Link>
              ) : null}
            </p>
          ) : null}
          {/* After Start the notice says what happened; the line about what Start would do goes
            (wave 1 handoff: "Started: …" stood above "Starts after the current session", read
            again from the start check the new session itself made busy). A refused start
            waits for nothing: another project's session makes nothing here runnable (later
            #38), so it never reads "Starts after the current session". */}
          {/* CS-3: beside "Use API key" and "Start at 15:40" each button says what it does; the
            line about a plain Start is not shown (there is none). */}
          {notice || runOut ? null : (
            <p className="text-xs text-neutral-500" data-testid="start-session-explain">
              {data?.busy && !blocked && !planning
                ? runningElsewhere
                  ? `Starts after the session on "${runningElsewhere}"; then works until nothing more can run, the budget is used, or you stop it.`
                  : "Starts after the current session; then works until nothing more can run, the budget is used, or you stop it."
                : // The line names the button beside it: a Start kept for the reset reads
                  // "Start at 15:40: ..." (CS-10's walk, C3-left-9's class).
                  `${(blocked?.startable && blocked.startLabel) || "Start"}: works until nothing more can run, the budget is used, or you stop it.`}
            </p>
          )}
          {/* d1109-starts-engine S-7 (ADR 0118, option C): what the person makes ready while the
            session runs joins it only if its work budget has room; nothing else starts one. */}
          {notice || blocked ? null : (
            <p className="text-xs text-neutral-500" data-testid="start-session-join">
              Work you make ready while it runs joins it if its budget has room.
            </p>
          )}
          {runOut ? (
            // CS-3: the first choice is out and the preset waits or asks: the person chooses here.
            // The one the preset leans to comes first; each says what it does.
            <ul className="space-y-2" data-testid="start-session-run-out">
              {(runOut.lean === "use"
                ? [
                    { kind: "use" as const, b: runOut.use },
                    ...(runOut.later ? [{ kind: "later" as const, b: runOut.later }] : []),
                  ]
                : [
                    ...(runOut.later ? [{ kind: "later" as const, b: runOut.later }] : []),
                    { kind: "use" as const, b: runOut.use },
                  ]
              ).map(({ kind, b }, i) => (
                <li key={kind} className="flex flex-wrap items-center gap-2">
                  <Button
                    variant={i === 0 ? "primary" : "secondary"}
                    onClick={() => void start(kind === "use")}
                    disabled={busy || !identity || !!problem}
                    data-testid={kind === "use" ? "start-session-use-key" : "start-session-later"}
                  >
                    {busy ? "Starting…" : b.label}
                  </Button>
                  <span className="text-xs text-neutral-600 dark:text-neutral-400">
                    {b.explain}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button onClick={onClose}>{notice ? "Close" : "Cancel"}</Button>
            {/* After a start the dialog says what happened, with Open the session and Close: no
              second Start beside "Started: …" (P7-16; a second start is a new opening of the
              dialog, which then says "Starts after the current session"). With the two buttons
              of CS-3 there is no third. */}
            {notice || runOut ? null : (
              <Button
                variant="primary"
                type="submit"
                disabled={busy || !identity || stops || !!problem}
                data-testid="confirm-start-session"
              >
                {/* S-10: while the credential is out, a Start is kept for its reset: "Start at 15:40". */}
                {busy ? "Starting…" : (blocked?.startable && blocked.startLabel) || "Start"}
              </Button>
            )}
          </div>
        </form>
      )}
    </Dialog>
  );
}
