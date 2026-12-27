import { type FormEvent, useEffect, useState } from "react";
import { Link } from "react-router";
import { type CloudCheckView, type CloudWorkView, describeError } from "../../api/client.ts";
import { Dialog } from "../../components/Dialog.tsx";
import { Button, ErrorBanner, Field, INPUT_CLASS } from "../../components/ui.tsx";
import { amountProblem, formatAmount, parseUsd } from "../../lib/money.ts";
import { refreshProjects, useClient, useUiStore } from "../../store/context.tsx";

/** Work in the cloud (ADR 0138): the choice in the Start dialog, its form, and the card. */
export type Where = "pc" | "cloud";

const AMBER =
  "rounded border border-amber-400 bg-amber-50 p-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100";
const LINK = "text-blue-700 hover:underline dark:text-blue-300";

/** "On this PC" or "In the cloud", each with what pays for it. */
export function WhereChoice({
  where,
  onChange,
  check,
  failed = null,
  onRetry,
}: {
  where: Where;
  onChange: (w: Where) => void;
  check: CloudCheckView | null;
  /** The look at what the cloud can do did not work, and why. */
  failed?: string | null;
  onRetry?: () => void;
}) {
  const option = (value: Where, label: string, explain: string, disabled = false) => (
    <label
      className={`flex flex-1 cursor-pointer items-start gap-2 rounded border p-2 text-sm ${
        where === value
          ? "border-blue-600 bg-blue-50 dark:border-blue-400 dark:bg-blue-950"
          : "border-neutral-300 dark:border-neutral-700"
      } ${disabled ? "cursor-default opacity-70" : ""}`}
    >
      <input
        type="radio"
        name="where"
        value={value}
        checked={where === value}
        disabled={disabled}
        onChange={() => onChange(value)}
        className="mt-1"
        data-testid={`start-where-${value}`}
      />
      <span>
        <span className="block font-medium">{label}</span>
        <span className="block text-xs text-neutral-600 dark:text-neutral-400">{explain}</span>
      </span>
    </label>
  );
  return (
    <fieldset data-testid="start-where">
      <legend className="sr-only">Where the agents work</legend>
      <div className="flex flex-wrap gap-2">
        {option("pc", "On this PC", "Your PC stays on while they work.")}
        {check?.needsKey ? (
          <div className="flex flex-1 flex-col gap-1">
            {option(
              "cloud",
              "In the cloud",
              "Needs an API key: your subscription does not cover it.",
              true,
            )}
            <Link
              to="/settings#accounts"
              className={`text-xs ${LINK}`}
              data-testid="start-cloud-key"
            >
              Add an API key
            </Link>
          </div>
        ) : failed && !check ? (
          <div className="flex flex-1 flex-col gap-1" data-testid="start-cloud-failed">
            {option("cloud", "In the cloud", `Could not be checked. ${failed}`, true)}
            <button type="button" className={`self-start text-xs ${LINK}`} onClick={onRetry}>
              Try again
            </button>
          </div>
        ) : (
          option(
            "cloud",
            "In the cloud",
            check?.paysLine ?? "Looking at what the cloud can do…",
            !check,
          )
        )}
      </div>
    </fieldset>
  );
}

/** What goes along, the limit, and the one button: pressing it is the yes to the cost. */
export function CloudStartForm({
  projectId,
  check,
  onClose,
}: {
  projectId: string;
  check: CloudCheckView;
  onClose: () => void;
}) {
  const client = useClient();
  const store = useUiStore();
  const [limit, setLimit] = useState(() =>
    formatAmount(check.suggestedLimit.usdMicro).replace(/,/g, ""),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const usd = parseUsd(limit);
  const problem = amountProblem(limit) ?? (usd ? null : "Set the most it may cost.");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || problem || !usd || !check.available) return;
    setBusy(true);
    setError(null);
    try {
      await client.startCloud(projectId, usd);
      await refreshProjects(client, store);
      onClose();
    } catch (err) {
      setError(describeError(err));
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="space-y-3" data-testid="start-cloud-form">
      {check.why ? (
        <p role="note" className={AMBER} data-testid="start-cloud-why">
          {check.why}
        </p>
      ) : (
        <div className="text-sm">
          <p>
            A copy of the project goes to Anthropic, and agents there do{" "}
            {check.tasks.length === 1 ? "this task" : `these ${check.tasks.length} tasks`}:
          </p>
          <ul className="ml-4 list-disc" data-testid="start-cloud-tasks">
            {check.tasks.map((t) => (
              <li key={t.taskId}>{t.title}</li>
            ))}
          </ul>
          <p className="mt-1">
            When they are done, your PC fetches the work, checks it as always and adds it to the
            project.
          </p>
        </div>
      )}
      {check.leftOut.length ? (
        <ul
          className="space-y-0.5 text-xs text-neutral-600 dark:text-neutral-400"
          data-testid="start-cloud-left-out"
        >
          {check.leftOut.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      ) : null}
      {check.why ? null : (
        <Field
          label="Limit ($)"
          hint="The cloud stops there. It can go over by a little: what is being answered at that moment is still paid."
        >
          <input
            className={INPUT_CLASS}
            value={limit}
            onChange={(e) => setLimit(e.target.value)}
            inputMode="decimal"
            name="cloud-limit"
          />
        </Field>
      )}
      {problem && !check.why ? (
        <p className="text-sm text-red-700 dark:text-red-300" data-testid="start-cloud-problem">
          {problem}
        </p>
      ) : null}
      {error ? <ErrorBanner message={error} /> : null}
      <div className="flex justify-end gap-2">
        <Button onClick={onClose}>Cancel</Button>
        <Button
          variant="primary"
          type="submit"
          disabled={busy || !!problem || !check.available}
          data-testid="confirm-start-cloud"
        >
          {busy
            ? "Starting…"
            : usd && !problem
              ? `Start in the cloud, up to $${formatAmount(usd)}`
              : "Start in the cloud"}
        </Button>
      </div>
    </form>
  );
}

/** How long it has run, a minute at a time: something is seen to happen. */
function useMinutes(since: string, on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setNow(Date.now()), 20_000);
    return () => clearInterval(t);
  }, [on]);
  return Math.max(0, Math.floor((now - Date.parse(since)) / 60_000));
}

