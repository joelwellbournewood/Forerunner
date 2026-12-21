#!/usr/bin/env python3
"""Check 18 fix round: apply the lead's decisions M1-M11 on the step 4 plan.

Reads the pre-round copies in check18/backup/ (plan.v4.json, gen_page.py, owner/*.json including both revise-summary
files; every file md5-checked against check18/backup/MD5SUMS and against the sums written here; gen_v4_md.py and
step4-test-plan.r17.html are only md5-checked), asserts every old text before replacing it, applies M1-M11, recomputes
the runs and totals with the make_v4 formulas, regenerates every text that quotes the totals, counts or hours,
recomputes the owner coverage statuses, counts and by_area, records verification.v4_fix18, runs fix17's self-checks
(adapted) plus this round's, and only then writes the live files: plan.v4.json, gen_page.py, owner/coverage.json,
owner/items-0.json, owner/items-1.json, owner/items-2.json, owner/plain-questions.json, owner/plain-runs.json,
owner/plain-fixes.json, owner/revise-summary.json, owner/revise-summary.raw.json (owner/plain-cut-order.json is
checked and written unchanged). Re-runnable: every run starts from the backup copies, and every file is written in
the exact format of its backup copy.

M1: R2-04 sees the project's 80% words for sure: after the project-budget part, whichever of (a)/(b) came, with the
    project at or past CHF 0.24, one ready task and one more Start: the session ends at once with the words and runs
    no task (no model call), even while a task is paused at the project budget (confirmed in the join's code).
M2: R6-W16b adds a second small task (Low priority) before the first Start; after the cap pause and before the raise,
    one more Start ends at once with the month's 80% words (CHF 0.30) and runs no task; the small task is cancelled,
    then the raise wakes the research task. The research task stays paused through that Start (confirmed in code).
M3: R6-W02's method and bar add the second Windows test profile (C:\\FrTest\\home2, forerunner-step4b, findstr over
    both folders).
M4: the typing of the key and token goes on its own line above R6-W16b on the page (plain-runs before_check).
M5: route A's click 6, the Windows set-up and the money rule: if R6-W16b is cut for money, the cap is CHF 12 instead.
M6: the Windows stop-and-ask says what a yes and a no mean (the key typed again; a second, shorter window or not
    tried; the free checks either way); question 1 says a Windows fix needs a second, shorter window.
M7: the never-cut section names the Windows never-cut checks that wait on a no.
M8: every fix status is the same everywhere (R0-10, R0-15, R0-16 done and accepted by an independent review; R0-17
    being joined and checked now); R0-16's words are as in the accepted fix, joined in the step 4 build (re-read
    there: unchanged; the line numbers are the join's).
M9: route (ii)-only texts in runs[R2].setup, runs[R2].stops[2] and R2-05's Variant A sentence say so.
M10: (a) R3a-01 vs R3a-02/03 in R0-10 and the calendar; (b) R5c-23's allowance read; (c) the never-cut sentence counts
    the question-2 part; (d) revise-summary totals and calendar refreshed, gen_page.py has no revise fallback; (e) the
    fixes intro's gate; (f) one name per profile on the page; (g) question 6 lists every PC change of the second
    Windows profile; (h) the header and the Time question say 12 h of the fixes are already done.
M11: the other cheap nits of the findings (R2-04.unsure, R6-W16b.evidence, R0-16.unsure, R0-02's title, the setup
    assistant row).

Run: python3 -I check18/fix18.py
Then: python3 -I gen_v4_md.py; python3 -I gen_page.py <plan-dir> <page.html>; python3 -I check18/page_selfcheck.py <page.html>
"""
import hashlib
import json
import os
import re
from decimal import Decimal, ROUND_HALF_UP

P = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
B = os.path.join(P, "check18", "backup")
BO = os.path.join(B, "owner")
OUT_PLAN = os.path.join(P, "plan.v4.json")
OUT_PAGE = os.path.join(P, "gen_page.py")
OUT_OWNER = os.path.join(P, "owner")

BACKUP_MD5 = {
    "plan.v4.json": "e7c0cc63adc069697a58491cd96f1a5e", "gen_page.py": "0837be64f1b193c0b201127a2a8e3261",
    "gen_v4_md.py": "8ddbf3ddbd0aba3e4d008e9fde718a7b", "step4-test-plan.r17.html": "5ffe2368469e52d493fd1987f30a6fa8",
    "owner/coverage.json": "776c71e02840b6a1ffd8b8d40ed010ce", "owner/items-0.json": "ca987194d455c0fd659c20501a7241ae",
    "owner/items-1.json": "f4da3f627f722ff6a6a2335c013eced9", "owner/items-2.json": "009021cc417970a7af9acf34174c7a64",
    "owner/plain-cut-order.json": "7c3b4cf30332e6224d33c6b4c68e8349",
    "owner/plain-fixes.json": "0fe06d8be73b54f87aa898026838dd99",
    "owner/plain-questions.json": "3a6e4ce5715aceea98e6a6c1ebb3541e",
    "owner/plain-runs.json": "09b8db76110d543da52c5ad162fb6e52",
    "owner/revise-summary.json": "07fa37237cbbb20448fe59f7aa94281e",
    "owner/revise-summary.raw.json": "c1dee2b0138ad00562c8fb5842dbbcf0",
}
with open(os.path.join(B, "MD5SUMS")) as f:
    LISTED = {}
    for ln_ in f.read().splitlines():
        sum_, name_ = ln_.split(None, 1)
        name_ = name_[2:] if name_.startswith("./") else name_
        if name_ != "MD5SUMS":  # the list's own line is the empty file's sum and never matches
            LISTED[name_] = sum_
assert LISTED == BACKUP_MD5, ("MD5SUMS does not list the copies this script was written for",
                              set(LISTED.items()) ^ set(BACKUP_MD5.items()))
for name, want in BACKUP_MD5.items():
    with open(os.path.join(B, name), "rb") as f:
        assert hashlib.md5(f.read()).hexdigest() == want, ("backup is not the copy this script was written for", name)


def load(path):
    with open(path) as f:
        return json.load(f)


def raw(path):
    with open(path, encoding="utf-8") as f:
        return f.read()


# each JSON file's own format, so that the written files differ from the backup only where the content does
FMT = {}


def fmt_of(name, obj):
    text = raw(os.path.join(B, name))
    for kind, kw in (("indent", dict(indent=1, ensure_ascii=False)), ("compact", dict(separators=(",", ":"), ensure_ascii=False))):
        s = json.dumps(obj, **kw)
        for end in ("", "\n"):
            if s + end == text:
                FMT[name] = (kw, end)
                return obj
    raise AssertionError(("unknown JSON format", name))


p = fmt_of("plan.v4.json", load(os.path.join(B, "plan.v4.json")))
cov = fmt_of("owner/coverage.json", load(os.path.join(BO, "coverage.json")))
own = {k: fmt_of(f"owner/items-{k}.json", load(os.path.join(BO, f"items-{k}.json"))) for k in (0, 1, 2)}
pq = fmt_of("owner/plain-questions.json", load(os.path.join(BO, "plain-questions.json")))
pr = fmt_of("owner/plain-runs.json", load(os.path.join(BO, "plain-runs.json")))
pf = fmt_of("owner/plain-fixes.json", load(os.path.join(BO, "plain-fixes.json")))
cut_plain = fmt_of("owner/plain-cut-order.json", load(os.path.join(BO, "plain-cut-order.json")))
rev = fmt_of("owner/revise-summary.json", load(os.path.join(BO, "revise-summary.json")))
rev_raw = fmt_of("owner/revise-summary.raw.json", load(os.path.join(BO, "revise-summary.raw.json")))
assert FMT["owner/revise-summary.json"][0].get("indent") == 1 and FMT["owner/revise-summary.raw.json"][0].get("separators")
assert rev == rev_raw, "the two revise-summary copies hold different content"
UNCHANGED_OWNER = {"plain-cut-order.json": json.dumps(cut_plain, ensure_ascii=False)}
page_src = raw(os.path.join(B, "gen_page.py"))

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
REV_FIX = {f["id"]: f for f in rev["pre_step4_fixes"]}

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


def repl(lst, k, old, new, where):
    """Replace old by new in the string lst[k]; old must occur exactly once."""
    assert lst[k].count(old) == 1, (where, k, lst[k].count(old), old[:100])
    setl(lst, k, lst[k], lst[k].replace(old, new, 1), where)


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
TOKEN_B = "FORERUNNER_TEST_GITHUB_TOKEN_B"
TOKEN_OAUTH = "FORERUNNER_TEST_CLAUDE_OAUTH_TOKEN"
FR4C = "/home/frp/fr-4c"
CUT = "planned, cut first if money runs short"
WT_ROW = "Work together with another person, each with their own GitHub account"
R516_TITLE = L["R5c-16"]["title"]
assert R516_TITLE == "The same GitHub repository cannot become a second project"
SHELF_C = ("R5c-11", "R5c-17")
HOURS_RUNS_NEW, HOURS_NEW = 44.75, 59.25  # no hours change this round (check 18: only free steps are added)
NEW_CLICK = p["windows"]["options"][0]["owner_clicks"][10]
k7 = [k for k, c in enumerate(cut_plain) if c["rank"] == 7]
assert len(k7) == 1
cp7 = cut_plain[k7[0]]
rwt = row(WT_ROW)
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
SETUP_STEPS = FB["setup"][len(FB_SETUP_PREFIX):]
MONEY_NEW = ("One plan, about USD 0.10, paid from the runs' retry allowances (totals.retry_allowance_usd, USD 5.00), not "
             "from the reserve, whose earmarks already total USD 15 (totals.reserve_note).")
assert SETUP_STEPS.count(MONEY_NEW) == 1 and I["R2-05"]["method"].count(SETUP_STEPS) == 1
# texts of checks 15 and 16, kept by this round and checked again at the end
R519_NEW = ("On the installed Linux app (profile /home/frp/fr-4 only: the fresh profile /home/frp/fr-4c, used only with the "
            "owner's yes at the stop-and-ask, has no project that holds forerunner-sandbox; the item makes no model call, "
            "so it runs on fr-4 whatever the owner answers there, as R2-07 does: a reached cap stops only model calls, "
            "packages/runtime/src/enforcement/hooks.ts:136-148, totals.fallback_if_asked.runs_anyway; if fr-4's app "
            "cannot be started, this item is recorded as not tried), after R1,")
R520_NEW = ("On the installed Linux app, on profile /home/frp/fr-4: the item makes no model call (cost USD 0), and a "
            "reached cap stops only model calls (packages/runtime/src/enforcement/hooks.ts:136-148; R2-07 gives the "
            "code), so it runs on fr-4 whatever the owner answers at the stop-and-ask, as R2-07 does "
            "(totals.fallback_if_asked.runs_anyway); if fr-4's app cannot be started, this item is recorded as not tried.")
assert I["R5c-19"]["method"].startswith(R519_NEW) and I["R5c-20"]["method"].startswith(R520_NEW)
WAIT_OLD = ("if no task of the plan waits for another, Chat is asked to make one agent task wait for another, never the "
            "question task, which R5c-17 needs open (packages/commands/src/commands/task.ts:2738-2745), so R5c-11 has a "
            "wait to lift.")
WAIT_NEW = ("if no task of the plan waits for another, or only the question task has a task waiting on it, Chat is first "
            "asked to make one agent task wait for another (packages/commands/src/commands/task.ts:2738-2745), so R5c-11 "
            "has a wait to lift: it cancels an agent task that another task waits for, never the question task, which "
            "R5c-17 needs open.")
assert SETUP_STEPS.count(WAIT_NEW) == 1
R511_SRC_NEW = ("On that project, cancel an agent task that another task waits for, never the question task (also "
                "U-037-047); if only the question task has a task waiting on it, first ask Chat to make one agent task "
                "wait for another. Then ask Chat 'what is blocking this project?', and ask to make the waiting task stop "
                "waiting.")
assert I["R5c-11"]["method"].count(R511_SRC_NEW) == 1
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
assert I["R5c-17"]["method"].count(R517_ADD) == 1
R511_NEW_PARA = [x for x in I["R5c-11"]["method"].split("\n\n") if x.startswith("On fr-4 it runs in the small local-folder")]
R517_NEW_PARA = [x for x in I["R5c-17"]["method"].split("\n\n") if x.startswith("On fr-4 it runs in the small local-folder")]
assert len(R511_NEW_PARA) == 1 and len(R517_NEW_PARA) == 1
R511_NEW_PARA, R517_NEW_PARA = "\n\n" + R511_NEW_PARA[0], "\n\n" + R517_NEW_PARA[0]
R511_ROW = "'What is blocking this project?' names the chain and can lift a wait"
FB_LIST = "; ".join(fb_render(e) for e in FB["not_tried"])
FB_THERE = "; ".join(fb_render(e) for e in FB["runs_there"])
assert I["R2-05"]["method"].count("recorded as not tried there, not passed: " + FB_LIST + " (the last one because") == 1
USD_PER_CHF = 1.25
R516_ANY = {"item": "R5c-16", "part": "all", "plain": "the check that the same GitHub repository cannot become a second project"}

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


def no_lists():
    waits = [x for x in SCOPE if x != "R2-06" and profile_of(x) == "/home/frp/fr-4" and model_call(x)]
    return waits, [x for x in SCOPE if x != "R2-06" and x not in waits]


NO_WAITS, NO_ANYWAY = no_lists()
assert NO_WAITS == NO["waits"] and sorted(NO_ANYWAY) == sorted(NO["runs_anyway"]) \
    and len(NO_ANYWAY) == len(NO["runs_anyway"]), "if_no's lists are not check 14's rule"
# check 18: if_no.runs_anyway keeps the R6 order it had before check 17 moved R6-W16b (same members)
assert (len(NO_WAITS), len(NO_ANYWAY)) == (36, 47), (len(NO_WAITS), len(NO_ANYWAY))
MODEL_BEFORE = {x: model_call(x) for x in SCOPE}
NOMODEL_FR4 = [x for x in SCOPE if profile_of(x) == "/home/frp/fr-4" and not model_call(x)]
ANY_IDS = [e["item"] for e in FB["runs_anyway"]]
assert ANY_IDS == NOMODEL_FR4 == ["R2-07", "R5c-16", "R5c-19", "R5c-20"], (ANY_IDS, NOMODEL_FR4)
assert FB["runs_anyway"][1] == R516_ANY
ANY_LATER = [x for x in ANY_IDS if x != "R2-07"]
NO_HELD_NC = [x for x in t["never_cut_ids"] if x in NO_WAITS]
assert NO_HELD_NC == ["R3b-00", "R3b-01", "R3b-04", "R3b-05", "R3b-06", "R3b-08", "R4-01", "R4-02"], NO_HELD_NC
S2_ANY_NEW = ("Whatever he answers, %s run on fr-4 (they make no model call, and a reached cap stops only model calls; "
              "totals.fallback_if_asked.runs_anyway);" % and_list(ANY_IDS))
assert S2_ANY_NEW in RUNS["R2"]["stops"][2]
W0 = [x for x in NO["waits"] if not I[x]["cost_usd"]]
assert W0 == ["R5c-21"], W0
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
assert NO["plain"] == IF_NO_PLAIN
NOT_RECHECKED = ("a fix whose real-model re-run cannot run before the hand-over (its profile's cap cannot be raised) is "
                 "reported as not re-checked")
R205_YES = (" After a yes, R7-02's real-model re-runs of items that ran on fr-4c run there; re-runs that need a model "
            "call on fr-4 wait for fr-4's raise, tried again after each fix, and " + NOT_RECHECKED
            + " (totals.fallback_if_asked.if_yes).")
assert I["R2-05"]["method"].count(R205_YES) == 1
WAITS_CONFIRMED = "person B waits until the right is confirmed"
RAISE_BACK = ("then the cap raised back to what it was before the lowering (on the route (i) profile, CHF 40 less fr-4's "
              "month spend, ledger backstop 1; on fr-4, CHF 40).")
assert I["R2-06"]["method"].count(RAISE_BACK) == 1
# K8 (check 16): the optional in-app checks count what is still to come on fr-4 (unchanged; checked again at the end)
OPT_FR4 = [x for x in SCOPE if I[x]["optional"] and profile_of(x) == "/home/frp/fr-4" and model_call(x)]
assert OPT_FR4 == ["R3b-07", "R4-07"], OPT_FR4
OPT_STOP = {x: half_up(Decimal(str(I[x]["cost_usd"])) * Decimal("1.5")) for x in OPT_FR4}
OPT_STOP_CHF = {x: half_up(OPT_STOP[x] / USD_PER_CHF) for x in OPT_FR4}
assert (OPT_STOP, OPT_STOP_CHF) == ({"R3b-07": 4.13, "R4-07": 0.15}, {"R3b-07": 3.3, "R4-07": 0.12}), (OPT_STOP, OPT_STOP_CHF)
INAPP = ["R1", "R2", "R3b", "R4", "R5c"]
inapp_hi = round(sum(hi_of(RUNS[r_]["usd_range"]) for r_ in INAPP), 2)
pb_hi = round(hi_of(I["R6-22"]["cost_range"]) / 2, 2)
r256_hi = round(hi_of(I["R2-05"]["cost_range"]) + hi_of(I["R2-06"]["cost_range"]), 2)
fr4_i_hi, fr4_ii_hi = round(inapp_hi - pb_hi - r256_hi, 2), round(inapp_hi - pb_hi, 2)
fr4_i_chf, fr4_ii_chf = half_up(fr4_i_hi / USD_PER_CHF), half_up(fr4_ii_hi / USD_PER_CHF)
assert (inapp_hi, pb_hi, r256_hi, fr4_i_hi, fr4_ii_hi, fr4_i_chf, fr4_ii_chf) == (49.1, 1.0, 2.1, 46.0, 48.1, 36.8, 38.48)
START_RULE_OLD = (
    "It spends in fr-4's app, so it starts only if fr-4's month spend plus 1.5 times its estimate (USD %.2f, about CHF "
    "%.2f at the plan's USD 1.25 per CHF) stays below fr-4's 80%% line at that time: CHF 32, or CHF 40 after R0-08's "
    "raise to CHF 50 (totals.risks); on /home/frp/fr-4c, used only with the owner's yes at the stop-and-ask, the same "
    "check is made against 80%% of the cap set there. Otherwise it is left out.")
START_RULE = (
    "It spends in fr-4's app, so it starts only if fr-4's month spend so far, plus 1.5 times its estimate (USD %.2f, "
    "about CHF %.2f at the plan's USD 1.25 per CHF), plus the high of fr-4's runs still to come (the cost_range highs "
    "of this run's items not yet done and the usd_range highs of the later in-app runs, less their parts on other "
    "profiles), stays below fr-4's 80%% line in force: CHF 32, or CHF 40 after R0-08's raise to CHF 50 (totals.risks); "
    "on /home/frp/fr-4c, used only with the owner's yes at the stop-and-ask, the same check is made against 80%% of the "
    "cap set there, with the runs still to come there. Otherwise it is left out.")
for x in OPT_FR4:
    assert (START_RULE % (OPT_STOP[x], OPT_STOP_CHF[x])) in I[x]["method"], x
RISK_OLD = (
    "each starts only if fr-4's month spend plus 1.5 times its estimate (USD 4.13, about CHF 3.30; USD 0.15, about CHF "
    "0.12) stays below fr-4's 80% line at that time (CHF 32, or CHF 40 after R0-08's raise to CHF 50); otherwise it is "
    "left out.")
RISK_NEW = (
    "each starts only if fr-4's month spend so far, plus 1.5 times its estimate (%s), plus the high of fr-4's runs "
    "still to come (less their parts on other profiles), stays below fr-4's 80%% line in force (CHF 32, or CHF 40 after "
    "R0-08's raise to CHF 50); otherwise it is left out. So the check counts what is still to come and cannot take fr-4 "
    "past that line even if every later run reaches its high: with every run at its high, fr-4's share is about USD %d "
    "on route (i) or USD %d on route (ii) (about CHF %d-%d), so R4-07 (about CHF %.2f) fits below CHF 40, and R3b-07 "
    "(about CHF %.2f) fits only if the runs before it spent below their highs."
    % ("; ".join("USD %.2f, about CHF %.2f" % (OPT_STOP[x], OPT_STOP_CHF[x]) for x in OPT_FR4),
       int(half_up(fr4_i_hi, "1")), int(half_up(fr4_ii_hi, "1")), int(half_up(fr4_i_chf, "1")),
       int(half_up(fr4_ii_chf, "1")), OPT_STOP_CHF["R4-07"], OPT_STOP_CHF["R3b-07"]))
assert RISK_NEW in t["risks"][0] and RISK_OLD not in t["risks"][0]
# K9 (check 16): the 80% words, as R0-16 quotes them
UL_START = "docs/status/UPDATE-LOG.md:1674-1675 on branch fix/s4-eighty"
NEW_OUTCOME = "a new task starting past the 80% line fails"
M016_CHOICE_NEW = (
    "(2) The choice, written into an ADR amendment and the user guide: route (i), as I.5 says (route (ii), changing only "
    "the words, was not taken): at the 80% line of the monthly cap or a project budget the current task finishes and no "
    "new task starts (the runner checks the outer lines before every queued task), and the session log, the session "
    "result, the Inbox, the end notice and the task rows say why and what lets work start again.")
M016_JOIN = ("(5) Joined in R0-17. The bars of R2-04, R2-05, R2-06 and R6-W16b are then written into bars.json from the "
             "fixed words, before their first paid call.")
assert M016_CHOICE_NEW in I["R0-16"]["method"] and M016_JOIN in I["R0-16"]["method"]
K9_WORDS = p["verification"]["v4_fix16"]["k9_words"]
FIX016 = p["pre_step4_fixes"][2]
FIX010 = p["pre_step4_fixes"][0]
assert FIX016["id"] == "R0-16" and FIX010["id"] == "R0-10"
ROW80 = row("At 80% of a cap or budget, no new task starts and the app says so")
ROW80_BEFORE = (ROW80["status"], list(ROW80["items"]), ROW80["must_run"], ROW80["platforms"], ROW80["area"])
assert ROW80_BEFORE == ("tested", ["R0-16", "R2-04", "R6-W16b"], True, "Linux and Windows", "Money and limits")
ROW516 = row("One repository is one project; 'open it' switches to the existing project")
ROW516_BEFORE = (ROW516["status"], list(ROW516["items"]), ROW516["must_run"], ROW516["platforms"], ROW516["area"])
assert ROW516_BEFORE == ("tested", ["R5b-03", "R5c-16"], False, "Linux", "Projects and plans")
m205_ = I["R2-05"]
R206 = I["R2-06"]
R016 = I["R0-16"]
R010 = I["R0-10"]
W16B = I["R6-W16b"]
R516 = I["R5c-16"]

