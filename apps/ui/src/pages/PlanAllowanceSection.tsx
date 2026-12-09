import { type FormEvent, useEffect, useState } from "react";
import { describeError, isRouteMissing, type PlanAllowanceView } from "../api/client.ts";
import { RouteMissing } from "../components/RouteMissing.tsx";
import { Button, ErrorBanner, Field, INPUT_CLASS } from "../components/ui.tsx";
import { chfInputProblem, chfToMicro, formatAmount } from "../lib/money.ts";
import { useClient } from "../store/context.tsx";

const chf = (n: number) => `CHF ${formatAmount(Math.round(n * 1_000_000))}`;

/**
 * Settings -> Claude subscription allowance (U-052). Claude does not report how much of a plan
 * Forerunner used, so the daemon estimates it against this monthly amount and stops
 * subscription work near it (ADR 0044). 1.0.4 fixed it at the USD 50 default in the installed
 * app. The person enters CHF a month; the daemon converts at its rate of the day and stores USD
 * (`POST /settings/plan-allowance`), in force from the next task. The section says CHF only.
 */
export function PlanAllowanceSection() {
  const client = useClient();
  const [view, setView] = useState<PlanAllowanceView | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState<"planAllowance" | "setPlanAllowance" | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    client.planAllowance(ctrl.signal).then(
      (v) => {
        setView(v);
        setDraft(String(v.chfMonthly));
      },
      (e) => {
        if (ctrl.signal.aborted) return;
        if (isRouteMissing(e)) setMissing("planAllowance");
        else setError(describeError(e));
      },
    );
    return () => ctrl.abort();
  }, [client]);

  // A01 fixup1 (W8j-lce-budgetround): read as every CHF field reads it (`chfToMicro`); more than
  // two decimals is said under the field (before, 160.005 was sent and kept as CHF 160.01).
  const problem = chfInputProblem(draft.replace(/\s/g, ""));
  const micro = problem ? null : chfToMicro(draft.replace(/\s/g, ""));
  const amount = micro === null ? Number.NaN : micro / 1_000_000;
  const valid = draft.trim() !== "" && Number.isFinite(amount) && amount > 0;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid || busy || view?.overridden) return;
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      const next = await client.setPlanAllowance(amount);
      setView(next);
      setDraft(String(next.chfMonthly));
      // l4-cred-engine L4-creds-1 (CE-6): when the raise ended the share's stop, the daemon's
      // line says what the work that waited does now (the person's session goes on).
      const saved = `Saved. Subscription work stops at ${Math.round(next.stopShare * 100)}% of ${chf(next.chfMonthly)} a month, from the next task on.`;
      setSaved(next.changeLine ? `${saved} ${next.changeLine}` : saved);
    } catch (err) {
      if (isRouteMissing(err)) setMissing("setPlanAllowance");
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="rounded border border-neutral-200 p-3 dark:border-neutral-800"
      data-testid="plan-allowance-section"
    >
      <h2 className="font-semibold">Claude subscription allowance</h2>
      <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
        Claude does not tell Forerunner how much of your plan it has used, so Forerunner estimates
        it: what its work would cost at API prices, against this amount a month. Subscription work
        stops near it; an API key takes over when one is saved. Enter what your plan covers: the
        default is set low on purpose, and a Max plan covers much more.
      </p>
      {missing === "planAllowance" ? (
        <RouteMissing route="planAllowance" what="the subscription allowance" />
      ) : view ? (
        <form onSubmit={(e) => void save(e)} className="mt-2 space-y-2">
          {!view.subscription ? (
            <p className="text-sm" data-testid="plan-allowance-no-subscription">
              No Claude subscription is connected. This applies once you add its token under
              Accounts and keys.
            </p>
          ) : null}
          {/* In CHF only (design §5 rule 7; review of later #43: it said "stored as USD 50.00
              at today's rate", and the line above named the default as "USD 50"). */}
          <p className="text-sm" data-testid="plan-allowance-current">
            Now: {chf(view.chfMonthly)} a month{view.origin === "default" ? " (the default)" : ""}.
          </p>
          {view.overridden ? (
            <p
              className="text-sm text-amber-800 dark:text-amber-200"
              data-testid="plan-allowance-overridden"
            >
              The environment variable FORERUNNER_PLAN_USD_MONTHLY sets it on this computer. Remove
              that variable and restart Forerunner to set it here.
            </p>
          ) : null}
          <Field label="CHF per month" hint="API-equivalent usage your plan covers each month.">
            <input
              className={INPUT_CLASS}
              inputMode="decimal"
              value={draft}
              disabled={view.overridden}
              onChange={(e) => {
                setDraft(e.target.value);
                setSaved(null);
              }}
              data-testid="plan-allowance-input"
            />
          </Field>
          {problem ? (
            <p
              className="text-sm text-red-700 dark:text-red-300"
              data-testid="plan-allowance-problem"
            >
              {problem}
            </p>
          ) : null}
          {missing === "setPlanAllowance" ? (
            <RouteMissing route="setPlanAllowance" what="saving the subscription allowance" />
          ) : error ? (
            <ErrorBanner message={error} testId="plan-allowance-error" />
          ) : null}
          {saved ? (
            <output className="block text-sm" data-testid="plan-allowance-saved">
              {saved}
            </output>
          ) : null}
          <Button
            type="submit"
            variant="primary"
            disabled={busy || !valid || view.overridden}
            data-testid="plan-allowance-save"
          >
            {busy ? "Saving…" : "Save"}
          </Button>
        </form>
      ) : error ? (
        <ErrorBanner message={error} testId="plan-allowance-error" />
      ) : (
        <p className="mt-2 text-sm text-neutral-500">Loading…</p>
      )}
    </div>
  );
}