/** Above the project's tabs: what the cloud does, what it cost, and Stop. */
export function CloudWorkCard({ work }: { work: CloudWorkView }) {
  const client = useClient();
  const store = useUiStore();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const minutes = useMinutes(work.startedAt, work.live);
  const act = async (what: "stopCloud" | "giveUpCloud") => {
    setBusy(true);
    setError(null);
    try {
      await client[what](work.projectId);
      await refreshProjects(client, store);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  };
  const done = work.tasks.filter((t) => t.done).length;
  return (
    <section
      aria-label="Work in the cloud"
      data-testid="cloud-work"
      data-state={work.state}
      className={`mb-3 space-y-1 rounded border p-2 text-sm ${
        work.live
          ? "border-blue-200 bg-blue-50 text-blue-900 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-200"
          : "border-neutral-300 bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-900"
      }`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <p role="status" className="font-medium" data-testid="cloud-sentence">
          {work.sentence}
        </p>
        {work.canStop ? (
          <Button
            className="ml-auto"
            onClick={() => void act("stopCloud")}
            disabled={busy}
            data-testid="cloud-stop"
          >
            {busy ? "Stopping…" : "Stop"}
          </Button>
        ) : null}
      </div>
      {work.live ? (
        <div
          className={`h-1.5 w-full overflow-hidden rounded bg-blue-200 dark:bg-blue-900 ${
            work.state === "sending" ? "animate-pulse" : ""
          }`}
          role="progressbar"
          aria-label="Tasks done in the cloud"
          aria-valuemin={0}
          aria-valuemax={work.tasks.length}
          aria-valuenow={done}
        >
          <div
            className="h-full bg-blue-600 dark:bg-blue-400"
            style={{ width: `${(100 * done) / Math.max(1, work.tasks.length)}%` }}
          />
        </div>
      ) : null}
      <p className="text-xs" data-testid="cloud-money">
        {work.source}: {work.money}
        {work.live
          ? `. ${minutes < 1 ? "Just started" : minutes === 1 ? "1 minute so far" : `${minutes} minutes so far`}. ${
              work.state === "sending"
                ? "Keep Forerunner open until it is sent."
                : work.state === "working"
                  ? "Your PC can be off."
                  : "Keep Forerunner open until it is here."
            }`
          : "."}
      </p>
      {work.problem ? (
        <p className="text-amber-800 dark:text-amber-300" data-testid="cloud-problem">
          {work.problem}
          {work.keyTrouble ? (
            <>
              {" "}
              <Link to="/settings#accounts" className={LINK} data-testid="cloud-key">
                Open Settings
              </Link>
            </>
          ) : null}
        </p>
      ) : null}
      {work.giveUp ? (
        <div className="flex flex-wrap items-center gap-2" data-testid="cloud-give-up">
          <Button onClick={() => setAsking(true)} disabled={busy}>
            Give up this work
          </Button>
          <span className="min-w-0 flex-1 text-xs">{work.giveUp}</span>
        </div>
      ) : null}
      {/* Paid work is thrown away and cannot come back: one press is not enough. */}
      <Dialog
        open={asking && !!work.giveUp}
        onClose={() => setAsking(false)}
        title="Give up the work in the cloud?"
        testId="cloud-give-up-confirm"
      >
        <p className="text-sm">{work.giveUp} This cannot be undone.</p>
        <div className="mt-3 flex justify-end gap-2">
          <Button onClick={() => setAsking(false)}>Keep it</Button>
          <Button
            variant="danger"
            onClick={() => {
              setAsking(false);
              void act("giveUpCloud");
            }}
          >
            Give it up
          </Button>
        </div>
      </Dialog>
      {/* Open by itself when something was not done or not added: the reason is in it. */}
      <details open={work.tasks.some((t) => t.note)}>
        <summary className="cursor-pointer text-xs">
          {work.tasks.length === 1 ? "1 task" : `${work.tasks.length} tasks`}
        </summary>
        <ul className="mt-1 space-y-0.5" data-testid="cloud-tasks">
          {work.tasks.map((t) => (
            <li key={t.taskId}>
              <span aria-hidden="true">{t.done && !t.note ? "✓" : "·"}</span> {t.title}
              {t.done && !t.note ? <span className="sr-only"> (done)</span> : null}
              {t.note ? ` (${t.note.replace(/\.$/, "")})` : ""}
            </li>
          ))}
        </ul>
        {work.notes.map((n) => (
          <p key={n} className="mt-1 text-xs">
            {n}
          </p>
        ))}
        {work.lastMessage ? (
          <p className="mt-1 whitespace-pre-wrap text-xs" data-testid="cloud-last">
            {work.lastMessage}
          </p>
        ) : null}
      </details>
      {error ? <ErrorBanner message={error} /> : null}
    </section>
  );
}