# the code read for this round (read-only, in /home/user/Forerunner and the worktree wt-s4-eighty; no git command)
L1_CODE = [
    "packages/runtime/src/setup/validators.ts:58, :368: the setup assistant checks an API key with GET /v1/models; "
    "'No tokens are generated during the check' (so R6-W02's step 1 makes no model call before R6-W16b).",
    "apps/ui/src/pages/NewProjectDialog.tsx:97-110: a goal with no brief sends no intake; "
    "packages/runtime/src/daemon/server.ts:1497: the intake runs only with body.intake (so 'win-cap' is made with no "
    "model call).",
    "packages/billing/src/defaults.ts:11: DEFAULT_MONTHLY_CAP_CHF = 150 (a fresh profile's cap; CHF 0.30 and CHF 12 "
    "are lowerings from it: one Yes).",
    "packages/billing/src/caps.ts:72-73 and roomFor in packages/runtime/src/daemon/compose.ts:5539-5544: a raise wakes "
    "paused work only below 80% of the new cap (CHF 9.60 of CHF 12; R6-W16b's spend is about CHF 0.30-0.40).",
    "packages/runtime/src/daemon/compose.ts:1897: the caps are cached 60 s (the 65 s wait).",
    "docs/status/UPDATE-LOG.md:1674-1675 (wt-s4-eighty): a session started past a month's or project's line ends at "
    "once with the same words and runs no task (why the cap check cannot follow other paid items).",
]
L2_CODE = [
    "apps/ui/src/pages/NewProjectDialog.tsx:133, :145-146: the create's 409 refusal becomes the offer (linkOfferOf, "
    ":45-56).",
    "apps/ui/src/pages/NewProjectDialog.tsx:177-210 (offerView): the sentence (data-testid link-offer-sentence) and, "
    "for a project that holds the link, the buttons 'Open it' (:186-193, data-testid offer-open), 'Add to it' (only "
    "with a goal or brief typed, :194-202) and Cancel (offer-cancel).",
    "apps/ui/src/pages/NewProjectDialog.tsx:115-122 (land): 'Open it' calls switchActiveProject, closes the dialog and "
    "opens /projects/<id>.",
    "apps/ui/src/store/context.tsx:481-507 (switchActiveProject): executeCommands project.switch with wordsUsed "
    "'Switch project: <name>', source 'ui'; no model call.",
    "packages/runtime/src/daemon/create-project.ts:61-69; packages/runtime/src/sources/repository-use.ts:1044, "
    ":1052-1062; packages/runtime/src/daemon/server.ts:1464-1477: the link is refused before anything is written or "
    "any GitHub read (check 16).",
]
L4_CODE = [
    "packages/runtime/src/session/runner.ts:3505-3521 (wt-s4-eighty): with no task left in the queue the session ends "
    "and no 80% words are written.",
    "runner.ts:3523-3526: the session budget's own no-new-work skips the task first (with the field left as filled, "
    "CHF 5.00, its 80% line is far above the project's CHF 0.24).",
    "runner.ts:3528-3550: a ready task taken past an outer 80% line is skipped and session.budget_line is written once "
    "(outerLineLogText): the 80% words need a second ready task.",
    "runner.ts:5342-5347: the line stop reason is given only when the line was said, passed and a task skipped.",
    "packages/runtime/src/enforcement/budget.ts:488-515, :546: only the session budget sets noNewWork.",
    "packages/runtime/src/daemon/server.ts:1794-1822: POST /projects/:id/tasks makes a task with no model call; "
    "packages/runtime/src/daemon/api-types.ts:2366: a new task is ready by default; "
    "apps/ui/src/pages/project/TasksTab.tsx:447 ('New task'), apps/ui/src/pages/project/NewTaskDialog.tsx:231, :239, "
    ":400 ('Add task').",
]
L8_CODE = [
    "packages/billing/src/router.ts:94: DEFAULT_PLAN_SHARE_CAP = 0.95.",
    "packages/runtime/src/enforcement/hooks.ts:195-205 (wt-s4-eighty): past 80% of the subscription's share the "
    "session finishes its task and starts no new one (0.8 x 0.95 = 76% of the allowance).",
    "packages/runtime/src/setup/plan-allowance.ts:34: DEFAULT_PLAN_CHF_MONTHLY = 40 (76% = CHF 30.40).",
    "packages/runtime/src/session/stop-words.ts:123-133, :146-152 (wt-s4-eighty): the limit 'your Claude "
    "subscription's share' and the way out 'press Start next month, or raise its allowance first'.",
]

# =====================================================================================================================
# check 17's constants, as fix17.py defined them (its checks below read them); each is checked against the state
# =====================================================================================================================
R6_ORDER_OLD = ["R6-W20", "R6-W08", "R6-W01", "R6-W02", "R6-W03", "R6-W07", "R6-W09", "R6-W10", "R6-W11", "R6-W15",
                "R6-W12", "R6-W13", "R6-W04", "R6-W05", "R6-W06", "R6-W16", "R6-W17", "R6-W18", "R6-W14", "R6-W16b",
                "R6-W19", "R6-19", "R6-20", "R6-W21"]
CHOSEN_OLD = ("After R0-16, whose route (i) was chosen: if, as in its fix under review, a session started past the month's "
              "80% line ends at once and runs no task (" + UL_START + "; re-read at the join),")
CHOSEN = ("After R0-16, whose route (i) was chosen: as in its accepted fix, a session started past the month's 80% line "
          "ends at once and runs no task (" + UL_START + "; re-read at the join), so")
NO_80 = ("no new task starts past it and the current one finishes (or pauses at the cap, with the cap pause's words); "
         + NEW_OUTCOME + ". The 80% words (R0-16 quotes them) are judged here only if another task was ready when the "
         "line was passed; if none was, record 'no task waiting, no 80% words' (R2-04 judges those words).")
R6_STOP_NEW = ("R6-W16b's raise to CHF 12 cannot be confirmed on the PC: a failed check; stop and ask the owner. With his "
               "yes, a second fresh Windows test profile (C:\\FrTest\\home2, R6-W16b's method) carries on the paid Windows "
               "items; with his no, they wait until a fix makes the raise work, and those not run by the hand-over are "
               "reported as not tried.")
R703_OLD_2 = "2) `cmdkey /delete` only the forerunner-step4 entries (and the forerunner-step4nogit entries of R6-W03);"
R703_NEW_2 = ("2) `cmdkey /delete` only the forerunner-step4 entries (and the forerunner-step4nogit entries of R6-W03, and "
              "the forerunner-step4b entries of R6-W16b's second test profile, if it was made);")
R516_STEP_OLD = ("Home -> 'New project' with the forerunner-sandbox link again; read the refusal; type 'open it' in chat.")
R516_STEP_NEW = ("Home -> 'New project' with the forerunner-sandbox link again (and a one-sentence goal); read the "
                 "refusal and the offer in the dialog; check in the project list that nothing was made; press the "
                 "dialog's 'Open it'.")
R516_NOMODEL_OLD = (
    "No model call (check 16): the dialog's create sends POST /projects (apps/ui/src/pages/NewProjectDialog.tsx:133), "
    "and the daemon checks the link first, before anything is written (packages/runtime/src/daemon/create-project.ts:61-69): "
    "a repository already held by a project on this computer is refused before any GitHub read "
    "(packages/runtime/src/sources/repository-use.ts:1044, :1052-1062), answered 409 with the offer "
    "(packages/runtime/src/daemon/server.ts:1464-1477); the intake, the one model call of making a project, runs only "
    "after a project is made (server.ts:1479-1497). In chat, 'open it' is understood by deterministic patterns first "
    "(packages/runtime/src/conversation/agent.ts:1591) and becomes a project switch, or the question 'Which project?' "
    "(packages/commands/src/intent.ts:855-881); neither calls the model.")
R516_NOMODEL_NEW = (
    "No model call (check 17): the dialog's create sends POST /projects (apps/ui/src/pages/NewProjectDialog.tsx:133), "
    "and the daemon checks the link first, before anything is written (packages/runtime/src/daemon/create-project.ts:61-69): "
    "a repository already held by a project on this computer is refused before any GitHub read "
    "(packages/runtime/src/sources/repository-use.ts:1044, :1052-1062), answered 409 with the offer "
    "(packages/runtime/src/daemon/server.ts:1464-1477); the intake, the one model call of making a project, runs only "
    "after a project is made (server.ts:1479-1497). The dialog shows the refusal and the offer itself "
    "(NewProjectDialog.tsx:145-146, :177-210): its 'Open it' button (:186-193) switches the active project with "
    "project.switch ('Switch project: Book swap shelf', apps/ui/src/store/context.tsx:481-507) and opens the project "
    "(NewProjectDialog.tsx:115-122); neither calls the model. The chat's 'open it' is not used here: after a refusal "
    "in the dialog, chat holds no offered project, so with several projects it would ask 'Which project?' (check 16's "
    "finding); R5b-03 covers 'open it' in chat.")
R516_BAR_NEW = ("The dialog refuses, offers the existing project and creates nothing (the project list is unchanged); its "
                "'Open it' button switches to Book swap shelf (its project page opens and Book swap shelf is the active "
                "project), with no model call.")
R516_HOW = ("On Linux, go to Home -> 'New project' with the test repository's link again, read the refusal, then press "
            "'Open it' in the dialog.")
R516_PASS = ("The dialog refuses, offers the existing project and creates nothing; its 'Open it' button switches to Book "
             "swap shelf, with no call to the model.")
ROW516_HOW = ("Try a second project for the same repository: the dialog refuses, offers the existing project and creates "
              "nothing; its 'Open it' button switches to it, with no model call.")
YES_FIRST = ("If the owner says go on at the stop-and-ask, the checks that totals.fallback_if_asked.not_tried lists, if "
             "not yet run, wait for /home/frp/fr-4's raise as on a no: the raise is tried again after each fix in step 4's "
             "fix phase, and once fr-4's cap can be raised they run there before the hand-over; only those still not run "
             "at the hand-over are reported as not tried, so a yes never leaves fewer checks done than a no. ")
R205_HAND_OLD = "The hand-over lists each of these as not tried (fallback)."
R205_HAND_NEW = ("After a yes these wait for fr-4's raise, as on a no: it is tried again after each fix, and once fr-4's cap "
                 "can be raised they run there before the hand-over; the hand-over lists as not tried (fallback) only "
                 "those still not run, so a yes never leaves fewer checks done than a no (totals.fallback_if_asked.if_yes).")
R204_READY = (
    "Before the first Start, and before each Start of the lower step, read the Tasks tab: if fewer than two tasks are "
    "ready, add one with 'New task' -> 'Add task' ('Write swap/flyer-notes.txt: three lines on where the flyers can be "
    "put up'), so that a second task is ready when the 80% line is passed and the 80% words are judged here (check 17). "
    "Adding a task makes no model call (POST /projects/:id/tasks, packages/runtime/src/daemon/server.ts:1794-1822; ready "
    "by default, packages/runtime/src/daemon/api-types.ts:2366; apps/ui/src/pages/project/TasksTab.tsx:447, "
    "apps/ui/src/pages/project/NewTaskDialog.tsx:231, :239, :400); the runner writes the 80% words once, when it skips a "
    "ready task past the line (packages/runtime/src/session/runner.ts:3528-3550), and nothing when no task is left "
    "(:3505-3521). Its spend stays inside the project budget, so the cost is unchanged. ")
ROW80_HOW = ("First fix the gap where new tasks still started past 80%, then check on Linux that no new task starts and "
             "the words say why; Windows: no new task starts.")
ROUTE_I_206_OLD = ("; there, if R2-05's raise at its end cannot be confirmed, the cap stays lowered and Variant B is "
                   "recorded as not tried (no later paid check runs on that fresh profile, so nothing else waits on it).")
ROUTE_I_206 = ("; there (the expected route), if R2-05's raise at its end cannot be confirmed, the cap stays lowered and "
               "Variant B is recorded as not tried, without a stop-and-ask (no later paid check runs on that fresh "
               "profile, so nothing else waits on it).")
R205_RAISE_OLD = (
    "Raise the cap back to CHF 40 in Settings at the end ('Confirm on this device'); the raise wakes the task only while "
    "the month's spend is below 80% of CHF 40 (CHF 32), which holds at this point (about CHF 12 spent). If the raise "
    "cannot be confirmed, no run moves to another profile on its own:")
R205_RAISE_NEW = (
    "Raise the cap at the end in Settings ('Confirm on this device'). On route (i), on its fresh profile, raise it to CHF "
    "40 less fr-4's month spend (ledger backstop 1); the raise wakes the task only while that profile's month spend "
    "(about CHF 0.30-0.40) is below 80% of that cap, which holds; there a raise that cannot be confirmed fails R2-05, and "
    "R2-06 is recorded as not tried, without a stop-and-ask (R2-06 says so). On route (ii), on fr-4, raise it back to CHF "
    "40; the raise wakes the task only while the month's spend is below 80% of CHF 40 (CHF 32), which holds at this point "
    "(about CHF 12 spent). On route (ii), if the raise cannot be confirmed, no run moves to another profile on its own:")
PUSH_WEB = ("If the free read cannot confirm it, the owner opens forerunner-sandbox's collaborators list on GitHub's web "
            "page (Settings -> Collaborators), sees the second account there with write access, and tells me; if it is "
            "not confirmed before the hand-over, R6-22 is recorded as not tried.")
R006_ADD_OLD_TAIL = "If permissions.push is not true, or cannot be read, " + WAITS_CONFIRMED + " (R6-22)."
R006_ADD = (
    " Once " + TOKEN_B + " is set, one free GitHub REST read with it, so that the second account's write access is "
    "known before R6-22: GET /repos/<owner>/forerunner-sandbox, sent direct like the expiry read below (curl --noproxy "
    "'*' -s -H @- https://api.github.com/repos/<owner>/forerunner-sandbox), the header 'Authorization: Bearer <token>' "
    "written to curl's stdin by the driver's own process from " + TOKEN_B + " (never printed, copied or read into the "
    "session), and the answer piped through jq so that only its permissions.push (true or false) is kept, in "
    "api/setup-token-b-push.json; nothing else is printed or saved. It makes no model call and no write. "
    + R006_ADD_OLD_TAIL + " " + PUSH_WEB)
assert I["R0-06"]["method"].count(R006_ADD) == 1
R622_UNSURE_OLD = ("Whether the second account can write to forerunner-sandbox (read at the gate, readiness step 0); if "
                   "the read says no or cannot be made, " + WAITS_CONFIRMED + ".")
R622_UNSURE_NEW = R622_UNSURE_OLD + " " + PUSH_WEB
T402, T518 = ttl("R4-02"), ttl("R5c-18")
assert T402 == "Sandboxed coder meets read-only git history and carries on without it"
assert T518 == "Older fixes rechecked: conflict card, chat autonomy, extension panel, summary card, Updates"
Q2_NEW = {"R4-02": 'the steps of "%s" that run in your test repository' % T402,
          "R5c-18": 'the conflict card of "%s"' % T518}
Q2_OLD = {"R4-02": "the sandbox lab's steps in your test repository", "R5c-18": "the conflict card"}
Q2_PARTS = [e["plain"] for e in FB["not_tried"] if e.get("only_with") == "Q2"]
assert Q2_PARTS == [Q2_NEW["R4-02"], Q2_NEW["R5c-18"]]
R402_HOW = ("On Linux, sandbox Ready: two tasks, 3 times each, in an app-made project (with a yes to question 2, in your "
            "test repository): rename a file and test; shorten code, undo if tests fail.")
R010_STATUS = (
    "Status (check 17): the live-3 count fix is done and accepted by an independent review (calibrationSets() in "
    "tests/live/src/calibration-sets.ts, commit 1eb7b36c; joined in R0-17). It covers only the live-3 counts. live-8 for "
    "R3a-02 and R3a-03 (and, if it fits, live-9 for R3a-06's primary route) is built before the tokens as a separate "
    "free test-only change (branch fix/s4-live8), each with an offline dry run that makes no model call, then an "
    "independent review. R3a-02 and R3a-03 run only once live-8 has passed its dry run and review; otherwise they are "
    "recorded as not tried. If live-9 is not built, R3a-06 uses its fallback (the CLI watch). R0-10 stays firm and "
    "never cut, at USD 0.\n\n")
R3A_GATE = ("Runs only once live-8 has passed its offline dry run and an independent review (R0-10: live-8 is built "
            "before the tokens as a separate free test-only change, branch fix/s4-live8); otherwise it is recorded as not "
            "tried. ")
SUB76 = (" The app starts no new subscription task past 76% of that allowance (80% of the share cap of 0.95, "
         "packages/billing/src/router.ts:94; packages/runtime/src/enforcement/hooks.ts:195-205), about CHF 30.40 of "
         "list-price use at the default CHF 40 a month (packages/runtime/src/setup/plan-allowance.ts:34); no step here "
         "expects a new subscription task past that line.")
ACCEPTED = "as in the accepted fix; re-read at the join"
SUB_WORDS = ("For the share of the Claude subscription the limit is 'your Claude subscription's share' and the way out "
             "'press Start next month, or raise its allowance first' (stop-words.ts:123-133, :146-152); that share stops "
             "new tasks at 80% of its cap of 0.95 of the allowance (packages/billing/src/router.ts:94; "
             "packages/runtime/src/enforcement/hooks.ts:195-205), so at 76% of the allowance, about CHF 30.40 of "
             "list-price use at the default CHF 40 a month (packages/runtime/src/setup/plan-allowance.ts:34).")
R016_SRC_OLD = "packages/runtime/src/session/stop-words.ts:123-200 on branch fix/s4-eighty (under review; re-read at the join)"
R016_SRC = ("packages/runtime/src/session/stop-words.ts:123-200 on branch fix/s4-eighty (accepted by an independent review; "
            "re-read at the join)")
REV4_OLD = (
    "Default (i): no new task starts, as I.5 says. Route (ii), changing the words, is taken only if (i) breaks a "
    "documented rule.")
REV4_NEW = (
    "Route (i) was chosen, as I.5 says: no new task starts past the 80% line, and the words say so; route (ii), changing "
    "only the words, was not taken. The fix was accepted by an independent review and is joined in R0-17.")
REV4_ROUTE_OLD = "If route (i) refuses work past 80%, R2-05 and R2-06 move to fr-4b, and R6-W16b runs first on the PC's fresh profile."
REV4_ROUTE_NEW = ("Because a session started past 80% runs no task, R2-05 and R2-06 run on their own fresh profile (the "
                  "expected route), and R6-W16b is the Windows run's first paid check, on the PC's fresh test profile.")
REV_R016_TITLE_OLD = ("The 80% line of the monthly cap and a project budget tells the truth (no new task starts, or the words "
                      "change), red first on the real daemon")
REV_R016_WHY_OLD = (
    "The log says 'finish the current task, start nothing new' (loop.ts:865-870), but new tasks still start: "
    "runner.ts:2934-2938 never reads it, and enforcement/budget.ts:461-473 sets noNewWork only for the session budget. "
    "requirements.md:155 (I.5) promises the stop, so it misleads under the 9 Dec rule.")
REV_R016_WHY_NEW = (
    "Before the fix, the 80% warning (loop.ts:865-870) was raised only on the agent loop's in-process emitter, which "
    "nothing read, so it reached no log or screen, and new tasks kept starting (runner.ts:2934-2938 never read it; "
    "enforcement/budget.ts:461-473 set noNewWork only for the session budget). requirements.md:155 (I.5) promises the "
    "stop. The fix (branch fix/s4-eighty) stops new tasks past the 80% line and says so in the session log, the Inbox "
    "and the end notice; it was accepted by an independent review and is joined in R0-17.")
REV_R010_WHY_OLD_TAIL = "It is test-only and needs no new build."
REV_R010_WHY_NEW_TAIL = ("It is test-only and needs no new build. The count fix is done and accepted (commit 1eb7b36c); "
                         "live-8 for R3a-02 and R3a-03 (and optionally live-9 for R3a-06) is built before the tokens as a "
                         "separate free test-only change with an offline dry run.")
R6_ORDER_NEW = list(R6_ORDER_NOW)
R703_NEW = I["R7-03"]["method"]
assert set(R6_ORDER_OLD) == set(R6_ORDER_NEW) and R6_ORDER_OLD != R6_ORDER_NEW
for x_ in ("R2-05", "R6-W16b"):
    assert CHOSEN in I[x_]["method"] and CHOSEN_OLD not in I[x_]["method"], x_
    assert NO_80 in I[x_]["bar"], x_
assert RUNS["R6"]["stops"][4] == R6_STOP_NEW and R703_NEW_2 in R703_NEW
assert R516_STEP_NEW in R516["method"] and R516_NOMODEL_NEW in R516["method"] and R516["bar"] == R516_BAR_NEW
assert (L["R5c-16"]["how"], L["R5c-16"]["pass"]) == (R516_HOW, R516_PASS) and ROW516["how"] == ROW516_HOW
assert YES_FIRST in FB["if_yes"]["rule"] and R205_HAND_NEW in m205_["method"] and R205_RAISE_NEW in m205_["method"]
assert R204_READY in I["R2-04"]["method"] and ROW80["how"] == ROW80_HOW and ROUTE_I_206 in R206["method"]
assert PUSH_WEB in I["R0-06"]["method"] and I["R6-22"]["unsure"].startswith(R622_UNSURE_NEW) and L["R4-02"]["how"] == R402_HOW
assert R010["method"].startswith(R010_STATUS) and I["R3a-02"]["method"].startswith(R3A_GATE)
assert ("one chat answer and one small task stay far below it." + SUB76) in I["R5c-23"]["unsure"]
assert ACCEPTED in R016["method"] and SUB_WORDS in R016["method"] and R016["sources"][10] == R016_SRC
assert REV4_NEW in rev["changes"][4] and REV4_ROUTE_NEW in rev["changes"][4]
assert REV_FIX["R0-16"]["why"] == REV_R016_WHY_NEW and REV_R010_WHY_NEW_TAIL in REV_FIX["R0-10"]["why"]

# =====================================================================================================================
# check 18: the code read for this round (read-only, in the worktree wt-s4-join, branch merge/s4-prestep4; no git)
# =====================================================================================================================
UL_JOIN = "docs/status/UPDATE-LOG.md:1758-1759 and docs/user-guide.md:1823-1824 on branch merge/s4-prestep4"
ACCEPTED18 = "as in the accepted fix, joined in the step 4 build"
W_LOG_P = ("'\"<task>\" did not start: no new task starts past 80% of the project's budget of CHF 0.30; raise it in "
           "Settings.'")
W_END_P = "'No new task started past 80% of the project's budget of CHF 0.30: raise it in Settings.'"
W_BADGE_P = "'Stopped at 80% of the project's budget'"
W_ROW_P = "'Waits: the project's budget is past 80%'"
SMALL_W = "Write win-notes.txt: three lines on what a calendar file is"
W_LOG_M = ("'\"" + SMALL_W + "\" did not start: no new task starts past 80% of this month's cap of CHF 0.30; raise it "
           "in Settings, or wait for next month.'")
