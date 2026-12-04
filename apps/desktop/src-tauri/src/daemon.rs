//! Attach to the local daemon (ADR 0011, ADR 0026): read `<runtime>/daemon.json`, check
//! `GET /health` with a short timeout, decide whether the recorded daemon is usable, and talk
//! to it over plain HTTP on the loopback interface with the bearer token from the file. The
//! pure decisions (`parse_daemon_file`, `precheck`, `decide`, `is_fresh`) are unit-tested; the
//! HTTP client is a thin wrapper that redacts the token from every error it returns.

use std::path::{Path, PathBuf};
use std::time::Duration;

use serde_json::Value;

use crate::secret::{Secret, redact};

pub const DAEMON_FILE: &str = "daemon.json";
/// Once connected, `GET /health` must answer within this; a daemon slower than that is slow
/// or busy (U-065), not gone.
pub const HEALTH_TIMEOUT: Duration = Duration::from_millis(1500);
/// After a `/health` time-out, how long a plain connection to the port may take to tell a
/// refusal from a slow daemon. Windows refuses a connection to a port where nothing listens
/// only after about two seconds (it tries again before it gives up), beyond `HEALTH_TIMEOUT`,
/// so a daemon that had gone reached the probe as a time-out and was taken for a slow one: the
/// shell waited for it instead of starting the daemon.
pub const HEALTH_CONNECT_TIMEOUT: Duration = Duration::from_secs(5);
/// Every other request (the tray's actions: `/shutdown`, `/kill`, `/kill/resume`, the email
/// toggle, desktop revoke; and the reads `/me`, `/desktop/status`, the email settings) waits
/// this long for its answer (U-064). An action does work before it answers (the kill switch
/// stops every run, Quit stops them and the processes they started), and an answer that comes
/// after a short probe's limit is not a failure: the action happened.
pub const REQUEST_TIMEOUT: Duration = Duration::from_secs(30);
/// `/events` sends a heartbeat every 15 s; a stream silent for this long is dead.
pub const STREAM_READ_TIMEOUT: Duration = Duration::from_secs(60);

#[derive(Debug, Clone)]
pub struct DaemonFile {
    pub url: String,
    pub token: Secret,
    pub pid: Option<u32>,
    pub version: Option<String>,
    pub started_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DaemonFileError {
    Missing,
    Unreadable(String),
    BadJson(String),
    BadShape(String),
}

impl std::fmt::Display for DaemonFileError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            DaemonFileError::Missing => write!(f, "daemon.json not found"),
            DaemonFileError::Unreadable(e) => write!(f, "daemon.json unreadable: {e}"),
            DaemonFileError::BadJson(e) => write!(f, "daemon.json is not valid JSON: {e}"),
            DaemonFileError::BadShape(e) => write!(f, "daemon.json has the wrong shape: {e}"),
        }
    }
}

pub fn daemon_file_path(runtime_dir: &Path) -> PathBuf {
    runtime_dir.join(DAEMON_FILE)
}

/// True for the loopback addresses the daemon may bind (it only ever binds 127.0.0.1). A file
/// pointing anywhere else is refused: the token must never be sent off the machine.
pub fn is_loopback_url(url: &str) -> bool {
    let Ok(u) = url::Url::parse(url) else {
        return false;
    };
    if u.scheme() != "http" {
        return false;
    }
    matches!(
        u.host_str(),
        Some("127.0.0.1") | Some("localhost") | Some("[::1]")
    )
}

pub fn parse_daemon_file(text: &str) -> Result<DaemonFile, DaemonFileError> {
    let v: Value =
        serde_json::from_str(text).map_err(|e| DaemonFileError::BadJson(e.to_string()))?;
    let obj = v
        .as_object()
        .ok_or_else(|| DaemonFileError::BadShape("not an object".into()))?;
    let url = obj
        .get("url")
        .and_then(Value::as_str)
        .map(|s| s.trim().trim_end_matches('/').to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| DaemonFileError::BadShape("url missing".into()))?;
    if !is_loopback_url(&url) {
        return Err(DaemonFileError::BadShape(
            "url is not a loopback http address".into(),
        ));
    }
    let token = obj
        .get("token")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .map(Secret::new)
        .ok_or_else(|| DaemonFileError::BadShape("token missing".into()))?;
    let pid = obj
        .get("pid")
        .and_then(Value::as_u64)
        .and_then(|p| u32::try_from(p).ok());
    let version = obj
        .get("version")
        .and_then(Value::as_str)
        .map(str::to_string);
    let started_at = obj
        .get("startedAt")
        .and_then(Value::as_str)
        .map(str::to_string);
    Ok(DaemonFile {
        url,
        token,
        pid,
        version,
        started_at,
    })
}

