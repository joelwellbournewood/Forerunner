import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { describeError, type IntakeStatusView } from "../../api/client.ts";
import { Button, buttonClassName } from "../../components/ui.tsx";
import { useAsync } from "../../lib/use-async.ts";
import { useClient, useUiState } from "../../store/context.tsx";

/** Names that keep their capital after the colon ("Planning failed: Claude did not answer."). */
const NAME_FIRST = /^(Claude|Forerunner|Docker|GitHub|Anthropic)\b/;

/**
 * While the plan is drafted (later #30): how long it usually takes, so 40 seconds of "Drafting…"
 * is not read as stuck (the live runs took about 42 s).
 */
export const DRAFTING_WORDS =
  "Drafting the plan from your brief… This usually takes about a minute, then it waits in your Inbox for you to approve.";

/** "Planning failed: <reason in words>." in one line (design §3.3, §5). */
export function planningFailedLine(reason: string | null | undefined): string {
  const r = (reason ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.\s]+$/, "");
  if (!r) return "Planning failed.";
  const lowered =
    NAME_FIRST.test(r) || /^[A-Z]{2}/.test(r) ? r : r.charAt(0).toLowerCase() + r.slice(1);
  return `Planning failed: ${lowered}.`;
}

/** How often the page looks again while the plan is being drafted. */
export const INTAKE_POLL_MS = 3000;

/**
 * The project's plan from its brief, as the project page and the Start dialog read it
 * (U-046): `GET /projects/:id/intake`, read again every `pollMs` while it is being drafted, so
 * "drafting" turns into "waits in the Inbox" or "failed" without a reload. Null until the
 * first answer, and when the daemon cannot say.
 */
export function useIntakeStatus(
  projectId: string,
  opts: { enabled?: boolean; pollMs?: number } = {},
) {
  const client = useClient();
  const enabled = opts.enabled ?? true;
  const pollMs = opts.pollMs ?? INTAKE_POLL_MS;
  const status = useAsync<IntakeStatusView | null>(
    (signal) => (enabled ? client.intakeStatus(projectId, signal) : Promise.resolve(null)),
    [client, projectId, enabled],
  );
  const { reload, data } = status;
  // Every answer (a new object, even when it says "drafting" again) arms the next read.
  useEffect(() => {
    if (data?.state !== "drafting") return;
    const t = setTimeout(reload, pollMs);
    return () => clearTimeout(t);
  }, [data, reload, pollMs]);
  // The project changed (the store reads its card again on every `project.changed`): read the
  // plan again, as Summary does. U-078: a plan that waited for a Claude credential is drafted by
  // itself once a new key is saved or the limit resets, and the page follows without a reload.
  const card = useUiState((s) => s.projects.find((p) => p.id === projectId) ?? null);
  const seen = useRef(card);
  useEffect(() => {
    if (seen.current === card) return;
    seen.current = card;
    if (enabled) reload();
  }, [card, reload, enabled]);
  return status;
}

/**
 * The plan from the project's brief, above the tabs (U-046): being drafted, waiting in the
 * Inbox, or failed with what went wrong and a Retry (`POST /projects/:id/intake/retry`).
 * Before, a failed intake was invisible: no card, no error, no retry. Nothing is shown when
 * no plan was asked for, or once it was answered.
 */
