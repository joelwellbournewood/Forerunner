
# =====================================================================================================================
# M10d: revise-summary(.raw).json: totals and calendar refreshed from plan.v4.json (after the recompute above)
# =====================================================================================================================
REV_TOTALS_FROM_PLAN = ("planned_usd", "conditional_usd", "retry_allowance_usd", "reserve_usd", "planned_plus_reserve_usd",
                        "cap_usd", "margin_usd", "outer_bound_usd", "spent_before_usd", "owner_total_usd",
                        "margin_to_outer_bound_usd", "optional_usd", "optional_conditional_usd", "never_cut_usd",
                        "never_cut_count", "never_cut_ids", "hours_runs", "hours_fixes", "hours", "pause_rule")
assert list(rev["totals"]) == ["planned_usd", "conditional_usd", "conditional_ids", "retry_allowance_usd", "reserve_usd",
                               "planned_plus_reserve_usd", "cap_usd", "margin_usd", "outer_bound_usd",
                               "spent_before_usd", "owner_total_usd", "margin_to_outer_bound_usd", "optional_usd",
                               "optional_conditional_usd", "never_cut_usd", "never_cut_count", "never_cut_ids",
                               "hours_runs", "hours_fixes", "hours", "pause_rule", "runs", "v3_to_v4", "items_count",
                               "coverage_rows", "verification_v4_applied"], list(rev["totals"])
REV_COND_IDS = [i["id"] for i in p["items"] if i["conditional"] and not i["optional"]]
assert round(sum(I[x]["cost_usd"] for x in REV_COND_IDS), 2) == t["conditional_usd"] == 1.55
for tag_, obj_ in (("owner/revise-summary.json", rev), ("owner/revise-summary.raw.json", rev_raw)):
    rt_ = obj_["totals"]
    before_ = json.dumps({k: v for k, v in rt_.items() if k not in ("v3_to_v4", "verification_v4_applied")})
    for k_ in REV_TOTALS_FROM_PLAN:
        rt_[k_] = t[k_]
    rt_["conditional_ids"] = REV_COND_IDS
    rt_["runs"] = {r_["id"]: {"usd": r_["usd"], "items": r_["items_planned_usd"], "retry": r_["retry_allowance_usd"],
                              "optional": r_["optional_usd"], "stop": r_["stop_at_usd"], "hours": r_["hours"],
                              "range": r_["usd_range"]} for r_ in sorted(p["runs"], key=lambda r_: r_["order"])}
    rt_["items_count"] = len(p["items"])
    rt_["coverage_rows"] = len(p["coverage"]["features"])
    log(tag_ + " totals", "refreshed from plan.v4.json (were the v4 first draft's: planned 41.02, hours 57.25, 131 "
        "items): " + before_[:120] + "...")
    setv(obj_, "calendar", obj_["calendar"], t["calendar"], tag_)
assert rev == rev_raw and json.dumps(rev).isascii()
assert rev["totals"]["planned_usd"] == 42.22 and rev["totals"]["hours"] == 59.25 and rev["totals"]["items_count"] == 134
assert {k: rev["totals"][k] for k in ("v3_to_v4", "verification_v4_applied")} == json.loads(KEEP["revise totals history"])
assert not re.search(r"\b(2[1-9]|3[01]) Dec\b", json.dumps(rev["calendar"])), "the revise calendar is dated"

# =====================================================================================================================
# verification record
# =====================================================================================================================
LISTS18 = {"fallback_if_asked.runs_anyway": [e["item"] for e in FB["runs_anyway"]],
           "fallback_if_asked.not_tried": [e["item"] for e in FB["not_tried"]],
           "if_no.waits": len(NO["waits"]), "if_no.runs_anyway": len(NO["runs_anyway"]),
           "never_cut_held_on_no": NO_HELD_NC, "coverage row 80%": ROW80["items"],
           "never-cut parts only with a yes": [[e["item"], e["only_with"]] for e in NC_Q],
           "windows never-cut held on a no": ["R6-W02", "R6-W16"], "r6_order": RUNS["R6"]["item_ids"],
           "fix status": FIX_STATUS}
