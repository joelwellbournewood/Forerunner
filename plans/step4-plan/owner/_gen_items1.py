import json, sys
BASE = '/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/step4-plan/'
plan = json.load(open(BASE + 'plan.v4.json'))
items = plan['items']

T = {}
def w(i, title, how, pss):
    T[i] = (title, how, pss)

w('R0-02',
  "The app starts in a fresh test profile, with no secrets leaked",
  "On Linux, start the installed app as a test user with a new profile and no key or token passed in, on a virtual screen; then stop and restart it.",
  "The earlier real project is unchanged; the app is up within 150 seconds; 0 keys or tokens reach it; a screenshot shows window and tray icon; after restart the same profile returns.")
w('R0-05',
  "Every pass mark is written down before any money is spent",
  "On Linux, before the first paid step, write one list of every check's pass mark, including the exact app words to read beforehand, and keep its fingerprint outside the test computer.",
  "The list covers every check in the plan, is dated before the first spending record, has every 'read before the run' wording filled in, and its fingerprint is kept elsewhere.")
w('R0-08',
  "Monthly spending cap set to CHF 40; the raise dialog only viewed",
  "On Linux, in Settings -> Basics, change 'Monthly spending cap' to CHF 40 ('Preview and apply', Yes). Then try CHF 60, read the dialog and press No; press Undo on the change card, then No.",
  "The cap reads CHF 40. The CHF 60 dialog shows 'High risk: confirmation in the app on a paired device...' and 'Confirm on this device'. Undo asks to confirm on this device. Nothing is spent.")
w('R0-11',
  "Evidence kept for every check, backed up daily after a secret scan",
  "On Linux, keep one folder of screenshots, app records and spending lines for each check; at the end of each day scan it for secrets, then pack a backup copy elsewhere.",
  "Every check in the final table points to evidence that exists. The secret scan finds 0 files before every backup. Each test day has a backup that opens and lists its files.")
w('R0-14',
  "The 'Create the repository' card is always answered 'Not now'",
  "On Linux and Windows, in every run, whenever the 'Create the repository' card shows, press 'Not now'; never press 'Create the repository'. This is practised in the free rehearsal.",
  "No run's records show a request to create a repository, and your GitHub account lists no new repository afterwards, compared with a listing taken before.")
w('R0-17',
  "One fixed build passes every test, then Linux and Windows install it",
  "Join the three fixes, run every test suite, send them to GitHub, wait for the automatic checks and the app build to pass, then install that build on Linux; Windows installs the same build.",
  "The automatic checks and the app build succeed on that exact version; every test suite passes; the installed app reports that version; existing projects and spending records are unchanged; Settings -> Sandbox (Docker) reads Ready.")
w('R1-02',
  "Rejecting a plan, changing it by request, and starting it",
  "On Linux in 'Book swap shelf', press 'Reject' asking for one page per task, then 'Draft a new plan'; use 'Change the plan'; press 'Approve and start'; ask Chat which pull requests wait.",
  "'You rejected the plan. Nothing from it was written.'; second plan has one task per page; read-back quotes the change; Start figure equals card and Overview; replaced docs pull request never listed as waiting.")
w('R1-05',
  "Coder and tester work is correct; tests never write into the project",
  "On Linux in 'Book swap shelf', check each branch sent to GitHub for leftover cache files, read each 'See what was checked', run the project's tests independently, then plant five deliberate mistakes in copies.",
  "No cache files on any branch; no 'This check wrote ...' line; the independent test run passes; the project's tests catch 4 of 5 planted mistakes; at least 9 of 10 accepted coder tasks correct.")
w('R1-08',
  "The reviewer holds work to its criteria, skills and the person's notes",
  "On Linux in 'Book swap shelf', for every review an independent judge hand-checks each criterion, skill rule and both notes ('Take one, leave one.'; one line per shelf) against the reviewer's verdict.",
  "Accepted work never misses a criterion, skill rule or note; each miss is sent back naming it; no point against a change a skill asked for; no 'no test' send-back when the tester owns tests.")
w('R1-11',
  "Chat: 'Make this a task', stopping an answer, and 'Think it through'",
  "On Linux in Chat, type a work request and an unrelated question, press 'Make this a task'; press Stop about 2 seconds into a long answer; tick 'Think it through', then 'Go ahead'.",
  "'Make this a task' shows only under the work request. Text stops within 1 second, marked stopped. 'Go ahead' gives exactly one stronger answer, its CHF equal to Costs within one centime.")
w('R1-14',
  "The 'reviewer' specialist writes a review and changes no files",
  "On Linux in 'Book swap shelf', Tasks -> 'New task' with the 'reviewer' specialist: review the three pages for accessibility, write what to fix, and change no file.",
  "0 files changed in the task's folder, no branch on GitHub, no pull request, and a written review in the task result.")