W_END_M = "'No new task started past 80% of this month's cap of CHF 0.30: raise it in Settings, or wait for next month.'"
W_BADGE_M = "'Stopped at 80% of this month's cap'"
W_ROW_M = "'Waits: this month's cap is past 80%'"
M1_CODE = [
    "packages/runtime/src/session/runner.ts:3532-3551 (merge/s4-prestep4): before every queued task, the first "
    "included, the runner reads the month's and the project's 80% lines (outerLineNow); past one, the task is skipped "
    "and session.budget_line is written once (outerLineLogText). With a ready task, a Start past the line therefore "
    "ends at once and runs no task; runner.ts:3505-3521: with no task in the queue nothing is written.",
    "packages/runtime/src/session/stop-words.ts:123-133 (lineLimitWords: \"the project's budget of CHF <amount>\"), "
    ":148-154 (lineWayOut: 'raise it in Settings'), :170-172 (lineSentence, 'started' for an ended session), :180-197 "
    "(outerLineLogText), :200-202 (lineStatusText); packages/runtime/src/daemon/task-words.ts:1190-1192 (the row's "
    "'Waits: ... is past 80%'); runner.ts:6222-6234 and packages/runtime/src/session/result.ts:488 (the result's and "
    "the Inbox Update's sentence).",
    "packages/runtime/src/session/budget-card.ts:651-662 (wakeLimitWaits), called first by every Start "
    "(packages/runtime/src/daemon/start-gate.ts:374): a paused task is made ready only if its limit changed and "
    "roomFor allows (packages/runtime/src/daemon/compose.ts:5581-5586: allow only below 80%); so a task paused at the "
    "project budget stays paused at that Start and makes no call.",
    "packages/runtime/src/daemon/compose.ts:2592-2597, :2620: the line is read with nothing cached; a limit at or past "
    "its cap is not a line (no 80% words then), hence the method's budget of spending / 0.9 in that case.",
    "packages/runtime/test/runner-outer-line.test.ts:291: 'a project already past its line at Start: no task starts, "
    "and the session says so once, naming them'; docs/user-guide.md:1823-1824: 'A Start while the spending is still "
    "past the line ends at once with the same words and runs no task.'; docs/status/UPDATE-LOG.md:1758-1759 (U-116).",
    "packages/runtime/src/daemon/server.ts:1794-1822: POST /projects/:id/tasks makes a task with no model call.",
    "packages/commands/src/intent.ts:1088-1115 (matchScopedBudget): 'set the project budget to <amount> CHF' is "
    "understood by a fixed pattern; packages/runtime/src/conversation/agent.ts:1625-1638: a line a pattern understood "
    "runs its command with a read-back and no model call ('set this project's budget to CHF ...' matches no pattern "
    "and goes to the model, so R2-04's first budget line now uses the pattern's words too).",
]
M2_CODE = [
    "packages/runtime/src/session/runner.ts:7922-7924: with no approved first session (a goal-only project has none: "
    "packages/runtime/src/session/next-session.ts:181-191), ready tasks run by priority, then by age; "
    "apps/ui/src/pages/project/NewTaskDialog.tsx:340-341: the 'Priority' field ('High runs first.').",
    "runner.ts:3186-3201, :5249-5268: the pause at the cap ends the session and clears the queue with no 80% words "
    "(the small task stays ready).",
    "runner.ts:3532-3551 with stop-words.ts:123-133, :148-154, :170-172, :180-197, :200-202 and task-words.ts:1190-1192: "
    "the Start after the pause, with the month's spend at or past CHF 0.24 and below CHF 0.30, skips the small task with "
    "the month's words and runs no task.",
    "packages/runtime/src/session/budget-card.ts:651-659 (from start-gate.ts:374): that Start wakes no paused task, "
    "because the cap did not change, so the research task's pause and card stay as they were.",
    "packages/runtime/src/daemon/compose.ts:2592-2597: the line is read with nothing cached (no 65 s wait); at or past "
    "CHF 0.30 there is no line, and the small task meets the cap's stop before any model call "
    "(packages/billing/src/caps.ts:7, :242).",
    "apps/ui/src/lib/task-actions.ts:72, :133-135; apps/ui/src/pages/project/TasksTab.tsx:805: Cancel -> 'Cancel task' "
    "drops the small task with no model call.",
    "budget-card.ts:651-662 with compose.ts:5581-5586: the raise to CHF 12 changes the limit and leaves room below 80% "
    "(CHF 9.60), so the research task is made ready; Start then runs it to Done.",
]
M8_CODE = [
    "Re-read in wt-s4-join (branch merge/s4-prestep4) for check 18; the words are the accepted fix's, unchanged: "
    "stop-words.ts:123-133 (lineLimitWords), :148-154 (lineWayOut), :170-172 (lineSentence), :180-197 "
    "(outerLineLogText), :200-202 (lineStatusText); task-words.ts:1190-1192; runner.ts:3532-3551, :6222-6234; "
    "result.ts:488.",
    "packages/runtime/src/daemon/fanout.ts:433, :437, :441: the phone's warnings name the limit without an amount "
    "(unchanged).",
    "docs/status/UPDATE-LOG.md:138 (U-115), :139 (U-116), :1758-1759; docs/user-guide.md:1823-1824.",
    "Only the line numbers moved (fix/s4-eighty -> merge/s4-prestep4): outerLineLogText 178-195 -> 180-197, "
    "lineSentence 168-170 -> 170-172, lineStatusText 197-200 -> 200-202, lineWayOut 146-152 -> 148-154, the row "
    "1189-1192 -> 1190-1192, U-116's line 138 -> 139, the session-started-past-the-line words UPDATE-LOG.md:1674-1675 -> "
    "1758-1759.",
]

# =====================================================================================================================
# M8 (first, since M1, M2 and M9 build on the new wording): every fix status the same everywhere
# =====================================================================================================================
CHOSEN18 = ("After R0-16, whose route (i) was chosen: " + ACCEPTED18.replace("as in the accepted fix", "as in its "
            "accepted fix") + ", a session started past the month's 80% line ends at once and runs no task ("
            + UL_JOIN + "), so")
for obj_, tag_ in ((m205_, "items[R2-05]"), (W16B, "items[R6-W16b]")):
    rep(obj_, "method", CHOSEN, CHOSEN18, tag_)
rep(RUNS["R2"], "setup", "R0-16 chose its route (i); as in its accepted fix, a session started past",
    "R0-16 chose its route (i); as in its accepted fix, joined in the step 4 build, a session started past", "runs[R2]")
rep(R016, "feature", "(the fix was accepted by an independent review)",
    "(the fix is done and accepted by an independent review, and is being joined and checked now in R0-17)",
    "items[R0-16]")
rep(R016, "why_at_risk", "The fix is on branch fix/s4-eighty, accepted by an independent review and being joined in R0-17",
    "The fix is on branch fix/s4-eighty, done and accepted by an independent review, and being joined and checked now "
    "in R0-17", "items[R0-16]")
M016_HEAD_OLD = ("What the fix does now (branch fix/s4-eighty, worktree wt-s4-eighty, accepted by an independent review "
                 "and being joined in R0-17, which changes only a comment and docs; the words below are " + ACCEPTED + ")")
M016_HEAD = ("What the fix does now (done and accepted by an independent review on branch fix/s4-eighty, worktree "
             "wt-s4-eighty; being joined and checked now in R0-17 on branch merge/s4-prestep4, worktree wt-s4-join, "
             "which changes only a comment and docs; the words below are " + ACCEPTED18 + ", re-read there and "
             "unchanged; the line numbers are the join's)")
rep(R016, "method", M016_HEAD_OLD, M016_HEAD, "items[R0-16]")
SUB_WORDS18 = SUB_WORDS.replace("(stop-words.ts:123-133, :146-152)", "(stop-words.ts:123-133, :148-154)")
assert SUB_WORDS18 != SUB_WORDS
for old_, new_ in (
        ("(packages/runtime/src/session/stop-words.ts:178-195)", "(packages/runtime/src/session/stop-words.ts:180-197)"),
        ("(stop-words.ts:168-170; runner.ts:6222-6234, packages/runtime/src/session/result.ts:488; "
         "docs/status/UPDATE-LOG.md:138, U-116)",
         "(stop-words.ts:170-172; runner.ts:6222-6234, packages/runtime/src/session/result.ts:488; "
         "docs/status/UPDATE-LOG.md:139, U-116)"),
        ("(stop-words.ts:197-200)", "(stop-words.ts:200-202)"),
        ("(packages/runtime/src/daemon/task-words.ts:1189-1192)", "(packages/runtime/src/daemon/task-words.ts:1190-1192)"),
        ("'raise it in Settings' (stop-words.ts:123-133, :146-152).", "'raise it in Settings' (stop-words.ts:123-133, :148-154)."),
        ("runs no task (" + UL_START + ").", "runs no task (" + UL_JOIN + ")."),
        (SUB_WORDS, SUB_WORDS18)):
    rep(R016, "method", old_, new_, "items[R0-16]")
rep(R016, "unsure", "(" + ACCEPTED + ": " + UL_START + ")", "(" + ACCEPTED18 + ": " + UL_JOIN + ")", "items[R0-16]")
rep(R016, "unsure", "The joined fix decides; the runner reads the fixed code before R2.",
    "The joined fix was re-read in the step 4 build (branch merge/s4-prestep4, check 18): its words are unchanged; the "
    "runner reads the fixed code again before R2.", "items[R0-16]")
R016_SRC18 = ("packages/runtime/src/session/stop-words.ts:123-202 on branch merge/s4-prestep4 (the accepted fix, joined in "
              "the step 4 build)")
setl(R016["sources"], 10, R016_SRC, R016_SRC18, "items[R0-16].sources")
for gone_ in (ACCEPTED, UL_START, "re-read at the join"):
    assert gone_ not in json.dumps(R016), gone_
R010_STATUS18 = R010_STATUS.replace("Status (check 17)", "Status (check 18)").replace(
    "commit 1eb7b36c; joined in R0-17)", "commit 1eb7b36c; being joined and checked now in R0-17)")
assert R010_STATUS18.count("check 18") == 1 and "being joined and checked now in R0-17)" in R010_STATUS18
rep(R010, "method", R010_STATUS, R010_STATUS18, "items[R0-10]")
R010_FROM_OLD = ("R3a starts from that commit; tests/live is not part of the installed app, so R0-10 needs no new build. "
                 "The product fixes R0-15 and R0-16 follow the same rule and are joined in R0-17.")
R3A_LIVE8 = ("R3a-01 starts from that commit; R3a-02 and R3a-03 also need the live-8 files (branch fix/s4-live8) after "
             "their dry run and review")
R010_FROM = (R3A_LIVE8 + "; tests/live is not part of the installed app, so R0-10 needs no new build. The product fixes "
             "R0-15 and R0-16 follow the same rule; both are done and accepted by an independent review and are being "
             "joined and checked now in R0-17.")
rep(R010, "method", R010_FROM_OLD, R010_FROM, "items[R0-10]")
R015_STATUS = ("Status (check 18): done and accepted by an independent review; being joined and checked now in R0-17 "
               "(branch merge/s4-prestep4; U-115 at docs/status/UPDATE-LOG.md:138 there).\n\n")
assert I["R0-15"]["method"].startswith("Normal development work under AGENTS.md")
setv(I["R0-15"], "method", I["R0-15"]["method"], R015_STATUS + I["R0-15"]["method"], "items[R0-15]")
R017_STATUS = "Status (check 18): being joined and checked now (branch merge/s4-prestep4, worktree wt-s4-join).\n\n"
assert I["R0-17"]["method"].startswith("(1) Join R0-10, R0-15 and R0-16")
setv(I["R0-17"], "method", I["R0-17"]["method"], R017_STATUS + I["R0-17"]["method"], "items[R0-17]")
rep(RUNS["R3a"], "setup", "(the live-3 counts: commit 1eb7b36c, accepted, joined in R0-17)",
    "(the live-3 counts: commit 1eb7b36c, done and accepted by an independent review, being joined and checked now in "
    "R0-17)", "runs[R3a]")
rep(t, "calendar", "R0-10 (the live-3 fix, done and accepted; then live-8,",
    "R0-10 (the live-3 fix, done and accepted by an independent review; then live-8,", "totals")
rep(t, "calendar",
    "R0-15 (repoRefOf) and R0-16 (the 80% line) red first, reviewed and joined with R0-10, every suite, push, CI and the "
    "Desktop app run, then R0-17 installs that build here",
    "R0-15 (repoRefOf) and R0-16 (the 80% line), done red first and accepted by an independent review, being joined "
    "with R0-10 and checked now (R0-17: every suite, push, CI and the Desktop app run), then R0-17 installs that build "
    "here", "totals")
rep(t, "calendar", "R3a (from the R0-10 commit) and R1",
    "R3a (R3a-01 starts from the R0-10 commit; R3a-02 and R3a-03 also need the live-8 files, branch fix/s4-live8, after "
    "their dry run and review) and R1", "totals")
FIX_STATUS = {"R0-10": "done and accepted by an independent review", "R0-15": "done and accepted by an independent review",
              "R0-16": "done and accepted by an independent review", "R0-17": "being joined and checked now"}
FIX015, FIX017 = p["pre_step4_fixes"][1], p["pre_step4_fixes"][3]
assert (FIX015["id"], FIX017["id"]) == ("R0-15", "R0-17")
rep(FIX015, "why", "only on forerunner-sandbox.", "only on forerunner-sandbox. The fix is done and accepted by an "
    "independent review (U-115) and is being joined and checked now in R0-17.", "pre_step4_fixes[R0-15]")
rep(FIX016, "why", "The fix (branch fix/s4-eighty, accepted by an independent review, joined in R0-17) stops new tasks",
    "The fix (branch fix/s4-eighty) is done and accepted by an independent review and is being joined and checked now "
    "in R0-17; it stops new tasks", "pre_step4_fixes[R0-16]")
rep(FIX017, "why", "the build Linux tested.", "the build Linux tested. Status: being joined and checked now (branch "
    "merge/s4-prestep4).", "pre_step4_fixes[R0-17]")
assert "done and accepted by an independent review" in FIX010["why"]
for f_ in (FIX015, FIX016):
    setv(f_, "kind", "product fix; joined in R0-17", "product fix; being joined in R0-17", f"pre_step4_fixes[{f_['id']}]")
for f_ in p["pre_step4_fixes"]:
    assert "status" not in f_
    f_["status"] = FIX_STATUS[f_["id"]]
    log(f"pre_step4_fixes[{f_['id']}].status", "added: " + f_["status"])
rep(PF["R0-10"], "why", "The count fix is done and accepted.", "The count fix is done and accepted by an independent "
    "review.", "owner plain-fixes[R0-10]", owner=True)
rep(PF["R0-15"], "why", "only on forerunner-sandbox.", "only on forerunner-sandbox. The fix is done and accepted by an "
    "independent review.", "owner plain-fixes[R0-15]", owner=True)
rep(PF["R0-16"], "why", "The fix, accepted by an independent review, makes new tasks wait:",
    "The fix is done and accepted by an independent review. It makes new tasks wait:", "owner plain-fixes[R0-16]",
    owner=True)
rep(PF["R0-17"], "why", "Windows installs the build of the same commit.",
    "Windows installs the build of the same commit. This is being joined and checked now.", "owner plain-fixes[R0-17]",
    owner=True)
for x_, s_ in FIX_STATUS.items():
    assert s_ in PF[x_]["why"].replace("This is being", "being"), x_
setv(L["R0-10"], "how",
     "Code work, not in the app, before any paid run: the kit's count fix (20 coder tasks, 40 in all) is done and "
     "accepted; the reviewer-skill checks are built and tried offline.",
     "Code work before any paid run: the kit's count fix (20 coder tasks, 40 in all) is done and accepted by an "
     "independent review; the reviewer-skill checks are built and tried offline.", "owner R0-10", 35, owner=True)
setv(L["R0-15"], "how",
     "Code fix before step 4, no model calls: two new tests show today's app reads a folder path as a GitHub repository "
     "name; then fix, document, independent review, all test suites.",
     "Code fix before step 4, no model calls: two new tests showed the old build reading a folder path as a GitHub "
     "repository name; the fix is done and accepted by an independent review.", "owner R0-15", 35, owner=True)
setv(L["R0-15"], "pass",
     "Both tests fail today and pass after the fix; every suite is green; the reviewer finds no other spot doing this. "
     "In the installed app, the first folder project makes 0 such GitHub requests.",
     "Both tests failed before the fix and pass with it; every suite is green; the reviewer found no other spot doing "
     "this. In the installed app, the first folder project makes 0 such GitHub requests.", "owner R0-15", 35, owner=True)
setv(L["R0-16"], "how",
     "Code fix before any paid run: a new test with two ready tasks on the stand-in model showed the second task "
     "starting past the 80% line, with nothing said; the fix passed an independent review.",
     "Code fix before any paid run: a new test with two ready tasks showed the second starting past the 80% line, with "
     "nothing said; the fix is done and accepted by an independent review.", "owner R0-16", 35, owner=True)
setv(L["R0-17"], "how",
     "Join the three fixes, run every test suite, send them to GitHub, wait for the automatic checks and the app build "
     "to pass, then install that build on Linux; Windows installs the same build.",
     "Being joined and checked now: the three fixes together, every test suite, then GitHub's automatic checks and the "
     "app build; then that build is installed on Linux, and Windows installs the same build.", "owner R0-17", 35,
     owner=True)
REV4_NEW18 = REV4_NEW.replace("The fix was accepted by an independent review and is joined in R0-17.",
                              "The fix is done and accepted by an independent review and is being joined and checked "
                              "now in R0-17.")
REV_R016_WHY_NEW18 = REV_R016_WHY_NEW.replace(
    "it was accepted by an independent review and is joined in R0-17.",
    "it is done and accepted by an independent review and is being joined and checked now in R0-17.")
assert REV4_NEW18 != REV4_NEW and REV_R016_WHY_NEW18 != REV_R016_WHY_NEW
for tag_, obj_ in (("owner/revise-summary.json", rev), ("owner/revise-summary.raw.json", rev_raw)):
    repl(obj_["changes"], 4, REV4_NEW, REV4_NEW18, tag_ + " changes")
    fx_ = {f["id"]: f for f in obj_["pre_step4_fixes"]}
    setv(fx_["R0-16"], "why", REV_R016_WHY_NEW, REV_R016_WHY_NEW18, tag_ + " pre_step4_fixes[R0-16]")
    rep(fx_["R0-10"], "why", "The count fix is done and accepted (commit 1eb7b36c)",
        "The count fix is done and accepted by an independent review (commit 1eb7b36c)", tag_ + " pre_step4_fixes[R0-10]")
    rep(fx_["R0-15"], "why", "(no getFile call, no docs pull request).",
        "(no getFile call, no docs pull request). The fix is done and accepted by an independent review and is being "
        "joined and checked now in R0-17.", tag_ + " pre_step4_fixes[R0-15]")
    rep(fx_["R0-17"], "why", "not the hard-coded run 50646573290.",
        "not the hard-coded run 50646573290. Status: being joined and checked now.", tag_ + " pre_step4_fixes[R0-17]")
assert rev == rev_raw and json.dumps(rev).isascii()

# =====================================================================================================================
# M1: R2-04 sees the project's 80% words for sure, with no model call: one more Start past the line
# =====================================================================================================================
R204_EXTRA = (
    "The 80% words for sure (check 18): once the project-budget part has ended, whichever of (a) or (b) came, and with "
    "the project's spending at or past CHF 0.24 (80% of CHF 0.30; read on Costs), keep one task ready (if none is, add "
    "one with 'New task' -> 'Add task', which is POST /projects/:id/tasks and makes no model call) and press Start once "
    "more. The session ends at once and runs no task: the runner checks the project's 80% line before the first task "
    "too and skips it, writing once to the session log " + W_LOG_P + " (packages/runtime/src/session/stop-words.ts:180-197, "
    ":123-133, :148-154; runner.ts:3532-3551); the session's result, the Inbox Update and the notification say "
    + W_END_P + " (stop-words.ts:170-172; runner.ts:6222-6234; packages/runtime/src/session/result.ts:488); the "
    "session's badge reads " + W_BADGE_P + " (stop-words.ts:200-202) and the ready task's row " + W_ROW_P + " "
    "(packages/runtime/src/daemon/task-words.ts:1190-1192). This holds while another task is paused at the project "
    "budget: a Start wakes only paused tasks whose limit changed and that have room below 80% "
    "(packages/runtime/src/session/budget-card.ts:651-662, called by packages/runtime/src/daemon/start-gate.ts:374; "
    "roomFor, packages/runtime/src/daemon/compose.ts:5581-5586), so the paused task stays paused and makes no call; "
    "the join's test packages/runtime/test/runner-outer-line.test.ts:291 ('a project already past its line at Start: "
    "no task starts, and the session says so once, naming them') and docs/user-guide.md:1823-1824 on branch "
    "merge/s4-prestep4 say the same. If the spending has reached CHF 0.30 (outcome (a) with the budget used up), no "
    "80% line is said, because a limit at or past its cap is not a line (compose.ts:2594-2597, :2620): then first set "
    "the project budget to the spending divided by 0.9, rounded up to the centime, with chat 'set the project "
    "budget to <amount> CHF' -> Yes (a fixed pattern, so no model call: packages/commands/src/intent.ts:1088-1115, "
    "packages/runtime/src/conversation/agent.ts:1625-1638; past its 80% line and below the budget; the paused task "
    "is not woken, since it has no room below 80%), and the words name that budget. No model call is made either way, so the cost is "
    "unchanged. The words are judged here in both outcomes. ")
rep(I["R2-04"], "method", "set the project budget to its spend plus CHF 0.10 and Start once more. Before the "
    "session-budget part,", "set the project budget to its spend plus CHF 0.10 and Start once more. " + R204_EXTRA
    + "Before the session-budget part,", "items[R2-04]")
rep(I["R2-04"], "bar", "(the method makes sure of it, so the 80% words are judged here)", "(the method makes sure of it)",
    "items[R2-04]")
R204_BAR_ADD = (
    " In both outcomes the 80% words are judged here (check 18), at the method's extra Start after the project-budget "
    "part: it ends at once and runs no task, with the session log " + W_LOG_P + ", the result, the Inbox Update and the "
    "notification " + W_END_P + ", the badge " + W_BADGE_P + " and the task's row " + W_ROW_P + " (with the budget the "
    "method set, if it set one); 0 ledger rows from that Start.")
rep(I["R2-04"], "bar", "the stop at 100% pauses the run with the project words.",
    "the stop at 100% pauses the run with the project words." + R204_BAR_ADD, "items[R2-04]")
rep(I["R2-04"], "unsure", "which of (a) or (b) comes depends on the real tasks' sizes.",
    "which of (a) or (b) comes depends on the real tasks' sizes; the 80% words are judged in both outcomes, at the "
    "method's extra Start (check 18).", "items[R2-04]")
setv(I["R2-04"], "evidence", "card and row screenshots, ledger.tsv, session log.",
     "card and row screenshots, ledger.tsv, session log, and the extra Start's Inbox Update and task row (check 18).",
     "items[R2-04]")
R204_HOW = ("On Linux, project 'Swap flyer' in a local folder: budget CHF 0.30 in Chat, Start; once it stops, Start once "
            "more; later set the budget per session to CHF 0.20 and add a bigger task.")
R204_PASS = ("Project: the budget stop or the 80% stop; one more Start runs nothing and shows the 80% words. Session: "
             "'The session's budget is used.' The larger task is explained. Nothing spent past either limit.")
setv(L["R2-04"], "how",
     "On Linux, project 'Swap flyer' in a local folder: set its budget to CHF 0.30 in Chat and Start; later set the "
     "budget per session to CHF 0.20 and add a bigger translation task.", R204_HOW, "owner R2-04", 35, owner=True)
setv(L["R2-04"], "pass",
     "Project: 'Ended before the project's budget of CHF 0.30 ran out.' or the 80% stop, words matching actions. "
     "Session: 'The session's budget is used.' The larger task is explained. Nothing spent past either limit.",
     R204_PASS, "owner R2-04", 35, owner=True)
for x_ in ("R2-05", "R2-06"):
    assert "(R2-04 judges those words)" in I[x_]["bar"], x_
assert "the words say why" in ROW80["how"]  # true now in both outcomes

# =====================================================================================================================
# M2: R6-W16b sees the month's 80% words on Windows: a second small task, one Start after the pause
# =====================================================================================================================
W16B_ADD = (
    "Then add a second small task with 'New task' -> 'Add task' ('" + SMALL_W + "'), with 'Priority' set to Low, so "
    "that the research task runs first (with no approved first session, ready tasks run by priority, then by age: "
    "packages/runtime/src/session/runner.ts:7922-7924; the dialog's 'Priority' field, 'High runs first.', "
    "apps/ui/src/pages/project/NewTaskDialog.tsx:340-341); adding it makes no model call (POST /projects/:id/tasks, "
    "packages/runtime/src/daemon/server.ts:1794-1822; check 18). ")
rep(W16B, "method", "with the file ics-more.md and a task budget of CHF 1.00. Press Start session.",
    "with the file ics-more.md and a task budget of CHF 1.00. " + W16B_ADD + "Press Start session.", "items[R6-W16b]")
W16B_EXTRA = (
    "Then, before the raise, the month's 80% words (check 18): read the month's spend on Costs and, with the small task "
    "still ready, press Start once more (the 'Session budget (CHF)' field emptied again; no 65 s wait is needed, since "
    "the line is read with nothing cached: packages/runtime/src/daemon/compose.ts:2592-2593). With the spend at or past "
    "CHF 0.24 and below CHF 0.30, the session ends at once and runs no task: the session log says once " + W_LOG_M
    + " (packages/runtime/src/session/stop-words.ts:180-197; runner.ts:3532-3551); the result, the Inbox Update and "
    "the notification say " + W_END_M + " (stop-words.ts:170-172; result.ts:488); the badge reads " + W_BADGE_M + " "
    "(stop-words.ts:200-202) and the small task's row " + W_ROW_M + " (packages/runtime/src/daemon/task-words.ts:"
    "1190-1192). The paused research task stays paused, with its card: a Start wakes only paused tasks whose limit "
    "changed (packages/runtime/src/session/budget-card.ts:651-659, from packages/runtime/src/daemon/start-gate.ts:374), "
    "and the cap has not changed. If the spend has reached CHF 0.30, no 80% line is said (a limit at or past its cap "
    "is not a line, compose.ts:2594-2597): that Start runs the small task into the cap's stop before any model call "
    "(packages/billing/src/caps.ts:7, :242), and 'Windows 80% words not seen' is recorded. Then cancel the small task "
    "(Tasks tab -> Cancel -> 'Cancel task', apps/ui/src/lib/task-actions.ts:72, :133-135), so that only the research "
    "task is left; none of this makes a model call. ")