export function IntakeBanner({ projectId, pollMs }: { projectId: string; pollMs?: number }) {
  const client = useClient();
  const status = useIntakeStatus(projectId, pollMs === undefined ? {} : { pollMs });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const noModel = useUiState((s) => s.me?.provider === null);
  const view = status.data;
  if (!view) return null;

  const retry = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const next = await client.retryIntake(projectId);
      status.setData(() => next);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  };

  const box = "mb-3 rounded border p-2 text-sm";
  if (view.state === "drafting")
    return (
      <output
        className={`${box} block border-blue-200 bg-blue-50 text-blue-900 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-200`}
        data-testid="intake-banner"
        data-state="drafting"
      >
        {DRAFTING_WORDS}
      </output>
    );
  if (view.state === "pending")
    return (
      <div
        className={`${box} flex flex-wrap items-center gap-2 border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100`}
        data-testid="intake-banner"
        data-state="pending"
      >
        Waiting for you: approve the plan.
        {/* U-111 (W8j-lce-plan-answer): the one place the Overview shows the plan, and its
            button opens the plan's card (before: "Open" to the whole Inbox, and the Overview's
            Needs you showed the same card again with Answer). */}
        <Link
          to={view.requestId ? `/inbox#card-${encodeURIComponent(view.requestId)}` : "/inbox"}
          className={buttonClassName("primary")}
          data-testid="intake-open"
        >
          Open the plan
        </Link>
      </div>
    );
  // Design §3.3: a rejected plan says so, and a new one can be drafted from the brief. Without a
  // Claude credential (`/me.provider` null) the retry is refused, so the button connects Claude.
  const retryButton = (label: string, busyLabel: string) =>
    noModel ? (
      <Link
        to="/setup"
        className={`${buttonClassName("primary")} mt-2`}
        data-testid="intake-connect"
      >
        Connect Claude
      </Link>
    ) : (
      <Button
        className="mt-2"
        variant="primary"
        onClick={() => void retry()}
        disabled={busy}
        data-testid="intake-retry"
      >
        {busy ? busyLabel : label}
      </Button>
    );
  if (view.state === "rejected")
    return (
      <div
        className={`${box} border-neutral-300 bg-neutral-50 text-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100`}
        data-testid="intake-banner"
        data-state="rejected"
      >
        <p>You rejected the plan. Nothing from it was written.</p>
        <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
          Draft a new plan: the agent drafts one again from your brief for you to approve.
        </p>
        {error ? (
          <p className="mt-1" data-testid="intake-retry-error">
            {error}
          </p>
        ) : null}
        {retryButton("Draft a new plan", "Drafting…")}
      </div>
    );
  // U-078: planning met a refused or resting Claude credential. It waits and is drafted by
  // itself once the credential serves: no Try again, which cannot work while it waits; a
  // refused one links to where a new key is saved.
  if (view.state === "waiting")
    return (
      <div
        className={`${box} flex flex-wrap items-center gap-2 border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100`}
        data-testid="intake-banner"
        data-state="waiting"
      >
        <span data-testid="intake-wait">
          {view.wait?.text ?? "Planning waits for a Claude credential."}
        </span>
        {view.wait?.save ? (
          <Link
            to={view.wait.save.to}
            className={buttonClassName("primary")}
            data-testid="intake-save-key"
          >
            {view.wait.save.label}
          </Link>
        ) : null}
      </div>
    );
  if (view.state === "failed")
    return (
      <div
        role="alert"
        className={`${box} border-red-300 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-100`}
        data-testid="intake-banner"
        data-state="failed"
      >
        {/* Design §3.3: one line, "Planning failed: <reason in words>. [Try again]". */}
        <p className="font-medium" data-testid="intake-error">
          {planningFailedLine(view.error)}
        </p>
        {error ? (
          <p className="mt-1" data-testid="intake-retry-error">
            {error}
          </p>
        ) : null}
        {retryButton("Try again", "Trying again…")}
      </div>
    );
  // w8f-journey (W8e-left-42): the latest brief added nothing new, because this project's tasks,
  // another Forerunner's announced work or GitHub already hold all of it. Said in the daemon's
  // sentence, naming whose work holds it; no failure (before: "Planning failed: Claude's plan was
  // missing its tasks." with Try again, which planned the same again). w8g-journey-tail
  // (W8f-left-42): with Close, which the daemon records (`POST /projects/:id/intake/close`), so
  // the line stays away on every tab and after a restart; before, it stood above every tab until
  // the next brief. A later brief's own line shows again.
  if (view.state === "nothing_new" && view.note && !view.closed) {
    const close = async () => {
      if (busy) return;
      setBusy(true);
      setError(null);
      try {
        const next = await client.closeIntakeNote(projectId);
        status.setData(() => next);
      } catch (err) {
        setError(describeError(err));
      } finally {
        setBusy(false);
      }
    };
    return (
      <output
        className={`${box} flex flex-wrap items-center gap-2 border-neutral-300 bg-neutral-50 text-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100`}
        data-testid="intake-banner"
        data-state="nothing_new"
      >
        <span className="flex-1" data-testid="intake-note">
          {view.note}
        </span>
        <Button onClick={() => void close()} disabled={busy} data-testid="intake-close">
          Close
        </Button>
        {error ? (
          <span className="w-full" data-testid="intake-close-error">
            {error}
          </span>
        ) : null}
      </output>
    );
  }
  return null;
}
