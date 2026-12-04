import type { ProjectCard, TaskView } from "../api/client.ts";
import { useUiState } from "../store/context.tsx";
import type { UiState } from "../store/store.ts";

/**
 * sk-carried-nc (W8j-rvpw-crashrunning, never cut: a false sentence after a crash). While
 * Forerunner's background service does not answer (the pill says "not connected"), nothing here
 * knows whether a session still runs: the run bar says "Not known now: ..." (W8j-fxcr-stalerun),
 * and every other place that says a session runs follows it, through this one helper. Before,
 * after a hard kill with the app open, the project header kept 'The coder works on "X" (1 of 2
 * done)', the Last result "Running now", Next '"X": Running', the Tasks row "Running" and the
 * button "Open running session", on the project page and on Home. They read again as soon as the
 * service answers (the store's `onUp` re-reads the projects and the run).
 */

/** Whether what runs is known now: false while the background service does not answer. */
export function runKnownOf(state: Pick<UiState, "connection">): boolean {
  return state.connection.status !== "disconnected";
}

/** `runKnownOf` for a component: it follows the connection. */
export function useRunKnown(): boolean {
  return useUiState(runKnownOf);
}

/** A task's status while nothing is known of its run: the run bar's words, short. */
export const RUN_NOT_KNOWN_LABEL = "Not known now";

/** The display keys that say a session works on the task now. */
const RUNNING_KEYS = new Set(["running", "review"]);

/**
 * A task's status as shown now: a running one (or one being reviewed) reads "Not known now"
 * while nothing is known, with no agent, no "for 3 min" and no "The coder is working on it.".
 * Its key stays, so its actions and the Status filter are the same once the service answers.
 */
export function displayNow<
  D extends Pick<
    NonNullable<TaskView["display"]>,
    "key" | "label" | "tone" | "agentName" | "since" | "detail"
  >,
>(display: D, known: boolean): D {
  if (known || !RUNNING_KEYS.has(display.key)) return display;
  return {
    ...display,
    label: RUN_NOT_KNOWN_LABEL,
    tone: "neutral",
    agentName: null,
    since: null,
    detail: null,
  };
}

/** The labels a Next line ends with for a task a session works on ('"X": Running'). */
const RUNNING_LINE = /: (Running|Being reviewed)$/;

/** An Overview Next line as shown now: '"X": not known now' for a running task while not known. */
export function nextLineNow(line: string, known: boolean): string {
  return known ? line : line.replace(RUNNING_LINE, `: ${RUN_NOT_KNOWN_LABEL.toLowerCase()}`);
}

/**
 * A project's status sentence as shown now: none for "The coder works on ..." while nothing is
 * known (the run bar says it once; the header and Home's card say nothing of a run).
 */
export function statusLineNow<L extends NonNullable<ProjectCard["statusLine"]>>(
  line: L | null | undefined,
  known: boolean,
): L | null {
  if (!line) return null;
  return !known && line.kind === "working" ? null : line;
}

/**
 * The project header's button to a session: "Open running session" only while it is known to
 * run; "Open the session" while its computer was not seen lately or nothing is known.
 */
export function openSessionLabel(
  working: Pick<NonNullable<ProjectCard["working"]>, "elsewhere">,
  known: boolean,
): string {
  return !known || working.elsewhere === "gone" ? "Open the session" : "Open running session";
}
