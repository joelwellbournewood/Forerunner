#!/usr/bin/env python3
"""Self-check of the generated step 4 page against plan.v4.json and the owner files (check 27, page stage).

Started from check8/page_selfcheck.py; updated for the lead decisions of check 9 (D1-D14), of check 10 (E1-E12:
section 9b) and of check 11 (F1-F4: section 9c). Every earlier check that still holds is kept. Check 11 changes two:
R5c-22's cost basis now counts six or seven paid runs (F3), and 'test bench' may no longer appear at all (F4); the
rule "no fr-4b for Book swap shelf items" is now "the project named exactly 'Book swap shelf' never runs on fr-4b".
Check 12 (G1-G6: sections 9c and 9d): R2-05's automatic fr-4b fallback is now a stop-and-ask (totals.fallback_if_asked,
contingency profile /home/frp/fr-4c), so check 11's F2 block is rewritten for it; R5c-22 counts six to eight runs at USD
0.15 (0.1-0.3); R6-22 moved to run 9 on Linux; R5c-23 is new; questions 3 and 4 show their answers; the gate line and a
calendar without dates; the coverage comparison reads check12/backup and allows only this round's row changes.
Check 13 (H1-H7: section 9e): questions 3 and 4 are answered, so R6-22 and R6-W17 are planned (planned 42.17,
conditional 1.55, yes-checks 0.55; the bar end stays 63.72); R6-22 is cut step 7 (the cut list saves 4.90); the Windows
stop rule and run 10's summary name the subscription as a check you said yes to; totals.fallback_if_asked gains
'setup' and 'runs_anyway' (R2-07), and runs_there starts with R2-06's Variant B; the stop-and-ask line adds that R2-07
still runs; R2-05's 'Work together' reason is the lead's; hours 59.25 (R5c 7 h) and a paid day 4; the coverage
comparison reads check13/backup and allows only the work-together row's status change.
Check 14 (I1-I7: section 9f): on fr-4, R5c-11 and R5c-17 run in the small local-folder project 'shelf-q' (R5c-11 costs
USD 0.25: planned 42.27, bar end 63.82); R2-06 goes to the fresh profile only on route (ii); the in-app spend is restated
from the runs; totals.fallback_if_asked.if_no says what a no means, and both stop-and-ask lines add it (the one under
'Checks that are never cut' also says how many never-cut checks a no can hold back); the line starts 'when the runs
need it'; R0-08's owner line names the raise to CHF 50; small words. The coverage comparison reads check14/backup and
allows no status or item change.
Check 15 (J1-J14: section 9g): R5c-19 and R5c-20 make no model call on fr-4 and run there whatever the owner answers,
as R2-07 does (totals.fallback_if_asked.runs_anyway), so R5c-19 leaves the not-tried list; the stop-and-ask line says
'those of these not yet run' and its 'no' sentence (if_no.plain, computed from the lists) names the known-limits check
as waiting and the three either-way checks by their titles, in place of the separate 'still runs either way' sentence;
the never-cut line adds the one never-cut check a yes leaves with only its Settings step; R5c-11 is a draft (drafts 56;
coverage tested 84, tested (draft method) 36); R7-03's and R0-08's owner lines, the pull-request row, R0-06's token B
read, the optional checks' start rule, R5c-17's reading after Reopen, R5c-11's cancel step and R2-05's fr-4b cap. The
coverage comparison reads check15/backup and allows only the blocking-check row's status change.
Check 16 (K1-K9: section 9h): R5c-16 makes no model call, so it costs USD 0 (run R5c USD 6.20, planned 42.22, bar end
63.77) and runs on fr-4 whatever the owner answers (totals.fallback_if_asked.runs_anyway; it leaves the not-tried list);
totals.fallback_if_asked gains 'if_yes' (what a yes means for the re-checks of fixes), and the stop-and-ask line adds
its plain sentence and, in brackets, the parts that exist only with a yes to question 2; the never-cut line says 'would
leave ... if it has not yet run'; R2-05's CHF 0.40 retry, R0-06/R6-22's push-right read (person B waits until the
right is confirmed), R2-06's raise back, the optional checks' start rule (counting the runs still to come) and the 80%
line (the old warning was never shown; the fix under review stops new tasks and says so). The coverage comparison reads
check16/backup and allows only the 80% row's new name.
Check 17 (L1-L9: section 9i): the Windows run's first paid check is the monthly-cap check, in its own project, and its
raise sets the CHF 12 cap (the run's order, set-up, stops and the money rule's Windows line; a failed raise is a
stop-and-ask); R5c-16 checks the New project dialog's refusal, offer and 'Open it'; the stop-and-ask lines say a yes
leaves these checks, if not yet run, waiting for the test profile's raise (never fewer checks than a no) and give the
two money checks' expected case first; the question-2 parts name their checks by title; the 80% words are judged where a
second task waits (R2-04); R0-06/R6-22's push right on GitHub's collaborators page; R0-10's accepted count fix and
live-8; the subscription share's 76% line; the R0-16 fix is accepted (no 'under review'). The coverage comparison reads
check17/backup and allows only the 80% row's items and how and the one-repository row's how.
Check 18 (M1-M11: section 9j): the 80% words are judged for sure, with no model call (R2-04's extra Start past the
project's line; R6-W16b's Start past the month's line on Windows); the home2 route of the Windows setup check; a line
above the monthly-cap check on Windows says the key and token are typed first; a monthly-cap check cut for money sets
CHF 12 at the start; the Windows stop-and-ask says what yes and no mean (the second Windows test profile; a second,
shorter window at the PC); the never-cut line on Windows; every fix status the same everywhere ('done and accepted by an
independent review'; R0-17 'being joined and checked now'); route (ii)-only text marked; one name per test profile; the
Changes-on-your-PC question; '12 h of them already done'; the page no longer reads revise-summary. The coverage
comparison reads check18/backup and allows only the subscription row's and the setup-assistant row's how.
Check 19 (N1-N12): R3a priced from the harness estimates (R3a-02 0.92, R3a-03 0.62, R3a-06 3.05: planned 44.06, bar
end 65.61, margin 7.39, outer 29.19); the 80% words are judged after a reset of the budget or cap to spending / 0.9 when
the spending is not at 80-99% of it (R2-04, R6-W16b; quotes name 'CHF <the budget then set>' / 'CHF <the cap then
set>'); route (ii) only if R0-04's rehearsal shows the 80% fix not working; every fix done (R0-17 pushed, checked and
installed; R0-10's live-8 and live-9 files being joined), so the header and question 10 say 'all done or being joined
before the runs'; the folder and 80% rows say 'Fixed before the runs'; the fixes intro says the new build is installed.
Check 20 (O1-O5): R6-W16b in R2-04's relative form in every branch (the cap reset to spending / 0.9 if needed, Costs
read again, the second Start only at 80-99%; no fixed-figure test); route (ii) only if R2-04's second Start past the
project's 80% line still runs a task (the page: 'Only if the earlier 80% check shows a task still starting past the
line'); R2-04 cancels its other tasks before the session part; the step 4 app build is the installed fix build (plan
commit 037648c9), live-8 and live-9 joined on the work branch, so every fix is done and the header and question 10 say
'all done before the runs'; '(R2-04 judges the project's form of these words; ...)'; the 80% row says once that the
month's words show only on the PC unless money runs short. The coverage comparison reads check20/backup and allows only
the 80% row's how.
Check 21 (P1-P6: section 9m): R0-01, R0-03 and R0-11 show as done (their page lines start 'Done'); R0-01's lines name no
health check (fr doctor left R0-01) and its one known note in plain words; R3a-01 starts with the HEAD check for
300fd2d7 in the plan (never on the page); R0-03 carries --no-sandbox; R6-W16b's restart at the spend plus CHF 0.40 asks
'Confirm on this device' and makes a new task; R2-05 and R2-06 say 'the month's form is judged in R6-W16b'; the Run 1
plain line and the install row start 'Check the installed build on Linux'; the header and question 10 say 'already done
before the runs'; the 80% row ends 'and not at all if money runs short'; R2-04's pass adds 'if the spending allows it
(at least CHF 0.04)'. The coverage comparison reads check21/backup and allows only the 80% row's and the install row's
how. Totals unchanged.
Check 22 (Q1-Q8: section 9n): R3a's start check runs once, before R3a-01's first call, and later calls allow only
' M tests/live/spend.json'; both R2-05 restarts and R6-W16b's restart (after either pause line) name Stop now, a cancel,
a raise to the spend plus CHF 0.40 and a new task with the same text; one rule for a raise that cannot be confirmed (no
'not run, not failed' anywhere; the page's money rule and R6-W16b's line say it); R0-09's bar names no fr doctor and
its parts (1) and (3) are done, the update is checked on your PC (the update row is R6-W13, Windows); R0-04 forbids a
saved credential wherever Start is pressed; R0-07's 'missing' state only on your PC; R0-13 is done (55 drafts); every
fr-p checksum uses grep -v; the shared state in the paid runs' set-up; the nits. The coverage comparison reads
check22/backup and allows only the AppImage row's how, the update row's items, platforms and how, and the sandbox row's
how. Totals unchanged.
Check 23 (S1-S8: section 9o): R0-04's bar is scoped to the walks from the second free pass on (walk 1 a finding); R0-04
is done (54 drafts), steps 7, 8 and 14 first seen in the paid runs; R0-14's card first shows in the paid runs; no text
says the second free pass is running; question 9's list, question 4's why, R6-W17, R6's set-up, R6-W20 and R7-03 name
Claude Code's own files on Windows; R5c-23's scan names the Agent SDK's files; 'missing' is not tested on either
machine and nothing says 'before Docker Desktop is set up'; R6-W16b's task-budget restart raises the cap and makes a new
task; the unaided wording; every paid item that presses a Stop control times it; app-made projects are seeded after
their first run; nothing expects a read-back for chat 'add a task' or a confirm for 'Try again'; the nits (the AppImage
row, R6-W16b's How line and one meaning of 'start again', the stop-and-ask's finding sentence, the CHF 12 rule, 'the
step P profile', the three 'Done: ' rows, R0-02's profiles, R0's .claude record). The coverage comparison reads
check23/backup and allows only the install, AppImage, no-key and sandbox rows' how. Totals unchanged.
Check 24 (T1-T9: section 9p): R6-W17 takes the .claude before-record immediately before it starts and the after-record
right after it (R6-W20 only names the step); no copy of .claude.json in C:\\FrTest (the one copy is
%USERPROFILE%\\.claude.json.before-step4); R7-03 lists the new entries and removes only those the owner agrees to, and
never puts .claude.json back: the page says he decides; R3b-08 always runs (USD 0.35 moves to planned); R6-19 and R6-W09
each add a priced first run (USD 0.12); the token scan again after R6-W17; the Run 1 rehearsal words; route A's go or
no-go asks him to start Docker before any switch, and absent Docker means the Docker checks are not tried; R5c-23, R7-03's
six profiles, R6-W07, R1-17, R6-W16b, 'Part done:', R0-17 and R0-04. Totals: planned 44.65, conditional 1.20, bar end
65.85, margins 7.15 and 28.95. The checks changed for it (each message says 'check 24'): the totals pins (section 0, O1,
P1-P6, Q1-Q8, S1-S8), only-if-needed USD 0.65, the never-cut sentence (one check), N1/N2/N9's sum, the verification
order (v16 to v23 move one place), M2's and S8 page[5]'s R6-W16b words, M7's Windows line, P2's 'Part done', Q7's and
S1's R0-04 words, and S2's .claude texts. The coverage comparison also reads check24/backup and allows no row change.
Check 25 (U1-U5: section 9q): on Windows the subscription is used only inside R6-W17: route A's click 11 and route C's
new click 6 say to paste the token only when that check is next, and R6-W17 switches back to 'API key only' and removes
the token right after its one task (both read back), then takes the after-record and runs the scans; the next paid
Windows task's log must show the API-key route (R6's sixth stop); R7-03 takes an end record and removes only the
.claude entries that check made, and only with the owner's yes (question 4, question 9 and the Windows intro say so);
the token-prefix searches read a pattern file, and the owner's own script searches for the exact token under .claude;
R6-W17's route C cell and the launchers, R3b-08's citation, R1-17's pass, R0-04's title, the never-cut line's
condition, R6-W07's Docker sentence; the R7-03 card. Totals unchanged. The checks changed for it (each message says
'check 25'): the never-cut sentence, the verification order (v16 to v24 move one place), H7/I6/J4's R7-03 how, route
A's click 11 and route C's click count, S2's R6-W17 and R7-03 texts, T1's before-record rule, T7's R0-04 title and
T9's R1-17 pass. The coverage comparison also reads check25/backup and allows no row change.
Check 26 (V1-V6: section 9r): R6-W17 names the test profile in use wherever it removes the token or reads the log
(forerunner-step4 with C:\\FrTest\\home\\logs\\daemon-shell.log, or forerunner-step4b with
C:\\FrTest\\home2\\logs\\daemon-shell.log on R6-W16b's yes route), its second run without Git keeps that profile and
changes only PATH, and step (8) reads only the newest 'billing source picked' line written after the switch-back; route
C's click 6 adds check-route.cmd (OK or STOP, stop on STOP); R6's sixth stop and question 4 say what a yes and a no
mean; route A's click 11, question 4 and the R6-W17 card name the second paste into find-test-token.ps1; the owner's
R6-W17 card in the app's order; every findstr prefix scan has /i; question 9 lists the subscription token; R7-03's
route C cell 'yes, with the launcher'; the switch-back sentences say 'right after its task (or its second task, if Git
was missing)'; the R7-03 card keeps the projects and voice folder and history promises (45 words for that card only);
R6-W17 and totals.known_limits record that the app cannot remove a saved Claude credential, and the R6-W17 card says it
in plain words. Totals unchanged. The checks changed for it (each message says 'check 26'): E6's R7-03 row, the
verification order (v16 to v25 move one place), the S1-S8 and check 25 word limits (45 for R7-03's card), check 25's
R6-W17 card, step (5), log path, lead bar, R6-W20 entry, question 4 sentence, pattern-file scan (/i) and R7-03 pass.
The coverage comparison also reads check26/backup and allows no row change.
Check 27 (W1-W4: section 9s): R6-W17's switch-back-time.txt holds the UTC time in the daemon log's own ISO form,
written with PowerShell (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ'), and step (8) and
check-route.cmd compare it as text with each log line's first field, in daemon-shell.log and daemon-shell.log.1 (also
in route C's click 6); R0-04's card names the rehearsal's main faults and the count of the rest, and says the
placeholder went to Anthropic and was refused (70 words for that card); R1-17's pass times the press-to-app delay (over
5 seconds is a fault; the rehearsal saw 12 to 24 seconds) and six other stop cards add the short form (60 words for
those passes); route C's click 6 sets 'API key only' before remove-test-token.cmd and names nogit-inuse.cmd (also in
R6-W17's step (4) and launcher list); the subscription coverage row says two tasks on the PC if Git was missing;
R6-W17's pass is the lead's (50 words) and its title the lead's (18 words); the card note says 'the second Windows test
profile'; route A's click 11 names 'Open the setup assistant', 'Claude subscription' and 'Subscription token'; the
known limit says nothing deletes a saved Claude credential; R6-W01 cites compose.ts:2022. Totals unchanged. The checks
changed for it (each message says 'check 27'): the verification order (v16 to v26 move one place), the coverage
comparisons (the subscription row's how), and the pins W1-W4 replace (named in section 9s's comment).
Run: python3 -I check27/page_selfcheck.py [<page.html>]  or  python3 -I check27/page_selfcheck.py <plan-dir> <page.html>
Reads only; prints one line per failure and exits non-zero on the first failure.
"""
import glob
import html
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
LIM26 = {("R7-03", "how"): 45, ("R7-03", "pass"): 45}  # check 26, V5 page[6]: the owner word limit, this card only
STOP27 = ["R1-17", "R2-05", "R5b-04", "R5c-07", "R5c-18", "R5c-22", "R6-W16b"]  # check 27, W3: the seven stop cards
LIM27 = dict(LIM26)
LIM27.update({("R0-04", "how"): 70, ("R6-W17", "pass"): 50, ("R6-W17", "title"): 18})
LIM27.update({(x_, "pass"): 60 for x_ in STOP27})


def lim27(x_, k_):
    """check 27: an owner line's word limit (35 for how and pass, 12 for a title, or the raised one in LIM27)."""
    return LIM27.get((x_, k_), 12 if k_ == "title" else 35)
P = os.path.dirname(HERE)
if len(sys.argv) == 2:
    PAGE = sys.argv[1]
elif len(sys.argv) > 2:
    P, PAGE = sys.argv[1], sys.argv[2]
else:
    PAGE = os.path.join(os.path.dirname(P), "step4-test-plan.html")


def load(name):
    with open(os.path.join(P, name)) as f:
        return json.load(f)


plan = load("plan.v4.json")
cov = load("owner/coverage.json")
pq = load("owner/plain-questions.json")
pr = load("owner/plain-runs.json")
cut = sorted(load("owner/plain-cut-order.json"), key=lambda e: e["rank"])
lines = {}
for f in sorted(glob.glob(os.path.join(P, "owner", "items-*.json"))):
    with open(f) as fh:
        for row in json.load(fh):
            lines[row["id"]] = row
with open(PAGE) as f:
    H = f.read()
T = plan["totals"]
I = {i["id"]: i for i in plan["items"]}
runs = sorted(plan["runs"], key=lambda r: r.get("order", 0))
NUM = {r["id"]: k + 1 for k, r in enumerate(runs)}
RN = pr["names"]
QNUM = {q["id"]: k + 1 for k, q in enumerate(pq)}
QBY = {q["id"]: q for q in pq}
YES = re.compile(r"^only if (Q\d+) is yes$")
NEEDED_WORDS = "checks that run only if an earlier run did not already show the result"
RESERVE_WORDS = "reserve for repeat tries of must-run checks and re-checks after fixes"
done = []


def ok(cond, what):
    if not cond:
        print("FAIL:", what)
        sys.exit(1)
    done.append(what)


def money(s):
    return float(s.replace(",", ""))


def close(a, b):
    return abs(a - b) < 0.005


def cost(ids):
    return round(sum(I[x]["cost_usd"] for x in ids), 2)


def yes_q(it):
    m = YES.match(str(it.get("conditional") or ""))
    return m.group(1) if m else None


def group(it):
    if yes_q(it):
        return "yes"
    if it["optional"]:
        return "optional"
    if it["conditional"]:
        return "needed"
    return "planned"


YES_IDS = [i for r in runs for i in r["item_ids"] if yes_q(I[i])]
NEEDED_IDS = [i for r in runs for i in r["item_ids"] if group(I[i]) == "needed"]
OPT_IDS = [i for r in runs for i in r["item_ids"] if group(I[i]) == "optional"]
yes_usd, needed_usd, opt_usd = cost(YES_IDS), cost(NEEDED_IDS), cost(OPT_IDS)

# 0. the plan's figures the lead fixed for this round (D5), and the groups that make them up
ok(close(T["planned_usd"], 44.65) and close(T["conditional_usd"], 1.2) and close(T["optional_usd"], 3.35)
   and close(T["optional_conditional_usd"], 0.0) and close(T["planned_plus_reserve_usd"], 65.85)
   and close(T["margin_usd"], 7.15) and close(T["margin_to_outer_bound_usd"], 28.95),
   "plan totals are check 24's figures (T4, T5): 44.65 / 1.20 / 3.35 / 0.00 / 65.85 / 7.15 / 28.95")
ok(not [i for i in YES_IDS if I[i]["optional"]], "D5: no check that needs a yes is optional")
ok(close(yes_usd, 0.55) and close(needed_usd, 0.65) and  # check 24, T4: R3b-08 left the only-if-needed group
   close(yes_usd + needed_usd, T["conditional_usd"]),
   f"yes-checks USD {yes_usd:.2f} + only-if-needed USD {needed_usd:.2f} = conditional USD {T['conditional_usd']:.2f}")
ok(close(opt_usd, T["optional_usd"]), f"optional checks USD {opt_usd:.2f} = totals.optional_usd")
ok(pr.get("number") == NUM, "D12: owner run numbers 1-11 follow the run order")

# 1. header figures: planned = sum of the money bar's run segments; bar end = header total = plan
figs = re.findall(r'<div class="fig(?: warn)?"><b>([^<]*)</b><span>([^<]*)</span></div>', H)
ok(len(figs) == 5, "five header figures")
head_planned = money(re.match(r"USD ([\d.,]+)$", figs[0][0]).group(1))
head_total = money(re.match(r"USD ([\d.,]+)$", figs[1][0]).group(1))
ok(close(head_planned, T["planned_usd"]), f"headline planned {head_planned:.2f} = totals.planned_usd {T['planned_usd']:.2f}")
ok("the checks that need your yes" in figs[1][1], "header total names the checks that need your yes")
seg_rx = re.findall(r'<rect class="seg s[12]"[^>]*><title>Run (\d+): ([^<]*): USD ([\d.,]+) planned</title>', H)
segs = [money(v) for _, _, v in seg_rx]
ok(close(sum(segs), head_planned), f"money bar run segments sum {sum(segs):.2f} = headline planned {head_planned:.2f}")
for n, name, v in seg_rx:
    rid = next(r for r, k in NUM.items() if k == int(n))
    ok(html.unescape(name) == RN[rid], f"money bar segment 'Run {n}' is '{RN[rid]}'")
seg_nums = [n for n, _, _ in seg_rx]
labels = re.findall(r'<text class="segl on-s[12]"[^>]*>([^<]*)</text>', H)
ok(labels and all(lab in seg_nums for lab in labels), f"D12: money bar segment labels are run numbers {labels}")
ok(not re.search(r'<text class="segl[^"]*"[^>]*>R\d', H), "D12: no run code on the money bar")
allow_m = re.search(r'<rect class="seg allow"[^>]*><title>allowances: USD ([\d.,]+) \(USD ([\d.,]+) for retries, USD ([\d.,]+) for ([^<)]*)\)</title>', H)
ok(allow_m is not None, "allowances segment hover splits retries and only-if-needed checks")
allow = money(allow_m.group(1))
ok(close(allow, T["retry_allowance_usd"] + needed_usd) and close(money(allow_m.group(2)), T["retry_allowance_usd"])
   and close(money(allow_m.group(3)), needed_usd) and allow_m.group(4) == NEEDED_WORDS,
   f"D5/D8: allowances {allow:.2f} = retries {T['retry_allowance_usd']:.2f} + {NEEDED_WORDS} {needed_usd:.2f}")
yes_m = re.search(r'<rect class="seg yes"[^>]*><title>([^<]*)</title>', H)
ok(yes_m is not None, "D5: the money bar has its own segment for the checks that run only with your yes")
yes_title = html.unescape(yes_m.group(1))
ok(yes_title.startswith(f"checks that run only with your yes, counted as if you say yes: USD {yes_usd:.2f} ("),
   f"yes segment says USD {yes_usd:.2f}, counted as if you say yes")
for i in YES_IDS:
    t = re.sub(r"\s*\((?:optional|only with your yes)\)$", "", lines[i]["title"])
    ok(f"{t} (question {QNUM[yes_q(I[i])]}, USD {I[i]['cost_usd']:.2f})" in yes_title, f"yes segment hover lists '{t[:40]}'")
res_m = re.search(r'<rect class="seg res"[^>]*><title>([^<]*): USD ([\d.,]+)</title>', H)
ok(res_m and res_m.group(1) == RESERVE_WORDS and res_m.group(2) == f"{T['reserve_usd']:g}",
   f"D10: reserve hover reads '{RESERVE_WORDS}: USD {T['reserve_usd']:g}'")
res = money(res_m.group(2))
order = [m.group(1) for m in re.finditer(r'<rect class="seg (s[12]|allow|yes|res)"', H)]
ok(order[-3:] == ["allow", "yes", "res"] and set(order[:-3]) <= {"s1", "s2"},
   "D5: bar order is planned runs, allowances, yes-checks, reserve")
bar_end = sum(segs) + allow + yes_usd + res
ok(close(bar_end, head_total) and close(head_total, T["planned_plus_reserve_usd"]),
   f"money bar ends at {bar_end:.2f} = header {head_total:.2f} = totals.planned_plus_reserve_usd {T['planned_plus_reserve_usd']:.2f}")
FIX_DONE = sum(float(f["hours"]) for f in plan["pre_step4_fixes"] if f["status"].startswith("done"))
DONE_PHRASE = "already done before the runs"  # check 21, P5 (check 20: 'all done before the runs')
ok(FIX_DONE == 14.5 == T["hours_fixes"] and figs[4][0] == f"{T['hours']:g} h"
   and not any("being joined" in f["status"] for f in plan["pre_step4_fixes"])
   and all(f["status"].startswith("done") for f in plan["pre_step4_fixes"])
   and f"{T['hours_runs']:g} h of runs plus {T['hours_fixes']:g} h of fixes, {DONE_PHRASE}" in figs[4][1]
   and "all done" not in figs[4][1] and figs[4][1].count("already done") == 1
   and close(T["hours_runs"] + T["hours_fixes"], T["hours"]),
   f"hours figure {figs[4][0]} = {T['hours_runs']:g} h of runs + {T['hours_fixes']:g} h of fixes")
ok(f"{len(T['never_cut_ids'])} must run, {len(plan['draft_items'])} with a draft method" in figs[3][1],
   f"checks figure names {len(T['never_cut_ids'])} must-run and {len(plan['draft_items'])} draft (draft_items)")
legend = html.unescape(re.search(r'<div class="legend">(.*?)</div>', H).group(1))
for want in (f"planned runs (USD {T['planned_usd']:.2f}", f"allowances: retries, and {NEEDED_WORDS} (USD {allow:.2f})",
             f"checks that run only with your yes, counted as if you say yes (USD {yes_usd:.2f})",
             f"{RESERVE_WORDS} (USD {T['reserve_usd']:.0f})"):
    ok(want in legend, f"money legend has '{want[:60]}'")

# 2. runs chart and run headers: one planned figure per run, summing to the headline
vals = [money(v) for v in re.findall(r'<text class="val"[^>]*>([\d.]+)</text>', H)]
ok(len(vals) == len(runs), "one chart value per run")
ok(close(sum(vals), T["planned_usd"]), f"runs chart sum {sum(vals):.2f} = planned {T['planned_usd']:.2f}")
heads = [money(v) for v in re.findall(r'<span class="rmeta">USD ([\d.,]+) planned', H)]
ok(heads == vals, "each run header shows the same planned figure as the runs chart")
bar_t = re.findall(r'<rect class="bar(?: win)?"[^>]*><title>Run (\d+): ([^<]*): USD ([\d.,]+) planned; likely range of the whole run, retries included, optional checks not: USD ([\d.]+) to ([\d.]+)</title>', H)
ok(len(bar_t) == len(runs), "D10: every runs-chart hover says 'likely range of the whole run, retries included, optional checks not'")
ok([money(v) for _, _, v, _, _ in bar_t] == vals, "each runs-chart hover shows the same planned figure")
ok("Line: likely range of the whole run, retries included, optional checks not" in H, "D10: the chart heading says what the line is")
for where, rx in (("runs chart caption", r'<p class="cap2">(.*?)</p>'), ("runs intro", r'<h2 id="runs">[^<]*</h2>\s*<p>(.*?)</p>')):
    ok(NEEDED_WORDS in html.unescape(re.search(rx, H, re.S).group(1)), f"D8: the {where} uses '{NEEDED_WORDS}'")
rno = re.findall(r'<text class="rno"[^>]*>(\d+)</text>', H)
rn = [html.unescape(" ".join(re.findall(r"<tspan[^>]*>([^<]*)</tspan>", m))) for m in re.findall(r'<text class="rn"[^>]*>(.*?)</text>', H)]
ok(rno == [str(k) for k in range(1, len(runs) + 1)], "D12: runs chart rows numbered 1 to 11 in order")
ok("\u2026" not in H, "D12: no ellipsis anywhere (full run names)")
for r, v, (n, name, _, lo, hi), label in zip(runs, vals, bar_t, rn):
    exp = round(sum(I[i]["cost_usd"] for i in r["item_ids"] if not I[i]["optional"] and not I[i]["conditional"]), 2)
    ok(close(v, exp), f"{r['id']}: chart {v:.2f} = its non-optional, non-conditional checks {exp:.2f}")
    ok(int(n) == NUM[r["id"]] and html.unescape(name) == RN[r["id"]], f"{r['id']}: hover 'Run {NUM[r['id']]}: {RN[r['id']]}'")
    ok(label == RN[r["id"]], f"D12: run {NUM[r['id']]} row shows its full name '{RN[r['id']]}'")
    rlo, _, rhi = r["usd_range"].partition("-")
    ok(close(float(lo), float(rlo)) and close(float(hi), float(rhi or rlo)), f"{r['id']}: hover range = usd_range {r['usd_range']}")
    top = round(v + r["retry_allowance_usd"] + cost([i for i in r["item_ids"] if group(I[i]) in ("needed", "yes")]), 2)
    ok(top <= float(hi) + 0.005 and close(top, r["usd"]), f"D10: {r['id']} planned + retries + only-if-needed + yes = {top:.2f} <= range top {hi}")
for r in runs:
    if r["retry_allowance_usd"]:
        ok(f"+ USD {r['retry_allowance_usd']:.2f} for retries" in H, f"{r['id']}: retries shown on their own")

# 3. hover texts and labels use the run numbers and plain run names
titles = [html.unescape(t) for t in re.findall(r"<title>([^<]*)</title>", H)][1:]
for r in runs:
    ok(sum(1 for t in titles if t.startswith(f"Run {NUM[r['id']]}: {RN[r['id']]}:")) >= 1, f"{r['id']}: hover uses 'Run {NUM[r['id']]}: {RN[r['id']]}'")
for t in titles:
    ok("the owner's" not in t and not re.search(r"\((?:S-[A-Z]|R\d|never cut)", t), f"hover text plain: {t[:50]}")

# 4. coverage: six statuses, legend, chips, area bars; check 9 rows
WORD = {"tested": ("st-t", "Tested"), "tested (draft method)": ("st-d", "Tested, method still a draft"),
        "planned, cut first if money runs short": ("st-c", "Planned, cut first if money runs short"),
        "optional, only if money allows": ("st-o", "Optional, only if money allows"),
        "only with your yes": ("st-y", "Only with your yes"), "not tested in step 4": ("st-n", "Not in step 4")}
rows = cov["rows"]
ok({r["status"] for r in rows} <= set(WORD), "every coverage status is one of the six")
for st, (cls, word) in WORD.items():
    n = sum(1 for r in rows if r["status"] == st)
    if st == "only with your yes":
        chips = re.findall(r'<a class="chip st-y" href="#q-(\d+)" title="Question \d+: [^"]*">Only with your yes \(question (\d+)\)</a>', H)
        ok(len(chips) == n and all(a == b for a, b in chips), f"status '{word} (question N)' renders on all {n} rows")
    else:
        got = len(re.findall(rf'<span class="chip {cls}">{re.escape(html.escape(word, quote=True))}</span>', H))
        ok(got == n, f"status '{word}' renders on all {n} rows (found {got})")
    ok(f'<i class="{cls}"></i>{html.escape(word, quote=True)}' in H, f"legend has '{word}'")
yes_rows = [r for r in rows if r["status"] == "only with your yes"]
for r in yes_rows:
    n = QNUM[r["question"]]
    li = re.search(rf'<li id="q-{n}"><span class="qt">([^<]*)</span>', H)
    ok(li and html.unescape(li.group(1)) == QBY[r["question"]]["topic"],
       f"'{r['feature'][:40]}' -> question {n} is the '{li.group(1) if li else '?'}' question")
areas = list(dict.fromkeys(r["area"] for r in rows))
bars = re.findall(r'<a class="abar"[^>]*><span class="an">([^<]*)</span><span class="ab">(.*?)</span><span class="ac">(\d+) of (\d+)</span></a>', H)
ok(len(bars) == len(areas), "one bar per area")
for (name, segs_html, a, b), area in zip(bars, areas):
    rs = [r for r in rows if r["area"] == area]
    tested = sum(1 for r in rs if r["status"] in ("tested", "tested (draft method)"))
    ok(html.unescape(name) == area and int(a) == tested and int(b) == len(rs), f"area '{area}': {a} of {b} counts only tested rows")
    for st, (cls, word) in WORD.items():
        n = sum(1 for r in rs if r["status"] == st)
        ok((f'class="{cls}" style="flex:{n}"' in segs_html) == (n > 0), f"area '{area}': bar shows '{word}' ({n})")
cutrows = {r["feature"]: r for r in rows if r["status"] == "planned, cut first if money runs short"}
for feat in ("Stop an answer while it is being written", "The reviewer specialist reads and reports but writes no file",
             "A conflict on the same lines: rebuild and Redo", "Take this work out, and Open this version"):
    ok(feat in cutrows, f"D3: '{feat}' is 'Planned, cut first if money runs short'")
for r in cutrows.values():
    ok(r["items"] and all((I[x].get("cut_rank") and not I[x]["optional"]) or I[x].get("cut_part") for x in r["items"]),
       f"D3: cut-first row '{r['feature'][:40]}' links only checks with a cut rank or a cut part")
    ok(not r["how"].startswith("If money allows"), f"D11: cut-first row '{r['feature'][:40]}' does not start 'If money allows'")
sk = [r for r in rows if r["feature"] == "Switch a skill Off; the skills on the plan card survive a restart"]
ok(len(sk) == 1 and sk[0]["items"] == ["R5c-22"] and sk[0]["status"] == "tested (draft method)",
   "D4: 'Switch a skill Off; the skills on the plan card survive a restart' -> R5c-22, tested (draft method)")
ok(any(r["feature"] == "Appearance, dark mode and the keyboard shortcuts list" for r in rows)
   and "Appearance, dark mode and the keyboard shortcuts list" in html.unescape(H), "D11: 'the keyboard shortcuts list' row")

