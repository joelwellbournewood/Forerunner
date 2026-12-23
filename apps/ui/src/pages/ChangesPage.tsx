import { useState } from "react";
import { Link } from "react-router";
import { type ChangeLogView, type CommandResultJson, describeError } from "../api/client.ts";
import { CommandResult } from "../components/ChangeCardDialog.tsx";
import { RouteMissing } from "../components/RouteMissing.tsx";
import { Badge, Button, ErrorBanner, INPUT_CLASS, Loading, type Tone } from "../components/ui.tsx";
import { withoutUndoWord } from "../lib/plain-words.ts";
import { formatDateTime } from "../lib/time.ts";
import { useAsync } from "../lib/use-async.ts";
import { useClient, useUiState } from "../store/context.tsx";

/**
 * What Undo can do for a row, from the view (later #36, U-061): "Can be undone" only when the
 * daemon says the Undo would work now (`undoable`, which already weighs the window and each
 * command's own check), "Undone", "Reverted" (a timed change that went back by itself), else
 * "Cannot be undone". Before, the badge showed the stored `undo_state`, so a row whose Undo the
 * daemon refused ("Cannot be undone now: …") still read "undoable". A row that is itself an
 * Undo ("Undone: quiet hours is back to off.") has no badge: "Cannot be undone" with no reason
 * read like a refusal of something the person never asked.
 */
export function undoBadge(
  c: Pick<ChangeLogView, "undoable" | "undoState"> & { commands?: unknown[] },
): {
  label: string;
  tone: Tone;
} | null {
  const names = c.commands ? commandNames(c.commands) : [];
  if (!c.undoable && names.length > 0 && names.every((n) => n === "undo")) return null;
  // "Put it back" and "Take this work out" on the task undo each other.
  // A stage is changed back where it was changed.
  if (names.some((n) => ["task.take_out", "task.put_back", "milestone.change"].includes(n)))
    return null;
  if (c.undoable) return { label: "Can be undone", tone: "good" };
  if (c.undoState === "undone") return { label: "Undone", tone: "info" };
  if (c.undoState === "expired") return { label: "Reverted", tone: "neutral" };
  return { label: "Cannot be undone", tone: "warn" };
}

/**
 * The channels in which a person says words (design §5 rule 11): "Said:" shows what they said
 * there. A click in the app (`ui`, the palette) carries the button's words, which nobody said
 * (later #90: 'Said: "Settings: Quiet hours to from 12:00 to 18:00"').
 */
const SAID_SOURCES = new Set<ChangeLogView["source"]>(["chat", "voice", "email"]);

/** The command names of a change log row (the daemon stores `{ name, params }` objects). */
export function commandNames(commands: unknown[]): string[] {
  return commands.map((c) => {
    if (typeof c === "string") return c;
    if (c && typeof c === "object" && typeof (c as { name?: unknown }).name === "string") {
      return (c as { name: string }).name;
    }
    return "?";
  });
}

/**
 * Where a change came from, as a person says it (W15-48, design §5: never the stored "ui" or
 * "palette"): a click or the palette in the app, chat, voice or email.
 */
export function sourceWords(source: ChangeLogView["source"]): string {
  if (source === "chat") return "Chat";
  // d1109-selftasks-chat (SC-7): the agent's own fix of its task list during a session.
  if (source === "session") return "In a session";
  if (source === "voice") return "Voice";
  if (source === "email") return "Email";
  return "In the app";
}

/**
 * Change log (spec Q.10, Q.11): every change with who asked, the words used, what changed (the
 * sentence) and a one-click undo while it is still reversible. The same rows come from the UI,
 * chat, voice and email; only `source` and the words differ. W15-48: a row shows no command
 * name ("task.transition"), no "before / after" and no JSON; the stored commands and before
 * and after stay in the change log for the Undo and the API (GET /changes).
 */
