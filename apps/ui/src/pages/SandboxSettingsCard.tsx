import {
  DOCKER_DESKTOP_URL,
  type SandboxPullEntryView,
  type SandboxState,
  type SandboxStatusView,
  sizeWords,
} from "@forerunner/runtime/sandbox/readiness-types";
import { useEffect, useRef, useState } from "react";
import { describeError } from "../api/client.ts";
import { followSandboxPull, pullProgress } from "../api/sandbox.ts";
import { ExternalLink } from "../components/ExternalLink.tsx";
import { RouteMissing } from "../components/RouteMissing.tsx";
import { Badge, Button, ErrorBanner, Loading } from "../components/ui.tsx";
import { useAsync } from "../lib/use-async.ts";
import { useClient } from "../store/context.tsx";

/** The badge per state, in the person's words. */
export const SANDBOX_STATE_LABEL: Record<SandboxState, string> = {
  not_installed: "Docker not installed",
  not_running: "Docker not running",
  windows_containers: "Windows containers",
  image_missing: "not downloaded",
  pulling: "downloading",
  ready: "ready",
};

/**
 * U-106: the waits between reads of GET /sandbox after a download's stream ended while the
 * daemon still said "pulling": 0.25 s doubling to 4 s. The daemon publishes the new state before
 * it ends the stream; this covers an older daemon and a slow re-check.
 */
export function statusRereadDelay(attempt: number): number {
  return Math.min(4_000, 250 * 2 ** attempt);
}

/** Reads after the first, about 20 s in all; then the card says so and Check again is there. */
const STATUS_REREADS = 8;

function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(t);
        resolve();
      },
      { once: true },
    );
  });
}

const LINE_TONES = {
  neutral: "text-neutral-700 dark:text-neutral-300",
  good: "text-emerald-800 dark:text-emerald-300",
  warn: "text-amber-800 dark:text-amber-300",
  bad: "text-red-800 dark:text-red-300",
} as const;

/**
 * Settings → Sandbox (Docker) (U-079, ADR 0101): whether full-review tasks can run, and the one
 * thing to do when they cannot: install Docker Desktop, start it, switch it to Linux
 * containers, download the sandbox (with its size and progress), or nothing (ready). Check
 * again looks at Docker afresh; tasks at risk tier 2 and above wait until this says ready.
 */
