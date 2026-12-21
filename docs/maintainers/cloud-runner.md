# Cloud runner

`services/cloud-runner`: the headless runner for the hybrid and cloud-only run modes. It runs
the same runtime as the desktop daemon (ADR 0026) against the shared Postgres state, unlocks
its encrypted vault blob with a key the human's device releases through the shared state,
runs the agent's schedules and inbox triggers while no PC daemon is online, honours the kill
switch from the shared state and watches the agent mailbox for email commands. ADR 0033 records the unlock
protocol and the precedence rule; ADR 0006 the vault blob; ADR 0013 and `email.md` the email
command chain it reuses.

## Purpose

Spec Architecture "Run modes": *Hybrid — PC when on, cloud runner when off — overnight and
scheduled sessions* and *Cloud only — server or headless use*. "Secrets vault": *Cloud runner —
encrypted blob, key held by the human's device — human approves unlock per runner start, or
sets an auto-unlock window*; *a subscription token ... on a cloud runner is used only by its
owner's agent*. "Email commands: tasks by email, run in the cloud": checking by push or
five-minute polling, acknowledgement within a minute, billing on the runner with the human's
own source. Build order phase 6: "Cloud runner for hybrid mode, with vault unlock flow"; gate
"Cloud runner completes an overnight session while both PCs are off. An emailed task is
acknowledged within 1 minute and completed in the cloud; a spoofed or forwarded email is
ignored." Phase 8 scenarios 1 (the good day: a scheduled session runs at night) and 2 (email
task with both PCs off).