# 5. item tags in the runs section (items render in run order); run headers
for r in runs:
    block = re.search(rf'<details class="run" id="run-{r["id"]}">(.*?)</details>', H, re.S).group(1)
    summ = re.search(r"<summary>(.*?)</summary>", block, re.S).group(1)
    ok(summ.startswith(f'<span class="rname"><span class="rnum">Run {NUM[r["id"]]}:</span> {html.escape(RN[r["id"]], quote=True)}</span>'),
       f"D12: header 'Run {NUM[r['id']]}: {RN[r['id']]}'")
    m = {g: cost([i for i in r["item_ids"] if group(I[i]) == g]) for g in ("needed", "yes", "optional")}
    parts = []
    if r["retry_allowance_usd"]:
        parts.append(f"+ USD {r['retry_allowance_usd']:.2f} for retries")
    if m["needed"]:
        parts.append(f"+ USD {m['needed']:.2f} only if needed")
    if m["yes"]:
        parts.append(f"+ USD {m['yes']:.2f} only with your yes, counted as if you say yes")
    if m["optional"]:
        parts.append(f"+ USD {m['optional']:.2f} optional, not in the total")
    rx = re.search(r'<span class="rx">([^<]*)</span>', summ)
    ok((rx.group(1) if rx else "") == " · ".join(parts), f"{r['id']}: header figures per group '{' · '.join(parts)}'")
    lis = re.findall(r'<li class="it">(.*?)</li>', block, re.S)
    ok(len(lis) == len(r["item_ids"]), f"{r['id']}: every check listed")
    for iid, li in zip(r["item_ids"], lis):
        it = I[iid]
        tags = re.search(r'<div class="itg">(.*?)</div>', li, re.S).group(1)
        q = yes_q(it)
        if q:
            ok(f">only with your yes (question {QNUM[q]})</a>" in tags, f"{iid}: tag 'only with your yes (question {QNUM[q]})'")
        ok(("only if needed" in tags) == bool(it["conditional"] and not q), f"{iid}: 'only if needed' only for other conditions")
        if it["conditional"] and not q:
            ok('title="runs only if an earlier run did not already show the result">only if needed</span>' in tags, f"{iid}: D8 wording on 'only if needed'")
        ok(('<span class="tag">optional</span>' in tags) == bool(it["optional"]), f"{iid}: 'optional' tag matches")
        for qq in it.get("needs_question_for") or {}:
            ok(f"one step only with your yes (question {QNUM[qq]})" in tags, f"{iid}: one step needs question {QNUM[qq]}")
        ok(('>cut first if money runs short</a>' in tags) == bool(it.get("cut_rank") and not it["optional"]), f"{iid}: D3 cut tag matches its cut rank")
        ok(('>one step cut first if money runs short</a>' in tags) == bool(it.get("cut_part")), f"{iid}: D3 'one step cut first' matches its cut part")
        title = re.search(r'<span class="itt">([^<]*)</span>', li).group(1)
        ok(html.unescape(title) == lines[iid]["title"], f"{iid}: plain title")
        itm = re.search(r'<span class="itm">([^<]*)<span class="ref">ref ([^<]*)</span></span></div>', li)
        ok(itm and itm.group(2) == iid and li.count('class="ref"') == 1, f"{iid}: D12 small grey 'ref {iid}' at the end of its line")
        ok(itm.group(1).split(" · ")[0] == it["platform"].replace(",", " +"), f"{iid}: platform '{it['platform']}'")
ok(I["R5c-14"]["platform"] == "linux" and lines["R5c-14"]["platform"] == "linux", "D11: R5c-14 is linux in the plan and the owner line")
ok("(with your yes: skills read from the repository)" in html.unescape(H) and "(with your yes: your runbook kept on main)" in html.unescape(H),
   "D11: R1-04 and R1-15 How lines say which step needs the yes")

# 6. cut order section, linked from the Time question; savings from saves_usd (D3)
ok('<h2 id="short">If money or time runs short</h2>' in H, "section 'If money or time runs short' exists")
q10 = re.search(r'<li id="q-(\d+)"><span class="qt">Time</span>.*?</li>', H, re.S)
ok(q10 and '<a href="#short">If money or time runs short</a>' in q10.group(0), "the Time question's default links to it")
cl = re.search(r'<ol class="cut">(.*?)</ol>', H, re.S).group(1)
cli = re.findall(r'<li><span class="ct">([^<]*)</span>(?:<span class="cm">([^<]*)</span>)?</li>', cl)
ok(len(cli) == len(cut), f"{len(cut)} cut steps listed in rank order")
saved = 0.0
for e, (what, m) in zip(cut, cli):
    m = html.unescape(m)
    ok(html.unescape(what) == e["what"], f"rank {e['rank']}: words")
    c = cost(e["items"])
    opt = cost([x for x in e["items"] if I[x]["optional"]])
    s = e["saves_usd"] if e.get("saves_usd") is not None else round(c - opt, 2)
    saved += s
    show = e["saves_usd"] if e.get("saves_usd") is not None else c
    ok(m.startswith(f"saves about USD {show:.2f}"), f"rank {e['rank']}: saves about USD {show:.2f}")
    if e.get("saves_note"):
        ok(e["saves_note"] in m, f"rank {e['rank']}: shows its note")
ok(close(cut[3]["saves_usd"], 0.40) and close(cut[8]["saves_usd"], 0.65) and cut[8].get("part_of") == ["R1-11"],
   "D3: rank 4 saves USD 0.40; rank 9 saves USD 0.65 plus a small part of another check")
ok(f"Dropping all of them saves about USD {saved:.2f} of the USD {T['planned_plus_reserve_usd']:.2f} total" in H and close(saved, 4.90),
   f"cut list total uses saves_usd: USD {saved:.2f}")
ok({x: e["rank"] for e in cut for x in e["items"]} == {i["id"]: i["cut_rank"] for i in plan["items"] if i.get("cut_rank")},
   "cut list items = the plan's cut ranks")
ok({x: e["rank"] for e in cut for x in e.get("part_of") or []} == {i["id"]: i["cut_part"]["rank"] for i in plan["items"] if i.get("cut_part")},
   "cut list parts = the plan's cut parts")

# 7. never-cut section, money rule
ok("Checks that always run" not in H and '<h2 id="must">Checks that are never cut</h2>' in H, "section renamed 'Checks that are never cut'")
nc_needed = [x for x in T["never_cut_ids"] if I[x]["conditional"]]
ok(nc_needed == ["R5b-05"] and I["R5b-05"]["conditional"] == "only if R1 had no send-back"
   and "One of them runs only if the real project had no sent-back task; it is tagged 'only if needed', and USD 0.35 "
       "of that figure is for it." in html.unescape(H)
   and "One of them runs only if an earlier run did not already show the result" not in H
   and "Two of them run only if" not in H,
   f"never-cut sentence (check 24, T4; check 25, U4 page[3]: says what R5b-05 waits for): {len(nc_needed)} runs only "
   f"if needed ({', '.join(nc_needed)})")
box = html.unescape(re.search(r'<div class="box">(.*?)</div>', H, re.S).group(1))
ok(f"The USD {T['planned_plus_reserve_usd']:.2f} counts the checks that run only with your yes as if you say yes: USD {yes_usd:.2f} in all." in box
   and "each no takes that amount off" in box, "D5: money rule says the yes-checks count as if yes and each no takes its amount off")
ok(f"Optional checks need no yes and are outside the USD {T['planned_plus_reserve_usd']:.2f}: they add about USD {T['optional_usd']:.2f} if money allows." in box,
   "D5: money rule says the optional checks are outside the total")
ok({x for e in cut[:2] for x in e["items"]} == set(OPT_IDS) and "They are the first two steps under" in box,
   "the optional checks are the first two cut steps, and the money rule says so")
for q in {yes_q(I[i]) for i in YES_IDS}:
    c = cost([i for i in YES_IDS if yes_q(I[i]) == q])
    li = re.search(rf'<li id="q-{QNUM[q]}">.*?</li>', H, re.S).group(0)
    ok(f"USD {c:.2f}" in html.unescape(re.search(r'<p class="qw">([^<]*)</p>', li).group(1)), f"question {QNUM[q]} says its yes costs USD {c:.2f}")

# 8. questions (D1, D7, D9)
q9 = html.unescape(re.search(rf'<li id="q-{QNUM["Q9"]}">.*?</li>\s*(?=<li id="q-|</ol>)', H, re.S).group(0))
ok("<b>If you don't answer now:</b> I show you this list again before the Windows set-up starts and make only the changes you approve then." in q9,
   "D9: Q9 default 'If you don't answer now, I show you this list again ...'")
for want in ("Focus (Do Not Disturb) turned off, so notifications show", "using a standard Windows account, if you already have one",
             "Docker Desktop switched to Windows containers and back", "the uninstall and reinstall cycle of the test install",
             "the DevTools port on the test install"):
    ok(want in q9, f"D1/D9: Q9 lists '{want}'")
ok("Focus (Do Not Disturb) turned on" not in html.unescape(H), "D9: no 'Focus turned on'")
ok("switch Docker Desktop to Windows containers and back" in html.unescape(H), "D9: the Docker Desktop check's How has the Windows-containers step")
q11 = html.unescape(re.search(rf'<li id="q-{QNUM["Q11"]}">.*?</li>\s*(?=<li id="q-|</ol>)', H, re.S).group(0))
IF_NO = ("If no: the second case still runs, and I record whether the reviewer takes the skill as guidance only; it is "
         "not judged pass or fail.")
ok("<b>If you don't answer:</b> The second case is not run, and the app keeps treating such skills as guidance." in q11
   and "If yes: I record whether the reviewer sends the work back; it is not judged pass or fail, and the app is not changed in step 4." in q11
   and IF_NO in q11, "D7, E10: review-only question default, what a yes does and what a no does")
ok(plan["questions"][[q["id"] for q in plan["questions"]].index("Q11")]["default"].endswith(IF_NO), "E10: the plan's Q11 says what a no does")
ok("One yes covers both." in html.unescape(H), "D11: question 2 says one yes covers both")
ok(not re.search(r"<b>If you don't answer(?: now)?:</b> If you don", html.unescape(H)), "no doubled 'If you don't answer'")

# 9. run summaries (D6) and Route B (D11)
plain_r5c = html.unescape(re.search(r'<details class="run" id="run-R5c">.*?<p class="rplain">([^<]*)</p>', H, re.S).group(1))
ok("switching a skill off" in plain_r5c and "Find skills from Anthropic's skills (only with your yes)" in plain_r5c, "D6: run 9 summary gives the Find skills condition and switching off")
ok("paying through your Claude subscription and two people working together (you said yes to both)" in plain_r5c, "G3, G4: run 9 summary names the two checks you said yes to")
plain_r6 = html.unescape(re.search(r'<details class="run" id="run-R6">.*?<p class="rplain">([^<]*)</p>', H, re.S).group(1))
ok("Only with your yes: long paths and file names Windows cannot hold" in plain_r6, "D6: run 10 summary gives the yes condition")
ok("the two money stops and your Claude subscription (you said yes)" in plain_r6
   and "cannot hold (the set-up files question), and voice." in plain_r6,
   "H6: run 10 summary names your Claude subscription as a check you said yes to, not one that needs your yes")
rb = re.search(r'<div class="route ex">(.*?)</div>', H, re.S).group(1)
ok(re.fullmatch(r"<h3>Route B: [^<]*</h3><p><b>Why not:</b> [^<]*</p>", rb) is not None, "D11: Route B shows only its 'Why not' line")
ok("test kit counts the right tasks" in H and "The test kit that calibrates" in H, "D11: the fixes list says 'test kit'")

# 9b. check 10 (E1-E12)
TEXT_ALL = html.unescape(re.sub(r"<style>.*?</style>", "", H, flags=re.S))
def item_li(iid):
    m = re.search(r'<li class="it"><div class="ith">(?:(?!<li class="it">).)*?<span class="ref">ref ' + re.escape(iid)
                  + r'</span>.*?</li>', H, re.S)
    ok(m is not None, f"{iid} has a line on the page")
    return html.unescape(m.group(0))


def how_pass(iid):
    li = item_li(iid)
    return (re.search(r"<p><b>How:</b> (.*?)</p>", li, re.S).group(1),
            re.search(r"<p><b>Passes when:</b> (.*?)</p>", li, re.S).group(1), li)


QP = {q["id"]: q for q in plan["questions"]}
RUNP = {r["id"]: r for r in plan["runs"]}
# E1: a folder project with one skill at the start; the step-5 run in the method; six paid runs at USD 0.15
h, p_, _ = how_pass("R5c-22")
ok(h == lines["R5c-22"]["how"] and "small folder project with one skill" in h and "add a second skill" in h,
   "E1: R5c-22's How starts with one skill and adds the second")
ok(p_ == lines["R5c-22"]["pass"] and p_.startswith("After Off, new runs leave that skill out, even mid-session."),
   "E1: R5c-22's pass line is the lead's")
m522 = I["R5c-22"]["method"]
ok("with one skill in the folder's own .claude/skills at the start" in m522 and "only at step 13" in m522
   and "UPDATE-LOG.md:3243-3246" in m522 and "(step 5's paid run)" in m522, "E1: R5c-22's method: one skill, step 5's run, notes-style at step 13")
ok(I["R5c-22"]["cost_basis"].startswith("USD 0.15 (0.1-0.3): six to eight short paid runs") and "one coder run (step 5)" in I["R5c-22"]["cost_basis"]
   and (I["R5c-22"]["cost_usd"], I["R5c-22"]["cost_range"]) == (0.15, "0.1-0.3"),
   "E1, F3, G6: R5c-22's cost basis counts six to eight paid runs, step 5's among them; USD 0.15 (0.1-0.3)")
# E2, E3 (with G1): the steps not tried on fr-4c are listed in R2-05
m205 = I["R2-05"]["method"]
ok("R4-01 steps 1-8 and 10-12" in m205 and "R5c-07;" in m205, "E2/E3, G1: R2-05's not-tried list names R4-01 steps 1-8 and 10-12 and all of R5c-07")
ok("steps 1-12 run in the Book swap shelf project" in I["R4-01"]["method"] and "project A" not in I["R4-01"]["method"],
   "E2: R4-01 names the project steps 1-12 use")
ok("profile /home/frp/fr-4 only. All four steps need 'Book swap shelf'" in I["R5c-07"]["method"], "E3, G1: R5c-07 runs on fr-4 only, all four steps")
# E4: the Windows run's USD 10 limit
win_stop = RUNP["R6"]["stop_at_usd"]
ok(close(win_stop, 10.0) and f"The Windows run stops at USD {win_stop:g}. If a check you said yes to would go over that, I pause and ask you first; optional checks are simply left out." in box,
   "E4: the money rule says the Windows run stops at USD 10 and a yes-check over it pauses to ask")
ok("A check that needs your yes (R6-W05, R6-W14, R6-W21) or that you said yes to (R6-W17) is never dropped silently" in RUNP["R6"]["stops"][1]
   and "Optional Windows checks (R6-W11) start only while" in RUNP["R6"]["stops"][1] and "drop R6-22 first" not in RUNP["R6"]["stops"][1],
   "E4: the Windows run's stop rule is the lead's")
q4 = html.unescape(re.search(rf'<li id="q-{QNUM["Q4"]}">.*?</li>', H, re.S).group(0))
ok("the subscription check on Windows is in the cut list (step 7 under 'If money or time runs short')" in q4
   and "cut order rank 7" in QP["Q4"]["why"], "E4: question 4 says its check is step 7 of the cut list (page and plan)")
ok(any("R6-W17" in e["items"] and e["rank"] == 7 for e in cut), "E4: the subscription check is cut step 7")
# E5
h, _, _ = how_pass("R6-W14")
ok("after the Windows copy checks" in h and ", last," not in h and "Last on Windows" not in I["R6-W14"]["method"]
   and "After the Windows copy checks" in I["R6-W14"]["method"], "E5: R6-W14 runs after the Windows copy checks")
# E6
_, _, li = how_pass("R7-03")
ok(I["R7-03"]["platform"] == "linux, windows" and lines["R7-03"]["platform"] == "linux, windows" and "linux + windows" in li,
   "E6: R7-03 runs on Linux and Windows (plan, line, page)")
ok(any(x["item"] == "R7-03" and (x["A"], x["C"], x["B"]) == ("yes", "yes, with the launcher", "excluded (hard rules)")
       for x in plan["windows"]["items_by_option"]),
   "E6: the Windows table has R7-03's row (check 26, V5 page[4]: route C 'yes, with the launcher')")
# E7
for want in ("your PC repeats it unless money runs short", "your PC confirms a real raise unless money runs short"):
    ok(want in TEXT_ALL, f"E7: coverage says '{want}'")
for r in cov["rows"]:
    if r["status"] != "optional, only if money allows":
        ok("if money allows" not in r["how"].lower(), f"E7: '{r['feature'][:40]}' does not say 'if money allows'")
# E8
ok("the row covers the cut part (cut_part) of its only linked item" in cov["status_rule"]["planned, cut first if money runs short"],
   "E8: status rule (c) says the row covers the cut part")
# E9: one name each
plain_r0 = html.unescape(re.search(r'<details class="run" id="run-R0">.*?<p class="rplain">([^<]*)</p>', H, re.S).group(1))
ok("the free stand-in model" in plain_r0 and "pretend" not in TEXT_ALL.lower(), "E9: run 1's summary says 'the free stand-in model'")
BENCH = {"R5a": "a test copy of the app with sample history", "R5b": "a test copy of the app with a stand-in for github"}
for rid, bench in BENCH.items():
    nm = html.unescape(re.search(rf'<details class="run" id="run-{rid}"><summary><span class="rname"><span class="rnum">Run \d+:</span> ([^<]*)</span>', H).group(1))
    ok(nm == RN[rid] and nm.lower() == bench and bench in RUNP[rid]["name"].lower(), f"E9: run {NUM[rid]}'s name is '{nm}'")
    for iid in RUNP[rid]["item_ids"]:
        ok(bench in how_pass(iid)[0].lower(), f"E9: {iid}'s check line names {bench}")
for bad in ("test home", "sample-history test copy", "folder tricks", "on the bench", "pretend model"):
    ok(bad not in TEXT_ALL.lower(), f"E9: no '{bad}'")
RECORDS = ("Every figure comes from the spending records (the app's own and those of the test kit and the test copies of "
           "the app), never from an estimate.")
ok("test bench" not in TEXT_ALL.lower() and RECORDS in box and RECORDS in plan["overview"]["money"],
   "E9, F4: no 'test bench' anywhere; the money rule (page and plan) reads the lead's spending-records sentence")
ok("writing via Windows' other names for git's folder fails" in how_pass("R6-W09")[1], "E9: run 10 names the folder tricks")
# E11
ok("the sandbox lab and the targeted checks · about" in TEXT_ALL, "E11: the fixes list adds 'and the targeted checks'")
with open(os.path.join(P, "gen_page.py")) as fh:
    gsrc = fh.read()
ok("SUB_ONCE" not in gsrc and "harness" not in gsrc, "E11: the page generator no longer rewrites the 'test kit' phrases")
ok("harness" not in json.dumps(load("owner/plain-fixes.json")).lower(), "E11: the fixes file says 'test kit' itself")
# E12
ok(RN["R0"] == RUNP["R0"]["name"] == "Readiness (about one cent of model money)"
   and '<span class="rnum">Run 1:</span> Readiness (about one cent of model money)</span>' in H
   and "no model money)" not in TEXT_ALL, "E12: run 1 is 'Readiness (about one cent of model money)'")

# 9c. check 12's G1 (the stop-and-ask, totals.fallback_if_asked) and check 11's F1, F3, F4
ID_RX = re.compile(r"\bR\d[a-c]?-W?\d+[a-z]?\b")
ORDER = [r["id"] for r in runs]
FB = T.get("fallback_if_asked")
ok(isinstance(FB, dict) and set(FB) == {"trigger", "profile", "moves_only_with_owner_yes", "setup", "runs_there",
                                         "runs_anyway", "not_tried", "if_yes", "if_no"}
   and list(FB).index("if_yes") == list(FB).index("if_no") - 1,
   "G1, H4, H5, I4, K2: totals.fallback_if_asked has trigger, profile, moves_only_with_owner_yes, setup, runs_there, runs_anyway, not_tried, if_yes, if_no")
ok("fallback_fr4b" not in T, "G1: totals.fallback_fr4b is gone")
ok(isinstance(FB["trigger"], list) and [ID_RX.findall(x) for x in FB["trigger"]] == [["R2-05", "R2-04"], ["R0-08"]]
   and "only if R2-04's second Start, past the project's 80% line, still runs a task" in FB["trigger"][0]  # check 20, O2
   and not re.search(r"R0-0[46]", FB["trigger"][0])
   and "route (ii)" in FB["trigger"][0] and "route (i)" in FB["trigger"][1] and "80% line" in FB["trigger"][1],
   "G1: two triggers, R2-05 (route (ii)) and R0-08 before fr-4's 80% line (route (i))")
ok(FB["profile"] == "/home/frp/fr-4c" and FB["moves_only_with_owner_yes"] is True,
   "G1: the contingency profile is /home/frp/fr-4c and nothing moves without the owner's yes")
for e in FB["runs_there"] + FB["runs_anyway"] + FB["not_tried"] + FB["if_no"]["not_tried"]:
    ok({"item", "part", "plain"} <= set(e) <= {"item", "part", "plain", "only_with", "route"} and e["item"] in I and e["item"] in lines
       and e["part"] and e["plain"] and "(in part)" not in e["plain"], f"G1: stop-and-ask entry {e['item']} is whole")
NT = {e["item"]: e for e in FB["not_tried"]}
ok(len(NT) == len(FB["not_tried"]) and {e["item"] for e in FB["runs_there"]} - {"R2-06"} <= set(NT),
   "G1, H5: one not-tried entry per item; every later item that still runs in part also has a not-tried part (R2-06 "
   "runs there whole, only with your yes)")
WANT_NT = {"R4-01": "steps 1-8 and 10-12", "R4-02": "Q2-yes route", "R4-03": "all", "R4-05": "all", "R5c-07": "all",
           "R5c-18": "rebase conflict card", "R6-22": "all"}  # J1, K1: R5c-19 and R5c-16 run on fr-4 either way
p21 = NT.get("R5c-21", {}).get("part", "")
ok({x: e["part"] for x, e in NT.items() if x != "R5c-21"} == WANT_NT and "row 41" in p21 and "row 42 items 1-7" in p21
   and "'Quit waiting for a skills read' row" in p21, "G1: all of R5c-07 and R5c-21's 'Quit waiting for a skills read' row are not tried")
ok({x for x, e in NT.items() if e.get("only_with")} == {"R4-02", "R5c-18"}
   and all(NT[x]["only_with"] == "Q2" for x in ("R4-02", "R5c-18")), "G1: only R4-02's and R5c-18's parts exist only with a yes to question 2")
ok(NT["R4-01"]["plain"] == "all its real-model steps; only a Settings check would still run", "G1: R4-01's plain part is the lead's")


def fb_render(e):
    if e["part"] == "all":
        base = e["item"]
    elif e["part"].startswith(("step", "row")):
        base = f"{e['item']} {e['part']}"
    else:
        base = f"{e['item']}'s {e['part']}"
    return f"{base} ({e['route']})" if e.get("route") else base  # check 14, I2


m205 = I["R2-05"]["method"]
ok("recorded as not tried there, not passed: " + "; ".join(fb_render(e) for e in FB["not_tried"]) + " (" in m205,
   "G1: R2-05's not-tried list is exactly totals.fallback_if_asked.not_tried")
ok("Still run there: " + "; ".join(fb_render(e) for e in FB["runs_there"]) + "; every other item" in m205,
   "G1: R2-05's still-run list is exactly totals.fallback_if_asked.runs_there")
for want in ("no run moves to another profile on its own", "record a finding, pause, and ask the owner", "Only with his yes",
             "'Work together' is not used on fr-4c", "with the same id and name", "create-project.ts:71-75",
             "every later check there would then depend on joining another install's project with the same GitHub account",
             "which R6-W15 checks on its own, on Windows",
             "a fault in joining would then show up as failures in checks that are about something else",
             "api-types.ts:2181-2218", "repository-use.ts:682-712", ":721-735", "repository-words.ts:304-311", "R6-W15 rules out"):
    ok(want in m205, f"G1, H1: R2-05 says '{want[:50]}'")
ok("no check covers that set-up" not in m205, "H1: R2-05's old 'Work together' reason is gone")
ok("Then R2-05 and R2-06 run on the fresh profile /home/frp/fr-4b, in an app-made project 'swap-money'" in m205 and "fr-4b" not in m205.split("Verification 20 Dec")[1],
   "G1: route (i)'s fr-4b 'swap-money' use stays; the fallback no longer uses fr-4b")
m008 = I["R0-08"]["method"]
ok("no run moves to another profile on its own" in m008 and "ask the owner" in m008 and "totals.fallback_if_asked" in m008,
   "G1: R0-08 stops and asks under route (i)")
ok("ask the owner" in RUNP["R2"]["stops"][2] and "totals.fallback_if_asked" in RUNP["R2"]["stops"][2]
   and "no run moves to another profile on its own" in RUNP["R2"]["stops"][2], "G1: run R2's stop asks the owner")
ok("raise first, within the money the owner named (R0-08); if that cannot be confirmed, stop and ask the owner" in T["risks"][0]
   and "fr-4b" not in T["risks"][0], "G1: risks[0] says raise first, else stop and ask")
ok("R2-05's fallback" not in json.dumps({k: v for k, v in plan.items() if k not in ("verification", "changes_after_review")}),
   "G1: no live text says \"R2-05's fallback\"")
for e in FB["not_tried"]:
    it = I[e["item"]]
    body = it["method"] + " " + it["bar"]
    ok("not tried" in body and "fr-4c" in body and ("recorded as not tried" in body if e["part"] == "all" else e["part"] in body)
       and ORDER.index(it["run"]) >= ORDER.index("R3b"), f"G1: {e['item']}'s own text records '{e['part'][:40]}' as not tried on fr-4c")
for e in FB["runs_there"]:
    ok(e["part"] in I[e["item"]]["method"] + " " + I[e["item"]]["bar"], f"G1: {e['item']}'s own text names '{e['part'][:40]}'")
ok("'Book swap shelf'" in I["R4-05"]["method"] and "project A = 'Book swap shelf'" in I["R6-22"]["method"],
   "G1: R4-05 names its project and R6-22 names project A")
ok("'not tried (fallback)'" in I["R5c-21"]["bar"] and "'Quit waiting for a skills read' row" in I["R5c-21"]["bar"]
   and "'Quit waiting for a skills read' row" in I["R5c-21"]["method"], "G1: R5c-21 allows 'not tried (fallback)' for its Quit-waiting row")
ok("All four steps need 'Book swap shelf'" in I["R5c-07"]["method"] and "U-112 step 1" in I["R5c-07"]["method"]
   and "UPDATE-LOG.md:1486" in I["R5c-07"]["method"], "G1: R5c-07 says all four steps need Book swap shelf (U-112 step 1)")


# the page: one line in run 4's section and one under 'Checks that are never cut', computed from the data
def fb_title(iid):
    return re.sub(r"\s*\((?:optional|only with your yes)\)$", "", lines[iid]["title"])


def fb_and(xs):
    return xs[0] if len(xs) == 1 else ", ".join(xs[:-1]) + " and " + xs[-1]


shown = [e for e in FB["not_tried"] if not e.get("only_with")]
anyway = [f'"{fb_title(e["item"])}"' for e in FB["runs_anyway"]]
routed = [e for e in FB["runs_there"] if e.get("route")]
ok(len(routed) == 1 and routed[0]["item"] == "R2-06" and routed[0]["route"].startswith("route (ii) only"),
   "I2: R2-06 is the one stop-and-ask entry with a route, route (ii) only")
NO = FB["if_no"]
nc_held = [x for x in T["never_cut_ids"] if x in NO["waits"]]
# check 15, J1: the 'no' sentence, computed here from the lists (the checks that wait with no model call of their own,
# and the checks that run either way, by their titles); it must equal if_no.plain
wait0 = [f'"{fb_title(x)}"' for x in NO["waits"] if not I[x]["cost_usd"]]
WANT_NO = ("If you say no, the checks that use the real model on the test profile wait until its cap can be raised there "
           "(after a fix, if needed)"
           + (f", and so {'does' if len(wait0) == 1 else 'do'} {fb_and(wait0)}, which {'rests' if len(wait0) == 1 else 'rest'} "
              "on their steps" if wait0 else "")
           + "; if that never happens before the hand-over, the report lists them as not tried. Re-checks of fixes with the "
           "real model on the test profile wait too, and a fix that cannot be re-checked before the hand-over is reported "
           "as not re-checked. Either way, these run: the two test copies of the app, the Windows run, the subscription "
           f"check, the check{'s' if len(anyway) > 1 else ''} {fb_and(anyway)}, and the final judging and records.")
ok(NO["plain"] == WANT_NO, "J1, J11: if_no.plain is the 'no' sentence computed from the lists")
# check 16, K7: the parts that exist only with a yes to a question, in brackets after the list
q_parts = {}
for e in FB["not_tried"]:
    if e.get("only_with"):
        q_parts.setdefault(e["only_with"], []).append(e["plain"])
Q_PAREN = (" (" + "; ".join(f"with a yes to question {QNUM[q]}, also {fb_and(ps)}" for q, ps in q_parts.items()) + ")"
           if q_parts else "")
ok(Q_PAREN == (f' (with a yes to question 2, also the steps of "{fb_title("R4-02")}" that run in your test repository '
               f'and the conflict card of "{fb_title("R5c-18")}")')
   and QNUM["Q2"] == 2, "K7, L6c: the line names, in brackets, the parts that exist only with a yes to question 2, by "
   "their checks' titles")
YESP = FB["if_yes"]["plain"]  # check 16, K2
# check 17, L3: a yes leaves these checks waiting for the test profile's raise (as a no does); L5: the two money checks,
# the expected case (their own fresh profile, no question) first
WANT_FBL = ("If the test profile's monthly cap cannot be raised on this computer when the runs need it, I stop and ask you "
            "before going on. Going on with the spare test profile (an empty one kept for this case) would leave these "
            "checks, if not yet run, waiting for "
            "the test profile's raise, which is tried again after each fix: "
            + fb_and([f'"{fb_title(e["item"])}"' + ("" if e["part"] == "all" else f' ({e["plain"]})') for e in shown])
            + Q_PAREN + ". Any still not run at the hand-over are reported as not tried." + " " + YESP
            + f' Two money checks, "{fb_title("R2-05")}" and "{fb_title(routed[0]["item"])}", work differently. If these two '
            "money checks run on the money-check profile, an empty one of their own (the expected way), and its raise "
            "fails, the 60-second check is "
            "recorded as not tried, without a question; "
            + f'"{fb_title("R2-05")}" then fails, and that is reported as a finding. '  # check 23, S8 page[6]
            + "Only if the earlier 80% check shows a task still starting past "
            "the line: they run on the test profile itself; then, if the raise at the end of the first fails, the second "
            "runs last on the spare test profile if you say go on, and is not tried if you say no."  # check 20, O2
            + " " + WANT_NO)
NUMW = {1: "one", 2: "two", 3: "three", 4: "four", 5: "five", 6: "six", 7: "seven", 8: "eight", 9: "nine"}
nc_part = [e for e in shown if e["item"] in T["never_cut_ids"]]
NC_Q = [e for e in FB["not_tried"] if e.get("only_with") and e["item"] in T["never_cut_ids"]]
ok([(e["item"], e["only_with"]) for e in NC_Q] == [("R4-02", "Q2")], "M10c: one never-cut part exists only with a yes to question 2")
NC_QTXT = "".join(f' ({NUMW[len(nc_part) + 1]} with a yes to question {QNUM[e["only_with"]]}: also {e["plain"]})' for e in NC_Q)
ok(NC_QTXT == (f' (two with a yes to question 2: also the steps of "{fb_title("R4-02")}" that run in your test '
               'repository)'), "M10c: the never-cut line's bracket as the lead worded it")
ok([e["item"] for e in nc_part] == ["R4-01"] and [e["plain"] for e in FB["runs_there"] if e["item"] == "R4-01"]
   == ["a Settings check that the sandbox reads Ready"], "J3: R4-01 is the one never-cut check a yes leaves waiting, apart from its Settings step")
WANT_NCL = WANT_FBL + (f" A no can hold back up to {NUMW.get(len(nc_held), str(len(nc_held)))} of the never-cut checks below "
                       "until that cap can be raised; the rest run before the stop or either way."
                       f' Going on with the spare test profile would leave one of them, "{fb_title("R4-01")}", if not yet '
                       "run, waiting for the test profile's raise, apart from its Settings step" + NC_QTXT + ".")
# check 16, K5; check 17, L3; check 18, M10c (the never-cut parts that exist only with a yes, computed from only_with)
ok("still run either way" not in WANT_FBL and "still runs either way" not in WANT_FBL,
   "J1: the separate 'still runs either way' sentence is folded into the 'no' sentence")
fb_trig_run = I["R2-05"]["run"]
run_block = re.search(rf'<details class="run" id="run-{fb_trig_run}">(.*?)</details>', H, re.S).group(1)
fbl = re.findall(r'<p class="fbl">([^<]*)</p>', run_block)
ok(len(fbl) == 1 and H.count('<p class="fbl">') == 2, f"G1: one stop-and-ask line in run {NUM[fb_trig_run]}'s section and one more on the page")
ok(html.unescape(fbl[0]) == WANT_FBL, f"G1: run {NUM[fb_trig_run]}'s line equals the line computed from totals.fallback_if_asked")
must = re.search(r'<h2 id="must">Checks that are never cut</h2>(.*?)<ol class="its">', H, re.S).group(1)
ncl = re.findall(r'<p class="fbl">([^<]*)</p>', must)
ok(len(ncl) == 1 and html.unescape(ncl[0]) == WANT_NCL,
   "G1, I4: one line under 'Checks that are never cut', before the list: run 4's line plus how many never-cut checks a no can hold back")
