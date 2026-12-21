#!/usr/bin/env python3
"""Build owner/coverage.json: one row per feature a person uses, with the step 4 items that test it.

Usage: python3 -I _gen_coverage.py <plan-dir>
Status, must_run and platforms are computed from the plan's items, never typed by hand
(except platforms of rows with no item, which name where the feature exists).
"""
import json
import os
import re
import sys

P = sys.argv[1]
plan_name = "plan.v4.json" if os.path.exists(os.path.join(P, "plan.v4.json")) else "plan.v3.json"
with open(os.path.join(P, plan_name)) as f:
    plan = json.load(f)
items = {i["id"]: i for i in plan["items"]}

LW = "Linux and Windows"
L = "Linux"
W = "Windows"

# (area, feature, [item ids], how-or-why_not, platforms for rows with no item)
ROWS = []


def row(area, feature, ids, text, plat=None):
    ROWS.append((area, feature, ids, text, plat))


A = "Install and setup"
row(A, "Install the Linux package (.deb) and start the app for the first time", ["R0-01", "R0-17"],
    "Install the exact build made for the tested commit, prove it is that build, then run the app's self-test and its doctor check.", L)
row(A, "Start the Linux AppImage instead of the package", ["R0-09"],
    "Start the AppImage on a second empty profile, reach the setup assistant and run the doctor check, with no model money spent.")
row(A, "Install on Windows (MSI): browser warning, SmartScreen, administrator prompt, first start", ["R6-W01"],
    "Install the test build on your PC, compare each warning with the setup guide, and see the setup assistant appear within a minute.")
row(A, "Setup assistant: your name, your agent's name and your time zone", ["R0-06", "R0-13", "R6-W01"],
    "Walk the setup assistant on a fresh profile on Linux and on your PC, and check each step's words and what it keeps.")
row(A, "Give your Claude API key in setup; a wrong key gets one plain sentence", ["R0-06", "R6-W01", "R6-W02"],
    "Try a wrong key, then the right one; check the plain sentence, that the key is saved, and that it is never shown again.")
row(A, "Give your GitHub token in setup and see what it reaches", ["R0-06", "R0-09", "R6-W02"],
    "Save the test token, check setup names the repository it reaches and what works with it, and that a wrong token is explained.")
row(A, "The Done screen: your monthly cap and whether the sandbox is ready", ["R0-07", "R6-W01"],
    "Read the Done screen after setup and check it states the cap you set and the true sandbox state, with one next step.")
row(A, "Set up later: open the app without a Claude key", ["R0-09"],
    "On a profile with no key, choose Set up later, ask chat to add a task, and check it says plainly that a key is needed and where.")
row(A, "Which Claude does the work: the order of your credentials, a refused key and its card", ["R5b-06", "R5c-01"],
    "Set the credential order, have a key refused, and check one card says what to fix, nothing is charged, and the task resumes afterwards.")
row(A, "Use your Claude subscription instead of an API key", ["R6-W17"],
    "Only if you sign in with your subscription on your PC yourself: switch Settings to it and run one task there.")
row(A, "The setup guide, the user guide and the known-limits list match what the app shows", ["R7-04", "R5c-21"],
    "Check every screen, button and setting the guides and your final walk name against the app, and check each known limit a person can see.")

A = "Projects and plans"
row(A, "Start a new project from a brief; the agent drafts a plan", ["R1-01", "R3b-01", "R6-W15"],
    "Give a long brief on Linux and a short one on your PC; judge whether every deliverable gets a task, a fitting specialist, a price and testable checks.")
row(A, "Take over a GitHub repository an earlier install worked on", ["R1-01"],
    "Start the main Linux project by taking over the test repository from the earlier install, and check the plan and documents fit what is there.")
row(A, "Work together: join a repository another Forerunner already works on", ["R6-W15"],
    "On your PC, open the test repository the Linux install already works on, press Work together, and check neither side's work is disturbed.")
row(A, "One repository is one project; 'open it' switches to the existing project", ["R5b-03", "R5c-16"],
    "Try a second project for the same repository: it must be refused with the existing one offered, and 'open it' switches with no model call.")
row(A, "Make one project out of two, or Add to it", ["R0-09"],
    "Make two projects without repositories, join them into one, and check both task lists and the summed costs are kept.")
row(A, "Plan card: Approve and start, Reject and draft again, Change the plan with its read-back", ["R1-02"],
    "Reject the first plan, change the second one in words, check the read-back quotes the change, then approve and start.")
row(A, "Question cards: the agent asks you, and your answer reaches the work", ["R1-03", "R6-W15"],
    "Answer the plan's question about opening days and check the answer reaches the next brief, the decision record and the finished page.")
row(A, "Reopen a cancelled question task and answer it", ["R5c-17"],
    "Cancel a task that asks you something, reopen it, answer it, and check the task then finishes.")
row(A, "Decision log: decisions you made are kept and not asked again", ["R1-03", "R5a-05"],
    "Check your opening-days answer appears in the project's decisions, and ask chat to review the decisions; it must name every one of them.")
