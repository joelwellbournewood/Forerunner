import { useNavigate } from "react-router";
import { Button } from "../components/ui.tsx";
import { useUiState, useUiStore } from "../store/context.tsx";
import type { ArrivedNotice } from "../store/store.ts";

/** Who answered, and where: the notice's first line. */
export function arrivedTitle(a: ArrivedNotice, projectName: string | null): string {
  const where = projectName ? ` in ${projectName}` : "";
  if (a.from === "agent") return `The agent on "${a.title ?? "your task"}" answered you${where}`;
  return a.failed ? `Chat could not answer you${where}` : `Chat answered you${where}`;
}

/**
 * ADR 0129 (D10): the person asks something, goes on elsewhere in the app, and is told when the
 * answer is there. One notice for each conversation not on the screen; it stays until the person
 * opens the conversation or puts it away.
 */
export function ArrivedNotices({ onShowTalk }: { onShowTalk: () => void }) {
  const store = useUiStore();
  const navigate = useNavigate();
  const arrived = useUiState((s) => s.arrived);
  const projects = useUiState((s) => s.projects);

  const show = (a: ArrivedNotice) => {
    store.dispatch({ type: "arrived.dismiss", key: a.key });
    if (a.projectId) navigate(`/projects/${encodeURIComponent(a.projectId)}/chat`);
    else {
      // The conversation outside any project is Talk's, on a page of no project.
      navigate("/");
      onShowTalk();
    }
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed right-4 bottom-4 z-40 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2"
      data-testid="arrived"
    >
      {arrived.map((a) => (
        <div
          key={a.key}
          className="rounded-lg border border-neutral-300 bg-white p-3 text-sm shadow-lg dark:border-neutral-700 dark:bg-neutral-900"
          data-testid="arrived-notice"
        >
          <p className="font-medium">
            {arrivedTitle(a, projects.find((p) => p.id === a.projectId)?.name ?? null)}
          </p>
          <p className="mt-1 line-clamp-2 text-neutral-600 dark:text-neutral-300">{a.text}</p>
          <div className="mt-2 flex gap-2">
            <Button onClick={() => show(a)} data-testid="arrived-show">
              Show
            </Button>
            <Button
              variant="ghost"
              onClick={() => store.dispatch({ type: "arrived.dismiss", key: a.key })}
              data-testid="arrived-dismiss"
            >
              Dismiss
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}
