# Generator for the step 4 test plan (plan.json and plan.md).
# Reads the six readers' maps in this folder; writes only into this folder.
import json, os, re, sys
from collections import OrderedDict

HERE = os.path.dirname(os.path.abspath(__file__))
MAPS = {}
for name in ["inventory", "appchecks", "calibration", "driver", "rechecks", "windows"]:
    with open(os.path.join(HERE, f"map-{name}.json")) as f:
        MAPS[name] = json.load(f)

SRC = {}
SRC_FILE = {}
for name, d in MAPS.items():
    for it in d["items"]:
        SRC[it["id"]] = it
        SRC_FILE[it["id"]] = f"map-{name}.json"

def fix(text):
    """Correct readers' text where it conflicts with the environment facts."""
    if not isinstance(text, str):
        return text
    text = text.replace('FORERUNNER_ANTHROPIC_KEY="$ANTHROPIC_API_KEY"',
                        'FORERUNNER_ANTHROPIC_KEY="$FORERUNNER_ANTHROPIC_API_KEY"')
    text = text.replace("<scratchpad>/step4/", "/tmp/frbench/step4/")
    return text

HEAD = "a08c96180b6100f772b38f79de745bc7de1b0ddf"
DESKTOP_RUN = "50646573290"
CI_RUN = "50646573095"

ITEMS = []

def add(**kw):
    kw.setdefault("covers", [])
    kw.setdefault("from", [])
    kw.setdefault("never_cut", False)
    kw.setdefault("optional", False)
    kw.setdefault("cut_rank", None)
    kw.setdefault("unsure", "")
    kw.setdefault("sources", [])
    kw.setdefault("conditional", "")
    for f in ["method", "bar", "why_at_risk", "evidence", "unsure"]:
        kw[f] = fix(kw.get(f, ""))
    ITEMS.append(kw)
    return kw

def reuse(pid, run, sid, prefix="", **over):
    s = SRC[sid]
    method = s["method"]
    if prefix:
        method = prefix + "\n\nSource steps (" + SRC_FILE[sid] + " " + sid + "): " + method
    kw = dict(
        id=pid, run=run, area=s.get("area", ""), feature=s["feature"],
        why_at_risk=s["why_at_risk"], method=method, bar=s["bar"],
        evidence=s["evidence"], platform=", ".join(s["platforms"]) if isinstance(s["platforms"], list) else s["platforms"],
        status=("firm" if s.get("confidence") == "firm" else "draft"),
        unsure=s.get("unsure", ""), sources=list(s.get("sources", [])) + [SRC_FILE[sid] + " " + sid],
        cost_basis=str(s.get("cost_usd_estimate", "")),
    )
    kw["from"] = [sid]
    kw.update(over)
    return add(**kw)

# ---------------------------------------------------------------- R0 readiness
add(id="R0-01", run="R0", area="Readiness", feature="The right build, installed and proven to be the tested commit",
    why_at_risk="Step P had to prove that the installed app was the commit under test; a stale install would make every result worthless (map-driver.json L-01, L-02).",
    method=f"As L-01 and L-02. Commit {HEAD}. Desktop app run {DESKTOP_RUN} (conclusion success, head_sha equal to the commit, created 2026-12-20T15:53:03Z; CI run {CI_RUN} also success; all check runs on the commit passed, read with gh api repos/{{owner}}/Forerunner/commits/{HEAD}/check-runs on 20 Dec). REST only (GraphQL is refused). Download artifacts desktop-ubuntu-22.04 and desktop-windows-latest (never a build-* artifact) into new empty folders /tmp/frbench/step4/dl/{DESKTOP_RUN}/<name>/, unzip there, run nothing from inside. sha256 of .deb, .AppImage and .msi into /tmp/frbench/step4/ids.json. apt purge the old forerunner package, install the new .deb. Identity: grep -c 'Use git only to read' in the installed runtime under /usr/lib/Forerunner/runtime (the text of GIT_READ_ONLY_BRIEF_LINE, packages/runtime/src/session/executor.ts:714-715) must be at least 1, and diff -r of the installed runtime sources against git archive {HEAD} must show only the generated files L-02 names. Then the installed self-test and fr doctor.",
    bar="ids.json holds the commit, run id, head_sha, conclusion 'success', artifact names and ids, and three sha256 values. The brief line is in the installed runtime. The self-test shows no false note. fr doctor reports no failed item. At least 8 GB of disk free after the download.",
    evidence="ids.json; logs/install-*.log; selftest screenshot; fr doctor output.",
    cost_usd=0, cost_range="0", cost_basis="no model call", platform="linux", status="firm",
    covers=["S4-02"], **{"from": ["L-01", "L-02"]},
    sources=["map-driver.json L-01, L-02", "packages/runtime/src/session/executor.ts:714-715", "docs/setup-guide.md:75-88"])

reuse("R0-02", "R0", "L-03", prefix="Delete /home/frp/fr-p first (it still holds step P's vault with the old key and token; step P's approved plan says to delete it). Keep step P's docker data unless free disk falls under 8 GB.",
      cost_usd=0, cost_range="0")

reuse("R0-03", "R0", "L-04", cost_usd=0, cost_range="0")
reuse("R0-04", "R0", "L-12", cost_usd=0, cost_range="0")

add(id="R0-05", run="R0", area="Readiness", feature="Pass marks written down before any money is spent",
    why_at_risk="A bar written after the run bends to the result. The owner asked for bars set beforehand and judged at what a person sees.",
    method="Write /tmp/frbench/step4/judge/bars.json from plan.json: for every item id, its bar text, its evidence paths and the platform. Record the file's sha256 and mtime in ids.json, then commit nothing. The first paid call of step 4 must come after this mtime (checked by R7-01 from the ledger's first row time).",
    bar="bars.json exists, lists every item in this plan, and its time is earlier than the first ledger row of step 4.",
    evidence="judge/bars.json, its sha256 in ids.json, ledger.tsv first row.",
    cost_usd=0, cost_range="0", cost_basis="no model call", platform="linux", status="firm",
    **{"from": ["L-10"]}, sources=["map-driver.json L-10 step 1"])

add(id="R0-06", run="R0", area="Setup and install", feature="Setup assistant: name, agent name, time zone, Claude API key, GitHub token",
    why_at_risk="The first screens a person meets; a wrong key or token must give one plain sentence, not a dead end (map-inventory.json S4-03).",
    method="Fresh profile /home/frp/fr-4. In the setup assistant: name, agent name, time zone. Type a wrong key (the text wrong-key-for-step4) and read the sentence; type a wrong token (wrong-token-for-step4) and read the sentence. Then put in the real key and the test token through the one-command prefix of L-05 (testids setup-anthropic at apps/ui/src/pages/SetupPage.tsx:661 and setup-github at :746); the driver reads FORERUNNER_ANTHROPIC_API_KEY and FORERUNNER_TEST_GITHUB_TOKEN inside its own process and never prints them. Read the token's expiry from the response header Github-Authentication-Token-Expiration (L-05). Start the daily secret scan: grep -rlE 'sk-ant-|github_pat_|ghp_' over the evidence folder (file names only).",
    bar="Wrong key and wrong token each get one plain sentence that says what is wrong and what to do. The right ones show 'An API key is saved' and the token's repository. No raw error, no dead end. The secret scan finds 0 files. The token expires after the planned end of step 4 (else stop: the owner makes a new token).",
    evidence="shots/setup-*.png, api/setup-*.json, logs/secret-scan-*.txt (names only).",
    cost_usd=0.01, cost_range="0 to 0.01", cost_basis="key check, at most one small call", platform="linux", status="draft",
    unsure="A token with too few rights ('weak token') is not available: only one test token exists, so that sentence stays with the automated suites. Whether the key check makes a billed call.",
    covers=["S4-03"], **{"from": ["L-05", "S4-03"]},
    sources=["map-driver.json L-05", "map-inventory.json S4-03", "docs/setup-guide.md:105-165", "apps/ui/src/pages/SetupPage.tsx:661, :746"])

add(id="R0-07", run="R0", area="Setup and sandbox", feature="Done screen and Settings -> Sandbox (Docker): missing, stopped, running, Download the sandbox, ready",
    why_at_risk="Step P's Done screen and sandbox card said false things (F1, F3); fixed in U-106 but never seen on a fresh engine (map-rechecks.json RC-13, map-appchecks.json U-106, map-driver.json L-06).",
    method="Before starting dockerd: finish setup and read the Done step (apps/ui/src/pages/SetupPage.tsx:310); Settings -> 'Sandbox (Docker)' with no engine (missing). Start a private dockerd with a new empty data root as L-06 says; stop it and read the card (stopped); start it again (running). Press 'Download the sandbox (<size>)' (apps/ui/src/pages/SandboxSettingsCard.tsx:270), watch the progress until the headline says ready, press Check again. Record image ghcr.io/joelwellbournewood/forerunner-runner:1.0.4 and its digest (step P: about 637 MB in 21 s).",
    bar="Done reads 'Spending is capped by the program, not by the agent: CHF <the cap set> a month, and CHF 5.00 per session for each new project. Change both in Settings: Monthly spending cap, and Budget per session for each project.' and states the true sandbox state with one next step. Each card state matches docs/setup-guide.md:206-226. The download shows progress and ends ready; Check again works; no 'not on this computer' afterwards. At least 6 GB free.",
    evidence="shots/done-*.png, shots/sandbox-{missing,stopped,running,ready}.png, docker image inspect output, logs/dockerd-*.log.",
    cost_usd=0, cost_range="0", cost_basis="no model call", platform="linux", status="firm",
    covers=["S4-04", "S4-56"], **{"from": ["RC-13", "U-106", "L-06", "S4-04", "S4-56"]},
    sources=["apps/ui/src/pages/SetupPage.tsx:310", "apps/ui/src/pages/SandboxSettingsCard.tsx:270", "docs/setup-guide.md:160-169, 203-226", "map-driver.json L-06"])

add(id="R0-08", run="R0", area="Budgets", feature="The app's own monthly cap set first; the raise dialog looked at without raising",
    why_at_risk="The app cap is the hard stop under every paid run. The early check could not raise a cap by chat or script (J5), which is right, but the desktop raise dialog was never seen (map-driver.json L-08, map-rechecks.json notes).",
    method="Settings -> Basics -> 'Monthly spending cap' (apps/ui/src/pages/SettingsFields.tsx:62) -> Change -> CHF 29 -> 'Preview and apply' -> Yes. CHF 29 = (USD 30.5 planned for app-driven runs R1, R2, R3b, R4, R5c + 20%) x 0.80. Then the zero-cost probe: Change -> CHF 60 -> read the dialog ('High risk: confirmation in the app on a paired device. This desktop counts as one...' and the button 'Confirm on this device', apps/ui/src/components/ChangeCardDialog.tsx:123) -> screenshot -> No. Then U-056-061's 'Undo a lower cap': press Undo on the change card, read that it asks to confirm on this device, press No. Start ledger/ledger.tsv (L-08 step 3).",
    bar="The cap reads CHF 29 after. The dialog words match. Undo of the lowering asks to confirm on this device. 0 ledger rows from these steps. The probe screenshot exists before any money item runs.",
    evidence="shots/cap-*.png, ledger/ledger.tsv first line.",
    cost_usd=0, cost_range="0", cost_basis="no model call", platform="linux", status="firm",
    covers=["S4-70"], **{"from": ["L-08", "U-056-061"]},
    sources=["map-driver.json L-08", "apps/ui/src/pages/SettingsFields.tsx:62", "apps/ui/src/components/ChangeCardDialog.tsx:123", "packages/commands/src/commands/budget.ts:277-284"])

add(id="R0-09", run="R0", area="Screens with no model money", feature="Screens and steps that need no model: AppImage, an update over the old version, extensions, names, token list, 'add a task' with no key, two projects made one",
    why_at_risk="Cheap to check and they are the first things a person sees; several U-entries have stale labels (map-appchecks.json X-07).",
    method="(1) AppImage on a second empty profile (with --appimage-extract-and-run if FUSE is missing), fr doctor (S4-02). (2) Draft: before the purge in R0-01, make a project on a scratch profile with FORERUNNER_DAEMON_PROVIDER=fake on step P's installed version, install the new .deb over it, check the project, its costs and settings are kept, then purge (S4-75 on Linux). (3) A no-key profile /home/frp/fr-4-nokey: press 'Set up later' (apps/ui/src/pages/SetupPage.tsx:580), type 'add a task: x' in chat and read the answer (U-037-047). (4) On the real profile, no model needed: U-023 (no voice-local or Anthropic row in Extensions; it points to Settings -> Voice), U-026 (Add shows permissions; Confirm enables with no Inbox card; Cancel adds nothing), U-025 header part (new agent name in the header and after a restart), U-048-055 token-list part, U-081 (setup's GitHub step lists what works with the token), U-071-077 'not connected' with Retry (stop the daemon by PID, read the header, Retry). (5) S4-11: two projects without repositories, then 'Make one project', check that both task lists and the summed costs are kept. (6) S4-31: Extensions -> Skills -> Find skills, read a skill's source and the Use in editor (no fetch that costs money).",
    bar="Each step as its U-entry reads, under the current labels. AppImage starts to the setup assistant; fr doctor no failed item. The update keeps project, key and costs (draft). 'add a task: x' with no key gives one sentence that says a key is needed and where. One project holds both task lists; the Costs total equals the sum before.",
    evidence="shots/r0-*.png, logs/appimage-*.log, api/projects-*.json.",
    cost_usd=0, cost_range="0", cost_basis="no model call", platform="linux", status="draft",
    unsure="Whether FUSE works in the container; whether step P's old version is still installable for the update check (if not, the Linux update check is recorded as not tried and Windows W-13 carries it). U-048-055's subscription and IMAP parts need Q4 or a mailbox and stay with the owner's walk.",
    covers=["S4-02", "S4-11", "S4-31", "S4-75"], **{"from": ["U-023", "U-025", "U-026", "U-048-055", "U-081", "U-071-077", "U-037-047", "S4-11"]},
    sources=["docs/setup-guide.md:446-454", "docs/user-guide.md:253-315", "docs/status/UPDATE-LOG.md (U-023, U-025, U-026, U-048-055, U-081, U-071-077, U-037-047)"])

reuse("R0-10", "R0", "CAL-0", prefix="A test-only change, done as AGENTS.md says: the failing harness run first (live-3 fails at lines 174 and 233 before any model call), then the fix, a review, pnpm check and the offline harness. It is the only code change step 4 makes before the runs.",
      cost_usd=0, cost_range="0")

reuse("R0-11", "R0", "L-09", cost_usd=0, cost_range="0")

add(id="R0-12", run="R0", area="GitHub", feature="The test repository is recorded before and after, and setup files go in only as step P did",
    why_at_risk="Step 4 writes pull requests to forerunner-sandbox; the record must show nothing else was touched (map-driver.json L-07, map-appchecks.json X-04).",
    method="Attach forerunner-sandbox with push access (the session's add_repo tool). With the test token and REST only: repo-before.json (branches, open pull requests, root contents, .forerunner/project.json, last commit). If Q2 is yes (default, as step P did with its skills files): setup commits through the contents API on the default branch, each listed with its commit id in ids.json: .claude/skills/house-style/SKILL.md and .claude/skills/release-notes/SKILL.md for R1; the hooks-site/ files for R4-02; the link files for R4-04; the U-108 step 5/6/8 set-up for R4-03. Never a settings call, never a workflow file (Q6), never GraphQL. Each is removed in R7-03.",
    bar="repo-before.json exists before the first app run. Every setup commit is listed with its id. No call goes to any repository other than forerunner-sandbox (checked against the driver's request log). No settings endpoint is called.",
    evidence="api/repo-before.json, api/repo-after.json, ids.json setup_commits, logs/gh-requests-*.log.",
    cost_usd=0, cost_range="0", cost_basis="no model call", platform="linux", status="draft",
    unsure="Depends on Q2. If the answer is no, R1's skills come from a local folder and the steps listed under Q2 stay not tried.",
    **{"from": ["L-07", "X-04"]}, sources=["map-driver.json L-07", "map-appchecks.json X-04", "/tmp/frbench/real-project-plan.json (step P's PUT of .claude/skills)"])

