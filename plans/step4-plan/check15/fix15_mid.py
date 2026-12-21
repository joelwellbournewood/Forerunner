
# =====================================================================================================================
# recompute runs and totals (make_v4 formulas) and the texts that quote them
# =====================================================================================================================
EXPECT = {"planned": 42.27, "conditional": 1.55, "optional": 3.35, "optional_conditional": 0.0, "retry": 5.0,
          "ppr": 63.82, "margin": 9.18, "outer": 30.98}
before_runs = {r["id"]: (r["items_planned_usd"], r["optional_usd"], r["usd"], r["stop_at_usd"]) for r in p["runs"]}
for r_ in p["runs"]:
    ids_ = r_["item_ids"]
    r_["items_planned_usd"] = round(sum(I[i]["cost_usd"] for i in ids_ if not I[i]["optional"]), 2)
    r_["optional_usd"] = round(sum(I[i]["cost_usd"] for i in ids_ if I[i]["optional"]), 2)
    r_["usd"] = round(r_["items_planned_usd"] + r_["retry_allowance_usd"], 2)
    r_["stop_at_usd"] = stop_at(r_["id"], r_["usd"])
    lo, hi = (float(x) for x in r_["usd_range"].split("-"))
    assert r_["usd"] <= hi + 1e-9, (r_["id"], "planned + retries pass the range's top")
changed_runs = {k: (before_runs[k], (r_["items_planned_usd"], r_["optional_usd"], r_["usd"], r_["stop_at_usd"]))
                for k, r_ in RUNS.items()
                if before_runs[k] != (r_["items_planned_usd"], r_["optional_usd"], r_["usd"], r_["stop_at_usd"])}
assert changed_runs == {}, changed_runs  # no cost changed this round
noi = [i for i in p["items"] if not i["optional"]]
planned = round(sum(i["cost_usd"] for i in noi if not i["conditional"]), 2)
conditional_usd = round(sum(i["cost_usd"] for i in noi if i["conditional"]), 2)
optional_usd = round(sum(i["cost_usd"] for i in p["items"] if i["optional"] and not i["conditional"]), 2)
optional_conditional = float(round(sum(i["cost_usd"] for i in p["items"] if i["optional"] and i["conditional"]), 2))
retry = round(sum(r_["retry_allowance_usd"] for r_ in p["runs"]), 2)
reserve = t["reserve_usd"]
assert reserve == 15.0
ppr = round(planned + conditional_usd + retry + reserve, 2)
margin = round(73.0 - ppr, 2)
margin_outer = round(94.80 - ppr, 2)
got = {"planned": planned, "conditional": conditional_usd, "optional": optional_usd,
       "optional_conditional": optional_conditional, "retry": retry, "ppr": ppr, "margin": margin, "outer": margin_outer}
assert got == EXPECT, ("the recomputed totals differ from the expected figures: stop and report", got)
t.update(planned_usd=planned, conditional_usd=conditional_usd, optional_usd=optional_usd,
         optional_conditional_usd=optional_conditional, retry_allowance_usd=retry, planned_plus_reserve_usd=ppr,
         margin_usd=margin, margin_to_outer_bound_usd=margin_outer)
hours_runs = round(sum(float(r_["hours"]) for r_ in p["runs"]), 2)
assert hours_runs == HOURS_RUNS_NEW == t["hours_runs"] and round(hours_runs + t["hours_fixes"], 2) == HOURS_NEW == t["hours"]
assert t["hours_note"] == KEEP["hours_note"]  # no hours change: the J9 read and the J12 reading take minutes
cond_needed = [i for i in noi if i["conditional"] and not YES.match(i["conditional"])]
cond_yes = [i for i in noi if YES.match(i["conditional"] or "")]
needed_usd = round(sum(i["cost_usd"] for i in cond_needed), 2)
yes_usd = round(sum(i["cost_usd"] for i in cond_yes), 2)
assert (needed_usd, yes_usd) == (1.0, 0.55), (needed_usd, yes_usd)
assert [i["id"] for i in cond_yes] == ["R5c-15", "R6-W05", "R6-W14", "R6-W21"], [i["id"] for i in cond_yes]
pos = {i["id"]: k for k, i in enumerate(p["items"])}
order = [r_["id"] for r_ in p["runs"]]
nc = sorted((i["id"] for i in p["items"] if i["never_cut"]), key=lambda x: (order.index(I[x]["run"]), pos[x]))
assert t["never_cut_ids"] == nc == KEEP["never_cut_ids"] and t["never_cut_count"] == len(nc) == 47
assert t["never_cut_usd"] == round(sum(I[x]["cost_usd"] for x in nc), 2) == 22.71
assert p["draft_items"] == [i["id"] for i in p["items"] if i["status"] == "draft"]

