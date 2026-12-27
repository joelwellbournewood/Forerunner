import { NO_SUCH_PROJECT } from "@forerunner/runtime/daemon/api-types";
import { joinedTasksSentence } from "@forerunner/runtime/daemon/join-words";
import { useEffect, useState } from "react";
import { Link, Navigate, NavLink, useLocation, useParams } from "react-router";
import { ProjectStatus } from "../components/ProjectState.tsx";
import { Button, buttonClassName, ErrorBanner, Loading } from "../components/ui.tsx";
import { closedChatOf } from "../lib/closed-chat.ts";
import { openSessionLabel, useRunKnown } from "../lib/run-known.ts";
import { useAsync } from "../lib/use-async.ts";
import { useClient, useUiState, useUiStore } from "../store/context.tsx";
import { ChatTab } from "./project/ChatTab.tsx";
import { CloudWorkCard } from "./project/CloudWork.tsx";
import { CostsTab } from "./project/CostsTab.tsx";
import { CreateRepoDialog, ownFolderOnly } from "./project/CreateRepoDialog.tsx";
import { DataTab } from "./project/DataTab.tsx";
import { DocsTab } from "./project/DocsTab.tsx";
import { FilesTab } from "./project/FilesTab.tsx";
import { IntakeBanner, useIntakeStatus } from "./project/IntakeBanner.tsx";
import { ReviewsTab } from "./project/ReviewsTab.tsx";
import { SessionsTab } from "./project/SessionsTab.tsx";
import { StartSessionDialog } from "./project/StartSessionDialog.tsx";
import { SummaryTab } from "./project/SummaryTab.tsx";
import { TasksTab } from "./project/TasksTab.tsx";
import { TimelineTab } from "./project/TimelineTab.tsx";

/** W15B-02, OJ-06: a removed project's Tasks tab with no task (its Chat: `closedChatOf`). */
const REMOVED_TASKS = "No tasks: this project was removed.";

/**
 * The project's tabs (design §6): Overview, Tasks, Timeline, Chat and Files in the bar; Sessions,
 * Docs, Reviews, Costs and Data behind More (same routes, one click away). The Timeline (the
 * owner's decision D11 of 2026-12-22, ADR 0129) took the place of Plan, whose address leads to it. Sessions is first
 * behind More (the owner's decision D2 of 2026-11-09, ADR 0116): the list is looked back on, so
 * it is one click from the Overview's "All N sessions" and every session page's "All sessions",
 * not a fifth tab in the bar. The Overview keeps the address `summary` it had as the Summary
 * tab, so every link to it still works.
 */
export const PROJECT_TABS = [
  { id: "summary", label: "Overview", more: false },
  { id: "tasks", label: "Tasks", more: false },
  { id: "timeline", label: "Timeline", more: false },
  { id: "chat", label: "Chat", more: false },
  { id: "files", label: "Files", more: false },
  { id: "sessions", label: "Sessions", more: true },
  { id: "docs", label: "Docs", more: true },
  { id: "reviews", label: "Reviews", more: true },
  { id: "costs", label: "Costs", more: true },
  { id: "data", label: "Data", more: true },
] as const;
export type ProjectTabId = (typeof PROJECT_TABS)[number]["id"];

function isTab(value: string | undefined): value is ProjectTabId {
  return PROJECT_TABS.some((t) => t.id === value);
}

const TASKS_FILTER_KEYS = ["status", "who", "q"] as const;

/** The Tasks tab's filters (status, who, q) of an address's query, the rest dropped. */
export function tasksFilters(search: string): string {
  const from = new URLSearchParams(search);
  const kept = new URLSearchParams();
  for (const key of TASKS_FILTER_KEYS) {
    const v = from.get(key);
    if (v) kept.set(key, v);
  }
  const out = kept.toString();
  return out ? `?${out}` : "";
}

/** What Start does, said with the button (design §3.6). */
const START_EXPLAIN = "Works until nothing more can run, the budget is used, or you stop it.";

