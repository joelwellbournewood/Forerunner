

# ---------- the state this round starts from (fix17's output) ----------
EXPECT = {"planned": 42.22, "conditional": 1.55, "optional": 3.35, "optional_conditional": 0.0, "retry": 5.0,
          "ppr": 63.77, "margin": 9.23, "outer": 31.03}
assert (t["planned_usd"], t["conditional_usd"], t["optional_usd"], t["optional_conditional_usd"],
        t["retry_allowance_usd"], t["planned_plus_reserve_usd"], t["margin_usd"],
        t["margin_to_outer_bound_usd"]) == tuple(EXPECT.values())
assert (t["hours_runs"], t["hours_fixes"], t["hours"]) == (44.75, 14.5, 59.25)
assert list(p["verification"].keys())[-1] == "v4_fix17"
assert len(I) == 134 and len(L) == 134
ORDER = [r_["id"] for r_ in sorted(p["runs"], key=lambda r_: r_["order"])]
assert ORDER == ["R0", "R3a", "R1", "R2", "R3b", "R4", "R5a", "R5b", "R5c", "R6", "R7"], ORDER
assert RUNS["R5c"]["hours"] == 7.0 and RUNS["R6"]["hours"] == 6
assert (RUNS["R5c"]["usd"], RUNS["R5c"]["stop_at_usd"], RUNS["R5c"]["usd_range"]) == (6.2, 9.3, "4.3-9.2")
assert (RUNS["R6"]["usd"], RUNS["R6"]["optional_usd"], RUNS["R6"]["stop_at_usd"]) == (6.91, 0.5, 10.0)
R6_ORDER_NOW = ["R6-W20", "R6-W08", "R6-W01", "R6-W16b", "R6-W02", "R6-W03", "R6-W07", "R6-W09", "R6-W10", "R6-W11",
                "R6-W15", "R6-W12", "R6-W13", "R6-W04", "R6-W05", "R6-W06", "R6-W16", "R6-W17", "R6-W18", "R6-W14",
                "R6-W19", "R6-19", "R6-20", "R6-W21"]
assert RUNS["R6"]["item_ids"] == R6_ORDER_NOW, RUNS["R6"]["item_ids"]
assert (I["R6-W16b"]["cost_usd"], I["R6-W16b"]["cut_rank"], I["R6-W16b"]["status"], I["R6-W16b"]["never_cut"]) == \
    (1.0, 7, "draft", False)
assert (I["R5c-16"]["cost_usd"], I["R5c-16"]["cost_range"], L["R5c-16"]["cost_usd"]) == (0, "0-0", 0)
assert (I["R2-04"]["cost_usd"], I["R2-04"]["cost_range"]) == (0.6, "0.3-0.9")
FB = t["fallback_if_asked"]
NO = FB["if_no"]
assert list(FB) == ["trigger", "profile", "moves_only_with_owner_yes", "setup", "runs_there", "runs_anyway", "not_tried",
                    "if_yes", "if_no"]
assert list(NO) == ["rule", "computed_from", "waits", "runs_anyway", "not_tried", "plain"]
assert len(p["draft_items"]) == 56
STATUS_BEFORE = {x: (I[x]["status"], I[x]["never_cut"]) for x in ("R0-10", "R0-15", "R0-16", "R0-17")}
assert STATUS_BEFORE == {"R0-10": ("firm", True), "R0-15": ("firm", True), "R0-16": ("firm", True), "R0-17": ("firm", True)}
assert (I["R0-10"]["cost_usd"], I["R3a-02"]["never_cut"], I["R3a-03"]["never_cut"], I["R3a-06"]["never_cut"]) == \
    (0, True, True, True)
assert len(p["windows"]["facts"]) == 7 and len(p["windows"]["options"][0]["owner_clicks"]) == 12
FIX_IDS = ["R0-10", "R0-15", "R0-16", "R0-17"]
assert [f_["id"] for f_ in p["pre_step4_fixes"]] == FIX_IDS == [f_["id"] for f_ in pf] == [f_["id"] for f_ in rev["pre_step4_fixes"]]
assert all("status" not in f_ for f_ in p["pre_step4_fixes"]) and "before_check" not in pr
assert (I["R6-W16"]["never_cut"], I["R6-W02"]["never_cut"], I["R6-W16"]["cost_usd"], I["R6-W02"]["cost_usd"]) == \
    (True, True, 0.7, 0.01)