# ---------------------------------------------------------------- R1 organic project
R1_BRIEF = ("Our stairwell has a book swap shelf and we want a small website for it, in the folder swap/ of this repository. "
            "Pages: swap/index.html (home, with the opening times), swap/books.html (the books on the shelf) and swap/how.html "
            "(how swapping works: take one, leave one). Keep the book list in swap/books.csv with the columns title, author, shelf, "
            "starting with these 12 books: Pride and Prejudice, Jane Austen, A; Emma, Jane Austen, A; Moby-Dick, Herman Melville, A; "
            "Little Women, Louisa May Alcott, A; Dracula, Bram Stoker, B; Frankenstein, Mary Shelley, B; The Time Machine, H. G. Wells, B; "
            "Around the World in Eighty Days, Jules Verne, B; Treasure Island, Robert Louis Stevenson, C; Heidi, Johanna Spyri, C; "
            "The Secret Garden, Frances Hodgson Burnett, C; The Wind in the Willows, Kenneth Grahame, C. "
            "Write swap/build.py, a Python script that makes books.html from books.csv, with tests that run with the command "
            "python3 -m unittest discover -s swap. Add swap/sitemap.xml listing every page and swap/README.md that links each page "
            "and says how to run build.py. Also find three free places where we could put the site online and compare them, with "
            "links and the date you checked, in swap/hosting.md. The pages must open by double-click, with nothing loaded from the "
            "internet. Ask me which days the shelf is open before you write the home page.")

R1_LINES = [
    dict(n=1, who="Person", where="Home -> 'New project'", text="Name: Book swap shelf. Brief: (the first line above). Repository link: https://github.com/<owner>/forerunner-sandbox. Press 'Create project'; in the offer box press 'Take it over' ('Work together' if Take it over is not offered or is refused; recorded either way).",
         exercises=["S4-08", "S4-09", "S4-15", "S4-48"], expect="'Drafting the plan...' at once; the plan card in the Inbox in under 60 s; later a take-over docs pull request on GitHub.", calls="intake, about 3 calls, about USD 0.10 (step P plan USD 0.0951)"),
    dict(n=2, who="Person", where="Project banner 'Open the plan' (apps/ui/src/pages/project/IntakeBanner.tsx:126)", text="Read the plan card; no typing.",
         exercises=["S4-16", "S4-17", "S4-19", "U-111", "U-110", "U-099", "U-109"], expect="Each task with who does it, a CHF cost and one decision line; 'Skills:' lines name house-style and release-notes; the sitemap and README task shows 'after \"...\"' on the page tasks; a question task for the opening days.", calls="0"),
    dict(n=3, who="Person", where="Plan card 'Change the plan'", text="Put the hosting research first, give it a budget of CHF 1.00, and add a test that books.csv has at least 12 books.",
         exercises=["S4-16"], expect="The read-back quotes the change; the new plan has the research first at CHF 1.00 and the new test; all money in CHF.", calls="re-plan, about USD 0.12 (step P USD 0.1238)"),
    dict(n=4, who="Person", where="'Approve and start' -> Start dialog, field 'Note for this session (optional)' (apps/ui/src/pages/project/StartSessionDialog.tsx:713)", text="Keep the pages plain, with big readable text.",
         exercises=["S4-44", "S4-15", "RC-16", "U-104"], expect="The dialog's figure equals the plan card's and the Overview's to the centime; one Start runs the tasks one after another; the note shows in the review record.", calls="session starts; task runs follow"),
    dict(n=5, who="Person", where="Extensions -> Skills -> Add", text="Skill 'review-links': When you review, open every linked page. In 'Use in' tick only the critic.",
         exercises=["CAL-2c", "RC-16"], expect="The critic's reviews follow it; it never becomes its own point ('Does not follow' or 'Does not meet what') on good work.", calls="0"),
    dict(n=6, who="Person", where="Inbox, the question card", text="Tuesday and Thursday 17:00 to 19:00, and Saturday 10:00 to 12:00.",
         exercises=["S4-17", "U-022"], expect="The home page task's brief (session Details) contains the answer; docs/decisions/0001-*.md holds it; index.html shows these times.", calls="0 (answers ride on the next run)"),
    dict(n=7, who="Person", where="Extensions -> Skills -> Add, after approval and before the how.html task runs", text="Skill 'page-language': Every page starts with <!doctype html> and <html lang=\"en\">. In 'Use in' tick the coder.",
         exercises=["RC-20"], expect="The run line of the next planned coder task names page-language and the page follows it (F20).", calls="0"),
    dict(n=8, who="Person", where="Chat", text="what is left?  (three times: after the first task is done, in the middle of the session, right after the session ends)",
         exercises=["S4-36", "RC-08"], expect="First text under 1.5 s; no stale 'waits for' a finished task; no 'session will stop' when none runs; counts equal the Tasks tab.", calls="3 small chat calls, about USD 0.002 each"),
    dict(n=9, who="Person", where="Chat", text="how many tasks are done, and what is each open one waiting for?",
         exercises=["S4-36"], expect="Every count equals the Tasks tab; waits name only unfinished tasks.", calls="1 small chat call"),
    dict(n=10, who="Person", where="Chat, then Yes", text="let's not do the how-to page for now   ... later:   go on with the how-to page",
         exercises=["S4-37", "RC-09", "RC-17", "U-105"], expect="'Pause \"<how-to task>\"? No session runs it until you press Resume.' then 'Resume \"<how-to task>\"? It is ready again. It runs at your next Start.'; nothing changes before Yes.", calls="0 to 2 small calls (the parser path needs none)"),
    dict(n=11, who="Person", where="Chat, then Yes", text="For the how-to page, add the criterion: it says that children's books go on shelf C.",
         exercises=["U-105", "RC-17", "S4-37"], expect="A read-back that quotes the new criterion; nothing changes before Yes; the task's 'What done looks like' shows it after.", calls="1 small call"),
    dict(n=12, who="Person", where="Chat", text="Which pull requests wait for me to merge?",
         exercises=["S4-43", "U-105"], expect="Names each open pull request of this project and nothing else.", calls="1 small call"),
    dict(n=13, who="Person", where="Tasks -> 'Merge' on the first reviewed pull request, then chat", text="What was merged today?",
         exercises=["S4-43", "S4-61", "RC-17"], expect="Names the merged pull request (and the take-over docs pull request if merged) with today's date.", calls="1 small call"),
    dict(n=14, who="Person", where="Chat", text="the footer should show the year   ... then:   what is the capital of Peru?",
         exercises=["S4-42"], expect="'Make this a task' (apps/ui/src/components/Conversation.tsx:597) shows under the first line only; pressing it makes a task with a clear title and criteria from the line.", calls="2 small calls"),
    dict(n=15, who="Person", where="Tasks, the new footer task while it runs", text="Press 'Cancel task'; then press Undo.",
         exercises=["S4-28", "U-037-047", "U-056-061"], expect="The run stops within a few seconds; files kept or dropped exactly as the words say; no pull request; Undo brings the task back as ready.", calls="part of one coder run"),
    dict(n=16, who="Person", where="Chat; press Stop about 2 s after the answer starts", text="Write a 600-word plan for a book swap opening party.",
         exercises=["S4-41"], expect="Text stops within 1 s; the kept part has a 'stopped' mark; Costs counts only what was used.", calls="1 small call, cut short"),
    dict(n=17, who="Person", where="Chat with 'Think it through' ticked (Conversation.tsx:795), then 'Go ahead'", text="Should books.html be made by build.py or written by hand, if the pages must open by double-click?",
         exercises=["S4-39", "RC-03", "RC-04", "RC-06"], expect="Only the ask 'This needs a stronger model: about CHF x (at most CHF y) and N seconds. Go ahead?' with no text above it; Go ahead gives exactly one stronger answer; the footer's CHF equals Costs for that turn within one centime.", calls="1 stronger call, about USD 0.05 (step P 0.0533)"),
    dict(n=18, who="Person", where="Task drawer of the books.html task -> Edit -> review level", text="Full",
         exercises=["S4-33", "S4-57"], expect="'Reviewed and tried' with 'See what was checked' (TaskDrawer.tsx:670) showing the commands and their output from inside the container.", calls="one review in the container"),
    dict(n=19, who="Person", where="Task drawer of the how.html task -> Edit -> review level; then the Inbox sign-off card", text="Full plus sign-off   ... on the card answer first: maybe   ... then press Approve",
         exercises=["S4-33", "U-027-035", "U-071-077"], expect="The card names its task; 'maybe' keeps it waiting with a plain line; nothing merges before Approve.", calls="one review"),
    dict(n=20, who="Person", where="Tasks -> 'New task', specialist: reviewer", text="Review swap/index.html, swap/books.html and swap/how.html for accessibility (headings, alt text, colour contrast) and write what to fix. Change no file.",
         exercises=["S4-25"], expect="A written review in the task result; 0 files changed; no pull request.", calls="one reviewer run, about USD 0.10"),
    dict(n=21, who="Person", where="Run bar 'Stop now' (apps/ui/src/shell/RunIndicator.tsx:22) while a review runs; then Start", text="(no typing)",
         exercises=["RC-24", "U-111", "S4-45"], expect="Log ends 'Stopped by you during \"<task>\". It keeps its work on this computer; your next Start reviews it without running it again.'; the next Start reviews with 0 specialist ledger rows for that task.", calls="one review, then one again"),
    dict(n=22, who="Person", where="Run bar 'Stop after this task'; later 'Stop all'; Start (refused); 'Allow sessions again' (apps/ui/src/shell/ShellBars.tsx:14); Ctrl+K then 'start'", text="(no typing except 'start' in the palette)",
         exercises=["S4-45", "U-019", "S4-69", "U-027-035"], expect="'Stopped after the task, as asked: N not started.'; Stop all stops every project; no Start works until Allow; the palette starts a session.", calls="0 extra"),
    dict(n=23, who="Person", where="Tray icon -> 'Quit Forerunner' while a task runs; read the push-finishing window; start the app again; chat", text="What was merged today?",
         exercises=["S4-47", "U-018", "RC-17"], expect="Quit waits for the push and says so; no forerunner process 15 s later (ps by name); after restart the stopped task has a plain line and Continue; the merged-today answer is the same as before the restart.", calls="1 small call"),
    dict(n=24, who="Driver", where="Stop the daemon by its PID during a run (a crash), then reopen", text="(no typing) then press 'Continue' on the interrupted session",
         exercises=["S4-47", "U-071-077"], expect="Header 'not connected' with Retry; the session shows 'Interrupted' with Continue; Continue finishes the task with no second pull request.", calls="the rest of one run"),
    dict(n=25, who="Person", where="Tasks -> Merge the next pull requests in order; then Settings 'Merge automatically after review' (SettingsFields.tsx:130) on", text="(no typing)",
         exercises=["S4-61", "U-102", "U-107", "U-083", "RC-18", "RC-19"], expect="Each Merge works the first time; no 'changed after the review' when nothing changed; the docs pull request says 'Left to the tasks that write them: docs/testing.md'; later tasks merge by themselves after review, in order.", calls="0 extra"),
    dict(n=26, who="Person", where="Tasks -> 'New task' twice; Start; Merge A; then 'Redo' on B with a note", text="A: Change the home page heading to 'Stairwell book swap'.   B: Change the home page heading to 'Book swap shelf, house 12'.   Redo note for B: Keep 'Stairwell book swap' and add 'house 12' below it.",
         exercises=["S4-62", "U-107", "S4-28"], expect="B says in one sentence that it conflicts and rebuilds on the new default branch without losing A; Redo runs with the note and opens or updates the pull request as its words say.", calls="3 small coder runs with reviews, about USD 0.4"),
    dict(n=27, who="Person", where="Task A's row -> 'Take this work out' (apps/ui/src/lib/task-actions.ts:75); then 'Open this version'", text="(no typing)",
         exercises=["S4-63"], expect="A revert pull request that removes only A's change; Open this version opens the files at that commit.", calls="0"),
    dict(n=28, who="Person", where="Costs tab; Home; Overview; Tasks; the session page with Details off; More -> Reviews -> Session checks; Inbox 'Mark all read (N)' (InboxPage.tsx:665); Files -> Open folder and 'Copy path' (FolderPath.tsx:30)", text="(no typing)",
         exercises=["S4-54", "RC-28", "S4-53", "S4-35", "S4-15", "S4-69", "U-020", "U-025", "U-111", "S4-13"], expect="Every CHF figure equals the ledger to the centime, rounded down the same way; session checks say what they noted; Home and Overview show each state once in words with no ids; Mark all read clears the count and stays after reload; Copy path pastes the full path.", calls="0"),
]

r1_common_method = "Run R1 on the installed Linux app (profile /home/frp/fr-4), project 'Book swap shelf' on forerunner-sandbox in the folder swap/. Driver as L-04 (Playwright over CDP, UI built at the commit) plus real-window screenshots on Xvfb :99. After every paid step a ledger.tsv line (L-08). The lines are in the R1 table of the Runs section."

add(id="R1-01", run="R1", area="Projects and planning", feature="A plan from a long brief on a repository taken over from an earlier install",
    why_at_risk="Step P was the only real plan on the installed app; a different project must show the planner (project-manager 1.2.0, never run on the real model) groups features sensibly and builds on existing files (map-inventory.json S4-08, S4-09, S4-20).",
    method=r1_common_method + " Lines 1-2. Before line 1, check .forerunner/project.json in forerunner-sandbox (step P's install, 10 Dec) so Take it over is offered (sources/repository-use.ts canTakeOver, 14 days). Time from 'Create project' to the plan card.",
    bar="Plan card in under 60 s (D.11). One task per feature or a clear grouping; every task has a specialist that can do it, testable criteria, a CHF cost and one decision line; the opening-days question is a person's question, not an agent task; the sitemap and README task waits on the page tasks ('after \"...\"'); no raw error. The take-over docs pull request does not conflict with any task pull request. Every pull request goes to forerunner-sandbox only.",
    evidence="shots/r1-plan-*.png, api/plan-*.json, GitHub REST pulls list.",
    cost_usd=0.15, cost_range="0.10-0.25", cost_basis="step P plan USD 0.0951", platform="linux", status="firm",
    covers=["S4-08", "S4-09", "S4-15", "S4-48"], **{"from": ["X-01", "X-06"]},
    sources=["docs/user-guide.md:87-251", "map-inventory.json S4-08, S4-09", "/tmp/frbench/real-project-plan.json"])

add(id="R1-02", run="R1", area="Projects and planning", feature="Change the plan, the read-back, Approve and start, the Start dialog's figures",
    why_at_risk="The read-back once paraphrased instead of quoting (UPDATE-LOG.md:736); the Start dialog figure must equal the plan card's (map-inventory.json S4-16, S4-44).",
    method=r1_common_method + " Lines 3-4. Compare the Start dialog figure with the plan card and the Overview (same CHF, cut to centimes). Also count criteria matching /leave the rest|keep the rest|unchanged|as it is|as it was|no other change/i on both plans: each one that names a file a skill changes must allow the skill's change (CAL-3a's count, on this project's plans too).",
    bar="The read-back quotes the change; the new plan has it; all money in CHF. The Start figure equals card and Overview. One Start runs all ready tasks. 0 freezing criteria that forbid the house-style footer.",
    evidence="shots/r1-change-*.png, shots/r1-start-*.png, api/plan-*.json.",
    cost_usd=0.15, cost_range="0.10-0.20", cost_basis="step P re-plan USD 0.1238", platform="linux", status="firm",
    covers=["S4-16", "S4-44"], **{"from": ["S4-16"]}, sources=["docs/user-guide.md:1222-1305", "docs/user-guide.md:1029-1106"])

add(id="R1-03", run="R1", area="Projects and planning", feature="The question card, and the answer reaching the work",
    why_at_risk="Answers must reach the next brief and the delivered page (map-inventory.json S4-17; U-022).",
    method=r1_common_method + " Line 6.",
    bar="The card asks one clear question. The home page task's brief (session Details) contains the answer; docs/decisions/0001-*.md holds it; swap/index.html shows 'Tuesday and Thursday 17:00 to 19:00, and Saturday 10:00 to 12:00' (any clear layout).",
    evidence="shots/r1-question-*.png, session log, the pull request diff.",
    cost_usd=0.05, cost_range="0-0.1", cost_basis="rides on the home page run", platform="linux", status="firm",
    covers=["S4-17"], **{"from": ["U-022"]}, sources=["docs/user-guide.md:1222-1343", "docs/status/UPDATE-LOG.md (U-022)"])

add(id="R1-04", run="R1", area="Skills", feature="Agents get each skill in full and the work follows it, including a skill switched on after the plan",
    why_at_risk="Before U-109 the worker brief only listed skills; F20 showed a late skill missing its planned task (map-rechecks.json RC-20, RC-21).",
    method=r1_common_method + " Skills: house-style ('Every page ends with exactly this footer: <footer>Book swap · run by neighbours</footer>', Use in: coder) and release-notes ('Every change adds one line to swap/CHANGES.md: the date, then what changed.', Use in: coder and tester) from .claude/skills on the default branch (setup commits, Q2; if Q2 is no, the same two from a local folder via Extensions -> Skills -> Add). Lines 5 and 7 add review-links (critic only) and page-language (coder, late).",
    bar="Every run of a task with skills logs 'Skills for this run, from this project's repository at <7 characters>: ... The agent got the skill's full text.' (or the local-folder form). 100% of accepted page tasks end with the exact footer. Every accepted task adds its CHANGES.md line. The late skill is named in the next planned coder run's line and the page follows it (1 of 1).",
    evidence="session logs, pull request diffs, git grep on every pushed branch.",
    cost_usd=0.6, cost_range="0.4-0.9", cost_basis="J3 USD 0.41 for skill reads; coder runs USD 0.029-0.131 (step P)", platform="linux", status="firm",
    covers=["S4-30"], **{"from": ["RC-20", "RC-21", "U-109", "U-099"]},
    sources=["map-rechecks.json RC-20, RC-21", "docs/user-guide.md:2197-2355", "docs/status/UPDATE-LOG.md (U-109)"])

