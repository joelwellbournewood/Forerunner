# 9n. check 22's Q1-Q8 (plan, owner files and page)
v22 = plan["verification"].get("v4_fix22", {})
ok(list(plan["verification"])[-1] == "v4_fix22" and list(v22.get("decisions", {})) == [f"Q{k}" for k in range(1, 9)]
   and all(v22.get(k) for k in ("q1_code", "q2_code", "q3_code", "q4_code", "q5_q6_code", "q7_code", "q8_code"))
   and v22.get("applied") and v22.get("totals", "").startswith("unchanged: planned 44.06"),
   "verification.v4_fix22 is recorded, last, with its code lists")
ok(close(T["planned_usd"], 44.06) and close(T["conditional_usd"], 1.55) and close(T["optional_usd"], 3.35)
   and close(T["optional_conditional_usd"], 0.0) and close(T["retry_allowance_usd"], 5.0)
   and close(T["planned_plus_reserve_usd"], 65.61) and close(T["margin_usd"], 7.39)
   and close(T["margin_to_outer_bound_usd"], 29.19),
   "Q1-Q8 change no cost: planned 44.06, conditional 1.55, optional 3.35, retries 5.00, bar end 65.61, margins 7.39 and "
   "29.19")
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
   and "Every walk that pressed Start ran on a profile with no credential saved" in I["R0-04"]["bar"]
   and "no row with a real model name" in I["R0-04"]["bar"] and "The rehearsal ledger is 0" not in I["R0-04"]["bar"]
   and "second free pass running; result in a later round" in I["R0-04"]["method"]
   and "with no key or sign-in saved" in html.unescape(h004),
   "Q7: R0-04 forbids a saved credential wherever Start is pressed (method, bar, page line)")
h007, _, li007 = how_pass("R0-07")
ok("the 'missing' state cannot be shown on this machine" in I["R0-07"]["method"]
   and "'missing' on the owner's PC only if Docker is absent there" in I["R0-07"]["bar"]
   and "'missing' only on your PC, if Docker is absent there" in html.unescape(h007)
   and "'missing' only on your PC, if Docker is absent." in cov_after[SANDBOX_ROW]["how"],
   "Q7: R0-07's 'missing' state is read on your PC or recorded as not tested")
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
        ok(len(s_.split()) <= 35 and not ID_RX.search(s_)
           and not any(b in s_.lower() for b in ("doctor", "variant", "check 22", "get /setup", "fr-4", "037648c9",
                                                 "300fd2d7", "s4-")),
           f"Q1-Q8: {x}'s {k} is plain and 35 words at most")
for r_ in (APPIMAGE_ROW, UPDATE_ROW, SANDBOX_ROW):
    ok(len(cov_after[r_]["how"].split()) <= 30 and not ID_RX.search(cov_after[r_]["how"]),
       f"Q5-Q7: the row '{r_}' has a plain how of 30 words at most")
for bad in ("not run, not failed", "health check, with no model money", "update an old version", "lib.cjs",
            "GET /setup", "grep -v"):
    ok(bad not in TEXT_ALL, f"Q1-Q8: no '{bad}' on the page")

