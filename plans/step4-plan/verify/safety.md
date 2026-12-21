# Step 4 plan: safety, rules and honesty check

Code at head a08c9618. Read only. No model calls. Keys and tokens checked only with test -n; no values were read or printed.

## Environment (names only)

- Set: FORERUNNER_ANTHROPIC_API_KEY, FORERUNNER_TEST_GITHUB_TOKEN, GH_TOKEN, GITHUB_TOKEN, ANTHROPIC_BASE_URL.
- Not set: FORERUNNER_ANTHROPIC_KEY, ANTHROPIC_API_KEY.
- ANTHROPIC_BASE_URL is today the default Anthropic host, not a loopback address. GH_TOKEN and GITHUB_TOKEN hold the proxy's placeholder word (status note of 6 Dec).
- /home/frp/fr-p and /home/frp/kite-skills exist. /root/.gitconfig has no credential helper and there is no /root/.git-credentials.

## Check 1: methods against the hard rules and AGENTS.md

### Must fix

1. R0-02 deletes /home/frp/fr-p. The hard rule says real project data under /home/frp/fr-p is read only. Step P's plan said "/home/frp, vault included, is deleted at the end", but the current rule replaces it. The vault there likely holds the live key and token: the 10 Dec 04:30 correction says the token did not expire. Fix: leave fr-p as it is, and ask the owner in a new question whether its vault may be deleted. Narrow R7-03's bar "No vault.* file exists under /home/frp" to the step 4 profiles (fr-4, fr-4b, fr-4-rehearsal, fr-4-nokey, the AppImage profile and the scratch profile).
2. Pushes to forerunner-sandbox main. Q2's default "Yes, as step P did" is false. Step P asked the owner, got no answer, and used the no-push route: status-notes 10 Dec 04:40 and 05:33, stepP/findings.md line 10, skills from /home/frp/kite-skills, and L-07 says step P's push to main "was refused". Q2 lists only the skills files. The writes that depend on Q2 are:
   - .claude/skills (R0-12, R1)
   - docs/runbook.md committed to main (R1)
   - hooks-site/ (R4-02)
   - committed links, which X-04 says need a git push, not REST (R4-04)
   - the U-108 set-up (R4-03)
   - the LFS .gitattributes
   - CON.txt and readme.md (R6-W14)
   - the long-path branch (R6-W05)
   - the large files of U-110 step 9
   R7-03 does not say how set-up commits are removed. Fix: default No. Prefer the seed branch step4-seed-date (L-07). If the owner says yes, list every write, and remove each one with a new deleting commit through the contents API, never with a force-push or a history rewrite.
3. Public backups. The Forerunner repo is public, and backup-plan-files.sh pushes /tmp/frbench to a public branch at check-ins. The script prunes stepP/{docker,profile,dl,ui-dist,logs}, but it does not prune step4/docker, step4/profile (Chromium profile; lib.cjs puts the daemonToken into the page), step4/api, step4/ledger, step4/judge/dl, ids.json or any state.sqlite copy. The 6 Dec precedent: gitleaks found 542 findings in that branch (daemon tokens in bench.json, stand-in tokens in githost.json). The plan never says the repo is public and never mentions this backup. Fix: before R0, add ./step4 (or at least the folders above) to the script's prunes. Keep the daily state.sqlite copy outside /tmp/frbench. Write "the Forerunner repo is public" in R0-11.
4. The secret scan is too weak. R0-06 uses grep -rlE 'sk-ant-|github_pat_|ghp_'. This misses gho_, ghu_, ghs_, ghr_, JWTs, daemon tokens and exact values. The repo already has scripts/secret-scan.mjs (PATTERNS at lines 9-26). Fix: run node scripts/secret-scan.mjs on the folder, plus an exact-value grep -rlF -f using a pattern file made from the environment (as backup-plan-files.sh does; delete the pattern file afterwards). Run it before every backup or copy, not only once a day. PNG files cannot be scanned, so keep the rule "no screenshot while a secret box may hold a value".
5. Windows changes without approval. The hard rule asks for the owner's approval of each change to his PC. Route A lists the owner's clicks, but there is no list of changes for him to approve. Q9 covers only the firewall Cancel, Podman and a standard account. The changes are:
   - uninstalling his Forerunner (R6-W01)
   - renaming %APPDATA%\forerunner and %LOCALAPPDATA%\forerunner (R6-W01)
   - possibly overwriting his Credential Manager entries forerunner and forerunner-profile; a separate profile was "Declined" in changes_after_review
   - the per-machine MSI
   - the power setting
   - portable Node and drivers in C:\FrTest
   - the DevTools port 9333 (devtools.rs says this port is for CI and development only)
   - subst X: (R6-W04)
   - a folder in his OneDrive (R6-W19)
   - the firewall Allow (R6-W10)
   - Podman
   - switching Docker to Windows containers (R6-W07)
   - the reinstall cycle (R6-W13)
   - a standard user (R6-W18)
   Fix: an R6-W00 item that lists each change, asks for a yes or no on each, says how each is undone, and records the answer before R6-W01.