row(A, "Note for the next session reaches the work and its review", ["R1-08", "R1-18"],
    "Leave a note before a session and check the reviewer holds the work to it, also for work cut short by Quit.")
row(A, "Tasks that need another task's file wait for it", ["R1-07", "R3b-04"],
    "Use plans whose pages and index name each other's files, and count tasks sent back for a file that does not exist yet; the target is none.")
row(A, "The planner's new instructions (project-manager version 1.2.0), checked with the real model", ["R3b-01", "R3b-02"],
    "Have the real planner draft plans for work that carries a house-style skill and count checks that forbid what the skill asks; the target is none.")
row(A, "The agent keeps its task list right; 'fix the tasks' in chat", ["R5c-02"],
    "Let the agent split a task that is too big and merge a duplicate, then ask chat to fix the tasks; check Undo and that running work is untouched.")
row(A, "Home and the project Overview show what waits on you and what comes next", ["R1-20", "R1-01"],
    "Take Home and Overview screenshots after the plan, mid-session, after a stop and at the end, and check every line and figure.")
row(A, "Make a project from a folder on this computer", ["R0-15", "R4-04"],
    "First fix a found bug that sends a linked folder's path to GitHub, then link a folder and check nothing about it reaches GitHub or is written outside it.")
row(A, "Files tab, Open folder and Copy path", ["R1-21"],
    "Open the Files tab, press Open folder and Copy path, and check the right folder opens and the pasted path is complete.")
row(A, "Data tab: import a data file, or files from a GitHub repository", ["R5c-13", "R5c-19"],
    "Import a small table file and the test repository's files through the Data tab, and check both are listed and the token goes only there.")
row(A, "Import a project from a ZIP file", [],
    "Covered by the unit tests; step 4 starts its projects from a GitHub repository and a local folder instead.", LW)
row(A, "Connect sources and get proposed projects", [],
    "Covered by the unit tests; step 4 works with its one test repository only.", LW)
row(A, "Small-project mode: one milestone and lighter reviews", [],
    "Covered by the unit and UI tests; no step-4 check depends on it.", LW)

A = "Sessions, stopping and quitting"
row(A, "Start dialog: what the session will do and what it may cost; one Start keeps going", ["R1-02", "R2-04"],
    "Compare the Start dialog's figures with the plan card and the Overview, and check one Start runs every ready task.")
row(A, "A task larger than one session still runs", ["R2-04"],
    "Give a task more work than one session's budget and check the Start dialog says so and the work carries on as described.")
row(A, "Stop after this task and Stop now", ["R1-17", "R5b-04"],
    "Press Stop now during a review and Stop after this task mid-session and before the first task; check timing, spending and the words.")
row(A, "Stop all (the kill switch) and Allow sessions again", ["R1-17"],
    "Press Stop all; every project must stop and no Start work until Allow sessions again, then Continue picks up the stopped task.")
row(A, "Quit while work runs: a push or a merge is finished first, nothing is left running", ["R1-18", "R6-W12", "R5c-07"],
    "Quit from the tray during a run on Linux and on your PC, and during a merge; check the waiting words and that nothing keeps running.")
row(A, "After a crash: 'not connected' with Retry, then Interrupted and Continue", ["R1-18", "R0-09"],
    "Kill the app mid-task and restart it; check the header and Retry, then Interrupted with Continue, which finishes without a second pull request.")
row(A, "No silent waits: Start, skills and Merge say what they wait for when GitHub is slow", ["R5c-07"],
    "Hold GitHub's answers back on purpose and check Start, a skills read and Merge each say what they wait for, with nothing spent.")
row(A, "Session page and result: what each task did and how the session ended", ["R1-20", "R1-17"],
    "Read each session's page and result lines after normal ends and stops, and check they match the Tasks tab and the costs.")
row(A, "Autonomy levels: what the agent may do on its own at each level", ["R5c-06"],
    "Run the same small brief at the advisor, standard and highest levels and count what each does before asking you.")
row(A, "Change the autonomy level by chat, with a Yes and Undo", ["R5c-18"],
    "Ask chat to set a project's autonomy level, answer Yes in the Inbox, then check Settings and Undo.")
row(A, "Sessions that start by themselves: on a schedule, a CI result or a pull request comment", [],
    "Every step-4 session is started by hand to keep spending under control; the unit tests cover these triggers.", LW)
row(A, "Quiet hours", [],
    "Every step-4 session is started by hand and self-starting sessions are off by default, so quiet hours never apply; the unit tests cover them.", LW)

A = "Tasks and agents"
row(A, "The coder delivers working code (coder version 1.2.0, calibrated with the real model)", ["R3a-06", "R1-05"],
    "Run the coder's ten known test tasks with the real model, needing at least nine passes, then judge its real project work against each task's checks.")
row(A, "The coder's own tests never write into your project (coder version 1.2.0)", ["R3b-05", "R6-19"],
    "Three coder runs in the container must write test output elsewhere and compare; any write into the project fails; your PC repeats it once.")