pub fn read_daemon_file(path: &Path) -> Result<DaemonFile, DaemonFileError> {
    match std::fs::read_to_string(path) {
        Ok(text) => parse_daemon_file(&text),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Err(DaemonFileError::Missing),
        Err(e) => Err(DaemonFileError::Unreadable(e.to_string())),
    }
}

/// Whether a process id is alive, when the OS makes that cheap to know. Linux reads `/proc`
/// (a zombie, ended but not yet reaped by its parent, counts as ended); elsewhere the health
/// probe is the only signal and this returns `None`.
pub fn pid_alive(pid: u32) -> Option<bool> {
    if !cfg!(target_os = "linux") {
        return None;
    }
    let dir = Path::new("/proc").join(pid.to_string());
    if !dir.exists() {
        return Some(false);
    }
    match std::fs::read_to_string(dir.join("stat")) {
        Ok(stat) => Some(!stat_says_ended(&stat)),
        Err(_) => Some(true),
    }
}

/// `/proc/<pid>/stat` gives the state right after the command name, which is in parentheses
/// and may itself contain ") ": `Z` (zombie) and `X` (dead) mean the process has ended.
pub fn stat_says_ended(stat: &str) -> bool {
    stat.rfind(')')
        .and_then(|i| stat[i + 1..].split_whitespace().next())
        .is_some_and(|state| state == "Z" || state == "X")
}

/// `GET /health` as the shell reads it (`HealthView`, ADR 0011): the fields the tray needs.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Health {
    pub ok: bool,
    pub version: String,
    pub platform: String,
    pub kill_active: bool,
    pub active_sessions: u64,
    /// d1109-run-visible (V-7): what runs now in the daemon's words (`/health.running`); None
    /// when nothing runs or waits, and from an older daemon.
    pub running: Option<RunningHealth>,
    /// w8j-quit-wait (W8i-cm-quitwait): Quit began (`POST /shutdown`) and the daemon closes;
    /// None while it does not, and from an older daemon.
    pub closing: Option<Closing>,
}

/// `/health.closing` (w8j-quit-wait, W8i-cm-quitwait; `HealthView.closing` in api-types.ts):
/// what the daemon finishes before it ends (`finishing`: "push" or "sync"; None once nothing is
/// left) and, in its words, the closing window's line and what quitting now leaves.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Closing {
    pub finishing: Option<String>,
    pub line: String,
    pub quit_now: String,
}

impl Closing {
    /// Whether the daemon still finishes something Quit waits for (with words to show).
    pub fn waits(&self) -> bool {
        self.finishing.is_some() && !self.line.is_empty()
    }
}

fn closing_of(v: &Value) -> Option<Closing> {
    let c = v.get("closing")?.as_object()?;
    let s = |k: &str| c.get(k).and_then(Value::as_str).map(str::to_string);
    Some(Closing {
        finishing: s("finishing").filter(|f| !f.is_empty()),
        line: s("line").unwrap_or_default(),
        quit_now: s("quitNow").unwrap_or_default(),
    })
}

/// `/health.running` (d1109-run-visible, `RunningHealth` in api-types.ts): the run indicator's
/// first entry. `waiting` marks a person's session that only waits to go on; `check` the
/// critic's monthly check (it belongs to no project: the window title names the check).
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct RunningHealth {
    pub project_name: String,
    pub what: String,
    pub text: String,
    pub waiting: bool,
    pub check: bool,
}

fn running_of(v: &Value) -> Option<RunningHealth> {
    let r = v.get("running")?;
    let s = |k: &str| r.get(k).and_then(Value::as_str).unwrap_or("").to_string();
    let project_name = s("projectName");
    let what = s("what");
    if project_name.is_empty() || what.is_empty() {
        return None;
    }
    let flag = |k: &str| r.get(k).and_then(Value::as_bool).unwrap_or(false);
    Some(RunningHealth {
        project_name,
        what,
        text: s("text"),
        waiting: flag("waiting"),
        check: flag("check"),
    })
}

pub fn parse_health(text: &str) -> Result<Health, String> {
    let v: Value = serde_json::from_str(text).map_err(|e| format!("health is not JSON: {e}"))?;
    let ok = v.get("ok").and_then(Value::as_bool).unwrap_or(false);
    if !ok {
        return Err("health.ok is not true".into());
    }
    Ok(Health {
        ok,
        version: v
            .get("version")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string(),
        platform: v
            .get("platform")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string(),
        kill_active: v
            .get("killActive")
            .and_then(Value::as_bool)
            .unwrap_or(false),
        active_sessions: v.get("activeSessions").and_then(Value::as_u64).unwrap_or(0),
        running: running_of(&v),
        closing: closing_of(&v),
    })
}