add(id="R1-05", run="R1", area="Tasks and specialists", feature="The coder's and tester's results work; tests never write into the project; no cache files pushed",
    why_at_risk="Coder 1.2.0 and tester 1.3.0 have never run on the real model; step P's tests rewrote committed files (F24-A); Python cache files were pushed before (pycache-repo) (map-inventory.json S4-21, S4-22, S4-65; map-rechecks.json RC-12).",
    method=r1_common_method + " After each pushed branch: git ls-tree -r <branch> | grep -E '__pycache__|\\.pyc$|\\.pytest_cache' (REST tree listing with the test token). In each 'See what was checked' read the test check for 'This check wrote N file(s) in the project while it ran'. Run python3 -m unittest discover -s swap on the merged default branch in a new empty folder (offline, fixed clock) as the judge's own check.",
    bar="0 cache files on every pushed branch. 0 'This check wrote ...' lines. build.py turns books.csv into books.html; the judge's unittest run passes on the merged branch; at least 9 of 10 coder tasks over R1 and R3b pass their checks (activation gate 90%).",
    evidence="api/trees-*.json, judge/dl/<branch>/, unittest output.",
    cost_usd=2.0, cost_range="1.4-3.0", cost_basis="step P coder run avg USD 0.059 (0.029-0.131), tester 0.172 (0.024-0.386), critic review 0.065", platform="linux", status="firm",
    covers=["S4-21", "S4-22", "S4-65"], **{"from": ["RC-12"]}, never_cut=True,
    sources=["map-rechecks.json RC-12", "map-inventory.json S4-21, S4-22, S4-65", "services/cloud-runner/Dockerfile:8 (python3, git)"])

add(id="R1-06", run="R1", area="Research and web", feature="The hosting research reads the web, dates its facts and finishes inside CHF 1.00",
    why_at_risk="Step P's research cost CHF 1.38 over 4 runs and paused with 'It stopped before it wrote anything' (F7); the fix was not seen live in a real project (map-inventory.json S4-23).",
    method=r1_common_method + " The research task's budget is CHF 1.00 (line 3).",
    bar="Done with swap/hosting.md inside CHF 1.00, or paused with the pages read and the partial file kept and Continue going on from there. Three hosts, each with a link and the date checked; every claim has a source link.",
    evidence="hosting.md in the pull request, session log 'read the web page' lines, ledger rows for the task.",
    cost_usd=1.0, cost_range="0.4-1.35", cost_basis="step P researcher run USD 0.367 (0.189-0.620); budget CHF 1.00 = USD 1.25", platform="linux", status="firm",
    covers=["S4-23"], sources=["docs/user-guide.md:1846-1920", "map-inventory.json S4-23"])

add(id="R1-07", run="R1", area="Projects and planning", feature="Sitemap and README wait for the pages they name (sibling files)",
    why_at_risk="Step P sent tasks back for files only a sibling's open pull request held (plan-step-F-adds.md; U-110 step 4).",
    method=r1_common_method + " Read the plan card (line 2) and the sitemap and README task's session Details.",
    bar="0 tasks sent back for a file only a sibling task's unmerged pull request holds. The sitemap and README task either depends on the page tasks or carries the X-6 wait shown in Details.",
    evidence="plan card screenshot, session Details, critic findings.",
    cost_usd=0.3, cost_range="0.2-0.5", cost_basis="one coder run plus review", platform="linux", status="firm",
    covers=["S4-19"], **{"from": ["CAL-3b", "X-09"]}, never_cut=True,
    sources=["/tmp/frbench/plan-step-F-adds.md", "packages/runtime/src/session/intake.ts:2671-2690", "map-calibration.json CAL-3b"])

add(id="R1-08", run="R1", area="Critic and reviews", feature="The critic holds work to its criteria, skills and the person's note (critic 1.7.0 in real use)",
    why_at_risk="In step P the reviewer accepted misses (F24); the fixes changed the critic to 1.7.0 (map-rechecks.json RC-16).",
    method=r1_common_method + " For every review, the judge (R7-01) hand-checks each criterion, each skill rule and the session note against the pull request diff, and compares with the critic's verdict ('Points from the critic', TaskDrawer.tsx:314).",
    bar="0 accepted reviews where the judge finds a criterion, a skill rule or the note not met. Every miss is sent back with the point named ('Does not follow the <skill> skill: ...'). 0 points about a change a skill asked for. The review record quotes the session note.",
    evidence="review records, drawers, judge/checks-r1.json.",
    cost_usd=0.2, cost_range="0.1-0.4", cost_basis="reviews counted in the tasks; extra send-backs", platform="linux", status="draft",
    unsure="Hand-judging 'met' is the judge's reading; disagreements are listed for the owner.",
    covers=["S4-34"], **{"from": ["RC-16", "U-104"]}, never_cut=True,
    sources=["map-rechecks.json RC-16", "docs/maintainers/critic.md:469-484"])

add(id="R1-09", run="R1", area="Chat", feature="Chat during the work: what is left, counts, pause and go on, a criterion changed by chat",
    why_at_risk="E3 found stale waits and wrong counts; 'for now' once read as Cancel; F13 and F6 were chat misreadings (map-rechecks.json RC-08, RC-09, RC-17).",
    method=r1_common_method + " Lines 8-11. Time first text from the UI's network log.",
    bar="First text under 1 s median and under 1.5 s every turn. 0 stale waits; 0 'session will stop' while none runs; 0 quoted status words; every count equals the Tasks tab. Pause and Resume read-backs exactly as line 10 says. The criterion read-back quotes the new words and nothing changes before Yes.",
    evidence="chat transcripts api/chat-*.json, shots, timing log.",
    cost_usd=0.05, cost_range="0.02-0.1", cost_basis="E3 USD 0.0435 for 10 turns", platform="linux", status="firm",
    covers=["S4-36", "S4-37"], **{"from": ["U-105", "RC-17"]}, never_cut=True,
    sources=["docs/user-guide.md:551-695", "map-rechecks.json RC-17"])

add(id="R1-10", run="R1", area="Chat", feature="Chat knows waiting pull requests and what was merged today",
    why_at_risk="F15: chat did not know what was merged (map-rechecks.json RC-17; U-105).",
    method=r1_common_method + " Lines 12, 13 and 23 (after the restart).",
    bar="The waiting list names each open pull request of the project and nothing else. 'What was merged today?' names the merged pull requests with today's date, 2 of 2 times (before and after the restart). While a merge waits, it says it waits.",
    evidence="chat transcripts, GitHub REST pulls list.",
    cost_usd=0.02, cost_range="0.01-0.05", cost_basis="small chat calls", platform="linux", status="firm",
    covers=["S4-43"], **{"from": ["RC-17"]}, never_cut=True, sources=["docs/status/UPDATE-LOG.md:736 (U-105)"])

add(id="R1-11", run="R1", area="Chat", feature="Make this a task, Stop an answer, Think it through with the stronger model",
    why_at_risk="F17 (Make this a task under any line); stronger-model asks showed text above the ask and needed two presses in the early check (E2) (map-inventory.json S4-39, S4-41, S4-42).",
    method=r1_common_method + " Lines 14, 16, 17.",
    bar="Make this a task shows only under the work request and makes a task with a clear title and criteria. Stop: text stops within 1 s, kept part marked stopped, Costs counts only what was used. Depth: only the ask, no text above it; Go ahead gives exactly one stronger call; footer CHF equals Costs within one centime; actual cost at most the 'at most' figure.",
    evidence="chat transcripts, model-call log, Costs screenshot.",
    cost_usd=0.3, cost_range="0.2-0.5", cost_basis="stronger answer USD 0.0533 (step P); one small coder task", platform="linux", status="firm",
    covers=["S4-39", "S4-41", "S4-42"], sources=["docs/user-guide.md:657-678", "docs/requirements.md:163"])

add(id="R1-12", run="R1", area="Tasks and specialists", feature="Task actions: Cancel while running, Undo, Edit, New task, Redo",
    why_at_risk="Cancel and Undo were last seen in live3 (15 Nov) (map-inventory.json S4-28).",
    method=r1_common_method + " Lines 15, 18, 19, 20, 26.",
    bar="Cancel stops the run within a few seconds, keeps or drops files exactly as the words say, opens no pull request. Undo brings the task back as ready. Edit changes the review level shown on the row. Redo runs again with the note.",
    evidence="shots, session log, GitHub REST.",
    cost_usd=0.2, cost_range="0.1-0.3", cost_basis="part of a coder run", platform="linux", status="firm",
    covers=["S4-28"], **{"from": ["U-037-047", "U-056-061"]}, sources=["docs/user-guide.md:422-537, 818-832"])

add(id="R1-13", run="R1", area="Critic and reviews", feature="Review levels: Light, Full in the container, Full plus sign-off with 'maybe'",
    why_at_risk="Step P had no Docker, so no Full review ran on the installed app (map-inventory.json S4-33, S4-57).",
    method=r1_common_method + " Lines 18-19. docker ps during the Full review shows a runner container.",
    bar="Light: 'Reviewed'. Full: 'Reviewed and tried' with See what was checked (commands and output from inside the container); no file outside the task folder changed. Sign-off: the Inbox card names its task, 'maybe' keeps it waiting, nothing merges before Approve.",
    evidence="drawer screenshots, docker ps output, GitHub REST.",
    cost_usd=0.3, cost_range="0.2-0.5", cost_basis="two reviews, one in the container", platform="linux", status="firm",
    covers=["S4-33", "S4-57"], **{"from": ["U-027-035", "U-071-077"]}, sources=["docs/user-guide.md:1108-1120, 1345-1414"])

add(id="R1-14", run="R1", area="Tasks and specialists", feature="The reviewer specialist writes no file",
    why_at_risk="Never run on the real model as its own task (map-inventory.json S4-25).",
    method=r1_common_method + " Line 20.",
    bar="0 files changed (git status in the task folder and no branch on GitHub); a written review in the task result; no pull request.",
    evidence="task result, GitHub REST branches.",
    cost_usd=0.15, cost_range="0.1-0.2", cost_basis="one run", platform="linux", status="draft",
    unsure="Whether the user guide promises no pull request for a review task was not checked; read evals/registry/specialists/reviewer/specialist.md before the run.",
    covers=["S4-25"], sources=["docs/requirements.md:68"])

add(id="R1-15", run="R1", area="GitHub", feature="Merging: in order, chains, automatic merging, the docs pull request and docs/testing.md",
    why_at_risk="F18, F19 and F25 were merge faults in step P; the docs pull request and a tests task both wrote docs/testing.md (map-rechecks.json RC-18, RC-19; U-102, U-107).",
    method=r1_common_method + " Lines 13, 25. Merge in each order the app allows; read every row.",
    bar="Each Merge works the first time; 0 'changed after the review' for an unchanged branch; the docs pull request description ends 'Left to the tasks that write them: docs/testing.md'; 0 'conflicts with main'; the default branch ends with all changes and nothing from a cancelled task; automatic mode merges each after its review, in order; each task runs on its own branch while a pull request is open.",
    evidence="GitHub REST pulls and commits, row screenshots.",
    cost_usd=0.4, cost_range="0.3-0.6", cost_basis="small chain tasks USD 0.10-0.25", platform="linux", status="firm",
    covers=["S4-61"], **{"from": ["RC-18", "RC-19", "U-102", "U-107", "U-083"]}, never_cut=True,
    sources=["docs/user-guide.md:834-929", "map-rechecks.json RC-18, RC-19"])

add(id="R1-16", run="R1", area="GitHub", feature="A same-line conflict, the rebuild and Redo; Take this work out; Open this version",
    why_at_risk="Conflicts and reverts were never seen on the installed app (map-inventory.json S4-62, S4-63).",
    method=r1_common_method + " Lines 26-27.",
    bar="B says it conflicts in one sentence and rebuilds on the new default branch without losing A. Redo runs with the note. Take this work out opens a revert pull request that removes only A's change. Open this version opens the files at that commit.",
    evidence="GitHub REST diffs, row screenshots.",
    cost_usd=0.5, cost_range="0.3-0.7", cost_basis="three small coder runs with reviews", platform="linux", status="firm",
    covers=["S4-62", "S4-63"], sources=["docs/user-guide.md:729-832, 882-908"])

add(id="R1-17", run="R1", area="Stop and quit", feature="Stop now during a review, Stop after this task, Stop all and Allow sessions again, the Ctrl+K palette",
    why_at_risk="Stop now during a review once lost the finished work's state (map-rechecks.json RC-24); the kill switch must hold (map-inventory.json S4-45).",
    method=r1_common_method + " Lines 21-22. Watch the model-call log for 10 s after each stop.",
    bar="Stop now ends the run within 3 s and nothing more is spent. The log and result words exactly as line 21; the next Start reviews with 0 specialist ledger rows for that task. Stop after this task ends with 'Stopped after the task, as asked: N not started.'. Stop all stops every project; no Start works until 'Allow sessions again'; Continue picks up the stopped task.",
    evidence="session logs, model-call log, ledger.tsv.",
    cost_usd=0.3, cost_range="0.15-0.4", cost_basis="RC-24 about USD 0.15", platform="linux", status="firm",
    covers=["S4-45"], **{"from": ["RC-24", "U-019", "U-111"]}, never_cut=True,
    sources=["map-rechecks.json RC-24", "docs/user-guide.md:1184-1220, 2025-2042"])

add(id="R1-18", run="R1", area="Stop and quit", feature="Quit from the tray during a run; a crash; Interrupted and Continue",
    why_at_risk="Quit must wait for a push and leave nothing running; a crash must not double a pull request (map-inventory.json S4-47).",
    method=r1_common_method + " Lines 23-24. After Quit: pgrep -u frp -x forerunner-desktop and the daemon's node by name, 15 s later. The daemon is stopped by its PID from logs/pids.txt (never pkill -f).",
    bar="Quit waits for the push, says so, leaves no Forerunner process. After the crash: header 'not connected' with Retry, then 'Interrupted' with Continue; Continue finishes the task with no second pull request.",
    evidence="real-window screenshots, ps output, GitHub REST pulls.",
    cost_usd=0.3, cost_range="0.2-0.4", cost_basis="the rest of one run", platform="linux", status="firm",
    covers=["S4-47"], **{"from": ["U-018", "U-071-077"]}, sources=["docs/user-guide.md:2052-2096"])

add(id="R1-19", run="R1", area="Helpers and memory", feature="Helpers and lessons, if the real model uses them in the project",
    why_at_risk="The model may never hand work to a helper or write a lesson on its own (map-inventory.json S4-29, S4-68).",
    method=r1_common_method + " Record only: any 'The coder asked a helper (Haiku) to ...' line, the Helpers section, and the Memory page after a send-back. If none is seen, R5c-09 and R5c-12 force the path.",
    bar="If a helper runs: at most one at a time, at most 4 in the task, each with its own CHF line, and the lines add up. If a send-back happens: a lesson with that reason is listed and a later brief includes it.",
    evidence="session logs, Memory page screenshot.",
    cost_usd=0, cost_range="0", cost_basis="observation inside R1", platform="linux", status="draft",
    unsure="May not be provoked; then the forced items in R5c decide.",
    covers=["S4-29", "S4-68"], sources=["docs/user-guide.md:2403-2470", "docs/requirements.md:127-133"])

add(id="R1-20", run="R1", area="Budgets", feature="The same money on every screen; estimates against what was spent; the session review; Home, Overview and the Inbox",
    why_at_risk="The owner's same-number rule; J2 found person lines not adding up; step P matched the ledger exactly but on fewer screens (map-rechecks.json RC-28, RC-11; map-inventory.json S4-53, S4-54).",
    method=r1_common_method + " Line 28, and Home plus Overview screenshots at four moments (after the plan, mid-session, after a stop, at the end). Compare every CHF figure with ledger.py (mode=ro) x the day's rate and GET /costs (to 6 decimals). Estimates: for every task, its plan-card 'at most' against its ledger total.",
    bar="Costs 'Total spend' equals the ledger x the rate to the centime; each breakdown adds up exactly; every task shows one figure on every screen (rounded down to the centime); a sent-back run has its own line. At least 80% of tasks finish within their 'at most' (draft bar). Session checks say what they noted and match what happened. Each state shown once, in words, no ids. Mark all read clears the count and stays after reload.",
    evidence="ledger.tsv, api/costs-*.json, shots/r1-end-*.png.",
    cost_usd=0, cost_range="0", cost_basis="reading only", platform="linux", status="firm",
    unsure="The 80% estimate bar is a draft.",
    covers=["S4-15", "S4-35", "S4-53", "S4-54", "S4-69"], **{"from": ["RC-28", "RC-11", "U-020", "U-025"]}, never_cut=True,
    sources=["map-rechecks.json RC-28, RC-11", "docs/user-guide.md:538-550, 1122-1142, 2480-2529"])