ok("all its real-model steps; only a Settings check would still run" in WANT_FBL, "G1: the line gives R4-01's plain part")
FBL_LIST = WANT_FBL.split(Q_PAREN)[0]  # check 17, L6c: the brackets name the question-2 parts by their checks' titles
for e in FB["not_tried"]:
    ok((f'"{fb_title(e["item"])}"' in FBL_LIST) == (not e.get("only_with"))
       and (not e.get("only_with") or f'"{fb_title(e["item"])}"' in Q_PAREN),
       f"G1, L6c: the line lists {e['item']} only if its part exists without a yes to question 2, else names it in the brackets")
ok(not ID_RX.search(WANT_FBL) and "fr-4" not in WANT_FBL, "G1: the line has no internal code or profile name")
ok("(in part)" not in TEXT_ALL and "fr-4b" not in H and "fr-4c" not in TEXT_ALL, "G1: no '(in part)', 'fr-4b' or 'fr-4c' on the page")
with open(os.path.join(P, "check23", "backup", "owner", "coverage.json")) as fh:  # check 23: fix22's output
    cov_before = {r["feature"]: r for r in json.load(fh)["rows"]}
cov_after = {r["feature"]: r for r in rows}
WT = "Work together with another person, each with their own GitHub account"
BLOCK = "'What is blocking this project?' names the chain and can lift a wait"
ROW80_OLD = "At 80% of a cap or budget, new tasks wait (or the app's words say truly what happens)"
ROW80_NEW = "At 80% of a cap or budget, no new task starts and the app says so"
ROW516 = "One repository is one project; 'open it' switches to the existing project"
SUB_ROW = "Pay through your Claude subscription"
SETUP_ROW = "Setup assistant: your name, your agent's name and your time zone"
FIELDS = ("area", "status", "items", "must_run", "platforms", "how", "why_not")
changed_rows = {f: [k for k in FIELDS if cov_before[f].get(k) != cov_after[f].get(k)]
                for f in cov_after if f in cov_before}
changed_rows = {f: ks for f, ks in changed_rows.items() if ks}
FOLDER_ROW = "Make a project from a folder on this computer"
INSTALL_ROW = "Install the Linux package (.deb) and start the app for the first time"
APPIMAGE_ROW = "Start the Linux AppImage instead of the package"
UPDATE_ROW = "Check for updates; installing over an older version keeps your projects"
SANDBOX_ROW = "Download the sandbox; Settings, Sandbox (Docker) shows each state"
NOKEY_ROW = "Set up later: open the app without a Claude API key"
# check 23, S4 and S8 (page[3], page[9]): only the install, AppImage, no-key and sandbox rows' how change (check 22's
# update row stays on R6-W13); check 18's to 22's rows hold
ok(set(cov_before) == set(cov_after) and len(cov_before) == len(cov_after) == 171
   and changed_rows == {INSTALL_ROW: ["how"], APPIMAGE_ROW: ["how"], NOKEY_ROW: ["how"], SANDBOX_ROW: ["how"],
                        SUB_ROW: ["how"]}  # check 27: W4 plan[3] changes the subscription row's how
   and cov_after[INSTALL_ROW]["how"].startswith("Done: the installed Linux build was proven")
   and len(cov_after[INSTALL_ROW]["how"].split()) <= 30
   and cov_after[FOLDER_ROW]["how"].startswith("Fixed before the runs: ")
   and cov_after[ROW80_NEW]["how"].startswith("Fixed before the runs: ")
   and "the subscription test profile" in cov_after[SUB_ROW]["how"] and "fresh" not in cov_after[SUB_ROW]["how"]
   and "on the test profile" in cov_after[SETUP_ROW]["how"] and "fresh" not in cov_after[SETUP_ROW]["how"]
   and cov_after[ROW80_NEW]["items"] == ["R0-16", "R2-04", "R6-W16b"]
   and (cov_after[ROW80_NEW]["status"], cov_after[ROW80_NEW]["area"], cov_after[ROW80_NEW]["platforms"])
   == ("tested", "Money and limits", "Linux and Windows")
   and cov_after[ROW80_NEW]["how"].endswith("the month's words show only on your PC, and not at all if money runs short.")
   and "'Open it' button" in cov_after[ROW516]["how"] and ROW80_OLD not in cov_after
   and cov_after[BLOCK]["status"] == "tested (draft method)" and cov_after[BLOCK]["items"] == ["R5c-11"]
   and cov_after[WT]["status"] == "planned, cut first if money runs short" and cov_after[WT]["items"] == ["R6-22"],
   "N8, M10f, L4, L2, Q5-Q7, S4, S8: only the install, AppImage, no-key and sandbox rows changed in check 23; the folder and 80% rows "
   "keep 'Fixed before the runs'; the 80% row keeps R6-W16b and its Windows words; no row added or gone; no status "
   "change")
# the project named exactly 'Book swap shelf' never runs on fr-4c: an item from R3b on that names it is listed as not
# tried for the part that needs it, or names it only as the project that already holds the repository
HOLDS_ONLY = ("R3b-04", "R3b-05", "R3b-06", "R4-04")
for it in plan["items"]:
    if ORDER.index(it["run"]) < ORDER.index("R3b") or "Book swap shelf" not in it["method"] + it["bar"]:
        continue
    if it["id"] in HOLDS_ONLY:
        ok("already holds forerunner-sandbox" in it["method"] or "held by R1's 'Book swap shelf'" in it["method"],
           f"Book swap shelf: {it['id']} names it only as the project that holds the repository")
    elif it["id"] in ("R5c-11", "R5c-17"):
        ok("On fr-4 it runs in the small local-folder project 'shelf-q'" in it["method"] and "'shelf-c'" in it["method"]
           and "totals.fallback_if_asked.setup" in it["method"] and it["id"] in FB["setup"],
           f"H4, I1: {it['id']} runs in 'shelf-q' on fr-4 and in the local-folder project 'shelf-c' on fr-4c")
    elif it["id"] in [e["item"] for e in FB["runs_anyway"]]:
        ok(it["id"] not in NT and "runs on fr-4 whatever the owner answers" in it["method"],
           f"J1: {it['id']} needs Book swap shelf, makes no model call and runs on fr-4 whatever the owner answers")
    elif it["run"] in ("R3b", "R4", "R5c"):
        ok(it["id"] in NT, f"Book swap shelf never on fr-4c: {it['id']} is in the stop-and-ask's not-tried list")
# F1: 'You press Merge' from R4-01 step 1 until R4-05 ends; the lab's pull requests stay open; question 2 says what stays
m401 = I["R4-01"]["method"]
SET = "Before step 1, in Book swap shelf's project settings set 'Who merges accepted work' to 'You press Merge'"
ok(SET in m401 and "SettingsFields.tsx:128-131" in m401 and m401.index(SET) < m401.index("On profile /home/frp/fr-4, steps 1-12 run"),
   "F1: R4-01's method sets 'You press Merge' before step 1")
ok("must stay 'You press Merge' until R4-05 ends" in m401 and "for the rest of step 4" not in m401, "G6: R4-01 keeps 'You press Merge' until R4-05 ends")
ok("'You press Merge' before R4-01 step 1" in RUNP["R4"]["setup"], "F1: run R4's setup says it too")
m403 = I["R4-03"]["method"]
ok("still reads 'You press Merge'" in m403 and "set before R4-01 step 1" in m403 and "is not read as a commit on main" in m403,
   "F1: R4-03 checks the setting still reads 'You press Merge' and keeps its reason")
ok("set back to 'You press Merge' before R4-01 step 1" in I["R1-15"]["method"], "F1: R1-15 says automatic merging ends before R4-01")
for x in ("R4-02", "R4-05", "R5c-07", "R5c-18", "R6-22"):
    ok("'You press Merge'" in I[x]["method"], f"F1: {x} runs with 'You press Merge'")
ok("Turn 'Merge automatically after review' off" not in I["R5c-18"]["method"], "F1: R5c-18 no longer turns automatic merging off")
for x in ORDER[ORDER.index("R4"):]:
    for iid in RUNP[x]["item_ids"]:
        if iid != "R4-01":
            ok("Merge automatically after review' on" not in I[iid]["method"] or "had turned" in I[iid]["method"],
               f"F1: {iid} does not switch automatic merging on")
m703 = I["R7-03"]["method"]
ok("Leave the sandbox lab's task pull requests (R4-01, R4-02's Q2-yes route, R4-03, R4-05)" in m703
   and "its one status issue (R6-20)" in m703 and "the sandbox lab's pull requests open and unmerged" in I["R7-03"]["bar"],
   "F1: R7-03's undo list leaves the lab's pull requests open and the Windows status issue")
q2 = html.unescape(re.search(rf'<li id="q-{QNUM["Q2"]}">.*?</li>\s*(?=<li id="q-|</ol>)', H, re.S).group(0))
for want in ("Whatever you answer, the app's own work stays on forerunner-sandbox: the real-project run and the money stops merge",
             "one targeted check merges one small change and leaves one open", "the sandbox lab's pull requests are left open",
             "the two-people check merges both people's tasks", "the Windows run opens pull requests, left open,",
             "and one status issue.", "Nothing a fault writes there is undone without your yes."):
    ok(want in q2 and want in QBY["Q2"]["default"], f"F1, G3, G6: question 2 (page and owner file) says '{want[:50]}'")
ok("sandbox lab's task pull requests" in QP["Q2"]["question"] and "R6-20 makes one status issue" in QP["Q2"]["question"]
   and "R6-22's two people (both on Linux; Q3 was answered yes) merge their tasks" in QP["Q2"]["question"],
   "F1, G3: the plan's Q2 lists what the app's own work leaves")
# F3 (with G6's count): R5c-22 step 15 is judgeable whatever task runs first; the cost count and range agree
n522 = I["R5c-22"]
ok("once the first task the card gave notes-style has started, press 'Stop after this task'" in n522["method"]
   and "every task that started before it" in n522["method"] and "is let finish" in n522["method"]
   and "whichever task runs first" in n522["bar"] and "every task that started before it ran to its end" in n522["bar"],
   "F3, G6: R5c-22 step 15 lets every task that started before it finish")
listed = re.findall(r"\b(one to three|one or two|one|two) (?:coder runs?|plans?|task runs?|added writer task)\b", n522["cost_basis"])
CB = {"one": (1, 1), "two": (2, 2), "one or two": (1, 2), "one to three": (1, 3)}
mm = re.search(r"7 x ([\d.]+) = ([\d.]+); 6 x ([\d.]+) = ([\d.]+) to 8 x ([\d.]+) = ([\d.]+)\)", n522["cost_basis"])
ok((sum(CB[w][0] for w in listed), sum(CB[w][1] for w in listed)) == (6, 8) and mm
   and close(round(7 * float(mm.group(1)), 2), float(mm.group(2))) and close(float(mm.group(2)), n522["cost_usd"])
   and close(round(6 * float(mm.group(3)), 2), float(mm.group(4))) and close(round(8 * float(mm.group(5)), 2), float(mm.group(6)))
   and "%g-%g" % (float(mm.group(4)), float(mm.group(6))) == n522["cost_range"] == "0.1-0.3",
   "F3, G6: R5c-22's six to eight runs give USD 0.15 (0.1-0.3)")
# F4: one owner word per thing
owner_text = json.dumps([lines, cov, pq, pr, load("owner/plain-fixes.json"), cut], ensure_ascii=False)
for bad in ("test bench", "ledger", "anthropic key", "claude key", "own safe", "planner calibration", "the re-checks and",
            "ops and deploy", "operations", "spending log", "fr-4b", "fr-4c", "(in part)", "forerunner-sandbox token",
            "test github token"):
    ok(bad not in TEXT_ALL.lower() and bad not in owner_text.lower(), f"F4, G1, G6: no '{bad}' on the page or in the owner files")
ok(not re.search(r"\bto the cent\b", TEXT_ALL + owner_text), "G6: always 'to the centime'")
ok(TEXT_ALL.count("Credential Manager") == TEXT_ALL.count("Windows Credential Manager") > 0,
   "F4: always 'Windows Credential Manager'")
ok("Claude API key" in TEXT_ALL and "the calibration inside the app" in TEXT_ALL, "F4: 'Claude API key' and 'the calibration inside the app'")
cal = html.unescape(pr["calendar"]) if isinstance(pr.get("calendar"), str) else json.dumps(pr.get("calendar"), ensure_ascii=False)
ok("the two test copies of the app" in cal and "the two test copies of the app" in TEXT_ALL, "F4: runs 7 and 8 are 'the two test copies of the app'")
r47 = [r for r in rows if r["feature"].startswith("The other specialists:")]
ok(len(r47) == 1 and "deployment specialist" in r47[0]["feature"] and "deployment specialist" not in lines["R5c-04"]["how"]
   and "'ops-deploy: Builds, packages and deploys...'" in lines["R5c-04"]["how"]
   and "'ops-deploy: Builds, packages and deploys...'" in how_pass("R5c-04")[0],
   "F4, G6: R5c-04 quotes the picker label 'ops-deploy: Builds, packages and deploys...'; 'deployment specialist' only where the app writes it")
ok(owner_text.count("deployment specialist") == 1, "G6: 'deployment specialist' once in the owner files (the coverage row)")

# 9d. check 12's G2-G6
# G2: the merging row is split
rpr = cov_after.get("Each task opens a pull request")
rmg = cov_after.get("Merge by hand in order, in chains, or automatically after review")
ok(rpr is not None and (rpr["items"], rpr["platforms"], rpr["status"], rpr["must_run"]) == (["R1-15", "R6-W15"], "Linux and Windows", "tested", True),
   "G2: 'Each task opens a pull request' on Linux and Windows")
ok(rmg is not None and (rmg["items"], rmg["platforms"], rmg["status"], rmg["must_run"]) == (["R1-15"], "Linux", "tested", True),
   "G2: merging by hand, in chains and automatically after review on Linux")
ok("Each task opens a pull request" in TEXT_ALL and "Merge by hand in order, in chains, or automatically after review" in TEXT_ALL,
   "G2: both rows on the page")
ok(cov["counts"] == {"rows": 171, "areas": 16, "tested": 84, "tested (draft method)": 36,
                     "planned, cut first if money runs short": 10, "optional, only if money allows": 2,
                     "only with your yes": 5, "not tested in step 4": 34, "must_run": 55}, "G2, G4, H6: coverage counts recomputed")
# G3: question 3 answered yes; R6-22 in run R5c on Linux; person B on /home/frp/fr-4p
n622 = I["R6-22"]
ok(n622["run"] == "R5c" and n622["platform"] == "linux" and lines["R6-22"]["platform"] == "linux" and n622["status"] == "draft",
   "G3: R6-22 is a Linux draft item of run R5c")
ok("R6-22" in RUNP["R5c"]["item_ids"] and "R6-22" not in RUNP["R6"]["item_ids"]
   and "R6-22" not in [x["item"] for x in plan["windows"]["items_by_option"]], "G3: R6-22 left run R6 and the Windows table")
b5c = re.search(r'<details class="run" id="run-R5c">(.*?)</details>', H, re.S).group(1)
b6 = re.search(r'<details class="run" id="run-R6">(.*?)</details>', H, re.S).group(1)
ok("ref R6-22<" in b5c and "ref R6-22<" not in b6 and "linux · " in item_li("R6-22"), "G3: the page shows R6-22 in run 9, on Linux")
for want in ("/home/frp/fr-4p", "FORERUNNER_TEST_GITHUB_TOKEN_B", "never prints them", "lib.rs:155", "linux.rs:36-37",
             "dirs.rs:3-4", "instance-lock.ts:11-19", "server.ts:4799", "two-people.cjs:1-9"):
    ok(want in n622["method"], f"G3: R6-22's method says '{want}'")
ok(RUNP["R6"]["stop_at_usd"] == 10.0 and "(R6-W05, R6-W14, R6-W21) or that you said yes to (R6-W17)" in RUNP["R6"]["stops"][1]
   and "R6-22" not in RUNP["R6"]["stops"][1], "G3, H6: run R6 stays at USD 10 without R6-22")
ok(close(RUNP["R5c"]["stop_at_usd"], round(1.5 * RUNP["R5c"]["usd"] + 1e-9, 2)), "G3: run R5c's stop recomputed")
q3 = html.unescape(re.search(rf'<li id="q-{QNUM["Q3"]}">.*?</li>', H, re.S).group(0))
ok("Your answer:" in q3 and "FORERUNNER_TEST_GITHUB_TOKEN_B" in q3 and "never in chat" in q3 and "write access" in q3
   and "If you don't answer" not in q3 and QP["Q3"].get("answer") and QBY["Q3"].get("answer"),
   "G3: question 3 shows the answer and what you do, not its default")
ok("two people working together (you said yes to both)" in plain_r5c and "two people working together" not in plain_r6,
   "G3: run 9's summary has two people working together; run 10's does not")
# G4: question 4 answered yes; R5c-23 pays through the subscription on Linux
n23 = I.get("R5c-23")
ok(n23 is not None and (n23["run"], n23["platform"], n23["status"], n23["cost_usd"], n23["optional"], n23["conditional"])
   == ("R5c", "linux", "draft", 0, False, "") and "R5c-23" in RUNP["R5c"]["item_ids"] and "R5c-23" in lines,
   "G4: R5c-23 is a Linux draft item of run R5c at USD 0")
ok("/home/frp/fr-4s" in n23["method"] and "/home/frp/fr-4s2" in n23["method"] and "FORERUNNER_TEST_CLAUDE_OAUTH_TOKEN" in n23["method"]
   and "claude-code.ts:412-418" in n23["method"] + n23["bar"] and "not API money" in n23["cost_basis"],
   "G4: R5c-23's profiles, token name, refusal sentence and money basis")
li23 = item_li("R5c-23")
ok("no API money; it uses a little of your Claude plan" in li23 and "Pay through your Claude subscription on Linux" in li23 and "ref R5c-23<" in b5c,
   "G4: the page shows R5c-23 in run 9 with its money words")
r9 = cov_after.get("Pay through your Claude subscription")
ok(r9 is not None and (r9["items"], r9["platforms"], r9["status"]) == (["R5c-23", "R6-W17"], "Linux and Windows", "tested (draft method)")
   and "question" not in r9, "G4: the coverage row 'Pay through your Claude subscription' on Linux and Windows")
ok(len(plan["items"]) == len(lines) == 134, "G4: 134 items and 134 owner lines")
q4p = html.unescape(re.search(rf'<li id="q-{QNUM["Q4"]}">.*?</li>', H, re.S).group(0))
ok("Your answer:" in q4p and "FORERUNNER_TEST_CLAUDE_OAUTH_TOKEN" in q4p and "claude setup-token" in q4p and "never in chat" in q4p
   and "not API money" in q4p and "If you don't answer" not in q4p, "G4: question 4 shows the answer and what you do, not its default")
ok(any("R6-W17" in e["items"] and e["rank"] == 7 for e in cut) and I["R6-W17"]["run"] == "R6", "G4: R6-W17 stays on Windows at cut rank 7")
# G5: the gate and a calendar without dates
gate = re.findall(r'<p class="gate">([^<]*)</p>', H)
ok(len(gate) == 1 and html.unescape(gate[0]).startswith("No paid run starts until both things you are giving me are in place")
   and "never in chat" in gate[0], "G5: one plain gate line on the page")
ok(I["R0-06"]["method"].startswith("Step 0 (the gate)") and "FORERUNNER_TEST_GITHUB_TOKEN_B" in I["R0-06"]["method"]
   and "FORERUNNER_TEST_CLAUDE_OAUTH_TOKEN" in I["R0-06"]["method"] and "never printed" in I["R0-06"]["method"],
   "G5: R0-06 step 0 checks both names only")
ok(RUNP["R0"]["stops"][0].startswith("A token is missing or the owner has not said go"), "G5: run R0's first stop is the gate")
ok(not re.search(r"\b\d{1,2} Dec\b", cal) and "8–10 days after the paid runs start" in cal and "Sunday" in cal,
   "G5: the owner calendar is relative")
ok(T["calendar"].startswith("Before the tokens (no paid call)") and not re.search(r"\b(2[1-9]|3[01]) Dec\b", T["calendar"]),
   "G5: the plan calendar is relative")
q10 = html.unescape(re.search(rf'<li id="q-{QNUM["Q10"]}">.*?</li>\s*(?=<li id="q-|</ol>)', H, re.S).group(0))
ok(not re.search(r"\b\d{1,2} Dec\b", q10) and "8–10 days after the paid runs start" in q10, "G5: question 10 has no fixed dates")
ok(not re.search(r"\b(2[1-9]|3[01]) Dec\b", TEXT_ALL), "G5: the page names no date from 21 Dec on")
# G6: small words
ok("spending record" in lines["R7-05"]["pass"] and "to the centime" in lines["R6-W15"]["pass"] and "to the centime" in I["R6-W15"]["bar"],
   "G6: 'spending record' and 'to the centime'")
ok("the test token" in lines["R6-W02"]["how"] and "The Claude API key and the test token" in I["R6-W02"]["feature"],
   "G6: 'the test token' for the forerunner-sandbox token")
ok("'reviewer: Reads a change...'" in lines["R1-14"]["how"] and "'reviewer: Reads a change...'" in lines["R1-12"]["how"]
   and "NewTaskDialog.tsx:104-107" in I["R5c-04"]["method"], "G6: the picker label where you pick a specialist")
ok("Highest runs inside budgets; merging still follows 'Who merges accepted work'." in lines["R5c-06"]["pass"]
   and "merge.ts:937-940, :981" in I["R5c-06"]["bar"], "G6: R5c-06's highest level")

# 9e. check 13's H1-H7
# H6: questions 3 and 4 were answered yes on 21 Dec; nothing tied to them still says 'only with your yes'
QY = {"Q3", "Q4"}
TIED = {"R6-22", "R6-W17", "R5c-23"}
ok(not [i for i in plan["items"] if yes_q(i) in QY] and all(I[x]["conditional"] == "" for x in TIED),
   "H6: no item's conditional names question 3 or 4; R6-22, R6-W17 and R5c-23 have none")
ok(all(close(I[x]["cost_usd"], c) for x, c in (("R6-22", 1.20), ("R6-W17", 0.10), ("R5c-23", 0.0))),
   "H6: the three items keep their costs (now in the planned total)")
for x in TIED:
    li = item_li(x)
    ok("only with your yes" not in li.lower() and "if you say yes" not in li.lower(), f"H6: {x}'s page line carries no yes condition")
tied_rows = [r for r in rows if set(r["items"]) & TIED]
ok(len(tied_rows) == 2 and all(r["status"] != "only with your yes" and r.get("question") not in QY for r in tied_rows),
   "H6: the work-together and subscription coverage rows are not 'only with your yes' and name no question")
ok(not [r for r in rows if r.get("question") in QY], "H6: no coverage row points to question 3 or 4")
ok(not [n for n in cov.get("notes", []) if "R6-22" in json.dumps(n) and "yes" in json.dumps(n)],
   "H6: the coverage notes no longer give R6-22 a yes condition")
w17 = [r for r in plan["windows"]["items_by_option"] if r["item"] == "R6-W17"]
ok(len(w17) == 1 and (w17[0]["A"], w17[0]["C"]) == ("yes", "yes, with the launcher") and "Q4 answered yes" in
   w17[0]["title"] and "only if Q4" not in w17[0]["title"],
   "H6: the Windows table runs R6-W17 on routes A and C without a condition (check 25, U4: route C 'yes, with the "
   "launcher')")
for q in ("Q3", "Q4"):
    for src, why in (("plan", QP[q]["why"]), ("owner", QBY[q]["why"])):
        ok("as if you say yes" not in why and "only with your yes" not in why.lower() and "counted in the plan's total" in why,
           f"H6: question {QNUM[q]}'s {src} why counts it in the plan's total, with no yes condition")
for row in ("Work together with another person, each with their own GitHub account",):
    m = re.search(re.escape(row) + r"(.*?)</tr>", H, re.S)
    ok(m is not None and "Planned, cut first if money runs short" in m.group(1) and "chip st-y" not in m.group(1),
       "H6: the work-together row on the page reads 'Planned, cut first if money runs short', no question chip")
ok(T["cut_order"][6]["rank"] == 7 and T["cut_order"][6]["items"] == "R6-W16b, R6-W17, R6-22" and I["R6-22"]["cut_rank"] == 7
   and not I["R6-22"].get("never_cut"), "H6: R6-22 is cut at rank 7 with R6-W16b and R6-W17, and is not never-cut")
ok("R6-22" in cut[6]["items"] and cut[6]["rank"] == 7 and "two people working together" in cut[6]["what"],
   "H6: the owner cut list's step 7 names two people working together")
ok("R6-W15" in T["cut_order"][6]["what"] and "R5c-23" in T["cut_order"][6]["what"] and "R2-05" in T["cut_order"][6]["what"],
   "H6: rank 7's rule names the checks that already reach each feature in part")
ok("answered yes on 21 Dec" in I["R6-22"]["method"] and "rank 7" in I["R6-22"]["method"]
   and "answered yes on 21 Dec" in I["R6-W17"]["method"] and "rank 7" in I["R6-W17"]["method"],
   "H6: R6-22's and R6-W17's methods say the yes and the cut rank")
ok("you said yes" in plain_r6 and "subscription" not in plain_r6.split("Only with your yes")[-1],
   "H6: run 10's summary puts the subscription before 'Only with your yes'")
# H1: R2-05's 'Work together' reason (checked with G1 above); H5: R2-06 and R2-07 at the stop-and-ask
ok(FB["runs_there"][0]["item"] == "R2-06" and FB["runs_there"][0]["part"] == "Variant B"
   and "R2-06" not in NT and "R2-07" not in NT, "H5: R2-06's Variant B runs on fr-4c only with the yes; R2-07 is not in the not-tried list")
ok([e["item"] for e in FB["runs_anyway"]] == ["R2-07", "R5c-16", "R5c-19", "R5c-20"] and all(e["part"] == "all" for e in FB["runs_anyway"]),
   "H5, J1, K1: totals.fallback_if_asked.runs_anyway is R2-07, R5c-16, R5c-19 and R5c-20, whole")
m206, m207 = I["R2-06"]["method"], I["R2-07"]["method"]
ok("Where it runs: on route (i)" in m206 and "'swap-money'" in m206 and "only with the owner's yes" in m206,
   "H5: R2-06 says where it runs on each route")
ok("R2-07 makes no model call" in m207 and "hooks.ts:136-148" in m207 and "server.ts:4302-4316" in m207,
   "H5: R2-07 says it makes no model call, with the code")
ok("R2-07" in RUNP["R2"]["stops"][2] and "R2-06" in RUNP["R2"]["stops"][2], "H5: run R2's stop rule names R2-06 and R2-07")
ok("R2-07" in m205 and "R2-06" in m205, "H5: R2-05 names R2-06 and R2-07")
ok(fbl and ncl and all(all(f'"{fb_title(x)}"' in html.unescape(y).split("Either way, these run:")[1]
                           for x in ("R2-07", "R5c-16", "R5c-19", "R5c-20")) for y in fbl + ncl),
   "H5, J1, K1: both stop-and-ask lines name R2-07's, R5c-16's, R5c-19's and R5c-20's checks among those that run either way")
# H4: the 'shelf-c' set-up for R5c-11 and R5c-17
ok(FB["setup"].startswith("Only with the owner's yes at the stop-and-ask, first thing on /home/frp/fr-4c, for R5c-11 and R5c-17")
   and "'shelf-c'" in FB["setup"] and "marker.ts:14" in FB["setup"] and "repository-use.ts:250-263" in FB["setup"],
   "H4: totals.fallback_if_asked.setup makes 'shelf-c' from the sandbox files, with no GitHub link")
ok(FB["setup"].split(": ", 1)[1] in m205, "H4: R2-05 carries the same set-up steps")
ok("'shelf-c'" in RUNP["R5c"]["setup"], "H4: run R5c's set-up names 'shelf-c'")
# 'project A' stays only where it is defined (R6-22: project A = 'Book swap shelf') or in quoted source steps that the
# method says are not walked (R5c-15)
PA = sorted(i["id"] for i in plan["items"] if i["run"] in ("R3b", "R4", "R5c") and re.search(r"[Pp]roject A\b", i["method"]))
ok(PA == ["R5c-15", "R6-22"] and "project A = 'Book swap shelf'" in I["R6-22"]["method"]
   and "the source's 'Project A' steps are not walked here" in I["R5c-15"]["method"],
   "H4: no other R3b, R4 or R5c method leans on an undefined 'project A'")
# H3: hours and a paid day 4
ok(RUNP["R5c"]["hours"] == 7.0 and RUNP["R6"]["hours"] == 6 and close(T["hours_runs"], 44.75) and close(T["hours"], 59.25)
   and close(sum(r["hours"] for r in plan["runs"]), T["hours_runs"]), "H3: R5c 7 h, R6 6 h; runs 44.75 h; total 59.25 h")
ok("R6 keeps 6 h" in T["hours_note"] and "44.75" in T["hours_note"] and "59.25" in T["hours_note"], "H3: hours_note gives the reasons")
ok("59.25 h" in H and "44.75 h of runs plus 14.5 h of fixes, " + DONE_PHRASE in H
   and "about 59.25 hours of session time" in H and "14.5 hours of fixes, " + DONE_PHRASE + ", plus" in H
   and "all done before the runs" not in H and "of them already done" not in H,
   "H3, N7, P5: the page header and the time question say 59.25 h, 14.5 h of fixes, already done before the runs")
ok("paid day 4: the rest of R5c" in T["calendar"] and "day 4, the rest of the targeted checks" in cal,
   "H3: the plan and owner calendars have a day 4")
ok("1.5 h" in I["R6-22"]["cost_basis"] and "run R5c's hours" in I["R6-22"]["cost_basis"], "H3: R6-22's hours are counted in R5c")
# H7: small words
for src, txt in (("plan", QP["Q10"]["question"]), ("owner", QBY["Q10"]["question"]), ("page", q10), ("calendar", cal)):
    ok("or after the Windows run if that comes later" in txt, f"H7: the {src} hand-over sentence adds 'or after the Windows run'")
ok("if it costs nothing" in lines["R5c-23"]["how"] and "(if tried)" in lines["R5c-23"]["pass"], "H7: R5c-23's owner line")
pr_row = cov_after["Each task opens a pull request"]
ok("Every accepted task of 'Book swap shelf' that changed files, on Linux, and of the test project on your PC" in pr_row["how"],
   "H7, I6, J8: the pull-request row's words")
ok("You delete both token settings and may revoke them." in lines["R7-03"]["how"]
   and lines["R7-03"]["how"].startswith("Undo step 4; on your PC,"),
   "H7, I6, J4: R7-03: you delete both token settings and may revoke them; step 4 is undone (check 25, U5: the card's "
   "shorter words)")
ra = re.search(r'<div class="route"><h3>Route A:.*?</div>', H, re.S).group(0)
ra_li = [html.unescape(re.sub(r"<[^>]+>", "", x)) for x in re.findall(r"<li>(.*?)</li>", ra, re.S)]
ok(len(ra_li) == 12 and sum("in Forerunner's Settings -> Accounts and keys press 'Open the setup assistant', choose "
                             "'Claude subscription' and paste your Claude subscription token" in x for x in ra_li) == 1
   and [k for k, x in enumerate(ra_li) if "subscription" in x.lower()] == [10]
   and "not during set-up: when this session says that check is next" in ra_li[10],
   "H7: route A has 12 clicks, one of them pasting the subscription token through Settings -> Accounts and keys "
   "(check 27: its setup assistant, W4 page[5]; check 25, "
   "U1: click 11, only when the subscription check is next, never during set-up)")
# H2: the step total counts money rows only
ok("subscription" in T["ledger_rule"] and "money rows only" in T["ledger_rule"] and "ledger.ts:5-7" in T["ledger_rule"]
   and "0001-initial.ts:23" in T["ledger_rule"] and "(money rows only)" in T["ledger_rule"],
   "H2: the ledger rule sums money rows only and lists Claude plan usage apart")
ok("money rows (kinds other than 'subscription')" in I["R7-05"]["bar"] and "Claude plan usage (estimate, not money)" in I["R7-05"]["bar"]
   and "Claude plan usage shown apart" in lines["R7-05"]["pass"], "H2: R7-05's bar and owner line keep plan usage apart")
ok("v4_fix13" in plan["verification"], "verification.v4_fix13 is recorded")
# 9f. check 14's I1-I7
# I1: 'shelf-q' on fr-4 for R5c-11 and R5c-17; its plan in R5c-11's cost and so in the totals
for x in ("R5c-11", "R5c-17"):
    mx = I[x]["method"]
    ok("On fr-4 it runs in the small local-folder project 'shelf-q'" in mx and "not in 'Book swap shelf'" in mx
       and "task-actions.ts:156-161" in mx and "person-questions.ts:60-63" in mx and "'shelf-c' instead" in mx,
       f"I1: {x} runs in 'shelf-q' on fr-4 (Book swap shelf's question task is done; a done task offers no Cancel), 'shelf-c' on fr-4c")
m511 = I["R5c-11"]["method"]
ok(all(w in m511 for w in ("/home/frp/fr4-work/shelf-q", ".forerunner/project.json", "one commit and no remote",
                           "named 'shelf-q'", "keeps one open question", "never the question task",
                           "opens no pull request on forerunner-sandbox", "about USD 0.10, is counted in this item's cost")),
   "I1: R5c-11 gives 'shelf-q''s recipe, no pull request on forerunner-sandbox, and its plan's cost")
ok("task-actions.ts:117, :150-151" in I["R5c-17"]["method"] and "(:162-163)" in I["R5c-17"]["method"],
   "I1: R5c-17 cites where a waiting question task offers Cancel and a cancelled task offers Reopen")
