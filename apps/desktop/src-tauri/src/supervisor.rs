//! Starting and watching `fr daemon` (ADR 0026): spawn with an argv array, detached from the
//! shell's console and process group, stdout and stderr appended to
//! `<logs>/daemon-shell.log`; wait for a fresh `daemon.json` that answers `/health`; and
//! watch the exit code on a thread so the restart contract (`restart.rs`) can be applied.
//! Closing the window leaves the daemon running (the shell stays in the tray). Quit stops it
//! (U-018, ADR 0094): `stop_for_quit` asks it to shut down over HTTP and ends the process tree
//! when it does not go; the process the shell started is ended whatever its state, also while
//! it is still starting or hangs (`end_own_tree`, U-062). A daemon older than the runtime the
//! app carries (ADR 0092) is ended by `stop_process` so the bundled one can take its place.
//! `FORERUNNER_DAEMON_PROVIDER` (development and CI only, `daemon_flags`) starts it on a
//! stand-in model.

use std::fs::OpenOptions;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

use crate::daemon::{
    Closing, DaemonClient, DaemonFile, Health, HealthError, daemon_file_path, is_fresh,
    read_daemon_file,
};
use crate::env::Env;
use crate::install::FrCommand;

pub const DAEMON_LOG: &str = "daemon-shell.log";
/// `tsx` compile plus runtime composition (migrations, vault) on a cold disk. The first start
/// of a fresh install compiles every source file and, on Windows, has each file scanned by the
/// antivirus, so the budget is generous; later starts read tsx's cache.
pub const START_TIMEOUT: Duration = Duration::from_secs(150);
/// How long an outdated daemon gets to go away after `stop_process`.
pub const STOP_TIMEOUT: Duration = Duration::from_secs(15);
pub const POLL: Duration = Duration::from_millis(250);
/// After a restart exit, how long a user service gets to relaunch the daemon before the shell
/// does it.
pub const EXTERNAL_GRACE: Duration = Duration::from_secs(3);

#[cfg(windows)]
const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub fn daemon_log_path(logs_dir: &Path) -> PathBuf {
    logs_dir.join(DAEMON_LOG)
}

/// Every daemon the shell starts appends to `daemon-shell.log`; above this size the file is
/// rotated before the next start (U-077), keeping one older file.
pub const DAEMON_LOG_MAX_BYTES: u64 = 5 * 1024 * 1024;

/// `daemon-shell.log.1`: the one older log kept.
pub fn rotated_log_path(path: &Path) -> PathBuf {
    let mut name = path
        .file_name()
        .map(|n| n.to_os_string())
        .unwrap_or_default();
    name.push(".1");
    path.with_file_name(name)
}

/// Rotate `path` when it is larger than `max`: it becomes `<name>.1` (replacing an older one)
/// and the next write starts a new file. Returns whether it rotated. A daemon still writing to
/// it keeps writing to the renamed file, which is fine.
pub fn rotate_log(path: &Path, max: u64) -> Result<bool, String> {
    let size = match std::fs::metadata(path) {
        Ok(m) => m.len(),
        Err(_) => return Ok(false),
    };
    if size <= max {
        return Ok(false);
    }
    let old = rotated_log_path(path);
    // `rename` replaces an existing file on Windows and Unix alike.
    std::fs::rename(path, &old).map_err(|e| {
        format!(
            "could not rotate {} to {}: {e}",
            path.display(),
            old.display()
        )
    })?;
    Ok(true)
}

#[derive(Debug)]
pub struct Spawned {
    pub child: Child,
    pub pid: u32,
}

/// The variable that starts the daemon on a stand-in model: `fr daemon --provider <value>`.
/// For the CI window check and development only (`scripts/desktop-window-check.mjs`); a person
/// never sets it. Unset or empty, the daemon starts as it always does (the install's own
/// credentials).
pub const DAEMON_PROVIDER_ENV: &str = "FORERUNNER_DAEMON_PROVIDER";
/// The values `DAEMON_PROVIDER_ENV` may name: the CLI's stand-ins (`fr daemon --provider`).
/// `bench` and `bench-live` load the repository's `testenv/` and refuse to start without it,
/// so on an install they work only where a test copied it in.
pub const DAEMON_PROVIDERS: [&str; 3] = ["fake", "bench", "bench-live"];

/// The arguments after `daemon` that `env` asks for: `--provider <name>` when
/// `DAEMON_PROVIDER_ENV` names one of `DAEMON_PROVIDERS`, nothing when it is unset or empty.
/// Any other value is refused with the reason (the caller logs it and starts the daemon
/// without it): an argv entry the shell does not know is never forwarded.
pub fn daemon_flags(env: &impl Env) -> Result<Vec<String>, String> {
    let Some(raw) = env.var(DAEMON_PROVIDER_ENV) else {
        return Ok(Vec::new());
    };
    let name = raw.trim();
    if name.is_empty() {
        return Ok(Vec::new());
    }
    if DAEMON_PROVIDERS.contains(&name) {
        return Ok(vec!["--provider".to_string(), name.to_string()]);
    }
    Err(format!(
        "{DAEMON_PROVIDER_ENV}={name:?} ignored: it may only name {}; the daemon starts on the install's own model",
        DAEMON_PROVIDERS.join(", ")
    ))
}