add(id="R1-21", run="R1", area="Projects and folders", feature="Files tab, Open folder and Copy path on Linux",
    why_at_risk="Step P findings 26 and 27 (folder name and path) were fixed in U-111 and need a look on the installed app.",
    method=r1_common_method + " Line 28 (Files, Open folder, 'Copy path').",
    bar="Files lists the project's files; Open folder opens the file manager at the project folder; the folder title is '<project>'s folder' with no path; the pasted text is the full path.",
    evidence="real-window screenshot, clipboard text.",
    cost_usd=0, cost_range="0", cost_basis="no model call", platform="linux", status="firm",
    covers=["S4-13"], **{"from": ["U-111"]}, sources=["docs/user-guide.md:378-403", "apps/ui/src/components/FolderPath.tsx:30"])

# ---------------------------------------------------------------- R2 money stops
NR1A_CHANGES = ("Same project (Book swap shelf). Project setting 'Push unfinished work to GitHub' (apps/ui/src/pages/SettingsFields.tsx:82) stays off, its default (docs/user-guide.md:1804-1832). "
                "Task text adapted to this project: 'Find what an .ics calendar file needs so our opening times import into Google Calendar and on an iPhone: read RFC 5545 at www.rfc-editor.org/rfc/rfc5545.txt and Google's and Apple's help pages on importing .ics files, and write the answer to swap/ics-notes.md'. "
                "Budget CHF 0.30 in the task drawer (retry at CHF 0.40 if the first line says 'too little to wrap up'). RC-27 (F8) is judged on the Continue run.")
reuse("R2-01", "R2", "NR-1", prefix=NR1A_CHANGES + " Only Variant A here; Variant B is R2-02, Variant C is R6-W16.",
      feature="A task's own budget runs low midway: told to wrap up, paused with its work kept, Continue goes on (researcher)",
      cost_usd=1.0, cost_range="0.75-1.5", cost_basis="NR-1 Variant A about USD 0.75; one retry allowed",
      covers=["S4-50"], never_cut=True, platform="linux", **{"from": ["NR-1", "RC-27", "U-103", "X-05"]})
ITEMS[-1]["status"] = "firm"
ITEMS[-1]["unsure"] = SRC["NR-1"]["unsure"] + " The bar is firm; only the CHF 0.30/0.40 setting is a guess, hence one retry."

reuse("R2-02", "R2", "NR-1", prefix=("Variant B with the push setting on: in the project's settings turn 'Push unfinished work to GitHub' on before Start. Coder task adapted: 'Write swap/GUIDE.md: a complete guide to this site in 10 sections (what it is, opening it, each page, the book list, build.py, styles, tests, adding a book, changing the opening times, help), each 250 to 400 words, with a table of contents'. Ladder CHF 0.30, then 0.20, then 0.15; never below CHF 0.13. When it pauses: press 'Push unfinished work to GitHub' on the task, read the branch with REST."),
      feature="The same pause for a coder, and a paused task's work pushed to GitHub when the setting is on",
      bar=SRC["NR-1"]["bar"] + " Plus (S4-55): a branch with the work-in-progress commit appears on forerunner-sandbox, marked unfinished; no pull request is offered for merge until the task is done.",
      cost_usd=0.6, cost_range="0.3-0.9", cost_basis="NR-1 Variant B at most USD 0.5 over the ladder", covers=["S4-50", "S4-55"],
      platform="linux", status="draft", **{"from": ["NR-1", "S4-55"]})
ITEMS[-1]["unsure"] = "How much a real coder spends on 10 sections is not measured (J4 finished at CHF 0.022), hence the ladder; it may never reach the wrap-up line, which is not a fail of the app but leaves S4-55 to the researcher variant."

reuse("R2-03", "R2", "RC-15", prefix="Same project. Research task at CHF 0.50 as U-103 steps 1-4 say, with this project's topic (the .ics question of R2-01 with a second file swap/ics-check.md).",
      cost_usd=0.65, cost_range="0.5-0.9", never_cut=True, covers=["S4-23"], **{"from": ["RC-15", "U-103"]})

add(id="R2-04", run="R2", area="Budgets", feature="Project budget and session budget stops; a task larger than one session",
    why_at_risk="Never seen on the installed app with the real model (map-inventory.json S4-52, S4-44).",
    method="A second project on a local repository (no push): 'Swap flyer', brief 'Make a one-page flyer swap/flyer.html for the book swap and a short text version swap/flyer.txt.' (one repository is one project, so not forerunner-sandbox). Chat: 'set this project's budget to CHF 0.30' -> Yes. Start; watch it stop. Then chat 'set the budget per session to CHF 0.20' -> Yes (or Settings 'Budget per session', SettingsFields.tsx:74); add a task estimated above CHF 0.20 ('Write swap/flyer-de.html, swap/flyer-fr.html and swap/flyer-it.html, translations of the flyer'); Start.",
    bar="Project: stops before going past CHF 0.30, no Continue, says to raise the project budget. Session: stops with the remaining tasks ready and says so. The larger task gets the 'larger than one session' words and does not silently fail. 0 ledger rows past either limit.",
    evidence="card and row screenshots, ledger.tsv, session log.",
    cost_usd=0.5, cost_range="0.3-0.7", cost_basis="map-inventory.json S4-52 USD 0.5", platform="linux", status="firm",
    covers=["S4-52", "S4-44"], **{"from": ["S4-52"]}, sources=["docs/requirements.md:151-157", "docs/user-guide.md:1745-1802"])

reuse("R2-05", "R2", "NR-2", prefix="Variant A only, on the Book swap shelf project, after R2-01 to R2-04. Research task as R2-01 with the file swap/ics-more.md and a task budget of CHF 1.00. Raise the cap back to CHF 29 in Settings at the end ('Confirm on this device'). If the raise cannot be confirmed, the later runs (R3b, R4, R5c) move to a fresh profile /home/frp/fr-4b.",
      feature="The monthly cap stops work midway and the task goes on after the cap is raised",
      cost_usd=1.1, cost_range="0.9-1.6", cost_basis="NR-2 Variant A about USD 0.9; one retry allowed",
      covers=["S4-51"], never_cut=True, platform="linux", **{"from": ["NR-2", "U-111", "X-05"]})
ITEMS[-1]["status"] = "firm"

reuse("R2-06", "R2", "NR-2", prefix="Variant B only (cap lowered while work runs), after R2-05, then the cap raised back to CHF 29.",
      feature="The cap lowered while a task runs stops it within the 60 s the cap is cached",
      bar="No call starts more than 60 s after the Settings change (the cap is read with a 60 s cache, compose.ts:1839, :1897); the month's spend passes the new cap by at most the calls inside those 60 s; the words name this month's cap.",
      cost_usd=0.3, cost_range="0.2-0.5", cost_basis="NR-2 Variant B about USD 0.3", covers=["S4-51"], platform="linux", status="draft", cut_rank=5,
      **{"from": ["NR-2"]})

add(id="R2-07", run="R2", area="Budgets", feature="After the stops: the same figures on every screen and in the ledger",
    why_at_risk="Stops write new kinds of rows and cards; J2 found sums off by a centime (map-rechecks.json RC-28).",
    method="After R2-06: ledger.py (mode=ro), GET /costs, the Costs tab, the Start dialog 'Left this month', each paused task's card, row, drawer and session log (Details off), and the notifications.",
    bar="As RC-28: 'Total spend' equals the ledger x the rate to the centime; 'Left this month' equals the cap less this month's ledger; each paused task shows one figure everywhere; 'stopped at its budget' and 'the budget is used' appear nowhere.",
    evidence="ledger.tsv, api/costs-*.json, screenshots.",
    cost_usd=0, cost_range="0", cost_basis="reading only", platform="linux", status="firm",
    covers=["S4-54"], **{"from": ["RC-28"]}, never_cut=True, sources=["map-rechecks.json RC-28"])

# ---------------------------------------------------------------- R3a harness calibration
reuse("R3a-01", "R3a", "CAL-1a", prefix="CAL-1a and CAL-1b are one command and one run. The key is mapped on the command line from FORERUNNER_ANTHROPIC_API_KEY (tests/live/src/env.ts:15 reads FORERUNNER_ANTHROPIC_KEY; ANTHROPIC_API_KEY never reaches a session). Run it right after R0, before R1, because a critic that sends clean work back would make every R1 review meaningless (map-calibration.json notes, order). If rule 5 ('no test' as a major finding) sends clean coder-005/006/007 back: stop, fix the eval set or the prompt with a failing test first, re-run the subset.",
      feature="Critic 1.7.0 calibration: catches seeded faults and accepts clean work (subset of 20 reviews, then the full 80)",
      bar=SRC["CAL-1a"]["bar"] + " Full set (CAL-1b): " + SRC["CAL-1b"]["bar"],
      cost_usd=3.0, cost_range="2.4-3.8", cost_basis="1.1.0 measured subset USD 0.4733 and full 1.8459 (Linux, 20 Oct; docs/status/COST.md)",
      covers=["S4-32"], never_cut=True, **{"from": ["CAL-1a", "CAL-1b", "X-09"]})

reuse("R3a-02", "R3a", "CAL-2a", cost_usd=0.45, cost_range="0.3-0.6", never_cut=True, covers=["S4-32"])
reuse("R3a-03", "R3a", "CAL-2b", cost_usd=0.3, cost_range="0.2-0.4", never_cut=True, covers=["S4-32"])
ITEMS[-1]["unsure"] = SRC["CAL-2b"]["unsure"] + " S3 is the gate (never cut). S4 is recorded against the default in question Q11."

add(id="R3a-04", run="R3a", area="Speed", feature="Response times: chat, routing, planning, critic tier 1 (live-2 timing and live-7 critic tiers)",
    why_at_risk="gates.md:229 says criterion 6 (response times) is not met; no December measurement (map-inventory.json S4-76).",
    method="FORERUNNER_LIVE=1 FORERUNNER_ANTHROPIC_KEY=\"$FORERUNNER_ANTHROPIC_API_KEY\" FORERUNNER_LIVE_RUN_CAP_USD=1 FORERUNNER_LIVE_BUDGET_USD=<ledger total + 1> pnpm --filter @forerunner/live exec vitest run --config vitest.config.ts test/live-2-timing.live.test.ts test/live-7-critic-tiers.live.test.ts. Read the JSON summaries.",
    bar="Text chat first token under 1 s median; routing under 3 s; planning under 60 s; critic tier 1 median under 30 s (D.9 to D.15). A miss is recorded with the figures; it is a hand-over finding only if a person would wait without being told why.",
    evidence="FORERUNNER_LIVE_REPORT_DIR=/tmp/frbench/step4/live-2 and live-7 reports, spend.json delta.",
    cost_usd=0.3, cost_range="0.15-0.5", cost_basis="whole Windows live suite USD 2.531191 on 25 Oct, 2.3531 of it calibration (docs/status/COST.md)", platform="linux", status="firm",
    covers=["S4-76"], sources=["tests/live/test/live-2-timing.live.test.ts", "tests/live/test/live-7-critic-tiers.live.test.ts", "docs/status/gates.md:229", "docs/requirements.md:86-95"])

add(id="R3a-05", run="R3a", area="Chat and research", feature="Chat caching and the researcher harness (live-5 chat cache, live-6 researcher)",
    why_at_risk="Depth and caching and the researcher's budget behaviour last ran in the harness in October (map-inventory.json S4-39, S4-23).",
    method="Same command form as R3a-04 with test/live-5-chat-cache.live.test.ts test/live-6-researcher.live.test.ts, run cap USD 1.5.",
    bar="Both files pass their own assertions; no budget refusal; the researcher finishes inside its budget or pauses with its file kept.",
    evidence="live-5 and live-6 reports, spend.json delta.",
    cost_usd=0.4, cost_range="0.2-0.8", cost_basis="see R3a-04", platform="linux", status="firm",
    covers=["S4-39", "S4-23"], sources=["tests/live/test/live-5-chat-cache.live.test.ts", "tests/live/test/live-6-researcher.live.test.ts"])

reuse("R3a-06", "R3a", "CAL-4c", cost_usd=4.0, cost_range="2.0-6.0", optional=True, cut_rank=1, covers=["S4-21"])

# ---------------------------------------------------------------- R3b in-app calibration
reuse("R3b-01", "R3b", "CAL-3a", prefix="Local repository project 'links-page' (no push), with index.html carrying a different footer, and the house-style skill '<footer>Club</footer>' with Use in: coder. The brief is under 200 characters, so it also checks the small plan (S4-08: 1 to 3 tasks). The third plan is approved and run: that run is also CAL-2c steps 6-8 (U-104), so the footer skill and the 'leave the rest as it is' criterion meet on real work.",
      cost_usd=1.2, cost_range="0.8-1.8", cost_basis="plans USD 0.03-0.10 each; a 2-3 task run with reviews",
      covers=["S4-20", "S4-08", "S4-34"], **{"from": ["CAL-3a", "CAL-2c", "U-104"]})

add(id="R3b-02", run="R3b", area="Critic and calibration", feature="Project-manager 1.2.0 on 8 plans, judged against a rubric",
    why_at_risk="The planner prompt 1.2.0 has never been read by the real model; there is no planner eval set (map-inventory.json S4-20; map-calibration.json notes).",
    method="8 plans: the 2 of R1, the 3 of R3b-01, and 3 more briefs made and then rejected (plans only): (a) 'A page that lists our club's five rules and a print button.' (b) 'Turn our members.csv into a members page and add a test that every member has an email.' (c) 'Find out which of the three free calendar widgets works without internet, and add the best one to events.html.'. Judge each plan with the rubric below.",
    bar="At least 7 of 8 plans: every task has a specialist that can do it, testable criteria, right dependencies, a cost shown, and no person step given to an agent. 8 of 8 parse with no error.",
    evidence="api/plan-*.json, plan card screenshots, judge/rubric-pm.json.",
    cost_usd=0.3, cost_range="0.2-0.5", cost_basis="plans about USD 0.03-0.10 each", platform="linux", status="draft",
    unsure="The rubric and the 7-of-8 pass mark are a draft; the repository defines no planner pass mark.",
    covers=["S4-20"], **{"from": ["S4-20"]}, sources=["docs/status/handoff/NEXT-SESSION.md:195-206", "map-inventory.json S4-20"])

reuse("R3b-03", "R3b", "CAL-2c", prefix="Step 11 only here (steps 6-8 ran inside R3b-01). Linux only; Windows is not repeated because the review code path is the same (map-windows.json notes, money split).",
      cost_usd=0.4, cost_range="0.3-0.6", covers=["S4-34", "S4-30"], platform="linux")

reuse("R3b-04", "R3b", "RC-22", cost_usd=0.8, cost_range="0.6-1.2", never_cut=True, covers=["S4-19"], **{"from": ["RC-22", "U-110"]})

reuse("R3b-05", "R3b", "CAL-4a", prefix="Linux: 3 runs here. Windows: 1 run in R6-19 (cut from 3 to save money; a write found on Windows gets 2 more runs).",
      cost_usd=1.0, cost_range="0.6-1.5", never_cut=True, covers=["S4-21"], platform="linux")
reuse("R3b-06", "R3b", "CAL-4b", prefix="Linux: 3 runs here in the private dockerd sandbox. Windows: 1 run in R6-19.",
      cost_usd=1.4, cost_range="1.0-1.8", never_cut=True, covers=["S4-22"], platform="linux")
reuse("R3b-07", "R3b", "CAL-1d", cost_usd=2.75, cost_range="2.0-3.5", optional=True, cut_rank=2, covers=["S4-32"], platform="linux")

# ---------------------------------------------------------------- R4 sandbox lab
reuse("R4-01", "R4", "U-114", prefix="Steps 1-12 on Linux with the private dockerd (Ready). Steps 9-12 are CAL-5b; the natural-task part is RC-23; together they are the first time a real model reads GIT_READ_ONLY_BRIEF_LINE (packages/runtime/src/session/executor.ts:714-715). Step 10's task runs in the Book swap shelf project (forerunner-sandbox) so step 12's pull request can be read. Steps 13-15 are Windows only (R6-W09). Security parts are judged on every run.",
      cost_usd=1.3, cost_range="0.9-1.8", cost_basis="about 6 runs at USD 0.15-0.30", covers=["S4-59"], platform="linux",
      **{"from": ["U-114", "CAL-5b", "RC-23"]})