ok((I["R5c-11"]["cost_usd"], I["R5c-11"]["cost_range"], lines["R5c-11"]["cost_usd"]) == (0.25, "0.15-0.4", 0.25)
   and "'shelf-q'" in I["R5c-11"]["cost_basis"] and "USD 0.25" in item_li("R5c-11"),
   "I1: R5c-11 costs USD 0.25 (0.15-0.4) in the plan, its owner line and on the page")
ok(close(RUNP["R5c"]["usd"], 6.2) and close(RUNP["R5c"]["stop_at_usd"], 9.3) and RUNP["R5c"]["usd_range"] == "4.3-9.2",
   "I1, K1: run R5c is USD 6.20 (stop 9.30, range 4.3-9.2)")
ok("'shelf-q'" in RUNP["R5c"]["setup"] and "made at the start of R5c-11" in RUNP["R5c"]["setup"]
   and "on fr-4c they run in 'shelf-c'" in RUNP["R5c"]["setup"], "I1: run R5c's set-up says the same")
ok("in a new small project" in item_li("R5c-11") and "in the small project made for the blocking check" in item_li("R5c-17"),
   "I1: the page lines of both checks say where they run")
ok(cov_after["Reopen a cancelled question task and answer it"]["status"] == "tested (draft method)",
   "I1: the reopen row stays 'tested (draft method)'")
ok("shelf-q" not in H and "shelf-c" not in H, "I1: no 'shelf-q' or 'shelf-c' on the page")
# I2: R2-06 by route
ok("route (ii) only" in RUNP["R2"]["stops"][2] and "on route (i) R2-06 runs on the route (i) profile in swap-money, as written"
   in RUNP["R2"]["stops"][2], "I2: run R2's stop says R2-06 goes to the fresh profile on route (ii) only")
ok("and, on route (ii) only, R2-06's Variant B then runs there last" in m205
   and "on route (i) R2-06 runs on the route (i) profile in swap-money, as written" in m205, "I2: R2-05 says the same")
ok(I["R2-07"]["method"].startswith("On fr-4, right after R2-05 whatever the stop-and-ask answer (and after R2-06 when R2-06 runs on route (i)"),
   "I2: R2-07 runs right after R2-05 whatever the answer")
ok("R2-06's Variant B" in FB["setup"].split(": ", 1)[0], "I2: the 'shelf-c' set-up names R2-06 (route (ii)) among its users")
# I3: the in-app spend from runs[].usd and usd_range
INAPP = ("R1", "R2", "R3b", "R4", "R5c")
sum_usd = round(sum(RUNP[r]["usd"] for r in INAPP), 2)
sum_hi = round(sum(float(RUNP[r]["usd_range"].split("-")[1]) for r in INAPP), 2)
ok(close(sum_usd, 34.04) and close(sum_hi, 49.1) and f"about USD {round(sum_usd)}, high about USD {round(sum_hi)}" in T["risks"][0]
   and f"plan about USD {round(sum_usd)} in all, high about USD {round(sum_hi)}" in I["R0-08"]["method"],
   f"I3: risks[0] and R0-08 quote the runs' USD {sum_usd} (high {sum_hi}) in whole dollars")
ok(all(w in T["risks"][0] for w in ("/home/frp/fr-4p", "/home/frp/fr-4s and /home/frp/fr-4s2", "route (i)'s own fresh profile",
                                    "near the CHF 40 cap), which R0-08's raise to CHF 50 covers"))
   and "fr-4b" not in T["risks"][0], "I3: risks[0] names the other profiles and fr-4's own share against its CHF 40 cap")
# I4: what a no means
ok(set(NO) == {"rule", "computed_from", "waits", "runs_anyway", "not_tried", "plain"} and not set(NO["waits"]) & set(NO["runs_anyway"])
   and [e["item"] for e in NO["not_tried"]] == ["R2-06"], "I4: if_no lists what waits, what runs anyway and what is not tried")
later = [x for r in runs[ORDER.index("R3b"):] for x in r["item_ids"]]
ok(sorted(NO["waits"] + NO["runs_anyway"]) == sorted(later + ["R2-07"]), "I4: every later item and R2-07 is either waiting or running anyway")
ok(all(I[x]["run"] in ("R3b", "R4", "R5c") and x != "R5c-23" for x in NO["waits"])
   and all(x in NO["runs_anyway"] for r in ("R5a", "R5b", "R6", "R7") for x in RUNP[r]["item_ids"])
   and {"R2-07", "R5c-23"} <= set(NO["runs_anyway"]), "I4: the test copies, Windows, R2-07, R5c-23 and the records run anyway")
ok(nc_held == ["R3b-00", "R3b-01", "R3b-04", "R3b-05", "R3b-06", "R3b-08", "R4-01", "R4-02"], f"I4: a no can hold back {len(nc_held)} never-cut checks")
ok("If you say no" in NO["plain"] and not ID_RX.search(NO["plain"]) and "fr-4" not in NO["plain"]
   and all(NO["plain"] in html.unescape(x) for x in fbl + ncl), "I4: both stop-and-ask lines carry the plain 'no' sentence")
ok("totals.fallback_if_asked.if_no" in m205 and "totals.fallback_if_asked.if_no" in RUNP["R2"]["stops"][2]
   and "totals.fallback_if_asked.if_no" in I["R0-08"]["method"], "I4: R2-05, run R2's stop and R0-08 point to it")
# I5: the line's start and R0-08's owner line
ok(all(html.unescape(x).startswith("If the test profile's monthly cap cannot be raised on this computer when the runs need it,")
       for x in fbl + ncl), "I5: both lines start 'when the runs need it'")
how008, _, _ = how_pass("R0-08")
ok("If the test profile's spending this month nears CHF 32, the cap is raised to CHF 50 within the money you named." in how008
   and len(lines["R0-08"]["how"].split()) <= 35, "I5: R0-08's owner line names the raise to CHF 50, within 35 words")
# I6: small words
ok("not from the reserve, whose earmarks already total USD 15" in FB["setup"], "I6: 'shelf-c''s plan comes from the retry allowances")
ok(I["R6-W17"]["unsure"].startswith("Whether the token pasted on the PC is accepted there.")
   and I["R6-22"]["unsure"].startswith("Whether the second account can write to forerunner-sandbox (read at the gate, readiness step 0); "
                                       "if the read says no or cannot be made, person B waits until the right is confirmed."),
   "I6: R6-W17's and R6-22's unsure notes")
ok("that changed files, on Linux, and of the test project on your PC" in TEXT_ALL, "I6, J8: the pull-request row's words on the page")
ok("v4_fix14" in plan["verification"], "verification.v4_fix14 is recorded")
# 9g. check 15's J1-J14
ANY = [e["item"] for e in FB["runs_anyway"]]
# J1: the items on fr-4 that make no model call run there whatever the owner answers
ok("R5c-19" not in NT and "R5c-16" not in NT and all(x in NO["runs_anyway"] for x in ("R5c-16", "R5c-19", "R5c-20"))
   and not set(ANY) & set(NO["waits"]),
   "J1, K1: R5c-19 and R5c-16 are not in the not-tried list; R5c-16, R5c-19 and R5c-20 run anyway on a no")
ok(all(I[x]["cost_usd"] == 0 and not I[x]["optional"] and not I[x]["conditional"] for x in ANY),
   "J1: the either-way checks cost nothing and need no yes")
for x in ("R5c-16", "R5c-19", "R5c-20"):
    ok("if fr-4's app cannot be started, this item is recorded as not tried" in I[x]["method"]
       and "runs on fr-4 whatever the owner answers" in I[x]["method"] and "totals.fallback_if_asked.runs_anyway" in I[x]["method"]
       and "if fr-4 cannot be used" not in I[x]["method"], f"J1: {x} runs on fr-4 whatever the answer, not tried only if fr-4's app cannot start")
ok("fr-4c only with the owner's yes" not in I["R5c-20"]["method"], "J1: R5c-20 no longer moves to the fresh profile")
ok("Whatever he answers, R2-07, R5c-16, R5c-19 and R5c-20 still run on fr-4" in m205
   and "except R5c-16, R5c-19 and R5c-20 (they stay on fr-4, as above)" in m205, "J1, K1: R2-05 keeps R5c-16, R5c-19 and R5c-20 on fr-4")
ok("Whatever he answers, R2-07, R5c-16, R5c-19 and R5c-20 run on fr-4" in RUNP["R2"]["stops"][2]
   and "R5c-16, R5c-19 and R5c-20 make no model call and run on fr-4 whatever the owner answers" in RUNP["R5c"]["setup"],
   "J1, K1: run R2's stop and run R5c's set-up say the same")
ok("(R2-07, R5c-16, R5c-19, R5c-20), which run there whatever he answers" in NO["rule"]
   and "R5c-21 makes no model call of its own but waits" in NO["rule"], "J1: if_no.rule names the either-way items and why R5c-21 waits")
for y in fbl + ncl:
    yy = html.unescape(y)
    yes_part = yy.split(" Two money checks,")[0]  # check 17, L5
    ok(f'"{fb_title("R5c-19")}"' not in yes_part and f'"{fb_title("R5c-16")}"' not in yes_part
       and f'"{fb_title("R5c-21")}"' in yes_part
       and f'"{fb_title("R5c-21")}", which rests on their steps' in yy.split("Either way")[0]
       and f'"{fb_title("R5c-21")}"' not in yy.split("Either way, these run:")[1],
       "J1: the yes-list leaves out the import check; the known-limits check is named as not tried in part on a yes and as waiting on a no")
ok("the checks that use no model" not in TEXT_ALL and "still runs either way" not in TEXT_ALL and "still run either way" not in TEXT_ALL,
   "J1: no 'the checks that use no model' and no separate 'still run(s) either way' sentence on the page")
# J2, J3
ok(all("Going on with the spare test profile (an empty one kept for this case) would leave these checks, if not yet run, "
        "waiting for the test profile's raise, "
        "which is tried again after each fix: " in html.unescape(y)
        and "Any still not run at the hand-over are reported as not tried." in html.unescape(y) for y in fbl + ncl)
   and "would leave those of these not yet run as not tried" not in TEXT_ALL,
   "J2, L3: both lines say a yes leaves these checks, if not yet run, waiting for the test profile's raise")
j3 = (f' Going on with the spare test profile would leave one of them, "{fb_title("R4-01")}", if not yet run, waiting for '
      "the test profile's raise, apart from its Settings step" + NC_QTXT + ".")  # check 16, K5; check 17, L3; check 18
ok(html.unescape(ncl[0]).endswith(j3) and j3 not in html.unescape(fbl[0]) and "with only its Settings step" not in TEXT_ALL,
   "J3, K5, L3: only the never-cut line adds R4-01's sentence ('waiting for the test profile's raise, apart from its "
   "Settings step'), at its end")
# J4, J5
h703, _, _ = how_pass("R7-03")
ok("You delete both token settings and may revoke them." in html.unescape(h703)
   and len(lines["R7-03"]["how"].split()) <= 35, "J4: R7-03's page line, within 35 words (check 25, U5)")
ok(lines["R0-08"]["title"] == "Monthly spending cap: CHF 40, raised to CHF 50 only if needed" and len(lines["R0-08"]["title"].split()) <= 12
   and "Monthly spending cap: CHF 40, raised to CHF 50 only if needed" in item_li("R0-08")
   and "set to CHF 40 first, raised to CHF 50 only if needed" in I["R0-08"]["feature"], "J5: R0-08's title (12 words) and feature")
# J6
ok("and, if R2-06 runs on fr-4c, its fr-4c part is read once more there right after R2-06" in I["R2-07"]["method"],
   "J6: R2-07 reads fr-4c's part once more right after R2-06")
# J7
n_draft_page = int(re.search(r"<span>checks: \d+ must run, (\d+) with a draft method</span>", H).group(1))
ok((I["R5c-11"]["status"], lines["R5c-11"]["status"]) == ("draft", "draft") and "R5c-11" in plan["draft_items"]
   and len(plan["draft_items"]) == 54 == n_draft_page == sum(1 for i in plan["items"] if i["status"] == "draft")
   and I["R5c-11"]["unsure"] == "Whether the plan of 'shelf-q' has a task that waits for another, or Chat makes one wait.",
   "J7, Q7, S1: R5c-11 is a draft in the plan, its owner line and the page (54 drafts: R0-13 and R0-04 are done)")
# J8
ok(len(pr_row["how"].split()) <= 30, "J8: the pull-request row within 30 words")
# J9
m006 = I["R0-06"]["method"]
ok("FORERUNNER_TEST_GITHUB_TOKEN_B is set, one free GitHub REST read with it" in m006 and "permissions.push" in m006
   and "api/setup-token-b-push.json" in m006 and "It makes no model call and no write." in m006 and "--noproxy '*'" in m006
   and m006.index("permissions.push") < m006.index("Until both are set and he has said go"),
   "J9: R0-06 step 0 reads token B's push right with one free direct REST read, nothing printed")
ok("FORERUNNER_TEST_GITHUB_TOKEN_B and FORERUNNER_TEST_CLAUDE_OAUTH_TOKEN with mode 600" in m006
   and "FORERUNNER_TEST_GITHUB_TOKEN_B" in I["R7-03"]["method"], "J9: the secret scan and the undo list still name token B")
ok("person B's first push (R6-22)" in I["R0-06"]["unsure"], "J9: R0-06.unsure says what the read cannot show")
# J10
for x in ("R3b-07", "R4-07"):
    ok("starts only if fr-4's month spend so far, plus 1.5 times its estimate" in I[x]["method"]
       and "plus the high of fr-4's runs still to come" in I[x]["method"]
       and "80% line in force: CHF 32, or CHF 40 after R0-08's raise to CHF 50" in I[x]["method"]
       and "Otherwise it is left out." in I[x]["method"],
       f"J10, K8: {x} starts only if spend so far, 1.5 x its estimate and the runs still to come stay below fr-4's 80% line")
ok("The optional checks that spend in fr-4's app (R3b-07, about USD 2.75, high USD 3.50; R4-07, about USD 0.10, high USD 0.30)"
   in T["risks"][0] and "which R0-08's raise to CHF 50 covers." in T["risks"][0] and "about USD 52" not in T["risks"][0]
   and "cannot take fr-4 past that line even if every later run reaches its high" in T["risks"][0]
   and "plus the high of fr-4's runs still to come (less their parts on other profiles)" in T["risks"][0],
   "J10, K8: risks[0] says the start rule counts the runs still to come, keeps 'which R0-08's raise covers', no residual high case")
ok("The optional checks that spend in fr-4's app (R3b-07, R4-07) are not in these figures" in I["R0-08"]["method"], "J10: R0-08 says the same")
# J11
ok(NO["rule"].endswith("R7-02's real-model re-runs on fr-4 (of any item) wait with them; a fix whose re-run cannot run before "
                       "the hand-over is reported as not re-checked.")
   and all("a fix that cannot be re-checked before the hand-over is reported as not re-checked" in html.unescape(y) for y in fbl + ncl),
   "J11: if_no.rule and both page lines: re-checks wait; a fix not re-checked is reported so")
# J12
m517 = I["R5c-17"]["method"]
ok(all(w in m517 for w in ("right after pressing Reopen, read the Inbox", "press Start once", "finding to sort (R7-02)",
                           "server.ts:1923-1962", "(:1940)", "(:1961)", "server.ts:1807-1813", "person-questions.ts:60-62",
                           "task.ts:1814-1818"))
   and m517.index("Reading after Reopen") < m517.index("Source steps (map-appchecks.json U-080)")
   and I["R5c-17"]["bar"] == "Reopen brings back the questions, and after the answer the task is done.",
   "J12: R5c-17 reads the Inbox right after Reopen and after one Start, with the code; its bar is unchanged")
h517, _, _ = how_pass("R5c-17")
ok("press Start once" in h517 and len(lines["R5c-17"]["how"].split()) <= 35, "J12: R5c-17's page line says to press Start once if needed")
# J13
ok("cancel an agent task that another task waits for, never the question task (also U-037-047); if only the question task has a "
   "task waiting on it, first ask Chat to make one agent task wait for another." in I["R5c-11"]["method"]
   and "or only the question task has a task waiting on it, Chat is first asked to make one agent task wait for another" in FB["setup"]
   and "it cancels an agent task that another task waits for, never the question task, which R5c-17 needs open." in FB["setup"]
   and FB["setup"].split(": ", 1)[1] in m205, "J13: R5c-11's cancel step and the 'shelf-c' recipe agree")
# J14
ok("with its cap set to fr-4b's month spend plus CHF 0.30 (its 80% line is not passed at Start" in m205
   and "'Left this month: CHF 0.30'" in m205 and "Left this month: CHF 0.30" in I["R2-05"]["bar"]
   and "fr-4b's month spend plus CHF 0.30" in I["R0-16"]["unsure"], "J14: route (i)'s fr-4b cap is its month spend plus CHF 0.30")
ok("v4_fix15" in plan["verification"], "verification.v4_fix15 is recorded")

# 9h. check 16's K1-K9
LIVE16 = {k: v for k, v in plan.items() if k not in ("verification", "changes_after_review")}
LIVE16_JSON = json.dumps(LIVE16, ensure_ascii=False)


def strs16(o, path):
    if isinstance(o, str):
        yield path, o
    elif isinstance(o, list):
        for k, v in enumerate(o):
            yield from strs16(v, f"{path}[{k}]")
    elif isinstance(o, dict):
        for k, v in o.items():
            yield from strs16(v, f"{path}.{k}")


# K1: R5c-16 makes no model call: USD 0, on fr-4 whatever the owner answers
m516 = I["R5c-16"]["method"]
ok((I["R5c-16"]["cost_usd"], I["R5c-16"]["cost_range"], lines["R5c-16"]["cost_usd"]) == (0, "0-0", 0)
   and "no model call" in I["R5c-16"]["cost_basis"] and "no model money" in item_li("R5c-16") and "USD 0.05" not in item_li("R5c-16"),
   "K1: R5c-16 costs USD 0 in the plan, its owner line and on the page, and its cost basis says why")
ok("No model call (check 17):" in m516 and "No model call (check 16):" not in m516 and "create-project.ts:61-69" in m516
   and "repository-use.ts:1044, :1052-1062" in m516 and "server.ts:1479-1497" in m516
   and "NewProjectDialog.tsx:145-146, :177-210" in m516 and "(:186-193)" in m516 and "context.tsx:481-507" in m516
   and "NewProjectDialog.tsx:115-122" in m516 and "if fr-4 cannot be used" not in m516,
   "K1, L2: R5c-16's method gives the code for 'no model call', the dialog's 'Open it' included")
ok("R5c-16" in NO["runs_anyway"] and "R5c-16" not in NO["waits"] and "R5c-16" not in NT
   and "R5c-16" not in "; ".join(fb_render(e) for e in FB["not_tried"])
   and "(R2-07, R5c-16, R5c-19, R5c-20)" in NO["computed_from"], "K1: R5c-16 runs either way and is in no not-tried list")
ok((len(NO["waits"]), len(NO["runs_anyway"])) == (36, 47), "K1: a no holds back 36 checks; 47 run either way")
ok(nc_held == ["R3b-00", "R3b-01", "R3b-04", "R3b-05", "R3b-06", "R3b-08", "R4-01", "R4-02"], "K1: the never-cut checks a no holds back are unchanged")
ok(abs(T["hours"] - 59.25) < 1e-9 and abs(T["hours_runs"] - 44.75) < 1e-9, "K1: hours unchanged (44.75 + 14.5 = 59.25)")
# K2: what a yes means for the re-checks of fixes
YES16 = FB["if_yes"]
ok(set(YES16) == {"rule", "plain"} and not ID_RX.search(YESP) and "fr-4" not in YESP and "not re-checked" in YESP
   and "The final judging and records (R7) run either way." in YES16["rule"]
   and "a fix whose real-model re-run cannot run before the hand-over (its profile's cap cannot be raised) is reported as not re-checked"
   in YES16["rule"], "K2: totals.fallback_if_asked.if_yes says what a yes means, in plain words without codes")
ok(all((". Any still not run at the hand-over are reported as not tried. " + YESP + " Two money checks,") in html.unescape(y)
        for y in fbl + ncl)
   and all("and the final judging and records." in html.unescape(y) for y in fbl + ncl),
   "K2: both stop-and-ask lines carry the yes sentence after the list; the final judging and records still run either way")
NRC = "a fix whose real-model re-run cannot run before the hand-over (its profile's cap cannot be raised) is reported as not re-checked"
ok(NRC in I["R7-02"]["bar"] and NRC in I["R7-02"]["method"] and "totals.fallback_if_asked.if_yes" in I["R7-02"]["method"],
   "K2: R7-02's bar and method say a fix not re-run before the hand-over is reported as not re-checked")
_, p702, _ = how_pass("R7-02")
ok("or reported as not re-checked if it cannot run" in lines["R7-02"]["pass"] and len(lines["R7-02"]["pass"].split()) <= 35
   and "reported as not re-checked if it cannot run" in item_li("R7-02"), "K2: R7-02's owner pass line says it (35 words at most)")
ok("totals.fallback_if_asked.if_yes" in m205 and "reported as not re-checked." in plan["overview"]["judging"],
   "K2: R2-05 and the overview's judging say the same")
# K3
ok("'... Left this month: CHF 0.30.' (CHF 0.40 on the retry))" in I["R2-05"]["bar"]
   and "(CHF 0.40 on the retry; server.ts:2610-2626; the dialog does not show it)" in I["R2-05"]["bar"],
   "K3: R2-05's bar names CHF 0.40 on the retry for the Start hint and the API sentence")
# K4
ok("R0-06 step 0 checks it by name and, with one free read, records whether the second account can write to forerunner-sandbox"
   in I["R6-22"]["method"] and "checks it by name only" not in LIVE16_JSON, "K4: R6-22 says step 0 reads the push right")
ok("If permissions.push is not true, or cannot be read, person B waits until the right is confirmed (R6-22)." in m006
   and "recorded as unread, and person B waits until the right is confirmed (R6-22)." in I["R0-06"]["unsure"]
   and all(b not in LIVE16_JSON for b in ("person B waits (R6-22)", "if not, person B waits.", "that right shows at person B's first push"))
   and LIVE16_JSON.count("person B waits") == LIVE16_JSON.count("person B waits until the right is confirmed") == 3,
   "K4: one outcome everywhere: unread or false, person B waits until the right is confirmed")
# K6
m206 = I["R2-06"]["method"]
ok("then the cap raised back to what it was before the lowering (on the route (i) profile, CHF 40 less fr-4's month spend, "
   "ledger backstop 1; on fr-4, CHF 40)." in m206 and "Variant B is recorded as not tried" in m206
   and "if R2-05's raise at its end cannot be confirmed, the cap stays lowered" in m206
   and "then the cap raised back to CHF 40." not in m206, "K6: R2-06 on route (i): a failed raise leaves Variant B not tried; the raise back")
# K8
ok("each starts only if fr-4's month spend so far, plus 1.5 times its estimate, plus the high of fr-4's runs still to come, stays "
   "below fr-4's 80% line in force" in I["R0-08"]["method"]
   and "starts only if fr-4's month spend plus 1.5 times its estimate" not in LIVE16_JSON, "K8: R0-08 says the same start rule")
# K9: the 80% line
SNN16 = [pth for pth, s_ in strs16(LIVE16, "") if "start nothing new" in s_]
ids16 = [i["id"] for i in plan["items"]]
ok(SNN16 == [f".items[{ids16.index('R0-08')}].method", f".items[{ids16.index('R0-16')}].why_at_risk", ".pre_step4_fixes[2].why"],
   f"K9: 'start nothing new' appears only as the quoted old warning (R0-08, R0-16's why, the fixes list) (found {SNN16})")
ok(all(b not in LIVE16_JSON for b in ("the words R0-16 chose", "(or the words change)", "or the words change", "route (ii): the words",
                                      "under route (ii) the words")), "K9: no 'the words R0-16 chose' or 'or the words change'")
for x in ("R2-04", "R2-05", "R2-06", "R6-W16b"):
    ok("a new task starting past the 80% line fails" in I[x]["bar"] and "R0-16 quotes them" in I[x]["bar"]
       and "start nothing new" not in I[x]["bar"], f"K9: {x}'s bar: no new task starts past the 80% line, and the words say so")
m016 = I["R0-16"]["method"]
K9Q = ("\"<task>\" did not start: no new task starts past 80% of this month's cap of CHF 40.00; raise it in Settings, or wait for "
       "next month.", "No new task started past 80% of this month's cap of CHF 40.00: raise it in Settings, or wait for next month.",
       "Stopped at 80% of this month's cap", "Waits: this month's cap is past 80%")
ok("as in the accepted fix, joined in the step 4 build" in m016 and "re-read at the join" not in LIVE16_JSON
   and all(q in m016 for q in K9Q)
   and all(c in m016 for c in ("stop-words.ts:180-197", "stop-words.ts:170-172", "stop-words.ts:200-202", "task-words.ts:1190-1192",
                               "runner.ts:3532-3551", "runner.ts:6222-6234", "result.ts:488", "UPDATE-LOG.md:139"))
   and not any(c in m016 for c in ("stop-words.ts:178-195", "stop-words.ts:168-170", "stop-words.ts:197-200",
                                   "task-words.ts:1189-1192", "UPDATE-LOG.md:138"))
   and "route (ii), changing only the words, was not taken" in m016 and "under review" not in m016,
   "K9, M8: R0-16 quotes the fix's words with their code as re-read in the step 4 build, marked as accepted and joined")
ok("only on the agent loop's in-process emitter, which nothing reads" in I["R0-16"]["why_at_risk"]
   and "done and accepted by an independent review, and joined in R0-17's build 037648c9" in I["R0-16"]["why_at_risk"]
   and "being joined and checked now" not in I["R0-16"]["why_at_risk"]  # check 19, N7
   and "no new task starts and the words say so" in I["R0-16"]["feature"]
   and "accepted by an independent review" in plan["pre_step4_fixes"][2]["why"] and "under review" not in LIVE16_JSON,
   "K9, M8: R0-16's why, feature and the fixes list say the warning was never shown; the fix is done and accepted")
ok({x: (I[x]["status"], I[x]["never_cut"]) for x in ("R0-10", "R0-15", "R0-16", "R0-17")}
   == {"R0-10": ("firm", True), "R0-15": ("firm", True), "R0-16": ("firm", True), "R0-17": ("firm", True)},
   "K9: R0-10, R0-15, R0-16 and R0-17 keep their status (firm, never cut)")
ok("At 80%, no new task starts and the words say so" in item_li("R0-16") and len(lines["R0-16"]["title"].split()) <= 12
   and len(lines["R0-16"]["how"].split()) <= 35 and len(lines["R0-16"]["pass"].split()) <= 35
   and "the log, Inbox and end notice say why" in item_li("R0-16"), "K9: R0-16's page line")
ok("The fix is done and accepted by an independent review. It makes new tasks wait" in TEXT_ALL
   and "The fix, accepted by an independent review," not in TEXT_ALL and "under review" not in TEXT_ALL
   and ROW80_NEW in TEXT_ALL and ROW80_OLD not in TEXT_ALL,
   "K9: the fixes list and the coverage row on the page")
ok("With R0-16's fix in the step 4 build (its route (i)), its 80% line (CHF 32) stops new tasks" in T["risks"][0]
   and "or says truly what happens (route (ii))" not in T["risks"][0], "K9: risks[0] says the fix stops new tasks at CHF 32")
v16 = plan["verification"].get("v4_fix16", {})
ok(list(plan["verification"])[-12:-7] == ["v4_fix16", "v4_fix17", "v4_fix18", "v4_fix19", "v4_fix20"] and list(v16.get("decisions", {})) == [f"K{k}" for k in range(1, 10)]
   and len(v16.get("k9_words", [])) == 5 and len(v16.get("k1_code", [])) == 7, "verification.v4_fix16 is recorded, before v4_fix17 (check 24 to check 27: one place earlier each)")

# 9i. check 17's L1-L9
# L1: the Windows run's first paid check is the monthly-cap check, in its own new project; its raise sets the CHF 12 cap
r6_ids = RUNP["R6"]["item_ids"]
ok(r6_ids[:5] == ["R6-W20", "R6-W08", "R6-W01", "R6-W16b", "R6-W02"]
   and [x for x in r6_ids if float(I[x]["cost_usd"] or 0) > 0][:1] == ["R6-W16b"] and len(r6_ids) == 24,
   "L1: in the Windows run the monthly-cap check comes just before the first other check that costs money")
r6_block = re.search(r'<details class="run" id="run-R6">(.*?)</details>', H, re.S).group(1)
r6_refs = re.findall(r'<span class="ref">ref ([^<]+)</span>', r6_block)
ok([x for x in r6_refs if x in r6_ids] == r6_ids, "L1: the Windows run's section lists its checks in the new order")
WIN_ADD = (f' The first paid check there is "{fb_title("R6-W16b")}": the cap starts at CHF 0.30 and its raise to CHF 12 sets '
           "the cap for the rest of the Windows run. If that check was cut for money, the cap is set to CHF 12 at the start "
           "instead. If the raise to CHF 12 (or, if the check was cut, setting CHF 12 at the start) cannot be confirmed "
           "on your PC, I stop and ask you. If this check has to be started "  # check 23, S8 page[7]
           "again, the cap is raised a little first; if that raise cannot be confirmed either, I also stop and ask you, "
           "and the same goes for any other raise of the cap during this check. With a yes, you type the key and the "
           "test token once more, in the second Windows test profile, and the paid Windows checks go on there. With a no, the "
           "paid Windows checks wait for a fix; then they need a second, shorter window at your PC with the fixed build "
           "installed, or they are reported as not tried. The free Windows checks run either way.")  # check 18, M5, M6; Q4
ok(("optional checks are simply left out." + WIN_ADD) in box and not ID_RX.search(WIN_ADD),
   "L1, M5, M6, Q4: the money rule's Windows line names the first paid check, its two caps, the cut case, the one rule "
   "for any raise during that check, and what a yes and a no mean if a raise fails")
w16b_m = I["R6-W16b"]["method"]
ok(all(b not in w16b_m for b in ("After R6-W16", "Same local project 'win-money'", "(R6-W16 runs just before)", "win-money"))
   and "'win-cap'" in w16b_m and "C:\\FrTest\\win-cap" in w16b_m and "C:\\FrTest\\home2" in w16b_m
   and "This raise sets the Windows run's cap of CHF 12 for every later item." in w16b_m,
   "L1: R6-W16b's method: its own project 'win-cap', the raise sets the CHF 12 cap, and a second profile only with a yes")
ok("CHF 0.30 for R6-W16b, the first paid item, and CHF 12 from its raise on" in RUNP["R6"]["setup"]
   and len(RUNP["R6"]["stops"]) == 6 and "second Windows test profile" in RUNP["R6"]["stops"][4]
   and "second fresh Windows test profile" not in RUNP["R6"]["stops"][4]
   and "cannot be confirmed" in RUNP["R6"]["stops"][4],
   "L1: the Windows run's set-up and stops (check 25: six stops, the sixth U1's API-key route check)")
h16b, p16b, _ = how_pass("R6-W16b")
ok(html.unescape(h16b).startswith("Cap CHF 0.30: if the check must be started again, the cap is raised a little first")
   and "win-money" not in h16b  # check 19, N2; check 23, S8 page[5]: the lead's How line
   and len(lines["R6-W16b"]["how"].split()) <= 35 and (I["R6-W16b"]["cost_usd"], I["R6-W16b"]["status"]) == (1.0, "draft"),
   "L1: R6-W16b's page line (35 words at most; USD 1.00, draft)")
ok("80% of CHF 12 is CHF 9.60" in plan["windows"]["facts"][4] and "CHF 0.30 for R6-W16b" in plan["windows"]["facts"][4],
   "L1: the Windows facts keep CHF 9.60 and give the first check's CHF 0.30")
# L2: R5c-16 tests the dialog: refusal, offer, nothing made, 'Open it' switches; no model call
h516, p516, li516 = how_pass("R5c-16")
ok("'Open it' in the dialog" in h516 and "creates nothing" in p516 and "'Open it' button switches to Book swap shelf" in p516
   and "The reply refuses" not in li516 and "type 'open it' in chat" not in I["R5c-16"]["method"]
   and "The reply refuses" not in I["R5c-16"]["bar"] and "no model money" in li516,
   "L2: R5c-16 checks the dialog's refusal, offer and 'Open it' (no chat step), at no model cost")
# L3: a yes never leaves fewer checks done than a no
ok("a yes never leaves fewer checks done than a no" in FB["if_yes"]["rule"] and "a yes never leaves fewer checks done than a no" in m205
   and "once fr-4's cap can be raised they run there before the hand-over" in FB["if_yes"]["rule"],
   "L3: if_yes.rule and R2-05: after a yes the not-tried checks wait for fr-4's raise and run there once it works")
# L4: the 80% words are judged where a task waits
for x in ("R2-05", "R2-06"):  # check 18, M2: R6-W16b now judges the Windows 80% words itself (section 9j)
    ok("The 80% words (R0-16 quotes them): if another task was ready when the line was passed, record what was seen; "
       "if none was, record 'no task waiting, no 80% words'; the month's form is judged in R6-W16b (R2-04 judges the "
       "project's form)." in I[x]["bar"]
       and "are judged here only if another task was ready" not in I[x]["bar"],  # check 21, P4
       f"L4: {x} judges the 80% words only if another task was ready, else records their absence")
ok("so that a second task is ready when the 80% line is passed" in I["R2-04"]["method"]
   and "with a second task ready when the line is passed" in I["R2-04"]["bar"]
   and (I["R2-04"]["cost_usd"], I["R2-04"]["cost_range"]) == (0.6, "0.3-0.9"),
   "L4: R2-04 makes a second task ready before Start and judges the 80% words; its cost is unchanged")
