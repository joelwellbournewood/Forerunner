import type { NavigateFunction } from "react-router";
import type { ThemePreference, UiState } from "../store/store.ts";

/** One entry of the command palette. */
export interface Command {
  id: string;
  title: string;
  /** Secondary text, e.g. the shortcut or the project's stage. */
  hint?: string;
  group: "Navigate" | "Projects" | "Actions";
  run: () => void;
}

export interface CommandContext {
  state: UiState;
  navigate: NavigateFunction;
  setActiveProject: (id: string) => void;
  setTheme: (theme: ThemePreference) => void;
  /**
   * Stop all (design §3.1): opens the question the header's Stop all asks once ("Stops every
   * running session now. ..."); listed only while something runs (later #59).
   */
  askStopAll?: () => void;
  /** Allow sessions again (design §3.1): listed only while sessions are stopped. */
  allowSessions?: () => void;
  openNewProject: () => void;
  openShortcuts: () => void;
  /** Opens the conversation and starts a push-to-talk turn (the global hotkey's action). */
  openConversation?: () => void;
  /** The global hotkey as it reads here, shown as the hint; null without one. */
  hotkeyLabel?: string | null;
  /**
   * Opens the Start session dialog (U-077) for the project on screen, else the active project,
   * as the shell's dialog picks it.
   */
  openStartSession?: () => void;
  /** The project on screen (a project page), whose session the palette's Start starts. */
  viewedProjectId?: string | null;
}

export function buildCommands(ctx: CommandContext): Command[] {
  const { state, navigate } = ctx;
  const commands: Command[] = [
    {
      id: "nav.home",
      title: "Go to Home",
      hint: "g h",
      group: "Navigate",
      run: () => navigate("/"),
    },
    {
      id: "nav.inbox",
      title: "Go to Inbox",
      // w8j-plain-words fixup (review B1 sibling): `blockingCount` holds what "Needs you (N)"
      // counts, every open card; said as the header badge says it, never "blocking".
      hint:
        state.blockingCount > 0
          ? `${state.blockingCount} need${state.blockingCount === 1 ? "s" : ""} you · g i`
          : "g i",
      group: "Navigate",
      run: () => navigate("/inbox"),
    },
    {
      id: "nav.memory",
      title: "Go to Memory",
      hint: "g m",
      group: "Navigate",
      run: () => navigate("/memory"),
    },
    {
      id: "nav.extensions",
      title: "Go to Extensions",
      hint: "g e",
      group: "Navigate",
      run: () => navigate("/extensions"),
    },
    {
      id: "nav.changes",
      title: "Go to Changes (change log, undo)",
      hint: "g c",
      group: "Navigate",
      run: () => navigate("/changes"),
    },
    {
      id: "nav.performance",
      title: "Go to Performance (response times)",
      hint: "g t",
      group: "Navigate",
      run: () => navigate("/performance"),
    },
    {
      id: "nav.updates",
      title: "Go to Updates",
      hint: state.restart ? "restarting · g u" : "g u",
      group: "Navigate",
      run: () => navigate("/updates"),
    },
    {
      id: "nav.settings",
      title: "Go to Settings",
      hint: "g s",
      group: "Navigate",
      run: () => navigate("/settings"),
    },
  ];
  if (state.activeProjectId) {
    const id = state.activeProjectId;
    commands.push({
      id: "nav.project",
      title: "Open the active project",
      hint: "g p",
      group: "Navigate",
      run: () => navigate(`/projects/${encodeURIComponent(id)}`),
    });
  }
  for (const p of state.projects) {
    commands.push({
      id: `project.${p.id}`,
      title: `Switch project: ${p.name}`,
      hint: p.id === state.activeProjectId ? "active" : p.stage,
      group: "Projects",
      run: () => {
        ctx.setActiveProject(p.id);
        navigate(`/projects/${encodeURIComponent(p.id)}`);
      },
    });
  }
  if (ctx.openConversation) {
    commands.push({
      id: "action.talk",
      title: "Talk to your agent (voice or text)",
      hint: ctx.hotkeyLabel ?? undefined,
      group: "Actions",
      run: ctx.openConversation,
    });
  }
  // The entry names the project its dialog starts: the one on screen, else the active one
  // (review of later #61: opening a project from Home no longer makes it active, and the entry
  // read "Start session: Atlas" while its dialog started the project on screen).
  const onScreen = ctx.viewedProjectId
    ? state.projects.find((p) => p.id === ctx.viewedProjectId)
    : undefined;
  const startProject = onScreen ?? state.projects.find((p) => p.id === state.activeProjectId);
  if (startProject && ctx.openStartSession) {
    commands.push({
      id: "action.startSession",
      title: `Start session: ${startProject.name}`,
      hint: onScreen ? "the project on screen" : "the active project",
      group: "Actions",
      run: ctx.openStartSession,
    });
  }
  commands.push({
    id: "action.newProject",
    title: "New project",
    group: "Actions",
    run: ctx.openNewProject,
  });
  // As the header (design §3.1, later #59): Stop all only while something runs, and it asks
  // first; while sessions are stopped, Allow sessions again. Never a stop that acts at once
  // from a list where a mistyped Enter picks it.
  // d1109-run-visible: what runs now is the run indicator's list (its entries Stop all stops).
  const running = state.running.filter((r) => r.stop.includes("all")).length;
  const inCloud = state.projects.filter((p) => p.cloud?.live).length;
  if (state.killActive && ctx.allowSessions) {
    commands.push({
      id: "action.allowSessions",
      title: "Allow sessions again",
      hint: "lets sessions start again",
      group: "Actions",
      run: ctx.allowSessions,
    });
  } else if (!state.killActive && running + inCloud > 0 && ctx.askStopAll) {
    commands.push({
      id: "action.stopAll",
      title: `Stop all (${running + inCloud} running)`,
      hint: "asks first",
      group: "Actions",
      run: ctx.askStopAll,
    });
  }
  commands.push(
    {
      id: "action.theme.dark",
      title: "Theme: dark",
      hint: state.theme === "dark" ? "current" : undefined,
      group: "Actions",
      run: () => ctx.setTheme("dark"),
    },
    {
      id: "action.theme.light",
      title: "Theme: light",
      hint: state.theme === "light" ? "current" : undefined,
      group: "Actions",
      run: () => ctx.setTheme("light"),
    },
    {
      id: "action.theme.system",
      title: "Theme: follow the system",
      hint: state.theme === "system" ? "current" : undefined,
      group: "Actions",
      run: () => ctx.setTheme("system"),
    },
    {
      id: "action.shortcuts",
      title: "Keyboard shortcuts",
      hint: "?",
      group: "Actions",
      run: ctx.openShortcuts,
    },
  );
  return commands;
}

/** Case-insensitive subsequence-free filter: every word of the query must appear. */
export function filterCommands(commands: Command[], query: string): Command[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return commands;
  return commands.filter((c) => {
    const hay = `${c.title} ${c.hint ?? ""} ${c.group}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}
