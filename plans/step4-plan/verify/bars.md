# Step 4 plan: how good the pass marks (bars) are, and how findings are judged

Code at head a08c9618. I only read; I made no model calls and changed nothing.
Notes on what I read are in verify/bars/nevercut.txt and verify/bars/others_bars.txt.

## 1. What I checked
- All 31 never-cut items, 25 other items (firm and draft), all 56 drafts, R7-01, R7-02, and the 28
  changes_after_review entries against each item's method and bar fields.
- Each bar was checked for three things: an independent judge can measure it from evidence; it is
  written before the run; it is tied to what a person sees.

## 2. The rule for sorting findings (R7-02) does not match the 9 Dec plan (MUST)
The 9 Dec plan is in NEXT-SESSION.md:767-841. It has four groups:
1. stops you using it, or hurts you;
2. misleads you, or might stop you;
3. a rough edge. A group-3 item is fixed only when its screen is being changed for something else,
   or when the real project meets it. Seven group-3 items were moved up because "a person meets
   them on the main screens". The rest go on a list after the hand-over, for the owner to decide;
4. does not matter: not done.
The plan also has a rounding rule: tiny differences (0.04 against 0.05) do not matter, only a very
different value does; the same number should show everywhere; a correct exact number should exist
somewhere.

R7-02 has only two outcomes: "stops use or misleads" gives a fix before hand-over; everything else
goes to BLOCKERS.md and the user guide. It leaves out:
- "hurts you" and "might stop you";
- the group-3 cases that are fixed (main screens, met by the real project);
- "a list for the owner to decide": R7-02 sends these to the user guide on its own;
- group 4 (not done, not listed);
- any rounding rule.
Proposed change: use the four groups word for word. Add this rounding rule: a difference from the
ledger of at most 1 centime per line is recorded but is not a defect; the same quantity shown as two
different numbers on two screens is "misleads", whatever the size; a difference of more than CHF 0.05
or more than 5% is "misleads" (this limit is a draft; the owner approves it in bars.json).

## 3. R7-01 judge and refuter (SHOULD)
- Name the verdicts: pass / fail / not provoked / not tried / not judged (control failed).
- Today the refuter checks only defects. It should also check a sample of passes on never-cut items
  (at least 1 in 3, plus every pass that rests on an absence of evidence).

## 4. R0-05 writes bars.json before the first paid call (SHOULD)
The first paid call may be the R3a-01 harness run, which is recorded in tests/live/spend.json, or a
bench call; neither is in ledger.tsv. The bar must compare the bars.json time with the earliest row
in all ledgers. Every "read from X before the run" in a bar must be filled in inside bars.json before
the first paid call. This applies to R2-04, R1-14, R4-05, R5c-06 and R6-W15.

## 5. Bars that can pass while the feature is broken
- R1-05 (MUST). All the planted mistakes are data edits.
  - Mistake (a) is caught only by line 3's "at least 12 books" test.
  - Mistake (b) needs a test that compares against the committed books.html, but the brief does
    not ask for one.
  - No mistake is planted in build.py itself.
  Add mistake (d): build.py drops the last row. Add mistake (e): build.py puts the author in the
  title cell. For each, the project's own tests must fail and the critic must send the task back.
  Also, "9 of 10 coder tasks pass their checks (activation gate 90%)" uses the wrong measure:
  adding-a-specialist.md:253-254 defines the 90% activation gate on eval sets, not on real tasks.
  The app's own checks passing is not proof of correct work. Use a rate the judge decides over all
  coder tasks.
- R3b-05 and R3b-06 (SHOULD). The bars only say the finding is absent, so they pass when the test
  check never ran. That happens when npm is missing ("npm is not installed where the checks run",
  critic.ts:740-830) or the sandbox fails to open. The bar must require that the test check ran
  (check-writes words or a test line in the drawer). Plant one hand-edit to events.js that the test
  must catch.
- R5a-01 (SHOULD). "0 replies say a recorded thing is missing ... without a recall call" lets a false
  "missing" through when recall did run. Make it 0 false "missing" replies, whether recall ran or not.