DESC = {"R3b-07": "CAL-1d", "R4-07": "Podman on Linux", "R6-W11": "Podman on Windows",
        "R6-W17": "the Windows subscription", "R6-22": "X-10, two people", "R6-W21": "Windows voice",
        "R5c-15": "Find skills from anthropics/skills", "R6-W05": "long paths", "R6-W14": "Windows reserved names",
        "R0-12": "set-up commits", "R1-04": "skills from the repository", "R1-15": "our runbook on main",
        "R5c-18": "the conflict card"}
opt_free = [i for i in p["items"] if i["optional"] and not i["conditional"]]
part_q = [i for i in p["items"] if i.get("needs_question_for")]
part_qs = sorted({q for i in part_q for q in i["needs_question_for"]})
NOTES = {
    "optional_note": (
        "Optional items that need no yes (%s) add about USD %.2f; they are not in planned_plus_reserve_usd. Checks "
        "that run only with the owner's yes are counted in conditional_usd as if he says yes, about USD %.2f: %s. No "
        "optional item needs a yes (optional_conditional_usd USD %.2f). Items with one part that needs a yes "
        "(needs_question_for): %s, all %s. R6-21 (reviewer calibration on Windows) was dropped in v4."
        % (", ".join("%s: %s" % (i["id"], DESC[i["id"]]) for i in opt_free), optional_usd, yes_usd,
           and_list(["%s (%s, %s)" % (i["id"], DESC[i["id"]], YES.match(i["conditional"]).group(1)) for i in cond_yes]),
           optional_conditional, ", ".join("%s (%s)" % (i["id"], DESC[i["id"]]) for i in part_q),
           " and ".join(part_qs))),
    "totals_note": (
        "planned_usd is the sum of cost_usd over non-optional, non-conditional items. conditional_usd is counted on "
        "top in planned_plus_reserve_usd, as if every such item runs: the checks that run only if an earlier run did "
        "not already show the result (%s, about USD %.2f) and the checks that run only with the owner's yes, counted "
        "as if he says yes (%s, about USD %.2f). The runs' retry allowances (retry_allowance_usd) are counted on top "
        "too. optional_usd sums the optional items, which need no yes; optional_conditional_usd the optional items "
        "that need a yes (none now, USD %.2f). never_cut_usd sums every never-cut item, the conditional ones (%s) "
        "included. hours = hours_runs (%.2f, the runs) + hours_fixes (%.1f, pre_step4_fixes) = %.2f."
        % (", ".join(i["id"] for i in cond_needed), needed_usd, ", ".join(i["id"] for i in cond_yes), yes_usd,
           optional_conditional, ", ".join(x for x in nc if I[x]["conditional"]), t["hours_runs"], t["hours_fixes"],
           t["hours"])),
}
regen = []
for key, text in NOTES.items():
    if t[key] != text:
        regen.append(key)
        log(f"totals.{key}", f"{t[key]!r} -> {text!r}")
        t[key] = text
assert regen == [], regen  # no figure, group or hour changed
for v in (planned, conditional_usd, retry, ppr, margin, margin_outer):
    assert "USD %.2f" % v in p["overview"]["money"], v

# ---------- plan coverage derived fields (fix9's rule) ----------
CUT_PART_FEATS = {"S4-41": "R1-11"}


