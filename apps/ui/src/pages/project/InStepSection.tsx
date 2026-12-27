import { useState } from "react";
import { Link } from "react-router";
import { describeError, type ProjectCard } from "../../api/client.ts";
import { ExternalLink } from "../../components/ExternalLink.tsx";
import { Button, ErrorBanner } from "../../components/ui.tsx";
import { relativeTime } from "../../lib/time.ts";
import { refreshProjects, useClient, useUiStore } from "../../store/context.tsx";

type InStep = NonNullable<ProjectCard["inStep"]>;

const LINK = "text-blue-700 hover:underline dark:text-blue-300";

/** "a.html, b.css and 3 more". */
function named(files: readonly string[], max = 4): string {
  const more = files.length - max;
  return more > 0 ? `${files.slice(0, max).join(", ")} and ${more} more` : files.join(", ");
}

/** The one line that says how the two stand; `reason` is the daemon's sentence. */
function headline(v: InStep): string {
  if (v.working) return "Bringing the folder and GitHub in step…";
  if (v.state === "in_step") {
    const but = v.pull || v.asked.length > 0 ? " but for what is listed here" : "";
    return `In step with GitHub${but}, ${v.at ? relativeTime(v.at) : "now"}.`;
  }
  if (v.state === "starting")
    return "The folder and GitHub are brought in step for the first time.";
  if (v.state === "asks") return "Nothing is copied until you answer the question in the Inbox.";
  return v.reason ?? "Not in step with GitHub yet.";
}

/**
 * ADR 0135: how a project's folder and its GitHub repository stand, on the Overview under the
 * folder: when they were last the same, what waits for a review, an answer or a merge, what
 * stays on one side and why, **Bring in step now**, and **Stop keeping in step** (Changes has
 * its Undo).
 */
export function InStepSection({
  projectId,
  inStep: v,
  closed = false,
}: {
  projectId: string;
  inStep: InStep;
  closed?: boolean;
}) {
  const client = useClient();
  const store = useUiStore();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      await refreshProjects(client, store).catch(() => undefined);
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };
  const stop = async () => {
    const r = await client.executeCommands({
      commands: [{ name: "repo.unlink", params: { project: projectId } }],
      wordsUsed: "Stop keeping in step (Overview)",
      source: "ui",
      projectId,
      confirm: "tap",
    });
    if (r.status === "refused") throw new Error(r.reason ?? "Refused.");
  };
  const troubled = v.state === "stopped" || v.state === "waits";
  return (
    <div className="space-y-1" data-testid="in-step">
      <p>
        GitHub:{" "}
        <ExternalLink href={v.repository.url} variant="inline">
          {v.repository.fullName}
        </ExternalLink>
      </p>
      <p
        role="status"
        data-testid="in-step-line"
        className={troubled && !v.working ? "text-amber-800 dark:text-amber-300" : undefined}
      >
        {headline(v)}
        {troubled && v.at ? ` Last in step ${relativeTime(v.at)}.` : ""}
      </p>
      {v.paused && !v.working ? <p data-testid="in-step-paused">{v.paused}</p> : null}
      {v.asked.length > 0 ? (
        <p data-testid="in-step-asked">
          Changed on both sides: {named(v.asked)}.{" "}
          <Link to="/inbox" className={LINK}>
            Choose which version counts
          </Link>
        </p>
      ) : v.state === "asks" ? (
        <p>
          <Link to="/inbox" className={LINK}>
            Open the question
          </Link>
        </p>
      ) : null}
      {v.waiting.length > 0 ? (
        <p data-testid="in-step-waiting">
          Goes to GitHub once the work is accepted: {named(v.waiting)}.
        </p>
      ) : null}
      {v.pull ? (
        <p data-testid="in-step-pull">
          The folder's changes wait on GitHub in{" "}
          <ExternalLink href={v.pull.url} variant="inline">
            pull request #{v.pull.number}
          </ExternalLink>
          .{v.pull.note ? ` ${v.pull.note}` : ""}
        </p>
      ) : null}
      {v.stays.length > 0 ? (
        <details data-testid="in-step-stays">
          <summary>
            {v.stays.length === 1 ? "1 file stays" : `${v.stays.length} files stay`} on one side
          </summary>
          <ul className="ml-4 list-disc">
            {v.stays.slice(0, 100).map((s) => (
              <li key={`${s.side}:${s.file}`}>
                <span className="break-all">{s.file}</span> stays{" "}
                {s.side === "folder" ? "in your folder" : "on GitHub"}: {s.why}.
              </li>
            ))}
          </ul>
          {v.stays.length > 100 ? <p>And {v.stays.length - 100} more.</p> : null}
        </details>
      ) : null}
      {error ? <ErrorBanner message={error} /> : null}
      {closed ? null : (
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={busy || v.working}
            onClick={() => void run(() => client.bringInStep(projectId))}
            data-testid="in-step-now"
          >
            {busy || v.working ? "Bringing in step…" : "Bring in step now"}
          </Button>
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => void run(stop)}
            title="The files stay on both sides. Changes has its Undo"
            data-testid="in-step-stop"
          >
            Stop keeping in step
          </Button>
        </div>
      )}
    </div>
  );
}
