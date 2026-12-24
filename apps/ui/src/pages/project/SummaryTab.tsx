import { MAKE_ONE_EXPLAIN } from "@forerunner/runtime/daemon/join-words";
import { CLOSE_PULL_REQUEST_EXPLAIN } from "@forerunner/runtime/daemon/pull-request-close-words";
import { OTHER_COMPUTER_NOT_SEEN_WHAT } from "@forerunner/runtime/session/recovery-words";
import { researchReadsLine, webAccessOf } from "@forerunner/runtime/wiring/web-access";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import type {
  HumanRequestView,
  OnGitHubView,
  ProjectCard,
  ProjectPullRequestsView,
  ProjectPullRequestView,
  RunningView,
  SettingView,
} from "../../api/client.ts";
import { describeError } from "../../api/client.ts";
import { ExternalLink } from "../../components/ExternalLink.tsx";
import { FolderPath, folderNameOf } from "../../components/FolderPath.tsx";
import { ReadAloud } from "../../components/ReadAloud.tsx";
import { Button, buttonClassName, ErrorBanner, Loading } from "../../components/ui.tsx";
import { nextLineNow, RUN_NOT_KNOWN_LABEL } from "../../lib/run-known.ts";
import { relativeTime } from "../../lib/time.ts";
import { useAsync, useReloadOnChange } from "../../lib/use-async.ts";
import {
  RunIndicator,
  useRunKnown,
  useRunning,
  workingNowHeading,
} from "../../shell/RunIndicator.tsx";
import { refreshProjects, useClient, useUiState, useUiStore } from "../../store/context.tsx";
import { commandForSetting, SettingChangeDialog } from "../SettingsPage.tsx";
import { DecisionsSection } from "./DecisionsSection.tsx";
import { InStepSection } from "./InStepSection.tsx";
import { JoinProjectsDialog } from "./JoinProjectsDialog.tsx";
import { PeersSection } from "./PeersSection.tsx";
import { QueueSection } from "./QueueSection.tsx";
import { TakeOverTryAgain } from "./TakeOverTryAgain.tsx";

/**
 * Lines with keys that stay unique when two read alike (W14-7, polish-words: two tasks titled
 * "Write the guide" gave the Next list two equal keys, and React a duplicate-key error per
 * render): the text and how many times it came before.
 */
export function withKeys(lines: readonly string[]): { text: string; key: string }[] {
  const seen = new Map<string, number>();
  return lines.map((text) => {
    const n = (seen.get(text) ?? 0) + 1;
    seen.set(text, n);
    return { text, key: `${text}#${n}` };
  });
}

/**
 * Overview (design §3.4, was Summary): where this project stands and what happens next. Its
 * status sentence is the page header's; below it this project's Needs you cards, Working now,
 * Last result, Next (computed when shown), Your files, Decisions and one Note for the next
 * session. No stage, no queue form with types and priorities, no Peers in solo mode, no zero
 * counts.
 */
export function SummaryTab({
  projectId,
  project,
  planCardId = null,
}: {
  projectId: string;
  project?: ProjectCard;
  /** The plan card the banner above the tabs shows (U-111), left out of Needs you. */
  planCardId?: string | null;
}) {
  // OJ-06 (d1109-onerepo-join, fixup): a project closed into another (or removed) runs nothing,
  // so its Overview offers no note for a next session and no research setting to change; a
  // joined project's decisions moved with its work, so its own list would read "No decisions
  // yet." untruly. What it did stays to read (Last result, files, sessions).
  const joined = !!project?.joinedInto;
  const closed = joined || project?.status === "archived";
  // w8-feed-tail (W8d-left-32a): the 'On GitHub' block's read, and the other Forerunners' pull
  // request rows the "Your files" listing read, so each pull request has one place.
  const onGitHub = useOnGitHub(projectId, project);
  const [otherRows, setOtherRows] = useState<ProjectPullRequestView[]>([]);
  return (
    <div className="space-y-6" data-testid="summary-tab">
      <ProjectCards projectId={projectId} planCardId={planCardId} />
      <WorkingNow projectId={projectId} />
      <SummaryCard projectId={projectId} project={project} onOtherRows={setOtherRows} />
      <OnGitHub view={onGitHub} />
      <OtherPullRequests rows={otherRows} view={onGitHub} />
      <RepositoryElsewhere projectId={projectId} project={project} />
      {project?.guideStopped ? (
        // W8a-left-22: the daemon's one line when the guide could not go out on GitHub.
        <p className="text-sm text-amber-800 dark:text-amber-300" data-testid="guide-stopped-line">
          {project.guideStopped}
        </p>
      ) : null}
      <SharedRepository projectId={projectId} project={project} />
      <IncludesWorkOf project={project} />
      {closed ? null : <ResearchReads projectId={projectId} project={project} />}
      {joined ? null : <DecisionsSection projectId={projectId} />}
      {closed ? null : <QueueSection projectId={projectId} />}
      <PeersSection projectId={projectId} />
    </div>
  );
}

/** How often the 'On GitHub' block reads again while it is shown (the poller's fallback). */
export const ON_GITHUB_POLL_MS = 60_000;

/**
 * fixup-w8-github-feed (W8-feed-4): the 'On GitHub' block read something new (the other
 * Forerunner's lines changed): the pull request rows of the same Overview read again, so the
 * other's pull request is listed under 'Waiting for <login> to merge' without a reload.
 */
export const ON_GITHUB_CHANGED = "forerunner:on-github-changed";

/** The 'On GitHub' block's read: again when the project changes and every minute while shown. */
function useOnGitHub(projectId: string, project?: ProjectCard): OnGitHubView | null {
  const client = useClient();
  const view = useAsync((signal) => client.onGitHub(projectId, signal), [client, projectId]);
  const { reload } = view;
  const seen = useRef<string | null>(null);
  const stamp = view.data ? JSON.stringify(view.data.writers) : null;
  useEffect(() => {
    if (stamp === null) return;
    const before = seen.current;
    seen.current = stamp;
    if (before !== null && before !== stamp)
      window.dispatchEvent(new CustomEvent(ON_GITHUB_CHANGED, { detail: { projectId } }));
  }, [stamp, projectId]);
  // W8i-f3-doubleread: again when the card changes, not as the block opens (useAsync reads then).
  useReloadOnChange(project, reload);
  useEffect(() => {
    const t = setInterval(() => reload(), ON_GITHUB_POLL_MS);
    return () => clearInterval(t);
  }, [reload]);
  return view.data ?? null;
}

/**
 * w8-feed-tail (W8d-left-32a): the other Forerunners' pull requests that the 'On GitHub' block
 * does not list (their author writes no status comment the block reads), under their own
 * heading ("ada's pull requests") outside "Your files": information only, Open on GitHub, no
 * Merge. One the block lists (its line has Open on GitHub) is there only. Before, every one was
 * under "Your files" as "Waiting for ada to merge", and again in the block.
 */