def eff_rank(fid, it):
    if it["cut_rank"] is not None:
        return it["cut_rank"]
    cp = it.get("cut_part")
    if cp and CUT_PART_FEATS.get(fid) == it["id"]:
        return cp["rank"]
    return None


def classify(f):
    fid, its = f["feature_id"], [I[x] for x in f["step4_items"]]
    if not its:
        return "", None, False, f["category"], f["promise"]
    st = {i["status"] for i in its}
    fod = "firm" if st == {"firm"} else ("draft" if st == {"draft"} else "mixed")
    ranks = [eff_rank(fid, i) for i in its if eff_rank(fid, i) is not None]
    low = min(ranks) if ranks else None
    allc = all(eff_rank(fid, i) is not None or i["optional"] for i in its)
    base = [i for i in its if not YES.match(i["conditional"] or "")]
    if not base:
        qs = sorted({YES.match(i["conditional"]).group(1) for i in its}, key=lambda q: int(q[1:]))
        cat = "not tested unless " + " or ".join(qs)
        promise = "only with the owner's yes (%s: %s), counted in the plan's total as if he says yes" % (
            ", ".join(qs), ", ".join(i["id"] for i in its))
        if allc and low:
            cat += "; cuttable only (first cut at rank %d)" % low
            promise += "; cut at rank %d if money runs short" % low
        return fod, low, allc, cat, promise
    b_st = {i["status"] for i in base}
    b_ranks = [eff_rank(fid, i) for i in base if eff_rank(fid, i) is not None]
    b_low = min(b_ranks) if b_ranks else None
    b_allc = all(eff_rank(fid, i) is not None or i["optional"] for i in base)
    if any(i["never_cut"] and not i["conditional"] and not i["optional"] for i in base):
        cat, promise = "never-cut", "promised: a never-cut item (" + ", ".join(
            i["id"] for i in base if i["never_cut"] and not i["conditional"]) + ")"
    elif all(i["optional"] for i in base):
        cat = "optional (first cut at rank %d)" % b_low if b_low else "optional"
        promise = "only if money and the owner's answers allow"
    elif all(i["conditional"] for i in base):
        cat, promise = "conditional", "only if: " + "; ".join(sorted({i["conditional"] for i in base}))
    elif b_allc:
        cat = "cuttable only (first cut at rank %d)" % b_low if b_low else "cuttable only"
        promise = "planned, but every item can be cut if money runs short"
    elif b_st == {"draft"}:
        cat, promise = "draft only", "planned; every item is a draft whose method may change after the rehearsal"
    else:
        cat, promise = "firm", "planned (not never-cut)"
    return fod, low, allc, cat, promise


feat_changes = []
for f in p["coverage"]["features"]:
    new_ = classify(f)
    old_ = (f["firm_or_draft"], f["lowest_cut_rank"], f["all_cuttable"], f["category"], f["promise"])
    if new_ != old_:
        feat_changes.append((f["feature_id"], old_, new_))
        log(f"coverage.features[{f['feature_id']}] derived fields", f"{old_} -> {new_}")
        f["firm_or_draft"], f["lowest_cut_rank"], f["all_cuttable"], f["category"], f["promise"] = new_
R511_FEATS = [f["feature_id"] for f in p["coverage"]["features"] if "R5c-11" in f["step4_items"]]
assert all(fc[0] in R511_FEATS for fc in feat_changes), feat_changes  # only features that hold R5c-11 can move
EXPECT_FEAT_CHANGES = FEAT_CHANGES_PINNED  # noqa: F821  (pinned below, after the first dry run)
assert [fc[0] for fc in feat_changes] == EXPECT_FEAT_CHANGES, feat_changes
assert (FEAT["S4-67"]["category"], FEAT["S4-67"]["lowest_cut_rank"], FEAT["S4-67"]["all_cuttable"]) == \
    ("cuttable only (first cut at rank 7)", 7, True)
assert (FEAT["S4-05"]["category"], FEAT["S4-05"]["lowest_cut_rank"], FEAT["S4-05"]["all_cuttable"]) == ("draft only", 7, False)