# L5: the expected case first
ok(all("If these two money checks run on the money-check profile, an empty one of their own (the expected way), and its "
       "raise fails, the 60-second check is recorded as not tried, without a question; "
       f'"{fb_title("R2-05")}" then fails, and that is reported as a finding.' in html.unescape(y)
       for y in fbl + ncl)  # check 23, S8 page[6]
   and "(the expected route), if R2-05's raise at its end cannot be confirmed" in I["R2-06"]["method"],
   "L5: the money-check sentence starts with the expected case (no question); R2-06 agrees")
# L6
ok("On route (i), on its fresh profile, raise it to CHF 40 less fr-4's month spend" in m205
   and "On route (ii), if the raise cannot be confirmed, no run moves to another profile on its own:" in m205,
   "L6a: R2-05's raise at the end, by route")
PUSHW = "the owner opens forerunner-sandbox's collaborators list on GitHub's web page (Settings -> Collaborators)"
ok(PUSHW in I["R0-06"]["method"] and PUSHW in I["R0-06"]["unsure"] and PUSHW in I["R6-22"]["unsure"]
   and LIVE16_JSON.count("R6-22 is recorded as not tried.") >= 3,
   "L6b: the push right is confirmed on GitHub's collaborators page if the free read cannot; else R6-22 is not tried")
h402, _, _ = how_pass("R4-02")
ok("with a yes to question 2, in your test repository" in h402 and len(lines["R4-02"]["how"].split()) <= 35,
   "L6c: R4-02's How names the question-2 variant (35 words at most)")
# L7
m010 = I["R0-10"]["method"]
# check 20, O4: live-8 and live-9 joined on the work branch (300fd2d7, CI green); R3a-02/03 run from a checkout of it;
# R3a-06's primary route (live-9, two parts and the combine, USD 5 cap) needs the container sandbox, else its fallback runs
ok(m010.startswith("Status (check 21): the live-3 count fix is done and accepted by an independent review")
   and "claude/nifty-knuth-f9udt0 at 300fd2d738ecd90852e6c7b413dcc7d74857f0c9" in m010 and "being joined" not in m010
   and (I["R0-10"]["status"], I["R0-10"]["never_cut"], I["R0-10"]["cost_usd"]) == ("firm", True, 0)
   and I["R3a-02"]["method"].startswith("Runs from a checkout of the work branch at 300fd2d7, where live-8 is (R0-10: "
                                        "live-8 passed its offline dry run, an independent review and a recheck")
   and "Use the same live-8 file, on the work branch at 300fd2d7 (CI run 50757368246 green) (R0-10)." in I["R3a-03"]["method"]
   and "FORERUNNER_LIVE8_S4=1" in I["R3a-03"]["method"]
   and "If the container sandbox cannot run, the fallback below runs." in I["R3a-06"]["method"]
   and "If live-9 is not on the work branch" not in I["R3a-06"]["method"] and "FORERUNNER_LIVE_RUN_CAP_USD=5" in I["R3a-06"]["method"]
   and [(I[x]["cost_usd"], I[x]["cost_range"]) for x in ("R3a-02", "R3a-03", "R3a-06")]
   == [(0.92, "0.6-1.4"), (0.62, "0.4-0.9"), (3.05, "1.5-5.0")]
   and [(lines[x]["cost_usd"]) for x in ("R3a-02", "R3a-03", "R3a-06")] == [0.92, 0.62, 3.05]
   and (RUNP["R3a"]["usd"], RUNP["R3a"]["stop_at_usd"], RUNP["R3a"]["usd_range"]) == (8.46, 12.69, "5.6-12.4"),
   "L7, N4, O4: R0-10's live-8/9 joined on the work branch; R3a-02/03 run from a checkout of it; "
   "R3a priced from the harness estimates (USD 8.46)")
# L8
ok("starts no new subscription task past 76% of that allowance" in I["R5c-23"]["unsure"] and "CHF 30.40" in I["R5c-23"]["unsure"],
   "L8: R5c-23 says the subscription share starts no new task past 76% of the allowance")
PLAIN_TEXT = re.sub(r"<[^>]+>", "\n", TEXT_ALL)  # one piece per element, then one per sentence
for sent in [x for chunk in PLAIN_TEXT.split("\n") for x in re.split(r"(?<=[.!?])\s+", chunk)]:
    if re.search(r"(?i)\bphone\b", sent):
        ok(not re.search(r"(CHF|USD)\s?\d", sent), f"L8: no sentence about the phone gives an amount ({sent[:80]})")
v17 = plan["verification"].get("v4_fix17", {})
ok(list(plan["verification"])[-11] == "v4_fix17" and list(v17.get("decisions", {})) == [f"L{k}" for k in range(1, 10)]
   and v17.get("r6_order", {}).get("after") == r6_ids, "verification.v4_fix17 is recorded, before v4_fix18 (check 24 to check 27: one place earlier each)")

vis_text_18 = html.unescape(re.sub(r"<[^>]+>", " ", re.sub(r"<style>.*?</style>", "", H, flags=re.S)))
# 9j. check 18's M1-M11
# M1: R2-04 sees the project's 80% words for sure, with no model call: an extra Start past the project's line
m204 = I["R2-04"]["method"]
# check 19, N1: the budget is reset to spending / 0.9 (rounded up to the centime) when the spending is not at 80-99% of
# it, so the quotes name 'CHF <the budget then set>'; neither the set nor the Start wakes the paused task
P80_LOG = ("'\"<task>\" did not start: no new task starts past 80% of the project's budget of CHF <the budget then set>; "
           "raise it in Settings.'")
P80_SENT = "'No new task started past 80% of the project's budget of CHF <the budget then set>: raise it in Settings.'"
ok("The 80% words for sure (check 19)" in m204 and "whichever of (a) or (b) came" in m204 and P80_LOG in m204
   and P80_SENT in m204 and "'Stopped at 80% of the project's budget'" in m204
   and "'Waits: the project's budget is past 80%'" in m204 and "POST /projects/:id/tasks and makes no model call" in m204
   and "set the budget to S divided by 0.9, rounded up to the centime" in m204
   and "The smallest spending for which this works is CHF 0.04 on Costs" in m204
   and "Neither the set nor this Start wakes the task paused at the project budget" in m204
   and "CHF 0.30;" not in P80_LOG
   and all(c in m204 for c in ("stop-words.ts:180-197", "stop-words.ts:170-172", "stop-words.ts:200-202",
                               "task-words.ts:1190-1192", "runner.ts:3532-3551", "budget-card.ts:572-594, :640-662",
                               "caps.ts:239-242", "compose.ts:2594-2597, :2620", "compose.ts:5581-5586")),
   "M1, N1: R2-04's method resets the budget if needed, then the extra Start past the project's 80% line, its words "
   "with their code, at no model cost")
ok("Then set 'Budget per session' to CHF 0.20 in Settings" in m204 and "'Preview and apply'" in m204
   and "set the budget per session to CHF 0.20' -> Yes" not in m204,
   "N9: R2-04's session budget is set in Settings, with no model call")
ok("'set the project budget to <amount> CHF' -> Yes (a fixed pattern, so no model call" in m204
   and "Chat: 'set the project budget to 0.30 CHF' -> Yes (a fixed pattern, so no model call)." in m204
   and "set this project's budget" not in m204,
   "M1, M11: R2-04's budget lines in chat use the words a fixed pattern understands (no model call)")
b204 = I["R2-04"]["bar"]
ok("In both outcomes the 80% words are judged here (check 19)" in b204 and P80_LOG.strip("'") in b204
   and "With a spending below CHF 0.04 no budget allows this: '80% words not seen' is recorded" in b204
   and P80_SENT.strip("'") in b204 and "0 ledger rows from that Start" in b204
   and (I["R2-04"]["cost_usd"], I["R2-04"]["cost_range"]) == (0.6, "0.3-0.9"),
   "M1: R2-04's bar judges the 80% words in both outcomes; its cost is unchanged")
J20 = "(R2-04 judges the project's form of these words; the month's form is judged only in R6-W16b)"  # check 20, O5 (b)
J21 = "the month's form is judged in R6-W16b (R2-04 judges the project's form)"  # check 21, P4
for x in ("R2-05", "R2-06", "R6-W16b"):
    ok((J20 if x == "R6-W16b" else J21) in I[x]["bar"] and "(R2-04 judges those words)" not in I[x]["bar"],
       f"M1, O5 (b), P4: {x}'s bar says R2-04 judges the project's form and R6-W16b the month's")
h204, p204, li204 = how_pass("R2-04")
ok("once it stops, reset the budget so spending is 80–99% of it, if needed; Start; cancel its tasks; session budget "
   "CHF 0.20, a bigger task." in h204  # check 20, O3
   and "if the spending allows it (at least CHF 0.04), another Start runs nothing, showing the 80% words" in p204
   and len(lines["R2-04"]["how"].split()) <= 35 and len(lines["R2-04"]["pass"].split()) <= 35,
   "M1, P5: R2-04's page line: if the spending allows it, another Start runs nothing and shows the 80% words (35 words "
   "at most each)")
ROW80 = cov_after["At 80% of a cap or budget, no new task starts and the app says so"]
ok(len(ROW80["how"].split()) <= 30 and "the month's words show only on your PC, and not at all if money runs short" in
   ROW80["how"],
   "M1, M2, O5 (b): the 80% row's how stays true and says once that the month's words show only on the PC")
# M2: R6-W16b: a second small task before the first Start; a Start past the month's line before the raise; cancel; raise
w16b_m = I["R6-W16b"]["method"]
SMALL = "Write win-notes.txt: three lines on what a calendar file is"
M80_SENT = ("No new task started past 80% of this month's cap of CHF <the cap then set>: raise it in Settings, or wait "
            "for next month.")  # check 19, N2
k_add, k_start1 = w16b_m.find("Then add a second small task"), w16b_m.find("Press Start session.")
k_80, k_cancel, k_raise = (w16b_m.find("Then, before the raise to CHF 12, the month's 80% words (check 20, in R2-04's "
                                       "relative form"),
                           w16b_m.find("Then cancel the small task"),
                           w16b_m.find("Then raise the cap to CHF 12 in Settings"))
ok(0 < k_add < k_start1 < k_80 < k_cancel < k_raise and SMALL in w16b_m and "'Priority' set to Low" in w16b_m
   and ('"' + SMALL + '" did not start: no new task starts past 80% of this month\'s cap of CHF <the cap then set>; raise '
        "it in Settings, or wait for next month.") in w16b_m and M80_SENT in w16b_m
   and "The paused research task stays paused" in w16b_m and "budget-card.ts:572-594" in w16b_m
   and "S divided by 0.9, rounded up to the centime" in w16b_m and "'Confirm on this device'" in w16b_m
   and "no 65 s wait is needed" in w16b_m and "The raise to CHF 12 still wakes it" in w16b_m
   and "start-gate.ts:374" in w16b_m and "Press Start: the task goes on and ends Done." in w16b_m,
   "M2: R6-W16b adds the small task before the first Start, the Start past the month's line before the raise, the "
   "cancel, then the raise that wakes the paused task")
ok("The 80% words on Windows are judged here (check 20, in R2-04's relative form)" in I["R6-W16b"]["bar"]
   and M80_SENT in I["R6-W16b"]["bar"]
   and ("If Costs then does not show the spend at 80-99% of the cap (a spend below CHF 0.04 among the cases), the "
        "second Start is not pressed") in I["R6-W16b"]["bar"]  # check 22, Q4: an unconfirmed raise has its own rule
   and ("0 ledger rows after the pause of the run that is judged (after a restart, the new task's pause) and before the "
        "raise to CHF 12, in every branch of the cap's reset;") in I["R6-W16b"]["bar"]
   and "the paused research task stays paused until the raise" in I["R6-W16b"]["bar"]
   and (I["R6-W16b"]["cost_usd"], I["R6-W16b"]["status"]) == (1.0, "draft"),
   "M2: R6-W16b's bar judges the Windows 80% words; cost unchanged")
ok("Start the second task only at 80–99%; raise to CHF 12" in html.unescape(h16b)  # check 23, S8 page[5]: the lead's
   and "Start again" not in html.unescape(h16b)  # words; one meaning of 'start again' on the page
   and "any second Start runs nothing, with the 80% words" in html.unescape(p16b)
   and len(lines["R6-W16b"]["pass"].split()) <= lim27("R6-W16b", "pass")  # check 27: 60 (W3)
   and ("nothing spent from the judged pause (if the check was started again, the new task's) to the raise"  # check 24, T9
        in html.unescape(p16b))
   and html.unescape(h16b).endswith("Any unconfirmed raise: I stop and ask.")
   and len(lines["R6-W16b"]["how"].split()) <= 35,
   "M2, N2, O1, Q4: R6-W16b's page line names the reset, the condition for the second Start, the raise, the judged "
   "pause and the one rule for an unconfirmed raise")
# check 20, O1: no fixed-figure month-cap test is left in R6-W16b; the relative form holds in every branch
W16B_ALL = " ".join(I["R6-W16b"][k] for k in ("method", "bar", "evidence", "unsure")) + " " + h16b + " " + p16b
for bad in ("below CHF 0.24", "(80% of CHF 0.30)", "at or past CHF 0.30", "from CHF 0.30", "From CHF 0.30",
            "Below CHF 0.30", "below CHF 0.30", "keeps the cap of CHF 0.30", "stays at CHF 0.30"):
    ok(bad not in W16B_ALL, f"O1: no fixed-figure month-cap test '{bad}' in R6-W16b")
ok("the spend plus CHF 0.30, or the spend plus CHF 0.40" in w16b_m and "Then read Costs again." in w16b_m
   and "do not press Start: record 'Windows 80% words not seen'" in w16b_m
   and "In every one of these branches nothing is spent between the pause and the raise to CHF 12" in w16b_m
   and "(the cap stays as it was last set, about all of it spent)" in w16b_m
   and "this is a lowering, one Yes" in w16b_m and "it is a raise, high risk" in w16b_m,
   "O1, O5 (a): R6-W16b resets in R2-04's relative form, reads Costs again, presses the second Start only at 80-99%, "
   "and the stop-and-ask names the cap as last set")
# M3: the Windows setup check's home2 route
w02 = I["R6-W02"]
ok("forerunner-step4b if the second Windows test profile was made" in w02["bar"]
   and "over C:\\FrTest\\home, and over C:\\FrTest\\home2 too on that route" in w02["bar"]
   and '"C:\\FrTest\\home\\*" "C:\\FrTest\\home2\\*"' in w02["method"] and "forerunner-step4b" in w02["method"],
   "M3: R6-W02's bar and method add the home2 route (names only; findstr over both folders)")
_, p02, _ = how_pass("R6-W02")
ok("each test profile" in p02 and len(lines["R6-W02"]["pass"].split()) <= 35, "M3: R6-W02's page line covers each test profile")
# M4: a line above the monthly-cap check on Windows says the key and token are typed first
PRE_W16B = pr["before_check"]["R6-W16b"]
ok(list(pr["before_check"]) == ["R6-W16b"] and PRE_W16B.startswith("First you type the Claude API key and the test token")
   and f'"{fb_title("R6-W02")}"' in PRE_W16B and len(PRE_W16B.split()) <= 35 and not ID_RX.search(PRE_W16B),
   "M4: the typing step has its own line (35 words at most), naming the Windows setup check by title")
pre_m = re.search(r'<li class="pre"><p>([^<]*)</p></li><li class="it"><div class="ith">(?:(?!<li class="it">).)*?'
                  r'<span class="ref">ref R6-W16b</span>', r6_block, re.S)
ok(pre_m is not None and html.unescape(pre_m.group(1)) == PRE_W16B and H.count('<li class="pre">') == 1,
   "M4: that line sits just above the monthly-cap check in the Windows run's section, and nowhere else")
# M5: if the monthly-cap check is cut for money, CHF 12 from the start
CUT12 = "If that check was cut for money, set CHF 12 here instead."
clicks_a = next(o for o in plan["windows"]["options"] if o["id"] == "A")["owner_clicks"]
ok(clicks_a[5].endswith(CUT12 + ")") and len(clicks_a) == 12 and "if R6-W16b is cut for money, the cap is set to CHF 12 instead "
   "(route A's click 6)" in RUNP["R6"]["setup"] and "or set to CHF 12 at the start if R6-W16b is cut for money"
   in plan["windows"]["facts"][4], "M5: route A's click 6, the Windows run's set-up and the facts agree on CHF 12 if cut")
ok(CUT12 in TEXT_ALL and "If that check was cut for money, the cap is set to CHF 12 at the start instead." in box,
   "M5: the page's click 6 and money rule say so")
# M6: the Windows stop-and-ask: yes, no, the free checks either way; question 1's sentence
st4 = RUNP["R6"]["stops"][4]
for src_, txt_, yes_ in (("runs[R6].stops[4]", st4, "he types the key and the test token once more, in the second Windows "
                                                     "test profile"),
                         ("windows.facts[7]", plan["windows"]["facts"][7], "he types the key and the test token once more, in "
                                                                           "the second Windows test profile"),
                         ("R6-W16b's method", w16b_m, "the key and the test token typed once more by the owner in its setup "
                                                      "assistant")):
    ok(yes_ in txt_ and "second, shorter window" in txt_ and "fixed build installed" in txt_ and "either way" in txt_,
       f"M6: {src_} says what a yes and a no mean, and that the free Windows checks run either way")
Q1_SENT = "If a Windows fix is needed, re-checking it needs a second, shorter window at your PC."
ok(Q1_SENT in QBY["Q1"]["why"] and Q1_SENT in TEXT_ALL
   and "re-checking it needs a second, shorter window" in next(q for q in plan["questions"] if q["id"] == "Q1")["why"],
   "M6: question 1 says a Windows fix needs a second, shorter window")
# M7: the never-cut Windows line
WIN_NCL = (f'If the Windows raise fails and you say no, the never-cut check "{fb_title("R6-W16")}" and the paid step of the '
           f'Windows setup check, "{fb_title("R6-W02")}", also wait for the fix, and are reported as not tried if the fix '
           "comes too late; with a yes, they run on the second Windows test profile."
           # check 24, T8: absent Docker means nothing is installed and the Docker checks are not tried
           f' If Docker Desktop is not on your PC, nothing is installed for it: the never-cut check "{fb_title("R6-W08")}" '
           "and the other Docker checks are reported as not tried.")
fbw = re.findall(r'<p class="fbw">([^<]*)</p>', must)
ok(fb_title("R6-W16") == "A task's own budget stops work midway on Windows, as on Linux" and I["R6-W16"]["never_cut"]
   and I["R6-W02"]["never_cut"] and [html.unescape(x) for x in fbw] == [WIN_NCL],
   "M7 (check 24, T8: with the absent-Docker sentence): one Windows line under 'Checks that are never cut'")
ok(H.count('<p class="fbw">') == 1, "M7: the Windows never-cut line appears once")
# M8, N7, O4 (check 20): every fix status the same wherever it is given; R0-17 done (pushed, checked, installed); R0-10's
# added test kits accepted and joined
FIXST = {"R0-10": "done; the two added test kits are accepted by an independent review and a recheck and are joined",
         "R0-15": "done and accepted by an independent review", "R0-16": "done and accepted by an independent review",
         "R0-17": "done: pushed, checked on Linux and Windows and installed here"}
pf_ = {f["id"]: f for f in load("owner/plain-fixes.json")}
for x_, st_ in FIXST.items():
    f_ = next(f for f in plan["pre_step4_fixes"] if f["id"] == x_)
    ok(f_["status"] == st_ and st_ in pf_[x_]["why"], f"M8, N7: {x_}'s status '{st_}' in the fixes list and the plain card")
    if x_ in ("R0-15", "R0-16"):
        ok(st_ in f_["why"] and st_ in I[x_]["method"] and st_ in lines[x_]["how"],
           f"M8: {x_}'s status in the fixes list's why, the plan item and the owner line")
ok("accepted by an independent review and a recheck, and joined." in lines["R0-10"]["how"]
   and lines["R0-17"]["how"].startswith("Done: ") and "that build is installed on Linux" in lines["R0-17"]["how"]
   and I["R0-17"]["method"].startswith("Status (check 19): done: ") and I["R0-10"]["method"].startswith("Status (check 21): ")
   and "being joined" not in LIVE16_JSON and "being joined" not in TEXT_ALL
   and not any("being joined" in json.dumps(load(n_), ensure_ascii=False) for n_ in
               ("owner/plain-fixes.json", "owner/plain-questions.json", "owner/coverage.json", "owner/plain-runs.json")),
   "N7, O4: R0-10's and R0-17's owner lines and plan items say done (R0-10's added kits joined); no 'being joined' left")
FIXSEC = html.unescape(H[H.find('Fixes before step 4'):H.find('What gets tested, area by')])
ok(all(st_ in FIXSEC for st_ in FIXST.values()) and FIXSEC.count("done and accepted by an independent review") >= 2
   and "being joined and checked now" not in FIXSEC,
   "M8: the page's fix cards give each fix's status")
for bad in ("re-read at the join", "accepted, joined in R0-17", "(the fix was accepted by an independent review)",
            "the fix passed an independent review", "The fix, accepted by an independent review,"):
    ok(bad not in LIVE16_JSON and bad not in TEXT_ALL, f"M8: no '{bad}'")
ok(LIVE16_JSON.count("joined in the step 4 build") >= 4, "M8: 'joined in the step 4 build' replaces 're-read at the join'")
# M9: route (ii)-only text marked
REH20 = "only if R2-04's second Start, past the project's 80% line, still runs a task"  # check 20, O2
ok(("on route (ii) only (" + REH20 + "; the month's and the project's 80% lines go through one check before each queued "
    "task, runner.ts:3532-3551 and compose.ts:2601-2629, which says it cannot), where they run on fr-4, the cap is raised "
    "back to CHF 40 through Settings") in RUNP["R2"]["setup"]
   and ("on route (ii) only, which applies " + REH20 + ";") in RUNP["R2"]["stops"][2]
   and not re.search(r"R0-0[46]'s rehearsal", LIVE16_JSON),
   "M9, O2: R2's set-up and stop mark the raise back as route (ii) only, which applies only if R2-04's second Start runs "
   "a task; no rehearsal trigger is left")
ok("On route (i), the expected one, where R2-05 runs on its own fresh profile, a raise there that cannot be confirmed fails "
   "R2-05, and R2-06 is recorded as not tried, with no question" in RUNP["R2"]["stops"][2],
   "M9: R2's stop gives the route (i) case (not tried, no question)")
ok(("Variant A only. On route (ii) (" + REH20 + ": the month's and the project's 80% lines go through one check before "
     "each queued task, packages/runtime/src/session/runner.ts:3532-3551 with packages/runtime/src/daemon/compose.ts:"
     "2601-2629, so a project past its line that still starts a task means the month's line would fail the same way, and "
     "the code says neither can), on the Book swap shelf project on fr-4") in m205
   and "If that Start runs a task instead, record it: it fails this bar, and it is what sends R2-05 to route (ii)" in m204 and "in the app-made project 'swap-money'"
   in m205 and "(on route (i), in 'swap-money', the file ics-more.md)" in m205
   and "fr-4b" not in m205.split("Verification 20 Dec")[1], "M9: R2-05's Variant A names both routes' project and file")
# M10
R3A = ("R3a-01 starts from that commit; R3a-02 and R3a-03 also need the live-8 files, joined at 300fd2d7 with "
       "their offline dry run and review done")  # check 21, P4
ok(R3A in I["R0-10"]["method"] and "R3a-01 on the joined R0-10 fix; R3a-02, R3a-03 and R3a-06's primary route on the live-8 "
   "and live-9 files, run from /home/user/Forerunner at 300fd2d7 (R3a-01's start check); R3a-06 first starts a private "
   "Docker daemon "
   "with the runner image" in T["calendar"] and "once merge/s4-live8 is pushed" not in T["calendar"]
   and "If R0-17 is not green by paid day 2" not in T["calendar"],
   "M10a, N7: R0-10 and the calendar say what R3a-01, R3a-02/03 and R3a-06 start from")
ok(I["R5c-23"]["unsure"].count("The allowance is read in Settings before the run.") == 1, "M10b: R5c-23 reads the allowance first")
rev_ = load("owner/revise-summary.json")
with open(os.path.join(P, "gen_page.py")) as fh:
    gp_src = fh.read()
ok("revise-summary" not in gp_src and rev_ == load("owner/revise-summary.raw.json")
   and close(rev_["totals"]["planned_usd"], T["planned_usd"]) and rev_["calendar"] == T["calendar"],
   "M10d: the page no longer reads revise-summary, whose totals and calendar now match the plan")
ok("All three were fixed the usual way: a failing test first, an independent review, every test suite, then GitHub's "
   "checks. The new build passed those checks on Linux and Windows and is installed here." in FIXSEC
   and "when your two tokens are in place and you have said go," not in FIXSEC,
   "N8: the fixes intro says all three were fixed and the new build is installed (M10e's 'not ready' case is gone)")
for name_ in ("the money-check profile", "the spare test profile", "the subscription test profile",
              "the second Windows test profile"):
    ok(name_ in TEXT_ALL, f"M10f: the page names '{name_}'")
for bad in ("fresh test profile", "own fresh profile", "fresh profile", "second fresh Windows"):
    ok(bad not in vis_text_18, f"M10f: no '{bad}' on the page")
q9_ = QBY["Q9"]
q9_txt = json.dumps(q9_, ensure_ascii=False)
ok(all(w in q9_txt for w in ("forerunner-step4nogit", "forerunner-step4b if a second Windows test profile is made",
                             "C:\\\\FrTest\\\\home2 inside it if a second Windows test profile is made"))
   and "forerunner-step4nogit" in TEXT_ALL and "C:\\FrTest\\home2" in TEXT_ALL,
   "M10g: the Changes-on-your-PC question lists forerunner-step4nogit, forerunner-step4b and C:\\FrTest\\home2")
v18 = plan["verification"].get("v4_fix18", {})
ok(list(plan["verification"])[-10] == "v4_fix18" and list(v18.get("decisions", {})) == [f"M{k}" for k in range(1, 12)]
   and v18.get("m1_code") and v18.get("m2_code") and v18.get("m8_code"), "verification.v4_fix18 is recorded, before v4_fix19 (check 24 to check 27: one place earlier each)")

# 10. words and codes that must not appear (visible text; the small grey refs are the only place for plan ids)
body = re.sub(r"<style>.*?</style>", "", H, flags=re.S)
text = html.unescape(body)
for bad in ("S-CHAT", "S-BENCH-GH", "the owner's PC", "(never cut)", "built from", "plan.v4.json",
            "critic version 1.7.0", "project-manager version 1.2.0", "MCP server", "tested only if money allows",
            "Only if money allows", "FORERUNNER_HOME", "about 57 hours", "43 hours",
            # check 9
            "needed only if something fails", "re-runs after fixes", "If money allows,", "Steps 1-12 as written",
            "Skills for this run", "dark mode and keyboard shortcuts", "Hosted Windows runners", "workflow file",
            # check 10
            "Readiness (no model money)", "two skills of its own", "new runs list no skill", "Last on Windows",
            "both folder tricks",
            # check 11
            "spend ledgers", "Anthropic key", "Windows' own safe", "planner calibration", "the re-checks and",
            "writer and marketing", "science evaluator", "Claude key",
            # check 12
            "spending log", "fr-4b", "(in part)", "forerunner-sandbox token", "test GitHub token",
            # check 13, 14
            "fr-4c", "shelf-c", "shelf-q", "raised back on this computer",
            # check 15
            "would leave these not tried", "the checks that use no model", "permissions.push",
            # check 16
            "start nothing new", "words change to match", "or the words change", "with only its Settings step."):
    ok(bad not in text, f"no '{bad}'")
for bad in ("test harness", "harness", "pretend GitHub", "GitHub stand-in", "stand-in GitHub", "doctor", "subst",
            "nest a git", "git filter", "inner git", "an own commit"):
    ok(bad.lower() not in text.lower(), f"no '{bad}' (any case)")
vis = re.sub(r'<span class="ref">ref [^<]*</span>', "", body)
vis = re.sub(r'\s(?:id|href|class|style|x|y|dy|x1|x2|y1|y2|width|height|viewBox|text-anchor|role|content|name|rel|crossorigin)="[^"]*"', "", vis)
vis_text = html.unescape(re.sub(r"<[^>]+>", " \n ", vis))
ok(vis_text.count("critic") == 1 and "'Monthly critic calibration'" in vis_text, "D11: 'critic' only once, as the app's label 'Monthly critic calibration'")
codes = re.findall(r"\b(?:R\d[a-c]?-W?\d+[a-z]?|R\d[a-c]?|W-\d+|Q\d+|CAL-\w+|S4-\d+|U-\d+|L-\d+|X-\d+|NR-\d+)\b", vis_text)
ok(not codes, f"D12: no internal code outside the grey refs (found {codes[:5]})")

# 9k. check 19's N1-N12 (page and owner files)
v19 = plan["verification"].get("v4_fix19", {})
ok(list(plan["verification"])[-9] == "v4_fix19" and list(v19.get("decisions", {})) == [f"N{k}" for k in range(1, 13)]
   and all(v19.get(k) for k in ("n1_code", "n2_code", "n3_code", "n4_code", "n9_code", "n11_code")),
   "verification.v4_fix19 is recorded, before v4_fix20, with its code lists (check 24 to check 27: one place earlier each)")
ok({x: I[x]["cost_usd"] for x in ("R2-04", "R6-W16b")} == {"R2-04": 0.6, "R6-W16b": 1.0}
   and close(T["planned_usd"] - 42.22, 0.47 + 0.32 + 1.05 + 0.35 + 2 * 0.12),
   "N1, N2, N9 add no model call (R2-04 and R6-W16b keep their cost); N4 moved the total +1.84 and check 24 +0.59 "
   "(T4: R3b-08's 0.35 now planned; T5: two first runs at 0.12)")
run3a = re.search(r'<details class="run" id="run-R3a">(.*?)</details>', H, re.S)
ok(run3a is not None and "8.46" in run3a.group(1) and "6.62" not in run3a.group(1), "N4: run R3a shows USD 8.46 on the page")
ok("were joined into one new build, checked on Linux and Windows and installed here. A first start of that build passed "
   "its smoke check." in html.unescape(H) and "test profile" in QBY["Q13"]["default"]
   and "token profile" not in QBY["Q13"]["default"],
   "N8: the R0 run's plain words say the fixes are joined, checked and installed; question 13 says 'test profile'")
for bad in ("being joined and checked now", "12 h of them already done", "12 hours of them already done",
            "R0-17's 2.5 h is in progress", "If the new build is not ready", "CHF <the", "037648c9", "fr-4smoke",
            "live-8", "live-9", "merge/s4"):
    ok(bad not in TEXT_ALL, f"N7, N8: no '{bad}' on the page")
for name_, obj_ in (("coverage", cov), ("plain-questions", pq), ("plain-runs", pr), ("items", lines)):
    ok(not re.search(r"\b(2[1-9]|3[01]) Dec\b", json.dumps(obj_, ensure_ascii=False)), f"N7: no date from 21 Dec on in {name_}")

# 9l. check 20's O1-O5 (page and owner files)
v20 = plan["verification"].get("v4_fix20", {})
ok(list(plan["verification"])[-8] == "v4_fix20" and list(v20.get("decisions", {})) == [f"O{k}" for k in range(1, 6)]
   and all(v20.get(k) for k in ("o1_code", "o2_code", "o3_code", "o5d_code")) and v20.get("applied"),
   "verification.v4_fix20 is recorded, before check 21's, with its code lists (check 24 to check 27: one place earlier each)")
ok(close(T["planned_usd"], 44.65) and close(T["conditional_usd"], 1.2) and close(T["retry_allowance_usd"], 5.0)
   and close(T["planned_plus_reserve_usd"], 65.85) and {x: I[x]["cost_usd"] for x in ("R2-04", "R6-W16b")}
   == {"R2-04": 0.6, "R6-W16b": 1.0},
   "O1, O3 add no model call (R2-04 and R6-W16b keep their cost); totals are check 24's (planned 44.65, conditional "
   "1.20, retries 5.00, bar end 65.85)")
ok(plan["commit"].startswith("037648c9") and plan["desktop_run"] == "50743590258" and plan["ci_run"] == "50743590269"
   and "else a08c9618" not in LIVE16_JSON and "cancelled in R7-03" not in LIVE16_JSON
   and "after R1's lines on a08c9618" not in LIVE16_JSON,
   "O4, O3: the plan names the step 4 app build; no 'else a08c9618' branch; no 'cancelled in R7-03'")
h001, p001, _ = how_pass("R0-01")
ok(h001.startswith("Done on Linux: the installed app is proven to be the tested build")
   and "fetch the Windows installer of that build" not in h001 and len(lines["R0-01"]["how"].split()) <= 35
   and I["R0-01"]["method"].startswith("Status (check 21): done on 21 Dec, 09:13-09:26 UTC"),
   "O4, P2: R0-01's page line says it is done (check 21)")
ok(TEXT_ALL.count("the month&#x27;s words show only on your PC, and not at all if money runs short") +
   TEXT_ALL.count("the month's words show only on your PC, and not at all if money runs short") == 1
   and "the month's words show only on your PC, unless money runs short" not in html.unescape(TEXT_ALL),
   "O5 (b), P5: the page says once that the month's 80% words are seen only on the PC, and not at all if money runs short")
ok(H.count("44.75 h of runs plus 14.5 h of fixes, already done before the runs") == 1
   and "14.5 hours of fixes, already done before the runs, plus" in html.unescape(H) and "being joined" not in H
   and "all done before the runs" not in H,
   "O4, P5: the page header and question 10 say 'already done before the runs'")
for bad in ("300fd2d7", "a08c9618", "nifty-knuth", "50743590258", "50757368246", "Only if the rehearsal shows"):
    ok(bad not in TEXT_ALL, f"O4, O2: no '{bad}' on the page")