rep(W16B, "method", "Read every sentence of R2-05 Variant A, the toast and the tray. Then raise the cap to CHF 12",
    "Read every sentence of R2-05 Variant A, the toast and the tray. " + W16B_EXTRA + "Then raise the cap to CHF 12",
    "items[R6-W16b]")
NO_80_W16B = (
    "no new task starts past it and the current one finishes (or pauses at the cap, with the cap pause's words); "
    + NEW_OUTCOME + ". The 80% words on Windows are judged here (check 18), at the method's Start after the pause and "
    "before the raise: it ends at once and runs no task, with the month's words as R0-16 quotes them: " + W_END_M
    + " in the result, the Inbox Update and the notification, the session log's line naming the small task, the badge "
    + W_BADGE_M + " and the small task's row " + W_ROW_M + "; the paused research task stays paused until the raise. "
    "If the spend had reached CHF 0.30, record 'Windows 80% words not seen' (R2-04 judges those words).")
rep(W16B, "bar", "The 80% line (the build has R0-16): " + NO_80, "The 80% line (the build has R0-16): " + NO_80_W16B,
    "items[R6-W16b]")
setv(W16B, "evidence", "C:\\FrTest\\shots, CDP page text (route A), Costs screenshots, daemon log lines.",
     "C:\\FrTest\\shots, CDP page text (route A), Costs screenshots, daemon log lines; the extra Start's session log, "
     "Inbox Update and the small task's row (check 18).", "items[R6-W16b]")
W16B_HOW18 = ("First paid check on Windows: new project, cap CHF 0.30, a research task and a small one; Start; after the "
              "pause, Start again; cancel the small task; raise to CHF 12, Start.")
W16B_PASS18 = ("Same pause words as on Linux, no Continue; the second Start runs nothing, with the 80% words; nothing "
               "spent after the pause; same CHF everywhere; raise confirmed on the PC; task ends Done.")
setv(L["R6-W16b"], "how",
     "First paid check on Windows, in a new project: set 'Monthly spending cap' to CHF 0.30, start a CHF 1.00 research "
     "task with 'Session budget (CHF)' empty; after the pause, raise to CHF 12, Start.", W16B_HOW18, "owner R6-W16b", 35,
     owner=True)
setv(L["R6-W16b"], "pass",
     "The same pause words as on Linux; nothing spent after the pause; no Continue on the card; same CHF everywhere; the "
     "raise is confirmed on the PC's own device and the task ends Done.", W16B_PASS18, "owner R6-W16b", 35, owner=True)
assert "Windows: no new task starts" in ROW80["how"]  # kept: the Start does not disturb the paused task (M2_CODE)

# =====================================================================================================================
# M3: R6-W02 on the second Windows test profile (after a yes at R6-W16b's stop-and-ask)
# =====================================================================================================================
W02_HOME2 = (
    "If R6-W16b's raise cannot be confirmed and the owner says yes at its stop-and-ask, steps 2-4 run on the second "
    "Windows test profile, C:\\FrTest\\home2 (check 18): the owner types the key and the test token in its setup "
    "assistant, its entries are under forerunner-step4b (names only), and step 4's search runs over both profile "
    "folders: findstr /s /m /c:\"sk-ant-\" /c:\"github_pat_\" \"C:\\FrTest\\home\\*\" \"C:\\FrTest\\home2\\*\".")
rep(I["R6-W02"], "method", "so the first model call on the PC is R6-W16b's (check 17).",
    "so the first model call on the PC is R6-W16b's (check 17). " + W02_HOME2, "items[R6-W02]")
rep(I["R6-W02"], "bar", "Entries for forerunner-step4 exist under Windows Credentials (names only).",
    "Entries for forerunner-step4 exist under Windows Credentials (names only), and for forerunner-step4b if the "
    "second Windows test profile was made (R6-W16b's yes route).", "items[R6-W02]")
rep(I["R6-W02"], "bar", "The findstr search (run over C:\\FrTest\\home) finds 0 files.",
    "The findstr search (run over C:\\FrTest\\home, and over C:\\FrTest\\home2 too on that route) finds 0 files.",
    "items[R6-W02]")
W02_PASS18 = ("Entries for each test profile exist, names only; your existing entries are unchanged; after restart Chat "
              "answers with no 'add your key' prompt; the search finds 0 files; the key is never shown.")
setv(L["R6-W02"], "pass",
     "Entries for the test profile exist, names only; your existing entries are unchanged; after restart Chat answers "
     "with no 'add your key' prompt; the search finds 0 files; the key is never shown.", W02_PASS18, "owner R6-W02", 35,
     owner=True)

# =====================================================================================================================
# M4: on the page, the typing of the key and token comes on its own line above R6-W16b
# =====================================================================================================================
assert ttl("R6-W02") == "Key and token kept in Windows Credential Manager, working after restart"
BEFORE_W16B = ('First you type the Claude API key and the test token in setup on your PC: the first step of "'
               + ttl("R6-W02") + '", further down.')
pr["before_check"] = {"R6-W16b": BEFORE_W16B}
written.append(("owner plain-runs.before_check[R6-W16b]", BEFORE_W16B, 35))
log("owner plain-runs.before_check", "added {'R6-W16b': " + repr(BEFORE_W16B) + "}")

# =====================================================================================================================
# M5: if R6-W16b is cut for money, the cap is CHF 12 from the start (route A's click 6, the money rule, the set-up)
# =====================================================================================================================
CUT_CLICK = "If that check was cut for money, set CHF 12 here instead."
repl(p["windows"]["options"][0]["owner_clicks"], 5, "that check then raises it to CHF 12.)",
     "that check then raises it to CHF 12. " + CUT_CLICK + ")", "windows.options[A].owner_clicks")
written.append(("windows.options[A].owner_clicks[5]", p["windows"]["options"][0]["owner_clicks"][5], None))
rep(RUNS["R6"], "setup", "if R6-W16b is cut, the cap is set to CHF 12 before the first paid item.",
    "if R6-W16b is cut for money, the cap is set to CHF 12 instead (route A's click 6), before the first paid item.",
    "runs[R6]")
repl(p["windows"]["facts"], 4, "raised to CHF 12 at its end for the rest of the test:",
     "raised to CHF 12 at its end for the rest of the test (or set to CHF 12 at the start if R6-W16b is cut for money):",
     "windows.facts")

# =====================================================================================================================
# M6: the Windows stop-and-ask: a yes means typing the key and token once more; a no means a second window or not tried
# =====================================================================================================================
R6_STOP18 = (
    "R6-W16b's raise to CHF 12 cannot be confirmed on the PC: a failed check; stop and ask the owner. With his yes, he "
    "types the key and the test token once more, in the second Windows test profile (a fresh one, C:\\FrTest\\home2, "
    "R6-W16b's method), and the paid Windows items go on there; with his no, they wait for a fix (made in step 4's fix "
    "phase) and then need a second, shorter window at his PC with the fixed build installed, or are reported as not "
    "tried. The free Windows items run either way.")
setl(RUNS["R6"]["stops"], 4, R6_STOP_NEW, R6_STOP18, "runs[R6].stops")
rep(W16B, "method", "With his yes, a second fresh Windows test profile carries on the paid Windows items: "
    "C:\\FrTest\\home2 with", "With his yes, the paid Windows items go on in the second Windows test profile, a fresh "
    "one (check 18): C:\\FrTest\\home2 with", "items[R6-W16b]")
rep(W16B, "method", "the key and the test token typed again by the owner in its setup assistant (Credential Manager "
    "entries under forerunner-step4b)", "the key and the test token typed once more by the owner in its setup assistant "
    "(Credential Manager entries under forerunner-step4b; R6-W02's steps 2-4 then run there)", "items[R6-W16b]")
rep(W16B, "method", "With his no, the paid Windows items wait until a fix makes the raise work (tried again after each "
    "fix in step 4's fix phase); the free Windows items still run, and the paid ones not run by the hand-over are "
    "reported as not tried.", "With his no, the paid Windows items wait for a fix that makes the raise work (made in "
    "step 4's fix phase); they then need a second, shorter window at the owner's PC with the fixed build installed, "
    "where the raise is tried again first, or, if none comes before the hand-over, they are reported as not tried. The "
    "free Windows items run either way.", "items[R6-W16b]")
FACT7 = ("If R6-W16b's raise to CHF 12 cannot be confirmed on the PC, the session stops and asks the owner (check 18): "
         "with a yes he types the key and the test token once more, in the second Windows test profile "
         "(C:\\FrTest\\home2), and the paid Windows checks go on there; with a no, the paid Windows checks wait for a "
         "fix and then need a second, shorter window at his PC with the fixed build installed, or are reported as not "
         "tried. The free Windows checks run either way (runs[R6].stops[4], R6-W16b's method).")
assert len(p["windows"]["facts"]) == 7
p["windows"]["facts"].append(FACT7)
log("windows.facts", "added [7]: " + FACT7)
Q1_ADD = " If a Windows fix is needed, re-checking it needs a second, shorter window at the PC."
setv(Q["Q1"], "why", Q["Q1"]["why"], Q["Q1"]["why"] + Q1_ADD, "questions[Q1]")
assert PQ["Q1"]["why"].endswith("and 5–7 hours for all of them.")
setv(PQ["Q1"], "why", PQ["Q1"]["why"], PQ["Q1"]["why"] + " If a Windows fix is needed, re-checking it needs a second, "
     "shorter window at your PC.", "owner Q1", None, owner=True)

# =====================================================================================================================
# M9: route (ii)-only text marked; route (i)'s case given
# =====================================================================================================================
rep(RUNS["R2"], "setup", "The monthly-cap items come last and the cap is raised back to CHF 40 through Settings ('Confirm "
    "on this device').", "The monthly-cap items come last; on route (ii) only, where they run on fr-4, the cap is raised "
    "back to CHF 40 through Settings at their end ('Confirm on this device'); on route (i), the expected one, R2-05's "
    "raise at its end is on its own fresh profile, to CHF 40 less fr-4's month spend (R2-05).", "runs[R2]")
repl(RUNS["R2"]["stops"], 2, "The cap raise cannot be confirmed: record a finding,",
     "The cap raise cannot be confirmed (R2-05's raise back to CHF 40 on fr-4, on route (ii) only; or R0-08's raise of "
     "fr-4's cap to CHF 50: totals.fallback_if_asked.trigger): record a finding,", "runs[R2].stops")
R2_STOP_I = (" On route (i), the expected one, where R2-05 runs on its own fresh profile, a raise there that cannot be "
             "confirmed fails R2-05, and R2-06 is recorded as not tried, with no question (R2-06 says so).")
assert RUNS["R2"]["stops"][2].endswith("(totals.fallback_if_asked.if_no).")
setl(RUNS["R2"]["stops"], 2, RUNS["R2"]["stops"][2], RUNS["R2"]["stops"][2] + R2_STOP_I, "runs[R2].stops")
R205_P2_OLD = ("Variant A only, on the Book swap shelf project, after R2-01 to R2-04. Research task as R2-01 with the file "
               "swap/ics-more.md and a task budget of CHF 1.00.")
R205_P2 = ("Variant A only. On route (ii), on the Book swap shelf project on fr-4, after R2-01 to R2-04; on route (i), "
           "the expected one, in the app-made project 'swap-money' on route (i)'s own fresh profile (see the first "
           "paragraph), after R2-01 to R2-04. Research task as R2-01 with the file swap/ics-more.md (on route (i), in "
           "'swap-money', the file ics-more.md) and a task budget of CHF 1.00.")
rep(m205_, "method", R205_P2_OLD, R205_P2, "items[R2-05]")

# =====================================================================================================================
# M10: nits
# =====================================================================================================================
# (a) R0-10.method and totals.calendar: done above with M8 (R3A_LIVE8)
assert R3A_LIVE8 in R010["method"] and "R3a-01 starts from the R0-10 commit; R3a-02 and R3a-03 also need the live-8 " \
    "files, branch fix/s4-live8, after their dry run and review" in t["calendar"]
# (b)
SUB_READ = " The allowance is read in Settings before the run."
rep(I["R5c-23"], "unsure", SUB76, SUB76 + SUB_READ, "items[R5c-23]")
# (d) revise-summary(.raw).json: totals and calendar from plan.v4.json (after the recompute below); gen_page.py no
# longer falls back to revise-summary
page_rep("M10d rev load", 'rev = load("owner/revise-summary.json", {})\n', "")
page_rep("M10d fixes", 'fixes = pf or rev.get("pre_step4_fixes") or plan.get("pre_step4_fixes") or []',
         'fixes = pf or plan.get("pre_step4_fixes") or []')
page_rep("M10d calendar", 'calendar = pr.get("calendar") or plain(rev.get("calendar") or T.get("calendar", ""))',
         'calendar = pr.get("calendar") or plain(T.get("calendar", ""))')
# (e)
page_rep("M10e", "If the new build is not ready when your two tokens are in place, runs that don't meet them start on "
         "today's build meanwhile.", "If the new build is not ready when your two tokens are in place and you have "
         "said go, runs that don't meet them start on today's build meanwhile.")
# (f) one name per profile: the test profile, the money-check profile, the spare test profile, the subscription test
# profile, the second Windows test profile
IF_YES_PLAIN_NEW = FB["if_yes"]["plain"].replace("run on the fresh test profile for the checks that ran there",
                                                  "run on the spare test profile for the checks that ran there")
assert IF_YES_PLAIN_NEW != FB["if_yes"]["plain"]
setv(FB["if_yes"], "plain", FB["if_yes"]["plain"], IF_YES_PLAIN_NEW, "totals.fallback_if_asked.if_yes", owner=True)
PQ4_ANSWER_NEW = PQ["Q4"]["answer"].replace(
    "I use it on a fresh test profile here on Linux, and you paste",
    "I use it here on Linux on the subscription test profile, a new one with only this token, and you paste")
assert PQ4_ANSWER_NEW != PQ["Q4"]["answer"]
setv(PQ["Q4"], "answer", PQ["Q4"]["answer"], PQ4_ANSWER_NEW, "owner Q4", None, owner=True)
SUB_ROW = row("Pay through your Claude subscription")
SUB_ROW_HOW = ("On Linux, the subscription test profile, with only your subscription token, runs one chat answer and one "
               "task; on your PC one task too, cut first if money runs short.")
setv(SUB_ROW, "how", "On Linux, a fresh test profile with only your subscription token runs one chat answer and one task; "
     "on your PC one task too, cut first if money runs short.", SUB_ROW_HOW, "owner coverage.rows[subscription]", 30,
     owner=True)
SETUP_ROW = row("Setup assistant: your name, your agent's name and your time zone")
rep(SETUP_ROW, "how", "Walk the setup assistant on a fresh profile on Linux and on your PC,",
    "Walk the setup assistant on the test profile on Linux and on your PC,", "owner coverage.rows[setup assistant]", 30,
    owner=True)
R523_HOW18 = ("On Linux, the subscription test profile, whose only Claude sign-in is your subscription token: one chat "
              "answer and one small task; then read Costs and, if it costs nothing, try once with a wrong token.")
setv(L["R5c-23"], "how", "On Linux, a fresh test profile whose only Claude sign-in is your subscription token: one chat "
     "answer and one small task; then read Costs and, if it costs nothing, try once with a wrong token.", R523_HOW18,
     "owner R5c-23", 35, owner=True)
setv(L["R0-02"], "title", "The app starts in a fresh test profile, with no secrets leaked",
     "The app starts in the test profile, with no secrets leaked", "owner R0-02", 12, owner=True)
page_rep("M10f fb_line", "you before going on. Going on with a fresh test profile would leave these checks, if not yet "
         "run, ", "you before going on. Going on with the spare test profile (an empty one kept for this case) would "
         "leave these checks, if not yet run, ")
page_rep("M10f money", "If these two money checks run on their own fresh profile (the expected way) and its raise fails, "
         "the ", "If these two money checks run on the money-check profile, an empty one of their own (the expected "
         "way), and its raise fails, the ")
page_rep("M10f money 2", "runs last on the fresh test profile if you say ", "runs last on the spare test profile if you say ")
# (c) and (f): the never-cut sentence names the spare profile and the parts that exist only with a yes
page_rep("M10c fb_nc_yes", 'fb_nc_yes = ((f" Going on with a fresh test profile would leave {NUMW',
         'fb_nc_yes = ((f" Going on with the spare test profile would leave {NUMW')
page_rep("M10c fb_nc_q", "# check 16, K5: 'would leave', and only for a check not yet run at the stop\n",
         "# check 18, M10c: the never-cut checks whose parts exist only with a yes to a question, computed from the "
         "only_with entries\n"
         "fb_nc_q = [e for e in FB[\"not_tried\"] if e.get(\"only_with\") and e[\"item\"] in never_ids]\n"
         "fb_nc_qs = {}\n"
         "for e in fb_nc_q:\n"
         "    fb_nc_qs.setdefault(e[\"only_with\"], []).append(e[\"plain\"])\n"
         "fb_nc_qtxt = \"\".join(f\" ({NUMW.get(len(fb_nc_part) + len(ps), str(len(fb_nc_part) + len(ps))).lower()} with \"\n"
         "                     f\"a yes to question {QNUM[q]}: also {fb_and(ps)})\" for q, ps in fb_nc_qs.items())\n"
         "# check 16, K5: 'would leave', and only for a check not yet run at the stop\n")
page_rep("M10c ends", "              + (\", if not yet run, waiting for the test profile's raise, apart from its Settings step.\"\n"
         "                 if len(fb_nc_part) == 1\n"
         "                 else \", if not yet run, waiting for the test profile's raise, apart from their Settings steps.\"))\n",
         "              + (\", if not yet run, waiting for the test profile's raise, apart from its Settings step\"\n"
         "                 if len(fb_nc_part) == 1\n"
         "                 else \", if not yet run, waiting for the test profile's raise, apart from their Settings steps\")\n"
         "              + fb_nc_qtxt + \".\")\n")
NC_Q = [e for e in FB["not_tried"] if e.get("only_with") and e["item"] in t["never_cut_ids"]]
assert [(e["item"], e["only_with"]) for e in NC_Q] == [("R4-02", "Q2")], NC_Q
# (g) question 6 on the page ('Changes on your PC', Q9) and the plan's Q9
setl(PQ["Q9"]["list"], 2, "the folder C:\\FrTest itself",
     "the folder C:\\FrTest itself, and C:\\FrTest\\home2 inside it if a second Windows test profile is made",
     "owner Q9.list", None, owner=True)
setl(PQ["Q9"]["list"], 4, "Windows Credential Manager entries named forerunner-step4",
     "Windows Credential Manager entries named forerunner-step4 and forerunner-step4nogit, and forerunner-step4b if a "
     "second Windows test profile is made", "owner Q9.list", None, owner=True)
rep(Q["Q9"], "question", "Credential Manager entries under forerunner-step4;",
    "Credential Manager entries under forerunner-step4 and forerunner-step4nogit (R6-W03), and forerunner-step4b with "
    "C:\\FrTest\\home2 only after a yes at R6-W16b's stop-and-ask;", "questions[Q9]")
# (h) the header and the Time question: 14.5 h of fixes, 12 h of them already done
FIX_DONE_H = sum(f_["hours"] for f_ in p["pre_step4_fixes"] if f_["status"].startswith("done"))
assert FIX_DONE_H == 12.0 and t["hours_fixes"] == 14.5
rep(PQ["Q10"], "question", "about 44.75 hours of runs and 14.5 hours of fixes first, plus",
    "about 44.75 hours of runs and 14.5 hours of fixes first, 12 hours of them already done, plus", "owner Q10", None,
    owner=True)
rep(Q["Q10"], "question", "(about 44.75 h of runs and 14.5 h of fixes before the runs that need them)",
    "(about 44.75 h of runs and 14.5 h of fixes before the runs that need them, 12 h of them already done: R0-10, "
    "R0-15 and R0-16; R0-17's 2.5 h is in progress)", "questions[Q10]")
page_rep("M10h fix_done", "fix_hours = float(T.get(\"hours_fixes\") or sum(float(f.get(\"hours\", 0) or 0) for f in fixes))\n",
         "fix_hours = float(T.get(\"hours_fixes\") or sum(float(f.get(\"hours\", 0) or 0) for f in fixes))\n"
         "# check 18, M10h: the fixes already done (plan.pre_step4_fixes[].status); each plain card says its status\n"
         "FIX_STATUS = {f[\"id\"]: f.get(\"status\", \"\") for f in plan.get(\"pre_step4_fixes\", [])}\n"
         "fix_done = sum(float(f[\"hours\"]) for f in plan.get(\"pre_step4_fixes\", []) if FIX_STATUS[f[\"id\"]].startswith(\"done\"))\n"
         "for f in pf:\n"
         "    assert FIX_STATUS.get(f[\"id\"]) and FIX_STATUS[f[\"id\"]] in f[\"why\"], (\"a fix card does not say its status\", f[\"id\"])\n")
page_rep("M10h header", "of session time: {hours_runs:g} h of runs plus {fix_hours:g} h of fixes first</span>",
         "of session time: {hours_runs:g} h of runs plus {fix_hours:g} h of fixes, {fix_done:g} h of them already "
         "done</span>")

# =====================================================================================================================
# gen_page.py: M4 (the line above R6-W16b), M5 and M6 (the Windows money rule and stop-and-ask), M7 (never-cut)
# =====================================================================================================================
page_rep("M4 PRE", "def runs_detail():\n",
         "# check 18, M4: a line shown above a check in its run (owner/plain-runs.json before_check); each names a later\n"
         "# check of the same run by its owner title\n"
         "PRE = pr.get(\"before_check\", {})\n"
         "def _pre_title(x):\n"
         "    return re.sub(r\"\\s*\\((?:optional|only with your yes)\\)$\", \"\", lines[x][\"title\"])\n"
         "\n\n"
         "for _i, _s in PRE.items():\n"
         "    _ids = next(r for r in runs if r[\"id\"] == by_id[_i][\"run\"])[\"item_ids\"]\n"
         "    assert any('\"' + _pre_title(x) + '\"' in _s for x in _ids[_ids.index(_i) + 1:]), \\\n"
         "        (\"a before-check line names no later check of its run\", _i)\n"
         "\n\n"
         "def runs_detail():\n")
page_rep("M4 loop", "        out.extend(item_line(i) for i in ids)\n",
         "        for i in ids:\n"
         "            if i in PRE:\n"
         "                out.append(f'<li class=\"pre\"><p>{E(PRE[i])}</p></li>')\n"
         "            out.append(item_line(i))\n")
page_rep("M4 css", ".its{list-style:none;padding:0;margin:8px 0 0}\n",
         ".its{list-style:none;padding:0;margin:8px 0 0}\n"
         ".pre{padding:4px 0 4px 14px;margin:0 0 8px;border-left:3px dashed var(--rule)}"
         ".pre p{margin:0;font-size:15px;color:var(--mute)}.fbw{max-width:70ch}\n")
page_rep("M6 assert", "assert any(\"cannot be confirmed\" in s and \"second fresh Windows test profile\" in s for s in "
         "WIN_RUN[0].get(\"stops\", [])), \\\n    \"the Windows run's stops do not say what a failed raise means\"\n",
         "assert any(\"cannot be confirmed\" in s and \"second Windows test profile\" in s and \"second, shorter window\" in s\n"
         "           for s in WIN_RUN[0].get(\"stops\", [])), \"the Windows run's stops do not say what a failed raise means\"\n"
         "# check 18, M5: if the monthly-cap check is cut for money, CHF 12 is set from the start (set-up and click 6)\n"
         "assert \"cut for money\" in WIN_RUN[0][\"setup\"] and any(\"If that check was cut for money, set CHF 12 here \"\n"
         "                                                        \"instead.\" in c for o in plan[\"windows\"][\"options\"]\n"
         "                                                        if o.get(\"id\") == \"A\" for c in o[\"owner_clicks\"])\n")
