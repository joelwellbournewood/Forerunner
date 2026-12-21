#!/usr/bin/env python3
"""Check 15 fix round: apply the lead's decisions J1-J14 on the step 4 plan.

Reads the pre-round copies in check15/backup/ (plan.v4.json, gen_page.py, owner/*.json; md5-checked; gen_v4_md.py,
the revise-summary files and step4-test-plan.r14.html are only md5-checked), asserts every old text before replacing
it, applies J1-J14, recomputes the runs and totals with the make_v4 formulas, regenerates every text that quotes the
totals, counts or hours, recomputes the owner coverage statuses, counts and by_area, records verification.v4_fix15,
runs fix14's self-checks (adapted) plus this round's, and only then writes the live files: plan.v4.json, gen_page.py,
owner/coverage.json, owner/items-0.json, owner/items-1.json, owner/items-2.json (owner/plain-questions.json,
owner/plain-runs.json, owner/plain-fixes.json and owner/plain-cut-order.json are checked and written unchanged).
Re-runnable: every run starts from the backup copies.

J1:  R5c-19 and R5c-20 make no model call on fr-4 and run there whatever the owner answers, as R2-07 does
     (totals.fallback_if_asked.runs_anyway); R5c-19 leaves the not-tried list; the page's 'no' sentence names the
     checks that run either way by their titles, computed from the lists; the known-limits check is named as waiting.
J2:  the page's yes-list: 'those of these not yet run'.
J3:  the never-cut stop-and-ask line: the one never-cut check a yes leaves with only its Settings step (computed).
J4:  R7-03's owner line: 'the two settings you added for step 4', 'those two tokens'.
J5:  R0-08's owner title and feature: CHF 40, raised to CHF 50 only if needed.
J6:  R2-07: its fr-4c part is read once more right after R2-06 when R2-06 runs on fr-4c.
J7:  R5c-11 is a draft (unsure: whether 'shelf-q''s plan has a waiting task); draft_items, the owner line and coverage.
J8:  the pull-request coverage row: every accepted task that changed files.
J9:  R0-06 step 0: one free REST read with token B records permissions.push; R6-22.unsure points to it.
J10: the optional checks that spend in fr-4's app start only below fr-4's 80% line (risks[0], R0-08, R3b-07, R4-07).
J11: if_no.rule: R7-02's real-model re-runs on fr-4 wait; a fix not re-run before the hand-over is 'not re-checked'.
J12: R5c-17: read the Inbox right after Reopen; if the questions are not back, Start once and read again (code cited).
J13: R5c-11 cancels an agent task another waits for, never the question task; the 'shelf-c' recipe says the same.
J14: R2-05 route (i): fr-4b's cap is its month spend plus CHF 0.30 (and R0-16.unsure the same).

Run: python3 -I check15/fix15.py
Then: python3 -I gen_v4_md.py; python3 -I gen_page.py <plan-dir> <page.html>; python3 -I check15/page_selfcheck.py <page.html>
"""
import hashlib
import json
import os
import re
from decimal import Decimal, ROUND_HALF_UP

P = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
B = os.path.join(P, "check15", "backup")
BO = os.path.join(B, "owner")
OUT_PLAN = os.path.join(P, "plan.v4.json")
OUT_PAGE = os.path.join(P, "gen_page.py")
OUT_OWNER = os.path.join(P, "owner")

BACKUP_MD5 = {
    "plan.v4.json": "783305282c43dab8957d9d7f6d428056", "gen_page.py": "8002cb8f8a4739a05f6734e86d6ceb51",
    "gen_v4_md.py": "8ddbf3ddbd0aba3e4d008e9fde718a7b", "step4-test-plan.r14.html": "27535455f1a69ace3416211f0c927a95",
    "owner/coverage.json": "fdd1b191115648897ad3b6cffc569275", "owner/items-0.json": "be687aa7ba591fd06b37f0313e4edd53",
    "owner/items-1.json": "147de8f125266669dbad50c4b9ecbc78", "owner/items-2.json": "6f2e644b9f1c3eec1742768fc48f2604",
    "owner/plain-cut-order.json": "7c3b4cf30332e6224d33c6b4c68e8349",
    "owner/plain-fixes.json": "412679b5505c74f0d7f24de3e44bfc3c",
    "owner/plain-questions.json": "3a6e4ce5715aceea98e6a6c1ebb3541e",
    "owner/plain-runs.json": "09b8db76110d543da52c5ad162fb6e52",
    "owner/revise-summary.json": "690ad73ed27037a0ed613e3ae15d64f9",
    "owner/revise-summary.raw.json": "621abbc7bbb70b72665d6950af3f447a",
}
for name, want in BACKUP_MD5.items():
    with open(os.path.join(B, name), "rb") as f:
        assert hashlib.md5(f.read()).hexdigest() == want, ("backup is not the copy this script was written for", name)


def load(path):
    with open(path) as f:
        return json.load(f)


p = load(os.path.join(B, "plan.v4.json"))
cov = load(os.path.join(BO, "coverage.json"))
own = {k: load(os.path.join(BO, f"items-{k}.json")) for k in (0, 1, 2)}
pq = load(os.path.join(BO, "plain-questions.json"))
pr = load(os.path.join(BO, "plain-runs.json"))
pf = load(os.path.join(BO, "plain-fixes.json"))
cut_plain = load(os.path.join(BO, "plain-cut-order.json"))
UNCHANGED_OWNER = {"plain-questions.json": json.dumps(pq, ensure_ascii=False), "plain-runs.json": json.dumps(pr, ensure_ascii=False),
                   "plain-fixes.json": json.dumps(pf, ensure_ascii=False),
                   "plain-cut-order.json": json.dumps(cut_plain, ensure_ascii=False)}
with open(os.path.join(B, "gen_page.py")) as f:
    page_src = f.read()

I = {i["id"]: i for i in p["items"]}
Q = {q["id"]: q for q in p["questions"]}
RUNS = {r["id"]: r for r in p["runs"]}
WIN = {x["item"]: x for x in p["windows"]["items_by_option"]}
SRC = {s["source_id"]: s for s in p["coverage"]["sources"]}
FEAT = {f["feature_id"]: f for f in p["coverage"]["features"]}
t = p["totals"]
YES = re.compile(r"^only if (Q\d+) is yes$")
L = {}
for k in own:
    for ln in own[k]:
        assert ln["id"] not in L, ln["id"]
        L[ln["id"]] = ln
PQ = {q["id"]: q for q in pq}
PF = {f["id"]: f for f in pf}
ROWS = cov["rows"]

applied = []
written = []  # owner-facing strings written here: (where, text, word limit or None)


def log(where, what):
    applied.append({"where": where, "what": what})


