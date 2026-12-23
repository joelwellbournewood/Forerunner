import { type FormEvent, useState } from "react";
import { type ChangeMilestoneInput, describeError } from "../../api/client.ts";
import { MILESTONE_STATUSES, type MilestoneView } from "../../api/contracts.ts";
import { Dialog } from "../../components/Dialog.tsx";
import { Button, ErrorBanner, Field, INPUT_CLASS } from "../../components/ui.tsx";
import { useClient } from "../../store/context.tsx";

/** What the milestone dialog edits: the route's row with the version the change is checked against. */
export interface EditableMilestone {
  id: string;
  name: string;
  targetDate: string | null;
  status: MilestoneView["status"];
  successCriteria: string[];
  version: number;
}

export interface MilestoneForm {
  name: string;
  targetDate: string;
  status: MilestoneView["status"];
  /** One success criterion per line. */
  criteria: string;
  reason: string;
}

export function milestoneFormFor(m: EditableMilestone | null): MilestoneForm {
  return {
    name: m?.name ?? "",
    targetDate: m?.targetDate ?? "",
    status: m?.status ?? "planned",
    criteria: (m?.successCriteria ?? []).join("\n"),
    reason: "",
  };
}

/** A stage's stored state in words. */
const STATUS_WORDS: Record<MilestoneView["status"], string> = {
  planned: "Not begun",
  active: "Going on",
  done: "Done",
  cancelled: "Off the plan",
};

/** The reason sent with a milestone edit whose reason field was left empty (U-010). */
export const DEFAULT_MILESTONE_REASON = "Stage changed in the app";

/**
 * The body `POST /milestones/:id` gets (spec B.5): every editable field with the row's
 * version and the human's reason, or `DEFAULT_MILESTONE_REASON` when they gave none (the
 * daemon keeps a reason on every change). Blank criteria lines are dropped; a blank date is
 * null.
 */
export function milestoneChangeBody(
  m: EditableMilestone,
  form: MilestoneForm,
): ChangeMilestoneInput {
  return {
    version: m.version,
    reason: form.reason.trim() || DEFAULT_MILESTONE_REASON,
    name: form.name.trim(),
    successCriteria: form.criteria
      .split(/\r?\n/)
      .map((c) => c.trim())
      .filter((c) => c !== ""),
    targetDate: form.targetDate.trim() === "" ? null : form.targetDate.trim(),
    status: form.status,
  };
}

/**
 * Change a stage of the plan (a milestone, spec B.5): name, target date, status and success criteria with an
 * optional reason (U-010), posted with the row's version. The daemon's refusal (a stale version, a
 * bad date) stays in the dialog. Mount with `key={milestone.id}` so the form starts from the row.
 */
export function StageDialog({
  milestone,
  onClose,
  onSaved,
}: {
  milestone: EditableMilestone | null;
  onClose: () => void;
  onSaved: (updated: MilestoneView) => void;
}) {
  const client = useClient();
  const [form, setForm] = useState<MilestoneForm>(() => milestoneFormFor(milestone));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const patch = (part: Partial<MilestoneForm>) => setForm((prev) => ({ ...prev, ...part }));
  const ready = form.name.trim() !== "";
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!milestone || busy || !ready) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await client.changeMilestone(
        milestone.id,
        milestoneChangeBody(milestone, form),
      );
      onSaved(updated);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={milestone !== null}
      onClose={onClose}
      title={milestone ? `Change stage: ${milestone.name}` : ""}
      testId="milestone-dialog"
    >
      <form onSubmit={submit} className="space-y-3">
        <Field label="Name">
          <input
            className={INPUT_CLASS}
            value={form.name}
            onChange={(e) => patch({ name: e.target.value })}
            required
            data-testid="milestone-name"
          />
        </Field>
        <Field label="Target date" hint="A calendar date, YYYY-MM-DD; empty for none.">
          <input
            className={INPUT_CLASS}
            value={form.targetDate}
            onChange={(e) => patch({ targetDate: e.target.value })}
            placeholder="YYYY-MM-DD"
            pattern="\d{4}-\d{2}-\d{2}"
            data-testid="milestone-target-date"
          />
        </Field>
        <Field label="Status">
          <select
            className={INPUT_CLASS}
            value={form.status}
            onChange={(e) => patch({ status: e.target.value as MilestoneView["status"] })}
            data-testid="milestone-status"
          >
            {MILESTONE_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_WORDS[s]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Success criteria" hint="One per line.">
          <textarea
            className={INPUT_CLASS}
            rows={3}
            value={form.criteria}
            onChange={(e) => patch({ criteria: e.target.value })}
            data-testid="milestone-criteria"
          />
        </Field>
        <Field label="Reason (optional)" hint={"Your agent reads it with the plan."}>
          <input
            className={INPUT_CLASS}
            value={form.reason}
            onChange={(e) => patch({ reason: e.target.value })}
            autoFocus
            data-testid="milestone-change-reason"
          />
        </Field>
        {error ? <ErrorBanner message={error} /> : null}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            type="submit"
            disabled={busy || !ready}
            data-testid="confirm-milestone"
          >
            {busy ? "Saving\u2026" : "Save"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