# ---------- owner coverage statuses, counts and by_area (fix9_owner's rule) ----------
STATUSES = ["tested", "tested (draft method)", CUT, "optional, only if money allows", "only with your yes",
            "not tested in step 4"]
NQF_ROWS = {"A conflict the agent cannot solve: its card and 'I resolved it'": ("R5c-18", "Q2")}
CUT_PART_ROWS = {"Stop an answer while it is being written": "R1-11"}  # rows that cover an item's cut part
for feat, (iid, q) in NQF_ROWS.items():
    assert q in (I[iid].get("needs_question_for") or {}), iid
for feat, iid in CUT_PART_ROWS.items():
    assert row(feat)["items"] == [iid] and I[iid]["cut_part"]["part"] == "stopping a chat answer midway"


def q_of(it):
    m = YES.match(it.get("conditional") or "")
    return m.group(1) if m else None


def status_of(r_):
    its = [I[x] for x in r_["items"]]
    if not its:
        return "not tested in step 4", None
    if r_["feature"] in NQF_ROWS:
        return "only with your yes", NQF_ROWS[r_["feature"]][1]
    qs = [q_of(it) for it in its]
    if all(qs):
        assert len(set(qs)) == 1, (r_["feature"], qs)
        return "only with your yes", qs[0]
    if r_["feature"] in CUT_PART_ROWS:
        return CUT, None
    qual = [it for it in its if not it["optional"] and it["cut_rank"] is None and q_of(it) is None]
    if qual:
        return ("tested" if any(it["status"] == "firm" for it in qual) else "tested (draft method)"), None
    non_opt = [it for it in its if not it["optional"]]
    if non_opt and all(it["cut_rank"] is not None for it in non_opt):
        return CUT, None
    if all(it["optional"] and q_of(it) is None for it in its):
        return "optional, only if money allows", None
    raise AssertionError(("no status rule fits", r_["feature"], r_["items"]))


R511_ROW = "'What is blocking this project?' names the chain and can lift a wait"
status_changes = []
for r_ in ROWS:
    st, q = status_of(r_)
    if r_["status"] != st:
        status_changes.append((r_["feature"], r_["status"], st))
        log(f"owner coverage.rows[{r_['feature']}].status", f"{r_['status']!r} -> {st!r}")
    r_["status"] = st
    if q:
        r_["question"] = q
    else:
        assert "question" not in r_, r_["feature"]
    assert r_["must_run"] == any(I[x]["never_cut"] for x in r_["items"]), r_["feature"]
assert status_changes == [(R511_ROW, "tested", "tested (draft method)")], status_changes  # J7
cov["counts"] = {"rows": len(ROWS), "areas": len({r_["area"] for r_ in ROWS}),
                 **{s: sum(1 for r_ in ROWS if r_["status"] == s) for s in STATUSES},
                 "must_run": sum(1 for r_ in ROWS if r_["must_run"])}
by_area_before = json.loads(json.dumps(cov["by_area"]))
cov["by_area"] = {a: {s: sum(1 for r_ in ROWS if r_["area"] == a and r_["status"] == s) for s in STATUSES}
                  for a in dict.fromkeys(r_["area"] for r_ in ROWS)}
EXPECT_COUNTS = {"rows": 171, "areas": 16, "tested": 84, "tested (draft method)": 36, CUT: 10,
                 "optional, only if money allows": 2, "only with your yes": 5, "not tested in step 4": 34,
                 "must_run": 55}
assert cov["counts"] == EXPECT_COUNTS, cov["counts"]
by_area_changed = {a: (by_area_before[a], cov["by_area"][a]) for a in cov["by_area"] if by_area_before.get(a) != cov["by_area"][a]}
assert list(by_area_changed) == ["Chat"] and set(by_area_before) == set(cov["by_area"]), by_area_changed
log("owner coverage.counts, coverage.by_area", f"recomputed by the status rule: tested 85 -> 84, tested (draft method) "
    f"35 -> 36; by_area Chat {by_area_changed['Chat'][0]} -> {by_area_changed['Chat'][1]}")