# 9m. check 21's P1-P6 (page and owner files)
v21 = plan["verification"].get("v4_fix21", {})
ok(list(plan["verification"])[-7] == "v4_fix21" and list(v21.get("decisions", {})) == [f"P{k}" for k in range(1, 7)]
   and all(v21.get(k) for k in ("p1_code", "p2_code", "p3_code", "p6_code")) and v21.get("applied"),
   "verification.v4_fix21 is recorded, before check 22's, with its code lists (check 24 to check 27: one place earlier each)")
ok(close(T["planned_usd"], 44.65) and close(T["conditional_usd"], 1.2) and close(T["optional_usd"], 3.35)
   and close(T["optional_conditional_usd"], 0.0) and close(T["retry_allowance_usd"], 5.0)
   and close(T["planned_plus_reserve_usd"], 65.85) and close(T["margin_usd"], 7.15)
   and close(T["margin_to_outer_bound_usd"], 28.95),
   "P1-P6 change no cost; totals are check 24's: planned 44.65, conditional 1.20, optional 3.35, retries 5.00, bar end "
   "65.85, margins 7.15 and 28.95")
# P1: R3a-01 names the HEAD check for 300fd2d7 (the plan only: no commit on the page)
m3a1 = I["R3a-01"]["method"]
ok(m3a1.startswith("Start condition (check 22): R3a's start check runs once, before R3a-01's first call")
   and "`git -C /home/user/Forerunner rev-parse HEAD` must print 300fd2d738ecd90852e6c7b413dcc7d74857f0c9" in m3a1
   and "`git -C /home/user/Forerunner status --porcelain` must print nothing" in m3a1
   and "else R3a stops before any call" in m3a1
   and all("cd /home/user/Forerunner" in I[x]["method"] for x in ("R3a-01", "R3a-02", "R3a-06"))
   and "300fd2d738ecd90852e6c7b413dcc7d74857f0c9" in RUNP["R3a"]["setup"]
   and "git -C /home/user/Forerunner rev-parse HEAD prints" in RUNP["R3a"]["setup"]
   and "after R0-10's fix (the live-3" not in RUNP["R3a"]["setup"],
   "P1, Q1: R3a-01's start condition checks HEAD = 300fd2d7 and a clean status before the first call; R3a's set-up names it")
ok("14 test files passed and 6 skipped (20), 106 tests passed and 25 skipped (131), exit 0" in I["R0-10"]["method"]
   and "r0-10-main-checkout-094149.log" in I["R0-10"]["method"],
   "P1: R0-10's status records the main checkout's install and offline live suite on 21 Dec")
# P2: R0-01, R0-03 and R0-11 show as done; R0-01 asks for no fr doctor and names its one known note
for x in ("R0-01", "R0-03", "R0-11"):
    hx, px, _ = how_pass(x)
    DONE_W24 = "Part done: " if x in ("R0-03", "R0-11") else "Done"  # check 24, T9: R0-03 and R0-11 are part done
    ok(html.unescape(hx) == lines[x]["how"] and lines[x]["how"].startswith(DONE_W24),
       f"P2 (check 24): {x}'s page line starts '{DONE_W24.strip()}'")
    ok(I[x]["status"] == "firm" and lines[x]["status"] == "firm" and I[x]["method"].startswith("Status (check 21): ")
       and " done on 21 Dec" in I[x]["method"].split("\n\n")[0], f"P2: {x} is marked done (status firm, method status)")
h001_, p001_, li001_ = how_pass("R0-01")
ok("doctor" not in li001_ and "health check" not in html.unescape(li001_)
   and "doctor" not in I["R0-01"]["bar"] + I["R0-01"]["evidence"]
   and I["R0-01"]["method"].count("fr doctor") == 1 and "fr doctor is no longer part of R0-01" in I["R0-01"]["method"],
   "P2: no live text asks for fr doctor in R0-01's bar, steps or page line")
ok("voice folder" in html.unescape(p001_) and "known fault" in html.unescape(p001_)
   and len(lines["R0-01"]["pass"].split()) <= 35 and "S4-F2" not in li001_
   and "its one note is the known voice-folder wording (S4-F2), a finding for the fix phase" in I["R0-01"]["bar"]
   and "the purge and reinstall were not redone, because the installed files are proven identical" in I["R0-01"]["method"],
   "P2: R0-01's pass line names the one known note in plain words; its bar names S4-F2; the purge was not redone")
ok("--headless=new --no-sandbox --remote-debugging-port=9333" in I["R0-03"]["method"]
   and "--no-sandbox because Chromium runs as root here" in I["R0-03"]["method"]
   and "not from a new worktree under /tmp/frbench/step4/src" in I["R0-03"]["method"],
   "P2: R0-03 carries --no-sandbox and records the build from the clean checkout")
ok("key-shaped" in I["R0-11"]["method"] and "key-shaped pattern" in I["R0-11"]["bar"]
   and "The scan for real keys finds 0 files before every backup." in html.unescape(how_pass("R0-11")[1]),
   "P2: R0-11's secret scan can reach 0 files (key-shaped pattern, or the app's own UI bundle copies skipped)")
# P3 (check 22, Q4: an unconfirmed raise follows the one rule): R6-W16b's restart
w16 = I["R6-W16b"]["method"]
ok("Setting the spend plus CHF 0.40 is a raise and asks 'Confirm on this device'" in w16
   and "If it cannot be confirmed, the one rule for a raise of the cap that cannot be confirmed (the last paragraph, "
       "check 22) applies." in w16
   and "make a new task with the same text; the cancelled one stays cancelled" in w16
   and "cancel and start again at spend plus CHF 0.40" not in w16
   and "not run, not failed" not in w16 + I["R6-W16b"]["bar"],
   "P3, Q4: R6-W16b's restart is a raise with 'Confirm on this device', the one rule if not confirmed, and a new task")
# P4: R0-17, R0-10
ok("n/a: installed before any run on fr-4" in I["R0-17"]["bar"] and "n/a: installed before any run on fr-4" in
   I["R0-17"]["evidence"] and "the artifact digests and the three installer sha256 values R0-01 records" in I["R0-17"]["bar"]
   and "existing projects and spending records are unchanged" not in lines["R0-17"]["pass"]
   and not any(w in I["R0-10"]["bar"] + I["R0-10"]["method"] + lines["R0-10"]["pass"]
               for w in ("if built", "if written", "fix/s4-live8")),
   "P4: R0-17's n/a clause and R0-01 wording; R0-10 says joined at 300fd2d7 with the dry run and review done")
# P5: the Run 1 plain line, the install row, the 80% row, R2-04's pass, the done hours
ok(plain_r0.startswith("Check the installed build on Linux (already proven to be the right one),")
   and "Install the tested build on Linux" not in TEXT_ALL,
   "P5: the Run 1 plain line starts 'Check the installed build on Linux'")
ok(cov_after[INSTALL_ROW]["how"] in TEXT_ALL and "health check" not in cov_after[INSTALL_ROW]["how"],
   "P5: the install row's how is on the page and names no health check")
ok(len(cov_after[ROW80_NEW]["how"].split()) <= 30 and len(lines["R2-04"]["pass"].split()) <= 35,
   "P5: the 80% row's how (30 words at most) and R2-04's pass (35 at most)")
# owner words: no internal codes, commit hashes or banned words in the lines changed this round
for x in ("R0-01", "R0-03", "R0-10", "R0-11", "R0-17", "R2-04"):
    for k in ("how", "pass"):
        s_ = lines[x][k]
        ok(not ID_RX.search(s_) and not any(b in s_.lower() for b in ("doctor", "harness", "pretend", "fr-4smoke",
                                                                      "037648c9", "300fd2d7", "s4-f2")),
           f"P2-P5: {x}'s {k} is plain (no code, commit or banned word)")
for bad in ("fr doctor", "S4-F2", "--no-sandbox", "rev-parse", "300fd2d7", "037648c9"):
    ok(bad not in TEXT_ALL, f"P1-P6: no '{bad}' on the page")

# 9n. check 22's Q1-Q8 (plan, owner files and page)
v22 = plan["verification"].get("v4_fix22", {})
ok(list(plan["verification"])[-6] == "v4_fix22" and list(v22.get("decisions", {})) == [f"Q{k}" for k in range(1, 9)]
   and all(v22.get(k) for k in ("q1_code", "q2_code", "q3_code", "q4_code", "q5_q6_code", "q7_code", "q8_code"))
   and v22.get("applied") and v22.get("totals", "").startswith("unchanged: planned 44.06"),
   "verification.v4_fix22 is recorded, before v4_fix23, with its code lists (check 24 to check 27: one place earlier each)")
ok(close(T["planned_usd"], 44.65) and close(T["conditional_usd"], 1.2) and close(T["optional_usd"], 3.35)
   and close(T["optional_conditional_usd"], 0.0) and close(T["retry_allowance_usd"], 5.0)
   and close(T["planned_plus_reserve_usd"], 65.85) and close(T["margin_usd"], 7.15)
   and close(T["margin_to_outer_bound_usd"], 28.95),
   "Q1-Q8 change no cost; totals are check 24's: planned 44.65, conditional 1.20, optional 3.35, retries 5.00, bar end "
   "65.85, margins 7.15 and 28.95")
LIVE22 = json.dumps({k: v for k, v in plan.items() if k not in ("verification", "changes_after_review")},
                    ensure_ascii=False)
OWN22 = json.dumps([cov, list(lines.values()), pq, pr], ensure_ascii=False)
# Q1: R3a's start check runs once; later calls allow only ' M tests/live/spend.json'
LATER = "before each later R3a call, `git -C /home/user/Forerunner status --porcelain` may print only ' M tests/live/spend.json'"
ok(m3a1.count("R3a's start check runs once, before R3a-01's first call") == 1 and LATER in m3a1
   and LATER in RUNP["R3a"]["setup"] and "R3a-01's start check, run once before R3a-01's first call" in RUNP["R3a"]["setup"]
   and "a fix commit recorded under R3a's stop rule" in m3a1
   and all("must print nothing" not in I[x]["method"] for x in ("R3a-02", "R3a-03", "R3a-06")),
   "Q1: R3a's start check runs once, before R3a-01's first call; before later calls only ' M tests/live/spend.json' may show")
# Q2 and Q3: both R2-05 restarts and R6-W16b's restart name Stop now, a cancel and a new task with the same text
m205 = I["R2-05"]["method"]
ok("start again as the restart in the source steps below says (check 22: R6-W16b's steps" in m205
   and m205.count("(4) make a new task with the same text") == 1 and "(2) cancel that task" in m205
   and "(1) if the session still runs, press Stop now" in m205 and "to that spend plus CHF 0.40" in m205
   and "cancel the run, wait 65 s and start again" not in m205
   and "cancel and start again with spend plus CHF 0.40." not in m205,
   "Q2: both R2-05 restarts use R6-W16b's steps (Stop now, cancel, a raise to the spend plus CHF 0.40, a new task)")
ok("press Stop now" in w16 and "'Cancel task'" in w16 and "make a new task with the same text" in w16
   and "If the first line says 'too little to wrap up' or 'less than its first step may cost', start again" in w16,
   "Q2, Q3: R6-W16b's restart names Stop now, a cancel and a new task with the same text, after either pause line")
ok("task.ts:807-808" in m205 + w16 and "wakeBudgetWaitsDetailed" in m205 and "wakeBudgetWaitsDetailed" in w16,
   "Q2: R2-05 and R6-W16b say why the cancelled task's card cannot wake on the raise (task.ts, budget-card.ts)")
# Q4: one rule for an unconfirmed raise; nothing says 'counts as not run, not failed'
ok(all("not run, not failed" not in s_ for s_ in (LIVE22, OWN22, TEXT_ALL)),
   "Q4: no live text, owner line or page text says an unconfirmed raise 'counts as not run, not failed'")
ok("One rule for a raise of the cap that cannot be confirmed with 'Confirm on this device' on the PC (check 22)" in w16
   and "Variant A counts as not run if its words were not yet seen" in I["R6-W16b"]["bar"]
   and "This is the one rule for any raise of the cap in R2-05 that cannot be confirmed" in m205
   and "or the raise could not be confirmed" not in LIVE22,
   "Q4: R6-W16b and R2-05 state one rule for a raise that cannot be confirmed")
ok("If this check has to be started again, the cap is raised a little first; if that raise cannot be confirmed either, "
   "I also stop and ask you" in box,
   "Q4: the page's money rule says the restart's raise follows the same stop-and-ask")
# Q5 and Q6: R0-09
h009, p009, li009 = how_pass("R0-09")
ok("doctor" not in I["R0-09"]["bar"] and "doctor" not in li009.lower() and "health" not in li009.lower()
   and I["R0-09"]["method"].startswith("Status (check 22): parts (1) and (3) done on 21 Dec")
   and "(2) Not tried on Linux (check 22; see the status)" in I["R0-09"]["method"]
   and "both done" in html.unescape(h009) and "both met" in html.unescape(p009)
   and html.unescape(h009).endswith("Updating is checked on your PC."),
   "Q5, Q6: R0-09's bar names no fr doctor; parts (1) and (3) are done; the update is checked on your PC")
APP_HOW = cov_after[APPIMAGE_ROW]["how"]
UPD = cov_after[UPDATE_ROW]
ok(APP_HOW.startswith("Done: ") and "health check" not in APP_HOW and APP_HOW in TEXT_ALL
   and (UPD["items"], UPD["platforms"]) == (["R6-W13"], "Windows") and UPD["how"].startswith("On your PC")
   and UPD["how"] in TEXT_ALL and "R0-09's update check, not tried on Linux (check 22)" in I["R6-W13"]["unsure"],
   "Q5, Q6: the AppImage row says done with no health check; the update row is R6-W13 on your PC")
# Q7: R0-04, R0-07, R0-13, fr-p, the shared state
h004, p004, li004 = how_pass("R0-04")
ok("Every walk that presses Start runs on a profile with no credential saved" in I["R0-04"]["method"]
   and "GET /setup shows github, anthropicApiKey and subscription all false" in I["R0-04"]["method"]
   and ("Every walk from the second free pass on (check 22) that pressed Start ran with GET /setup showing github, "
        "anthropicApiKey and subscription all false") in I["R0-04"]["bar"]  # check 23, S1: the bar is scoped
   and "no row with a real model name" in I["R0-04"]["bar"] and "The rehearsal ledger is 0" not in I["R0-04"]["bar"]
   and "second free pass running" not in I["R0-04"]["method"]  # check 23, S1: the results are in
   and "saved no key or sign-in" in html.unescape(p004),  # check 24, T9: the words moved to the pass line
   "Q7 (check 24): R0-04 forbids a saved credential wherever Start is pressed (method, bar, page line)")
h007, _, li007 = how_pass("R0-07")
ok("the 'missing' state cannot be shown on this machine" in I["R0-07"]["method"]
   and "'missing' is recorded as not tested on both machines, with the reason: check 23" in I["R0-07"]["bar"]
   and "'Missing' is not tested on either machine (check 23)" in I["R0-07"]["method"]
   and "('missing' is not tested: Docker is on both machines)" in html.unescape(h007)
   and "'missing' is not tested, since Docker is on both machines." in cov_after[SANDBOX_ROW]["how"],
   "Q7, S4: R0-07's 'missing' state is recorded as not tested on both machines")  # check 23, S4
h013, p013, li013 = how_pass("R0-13")
ok((I["R0-13"]["status"], lines["R0-13"]["status"]) == ("firm", "firm") and "R0-13" not in plan["draft_items"]
   and I["R0-13"]["method"].startswith("Status (check 22): done on 21 Dec")
   and html.unescape(h013).startswith("Done") and "draft method" not in li013,
   "Q7: R0-13 shows as done (firm; its page line starts 'Done' and has no draft tag)")
FRP = "ls -laR /home/frp/fr-p | grep -v ' \\.\\.$' | md5sum"
frp_all = re.findall(r"ls -laR /home/frp/fr-p[^`]*md5sum", LIVE22.replace("\\\\", "\\"))
ok(len(frp_all) == 4 and all(x == FRP for x in frp_all) and "e2f78c2ce891c60a698439349a7c7c43" in I["R0-02"]["bar"]
   and "e2f78c2ce891c60a698439349a7c7c43" in I["R7-03"]["bar"] and "listing taken before R0" not in LIVE22,
   "Q7: every fr-p checksum leaves out the '..' lines (grep -v) and compares with the 10:15 baseline")
ok(all("Shared state that FORERUNNER_HOME does not separate (check 22)" in RUNP[x]["setup"]
       for x in ("R1", "R2", "R3b", "R4", "R5c"))
   and "R1's first run on fr-4 is not a fully cold start" in RUNP["R1"]["setup"]
   and "List the shared state that FORERUNNER_HOME does not separate" in I["R7-03"]["method"],
   "Q7: the paid runs' set-up and R7-03 name the shared state; R1 is not a cold start")
# Q8: the nits
ok("4. drive/lib4.cjs injects" in I["R0-03"]["method"] and "green).The file" not in LIVE22
   and "on merge/s4-live8" not in LIVE22 and "fix/s4-live8" not in LIVE22
   and cov["commit"] == "037648c9803e0c8816a7aff4ef80bd3c26622a38"
   and "the installed app is proven to be that exact build" in html.unescape(how_pass("R0-17")[1]),
   "Q8: lib4.cjs, R3a-02's sentence, 'at 300fd2d7', the coverage commit and R0-17's build words")
# owner words: plain, short, no internal codes in the lines changed this round
for x in ("R0-04", "R0-07", "R0-09", "R0-13", "R0-17", "R6-W16b"):
    ok(len(lines[x]["title"].split()) <= 12, f"Q1-Q8: {x}'s title has 12 words at most")
    for k in ("how", "pass"):
        s_ = lines[x][k]
        ok(len(s_.split()) <= lim27(x, k) and not ID_RX.search(s_)  # check 27: LIM27
           and not any(b in s_.lower() for b in ("doctor", "variant", "check 22", "get /setup", "fr-4", "037648c9",
                                                 "300fd2d7", "s4-")),
           f"Q1-Q8: {x}'s {k} is plain and 35 words at most (check 27: or its raised limit)")
for r_ in (APPIMAGE_ROW, UPDATE_ROW, SANDBOX_ROW):
    ok(len(cov_after[r_]["how"].split()) <= 30 and not ID_RX.search(cov_after[r_]["how"]),
       f"Q5-Q7: the row '{r_}' has a plain how of 30 words at most")
for bad in ("not run, not failed", "health check, with no model money", "update an old version", "lib.cjs",
            "GET /setup", "grep -v"):
    ok(bad not in TEXT_ALL, f"Q1-Q8: no '{bad}' on the page")

# 9o. check 23's S1-S8 (plan, owner files and page)
v23 = plan["verification"].get("v4_fix23", {})
ok(list(plan["verification"])[-5] == "v4_fix23" and list(v23.get("decisions", {})) == [f"S{k}" for k in range(1, 9)]
   and all(v23.get(k) for k in ("s1_code", "s2_s3_code", "s4_code", "s5_code", "s6_s7_code", "s8_code"))
   and v23.get("applied") and v23.get("totals", "").startswith("unchanged: planned 44.06")
   and "S1-S8 add no model call" in v23.get("totals", ""),
   "verification.v4_fix23 is recorded, before v4_fix24 (check 24; check 25 to 27: one place earlier), with its code "
   "lists; "
   "S1-S8 add no model call")
ok(close(T["planned_usd"], 44.65) and close(T["conditional_usd"], 1.2) and close(T["optional_usd"], 3.35)
   and close(T["optional_conditional_usd"], 0.0) and close(T["retry_allowance_usd"], 5.0)
   and close(T["planned_plus_reserve_usd"], 65.85) and close(T["margin_usd"], 7.15)
   and close(T["margin_to_outer_bound_usd"], 28.95),
   "S1-S8 change no cost; totals are check 24's: planned 44.65, conditional 1.20, optional 3.35, retries 5.00, bar end "
   "65.85, margins 7.15 and 28.95")
LIVE23 = json.dumps({k: v for k, v in plan.items() if k not in ("verification", "changes_after_review")},
                    ensure_ascii=False)
OWN23 = json.dumps([cov, list(lines.values()), pq, pr], ensure_ascii=False)
# S1: R0-04's bar is scoped to the second free pass on; R0-04 is done; steps 7, 8 and 14 first seen in the paid runs
b004 = I["R0-04"]["bar"]
h004, p004, li004 = how_pass("R0-04")
ok(b004.startswith("Done on 21 Dec (check 23; the status)")
   and ("Every walk from the second free pass on (check 22) that pressed Start ran with GET /setup showing github, "
        "anthropicApiKey and subscription all false, and no /home/frp/.claude* appeared; walk 1, which pressed Start "
        "with the subscription placeholder saved, is recorded as a finding (refused, 0 tokens, 0 cost) and its files "
        "were removed at 10:26 UTC.") in b004,
   "S1: R0-04's bar is scoped to the walks from the second free pass on; walk 1 is a finding")
ok((I["R0-04"]["status"], lines["R0-04"]["status"]) == ("firm", "firm") and "R0-04" not in plan["draft_items"]
   and I["R0-04"]["method"].startswith("Status (check 23): done on 21 Dec")
   and "So steps 1-6, 9-13, 15, 16 and part (b) passed on the stand-in." in I["R0-04"]["method"]
   and "Steps 7 plan, 8 approve and 14 merge cannot be done on the installed build" in I["R0-04"]["method"]
   and "fake-provider-shim.ts:5-6, :22" in I["R0-04"]["method"] and "main.ts:582, :646-657, :672-683" in I["R0-04"]["method"]
   and html.unescape(h004).startswith("Done: ") and "saved no key or sign-in" in html.unescape(p004)  # check 24
   and "planning, approving and merging are first seen in the paid runs" in html.unescape(p004)
   and "draft method" not in li004 and len(plan["draft_items"]) == 54,
   "S1 (check 24: the no-key words in the pass line): R0-04 shows as done (firm, 54 drafts); steps 7, 8 and 14 are first "
   "seen in the paid runs")
ok("repo-create.ts:114" in I["R0-14"]["method"] and "request-words.ts:1719-1720" in I["R0-14"]["method"]
   and "so it is first seen in the paid run" in I["R0-14"]["method"]
   and html.unescape(how_pass("R0-14")[0]).endswith("The card first shows in the paid runs.")
   and "practised in the free rehearsal" not in OWN23,
   "S1: R0-14's driver is ready ('Not now' only) and its card is first seen in the paid runs")
for s_ in (LIVE23, OWN23, TEXT_ALL):
    ok("second free pass running" not in s_ and "second free pass is running" not in s_,
       "S1: no live text, owner line or page text says the second free pass is running")
# S2: the Claude Code files on Windows
CC_LINE = ("the subscription check writes Claude Code's own files in your Windows user folder (.claude and .claude.json, "
           "the files your own Claude Code uses); the app does not keep them apart (a fault for fixing)")
ok(QBY["Q9"]["list"][5].startswith(CC_LINE) and CC_LINE in TEXT_ALL,  # check 24: the entry goes on (T1, T3)
   "S2 (check 24): question 9's list of PC changes names Claude Code's own files, on the page too")
ok("%USERPROFILE%\\.claude and %USERPROFILE%\\.claude.json" in I["R6-W17"]["method"]
   and "C:\\FrTest\\logs\\claude-after.txt" in I["R6-W17"]["method"]
   and ("R7-03 takes an end record and removes only the entries this check made, and only with the owner's yes "
        "(R7-03's step 5b).") in I["R6-W17"]["method"]  # check 25, U2
   and "CLAUDE_CONFIG_DIR" in I["R6-W17"]["unsure"]
   and "Claude Code's own files (check 23; check 24)" in RUNP["R6"]["setup"]
   and ("R6-W17's records (check 24): R6-W20 only names this step for the owner's yes; the before-record is taken "
        "immediately before R6-W17 starts") in I["R6-W20"]["method"],
   "S2 (check 24, T1; check 25, U2: R7-03's end record): R6-W17, R6's set-up and R6-W20 name the files, the record "
   "before and the record after")
ok("remove those only with his yes in that same list, and nothing else" in I["R7-03"]["method"]
   and "only entries he agreed to are gone; every other entry is untouched" in I["R7-03"]["bar"]
   and ("I record them right before and right after that check and again at the end, show you what is new, and "
        "remove only the entries that check made, and only if you agree.") in QBY["Q4"]["why"],
   "S2 (check 24, T1; check 25, U2): R7-03 removes only the entries the check made, with the owner's yes; question "
   "4's why says so")
# S3: R5c-23's scan
ok("/home/frp/fr-4s, /home/frp/.claude, /home/frp/.claude.json, /tmp/claude-30033, /tmp/tsx-30033" in I["R5c-23"]["method"],
   "S3: R5c-23's exact-value scan names the Agent SDK's files on Linux")
# S4: Docker
for s_ in (LIVE23, OWN23, TEXT_ALL):
    ok("before Docker Desktop is set up" not in s_, "S4: nothing says 'before Docker Desktop is set up'")
ok("'missing' is not tested, since Docker is on both machines." in TEXT_ALL
   and "('missing' is not tested: Docker is on both machines)" in TEXT_ALL,
   "S4: the page says 'missing' is not tested on either machine")
# S5: R6-W16b's task-budget restart raises the cap and makes a new task
w16_ = I["R6-W16b"]["method"]
ok("if it is the task-budget form, start again as the 'too little to wrap up' step below says, with its raise of the cap "
   "(check 23)" in w16_ and "make a new task with the same text (the cancelled one stays cancelled)" in w16_
   and "without a cap change" not in w16_
   and "80% of the spend plus CHF 0.40 is above the spend for any spend below CHF 1.60" in w16_,
   "S5: R6-W16b's task-budget restart raises the cap to the spend plus CHF 0.40 and makes a new task")
ok(all(0.8 * (sp + 0.40) > sp for sp in [k / 100 for k in range(24, 160)]),
   "S5: for every first spend from CHF 0.24 to CHF 1.59 the new Start is below the raised cap's 80% line")
# S6: what the stand-in can do runs unaided
UNAIDED = "every step the stand-in can do runs unaided; plan, approve and merge are first seen in the paid runs"
ok(UNAIDED in I["R0-03"]["bar"] and UNAIDED in I["R0-04"]["method"]
   and html.unescape(how_pass("R0-03")[1]).startswith("Every step the stand-in can do runs unaided; plan, approve and "
                                                       "merge are first seen in the paid runs"),
   "S6: R0-03's bar, R0-04's step 3 and R0-03's page line say what runs unaided")
# S7: (a) Stop timing, (b) seeding after a first run, (c) chat 'add a task', (d) 'Try again', (e) the Start dialog
stop_ids = v23["lists"]["stop timing items"]
ok(len(stop_ids) >= 5 and all(I[x]["method"].count("Stop timing (check 23)") == 1 for x in stop_ids)
   and sum(I[x]["method"].count("Stop timing (check 23)") for x in I) == len(stop_ids)
   and all(I[x]["run"] != "R0" and float(I[x]["cost_usd"] or 0) > 0 for x in stop_ids),
   "S7 (a): every paid item that presses a Stop control records press-to-daemon time, and only those")
ok(v23["lists"]["seeded after a first run (R3b-08)"] == ["R3b-00", "R3b-05", "R3b-06", "R4-02"]
   and all("after its first run" in I[x]["method"] for x in ("R3b-00", "R3b-05", "R3b-06", "R4-02"))
   and "R0-04(b)'s route" not in LIVE23,
   "S7 (b): each app-made project is seeded after its first run (R3b-08)")
ADD_RB = re.compile(r"add a task[^.]{0,150}(read-back|read back|\bYes\b|confirm)", re.I)
TRY_RB = re.compile(r"Try again[^.]{0,80}(confirm|\bYes\b)", re.I)
for s_ in (LIVE23, OWN23, TEXT_ALL):
    s2_ = s_.replace("with no read-back or Yes step", "").replace("with no confirm and no model call", "")
    ok(not ADD_RB.search(s2_) and not TRY_RB.search(s2_) and "Yes, try again" not in s_,
       "S7 (c), (d): nothing expects a read-back or a Yes for chat 'add a task', or a confirm for 'Try again'")
ok("the Start dialog stays open after Start and covers the run bar until 'Close'" in I["R0-04"]["method"],
   "S7 (e): the Start dialog's cover of the run bar is recorded")
# S8: the nits on the page
ok("Done: the AppImage, run unpacked because this computer cannot open an AppImage directly, reached the setup "
   "assistant on an empty profile; a normal double-click start was not tried." in TEXT_ALL,
   "S8 page[3]: the AppImage row says it ran unpacked and a double-click start was not tried")
ok(html.unescape(how_pass("R6-W16b")[0]) == lines["R6-W16b"]["how"] == (
   "Cap CHF 0.30: if the check must be started again, the cap is raised a little first; Start the second task only at "
   "80–99%; raise to CHF 12. Any unconfirmed raise: I stop and ask.")
   and len(lines["R6-W16b"]["how"].split()) <= 35,
   "S8 page[5]: R6-W16b's How line, 35 words at most")
START_AGAIN = re.findall(r"[^.]*\b[Ss]tart(?:ed)? again\b[^.]*\.", TEXT_ALL)
SA_PASS24 = [x for x in START_AGAIN if "(if the check was started again, the new task's)" in x]  # check 24, T9
ok(len(START_AGAIN) == 3 and len(SA_PASS24) == 1 and "nothing spent from the judged pause" in SA_PASS24[0]
   and all("the cap is raised a little first" in x for x in START_AGAIN if x not in SA_PASS24),
   "S8 page[5] (check 24, T9): 'start again' has one meaning on the page (the money check's restart, with its raise; "
   "R6-W16b's pass names the same restart)")
ok(all(f'"{fb_title("R2-05")}" then fails, and that is reported as a finding.' in html.unescape(y) for y in fbl + ncl),
   "S8 page[6]: both stop-and-ask lines say the cap check then fails and is reported as a finding")
ok("If the raise to CHF 12 (or, if the check was cut, setting CHF 12 at the start) cannot be confirmed on your PC, I "
   "stop and ask you." in box, "S8 page[7]: the CHF 12 rule on the page")
ok("earlier test's profile" not in TEXT_ALL.lower() and "step p's profile" not in TEXT_ALL.lower()
   and TEXT_ALL.lower().count("the step p profile") >= 4
   and html.unescape(how_pass("R0-02")[1]).startswith("The step P profile is unchanged")
   and "step P profile unchanged" in html.unescape(how_pass("R7-03")[1]),
   "S8 page[8]: one name for step P's profile on the page")
DONE_ROWS = [r_["feature"] for r_ in rows if r_["how"].startswith("Done: ")]
ok(DONE_ROWS == [INSTALL_ROW, APPIMAGE_ROW, NOKEY_ROW] and not any(r_["how"].startswith("Done ") or
                                                                  "Part done" in r_["how"] for r_ in rows),
   "S8 page[9]: the three fully done coverage rows start 'Done: ' and no row marks done another way")
ok("throwaway profiles fr-4-rehearsal, fr-4-rehearsal2, fr-4-vault, fr-4-appimage, fr-4-nokey and fr-4smoke"
   in I["R0-02"]["method"]
   and "Before R0-06's first paid call on fr-4 (check 23), record whether /home/frp/.claude* exists" in RUNP["R0"]["setup"],
   "S8 page[10]: R0-02 names every throwaway profile; R0's set-up records /home/frp/.claude* before its paid cent")
# owner words: plain, short, no internal codes in the lines changed this round
for x in ("R0-02", "R0-03", "R0-04", "R0-07", "R0-14", "R6-W16b", "R7-03"):
    ok(len(lines[x]["title"].split()) <= 12, f"S1-S8: {x}'s title has 12 words at most")
    for k in ("how", "pass"):
        s_ = lines[x][k]
        bad_s_ = ("check 23", "get /setup", "fr-4", "s4-", ".claude", "testenv")
        if (x, k) == ("R7-03", "how"):  # check 25, U5: the card names .claude in the lead's words
            bad_s_ = tuple(b for b in bad_s_ if b != ".claude")
            ok(s_.count(".claude") == 2 and "in .claude and whether .claude.json changed" in s_,
               "S1-S8 (check 25, U5): R7-03's how names .claude only in the lead's words")
        ok(len(s_.split()) <= lim27(x, k) and not ID_RX.search(s_) and not any(b in s_.lower() for b in bad_s_),
           f"S1-S8: {x}'s {k} is plain and 35 words at most (check 26: 45 for R7-03's card; check 27: LIM27)")
for r_ in (INSTALL_ROW, APPIMAGE_ROW, NOKEY_ROW, SANDBOX_ROW):
    ok(len(cov_after[r_]["how"].split()) <= 30 and not ID_RX.search(cov_after[r_]["how"]),
       f"S4, S8: the row '{r_}' has a plain how of 30 words at most")
for bad in ("second free pass", "Docker Desktop is set up", "without a cap change", "fake-provider", "testenv",
            "CLAUDE_CONFIG_DIR", "/home/frp/.claude"):
    ok(bad not in TEXT_ALL, f"S1-S8: no '{bad}' on the page")

# 9p. check 24's T1-T9 (plan, owner files and page)
v24 = plan["verification"].get("v4_fix24", {})
ok(list(plan["verification"])[-4] == "v4_fix24" and list(v24.get("decisions", {})) == [f"T{k}" for k in range(1, 10)]
   and all(v24.get(k) for k in ("t1_t2_t6_code", "t4_t5_code", "t8_code", "t9_code")) and v24.get("applied")
   and v24.get("totals", "").startswith("planned 44.65 (44.06 + 0.35 + 2 x 0.12), conditional 1.20"),
   "check 24: verification.v4_fix24 is recorded, before v4_fix25 (check 25; check 26, 27: one place earlier), with its "
   "code lists and totals")