/// Before probing: a missing or broken file, or a recorded pid that is known to be dead,
/// means "start a daemon" without waiting on a socket. `Err` carries the reason.
pub fn precheck(
    file: Result<DaemonFile, DaemonFileError>,
    pid_alive: Option<bool>,
) -> Result<DaemonFile, String> {
    let file = file.map_err(|e| e.to_string())?;
    if let (Some(pid), Some(false)) = (file.pid, pid_alive) {
        return Err(format!(
            "daemon.json names pid {pid}, which is not running (stale file)"
        ));
    }
    Ok(file)
}

/// Why `/health` gave no usable answer (U-065). A refused connection means nothing listens
/// there: the daemon is gone. A time-out means something accepted the connection and did not
/// answer in time: a daemon that runs but is slow or busy. Only the first may lead to starting
/// another daemon; starting one beside a slow daemon put two on the same data.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum HealthError {
    /// The connection was refused or failed: nothing answers at that address.
    Unreachable(String),
    /// Connected, but no answer within `HEALTH_TIMEOUT`.
    Slow(String),
    /// An answer that is not a healthy `/health` (a status, not JSON, `ok` not true).
    Bad(String),
}

impl std::fmt::Display for HealthError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            HealthError::Unreachable(e) => write!(f, "nothing answers ({e})"),
            HealthError::Slow(e) => write!(f, "no answer in time ({e})"),
            HealthError::Bad(e) => write!(f, "{e}"),
        }
    }
}

#[derive(Debug, Clone)]
pub enum AttachDecision {
    Attach(DaemonFile, Health),
    Start {
        reason: String,
    },
    /// The recorded daemon accepts connections but answers too slowly: it runs. Wait for it;
    /// never start a second one beside it (U-065).
    Wait {
        file: DaemonFile,
        reason: String,
    },
}

/// After probing: a healthy answer attaches, a slow one waits, anything else starts a daemon.
pub fn decide(file: DaemonFile, health: Result<Health, HealthError>) -> AttachDecision {
    match health {
        Ok(h) if h.ok => AttachDecision::Attach(file, h),
        Ok(_) => AttachDecision::Start {
            reason: "the daemon answered /health without ok: true".into(),
        },
        Err(HealthError::Slow(e)) => AttachDecision::Wait {
            reason: format!(
                "the daemon at {} runs but /health gave no answer in time ({e})",
                file.url
            ),
            file,
        },
        Err(e) => AttachDecision::Start {
            reason: format!("the daemon at {} did not answer /health: {}", file.url, e),
        },
    }
}

/// Why a healthy daemon must be replaced by the bundled runtime, or `None` to attach (ADR
/// 0091): it reports a version older than the one the installer carries, or no version at all.
/// 1.0.0's shell attached to whatever answered `/health`, so a daemon left running from an old
/// checkout (0.1.0) served the 1.0.0 UI a `/me` without `desktopDeviceId`. A newer daemon (a
/// staged update, a developer's checkout) is kept; without a bundle nothing is replaced.
pub fn outdated_reason(daemon_version: &str, bundled_version: Option<&str>) -> Option<String> {
    let bundled = bundled_version?;
    let running = daemon_version.trim();
    if running.is_empty() {
        return Some(format!(
            "the running daemon reports no version; this app carries {bundled}"
        ));
    }
    if crate::version::compare(running, bundled).is_none() {
        return Some(format!(
            "the running daemon reports version {running:?}, which is not a release version; this app carries {bundled}"
        ));
    }
    crate::version::is_older(running, bundled).then(|| {
        format!(
            "the running daemon is version {running}, older than the {bundled} this app carries"
        )
    })
}

/// A daemon.json is "fresh" when it is not the file that was there before: a different pid
/// or start time than `before` (the file read before the spawn or the last one attached to),
/// or any file at all when there was none. The pid the shell spawned is accepted as well,
/// but never required: an install directory runs through `node …/tsx/dist/cli.mjs`, which
/// runs the CLI in a child node process, and `fr.cmd` on Windows runs under `cmd.exe`, so
/// the pid the daemon records is a grandchild of the shell's, not `child_pid`. Freshness is
/// only the first gate; the caller still requires `/health` to answer.
pub fn is_fresh(file: &DaemonFile, child_pid: Option<u32>, before: Option<&DaemonFile>) -> bool {
    if let (Some(p), Some(f)) = (child_pid, file.pid)
        && p == f
    {
        return true;
    }
    match before {
        None => true,
        Some(prev) => prev.pid != file.pid || prev.started_at != file.started_at,
    }
}

/// HTTP client for one daemon. Every error string is redacted before it leaves this type.
/// `/health` uses a client with the short `HEALTH_TIMEOUT`; every other request uses its own
/// with `REQUEST_TIMEOUT` (U-064); `/events` has a read timeout only.
#[derive(Clone)]
pub struct DaemonClient {
    base: String,
    token: Secret,
    health_http: reqwest::Client,
    request_http: reqwest::Client,
    stream_http: reqwest::Client,
    timeouts: (Duration, Duration),
}

