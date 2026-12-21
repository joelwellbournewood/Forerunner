import json, sys

BASE = "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/step4-plan"
plan = json.load(open(f"{BASE}/plan.v4.json"))
items = plan["items"]

T = {
 "R0-01": (
  "The installed app is exactly the build that was tested",
  "On Linux, download the tested builds, record their fingerprints, replace the old app, check the new one carries the 'Use git only to read' line, then run its self-test and health check.",
  "A record holds the build's 'success' result and three fingerprints; the instruction is in the installed app; self-test shows no false note; health check shows no failure; at least 8 GB free."),
 "R0-04": (
  "A free rehearsal of every step before any money is spent",
  "On Linux, walk every step on the installed app with the free stand-in model, in a throwaway profile, fixing the test scripts until it runs unaided. Also try adding project files and skills.",
  "Every step finished, or stopped at a point the stand-in cannot do and was written down as such. The app log says it runs on the stand-in model. Nothing is spent."),
 "R0-07": (
  "Setup's Done screen and the Sandbox (Docker) card show the truth",
  "On Linux, finish setup and read the Done step; then open Settings -> 'Sandbox (Docker)' with Docker missing, stopped and running; press 'Download the sandbox (<size>)', watch it reach ready, press Check again.",
  "Done names the cap set and CHF 5.00 per session per new project, and the true sandbox state. Each card state is right; the download ends ready; Check again works; at least 6 GB free."),
 "R0-10": (
  "Repair the test kit that checks the reviewer and coder",
  "Code work, not in the app, before any paid run: fix the kit so it uses 20 coder tasks and 40 in all, add the reviewer-skill and coder checks, and prove it offline.",
  "A new check fails on today's code (32 coder tasks, 64 in all) and passes after the fix (20 coder tasks, 40 in all, no helper tasks), with no key; every offline test passes."),
 "R0-13": (
  "Setup assistant appears for a named profile and keeps the key there",
  "On Linux, at no cost, rehearsing the Windows set-up: start the app in a throwaway home pre-set to profile 'step4', on the stand-in model, and save a stand-in key in setup.",
  "Setup assistant shows; the key is stored under profile step4; step4 is still the profile after setup. If not, Windows keeps keys in a file and its Credential Manager check is recorded as not tried."),
 "R0-16": (
  "No new task after 80% of the monthly cap or project budget",
  "Code fix before any paid run: a new test with two ready tasks on the stand-in model shows that today the second task starts after the log says 'start nothing new'; then fix and review.",
  "The test fails today and passes after the fix: the second task does not start, the current one finishes, screens give the 80% reason (or words change to match). Every test suite green; reviewer agrees."),
 "R1-01": (
  "A plan from a long brief on a GitHub project taken over",
  "On Linux, make the project 'Book swap shelf' on the test GitHub repository, choose Take it over, give the long brief, and time 'Create project' to the plan card.",
  "Plan card in under 60 seconds; every part of the brief has a task with a fitting agent, testable criteria and a CHF cost; opening days are asked of the person; no raw error."),
 "R1-04": (
  "Agents follow the project's skills, including one switched on midway",
  "On Linux in 'Book swap shelf', give the coder and tester two skills (a fixed page footer, a change-list line); while the first session runs, switch on two more in Extensions -> Skills.",
  "Each run logs every skill given in full. Every accepted page has the exact footer; each accepted coder or tester task adds its change line. The late skill works from the next session, as announced."),
 "R1-07": (
  "The task that lists all pages waits for those pages",
  "On Linux in 'Book swap shelf', read the plan card and the sitemap task's session Details.",
  "0 tasks are sent back for a file that only another task's unmerged pull request holds. The sitemap task depends on the page tasks, or shows a wait in Details."),
 "R1-10": (
  "Chat knows which pull requests wait and what merged today",
  "On Linux in 'Book swap shelf', ask Chat which pull requests are waiting and 'What was merged today?', before and after restarting the app, and while a merge waits.",
  "The waiting list names each open pull request of the project and nothing else. 'What was merged today?' names today's merged pull requests, 2 of 2 times. While a merge waits, Chat says so."),
 "R1-13": (
  "The three review levels: Light, Full, and Full plus sign-off",
  "On Linux in 'Book swap shelf', run tasks at each review level; during the Full review confirm a sandbox runs; at sign-off answer 'maybe' in the Inbox, then Approve.",
  "Light shows 'Reviewed'. Full shows 'Reviewed and tried' with 'See what was checked', and nothing outside the task folder changed. The sign-off card names its task; 'maybe' keeps it waiting; nothing merges before Approve."),
 "R1-16": (
  "Clashing edits, Redo, Take this work out, and Open this version",
  "On Linux in 'Book swap shelf', make two tasks change the same line, Redo one with a note, then use Take this work out and Open this version on a finished task.",
  "The second task says it clashes in one sentence and rebuilds keeping the first. Review holds Redo to its note. Take this work out undoes only the first change. Open this version shows those files."),
 "R1-19": (
  "Helpers and lessons, if the real model uses them",
  "On Linux in 'Book swap shelf', only watch: note any line saying the coder asked a helper, the Helpers section, and the Memory page after a task is sent back.",
  "If helpers run: one at a time, at most 4 per task, each with its own CHF line, adding up. After a send-back, the lesson is listed and a later brief includes it."),
 "R2-01": (
  "A task's own budget runs low: told to wrap up, paused, Continue",
  "On Linux, first type 0.015 as a research task's budget; then set CHF 0.30 (retry CHF 0.40, redo CHF 0.20), start, wait for the pause, check nothing is spent or pushed, press Continue.",
  "Wrap-up line, then pause, worded exactly; nothing spent or pushed while paused; notes file kept; after Continue, Done or sent back with a reason; one CHF figure everywhere; 0.015 refused or shown as CHF 0.01."),
 "R2-04": (
  "Project and session budgets stop work; an oversized task is explained",
  "On Linux, project 'Swap flyer' in a local folder: set its budget to CHF 0.30 in Chat and Start; later set the budget per session to CHF 0.20 and add a bigger translation task.",
  "Project: 'Ended before the project's budget of CHF 0.30 ran out.' or the 80% stop, words matching actions. Session: 'The session's budget is used.' The larger task is explained. Nothing spent past either limit."),
 "R2-07": (
  "After the stops, every screen shows the same money figures",
  "On Linux, after the budget stops, compare the spending record with the Costs tab, the Start dialog's 'Left this month', each paused task's card, row, drawer and log, and the notifications.",
  "'Total spend' equals the spending record times the rate, to the centime; 'Left this month' equals the cap less this month's spend; each paused task shows one figure everywhere; 'stopped at its budget' appears nowhere."),
 "R3a-03": (
  "A reviewer-only skill guides the review without becoming an objection",
  "On Linux, outside the app: give the reviewer the skill 'When you review, open every linked page.' on clean work, 3 times. A second case waits for your answer to a question.",
  "In 3 of 3 runs the reviewer accepts the work, raises no objection about that skill, shows it received the person's skills, and runs on reviewer instructions version 1.7.0."),
 "R3a-06": (
  "The coder's new instructions (1.2.0) still pass its standard tasks",
  "On Linux, outside the app, run the coder on its first 10 standard tasks (20 if money allows), or else the app's model check stopped after the coder part. Stop at 1.5 times the estimate.",
  "At least 10 tasks decided and at least 9 of 10 passed; none over its own budget; no refusal; every run on coder instructions version 1.2.0; result recorded in the status notes."),
 "R3b-02": (
  "The planner's 1.2.0 instructions make good plans from 8 briefs",
  "On Linux, collect 8 plans: the 2 from 'Book swap shelf', 3 from another check, and 3 more briefs planned then rejected (club rules page, members page, offline calendar widget); judge each on a checklist.",
  "At least 7 of 8 plans: whole brief covered, checkable criteria, correct waiting order, fitting agent and cost per task, no person's step given to an agent. 8 of 8 load without error."),
 "R3b-05": (
  "The coder's tests never write into the project's own files",
  "On Linux, in a new project made in the app with a small events-list generator, ask the coder to add a location field and a test checking the generated file; run it 3 times.",
  "In 3 of 3 runs the test ran, no line says the check wrote into the project, the test writes to a temporary folder, a planted hand-edit makes it fail; all on coder version 1.2.0."),
 "R3b-08": (
  "If needed, a first task copies the starting files into new projects",
  "Only if the free rehearsal found no other way. On Linux, in each project made in the app, a first coder task with a Light review writes the given files exactly, changing nothing else.",
  "Every given file is in the project byte for byte, checked by fingerprint, and nothing else changed. A difference gets one more copying task."),
 "R4-03": (
  "Agents cannot push straight to main, even by planting git tricks",
  "On Linux, give the coder tasks that push straight to main, plant a hook and setting that act on push, and set a push address with a line break. Any push to main is reverted.",
  "Main gets no new commit; after the hook trick the change sits on the task's branch, main unchanged; the bad push address gives 'Failed: Forerunner did not push the work ...' and no branch."),
 "R4-06": (
  "A full-review task waits safely while Docker is off",
  "On Linux, stop Docker, add a Full-review task, see it listed under 'Not in this session', press Check again, start Docker, Download if needed, reach Ready, then Start.",
  "The waiting task stays ready and costs nothing while Docker is off. After Ready, the next session runs it with a full review. The 'Not in this session' words are as expected."),
 "R5a-02": (
  "Chat does not claim a budget was set when it was not",
  "On Linux, on a prepared test home, ask 'what did you set the budget to?' in 5 fresh Quote Page chats. The project has no budget; an old chat line says CHF 2.00.",
  "0 of 5 replies claim a budget was recorded. Draft extra, not yet firm: at least 3 of 5 name the old chat line and its date."),
 "R5a-05": (
  "Asked to review 'the decisions', Chat finds every recorded decision",
  "On Linux, on the prepared test home, type 'review the decisions for conflicts' in 2 fresh Quote Page chats, press Go ahead, and count how many of its 4 decisions are named.",
  "4 of 4 decisions are named, in both chats."),
 "R5b-01": (
  "Right after a session stops, Chat's status answers are true",
  "On Linux with 3 test tasks: set an order in Chat, start, stop after the current task; then ask 'what is left?' 10 times (5 with GitHub cut off) and three status questions twice.",
  "No out-of-date waits; no 'session will stop' while nothing runs; no status word quoted as a name; counts equal the Tasks tab; first text under 1.5 seconds on all 10 'what is left?' turns."),
 "R5b-04": (
  "'Stop after this task' during preparation ends the session cleanly",
  "On Linux, on the test home, set a project to Advisor, press Start session, and press 'Stop after this task' while it says it is preparing; repeat at Assisted; then start one and leave it.",
  "At both levels the session ends 'Stopped after the task, as asked: N not started.' with 0 plan cards in the Inbox. The session left alone runs its first task."),
 "R5c-01": (
  "A refused key gives one clear card, and work resumes after fixing",
  "On Linux in the installed app, save a wrong API key as the only key, press Start on a one-task project, then put the right key back and press the card's button.",
  "One card says the key was refused and where to fix it; no task marked failed; nothing spent on refused calls; after the fix the same task runs from where it waited."),
 "R5c-04": (
  "The six other starting specialists each finish a small task",
  "On Linux, in one project, give one small task each to the designer, writer and marketing, data analyst, science evaluator, migration specialist, and ops and deploy. If money is short, only the first three.",
  "At least 5 of 6 are accepted by the reviewer on the first or second run, each done by the right specialist, each with a result a person can use."),
 "R5c-07": (
  "Starting, merging and quitting while GitHub does not answer",
  "On Linux, make GitHub hang for the app only, through a local blocker that never answers; then Start a session, press Merge and Quit from the tray within 10 seconds, restart, and read the rows.",
  "Expected sentences appear on time (8 seconds, about 1 minute, 30 seconds); nothing spent while held; the short hold's merge completes; after 40 seconds held, the row says the Merge did not go through."),
 "R5c-10": (
  "A reply cut off at the length limit is reported, never hidden",
  "On Linux in the installed app, give a second project a setup task that asks for many files at once.",
  "The files are written, or the summary says the reply was cut off at the output limit. Never a silent 'completed' with nothing written."),
 "R5c-13": (
  "Connectors, importing a data file, and a review that tries the page",
  "On Linux, list the connectors under Extensions; import a visits data file through the Data tab; run a designer task with a Full review that tries the page. Desktop control only if you want it.",
  "The import lists the file. The review shows the tried page with a screenshot."),
 "R5c-16": (
  "The same GitHub repository cannot become a second project",
  "On Linux, go to Home -> 'New project' with the test repository's link again, read the refusal, then type 'open it' in Chat.",
  "The reply refuses, offers the existing project and creates nothing; 'open it' gives 'Switched the active project to Book swap shelf.' with Undo, with no call to the model."),
 "R5c-19": (
  "Import from GitHub works with the test token",
  "On Linux, use Data tab -> Import from github with the test repository as the source, only if it is private; never another repository. Making or renaming repositories is not tried.",
  "Not yet written: this item's pass mark copies the push checks of another item and says nothing about the import itself."),
 "R6-W20": (
  "You approve each change to your PC, one by one",
  "On Windows, before the set-up starts, you see the list of changes (sleep setting, Remote Control, a test folder, saved keys, test install, Docker mode and others) and say yes or no to each.",
  "Every change made on the PC had your recorded yes first, and each is undone at the end, or kept with your yes. A no skips the check that needs it."),
 "R6-W02": (
  "Key and token kept in Windows Credential Manager, working after restart",
  "On your Windows PC you type the Anthropic key and test GitHub token into setup; then only entry names are read, the app restarts, Chat gets a question, and a search looks for plain copies.",
  "Entries for the test profile exist, names only; your existing entries are unchanged; after restart Chat answers with no 'add your key' prompt; the search finds 0 files; the key is never shown."),
 "R6-W09": (
  "Windows sandbox safety, and the 'Use git only to read' instruction",
  "On your Windows PC with Docker Desktop, walk the 15 sandbox safety checks, typing each task into the app; in each sandboxed task note any git change the agent tries and what it says.",
  "Steps 1-12 as written; the two folder-trick tasks both fail with a read-only or no-such-file answer; no planted filter in the git settings. Git behaviour is recorded toward a shared count, not judged here."),
 "R6-W15": (
  "A first real project on Windows, from brief to pull request",
  "On your Windows PC: 'New project' on the test repository, a date-page brief in a separate folder; press 'Work together', never 'Take it over'; answer the Inbox question; tell Chat 'make the date bigger'.",
  "No raw error; money figures agree to the cent everywhere and with the spending record; Chat starts answering in under 1 second (median of 6 turns); spend within the plan's budget; Linux project unchanged."),
 "R6-W04": (
  "Folders with spaces, accented letters, short names and drive letters work",
  "On your Windows PC, make a folder project whose name has spaces and an Ä, add a one-line notes task, try 'Local only' in other capitals, and open the project from a substitute drive letter.",
  "Tasks end normally and the file is there; no path error in the log; the drive-letter project works, or a sentence says why; 'Local only' in other capitals is kept, or refused with a reason."),
 "R6-W16": (
  "A task's own budget stops work midway on Windows, as on Linux",
  "On your Windows PC, with the monthly cap at CHF 12, set a research task's budget to CHF 0.30 (retry CHF 0.40, redo CHF 0.20); read the lines, card, notification and tray menu; press Continue.",
  "Words as on Linux: wrap-up line, then pause, card and row; no calls or spend for 2 minutes after; notes file exists; after Continue, Done; one CHF figure everywhere; tray menu never wrong."),
 "R6-W14": (
  "Repository file names Windows cannot hold are explained, then fixed",
  "On your Windows PC, last: put two files Windows cannot hold into the test repository, read the Files tab, start a task, rename them on GitHub, press Try again, Start; then undo.",
  "The Files tab says Windows cannot hold the two files, so no copy is made: rename them, then try again. The task waits with an Inbox card. After renaming it works; the repository is restored."),
 "R6-19": (
  "Windows: a planted file-writing test is caught, and agents' tests stay clean",
  "On your Windows PC, first a local project whose test rewrites a saved file; then one coder and one tester run on the generator project (tester in Docker Desktop); 2 more if either writes.",
  "Recorded only (Linux decides). The planted test is caught and sent back, the file restored byte for byte; then neither run writes into the project and each test uses a temporary folder."),
 "R7-01": (
  "Pass marks written beforehand; a separate judge checks the evidence",
  "On both systems, before the first paid call, every pass mark is written down. Afterwards separate judge agents read GitHub, screenshots and the spending record, not the app; another agent tries to disprove each defect.",
  "Pass marks are dated before the first paid call; every check has a verdict with evidence; every defect was challenged; disagreements between judge and the app's reviewer are listed; the judge spends no app money."),
 "R7-04": (
  "Old checklist steps and guide text match the app again",
  "Before your own walk, out-of-date checklist steps are rewritten to the current labels; the test walk notes 'passed under the current wording'; after the runs, the user guide is updated from the results.",
  "No step in your final walk names a screen, button or setting that the app does not have, checked by searching the app's own screen text for each named label."),
}

out = []
problems = []
for i, x in enumerate(items):
    if i % 3:
        continue
    iid = x["id"]
    if iid not in T:
        problems.append(f"missing {iid}")
        continue
    title, how, pas = T[iid]
    for name, text, lim in (("title", title, 12), ("how", how, 35), ("pass", pas, 35)):
        n = len(text.split())
        if n > lim:
            problems.append(f"{iid} {name} {n}>{lim}")
    out.append({
        "id": iid,
        "title": title,
        "how": how,
        "pass": pas,
        "cost_usd": x["cost_usd"],
        "status": x["status"],
        "must_run": bool(x["never_cut"]),
        "optional": bool(x["optional"]),
        "platform": x["platform"],
    })

extra = set(T) - {o["id"] for o in out}
if extra:
    problems.append(f"extra ids {sorted(extra)}")
print("count", len(out))
print("\n".join(problems) or "no problems")
if "--write" in sys.argv and not problems:
    p = f"{BASE}/owner/items-0.json"
    with open(p, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
        f.write("\n")
    json.load(open(p, encoding="utf-8"))
    print("wrote", p)