ok(close(T["planned_usd"], 44.65) and close(T["conditional_usd"], 1.2) and close(T["retry_allowance_usd"], 5.0)
   and close(T["planned_plus_reserve_usd"], 65.85) and close(T["margin_usd"], 7.15)
   and close(T["margin_to_outer_bound_usd"], 28.95)
   and (RUNP["R6"]["usd"], RUNP["R6"]["stop_at_usd"]) == (7.15, 10.0),
   "T4, T5: planned 44.65 (44.06 + 0.35 + 2 x 0.12), conditional 1.20, retries 5.00, bar end 65.85, margins 7.15 and "
   "28.95; R6 USD 7.15 under its USD 10 stop")
run6_ = re.search(r'<details class="run" id="run-R6">(.*?)</summary>', H, re.S)
ok(run6_ is not None and "USD 6.90 planned" in run6_.group(1) and "+ USD 0.25 only with your yes" in run6_.group(1),
   "T5: run 10 (Windows) shows USD 6.90 planned plus USD 0.25 only with your yes (USD 7.15) on the page")
with open(os.path.join(P, "check24", "backup", "owner", "coverage.json")) as fh:  # check 24: fix23's output
    cov_b24 = json.load(fh)
ok([{k_: v_ for k_, v_ in r_.items() if not (k_ == "how" and r_["feature"] == SUB_ROW)} for r_ in cov_b24["rows"]] == \
   [{k_: v_ for k_, v_ in r_.items() if not (k_ == "how" and r_["feature"] == SUB_ROW)} for r_ in cov["rows"]] and cov_b24["counts"] == cov["counts"] and cov_b24["by_area"] == cov["by_area"],
   "check 24: T1-T9 change no coverage row, count or area total (check 27: W4 changes the subscription row's how)")
LIVE24 = json.dumps({k: v for k, v in plan.items() if k not in ("verification", "changes_after_review")},
                    ensure_ascii=False)
OWN24 = json.dumps([cov, list(lines.values()), pq, pr], ensure_ascii=False)


def strings24(o):
    if isinstance(o, str):
        yield o
    elif isinstance(o, dict):
        for v_ in o.values():
            yield from strings24(v_)
    elif isinstance(o, list):
        for v_ in o:
            yield from strings24(v_)


LIVE24_STR = list(strings24({k: v for k, v in plan.items() if k not in ("verification", "changes_after_review")}))
OWN24_STR = list(strings24([cov, list(lines.values()), pq, pr]))
# T1: the .claude before-record immediately before R6-W17, the after-record right after it; R6-W20 only names the step
w17m_ = I["R6-W17"]["method"]
ok("Before-record, taken immediately before this check starts (R6-W20 only names the step)" in w17m_
   and "After-record, taken only after the switch-back" in w17m_
   and w17m_.index("Before-record, taken immediately before") < w17m_.index("After-record, taken only after")
   and ("R6-W17's records (check 24): R6-W20 only names this step for the owner's yes; the before-record is taken "
        "immediately before R6-W17 starts and the after-record right after its switch-back") in I["R6-W20"]["method"]
   and "R6-W20 records them" not in LIVE24 and "Before R6-W17 (check 23)" not in LIVE24,
   "T1: R6-W17 takes the .claude before-record immediately before it starts and the after-record right after (check "
   "25, U1: after the switch-back); R6-W20 only names the step")
ok(sorted(i_["id"] for i_ in plan["items"] if "claude-before.txt" in json.dumps(i_, ensure_ascii=False))
   == ["R6-W17", "R7-03"], "T1: only R6-W17 (which takes it) and R7-03 (which reads it) name the before-record")
m703_, b703_ = I["R7-03"]["method"], I["R7-03"]["bar"]
ok("show the owner a list of every entry under %USERPROFILE%\\.claude that is new or changed between them" in m703_
   and ("the .claude\\projects folder named after the test task's folder under C:\\FrTest, and the session files "
        "under it") in m703_
   and "remove those only with his yes in that same list, and nothing else" in m703_
   and "never put .claude.json back" in m703_
   and "the owner saw the list of new entries; only entries he agreed to are gone; every other entry is untouched" in b703_
   and "remove only the files and folders the subscription check added" not in m703_
   and "only the files and folders R6-W17 added are gone" not in b703_,
   "T1: R7-03 lists the new entries and removes nothing without the owner's yes; its bar says only agreed entries are "
   "gone (check 25, U2: new or changed since the before-record, in an end record)")
# T2: no copy of .claude.json in C:\FrTest; the one copy is %USERPROFILE%\.claude.json.before-step4
for name_, strs_ in (("plan", LIVE24_STR), ("owner files", OWN24_STR), ("page", [TEXT_ALL])):
    for s_ in strs_:
        ok(not re.search(r"claude\.json\.before(?!-step4)", s_),
           f"T2: in the {name_}, the only copy of .claude.json is %USERPROFILE%\\.claude.json.before-step4")
        for path_ in re.findall(r"C:\\FrTest\\[^\s,;:)'\"]*", s_):
            ok("claude" not in path_.lower() or path_.rstrip(".") in ("C:\\FrTest\\logs\\claude-before.txt",
                                                                      "C:\\FrTest\\logs\\claude-after.txt",
                                                                      "C:\\FrTest\\logs\\claude-end.txt"),
               f"T2: in the {name_}, no Claude Code file under C:\\FrTest but the records (check 25: and R7-03's end "
               f"record) ({path_})")
ok("%USERPROFILE%\\.claude.json.before-step4" in w17m_ and "which the session never opens, prints or sends" in w17m_
   and "No copy of .claude.json is kept in C:\\FrTest" in w17m_
   and "where the copy is (%USERPROFILE%\\.claude.json.before-step4); he deletes it when he has decided, or the "
       "session deletes it with his yes" in m703_
   and "the one copy of .claude.json stays outside it" in next(o_ for o_ in plan["windows"]["options"]
                                                               if o_["id"] == "A")["risks"],
   "T2: the record keeps only names, sizes and hashes in C:\\FrTest\\logs; R7-03 says where the copy is; route A's risk")
# T3: the page says he decides about .claude.json; every 'each has an undo' names the exception
DECIDE24_ = ("If .claude.json changed, I do not put the old one back, because your own Claude Code may have written to it "
             "too. At the end I show you what changed and where the copy I kept is, and you decide.")
EXCEPT24_ = "except .claude.json, which you decide about"
win_intro_ = re.search(r"<p>Nothing on your PC is connected to this session yet\.(.*?)</p>", H, re.S)
ok(DECIDE24_ in QBY["Q4"]["why"] and DECIDE24_ in QBY["Q9"]["list"][5] and TEXT_ALL.count(DECIDE24_) == 3
   and win_intro_ is not None and DECIDE24_ in html.unescape(win_intro_.group(1))
   and EXCEPT24_ in html.unescape(win_intro_.group(1)),
   "T3: question 4, question 9's line and the Windows intro say he decides about .claude.json, on the page too")
for name_, strs_ in (("plan", LIVE24_STR), ("owner files", OWN24_STR), ("page", [TEXT_ALL])):
    for s_ in strs_:
        for m_ in re.finditer(r"(?i)\beach has (?:an|its) undo\b", s_):
            ok(re.match(r"[^.;:]*?" + re.escape(EXCEPT24_), s_[m_.end():]) is not None,
               f"T3: in the {name_}, 'each has an undo' goes on '{EXCEPT24_}' ({s_[m_.start():m_.end() + 60]})")
ok(EXCEPT24_ in html.unescape(how_pass("R6-W20")[1]), "T3: R6-W20's pass line names the .claude.json exception")
# T4: R3b-08 always runs; its USD 0.35 is planned
ok(I["R3b-08"]["conditional"] == "" and not I["R3b-08"]["optional"] and I["R3b-08"]["never_cut"]
   and I["R3b-08"]["cost_usd"] == 0.35 and lines["R3b-08"]["cost_usd"] == 0.35
   and not I["R3b-08"]["feature"].startswith("Fallback")
   and "always for watch-check-c and gen-site" in I["R3b-08"]["feature"]
   and "only if needed" not in item_li("R3b-08") and "must run" in item_li("R3b-08"),
   "T4: R3b-08 is not conditional: it always runs (planned, never cut), with no 'only if needed' tag on the page")
run5_ = re.search(r'<details class="run" id="run-R3b">(.*?)</summary>', H, re.S)
ok(run5_ is not None and "only if needed" not in run5_.group(1) and "USD 5.60 planned" in run5_.group(1),
   "T4: run 5's header has no 'only if needed' allowance; USD 5.60 planned")
ok("(R5b-05, R5c-12, about USD 0.65)" in T["totals_note"] and "R3b-08" not in T["totals_note"].split("never_cut_usd")[0],
   "T4: the totals note's only-if-needed list is R5b-05 and R5c-12 (USD 0.65)")
# T5: R6-19 and R6-W09 name and price a first run in their app-made projects
for x_, c_, rg_, proj_ in (("R6-19", 1.27, "0.92-1.62", "gen-site"), ("R6-W09", 1.12, "0.62-1.62", "hooks-site")):
    mx_ = I[x_]["method"]
    ok("its first task is a one-line coder task with Light review, 'Write a one-line README.md for this project.'" in mx_
       and f"C:\\FrTest\\seed\\{proj_}\\" in mx_ and "checked by fingerprint" in mx_
       and (I[x_]["cost_usd"], I[x_]["cost_range"], lines[x_]["cost_usd"]) == (c_, rg_, c_)
       and "0.12" in I[x_]["cost_basis"] and f"USD {c_:.2f}" in item_li(x_),
       f"T5: {x_} names its first run in '{proj_}' (a one-line coder task, Light review) and prices it (USD {c_:.2f})")
ok("small first task" in html.unescape(how_pass("R6-19")[0])
   and "first runs one small task" in html.unescape(how_pass("R6-W09")[0])
   and all(len(lines[x_]["how"].split()) <= 35 for x_ in ("R6-19", "R6-W09")),
   "T5: the page lines of R6-19 and R6-W09 say the new project first runs a small task (35 words at most)")
# T6: the names-only token scan again right after R6-W17
SCAN25_ = 'findstr /s /i /m /l /g:"C:\\FrTest\\logs\\scan-patterns.txt"'  # check 26, V5 plan[3]: with /i
ok(("(7) Scans, names only, never content: the prefix scan " + SCAN25_ + " over \"C:\\FrTest\\home\\*\" (and "
    "\"C:\\FrTest\\home2\\*\" on that route) must find 0 files; that is the leak test.") in w17m_
   and "Over .claude and .claude.json its matches are recorded as information ('yours'), not as a failure." in w17m_
   and "a file counts if it is new and matches, or its sha256 changed and it matches" not in w17m_
   and "The prefix scan finds 0 files under C:\\FrTest\\home" in I["R6-W17"]["bar"]
   and "find-test-token.ps1 finds the test token in no file under %USERPROFILE%\\.claude" in I["R6-W17"]["bar"]
   and html.unescape(how_pass("R6-W17")[1]).endswith("the next task uses the key; no file holds the token."),  # c26 V5; c27 W4
   "T6: after R6-W17, the names-only search runs again over the test homes (check 25, U3: the prefix scan is the leak "
   "test only there; the owner's own search for the exact token covers .claude)")
# T7: the rehearsal words
REH24_ = ("rehearsed every click the free stand-in model can do (planning, approving and merging are first seen in the "
          "paid runs)")
ok(REH24_ in pr["plain"]["R0"] and REH24_ in TEXT_ALL
   and lines["R0-04"]["title"] == "Free rehearsal of every stand-in step, before any money is spent"
   and ">Free rehearsal of every stand-in step, before any money is spent<" in item_li("R0-04")
   and I["R0-04"]["feature"].startswith("Walk every step the stand-in model can do on the installed app, before any "
                                        "money is spent"),
   "T7: run 1's summary, R0-04's title (check 25, U4: 11 words) and its feature say what the free rehearsal covered")
# T8: route A asks him to start Docker before any switch; absent Docker means the Docker checks are not tried
go_a_ = re.search(r"Go or no-go:</b> In the first 10 minutes I check what kind of command window[^<]*", TEXT_ALL)
go_c_ = re.search(r"Go or no-go:</b> The first launcher finishes and writes its log file\.[^<]*", TEXT_ALL)
ok(go_c_ is not None and "If its log shows Docker Desktop not running, you start it (or switch it back to Linux "
   "containers) and run that launcher again." in go_c_.group(0)
   and "If Docker is not on your PC, nothing is installed and the Docker checks are reported as not tried."
   in go_c_.group(0), "T8: route C's go or no-go applies the same Docker rule")
ok(go_a_ is not None and "If Docker Desktop is not running, I ask you to start it (or switch it back to Linux "
   "containers) and check again." in go_a_.group(0) and "We switch to route C only if" in go_a_.group(0)
   and go_a_.group(0).index("I ask you to start it") < go_a_.group(0).index("We switch to route C only if")
   and "If Docker is not on your PC, we stay on this route, nothing is installed, and the Docker checks are reported "
       "as not tried." in go_a_.group(0),
   "T8: route A's go or no-go asks him to start Docker before switching routes; no Docker: stay, install nothing")
ok(any(s_.startswith("Route A's 10-minute go or no-go test fails on the shared folder or on attaching: switch to route C.")
       for s_ in RUNP["R6"]["stops"])
   and not any(s_ == "Route A's 10-minute go or no-go test fails: switch to route C." for s_ in RUNP["R6"]["stops"])
   and any(k_.startswith("Docker on the owner's PC (check 24): nothing is installed for step 4.") for k_ in T["known_limits"])
   and "If Docker Desktop is not running at the go/no-go, the owner is asked to start it" in I["R6-W07"]["method"]
   and "If Docker is absent from the PC, nothing is installed for it and this check is recorded as not tried"
       in I["R6-W08"]["method"]
   and f'If Docker Desktop is not on your PC, nothing is installed for it: the never-cut check "{fb_title("R6-W08")}"'
       in TEXT_ALL,
   "T8: the run's stops, the known limits, R6-W07, R6-W08 and the never-cut Windows line agree on Docker")
# T9: the smaller points
ok("the Agent SDK writes /home/frp/.claude, /home/frp/.claude.json and /tmp/claude-30033 on this route" in
   I["R5c-23"]["method"] and "sdk.ts:630-638" in I["R5c-23"]["method"] and ":1683-1686" in I["R5c-23"]["method"],
   "T9: R5c-23 says what the Agent SDK writes on this route, citing sdk.ts:630-638 and :1683-1686")
SIX24_ = ["fr-4-rehearsal", "fr-4-rehearsal2", "fr-4-vault", "fr-4-appimage", "fr-4-nokey", "fr-4smoke"]
st2_ = m703_[m703_.index("2. Delete the step 4 profiles"):]
st2_ = st2_[:st2_.index("Chromium profile folder")]
ok(all(f" {x_}," in st2_ or f" {x_} " in st2_ for x_ in SIX24_)
   and all(f"/home/frp/{x_}" in b703_ for x_ in SIX24_),
   "T9: R7-03's step 2 and its bar name all six throwaway profiles")
ok(not any(x_ in TEXT_ALL for x_ in SIX24_), "T9: the page names no throwaway profile")
ok("each state shown (not missing: Docker is installed on the PC)" in I["R6-W07"]["feature"]
   and I["R6-W07"]["bar"].startswith("Each state shown (not missing: Docker is installed on the PC)"),
   "T9: R6-W07's feature and bar say each state shown, not 'missing'")
ok("Stop now ends the run within 3 s, measured from the daemon's stop log line to the end of the run" in I["R1-17"]["bar"]
   and "the time from the press to that log line keeps its own rule (more than 5 s is a finding" in I["R1-17"]["bar"],
   "T9: R1-17's 3 s runs from the daemon's stop log line; press-to-daemon keeps its 5 s rule")
ok("(if the check was started again, the new task's)" in html.unescape(how_pass("R6-W16b")[1])
   and "(after a restart, the new task's)" not in TEXT_ALL, "T9: R6-W16b's pass names the restart in plain words")
ok(html.unescape(how_pass("R0-03")[0]).startswith("Part done: the scripts are set up on Linux; the paid-run screenshots "
                                                  "are still to come.")
   and html.unescape(how_pass("R0-11")[0]).startswith("Part done: one folder for each check's screenshots")
   and html.unescape(how_pass("R0-11")[0]).endswith("the daily backups are still to come."),
   "T9: R0-03 and R0-11 say 'Part done:' and what is still to come")
ok("Sandbox (Docker) reads Ready" not in lines["R0-17"]["pass"] and "Ready" not in html.unescape(how_pass("R0-17")[1]),
   "T9: R0-17's pass no longer expects the sandbox to read Ready")
ok(html.unescape(how_pass("R0-04")[0]) == ("Done: every stand-in step was walked. Faults to fix: Stop presses took 12 to "
                                           "24 seconds to reach the app; the Start dialog covers the run bar and fills in "
                                           "CHF 3.00 against a 0.50 project budget; chat adds a task without reading it "
                                           "back; and six more. First pass: a sign-in placeholder went to Anthropic and "
                                           "was refused, 0 tokens, 0 cost; a fault too, files removed."),
   "T9: R0-04's How line says the first pass's placeholder is a recorded fault (check 27, W2: the main faults, the "
   "count of the rest, and that it went to Anthropic and was refused at 0 tokens, 0 cost)")
# owner words: plain, short, no internal codes in the lines changed in check 24
for x_ in ("R0-03", "R0-04", "R0-11", "R0-17", "R3b-08", "R6-19", "R6-W07", "R6-W09", "R6-W16b", "R6-W17", "R6-W20"):
    ok(len(lines[x_]["title"].split()) <= lim27(x_, "title"),
       f"T1-T9: {x_}'s title has 12 words at most (check 27: 18 for R6-W17's, W4 page[3])")
    for k_ in ("how", "pass"):
        s_ = lines[x_][k_]
        ok(len(s_.split()) <= lim27(x_, k_) and not ID_RX.search(s_)  # check 27: LIM27
           and not any(b_ in s_.lower() for b_ in ("check 24", "check 23", "fr-4", "%userprofile%", "c:\\frtest", "sha256")),
           f"T1-T9: {x_}'s {k_} is plain and 35 words at most (check 27: or its raised limit)")
for q_ in ("Q4", "Q9"):
    ok("check 24" not in json.dumps(QBY[q_]) and not ID_RX.search(json.dumps(QBY[q_])),
       f"T1-T3: question {QNUM[q_]}'s owner words carry no internal code")
for bad in ("claude.json.before", "claude-before", "R6-W20 records", "(after a restart", "Two of them run only if",
            "%USERPROFILE%"):
    ok(bad not in TEXT_ALL, f"T1-T9: no '{bad}' on the page")

# 9q. check 25's U1-U5 (plan, owner files and page); check 26 changes the pins V1-V6 replace (each says 'check 26')
v25 = plan["verification"].get("v4_fix25", {})
ok(list(plan["verification"])[-3] == "v4_fix25" and list(v25.get("decisions", {})) == [f"U{k}" for k in range(1, 6)]
   and all(v25.get(k) for k in ("u1_code", "u3_code", "applied", "lists", "deviations"))
   and v25.get("totals", "").startswith("unchanged: planned 44.65, conditional 1.20, optional 3.35"),
   "check 25: verification.v4_fix25 is recorded, before v4_fix26 (check 26; check 27: one place earlier), with U1-U5, "
   "its code lists, applied list "
   "and totals")
ok(close(T["planned_usd"], 44.65) and close(T["conditional_usd"], 1.2) and close(T["optional_usd"], 3.35)
   and close(T["optional_conditional_usd"], 0.0) and close(T["retry_allowance_usd"], 5.0)
   and close(T["planned_plus_reserve_usd"], 65.85) and close(T["margin_usd"], 7.15)
   and close(T["margin_to_outer_bound_usd"], 28.95)
   and (RUNP["R6"]["usd"], RUNP["R6"]["items_planned_usd"], RUNP["R6"]["optional_usd"], RUNP["R6"]["stop_at_usd"])
   == (7.15, 7.15, 0.5, 10.0),
   "check 25: U1-U5 change no money: planned 44.65, conditional 1.20, optional 3.35, retries 5.00, bar end 65.85, "
   "margins 7.15 and 28.95; R6 USD 7.15 (optional 0.50) under its USD 10 stop")
with open(os.path.join(P, "check25", "backup", "owner", "coverage.json")) as fh:  # check 25: fix24's output
    cov_b25 = json.load(fh)
ok([{k_: v_ for k_, v_ in r_.items() if not (k_ == "how" and r_["feature"] == SUB_ROW)} for r_ in cov_b25["rows"]] == \
   [{k_: v_ for k_, v_ in r_.items() if not (k_ == "how" and r_["feature"] == SUB_ROW)} for r_ in cov["rows"]] and cov_b25["counts"] == cov["counts"] and cov_b25["by_area"] == cov["by_area"],
   "check 25: U1-U5 change no coverage row, count or area total (check 27: W4 changes the subscription row's how)")
# U1 (a), (e): the subscription token is pasted only when R6-W17 is next, on both routes
ok("'API key only'" in ra_li[10] and "remove the token from the test profile" in ra_li[10]
   and "look at both on screen" in ra_li[10]
   and not any("subscription" in x.lower() or "API key only" in x for k, x in enumerate(ra_li) if k != 10),
   "check 25, U1: route A's click 11 switches back to 'API key only' and removes the token right after the one task; "
   "no other click names the subscription")
rc25 = re.search(r'<div class="route"><h3>Route C:.*?</div>', H, re.S).group(0)
rc_li25 = [html.unescape(re.sub(r"<[^>]+>", "", x)) for x in re.findall(r"<li>(.*?)</li>", rc25, re.S)]
LAUNCH25 = ["make-scan-patterns.cmd", "record-before.cmd", "remove-test-token.cmd", "record-after.cmd",
            "find-test-token.ps1", "record-end.cmd"]
ok(len(rc_li25) == 7 and all(x_ in rc_li25[5] for x_ in LAUNCH25)
   and [rc_li25[5].index(x_) for x_ in LAUNCH25] == sorted(rc_li25[5].index(x_) for x_ in LAUNCH25)
   and "Paste your subscription token only on that check's page, never during set-up or in chat." in rc_li25[5]
   and [k for k, x in enumerate(rc_li25) if "subscription" in x.lower()] == [5],
   "check 25, U1 and U4: route C has 7 clicks; click 6 names the six launchers in order and says to paste the token "
   "only on the subscription check's page")
ok(sorted(plan["verification"]["v4_fix25"]["lists"]["route C launchers (U4)"]) == sorted(LAUNCH25),
   "check 25, U4: the recorded launcher list is the one route C names")
h17_, p17_, _ = how_pass("R6-W17")
h17_, p17_ = html.unescape(h17_), html.unescape(p17_)
ok(h17_.startswith("When I say it is next, you paste your subscription token into the test profile in use")
   and h17_.endswith("then 'API key only' set, then the token removed.")
   and "'API key only' is chosen while both are saved; then the token is removed, and Settings says only your API key is "
       "saved ('Claude: connected (API key)'); the next task uses the key; no file holds the token." in p17_  # check 27
   and h17_ == lines["R6-W17"]["how"] and p17_ == lines["R6-W17"]["pass"],
   "check 25, U1 (e); check 26, V1 and V5; check 27, W4: R6-W17's card says the token is pasted into the test profile in use when "
   "the check is next; 'API key only' is set, then the token removed; the next task uses the key")
# U1 (b): R6-W17's order
w17m25 = I["R6-W17"]["method"]
STEPS25 = ["(1) Before-record, taken immediately before this check starts",
           "(2) The owner pastes the subscription token himself, never in chat: in Settings -> Accounts and keys he "
           "presses 'Open the setup assistant'",  # check 27, W4 page[5]
           "(3) Settings -> Basics -> 'Which Claude does the work' (apps/ui/src/pages/CredentialPolicySection.tsx:133",
           "(4) One small coder task",
           "(5) Switch-back, right after that task (or its second task, if Git was missing): while both credentials "
           "are still saved, 'Which Claude does the work' is set to 'API key only' (packages/billing/src/policy.ts:22, "
           ":37)",  # check 26, V5 page[5]
           "(6) After-record, taken only after the switch-back",
           "(7) Scans, names only, never content",
           "(8) The first paid Windows task after this check (normally R6-W18's) must show the API-key route"]
pos25 = [w17m25.find(x_) for x_ in STEPS25]
ok(all(w17m25.count(x_) == 1 for x_ in STEPS25) and pos25 == sorted(pos25) and -1 not in pos25
   and pos25[6] < w17m25.find("C:\\FrTest\\logs\\find-test-token.ps1") < pos25[7]
   and "policy.ts:189-193" in w17m25 and "cmdkey /delete" in w17m25 and "keyring.ts:50-61" in w17m25
   and "'Claude: connected (API key)' (SettingsPage.tsx:938-943)" in w17m25,
   "check 25, U1 (b): R6-W17 runs before-record, paste, subscription rule, one task, switch-back (API key only, token "
   "removed, both read back), after-record, scans, then the next task's API-key route")
ok('reads "kind":"api_key" and "driver":"loop" (billing-pick.ts:778-789' in w17m25
   and ("C:\\FrTest\\home\\logs\\daemon-shell.log, or C:\\FrTest\\home2\\logs\\daemon-shell.log on R6-W16b's yes "
        "route (apps/desktop/src-tauri/src/supervisor.rs:26, :43-45") in w17m25  # check 26, V1: the profile in use
   and "If it shows the subscription route, R6 stops and the owner is asked" in w17m25,
   "check 25, U1 (c): the next paid Windows task's 'billing source picked' line must show the API-key route")
st25 = RUNP["R6"]["stops"]
ok(len(st25) == 6 and '"kind":"subscription", "driver":"sdk"' in st25[5] and "stop R6 and ask the owner" in st25[5]
   and "daemon-shell.log" in st25[5],
   "check 25, U1 (c): R6 has 6 stops; the sixth stops R6 if the next task after R6-W17 uses the subscription")
ok(plan["verification"]["v4_fix25"]["lists"]["r6_order"] == RUNP["R6"]["item_ids"]
   and RUNP["R6"]["item_ids"].index("R6-W17") + 1 == RUNP["R6"]["item_ids"].index("R6-W18"),
   "check 25, U1 (d): R6-W17 keeps its place, right before R6-W18")
LEAD_BAR26_ = ("the test profile in use has no subscription token and API key only is selected, read back; the newest "
               "'billing source picked' line written after the switch-back shows the API-key route")
ok(LEAD_BAR26_ in I["R6-W17"]["bar"] and w17m25.count("So after the check " + LEAD_BAR26_ + " (step (8) below).") == 1,
   "check 25, U1 (e); check 26, V1: R6-W17's method and bar name the switch-back in the lead's words, for the test "
   "profile in use and the newest line after the switch-back")
ok(("the subscription token in the test profile in use (Credential Manager, forerunner-step4, or forerunner-step4b on "
    "R6-W16b's yes route), saved only inside R6-W17: pasted at its start and, right after its task (or its second task, "
    "if Git was missing), 'API key only' set and then the token removed, both read back") in I["R6-W20"]["method"],
   "check 25, U1 (e); check 26, V1: R6-W20's list of PC changes says the token is saved in the test profile in use and "
   "removed inside R6-W17")
q4p25 = html.unescape(re.search(rf'<li id="q-{QNUM["Q4"]}">.*?</li>\s*(?=<li id="q-|</ol>)', H, re.S).group(0))
ok(("On Windows you paste the token only when I say that check is next; right after its task (or its second task, if "
    "Git was missing) the app is set to 'API key only' and then the token is removed, both shown to you on screen, and "
    "the next task must use the API key.") in q4p25,
   "check 25, U1 (e); check 26, V5: question 4 on the page says the token is pasted when the check is next; 'API key "
   "only' is set, then the token removed, right after its task (or its second)")
# U2: R7-03's end record; the rule on question 4, question 9 and the Windows intro
m703_25 = I["R7-03"]["method"]
ok("take an end record with the same command as R6-W17's after-record (route C: record-end.cmd), written to "
   "C:\\FrTest\\logs\\claude-end.txt" in m703_25
   and "every entry under %USERPROFILE%\\.claude that is new or changed between them" in m703_25
   and "with .claude.json's sha256 and size in both records" in m703_25
   and "every other entry is listed as 'yours, not touched'" in m703_25
   and "claude-end.txt" in json.dumps(I["R7-03"].get("evidence", ""), ensure_ascii=False),
   "check 25, U2: R7-03 takes an end record and lists every new or changed .claude entry; others are 'yours, not "
   "touched'")
U2_RULE25_ = "remove only the entries that check made, and only if you agree"
q9p25 = html.unescape(re.search(rf'<li id="q-{QNUM["Q9"]}">.*?</li>\s*(?=<li id="q-|</ol>)', H, re.S).group(0))
win_intro25 = html.unescape(re.search(r"<p>Nothing on your PC is connected to this session yet\..*?</p>", H,
                                      re.S).group(0))
ok(U2_RULE25_ in q4p25 and U2_RULE25_ in q9p25 and U2_RULE25_ in win_intro25
   and "the entries you agree to" not in TEXT_ALL
   and U2_RULE25_ in json.dumps(QBY["Q4"], ensure_ascii=False) and U2_RULE25_ in json.dumps(QBY["Q9"], ensure_ascii=False),
   "check 25, U2: question 4, question 9 and the Windows intro say 'remove only the entries that check made, and "
   "only if you agree'")
# U3: the token-prefix searches read the pattern file; the owner's own script looks for the exact token
SCAN25_P = 'findstr /s /i /m /l /g:"C:\\FrTest\\logs\\scan-patterns.txt"'  # check 26, V5 plan[3]: with /i
n_fs25 = sum(s_.count("findstr /s") for s_ in LIVE24_STR)
ok(n_fs25 == 4 and sum(s_.count(SCAN25_P) for s_ in LIVE24_STR) == n_fs25
   and not any('/c:"sk-ant-' in s_ or "/c:\"github_pat_" in s_ for s_ in LIVE24_STR),
   "check 25, U3 (a): every names-only token search in the plan is findstr with the pattern file (4 of 4); no prefix "
   "on a command line")
ok("make-scan-patterns.cmd" in I["R6-W02"]["method"] or "make-scan-patterns" in json.dumps(I["R6-W02"]),
   "check 25, U3 (a): R6-W02 writes the pattern file once with the launcher")
ok("(Read-Host -AsSecureString)" in w17m25
   and "prints only file names and a count (never the value)" in w17m25
   and "clears the value at the end" in w17m25
   and "find-test-token.ps1 finds the test token in no file under %USERPROFILE%\\.claude" in I["R6-W17"]["bar"]
   and "Credential Manager" in I["R6-W17"]["bar"],
   "check 25, U3 (c), (d): find-test-token.ps1 asks for the token in a hidden prompt and prints names only; the bar "
   "says where the app keeps saved keys")
# U4: the small fixes
ok([r_["C"] for r_ in plan["windows"]["items_by_option"] if r_["item"] == "R6-W17"] == ["yes, with the launcher"],
   "check 25, U4: the Windows table's route C cell for R6-W17 is 'yes, with the launcher'")
ok("packages/runtime/src/session/executor.ts:693-696" in I["R3b-08"]["method"]
   and "executor.ts:697-699" not in I["R3b-08"]["method"],
   "check 25, U4: R3b-08 cites executor.ts:693-696")
R117_25 = "'Stop now' ends within 3 seconds once the app has the request, nothing more spent; the next Start reviews without rerunning."
R117_27 = R117_25.replace("; the next Start reviews", "; next Start reviews", 1)  # check 27, W3
ok(R117_27 != R117_25 and lines["R1-17"]["pass"].startswith(R117_27)
   and html.unescape(how_pass("R1-17")[1]).startswith(R117_27),
   "check 25, U4: R1-17's pass matches its bar, in the owner file and on the page (check 27: 'next Start', W3)")
with open(os.path.join(P, "owner", "revise-summary.json")) as fh:
    rs25 = json.load(fh)
ok("R1 lines 1-28 run on the installed fix build 037648c9" in rs25["changes"][13]
   and "runs 44.75 + fixes 14.5" in rs25["changes"][23]
   and close(T["hours_runs"], 44.75) and close(T["hours_fixes"], 14.5)
   and not any("a08c9618" in rs25["changes"][k_] or "42.75" in rs25["changes"][k_] for k_ in (13, 23)),
   "check 25, U4: the revise summary names build 037648c9 and the live hours (runs 44.75 + fixes 14.5)")
ok(len(lines["R0-04"]["title"].split()) == 11,
   "check 25, U4: R0-04's title has 11 words")
ok("The Docker steps make no model call; the full-review task does" in I["R6-W07"]["method"],
   "check 25, U4: R6-W07 says the Docker steps make no model call and the full-review task does")
# U5: the R7-03 card
h703_25, p703_25, _ = how_pass("R7-03")
h703_25, p703_25 = html.unescape(h703_25), html.unescape(p703_25)
ok("on your PC, show you new entries in .claude and whether .claude.json changed; remove only those the subscription "
   "check made, if you agree" in h703_25
   and p703_25.endswith("you saw the list; only agreed entries are gone, the rest untouched.")
   and h703_25 == lines["R7-03"]["how"] and p703_25 == lines["R7-03"]["pass"]
   and len(h703_25.split()) <= 45 and len(p703_25.split()) <= 45,  # check 26, V5 page[6]: this card's limit is 45
   "check 25, U5: R7-03's card shows the new .claude entries, removes only what that check made with the owner's yes, "
   "and its pass says the rest is untouched")
# owner words: plain, short, no internal codes in the lines changed in check 25
for x_ in ("R0-04", "R1-17", "R6-W17", "R7-03"):
    ok(len(lines[x_]["title"].split()) <= lim27(x_, "title"),
       f"check 25: {x_}'s title has 12 words at most (check 27: 18 for R6-W17's, W4 page[3])")
    for k_ in ("how", "pass"):
        s_ = lines[x_][k_]
        ok(len(s_.split()) <= lim27(x_, k_) and not ID_RX.search(s_)  # check 27: LIM27
           and not any(b_ in s_.lower() for b_ in ("check 25", "check 24", "%userprofile%", "c:\\frtest", "sha256",
                                                   "sk-ant-", "findstr", "cmdkey")),
           f"check 25: {x_}'s {k_} is plain and 35 words at most (check 26: 45 for R7-03's card; check 27: LIM27)")