/**
 * Project page (design §3.4, spec K.2): `/projects/:id/:tab?`. The header is the project's
 * name, its status in one sentence (design §2) with the one button it offers (never a second
 * start: later #56), and Start session, which reads "Open running session" while a session
 * works on it. The card shown is
 * the store's live copy (it follows `project.changed`, the Inbox and the sessions), so the
 * header never goes stale after a session. Opening a project does not change the active
 * project (U-056); the header's switcher names the project on screen.
 */
export function ProjectPage() {
  const { id = "", tab } = useParams();
  const location = useLocation();
  const client = useClient();
  const store = useUiStore();
  const cached = useUiState((s) => s.projects.find((p) => p.id === id) ?? null);
  const project = useAsync((signal) => client.project(id, signal), [client, id]);
  const intakeView = useIntakeStatus(id).data;
  const intake = intakeView?.state ?? null;
  const [startOpen, setStartOpen] = useState(false);
  const [repoOpen, setRepoOpen] = useState(false);
  // sk-carried-nc (W8j-rvpw-crashrunning): whether a run is known now (the service answers).
  const known = useRunKnown();

  useEffect(() => {
    const card = project.data;
    if (!card) return;
    // w8j-start-truth (W8i-f3-doubleread): the page's own read that says what the list already
    // said keeps the card's object, so the Overview's 'On GitHub' block (which reads again when
    // its card changes) is read once as the page opens. Before, opened from the Inbox, the same
    // card came back as a new object after the Overview's reads and GitHub was read again.
    const held = store.getState().projects.find((p) => p.id === card.id);
    if (held && JSON.stringify(held) === JSON.stringify(card)) return;
    store.dispatch({ type: "project.upsert", project: card });
  }, [project.data, store]);

  if (tab === "overview")
    return (
      <Navigate to={`/projects/${encodeURIComponent(id)}/summary${location.search}`} replace />
    );
  if (tab === "plan")
    return <Navigate to={`/projects/${encodeURIComponent(id)}/timeline`} replace />;
  if (!isTab(tab)) return <Navigate to={`/projects/${encodeURIComponent(id)}/summary`} replace />;

  // The live copy first: the page's own read is only for a project the list does not have yet.
  const view = cached ?? project.data;
  if (!view && project.loading) return <Loading what="project" />;
  // w8h-own-devices-rest (W8g-od2-retry): a project this computer does not have (the daemon's
  // 404) offers the way back to Home, which its sentence names; Retry could not help there.
  // Another failure (the daemon did not answer) keeps Retry.
  if (!view)
    return (
      <ErrorBanner
        message={project.error ?? NO_SUCH_PROJECT}
        onRetry={project.reload}
        {...(project.errorStatus === 404
          ? {
              action: (
                <Link
                  to="/"
                  className={buttonClassName("secondary")}
                  data-testid="unknown-project-home"
                >
                  Open Home
                </Link>
              ),
            }
          : {})}
      />
    );

  const base = `/projects/${encodeURIComponent(id)}`;
  // W15B-02: a project whose creation was undone (GET /projects/:id says `archived`) starts
  // nothing: its page says so and offers no start, no repository and no plan's Retry (an old
  // notification or a bookmark still opens it; the daemon refuses any start of it anyway).
  // OJ-06 (d1109-onerepo-join): a project closed into another by Make one project is no removed
  // one: its page reads where its work went ('Joined into "Site" on 9 Nov.') with Open it, and
  // offers no start; its sessions, changes, costs and chat stay readable here.
  const joined = view.joinedInto ?? null;
  const removed = view.status === "archived" && !joined;
  const closed = removed || !!joined;
  // OJ-06 (d1109-onerepo-join, fixup): a closed project takes no new work (the daemon refuses it
  // in words), so its Tasks tab offers no New task and its Chat is kept to read; each says where
  // the work is now, with Open it for a joined project.
  const into = joined ? `/projects/${encodeURIComponent(joined.projectId)}` : null;
  const closedTasks = joined
    ? { text: joinedTasksSentence(joined.name), to: `${into}/tasks` }
    : removed
      ? { text: REMOVED_TASKS, to: null }
      : null;
  // l4-chat-carried (C4-left-9): the same line as Talk's on this page (`closedChatOf`).
  const closedChat = closedChatOf(view);
  // The plan banner says "Drafting the plan…" / "Waiting for you: approve the plan" itself.
  // L4c-left-4 (l4-github-carried): a plan waiting for approval is the status sentence's first
  // case ("Waiting for you: approve the plan" with Open), so while the banner says it the status
  // line is not shown also for a project that has tasks already (Add to it); before, the page
  // said it twice.
  const planBanner =
    !closed &&
    (intake === "pending" ||
      ((view.progress?.total ?? 0) === 0 &&
        (intake === "drafting" ||
          intake === "failed" ||
          intake === "waiting" ||
          intake === "rejected")));
  const moreTabs = PROJECT_TABS.filter((t) => t.more);
  const inMore = moreTabs.some((t) => t.id === tab);
  const tabClass = ({ isActive }: { isActive: boolean }) =>
    `whitespace-nowrap px-3 py-1.5 text-sm ${
      isActive
        ? "border-b-2 border-blue-600 font-medium"
        : "text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100"
    }`;
  // A tab keeps only the Tasks tab's filters (they survive a look at another tab); a file's
  // path, an open task or a review belong to the tab they were opened on (later #57: Files
  // then Tasks gave /tasks?path=script.js).
  const tabTo = (t: ProjectTabId) => ({
    pathname: `${base}/${t}`,
    search: tasksFilters(location.search),
  });

  return (
    <section aria-labelledby="project-title" className="flex h-full flex-col">
      <header className="mb-3 space-y-2" data-testid="project-header">
        <div className="flex flex-wrap items-center gap-3">
          <h1 id="project-title" className="text-xl font-semibold">
            {view.name}
          </h1>
          {/* The status sentence with its one button, except a start: Start session beside it
              is the one start button (later #56: "Continue" and "Start session" opened the same
              dialog). */}
          {joined ? (
            <p
              className="flex flex-wrap items-center gap-2 text-sm text-neutral-600 dark:text-neutral-400"
              data-testid="project-joined"
            >
              {joined.text}
              <Link
                to={`/projects/${encodeURIComponent(joined.projectId)}/summary`}
                className={buttonClassName("secondary")}
                data-testid="project-joined-open"
              >
                Open it
              </Link>
            </p>
          ) : removed ? (
            <p
              className="text-sm text-neutral-600 dark:text-neutral-400"
              data-testid="project-removed"
            >
              This project was removed.
            </p>
          ) : planBanner ? null : (
            <ProjectStatus project={view} testId="project-status" showAction={!view.working} />
          )}
          <div className="ml-auto flex gap-2">
            {!closed && view.repos && (view.repos.length === 0 || ownFolderOnly(view)) ? (
              <Button
                variant="ghost"
                onClick={() => setRepoOpen(true)}
                data-testid="create-repo"
                title={
                  ownFolderOnly(view)
                    ? "The project is in your folder only. Connected, the folder and a GitHub repository are kept in step"
                    : "The project has no repository: its tasks run in the project's folder on this computer"
                }
              >
                {ownFolderOnly(view) ? "Connect to GitHub" : "Create a repository"}
              </Button>
            ) : null}
            {/* l4-starts-sessions (L4-money-209): while a start of this project waits behind
                another project's session (`startsAfter`), its line says so with Cancel and the
                header offers no second Start. l4-starts-carried (L4g-left-4): nor while the
                project's own session waits to go on or a Start is kept for the reset
                (`startWait`): the wait carries its Cancel, and a Start would start nothing. */}
            {view.working ? (
              <Link
                to={`/sessions/${encodeURIComponent(view.working.sessionId)}`}
                className={buttonClassName("primary")}
                data-testid="open-running-session"
              >
                {/* w8h-own-devices-rest: a gone computer's session is not said to run;
                    sk-carried-nc (W8j-rvpw-crashrunning): nor one while nothing is known. */}
                {openSessionLabel(view.working, known)}
              </Link>
            ) : closed || view.startsAfter || view.startWait || view.cloud?.live ? null : (
              <Button
                variant="primary"
                onClick={() => setStartOpen(true)}
                data-testid="start-session"
                title={START_EXPLAIN}
              >
                Start session
              </Button>
            )}
          </div>
        </div>
        <p className="text-sm text-neutral-600 dark:text-neutral-400">{view.goal}</p>
        {project.error && !cached ? (
          <ErrorBanner message={project.error} onRetry={project.reload} />
        ) : null}
      </header>
      {/* U-046: the plan from the brief, drafting, waiting in the Inbox or failed with a Retry. */}
      {closed ? null : <IntakeBanner projectId={id} />}
      {view.cloud ? <CloudWorkCard key={view.cloud.id} work={view.cloud} /> : null}
      <nav
        className="mb-3 flex items-end gap-1 overflow-x-auto border-b border-neutral-200 dark:border-neutral-800"
        aria-label="Project tabs"
        data-testid="project-tabs"
      >
        {PROJECT_TABS.filter((t) => !t.more).map((t) => (
          <NavLink key={t.id} to={tabTo(t.id)} data-testid={`tab-${t.id}`} className={tabClass}>
            {t.label}
          </NavLink>
        ))}
        <details className="relative" open={inMore} data-testid="tab-more">
          <summary
            className={`cursor-pointer list-none whitespace-nowrap px-3 py-1.5 text-sm ${
              inMore
                ? "border-b-2 border-blue-600 font-medium"
                : "text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100"
            }`}
          >
            More ▾
          </summary>
          <span className="flex">
            {moreTabs.map((t) => (
              <NavLink key={t.id} to={tabTo(t.id)} data-testid={`tab-${t.id}`} className={tabClass}>
                {t.label}
              </NavLink>
            ))}
          </span>
        </details>
      </nav>
      <div className="min-h-0 flex-1" data-testid={`tab-panel-${tab}`}>
        {tab === "summary" ? (
          <SummaryTab
            projectId={id}
            project={view}
            // U-111 (W8j-lce-plan-answer): the plan card the banner shows is not listed again.
            planCardId={!closed && intake === "pending" ? (intakeView?.requestId ?? null) : null}
          />
        ) : null}
        {tab === "sessions" ? <SessionsTab projectId={id} project={view} /> : null}
        {tab === "timeline" ? <TimelineTab projectId={id} project={view} /> : null}
        {tab === "tasks" ? (
          <TasksTab projectId={id} defaultRiskTier={view.defaultRiskTier} closed={closedTasks} />
        ) : null}
        {tab === "files" ? <FilesTab projectId={id} repository={view?.repository ?? null} /> : null}
        {tab === "docs" ? <DocsTab projectId={id} project={view} /> : null}
        {tab === "reviews" ? <ReviewsTab projectId={id} /> : null}
        {tab === "costs" ? <CostsTab projectId={id} /> : null}
        {tab === "data" ? <DataTab projectId={id} /> : null}
        {tab === "chat" ? (
          <ChatTab projectId={id} defaultRiskTier={view.defaultRiskTier} closed={closedChat} />
        ) : null}
      </div>
      {repoOpen && !closed ? (
        <CreateRepoDialog
          open={repoOpen}
          onClose={() => setRepoOpen(false)}
          projectId={id}
          projectName={view.name}
          ownFolder={ownFolderOnly(view)}
          onCreated={project.reload}
        />
      ) : null}
      <StartSessionDialog
        open={startOpen && !closed}
        onClose={() => setStartOpen(false)}
        projectId={id}
      />
    </section>
  );
}