# =====================================================================================================================
# verification record
# =====================================================================================================================
p["verification"]["v4_fix15"] = {
    "decisions": {
        "J1": "R5c-19 (Import from GitHub) and R5c-20 (an added extension's Inbox card) make no model call on fr-4 (cost "
              "USD 0) and run there whatever the owner answers, as R2-07 does (a reached cap stops only model calls, "
              "hooks.ts:136-148): totals.fallback_if_asked.runs_anyway = %s; R5c-19 left fallback_if_asked.not_tried "
              "and R2-05's not-tried list; R5c-19's and R5c-20's methods say 'if fr-4's app cannot be started, this "
              "item is recorded as not tried'; R2-05, runs[R2].stops[2] and runs[R5c].setup say the same. if_no.plain "
              "(the page's 'no' sentence) is computed from the lists with the owner's titles: the known-limits check "
              "(R5c-21, no model call of its own, its rows rest on waiting steps) is named as waiting, and the checks "
              "that run either way are named by their titles; gen_page.py computes the same sentence and checks it "
              "equals if_no.plain. The page's separate 'still runs either way' sentence is folded into it."
              % ", ".join(ANY_IDS),
        "J2": "The page's yes-list reads 'Going on with a fresh test profile would leave those of these not yet run as "
              "not tried: ...' (R5c-19 no longer in it).",
        "J3": "The line under 'Checks that are never cut' adds 'Going on with a fresh test profile leaves one of them, "
              "\"%s\", with only its Settings step.', computed in gen_page.py from fallback_if_asked.not_tried, "
              "runs_there and never_cut_ids." % ttl("R4-01"),
        "J4": "R7-03's owner line: '" + L["R7-03"]["how"] + "' (35 words).",
        "J5": "R0-08's owner title: '" + L["R0-08"]["title"] + "' (12 words; the lead's wording has 14); the plan "
              "item's feature: '" + I["R0-08"]["feature"] + "'.",
        "J6": "R2-07 adds ', and, if R2-06 runs on fr-4c, its fr-4c part is read once more there right after R2-06'.",
        "J7": "R5c-11 is a draft (status firm -> draft; unsure: '" + I["R5c-11"]["unsure"] + "'); draft_items 55 -> 56; "
              "its owner line's status; the coverage row '" + R511_ROW + "' tested -> tested (draft method); counts "
              "tested 85 -> 84, tested (draft method) 35 -> 36; by_area Chat.",
        "J8": "The pull-request coverage row: '" + ROW_PR["how"] + "' (29 words): R1-12's cancelled task, R1-14's task "
              "with no file and R4-03's failing step-8 task open none.",
        "J9": "R0-06 step 0 adds one free GitHub REST read with " + TOKEN_B + " (GET /repos/<owner>/forerunner-sandbox, "
              "direct, header on stdin, nothing printed, only permissions.push kept in api/setup-token-b-push.json; no "
              "model call, no write); R0-06.unsure says what it cannot show; R6-22.unsure starts 'Whether the second "
              "account can write to forerunner-sandbox (checked at the gate, readiness step 0); if not, person B "
              "waits.' The secret-scan pattern file already holds " + TOKEN_B + "; a read leaves nothing to undo.",
        "J10": "The optional checks that spend in fr-4's app (%s; R6-W11 is on the owner's PC) start only if fr-4's "
               "month spend plus 1.5 times their estimate (USD %.2f and USD %.2f, about CHF %.2f and CHF %.2f) stays "
               "below fr-4's 80%% line at that time (CHF 32, or CHF 40 after R0-08's raise to CHF 50): risks[0], R0-08 "
               "and both methods say so; risks[0]'s 'which R0-08's raise to CHF 50 covers' still speaks of the planned "
               "figures without them (the runs' usd and usd_range leave optional items out)."
               % (", ".join(OPT_FR4), OPT_STOP["R3b-07"], OPT_STOP["R4-07"], OPT_STOP_CHF["R3b-07"], OPT_STOP_CHF["R4-07"]),
        "J11": "if_no.rule ends 'R7-02's real-model re-runs on fr-4 (of any item) wait with them; a fix whose re-run "
               "cannot run before the hand-over is reported as not re-checked.'; the page's 'no' sentence says 'Re-checks "
               "of fixes with the real model on the test profile wait too, and a fix that cannot be re-checked before "
               "the hand-over is reported as not re-checked.'",
        "J12": "R5c-17 adds a reading step: the Inbox right after Reopen, and, if the questions are not back, again after "
               "one Start; the bar (unchanged) is judged on these readings; a card that comes back only after Start is "
               "a finding to sort (R7-02). Code verified (j12_code). Evidence, unsure, sources and the owner line follow.",
        "J13": "R5c-11's source step: 'cancel an agent task that another task waits for, never the question task (also "
               "U-037-047); if only the question task has a task waiting on it, first ask Chat to make one agent task "
               "wait for another.'; its 'shelf-q' paragraph and the 'shelf-c' recipe (fallback_if_asked.setup and "
               "R2-05's copy) say the same.",
        "J14": "R2-05 route (i): fr-4b's cap is set to fr-4b's month spend plus CHF 0.30 (its 80% line not passed at "
               "Start while that spend is below CHF 1.20), so the bar's 'Left this month: CHF 0.30' holds; R0-16.unsure "
               "says the same. The source steps already set 'that spend plus CHF 0.30'.",
    },
    "j12_code": J12_CODE,
    "j1_lists": {"fallback_if_asked.runs_anyway": ANY_IDS, "fallback_if_asked.not_tried": [e["item"] for e in FB["not_tried"]],
                 "if_no.waits": NO["waits"], "if_no.runs_anyway": NO["runs_anyway"],
                 "if_no.waits_without_model_call": W0, "never_cut_held_on_no": NO_HELD_NC},
    "j10_figures": {"optional_fr4": OPT_FR4, "stop_usd": OPT_STOP, "stop_chf": OPT_STOP_CHF,
                    "fr4_route_ii_high_usd": fr4_ii_hi, "with_optional_high_usd": worst},
    "deviations": [
        "J5: the lead's title 'Monthly spending cap set to CHF 40; raised to CHF 50 only if needed' has 14 words; the "
        "title is 'Monthly spending cap: CHF 40, raised to CHF 50 only if needed' (12).",
        "J8: the row reads 'Every accepted task ...' without 'Check that', which would make it 31 words.",
        "J4: 'undo set-up files ... and undo the changes on your PC you approved' became 'undo set-up and approved PC "
        "changes' to fit the lead's words in 35.",
        "J1: R5c-20 also leaves 'or /home/frp/fr-4c only with the owner's yes': it now runs on fr-4 either way. The "
        "page's separate sentence 'The checks ... still run either way.' is folded into the 'no' sentence, which now "
        "names them ('Either way, these run: ...').",
        "J10: the rule is checked at each optional check's start; if both run and every later run reaches its high, "
        "fr-4's month could reach about USD %d (about CHF %d), past the CHF 40 line of the raised cap; risks[0] says so "
        "and points to R0-08's rule (no raise past the money the owner named)." % (WORST_USD, WORST_CHF),
        "J12: R5c-17's owner line now says 'read the Inbox (if the questions are not back, press Start once)'; its "
        "pass line and the plan bar are unchanged.",
        "J14: R0-16.unsure carried the old 'cap set to CHF 0.30' for route (i) and now says the same as R2-05.",
    ],
    "applied": applied,
    "totals": "unchanged: planned 42.27, conditional 1.55 (only-if-needed 1.00, yes-checks 0.55), optional 3.35, "
              "optional_conditional 0.00, retries 5.00, planned_plus_reserve 63.82, margin 9.18, outer 30.98; hours "
              "59.25 (runs 44.75, fixes 14.5). Drafts 55 -> 56 (R5c-11).",
    "not_done_here": [
        "The plan's date stays 2026-12-20 (the page's 'Plan of' stamp).",
        "owner/revise-summary*.json are only the page's fallback and are left as they are.",
        "The plan bar of R5c-17 is kept as it is; J12 says how it is judged.",
    ],
}