/// Start `fr daemon`. The argv is `cmd.program cmd.args… daemon [--provider <name>]` (the
/// provider only from `daemon_flags(env)`); nothing is interpreted by a shell on either OS.
pub fn spawn_daemon(cmd: &FrCommand, logs_dir: &Path, env: &impl Env) -> Result<Spawned, String> {
    std::fs::create_dir_all(logs_dir)
        .map_err(|e| format!("could not create {}: {e}", logs_dir.display()))?;
    let log_path = daemon_log_path(logs_dir);
    match rotate_log(&log_path, DAEMON_LOG_MAX_BYTES) {
        Ok(true) => log::info!("{} rotated", log_path.display()),
        Ok(false) => {}
        Err(e) => log::warn!("{e}; appending to it"),
    }
    let mut log = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&log_path)
        .map_err(|e| format!("could not open {}: {e}", log_path.display()))?;
    let _ = writeln!(log, "[shell] starting: {}", cmd.describe());
    let flags = match daemon_flags(env) {
        Ok(flags) => flags,
        Err(why) => {
            log::warn!("{why}");
            let _ = writeln!(log, "[shell] {why}");
            Vec::new()
        }
    };
    if let Some(name) = flags.get(1) {
        log::warn!("the daemon runs on the stand-in model {name:?} ({DAEMON_PROVIDER_ENV})");
        let _ = writeln!(
            log,
            "[shell] the daemon runs on the stand-in model {name:?} ({DAEMON_PROVIDER_ENV})"
        );
    }
    let stderr = log
        .try_clone()
        .map_err(|e| format!("could not duplicate the log handle: {e}"))?;

    let mut command = Command::new(&cmd.program);
    command
        .args(&cmd.args)
        .arg("daemon")
        .args(&flags)
        .stdin(Stdio::null())
        .stdout(Stdio::from(log))
        .stderr(Stdio::from(stderr));
    if let Some(cwd) = &cmd.cwd {
        command.current_dir(cwd);
    }
    for (key, value) in &cmd.env {
        command.env(key, value);
    }
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        // Its own process group: a Ctrl-C or kill aimed at the shell never reaches the daemon.
        command.process_group(0);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW);
    }
    let child = command
        .spawn()
        .map_err(|e| format!("could not start {}: {e}", cmd.program.display()))?;
    let pid = child.id();
    log::info!("fr daemon started (pid {pid}, {})", cmd.describe());
    Ok(Spawned { child, pid })
}

/// Poll for a `daemon.json` that is not `before` (the file on disk before the spawn, if it
/// parsed) and answers `/health`, or fail when the child exits first or `START_TIMEOUT`
/// passes. The daemon's pid is usually a grandchild of `pid` (tsx, `fr.cmd`), so the file
/// is judged by `daemon::is_fresh`, not by pid equality.
pub async fn wait_for_daemon(
    runtime_dir: &Path,
    child: &mut Child,
    pid: u32,
    before: Option<&DaemonFile>,
) -> Result<(DaemonFile, Health, DaemonClient), String> {
    let started = Instant::now();
    let path = daemon_file_path(runtime_dir);
    loop {
        if let Ok(Some(status)) = child.try_wait() {
            return Err(format!(
                "fr daemon exited with {} before it was ready",
                status
                    .code()
                    .map(|c| format!("code {c}"))
                    .unwrap_or_else(|| "a signal".into())
            ));
        }
        if let Ok(file) = read_daemon_file(&path)
            && is_fresh(&file, Some(pid), before)
            && let Ok(client) = DaemonClient::from_file(&file)
            && let Ok(health) = client.health().await
        {
            return Ok((file, health, client));
        }
        if started.elapsed() > START_TIMEOUT {
            return Err(format!(
                "fr daemon did not write a healthy daemon.json within {} s",
                START_TIMEOUT.as_secs()
            ));
        }
        tokio::time::sleep(POLL).await;
    }
}

/// Wait up to `grace` for a daemon the shell did not start (a user service's) to come up with
/// a `daemon.json` that differs from `previous` and answers `/health`.
pub async fn wait_for_external(
    runtime_dir: &Path,
    previous: Option<&DaemonFile>,
    grace: Duration,
) -> Option<(DaemonFile, Health, DaemonClient)> {
    let started = Instant::now();
    let path = daemon_file_path(runtime_dir);
    loop {
        if let Ok(file) = read_daemon_file(&path)
            && is_fresh(&file, None, previous)
            && let Ok(client) = DaemonClient::from_file(&file)
            && let Ok(health) = client.health().await
        {
            return Some((file, health, client));
        }
        if started.elapsed() > grace {
            return None;
        }
        tokio::time::sleep(POLL).await;
    }
}

/// What came of waiting for a daemon that runs but answers slowly (U-065).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SlowWait {
    /// It answered `/health`: attach.
    Answered(Health),
    /// It no longer accepts connections (or answers badly): it is gone, another may start.
    Gone(HealthError),
    /// Still no answer in time after the whole budget.
    StillSlow,
}

/// Probe `/health` until it answers, stops listening, or `budget` passes. A time-out is never
/// taken for "gone": only a refused connection or a bad answer is.
pub async fn wait_for_answer(client: &DaemonClient, budget: Duration) -> SlowWait {
    let started = Instant::now();
    loop {
        match client.health().await {
            Ok(h) => return SlowWait::Answered(h),
            Err(HealthError::Slow(_)) => {}
            Err(e) => return SlowWait::Gone(e),
        }
        if started.elapsed() > budget {
            return SlowWait::StillSlow;
        }
        tokio::time::sleep(POLL).await;
    }
}

/// The argv that ends process `pid` and its children: `taskkill /PID <pid> /T /F` on Windows,
/// `kill -TERM <pid>` elsewhere (the daemon ends its sessions and closes on SIGTERM).
pub fn stop_argv(pid: u32, windows: bool) -> (String, Vec<String>) {
    if windows {
        (
            "taskkill".into(),
            vec!["/PID".into(), pid.to_string(), "/T".into(), "/F".into()],
        )
    } else {
        ("kill".into(), vec!["-TERM".into(), pid.to_string()])
    }
}