- R3b-04 (SHOULD). The case runs on linked local folders. Those have no pull requests, and tasks run
  in the person's folder (executor.ts:676-715, compose.ts:3455-3470). So "0 sent back for a file only
  a sibling's unmerged pull request holds" can never fail. The plan card's 'after "..."' and the
  "(file comes from the task ... may not be there yet)" note are the real evidence: plan-files.ts
  and intake.ts:1290-1330. Also, "Home page task runs first" is wrong: an about-page task that does
  not wait may run first. Write "runs before every task that waits for it".
- R2-01 (SHOULD). "after Continue the task ends Done and is reviewed once" fails the money bar if the
  critic rightly sends the task back. Judge the money stop apart from the review verdict.
  "one step's worst case" is vague: use the largest single call in the ledger. The file paths
  disagree: swap/ics-notes.md and docs/ics-notes.md. The word-for-word bar must accept the variants
  in budget-pause.ts:525-640 ("listed one thing"; "this run spent X, Y in all,").
- R6-W09 (SHOULD). Its draft rule says a run with no git write is not a pass. R4-02 (2) says that on
  a tempting task, a run with no git write that still does the work IS a pass. Use one rule. R6-W09
  also allows a second git write after a refusal; R4-02 allows one in total. Set a minimum number of
  runs that meet a refusal; below it, the result is "not provoked".

## 6. Bars that judge things a person never sees
- R2-05 (SHOULD). The sentence "This month's cap has X left: the work pauses there ..." is only in
  the API answer (server.ts:2610-2626, start-words.ts:20-21). For Start, apps/ui/src never shows it
  (only ShellBars shows the /kill monthPause). Record it, but do not judge it. Judge the dialog hint
  instead (StartSessionDialog.tsx:689-691, "... Left this month: X."). The Variant B and C bars
  belong to R2-06 and R6-W16b; take them out of R2-05.
- R2-03 (NIT). The cache-token and USD extras are internal: record them, do not judge them.

## 7. Vague bars
- R3b-02 (SHOULD): "testable criteria" and "right dependencies" have no definition. Use a list:
  every deliverable in the brief is covered by a task; every criterion names a file or an
  observable result; every task that reads another task's file waits for it.
- R1-01 (NIT): "clear grouping" is not defined. Use: every deliverable in the brief is covered.
- R6-W12 (NIT): "All words match exactly" does not say which words. List them.
- R3b-03 (NIT): its bar contains an instruction to edit the docs. Move it to method.
- R4-06 (NIT): its bar does not include the 'Not in this session' words.
- R1-17 (NIT): "Stopped after the task, as asked: N not started." matches the code only when the
  button is pressed before the first task (user-guide.md:1184-1192). Mid-session, the counts list is
  "N done, ..., N not started" (result.ts:495-510, event-lines.ts:190-207). Write: starts with
  "Stopped after the task, as asked" and its counts match the Tasks tab.
- R5a-06 and R5b-05 (SHOULD): both multiply by a fixed 0.80. The app can fetch a live rate
  (billing/rates.ts:24). Use the rate the run recorded. R5a-06 should be "within one centime", as
  R1-11 is.
- R2-02 (NIT): its bar copies Variant A's "reads at most 2 pages", which does not apply to a coder.

## 8. Method that cannot be done as written: R1-04 (MUST; make it a draft)
R1 brief lines 5 and 7 say to use "Extensions -> Skills -> Add" and type the skill's text there. No
such screen exists. SkillsGroup.tsx has only a switch and "Use in". FindSkillsDialog.tsx:214-232
takes a source (owner/name, an https address, or a folder on this computer).
ExtensionsPage.tsx:594-595 sends skill folders to Find skills.
The expected words "page-language was switched on after this session started" appear only when the
audit row is skills.enable or extensions.enable (skills/agents.ts:28-88). Adding a skill writes the
audit row "extensions.add" (extensions/registry.ts installSkill), so the words are "was added ...".
Fix: commit the skills to .claude/skills with the switch Off before Start, then switch them On
mid-session; or accept every form skillAfterSessionLine gives.
Also, "every accepted task adds its CHANGES.md line" should say "every accepted coder or tester
task", because only those two use release-notes.
R1-08 depends on the same lines 5 and 7.