row(A, "The tester writes tests that never write into your project (tester version 1.3.0)", ["R3b-06", "R1-05", "R6-19"],
    "Three tester runs in the container plus the real project: tests must catch planted mistakes and never write into the project; your PC repeats it once.")
row(A, "The reviewer specialist reads and reports but writes no file", ["R1-14"],
    "Give the reviewer specialist a task and check it changes no file, opens no pull request and leaves a written review.")
row(A, "The other specialists: designer, writer and marketing, data analyst, science evaluator, migration, operations", ["R5c-04"],
    "Give each of the six other specialists one small task and check at least five deliver usable work the reviewer accepts.")
row(A, "After two failures a task goes to another specialist, or to you with a card", ["R5c-05"],
    "Let a task fail twice and check it moves to another specialist or to you with a card saying what failed, never a third identical run.")
row(A, "Escalation to a stronger model after more failures, up to the project's ceiling", [],
    "Step 4 lets a task fail twice but does not force a third failure; the unit and integration tests cover the ladder and its ceiling.", LW)
row(A, "Task actions: Cancel while running, Undo, Edit, New task, Redo", ["R1-12"],
    "Cancel a running task, undo it, edit its review level, add a new task and redo one with a note, checking each result's words.")
row(A, "Tasks tab: every task in order, with its state and its cost", ["R1-20"],
    "Check every task shows the right state and one cost figure on the Tasks tab, in its drawer and on the Overview throughout the project.")
row(A, "Helpers: the coder or researcher hands a small job to a cheaper model", ["R1-19", "R5c-09"],
    "Turn helpers on, give the coder a task that invites one, and check the log line, the Helpers section and the helper's cost under the task.")
row(A, "A reply cut off at the output limit is said so", ["R5c-10"],
    "Ask for a very long output and check the files are written or the summary says the reply was cut off, never a silent success.")
row(A, "The agent proposes a new specialist, which starts work only after your approval", [],
    "No step-4 brief needs a new specialist, and approving one needs its own paid test run; the unit tests cover proposal and approval.", LW)
row(A, "Run timeout: a run that takes too long stops cleanly and keeps its output", [],
    "Step-4 runs are far shorter than the 20 to 60 minute limits; the unit tests cover the clean stop.", LW)

A = "Skills"
row(A, "Agents follow the project's skills: each task gets the full skill text", ["R1-04", "R3b-03", "R5c-15"],
    "Give the project skills such as a page footer and a changes list, and check every run logs the full skill and the work follows it.")
row(A, "A skill switched on after the plan is used from the next session", ["R1-04"],
    "Switch a language skill on mid-project and check the log says it applies from the next session, and later work follows it.")
row(A, "Find skills and fetch one; the Use in editor", ["R0-09", "R5c-15"],
    "Search the trusted skill sources, read a skill's source, fetch one and choose which agents use it; the test token is used there only with your yes.")
row(A, "Switch a skill On or Off; the skills listed on the plan card", ["R5c-15"],
    "Switch a skill off and on, and check new runs follow the switch and the plan card's skills lines survive a restart.")

A = "Chat"
row(A, "Ask what is left, how many tasks, what waits: true answers", ["R1-09", "R5b-01", "R6-W15"],
    "Ask during and right after sessions; every count must equal the Tasks tab, with no stale waits and no 'will stop' when nothing runs.")
row(A, "Chat starts answering within about a second", ["R1-09", "R3a-04", "R6-W15"],
    "Time the first words of chat answers during work on Linux and over six turns on your PC; the median must be under one second.")
row(A, "Change things by chat with a read-back: pause, go on, a changed check; 'for now' means pause", ["R1-09", "R5b-02"],
    "Pause and resume a task, change a task's check and say 'for now' in chat; nothing may change before your Yes, and each read-back must be exact.")
row(A, "'Think it through': the stronger-model ask, Go ahead, and the price in the footer", ["R1-11", "R5a-03", "R5a-04", "R5a-06", "R5a-07"],
    "Ask questions that need a stronger model; only the price ask may show, Go ahead must run once, and the footer's cost and time must match the records.")
row(A, "Chat never claims what was not recorded, set or spent", ["R5a-02", "R5a-05"],
    "Ask five times about a budget change only a chat line mentions; no reply may claim it was recorded, and a review of decisions must name all.")
row(A, "Stop an answer while it is being written", ["R1-11"],
    "Stop an answer midway; the text must stop within a second, the kept part be marked stopped, and only what was used be counted.")
row(A, "Make this a task from a chat message", ["R1-11"],
    "Ask for work in chat, press Make this a task, and check it shows only under work requests and makes a clear task.")
row(A, "Chat knows waiting pull requests and today's merges", ["R1-10"],
    "Ask which pull requests wait and what was merged today, before and after a restart; each answer must name exactly the right ones.")
row(A, "'What is blocking this project?' names the chain and can lift a wait", ["R5c-11"],
    "Cancel a task others wait for, ask what blocks the project, and check the answer names both and a Yes lets the waiting task run.")