page_rep("M5 M6 win_line",
         "win_line += (f' The first paid check there is \"{win_first}\": the cap starts at CHF 0.30 and its raise to CHF 12 '\n"
         "             \"sets the cap for the rest of the Windows run. If that raise cannot be confirmed on your PC, I stop and \"\n"
         "             \"ask you: with a yes, a second fresh Windows test profile carries on the paid Windows checks; with a no, \"\n"
         "             \"they wait until a fix makes the raise work, and those not run by the hand-over are reported as not \"\n"
         "             \"tried.\")\n",
         "win_line += (f' The first paid check there is \"{win_first}\": the cap starts at CHF 0.30 and its raise to CHF 12 '\n"
         "             \"sets the cap for the rest of the Windows run. If that check was cut for money, the cap is set to \"\n"
         "             \"CHF 12 at the start instead. If that raise cannot be confirmed on your PC, I stop and ask you. With \"\n"
         "             \"a yes, you type the key and the test token once more, in the second Windows test profile, and the \"\n"
         "             \"paid Windows checks go on there. With a no, the paid Windows checks wait for a fix; then they need \"\n"
         "             \"a second, shorter window at your PC with the fixed build installed, or they are reported as not \"\n"
         "             \"tried. The free Windows checks run either way.\")\n")
page_rep("M7 win_nc_line", "owner_minutes = plain(T.get(\"owner_minutes\", \"\"))\n",
         "# check 18, M7: the never-cut Windows checks that a no at the Windows stop-and-ask holds back\n"
         "WIN_NC_PAID = [x for x in WIN_PAID[1:] if x in never_ids]\n"
         "assert WIN_NC_PAID == [\"R6-W02\", \"R6-W16\"], WIN_NC_PAID\n"
         "win_nc_line = (f'If the Windows raise fails and you say no, the never-cut check \"{fb_title(\"R6-W16\")}\" and the '\n"
         "               f'paid step of the Windows setup check, \"{fb_title(\"R6-W02\")}\", also wait for the fix, and are '\n"
         "               'reported as not tried if the fix comes too late; with a yes, they run on the second Windows test '\n"
         "               'profile.')\n"
         "owner_minutes = plain(T.get(\"owner_minutes\", \"\"))\n")
page_rep("M7 template", "<p class=\"fbl\">{E(fb_nc_line)}</p>\n",
         "<p class=\"fbl\">{E(fb_nc_line)}</p>\n<p class=\"fbw\">{E(win_nc_line)}</p>\n")

# ---- M11: if_no.runs_anyway in the rule's order (check 17 moved R6-W16b and left this list in the old order;
# same 47 members, so no count and no text changes)
assert sorted(NO_ANYWAY) == sorted(NO["runs_anyway"]) and NO_ANYWAY != NO["runs_anyway"]
setv(NO, "runs_anyway", list(NO["runs_anyway"]), list(NO_ANYWAY), "totals.fallback_if_asked.if_no")

# ---- M11: R2-04's first budget line in the words a fixed pattern understands (no model call; the old words went to
# the model: packages/commands/src/intent.ts:1088-1115, packages/runtime/src/conversation/agent.ts:1625-1638)
rep(I["R2-04"], "method", "Chat: 'set this project's budget to CHF 0.30' -> Yes.",
    "Chat: 'set the project budget to 0.30 CHF' -> Yes (a fixed pattern, so no model call).", "items[R2-04]")

# =====================================================================================================================
# recompute runs and totals (make_v4 formulas) and the texts that quote them: no cost changed this round (check 18: the
# new Starts, task adds and the cancel make no model call)
# =====================================================================================================================
EXPECT_BEFORE = dict(EXPECT)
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
assert changed_runs == {}, changed_runs  # check 18: M1 and M2 add free steps only: no run's figures change
assert (RUNS["R6"]["usd"], RUNS["R6"]["optional_usd"], RUNS["R6"]["stop_at_usd"]) == (6.91, 0.5, 10.0)
assert set(RUNS["R6"]["item_ids"]) == set(R6_ORDER_OLD) and len(RUNS["R6"]["item_ids"]) == len(R6_ORDER_OLD)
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
assert t["hours_note"] == KEEP["hours_note"]  # no hours change: L1 reorders R6, L4 adds a free step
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
assert regen == [], regen  # no group, optional figure or hour changed
# overview.money quotes planned, the bar end and both margins: regenerated from the totals
MONEY_TMPL = ("Planned about USD %.2f, plus USD %.2f for checks that run only if an earlier run did not already show the "
              "result or only with your yes (counted as if you say yes), USD %.2f retry allowances and USD %d kept back "
              "for repeat tries of must-run checks and re-checks after fixes = about USD %.2f, which leaves USD %.2f "
              "under USD 73 and USD %.2f under USD 94.80.")
money_old = MONEY_TMPL % (EXPECT_BEFORE["planned"], EXPECT_BEFORE["conditional"], EXPECT_BEFORE["retry"], int(reserve),
                          EXPECT_BEFORE["ppr"], EXPECT_BEFORE["margin"], EXPECT_BEFORE["outer"])
money_new = MONEY_TMPL % (planned, conditional_usd, retry, int(reserve), ppr, margin, margin_outer)
assert money_old == money_new and p["overview"]["money"].endswith(money_new)
for v in (planned, conditional_usd, retry, ppr, margin, margin_outer):
    assert "USD %.2f" % v in p["overview"]["money"], v
# the in-app spend quoted in whole dollars (risks[0], R0-08) still holds
inapp_usd = round(sum(RUNS[r_]["usd"] for r_ in INAPP), 2)
fr4_i_usd = round(inapp_usd - 0.6 - 1.4, 2)
fr4_ii_usd = round(inapp_usd - 0.6, 2)
assert (inapp_usd, fr4_i_usd, fr4_ii_usd) == (34.04, 32.04, 33.44), (inapp_usd, fr4_i_usd, fr4_ii_usd)
assert (int(half_up(inapp_usd, "1")), int(half_up(fr4_i_usd, "1")), int(half_up(fr4_ii_usd, "1"))) == (34, 32, 33)
assert (int(half_up(fr4_i_usd / USD_PER_CHF, "1")), int(half_up(fr4_ii_usd / USD_PER_CHF, "1"))) == (26, 27)
# R6's cap (L1): CHF 12, set by R6-W16b's raise; its 80% line is CHF 9.60, and R6's stop (USD 10, about CHF 8 at the
# plan's USD 1.25 per CHF) stays below it
assert half_up(Decimal("12") * Decimal("0.8")) == 9.6 and half_up(RUNS["R6"]["stop_at_usd"] / USD_PER_CHF) == 8.0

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
assert feat_changes == [], feat_changes  # no status, rank, condition or never-cut flag changed this round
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
assert status_changes == [], status_changes
counts_before = json.loads(json.dumps(cov["counts"]))
cov["counts"] = {"rows": len(ROWS), "areas": len({r_["area"] for r_ in ROWS}),
                 **{s: sum(1 for r_ in ROWS if r_["status"] == s) for s in STATUSES},
                 "must_run": sum(1 for r_ in ROWS if r_["must_run"])}
by_area_before = json.loads(json.dumps(cov["by_area"]))
cov["by_area"] = {a: {s: sum(1 for r_ in ROWS if r_["area"] == a and r_["status"] == s) for s in STATUSES}
                  for a in dict.fromkeys(r_["area"] for r_ in ROWS)}
EXPECT_COUNTS = {"rows": 171, "areas": 16, "tested": 84, "tested (draft method)": 36, CUT: 10,
                 "optional, only if money allows": 2, "only with your yes": 5, "not tested in step 4": 34,
                 "must_run": 55}
assert cov["counts"] == EXPECT_COUNTS == counts_before, cov["counts"]
assert cov["by_area"] == by_area_before, "by_area changed"
log("owner coverage.counts, coverage.by_area", "recomputed by the status rule: unchanged (only the subscription "
    "row's and the setup-assistant row's how change)")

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
# R2-06's and R2-07's paragraphs as they stand now (fix15's checks read them)
PARAS_206 = [x for x in I["R2-06"]["method"].split("\n\n") if x.startswith("Where it runs: on route (i)")]
PARAS_207 = [x for x in I["R2-07"]["method"].split("\n\n") if x.startswith("R2-07 makes no model call")]
assert len(PARAS_206) == 1 and len(PARAS_207) == 1
R206_WHERE, R207_ADD = "\n\n" + PARAS_206[0], "\n\n" + PARAS_207[0]
# =====================================================================================================================
# self-check on the new state (fix15 checks, adapted, plus this round's)
# =====================================================================================================================
ids = set(I)
assert len(ids) == len(p["items"]) == 134
ID_RE = re.compile(r"\bR\d[a-c]?-W?\d+[a-z]?\b")
refs = {
    "coverage.features": [x for f in p["coverage"]["features"] for x in f["step4_items"]],
    "coverage.sources": [x for s in p["coverage"]["sources"] for x in s["step4_items"]],
    "never_cut_ids": t["never_cut_ids"], "draft_items": p["draft_items"],
    "windows.items_by_option": [x["item"] for x in p["windows"]["items_by_option"]],
    "runs.item_ids": [x for r_ in p["runs"] for x in r_["item_ids"]],
    "cut_order.items": [x for c in t["cut_order"] for x in ID_RE.findall(c["items"])],
    "fallback_if_asked": [e["item"] for e in FB["runs_there"] + FB["runs_anyway"] + FB["not_tried"]]
                         + [x for tr in FB["trigger"] for x in ID_RE.findall(tr)] + ID_RE.findall(FB["setup"])
                         + FB["if_no"]["waits"] + FB["if_no"]["runs_anyway"]
                         + [e["item"] for e in FB["if_no"]["not_tried"]] + ID_RE.findall(FB["if_yes"]["rule"]),
}
for where, lst in refs.items():
    assert not [x for x in lst if x not in ids], where
for c in t["cut_order"]:
    for x in ID_RE.findall(c["items"]):
        assert not I[x]["never_cut"] and (I[x]["cut_rank"] == c["rank"] or
                                          (I[x].get("cut_part") or {}).get("rank") == c["rank"]), (x, c["rank"])
assert {x: c["rank"] for c in t["cut_order"] for x in ID_RE.findall(c["items"]) if I[x]["cut_rank"] is not None} == \
    {i["id"]: i["cut_rank"] for i in p["items"] if i["cut_rank"] is not None}
assert sorted(refs["runs.item_ids"]) == sorted(ids) and len(refs["runs.item_ids"]) == len(ids)
for r_ in p["runs"]:
    for x in r_["item_ids"]:
        assert I[x]["run"] == r_["id"], x
assert p["draft_items"] == [i["id"] for i in p["items"] if i["status"] == "draft"]
assert {x["item"] for x in p["windows"]["items_by_option"]} >= {i["id"] for i in p["items"] if i["run"] == "R6"} | {"R7-03"}
for x in p["windows"]["items_by_option"]:
    m = YES.match(I[x["item"]]["conditional"] or "")
    if m:
        assert x["A"] == x["C"] == "yes, only with %s" % m.group(1), x["item"]
    else:
        assert "only with Q" not in x["A"] + x["C"], x["item"]
    assert "(optional" not in x["title"] or I[x["item"]]["optional"], x["item"]
    assert "windows" in I[x["item"]]["platform"], x["item"]
for i in p["items"]:
    if i["optional"] or YES.match(i["conditional"] or "") or i.get("needs_question_for"):
        assert i["id"] in t["optional_note"], i["id"]
    if not i["optional"] and i["conditional"]:
        assert i["id"] in t["totals_note"], i["id"]
for i in p["items"]:
    m = YES.match(i["conditional"] or "")
    if m:
        qtext = " ".join(Q[m.group(1)][k] for k in ("question", "why", "default"))
        assert i["id"] in qtext, (i["id"], m.group(1))
        assert not Q[m.group(1)].get("answer"), (i["id"], "tied to an answered question")
    elif i["conditional"]:
        assert not re.search(r"\bQ\d+\b", i["conditional"]), i["id"]


def walk(o):
    if isinstance(o, dict):
        for v in o.values():
            yield from walk(v)
    elif isinstance(o, list):
        for v in o:
            yield from walk(v)
    elif isinstance(o, str):
        yield o


def strings(obj, path=""):
    if isinstance(obj, str):
        yield path, obj
    elif isinstance(obj, list):
        for k, v in enumerate(obj):
            yield from strings(v, f"{path}[{k}]")
    elif isinstance(obj, dict):
        for k, v in obj.items():
            yield from strings(v, f"{path}.{k}")


live = {k: v for k, v in p.items() if k not in ("verification", "changes_after_review")}
LIVE_JSON = json.dumps(live, ensure_ascii=False)
assert not [s[:80] for s in walk(live) if re.search(r"\bQ[67]\b", s) or "totals.cut_order" in s]
for bad in ("fallback_fr4b", "R2-05's fallback", "or fr-4b after", "fr-4b instead of", "move to fr-4b",
            "only if Q3 is yes", "only if Q4 is yes", "Only if Q3 is yes", "Only if Q4 is yes", "only with Q3",
            "only with Q4", "unless Q3", "unless Q4"):
    assert bad not in LIVE_JSON, bad
# fr-4b is left only for route (i)'s 'swap-money' runs of R2-05 and R2-06 and the profile lists
FR4B_OK = {".items[R0-16].unsure", ".items[R2-06].method", ".runs[R2].setup", ".items[R2-05].method",
           ".totals.ledger_rule", ".items[R0-02].method", ".items[R7-03].method", ".items[R7-03].bar"}
fr4b_at = set()
for path, s in strings(live):
    mm_ = re.match(r"\.(items|runs)\[(\d+)\]\.(\w+)", path)
    if mm_:
        lst_ = p[mm_.group(1)]
        path = f".{mm_.group(1)}[{lst_[int(mm_.group(2))]['id']}].{mm_.group(3)}"
    if "fr-4b" in s:
        fr4b_at.add(path)
assert fr4b_at <= FR4B_OK, fr4b_at - FR4B_OK
assert "fr-4b" not in I["R2-05"]["method"].split("Verification 20 Dec")[1]
assert "fr-4b" not in R206_WHERE and "fr-4b" not in R207_ADD
# no schedule date after 21 Dec in the live plan; '21 Dec' only where the owner's answers and message are named
for path, s in strings(live):
    assert not re.search(r"\b(2[2-9]|3[01]) Dec\b", s), (path, s[:120])
    for m_ in re.finditer(r"\b21 Dec\b", s):
        ctx = s[max(0, m_.start() - 40):m_.end() + 5]
        assert re.search(r"(answered yes on |Yes \(|message of )21 Dec", ctx, re.I), (path, ctx)
# every item that needs 'Book swap shelf' runs on fr-4 only
NEEDS_BSS = ("R4-01", "R4-02", "R4-03", "R4-05", "R5c-07", "R5c-16", "R5c-18", "R5c-19", "R6-22")
for x in NEEDS_BSS:
    txt = I[x]["method"]
    assert ("fr-4 only" in txt or "only on fr-4" in txt or "on profile /home/frp/fr-4 only" in txt
            or "only on profile /home/frp/fr-4" in txt), x
for x in ("R4-03", "R4-05"):
    assert "if fr-4 cannot be used, this item is recorded as not tried" in I[x]["method"], x
for x in ("R5c-16", "R5c-19", "R5c-20"):  # check 15, J1; check 16, K1
    assert "if fr-4's app cannot be started, this item is recorded as not tried" in I[x]["method"], x
    assert "if fr-4 cannot be used" not in I[x]["method"], x
assert "recorded as not tried" in I["R5c-18"]["method"].split("Source steps")[0]
assert "profile /home/frp/fr-4 only. All four steps need 'Book swap shelf'" in I["R5c-07"]["method"]
assert "U-112 step 1" in I["R5c-07"]["method"] and "UPDATE-LOG.md:1486" in I["R5c-07"]["method"]
for x in ("R4-01 steps 1-8 and 10-12", "R4-02's Q2-yes route", "R4-03", "R5c-07;", "R5c-18's rebase conflict card",
          "R4-05", "R5c-21 row 41, row 42 items 1-7 and the 'Quit waiting for a skills read' row", "R6-22"):
    assert x in I["R2-05"]["method"], x
assert "R5c-18's rebase conflict card; R5c-21 row 41" in FB_LIST and "R5c-19" not in FB_LIST and "R5c-16" not in FB_LIST  # J1, K1
assert "R5c-07, R5c-16" in RUNS["R5c"]["setup"] and "U-114 steps 1-12 (on fr-4 only" in RUNS["R4"]["setup"]
m401 = I["R4-01"]["method"]
assert "project A" not in m401 and "steps 1-12 run in the Book swap shelf project" in m401
assert "Only step 9" in m401 and "runs on fr-4c" in m401
assert "steps 1-8 and 10-12 are recorded as not tried" in I["R4-01"]["bar"]
# H4: no R3b, R4 or R5c item names a 'project A' it cannot have on fr-4c (R6-22 names Book swap shelf as its A;
# R5c-15 quotes its source's 'Project A' for steps it does not walk)
for r_id in ("R3b", "R4", "R5c"):
    for x in RUNS[r_id]["item_ids"]:
        body_ = I[x]["method"] + " " + I[x]["bar"] + " " + I[x]["evidence"]
        if x == "R6-22":
            assert "project A = 'Book swap shelf'" in body_
            continue
        if x == "R5c-15":
            assert "the source's 'Project A' steps are not walked here" in body_ and "project A" not in body_
            continue
        assert not re.search(r"[Pp]roject A\b", body_), x
        assert "PR diff" not in body_, x
# G1/H5: totals.fallback_if_asked, R2-05's lists and every listed item's own text agree
assert t["fallback_if_asked"] is FB and list(FB) == ["trigger", "profile", "moves_only_with_owner_yes", "setup",
                                                     "runs_there", "runs_anyway", "not_tried", "if_yes", "if_no"]
assert FB["profile"] == FR4C and FB["moves_only_with_owner_yes"] is True
assert [ID_RE.findall(tr) for tr in FB["trigger"]] == [["R2-05"], ["R0-08"]]
assert "route (ii)" in FB["trigger"][0] and "route (i)" in FB["trigger"][1]
m205 = I["R2-05"]["method"]
assert ("recorded as not tried there, not passed: " + FB_LIST + " (the last one because") in m205
assert ("Still run there: " + FB_THERE + "; every other item") in m205
assert FB_THERE.startswith("R2-06's Variant B (" + ROUTE_206 + "); R4-01 step 9; ")
for want in ("no run moves to another profile on its own", "record a finding, pause, and ask the owner",
             "Only with his yes", "'Work together' is not used on fr-4c", "with the same id and name",
             "which R6-W15 checks on its own, on Windows",
             "a fault in joining would then show up as failures in checks that are about something else",
             "api-types.ts:2181-2218", "repository-use.ts:682-712", ":721-735", "create-project.ts:71-75", ":89-90",
             "repository-words.ts:304-311", "R6-W15 rules out", "/home/frp/fr-4c", "totals.fallback_if_asked",
             "then R2-05 and R2-06 run on the fresh profile /home/frp/fr-4b, in an app-made project 'swap-money'",
             "R2-06's Variant B then runs there last", "without his yes R2-06 is recorded as not tried",
             "R2-07, R5c-16, R5c-19 and R5c-20 still run on fr-4", "totals.fallback_if_asked.runs_anyway",
             "totals.fallback_if_asked.setup", "except R5c-16, R5c-19 and R5c-20 (they stay on fr-4, as above)",
             "R5c-11 and R5c-17 run in the local-folder project 'shelf-c'"):
    assert want.lower() in m205.lower(), want
assert "no check covers that set-up" not in m205
assert SETUP_STEPS in m205 and SETUP_STEPS in FB["setup"] and FB["setup"].startswith("Only with the owner's yes")
for want in ("R5c-11", "R5c-17", "'shelf-c'", "/home/frp/fr4-work/shelf-c", "marker.ts:14", "repository-use.ts:250-263",
             ":1064-1071", "task.ts:2738-2745", "no remote", "USD 0.10, paid from the runs' retry allowances", FR4C):
    assert want in FB["setup"], want
assert "no run moves to another profile on its own" in I["R0-08"]["method"] and "ask the owner" in I["R0-08"]["method"]
for e in FB["not_tried"] + FB["runs_there"] + FB["runs_anyway"] + FB["if_no"]["not_tried"]:
    assert {"item", "part", "plain"} <= set(e) <= {"item", "part", "plain", "only_with", "route"}, e
    assert "(in part)" not in e["plain"] and e["plain"], e
for e in FB["not_tried"]:
    it = I[e["item"]]
    body = it["method"] + " " + it["bar"]
    assert "not tried" in body and "fr-4c" in body, e
    if e["part"] == "all":
        assert "recorded as not tried" in body, e
    else:
        assert e["part"] in body, e
    assert ORDER.index(it["run"]) >= ORDER.index("R3b"), e
for e in FB["runs_there"]:
    it = I[e["item"]]
    assert e["part"] in it["method"] + " " + it["bar"], e
assert {e["item"] for e in FB["runs_there"]} - {"R2-06"} <= {e["item"] for e in FB["not_tried"]}
assert {e["item"] for e in FB["not_tried"] if e.get("only_with")} == {"R4-02", "R5c-18"}
assert [e["item"] for e in FB["runs_anyway"]] == ["R2-07", "R5c-16", "R5c-19", "R5c-20"]  # check 15, J1; check 16, K1
assert all(not I[x]["conditional"] and not I[x]["optional"] and I[x]["cost_usd"] == 0 for x in ANY_IDS)
m206, m207 = I["R2-06"]["method"], I["R2-07"]["method"]
for want in ("only with the owner's yes at the stop-and-ask, last on /home/frp/fr-4c", "'shelf-c'",
             "Without his yes it is recorded as not tried", "in 'swap-money', as written", "Variant B"):
    assert want in m206, want
for want in ("makes no model call", "whatever the owner answers", "hooks.ts:136-148", "server.ts:4302-4316",
             "views.ts:1700-1712", "server.ts:608-678", "CostsTab.tsx:135", "client.ts:1334-1340",
             "totals.fallback_if_asked.runs_anyway"):
    assert want in m207, want
assert I["R2-07"]["cost_basis"] == "reading only" and I["R2-07"]["cost_usd"] == 0 and I["R2-07"]["never_cut"]
s2 = RUNS["R2"]["stops"][2]
assert "totals.fallback_if_asked" in s2 and "R2-07, R5c-16, R5c-19 and R5c-20 run on fr-4" in s2 and "R2-06 (route (ii) only) runs on fr-4c, last there, only with " \
    "his yes" in s2
assert "totals.fallback_if_asked" in RUNS["R5c"]["setup"] and "'shelf-c'" in RUNS["R5c"]["setup"]
assert "stop and ask the owner" in t["risks"][0] and "fr-4b" not in t["risks"][0]
# the project named exactly 'Book swap shelf' never runs on fr-4c
HOLDS_ONLY = ("R3b-04", "R3b-05", "R3b-06", "R4-04")
later = ORDER[ORDER.index("R3b"):]
for i in p["items"]:
    if i["run"] not in later or "Book swap shelf" not in i["method"] + i["bar"]:
        continue
    if i["id"] in HOLDS_ONLY:
        assert ("already holds forerunner-sandbox" in i["method"] or "held by R1's 'Book swap shelf'" in i["method"]), i["id"]
        continue
    if i["id"] in SHELF_C:  # on fr-4c it runs in 'shelf-c', a copy with no GitHub link
        assert "'shelf-c'" in i["method"] and "totals.fallback_if_asked.setup" in i["method"] and i["id"] in FB["setup"]
        assert "On fr-4 it runs in the small local-folder project 'shelf-q'" in i["method"], i["id"]
        continue
    if i["run"] in ("R6", "R7"):
        continue  # the Windows run and the clean-up do not use fr-4c
    if i["id"] in ANY_IDS:  # check 15, J1: no model call, runs on fr-4 whatever the owner answers
        assert "runs on fr-4 whatever the owner answers" in i["method"] and i["id"] not in {e["item"] for e in FB["not_tried"]}
        continue
    assert i["id"] in {e["item"] for e in FB["not_tried"]}, i["id"]
assert "On that project, cancel an agent task that another task waits for, never the question task" in I["R5c-11"]["method"]
assert "If that project's plan has a question task" in I["R5c-17"]["method"]
assert "task.ts:572-581, :2738-2745" in I["R5c-11"]["method"] and "person-questions.ts:60-63" in I["R5c-17"]["method"]
# F1 (check 11), with G6's R4-01 wording
MERGE_NEW = ("The setting must stay 'You press Merge' until R4-05 ends (R4-02's Q2-yes route, R4-03 and R4-05 run with "
             "it); no later item needs automatic merging, so none switches it on, and R5c-07, R5c-18 and R6-22 find it "
             "unchanged.")