/// End an outdated daemon (ADR 0092) and wait until its `/health` stops answering.
pub async fn stop_process(pid: u32, client: &DaemonClient) -> Result<(), String> {
    end_process(pid)?;
    if wait_until_gone(client, STOP_TIMEOUT).await {
        Ok(())
    } else {
        Err(format!(
            "the daemon (pid {pid}) still answers after {} s",
            STOP_TIMEOUT.as_secs()
        ))
    }
}

/// How long Quit waits for the daemon to go after `POST /shutdown` before it ends the tree,
/// counted from when the daemon no longer finishes a push or a sync (w8j-quit-wait: while
/// `/health.closing` says it does, Quit waits as long as it takes, with Quit now).
pub const QUIT_TIMEOUT: Duration = Duration::from_secs(15);
/// How long Quit waits after ending the tree for `/health` to stop answering, and how long the
/// process the shell started gets after a TERM before it is killed.
pub const QUIT_FORCE_WAIT: Duration = Duration::from_secs(5);
/// How long Quit lets the process the shell started end by itself once the daemon has stopped
/// answering, before it ends that process's tree (U-062). Longer than the daemon's own bounded
/// exit (`EXIT_DEADLINE_MS`, 8 s, in `packages/runtime/src/cli/main.ts`).
pub const QUIT_CHILD_WAIT: Duration = Duration::from_secs(10);

/// The argv that ends the process the shell spawned with everything under it: `taskkill /PID
/// <pid> /T /F` on Windows (the tree), `kill -s TERM|KILL -- -<pid>` elsewhere (its process
/// group: `spawn_daemon` makes the child the leader of its own group, and tsx and the daemon
/// under it stay in that group).
pub fn group_stop_argv(pid: u32, windows: bool, force: bool) -> (String, Vec<String>) {
    if windows {
        return stop_argv(pid, true);
    }
    let signal = if force { "KILL" } else { "TERM" };
    (
        "kill".into(),
        vec!["-s".into(), signal.into(), "--".into(), format!("-{pid}")],
    )
}

/// End the process the shell started and everything under it, whatever its state: still
/// starting (the splash), hung, or already gone (U-062). The pid is the shell's own child,
/// recorded only while the shell holds its `Child` and cleared once it was reaped, so it never
/// names an unrelated process. Unix: TERM to the group, so the daemon can close its store, and
/// KILL when the leader still runs after `QUIT_FORCE_WAIT`. Windows: the tree at once.
pub async fn end_own_tree(pid: u32) -> Result<(), String> {
    if pid == 0 || pid == std::process::id() {
        return Err(format!("refusing to end pid {pid}"));
    }
    let (program, args) = group_stop_argv(pid, cfg!(windows), false);
    let first = run_stop(&program, &args);
    if cfg!(windows) {
        return first;
    }
    if first.is_err() && crate::daemon::pid_alive(pid) == Some(false) {
        // The group was already gone (kill answers "no such process"): nothing to end.
        return Ok(());
    }
    let started = Instant::now();
    while crate::daemon::pid_alive(pid) == Some(true) {
        if started.elapsed() > QUIT_FORCE_WAIT {
            log::warn!(
                "pid {pid} still runs {} s after TERM; killing its group",
                QUIT_FORCE_WAIT.as_secs()
            );
            let (program, args) = group_stop_argv(pid, false, true);
            return run_stop(&program, &args);
        }
        tokio::time::sleep(POLL).await;
    }
    first
}

/// The processes Quit ends when the daemon did not go by itself: the pid `daemon.json` names
/// (the daemon) and the one the shell spawned (`node …/tsx` or `fr.cmd`, the daemon's parent),
/// each once. On Windows each is ended with its tree, which takes what the daemon started.
pub fn quit_targets(file_pid: Option<u32>, child_pid: Option<u32>) -> Vec<u32> {
    let mut pids = Vec::new();
    for pid in [file_pid, child_pid].into_iter().flatten() {
        if pid != 0 && pid != std::process::id() && !pids.contains(&pid) {
            pids.push(pid);
        }
    }
    pids
}

/// What Quit did to the daemon, for the log.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum QuitOutcome {
    /// Nothing answered `/health`: there was no daemon to stop.
    NotRunning,
    /// It stopped after `POST /shutdown`.
    Stopped,
    /// It did not stop by itself (or is older than the route, as 1.0.4 is); these pids were
    /// ended.
    Forced(Vec<u32>),
    /// It still answers after everything was tried.
    StillRunning(String),
}

/// End one process (and on Windows its tree) without waiting for anything else.
fn end_process(pid: u32) -> Result<(), String> {
    let (program, args) = stop_argv(pid, cfg!(windows));
    run_stop(&program, &args)
}

fn run_stop(program: &str, args: &[String]) -> Result<(), String> {
    let mut command = Command::new(program);
    command
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    let status = command
        .status()
        .map_err(|e| format!("could not run {program}: {e}"))?;
    if status.success() {
        Ok(())
    } else {
        Err(format!("{program} {} ended with {status}", args.join(" ")))
    }
}

/// w8j-quit-wait (W8i-cm-quitwait): what Quit shows while the daemon finishes a push to GitHub
/// or a sync with GitHub before it ends (`/health.closing`, in the daemon's words), and the
/// person's Quit now. The tray's Quit passes the closing window (`actions.rs`).
pub trait QuitWait: Send + Sync {
    /// The daemon finishes this now (`Some`), or nothing any more (`None`).
    fn finishing(&self, closing: Option<&Closing>);
    /// The person chose Quit now: the wait ends and the daemon is ended.
    fn quit_now(&self) -> bool;
}