def rep(obj, key, old, new, where, limit=None, owner=False):
    """Replace old by new in obj[key]; old must occur exactly once."""
    n = obj[key].count(old)
    assert n == 1, (where, key, n, old[:100])
    obj[key] = obj[key].replace(old, new, 1)
    if owner:
        written.append((f"{where}.{key}", obj[key], limit))
    log(f"{where}.{key}", f"{old!r} -> {new!r}")


def setv(obj, key, old, new, where, limit=None, owner=False):
    """Set obj[key] to new; its current value must equal old."""
    assert obj.get(key) == old, (where, key, obj.get(key) if not isinstance(obj.get(key), str) else obj.get(key)[:200])
    obj[key] = new
    if owner and isinstance(new, str):
        written.append((f"{where}.{key}", new, limit))
    log(f"{where}.{key}", f"{old!r} -> {new!r}")


def setl(lst, k, old, new, where, limit=None, owner=False):
    """Set lst[k] to new; its current value must equal old."""
    assert lst[k] == old, (where, k, lst[k][:200])
    lst[k] = new
    if owner:
        written.append((f"{where}[{k}]", new, limit))
    log(f"{where}[{k}]", f"{old!r} -> {new!r}")


def words(s):
    return len(s.split())


def half_up(x, q="0.01"):
    return float(Decimal(str(x)).quantize(Decimal(q), rounding=ROUND_HALF_UP))


def stop_at(run_id, usd):
    return 10.0 if run_id == "R6" else half_up(Decimal(str(usd)) * Decimal("1.5"))


def row(feature):
    hits = [r for r in ROWS if r["feature"] == feature]
    assert len(hits) == 1, (feature, len(hits))
    return hits[0]


def page_rep(tag, old, new):
    global page_src
    n = page_src.count(old)
    assert n == 1, (tag, n, old[:120])
    page_src = page_src.replace(old, new, 1)
    log(f"gen_page.py ({tag})", f"{old[:90]!r}... -> {new[:90]!r}...")


def fb_render(e):
    """How R2-05's lists name one entry of totals.fallback_if_asked (with its route, if it has one)."""
    if e["part"] == "all":
        base = e["item"]
    elif e["part"].startswith(("step", "row")):
        base = f"{e['item']} {e['part']}"
    else:
        base = f"{e['item']}'s {e['part']}"
    return f"{base} ({e['route']})" if e.get("route") else base


def hi_of(rng):
    return float(rng.split("-")[1])


def and_list(parts):
    return ", ".join(parts[:-1]) + " and " + parts[-1] if len(parts) > 1 else parts[0]


def ttl(x):
    """The owner's title as the page's stop-and-ask lines use it (gen_page.py's fb_title)."""
    return re.sub(r"\s*\((?:optional|only with your yes)\)$", "", L[x]["title"])


# ---------- the state this round starts from ----------
EXPECT_BEFORE = {"planned": 42.27, "conditional": 1.55, "optional": 3.35, "optional_conditional": 0.0, "retry": 5.0,
                 "ppr": 63.82, "margin": 9.18, "outer": 30.98}
assert (t["planned_usd"], t["conditional_usd"], t["optional_usd"], t["optional_conditional_usd"],
        t["retry_allowance_usd"], t["planned_plus_reserve_usd"], t["margin_usd"],
        t["margin_to_outer_bound_usd"]) == tuple(EXPECT_BEFORE.values())
assert (t["hours_runs"], t["hours_fixes"], t["hours"]) == (44.75, 14.5, 59.25)
assert list(p["verification"].keys())[-1] == "v4_fix14"
assert len(I) == 134 and len(L) == 134
ORDER = [r_["id"] for r_ in sorted(p["runs"], key=lambda r_: r_["order"])]
assert ORDER == ["R0", "R3a", "R1", "R2", "R3b", "R4", "R5a", "R5b", "R5c", "R6", "R7"], ORDER
assert RUNS["R5c"]["hours"] == 7.0 and RUNS["R6"]["hours"] == 6
assert RUNS["R5c"]["item_ids"][-2:] == ["R5c-23", "R6-22"]
assert (RUNS["R5c"]["usd"], RUNS["R5c"]["stop_at_usd"], RUNS["R5c"]["usd_range"], RUNS["R5c"]["retry_allowance_usd"]) == \
    (6.25, 9.38, "4.3-9.2", 0)
assert (I["R6-22"]["conditional"], I["R6-22"]["cut_rank"], I["R6-22"]["cost_usd"]) == ("", 7, 1.2)
assert (I["R6-W17"]["conditional"], I["R6-W17"]["cut_rank"], I["R6-W17"]["cost_usd"]) == ("", 7, 0.1)
FB = t["fallback_if_asked"]
NO = FB["if_no"]
assert list(FB) == ["trigger", "profile", "moves_only_with_owner_yes", "setup", "runs_there", "runs_anyway", "not_tried",
                    "if_no"]
assert list(NO) == ["rule", "computed_from", "waits", "runs_anyway", "not_tried", "plain"]
assert (I["R5c-19"]["cost_usd"], I["R5c-20"]["cost_usd"], I["R5c-19"]["status"], I["R5c-20"]["status"]) == \
    (0, 0, "draft", "draft")
assert (I["R5c-11"]["status"], I["R5c-11"]["cut_rank"], I["R5c-11"]["optional"], I["R5c-11"]["never_cut"]) == \
    ("firm", None, False, False)
assert len(p["draft_items"]) == 55
# kept as they are this round; checked unchanged at the end
KEEP = {"Q3.answer": Q["Q3"]["answer"], "Q4.answer": Q["Q4"]["answer"],
        "owner Q3.answer": PQ["Q3"]["answer"], "owner Q4.answer": PQ["Q4"]["answer"], "owner Q2.default": PQ["Q2"]["default"],
        "R5c-23.bar": I["R5c-23"]["bar"], "R6-22.bar": I["R6-22"]["bar"], "plain-fixes": json.dumps(pf, ensure_ascii=False),
        "R2-06.method": I["R2-06"]["method"], "reserve_note": t["reserve_note"], "hours_note": t["hours_note"],
        "R5c-11.bar": I["R5c-11"]["bar"], "R5c-17.bar": I["R5c-17"]["bar"],
        "pass R5c-11": L["R5c-11"]["pass"], "pass R5c-17": L["R5c-17"]["pass"], "pass R0-08": L["R0-08"]["pass"],
        "how R0-08": L["R0-08"]["how"], "R0-08.bar": I["R0-08"]["bar"], "R0-06.bar": I["R0-06"]["bar"],
        "R2-05.bar": I["R2-05"]["bar"], "R2-07.bar": I["R2-07"]["bar"], "R6-22.method": I["R6-22"]["method"],
        "R5c-19.bar": I["R5c-19"]["bar"], "R5c-20.bar": I["R5c-20"]["bar"], "R3b-07.bar": I["R3b-07"]["bar"],
        "R4-07.bar": I["R4-07"]["bar"], "if_no.waits": list(NO["waits"]), "if_no.runs_anyway": list(NO["runs_anyway"]),
        "if_no.not_tried": json.dumps(NO["not_tried"]), "fb.runs_there": json.dumps(FB["runs_there"]),
        "fb.trigger": json.dumps(FB["trigger"]), "never_cut_ids": list(t["never_cut_ids"])}