impl std::fmt::Debug for DaemonClient {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("DaemonClient")
            .field("base", &self.base)
            .field("token", &self.token)
            .field("timeouts", &self.timeouts)
            .finish()
    }
}

impl DaemonClient {
    pub fn new(url: &str, token: Secret) -> Result<Self, String> {
        if !is_loopback_url(url) {
            return Err("refusing a daemon URL that is not loopback http".into());
        }
        let timed = |timeout: Duration| {
            reqwest::Client::builder()
                .timeout(timeout)
                .no_proxy()
                .build()
                .map_err(|e| e.to_string())
        };
        let stream_http = reqwest::Client::builder()
            .read_timeout(STREAM_READ_TIMEOUT)
            .no_proxy()
            .build()
            .map_err(|e| e.to_string())?;
        Ok(Self {
            base: url.trim_end_matches('/').to_string(),
            token,
            health_http: timed(HEALTH_TIMEOUT)?,
            request_http: timed(REQUEST_TIMEOUT)?,
            stream_http,
            timeouts: (HEALTH_TIMEOUT, REQUEST_TIMEOUT),
        })
    }

    /// The time limits the `/health` client and the request client were built with.
    #[cfg(test)]
    pub fn timeouts(&self) -> (Duration, Duration) {
        self.timeouts
    }

    pub fn from_file(file: &DaemonFile) -> Result<Self, String> {
        Self::new(&file.url, file.token.clone())
    }

    pub fn base_url(&self) -> &str {
        &self.base
    }

    pub fn token(&self) -> &Secret {
        &self.token
    }

    fn url(&self, path: &str) -> String {
        format!("{}{}", self.base, path)
    }

    fn scrub(&self, e: impl std::fmt::Display) -> String {
        redact(&e.to_string(), &[&self.token])
    }

    pub async fn health(&self) -> Result<Health, HealthError> {
        let sent = self
            .health_http
            .get(self.url("/health"))
            .bearer_auth(self.token.expose())
            .send()
            .await;
        let res = match sent {
            Ok(res) => res,
            Err(e) => return Err(self.classify(e).await),
        };
        let status = res.status();
        let text = match res.text().await {
            Ok(text) => text,
            Err(e) => return Err(self.classify(e).await),
        };
        if !status.is_success() {
            return Err(HealthError::Bad(format!("/health answered {status}")));
        }
        parse_health(&text).map_err(HealthError::Bad)
    }

    /// A refused or failed connection means nothing usable answers there. A time-out is a
    /// slow daemon only if something still takes connections on that port: the time-out may be
    /// a refusal that had not arrived yet (Windows), so the port is asked directly.
    async fn classify(&self, e: reqwest::Error) -> HealthError {
        if !e.is_timeout() {
            return HealthError::Unreachable(self.scrub(e));
        }
        if self.port_refuses().await {
            HealthError::Unreachable(format!("{}; nothing listens on the port", self.scrub(e)))
        } else {
            HealthError::Slow(self.scrub(e))
        }
    }

    /// Whether a plain TCP connection to the daemon's port is refused within
    /// `HEALTH_CONNECT_TIMEOUT`. Accepted, or still pending at the limit (a full listen queue),
    /// counts as taken: a daemon runs there.
    async fn port_refuses(&self) -> bool {
        let Some(addr) = url::Url::parse(&self.base)
            .ok()
            .and_then(|u| u.socket_addrs(|| None).ok())
            .and_then(|addrs| addrs.into_iter().next())
        else {
            return false;
        };
        matches!(
            tokio::time::timeout(HEALTH_CONNECT_TIMEOUT, tokio::net::TcpStream::connect(addr))
                .await,
            Ok(Err(_))
        )
    }

    /// POST a JSON body (or `{}`); returns the status and the parsed body (`null` when empty).
    pub async fn post_json(&self, path: &str, body: &Value) -> Result<(u16, Value), String> {
        let res = self
            .request_http
            .post(self.url(path))
            .bearer_auth(self.token.expose())
            .json(body)
            .send()
            .await
            .map_err(|e| self.scrub(e))?;
        let status = res.status().as_u16();
        let text = res.text().await.map_err(|e| self.scrub(e))?;
        Ok((status, serde_json::from_str(&text).unwrap_or(Value::Null)))
    }

    pub async fn get_json(&self, path: &str) -> Result<(u16, Value), String> {
        let res = self
            .request_http
            .get(self.url(path))
            .bearer_auth(self.token.expose())
            .send()
            .await
            .map_err(|e| self.scrub(e))?;
        let status = res.status().as_u16();
        let text = res.text().await.map_err(|e| self.scrub(e))?;
        Ok((status, serde_json::from_str(&text).unwrap_or(Value::Null)))
    }