assert MERGE_NEW in m401 and m401.index("Before step 1, in Book swap shelf's project settings set") < \
    m401.index("On profile /home/frp/fr-4, steps 1-12 run")
assert "'You press Merge' before R4-01 step 1" in RUNS["R4"]["setup"]
m403 = I["R4-03"]["method"]
assert "still reads 'You press Merge'" in m403 and "set before R4-01 step 1" in m403
assert "is not read as a commit on main" in m403 and "nothing turns it off" not in json.dumps(p["items"])
for x in ("R4-02", "R4-05", "R5c-07", "R5c-18", "R6-22"):
    assert "'You press Merge'" in I[x]["method"] and ("set before R4-01" in I[x]["method"] or "since R4-01" in I[x]["method"]), x
assert "Never a pull request of the sandbox lab" in I["R5c-07"]["method"]
m703 = I["R7-03"]["method"]
assert "Leave the sandbox lab's task pull requests (R4-01, R4-02's Q2-yes route, R4-03, R4-05)" in m703
assert "its one status issue (R6-20)" in m703 and "the sandbox lab's pull requests open and unmerged" in I["R7-03"]["bar"]
assert TOKEN_B in m703 and TOKEN_OAUTH in m703 and "R6-22's merged tasks" in m703
assert "set back to 'You press Merge' before R4-01 step 1" in I["R1-15"]["method"]
assert "sandbox lab's task pull requests" in Q["Q2"]["question"] and "R6-20 makes one status issue" in Q["Q2"]["question"]
assert "step 4 leaves one open" in Q["Q2"]["question"] and "with Q3 yes" not in Q["Q2"]["question"]
assert PQ["Q2"]["default"].endswith("Nothing a fault writes there is undone without your yes.")
for x in ORDER[ORDER.index("R4"):]:
    for iid in RUNS[x]["item_ids"]:
        if iid == "R4-01":
            continue
        assert "Merge automatically after review' on" not in I[iid]["method"] or "had turned" in I[iid]["method"], iid
# F3 (check 11) with G6's count: R5c-22
n = I["R5c-22"]
assert "once the first task the card gave notes-style has started, press 'Stop after this task'" in n["method"]
assert "every task that started before it (the coder task" in n["method"] and "is let finish" in n["method"]
assert "whichever task runs first" in n["bar"] and "every task that started before it ran to its end" in n["bar"]
assert n["cost_basis"].startswith("USD 0.15 (0.1-0.3): six to eight short paid runs") and \
    "one coder run (step 5)" in n["cost_basis"]
CB = {"one": (1, 1), "two": (2, 2), "one or two": (1, 2), "one to three": (1, 3)}
listed = re.findall(r"\b(one to three|one or two|one|two) (?:coder runs?|plans?|task runs?|added writer task)\b",
                    n["cost_basis"])
assert (sum(CB[w][0] for w in listed), sum(CB[w][1] for w in listed)) == (6, 8), listed
mm = re.search(r"7 x ([\d.]+) = ([\d.]+); 6 x ([\d.]+) = ([\d.]+) to 8 x ([\d.]+) = ([\d.]+)\)", n["cost_basis"])
assert mm, "R5c-22's cost arithmetic"
avg, mid, lo, lo_t, hi, hi_t = (Decimal(x) for x in mm.groups())
assert half_up(7 * avg) == float(mid) == n["cost_usd"]
assert half_up(6 * lo) == float(lo_t) and half_up(8 * hi) == float(hi_t)
assert "%g-%g" % (float(lo_t), float(hi_t)) == n["cost_range"] == "0.1-0.3"
assert I["R5c-07"]["cost_basis"].startswith("USD 0.2 (0.1-0.3)") and "fr-4b" not in I["R5c-07"]["cost_basis"]
# check 10/11 E4-E12 still hold (with H6's Windows stop wording)
assert RUNS["R6"]["stops"][1].count("USD 10") == 3 and "never dropped silently" in RUNS["R6"]["stops"][1]
assert "(R6-W05, R6-W14, R6-W21) or that you said yes to (R6-W17)" in RUNS["R6"]["stops"][1]
assert "R6-22" not in RUNS["R6"]["stops"][1] and "I pause and ask you" in RUNS["R6"]["stops"][1]
assert "drop R6-22 first" not in json.dumps(p["runs"])
assert "cut order rank 7" in Q["Q4"]["why"] and "R6-W17" in Q["Q4"]["why"] and "as if you say yes" not in Q["Q4"]["why"]
assert "cut order rank 7" in Q["Q3"]["why"] and "R6-22" in Q["Q3"]["why"]
assert "Last on Windows" not in I["R6-W14"]["method"] and "do this last" not in I["R6-W14"]["unsure"]
assert RUNS["R6"]["item_ids"].index("R6-W14") == 19  # only R6-W16b moved before it (check 17, L1)
assert I["R7-03"]["platform"] == "linux, windows" and \
    (WIN["R7-03"]["A"], WIN["R7-03"]["C"], WIN["R7-03"]["B"]) == ("yes", "yes", "excluded (hard rules)")
assert "exactly" not in p["coverage"]["category_legend"]["cuttable only (first cut at rank N)"]
assert "pretend" not in RUNS["R0"]["plain"] and "the free stand-in model" in RUNS["R0"]["plain"]
assert "bench" not in RUNS["R5a"]["name"] + RUNS["R5b"]["name"]
IF_NO = ("If no: the second case still runs, and I record whether the reviewer takes the skill as guidance only; it is "
         "not judged pass or fail.")
assert Q["Q11"]["default"].endswith(IF_NO)
assert RUNS["R0"]["name"] == "Readiness (about one cent of model money)"
assert RUNS["R5c"]["hours"] == 7.0 and RUNS["R6"]["hours"] == 6
assert "ledger" not in p["overview"]["money"] and "bench" not in p["overview"]["money"]
assert list(p["verification"].keys())[-3:] == ["v4_fix16", "v4_fix17", "v4_fix18"]
assert "Anthropic key" not in LIVE_JSON and "own safe" not in LIVE_JSON and "Claude key" not in LIVE_JSON
# G2 (check 12) with H7's wording
ROW_PR, ROW_MERGE = row("Each task opens a pull request"), row("Merge by hand in order, in chains, or automatically after review")
assert ROWS.index(ROW_MERGE) == ROWS.index(ROW_PR) + 1
assert (ROW_PR["status"], ROW_MERGE["status"], ROW_PR["items"], ROW_PR["platforms"]) == \
    ("tested", "tested", ["R1-15", "R6-W15"], "Linux and Windows")
assert "Every accepted task of 'Book swap shelf' that changed files, on Linux, and of the test project on your PC" in ROW_PR["how"]
# G3 (check 12)
assert I["R6-22"]["run"] == "R5c" and I["R6-22"]["platform"] == "linux" and RUNS["R5c"]["item_ids"][-2:] == ["R5c-23", "R6-22"]
assert "R6-22" not in RUNS["R6"]["item_ids"] and "R6-22" not in [x["item"] for x in p["windows"]["items_by_option"]]
for cite in ("lib.rs:155", "linux.rs:36-37", "dirs.rs:3-4", "instance-lock.ts:11-19", "server.ts:4799",
             "two-people.cjs:1-9", "/home/frp/fr-4p", TOKEN_B, "never prints them", "project A = 'Book swap shelf'"):
    assert cite in I["R6-22"]["method"], cite
assert [i["id"] for i in p["items"]].index("R6-22") == [i["id"] for i in p["items"]].index("R5c-23") + 1
assert "two people working together" not in RUNS["R6"]["plain"] + pr["plain"]["R6"]
assert "two people working together" in RUNS["R5c"]["plain"] and "two people working together" in pr["plain"]["R5c"]
assert Q["Q3"]["answer"] == KEEP["Q3.answer"] and Q["Q3"]["question"].startswith("Answered yes on 21 Dec: ")
assert PQ["Q3"]["answer"] == KEEP["owner Q3.answer"] and TOKEN_B in PQ["Q3"]["answer"] and "never in chat" in PQ["Q3"]["answer"]
# G4 (check 12)
n23 = I["R5c-23"]
assert (n23["run"], n23["platform"], n23["status"], n23["cost_usd"], n23["conditional"], n23["optional"],
        n23["never_cut"], n23["cut_rank"]) == ("R5c", "linux", "draft", 0, "", False, False, None)
for want in ("/home/frp/fr-4s", "/home/frp/fr-4s2", TOKEN_OAUTH, "never prints it", "claude-code.ts:412-418",
             "names only", "plan usage", "no API spend"):
    assert want in n23["method"] + n23["bar"], want
assert n23["bar"] == KEEP["R5c-23.bar"]  # H7: the plan bar is unchanged
assert "not API money" in n23["cost_basis"] and "About 0.5 h" in n23["cost_basis"]
assert [x for x in ids if I[x]["cost_usd"] == 0 and "Claude plan" in I[x]["cost_basis"]] == ["R5c-23"]
assert I["R6-W17"]["run"] == "R6" and I["R6-W17"]["cut_rank"] == 7
assert Q["Q4"]["answer"] == KEEP["Q4.answer"] and PQ["Q4"]["answer"] == PQ4_ANSWER_NEW  # check 18, M10f
assert row("Pay through your Claude subscription")["items"] == ["R5c-23", "R6-W17"]
assert row("Pay through your Claude subscription")["status"] == "tested (draft method)"
# G5 (check 12) with H3's day 4 and H7's Windows clause
assert I["R0-06"]["method"].startswith("Step 0 (the gate)") and R006_ADD in I["R0-06"]["method"]
assert TOKEN_B in I["R0-06"]["method"] and TOKEN_OAUTH in I["R0-06"]["method"] and "never printed" in I["R0-06"]["method"]
assert RUNS["R0"]["stops"][0].startswith("A token is missing or the owner has not said go")
assert t["calendar"].startswith("Before the tokens (no paid call)") and "paid day 3" in t["calendar"]
assert "paid day 4: the rest of R5c" in t["calendar"] and "Allowance rule:" in t["calendar"]
assert "8-10 days after the paid runs start" in t["calendar"]
assert "8-10 days after the paid runs start" in Q["Q10"]["question"] and "23 Dec" not in json.dumps(Q["Q10"])
assert "8–10 days after the paid runs start" in PQ["Q10"]["question"] and "23 Dec" not in json.dumps(PQ["Q10"])
for q_ in (Q["Q10"]["question"], PQ["Q10"]["question"]):
    assert "or after the Windows run if that comes later, or later if more fixes are needed?" in q_
assert "%.2f hours" % HOURS_NEW in PQ["Q10"]["question"] and "%.2f hours" % HOURS_RUNS_NEW in PQ["Q10"]["question"]
assert "%.2f hours" % HOURS_NEW in Q["Q10"]["question"] and "%.2f h of runs" % HOURS_RUNS_NEW in Q["Q10"]["question"]
assert "'If money or time runs short'" in PQ["Q10"]["default"]
assert "%.2f hours of runs" % HOURS_RUNS_NEW in t["hours_note"] and "about %.2f hours" % HOURS_NEW in t["hours_note"]
assert "R6 keeps 6 h" in t["hours_note"] and "R5c holds 7 h" in t["hours_note"]
assert "day 4, the rest of the targeted checks" in pr["calendar"] and "8–10 days after the paid runs start" in pr["calendar"]
# G6 (check 12) with H2's R7-05 line
assert "spending record" in L["R7-05"]["pass"] and "Claude plan usage shown apart" in L["R7-05"]["pass"]
assert "to the centime" in L["R6-W15"]["pass"]
assert "'ops-deploy: Builds, packages and deploys...'" in L["R5c-04"]["how"]
assert "'reviewer: Reads a change...'" in L["R1-14"]["how"] and "'reviewer: Reads a change...'" in L["R1-12"]["how"]
assert "merging still follows 'Who merges accepted work'" in L["R5c-06"]["pass"] + I["R5c-06"]["bar"]
assert "the test token" in L["R6-W02"]["how"] and "test GitHub token" not in L["R6-W02"]["how"]
# H2
lr = t["ledger_rule"]
for want in ("The step total counts money only", "kind is not 'subscription'", "'Claude plan usage (estimate, not money)'",
             "ledger.ts:5-7, :61", "0001-initial.ts:23", "ports.ts:138", "(money rows only)",
             "R5c-23's USD 0, R6-W17's USD 0.10 and the Windows run's USD 10 stop are checked against the money rows"):
    assert want in lr, want
assert "money rows (kinds other than 'subscription')" in I["R7-05"]["bar"] and "reported apart" in I["R7-05"]["bar"]
assert "'Claude plan usage (estimate, not money)'" in I["R7-05"]["method"]
# H3
assert t["hours_runs"] == 44.75 and t["hours"] == 59.25 and t["hours_fixes"] == 14.5
assert "About 1.5 h" in I["R6-22"]["cost_basis"]
# H6: nothing tied to questions 3 or 4 is 'only with your yes'
for x in ("R6-22", "R6-W17"):
    assert I[x]["conditional"] == "" and not I[x]["optional"] and not I[x]["never_cut"] and I[x]["cut_rank"] == 7, x
    assert not L[x]["how"].startswith("Only") and "question 3" not in L[x]["how"] and "question 4" not in L[x]["how"], x
for r_ in ROWS:
    if set(r_["items"]) & {"R6-22", "R6-W17"}:
        assert r_["status"] != "only with your yes" and r_.get("question") not in ("Q3", "Q4"), r_["feature"]
assert not [r_ for r_ in ROWS if r_.get("question") in ("Q3", "Q4")]
assert rwt["status"] == CUT and "question" not in rwt and rwt["how"].startswith("With your second GitHub account")
assert "Two people working together" not in cov["notes"][1] and "Claude subscription" not in cov["notes"][1]
assert {"R6-W16b", "R6-W17", "R6-22"} == set(ID_RE.findall(t["cut_order"][6]["items"]))
assert "R6-W15 for R6-22" in t["cut_order"][6]["what"]
assert "rank 7 of the cut order" in I["R6-22"]["method"] and "rank 7 of the cut order" in I["R6-W17"]["method"]
assert "answered yes on 21 Dec" in I["R6-22"]["method"] and "answered yes on 21 Dec" in I["R6-W17"]["method"]
assert "Settings -> Accounts and keys" in I["R6-W17"]["method"]
assert (WIN["R6-W17"]["A"], WIN["R6-W17"]["C"]) == ("yes", "yes") and "only if Q4" not in WIN["R6-W17"]["title"]
assert "your Claude subscription (you said yes)" in RUNS["R6"]["plain"] and "your Claude subscription (you said yes)" in \
    pr["plain"]["R6"]
assert "Only with your yes: long paths and file names Windows cannot hold" in pr["plain"]["R6"]
assert "as if you say yes" not in PQ["Q3"]["why"] + PQ["Q4"]["why"] and "USD 1.20" in PQ["Q3"]["why"]
assert "USD 0.10, counted in the plan's total;" in PQ["Q4"]["why"]
assert "step 7 under 'If money or time runs short'" in PQ["Q3"]["why"] and "step 7 under 'If money or time runs short'" \
    in PQ["Q4"]["why"]
assert "R6-22" in cp7["items"] and "two people working together" in cp7["what"]
# H7
assert "if it costs nothing, try once with a wrong token" in L["R5c-23"]["how"]
assert "a wrong token (if tried) gets a plain sentence" in L["R5c-23"]["pass"]
assert "you delete the two settings you added for step 4 and may revoke those two tokens" in L["R7-03"]["how"]
cl_ = p["windows"]["options"][0]["owner_clicks"]
assert len(cl_) == 12 and [int(c.split(".")[0]) for c in cl_] == list(range(1, 13)) and cl_[10] == NEW_CLICK
assert "never in chat" in cl_[10] and "Settings -> Accounts and keys" in cl_[10]

# ---------- check 14: I1-I7 ----------
# I1: 'shelf-q' on fr-4, 'shelf-c' on fr-4c; the money follows
for x, para in (("R5c-11", R511_NEW_PARA), ("R5c-17", R517_NEW_PARA)):
    m_ = I[x]["method"]
    assert para in m_ and "On fr-4 it runs in the small local-folder project 'shelf-q'" in m_, x
    assert "'shelf-c'" in m_ and "totals.fallback_if_asked.setup" in m_, x
    if x == "R5c-11":
        assert "'shelf-q' is not made" in m_ and WAIT_NEW not in m_
    assert "task-actions.ts:156-161" in m_ and "person-questions.ts:60-63" in m_, x
    assert "On fr-4 it runs in 'Book swap shelf'" not in m_, x
m511, m517 = I["R5c-11"]["method"], I["R5c-17"]["method"]
for want in ("/home/frp/fr4-work/shelf-q", "leaving out .git and the install marker .forerunner/project.json",
             "one commit and no remote", "named 'shelf-q'", "which keeps one open question", "the plan approved",
             "never the question task", "task.ts:2738-2745", "opens no pull request on forerunner-sandbox",
             "about USD 0.10, is counted in this item's cost", "task-actions.ts:124-131"):
    assert want in m511, want
for want in ("task-actions.ts:117, :150-151", "(:162-163)", "task.ts:785", "'shelf-q' that R5c-11 makes at its start"):
    assert want in m517, want
assert m511.index("'shelf-q'") < m511.index("Source steps") and m517.index("'shelf-q'") < m517.index("Source steps")
assert RUNS["R5c"]["item_ids"].index("R5c-11") < RUNS["R5c"]["item_ids"].index("R5c-17")
assert (I["R5c-11"]["cost_usd"], I["R5c-11"]["cost_range"], L["R5c-11"]["cost_usd"]) == (0.25, "0.15-0.4", 0.25)
assert "'shelf-q'" in I["R5c-11"]["cost_basis"] and "about USD 0.10" in I["R5c-11"]["cost_basis"]
lo_, hi_ = (float(v) for v in I["R5c-11"]["cost_range"].split("-"))
assert lo_ <= I["R5c-11"]["cost_usd"] <= hi_
assert (RUNS["R5c"]["usd"], RUNS["R5c"]["stop_at_usd"], RUNS["R5c"]["usd_range"]) == (6.2, 9.3, "4.3-9.2")  # K1
s5c = RUNS["R5c"]["setup"]
assert "'shelf-q'" in s5c and "made at the start of R5c-11" in s5c and "no pull request on forerunner-sandbox" in s5c
assert "on fr-4c they run in 'shelf-c'" in s5c and "counted in R5c-11's cost" in s5c
assert "in a new small project" in L["R5c-11"]["how"] and "small project made for the blocking check" in L["R5c-17"]["how"]
assert "press Start once" in L["R5c-17"]["how"]  # check 15, J12
assert row("Reopen a cancelled question task and answer it")["status"] == "tested (draft method)"
assert I["R5c-11"]["bar"] == KEEP["R5c-11.bar"] and I["R5c-17"]["bar"] == KEEP["R5c-17.bar"]
assert L["R5c-11"]["pass"] == KEEP["pass R5c-11"] and L["R5c-17"]["pass"] == KEEP["pass R5c-17"]
assert "'shelf-q'" not in FB["setup"] and "shelf-q" not in json.dumps(Q)
# I2: R2-06 by route
assert FB["runs_there"][0] == {"item": "R2-06", "part": "Variant B", "route": ROUTE_206,
                               "plain": "lowering the monthly cap while a task runs, last on the fresh profile"}
assert ("R2-06's Variant B (" + ROUTE_206 + "); R4-01 step 9; ") in m205
for want in ("and, on route (ii) only, R2-06's Variant B then runs there last",
             "on route (i) R2-06 runs on the route (i) profile in swap-money, as written", R205_NO):
    assert want in m205, want
assert "route (ii) only" in s2 and "on route (i) R2-06 runs on the route (i) profile in swap-money, as written" in s2
assert m207.startswith("On fr-4, right after R2-05 whatever the stop-and-ask answer (and after R2-06 when R2-06 runs on "
                       "route (i)")
assert "After R2-06:" not in m207
assert FB["setup"].startswith(FB_SETUP_PREFIX) and "R2-06's Variant B" in FB["setup"].split(": ", 1)[0]
assert RAISE_BACK in I["R2-06"]["method"] and ROUTE_I_206 in I["R2-06"]["method"]  # check 16, K6
# I3: the in-app spend
r0_ = t["risks"][0]
for want in ("about USD 34, high about USD 49", "R6-22's person B (about USD 0.60, high USD 1.00) falls on /home/frp/fr-4p",
             "R5c-23 (USD 0 of API money) on /home/frp/fr-4s and /home/frp/fr-4s2",
             "R2-05 and R2-06 (about USD 1.40, high USD 2.10) on route (i)'s own fresh profile",
             "about USD 32 on route (i) or USD 33 on route (ii) (about CHF 26-27", "high about USD 46 or USD 48 (about "
             "CHF 37-38, near the CHF 40 cap), which R0-08's raise to CHF 50 covers"):
    assert want in r0_, want
assert "USD 46-47" not in r0_ and "about USD 32 (high" not in r0_
m008_ = I["R0-08"]["method"]
for want in ("plan about USD 34 in all, high about USD 49", "about USD 32-33 (about CHF 26-27), below CHF 32",
             "high about USD 46-48 (about CHF 37-38), near the CHF 40 cap, which the raise to CHF 50 below covers",
             "fr-4's share of the runs' high range is about USD 46-48", "totals.fallback_if_asked.if_no"):
    assert want in m008_, want
assert "about USD 47" not in m008_ and "planned about USD 32" not in m008_ and "fr-4b" not in m008_
# I4: if_no
NO = FB["if_no"]
assert list(NO) == ["rule", "computed_from", "waits", "runs_anyway", "not_tried", "plain"]
assert sorted(NO["waits"] + NO["runs_anyway"]) == sorted(x for x in SCOPE if x != "R2-06")
assert not set(NO["waits"]) & set(NO["runs_anyway"])
assert [e["item"] for e in NO["not_tried"]] == ["R2-06"] and NO["not_tried"][0]["route"] == ROUTE_206
for x in NO["waits"]:
    assert I[x]["run"] in ("R3b", "R4", "R5c") and x != "R5c-23" and model_call(x), x
for x in NO["runs_anyway"]:
    assert (I[x]["run"] in ("R5a", "R5b", "R6", "R7") or x == "R5c-23" or not model_call(x)), x
assert NO["plain"] == IF_NO_PLAIN and not ID_RE.search(NO["plain"]) and "fr-4" not in NO["plain"]
assert (NO["waits"], NO["runs_anyway"]) == no_lists() and "R5c-16" in NO["runs_anyway"]  # check 16, K1
assert "R5c-23" in NO["rule"] and "R2-07" in NO["rule"] and "tried again after each fix" in NO["rule"]
assert "totals.fallback_if_asked.if_no" in m205 and "totals.fallback_if_asked.if_no" in s2
# I5: the owner's R0-08 line
assert L["R0-08"]["how"].endswith("the cap is raised to CHF 50 within the money you named.") and \
    words(L["R0-08"]["how"]) <= 35 and L["R0-08"]["pass"] == KEEP["pass R0-08"]
assert "when the runs need it" in page_src and "raised back on this computer" not in page_src
# I6
assert "not from the reserve, whose earmarks already total USD 15" in FB["setup"] and MONEY_NEW in m205
assert "from the reserve." not in FB["setup"] and t["reserve_note"] == KEEP["reserve_note"]
assert "undo set-up and approved PC changes" in L["R7-03"]["how"] and words(L["R7-03"]["how"]) <= 35
assert I["R6-W17"]["unsure"].startswith("Whether the token pasted on the PC is accepted there.")
assert I["R6-22"]["unsure"].startswith(R622_UNSURE_NEW)  # check 16, K4
assert "Without the second account" not in I["R6-22"]["unsure"]
assert "Every accepted task of 'Book swap shelf' that changed files, on Linux, and of the test project on your PC" in ROW_PR["how"]
# I7
assert rwt["status"] == CUT and "question" not in rwt

