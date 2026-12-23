import { defaultAgentName } from "@forerunner/runtime/daemon/agent-name-words";
import {
  DOCKER_DESKTOP_URL,
  type SandboxStatusView,
  sandboxNextStep,
  sizeWords,
} from "@forerunner/runtime/sandbox/readiness-types";
import { type ClipboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import {
  describeError,
  isRouteMissing,
  type SetupCheckView,
  type SetupStatusView,
} from "../api/client.ts";
import { ExternalLink } from "../components/ExternalLink.tsx";
import { Button, ErrorBanner, INPUT_CLASS, Loading } from "../components/ui.tsx";
import { formatUsd } from "../lib/money.ts";
import { refreshIdentity, useClient, useUiState, useUiStore } from "../store/context.tsx";

/**
 * The setup assistant (ADR 0092): the first thing a new install shows. The human pastes the
 * Anthropic key (or Claude subscription token) and the GitHub token into the app; the daemon
 * checks each one the moment it is pasted, with the same checks as `fr setup`, and stores it in
 * the OS keychain only when it passes. Nothing here keeps a value after it is sent: the field
 * is cleared on success and the daemon never sends a value back.
 */

const STEPS = ["Welcome", "Claude", "GitHub", "Done"] as const;
type Step = (typeof STEPS)[number];

/** The browser's own time zone, the default for a fresh install whose daemon says UTC. */
function localTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

/**
 * The steps along the top. A step behind the current one reads "✓" only when it was done; a
 * step passed with "Skip for now" (no Claude key, no GitHub token) reads "skipped" (walk
 * first-project 04: "✓ Claude ✓ GitHub" after skipping both).
 */
function StepDots({ step, skipped }: { step: Step; skipped: ReadonlySet<Step> }) {
  const at = STEPS.indexOf(step);
  return (
    <ol className="flex items-center gap-2 text-xs" aria-label="Setup steps">
      {STEPS.map((s, i) => (
        <li
          key={s}
          aria-current={i === at ? "step" : undefined}
          className={`rounded-full px-2 py-0.5 ${
            i === at
              ? "bg-blue-600 text-white"
              : i < at && !skipped.has(s)
                ? "bg-green-100 text-green-900 dark:bg-green-950 dark:text-green-200"
                : "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300"
          }`}
          data-testid={`setup-step-${s}`}
        >
          {i < at && !skipped.has(s) ? "✓ " : ""}
          {s}
          {i < at && skipped.has(s) ? " (skipped)" : ""}
        </li>
      ))}
    </ol>
  );
}

function CheckResult({ result }: { result: SetupCheckView | null }) {
  if (!result) return null;
  // When a saved key is used (U-049): a replaced key at once; the first key of its kind once
  // the background service restarts, which finishing or leaving the assistant does.
  const inUse = result.ok
    ? result.status.restartNeeded
      ? "Forerunner restarts its background service once when you finish or leave this assistant, and uses it from then on."
      : "In use from the next request. No restart needed."
    : null;
  return (
    <div
      role="status"
      data-testid="setup-check-result"
      className={`rounded border px-3 py-2 text-sm ${
        result.ok && !result.problems.length
          ? "border-green-300 bg-green-50 text-green-900 dark:border-green-800 dark:bg-green-950 dark:text-green-200"
          : "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200"
      }`}
    >
      <p className="font-medium">
        {result.ok ? "✓ " : ""}
        {result.summary}
      </p>
      {result.problems.length ? (
        <ul className="mt-1 list-disc pl-5">
          {result.problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      ) : null}
      {result.repos?.length ? <ReachableRepos repos={result.repos} /> : null}
      {inUse ? (
        <p className="mt-1" data-testid="setup-in-use">
          {inUse}
        </p>
      ) : null}
    </div>
  );
}

const ACCESS_LABEL = {
  write: "read and write",
  read: "read only",
  admin: "admin (more than needed)",
} as const;
/** Repositories listed at most; the rest are counted. */
const REPOS_SHOWN = 20;

/** The repositories a GitHub token reaches, with its access to each (U-051). */
function ReachableRepos({ repos }: { repos: NonNullable<SetupCheckView["repos"]> }) {
  const shown = repos.slice(0, REPOS_SHOWN);
  return (
    <div className="mt-2" data-testid="setup-github-repos">
      <p className="font-medium">Repositories this token reaches:</p>
      <ul className="mt-1 pl-1">
        {shown.map((r) => (
          <li key={r.fullName}>
            <span className="font-mono">{r.fullName}</span>: {ACCESS_LABEL[r.access]}
          </li>
        ))}
      </ul>
      {repos.length > shown.length ? <p>and {repos.length - shown.length} more</p> : null}
    </div>
  );
}

/**
 * One paste box: a password field, a Paste button (the clipboard, when the webview allows it)
 * and a check that runs by itself right after a paste.
 */
function SecretBox({
  label,
  placeholder,
  busy,
  onCheck,
  testId,
}: {
  label: string;
  placeholder: string;
  busy: boolean;
  onCheck: (value: string) => void;
  testId: string;
}) {
  const [value, setValue] = useState("");
  const [shown, setShown] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const submit = (v: string) => {
    const trimmed = v.trim();
    if (!trimmed || busy) return;
    // A value split by a line break or a space (copied from a wrapped e-mail or document) is
    // never sent; the hint says so without showing it (U-053). The daemon refuses it as well.
    if (/\s/.test(trimmed)) {
      setValue("");
      setHint(
        `It has ${/[\r\n]/.test(trimmed) ? "a line break" : "a space"} inside, so it was not checked or saved. Copy it again in one piece, from the page that shows it, and paste it.`,
      );
      return;
    }
    setHint(null);
    onCheck(trimmed);
    setValue("");
  };
  const pasteFromClipboard = async () => {
    setHint(null);
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim()) submit(text);
      else setHint("The clipboard is empty. Copy the key first.");
    } catch {
      setHint("Click in the box and press Ctrl+V to paste.");
      input.current?.focus();
    }
  };
  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData("text");
    if (text.trim()) {
      e.preventDefault();
      submit(text);
    }
  };
  return (
    <div className="space-y-2">
      <label className="block text-sm font-medium" htmlFor={`${testId}-input`}>
        {label}
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          id={`${testId}-input`}
          ref={input}
          data-testid={`${testId}-input`}
          type={shown ? "text" : "password"}
          autoComplete="off"
          spellCheck={false}
          placeholder={placeholder}
          value={value}
          disabled={busy}
          onChange={(e) => setValue(e.target.value)}
          onPaste={onPaste}
          onKeyDown={(e) => {
            if (e.key === "Enter") submit(value);
          }}
          className={`${INPUT_CLASS} min-w-0 flex-1 font-mono`}
        />
        <Button onClick={() => setShown((s) => !s)} disabled={busy} aria-pressed={shown}>
          {shown ? "Hide" : "Show"}
        </Button>
        <Button onClick={pasteFromClipboard} disabled={busy} data-testid={`${testId}-paste`}>
          Paste
        </Button>
        <Button
          variant="primary"
          onClick={() => submit(value)}
          disabled={busy || !value.trim()}
          data-testid={`${testId}-check`}
        >
          {busy ? "Checking…" : "Check and save"}
        </Button>
      </div>
      {hint ? <p className="text-xs text-neutral-600 dark:text-neutral-400">{hint}</p> : null}
    </div>
  );
}