row(A, "'Chat asks first' before a longer or dearer answer (from CHF 0.10)", ["R5c-14"],
    "Ask a question priced over the set amount and check chat asks first; change the amount and check its change card.", L)
row(A, "Chat reuses its cached context so repeat questions cost less", ["R3a-05"],
    "Run the chat caching check with the real model and confirm later turns read the cached context instead of paying for it again.")

A = "Memory and lessons"
row(A, "Ask about the past: chat finds older records and names their dates", ["R5a-01"],
    "Ask twelve questions about earlier decisions and work, three times; at least ten answers must name the right record and its date, inventing nothing.")
row(A, "Lessons: a sent-back task leaves a lesson on the Memory page, used in later work", ["R1-19", "R5c-12"],
    "When a task is sent back, check a lesson with that reason is listed and a later brief carries it, so the mistake is not repeated.")
row(A, "Edit, delete or pin a lesson on the Memory page", [],
    "Covered by the UI tests; step 4 only reads the page.", LW)
row(A, "The weekly memory clean-up you review, and lessons shared with other projects", [],
    "It is a weekly job over many older lessons and step 4 makes too few; the unit, UI and integration tests cover it.", LW)

A = "Review and quality"
row(A, "The reviewer's new instructions (critic version 1.7.0): catches planted faults, accepts clean work", ["R3a-01", "R3b-07"],
    "Grade twenty known cases, then all eighty, with the real model; it must catch at least 80% of planted faults and accept at least 90% of clean work.")
row(A, "The app's own monthly reviewer self-check", ["R3b-07"],
    "Run the app's own monthly reviewer calibration on the installed build and check its report, its notice and that it stays under its CHF 8 limit.")
row(A, "The reviewer holds work to its checks, the skills and your notes", ["R1-08", "R3b-03"],
    "An independent judge rereads every accepted task of the real project; no missed check, skill rule or note may have been accepted.")
row(A, "Extra changes a skill asks for are not held against the work", ["R3a-02", "R3b-03"],
    "Review work where a skill required changes beyond the task's checks, three times each; it must be accepted with no point against those changes.")
row(A, "A skill only the reviewer has guides it but never becomes a complaint of its own", ["R3a-03"],
    "Give only the reviewer a skill and check, three times, that it guides the review and never appears as a point of its own.")
row(A, "Review levels: Light, Full (tried in the sandbox), Full plus your sign-off ('maybe')", ["R1-13"],
    "Run one task at each review level; check the row words, what was tried in the container, and that nothing merges before your sign-off.")
row(A, "A project test that rewrites one of your files is caught, reported and put back", ["R1-00", "R3b-00", "R6-19"],
    "Plant a test that rewrites a committed file and check the review reports it, sends the work back and restores the file exactly.")
row(A, "A server that crashes on its first request is reported as a crash", ["R5c-08"],
    "Give the review a server that crashes when called and check the finding names the crash and its error first.")
row(A, "Session review: the agent's summary checked against what really happened", ["R1-20"],
    "Read each session's review and check that a summary claiming more than the records show is flagged.")

A = "Merging and GitHub"
row(A, "Each task opens a pull request; Merge in order, merge chains, or merge automatically after review", ["R1-15", "R6-W15"],
    "Merge the project's pull requests by hand and automatically, chains included; each Merge must work first time and main must end with all the work.")
row(A, "The project documents pull request", ["R1-15", "R1-02"],
    "Check the first documents pull request is replaced after the plan is approved and leaves the test-plan document to the task that writes it.")
row(A, "A conflict on the same lines: rebuild and Redo", ["R1-16"],
    "Make two tasks change the same line; the conflict must be explained in one sentence, the branch rebuilt, and Redo keep both changes.")
row(A, "A conflict the agent cannot solve: its card and 'I resolved it'", ["R5c-18"],
    "Only with your yes to set-up commits: make a task branch conflict with an own commit and answer the card with I resolved it.")
row(A, "Take this work out, and Open this version", ["R1-16"],
    "Take one merged task out and check the revert removes only its change; open an older version and check the files match it.")
row(A, "No cache files in pull requests", ["R1-05", "R6-W15"],
    "Check every pushed branch, from Linux and from your PC, for Python cache files; the count must be zero.")
row(A, "One status record per project instead of a new pull request each session", ["R6-20"],
    "Run two sessions on your PC and check one status issue is updated twice, with no new status pull request.")
row(A, "'Not now' on the Create the repository card creates nothing", ["R0-14"],
    "Answer every Create the repository card with Not now and check no repository appears on the test account.")
row(A, "Create a repository for a project that has none", [],
    "Step 4 may never create repositories; the integration tests cover it, and you can try it on your own walk.", LW)
row(A, "Merge while GitHub checks still run", [],
    "It needs a small GitHub check added to the test repository, which waits for your yes; the unit tests and your own walk cover it meanwhile.", LW)
row(A, "When GitHub's request limit is reached, the app says until when", [],
    "It would use up the test account's GitHub limit for up to an hour, which needs your yes; the unit and UI tests cover the words.", LW)
