# Verify step-4 plan: Windows part (R6, windows section, routes A/B/C, Q1, Q4, Q8, Q9)

Code at head a08c9618. Read only. No model calls, no keys read, nothing changed in the repo, /tmp/frbench or /home/frp.

## Checks run

- `gh api repos/<owner>/Forerunner`: private false, visibility public. The repo is PUBLIC (confirmed).
- Run 50646573290: success at head a08c9618, created 2026-12-20 15:53Z. Artifacts desktop-windows-latest (193 MB), desktop-ubuntu-22.04 and desktop-window-check; they expire 2027-03-20.
- Window job at head: 16:13:02 to 16:15:18, about 2.3 min. Run 41495902701 window job: 18:17:11 to 18:20:40 = 3.5 min, not the "2.48 minutes" the plan says.
- list_computer_folders: {"folders":[],"cannot_be_used":[]}. Nothing is shared yet (the plan's fact holds).

## 1. Route A technical claims

- devtools.rs:18 `DEVTOOLS_PORT_ENV = "FORERUNNER_WEBVIEW_DEVTOOLS_PORT"`. lib.rs:190 calls `devtools::resolve(&ProcessEnv, cfg!(windows))` with no cfg(debug_assertions) or feature gate. env.rs ProcessEnv = std::env::var. So ANY build of this code opens the port when the variable is set: release-profile MSI or test build alike. Only ports 1024-65535. It also turns off CalculateNativeWinOcclusion and adds msSmartScreenProtection to the disabled features (browser_args).
- git: devtools.rs came in with ab80c537 on 2026-11-02. It is NOT in v1.0.4 (d938d489, 2026-10-30). The released 1.0.4 MSI cannot be driven over CDP. The owner must install the CI artifact desktop-windows-latest of run 50646573290. desktop.yml: the window job installs build-windows-latest with `msiexec /qn` and drives it; the installers job renames build-* to desktop-*. So desktop-windows-latest is the exact MSI that CI drove at head. W-13's older version cannot be driven by CDP (owner by hand only).
- lib.rs:155 single instance (tauri-plugin-single-instance =2.5.0); windows.rs:373-379 second_launch only shows the existing window. A second launch that has the variable set is silently ignored when the app is already running (tray, autostart). The driver must check that desktop-shell.log has "WebView2 DevTools on port" and that the port is LISTENING before it attaches.
- Port 9333 is fixed in the plan. desktop-window-check.mjs freePort has a comment about Hyper-V/WinNAT excluded port ranges; Docker Desktop on Hyper-V/WSL2 reserves ranges. Add `netsh interface ipv4 show excludedportrange protocol=tcp` before choosing a port.
- desktop-window-check.mjs --attach (48-53) is REFUTED as "only attaches". --attach skips only the shell hand-off checks. It then runs the SAME fixed journey: it clicks "Set up later" (:1847), creates a project with the brief "A page that shows a random quote" (:1856-1868), presses "Approve and start" (:1897) and runs the session to its end. Against a real-model install this spends real money, skips setup and creates a stray project. Never run it against the step-4 install. Per-item drivers import only listTargets/connectPage from apps/mobile/e2e/cdp.mjs (no dependencies; needs Node 22's global WebSocket) and webview-console.mjs.
- Node: build-runtime-payload.mjs bundles the build machine's process.execPath (CI Node 22) as runtime\node\node.exe. Copying that node.exe to C:\FrTest\drive is enough; no portable Node download is needed. But then a second node.exe runs on the PC: W-12's `tasklist ... node.exe /v` cannot tell the daemon from the driver. Use PowerShell `Get-Process node | Select Id,Path` (the daemon's path is under Program Files\Forerunner\runtime\node).
- Remote Control facts. Only this session's own tool descriptions support them: commands and file tools run on the computer; one folder at a time; tied to the first computer; not the home folder or a hidden folder; some Windows app versions cannot serve a folder; never poll an offline machine. Long commands (more than 3-4 minutes), GUI programs that outlive their command, a visible desktop, Git Bash or PowerShell as the shell: all UNVERIFIED. The 10-minute go/no-go is their check. PROGRESS 25 Oct (about lines 338-343): the Claude desktop app's LINUX shell on the PC could not reach GitHub and killed processes after 3 minutes. That is a warning, not proof about Remote Control.
- Go/no-go fixes:
  - The 4-minute ping test needs the Bash tool timeout set to at least 300000 ms. The default is 120000 ms, so the test would fail falsely.
  - Notepad: tasklist shows that the process exists, not that it is on the owner's desktop session. The owner must say the window is visible.
  - If the shell is Git Bash (MSYS), path conversion mangles `/fi`, `/list`, `/a /x` and `dst=/work`. Set MSYS_NO_PATHCONV=1, or run `cmd //c` or `powershell -File x.ps1`. W-08's probe should be a .ps1 file.
- Owner time 40-60 minutes understates it. The owner is on call for 4-6 hours for UAC, the firewall prompt, SmartScreen, screenshots, toasts and "is it visible" questions.

## 2. Data, saved key and restore (R6-W01 set-up, R7-03)

MAJOR. The rename route does not give a fresh install.
- Vault: compose.ts:2020 `openVault({ profile: config?.profile ?? "default", env })`; keyring.ts keyringServiceName gives "forerunner-<profile>". The shell (src/*.rs) never touches the vault. With the folders renamed there is no config.json, so the profile is "default" and the service is "forerunner-default": the SAME Credential Manager entries as the owner's 1.0.4 (same code there).
- routes.ts:138-200: credentialsIn uses vault.has; `showAssistant: !complete && !config?.setupAcknowledgedAt`. The owner's saved key and token are found, so complete=true and the setup assistant does NOT show. W-01's bar "setup assistant shows within 60 s" fails for a test-design reason. The test then runs on the owner's own key and token.
- If the owner types the test token or key, it OVERWRITES their own entries (same names). R7-03's cmdkey name comparison cannot see a replacement, because the names stay the same. W-02's "entries starting with forerunner exist" passes trivially, because the owner's entries already exist.
- Q4's subscription token would land in forerunner-default too.
- Starts that the session does not control (Start menu, fr: deep link, a click on a toast, the MSI's relaunch, autostart) use the default folders. With the test build installed, that opens the owner's real data (if renamed back early) or a fresh default set. If the owner's data is opened by the test build, migrations 0007-0016 run (all added after v1.0.4), and migrate() (packages/state/src/migrations/index.ts:113-136) has no downgrade guard. Going back to 1.0.4 then runs old code on a newer schema.

Safer route (a separate data folder and vault profile; the owner's data and key are never moved):
- FORERUNNER_HOME overrides config, data, cache, logs, worktrees and runtime in the shell (dirs.rs:130) and the runtime (paths.ts). The daemon inherits it (supervisor.rs:120-185 does not clear the environment). The CI window job at head proves it with `--home "<temp>\fr window\Zürich home"`. setup-guide.md:342-361 documents it. UI localStorage is per install id (storage.ts) and window state is per config dir (window_state.rs), so two homes are designed for.
- Set FORERUNNER_HOME=C:\FrTest\home as a user environment variable (setx) for the length of the Windows run, so every start uses the test home. Undo in R7-03: `reg delete HKCU\Environment /v FORERUNNER_HOME /f`, then sign out and back in (or restart Explorer).
- Pre-seed C:\FrTest\home\config\config.json as {"version":1,"profile":"step4"}. Then keys go to "forerunner-step4" (readConfig wizard.ts:199-207 accepts a partial file; runSetup :251 keeps existing.profile; compose reads with ?. and defaults; showAssistant still true because setupAcknowledgedAt is unset). This is a DRAFT: check it free in R0 on Linux with a throwaway FORERUNNER_HOME and FORERUNNER_VAULT_BACKEND=file (the assistant shows; the saved name carries step4). Do the same for C:\FrTest\nogit-home in W-03.
- Fallback: FORERUNNER_VAULT_BACKEND=file in the test home, with W-02 (Credential Manager) recorded as not tried.
- W-02's bar becomes: entries for forerunner-step4 exist; the forerunner-default entries are unchanged (same names and count as cred-names-before.txt).
- R7-03 becomes: `cmdkey /delete` of the forerunner-step4 entries only; remove FORERUNNER_HOME; reinstall the build the owner ran before.
- Still back up first: copy %APPDATA%\forerunner and %LOCALAPPDATA%\forerunner (a copy, not a rename) and record `cmdkey /list` names.
- Ask the owner which build is installed now. Test builds and the release both say 1.0.4 (release.md:320-337, setup-guide.md:389-412), so record the sha256 of Forerunner.exe. Reinstall that MSI in R7-03, or keep the test build only if the owner says yes.
- This refutes changes_after_review's reason for declining FORERUNNER_HOME ("every start would need a launcher"). A user variable needs no launcher, and the plan already uses FORERUNNER_HOME in W-03. "Not the fresh-install path a person meets" applies more to the rename route, which reuses the saved credentials.
- If the owner refuses any variable: then the plan must ask explicitly, back up first, and have the owner remove the forerunner-default entries (after noting their names) so the assistant shows. The owner retypes their own key after R7-03. This needs the owner's explicit yes.

## 3. Route B

- Logs public: confirmed (the repo is public).
- Key needs a repository secret, which is an owner-only settings change: confirmed by the hard rule ("never change any repository's settings") and by PROGRESS 25 Oct (the cloud workspace cannot set Actions secrets). Partly: build-item.yml:110 reads secrets.ANTHROPIC_API_KEY, so a secret may already exist (unknown). Using it would still need a new workflow on the default branch (a write to GitHub).
- Hosted Windows runners cannot run Linux containers: confirmed (UPDATE-LOG 1891-1912 "CI has no Windows engine"; steps 13-15 are Windows-only proof).
- No tray, toasts or SmartScreen as a person sees them: confirmed in substance (msiexec /qn, admin runner, no Mark of the Web). The tray and toasts exist but no person sees them.
- Run 41495902701 "passed in 2.48 minutes": wrong, 3.5 minutes (2.3 at head). Nit.
- Recommendation "not recommended": agree.

## 4. Route C

- Go/no-go "1-probe.cmd prints done and probe.log has three non-zero results" is wrong. Three non-zero results is W-08's PASS bar (the writes are refused). A W-08 failure (zeros, i.e. writes allowed: a security finding) would read as "route C does not work". Use: "probe.log has three numeric exit codes and a docker version line".
- The must-have list omits R6-W16, which totals.never_cut lists ("the money stop seen on Windows").
- Time estimate 60-90 minutes for the must-have set is optimistic. Count: MSI install plus UAC; Docker Desktop checks and switching to Windows containers and back (W-07 step 2); the 637 MB runner download if not already pulled; full-review tasks (minutes each); W-13's release reinstall and upgrade; W-12 close and tray steps; W-15; W-16 waiting for the cap to bind; screenshots. My estimate is about 150-200 minutes for the must-have set plus W-16, and 5-7 hours for all items.
- What it covers: W-08 (fully, by launcher, USD 0), W-01, W-02, W-03, W-07, W-12, W-13, W-15, and W-16 with weaker evidence (Costs screenshots instead of the model-call log). It cannot cover W-09 steps 13-15 as exact proof without logs.

## 5. Which Windows items the owner's step-4 definition needs

- The binding step-4 MUSTs: task budget stop, monthly cap stop, calibration of critic 1.7.0, project-manager 1.2.0, coder 1.2.0 and tester 1.3.0, and a real model reading GIT_READ_ONLY_BRIEF_LINE. None of these needs Windows. The money stops are seen on Linux (R2-01, R2-05). Calibration does not depend on the platform. GIT_READ_ONLY_BRIEF_LINE goes into every brief on every OS (executor.ts:702, 714-715) and is read on Linux R1/R3b/R4.
- Windows comes from the general "test on Linux and Windows" instruction and the 9 Dec plan step 5 (NEXT-SESSION 767-841). The owner walks G items 1-6 at hand-over (1778-1785).
- Highest value on Windows: W-08 (USD 0; U-114 .GIT/GIT~1 protection is only proven on Windows), W-01 and W-02 (fresh install and Credential Manager), W-03 (no git), W-07 (Docker Desktop sandbox), W-12 (close, tray, first-close words; tray.rs:50-65, actions.rs:551-555, windows.rs:416-417 confirmed), W-14, and W-16 (toast and tray words when money stops).
- Nice to have: W-09's GIT_READ_ONLY reading on Docker Desktop (the same model reading as Linux), W-15 (the owner walks G 1-5 at hand-over anyway), W-17 (no Git Bash mention anywhere: confirmed), W-18, W-19, R6-20 (pinIssue is GraphQL, github-graphql.ts:125), R6-21, R6-22.
- totals.never_cut says R6-W08 is "always run". That is false if Q1 is never answered. Say "never cut once the PC is connected".
- Default if the PC is never connected: Q1's default (Windows waits and is listed as not done) is honest. Add: the hand-over says (a) U-114's Windows .GIT/GIT~1 protection has not been seen on a real Windows PC with a container engine, and the guide must not claim it; (b) the money stops were seen only on Linux; (c) U-024 Windows voice stays open.

## 6. Other items

- Run R6 money: stop_at_usd 10.96 (gen_plan.py:838 = 1.5 x 7.31) conflicts with the stop "Windows spend reaches USD 10". Mandatory 7.31 plus optional 4.25 = 11.56, which is over 10. Set stop_at_usd 10.00; run optional items only while room is left; R6-22 (USD 3) does not fit after the rest. The app's own cap of CHF 12 is about USD 15 (80% = CHF 9.60, about USD 12); it is a different stop from the plan's USD 10. Add spend from the nogit-home instance (W-03) to the Windows total; it has its own Costs screen.
- R6-21: uses a second shared folder C:\fr-step4, but only one folder can be attached at a time; use a subfolder of C:\FrTest. It puts .env.build with the key inside the shared folder, against the map's safety note (the session's file tools could read it). Keep the key outside the shared folder; the owner types it into the app. It also calls the launcher route "Route B"; it is Route C.
- W-07/W-08: the owner's 1.0.4 may already have pulled ghcr.io/<owner>/forerunner-runner:1.0.4 (runnerImageFor: version tag, fallback :latest; the test build is also 1.0.4). Then "Download the sandbox" will not be seen in W-07 unless the image is removed first (a PC change; ask). W-08 step 2 `docker images --filter label=forerunner.sandbox` finds nothing: the label "forerunner.sandbox=1" is on containers (container.ts:222-240), not on the image (no Dockerfile has that LABEL). Use `docker image ls ghcr.io/<owner>/forerunner-runner`. W-08 runs before the install, so the image may be missing: `docker pull` it (needs the owner's yes) or run the probe with busybox first and the real image after W-07.
- W-03: its "unsure: FORERUNNER_HOME likely honoured" is confirmed (dirs.rs:130, supervisor env inheritance, CI window job).
- W-02: "splits long values at 1024 characters" confirmed (keyring.ts:19 KEYRING_CHUNK_CHARS = 1024; security.md:596).
- Q8: "why: Windows voice was last checked on a real device earlier (S4-72, U-024)" misleads. The last real Windows voice check (U-024, 1.0.4, 31 Oct) FAILED, and fix fe6bdcc was never tried on Windows (UPDATE-LOG 276-310, still open).
- Q9 is incomplete as a list of PC changes. List each with its undo in R7-03: sleep setting; Remote Control on and the shared folder; Docker Desktop switched to Windows containers (W-07 step 2) and back; Focus/Do Not Disturb (W-12); `subst X:` (W-04, undo `subst X: /D`); firewall rule removal (W-10) and re-adding; Podman install; a standard account; FORERUNNER_* user variables; Credential Manager entries; uninstall and reinstall of Forerunner; removing the runner image; C:\FrTest itself.
- Q1: add which build is installed now (sha256) and approval of the full list of PC changes.

## Product findings

- docs/maintainers/security.md:49-90 says the Windows Credential Manager service is `forerunner`. With profile "default" it is `forerunner-default` (keyring.ts keyringServiceName). A docs rough edge for a person who looks in Credential Manager.
- packages/state/src/migrations/index.ts:113-136: no downgrade guard. setup-guide.md:409 says "To go back, install the released MSI over it" after a test build that may have run migrations 0007-0016. 1.0.4 then opens a newer schema with no warning. Not verified harmful; possibly misleading.
- No forerunner.sandbox label on the runner image: not a fault (the label is on containers).