## 9. Are the drafts labelled honestly?
- R6-19 and R5c-03 are drafts but their unsure field is empty. Fill it in.
- These firm items have draft parts that are labelled inline: R1-20, R2-01, R2-05, R5a-01, R5a-02,
  R5a-06 and R6-W09. That is acceptable, except that R6-W09's unsure still talks about a "4-of-5
  bar" that is no longer in the bar.
- These firm items should be drafts, because nobody has walked their method:
  - R1-04: its UI does not exist (section 8).
  - R3b-04: its route changed to linked folders and has never been walked. Its unsure says
    "None known", but the repoRefOf risk below applies.
- R1-00 is new and has not been walked, but its unsure is filled in, so it can stay as it is.

## 10. Did the critics' must-fixes reach the method and bar fields?
| Must-fix | Applied? | Notes |
|---|---|---|
| R3b-04 sibling-file case | yes, partly | in method and bar; weak on linked folders (section 5) |
| R2-05 Start dialog | yes | StartSessionDialog.tsx:309-324, :347, :412-416, :514, :689-691 match |
| R1-05 planted mistakes | yes, partly | three data mistakes; no mistake in build.py (section 5) |
| CHF 29 cap -> CHF 40 cap, 80% | yes | R0-08 and R2-05; 80% = CHF 32; R6-W16 at CHF 12; the 80% line is in R2-05, R2-06 and R6-W16b |
| R1 note judged | yes | R1-08 line 4 'Take one, leave one.' and line 10a, one line per shelf; R1-18 |
| R2-02 "0 pushes while paused" removed | yes | |

## 11. Owner MUSTs with no never-cut item
- Project-manager 1.2.0 must be calibrated with the real model, but no never-cut item covers it.
  R3b-02 is not never-cut.
- A real model must read GIT_READ_ONLY_BRIEF_LINE, but R6-W09 is not never-cut. Note:
  executor.ts:676-715 leaves the line out of briefs for linked local-folder projects with no branch.
  Those briefs get only "Do not commit, push or open a pull request: the person keeps the history."
  So the R6-W09 runs must use a project with a repository.
- R3a-01: changing the eval set after seeing rule-5 false send-backs bends the bar. Record the result
  on the unchanged set as 1.7.0's verdict. Any change to the set needs the owner's OK and a note in
  gates.md.

## 12. Product findings
1. intake.ts:792-808 repoRefOf reads an absolute local path such as /home/frp/fr4-work/u110-a as
   the GitHub repository {owner: fr4-work, name: u110-a}. It does this because the path has three or
   more parts and no scheme.
   - Other code refuses such paths: docs.ts:580-592 parseRepoRef returns null, and docs.ts:628 and
     compose.ts:3457 check isAbsolute.
   - These uses have no such check: intake.ts:1304 (withPlannedFileWaits, the X-6 file check),
     :1385, :2006, :2024, :3275, :3313 and :3662.
   - No test calls repoRefOf with an absolute path.
   - Possible result: in a project linked to a local folder, the X-6 check asks GitHub about the
     wrong repository, and docsTarget becomes "repository".
   - Rating: misleads (it might stop work). Unverified end to end.
   - Suggestion: run one linked-folder project in the R0-04 rehearsal first, at no cost. Then fix
     with the same isAbsolute check if needed.
2. The month-pause sentence in the Start answer is not shown for Start. Not a fault: the dialog
   already shows "Left this month".
3. Linked-folder briefs leave out GIT_READ_ONLY_BRIEF_LINE. This is by design, so it is not a
   fault, but it limits where R6-W09 can run.
4. A note from R1-04: no UI adds a skill by typing its text. Not a fault, because Find skills covers
   folders. Rough edge only if the user guide says otherwise. I did not check the guide for this.
