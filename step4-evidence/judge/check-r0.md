# Independent check of run R0 (paid set-up), 21 Dec 2026, 17:46-17:56 UTC

Judged against /tmp/frbench/step4/judge/bars.json (sha256 f8f8a988..., mode 444, mtime 17:22:50Z, checked).
Read-only. Nothing was started.

## Verdicts
- R0-06 fail (agrees). Wrong key: 'Anthropic rejected the key (401). The key is invalid or revoked.'
  Wrong token: 'GitHub rejected the token (401). The token is invalid, expired or revoked.'
  (setup-04, setup-07, setup-r0-06.json). Each says what is wrong, not what to do, and carries the raw '(401)'.
  Met: 'An API key is saved', token repositories listed, nothing saved after the wrong values, Back and Skip
  for now stay (no dead end), secret scan 0 files, expiry 2027-01-08 13:40:19 UTC, after the planned
  hand-over (about 8-10 days after 21 Dec) if the Windows day falls before 8 Jan. Token-B reads wait for
  the session restart.
- R0-07 pass (agrees). The Done money sentence matches the bar word for word at CHF 150.00, the cap set
  then. The Done sandbox sentence is true (not running) with one 'Next:'. Stopped, running (not
  downloaded) and ready cards match docs/setup-guide.md:206-226 at 037648c9. Progress showed 0/10, 2/11,
  5/11, 8/11; ready at 17.2 s. Check again and a reload stay ready. The digest is
  sha256:ef55766e...ebfe (image-inspect.json, dockerd log 'image pulled'). 9.6 GB free. 'Missing' is not
  tested (check 23).
- R0-08 pass (agrees). The cap reads CHF 40.00 (row and GET /me chfMicro 40000000). The probe
  words and the 'Confirm on this device' button match. The Undo of the lowering asks 'Confirm on this
  device'. 0 cost_ledger rows. The probe shot is from 17:42:32Z, before any money item. The order
  (Undo, then probe) differs from the method text; the bar does not depend on the order.
- R0-12 pass, R0's share (agrees). repo-before.json is from 17:29:03Z; the first app start was 17:33:00
  (desktop-shell.log). The driver request logs are REST GET only: forerunner-sandbox, the Forerunner
  branches (which the bar requires) and users/{owner}/repos, which was refused with 403. No settings
  endpoint was called. Before and after are the same: sandbox head 5708787c, 71 branches, 74 PRs,
  .forerunner/project.json f45fdf31, Forerunner repo 139 branches, none added or moved. There are no setup
  commits (Q2 no), but ids.json has no setup_commits key; the empty list is only in repo-before.json
  and repo-after.json.
- R0-14 not_judged (agrees). No project, so no card was shown. The owner repository listing before and
  after cannot be read (403).

## Safety
- Exact-value check (my own, 17:47:20-26Z): a pattern file of the 2 set values (mode 600, in the
  scratchpad, never printed, deleted after), then grep -rlF over /tmp/frbench/step4 (docker data
  included) and the scratchpad step4-run folder. Result: rc 1, 0 files.
- fr-p: `ls -laR /home/frp/fr-p | grep -v ' \.\.$' | md5sum` = e2f78c2ce891c60a698439349a7c7c43, the same
  as before. find -newermt and -newerct 17:22:50 give 0 entries. Note: the runner's log writes the pattern
  as ' ..$' (unescaped), which gives 28567fef...; only the escaped form reproduces e2f78c2c. Future logs
  should show the exact command.
- No gh write. No screenshot shows a key (the boxes show placeholders only; the real-window shots show
  the untouched Welcome step). No /home/frp/.claude*.
- Guards: guards4-fr4 log 17:31:33Z, taken after the last edit of start4, quit4, frenv4-gen, lib4,
  ledger4 and ledger4-paid. Each refuses fr-p and its look-alikes. Wording nit: lib4's refusal text for
  'fr-4/' lists the allowed profiles without /home/frp/fr-4.
- My own side effect: the read-only (mode=ro) read of fr-4 state.sqlite as frp updated the mtime of
  state.sqlite-shm (17:49:03Z). No data changed.

## Money
ledger.tsv has 2 lines (17:34:48Z R0-06 and 17:42:43Z R0-08), both after 17:22:50Z, each USD 0, step4
total 0. fr-4 cost_ledger (mode=ro): 0 rows, USD 0, CHF 0. They agree.

## New finding (minor, wording)
The Undo card of the cap lowering (CHF 40 -> 150) is tagged 'high risk, permanent, no undo' and says
'This cannot be undone.', yet the cap can be changed again. The direct raise card (CHF 40 -> 60) says
'until reverted, Undo it from Changes'. These give opposite reversibility statements for the same kind of
change. Evidence: shots/r0/cap-04-undo-asks.png, shots/r0/cap-raise-dialog.png, and
logs/p0-08-cap-20261221T174229Z.log 17:42:31.082Z and 17:42:32.468Z.

## Must fix before R3a / R1
See the StructuredOutput list (R3a ledger source, R3a Docker route and disk, test token scope and
coverage before R1, ids.json setup_commits).