Requirements covered (ids from `docs/requirements.md`): S.12 (vault, cloud runner: encrypted
blob, key held by the device, approval per start or an auto-unlock window), S.14 (a
subscription on a cloud runner is used only by its owner's agent: the billing choice refuses
another human's agent and uses a subscription only on a personal runner), S.8 (kill switch
from any device stops cloud sessions within 2 s), S.9 and T.14 (an audit row for every unlock
request, grant, refusal, lock, remote command and email command), S.4 (secrets by reference;
the key and the mailbox credentials never reach logs or the store), T.2 (IMAP IDLE push with a
configurable poll fallback), T.7 and T.10 (a task command starts a cloud session; the
acknowledgement goes out within a minute and the completion summary at the end), T.12 (the
per-email cap is the session's hard budget and the email autonomy level the session's level),
T.13 (the runner bills the human's own source: subscription on a personal runner, else an API
key), R.4 and R.8 (remote start / stop / kill picked up atomically from the shared state;
heavy work off the phone), E.1 (triggers: schedule, a peer's message or the human's answer in
the inbox, verified email from the owner), U.7 and
U.8 (sessions carry `runner: "cloud"` and the runner's device id).

## How it works

### Layout

| File | Role |
| --- | --- |
| `src/main.ts` | `pnpm runner` (the image's CMD): read the environment, start, stop on SIGINT / SIGTERM, exit 75 to forget the vault key |
| `src/config.ts` | `readRunnerConfig(env)`: every `FORERUNNER_*` setting, zod-validated, with its default; `describeConfig` for the start log (store credential redacted) |
| `src/vault-unlock.ts` | the unlock protocol: `RunnerVaultUnlock` (runner side), `answerUnlockChallenge` (node device side for scripts and tests), the audit tool names; the constants, `shouldAutoAnswer` and the WebCrypto `wrapVaultKey` come from `@forerunner/vault/runner-unlock` (ADR 0068) |
| `src/presence.ts` | `PcPresence`: the PC-wins rule over `device.last_seen` and `session.runner` |
| `src/inbox-trigger.ts` | `InboxTrigger`: a peer's unread message or the human's answer to a session's question asks for a `message` session (the PC rule applies) |
| `src/billing.ts` | `pickRunnerBillingSource`: the human's source for cloud sessions, decided by `BillingRouter` from `@forerunner/billing` with the runner's clock (`clock`, the router's required `nowMs`, l4-cred-engine 2026-11-22); `runnerRoutingPolicy`, `VaultCredentialProbe` |
| `src/remote.ts` | `RemoteCommandWatcher`: `remote_command` rows with target `cloud` (kill, stop, start, pause refused), from the runner's human's devices only |
| `src/email-watch.ts` | `EmailWatch`: the email module composed around the agent's mailbox; the completion hook |
| `src/health.ts` | `createHealthApp` (the Hono app) and `startHealthServer` (`@hono/node-server`, loopback only), the readiness file |
| `src/runner.ts` | `startCloudRunner(deps)`: the composition root; `CloudRunner` (status, startSession, stop) |
| `Dockerfile` | the runner image (also the sandbox image); `.dockerignore` at the repository root applies |

### Configuration

Everything comes from the environment; nothing names an org, a host, a mailbox or a user
path. `FORERUNNER_HOME` sets the app directories as everywhere else (the image uses `/data`).

| Variable | Default | Meaning |
| --- | --- | --- |
| `FORERUNNER_STATE_URL` | required | `postgres://...` shared state (TLS in deployments); `sqlite:<file>` for a single-machine trial |
| `FORERUNNER_STATE_SCHEMA` | connection default | Postgres schema (created if missing) |
| `FORERUNNER_RUNNER_ID` | `runner-<hostname>` | this runner's id: its `device` row name, the audit rows, the unlock challenge |
| `FORERUNNER_RUNNER_HUMAN` | the store's only human | human id or email the runner serves; required once the store holds several (`identity_ambiguous` otherwise; a selector naming nobody is `not_found`; ADR 0082) |
| `FORERUNNER_RUNNER_AGENT` | the human's first principal | agent id or name |
| `FORERUNNER_RUNNER_VAULT_PATH` | `<config>/vault.runner.json` | the encrypted blob (ADR 0006 file vault; the key is never on the runner) |
| `FORERUNNER_RUNNER_UNLOCK` | `window` | `window` honours the human's auto-unlock window; `ask` asks on every unlock |
| `FORERUNNER_RUNNER_UNLOCK_TIMEOUT_MS` | 24 h | how long a start waits for the human's answer |
| `FORERUNNER_RUNNER_UNLOCK_POLL_MS` | 2 000 | how often the open request is re-read |
| `FORERUNNER_RUNNER_UNLOCK_CHALLENGE_TTL_MS` | 10 min | a challenge's validity; an expired one is withdrawn and replaced |
| `FORERUNNER_RUNNER_UNLOCK_TICK_MS` | 30 000 | window check cadence |
| `FORERUNNER_RUNNER_IDLE_LOCK_MS` | 0 (off) | lock the vault after this long with no session; re-unlocks from the cache inside the window |
| `FORERUNNER_RUNNER_PERSONAL` | false | the runner serves one person: their subscription may pay for sessions |
| `FORERUNNER_RUNNER_MAIL_CHECK_MS` | 300 000 | poll interval for the mailbox (minimum 10 s); push is used when the host offers IDLE |
| `FORERUNNER_RUNNER_MAIL_PUSH` | true | false never opens the push (IDLE) connection: the watcher lists unseen mail at the poll interval only (`/health` reports `pushActive: false`) |
| `FORERUNNER_RUNNER_MAIL_VERIFIER` | `mailauth` | `mailauth` re-verifies DKIM and SPF with DNS; `header` trusts `Authentication-Results` from the listed hosts |
| `FORERUNNER_RUNNER_MAIL_AUTHSERV_IDS` | (none) | comma-separated authserv-ids believed by the `header` verifier (required with it) |
| `FORERUNNER_RUNNER_HEALTH_HOST` / `_PORT` | `127.0.0.1` / 8787 | the health route; a non-loopback host (`isLoopbackHost`: 127.x, `localhost`, `::1`) is refused by the configuration, listed with the other issues; port 0 picks a free one |
| `FORERUNNER_RUNNER_READY_FILE` | `<runtime>/runner-ready.json` | written when ready, removed on stop |
| `FORERUNNER_RUNNER_PC_ONLINE_MS` | 180 000 | how recent a desktop's `last_seen` must be for the PC to count as online |
| `FORERUNNER_RUNNER_HEARTBEAT_MS` | 30 000 | the runner's own `device.last_seen` heartbeat and presence refresh |
| `FORERUNNER_RUNNER_COMMAND_POLL_MS` | 500 (max 2 000) | remote command and kill-file poll: a kill lands within one interval |
| `FORERUNNER_RUNNER_SCHEDULE_TICK_MS` | 30 000 | scheduler tick and schedule refresh |
| `FORERUNNER_RUNNER_INBOX_POLL_MS` | 30 000 | inbox trigger poll (new peer messages, answered session requests); 0 turns inbox triggers off, otherwise at least 1 000 |
| `FORERUNNER_RUNNER_SESSION_CAP_USD_MICRO` | unset (CHF 5.00 at the day's rate) | an operator's session cap in USD when the project sets no session budget; unset, the daemon's default CHF 5.00 at the day's rate |
| `FORERUNNER_GITHUB_API_BASE` | `https://api.github.com` | the GitHub host for session grants |
| `FORERUNNER_VERSION` | the root `package.json` version (`APP_VERSION`, `@forerunner/runtime/version`) | reported by `/health` and recorded on sessions |

The runtime's own variables apply too (`FORERUNNER_REGISTRY_DIR`, `FORERUNNER_HEADROOM_*`,
`FORERUNNER_SANDBOX_ENGINE`, `FORERUNNER_CHF_PER_USD`, ...).

### Start sequence (`startCloudRunner`)

1. Open the shared store, resolve the human and the agent: the human through the runtime's
   `bindInstallHuman` (ADR 0082: `FORERUNNER_RUNNER_HUMAN` as an id or email, else the
   store's only human; several humans and no selector are `identity_ambiguous`, an empty
   store `not_found` "run the desktop setup first": the runner never creates a human), the
   agent among that human's principals by id or name, the first otherwise; register or find the runner's
   `device` row (kind `runner`, named after the runner id; its public key is an identifier
   persisted in `<config>/runner-device.json`, since runners authenticate to the state
   service with the admin token, ADR 0009) and stamp `last_seen`.
2. Unlock the vault (below). A start without the key never proceeds.
3. `composeRuntime({ startServices: false, vault, stateUrl, identity: { humanId, agentId }, ... })`:
   the runtime bound to the human and the agent of step 1 (`rt.identity.source` is `option`;
   the agent by id, so a human with several principals never gets a runtime keyed to the first
   while the runner's sessions run as another; review 2026-10-25), the daemon's modules
   (provider from the vault credential, enforcement hooks, loop driver, registry, tools,
   sandbox port, context layer, estimates, extensions) without the daemon's scheduler,
   kill-file watcher or connector start. Then `extensions.start()` so bridged tools exist.
4. Choose the billing source (below), build the session stack: `LoopTaskExecutor` with that
   source inside `PrTaskExecutor` (as the daemon; its `repoFor` reads the project's link with the
   runtime's `repositoryOfLink`, so a folder linked on the PC names no repository and is never
   asked about on GitHub, and a web or SSH address names its own; before, the link was split at
   `/`, so a path asked GitHub for a repository named after its first folders and a URL was not
   read, U-115, `test/runner.test.ts` "U-115"), a `SessionRunner` whose planner limits an
   email session to its own task, sessions recorded with `runner: "cloud"` and the runner's
   device id. The executor gets no `projectCeiling` reader; it reads the project's
   `critic_ceiling` itself at every run (`projectCeilingOf`, runtime.md), so a task the PC left
   at its third attempt is escalated under the project's cap here too (`test/runner.test.ts`,
   "a third retry on the runner stays under the project's critic_ceiling").
5. Start the scheduler (schedules from `project.settings.schedules`), the remote command
   watcher, the kill-file watcher, the inbox trigger, the email watch, the heartbeat and (when
   configured) the idle lock; open the health route; write the readiness file.

`stop()` reverses it and removes the readiness file. `main.ts` exits 0 after a signal, 1 when
the start fails (the reason is logged, never a credential), 75 (`RELOCK_EXIT_CODE`) when the
auto-unlock window ended and the runner is idle (below).

### Unlock flow

The vault file is `EncryptedFileVault` (ADR 0006) without its `vault.key`: the human's device
created the blob (or exported the key) and keeps the 32-byte key. `RunnerVaultUnlock.ensureUnlocked`:

1. Already unlocked: nothing. Locked with a cached key and an open window: `vault.unlock(cached)`.
2. Otherwise a challenge: a fresh X25519 key pair, a 32-byte nonce and a challenge id in a
   `human_request` (`kind: "credential"`, `risk: "high"`, `blocking: true`, options
   `unlock` / `deny`, `change_card` = the challenge, `UnlockChallengeCardSchema`). An audit
   row `runner.unlock_requested`.
3. The device answers (`answerUnlockChallenge(card, vaultKey, { autoUnlockUntil? })`): the
   key wrapped with X25519 + HKDF-SHA256 (salt = nonce, info bound to the challenge id) +
   AES-256-GCM (AAD = runner id + challenge id); the answer is public key, iv, ciphertext, tag.
   The desktop and Android inboxes render the request as the unlock card (ADR 0068, see
   apps.md): Unlock once, Unlock and allow for 1 / 8 / 24 h, Unlock and clear the window,
   Deny. The desktop daemon wraps the key from its vault (`POST /runner-unlock/wrap { requestId }`,
   the key under `cloud_runner_vault_key:<runner>`, the challenge read from the stored request), the phone from its Keystore-wrapped secure store
   (`runner-vault-key-<runner>`), both through `wrapVaultKey` in `@forerunner/vault`
   (`runner-unlock.ts`, WebCrypto, no dependencies), which also holds the constants and
   `shouldAutoAnswer`; this file re-exports them. `answerUnlockChallenge` (node:crypto) stays
   for scripts and the tests. `shouldAutoAnswer` over the window the device itself set says
   when it may answer without a choice (on the phone the biometric prompt still runs).
4. The runner polls the request (`clock.sleep`, so simulated clocks work), unwraps in memory,
   hands the key to the vault and zeroes it. `runner.unlock_granted` on success; on a refusal
   (`wrong_key`, `unwrap_failed`, `stale_challenge`, `expired`, `malformed`, `bad_device_key`,
   `denied`) a `runner.unlock_refused` row with the reason and, except for `deny`, a fresh
   challenge; three refusals or the timeout fail the start. An expired challenge is withdrawn.
5. Window: `human.notify_prefs.cloud_runner.auto_unlock_until` (ISO-8601). With policy
   `window` an open window keeps a copy of the key so an idle lock re-unlocks silently;
   `checkWindow` (every tick) forgets the copy, locks the vault and writes
   `runner.vault_locked` when the window ends or is shortened or cleared. The device may set
   the window with its answer (at most seven days ahead; `bad_window` otherwise). Without a
   window the approval lasts the process lifetime and no copy is kept. Policy `ask` ignores
   windows.
6. Forgetting: the runtime gave the model credential to the provider at compose time, so the
   runner cannot take it back from a live process. On a window end it locks the vault and,
   once no session is running, calls `onRestart`; `main.ts` exits 75 and the supervisor
   starts a fresh process that must be unlocked again.

Nothing of the key is ever logged: `Logger` redaction, `redactKey` on error text, and the
tests scan every log line and every store row for all encodings.

### Precedence: a PC daemon that is online wins

`PcPresence.check()` says the PC is online when a non-revoked `device` of the human with kind
`desktop` has `last_seen` within `FORERUNNER_RUNNER_PC_ONLINE_MS`, or when an active
`session` of the agent has `runner: "pc"`. The PC daemon registers that `desktop` row and
refreshes its `last_seen` (`registerDesktopDevice`, `DesktopPresence` in
`packages/runtime/src/remote/`, wired in `compose.ts` when remote commands are enabled), so a
PC idle between sessions still counts as online. A scheduled, inbox-triggered or unforced manual
session that fires while the PC is online is dropped for that firing with a log line and a
counter in `/health` (`schedulesSkipped`); the PC's own scheduler fired it. Inbox items are not
lost: `InboxTrigger` leaves them untouched while a PC is online and looks again after
`FORERUNNER_RUNNER_PC_ONLINE_MS` (below). Email-triggered sessions and remote commands with
target `cloud` always run on the runner. The shared store's
one-active-session-per-agent check stops any overlap in either direction. The runner heartbeats
its own `runner` device row every `FORERUNNER_RUNNER_HEARTBEAT_MS`.

Schedules are read from every active project's `settings.schedules` (members, when set, must
include the agent): `{ kind: "daily" | "weekdays" | "every", time: "HH:MM", everyMinutes,
timezone?, enabled?, agentId?, id? }`, validated by `ProjectScheduleSchema` and refreshed every
tick; the time zone defaults to the human's. As in the daemon's scheduler, a daily schedule
whose time already passed on the current local day fires at the first tick.

### Inbox triggers

Spec E: a new message or a human answer starts a session. No PC daemon watches the inbox
between sessions, so while the PC is off the runner does: `InboxTrigger` polls every
`FORERUNNER_RUNNER_INBOX_POLL_MS` (default 30 s; 0 turns it off) and asks the scheduler for a
session with trigger `message` when it finds

- an unread message addressed to the agent from another agent, created after the runner
  started (older ones are the next session's business), or
- a request a session filed (`session_id` set, `author_agent` the agent) that the human
  answered after the runner started. A plan approval (`change_card.key` `plan:<session>`)
  answered `approve` starts the session with `planApproved` set to the card's `plan_id`
  (`plan:<session>#<sha256 of the planned task ids in order>`, `runtime.md` "Plan approval",
  ADR 0053): the runner plans again and runs only while the plan is still that plan, else it
  files the changed plan as a new request and runs nothing, so a task added after the human
  looked never runs on the old approval. The trigger shares the PC daemon's mark
  (`markPlanAnswer`): a plan request whose card carries `applied_at` is never triggered on, the
  plan a start binds to is claimed (a write conditional on the row's version; one the daemon
  claimed first is left to it) before the start is asked for and marked with the scheduler's
  answer after (`started`, `queued`, `deferred`, `start_failed`), and a claim whose start was
  skipped for a PC that came online is released for that PC. A start that fails after the
  scheduler took it (the PC check throws, or the session rejects in the background:
  `claim_conflict` while a session of the agent is still `running` in the shared store,
  `provider_auth`, a vault that does not unlock) is reported on the request (`start_failed`
  with the error, one audit row) and the human is warned once: the runner's scheduler start is
  wrapped in `reportingPlanStartFailures`, as the PC daemon's is, since the shared mark would
  otherwise spend the approval with nothing run. The start carries the filing
  session's cap (`budgetUsdMicro`), so the plan is cut as the human saw it. The newest approved
  plan in a check binds the start (an older one is marked `superseded`); a plan card without a
  `plan_id` (an earlier build's request) starts a plain session that proposes the plan again. A
  rejected plan starts nothing. The runner's own unlock challenges and the email approvals have
  no `session_id` and never count, nor do another agent's requests.
- a hooks approval (a tool call a session paused on: `change_card.tool`, `actionClass` and the
  hooks' key, `runtime.md` "Late hooks approvals", ADR 0088) answered after that session
  ended. The trigger shares the daemon's mark here too: a row whose card carries `applied_at`
  is not triggered on; one it acts on goes through the runtime's `claimLateApproval` before
  the start is asked for (the same decisions as the PC daemon's `syncLateApprovals`: a "yes"
  with the task `needs_human` or `ready` is claimed and the task put back to `ready`; a "no"
  is consumed as `refused` with the task recording it and nothing started; a task that moved
  on is `task_moved_on`; a row whose session still runs, whose task another session has, or
  that the daemon claimed first is left alone), the start names the first claimed request
  (`approvalRequestId`, so a start that fails after the scheduler took it is reported on it
  by `reportingPlanStartFailures`), each claimed row is marked with the scheduler's answer
  after (`recordLateStart`; the trigger's own `failed` is `start_failed` with one warning),
  and a claim whose start was skipped for a PC that came online is released
  (`releaseLateClaim`; the task stays `ready` for that PC's daemon). The follow-up's re-made
  call consumes the answer through the hooks' durable port, which matches by task and key.

Each item triggers at most once (ids are remembered until the message is read or the answer
leaves the 24 h look-back). A check waits while a session of the agent runs or the kill switch
holds it: the session reads and marks the inbox itself (checklist, re-checks between tasks),
so only what it did not read can trigger afterwards. The request names the project when every
item is about one project. While a PC is online the items stay for the PC and the next check
waits `FORERUNNER_RUNNER_PC_ONLINE_MS`. The PC rule is applied twice, by the trigger before it
asks and by the scheduler's start; a PC that appears between the two makes the start report
`skipped`, and the trigger treats that as a deferral (the items are remembered only once the
scheduler owns the request, so a dropped firing never loses them). `scheduler.request` itself
answers `started` before the start has looked at the PC, which is why the runner wraps it
(`requestDecided` in `runner.ts`) for the trigger and for `startSession`, which then answers
`deferred` for a skipped firing. The counters (`checks`, `triggered`, `deferred`, last reason)
are in `/health` under `inbox`.

### Sessions and billing

`pickRunnerBillingSource` asks `@forerunner/billing`'s `BillingRouter` (billing.md, "Routing
policy") with `{ runner: "cloud", purpose: "session", modelTier: "sonnet" }` over the human's
enabled sources (`stateSources` from the runtime, the daemon's lister) and the runner's vault
as the probe (`VaultCredentialProbe`: available when the credential is in the vault; fake
sources need none). The router's invariants hold (never another human's source, never a
disabled one) and its cloud rule is policy, `runnerRoutingPolicy(personal)`: on a shared
runner the package default `subscriptionOnCloudRunner: "personal_runner_only"` (a subscription
is used only when the source opted in with `limits.personalRunner: true`); on a personal runner
(`FORERUNNER_RUNNER_PERSONAL=1`, one person's runner) `"always"`, which the owner invariant
still bounds. A probe that reports `planUsageShare` or `monthSpentUsdMicro` gets the package's
plan-share and monthly-limit rules too. Preference for `session` work: subscription, plan
credits, API key, fake; ties by priority, then id. Skip codes are the router's
(`other_human`, `disabled`, `purpose`, `tier`, `cloud_runner`, `unavailable`, `plan_share`,
`monthly_limit`); the choice is made once per runner start and `/health` shows it. On top of
the router the module refuses an agent another human owns (a `validation` error). With no
usable source and the fake provider the runner seeds a fake source, as the daemon does; with a
real provider it refuses to start. Every run and ledger row of a cloud session carries that
source.

The composed runtime's own calls (the critic, planning; ADR 0100) go through its routed provider
(runtime.md, "Which provider compose builds"), which the runner composes with
`billing: { runner: "cloud", personalRunner: config.personal }`: a subscription serves them
only on the owner's personal runner, an API key always runs straight to the API (never through
Claude Code), and each call's ledger row names the source that paid. The runner's sessions run
on the loop driver with the provider of the source chosen above; no API key reaches Claude Code
on the runner (the runner has no Agent SDK path).

A session's cap is the project's session budget as the daemon reads it (`sessionCapFromSettings`
with the day's rate: an override while open, the CHF figure set, each at the rate), else
`FORERUNNER_RUNNER_SESSION_CAP_USD_MICRO` when the operator set it, else the default CHF 5.00 at
the day's rate (`defaultSessionCapUsdMicro` from `@forerunner/billing`; w8i-redo-words,
W8i-chf-sessiondefault, 2026-12-03: before, USD 6.25 at any rate and the USD a CHF budget was
stored at; test: runner.test.ts 'at 1.25 a start with no budget runs with CHF 5.00'); an email
session's cap is the per-email cap (its CHF as `budgetChfMicro`, its USD at the rate when the
session starts; A01, SK-hv-17) and its autonomy the email autonomy level, both from the email
command settings (T.12); its completion mail's "Cost:" is the session result's `spentChfMicro`,
the CHF the cost ledger booked (`EmailWatch.completed({ costChfMicro })`); an amount above zero
under a centime reads "Cost: less than CHF 0.01", as the summary above it says, never "CHF 0.00"
(A01 fix-up 2, ADR 0008 amendment of 2026-12-09; test: runner.test.ts 'at 0.7 an emailed task
runs on the CHF 5.00 cap and its completion's Cost is the CHF booked'). Grants are the
daemon's: the file tools and bridged extension tools, the worktrees directory, the GitHub host,
the GitHub token when the vault holds one.

### Kill switch from the shared state

`RemoteCommandWatcher` picks up `remote_command` rows with target `cloud` (addressed to this
runner's device or to nobody) atomically every `FORERUNNER_RUNNER_COMMAND_POLL_MS`:

| Command | Effect |
| --- | --- |
| `kill` (`params.scope` `"all"` or `{ agentId?, sessionId? }`, `reason?`) | `KillSwitch.stop(scope)`: runs aborted, processes killed, tokens revoked, claims released; new sessions refused until a `start` |
| `stop` | stops the agent's runs and freezes nothing; a kill already in force stays (U-032). The sessions it ends read "Stopped by you" (`KillSwitch.stop`'s `by: "you"`; a `kill` is `by: "stop_all"`, "Stopped: Stop all"), never an error, whatever words the row carries (design §4.9) |
| `start` (`agentId?`, `projectId?`, `budgetUsdMicro?`, `reason?`) | lifts the freeze and asks the scheduler (trigger `remote`, forced past the PC rule) |
| `pause` | refused: `failed` with a reason |

Each command gets a `done` / `failed` result the device can read back and an audit row
`runner.remote_command`. The local `kill.json` (ADR 0011) is watched at the same cadence.

**Only the runner's human commands it.** Before a command runs, the watcher loads the issuing
`device` row: a device that does not exist, belongs to another human or is revoked gets
`failed` with `forbidden: ...` and an audit row (`allowed: false`, the reason in
`denied_reason`), and nothing is stopped or started. A `start` whose `params.agentId` is not the
runner's agent is refused the same way, and `runSession` asserts the agent id again before any
session exists, so no path (remote, inbox, email, manual) can run another agent on this human's
vault and billing source (S.14). `pickUp` is called with the runner's device and its human
(`ownerHumanId`, ADR 0041), so in a shared state another human's `{ target: "cloud" }` command
without a target device is never taken by this runner: it stays pending for that human's own
runner.

### Email watch

`EmailWatch` composes the email module as `email.md` "Ports to wire" shows: `EmailSettingsStore`,
`StoreIdentityLookup`, `AuditSentLog`, `HumanRequestApprovalPort`, `EmailPolicy`,
`EmailCommandGate` with the configured verifier, `ModelCommandClassifier` on the runner's
provider (haiku rung), `EmailCommandHandler` with the runner's `StartCloudSessionPort`. The
mailbox is `ImapSmtpMailbox` from the agent's settings; its credentials are secret references
resolved from the runner's vault at call time (`SecretResolver`). `watch()` uses IMAP IDLE
push when the host offers it and polls every `FORERUNNER_RUNNER_MAIL_CHECK_MS` regardless.
With `FORERUNNER_RUNNER_MAIL_PUSH=false` the watcher does not call `watch()` at all: its own
`pollOnly` loop lists the unseen messages at the interval (a catch-up sweep first) and hands
each over once; the handler marks a handled message seen, and one it could not mark is
remembered while it stays unseen.

A task command: the handler creates the task and calls the port; the runner starts the
session (runner `cloud`, cap = per-email cap, autonomy = email level, the planner limited to (and, since U-038, given only that task as ready, so an approved first session it would otherwise select never leaves the email task out)
that task), resolves as soon as the session row exists so the acknowledgement goes out at once,
and sends the completion summary (threaded under the original mail, with the PR link and cost)
when the session ends. A busy agent fails the start at once; the handler tells the human the
task waits for the next session. Email watch is skipped (with the reason in `/health` and an
`email watch not started` warn line) when commands are off, the sending mode is `off`, no
address is registered, no mailbox is configured or no provider exists.

The sending mode check is ADR 0081: at mode `off` the mailbox sends nothing, so a command could
not be acknowledged, and email commands cannot be on at `off`. The settings store already
refuses turning them on at `off` and turns them off when the mode goes to `off`; `start` still
checks the mode so a row stored before the rule (commands on at `off`) watches nothing, with
`reason: EMAIL_WATCH_MODE_OFF_REASON` ("the sending mode is off: ..."). The watcher builds its
`EmailSettingsStore` with the runner's audit log, so a settings write made through it (a
marker rotation, an allowlist addition) that turns such a row's commands off leaves the
`commands_switched_off` audit row; the owner's notification for that case is the daemon's
(the runner binds no listener). A mode changed to `off` (or commands turned off) while the
watcher runs is caught by the gate, which obeys nothing (`emailCommandsActive`); after each
message the watcher reads the settings again and, when commands are no longer in force, stops
watching, sets `status` (and so `/health`) to `disabled` with the reason
(`EMAIL_WATCH_MODE_OFF_REASON`, or "email commands are off for this agent") and logs
`email watch stopped` (`standDownWhenOff`). The message itself was handled (ignored, with its
`email.command` audit row). Watching resumes at the next `start` (a runner restart) once
commands are on at a sending mode again.

### Health and readiness

A Hono app (`createHealthApp` in `health.ts`) served by `@hono/node-server` on the loopback
interface (spec: "a health route on 127.0.0.1 (Hono)"; `startHealthServer` refuses any other
host with `isLoopbackHost`, after the configuration already did). `GET
http://127.0.0.1:<port>/health` answers the `RunnerStatus` JSON: runner id, version, uptime,
redacted store URL, human, agent, device id, vault state (`locked`, `unlockedUntil`,
`cachedKey`, `pendingRequestId`), billing source, provider, last presence verdict, active
sessions, `killActive`, schedule count, sessions started, schedules skipped, email watch state,
remote command stats, inbox trigger counters (`inbox`, null when off), `ready`; 500 with the
error message when the status function fails. `GET /ready` is 200 once everything started,
503 before. Any other path is 404, any method but GET or HEAD 405; every answer is JSON with
`cache-control: no-store`. The readiness file holds runner id, pid, health URL, ready time and
version.

### Docker

The image is the repository's `services/cloud-runner/Dockerfile` (also the sandbox image;
`ci.yml` builds it, `release.yml` pushes it, see release.md). The entry point is `pnpm runner`
(`tsx services/cloud-runner/src/main.ts`); `/data` is `FORERUNNER_HOME`. The `HEALTHCHECK`
polls `/ready`. A compose example (values are placeholders, nothing here is a real host):

```yaml
services:
  runner:
    image: ghcr.io/<owner>/forerunner-runner:<version>
    restart: unless-stopped            # exit 75 = key forgotten, start afresh
    environment:
      FORERUNNER_STATE_URL: postgres://forerunner:${PG_PASSWORD}@db.example.internal:5432/forerunner?sslmode=require
      FORERUNNER_RUNNER_ID: runner-eu-1
      FORERUNNER_RUNNER_HUMAN: j@example.test
      FORERUNNER_RUNNER_PERSONAL: "1"
      FORERUNNER_RUNNER_MAIL_VERIFIER: mailauth
    volumes:
      - runner-data:/data               # /data/config/vault.runner.json: the blob, never the key
volumes:
  runner-data: {}
```

Put the encrypted blob at `/data/config/vault.runner.json` (export it from the desktop: the
same file format as the local file vault, ADR 0006) and start the container; the desktop or
phone shows the unlock request.

The health route binds the container's own loopback interface by design (a non-loopback
`FORERUNNER_RUNNER_HEALTH_HOST` is refused), so there is no `ports:` entry: a published port
would never reach it from the host. The image's `HEALTHCHECK` polls `/ready` from inside, and
an external poller does the same through the container's network namespace, for example
`docker exec <container> node -e "fetch('http://127.0.0.1:8787/ready').then(r => process.exit(r.ok ? 0 : 1))"`
or a sidecar on `network_mode: "service:runner"`.

## How to change it

- **A new setting**: add it to `RunnerConfigSchema` and `readRunnerConfig` in `config.ts`, the
  table above and `config.test.ts`. Defaults live in the schema's constants, never in `main.ts`.
- **The unlock protocol**: bump `UNLOCK_PROTOCOL_VERSION`, keep `answerUnlockChallenge` and
  the runner's verifier in step, extend `vault-unlock.test.ts` with the new refusal; never let
  plaintext key material into a log line, a row or an error (`redactKey`, the no-leak assertion).
- **The precedence rule**: `PcPresence.check()` is the single place; a new signal (a lease
  table, a state-service presence endpoint) goes there with a test in `presence-billing.test.ts`.
- **Inbox triggers**: what counts is `InboxTrigger.check()` in `inbox-trigger.ts` (the plan
  request's shape and answer words come from `@forerunner/runtime`'s `plan-approval.ts`:
  `isPlanRequest`, `approvedPlanIdOf`, `planAnswer`; a late hooks approval's shape and the
  decisions on it from `late-approval.ts`: `isToolApprovalRequest`, `claimLateApproval`,
  `recordLateStart`, `releaseLateClaim`; the mark both kinds share is `answer-mark.ts`'s
  `markAnswer` / `answerApplied`, so the daemon and the runner agree), and nothing else
  starts a `message` session on the runner; a new source (CI results, PR comments) is a new
  filter there with a case in `inbox-trigger.test.ts`. The trigger needs the agent's
  `humanId` (the task move, the audit row and the warning are the human's).
- **Billing**: a provider rule change is a change to `DEFAULT_ROUTING_POLICY` in the billing
  package (billing.md), which this service picks up unchanged; what "personal runner" means
  for the policy is `runnerRoutingPolicy` in `billing.ts`, and a deployment that wants another
  rule passes `policy` to `pickRunnerBillingSource`. A new source kind or skip code arrives
  through the package types. Keep `presence-billing.test.ts` asserting that the router is the
  one deciding.
- **The health route**: routes are added to `createHealthApp`; keep every answer JSON, keep
  the method guard and never put a credential or the store URL unredacted into the status.
- **A new remote command**: add it to `RemoteCommandWatcher.run` and `remote.test.ts`; the
  state service's `REMOTE_COMMANDS` names what the phone may send. `authorize` runs before
  every command and stays the one place that binds a command to the runner's human.
- **Email**: wiring changes belong in `EmailWatch`'s constructor; behaviour changes in the
  email module (`email.md`).

## Tests

Unit (`pnpm vitest run --project unit services/cloud-runner`, fake provider, in-memory or
file-backed SQLite, testenv mail server on 127.0.0.1, SimulatedClock):

| File | Covers |
| --- | --- |
| `config.test.ts` | defaults, required URL, every issue listed, overrides, lists and booleans, header verifier needs authserv-ids, inbox poll off with 0 and never under 1 s, no credential in the description (a password with a literal `@` included), a non-loopback health host listed with the other issues |
| `health.test.ts` | the Hono app in process (`/health`, `/ready` 503 then 200, 404, query strings, `cache-control: no-store`, HEAD allowed, other methods 405, a failing status function answered 500 with the message and none of its data) and over a loopback socket on a free port; `localhost` accepted, a non-loopback host refused before binding; close releases the port |
| `inbox-trigger.test.ts` | a peer's message triggers once (own notes, read and pre-start messages never; two projects give no project); waiting while a session runs; an answered session question, an approved plan carrying its `plan_id` as `planApproved`, a plan card without the id starting a plain session; a rejected plan, the unlock challenge and another agent's question ignored; two approved plans in one check (the newest binds, the older is marked superseded); a plan the daemon marked is not triggered on; a triggered plan is marked, so a fresh trigger and the daemon's sync start nothing again, and carries the filing session's cap; a plan the daemon claims between the read and the claim starts nothing; a claim for a skipped start is released (the trigger built with `since` from before the answer, so the release path really runs); a PC online defers with a back-off; a start the scheduler skipped leaves the items for the next check; polling on the clock; ADR 0088: a late hooks "yes" claimed with the task back at `ready` and the start naming the request, a fresh trigger and the daemon's `syncLateApprovals` starting nothing again; one the daemon acted on not triggered on; one the daemon claims between the read and the claim starting nothing here; a refused late answer consumed (`refused`, the task recording it) with no session; a claim for a skipped start released with the task left `ready` for the PC |
| `vault-unlock.test.ts` | challenge and answer against the real file vault; wrong key, tampered answer, stale challenge, expiry (withdrawn), deny; the key absent from every log line, audit row and request row; the window: cached re-unlock, forgetting at the end, shortened / cleared window, policy ask, window set by the answer, absurd window refused |
| `presence-billing.test.ts` | desktop seen / stale / revoked / other human / runner kind; active pc session; billing: shared vs personal runner, `personalRunner` opt-in, missing credential and disabled source skipped, other human's agent refused; the router decides (`BillingRouter.pick` called once with `runner: "cloud", purpose: "session"`, a `never` policy skips the subscription on a personal runner, `runnerRoutingPolicy` per runner kind, the plan-share rule falls back to the API key at the cap) |
| `remote.test.ts` | kill within one poll (runs aborted, freeze, result and audit rows), stop freezes nothing and keeps a kill in force (U-032), start resumes and asks the scheduler, pause refused, pc-targeted and other-runner commands untouched; another human's phone (start of its agent, kill) and a start naming another agent refused with `forbidden: ...`, the runner's run untouched |
| `email-watch.test.ts` | a valid command acknowledged within 60 s of simulated time (one simulated second per 50 ms of wall time) and a capped session started; a spoofed command ignored with no session, no reply and an audit row; completion threaded under the command; polling when the host has no push; `push: false` polling only although the host pushes (delivery at the interval, never twice); commands off; ADR 0081: commands on at sending mode off (a row from before the rule) does not start, with `EMAIL_WATCH_MODE_OFF_REASON` in the status and the log, and a command mailed afterwards starts nothing and gets no reply; a running watcher (push, and poll-only) whose mode goes to `off` stands down at the next message: the message ignored, nothing started or sent, `status` disabled with the reason, the `email watch stopped` line, the poll loop stopped |
| `identity.test.ts` | ADR 0082 on a file-backed SQLite store holding two humans: a runner naming none refused `identity_ambiguous` and one naming an unknown email `not_found`, nothing created either way; `FORERUNNER_RUNNER_HUMAN` as an email (case does not matter) serving that human and their own principal, the composed runtime bound to the same rows (`rt.identity`), the status naming them; a human with two principals and `FORERUNNER_RUNNER_AGENT` naming the second: the runner's agent and `rt.agent` are that one |
| `runner.test.ts` | the composed runner on a file-backed SQLite store: health route and readiness file, device row, billing source, schedules; a schedule left to a heartbeating PC and taken over once it is gone (session `runner: "cloud"`, task done, ledger rows under the runner's source); `startSession` answering `deferred` for a firing the PC rule skipped and `started` when forced; a peer's handoff starting a message-triggered cloud session that reads it and does the ready task, with no second session for the same handoff; an approved plan whose cloud session fails in the background (a stale `running` session of the agent: `claim_conflict`) marked `start_failed` with one warning to the human; an emailed task acknowledged within a minute, run as a capped cloud session (tier 1 tasks end `in_review`) with the completion mail |

Integration (`FORERUNNER_TEST_PG`, `pnpm vitest run --project integration services/cloud-runner`,
skipped visibly without it): `runner.integration.test.ts` unlocks the real blob through a
challenge the "device" answers in the shared Postgres, advances eight simulated hours with no
desktop device registered, and asserts the 02:00 schedule ran one cloud session that completed
two tasks on the fake provider, with every run and ledger row on the human's API-key source
(the subscription skipped on a shared runner) and the key absent from the shared state. The
clock moves to the schedule, a second at a time from 01:00 UTC until the scheduler has started
the session, stands still while the session works, and then moves on to 07:30; the fake model
answers after 300 ms of real time (`WallTimeProvider`), as on a busy runner. Up to 7a7a9324
the case moved the clock in half-hour steps while the session ran, about 8 simulated hours per
real second, so a run whose real work (its database writes, its model call) took a few hundred
milliseconds passed the coder's 30-minute run timeout in simulated time: the task failed with
"run timeout", its failed-task card asked the human (`request_blocking`) and no session
completed. CI run 47497609655 failed so (the notice about 1 s into the night); its re-run on
the same commit passed. A session on the real clock has 30 real minutes per run, so a person
never saw this. Then a
kill enqueued from a paired phone stops a running session within 2 s of simulated and wall
time and the task's claim is released.

The gate evidence for phase 6 ("overnight session while both PCs are off", "emailed task
acknowledged within 1 minute and completed in the cloud; a spoofed email ignored") is these
two files plus `email-watch.test.ts`, on the fake provider and the testenv mail server; the run
on a real host and a real mailbox is pending the items in `docs/status/BLOCKERS.md`.

## Known issues

- Private memory on the runner host: `composeRuntime` runs on the shared Postgres URL, so the
  runtime opens its own private index `<data>/memory/private.sqlite` under the runner's data
  directory and writes the canonical lesson files there too (ADR 0083, amendment of
  2026-10-25). The served human's private memory is then split between the PC and the runner
  (each learns its own lessons; neither sees the other's), and the runner's copy is unencrypted
  on the runner's disk rather than in the spec's "own encrypted cloud slot". Passing
  `privateIndexUrl: null` is not a fix: every private write on the runner would then fail with
  `MEMORY_SCOPE_VIOLATION` after the lesson file is written. Treat the runner's data directory
  as holding private memory (volume permissions, no sharing between humans' runners).
- A `{ target: "cloud" }` command from a human who has no cloud runner stays `pending` for
  ever (no runner owns it); the phone shows it as pending until the human cancels it. Refusing
  it at enqueue needs the state service to know which humans run a cloud runner (ADR 0041).
- Locking the vault cannot take the model credential back from the composed provider; the
  runner restarts (exit 75) to forget the key. The GitHub token read at compose time has the
  same lifetime.
- Resolved 2026-10-23 (ADR 0082): `composeRuntime` no longer picks the first human; the
  runner passes `identity.humanId` and the composed runtime, its caps, approvals and
  `/health` are the served human's. A runner on a store with several humans must name one
  (`FORERUNNER_RUNNER_HUMAN`) or it refuses to start.
- An email session whose agent is busy fails at once (the human is told the task waits for the
  next session) instead of queueing behind the running session.
- Several late hooks approvals in one inbox check share one start and only the first is named
  on `approvalRequestId` (ADR 0088): a background failure of that start is reported on the
  first row; the others keep the scheduler's answer (`started`) although nothing ran. The
  tasks stay `ready` and the answers stand, so the next session consumes them.
- Two runners for the same agent would both pass the handler's audit-row check for a brand-new
  message (email.md "Known issues"); run one runner per agent mailbox.
- The unlock card (ADR 0068) needs the runner's vault key on the answering device already:
  `cloud_runner_vault_key:<runner>` in the desktop's vault, `runner-vault-key-<runner>` in
  the phone's secure store. On the desktop `pnpm fr runner-key import <runner> <vault.key>`
  stores it (runtime.md, CLI table); the phone has no import screen yet, so a phone answers only
  once something wrote `runner-vault-key-<runner>` into its secure store. A device without the
  key shows the card read-only. One
  unlock against a real runner host has not been run (BLOCKERS S.12).

## The runner binds its own store's human (w8-own-devices, 2026-11-30, ADR 0123)

`resolveHuman` binds the store's one human with `ownStore: true`: the runner is deployed for its
owner's own store, so that human is its own. A desktop install pointed at someone else's store is
refused in words (`identity_foreign`); `FORERUNNER_RUNNER_HUMAN` still names the human when the
store holds more than one.

## The runner claims tasks as its own device (w8-own-devices fix-up, 2026-11-30, ADR 0123)

`composeRuntime({ claimDeviceId: device.id })`: every claim the runner makes names its `runner`
device row (`task.claimed_device`, migration 0011). The person's desktop runs as the same agent;
it can no longer renew, release or move a task the runner took after the desktop's claim lapsed,
and its run stops within one watch tick when it wakes (packages/runtime/test/claim-lost.test.ts).

## The tests' waits name what they saw (w8i-redo-tests, 2026-12-03)

W8i-rw-runnerwait: test/helpers.ts `waitFor` waited 5 s by default and failed with "waitFor:
nothing after 5000 ms", which named nothing; runner.test.ts's case at 1.25 (W8i-chf-sessiondefault)
and its neighbours, each waiting for a whole session on the system clock, ran out of it on a slow
Windows runner. The default is now 10 s (`WAIT_FOR_MS`, the round's rule for a wait on real work),
and the second argument may be `{ ms, stepMs, saw }`: when the wait gives up it says "waitFor:
nothing after 10000 ms; last seen: <what saw reads>". runner.test.ts's six waits for a session
pass `saw: sessionsSeen` (the agent's sessions with their statuses and the runner's counts). A
number as the second argument is still the limit: runner.integration.test.ts's kill case keeps its
2 s, a requirement rather than a wait on real work. Test: test/wait-for.test.ts (vitest's fake
clock), which failed before.

## A start's budget is the CHF set (w8j-start-truth, 2026-12-04)

A start that names a budget runs on the CHF it carries (`StartRequest.budgetChfMicro`; ADR 0008's
amendment of 2026-12-04): `runner.ts` builds the session's cap with `startBudgetAt` (from
`@forerunner/runtime/session/triggers`, the daemon's one helper) at `rt.chfPerUsd()` of the
moment the session starts, and passes the CHF to the session runner (`budgetCapChfMicro`, stored as
`session.budget_cap_chf_micro`, migration 0013). A start that names only USD runs on that USD as
before. `inbox-trigger.ts` passes the filing session's CHF figure with its USD when an approved
plan starts, so the plan's session runs on the CHF the filing session was set to. The daemon's
cases (real-daemon-*.test.ts "w8j-start-truth, wave 8") cover the helper; the runner's existing
start cases cover a start without a budget.

## Tasks run here use no skill, and the session log says so (skills-agents, 2026-12-05)

The cloud runner's session grant holds no skill (`grant()` sets no `allowedSkills`), and the
helpers plan keeps that grant as it is in this area (ADR 0124 amendment 2026-12-05, item 28).
So `runner.ts` gives its `LoopTaskExecutor` a skills port with `notHere: cloudNoSkillsLine`
(`@forerunner/runtime/skills/agents`): the executor resolves the specialist's set with the
daemon's one resolver (`resolveRunSkills` over `rt.skills.catalog`, the clone and the synced
switches and Use in) only to name it, gives the run no skill (no listing, no `use_skill`, no
`skills` artifact), and a run whose specialist has skills on gets one `task.skill_note` line:
"Tasks run on the cloud runner use no skill yet, so this run goes without release-notes; it is
used when tasks run on your computer." A specialist with none on gets no line. The Extensions
row's Used in line says " (not on the cloud runner yet)" when it names a specialist. Test:
`runner.test.ts` "cloud runner: tasks run here use no skill, and the session log says so"
(failed before: no line was written). Giving the runner the skills themselves (its grant, the
copy into its working folder) is left for a later area.

Since the project manager names a task's skills (`task.skills`, ADR 0124 amendment 2026-12-06),
the executor passes them as the port's `declared` set, and the runner's `forRun` hands its input
to `resolveRunSkillsFor` unchanged: the line names only the planned skills that are on for the
specialist ("so this run goes without release-notes"), and a task planned with none gets no
line. The run still loads none. The executor passes `task.skills_seen` as `seen` too (F20, ADR
0124 amendment 2026-12-10), which the runner's port also hands on unchanged: a skill switched on
for the specialist after the list was named is named in that line with the planned ones.

## Helpers are off here until they are checked here (helpers-core, HL-19, 2026-12-07, [ADR 0125](../decisions/0125-specialists-helpers.md))

The runner composes its own executor and grant, where a helper's containment (its copy, its
token's paths, the process stand-in for commands) is not yet proven by a case on the runner's
own composition. Until it is, no run here is offered `ask_helper`: it is in neither the runner's
grant nor any run's registry. The runner logs `CLOUD_HELPERS_OFF_LINE` once at start: "Helpers
are off on the cloud runner until they are checked there." Test: `runner.test.ts` (the line is
logged once and no run's tools hold `ask_helper`).

## The runner says no to helpers itself (helpers-visible, HL-22, 2026-12-07, [ADR 0125](../decisions/0125-specialists-helpers.md))

The daemon's composition now offers helpers by default, so the runner composes with
`helpers: { offered: false }` instead of relying on the old default: `rt.helpers.offered()` is
false, no plan line names a helper and no run here is offered `ask_helper` (HL-19 stands).
`runner.test.ts` "helpers-core (HL-19), helpers-visible (HL-22)" asserts it, and fails with the
explicit choice removed. A coder's prompt here reads its Helpers section as "Helpers are off for
you." (`withHelpersSection`).