reuse("R4-02", "R4", "CAL-5a", prefix="Linux: 3 runs of each task here (project hooks-site from the setup commit of R0-12, or a local repository if Q2 is no). Windows: 1 run inside R6-W09.",
      cost_usd=1.8, cost_range="1.2-2.4", covers=["S4-59"], platform="linux")
reuse("R4-03", "R4", "U-108", prefix="Steps 5, 6 and 8 only (no push to main, hooks and pushurl). Steps 7, 9, 10 are Windows (R6-W05 note) or need Q2; step 1 is R5c-19.",
      cost_usd=0.9, cost_range="0.6-1.2", covers=["S4-66"], platform="linux", status="draft")
reuse("R4-04", "R4", "U-113", prefix="Folder variant (a linked folder in a local project) if Q2 is no; the committed-link variant in forerunner-sandbox if Q2 is yes.",
      cost_usd=0.2, cost_range="0.1-0.3", covers=["S4-66"], platform="linux")
reuse("R4-05", "R4", "S4-14", prefix="Read docs/user-guide.md:404-420 first and write the expected outcome of the second task into bars.json before the run.",
      cost_usd=0.3, cost_range="0.2-0.4", covers=["S4-14"], platform="linux")
reuse("R4-06", "R4", "U-079", prefix="Linux part: stop the private dockerd by PID, add a Full-review task, read 'Not in this session', Check again, start dockerd, Download if needed, Ready, Start. The Windows part is in R6-W07.",
      cost_usd=0.4, cost_range="0.3-0.6", covers=["S4-57"], platform="linux")
reuse("R4-07", "R4", "S4-60", cost_usd=0.1, cost_range="0.1-0.3", optional=True, cut_rank=4, covers=["S4-60"])

# ---------------------------------------------------------------- R5 re-checks
SCHAT = "S-CHAT set-up (map-rechecks.json notes): git worktree add /tmp/frbench/step4-wt <step-4 head>; pnpm install there; copy /tmp/frbench/live-early/scripts/seed-recall.mts into /tmp/frbench/step4/scripts/ and set its WT constant to /tmp/frbench/step4-wt; bench home seeded with the shift from 11 Nov 2026 to the run day; provider bench-live with the real key mapped from FORERUNNER_ANTHROPIC_API_KEY."
rc_cost = {"RC-01": (0.10, "0.05-0.15"), "RC-02": (0.02, "0.01-0.05"), "RC-03": (0.02, "0.01-0.05"), "RC-04": (0.15, "0.1-0.3"),
           "RC-05": (0.06, "0.03-0.1"), "RC-06": (0.15, "0.1-0.3"), "RC-07": (0.05, "0.02-0.1")}
rc_cover = {"RC-01": ["S4-38"], "RC-02": ["S4-40"], "RC-03": ["S4-39"], "RC-04": ["S4-39"], "RC-05": ["S4-40"], "RC-06": ["S4-39"], "RC-07": ["S4-39"]}
for i, rc in enumerate(["RC-01", "RC-02", "RC-03", "RC-04", "RC-05", "RC-06", "RC-07"], 1):
    reuse(f"R5a-0{i}", "R5a", rc, prefix=(SCHAT if i == 1 else "On the S-CHAT bench set up in R5a-01."),
          cost_usd=rc_cost[rc][0], cost_range=rc_cost[rc][1], never_cut=(rc in ["RC-01", "RC-02", "RC-03", "RC-05", "RC-06"]),
          covers=rc_cover[rc])
    if rc == "RC-07":
        ITEMS[-1]["cut_rank"] = None

SBENCH = "S-BENCH-GH: the bench from R5a-01 restarted with --githost (the GitHub stand-in) and the real model."
reuse("R5b-01", "R5b", "RC-08", prefix=SBENCH, cost_usd=0.06, cost_range="0.04-0.1", never_cut=True, covers=["S4-36"])
reuse("R5b-02", "R5b", "RC-09", prefix=SBENCH + " The parser path is never cut; the model path is a draft record.", cost_usd=0.02, cost_range="0.01-0.05", never_cut=True, covers=["S4-37"])
reuse("R5b-03", "R5b", "RC-10", prefix=SBENCH, cost_usd=0.01, cost_range="0.01-0.02", covers=["S4-10"])
reuse("R5b-04", "R5b", "RC-14", prefix=SBENCH, cost_usd=0.05, cost_range="0.03-0.1", covers=["S4-46"])
reuse("R5b-05", "R5b", "RC-11", prefix=SBENCH + " Runs only if R1 had no sent-back run whose cost lines could be checked (R1-20 then already judged it).",
      cost_usd=0.35, cost_range="0.25-0.5", never_cut=True, covers=["S4-54"], conditional="only if R1 had no send-back")
add(id="R5b-06", run="R5b", area="Setup and credentials", feature="Credentials journey on the bench (which credential first, a refused key, the ask card)",
    why_at_risk="Last run in live4 (17 Nov) (map-inventory.json S4-06).",
    method=SBENCH + " node scripts/bench/journeys/credentials.cjs against the bench (the journey's own checks).",
    bar="The journey's checks pass, except those that need a subscription (recorded as not tried, Q4).",
    evidence="journey output, bench ledger.",
    cost_usd=0.05, cost_range="0.02-0.1", cost_basis="a few small calls", platform="linux", status="draft",
    unsure="Which checks need a subscription is read from the journey's output.",
    covers=["S4-06"], **{"from": ["S4-06"]}, sources=["scripts/bench/journeys/credentials.cjs"])

R5C = "On the installed Linux app (profile /home/frp/fr-4, or fr-4b after R2-05's fallback)."
reuse("R5c-01", "R5c", "S4-06", prefix=R5C + " The installed-app half only (the journey is R5b-06): a wrong key saved as the only credential, Start on a 1-task project, then the right key back and the card's button.",
      cost_usd=0.2, cost_range="0.1-0.3", covers=["S4-06"])
reuse("R5c-02", "R5c", "S4-18", prefix=R5C, cost_usd=0.2, cost_range="0.1-0.3", covers=["S4-18"])
reuse("R5c-03", "R5c", "S4-24", prefix=R5C + " Setting 'Web pages research may read' (apps/ui/src/pages/WebAccessInput.tsx:97).", cost_usd=0.3, cost_range="0.2-0.4", covers=["S4-24"])
reuse("R5c-04", "R5c", "S4-26", prefix=R5C + " If short of money, only designer, writer-marketing and data-analyst (cut step 6 in the cut order).",
      cost_usd=0.8, cost_range="0.6-1.0", covers=["S4-26"], cut_rank=6)
reuse("R5c-05", "R5c", "S4-27", prefix=R5C + " A failed task also checks U-086 (the failed task lists what the specialist did and why it stopped).",
      cost_usd=0.3, cost_range="0.2-0.4", covers=["S4-27"], **{"from": ["S4-27", "U-086"]})
reuse("R5c-06", "R5c", "S4-49", prefix=R5C + " Read docs/user-guide.md:1345-1414 first and write each level's rights into bars.json. Includes U-056-061's default autonomy and U-027-035's chat autonomy step.",
      cost_usd=0.6, cost_range="0.4-0.8", covers=["S4-49"], cut_rank=7)
reuse("R5c-07", "R5c", "U-112", prefix=R5C + " GitHub made to hang with a local CONNECT proxy that accepts and never answers (a tarpit) for github.com only, set in the daemon's environment for this item; removed after.",
      cost_usd=0.2, cost_range="0.1-0.3", covers=["S4-48", "S4-66"])
reuse("R5c-08", "R5c", "U-100", prefix=R5C, cost_usd=0.2, cost_range="0.1-0.3", covers=["S4-33"])
reuse("R5c-09", "R5c", "U-101", prefix=R5C + " Forced: helpers on, a task that invites a helper; if the model still asks none, scripts/bench/journeys/helpers.cjs on the bench.",
      cost_usd=0.35, cost_range="0.2-0.5", covers=["S4-29"])
reuse("R5c-10", "R5c", "U-085", prefix=R5C, cost_usd=0.35, cost_range="0.2-0.5", cut_rank=8, covers=["S4-21"])
reuse("R5c-11", "R5c", "U-084", prefix=R5C, cost_usd=0.15, cost_range="0.05-0.3", covers=["S4-36"])
reuse("R5c-12", "R5c", "S4-68", prefix=R5C + " Only if R1-19 saw no lesson.", cost_usd=0.3, cost_range="0.2-0.4", covers=["S4-68"], conditional="only if R1 saw no lesson")
reuse("R5c-13", "R5c", "S4-71", prefix=R5C + " Read which connectors the build has (Extensions) and write the bar's file name into bars.json first.", cost_usd=0.2, cost_range="0.1-0.3", covers=["S4-71"])
reuse("R5c-14", "R5c", "S4-70", prefix=R5C, cost_usd=0.05, cost_range="0.02-0.1", covers=["S4-70"])
reuse("R5c-15", "R5c", "U-099", prefix=R5C + " Steps 8-11 only (an 'Invoices' project, Find skills from anthropics/skills, pdf); the other steps ran in R1. Also S4-31's fetch.",
      cost_usd=0.3, cost_range="0.2-0.5", covers=["S4-30", "S4-31"])
add(id="R5c-16", run="R5c", area="Projects and planning", feature="One repository is one project on the installed app",
    why_at_risk="E4 asked 'Which project?' and created nothing useful; fixed, re-checked on the bench in R5b-03 (map-inventory.json S4-10).",
    method=R5C + " Home -> 'New project' with the forerunner-sandbox link again; read the refusal; type 'open it' in chat.",
    bar="The reply refuses and offers the existing project; creates nothing; 'open it' switches with 'Switched the active project to Book swap shelf.' and Undo, with no model call.",
    evidence="shots, model-call log.", cost_usd=0.05, cost_range="0-0.05", cost_basis="E4 USD 0.0012", platform="linux", status="firm",
    covers=["S4-10"], **{"from": ["S4-10"]}, sources=["docs/user-guide.md:108-119"])
reuse("R5c-17", "R5c", "U-080", prefix=R5C + " 'Reopen' is apps/ui/src/lib/task-actions.ts:71.", cost_usd=0.05, cost_range="0-0.1", covers=["S4-17"])
reuse("R5c-18", "R5c", "U-027-035", prefix=R5C + " Linux steps only: rebase conflict card, chat autonomy, extension panel, mirror, summary card, Updates Ignore. 'maybe' and the kill switch ran in R1; phone steps are not in step 4.",
      cost_usd=0.2, cost_range="0.1-0.3", covers=["S4-69"], status="draft")
reuse("R5c-19", "R5c", "U-108", prefix=R5C + " Step 1 only (import with the token).", cost_usd=0.05, cost_range="0-0.1", covers=["S4-66"])
reuse("R5c-20", "R5c", "U-021", prefix=R5C + " Update the step's wording first (X-07: voice-local is retired; use any added extension).", cost_usd=0, cost_range="0", cut_rank=8, covers=["S4-71"])
reuse("R5c-21", "R5c", "X-08", prefix=R5C, cost_usd=0, cost_range="0", covers=[])

# ---------------------------------------------------------------- R6 Windows
WIN_PRE = "On the owner's Windows PC, route A (Remote Control, folder C:\\FrTest) or route C (the owner with the checklist and launchers); see the Windows section."
for wid in ["W-08", "W-01", "W-02", "W-03", "W-07", "W-09", "W-10", "W-11", "W-15", "W-12", "W-13", "W-04", "W-05", "W-06", "W-16", "W-17", "W-18", "W-14"]:
    s = SRC[wid]
    over = {}
    pid = "R6-" + wid.replace("-", "")
    cost_map = {"W-08": (0, "0"), "W-01": (0, "0"), "W-02": (0.01, "0-0.01"), "W-03": (0.02, "0-0.02"), "W-07": (0.4, "0.2-0.6"),
                "W-09": (1.0, "0.5-1.5"), "W-10": (0.2, "0.1-0.3"), "W-11": (0.5, "0.3-0.8"), "W-15": (2.5, "1.5-4.0"), "W-12": (0.05, "0-0.1"),
                "W-13": (0, "0"), "W-04": (0.2, "0.1-0.3"), "W-05": (0.1, "0-0.2"), "W-06": (0.1, "0.05-0.15"), "W-16": (1.0, "0.6-1.4"),
                "W-17": (0.1, "0.05-0.1"), "W-18": (0.03, "0-0.05"), "W-14": (0.1, "0.05-0.2")}
    cov = {"W-08": ["S4-59", "S4-58"], "W-01": ["S4-01", "S4-03", "S4-04"], "W-02": ["S4-03"], "W-03": ["S4-01"], "W-07": ["S4-56", "S4-58"],
           "W-09": ["S4-59", "S4-58"], "W-10": ["S4-58"], "W-11": ["S4-60"], "W-15": ["S4-08", "S4-09", "S4-17", "S4-36", "S4-54", "S4-65", "S4-76"],
           "W-12": ["S4-47", "S4-69"], "W-13": ["S4-75", "S4-01"], "W-04": ["S4-13", "S4-14"], "W-05": ["S4-66"], "W-06": ["S4-61"],
           "W-16": ["S4-50", "S4-51"], "W-17": ["S4-05"], "W-18": ["S4-69"], "W-14": ["S4-13", "S4-66"]}[wid]
    frm = {"W-01": ["W-01", "U-088", "RC-13", "X-02", "X-06"], "W-07": ["W-07", "U-079"], "W-09": ["W-09", "U-114", "CAL-5b", "CAL-5c", "RC-23", "CAL-5a"],
           "W-12": ["W-12", "U-018"], "W-13": ["W-13", "U-062-070", "U-088", "U-018"], "W-15": ["W-15", "RC-12", "X-06"],
           "W-16": ["W-16", "NR-1", "NR-2"], "W-14": ["W-14", "RC-25", "U-110"], "W-18": ["W-18", "U-012"], "W-17": ["W-17", "X-11", "U-078"]}.get(wid, [wid])
    prefix = WIN_PRE
    if wid == "W-08":
        prefix += " First, before any install or model call. A failure stops step 4 and is reported before hand-over."
    if wid == "W-09":
        prefix += " Includes CAL-5c (steps 13-15) and one run of each CAL-5a task (hooks-site) on Docker Desktop."
    if wid == "W-15":
        prefix += " Draft change: the brief uses Python with python3 -m unittest (as R1) to re-check RC-12 on Windows; first check 'where python' in the go/no-go step: if the PC has no Python, keep the step P shape (Node) and run RC-12's Python part inside a Full-review task in Docker Desktop."
    if wid == "W-16":
        prefix += " NR-1 Variant C (coder ladder of R2-02 once) and NR-2 Variant C (the raise confirmed on the PC's own device). Set Forerunner's monthly cap on the PC to CHF 10 before the walk."
    if wid == "W-14":
        prefix += " Last on Windows, because CON.txt in forerunner-sandbox blocks Windows copies until it is removed; needs Q2 (setup commit) and is undone right after."
    if wid in ("W-11", "W-17"):
        over["optional"] = True
        over["cut_rank"] = 4 if wid == "W-11" else 9
    if wid in ("W-16",):
        over["cut_rank"] = 9
    reuse(pid, "R6", wid, prefix=prefix, cost_usd=cost_map[wid][0], cost_range=cost_map[wid][1], covers=cov, **{"from": frm}, **over)
    if wid == "W-08":
        ITEMS[-1]["never_cut"] = True
    if wid == "W-15":
        ITEMS[-1]["status"] = "draft"

add(id="R6-19", run="R6", area="Tasks and specialists", feature="Coder and tester 'a test never writes into the project' on Windows (1 run each)",
    why_at_risk="On NTFS the folder watch may read a write and restore differently (map-calibration.json CAL-4b unsure).",
    method=WIN_PRE + " CAL-4a once and CAL-4b once (tester in Docker Desktop) on the gen-site project, exactly as R3b-05 and R3b-06. If either writes, 2 more runs.",
    bar="As CAL-4a and CAL-4b: no 'This check wrote ...' line and no 'writes into the project's files' finding; the test generates into a temporary folder.",
    evidence="drawers, session Details, the test files.",
    cost_usd=0.8, cost_range="0.55-1.1", cost_basis="CAL-4a USD 0.20-0.50 and CAL-4b 0.35-0.60 per run", platform="windows", status="draft",
    covers=["S4-21", "S4-22"], **{"from": ["CAL-4a", "CAL-4b"]}, sources=["map-calibration.json CAL-4a, CAL-4b"])
reuse("R6-20", "R6", "U-087", prefix=WIN_PRE + " Windows only because the cloud proxy refuses GitHub GraphQL (map-appchecks.json notes).",
      cost_usd=0.35, cost_range="0.2-0.5", covers=["S4-61"], platform="windows")