TOKEN_B = "FORERUNNER_TEST_GITHUB_TOKEN_B"
TOKEN_OAUTH = "FORERUNNER_TEST_CLAUDE_OAUTH_TOKEN"
FR4C = "/home/frp/fr-4c"
CUT = "planned, cut first if money runs short"
WT_ROW = "Work together with another person, each with their own GitHub account"
R207_TITLE = L["R2-07"]["title"]
assert R207_TITLE == "After the stops, every screen shows the same money figures"
R205_TITLE, R206_TITLE = L["R2-05"]["title"], L["R2-06"]["title"]
assert R205_TITLE == "The monthly cap stops work midway; raising it lets the task finish"
assert R206_TITLE == "Lowering the monthly cap mid-task stops it within 60 seconds"
SHELF_C = ("R5c-11", "R5c-17")
V13 = p["verification"]["v4_fix13"]
CUT7_RULE = V13["cut_rank_7_rule"]
H2_CODE, H4_CODE, H5_CODE = V13["h2_code"], V13["h4_code"], V13["h5_code"]
HOURS_RUNS_NEW, HOURS_NEW = 44.75, 59.25  # no hours change this round
NEW_CLICK = p["windows"]["options"][0]["owner_clicks"][10]
k7 = [k for k, c in enumerate(cut_plain) if c["rank"] == 7]
assert len(k7) == 1
cp7 = cut_plain[k7[0]]
rwt = row(WT_ROW)
PARAS_206 = [x for x in I["R2-06"]["method"].split("\n\n") if x.startswith("Where it runs: on route (i)")]
PARAS_207 = [x for x in I["R2-07"]["method"].split("\n\n") if x.startswith("R2-07 makes no model call")]
assert len(PARAS_206) == 1 and len(PARAS_207) == 1
R206_WHERE, R207_ADD = "\n\n" + PARAS_206[0], "\n\n" + PARAS_207[0]
ROUTE_206 = "route (ii) only; on route (i) R2-06 runs on the route (i) profile in swap-money, as written"
assert FB["runs_there"][0]["route"] == ROUTE_206 and NO["not_tried"][0]["route"] == ROUTE_206
R205_NO = ("If he says no, nothing moves to fr-4c: every item that needs a model call on fr-4 after the stop waits until "
           "fr-4's cap can be raised, the raise is tried again after each fix in step 4's fix phase (R7-02), and if it "
           "still cannot be raised before the hand-over those items are reported as not tried "
           "(totals.fallback_if_asked.if_no lists them).")
assert I["R2-05"]["method"].count(R205_NO) == 1
FB_SETUP_PREFIX = ("Only with the owner's yes at the stop-and-ask, first thing on " + FR4C + ", for R5c-11 and R5c-17 "
                   "(neither needs GitHub) and, on route (ii), R2-06's Variant B (last there): ")
assert FB["setup"].startswith(FB_SETUP_PREFIX)
SETUP_STEPS_OLD = FB["setup"][len(FB_SETUP_PREFIX):]
MONEY_NEW = ("One plan, about USD 0.10, paid from the runs' retry allowances (totals.retry_allowance_usd, USD 5.00), not "
             "from the reserve, whose earmarks already total USD 15 (totals.reserve_note).")
assert SETUP_STEPS_OLD.count(MONEY_NEW) == 1 and I["R2-05"]["method"].count(SETUP_STEPS_OLD) == 1
OLD_LIST = "; ".join(fb_render(e) for e in FB["not_tried"])
FB_THERE = "; ".join(fb_render(e) for e in FB["runs_there"])
assert I["R2-05"]["method"].count("recorded as not tried there, not passed: " + OLD_LIST + " (the last one because") == 1


# ---------- what waits and what runs anyway on a no (check 14's rule, unchanged) ----------
SCOPE = ["R2-06", "R2-07"] + [x for r_ in ORDER[ORDER.index("R3b"):] for x in RUNS[r_]["item_ids"]]


def profile_of(x):
    it = I[x]
    if it["run"] in ("R5a", "R5b"):
        return "bench home"  # the two test copies of the app
    if it["run"] == "R6":
        return "the owner's PC"
    if it["run"] == "R7":
        return "no app model call"  # judging (the owner's Claude allowance), fixes, clean-up, records
    if x == "R5c-23":
        return "/home/frp/fr-4s"
    return "/home/frp/fr-4"  # R6-22: person A is Book swap shelf on fr-4


def model_call(x):
    it = I[x]
    return it["cost_usd"] > 0 or it["cost_basis"].startswith("Inside the U-entry items")  # R5c-21's rows


NO_WAITS = [x for x in SCOPE if x != "R2-06" and profile_of(x) == "/home/frp/fr-4" and model_call(x)]
NO_ANYWAY = [x for x in SCOPE if x != "R2-06" and x not in NO_WAITS]
NO_HELD_NC = [x for x in t["never_cut_ids"] if x in NO_WAITS]
assert NO_WAITS == NO["waits"] and NO_ANYWAY == NO["runs_anyway"], "if_no's lists are not check 14's rule"
assert NO_HELD_NC == ["R3b-00", "R3b-01", "R3b-04", "R3b-05", "R3b-06", "R3b-08", "R4-01", "R4-02"], NO_HELD_NC
assert (len(NO_WAITS), len(NO_ANYWAY)) == (37, 46), (len(NO_WAITS), len(NO_ANYWAY))