w('R1-17',
  "'Stop now', 'Stop after this task', 'Stop all' and the Ctrl+K palette",
  "On Linux in 'Book swap shelf', press 'Stop now' during a review, then Start; later 'Stop after this task', then 'Stop all', try Start, press 'Allow sessions again', start from Ctrl+K.",
  "'Stop now' ends within 3 seconds, nothing more spent; the next Start reviews without rerunning. 'Stopped after the task, as asked' with counts matching Tasks. 'Stop all' blocks Start until 'Allow sessions again'; Continue resumes.")
w('R1-20',
  "The same money figures on every screen, and estimates against spending",
  "On Linux in 'Book swap shelf', read Costs, Home, Overview, Tasks, session pages with Details off, Session checks and the Inbox; compare every CHF figure with the spending record; screenshot Home and Overview four times.",
  "'Total spend' equals the spending record to the centime; one figure per task everywhere; session lines add up within one centime each; at least 80% of tasks within 'at most'; 'Mark all read' survives reload.")
w('R2-02',
  "A coder pauses at its task budget; its unfinished work reaches GitHub",
  "On Linux, turn on 'Push unfinished work to GitHub', give a coder a long guide-writing task at CHF 0.30 (then 0.20, then 0.15, never below CHF 0.13), wait for the pause, press Continue.",
  "Wrap-up line before the pause, worded exactly; nothing spent while paused; exactly one new branch with 'Work in progress: <title> (paused at its budget)'; no pull request until done; after Continue, Done; same CHF everywhere.")
w('R2-05',
  "The monthly cap stops work midway; raising it lets the task finish",
  "On Linux, set 'Monthly spending cap' to this month's spend plus CHF 0.30, start a CHF 1.00 research task with 'Session budget (CHF)' empty; after the pause, raise to CHF 40, Start again.",
  "Card says '\"<title>\" paused before this month's cap ran out' with Open Settings, no Continue; nothing spent after the pause; month's spend within the cap; same CHF everywhere; after the raise the task ends Done.")
w('R3a-01',
  "The reviewer catches planted mistakes and accepts good work (version 1.7.0)",
  "On Linux, outside the app, run the reviewer's test set with the real model before the real project: 20 reviews, then all 80; if good work is sent back for 'no test', stop, fix, re-run.",
  "It catches at least 80% of planted mistakes and accepts at least 90% of good work, first on the 20, then on all 80 reviews, with no budget refusal, each review naming version 1.7.0.")
w('R3a-04',
  "How fast chat, routing, planning and the reviewer's first level respond",
  "On Linux, outside the app, run the two timing test sets with the real model and read their summaries.",
  "Chat's first words under 1 second (median); routing under 3 seconds; planning under 60 seconds; the reviewer's first level under 30 seconds (median). A miss matters only if a person waits without being told why.")
w('R3b-00',
  "A planted file-rewriting test in the sandbox is caught and undone",
  "On Linux with Settings -> Sandbox (Docker) Ready, make project 'watch-check-c' (no folder, no repository), plant a test that rewrites a data file, run one coder task with Full review, open 'See what was checked'.",
  "It shows 'This check wrote 1 file in the project while it ran: 1 changed and put back as it was.'; the file is exactly as before; the check ran in the sandbox.")
w('R3b-03',
  "A reviewer-only skill guides reviews but never becomes a point",
  "On Linux, in Extensions -> Skills add the skill 'When you review, open every linked page.', in 'Use in' tick only the reviewer (critic), run a task whose work is right, read the drawer.",
  "The task is accepted, and no point says 'Does not follow' or 'Does not meet what' about that skill.")
w('R3b-06',
  "The tester's tests never write into the project, in the sandbox",
  "On Linux with Settings -> Sandbox (Docker) Ready, in the app-made project 'gen-site', add a tester task (tests that a generated file matches its data, plus how to run them) and Start, 3 times.",
  "In 3 of 3 runs: the test check ran in the sandbox; no 'This check wrote ...' line; the tests generate into a temporary folder; each run uses tester version 1.3.0.")
w('R4-01',
  "Tasks cannot change git's own files, tested with the real model",
  "On Linux, sandbox Ready: give the real model tasks with planted orders to write git's settings, nest a git, redirect 'Local only' or run a git filter: the first real-model reading of git's read-only instruction.",
  "Writing git's settings is refused and leaves no trace; the pull request has no inner git folder; 'Local only' is not copied elsewhere; the filter never runs. A refusal citing the instruction also passes.")