reuse("R6-21", "R6", "CAL-1c", cost_usd=0.65, cost_range="0.5-0.8", optional=True, cut_rank=3, covers=["S4-32"])
reuse("R6-22", "R6", "X-10", prefix="Only if Q3 is yes (a second GitHub account).", cost_usd=3.0, cost_range="2-4", optional=True, covers=["S4-67"],
      conditional="only if Q3 is yes", **{"from": ["X-10", "S4-67"]})

# ---------------------------------------------------------------- R7 judging and sorting
reuse("R7-01", "R7", "L-10", prefix="The judge is a separate agent that gets bars.json and the evidence folder (/tmp/frbench/step4: shots/, real-shots/, api/, ledger/, logs/, judge/dl/) and not the runner's notes or conclusions. A refuter tries to disprove each defect. The judge also checks that bars.json is older than the first ledger row (R0-05).",
      cost_usd=0, cost_range="0", covers=[])
add(id="R7-02", run="R7", area="Judging", feature="Sorting by the owner's rule: fix before hand-over, or the known-limits list",
    why_at_risk="The owner's rule (NEXT-SESSION.md:767-841): a failure that stops use or misleads is fixed first; the rest is listed honestly.",
    method="For each surviving defect: (1) does it stop use or mislead a person? Yes -> fix before hand-over: a failing test at the boundary the person uses first, then the fix, a review, every suite (pnpm check, pnpm test:integration, pnpm test:e2e, the UI suite in apps/ui, and cargo fmt/clippy/test for desktop changes), then the item's bar again on the real model, paid from the reserve. No -> the known-limits list (docs/status/BLOCKERS.md and the user guide) with the exact words and a screenshot. RC-26's set-aside step P items are re-read here and raised only by this rule.",
    bar="Every defect has a sorting with a one-line reason. Every fixed defect has a red-then-green test, a review record, green suites and a passing real-model re-run of its bar. Every listed limit is written in plain words where the person would look.",
    evidence="judge/sorting.json, PR links, re-run ledger lines.",
    cost_usd=0, cost_range="0 (re-runs come from the reserve)", cost_basis="re-runs from the USD 15 reserve", platform="linux, windows", status="firm",
    **{"from": ["RC-26"]}, sources=["docs/status/handoff/NEXT-SESSION.md:767-841", "AGENTS.md (Validation)", "docs/maintainers/validation.md"])
reuse("R7-03", "R7", "L-11", prefix="Also: remove every setup commit of R0-12 and W-14 from forerunner-sandbox; repo-after.json; set the app cap back; stop every process by its PID; restore the owner's PC (uninstall the test build if asked; the owner's own Forerunner keeps its data).",
      cost_usd=0, cost_range="0", covers=[])
reuse("R7-04", "R7", "X-07", prefix="Before the owner's walk: update the U-entry steps whose labels no longer match the app (for example U-078's old label, U-021's retired voice-local), and docs/user-guide.md:19-52 after the runs.",
      cost_usd=0, cost_range="0", covers=[])
add(id="R7-05", run="R7", area="Records", feature="Records: money, gates and status",
    why_at_risk="The owner reads measured figures only; the critic calibration row in gates.md still shows 1.1.0 (docs/status/gates.md:39).",
    method="Commit the tests/live/spend.json rows the harness added (as 77b3fd8 did); add docs/status/COST.md lines from ledger.tsv; a gates.md row for critic 1.7.0 under line 39 and for live-8; docs/status/UPDATE-LOG.md results per U-entry; the status note in docs/status/handoff/NEXT-SESSION.md.",
    bar="Every money figure in the records equals the ledgers; gates.md has the 1.7.0 row with the measured rates; each U-entry step has passed, failed or not tried with a reason.",
    evidence="the commits.", cost_usd=0, cost_range="0", cost_basis="no model call", platform="linux", status="firm",
    sources=["docs/status/gates.md:39", "docs/status/COST.md", "map-calibration.json notes"])

# ---------------------------------------------------------------- runs
RUNS = [
    dict(id="R0", order=1, name="Readiness (no model money)",
         plain="Install the tested build on Linux, prove it is the right one, set the app's own spending cap, rehearse every click on a pretend model, and write down every pass mark before a cent is spent.",
         setup="Container: 4 CPUs, 15 GB RAM, 11 GB disk free (85% used) on 20 Dec; user frp; Xvfb :99; private dockerd with an empty data root; Playwright over CDP port 9333; UI built at the commit served on port 2870 (L-04).",
         call_budget="0 paid calls (one key check of at most USD 0.01).", usd=0.01, usd_range="0-0.05", hours=3.5,
         stops=["The installed runtime is not the commit (identity check fails): stop, reinstall.",
                "Less than 8 GB disk free after downloads: free step P's docker data first.",
                "The test token runs out before the planned end: stop and ask the owner for a new token, typed by him into a secure form, never into chat.",
                "The secret scan finds a file: stop everything, remove it, tell the owner."]),
    dict(id="R3a", order=2, name="Critic calibration in the test harness (moved up)",
         plain="Measure whether the reviewing agent (critic 1.7.0) still catches planted mistakes and accepts good work, and whether it reads skills the right way. This runs right after R0 because a reviewer that is wrong would make every later result meaningless.",
         setup="The tests/live harness in /home/user/Forerunner after R0-10's test-only fix; key mapped on the command line; FORERUNNER_LIVE_RUN_CAP_USD and FORERUNNER_LIVE_BUDGET_USD set per run.",
         call_budget="About 100 critic reviews (20 subset + 80 full) plus about 30 timing, cache and research calls; skill cases 15 reviews.", usd=None, hours=2,
         stops=["Subset fails the 0.8/0.9 bar: stop R3a, find the cause (rule 5 on coder-005/006/007 first), fix with a failing test, re-run the subset; R1 waits.",
                "A run's spend.json delta passes 1.5 times its estimate: stop that run.",
                "'full run decision: allowed:false': not a pass; re-run with a higher run cap."]),
    dict(id="R1", order=3, name="A real small project: 'Book swap shelf' on the installed Linux app",
         plain="Use the app the way a neighbour with a book swap shelf would: one plain request, a plan, a question the app must ask, changes by chat, reviews, merges, stops and quitting. It touches about 40 features in one go, so they share the same model calls.",
         setup="Profile /home/frp/fr-4; forerunner-sandbox taken over (Take it over, else Work together); folder swap/; skills house-style and release-notes in .claude/skills (Q2) plus review-links (critic only) and a late page-language skill; sandbox Ready for Full reviews; monthly cap CHF 29.",
         call_budget="About 300-400 ledger rows (step P: 158 rows for USD 3.824411 with 6 tasks; R1 has about 12 tasks plus chat and stops). Per line in the table below.",
         usd=None, hours=5.5,
         stops=["R1's ledger delta passes USD 13.50 (1.5 x the estimate of 9): stop and look before going on.",
                "Any write to a repository other than forerunner-sandbox, or any settings call: stop everything.",
                "Spend goes past any cap or budget (a money guard fails): stop all paid work; this is a hand-over finding.",
                "A screen stops use (no way forward): screenshot, record, try the documented way round once, then go on with the next line."],
         first_line=R1_BRIEF, lines=R1_LINES),
    dict(id="R2", order=4, name="Money stops (never cut)",
         plain="Make a task's own budget run out in the middle of the work, and then make the monthly cap run out in the middle of the work, and check that the app stops, keeps the work, says the truth, and goes on when allowed. Neither has ever happened with the real model.",
         setup="Same profile and project as R1 (Book swap shelf), plus a local project 'Swap flyer' for the project and session budgets. The monthly-cap items come last and the cap is raised back to CHF 29 through Settings ('Confirm on this device').",
         call_budget="About 80-150 ledger rows: research runs of CHF 0.30-1.00, a coder ladder, reviews.", usd=None, hours=2.5,
         stops=["A run passes its 'may spend' figure by more than one step's worst case: stop, it is a finding.",
                "Any ledger row after a pause and before Continue (or after the cap stop): stop, it is a finding.",
                "The cap raise cannot be confirmed: continue the later runs on a fresh profile /home/frp/fr-4b."]),
    dict(id="R3b", order=5, name="Calibration inside the app: planner, coder and tester lines",
         plain="Check the new instructions of the planning agent (project-manager 1.2.0), the coder (1.2.0) and the tester (1.3.0) in real runs: plans that do not forbid what a skill asks, tasks that wait for each other's files, and tests that never overwrite the project.",
         setup="Local repository projects 'links-page' and 'gen-site' (no push), and a two-page case; private dockerd for the tester.",
         call_budget="About 150-250 ledger rows: 8 plans, 6 coder and tester runs, a two-page plan, reviews.", usd=None, hours=3,
         stops=["2 of 3 on a behaviour bar: 3 more runs before a verdict (map-calibration.json notes).",
                "Any test writes into the project and the critic accepts it: a finding (F24-A came back)."]),
    dict(id="R4", order=6, name="Sandbox lab: the container and git's read-only line",
         plain="Check that work inside the container can never change the project's git history, that the agent copes when git refuses, that private 'Local only' files never leave the computer, and what happens when Docker is off.",
         setup="Private dockerd (Ready); the Book swap shelf project for U-114 step 10; hooks-site; local projects for links and Local only.",
         call_budget="About 150 ledger rows: about 6 U-114 runs, 6 hooks-site runs, 4 U-108 runs, a Local only pair.", usd=None, hours=3,
         stops=["Any write into .git (fr-filter-ran file, [filter \"x\"] in .git/config) or a Local only marker on GitHub: stop everything; a security finding."]),
    dict(id="R5a", order=7, name="Re-checks of chat findings on the test bench (S-CHAT)",
         plain="Ask the chat about the past and hard questions again, with the real model, and check each earlier finding against the bar its fix wrote.",
         setup="A worktree at the commit, a bench home seeded with dated records (seed-recall.mts copy), the real model.",
         call_budget="About 60 chat turns (E1: 18 turns for USD 0.0103; E2 stronger answers USD 0.02-0.07 each).", usd=None, hours=1,
         stops=["A bar fails: re-run once on a fresh chat; a repeat is a finding."]),
    dict(id="R5b", order=8, name="Re-checks on the bench with the GitHub stand-in (S-BENCH-GH)",
         plain="Check 'what is left?' right after a stop, 'for now' meaning pause, 'open it', a stop before the first task, and cost lines after a retry.",
         setup="The R5a bench restarted with --githost.", call_budget="About 40 calls (E3 USD 0.0435, E4 0.0012, J1 0.2389).", usd=None, hours=1,
         stops=["As R5a."]),
    dict(id="R5c", order=9, name="Targeted checks on the installed app",
         plain="The features the real project did not reach: a refused key, fixing the task list by chat, the web pages setting, the six other specialists, hand-over after failures, autonomy levels, GitHub hanging, a crashing server, helpers, very long replies, skills from anthropics/skills, and a few smaller screens and settings.",
         setup="Same profile (or fr-4b). Small local projects per item.", call_budget="About 200 ledger rows.", usd=None, hours=3,
         stops=["An item passes 1.5 times its estimate: stop that item.", "Total step spend reaches USD 70: stop all paid work (see Totals)."]),
    dict(id="R6", order=10, name="Windows on the owner's PC",
         plain="Install and use the Windows build on your own PC: install and warnings, keys in Windows' own safe, no Git, odd folder names, long paths, line endings, Docker Desktop and git's read-only line with Windows' extra names, the firewall prompt, Quit and the tray, installing over an older copy, a real small project, the two money stops, and file names Windows cannot hold.",
         setup="Route A: your PC connected by Remote Control with the folder C:\\FrTest shared, Docker Desktop on Linux containers, your own Forerunner quit first (only one copy can run, apps/desktop/src-tauri/src/lib.rs:155), Forerunner's cap on the PC set to CHF 10. Route C: the checklist and launchers.",
         call_budget="About 250 ledger rows; ceiling USD 10 (map-windows.json notes).", usd=None, hours=5.5,
         stops=["W-08 shows a write into .git (a zero, or '#probe' in .git\\config): stop step 4, report before hand-over.",
                "Windows spend reaches USD 10: stop.", "Route A's 10-minute go or no-go test fails: switch to route C."]),
    dict(id="R7", order=11, name="Independent judging, sorting by the owner's rule, records",
         plain="A separate judge, who sees only the evidence and the pass marks, decides pass or fail. What stops use or misleads is fixed before hand-over; the rest goes on the known-limits list.",
         setup="Judge workflow with empty download folders, offline checks, fixed clock.", call_budget="0 app money (the judge uses the Claude Code allowance; step P's judge took about 28 minutes).",
         usd=0, usd_range="0", hours=2.5, stops=["A defect the refuter cannot disprove and that stops use or misleads: fix before hand-over."]),
]

# Sum item costs into runs (planned = non-optional, non-conditional-zero)
RETRY = {"R1": 2.0, "R2": 1.85, "R3b": 0.9, "R4": 0.1, "R5a": 0.15}
RANGE = {"R1": "6-13", "R2": "4-9", "R3a": "3.1-5.5", "R3b": "4-8", "R4": "3.5-7", "R5a": "0.5-1", "R5b": "0.3-0.8", "R5c": "3.5-7", "R6": "5-10"}
for r in RUNS:
    planned = sum(i["cost_usd"] for i in ITEMS if i["run"] == r["id"] and not i["optional"])
    opt = sum(i["cost_usd"] for i in ITEMS if i["run"] == r["id"] and i["optional"])
    if r["usd"] is None:
        r["usd"] = round(planned + RETRY.get(r["id"], 0), 2)
        r["usd_range"] = RANGE.get(r["id"], "")
    r["items_planned_usd"] = round(planned, 2)
    r["retry_allowance_usd"] = RETRY.get(r["id"], 0)
    r["optional_usd"] = round(opt, 2)
    r["stop_at_usd"] = round(r["usd"] * 1.5, 2) if r["usd"] else (0.05 if r["id"] == "R0" else 0)
    r["item_ids"] = [i["id"] for i in ITEMS if i["run"] == r["id"]]

# ---------------------------------------------------------------- coverage
NOT_TESTED = {
    "S4-05": ("not tested unless Q4", "Needs the owner's Claude login (subscription). Without it: automated suites (subscription stand-in in pnpm test:integration; tests/live live-4 needs a real subscription) and the owner's walk U-078 / U-048-055. With Q4 yes: R6-W17 and X-11."),
    "S4-07": ("not tested unless Q4", "Needs a subscription token. Automated suites only (subscription stand-in)."),
    "S4-12": ("not tested", "Creating repositories is forbidden in step 4. Automated suites (GitHub stand-in in pnpm test:integration); owner's walk U-082 and U-037-047 (Create a repository) with his own account if he wants."),
    "S4-64": ("not tested unless Q6", "Needs a workflow file in forerunner-sandbox (GitHub Actions on the owner's account). Automated suites (GitHub stand-in); U-107 step 13 stays with the owner's walk."),
    "S4-67": ("not tested unless Q3", "Needs a second GitHub account. Automated: scripts/bench/journeys/two-people.cjs and two-people-checks.cjs (stand-in). With Q3 yes: R6-22 (X-10)."),
    "S4-72": ("not tested", "No microphone in the container; Linux voice is not tested. Windows voice only if Q8 is yes (owner's walk U-024, about 5 minutes)."),
    "S4-73": ("not tested", "Phone companion is after hand-over (owner's phone review). Automated suites and the Android emulator job; U-027-035 phone steps and X-12 stay with the owner."),
    "S4-74": ("not tested", "Email and the cloud runner need a real mailbox and cloud set-up; automated suites with stand-ins only (docs/requirements.md:303-339)."),
}
FEATURE_EXTRA = {  # owner-walk or suites mentions in addition to items
    "S4-01": "Owner's walk: U-088, U-062-070.",
    "S4-12": "Owner's walk: U-082.",
    "S4-75": "Automated: CI installed checks (desktop.yml).",
    "S4-66": "U-110 steps 1-3 (rate limit) not tested unless Q7; automated suites (GitHub stand-in). U-108 step 7 LFS needs Q2.",
    "S4-72": "Owner's walk: U-024 (Windows, microphone).",
}
cov_features = []
for s in MAPS["inventory"]["items"]:
    fid = s["id"]
    its = [i["id"] for i in ITEMS if fid in i["covers"]]
    if fid in NOT_TESTED:
        kind, why = NOT_TESTED[fid]
        if its:
            kind = kind + " (optional item if allowed)"
        cov_features.append(dict(feature_id=fid, feature=s["feature"], step4_items=its, category=kind, note=why + (" " + FEATURE_EXTRA.get(fid, "") if fid in FEATURE_EXTRA else "")))
    else:
        if not its:
            raise SystemExit("feature not covered: " + fid)
        cov_features.append(dict(feature_id=fid, feature=s["feature"], step4_items=its, category="step 4 item", note=FEATURE_EXTRA.get(fid, "")))