# =====================================================================================================================
# J1: the items on fr-4 that make no model call run there whatever the owner answers, as R2-07 does
# =====================================================================================================================
NOMODEL_FR4 = [x for x in SCOPE if profile_of(x) == "/home/frp/fr-4" and not model_call(x)]
assert NOMODEL_FR4 == ["R2-07", "R5c-19", "R5c-20"], NOMODEL_FR4
k19 = [k for k, e in enumerate(FB["not_tried"]) if e["item"] == "R5c-19"]
assert len(k19) == 1 and FB["not_tried"][k19[0]] == {"item": "R5c-19", "part": "all", "plain": "the whole check"}
del FB["not_tried"][k19[0]]
log("totals.fallback_if_asked.not_tried", "removed R5c-19 (whole): it makes no model call and runs on fr-4 either way")
assert [e["item"] for e in FB["runs_anyway"]] == ["R2-07"]
FB["runs_anyway"] += [
    {"item": "R5c-19", "part": "all", "plain": "the check that importing from GitHub works with the test token"},
    {"item": "R5c-20", "part": "all", "plain": "the check of an added extension's Inbox card"},
]
log("totals.fallback_if_asked.runs_anyway", "added R5c-19 and R5c-20 (whole) after R2-07")
assert [e["item"] for e in FB["runs_anyway"]] == NOMODEL_FR4
ANY_IDS = [e["item"] for e in FB["runs_anyway"]]
ANY_LATER = [x for x in ANY_IDS if x != "R2-07"]
FB_LIST = "; ".join(fb_render(e) for e in FB["not_tried"])
assert "R5c-19" not in FB_LIST and FB_LIST == OLD_LIST.replace("R5c-19; ", "")
rep(I["R2-05"], "method", "recorded as not tried there, not passed: " + OLD_LIST + " (the last one because",
    "recorded as not tried there, not passed: " + FB_LIST + " (the last one because", "items[R2-05]")
rep(I["R2-05"], "method",
    "Whatever he answers, R2-07 still runs on fr-4: it makes no model call, and a reached cap stops only model calls "
    "(R2-07 gives the code; totals.fallback_if_asked.runs_anyway).",
    "Whatever he answers, %s still run on fr-4: they make no model call, and a reached cap stops only model calls "
    "(R2-07 gives the code; totals.fallback_if_asked.runs_anyway)." % and_list(ANY_IDS), "items[R2-05]")
rep(I["R2-05"], "method", "; every other item of R3b, R4 and R5c runs there as written (",
    "; every other item of R3b, R4 and R5c, except %s (they stay on fr-4, as above), runs there as written ("
    % and_list(ANY_LATER), "items[R2-05]")
R519_OLD = ("On the installed Linux app (profile /home/frp/fr-4 only: the fresh profile /home/frp/fr-4c, used only with the "
            "owner's yes at the stop-and-ask, has no project that holds forerunner-sandbox; if fr-4 cannot be used, this "
            "item is recorded as not tried), after R1,")
R519_NEW = ("On the installed Linux app (profile /home/frp/fr-4 only: the fresh profile /home/frp/fr-4c, used only with the "
            "owner's yes at the stop-and-ask, has no project that holds forerunner-sandbox; the item makes no model call, "
            "so it runs on fr-4 whatever the owner answers there, as R2-07 does: a reached cap stops only model calls, "
            "packages/runtime/src/enforcement/hooks.ts:136-148, totals.fallback_if_asked.runs_anyway; if fr-4's app "
            "cannot be started, this item is recorded as not tried), after R1,")
assert I["R5c-19"]["method"].startswith(R519_OLD)
rep(I["R5c-19"], "method", R519_OLD, R519_NEW, "items[R5c-19]")
R520_OLD = ("On the installed Linux app (profile /home/frp/fr-4, or /home/frp/fr-4c only with the owner's yes at the "
            "stop-and-ask, totals.fallback_if_asked).")
R520_NEW = ("On the installed Linux app, on profile /home/frp/fr-4 whatever the owner answers at the stop-and-ask: the "
            "item makes no model call (cost USD 0), and a reached cap stops only model calls "
            "(packages/runtime/src/enforcement/hooks.ts:136-148; R2-07 gives the code), so it runs there as R2-07 does "
            "(totals.fallback_if_asked.runs_anyway); if fr-4's app cannot be started, this item is recorded as not tried.")
assert I["R5c-20"]["method"].startswith(R520_OLD)
rep(I["R5c-20"], "method", R520_OLD, R520_NEW, "items[R5c-20]")
s2_old = RUNS["R2"]["stops"][2]
S2_ANY_OLD = ("Whatever he answers, R2-07 runs on fr-4 (it makes no model call, and a reached cap stops only model "
              "calls);")
S2_ANY_NEW = ("Whatever he answers, %s run on fr-4 (they make no model call, and a reached cap stops only model calls; "
              "totals.fallback_if_asked.runs_anyway);" % and_list(ANY_IDS))
assert s2_old.count(S2_ANY_OLD) == 1
setl(RUNS["R2"]["stops"], 2, s2_old, s2_old.replace(S2_ANY_OLD, S2_ANY_NEW), "runs[R2].stops")
rep(RUNS["R5c"], "setup",
    "R5c-21's rows that rest on them and R6-22 need 'Book swap shelf' or its results and run on fr-4 only).",
    "R5c-21's rows that rest on them and R6-22 need 'Book swap shelf' or its results and run on fr-4 only; %s make no "
    "model call and run on fr-4 whatever the owner answers, totals.fallback_if_asked.runs_anyway)." % and_list(ANY_LATER),
    "runs[R5c]")

# the page's 'no' sentence, computed from the lists with the owner's titles (gen_page.py computes the same and checks it)
W0 = [x for x in NO["waits"] if not I[x]["cost_usd"]]
assert W0 == ["R5c-21"], W0  # the known-limits check: no model call of its own, but its rows rest on waiting steps
assert set(ANY_IDS) <= set(NO["runs_anyway"]) and not set(ANY_IDS) & set(NO["waits"])
assert set(RUNS["R5a"]["item_ids"] + RUNS["R5b"]["item_ids"] + RUNS["R6"]["item_ids"] + RUNS["R7"]["item_ids"]
           + ANY_IDS + ["R5c-23"]) == set(NO["runs_anyway"])  # the groups the sentence names, and nothing else
q_ = ['"%s"' % ttl(x) for x in W0]
qa_ = ['"%s"' % ttl(x) for x in ANY_IDS]
IF_NO_PLAIN = (
    "If you say no, the checks that use the real model on the test profile wait until its cap can be raised there "
    "(after a fix, if needed)"
    + (", and so %s %s, which %s on their steps" % ("does" if len(q_) == 1 else "do", and_list(q_),
                                                    "rests" if len(q_) == 1 else "rest") if q_ else "")
    + "; if that never happens before the hand-over, the report lists them as not tried. Re-checks of fixes with the "
    "real model on the test profile wait too, and a fix that cannot be re-checked before the hand-over is reported as "
    "not re-checked. Either way, these run: the two test copies of the app, the Windows run, the subscription check, "
    "the check%s %s, and the final judging and records." % ("s" if len(qa_) > 1 else "", and_list(qa_)))