/**
 * A saved credential Anthropic refused (review of later #28): "Save a new key" on the refused
 * card opens the Claude step, which said "✓ An API key is saved." above "Replace the API key".
 */
function Refused({ children }: { children: ReactNode }) {
  return (
    <p
      data-testid="setup-refused"
      className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200"
    >
      {children}
    </p>
  );
}

function Saved({ children }: { children: ReactNode }) {
  return (
    <p
      data-testid="setup-saved"
      className="rounded border border-green-300 bg-green-50 px-3 py-2 text-sm text-green-900 dark:border-green-800 dark:bg-green-950 dark:text-green-200"
    >
      ✓ {children}
    </p>
  );
}

/**
 * Where a pasted key is kept, as the daemon's vault reports it (`/health` `vaultBackend`): the
 * OS credential store only when that is the backend (U-077: the page said "never in a file"
 * while the vault had fallen back to its encrypted file).
 */
export function vaultWhere(backend: string | null | undefined): string {
  if (backend === "keyring")
    return "stored in your computer's secure credential store, never in a file";
  if (backend === "memory") return "kept in memory only until Forerunner closes";
  return "stored in an encrypted file on this computer";
}

/**
 * The step the assistant opens on (later #28, wave 7's P-welcome): Welcome on a fresh install
 * (the daemon still asks for the assistant); reopened later, the first step not done: Claude
 * while no Claude credential is saved or the saved one was refused (the refused card's "Save a
 * new key" links here), then GitHub, else Welcome. Before, it always opened on Welcome, whose
 * Continue needed the name typed again.
 */