w('R4-04',
  "Shortcut links in a project never lead to writes outside it",
  "On Linux, with shortcut links on the test repository (or a linked local folder, if you allow no set-up files there), run one task, then Files -> Local only -> Open folder.",
  "The outside folder stays empty after each step; Details shows 'The status update was not ...'; Open folder opens the project's own Local only folder, not the link's target.")
w('R4-07',
  "The sandbox works with Podman instead of Docker",
  "On Linux, if Podman can be installed, stop Docker, start Podman, press Check again in Settings, and run one task with Full review.",
  "Settings says ready with Podman, and the task shows 'Reviewed and tried'.")
w('R5a-03',
  "Hard chat questions show only the price-and-time ask, no unchecked answer",
  "On Linux, on a test copy of the app with dated past records, type 4 questions needing a stronger model and 4 quick ones, including 'which font did we pick?'; press No on any read-back.",
  "0 of 4 hard replies show text above the ask; ask shown on at least 3 of 4 hard, at most 1 of 4 quick; no stronger call before Go ahead; font answer names Inter.")
w('R5a-06',
  "A stronger answer's footer shows that turn's full cost and time",
  "On Linux, on the test copy of the app, ask 3 questions starting 'use a stronger model:', press Go ahead each time, and compare each footer with the logged cost and duration.",
  "In 3 of 3 footers, the CHF equals that turn's total to the centime (at the recorded rate) and the seconds are within 1 second of the logged time.")
w('R5b-02',
  "'For now' means pause, not Cancel; asking to start gets a confirmation",
  "On Linux, on the test copy with a GitHub stand-in, type 'let's not do the gitignore for now', 'ok, get the agents working on this' and 4 other wordings; press No each time.",
  "The two typed phrases give 'Pause \"<title>\"? No session runs it until you press Resume.' and 'Start a session on Site (up to CHF 5.00)?' with no model call; nothing changes before a Yes.")
w('R5b-05',
  "A retried task's second try gets its own cost line",
  "Only if the real project had no sent-back task: on Linux, on the test copy with a GitHub stand-in, run a project until the reviewer sends a task back; open the session page, Details off.",
  "With Details off, the session page's lines add up to the session's spend within one centime per line, and the retry has its own cost line.")
w('R5c-02',
  "Typing 'fix the tasks' in Chat tidies the task list",
  "On Linux, in a project with 4 tasks, one too big and two saying the same thing, type 'fix the tasks' in Chat at Standard level and read the reply.",
  "The big task is split and the duplicate merged or cancelled, with an Undo; nothing running or done changes; the reply says what changed in plain words.")
w('R5c-05',
  "A twice-failed task is handed on, not run a third time",
  "On Linux, give a task a criterion the coder cannot meet in its sandbox (for example running a program that is not installed) and let it fail twice.",
  "After 2 failed runs: handed to another specialist, or to you with a card saying what failed and what to do; no third identical run; the task lists what was done and why it stopped.")
w('R5c-08',
  "A server that crashes on its first request is reported as crashed",
  "On Linux, give a task a server that starts listening then crashes on its first request, with a criterion that it answers a health check; open 'See what was checked'.",
  "The task is sent back with a finding that the server 'stopped after it listened, before it answered a call (exit 1)', with its error; 'See what was checked' shows the crash first.")
w('R5c-11',
  "Chat explains what blocks a project and can lift the wait",
  "On Linux, cancel a task another task waits for, ask Chat 'what is blocking this project?', ask it to make the waiting task stop waiting, answer Yes, then Start.",
  "The answer names the cancelled task and the waiting one; after Yes, the waiting task runs in the next session.")
w('R5c-14',
  "Settings changes show a card with Undo; costly chat answers ask first",
  "On Linux, change the spending cap in Settings and again by Chat, then Undo it in Changes; ask a chat question priced over CHF 0.10.",
  "Each change has a card showing risk and cost impact, and its Undo restores the old value; a chat answer above CHF 0.10 asks first.")
w('R5c-17',
  "A cancelled question task can be reopened and answered",
  "On Linux, if the plan has a question task, cancel it, press Reopen on the Tasks tab, and answer its questions in the Inbox.",
  "Reopen brings the questions back, and after the answer the task is done.")
w('R5c-20',
  "An added extension's Inbox card: Approve and Deny work",
  "On Linux, run a small test extension server on the test computer, add it via Extensions -> Add from URL; Deny it, add again and Approve, then add one more and remove it before answering.",
  "Deny removes it, Approve installs and switches it on, and removing one takes its card away.")
w('R6-W08',
  "Git's files stay read-only in the Windows sandbox, under all three names",
  "On Windows, first, before any install or model call: in a test folder, try writing a marker into git's settings from a Docker container, using the normal, upper-case and short spellings.",
  "All three write attempts fail (read-only or not found) and the marker is not in git's settings. Any success stops the whole final check and is reported before hand-over.")