setv(NO, "plain", NO["plain"], IF_NO_PLAIN, "totals.fallback_if_asked.if_no")
assert "R2-07" in NO["rule"]

# =====================================================================================================================
# J11 (with J1): if_no.rule: R7-02's real-model re-runs on fr-4 wait; R2-07, R5c-19 and R5c-20 run either way
# =====================================================================================================================
RULE_OLD_TAIL = ("Everything else still runs: R5a, R5b, the Windows run (R6), R2-07, R5c-23, every item whose profile is "
                 "not fr-4, and the items on fr-4 that make no model call (R5c-19, R5c-20); R7-02's re-check of a "
                 "waiting item waits with it.")
RULE_NEW_TAIL = ("Everything else still runs: R5a, R5b, the Windows run (R6), R5c-23, every item whose profile is not fr-4, "
                 "and the items on fr-4 that make no model call (%s), which run there whatever he answers "
                 "(totals.fallback_if_asked.runs_anyway); R5c-21 makes no model call of its own but waits, because its "
                 "rows rest on the waiting items' steps. R7-02's real-model re-runs on fr-4 (of any item) wait with them; "
                 "a fix whose re-run cannot run before the hand-over is reported as not re-checked." % ", ".join(ANY_IDS))
assert NO["rule"].endswith(RULE_OLD_TAIL)
setv(NO, "rule", NO["rule"], NO["rule"][:-len(RULE_OLD_TAIL)] + RULE_NEW_TAIL, "totals.fallback_if_asked.if_no")
CF_OLD = "R7's items make no model call in the app."
CF_NEW = ("R7's items make no model call in the app; R7-02 runs either way, but its real-model re-runs on fr-4 wait with "
          "the waiting items (rule). The items on fr-4 that make no model call (%s) run there whatever the owner "
          "answers (totals.fallback_if_asked.runs_anyway)." % ", ".join(ANY_IDS))
rep(NO, "computed_from", CF_OLD, CF_NEW, "totals.fallback_if_asked.if_no")

# =====================================================================================================================
# J4: R7-03's owner line
# =====================================================================================================================
setv(L["R7-03"], "how",
     "Quit everything, delete test profiles and keys, undo set-up files, scan for secrets, reinstall your build and "
     "undo the changes on your PC you approved; you delete both environment settings and may revoke both tokens.",
     "Quit all, delete test profiles and keys, undo set-up and approved PC changes, scan for secrets, reinstall your "
     "build; you delete the two settings you added for step 4 and may revoke those two tokens.",
     "owner R7-03", 35, owner=True)

# =====================================================================================================================
# J5: R0-08's owner title and the plan item's feature
# =====================================================================================================================
setv(L["R0-08"], "title", "Monthly spending cap set to CHF 40; the raise dialog only viewed",
     "Monthly spending cap: CHF 40, raised to CHF 50 only if needed", "owner R0-08", 12, owner=True)
setv(I["R0-08"], "feature", "The app's own monthly cap set first; the raise dialog looked at without raising",
     "The app's own monthly cap set to CHF 40 first, raised to CHF 50 only if needed; the raise dialog looked at "
     "without raising", "items[R0-08]")

# =====================================================================================================================
# J6: R2-07 reads fr-4c's part once more right after R2-06 when R2-06 runs there
# =====================================================================================================================
rep(I["R2-07"], "method",
    "(the fresh profile of route (i), and /home/frp/fr-4c if R2-06 ran there) (totals.fallback_if_asked.runs_anyway).",
    "(the fresh profile of route (i), and /home/frp/fr-4c if R2-06 ran there), and, if R2-06 runs on fr-4c, its fr-4c "
    "part is read once more there right after R2-06 (totals.fallback_if_asked.runs_anyway).", "items[R2-07]")

# =====================================================================================================================
# J7: R5c-11 is a draft
# =====================================================================================================================
setv(I["R5c-11"], "unsure", "None.",
     "Whether the plan of 'shelf-q' has a task that waits for another, or Chat makes one wait.", "items[R5c-11]")
setv(I["R5c-11"], "status", "firm", "draft", "items[R5c-11]")
setv(L["R5c-11"], "status", "firm", "draft", "owner R5c-11")
old_drafts = list(p["draft_items"])
p["draft_items"] = [i["id"] for i in p["items"] if i["status"] == "draft"]
assert sorted(p["draft_items"]) == sorted(old_drafts + ["R5c-11"]) and len(p["draft_items"]) == 56
log("draft_items", "55 -> 56: R5c-11 added (in item order)")

# =====================================================================================================================
# J8: the pull-request coverage row
# =====================================================================================================================
ROW_PR = row("Each task opens a pull request")
setv(ROW_PR, "how",
     "Check that every task of 'Book swap shelf' that changes files, on Linux, and of the test project on your PC opens "
     "its own pull request with only its work.",
     "Every accepted task of 'Book swap shelf' that changed files, on Linux, and of the test project on your PC opens "
     "its own pull request with only its work.", "owner coverage.rows[Each task opens a pull request]", 30, owner=True)
for x, want in (("R1-12", "cancel"), ("R1-14", "no file"), ("R4-03", "step 8")):
    assert want.lower() in (I[x]["method"] + I[x]["bar"]).lower(), (x, want)

# =====================================================================================================================
# J9: R0-06 step 0 reads token B's push right with one free REST read; R6-22.unsure points to it
# =====================================================================================================================
R006_AT = "and that the owner has said go in this session."
R006_ADD = (
    " Once " + TOKEN_B + " is set, one free GitHub REST read with it, so that the second account's write access is "
    "known before R6-22: GET /repos/<owner>/forerunner-sandbox, sent direct like the expiry read below (curl --noproxy "
    "'*' -s -H @- https://api.github.com/repos/<owner>/forerunner-sandbox), the header 'Authorization: Bearer <token>' "
    "written to curl's stdin by the driver's own process from " + TOKEN_B + " (never printed, copied or read into the "
    "session), and the answer piped through jq so that only its permissions.push (true or false) is kept, in "
    "api/setup-token-b-push.json; nothing else is printed or saved. It makes no model call and no write. If "
    "permissions.push is not true, person B waits (R6-22).")
rep(I["R0-06"], "method", R006_AT, R006_AT + R006_ADD, "items[R0-06]")
rep(I["R0-06"], "unsure",
    "Whether a direct (no-proxy) call reaches api.github.com from this container is not checked; if it cannot, the "
    "expiry is recorded as unread.",
    "Whether a direct (no-proxy) call reaches api.github.com from this container is not checked; if it cannot, the "
    "expiry and the second account's push right are recorded as unread, and that right shows at person B's first push "
    "(R6-22). permissions.push gives the second account's own right on forerunner-sandbox; whether token B itself "
    "carries write access (a fine-grained token's own permissions) also shows only at that first push.", "items[R0-06]")