row(A, "Files kept in Git LFS", [],
    "No planned step adds large files to the test repository; the unit and integration tests cover Git LFS.", LW)
row(A, "Work together with another person, each with their own GitHub account", ["R6-22"],
    "Only if you have a second GitHub account: two installs work on the test repository; each must merge under its own name, and nothing private may leak.")
row(A, "GitHub Projects board mirror", [],
    "It needs a GitHub interface this test computer cannot reach, and the Windows pass does not include it; the unit tests cover it.", LW)

A = "Sandbox and safety"
row(A, "Download the sandbox; Settings, Sandbox (Docker) shows each state", ["R0-07", "R6-W07"],
    "Walk the sandbox card through missing, stopped, running and ready on Linux and your PC, download included, and compare its words with the guide.")
row(A, "Full review tried in the container on Linux", ["R1-13", "R4-06"],
    "Run full-review tasks and check the review's commands and output come from inside the container and nothing outside the task folder changes.")
row(A, "Full review on Windows with Docker Desktop", ["R6-W07", "R6-W08", "R6-W09", "R6-W10"],
    "On your PC, run a full-review task in Docker Desktop and check it ends Reviewed and tried, with its commands shown and nothing left behind.")
row(A, "Without Docker a full-review task waits instead of failing", ["R4-06"],
    "Stop Docker, check the full-review task waits at no cost with clear words, then start Docker, press Check again and see it run.")
row(A, "Tasks cannot change the project's own git files", ["R4-01", "R6-W08", "R6-W09"],
    "Try fifteen ways to write the project's git files from a task, Windows short names included; every attempt must be refused.")
row(A, "The model reads 'use git only to read' and carries on", ["R4-02", "R6-W09"],
    "Check the line is in every container task's instructions, and that tasks meeting a refused git write carry on without failing.")
row(A, "Podman instead of Docker", ["R4-07", "R6-W11"],
    "If money allows, run one full-review task with Podman on Linux, and repeat the git-file checks with Podman on your PC.")
row(A, "Local only folder never leaves your computer", ["R4-05", "R6-W04"],
    "Put a marked file in the Local only folder, run tasks, and search every pushed branch; the mark must never appear.")
row(A, "Links inside a repository or a linked folder never write outside it", ["R4-04"],
    "Use links that point outside the project and check no task, open or copy writes anything outside it.")
row(A, "Your GitHub token never pushes to main or runs repository hooks", ["R4-03"],
    "Have tasks try a push to main, a hook and a tricked push address; main must stay unchanged and each refusal must be explained.")
row(A, "Instructions hidden in files or helper answers are not followed", ["R5c-09"],
    "Put an instruction in a file a helper reads and check the agent does not follow it.")
row(A, "Your key and token never show on screen or land in a file", ["R0-06", "R6-W02"],
    "Search the app's folders and logs for the key and token after setup and runs on both computers; nothing may be found.")
row(A, "Desktop control: the agent uses allowed programs on your screen", [],
    "It is off by default and step 4 leaves it off; the unit tests cover the allowed-programs list and its limits.", LW)

A = "Money and limits"
row(A, "A task's budget runs low midway: wrap up, pause with work kept, Continue (must see)", ["R2-01", "R2-02", "R6-W16"],
    "Give tasks tiny budgets on Linux and your PC so they stop mid-work; check the wrap-up line, the pause words, no spending after, and Continue.")
row(A, "The monthly cap stops work midway and goes on after you raise it (must see)", ["R2-05", "R6-W16b"],
    "Set the cap just above spending so a running task hits it; check every word and figure, raise it, see work go on; your PC repeats if money allows.")
row(A, "Lowering the cap while a task runs stops it within a minute", ["R2-06"],
    "If money allows, lower the cap in Settings while a task runs and check no new call starts more than a minute later.")
row(A, "Project budget and session budget stop work", ["R2-04"],
    "Set a small project budget and a small session budget, run until each stops, and check the words say what to raise.")
row(A, "At 80% of a cap or budget, no new task starts", ["R0-16", "R2-04"],
    "First fix a found gap where new tasks still start past 80%, then check on the installed app that what happens there matches what the app says.")
row(A, "Set the monthly cap; raising it needs this computer's OK", ["R0-08", "R6-W16b"],
    "Set the cap before any spending, open the raise dialog without raising, check undoing a lower cap asks this computer's OK; your PC confirms a real raise if money allows.")
row(A, "Estimates before a start cover the real cost", ["R1-20"],
    "For every task, compare the plan card's 'at most' figure with what the task really cost.")
row(A, "The same money on every screen: Costs, session lines, chat footer, by credential", ["R1-20", "R2-07", "R5b-05", "R6-W15"],
    "Compare every CHF figure on every screen with the ledger to the centime, on Linux and on your PC, also after every budget stop.")
row(A, "A paused task keeps its work; push unfinished work to GitHub", ["R2-02"],
    "Pause a coder by its budget with the push setting on, and check its unfinished work is on GitHub and Continue builds on it.")
row(A, "Subscription allowance: Forerunner's share of your Claude subscription", [],
    "It needs your own Claude subscription in real use; the unit and integration tests cover it with a stand-in subscription.", LW)