/// Nothing to show and no Quit now (the cases that wait for no closing window).
#[cfg(test)]
pub struct NothingShown;

#[cfg(test)]
impl QuitWait for NothingShown {
    fn finishing(&self, _closing: Option<&Closing>) {}
    fn quit_now(&self) -> bool {
        false
    }
}

/// How the wait after `POST /shutdown` ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum QuitWaitEnd {
    /// `/health` stopped answering: the daemon ended by itself.
    Gone,
    /// It still answered `timeout` after it last finished something (or after the request).
    TimedOut,
    /// The person chose Quit now while it finished a push or a sync.
    QuitNow,
}

/// Wait for the daemon to go after `POST /shutdown`. While `/health.closing` says it finishes
/// a push or a sync, `wait` shows it and the wait has no end but the person's Quit now; once it
/// says nothing more (or never did: an older daemon), the daemon has `timeout` to go.
async fn wait_while_closing(
    client: &DaemonClient,
    wait: &dyn QuitWait,
    timeout: Duration,
) -> QuitWaitEnd {
    let mut idle_since = Instant::now();
    let mut shown: Option<Closing> = None;
    let end = loop {
        if wait.quit_now() {
            break QuitWaitEnd::QuitNow;
        }
        let Ok(health) = client.health().await else {
            break QuitWaitEnd::Gone;
        };
        let now = health.closing.filter(Closing::waits);
        if now != shown {
            if let Some(c) = &now {
                log::info!(
                    "Quit waits: the daemon finishes a {}",
                    c.finishing.as_deref().unwrap_or("task")
                );
            }
            wait.finishing(now.as_ref());
            shown = now;
            // The time to go counts from here: it finished, or it began to finish something.
            idle_since = Instant::now();
        }
        if shown.is_some() {
            idle_since = Instant::now();
        } else if idle_since.elapsed() > timeout {
            break QuitWaitEnd::TimedOut;
        }
        tokio::time::sleep(POLL).await;
    };
    if shown.is_some() {
        wait.finishing(None);
    }
    end
}

async fn wait_until_gone(client: &DaemonClient, budget: Duration) -> bool {
    let started = Instant::now();
    while client.health().await.is_ok() {
        if started.elapsed() > budget {
            return false;
        }
        tokio::time::sleep(POLL).await;
    }
    true
}

/// Quit (U-018, ADR 0094): ask the daemon to stop every run and exit (`POST /shutdown`), wait
/// for `/health` to stop answering, and end the process tree when it does not. A pid from
/// `daemon.json` is only ended while the daemon still answers, so a stale file never ends an
/// unrelated process that reused its pid. The process the shell started (`child_pid`) is its
/// own child, so it is ended whatever its state (U-062): when nothing answers because there is
/// no `daemon.json` yet (the splash) or because the daemon hangs.
///
/// w8j-quit-wait (W8i-cm-quitwait): while the daemon finishes a push to GitHub or a sync with
/// GitHub (`/health.closing`), `wait` shows it and Quit waits for it, however long, until the
/// person chooses Quit now; `QUIT_TIMEOUT` counts from when it finishes nothing more. Before,
/// the tree was ended 15 s after `POST /shutdown` whatever was in flight.
pub async fn stop_for_quit(
    client: Option<&DaemonClient>,
    file_pid: Option<u32>,
    child_pid: Option<u32>,
    wait: &dyn QuitWait,
) -> QuitOutcome {
    stop_for_quit_within(client, file_pid, child_pid, wait, QUIT_TIMEOUT).await
}

/// `stop_for_quit` with the time the daemon has to go once it finishes nothing more.
async fn stop_for_quit_within(
    client: Option<&DaemonClient>,
    file_pid: Option<u32>,
    child_pid: Option<u32>,
    wait: &dyn QuitWait,
    timeout: Duration,
) -> QuitOutcome {
    let answering = match client {
        Some(c) => c.health().await.is_ok(),
        None => false,
    };
    let (true, Some(client)) = (answering, client) else {
        return match child_pid {
            Some(pid) => {
                log::warn!(
                    "Quit: no daemon answers; ending the process the shell started (pid {pid}) and its tree"
                );
                match end_own_tree(pid).await {
                    Ok(()) => QuitOutcome::Forced(vec![pid]),
                    Err(e) => QuitOutcome::StillRunning(format!("pid {pid}: {e}")),
                }
            }
            None => QuitOutcome::NotRunning,
        };
    };
    match client.post_json("/shutdown", &serde_json::json!({})).await {
        Ok((status, _)) if (200..300).contains(&status) => {
            match wait_while_closing(client, wait, timeout).await {
                QuitWaitEnd::Gone => return QuitOutcome::Stopped,
                QuitWaitEnd::TimedOut => log::warn!(
                    "the daemon still answers {} ms after POST /shutdown (or after it finished what Quit waited for); ending it",
                    timeout.as_millis()
                ),
                QuitWaitEnd::QuitNow => log::warn!(
                    "Quit now: ending the daemon while it finishes; a push it kept is pushed at the next Start"
                ),
            }
        }
        Ok((status, _)) => log::warn!("POST /shutdown answered {status}; ending the daemon"),
        Err(e) => log::warn!("POST /shutdown failed ({e}); ending the daemon"),
    }
    if client.health().await.is_err() {
        return QuitOutcome::Stopped;
    }
    let pids = quit_targets(file_pid, child_pid);
    if pids.is_empty() {
        return QuitOutcome::StillRunning("daemon.json names no pid".into());
    }
    for pid in &pids {
        // The shell's own child is ended with its group (tsx and the daemon under it).
        let ended = if Some(*pid) == child_pid {
            end_own_tree(*pid).await
        } else {
            end_process(*pid)
        };
        if let Err(e) = ended {
            log::warn!("could not end pid {pid}: {e}");
        }
    }
    if wait_until_gone(client, QUIT_FORCE_WAIT).await {
        QuitOutcome::Forced(pids)
    } else {
        QuitOutcome::StillRunning(format!(
            "pids {pids:?} were ended but the daemon still answers"
        ))
    }
}