rep(I["R6-22"], "unsure",
    "Whether the second account can write to forerunner-sandbox (checked at person B's first push); if not, person B "
    "waits.",
    "Whether the second account can write to forerunner-sandbox (checked at the gate, readiness step 0); if not, person "
    "B waits.", "items[R6-22]")

# =====================================================================================================================
# J10: the optional checks that spend in fr-4's app start only below fr-4's 80% line
# =====================================================================================================================
USD_PER_CHF = 1.25
OPT_FR4 = [x for x in SCOPE if I[x]["optional"] and profile_of(x) == "/home/frp/fr-4" and model_call(x)]
assert OPT_FR4 == ["R3b-07", "R4-07"], OPT_FR4
assert [i["id"] for i in p["items"] if i["optional"]] == ["R3b-07", "R4-07", "R6-W11"]  # R6-W11 is on the owner's PC
OPT_STOP = {x: half_up(Decimal(str(I[x]["cost_usd"])) * Decimal("1.5")) for x in OPT_FR4}
OPT_STOP_CHF = {x: half_up(OPT_STOP[x] / USD_PER_CHF) for x in OPT_FR4}
assert (OPT_STOP, OPT_STOP_CHF) == ({"R3b-07": 4.13, "R4-07": 0.15}, {"R3b-07": 3.3, "R4-07": 0.12}), (OPT_STOP, OPT_STOP_CHF)
opt_usd_sum, opt_hi_sum = round(sum(I[x]["cost_usd"] for x in OPT_FR4), 2), round(sum(hi_of(I[x]["cost_range"]) for x in OPT_FR4), 2)
INAPP = ["R1", "R2", "R3b", "R4", "R5c"]
inapp_hi = round(sum(hi_of(RUNS[r_]["usd_range"]) for r_ in INAPP), 2)
pb_hi = round(hi_of(I["R6-22"]["cost_range"]) / 2, 2)
fr4_ii_hi = round(inapp_hi - pb_hi, 2)  # route (ii): the higher of fr-4's two shares (check 14, I3)
assert (inapp_hi, fr4_ii_hi, opt_usd_sum, opt_hi_sum) == (49.1, 48.1, 2.85, 3.8)
for x in OPT_FR4:  # the runs' usd and usd_range leave the optional items out
    r_ = RUNS[I[x]["run"]]
    assert hi_of(r_["usd_range"]) < sum(hi_of(I[y]["cost_range"]) for y in r_["item_ids"]) + r_["retry_allowance_usd"], x
worst = round(fr4_ii_hi + opt_hi_sum, 2)
WORST_USD, WORST_CHF = int(half_up(worst, "1")), int(half_up(worst / USD_PER_CHF, "1"))
assert (worst, WORST_USD, WORST_CHF) == (51.9, 52, 42) and WORST_CHF < 50
START_RULE = (
    "It spends in fr-4's app, so it starts only if fr-4's month spend plus 1.5 times its estimate (USD %.2f, about CHF "
    "%.2f at the plan's USD 1.25 per CHF) stays below fr-4's 80%% line at that time: CHF 32, or CHF 40 after R0-08's "
    "raise to CHF 50 (totals.risks); on /home/frp/fr-4c, used only with the owner's yes at the stop-and-ask, the same "
    "check is made against 80%% of the cap set there. Otherwise it is left out.")
rep(I["R3b-07"], "method", "Optional; use it if CAL-0 is not allowed, or as a product-path check on Windows. Linux,",
    "Optional; use it if CAL-0 is not allowed, or as a product-path check on Windows. "
    + START_RULE % (OPT_STOP["R3b-07"], OPT_STOP_CHF["R3b-07"]) + " Linux,", "items[R3b-07]")
setv(I["R4-07"], "method",
     "Draft: if Podman can be installed in the container, stop dockerd, start the Podman socket, Check again in "
     "Settings, run one Full review task.",
     "Draft: if Podman can be installed in the container, stop dockerd, start the Podman socket, Check again in "
     "Settings, run one Full review task. " + START_RULE % (OPT_STOP["R4-07"], OPT_STOP_CHF["R4-07"]), "items[R4-07]")
RISK_AT = "near the CHF 40 cap), which R0-08's raise to CHF 50 covers."
RISK_ADD = (
    " The optional checks that spend in fr-4's app (%s) are left out of these figures: each starts only if fr-4's "
    "month spend plus 1.5 times its estimate (%s) stays below fr-4's 80%% line at that time (CHF 32, or CHF 40 after "
    "R0-08's raise to CHF 50); otherwise it is left out. That check is made only when each starts and does not hold "
    "back the runs after it: if both run and every run reaches its high, fr-4's month could reach about USD %d (about "
    "CHF %d), past the 80%% line of the raised cap (CHF 40); then, as R0-08 says, nothing is raised past the money the "
    "owner named: pause and tell him."
    % ("; ".join("%s, about USD %.2f, high USD %.2f" % (x, I[x]["cost_usd"], hi_of(I[x]["cost_range"])) for x in OPT_FR4),
       "; ".join("USD %.2f, about CHF %.2f" % (OPT_STOP[x], OPT_STOP_CHF[x]) for x in OPT_FR4), WORST_USD, WORST_CHF))
assert t["risks"][0].count(RISK_AT) == 1
setl(t["risks"], 0, t["risks"][0], t["risks"][0].replace(RISK_AT, RISK_AT + RISK_ADD, 1), "totals.risks")
rep(I["R0-08"], "method", "which the raise to CHF 50 below covers (totals.risks).",
    "which the raise to CHF 50 below covers (totals.risks). The optional checks that spend in fr-4's app (%s) are not in "
    "these figures: each starts only if fr-4's month spend plus 1.5 times its estimate stays below fr-4's 80%% line at "
    "that time (CHF 32, or CHF 40 after the raise to CHF 50 below); otherwise it is left out (totals.risks)."
    % ", ".join(OPT_FR4), "items[R0-08]")