6. The owner's real ~/.gitconfig. R4-03 and R5c-19 steps 9-10 are "owner only ... the owner's global git config, on the Windows PC". U-108 steps 9-10 run git config --global url.insteadOf and an includeIf. The hard rule says never change the person's real ~/.gitconfig. Steps 3-4 create and rename repositories, which is also forbidden. R5c-19's platform field still lists Windows for steps 7, 9 and 10, but its method says step 1 only. Fix: mark steps 3-4 and 9-10 as not tried in step 4, give the reason, and set R5c-19's platform to linux.
7. Repository-creation cards. repo-create.ts:36-46 and :517 put a "Create the repository" / "Not now" card in the Inbox for a project with no repository. github.ts:637-652 then POSTs to /user/repos. Projects C and the local projects have no repository. The plan has no rule for this card (a grep for "Create the repository" and "Not now" finds nothing). If the driver answered yes, a real repository would be created on the test account. Fix: add a plan rule that the driver always answers "Not now", and a judge check that the driver and API logs show no POST to /user/repos or /orgs/*/repos.
8. R6-22 and Q3. Adding a second GitHub account to forerunner-sandbox needs a collaborator invitation. That is a repository settings change. Fix: Q3 says that only the owner adds the collaborator, in GitHub himself. The session never does.

### Should fix

- R0-06 and L-05 read the token's expiry with curl -sI through HTTPS_PROXY. Through the agent proxy, the expiry header belongs to the proxy's own credential, which has an 8-hour expiry. This is the 10 Dec mistake. L-05's why_at_risk says "The test token expired during step P (10 Dec 04:25:50)", which the 10 Dec 04:30 correction refutes. Fix: read the expiry with a direct call (curl --noproxy '*', the token sent on stdin with -H @-), and correct L-05.
- The tests/live commands for calibration (R3a-01/02/04/06) put the key in FORERUNNER_ANTHROPIC_KEY but do not set FORERUNNER_ANTHROPIC_API. harness.ts:264 sets baseURL only when FORERUNNER_ANTHROPIC_API is set. Otherwise the SDK reads ANTHROPIC_BASE_URL from the environment (client.js line 102). So the key goes wherever ANTHROPIC_BASE_URL points. Today that is the default host, but the variable is set and could change. cli/main.ts:665-670 avoids this for bench-live. Fix: put env -u ANTHROPIC_BASE_URL in front, or set FORERUNNER_ANTHROPIC_API=https://api.anthropic.com.
- The token goes to github.com for anthropics/skills. sources.ts:38 makes anthropics/skills the default source. source-git.ts:250-262 (tokenFor) gives the person's token to any clone on the token-home origin, which is github.com (source-git.ts:60-73, compose.ts:3712-3721). R0-09 and R5c-15 (Find skills) therefore send FORERUNNER_TEST_GITHUB_TOKEN to github.com to read a public repository. That touches "use the test token only on forerunner-sandbox". The access is read only and GitHub scopes the token, but the owner should know. Fix: say this in Q2 or in a new note, or run Find skills on the fr-4-nokey profile with no token.
- R0-12's bar checks only the driver's request log. frp's git pushes go through the agent proxy, which has the public Forerunner repo attached. The proxy uses its own credential, so the test token's one-repository scope does not protect anything there. R0-12's "with the test token" is probably false for git pushes through the proxy. Fix: list the branches of the Forerunner repo and of forerunner-sandbox with REST before and after each run, and treat any new branch on the Forerunner repo as a stop.
- R7-01 independence. The judge gets logs/, which holds the driver's "finding" lines. Fix: give the judge raw logs with the finding lines removed. Also record the sha256 of bars.json somewhere outside the container before the first paid call (the owner's page or a backup ref), because an mtime is weak evidence.
- R4-03 step 5 pushes git push origin HEAD:main on the sandbox. Fix: state the clean-up if the push succeeds: a revert commit, never a force-push. Record the push as a finding.
- R7-03 versus R0's stop rule on step P's docker data. R0 says "free step P's docker data first" when less than 8 GB is free. R7-03 says "only with the owner's OK". Fix: the R0 stop rule also asks the owner first. Until he answers, stop and do not delete.
- R5c-18's platform lists Android (the owner's phone), but its method says phone steps are not in step 4. Fix: linux only.
- R5c-07's UNSURE says "Step P worked through the agent proxy, which suggests yes". Refuted: packages/ has no ProxyAgent, EnvHttpProxyAgent or setGlobalDispatcher, and step P's own plan says the daemon's API calls go direct. A tarpit HTTPS_PROXY would not slow a REST merge. Fix: correct the UNSURE, and test the tarpit on git (git honours HTTPS_PROXY) or on the sandbox egress proxy.

### Confirmed

- The env -i allowlist (FRENV) keeps ANTHROPIC_BASE_URL, GH_TOKEN and GITHUB_TOKEN out of the installed app. Agent processes also lose them through scrubEnv (sdk.ts:1563-1590, sandbox/process.ts:71).
- R6-W02: the owner types the key and token himself. cmdkey and findstr show names only.
- /home/frp/fr-4b (R2-05 fallback) is a new folder and does not touch fr-p. It is allowed if R7-03 deletes it.
- The plan stops only its own processes (the private dockerd, Xvfb :99 and the daemon of the step 4 profile).

## Check 2: evidence plan and judges

- Secret scan before saving: partly. It runs daily, it is weak (see must 4), and it does not cover the public backup (see must 3).
- Judges (R7-01): partly. The bars are written first (R0-05), the judge is separate, and a refuter checks each defect. But:
  - R4-05, R5c-06 and R5c-13 write their bars into bars.json during the run, after money has been spent. That breaks "bars.json older than the first ledger row".
  - R3a-03's S4 bar is a draft until Q11 is answered.
  - The judge sees the driver's finding lines.

## Check 3: questions

- Q1 (the Windows window), Q3 (the second account), Q4 (the subscription), Q6 (a workflow file, default no), Q7 (the rate limit, default no), Q8 (voice) and Q10 (the date): real decisions with safe defaults.
- Q2: the default is unsafe, and its claim about step P is false (see must 2).
- Q5 ("how far may step 4 go", default USD 85) partly asks again what the owner answered on 20 Dec: cap USD 73, "more when needed". Fix: turn Q5 into information. At USD 73, stop the work that may be cut and tell the owner. After that, tell him again at each further USD 10.
- Q9 is too narrow (see must 5).
- Q11 (is a critic-only skill guidance only) is a real owner decision. Today the session decided it in F24-B fixup 3, not the owner.
- The plan does not ask again about walks on Linux and Windows only, or about the 9 Dec usability rule.
- Missing questions: may the vault in fr-p be deleted (must 1), and the Windows change list (must 5).

## Check 4: money before bars, pushes to a real person's repository

- R4-05, R5c-06, R5c-13 and R3a-03 S4 (see check 2). Fix: do the reads in R0-05, so that bars.json is complete before the first paid call. Run S4 only after Q11 is answered.
- No step pushes to a real person's repository on purpose. The risks are:
  - pushes to the public Forerunner repo through the agent proxy (should R0-12)
  - repository-creation cards (must 7)
  - the owner's global git config on Windows (must 6)

## Product findings

- The skills reader gives the person's token to every github.com source, including the public anthropics/skills (source-git.ts:250-262, sources.ts:38). Rough edge: GitHub scopes the token, but a fine-grained token for one repository is sent to unrelated public repositories.
- tests/live honours ANTHROPIC_BASE_URL from the environment (harness.ts:264). Rough edge in a test harness, not in the product.