def keep_now():
    """What this round does not change; read at the start and checked unchanged at the end."""
    return {
        "Q3.answer": Q["Q3"]["answer"], "Q4.answer": Q["Q4"]["answer"], "owner Q3.answer": PQ["Q3"]["answer"],
        "owner Q2.default": PQ["Q2"]["default"], "R5c-23.bar": I["R5c-23"]["bar"], "R6-22.bar": I["R6-22"]["bar"],
        "reserve_note": t["reserve_note"], "hours_note": t["hours_note"], "R5c-11.bar": I["R5c-11"]["bar"],
        "R5c-17.bar": I["R5c-17"]["bar"], "pass R5c-11": L["R5c-11"]["pass"], "pass R5c-17": L["R5c-17"]["pass"],
        "pass R0-08": L["R0-08"]["pass"], "how R0-08": L["R0-08"]["how"], "R0-08.bar": I["R0-08"]["bar"],
        "R0-08.method": I["R0-08"]["method"], "R0-06.bar": I["R0-06"]["bar"], "R2-07.bar": I["R2-07"]["bar"],
        "R2-07.method": I["R2-07"]["method"], "R5c-19.bar": I["R5c-19"]["bar"], "R5c-20.bar": I["R5c-20"]["bar"],
        "R3b-07.bar": I["R3b-07"]["bar"], "R4-07.bar": I["R4-07"]["bar"], "if_no": json.dumps({k: (sorted(v) if k == "runs_anyway" else v) for k, v in NO.items()}, ensure_ascii=False),
        "fb.runs_there": json.dumps(FB["runs_there"]), "fb.runs_anyway": json.dumps(FB["runs_anyway"]),
        "fb.trigger": json.dumps(FB["trigger"]), "fb.setup": FB["setup"], "fb.not_tried": json.dumps(FB["not_tried"]),
        "if_yes.rule": FB["if_yes"]["rule"],
        "never_cut_ids": list(t["never_cut_ids"]), "cut_order": json.dumps(t["cut_order"]),
        "R0-16.gates": list(I["R0-16"]["gates"]), "R0-16.never_cut_reason": I["R0-16"]["never_cut_reason"],
        "R0-10.gates": list(I["R0-10"]["gates"]), "R7-02": json.dumps([I["R7-02"], L["R7-02"]], ensure_ascii=False),
        "R6-W16b cost": [I["R6-W16b"][k] for k in ("cost_usd", "cost_range", "cost_basis", "cut_rank", "status")],
        "R2-04 cost": [I["R2-04"][k] for k in ("cost_usd", "cost_range", "cost_basis")],
        "R5c-16 cost": [I["R5c-16"][k] for k in ("cost_usd", "cost_range", "conditional", "optional", "never_cut")],
        "items_by_option": json.dumps(p["windows"]["items_by_option"]), "risks": json.dumps(t["risks"]),
        "plain-fixes fixed": [(f_["id"], f_["title"], f_["before"], f_["hours"]) for f_ in pf],
        "fixes fixed": json.dumps([{k: v for k, v in f_.items() if k not in ("why", "kind", "status")}
                                   for f_ in p["pre_step4_fixes"]]),
        "revise other": json.dumps({k: v for k, v in rev.items() if k not in ("changes", "pre_step4_fixes", "totals",
                                                                              "calendar")}),
        "revise totals history": json.dumps({k: rev["totals"][k] for k in ("v3_to_v4", "verification_v4_applied")}),
        "revise changes other": json.dumps([c for k, c in enumerate(rev["changes"]) if k != 4]),
        "revise fixes fixed": json.dumps([{k: v for k, v in f_.items() if k != "why"} for f_ in rev["pre_step4_fixes"]]),
        "item keys": [list(i) for i in p["items"]], "item order": [i["id"] for i in p["items"]],
        "other runs": json.dumps([r_ for r_ in p["runs"] if r_["id"] not in ("R2", "R3a", "R6")]),
        "R2-05.bar": I["R2-05"]["bar"], "R2-06.bar": I["R2-06"]["bar"], "R2-06.method": I["R2-06"]["method"],
        "R6-W16": json.dumps([I["R6-W16"], L["R6-W16"]], ensure_ascii=False),
        "R6-W02 how": L["R6-W02"]["how"], "R6-W02 title": L["R6-W02"]["title"],
        "80% row": json.dumps(row("At 80% of a cap or budget, no new task starts and the app says so")),
        "plain-questions other": json.dumps([q_ for q_ in pq if q_["id"] not in ("Q1", "Q4", "Q9", "Q10")],
                                            ensure_ascii=False),
        "plain-runs other": json.dumps({k: v for k, v in pr.items() if k != "before_check"}, ensure_ascii=False),
        "questions other": json.dumps([q_ for q_ in p["questions"] if q_["id"] not in ("Q1", "Q9", "Q10")]),
    }


KEEP = keep_now()