# ---------- owner files ----------
SH = "a test copy of the app with sample history"
GH = "a test copy of the app with a stand-in for GitHub"
ids_lines = [ln["id"] for k in (0, 1, 2) for ln in own[k]]
assert len(ids_lines) == len(set(ids_lines)) == 134 and set(ids_lines) == ids
KEYS = {"id", "title", "how", "pass", "cost_usd", "status", "must_run", "optional", "platform"}
for x, ln in L.items():
    it = I[x]
    assert set(ln) == KEYS, x
    assert (ln["cost_usd"], ln["status"], ln["must_run"], ln["optional"]) == (it["cost_usd"], it["status"],
                                                                              it["never_cut"], it["optional"]), x
    assert ln["platform"].replace(" ", "") == it["platform"].replace(" ", ""), x
    assert it["status"] in ("firm", "draft"), x
    assert words(ln["title"]) <= 12, (x, ln["title"])
    assert words(ln["how"]) <= 35 and words(ln["pass"]) <= 35, (x, words(ln["how"]), words(ln["pass"]))
    if YES.match(it["conditional"] or ""):
        assert re.match(r"(On [^,]*, )?(last, )?[Oo]nly (if|with)", ln["how"]) or "only if you" in ln["how"], x
        assert not ln["how"].startswith("Optional"), x
    if it["optional"]:
        assert ln["how"].startswith("Optional"), x
for x in RUNS["R5a"]["item_ids"]:
    assert SH in L[x]["how"].lower(), x
for x in RUNS["R5b"]["item_ids"]:
    assert GH.lower() in L[x]["how"].lower(), x
for r_ in ROWS:
    assert r_["status"] in STATUSES
    assert all(x in I for x in r_["items"]), r_["feature"]
    if r_["status"] == "not tested in step 4":
        assert not r_["items"] and not r_["how"] and r_["why_not"], r_["feature"]
    else:
        assert r_["items"] and r_["how"] and not r_["why_not"], r_["feature"]
    assert words(r_["how"]) <= 30 and words(r_["why_not"]) <= 30, (r_["feature"], words(r_["how"]))
    if r_["status"] == "only with your yes":
        assert r_["question"] in PQ and r_["how"].startswith("Only"), r_["feature"]
        assert not PQ[r_["question"]].get("answer"), (r_["feature"], "tied to an answered question")
    else:
        assert not r_["how"].startswith("Only if") and not r_["how"].startswith("Only with"), r_["feature"]
    if r_["status"] != "optional, only if money allows":
        assert "if money allows" not in r_["how"].lower(), r_["feature"]
assert "R6-W16b" in row("The monthly cap stops work midway and goes on after you raise it (must see)")["items"]
assert I["R6-W16b"]["cut_rank"] == 7 and not I["R6-W16b"]["optional"]
linked = {x for r_ in ROWS for x in r_["items"]}
assert ids == linked | set(re.findall(r"R\d[a-c]?-W?\d+", cov["notes"][2]))
assert "covers the cut part" in cov["status_rule"][CUT] and "exactly" not in cov["status_rule"][CUT]
assert "covers an item's cut part" in cov["status_rule_order"]
for q in pq:
    assert set(q) <= {"id", "topic", "question", "list", "why", "default", "answer"}, q["id"]
    assert not q["default"].lower().startswith("if you don't answer"), q["id"]
assert [q["id"] for q in pq if q.get("answer")] == ["Q3", "Q4"]
assert [q["id"] for q in p["questions"] if q.get("answer")] == ["Q3", "Q4"]
assert PQ["Q11"]["list"] == ["If yes: I record whether the reviewer sends the work back; it is not judged pass or "
                             "fail, and the app is not changed in step 4.", IF_NO]
assert PQ["Q2"]["default"] == KEEP["owner Q2.default"]
assert sorted(pr["names"]) == sorted(RUNS) and pr["number"] == {r_["id"]: r_["order"] for r_ in p["runs"]}


def fits_two_lines(s, limit=28):  # gen_page.py's wrap_name
    if len(s) <= limit:
        return True
    w_ = s.split()
    return any(len(" ".join(w_[:k])) <= limit and len(" ".join(w_[k:])) <= limit for k in range(1, len(w_)))


for rid, name in pr["names"].items():
    assert fits_two_lines(name), (rid, name)
assert pr["names"]["R0"] == "Readiness (about one cent of model money)"
assert "the free stand-in model" in pr["plain"]["R0"] and "pretend" not in pr["plain"]["R0"]
assert [c["rank"] for c in cut_plain] == list(range(1, 10))
assert {x: c["rank"] for c in cut_plain for x in c["items"]} == {i["id"]: i["cut_rank"] for i in p["items"]
                                                                 if i["cut_rank"] is not None}
assert [(f["id"], f["title"], f["before"], f["hours"]) for f in pf] == KEEP["plain-fixes fixed"]  # check 18: only the whys change (M8)
assert "and the targeted checks" in PF["R0-15"]["before"]
assert "the two test copies of the app" in pr["calendar"] and "the re-checks and" not in pr["calendar"]
assert "the calibration inside the app" in PF["R0-15"]["before"] and "the calibration inside the app" in pr["calendar"]
assert "Windows Credential Manager" in pr["plain"]["R6"]
assert "deployment specialist" not in L["R5c-04"]["how"]

OWN_ID_RE = re.compile(r"\bR\d|\bU-\d|\bS4-|\bQ\d|\bW-\d|\bX-\d|\bCAL-|\bL-\d|\bNR-\d")
SKIP_KEYS = re.compile(r"\.(id|items|part_of|question)(\[\d+\])?$")
SKIP_COV = ("cov.plan", "cov.plan_version", "cov.commit", "cov.sources", "cov.status_rule", "cov.fields",
            "cov.notes[2]", "cov.notes[3]")
owner_text = []
for root, obj in (("cov", cov), ("items", own), ("pq", pq), ("pr", pr), ("cut", cut_plain), ("pf", pf)):
    for path, s in strings(obj, root):
        if path.startswith(SKIP_COV) or (SKIP_KEYS.search(path) and not path.startswith("pq")):
            continue
        if re.search(r"\.id$", path):
            continue
        owner_text.append((path, s))
BANNED_CI = ["test harness", "harness", "pretend GitHub", "GitHub stand-in", "stand-in GitHub", "doctor", "subst",
             "nest a git", "git filter", "inner git", "an own commit", "Steps 1-12 as written", "Skills for this run",
             "dark mode and keyboard shortcuts", "pretend model", "test home", "test bench", "sample-history test copy",
             "folder tricks", "two skills of its own", "new runs list no skill", "(no model money)",
             # check 11 (F4)
             "ledger", "Anthropic key", "Claude key", "own safe", "planner calibration", "the re-checks and",
             "ops and deploy", "operations", "writer and marketing", "science evaluator",
             # check 12 (G1, G6)
             "spending log", "fr-4b", "fr-4c", "(in part)", "forerunner-sandbox token", "test GitHub token",
             # check 13 (H4: the fallback project's name is for the plan only)
             "shelf-c",
             # check 14 (I1: the small project's name is for the plan only)
             "shelf-q",
             # check 15 (J9: the API field is for the plan only)
             "permissions.push",
             # check 16 (K9: the old 80% words)
             "start nothing new", "words change"]
BANNED_CS = ["If money allows,", "Optional, only if", "On your PC, last,"]
app_label = 0
spec = 0
for path, s in owner_text:
    assert not OWN_ID_RE.search(s), (path, s[:120])
    for bad in BANNED_CI:
        assert bad.lower() not in s.lower(), (bad, path)
    for bad in BANNED_CS:
        assert bad not in s, (bad, path)
    assert not re.search(r"(?<!Windows )Credential Manager", s), (path, s[:120])
    assert not re.search(r"\bto the cent\b", s), (path, s[:120])
    assert not re.search(r"\b(2[1-9]|3[01]) Dec\b", s), (path, s[:120])
    app_label += s.count("'Monthly critic calibration'")
    spec += s.count("deployment specialist")
    assert "critic" not in s.lower().replace("'monthly critic calibration'", ""), (path, s[:120])
assert app_label == 1 and spec == 1
for where, text, limit in written:
    assert not OWN_ID_RE.search(text), (where, text)
    if limit:
        assert words(text) <= limit, (where, words(text), text)
# the page generator: the fallback block reads the new keys; no fr-4b
assert "fallback_fr4b" not in page_src and "fallback_if_asked" in page_src and '" (in part)" if' not in page_src
assert "fb_names" not in page_src and page_src.count("fb_run_line") == 2 and page_src.count("fb_nc_line") == 2
assert 'class="gate"' in page_src and "Your answer:" in page_src
assert '"setup", "runs_there", "runs_anyway", "not_tried"' in page_src and "FB_ANYWAY" in page_src
assert page_src.index("FB_ANYWAY = ") < page_src.index("fb_run_line = fb_line") < page_src.index("fb_nc_line = fb_line")
assert "FB_ROUTE" in page_src and "FB_NO" in page_src and "fb_held" in page_src


# ---------- check 15: J1-J14, adapted to this round ----------
# KEEP: what this round does not change
NOW_KEEP = keep_now()
for k_, v_ in NOW_KEEP.items():
    assert KEEP[k_] == v_, ("changed though kept", k_)
assert NOW_KEEP == KEEP
for name_, before_ in UNCHANGED_OWNER.items():
    assert json.dumps({"plain-questions.json": pq, "plain-runs.json": pr, "plain-cut-order.json": cut_plain}[name_],
                      ensure_ascii=False) == before_, name_
assert set(UNCHANGED_OWNER) == {"plain-cut-order.json"}  # check 18: plain-questions and plain-runs change (M4, M6, M10)
# J1 (with K1: R5c-16 joins the checks that run on fr-4 either way)
assert ANY_IDS == ["R2-07", "R5c-16", "R5c-19", "R5c-20"] and FB["runs_anyway"][1:] == [
    R516_ANY,
    {"item": "R5c-19", "part": "all", "plain": "the check that importing from GitHub works with the test token"},
    {"item": "R5c-20", "part": "all", "plain": "the check of an added extension's Inbox card"}]
assert [e["item"] for e in FB["not_tried"]] == ["R4-01", "R4-02", "R4-03", "R4-05", "R5c-07", "R5c-18", "R5c-21", "R6-22"]
assert I["R5c-19"]["method"].startswith(R519_NEW) and I["R5c-20"]["method"].startswith(R520_NEW)
assert "No model call." in I["R5c-19"]["method"] and "profile /home/frp/fr-4 only" in I["R5c-19"]["method"]
assert "fr-4c only with the owner's yes" not in I["R5c-20"]["method"]
assert ("Whatever he answers, R2-07, R5c-16, R5c-19 and R5c-20 still run on fr-4: they make no model call" in m205
        and S2_ANY_NEW in RUNS["R2"]["stops"][2] and "R5c-16, R5c-19 and R5c-20 make no model call and run on fr-4 "
        "whatever the owner answers" in RUNS["R5c"]["setup"])
for x in ANY_IDS:
    assert '"%s"' % ttl(x) in NO["plain"].split("Either way, these run:")[1], x
assert '"%s"' % ttl("R5c-21") in NO["plain"].split("Either way")[0] and "the checks that use no model" not in NO["plain"]
assert NO["plain"].startswith("If you say no,") and NO["plain"].endswith("and the final judging and records.")
for x in NO["waits"]:
    assert '"%s"' % ttl(x) not in NO["plain"].split("Either way")[1], x
# J2, J3 (with K5): the page generator
assert "would leave these checks, if not yet run, " in page_src and "would leave those of these not yet run as not " not in page_src \
    and "would leave these not tried" not in page_src  # check 17, L3
assert "fb_nc_yes" in page_src and ", if not yet run, waiting for the test profile's raise, apart from its Settings step\"" in page_src \
    and "+ fb_nc_qtxt + \".\")" in page_src  # check 18, M10c
assert ", with only its Settings step if it has not yet run." not in page_src  # check 17, L3
assert ", with only its Settings step.\"" not in page_src and "fb_no == FB_NO[\"plain\"]" in page_src
assert "Going on with the spare test profile would leave {NUMW" in page_src  # check 18, M10f
assert "Going on with a fresh test profile leaves {NUMW" not in page_src
assert "still \"\n            f\"run{" not in page_src and "either way.\")\n# check 14" not in page_src
nc_shown_ = [e["item"] for e in FB["not_tried"] if not e.get("only_with") and e["item"] in t["never_cut_ids"]]
assert nc_shown_ == ["R4-01"] and [e["plain"] for e in FB["runs_there"] if e["item"] == "R4-01"] == \
    ["a Settings check that the sandbox reads Ready"]
# J4
assert L["R7-03"]["how"] == ("Quit all, delete test profiles and keys, undo set-up and approved PC changes, scan for secrets, "
                             "reinstall your build; you delete the two settings you added for step 4 and may revoke those "
                             "two tokens.") and words(L["R7-03"]["how"]) == 35
assert I["R7-03"]["method"] == R703_NEW  # check 17, L1: only step 2 changed (the second Windows profile)
# J5
assert L["R0-08"]["title"] == "Monthly spending cap: CHF 40, raised to CHF 50 only if needed" and words(L["R0-08"]["title"]) == 12
assert "set to CHF 40 first, raised to CHF 50 only if needed" in I["R0-08"]["feature"]
# J6
assert ("and, if R2-06 runs on fr-4c, its fr-4c part is read once more there right after R2-06 "
        "(totals.fallback_if_asked.runs_anyway).") in I["R2-07"]["method"]
# J7
assert (I["R5c-11"]["status"], L["R5c-11"]["status"], row(R511_ROW)["status"]) == ("draft", "draft", "tested (draft method)")
assert I["R5c-11"]["unsure"] == "Whether the plan of 'shelf-q' has a task that waits for another, or Chat makes one wait."
assert "R5c-11" in p["draft_items"] and len(p["draft_items"]) == 56
# J8
assert words(ROW_PR["how"]) == 29 and ROW_PR["how"].startswith("Every accepted task of 'Book swap shelf' that changed files")
# J9 (with K4)
m006 = I["R0-06"]["method"]
assert R006_ADD in m006 and m006.index(R006_ADD) < m006.index("Until both are set and he has said go")
assert "permissions.push" in m006 and "no model call and no write" in m006 and "api/setup-token-b-push.json" in m006
assert ("the pattern file made from FORERUNNER_ANTHROPIC_API_KEY, FORERUNNER_TEST_GITHUB_TOKEN, FORERUNNER_TEST_GITHUB_TOKEN_B "
        "and FORERUNNER_TEST_CLAUDE_OAUTH_TOKEN") in m006 and "api/setup-*.json" in I["R0-06"]["evidence"]
assert "person B's first push (R6-22)" in I["R0-06"]["unsure"] and "checked at person B's first push" not in LIVE_JSON
assert TOKEN_B in I["R7-03"]["method"]  # the undo list names the token; a read leaves nothing else to undo
# J10 (with K8)
for x in OPT_FR4:
    assert (START_RULE % (OPT_STOP[x], OPT_STOP_CHF[x])) in I[x]["method"], x
    assert (START_RULE_OLD % (OPT_STOP[x], OPT_STOP_CHF[x])) not in I[x]["method"], x
assert RISK_NEW in t["risks"][0] and RISK_OLD not in t["risks"][0] and "which R0-08's raise to CHF 50 covers." in t["risks"][0]
assert "about USD 52" not in LIVE_JSON and "R3b-07, about USD 2.75, high USD 3.50" in t["risks"][0]
assert "The optional checks that spend in fr-4's app (R3b-07, R4-07) are not in these figures" in I["R0-08"]["method"]
# J11
assert NO["rule"].endswith("R7-02's real-model re-runs on fr-4 (of any item) wait with them; a fix whose re-run cannot run "
                           "before the hand-over is reported as not re-checked.")
assert "R7-02's re-check of a waiting item waits with it" not in NO["rule"]
assert "a fix that cannot be re-checked before the hand-over is reported as not re-checked" in NO["plain"]
# J12
m517_ = I["R5c-17"]["method"]
assert R517_ADD in m517_ and m517_.index(R517_ADD) < m517_.index("Source steps (map-appchecks.json U-080)")
for want in ("server.ts:1923-1962", "(:1940)", "(:1961)", "server.ts:1807-1813", "person-questions.ts:60-62",
             "task.ts:1814-1818", "press Start once", "finding to sort (R7-02)"):
    assert want in m517_, want
assert "after one Start" in I["R5c-17"]["evidence"] and "only at the next Start" in I["R5c-17"]["unsure"]
# J13
for txt_ in (FB["setup"], m205):
    assert WAIT_NEW in txt_ and WAIT_OLD not in txt_
assert R511_SRC_NEW in I["R5c-11"]["method"] and "cancel a task another depends on" not in LIVE_JSON
assert "or only the question task has a task waiting on it, Chat is first asked" in I["R5c-11"]["method"]
# J14
assert "with its cap set to fr-4b's month spend plus CHF 0.30 (its 80% line is not passed at Start" in m205
assert "CHF 0.30 (80% line CHF 0.24" not in m205 and "set to CHF 0.30 (its 80% line, CHF 0.24" not in I["R0-16"]["unsure"]
assert "fr-4b's month spend plus CHF 0.30" in I["R0-16"]["unsure"]


# ---------- check 16: K1-K9, adapted to this round ----------
# K1 (with L2): R5c-16 makes no model call; it runs on fr-4 whatever the owner answers
r516_ = I["R5c-16"]
assert (r516_["cost_usd"], r516_["cost_range"], L["R5c-16"]["cost_usd"]) == (0, "0-0", 0)
assert "No model call (check 17):" in r516_["method"] and "No model call (check 16):" not in r516_["method"]
assert "if fr-4's app cannot be started" in r516_["method"] and "if fr-4 cannot be used" not in r516_["method"]
assert "no model call" in r516_["cost_basis"]
assert R516_STEP_OLD not in r516_["method"] and R516_STEP_NEW in r516_["method"]
assert R516_NOMODEL_OLD not in r516_["method"] and R516_NOMODEL_NEW in r516_["method"]
for c_ in ("NewProjectDialog.tsx:145-146, :177-210", "(:186-193)", "context.tsx:481-507", "NewProjectDialog.tsx:115-122"):
    assert c_ in r516_["method"], c_
MODEL_CHANGED = [x for x in SCOPE if model_call(x) != MODEL_BEFORE[x]]
assert MODEL_CHANGED == [] and not model_call("R5c-16")
assert "R5c-16" not in NO["waits"] and "R5c-16" in NO["runs_anyway"]
assert "R5c-16" not in [e["item"] for e in FB["not_tried"]] and "R5c-16" not in FB_LIST
assert m205.count("R5c-16") == 2 and "R2-07, R5c-16, R5c-19 and R5c-20 still run on fr-4" in m205 \
    and "except R5c-16, R5c-19 and R5c-20 (they stay on fr-4, as above)" in m205
assert "(R2-07, R5c-16, R5c-19, R5c-20)" in NO["rule"] and "(R2-07, R5c-16, R5c-19, R5c-20)" in NO["computed_from"]
assert (len(NO["waits"]), len(NO["runs_anyway"])) == (36, 47), (len(NO["waits"]), len(NO["runs_anyway"]))
assert NOMODEL_FR4 == ["R2-07", "R5c-16", "R5c-19", "R5c-20"]
for x in [x for x in SCOPE if profile_of(x) == "/home/frp/fr-4"]:  # every no-model item on fr-4 runs either way
    if not model_call(x):
        assert x in NO["runs_anyway"] and x in ANY_IDS, x
# K2 (with L3): the yes rule
assert list(FB).index("if_yes") == list(FB).index("if_no") - 1
assert FB["if_yes"]["rule"].startswith(YES_FIRST) and NOT_RECHECKED in FB["if_yes"]["rule"]
assert FB["if_yes"]["rule"].endswith("The final judging and records (R7) run either way.")
assert FB["if_yes"]["plain"] == IF_YES_PLAIN_NEW and not ID_RE.search(FB["if_yes"]["plain"])  # check 18, M10f
assert "fr-4" not in FB["if_yes"]["plain"] and "not re-checked" in FB["if_yes"]["plain"]
assert NOT_RECHECKED in I["R7-02"]["bar"] and NOT_RECHECKED in I["R7-02"]["method"]
assert "reported as not re-checked if it cannot run" in L["R7-02"]["pass"] and words(L["R7-02"]["pass"]) <= 35
assert R205_YES in m205 and (R205_HAND_NEW + R205_YES) in m205 and R205_HAND_OLD not in m205
assert "reported as not re-checked." in p["overview"]["judging"]
# K3
assert "'... Left this month: CHF 0.30.' (CHF 0.40 on the retry))" in m205_["bar"]
assert "(CHF 0.40 on the retry; server.ts:2610-2626; the dialog does not show it)" in m205_["bar"]
# K4 (with L6b): one outcome: person B waits until the right is confirmed, or is not tried at the hand-over
assert "checks it by name and, with one free read, records whether the second account can write" in I["R6-22"]["method"]
assert "R0-06 step 0 checks it by name only" not in LIVE_JSON
assert "or cannot be read, person B waits until the right is confirmed (R6-22)" in I["R0-06"]["method"]
assert WAITS_CONFIRMED in I["R0-06"]["unsure"] and I["R6-22"]["unsure"].startswith(R622_UNSURE_NEW)
for bad in ("person B waits (R6-22)", "if not, person B waits.", "that right shows at person B's first push"):
    assert bad not in LIVE_JSON, bad
assert LIVE_JSON.count("person B waits") == LIVE_JSON.count(WAITS_CONFIRMED) == 3
# K6 (with L5)
assert RAISE_BACK in I["R2-06"]["method"] and ROUTE_I_206 in I["R2-06"]["method"]
assert ROUTE_I_206_OLD not in I["R2-06"]["method"] and "then the cap raised back to CHF 40." not in I["R2-06"]["method"]
# K7 (with L6c)
assert Q2_PARTS == ['the steps of "%s" that run in your test repository' % ttl("R4-02"),
                    'the conflict card of "%s"' % ttl("R5c-18")]
assert "fb_qparts" in page_src and "with a yes to question {QNUM[q]}, also" in page_src
# K8
assert "starts only if fr-4's month spend plus 1.5 times its estimate" not in LIVE_JSON
assert "plus the high of fr-4's runs still to come" in I["R0-08"]["method"] and "80% line in force" in t["risks"][0]
# K9: the 80% words, now with the accepted fix
SNN = [path for path, s in strings(live, "plan") if "start nothing new" in s]
assert SNN == ["plan.items[%d].method" % [i["id"] for i in p["items"]].index("R0-08"),
               "plan.items[%d].why_at_risk" % [i["id"] for i in p["items"]].index("R0-16"),
               "plan.pre_step4_fixes[2].why"], SNN
for s_ in (I["R0-08"]["method"], I["R0-16"]["why_at_risk"], FIX016["why"]):
    assert "only" in s_ and ("nothing read" in s_ or "nothing reads" in s_), s_[:80]
for bad in ("the words R0-16 chose", "(or the words change)", "or the words change", "words change to match",
            "route (ii): the words", "under route (ii) the words"):
    assert bad not in LIVE_JSON, bad
    assert bad not in json.dumps([cov, own, pf], ensure_ascii=False), bad
for x in ("R2-04", "R2-05", "R2-06", "R6-W16b"):
    assert NEW_OUTCOME in I[x]["bar"] and "R0-16 quotes them" in I[x]["bar"], x
m016_ = I["R0-16"]["method"]
assert ACCEPTED18 in m016_ and UL_JOIN in m016_ and M016_CHOICE_NEW in m016_ and SUB_WORDS18 in m016_  # check 18, M8
assert ACCEPTED not in m016_ and UL_START not in m016_ and SUB_WORDS not in m016_
assert "are being changed in the review and are not quoted here" not in m016_
for w_ in K9_WORDS[:4]:
    assert w_["words"] in m016_, w_["words"]
assert m016_.index(M016_JOIN) < m016_.index("What the fix does now")
assert {x: (I[x]["status"], I[x]["never_cut"]) for x in STATUS_BEFORE} == STATUS_BEFORE
assert R016_SRC18 in I["R0-16"]["sources"] and R016_SRC not in I["R0-16"]["sources"] \
    and R016_SRC_OLD not in I["R0-16"]["sources"] and ACCEPTED18 in I["R0-16"]["unsure"]  # check 18, M8