# =====================================================================================================================
# J12: R5c-17 reads the Inbox right after Reopen, and after one Start if the questions are not back
# =====================================================================================================================
J12_CODE = [
    "packages/runtime/src/daemon/server.ts:1923-1962: app.post(\"/tasks/:id/action\") is the route the Reopen button "
    "calls; Reopen maps to [\"task.reopen\", ref] at :1940; after taskCommand it only emits rt.events.emit(\"inbox\", {}) "
    "at :1961; no rt.syncApprovals() in the route (nor in taskCommand, server.ts:1735).",
    "packages/runtime/src/daemon/server.ts:1807-1813: a new task only the person can do 'is a question card at once "
    "(design §3.8), not at the next poll': if (added && added.status === \"ready\" && isPersonTask(added)) { await "
    "rt.syncApprovals(); rt.events.emit(\"inbox\", {}); } (:1810-1813).",
    "packages/commands/src/commands/task.ts:1814-1818: taskReopen, 'Reopen a cancelled task (Reopen), ...: it is ready "
    "again and joins the running session if it fits, else waits for the person's next Start'; :785 'reopen takes a "
    "cancelled or done task back to ready'.",
    "packages/runtime/src/session/person-questions.ts:60-62: 'syncPersonQuestions (run by syncApprovals: at start, after "
    "every answer and plan approval) files its questions at once and moves it ready -> needs_human'.",
]
R517_SRC = "\n\nSource steps (map-appchecks.json U-080):"
R517_ADD = (
    "\n\nReading after Reopen (check 15): right after pressing Reopen, read the Inbox and record whether the questions "
    "came back at once. If they did not, press Start once (if an agent task of the project is still ready, that Start "
    "runs it: record it) and read the Inbox again. The bar is judged on these readings: the questions back at once, or "
    "after that one Start, meet 'Reopen brings back the questions'; a card that comes back only after Start is also "
    "recorded as a finding to sort (R7-02). Why: the Reopen button's route, POST /tasks/:id/action "
    "(packages/runtime/src/daemon/server.ts:1923-1962), sends Reopen to task.reopen (:1940) and then only tells the Inbox "
    "to refresh (:1961); it does not run syncApprovals, which files a planned person task's questions 'at start, after "
    "every answer and plan approval' (packages/runtime/src/session/person-questions.ts:60-62), whereas adding a new "
    "person task files its card at once (server.ts:1807-1813). task.reopen makes the task 'ready again' and has it join "
    "the running session if it fits, 'else waits for the person's next Start' "
    "(packages/commands/src/commands/task.ts:1814-1818).")
rep(I["R5c-17"], "method", R517_SRC, R517_ADD + R517_SRC, "items[R5c-17]")
setv(I["R5c-17"], "evidence", "Tasks tab and Inbox screenshots.",
     "Tasks tab and Inbox screenshots: the Inbox read right after Reopen and, if the questions were not back, again "
     "after one Start, each reading recorded.", "items[R5c-17]")
setv(I["R5c-17"], "unsure", "Whether the planner makes a question task from the brief.",
     "Whether the planner makes a question task from the brief. Whether the questions come back at once after Reopen or "
     "only at the next Start (the Reopen route does not file them: server.ts:1923-1962).", "items[R5c-17]")
for s_ in ("server.ts:1923-1962", "server.ts:1807-1813", "task.ts:1814-1818", "person-questions.ts:60-62"):
    assert s_ not in I["R5c-17"]["sources"]
I["R5c-17"]["sources"] = I["R5c-17"]["sources"] + [
    "packages/runtime/src/daemon/server.ts:1923-1962", "packages/runtime/src/daemon/server.ts:1807-1813",
    "packages/commands/src/commands/task.ts:1814-1818", "packages/runtime/src/session/person-questions.ts:60-62"]
log("items[R5c-17].sources", "added the four J12 citations")
setv(L["R5c-17"], "how",
     "On Linux, in the small project made for the blocking check, if its plan has a question task, cancel it, press "
     "Reopen on the Tasks tab, and answer its questions in the Inbox.",
     "On Linux, in the small project made for the blocking check, cancel its question task, press Reopen, read the "
     "Inbox (if the questions are not back, press Start once), and answer them.", "owner R5c-17", 35, owner=True)

# =====================================================================================================================
# J13: R5c-11 cancels an agent task another waits for, never the question task; the recipe says the same
# =====================================================================================================================
WAIT_OLD = ("if no task of the plan waits for another, Chat is asked to make one agent task wait for another, never the "
            "question task, which R5c-17 needs open (packages/commands/src/commands/task.ts:2738-2745), so R5c-11 has a "
            "wait to lift.")
WAIT_NEW = ("if no task of the plan waits for another, or only the question task has a task waiting on it, Chat is first "
            "asked to make one agent task wait for another (packages/commands/src/commands/task.ts:2738-2745), so R5c-11 "
            "has a wait to lift: it cancels an agent task that another task waits for, never the question task, which "
            "R5c-17 needs open.")
assert SETUP_STEPS_OLD.count(WAIT_OLD) == 1
SETUP_STEPS = SETUP_STEPS_OLD.replace(WAIT_OLD, WAIT_NEW)
setv(FB, "setup", FB_SETUP_PREFIX + SETUP_STEPS_OLD, FB_SETUP_PREFIX + SETUP_STEPS, "totals.fallback_if_asked")
rep(I["R2-05"], "method", "'shelf-c' is made first there (totals.fallback_if_asked.setup): " + SETUP_STEPS_OLD,
    "'shelf-c' is made first there (totals.fallback_if_asked.setup): " + SETUP_STEPS, "items[R2-05]")
rep(I["R5c-11"], "method",
    "if no task of the plan waits for another, Chat is asked to make one agent task wait for another, never the question "
    "task (packages/commands/src/commands/task.ts:2738-2745).",
    "if no task of the plan waits for another, or only the question task has a task waiting on it, Chat is first asked "
    "to make one agent task wait for another (packages/commands/src/commands/task.ts:2738-2745); the task cancelled is "
    "then an agent task that another task waits for, never the question task.", "items[R5c-11]")
R511_SRC_OLD = ("On that project, cancel a task another depends on (also U-037-047), then ask Chat 'what is blocking this "
                "project?', and ask to make the waiting task stop waiting.")
R511_SRC_NEW = ("On that project, cancel an agent task that another task waits for, never the question task (also "
                "U-037-047); if only the question task has a task waiting on it, first ask Chat to make one agent task "
                "wait for another. Then ask Chat 'what is blocking this project?', and ask to make the waiting task stop "
                "waiting.")
rep(I["R5c-11"], "method", R511_SRC_OLD, R511_SRC_NEW, "items[R5c-11]")
R511_NEW_PARA = [x for x in I["R5c-11"]["method"].split("\n\n") if x.startswith("On fr-4 it runs in the small local-folder")]
R517_NEW_PARA = [x for x in I["R5c-17"]["method"].split("\n\n") if x.startswith("On fr-4 it runs in the small local-folder")]
assert len(R511_NEW_PARA) == 1 and len(R517_NEW_PARA) == 1
R511_NEW_PARA, R517_NEW_PARA = "\n\n" + R511_NEW_PARA[0], "\n\n" + R517_NEW_PARA[0]