function OtherPullRequests({
  rows,
  view,
}: {
  rows: readonly ProjectPullRequestView[];
  view: OnGitHubView | null;
}) {
  const inBlock = new Set(
    (view?.writers ?? []).flatMap((w) => w.lines.map((l) => l.url).filter((u) => !!u)),
  );
  const shown = rows.filter((pr) => !inBlock.has(pr.url));
  // w8f-feed-tail (W8e-left-60): the person's own pull requests from their other computer (the
  // same GitHub login) are "Your other computer's", never their own login's in the third person.
  const whose = (pr: ProjectPullRequestView) =>
    pr.yours ? "Your other computer" : (pr.by ?? "another person");
  const logins = [...new Set(shown.map(whose))];
  if (logins.length === 0) return null;
  return (
    <>
      {logins.map((login) => (
        <section key={login} data-testid="prs-other" data-login={login}>
          <h2 className="font-semibold">{login}'s pull requests</h2>
          <ul className="mt-1 space-y-0.5 text-sm">
            {shown
              .filter((pr) => whose(pr) === login)
              .map((pr) => (
                <li
                  key={pr.number}
                  data-testid="pr-other"
                  data-number={pr.number}
                  className="flex flex-wrap items-center gap-2"
                >
                  <span>
                    "{pr.title}" · pull request #{pr.number}
                  </span>
                  <ExternalLink href={pr.url} variant="inline" testId="pr-other-link">
                    Open on GitHub
                  </ExternalLink>
                  {pr.merge?.sentence ? (
                    <span
                      className="basis-full text-xs text-neutral-600 dark:text-neutral-400"
                      data-testid="pr-other-sentence"
                    >
                      {pr.merge.sentence}
                    </span>
                  ) : null}
                </li>
              ))}
          </ul>
        </section>
      ))}
    </>
  );
}

/**
 * w8-github-feed (W8-feed-1, -4): the 'On GitHub' block, what the other Forerunners of the
 * project say on its status issue and their pull requests, as information: each line in the
 * daemon's words, with Open on GitHub where it has a pull request; never Merge, Stop or a page of
 * this app, and never a word of their spend. It reads again when the project changes (the
 * daemon's poller says so within about a minute) and every minute while it is shown.
 */
