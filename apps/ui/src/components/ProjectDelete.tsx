import { useState } from "react";
import { type CommandResultJson, describeError, type ProjectCard } from "../api/client.ts";
import { useAsync } from "../lib/use-async.ts";
import { refreshProjects, useClient, useUiState, useUiStore } from "../store/context.tsx";
import { Dialog } from "./Dialog.tsx";
import { Button, ErrorBanner } from "./ui.tsx";

/**
 * Deleting and restoring a project (ADR 0095): `project.archive` and `project.restore`, the
 * commands chat and voice use, with the same change log row and undo. This dialog is the
 * confirmation the command asks for, so its button is sent as the tap.
 */

const failed = (r: CommandResultJson): string | null =>
  r.status === "done" ? null : (r.reason ?? `not done (${r.status})`);

export function DeleteProjectDialog({
  project,
  onClose,
  onDeleted,
}: {
  project: Pick<ProjectCard, "id" | "name">;
  onClose: () => void;
  onDeleted?: () => void;
}) {
  const client = useClient();
  const store = useUiStore();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const remove = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await client.executeCommands({
        commands: [{ name: "project.archive", params: { project: project.id } }],
        wordsUsed: `Delete project ${project.name}`,
        source: "ui",
        confirm: "tap",
      });
      const why = failed(r);
      if (why) {
        setError(why);
        return;
      }
      await refreshProjects(client, store);
      onClose();
      onDeleted?.();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={onClose} title={`Delete ${project.name}?`} testId="delete-project-dialog">
      <div className="space-y-3 text-sm">
        <p>
          The project leaves your lists and nothing runs in it any more. Its tasks, costs and
          history are kept, so you can restore it from Deleted projects on the Projects page. Your
          repositories and files are not touched.
        </p>
        {error ? <ErrorBanner message={error} testId="delete-project-error" /> : null}
        <div className="flex gap-2">
          <Button
            variant="danger"
            onClick={() => void remove()}
            disabled={busy}
            data-testid="delete-project-confirm"
          >
            {busy ? "Deleting…" : "Delete project"}
          </Button>
          <Button variant="ghost" onClick={onClose}>
            Keep
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

/** The deleted projects under the cards, each with Restore; nothing is shown while there are none. */
export function DeletedProjects() {
  const client = useClient();
  const store = useUiStore();
  // The list changes exactly when the project list does (a delete, a restore, an undo in chat).
  const projects = useUiState((s) => s.projects);
  const deleted = useAsync((signal) => client.deletedProjects(signal), [client, projects]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const rows = deleted.data ?? [];
  if (rows.length === 0) return null;

  const restore = async (p: ProjectCard) => {
    if (busy) return;
    setBusy(p.id);
    setError(null);
    try {
      const r = await client.executeCommands({
        commands: [{ name: "project.restore", params: { project: p.id } }],
        wordsUsed: `Restore project ${p.name}`,
        source: "ui",
      });
      setError(failed(r));
      await refreshProjects(client, store);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <details className="mt-6 text-sm" data-testid="deleted-projects">
      <summary className="cursor-pointer text-neutral-600 dark:text-neutral-400">
        Deleted projects ({rows.length})
      </summary>
      <ul className="mt-2 space-y-1">
        {rows.map((p) => (
          <li
            key={p.id}
            className="flex items-center gap-2 rounded border border-neutral-200 px-2 py-1 dark:border-neutral-800"
            data-testid="deleted-project"
          >
            <span className="flex-1">{p.name}</span>
            <Button
              onClick={() => void restore(p)}
              disabled={busy !== null}
              data-testid="restore-project"
              aria-label={`Restore ${p.name}`}
            >
              Restore
            </Button>
          </li>
        ))}
      </ul>
      {error ? <ErrorBanner message={error} /> : null}
    </details>
  );
}