    /// Open `GET /events` as a stream. The token travels in the `Authorization` header, never
    /// in the URL (ADR 0025 allows `?token=` for browsers only).
    pub async fn open_events(&self) -> Result<reqwest::Response, String> {
        let res = self
            .stream_http
            .get(self.url("/events"))
            .bearer_auth(self.token.expose())
            .header("Accept", "text/event-stream")
            .send()
            .await
            .map_err(|e| self.scrub(e))?;
        if !res.status().is_success() {
            return Err(format!("/events answered {}", res.status()));
        }
        Ok(res)
    }
}

/// The daemon's error body, when it sent one (`ErrorBody { code, message }`).
pub fn error_message(status: u16, body: &Value) -> String {
    let code = body.get("code").and_then(Value::as_str);
    let message = body.get("message").and_then(Value::as_str);
    match (code, message) {
        (Some(c), Some(m)) => format!("{m} ({c}, HTTP {status})"),
        (None, Some(m)) => format!("{m} (HTTP {status})"),
        _ => format!("HTTP {status}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn token() -> String {
        let mut t = String::from("day"); // not-a-secret
        t.push_str("mon_0123456789abcdefghijklmnopqrstuv"); // not-a-secret
        t
    }

    fn good_file() -> String {
        format!(
            r#"{{"url":"http://127.0.0.1:43211","token":"{}","pid":4242,"version":"0.1.0","startedAt":"2026-10-20T10:00:00.000Z"}}"#,
            token()
        )
    }

    #[test]
    fn parses_the_file_start_daemon_writes() {
        let f = parse_daemon_file(&good_file()).expect("parses");
        assert_eq!(f.url, "http://127.0.0.1:43211");
        assert_eq!(f.token.expose(), token());
        assert_eq!(f.pid, Some(4242));
        assert_eq!(f.version.as_deref(), Some("0.1.0"));
        assert_eq!(f.started_at.as_deref(), Some("2026-10-20T10:00:00.000Z"));
        // The derived Debug never shows the token.
        assert!(!format!("{f:?}").contains(&token()));
    }

    #[test]
    fn missing_file_bad_json_and_bad_shape_are_distinct_errors() {
        let missing = read_daemon_file(Path::new("/nonexistent-dir-for-test/daemon.json"));
        assert_eq!(missing.unwrap_err(), DaemonFileError::Missing);
        assert!(matches!(
            parse_daemon_file("{not json"),
            Err(DaemonFileError::BadJson(_))
        ));
        assert!(matches!(
            parse_daemon_file("[]"),
            Err(DaemonFileError::BadShape(_))
        ));
        assert!(matches!(
            parse_daemon_file(r#"{"url":"http://127.0.0.1:1"}"#),
            Err(DaemonFileError::BadShape(m)) if m.contains("token")
        ));
        assert!(matches!(
            parse_daemon_file(&format!(r#"{{"token":"{}"}}"#, token())),
            Err(DaemonFileError::BadShape(m)) if m.contains("url")
        ));
    }

    #[test]
    fn refuses_a_file_that_points_off_the_machine() {
        let text = format!(
            r#"{{"url":"http://evil.example:80","token":"{}"}}"#,
            token()
        );
        assert!(matches!(
            parse_daemon_file(&text),
            Err(DaemonFileError::BadShape(_))
        ));
        let https = format!(r#"{{"url":"https://127.0.0.1:1","token":"{}"}}"#, token());
        assert!(matches!(
            parse_daemon_file(&https),
            Err(DaemonFileError::BadShape(_))
        ));
        assert!(DaemonClient::new("http://10.0.0.5:1", Secret::new(token())).is_err());
        assert!(is_loopback_url("http://localhost:8787"));
        assert!(is_loopback_url("http://[::1]:8787"));
    }

    #[test]
    fn pid_without_a_process_is_a_stale_file() {
        let f = parse_daemon_file(&good_file()).expect("parses");
        let err = precheck(Ok(f.clone()), Some(false)).unwrap_err();
        assert!(err.contains("stale"));
        assert!(err.contains("4242"));
        assert!(precheck(Ok(f.clone()), Some(true)).is_ok());
        assert!(precheck(Ok(f), None).is_ok());
        assert_eq!(
            precheck(Err(DaemonFileError::Missing), None).unwrap_err(),
            "daemon.json not found"
        );
    }

    #[test]
    fn a_zombie_counts_as_ended() {
        assert!(stat_says_ended("8663 (sleep) Z 1 8661 8648 0 -1"));
        assert!(stat_says_ended("8663 (sleep) X 1"));
        assert!(!stat_says_ended("8663 (sleep) S 1 8661"));
        // A command name with a parenthesis and a space in it.
        assert!(!stat_says_ended("15436 (node (fr) Z) R 1 2"));
        assert!(stat_says_ended("15436 (node (fr) R) Z 1 2"));
        assert!(!stat_says_ended("garbage"));
        if cfg!(target_os = "linux") {
            assert_eq!(pid_alive(std::process::id()), Some(true));
        } else {
            assert_eq!(pid_alive(std::process::id()), None);
        }
    }

    /// d1109-run-visible (V-7): `/health.running` is read for the tray and the title; an older
    /// daemon without it reads as nothing running.
    #[test]
    fn health_reads_what_runs_now() {
        let h = parse_health(
            r#"{"ok":true,"version":"0.1.0","activeSessions":1,"running":{"projectName":"Quote page","what":"the coder works on \"A\"","text":"Quote page · the coder works on \"A\"","waiting":false}}"#,
        )
        .unwrap();
        assert_eq!(
            h.running,
            Some(RunningHealth {
                project_name: "Quote page".into(),
                what: "the coder works on \"A\"".into(),
                text: "Quote page · the coder works on \"A\"".into(),
                waiting: false,
                check: false,
            })
        );
        // The critic's monthly check is marked (the window title names it).
        let check = parse_health(
            r#"{"ok":true,"version":"0.1.0","running":{"projectName":"Forerunner","what":"the critic's monthly check on known examples","text":"","waiting":false,"check":true}}"#,
        )
        .unwrap();
        assert!(check.running.is_some_and(|r| r.check));
        let old = parse_health(r#"{"ok":true,"version":"0.1.0","activeSessions":0}"#).unwrap();
        assert_eq!(old.running, None);
        let none = parse_health(r#"{"ok":true,"version":"0.1.0","running":null}"#).unwrap();
        assert_eq!(none.running, None);
    }

    /// w8j-quit-wait (W8i-cm-quitwait): `/health.closing` while the daemon closes after Quit:
    /// what it finishes and the closing window's words; all null once nothing is left; absent
    /// from a daemon that is not closing and from an older one.
    #[test]
    fn health_reads_what_a_closing_daemon_finishes() {
        let push = parse_health(
            r#"{"ok":true,"version":"1.1.0","closing":{"finishing":"push","line":"Finishing a push to GitHub; Forerunner quits when it is done.","quitNow":"Quitting now stops the push: your work stays on this computer, and your next Start pushes it."}}"#,
        )
        .unwrap();
        let closing = push.closing.expect("closing");
        assert_eq!(closing.finishing.as_deref(), Some("push"));
        assert_eq!(
            closing.line,
            "Finishing a push to GitHub; Forerunner quits when it is done."
        );
        assert_eq!(
            closing.quit_now,
            "Quitting now stops the push: your work stays on this computer, and your next Start pushes it."
        );
        assert!(closing.waits());
        let done = parse_health(
            r#"{"ok":true,"version":"1.1.0","closing":{"finishing":null,"line":null,"quitNow":null}}"#,
        )
        .unwrap();
        assert_eq!(done.closing, Some(Closing::default()));
        assert!(!done.closing.unwrap().waits());
        let open = parse_health(r#"{"ok":true,"version":"1.1.0"}"#).unwrap();
        assert_eq!(open.closing, None);
    }

    #[test]
    fn health_decides_between_attach_and_start() {
        let f = parse_daemon_file(&good_file()).expect("parses");
        let healthy = parse_health(
            r#"{"ok":true,"version":"0.1.0","platform":"linux","killActive":true,"activeSessions":2}"#,
        )
        .expect("health parses");
        assert!(healthy.kill_active);
        assert_eq!(healthy.active_sessions, 2);
        assert!(matches!(
            decide(f.clone(), Ok(healthy)),
            AttachDecision::Attach(_, _)
        ));
        match decide(
            f.clone(),
            Err(HealthError::Unreachable("connection refused".into())),
        ) {
            AttachDecision::Start { reason } => {
                assert!(reason.contains("connection refused"));
                assert!(!reason.contains(&token()));
            }
            other => panic!("expected Start, got {other:?}"),
        }
        assert!(matches!(
            decide(f, Err(HealthError::Bad("/health answered 500".into()))),
            AttachDecision::Start { .. }
        ));
        assert!(parse_health(r#"{"ok":false}"#).is_err());
        assert!(parse_health("nope").is_err());
    }

    #[test]
    fn an_older_daemon_is_replaced_and_a_newer_one_kept() {
        let reason = outdated_reason("0.1.0", Some("1.0.1")).expect("replaced");
        assert!(
            reason.contains("0.1.0") && reason.contains("1.0.1"),
            "{reason}"
        );
        assert!(outdated_reason("1.0.0-rc.4", Some("1.0.0")).is_some());
        assert!(outdated_reason("", Some("1.0.0")).is_some());
        assert!(outdated_reason("0.0.0-dev+local", Some("1.0.0")).is_some());
        assert!(outdated_reason("garbage", Some("1.0.0")).is_some());
        assert_eq!(outdated_reason("1.0.0", Some("1.0.0")), None);
        assert_eq!(outdated_reason("1.0.2", Some("1.0.1")), None);
        // A development build (no bundle) attaches to whatever answers, as before.
        assert_eq!(outdated_reason("0.1.0", None), None);
    }

    #[test]
    fn freshness_is_a_changed_file_not_the_spawned_pid() {
        let a = parse_daemon_file(&good_file()).expect("parses");
        let mut b = a.clone();
        b.pid = Some(4343);
        // The direct child wrote it: fresh even against an identical earlier file.
        assert!(is_fresh(&b, Some(4343), Some(&b)));
        // The file that was there before the spawn, untouched, is never fresh.
        assert!(!is_fresh(&a, Some(4343), Some(&a)));
        assert!(!is_fresh(&a, None, Some(&a)));
        // Nothing was there before: the first file that answers /health is the daemon.
        assert!(is_fresh(&a, Some(4343), None));
        assert!(is_fresh(&a, None, None));
        // Someone else's daemon with a new pid or a new start time.
        assert!(is_fresh(&b, None, Some(&a)));
        let mut restarted = a.clone();
        restarted.started_at = Some("2026-10-20T11:00:00.000Z".into());
        assert!(is_fresh(&restarted, None, Some(&a)));
    }

    /// `node …/tsx/dist/cli.mjs main.ts daemon` runs the daemon in a child node process (and
    /// `fr.cmd` under cmd.exe), so the pid in daemon.json is the shell's grandchild. The
    /// shell spawned 15422; the daemon wrote 15436; the file must still attach.
    #[test]
    fn a_grandchild_pid_written_after_the_spawn_attaches() {
        let before = parse_daemon_file(&good_file()).expect("parses");
        let mut written = before.clone();
        written.pid = Some(15436);
        written.started_at = Some("2026-10-20T12:00:00.000Z".into());
        assert!(is_fresh(&written, Some(15422), Some(&before)));
        // Same grandchild pid, no file before the spawn (first run).
        assert!(is_fresh(&written, Some(15422), None));
        // A stale file (dead pid) that the new daemon has not replaced yet is not fresh.
        assert!(!is_fresh(&before, Some(15422), Some(&before)));
    }

    #[test]
    fn error_messages_use_the_daemon_body() {
        let body: Value =
            serde_json::from_str(r#"{"code":"not_found","message":"no update staged"}"#).unwrap();
        assert_eq!(
            error_message(404, &body),
            "no update staged (not_found, HTTP 404)"
        );
        assert_eq!(error_message(500, &Value::Null), "HTTP 500");
    }

    /// U-064: one 1.5 s client served `/health` and the actions alike, so a kill switch, Quit
    /// or Resume the daemon answered a little later was reported as failed although it worked
    /// (and Quit then ended the daemon hard). Actions wait for their answer; `/health` stays a
    /// short probe.
    #[tokio::test]
    async fn actions_wait_for_a_slow_answer_and_the_health_probe_stays_short() {
        use crate::test_http::{Route, TestServer, health_body};
        let slow = Duration::from_millis(2_000);
        let server = TestServer::start(vec![
            Route::json("GET", "/health", 200, &health_body(0)).delayed(slow),
            Route::json(
                "POST",
                "/kill",
                200,
                r#"{"killActive":true,"stoppedRuns":3}"#,
            )
            .delayed(slow),
            Route::json("POST", "/shutdown", 202, r#"{"stopping":true}"#).delayed(slow),
            Route::json("GET", "/me", 200, r#"{"agent":{"id":"a-1"}}"#).delayed(slow),
        ]);
        let client = DaemonClient::new(&server.url, Secret::new(token())).expect("client");
        assert!(slow > HEALTH_TIMEOUT && slow < REQUEST_TIMEOUT);
        let health = client.health().await;
        assert!(health.is_err(), "a /health slower than the probe is a miss");
        let (status, body) = client
            .post_json("/kill", &serde_json::json!({ "scope": "all" }))
            .await
            .expect("the kill switch's answer arrives");
        assert_eq!(status, 200);
        assert_eq!(body["killActive"], true);
        let (status, _) = client
            .post_json("/shutdown", &serde_json::json!({}))
            .await
            .expect("Quit's answer arrives");
        assert_eq!(status, 202);
        let (status, me) = client.get_json("/me").await.expect("a read waits too");
        assert_eq!((status, me["agent"]["id"].as_str()), (200, Some("a-1")));
    }

    /// U-065: a daemon slow to answer `/health` was taken for "not running", and the shell
    /// started a second one beside it on the same data. A slow answer waits; only a refused
    /// connection starts another.
    #[test]
    fn a_slow_daemon_is_waited_for_never_started_beside() {
        let f = parse_daemon_file(&good_file()).expect("parses");
        match decide(f, Err(HealthError::Slow("operation timed out".into()))) {
            AttachDecision::Wait { file, reason } => {
                assert_eq!(file.pid, Some(4242));
                assert!(reason.contains("runs"), "{reason}");
            }
            other => panic!("expected Wait, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn a_refused_connection_and_a_time_out_are_told_apart() {
        use crate::test_http::{Route, TestServer, refused_url};
        let refused = DaemonClient::new(&refused_url(), Secret::new(token())).expect("client");
        assert!(matches!(
            refused.health().await,
            Err(HealthError::Unreachable(_))
        ));
        let hung = TestServer::start(vec![Route::json("GET", "/health", 200, "{}").hanging()]);
        let slow = DaemonClient::new(&hung.url, Secret::new(token())).expect("client");
        assert!(matches!(slow.health().await, Err(HealthError::Slow(_))));
        let broken = TestServer::start(vec![Route::json("GET", "/health", 500, "{}")]);
        let bad = DaemonClient::new(&broken.url, Secret::new(token())).expect("client");
        assert!(matches!(bad.health().await, Err(HealthError::Bad(m)) if m.contains("500")));
    }

    #[test]
    fn the_action_timeout_is_long_and_the_health_timeout_short() {
        assert!(REQUEST_TIMEOUT >= Duration::from_secs(30));
        assert!(HEALTH_TIMEOUT <= Duration::from_secs(2));
        let c = DaemonClient::new("http://127.0.0.1:1", Secret::new(token())).expect("client");
        assert_eq!(c.timeouts(), (HEALTH_TIMEOUT, REQUEST_TIMEOUT));
    }

    /// Windows CI: a refused connection reached the probe as a time-out, because Windows
    /// refuses only after about two seconds and the probe gave up after 1.5 (a separate
    /// connect limit did not help: the client's limits count the connection too). After a
    /// time-out the port is asked directly, for longer than a Windows refusal takes.
    #[test]
    fn the_port_check_waits_out_a_refusal_on_windows() {
        assert!(HEALTH_CONNECT_TIMEOUT >= Duration::from_secs(4));
        assert!(HEALTH_CONNECT_TIMEOUT < REQUEST_TIMEOUT);
    }

    /// The Windows case as Linux can stage it: `/health` times out, and by then nothing
    /// listens on the port. That is a daemon that has gone, never a slow one.
    #[tokio::test]
    async fn a_time_out_from_a_port_nobody_listens_on_any_more_is_unreachable() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("bind");
        let port = listener.local_addr().expect("addr").port();
        let held = std::thread::spawn(move || {
            // Take the probe's connection, stop listening, and never answer.
            let (stream, _) = listener.accept().expect("accept");
            drop(listener);
            std::thread::sleep(HEALTH_TIMEOUT + Duration::from_secs(2));
            drop(stream);
        });
        let client = DaemonClient::new(&format!("http://127.0.0.1:{port}"), Secret::new(token()))
            .expect("client");
        match client.health().await {
            Err(HealthError::Unreachable(m)) => assert!(m.contains("nothing listens"), "{m}"),
            other => panic!("expected Unreachable, got {other:?}"),
        }
        held.join().expect("server thread");
    }

    /// The refusal is told apart however long it takes to arrive: the probe answers
    /// `Unreachable` for a port where nothing listens, never `Slow`.
    #[tokio::test]
    async fn a_refusal_is_never_reported_as_a_slow_daemon() {
        use crate::test_http::refused_url;
        let started = std::time::Instant::now();
        let refused = DaemonClient::new(&refused_url(), Secret::new(token())).expect("client");
        match refused.health().await {
            Err(HealthError::Unreachable(_)) => {}
            other => panic!(
                "expected Unreachable after {:?}, got {other:?}",
                started.elapsed()
            ),
        }
        assert!(started.elapsed() < HEALTH_TIMEOUT + HEALTH_CONNECT_TIMEOUT);
    }

    #[test]
    fn client_debug_hides_the_token() {
        let c = DaemonClient::new("http://127.0.0.1:1/", Secret::new(token())).expect("client");
        assert_eq!(c.base_url(), "http://127.0.0.1:1");
        assert!(!format!("{c:?}").contains(&token()));
        assert_eq!(c.scrub(format!("boom {}", token())), "boom [redacted]");
    }
}