function OnGitHub({ view }: { view: OnGitHubView | null }) {
  const writers = view?.writers ?? [];
  if (writers.length === 0) return null;
  return (
    <section data-testid="on-github" aria-labelledby="on-github-title">
      <h2 id="on-github-title" className="font-semibold">
        On GitHub
      </h2>
      <div className="mt-1 space-y-2 text-sm">
        {writers.map((w) => (
          <div key={`${w.login}:${w.name}`} data-testid="on-github-writer" data-login={w.login}>
            <p className="font-medium" data-testid="on-github-name">
              {w.name}
              {w.lapsed ? (
                <span className="font-normal text-neutral-500"> · {w.lapsed}</span>
              ) : null}
            </p>
            <ul className="space-y-0.5">
              {withKeys(w.lines.map((l) => l.text)).map(({ text, key }, i) => {
                const line = w.lines[i];
                return (
                  <li
                    key={key}
                    data-testid="on-github-line"
                    data-kind={line?.kind}
                    className="flex flex-wrap items-center gap-2"
                  >
                    <span>{text}</span>
                    {line?.url ? (
                      <ExternalLink href={line.url} variant="inline" testId="on-github-open">
                        Open on GitHub
                      </ExternalLink>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
        {/* w8h-github-words (W8g-feed2-cutline): the lines above are the last read's while
            GitHub cannot be read now; the block says so and since when. */}
        {view?.unreadLine ? (
          <p className="text-xs text-amber-800 dark:text-amber-200" data-testid="on-github-unread">
            {view.unreadLine}
          </p>
        ) : null}
        {view?.readLine ? (
          <p className="text-xs text-neutral-500" data-testid="on-github-read">
            {view.readLine}
          </p>
        ) : null}
      </div>
    </section>
  );
}

/**
 * The cards Needs you lists: this project's open Inbox cards, without the plan card the banner
 * above the tabs already shows with Open the plan (U-111, W8j-lce-plan-answer: before, a plan
 * waiting for approval was shown twice, there and here with Answer).
 */
export function needsYouCards(
  requests: readonly HumanRequestView[],
  projectId: string,
  planCardId: string | null,
): HumanRequestView[] {
  return requests.filter(
    (r) => r.status === "open" && r.projectId === projectId && r.id !== planCardId,
  );
}

/** This project's open Inbox cards, one line each with Answer (design §3.4 "Needs you"). */
function ProjectCards({ projectId, planCardId }: { projectId: string; planCardId: string | null }) {
  const client = useClient();
  const humanId = useUiState((s) => s.me?.id ?? null);
  const count = useUiState((s) => s.blockingCount);
  const inbox = useAsync(
    (signal) => (humanId ? client.inbox(humanId, signal) : Promise.resolve(null)),
    [client, humanId],
  );
  const { reload } = inbox;
  useEffect(() => {
    if (count >= 0) reload();
  }, [count, reload]);
  const open = needsYouCards(inbox.data?.requests ?? [], projectId, planCardId);
  if (open.length === 0) return null;
  return (
    <section data-testid="overview-needs-you" aria-labelledby="overview-needs-you-title">
      <h2 id="overview-needs-you-title" className="font-semibold">
        Needs you
      </h2>
      <ul className="mt-1 space-y-1">
        {open.map((r) => (
          <li
            key={r.id}
            className="flex flex-wrap items-center gap-2 rounded border border-amber-300 bg-amber-50/50 px-3 py-2 text-sm dark:border-amber-800 dark:bg-amber-950/30"
            data-testid="overview-card"
          >
            <span className="flex-1">{r.title ?? r.why}</span>
            <Link
              to={`/inbox#card-${encodeURIComponent(r.id)}`}
              className={buttonClassName("primary")}
            >
              Answer
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Design §3.4 "Working now", as the run indicator says it (d1109-run-visible V-3): this project's
 * entries in the bar's words, with the same Stop (or Cancel for a session that waits to go on).
 */
function WorkingNow({ projectId }: { projectId: string }) {
  const running = useRunning(projectId);
  const known = useRunKnown();
  if (running.length === 0) return null;
  return (
    <section data-testid="overview-working" aria-labelledby="overview-working-title">
      <h2 id="overview-working-title" className="font-semibold">
        {workingNowHeading(running, known)}
      </h2>
      <div className="mt-1">
        <RunIndicator form="block" projectId={projectId} />
      </div>
    </section>
  );
}

/**
 * w8h-own-devices-rest (the review's blocking finding, W8g-od2-sessionpage's sibling): the Last
 * result's lead while the project's first session has no result yet. "Running now", unless that
 * session runs on the person's other computer and it was not seen lately (its run bar entry's
 * `elsewhere`, else the project card's `working.elsewhere` before the bar's list has the entry):
 * then the bar's words for it, "On your other computer, last seen at 09:05", since nothing here
 * knows that it still runs. Before, it read "Running now" right under "Not seen lately".
 */
export function firstSessionLead(
  working: Pick<NonNullable<ProjectCard["working"]>, "sessionId" | "elsewhere">,
  runs: readonly Pick<RunningView, "sessionId" | "elsewhere" | "what">[],
  known = true,
): string {
  // sk-carried-nc (W8j-rvpw-crashrunning): never "Running now" while the background service does
  // not answer; the run bar's words for it.
  if (!known) return RUN_NOT_KNOWN_LABEL;
  const entry = runs.find((r) => r.sessionId === working.sessionId);
  const gone = entry ? entry.elsewhere === "gone" : working.elsewhere === "gone";
  if (!gone) return "Running now";
  const what = (entry?.what ?? "") || OTHER_COMPUTER_NOT_SEEN_WHAT;
  return `${what.charAt(0).toUpperCase()}${what.slice(1)}`;
}

/**
 * w8i-words-nc (W8e-left-67): the Last result's line while the project's own Start waits in line
 * or is kept for later; the project's line above says when, with Cancel.
 */
export const NO_SESSION_YET_WAITS = "No session yet: yours waits to start (see above).";

/**
 * w8i-words-nc (W8e-left-67, design section 5 rule 10: one place per fact): while the session that
 * ended to wait for its Claude credential waits to go on, Working now says the wait (when, with
 * Cancel and what Cancel does); the Last result points to it instead of saying it a fourth time.
 * Only the stored wait sentence ("Waits until 09:30 (your API key's limit); then your session
 * goes on.") changes; the rest of the result stays as written.
 */
export function pointAtWorkingNow(summary: string, waitsToGoOn?: string | null): string {
  // w8i-carried-minor (W8i-wnc-waitfield): the daemon names the sentence (`waitsToGoOn`), so a
  // period inside the wait clause no longer leaves part of it behind; the pattern only for an
  // older service that does not send it.
  if (waitsToGoOn) return summary.replace(waitsToGoOn, WAITS_TO_GO_ON_POINTER);
  return summary.replace(/[^.\n]*; then your session goes on\./, WAITS_TO_GO_ON_POINTER);
}

/** The pointer `pointAtWorkingNow` puts in the wait sentence's place. */
export const WAITS_TO_GO_ON_POINTER = "It waits to go on (see Working now).";

/** Last result, Next and Your files, read when shown (design §3.4). */
function SummaryCard({
  projectId,
  project,
  onOtherRows,
}: {
  projectId: string;
  project?: ProjectCard;
  /** W8d-left-32a: the other Forerunners' rows the listing read (shown outside Your files). */
  onOtherRows?: (rows: ProjectPullRequestView[]) => void;
}) {
  const client = useClient();
  const summary = useAsync(
    (signal) => client.projectSummary(projectId, signal),
    [client, projectId],
  );
  // The project changed (a task finished, a session ended): read Last result and Next again.
  // l4-chat-answers (L4-chat-103): and when this project's running entries change (Cancel on a
  // session that waits to go on removes its entry while the status line may stay "Waiting for
  // you"), so Last result stops promising "...; then your session goes on." without a reload.
  const runs = useRunning(projectId);
  // sk-carried-nc (W8j-rvpw-crashrunning): whether a run is known now (the service answers).
  const known = useRunKnown();
  // w8f-words-fake fixup (W8h-od3-stale, W8h-od3-taskrunning): and when where a session runs
  // changes (the other computer went quiet, or is seen again), so Next stops saying "Running" of
  // a gone computer's task beside the bar's "last seen at 09:05".
  const runKeys = runs.map((r) => `${r.key}:${r.state}:${r.elsewhere ?? ""}`).join(",");
  const version = project ? JSON.stringify([project.statusLine, project.progress, runKeys]) : "";
  // W8i-f3-doubleread: only when the version changes, not as the card opens.
  useReloadOnChange(version, summary.reload);

  if (summary.loading && !summary.data) return <Loading what="summary" />;
  if (summary.error && !summary.data)
    return <ErrorBanner message={summary.error} onRetry={summary.reload} />;
  const data = summary.data;
  if (!data) return null;
  const next = data.next ?? data.nextSteps;
  const changed = data.lastSession?.changedFiles ?? [];

  return (
    <div className="space-y-6" data-testid="summary">
      <section aria-labelledby="last-result-title">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="last-result-title" className="font-semibold">
            Last result
          </h2>
          {data.lastSession ? (
            <span className="ml-auto">
              <ReadAloud start={() => client.speakProject(projectId)} fallbackText={data.spoken} />
            </span>
          ) : null}
        </div>
        {data.lastSession ? (
          <div className="text-sm">
            <p className="whitespace-pre-line" data-testid="last-result">
              {runs.some((r) => r.state === "waiting")
                ? pointAtWorkingNow(data.lastSession.summary, data.lastSession.waitsToGoOn)
                : data.lastSession.summary}
            </p>
            {data.lastSession.since?.length ? (
              // What became of what the session left for you (C-54): the summary is the record
              // of its end, these lines are true now.
              <ul className="mt-1" data-testid="last-result-since">
                {withKeys(data.lastSession.since).map(({ text, key }) => (
                  <li key={key}>{text}</li>
                ))}
              </ul>
            ) : null}
            <p className="mt-1 text-xs text-neutral-500">
              {data.lastSession.endedAt ? `${relativeTime(data.lastSession.endedAt)} · ` : ""}
              <Link
                to={`/sessions/${encodeURIComponent(data.lastSession.id)}`}
                className="text-blue-700 hover:underline dark:text-blue-300"
              >
                Open the session
              </Link>
              {/* d1109-sessions: the project's other sessions, from two on (ADR 0116). */}
              {(data.sessionCount ?? 0) >= 2 ? (
                <>
                  {" · "}
                  <Link
                    to={`/projects/${encodeURIComponent(projectId)}/sessions`}
                    className="text-blue-700 hover:underline dark:text-blue-300"
                    data-testid="all-sessions"
                  >
                    All {data.sessionCount} sessions
                  </Link>
                </>
              ) : null}
            </p>
          </div>
        ) : project?.working ? (
          // l4-starts-sessions (L4-money-208): the first session runs now; "No session yet."
          // read beside the bar that said it works (live check 4). w8h-own-devices-rest: one
          // whose computer was not seen lately says when it was last seen, never "Running now".
          <p className="text-sm" data-testid="last-result-running">
            {firstSessionLead(project.working, runs, known)}:{" "}
            <Link
              to={`/sessions/${encodeURIComponent(project.working.sessionId)}`}
              className="text-blue-700 hover:underline dark:text-blue-300"
            >
              Open the session
            </Link>
          </p>
        ) : (
          // w8i-words-nc (W8e-left-67, one place per fact): a Start that waits in line behind
          // another project's session, or is kept for later, is said on the project's line above
          // (with its Cancel); this line points to it. Before: "No session yet." beside it.
          <p className="text-sm text-neutral-500" data-testid="last-result-none">
            {project?.startsAfter || project?.startWait === "kept"
              ? NO_SESSION_YET_WAITS
              : "No session yet."}
          </p>
        )}
      </section>
      {next.length > 0 ? (
        <section aria-labelledby="next-title">
          <h2 id="next-title" className="font-semibold">
            Next
          </h2>
          <ul className="text-sm" data-testid="next">
            {/* sk-carried-nc (W8j-rvpw-crashrunning): '"X": not known now' while nothing is known. */}
            {withKeys(next).map(({ text, key }) => (
              <li key={key}>{nextLineNow(text, known)}</li>
            ))}
          </ul>
        </section>
      ) : null}
      {project?.joinedInto ? (
        // L4-github-115: a project closed into another keeps no files of its own; they are the
        // kept project's (never the docs clone's path with this project's id).
        <section aria-labelledby="files-title" data-testid="your-files">
          <h2 id="files-title" className="font-semibold">
            Your files
          </h2>
          <p className="mt-1 text-sm" data-testid="joined-files">
            Its files are in{" "}
            <Link
              to={`/projects/${encodeURIComponent(project.joinedInto.projectId)}/summary`}
              className="text-blue-700 hover:underline dark:text-blue-300"
            >
              "{project.joinedInto.name}"
            </Link>
            .
          </p>
        </section>
      ) : project?.repository ? (
        <RepositoryFiles
          projectId={projectId}
          repository={project.repository}
          version={version}
          card={project}
          changed={changed}
          onOtherRows={onOtherRows}
          onMoved={summary.reload}
        />
      ) : project?.folder ? (
        <section aria-labelledby="files-title" data-testid="your-files">
          <h2 id="files-title" className="font-semibold">
            Your files
          </h2>
          <div className="mt-1 space-y-1 text-sm">
            <FolderPath path={project.folder} name={folderNameOf(project, project.folder)} />
            {project.inStep ? (
              <InStepSection
                projectId={projectId}
                inStep={project.inStep}
                closed={project.status === "archived"}
              />
            ) : null}
            {changed.length > 0 ? (
              <p data-testid="changed-files">
                Changed by the last session:{" "}
                {changed.slice(0, 8).map((f, i) => (
                  <span key={f}>
                    {i > 0 ? ", " : ""}
                    <Link
                      to={`/projects/${encodeURIComponent(projectId)}/files?path=${encodeURIComponent(f)}`}
                      className="text-blue-700 hover:underline dark:text-blue-300"
                    >
                      {f}
                    </Link>
                  </span>
                ))}
                {changed.length > 8 ? ` and ${changed.length - 8} more` : ""}
              </p>
            ) : null}
            <Link
              to={`/projects/${encodeURIComponent(projectId)}/files`}
              className="text-blue-700 hover:underline dark:text-blue-300"
            >
              See every file
            </Link>
          </div>
        </section>
      ) : null}
    </div>
  );
}

/**
 * d1109-onerepo-link (ADR 0117, OR-07): the Overview's line about the repository, the daemon's
 * words (`ProjectCard.repositoryElsewhere`). The repository is also a Forerunner project that is
 * not on this computer: 'o/kite is also the Forerunner project "Kite club", which is not on this
 * computer.' with Take it over and its consequence line, unless another GitHub account worked
 * on it within 14 days (the line says when, and there is no button). Take it over runs
 * `repo.take_over`; the press is the yes, and Changes has its Undo. A project worked on together
 * with another Forerunner says so, with Details. No card in the Inbox: visible, not blocking.
 */
function RepositoryElsewhere({ projectId, project }: { projectId: string; project?: ProjectCard }) {
  const client = useClient();
  const store = useUiStore();
  const [details, setDetails] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // L4e-left-1: what Try again opened, kept once the line it stood beside is gone.
  const [reopened, setReopened] = useState<string | null>(null);
  // w8-together (OJ-11): Work together opens the join's dialog in its together form.
  const [together, setTogether] = useState(false);
  const line = project?.repositoryElsewhere ?? null;
  if (!line && !done && !reopened) return null;
  const takeOver = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await client.executeCommands({
        commands: [{ name: "repo.take_over", params: { project: projectId } }],
        wordsUsed: "Take it over (Overview)",
        source: "ui",
        projectId,
        confirm: "tap",
      });
      if (r.status === "done" || r.status === "partial") {
        setDone(r.sentence ?? null);
        await refreshProjects(client, store).catch(() => undefined);
      } else setError(r.reason ?? "The repository was not taken over.");
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="space-y-1 text-sm" data-testid="repository-elsewhere">
      {line ? (
        <p className="flex flex-wrap items-center gap-2">
          <span data-testid="repository-elsewhere-line">{line.text}</span>
          {line.kind === "elsewhere" && line.canWorkTogether ? (
            <Button
              variant="primary"
              onClick={() => setTogether(true)}
              disabled={busy}
              data-testid="repository-work-together"
              title={line.togetherLine}
            >
              Work together
            </Button>
          ) : null}
          {line.kind === "elsewhere" && line.canTakeOver ? (
            <Button
              variant="secondary"
              onClick={() => void takeOver()}
              disabled={busy}
              data-testid="repository-take-over"
            >
              {busy ? "Taking over…" : "Take it over"}
            </Button>
          ) : null}
          {line.details ? (
            <button
              type="button"
              className="text-blue-700 hover:underline dark:text-blue-300"
              onClick={() => setDetails((d) => !d)}
              aria-expanded={details}
              data-testid="repository-elsewhere-details-toggle"
            >
              Details
            </button>
          ) : null}
        </p>
      ) : null}
      {line?.tryAgainLine ? (
        <TakeOverTryAgain
          projectId={projectId}
          line={line.tryAgainLine}
          testId="repository-try-again"
          onOpened={setReopened}
        />
      ) : null}
      {reopened && !line?.tryAgainLine ? (
        <p data-testid="repository-try-again-opened" role="status">
          {reopened}
        </p>
      ) : null}
      {line?.togetherLine && line.canWorkTogether ? (
        <p
          className="text-xs text-neutral-600 dark:text-neutral-400"
          data-testid="repository-work-together-line"
        >
          {line.togetherLine}
        </p>
      ) : null}
      {line?.takeOverLine && line.canTakeOver ? (
        <p
          className="text-xs text-neutral-600 dark:text-neutral-400"
          data-testid="repository-take-over-line"
        >
          {line.takeOverLine}
        </p>
      ) : null}
      {together ? (
        <JoinProjectsDialog
          open={together}
          onClose={() => setTogether(false)}
          projectId={projectId}
          together
        />
      ) : null}
      {details && line?.details ? (
        <p
          className="text-xs text-neutral-600 dark:text-neutral-400"
          data-testid="repository-elsewhere-details"
        >
          {line.details}
        </p>
      ) : null}
      {done ? (
        <p data-testid="repository-took-over">
          {done}{" "}
          <Link to="/changes" className="text-blue-700 hover:underline dark:text-blue-300">
            Changes
          </Link>{" "}
          has its Undo.
        </p>
      ) : null}
      {error ? <ErrorBanner message={error} /> : null}
    </section>
  );
}

/**
 * d1109-onerepo-join (OJ-01, ADR 0117 amended): other projects on this computer work in the same
 * repository or folder (made before one repository was one project). The daemon's line
 * ('"Site" and "Kite club" both work in o/site.') with Make one project, which opens the dialog
 * where the person chooses the one to keep. Shown, not stopped: both keep working meanwhile.
 */
function SharedRepository({ projectId, project }: { projectId: string; project?: ProjectCard }) {
  const [open, setOpen] = useState(false);
  const line = project?.sharesRepositoryWith ?? null;
  if (!line) return null;
  return (
    <section className="space-y-1 text-sm" data-testid="shared-repository">
      <p className="flex flex-wrap items-center gap-2">
        <span data-testid="shared-repository-line">{line.text}</span>
        <Button
          variant="secondary"
          onClick={() => setOpen(true)}
          data-testid="make-one-project"
          title={MAKE_ONE_EXPLAIN}
        >
          Make one project
        </Button>
      </p>
      <p className="text-xs text-neutral-600 dark:text-neutral-400">{MAKE_ONE_EXPLAIN}</p>
      {open ? (
        <JoinProjectsDialog open={open} onClose={() => setOpen(false)} projectId={projectId} />
      ) : null}
    </section>
  );
}

/** OJ-06: the kept project's 'Includes the work of "Kite club".', each name opening its page. */
function IncludesWorkOf({ project }: { project?: ProjectCard }) {
  const line = project?.includesWorkOf ?? null;
  if (!line) return null;
  return (
    <p className="text-sm" data-testid="includes-work-of">
      Includes the work of{" "}
      {line.projects.map((p, i) => (
        <span key={p.id}>
          {i > 0 ? (i === line.projects.length - 1 ? " and " : ", ") : ""}
          <Link
            to={`/projects/${encodeURIComponent(p.id)}/summary`}
            className="text-blue-700 hover:underline dark:text-blue-300"
          >
            "{p.name}"
          </Link>
        </span>
      ))}
      .
    </p>
  );
}

/** The Settings row this project's research rule is changed on ('sites'). */
const WEB_ACCESS_ROW = "project.web_access";

/**
 * 'sites' (the owner's decision of 2026-11-02): one line on the Overview saying what research
 * may read on the web, "Research reads: any public website · Change". Change opens the same
 * dialog as the Settings row (Per project, "Web pages research may read"), with the same change
 * card; the line is the daemon's (`ProjectCard.researchReads`) and, after a change, the same
 * words from the row's new value until the daemon's card says something new (R-researchreads: a
 * later change made in chat, say, shows at once).
 */
function ResearchReads({ projectId, project }: { projectId: string; project?: ProjectCard }) {
  const client = useClient();
  const store = useUiStore();
  // The line a change from here set, shown only until the project's card is read again after
  // it (TR-9): the card is the one place of the fact. Before, the local line stayed while the
  // card still said the line it replaced, so a later change elsewhere that restored exactly
  // that line (Chat undoing the change) left the stale one showing.
  const [changed, setChanged] = useState<string | null>(null);
  const [row, setRow] = useState<SettingView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cardLine = project?.researchReads ?? null;
  const line = changed ?? cardLine;
  if (!line) return null;
  const rowOf = async () =>
    (await client.settings({ scope: "project", scopeId: projectId })).find(
      (s) => s.key === WEB_ACCESS_ROW && s.scopeId === projectId,
    ) ?? null;
  const command = row ? commandForSetting(row) : null;
  return (
    <section className="text-sm" data-testid="research-reads">
      <span data-testid="research-reads-line">{line}</span>
      {" · "}
      <button
        type="button"
        className="text-blue-700 hover:underline dark:text-blue-300"
        onClick={() => {
          setError(null);
          void rowOf()
            .then((r) => (r ? setRow(r) : setError("This project's setting was not found.")))
            .catch((e: unknown) => setError(describeError(e)));
        }}
        data-testid="research-reads-change"
      >
        Change
      </button>
      {error ? <ErrorBanner message={error} /> : null}
      {row && command ? (
        <SettingChangeDialog
          setting={row}
          command={command}
          onClose={() => setRow(null)}
          onChanged={() => {
            void rowOf()
              .then((r) => {
                if (r) setChanged(researchReadsLine(webAccessOf({ web_access: r.value as never })));
              })
              .then(() => refreshProjects(client, store))
              .catch(() => undefined)
              .finally(() => setChanged(null));
          }}
        />
      ) : null}
    </section>
  );
}

/**
 * Who checked a waiting pull request, in the order the groups are listed: a group says it once
 * over its PRs, and no PR is listed under a check it did not get. Review (2026-11-02): every PR
 * read "Reviewed by the critic.", Forerunner's status and plan-docs PRs too.
 */
type PrGroup = "critic" | "rebuilt" | "you" | "not-reviewed" | "docs" | "take-out" | "put-back";
const PR_GROUPS: { key: PrGroup; label: string }[] = [
  { key: "critic", label: "Reviewed by the critic" },
  // L4-github-124 (c): rebuilt without a closed pull request it built on; its review read work
  // that is gone, so it is not under "Reviewed by the critic" (each row's line says what to do).
  { key: "rebuilt", label: "Rebuilt since the critic's review: look at each before you merge" },
  { key: "you", label: "Accepted by you at sign-off" },
  { key: "not-reviewed", label: "Marked done without the critic's review" },
  { key: "docs", label: "Forerunner's docs, merge them when you like" },
  // merged-actions: "Take this work out" opened these; Merge takes the work out of main.
  { key: "take-out", label: "Taking work out: merging one removes that work from main" },
  { key: "put-back", label: "Putting work back: merging one brings that work back into main" },
];

function groupOf(pr: ProjectPullRequestView): PrGroup {
  if (pr.kind === "take_out") return "take-out";
  if (pr.kind === "put_back") return "put-back";
  if (pr.kind === "docs") return "docs";
  if (pr.rebuilt) return "rebuilt";
  if (pr.review === "critic") return "critic";
  if (pr.review === "you") return "you";
  return "not-reviewed";
}

/**
 * "Your files" of a project linked to a repository (design §3.4, §3.10; ADR 0106): the
 * repository with its page, and the pull requests that wait for the person to merge them, each
 * with its link, read from the git host when shown, grouped by who checked them (`PR_GROUPS`).
 * Before (GitHub walk, 2026-11-02) the result said "5 reviewed pull requests wait for you to
 * merge" and no screen but the Tasks row's small "PR" linked one; this page named a folder of
 * this computer that held none of that work.
 *
 * merge-in-app (the owner's decision of 2026-11-02): each row has **Merge**, which merges it in
 * the app (the pull requests it builds on first, each with a merge commit, through the safe
 * merge step), or the sentence that says why not; one line says who merges the project's
 * accepted work, with Change. The click is answered at once; the list is then read again every
 * `pollMs` until the rows it merges are gone (merged) or carry a sentence. Before, merging was
 * only on GitHub: "Merging on GitHub puts the work into the default branch."
 */
function RepositoryFiles({
  projectId,
  repository,
  version,
  card,
  changed,
  onOtherRows,
  onMoved,
  pollMs = MERGE_POLL_MS,
}: {
  projectId: string;
  repository: { fullName: string; url: string };
  version: string;
  /** The project's card as the store has it now: a new one each time the daemon says it changed. */
  card: ProjectCard;
  changed: string[];
  onOtherRows?: (rows: ProjectPullRequestView[]) => void;
  /** A listed pull request went or its merge moved: Last result names what merged since. */
  onMoved: () => void;
  pollMs?: number;
}) {
  const client = useClient();
  const prs = useAsync(
    (signal) => client.projectPullRequests(projectId, signal),
    [client, projectId],
  );
  const { reload } = prs;
  // W8i-f3-doubleread: only when the version changes, not as the list opens.
  useReloadOnChange(version, reload);
  useReloadOnChange(
    prs.data
      ? JSON.stringify([
          prs.data.waiting.map((w) => [w.number, w.merge?.state]),
          prs.data.closed?.map((x) => x.number),
        ])
      : "",
    onMoved,
  );
  // fixup-w8-github-feed (W8-feed-4): the block's read of GitHub changed: read the rows again.
  useEffect(() => {
    const on = (e: Event) => {
      if ((e as CustomEvent<{ projectId?: string }>).detail?.projectId === projectId) reload();
    };
    window.addEventListener(ON_GITHUB_CHANGED, on);
    return () => window.removeEventListener(ON_GITHUB_CHANGED, on);
  }, [projectId, reload]);
  // l4-github-carried (the bench walk of L4e-left-1): Try again that opened the take-over's docs
  // pull request changes the card's repository line, not the summary: read the list again then,
  // so the new pull request is listed at once (before: "No pull request waits for you." until a
  // reload).
  const takeOverOutcome = card?.repositoryElsewhere?.outcome ?? null;
  const lastTakeOverOutcome = useRef(takeOverOutcome);
  useEffect(() => {
    if (lastTakeOverOutcome.current === takeOverOutcome) return;
    lastTakeOverOutcome.current = takeOverOutcome;
    reload();
  }, [takeOverOutcome, reload]);
  // The Merge pressed last: what the daemon answered, the pull requests it merges, and the list
  // as it was read before the answer (until a read after it comes, the click's sentence stands).
  const [pressed, setPressed] = useState<{
    order: number[];
    sentence: string;
    before: ProjectPullRequestsView | null;
  } | null>(null);
  // The pull requests of a press the daemon has not answered yet: GitHub can take seconds, and the
  // rows say "Merging…" from the click on (the trial of 23 Dec 2026: the buttons only turned grey).
  const [asked, setAsked] = useState<number[]>([]);
  const [mergeError, setMergeError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const rowsListed: ProjectPullRequestView[] = prs.data?.waiting ?? [];
  // L3-github-10: a cancelled task's pull request still open on GitHub has its own heading,
  // with Open and no Merge; it waits for no merge.
  // fixup-w8-repo-guide (L4i-left-2): a docs pull request that names no project waits for no
  // Merge either; it is listed apart, as information, under "Also open on GitHub".
  // w8-github-feed (W8-feed-2): another Forerunner's pull requests are information, grouped by
  // whose they are ("Waiting for ada to merge"), with Open on GitHub only.
  const waiting = rowsListed.filter(
    (pr) => pr.kind !== "cancelled" && pr.kind !== "listed" && pr.kind !== "other",
  );
  const leftOpen = rowsListed.filter((pr) => pr.kind === "cancelled");
  const alsoOpen = rowsListed.filter((pr) => pr.kind === "listed");
  // w8-feed-tail (W8d-left-32a): never under "Your files" ('you' only for the person looking):
  // handed up to the Overview, which lists them outside it, once per pull request.
  const others = rowsListed.filter((pr) => pr.kind === "other");
  const othersKey = JSON.stringify(others);
  const othersRef = useRef(others);
  othersRef.current = others;
  useEffect(() => {
    if (othersKey) onOtherRows?.(othersRef.current);
  }, [othersKey, onOtherRows]);
  useEffect(() => () => onOtherRows?.([]), [onOtherRows]);
  const inFlight = (pr: ProjectPullRequestView) =>
    pr.merge?.state === "merging" || pr.merge?.state === "queued";
  // A row that changes without the person (it waits for checks, its own or those of one it merges
  // after, or merges now): each time the daemon says the project changed (a merge the watcher's
  // retry made is one), the list is read again. The status sentence and progress do not move on a
  // merge, so `version` alone missed it (bench, 2026-11-08: the rows stayed until a reload).
  const settling = useRef(false);
  settling.current = waiting.some((pr) => inFlight(pr) || pr.merge?.state === "waiting_checks");
  useEffect(() => {
    if (card && settling.current) reload();
  }, [card, reload]);
  // Follow a Merge while one of its pull requests is still listed as merging (a row that waits
  // for checks, its own or those of one it merges after, is not: the project event of the merge
  // that frees it reads the list again).
  const following =
    pressed !== null &&
    (prs.data === pressed.before ||
      pressed.order.some((n) => {
        const row = waiting.find((w) => w.number === n);
        return row ? inFlight(row) : false;
      }));
  useEffect(() => {
    if (!following) return;
    const t = setInterval(() => reload(), pollMs);
    return () => clearInterval(t);
  }, [following, reload, pollMs]);
  // What the Merge pressed last came to, once nothing of it is in flight (review, 2026-11-08: the
  // line kept the click's "Merging #12 and #13 in order." above rows that said neither could
  // merge). Unknown while the list cannot be read: the line goes and the error says why.
  const listed = prs.data !== null && prs.data !== undefined && !prs.data.error;
  // Said as merging: listed so, or pressed and not yet read again since.
  const showsMerging = (pr: ProjectPullRequestView) =>
    inFlight(pr) ||
    asked.includes(pr.number) ||
    (pressed !== null && prs.data === pressed.before && pressed.order.includes(pr.number));
  const outcome =
    pressed && listed && !following
      ? pressedOutcome(pressed.order, waiting, prs.data?.closed ?? [])
      : null;
  const press = async (pr: ProjectPullRequestView) => {
    setBusy(true);
    setAsked([...(pr.merge?.first ?? []), pr.number]);
    setMergeError(null);
    try {
      const answer = await client.mergePullRequest(projectId, pr.number);
      if (answer.state === "refused") {
        setPressed(null);
        setMergeError(answer.sentence);
      } else if (answer.state === "closed") {
        // F18 round 4: Forerunner's docs pull request had nothing left to add and was closed:
        // an outcome, said in the ordinary line Close uses, not as an error.
        setPressed(null);
        setCloseAnswer({ number: pr.number, sentence: answer.sentence, closed: true });
      } else setPressed({ order: answer.order, sentence: answer.sentence, before: prs.data });
      reload();
    } catch (e) {
      setMergeError(describeError(e));
    } finally {
      setAsked([]);
      setBusy(false);
    }
  };
  // merged-actions: "Open this version" puts a waiting pull request's files in a folder on this
  // computer (one per project at a time); the row then shows the folder with Open folder.
  const [previewing, setPreviewing] = useState<number | null>(null);
  const [previewed, setPreviewed] = useState<
    | (NonNullable<ProjectPullRequestView["preview"]> & {
        number: number;
      })
    | null
  >(null);
  const [previewError, setPreviewError] = useState<{ number: number; sentence: string } | null>(
    null,
  );
  const openVersion = async (pr: ProjectPullRequestView) => {
    setPreviewing(pr.number);
    setPreviewError(null);
    try {
      const answer = await client.previewPullRequest(projectId, pr.number);
      if (answer.state === "ready" && answer.folder) {
        setPreviewed({ number: pr.number, folder: answer.folder, sentence: answer.sentence });
        reload();
      } else setPreviewError({ number: pr.number, sentence: answer.sentence });
    } catch (e) {
      setPreviewError({ number: pr.number, sentence: describeError(e) });
    } finally {
      setPreviewing(null);
    }
  };
  // The row's preview as the daemon lists it; the answer's until the list is read again.
  const previewOf = (pr: ProjectPullRequestView) =>
    pr.preview ?? (previewed?.number === pr.number ? previewed : null);
  // L4-github-130 (the owner's decision of 2026-11-18): Close on a cancelled task's pull request
  // still open on GitHub. The daemon answers once GitHub closed it; the list is read again, so
  // the row goes. A refusal or a GitHub failure is said on the row, which stays.
  const [closing, setClosing] = useState<number | null>(null);
  const [closeAnswer, setCloseAnswer] = useState<{
    number: number;
    sentence: string;
    closed: boolean;
  } | null>(null);
  const closePr = async (pr: ProjectPullRequestView) => {
    setClosing(pr.number);
    setCloseAnswer(null);
    try {
      const answer = await client.closePullRequest(projectId, pr.number);
      setCloseAnswer({
        number: pr.number,
        sentence: answer.sentence,
        closed: answer.state === "closed",
      });
      reload();
    } catch (e) {
      setCloseAnswer({ number: pr.number, sentence: describeError(e), closed: false });
    } finally {
      setClosing(null);
    }
  };
  const mode = prs.data?.mode;
  const kind = prs.data?.errorKind;
  return (
    <section aria-labelledby="files-title" data-testid="your-files">
      <h2 id="files-title" className="font-semibold">
        Your files
      </h2>
      <div className="mt-1 space-y-2 text-sm">
        <p data-testid="repository">
          On GitHub:{" "}
          <ExternalLink href={repository.url} variant="inline" testId="repository-link">
            {repository.fullName}
          </ExternalLink>
        </p>
        {mode ? (
          <p data-testid="merge-mode">
            Merging:{" "}
            {mode.key === "after_review" ? "automatically after review" : "you press Merge"} ·{" "}
            <Link
              to={`/settings#setting-merge_mode-${projectId}`}
              className="text-blue-700 hover:underline dark:text-blue-300"
              data-testid="merge-mode-change"
            >
              Change
            </Link>
          </p>
        ) : null}
        {prs.error && !prs.data ? <ErrorBanner message={prs.error} onRetry={prs.reload} /> : null}
        {prs.data?.error ? (
          <p
            className="flex flex-wrap items-center gap-2 text-neutral-600 dark:text-neutral-400"
            data-testid="prs-error"
          >
            <span>{prs.data.error}</span>
            {kind === "no_token" || kind === "refused" ? (
              <Link to="/setup" className={buttonClassName("secondary")} data-testid="prs-connect">
                Connect GitHub
              </Link>
            ) : null}
          </p>
        ) : null}
        {pressed && (following || outcome) ? (
          <p data-testid="merge-answer" role="status">
            {outcome ?? pressed.sentence}
          </p>
        ) : null}
        {mergeError ? (
          <p className="text-red-700 dark:text-red-300" data-testid="merge-error" role="alert">
            {mergeError}
          </p>
        ) : null}
        {closeAnswer?.closed ? (
          <p data-testid="pr-close-answer" role="status">
            {closeAnswer.sentence}
          </p>
        ) : null}
        {waiting.length > 0 ? (
          <div data-testid="prs-waiting">
            <h3 className="font-medium">Waiting for you to merge</h3>
            <p className="text-xs text-neutral-500">
              Merge puts the work into main with a merge commit; one that builds on others merges
              them first.
            </p>
            {PR_GROUPS.map((group) => {
              const prsOf = waiting.filter((pr) => groupOf(pr) === group.key);
              if (!prsOf.length) return null;
              return (
                <div key={group.key} data-testid={`prs-${group.key}`} className="mt-1">
                  <p className="text-xs text-neutral-600 dark:text-neutral-400">{group.label}</p>
                  <ul className="space-y-0.5">
                    {prsOf.map((pr) => (
                      <li
                        key={pr.number}
                        data-testid="pr-waiting"
                        data-number={pr.number}
                        data-merge-state={pr.merge?.state ?? "ready"}
                        className="flex flex-wrap items-center gap-2"
                      >
                        <span>
                          "{pr.title}" · pull request #{pr.number}
                        </span>
                        <ExternalLink href={pr.url} variant="inline" testId="pr-waiting-link">
                          Open
                        </ExternalLink>
                        {showsMerging(pr) ? (
                          <span
                            className="text-neutral-600 dark:text-neutral-400"
                            data-testid="pr-merging"
                          >
                            Merging…
                          </span>
                        ) : pr.merge?.canMerge !== false ? (
                          <Button
                            variant="secondary"
                            className="px-2 py-0.5 text-xs"
                            disabled={busy || following}
                            title={
                              pr.merge?.first.length
                                ? `Merges ${andWords(pr.merge.first.map((n) => `#${n}`))} first, then this one.`
                                : "Puts it into main with a merge commit."
                            }
                            onClick={() => void press(pr)}
                            data-testid="pr-merge"
                          >
                            Merge
                          </Button>
                        ) : null}
                        {pr.merge?.first.length && pr.merge.canMerge && !showsMerging(pr) ? (
                          <span className="text-xs text-neutral-500" data-testid="pr-merge-first">
                            Merges {andWords(pr.merge.first.map((n) => `#${n}`))} first.
                          </span>
                        ) : null}
                        {pr.merge?.sentence ? (
                          <span
                            className="basis-full text-xs text-neutral-600 dark:text-neutral-400"
                            data-testid="pr-merge-sentence"
                          >
                            {pr.merge.sentence}
                          </span>
                        ) : null}
                        {pr.folder ? (
                          // W15-05: the task's folder the merge waits on, with Open folder, so
                          // the sentence's way out ("take them out") can be done from here.
                          <span className="basis-full text-xs" data-testid="pr-wait-folder">
                            <FolderPath
                              path={pr.folder}
                              testId="pr-wait-folder-path"
                              explain="Opens this task's folder on this computer."
                            />
                          </span>
                        ) : null}
                        <PreviewOfRow
                          pr={pr}
                          preview={previewOf(pr)}
                          busy={previewing !== null}
                          pressing={previewing === pr.number}
                          error={previewError?.number === pr.number ? previewError.sentence : null}
                          onOpen={() => void openVersion(pr)}
                        />
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        ) : prs.data && !prs.data.error ? (
          <p className="text-neutral-600 dark:text-neutral-400" data-testid="prs-none">
            No pull request waits for you.
          </p>
        ) : null}
        {leftOpen.length > 0 ? (
          <div data-testid="prs-cancelled">
            <h3 className="font-medium">Cancelled, still open on GitHub</h3>
            <p className="text-xs text-neutral-500" data-testid="prs-cancelled-explain">
              {leftOpen.length === 1
                ? "Its task was cancelled: close its pull request, or reopen the task in Tasks."
                : "Their tasks were cancelled: close each pull request, or reopen its task in Tasks."}
            </p>
            <ul className="space-y-0.5">
              {leftOpen.map((pr) => (
                <li
                  key={pr.number}
                  data-testid="pr-cancelled"
                  data-number={pr.number}
                  className="flex flex-wrap items-center gap-2"
                >
                  <span>
                    "{pr.title}" · pull request #{pr.number}
                  </span>
                  <ExternalLink href={pr.url} variant="inline" testId="pr-cancelled-link">
                    Open
                  </ExternalLink>
                  <Button
                    variant="secondary"
                    className="px-2 py-0.5 text-xs"
                    disabled={closing !== null}
                    title={CLOSE_PULL_REQUEST_EXPLAIN}
                    onClick={() => void closePr(pr)}
                    data-testid="pr-cancelled-close"
                  >
                    {closing === pr.number ? "Closing…" : "Close"}
                  </Button>
                  {/* L4i-left-10: Close's consequence as visible text beside the button. */}
                  <span
                    className="basis-full text-xs text-neutral-600 dark:text-neutral-400"
                    data-testid="pr-cancelled-close-explain"
                  >
                    {CLOSE_PULL_REQUEST_EXPLAIN}
                  </span>
                  {closeAnswer && !closeAnswer.closed && closeAnswer.number === pr.number ? (
                    <span
                      className="basis-full text-xs text-red-700 dark:text-red-300"
                      data-testid="pr-close-error"
                      role="alert"
                    >
                      {closeAnswer.sentence}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {alsoOpen.length > 0 ? (
          // fixup-w8-repo-guide (L4i-left-2): another person's or another Forerunner's docs pull
          // request that names no project, as information only: Open, its one line, no Merge
          // and no Open this version. Before, it was listed under "Waiting for you to merge" >
          // "Forerunner's docs, merge them when you like" as "The project's standard docs".
          <div data-testid="prs-listed">
            <h3 className="font-medium">Also open on GitHub</h3>
            <ul className="space-y-0.5">
              {alsoOpen.map((pr) => (
                <li
                  key={pr.number}
                  data-testid="pr-listed"
                  data-number={pr.number}
                  className="flex flex-wrap items-center gap-2"
                >
                  <span data-testid="pr-listed-title">{pr.title}</span>
                  <ExternalLink href={pr.url} variant="inline" testId="pr-listed-link">
                    Open
                  </ExternalLink>
                  {pr.merge?.sentence ? (
                    <span
                      className="basis-full text-xs text-neutral-600 dark:text-neutral-400"
                      data-testid="pr-listed-sentence"
                    >
                      {pr.merge.sentence}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {changed.length > 0 ? (
          <p data-testid="changed-files">
            Changed by the last session: {changed.slice(0, 8).join(", ")}
            {changed.length > 8 ? ` and ${changed.length - 8} more` : ""}
          </p>
        ) : null}
      </div>
    </section>
  );
}

/** What "Open this version" says on its button (design §3.4: one line per action). */
export const OPEN_VERSION_EXPLAIN =
  "Puts its files in a folder on this computer, to try before you merge it.";

/**
 * A waiting pull request's "Open this version" (merged-actions, the owner's decision of
 * 2026-11-02, "pr_preview"): the button, and once there is one, the folder with Open folder and
 * the one sentence ("#7 as it would be merged. Changes here are not kept.").
 */
function PreviewOfRow({
  pr,
  preview,
  busy,
  pressing,
  error,
  onOpen,
}: {
  pr: ProjectPullRequestView;
  preview: { folder: string; sentence: string } | null;
  busy: boolean;
  pressing: boolean;
  error: string | null;
  onOpen: () => void;
}) {
  return (
    <>
      <Button
        variant="ghost"
        className="px-2 py-0.5 text-xs"
        disabled={busy}
        title={OPEN_VERSION_EXPLAIN}
        onClick={onOpen}
        data-testid="pr-preview"
      >
        {pressing ? "Opening…" : "Open this version"}
      </Button>
      {error ? (
        <span
          className="basis-full text-xs text-red-700 dark:text-red-300"
          data-testid="pr-preview-error"
          role="alert"
        >
          {error}
        </span>
      ) : null}
      {preview ? (
        <span
          className="basis-full space-y-1 text-xs text-neutral-600 dark:text-neutral-400"
          data-testid="pr-preview-block"
          data-number={pr.number}
        >
          <span className="block" data-testid="pr-preview-sentence">
            {preview.sentence}
          </span>
          <FolderPath
            path={preview.folder}
            testId="pr-preview-folder"
            explain={`Opens #${pr.number}'s version on this computer.`}
          />
        </span>
      ) : null}
    </>
  );
}

/** How often the Overview reads the pull requests again while a Merge it pressed runs. */
export const MERGE_POLL_MS = 1500;

/**
 * What a Merge came to once none of its pull requests is in flight: "Merged #2, #3 and #4."
 * when all are gone from the list (merged); otherwise those not merged, whose rows each say why
 * (a check failed, it waits for its checks or behind one that does, a rule): "Merged #2. #3 and
 * #4 are not merged yet: each row below says why." F18 (U-107, round 5): a docs pull request the
 * Merge closed in the background instead (the view's `closed`) is said with the daemon's
 * sentence ("Closed #5: main already has everything it added."), never as merged.
 */
function pressedOutcome(
  order: readonly number[],
  waiting: readonly ProjectPullRequestView[],
  closed: readonly { number: number; sentence: string }[],
) {
  const name = (n: number) => `#${n}`;
  const left = order.filter((n) => waiting.some((w) => w.number === n));
  const closedOf = (n: number) => closed.find((c) => c.number === n);
  const shut = order.filter((n) => !left.includes(n) && closedOf(n));
  const merged = order.filter((n) => !left.includes(n) && !closedOf(n));
  const done = [
    merged.length ? `Merged ${andWords(merged.map(name))}.` : "",
    ...shut.map((n) => closedOf(n)?.sentence ?? ""),
  ]
    .filter(Boolean)
    .join(" ");
  if (!left.length) return done;
  const notYet =
    left.length === 1
      ? `${name(left[0] as number)} is not merged yet: the row below says why.`
      : `${andWords(left.map(name))} are not merged yet: each row below says why.`;
  return done ? `${done} ${notYet}` : notYet;
}

/** "#2, #3 and #4". */
function andWords(items: readonly string[]): string {
  return items.length <= 1
    ? (items[0] ?? "")
    : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}
