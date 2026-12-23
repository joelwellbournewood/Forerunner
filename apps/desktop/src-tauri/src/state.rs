//! The shell's one piece of state, shared by the tray, the event loops and the supervisor,
//! and the pure derivation of what the tray shows from it (`tray_view`). Everything the tray
//! enables is decided here from facts the daemon reported, never from a guess: the kill switch
//! needs a reachable daemon that is not already frozen, "Pause email" needs the daemon to have
//! answered the email routes, "Update and restart" needs a reachable daemon and no update in
//! flight, and the desktop-control state (spec S.32; ADR 0067) is the last `desktop.indicator`
//! frame or the `desktopControl` the shell re-read from `GET /desktop/status` on reconnect.

use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Instant;

use crate::daemon::{DaemonClient, DaemonFile};
use crate::dirs::AppDirs;
use crate::secret::Secret;
use crate::sse::DesktopIndicator;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EmailAction {
    Pause,
    Resume,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct EmailState {
    /// The daemon answered `GET /agents/:id/email/settings` (the routes of
    /// `packages/capabilities/src/email`).
    pub available: bool,
    pub agent_id: Option<String>,
    pub paused: Option<bool>,
    /// Why it is not available, for the menu text.
    pub reason: String,
}

/// Desktop control as the daemon last reported it (spec S.32): on with the application,
/// session and agent it named, or off. The tray shows it while `active`.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct DesktopControl {
    pub active: bool,
    pub app: Option<String>,
    pub session_id: Option<String>,
    pub agent_id: Option<String>,
}

impl DesktopControl {
    /// Take a `desktop.indicator` frame (or the status view read as one): on replaces every
    /// name, off clears them, so an off never leaves a stale application in the tray.
    pub fn apply(&mut self, indicator: &DesktopIndicator) {
        *self = if indicator.on {
            Self {
                active: true,
                app: indicator.app.clone(),
                session_id: indicator.session_id.clone(),
                agent_id: indicator.agent_id.clone(),
            }
        } else {
            Self::default()
        };
    }