export function firstStep(s: SetupStatusView, claudeRefused: boolean): Step {
  if (s.showAssistant) return "Welcome";
  const claude = s.credentials.anthropicApiKey || s.credentials.subscription;
  if (!claude || claudeRefused) return "Claude";
  if (!s.credentials.github) return "GitHub";
  return "Welcome";
}

/**
 * live-early (W8j-lce-setupcap, design §5 rule 7): the Done step's money sentence names this
 * install's monthly cap as GET /me holds it (before: '$150 a month' as fixed text, while the
 * cap was $23.06), with two decimals, and the default budget a new project's session starts
 * with as GET /me answers it (`sessionCapDefault`, the daemon's `DEFAULT_SESSION_CAP_USD`, $5.00 at any rate). fixup2 live-early (N6): before, the page kept its own copy of that default
 * (`SESSION_DEFAULT_USD_MICRO = 5_000_000`), which nothing checked against the daemon's. With no
 * /me read yet (or an older daemon) it names neither figure.
 */
export function setupSpendingWords(
  monthlyCap: { usdMicro: number } | null | undefined,
  sessionCapDefault: { usdMicro: number } | null | undefined,
): string {
  const month =
    monthlyCap && monthlyCap.usdMicro > 0
      ? `${formatUsd(monthlyCap.usdMicro)} a month`
      : "a monthly cap";
  const session =
    sessionCapDefault && sessionCapDefault.usdMicro > 0
      ? `${formatUsd(sessionCapDefault.usdMicro)} per session`
      : "a budget per session";
  return `Spending is capped by the program, not by the agent: ${month}, and ${session} for each new project. Change both in Settings: Monthly spending cap, and Budget per session for each project.`;
}

/**
 * U-106 (F1 of the real project, 10 Dec 2026): the Done step said "For safer coding tasks,
 * install Docker Desktop; Forerunner works without it." as fixed text, while Docker ran on that
 * Linux computer and only the sandbox image was missing; and full-review tasks do not run
 * without it, they wait. The line now says where the sandbox stands from the Settings card's
 * source (its Check again), what waits, and the one next step for this computer (the words the
 * Start dialog and the Inbox notice use). Null when it is ready.
 */
export function setupSandboxWords(view: SandboxStatusView): string | null {
  if (view.ready) return null;
  const step = sandboxNextStep({
    state: view.state,
    platform: view.platform,
    image: view.image,
    pullable: view.pullable,
  });
  const size =
    view.state === "image_missing" && view.pullable ? sizeWords(view.downloadBytes) : null;
  // The size goes with the button it is on, not after the place's own brackets.
  const next = size
    ? step.replace("click Download the sandbox", `click Download the sandbox (${size})`)
    : step;
  return `${view.headline} Full-review tasks run their tests and builds in the Docker sandbox; until it is ready they wait, and other tasks run without it. Next: ${next}.`;
}