OWN25 = json.dumps([cov, list(lines.values()), pq, pr], ensure_ascii=False)
for bad in ("check 25", "sk-ant-", "github_pat_", "Anthropic key", "Claude key", "Read-Host"):
    ok(bad not in TEXT_ALL and bad not in OWN25, f"check 25: no '{bad}' on the page or in the owner files")

# 9r. check 26's V1-V6 (plan, owner files and page)
v26 = plan["verification"].get("v4_fix26", {})
ok(list(plan["verification"])[-2] == "v4_fix26" and list(v26.get("decisions", {})) == [f"V{k}" for k in range(1, 7)]
   and all(v26.get(k) for k in ("v1_code", "v5_code", "v6_code", "applied", "lists", "deviations", "not_done_here"))
   and v26.get("totals", "").startswith("unchanged: planned 44.65, conditional 1.20, optional 3.35")
   and "V1-V6 add no model call" in v26.get("totals", ""),
   "check 26: verification.v4_fix26 is recorded, before v4_fix27 (check 27), with V1-V6, its code lists, applied list and totals (no model "
   "call added)")
ok(close(T["planned_usd"], 44.65) and close(T["conditional_usd"], 1.2) and close(T["optional_usd"], 3.35)
   and close(T["optional_conditional_usd"], 0.0) and close(T["retry_allowance_usd"], 5.0)
   and close(T["planned_plus_reserve_usd"], 65.85) and close(T["margin_usd"], 7.15)
   and close(T["margin_to_outer_bound_usd"], 28.95)
   and (RUNP["R6"]["usd"], RUNP["R6"]["items_planned_usd"], RUNP["R6"]["optional_usd"], RUNP["R6"]["stop_at_usd"])
   == (7.15, 7.15, 0.5, 10.0) and len(RUNP["R6"]["stops"]) == 6,
   "check 26: V1-V6 change no money: planned 44.65, conditional 1.20, optional 3.35, retries 5.00, bar end 65.85, "
   "margins 7.15 and 28.95; R6 USD 7.15 under its USD 10 stop, with 6 stops")
with open(os.path.join(P, "check26", "backup", "owner", "coverage.json")) as fh:  # check 26: fix25's output
    cov_b26 = json.load(fh)
ok([{k_: v_ for k_, v_ in r_.items() if not (k_ == "how" and r_["feature"] == SUB_ROW)} for r_ in cov_b26["rows"]] == \
   [{k_: v_ for k_, v_ in r_.items() if not (k_ == "how" and r_["feature"] == SUB_ROW)} for r_ in cov["rows"]] and cov_b26["counts"] == cov["counts"] and cov_b26["by_area"] == cov["by_area"],
   "check 26: V1-V6 change no coverage row, count or area total (check 27: W4 changes the subscription row's how)")
w17m26 = I["R6-W17"]["method"]
s4_26 = w17m26[w17m26.index("(4) One small coder task"):w17m26.index("(5) Switch-back")]
s5_26 = w17m26[w17m26.index("(5) Switch-back"):w17m26.index("(6) After-record")]
s8_26 = w17m26[w17m26.index("(8) The first paid Windows task"):w17m26.index("On route C the owner's launchers")]
MARK26_ = "C:\\FrTest\\logs\\switch-back-time.txt"
# V1: the token removal and the log check name forerunner-step4b and home2 for R6-W16b's yes route
ok("the one under forerunner-step4 (C:\\FrTest\\home), or, on R6-W16b's yes route, the one under forerunner-step4b "
   "(C:\\FrTest\\home2" in s5_26 and "packages/runtime/src/daemon/compose.ts:2022" in s5_26
   and "taking the profile from the FORERUNNER_HOME it runs under" in s5_26 and MARK26_ in s5_26,
   "check 26, V1: R6-W17's step (5) removes the token of the test profile in use: forerunner-step4, or "
   "forerunner-step4b (home2) on R6-W16b's yes route; the removal's time is written down")
ok("C:\\FrTest\\home\\logs\\daemon-shell.log, or C:\\FrTest\\home2\\logs\\daemon-shell.log on R6-W16b's yes route"
   in s8_26 and "the newest 'billing source picked' line written after the switch-back" in s8_26
   and "older lines do not count" in s8_26 and MARK26_ in s8_26,  # check 27: W1's words
   "check 26, V1: step (8) reads only the newest 'billing source picked' line written after the switch-back, in the "
   "log of the test profile in use (home or home2)")
b17_26 = I["R6-W17"]["bar"]
ok("forerunner-step4 with C:\\FrTest\\home\\logs\\daemon-shell.log, or forerunner-step4b with "
   "C:\\FrTest\\home2\\logs\\daemon-shell.log on R6-W16b's yes route" in b17_26
   and "forerunner-step4, or forerunner-step4b on R6-W16b's yes route" in I["R6-W20"]["method"]
   and "C:\\FrTest\\home2\\logs on R6-W16b's yes route" in RUNP["R6"]["stops"][5]
   and "the test profile in use (forerunner-step4, or forerunner-step4b on R6-W16b's yes route)" in QP["Q4"]["why"]
   and "the test profile in use" in lines["R6-W17"]["how"],
   "check 26, V1: R6-W17's bar, R6-W20's token entry, R6's sixth stop, question 4's why and the owner's R6-W17 card "
   "name the test profile in use")
ok("the next task's log" not in json.dumps([I["R6-W17"], RUNP["R6"]["setup"], RUNP["R6"]["stops"]], ensure_ascii=False),
   "check 26, V1: no R6-W17 text reads 'the next task's log' (only the newest line after the switch-back counts)")
# V1: the second run without Git keeps the same profile and changes only PATH
ok("this second run keeps the test profile in use and its FORERUNNER_HOME, C:\\FrTest\\home, or C:\\FrTest\\home2 on "
   "R6-W16b's yes route, and changes only PATH; it does not use nogit-home or the step4nogit profile" in s4_26,
   "check 26, V1: R6-W17's second run without Git keeps the test profile in use (its FORERUNNER_HOME) and changes only "
   "PATH")
# V2: check-route.cmd in route C's click 6 and launcher list, with a stop on STOP
rc26 = re.search(r'<div class="route"><h3>Route C:.*?</div>', H, re.S).group(0)
rc_li26 = [html.unescape(re.sub(r"<[^>]+>", "", x)) for x in re.findall(r"<li>(.*?)</li>", rc26, re.S)]
LAUNCH26 = ["make-scan-patterns.cmd", "record-before.cmd", "remove-test-token.cmd", "record-after.cmd",
            "find-test-token.ps1", "check-route.cmd", "record-end.cmd"]
ok(len(rc_li26) == 7 and all(rc_li26[5].count(x_) == 1 for x_ in LAUNCH26)
   and [rc_li26[5].index(x_) for x_ in LAUNCH26] == sorted(rc_li26[5].index(x_) for x_ in LAUNCH26)
   and "on STOP, or if you did not see 'Claude: connected (API key)' and the sentence that only your API key is saved, "
       "stop there and tell Claude" in rc_li26[5],
   "check 26, V2: route C's click 6 names check-route.cmd (between find-test-token.ps1 and record-end.cmd) and stops "
   "there on STOP")
ok(v26.get("lists", {}).get("route C launchers (V2)") == LAUNCH26 and "route C launchers (U4)" not in v26.get("lists", {}),
   "check 26, V2: the recorded launcher list is the one route C names, with check-route.cmd")
ok("'OK: API key'" in w17m26 and "'STOP: the subscription was used. Do not go on; tell Claude.'" in w17m26
   and "never any other log text" in w17m26 and "The checklist stops there on STOP" in w17m26
   and "check-route.cmd (8; check 26)" in w17m26,
   "check 26, V2: check-route.cmd prints only the OK or the STOP line; the checklist stops on STOP; R6-W17's launcher "
   "list names it")
# V3: R6's sixth stop and the page next to question 4 say what a yes and a no mean
st26 = RUNP["R6"]["stops"][5]
q4p26 = html.unescape(re.search(rf'<li id="q-{QNUM["Q4"]}">.*?</li>\s*(?=<li id="q-|</ol>)', H, re.S).group(0))
Q4_YN26 = ("If the next task still uses the subscription, I stop and ask you. Yes: I remove the token again, restart "
           "the app and check the next task again before the other paid Windows checks go on. No: those checks are "
           "reported as not tried. Either way the free Windows checks and the clean-up run.")
ok(st26.index("Yes: the token is removed again") < st26.index("only then do the remaining paid Windows checks go on")
   < st26.index("No: the remaining paid Windows checks are reported as not tried")
   < st26.index("Either way the free Windows checks and the clean-up (R7-03) run"),
   "check 26, V3: R6's sixth stop says what a yes and a no mean, and that the free checks and the clean-up run either "
   "way")
ok(Q4_YN26 in q4p26 and Q4_YN26 in QBY["Q4"]["why"],
   "check 26, V3: question 4 on the page says what a yes and a no mean at that stop")
# V4: route A's click 11, question 4 and the R6-W17 card name the second paste into find-test-token.ps1
LEAD_V4_26_ = ("After the switch-back, right-click C:\\FrTest\\logs\\find-test-token.ps1 -> Run with PowerShell and "
               "paste the same token into its hidden prompt; it prints only file names and a count.")
li17_26 = item_li("R6-W17")
note26 = re.search(r'<p class="cnote">(.*?)</p>', li17_26, re.S)
ok(ra_li[10].endswith(LEAD_V4_26_) and LEAD_V4_26_ in plan["windows"]["options"][0]["owner_clicks"][10],
   "check 26, V4: route A's click 11 (plan and page) adds the lead's sentence on the second paste")
ok("After that you paste the same token once more, into the hidden prompt of a search script that shows only file "
   "names and a count." in q4p26 and note26 is not None
   and "After the removal you paste the same token once more, into the hidden prompt of a search script that shows "
       "only file names and a count." in note26.group(1),
   "check 26, V4: question 4 and the R6-W17 card mention the second paste")
ok("route A: the session puts it in C:\\FrTest\\logs beforehand, as it does make-scan-patterns.cmd" in w17m26,
   "check 26, V4: R6-W17 says the session puts find-test-token.ps1 in C:\\FrTest\\logs on route A")
# V5: the owner's R6-W17 pass in the app's order
p17_26 = html.unescape(how_pass("R6-W17")[1])
pos_v5 = [p17_26.find(x_) for x_ in ("'API key only' is chosen while both are saved", "then the token is removed",
                                     "Settings says only your API key is saved ('Claude: connected (API key)')",
                                     "the next task uses the key", "no file holds the token")]  # check 27: W4
ok(-1 not in pos_v5 and pos_v5 == sorted(pos_v5) and p17_26 == lines["R6-W17"]["pass"]
   and len(p17_26.split()) <= lim27("R6-W17", "pass") and "'API key only' set, then the token removed" in
   lines["R6-W17"]["how"],  # check 27: 50 (W4 plan[4])
   "check 26, V5: R6-W17's card in the app's order: 'API key only' while both are saved, then the token removed, only "
   "the key shown, the next task on it")
# V5: every findstr prefix scan has /i; R6-W02 says why once
SCAN26_P = 'findstr /s /i /m /l /g:"C:\\FrTest\\logs\\scan-patterns.txt"'
ok(sum(s_.count("findstr /s") for s_ in LIVE24_STR) == 4 and sum(s_.count(SCAN26_P) for s_ in LIVE24_STR) == 4
   and not any("findstr /s /m" in s_ for s_ in LIVE24_STR + OWN24_STR) and "findstr /s /m" not in TEXT_ALL
   and I["R6-W02"]["method"].count("/i because findstr can miss matches when it searches for several case-sensitive "
                                   "literal strings of different lengths") == 1,
   "check 26, V5: every findstr prefix scan has /i (4 of 4); R6-W02 says why once")
# V5: question 9 lists the subscription token (owner, plan and page)
q9p26 = html.unescape(re.search(rf'<li id="q-{QNUM["Q9"]}">.*?</li>\s*(?=<li id="q-|</ol>)', H, re.S).group(0))
Q9_TOKEN26_ = ("your subscription token, saved in the test profile only for the subscription check and removed right "
               "after it")
ok(QBY["Q9"]["list"].count(Q9_TOKEN26_) == 1 and Q9_TOKEN26_ in q9p26
   and "your subscription token, saved in the test profile in use only for the subscription check and removed right "
       "after it" in QP["Q9"]["question"],
   "check 26, V5: question 9's PC-change list (owner, page and plan) names the subscription token")
# V5: R7-03's route C entry
ok([(r_["A"], r_["C"], r_["B"]) for r_ in plan["windows"]["items_by_option"] if r_["item"] == "R7-03"]
   == [("yes", "yes, with the launcher", "excluded (hard rules)")],
   "check 26, V5: the Windows table's route C cell for R7-03 is 'yes, with the launcher'")
# V5: the three switch-back sentences
for where_, s_ in (("question 4", q4p26), ("route A's click 11", ra_li[10]), ("route C's click 6", rc_li26[5])):
    ok("right after its task (or its second task, if git was missing)" in s_.lower()
       and "right after its one task" not in s_,
       f"check 26, V5: {where_} says 'right after its task (or its second task, if Git was missing)'")
# V5: the R7-03 card keeps the projects and voice folder promise and the history promise, 45 words for this card only
h703_26, p703_26, _ = how_pass("R7-03")
p703_26 = html.unescape(p703_26)
ok("your projects and voice folder as before" in p703_26 and "set-up files undone without rewriting history" in p703_26
   and all(x_ in p703_26 for x_ in ("Nothing running", "no test keys left", "step P profile unchanged unless you allowed",
                                     "scan finds 0 files", "evidence kept", "you saw the list"))
   and p703_26 == lines["R7-03"]["pass"] and len(p703_26.split()) <= 45,
   "check 26, V5: the R7-03 card keeps the plan bar's promises, your projects and voice folder and the history one "
   "included, in 45 words at most")
ok([x_ for x_ in lines if len(lines[x_]["how"].split()) > 35 or len(lines[x_]["pass"].split()) > 35]
   == [x_ for x_ in lines if x_ in ("R0-04", "R1-17", "R2-05", "R5b-04", "R5c-07", "R5c-22", "R6-W16b", "R6-W17", "R7-03")]
   and all(len(lines[x_][k_].split()) <= lim27(x_, k_) for x_ in lines for k_ in ("title", "how", "pass")),
   "check 26, V5: only R7-03's card goes past 35 words, and none past its limit (check 27: also the cards whose limit "
   "W2-W4 raised, each within it)")
# V6: R6-W17 and totals.known_limits record the missing remove button; the card says it in plain words
NOTE_LEAD26 = ("The app has no button to remove a saved Claude sign-in, so I remove it for you with a Windows command; "
               "this goes on the list of things to fix.")
ok("The missing removal is recorded as a finding for the fix phase" in w17m26
   and "the finding that the app cannot remove a saved Claude credential" in json.dumps(I["R6-W17"]["evidence"])
   and "apps/ui/src/pages/SettingsPage.tsx:947-1019" in T["known_limits"][-1]
   and "runner-key-cli.ts:97-104" in T["known_limits"][-1] and len(T["known_limits"]) == 6,
   "check 26, V6: R6-W17 records the missing remove button as a finding, and totals.known_limits has the line")
ok(note26 is not None and html.unescape(note26.group(1)).startswith(NOTE_LEAD26)
   and pr.get("card_note") == {"R6-W17": html.unescape(note26.group(1))} and H.count('<p class="cnote">') == 1
   and ".cnote{" in re.search(r"<style>(.*?)</style>", H, re.S).group(1),
   "check 26, V6: the R6-W17 card says the app has no button to remove a saved Claude sign-in, in the lead's words")
# owner words: plain, short, no internal codes in the texts changed in check 26
OWN26_T = [lines["R6-W17"]["how"], lines["R6-W17"]["pass"], lines["R7-03"]["pass"], QBY["Q4"]["why"],
           Q9_TOKEN26_, pr["card_note"]["R6-W17"], ra_li[10], rc_li26[5]]
for s_ in OWN26_T:
    ok(not ID_RX.search(s_) and "check 2" not in s_ and "(check" not in s_, f"check 26: plain owner words ({s_[:50]}...)")
for bad in ("cmdkey", "Read-Host", "%USERPROFILE%", "FORERUNNER_HOME", "forerunner-step4"):
    ok(bad not in pr["card_note"]["R6-W17"], f"check 26: the card note does not say '{bad}'")
OWN26 = json.dumps([cov, list(lines.values()), pq, pr], ensure_ascii=False)
for bad in ("check 26", "sk-ant-", "github_pat_", "Anthropic key", "Claude key"):
    ok(bad not in TEXT_ALL and bad not in OWN26, f"check 26: no '{bad}' on the page or in the owner files")

# 9s. check 27's W1-W4 (plan, owner files and page). The earlier checks changed for it (each message says 'check 27'):
# the verification order (v16 to v26 one place back), the coverage comparisons (the subscription row's how), H7's
# route A click 11, the word limits of Q1-Q8, S1-S8, T1-T9, check 25 and check 26 (LIM27), M2's R6-W16b pass limit,
# T6's and check 25 U1 (e)'s and check 26 V5's R6-W17 pass, T9's R0-04 how, check 25 U1 (b)'s step (2), check 25 U4's
# R1-17 pass ('next Start') and check 26 V1's step (8) words
w17m27 = I["R6-W17"]["method"]
s2_27 = w17m27[w17m27.index("(2) The owner pastes"):w17m27.index("(3) Settings")]
s4_27 = w17m27[w17m27.index("(4) One small coder task"):w17m27.index("(5) Switch-back")]
s5_27 = w17m27[w17m27.index("(5) Switch-back"):w17m27.index("(6) After-record")]
s8_27 = w17m27[w17m27.index("(8) The first paid Windows task"):w17m27.index("On route C the owner double-clicks check-route.cmd")]
cr_27 = w17m27[w17m27.index("On route C the owner double-clicks check-route.cmd"):w17m27.index("On route C the owner's launchers")]
ls_27 = w17m27[w17m27.index("On route C the owner's launchers"):w17m27.index("Source steps (map-windows.json W-17):")]
PS_UTC27_ = "(Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')"
TS_EX27_ = "2026-12-21T10:01:56.558Z"
# W1: switch-back-time.txt holds the UTC time in the log's ISO form, written with the lead's PowerShell command
ok(MARK26_ in s5_27 and PS_UTC27_ in s5_27 and "in UTC, in the ISO form the daemon's log lines start with" in s5_27
   and "never the PC's local time" in s5_27 and "packages/platform/src/log.ts:133" in s5_27 and ":163" in s5_27
   and "string order is time order" in s5_27,
   "check 27, W1: step (5) writes switch-back-time.txt in UTC, in the log's ISO form, with the lead's PowerShell "
   "command, never in local time")
ok(re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z", TS_EX27_) is not None and TS_EX27_ in s5_27,
   "check 27, W1: the example time has the form the PowerShell command and the log's toISOString() both give")
# W1: step (8) and check-route.cmd compare UTC text with UTC text and read daemon-shell.log.1 too
ok("the UTC time at the start of the line, its first field, is later than the UTC time in " + MARK26_ in s8_27
   and "compared as text" in s8_27 and "daemon-shell.log.1" in s8_27 and "rotate_log" in s8_27
   and "older lines in the log do not count" not in s8_27,
   "check 27, W1: step (8) compares the line's UTC time as text with the file's and reads daemon-shell.log.1 too")
ok("comparing that UTC time as text with the first field of each line" in cr_27
   and "%FORERUNNER_HOME%\\logs\\daemon-shell.log and, if it exists, %FORERUNNER_HOME%\\logs\\daemon-shell.log.1" in cr_27,
   "check 27, W1: check-route.cmd compares the UTC time as text and reads daemon-shell.log and daemon-shell.log.1")
rc27 = re.search(r'<div class="route"><h3>Route C:.*?</div>', H, re.S).group(0)
rc_li27 = [html.unescape(re.sub(r"<[^>]+>", "", x)) for x in re.findall(r"<li>(.*?)</li>", rc27, re.S)]
ok(len(rc_li27) == 7 and "writes the time to " + MARK26_ + " in UTC, the form the app's log lines start with, for "
   "example " + TS_EX27_ in rc_li27[5]
   and "it reads only log lines whose UTC time is later than that time, in daemon-shell.log and, if there is one, "
       "daemon-shell.log.1" in rc_li27[5]
   and rc_li27[5] == re.sub(r"^\d+\. ", "", {o_["id"]: o_ for o_ in plan["windows"]["options"]}["C"]["owner_clicks"][5]),
   "check 27, W1: route C's click 6 (page and plan) says the time is written in UTC and check-route.cmd reads both logs")
# W2: R0-04's card names at least three faults, the count of the rest, and that the placeholder went to Anthropic
h004_27 = html.unescape(how_pass("R0-04")[0])
F004_27 = [x_ for x_ in ("Stop presses took 12 to 24 seconds", "covers the run bar", "CHF 3.00 against a 0.50",
                         "without reading it back") if x_ in h004_27]
M004_27 = I["R0-04"]["method"]
LIST004_27 = M004_27[M004_27.index("Findings for the fix phase, by name: ") + len("Findings for the fix phase, by name: "):
                     M004_27.index(". Afterwards fr-p's checksum")]
depth_, n004_27 = 0, 1
for i_, ch_ in enumerate(LIST004_27):
    depth_ += (ch_ == "(") - (ch_ == ")")
    n004_27 += depth_ == 0 and LIST004_27.startswith("; ", i_)
ok(len(F004_27) >= 3 and n004_27 == 10 and "and " + {6: "six"}.get(n004_27 - len(F004_27), "?") + " more" in h004_27
   and "a sign-in placeholder went to Anthropic and was refused, 0 tokens, 0 cost" in h004_27
   and "Start was refused" not in h004_27 and "so the placeholder went to Anthropic (refused, 0 tokens, 0 cost)" in M004_27
   and h004_27 == lines["R0-04"]["how"] and len(h004_27.split()) <= 70,
   "check 27, W2: R0-04's card names 4 faults and 'six more' (R0-04's list of findings has 10), and says the "
   "placeholder went to Anthropic and was refused at 0 tokens, 0 cost (70 words at most)")
# W3: R1-17's pass has the 5-second rule with the rehearsal's 12 to 24 seconds; the six others the short form
R117_SENT27_ = ("The time from your press to the app getting it is timed too; over 5 seconds is a fault (the free "
                "rehearsal saw 12 to 24 seconds).")
SHORT27_ = "Press-to-app time over 5 seconds is a fault."
p117_27 = html.unescape(how_pass("R1-17")[1])
ok(R117_SENT27_ in p117_27 and p117_27 == lines["R1-17"]["pass"] and len(p117_27.split()) <= 60,
   "check 27, W3: R1-17's pass (page and owner file) times the press-to-app delay: over 5 seconds is a fault, the "
   "rehearsal saw 12 to 24 seconds")
for x_ in STOP27[1:]:
    p_ = html.unescape(how_pass(x_)[1])
    ok(p_.endswith(" " + SHORT27_) and p_.count(SHORT27_) == 1 and p_ == lines[x_]["pass"] and len(p_.split()) <= 60,
       f"check 27, W3: {x_}'s pass ends with the short press-to-app rule (60 words at most)")
cards27 = [html.unescape(m_.group(0)) for m_ in re.finditer(r'<li class="it"><div class="ith">.*?</li>', H, re.S)]
ref27 = [re.search(r'<span class="ref">ref ([^<]*)</span>', c_).group(1) for c_ in cards27]
ok(sorted({r_ for r_, c_ in zip(ref27, cards27) if SHORT27_ in c_}) == sorted(STOP27[1:])
   and {r_ for r_, c_ in zip(ref27, cards27) if R117_SENT27_ in c_} == {"R1-17"}
   and all(SHORT27_ in c_ for r_, c_ in zip(ref27, cards27) if r_ in STOP27[1:])
   and all(R117_SENT27_ in c_ for r_, c_ in zip(ref27, cards27) if r_ == "R1-17")
   and TEXT_ALL.count(SHORT27_) == sum(r_ in STOP27[1:] for r_ in ref27),
   "check 27, W3: on the page the short rule is on the six cards (each copy, the never-cut list's too) and the long "
   "one on R1-17's")
ok(ref27.count("R0-04") == 2 and all("<b>How:</b> " + h004_27 + "</p>" in c_ for r_, c_ in zip(ref27, cards27)
                                     if r_ == "R0-04"),
   "check 27, W2: both R0-04 cards on the page (its run and the never-cut list) show the new How line")
# W4: route C's click 6 sets 'API key only' before remove-test-token.cmd and names nogit-inuse.cmd
LAUNCH27 = ["make-scan-patterns.cmd", "record-before.cmd", "nogit-inuse.cmd", "remove-test-token.cmd",
            "record-after.cmd", "find-test-token.ps1", "check-route.cmd", "record-end.cmd"]
ok(all(rc_li27[5].count(x_) == 1 for x_ in LAUNCH27)
   and [rc_li27[5].index(x_) for x_ in LAUNCH27] == sorted(rc_li27[5].index(x_) for x_ in LAUNCH27)
   and rc_li27[5].index("'Which Claude does the work' -> 'API key only'") < rc_li27[5].index("remove-test-token.cmd"),
   "check 27, W4: route C's click 6 names the eight launchers in order, nogit-inuse.cmd among them, and sets 'API key "
   "only' before remove-test-token.cmd")
v27 = plan["verification"].get("v4_fix27", {})
ok(v27.get("lists", {}).get("route C launchers (W4)") == LAUNCH27
   and v26.get("lists", {}).get("route C launchers (V2)") == LAUNCH26,
   "check 27, W4: the recorded launcher list is the one route C names, with nogit-inuse.cmd (check 26's kept)")
ok("nogit-inuse.cmd" in s4_27 and "keeps FORERUNNER_HOME of the profile in use" in s4_27
   and "nogit-inuse.cmd (4, only if Git was missing; check 27)" in ls_27,
   "check 27, W4: R6-W17's step (4) and its route C launcher list name nogit-inuse.cmd")
# W4: the coverage row says two tasks on the PC if Git was missing (owner file and page)
SUB_HOW27_ = ("On Linux, the subscription test profile runs one chat answer and one task; on your PC one task (two if Git "
              "was missing), cut first if money runs short.")
ok(cov_after[SUB_ROW]["how"] == SUB_HOW27_ and len(SUB_HOW27_.split()) <= 30
   and "<tr><td>" + SUB_ROW + "</td><td><span class=\"chip st-d\">Tested, method still a draft</span></td><td>"
       + html.escape(SUB_HOW27_, quote=False) + "</td>" in H,
   "check 27, W4: the subscription coverage row (owner file and page) says 'on your PC one task (two if Git was "
   "missing)'")
# W4: R6-W17's pass is the lead's (48 words, limit 50) and its title the lead's (18 words)
L17_PASS27_ = ("The task runs, or the app says what is missing. 'API key only' is chosen while both are saved; then the "
               "token is removed, and Settings says only your API key is saved ('Claude: connected (API key)'); the next "
               "task uses the key; no file holds the token.")
T17_27_ = "Settings switched to the Claude subscription, then a small task runs (a second one if Git is missing)"
li17_27 = item_li("R6-W17")
ok(html.unescape(how_pass("R6-W17")[1]) == L17_PASS27_ == lines["R6-W17"]["pass"] and len(L17_PASS27_.split()) == 48
   and "'Claude: connected (API key)'" in L17_PASS27_,
   "check 27, W4: R6-W17's pass is the lead's 48 words and names 'Claude: connected (API key)'")
ok(lines["R6-W17"]["title"] == T17_27_ and T17_27_ in li17_27 and len(T17_27_.split()) == 18,
   "check 27, W4: R6-W17's title is the lead's (18 words, the limit for this card)")
# W4: route A's click 11 names the setup assistant's buttons; step (2) carries the code lines
ok(all(x_ in ra_li[10] for x_ in ("'Open the setup assistant'", "'Claude subscription'", "'Subscription token'"))
   and ".tsx" not in ra_li[10] and "never in chat" in ra_li[10]
   and ra_li[10] == re.sub(r"^\d+\. ", "", {o_["id"]: o_ for o_ in plan["windows"]["options"]}["A"]["owner_clicks"][10]),
   "check 27, W4: route A's click 11 (page and plan) names 'Open the setup assistant', 'Claude subscription' and "
   "'Subscription token', in plain words")
ok(all(x_ in s2_27 for x_ in ("'Open the setup assistant' (apps/ui/src/pages/SettingsPage.tsx:1023)",
                              "'Claude subscription' (apps/ui/src/pages/SetupPage.tsx:621)",
                              "'Subscription token' (SetupPage.tsx:688")),
   "check 27, W4: R6-W17's step (2) names the three controls with their code lines")
# W4: the card note, the known limit and the compose.ts citations
ok(note26 is not None and html.unescape(note26.group(1)).endswith(
       "'The test profile in use' is the second Windows test profile if one was made earlier, otherwise the first."),
   "check 27, W4: the R6-W17 card note says 'the second Windows test profile'")
ok("nothing deletes a saved Claude credential: packages/runtime/src/secrets/resolver.ts:92-94 only forwards a delete, "
   "and no caller uses it for one" in T["known_limits"][-1] and "calls a vault's delete except" not in T["known_limits"][-1],
   "check 27, W4: the known limit says nothing deletes a saved Claude credential (resolver.ts:92-94)")
LIVE27 = json.dumps({k: v for k, v in plan.items() if k not in ("verification", "changes_after_review")},
                    ensure_ascii=False)
ok("compose.ts:2022; check 27)" in I["R6-W01"]["method"] and "compose.ts:2020" not in LIVE27,
   "check 27, W4: R6-W01 (and R0-13) cite compose.ts:2022, where the vault is opened")
# the round's record, money and plain words
ok(list(plan["verification"])[-1] == "v4_fix27" and list(v27.get("decisions", {})) == ["W1", "W2", "W3", "W4"]
   and all(v27.get(k) for k in ("w1_code", "w2_list", "w4_code", "applied", "lists", "deviations", "not_done_here"))
   and v27.get("totals", "").startswith("unchanged: planned 44.65, conditional 1.20, optional 3.35")
   and "W1-W4 add no model call" in v27.get("totals", ""),
   "check 27: verification.v4_fix27 is the last record, with W1-W4, its code lists, applied list and totals (no model "
   "call added)")
ok(close(T["planned_usd"], 44.65) and close(T["conditional_usd"], 1.2) and close(T["optional_usd"], 3.35)
   and close(T["retry_allowance_usd"], 5.0) and close(T["planned_plus_reserve_usd"], 65.85)
   and close(T["margin_usd"], 7.15) and close(T["margin_to_outer_bound_usd"], 28.95)
   and (RUNP["R6"]["usd"], RUNP["R6"]["stop_at_usd"]) == (7.15, 10.0),
   "check 27: W1-W4 change no money: planned 44.65, conditional 1.20, optional 3.35, retries 5.00, bar end 65.85, "
   "margins 7.15 and 28.95; R6 USD 7.15 under its USD 10 stop")
with open(os.path.join(P, "check27", "backup", "owner", "coverage.json")) as fh:  # check 27: fix26's output
    cov_b27 = json.load(fh)
ok([r_["feature"] for r_ in cov["rows"] if r_ not in cov_b27["rows"]] == [SUB_ROW]
   and [{k_: v_ for k_, v_ in r_.items() if k_ != "how"} for r_ in cov_b27["rows"]]
   == [{k_: v_ for k_, v_ in r_.items() if k_ != "how"} for r_ in cov["rows"]]
   and cov_b27["counts"] == cov["counts"] and cov_b27["by_area"] == cov["by_area"],
   "check 27: only the subscription row's how changes; no status, count or area total")
OWN27_T = [h004_27, p117_27, L17_PASS27_, T17_27_, SUB_HOW27_, ra_li[10], rc_li27[5], html.unescape(note26.group(1))]
OWN27_T += [lines[x_]["pass"] for x_ in STOP27[1:]]
for s_ in OWN27_T:
    ok(not ID_RX.search(s_) and "check 2" not in s_ and "(check" not in s_ and ".ts:" not in s_,
       f"check 27: plain owner words ({s_[:50]}...)")
OWN27 = json.dumps([cov, list(lines.values()), pq, pr], ensure_ascii=False)
for bad in ("check 27", "Start was refused", "fr-4b", "fr-4c", "shelf-c", "shelf-q"):
    ok(bad not in TEXT_ALL and bad not in OWN27, f"check 27: no '{bad}' on the page or in the owner files")

# 11. design kept: tokens, light and dark, max width, overflow boxes, fonts
css = re.search(r"<style>(.*?)</style>", H, re.S).group(1)
ok(":root{--bg:#fff" in css and '@media (prefers-color-scheme:dark){:root:not([data-theme="light"])' in css
   and ':root[data-theme="dark"]{' in css and "body{background:var(--bg)" in css, "design: colour tokens, dark mode both ways, body background")
ok(".wrap{max-width:1080px" in css and ".svgw{overflow-x:auto}" in css and ".tw{overflow-x:auto}" in css, "design: max width and overflow boxes")
ok("family=IBM+Plex+Sans" in H and "Source+Serif+4" in H, "design: the two font families")
ok(".money .seg.yes{fill:var(--vio)}" in css and ".ref{" in css, "design: violet yes segment and the grey ref style")
ok(".money .segl.on-s1{fill:var(--bg)}.money .segl.on-s2{fill:var(--ink)}" in css and "a{color:var(--blue)}" in css,
   "design: run numbers and links read in light and dark")

print(f"page self-check passed: {len(done)} checks on {PAGE}")