    /// "code", or "the desktop" while the controller has not named an application yet.
    pub fn app_label(&self) -> &str {
        self.app.as_deref().unwrap_or("the desktop")
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum StreamMode {
    #[default]
    Off,
    Connecting,
    Live,
    Reconnecting,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct DaemonStatus {
    pub reachable: bool,
    pub version: String,
    pub kill_active: bool,
    pub active_sessions: u64,
    /// d1109-run-visible (V-7): what runs now (`/health.running`), for the tray and the title.
    pub running: Option<crate::daemon::RunningHealth>,
    pub blocking_count: u64,
    pub last_error: Option<String>,
    /// Consecutive failed health probes.
    pub failures: u32,
}

#[derive(Debug, Clone, Default)]
pub struct RestartCycle {
    /// Relaunches a request asked for (an update, a rollback) since the daemon last stayed
    /// healthy for `restart::STABLE_AFTER_SECS`.
    pub consecutive: u32,
    /// Starts after a crash since then (ADR 0131).
    pub crashes: u32,
    pub healthy_since: Option<Instant>,
    /// "Update and restart" was accepted: the next exit is expected.
    pub expected: bool,
}

impl RestartCycle {
    /// Forget the relaunches once the daemon has stayed healthy long enough by `now`. Asked by
    /// the monitor, and right when a daemon ends: the monitor's last look can be 10 s old.
    pub fn settle(&mut self, now: Instant) -> bool {
        let stable = self.healthy_since.is_some_and(|since| {
            now.saturating_duration_since(since).as_secs() >= crate::restart::STABLE_AFTER_SECS
        });
        if !stable || (self.consecutive == 0 && self.crashes == 0) {
            return false;
        }
        self.consecutive = 0;
        self.crashes = 0;
        true
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Busy {
    Starting,
    Updating,
}

#[derive(Debug)]
pub struct ShellState {
    pub dirs: AppDirs,
    pub install_id: String,
    pub shell_version: String,
    pub client: Option<DaemonClient>,
    pub status: DaemonStatus,
    pub email: EmailState,
    pub desktop: DesktopControl,
    /// The order of what set `desktop` (ADR 0067); see `begin_desktop_read`.
    pub desktop_order: DesktopOrder,
    pub stream: StreamMode,
    pub restart: RestartCycle,
    /// Set when the shell started the daemon itself (the supervisor thread waits on it).
    pub child_pid: Option<u32>,
    pub busy: Option<Busy>,
    /// The `daemon.json` the shell attached to last; freshness is judged against it.
    pub last_file: Option<DaemonFile>,
    /// What the main window was built with; a different url or token rebuilds the window.
    pub injected: Option<(String, Secret)>,
    pub loops_started: bool,
    pub window_saved_at: Option<Instant>,
    /// The daemon stopped on purpose or gave up: do not attach again until the human asks.
    pub halted: bool,
    /// Quit is stopping the daemon and ending the shell (U-018, ADR 0094): its exit is
    /// expected, so no restart and no "stopped unexpectedly" dialog, and nothing shows a window
    /// or starts a daemon any more (U-062).
    pub quitting: bool,
    /// Forerunner was opened again while Quit ran: once the daemon has stopped, the app starts
    /// again instead of only exiting (U-062).
    pub relaunch_after_quit: bool,
    /// w8j-quit-wait (W8i-cm-quitwait): what the closing window says while Quit waits for the
    /// daemon to finish a push or a sync (its line, then what quitting now leaves); None while
    /// it shows nothing. The `frshell` protocol serves the window's page from it.
    pub closing_words: Option<(String, String)>,
    /// The person chose Quit now in the closing window: the wait ends and the daemon is ended.
    pub quit_now: bool,
}

/// Every `desktop.indicator` frame (or fresh answer) and every `GET /desktop/status` read
/// started takes the next number; `applied` is the number of what set the state last.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct DesktopOrder {
    next: u64,
    applied: u64,
}

impl ShellState {
    /// A frame, or the daemon's answer to a stop: always the newest word, applied at once.
    pub fn apply_desktop_frame(&mut self, indicator: &DesktopIndicator) {
        self.desktop_order.next += 1;
        self.desktop_order.applied = self.desktop_order.next;
        self.desktop.apply(indicator);
    }

    /// A status read starts; pass the token to `apply_desktop_read` with its answer.
    pub fn begin_desktop_read(&mut self) -> u64 {
        self.desktop_order.next += 1;
        self.desktop_order.next
    }

    /// The answer of the read `token` started: applied only if no frame and no later read
    /// landed since it started. The read and the `/events` stream are two connections, so an
    /// answer given before an `on` frame can arrive after it; applying it would clear the
    /// tray for the whole burst (the controller sends no further frame). Returns whether it
    /// was applied.
    pub fn apply_desktop_read(&mut self, token: u64, indicator: &DesktopIndicator) -> bool {
        if token <= self.desktop_order.applied {
            return false;
        }
        self.desktop_order.applied = token;
        self.desktop.apply(indicator);
        true
    }

    pub fn new(dirs: AppDirs, install_id: String, shell_version: String) -> Self {
        Self {
            dirs,
            install_id,
            shell_version,
            client: None,
            status: DaemonStatus::default(),
            email: EmailState::default(),
            desktop: DesktopControl::default(),
            desktop_order: DesktopOrder::default(),
            stream: StreamMode::Off,
            restart: RestartCycle::default(),
            child_pid: None,
            busy: None,
            last_file: None,
            injected: None,
            loops_started: false,
            window_saved_at: None,
            halted: false,
            quitting: false,
            relaunch_after_quit: false,
            closing_words: None,
            quit_now: false,
        }
    }
}

/// Whether Open asks the daemon if it is still there, beside showing the window (F101): one the
/// shell only attached to can have ended since the monitor's last look, up to 10 s ago. For the
/// shell's own process the supervisor says so at once.
pub fn open_asks_daemon(s: &ShellState) -> bool {
    s.child_pid.is_none() && s.status.reachable && s.busy.is_none()
}

/// What a request to bring the window up does: a second launch, a deep link, the tray's Open,
/// a left click on the tray icon or the global hotkey (U-062).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OpenAction {
    /// Show, un-minimise and focus the main window that exists.
    Show,
    /// No window yet, or one whose daemon is gone: attach to or start the daemon, which brings
    /// the window up.
    Bootstrap,
    /// A start is in flight; it brings the window up when it is done.
    Wait,
    /// Quit is stopping the daemon: nothing is shown and nothing is started.
    Quitting,
}

pub fn open_action(s: &ShellState, has_window: bool) -> OpenAction {
    if s.quitting {
        OpenAction::Quitting
    } else if has_window && (s.status.reachable || s.busy.is_some()) {
        OpenAction::Show
    } else if s.busy.is_some() {
        OpenAction::Wait
    } else {
        OpenAction::Bootstrap
    }
}

/// A second launch of the app while Quit runs (the single-instance plugin forwards it, a
/// deep link included) is remembered instead of acted on: the window would come up on a daemon
/// that is going away. Once the daemon has stopped, the app starts again (U-062). Returns
/// whether the launch was taken for later.
pub fn defer_launch_during_quit(s: &mut ShellState) -> bool {
    if s.quitting {
        s.relaunch_after_quit = true;
    }
    s.quitting
}

/// Whether `bootstrap` may attach to or start a daemon now, and if so mark it as starting:
/// never during Quit (U-062), and one start at a time.
pub fn begin_bootstrap(s: &mut ShellState) -> bool {
    if s.quitting || s.busy == Some(Busy::Starting) {
        return false;
    }
    s.busy = Some(Busy::Starting);
    s.halted = false;
    true
}

/// Record the daemon process the shell just spawned, unless Quit began meanwhile: then the
/// spawner ends it itself, because Quit has already read which process to stop (U-062).
/// Returns whether it was recorded.
pub fn record_child(s: &mut ShellState, pid: u32) -> bool {
    if s.quitting {
        return false;
    }
    s.child_pid = Some(pid);
    true
}

pub type SharedState = Arc<Mutex<ShellState>>;

/// Lock without panicking on a poisoned mutex: the state is plain data, so the last write
/// before a panic elsewhere is still the best information available.
pub fn lock(state: &SharedState) -> MutexGuard<'_, ShellState> {
    state.lock().unwrap_or_else(|p| p.into_inner())
}

/// What the tray menu shows: text and enabled flag per item, plus the icon tooltip.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TrayView {
    pub tooltip: String,
    /// d1109-run-visible (V-7): the menu's first item, disabled: what runs now in the daemon's
    /// words ('Quote page: the coder works on "A"'), or that no session runs.
    pub running_text: String,
    /// The text next to the tray icon where the platform shows one (Linux app indicators):
    /// set only while desktop control is active, so it cannot be missed.
    pub title: Option<String>,
    /// "Desktop control: active (code)" while on, "Desktop control: off" otherwise.
    pub desktop_text: String,
    /// The status item opens the window (where the banner and its stop button are) while on.
    pub desktop_enabled: bool,
    pub desktop_stop_text: String,
    pub desktop_stop_enabled: bool,
    pub kill_text: String,
    pub kill_enabled: bool,
    pub resume_text: String,
    pub resume_enabled: bool,
    pub email_text: String,
    pub email_enabled: bool,
    pub email_action: Option<EmailAction>,
    pub update_text: String,
    pub update_enabled: bool,
}

/// Whether a `restart.requested` event must start the shell's own watch for the daemon to
/// go away (`actions::watch_external_restart`): only for a daemon the shell did not start (a
/// child reports its exit to the supervisor thread) and only when nothing is watching it
/// already (the watcher sets `Busy::Updating` while it runs; the tray no longer applies
/// updates, it opens the Updates screen).
pub fn needs_external_watch(child_pid: Option<u32>, busy: Option<Busy>) -> bool {
    child_pid.is_none() && busy.is_none()
}

/// d1109-run-visible (V-7): what runs now as the tray says it: 'Quote page: the coder works on
/// "A"' (the daemon's words; a person's session waiting to go on reads 'Quote page: waiting
/// until 15:40, then it goes on').
pub fn running_words(status: &DaemonStatus) -> Option<String> {
    let r = status.running.as_ref()?;
    Some(format!("{}: {}", r.project_name, r.what))
}

/// d1109-run-visible (V-7): the main window's title: 'Forerunner — Quote page is working' while a
/// session runs, 'Forerunner — the critic's monthly check' while only that runs (it belongs to
/// no project), 'Forerunner' otherwise (a session that only waits to go on does not change it,
/// as the UI's tab title).
pub fn window_title(status: &DaemonStatus) -> String {
    match status.running.as_ref() {
        Some(r) if status.reachable && !r.waiting && r.check => {
            "Forerunner — the critic's monthly check".to_string()
        }
        Some(r) if status.reachable && !r.waiting => {
            format!("Forerunner — {} is working", r.project_name)
        }
        _ => "Forerunner".to_string(),
    }
}

/// d1109-run-visible (V-8): whether the tray icon carries the running dot.
pub fn icon_dot(status: &DaemonStatus) -> bool {
    status.reachable && status.running.as_ref().is_some_and(|r| !r.waiting)
}

pub fn tray_view(s: &ShellState) -> TrayView {
    let reachable = s.status.reachable;
    let tooltip = if let Some(Busy::Starting) = s.busy {
        "Forerunner — starting the daemon…".to_string()
    } else if let Some(Busy::Updating) = s.busy {
        "Forerunner — updating and restarting…".to_string()
    } else if !reachable {
        if s.halted {
            "Forerunner — daemon stopped (Open starts it)".to_string()
        } else {
            "Forerunner — daemon not reachable".to_string()
        }
    } else {
        let mut t = match s.status.active_sessions {
            0 => format!("Forerunner {} — no session runs", s.status.version),
            1 => format!("Forerunner {} — 1 running session", s.status.version),
            n => format!("Forerunner {} — {n} running sessions", s.status.version),
        };
        if s.status.blocking_count > 0 {
            t.push_str(&format!(", {} waiting on you", s.status.blocking_count));
        }
        if s.status.kill_active {
            t.push_str("; sessions are stopped");
        }
        // d1109-run-visible (V-7): what runs now is the tooltip's first line.
        if let Some(words) = running_words(&s.status) {
            t = format!("{words}\n{t}");
        }
        if s.email.paused == Some(true) {
            t.push_str("; email paused");
        }
        t
    };

    // Desktop control is the first thing the tooltip says while it is on (spec S.32). An
    // unreachable daemon keeps the last report on screen, marked as such: hiding it could
    // hide control that is still going on.
    let desktop = &s.desktop;
    let tooltip = if desktop.active {
        let mut head = format!("DESKTOP CONTROL ACTIVE: {}", desktop.app_label());
        if let Some(session) = &desktop.session_id {
            head.push_str(&format!(" (session {session})"));
        }
        if !reachable {
            head.push_str(" — last reported");
        }
        format!("{head}\n{tooltip}")
    } else {
        tooltip
    };
    let title = desktop
        .active
        .then(|| format!("Desktop control active ({})", desktop.app_label()));
    let (desktop_text, desktop_enabled, desktop_stop_text, desktop_stop_enabled) =
        if !desktop.active {
            (
                "Desktop control: off".to_string(),
                false,
                "Stop desktop control (not active)".to_string(),
                false,
            )
        } else if !reachable {
            (
                format!(
                    "Desktop control: last reported active ({}; daemon not reachable)",
                    desktop.app_label()
                ),
                true,
                "Stop desktop control (daemon not reachable)".to_string(),
                false,
            )
        } else {
            (
                format!("Desktop control: active ({})", desktop.app_label()),
                true,
                "Stop desktop control".to_string(),
                true,
            )
        };

    // d1109-run-visible (V-7; design §3.1, §5 plain words): Stop all sessions and Allow sessions
    // again, as the app's header says them (before: "Kill switch: stop everything", "Resume").
    let (kill_text, kill_enabled, resume_text, resume_enabled) = if !reachable {
        (
            "Stop all sessions (daemon not reachable)".to_string(),
            false,
            "Allow sessions again".to_string(),
            false,
        )
    } else if s.status.kill_active {
        (
            "Sessions are stopped".to_string(),
            false,
            "Allow sessions again".to_string(),
            true,
        )
    } else {
        (
            "Stop all sessions".to_string(),
            true,
            "Allow sessions again (nothing is stopped)".to_string(),
            false,
        )
    };
    let running_text = if reachable {
        running_words(&s.status).unwrap_or_else(|| "No session runs".to_string())
    } else {
        "No session runs (daemon not reachable)".to_string()
    };

    let (email_text, email_enabled, email_action) = if !reachable {
        (
            "Pause email (daemon not reachable)".to_string(),
            false,
            None,
        )
    } else if !s.email.available {
        (
            format!(
                "Pause email (not available: {})",
                if s.email.reason.is_empty() {
                    "no email routes"
                } else {
                    &s.email.reason
                }
            ),
            false,
            None,
        )
    } else {
        match s.email.paused {
            Some(true) => ("Resume email".to_string(), true, Some(EmailAction::Resume)),
            Some(false) => ("Pause email".to_string(), true, Some(EmailAction::Pause)),
            None => ("Pause email (state unknown)".to_string(), false, None),
        }
    };

    // "Updates…" opens the Updates screen; checking and installing are the screen's own
    // buttons (the human's decision of 2026-10-25, ADR 0015 amendment).
    let (update_text, update_enabled) = match s.busy {
        Some(Busy::Updating) => ("Updating and restarting…".to_string(), false),
        Some(Busy::Starting) => ("Updates… (starting)".to_string(), false),
        None if reachable => ("Updates…".to_string(), true),
        None => ("Updates… (daemon not reachable)".to_string(), false),
    };

    TrayView {
        tooltip,
        running_text,
        title,
        desktop_text,
        desktop_enabled,
        desktop_stop_text,
        desktop_stop_enabled,
        kill_text,
        kill_enabled,
        resume_text,
        resume_enabled,
        email_text,
        email_enabled,
        email_action,
        update_text,
        update_enabled,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::dirs::{AppDirsOptions, Platform, app_dirs};
    use crate::env::MapEnv;

    fn base() -> ShellState {
        let dirs = app_dirs(
            &MapEnv::new(&[("FORERUNNER_HOME", "/tmp/fr")]),
            &AppDirsOptions {
                platform: Some(Platform::Linux),
                cwd: Some("/".into()),
                ..Default::default()
            },
        );
        ShellState::new(dirs, "id".into(), "0.1.0".into())
    }

    fn reachable() -> ShellState {
        let mut s = base();
        s.status.reachable = true;
        s.status.version = "0.1.0".into();
        s.status.active_sessions = 2;
        s
    }

    #[test]
    fn unreachable_daemon_disables_every_action() {
        let v = tray_view(&base());
        assert!(!v.kill_enabled && !v.resume_enabled && !v.email_enabled && !v.update_enabled);
        assert!(v.kill_text.contains("not reachable"));
        assert_eq!(v.tooltip, "Forerunner — daemon not reachable");
        let mut halted = base();
        halted.halted = true;
        assert!(tray_view(&halted).tooltip.contains("stopped"));
    }

    #[test]
    fn kill_switch_and_resume_follow_kill_active() {
        let s = reachable();
        let v = tray_view(&s);
        assert!(v.kill_enabled);
        // d1109-run-visible (V-7): the header's words (it read "Kill switch: stop everything").
        assert_eq!(v.kill_text, "Stop all sessions");
        assert!(!v.resume_enabled);
        assert_eq!(v.tooltip, "Forerunner 0.1.0 — 2 running sessions");
        let mut frozen = reachable();
        frozen.status.kill_active = true;
        frozen.status.active_sessions = 1;
        frozen.status.blocking_count = 3;
        let v = tray_view(&frozen);
        assert!(!v.kill_enabled);
        assert!(v.resume_enabled);
        assert_eq!(v.resume_text, "Allow sessions again");
        assert_eq!(v.kill_text, "Sessions are stopped");
        assert_eq!(
            v.tooltip,
            "Forerunner 0.1.0 — 1 running session, 3 waiting on you; sessions are stopped"
        );
    }

    #[test]
    fn email_item_needs_the_routes_and_toggles() {
        let mut s = reachable();
        s.email.reason = "the daemon has no email routes yet".into();
        let v = tray_view(&s);
        assert!(!v.email_enabled);
        assert_eq!(v.email_action, None);
        assert!(v.email_text.contains("no email routes yet"));
        s.email.available = true;
        s.email.paused = Some(false);
        let v = tray_view(&s);
        assert!(v.email_enabled);
        assert_eq!(v.email_text, "Pause email");
        assert_eq!(v.email_action, Some(EmailAction::Pause));
        s.email.paused = Some(true);
        let v = tray_view(&s);
        assert_eq!(v.email_text, "Resume email");
        assert_eq!(v.email_action, Some(EmailAction::Resume));
        assert!(v.tooltip.ends_with("; email paused"));
        s.email.paused = None;
        assert!(!tray_view(&s).email_enabled);
    }

    #[test]
    fn update_item_opens_the_updates_screen_and_never_installs() {
        // The human's decision of 2026-10-25 (ADR 0015 amendment): the tray only opens the
        // Updates screen, where "Check for updates" and "Update and restart" are separate clicks.
        let s = reachable();
        let v = tray_view(&s);
        assert_eq!(v.update_text, "Updates…");
        assert!(v.update_enabled);
        assert!(tray_view(&base()).update_text.starts_with("Updates…"));
    }

    #[test]
    fn update_item_follows_busy_state() {
        let mut s = reachable();
        assert!(tray_view(&s).update_enabled);
        s.busy = Some(Busy::Updating);
        let v = tray_view(&s);
        assert!(!v.update_enabled);
        assert_eq!(v.tooltip, "Forerunner — updating and restarting…");
        s.busy = Some(Busy::Starting);
        assert!(!tray_view(&s).update_enabled);
        assert_eq!(tray_view(&s).tooltip, "Forerunner — starting the daemon…");
    }

    /// A restart announced over `/events` for a daemon the shell did not start (the human
    /// pressed "Update and restart" in the UI) needs the shell to watch it go away; a child
    /// is watched by the supervisor thread, and the tray's own update already watches.
    #[test]
    fn restart_announcements_start_a_watch_only_for_an_unwatched_external_daemon() {
        assert!(needs_external_watch(None, None));
        assert!(!needs_external_watch(Some(10), None));
        assert!(!needs_external_watch(None, Some(Busy::Updating)));
        assert!(!needs_external_watch(None, Some(Busy::Starting)));
    }

    fn indicator(on: bool, app: Option<&str>, session: Option<&str>) -> DesktopIndicator {
        DesktopIndicator {
            on,
            app: app.map(str::to_string),
            session_id: session.map(str::to_string),
            agent_id: on.then(|| "agent_a".to_string()),
        }
    }

    /// Spec S.32: the tray shows desktop control while the daemon reports it on (title,
    /// tooltip, the status item and an enabled stop) and clears every trace of it on off.
    #[test]
    fn desktop_control_shows_in_the_tray_while_on_and_clears_on_off() {
        let mut s = reachable();
        let v = tray_view(&s);
        assert_eq!(v.title, None);
        assert_eq!(v.desktop_text, "Desktop control: off");
        assert!(!v.desktop_enabled && !v.desktop_stop_enabled);
        assert_eq!(v.tooltip, "Forerunner 0.1.0 — 2 running sessions");

        s.desktop
            .apply(&indicator(true, Some("code"), Some("sess_1")));
        let v = tray_view(&s);
        assert_eq!(v.title.as_deref(), Some("Desktop control active (code)"));
        assert_eq!(v.desktop_text, "Desktop control: active (code)");
        assert!(v.desktop_enabled);
        assert_eq!(v.desktop_stop_text, "Stop desktop control");
        assert!(v.desktop_stop_enabled);
        assert_eq!(
            v.tooltip,
            "DESKTOP CONTROL ACTIVE: code (session sess_1)\nForerunner 0.1.0 — 2 running sessions"
        );
        // The rest of the menu is unchanged by it.
        assert!(v.kill_enabled && v.update_enabled);

        s.desktop.apply(&indicator(false, None, None));
        assert_eq!(s.desktop, DesktopControl::default());
        let v = tray_view(&s);
        assert_eq!(v.title, None);
        assert_eq!(v.desktop_text, "Desktop control: off");
        assert!(!v.desktop_stop_enabled);
        assert!(!v.tooltip.contains("DESKTOP CONTROL"));
    }

    #[test]
    fn desktop_control_without_an_app_says_the_desktop_and_a_new_on_replaces_the_names() {
        let mut s = reachable();
        s.desktop.apply(&indicator(true, None, None));
        let v = tray_view(&s);
        assert_eq!(v.desktop_text, "Desktop control: active (the desktop)");
        assert_eq!(
            v.title.as_deref(),
            Some("Desktop control active (the desktop)")
        );
        assert!(
            v.tooltip
                .starts_with("DESKTOP CONTROL ACTIVE: the desktop\n")
        );
        s.desktop
            .apply(&indicator(true, Some("gimp"), Some("sess_2")));
        assert_eq!(s.desktop.app.as_deref(), Some("gimp"));
        assert_eq!(s.desktop.session_id.as_deref(), Some("sess_2"));
        assert_eq!(tray_view(&s).desktop_text, "Desktop control: active (gimp)");
    }

    #[test]
    fn desktop_control_stays_visible_but_not_stoppable_while_the_daemon_is_unreachable() {
        let mut s = reachable();
        s.desktop
            .apply(&indicator(true, Some("code"), Some("sess_1")));
        s.status.reachable = false;
        let v = tray_view(&s);
        assert!(v.title.is_some());
        assert!(v.desktop_text.contains("last reported active (code"));
        assert!(!v.desktop_stop_enabled);
        assert!(
            v.tooltip
                .starts_with("DESKTOP CONTROL ACTIVE: code (session sess_1) — last reported\n")
        );
        assert!(v.tooltip.ends_with("daemon not reachable"));
    }

    /// ADR 0067: the status re-read on reconnect never overwrites a newer frame.
    #[test]
    fn a_desktop_status_read_never_overwrites_a_newer_frame() {
        let mut s = reachable();
        // The stream opens: the re-read starts while control is off ...
        let read = s.begin_desktop_read();
        // ... the agent's first action sends `on` on the stream, which arrives first ...
        s.apply_desktop_frame(&indicator(true, Some("code"), Some("sess_1")));
        // ... and the answer, given before the action, lands last: dropped.
        assert!(!s.apply_desktop_read(read, &indicator(false, None, None)));
        assert!(s.desktop.active);
        assert_eq!(tray_view(&s).desktop_text, "Desktop control: active (code)");

        // A read started after the frame lands (a missed off on a reconnect).
        let read = s.begin_desktop_read();
        assert!(s.apply_desktop_read(read, &indicator(false, None, None)));
        assert!(!s.desktop.active);

        // Two reads in flight: the later one wins, whichever answer lands first.
        let first = s.begin_desktop_read();
        let second = s.begin_desktop_read();
        assert!(s.apply_desktop_read(second, &indicator(true, Some("gimp"), None)));
        assert!(!s.apply_desktop_read(first, &indicator(false, None, None)));
        assert_eq!(s.desktop.app.as_deref(), Some("gimp"));
    }

    /// U-062: during Quit a second launch, a deep link, the tray's Open or the hotkey never
    /// shows a window on the daemon that is going away and never starts one.
    #[test]
    fn nothing_opens_or_starts_while_quit_runs() {
        let mut s = reachable();
        assert_eq!(open_action(&s, true), OpenAction::Show);
        assert_eq!(open_action(&s, false), OpenAction::Bootstrap);
        // ADR 0131 (F101): a window on a dead daemon does not hide the way back.
        s.status.reachable = false;
        assert_eq!(open_action(&s, true), OpenAction::Bootstrap);
        s.busy = Some(Busy::Starting);
        assert_eq!(open_action(&s, true), OpenAction::Show);
        assert_eq!(open_action(&s, false), OpenAction::Wait);
        s.busy = None;
        s.quitting = true;
        assert_eq!(open_action(&s, true), OpenAction::Quitting);
        assert_eq!(open_action(&s, false), OpenAction::Quitting);
        assert!(
            !begin_bootstrap(&mut s),
            "no attach and no start during Quit"
        );
        assert_eq!(s.busy, None);
    }

    #[test]
    fn a_launch_during_quit_is_remembered_and_one_outside_quit_is_not() {
        let mut s = reachable();
        assert!(!defer_launch_during_quit(&mut s));
        assert!(!s.relaunch_after_quit);
        s.quitting = true;
        assert!(defer_launch_during_quit(&mut s));
        assert!(s.relaunch_after_quit);
    }

    /// Open right after a service the app only attached to died must not leave the person at the
    /// window of the dead one until the monitor's third miss.
    #[test]
    fn open_asks_an_attached_daemon_whether_it_is_still_there() {
        let mut s = reachable();
        s.child_pid = None;
        assert!(open_asks_daemon(&s));
        s.busy = Some(Busy::Starting);
        assert!(!open_asks_daemon(&s), "a start is in flight");
        s.busy = None;
        s.child_pid = Some(4242);
        assert!(
            !open_asks_daemon(&s),
            "the supervisor sees its own process end"
        );
    }

    #[test]
    fn relaunches_are_forgotten_once_the_daemon_stayed_up() {
        let start = Instant::now();
        let after = |secs| start + std::time::Duration::from_secs(secs);
        let mut r = RestartCycle {
            consecutive: 1,
            crashes: 2,
            healthy_since: Some(start),
            expected: false,
        };
        assert!(!r.settle(after(crate::restart::STABLE_AFTER_SECS - 1)));
        assert_eq!((r.consecutive, r.crashes), (1, 2));
        assert!(r.settle(after(crate::restart::STABLE_AFTER_SECS)));
        assert_eq!((r.consecutive, r.crashes), (0, 0));
        // Never healthy since the relaunch: nothing is forgotten, however long it takes.
        r.crashes = 1;
        r.healthy_since = None;
        assert!(!r.settle(after(3600)));
        assert_eq!(r.crashes, 1);
    }

    #[test]
    fn bootstrap_runs_once_at_a_time() {
        let mut s = base();
        s.halted = true;
        assert!(begin_bootstrap(&mut s));
        assert_eq!(s.busy, Some(Busy::Starting));
        assert!(!s.halted);
        assert!(
            !begin_bootstrap(&mut s),
            "a second start while one is in flight"
        );
    }

    /// A spawn that races Quit: either Quit sees the pid (and ends it), or the spawner sees
    /// `quitting` and ends its own process; never neither.
    #[test]
    fn a_child_spawned_after_quit_began_is_not_recorded() {
        let mut s = base();
        assert!(record_child(&mut s, 4242));
        assert_eq!(s.child_pid, Some(4242));
        let mut q = base();
        q.quitting = true;
        assert!(!record_child(&mut q, 4243));
        assert_eq!(q.child_pid, None);
    }

    #[test]
    fn state_debug_hides_the_injected_token() {
        let mut s = reachable();
        let mut t = String::from("tra"); // not-a-secret
        t.push_str("y_0123456789abcdefghijklmnopqrstuvwxyz"); // not-a-secret
        s.injected = Some(("http://127.0.0.1:1".into(), Secret::new(t.clone())));
        assert!(!format!("{s:?}").contains(&t));
    }

    fn running(waiting: bool) -> crate::daemon::RunningHealth {
        crate::daemon::RunningHealth {
            project_name: "Quote page".into(),
            what: if waiting {
                "waiting until 15:40, then it goes on".into()
            } else {
                "the coder works on \"A\"".into()
            },
            text: String::new(),
            waiting,
            check: false,
        }
    }

    /// The critic's monthly check (no project): the title names the check, not "Forerunner —
    /// Forerunner is working"; the tray says it in the daemon's words and the icon has the dot.
    #[test]
    fn the_critics_monthly_check_is_named_by_the_title() {
        let mut s = reachable();
        s.status.active_sessions = 0;
        s.status.running = Some(crate::daemon::RunningHealth {
            project_name: "Forerunner".into(),
            what: "the critic's monthly check on known examples".into(),
            text: String::new(),
            waiting: false,
            check: true,
        });
        assert_eq!(
            window_title(&s.status),
            "Forerunner — the critic's monthly check"
        );
        assert_eq!(
            tray_view(&s).running_text,
            "Forerunner: the critic's monthly check on known examples"
        );
        assert!(icon_dot(&s.status));
    }

    /// d1109-run-visible V-7 (D8, the owner: "very visually clear no matter where the person
    /// is"): the tray's tooltip and first item say what runs, and the window title names it.
    #[test]
    fn a_running_session_is_said_by_the_tooltip_the_first_item_and_the_title() {
        let mut s = reachable();
        s.status.active_sessions = 1;
        s.status.running = Some(running(false));
        let v = tray_view(&s);
        assert_eq!(
            v.tooltip,
            "Quote page: the coder works on \"A\"\nForerunner 0.1.0 — 1 running session"
        );
        assert_eq!(v.running_text, "Quote page: the coder works on \"A\"");
        assert_eq!(v.kill_text, "Stop all sessions");
        assert_eq!(v.resume_text, "Allow sessions again (nothing is stopped)");
        assert_eq!(
            window_title(&s.status),
            "Forerunner — Quote page is working"
        );
        assert!(icon_dot(&s.status));
    }

    #[test]
    fn with_none_running_the_title_is_forerunner_and_the_tooltip_says_no_session_runs() {
        let mut s = reachable();
        s.status.active_sessions = 0;
        let v = tray_view(&s);
        assert_eq!(v.tooltip, "Forerunner 0.1.0 — no session runs");
        assert_eq!(v.running_text, "No session runs");
        assert_eq!(window_title(&s.status), "Forerunner");
        assert!(!icon_dot(&s.status));
    }

    #[test]
    fn a_session_that_only_waits_to_go_on_is_said_but_leaves_the_title_and_the_icon() {
        let mut s = reachable();
        s.status.active_sessions = 0;
        s.status.running = Some(running(true));
        let v = tray_view(&s);
        assert_eq!(
            v.tooltip.lines().next(),
            Some("Quote page: waiting until 15:40, then it goes on")
        );
        assert_eq!(
            v.running_text,
            "Quote page: waiting until 15:40, then it goes on"
        );
        assert_eq!(window_title(&s.status), "Forerunner");
        assert!(!icon_dot(&s.status));
        // An unreachable daemon names no session as running.
        s.status.reachable = false;
        s.status.running = Some(running(false));
        assert_eq!(window_title(&s.status), "Forerunner");
        assert!(!icon_dot(&s.status));
    }
}