export function SetupPage() {
  const client = useClient();
  const store = useUiStore();
  const vaultBackend = useUiState((s) => s.connection.health?.vaultBackend ?? null);
  const monthlyCap = useUiState((s) => s.me?.monthlyCap ?? null);
  const sessionCapDefault = useUiState((s) => s.me?.sessionCapDefault ?? null);
  const navigate = useNavigate();
  const [status, setStatus] = useState<SetupStatusView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [step, setStep] = useState<Step>("Welcome");
  const [name, setName] = useState("");
  // w8-shared-repo (W8-repo-2, D-W8-41): the agent's name follows the person's ("Ada's agent")
  // until the person types one of their own.
  const [agentName, setAgentName] = useState("");
  const [agentEdited, setAgentEdited] = useState(false);
  const [timezone, setTimezone] = useState("");
  const [claudeMode, setClaudeMode] = useState<"key" | "subscription">("key");
  // Which saved Claude credentials Anthropic refused (from the credential order): saved, but
  // their step is not done.
  const [refused, setRefused] = useState({ apiKey: false, subscription: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SetupCheckView | null>(null);
  const [restarting, setRestarting] = useState(false);
  // U-106: where the Docker sandbox stands when the Done step shows: Settings' Check again
  // (POST /sandbox/check, the card's source, looked at afresh: Docker may have been started
  // during setup). Nothing is said while it is unread or the check failed.
  const [sandbox, setSandbox] = useState<SandboxStatusView | null>(null);
  useEffect(() => {
    if (step !== "Done") return;
    let live = true;
    client.checkSandbox().then(
      (v) => {
        if (live) setSandbox(v);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [client, step]);
  // U-049: a key added here for the first time is used once the background service restarts.
  // Leaving the assistant another way than its buttons (the sidebar, a link) finishes it, so
  // the restart is not lost; Finish and "Set up later" mark it done themselves.
  const leaving = useRef({ restartNeeded: false, finished: false });
  useEffect(() => {
    leaving.current.restartNeeded = status?.restartNeeded === true;
  }, [status]);
  useEffect(
    () => () => {
      if (leaving.current.restartNeeded && !leaving.current.finished) {
        leaving.current.finished = true;
        void client.setupFinish().catch(() => undefined);
      }
    },
    [client],
  );
  // U-106 join review: the Done step's link to Settings → Sandbox (Docker) finishes the
  // assistant as Start using Forerunner does, with or without a first key: the person reached
  // the last step, and the assistant must not open again at the next start.
  const finishOnLeave = () => {
    if (leaving.current.finished) return;
    leaving.current.finished = true;
    void client.setupFinish().catch(() => undefined);
  };

  // The opening step is picked once, from the first read; the person moves on from there.
  const picked = useRef(false);
  const load = () => {
    setLoadError(null);
    client.setupStatus().then(
      (s) => {
        setStatus(s);
        setName(s.name);
        setAgentName(s.agentName);
        setAgentEdited(s.agentName !== defaultAgentName(s.name));
        setTimezone(s.timezone && s.timezone !== "UTC" ? s.timezone : localTimezone());
        if (!picked.current) {
          picked.current = true;
          // A refused key or sign-in is saved but cannot be used: its step is not done.
          void client
            .billingOrder()
            .then(
              (o) => {
                const was = (kind: string) =>
                  o.sources.some((x) => x.blocked === "refused" && x.kind === kind);
                return { apiKey: was("api_key"), subscription: was("subscription") };
              },
              () => ({ apiKey: false, subscription: false }),
            )
            .then((r) => {
              setRefused(r);
              if (r.subscription && !r.apiKey && !s.credentials.anthropicApiKey) {
                setClaudeMode("subscription");
              }
              setStep(firstStep(s, r.apiKey || r.subscription));
            });
        }
      },
      (e) =>
        setLoadError(
          isRouteMissing(e)
            ? "This background service is older than the app and has no setup assistant. Restart Forerunner."
            : describeError(e),
        ),
    );
  };
  useEffect(load, [client]);

  const go = (next: Step) => {
    setError(null);
    setResult(null);
    setStep(next);
  };

  const run = async <T,>(fn: () => Promise<T>): Promise<T | null> => {
    setBusy(true);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError(describeError(e));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const check = async (fn: () => Promise<SetupCheckView>) => {
    setResult(null);
    const r = await run(fn);
    if (r) {
      setResult(r);
      setStatus(r.status);
      // A new credential that passed its check replaces the refused one.
      if (r.ok && r.kind === "api_key") setRefused((x) => ({ ...x, apiKey: false }));
      if (r.ok && r.kind === "subscription") setRefused((x) => ({ ...x, subscription: false }));
    }
  };

  const finish = async () => {
    leaving.current.finished = true;
    const r = await run(() => client.setupFinish());
    if (!r) return;
    if (!r.restarting) {
      navigate("/", { replace: true });
      return;
    }
    // The daemon restarts so the runtime picks up the new credentials; the desktop shell
    // relaunches it and reloads this window. Elsewhere, wait for it to answer again.
    setRestarting(true);
    const started = Date.now();
    await new Promise((r) => setTimeout(r, 1500));
    while (Date.now() - started < 120_000) {
      try {
        await client.health();
        navigate("/", { replace: true });
        return;
      } catch {
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
    setRestarting(false);
    setError("The background service did not come back. Close Forerunner and open it again.");
  };

  if (loadError) return <ErrorBanner message={loadError} onRetry={load} />;
  if (!status) return <Loading what="setup" />;
  const creds = status.credentials;
  const hasModel = creds.anthropicApiKey || creds.subscription;
  // What was passed without being set up: Claude without a key or subscription, GitHub without
  // a token.
  const skipped = new Set<Step>([
    ...(hasModel ? [] : (["Claude"] as const)),
    ...(creds.github ? [] : (["GitHub"] as const)),
  ]);

  return (
    <section
      aria-labelledby="setup-title"
      data-testid="setup-page"
      className="mx-auto max-w-2xl space-y-5 py-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 id="setup-title" className="text-xl font-semibold">
          Set up Forerunner
        </h1>
        <StepDots step={step} skipped={skipped} />
      </div>
      {error ? <ErrorBanner message={error} /> : null}

      {step === "Welcome" ? (
        <div className="space-y-4">
          <p className="text-sm">
            Forerunner needs access to Claude (the AI models) to work for you. Access to GitHub is
            only needed for projects you keep there; projects in a folder on this computer work
            without it. This takes about five minutes. Every key is checked the moment you paste it
            and {vaultWhere(vaultBackend)}.
          </p>
          <label className="block text-sm">
            <span className="mb-1 block font-medium">Your name</span>
            <input
              data-testid="setup-name"
              className={INPUT_CLASS}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (!agentEdited) setAgentName(defaultAgentName(e.target.value));
              }}
            />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium">Your agent's name</span>
            <input
              data-testid="setup-agent-name"
              className={INPUT_CLASS}
              value={agentName}
              onChange={(e) => {
                setAgentName(e.target.value);
                setAgentEdited(true);
              }}
            />
            <span
              data-testid="setup-agent-name-line"
              className="mt-1 block text-xs text-neutral-500 dark:text-neutral-400"
            >
              {status.agentNameLine}
            </span>
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium">Time zone</span>
            <input
              data-testid="setup-timezone"
              className={INPUT_CLASS}
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
            />
            <span className="mt-1 block text-xs text-neutral-500 dark:text-neutral-400">
              Used for your daily schedule and summaries.
            </span>
          </label>
          <div className="flex justify-between">
            <Button variant="ghost" onClick={finish} disabled={busy} data-testid="setup-later">
              Set up later
            </Button>
            <Button
              variant="primary"
              disabled={busy || !name.trim()}
              data-testid="setup-next"
              onClick={async () => {
                const s = await run(() =>
                  client.setupProfile({
                    name: name.trim(),
                    timezone: timezone.trim(),
                    ...(agentName.trim() ? { agentName: agentName.trim() } : {}),
                  }),
                );
                if (s) {
                  setStatus(s);
                  // w8-two-homes (L4i-left-62): the name and the zone are the person's (`/me`):
                  // read it again, so every clock and every place that names them follows now,
                  // not after a restart.
                  void refreshIdentity(client, store).catch(() => {});
                  go("Claude");
                }
              }}
            >
              Continue
            </Button>
          </div>
        </div>
      ) : null}

      {step === "Claude" ? (
        <div className="space-y-4">
          <p className="text-sm">
            Your agent thinks with Claude. Use an <strong>Anthropic API key</strong> (pay per use;
            the simplest) or the token of your <strong>Claude subscription</strong> (Pro or Max).
            You can add both; Forerunner uses the subscription first.
          </p>
          <div className="flex gap-2" role="radiogroup" aria-label="How you pay for Claude">
            {(
              [
                ["key", "API key"],
                ["subscription", "Claude subscription"],
              ] as const
            ).map(([mode, text]) => (
              <Button
                key={mode}
                role="radio"
                aria-checked={claudeMode === mode}
                variant={claudeMode === mode ? "primary" : "secondary"}
                onClick={() => {
                  setClaudeMode(mode);
                  setResult(null);
                }}
              >
                {text}
              </Button>
            ))}
          </div>
          {claudeMode === "key" ? (
            <div className="space-y-3">
              <ol className="list-decimal space-y-1 pl-5 text-sm">
                <li>
                  Open the Claude Console and sign in.{" "}
                  <ExternalLink href={status.links.anthropicKeys} testId="setup-anthropic-link">
                    Get an API key
                  </ExternalLink>
                </li>
                <li>Click "Create Key", name it "Forerunner", and copy it.</li>
                <li>Paste it here. It starts with sk-ant-api.</li>
              </ol>
              {creds.anthropicApiKey ? (
                refused.apiKey ? (
                  <Refused>Anthropic refused the saved API key. Paste a new one below.</Refused>
                ) : (
                  <Saved>An API key is saved.</Saved>
                )
              ) : null}
              <SecretBox
                label={creds.anthropicApiKey ? "Replace the API key" : "API key"}
                placeholder="sk-ant-api03-…"
                busy={busy}
                testId="setup-anthropic"
                onCheck={(v) => check(() => client.setupAnthropic(v))}
              />
            </div>
          ) : (
            <div className="space-y-3">
              <ol className="list-decimal space-y-1 pl-5 text-sm">
                <li>
                  On a computer where Claude Code is installed and signed in, run{" "}
                  <code className="rounded bg-neutral-100 px-1 dark:bg-neutral-800">
                    claude setup-token
                  </code>
                  .
                </li>
                <li>Copy the token it prints. It starts with sk-ant-oat.</li>
                <li>Paste it here.</li>
              </ol>
              {creds.subscription ? (
                refused.subscription ? (
                  <Refused>
                    Anthropic refused the saved subscription token. Paste a new one below.
                  </Refused>
                ) : (
                  <Saved>A subscription token is saved.</Saved>
                )
              ) : null}
              <SecretBox
                label={creds.subscription ? "Replace the subscription token" : "Subscription token"}
                placeholder="sk-ant-oat01-…"
                busy={busy}
                testId="setup-subscription"
                onCheck={(v) => check(() => client.setupAnthropic(v))}
              />
            </div>
          )}
          <CheckResult result={result} />
          <div className="flex justify-between">
            <Button variant="ghost" onClick={() => go("Welcome")} disabled={busy}>
              Back
            </Button>
            <Button
              variant={hasModel ? "primary" : "secondary"}
              onClick={() => go("GitHub")}
              disabled={busy}
              data-testid="setup-next"
            >
              {hasModel ? "Continue" : "Skip for now"}
            </Button>
          </div>
        </div>
      ) : null}

      {step === "GitHub" ? (
        <div className="space-y-4">
          <p className="text-sm">
            Only for projects you keep on GitHub: your agent works in a copy of the repository and
            sends its finished work there. Projects in a folder on this computer do not need this,
            and you can add it later in Settings. Give it a token that can reach only the
            repositories you choose.
          </p>
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            <li>
              Open GitHub's token page. The permissions Forerunner needs are already filled in.{" "}
              <ExternalLink href={status.links.githubToken} testId="setup-github-link">
                Create a token on GitHub
              </ExternalLink>
            </li>
            <li>
              Under "Repository access", choose "Only select repositories" and pick the ones your
              agent may work in.
            </li>
            <li>Click "Generate token", copy it, and paste it here. It starts with github_pat_.</li>
          </ol>
          <details className="text-xs text-neutral-600 dark:text-neutral-400">
            <summary className="cursor-pointer">Permissions the token gets</summary>
            <ul className="mt-1 list-disc pl-5">
              {status.githubPermissions.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </details>
          {creds.github ? <Saved>A GitHub token is saved.</Saved> : null}
          <SecretBox
            label={creds.github ? "Replace the GitHub token" : "GitHub token"}
            placeholder="github_pat_…"
            busy={busy}
            testId="setup-github"
            onCheck={(v) => check(() => client.setupGitHub({ token: v }))}
          />
          <CheckResult result={result} />
          <div className="flex justify-between">
            <Button variant="ghost" onClick={() => go("Claude")} disabled={busy}>
              Back
            </Button>
            <Button
              variant={creds.github ? "primary" : "secondary"}
              onClick={() => go("Done")}
              disabled={busy}
              data-testid="setup-next"
            >
              {creds.github ? "Continue" : "Skip for now"}
            </Button>
          </div>
        </div>
      ) : null}

      {step === "Done" ? (
        <div className="space-y-4" data-testid="setup-done">
          <ul className="space-y-1 text-sm">
            <li>{hasModel ? "✓ Claude is connected." : "✗ Claude is not connected yet."}</li>
            <li>{creds.github ? "✓ GitHub is connected." : "✗ GitHub is not connected yet."}</li>
            {sandbox ? (
              <li>
                {sandbox.ready
                  ? "✓ The Docker sandbox is ready."
                  : "✗ The Docker sandbox is not ready yet."}
              </li>
            ) : null}
          </ul>
          {/* Each sentence only when it is true (the live run of 2026-11-01: a key saved and
              GitHub skipped read "Until Claude is connected your agent cannot start work"). */}
          {!hasModel || !creds.github ? (
            <p className="text-sm" data-testid="setup-done-missing">
              You can finish this any time from Settings → Accounts and keys.
              {hasModel ? "" : " Until Claude is connected your agent cannot start work."}
              {creds.github
                ? ""
                : " Without GitHub your agent works in each project's own folder on this computer."}
            </p>
          ) : null}
          {sandbox && !sandbox.ready ? (
            <p className="text-sm" data-testid="setup-done-sandbox">
              {setupSandboxWords(sandbox)}
              {sandbox.state === "not_installed" && sandbox.platform !== "linux" ? (
                <>
                  {" "}
                  <ExternalLink
                    href={DOCKER_DESKTOP_URL}
                    variant="inline"
                    testId="setup-done-docker-link"
                  >
                    Get Docker Desktop
                  </ExternalLink>
                </>
              ) : null}{" "}
              {/* The Start dialog's link to the place every step names. Leaving the assistant
                  through it finishes the assistant, as Start using Forerunner does. */}
              <Link
                to="/settings#sandbox"
                onClick={finishOnLeave}
                className="text-blue-700 hover:underline dark:text-blue-300"
              >
                Open Settings → Sandbox (Docker)
              </Link>
            </p>
          ) : null}
          <p
            className="text-sm text-neutral-600 dark:text-neutral-400"
            data-testid="setup-done-spending"
          >
            {setupSpendingWords(monthlyCap, sessionCapDefault)}
          </p>
          {restarting ? (
            <Loading what="the background service with your new keys" />
          ) : (
            <div className="flex justify-between">
              <Button variant="ghost" onClick={() => go("GitHub")} disabled={busy}>
                Back
              </Button>
              <Button variant="primary" onClick={finish} disabled={busy} data-testid="setup-finish">
                Start using Forerunner
              </Button>
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}

/**
 * Opens the assistant when the shell mounts while the daemon says so (a fresh install); a
 * daemon without the routes (an older one) leaves the app as it was.
 */
export function useSetupGate(): void {
  const client = useClient();
  const navigate = useNavigate();
  // `navigate` is a new function on every path (react-router), so the effect runs again on
  // each navigation; the ref holds the latest one and the check runs once per client, when the
  // app starts (ADR 0092). Re-checking on every page sent a person who left the assistant
  // through the sidebar back to its first step, and raced the finish a first key sends.
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  // w8g-own-devices (W8f-left-15): asked once /health answered and is not refused: a refused
  // start (another person's data) answers /setup with its sentence and shows nothing else.
  const health = useUiState((s) => s.connection.health);
  const ready = health !== null && !health.refused;
  useEffect(() => {
    if (!ready) return;
    const ctrl = new AbortController();
    client.setupStatus(ctrl.signal).then(
      (s) => {
        if (s.showAssistant) navigateRef.current("/setup", { replace: true });
      },
      () => {},
    );
    return () => ctrl.abort();
  }, [client, ready]);
}