export function SandboxSettingsCard() {
  const client = useClient();
  const status = useAsync((signal) => client.sandboxStatus(signal), [client]);
  const [view, setView] = useState<SandboxStatusView | null>(null);
  const [entries, setEntries] = useState<SandboxPullEntryView[]>([]);
  const [busy, setBusy] = useState<"check" | "pull" | null>(null);
  // U-106: from the download's stream until GET /sandbox says where it stands after it.
  const [following, setFollowing] = useState(false);
  const [stillPulling, setStillPulling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const attached = useRef<string | null>(null);
  // The last entry the card has of the download it follows (where a dropped stream goes on).
  const lastSeq = useRef(0);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    if (status.data) setView(status.data);
  }, [status.data]);
  useEffect(() => () => abort.current?.abort(), []);

  const v = view ?? status.data;
  const job = v?.pull ?? null;
  // A download that runs, or one whose re-check still runs (the state "pulling", the download
  // done): its stream stays open until the state after it is published (U-106 join review:
  // Settings opened in that window kept "downloading").
  const attachJobId = job && (job.state === "running" || v?.state === "pulling") ? job.id : null;

  const follow = (afterSeq: number, refollows = 0) => {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    lastSeq.current = afterSeq;
    setFollowing(true);
    setStillPulling(false);
    followSandboxPull(
      client,
      afterSeq,
      (e) => {
        lastSeq.current = Math.max(lastSeq.current, e.seq);
        setEntries((prev) => (prev.some((p) => p.seq === e.seq) ? prev : [...prev, e]));
      },
      controller.signal,
    )
      .catch((e: unknown) => {
        if (!controller.signal.aborted) setError(describeError(e));
      })
      .finally(async () => {
        if (controller.signal.aborted) return;
        // U-106 (F3 of the real project): one read when the stream ended said "pulling", 150 ms
        // before the daemon said "ready", and the card kept it. Read until it leaves "pulling".
        // This download still running means its stream dropped: follow it again from the last
        // entry (after a pause, longer each time). A new download is left to the attach below.
        try {
          for (let attempt = 0; ; attempt++) {
            const next = await client.sandboxStatus(controller.signal);
            if (controller.signal.aborted) return;
            setView(next);
            if (next.state !== "pulling") break;
            if (next.pull?.state === "running") {
              if (next.pull.id !== attached.current) break;
              await pause(statusRereadDelay(refollows), controller.signal);
              if (controller.signal.aborted) return;
              // U-106 join review: the dropped stream's error is over once it is followed again.
              setError(null);
              follow(lastSeq.current, refollows + 1);
              return;
            }
            if (attempt >= STATUS_REREADS) {
              setStillPulling(true);
              break;
            }
            await pause(statusRereadDelay(attempt), controller.signal);
            if (controller.signal.aborted) return;
          }
        } catch (e) {
          if (!controller.signal.aborted) setError(describeError(e));
        } finally {
          if (!controller.signal.aborted) setFollowing(false);
        }
      });
  };

  // A download already running when the page opens (started by a session, or another window),
  // or still being re-checked.
  // biome-ignore lint/correctness/useExhaustiveDependencies: attach once per download
  useEffect(() => {
    if (!attachJobId || !job || attached.current === attachJobId) return;
    attached.current = attachJobId;
    setEntries(job.recent);
    follow(job.recent.at(-1)?.seq ?? 0);
  }, [attachJobId]);

  const checkAgain = async () => {
    setBusy("check");
    setError(null);
    setStillPulling(false);
    try {
      setView(await client.checkSandbox());
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(null);
    }
  };
  const download = async () => {
    setBusy("pull");
    setError(null);
    setEntries([]);
    try {
      const started = await client.pullSandbox();
      setView(started);
      if (started.pull) {
        attached.current = started.pull.id;
        follow(0);
      }
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(null);
    }
  };

  if (status.routeMissing) return <RouteMissing what="Sandbox (Docker)" route="sandboxStatus" />;
  const progress = pullProgress(entries.length ? entries : (job?.recent ?? []));
  const size = sizeWords(v?.downloadBytes ?? null);
  const pulling = v?.state === "pulling";

  return (
    <div
      id="sandbox"
      className="rounded border border-neutral-200 p-3 dark:border-neutral-800"
      data-testid="sandbox-settings"
    >
      <div className="flex flex-wrap items-baseline gap-2">
        <h2 className="font-semibold">Sandbox (Docker)</h2>
        {v ? (
          <Badge
            tone={v.ready ? "good" : v.state === "pulling" ? "info" : "warn"}
            testId="sandbox-state"
          >
            {SANDBOX_STATE_LABEL[v.state]}
          </Badge>
        ) : null}
      </div>
      {status.loading && !v ? <Loading what="the Docker sandbox" /> : null}
      {status.error && !v ? <ErrorBanner message={status.error} onRetry={status.reload} /> : null}
      {v ? (
        <>
          <p
            className="mt-1 text-sm text-neutral-600 dark:text-neutral-400"
            data-testid="sandbox-why"
          >
            {v.why}
          </p>
          <p className="mt-2 font-medium" data-testid="sandbox-headline">
            {v.headline}
          </p>
          {v.steps.length > 0 ? (
            <ol className="mt-1 list-decimal pl-5 text-sm" data-testid="sandbox-steps">
              {v.steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          ) : null}
          {v.state === "not_installed" && v.platform !== "linux" ? (
            <p className="mt-1 text-sm">
              <ExternalLink href={DOCKER_DESKTOP_URL} variant="inline" testId="sandbox-docker-link">
                Get Docker Desktop
              </ExternalLink>
            </p>
          ) : null}
          {v.waiting > 0 && !v.ready ? (
            <p
              className="mt-2 text-sm text-amber-800 dark:text-amber-200"
              data-testid="sandbox-waiting"
            >
              {v.waiting === 1
                ? "1 full-review task waits for the sandbox."
                : `${v.waiting} full-review tasks wait for the sandbox.`}{" "}
              They run in the next session once it is ready; nothing failed and no retry is used.
            </p>
          ) : null}
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
            <dt className="text-neutral-500">Image</dt>
            <dd data-testid="sandbox-image">
              <code>{v.image}</code>
              {size && !v.ready ? ` (${size} to download)` : ""}
            </dd>
            <dt className="text-neutral-500">Engine</dt>
            <dd data-testid="sandbox-engine">
              {v.engine === "none"
                ? "none usable"
                : `${v.engine}${v.engineVersion ? ` ${v.engineVersion}` : ""}`}
              {v.reason ? <span className="text-neutral-500"> · {v.reason}</span> : null}
            </dd>
          </dl>
          <div className="mt-2 flex flex-wrap gap-2">
            {v.state === "image_missing" && v.pullable ? (
              <Button
                variant="primary"
                onClick={() => void download()}
                disabled={busy !== null}
                data-testid="sandbox-download"
              >
                {size ? `Download the sandbox (${size})` : "Download the sandbox"}
              </Button>
            ) : null}
            <Button
              variant="secondary"
              onClick={() => void checkAgain()}
              disabled={busy !== null || following}
              data-testid="sandbox-check"
            >
              Check again
            </Button>
          </div>
          {stillPulling && pulling ? (
            <p
              className="mt-2 text-sm text-amber-800 dark:text-amber-200"
              data-testid="sandbox-still-pulling"
            >
              The download has ended, but the sandbox still shows as downloading: click Check again.
            </p>
          ) : null}
        </>
      ) : null}
      {error ? <ErrorBanner message={error} testId="sandbox-error" /> : null}
      {pulling || progress.lines.length > 0 ? (
        <div className="mt-3 space-y-1 text-xs" data-testid="sandbox-progress">
          {pulling ? (
            <div className="flex items-center gap-2">
              <progress max={100} value={progress.percent ?? undefined} className="h-2 flex-1" />
              <span className="w-28 text-right" data-testid="sandbox-progress-layers">
                {progress.layers ?? "starting"}
              </span>
            </div>
          ) : null}
          <ul data-testid="sandbox-progress-log">
            {progress.lines.map((l, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: the tail of an append-only log
              <li key={i} className={LINE_TONES[l.tone]}>
                {l.text}
              </li>
            ))}
          </ul>
          {pulling ? (
            <Loading what="the download (it keeps running if you leave this page)" />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