p["verification"]["v4_fix18"] = {
    "decisions": {
        "M1": "R2-04 sees the project's 80% words for sure, with no model call: once the project-budget part has ended, "
              "whichever of (a) or (b) came, with the project's spending at or past CHF 0.24, one task is kept ready "
              "(added with POST /projects/:id/tasks if none is) and Start is pressed once more; the session ends at "
              "once with the project's 80% words and runs no task, also while another task is paused at the project "
              "budget (m1_code). If the spending has reached CHF 0.30 no line is said, so the method first sets the "
              "budget to spending / 0.9 rounded up (the nearest no-model-call step). Bar (b) and the new step say the "
              "words are judged here in both outcomes; owner how/pass and unsure follow. '(R2-04 judges those words)' "
              "in R2-05, R2-06 and R6-W16b and the 80% row's how stay true.",
        "M2": "R6-W16b adds a second small task (Priority Low, no model call) before the first Start; after the pause "
              "at CHF 0.30 and before the raise, one Start with that task ready ends at once with the month's 80% "
              "words and runs no task; then the small task is cancelled, the cap raised to CHF 12 and the paused "
              "research task finishes. The Start does not disturb the paused task and the raise still wakes it "
              "(m2_code), so the 80% row keeps 'Windows: no new task starts'. Bar: the 80% words on Windows are judged "
              "here (spend at or past CHF 0.30: 'Windows 80% words not seen', R2-04 judges those words).",
        "M3": "R6-W02's method and bar add the home2 route: after a yes at R6-W16b's stop-and-ask, steps 2-4 run on "
              "C:\\FrTest\\home2; entries under forerunner-step4b (names only); findstr over both C:\\FrTest\\home and "
              "C:\\FrTest\\home2 finds 0 files. Owner pass: 'Entries for each test profile exist'.",
        "M4": "The typing of the key and token is its own line above R6-W16b on the page (owner/plain-runs.json "
              "before_check; gen_page.py shows it as a dashed line before the check and asserts it names a later check "
              "of the same run).",
        "M5": "Route A's click 6, runs[R6].setup, windows.facts[4] and the page's Windows money rule: if R6-W16b is cut "
              "for money, CHF 12 is set from the start.",
        "M6": "The Windows stop-and-ask (runs[R6].stops[4], R6-W16b's method, windows.facts[7], the page): yes = the "
              "owner types the key and token once more, in the second Windows test profile; no = the paid Windows "
              "checks wait for a fix and then need a second, shorter window at his PC with the fixed build installed, "
              "or are reported as not tried; the free Windows checks run either way. Question 1 (plan and page) adds "
              "that re-checking a Windows fix needs a second, shorter window.",
        "M7": "The never-cut section adds: if the Windows raise fails and the owner says no, R6-W16 and the paid step "
              "of R6-W02 also wait for the fix and are reported as not tried if it comes too late; with a yes they run "
              "on the second Windows test profile (computed on the page from WIN_PAID and the never-cut list).",
        "M8": "Fix status the same everywhere: R0-10, R0-15, R0-16 'done and accepted by an independent review'; R0-17 "
              "'being joined and checked now' (items, pre_step4_fixes[].status and why, plain-fixes, owner lines, "
              "totals.calendar, runs[R3a].setup, revise-summary). 'as in the accepted fix; re-read at the join' is now "
              "'as in the accepted fix, joined in the step 4 build', after re-reading the words in wt-s4-join: "
              "unchanged; only line numbers moved (m8_code); R0-16's citations now give the join's lines.",
        "M9": "Route (ii)-only text marked: runs[R2].setup (the raise back to CHF 40), runs[R2].stops[2] (with route "
              "(i)'s case: not tried, no question), R2-05's 'Variant A only' paragraph (route (ii) on Book swap shelf; "
              "route (i) in 'swap-money' with ics-more.md).",
        "M10": "(a) R0-10.method and totals.calendar: R3a-01 from the commit, R3a-02/03 also need live-8. (b) R5c-23 "
               "unsure: the allowance is read in Settings before the run. (c) the never-cut sentence adds the question-2 "
               "part, computed from the only_with entries. (d) revise-summary(.raw) totals and calendar from the plan; "
               "gen_page.py no longer reads revise-summary. (e) the fixes intro says 'and you have said go'. (f) one "
               "name per profile on the page: the test profile, the money-check profile, the spare test profile, the "
               "subscription test profile, the second Windows test profile. (g) question 6 adds forerunner-step4nogit, "
               "forerunner-step4b and C:\\FrTest\\home2. (h) header and the Time question: 14.5 h of fixes, 12 h of "
               "them already done.",
        "M11": "totals.fallback_if_asked.if_no.runs_anyway is put in the rule's order (check 17 moved R6-W16b and "
               "left the stored list in the old R6 order; the same 47 entries, so no count or text changes). R2-04's "
               "budget lines in chat use the words a fixed pattern understands ('set the project budget to <amount> "
               "CHF'), so neither they nor M1's extra step make a model call (m1_code). Every other finding of check "
               "17 is covered by M1-M10 (not_done_here lists what is left).",
    },
    "m1_code": M1_CODE,
    "m2_code": M2_CODE,
    "m8_code": M8_CODE,
    "lists": LISTS18,
    "deviations": [
        "M5: the page's money rule says 'If that check was cut for money, the cap is set to CHF 12 at the start "
        "instead.' ('set CHF 12 here' fits only the click).",
        "M9: R2-05's paragraph names route (i)'s profile as \"route (i)'s own fresh profile (see the first "
        "paragraph)\", not by its path: an earlier self-check keeps that path out of R2-05 after its "
        "'Verification 20 Dec' paragraph.",
        "M4: the typing is a separate line above R6-W16b (owner/plain-runs.json before_check), not a longer How line.",
        "M1: when the spending has reached CHF 0.30, the extra Start needs a budget set first (spending / 0.9, a "
        "raise, one Yes); the words then name that budget.",
    ],
    "applied": applied,
    "totals": "planned 42.22, conditional 1.55 (only-if-needed 1.00, yes-checks 0.55), optional 3.35, optional_conditional "
              "0.00, retries 5.00, planned_plus_reserve 63.77, margin 9.23, outer 31.03: unchanged (no cost changed: "
              "M1's and M2's extra Starts, task adds and the cancel make no model call). R6 USD 6.91 (optional 0.50, "
              "stop 10.00), R5c USD 6.20 (stop 9.30, range 4.3-9.2) unchanged. Hours 59.25 unchanged (runs 44.75, "
              "fixes 14.5, 12 of them done). Drafts 56; never-cut 47 (USD 22.71); coverage counts unchanged.",
    "not_done_here": [
        "The plan's date stays 2026-12-20 (the page's 'Plan of' stamp).",
        "No hours are added for a second, shorter Windows window (only after a failed raise and the owner's no, and "
        "only if a fix comes before the hand-over).",
        "totals.fallback_if_asked.runs_there[0].plain keeps 'the fresh profile' (it is not on the page; an earlier "
        "self-check reads it); the plan's own texts keep 'fresh test profile' where they name the path.",
        "revise-summary(.raw).json keep totals.v3_to_v4 and verification_v4_applied as history.",
        "R2-04's session-budget line 'set the budget per session to CHF 0.20' is kept: no fixed pattern was "
        "confirmed for it, so it may make one small chat call (within R2-04's estimate), and the method already "
        "offers Settings 'Budget per session' instead.",
        "The 80% coverage row's how keeps 'First fix the gap ...' (the row describes the plan's steps; unchanged, "
        "as M1 and M2 require it to stay true).",
    ],
}