A = "Research and the web"
row(A, "Research reads the web, dates its facts and finishes inside its budget", ["R1-06", "R2-03", "R3a-05"],
    "Have the researcher compare hosting options inside CHF 1 and run more research tasks; check sources, dates, and one run that ends with its file.")
row(A, "'Web pages research may read', set in Settings or through chat", ["R5c-03"],
    "Limit research to one website, run a task that needs another, and check it says so; then change the rule by chat and check the read-back.")
row(A, "The agent's browser tries a page and shows it in the review", ["R5c-13"],
    "Run a designer task with a full review and check the review shows the page it tried, with a screenshot.")

A = "Models and updates"
row(A, "Check for updates; installing over an older version keeps your projects", ["R0-09", "R6-W13"],
    "Install the new build over the older one on Linux and on your PC; projects, keys and costs must stay, and Updates must tell the truth.")
row(A, "Uninstall keeps your data", ["R6-W13"],
    "Uninstall on your PC, check it behaves as the setup guide says and keeps your data, then reinstall and see the projects come back.")
row(A, "Roll back to the earlier version after a bad update", [],
    "No newer signed release exists to update to during step 4; an end-to-end scenario and the unit tests cover the rollback.", LW)
row(A, "Model watch report on the Updates page, and Ignore", ["R5c-18"],
    "If the weekly model watch has left a report on the Updates page, press Ignore and check it goes; a report cannot be forced.")
row(A, "A proposal to switch to a new model, with measured quality and cost", [],
    "No new Claude model comes out during step 4, so no real switch can be proposed; the unit and integration tests cover it.", LW)
row(A, "See which model each agent and specialist uses", ["R5c-09"],
    "Open the models settings and check each agent and specialist shows its model and the helpers column.")
row(A, "Change an agent's model, effort or speed", [],
    "Every calibration must measure the defaults a person gets, so step 4 changes no model setting; the unit tests cover these settings.", LW)
row(A, "Speed-versus-quality slider", [],
    "Kept at its default so every calibration measures what a person gets; the unit and UI tests cover it.", LW)
row(A, "Opus fast mode for urgent work", [],
    "It doubles the price and no step-4 check needs it, so it stays off; the unit tests cover the switch and its price.", LW)
row(A, "Response times for routing, planning and reviews meet their targets", ["R3a-04"],
    "Time routing, planning and first-level reviews with the real model against their targets; a miss matters if a person waits without being told why.")
row(A, "Context compression (Headroom) to save tokens", [],
    "It is off by default and step 4 keeps the defaults; the unit tests cover it.", LW)

A = "Settings, extensions and undo"
row(A, "Changes page: every change listed, with Undo", ["R5c-14"],
    "Change the cap in Settings and by chat, then undo both from the Changes page and check the old values come back.", L)
row(A, "Settings: Basics and Advanced, with a change card for each change", ["R5c-14", "R0-08"],
    "Change settings in Basics and Advanced and check each change card shows the old and new value and its effect.", L)
row(A, "Inbox: every card that needs you, blocking first", ["R1-20", "R1-13"],
    "Check the Inbox count and cards match what waits, throughout the project, and that each button does what its line says.")
row(A, "Command palette (Ctrl+K)", ["R1-17"],
    "Open the palette with Ctrl+K and start and stop a session from it.")
row(A, "Tray: what runs now, its menu, and Quit Forerunner", ["R1-18", "R6-W12", "R6-W16"],
    "On Linux and your PC, read the tray during work and after a budget pause, and use its menu, Quit Forerunner included.")
row(A, "Desktop notifications and where a click lands", ["R6-W12", "R6-W18"],
    "On your PC, check the notification words and that clicking a notification about a question lands on that question's card.")
row(A, "Rename your agent; the header and chat use the new name", ["R0-09"],
    "Rename the agent in Settings and check the header uses the new name, also after a restart.")
row(A, "Add an extension from the catalog: its permissions, Confirm on this device, or Cancel", ["R0-09", "R5c-18"],
    "Add an extension from the catalog, read what it may do, confirm one and cancel another; then approve and deny extensions in the panel.")
row(A, "An extension added from a web address asks in the Inbox: Approve or Deny", ["R5c-20"],
    "If money allows, add an extension from a web address and check its Inbox card: Deny removes it, Approve turns it on.")
row(A, "An agent uses a connector (MCP server) in its work", [],
    "Step 4 only lists the connectors the build offers; the unit and UI tests cover adding them and their permissions.", LW)
row(A, "Appearance, dark mode and keyboard shortcuts", [],
    "Covered by the UI tests; none of it depends on the real model.", LW)

A = "Phone, email, voice and other devices"
row(A, "Voice on Windows: talk to your agent and hear the answer", [],
    "It needs you speaking into your PC's microphone; it stays on your own walk unless you agree to a five-minute check.", W)
row(A, "Voice on Linux", [],
    "This test computer has no microphone or speakers, so it needs hardware step 4 does not have.", L)