/// Wait for the child on its own thread and report the exit code (`None` for a signal).
pub fn watch_exit(mut child: Child, on_exit: impl FnOnce(Option<i32>) + Send + 'static) {
    let spawned = std::thread::Builder::new()
        .name("fr-daemon-wait".into())
        .spawn(move || {
            let code = child.wait().ok().and_then(|s| s.code());
            on_exit(code);
        });
    if let Err(e) = spawned {
        log::error!("could not watch the daemon process: {e}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::env::MapEnv;

    #[test]
    fn stopping_uses_an_argv_and_takes_the_process_tree_on_windows() {
        assert_eq!(
            stop_argv(4242, true),
            (
                "taskkill".to_string(),
                vec!["/PID", "4242", "/T", "/F"]
                    .into_iter()
                    .map(String::from)
                    .collect::<Vec<_>>()
            )
        );
        assert_eq!(
            stop_argv(4242, false),
            (
                "kill".to_string(),
                vec!["-TERM".to_string(), "4242".to_string()]
            )
        );
    }

    #[test]
    fn quit_ends_the_daemon_and_the_process_the_shell_spawned_once_each() {
        assert_eq!(quit_targets(Some(15436), Some(15422)), vec![15436, 15422]);
        // The shell spawned the daemon itself (a direct `node` start): one pid.
        assert_eq!(quit_targets(Some(15436), Some(15436)), vec![15436]);
        // Attached to a daemon the shell did not start.
        assert_eq!(quit_targets(Some(15436), None), vec![15436]);
        assert_eq!(quit_targets(None, Some(15422)), vec![15422]);
        assert!(quit_targets(None, None).is_empty());
        // Never pid 0 (a process group on Unix) and never the shell itself.
        assert!(quit_targets(Some(0), None).is_empty());
        assert!(quit_targets(Some(std::process::id()), None).is_empty());
    }

    #[test]
    fn the_shells_own_child_is_ended_with_its_group() {
        assert_eq!(
            group_stop_argv(15422, false, false),
            (
                "kill".to_string(),
                vec!["-s", "TERM", "--", "-15422"]
                    .into_iter()
                    .map(String::from)
                    .collect::<Vec<_>>()
            )
        );
        assert_eq!(group_stop_argv(15422, false, true).1[1], "KILL");
        // Windows: the tree, at once.
        assert_eq!(group_stop_argv(15422, true, false), stop_argv(15422, true));
    }

    fn temp_dir(tag: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("fr-{tag}-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).expect("temp dir");
        dir
    }

    /// A process the way `spawn_daemon` starts one (its own group, no window) with a child of
    /// its own, like `node …/tsx` and the daemon under it. Returns the grandchild's pid where
    /// the test can learn it (Unix).
    fn spawn_tree(dir: &Path) -> (Child, Option<u32>) {
        #[cfg(unix)]
        {
            use std::os::unix::process::CommandExt;
            let file = dir.join("grandchild.pid");
            let child = Command::new("sh")
                .args(["-c", "sleep 60 & echo $! > \"$0\"; wait"])
                .arg(&file)
                .stdin(Stdio::null())
                .process_group(0)
                .spawn()
                .expect("spawn sh");
            let started = Instant::now();
            let grandchild = loop {
                if let Some(pid) = std::fs::read_to_string(&file)
                    .ok()
                    .and_then(|t| t.trim().parse::<u32>().ok())
                {
                    break pid;
                }
                assert!(started.elapsed() < Duration::from_secs(10), "no grandchild");
                std::thread::sleep(Duration::from_millis(20));
            };
            (child, Some(grandchild))
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            let _ = dir;
            let child = Command::new("cmd")
                .args(["/d", "/c", "ping -n 60 127.0.0.1"])
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .creation_flags(CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW)
                .spawn()
                .expect("spawn cmd");
            (child, None)
        }
    }

    fn assert_tree_gone(child: &mut Child, grandchild: Option<u32>) {
        let started = Instant::now();
        while child.try_wait().expect("try_wait").is_none() {
            assert!(
                started.elapsed() < Duration::from_secs(15),
                "the process the shell started is still running"
            );
            std::thread::sleep(Duration::from_millis(50));
        }
        if let Some(pid) = grandchild {
            while crate::daemon::pid_alive(pid) == Some(true) {
                assert!(
                    started.elapsed() < Duration::from_secs(15),
                    "the daemon under it (pid {pid}) is still running"
                );
                std::thread::sleep(Duration::from_millis(50));
            }
        }
    }

    /// U-062: Quit during the first start (the splash: no `daemon.json` yet, so no client)
    /// ended nothing and left the daemon running. The process the shell started is ended with
    /// everything under it.
    #[tokio::test]
    async fn quit_during_the_splash_ends_the_process_the_shell_started() {
        let dir = temp_dir("quit-splash");
        let (mut child, grandchild) = spawn_tree(&dir);
        let pid = child.id();
        assert_eq!(
            stop_for_quit(None, None, Some(pid), &NothingShown).await,
            QuitOutcome::Forced(vec![pid])
        );
        assert_tree_gone(&mut child, grandchild);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// U-062: a daemon that accepts connections but never answers (hung) was "not running" to
    /// Quit, which left it behind. The shell's own child is ended; the pid `daemon.json` names
    /// is not touched without an answer (it may be stale).
    #[tokio::test]
    async fn quit_ends_a_hung_daemon_the_shell_started_but_never_a_pid_it_cannot_verify() {
        use crate::test_http::{Route, TestServer};
        let server = TestServer::start(vec![Route::json("GET", "/health", 200, "{}").hanging()]);
        let client =
            DaemonClient::new(&server.url, crate::secret::Secret::new("t")).expect("client");
        let dir = temp_dir("quit-hung");
        let (mut child, grandchild) = spawn_tree(&dir);
        let pid = child.id();
        let outcome =
            stop_for_quit(Some(&client), Some(u32::MAX - 7), Some(pid), &NothingShown).await;
        assert_eq!(outcome, QuitOutcome::Forced(vec![pid]));
        assert_tree_gone(&mut child, grandchild);
        assert_eq!(
            server.seen(),
            vec!["GET /health"],
            "no /shutdown to a hung daemon"
        );
        // Nothing the shell started and nothing answering: nothing to do.
        assert_eq!(
            stop_for_quit(Some(&client), Some(u32::MAX - 7), None, &NothingShown).await,
            QuitOutcome::NotRunning
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// The normal path: the daemon answers, takes `POST /shutdown` and goes; nothing is ended.
    #[tokio::test]
    async fn quit_asks_a_daemon_that_answers_to_shut_down() {
        use crate::test_http::{Route, TestServer, health_body};
        let server = TestServer::start(vec![
            Route::json("GET", "/health", 200, &health_body(0)),
            Route::json("POST", "/shutdown", 202, r#"{"stopping":true}"#).then_close(),
        ]);
        let client =
            DaemonClient::new(&server.url, crate::secret::Secret::new("t")).expect("client");
        assert_eq!(
            stop_for_quit(Some(&client), Some(u32::MAX - 7), None, &NothingShown).await,
            QuitOutcome::Stopped
        );
        let seen = server.seen();
        assert_eq!(seen[..2], ["GET /health", "POST /shutdown"]);
    }

    /// w8j-quit-wait (W8i-cm-quitwait): what a test's closing window saw, and its Quit now.
    #[derive(Default)]
    struct SeenWait {
        shown: std::sync::Mutex<Vec<Option<String>>>,
        quit_now: std::sync::atomic::AtomicBool,
    }

    impl QuitWait for SeenWait {
        fn finishing(&self, closing: Option<&Closing>) {
            if let Ok(mut s) = self.shown.lock() {
                s.push(closing.map(|c| format!("{} | {}", c.line, c.quit_now)));
            }
        }
        fn quit_now(&self) -> bool {
            self.quit_now.load(std::sync::atomic::Ordering::SeqCst)
        }
    }

    impl SeenWait {
        fn shown(&self) -> Vec<Option<String>> {
            self.shown.lock().map(|s| s.clone()).unwrap_or_default()
        }
    }

    const PUSH_LINE: &str = "Finishing a push to GitHub; Forerunner quits when it is done.";
    const PUSH_QUIT_NOW: &str = "Quitting now stops the push: your work stays on this computer, and your next Start pushes it.";

    /// `/health` of a daemon that closes: finishing a push, or nothing any more.
    fn closing_health(push: bool) -> String {
        let closing = if push {
            format!(r#"{{"finishing":"push","line":"{PUSH_LINE}","quitNow":"{PUSH_QUIT_NOW}"}}"#)
        } else {
            r#"{"finishing":null,"line":null,"quitNow":null}"#.to_string()
        };
        format!(
            r#"{{"ok":true,"version":"1.1.0","platform":"linux","killActive":false,"activeSessions":0,"closing":{closing}}}"#
        )
    }

    /// Poll `done` every 10 ms; a case's own event, bounded at 20 s with what it waited for.
    async fn until(what: &str, done: impl Fn() -> bool) {
        let started = Instant::now();
        while !done() {
            assert!(
                started.elapsed() < Duration::from_secs(20),
                "waited 20 s for {what}"
            );
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    }

    /// w8j-quit-wait (W8i-cm-quitwait): while the daemon says it finishes a push, Quit waits
    /// past the time a daemon has to go (here 300 ms, `QUIT_TIMEOUT` in the app), shows the
    /// daemon's line and what Quit now leaves, then lets it end by itself once the push is
    /// done: nothing is ended. Before, Quit ended the tree `QUIT_TIMEOUT` after `/shutdown`
    /// whatever was in flight.
    #[tokio::test]
    async fn quit_waits_while_the_daemon_finishes_a_push_and_shows_what_it_waits_for() {
        use crate::test_http::{Route, TestServer};
        use std::sync::{Arc, Mutex};
        let health = Arc::new(Mutex::new(closing_health(true)));
        let server = TestServer::start(vec![
            Route::live("GET", "/health", 200, health.clone()),
            Route::json(
                "POST",
                "/shutdown",
                202,
                r#"{"stopping":true,"finishing":"push"}"#,
            ),
        ]);
        let client =
            DaemonClient::new(&server.url, crate::secret::Secret::new("t")).expect("client");
        let wait = SeenWait::default();
        let drive = async {
            until("the closing window to show the push", || {
                !wait.shown().is_empty()
            })
            .await;
            // Four more polls, each POLL (250 ms) apart: well past the 300 ms a daemon has to go.
            let polled = server.count("GET /health");
            until("four more polls of /health", || {
                server.count("GET /health") >= polled + 4
            })
            .await;
            // The push is done; the daemon ends.
            if let Ok(mut h) = health.lock() {
                *h = closing_health(false);
            }
            until("the closing window to close", || wait.shown().len() >= 2).await;
            server.close();
        };
        let (outcome, ()) = tokio::join!(
            stop_for_quit_within(Some(&client), None, None, &wait, Duration::from_millis(300)),
            drive
        );
        assert_eq!(outcome, QuitOutcome::Stopped);
        assert_eq!(
            wait.shown(),
            vec![Some(format!("{PUSH_LINE} | {PUSH_QUIT_NOW}")), None]
        );
        assert_eq!(server.count("POST /shutdown"), 1);
    }

    /// w8j-quit-wait (W8i-cm-quitwait): Quit now in the closing window ends the wait while the
    /// daemon still finishes its push; the daemon is then ended as one that does not go (here
    /// no pid is known, so nothing is: the case never ends a process).
    #[tokio::test]
    async fn quit_now_ends_the_wait_for_a_push() {
        use crate::test_http::{Route, TestServer};
        use std::sync::{Arc, Mutex};
        let health = Arc::new(Mutex::new(closing_health(true)));
        let server = TestServer::start(vec![
            Route::live("GET", "/health", 200, health),
            Route::json(
                "POST",
                "/shutdown",
                202,
                r#"{"stopping":true,"finishing":"push"}"#,
            ),
        ]);
        let client =
            DaemonClient::new(&server.url, crate::secret::Secret::new("t")).expect("client");
        let wait = SeenWait::default();
        let drive = async {
            until("the closing window to show the push", || {
                !wait.shown().is_empty()
            })
            .await;
            wait.quit_now
                .store(true, std::sync::atomic::Ordering::SeqCst);
        };
        let (outcome, ()) = tokio::join!(
            stop_for_quit_within(Some(&client), None, None, &wait, QUIT_TIMEOUT),
            drive
        );
        assert_eq!(
            outcome,
            QuitOutcome::StillRunning("daemon.json names no pid".into())
        );
        assert_eq!(
            wait.shown(),
            vec![Some(format!("{PUSH_LINE} | {PUSH_QUIT_NOW}")), None]
        );
    }

    /// An older daemon (no `/health.closing`) still answers after `POST /shutdown`: it has the
    /// time a daemon has to go (here 50 ms), then is ended as before; nothing is shown.
    #[tokio::test]
    async fn an_older_daemon_that_does_not_go_is_ended_after_the_quit_timeout() {
        use crate::test_http::{Route, TestServer, health_body};
        let server = TestServer::start(vec![
            Route::json("GET", "/health", 200, &health_body(0)),
            Route::json("POST", "/shutdown", 202, r#"{"stopping":true}"#),
        ]);
        let client =
            DaemonClient::new(&server.url, crate::secret::Secret::new("t")).expect("client");
        let wait = SeenWait::default();
        let outcome =
            stop_for_quit_within(Some(&client), None, None, &wait, Duration::from_millis(50)).await;
        assert_eq!(
            outcome,
            QuitOutcome::StillRunning("daemon.json names no pid".into())
        );
        assert!(wait.shown().is_empty());
    }

    /// U-065: a slow daemon is waited for. Its answer attaches; a refused connection means it
    /// is gone; a daemon that keeps not answering is reported, never replaced.
    #[tokio::test]
    async fn waiting_for_a_slow_daemon_tells_answered_gone_and_still_slow_apart() {
        use crate::test_http::{Route, TestServer, health_body, refused_url};
        let token = || crate::secret::Secret::new("t");
        let up = TestServer::start(vec![Route::json("GET", "/health", 200, &health_body(2))]);
        let client = DaemonClient::new(&up.url, token()).expect("client");
        match wait_for_answer(&client, Duration::from_secs(5)).await {
            SlowWait::Answered(h) => assert_eq!(h.active_sessions, 2),
            other => panic!("expected an answer, got {other:?}"),
        }
        let gone = DaemonClient::new(&refused_url(), token()).expect("client");
        assert!(matches!(
            wait_for_answer(&gone, Duration::from_secs(5)).await,
            SlowWait::Gone(HealthError::Unreachable(_))
        ));
        let hung = TestServer::start(vec![Route::json("GET", "/health", 200, "{}").hanging()]);
        let slow = DaemonClient::new(&hung.url, token()).expect("client");
        let started = Instant::now();
        assert_eq!(
            wait_for_answer(&slow, Duration::from_secs(2)).await,
            SlowWait::StillSlow
        );
        assert!(started.elapsed() >= Duration::from_secs(2));
    }

    /// U-077: `daemon-shell.log` grew without bound, one block per daemon start. Above 5 MB it
    /// is rotated when the next daemon starts, keeping one older file.
    #[test]
    fn the_daemon_log_is_rotated_above_its_limit_keeping_one_older_file() {
        let dir = temp_dir("daemon-log");
        let logs = dir.join("logs");
        std::fs::create_dir_all(&logs).expect("logs");
        let log = daemon_log_path(&logs);
        let old = rotated_log_path(&log);
        assert_eq!(old, logs.join("daemon-shell.log.1"));
        // Small: left alone.
        std::fs::write(&log, "small\n").expect("write");
        assert_eq!(rotate_log(&log, 1024), Ok(false));
        assert!(log.exists() && !old.exists());
        // Missing: nothing to do.
        assert_eq!(rotate_log(&logs.join("none.log"), 1), Ok(false));
        // A start with a log above the limit rotates it (the spawn itself fails here).
        std::fs::write(&old, "the one before\n").expect("write");
        let big = vec![b'x'; usize::try_from(DAEMON_LOG_MAX_BYTES).expect("size") + 1];
        std::fs::write(&log, &big).expect("write");
        let cmd = FrCommand {
            program: dir.join("definitely-missing-fr"),
            args: vec![],
            cwd: None,
            env: Vec::new(),
            source: crate::install::FrSource::PathLookup,
        };
        assert!(spawn_daemon(&cmd, &logs, &MapEnv::default()).is_err());
        assert_eq!(
            std::fs::metadata(&old).expect("rotated").len(),
            DAEMON_LOG_MAX_BYTES + 1,
            "the older file is replaced by the big one"
        );
        let fresh = std::fs::read_to_string(&log).expect("new log");
        assert!(fresh.starts_with("[shell] starting:"), "{fresh}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn log_path_is_under_the_logs_dir() {
        assert_eq!(
            daemon_log_path(Path::new("/x/logs")),
            Path::new("/x/logs").join("daemon-shell.log")
        );
    }

    /// Spawning with a program that does not exist fails with a readable error and never
    /// touches a shell; the log file is created first with the start line.
    #[test]
    fn spawn_failure_is_reported_and_logged() {
        let dir = std::env::temp_dir().join(format!("fr-spawn-test-{}", uuid::Uuid::new_v4()));
        let cmd = FrCommand {
            program: dir.join("definitely-missing-fr"),
            args: vec![],
            cwd: None,
            env: Vec::new(),
            source: crate::install::FrSource::PathLookup,
        };
        let err = spawn_daemon(&cmd, &dir.join("logs"), &MapEnv::default()).unwrap_err();
        assert!(err.contains("could not start"));
        let log = std::fs::read_to_string(daemon_log_path(&dir.join("logs"))).expect("log exists");
        assert!(log.contains("[shell] starting:"));
        assert!(log.contains("definitely-missing-fr"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// The CI window check starts the installed app on the stand-in model
    /// (`scripts/desktop-window-check.mjs`): `FORERUNNER_DAEMON_PROVIDER` names it. Only the
    /// CLI's stand-ins are forwarded, and nothing at all without the variable, so a person's
    /// install is unchanged and no other argument can reach the daemon this way.
    #[test]
    fn the_daemon_provider_switch_forwards_only_a_known_stand_in() {
        let with = |v: &str| daemon_flags(&MapEnv::new(&[(DAEMON_PROVIDER_ENV, v)]));
        assert_eq!(daemon_flags(&MapEnv::default()), Ok(vec![]));
        assert_eq!(with(""), Ok(vec![]));
        assert_eq!(with("  "), Ok(vec![]));
        for name in DAEMON_PROVIDERS {
            assert_eq!(
                with(name),
                Ok(vec!["--provider".to_string(), name.to_string()])
            );
        }
        assert_eq!(
            with(" bench "),
            Ok(vec!["--provider".to_string(), "bench".to_string()])
        );
        for refused in [
            "anthropic",
            "Bench",
            "--port",
            "bench --port 1",
            "bench;calc",
            "../testenv",
        ] {
            let why = with(refused).expect_err(refused);
            assert!(why.contains(DAEMON_PROVIDER_ENV), "{why}");
            assert!(why.contains("ignored"), "{why}");
            assert!(why.contains("fake, bench, bench-live"), "{why}");
        }
    }

    /// What `spawn_daemon` actually runs: `daemon --provider bench` with the switch, `daemon`
    /// alone without it or with a value it refuses (the log says why), each start line in
    /// `daemon-shell.log`.
    #[cfg(unix)]
    #[test]
    fn the_daemon_is_started_with_the_provider_the_switch_names_and_nothing_else() {
        let dir = temp_dir("provider-argv");
        let logs = dir.join("logs");
        let argv_of = |env: MapEnv| -> String {
            let out = dir.join(format!("argv-{}.txt", uuid::Uuid::new_v4()));
            // A stand-in for `fr`: writes the arguments it got, one per line.
            let cmd = FrCommand {
                program: PathBuf::from("/bin/sh"),
                args: vec![
                    PathBuf::from("-c"),
                    PathBuf::from(format!("printf '%s\\n' \"$@\" > '{}'", out.display())),
                    PathBuf::from("fr"),
                ],
                cwd: None,
                env: Vec::new(),
                source: crate::install::FrSource::PathLookup,
            };
            let mut spawned = spawn_daemon(&cmd, &logs, &env).expect("spawn");
            assert!(spawned.child.wait().expect("wait").success());
            std::fs::read_to_string(&out).expect("argv written")
        };
        assert_eq!(
            argv_of(MapEnv::new(&[(DAEMON_PROVIDER_ENV, "bench")])),
            "daemon\n--provider\nbench\n"
        );
        assert_eq!(argv_of(MapEnv::default()), "daemon\n");
        assert_eq!(
            argv_of(MapEnv::new(&[(DAEMON_PROVIDER_ENV, "--port")])),
            "daemon\n"
        );
        let log = std::fs::read_to_string(daemon_log_path(&logs)).expect("log");
        assert!(
            log.contains("[shell] the daemon runs on the stand-in model \"bench\""),
            "{log}"
        );
        assert!(
            log.contains("FORERUNNER_DAEMON_PROVIDER=\"--port\" ignored"),
            "{log}"
        );
        assert_eq!(log.matches("[shell] starting:").count(), 3, "{log}");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