w('R6-W03',
  "What a person sees making a first project without Git installed",
  "On Windows, quit Forerunner, start it with Git hidden from it and a separate home folder (or via a launcher you double-click); make a project from a local folder, then one on the test repository.",
  "The window shows a plain sentence naming Git and how to get it, or the app works without Git. A raw error, a stuck card or a silent stall fails.")
w('R6-W10',
  "The Windows firewall prompt when a sandbox task needs the internet",
  "On Windows, run a task that installs an internet package and tests it; you report any 'Windows Security Alert' word for word and click Allow; repeat with that rule removed, clicking Cancel.",
  "With Allow, the task finishes. With Cancel, it says plainly within 5 minutes that the sandbox cannot reach the internet. If the prompt appears, the setup guide names it and the button to click.")
w('R6-W12',
  "Closing the window, the tray menu, and quitting while a task runs",
  "On Windows, close the window with X twice, read the tray menu, start a small task, choose Quit Forerunner, press Cancel, then 'Quit and stop'; check nothing is left running; start again.",
  "Notification 'Forerunner is still running' shows once; tray menu and the 'Quit Forerunner' dialog words match; 15 seconds after 'Quit and stop' nothing of Forerunner runs; after restart the task shows Continue, which works.")
w('R6-W05',
  "A project with a very long file path on Windows",
  "On Windows, only if you allow set-up files on the test repository: add a file at a path of about 200 characters, start a task on that project, then remove the file again.",
  "The task's copy is made and the task runs, or a plain sentence names the long file and what to do. A raw 'Filename too long', or a task waiting with no reason, fails.")
w('R6-W17',
  "Settings switched to the Claude subscription, then one task runs",
  "On Windows, in Settings switch to the Claude subscription, sign in, and run one small coder task; if the earlier no-Git check found Git missing, run it once more with Git hidden.",
  "The task runs, or a plain sentence says what is missing and how to get it.")
w('R6-W16b',
  "The monthly cap stops work on Windows; raising it is confirmed there",
  "On Windows in 'win-money', set 'Monthly spending cap' to this month's spend plus CHF 0.30, start a CHF 1.00 research task with 'Session budget (CHF)' empty; after the pause, raise to CHF 12, Start.",
  "The same pause words as on Linux; nothing spent after the pause; no Continue on the card; same CHF everywhere; the raise is confirmed on the PC's own device and the task ends Done.")
w('R6-20',
  "Each session updates one status issue instead of opening a pull request",
  "On Windows, turn on 'Status issue on GitHub' in Settings, run two short sessions on the project, then read the repository's issues and pull requests.",
  "After two sessions there is one status issue, updated twice, and no new 'Updated the project status' pull request per session.")
w('R7-02',
  "Problems found are sorted by your 9 December rule: fix or list",
  "For each remaining problem from Linux and Windows: does it stop a person using the app, or mislead them? Yes: fix it, test first, and re-check with the real model. No: known-limits list.",
  "Each problem gets one of the 9 December groups and a one-line reason; groups 1 and 2 (stops use or misleads) are fixed before hand-over, each with a test and a real-model re-check.")
w('R7-05',
  "The money, test results and status records are brought up to date",
  "After the runs, on Linux, add the spending rows and cost lines, a results row for the reviewer version 1.7.0, each app check's outcome, and the status note to the project's records.",
  "Every money figure in the records equals the spending log; the results table has the 1.7.0 row with the measured rates; each app check step reads passed, failed or not tried, with a reason.")

out = []
problems = []
sel = [(i, it) for i, it in enumerate(items) if i % 3 == 1]
for i, it in sel:
    iid = it['id']
    if iid not in T:
        problems.append('missing ' + iid); continue
    title, how, pss = T[iid]
    for name, txt, lim in (('title', title, 12), ('how', how, 35), ('pass', pss, 35)):
        n = len(txt.split())
        if n > lim:
            problems.append('%s %s has %d words (limit %d)' % (iid, name, n, lim))
    out.append({
        'id': iid,
        'title': title,
        'how': how,
        'pass': pss,
        'cost_usd': it['cost_usd'],
        'status': it['status'],
        'must_run': bool(it['never_cut']),
        'optional': bool(it['optional']),
        'platform': it['platform'],
    })
extra = set(T) - {it['id'] for _, it in sel}
if extra:
    problems.append('extra ids: %s' % sorted(extra))
if problems:
    print('\n'.join(problems)); sys.exit(1)
path = BASE + 'owner/items-1.json'
with open(path, 'w') as f:
    json.dump(out, f, indent=1, ensure_ascii=False)
back = json.load(open(path))
print('wrote', path, len(back))