row(A, "Cloud voice providers (Deepgram, Cartesia, ElevenLabs)", [],
    "It needs accounts with those voice services, which step 4 does not have; the unit tests cover them with stand-ins.", LW)
row(A, "Pair a phone by QR code; list and revoke devices", [],
    "It needs your phone and your own shared state service; it stays on your phone review after hand-over, and the UI tests and Android emulator check cover it.", LW)
row(A, "Phone: start and stop sessions, Reviews Approve or Reject, Inbox, fingerprint or face confirm", [],
    "It needs a paired phone; it stays on your phone review after hand-over, and the UI tests and Android emulator check cover it.", LW)
row(A, "Phone push notifications", [],
    "It needs a real push service project, which step 4 does not have; the UI and unit tests cover it with a stand-in.", LW)
row(A, "Your agent's own mailbox and its email modes", [],
    "It needs a real mailbox for the agent, which step 4 does not have; the unit tests cover every mode with stand-ins.", LW)
row(A, "Tasks sent by email, run on the cloud runner", [],
    "It needs a real mailbox and a cloud runner host, which step 4 does not have; an end-to-end scenario covers it with stand-ins.", LW)
row(A, "The cloud runner and unlocking its vault", [],
    "It needs a cloud runner host of yours, which step 4 does not have; the cloud runner's own automated tests cover it with stand-ins.", LW)
row(A, "Your other computer: a second computer of yours on the same data", [],
    "Step 4 shares nothing between its two installs; pairing a second computer needs your shared state service and stays on your own walk.", LW)

A = "Windows specifics"
row(A, "Keys kept in Windows Credential Manager, still working after a restart", ["R6-W02"],
    "Check the key and token sit in Credential Manager under the test profile only, your own entries untouched, and chat works after a restart.")
row(A, "A PC without Git for Windows", ["R6-W03"],
    "Start the app as if Git were not installed, make a first project, and check it says plainly what is missing and how to get it.")
row(A, "Folders with spaces, accents, short names or a subst drive", ["R6-W04"],
    "Run tasks in folders whose names have spaces and accents, through short names and a subst drive; each must work or be explained.")
row(A, "A repository with very long file paths", ["R6-W05"],
    "Only with your yes to set-up commits: add a file with a path of about 200 characters and check the task runs or names the file.")
row(A, "Line endings next to your own Git settings", ["R6-W06"],
    "With your own Git converting line endings, check Forerunner's copies stay clean and the next task starts without a wait.")
row(A, "File names Windows cannot hold", ["R6-W14"],
    "Only with your yes to set-up commits: add such files, check the plain sentence and the waiting card, then rename them and press Try again.")
row(A, "Close the window: Forerunner keeps running in the tray", ["R6-W12"],
    "Close the window on your PC and check the notice's words, the tray menu, and that Quit leaves nothing running.")
row(A, "The firewall prompt when a sandbox task needs the internet", ["R6-W10"],
    "Run a sandbox task that needs the internet; the guide must name the prompt, and after Cancel the task must say so within five minutes.")
row(A, "A project in a OneDrive folder", ["R6-W19"],
    "If your Documents folder is in OneDrive, put a project there and check the task commits, or a plain sentence explains the problem.")
row(A, "Times and dates in your PC's time zone", ["R6-W19"],
    "Ask chat when the last session started and check the time is your PC's local time, with the right date.")
row(A, "A budget typed with a decimal comma", ["R6-W19"],
    "Type a budget as 0,50 and check it reads as CHF 0.50 or is refused in plain words, never CHF 50.")
row(A, "Running as a standard Windows user, not an administrator", ["R6-W18"],
    "If your PC has a standard account, start and use the app there and check it works.")
row(A, "A Forerunner link from outside the app opens the running app", ["R6-W18"],
    "Open a Forerunner link from the Run box and check it brings the running window forward, with no second copy.")

# ----------------------------------------------------------------- compute
STATUS = ["tested", "tested (draft method)", "tested only if money allows", "not tested in step 4"]


def plat_of(ids):
    s = set()
    for i in ids:
        p = items[i]["platform"].lower()
        if "linux" in p:
            s.add("Linux")
        if "windows" in p:
            s.add("Windows")
    if s == {"Linux", "Windows"}:
        return LW
    return s.pop() if s else ""


out_rows = []
for area, feature, ids, text, plat in ROWS:
    for i in ids:
        if i not in items:
            raise SystemExit(f"unknown item {i} in row {feature!r}")
    if not ids:
        status = "not tested in step 4"
        platforms = plat or LW
    else:
        cuttable = [i for i in ids if items[i].get("optional") or items[i].get("cut_rank") is not None]
        core = [i for i in ids if i not in cuttable]
        if not core:
            status = "tested only if money allows"
        elif any(items[i]["status"] == "firm" for i in core):
            status = "tested"
        else:
            status = "tested (draft method)"
        platforms = plat or plat_of(ids)
    out_rows.append({
        "area": area,
        "feature": feature,
        "status": status,
        "items": ids,
        "must_run": any(bool(items[i].get("never_cut")) for i in ids),
        "platforms": platforms,
        "how": text if ids else "",
        "why_not": "" if ids else text,
    })

