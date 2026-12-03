import { TOGETHER_DOCS_KEPT_BY } from "@forerunner/runtime/sources/repository-words";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import type { ProjectCard } from "../../api/client.ts";
import { ExternalLink } from "../../components/ExternalLink.tsx";
import { RouteMissing } from "../../components/RouteMissing.tsx";
import { Badge, Button, ErrorBanner, Loading } from "../../components/ui.tsx";
import { formatBytes } from "../../lib/format.ts";
import { formatDateTime } from "../../lib/time.ts";
import { useAsync } from "../../lib/use-async.ts";
import { useClient } from "../../store/context.tsx";
import { TakeOverTryAgain } from "./TakeOverTryAgain.tsx";

/**
 * Docs tab (spec G.5): the standard doc set with the critic's drift check and a reader. A line
 * about the repository's project comes first (L4-github-102: after a take-over whose docs pull
 * request could not be opened, GitHub still names the other project), so "8 of 8 present" is
 * never read as the take-over having landed.
 */
export function DocsTab({ projectId, project }: { projectId: string; project?: ProjectCard }) {
  const client = useClient();
  const docs = useAsync((signal) => client.docs(projectId, signal), [client, projectId]);
  // w8-shared-repo (W8c-left-14): `?doc=<path>` opens that doc (the Overview's decision record
  // link), and the decision records the app keeps are listed under the doc set, as the
  // decisions route lists them (decision-views.ts decisionRecords: the first docs root wins on
  // a name; the doc route opens it from the same root).
  const [params, setParams] = useSearchParams();
  const asked = params.get("doc");
  const [selected, setSelected] = useState<string | null>(asked);
  useEffect(() => {
    if (asked) setSelected(asked);
  }, [asked]);
  const decisions = useAsync((signal) => client.decisions(projectId, signal), [client, projectId]);
  const records = (decisions.data ?? []).filter(
    (d): d is typeof d & { path: string } => d.kind === "record" && !!d.path,
  );
  const close = () => {
    setSelected(null);
    if (asked)
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete("doc");
          return next;
        },
        { replace: true },
      );
  };
  // L4e-left-1: what Try again opened, kept once the line it stood beside is gone.
  const [reopened, setReopened] = useState<string | null>(null);
  const content = useAsync(
    (signal) => (selected ? client.doc(projectId, selected, signal) : Promise.resolve(null)),
    [client, projectId, selected],
  );

  if (docs.routeMissing) return <RouteMissing route="docs" what="the project's docs" />;
  if (docs.loading && !docs.data) return <Loading what="docs" />;
  if (docs.error && !docs.data) return <ErrorBanner message={docs.error} onRetry={docs.reload} />;
  const rows = docs.data ?? [];
  const present = rows.filter((d) => d.exists).length;
  const drifted = rows.filter((d) => d.drift).length;

  // L4e-left-4 (the session lead's decision of 2026-11-23): Docs shows only a take-over's
  // outcome line (its docs pull request could not be opened), with its Try again (L4e-left-1);
  // OR-07's offer ("o/kite is also the Forerunner project ...") stays on the Overview with its
  // Take it over, and is not repeated here (design §5 rule 10).
  const outcome =
    project?.repositoryElsewhere?.outcome === "took_over_no_pull_request"
      ? project.repositoryElsewhere
      : null;
  const repositoryLine = outcome?.text ?? null;
  // W8a-left-4 (c): a together project's docs are the other Forerunner's (its rows say so);
  // only its status is its own.
  const keptBy =
    project?.repositoryElsewhere?.kind === "together"
      ? TOGETHER_DOCS_KEPT_BY
      : "Kept by the agent; on a task with a full review the critic also checks they match the work.";

  return (
    <div className="space-y-3" data-testid="docs">
      {repositoryLine ? (
        <p className="text-sm" data-testid="docs-repository-line">
          {repositoryLine}
        </p>
      ) : null}
      {outcome?.tryAgainLine ? (
        <TakeOverTryAgain
          projectId={projectId}
          line={outcome.tryAgainLine}
          testId="docs-try-again"
          onOpened={setReopened}
        />
      ) : null}
      {reopened && !outcome ? (
        <p className="text-sm" data-testid="docs-try-again-opened" role="status">
          {reopened}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge testId="docs-present">
          {present} of {rows.length} present
        </Badge>
        {/* W15-40: no zero count (design §5): the badge only when a doc drifted. */}
        {drifted > 0 ? (
          <Badge tone="warn" testId="docs-drift">
            {drifted} drifted
          </Badge>
        ) : null}
        <span className="text-xs text-neutral-500" data-testid="docs-kept-by">
          {keptBy}
        </span>
        <Button variant="ghost" className="ml-auto" onClick={docs.reload}>
          Refresh
        </Button>
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-neutral-500">
          No docs yet; the agent writes them from the brief.
        </p>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-neutral-500">
            <tr>
              <th className="py-1 pr-2">Doc</th>
              <th className="py-1 pr-2">Path</th>
              <th className="py-1 pr-2">State</th>
              <th className="py-1 pr-2">Size</th>
              <th className="py-1">Updated</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((d) => (
              <tr
                key={d.path}
                className="border-t border-neutral-100 dark:border-neutral-800"
                data-testid="doc-row"
                data-path={d.path}
                data-drift={d.drift ? "true" : "false"}
              >
                <td className="py-1 pr-2">
                  {d.exists ? (
                    <button
                      type="button"
                      className="text-blue-700 hover:underline dark:text-blue-300"
                      onClick={() => setSelected(d.path)}
                      data-testid="doc-open"
                    >
                      {d.title}
                    </button>
                  ) : (
                    d.title
                  )}
                </td>
                <td className="py-1 pr-2 font-mono text-xs">{d.path}</td>
                <td className="py-1 pr-2">
                  {!d.exists && d.pullRequest ? <Badge tone="warn">in a pull request</Badge> : null}
                  {/* C2-left-13: a together project's doc is the other's, never "missing" here. */}
                  {/* W8e-left-78 (b): nor the Status row before its first write (`notYet`). */}
                  {!d.exists && !d.pullRequest && !d.notWrittenHere && !d.notYet ? (
                    <Badge tone="bad">missing</Badge>
                  ) : null}
                  {d.exists && d.drift ? (
                    <Badge tone="warn" title={d.note}>
                      drift
                    </Badge>
                  ) : null}
                  {d.exists && !d.drift ? <Badge tone="good">current</Badge> : null}
                  {d.note ? <span className="ml-1 text-xs text-neutral-500">{d.note}</span> : null}
                  {/* W8e-left-78 (b): the Status row's issue on GitHub opens there. */}
                  {d.issue ? (
                    <ExternalLink
                      href={d.issue.url}
                      variant="inline"
                      className="ml-1 text-xs"
                      testId="doc-issue-link"
                    >
                      Open on GitHub
                    </ExternalLink>
                  ) : null}
                  {!d.exists && d.pullRequest ? (
                    <ExternalLink
                      href={d.pullRequest.url}
                      variant="inline"
                      className="ml-1 text-xs"
                      testId="doc-pr-link"
                    >
                      Open pull request #{d.pullRequest.number}
                    </ExternalLink>
                  ) : null}
                </td>
                <td className="py-1 pr-2">{d.exists ? formatBytes(d.sizeBytes) : "—"}</td>
                <td className="py-1 text-neutral-600 dark:text-neutral-400">
                  {formatDateTime(d.updatedAt)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {records.length > 0 ? (
        <p className="text-sm" data-testid="doc-records">
          {"Decision records: "}
          {records.map((r, i) => (
            <span key={r.id}>
              {i > 0 ? ", " : ""}
              <button
                type="button"
                className="text-blue-700 hover:underline dark:text-blue-300"
                onClick={() => setSelected(r.path)}
                data-testid="doc-record-open"
                data-path={r.path}
              >
                {r.question}
              </button>{" "}
              <span className="font-mono text-xs text-neutral-500">({r.path})</span>
            </span>
          ))}
        </p>
      ) : null}
      {selected ? (
        <section
          className="rounded border border-neutral-200 p-3 dark:border-neutral-800"
          data-testid="doc-content"
          aria-label={`Document ${selected}`}
        >
          <div className="flex items-center gap-2">
            <code className="text-xs">{selected}</code>
            {content.data ? (
              <span className="text-xs text-neutral-500">
                updated {formatDateTime(content.data.updatedAt)}
              </span>
            ) : null}
            <Button variant="ghost" className="ml-auto" onClick={close}>
              Close
            </Button>
          </div>
          {content.loading && !content.data ? <Loading what="document" /> : null}
          {content.error ? <ErrorBanner message={content.error} onRetry={content.reload} /> : null}
          {content.data ? (
            <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap rounded bg-neutral-50 p-2 text-xs dark:bg-neutral-900">
              {content.data.content}
            </pre>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