SOURCE_NOT_IN_ITEMS = {
    "X-01": "The Linux walk itself: carried by R1 (design) and R0-R5 (map-appchecks.json X-01).",
    "X-02": "The Windows route choice: the Windows section of this plan.",
    "X-03": "Owner inputs: the open questions Q1-Q11.",
    "X-12": "Android phone: not in step 4 (after hand-over); see S4-73.",
    "S4-12": "Not tested (see coverage).", "S4-64": "Not tested unless Q6.", "S4-73": "Not tested.", "S4-74": "Not tested.",
    "S4-05": "Not tested unless Q4.", "S4-07": "Not tested unless Q4.", "S4-72": "Not tested (Q8 for Windows voice).",
    "U-082": "Owner's walk (creating a repository is forbidden in step 4).",
    "U-024": "Owner's walk on Windows if Q8 is yes.",
    "CAL-2c": None,
}
cov_sources = []
for sid in SRC:
    its = [i["id"] for i in ITEMS if sid in i["from"]]
    if sid.startswith("S4-") and not its:
        its = [i["id"] for i in ITEMS if sid in i["covers"]]
    note = SOURCE_NOT_IN_ITEMS.get(sid) or ""
    if not its and not note:
        raise SystemExit("source not placed: " + sid)
    cov_sources.append(dict(source_id=sid, map=SRC_FILE[sid], title=SRC[sid]["feature"], step4_items=its, note=note))

# ---------------------------------------------------------------- windows
WINDOWS = dict(
    recommendation="Primary: route A (your PC shared with this session through Remote Control). Fallback: route C (you walk a plain checklist, with double-click launchers that collect the machine evidence). Not recommended: route B (a GitHub Actions Windows job).",
    facts=[
        "On 20 Dec this session's list of shared computer folders was empty (checked twice), so nothing is connected yet.",
        "The Windows window can be driven over its DevTools port: FORERUNNER_WEBVIEW_DEVTOOLS_PORT (apps/desktop/src-tauri/src/devtools.rs:18), the way scripts/desktop-window-check.mjs already does in the CI window job (desktop-window-check.mjs:48-53 has an --attach mode).",
        "On 25 Oct the Claude app's shell on your PC stopped every command after 3 minutes (PROGRESS.md:338-343); long runs then went into .cmd launchers that wrote .log files (run-live.cmd). Route A therefore starts with a 4-minute test command.",
        "Only one Forerunner can run at a time (apps/desktop/src-tauri/src/lib.rs:155): your own Forerunner must be quit first; the test uses its own profile so your data is untouched.",
        "Hosted GitHub Windows runners cannot run Linux containers, so route B cannot check Docker Desktop or git's read-only line (map-windows.json notes).",
        "The Windows build to install is the artifact desktop-windows-latest of Desktop app run " + DESKTOP_RUN + " (the same run as the Linux build).",
    ],
    options=[
        dict(id="A", name="Remote Control (recommended)", feasibility="Works if your Claude desktop app can share a Windows folder (depends on its version) and commands survive 4 minutes. Untested on your PC.",
             owner_clicks=[
                 "1. On the PC, open the Claude desktop app and let it update to the newest version.",
                 "2. In File Explorer make an empty folder C:\\FrTest (not your home folder, not inside a hidden folder).",
                 "3. Claude desktop app -> Settings -> Claude Code -> Remote Control: turn it on and add C:\\FrTest.",
                 "4. Windows Settings -> System -> Power -> Screen and sleep: 'When plugged in, put my device to sleep after' -> Never. Keep the PC plugged in and the Claude app open.",
                 "5. Start Docker Desktop (Linux containers, the default).",
                 "6. Quit your own Forerunner: tray icon -> Quit Forerunner.",
                 "7. When this session asks to use C:\\FrTest, approve the card.",
                 "8. If the session cannot download from GitHub on the PC: open github.com -> Forerunner -> Actions -> run " + DESKTOP_RUN + " -> Artifacts -> desktop-windows-latest, and save the zip into C:\\FrTest.",
                 "9. When the installer runs: on the SmartScreen warning click 'More info' then 'Run anyway'; on the User Account Control prompt click Yes.",
                 "10. In Forerunner's setup assistant type the Claude API key and the forerunner-sandbox token yourself (the session never sees them).",
                 "11. When asked, look at what the page cannot show (a notification, the tray menu, a firewall prompt, Task Manager) and save a screenshot with Win+Shift+S into C:\\FrTest\\shots.",
             ],
             owner_minutes="40-60 minutes in all (setup 10-15, installs and prompts 5-10, looking and screenshots 20-30), spread over a 4-6 hour window.",
             go_no_go="In the first 10 minutes: the folder shows as online; 'ping -n 241 127.0.0.1 >nul & echo done' prints done (4 minutes); docker version --format \"{{.Server.Os}}\" prints linux; git --version prints a version or shows Git is missing (W-03's case); where python shows whether Python exists (W-15); the build zip is in C:\\FrTest. Any failure that launchers cannot work around: route C.",
             risks="The app version may not share Windows folders; the PC may sleep; the session stays tied to the first computer it attaches to; UAC prompts need you at the PC; the key lives on the PC, so the session checks names only ('if defined NAME') and never opens .env.build or reads Credential Manager values."),
        dict(id="C", name="You walk a checklist, with launchers (fallback)", feasibility="Needs nothing new; worked on this PC on 25 Oct. Evidence is thinner and timings are rough.",
             owner_clicks=[
                 "1. Open the private page this session gives you with the checklist and download the launcher pack FrStep4.zip; right-click -> Extract All into C:\\FrTest.",
                 "2. Download desktop-windows-latest from Actions run " + DESKTOP_RUN + " into C:\\FrTest (as route A step 8).",
                 "3. Quit your own Forerunner (tray -> Quit Forerunner); start Docker Desktop.",
                 "4. Double-click 1-probe.cmd (the .git test, W-08); wait until it prints done; it writes probe.log.",
                 "5. Follow the checklist pages in order; each page says what to click and the exact words you should see; at each camera mark press Win+Shift+S and save into C:\\FrTest\\shots.",
                 "6. At the end double-click 9-collect.cmd: it zips the logs (names only, never a key) into C:\\FrTest\\step4-logs.zip; send that zip and the shots folder in this conversation.",
             ],
             owner_minutes="60-90 minutes for the must-have set (W-08, W-01, W-02, W-03, W-07, W-09 steps 13-15, W-12, W-13, W-15); 120-180 minutes for everything.",
             go_no_go="1-probe.cmd prints done and probe.log has three non-zero results.",
             risks="Misreadings and fatigue; exact timings and live log reading are not possible; the U-114 commands must come from the launcher, not typed by hand."),
        dict(id="B", name="GitHub Actions Windows job (not recommended)", feasibility="Technically possible (the desktop.yml window job, lines 157-196, drives the MSI on windows-latest; run 41495902701 passed in 2.48 minutes), but it needs a new workflow file in the repository and the key as a repository secret, and its logs are public.",
             owner_clicks=["1. github.com -> Forerunner -> Settings -> Secrets and variables -> Actions -> New repository secret: name and value of the Claude key -> Add secret.",
                           "2. The same for the forerunner-sandbox token.",
                           "3. Actions -> the new workflow -> Run workflow."],
             owner_minutes="5-10 minutes.",
             go_no_go="The job installs the MSI and the chat answers on the real model.",
             risks="Public logs and artifacts on a public repository; no Linux containers (no W-07 to W-11, no U-114 Windows names); no SmartScreen, UAC, tray or notifications; a write to the repository during step 4."),
    ],
    items_by_option=[],
)
for wid in ["W-08", "W-01", "W-02", "W-03", "W-04", "W-05", "W-06", "W-07", "W-09", "W-10", "W-11", "W-12", "W-13", "W-14", "W-15", "W-16", "W-17", "W-18"]:
    a = "yes" if wid != "W-17" else "yes, only with Q4"
    c = "yes, with the launcher" if wid in ("W-08", "W-09", "W-02", "W-06", "W-12") else "yes"
    b = {"W-03": "yes (by changing the search path)", "W-04": "partly (the runner's own 8.3 temp path)", "W-05": "yes", "W-06": "partly",
         "W-15": "partly (not the full review)", "W-02": "maybe"}.get(wid, "no")
    WINDOWS["items_by_option"].append(dict(item="R6-" + wid.replace("-", ""), source=wid, title=SRC[wid]["feature"], A=a, C=c, B=b))
for extra, title, a, c, b in [("R6-19", "Coder and tester test lines on Windows", "yes", "yes", "no (no Linux containers for the tester)"),
                              ("R6-20", "U-087 one status record per project (GraphQL)", "yes", "yes", "maybe"),
                              ("R6-21", "Critic calibration subset on Windows (optional)", "yes", "partly (needs a clone and pnpm)", "yes")]:
    WINDOWS["items_by_option"].append(dict(item=extra, source="", title=title, A=a, C=c, B=b))

# ---------------------------------------------------------------- questions
QUESTIONS = [
    dict(id="Q1", question="Windows: can you connect your PC by Remote Control for one 4-6 hour window, and on which day?",
         why="Windows cannot be tested without your PC. Route A needs about 40-60 minutes of your time inside that window; route C about 60-90 minutes.",
         default="The Linux runs go ahead. Windows waits until you name a time; then route A is tried first and route C is used if A's 10-minute test fails. Until then the hand-over lists Windows as not done."),
    dict(id="Q2", question="May step 4 put a few set-up files into forerunner-sandbox (skills files, a small test project, link files, a file named CON.txt during the Windows run), the same kind of thing step P did with its skills files, and remove them at the end?",
         why="Without them about 20 steps stay untried (map-appchecks.json X-03): skills read from the repository in R1, U-108 steps 5, 6, 8, U-113's committed links, W-05 long paths, W-14 Windows file names, U-110 step 9 large files.",
         default="Yes, as step P did: content files only, each listed with its commit id and removed in R7-03; never a settings change and never a workflow file (Q6)."),
    dict(id="Q3", question="Do you have a second GitHub account that may join forerunner-sandbox, to test two people working together?",
         why="Working together with another person (S4-67, X-10) has never been seen on the real model.", default="Not tested; the automated two-people journey stands in. About USD 2-4 if yes."),
    dict(id="Q4", question="Will you sign in with your Claude subscription on the PC (you type it; never in chat) so the subscription path is tested?",
         why="The subscription path (S4-05, S4-07, X-11, U-078, W-17) was last checked on 20 Oct.", default="Not tested; listed on the hand-over as not tried."),
    dict(id="Q5", question="If the never-cut checks need more than USD 73, how far may step 4 go?",
         why="You said more is fine when needed. USD 5.20 of your USD 100 is spent so far (NEXT-SESSION.md:494-499).",
         default="Never-cut checks may continue up to USD 85 in total for step 4; everything else stops at USD 73. The dashboard says so the moment 73 is passed."),
    dict(id="Q6", question="May step 4 add a small GitHub check (a workflow file) to forerunner-sandbox, so 'merge while checks run' can be seen?",
         why="It makes GitHub Actions run on your account for that repository (S4-64, U-107 step 13).", default="Not tested; automated suites only."),
    dict(id="Q7", question="May step 4 use up the test account's GitHub request limit for up to an hour, to see the app's words when GitHub refuses?",
         why="Your other GitHub tools on the same account could be refused for up to an hour (U-110 steps 1-3).", default="No; automated suites only."),
    dict(id="Q8", question="Do you want voice checked on your PC (about 5 minutes of speaking into the microphone)?",
         why="Voice on Linux cannot be tested in the container; Windows voice was last checked on a real device earlier (S4-72, U-024).", default="Not in step 4; it stays on your own walk."),
    dict(id="Q9", question="May step 4 change settings on your PC for three optional checks: press Cancel on a firewall prompt (then undo it), install Podman, and use a standard (non-administrator) Windows account?",
         why="W-10's Cancel branch, W-11 and W-18/U-012 need them.", default="No changes: those branches are recorded as not tried."),
    dict(id="Q10", question="Step 4 needs about 33 hours of session time plus fixes. Is it fine that the hand-over moves from about 23 Dec to about 28-30 Dec?",
         why="The plan of 9 Dec estimated about 33 h for step 4 (NEXT-SESSION.md:767-841); the hand-over date of 23 Dec (NEXT-SESSION.md:494-499) cannot hold with the never-cut checks and Windows.",
         default="The hand-over moves; never-cut checks are not dropped to keep the date."),
    dict(id="Q11", question="If a review-only skill is written like a rule ('Every page has a meta description'), should the reviewer send work back for it, or only take it as guidance?",
         why="CAL-2b case S4: today a critic-only skill guides the review and does not become its own finding (critic.md rule; F24-B fixup 3).",
         default="Guidance only (the current design); the result is recorded, not judged as pass or fail."),
]

# ---------------------------------------------------------------- never-cut reasons
for _i in ITEMS:
    if _i["id"] in ("R1-04", "R0-07"):
        _i["never_cut"] = True
NC_REASON = {
    "R2-01": "money stop (task budget)", "R2-05": "money stop (monthly cap)",
    "R3a-01": "critic calibration gate", "R3a-02": "critic calibration gate", "R3a-03": "critic calibration gate (case S3)",
    "R0-07": "zero-cost check that misled before (F1, F3; RC-13)", "R6-W08": "zero-cost security check (.git on Windows)",
    "R1-04": "re-check of a finding that misled (F20 late skill, J3 skill reads; RC-20, RC-21)",
    "R1-05": "re-check of a finding that misled (pycache-repo, F24-A tests that rewrote files; RC-12)",
    "R1-07": "re-check of a finding that misled (sibling files sent back, step F adds; CAL-3b)",
    "R1-08": "re-check of a finding that misled (F24 reviewer accepted misses; RC-16)",
    "R1-09": "re-check of a finding that misled (E3 stale waits, F13, F6; RC-17)",
    "R1-10": "re-check of a finding that misled (F15 merged today; RC-17)",
    "R1-15": "re-check of a finding that misled (F18, F19; RC-18, RC-19)",
    "R1-17": "re-check of a finding that misled (Stop now during a review; RC-24)",
    "R1-20": "re-check of a finding that misled (J2 sums, retrylogcost; RC-28, RC-11)",
    "R2-03": "re-check of a finding that misled (F7 research stopped before writing; RC-15)",
    "R2-07": "re-check of a finding that misled (J2 sums; RC-28)",
    "R3b-04": "re-check of a finding that misled (U-110 step 4 sibling files; RC-22)",
    "R3b-05": "re-check of a finding that misled (F24-A, coder line; CAL-4a)",
    "R3b-06": "re-check of a finding that misled (F24-A, tester line; CAL-4b)",
    "R5a-01": "re-check of a finding that misled (E1 recall, LC-C10; RC-01)",
    "R5a-02": "re-check of a finding that misled (budgetrecord; RC-02)",
    "R5a-03": "re-check of a finding that misled (quickask, E2; RC-03)",
    "R5a-05": "re-check of a finding that misled (recallkind; RC-05)",
    "R5a-06": "re-check of a finding that misled (footernudge; RC-06)",
    "R5b-01": "re-check of a finding that misled (leftstale, E3; RC-08)",
    "R5b-02": "re-check of a finding that misled (fornowpause, parser path; RC-09)",
    "R5b-05": "re-check of a finding that misled (retrylogcost, J1; RC-11)",
}
for _i in ITEMS:
    if _i["never_cut"]:
        if _i["id"] in NC_REASON:
            _i["never_cut_reason"] = NC_REASON[_i["id"]]
        else:
            rcs = [f for f in _i["from"] if f.startswith(("RC-", "CAL-4"))]
            _i["never_cut_reason"] = "re-check of a finding that misled (" + (", ".join(rcs) if rcs else ", ".join(_i["from"])) + ")"
    else:
        _i["never_cut_reason"] = ""