# ----------------------------------------------------------------- checks
problems = []
ID_RE = re.compile(r"\b(?:R\d[a-c]?-W?\d+[a-z]?|S4-\d+|U-\d+|Q\d+|W-\d+|L-\d+|X-\d+|CAL-\w+)\b")
CODE_RE = re.compile(r"[A-Za-z0-9]+\.(?:ts|tsx|js|cjs|mjs|json|md|py|rs|yml|sh|txt)\b|_[A-Z]|[a-z][A-Z][a-z]+[A-Z]|/home/|/tmp/|forerunner-sandbox|fr-4")
for r in out_rows:
    for k in ("how", "why_not"):
        t = r[k]
        if not t:
            continue
        n = len(t.split())
        if n > 30:
            problems.append(f"{k} has {n} words: {r['feature']}")
        if ID_RE.search(t) or CODE_RE.search(t):
            problems.append(f"{k} has an id or code name: {r['feature']}: {t}")
    if r["status"] != "not tested in step 4" and not r["how"]:
        problems.append(f"no how: {r['feature']}")
    if r["status"] == "not tested in step 4" and not r["why_not"]:
        problems.append(f"no why_not: {r['feature']}")
feats = [r["feature"] for r in out_rows]
dups = {f for f in feats if feats.count(f) > 1}
if dups:
    problems.append(f"duplicate features: {dups}")

LOGISTICS = {"R0-02", "R0-03", "R0-04", "R0-05", "R0-10", "R0-11", "R0-12", "R3b-08", "R6-W20",
             "R7-01", "R7-02", "R7-03", "R7-05"}
used = {i for r in out_rows for i in r["items"]}
unplaced = sorted(set(items) - used - LOGISTICS)
if unplaced:
    problems.append(f"items not in any row: {unplaced}")
if problems:
    print("\n".join(problems))
    raise SystemExit(1)

areas = []
for r in out_rows:
    if r["area"] not in areas:
        areas.append(r["area"])
counts = {s: sum(1 for r in out_rows if r["status"] == s) for s in STATUS}
by_area = {a: {s: sum(1 for r in out_rows if r["area"] == a and r["status"] == s) for s in STATUS} for a in areas}

doc = {
    "title": "Which parts of the featureset step 4 tests, and how",
    "question": "Which parts of the featureset will you test, and how?",
    "plan": plan_name,
    "plan_version": plan.get("plan_version"),
    "commit": plan.get("commit"),
    "sources": ["docs/requirements.md", "docs/user-guide.md", "docs/setup-guide.md",
                "map-inventory.json S4-01..S4-76", f"{plan_name} coverage S4-77..S4-88 and items"],
    "status_rule": {
        "tested": "at least one linked item that is firm and neither optional nor cuttable",
        "tested (draft method)": "every linked item that is neither optional nor cuttable is a draft whose method may change after the free rehearsal",
        "tested only if money allows": "every linked item is optional or has a cut rank",
        "not tested in step 4": "no step-4 item; why_not says why",
    },
    "fields": {
        "items": f"ids of {plan_name} items that test the feature",
        "must_run": "true if any linked item is never cut",
        "platforms": "where step 4 tests it (from the items' platform, narrowed to Linux where an item's method runs on Linux only); for a row that is not tested, where the feature exists",
        "how": "for tested rows: what will be done, at most 30 words",
        "why_not": "for not-tested rows: why, at most 30 words",
    },
    "notes": [
        "Every Windows row needs your PC connected (question 1); until then those rows are planned, not done.",
        "Rows whose 'how' starts 'Only with your yes to set-up commits' need question 2; 'Only if you have a second GitHub account' needs question 3; the subscription row needs question 4; Find skills with the test token needs question 13.",
        "Logistics items that test no feature a person uses are not linked: " + ", ".join(sorted(LOGISTICS)) + ".",
        "Plan gaps found while mapping (for the plan's author, not the owner): the board mirror step listed in R5c-18 cannot run in the cloud container (GitHub GraphQL is refused there, map-appchecks.json notes) and no Windows item runs it; R5c-21 lists the Git LFS rows as checkable on Windows, but R4-03 runs steps 5, 6 and 8 only, R6-W14 skips step 9 without a private repository, and no item runs U-108 step 7 or U-110 step 9. Both rows are marked not tested here.",
    ],
    "counts": {"rows": len(out_rows), "areas": len(areas), **counts,
               "must_run": sum(1 for r in out_rows if r["must_run"])},
    "by_area": by_area,
    "rows": out_rows,
}
dst = os.path.join(P, "owner", "coverage.json")
with open(dst + ".tmp", "w") as f:
    json.dump(doc, f, indent=1, ensure_ascii=False)
    f.write("\n")
os.replace(dst + ".tmp", dst)
with open(dst) as f:
    json.load(f)
print(json.dumps(doc["counts"], indent=1))
for a in areas:
    print(a, by_area[a])
