import { type FormEvent, useState } from "react";
import { type CommandResultJson, describeError, type ProjectCard } from "../../api/client.ts";
import { CommandResult } from "../../components/ChangeCardDialog.tsx";
import { Dialog } from "../../components/Dialog.tsx";
import { Button, ErrorBanner, Field, INPUT_CLASS, SegmentedControl } from "../../components/ui.tsx";
import { useClient, useUiState } from "../../store/context.tsx";

/** A repository name from a project's name, as the daemon names it (`repoNameFor`). */
export function repoNameFor(projectName: string): string {
  return projectName
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "")
    .slice(0, 100);
}

/** ADR 0135: a project in the person's own folder that no repository is kept in step with. */
export function ownFolderOnly(p: Pick<ProjectCard, "repos" | "repository" | "folder">): boolean {
  return p.repos?.length === 1 && !p.repository && !!p.folder;
}

/**
 * Create a repository (U-037, ADR 0097): for a project without one, the `repo.create` command
 * that Chat ("create a repository") and the agent's proposal use. The form names the
 * repository (from the project's name), an organization (empty: the GitHub token's own
 * account) and private or public; the daemon answers with the change card (the name, where,
 * private or public), and Yes creates it, pushes the project's folder as the first commit and
 * links it. A public repository is high risk: the card asks for this paired device.
 *
 * ADR 0135: a project in the person's own folder (`ownFolder`) can also take a repository that
 * exists (`repo.link`); either way the folder and the repository are then kept in step.
 */
export function CreateRepoDialog({
  open,
  onClose,
  projectId,
  projectName,
  ownFolder = false,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  projectId: string;
  projectName: string;
  ownFolder?: boolean;
  onCreated: () => void;
}) {
  const client = useClient();
  const desktopDeviceId = useUiState((s) => s.me?.desktopDeviceId ?? null);
  const [name, setName] = useState(() => repoNameFor(projectName));
  const [owner, setOwner] = useState("");
  const [isPrivate, setIsPrivate] = useState(true);
  const [which, setWhich] = useState<"new" | "existing">("new");
  const [existing, setExisting] = useState("");
  const [result, setResult] = useState<CommandResultJson | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<CommandResultJson>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await action();
      setResult(r);
      if (r.status === "done") onCreated();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (which === "existing") {
      // The press is the yes, as with Take it over; the first round asks where it matters.
      void run(() =>
        client.executeCommands({
          commands: [
            { name: "repo.link", params: { project: projectId, repository: existing.trim() } },
          ],
          wordsUsed: "Connect to GitHub (project page)",
          source: "ui",
          projectId,
          confirm: "tap",
        }),
      );
      return;
    }
    void run(() =>
      client.executeCommands({
        commands: [
          {
            name: "repo.create",
            params: {
              project: projectId,
              private: isPrivate,
              ...(name.trim() ? { name: name.trim() } : {}),
              ...(owner.trim() ? { owner: owner.trim() } : {}),
            },
          },
        ],
        wordsUsed: "Create a repository (project page)",
        source: "ui",
        projectId,
      }),
    );
  };

  const confirm = (answer: "yes" | "no") => {
    if (result?.status !== "pending" || !result.pendingId) return;
    const pendingId = result.pendingId;
    if (answer === "no") {
      void run(() => client.confirmCommand(pendingId, { answer: "no" }));
      return;
    }
    void run(() =>
      result.decision === "needs_device"
        ? client.confirmCommand(pendingId, {
            answer: "device",
            ...(desktopDeviceId ? { deviceId: desktopDeviceId } : {}),
          })
        : client.confirmCommand(pendingId, { answer: "tap" }),
    );
  };

  const finish = () => {
    // TM-8 (leftovers7-tailmerge): Preview filed the card in the Inbox; closing the dialog
    // without Yes (×, Escape, Close) answers it No, as the dialog's own No does, so nothing is
    // left open there. Before, the card stayed open for a repository the person walked away
    // from. While Yes is being sent, the answer it gets stands.
    if (result?.status === "pending" && result.pendingId && !busy)
      void client.confirmCommand(result.pendingId, { answer: "no" }).catch(() => undefined);
    setResult(null);
    setError(null);
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={finish}
      title={ownFolder ? "Connect to GitHub" : "Create a repository"}
      testId="create-repo-dialog"
    >
      <div className="space-y-3 text-sm">
        {ownFolder ? (
          <>
            <p className="text-xs text-neutral-600 dark:text-neutral-400">
              {projectName} stays in your folder and the agents go on working there. Work you
              accepted and files you save go to GitHub by themselves, and what is new on GitHub
              comes into the folder. Files whose name says they hold passwords or keys, what your
              .gitignore names and what is in a folder named "Local only" stay on this computer.
            </p>
            {result === null || result.status === "refused" ? (
              <SegmentedControl
                label="Repository"
                value={which}
                onChange={(v) => {
                  setWhich(v);
                  setResult(null);
                  setError(null);
                }}
                options={[
                  { value: "new", label: "Create a new one" },
                  { value: "existing", label: "Use one I have" },
                ]}
              />
            ) : null}
          </>
        ) : (
          <p className="text-xs text-neutral-600 dark:text-neutral-400">
            {projectName} has no repository: its tasks run in the project's folder on this computer,
            without branches, pull requests or reviews on GitHub. This creates a GitHub repository
            with your GitHub token, pushes the project's folder as the first commit and links it, so
            later tasks run on branches with pull requests.
          </p>
        )}
        {result === null || result.status === "refused" ? (
          <form onSubmit={submit} className="space-y-2">
            {which === "existing" ? (
              <Field label="GitHub repository" hint="Its link, or owner/name.">
                <input
                  className={INPUT_CLASS}
                  value={existing}
                  onChange={(e) => setExisting(e.target.value)}
                  required
                  placeholder="https://github.com/org/repo"
                  data-testid="link-repo-name"
                />
              </Field>
            ) : (
              <>
                <Field label="Name">
                  <input
                    className={INPUT_CLASS}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    data-testid="create-repo-name"
                  />
                </Field>
                <Field label="Organization" hint="Leave empty for your own GitHub account.">
                  <input
                    className={INPUT_CLASS}
                    value={owner}
                    onChange={(e) => setOwner(e.target.value)}
                    data-testid="create-repo-owner"
                  />
                </Field>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={isPrivate}
                    onChange={(e) => setIsPrivate(e.target.checked)}
                    data-testid="create-repo-private"
                  />
                  Private
                </label>
              </>
            )}
            {result?.status === "refused" ? (
              <ErrorBanner message={result.reason ?? "Refused."} />
            ) : null}
            {error ? <ErrorBanner message={error} /> : null}
            <div className="flex gap-2">
              <Button
                type="submit"
                variant="primary"
                disabled={busy}
                data-testid="create-repo-preview"
              >
                {which === "existing" ? "Keep them in step" : "Preview"}
              </Button>
              <Button variant="ghost" onClick={finish}>
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <>
            <CommandResult result={result} busy={busy} onConfirm={confirm} onDismiss={finish} />
            {error ? <ErrorBanner message={error} /> : null}
          </>
        )}
      </div>
    </Dialog>
  );
}