export function ChangesPage() {
  const client = useClient();
  const { projects, me } = useUiState((s) => s);
  const [projectId, setProjectId] = useState("");
  const [onlyUndoable, setOnlyUndoable] = useState(false);
  const changes = useAsync(
    (signal) =>
      client.changes(
        { projectId: projectId || undefined, undoable: onlyUndoable, limit: 200 },
        signal,
      ),
    [client, projectId, onlyUndoable],
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  // An undo that raises a limit waits for its confirmation like the change itself (U-057).
  const [asking, setAsking] = useState<CommandResultJson | null>(null);
  const desktopDeviceId = useUiState((s) => s.me?.desktopDeviceId ?? null);
  // W15-36 (design §5 rule 3, never an id): the project and the person in words, from the view
  // (a removed project reads "<name> (removed)" and has no link: it opened the project's page as
  // if it were there), else from the store; a row with neither shows no project.
  const projectOf = (c: ChangeLogView): { name: string; removed: boolean } | null => {
    if (!c.projectId) return null;
    if (c.projectRemoved) return c.projectName ? { name: c.projectName, removed: true } : null;
    const name = projects.find((p) => p.id === c.projectId)?.name ?? c.projectName ?? null;
    return name ? { name, removed: false } : null;
  };
  const whoOf = (c: ChangeLogView): string =>
    // l4-selftasks-carried (L4f-left-4): the agent's fixes with a change the person named, on
    // one card and one yes, name both.
    (c.byYouAndAgent
      ? `${c.humanName ?? me?.name ?? "you"} and ${c.agentName ?? "the agent"}`
      : null) ??
    // d1109-selftasks-chat (SC-7): the agent's own change names the agent, never the person.
    // One it made on the person's own line says who asked for it.
    (c.byAgent
      ? `${c.agentName ?? "the agent"}${c.askedByYou ? `, asked by ${c.humanName ?? me?.name ?? "you"}` : ""}`
      : null) ??
    c.humanName ??
    (c.humanId && me && c.humanId === me.id ? me.name : null) ??
    (c.humanId ? "another person" : (c.agentName ?? "the agent"));

  /** What an undo or its confirmation answered, as the page says it (U-061: never "Undone" for nothing). */
  const show = (r: CommandResultJson) => {
    setAsking(r.status === "pending" ? r : null);
    if (r.status === "done" || r.status === "partial") setNote(r.sentence ?? "Undone.");
    else if (r.status === "cancelled") setNote("Undo cancelled. Nothing changed.");
    else if (r.status === "refused") setError(`Not undone: ${r.reason ?? "refused"}.`);
  };

  const undo = async (id: string) => {
    if (busy) return;
    setBusy(id);
    setError(null);
    setNote(null);
    try {
      show(await client.undoChange(id));
      changes.reload();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(null);
    }
  };

  // Yes, or this PC for a high-risk undo (ADR 0030: the daemon checks the device row); No cancels.
  const answer = async (yes: boolean) => {
    if (busy || asking?.status !== "pending" || !asking.pendingId) return;
    const pendingId = asking.pendingId;
    setBusy(pendingId);
    setError(null);
    try {
      const r = await client.confirmCommand(
        pendingId,
        !yes
          ? { answer: "no" }
          : asking.decision === "needs_device"
            ? { answer: "device", ...(desktopDeviceId ? { deviceId: desktopDeviceId } : {}) }
            : { answer: "tap" },
      );
      show(r);
      changes.reload();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section aria-labelledby="changes-title" className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h1 id="changes-title" className="text-xl font-semibold">
          Changes
        </h1>
        <label className="ml-auto flex items-center gap-1 text-sm">
          <input
            type="checkbox"
            checked={onlyUndoable}
            onChange={(e) => setOnlyUndoable(e.target.checked)}
            data-testid="changes-undoable"
          />
          Only what can be undone
        </label>
        <select
          className={`${INPUT_CLASS} w-auto`}
          value={projectId}
          onChange={(e) => setProjectId(e.target.value)}
          aria-label="Project"
          data-testid="changes-project"
        >
          <option value="">all projects</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <Button variant="ghost" onClick={changes.reload}>
          Refresh
        </Button>
      </div>
      <p className="text-xs text-neutral-500">
        Changes to projects, tasks, settings and limits, made here, in chat, by voice or by email:
        who asked, the words used, what changed, and Undo while it is still reversible.
      </p>
      {changes.routeMissing ? <RouteMissing route="changes" what="the change log" /> : null}
      {changes.loading && !changes.data ? <Loading what="change log" /> : null}
      {changes.error && !changes.routeMissing && !changes.data ? (
        <ErrorBanner message={changes.error} onRetry={changes.reload} />
      ) : null}
      {error ? <ErrorBanner message={error} testId="changes-error" /> : null}
      {note ? (
        <output className="block text-sm" data-testid="changes-note">
          {note}
        </output>
      ) : null}
      {asking ? (
        <div
          className="rounded border border-amber-300 p-3 dark:border-amber-700"
          data-testid="changes-undo-pending"
        >
          {/* W15-34: the undo's one-line question (its read-back), the same words the Inbox
              and Home show for it; not the change card's risk, scope and "no undo" rows. */}
          <CommandResult
            result={{ ...asking, card: null }}
            busy={busy !== null}
            onConfirm={(a) => void answer(a === "yes")}
            onDismiss={() => setAsking(null)}
          />
        </div>
      ) : null}
      {changes.data && changes.data.length === 0 ? (
        <p className="text-sm text-neutral-500" data-testid="changes-empty">
          No changes yet.
        </p>
      ) : null}
      <ul className="space-y-2" data-testid="changes">
        {(changes.data ?? []).map((c) => (
          <li
            key={c.id}
            className="rounded border border-neutral-200 p-3 text-sm dark:border-neutral-800"
            data-testid="change"
            data-change-id={c.id}
            data-source={c.source}
            data-undo-state={c.undoState}
          >
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="info" testId="change-source">
                {sourceWords(c.source)}
              </Badge>
              {(() => {
                const project = projectOf(c);
                if (!project || !c.projectId) return null;
                return project.removed ? (
                  <span
                    className="text-neutral-600 dark:text-neutral-400"
                    data-testid="change-project"
                  >
                    {project.name}
                  </span>
                ) : (
                  <Link
                    to={`/projects/${encodeURIComponent(c.projectId)}`}
                    className="text-blue-700 hover:underline dark:text-blue-300"
                    data-testid="change-project"
                  >
                    {project.name}
                  </Link>
                );
              })()}
              {(() => {
                const badge = undoBadge(c);
                return badge ? (
                  <Badge tone={badge.tone} testId="change-undo-state">
                    {badge.label}
                  </Badge>
                ) : null;
              })()}
              <span className="ml-auto text-xs text-neutral-500">
                {whoOf(c)} · {formatDateTime(c.createdAt)}
              </span>
            </div>
            <p className="mt-2 font-medium" data-testid="change-sentence">
              {/* Design §5 rule 6: the Undo is the button below, never "Undo." as text. */}
              {withoutUndoWord(c.sentence).text}
            </p>
            {c.wordsUsed && SAID_SOURCES.has(c.source) ? (
              <p
                className="text-xs text-neutral-600 dark:text-neutral-400"
                data-testid="change-words"
              >
                Said: “{c.wordsUsed}”
              </p>
            ) : null}
            {c.expiresAt ? (
              <p className="text-xs text-neutral-500">Reverts at {formatDateTime(c.expiresAt)}</p>
            ) : null}
            {c.undoneAt ? (
              <p className="text-xs text-neutral-500">Undone {formatDateTime(c.undoneAt)}</p>
            ) : null}
            {c.undoable ? (
              <div className="mt-2">
                <Button
                  onClick={() => void undo(c.id)}
                  disabled={busy !== null}
                  data-testid="change-undo"
                >
                  Undo
                </Button>
              </div>
            ) : c.undoBlockedReason ? (
              <p
                className="mt-2 text-xs text-neutral-600 dark:text-neutral-400"
                data-testid="change-undo-blocked"
              >
                Cannot be undone now: {c.undoBlockedReason}.
              </p>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