assert L["R0-16"]["title"] == "At 80%, no new task starts and the words say so" and words(L["R0-16"]["title"]) <= 12
assert "done and accepted by an independent review" in L["R0-16"]["how"] and "start nothing new" not in json.dumps(L["R0-16"])
assert "accepted by an independent review" in PF["R0-16"]["why"] and "accepted by an independent review" in FIX016["why"]
assert CHOSEN18 in m205 and CHOSEN18 in I["R6-W16b"]["method"] and CHOSEN_OLD not in LIVE_JSON and CHOSEN not in LIVE_JSON
assert "route (i) was chosen" not in t["risks"][0] and "or says truly what happens (route (ii))" not in t["risks"][0]
# no 'under review' left anywhere the owner or a run reads (the fix was accepted)
for name_, obj_ in (("plan", live), ("coverage", cov), ("items", own), ("plain-fixes", pf), ("plain-questions", pq),
                    ("plain-runs", pr), ("revise", rev)):
    for bad in ("under review", "being changed in the review", "not yet joined and still", "re-read at the join"):
        assert bad not in json.dumps(obj_, ensure_ascii=False), (name_, bad)

# ---------- check 17: L1-L9 ----------
# L1: R6-W16b is the Windows run's first paid item, in its own project; its raise sets the CHF 12 cap
assert RUNS["R6"]["item_ids"] == R6_ORDER_NEW == [
    "R6-W20", "R6-W08", "R6-W01", "R6-W16b", "R6-W02", "R6-W03", "R6-W07", "R6-W09", "R6-W10", "R6-W11", "R6-W15",
    "R6-W12", "R6-W13", "R6-W04", "R6-W05", "R6-W06", "R6-W16", "R6-W17", "R6-W18", "R6-W14", "R6-W19", "R6-19",
    "R6-20", "R6-W21"]
assert [x for x in RUNS["R6"]["item_ids"] if I[x]["cost_usd"] > 0][0] == "R6-W16b"
w16b_ = I["R6-W16b"]["method"]
for gone_ in ("After R6-W16", "Same local project 'win-money'", "(R6-W16 runs just before)", "win-money"):
    assert gone_ not in w16b_ and gone_ not in json.dumps(L["R6-W16b"]), gone_
for have_ in ("'win-cap'", "C:\\FrTest\\win-cap", "no GitHub", "set 'Monthly spending cap' to CHF 0.30",
              "Then raise the cap to CHF 12 in Settings", "This raise sets the Windows run's cap of CHF 12 for every later item.",
              "If the raise to CHF 12 cannot be confirmed on the PC (check 17)", "C:\\FrTest\\home2", "forerunner-step4b"):
    assert have_ in w16b_, have_
assert "If the raise to CHF 12 cannot be confirmed on the PC, this check fails and the method's stop-and-ask applies." \
    in I["R6-W16b"]["bar"]
assert RUNS["R6"]["stops"][4] == R6_STOP18 and len(RUNS["R6"]["stops"]) == 5  # check 18, M6
assert "CHF 0.30 for R6-W16b, the first paid item, and CHF 12 from its raise on" in RUNS["R6"]["setup"]
assert "set by R6-W16b's raise" in I["R6-W16"]["method"] and "Step 1 comes before R6-W16b" in I["R6-W02"]["method"]
assert "forerunner-step4b" in I["R6-W20"]["method"] and R703_NEW_2 in I["R7-03"]["method"]
assert "CHF 0.30 for R6-W16b" in p["windows"]["facts"][4] and "CHF 9.60" in p["windows"]["facts"][4]
assert "CHF 0.30" in p["windows"]["options"][0]["owner_clicks"][5]
assert L["R6-W16b"]["how"].startswith("First paid check on Windows: new project") and words(L["R6-W16b"]["how"]) <= 35
assert L["R6-W16b"]["pass"] == W16B_PASS18 and (L["R6-W16b"]["cost_usd"], L["R6-W16b"]["status"]) == (1.0, "draft")
assert "WIN_PAID" in page_src and 'The first paid check there is "{win_first}"' in page_src
assert "you type the key and the test token once more, in the second Windows test profile, and the " in page_src  # M6
# L2: checked with K1 above; the owner line and the coverage row
assert (L["R5c-16"]["how"], L["R5c-16"]["pass"]) == (R516_HOW, R516_PASS)
assert words(R516_HOW) <= 35 and words(R516_PASS) <= 35 and r516_["bar"] == R516_BAR_NEW
assert row(ROW516["feature"])["how"] == ROW516_HOW and words(ROW516_HOW) <= 30
for s_ in (json.dumps([r516_, L["R5c-16"], ROW516], ensure_ascii=False),):
    assert "The reply refuses" not in s_ and "type 'open it' in chat" not in s_
assert (ROW516["status"], ROW516["items"], ROW516["must_run"], ROW516["platforms"], ROW516["area"]) == ROW516_BEFORE
# L3
assert "a yes never leaves fewer checks done than a no" in FB["if_yes"]["rule"]
assert "a yes never leaves fewer checks done than a no" in m205
assert "Going on with the spare test profile (an empty one kept for this case) would leave these checks, if not yet run, " \
    in page_src  # check 18, M10f
# L4
for x in ("R2-05",):
    assert NO_80 in I[x]["bar"], x
assert NO_80_W16B in I["R6-W16b"]["bar"]  # check 18, M2
for x in ("R2-05", "R2-06"):
    assert "record 'no task waiting, no 80% words' (R2-04 judges those words)" in I[x]["bar"], x
assert R204_READY in I["R2-04"]["method"] and "with a second task ready when the line is passed" in I["R2-04"]["bar"]
assert I["R2-04"]["cost_usd"] == 0.6 and [I["R2-04"][k] for k in ("cost_usd", "cost_range", "cost_basis")] == KEEP["R2-04 cost"]
assert (ROW80["status"], ROW80["items"], ROW80["must_run"], ROW80["platforms"], ROW80["area"]) == \
    ("tested", ["R0-16", "R2-04", "R6-W16b"], True, "Linux and Windows", "Money and limits")
assert "Windows: no new task starts" in ROW80["how"] and words(ROW80["how"]) <= 30
# L5
assert "If these two money checks run on the money-check profile, an empty one of their own (the expected way), and its " \
    "raise fails" in page_src  # check 18, M10f
assert "without a stop-and-ask" in I["R2-06"]["method"] and "R2-06 is recorded as not tried, without a stop-and-ask" in m205
# L6
assert R205_RAISE_NEW in m205 and R205_RAISE_OLD not in m205
assert LIVE_JSON.count(PUSH_WEB) == 3 and PUSH_WEB in I["R0-06"]["method"] and PUSH_WEB in I["R0-06"]["unsure"]
assert PUSH_WEB in I["R6-22"]["unsure"]
assert L["R4-02"]["how"] == R402_HOW and words(R402_HOW) <= 35 and "question 2" in R402_HOW
for e in FB["not_tried"]:
    if e.get("only_with"):
        assert '"%s"' % ttl(e["item"]) in e["plain"], e
assert REV4_NEW18 in json.dumps(rev["changes"][4]) and REV_R016_WHY_NEW18 == REV_FIX["R0-16"]["why"]  # check 18, M8
assert rev == rev_raw
# L7
assert I["R0-10"]["method"].startswith(R010_STATUS18) and I["R3a-02"]["method"].startswith(R3A_GATE)  # check 18, M8
assert (I["R0-10"]["status"], I["R0-10"]["never_cut"], I["R0-10"]["cost_usd"]) == ("firm", True, 0)
assert "otherwise it is recorded as not tried" in I["R3a-03"]["method"]
assert "if live-9 is not built, the fallback below runs" in I["R3a-06"]["method"]
assert "1eb7b36c" in FIX010["why"] and "fix/s4-live8" in FIX010["why"] and "fix/s4-live8" in RUNS["R3a"]["setup"]
assert words(L["R0-10"]["how"]) <= 35 and words(L["R0-10"]["pass"]) <= 35
# L8: the subscription share stops new tasks at 76% of the allowance; no phone warning carries an amount
assert I["R5c-23"]["unsure"].count("one chat answer and one small task stay far below it." + SUB76) == 1 and "CHF 30.40" in SUB76
for name_, obj_ in (("plan", live), ("coverage", cov), ("items", own), ("plain-fixes", pf), ("plain-questions", pq),
                    ("plain-runs", pr)):
    for path, s in strings(obj_, name_):
        for sent_ in re.split(r"(?<=[.!?])\s+", s):
            if re.search(r"(?i)\bphone\b", sent_):
                assert not re.search(r"(CHF|USD)\s?\d", sent_), (path, sent_[:160])
# the record of this round
v17_ = p["verification"]["v4_fix17"]
assert list(p["verification"])[-2] == "v4_fix17" and list(v17_["decisions"]) == ["L%d" % k for k in range(1, 10)]
assert v17_["l1_code"] == L1_CODE and v17_["l2_code"] == L2_CODE and v17_["l4_code"] == L4_CODE and v17_["l8_code"] == L8_CODE
assert v17_["r6_order"] == {"before": R6_ORDER_OLD, "after": R6_ORDER_NEW}
assert v17_["totals"].startswith("planned 42.22, conditional 1.55")

# ---------- check 18: M1-M11 ----------
OWN_TEXT = json.dumps([cov, own, pq, pr, pf], ensure_ascii=False)
# M1
m204_ = I["R2-04"]["method"]
assert R204_EXTRA in m204_ and m204_.index(R204_EXTRA) < m204_.index("Before the session-budget part,")
assert m204_.index("set the project budget to its spend plus CHF 0.10 and Start once more.") < m204_.index(R204_EXTRA)
for have_ in (W_LOG_P, W_END_P, W_BADGE_P, W_ROW_P, "budget-card.ts:651-662", "start-gate.ts:374", "compose.ts:5581-5586",
              "runner-outer-line.test.ts:291", "docs/user-guide.md:1823-1824", "divided by 0.9", "No model call is made",
              "The words are judged here in both outcomes."):
    assert have_ in m204_, have_
b204_ = I["R2-04"]["bar"]
assert R204_BAR_ADD in b204_ and "In both outcomes the 80% words are judged here" in b204_
assert "(the method makes sure of it, so the 80% words are judged here)" not in b204_
assert I["R2-04"]["unsure"].endswith("the 80% words are judged in both outcomes, at the method's extra Start (check 18).")
assert (L["R2-04"]["how"], L["R2-04"]["pass"]) == (R204_HOW, R204_PASS) and words(R204_HOW) <= 35 and words(R204_PASS) <= 35
assert "one more Start runs nothing and shows the 80% words" in R204_PASS
for x in ("R2-05", "R2-06", "R6-W16b"):
    assert "(R2-04 judges those words)" in I[x]["bar"], x
assert [I["R2-04"][k] for k in ("cost_usd", "cost_range", "cost_basis")] == KEEP["R2-04 cost"]
# the quoted words are the join's templates filled in (stop-words.ts lineLimitWords, lineWayOut, lineSentence,
# outerLineLogText, lineStatusText; task-words.ts)
for lvl_, lim_, way_ in (("project", "the project's budget of CHF 0.30", "raise it in Settings"),
                         ("month", "this month's cap of CHF 0.30", "raise it in Settings, or wait for next month")):
    end_ = "'No new task started past 80%% of %s: %s.'" % (lim_, way_)
    assert end_ == (W_END_P if lvl_ == "project" else W_END_M), lvl_
    log_ = "did not start: no new task starts past 80%% of %s; %s.'" % (lim_, way_)
    assert log_ in (W_LOG_P if lvl_ == "project" else W_LOG_M), lvl_
    short_ = lim_.split(" of CHF")[0]
    assert ("'Stopped at 80%% of %s'" % short_) == (W_BADGE_P if lvl_ == "project" else W_BADGE_M)
    assert ("'Waits: %s is past 80%%'" % short_) == (W_ROW_P if lvl_ == "project" else W_ROW_M)
# M2
w16b18_ = I["R6-W16b"]["method"]
assert W16B_ADD in w16b18_ and W16B_EXTRA in w16b18_
assert w16b18_.index(W16B_ADD) < w16b18_.index("Press Start session.") < w16b18_.index(W16B_EXTRA) \
    < w16b18_.index("Then raise the cap to CHF 12 in Settings")
assert w16b18_.index("Read every sentence of R2-05 Variant A, the toast and the tray.") < w16b18_.index(W16B_EXTRA)
for have_ in ("'Priority' set to Low", W_LOG_M, W_END_M, W_BADGE_M, W_ROW_M, "budget-card.ts:651-659",
              "The paused research task stays paused", "Then cancel the small task", "'Cancel task'",
              "'Windows 80% words not seen'", "none of this makes a model call"):
    assert have_ in w16b18_, have_
assert NO_80_W16B in I["R6-W16b"]["bar"] and NO_80 not in I["R6-W16b"]["bar"]
assert "The 80% words on Windows are judged here (check 18)" in I["R6-W16b"]["bar"]
assert (L["R6-W16b"]["how"], L["R6-W16b"]["pass"]) == (W16B_HOW18, W16B_PASS18)
assert words(W16B_HOW18) <= 35 and words(W16B_PASS18) <= 35
assert "Start again" in W16B_HOW18 and "cancel the small task" in W16B_HOW18 and "the 80% words" in W16B_PASS18
assert "(check 18)" in I["R6-W16b"]["evidence"]
assert [I["R6-W16b"][k] for k in ("cost_usd", "cost_range", "cost_basis", "cut_rank", "status")] == KEEP["R6-W16b cost"]
assert "Windows: no new task starts" in ROW80["how"] and ROW80["items"] == ["R0-16", "R2-04", "R6-W16b"]
# M3
assert W02_HOME2 in I["R6-W02"]["method"] and "forerunner-step4b" in I["R6-W02"]["bar"]
assert "over C:\\FrTest\\home2 too on that route" in I["R6-W02"]["bar"]
assert '"C:\\FrTest\\home\\*" "C:\\FrTest\\home2\\*"' in I["R6-W02"]["method"]
assert L["R6-W02"]["pass"] == W02_PASS18 and words(W02_PASS18) <= 35
assert (L["R6-W02"]["how"], L["R6-W02"]["title"]) == (KEEP["R6-W02 how"], KEEP["R6-W02 title"])
# M4
assert pr["before_check"] == {"R6-W16b": BEFORE_W16B} and words(BEFORE_W16B) <= 35
assert RUNS["R6"]["item_ids"].index("R6-W16b") < RUNS["R6"]["item_ids"].index("R6-W02")
assert 'PRE = pr.get("before_check", {})' in page_src and '<li class="pre">' in page_src
# M5
assert CUT_CLICK in p["windows"]["options"][0]["owner_clicks"][5] and "CHF 0.30" in p["windows"]["options"][0]["owner_clicks"][5]
assert "if R6-W16b is cut for money, the cap is set to CHF 12 instead (route A's click 6)" in RUNS["R6"]["setup"]
assert "set to CHF 12 at the start if R6-W16b is cut for money" in p["windows"]["facts"][4]
assert "If that check was cut for money, the cap is set to \"\n             \"CHF 12 at the start instead." in page_src
# M6
assert RUNS["R6"]["stops"][4] == R6_STOP18 and len(RUNS["R6"]["stops"]) == 5
for s_ in (R6_STOP18, I["R6-W16b"]["method"], p["windows"]["facts"][7]):
    assert "second Windows test profile" in s_ and "second, shorter window" in s_ and "either way" in s_, s_[:80]
    assert "once more" in s_ and "with the fixed build installed" in s_, s_[:80]
assert "second fresh Windows test profile" not in LIVE_JSON and "second fresh Windows test profile" not in page_src
assert Q["Q1"]["why"].endswith(Q1_ADD) and PQ["Q1"]["why"].endswith("re-checking it needs a second, shorter window at "
                                                                     "your PC.")
assert len(p["windows"]["facts"]) == 8
# M7
assert "win_nc_line" in page_src and '<p class="fbw">{E(win_nc_line)}</p>' in page_src
assert ttl("R6-W16") == "A task's own budget stops work midway on Windows, as on Linux"
assert I["R6-W16"]["never_cut"] and I["R6-W02"]["never_cut"]
# M8
for x_, s_ in FIX_STATUS.items():
    f_ = next(f for f in p["pre_step4_fixes"] if f["id"] == x_)
    assert f_["status"] == s_ and s_ in f_["why"], x_
    assert s_ in PF[x_]["why"].replace("This is being", "being"), x_
    assert s_ in L[x_]["how"].replace("Being joined", "being joined"), x_
for x_ in ("R0-10", "R0-15", "R0-16"):
    assert "done and accepted by an independent review" in I[x_]["method"], x_
assert "being joined and checked now" in I["R0-17"]["method"] and I["R0-15"]["method"].startswith(R015_STATUS)
assert I["R0-17"]["method"].startswith(R017_STATUS)
for bad in ("re-read at the join", ACCEPTED, "accepted, joined in R0-17", "and are joined in R0-17", "joined in R0-17)",
            "(the fix was accepted by an independent review)", "the fix passed an independent review",
            "The fix, accepted by an independent review,", "being joined in R0-17 (its", UL_START):
    assert bad not in LIVE_JSON and bad not in OWN_TEXT and bad not in json.dumps(rev), bad
assert LIVE_JSON.count(ACCEPTED18) == 2 and CHOSEN18 in m205 and CHOSEN18 in I["R6-W16b"]["method"]
assert ACCEPTED18 in I["R0-16"]["unsure"] and ACCEPTED18 in RUNS["R2"]["setup"].replace("its accepted", "the accepted")
assert I["R0-16"]["sources"][10] == R016_SRC18 and SUB_WORDS18 in I["R0-16"]["method"]
for cite_ in ("stop-words.ts:180-197", "stop-words.ts:170-172", "stop-words.ts:200-202", "task-words.ts:1190-1192",
              "UPDATE-LOG.md:139, U-116", ":148-154", UL_JOIN):
    assert cite_ in I["R0-16"]["method"], cite_
for gone_ in ("stop-words.ts:178-195", "stop-words.ts:168-170", "stop-words.ts:197-200", "task-words.ts:1189-1192",
              ":146-152"):
    assert gone_ not in I["R0-16"]["method"], gone_
for w_ in K9_WORDS[:4]:
    assert w_["words"] in I["R0-16"]["method"], w_["words"]  # the words themselves are unchanged in the join
assert "being joined and checked now in R0-17)" in RUNS["R3a"]["setup"]
assert "done red first and accepted by an independent review, being joined with R0-10 and checked now" in t["calendar"]
# M9
assert "on route (ii) only, where they run on fr-4, the cap is raised back to CHF 40" in RUNS["R2"]["setup"]
assert "on route (i), the expected one, R2-05's raise at its end is on its own fresh profile" in RUNS["R2"]["setup"]
assert RUNS["R2"]["stops"][2].startswith("The cap raise cannot be confirmed (R2-05's raise back to CHF 40 on fr-4, on "
                                         "route (ii) only;") and RUNS["R2"]["stops"][2].endswith(R2_STOP_I)
assert R205_P2 in m205 and R205_P2_OLD not in m205 and "'swap-money'" in R205_P2
assert "fr-4b" not in m205.split("Verification 20 Dec")[1]
# M10
assert I["R5c-23"]["unsure"].count(SUB76 + SUB_READ) == 1
assert 'rev = load("owner/revise-summary.json"' not in page_src and "rev.get(" not in page_src
assert "when your two tokens are in place and you have said go, runs that don't meet them" in page_src
assert FB["if_yes"]["plain"] == IF_YES_PLAIN_NEW and "spare test profile" in IF_YES_PLAIN_NEW
assert PQ["Q4"]["answer"] == PQ4_ANSWER_NEW and "subscription test profile" in PQ4_ANSWER_NEW
assert SUB_ROW["how"] == SUB_ROW_HOW and words(SUB_ROW_HOW) <= 30 and words(SETUP_ROW["how"]) <= 30
assert L["R5c-23"]["how"] == R523_HOW18 and words(R523_HOW18) <= 35 and words(L["R0-02"]["title"]) <= 12
assert "fresh test profile" not in OWN_TEXT and "own fresh profile" not in OWN_TEXT and "fresh profile" not in OWN_TEXT
for gone_ in ("Going on with a fresh test profile", "their own fresh profile (the expected way)",
              "runs last on the fresh test profile"):
    assert gone_ not in page_src, gone_
assert "fb_nc_qtxt" in page_src and "fb_nc_q = [e for e in FB[\"not_tried\"]" in page_src
assert "the folder C:\\FrTest itself, and C:\\FrTest\\home2 inside it" in PQ["Q9"]["list"][2]
assert "forerunner-step4nogit" in PQ["Q9"]["list"][4] and "forerunner-step4b" in PQ["Q9"]["list"][4]
assert "forerunner-step4b with C:\\FrTest\\home2 only after a yes" in Q["Q9"]["question"]
assert "14.5 hours of fixes first, 12 hours of them already done" in PQ["Q10"]["question"]
assert "12 h of them already done" in Q["Q10"]["question"] and "{fix_done:g} h of them already done" in page_src
# M11 and the rules: owner text plain, word limits
for where_, s_, lim_ in written:
    if lim_:
        assert words(s_) <= lim_, (where_, words(s_))
for x_ in L:
    assert words(L[x_]["how"]) <= 35 and words(L[x_]["pass"]) <= 35 and words(L[x_]["title"]) <= 12, x_
for r_ in ROWS:
    assert words(r_["how"]) <= 30 and words(r_["why_not"]) <= 30, r_["feature"]
assert json.loads(KEEP["plain-runs other"]) == {k: v for k, v in pr.items() if k != "before_check"}
# the record of this round
v18_ = p["verification"]["v4_fix18"]
assert list(p["verification"])[-1] == "v4_fix18" and list(v18_["decisions"]) == ["M%d" % k for k in range(1, 12)]
assert v18_["m1_code"] == M1_CODE and v18_["m2_code"] == M2_CODE and v18_["m8_code"] == M8_CODE
assert v18_["totals"].startswith("planned 42.22, conditional 1.55")



# =====================================================================================================================
# write the live files (each in its source file's own format and ending), then reload and compare
# =====================================================================================================================


def dump(obj, name):
    kw, end = FMT[name]
    path = os.path.join(P, name)
    text = json.dumps(obj, **kw) + end
    if name == "owner/revise-summary.json":
        assert text.isascii(), "revise-summary.json holds ASCII only"
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
    assert load(path) == obj, path
    return path


paths = [dump(p, "plan.v4.json"), dump(cov, "owner/coverage.json")]
paths += [dump(own[k], f"owner/items-{k}.json") for k in (0, 1, 2)]
paths += [dump(pq, "owner/plain-questions.json"), dump(pr, "owner/plain-runs.json"), dump(pf, "owner/plain-fixes.json"),
          dump(cut_plain, "owner/plain-cut-order.json"), dump(rev, "owner/revise-summary.json"),
          dump(rev_raw, "owner/revise-summary.raw.json")]
with open(OUT_PAGE, "w", encoding="utf-8") as f:
    f.write(page_src)
paths.append(OUT_PAGE)
# unchanged files are written byte for byte as the backup holds them
for name_ in ("owner/plain-cut-order.json",):
    with open(os.path.join(P, name_), "rb") as f_:
        got_ = hashlib.md5(f_.read()).hexdigest()
    assert got_ == BACKUP_MD5[name_], ("an unchanged file was written differently", name_)
print(json.dumps({"applied": len(applied), "totals": got, "needed": needed_usd, "yes": yes_usd,
                  "hours": [t["hours_runs"], t["hours_fixes"], t["hours"]], "runs_changed": changed_runs,
                  "r6_order": RUNS["R6"]["item_ids"], "coverage_counts": cov["counts"],
                  "fallback": {"runs_anyway": [e["item"] for e in FB["runs_anyway"]],
                               "not_tried": [e["item"] for e in FB["not_tried"]],
                               "if_no_waits": len(NO["waits"]), "if_no_runs_anyway": len(NO["runs_anyway"])},
                  "written": [os.path.relpath(x, P) for x in paths]}, indent=1))
