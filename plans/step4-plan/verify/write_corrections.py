import json
B = "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/step4-plan/"
n = json.load(open(B + "plan.v3.json"))
o = json.load(open(B + "plan.json"))
v = n["verification"]; t = n["totals"]; ot = o["totals"]
L = []
w = L.append
w("# Step 4 plan: corrections from the six verifiers (plan.v3.json)")
w("")
w("Merged on 20 Dec 2026 (verification date 2026-12-20T17:58Z), code at a08c9618. Source: plan.json. Result: plan.v3.json.")
w("Verifier corrections: 48 must, 62 should, 21 nit. Applied: 47 must (1 rejected), 61 should (1 rejected, 4 applied in part), all 21 nits.")
w("")
w("## Totals")
w("")
w("- planned_usd (non-optional, non-conditional items): %.2f (was 45.4, which was items 40.4 plus retry allowances 5.0)." % t["planned_usd"])
w("- conditional items (R5b-05, R5c-12): %.2f; retry allowances: %.2f; reserve: %.2f, now earmarked." % (t["conditional_usd"], t["retry_allowance_usd"], t["reserve_usd"]))
w("- planned + conditional + retry + reserve: %.2f; margin to USD 73: %.2f." % (t["planned_plus_reserve_usd"], t["margin_usd"]))
w("- optional_usd: %.2f (R3b-07, R4-07, R6-W11, R6-W17, R6-21); R6-22 adds 1.2 only if Q3 is yes." % t["optional_usd"])
w("- never_cut_usd: %.2f over %d items (was %.2f over %d). Added: R0-10, R3a-06, R3b-01, R4-01, R4-02." % (t["never_cut_usd"], len(t["never_cut_ids"]), ot["never_cut_usd"], len(ot["never_cut_ids"])))
w("- hours: %.2f before fixes (was %.1f), plus about 4-6 hours per fix." % (t["hours"], ot["hours"]))
w("- Run R6 stop: USD 10.00 (was 10.96). R3a stop: %.2f." % [r for r in n["runs"] if r["id"] == "R3a"][0]["stop_at_usd"])
w("")
w("## What changed and why")
w("")
for a in v["applied"]:
    w("- %s [%s] (%s): %s. Why: %s" % (a["item"], a["field"], a["source_dimension"], a["change"].rstrip("."), a["why"]))
w("")
w("## Corrections not taken, and why")
w("")
for r in v["rejected"]:
    w("- %s. Why: %s" % (r["correction"].rstrip("."), r["why"]))
w("")
w("## Questions")
w("")
w("- Dropped: Q5 (answered on 20 Dec: 'USD 73 is fine, more when needed'; the stop rule is now in totals.ledger_rule).")
w("- Changed: Q1 (default says what stays unproven), Q2 (default No; lists every dependent write), Q3 (only the owner adds the collaborator), Q4 (token under forerunner-step4), Q8 (U-024 failed, fix untried), Q9 (every PC change with its undo).")
w("- New: Q12 (fr-p vault), Q13 (test token on anthropics/skills), Q14 (fix the 80% fault and, if confirmed, repoRefOf before the runs that meet them).")
for q in n["questions"]:
    w("  - %s: %s Default: %s" % (q["id"], q["question"], q["default"]))
w("")
w("## Product findings (faults in the app or its harness)")
w("")
for f in v["product_findings"]:
    w("- %s. Evidence: %s Owner's rule: %s. Before step 4: %s (%s)." % (f["title"], f["evidence"], f["by_owner_rule"], "yes" if f["before_step4"] else "no", f["when"]))
open(B + "corrections.md", "w").write("\n".join(L) + "\n")
print(len(L))