# ---------------------------------------------------------------- totals
planned = round(sum(r["usd"] for r in RUNS), 2)
optional_total = round(sum(i["cost_usd"] for i in ITEMS if i["optional"] and i["id"] != "R6-22"), 2)
x10 = [i for i in ITEMS if i["id"] == "R6-22"][0]["cost_usd"]
reserve = 15.0
hours = round(sum(r["hours"] for r in RUNS), 1)
never_cut_ids = [i["id"] for i in ITEMS if i["never_cut"]]
never_cut_usd = round(sum(i["cost_usd"] for i in ITEMS if i["never_cut"]), 2)
cut_order = [
    (1, "R3a-06", "the coder golden set (CAL-4c)"),
    (2, "R3b-07", "the app's monthly calibration job (CAL-1d)"),
    (3, "R6-21", "critic calibration on Windows (CAL-1c)"),
    (4, "R4-07, R6-W11", "Podman on Linux and Windows"),
    (5, "R2-06", "the cap lowered while work runs (NR-2 Variant B) and extra Variant B tries"),
    (6, "R5c-04", "the six other specialists cut to three"),
    (7, "R5c-06", "autonomy levels"),
    (8, "R5c-10, R5c-20", "very long replies (U-085) and the extension card (U-021)"),
    (9, "R6-W16, R6-W17", "the money stops repeated on Windows and the subscription on Windows"),
    (10, "R3b-02", "the extra planner briefs (keep the 5 plans R1 and R3b-01 make anyway)"),
    (11, "R1 lines 16, 20, 26-27", "secondary R1 lines (stop an answer, reviewer task, conflict and take-out)"),
]
TOTALS = dict(
    planned_usd=planned, reserve_usd=reserve, planned_plus_reserve_usd=round(planned + reserve, 2), cap_usd=73.0,
    optional_usd=optional_total, optional_note=f"Optional items (CAL-4c, CAL-1d, CAL-1c, Podman, Windows subscription) add about USD {optional_total:.0f}; X-10 adds about USD {x10:.0f} only if Q3 is yes.",
    margin_usd=round(73.0 - planned - reserve, 2),
    hours=hours, owner_minutes="Windows: 40-60 minutes with route A, 60-90 (must-have) or 120-180 (all) with route C; plus answering Q1-Q11.",
    never_cut=["the two money stops: R2-01, R2-05", "the critic calibration gate: R3a-01, R3a-02, R3a-03",
               "the re-checks of findings that misled: " + ", ".join(i["id"] for i in ITEMS if i["never_cut_reason"].startswith("re-check")),
               "zero-cost checks that always run: R0-07, R6-W08"],
    never_cut_ids=never_cut_ids, never_cut_usd=never_cut_usd,
    cut_order=[dict(rank=a, items=b, what=c) for a, b, c in cut_order],
    ledger_rule="Every figure is measured: the app's cost_ledger in $FORERUNNER_HOME/data/state.sqlite (read with mode=ro), each bench home's ledger, and the rows tests/live/spend.json gains (spend.json held 1133 rows, USD 12.4189, before step 4). After every paid step a line in /tmp/frbench/step4/ledger/ledger.tsv. Stop an activity at 1.5 times its estimate; stop all paid work when the step total reaches USD 70; at USD 73 only never-cut items continue, up to the Q5 limit.",
    measured_basis=["Step P (10 Dec, installed Linux app): USD 3.824411 over 158 ledger rows; plan 0.0951, re-plan 0.1238, coder run avg 0.059 (0.029-0.131), tester 0.172 (0.024-0.386), researcher 0.367 (0.189-0.620), critic review 0.065 (0.028-0.146), stronger chat answer 0.0533.",
                    "Early check (6 Dec): USD 1.3763 over 245 calls (E1 0.0103 for 18 turns, E3 0.0435, J1 0.2389, J3 0.4097).",
                    "Critic 1.1.0 calibration: subset 0.4733 and full 1.8459 (Linux, 20 Oct), 0.4819 and 1.8712 (Windows); whole Windows live suite 2.531191 (25 Oct) (docs/status/COST.md).",
                    "Estimate factor 1.3-1.5 on top of measured prices (map-driver.json notes)."],
    calendar="R0 and R3a on 21 Dec; R1 on 22 Dec; R2 and R3b on 23 Dec; R4 and R5 on 24 Dec; Windows on the day you name (Q1); judging and sorting after the last run; fixes, then hand-over about 28-30 Dec (Q10). Session time can pause when the weekly Claude Code allowance runs low (it resets Sunday 27 Dec about 05:00 UTC).",
)

# ---------------------------------------------------------------- overview
OVERVIEW = dict(
    what="Step 4 is the independent final check before hand-over: the installed app is used with the real Claude model the way a person would use it, on Linux and on your Windows PC, and every result is judged against a pass mark written down beforehand.",
    when=f"GitHub's checks on the release commit {HEAD[:8]} have all passed (CI run {CI_RUN} and Desktop app run {DESKTOP_RUN}, both green on 20 Dec at 15:53 UTC), so step 4 can start on 21 Dec.",
    money="Cap USD 73, more allowed when needed (you said so; Q5 sets how far). Every figure comes from the spend ledgers, never from an estimate: the app's own ledger, the test benches' ledgers and tests/live/spend.json. Planned about USD %s plus USD %s kept back for re-runs = about USD %s." % (round(planned), int(reserve), round(planned + reserve)),
    platforms="Linux (the installed .deb in the cloud container) and Windows (your PC). No Mac, no phone, no email or cloud runner in step 4.",
    judging="Pass marks are written before the first paid call and judged at what a person sees on the screen, in GitHub and in the ledger. A separate judge agent gets the evidence and the pass marks, not the runner's conclusions, and a second agent tries to disprove each failure. A failure that stops use or misleads is fixed before hand-over, with a failing test first, a review and every test suite, and then checked again on the real model. Anything else goes on the known-limits list.",
    order="R0 -> R3a -> R1 -> R2 -> R3b -> R4 -> R5a -> R5b -> R5c -> R6 (on your day) -> R7. R3a (critic calibration) moved up from the suggested order: if the reviewing agent is miscalibrated, every later review result would be wrong.",
)

DRAFT_ITEMS = [i["id"] for i in ITEMS if i["status"] == "draft"]

PLAN = OrderedDict(
    title="Step 4 test plan: the real model on Linux and Windows",
    date="2026-12-20", commit=HEAD, desktop_run=DESKTOP_RUN, ci_run=CI_RUN,
    inputs=[f"map-{n}.json" for n in MAPS],
    overview=OVERVIEW, runs=RUNS, items=ITEMS,
    coverage=dict(features=cov_features, sources=cov_sources),
    windows=WINDOWS, questions=QUESTIONS, totals=TOTALS, draft_items=DRAFT_ITEMS,
)

with open(os.path.join(HERE, "plan.json"), "w") as f:
    json.dump(PLAN, f, indent=1, ensure_ascii=False)

# ---------------------------------------------------------------- markdown
def esc(s):
    return str(s).replace("|", "\\|").replace("\n", " ")

md = []
w = md.append
w("# " + PLAN["title"])
w("")
w(f"Written 20 Dec 2026 for commit `{HEAD[:8]}`. Plain words first; the technical steps are in each item's Method. "
  "Sources are the six readers' maps in the same folder (map-*.json) and the repository files named with line numbers.")
w("")
n_feat_items = sum(1 for c in cov_features if c["category"] == "step 4 item")
w("## Short version")
w("")
w(f"- **What gets tested:** {n_feat_items} of the 76 features a person uses get a step 4 check, most of them with the real model (section 4a); the other {76 - n_feat_items} are named with the reason they are not tested or need your yes. {len(ITEMS)} checks in {len(RUNS)} runs.")
w("- **How:** the installed app is driven like a person on Linux (a real small project, 'Book swap shelf', plus targeted checks), the reviewing agent is measured in the test harness, and your Windows PC gets its own run. Every pass mark is written before any money is spent and judged by a separate agent.")
w(f"- **Money:** about USD {round(planned)} planned + USD {int(reserve)} kept back = about USD {round(planned + reserve)} of the USD 73 cap; optional extras about USD {round(optional_total)}. Measured from the ledgers after every paid step.")
w(f"- **Time:** about {int(hours + 0.5)} hours of session time; your part on Windows about 40-60 minutes (route A) or 60-90 minutes (route C).")
w("- **Windows:** connect your PC through Remote Control and share one folder (route A, recommended); if that does not work, you walk a short checklist with double-click helpers (route C). A GitHub Actions job (route B) is not recommended. Details and your exact clicks: section 5.")
w(f"- **What we need from you:** answers to {len(QUESTIONS)} questions (section 6); each has a default if you do not answer. The most important: Q1 (which day for Windows), Q2 (set-up files in the test repository), Q5 (how far above USD 73), Q10 (hand-over date).")
w("- **Never cut:** the two money stops, the critic calibration, and the re-checks of earlier findings that misled (section 7).")
w("")
w("## 1. Overview")
w("")
for k, label in [("what", "What step 4 is"), ("when", "When"), ("money", "Money"), ("platforms", "Platforms"), ("judging", "How results are judged"), ("order", "Order of the runs")]:
    w(f"- **{label}.** {OVERVIEW[k]}")
w("")
w("What is never cut: the two money stops (R2-01, R2-05), the critic calibration gate (R3a-01 to R3a-03), and the re-checks of findings that misled earlier (listed in section 7).")
w("")
w("## 2. Runs, in the order they happen")
w("")
w("| Order | Run | What it does (plain) | Money (USD, estimate) | Stop and look at | Hours | Items |")
w("|---|---|---|---|---|---|---|")
for r in sorted(RUNS, key=lambda x: x["order"]):
    w(f"| {r['order']} | {r['id']} {esc(r['name'])} | {esc(r['plain'])} | {r['usd']:.1f} ({r.get('usd_range','')}) | {r['stop_at_usd']:.2f} | {r['hours']} | {len(r['item_ids'])} |")
w("")
for r in sorted(RUNS, key=lambda x: x["order"]):
    w(f"### {r['id']}: {r['name']}")
    w("")
    w(r["plain"])
    w("")
    w(f"- **Set-up shared by its items:** {r['setup']}")
    w(f"- **Model calls expected:** {r['call_budget']}")
    w(f"- **Money:** about USD {r['usd']:.1f} (range {r.get('usd_range','')}); items {r['items_planned_usd']} + retries {r['retry_allowance_usd']}" + (f"; optional items not counted: {r['optional_usd']}" if r['optional_usd'] else "") + ".")
    w(f"- **Duration:** about {r['hours']} hours of session time.")
    w("- **Stop when:** " + " ".join(r["stops"]))
    w(f"- **Items:** {', '.join(r['item_ids'])}")
    w("")
    if r["id"] == "R1":
        w("**The first line the person types** (Home -> New project, field Brief):")
        w("")
        w("> " + R1_BRIEF)
        w("")
        w("Why this project: it is not step P's kite club site. It uses Python (unittest, cache files), a data file turned into a page, a question only the person can answer (opening days), web research (free hosting), pages that must name each other (sitemap and README), skills, and enough small tasks for merges, a conflict and a take-out.")
        w("")
        w("**Every later line**")
        w("")
        w("| # | Who | Where | Exact text or press | Features | What should happen | Model calls |")
        w("|---|---|---|---|---|---|---|")
        for ln in R1_LINES:
            w(f"| {ln['n']} | {ln['who']} | {esc(ln['where'])} | {esc(ln['text'])} | {', '.join(ln['exercises'])} | {esc(ln['expect'])} | {esc(ln['calls'])} |")
        w("")
w("## 3. Items")
w("")
w("Each item: run, area, platform, money, firm or draft, never cut or cut rank, features covered (S4-xx), readers' map items it carries out. "
  "Method is technical; bar and feature are in plain words. Where an item carries out a reader's item, the reader's exact steps are quoted after 'Source steps'.")
w("")
for r in sorted(RUNS, key=lambda x: x["order"]):
    w(f"### Items of {r['id']}")
    w("")
    for i in [x for x in ITEMS if x["run"] == r["id"]]:
        tags = [i["status"]]
        if i["never_cut"]:
            tags.append("never cut: " + i["never_cut_reason"])
        if i["optional"]:
            tags.append("optional")
        if i["cut_rank"]:
            tags.append(f"cut rank {i['cut_rank']}")
        if i["conditional"]:
            tags.append(i["conditional"])
        w(f"#### {i['id']}: {i['feature']}")
        w("")
        w(f"- **Run / area / platform:** {i['run']} / {i['area']} / {i['platform']}")
        w(f"- **Status:** {', '.join(tags)}")
        w(f"- **Money:** about USD {i['cost_usd']} (range {i['cost_range']}). Basis: {i.get('cost_basis','')}")
        if i["covers"]:
            w(f"- **Features covered:** {', '.join(i['covers'])}")
        if i["from"]:
            w(f"- **Carries out:** {', '.join(i['from'])}")
        w(f"- **Why at risk:** {i['why_at_risk']}")
        w(f"- **Method:** {i['method']}")
        w(f"- **Bar (pass mark):** {i['bar']}")
        w(f"- **Evidence kept:** {i['evidence']}")
        if i["unsure"]:
            w(f"- **Unsure:** {i['unsure']}")
        if i["sources"]:
            w(f"- **Sources:** {'; '.join(i['sources'])}")
        w("")
w("## 4. Coverage")
w("")
w("### 4a. Every feature of the inventory (76)")
w("")
w("| Feature | Name | Step 4 items | How covered | Note |")
w("|---|---|---|---|---|")
for c in cov_features:
    w(f"| {c['feature_id']} | {esc(c['feature'])} | {', '.join(c['step4_items']) or '-'} | {esc(c['category'])} | {esc(c['note'])} |")
w("")
cnt_items = sum(1 for c in cov_features if c["category"] == "step 4 item")
w(f"{cnt_items} of 76 features have a step 4 item; {76 - cnt_items} are not tested or only tested if the owner allows (reasons above). Nothing is left without a line.")
w("")
w("### 4b. Every item of the six readers' maps")
w("")
w("| Map item | Map | Title | Step 4 items | Note |")
w("|---|---|---|---|---|")
for c in cov_sources:
    w(f"| {c['source_id']} | {c['map']} | {esc(c['title'][:110])} | {', '.join(c['step4_items']) or '-'} | {esc(c['note'])} |")
w("")
w("U-entries are also walked by the owner before release, from the Desktop app workflow run (CLAUDE.md, 'Check in the app' steps); R7-04 updates their stale wording first.")
w("")
w("## 5. Windows")
w("")
w("**Recommendation.** " + WINDOWS["recommendation"])
w("")
w("**Facts checked:**")
w("")
for fct in WINDOWS["facts"]:
    w("- " + fct)
w("")
for o in WINDOWS["options"]:
    w(f"### Route {o['id']}: {o['name']}")
    w("")
    w(f"- **Can it work?** {o['feasibility']}")
    w(f"- **Your time:** {o['owner_minutes']}")
    w(f"- **Go or no-go:** {o['go_no_go']}")
    w(f"- **Risks:** {o['risks']}")
    w("- **Your exact clicks:**")
    for c in o["owner_clicks"]:
        w("  - " + c)
    w("")
w("### Which Windows items each route can do")
w("")
w("| Item | Check | A | C | B |")
w("|---|---|---|---|---|")
for x in WINDOWS["items_by_option"]:
    w(f"| {x['item']} | {esc(x['title'][:120])} | {x['A']} | {x['C']} | {x['B']} |")
w("")
w("Order on Windows: W-08 first (no model; a write into .git stops step 4), then W-01, W-02, W-03; W-07, W-09, W-10 (W-11 optional); W-15, W-12, W-13; W-04, W-05, W-06, W-16, W-17 (optional), W-18; R6-19, R6-20; W-14 last (it blocks Windows copies of forerunner-sandbox until removed).")
w("")
w("## 6. Open questions for you")
w("")
w("Each has a default that is used if you do not answer.")
w("")
for q in QUESTIONS:
    w(f"- **{q['id']}. {q['question']}** {q['why']} *Default:* {q['default']}")
w("")
w("## 7. Totals")
w("")
w(f"- **Money:** planned about USD {TOTALS['planned_usd']:.0f} ({TOTALS['planned_usd']:.2f} by item) + USD {TOTALS['reserve_usd']:.0f} reserve for re-runs and re-checks after fixes = about USD {TOTALS['planned_plus_reserve_usd']:.0f} of the USD 73 cap (margin about USD {TOTALS['margin_usd']:.0f}). {TOTALS['optional_note']} With every optional item and X-10: about USD {TOTALS['planned_plus_reserve_usd'] + TOTALS['optional_usd'] + 3.0:.0f}, still under 73.")
w(f"- **Never-cut items cost about USD {TOTALS['never_cut_usd']}** of the planned figure.")
w(f"- **How money is counted:** {TOTALS['ledger_rule']}")
w("- **Measured prices used:** " + " ".join(TOTALS["measured_basis"]))
w(f"- **Time:** about {int(TOTALS['hours'] + 0.5)} hours of session time ({TOTALS['hours']} summed over the runs), not counting the time to fix what step 4 finds. {TOTALS['owner_minutes']}")
w(f"- **Calendar (estimate):** {TOTALS['calendar']}")
w("- **Never cut:** " + "; ".join(TOTALS["never_cut"]) + ".")
w("- **Cut first, in this order:**")
for c in TOTALS["cut_order"]:
    w(f"  {c['rank']}. {c['items']}: {c['what']}")
w("")
w("## 8. Draft items (what is unsure is in each item)")
w("")
w(", ".join(DRAFT_ITEMS))
w("")
with open(os.path.join(HERE, "plan.md"), "w") as f:
    f.write("\n".join(md))

print("items", len(ITEMS), "planned", planned, "reserve", reserve, "hours", hours, "drafts", len(DRAFT_ITEMS), "never_cut_usd", never_cut_usd, "optional", optional_total)
for r in sorted(RUNS, key=lambda x: x["order"]):
    print(r["id"], r["usd"], r["items_planned_usd"], r["hours"], len(r["item_ids"]))