# =====================================================================================================================
# J14: R2-05 route (i): fr-4b's cap is its month spend plus CHF 0.30
# =====================================================================================================================
rep(I["R2-05"], "method",
    "with its cap set to CHF 0.30 (80% line CHF 0.24, not passed at Start) and raised at the end to CHF 40 less fr-4's "
    "month spend (ledger backstop 1).",
    "with its cap set to fr-4b's month spend plus CHF 0.30 (its 80% line is not passed at Start, which holds while that "
    "spend is below CHF 1.20; on the fresh profile it starts at CHF 0), so that the bar's 'Left this month: CHF 0.30' "
    "holds there too, and raised at the end to CHF 40 less fr-4's month spend (ledger backstop 1).", "items[R2-05]")
rep(I["R0-16"], "unsure", "with the cap set to CHF 0.30 (its 80% line, CHF 0.24, is not passed at Start)",
    "with the cap set to fr-4b's month spend plus CHF 0.30 (its 80% line is not passed at Start while that spend is "
    "below CHF 1.20)", "items[R0-16]")
assert "Left this month: CHF 0.30" in I["R2-05"]["bar"] and "Set 'Monthly spending cap' to that spend plus CHF 0.30" in \
    I["R2-05"]["method"]
assert half_up((Decimal("0.24") / Decimal("0.2"))) == 1.2  # spend S < 0.8 (S + 0.30) exactly when S < 1.20

# =====================================================================================================================
# the page generator: J1 (the 'no' sentence computed from the lists, the either-way checks named in it), J2, J3
# =====================================================================================================================
page_rep("J2: the yes-list",
         'fb_line = ("If the test profile\'s monthly cap cannot be raised on this computer when the runs need it, I stop '
         'and ask "\n           f"you before going on. Going on with a fresh test profile would leave these not tried: '
         '{fb_list}.")\n',
         'fb_line = ("If the test profile\'s monthly cap cannot be raised on this computer when the runs need it, I stop '
         'and ask "\n           "you before going on. Going on with a fresh test profile would leave those of these not '
         'yet run as not "\n           f"tried: {fb_list}.")\n')
page_rep("J1: the either-way checks",
         "# check 13, H5: the checks that run whatever you answer at the stop-and-ask (they make no model call)\n"
         'FB_ANYWAY = [f\'"{fb_title(e["item"])}"\' for e in FB["runs_anyway"]]\n'
         'assert FB_ANYWAY, "totals.fallback_if_asked.runs_anyway names no check"\n'
         "fb_line += (f\" The check{'s' if len(FB_ANYWAY) > 1 else ''} {fb_and(FB_ANYWAY)} still \"\n"
         "            f\"run{'' if len(FB_ANYWAY) > 1 else 's'} either way.\")\n",
         "# check 13, H5; check 15, J1: the checks that run whatever you answer at the stop-and-ask (they make no model call\n"
         "# on the test profile); the 'no' sentence below names them by their titles\n"
         'FB_ANYWAY = [f\'"{fb_title(e["item"])}"\' for e in FB["runs_anyway"]]\n'
         'assert FB_ANYWAY, "totals.fallback_if_asked.runs_anyway names no check"\n'
         'assert not {e["item"] for e in FB["runs_anyway"]} & {e["item"] for e in FB["not_tried"]}, "either way and not tried"\n')
page_rep("J1: the 'no' sentence computed from the lists",
         'fb_line += " " + FB_NO["plain"]\n',
         "# check 15, J1: the 'no' sentence is computed here from the lists with the owner's titles and must equal\n"
         "# if_no.plain: the checks that wait with no model call of their own, and the checks that run either way\n"
         'assert {e["item"] for e in FB["runs_anyway"]} <= set(FB_NO["runs_anyway"]), "an either-way check waits on a no"\n'
         'FB_WAIT0 = [f\'"{fb_title(x)}"\' for x in FB_NO["waits"] if not float(by_id[x].get("cost_usd") or 0)]\n'
         'fb_no = ("If you say no, the checks that use the real model on the test profile wait until its cap can be "\n'
         '         "raised there (after a fix, if needed)"\n'
         "         + ((f\", and so {'does' if len(FB_WAIT0) == 1 else 'do'} {fb_and(FB_WAIT0)}, which \"\n"
         "             f\"{'rests' if len(FB_WAIT0) == 1 else 'rest'} on their steps\") if FB_WAIT0 else \"\")\n"
         '         + "; if that never happens before the hand-over, the report lists them as not tried. Re-checks of "\n'
         '         "fixes with the real model on the test profile wait too, and a fix that cannot be re-checked before "\n'
         '         "the hand-over is reported as not re-checked. Either way, these run: the two test copies of the app, "\n'
         "         f\"the Windows run, the subscription check, the check{'s' if len(FB_ANYWAY) > 1 else ''} \"\n"
         '         f"{fb_and(FB_ANYWAY)}, and the final judging and records.")\n'
         'assert fb_no == FB_NO["plain"], ("if_no.plain is not the sentence computed from the lists", FB_NO["plain"])\n'
         'fb_line += " " + fb_no\n')
page_rep("J3: the never-cut line",
         'fb_nc_line = fb_line + ((f" A no can hold back up to {NUMW.get(len(fb_held), str(len(fb_held))).lower()} of '
         'the "\n'
         '                         "never-cut checks below until that cap can be raised; the rest run before the stop '
         'or "\n'
         '                         "either way.") if fb_held else "")\n',
         "# check 15, J3: the never-cut checks a yes would leave with only their Settings step, computed from the lists\n"
         'fb_nc_part = [e for e in FB_SHOWN if e["item"] in never_ids]\n'
         "for e in fb_nc_part:\n"
         '    fb_there = [x for x in FB["runs_there"] if x["item"] == e["item"]]\n'
         '    assert e["part"] != "all" and len(fb_there) == 1 and "Settings" in fb_there[0]["plain"], (e, fb_there)\n'
         "fb_nc_yes = ((f\" Going on with a fresh test profile leaves {NUMW.get(len(fb_nc_part), str(len(fb_nc_part))).lower()} \"\n"
         "              \"of them, \" + fb_and([f'\"{fb_title(e[\"item\"])}\"' for e in fb_nc_part])\n"
         "              + (\", with only its Settings step.\" if len(fb_nc_part) == 1 else \", with only their Settings steps.\"))\n"
         "             if fb_nc_part else \"\")\n"
         'fb_nc_line = fb_line + ((f" A no can hold back up to {NUMW.get(len(fb_held), str(len(fb_held))).lower()} of '
         'the "\n'
         '                         "never-cut checks below until that cap can be raised; the rest run before the stop '
         'or "\n'
         '                         "either way.") if fb_held else "") + fb_nc_yes\n')
