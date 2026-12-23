import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { matchPath, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { describeError, NOT_REACHABLE } from "../api/client.ts";
import { RunnerAutoUnlock } from "../components/RunnerAutoUnlock.tsx";
import { Badge, Button, Loading } from "../components/ui.tsx";
import { NewProjectDialog } from "../pages/NewProjectDialog.tsx";
import { StartSessionDialog } from "../pages/project/StartSessionDialog.tsx";
import { useSetupGate } from "../pages/SetupPage.tsx";
import { switchActiveProject, useClient, useUiState, useUiStore } from "../store/context.tsx";
import { activeProject, type ThemePreference } from "../store/store.ts";
import { ArrivedNotices } from "./ArrivedNotices.tsx";
import { CommandPalette } from "./CommandPalette.tsx";
import { ConversationPanel } from "./ConversationPanel.tsx";
import { buildCommands } from "./commands.ts";
import { DesktopControlBanner } from "./DesktopControlBanner.tsx";
import { formatChord, useHotkeyBridge } from "./hotkey.ts";
import { RunIndicator, runTitle } from "./RunIndicator.tsx";
import { MoreMenu, NoKeyBar, StoppedBar } from "./ShellBars.tsx";
import { ShellContext } from "./ShellContext.ts";
import { ShortcutsHelp } from "./ShortcutsHelp.tsx";
import { createSequenceMatcher, isEditableTarget, paletteShortcut } from "./shortcuts.ts";

/**
 * Primary navigation (design §3.1, §6): Home and Inbox; Memory, Extensions, Changes,
 * Performance and Updates are behind More (same routes, one click away); Settings is the gear.
 */
const NAV = [
  { to: "/", label: "Home", end: true },
  { to: "/inbox", label: "Inbox", end: false },
];

/**
 * Always present: the desktop control banner while an agent controls the desktop, header with
 * the active project (click to switch), inbox badge, the kill switch, navigation (collapses
 * under 768px), the command palette, keyboard shortcuts and the conversation panel the desktop
 * shell's global hotkey opens (ADR 0064).
 */
export function Shell() {
  const client = useClient();
  const store = useUiStore();
  const navigate = useNavigate();
  const state = useUiState((s) => s);
  const location = useLocation();
  // The header names the project on screen (design §3.1), not a hidden "active" one; elsewhere
  // the active project, which chat and voice use outside a project page.
  const viewedId = matchPath("/projects/:id/*", location.pathname)?.params.id ?? null;
  const viewed = viewedId ? (state.projects.find((p) => p.id === viewedId) ?? null) : null;
  const active = viewed ?? activeProject(state);
  // L4-github-115: a project joined into another or removed is not in the active list, yet its
  // page is on screen: the header names it (read once from GET /projects/:id), never the active
  // project; the switcher list stays the active projects, with none of them shown as current.
  const [shownElsewhere, setShownElsewhere] = useState<{ id: string; name: string } | null>(null);
  // w8h-own-devices-rest (W8g-od2-routes): read only once /health answered and was not refused
  // (a refused daemon answers every other route with a 409).
  const healthOk = !!state.connection.health && !state.connection.health.refused;
  useEffect(() => {
    if (!viewedId || viewed || !healthOk) return;
    let gone = false;
    client
      .project(viewedId)
      .then((p) => {
        if (!gone) setShownElsewhere({ id: p.id, name: p.name });
      })
      // L4e-left-10 (l4-github-carried): a project that cannot be read names nothing; the
      // switcher says what it does (before: an empty button).
      .catch(() => {
        if (!gone) setShownElsewhere({ id: viewedId, name: "Switch project" });
      });
    return () => {
      gone = true;
    };
  }, [client, viewedId, viewed, healthOk]);
  const headerName = viewed
    ? viewed.name
    : viewedId && shownElsewhere?.id === viewedId
      ? shownElsewhere.name
      : viewedId
        ? null
        : (active?.name ?? null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [startOpen, setStartOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [killError, setKillError] = useState<string | null>(null);
  // Stop all's question (design §3.1): the header's button and the palette open the same one.
  const [stopAsking, setStopAsking] = useState(false);
  const switcherRef = useRef<HTMLDivElement>(null);
  // The conversation (spec O.1): `request` counts voice requests (hotkey presses, the palette).
  const [conversation, setConversation] = useState({ open: false, request: 0 });
  const [hotkeyChord, setHotkeyChord] = useState<string | null>(null);
  const hotkey = useHotkeyBridge();
  // A fresh install opens the setup assistant first (ADR 0092).
  useSetupGate();
  // d1109-run-visible (V-2): the browser tab and the window say a session runs ('● Quote page ·
  // Forerunner'); a session that only waits to go on does not change it.
  // w8j-plain-words (W8j-fxcr-stalerun): nothing is said to run while the service does not answer.
  const title = runTitle(state.running, state.connection.status !== "disconnected");
  useEffect(() => {
    document.title = title;
  }, [title]);

  const talk = useCallback(
    () => setConversation((c) => ({ open: true, request: c.request + 1 })),
    [],
  );

  // The desktop shell's global hotkey: a press shows the window (the shell does that) and
  // starts a voice turn here; the chord's label follows the shell's status.
  useEffect(() => {
    if (!hotkey.available) return;
    let active = true;
    const apply = (s: { chord: string; registered: boolean }) => {
      if (active) setHotkeyChord(s.registered ? s.chord : null);
    };
    hotkey.status().then(apply, () => {});
    const offChanged = hotkey.onChanged(apply);
    const offPress = hotkey.onPress((press) => {
      if (press.state === "pressed") talk();
    });
    return () => {
      active = false;
      offChanged();
      offPress();
    };
  }, [hotkey, talk]);
  const hotkeyLabel = hotkeyChord ? formatChord(hotkeyChord, state.config.platform) : null;

  const setTheme = useCallback(
    (theme: ThemePreference) => store.dispatch({ type: "theme", theme }),
    [store],
  );
  // The header's switcher and the palette's "Switch project" (U-056): the daemon records the
  // switch, so chat, voice and the phone use the same project.
  const setActiveProject = useCallback(
    (id: string) => void switchActiveProject(client, store, id),
    [client, store],
  );

  // The palette's "Allow sessions again" (design §3.1: "Lets sessions start again"), as the
  // stopped bar's button. Its "Stop all" opens the header's question instead (later #59: it
  // stopped at once, without asking).
  const allowSessions = useCallback(async () => {
    setKillError(null);
    try {
      const result = await client.resume();
      store.dispatch({ type: "killActive", active: result.killActive });
    } catch (error) {
      setKillError(describeError(error));
    }
  }, [client, store]);

  const commands = useMemo(
    () =>
      buildCommands({
        state,
        navigate,
        setActiveProject,
        setTheme,
        askStopAll: () => setStopAsking(true),
        allowSessions: () => void allowSessions(),
        openNewProject: () => setNewProjectOpen(true),
        openShortcuts: () => setHelpOpen(true),
        openConversation: talk,
        hotkeyLabel,
        openStartSession: () => setStartOpen(true),
        viewedProjectId: viewed?.id ?? null,
      }),
    [state, navigate, setActiveProject, setTheme, allowSessions, talk, hotkeyLabel, viewed],
  );
  const palette = paletteShortcut(state.config.platform);

  // w8f-own-devices (W8e-left-31): a start refused because this computer points at another
  // person's data answers every route with the one sentence, so nothing in the header offers a
  // way to it (the picker, the navigation, Talk, the palette and its keys, Settings).
  const refused = state.connection.health?.refused ?? null;
  const refusedNow = useRef(refused);
  refusedNow.current = refused;

  // Keyboard shortcuts: one matcher for the life of the shell.
  const matcher = useMemo(() => createSequenceMatcher(), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (refusedNow.current) return;
      const id = matcher.press({
        key: e.key,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        altKey: e.altKey,
        inField: isEditableTarget(e.target),
      });
      if (!id) return;
      switch (id) {
        case "palette":
          e.preventDefault();
          setPaletteOpen((o) => !o);
          break;
        case "escape":
          setPaletteOpen(false);
          setMenuOpen(false);
          setSwitcherOpen(false);
          break;
        case "help":
          e.preventDefault();
          setHelpOpen(true);
          break;
        case "go.home":
          navigate("/");
          break;
        case "go.inbox":
          navigate("/inbox");
          break;
        case "go.settings":
          navigate("/settings");
          break;
        case "go.memory":
          navigate("/memory");
          break;
        case "go.extensions":
          navigate("/extensions");
          break;
        case "go.changes":
          navigate("/changes");
          break;
        case "go.performance":
          navigate("/performance");
          break;
        case "go.updates":
          navigate("/updates");
          break;
        case "go.project":
          if (state.activeProjectId) {
            navigate(`/projects/${encodeURIComponent(state.activeProjectId)}`);
          }
          break;
        default:
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [matcher, navigate, state.activeProjectId]);

  // Close the project switcher on an outside click.
  useEffect(() => {
    if (!switcherOpen) return;
    const onDown = (e: MouseEvent) => {
      if (switcherRef.current && !switcherRef.current.contains(e.target as Node)) {
        setSwitcherOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [switcherOpen]);

  const connection = state.connection;
  // W8e-left-31: a refused start is no connection to the person's data, whatever the socket says.
  const connectionTone = refused
    ? "bad"
    : connection.status === "connected"
      ? "good"
      : connection.status === "connecting"
        ? "warn"
        : "bad";
  const connectionLabel = refused
    ? "not connected to your data"
    : connection.status === "connected"
      ? connection.streamMode === "polling"
        ? "connected (polling)"
        : "connected"
      : connection.status === "connecting"
        ? "connecting"
        : "not connected";

  const shellActions = useMemo(
    () => ({
      openNewProject: () => setNewProjectOpen(true),
      openPalette: () => setPaletteOpen(true),
      openShortcuts: () => setHelpOpen(true),
    }),
    [],
  );

  return (
    <ShellContext.Provider value={shellActions}>
      <div className="flex h-full flex-col bg-white text-neutral-900 dark:bg-neutral-950 dark:text-neutral-100">
        {/* Above everything, on every page, outside the scrolling main (spec S.32). */}
        <DesktopControlBanner />
        <header
          className="flex flex-wrap items-center gap-2 border-b border-neutral-200 px-3 py-2 md:gap-4 md:px-4 dark:border-neutral-800"
          data-testid="header"
        >
          {refused ? (
            <span className="font-semibold">Forerunner</span>
          ) : (
            <>
              <button
                type="button"
                className="rounded px-2 py-1 text-lg md:hidden"
                aria-label="Menu"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((o) => !o)}
                data-testid="menu-toggle"
              >
                ☰
              </button>
              <NavLink to="/" className="font-semibold">
                Forerunner
              </NavLink>
            </>
          )}

          {refused ? null : (
            <>
              <div className="relative" ref={switcherRef}>
                <button
                  type="button"
                  className="flex items-center gap-1 rounded bg-neutral-100 px-2 py-0.5 text-sm hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700"
                  data-testid="active-project"
                  aria-haspopup="listbox"
                  aria-expanded={switcherOpen}
                  onClick={() => setSwitcherOpen((o) => !o)}
                  title="Switch project"
                >
                  {headerName ?? (viewedId ? "" : "No active project")}
                  <span aria-hidden className="text-xs">
                    ▾
                  </span>
                </button>
                {switcherOpen ? (
                  <ul
                    className="absolute left-0 z-30 mt-1 max-h-72 w-64 overflow-auto rounded border border-neutral-200 bg-white py-1 shadow-lg dark:border-neutral-700 dark:bg-neutral-900"
                    data-testid="project-switcher"
                  >
                    {state.projects.length === 0 ? (
                      <li className="px-3 py-1.5 text-sm text-neutral-500">No projects yet.</li>
                    ) : null}
                    {state.projects.map((p) => (
                      <li key={p.id}>
                        <button
                          type="button"
                          className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800 ${
                            p.id === state.activeProjectId ? "font-semibold" : ""
                          }`}
                          onClick={() => {
                            setActiveProject(p.id);
                            setSwitcherOpen(false);
                            navigate(`/projects/${encodeURIComponent(p.id)}`);
                          }}
                        >
                          <span>{p.name}</span>
                        </button>
                      </li>
                    ))}
                    <li className="border-t border-neutral-100 dark:border-neutral-800">
                      <button
                        type="button"
                        className="w-full px-3 py-1.5 text-left text-sm text-blue-700 hover:bg-neutral-100 dark:text-blue-300 dark:hover:bg-neutral-800"
                        onClick={() => {
                          setSwitcherOpen(false);
                          setNewProjectOpen(true);
                        }}
                      >
                        + New project
                      </button>
                    </li>
                  </ul>
                ) : null}
              </div>

              <nav
                className={`${menuOpen ? "flex" : "hidden"} w-full flex-col gap-1 md:flex md:w-auto md:flex-1 md:flex-row md:items-center md:gap-1`}
                aria-label="Main"
                data-testid="main-nav"
              >
                {NAV.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    onClick={() => setMenuOpen(false)}
                    className={({ isActive }) =>
                      `rounded px-2 py-1 text-sm ${
                        isActive
                          ? "bg-neutral-200 font-medium dark:bg-neutral-800"
                          : "text-neutral-700 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
                      }`
                    }
                  >
                    {item.label}
                    {item.to === "/inbox" && state.blockingCount > 0 ? (
                      <span
                        role="status"
                        className="ml-1 rounded-full bg-red-600 px-1.5 text-xs font-semibold text-white"
                        data-testid="inbox-badge"
                        aria-label={`${state.blockingCount} need${state.blockingCount === 1 ? "s" : ""} you`}
                      >
                        {state.blockingCount}
                      </span>
                    ) : null}
                  </NavLink>
                ))}
                <MoreMenu onNavigate={() => setMenuOpen(false)} />
              </nav>
            </>
          )}

          <div className="ml-auto flex items-center gap-2">
            <Badge tone={connectionTone} testId="connection-status" title={connection.error ?? ""}>
              {connectionLabel}
            </Badge>
            {connection.status === "disconnected" ? (
              <Button
                variant="ghost"
                onClick={() => store.dispatch({ type: "reconnect" })}
                data-testid="connection-retry"
              >
                Retry
              </Button>
            ) : null}
            {refused ? null : (
              <>
                <Button
                  variant="ghost"
                  onClick={() => setConversation((c) => ({ ...c, open: true }))}
                  aria-label="Talk to your agent"
                  title={hotkeyLabel ? `Talk to your agent (${hotkeyLabel})` : "Talk to your agent"}
                  data-testid="talk-open"
                >
                  Talk
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => setPaletteOpen(true)}
                  aria-label="Command palette"
                  title={`Command palette (${palette})`}
                  className="hidden md:inline-flex"
                  data-testid="palette-open"
                >
                  {palette}
                </Button>
                <NavLink
                  to="/settings"
                  aria-label="Settings"
                  title="Settings"
                  data-testid="settings-link"
                  className={({ isActive }) =>
                    `rounded px-2 py-1 text-lg leading-none ${
                      isActive
                        ? "bg-neutral-200 dark:bg-neutral-800"
                        : "text-neutral-700 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
                    }`
                  }
                >
                  <span aria-hidden>⚙</span>
                </NavLink>
              </>
            )}
          </div>
          {killError ? (
            <output
              className="w-full text-xs text-red-700 dark:text-red-300"
              data-testid="kill-error"
            >
              {killError}
            </output>
          ) : null}
          {refused ? null : <StoppedBar />}
          {refused ? null : <NoKeyBar />}
          {state.restart ? (
            <output
              className="w-full rounded bg-blue-50 px-2 py-1 text-xs text-blue-900 dark:bg-blue-950 dark:text-blue-200"
              data-testid="restart-banner"
            >
              {state.restart.reason === "setup" ? (
                "Restarting the background service to use your new keys. The app reconnects on its own."
              ) : (
                <>
                  Daemon restarting ({state.restart.reason}): {state.restart.fromVersion} →{" "}
                  {state.restart.targetVersion}. The app reconnects on its own.
                </>
              )}
            </output>
          ) : null}
        </header>
        {/* d1109-run-visible (V-2): what runs now, on every page and at every width, directly
            under the header and never inside the collapsed menu. */}
        <RunIndicator
          form="bar"
          askStopAll={stopAsking}
          onAskStopAllDone={() => setStopAsking(false)}
        />
        {/* Above the page and not in it, so a page as high as the window keeps its message field
            on the screen. */}
        {connection.status === "disconnected" ? (
          <div
            role="alert"
            data-testid="not-connected"
            className="mx-3 mt-3 rounded md:mx-4 border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200"
          >
            Not connected. {connection.error ?? NOT_REACHABLE} The app tries again every few
            seconds.{" "}
            <button
              type="button"
              className="underline"
              onClick={() => store.dispatch({ type: "reconnect" })}
              data-testid="not-connected-retry"
            >
              Retry now
            </button>
          </div>
        ) : null}
        {/* `relative`: it holds the hidden labels (sr-only is absolute) of a long page; without it
            they made the window itself scroll, and a link to a row took the top bar away. */}
        <main className="relative flex-1 overflow-auto p-3 md:p-4">
          {/* Cloud runner auto-unlock inside the window this computer set (ADR 0068). */}
          <RunnerAutoUnlock />
          {/* w8-own-devices (W8-own-1, D-W8-1): a start refused because this computer points at
              another person's Forerunner data says so in one sentence, in place of every page. */}
          {connection.health?.refused ? (
            <div
              role="alert"
              data-testid="identity-refused"
              className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200"
            >
              {connection.health.refused.sentence}
            </div>
          ) : connection.status === "connecting" && !connection.health ? (
            // w8i-redo-minor-a (W8h-od3-blank): one Loading line while the first /health is on
            // its way, where the page will be (before: a blank main area, as no page mounts yet).
            <div data-testid="shell-loading">
              <Loading what="Forerunner" />
            </div>
          ) : (
            // w8h-own-devices-rest (W8g-od2-routes): no page mounts before the first /health
            // answer, so a load at another route than '/' (the desktop shell reloads at the
            // current route after a daemon restart) sends no page read to a refused daemon.
            // Before, /settings mounted at once and its reads each drew a 409 the bench logged.
            // A daemon that does not answer still shows the page with its own error, as before.
            <Outlet />
          )}
        </main>
        <CommandPalette
          open={paletteOpen}
          commands={commands}
          onClose={() => setPaletteOpen(false)}
        />
        <ShortcutsHelp open={helpOpen} onClose={() => setHelpOpen(false)} />
        <ConversationPanel
          open={conversation.open}
          onClose={() => setConversation((c) => ({ ...c, open: false }))}
          voiceRequest={conversation.request}
          chordLabel={hotkeyLabel}
        />
        <ArrivedNotices onShowTalk={() => setConversation((c) => ({ ...c, open: true }))} />
        <NewProjectDialog open={newProjectOpen} onClose={() => setNewProjectOpen(false)} />
        {active ? (
          <StartSessionDialog
            open={startOpen}
            onClose={() => setStartOpen(false)}
            projectId={active.id}
          />
        ) : null}
      </div>
    </ShellContext.Provider>
  );
}
