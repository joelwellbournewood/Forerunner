#!/usr/bin/env python3
"""Check 27 fix round: apply the lead's decisions W1-W4 on the step 4 plan.

Reads the pre-round copies in check27/backup/ (plan.v4.json, gen_page.py, owner/*.json including both revise-summary
files; every file md5-checked against check27/backup/MD5SUMS and against the sums written here; gen_v4_md.py and
step4-test-plan.r26.html are only md5-checked). It first checks that checks 18 to 26 are in place in those copies:
fix18's to fix26's mutation code (and their plain asserts, wrapped in chk_try) run in a check-only mode, and the few
checks that a later round replaced are listed by name (GONE_START26, GONE18_BY_26 to GONE25_BY_26, GONE26_IN_26, on
top of the lists earlier rounds pinned) and must each be a change that verification.v4_fix26's applied list names
(ASSERT_TAG_WHERE27 maps the ones whose name differs). Then it asserts every old text before replacing it, applies
W1-W4, recomputes the runs and totals with the make_v4 formulas (no run or total changes this round), regenerates every
text that quotes the totals, counts or hours, recomputes the owner coverage statuses, counts and by_area, records
verification.v4_fix27, runs the earlier self-checks (adapted only where W1-W4 replace what they pinned, each adaptation
marked 'check 27' and named in v4_fix27.lists['earlier self-checks changed']) plus this round's, and only then writes
the live files: plan.v4.json, gen_page.py, owner/coverage.json, owner/items-0.json, owner/items-1.json,
owner/items-2.json, owner/plain-questions.json, owner/plain-runs.json, owner/plain-fixes.json,
owner/plain-cut-order.json, owner/revise-summary.json and owner/revise-summary.raw.json. Re-runnable: every run starts
from the backup copies, and every file is written in the exact format of its backup copy.

W1: switch-back-time.txt holds the UTC time in the daemon log's own ISO form, written with PowerShell
    (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ') (route A: by the session; route C: by
    remove-test-token.cmd); R6-W17's step (8) and check-route.cmd compare it as text with each log line's first field,
    in daemon-shell.log and its rotated copy daemon-shell.log.1 (steps (5) and (8), the check-route.cmd paragraph,
    route C's click 6).
W2: R0-04's owner card names the free rehearsal's main faults and the count of the rest (from R0-04's own list of
    findings), and says the first pass's placeholder went to Anthropic and was refused (0 tokens, 0 cost); its how may
    have 70 words.
W3: R1-17's owner pass says the press-to-app time is timed (over 5 seconds is a fault; the rehearsal saw 12 to 24
    seconds); the six other stop cards add the short form; their pass limits rise to 60 words.
W4: route C's click 6 in the app's order ('API key only' first, then remove-test-token.cmd); the launcher
    nogit-inuse.cmd (R6-W17's step (4), its route C list, click 6, this round's record); the subscription coverage row
    (two tasks on the PC if Git was missing); R6-W17's owner pass (50 words) and title (18 words); the card note's
    'second Windows test profile'; route A's click 11 and R6-W17's step (2) name the setup assistant's buttons; the
    known limit's delete sentence; compose.ts:2022 in R6-W01 (and R0-13).
No change adds a model call; every item's cost and every total stay as check 26 left them.

Run: python3 -I check27/fix27.py
Then: python3 -I gen_v4_md.py; python3 -I gen_page.py <plan-dir> <page.html>; python3 -I check27/page_selfcheck.py <page.html>
"""
import hashlib
import json
import os
import re
from decimal import Decimal, ROUND_HALF_UP

P = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
B = os.path.join(P, "check28", "backup")
BO = os.path.join(B, "owner")
OUT_PLAN = os.path.join(P, "plan.v4.json")
OUT_PAGE = os.path.join(P, "gen_page.py")
OUT_OWNER = os.path.join(P, "owner")

BACKUP_MD5 = {
    "plan.v4.json": "8e08af427c75ad56ef4d3d4cbee67215",
    "gen_page.py": "7852a075110e853ddf073b9962d7c4bd",
    "gen_v4_md.py": "8ddbf3ddbd0aba3e4d008e9fde718a7b",
    "step4-test-plan.r27.html": "a87ca2292450c83f291426bd3b2894ea",
    "owner/coverage.json": "b10611279ec8894d8d3214ca18474512",
    "owner/items-0.json": "93637be0bc01226d10e3e530030cdca1",
    "owner/items-1.json": "47a2f8b03f4c095c74b26a6e9f4e5d86",
    "owner/items-2.json": "cecf0608a02c1658ea3fff2265e8748d",
    "owner/plain-cut-order.json": "7c3b4cf30332e6224d33c6b4c68e8349",
    "owner/plain-fixes.json": "117a4e0f10b259ec7261adec708e6ac9",
    "owner/plain-questions.json": "98005340fbb1ee3eac37b22ea18cb28d",
    "owner/plain-runs.json": "3d4c974bf3c378fdd90c0e65ac967c8c",
    "owner/revise-summary.json": "3e1bdf48b11132b250c542effd263882",
    "owner/revise-summary.raw.json": "aa6fc2af1e45206c3dbe6ae091c58ee3",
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



# check 20: fix18's and fix19's mutation code below is run in a check-only mode on its own output (the backup copies):
# each call asserts that its new text is in place (and its old one gone, unless the new text contains it); nothing
# changes. A check 18 change that check 19 replaced is not in place any more: such calls are collected in chk_gone and
# compared, at the end of fix18's code, with the list of exactly those (SUPERSEDED_BY_19); fix19's must all hold.
REAL_HELPERS = (rep, setv, setl, repl, page_rep)
checked18 = []
chk_gone = []


def chk_ok(ok, tag):
    if not ok:
        chk_gone.append(tag)
    return ok


def chk_try(fn, tag):
    """A plain assert of fix18's to fix27's code, run in check-only mode (an error counts as gone)."""
    try:
        ok_ = bool(fn())
    except Exception:  # noqa: BLE001 - a lookup that fails on the newer state is a check that no longer holds
        ok_ = False
    return chk_ok(ok_, tag)


def rep_chk(obj, key, old, new, where, limit=None, owner=False):
    if chk_ok(new in obj[key] and (old not in obj[key] or old in new), f"{where}.{key}") and owner:
        written.append((f"{where}.{key}", obj[key], limit))
    checked18.append(f"{where}.{key}")


def setv_chk(obj, key, old, new, where, limit=None, owner=False):
    if chk_ok(obj.get(key) == new, f"{where}.{key}") and owner and isinstance(new, str):
        written.append((f"{where}.{key}", new, limit))
    checked18.append(f"{where}.{key}")


def setl_chk(lst, k, old, new, where, limit=None, owner=False):
    if chk_ok(lst[k] == new, f"{where}[{k}]") and owner:
        written.append((f"{where}[{k}]", new, limit))
    checked18.append(f"{where}[{k}]")


def repl_chk(lst, k, old, new, where):
    chk_ok(new in lst[k] and (old not in lst[k] or old in new), f"{where}[{k}]")
    checked18.append(f"{where}[{k}]")


def page_rep_chk(tag, old, new):
    chk_ok((new == "" or new in page_src) and (old not in page_src or old in new), f"gen_page.py ({tag})")
    checked18.append(f"gen_page.py ({tag})")


# ---------- the state this round starts from (fix19's output) ----------
EXPECT = {"planned": 44.65, "conditional": 1.2, "optional": 3.35, "optional_conditional": 0.0, "retry": 5.0,
          "ppr": 65.85, "margin": 7.15, "outer": 28.95}  # check 25: fix24's figures; checks 26 to 28: the same
assert (t["planned_usd"], t["conditional_usd"], t["optional_usd"], t["optional_conditional_usd"],
        t["retry_allowance_usd"], t["planned_plus_reserve_usd"], t["margin_usd"],
        t["margin_to_outer_bound_usd"]) == tuple(EXPECT.values())
assert (t["hours_runs"], t["hours_fixes"], t["hours"]) == (44.75, 14.5, 59.25)
assert list(p["verification"].keys())[-10:] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22",
                                                "v4_fix23", "v4_fix24", "v4_fix25", "v4_fix26", "v4_fix27"]  # c24-28
assert len(I) == 134 and len(L) == 134
R3A_BEFORE = {"R3a-02": (0.45, "0.3-0.9"), "R3a-03": (0.3, "0.2-0.4"), "R3a-06": (2.0, "1.0-3.5")}  # check 18's (N4 reads)
R3A_NOW = {"R3a-02": (0.92, "0.6-1.4"), "R3a-03": (0.62, "0.4-0.9"), "R3a-06": (3.05, "1.5-5.0")}  # check 19's
assert {x: (I[x]["cost_usd"], I[x]["cost_range"]) for x in R3A_NOW} == R3A_NOW
assert {x: L[x]["cost_usd"] for x in R3A_NOW} == {x: v[0] for x, v in R3A_NOW.items()}
assert (RUNS["R3a"]["usd"], RUNS["R3a"]["items_planned_usd"], RUNS["R3a"]["stop_at_usd"], RUNS["R3a"]["usd_range"],
        RUNS["R3a"]["hours"], RUNS["R3a"]["retry_allowance_usd"]) == (8.46, 8.46, 12.69, "5.6-12.4", 4.5, 0)
assert t["never_cut_usd"] == 24.55
ORDER = [r_["id"] for r_ in sorted(p["runs"], key=lambda r_: r_["order"])]
assert ORDER == ["R0", "R3a", "R1", "R2", "R3b", "R4", "R5a", "R5b", "R5c", "R6", "R7"], ORDER
assert RUNS["R5c"]["hours"] == 7.0 and RUNS["R6"]["hours"] == 6
assert (RUNS["R5c"]["usd"], RUNS["R5c"]["stop_at_usd"], RUNS["R5c"]["usd_range"]) == (6.2, 9.3, "4.3-9.2")
assert (RUNS["R6"]["usd"], RUNS["R6"]["optional_usd"], RUNS["R6"]["stop_at_usd"]) == (7.15, 0.5, 10.0)  # check 25-28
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
assert len(p["draft_items"]) == 54  # check 24: R0-04 went firm in check 23; checks 25 to 28: unchanged
STATUS_BEFORE = {x: (I[x]["status"], I[x]["never_cut"]) for x in ("R0-10", "R0-15", "R0-16", "R0-17")}
assert STATUS_BEFORE == {"R0-10": ("firm", True), "R0-15": ("firm", True), "R0-16": ("firm", True), "R0-17": ("firm", True)}
assert (I["R0-10"]["cost_usd"], I["R3a-02"]["never_cut"], I["R3a-03"]["never_cut"], I["R3a-06"]["never_cut"]) == \
    (0, True, True, True)
assert len(p["windows"]["facts"]) == 8 and len(p["windows"]["options"][0]["owner_clicks"]) == 12
FIX_IDS = ["R0-10", "R0-15", "R0-16", "R0-17"]
assert [f_["id"] for f_ in p["pre_step4_fixes"]] == FIX_IDS == [f_["id"] for f_ in pf] == [f_["id"] for f_ in rev["pre_step4_fixes"]]
assert all("status" in f_ for f_ in p["pre_step4_fixes"]) and list(pr["before_check"]) == ["R6-W16b"]
assert (I["R6-W16"]["never_cut"], I["R6-W02"]["never_cut"], I["R6-W16"]["cost_usd"], I["R6-W02"]["cost_usd"]) == \
    (True, True, 0.7, 0.01)


def keep_now():
    """What this round does not change; read at the start and checked unchanged at the end."""
    return {
        "Q3.answer": Q["Q3"]["answer"], "Q4.answer": Q["Q4"]["answer"], "owner Q3.answer": PQ["Q3"]["answer"],
        "owner Q2.default": PQ["Q2"]["default"], "R5c-23.bar": I["R5c-23"]["bar"], "R6-22.bar": I["R6-22"]["bar"],
        "reserve_note": t["reserve_note"], "R5c-11.bar": I["R5c-11"]["bar"],
        "R5c-17.bar": I["R5c-17"]["bar"], "pass R5c-11": L["R5c-11"]["pass"], "pass R5c-17": L["R5c-17"]["pass"],
        "pass R0-08": L["R0-08"]["pass"], "how R0-08": L["R0-08"]["how"], "R0-08.bar": I["R0-08"]["bar"],
        "R0-06.bar": I["R0-06"]["bar"],
        "R2-07.method": I["R2-07"]["method"], "R5c-19.bar": I["R5c-19"]["bar"], "R5c-20.bar": I["R5c-20"]["bar"],
        "R3b-07.bar": I["R3b-07"]["bar"], "R4-07.bar": I["R4-07"]["bar"], "if_no": json.dumps({k: (sorted(v) if k == "runs_anyway" else v) for k, v in NO.items()}, ensure_ascii=False),
        "fb.runs_there": json.dumps(FB["runs_there"]), "fb.runs_anyway": json.dumps(FB["runs_anyway"]),
        "fb.setup": FB["setup"], "fb.not_tried": json.dumps(FB["not_tried"]),
        "if_yes.rule": FB["if_yes"]["rule"],
        "never_cut_ids": list(t["never_cut_ids"]), "cut_order": json.dumps(t["cut_order"]),
        "R0-16.gates": list(I["R0-16"]["gates"]), "R0-16.never_cut_reason": I["R0-16"]["never_cut_reason"],
        "R0-10.gates": list(I["R0-10"]["gates"]), "R7-02": json.dumps([{k: v for k, v in I["R7-02"].items() if k != "method"}, L["R7-02"]], ensure_ascii=False),
        "R6-W16b cost": [I["R6-W16b"][k] for k in ("cost_usd", "cost_range", "cost_basis", "cut_rank", "status")],
        "R2-04 cost": [I["R2-04"][k] for k in ("cost_usd", "cost_range", "cost_basis")],
        "R5c-16 cost": [I["R5c-16"][k] for k in ("cost_usd", "cost_range", "conditional", "optional", "never_cut")],
        "items_by_option": json.dumps([{k: (None if ((k == "title" and x_["item"] == "R6-W07")
                                                  or (k == "C" and x_["item"] in ("R6-W17", "R7-03"))) else v)
                                         for k, v in x_.items()}
                                   for x_ in p["windows"]["items_by_option"]]),  # check 24: R6-W07's title (T9);
        # check 25: R6-W17's route C cell (U4); check 26: R7-03's route C cell (V5)
        "plain-fixes fixed": [(f_["id"], f_["title"], f_["before"], f_["hours"]) for f_ in pf],
        "fixes fixed": json.dumps([{k: v for k, v in f_.items() if k not in ("why", "kind", "status")}
                                   for f_ in p["pre_step4_fixes"]]),
        "revise other": json.dumps({k: v for k, v in rev.items() if k not in ("changes", "pre_step4_fixes", "totals",
                                                                              "calendar")}),
        "revise totals history": json.dumps({k: rev["totals"][k] for k in ("v3_to_v4", "verification_v4_applied")}),
        "revise changes other": json.dumps([c for k, c in enumerate(rev["changes"]) if k not in (4, 9, 13, 23)]),  # check 24: 9 (T4); check 25: 13, 23 (U4)
        "revise fixes fixed": json.dumps([{k: v for k, v in f_.items() if k != "why"} for f_ in rev["pre_step4_fixes"]]),
        "item keys": [list(i) for i in p["items"]], "item order": [i["id"] for i in p["items"]],
        "other runs": json.dumps([{k: (None if (k == "setup" and r_["id"] in ("R3b", "R4", "R5c", "R6")) else
                                        [x_ for j_, x_ in enumerate(v) if j_ not in (2, 4, 5)] if (k == "stops" and r_["id"] == "R6")
                                        else None if (k in ("items_planned_usd", "usd") and r_["id"] == "R6")
                                        else v) for k, v in r_.items()}
                                   for r_ in p["runs"] if r_["id"] not in ("R0", "R1", "R2", "R3a")]),  # check 22; check 23: R6's setup (S2);
        # check 24: R6's stop 2 (T8) and its money (T5); check 25: R6's new stop 5 (U1 c)
        "R6-W16": json.dumps([{k: v for k, v in I["R6-W16"].items() if k != "method"}, L["R6-W16"]],
                             ensure_ascii=False),
        "R6-W02 how": L["R6-W02"]["how"], "R6-W02 title": L["R6-W02"]["title"],
        "plain-questions other": json.dumps([q_ for q_ in pq if q_["id"] not in ("Q1", "Q4", "Q9", "Q10", "Q12", "Q13")],
                                            ensure_ascii=False),
        "plain-runs other": json.dumps({k: v for k, v in pr.items() if k not in ("before_check", "plain", "calendar",
                                                                              "windows", "card_note")},
                                       # check 24: windows (T8); check 26: card_note (V6, new)
                                       ensure_ascii=False),
        "questions other": json.dumps([q_ for q_ in p["questions"] if q_["id"] not in ("Q1", "Q2", "Q4", "Q9", "Q10")]),
        # check 23: Q2's default (S7 b), Q4's why (S2) and owner Q12 (S8) change
    }


KEEP = keep_now()
HOURS_NOTE0 = t["hours_note"]
I0 = {i_["id"]: {k_: i_[k_] for k_ in ("cost_usd", "cost_range", "cost_basis")} for i_ in p["items"]}
TOKEN_B = "FORERUNNER_TEST_GITHUB_TOKEN_B"
TOKEN_OAUTH = "FORERUNNER_TEST_CLAUDE_OAUTH_TOKEN"
FR4C = "/home/frp/fr-4c"
CUT = "planned, cut first if money runs short"
WT_ROW = "Work together with another person, each with their own GitHub account"
R516_TITLE = L["R5c-16"]["title"]
chk_try(lambda: (R516_TITLE == "The same GitHub repository cannot become a second project"), 'fix20 start: R516_TITLE == "The same GitHub repository cannot become a second project"')
SHELF_C = ("R5c-11", "R5c-17")
HOURS_RUNS_NEW, HOURS_NEW = 44.75, 59.25  # no hours change this round (check 18: only free steps are added)
NEW_CLICK = p["windows"]["options"][0]["owner_clicks"][10]
k7 = [k for k, c in enumerate(cut_plain) if c["rank"] == 7]
chk_try(lambda: (len(k7) == 1), 'fix20 start: len(k7) == 1')
cp7 = cut_plain[k7[0]]
rwt = row(WT_ROW)
ROUTE_206 = "route (ii) only; on route (i) R2-06 runs on the route (i) profile in swap-money, as written"
chk_try(lambda: (FB["runs_there"][0]["route"] == ROUTE_206 and NO["not_tried"][0]["route"] == ROUTE_206), 'fix20 start: FB["runs_there"][0]["route"] == ROUTE_206 and NO["not_tried"][0]["route"] == ROUTE_206')
R205_NO = ("If he says no, nothing moves to fr-4c: every item that needs a model call on fr-4 after the stop waits until "
           "fr-4's cap can be raised, the raise is tried again after each fix in step 4's fix phase (R7-02), and if it "
           "still cannot be raised before the hand-over those items are reported as not tried "
           "(totals.fallback_if_asked.if_no lists them).")
chk_try(lambda: (I["R2-05"]["method"].count(R205_NO) == 1), 'fix20 start: I["R2-05"]["method"].count(R205_NO) == 1')
FB_SETUP_PREFIX = ("Only with the owner's yes at the stop-and-ask, first thing on " + FR4C + ", for R5c-11 and R5c-17 "
                   "(neither needs GitHub) and, on route (ii), R2-06's Variant B (last there): ")
chk_try(lambda: (FB["setup"].startswith(FB_SETUP_PREFIX)), 'fix20 start: FB["setup"].startswith(FB_SETUP_PREFIX)')
SETUP_STEPS = FB["setup"][len(FB_SETUP_PREFIX):]
MONEY_NEW = ("One plan, about USD 0.10, paid from the runs' retry allowances (totals.retry_allowance_usd, USD 5.00), not "
             "from the reserve, whose earmarks already total USD 15 (totals.reserve_note).")
chk_try(lambda: (SETUP_STEPS.count(MONEY_NEW) == 1 and I["R2-05"]["method"].count(SETUP_STEPS) == 1), 'fix20 start: SETUP_STEPS.count(MONEY_NEW) == 1 and I["R2-05"]["method"].count(SETUP_STEPS) == 1')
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
chk_try(lambda: (I["R5c-19"]["method"].startswith(R519_NEW) and I["R5c-20"]["method"].startswith(R520_NEW)), 'fix20 start: I["R5c-19"]["method"].startswith(R519_NEW) and I["R5c-20"]["method"].startswith(R520_NEW)')
WAIT_OLD = ("if no task of the plan waits for another, Chat is asked to make one agent task wait for another, never the "
            "question task, which R5c-17 needs open (packages/commands/src/commands/task.ts:2738-2745), so R5c-11 has a "
            "wait to lift.")
WAIT_NEW = ("if no task of the plan waits for another, or only the question task has a task waiting on it, Chat is first "
            "asked to make one agent task wait for another (packages/commands/src/commands/task.ts:2738-2745), so R5c-11 "
            "has a wait to lift: it cancels an agent task that another task waits for, never the question task, which "
            "R5c-17 needs open.")
chk_try(lambda: (SETUP_STEPS.count(WAIT_NEW) == 1), 'fix20 start: SETUP_STEPS.count(WAIT_NEW) == 1')
R511_SRC_NEW = ("On that project, cancel an agent task that another task waits for, never the question task (also "
                "U-037-047); if only the question task has a task waiting on it, first ask Chat to make one agent task "
                "wait for another. Then ask Chat 'what is blocking this project?', and ask to make the waiting task stop "
                "waiting.")
chk_try(lambda: (I["R5c-11"]["method"].count(R511_SRC_NEW) == 1), 'fix20 start: I["R5c-11"]["method"].count(R511_SRC_NEW) == 1')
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
chk_try(lambda: (I["R5c-17"]["method"].count(R517_ADD) == 1), 'fix20 start: I["R5c-17"]["method"].count(R517_ADD) == 1')
R511_NEW_PARA = [x for x in I["R5c-11"]["method"].split("\n\n") if x.startswith("On fr-4 it runs in the small local-folder")]
R517_NEW_PARA = [x for x in I["R5c-17"]["method"].split("\n\n") if x.startswith("On fr-4 it runs in the small local-folder")]
chk_try(lambda: (len(R511_NEW_PARA) == 1 and len(R517_NEW_PARA) == 1), 'fix20 start: len(R511_NEW_PARA) == 1 and len(R517_NEW_PARA) == 1')
R511_NEW_PARA, R517_NEW_PARA = "\n\n" + R511_NEW_PARA[0], "\n\n" + R517_NEW_PARA[0]
R511_ROW = "'What is blocking this project?' names the chain and can lift a wait"
FB_LIST = "; ".join(fb_render(e) for e in FB["not_tried"])
FB_THERE = "; ".join(fb_render(e) for e in FB["runs_there"])
chk_try(lambda: (I["R2-05"]["method"].count("recorded as not tried there, not passed: " + FB_LIST + " (the last one because") == 1), 'fix20 start: I["R2-05"]["method"].count("recorded as not tried there, not passed: " + FB_LIST + " (the ')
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
chk_try(lambda: (NO_WAITS == NO["waits"] and sorted(NO_ANYWAY) == sorted(NO["runs_anyway"]) \
    and len(NO_ANYWAY) == len(NO["runs_anyway"])), 'fix20 start: NO_WAITS == NO["waits"] and sorted(NO_ANYWAY) == sorted(NO["runs_anyway"]) \\ and len(NO_AN')
# check 18: if_no.runs_anyway keeps the R6 order it had before check 17 moved R6-W16b (same members)
chk_try(lambda: ((len(NO_WAITS), len(NO_ANYWAY)) == (36, 47)), 'fix20 start: (len(NO_WAITS), len(NO_ANYWAY)) == (36, 47)')
MODEL_BEFORE = {x: model_call(x) for x in SCOPE}
NOMODEL_FR4 = [x for x in SCOPE if profile_of(x) == "/home/frp/fr-4" and not model_call(x)]
ANY_IDS = [e["item"] for e in FB["runs_anyway"]]
chk_try(lambda: (ANY_IDS == NOMODEL_FR4 == ["R2-07", "R5c-16", "R5c-19", "R5c-20"]), 'fix20 start: ANY_IDS == NOMODEL_FR4 == ["R2-07", "R5c-16", "R5c-19", "R5c-20"]')
chk_try(lambda: (FB["runs_anyway"][1] == R516_ANY), 'fix20 start: FB["runs_anyway"][1] == R516_ANY')
ANY_LATER = [x for x in ANY_IDS if x != "R2-07"]
NO_HELD_NC = [x for x in t["never_cut_ids"] if x in NO_WAITS]
chk_try(lambda: (NO_HELD_NC == ["R3b-00", "R3b-01", "R3b-04", "R3b-05", "R3b-06", "R3b-08", "R4-01", "R4-02"]), 'fix20 start: NO_HELD_NC == ["R3b-00", "R3b-01", "R3b-04", "R3b-05", "R3b-06", "R3b-08", "R4-01", "R4-02')
S2_ANY_NEW = ("Whatever he answers, %s run on fr-4 (they make no model call, and a reached cap stops only model calls; "
              "totals.fallback_if_asked.runs_anyway);" % and_list(ANY_IDS))
chk_try(lambda: (S2_ANY_NEW in RUNS["R2"]["stops"][2]), 'fix20 start: S2_ANY_NEW in RUNS["R2"]["stops"][2]')
W0 = [x for x in NO["waits"] if not I[x]["cost_usd"]]
chk_try(lambda: (W0 == ["R5c-21"]), 'fix20 start: W0 == ["R5c-21"]')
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
chk_try(lambda: (NO["plain"] == IF_NO_PLAIN), 'fix20 start: NO["plain"] == IF_NO_PLAIN')
NOT_RECHECKED = ("a fix whose real-model re-run cannot run before the hand-over (its profile's cap cannot be raised) is "
                 "reported as not re-checked")
R205_YES = (" After a yes, R7-02's real-model re-runs of items that ran on fr-4c run there; re-runs that need a model "
            "call on fr-4 wait for fr-4's raise, tried again after each fix, and " + NOT_RECHECKED
            + " (totals.fallback_if_asked.if_yes).")
chk_try(lambda: (I["R2-05"]["method"].count(R205_YES) == 1), 'fix20 start: I["R2-05"]["method"].count(R205_YES) == 1')
WAITS_CONFIRMED = "person B waits until the right is confirmed"
RAISE_BACK = ("then the cap raised back to what it was before the lowering (on the route (i) profile, CHF 40 less fr-4's "
              "month spend, ledger backstop 1; on fr-4, CHF 40).")
chk_try(lambda: (I["R2-06"]["method"].count(RAISE_BACK) == 1), 'fix20 start: I["R2-06"]["method"].count(RAISE_BACK) == 1')
# K8 (check 16): the optional in-app checks count what is still to come on fr-4 (unchanged; checked again at the end)
OPT_FR4 = [x for x in SCOPE if I[x]["optional"] and profile_of(x) == "/home/frp/fr-4" and model_call(x)]
chk_try(lambda: (OPT_FR4 == ["R3b-07", "R4-07"]), 'fix20 start: OPT_FR4 == ["R3b-07", "R4-07"]')
OPT_STOP = {x: half_up(Decimal(str(I[x]["cost_usd"])) * Decimal("1.5")) for x in OPT_FR4}
OPT_STOP_CHF = {x: half_up(OPT_STOP[x] / USD_PER_CHF) for x in OPT_FR4}
chk_try(lambda: ((OPT_STOP, OPT_STOP_CHF) == ({"R3b-07": 4.13, "R4-07": 0.15}, {"R3b-07": 3.3, "R4-07": 0.12})), 'fix20 start: (OPT_STOP, OPT_STOP_CHF) == ({"R3b-07": 4.13, "R4-07": 0.15}, {"R3b-07": 3.3, "R4-07": 0.1')
INAPP = ["R1", "R2", "R3b", "R4", "R5c"]
inapp_hi = round(sum(hi_of(RUNS[r_]["usd_range"]) for r_ in INAPP), 2)
pb_hi = round(hi_of(I["R6-22"]["cost_range"]) / 2, 2)
r256_hi = round(hi_of(I["R2-05"]["cost_range"]) + hi_of(I["R2-06"]["cost_range"]), 2)
fr4_i_hi, fr4_ii_hi = round(inapp_hi - pb_hi - r256_hi, 2), round(inapp_hi - pb_hi, 2)
fr4_i_chf, fr4_ii_chf = half_up(fr4_i_hi / USD_PER_CHF), half_up(fr4_ii_hi / USD_PER_CHF)
chk_try(lambda: ((inapp_hi, pb_hi, r256_hi, fr4_i_hi, fr4_ii_hi, fr4_i_chf, fr4_ii_chf) == (49.1, 1.0, 2.1, 46.0, 48.1, 36.8, 38.48)), 'fix20 start: (inapp_hi, pb_hi, r256_hi, fr4_i_hi, fr4_ii_hi, fr4_i_chf, fr4_ii_chf) == (49.1, 1.0, 2.1,')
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
    chk_try(lambda: ((START_RULE % (OPT_STOP[x], OPT_STOP_CHF[x])) in I[x]["method"]), 'fix20 start: (START_RULE % (OPT_STOP[x], OPT_STOP_CHF[x])) in I[x]["method"]')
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
chk_try(lambda: (RISK_NEW in t["risks"][0] and RISK_OLD not in t["risks"][0]), 'fix20 start: RISK_NEW in t["risks"][0] and RISK_OLD not in t["risks"][0]')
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
chk_try(lambda: (M016_CHOICE_NEW in I["R0-16"]["method"] and M016_JOIN in I["R0-16"]["method"]), 'fix20 start: M016_CHOICE_NEW in I["R0-16"]["method"] and M016_JOIN in I["R0-16"]["method"]')
K9_WORDS = p["verification"]["v4_fix16"]["k9_words"]
FIX016 = p["pre_step4_fixes"][2]
FIX010 = p["pre_step4_fixes"][0]
chk_try(lambda: (FIX016["id"] == "R0-16" and FIX010["id"] == "R0-10"), 'fix20 start: FIX016["id"] == "R0-16" and FIX010["id"] == "R0-10"')
ROW80 = row("At 80% of a cap or budget, no new task starts and the app says so")
ROW80_BEFORE = (ROW80["status"], list(ROW80["items"]), ROW80["must_run"], ROW80["platforms"], ROW80["area"])
chk_try(lambda: (ROW80_BEFORE == ("tested", ["R0-16", "R2-04", "R6-W16b"], True, "Linux and Windows", "Money and limits")), 'fix20 start: ROW80_BEFORE == ("tested", ["R0-16", "R2-04", "R6-W16b"], True, "Linux and Windows", "Mone')
ROW516 = row("One repository is one project; 'open it' switches to the existing project")
ROW516_BEFORE = (ROW516["status"], list(ROW516["items"]), ROW516["must_run"], ROW516["platforms"], ROW516["area"])
chk_try(lambda: (ROW516_BEFORE == ("tested", ["R5b-03", "R5c-16"], False, "Linux", "Projects and plans")), 'fix20 start: ROW516_BEFORE == ("tested", ["R5b-03", "R5c-16"], False, "Linux", "Projects and plans")')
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
chk_try(lambda: (I["R0-06"]["method"].count(R006_ADD) == 1), 'fix20 start: I["R0-06"]["method"].count(R006_ADD) == 1')
R622_UNSURE_OLD = ("Whether the second account can write to forerunner-sandbox (read at the gate, readiness step 0); if "
                   "the read says no or cannot be made, " + WAITS_CONFIRMED + ".")
R622_UNSURE_NEW = R622_UNSURE_OLD + " " + PUSH_WEB
T402, T518 = ttl("R4-02"), ttl("R5c-18")
chk_try(lambda: (T402 == "Sandboxed coder meets read-only git history and carries on without it"), 'fix20 start: T402 == "Sandboxed coder meets read-only git history and carries on without it"')
chk_try(lambda: (T518 == "Older fixes rechecked: conflict card, chat autonomy, extension panel, summary card, Updates"), 'fix20 start: T518 == "Older fixes rechecked: conflict card, chat autonomy, extension panel, summary car')
Q2_NEW = {"R4-02": 'the steps of "%s" that run in your test repository' % T402,
          "R5c-18": 'the conflict card of "%s"' % T518}
Q2_OLD = {"R4-02": "the sandbox lab's steps in your test repository", "R5c-18": "the conflict card"}
Q2_PARTS = [e["plain"] for e in FB["not_tried"] if e.get("only_with") == "Q2"]
chk_try(lambda: (Q2_PARTS == [Q2_NEW["R4-02"], Q2_NEW["R5c-18"]]), 'fix20 start: Q2_PARTS == [Q2_NEW["R4-02"], Q2_NEW["R5c-18"]]')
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
chk_try(lambda: (set(R6_ORDER_OLD) == set(R6_ORDER_NEW) and R6_ORDER_OLD != R6_ORDER_NEW), 'fix20 start: set(R6_ORDER_OLD) == set(R6_ORDER_NEW) and R6_ORDER_OLD != R6_ORDER_NEW')
# check 19: fix17's state checks that check 18 changed (CHOSEN, NO_80 in R6-W16b's bar, R6's stop 4, R0-10's status,
# R0-16's 'accepted' words and source, revise changes[4] and R0-16's why) are checked below, in their check 18 form, by
# fix18's mutation code run in check-only mode; the rest still hold as fix17 left them
for x_ in ("R2-05", "R6-W16b"):
    chk_try(lambda: (CHOSEN_OLD not in I[x_]["method"]), 'fix20 start: CHOSEN_OLD not in I[x_]["method"]')
chk_try(lambda: (NO_80 in I["R2-05"]["bar"]), 'fix20 start: NO_80 in I["R2-05"]["bar"]')
chk_try(lambda: (R703_NEW_2 in R703_NEW), 'fix20 start: R703_NEW_2 in R703_NEW')
chk_try(lambda: (R516_STEP_NEW in R516["method"] and R516_NOMODEL_NEW in R516["method"] and R516["bar"] == R516_BAR_NEW), 'fix20 start: R516_STEP_NEW in R516["method"] and R516_NOMODEL_NEW in R516["method"] and R516["bar"] == ')
chk_try(lambda: ((L["R5c-16"]["how"], L["R5c-16"]["pass"]) == (R516_HOW, R516_PASS) and ROW516["how"] == ROW516_HOW), 'fix20 start: (L["R5c-16"]["how"], L["R5c-16"]["pass"]) == (R516_HOW, R516_PASS) and ROW516["how"] == RO')
chk_try(lambda: (YES_FIRST in FB["if_yes"]["rule"] and R205_HAND_NEW in m205_["method"] and R205_RAISE_NEW in m205_["method"]), 'fix20 start: YES_FIRST in FB["if_yes"]["rule"] and R205_HAND_NEW in m205_["method"] and R205_RAISE_NEW ')
# check 20: ROW80's how (N8) and R3a-02's gate sentence (N4) were changed by check 19; fix19's code, run below in
# check-only mode, checks their check 19 form
chk_try(lambda: (R204_READY in I["R2-04"]["method"] and ROUTE_I_206 in R206["method"]), 'fix20 start: R204_READY in I["R2-04"]["method"] and ROUTE_I_206 in R206["method"]')
chk_try(lambda: (PUSH_WEB in I["R0-06"]["method"] and I["R6-22"]["unsure"].startswith(R622_UNSURE_NEW) and L["R4-02"]["how"] == R402_HOW), 'fix20 start: PUSH_WEB in I["R0-06"]["method"] and I["R6-22"]["unsure"].startswith(R622_UNSURE_NEW) and ')
chk_try(lambda: (("one chat answer and one small task stay far below it." + SUB76) in I["R5c-23"]["unsure"]), 'fix20 start: ("one chat answer and one small task stay far below it." + SUB76) in I["R5c-23"]["unsure"]')
chk_try(lambda: (REV4_ROUTE_NEW in rev["changes"][4]), 'fix20 start: REV4_ROUTE_NEW in rev["changes"][4]')

# =====================================================================================================================
# check 18: the code read for this round (read-only, in the worktree wt-s4-join, branch merge/s4-prestep4; no git)
# =====================================================================================================================
# check 21: fix20's start-state checks (fix19's output), run on fix20's output: only R2-05's bar changed (O5 (b))
GONE_START21 = ['fix20 start: NO_80 in I["R2-05"]["bar"]']
# check 22: fix20's start-state checks, run on fix21's output: the same one as on fix20's output (O5 (b))
# check 23: fix20's start-state checks, run on fix22's output: check 21's one, plus the one check 22 changed (Q4:
# R2-05's raise sentence gained the one rule)
GONE_START22 = GONE_START21 + ['fix20 start: YES_FIRST in FB["if_yes"]["rule"] and R205_HAND_NEW in m205_["method"] and R205_RAISE_NEW ']
# check 24: fix20's start-state checks, run on fix23's output: the same two as on fix22's output
GONE_START23 = list(GONE_START22)
# check 25: fix20's start-state checks, run on fix24's output: the same two as on fix22's and fix23's output
GONE_START24 = list(GONE_START23)
# check 26: fix20's start-state checks, run on fix25's output: the same two as on fix22's to fix24's output
GONE_START25 = list(GONE_START24)
# check 27: fix20's start-state checks, run on fix26's output: the same two as on fix22's to fix25's output
GONE_START26 = list(GONE_START25)
# check 28: fix20's start-state checks, run on fix27's output: the same two as on fix22's to fix26's output
GONE_START27 = list(GONE_START26)
assert chk_gone == GONE_START27, chk_gone
chk_gone.clear()
# check 19: from here to the recompute, fix18's mutations run in check-only mode (see rep_chk)
rep, setv, setl, repl, page_rep = rep_chk, setv_chk, setl_chk, repl_chk, page_rep_chk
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
chk_ok(SUB_WORDS18 != SUB_WORDS, 'fix18 assert: SUB_WORDS18 != SUB_WORDS')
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
    chk_ok(gone_ not in json.dumps(R016), 'fix18 assert: gone_ not in json.dumps(R016)')
R010_STATUS18 = R010_STATUS.replace("Status (check 17)", "Status (check 18)").replace(
    "commit 1eb7b36c; joined in R0-17)", "commit 1eb7b36c; being joined and checked now in R0-17)")
chk_ok(R010_STATUS18.count("check 18") == 1 and "being joined and checked now in R0-17)" in R010_STATUS18, "fix18 assert: R010_STATUS18.count('check 18') == 1 and 'being joined and checked now")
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
# check 20: check 19 (N7) replaced R015_STATUS and R017_STATUS by their check 19 forms (checked with fix19's code below)
chk_ok("\n\nNormal development work under AGENTS.md" in I["R0-15"]["method"] and R015_STATUS not in I["R0-15"]["method"], "fix18 assert: 'nnNormal development work under AGENTS.md' in I['R0-15']['method'] ")
R017_STATUS = "Status (check 18): being joined and checked now (branch merge/s4-prestep4, worktree wt-s4-join).\n\n"
chk_ok("\n\n(1) Join R0-10, R0-15 and R0-16" in I["R0-17"]["method"] and R017_STATUS not in I["R0-17"]["method"], "fix18 assert: 'nn(1) Join R0-10, R0-15 and R0-16' in I['R0-17']['method'] and R017")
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
chk_ok((FIX015["id"], FIX017["id"]) == ("R0-15", "R0-17"), "fix18 assert: (FIX015['id'], FIX017['id']) == ('R0-15', 'R0-17')")
rep(FIX015, "why", "only on forerunner-sandbox.", "only on forerunner-sandbox. The fix is done and accepted by an "
    "independent review (U-115) and is being joined and checked now in R0-17.", "pre_step4_fixes[R0-15]")
rep(FIX016, "why", "The fix (branch fix/s4-eighty, accepted by an independent review, joined in R0-17) stops new tasks",
    "The fix (branch fix/s4-eighty) is done and accepted by an independent review and is being joined and checked now "
    "in R0-17; it stops new tasks", "pre_step4_fixes[R0-16]")
rep(FIX017, "why", "the build Linux tested.", "the build Linux tested. Status: being joined and checked now (branch "
    "merge/s4-prestep4).", "pre_step4_fixes[R0-17]")
chk_ok("done and accepted by an independent review" in FIX010["why"], "fix18 assert: 'done and accepted by an independent review' in FIX010['why']")
for f_ in (FIX015, FIX016):
    setv(f_, "kind", "product fix; joined in R0-17", "product fix; being joined in R0-17", f"pre_step4_fixes[{f_['id']}]")
for f_ in p["pre_step4_fixes"]:  # check 19: in place
    chk_ok(f_["status"] == FIX_STATUS[f_["id"]], "fix18 assert: f_['status'] == FIX_STATUS[f_['id']]")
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
    chk_ok(s_ in PF[x_]["why"].replace("This is being", "being"), "fix18 assert: s_ in PF[x_]['why'].replace('This is being', 'being')")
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
chk_ok(REV4_NEW18 != REV4_NEW and REV_R016_WHY_NEW18 != REV_R016_WHY_NEW, 'fix18 assert: REV4_NEW18 != REV4_NEW and REV_R016_WHY_NEW18 != REV_R016_WHY_NEW')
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
chk_ok(rev == rev_raw and json.dumps(rev).isascii(), 'fix18 assert: rev == rev_raw and json.dumps(rev).isascii()')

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
    chk_ok("(R2-04 judges those words)" in I[x_]["bar"], "fix18 assert: '(R2-04 judges those words)' in I[x_]['bar']")
chk_ok("the words say why" in ROW80["how"], "fix18 assert: 'the words say why' in ROW80['how']")  # true now in both outcomes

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
chk_ok("Windows: no new task starts" in ROW80["how"], "fix18 assert: 'Windows: no new task starts' in ROW80['how']")  # kept: the Start does not disturb the paused task (M2_CODE)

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
chk_ok(ttl("R6-W02") == "Key and token kept in Windows Credential Manager, working after restart", "fix18 assert: ttl('R6-W02') == 'Key and token kept in Windows Credential Manager, wo")
BEFORE_W16B = ('First you type the Claude API key and the test token in setup on your PC: the first step of "'
               + ttl("R6-W02") + '", further down.')
chk_ok(pr["before_check"] == {"R6-W16b": BEFORE_W16B}, "fix18 assert: pr['before_check'] == {'R6-W16b': BEFORE_W16B}")  # check 19: in place
written.append(("owner plain-runs.before_check[R6-W16b]", BEFORE_W16B, 35))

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
chk_ok(len(p["windows"]["facts"]) == 8 and p["windows"]["facts"][7] == FACT7, "fix18 assert: len(p['windows']['facts']) == 8 and p['windows']['facts'][7] == FACT7")  # check 19: in place
Q1_ADD = " If a Windows fix is needed, re-checking it needs a second, shorter window at the PC."
chk_ok(Q["Q1"]["why"].endswith(Q1_ADD), "fix18 assert: Q['Q1']['why'].endswith(Q1_ADD)")
chk_ok(PQ["Q1"]["why"].endswith("and 5–7 hours for all of them. If a Windows fix is needed, re-checking it needs a "
                                 "second, shorter window at your PC."), "fix18 assert: PQ['Q1']['why'].endswith('and 5–7 hours for all of them. If a Windows ")
written.append(("owner Q1.why", PQ["Q1"]["why"], None))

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
chk_ok(RUNS["R2"]["stops"][2].endswith("(totals.fallback_if_asked.if_no)." + R2_STOP_I), "fix18 assert: RUNS['R2']['stops'][2].endswith('(totals.fallback_if_asked.if_no).' + ")  # check 19: in place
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
chk_ok(R3A_LIVE8 in R010["method"] and "R3a-01 starts from the R0-10 commit; R3a-02 and R3a-03 also need the live-8 " \
    "files, branch fix/s4-live8, after their dry run and review" in t["calendar"], "fix18 assert: R3A_LIVE8 in R010['method'] and 'R3a-01 starts from the R0-10 commit; ")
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
chk_ok("run on the spare test profile for the checks that ran there" in FB["if_yes"]["plain"], "fix18 assert: 'run on the spare test profile for the checks that ran there' in FB['i")  # check 19: in place
setv(FB["if_yes"], "plain", FB["if_yes"]["plain"], IF_YES_PLAIN_NEW, "totals.fallback_if_asked.if_yes", owner=True)
PQ4_ANSWER_NEW = PQ["Q4"]["answer"].replace(
    "I use it on a fresh test profile here on Linux, and you paste",
    "I use it here on Linux on the subscription test profile, a new one with only this token, and you paste")
chk_ok("I use it here on Linux on the subscription test profile, a new one with only this token, and you paste" in PQ["Q4"]["answer"], "fix18 assert: 'I use it here on Linux on the subscription test profile, a new one wi")  # check 19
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
chk_ok([(e["item"], e["only_with"]) for e in NC_Q] == [("R4-02", "Q2")], "fix18 assert: [(e['item'], e['only_with']) for e in NC_Q] == [('R4-02', 'Q2')]")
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
chk_ok(FIX_DONE_H == 12.0 and t["hours_fixes"] == 14.5, "fix18 assert: FIX_DONE_H == 12.0 and t['hours_fixes'] == 14.5")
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
chk_ok(NO_ANYWAY == NO["runs_anyway"], "fix18 assert: NO_ANYWAY == NO['runs_anyway']")  # check 19: in place (check 18 put it in the rule's order)
setv(NO, "runs_anyway", list(NO["runs_anyway"]), list(NO_ANYWAY), "totals.fallback_if_asked.if_no")

# ---- M11: R2-04's first budget line in the words a fixed pattern understands (no model call; the old words went to
# the model: packages/commands/src/intent.ts:1088-1115, packages/runtime/src/conversation/agent.ts:1625-1638)
rep(I["R2-04"], "method", "Chat: 'set this project's budget to CHF 0.30' -> Yes.",
    "Chat: 'set the project budget to 0.30 CHF' -> Yes (a fixed pattern, so no model call).", "items[R2-04]")

# check 19: end of fix18's mutations in check-only mode; the real helpers are back for N1-N12
assert len(checked18) > 100, len(checked18)
SUPERSEDED_BY_19 = [  # check 18 texts that check 19 replaced (N1-N4, N7, N8): checked in their check 19 form below
    'items[R0-16].feature', 'items[R0-16].why_at_risk', 'items[R0-16].method', 'items[R0-10].method',
    'items[R0-10].method', 'runs[R3a].setup', 'totals.calendar', 'totals.calendar', 'totals.calendar',
    'pre_step4_fixes[R0-15].why', 'pre_step4_fixes[R0-16].why', 'pre_step4_fixes[R0-17].why',
    'pre_step4_fixes[R0-15].kind', 'pre_step4_fixes[R0-16].kind', "fix18 assert: f_['status'] == FIX_STATUS[f_['id']]",
    "fix18 assert: f_['status'] == FIX_STATUS[f_['id']]", 'owner plain-fixes[R0-10].why',
    'owner plain-fixes[R0-17].why', "fix18 assert: s_ in PF[x_]['why'].replace('This is being', 'being')",
    "fix18 assert: s_ in PF[x_]['why'].replace('This is being', 'being')", 'owner R0-10.how', 'owner R0-17.how',
    'owner/revise-summary.json changes[4]', 'owner/revise-summary.json pre_step4_fixes[R0-16].why',
    'owner/revise-summary.json pre_step4_fixes[R0-15].why', 'owner/revise-summary.json pre_step4_fixes[R0-17].why',
    'owner/revise-summary.raw.json changes[4]', 'owner/revise-summary.raw.json pre_step4_fixes[R0-16].why',
    'owner/revise-summary.raw.json pre_step4_fixes[R0-15].why',
    'owner/revise-summary.raw.json pre_step4_fixes[R0-17].why', 'items[R2-04].method', 'items[R2-04].bar',
    'items[R2-04].unsure', 'items[R2-04].evidence', 'owner R2-04.how', 'items[R6-W16b].method', 'items[R6-W16b].bar',
    'items[R6-W16b].evidence', 'owner R6-W16b.how', 'runs[R2].setup', 'runs[R2].stops[2]', 'items[R2-05].method',
    "fix18 assert: R3A_LIVE8 in R010['method'] and 'R3a-01 starts from the R0-10 commit; ", 'gen_page.py (M10e)',
    "fix18 assert: FIX_DONE_H == 12.0 and t['hours_fixes'] == 14.5", 'owner Q10.question', 'questions[Q10].question',
    'gen_page.py (M10h header)',
]
# check 21: on fix20's output, besides check 19's replacements, check 20 replaced these check 18 texts (O1, O5 (b))
GONE18_BY_20 = ["fix18 assert: '(R2-04 judges those words)' in I[x_]['bar']",
                "fix18 assert: '(R2-04 judges those words)' in I[x_]['bar']", 'owner R6-W16b.pass',
                "fix18 assert: 'Windows: no new task starts' in ROW80['how']"]
# check 22: on fix21's output, besides check 19's and check 20's replacements, check 21 replaced these check 18 texts
# (P5: R2-04's owner pass and the 80% row)
GONE18_BY_21 = ['owner R2-04.pass', "fix18 assert: 'the words say why' in ROW80['how']"]
# check 23: on fix22's output, besides the replacements of checks 19 to 21, check 22 replaced these check 18 texts
# (Q4: R6's stop on a refused raise, the Windows fact and the page's money rule)
GONE18_BY_22 = ['runs[R6].stops[4]', "fix18 assert: len(p['windows']['facts']) == 8 and p['windows']['facts'][7] == FACT7",
                'gen_page.py (M5 M6 win_line)']
# check 24: on fix23's output, check 23 replaced no further check 18 text
GONE18_BY_23 = []
# check 25: on fix24's output, check 24 replaced the page's Windows never-cut line (T8)
GONE18_BY_24 = ['gen_page.py (M7 win_nc_line)']
# check 26: on fix25's output, check 25 replaced R6-W02's two findstr commands (U3: the pattern file)
GONE18_BY_25 = ['items[R6-W02].method']
# check 27: check 26 replaced no further check 18 text
GONE18_BY_26 = []
# check 28: fix18's code on fix27's output: the subscription row's how (W4 plan[3] replaced check 18's text)
GONE18_BY_27 = ['owner coverage.rows[subscription].how']
assert sorted(chk_gone) == sorted(SUPERSEDED_BY_19 + GONE18_BY_20 + GONE18_BY_21 + GONE18_BY_22 + GONE18_BY_23
                                  + GONE18_BY_24 + GONE18_BY_25 + GONE18_BY_26 + GONE18_BY_27), chk_gone
chk_gone.clear()
N_CHECKED18 = len(checked18)
# =====================================================================================================================
# check 19: N1-N12 (check 20: run in check-only mode on fix19's output; every one must hold)
# =====================================================================================================================
B19 = "R0-17's build 037648c9"
JOINED19 = "joined in " + B19
DONE_PHRASE = "all done or being joined before the runs"

# ---- N7: fix statuses (R0-17 done and installed; R0-10's live-8 and live-9 accepted and being joined)
FIX_STATUS19 = {"R0-10": "done; the two added test kits are accepted by an independent review and a recheck and are "
                         "being joined",
                "R0-15": "done and accepted by an independent review", "R0-16": "done and accepted by an independent review",
                "R0-17": "done: pushed, checked on Linux and Windows and installed here"}
for x_ in ("R0-10", "R0-17"):
    f_ = {f["id"]: f for f in p["pre_step4_fixes"]}[x_]
    setv(f_, "status", FIX_STATUS[x_], FIX_STATUS19[x_], f"pre_step4_fixes[{x_}]")
chk_try(lambda: ({f_["id"]: f_["status"] for f_ in p["pre_step4_fixes"]} == FIX_STATUS19), 'fix19 assert: {f_["id"]: f_["status"] for f_ in p["pre_step4_fixes"]} == FIX_STATUS19')
rep(FIX010, "why", "The count fix is done and accepted by an independent review (calibrationSets(), commit 1eb7b36c); "
    "live-8 for R3a-02 and R3a-03 (and optionally live-9 for R3a-06) is a separate free test-only change (branch "
    "fix/s4-live8), built and dry-run offline before the tokens; without it R3a-02 and R3a-03 are recorded as not tried.",
    "The count fix is done and accepted by an independent review (calibrationSets(), commit 1eb7b36c) and " + JOINED19
    + "; live-8 for R3a-02 and R3a-03 and live-9 for R3a-06 are a separate free test-only change (branch fix/s4-live8), "
    "dry-run offline and accepted by an independent review and a recheck, and are being joined (branch merge/s4-live8); "
    "without live-8, R3a-02 and R3a-03 are recorded as not tried.", "pre_step4_fixes[R0-10]")
rep(FIX015, "why", "The fix is done and accepted by an independent review (U-115) and is being joined and checked now in "
    "R0-17.", "The fix is done and accepted by an independent review (U-115) and is " + JOINED19 + ".",
    "pre_step4_fixes[R0-15]")
rep(FIX016, "why", "is done and accepted by an independent review and is being joined and checked now in R0-17; it stops "
    "new tasks", "is done and accepted by an independent review and is " + JOINED19 + "; it stops new tasks",
    "pre_step4_fixes[R0-16]")
rep(FIX017, "why", "Status: being joined and checked now (branch merge/s4-prestep4).",
    "Status: done: pushed as 037648c9 (branch merge/s4-prestep4), CI run 50743590269 and Desktop app run 50743590258 "
    "green on Linux and Windows, and installed here on Linux.", "pre_step4_fixes[R0-17]")
for f_ in (FIX015, FIX016):
    setv(f_, "kind", "product fix; being joined in R0-17", "product fix; joined in R0-17 (037648c9)",
         f"pre_step4_fixes[{f_['id']}]")
rep(PF["R0-10"], "why", "The count fix is done and accepted by an independent review. The reviewer-skill checks are a "
    "separate free test change, tried offline before your tokens; if they are not ready, those two checks are reported "
    "as not tried.", "The count fix is done and joined with the other fixes. The reviewer-skill checks and the coder's "
    "standard-task check come from two added test kits, tried offline before your tokens. Status: "
    + FIX_STATUS19["R0-10"] + ". If they are not ready in time, the two reviewer-skill checks are reported as not tried.",
    "owner plain-fixes[R0-10]", owner=True)
rep(PF["R0-17"], "why", "This is being joined and checked now.", "This is " + FIX_STATUS19["R0-17"] + ".",
    "owner plain-fixes[R0-17]", owner=True)
for x_, s_ in FIX_STATUS19.items():
    chk_try(lambda: (s_ in PF[x_]["why"]), 'fix19 assert: s_ in PF[x_]["why"]')  # gen_page.py asserts each card says its status verbatim
L010_HOW19 = ("Done before any paid run: the kit's count fix (20 coder tasks, 40 in all) is joined; the reviewer-skill "
              "checks, tried offline, are accepted by an independent review and a recheck, and being joined.")
setv(L["R0-10"], "how", "Code work before any paid run: the kit's count fix (20 coder tasks, 40 in all) is done and "
     "accepted by an independent review; the reviewer-skill checks are built and tried offline.", L010_HOW19,
     "owner R0-10", 35, owner=True)
L017_HOW19 = ("Done: the three fixes together, every test suite, GitHub's automatic checks and the app build all passed; "
              "that build is installed on Linux, and Windows installs the same build.")
setv(L["R0-17"], "how", "Being joined and checked now: the three fixes together, every test suite, then GitHub's "
     "automatic checks and the app build; then that build is installed on Linux, and Windows installs the same build.",
     L017_HOW19, "owner R0-17", 35, owner=True)
R010_STATUS19 = (
    "Status (check 19): the live-3 count fix is done and accepted by an independent review (calibrationSets() in "
    "tests/live/src/calibration-sets.ts, commit 1eb7b36c) and " + JOINED19 + ". It covers only the live-3 counts. live-8 "
    "for R3a-02 and R3a-03 and live-9 for R3a-06's primary route are done as a separate free test-only change (branch "
    "fix/s4-live8), each with an offline dry run that makes no model call, accepted by an independent review and a "
    "recheck, and being joined (branch merge/s4-live8, onto the work branch once pushed). R3a-02 and R3a-03 run only "
    "once live-8 is on the work branch; otherwise they are recorded as not tried. If live-9 is not there, or the "
    "container sandbox cannot run, R3a-06 uses its fallback (the CLI watch). R0-10 stays firm and never cut, at USD 0.\n\n")
rep(R010, "method", R010_STATUS18, R010_STATUS19, "items[R0-10]")
rep(R010, "method", "both are done and accepted by an independent review and are being joined and checked now in R0-17.",
    "both are done and accepted by an independent review and are " + JOINED19 + ".", "items[R0-10]")
R015_STATUS19 = ("Status (check 19): done and accepted by an independent review; " + JOINED19 + " (branch "
                 "merge/s4-prestep4; U-115 at docs/status/UPDATE-LOG.md:138 there).\n\n")
rep(I["R0-15"], "method", R015_STATUS, R015_STATUS19, "items[R0-15]")
R017_STATUS19 = ("Status (check 19): done: joined on branch merge/s4-prestep4, pushed as 037648c9 (CI run 50743590269 "
                 "and Desktop app run 50743590258 green on Linux and Windows) and installed here on Linux on 21 Dec, smoke "
                 "check passed (R0-02).\n\n")
rep(I["R0-17"], "method", R017_STATUS, R017_STATUS19, "items[R0-17]")
rep(R016, "feature", "(the fix is done and accepted by an independent review, and is being joined and checked now in "
    "R0-17)", "(the fix is done and accepted by an independent review, and " + JOINED19 + ")", "items[R0-16]")
rep(R016, "why_at_risk", "done and accepted by an independent review, and being joined and checked now in R0-17 (its "
    "UPDATE-LOG", "done and accepted by an independent review, and " + JOINED19 + " (its UPDATE-LOG", "items[R0-16]")
M016_HEAD19 = M016_HEAD.replace("being joined and checked now in R0-17 on branch merge/s4-prestep4, worktree wt-s4-join",
                                "joined in R0-17 on branch merge/s4-prestep4 (pushed as 037648c9), worktree wt-s4-join")
chk_try(lambda: (M016_HEAD19 != M016_HEAD), 'fix19 assert: M016_HEAD19 != M016_HEAD')
rep(R016, "method", M016_HEAD, M016_HEAD19, "items[R0-16]")
rep(RUNS["R3a"], "setup", "(the live-3 counts: commit 1eb7b36c, done and accepted by an independent review, being joined "
    "and checked now in R0-17)", "(the live-3 counts: commit 1eb7b36c, done, accepted and " + JOINED19 + ")", "runs[R3a]")
rep(t, "calendar", "R0-10 (the live-3 fix, done and accepted by an independent review; then live-8, and live-9 if it "
    "fits, as a separate free test-only change with offline dry runs; about 2 h in all) first;",
    "R0-10 (done: the live-3 fix, " + JOINED19 + "; live-8 and live-9, a separate free test-only change with offline dry "
    "runs, accepted by an independent review and a recheck and being joined; about 2 h in all);", "totals")
rep(t, "calendar", "R0's free steps on a08c9618 (Desktop app run 50646573290: install,",
    "R0's free steps on 037648c9 (Desktop app run 50743590258: install,", "totals")
rep(t, "calendar", "R0-15 (repoRefOf) and R0-16 (the 80% line), done red first and accepted by an independent review, "
    "being joined with R0-10 and checked now (R0-17: every suite, push, CI and the Desktop app run), then R0-17 installs "
    "that build here (identity check, ids.json).", "R0-15 (repoRefOf) and R0-16 (the 80% line), done red first and "
    "accepted by an independent review, joined with R0-10 in " + B19 + " (every suite, push, CI and the Desktop app run "
    "green on Linux and Windows), installed here (identity check, ids.json).", "totals")
rep(t, "calendar", "R3a (R3a-01 starts from the R0-10 commit; R3a-02 and R3a-03 also need the live-8 files, branch "
    "fix/s4-live8, after their dry run and review) and R1", "R3a (R3a-01 on the joined R0-10 fix; R3a-02, R3a-03 and "
    "R3a-06's primary route on the live-8 and live-9 files, accepted by an independent review and a recheck, once "
    "merge/s4-live8 is pushed; R3a-06 first starts a private Docker daemon with the runner image) and R1", "totals")
rep(t, "calendar", "If R0-17 is not green by paid day 2, R5a and R5b (benches without the test token) go ahead and every "
    "run on fr-4 that meets a fix waits. ", "", "totals")
rep(Q["Q10"], "question", "(about 44.75 h of runs and 14.5 h of fixes before the runs that need them, 12 h of them already "
    "done: R0-10, R0-15 and R0-16; R0-17's 2.5 h is in progress)", "(about 44.75 h of runs and 14.5 h of fixes, "
    + DONE_PHRASE + ": R0-15, R0-16 and R0-17 done; R0-10 done, its live-8 and live-9 files accepted and being joined)",
    "questions[Q10]")
rep(PQ["Q10"], "question", "about 44.75 hours of runs and 14.5 hours of fixes first, 12 hours of them already done, plus",
    "about 44.75 hours of runs and 14.5 hours of fixes, " + DONE_PHRASE + ", plus", "owner Q10", None, owner=True)
rep(t, "hours_note", "(R0-10 2, R0-15 4, R0-16 6, R0-17 2.5)",
    "(R0-10 2, R0-15 4, R0-16 6, R0-17 2.5; " + DONE_PHRASE + ")", "totals")
rep(p["overview"], "when", "and R0's free steps on a08c9618 (install, identity check, rehearsal on the free stand-in "
    "model, pass marks).", "and R0's free steps on that build (install, identity check, rehearsal on the free stand-in "
    "model, pass marks). R0-17 is done: 037648c9 is green (CI run 50743590269 and Desktop app run 50743590258, Linux "
    "and Windows) and was installed here on Linux on 21 Dec, where its smoke check passed (R0-02).", "overview")
rep(p, "pre_step4_fixes_note", "R0, R3a and R1's lines 1-28 start on a08c9618 meanwhile.",
    "R0-15, R0-16 and R0-17 are done (build 037648c9, green on Linux and Windows, installed here); R0-10 is done, its "
    "live-8 and live-9 files accepted by an independent review and a recheck and being joined.", "plan")
REV4_NEW19 = REV4_NEW18.replace("is being joined and checked now in R0-17.", "is " + JOINED19 + ".")
chk_try(lambda: (REV4_NEW19 != REV4_NEW18), 'fix19 assert: REV4_NEW19 != REV4_NEW18')
for tag_, obj_ in (("owner/revise-summary.json", rev), ("owner/revise-summary.raw.json", rev_raw)):
    repl(obj_["changes"], 4, REV4_NEW18, REV4_NEW19, tag_ + " changes")
    fx_ = {f["id"]: f for f in obj_["pre_step4_fixes"]}
    rep(fx_["R0-10"], "why", "The count fix is done and accepted by an independent review (commit 1eb7b36c); live-8 for "
        "R3a-02 and R3a-03 (and optionally live-9 for R3a-06) is built before the tokens as a separate free test-only "
        "change with an offline dry run.", "The count fix is done and accepted by an independent review (commit 1eb7b36c) "
        "and " + JOINED19 + "; live-8 for R3a-02 and R3a-03 and live-9 for R3a-06 are done as a separate free test-only "
        "change with offline dry runs, accepted by an independent review and a recheck, and being joined.",
        tag_ + " pre_step4_fixes[R0-10]")
    rep(fx_["R0-15"], "why", "and is being joined and checked now in R0-17.", "and is " + JOINED19 + ".",
        tag_ + " pre_step4_fixes[R0-15]")
    rep(fx_["R0-16"], "why", "it is done and accepted by an independent review and is being joined and checked now in "
        "R0-17.", "it is done and accepted by an independent review and is " + JOINED19 + ".",
        tag_ + " pre_step4_fixes[R0-16]")
    rep(fx_["R0-17"], "why", "Status: being joined and checked now.", "Status: done: pushed as 037648c9, CI and the "
        "Desktop app run green on Linux and Windows, installed here on Linux.", tag_ + " pre_step4_fixes[R0-17]")
chk_try(lambda: (rev == rev_raw and json.dumps(rev).isascii()), 'fix19 assert: rev == rev_raw and json.dumps(rev).isascii()')
# the page header: the done hours as a computed text (gen_page.py)
page_rep("N7 fix_done_txt",
         "    assert FIX_STATUS.get(f[\"id\"]) and FIX_STATUS[f[\"id\"]] in f[\"why\"], (\"a fix card does not say its status\", f[\"id\"])\n",
         "    assert FIX_STATUS.get(f[\"id\"]) and FIX_STATUS[f[\"id\"]] in f[\"why\"], (\"a fix card does not say its status\", f[\"id\"])\n"
         "# check 19, N7: the done hours as words: all done (or being joined) when every fix's status starts with 'done'\n"
         "if abs(fix_done - fix_hours) < 0.005:\n"
         "    fix_done_txt = (\"all done or being joined before the runs\"\n"
         "                    if any(\"being joined\" in s for s in FIX_STATUS.values()) else \"all done before the runs\")\n"
         "else:\n"
         "    fix_done_txt = f\"{fix_done:g} h of them already done\"\n")
page_rep("N7 header", "{fix_hours:g} h of fixes, {fix_done:g} h of them already done</span>",
         "{fix_hours:g} h of fixes, {fix_done_txt}</span>")
FIX_DONE19 = sum(f_["hours"] for f_ in p["pre_step4_fixes"] if f_["status"].startswith("done"))
chk_try(lambda: (FIX_DONE19 == t["hours_fixes"] == 14.5 and any("being joined" in s for s in FIX_STATUS19.values())), 'fix19 assert: FIX_DONE19 == t["hours_fixes"] == 14.5 and any("being joined" in s for s in FIX_STATUS19.v')

# ---- N1: R2-04's 80% words, with the budget reset to spending / 0.9 when the spending is not at 80-99% of it
W_LOG_P19 = W_LOG_P.replace("CHF 0.30", "CHF <the budget then set>")
W_END_P19 = W_END_P.replace("CHF 0.30", "CHF <the budget then set>")
chk_try(lambda: (W_LOG_P19 != W_LOG_P and W_END_P19 != W_END_P), 'fix19 assert: W_LOG_P19 != W_LOG_P and W_END_P19 != W_END_P')
R204_EXTRA19 = (
    "The 80% words for sure (check 19): once the project-budget part has ended, whichever of (a) or (b) came, read the "
    "project's spending S on Costs (the true spend is never below what Costs shows). If S is below 80% of the project "
    "budget as it then stands, or at or past that budget, set the budget to S divided by 0.9, rounded up to the centime, "
    "with chat 'set the project budget to <amount> CHF' -> Yes (a fixed pattern, so no model call: "
    "packages/commands/src/intent.ts:1088-1124, packages/runtime/src/conversation/agent.ts:1625-1638); S is then at or "
    "past 80% of the budget, which counts as passing the line (the caps decide 'at or past': "
    "packages/billing/src/caps.ts:239-242; a tie only within a micro-unit of the CHF to USD rounding), and below it. The "
    "smallest spending for which this works is CHF 0.04 on Costs (a budget of CHF 0.05, exactly 80%); for CHF 0.01-0.03 "
    "no budget in whole centimes works, so record '80% words not seen', with that reason. Read Costs again: the spending "
    "must be at or past 80% of the budget and below 100%. Then keep one task ready (if none is, add one with 'New task' "
    "-> 'Add task', which is POST /projects/:id/tasks and makes no model call) and press Start once more. The session "
    "ends at once and runs no task: the runner checks the project's 80% line before the first task too and skips it, "
    "writing once to the session log " + W_LOG_P19 + " (packages/runtime/src/session/stop-words.ts:180-197, :123-133, "
    ":148-154; runner.ts:3532-3551); the session's result, the Inbox Update and the notification say " + W_END_P19
    + " (stop-words.ts:170-172; runner.ts:6222-6234; packages/runtime/src/session/result.ts:488); the session's badge "
    "reads " + W_BADGE_P + " (stop-words.ts:200-202) and the ready task's row " + W_ROW_P + " "
    "(packages/runtime/src/daemon/task-words.ts:1190-1192). <the budget then set> is CHF 0.30, the budget the lower "
    "step set, or the one just set. Neither the set nor this Start wakes the task paused at the project budget: a "
    "lowering does not change its limit, and a Start wakes only paused tasks whose limit changed and that have room "
    "below 80% (packages/runtime/src/session/budget-card.ts:572-594, :640-662, called by "
    "packages/runtime/src/daemon/start-gate.ts:374; roomFor, packages/runtime/src/daemon/compose.ts:5581-5586), which "
    "past the line it has not, so it stays paused and makes no call; the join's test "
    "packages/runtime/test/runner-outer-line.test.ts:291 ('a project already past its line at Start: no task starts, "
    "and the session says so once, naming them') and docs/user-guide.md:1823-1824 on branch merge/s4-prestep4 say the "
    "same. At or past the budget no 80% line is said, because a limit at or past its cap is not a line "
    "(compose.ts:2594-2597, :2620): hence the reset. No model call is made either way, so the cost is unchanged. The "
    "words are judged here in both outcomes. ")
rep(I["R2-04"], "method", R204_EXTRA, R204_EXTRA19, "items[R2-04]")
R204_BAR_ADD19 = (
    " In both outcomes the 80% words are judged here (check 19), at the method's extra Start after the project-budget "
    "part, with the spending at or past 80% of the budget then set and below it (the method resets the budget first if "
    "needed): it ends at once and runs no task, with the session log " + W_LOG_P19 + ", the result, the Inbox Update "
    "and the notification " + W_END_P19 + ", the badge " + W_BADGE_P + " and the task's row " + W_ROW_P + "; 0 ledger "
    "rows from that Start. With a spending below CHF 0.04 no budget allows this: '80% words not seen' is recorded, with "
    "that reason.")
rep(I["R2-04"], "bar", R204_BAR_ADD, R204_BAR_ADD19, "items[R2-04]")
rep(I["R2-04"], "unsure", "the 80% words are judged in both outcomes, at the method's extra Start (check 18).",
    "the 80% words are judged in both outcomes, at the method's extra Start (check 18), after the budget is reset if the "
    "spending is not at 80-99% of it (check 19); a spending below CHF 0.04 leaves them unseen.", "items[R2-04]")
setv(I["R2-04"], "evidence", "card and row screenshots, ledger.tsv, session log, and the extra Start's Inbox Update and "
     "task row (check 18).", "card and row screenshots, ledger.tsv, session log, and the extra Start's Inbox Update and "
     "task row (check 18), with the Costs readings before and after any reset of the budget (check 19).", "items[R2-04]")
R204_HOW19 = ("On Linux, project 'Swap flyer': budget CHF 0.30, Start; once it stops, reset the budget so spending is "
              "80–99% of it, if needed, and Start again; then session budget CHF 0.20 and a bigger task.")
setv(L["R2-04"], "how", R204_HOW, R204_HOW19, "owner R2-04", 35, owner=True)

# ---- N9: R2-04's session budget is set in Settings (no fixed chat pattern understands 'set the budget per session')
R204_SESSION19 = (
    "Then set 'Budget per session' to CHF 0.20 in Settings (apps/ui/src/pages/SettingsFields.tsx:74; it sends "
    "budget.set with scope session, :478-494) -> 'Preview and apply' (apps/ui/src/pages/SettingsPage.tsx:626) -> Yes, "
    "with no model call (no fixed chat pattern understands 'set the budget per session to ...': matchScopedBudget, "
    "packages/commands/src/intent.ts:1088-1124, needs 'set the session budget to');")
rep(I["R2-04"], "method", "Then chat 'set the budget per session to CHF 0.20' -> Yes (or Settings 'Budget per session', "
    "SettingsFields.tsx:74);", R204_SESSION19, "items[R2-04]")
chk_try(lambda: ("set the budget per session to CHF 0.20' -> Yes" not in I["R2-04"]["method"]), 'fix19 assert: "set the budget per session to CHF 0.20\' -> Yes" not in I["R2-04"]["method"]')

# ---- N2: R6-W16b's 80% words on Windows, with the cap reset to spend / 0.9 when the spend is not at 80-99% of it
W_LOG_M19 = W_LOG_M.replace("CHF 0.30", "CHF <the cap then set>")
W_END_M19 = W_END_M.replace("CHF 0.30", "CHF <the cap then set>")
chk_try(lambda: (W_LOG_M19 != W_LOG_M and W_END_M19 != W_END_M), 'fix19 assert: W_LOG_M19 != W_LOG_M and W_END_M19 != W_END_M')
W16B_EXTRA19 = (
    "Then, before the raise to CHF 12, the month's 80% words (check 19): read the month's spend S on Costs (the true "
    "spend is never below what Costs shows). If S is below CHF 0.24 (80% of CHF 0.30) or at or past CHF 0.30, first set "
    "'Monthly spending cap' in Settings to S divided by 0.9, rounded up to the centime, so that the spend is at or past "
    "80% of the cap and below it (the caps decide 'at or past': packages/billing/src/caps.ts:239-242). Below CHF 0.30 "
    "this is a lowering, one Yes (medium risk, packages/commands/src/commands/budget.ts:277-284); from CHF 0.30 it is a "
    "raise, high risk, and the app asks 'Confirm on this device' (apps/ui/src/components/ChangeCardDialog.tsx:123): if "
    "that cannot be confirmed, record 'Windows 80% words not seen' and go on to the raise to CHF 12. Below a spend of "
    "CHF 0.04 no cap in whole centimes works (CHF 0.04 with a cap of CHF 0.05 is the smallest case): then record "
    "'Windows 80% words not seen', with that reason. Neither change wakes the paused research task: a lowering does not "
    "change its limit (packages/runtime/src/session/budget-card.ts:572-594), and after such a raise it has no room below "
    "80% (budget-card.ts:640-662; roomFor, packages/runtime/src/daemon/compose.ts:5581-5586). Read Costs again: the "
    "spend must be at or past 80% of the cap and below it. Then, with the small task still ready, press Start once more "
    "(the 'Session budget (CHF)' field emptied again; no 65 s wait is needed, since the line is read with nothing "
    "cached: compose.ts:2592-2593). The session ends at once and runs no task: the session log says once " + W_LOG_M19
    + " (packages/runtime/src/session/stop-words.ts:180-197; runner.ts:3532-3551); the result, the Inbox Update and the "
    "notification say " + W_END_M19 + " (stop-words.ts:170-172; result.ts:488); the badge reads " + W_BADGE_M + " "
    "(stop-words.ts:200-202) and the small task's row " + W_ROW_M + " (packages/runtime/src/daemon/task-words.ts:"
    "1190-1192). <the cap then set> is CHF 0.30, or the cap just set. The paused research task stays paused, with its "
    "card (this Start runs the same wake rule first: packages/runtime/src/daemon/start-gate.ts:374). The raise to CHF 12 "
    "still wakes it: its card keeps the cap of CHF 0.30, CHF 12 is above it, and the spend is below CHF 9.60 "
    "(budget-card.ts:572-594, :640-662). Then cancel the small task (Tasks tab -> Cancel -> 'Cancel task', "
    "apps/ui/src/lib/task-actions.ts:72, :133-135), so that only the research task is left; none of this makes a model "
    "call. ")
rep(W16B, "method", W16B_EXTRA, W16B_EXTRA19, "items[R6-W16b]")
NO_80_W16B19 = (
    "no new task starts past it and the current one finishes (or pauses at the cap, with the cap pause's words); "
    + NEW_OUTCOME + ". The 80% words on Windows are judged here (check 19), at the method's Start after the pause and "
    "before the raise to CHF 12, with the spend at or past 80% of the cap then set and below it (the method resets the "
    "cap first if needed): it ends at once and runs no task, with the month's words as R0-16 quotes them: " + W_END_M19
    + " in the result, the Inbox Update and the notification, the session log's line naming the small task, the badge "
    + W_BADGE_M + " and the small task's row " + W_ROW_M + "; the paused research task stays paused until the raise to "
    "CHF 12. If the spend was below CHF 0.04, or from CHF 0.30 the cap's raise could not be confirmed, record 'Windows "
    "80% words not seen' (R2-04 judges those words).")
rep(W16B, "bar", NO_80_W16B, NO_80_W16B19, "items[R6-W16b]")
setv(W16B, "evidence", "C:\\FrTest\\shots, CDP page text (route A), Costs screenshots, daemon log lines; the extra Start's "
     "session log, Inbox Update and the small task's row (check 18).", "C:\\FrTest\\shots, CDP page text (route A), Costs "
     "screenshots, daemon log lines; the extra Start's session log, Inbox Update and the small task's row (check 18), with "
     "the Costs readings before and after any reset of the cap (check 19).", "items[R6-W16b]")
W16B_HOW19 = ("First paid Windows check: new project, cap CHF 0.30, research task and small task; Start; after the pause, "
              "reset the cap so the spend is 80–99% of it, if needed; Start; raise to CHF 12.")
setv(L["R6-W16b"], "how", W16B_HOW18, W16B_HOW19, "owner R6-W16b", 35, owner=True)

# ---- N3: route (ii) only if the rehearsal on the installed build shows the 80% fix not working
REH19 = ("only if R0-04's rehearsal on the installed build shows a session started past the month's 80% line still "
         "running a task")
rep(m205_, "method", "Variant A only. On route (ii), on the Book swap shelf project on fr-4,",
    "Variant A only. On route (ii) (" + REH19 + ", which packages/runtime/src/session/runner.ts:3532-3551 says it "
    "cannot), on the Book swap shelf project on fr-4,", "items[R2-05]")
rep(RUNS["R2"], "setup", "on route (ii) only, where they run on fr-4,",
    "on route (ii) only (" + REH19 + "; runner.ts:3532-3551 says it cannot), where they run on fr-4,", "runs[R2]")
repl(RUNS["R2"]["stops"], 2, "(R2-05's raise back to CHF 40 on fr-4, on route (ii) only;",
     "(R2-05's raise back to CHF 40 on fr-4, on route (ii) only, which applies " + REH19 + ";", "runs[R2].stops")
repl(FB["trigger"], 0, "R2-05 (route (ii)): ", "R2-05 (route (ii), " + REH19 + "): ", "totals.fallback_if_asked.trigger")
page_rep("N3 route", "\"60-second check is recorded as not tried, without a question. If they run on the test profile itself \"\n"
         "            \"and the raise at the end of the first fails, the second runs last on the spare test profile if you say \"\n"
         "            \"go on, and is not tried if you say no.\")\n",
         "\"60-second check is recorded as not tried, without a question. Only if the rehearsal shows the 80% fix not \"\n"
         "            \"working do they run on the test profile itself; then, if the raise at the end of the first fails, the \"\n"
         "            \"second runs last on the spare test profile if you say go on, and is not tried if you say no.\")\n")

# ---- N4: R3a priced from the harness estimates; commands, caps, the container sandbox for live-9
R3A_NEW = {"R3a-02": (0.92, "0.6-1.4"), "R3a-03": (0.62, "0.4-0.9"), "R3a-06": (3.05, "1.5-5.0")}
for x_, (usd_, rng_) in R3A_NEW.items():
    setv(I[x_], "cost_usd", R3A_BEFORE[x_][0], usd_, f"items[{x_}]")
    setv(I[x_], "cost_range", R3A_BEFORE[x_][1], rng_, f"items[{x_}]")
    setv(L[x_], "cost_usd", R3A_BEFORE[x_][0], usd_, f"owner {x_}")
# the coder evals' estimate, as coderEvalPlan computes it (tests/live/src/coder-evals.ts:743-759): 12 calls a task of
# (the prompt + the brief + 6000) tokens in and 700 out, at max(input, cache write) = USD 2.50 and output USD 10 per
# million (packages/billing/src/pricing.ts:104; tests/live/src/estimate.ts:41); USD 3.0497 for coder-001..010
chk_try(lambda: (half_up(Decimal("3.0497")) == 3.05 and half_up(Decimal("9") * Decimal("0.1025")) == 0.92), 'fix19 assert: half_up(Decimal("3.0497")) == 3.05 and half_up(Decimal("9") * Decimal("0.1025")) == 0.92')
chk_try(lambda: (half_up(Decimal("3") * Decimal("0.1025")) * 2 == 0.62), 'fix19 assert: half_up(Decimal("3") * Decimal("0.1025")) * 2 == 0.62')
setv(I["R3a-02"], "cost_basis", "0.30-0.60 (9 tier-1 reviews at about USD 0.03-0.06; calibration measured USD 0.023 per "
     "review without skills, and the real app CHF 0.06-0.11 per review in step P, findings.md:40,43,113)",
     "9 tier-1 reviews (S1-clean, S1-seeded and S2, 3 runs each) at about USD 0.1025 each: the live-8 harness expects "
     "about USD 1.23 for its 12 gate reviews (docs/maintainers/testing.md:2373-2374 on merge/s4-live8) and caps them at "
     "USD 1.80 (GATE_CEILING_USD, tests/live/src/critic-skills.ts:599), USD 0.15 a review, the range's top; more reviews "
     "only under the 5-of-6 rule. (Calibration measured USD 0.023 per review without skills, and the real app CHF "
     "0.06-0.11 per review in step P, findings.md:40,43,113.)", "items[R3a-02]")
R3A_GATE19 = ("Runs only once live-8 is on the work branch (R0-10: live-8 passed its offline dry run, an independent "
              "review and a recheck, and is being joined from branch merge/s4-live8); otherwise it is recorded as not "
              "tried. ")
rep(I["R3a-02"], "method", R3A_GATE, R3A_GATE19, "items[R3a-02]")
rep(I["R3a-02"], "method", "FORERUNNER_LIVE_RUN_CAP_USD=2 FORERUNNER_LIVE_BUDGET_USD=<ledger total + 2> pnpm --filter "
    "@forerunner/live exec vitest run --config vitest.config.ts test/live-8-critic-skills.live.test.ts",
    "FORERUNNER_LIVE_RUN_CAP_USD=2 FORERUNNER_LIVE_BUDGET_USD=<ledger total + 2> pnpm --filter @forerunner/live exec "
    "vitest run --config vitest.config.ts test/live-8-critic-skills.live.test.ts (the gate cases; their ceiling is USD "
    "1.80, tests/live/src/critic-skills.ts:599). With S4 (R3a-03, only after the owner answers Q11), the same run adds "
    "FORERUNNER_LIVE8_S4=1 with a run cap of USD 2.25 (R3a-03)", "items[R3a-02]")
chk_try(lambda: (I["R3a-02"]["sources"][-2:] == ["tests/live/src/critic-skills.ts:60,63,599,601 (merge/s4-live8)",
                                      "docs/maintainers/testing.md:2373-2374,2523-2546 (merge/s4-live8)"]), 'fix19 assert: I["R3a-02"]["sources"][-2:] == ["tests/live/src/critic-skills.ts:60,63,599,601 (merge/s4-l')
setv(I["R3a-03"], "cost_basis", "0.20-0.40 (6 tier-1 reviews)",
     "6 tier-1 reviews at about USD 0.1025 each (the live-8 estimate, docs/maintainers/testing.md:2373-2374 on "
     "merge/s4-live8): S3's 3 (about USD 0.31, among the 12 gate reviews) and S4's 3 (about USD 0.31, capped at USD "
     "0.45, S4_CEILING_USD, tests/live/src/critic-skills.ts:601). S4 is counted here although it runs only after the "
     "owner answers Q11; without an answer it is not run and its USD 0.31 is not spent.", "items[R3a-03]")
rep(I["R3a-03"], "method", "without an answer S4 is not run.", "without an answer S4 is not run. S4 then runs in the "
    "same live-8 run as R3a-02 and S3, with FORERUNNER_LIVE8_S4=1 (tests/live/src/critic-skills.ts:63) and a run cap of "
    "at least USD 2.25 (FORERUNNER_LIVE_RUN_CAP_USD=2.25, FORERUNNER_LIVE_BUDGET_USD=<ledger total + 2.25>: the gate's "
    "ceiling of USD 1.80 and S4's 0.45, critic-skills.ts:599, :601; docs/maintainers/testing.md:2530-2531, :2545-2546 "
    "on merge/s4-live8).", "items[R3a-03]")
chk_try(lambda: (I["R3a-03"]["sources"][-1] == "tests/live/src/critic-skills.ts:63,601 (merge/s4-live8)"), 'fix19 assert: I["R3a-03"]["sources"][-1] == "tests/live/src/critic-skills.ts:63,601 (merge/s4-live8)"')
setv(I["R3a-06"], "cost_basis", "10-20 coder runs, no critic: step P coder run USD 0.059 (0.029-0.131) gives 1.2 "
     "(0.6-2.6) for 20; live-1 USD 0.039 per task incl. review (spend.json run 2026-10-23T09:49:08.123Z). The CLI "
     "fallback stopped after the coder baseline: about USD 1.3 (0.6-2.8) = 20 tasks x 0.059 (0.029-0.131) plus at most "
     "one lower-effort task (0.13); no USD 5 exposure.",
     "The live-9 harness's estimate (coderEvalPlan, tests/live/src/coder-evals.ts:743-759 on merge/s4-live8): 10 tasks "
     "(coder-001..010, none a helper case, each with a budget of USD 0.50), about 12 calls each, each call the coder's "
     "prompt and the task's brief plus 6,000 tokens in and 700 out, at USD 2.50 per million in (the higher of input and "
     "cache write, tests/live/src/estimate.ts:41; claude-sonnet-5-5 at packages/billing/src/pricing.ts:104) and USD 10 "
     "per million out: USD 3.05; docs/maintainers/testing.md:2415 there: 'expected about USD 3, ceiling USD 5.00' (the "
     "ten task budgets). The CLI fallback stopped after the coder baseline: about USD 1.3 (0.6-2.8) = 20 tasks x 0.059 "
     "(0.029-0.131) plus at most one lower-effort task (0.13); no USD 5 exposure.", "items[R3a-06]")
R3A06_PRIMARY_OLD = (
    "Primary route: run the first 10 non-helper coder tasks (coder-001..010) through LoopEvalRunner (eval-runner.ts:230) "
    "with maxTasks 10 (:215, :262), in the Linux container sandbox, model claude-sonnet-5-5, with the live-9 harness "
    "built and dry-run in R0-10 (optional there: a separate free test-only change with live-8, branch fix/s4-live8); if "
    "live-9 is not built, the fallback below runs. Run all 20 non-helper tasks only if spend allows. ")
R3A06_PRIMARY = (
    "Primary route: run the first 10 non-helper coder tasks (coder-001..010) with the live-9 harness "
    "(tests/live/test/live-9-coder-evals.live.test.ts, done in R0-10 with an offline dry run, accepted by an "
    "independent review and a recheck, and being joined from branch merge/s4-live8) through LoopEvalRunner "
    "(eval-runner.ts:230) with maxTasks 10 (:215, :262), in the Linux container sandbox, model claude-sonnet-5-5, in two "
    "parts of five (coder-001..005, then coder-006..010): each part writes coder-evals-part<n>.json and checks its own "
    "ceiling of USD 2.50 before it starts, and a third test combines both into coder-evals-run1.json and judges the bar "
    "over the ten (docs/maintainers/testing.md:2392-2422 on merge/s4-live8). It needs a ready container sandbox, or it "
    "refuses before any call (testing.md:2388-2391, :2547-2550): R3a's set-up starts a private Docker daemon with the "
    "runner image first. If live-9 is not on the work branch in time, or the container sandbox cannot run, the fallback "
    "below runs. ")
rep(I["R3a-06"], "method", R3A06_PRIMARY_OLD, R3A06_PRIMARY, "items[R3a-06]")
rep(I["R3a-06"], "method", "FORERUNNER_LIVE_RUN_CAP_USD=3 FORERUNNER_LIVE_BUDGET_USD=<ledger total + 3> pnpm --filter "
    "@forerunner/live exec vitest run --config vitest.config.ts test/live-9-coder-evals.live.test.ts. Grade",
    "FORERUNNER_LIVE_RUN_CAP_USD=5 FORERUNNER_LIVE_BUDGET_USD=<ledger total + 5> pnpm --filter @forerunner/live exec "
    "vitest run --config vitest.config.ts test/live-9-coder-evals.live.test.ts, with DOCKER_HOST set to the private "
    "Docker daemon's socket (R3a's set-up). The run cap is 5, not 1.5 x USD 3.05, because the harness refuses below its "
    "ceiling of the ten task budgets (USD 5.00; testing.md:2415, :2547-2550). Grade", "items[R3a-06]")
rep(I["R3a-06"], "method", "so run it before in-app spend reaches CHF 32. Stop at 1.5 times the estimate.",
    "so run it before in-app spend reaches CHF 32. On the primary route the run stops at its USD 5 cap; on the fallback, "
    "stop at 1.5 times its estimate (about USD 1.3).", "items[R3a-06]")
chk_try(lambda: ("Run all 20" not in I["R3a-06"]["method"] and "if spend allows" not in I["R3a-06"]["method"]), 'fix19 assert: "Run all 20" not in I["R3a-06"]["method"] and "if spend allows" not in I["R3a-06"]["method')
rep(I["R3a-06"], "bar", "(adding-a-specialist.md:370-373; written in R7-05). On the fallback route:",
    "(adding-a-specialist.md:370-373; written in R7-05). On the primary route: the reports of both parts "
    "(coder-evals-part1.json, coder-evals-part2.json) and of the combine (coder-evals-run1.json) come from this run, and "
    "no part had a refused call. On the fallback route:", "items[R3a-06]")
setv(I["R3a-06"], "unsure", "The live-9 harness is new: it needs the compose wiring of LoopEvalRunner "
     "(compose.ts:4508-4529) and is proven only by R0-10's offline dry run. The CLI fallback is stopped by SIGINT after "
     "the coder baseline row; at most one lower-effort coder task runs before it.",
     "The live-9 harness is new: R0-10's offline dry run, an independent review and a recheck prove it, not yet a real "
     "run; it needs a ready container sandbox and refuses before any call without one. The CLI fallback is stopped by "
     "SIGINT after the coder baseline row; at most one lower-effort coder task runs before it.", "items[R3a-06]")
setv(I["R3a-06"], "evidence", "The per-task result list (passed, failed, needs model), the cost per task, and the ledger "
     "rows. Fallback: the audit row, logs/r3a06-watch.log, the SIGINT time and the docker ps output.",
     "The per-task result list (passed, failed, needs model), the cost per task, and the ledger rows; on the primary "
     "route coder-evals-part1.json, coder-evals-part2.json, coder-evals-run1.json and coder-evals-live.json. Fallback: "
     "the audit row, logs/r3a06-watch.log, the SIGINT time and the docker ps output.", "items[R3a-06]")
chk_try(lambda: (I["R3a-06"]["sources"][-4:] == ["tests/live/src/coder-evals.ts:743-759 (merge/s4-live8)",
                                      "docs/maintainers/testing.md:2384-2422,2547-2550 (merge/s4-live8)",
                                      "tests/live/src/estimate.ts:41", "packages/billing/src/pricing.ts:104"]), 'fix19 assert: I["R3a-06"]["sources"][-4:] == ["tests/live/src/coder-evals.ts:743-759 (merge/s4-live8)", ')
L306_HOW19 = ("On Linux, outside the app, run the coder on its first 10 standard tasks in two parts of five, or else the "
              "app's model check stopped after the coder part. Stop at USD 5.")
setv(L["R3a-06"], "how", "On Linux, outside the app, run the coder on its first 10 standard tasks (20 if money allows), "
     "or else the app's model check stopped after the coder part. Stop at 1.5 times the estimate.", L306_HOW19,
     "owner R3a-06", 35, owner=True)
rep(RUNS["R3a"], "setup", "the live-8 (and live-9) files built before the tokens on branch fix/s4-live8 with offline dry "
    "runs", "the live-8 and live-9 files (branch fix/s4-live8, with offline dry runs; accepted by an independent review "
    "and a recheck, on the work branch once merge/s4-live8 is pushed (being joined))", "runs[R3a]")
R3A_DOCKER = (
    " Before R3a-06, start a private Docker daemon as R0-07 does (its own new, empty data root and socket; DOCKER_HOST "
    "set to that socket for the live-9 command), and build the runner image forerunner-runner:local in "
    "/home/user/Forerunner with `docker build -t forerunner-runner:local -f services/cloud-runner/Dockerfile .` "
    "(packages/runtime/src/sandbox/container.ts:38-39, :99-116; docs/maintainers/testing.md:4505, :4539 on "
    "merge/s4-live8), or set FORERUNNER_RUNNER_IMAGE to ghcr.io/joelwellbournewood/forerunner-runner:1.0.4, which R0-07 "
    "downloads. live-9 refuses before any call without a ready container sandbox (testing.md:2388-2391, :2547-2550); if "
    "the container sandbox cannot run, R3a-06 uses its CLI-watch fallback.")
rep(RUNS["R3a"], "setup", "FORERUNNER_LIVE_RUN_CAP_USD and FORERUNNER_LIVE_BUDGET_USD set per run.",
    "FORERUNNER_LIVE_RUN_CAP_USD and FORERUNNER_LIVE_BUDGET_USD set per run." + R3A_DOCKER, "runs[R3a]")
rep(RUNS["R3a"], "call_budget", "skill cases 15 reviews.", "skill cases 15 reviews (12 gate reviews and S4's 3, more "
    "only under the 5-of-6 rule); coder evals about 120 calls (10 tasks, about 12 each).", "runs[R3a]")
repl(RUNS["R3a"]["stops"], 1, "passes 1.5 times its estimate: stop that run.",
     "passes 1.5 times its estimate (live-9: its run cap of USD 5, the harness's floor; R3a-06): stop that run.",
     "runs[R3a].stops")
setv(RUNS["R3a"], "usd_range", "4.6-9.9", "5.6-12.4", "runs[R3a]")
# the run's range is the sum of its items' ranges to one decimal, as before (4.56-9.9 was 4.6-9.9)
chk_try(lambda: ((half_up(sum(Decimal(I[x]["cost_range"].split("-")[0]) for x in RUNS["R3a"]["item_ids"]), "0.1"),
        half_up(sum(Decimal(I[x]["cost_range"].split("-")[1]) for x in RUNS["R3a"]["item_ids"]), "0.1")) == (5.6, 12.4)), 'fix19 assert: (half_up(sum(Decimal(I[x]["cost_range"].split("-")[0]) for x in RUNS["R3a"]["item_ids"]), ')

# ---- N5, N12: the step 4 build's line numbers (compose.ts in wt-s4-join)
rep(I["R0-08"], "method", "(packages/runtime/src/daemon/compose.ts:5539-5544 roomFor)",
    "(packages/runtime/src/daemon/compose.ts:5581-5586 roomFor)", "items[R0-08]")
for x_ in ("R2-05", "R2-06"):
    rep(I[x_], "why_at_risk", "(compose.ts:1839, :1897)", "(compose.ts:1841, :1899)", f"items[{x_}]")
    setl(I[x_]["sources"], 11, "packages/runtime/src/daemon/compose.ts:1839,1897",
         "packages/runtime/src/daemon/compose.ts:1841,1899", f"items[{x_}].sources")
rep(m205_, "method", "packages/runtime/src/daemon/compose.ts:1897; a settings change does not clear it, only roomFor "
    "does, compose.ts:1875, :5540.)", "packages/runtime/src/daemon/compose.ts:1899; a settings change does not clear it, "
    "only roomFor does, compose.ts:1877, :5582.)", "items[R2-05]")
rep(R206, "bar", "(the cap is read with a 60 s cache, compose.ts:1839, :1897)",
    "(the cap is read with a 60 s cache, compose.ts:1841, :1899)", "items[R2-06]")
for k_ in ("method",):
    n_ = R206[k_].count("compose.ts:1897")
    if n_:
        R206[k_] = R206[k_].replace("compose.ts:1897", "compose.ts:1899")
        log(f"items[R2-06].{k_}", "compose.ts:1897 -> compose.ts:1899 (%d)" % n_)
rep(W16B, "method", "(compose.ts:1897 60 s cache)", "(compose.ts:1899 60 s cache)", "items[R6-W16b]")
repl(p["windows"]["facts"], 4, "roomFor in packages/runtime/src/daemon/compose.ts:5539-5544",
     "roomFor in packages/runtime/src/daemon/compose.ts:5581-5586", "windows.facts")
repl(t["risks"], 0, "the raise-wake test (compose.ts:5521-5545)", "the raise-wake test (compose.ts:5563-5587)",
     "totals.risks")
repl(t["risks"], 1, "(compose.ts:1897)", "(compose.ts:1899)", "totals.risks")
rep(R016, "method", "the raise-wake rule (compose.ts:5539-5544)", "the raise-wake rule (compose.ts:5581-5586)",
    "items[R0-16]")
LIVE_NOW = json.dumps({k: v for k, v in p.items() if k != "verification"}, ensure_ascii=False)
for gone_ in ("compose.ts:5539", "compose.ts:5521", "compose.ts:1897", "compose.ts:1839", "compose.ts:1875",
              ":1839,", "1839,1897", ":5540."):
    chk_try(lambda: (gone_ not in LIVE_NOW), 'fix19 assert: gone_ not in LIVE_NOW')

# ---- N6: R6-W16's cap of CHF 12, however it was set
rep(I["R6-W16"], "method", "Forerunner's monthly cap on the PC is CHF 12 here, set by R6-W16b's raise (the Windows run's "
    "first paid item; see the Windows section:", "Forerunner's monthly cap on the PC is CHF 12 here: set by R6-W16b's "
    "raise (the Windows run's first paid item), set at the start if R6-W16b is cut for money, or set in Settings on "
    "C:\\FrTest\\home2 after a yes at R6-W16b's stop-and-ask (see the Windows section:", "items[R6-W16]")

# ---- N8: the page's and the owner's texts
FOLDER_ROW = row("Make a project from a folder on this computer")
FOLDER_HOW19 = ("Fixed before the runs: a linked folder's path was sent to GitHub. Link a folder and check nothing about "
                "it reaches GitHub or is written outside it.")
setv(FOLDER_ROW, "how", "First fix a found bug that sends a linked folder's path to GitHub, then link a folder and check "
     "nothing about it reaches GitHub or is written outside it.", FOLDER_HOW19, "owner coverage.rows[folder]", 30,
     owner=True)
ROW80_HOW19 = ("Fixed before the runs: new tasks no longer start past 80%. On Linux, check none starts and the words say "
               "why; Windows: no new task starts, unless money runs short.")
setv(ROW80, "how", ROW80_HOW, ROW80_HOW19, "owner coverage.rows[80%]", 30, owner=True)
rep(pr["plain"], "R0", "The three fixes listed above are made here, before the runs that meet them, and joined into one "
    "new build.", "The three fixes listed above were joined into one new build, checked on Linux and Windows and "
    "installed here. A first start of that build passed its smoke check.", "owner plain-runs.plain", None, owner=True)
rep(pr, "calendar", "Before your two tokens arrive: the three fixes, one new build installed here, and the free steps of "
    "readiness.", "Before your two tokens arrive: the three fixes and one new build, now done and installed here, and "
    "the free steps of readiness.", "owner plain-runs", None, owner=True)
rep(PQ["Q13"], "default", "the default source is removed before any search on the token profile.",
    "the default source is removed before any search on the test profile.", "owner Q13", None, owner=True)
page_rep("N8 fixes intro", "Each is fixed the usual way before the runs that meet it: a failing test first, an "
         "independent review, every test suite, then GitHub's checks. If the new build is not ready when your two "
         "tokens are in place and you have said go, runs that don't meet them start on today's build meanwhile.",
         "All three were fixed the usual way: a failing test first, an independent review, every test suite, then "
         "GitHub's checks. The new build passed those checks on Linux and Windows and is installed here.")

# ---- N10: R0-02's Linux part done (the install and smoke check of 037648c9); R7-02 sorts what it found
R002_STATUS19 = (
    "Status (check 19): the Linux part is done on 21 Dec at 07:07 UTC: the fix build 037648c9 was installed (apt-get, "
    "exit 0) and smoke-checked on the throwaway profile /home/frp/fr-4smoke: the self-test ok in 4.8 s; /health "
    "answered 6.1 s after launch; the first window is the setup assistant; no secret names in the daemon's environment "
    "(leak count 0); Quit is clean; none of the step 4 profiles named below was made, and /home/frp/fr-p was not "
    "modified (/tmp/frbench/step4/findings.md; logs in /tmp/frbench/step4/logs and /tmp/frbench/step4/smoke). The step 4 "
    "run itself still happens on the named profile /home/frp/fr-4.\n\n")
rep(I["R0-02"], "method", "Do not touch /home/frp/fr-p: real project data there is read only (hard rule).",
    R002_STATUS19 + "Do not touch /home/frp/fr-p: real project data there is read only (hard rule).", "items[R0-02]")
chk_try(lambda: (I["R0-02"]["method"].startswith(R002_STATUS19)), 'fix19 assert: I["R0-02"]["method"].startswith(R002_STATUS19)')
R002_UNSURE_ADD = (" frp's webview storage (~/.local/share/app.forerunner.desktop) and the tsx cache (/tmp/tsx-30033) are "
                   "shared across FORERUNNER_HOME profiles, so the first run on fr-4 is not a fully cold start; keys are "
                   "per install id (/tmp/frbench/step4/findings.md).")
rep(I["R0-02"], "unsure", "deleting its vault is Q12.", "deleting its vault is Q12." + R002_UNSURE_ADD, "items[R0-02]")
R702_ADD = (
    "\n\nFindings known before the runs (check 19; no cost; from the install and smoke check of 037648c9 on Linux, "
    "/tmp/frbench/step4/findings.md), sorted by the same rule: S4-F1, Quit from the first-run screen, with nothing ever "
    "run, sends an urgent notification 'Forerunner was closed: its work stopped' "
    "(packages/runtime/src/notifications/producers.ts:718-745; packages/runtime/src/daemon/compose.ts:4801-4806 sends it "
    "for every stop except one by the person); S4-F2, the self-test's voiceFolderNote tells a .deb user to install "
    "Forerunner into a folder they can write to, although the data-folder fallback works "
    "(packages/runtime/src/dependencies.ts:97); S4-F3, two 1.0.4 builds cannot be told apart from the installed app (no "
    "commit is stamped: the .deb version, runtime.json and package.json all say 1.0.4); S4-F4, fr:// links are not "
    "registered when xdg-utils is missing, and the .deb's Depends does not list it.")
rep(I["R7-02"], "method", "(then with the Windows lines of totals.known_limits).",
    "(then with the Windows lines of totals.known_limits)." + R702_ADD, "items[R7-02]")

# ---- N9 (record): fix18's not-done note on the session-budget line is now done
V18_NOTE_OLD = ("R2-04's session-budget line 'set the budget per session to CHF 0.20' is kept: no fixed pattern was "
                "confirmed for it, so it may make one small chat call (within R2-04's estimate), and the method already "
                "offers Settings 'Budget per session' instead.")
V18_ND = p["verification"]["v4_fix18"]["not_done_here"]
V18_NOTE_NEW = V18_NOTE_OLD + (" (Check 19, N9: done; R2-04 now sets it in Settings 'Budget per session', with no model "
                               "call: no fixed chat pattern understands those words.)")
chk_try(lambda: (V18_ND.count(V18_NOTE_NEW) == 1 and V18_ND.count(V18_NOTE_OLD) == 0), 'fix19 assert: V18_ND.count(V18_NOTE_NEW) == 1 and V18_ND.count(V18_NOTE_OLD) == 0')

# ---- no 'being joined and checked now' and no '12 h of them already done' left in the live plan or the owner files
for s_name_, s_ in (("plan", json.dumps({k: v for k, v in p.items() if k != "verification"}, ensure_ascii=False)),
                    ("owner", json.dumps([cov, own, pq, pr, pf, rev], ensure_ascii=False)), ("page", page_src)):
    for gone_ in ("being joined and checked now", "12 h of them already done", "12 hours of them already done",
                  "R0-17's 2.5 h is in progress"):
        chk_try(lambda: (gone_ not in s_), 'fix19 assert: gone_ not in s_')
# check 21: the check 19 texts that check 20 replaced (O1-O5), each named in v4_fix20.applied (checked below)
GONE19_BY_20 = [
    'pre_step4_fixes[R0-10].status',
    'fix19 assert: {f_["id"]: f_["status"] for f_ in p["pre_step4_fixes"]} == FIX_STATUS19',
    'pre_step4_fixes[R0-10].why', 'owner plain-fixes[R0-10].why', 'fix19 assert: s_ in PF[x_]["why"]', 'owner R0-10.how',
    'items[R0-10].method', 'totals.calendar', 'totals.calendar', 'totals.calendar', 'questions[Q10].question',
    'owner Q10.question', 'totals.hours_note', 'overview.when', 'plan.pre_step4_fixes_note',
    'owner/revise-summary.json pre_step4_fixes[R0-10].why', 'owner/revise-summary.raw.json pre_step4_fixes[R0-10].why',
    'items[R2-04].evidence', 'owner R2-04.how', 'items[R6-W16b].method', 'items[R6-W16b].bar',
    'items[R6-W16b].evidence', 'owner R6-W16b.how', 'items[R2-05].method', 'runs[R2].setup', 'runs[R2].stops[2]',
    'totals.fallback_if_asked.trigger[0]', 'gen_page.py (N3 route)', 'items[R3a-02].method', 'items[R3a-06].method',
    'runs[R3a].setup', 'owner coverage.rows[80%].how']
# check 22: the check 19 texts that check 20 replaced, plus the one check 21 replaced (P5: the done words)
GONE19_BY_21 = ['gen_page.py (N7 fix_done_txt)']
# check 23: the check 19 texts that check 22 replaced (Q8: the R3a bases name the commit; Q1: R3a's set-up)
GONE19_BY_22 = ['items[R3a-02].cost_basis', 'items[R3a-03].cost_basis', 'items[R3a-03].method', 'items[R3a-06].cost_basis',
                'runs[R3a].setup']
# check 24: check 23 replaced no further check 19 text
GONE19_BY_23 = []
# check 25: check 24 replaced no further check 19 text
GONE19_BY_24 = []
# check 26: check 25 replaced no further check 19 text
GONE19_BY_25 = []
# check 27: check 26 replaced no further check 19 text
GONE19_BY_26 = []
# check 28: check 27 replaced no further check 19 text
GONE19_BY_27 = []
assert sorted(chk_gone) == sorted(GONE19_BY_20 + GONE19_BY_21 + GONE19_BY_22 + GONE19_BY_23 + GONE19_BY_24 + GONE19_BY_25 + GONE19_BY_26
                                  + GONE19_BY_27), chk_gone
chk_gone.clear()
assert len(checked18) - N_CHECKED18 > 60, len(checked18) - N_CHECKED18
N_CHECKED19 = len(checked18)
# check 21: fix20's O1-O5 below also run in check-only mode on fix20's output (the backup copies); log is silenced
log_real = log


def log(where, what):
    pass


# =====================================================================================================================
# check 20: O1-O5 (real helpers: every old text is asserted before it is replaced)
# =====================================================================================================================
B20 = "037648c9"
COMMIT20 = "037648c9803e0c8816a7aff4ef80bd3c26622a38"
DESKTOP20, CI20 = "50743590258", "50743590269"
WORK20, WORK20_SHORT, WORK20_CI = "300fd2d738ecd90852e6c7b413dcc7d74857f0c9", "300fd2d7", "50757368246"
ON_WORK20 = "on the work branch at " + WORK20_SHORT + " (CI run " + WORK20_CI + " green)"
R204_JUDGE19 = "(R2-04 judges those words)"
R204_JUDGE20 = "(R2-04 judges the project's form of these words; the month's form is judged only in R6-W16b)"
chk_try(lambda: (R204_JUDGE19 in NO_80_W16B19), 'fix20 assert: R204_JUDGE19 in NO_80_W16B19')

# ---- O1: R6-W16b's month-cap reset in R2-04's relative form, in every branch (no fixed-figure test is left)
W16B_EXTRA20 = (
    "Then, before the raise to CHF 12, the month's 80% words (check 20, in R2-04's relative form, whichever way the cap "
    "was set: CHF 0.30, the spend plus CHF 0.30, or the spend plus CHF 0.40 after a restart): after the pause, read the "
    "month's spend S on Costs (the true spend is never below what Costs shows) and the cap as it then stands. If S is "
    "below 80% of that cap, or at or past it, first set 'Monthly spending cap' in Settings to S divided by 0.9, rounded "
    "up to the centime, so that the spend is at or past 80% of the cap and below it (the caps decide 'at or past': "
    "packages/billing/src/caps.ts:239-242). The field asks only for more than CHF 0.00 "
    "(apps/ui/src/pages/SettingsPage.tsx:202-206; packages/commands/src/commands/budget.ts:163-166, :226-230), so the "
    "smallest case is R2-04's: a spend of CHF 0.04 with a cap of CHF 0.05; below a spend of CHF 0.04 no cap in whole "
    "centimes works. When S divided by 0.9 is below the cap then set, this is a lowering, one Yes (medium risk, "
    "packages/commands/src/commands/budget.ts:277-284); when it is above, it is a raise, high risk, and the app asks "
    "'Confirm on this device' (apps/ui/src/components/ChangeCardDialog.tsx:123). Neither change wakes the paused "
    "research task: a lowering does not change its limit (packages/runtime/src/session/budget-card.ts:572-594), and "
    "after such a raise it has no room below 80% (budget-card.ts:640-662; roomFor, "
    "packages/runtime/src/daemon/compose.ts:5581-5586). Then read Costs again. If the spend is not at or past 80% of "
    "the cap and below it, or the raise could not be confirmed, or S is below CHF 0.04, do not press Start: record "
    "'Windows 80% words not seen', with the reason, and go on to cancel the small task and raise the cap to CHF 12. "
    "Otherwise, with the small task still ready, press Start once more (the 'Session budget (CHF)' field emptied again; "
    "no 65 s wait is needed, since the line is read with nothing cached: compose.ts:2592-2593). The session ends at "
    "once and runs no task: the session log says once " + W_LOG_M19 + " (packages/runtime/src/session/stop-words.ts:"
    "180-197; runner.ts:3532-3551); the result, the Inbox Update and the notification say " + W_END_M19
    + " (stop-words.ts:170-172; result.ts:488); the badge reads " + W_BADGE_M + " (stop-words.ts:200-202) and the "
    "small task's row " + W_ROW_M + " (packages/runtime/src/daemon/task-words.ts:1190-1192). <the cap then set> is the "
    "cap in force at that Start: CHF 0.30, the spend plus CHF 0.30 or plus CHF 0.40, or the cap just set. The paused "
    "research task stays paused, with its card (this Start runs the same wake rule first: "
    "packages/runtime/src/daemon/start-gate.ts:374). In every one of these branches nothing is spent between the pause "
    "and the raise to CHF 12. The raise to CHF 12 still wakes it: its card keeps the cap it paused at (CHF 0.30, or the "
    "spend plus CHF 0.30 or CHF 0.40, under CHF 1 on this fresh profile; a wake that finds no room leaves the card as it "
    "is, budget-card.ts:652-662), CHF 12 is above it, and the spend is below CHF 9.60 (budget-card.ts:572-594, "
    ":640-662). Then cancel the small task (Tasks tab -> Cancel -> 'Cancel task', apps/ui/src/lib/task-actions.ts:72, "
    ":133-135), so that only the research task is left; none of this makes a model call. ")
rep(W16B, "method", W16B_EXTRA19, W16B_EXTRA20, "items[R6-W16b]")
# O5 (a): the stop-and-ask after a failed raise to CHF 12 names the cap as it was last set
rep(W16B, "method", "(the cap stays at CHF 0.30, about all of it spent)",
    "(the cap stays as it was last set, about all of it spent)", "items[R6-W16b]")
NO80_W16B_OLD = (
    "The 80% words on Windows are judged here (check 19), at the method's Start after the pause and before the raise to "
    "CHF 12, with the spend at or past 80% of the cap then set and below it (the method resets the cap first if needed):")
NO80_W16B_NEW = (
    "The 80% words on Windows are judged here (check 20, in R2-04's relative form), at the method's second Start after "
    "the pause and before the raise to CHF 12, which is pressed only with the spend at or past 80% of the cap then set "
    "and below it (the method resets the cap first if needed and reads Costs again):")
NO80_W16B_TAIL_OLD = ("If the spend was below CHF 0.04, or from CHF 0.30 the cap's raise could not be confirmed, record "
                      "'Windows 80% words not seen' " + R204_JUDGE19 + ".")
NO80_W16B_TAIL_NEW = ("If Costs then does not show the spend at 80-99% of the cap (a spend below CHF 0.04 among the "
                      "cases), or the cap's raise could not be confirmed, the second Start is not pressed and 'Windows "
                      "80% words not seen' is recorded, with the reason " + R204_JUDGE20 + ".")
chk_try(lambda: (NO80_W16B_OLD in NO_80_W16B19 and NO80_W16B_TAIL_OLD in NO_80_W16B19), 'fix20 assert: NO80_W16B_OLD in NO_80_W16B19 and NO80_W16B_TAIL_OLD in NO_80_W16B19')
rep(W16B, "bar", NO80_W16B_OLD, NO80_W16B_NEW, "items[R6-W16b]")
rep(W16B, "bar", NO80_W16B_TAIL_OLD, NO80_W16B_TAIL_NEW, "items[R6-W16b]")
rep(W16B, "bar", "0 ledger rows after the pause;", "0 ledger rows after the pause and before the raise to CHF 12, in "
    "every branch of the cap's reset;", "items[R6-W16b]")
NO_80_W16B20 = NO_80_W16B19.replace(NO80_W16B_OLD, NO80_W16B_NEW).replace(NO80_W16B_TAIL_OLD, NO80_W16B_TAIL_NEW)
chk_try(lambda: (NO_80_W16B20 in W16B["bar"]), 'fix20 assert: NO_80_W16B20 in W16B["bar"]')
rep(W16B, "evidence", "with the Costs readings before and after any reset of the cap (check 19).",
    "with the Costs readings before and after any reset of the cap (check 19), and whether the second Start was "
    "pressed and, if not, why (check 20).", "items[R6-W16b]")
W16B_HOW20 = ("First paid Windows check: new project, cap CHF 0.30, two tasks; Start; after the pause, reset the cap if "
              "needed; Start again only if the spend is 80–99% of it; raise to CHF 12.")
setv(L["R6-W16b"], "how", W16B_HOW19, W16B_HOW20, "owner R6-W16b", 35, owner=True)
W16B_PASS19 = ("Same pause words as on Linux, no Continue; the second Start runs nothing, with the 80% words; nothing "
               "spent after the pause; same CHF everywhere; raise confirmed on the PC; task ends Done.")
W16B_PASS20 = ("Pause words as on Linux, no Continue; a second Start, if made, runs nothing, with the 80% words; "
               "nothing spent from pause to raise; same CHF everywhere; raise confirmed on the PC; task ends Done.")
chk_try(lambda: (len(W16B_PASS20.split()) == 35), 'fix20 assert: len(W16B_PASS20.split()) == 35')
setv(L["R6-W16b"], "pass", W16B_PASS19, W16B_PASS20, "owner R6-W16b", 35, owner=True)
W16B_TEXT = W16B["method"] + " " + W16B["bar"]
FIXED_MONTH_TESTS = ("below CHF 0.24", "(80% of CHF 0.30)", "at or past CHF 0.30", "from CHF 0.30", "From CHF 0.30",
                     "Below CHF 0.30", "below CHF 0.30", "keeps the cap of CHF 0.30", "stays at CHF 0.30")
for gone_ in FIXED_MONTH_TESTS:
    chk_try(lambda: (gone_ not in W16B_TEXT and gone_ not in L["R6-W16b"]["how"] + L["R6-W16b"]["pass"]), 'fix20 assert: gone_ not in W16B_TEXT and gone_ not in L["R6-W16b"]["how"] + L["R6-W16b"]["pass"]')

# ---- O2: route (ii) only if R2-04's second Start, past the project's 80% line, still runs a task: the month's and the
# project's 80% lines go through one check before each queued task (runner.ts:3532 outerLineNow -> compose.ts:2601-2629
# outerLineOf: one checker.check for both, null if either is at or past its stop, month first, then project)
REH20 = "only if R2-04's second Start, past the project's 80% line, still runs a task"
ONE_CHECK20 = ("the month's and the project's 80% lines go through one check before each queued task, "
               "packages/runtime/src/session/runner.ts:3532-3551 with packages/runtime/src/daemon/compose.ts:2601-2629")
rep(m205_, "method", "Variant A only. On route (ii) (" + REH19 + ", which packages/runtime/src/session/runner.ts:3532-3551 "
    "says it cannot), on the Book swap shelf project on fr-4,", "Variant A only. On route (ii) (" + REH20 + ": "
    + ONE_CHECK20 + ", so a project past its line that still starts a task means the month's line would fail the same "
    "way, and the code says neither can), on the Book swap shelf project on fr-4,", "items[R2-05]")
rep(RUNS["R2"], "setup", "on route (ii) only (" + REH19 + "; runner.ts:3532-3551 says it cannot), where they run on fr-4,",
    "on route (ii) only (" + REH20 + "; the month's and the project's 80% lines go through one check before each "
    "queued task, runner.ts:3532-3551 and compose.ts:2601-2629, which says it cannot), where they run on fr-4,", "runs[R2]")
repl(RUNS["R2"]["stops"], 2, "on route (ii) only, which applies " + REH19 + ";",
     "on route (ii) only, which applies " + REH20 + ";", "runs[R2].stops")
repl(FB["trigger"], 0, "R2-05 (route (ii), " + REH19 + "): ", "R2-05 (route (ii), " + REH20 + "): ",
     "totals.fallback_if_asked.trigger")
R204_ROUTE_ADD = (" If that Start runs a task instead, record it: it fails this bar, and it is what sends R2-05 to "
                  "route (ii) (runs[R2].setup).")
rep(I["R2-04"], "method", "The words are judged here in both outcomes. Before the session-budget part,",
    "The words are judged here in both outcomes." + R204_ROUTE_ADD + " Before the session-budget part,", "items[R2-04]")
page_rep("O2 route", "\"60-second check is recorded as not tried, without a question. Only if the rehearsal shows the 80% fix not \"\n"
         "            \"working do they run on the test profile itself; then, if the raise at the end of the first fails, the \"\n"
         "            \"second runs last on the spare test profile if you say go on, and is not tried if you say no.\")\n",
         "\"60-second check is recorded as not tried, without a question. Only if the earlier 80% check shows a task \"\n"
         "            \"still starting past the line: they run on the test profile itself; then, if the raise at the end of \"\n"
         "            \"the first fails, the second runs last on the spare test profile if you say go on, and is not tried if \"\n"
         "            \"you say no.\")\n")
for s_ in (m205_["method"], RUNS["R2"]["setup"], RUNS["R2"]["stops"][2], FB["trigger"][0]):
    chk_try(lambda: (REH20 in s_ and REH19 not in s_ and "R0-04's rehearsal" not in s_ and "R0-06's rehearsal" not in s_), 'fix20 assert: REH20 in s_ and REH19 not in s_ and "R0-04\'s rehearsal" not in s_ and "R0-06\'s rehearsal" ')

# ---- O3: R2-04's session part: the paused task and the ready flyer-notes task are cancelled first (no model call)
R204_SESS_OLD = (
    "Before the session-budget part, set the project budget to 0 ('no budget: only the monthly cap limits its "
    "spending', medium risk, one Yes; packages/commands/src/commands/budget.ts:295-308) or raise it above the planned "
    "spend, and leave the task paused at the project budget as it is (noted; cancelled in R7-03). ")
R204_SESS_NEW = (
    "Before the session-budget part (check 20), cancel the task paused at the project budget and the flyer-notes task "
    "('Write swap/flyer-notes.txt: three lines on where the flyers can be put up') if it is still ready, and any other "
    "task of 'Swap flyer' still ready or paused (the lower step's flyer-long task, if it was added): Tasks tab -> Cancel -> "
    "'Cancel task' on each (apps/ui/src/lib/task-actions.ts:72; offered on a task paused at a limit, :113-114, and on a "
    "ready one, :124-131; the confirm button, apps/ui/src/pages/project/TasksTab.tsx:805). This is POST "
    "/tasks/:id/action, which moves the task to cancelled with no model call "
    "(packages/runtime/src/daemon/server.ts:1942-1982, :1953-1954; cancel is allowed from ready and needs_human, "
    "packages/runtime/src/daemon/task-words.ts:75) and withdraws its card "
    "(packages/commands/src/commands/task.ts:807-808). A cancelled task is never woken by a later budget change: the "
    "wake rule reads only open cards of paused tasks (packages/runtime/src/session/budget-card.ts:636-645, :651), and "
    "only the person's Reopen brings a cancelled task back (task-words.ts:76). Record each cancel (the task, the time, "
    "its card gone from the Inbox). Then set the project budget to 0 ('no budget: only the monthly cap limits its "
    "spending', medium risk, one Yes; packages/commands/src/commands/budget.ts:295-308) or raise it above the planned "
    "spend. ")
rep(I["R2-04"], "method", R204_SESS_OLD, R204_SESS_NEW, "items[R2-04]")
R204_START_OLD = ("add a task estimated above CHF 0.20 ('Write swap/flyer-de.html, swap/flyer-fr.html and "
                  "swap/flyer-it.html, translations of the flyer'); Start.")
R204_START_NEW = ("add a task estimated above CHF 0.20 ('Write swap/flyer-de.html, swap/flyer-fr.html and "
                  "swap/flyer-it.html, translations of the flyer'); Start: the session runs only this translation "
                  "task, which pauses at the CHF 0.20 session budget.")
rep(I["R2-04"], "method", R204_START_OLD, R204_START_NEW, "items[R2-04]")
chk_try(lambda: (I["R2-04"]["method"].endswith(R204_START_NEW)), 'fix20 assert: I["R2-04"]["method"].endswith(R204_START_NEW)')
R204_BAR_SESS_OLD = ("Session: the result 'The session's budget is used.' (result.ts:504-506) with the remaining tasks "
                     "ready, and it says so. The larger task gets the 'larger than one session' words and does not "
                     "silently fail. 0 ledger rows past either limit.")
R204_BAR_SESS_NEW = ("Session: the other tasks of 'Swap flyer' were cancelled first (the method records each cancel), so "
                     "the session's Start runs only the translation task ('Write swap/flyer-de.html, swap/flyer-fr.html "
                     "and swap/flyer-it.html, translations of the flyer'), which pauses at the CHF 0.20 session budget: "
                     "the result 'The session's budget is used.' (result.ts:509-511), with that task not finished, and "
                     "it says so. The translation task gets the 'larger than one session' words and does not silently "
                     "fail. No cancelled task runs or is woken. 0 ledger rows past either limit.")
rep(I["R2-04"], "bar", R204_BAR_SESS_OLD, R204_BAR_SESS_NEW, "items[R2-04]")
# O5 (e): result.ts's lines in the step 4 build (stopWords :478; the project and month stop words :493-497; 'The
# session's budget is used.' :509-511)
rep(I["R2-04"], "bar", "packages/runtime/src/session/result.ts:476-493)", "packages/runtime/src/session/result.ts:493-497)",
    "items[R2-04]")
setl(I["R2-04"]["sources"], 2, "packages/runtime/src/session/result.ts:476-506",
     "packages/runtime/src/session/result.ts:478-511", "items[R2-04].sources")
chk_ok(I["R2-04"]["sources"][3:6] == ["apps/ui/src/lib/task-actions.ts:72,113-114,124-131",  # check 21: was extend
                                     "packages/runtime/src/daemon/server.ts:1942-1982",
                                     "packages/commands/src/commands/task.ts:807-808"], "fix20 extend: items[R2-04].sources")
log("items[R2-04].sources", "added the Cancel task lines (check 20, O3)")
rep(I["R2-04"], "evidence", "with the Costs readings before and after any reset of the budget (check 19).",
    "with the Costs readings before and after any reset of the budget (check 19); the cancels before the session-budget "
    "part (task, time, card withdrawn; check 20).", "items[R2-04]")
R204_HOW20 = ("On Linux, project 'Swap flyer': budget CHF 0.30, Start; once it stops, reset the budget so spending is "
              "80–99% of it, if needed; Start; cancel its tasks; session budget CHF 0.20, a bigger task.")
setv(L["R2-04"], "how", R204_HOW19, R204_HOW20, "owner R2-04", 35, owner=True)
rep(I["R2-07"], "bar", "the result 'The session's budget is used.' (result.ts:476-506))",
    "the result 'The session's budget is used.' (result.ts:509-511))", "items[R2-07]")
for x_ in ("R2-05", "R2-06"):
    rep(I[x_], "why_at_risk", "result.ts:492 (result)", "result.ts:493-497 (result)", f"items[{x_}]")
    setl(I[x_]["sources"], 8, "packages/runtime/src/session/result.ts:491-492",
         "packages/runtime/src/session/result.ts:493-497", f"items[{x_}].sources")
LIVE_NOW20 = json.dumps({k: v for k, v in p.items() if k != "verification"}, ensure_ascii=False)
for gone_ in ("cancelled in R7-03", "result.ts:476-", "result.ts:504-506", "result.ts:491-492", "result.ts:492 ",
              "leave the task paused at the project budget as it is"):
    chk_try(lambda: (gone_ not in LIVE_NOW20), 'fix20 assert: gone_ not in LIVE_NOW20')

# ---- O5 (b): which form of the 80% words is judged where
for x_ in ("R2-05", "R2-06"):
    rep(I[x_], "bar", "record 'no task waiting, no 80% words' " + R204_JUDGE19 + ".",
        "record 'no task waiting, no 80% words' " + R204_JUDGE20 + ".", f"items[{x_}]")
ROW80_HOW20 = ("Fixed before the runs: on Linux, no task starts past a project's 80% and the words say why; the month's "
               "words show only on your PC, unless money runs short.")
setv(ROW80, "how", ROW80_HOW19, ROW80_HOW20, "owner coverage.rows[80%]", 30, owner=True)
chk_try(lambda: (R204_JUDGE19 not in json.dumps({k: v for k, v in p.items() if k != "verification"}, ensure_ascii=False)), 'fix20 assert: R204_JUDGE19 not in json.dumps({k: v for k, v in p.items() if k != "verification"}, ensure')

# ---- O4: the step 4 app build is 037648c9 (Desktop app run 50743590258), installed and smoke-checked here on Linux;
# live-8 and live-9 are on the work branch (300fd2d7, CI green); no 'else a08c9618' branch, no 'being joined'
setv(p, "commit", "a08c96180b6100f772b38f79de745bc7de1b0ddf", COMMIT20, "plan")
setv(p, "desktop_run", "50646573290", DESKTOP20, "plan")
setv(p, "ci_run", "50646573095", CI20, "plan")
NOTE20 = (
    DESKTOP20 + " is the Desktop app run of " + COMMIT20 + ", R0-17's fix build and the step 4 app build (green on Linux "
    "and Windows; CI run " + CI20 + " the same). Its Linux .deb was installed here on Linux on 21 Dec and smoke-checked "
    "(R0-02); R0-01 writes the commit and this run id into ids.json at the start of R0. Windows installs "
    "desktop-windows-latest of this same run, 'the Desktop app run of the commit Linux tested', read from ids.json, "
    "never a hard-coded id. The live-8 and live-9 commands run from a checkout of " + WORK20 + " (the work branch, CI "
    "run " + WORK20_CI + " green), which changes only tests/live and docs against " + B20 + ". History: the release "
    "commit before the fixes was a08c96180b6100f772b38f79de745bc7de1b0ddf (Desktop app run 50646573290, CI run "
    "50646573095, green on 20 Dec); it is not installed for step 4.")
setv(p, "desktop_run_note", "50646573290 is the Desktop app run of a08c9618 (verified 20 Dec with gh api REST: conclusion "
     "success, head_sha a08c96180b6100f772b38f79de745bc7de1b0ddf, created 2026-12-20T15:53:03Z; CI run 50646573095 the "
     "same). R0 installs it. R0-17 installs the Desktop app run of the fix commit; Windows installs that same run, 'the "
     "Desktop app run of the commit Linux tested', read from ids.json, never a hard-coded id.", NOTE20, "plan")
R001_OLD = (
    "As L-01 and L-02. Commit a08c96180b6100f772b38f79de745bc7de1b0ddf. Desktop app run 50646573290 (conclusion success, "
    "head_sha equal to the commit, created 2026-12-20T15:53:03Z; CI run 50646573095 also success; all check runs on the "
    "commit passed, read with gh api repos/{owner}/Forerunner/commits/a08c96180b6100f772b38f79de745bc7de1b0ddf/check-runs "
    "on 20 Dec). REST only (GraphQL is refused). Download artifacts desktop-ubuntu-22.04 and desktop-windows-latest "
    "(never a build-* artifact) into new empty folders /tmp/frbench/step4/dl/50646573290/<name>/, unzip there, run "
    "nothing from inside. sha256 of .deb, .AppImage and .msi into /tmp/frbench/step4/ids.json. apt purge the old "
    "forerunner package, install the new .deb. Identity: grep -c 'Use git only to read' in the installed runtime under "
    "/usr/lib/Forerunner/runtime (the text of GIT_READ_ONLY_BRIEF_LINE, packages/runtime/src/session/executor.ts:714-715) "
    "must be at least 1, and diff -r of the installed runtime sources against git archive "
    "a08c96180b6100f772b38f79de745bc7de1b0ddf must show only the generated files L-02 names. Then the installed self-test "
    "and fr doctor.")
R001_STATUS20 = (
    "Status (check 20): the Linux install of the step 4 app build is done on 21 Dec at 07:07 UTC: commit " + COMMIT20
    + " (R0-17's fix build), Desktop app run " + DESKTOP20 + " and CI run " + CI20 + ", both green on Linux and Windows; "
    "installed with apt-get (exit 0) and smoke-checked with no model call on the throwaway profile /home/frp/fr-4smoke "
    "(R0-02's status). Its .deb came from build-ubuntu.zip (/tmp/frbench/step4/pkg-037648c9; "
    "/tmp/frbench/step4/logs/install.log), not from desktop-ubuntu-22.04, so step (2) below compares the two.\n\n")
R001_NEW = (
    R001_STATUS20 + "As L-01 and L-02. The free steps left, at the start of R0 (REST only; GraphQL is refused): (1) read "
    "Desktop app run " + DESKTOP20 + " and CI run " + CI20 + " with gh api REST (conclusion success, head_sha equal to "
    + COMMIT20 + ") and write the commit and the run id into /tmp/frbench/step4/ids.json. (2) Download the artifacts "
    "desktop-ubuntu-22.04 and desktop-windows-latest of that same run (never a build-* artifact) into new empty folders "
    "/tmp/frbench/step4/dl/" + DESKTOP20 + "/<name>/, unzip there, run nothing from inside, and write the sha256 of the "
    ".deb, the .AppImage and the .msi into ids.json; the .msi is what Windows installs (R6-W01). If that .deb's sha256 "
    "differs from the installed one's (/tmp/frbench/step4/pkg-037648c9/x/deb/Forerunner_1.0.4_amd64.deb), quit the app "
    "from the tray, install the desktop-ubuntu-22.04 .deb with apt-get (no model call) and repeat R0-02's smoke check. "
    "(3) Identity: grep -c 'Use git only to read' in the installed runtime under /usr/lib/Forerunner/runtime (the text "
    "of GIT_READ_ONLY_BRIEF_LINE, packages/runtime/src/session/executor.ts:714-715) must be at least 1, and diff -r of "
    "the installed runtime sources against git archive " + COMMIT20 + " must show only the generated files L-02 names. "
    "(4) The installed self-test and fr doctor. The live-8 and live-9 commands (R3a) run from a checkout of the work "
    "branch at " + WORK20 + " (CI run " + WORK20_CI + " green), which changes only tests/live and docs against " + B20
    + " and no app file, so the installed " + B20 + " stays the app build under test. History: the release commit "
    "before the fixes, a08c96180b6100f772b38f79de745bc7de1b0ddf (Desktop app run 50646573290, CI run 50646573095, green "
    "on 20 Dec), is not installed for step 4.")
setv(I["R0-01"], "method", R001_OLD, R001_NEW, "items[R0-01]")
L001_HOW20 = ("Done on Linux: the tested build is installed and passed its first start. Left: prove it is the right "
              "build, record its fingerprints, fetch the Windows installer of that build, rerun the health checks.")
setv(L["R0-01"], "how", "On Linux, download the tested builds, record their fingerprints, replace the old app, check the "
     "new one carries the 'Use git only to read' line, then run its self-test and health check.", L001_HOW20,
     "owner R0-01", 35, owner=True)
written.append(("owner R0-01.pass", L["R0-01"]["pass"], 35))
chk_ok(I["R0-01"]["sources"][-1] == "/tmp/frbench/step4/logs/install.log", "fix20 append: items[R0-01].sources")  # check 21
log("items[R0-01].sources", "added the 21 Dec install log (check 20, O4)")
# overview, order, R0's stop, R1's set-up: the installed fix build 037648c9, no 'else a08c9618' branch
WHEN_OLD = (
    "GitHub's checks on the release commit a08c9618 have all passed (CI run 50646573095 and Desktop app run 50646573290, "
    "both green on 20 Dec at 15:53 UTC). Before the owner's two tokens are in place, only free work runs: R0-10, R0-15 "
    "and R0-16 with R0-17's new build installed here, and R0's free steps on that build (install, identity check, "
    "rehearsal on the free stand-in model, pass marks). R0-17 is done: 037648c9 is green (CI run 50743590269 and Desktop "
    "app run 50743590258, Linux and Windows) and was installed here on Linux on 21 Dec, where its smoke check passed "
    "(R0-02).")
WHEN_NEW = (
    "The step 4 app build is " + B20 + ", R0-17's fix build (CI run " + CI20 + " and Desktop app run " + DESKTOP20 + ", "
    "both green on Linux and Windows); it was installed here on Linux on 21 Dec, where its smoke check passed (R0-02), "
    "and every run tests it (the release commit a08c9618, green on 20 Dec, is history). Before the owner's two tokens "
    "are in place, only free work runs: R0's free steps on that build (identity check, ids.json, rehearsal on the free "
    "stand-in model, pass marks); R0-10, R0-15, R0-16 and R0-17 are done, and the live-8 and live-9 files are "
    + ON_WORK20 + ".")
rep(p["overview"], "when", WHEN_OLD, WHEN_NEW, "overview")
rep(p["overview"], "when", "The fixes' new commit must have green CI and Desktop app runs before the runs that meet them "
    "(R0-17); Windows installs the Desktop app run of the commit Linux tested.", "Windows installs the Desktop app run of "
    "the commit Linux tested (" + DESKTOP20 + ", read from ids.json).", "overview")
# O5 (c): overview.order names the installed fix build
rep(p["overview"], "order", "R0's free steps (R0-10 first) and R0-17 (the fix build with R0-15 and R0-16), before the "
    "tokens", "R0's free steps on the installed fix build " + B20 + " (R0-10, R0-15, R0-16 and R0-17 done), before the "
    "tokens", "overview")
rep(p["overview"], "order", "R1 lines 1-28 (on the newest installed build: the fix build if R0-17 is done, else a08c9618)",
    "R1 lines 1-28 (on the installed fix build " + B20 + ")", "overview")
setl(RUNS["R0"]["stops"], 5, "A fix's suite, CI or Desktop app run fails (R0-17): the runs that meet the fixes wait "
     "(R1-00, R2, R3b, R4, R5c, R6); R0, R3a and R1's lines 1-28 go on with a08c9618; no linked-folder project is made "
     "on a profile with the test token before the R0-17 build is installed.",
     "A new fix build is needed (a fault found in " + B20 + " before the runs that meet the fixes): those runs wait "
     "(R1-00, R2, R3b, R4, R5c, R6) until it passes R0-17's steps (every suite, CI, the Desktop app run, the install and "
     "the identity check); no linked-folder project is made on a profile with the test token before it is installed.",
     "runs[R0].stops")
rep(RUNS["R1"], "setup", "on the newest build installed by then: the fix build if R0-17 is done, else a08c9618 (a "
    "repository project;", "on the installed fix build " + B20 + " (a repository project;", "runs[R1]")
# R0-17: step (4) done; the 'If a suite or CI fails' sentence is history; its unsure is no longer open
R017_STEP4_OLD = (
    "(4) When no session is running on fr-4 (after R1's lines on a08c9618), quit the app from the tray, download "
    "desktop-ubuntu-22.04 of that Desktop app run into a new empty folder, record sha256, and install it as R0-01 does; "
    "repeat R0-01's identity check against the new commit; write the commit, the Desktop app run id and the sha256 of "
    "desktop-ubuntu-22.04 and desktop-windows-latest into ids.json.")
R017_STEP4_NEW = (
    "(4) Done on 21 Dec, before any run on fr-4: the fix build's Linux .deb was installed here and smoke-checked "
    "(R0-02); the identity check against the new commit and ids.json (the commit, the Desktop app run id and the sha256 "
    "of desktop-ubuntu-22.04 and desktop-windows-latest) are R0-01's free steps at the start of R0.")
rep(I["R0-17"], "method", R017_STEP4_OLD, R017_STEP4_NEW, "items[R0-17]")
R017_FAIL_OLD = (
    "If a suite or CI fails: fix it with a failing test first; the runs that meet the fixes wait, while R0, R3a and R1's "
    "lines 1-28 go on with a08c9618. R1's lines run on a08c9618 are not repeated: R0-15 and R0-16 touch only "
    "linked-folder GitHub lookups and the 80% line, which those lines do not meet (a repository project; fr-4's month "
    "stays under CHF 32).")
R017_FAIL_NEW = (
    "History: had a suite or CI failed, the plan was to fix it with a failing test first while the runs that meet the "
    "fixes waited, and to start R0, R3a and R1's lines 1-28 on the release commit a08c9618; every suite, CI and the "
    "Desktop app run passed, so every run uses " + B20 + ".")
rep(I["R0-17"], "method", R017_FAIL_OLD, R017_FAIL_NEW, "items[R0-17]")
setv(I["R0-17"], "unsure", "How long CI and the Desktop app workflow take on the fix commit (the 20 Dec runs were green "
     "at 15:53 UTC); the calendar puts it before the tokens arrive; if it is not green by then, the runs that meet the "
     "fixes wait (R0's stop on a failed fix build).", "Nothing is open for the build itself: CI and the Desktop app run "
     "on " + B20 + " are green on Linux and Windows, and its Linux install passed its smoke check. Windows installs "
     "desktop-windows-latest of that run (R6-W01), not yet tried on the PC.", "items[R0-17]")
# R0-10: live-8 and live-9 are on the work branch (300fd2d7, CI green)
FIX_STATUS20 = dict(FIX_STATUS19)
FIX_STATUS20["R0-10"] = "done; the two added test kits are accepted by an independent review and a recheck and are joined"
setv(FIX010, "status", FIX_STATUS19["R0-10"], FIX_STATUS20["R0-10"], "pre_step4_fixes[R0-10]")
chk_try(lambda: ({f_["id"]: f_["status"] for f_ in p["pre_step4_fixes"]} == FIX_STATUS20), 'fix20 assert: {f_["id"]: f_["status"] for f_ in p["pre_step4_fixes"]} == FIX_STATUS20')
rep(FIX010, "why", "dry-run offline and accepted by an independent review and a recheck, and are being joined (branch "
    "merge/s4-live8); without live-8, R3a-02 and R3a-03 are recorded as not tried.", "dry-run offline and accepted by "
    "an independent review and a recheck, and are joined " + ON_WORK20 + ".", "pre_step4_fixes[R0-10]")
rep(PF["R0-10"], "why", "Status: " + FIX_STATUS19["R0-10"] + ". If they are not ready in time, the two reviewer-skill "
    "checks are reported as not tried.", "Status: " + FIX_STATUS20["R0-10"] + ".", "owner plain-fixes[R0-10]",
    owner=True)
for x_, s_ in FIX_STATUS20.items():
    chk_try(lambda: (s_ in PF[x_]["why"]), 'fix20 assert: s_ in PF[x_]["why"]')  # gen_page.py asserts each card says its status verbatim
L010_HOW20 = ("Done before any paid run: the kit's count fix (20 coder tasks, 40 in all) is joined; the reviewer-skill "
              "checks, tried offline, are accepted by an independent review and a recheck, and joined.")
setv(L["R0-10"], "how", L010_HOW19, L010_HOW20, "owner R0-10", 35, owner=True)
R010_STATUS20 = (
    "Status (check 20): the live-3 count fix is done and accepted by an independent review (calibrationSets() in "
    "tests/live/src/calibration-sets.ts, commit 1eb7b36c) and " + JOINED19 + ". It covers only the live-3 counts. live-8 "
    "for R3a-02 and R3a-03 and live-9 for R3a-06's primary route are done as a separate free test-only change, each "
    "with an offline dry run that makes no model call, accepted by an independent review and a recheck, and joined on "
    "the work branch claude/nifty-knuth-f9udt0 at " + WORK20 + " (pushed; CI run " + WORK20_CI + " green, 11 of 11; "
    "every suite passed there: check 8043, UI 2501, Playwright 48, integration 59, e2e 28, live 106 passed and 25 "
    "skipped). Against " + B20 + " that commit changes only tests/live and docs, no app file, so the installed " + B20
    + " stays the app build and R3a's commands run from a checkout of " + WORK20_SHORT + ". If the container sandbox "
    "cannot run, R3a-06 uses its fallback (the CLI watch). R0-10 stays firm and never cut, at USD 0.\n\n")
rep(R010, "method", R010_STATUS19, R010_STATUS20, "items[R0-10]")
setv(R010, "unsure", "Whether live-8 passes its dry run and review before the tokens (if not, R3a-02 and R3a-03 are "
     "recorded as not tried); live-9 is not required (R3a-06's fallback, the CLI watch, needs no new harness).",
     "Nothing is open for live-8 and live-9 themselves: both are " + ON_WORK20 + ". live-9 is not required (R3a-06's "
     "fallback, the CLI watch, needs no new harness).", "items[R0-10]")
R3A_GATE20 = ("Runs from a checkout of the work branch at " + WORK20_SHORT + ", where live-8 is (R0-10: live-8 passed its "
              "offline dry run, an independent review and a recheck, and was joined there; CI run " + WORK20_CI
              + " green).")
rep(I["R3a-02"], "method", R3A_GATE19, R3A_GATE20, "items[R3a-02]")
rep(I["R3a-03"], "method", "Use the same live-8 file; it runs only once live-8 has passed its offline dry run and an "
    "independent review (R0-10), otherwise it is recorded as not tried.", "Use the same live-8 file, " + ON_WORK20
    + " (R0-10).", "items[R3a-03]")
rep(I["R3a-06"], "method", "accepted by an independent review and a recheck, and being joined from branch merge/s4-live8) "
    "through LoopEvalRunner", "accepted by an independent review and a recheck, and " + ON_WORK20 + ") through "
    "LoopEvalRunner", "items[R3a-06]")
rep(I["R3a-06"], "method", "If live-9 is not on the work branch in time, or the container sandbox cannot run, the "
    "fallback below runs.", "If the container sandbox cannot run, the fallback below runs.", "items[R3a-06]")
rep(RUNS["R3a"], "setup", "the live-8 and live-9 files (branch fix/s4-live8, with offline dry runs; accepted by an "
    "independent review and a recheck, on the work branch once merge/s4-live8 is pushed (being joined))",
    "the live-8 and live-9 files (with offline dry runs; accepted by an independent review and a recheck; on the work "
    "branch at " + WORK20 + ", CI run " + WORK20_CI + " green, and run from a checkout of it; the line numbers cited "
    "'on merge/s4-live8' are the same there, re-read for check 20)", "runs[R3a]")
rep(p, "pre_step4_fixes_note", "R0-10 is done, its live-8 and live-9 files accepted by an independent review and a "
    "recheck and being joined.", "R0-10 is done, its live-8 and live-9 files accepted by an independent review and a "
    "recheck and joined " + ON_WORK20 + ".", "plan")
DONE_PHRASE20 = "all done before the runs"
rep(Q["Q10"], "question", "(about 44.75 h of runs and 14.5 h of fixes, " + DONE_PHRASE + ": R0-15, R0-16 and R0-17 done; "
    "R0-10 done, its live-8 and live-9 files accepted and being joined)", "(about 44.75 h of runs and 14.5 h of fixes, "
    + DONE_PHRASE20 + ": R0-10, R0-15, R0-16 and R0-17)", "questions[Q10]")
rep(PQ["Q10"], "question", "14.5 hours of fixes, " + DONE_PHRASE + ", plus", "14.5 hours of fixes, " + DONE_PHRASE20
    + ", plus", "owner Q10", None, owner=True)
rep(t, "hours_note", "(R0-10 2, R0-15 4, R0-16 6, R0-17 2.5; " + DONE_PHRASE + ")",
    "(R0-10 2, R0-15 4, R0-16 6, R0-17 2.5; " + DONE_PHRASE20 + ")", "totals")
rep(t, "calendar", "live-8 and live-9, a separate free test-only change with offline dry runs, accepted by an "
    "independent review and a recheck and being joined; about 2 h in all);", "live-8 and live-9, a separate free "
    "test-only change with offline dry runs, accepted by an independent review and a recheck and joined on the work "
    "branch (" + WORK20_SHORT + ", CI green); about 2 h in all);", "totals")
rep(t, "calendar", "R0's free steps on 037648c9 (Desktop app run 50743590258: install, identity check, the rehearsal on "
    "the free stand-in model, every pass mark written down);", "R0's free steps on 037648c9 (Desktop app run "
    "50743590258, installed and smoke-checked here on Linux: the identity check, ids.json, the rehearsal on the free "
    "stand-in model, every pass mark written down);", "totals")
rep(t, "calendar", "on the live-8 and live-9 files, accepted by an independent review and a recheck, once merge/s4-live8 "
    "is pushed; R3a-06 first starts a private Docker daemon with the runner image)", "on the live-8 and live-9 files, "
    "run from a checkout of the work branch at " + WORK20_SHORT + "; R3a-06 first starts a private Docker daemon with "
    "the runner image)", "totals")
for tag_, obj_ in (("owner/revise-summary.json", rev), ("owner/revise-summary.raw.json", rev_raw)):
    fx_ = {f["id"]: f for f in obj_["pre_step4_fixes"]}
    rep(fx_["R0-10"], "why", "accepted by an independent review and a recheck, and being joined.", "accepted by an "
        "independent review and a recheck, and joined on the work branch (" + WORK20_SHORT + ", CI green).",
        tag_ + " pre_step4_fixes[R0-10]")
chk_try(lambda: (rev == rev_raw and json.dumps(rev).isascii()), 'fix20 assert: rev == rev_raw and json.dumps(rev).isascii()')
FIX_DONE20 = sum(f_["hours"] for f_ in p["pre_step4_fixes"] if f_["status"].startswith("done"))
chk_try(lambda: (FIX_DONE20 == t["hours_fixes"] == 14.5 and not any("being joined" in s for s in FIX_STATUS20.values())), 'fix20 assert: FIX_DONE20 == t["hours_fixes"] == 14.5 and not any("being joined" in s for s in FIX_STATUS')
# no 'being joined', no 'else a08c9618' branch and no route (ii) trigger on the rehearsal left anywhere live
for s_name_, s_ in (("plan", json.dumps({k: v for k, v in p.items() if k != "verification"}, ensure_ascii=False)),
                    ("owner", json.dumps([cov, own, pq, pr, pf, {k: v for k, v in rev.items() if k != "calendar"}],
                                         ensure_ascii=False))):
    for gone_ in ("being joined", "else a08c9618", "R0-04's rehearsal on the installed build", "R0-06's rehearsal",
                  "cancelled in R7-03", "after R1's lines on a08c9618", "once merge/s4-live8 is pushed",
                  "or else a08c9618", "the fix build if R0-17 is done"):
        chk_try(lambda: (gone_ not in s_), 'fix20 assert: gone_ not in s_')
LIVE_A08 = [m_.start() for m_ in re.finditer("a08c9618", json.dumps({k: v for k, v in p.items() if k != "verification"},
                                                                     ensure_ascii=False))]
# ---- end of fix20's code (check-only on fix20's output) ----
# check 21: fix20's own code on fix20's output: every change holds but one, which O3 rewrote later in the same round
# (O2's 'Before the session-budget part,' became O3's 'Before the session-budget part (check 20), cancel ...')
GONE20_IN_20 = ['items[R2-04].method']
# check 22: fix20's own code on fix21's output: the one O3 rewrote in the same round, plus the texts check 21 replaced
# (P1-P6), each named in v4_fix21.applied (checked below)
GONE20_BY_21 = ['items[R6-W16b].evidence', 'items[R2-05].bar', 'items[R2-06].bar', 'owner coverage.rows[80%].how',
                'plan.desktop_run_note', 'items[R0-01].method', 'owner R0-01.how', 'fix20 append: items[R0-01].sources',
                'overview.when', 'items[R0-17].method', 'items[R0-10].method', 'runs[R3a].setup',
                'questions[Q10].question', 'owner Q10.question', 'totals.hours_note', 'totals.calendar',
                'totals.calendar']
# check 23: fix20's code on fix22's output: check 21's list plus the texts check 22 replaced (Q3, Q4: R6-W16b; Q8: R0-10)
GONE20_BY_22 = ['items[R6-W16b].method', 'items[R6-W16b].bar', 'items[R6-W16b].bar', 'fix20 assert: NO_80_W16B20 in W16B["bar"]',
                'owner R6-W16b.how', 'owner R6-W16b.pass', 'pre_step4_fixes[R0-10].why']
# check 24: fix20's code on fix23's output: check 23's list plus the page's route (i) paragraph (S8 page[6])
GONE20_BY_23 = ['gen_page.py (O2 route)']
# check 25: check 24 replaced no further check 20 text
GONE20_BY_24 = []
# check 26: check 25 replaced no further check 20 text
GONE20_BY_25 = []
# check 27: check 26 replaced no further check 20 text
GONE20_BY_26 = []
# check 28: check 27 replaced no further check 20 text
GONE20_BY_27 = []
assert sorted(chk_gone) == sorted(GONE20_IN_20 + GONE20_BY_21 + GONE20_BY_22 + GONE20_BY_23 + GONE20_BY_24 + GONE20_BY_25 + GONE20_BY_26
                                  + GONE20_BY_27), chk_gone
assert R204_SESS_NEW in I["R2-04"]["method"] and R204_ROUTE_ADD + " " + R204_SESS_NEW in I["R2-04"]["method"]
chk_gone.clear()
# check 22: fix21's P1-P6 below also run in check-only mode on fix21's output (the backup copies); log stays silenced
# =====================================================================================================================
# check 21: P1-P6 (real helpers: every old text is asserted before it is replaced)
# =====================================================================================================================
MAIN21 = "/home/user/Forerunner"
LOG010_21 = "/tmp/frbench/step4/logs/r0-10-main-checkout-094149.log"
HEAD_CHECK21 = ("git -C /home/user/Forerunner rev-parse HEAD prints " + WORK20 + " and git -C /home/user/Forerunner "
                "status --porcelain prints nothing")
MAIN_FACT21 = (
    "the main checkout /home/user/Forerunner was fast-forwarded locally on 21 Dec at 09:41 UTC to " + WORK20_SHORT
    + "; there pnpm install exited 0 and the offline live suite (the test script of tests/live, vitest run) passed: 14 "
    "test files passed and 6 skipped (20), 106 tests passed and 25 skipped (131), exit 0 (" + LOG010_21 + ")")
DONE_PHRASE21 = "already done before the runs"

# ---- P1: R3a runs from /home/user/Forerunner at 300fd2d7, checked before any call
R3A01_START21 = (
    "Start condition (check 21): before any call of R3a (R3a-01, R3a-02, R3a-03 and R3a-06 all run with cd "
    "/home/user/Forerunner), `git -C /home/user/Forerunner rev-parse HEAD` must print " + WORK20 + " and `git -C "
    "/home/user/Forerunner status --porcelain` must print nothing; else R3a stops before any call and the owner is told. "
    "Already met: " + MAIN_FACT21 + " (R0-10's status).\n\n")
rep(I["R3a-01"], "method", "CAL-1a and CAL-1b are one command and one run.",
    R3A01_START21 + "CAL-1a and CAL-1b are one command and one run.", "items[R3a-01]")
chk_try(lambda: (I["R3a-01"]["method"].startswith(R3A01_START21)), 'fix21 assert: I["R3a-01"]["method"].startswith(R3A01_START21)')
R3A_SETUP_OLD21 = ("The tests/live harness in /home/user/Forerunner after R0-10's fix (the live-3 counts: commit 1eb7b36c, "
                   "done, accepted and joined in R0-17's build 037648c9)")
R3A_SETUP_NEW21 = ("The tests/live harness in /home/user/Forerunner, the main checkout, fast-forwarded locally on 21 Dec "
                   "to " + WORK20 + " (R0-10's status; before any call, R3a-01's start check: " + HEAD_CHECK21 + ", else R3a "
                   "stops before any call), with R0-10's fix (the live-3 counts: commit 1eb7b36c, done, accepted and "
                   "joined in R0-17's build 037648c9)")
rep(RUNS["R3a"], "setup", R3A_SETUP_OLD21, R3A_SETUP_NEW21, "runs[R3a]")
rep(RUNS["R3a"], "setup", "and run from a checkout of it;", "and run from that checkout;", "runs[R3a]")
R010_ST_OLD21 = ("so the installed " + B20 + " stays the app build and R3a's commands run from a checkout of " + WORK20_SHORT
                 + ". ")
R010_ST_NEW21 = ("so the installed " + B20 + " stays the app build and R3a's commands run from that commit in the main "
                 "checkout: " + MAIN_FACT21 + "; R3a-01's start check confirms it before any call. ")
chk_try(lambda: (R010_STATUS20.count(R010_ST_OLD21) == 1 and R010_STATUS20.startswith("Status (check 20): ")), 'fix21 assert: R010_STATUS20.count(R010_ST_OLD21) == 1 and R010_STATUS20.startswith("Status (check 20): "')
R010_STATUS21 = "Status (check 21): " + R010_STATUS20[len("Status (check 20): "):].replace(R010_ST_OLD21, R010_ST_NEW21)
setv(R010, "method", R010["method"], R010["method"].replace(R010_STATUS20, R010_STATUS21, 1), "items[R0-10]")
chk_try(lambda: (R010["method"].startswith(R010_STATUS21)), 'fix21 assert: R010["method"].startswith(R010_STATUS21)')
# P1 (and P6): the plan's build note names the checkout and that R0-01 is done
rep(p, "desktop_run_note", "R0-01 writes the commit and this run id into ids.json at the start of R0.",
    "R0-01, done on 21 Dec, wrote the commit and this run id into ids.json, with the artifacts' digests and the "
    "three installer sha256 values.", "plan")
rep(p, "desktop_run_note", "The live-8 and live-9 commands run from a checkout of " + WORK20 + " (the work branch",
    "The live-8 and live-9 commands run from /home/user/Forerunner, fast-forwarded to " + WORK20 + " (the work branch",
    "plan")

# ---- P4 (R0-10): the joined state, no 'if built' / 'if written' / branch name in live text
rep(R010, "bar", "The offline harness suite passes (as on 2026-10-25: 5 files passed, 4 skipped, plus the new file).",
    "The offline harness suite passes (done on 21 Dec from the main checkout at " + WORK20_SHORT + ": 14 test files passed "
    "and 6 skipped, 106 tests passed and 25 skipped).", "items[R0-10]")
rep(R010, "bar", "Also: live-9 (if written) passes its offline dry run with a scripted provider and is skipped without "
    "FORERUNNER_LIVE=1. live-8 (and live-9, if built) passes its offline dry run and an independent review before the "
    "tokens; until it has, R3a-02 and R3a-03 do not run, and at the hand-over they are recorded as not tried.",
    "Also: live-8 and live-9, joined at " + WORK20_SHORT + ", pass their offline dry runs with a scripted provider and are "
    "skipped without FORERUNNER_LIVE=1; their independent review and recheck are done (the status above).", "items[R0-10]")
rep(R010, "method", "R3a-02 and R3a-03 also need the live-8 files (branch fix/s4-live8) after their dry run and review;",
    "R3a-02 and R3a-03 also need the live-8 files, joined at " + WORK20_SHORT + " with their offline dry run and review "
    "done;", "items[R0-10]")
L010_PASS21 = ("The count check fails on the old code and passes now (20 coder tasks, 40 in all); the reviewer-skill "
               "checks passed their offline trial and review and are joined.")
setv(L["R0-10"], "pass", "The count check fails on the old code and passes now (20 coder tasks, 40 in all); the "
     "reviewer-skill checks run only after an offline trial and review, else are reported not tried.", L010_PASS21,
     "owner R0-10", 35, owner=True)

# ---- P2: R0-01 done except its findings; fr doctor out of its bar and steps
R001_STATUS21 = (
    "Status (check 21): done on 21 Dec, 09:13-09:26 UTC, free and with no model call; its one note is the known "
    "voice-folder wording (S4-F2), a finding for the fix phase. The step 4 app build is commit " + COMMIT20 + " (R0-17's "
    "fix build), Desktop app run " + DESKTOP20 + " and CI run " + CI20 + ", both green on Linux and Windows; its .deb was "
    "installed here on Linux on 21 Dec at 07:07 UTC with apt-get (exit 0) and smoke-checked with no model call on the throwaway "
    "profile /home/frp/fr-4smoke (R0-02's status).\n\n")
R001_NEW21 = (
    R001_STATUS21 + "As L-01 and L-02 (REST only; GraphQL is refused). Done: (1) Desktop app run " + DESKTOP20 + " and CI "
    "run " + CI20 + " read with gh api REST: conclusion success, head_sha equal to the commit. (2) The artifacts "
    "desktop-ubuntu-22.04 (id 17415181945) and desktop-windows-latest (id 17415110907) of that run, downloaded into "
    "/tmp/frbench/step4/dl/" + DESKTOP20 + "/<name>/ and unzipped there; each zip's sha256 equals the artifact's "
    "digest; no build-* artifact is used for ids.json. The .msi "
    "Forerunner_1.0.4_x64_en-US.msi, which Windows installs (R6-W01), is in /tmp/frbench/step4/dl/" + DESKTOP20
    + "/desktop-windows-latest/msi/. The .deb installed at 07:07 UTC came from the run's earlier build-ubuntu zip "
    "(/tmp/frbench/step4/pkg-037648c9; /tmp/frbench/step4/logs/install.log); that zip's .deb and .AppImage are "
    "byte-identical to the members of desktop-ubuntu-22.04, dpkg --verify forerunner is clean and the package's md5sums "
    "list equals the installed one, so the install stands: the purge and reinstall were not redone, because the "
    "installed files are proven identical (logs/r0-01-installed-vs-deb.txt, logs/r0-01-artifacts-sha256.txt). (3) "
    "/tmp/frbench/step4/ids.json (written at 09:22:29 UTC) holds the commit, the run (head_sha, conclusion 'success'), "
    "the artifacts with their ids and digests, the three installer sha256 values (.deb 16467db0..., .AppImage "
    "3c77db6e..., .msi 30d60a0e...; logs/r0-01-installers-sha256.txt), the install time, and the harness commit "
    + WORK20_SHORT + " with CI run " + WORK20_CI + ". (4) Identity: grep -c 'Use git only to read' in the installed "
    "runtime under /usr/lib/Forerunner/runtime (the text of GIT_READ_ONLY_BRIEF_LINE, "
    "packages/runtime/src/session/executor.ts:714-715) counts 1; the U-115 and U-116 strings are there; all 10 "
    "installed packages/*/src trees are identical to git archive " + COMMIT20 + " (logs/r0-01-identity.txt, "
    "logs/r0-01-pkg-identity.txt, logs/r0-01-diff-src.txt). (5) The installed self-test is ok (exit 0, 2.0 s); its one "
    "note is the known voice-folder wording (S4-F2), a finding for the fix phase (logs/r0-01-self-test.json). (6) Disk (done on "
    "21 Dec at 09:56 UTC, after the downloads): df -h / shows 9.0G available. fr doctor is no longer part of R0-01 "
    "(check 21): it is a source-checkout tool, and a .deb puts no fr command on PATH; run the shell's way on the "
    "throwaway profile, it showed '!! pnpm not found' and '!! config run fr setup', said 'ok container engine docker "
    "(daemon not reachable)', and created a second vault in that profile: four findings for the fix phase "
    "(/tmp/frbench/step4/findings.md, 09:23 UTC; logs/r0-01-fr-doctor.txt). The sandbox's readiness is read in "
    "Settings -> Sandbox (Docker) instead (R0-07; R0-17 step (6)). The live-8 and live-9 commands (R3a) run from "
    "/home/user/Forerunner at " + WORK20 + " (CI run " + WORK20_CI + " green; R3a-01's start check), which changes "
    "only tests/live and docs against " + B20 + " and no app file, so the installed " + B20 + " stays the app build "
    "under test. History: the release commit before the fixes, a08c96180b6100f772b38f79de745bc7de1b0ddf (Desktop app "
    "run 50646573290, CI run 50646573095, green on 20 Dec), is not installed for step 4.")
setv(I["R0-01"], "method", R001_NEW, R001_NEW21, "items[R0-01]")
R001_BAR21 = (
    "Done on 21 Dec (check 21): the run, read with REST, has conclusion 'success' and head_sha equal to the commit; its "
    "artifacts desktop-ubuntu-22.04 and desktop-windows-latest are downloaded and their zips' sha256 equal the digests; "
    "ids.json holds the commit, run id, head_sha, conclusion 'success', artifact names, ids and digests, and the three "
    "installer sha256 values (.deb, .AppImage, .msi); the brief line is in the installed runtime (identity); the "
    "installed packages are identical to the commit's sources; the self-test is ok, and its one note is the known "
    "voice-folder wording (S4-F2), a finding for the fix phase; at least 8 GB of disk free after the download (9.0G).")
setv(I["R0-01"], "bar", "ids.json holds the commit, run id, head_sha, conclusion 'success', artifact names and ids, and "
     "three sha256 values. The brief line is in the installed runtime. The self-test shows no false note. fr doctor "
     "reports no failed item. At least 8 GB of disk free after the download.", R001_BAR21, "items[R0-01]")
setv(I["R0-01"], "evidence", "ids.json; logs/install-*.log; selftest screenshot; fr doctor output.",
     "ids.json; logs/install.log; logs/r0-01-*.txt and logs/r0-01-self-test.json (identity, package identity, artifact "
     "and installer sha256, the installed package against the .deb); findings.md (its R0-01 entries).", "items[R0-01]")
chk_ok(I["R0-01"]["sources"][-2:] == ["/tmp/frbench/step4/ids.json", "/tmp/frbench/step4/logs/r0-01-identity.txt"],
       "fix21 append: items[R0-01].sources")  # check 22: was an append
L001_HOW21 = ("Done on Linux: the installed app is proven to be the tested build, its fingerprints are recorded, the "
              "Windows installer is fetched, and the self-test passed.")
L001_PASS21 = ("Right build, three fingerprints kept, instruction in the installed app, self-test passed, at least 8 GB "
               "free: all met. Its one note, about the voice folder's wording, is a known fault left for fixing.")
setv(L["R0-01"], "how", L001_HOW20, L001_HOW21, "owner R0-01", 35, owner=True)
setv(L["R0-01"], "pass", "A record holds the build's 'success' result and three fingerprints; the instruction is in the "
     "installed app; self-test shows no false note; health check shows no failure; at least 8 GB free.", L001_PASS21,
     "owner R0-01", 35, owner=True)

# ---- P2: R0-03's free part done; --no-sandbox; the build-from-checkout deviation
R003_STATUS21 = (
    "Status (check 21): free part done on 21 Dec (no model call): the UI was built at the installed commit from the "
    "clean 037648c9 checkout wt-s4-join into /tmp/frbench/step4/ui-dist, not from a new worktree under "
    "/tmp/frbench/step4/src, to save disk (logs/ui-build.log); its bundle is byte-identical to the one in the installed "
    "app. up4.sh, down4.sh, lib4.cjs, the per-profile frenv files with their guards, start4.sh and quit4.sh are written "
    "under /tmp/frbench/step4/drive and proven over CDP with no app started (logs/00-proof4-20261221T092258Z.log, "
    "logs/00-proof4b-20261221T092314Z.log, logs/guards4-20261221T092403Z.log). Chromium needs --no-sandbox, because it "
    "runs as root here (logs/chromium-no-sandbox-flag-test.log). Left: the rehearsal's walk (R0-04) and the paid run's "
    "milestones.\n\n")
R003_STEP1_OLD = ("1. Build the UI at the installed commit, from a detached git worktree at <sha> under "
                  "/tmp/frbench/step4/src, into /tmp/frbench/step4/ui-dist.")
R003_STEP1_NEW = ("1. Build the UI at the installed commit into /tmp/frbench/step4/ui-dist, from a clean checkout of that "
                  "commit (done from wt-s4-join at 037648c9, not a new worktree under /tmp/frbench/step4/src, to save "
                  "disk; see the status).")
chk_ok(I["R0-03"]["method"].startswith(R003_STATUS21) and I["R0-03"]["method"].count(R003_STATUS21) == 1,
       "fix21 prefix: items[R0-03].method")  # check 22: was a prefix
chk_try(lambda: (R003_STEP1_NEW in I["R0-03"]["method"] and R003_STEP1_OLD not in I["R0-03"]["method"]), 'fix21 assert: R003_STEP1_NEW in I["R0-03"]["method"] and R003_STEP1_OLD not in I["R0-03"]["method"]')
rep(I["R0-03"], "method", "3. /opt/pw-browsers/chromium --headless=new --remote-debugging-port=9333",
    "3. /opt/pw-browsers/chromium --headless=new --no-sandbox --remote-debugging-port=9333", "items[R0-03]")
rep(I["R0-03"], "method", "--window-size=1440,900. Playwright 1.64.1",
    "--window-size=1440,900 (--no-sandbox because Chromium runs as root here; without it, it exits at once). "
    "Playwright 1.64.1", "items[R0-03]")
rep(I["R0-03"], "evidence", "shots/, real-shots/, ids.json.", "shots/, real-shots/, ids.json; logs/ui-build.log, "
    "logs/00-proof4-*.log and logs/guards4-*.log for the free part (check 21).", "items[R0-03]")
L003_HOW21 = ("Done: the scripts are set up on Linux. They press the app's buttons in a browser copy of the screens "
              "and, at each milestone, screenshot and press the same buttons in the real window.")
setv(L["R0-03"], "how", "On Linux, a script presses the app's buttons in a browser copy of the same screens; at each "
     "milestone it also screenshots the real app window and presses the same 2-5 buttons there.", L003_HOW21,
     "owner R0-03", 35, owner=True)

# ---- P2: R0-11's free part done; a secret scan whose '0 files' can be met
R011_STATUS21 = (
    "Status (check 21): free part done on 21 Dec: the folders exist under /tmp/frbench/step4/, and backup-plan-files.sh "
    "now also prunes step4's src, pkg-*, */ui-assets, ids.json and *daemon*.json, besides its docker, profile*, home*, "
    "api, ledger, judge/dl, dl, logs and ui-dist (a dry listing of what it would stage: "
    "/tmp/frbench/step4/logs/r0-11-backup-dry-listing.txt; the script itself was not run). Left: the daily copy, secret "
    "scan and backup on each test day.\n\n")
R011_SCAN21 = ("run the secret scan (check 21: its pattern is key-shaped, a key prefix followed by 20 or more key "
               "characters, or it skips the app's own UI bundle copies, /tmp/frbench/step4/ui-dist and "
               "smoke/ui-assets, whose placeholder words a bare prefix pattern lists, so '0 files' can be met; R0-06's "
               "exact-value check runs as well), then tar")
chk_ok(I["R0-11"]["method"].startswith(R011_STATUS21) and I["R0-11"]["method"].count(R011_STATUS21) == 1,
       "fix21 prefix: items[R0-11].method")  # check 22: was a prefix
chk_try(lambda: (R011_SCAN21 in I["R0-11"]["method"]), 'fix21 assert: R011_SCAN21 in I["R0-11"]["method"]')
rep(I["R0-11"], "method", "Before R0 starts, add ./step4 (at least step4/docker, step4/profile, step4/api, step4/ledger, "
    "step4/judge/dl, step4/src, step4/dl and ids.json) to the prune list in backup-plan-files.sh.",
    "Done on 21 Dec (see the status): ./step4 (at least step4/docker, step4/profile, step4/api, step4/ledger, "
    "step4/judge/dl, step4/src, step4/dl and ids.json) is in the prune list in backup-plan-files.sh.", "items[R0-11]")
rep(I["R0-11"], "bar", "The secret scan finds 0 files before every backup.", "The secret scan (the key-shaped pattern, "
    "or with the app's own UI bundle copies skipped: method step 3) finds 0 files before every backup.", "items[R0-11]")
L011_HOW21 = ("Done: one folder for each check's screenshots, app records and spending lines is set up on Linux; each "
              "day ends with a scan for secrets, then a backup elsewhere.")
setv(L["R0-11"], "how", "On Linux, keep one folder of screenshots, app records and spending lines for each check; at the "
     "end of each day scan it for secrets, then pack a backup copy elsewhere.", L011_HOW21, "owner R0-11", 35,
     owner=True)
setv(L["R0-11"], "pass", "Every check in the final table points to evidence that exists. The secret scan finds 0 files "
     "before every backup. Each test day has a backup that opens and lists its files.", "Every check in the final "
     "table points to evidence that exists. The scan for real keys finds 0 files before every backup. Each test day "
     "has a backup that opens and lists its files.", "owner R0-11", 35, owner=True)

# ---- P3: R6-W16b's restart at the spend plus CHF 0.40: a raise ('Confirm on this device'), a new task
W16B_RESTART21 = (
    "If the first line says 'too little to wrap up', start again this way (check 21): if the session still runs, press "
    "Stop now (the run indicator's Stop -> 'Stop now': it stops the research task at once and ends the session, so the "
    "small task does not start; apps/ui/src/shell/RunIndicator.tsx:38-42, packages/runtime/src/daemon/server.ts:"
    "3125-3150); cancel the research task (Tasks tab -> Cancel -> 'Cancel task'; its card, if any, is withdrawn: "
    "packages/runtime/src/daemon/server.ts:1942-1982, packages/commands/src/commands/task.ts:807-808); read the month's "
    "spend on Costs and set 'Monthly spending cap' to that spend plus CHF 0.40. Setting CHF 0.40 is a raise and asks "
    "'Confirm on this device' (packages/commands/src/commands/budget.ts:277-284; "
    "apps/ui/src/components/ChangeCardDialog.tsx:123). If it cannot be confirmed, stop and ask, as for the raise to "
    "CHF 12; that variant counts as not run, not failed. Otherwise make a new task with the same text; the cancelled "
    "one stays cancelled (the .ics research task with the file ics-more.md and a task budget of CHF 1.00, by 'New task' "
    "-> 'Add task': no model call, POST /projects/:id/tasks, packages/runtime/src/daemon/server.ts:1794-1822; the small "
    "task stays ready with Low priority, so the new research task runs first). Wait at least 65 s after the raise (the "
    "caps' 60 s cache, packages/runtime/src/daemon/compose.ts:1895-1902), then press Start session with the 'Session "
    "budget (CHF)' field emptied again. None of this makes a model call.")
rep(W16B, "method", "If the first line says 'too little to wrap up', cancel and start again at spend plus CHF 0.40 "
    "(field emptied again).", W16B_RESTART21, "items[R6-W16b]")
rep(W16B, "method", "if it is the task-budget form, cancel, wait 65 s and restart (compose.ts:1899 60 s cache).",
    "if it is the task-budget form, start again as the 'too little to wrap up' step below says, without a cap change: "
    "Stop now, cancel that task, make a new task with the same text (the cancelled one stays cancelled), wait 65 s and "
    "press Start (compose.ts:1899 60 s cache).", "items[R6-W16b]")
W16B_BAR_ADD21 = (" If the restart's raise to the spend plus CHF 0.40 cannot be confirmed on the PC (check 21), the "
                  "method's stop-and-ask applies as well, and that variant counts as not run, not failed.")
rep(W16B, "bar", "If the raise to CHF 12 cannot be confirmed on the PC, this check fails and the method's stop-and-ask "
    "applies.", "If the raise to CHF 12 cannot be confirmed on the PC, this check fails and the method's stop-and-ask "
    "applies." + W16B_BAR_ADD21, "items[R6-W16b]")
chk_try(lambda: (W16B["bar"].endswith(W16B_BAR_ADD21)), 'fix21 assert: W16B["bar"].endswith(W16B_BAR_ADD21)')
rep(W16B, "evidence", "and whether the second Start was pressed and, if not, why (check 20).",
    "and whether the second Start was pressed and, if not, why (check 20); a restart, if made: the stop, the cancelled "
    "task, the new task and the raise to the spend plus CHF 0.40 with its confirmation (check 21).", "items[R6-W16b]")
# the cap then in force feeds check 20's relative reset (O1): the spend plus CHF 0.40 is one of its named branches,
# the new task's card keeps that cap (under CHF 1), and the cancelled task's card is withdrawn and never woken
chk_try(lambda: ("or the spend plus CHF 0.40 after a restart): after the pause, read the month's spend S on Costs" in W16B["method"]), 'fix21 assert: "or the spend plus CHF 0.40 after a restart): after the pause, read the month\'s spend S on')
chk_try(lambda: ("CHF 0.30, the spend plus CHF 0.30 or plus CHF 0.40, or the cap just set" in W16B["method"]), 'fix21 assert: "CHF 0.30, the spend plus CHF 0.30 or plus CHF 0.40, or the cap just set" in W16B["method"')
chk_try(lambda: ("its card keeps the cap it paused at (CHF 0.30, or the spend plus CHF 0.30 or CHF 0.40, under CHF 1" in W16B["method"]), 'fix21 assert: "its card keeps the cap it paused at (CHF 0.30, or the spend plus CHF 0.30 or CHF 0.40, un')
chk_try(lambda: (W16B["method"].index(W16B_RESTART21) < W16B["method"].index(W16B_EXTRA20)), 'fix21 assert: W16B["method"].index(W16B_RESTART21) < W16B["method"].index(W16B_EXTRA20)')

# ---- P4: R0-17 (n/a clause, sha256 wording points to R0-01)
rep(I["R0-17"], "bar", "ids.json names the commit, the Desktop app run id and both sha256 values; fr-4's projects and "
    "ledger rows are unchanged by the reinstall;", "ids.json names the commit, the Desktop app run id, and the artifact "
    "digests and the three installer sha256 values R0-01 records; fr-4's projects and ledger rows before and after the "
    "reinstall: n/a: installed before any run on fr-4;", "items[R0-17]")
rep(I["R0-17"], "evidence", "a Projects screenshot before and after.", "a Projects screenshot before and after: n/a: "
    "installed before any run on fr-4.", "items[R0-17]")
R017_STEP4_21 = R017_STEP4_NEW.replace(
    "the identity check against the new commit and ids.json (the commit, the Desktop app run id and the sha256 of "
    "desktop-ubuntu-22.04 and desktop-windows-latest) are R0-01's free steps at the start of R0.",
    "the identity check against the new commit and ids.json (the commit, the Desktop app run id, the artifact digests "
    "and the three installer sha256 values R0-01 records) are R0-01's free steps, done on 21 Dec (R0-01's status).")
chk_try(lambda: (R017_STEP4_21 != R017_STEP4_NEW), 'fix21 assert: R017_STEP4_21 != R017_STEP4_NEW')
rep(I["R0-17"], "method", R017_STEP4_NEW, R017_STEP4_21, "items[R0-17]")
L017_PASS21 = ("The automatic checks and the app build succeed on that exact version; every test suite passes; the "
               "installed app reports that version; Settings -> Sandbox (Docker) reads Ready.")
setv(L["R0-17"], "pass", "The automatic checks and the app build succeed on that exact version; every test suite passes; "
     "the installed app reports that version; existing projects and spending records are unchanged; Settings -> "
     "Sandbox (Docker) reads Ready.", L017_PASS21, "owner R0-17", 35, owner=True)

# ---- P4: R2-05 and R2-06: record what was seen; the month's form is judged in R6-W16b
R2X_80_OLD21 = ("The 80% words (R0-16 quotes them) are judged here only if another task was ready when the line was "
                "passed; if none was, record 'no task waiting, no 80% words' " + R204_JUDGE20 + ".")
R2X_80_NEW21 = ("The 80% words (R0-16 quotes them): if another task was ready when the line was passed, record what was "
                "seen; if none was, record 'no task waiting, no 80% words'; the month's form is judged in R6-W16b "
                "(R2-04 judges the project's form).")
for x_ in ("R2-05", "R2-06"):
    rep(I[x_], "bar", R2X_80_OLD21, R2X_80_NEW21, f"items[{x_}]")

# ---- P5: page words
R0_PLAIN_OLD21 = "Install the tested build on Linux, prove it is the right one,"
R0_PLAIN_NEW21 = "Check the installed build on Linux (already proven to be the right one),"
rep(pr["plain"], "R0", R0_PLAIN_OLD21, R0_PLAIN_NEW21, "owner plain-runs.plain", None, owner=True)
rep(RUNS["R0"], "plain", R0_PLAIN_OLD21, R0_PLAIN_NEW21, "runs[R0]")
rep(RUNS["R0"], "plain", "Three fixes are made red first before the runs that meet them: the calibration test kit (R0-10, "
    "first, before the tokens arrive), repoRefOf (R0-15) and the 80% line (R0-16); R0-17 joins them into one build that "
    "Linux installs and Windows installs from the same Desktop app run.", "Three fixes were made red first: the "
    "calibration test kit (R0-10), repoRefOf (R0-15) and the 80% line (R0-16); R0-17 joined them into one build, "
    "installed here on Linux; Windows installs it from the same Desktop app run.", "runs[R0]")
INSTALL_ROW = "Install the Linux package (.deb) and start the app for the first time"
INSTALL_HOW21 = ("Check the installed build on Linux: prove it is the exact build made for the tested commit and run "
                 "its self-test (done before the runs).")
setv(row(INSTALL_ROW), "how", "Install the exact build made for the tested commit, prove it is that build, then run the "
     "app's self-test and its health check.", INSTALL_HOW21, "owner coverage.rows[install]", 30, owner=True)
page_rep("P5 done words", 'else "all done before the runs")', 'else "' + DONE_PHRASE21 + '")')
rep(Q["Q10"], "question", "14.5 h of fixes, " + DONE_PHRASE20 + ":", "14.5 h of fixes, " + DONE_PHRASE21 + ":",
    "questions[Q10]")
rep(PQ["Q10"], "question", "14.5 hours of fixes, " + DONE_PHRASE20 + ", plus", "14.5 hours of fixes, " + DONE_PHRASE21
    + ", plus", "owner Q10", None, owner=True)
rep(t, "hours_note", "(R0-10 2, R0-15 4, R0-16 6, R0-17 2.5; " + DONE_PHRASE20 + ")",
    "(R0-10 2, R0-15 4, R0-16 6, R0-17 2.5; " + DONE_PHRASE21 + ")", "totals")
ROW80_HOW21 = ("Fixed before the runs: on Linux, no task starts past a project's 80%; the month's words show only on "
               "your PC, and not at all if money runs short.")
setv(ROW80, "how", ROW80_HOW20, ROW80_HOW21, "owner coverage.rows[80%]", 30, owner=True)
R204_PASS21 = ("Project: budget or 80% stop; if the spending allows it (at least CHF 0.04), another Start runs nothing, "
               "showing the 80% words. Session: 'The session's budget is used'; larger task explained; nothing spent "
               "past limits.")
setv(L["R2-04"], "pass", R204_PASS, R204_PASS21, "owner R2-04", 35, owner=True)

# ---- P6: the free steps done on 21 Dec, where the overview and the calendar list them
rep(p["overview"], "when", "only free work runs: R0's free steps on that build (identity check, ids.json, rehearsal on "
    "the free stand-in model, pass marks);", "only free work runs: R0's free steps on that build (R0-01's identity "
    "check and ids.json, done on 21 Dec; the rehearsal on the free stand-in model; the pass marks);", "overview")
rep(t, "calendar", "installed and smoke-checked here on Linux: the identity check, ids.json, the rehearsal on the free "
    "stand-in model, every pass mark written down);", "installed and smoke-checked here on Linux: the identity check "
    "and ids.json, already done; the rehearsal on the free stand-in model; every pass mark written down);", "totals")
rep(t, "calendar", "on the live-8 and live-9 files, run from a checkout of the work branch at " + WORK20_SHORT + ";",
    "on the live-8 and live-9 files, run from /home/user/Forerunner at " + WORK20_SHORT + " (R3a-01's start check);",
    "totals")

# ---- no word of this round's old texts left live
# (pre_step4_fixes keeps 'branch fix/s4-live8' in R0-10's why: the branch the change was built on, history)
LIVE21 = json.dumps({k: v for k, v in p.items() if k not in ("verification", "pre_step4_fixes")}, ensure_ascii=False)
chk_try(lambda: ("(branch fix/s4-live8)" in FIX010["why"]), 'fix21 assert: "(branch fix/s4-live8)" in FIX010["why"]')
for gone_ in ("if built", "if written", "fix/s4-live8", "fr doctor reports no failed item", "self-test and fr doctor",
              "fr doctor output", "are judged here only if another task was ready", DONE_PHRASE20,
              "cancel and start again at spend plus CHF 0.40", "cancel, wait 65 s and restart",
              "are unchanged by the reinstall", "both sha256 values", "R0-01's free steps at the start of R0",
              "run from a checkout of it", "writes the commit and this run id into ids.json at the start of R0"):
    chk_try(lambda: (gone_ not in LIVE21), 'fix21 assert: gone_ not in LIVE21')
OWN21 = json.dumps([cov, own, pq, pr, pf, rev], ensure_ascii=False)
for gone_ in (DONE_PHRASE20, "Install the tested build on Linux", "Install the exact build",
              "fetch the Windows installer of that build, rerun"):
    chk_try(lambda: (gone_ not in OWN21 and gone_ not in page_src), 'fix21 assert: gone_ not in OWN21 and gone_ not in page_src')
# the other rows' 'unless money runs short' (the cap rows) and 'health check' (R0-09's AppImage row, a server's own
# health check) are not this round's: only the 80% row, R0-01's lines and the install row change
chk_try(lambda: ("unless money runs short" not in ROW80["how"] and ROW80["how"].endswith("and not at all if money runs short.")), 'fix21 assert: "unless money runs short" not in ROW80["how"] and ROW80["how"].endswith("and not at all if')
for s_ in (L["R0-01"]["how"], L["R0-01"]["pass"], row(INSTALL_ROW)["how"], I["R0-01"]["bar"], I["R0-01"]["evidence"]):
    chk_try(lambda: ("health check" not in s_ and "doctor" not in s_), 'fix21 assert: "health check" not in s_ and "doctor" not in s_')
# ---- end of check 21's P1-P6 (check-only on fix21's output) ----
# check 22: fix21's own code on fix21's output: every change holds
GONE21_IN_21 = []
# check 23: fix21's code on fix22's output: the texts check 22 replaced (Q1: R3a-01 and R3a's set-up; Q3, Q4: R6-W16b;
# Q8: R0-17's pass and R0-10's branch words)
GONE21_BY_22 = ['items[R3a-01].method', 'fix21 assert: I["R3a-01"]["method"].startswith(R3A01_START21)', 'runs[R3a].setup',
                'items[R6-W16b].method', 'items[R6-W16b].bar', 'fix21 assert: W16B["bar"].endswith(W16B_BAR_ADD21)',
                'fix21 assert: W16B["method"].index(W16B_RESTART21) < W16B["method"].index(W16B_EXTRA20)',
                'owner R0-17.pass', 'fix21 assert: "(branch fix/s4-live8)" in FIX010["why"]']
# check 24: fix21's code on fix23's output: plus R6-W16b's method (S5, S7 a) and the install row's how (S8 page[9])
GONE21_BY_23 = ['items[R6-W16b].method', 'owner coverage.rows[install].how']
# check 25: fix21's code on fix24's output: plus R0-03's and R0-11's owner how and R0-17's bar (T9)
GONE21_BY_24 = ['owner R0-03.how', 'owner R0-11.how', 'items[R0-17].bar']
# check 26: check 25 replaced no further check 21 text
GONE21_BY_25 = []
# check 27: check 26 replaced no further check 21 text
GONE21_BY_26 = []
# check 28: check 27 replaced no further check 21 text
GONE21_BY_27 = []
assert sorted(chk_gone) == sorted(GONE21_IN_21 + GONE21_BY_22 + GONE21_BY_23 + GONE21_BY_24 + GONE21_BY_25 + GONE21_BY_26
                                  + GONE21_BY_27), chk_gone
chk_gone.clear()
# check 23: fix22's Q1-Q8 below also run in check-only mode on fix22's output (the backup copies); log stays silenced
# =====================================================================================================================
# check 22: Q1-Q8 (check 23: run in check-only mode on fix22's output; its asserts wrapped in chk_try)
# =====================================================================================================================
FRP_MD5_22 = "e2f78c2ce891c60a698439349a7c7c43"
FRP_CMD22 = "`ls -laR /home/frp/fr-p | grep -v ' \\.\\.$' | md5sum`"
FRP_LOG22 = "/tmp/frbench/step4/logs/frp-md5-check.txt"
FREE2_22 = "second free pass running; result in a later round"
ONE_RULE_PC22 = "the one rule for a raise of the cap that cannot be confirmed (the last paragraph, check 22)"
SETUP_BEFORE22 = {x_: RUNS[x_]["setup"] for x_ in ("R1", "R2", "R3b", "R4", "R5c")}
R6_STOPS_BEFORE22 = list(RUNS["R6"]["stops"])

# ---- Q1: R3a's start check runs once; later calls allow only the ledger's own change
LATER22 = (
    "before each later R3a call, `git -C /home/user/Forerunner status --porcelain` may print only "
    "' M tests/live/spend.json' (the committed spend ledger: the cap check reads it before every live call and every "
    "call appends to it, tests/live/src/ledger.ts:4-8) and HEAD may be " + WORK20_SHORT + " or a fix commit recorded "
    "under R3a's stop rule (runs[R3a].stops[0]); anything else stops R3a before that call and the owner is told")
R3A01_START22 = (
    "Start condition (check 22): R3a's start check runs once, before R3a-01's first call (R3a-01, R3a-02, R3a-03 and "
    "R3a-06 all run with cd /home/user/Forerunner): `git -C /home/user/Forerunner rev-parse HEAD` must print " + WORK20
    + " and `git -C /home/user/Forerunner status --porcelain` must print nothing; else R3a stops before any call and "
    "the owner is told. Then, " + LATER22 + ". Already met: " + MAIN_FACT21 + " (R0-10's status).\n\n")
rep(I["R3a-01"], "method", R3A01_START21, R3A01_START22, "items[R3a-01]")
chk_try(lambda: (I["R3a-01"]["method"].startswith(R3A01_START22)), 'fix22 assert: I["R3a-01"]["method"].startswith(R3A01_START22)')
R3A_SETUP_OLD22 = "(R0-10's status; before any call, R3a-01's start check: " + HEAD_CHECK21 + ", else R3a stops before any call)"
R3A_SETUP_NEW22 = ("(R0-10's status; R3a-01's start check, run once before R3a-01's first call: " + HEAD_CHECK21
                   + ", else R3a stops before any call; " + LATER22 + ")")
rep(RUNS["R3a"], "setup", R3A_SETUP_OLD22, R3A_SETUP_NEW22, "runs[R3a]")

# ---- Q2: both R2-05 restarts use R6-W16b's steps (a raise to the spend plus CHF 0.40, a new task)
CANCEL_WAKE22 = (
    "the cancelled task's card cannot wake on the raise: a cancel withdraws the task's open cards "
    "(packages/commands/src/commands/task.ts:807-808: 'WAITS_ON_CARDS.includes(from) || to === \"cancelled\" ? await "
    "withdrawCards(ctx, task.id)'), and the wake reads only open cards and skips a task that does not wait on a person "
    "(packages/runtime/src/session/budget-card.ts:636-645, wakeBudgetWaitsDetailed; :651, 'if (task?.status !== "
    "\"needs_human\") continue;')")
R205_RESTART22 = (
    "start again this way (check 22: R6-W16b's steps; the task-budget form above starts again the same way): (1) if "
    "the session still runs, press Stop now (the run indicator's Stop -> 'Stop now', apps/ui/src/shell/"
    "RunIndicator.tsx:38-42, packages/runtime/src/daemon/server.ts:3125-3150); (2) cancel that task (Tasks tab -> "
    "Cancel -> 'Cancel task', server.ts:1942-1982); (3) read the month's spend on Costs and set 'Monthly spending cap' "
    "to that spend plus CHF 0.40: a raise, which asks 'Confirm on this device' (packages/commands/src/commands/"
    "budget.ts:277-284; apps/ui/src/components/ChangeCardDialog.tsx:123); (4) make a new task with the same text and "
    "a task budget of CHF 1.00 ('New task' -> 'Add task': no model call, POST /projects/:id/tasks, "
    "server.ts:1794-1822); the cancelled one stays cancelled, and " + CANCEL_WAKE22 + "; (5) wait at least 65 s after "
    "the raise (the caps' 60 s cache, packages/runtime/src/daemon/compose.ts:1895-1902), then press Start session "
    "with the 'Session budget (CHF)' field emptied again. None of this makes a model call. If the raise cannot be "
    "confirmed, the one rule for a raise of the cap that cannot be confirmed applies (route (i): R2-05 fails; on "
    "fr-4: the stop-and-ask; see above). After a restart, the new task's run is the one judged.")
R205 = I["R2-05"]
rep(R205, "method", "cancel the run, wait 65 s and start again; count that as a note on the 60 s cache, not as a "
    "failed stop.", "start again as the restart in the source steps below says (check 22: R6-W16b's steps, with the "
    "raise to the spend plus CHF 0.40); count that as a note on the 60 s cache, not as a failed stop.", "items[R2-05]")
rep(R205, "method", "or 'less than its first step may cost (CHF F), so it pauses before that step.', cancel and start "
    "again with spend plus CHF 0.40.", "or 'less than its first step may cost (CHF F), so it pauses before that "
    "step.', " + R205_RESTART22, "items[R2-05]")
R205_RULE22 = (" This is the one rule for any raise of the cap in R2-05 that cannot be confirmed, the restart's raise "
               "to the spend plus CHF 0.40 included (check 22): on its own fresh profile it fails R2-05; on fr-4 the "
               "stop-and-ask below applies.")
rep(R205, "method", "without a stop-and-ask (R2-06 says so).", "without a stop-and-ask (R2-06 says so)." + R205_RULE22,
    "items[R2-05]")
JUDGED22 = "after the pause of the run that is judged (after a restart, the new task's pause)"
rep(R205, "bar", "0 ledger rows after the pause;", "0 ledger rows " + JUDGED22 + ";", "items[R2-05]")
repl(FB["trigger"], 0, "the cap raise back to CHF 40 at its end cannot be confirmed",
    "the cap raise back to CHF 40 at its end, or a restart's raise to the spend plus CHF 0.40 (check 22), cannot be "
    "confirmed", "totals.fallback_if_asked.trigger")
repl(RUNS["R2"]["stops"], 2, "(R2-05's raise back to CHF 40 on fr-4, on route (ii) only,",
     "(R2-05's raise back to CHF 40 on fr-4, or its restart's raise to the spend plus CHF 0.40 there (check 22), on "
     "route (ii) only,", "runs[R2].stops")

# ---- Q3 and Q4: R6-W16b restarts after either pause line; one rule for an unconfirmed raise on the PC
rep(W16B, "method", "If the first line says 'too little to wrap up', start again this way (check 21):",
    "If the first line says 'too little to wrap up' or 'less than its first step may cost', start again this way "
    "(check 21; check 22: after either line):", "items[R6-W16b]")
rep(W16B, "method", "Setting CHF 0.40 is a raise and asks 'Confirm on this device' (packages/commands/src/commands/"
    "budget.ts:277-284; apps/ui/src/components/ChangeCardDialog.tsx:123). If it cannot be confirmed, stop and ask, as "
    "for the raise to CHF 12; that variant counts as not run, not failed.", "Setting the spend plus CHF 0.40 is a raise "
    "and asks 'Confirm on this device' (packages/commands/src/commands/budget.ts:277-284; apps/ui/src/components/"
    "ChangeCardDialog.tsx:123). If it cannot be confirmed, " + ONE_RULE_PC22 + " applies.", "items[R6-W16b]")
rep(W16B, "method", "budget (CHF)' field emptied again. None of this makes a model call. Read every sentence",
    "budget (CHF)' field emptied again. None of this makes a model call; " + CANCEL_WAKE22 + ". After a restart, the "
    "new task's run is the one judged. Read every sentence", "items[R6-W16b]")
rep(W16B, "method", "budget-card.ts:640-662; roomFor, packages/runtime/src/daemon/compose.ts:5581-5586). Then read Costs "
    "again. If the spend is not at or past 80% of the cap and below it, or the raise could not be confirmed, or S is "
    "below CHF 0.04, do not press Start:", "budget-card.ts:640-662; roomFor, packages/runtime/src/daemon/compose.ts:"
    "5581-5586). If such a raise cannot be confirmed, " + ONE_RULE_PC22 + " applies, and the second Start is not "
    "pressed. Then read Costs again. If the spend is not at or past 80% of the cap and below it, or S is below CHF "
    "0.04, do not press Start:", "items[R6-W16b]")
W16B_RESET_OLD22 = (
    "Then read Costs again. If the spend is not at or past 80% of the cap and below it, or the raise could not be "
    "confirmed, or S is below CHF 0.04, do not press Start:")
chk_try(lambda: (W16B_EXTRA20.count(W16B_RESET_OLD22) == 1), 'fix22 assert: W16B_EXTRA20.count(W16B_RESET_OLD22) == 1')
W16B_EXTRA22 = W16B_EXTRA20.replace(W16B_RESET_OLD22, "If such a raise cannot be confirmed, " + ONE_RULE_PC22 + " applies, "
                                    "and the second Start is not pressed. Then read Costs again. If the spend is not at "
                                    "or past 80% of the cap and below it, or S is below CHF 0.04, do not press Start:", 1)
chk_try(lambda: (W16B["method"].count(W16B_EXTRA22) == 1), 'fix22 assert: W16B["method"].count(W16B_EXTRA22) == 1')
W16B_RULE22 = (
    "One rule for a raise of the cap that cannot be confirmed with 'Confirm on this device' on the PC (check 22), "
    "whichever raise it is (the restart's raise to the spend plus CHF 0.40, the reset's raise, or the raise to CHF 12, "
    "check 17): that is a failed check (Variant C, a finding); Variant A counts as not run if its words were not yet "
    "seen; and the stop-and-ask applies (on the PC it does what totals.fallback_if_asked does on Linux; "
    "runs[R6].stops[4]):")
rep(W16B, "method", "If the raise to CHF 12 cannot be confirmed on the PC (check 17): that is a failed check (Variant "
    "C), and the stop-and-ask applies:", W16B_RULE22, "items[R6-W16b]")
rep(W16B, "bar", "0 ledger rows after the pause and before the raise to CHF 12, in every branch of the cap's reset;",
    "0 ledger rows " + JUDGED22 + " and before the raise to CHF 12, in every branch of the cap's reset;",
    "items[R6-W16b]")
rep(W16B, "bar", "(a spend below CHF 0.04 among the cases), or the cap's raise could not be confirmed, the second "
    "Start is not pressed", "(a spend below CHF 0.04 among the cases), the second Start is not pressed",
    "items[R6-W16b]")
NO_80_W16B22 = NO_80_W16B20.replace("(a spend below CHF 0.04 among the cases), or the cap's raise could not be "
                                    "confirmed, the second Start is not pressed", "(a spend below CHF 0.04 among the "
                                    "cases), the second Start is not pressed", 1)
chk_try(lambda: (NO_80_W16B22 != NO_80_W16B20 and NO_80_W16B22 in W16B["bar"]), 'fix22 assert: NO_80_W16B22 != NO_80_W16B20 and NO_80_W16B22 in W16B["bar"]')
W16B_BAR_RULE22 = (
    "If any raise of the cap in this check cannot be confirmed on the PC (the restart's raise to the spend plus CHF "
    "0.40, the reset's raise or the raise to CHF 12), this check fails (Variant C, a finding), Variant A counts as not "
    "run if its words were not yet seen, the second Start is not pressed, and the method's stop-and-ask applies "
    "(check 22: one rule).")
rep(W16B, "bar", "If the raise to CHF 12 cannot be confirmed on the PC, this check fails and the method's stop-and-ask "
    "applies." + W16B_BAR_ADD21, W16B_BAR_RULE22, "items[R6-W16b]")
repl(RUNS["R6"]["stops"], 4, "R6-W16b's raise to CHF 12 cannot be confirmed on the PC: a failed check;",
     "R6-W16b's raise to CHF 12 (or, by the same rule, its restart's or its reset's raise; check 22) cannot be "
     "confirmed on the PC: a failed check;", "runs[R6].stops")
repl(p["windows"]["facts"], 7, "If R6-W16b's raise to CHF 12 cannot be confirmed on the PC,",
     "If R6-W16b's raise to CHF 12 (or, by the same rule, its restart's or its reset's raise; check 22) cannot be "
     "confirmed on the PC,", "windows.facts")
W16B_HOW22 = ("First paid Windows check: new project, cap CHF 0.30, two tasks; after the pause, maybe reset the cap; "
              "Start again only at 80–99%; raise to CHF 12. Any unconfirmed raise: I stop and ask.")
chk_try(lambda: (len(W16B_HOW22.split()) == 34), 'fix22 assert: len(W16B_HOW22.split()) == 34')
W16B_PASS22 = ("Pause words as on Linux, no Continue; any second Start runs nothing, with the 80% words; nothing spent "
               "from the judged pause (after a restart, the new task's) to the raise; raise confirmed; Done.")
setv(L["R6-W16b"], "how", W16B_HOW20, W16B_HOW22, "owner R6-W16b", 35, owner=True)
setv(L["R6-W16b"], "pass", W16B_PASS20, W16B_PASS22, "owner R6-W16b", 35, owner=True)
PAGE_RULE_OLD22 = ('"CHF 12 at the start instead. If that raise cannot be confirmed on your PC, I stop and ask you. With "\n'
                   '             "a yes, you type')
PAGE_RULE_ADD22 = ("If this check has to be started again, the cap is raised a little first; if that raise cannot be "
                   "confirmed either, I also stop and ask you, and the same goes for any other raise of the cap during "
                   "this check.")
PAGE_RULE_NEW22 = ('"CHF 12 at the start instead. If that raise cannot be confirmed on your PC, I stop and ask you. "\n'
                   '             "' + PAGE_RULE_ADD22 + ' With "\n'
                   '             "a yes, you type')
page_rep("Q4 one rule", PAGE_RULE_OLD22, PAGE_RULE_NEW22)

# ---- Q5 and Q6: R0-09's done parts, no fr doctor in its bar, the update check on the owner's PC
R009 = I["R0-09"]
R009_STATUS22 = (
    "Status (check 22): parts (1) and (3) done on 21 Dec, free and with no model call. (1) The AppImage of the step 4 "
    "build, run extracted with --appimage-extract as frp (FUSE cannot be used here: /dev/fuse is root-only and there is "
    "no libfuse.so.2), started on a second empty profile to the setup assistant (logs/r009-appimage-evidence.txt; "
    "shots/appimage/r01-setup-welcome.png). (3) On the no-key profile /home/frp/fr-4-nokey, after 'Set up later', "
    "'add a task: x' in chat answered that no model key or subscription is set up yet and where to add one (Settings → "
    "Accounts and keys → Open the setup assistant), with the ledger at 0 before and after "
    "(logs/r009-nokey-20261221T100935Z.log); a finding: the typed 'add a task: x' added nothing, and the answer does "
    "not say why (no project yet). fr doctor is no longer part of R0-09 (as for R0-01, check 21): the AppImage's "
    "bundled CLI showed the .deb's notes (no fr command shipped, '!! pnpm not found', '!! config run fr setup', 'ok "
    "container engine docker (daemon not reachable)' while Docker is not running, a second vault config/vault.json and "
    "vault.key, and exit code 1, the 10:34 UTC correction), all findings for the fix phase (/tmp/frbench/step4/"
    "findings.md; logs/r009-appimage-fr-doctor.txt). (2) The update check is not tried on Linux: step P's older "
    "version is no longer installed (the 037648c9 .deb went in over it at 07:07 UTC), and reinstalling it would undo "
    "R0-01's proof that the installed files are that build; R6-W13 carries it on the owner's PC, if the PC has an "
    "older version. Left: parts (4) to (7).\n\n")
chk_ok(R009["method"].startswith(R009_STATUS22) and R009["method"].count(R009_STATUS22) == 1,
       "fix22 prefix: items[R0-09].method")  # check 23: was a prefix
rep(R009, "method", "(1) AppImage on a second empty profile (with --appimage-extract-and-run if FUSE is missing), fr "
    "doctor (S4-02).", "(1) Done (see the status): the AppImage on a second empty profile, run extracted because FUSE "
    "is missing here (S4-02).", "items[R0-09]")
rep(R009, "method", "(2) Draft: before the purge in R0-01, make a project on a scratch profile with "
    "FORERUNNER_DAEMON_PROVIDER=fake on step P's installed version, install the new .deb over it, check the project, "
    "its costs and settings are kept, then purge (S4-75 on Linux).", "(2) Not tried on Linux (check 22; see the "
    "status): step P's older version is no longer installed, and reinstalling it would undo R0-01's proof; R6-W13 "
    "carries the update check on the owner's PC, if it has an older version (S4-75).", "items[R0-09]")
rep(R009, "method", "(3) A no-key profile /home/frp/fr-4-nokey:", "(3) Done (see the status): a no-key profile "
    "/home/frp/fr-4-nokey:", "items[R0-09]")
rep(R009, "bar", "AppImage starts to the setup assistant; fr doctor no failed item. The update keeps project, key and "
    "costs (draft). 'add a task: x' with no key gives one sentence that says a key is needed and where.",
    "AppImage starts to the setup assistant (done on 21 Dec: met). The update check is not tried on Linux (check 22): "
    "R6-W13 carries it on the owner's PC. 'add a task: x' with no key gives one sentence that says a key is needed and "
    "where (done on 21 Dec: met; that it added nothing without saying why is a finding).", "items[R0-09]")
rep(R009, "unsure", "Whether FUSE works in the container; whether step P's old version is still installable for the "
    "update check (if not, the Linux update check is recorded as not tried and Windows W-13 carries it).",
    "FUSE cannot be used here (the AppImage ran extracted). Step P's old version is gone, so the Linux update check is "
    "not tried and R6-W13 carries it (check 22).", "items[R0-09]")
setv(R009, "evidence", "shots/r0-*.png, logs/appimage-*.log, api/projects-*.json.", "shots/r0-*.png, shots/appimage/, "
     "shots/nokey/, logs/r009-appimage-*.txt and logs/r009-nokey-*.log (parts (1) and (3)), api/projects-*.json.",
     "items[R0-09]")
rep(I["R6-W13"], "unsure", "otherwise that step is skipped and recorded as not tried.", "otherwise that step is "
    "skipped and recorded as not tried. It also carries R0-09's update check, not tried on Linux (check 22): if the PC "
    "has no older version installed, installing over an older one is not tried either and is recorded so.",
    "items[R6-W13]")
L009_TITLE22 = "Free checks: AppImage, no-key chat, joining projects, renaming, extensions, Find skills"
L009_HOW22 = ("On Linux: AppImage start and no-key chat (both done); join two projects; rename the agent; add catalog "
              "extensions, Confirm one, Cancel one; Find skills without the test token. Updating is checked on your PC.")
L009_PASS22 = ("AppImage reaches setup; with no key, chat says where to add one (both met); joined project keeps both "
               "lists; new name in header; permissions shown, Confirm enables, Cancel adds nothing; Find skills "
               "fetches nothing.")
setv(L["R0-09"], "title", "Free checks: AppImage, update, no-key chat, joining projects, renaming, extensions, Find "
     "skills", L009_TITLE22, "owner R0-09", 12, owner=True)
setv(L["R0-09"], "how", "On Linux: start the AppImage; update an old version; chat with no key; join two projects; "
     "rename the agent; add catalog extensions, Confirm one, Cancel one; Find skills on a profile without the test "
     "token.", L009_HOW22, "owner R0-09", 35, owner=True)
setv(L["R0-09"], "pass", "AppImage reaches setup; update keeps projects; no key: chat says where to add one; joined "
     "project keeps both lists; new name in header; permissions shown, Confirm enables, Cancel adds nothing; Find "
     "skills opens, nothing fetched.", L009_PASS22, "owner R0-09", 35, owner=True)
APPIMAGE_ROW = "Start the Linux AppImage instead of the package"
UPDATE_ROW = "Check for updates; installing over an older version keeps your projects"
APPIMAGE_HOW22 = ("Done: the AppImage started on a second empty profile and reached the setup assistant, with no model "
                  "money spent.")
UPDATE_HOW22 = ("On your PC, if it has an older version, install the new build over it; projects, keys and costs must "
                "stay; Updates must tell the truth. Not tried on Linux.")
setv(row(APPIMAGE_ROW), "how", "Start the AppImage on a second empty profile, reach the setup assistant and run the "
     "health check, with no model money spent.", APPIMAGE_HOW22, "owner coverage.rows[appimage]", 30, owner=True)
setv(row(UPDATE_ROW), "items", ["R0-09", "R6-W13"], ["R6-W13"], "owner coverage.rows[update]")
setv(row(UPDATE_ROW), "platforms", "Linux and Windows", "Windows", "owner coverage.rows[update]")
setv(row(UPDATE_ROW), "how", "Install the new build over the older one on Linux and on your PC; projects, keys and "
     "costs must stay, and Updates must tell the truth.", UPDATE_HOW22, "owner coverage.rows[update]", 30, owner=True)

# ---- Q7: R0-04's rehearsal to the stand-in's real limits
R004 = I["R0-04"]
R004_STATUS22 = (
    "Status (check 22): a first free pass was done on 21 Dec, 09:30-10:27 UTC, on throwaway profiles with the stand-in "
    "model and no paid call (/tmp/frbench/step4/findings.md, its R0-04 lines; logs/rehearsal-*.log; shots/rehearsal/; "
    "the drivers r-01 to r-16 in /tmp/frbench/step4/drive). Walk 3, on /home/frp/fr-4-rehearsal "
    "(logs/rehearsal-20261221T100027Z.log), passed steps 1 start, 2 setup, 3 Done words, 4 the monthly cap lowered to "
    "CHF 40 in chat, 5 the Sandbox card, 6 project, 9 project and session budgets, 12 skills, 13 costs, 15 Cancel task "
    "and 16 Quit. Not reachable on the stand-in: 7 plan and 8 approve (the stand-in echoes, so the intake fails: "
    "'Planning failed: Claude's plan could not be read'), and 14 merge (no task reaches review on a local-folder "
    "project). Steps 10 session and 11 stop were not run there, because a credential was saved: with any credential "
    "saved, even the setup assistant's subscription placeholder, the app never uses the stand-in beside it "
    "(packages/runtime/src/wiring/billing-pick.ts:635-658, 'a fake source is a stand-in for an install without "
    "credentials; never used beside a real source') and runs a subscription through the Agent SDK (:778), so walk 1's "
    "Start sent the placeholder to Anthropic (refused, 0 tokens, 0 cost), and the SDK wrote /home/frp/.claude, "
    "/home/frp/.claude.json and /tmp/claude-30033, removed at 10:26 UTC. Every stand-in call is priced into the ledger "
    "(walk 3: 6 rows, fake-sonnet and fake-haiku, USD 0.0014; logs/ledger-rehearsal3-final.txt). Findings for the fix "
    "phase, by name: 'Preview and apply' (Budget per session) stays busy for 31.5 s; the Costs screens name stand-in "
    "calls 'Your Claude subscription'; 'Waiting for Claude… Cancel' stays until a reload; the Start dialog fills CHF "
    "3.00 against a CHF 0.50 project budget and shows no project figure; with no key, 'add a task' adds nothing and "
    "does not say why (R0-09). Steps 10 and 11 on a profile with no credential saved, part (b)'s seeding, the 'Not "
    "now' path and a scripted stand-in for plan, review and merge: " + FREE2_22 + ".\n\n")
chk_ok(R004["method"].startswith(R004_STATUS22) and R004["method"].count(R004_STATUS22) == 1,
       "fix22 prefix: items[R0-04].method")  # check 23: was a prefix
R004_NOCRED22 = (
    " Every walk that presses Start runs on a profile with no credential saved, never even the setup assistant's "
    "subscription placeholder (check 22): before Start, GET /setup shows github, anthropicApiKey and subscription all "
    "false (packages/runtime/src/setup/routes.ts:138-144, :245); if /home/frp/.claude or /home/frp/.claude.json "
    "appears during a walk, stop the walk, remove only what it made, and record it.")
rep(R004, "method", "FORERUNNER_DAEMON_PROVIDER=fake in the env -i allowlist.", "FORERUNNER_DAEMON_PROVIDER=fake in the "
    "env -i allowlist." + R004_NOCRED22, "items[R0-04]")
R004_BAR22 = (
    "logs/rehearsal-*.log shows every driver finished, or ended at a step the stand-in cannot do, written down as such; "
    "steps 7 (plan), 8 (approve) and 14 (merge) are first seen in the paid runs, unless the second free pass finds a "
    "scripted stand-in (" + FREE2_22 + "). Every walk that pressed Start ran on a profile with no credential saved "
    "(GET /setup before Start), and no /home/frp/.claude or /home/frp/.claude.json appeared. The profile's "
    "desktop-shell.log or daemon-shell.log contains the line 'the daemon runs on the stand-in model \"fake\"'. The "
    "rehearsal ledger has no row with a real model name (the stand-in's fake-* rows are priced and expected).")
setv(R004, "bar", "logs/rehearsal-*.log shows every driver finished, or ended at a step the stand-in cannot do, written "
     "down as such. The app log contains the line 'the daemon runs on the stand-in model \"fake\"'. The rehearsal "
     "ledger is 0.", R004_BAR22, "items[R0-04]")
setv(R004, "unsure", "How far the fake provider gets: whether setup demands a working key, and whether plans and tasks "
     "give usable answers. The rehearsal finds this out. Only 'fake' works on an install; 'bench' needs the "
     "repository's testenv/. Part (b) may find no way to put files into an app-made project without a push; then "
     "R3b-08 is used.", "How far the stand-in gets beyond walk 3 (steps 10 and 11 with no credential saved, part (b)'s "
     "seeding, a scripted stand-in for plan, review and merge): " + FREE2_22 + ". Only 'fake' works on an install; "
     "'bench' needs the repository's testenv/. Part (b) may find no way to put files into an app-made project without "
     "a push; then R3b-08 is used.", "items[R0-04]")
setv(R004, "evidence", "logs/rehearsal-*.log, shots/rehearsal/, logs/app-rehearsal.log.", "logs/rehearsal-*.log, "
     "shots/rehearsal/, the profile's desktop-shell.log and daemon-shell.log (copied as logs/app-rehearsal-*.log), "
     "logs/ledger-rehearsal*-final.txt, the GET /setup answer before each Start, findings.md (its R0-04 lines).",
     "items[R0-04]")
L004_HOW22 = ("On Linux, walk every step with the free stand-in model in a throwaway profile with no key or sign-in "
              "saved; also try adding project files and skills. First pass done; a second is under way.")
L004_PASS22 = ("Every step finished, or stopped where the stand-in cannot go and was noted (planning, approving "
               "and merging may first be seen in the paid runs). The app's logs name the stand-in; no real money "
               "spent.")
setv(L["R0-04"], "how", "On Linux, walk every step on the installed app with the free stand-in model, in a throwaway "
     "profile, fixing the test scripts until it runs unaided. Also try adding project files and skills.", L004_HOW22,
     "owner R0-04", 35, owner=True)
setv(L["R0-04"], "pass", "Every step finished, or stopped at a point the stand-in cannot do and was written down as "
     "such. The app log says it runs on the stand-in model. Nothing is spent.", L004_PASS22, "owner R0-04", 35,
     owner=True)

# ---- Q7: R0-07's 'missing' state cannot be shown here
R007 = I["R0-07"]
rep(R007, "method", "Settings -> 'Sandbox (Docker)' with no engine (missing).", "Settings -> 'Sandbox (Docker)' with no "
    "engine running (here the card reads 'Docker is installed but not running.', because the docker CLI is installed: "
    "the 'missing' state cannot be shown on this machine; check 22).", "items[R0-07]")
R007_MISSING22 = (" 'Missing' is read on the owner's PC instead, in R6-W07, if Docker is absent there; else it is "
                  "recorded as not tested, with the reason (both machines have Docker), at no cost.")
chk_ok(R007["method"].endswith(R007_MISSING22) and R007["method"].count(R007_MISSING22) == 1,
       "fix22 suffix: items[R0-07].method")  # check 23: was a suffix
rep(R007, "bar", "Each card state matches docs/setup-guide.md:206-226.", "Each card state shown matches "
    "docs/setup-guide.md:206-226 (stopped, running and ready here; 'missing' on the owner's PC only if Docker is absent "
    "there, else recorded as not tested: check 22).", "items[R0-07]")
rep(R007, "evidence", "shots/sandbox-{missing,stopped,running,ready}.png,", "shots/sandbox-{stopped,running,ready}.png "
    "('missing': R6-W07 on the PC, or recorded as not tested),", "items[R0-07]")
rep(I["R6-W07"], "method", "Source steps (map-windows.json W-07): (1)", "For R0-07 (check 22): if Docker is absent on "
    "the PC, first read the card's 'missing' step and screenshot it, before Docker Desktop is set up; if Docker is "
    "installed, record 'missing not tested: Docker is installed on both machines'. No model call.\n\nSource steps "
    "(map-windows.json W-07): (1)", "items[R6-W07]")
L007_HOW22 = ("On Linux, finish setup and read the Done step; open Settings -> 'Sandbox (Docker)' with Docker stopped and "
              "running ('missing' only on your PC, if Docker is absent there); download the sandbox; Check again.")
setv(L["R0-07"], "how", "On Linux, finish setup and read the Done step; then open Settings -> 'Sandbox (Docker)' with "
     "Docker missing, stopped and running; press 'Download the sandbox (<size>)', watch it reach ready, press Check "
     "again.", L007_HOW22, "owner R0-07", 35, owner=True)
SANDBOX_ROW = "Download the sandbox; Settings, Sandbox (Docker) shows each state"
SANDBOX_HOW22 = ("Walk the sandbox card through stopped, running and ready on Linux and your PC, download included, "
                 "against the guide; 'missing' only on your PC, if Docker is absent.")
setv(row(SANDBOX_ROW), "how", "Walk the sandbox card through missing, stopped, running and ready on Linux and your PC, "
     "download included, and compare its words with the guide.", SANDBOX_HOW22, "owner coverage.rows[sandbox]", 30,
     owner=True)

# ---- Q7: R0-13 done
R013 = I["R0-13"]
R013_STATUS22 = (
    "Status (check 22): done on 21 Dec, 10:05-10:06 UTC, free and with no model call, on the throwaway home "
    "/home/frp/fr-4-vault (deleted afterwards): its config/config.json was {\"version\":1,\"profile\":\"step4\"} before "
    "the first start (written at 10:05:29 UTC); the setup assistant showed and setup was finished; the daemon logged "
    "'vault created' for config/vault.step4.json at 10:05:33 UTC; after setup and the Finish restart the only vault "
    "files were config/vault.step4.json and config/vault.step4.key, and config.json still named step4 "
    "(/tmp/frbench/step4/logs/r013-vault-evidence.txt, file names only; shots/vault/). So R6-W01 keeps the Windows "
    "Credential Manager route; the file fallback in the bar is not needed.\n\n")
chk_ok(R013["method"].startswith(R013_STATUS22) and R013["method"].count(R013_STATUS22) == 1,
       "fix22 prefix: items[R0-13].method")  # check 23: was a prefix
chk_ok(R013["bar"].startswith("Done on 21 Dec (check 22): all three parts met (the status). ")
       and R013["bar"].count("Done on 21 Dec (check 22)") == 1, "fix22 prefix: items[R0-13].bar")  # check 23: was a prefix
setv(R013, "evidence", "logs/r0-13-*.log, the config.json before and after (no key value), the vault file names.",
     "logs/r013-vault-evidence.txt (done on 21 Dec: the config.json before and after, no key value, and the vault file "
     "names), shots/vault/.", "items[R0-13]")
setv(R013, "unsure", "Built from code reading; this item is the check.", "Built from code reading; done on 21 Dec, all "
     "three parts met. On Windows the entries' names are R6-W02's check.", "items[R0-13]")
setv(R013, "status", "draft", "firm", "items[R0-13]")
setv(L["R0-13"], "status", "draft", "firm", "owner R0-13")
L013_HOW22 = ("Done on Linux, at no cost, rehearsing the Windows set-up: the app started in a throwaway home pre-set to "
              "profile 'step4', on the stand-in model, and setup was completed.")
L013_PASS22 = ("Setup assistant shows; the key is stored under profile step4; step4 is still the profile after setup: "
               "all met, so the Windows Credential Manager check stays planned.")
setv(L["R0-13"], "how", "On Linux, at no cost, rehearsing the Windows set-up: start the app in a throwaway home pre-set "
     "to profile 'step4', on the stand-in model, and save a stand-in key in setup.", L013_HOW22, "owner R0-13", 35,
     owner=True)
setv(L["R0-13"], "pass", "Setup assistant shows; the key is stored under profile step4; step4 is still the profile "
     "after setup. If not, Windows keeps keys in a file and the Windows Credential Manager check is marked not tried.",
     L013_PASS22, "owner R0-13", 35, owner=True)
DRAFTS_BEFORE22 = list(p["draft_items"])
setv(p, "draft_items", DRAFTS_BEFORE22, [x_ for x_ in DRAFTS_BEFORE22 if x_ != "R0-13"], "plan")
chk_ok("R0-13" not in p["draft_items"] and len(p["draft_items"]) == 55, "fix22: plan.draft_items")  # check 23: DRAFTS_BEFORE22 is fix22's output here

# ---- Q7: every fr-p 'unchanged' check uses the form that leaves out the '..' lines
R002 = I["R0-02"]
rep(R002, "method", "Take a listing of /home/frp/fr-p (find, with times) before R0 to compare in R7-03.", "Check "
    "/home/frp/fr-p with " + FRP_CMD22 + " (the '..' lines are left out: they describe /home/frp itself, which changes "
    "whenever a throwaway profile is made or removed under /home/frp; check 22); its baseline (done on 21 Dec at 10:15 "
    "UTC) is " + FRP_MD5_22 + " (" + FRP_LOG22 + "), and R7-03 compares against it.", "items[R0-02]")
rep(R002, "bar", "/home/frp/fr-p is unchanged against the listing taken before R0.", "/home/frp/fr-p is unchanged: "
    + FRP_CMD22 + " prints the 10:15 UTC baseline " + FRP_MD5_22 + ".", "items[R0-02]")
R703 = I["R7-03"]
rep(R703, "bar", "/home/frp/fr-p is unchanged against the listing taken before R0 (with Q12 yes: only its vault files "
    "are gone).", "/home/frp/fr-p is unchanged: " + FRP_CMD22 + " prints the 10:15 UTC baseline " + FRP_MD5_22
    + " (with Q12 yes: it prints it just before the vault files are deleted, and afterwards only those files are "
    "gone).", "items[R7-03]")
SHARED_LIST22 = (
    "the Agent SDK's files on the subscription route (/home/frp/.claude, /home/frp/.claude.json, /tmp/claude-30033), "
    "frp's webview storage (~/.local/share/app.forerunner.desktop), the tsx cache (/tmp/tsx-30033) and Docker")
R703_STEP2_ADD22 = (
    " Before and after, " + FRP_CMD22 + " is compared with the 10:15 UTC baseline " + FRP_MD5_22 + " (R0-02; with "
    "Q12 yes, just before the vault files are deleted). List the shared state that FORERUNNER_HOME does not separate "
    "(check 22): " + SHARED_LIST22 + " (step 7). Remove the Agent SDK files that step 4 made; the webview storage and "
    "the tsx cache are listed for the owner and removed only with his OK, since step P's profile shares them.")
rep(R703, "method", "without that yes it stays as it is. 3. Run the final secret scan", "without that yes it stays as "
    "it is." + R703_STEP2_ADD22 + " 3. Run the final secret scan", "items[R7-03]")

# ---- Q7: the paid runs' set-up names the shared state; R1's first run is not a fully cold start
SHARED22 = (
    "Shared state that FORERUNNER_HOME does not separate (check 22): " + SHARED_LIST22 + "; before each paid run, "
    "record whether /home/frp/.claude* exists (ls -d /home/frp/.claude*); after the runs, R7-03 lists it for clean-up.")
COLD22 = (" R1's first run on fr-4 is not a fully cold start: frp's webview storage and the tsx cache are already there "
          "(R0-02's unsure).")
for x_ in ("R1", "R2", "R3b", "R4", "R5c"):  # check 23: was a suffix; SETUP_BEFORE22 is rebuilt as check 22 saw it
    suf_ = " " + SHARED22 + (COLD22 if x_ == "R1" else "")
    if chk_ok(RUNS[x_]["setup"].endswith(suf_) and RUNS[x_]["setup"].count(SHARED22) == 1, f"fix22 suffix: runs[{x_}].setup"):
        SETUP_BEFORE22[x_] = RUNS[x_]["setup"][:-len(suf_)]

# ---- Q8: nits
rep(I["R0-03"], "method", "4. lib.cjs (step P's) injects", "4. drive/lib4.cjs injects", "items[R0-03]")
rep(I["R3a-02"], "method", "green).The file tests/live/test/live-8-critic-skills.live.test.ts is built in R0-10 as "
    "follows (draft).", "green). The file tests/live/test/live-8-critic-skills.live.test.ts (built in R0-10) does the "
    "following:", "items[R3a-02]")
rep(I["R3a-03"], "method", "docs/maintainers/testing.md:2530-2531, :2545-2546 on merge/s4-live8)",
    "docs/maintainers/testing.md:2530-2531, :2545-2546 at " + WORK20_SHORT + ")", "items[R3a-03]")
rep(I["R3a-06"], "method", "(docs/maintainers/testing.md:2392-2422 on merge/s4-live8)",
    "(docs/maintainers/testing.md:2392-2422 at " + WORK20_SHORT + ")", "items[R3a-06]")
rep(RUNS["R3a"], "setup", "the line numbers cited 'on merge/s4-live8' are the same there, re-read for check 20",
    "the line numbers cited are those at " + WORK20_SHORT + ", re-read for check 22", "runs[R3a]")
rep(RUNS["R3a"], "setup", "docs/maintainers/testing.md:4505, :4539 on merge/s4-live8",
    "docs/maintainers/testing.md:4505, :4539 at " + WORK20_SHORT, "runs[R3a]")
for x_ in ("R3a-02", "R3a-03", "R3a-06"):
    setv(I[x_], "cost_basis", I[x_]["cost_basis"], I[x_]["cost_basis"].replace(" on merge/s4-live8", " at "
         + WORK20_SHORT), f"items[{x_}]")
rep(FIX010, "why", "are a separate free test-only change (branch fix/s4-live8), dry-run offline and accepted by an "
    "independent review and a recheck, and are joined on the work branch at 300fd2d7", "are a separate free test-only "
    "change, dry-run offline and accepted by an independent review and a recheck, and joined on the work branch at "
    "300fd2d7", "pre_step4_fixes[R0-10]")
setv(cov, "commit", "a08c96180b6100f772b38f79de745bc7de1b0ddf", COMMIT20, "owner coverage")
rep(I["R0-17"], "bar", "the installed runtime reports that commit (R0-01's identity check)", "the installed files equal "
    "that commit's build (R0-01's identity check)", "items[R0-17]")
L017_PASS22 = L017_PASS21.replace("the installed app reports that version", "the installed app is proven to be that "
                                  "exact build")
chk_try(lambda: (L017_PASS22 != L017_PASS21), 'fix22 assert: L017_PASS22 != L017_PASS21')
setv(L["R0-17"], "pass", L017_PASS21, L017_PASS22, "owner R0-17", 35, owner=True)

# ---- no word of this round's old texts left live
LIVE22 = json.dumps({k: v for k, v in p.items() if k not in ("verification", "changes_after_review")},
                    ensure_ascii=False)
OWN22 = json.dumps([cov, own, pq, pr, pf, rev], ensure_ascii=False)
for gone_ in ("not run, not failed", "Setting CHF 0.40 is a raise", "or the raise could not be confirmed",
              "or the cap's raise could not be confirmed",
              "cancel the run, wait 65 s and start again", "fr doctor no failed item", "before the purge in R0-01",
              "listing taken before R0", "(find, with times)", "The rehearsal ledger is 0", "lib.cjs (step P's)",
              "green).The file", "on merge/s4-live8", "fix/s4-live8", "installed runtime reports",
              "with no engine (missing)", "before any call, R3a-01's start check"):
    chk_try(lambda: (gone_ not in LIVE22), 'fix22 assert: gone_ not in LIVE22')
for gone_ in ("run the health check", "update an old version", "installed app reports that version",
              "Docker missing, stopped and running", "through missing, stopped", "The app log says it runs on the stand-in"):
    chk_try(lambda: (gone_ not in OWN22), 'fix22 assert: gone_ not in OWN22')
chk_try(lambda: ("a08c96180b6100f772b38f79de745bc7de1b0ddf" not in json.dumps(cov)), 'fix22 assert: "a08c96180b6100f772b38f79de745bc7de1b0ddf" not in json.dumps(cov)')
# R2-06's copy of the source steps keeps its own restart line (Variant B; Q2 names R2-05's restarts only)
chk_try(lambda: ("cancel and start again with spend plus CHF 0.40." not in R205["method"]), 'fix22 assert: "cancel and start again with spend plus CHF 0.40." not in R205["method"]')
chk_try(lambda: (LIVE22.count("cancel and start again with spend plus CHF 0.40.") == 1 and \
    "cancel and start again with spend plus CHF 0.40." in I["R2-06"]["method"]), 'fix22 assert: LIVE22.count("cancel and start again with spend plus CHF 0.40.") == 1 and \\ "cancel and st')

# ---- end of check 22's Q1-Q8 (check-only on fix22's output) ----
# check 23: fix22's own code on fix22's output: every change holds
GONE22_IN_22 = []
# check 24: fix22's code on fix23's output: the texts check 23 replaced (S1: R0-04; S4: R0-07, R6-W07 and the sandbox
# row; S8: R0-09's no-key quote, R6-W16b's How line, the AppImage row and the page's CHF 12 rule)
GONE22_BY_23 = ['owner R6-W16b.how', 'gen_page.py (Q4 one rule)', 'fix22 prefix: items[R0-09].method',
                'owner coverage.rows[appimage].how', 'fix22 prefix: items[R0-04].method', 'items[R0-04].bar',
                'items[R0-04].unsure', 'items[R0-04].evidence', 'owner R0-04.how', 'owner R0-04.pass',
                'fix22 suffix: items[R0-07].method', 'items[R0-07].bar', 'items[R0-07].evidence', 'items[R6-W07].method',
                'owner R0-07.how', 'owner coverage.rows[sandbox].how', 'fix22: plan.draft_items']
# check 25: fix22's code on fix24's output: plus R6-W16b's and R0-17's owner pass (T9)
GONE22_BY_24 = ['owner R6-W16b.pass', 'owner R0-17.pass']
# check 26: check 25 replaced no further check 22 text
GONE22_BY_25 = []
# check 27: check 26 replaced no further check 22 text
GONE22_BY_26 = []
# check 28: check 27 replaced no further check 22 text
GONE22_BY_27 = []
assert sorted(chk_gone) == sorted(GONE22_IN_22 + GONE22_BY_23 + GONE22_BY_24 + GONE22_BY_25 + GONE22_BY_26
                                  + GONE22_BY_27), chk_gone
chk_gone.clear()
# check 24: fix23's S1-S8 below also run in check-only mode on fix23's output (the backup copies); log stays silenced
# =====================================================================================================================
# check 23: S1-S8 (check 24: run in check-only mode on fix23's output; its asserts wrapped in chk_try). No change here
# adds a model call:
# S1 and S6 record the free passes and change words; S2-S4 add records and words on the PC and on Linux (hashes,
# listings, scans; no model); S5's restart is Stop now, Cancel task, a raise of the month's cap and a new task (no model
# call: server.ts:3125-3150, :1942-1982, :1794-1822; budget.ts:277-284); S7 adds a timing record to presses already
# planned and says when app-made projects are seeded (R3b-08's priced runs, already in the total); S8 changes words.
# =====================================================================================================================
SETUP_BEFORE23 = {x_: RUNS[x_]["setup"] for x_ in ("R0", "R3b", "R6")}
DRAFTS_BEFORE23 = list(p["draft_items"])
R004 = I["R0-04"]

# ---- S1: R0-04 done; its bar scoped to the second free pass on; no 'second free pass running' left
F2_23 = ("Every walk from the second free pass on (check 22) that pressed Start ran with GET /setup showing github, "
         "anthropicApiKey and subscription all false, and no /home/frp/.claude* appeared; walk 1, which pressed Start "
         "with the subscription placeholder saved, is recorded as a finding (refused, 0 tokens, 0 cost) and its files "
         "were removed at 10:26 UTC.")
FIRST_PAID23 = "steps 7 (plan), 8 (approve) and 14 (merge) cannot be done on the installed build and are first seen in the paid runs"
R004_BAR23 = ("Done on 21 Dec (check 23; the status): logs/rehearsal-*.log and logs/gaps-* show every driver finished, or "
              "ended at a step the stand-in cannot do, written down as such; " + FIRST_PAID23 + ". " + F2_23 + " The "
              "profile's desktop-shell.log or daemon-shell.log contains the line 'the daemon runs on the stand-in model "
              "\"fake\"'. The rehearsal ledger has no row with a real model name (the stand-in's fake-* rows are priced "
              "and expected).")
setv(R004, "bar", R004_BAR22, R004_BAR23, "items[R0-04]")
STOP_SEEN23 = ("'Stop now' reached the daemon 24.1 s, 17.5 s and 12.3 s after the press, and the first 'Allow sessions "
               "again' did nothing visible for about 28 s; GET /health from outside the browser answered in under 1.1 s; "
               "the likely cause, the browser's six connections per host held by open event streams "
               "(apps/ui/src/api/sse.ts:242, :434, :508), is not proven, and the real window's delay was not measured")
R004_STATUS23 = (
    "Status (check 23): done on 21 Dec, free, with no paid call, in two passes on throwaway profiles with the stand-in "
    "model (/tmp/frbench/step4/findings.md, its R0-04 lines and the corrections stamped 11:15:53Z and after; the "
    "drivers in /tmp/frbench/step4/drive). First pass, 09:30-10:27 UTC: walk 3, on /home/frp/fr-4-rehearsal "
    "(logs/rehearsal-20261221T100027Z.log), passed steps 1 start, 2 setup, 3 Done words, 4 the monthly cap lowered to "
    "CHF 40 in chat, 5 the Sandbox card, 6 project, 9 project and session budgets, 12 skills, 13 costs, 15 Cancel task "
    "and 16 Quit. Walk 1 pressed Start with the setup assistant's subscription placeholder saved: with any credential "
    "saved the app never uses the stand-in beside it (packages/runtime/src/wiring/billing-pick.ts:635-658, 'a fake "
    "source is a stand-in for an install without credentials; never used beside a real source') and runs a "
    "subscription through the Agent SDK (:778), so the placeholder went to Anthropic (refused, 0 tokens, 0 cost) and "
    "the SDK wrote /home/frp/.claude, /home/frp/.claude.json and /tmp/claude-30033, removed at 10:26 UTC (a finding). "
    "Second pass, 10:28-11:25 UTC, on /home/frp/fr-4-rehearsal2 with no credential saved (GET /setup showed github, "
    "anthropicApiKey and subscription all false before each of 17 Starts), independently checked (logs/gaps-* and "
    "g-*, shots/gaps, real-shots/gaps, api/gaps-*, ledger/gaps.tsv): steps 10 session and 11 stop passed (2703 "
    "billing picks, all of kind fake, driver loop; 0 real-provider lines), and every Stop kind was pressed and worked "
    "with its words (session page 'Stop after this task' and 'Stop now', run bar 'Stop ▾' with 'Stop after this task', "
    "'Stop now' and 'Stop all', then 'Allow sessions again'); part (b) passed: an app-made project has no folder until "
    "its first session runs (GET /projects/:id folder null; Files tab 'Nothing written yet.'); after it, the folder is "
    "<profile>/data/projects/<id>/workspace and files dropped there go byte for byte into the next run's baseline "
    "commit, so seeding an app-made project needs one first run (R3b-08). So steps 1-6, 9-13, 15, 16 and part (b) "
    "passed on the stand-in. Steps 7 plan, 8 approve and 14 merge cannot be done on the installed build: its only "
    "stand-in is the echo provider (packages/runtime/src/daemon/fake-provider-shim.ts:5-6, :22), and the scripted "
    "'bench' provider needs <runtime>/testenv (packages/runtime/src/cli/main.ts:582, :646-657, :672-683), which the "
    "installed runtime lacks; they are first seen in the paid runs. The 'Not now' path (R0-14): the driver presses "
    "only the option whose words are exactly 'Not now' (packages/runtime/src/loop/repo-create.ts:114) on the card "
    "titled 'Create a repository for ...' (packages/runtime/src/daemon/request-words.ts:1719-1720) and is ready; the card is not shown without a GitHub token, so it "
    "is first seen in the paid run. Some tasks were added with the Tasks tab's New task dialog, which makes no model "
    "call. Every stand-in call is priced into the ledger (walk 3: 6 rows, USD 0.0014; second pass: ledger/gaps.tsv 528 "
    "rows, fake-sonnet 461 and fake-opus 67, USD 0.46 of stand-in bookkeeping, not money). Findings for the fix phase, "
    "by name: stop presses were held in the test browser (" + STOP_SEEN23 + "; the paid runs time every Stop press in "
    "the real window, check 23); the Start dialog stays open after Start and covers the run bar until 'Close'; chat "
    "'add a task: <title>' adds at once, with no read-back or Yes step ('Added \"<title>\" to gen-site. It runs at your "
    "next Start. Undo'); 'Try again' on a failed-task card goes straight to ready, with no confirm and no model call; "
    "'Preview and apply' (Budget per session) stays busy for 31.5 s (seen again once in 3 tries in the second pass, "
    "cause not proven); the Costs screens name stand-in calls 'Your Claude subscription'; 'Waiting for Claude… "
    "Cancel' stays until a reload; the Start dialog fills CHF 3.00 against a CHF 0.50 project budget and shows no "
    "project figure; with no key, 'add a task' adds nothing and does not say why (R0-09); fr doctor exits 1. "
    "Afterwards fr-p's checksum was unchanged (" + FRP_MD5_22 + "), no /home/frp/.claude* was left, the key-shaped "
    "secret scan found 0 files and nothing was left running.\n\n")
rep(R004, "method", R004_STATUS22, R004_STATUS23, "items[R0-04]")
R004_STEP3_23 = ("3. Fix drivers until every step the stand-in can do runs unaided; plan, approve and merge are first seen "
                 "in the paid runs (check 23).")
rep(R004, "method", "3. Fix drivers until the whole walk runs with no manual help.", R004_STEP3_23, "items[R0-04]")
R004_B23 = ("(b) try seeding gen-site's and hooks-site's files into an app-made project (Q2 no route; done, check 23: "
            "the project has no folder until its first session runs, and afterwards files dropped into its folder go "
            "byte for byte into the next run's baseline commit, so each app-made project is seeded after one first run, "
            "R3b-08);")
rep(R004, "method", "(b) try seeding gen-site's and hooks-site's files into an app-made project (Q2 no route);", R004_B23,
    "items[R0-04]")
R004_UNSURE_OLD23 = ("How far the stand-in gets beyond walk 3 (steps 10 and 11 with no credential saved, part (b)'s "
                     "seeding, a scripted stand-in for plan, review and merge): " + FREE2_22 + ". Only 'fake' works on "
                     "an install; 'bench' needs the repository's testenv/. Part (b) may find no way to put files into "
                     "an app-made project without a push; then R3b-08 is used.")
R004_UNSURE23 = ("Nothing is left open for the free walk (check 23). Only 'fake' works on an install; 'bench' needs the "
                 "repository's testenv/, so plan, approve and merge are first seen in the paid runs. How long a Stop "
                 "press takes to reach the daemon in the real window was not measured here; the paid runs measure it.")
setv(R004, "unsure", R004_UNSURE_OLD23, R004_UNSURE23, "items[R0-04]")
R004_EV_ADD23 = (" Second pass (check 23): logs/gaps-* and logs/g-*, shots/gaps, real-shots/gaps, api/gaps-*, "
                 "ledger/gaps.tsv.")
rep(R004, "evidence", "findings.md (its R0-04 lines).", "findings.md (its R0-04 lines)." + R004_EV_ADD23, "items[R0-04]")
R004_NCR23 = ("prerequisite (cost 0): part (b) found how files go into app-made projects (R3b-00, R3b-05, R3b-06, and "
              "R4-02 when Q2 is no): after one first run (R3b-08) they are dropped into the project's folder (check 23); "
              "part (c) walks R1-04's skills route")
setv(R004, "never_cut_reason", "prerequisite (cost 0): part (b) is the first route tried for putting files into "
     "app-made projects (R3b-00, R3b-05, R3b-06, and R4-02 when Q2 is no; R3b-08 is the paid fallback), and part (c) "
     "walks R1-04's skills route", R004_NCR23, "items[R0-04]")
setv(R004, "status", "draft", "firm", "items[R0-04]")
setv(L["R0-04"], "status", "draft", "firm", "owner R0-04")
setv(p, "draft_items", DRAFTS_BEFORE23, [x_ for x_ in DRAFTS_BEFORE23 if x_ != "R0-04"], "plan")
chk_ok("R0-04" not in p["draft_items"] and len(p["draft_items"]) == 54, "fix23: plan.draft_items")  # check 24: DRAFTS_BEFORE23 is fix23's output here
L004_HOW23 = ("Done: on Linux, with the free stand-in model in throwaway profiles, every step it can do passed, adding "
              "project files included; from the second pass on, no key or sign-in was saved.")
L004_PASS23 = ("Every step the stand-in can do finished; planning, approving and merging are first seen in the paid runs. "
               "The app's logs name the stand-in; no real money spent.")
setv(L["R0-04"], "how", L004_HOW22, L004_HOW23, "owner R0-04", 35, owner=True)
setv(L["R0-04"], "pass", L004_PASS22, L004_PASS23, "owner R0-04", 35, owner=True)
# S1: R0-14's driver is ready; its card is first seen in the paid run (no GitHub token in the free passes)
R014_READY23 = ("Rehearsed in R0-04 as far as the stand-in allows (check 23): the driver presses only the option whose "
                "words are exactly 'Not now' (packages/runtime/src/loop/repo-create.ts:114) on the card titled 'Create a "
                "repository for …' (packages/runtime/src/daemon/request-words.ts:1719-1720) and is ready; the card is "
                "not shown without a GitHub token, so it is first seen in the paid run.")
rep(I["R0-14"], "method", "Rehearsed in R0-04.", R014_READY23, "items[R0-14]")
L014_HOW_OLD23 = ("On Linux and Windows, in every run, whenever the 'Create the repository' card shows, press 'Not now'; "
                  "never press 'Create the repository'. This is practised in the free rehearsal.")
L014_HOW23 = L014_HOW_OLD23.replace("This is practised in the free rehearsal.", "The card first shows in the paid runs.")
setv(L["R0-14"], "how", L014_HOW_OLD23, L014_HOW23, "owner R0-14", 35, owner=True)

# ---- S6: R0-03's bar, R0-04's step 3 and R0-03's page line: what the stand-in can do runs unaided
UNAIDED23 = "every step the stand-in can do runs unaided; plan, approve and merge are first seen in the paid runs"
R003 = I["R0-03"]
rep(R003, "bar", "Before the paid run, the rehearsal (L-12) walks every driver end to end on the stand-in model with no "
    "manual help.", "Before the paid run, the rehearsal (L-12) walks every driver on the stand-in model: " + UNAIDED23
    + " (check 23).", "items[R0-03]")
R003_STEP7_23 = (" 7. (check 23) The drivers close the Start dialog with 'Close' before any run-bar step: it stays open "
                 "after Start and covers the run bar (R0-04's second pass). Some rehearsal tasks were added with the "
                 "Tasks tab's New task dialog, which makes no model call.")
rep(R003, "method", "The tray menu opens on right click only (tray.rs:88). Compare with the Chromium screenshot.",
    "The tray menu opens on right click only (tray.rs:88). Compare with the Chromium screenshot." + R003_STEP7_23,
    "items[R0-03]")
L003_PASS23 = ("Every step the stand-in can do runs unaided; plan, approve and merge are first seen in the paid runs, "
               "where browser and real-window screenshots match; clicks that did nothing are noted; no output is lost.")
setv(L["R0-03"], "pass", "A free rehearsal runs every script unaided. In the paid run, each milestone's browser and "
     "real-window screenshots show the same state and figures; clicks that changed nothing are written down; no output "
     "is lost.", L003_PASS23, "owner R0-03", 35, owner=True)

# ---- S2: the Windows subscription check writes Claude Code's own files in the owner's user folder
CC_FILES23 = ("the subscription check writes Claude Code's own files in your Windows user folder (.claude and "
              ".claude.json, the files your own Claude Code uses); the app does not keep them apart (a fault for fixing)")
rep(Q["Q9"], "question", "; the test MSI installed over your build", "; " + CC_FILES23 + " (R6-W17; R6-W20 records "
    "them first; check 23); the test MSI installed over your build", "questions[Q9]")
Q9_LIST_OLD23 = list(PQ["Q9"]["list"])
chk_try(lambda: (Q9_LIST_OLD23[4].startswith("Windows Credential Manager entries named forerunner-step4")), 'fix23 assert: Q9_LIST_OLD23[4].startswith("Windows Credential Manager entries named forerunner-step4")')
chk_ok(PQ["Q9"]["list"][5] == CC_FILES23 and PQ["Q9"]["list"].count(CC_FILES23) == 1, "fix23 insert: owner Q9.list[5]")  # check 24: was an insert
CC_CODE23 = ("packages/runtime/src/agent/sdk.ts:629-636 builds the run's environment from claudeCodeEnv, which keeps "
             "HOME, USERPROFILE, HOMEDRIVE and HOMEPATH (:1679-1686); nothing in packages/ sets CLAUDE_CONFIG_DIR")
W17_CC23 = (
    "Claude Code's own files (check 23): the subscription route runs Claude Code through the Agent SDK with the "
    "person's home folder (" + CC_CODE23 + "), so this check writes Claude Code's own files in the owner's Windows user "
    "folder, %USERPROFILE%\\.claude and %USERPROFILE%\\.claude.json, the files his own Claude Code uses; the app does "
    "not keep them apart (a fault for fixing; Q9's list names it). R6-W20 records them before this check. Right after "
    "it, record what changed: list .claude's top level and its projects and sessions folders again, name every new "
    "file and folder, take .claude.json's sha256 again and say whether it changed, and run R6-W02's names-only findstr "
    "over \"%USERPROFILE%\\.claude\\*\" and \"%USERPROFILE%\\.claude.json\" as before the check (a file that matches "
    "now and did not before is a finding, named and never opened; his own Claude Code may keep its own sign-in there, "
    "so only a new match counts). Write it to C:\\FrTest\\logs\\claude-after.txt (names and hashes only). R7-03 "
    "removes only what this check added.\n\n")
W17 = I["R6-W17"]
rep(W17, "method", "Source steps (map-windows.json W-17):", W17_CC23 + "Source steps (map-windows.json W-17):",
    "items[R6-W17]")
W17_UNSURE_ADD23 = (" CLAUDE_CONFIG_DIR would not keep the files apart even if it were set: claudeCodeEnv drops every "
                    "variable whose name starts with CLAUDE or CCR_ (packages/runtime/src/agent/sdk.ts:1729 'const "
                    "HOST_CLAUDE_ENV = /^(CLAUDE|CCR_)/i;', :1746 'if (HOST_CLAUDE_ENV.test(k)) continue;'; "
                    "packages/runtime/test/sdk-driver.test.ts:1171-1172 expects CLAUDE_CONFIG_DIR to be absent from the "
                    "run's environment), so setting it is not planned (check 23).")
setv(W17, "unsure", "Whether the token pasted on the PC is accepted there. The sign-in screen names. Whether Git Bash is "
     "needed.", "Whether the token pasted on the PC is accepted there. The sign-in screen names. Whether Git Bash is "
     "needed." + W17_UNSURE_ADD23, "items[R6-W17]")
setv(W17, "evidence", "Screenshots, session log.", "Screenshots, session log, C:\\FrTest\\logs\\claude-before.txt and "
     "claude-after.txt (names and hashes only; check 23).", "items[R6-W17]")
R6_SETUP_ADD23 = (" Claude Code's own files (check 23): R6-W17's subscription check writes %USERPROFILE%\\.claude and "
                  "%USERPROFILE%\\.claude.json, the files the owner's own Claude Code uses (the app does not keep them "
                  "apart); R6-W20 records them first and keeps a copy of .claude.json in "
                  "C:\\FrTest\\backup\\claude.json.before, and R7-03 removes only what the check added.")
if chk_ok(RUNS["R6"]["setup"].endswith(R6_SETUP_ADD23) and RUNS["R6"]["setup"].count(R6_SETUP_ADD23) == 1,
          "fix23 suffix: runs[R6].setup"):  # check 24: was a suffix; SETUP_BEFORE23 is rebuilt as check 23 saw it
    SETUP_BEFORE23["R6"] = RUNS["R6"]["setup"][:-len(R6_SETUP_ADD23)]
W20 = I["R6-W20"]
W20_ITEM23 = ("Claude Code's own files in his Windows user folder, %USERPROFILE%\\.claude and "
              "%USERPROFILE%\\.claude.json, which R6-W17's subscription check writes (the app does not keep them apart, "
              "a fault for fixing; undo: R7-03 removes only what the check added; check 23); ")
rep(W20, "method", "forerunner-step4b with C:\\FrTest\\home2 only if R6-W16b's raise cannot be confirmed and the owner "
    "says yes there); the test MSI", "forerunner-step4b with C:\\FrTest\\home2 only if R6-W16b's raise cannot be "
    "confirmed and the owner says yes there); " + W20_ITEM23 + "the test MSI", "items[R6-W20]")
W20_RECORD23 = (" Before R6-W17 (check 23): record whether %USERPROFILE%\\.claude and %USERPROFILE%\\.claude.json exist "
                "(Test-Path), the sha256 of .claude.json (Get-FileHash), a listing of .claude's top level and of its "
                "projects and sessions folders (names only), and R6-W02's names-only findstr over both; write these to "
                "C:\\FrTest\\logs\\claude-before.txt, and keep a copy of .claude.json in "
                "C:\\FrTest\\backup\\claude.json.before (not in the logs folder, so 9-collect.cmd does not send it; the "
                "session never prints or opens it).")
rep(W20, "method", "A no skips the item that needs it, recorded as not tried.", "A no skips the item that needs it, "
    "recorded as not tried." + W20_RECORD23, "items[R6-W20]")
rep(W20, "evidence", "R7-03's undo log.", "R7-03's undo log, C:\\FrTest\\logs\\claude-before.txt (check 23).",
    "items[R6-W20]")
R703 = I["R7-03"]
R703_PC_ADD23 = (" 5b) Claude Code's own files (check 23): by R6-W17's after-record (C:\\FrTest\\logs\\claude-after.txt), "
                 "remove only the files and folders the subscription check added under %USERPROFILE%\\.claude, each "
                 "listed by name; never put .claude.json back wholesale; show the owner the kept copy "
                 "(C:\\FrTest\\backup\\claude.json.before) and what changed (whether .claude.json's sha256 changed), and "
                 "he decides what to do with it.")
rep(R703, "method", "5) Undo every PC change in the R6-W20 list (each with its undo).", "5) Undo every PC change in the "
    "R6-W20 list (each with its undo)." + R703_PC_ADD23, "items[R7-03]")
R703_BAR_ADD23 = (" Under %USERPROFILE%\\.claude only the files and folders R6-W17 added are gone, .claude.json was not put "
                  "back wholesale, and the owner has seen the kept copy and what changed (check 23).")
rep(R703, "bar", "one that R6-W21 made in step 4 is gone.", "one that R6-W21 made in step 4 is gone." + R703_BAR_ADD23,
    "items[R7-03]")
Q4_WHY_OLD23 = ("The subscription token would be saved under the test profile (forerunner-step4), never next to your own "
                "entries, and deleted in R7-03.")
rep(Q["Q4"], "why", Q4_WHY_OLD23, Q4_WHY_OLD23[:-1] + "; but the check also writes Claude Code's own files in your "
    "Windows user folder (.claude and .claude.json), which the app does not keep apart (a fault for fixing): R6-W20 "
    "records them first and R7-03 removes only what the check added (check 23).", "questions[Q4]")
PQ4_WHY_ADD23 = (" The token is kept apart in the test profile, but the Windows check also writes Claude Code's own files "
                 "in your user folder (.claude and .claude.json, which your own Claude Code uses); the app does not keep "
                 "those apart. I record them first and at the end remove only what the check added.")
rep(PQ["Q4"], "why", "so it can be cut if money or time runs short.", "so it can be cut if money or time runs short."
    + PQ4_WHY_ADD23, "owner Q4")

# ---- S3: R5c-23's exact-value scan covers the Agent SDK's files on Linux
rep(I["R5c-23"], "method", "R0-06's exact-value scan over /home/frp/fr-4s, the logs and the evidence folder,",
    "R0-06's exact-value scan over /home/frp/fr-4s, /home/frp/.claude, /home/frp/.claude.json, /tmp/claude-30033, "
    "/tmp/tsx-30033, the logs and the evidence folder (check 23: the Agent SDK writes the first three on this route, "
    "packages/runtime/src/agent/sdk.ts:629-636),", "items[R5c-23]")

# ---- S4: 'missing' is not tested on either machine; nothing is installed for it
W07 = I["R6-W07"]
W07_OLD23 = ("For R0-07 (check 22): if Docker is absent on the PC, first read the card's 'missing' step and screenshot it, "
             "before Docker Desktop is set up; if Docker is installed, record 'missing not tested: Docker is installed on "
             "both machines'. No model call.")
W07_NEW23 = ("For R0-07 (check 23): the 'missing' state is not tested on either machine. Docker is installed on both "
             "(the owner wrote 'i turned on docker on this pc'), and showing 'missing' would mean removing Docker, which "
             "is not a change this check makes; record 'missing not tested: Docker is installed on both machines'. If "
             "Docker Desktop is absent or not running at route A's go/no-go, what the go/no-go says applies: its test "
             "(4) must print linux, else route C, whose click 3 starts Docker Desktop; nothing is installed for this "
             "check, and a Docker check that still cannot run is recorded as not tried. No model call.")
rep(W07, "method", W07_OLD23, W07_NEW23, "items[R6-W07]")
R007 = I["R0-07"]
R007_MISSING23 = (" 'Missing' is not tested on either machine (check 23): Docker is installed on both (the owner wrote "
                  "'i turned on docker on this pc'), and showing it would mean removing Docker, which is not a change "
                  "this check makes; it is recorded as not tested, with that reason, at no cost.")
rep(R007, "method", R007_MISSING22, R007_MISSING23, "items[R0-07]")
rep(R007, "bar", "(stopped, running and ready here; 'missing' on the owner's PC only if Docker is absent there, else "
    "recorded as not tested: check 22)", "(stopped, running and ready here; 'missing' is recorded as not tested on both "
    "machines, with the reason: check 23)", "items[R0-07]")
rep(R007, "evidence", "('missing': R6-W07 on the PC, or recorded as not tested)", "('missing': recorded as not tested, "
    "check 23)", "items[R0-07]")
L007_HOW23 = L007_HOW22.replace("('missing' only on your PC, if Docker is absent there)",
                                "('missing' is not tested: Docker is on both machines)")
chk_try(lambda: (L007_HOW23 != L007_HOW22), 'fix23 assert: L007_HOW23 != L007_HOW22')
setv(L["R0-07"], "how", L007_HOW22, L007_HOW23, "owner R0-07", 35, owner=True)
SANDBOX_HOW23 = SANDBOX_HOW22.replace("'missing' only on your PC, if Docker is absent.",
                                      "'missing' is not tested, since Docker is on both machines.")
chk_try(lambda: (SANDBOX_HOW23 != SANDBOX_HOW22), 'fix23 assert: SANDBOX_HOW23 != SANDBOX_HOW22')
setv(row(SANDBOX_ROW), "how", SANDBOX_HOW22, SANDBOX_HOW23, "owner coverage.rows[sandbox]", 30, owner=True)

# ---- S5: R6-W16b's task-budget restart raises the cap, as the 'too little to wrap up' step does
W16B = I["R6-W16b"]
W16B_TB_OLD23 = ("if it is the task-budget form, start again as the 'too little to wrap up' step below says, without a "
                 "cap change: Stop now, cancel that task, make a new task with the same text (the cancelled one stays "
                 "cancelled), wait 65 s and press Start (compose.ts:1899 60 s cache).")
W16B_TB_NEW23 = ("if it is the task-budget form, start again as the 'too little to wrap up' step below says, with its "
                 "raise of the cap (check 23): if the session still runs, press Stop now; cancel that task (Cancel "
                 "task); set 'Monthly spending cap' to the month's spend plus CHF 0.40, which asks 'Confirm on this "
                 "device' (if it cannot be confirmed, " + ONE_RULE_PC22 + " applies); make a new task with the same "
                 "text (the cancelled one stays cancelled), wait 65 s and press Start (compose.ts:1899 60 s cache). "
                 "This also covers a first Start that had already spent 80% of the CHF 0.30 cap or more: 80% of the "
                 "spend plus CHF 0.40 is above the spend for any spend below CHF 1.60, so the new Start is below the "
                 "raised cap's 80% line.")
rep(W16B, "method", W16B_TB_OLD23, W16B_TB_NEW23, "items[R6-W16b]")
W16B_HOW23 = ("Cap CHF 0.30: if the check must be started again, the cap is raised a little first; Start the second "
              "task only at 80–99%; raise to CHF 12. Any unconfirmed raise: I stop and ask.")
setv(L["R6-W16b"], "how", W16B_HOW22, W16B_HOW23, "owner R6-W16b", 35, owner=True)
L_W12_HOW_OLD23 = ("On Windows, close the window with X twice, read the tray menu, start a small task, choose Quit "
                   "Forerunner, press Cancel, then 'Quit and stop'; check nothing is left running; start again.")
setv(L["R6-W12"], "how", L_W12_HOW_OLD23, L_W12_HOW_OLD23[:-len("start again.")] + "then open the app again.",
     "owner R6-W12", 35, owner=True)

# ---- S7 (a): every paid press of a Stop control is timed in the real window; (e) the Start dialog is closed first
STOP_CORE23 = ("Stop timing (check 23): after Start, close the Start dialog with 'Close' first (it stays open after Start "
               "and covers the run bar). For each press of a Stop control here (on the session page 'Stop after this "
               "task' or 'Stop now'; on the run bar 'Stop ▾' with 'Stop after this task', 'Stop now' or 'Stop all'; "
               "and 'Allow sessions again'), record the time from the press to the daemon's matching log line, ")
STOP_TAIL23 = ("; more than 5 s is a finding. The free pass saw 12.3 s, 17.5 s and 24.1 s in the test browser; the likely "
               "cause, the browser's six connections per host held by open event streams, is not proven.")
STOP_LINUX23 = STOP_CORE23 + "pressing it in the real app window (xdotool on Xvfb :99, as R0-03's real-window parity does)" + STOP_TAIL23
STOP_PC23 = STOP_CORE23 + "pressing it in the app window on the PC (through CDP under route A, or by the owner under route C)" + STOP_TAIL23
STOP_BENCH23 = STOP_CORE23 + "in its browser page (this test copy of the app has no app window, so the time is marked as a browser time)" + STOP_TAIL23
STOP_EV23 = " Stop timing (check 23): the press time and the daemon's log line time for each Stop press."
STOP_ITEMS23 = {
    "R1-17": ("Watch the model-call log for 10 s after each stop.", STOP_LINUX23),
    "R2-05": ("Variant C: Variant A on Windows (S-WIN), to walk the raise's device confirmation there.", STOP_LINUX23),
    "R5b-04": ("Then start a session and do nothing while it prepares.", STOP_BENCH23),
    "R5c-07": ("Driver: all of it. Owner: none.", STOP_LINUX23),
    "R5c-18": ("U-035: Updates → Ignore on a model watch report, if one is there.", STOP_LINUX23),
    "R5c-22": ("before it starts, switch notes-style Off, then start it.", STOP_LINUX23),
    "R6-W16b": ("The free Windows items run either way.", STOP_PC23),
}
for x_, (tail_, add_) in STOP_ITEMS23.items():
    # check 24: the suffixes check 23 added, checked as suffixes (their old tails were the then current ends)
    chk_ok(I[x_]["method"].endswith(tail_ + "\n\n" + add_) and I[x_]["cost_usd"] > 0, f"fix23 suffix: items[{x_}].method")
    chk_ok(I[x_]["evidence"].endswith(STOP_EV23) and I[x_]["evidence"].count(STOP_EV23) == 1,
           f"fix23 suffix: items[{x_}].evidence")

# ---- S7 (b): app-made projects are seeded after their first run (R3b-08's priced runs); a folder project does not serve
SEED_WHY23 = ("check 23: R0-04(b) found that an app-made project has no folder until its first session runs, so its "
              "given files are dropped into its folder after one first run and go byte for byte into the next run's "
              "baseline commit")
R3B08 = I["R3b-08"]
R3B08_PREFIX23 = (
    "Seeding after the first run (" + SEED_WHY23 + "; GET /projects/:id folder null and the Files tab 'Nothing written "
    "yet.' before it; afterwards the folder is <profile>/data/projects/<id>/workspace). In each app-made project that "
    "needs given files (watch-check-c, gen-site, and hooks-site when Q2 is no) the first task is a one-line coder task "
    "with Light review, 'Write a one-line README.md for this project.'; after it the driver copies the given files from "
    "/tmp/frbench/step4/seed/<project>/ into the folder, and the next run's baseline commit must hold them byte for "
    "byte (sha256). That is one extra real-model run per such project, priced here (USD 0.35 for the three, already in "
    "the plan's total; no other check's money changes). A folder project would need no first run, but it does not "
    "serve these checks: a project linked to a local folder opens no sandbox and its brief has no git read-only line "
    "(docs/maintainers/sandbox.md:299-300; packages/runtime/src/session/executor.ts:697-699). Fallback, if a dropped "
    "file does not reach the commit byte for byte: in that project the next task")
rep(R3B08, "method", "Only if R0-04(b) found no such route. In each app-made project the first task", R3B08_PREFIX23,
    "items[R3b-08]")
R3B08_COND23 = ("only for an app-made project that must hold given files before its first measured run (" + SEED_WHY23
                + "): watch-check-c and gen-site, and hooks-site when R4-02 uses an app-made project")
setv(R3B08, "conditional", "only if R0-04(b) found no way to put files into an app-made project without a push",
     R3B08_COND23, "items[R3b-08]")
setv(R3B08, "why_at_risk", "R0-04(b) is a draft: it may find no way to put files into an app-made project without a "
     "push. R3b-00, R3b-05, R3b-06 and R4-02 are never-cut and must not hang on it.", "An app-made project has no folder "
     "until its first session (R0-04(b), check 23), so R3b-00, R3b-05, R3b-06 and R4-02 (Q2 no), all never-cut, need "
     "this first run before their files go in.", "items[R3b-08]")
setv(R3B08, "never_cut_reason", "the fallback route of the never-cut R3b-00, R3b-05, R3b-06 and R4-02 when R0-04(b) finds "
     "no route", "the first run of the never-cut R3b-00, R3b-05, R3b-06 and R4-02 (Q2 no) projects: an app-made project "
     "has no folder before it (R0-04(b), check 23)", "items[R3b-08]")
setv(R3B08, "unsure", "Whether the coder copies long files exactly; the sha256 comparison decides, and a fix-up task "
     "follows if not.", "Whether a dropped file reaches the next run's baseline commit unchanged; the sha256 comparison "
     "decides, and the coder-copy fallback follows if not (check 23).", "items[R3b-08]")
setv(L["R3b-08"], "title", "If needed, a first task copies the starting files into new projects",
     "A first small task in each new project, then its starting files", "owner R3b-08", 12, owner=True)
setv(L["R3b-08"], "how", "Only if the free rehearsal found no other way. On Linux, in each project made in the app, a "
     "first coder task with a Light review writes the given files exactly, changing nothing else.", "On Linux, each "
     "project made in the app first runs one small task, since it has no folder before that; then its starting files "
     "are copied in exactly.", "owner R3b-08", 35, owner=True)
rep(I["R3b-00"], "method", "Put R1-00's files into it by R0-04(b)'s route, else by R3b-08:", "Put R1-00's files into it "
    "after its first run (R3b-08's one-line task; " + SEED_WHY23 + "):", "items[R3b-00]")
rep(I["R3b-00"], "method", "If seeding used R3b-08, its task writes package.json with the test script 'node -e 0';",
    "If the files had to be written by a coder task instead (R3b-08's fallback, check 23), that task writes package.json "
    "with the test script 'node -e 0';", "items[R3b-00]")
rep(I["R3b-05"], "method", "put these files into it by R0-04(b)'s route, else by R3b-08 (a first coder task that writes "
    "them):", "put these files into it after its first run (R3b-08's one-line task; " + SEED_WHY23 + "):",
    "items[R3b-05]")
rep(I["R3b-05"], "unsure", "How to put gen-site's files into an app-made project without a push is not walked: R0-04(b) "
    "tries it at no cost; if it cannot be done, R3b-08 (a first coder task that writes the given files, Light review) is "
    "the fallback, whatever Q2 says.", "How gen-site's files go into an app-made project without a push was walked in "
    "R0-04(b) on the stand-in (check 23): the project has no folder until its first session, so R3b-08's one-line first "
    "run comes first and the files are dropped in after it, whatever Q2 says.", "items[R3b-05]")
rep(I["R3b-06"], "method", "(seeded by R0-04(b)'s route or R3b-08)", "(seeded after its first run, R3b-08; check 23)",
    "items[R3b-06]")
rep(I["R4-02"], "method", "seeded by R0-04(b)'s route, else by R3b-08.", "seeded after its first run (R3b-08; check 23).",
    "items[R4-02]")
rep(I["R6-19"], "unsure", "whether gen-site's files can be seeded on the Windows project route is the same open point as "
    "R3b-05.", "whether gen-site's files can be seeded on the Windows project route: on Linux an app-made project needs "
    "one first run before its files are dropped in (R0-04(b), check 23), and the same is expected there.",
    "items[R6-19]")
rep(Q["Q2"], "default", "go into app-made projects (R0-04(b), else R3b-08)", "go into app-made projects (each seeded "
    "after a first run, R3b-08; check 23)", "questions[Q2]")
R3B_SEED_OLD23 = "seeded by R0-04(b)'s route or R3b-08."
R3B_SEED_NEW23 = ("seeded after their first run (R3b-08; check 23: an app-made project has no folder before its first "
                  "session).")
rep(RUNS["R3b"], "setup", R3B_SEED_OLD23, R3B_SEED_NEW23, "runs[R3b]")
setl(t["never_cut"], 9, "planted controls: R1-00 (host route) and R3b-00 (container route); seeding fallback R3b-08 (only "
     "if R0-04(b) finds no route)", "planted controls: R1-00 (host route) and R3b-00 (container route); seeding run "
     "R3b-08 (each app-made project's first run, check 23)", "totals.never_cut")

# ---- S8: the nits
R009 = I["R0-09"]
NOKEY_QUOTE23 = ("No Claude key or subscription is set up yet. Add one in the app: Settings → Accounts and keys → Open the "
                 "setup assistant. Until then I can still run commands that need no model: \"add a task: …\", \"make "
                 "this a task\", \"skip the … task\" and \"switch to <project>\". A session needs Claude.")
NOKEY_OLD23 = ("'add a task: x' in chat answered that no model key or subscription is set up yet and where to add one "
               "(Settings → Accounts and keys → Open the setup assistant), with the ledger")
NOKEY_NEW23 = ("'add a task: x' in chat answered, word for word (the log's 'NO-KEY ANSWER (last agent line)', check 23): '"
               + NOKEY_QUOTE23 + "', with the button 'Open Settings', and the ledger")
chk_try(lambda: (R009_STATUS22.count(NOKEY_OLD23) == 1), 'fix23 assert: R009_STATUS22.count(NOKEY_OLD23) == 1')
R009_STATUS23 = R009_STATUS22.replace(NOKEY_OLD23, NOKEY_NEW23)
rep(R009, "method", NOKEY_OLD23, NOKEY_NEW23, "items[R0-09]")
chk_try(lambda: (R009["method"].startswith(R009_STATUS23) and R009["method"].count(R009_STATUS23) == 1), 'fix23 assert: R009["method"].startswith(R009_STATUS23) and R009["method"].count(R009_STATUS23) == 1')
setv(R009, "covers", ["S4-02", "S4-11", "S4-31", "S4-75"], ["S4-02", "S4-11", "S4-31"], "items[R0-09]")
setv(FEAT["S4-75"], "step4_items", ["R0-09", "R6-W13"], ["R6-W13"], "coverage.features[S4-75]")
setv(FEAT["S4-75"], "note", "Automated: CI installed checks (desktop.yml).", "Automated: CI installed checks "
     "(desktop.yml). fr doctor has no step 4 item (check 23): R0-01 and R0-09 no longer run it; its findings are in "
     "findings.md.", "coverage.features[S4-75]")
APPIMAGE_HOW23 = ("Done: the AppImage, run unpacked because this computer cannot open an AppImage directly, reached the "
                  "setup assistant on an empty profile; a normal double-click start was not tried.")
setv(row(APPIMAGE_ROW), "how", APPIMAGE_HOW22, APPIMAGE_HOW23, "owner coverage.rows[AppImage]", 30, owner=True)
SETUP_LATER_ROW = "Set up later: open the app without a Claude API key"
SETUP_LATER_HOW23 = ("Done: with no key, after Set up later, chat said plainly that no key is set up and where to add "
                     "one; the typed task was not added.")
setv(row(SETUP_LATER_ROW), "how", "On a profile with no key, choose Set up later, ask chat to add a task, and check it "
     "says plainly that a key is needed and where.", SETUP_LATER_HOW23, "owner coverage.rows[Set up later]", 30,
     owner=True)
INSTALL_HOW23 = ("Done: the installed Linux build was proven to be the exact build made for the tested commit, and its "
                 "self-test passed.")
setv(row(INSTALL_ROW), "how", "Check the installed build on Linux: prove it is the exact build made for the tested commit "
     "and run its self-test (done before the runs).", INSTALL_HOW23, "owner coverage.rows[install]", 30, owner=True)
# page[5]-[7]: the Windows money rule and the Linux stop-and-ask paragraph
PAGE_RULE_OLD23 = "CHF 12 at the start instead. If that raise cannot be confirmed on your PC, I stop and ask you. "
PAGE_RULE_NEW23 = ("CHF 12 at the start instead. If the raise to CHF 12 (or, if the check was cut, setting CHF 12 at the "
                   "start) cannot be confirmed on your PC, I stop and ask you. ")
page_rep("S8 page[7] CHF 12 rule", PAGE_RULE_OLD23, PAGE_RULE_NEW23)
PAGE_FB_OLD23 = '"60-second check is recorded as not tried, without a question. Only if the earlier 80% check shows a task "'
PAGE_FB_NEW23 = ('"60-second check is recorded as not tried, without a question; "\n'
                 '            f\'"{fb_title(fb_trig[0])}" then fails, and that is reported as a finding. \'\n'
                 '            "Only if the earlier 80% check shows a task "')
page_rep("S8 page[6] route (i) fails", PAGE_FB_OLD23, PAGE_FB_NEW23)
# page[8]: one name for step P's profile
setv(PQ["Q12"], "question", "The profile from step P still holds a vault with your Claude API key and GitHub token. May I "
     "delete that vault at the end?", "The step P profile still holds a vault with your Claude API key and GitHub token. "
     "May I delete that vault at the end?", "owner Q12")
setv(PQ["Q12"], "why", "Your rule makes the real project data from step P read-only, so I don't touch it without your "
     "word.", "Your rule makes the step P profile's real project data read-only, so I don't touch it without your word.",
     "owner Q12")
setv(PQ["Q12"], "default", "No: it stays as it is, and your rule that step P's data is read-only holds.", "No: it stays "
     "as it is, and your rule that the step P profile's data is read-only holds.", "owner Q12")
rep(L["R0-02"], "pass", "The earlier real project is unchanged;", "The step P profile is unchanged;", "owner R0-02", 35,
    owner=True)
rep(L["R7-03"], "pass", "earlier test's profile unchanged", "step P profile unchanged", "owner R7-03", 35, owner=True)
# page[10]: R0-02 names every throwaway profile; run R0 records /home/frp/.claude* before its paid cent on fr-4
rep(I["R0-02"], "method", "fr-4s and fr-4s2 for R5c-23, fr-4-rehearsal, fr-4-nokey).", "fr-4s and fr-4s2 for R5c-23, and "
    "the free checks' throwaway profiles fr-4-rehearsal, fr-4-rehearsal2, fr-4-vault, fr-4-appimage, fr-4-nokey and "
    "fr-4smoke; check 23).", "items[R0-02]")
R0_SETUP_ADD23 = (" Before R0-06's first paid call on fr-4 (check 23), record whether /home/frp/.claude* exists "
                  "(ls -d /home/frp/.claude*), as before each later paid run (runs R1 to R5c); after the runs, R7-03 "
                  "lists it for clean-up.")
if chk_ok(RUNS["R0"]["setup"].endswith(R0_SETUP_ADD23) and RUNS["R0"]["setup"].count(R0_SETUP_ADD23) == 1,
          "fix23 suffix: runs[R0].setup"):  # check 24: was a suffix; SETUP_BEFORE23 is rebuilt as check 23 saw it
    SETUP_BEFORE23["R0"] = RUNS["R0"]["setup"][:-len(R0_SETUP_ADD23)]

# ---- no word of this round's old texts left live
LIVE23 = json.dumps({k: v for k, v in p.items() if k not in ("verification", "changes_after_review")},
                    ensure_ascii=False)
OWN23 = json.dumps([cov, own, pq, pr, pf, rev], ensure_ascii=False)
for gone_ in ("second free pass running", "before Docker Desktop is set up", "without a cap change",
              "with no manual help", "Part (b) may find no way", "R0-04(b)'s route", "else R3b-08",
              "only if R0-04(b) finds no route", "found no such route", "if Docker is absent there",
              "no model key or subscription is set up yet and where to add one"):
    chk_try(lambda: (gone_ not in LIVE23), 'fix23 assert: gone_ not in LIVE23')
for gone_ in ("a second is under way", "if Docker is absent", "If needed, a first task", "The profile from step P",
              "earlier real project", "earlier test's profile", "Only if the free rehearsal found no other way",
              "A free rehearsal runs every script unaided", "(done before the runs)"):
    chk_try(lambda: (gone_ not in OWN23), 'fix23 assert: gone_ not in OWN23')
chk_try(lambda: ("If that raise cannot be confirmed on your PC" not in page_src), 'fix23 assert: "If that raise cannot be confirmed on your PC" not in page_src')
# ---- end of check 23's S1-S8 (check-only on fix23's output) ----
# check 24: fix23's own code on fix23's output: every change holds
GONE23_IN_23 = []
# check 25: fix23's code on fix24's output: the texts check 24 replaced (T1-T3: R6-W17, R6-W20, R6's setup, R7-03,
# questions 4 and 9; T4: R3b-08; T5: R6-19's unsure; T8: R6-W07; T9: R0-04's owner lines and R5c-23's citation)
GONE23_BY_24 = ['owner R0-04.how', 'owner R0-04.pass', 'questions[Q9].question', 'fix23 insert: owner Q9.list[5]',
                'items[R6-W17].method', 'items[R6-W17].evidence', 'fix23 suffix: runs[R6].setup',
                'items[R6-W20].method', 'items[R6-W20].method', 'items[R6-W20].evidence', 'items[R7-03].method',
                'items[R7-03].bar', 'questions[Q4].why', 'owner Q4.why', 'items[R5c-23].method',
                'items[R6-W07].method', 'items[R3b-08].method', 'items[R3b-08].conditional', 'items[R6-19].unsure']
# check 26: fix23's code on fix25's output: plus R6-W17's unsure note (U1 added the fr status sentence after it)
GONE23_BY_25 = ['items[R6-W17].unsure']
# check 27: check 26 replaced no further check 23 text
GONE23_BY_26 = []
# check 28: check 27 replaced no further check 23 text
GONE23_BY_27 = []
assert sorted(chk_gone) == sorted(GONE23_IN_23 + GONE23_BY_24 + GONE23_BY_25 + GONE23_BY_26
                                  + GONE23_BY_27), chk_gone
chk_gone.clear()
# check 25: fix24's T1-T9 below also run in check-only mode on fix24's output (the backup copies); log stays silenced
# =====================================================================================================================
# check 24: T1-T9 (check 25: run in check-only mode on fix24's output; its asserts wrapped in chk_try). Only T5 adds
# model calls: one
# first run (a one-line coder task with a Light review) in each of the two new app-made Windows projects, gen-site
# (R6-19) and hooks-site (R6-W09), priced like R3b-08's per project (about USD 0.12) and added to those items' cost.
# T1, T2 and T6 add records and scans on the PC (Get-FileHash, Get-ChildItem, findstr /m: no model); T3, T7, T8 and T9
# change words; T4 moves R3b-08's USD 0.35 from conditional to planned (no new call).
# =====================================================================================================================
CLAUDE_COPY24 = "%USERPROFILE%\\.claude.json.before-step4"
DECIDE24 = ("If .claude.json changed, I do not put the old one back, because your own Claude Code may have written to it "
            "too. At the end I show you what changed and where the copy I kept is, and you decide.")
EXCEPT24 = "except .claude.json, which you decide about"

# ---- T1, T2, T6: R6-W17 takes its own before- and after-records; no copy of .claude.json in C:\FrTest; token scan
CC_CODE24 = ("packages/runtime/src/agent/sdk.ts:630-638 builds the run's environment from claudeCodeEnv, which keeps "
             "HOME, USERPROFILE, HOMEDRIVE and HOMEPATH (:1683-1686); nothing in packages/ sets CLAUDE_CONFIG_DIR")
W17_SCAN24 = ("Token scan, right after the check (names only, never content): R6-W02's findstr again over "
              "\"C:\\FrTest\\home\\*\" (and \"C:\\FrTest\\home2\\*\" on that route) must find 0 files; over "
              "\"%USERPROFILE%\\.claude\\*\" and \"%USERPROFILE%\\.claude.json\" a file counts if it is new and "
              "matches, or its sha256 changed and it matches (his own Claude Code may keep its own sign-in there, so an "
              "unchanged file that matched before does not count); a file that counts is a finding, named and never "
              "opened.")
W17_CC24 = (
    "Claude Code's own files (check 23; check 24): the subscription route runs Claude Code through the Agent SDK with "
    "the person's home folder (" + CC_CODE24 + "), so this check writes Claude Code's own files in the owner's Windows "
    "user folder, %USERPROFILE%\\.claude and %USERPROFILE%\\.claude.json, the files his own Claude Code uses; the app "
    "does not keep them apart (a fault for fixing; Q9's list names it). Before-record, taken immediately before this "
    "check starts (R6-W20 only names the step): whether both exist (Test-Path), the name, size and sha256 of every file "
    "under .claude and of .claude.json (Get-ChildItem -Recurse -File piped to Get-FileHash; names, sizes and hashes "
    "only), and R6-W02's names-only findstr over both, written to C:\\FrTest\\logs\\claude-before.txt. No copy of "
    ".claude.json is kept in C:\\FrTest: if it exists, one copy command makes " + CLAUDE_COPY24 + " in his user "
    "folder, which the session never opens, prints or sends. After-record, taken right after this check ends: the same "
    "record again, in C:\\FrTest\\logs\\claude-after.txt, naming every entry that is new and whether .claude.json's "
    "sha256 or size changed. " + W17_SCAN24 + " R7-03 shows the owner every new entry and removes only those he "
    "agrees to.\n\n")
rep(W17, "method", W17_CC23, W17_CC24, "items[R6-W17]")
W17_BAR_ADD24 = (" Right after it (check 24): R6-W02's names-only findstr finds 0 files under C:\\FrTest\\home (and "
                 "C:\\FrTest\\home2 on that route), and no file under %USERPROFILE%\\.claude or .claude.json counts (new "
                 "and matching, or changed and matching).")
setv(W17, "bar", "The task runs, or a plain sentence says what is missing and how to get it.", "The task runs, or a "
     "plain sentence says what is missing and how to get it." + W17_BAR_ADD24, "items[R6-W17]")
W17_EV24 = ("Screenshots, session log, C:\\FrTest\\logs\\claude-before.txt and claude-after.txt (names, sizes and hashes "
            "only; check 23), the token scan's findstr output and the times the two records were taken (check 24).")
setv(W17, "evidence", "Screenshots, session log, C:\\FrTest\\logs\\claude-before.txt and claude-after.txt (names and "
     "hashes only; check 23).", W17_EV24, "items[R6-W17]")
L17_PASS24 = ("The task runs, or a plain sentence says what is missing and how to get it. Then a names-only search finds "
              "the token in no test file and no new or changed Claude Code file.")
setv(L["R6-W17"], "pass", "The task runs, or a plain sentence says what is missing and how to get it.", L17_PASS24,
     "owner R6-W17", 35, owner=True)

# ---- T1, T2: R6-W20 only names the step; its undo list and bar say who decides about .claude.json
W20_ITEM24 = ("Claude Code's own files in his Windows user folder, %USERPROFILE%\\.claude and "
              "%USERPROFILE%\\.claude.json, which R6-W17's subscription check writes (the app does not keep them apart, "
              "a fault for fixing; R6-W17 records them immediately before and right after the check and makes one copy "
              "of .claude.json outside C:\\FrTest, " + CLAUDE_COPY24 + "; undo: R7-03 lists every new entry and removes "
              "only those the owner agrees to, and never puts .claude.json back: he decides about it; check 23; check "
              "24); ")
rep(W20, "method", W20_ITEM23, W20_ITEM24, "items[R6-W20]")
W20_RECORD24 = (" R6-W17's records (check 24): R6-W20 only names this step for the owner's yes; the before-record is "
                "taken immediately before R6-W17 starts and the after-record right after it ends (R6-W17's method). No "
                "copy of .claude.json is kept in C:\\FrTest: the record keeps only its sha256 and size, in "
                "C:\\FrTest\\logs, and the one copy, " + CLAUDE_COPY24 + ", stays outside the shared folder, never "
                "opened, printed or sent by the session.")
rep(W20, "method", W20_RECORD23, W20_RECORD24, "items[R6-W20]")
W20_BAR_OLD24 = ("Every change made on the PC has a recorded yes before it is made, and its undo is done in R7-03 (or kept "
                 "with the owner's yes).")
W20_BAR24 = ("Every change made on the PC has a recorded yes before it is made, and its undo is done in R7-03 (or kept "
             "with the owner's yes), except .claude.json, which is never put back: the owner decides about it in R7-03 "
             "(check 24).")
setv(W20, "bar", W20_BAR_OLD24, W20_BAR24, "items[R6-W20]")
setv(W20, "evidence", "C:\\FrTest\\logs\\approvals.txt (change, yes/no, time), R7-03's undo log, "
     "C:\\FrTest\\logs\\claude-before.txt (check 23).", "C:\\FrTest\\logs\\approvals.txt (change, yes/no, time), "
     "R7-03's undo log (check 24: the .claude records are R6-W17's evidence).", "items[R6-W20]")
L20_PASS_OLD24 = ("Every change made on the PC had your recorded yes first, and each is undone at the end, or kept with "
                  "your yes. A no skips the check that needs it.")
L20_PASS24 = ("Every PC change had your recorded yes first and is undone at the end or kept with your yes, " + EXCEPT24
              + ". A no skips the check that needs it.")
setv(L["R6-W20"], "pass", L20_PASS_OLD24, L20_PASS24, "owner R6-W20", 35, owner=True)
R6_SETUP_ADD24 = (" Claude Code's own files (check 23; check 24): R6-W17's subscription check writes "
                  "%USERPROFILE%\\.claude and %USERPROFILE%\\.claude.json, the files the owner's own Claude Code uses "
                  "(the app does not keep them apart); R6-W17 records them (names, sizes and hashes only, in "
                  "C:\\FrTest\\logs) immediately before and right after the check, no copy of .claude.json is kept in "
                  "C:\\FrTest (the one copy is " + CLAUDE_COPY24 + ", outside the shared folder), and R7-03 removes "
                  "only the new entries the owner agrees to.")
rep(RUNS["R6"], "setup", R6_SETUP_ADD23, R6_SETUP_ADD24, "runs[R6]")
A_RISK24 = ("no key file is put in a shared folder (check 24: R6-W17's records keep only names, sizes and hashes of "
            "Claude Code's files in C:\\FrTest\\logs, and the one copy of .claude.json stays outside it, as "
            + CLAUDE_COPY24 + ").")
WOPT = {o_["id"]: o_ for o_ in p["windows"]["options"]}
rep(WOPT["A"], "risks", "no key file is put in a shared folder.", A_RISK24, "windows.options[A]")

# ---- T1, T9: R7-03 lists the new entries and removes only those he agrees to; all six throwaway profiles named
SIX24 = ["fr-4-rehearsal", "fr-4-rehearsal2", "fr-4-vault", "fr-4-appimage", "fr-4-nokey", "fr-4smoke"]
R703_STEP2_24 = ("fr-4s2, the free checks' throwaway profiles " + ", ".join(SIX24[:-1]) + " and " + SIX24[-1]
                 + " (check 24), any other scratch profile made in step 4, and the Chromium profile folder.")
R703_STEP2_OLD24 = ("fr-4s2, fr-4-rehearsal, fr-4-nokey and the AppImage and scratch profiles made in step 4, and the "
                    "Chromium profile folder.")
rep(R703, "method", R703_STEP2_OLD24, R703_STEP2_24, "items[R7-03]")
R703_BAR_SIX24 = ("/home/frp/fr-4s2, the throwaway profiles " + ", ".join("/home/frp/" + x_ for x_ in SIX24[:-1])
                  + " and /home/frp/" + SIX24[-1] + " (check 24), or any other scratch profile made in step 4.")
R703_BAR_SIX_OLD24 = ("/home/frp/fr-4s2, /home/frp/fr-4-rehearsal, /home/frp/fr-4-nokey or the AppImage and scratch "
                      "profiles made in step 4.")
rep(R703, "bar", R703_BAR_SIX_OLD24, R703_BAR_SIX24, "items[R7-03]")
TRACE24 = ("the .claude\\projects folder named after the test task's folder under C:\\FrTest, and the session files "
           "under it")
R703_PC_ADD24 = (" 5b) Claude Code's own files (check 23; check 24): compare R6-W17's before- and after-records "
                 "(C:\\FrTest\\logs\\claude-before.txt and claude-after.txt) and show the owner a list of every entry "
                 "under %USERPROFILE%\\.claude that is new between them, each by name, marking those that can be traced "
                 "to the check (" + TRACE24 + "); remove those only with his yes in that same list, and nothing else; "
                 "never put .claude.json back (his own Claude Code may have written to it too): tell him whether its "
                 "sha256 or size changed and where the copy is (" + CLAUDE_COPY24 + "); he deletes it when he has "
                 "decided, or the session deletes it with his yes.")
rep(R703, "method", R703_PC_ADD23, R703_PC_ADD24, "items[R7-03]")
R703_BAR_ADD24 = (" Under %USERPROFILE%\\.claude (check 24): the owner saw the list of new entries; only entries he "
                  "agreed to are gone; every other entry is untouched. .claude.json was not put back, and he was told "
                  "whether it changed and where " + CLAUDE_COPY24 + " is.")
rep(R703, "bar", R703_BAR_ADD23, R703_BAR_ADD24, "items[R7-03]")

# ---- T1, T3: questions 4 and 9 and the page's Windows intro say the same in plain words
Q4_OLD24 = "R6-W20 records them first and R7-03 removes only what the check added (check 23)"
Q4_NEW24 = ("R6-W17 records them right before and right after the check, R7-03 lists every entry that is new between "
            "the two records and removes only those the owner agrees to, and .claude.json is never put back, because "
            "his own Claude Code may have written to it too: he is shown what changed and where the copy is (outside "
            "C:\\FrTest), and he decides (check 23; check 24)")
rep(Q["Q4"], "why", Q4_OLD24, Q4_NEW24, "questions[Q4]")
PQ4_OLD24 = "I record them first and at the end remove only what the check added."
PQ4_NEW24 = ("I record them right before and right after that check, show you what is new, and remove only the entries "
             "you agree to. " + DECIDE24)
rep(PQ["Q4"], "why", PQ4_OLD24, PQ4_NEW24, "owner Q4", owner=True)
rep(Q["Q9"], "question", "(each has its undo in R7-03, and you can refuse any one;", "(each has its undo in R7-03, "
    + EXCEPT24 + " (check 24), and you can refuse any one;", "questions[Q9]")
Q9_CC_OLD24 = " (R6-W17; R6-W20 records them first; check 23)"
Q9_CC_NEW24 = (" (R6-W17, check 23; check 24: R6-W17 records them right before and right after the check, R7-03 shows "
               "you what is new and removes only the entries you agree to, and .claude.json is never put back, because "
               "your own Claude Code may have written to it too: you are shown what changed and where the copy is, and "
               "you decide)")
rep(Q["Q9"], "question", Q9_CC_OLD24, Q9_CC_NEW24, "questions[Q9]")
PQ9_Q_OLD24 = "Which of these changes may I make on your PC? Each has an undo at the end, and you can refuse any one."
PQ9_Q24 = ("Which of these changes may I make on your PC? Each has an undo at the end, " + EXCEPT24 + ", and you can "
           "refuse any one.")
setv(PQ["Q9"], "question", PQ9_Q_OLD24, PQ9_Q24, "owner Q9", owner=True)
CC_FILES24 = (CC_FILES23 + ". I record them right before and right after that check, show you what is new, and remove "
              "only the entries you agree to. " + DECIDE24)
setl(PQ["Q9"]["list"], 5, CC_FILES23, CC_FILES24, "owner Q9.list", owner=True)
WIN_INTRO_OLD24 = ("<p>Nothing on your PC is connected to this session yet. Each change on your PC needs your yes before "
                   "it is made, and each has an undo.</p>")
WIN_INTRO24 = ("<p>Nothing on your PC is connected to this session yet. Each change on your PC needs your yes before it "
               "is made, and each has an undo, " + EXCEPT24 + ": the subscription check writes Claude Code's own files "
               "in your user folder (.claude and .claude.json). " + DECIDE24 + "</p>")
page_rep("T3 Windows intro", WIN_INTRO_OLD24, WIN_INTRO24)

# ---- T4: R3b-08 always runs (USD 0.35 from conditional to planned)
setv(R3B08, "conditional", R3B08_COND23, "", "items[R3b-08]")
setv(R3B08, "area", "Logistics: putting files into an app-made project without a push (fallback)", "Logistics: putting "
     "files into an app-made project without a push", "items[R3b-08]")
R3B08_FEAT24 = ("A first one-line coder task in each app-made project, then its given files dropped in (always for "
                "watch-check-c and gen-site; hooks-site when R4-02 uses an app-made project)")
setv(R3B08, "feature", "Fallback: a first coder task writes the given files into each app-made project (watch-check-c, "
     "gen-site, hooks-site)", R3B08_FEAT24, "items[R3b-08]")
R3B08_MONEY24 = ("(USD 0.35 for the three, in the plan's planned total: it always runs for watch-check-c and gen-site, "
                 "and for hooks-site when R4-02 uses an app-made project; check 24)")
R3B08_MONEY_OLD24 = "(USD 0.35 for the three, already in the plan's total; no other check's money changes)"
rep(R3B08, "method", R3B08_MONEY_OLD24, R3B08_MONEY24, "items[R3b-08]")
REV9_OLD24 = ("New R3b-08, a conditional and never-cut fallback for putting files in place: a first coder task writes the "
              "given files into watch-check-c, gen-site and hooks-site. USD 0.35 (0.25-0.6), used only if R0-04(b) finds "
              "no route.")
REV9_24 = ("New R3b-08, a never-cut first run for putting files in place: a one-line coder task in each app-made "
           "project, then its given files are dropped in (watch-check-c and gen-site always, hooks-site when R4-02 uses "
           "an app-made project). USD 0.35 (0.25-0.6), in the planned total.")
setl(rev["changes"], 9, REV9_OLD24, REV9_24, "owner/revise-summary.json changes")
setl(rev_raw["changes"], 9, REV9_OLD24, REV9_24, "owner/revise-summary.raw.json changes")

# ---- T5: R6-19 (gen-site) and R6-W09 (hooks-site) keep app-made projects, seeded after a priced first run
FIRST_RUN24 = 0.12
FOLDER_WHY24 = ("a project made from a folder opens no sandbox (docs/maintainers/sandbox.md:299-300; its brief has no "
                "git read-only line, packages/runtime/src/session/executor.ts:693-696)")


def seed_para24(name_, why_, judged_):
    return ("\n\nSeeding " + name_ + " on Windows (check 24): the project stays app-made, because " + FOLDER_WHY24
            + " and " + why_ + ". As on Linux (R3b-08), its first task is a one-line coder task with Light review, "
            "'Write a one-line README.md for this project.'" + judged_ + "; after it the given files are copied from "
            "C:\\FrTest\\seed\\" + name_ + "\\ (in the launcher pack on route C) into the project's folder, "
            "C:\\FrTest\\home\\data\\projects\\<id>\\workspace, and checked by fingerprint: each file's certutil "
            "-hashfile <file> SHA256 equals the seed's, and the next run's baseline commit holds them byte for byte. "
            "That first run is one extra real-model run, about USD 0.12 (R3b-08's per project), added to this item's "
            "cost.")


W19 = I["R6-19"]
R619_RUN_OLD24 = ("Then CAL-4a once and CAL-4b once (tester in Docker Desktop) on the gen-site project, exactly as R3b-05 "
                  "and R3b-06. If either writes, 2 more runs.")
R619_RUN24 = ("Then, in a new app-made project 'gen-site' on the PC, seeded after its first run (below), CAL-4a once and "
              "CAL-4b once (tester in Docker Desktop), exactly as R3b-05 and R3b-06. If either writes, 2 more runs."
              + seed_para24("gen-site", "CAL-4b's tester runs in Docker Desktop", ""))
rep(W19, "method", R619_RUN_OLD24, R619_RUN24, "items[R6-19]")
R619_UNSURE_OLD24 = ("whether gen-site's files can be seeded on the Windows project route: on Linux an app-made project "
                     "needs one first run before its files are dropped in (R0-04(b), check 23), and the same is expected "
                     "there.")
R619_UNSURE24 = ("whether an app-made project on Windows also has no folder until its first run, as on Linux (R0-04(b)); "
                 "the first run is planned either way (check 24).")
rep(W19, "unsure", R619_UNSURE_OLD24, R619_UNSURE24, "items[R6-19]")
R619_BASIS24 = ("CAL-4a USD 0.20-0.50 and CAL-4b 0.35-0.60 per run; the control about USD 0.35 (three small coder runs); "
                "plus the gen-site project's first run, about USD 0.12 (R3b-08's per project: step P coder 0.059 plus "
                "review 0.065; check 24)")
setv(W19, "cost_basis", "CAL-4a USD 0.20-0.50 and CAL-4b 0.35-0.60 per run; the control about USD 0.35 (three small "
     "coder runs)", R619_BASIS24, "items[R6-19]")
setv(W19, "evidence", "drawers, session Details, the test files, certutil -hashfile data.json SHA256 before and after "
     "each run.", "drawers, session Details, the test files, certutil -hashfile data.json SHA256 before and after each "
     "run; the gen-site first run's drawer and the seeded files' certutil values (check 24).", "items[R6-19]")
W09 = I["R6-W09"]
rep(W09, "method", "Includes CAL-5c (steps 13-15) and one run of each CAL-5a task (hooks-site) on Docker Desktop.",
    "Includes CAL-5c (steps 13-15) and one run of each CAL-5a task on Docker Desktop, in a new app-made project "
    "'hooks-site' on the PC, seeded after its first run (below).", "items[R6-W09]")
W09_TAIL24 = "what it tells the person when that is refused."
rep(W09, "method", W09_TAIL24, W09_TAIL24 + seed_para24("hooks-site", "the CAL-5a tasks run in Docker Desktop",
                                                         " (logistics, not judged for the brief line)"), "items[R6-W09]")
R6W09_BASIS24 = ("0.62-1.62 (about 10 small tasks; step P coder tasks cost CHF 0.02-0.10 a run, "
                 "/tmp/frbench/stepP/findings.md; plus the hooks-site project's first run, about USD 0.12, R3b-08's per "
                 "project: step P coder 0.059 plus review 0.065; check 24)")
setv(W09, "cost_basis", "0.5-1.5 (about 10 small tasks; step P coder tasks cost CHF 0.02-0.10 a run, "
     "/tmp/frbench/stepP/findings.md)", R6W09_BASIS24, "items[R6-W09]")
COST24 = {"R6-19": ((1.15, "0.8-1.5"), (1.27, "0.92-1.62")), "R6-W09": ((1.0, "0.5-1.5"), (1.12, "0.62-1.62"))}
for x_, ((c0_, r0_), (c1_, r1_)) in COST24.items():
    chk_try(lambda: (c1_ == round(c0_ + FIRST_RUN24, 2)), 'fix24 assert: c1_ == round(c0_ + FIRST_RUN24, 2)')
    lo0_, hi0_ = (float(v_) for v_ in r0_.split("-"))
    chk_try(lambda: (r1_ == "%g-%g" % (round(lo0_ + FIRST_RUN24, 2), round(hi0_ + FIRST_RUN24, 2))), 'fix24 assert: r1_ == "%g-%g" % (round(lo0_ + FIRST_RUN24, 2), round(hi0_ + FIRST_RUN24, 2))')
    setv(I[x_], "cost_usd", c0_, c1_, f"items[{x_}]")
    setv(I[x_], "cost_range", r0_, r1_, f"items[{x_}]")
    setv(L[x_], "cost_usd", c0_, c1_, f"owner {x_}")
L619_HOW24 = ("On your Windows PC: a local project whose test rewrites a saved file; a new generator project's small "
              "first task, files checked, one coder and one tester run (Docker Desktop); 2 more if either writes.")
setv(L["R6-19"], "how", "On your Windows PC, first a local project whose test rewrites a saved file; then one coder and "
     "one tester run on the generator project (tester in Docker Desktop); 2 more if either writes.", L619_HOW24,
     "owner R6-19", 35, owner=True)
L6W09_HOW24 = ("On your Windows PC with Docker Desktop, walk the 15 sandbox safety checks; a new project first runs one "
               "small task, then its files are copied in and checked; note each git change tried.")
setv(L["R6-W09"], "how", "On your Windows PC with Docker Desktop, walk the 15 sandbox safety checks, typing each task "
     "into the app; in each sandboxed task note any git change the agent tries and what it says.", L6W09_HOW24,
     "owner R6-W09", 35, owner=True)

# ---- T7: Run 1's summary and R0-04's title and feature: what the stand-in can do
RUN1_OLD24 = ("Check the installed build on Linux (already proven to be the right one), set the app's own spending cap, "
              "rehearse every click on the free stand-in model, and write down every pass mark before a cent is spent.")
REHEARSED24 = ("rehearsed every click the free stand-in model can do (planning, approving and merging are first seen in "
               "the paid runs)")
RUN1_OWNER24 = ("Check the installed build on Linux (already proven to be the right one), set the app's own spending "
                "cap, and write down every pass mark before a cent is spent. I already " + REHEARSED24 + ".")
RUN1_PLAN24 = ("Check the installed build on Linux (already proven to be the right one), set the app's own spending cap, "
               "and write down every pass mark before a cent is spent; R0-04 already " + REHEARSED24 + " (check 24).")
rep(pr["plain"], "R0", RUN1_OLD24, RUN1_OWNER24, "owner plain-runs plain", owner=True)
rep(RUNS["R0"], "plain", RUN1_OLD24, RUN1_PLAN24, "runs[R0]")
L004_TITLE24 = "A free rehearsal of every step the stand-in can do, before spending"
setv(L["R0-04"], "title", "A free rehearsal of every step before any money is spent", L004_TITLE24, "owner R0-04", 12,
     owner=True)
R004_FEAT24 = ("Walk every step the stand-in model can do on the installed app, before any money is spent (plan, approve "
               "and merge are first seen in the paid runs)")
setv(R004, "feature", "Walk every driver on the installed app with the stand-in model before any money is spent",
     R004_FEAT24, "items[R0-04]")

# ---- T8: a Docker problem never moves the Windows run to route C; an absent Docker leaves the Docker items not tried
DOCKER_ITEMS24 = ("R6-W07, R6-W08, R6-W09, R6-W10, R6-W11, R6-W04's task in Docker (its step 1), R6-W15's full-review "
                  "task in Docker Desktop, R6-19's tester run (CAL-4b) and R5c-21's Docker Desktop part")
DOCKER_RULE24 = ("If Docker is absent, the run stays on the chosen route, nothing is installed, and the Docker items are "
                 "recorded as not tried: " + DOCKER_ITEMS24)
A_GO_OLD24 = "If the folder is offline, Docker is not on Linux containers, or attaching fails too: route C."
A_GO24 = ("If the folder is offline, or attaching fails too: route C. If (4)'s docker line does not print linux, the "
          "owner is asked to start Docker Desktop (or switch it back to Linux containers) and (4) is run again; Docker "
          "alone never moves the run to route C. " + DOCKER_RULE24 + " (check 24).")
rep(WOPT["A"], "go_no_go", A_GO_OLD24, A_GO24, "windows.options[A]")
C_GO_OLD24 = ("1-probe.cmd prints done, and probe.log has a docker version line and three numeric exit codes (any value). "
              "W-08 is judged afterwards on its own bar.")
C_GO24 = ("1-probe.cmd prints done and writes probe.log. With Docker Desktop running, probe.log has a docker version line "
          "and three numeric exit codes (any value); W-08 is judged afterwards on its own bar. If probe.log shows Docker "
          "Desktop not running (or on Windows containers), the owner starts it (or switches it back to Linux "
          "containers) and runs 1-probe.cmd again; Docker alone never fails this go or no-go. " + DOCKER_RULE24
          + " (route A's rule; check 24).")
setv(WOPT["C"], "go_no_go", C_GO_OLD24, C_GO24, "windows.options[C]")
REC_OLD24 = ("Fallback: route C (you walk a plain checklist, with double-click launchers that collect the machine "
             "evidence).")
REC24 = ("Fallback: route C (you walk a plain checklist, with double-click launchers that collect the machine evidence), "
         "only if route A's shared folder or attaching fails; Docker alone never moves the run (check 24).")
rep(p["windows"], "recommendation", REC_OLD24, REC24, "windows")
PRA_GO_OLD24 = ("In the first 10 minutes I check what kind of command window your PC gives me, whether a 4-minute command "
                "finishes, whether a program I start keeps running, and that Docker Desktop and the build are ready. If "
                "any of that fails and can't be worked around, we switch to route C.")
PRA_GO24 = ("In the first 10 minutes I check what kind of command window your PC gives me, whether a 4-minute command "
            "finishes, whether a program I start keeps running, and that Docker Desktop and the build are ready. If "
            "Docker Desktop is not running, I ask you to start it (or switch it back to Linux containers) and check "
            "again. If Docker is not on your PC, we stay on this route, nothing is installed, and the Docker checks are "
            "reported as not tried. We switch to route C only if the shared folder or the connection to the app fails.")
setv(pr["windows"]["A"], "go", PRA_GO_OLD24, PRA_GO24, "owner plain-runs windows.A", owner=True)
PRC_GO_OLD24 = "The first launcher finishes and writes its log file. The rest follows the checklist pages."
PRC_GO24 = ("The first launcher finishes and writes its log file. If its log shows Docker Desktop not running, you start "
            "it (or switch it back to Linux containers) and run that launcher again. If Docker is not on your PC, "
            "nothing is installed and the Docker checks are reported as not tried. The rest follows the checklist "
            "pages.")
setv(pr["windows"]["C"], "go", PRC_GO_OLD24, PRC_GO24, "owner plain-runs windows.C", owner=True)
R6_STOP2_OLD24 = "Route A's 10-minute go or no-go test fails: switch to route C."
R6_STOP2_24 = ("Route A's 10-minute go or no-go test fails on the shared folder or on attaching: switch to route C. A "
               "failing docker test (4) never moves the route: the owner is asked to start Docker Desktop (or switch it "
               "back to Linux containers) and (4) is run again; if Docker is absent, nothing is installed and the Docker "
               "items are recorded as not tried (route A's go or no-go; check 24).")
setl(RUNS["R6"]["stops"], 2, R6_STOP2_OLD24, R6_STOP2_24, "runs[R6].stops")
rep(Q["Q1"], "default", "route A is tried first and route C is used if A's 10-minute test fails.", "route A is tried "
    "first and route C is used if A's 10-minute test fails on the shared folder or on attaching (a Docker problem never "
    "moves the run: Docker Desktop is started, or the Docker items are recorded as not tried; check 24).",
    "questions[Q1]")
PQ1_NEW24 = ("I try route A first and switch to route C only if A's 10-minute test fails on the shared folder or the "
             "connection to the app; if Docker is the problem, I ask you to start it, or the Docker checks are reported "
             "as not tried.")
rep(PQ["Q1"], "default", "I try route A first and switch to route C if A's 10-minute test fails.", PQ1_NEW24, "owner Q1",
    owner=True)
W07 = I["R6-W07"]
W07_S4_OLD24 = ("If Docker Desktop is absent or not running at route A's go/no-go, what the go/no-go says applies: its "
                "test (4) must print linux, else route C, whose click 3 starts Docker Desktop; nothing is installed for "
                "this check, and a Docker check that still cannot run is recorded as not tried. No model call.")
W07_S4_24 = ("If Docker Desktop is not running at the go/no-go, the owner is asked to start it (or switch it back to "
             "Linux containers) and the docker test is run again, on either route; Docker alone never moves the run to "
             "route C. If Docker is absent from the PC, the run stays on its route, nothing is installed, and this check "
             "and the other Docker items are recorded as not tried (route A's go/no-go; check 24). No model call.")
rep(W07, "method", W07_S4_OLD24, W07_S4_24, "items[R6-W07]")
SHOWN24 = "each state shown (not missing: Docker is installed on the PC)"
W07_FEAT_OLD24 = ("Settings -> Sandbox (Docker): every state, Download the sandbox, one task with a full review in the "
                  "container, cleanup")
W07_FEAT24 = ("Settings -> Sandbox (Docker): " + SHOWN24 + ", Download the sandbox, one task with a full review in the "
              "container, cleanup")
setv(W07, "feature", W07_FEAT_OLD24, W07_FEAT24, "items[R6-W07]")
setv(WIN["R6-W07"], "title", W07_FEAT_OLD24, W07_FEAT24, "windows.items_by_option[R6-W07]")
rep(W07, "bar", "Each state's words match setup-guide.md:206-226.", "Each state shown (not missing: Docker is installed "
    "on the PC) has the words of setup-guide.md:206-226 (check 24).", "items[R6-W07]")
L07W_TITLE24 = "Sandbox with Docker Desktop: each state shown, the download, one task, cleanup"
setv(L["R6-W07"], "title", "Sandbox with Docker Desktop: every state, the download, one task, cleanup", L07W_TITLE24,
     "owner R6-W07", 12, owner=True)
L07W_PASS24 = ("Each state shown (not 'missing': Docker is on your PC) matches the guide; the download is ready without "
               "a restart; the task shows its sandbox check and ends 'Reviewed and tried'; nothing left behind.")
setv(L["R6-W07"], "pass", "Each state's words match the setup guide; the download reaches ready without a restart; the "
     "task shows the review's sandbox command and result and ends 'Reviewed and tried'; no sandbox leftovers remain.",
     L07W_PASS24, "owner R6-W07", 35, owner=True)
W08_NODOCKER24 = (" If Docker is absent from the PC, nothing is installed for it and this check is recorded as not tried "
                  "(route A's go/no-go; check 24).")
rep(I["R6-W08"], "method", "A failure stops step 4 and is reported before hand-over.", "A failure stops step 4 and is "
    "reported before hand-over." + W08_NODOCKER24, "items[R6-W08]")
NC5_OLD24 = "zero-cost checks that always run: R0-07; once the owner's PC is connected: R6-W08"
setl(t["never_cut"], 5, NC5_OLD24, NC5_OLD24 + " (if Docker is absent on the PC, nothing is installed and R6-W08 is "
     "recorded as not tried, with the other Docker items; check 24)", "totals.never_cut")
KL_OLD24 = list(t["known_limits"])[:-1]  # check 25: fix24's output already ends with KL_DOCKER24 (a suffix check below)
chk_try(lambda: (len(KL_OLD24) == 4), 'fix24 assert: len(KL_OLD24) == 4')
KL_DOCKER24 = ("Docker on the owner's PC (check 24): nothing is installed for step 4. If Docker Desktop is absent there, "
               "the Windows run stays on its route and the Docker items are recorded as not tried: " + DOCKER_ITEMS24
               + "; R6-W08 among them is never cut, so the hand-over then says that U-114's .GIT/GIT~1 protection was "
               "not seen on the PC.")
setv(t, "known_limits", KL_OLD24, KL_OLD24 + [KL_DOCKER24], "totals")
page_rep("T8 win_nc_line", "               'profile.')\n",
         "               'profile. If Docker Desktop is not on your PC, nothing is installed for it: the never-cut check '\n"
         "               f'\"{fb_title(\"R6-W08\")}\" and the other Docker checks are reported as not tried.')\n")

# ---- T9: the nits
rep(I["R5c-23"], "method", "(check 23: the Agent SDK writes the first three on this route, "
    "packages/runtime/src/agent/sdk.ts:629-636),", "(check 23; check 24: the Agent SDK writes /home/frp/.claude, "
    "/home/frp/.claude.json and /tmp/claude-30033 on this route: packages/runtime/src/agent/sdk.ts:630-638 builds the "
    "run's environment and :1683-1686 keep HOME and the other home variables),", "items[R5c-23]")
R117_BAR24 = ("Stop now ends the run within 3 s, measured from the daemon's stop log line to the end of the run, and "
              "nothing more is spent; the time from the press to that log line keeps its own rule (more than 5 s is a "
              "finding; check 24).")
rep(I["R1-17"], "bar", "Stop now ends the run within 3 s and nothing more is spent.", R117_BAR24, "items[R1-17]")
L16B_PASS24 = ("Linux's pause words, no Continue; any second Start runs nothing, with the 80% words; nothing spent from "
               "the judged pause (if the check was started again, the new task's) to the raise; raise confirmed; Done.")
setv(L["R6-W16b"], "pass", W16B_PASS22, L16B_PASS24, "owner R6-W16b", 35, owner=True)
L003_HOW24 = ("Part done: the scripts are set up on Linux; the paid-run screenshots are still to come. The scripts press "
              "the app's buttons in a browser copy and, at each milestone, in the real window.")
L011_HOW24 = ("Part done: one folder for each check's screenshots, app records and spending lines is set up on Linux, and "
              "the first scan for secrets ran; the daily backups are still to come.")
setv(L["R0-03"], "how", "Done: the scripts are set up on Linux. They press the app's buttons in a browser copy of the "
     "screens and, at each milestone, screenshot and press the same buttons in the real window.", L003_HOW24,
     "owner R0-03", 35, owner=True)
setv(L["R0-11"], "how", "Done: one folder for each check's screenshots, app records and spending lines is set up on "
     "Linux; each day ends with a scan for secrets, then a backup elsewhere.", L011_HOW24, "owner R0-11", 35, owner=True)
READY_OLD24 = "; Settings -> Sandbox (Docker) reads Ready."
L017_PASS_OLD24 = ("The automatic checks and the app build succeed on that exact version; every test suite passes; the "
                   "installed app is proven to be that exact build" + READY_OLD24)
setv(L["R0-17"], "pass", L017_PASS_OLD24, L017_PASS_OLD24[:-len(READY_OLD24)] + ".", "owner R0-17", 35, owner=True)
rep(I["R0-17"], "bar", "n/a: installed before any run on fr-4" + READY_OLD24, "n/a: installed before any run on fr-4 "
    "(R0-07 reads the Sandbox card; check 24).", "items[R0-17]")
L004_HOW24 = ("Done: every step the stand-in can do passed. In the first pass a sign-in placeholder was saved and Start "
              "was refused at no cost; that is recorded as a fault and its files were removed.")
L004_PASS24 = ("Every step the stand-in can do finished; planning, approving and merging are first seen in the paid runs. "
               "The app's logs name the stand-in; pass two saved no key or sign-in; no real money spent.")
setv(L["R0-04"], "how", L004_HOW23, L004_HOW24, "owner R0-04", 35, owner=True)
setv(L["R0-04"], "pass", L004_PASS23, L004_PASS24, "owner R0-04", 35, owner=True)

# ---- no word of this round's old texts left live
LIVE24 = json.dumps({k: v for k, v in p.items() if k not in ("verification", "changes_after_review")},
                    ensure_ascii=False)
OWN24 = json.dumps([cov, own, pq, pr, pf, rev], ensure_ascii=False)
chk_try(lambda: (not re.search(r"claude\.json\.before(?!-step4)", LIVE24 + json.dumps([own, pq, pr], ensure_ascii=False))), 'fix24 assert: not re.search(r"claude\\.json\\.before(?!-step4)", LIVE24 + json.dumps([own, pq, pr], ensure')
for gone_ in ("C:\\\\FrTest\\\\backup\\\\claude.json", "R6-W20 records them first",
              "R6-W20 records them before this check", "removes only what the check added",
              "removes only what this check added", "sdk.ts:629-636", ":1679-1686", "seeding fallback",
              "Docker is not on Linux containers, or attaching fails too", "used only if R0-04(b)",
              "can be seeded on the Windows project route", "Fallback: a first coder task"):
    chk_try(lambda: (gone_ not in LIVE24), 'fix24 assert: gone_ not in LIVE24')
for gone_ in ("remove only what the check added", "Each has an undo at the end, and you can refuse",
              "can't be worked around", "a conditional and never-cut fallback", "rehearse every click on the free",
              "every state, the download", "Settings -> Sandbox (Docker) reads Ready"):
    chk_try(lambda: (gone_ not in OWN24), 'fix24 assert: gone_ not in OWN24')
chk_try(lambda: ("each has an undo.</p>" not in page_src and page_src.count(EXCEPT24) == 1), 'fix24 assert: "each has an undo.</p>" not in page_src and page_src.count(EXCEPT24) == 1')
# ---- end of check 24's T1-T9 (check-only on fix24's output) ----
# check 25: fix24's own code on fix24's output: every change holds
GONE24_IN_24 = []
# check 26: fix24's code on fix25's output: the texts check 25 replaced (U1: R6-W17's method, bar, evidence and owner
# pass, R6-W20's item and record, R6's setup, question 4 (plan and owner); U2: R7-03's step 5b and bar, question 9's
# question and owner entry, the page's Windows intro; U4: R0-04's owner title and R6-W07's Docker sentence)
GONE24_BY_25 = ['items[R6-W17].method', 'items[R6-W17].bar', 'items[R6-W17].evidence', 'owner R6-W17.pass',
                'items[R6-W20].method', 'items[R6-W20].method', 'runs[R6].setup', 'items[R7-03].method',
                'items[R7-03].bar', 'questions[Q4].why', 'owner Q4.why', 'questions[Q9].question', 'owner Q9.list[5]',
                'gen_page.py (T3 Windows intro)', 'owner R0-04.title', 'items[R6-W07].method']
# check 27: fix24's code on fix26's output: the known limits (V6 added a sixth; fix24 counted four before its own)
GONE24_BY_26 = ['fix24 assert: len(KL_OLD24) == 4', 'totals.known_limits']
# check 28: fix24's code on fix27's output: the two owner lines W2 and W3 replaced (R0-04's how, R6-W16b's pass)
GONE24_BY_27 = ['owner R6-W16b.pass', 'owner R0-04.how']
assert sorted(chk_gone) == sorted(GONE24_IN_24 + GONE24_BY_25 + GONE24_BY_26 + GONE24_BY_27), chk_gone
chk_gone.clear()
# check 26: fix25's U1-U5 below also run in check-only mode on fix25's output (the backup copies); log stays silenced
# =====================================================================================================================
# check 25: U1-U5 (check 26: run in check-only mode on fix25's output; its asserts wrapped in chk_try). No change here
# adds a model call:
# U1 moves the subscription token's paste into R6-W17 and adds a switch-back (a Settings choice, a Credential Manager
# entry removed with cmdkey, a restart and screen read-backs) and a read of one daemon log line; U2 adds an end record
# (Get-ChildItem, Get-FileHash); U3 adds a pattern file and a PowerShell search run by the owner (findstr, Select-String:
# names and a count only); U4 and U5 change words. R6-W17's one small task was already priced; the paid Windows items
# after it were already priced as API-key runs.
# =====================================================================================================================
SCAN25 = 'findstr /s /m /l /g:"C:\\FrTest\\logs\\scan-patterns.txt"'
U25_SUB_RULE = "'Subscription first, then wait'"
R6_ORDER_START25 = list(RUNS["R6"]["item_ids"])  # U1 (d): R6-W17 keeps its place
U1_PICK_CODE25 = ("the pick finds no subscription credential in the vault and reads it as unavailable "
                  "(packages/runtime/src/wiring/billing-pick.ts:203-217), an unavailable source is skipped, not waited "
                  "for (packages/billing/src/router.ts:265-269), and a key run takes the loop driver "
                  "(billing-pick.ts:778)")

# ---- U1 (a): route A's click 11 moves out of set-up: the token is pasted only when R6-W17 is next
CLICK11_OLD25 = ("11. For the subscription check: in Forerunner's Settings -> Accounts and keys paste your Claude subscription "
                 "token yourself (the one 'claude setup-token' made; never in chat).")
CLICK11_25 = ("11. For the subscription check only, not during set-up: when this session says that check is next, paste "
              "your Claude subscription token in Forerunner's Settings -> Accounts and keys yourself (the one 'claude "
              "setup-token' made; never in chat). Right after its one task: Settings -> Basics -> 'Which Claude does the "
              "work' -> 'API key only' (press Change if asked), then say yes when I ask to remove the token from the "
              "test profile, and look at both on screen.")
setl(p["windows"]["options"][0]["owner_clicks"], 10, CLICK11_OLD25, CLICK11_25, "windows.options[A].owner_clicks",
     owner=True)

# ---- U1 (a), (b), (c), (d), (e): R6-W17's method, bar, evidence, unsure and owner line
W17_P2_OLD25 = ("Q4 was answered yes on 21 Dec: the owner pastes the subscription token in Settings -> Accounts and keys "
                "himself, never in chat (route A's click list has the step); without it this item is recorded as not "
                "tried. If money runs short it is cut at rank 7 of the cut order.")
W17_P2_25 = ("Q4 was answered yes on 21 Dec. On Windows the subscription is used only inside this check (check 25): until "
             "it starts, the test profile holds only the API key; the owner pastes the subscription token in Settings -> "
             "Accounts and keys himself, never in chat, only when the session says this check is next (route A's click "
             "11; route C's checklist page), and it is removed right after this check's one task (step (5) below). With "
             "only the API key saved, the default rule " + U25_SUB_RULE + " (packages/billing/src/policy.ts:68) uses "
             "the key: " + U1_PICK_CODE25 + "; so 'API key only' is not needed at set-up. Without the token this item "
             "is recorded as not tried. If money runs short it is cut at rank 7 of the cut order.")
rep(I["R6-W17"], "method", W17_P2_OLD25, W17_P2_25, "items[R6-W17]")
W17_SWITCH25 = (
    "(5) Switch-back, right after that task: while both credentials are still saved, 'Which Claude does the work' is "
    "set to 'API key only' (packages/billing/src/policy.ts:22, :37); the owner presses Change if the app asks (a "
    "change to a preset that can move more money asks his yes, policy.ts:189-193), and 'Saved' and the selection are "
    "read back with a screenshot. Then the token is removed from the test profile. The app has no button or command "
    "that removes a saved Claude credential (Settings -> Accounts and keys only opens the setup assistant, "
    "apps/ui/src/pages/SettingsPage.tsx:947-1019; fr runner-key remove deletes only cloud_runner_vault_key entries, "
    "packages/runtime/src/secrets/runner-key-cli.ts:97-104, packages/vault/src/runner-unlock.ts:224-229; a finding "
    "for the fix phase), so after Tray -> Quit Forerunner -> Quit and stop, and only with the owner's yes, the session "
    "lists the Credential Manager names (cmdkey /list, names only) and deletes exactly the forerunner-step4 entry for "
    "anthropic_subscription_token with cmdkey /delete (the test profile keeps its keys in Credential Manager under "
    "forerunner-step4: packages/vault/src/open.ts:48, :55-64, packages/vault/src/keyring.ts:50-61; the token's name: "
    "packages/runtime/src/setup/wizard.ts:44); on route C, remove-test-token.cmd does the same after he types yes. "
    "The app is started again. Whether a credential is saved is read from its entry each time (keyring.ts:148-151, "
    ":168-170; packages/runtime/src/setup/routes.ts:140-142; billing-pick.ts:800-804), so Settings -> Accounts and "
    "keys must read 'Claude: connected (API key)' (SettingsPage.tsx:938-943) and 'Which Claude does the work' the "
    "one-key sentence 'Only your API key is saved: it does the work, at a cost per use; ...' "
    "(packages/runtime/src/daemon/credential-policy-view.ts:110-125), both read back with screenshots. So after the "
    "check the test profile has no subscription token and API key only is selected, read back; the next task's log "
    "shows the API-key route (step (8) below). ")
W17_FIND25 = (
    "Then the owner runs C:\\FrTest\\logs\\find-test-token.ps1 himself (right-click -> Run with PowerShell): it asks "
    "him to paste the same subscription token into a hidden prompt (Read-Host -AsSecureString), searches "
    "C:\\FrTest\\home*, %USERPROFILE%\\.claude and %USERPROFILE%\\.claude.json for that exact value, prints only file "
    "names and a count (never the value), writes them to C:\\FrTest\\logs\\token-search.txt and clears the value at "
    "the end. Expected: 0 files, because the app keeps a saved key in Windows Credential Manager, or, if the OS store "
    "is unavailable, in its encrypted file vault (one AES-256-GCM ciphertext per entry: packages/vault/src/open.ts:71-83, "
    "packages/vault/src/file.ts:14-18), never as plain text; a match is a finding, named and never opened (if that "
    "file's sha256 is the same as in the before-record, the finding says it was there before this check). ")
W17_LOG25 = (
    "(8) The first paid Windows task after this check (normally R6-W18's) must show the API-key route: its 'billing "
    "source picked' line in C:\\FrTest\\home\\logs\\daemon-shell.log (apps/desktop/src-tauri/src/supervisor.rs:26, "
    ":43-45; apps/desktop/src-tauri/src/dirs.rs:143) reads \"kind\":\"api_key\" and \"driver\":\"loop\" "
    "(billing-pick.ts:778-789; a subscription pick reads \"kind\":\"subscription\" and \"driver\":\"sdk\"); the session "
    "reads only that line. If it shows the subscription route, R6 stops and the owner is asked (R6's stops). No paid "
    "Windows item after this check uses the subscription; they were already priced as API-key runs. ")
W17_CC25 = (
    "Claude Code's own files and the switch-back (check 23; check 24; check 25): the subscription route runs Claude "
    "Code through the Agent SDK with the person's home folder (" + CC_CODE24 + "), so this check writes Claude Code's "
    "own files in the owner's Windows user folder, %USERPROFILE%\\.claude and %USERPROFILE%\\.claude.json, the files "
    "his own Claude Code uses; the app does not keep them apart (a fault for fixing; Q9's list names it). The order "
    "(check 25): (1) Before-record, taken immediately before this check starts (R6-W20 only names the step): whether "
    "both exist (Test-Path), the name, size and sha256 of every file under .claude and of .claude.json (Get-ChildItem "
    "-Recurse -File piped to Get-FileHash; names, sizes and hashes only), and the names-only prefix scan " + SCAN25
    + " over both, recorded as information only (his own Claude Code sign-in there holds a token with that prefix), "
    "written to C:\\FrTest\\logs\\claude-before.txt. No copy of .claude.json is kept in C:\\FrTest: if it exists, one "
    "copy command makes " + CLAUDE_COPY24 + " in his user folder, which the session never opens, prints or sends. "
    "(2) The owner pastes the subscription token in Settings -> Accounts and keys himself. (3) Settings -> Basics -> "
    "'Which Claude does the work' (apps/ui/src/pages/CredentialPolicySection.tsx:133; its menu shows only while both "
    "the subscription and the API key are saved: packages/runtime/src/daemon/credential-policy-view.ts:621, :656-664) "
    "is set to " + U25_SUB_RULE + " (the default; left as it is if it already reads so) and read back with a "
    "screenshot. (4) One small coder task (and, if W-03 showed Git missing, once more without Git on the search path). "
    + W17_SWITCH25 +
    "(6) After-record, taken only after the switch-back: the same record as (1), in "
    "C:\\FrTest\\logs\\claude-after.txt, naming every entry that is new or changed and whether .claude.json's sha256 or "
    "size changed. (7) Scans, names only, never content: the prefix scan " + SCAN25 + " over \"C:\\FrTest\\home\\*\" "
    "(and \"C:\\FrTest\\home2\\*\" on that route) must find 0 files; that is the leak test. Over .claude and "
    ".claude.json its matches are recorded as information ('yours'), not as a failure. " + W17_FIND25 + W17_LOG25 +
    "On route C the owner's launchers do these steps when the checklist page says so: record-before.cmd (1), "
    "remove-test-token.cmd (5), record-after.cmd (6 and the prefix scan) and find-test-token.ps1. "
    "R7-03 takes an end record and removes only the entries this check made, and only with the owner's yes (R7-03's "
    "step 5b).\n\n")
rep(I["R6-W17"], "method", W17_CC24, W17_CC25, "items[R6-W17]")
W17_BAR_ADD25 = (" After the check (check 24; check 25): the test profile has no subscription token and API key only is "
                 "selected, read back; the next task's log shows the API-key route (\"kind\":\"api_key\", "
                 "\"driver\":\"loop\"). The prefix scan finds 0 files under C:\\FrTest\\home (and C:\\FrTest\\home2 on "
                 "that route), and find-test-token.ps1 finds the test token in no file under %USERPROFILE%\\.claude, "
                 "in .claude.json or under C:\\FrTest\\home* (the app keeps saved keys in Credential Manager, or "
                 "encrypted, so no plain match is expected). Prefix matches under .claude are information ('yours'), "
                 "not a failure.")
rep(I["R6-W17"], "bar", W17_BAR_ADD24, W17_BAR_ADD25, "items[R6-W17]")
W17_EV25 = ("Screenshots (the rule set to the subscription; 'API key only' saved; after the restart 'Claude: connected "
            "(API key)' and the one-key sentence; check 25), session log, C:\\FrTest\\logs\\claude-before.txt and "
            "claude-after.txt (names, sizes and hashes only; check 23), the prefix scan's findstr output, "
            "C:\\FrTest\\logs\\token-search.txt (names and a count only), the cmdkey /list names before and after the "
            "removal, the next paid task's 'billing source picked' line from daemon-shell.log, and the times the two "
            "records were taken (check 24; check 25).")
setv(I["R6-W17"], "evidence", W17_EV24, W17_EV25, "items[R6-W17]")
W17_UNSURE_ADD25 = (" Whether fr status still lists the removed token's name after cmdkey /delete: the keyring vault's "
                    "name list (__index__, packages/vault/src/keyring.ts:18, :164-166) changes only through the app's "
                    "own delete, while 'saved' reads the entry itself (:168-170); a cosmetic finding if so (check 25).")
rep(I["R6-W17"], "unsure", "so setting it is not planned (check 23).", "so setting it is not planned (check 23)."
    + W17_UNSURE_ADD25, "items[R6-W17]")
L17_HOW_OLD25 = ("On Windows, after you paste your subscription token yourself, switch Settings to the Claude subscription "
                 "and run one small coder task; if Git was found missing earlier, once more with Git hidden.")
L17_HOW25 = ("When I say it is next, you paste your subscription token and one small task runs on it (twice if Git was "
             "missing); then the token is removed and 'API key only' set.")
setv(L["R6-W17"], "how", L17_HOW_OLD25, L17_HOW25, "owner R6-W17", 35, owner=True)
L17_PASS25 = ("The task runs, or a plain sentence says what is missing and how to get it. Then the token is gone, 'API "
              "key only' shows, the next task uses the key; no file holds it.")
setv(L["R6-W17"], "pass", L17_PASS24, L17_PASS25, "owner R6-W17", 35, owner=True)

# ---- U1 (e), U2: R6-W20's list of PC changes names the token's paste and removal; its undo is the U2 rule
W20_ITEM25 = ("Claude Code's own files in his Windows user folder, %USERPROFILE%\\.claude and "
              "%USERPROFILE%\\.claude.json, which R6-W17's subscription check writes (the app does not keep them apart, "
              "a fault for fixing; R6-W17 records them immediately before the check and right after its switch-back, "
              "and makes one copy of .claude.json outside C:\\FrTest, " + CLAUDE_COPY24 + "; undo: R7-03 takes an end "
              "record, lists every entry new or changed since R6-W17's first record, removes only those traced to the "
              "check and only with the owner's yes, and never puts .claude.json back: he decides about it; check 23; "
              "check 24; check 25); the subscription token in the test profile (Credential Manager, forerunner-step4), "
              "saved only inside R6-W17: pasted at its start and removed right after its one task, with 'API key only' "
              "set and both read back (undo: done inside R6-W17; R7-03's cmdkey step deletes any forerunner-step4 "
              "entry left; check 25); ")
rep(I["R6-W20"], "method", W20_ITEM24, W20_ITEM25, "items[R6-W20]")
rep(I["R6-W20"], "method", "and the after-record right after it ends (R6-W17's method).", "and the after-record right "
    "after its switch-back (R6-W17's method; check 25).", "items[R6-W20]")

# ---- U1 (c), U2: R6's setup and a stop for a subscription pick after R6-W17
R6_SETUP_OLD25 = "and R7-03 removes only the new entries the owner agrees to."
R6_SETUP_NEW25 = ("and R7-03 takes an end record and removes only the entries that check made, and only with the owner's "
                  "yes (check 25). On Windows the subscription is used only inside R6-W17 (check 25): until it starts "
                  "the test profile holds only the API key; the token is pasted at its start and removed right after "
                  "its one task, with 'API key only' set and read back, and the first paid Windows task after it must "
                  "show the API-key route in its daemon log.")
rep(RUNS["R6"], "setup", R6_SETUP_OLD25, R6_SETUP_NEW25, "runs[R6]")
R6_STOP5_25 = ("After R6-W17, the first paid Windows task's 'billing source picked' line in daemon-shell.log shows the "
               "subscription route (\"kind\":\"subscription\", \"driver\":\"sdk\") instead of the API key: stop R6 and "
               "ask the owner (check 25).")
R6_STOPS_OLD25 = list(RUNS["R6"]["stops"])[:-1]  # check 26: fix25's output already ends with R6_STOP5_25 (checked below)
chk_try(lambda: (len(R6_STOPS_OLD25) == 5 and R6_STOPS_OLD25[2] == R6_STOP2_24), 'fix25 assert: len(R6_STOPS_OLD25) == 5 and R6_STOPS_OLD25[2] == R6_STOP2_24')
setv(RUNS["R6"], "stops", R6_STOPS_OLD25, R6_STOPS_OLD25 + [R6_STOP5_25], "runs[R6]")

# ---- U1 (e), U2: question 4 (plan and owner), question 9 (plan and owner), the page's Windows intro
Q4_KEPT_OLD25 = "never next to your own entries, and deleted in R7-03;"
Q4_KEPT25 = ("never next to your own entries, and kept there only for R6-W17: pasted when the session says R6-W17 is "
             "next and removed right after its one task, with 'API key only' selected and both read back, so the next "
             "paid Windows task's log shows the API-key route (R7-03 deletes whatever is left under forerunner-step4; "
             "check 25);")
rep(Q["Q4"], "why", Q4_KEPT_OLD25, Q4_KEPT25, "questions[Q4]")
Q4_RULE_OLD25 = "R7-03 lists every entry that is new between the two records and removes only those the owner agrees to"
Q4_RULE25 = ("R7-03 takes an end record, lists every entry new or changed since the first record and removes only those "
             "the check made, and only with the owner's yes (check 25)")
rep(Q["Q4"], "why", Q4_RULE_OLD25, Q4_RULE25, "questions[Q4]")
Q9_RULE_OLD25 = "R7-03 shows you what is new and removes only the entries you agree to"
Q9_RULE25 = ("R7-03 takes an end record, shows you what is new and removes only the entries that check made, and only "
             "if you agree (check 25)")
rep(Q["Q9"], "question", Q9_RULE_OLD25, Q9_RULE25, "questions[Q9]")
OWN_RULE_OLD25 = ("I record them right before and right after that check, show you what is new, and remove only the "
                  "entries you agree to.")
OWN_RULE25 = ("I record them right before and right after that check and again at the end, show you what is new, and "
              "remove only the entries that check made, and only if you agree.")
PQ4_SWITCH25 = ("On Windows you paste the token only when I say that check is next; right after its one task the token is "
                "removed and the app set to 'API key only', both shown to you on screen, and the next task must use the "
                "API key. ")
rep(PQ["Q4"], "why", "The token is kept apart in the test profile, but", PQ4_SWITCH25 + "The token is kept apart in the "
    "test profile, but", "owner Q4", owner=True)
rep(PQ["Q4"], "why", OWN_RULE_OLD25, OWN_RULE25, "owner Q4", owner=True)
CC_FILES25 = CC_FILES24.replace(OWN_RULE_OLD25, OWN_RULE25)
chk_try(lambda: (CC_FILES24.count(OWN_RULE_OLD25) == 1 and CC_FILES25 != CC_FILES24), 'fix25 assert: CC_FILES24.count(OWN_RULE_OLD25) == 1 and CC_FILES25 != CC_FILES24')
setl(PQ["Q9"]["list"], 5, CC_FILES24, CC_FILES25, "owner Q9.list", owner=True)
WIN_RULE25 = ("I record those files right before and right after that check and again at the end, show you what is new, "
              "and remove only the entries that check made, and only if you agree.")
WIN_INTRO25 = WIN_INTRO24.replace(" " + DECIDE24, " " + WIN_RULE25 + " " + DECIDE24)
chk_try(lambda: (WIN_INTRO24.count(" " + DECIDE24) == 1 and WIN_INTRO25 != WIN_INTRO24), 'fix25 assert: WIN_INTRO24.count(" " + DECIDE24) == 1 and WIN_INTRO25 != WIN_INTRO24')
page_rep("U2 Windows intro", WIN_INTRO24, WIN_INTRO25)

# ---- U2: R7-03 takes an end record and removes only the entries traced to the check, with the owner's yes
R703_PC_ADD25 = (" 5b) Claude Code's own files (check 23; check 24; check 25): take an end record with the same command "
                 "as R6-W17's after-record (route C: record-end.cmd), written to C:\\FrTest\\logs\\claude-end.txt, and compare it with R6-W17's "
                 "before-record (C:\\FrTest\\logs\\claude-before.txt), so anything written after R6-W17 shows too; "
                 "show the owner a list of every entry under %USERPROFILE%\\.claude that is new or changed between "
                 "them, each by name, with .claude.json's sha256 and size in both records, marking those that can be "
                 "traced to the check (" + TRACE24 + "); remove those only with his yes in that same list, and nothing "
                 "else; every other entry is listed as 'yours, not touched' (his own Claude Code, including the session "
                 "that runs route A, also writes there); never put .claude.json back (his own Claude Code may have "
                 "written to it too): tell him whether its sha256 or size changed and where the copy is ("
                 + CLAUDE_COPY24 + "); he deletes it when he has decided, or the session deletes it with his yes.")
rep(I["R7-03"], "method", R703_PC_ADD24, R703_PC_ADD25, "items[R7-03]")
R703_BAR_ADD25 = (" Under %USERPROFILE%\\.claude (check 24; check 25): the end record (C:\\FrTest\\logs\\claude-end.txt) "
                  "was compared with R6-W17's before-record, so entries written after R6-W17 are listed too, changed "
                  "ones included and those traced to the check marked; the owner saw the list of new entries; only "
                  "entries he agreed to are gone; every other entry is untouched, and only traced entries could be "
                  "removed. .claude.json was not put back, and he was told whether it changed and where "
                  + CLAUDE_COPY24 + " is.")
rep(I["R7-03"], "bar", R703_BAR_ADD24, R703_BAR_ADD25, "items[R7-03]")
R703_EV_OLD25 = "logs/cleanup.txt (pgrep, ls, df output), final secret scan."
R703_EV25 = ("logs/cleanup.txt (pgrep, ls, df output), final secret scan; on the PC, C:\\FrTest\\logs\\claude-end.txt and "
             "the list of new or changed .claude entries shown to the owner, with his answers (check 25).")
setv(I["R7-03"], "evidence", R703_EV_OLD25, R703_EV25, "items[R7-03]")

# ---- U5: the page's R7-03 card (the owner line)
L703_HOW_OLD25 = ("Quit all, delete test profiles and keys, undo set-up and approved PC changes, scan for secrets, reinstall "
                  "your build; you delete the two settings you added for step 4 and may revoke those two tokens.")
L703_HOW25 = ("Undo step 4; on your PC, show you new entries in .claude and whether .claude.json changed; remove only "
              "those the subscription check made, if you agree. You delete both token settings and may revoke them.")
chk_try(lambda: (words(L703_HOW25) == 35), 'fix25 assert: words(L703_HOW25) == 35')
setv(L["R7-03"], "how", L703_HOW_OLD25, L703_HOW25, "owner R7-03", 35, owner=True)
L703_PASS_OLD25 = ("Nothing running; no test keys left; step P profile unchanged (keys gone only if you allowed); set-up "
                   "files undone without rewriting history; scan finds 0 files; evidence kept; your projects and voice "
                   "folder as before.")
L703_PASS25 = ("Nothing running; no test keys left; step P profile unchanged unless you allowed; scan finds 0 files; "
               "evidence kept; you saw the list; only entries you agreed to are gone; every other entry is untouched.")
setv(L["R7-03"], "pass", L703_PASS_OLD25, L703_PASS25, "owner R7-03", 35, owner=True)

# ---- U3: every token-prefix findstr reads its search strings from a pattern file (R6-W02's two; R6-W17's above)
W02_A_OLD25 = 'findstr /s /m /c:"sk-ant-" /c:"github_pat_" "C:\\FrTest\\home\\*" "C:\\FrTest\\home2\\*".'
W02_A25 = SCAN25 + ' "C:\\FrTest\\home\\*" "C:\\FrTest\\home2\\*".'
rep(I["R6-W02"], "method", W02_A_OLD25, W02_A25, "items[R6-W02]")
W02_B_OLD25 = ('(4) A file-name-only search that no plain copy exists: findstr /s /m /c:"sk-ant-" /c:"github_pat_" '
               '"C:\\FrTest\\home\\*".')
W02_B25 = '(4) A file-name-only search that no plain copy exists: ' + SCAN25 + ' "C:\\FrTest\\home\\*".'
rep(I["R6-W02"], "method", W02_B_OLD25, W02_B25, "items[R6-W02]")
W02_PATTERNS25 = (
    "\n\nThe search strings (check 25): the pattern file C:\\FrTest\\logs\\scan-patterns.txt holds the Claude API key's "
    "prefix (the subscription token has it too) and the GitHub fine-grained token's prefix, one per line. It is written "
    "once, before step (4)'s first search, by the launcher C:\\FrTest\\make-scan-patterns.cmd (route A: the session "
    "puts it there and runs it; route C: it is in the launcher pack and double-clicked when its checklist page says "
    "so), which builds each prefix from two halves, so the whole prefix never appears on a command line, in a "
    "launcher's text or in a session transcript (route A runs through the owner's own Claude Code, which keeps its "
    "transcripts under %USERPROFILE%\\.claude). Every names-only token search in the plan uses /g: with this file "
    "(R6-W02, R6-W17). In C:\\FrTest\\home and home2 (test profiles only) a match is a leak; under "
    "%USERPROFILE%\\.claude and .claude.json it is not, since his own Claude Code sign-in there holds a token with that "
    "prefix (R6-W17).")
W02_TAIL25 = "If a file matches, report its name and never open it."
chk_try(lambda: (I["R6-W02"]["method"].endswith(W02_TAIL25 + W02_PATTERNS25)), 'fix25 assert: I["R6-W02"]["method"].endswith(W02_TAIL25)')
# check 26: fix25's output already ends with the pattern paragraph, so the tail is read with it
rep(I["R6-W02"], "method", W02_TAIL25, W02_TAIL25 + W02_PATTERNS25, "items[R6-W02]")

# ---- U4 plan[2]: route C names the launchers; R6-W17's route C cell
C_CLICKS_OLD25 = list(WOPT["C"]["owner_clicks"][:5]) + ["6." + WOPT["C"]["owner_clicks"][6][2:]]  # check 26: fix25's
# output already holds check 25's click 6 and the old click 6 as click 7; the old list is rebuilt from them (checked below)
chk_try(lambda: (len(C_CLICKS_OLD25) == 6 and C_CLICKS_OLD25[5].startswith("6. At the end double-click 9-collect.cmd:")), 'fix25 assert: len(C_CLICKS_OLD25) == 6 and C_CLICKS_OLD25[5].startswith("6. At the end double-click 9-co')
C_LAUNCH25 = ("6. Some checklist pages name a launcher; double-click it only when its page says so: make-scan-patterns.cmd "
              "(once, before the first search for plain copies of keys); for the subscription check, record-before.cmd "
              "right before it (the record before, and the one copy), then remove-test-token.cmd right after its one "
              "task and 'API key only' (it removes your subscription token from the test profile once you type yes), "
              "then record-after.cmd (the record after, and the names-only searches), then right-click "
              "C:\\FrTest\\logs\\find-test-token.ps1 -> Run with PowerShell and paste the same token into its hidden "
              "prompt; at the clean-up, record-end.cmd (the end record). Paste your subscription token only on that "
              "check's page, never during set-up or in chat.")
C_CLICKS25 = C_CLICKS_OLD25[:5] + [C_LAUNCH25, "7." + C_CLICKS_OLD25[5][2:]]
setv(WOPT["C"], "owner_clicks", C_CLICKS_OLD25, C_CLICKS25, "windows.options[C]")
written.append(("windows.options[C].owner_clicks[5]", C_LAUNCH25, None))
IBO_W17 = [x_ for x_ in p["windows"]["items_by_option"] if x_["item"] == "R6-W17"]
chk_try(lambda: (len(IBO_W17) == 1), 'fix25 assert: len(IBO_W17) == 1')
setv(IBO_W17[0], "C", "yes", "yes, with the launcher", "windows.items_by_option[R6-W17]")

# ---- U4 plan[3]: R3b-08's citation of the linked-folder brief
rep(I["R3b-08"], "method", "packages/runtime/src/session/executor.ts:697-699)", "packages/runtime/src/session/executor.ts"
    ":693-696; check 25)", "items[R3b-08]")

# ---- U4 plan[4]: R1-17's owner pass matches its bar (3 s once the app has the request)
L117_PASS_OLD25 = ("'Stop now' ends within 3 seconds, nothing more spent; the next Start reviews without rerunning. "
                   "'Stopped after the task, as asked' with counts matching Tasks. 'Stop all' blocks Start until 'Allow "
                   "sessions again'; Continue resumes.")
L117_PASS25 = ("'Stop now' ends within 3 seconds once the app has the request, nothing more spent; the next Start reviews "
               "without rerunning. 'Stop after this task': counts match Tasks. 'Stop all' blocks Start; Continue "
               "resumes.")
setv(L["R1-17"], "pass", L117_PASS_OLD25, L117_PASS25, "owner R1-17", 35, owner=True)

# ---- U4 plan[5]: the revise summary's changes 13 and 23 (re-read: the live hours_runs is 44.75)
chk_try(lambda: (t["hours_runs"] == 44.75 == rev["totals"]["hours_runs"] == rev_raw["totals"]["hours_runs"]), 'fix25 assert: t["hours_runs"] == 44.75 == rev["totals"]["hours_runs"] == rev_raw["totals"]["hours_runs"]')
REV13_OLD25, REV13_25 = "R1 lines 1-28 stay on a08c9618.", "R1 lines 1-28 run on the installed fix build 037648c9."
REV23_OLD25, REV23_25 = "hours (runs 42.75 + fixes 14.5)", "hours (runs 44.75 + fixes 14.5)"
for tag_, obj_ in (("owner/revise-summary.json", rev), ("owner/revise-summary.raw.json", rev_raw)):
    repl(obj_["changes"], 13, REV13_OLD25, REV13_25, tag_ + " changes")
    repl(obj_["changes"], 23, REV23_OLD25, REV23_25, tag_ + " changes")

# ---- U4 plan[6], page[4]: R0-04's owner title (11 words; replaces T7's longer one)
L004_TITLE25 = "Free rehearsal of every stand-in step, before any money is spent"
setv(L["R0-04"], "title", L004_TITLE24, L004_TITLE25, "owner R0-04", 12, owner=True)

# ---- U4 page[5]: R6-W07's Docker sentence says which steps make no model call
W07_S4_25 = W07_S4_24.replace(" No model call.", " The Docker steps make no model call; the full-review task does "
                              "(check 25).")
chk_try(lambda: (W07_S4_24.endswith(" No model call.") and W07_S4_24.count(" No model call.") == 1), 'fix25 assert: W07_S4_24.endswith(" No model call.") and W07_S4_24.count(" No model call.") == 1')
rep(I["R6-W07"], "method", W07_S4_24, W07_S4_25, "items[R6-W07]")

# ---- U4 page[3]: the never-cut line says what R5b-05 waits for (its condition in the plan)
NC_OLD25 = ('''    nc_sentence = (f" {NUMW.get(k, str(k))} of them {'runs' if k == 1 else 'run'} only if an earlier run did not "
                   f"already show the result or find a simpler way; {'it is' if k == 1 else 'they are'} tagged "
                   f"'only if needed', and {usd(nc_needed_usd)} of that figure is for {'it' if k == 1 else 'them'}.")
''')
NC_NEW25 = ('''    if k == 1 and nc_needed[0] in NC_WAITS:  # check 25 (page[3]): one such check: say what it waits for
        assert by_id[nc_needed[0]].get("conditional") == NC_WAITS[nc_needed[0]][0], ("its condition changed", nc_needed[0])
        nc_sentence = (f" One of them runs only if {NC_WAITS[nc_needed[0]][1]}; it is tagged 'only if needed', and "
                       f"{usd(nc_needed_usd)} of that figure is for it.")
    else:
        nc_sentence = (f" {NUMW.get(k, str(k))} of them {'runs' if k == 1 else 'run'} only if an earlier run did not "
                       f"already show the result or find a simpler way; {'it is' if k == 1 else 'they are'} tagged "
                       f"'only if needed', and {usd(nc_needed_usd)} of that figure is for {'it' if k == 1 else 'them'}.")
''')
page_rep("U4 page[3] never-cut line", NC_OLD25, NC_NEW25)
NC_WAITS_OLD25 = 'NUMW = {1: "One", 2: "Two", 3: "Three", 4: "Four", 5: "Five", 6: "Six", 7: "Seven", 8: "Eight", 9: "Nine"}\n'
NC_WAITS25 = (NC_WAITS_OLD25 + "# check 25: what a never-cut check that runs only if needed waits for (plan condition, "
              "plain words)\nNC_WAITS = {\"R5b-05\": (\"only if R1 had no send-back\", \"the real project had no "
              "sent-back task\")}\n")
page_rep("U4 page[3] NC_WAITS", NC_WAITS_OLD25, NC_WAITS25)
chk_try(lambda: (I["R5b-05"]["conditional"] == "only if R1 had no send-back" and I["R5b-05"]["never_cut"]), 'fix25 assert: I["R5b-05"]["conditional"] == "only if R1 had no send-back" and I["R5b-05"]["never_cut"]')
chk_try(lambda: (L["R5b-05"]["how"].startswith("Only if the real project had no sent-back task:")), 'fix25 assert: L["R5b-05"]["how"].startswith("Only if the real project had no sent-back task:")')
NC_LINE25 = ("One of them runs only if the real project had no sent-back task; it is tagged 'only if needed', and "
             "USD 0.35 of that figure is for it.")
# ---- end of check 25's U1-U5 (check-only on fix25's output) ----
# check 26: fix25's own code on fix25's output: every change holds
GONE25_IN_25 = []
# check 27: fix25's code on fix26's output: the texts check 26 replaced (V1: R6-W17's method, bar and evidence, the
# owner card, R6-W20's token entry, R6's setup and the new sixth stop, question 4's why (plan and owner); V2: route C's
# click 6; V4, V5: route A's click 11; V5: R7-03's card pass, R6-W02's two scans and its pattern paragraph)
GONE25_BY_26 = ['windows.options[A].owner_clicks[10]', 'items[R6-W17].method', 'items[R6-W17].method',
                'items[R6-W17].bar', 'items[R6-W17].evidence', 'owner R6-W17.how', 'owner R6-W17.pass',
                'items[R6-W20].method', 'runs[R6].setup', 'runs[R6].stops', 'questions[Q4].why', 'owner Q4.why',
                'owner R7-03.pass', 'items[R6-W02].method', 'items[R6-W02].method', 'items[R6-W02].method',
                'fix25 assert: I["R6-W02"]["method"].endswith(W02_TAIL25)', 'windows.options[C].owner_clicks']
# check 28: fix25's code on fix27's output: R1-17's owner pass (W3 replaced it)
GONE25_BY_27 = ['owner R1-17.pass']
assert sorted(chk_gone) == sorted(GONE25_IN_25 + GONE25_BY_26 + GONE25_BY_27), chk_gone
chk_gone.clear()
# check 27: fix26's V1-V6 below also run in check-only mode on fix26's output (the backup copies); log stays silenced
# =====================================================================================================================
# check 26: V1-V6 (check 27: run in check-only mode on fix26's output; its asserts wrapped in chk_try). No change here
# adds a model call:
# V1 names the test profile in use (forerunner-step4 or forerunner-step4b, C:\FrTest\home or home2) where R6-W17
# removes the token and reads the log, keeps that profile for the no-Git run and reads only the newest log line
# written after the switch-back; V2 adds a route C launcher that reads that one line (check-route.cmd); V3 says what
# the owner's yes and no mean at R6's sixth stop; V4 names the second paste of the token into find-test-token.ps1;
# V5 changes words (the app's order, findstr /i, question 9's list, R7-03's route C cell and card, the switch-back
# sentences); V6 records that the app cannot remove a saved Claude credential (a finding, a known limit, a card note).
# R6-W17's one small task (twice if Git is missing) was priced before; the paid Windows items after it were already
# priced as API-key runs.
# =====================================================================================================================
SCAN26 = 'findstr /s /i /m /l /g:"C:\\FrTest\\logs\\scan-patterns.txt"'
chk_try(lambda: (SCAN26 == SCAN25.replace("/s /m", "/s /i /m", 1)), 'fix26 assert: SCAN26 == SCAN25.replace("/s /m", "/s /i /m", 1)')
PROFILE_IN_USE26 = "forerunner-step4, or forerunner-step4b on R6-W16b's yes route"
LOGS_IN_USE26 = ("C:\\FrTest\\home\\logs\\daemon-shell.log, or C:\\FrTest\\home2\\logs\\daemon-shell.log on R6-W16b's "
                 "yes route")
SECOND_TASK26 = "(or its second task, if Git was missing)"
MARK26 = "C:\\FrTest\\logs\\switch-back-time.txt"
OK26, STOP26 = "'OK: API key'", "'STOP: the subscription was used. Do not go on; tell Claude.'"
w17_v_ = I["R6-W17"]["method"]
chk_try(lambda: (w17_v_.count(W17_CC25) == 0 and w17_v_.count(W17_P2_25) == 0), 'fix26 assert: w17_v_.count(W17_CC25) == 1 and w17_v_.count(W17_P2_25) == 1')  # check 27: on fix26's output check 25's texts are replaced

# ---- V5 page[5], V1: the paste paragraph names the profile in use and the app's order
W17_P2_OLD26 = "and it is removed right after this check's one task (step (5) below)."
W17_P2_NEW26 = ("and, right after this check's task " + SECOND_TASK26 + ", 'API key only' is set and then the token is "
                "removed from the test profile in use (step (5) below; check 26).")
rep(I["R6-W17"], "method", W17_P2_OLD26, W17_P2_NEW26, "items[R6-W17]")

# ---- V1: step (4)'s second run keeps the profile in use and changes only PATH
W17_STEP4_OLD26 = "(4) One small coder task (and, if W-03 showed Git missing, once more without Git on the search path). "
W17_STEP4_26 = ("(4) One small coder task (and, if W-03 showed Git missing, once more without Git on the search path: "
                "this second run keeps the test profile in use and its FORERUNNER_HOME, C:\\FrTest\\home, or "
                "C:\\FrTest\\home2 on R6-W16b's yes route, and changes only PATH; it does not use nogit-home or the "
                "step4nogit profile, which are R6-W03's; route A: the session starts the app from cmd as R6-W03 does, "
                "but with FORERUNNER_HOME set to the folder of the profile in use instead of C:\\FrTest\\nogit-home; "
                "route C: the checklist's launcher for this step does the same; check 26). ")
rep(I["R6-W17"], "method", W17_STEP4_OLD26, W17_STEP4_26, "items[R6-W17]")

# ---- V1, V5 page[5], V6: step (5) right after the task (or its second), the entry of the profile in use, the time
# mark for step (8), the missing removal recorded as a finding
rep(I["R6-W17"], "method", "(5) Switch-back, right after that task: while both", "(5) Switch-back, right after that task "
    + SECOND_TASK26 + ": while both", "items[R6-W17]")
W17_DEL_OLD26 = (
    "deletes exactly the forerunner-step4 entry for anthropic_subscription_token with cmdkey /delete (the test profile "
    "keeps its keys in Credential Manager under forerunner-step4: packages/vault/src/open.ts:48, :55-64, "
    "packages/vault/src/keyring.ts:50-61; the token's name: packages/runtime/src/setup/wizard.ts:44); on route C, "
    "remove-test-token.cmd does the same after he types yes. The app is started again.")
chk_try(lambda: (W17_SWITCH25.count(W17_DEL_OLD26) == 1), 'fix26 assert: W17_SWITCH25.count(W17_DEL_OLD26) == 1')
W17_DEL26 = (
    "deletes exactly the anthropic_subscription_token entry of the test profile in use with cmdkey /delete: the one "
    "under forerunner-step4 (C:\\FrTest\\home), or, on R6-W16b's yes route, the one under forerunner-step4b "
    "(C:\\FrTest\\home2, whose config names the profile step4b; R6-W16b's method) (a profile keeps its keys in "
    "Credential Manager under forerunner-<profile>: packages/vault/src/open.ts:48, :55-64, "
    "packages/vault/src/keyring.ts:50-61; the daemon opens the vault of its home's profile: "
    "packages/runtime/src/daemon/compose.ts:2022; the token's name: packages/runtime/src/setup/wizard.ts:44; check "
    "26); on route C, remove-test-token.cmd does the same after he types yes, taking the profile from the "
    "FORERUNNER_HOME it runs under. Right after the removal the time is written to " + MARK26 + " (route A: by the "
    "session; route C: by remove-test-token.cmd); only log lines written after it count in step (8). The missing "
    "removal is recorded as a finding for the fix phase (check 26): the token is removed with cmdkey only because "
    "the app cannot do it. The app is started again.")
rep(I["R6-W17"], "method", W17_DEL_OLD26, W17_DEL26, "items[R6-W17]")

# ---- V1: the state after the check names the profile in use and the newest line after the switch-back
LEAD_BAR26 = ("the test profile in use has no subscription token and API key only is selected, read back; the newest "
              "'billing source picked' line written after the switch-back shows the API-key route")
LEAD_BAR_OLD26 = ("the test profile has no subscription token and API key only is selected, read back; the next task's "
                  "log shows the API-key route")  # check 25's words (its final checks name them LEAD_BAR25)
rep(I["R6-W17"], "method", "So after the check " + LEAD_BAR_OLD26 + " (step (8) below).", "So after the check "
    + LEAD_BAR26 + " (step (8) below).", "items[R6-W17]")

# ---- V5 plan[3]: the two prefix scans in R6-W17 add /i
rep(I["R6-W17"], "method", SCAN25 + " over both,", SCAN26 + " over both,", "items[R6-W17]")
rep(I["R6-W17"], "method", SCAN25 + " over \"C:\\FrTest\\home\\*\"", SCAN26 + " over \"C:\\FrTest\\home\\*\"",
    "items[R6-W17]")

# ---- V4: who puts find-test-token.ps1 on the PC on route A
W17_FIND_OLD26 = "Then the owner runs C:\\FrTest\\logs\\find-test-token.ps1 himself (right-click -> Run with PowerShell): it asks"
W17_FIND_NEW26 = ("Then the owner runs C:\\FrTest\\logs\\find-test-token.ps1 himself (right-click -> Run with PowerShell; "
                  "route A: the session puts it in C:\\FrTest\\logs beforehand, as it does make-scan-patterns.cmd; "
                  "route C: it is in the launcher pack; check 26): it asks")
rep(I["R6-W17"], "method", W17_FIND_OLD26, W17_FIND_NEW26, "items[R6-W17]")

# ---- V1, V2, V3: step (8) reads only the newest line after the switch-back in the profile in use's log; route C's
# check-route.cmd prints only OK or STOP
W17_LOG_OLD26 = ("its 'billing source picked' line in C:\\FrTest\\home\\logs\\daemon-shell.log "
                 "(apps/desktop/src-tauri/src/supervisor.rs:26, :43-45; apps/desktop/src-tauri/src/dirs.rs:143) reads")
W17_LOG26 = ("the newest 'billing source picked' line written after the switch-back (the time at the start of the line "
             "is later than the one in " + MARK26 + "; older lines in the log do not count) in the log of the profile "
             "in use, " + LOGS_IN_USE26 + " (apps/desktop/src-tauri/src/supervisor.rs:26, :43-45; "
             "apps/desktop/src-tauri/src/dirs.rs:143; check 26), reads")
chk_try(lambda: (W17_LOG25.count(W17_LOG_OLD26) == 1), 'fix26 assert: W17_LOG25.count(W17_LOG_OLD26) == 1')
rep(I["R6-W17"], "method", W17_LOG_OLD26, W17_LOG26, "items[R6-W17]")
W17_STOPASK_OLD26 = "If it shows the subscription route, R6 stops and the owner is asked (R6's stops). "
W17_STOPASK26 = ("If it shows the subscription route, R6 stops and the owner is asked (R6's stops; what his yes and his "
                 "no mean: R6's sixth stop, check 26). ")
rep(I["R6-W17"], "method", W17_STOPASK_OLD26, W17_STOPASK26, "items[R6-W17]")
CHECK_ROUTE26 = (
    "On route C the owner double-clicks check-route.cmd right after that task, when the checklist says so (check 26): "
    "it reads only the newest 'billing source picked' line written after the time in switch-back-time.txt in "
    "%FORERUNNER_HOME%\\logs\\daemon-shell.log and prints only " + OK26 + " (\"kind\":\"api_key\" and "
    "\"driver\":\"loop\") or " + STOP26 + ", never any other log text; with no such line it prints STOP as well (it "
    "fails safe). The checklist stops there on STOP, or if 'Claude: connected (API key)' and the one-key sentence "
    "were not seen in step (5). ")
W17_PRICED_OLD26 = "they were already priced as API-key runs. On route C the owner's launchers"
rep(I["R6-W17"], "method", W17_PRICED_OLD26, "they were already priced as API-key runs. " + CHECK_ROUTE26
    + "On route C the owner's launchers", "items[R6-W17]")
W17_LAUNCH_OLD26 = "remove-test-token.cmd (5), record-after.cmd (6 and the prefix scan) and find-test-token.ps1. "
W17_LAUNCH26 = ("remove-test-token.cmd (5), record-after.cmd (6 and the prefix scan), find-test-token.ps1 (7) and "
                "check-route.cmd (8; check 26). ")
rep(I["R6-W17"], "method", W17_LAUNCH_OLD26, W17_LAUNCH26, "items[R6-W17]")
# R6-W17's Claude Code block and its step (5), as V1-V6 leave them (later checks read these); each old text occurs
# once in check 25's block
W17_PAIRS26 = [
    (W17_STEP4_OLD26, W17_STEP4_26),
    ("(5) Switch-back, right after that task: while both", "(5) Switch-back, right after that task " + SECOND_TASK26
     + ": while both"),
    (W17_DEL_OLD26, W17_DEL26),
    ("So after the check " + LEAD_BAR_OLD26 + " (step (8) below).", "So after the check " + LEAD_BAR26
     + " (step (8) below)."),
    (SCAN25 + " over both,", SCAN26 + " over both,"),
    (SCAN25 + " over \"C:\\FrTest\\home\\*\"", SCAN26 + " over \"C:\\FrTest\\home\\*\""),
    (W17_FIND_OLD26, W17_FIND_NEW26),
    (W17_LOG_OLD26, W17_LOG26),
    (W17_STOPASK_OLD26, W17_STOPASK26),
    (W17_PRICED_OLD26, "they were already priced as API-key runs. " + CHECK_ROUTE26 + "On route C the owner's launchers"),
    (W17_LAUNCH_OLD26, W17_LAUNCH26),
]
W17_CC26, W17_SWITCH26 = W17_CC25, W17_SWITCH25
for o_, n_ in W17_PAIRS26:
    chk_try(lambda: (W17_CC26.count(o_) == 1), 'fix26 assert: W17_CC26.count(o_) == 1')
    W17_CC26 = W17_CC26.replace(o_, n_, 1)
    W17_SWITCH26 = W17_SWITCH26.replace(o_, n_, 1)
chk_try(lambda: (I["R6-W17"]["method"].count(W17_CC26) == 1 and W17_CC26.count(W17_SWITCH26) == 1 and W17_SWITCH26 != W17_SWITCH25), 'fix26 assert: I["R6-W17"]["method"].count(W17_CC26) == 1 and W17_CC26.count(W17_SWITCH26) == 1 and W17_S')

# ---- V1: R6-W17's bar names the profile in use and the newest line after the switch-back
W17_BAR_ADD26 = (" After the check (check 24; check 25; check 26): " + LEAD_BAR26 + " (\"kind\":\"api_key\", "
                 "\"driver\":\"loop\"; route C: check-route.cmd printed " + OK26 + "). The profile in use is "
                 "forerunner-step4 with C:\\FrTest\\home\\logs\\daemon-shell.log, or forerunner-step4b with "
                 "C:\\FrTest\\home2\\logs\\daemon-shell.log on R6-W16b's yes route. The prefix scan finds 0 files "
                 "under C:\\FrTest\\home (and C:\\FrTest\\home2 on that route), and find-test-token.ps1 finds the test "
                 "token in no file under %USERPROFILE%\\.claude, in .claude.json or under C:\\FrTest\\home* (the app "
                 "keeps saved keys in Credential Manager, or encrypted, so no plain match is expected). Prefix matches "
                 "under .claude are information ('yours'), not a failure.")
rep(I["R6-W17"], "bar", W17_BAR_ADD25, W17_BAR_ADD26, "items[R6-W17]")
W17_EV_OLD26 = "the next paid task's 'billing source picked' line from daemon-shell.log, and"
W17_EV26 = ("the next paid task's newest 'billing source picked' line written after the switch-back, from the profile "
            "in use's daemon-shell.log, with " + MARK26 + " and, on route C, check-route.cmd's printed line (check 26), "
            "the finding that the app cannot remove a saved Claude credential (for the fix phase; check 26), and")
rep(I["R6-W17"], "evidence", W17_EV_OLD26, W17_EV26, "items[R6-W17]")

# ---- V1, V5 plan[2], page[7]: the owner's R6-W17 card in the app's real order, naming the profile in use
L17_HOW26 = ("When I say it is next, you paste your subscription token into the test profile in use; one small task "
             "runs (twice if Git was missing); then 'API key only' set, then the token removed.")
chk_try(lambda: (words(L17_HOW26) == 35), 'fix26 assert: words(L17_HOW26) == 35')
setv(L["R6-W17"], "how", L17_HOW25, L17_HOW26, "owner R6-W17", 35, owner=True)
L17_PASS26 = ("The task runs, or the app says what is missing. 'API key only' chosen with both saved; then token "
              "removed; only your API key shown, connected; next task uses it; no file holds the token.")
chk_try(lambda: (words(L17_PASS26) == 35), 'fix26 assert: words(L17_PASS26) == 35')
setv(L["R6-W17"], "pass", L17_PASS25, L17_PASS26, "owner R6-W17", 35, owner=True)

# ---- V1: R6-W20's list names the profile in use; V5: the app's order; V6: removed with cmdkey
W20_TOKEN_OLD26 = ("the subscription token in the test profile (Credential Manager, forerunner-step4), saved only inside "
                   "R6-W17: pasted at its start and removed right after its one task, with 'API key only' set and both "
                   "read back (undo: done inside R6-W17; R7-03's cmdkey step deletes any forerunner-step4 entry left; "
                   "check 25); ")
chk_try(lambda: (W20_ITEM25.endswith(W20_TOKEN_OLD26)), 'fix26 assert: W20_ITEM25.endswith(W20_TOKEN_OLD26)')
W20_TOKEN26 = ("the subscription token in the test profile in use (Credential Manager, " + PROFILE_IN_USE26 + "), "
               "saved only inside R6-W17: pasted at its start and, right after its task " + SECOND_TASK26 + ", 'API "
               "key only' set and then the token removed, both read back (undo: done inside R6-W17 with cmdkey, since "
               "the app has no way to remove it; R7-03's cmdkey step deletes any forerunner-step4 or forerunner-step4b "
               "entry left; check 25; check 26); ")
rep(I["R6-W20"], "method", W20_TOKEN_OLD26, W20_TOKEN26, "items[R6-W20]")

# ---- V1, V2: R6's setup
R6_SETUP_OLD26 = ("the token is pasted at its start and removed right after its one task, with 'API key only' set and "
                  "read back, and the first paid Windows task after it must show the API-key route in its daemon log.")
chk_try(lambda: (R6_SETUP_NEW25.endswith(R6_SETUP_OLD26)), 'fix26 assert: R6_SETUP_NEW25.endswith(R6_SETUP_OLD26)')
R6_SETUP26 = ("the token is pasted at its start into the test profile in use and, right after its task "
              + SECOND_TASK26 + ", 'API key only' is set and then the token removed, both read back, and the newest "
              "'billing source picked' line written after the switch-back, for the first paid Windows task after it, "
              "must show the API-key route in that profile's daemon log (route C: check-route.cmd; check 26).")
rep(RUNS["R6"], "setup", R6_SETUP_OLD26, R6_SETUP26, "runs[R6]")

# ---- V1, V3: R6's sixth stop names the log of the profile in use and says what his yes and his no mean
R6_STOP5_26 = ("After R6-W17, the newest 'billing source picked' line written after the switch-back in the "
               "daemon-shell.log of the profile in use (C:\\FrTest\\home\\logs, or C:\\FrTest\\home2\\logs on "
               "R6-W16b's yes route), read for the first paid Windows task after it, shows the subscription route "
               "(\"kind\":\"subscription\", \"driver\":\"sdk\") instead of the API key (route C: check-route.cmd prints "
               "STOP): stop R6 and ask the owner whether to go on (check 25). Yes: the token is removed again (R6-W17's "
               "step (5)), the app started again, the next paid task's line checked again, and only then do the "
               "remaining paid Windows checks go on. No: the remaining paid Windows checks are reported as not tried. "
               "Either way the free Windows checks and the clean-up (R7-03) run (check 26).")
setl(RUNS["R6"]["stops"], 5, R6_STOP5_25, R6_STOP5_26, "runs[R6].stops")

# ---- V1, V3, V4, V5: question 4's why (plan)
Q4_KEPT_OLD26 = "The subscription token would be saved under the test profile (forerunner-step4), " + Q4_KEPT25
Q4_KEPT26 = ("The subscription token would be saved under the test profile in use (" + PROFILE_IN_USE26 + "), never "
             "next to your own entries, and kept there only for R6-W17: pasted when the session says R6-W17 is next "
             "and, right after its task " + SECOND_TASK26 + ", 'API key only' selected and then the token removed, "
             "both read back, so the newest log line of the next paid Windows task, written after the switch-back, "
             "shows the API-key route; if it shows the subscription, R6 stops and he is asked: yes, the token is "
             "removed again, the app restarted and that line checked again before the remaining paid Windows checks "
             "go on; no, they are reported as not tried; the free Windows checks and R7-03 run either way; after the "
             "switch-back he pastes the same token once more, into the hidden prompt of find-test-token.ps1, which "
             "prints only file names and a count (R7-03 deletes whatever is left under forerunner-step4 or "
             "forerunner-step4b; check 25; check 26);")
rep(Q["Q4"], "why", Q4_KEPT_OLD26, Q4_KEPT26, "questions[Q4]")

# ---- V3, V4, V5: question 4's why (owner, the page next to question 4)
PQ4_SWITCH26 = ("On Windows you paste the token only when I say that check is next; right after its task (or its second "
                "task, if Git was missing) the app is set to 'API key only' and then the token is removed, both shown "
                "to you on screen, and the next task must use the API key. After that you paste the same token once "
                "more, into the hidden prompt of a search script that shows only file names and a count. If the next "
                "task still uses the subscription, I stop and ask you. Yes: I remove the token again, restart the app "
                "and check the next task again before the other paid Windows checks go on. No: those checks are "
                "reported as not tried. Either way the free Windows checks and the clean-up run. ")
rep(PQ["Q4"], "why", PQ4_SWITCH25, PQ4_SWITCH26, "owner Q4", owner=True)

# ---- V5 page[3]: question 9's list of PC changes names the subscription token (owner and plan)
Q9_TOKEN26 = ("your subscription token, saved in the test profile only for the subscription check and removed right "
              "after it")
Q9_LIST_OLD26 = PQ["Q9"]["list"][:6] + PQ["Q9"]["list"][7:]  # check 27: the list before V5 put the entry at 6
chk_try(lambda: (len(Q9_LIST_OLD26) == 18 and Q9_LIST_OLD26[5] == CC_FILES25 and Q9_LIST_OLD26[6].startswith(
    "the test build installed over yours")), 'fix26 assert: len(Q9_LIST_OLD26) == 18 and Q9_LIST_OLD26[5] == CC_FILES25 and Q9_LIST_OLD26[6].startswit')
chk_try(lambda: (PQ["Q9"]["list"][6] == Q9_TOKEN26 and len(PQ["Q9"]["list"]) == 19), 'fix26 insert: owner Q9.list[6]')  # check 27: check-only
written.append(("owner Q9.list[6]", Q9_TOKEN26, 30))
log("owner Q9.list[6]", "inserted %r (check 26, V5 page[3]); the entries after it move down by one" % Q9_TOKEN26)
Q9_Q_OLD26 = "and you decide); the test MSI installed over your build"
Q9_Q26 = ("and you decide); your subscription token, saved in the test profile in use only for the subscription check "
          "and removed right after it (R6-W17; check 26); the test MSI installed over your build")
rep(Q["Q9"], "question", Q9_Q_OLD26, Q9_Q26, "questions[Q9]")

# ---- V4, V5 page[5]: route A's click 11
CLICK11_26 = ("11. For the subscription check only, not during set-up: when this session says that check is next, paste "
              "your Claude subscription token in Forerunner's Settings -> Accounts and keys yourself (the one 'claude "
              "setup-token' made; never in chat). Right after its task (or its second task, if Git was missing): "
              "Settings -> Basics -> 'Which Claude does the work' -> 'API key only' (press Change if asked), then say "
              "yes when I ask to remove the token from the test profile in use, and look at both on screen. After the "
              "switch-back, right-click C:\\FrTest\\logs\\find-test-token.ps1 -> Run with PowerShell and paste the "
              "same token into its hidden prompt; it prints only file names and a count.")
setl(p["windows"]["options"][0]["owner_clicks"], 10, CLICK11_25, CLICK11_26, "windows.options[A].owner_clicks",
     owner=True)

# ---- V2, V5 page[5]: route C's click 6 adds check-route.cmd and says 'its task (or its second task ...)'
C_LAUNCH_A_OLD26 = ("then remove-test-token.cmd right after its one task and 'API key only' (it removes your subscription "
                    "token from the test profile once you type yes)")
C_LAUNCH_A26 = ("then remove-test-token.cmd right after its task (or its second task, if Git was missing) and 'API key "
                "only' (it removes your subscription token from the test profile in use once you type yes)")
C_LAUNCH_B_OLD26 = "paste the same token into its hidden prompt; at the clean-up, record-end.cmd (the end record)."
C_LAUNCH_B26 = ("paste the same token into its hidden prompt; right after the first paid task after the subscription "
                "check, check-route.cmd (it prints only " + OK26 + " or " + STOP26 + "; on STOP, or if you did not see "
                "'Claude: connected (API key)' and the sentence that only your API key is saved, stop there and tell "
                "Claude); at the clean-up, record-end.cmd (the end record).")
chk_try(lambda: (C_LAUNCH25.count(C_LAUNCH_A_OLD26) == 1 and C_LAUNCH25.count(C_LAUNCH_B_OLD26) == 1), 'fix26 assert: C_LAUNCH25.count(C_LAUNCH_A_OLD26) == 1 and C_LAUNCH25.count(C_LAUNCH_B_OLD26) == 1')
C_LAUNCH26 = C_LAUNCH25.replace(C_LAUNCH_A_OLD26, C_LAUNCH_A26, 1).replace(C_LAUNCH_B_OLD26, C_LAUNCH_B26, 1)
setl(WOPT["C"]["owner_clicks"], 5, C_LAUNCH25, C_LAUNCH26, "windows.options[C].owner_clicks", owner=True)
LAUNCHERS26 = ["make-scan-patterns.cmd", "record-before.cmd", "remove-test-token.cmd", "record-after.cmd",
               "find-test-token.ps1", "check-route.cmd", "record-end.cmd"]
chk_try(lambda: ([l_ for l_ in LAUNCHERS26 if l_ != "check-route.cmd"] == [  # check 25's list (LAUNCHERS25, set further down)
    "make-scan-patterns.cmd", "record-before.cmd", "remove-test-token.cmd", "record-after.cmd", "find-test-token.ps1",
    "record-end.cmd"]), 'fix26 assert: [l_ for l_ in LAUNCHERS26 if l_ != "check-route.cmd"] == [ # check 25\'s list (LAUNCHERS25,')
chk_try(lambda: (all(C_LAUNCH26.count(l_) == 1 for l_ in LAUNCHERS26)), 'fix26 assert: all(C_LAUNCH26.count(l_) == 1 for l_ in LAUNCHERS26)')
at26_ = [C_LAUNCH26.index(l_) for l_ in LAUNCHERS26]
chk_try(lambda: (at26_ == sorted(at26_)), 'fix26 assert: at26_ == sorted(at26_)')

# ---- V5 plan[3]: R6-W02's two prefix scans add /i, and its pattern paragraph says why once
W02_A26 = W02_A25.replace(SCAN25, SCAN26, 1)
rep(I["R6-W02"], "method", W02_A25, W02_A26, "items[R6-W02]")
W02_B26 = W02_B25.replace(SCAN25, SCAN26, 1)
rep(I["R6-W02"], "method", W02_B25, W02_B26, "items[R6-W02]")
W02_WHY_OLD26 = "Every names-only token search in the plan uses /g: with this file (R6-W02, R6-W17)."
W02_WHY26 = ("Every names-only token search in the plan uses /i /g: with this file (R6-W02, R6-W17); /i because "
             "findstr can miss matches when it searches for several case-sensitive literal strings of different "
             "lengths, as these two prefixes are (check 26).")
chk_try(lambda: (W02_PATTERNS25.count(W02_WHY_OLD26) == 1), 'fix26 assert: W02_PATTERNS25.count(W02_WHY_OLD26) == 1')
rep(I["R6-W02"], "method", W02_WHY_OLD26, W02_WHY26, "items[R6-W02]")
W02_PATTERNS26 = W02_PATTERNS25.replace(W02_WHY_OLD26, W02_WHY26, 1)

# ---- V5 page[4]: R7-03's route C cell
IBO_R703 = [x_ for x_ in p["windows"]["items_by_option"] if x_["item"] == "R7-03"]
chk_try(lambda: (len(IBO_R703) == 1), 'fix26 assert: len(IBO_R703) == 1')
setv(IBO_R703[0], "C", "yes", "yes, with the launcher", "windows.items_by_option[R7-03]")

# ---- V5 page[6]: the R7-03 card keeps the plan bar's promises (45 words for this card only)
L703_PASS26 = ("Nothing running; no test keys left; step P profile unchanged unless you allowed; set-up files undone "
               "without rewriting history; scan finds 0 files; evidence kept; your projects and voice folder as "
               "before; you saw the list; only agreed entries are gone, the rest untouched.")
chk_try(lambda: (35 < words(L703_PASS26) <= 45), 'fix26 assert: 35 < words(L703_PASS26) <= 45')
setv(L["R7-03"], "pass", L703_PASS25, L703_PASS26, "owner R7-03", 45, owner=True)
LIM26 = {("R7-03", "how"): 45, ("R7-03", "pass"): 45}  # check 26: the owner word limit raised for this card only


def lim26(x_, k_):
    """check 26: an owner line's word limit (35, or 45 for R7-03's how and pass)."""
    return LIM26.get((x_, k_), 35)


# ---- V6: the app has no way to remove a saved Claude credential: a known limit and a card note
KL_REMOVE26 = ("The app has no way to remove a saved Claude credential (check 26): Settings -> Accounts and keys only "
               "opens the setup assistant (apps/ui/src/pages/SettingsPage.tsx:947-1019), no daemon route deletes one "
               "(nothing in packages/runtime/src calls a vault's delete except fr runner-key remove), and fr runner-key "
               "remove deletes only cloud runner vault keys (packages/runtime/src/secrets/runner-key-cli.ts:97-104). "
               "R6-W17 removes the test token with cmdkey and records the missing removal as a finding for the fix "
               "phase.")
KL_OLD26 = list(t["known_limits"])[:-1]  # check 27: the limits before V6 added the sixth
chk_try(lambda: (len(KL_OLD26) == 5 and KL_OLD26[-1] == KL_DOCKER24), 'fix26 assert: len(KL_OLD26) == 5 and KL_OLD26[-1] == KL_DOCKER24')
setv(t, "known_limits", KL_OLD26, KL_OLD26 + [KL_REMOVE26], "totals")
CARD_NOTE26 = ("The app has no button to remove a saved Claude sign-in, so I remove it for you with a Windows command; "
               "this goes on the list of things to fix. After the removal you paste the same token once more, into the "
               "hidden prompt of a search script that shows only file names and a count. 'The test profile in use' is "
               "the second test profile if one was made earlier, otherwise the first.")
chk_try(lambda: (list(pr) == ["names", "calendar", "plain", "windows", "number", "before_check", "card_note"]), 'fix26 assert: "card_note" not in pr and list(pr) == ["names", "calendar", "plain", "windows", "number", ')
chk_try(lambda: (pr["card_note"] == {"R6-W17": CARD_NOTE26}), 'fix26 set: owner plain-runs.card_note')  # check 27: check-only
written.append(("owner plain-runs.card_note[R6-W17]", CARD_NOTE26, 75))
log("owner plain-runs.card_note", "added {'R6-W17': %r} (check 26, V6 and V4)" % CARD_NOTE26)
CARD_DEF_OLD26 = "def item_line(iid):\n"
CARD_DEF26 = ("# check 26 (V6): a plain note under a check's card (owner/plain-runs.json card_note), each for a known check\n"
              "CARD_NOTE = pr.get(\"card_note\", {})\n"
              "assert all(k in by_id for k in CARD_NOTE), (\"a card note names no check\", CARD_NOTE)\n\n\n"
              "def item_line(iid):\n")
page_rep("V6 card note list", CARD_DEF_OLD26, CARD_DEF26)
CARD_BODY_OLD26 = ("    if pas:\n        body += f'<p><b>Passes when:</b> {E(pas)}</p>'\n")
CARD_BODY26 = ("    if pas:\n        body += f'<p><b>Passes when:</b> {E(pas)}</p>'\n"
               "    if CARD_NOTE.get(iid):  # check 26 (V6)\n"
               "        body += f'<p class=\"cnote\">{E(CARD_NOTE[iid])}</p>'\n")
page_rep("V6 card note line", CARD_BODY_OLD26, CARD_BODY26)
CARD_CSS_OLD26 = ".cap2{font-size:13px;color:var(--mute);margin:6px 0 0}\n"
CARD_CSS26 = (".cap2{font-size:13px;color:var(--mute);margin:6px 0 0}\n"
              ".cnote{margin:8px 0 0;padding:6px 10px;border-left:3px solid var(--amb);background:var(--tint);"
              "font-size:14px}\n")
page_rep("V6 card note style", CARD_CSS_OLD26, CARD_CSS26)
# ---- end of check 26's V1-V6 (check-only on fix26's output) ----
# check 27: fix26's own code on fix26's output: every change holds
GONE26_IN_26 = []
# check 28: fix26's code on fix27's output: the texts check 27 replaced (W1, W4: R6-W17's steps (2), (4), (5) and (8)
# and the check-route.cmd paragraph, and fix26's block check on them; W4: R6-W17's owner pass, route A's click 11, route
# C's click 6, the known limit's delete sentence and the card note)
GONE26_BY_27 = ['items[R6-W17].method', 'items[R6-W17].method', 'items[R6-W17].method', 'items[R6-W17].method',
                'fix26 assert: I["R6-W17"]["method"].count(W17_CC26) == 1 and W17_CC26.count(W17_SWITCH26) == 1 and W17_S',
                'owner R6-W17.pass', 'windows.options[A].owner_clicks[10]', 'windows.options[C].owner_clicks[5]',
                'totals.known_limits', 'fix26 set: owner plain-runs.card_note']
assert sorted(chk_gone) == sorted(GONE26_IN_26 + GONE26_BY_27), chk_gone
# check 27: the replays re-add each owner text still in place with the limit its round used; an owner card line
# whose limit check 26 raised (R7-03's, V5 page[6]) is held to that limit (lim26), as fix26's own V5 set it
def lim_fix27(w_, l_):
    m_ = re.match(r"owner (\S+)\.(how|pass)$", w_)
    return max(l_, lim26(m_.group(1), m_.group(2))) if (l_ and m_ and m_.group(1) in L) else l_


RAISED27 = sorted({w_ for w_, s_, l_ in written if lim_fix27(w_, l_) != l_})
assert RAISED27 == ["owner R7-03.how", "owner R7-03.pass"], RAISED27
written[:] = [(w_, s_, lim_fix27(w_, l_)) for w_, s_, l_ in written]
chk_gone.clear()
# check 28: fix27's W1-W4 below also run in check-only mode on fix27's output (the backup copies); log stays silenced
# @@W_START@@
# =====================================================================================================================
# check 27: W1-W4 (check 28: run in check-only mode on fix27's output; its asserts wrapped in chk_try). No change here
# adds a model call:
# W1 says how switch-back-time.txt holds its time (UTC, the daemon log's own ISO form, written with PowerShell) and
# that step (8) and check-route.cmd compare it as text with each line's first field, in daemon-shell.log and its
# rotated copy daemon-shell.log.1; W2 gives R0-04's owner card the rehearsal's main faults and the count of the rest;
# W3 adds the press-to-app timing to the seven stop cards; W4 changes words (route C's order, the launcher
# nogit-inuse.cmd, the coverage row, R6-W17's owner pass and title, the card note, route A's click 11 and step (2),
# the known limit and two compose.ts citations). Every item's cost and every total stay as check 26 left them.
# =====================================================================================================================
w17_w_ = I["R6-W17"]["method"]
TS_FORM27 = "yyyy-MM-ddTHH:mm:ss.fffZ"
PS_UTC27 = "(Get-Date).ToUniversalTime().ToString('" + TS_FORM27 + "')"  # the lead's form (W1)
PS_CMD27 = 'powershell -NoProfile -Command "' + PS_UTC27 + '"'
TS_EX27 = "2026-12-21T10:01:56.558Z"  # the start of a real 'billing source picked' line (the rehearsal's log, line 40)
LOG1_27 = "daemon-shell.log.1"
NOGIT27 = "nogit-inuse.cmd"
SECOND27 = "(or its second task, if Git was missing)"
chk_try(lambda: (SECOND27 == SECOND_TASK26 and MARK26 == "C:\\FrTest\\logs\\switch-back-time.txt"), 'fix27 assert: SECOND27 == SECOND_TASK26 and MARK26 == "C:\\\\FrTest\\\\logs\\\\switch-back-time.txt"')
chk_try(lambda: (w17_w_ == w17_v_ and w17_w_.count(W17_CC26) == 0), 'fix27 assert: w17_w_ == w17_v_ and w17_w_.count(W17_CC26) == 1')  # check 28: on fix27's output check 26's texts are replaced

# ---- W1 (plan[0], page[7]): step (5) says how the time is written, in UTC, the log's own form
W17_MARK_OLD27 = ("Right after the removal the time is written to " + MARK26 + " (route A: by the session; route C: by "
                  "remove-test-token.cmd); only log lines written after it count in step (8).")
W17_MARK27 = ("Right after the removal the time is written to " + MARK26 + " (route A: by the session; route C: by "
              "remove-test-token.cmd) in UTC, in the ISO form the daemon's log lines start with, by " + PS_CMD27
              + " (for example " + TS_EX27 + "; never the PC's local time, such as %DATE% %TIME% or a plain Get-Date; "
              "check 27): every log line starts with its UTC time in the same form (packages/platform/src/log.ts:133 "
              "'ts: new Date().toISOString()', :163 the line begins with it), so the file's time and each line's first "
              "field are compared as text, and string order is time order; only log lines written after it count in "
              "step (8).")
rep(I["R6-W17"], "method", W17_MARK_OLD27, W17_MARK27, "items[R6-W17]")

# ---- W1: step (8) compares UTC text with UTC text and reads the rotated copy too
W17_S8_OLD27 = ("(the time at the start of the line is later than the one in " + MARK26 + "; older lines in the log do "
                "not count)")
W17_S8_27 = ("(the UTC time at the start of the line, its first field, is later than the UTC time in " + MARK26
             + ", compared as text: both have the same ISO form, so string order is time order; older lines do not "
             "count; check 27)")
rep(I["R6-W17"], "method", W17_S8_OLD27, W17_S8_27, "items[R6-W17]")
W17_LOG1_OLD27 = ("on R6-W16b's yes route (apps/desktop/src-tauri/src/supervisor.rs:26, :43-45; "
                  "apps/desktop/src-tauri/src/dirs.rs:143; check 26), reads")
W17_LOG1_27 = ("on R6-W16b's yes route (apps/desktop/src-tauri/src/supervisor.rs:26, :43-45; "
               "apps/desktop/src-tauri/src/dirs.rs:143; check 26), together with " + LOG1_27 + " in the same folder if "
               "it exists (before a start the app renames a log over 5 MB to " + LOG1_27 + ", and a daemon still "
               "writing keeps writing to the renamed file: supervisor.rs:47-49, :61-82 rotate_log, :127; check 27), "
               "reads")
rep(I["R6-W17"], "method", W17_LOG1_OLD27, W17_LOG1_27, "items[R6-W17]")

# ---- W1: check-route.cmd compares the time as text and reads daemon-shell.log.1 too
W17_CR_OLD27 = ("written after the time in switch-back-time.txt in %FORERUNNER_HOME%\\logs\\daemon-shell.log and prints "
                "only")
W17_CR27 = ("written after the time in switch-back-time.txt, comparing that UTC time as text with the first field of "
            "each line, in %FORERUNNER_HOME%\\logs\\daemon-shell.log and, if it exists, %FORERUNNER_HOME%\\logs\\"
            + LOG1_27 + " (check 27), and prints only")
rep(I["R6-W17"], "method", W17_CR_OLD27, W17_CR27, "items[R6-W17]")

# ---- W4 (plan[2], page[6]): step (4) and the launcher list name nogit-inuse.cmd
W17_S4_OLD27 = "route C: the checklist's launcher for this step does the same; check 26). "
W17_S4_27 = ("route C: the owner double-clicks " + NOGIT27 + " when the checklist says so, which does the same: it "
             "starts the app without Git on the search path and keeps FORERUNNER_HOME of the profile in use; check 26; "
             "check 27). ")
rep(I["R6-W17"], "method", W17_S4_OLD27, W17_S4_27, "items[R6-W17]")
W17_LIST_OLD27 = "record-before.cmd (1), remove-test-token.cmd (5),"
W17_LIST27 = "record-before.cmd (1), " + NOGIT27 + " (4, only if Git was missing; check 27), remove-test-token.cmd (5),"
rep(I["R6-W17"], "method", W17_LIST_OLD27, W17_LIST27, "items[R6-W17]")

# ---- W4 (page[5]): step (2) and the opening paragraph name the setup assistant's buttons
W17_S2_OLD27 = "(2) The owner pastes the subscription token in Settings -> Accounts and keys himself."
W17_S2_27 = ("(2) The owner pastes the subscription token himself, never in chat: in Settings -> Accounts and keys he "
             "presses 'Open the setup assistant' (apps/ui/src/pages/SettingsPage.tsx:1023), chooses 'Claude "
             "subscription' (apps/ui/src/pages/SetupPage.tsx:621) and pastes the token into 'Subscription token' "
             "(SetupPage.tsx:688; check 27).")
rep(I["R6-W17"], "method", W17_S2_OLD27, W17_S2_27, "items[R6-W17]")
W17_OPEN_OLD27 = "the owner pastes the subscription token in Settings -> Accounts and keys himself, never in chat,"
W17_OPEN27 = ("the owner pastes the subscription token himself through Settings -> Accounts and keys and its setup "
              "assistant (step (2); check 27), never in chat,")
rep(I["R6-W17"], "method", W17_OPEN_OLD27, W17_OPEN27, "items[R6-W17]")
W17_M27 = I["R6-W17"]["method"]
W17_PAIRS27 = [(W17_S2_OLD27, W17_S2_27), (W17_S4_OLD27, W17_S4_27), (W17_MARK_OLD27, W17_MARK27),
               (W17_S8_OLD27, W17_S8_27), (W17_LOG1_OLD27, W17_LOG1_27), (W17_CR_OLD27, W17_CR27),
               (W17_LIST_OLD27, W17_LIST27)]


def w17_27(s_):
    """check 27: a check 26 text of R6-W17's Claude Code block as W1 and W4 leave it."""
    for o_, n_ in W17_PAIRS27:
        if o_ in s_:
            chk_try(lambda: (s_.count(o_) == 1), 'fix27 assert: s_.count(o_) == 1')
            s_ = s_.replace(o_, n_, 1)
    return s_


chk_try(lambda: (all(W17_CC26.count(o_) == 1 for o_, n_ in W17_PAIRS27)), 'fix27 assert: all(W17_CC26.count(o_) == 1 for o_, n_ in W17_PAIRS27)')
W17_CC27 = w17_27(W17_CC26)
chk_try(lambda: (W17_M27.count(W17_CC27) == 1 and W17_M27.count(W17_OPEN27) == 1), 'fix27 assert: W17_M27.count(W17_CC27) == 1 and W17_M27.count(W17_OPEN27) == 1')
W17_DEL27, W17_LOG27, W17_STEP4_27 = w17_27(W17_DEL26), w17_27(W17_LOG26), w17_27(W17_STEP4_26)
chk_try(lambda: (W17_CC27.count(W17_DEL27) == 1 and W17_CC27.count(W17_LOG27) == 1 and W17_CC27.count(W17_STEP4_27) == 1), 'fix27 assert: W17_CC27.count(W17_DEL27) == 1 and W17_CC27.count(W17_LOG27) == 1 and W17_CC27.count(W17_S')
chk_try(lambda: (W17_DEL27 != W17_DEL26 and W17_LOG27 != W17_LOG26 and W17_STEP4_27 != W17_STEP4_26), 'fix27 assert: W17_DEL27 != W17_DEL26 and W17_LOG27 != W17_LOG26 and W17_STEP4_27 != W17_STEP4_26')
CHECK_ROUTE27 = w17_27(CHECK_ROUTE26)
chk_try(lambda: (W17_M27.count(CHECK_ROUTE27) == 1 and CHECK_ROUTE27 != CHECK_ROUTE26 and LOG1_27 in CHECK_ROUTE27), 'fix27 assert: W17_M27.count(CHECK_ROUTE27) == 1 and CHECK_ROUTE27 != CHECK_ROUTE26 and LOG1_27 in CHECK_')
chk_try(lambda: (W17_M27.count(W17_LAUNCH26) == 1 and W17_M27.count(W17_LIST27 + " " + W17_LAUNCH26[len("remove-test-token.cmd (5), "):]) == 1), 'fix27 assert: W17_M27.count(W17_LAUNCH26) == 1 and W17_M27.count(W17_LIST27 + " " + W17_LAUNCH26[len("re')

# ---- W4 (page[5]): route A's click 11
CLICK11_A_OLD27 = ("paste your Claude subscription token in Forerunner's Settings -> Accounts and keys yourself (the one "
                   "'claude setup-token' made; never in chat).")
CLICK11_A27 = ("in Forerunner's Settings -> Accounts and keys press 'Open the setup assistant', choose 'Claude "
               "subscription' and paste your Claude subscription token (the one 'claude setup-token' made) into "
               "'Subscription token' yourself, never in chat.")
chk_try(lambda: (p["windows"]["options"][0]["id"] == "A" and p["windows"]["options"][0]["owner_clicks"][10] == CLICK11_26.replace(CLICK11_A_OLD27, CLICK11_A27, 1)), 'fix27 assert: p["windows"]["options"][0]["id"] == "A" and p["windows"]["options"][0]["owner_clicks"][10]')
CLICK11_27 = CLICK11_26.replace(CLICK11_A_OLD27, CLICK11_A27, 1)
chk_try(lambda: (CLICK11_26.count(CLICK11_A_OLD27) == 1 and CLICK11_27 != CLICK11_26), 'fix27 assert: CLICK11_26.count(CLICK11_A_OLD27) == 1 and CLICK11_27 != CLICK11_26')
setl(p["windows"]["options"][0]["owner_clicks"], 10, CLICK11_26, CLICK11_27, "windows.options[A].owner_clicks",
     owner=True)

# ---- W4 (plan[1], plan[2]) and W1: route C's click 6, in the app's order, with nogit-inuse.cmd and the UTC time
C_LAUNCH_A_OLD27 = ("then remove-test-token.cmd right after its task " + SECOND27 + " and 'API key only' (it removes "
                    "your subscription token from the test profile in use once you type yes), then record-after.cmd")
C_LAUNCH_A27 = ("then " + NOGIT27 + " only if Git was missing, when its page says so (it starts the app without Git on "
                "the search path, in the test profile in use), then, right after its task " + SECOND27 + ", first "
                "Settings -> Basics -> 'Which Claude does the work' -> 'API key only' (press Change if asked), then "
                "remove-test-token.cmd (it removes your subscription token from the test profile in use once you type "
                "yes, and writes the time to " + MARK26 + " in UTC, the form the app's log lines start with, for "
                "example " + TS_EX27 + "), then record-after.cmd")
C_LAUNCH_B_OLD27 = "check-route.cmd (it prints only "
C_LAUNCH_B27 = ("check-route.cmd (it reads only log lines whose UTC time is later than that time, in daemon-shell.log "
                "and, if there is one, " + LOG1_27 + ", and prints only ")
chk_try(lambda: (WOPT["C"]["owner_clicks"][5] == C_LAUNCH26.replace(C_LAUNCH_A_OLD27, C_LAUNCH_A27, 1).replace(C_LAUNCH_B_OLD27, C_LAUNCH_B27, 1)), 'fix27 assert: WOPT["C"]["owner_clicks"][5] == C_LAUNCH26')
chk_try(lambda: (C_LAUNCH26.count(C_LAUNCH_A_OLD27) == 1 and C_LAUNCH26.count(C_LAUNCH_B_OLD27) == 1), 'fix27 assert: C_LAUNCH26.count(C_LAUNCH_A_OLD27) == 1 and C_LAUNCH26.count(C_LAUNCH_B_OLD27) == 1')
C_LAUNCH27 = C_LAUNCH26.replace(C_LAUNCH_A_OLD27, C_LAUNCH_A27, 1).replace(C_LAUNCH_B_OLD27, C_LAUNCH_B27, 1)
setl(WOPT["C"]["owner_clicks"], 5, C_LAUNCH26, C_LAUNCH27, "windows.options[C].owner_clicks", owner=True)
LAUNCHERS27 = ["make-scan-patterns.cmd", "record-before.cmd", NOGIT27, "remove-test-token.cmd", "record-after.cmd",
               "find-test-token.ps1", "check-route.cmd", "record-end.cmd"]
chk_try(lambda: ([l_ for l_ in LAUNCHERS27 if l_ != NOGIT27] == LAUNCHERS26), 'fix27 assert: [l_ for l_ in LAUNCHERS27 if l_ != NOGIT27] == LAUNCHERS26')
chk_try(lambda: (all(C_LAUNCH27.count(l_) == 1 for l_ in LAUNCHERS27)), 'fix27 assert: all(C_LAUNCH27.count(l_) == 1 for l_ in LAUNCHERS27)')
at27_ = [C_LAUNCH27.index(l_) for l_ in LAUNCHERS27]
chk_try(lambda: (at27_ == sorted(at27_)), 'fix27 assert: at27_ == sorted(at27_)')
chk_try(lambda: (C_LAUNCH27.index("-> 'API key only' (press Change if asked)") < C_LAUNCH27.index("remove-test-token.cmd")), 'fix27 assert: C_LAUNCH27.index("-> \'API key only\' (press Change if asked)") < C_LAUNCH27.index("remove-t')
W17_LAUNCH27 = ["record-before.cmd", NOGIT27, "remove-test-token.cmd", "record-after.cmd", "find-test-token.ps1",
                "check-route.cmd"]
w17_at27_ = [W17_M27.index(l_ + " (") for l_ in W17_LAUNCH27]
chk_try(lambda: (w17_at27_ == sorted(w17_at27_) and W17_M27[w17_at27_[0]:].count(NOGIT27) == 1), 'fix27 assert: w17_at27_ == sorted(w17_at27_) and W17_M27[w17_at27_[0]:].count(NOGIT27) == 1')

# ---- W2 (page[0]): R0-04's owner card names the main faults and the count of the rest (70 words, this card only)
M004_27 = I["R0-04"]["method"]
F_HEAD27, F_END27 = "Findings for the fix phase, by name: ", ". Afterwards fr-p's checksum"
chk_try(lambda: (M004_27.count(F_HEAD27) == 1 and M004_27.count(F_END27) == 1), 'fix27 assert: M004_27.count(F_HEAD27) == 1 and M004_27.count(F_END27) == 1')


def top_split27(s_, sep_="; "):
    """check 27: split s_ at sep_ outside parentheses (R0-04's list of findings)."""
    out_, depth_, cur_, i_ = [], 0, "", 0
    while i_ < len(s_):
        ch_ = s_[i_]
        depth_ += (ch_ == "(") - (ch_ == ")")
        if depth_ == 0 and s_.startswith(sep_, i_):
            out_.append(cur_)
            cur_, i_ = "", i_ + len(sep_)
            continue
        cur_ += ch_
        i_ += 1
    chk_try(lambda: (depth_ == 0), 'fix27 assert: depth_ == 0')
    return out_ + [cur_]


R004_FINDINGS27 = top_split27(M004_27[M004_27.index(F_HEAD27) + len(F_HEAD27):M004_27.index(F_END27)])
R004_NAMED_HEADS27 = ("stop presses were held in the test browser", "the Start dialog stays open after Start",
                      "chat 'add a task: <title>' adds at once", "the Start dialog fills CHF 3.00 against a CHF 0.50")
R004_NAMED27 = [f_ for f_ in R004_FINDINGS27 if f_.startswith(R004_NAMED_HEADS27)]
chk_try(lambda: (len(R004_FINDINGS27) == 10 and len(R004_NAMED27) == len(R004_NAMED_HEADS27) == 4), 'fix27 assert: len(R004_FINDINGS27) == 10 and len(R004_NAMED27) == len(R004_NAMED_HEADS27) == 4')
chk_try(lambda: (R004_FINDINGS27[-1] == "fr doctor exits 1" and "24.1 s, 17.5 s and 12.3 s" in R004_NAMED27[0]), 'fix27 assert: R004_FINDINGS27[-1] == "fr doctor exits 1" and "24.1 s, 17.5 s and 12.3 s" in R004_NAMED27')
R004_MORE27 = len(R004_FINDINGS27) - len(R004_NAMED27)
NUM_WORD27 = {5: "five", 6: "six", 7: "seven"}[R004_MORE27]
chk_try(lambda: ("so the placeholder went to Anthropic (refused, 0 tokens, 0 cost)" in M004_27), 'fix27 assert: "so the placeholder went to Anthropic (refused, 0 tokens, 0 cost)" in M004_27')
L004_HOW_OLD27 = ("Done: every step the stand-in can do passed. In the first pass a sign-in placeholder was saved and "
                  "Start was refused at no cost; that is recorded as a fault and its files were removed.")
L004_HOW27 = ("Done: every stand-in step was walked. Faults to fix: Stop presses took 12 to 24 seconds to "
              "reach the app; the Start dialog covers the run bar and fills in CHF 3.00 against a 0.50 project budget; "
              "chat adds a task without reading it back; and " + NUM_WORD27 + " more. First pass: a sign-in "
              "placeholder went to Anthropic and was refused, 0 tokens, 0 cost; a fault too, files removed.")
chk_try(lambda: (words(L004_HOW27) == 68), 'fix27 assert: words(L004_HOW27) == 68')  # 'passed' -> 'was walked', as the lead's example says
setv(L["R0-04"], "how", L004_HOW_OLD27, L004_HOW27, "owner R0-04", 70, owner=True)

# ---- W3 (page[1]): the press-to-app time on the seven stop cards (each limit may rise by up to 25 words)
STOP27 = list(STOP_ITEMS23)
SIX_STOP27 = ["R2-05", "R5b-04", "R5c-07", "R5c-18", "R5c-22", "R6-W16b"]
chk_try(lambda: (STOP27 == ["R1-17"] + SIX_STOP27), 'fix27 assert: STOP27 == ["R1-17"] + SIX_STOP27')
R117_SENT27 = ("The time from your press to the app getting it is timed too; over 5 seconds is a fault (the free "
               "rehearsal saw 12 to 24 seconds).")
SHORT27 = "Press-to-app time over 5 seconds is a fault."
L117_PASS_OLD27 = ("'Stop now' ends within 3 seconds once the app has the request, nothing more spent; the next Start "
                   "reviews without rerunning. 'Stop after this task': counts match Tasks. 'Stop all' blocks Start; "
                   "Continue resumes.")
L117_FIRST27 = ("'Stop now' ends within 3 seconds once the app has the request, nothing more spent; next Start reviews "
                "without rerunning.")  # 'the next Start' -> 'next Start': 34 + 27 words would be 61, one over 60
L117_PASS27 = (L117_FIRST27 + " " + R117_SENT27 + " 'Stop after this task': counts match Tasks. 'Stop all' blocks "
               "Start; Continue resumes.")
chk_try(lambda: (words(L117_PASS_OLD27) == 34 and words(R117_SENT27) == 27 and words(L117_PASS27) == 60), 'fix27 assert: words(L117_PASS_OLD27) == 34 and words(R117_SENT27) == 27 and words(L117_PASS27) == 60')
setv(L["R1-17"], "pass", L117_PASS_OLD27, L117_PASS27, "owner R1-17", 60, owner=True)
assert all(L[x_]["pass"].endswith(" " + SHORT27) for x_ in SIX_STOP27)  # check 28: fix27's output holds W3's form
PASS_OLD27 = {x_: L[x_]["pass"][:-len(" " + SHORT27)] for x_ in SIX_STOP27}  # check 28: the passes before W3
for x_ in SIX_STOP27:
    chk_try(lambda: (words(PASS_OLD27[x_]) <= 35 and PASS_OLD27[x_].endswith(".") and SHORT27 not in PASS_OLD27[x_]), 'fix27 assert: words(PASS_OLD27[x_]) <= 35 and PASS_OLD27[x_].endswith(".") and SHORT27 not in PASS_OLD27')
    setv(L[x_], "pass", PASS_OLD27[x_], PASS_OLD27[x_] + " " + SHORT27, "owner " + x_, 60, owner=True)
chk_try(lambda: (PASS_OLD27["R6-W16b"] == L16B_PASS24), 'fix27 assert: PASS_OLD27["R6-W16b"] == L16B_PASS24')
L16B_PASS27 = L16B_PASS24 + " " + SHORT27  # check 27: R6-W16b's pass (W3)

# ---- W4 (plan[4], page[2], page[3]): R6-W17's owner pass (50 words) and title (the lead's, 18 words), this card only
L17_PASS27 = ("The task runs, or the app says what is missing. 'API key only' is chosen while both are saved; then the "
              "token is removed, and Settings says only your API key is saved ('Claude: connected (API key)'); the next "
              "task uses the key; no file holds the token.")
chk_try(lambda: (words(L17_PASS27) == 48), 'fix27 assert: words(L17_PASS27) == 48')
setv(L["R6-W17"], "pass", L17_PASS26, L17_PASS27, "owner R6-W17", 50, owner=True)
T17_OLD27 = "Settings switched to the Claude subscription, then one task runs"
T17_27 = "Settings switched to the Claude subscription, then a small task runs (a second one if Git is missing)"
chk_try(lambda: (words(T17_27) == 18), 'fix27 assert: words(T17_27) == 18')
setv(L["R6-W17"], "title", T17_OLD27, T17_27, "owner R6-W17", 18, owner=True)

# ---- W4 (page[4]): the card note names the second Windows test profile
CARD_NOTE27 = CARD_NOTE26.replace("is the second test profile if", "is the second Windows test profile if", 1)
chk_try(lambda: (CARD_NOTE27 != CARD_NOTE26 and pr["card_note"] == {"R6-W17": CARD_NOTE27}), 'fix27 assert: CARD_NOTE27 != CARD_NOTE26 and pr["card_note"] == {"R6-W17": CARD_NOTE26}')
setv(pr["card_note"], "R6-W17", CARD_NOTE26, CARD_NOTE27, "owner plain-runs.card_note", 75, owner=True)

# ---- W4 (plan[3]): the coverage row says two tasks on the PC if Git was missing (30 words)
SUB_ROW27 = row("Pay through your Claude subscription")
SUB_HOW_OLD27 = ("On Linux, the subscription test profile, with only your subscription token, runs one chat answer and one "
                 "task; on your PC one task too, cut first if money runs short.")
SUB_HOW27 = ("On Linux, the subscription test profile runs one chat answer and one task; on your PC one task (two if "
             "Git was missing), cut first if money runs short.")
chk_try(lambda: (SUB_ROW27 is SUB_ROW and words(SUB_HOW27) <= 30 and SUB_ROW27["status"] == "tested (draft method)"), 'fix27 assert: SUB_ROW27 is SUB_ROW and words(SUB_HOW27) <= 30 and SUB_ROW27["status"] == "tested (draft ')
setv(SUB_ROW27, "how", SUB_HOW_OLD27, SUB_HOW27, "owner coverage.rows[subscription]", 30, owner=True)

# ---- W4 (plan[5]): the known limit's delete sentence, and compose.ts:2022 where the vault is opened
KL_DEL_OLD27 = "(nothing in packages/runtime/src calls a vault's delete except fr runner-key remove)"
KL_DEL27 = ("(nothing deletes a saved Claude credential: packages/runtime/src/secrets/resolver.ts:92-94 only forwards a "
            "delete, and no caller uses it for one; check 27)")
KL_REMOVE27 = KL_REMOVE26.replace(KL_DEL_OLD27, KL_DEL27, 1)
chk_try(lambda: (KL_REMOVE26.count(KL_DEL_OLD27) == 1 and t["known_limits"][-1] == KL_REMOVE27 and len(t["known_limits"]) == 6), 'fix27 assert: KL_REMOVE26.count(KL_DEL_OLD27) == 1 and t["known_limits"][-1] == KL_REMOVE26 and len(t["k')
setl(t["known_limits"], 5, KL_REMOVE26, KL_REMOVE27, "totals.known_limits")
rep(I["R6-W01"], "method", "keyringServiceName; compose.ts:2020)", "keyringServiceName; compose.ts:2022; check 27)",
    "items[R6-W01]")
rep(I["R0-13"], "why_at_risk", "(compose.ts:2020; keyring.ts keyringServiceName)",
    "(compose.ts:2022; keyring.ts keyringServiceName; check 27)", "items[R0-13]")
setl(I["R0-13"]["sources"], 0, "packages/runtime/src/daemon/compose.ts:2020", "packages/runtime/src/daemon/compose.ts:2022",
     "items[R0-13].sources")

# ---- the owner word limits this round raises, each for its card only (W2, W3, W4)
LIM27 = dict(LIM26)
LIM27.update({("R0-04", "how"): 70, ("R1-17", "pass"): 60, ("R6-W17", "pass"): 50, ("R6-W17", "title"): 18})
LIM27.update({(x_, "pass"): 60 for x_ in SIX_STOP27})


def lim27(x_, k_):
    """check 27: an owner line's word limit (35 for how and pass, 12 for a title, or the raised one in LIM27)."""
    return LIM27.get((x_, k_), 12 if k_ == "title" else 35)


for x_ in L:
    for k_ in ("title", "how", "pass"):
        chk_try(lambda: (words(L[x_][k_]) <= lim27(x_, k_)), 'fix27 assert: words(L[x_][k_]) <= lim27(x_, k_)')
chk_try(lambda: (sorted(x_ for x_ in L if any(words(L[x_][k_]) > (12 if k_ == "title" else 35)
                                    for k_ in ("title", "how", "pass"))) == [
    "R0-04", "R1-17", "R2-05", "R5b-04", "R5c-07", "R5c-22", "R6-W16b", "R6-W17", "R7-03"]), 'fix27 assert: sorted(x_ for x_ in L if any(words(L[x_][k_]) > (12 if k_ == "title" else 35) for k_ in ("')  # R5c-18's pass has 30 words
# ---- end of check 27's W1-W4 (check-only on fix27's output) ----
# check 28: fix27's own code on fix27's output: every change holds
GONE27_IN_27 = []
assert chk_gone == GONE27_IN_27, chk_gone
chk_gone.clear()
log = log_real
rep, setv, setl, repl, page_rep = REAL_HELPERS
# @@X_START@@
# ---- end of check 28's X1-X6 ----
# =====================================================================================================================
# recompute runs and totals (make_v4 formulas) and the texts that quote them. Check 25 changes no cost and adds no
# model call: U1's switch-back (a Settings choice, cmdkey, a restart, screen read-backs, one daemon log line), U2's end
# record (Get-ChildItem, Get-FileHash) and U3's pattern file and owner-run search (findstr, Select-String) call no
# model; R6-W17's one small task was priced before; U4 and U5 change words. Check 26 likewise: V1-V6 change words, add
# a launcher that reads one log line (check-route.cmd), a time mark and the owner's second paste into the search he
# already runs; no model call, no cost. Check 27 likewise: W1-W4 change words and name a launcher (nogit-inuse.cmd) for
# the second run R6-W17 already had; no model call, no cost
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
assert changed_runs == {}, changed_runs  # check 25: no run's money changes (check 24 set R6 to 7.15); check 26, 27: none
assert (RUNS["R6"]["usd"], RUNS["R6"]["optional_usd"], RUNS["R6"]["stop_at_usd"]) == (7.15, 0.5, 10.0)  # check 24
assert RUNS["R6"]["usd"] + RUNS["R6"]["optional_usd"] <= 8.0 and RUNS["R6"]["usd_range"] == "4.8-8"  # check 24: under its range top and its USD 10 stop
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
EXPECT22 = {"planned": 44.06, "conditional": 1.55, "optional": 3.35, "optional_conditional": 0.0, "retry": 5.0,
            "ppr": 65.61, "margin": 7.39, "outer": 29.19}
EXPECT24 = {"planned": 44.65, "conditional": 1.2, "optional": 3.35, "optional_conditional": 0.0, "retry": 5.0,
            "ppr": 65.85, "margin": 7.15, "outer": 28.95}  # check 24: 44.06 + 0.35 (T4) + 2 x 0.12 (T5)
assert round(EXPECT22["planned"] + 0.35 + 2 * 0.12, 2) == EXPECT24["planned"]  # check 24's step, kept
assert round(EXPECT22["conditional"] - 0.35, 2) == EXPECT24["conditional"]
assert EXPECT_BEFORE == EXPECT24  # check 25: the round starts from check 24's figures; check 26, 27: they still hold
assert got == EXPECT24, ("the recomputed totals differ from the expected figures: stop and report", got)  # unchanged
assert ppr <= 73.0
t.update(planned_usd=planned, conditional_usd=conditional_usd, optional_usd=optional_usd,
         optional_conditional_usd=optional_conditional, retry_allowance_usd=retry, planned_plus_reserve_usd=ppr,
         margin_usd=margin, margin_to_outer_bound_usd=margin_outer)
hours_runs = round(sum(float(r_["hours"]) for r_ in p["runs"]), 2)
assert hours_runs == HOURS_RUNS_NEW == t["hours_runs"] and round(hours_runs + t["hours_fixes"], 2) == HOURS_NEW == t["hours"]
assert t["hours_note"] == HOURS_NOTE0  # check 22: the hours do not change
assert t["hours_note"].count(DONE_PHRASE21) == 1
assert DONE_PHRASE20 not in t["hours_note"] and DONE_PHRASE not in t["hours_note"]
cond_needed = [i for i in noi if i["conditional"] and not YES.match(i["conditional"])]
cond_yes = [i for i in noi if YES.match(i["conditional"] or "")]
needed_usd = round(sum(i["cost_usd"] for i in cond_needed), 2)
yes_usd = round(sum(i["cost_usd"] for i in cond_yes), 2)
assert (needed_usd, yes_usd) == (0.65, 0.55), (needed_usd, yes_usd)  # check 24, T4: R3b-08 left the needed group
assert [i["id"] for i in cond_needed] == ["R5b-05", "R5c-12"], [i["id"] for i in cond_needed]
assert [i["id"] for i in cond_yes] == ["R5c-15", "R6-W05", "R6-W14", "R6-W21"], [i["id"] for i in cond_yes]
pos = {i["id"]: k for k, i in enumerate(p["items"])}
order = [r_["id"] for r_ in p["runs"]]
nc = sorted((i["id"] for i in p["items"] if i["never_cut"]), key=lambda x: (order.index(I[x]["run"]), pos[x]))
assert t["never_cut_ids"] == nc == KEEP["never_cut_ids"] and t["never_cut_count"] == len(nc) == 47
assert t["never_cut_usd"] == round(sum(I[x]["cost_usd"] for x in nc), 2) == 24.55  # unchanged this round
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
assert regen == [], regen  # checks 25 to 27: no group, figure or hour changes (check 24 regenerated totals_note)
assert "(R5b-05, R5c-12, about USD 0.65)" in t["totals_note"] and "conditional ones (R5b-05) included" in t["totals_note"]
# overview.money quotes planned, the bar end and both margins: regenerated from the totals
MONEY_TMPL = ("Planned about USD %.2f, plus USD %.2f for checks that run only if an earlier run did not already show the "
              "result or only with your yes (counted as if you say yes), USD %.2f retry allowances and USD %d kept back "
              "for repeat tries of must-run checks and re-checks after fixes = about USD %.2f, which leaves USD %.2f "
              "under USD 73 and USD %.2f under USD 94.80.")
money_old = MONEY_TMPL % (EXPECT_BEFORE["planned"], EXPECT_BEFORE["conditional"], EXPECT_BEFORE["retry"], int(reserve),
                          EXPECT_BEFORE["ppr"], EXPECT_BEFORE["margin"], EXPECT_BEFORE["outer"])
money_new = MONEY_TMPL % (planned, conditional_usd, retry, int(reserve), ppr, margin, margin_outer)
assert money_old == money_new and p["overview"]["money"].endswith(money_new)  # checks 25 to 27: unchanged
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
assert feat_changes == [], feat_changes  # check 24: no feature's derived fields change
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
log("owner coverage.counts, coverage.by_area", "recomputed by the status rule: unchanged (check 27: the subscription "
    "row's how and the owner lines W2-W4 change no row's status)")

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
assert round(sum(I[x]["cost_usd"] for x in REV_COND_IDS), 2) == t["conditional_usd"] == 1.2  # check 24
assert "R3b-08" not in REV_COND_IDS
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
    log(tag_ + " totals", "refreshed from plan.v4.json (check 27: the same figures as before); before: "
        + before_[:120] + "...")
    setv(obj_, "calendar", obj_["calendar"], t["calendar"], tag_)
assert rev == rev_raw and json.dumps(rev).isascii()
assert rev["totals"]["planned_usd"] == 44.65 and rev["totals"]["never_cut_usd"] == 24.55 and rev["totals"]["hours"] == 59.25 and rev["totals"]["items_count"] == 134
assert {k: rev["totals"][k] for k in ("v3_to_v4", "verification_v4_applied")} == json.loads(KEEP["revise totals history"])
assert not re.search(r"\b(2[1-9]|3[01]) Dec\b", json.dumps(rev["calendar"])), "the revise calendar is dated"
for gone_ in ("being joined", "once merge/s4-live8 is pushed"):
    assert gone_ not in rev["calendar"], gone_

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
# check 20: v4_fix18 and v4_fix19 stay as checks 18 and 19 wrote them; v4_fix20 below
V_B = load(os.path.join(B, "plan.v4.json"))["verification"]
V18_B = V_B["v4_fix18"]
ID_RE20 = re.compile(r"\bR\d[a-c]?-W?\d+[a-z]?\b")
# check 18's lists still hold this round, except the fix status (check 19's N7)
assert {k: v for k, v in LISTS18.items() if k != "fix status"} == {k: v for k, v in V18_B["lists"].items()
                                                                  if k != "fix status"}
assert V18_B["lists"]["fix status"] == FIX_STATUS != FIX_STATUS19
assert V18_NOTE_NEW in V18_B["not_done_here"] and V18_NOTE_OLD not in V18_B["not_done_here"]
assert p["verification"]["v4_fix18"] == V18_B
assert p["verification"]["v4_fix18"]["m1_code"] == M1_CODE and p["verification"]["v4_fix18"]["m2_code"] == M2_CODE \
    and p["verification"]["v4_fix18"]["m8_code"] == M8_CODE
# ---------- check 19: the verification record ----------
N1_CODE = [
    "packages/billing/src/caps.ts:239-242 (wt-s4-join): stopAt = roundHalfUp(cap), finishAt = roundHalfUp(0.8 x cap); "
    "'finish_current' when projected >= finishAt, so a spend of exactly 80% is past the line (FINISH_CURRENT_AT 0.8, "
    ":72).",
    "packages/runtime/src/daemon/compose.ts:2591-2629 (outerLineOf, :2601): read with nothing cached and no estimate "
    "(:2592-2593); a limit at or past its cap is not a line (:2594-2597, :2620), hence the reset to spending / 0.9.",
    "packages/runtime/src/session/runner.ts:3532-3551: the outer line is checked before every queued task, the first "
    "included; past it the task is skipped and session.budget_line written once; :3505-3521: an empty queue writes "
    "nothing.",
    "packages/runtime/src/session/budget-card.ts:572-594 (limitChanged: only limitNow > the card's cap_usd_micro, or a "
    "new month), :640-662 (the wake loop: changed and roomFor), called by packages/runtime/src/daemon/start-gate.ts:374; "
    "roomFor compose.ts:5581-5586 (caps.forget :5582, then check with estimate 1 must be 'allow'): a lowering never "
    "wakes, and a raise to spending / 0.9 leaves no room below 80%, so the paused task stays paused.",
    "packages/commands/src/commands/budget.ts:277-284: a project budget is high risk only above the ceiling (else one "
    "Yes); :285-293: setting the same value is refused (never needed: the reset is made only when the spending is not at "
    "80-99%); packages/commands/src/intent.ts:1088-1124 (matchScopedBudget) understands 'set the project budget to "
    "<amount> CHF' with no model call (packages/runtime/src/conversation/agent.ts:1625-1638).",
    "The rule ceil(S / 0.9) to the centime gives 0.8 x B <= S < B for every S from CHF 0.04 to CHF 50.00 in whole "
    "centimes, and for none of CHF 0.01-0.03 (checked by enumeration); Costs never shows more than the true spend, so "
    "the true spend T >= S >= 0.8 x B and T < S + 0.01 <= B.",
]
N2_CODE = [
    "packages/commands/src/commands/budget.ts:277-284: the month's cap is high risk when raised, medium when lowered; "
    "apps/ui/src/components/ChangeCardDialog.tsx:123: a high-risk change asks 'Confirm on this device'; "
    "apps/ui/src/pages/SettingsFields.tsx:62 ('Monthly spending cap').",
    "packages/runtime/src/session/budget-card.ts:572-594, :640-662 with compose.ts:5581-5586: a lowering of the cap does "
    "not change the card's limit; a raise to spend / 0.9 changes it but leaves no room below 80%; the raise to CHF 12 "
    "changes it (12 > the card's CHF 0.30) and leaves room (the spend is below CHF 9.60), so the research task wakes.",
    "compose.ts:2592-2593: the line is read with nothing cached, so the Start after the reset needs no 65 s wait (the "
    "calls' 60 s cache is compose.ts:1899).",
    "packages/runtime/src/session/stop-words.ts:123-133, :148-154, :170-172, :180-197, :200-202; "
    "packages/runtime/src/daemon/task-words.ts:1190-1192: the month's words name 'this month's cap of CHF <x>', with "
    "the cap then in force.",
]
N3_CODE = [
    "packages/runtime/src/session/runner.ts:3532-3551 (wt-s4-join): a session started past the month's 80% line skips "
    "its first task and runs none, so route (ii) (Variant A on fr-4 with the cap lowered to spend plus CHF 0.30) applies "
    "only if R0-04's rehearsal on the installed build shows otherwise. Totals unchanged.",
]
N4_CODE = [
    "tests/live/src/critic-skills.ts (wt-s4-live8join, branch merge/s4-live8): GATE_CASES :60 (S1-clean, S1-seeded, "
    "S2, S3), S4_VAR FORERUNNER_LIVE8_S4 :63, GATE_CEILING_USD 1.8 :599, S4_CEILING_USD 0.45 :601; "
    "docs/maintainers/testing.md:2373-2374 (each review USD 0.25 at most; the gate reviews expected about USD 1.23 for "
    "twelve, capped at USD 1.80; S4 at USD 0.45; a run with S4 needs a cap of at least USD 2.25), :2523-2552 (the step 4 "
    "commands: live-8 with FORERUNNER_LIVE_RUN_CAP_USD=2, S4 with FORERUNNER_LIVE8_S4=1, live-9 with "
    "FORERUNNER_LIVE_RUN_CAP_USD=5).",
    "R3a-02 = 9 x USD 0.1025 = 0.92 (range 0.6-1.4: 9 x USD 0.15 = 1.35 at the gate's ceiling); R3a-03 = S3's 3 "
    "(0.31) + S4's 3 (0.31) = 0.62 (range 0.4-0.9).",
    "tests/live/src/coder-evals.ts:743-759 (coderEvalPlan): per task 12 calls of (ceil(chars / 4) of the coder's "
    "specialist.md body + of JSON.stringify(brief)) + 6000 tokens in and 700 out; tests/live/src/estimate.ts:41 prices "
    "input at max(input, cache write) = USD 2.50 and output at USD 10 per million (packages/billing/src/pricing.ts:104, "
    "claude-sonnet-5-5: price(2, 10, ...)); coder-001..010 (none tagged helper, each with a budget of USD 0.50) give USD "
    "3.0497; testing.md:2415: 'expected about USD 3, ceiling USD 5.00', so the per-run cap must be at least USD 5.",
    "testing.md:2392-2422: two parts of five (coder-001..005, coder-006..010), each writes coder-evals-part<n>.json and "
    "checks its USD 2.50 before it starts; the third test combines them (combineCoderParts) into coder-evals-run1.json; "
    ":2388-2391, :2547-2550: without a ready container sandbox the file refuses before any call.",
    "packages/runtime/src/sandbox/container.ts:38-39 (DEFAULT_RUNNER_IMAGE 'forerunner-runner:local'), :99-116 (the "
    "image: config, then FORERUNNER_RUNNER_IMAGE, then the build, then local); testing.md:4505, :4539 (merge/s4-live8): "
    "docker build -t forerunner-runner:local -f services/cloud-runner/Dockerfile .",
]
N9_CODE = [
    "apps/ui/src/pages/SettingsFields.tsx:74 ('Budget per session'), :478-494 (budget.set with scope session); "
    "apps/ui/src/pages/SettingsPage.tsx:626 ('Preview and apply'): no model call.",
    "packages/commands/src/intent.ts:1088-1124 (matchScopedBudget): the pattern needs '(set|raise|...) (the) "
    "(session|project) (budget|cap|limit) ... to <amount>', so 'set the budget per session to CHF 0.20' matches no "
    "fixed pattern and would go to the model.",
]
N11_CODE = [
    "Re-read in wt-s4-join (HEAD 037648c9) for check 19; the quotes are unchanged: "
    "packages/runtime/src/session/stop-words.ts:123-133 (lineLimitWords: \"this month's cap of CHF <x>\" / \"the "
    "project's budget of CHF <x>\"), :148-154 (lineWayOut: 'raise it in Settings, or wait for next month' / 'raise it "
    "in Settings'), :170-172 (lineSentence: 'No new task started past 80% of ...: ...'), :180-197 (outerLineLogText: "
    "'\"<task>\" did not start: no new task starts past 80% of ...; ...'), :200-202 (lineStatusText: 'Stopped at 80% of "
    "...'); packages/runtime/src/daemon/task-words.ts:1190-1192 ('Waits: ${lineLimitWords} is past 80%').",
    "The phone's warnings are in services/state-api/src/push/fanout.ts:433, :437, :441 (no amount); v4_fix18.m8_code "
    "names packages/runtime/src/daemon/fanout.ts, which does not exist: the path is corrected here (the record itself "
    "is kept as written).",
]
LISTS19 = {"fallback_if_asked.runs_anyway": [e["item"] for e in FB["runs_anyway"]],
           "fallback_if_asked.not_tried": [e["item"] for e in FB["not_tried"]],
           "if_no.waits": len(NO["waits"]), "if_no.runs_anyway": len(NO["runs_anyway"]),
           "never_cut_held_on_no": NO_HELD_NC, "coverage row 80%": ROW80["items"], "fix status": FIX_STATUS19,
           "r3a": {x: [I[x]["cost_usd"], I[x]["cost_range"]] for x in RUNS["R3a"]["item_ids"]},
           "run R3a": [RUNS["R3a"]["usd"], RUNS["R3a"]["stop_at_usd"], RUNS["R3a"]["usd_range"]]}
assert p["verification"]["v4_fix19"] == V_B["v4_fix19"]  # check 20: fix19's record stays as fix19 wrote it
assert (V_B["v4_fix19"]["n1_code"], V_B["v4_fix19"]["n2_code"], V_B["v4_fix19"]["n3_code"], V_B["v4_fix19"]["n4_code"],
        V_B["v4_fix19"]["n9_code"], V_B["v4_fix19"]["n11_code"]) == (N1_CODE, N2_CODE, N3_CODE, N4_CODE, N9_CODE,
                                                                     N11_CODE)
assert LISTS19 == V_B["v4_fix19"]["lists"], "check 19's lists no longer hold"
assert list(p["verification"])[-10:-8] == ["v4_fix18", "v4_fix19"]  # check 23-28: v4_fix20 to v4_fix27 follow
# ---------- check 20: the verification record ----------
O1_CODE = [
    "packages/billing/src/caps.ts:239-242 (wt-s4-join, HEAD 037648c9): finishAt = roundHalfUp(0.8 x cap), "
    "'finish_current' when projected >= finishAt, so 80% exactly is past the line (FINISH_CURRENT_AT 0.8, :72).",
    "apps/ui/src/pages/SettingsPage.tsx:202-206 (MONTHLY_CAP_ZERO: the field asks only for more than CHF 0.00), "
    "packages/commands/src/commands/budget.ts:163-166 (ZERO_REFUSED), :226-230: no floor beyond more than CHF 0.00, so "
    "R2-04's minimum (spend CHF 0.04, cap CHF 0.05) holds on the month's cap too.",
    "packages/commands/src/commands/budget.ts:277-284: a raise of the month's cap is high risk, a lowering medium (one "
    "Yes); :285-293: the same value is refused; apps/ui/src/components/ChangeCardDialog.tsx:123: a high-risk change "
    "asks 'Confirm on this device'.",
    "packages/runtime/src/session/budget-card.ts:572-594 (limitChanged: only limitNow > the card's cap_usd_micro, or a "
    "new month); :628-697 (wakeBudgetWaitsDetailed): only open cards (:636-645) of needs_human tasks (:651); "
    ":652-659 'if (!changed) continue'; :660-662 a wake that finds no room continues and leaves the card unchanged.",
    "packages/runtime/src/daemon/compose.ts:5564-5590 (wakeLimitWaits): limitNow from monthlyCapAt (:5571-5579), roomFor "
    "(:5581-5586: caps.forget, then a check with estimate 1 must be 'allow'); packages/runtime/src/daemon/start-gate.ts:374 "
    "runs it before every Start.",
    "So a lowering never wakes the paused task (its limit is not above the card's); a raise to S / 0.9 changes the limit "
    "but leaves no room below 80% (S >= 0.8 x the new cap), so it stays paused and its card keeps the cap it paused at; "
    "the raise to CHF 12 is above that cap (under CHF 1 on the fresh profile) and leaves room while S < CHF 9.60, so the "
    "task wakes. None of this is a model call: the plan's money is unchanged.",
]
O2_CODE = [
    "packages/runtime/src/session/runner.ts:3532-3551: outerLineNow() before every queued task, the first included; past "
    "a line the task is skipped and session.budget_line written once; runner.ts:2951-2964 reads it from deps.outerLine; "
    "packages/runtime/src/daemon/compose.ts:4197 'outerLine: outerLineOf'.",
    "compose.ts:2601-2629 (outerLineOf): one checker.check for the month's cap and the project's budget together "
    "(:2610-2617); null if either is at or past its stop (:2620); then the month's finish_current line first "
    "(:2623-2624), the project's next (:2625-2626); nothing cached (:2591-2600).",
    "Same check, so route (ii) is kept and its trigger is R2-04's second Start past the project's 80% line: if that "
    "Start still runs a task, the month's line can fail the same way. Choice: keep route (ii) with that trigger "
    "(items[R2-05].method, runs[R2].setup, runs[R2].stops[2], totals.fallback_if_asked.trigger[0], gen_page.py's route "
    "sentence).",
]
O3_CODE = [
    "apps/ui/src/lib/task-actions.ts:72 (cancel: 'Cancel', 'Drops it.'), :113-114 (a task paused at a budget with a "
    "Settings way out offers open_settings, edit, cancel), :124-131 (a ready task offers cancel); "
    "apps/ui/src/pages/project/TasksTab.tsx:805 (the confirm button 'Cancel task').",
    "packages/runtime/src/daemon/server.ts:1942-1982 (POST /tasks/:id/action), :1953-1954 (cancel -> task.transition to "
    "'cancelled'); packages/runtime/src/daemon/task-words.ts:75 (cancel from draft, ready, claimed, in_progress, "
    "in_review, needs_human, failed), :76 (reopen only from cancelled); packages/commands/src/commands/task.ts:807-808 "
    "(withdrawCards when to === 'cancelled').",
    "packages/runtime/src/session/budget-card.ts:636-645, :651: the wake rule reads only open cards of needs_human tasks, "
    "so a cancelled task is never woken by the budget set to 0 or raised; the session Start then has only the new "
    "translation task, which pauses at the CHF 0.20 session budget ('The session's budget is used.', "
    "packages/runtime/src/session/result.ts:509-511). No model call: the plan's money is unchanged.",
]
O5D_CODE = [
    "Re-read in wt-s4-join (HEAD 037648c9) for check 20; every quote in R2-04, R2-05, R2-06, R6-W16b, R0-16 and the "
    "coverage row matches: packages/runtime/src/session/stop-words.ts:123-133 (\"this month's cap of CHF <x>\" / \"the "
    "project's budget of CHF <x>\"), :148-154 ('raise it in Settings, or wait for next month' / 'raise it in Settings'), "
    ":170-172 ('No new task started past 80% of ...: ...'), :180-197 ('\"<task>\" did not start: no new task starts past "
    "80% of ...'), :200-202 ('Stopped at 80% of ...'); packages/runtime/src/daemon/task-words.ts:1190-1192 ('Waits: "
    "${lineLimitWords} is past 80%').",
    "runner.ts:3532-3551 (the session log line), :6222-6234 (the result's line); "
    "packages/runtime/src/session/result.ts:488 (lineSentence in stopWords), :493-497 (the project and month stop "
    "words), :509-511 ('The session's budget is used.'); services/state-api/src/push/fanout.ts:433, :437, :441 (the "
    "phone's warnings, no amount); producers.ts:363.",
]
LISTS20 = {"fallback_if_asked.runs_anyway": [e["item"] for e in FB["runs_anyway"]],
           "fallback_if_asked.not_tried": [e["item"] for e in FB["not_tried"]],
           "fallback_if_asked.trigger ids": [ID_RE20.findall(tr_) for tr_ in FB["trigger"]],
           "if_no.waits": len(NO["waits"]), "if_no.runs_anyway": len(NO["runs_anyway"]),
           "never_cut_held_on_no": NO_HELD_NC, "coverage row 80%": ROW80["items"], "fix status": FIX_STATUS20,
           "r6_order": RUNS["R6"]["item_ids"], "build": [p["commit"], p["desktop_run"], p["ci_run"]],
           "work branch": [WORK20, WORK20_CI]}
assert LISTS20["fallback_if_asked.trigger ids"] == [["R2-05", "R2-04"], ["R0-08"]], LISTS20["fallback_if_asked.trigger ids"]
# check 21: fix20's record stays as fix20 wrote it; its code lines and lists still hold
V20_B = V_B["v4_fix20"]
assert (V20_B["o1_code"], V20_B["o2_code"], V20_B["o3_code"], V20_B["o5d_code"]) == (O1_CODE, O2_CODE, O3_CODE, O5D_CODE)
assert LISTS20 == V20_B["lists"], "check 20's lists no longer hold"
assert p["verification"]["v4_fix20"] == V20_B
assert list(p["verification"])[-10:-7] == ["v4_fix18", "v4_fix19", "v4_fix20"]  # check 27, 28: v4_fix21 to v4_fix27 follow
# every check of the replayed rounds that no longer holds is a change check 20 made (its applied list names it)
W20 = [a_["where"] for a_ in V20_B["applied"]]
ASSERT_TAG_WHERE = {
    'fix20 start: NO_80 in I["R2-05"]["bar"]': "items[R2-05].bar",
    "fix18 assert: '(R2-04 judges those words)' in I[x_]['bar']": "items[R2-05].bar",
    "fix18 assert: 'Windows: no new task starts' in ROW80['how']": "owner coverage.rows[80%].how",
    'fix19 assert: {f_["id"]: f_["status"] for f_ in p["pre_step4_fixes"]} == FIX_STATUS19':
        "pre_step4_fixes[R0-10].status",
    'fix19 assert: s_ in PF[x_]["why"]': "owner plain-fixes[R0-10].why",
    "gen_page.py (N3 route)": "gen_page.py (O2 route)",
}
assert "items[R2-06].bar" in W20  # the second '(R2-04 judges those words)' check is R2-06's bar
for tag_ in GONE_START21 + GONE18_BY_20 + GONE19_BY_20 + GONE20_IN_20:
    assert ASSERT_TAG_WHERE.get(tag_, tag_) in W20, tag_
# ---------- check 21: the verification record ----------
P1_CODE = [
    "Read-only in /home/user/Forerunner on 21 Dec (no other git command): git -C /home/user/Forerunner rev-parse HEAD "
    "printed " + WORK20 + "; git -C /home/user/Forerunner status --porcelain printed nothing.",
    "The three live files are there, dated 21 Dec 09:41: tests/live/src/calibration-sets.ts (2283 bytes), "
    "tests/live/test/live-8-critic-skills.live.test.ts (8625 bytes), tests/live/test/live-9-coder-evals.live.test.ts "
    "(8027 bytes).",
    LOG010_21 + ": head " + WORK20 + ", start 2026-12-21T09:41:49Z; pnpm install 'Done in 856ms using pnpm v10.28.0', "
    "install exit 0; vitest v4.1.12: 'Test Files 14 passed | 6 skipped (20)', 'Tests 106 passed | 25 skipped (131)', "
    "Duration 46.45s; live exit 0; end 2026-12-21T09:42:37Z.",
    "Choice: R3a's commands keep cd /home/user/Forerunner; R3a-01's start condition checks HEAD and a clean status "
    "before any call of R3a, else R3a stops before any call; runs[R3a].setup names the same check.",
]
P2_CODE = [
    "/tmp/frbench/step4/ids.json (written_at 2026-12-21T09:22:29Z): commit " + COMMIT20 + "; desktop_run " + DESKTOP20
    + " (head_sha equal to the commit, conclusion success); artifacts desktop-ubuntu-22.04 id 17415181945 (digest "
    "sha256:1b42897c...) and desktop-windows-latest id 17415110907 (digest sha256:18f67b5e...), each local zip's sha256 "
    "equal to its digest; installers .deb 16467db0..., .AppImage 3c77db6e..., .msi 30d60a0e... "
    "(Forerunner_1.0.4_x64_en-US.msi); linux_install: installed_deb_is_desktop_ubuntu_member true, "
    "deb_md5sums_equal_installed_md5sums true, dpkg_verify_clean true, the earlier build-ubuntu zip not used; harness "
    + WORK20 + " with CI run " + WORK20_CI + " (11 of 11 check runs success).",
    "/tmp/frbench/step4/logs/r0-01-identity.txt: grep -c 'Use git only to read' 1 (executor.ts:714-715 at 037648c9) and "
    "the U-115 and U-116 strings; r0-01-diff-src.txt: the 10 installed packages/*/src trees against git archive "
    "037648c9, rc=0 each; r0-01-installed-vs-deb.txt: dpkg --verify rc=0, md5sums equal (the correction at 09:17:43Z).",
    "/tmp/frbench/step4/logs/r0-01-self-test.json: ok true, 2.04 s, with voiceFolderNote 'Install Forerunner into a "
    "folder you can write to ...' (findings.md S4-F2, a finding for the fix phase).",
    "/tmp/frbench/step4/logs/r0-01-fr-doctor.txt and findings.md (09:23 UTC): '!! pnpm not found', '!! config run fr "
    "setup', 'ok container engine docker (daemon not reachable)', a second vault created; a .deb puts no fr command on "
    "PATH. df -h / on 2026-12-21T09:56:07Z: 9.0G available.",
    "R0-03: /tmp/frbench/step4/logs/ui-build.log (built from wt-s4-join at 037648c9 into /tmp/frbench/step4/ui-dist), "
    "00-proof4-20261221T092258Z.log, 00-proof4b-20261221T092314Z.log, guards4-20261221T092403Z.log; "
    "chromium-no-sandbox-flag-test.log: 'Running as root without --no-sandbox is not supported'.",
    "R0-11: backup-plan-files.sh's diff prunes step4/src*, step4/pkg-*, step4/*/ui-assets, ./step4/ids.json and "
    "./step4/*daemon*.json (docker, profile*, home*, api, ledger, dl, judge/dl, logs and ui-dist were already pruned); "
    "dry listing /tmp/frbench/step4/logs/r0-11-backup-dry-listing.txt; the script was not run. "
    "logs/secret-scan-2026-12-21.txt: a bare-prefix pattern lists 3 files (drive/lib4.cjs, smoke/ui-assets/"
    "asset-1b8447.txt, ui-dist/assets/index-Bb3uCdMQ.js: placeholders and redaction patterns); "
    "logs/secret-scan-r0-03.txt: the key-shaped scan lists 0 files.",
]
P3_CODE = [
    "apps/ui/src/shell/RunIndicator.tsx:38-42 ('Stop now': 'Stops the current task at once. It goes back to Ready; what "
    "it wrote so far stays in the folder.'); packages/runtime/src/daemon/server.ts:3125-3150 (POST /sessions/:id/stop: "
    "rt.kill.stop, the session ends, 'Stopped by you.').",
    "packages/runtime/src/session/runner.ts:2255-2260: a task moved while the session holds it does not end the session "
    "('the session goes on'), so a cancel without Stop now would let the small task start: hence Stop now first.",
    "apps/ui/src/lib/task-actions.ts:72, :113-114, :124-131 and apps/ui/src/pages/project/TasksTab.tsx:805 ('Cancel "
    "task'); server.ts:1942-1982 (:1953-1954 the transition, :1977-1978 the kill if running); "
    "packages/runtime/src/daemon/task-words.ts:75 (cancel from ready, needs_human, in_progress, ...), :76 (reopen only "
    "from cancelled); packages/commands/src/commands/task.ts:807-808 (withdrawCards).",
    "server.ts:1794-1822 (POST /projects/:id/tasks: a new task, no model call); compose.ts:1895-1902 (the caps' 60 s "
    "cache, hence the 65 s wait after the raise).",
    "packages/commands/src/commands/budget.ts:277-284 (a raise of the month's cap is high risk, a lowering medium); "
    "apps/ui/src/components/ChangeCardDialog.tsx:123 ('Confirm on this device'): setting the spend plus CHF 0.40 is a "
    "raise from the cap in force (CHF 0.30, or the spend plus CHF 0.30, both below it).",
    "packages/runtime/src/session/budget-card.ts:572-594, :636-645, :651, :652-662: the cap after a restart (the spend "
    "plus CHF 0.40) is one of check 20's named branches (O1); the new task's card keeps that cap (under CHF 1), so the "
    "relative reset reads it and the raise to CHF 12 wakes the task; the cancelled task's card is withdrawn and never "
    "woken. packages/runtime/src/session/budget-pause.ts:575-594: the 'too little to wrap up ... so it pauses and keeps "
    "its work' line.",
]
P6_CODE = [
    "Re-read in wt-s4-join (HEAD 037648c9) for check 21; every 80% quote matches: "
    "packages/runtime/src/session/stop-words.ts:123-133, :148-154, :170-172, :180-197, :200-202; "
    "packages/runtime/src/daemon/task-words.ts:1190-1192; packages/runtime/src/session/runner.ts:3532-3551, "
    ":6222-6234; packages/runtime/src/session/result.ts:488, :493-497, :509-511.",
]
DONE21 = {x_: I[x_]["method"].split("\n\n")[0] for x_ in ("R0-01", "R0-03", "R0-11")}
LISTS21 = {"fallback_if_asked.runs_anyway": [e["item"] for e in FB["runs_anyway"]],
           "fallback_if_asked.not_tried": [e["item"] for e in FB["not_tried"]],
           "fallback_if_asked.trigger ids": [ID_RE20.findall(tr_) for tr_ in FB["trigger"]],
           "if_no.waits": len(NO["waits"]), "if_no.runs_anyway": len(NO["runs_anyway"]),
           "never_cut_held_on_no": NO_HELD_NC, "coverage row 80%": ROW80["items"], "fix status": FIX_STATUS20,
           "r6_order": RUNS["R6"]["item_ids"], "build": [p["commit"], p["desktop_run"], p["ci_run"]],
           "work branch": [WORK20, WORK20_CI],
           "done before the runs (free parts)": ["R0-01", "R0-03", "R0-11", "R0-17"],
           "replayed checks that no longer hold": {"fix20 start": GONE_START21, "fix18": GONE18_BY_20,
                                                   "fix19": GONE19_BY_20, "fix20": GONE20_IN_20}}
assert {k: v for k, v in LISTS21.items() if k in LISTS20} == LISTS20
V21_NOW = {  # check 22: fix21's record, rebuilt from the same constants
    "decisions": {
        "P1": "R3a's commands keep cd /home/user/Forerunner. R0-10's status records the free step of 21 Dec: the main "
              "checkout fast-forwarded locally to " + WORK20_SHORT + " (no push), pnpm install exit 0 and the offline "
              "live suite green (14 files passed, 6 skipped; 106 tests passed, 25 skipped). R3a-01's start condition: "
              "HEAD equals " + WORK20 + " and git status --porcelain is empty, else R3a stops before any call; "
              "runs[R3a].setup names " + WORK20_SHORT + " and that check (p1_code).",
        "P2": "R0-01 is done except its findings: status, steps, bar, evidence, sources and owner how/pass rewritten to "
              "the done state (status stays firm; the method opens 'Status (check 21): done ...', the owner how 'Done "
              "...'). fr doctor is dropped from the bar and the steps (a source-checkout tool; its four findings are in "
              "findings.md for the fix phase); the bar lists what held and says its one note is the known voice-folder "
              "wording (S4-F2). The purge was not redone: the installed files are proven identical. R0-03's and "
              "R0-11's free parts are marked done the same way; R0-03 step 3 adds --no-sandbox and records the "
              "build from the clean 037648c9 checkout; R0-11's secret scan uses the key-shaped pattern or skips the "
              "app's own UI bundle copies, so '0 files' can be met (p2_code). No cost change.",
        "P3": "R6-W16b's restart: Stop now if the session still runs, cancel the research task, raise the month's cap "
              "to the spend plus CHF 0.40 ('Confirm on this device'; if it cannot be confirmed, stop and ask as for "
              "the raise to CHF 12, and that variant counts as not run, not failed), make a new task with the same "
              "text (the cancelled one stays cancelled), wait 65 s, Start. The task-budget form restarts the same way "
              "without a cap change. The cap then in force is one of check 20's branches, so O1's relative reset "
              "reads it (p3_code). The bar and evidence gain the restart; the owner how and pass stay true.",
        "P4": "R0-17: the projects-and-ledger clause and the Projects screenshot are 'n/a: installed before any run on "
              "fr-4'; its sha256 wording points to R0-01 (the artifact digests and the three installer sha256 values); "
              "the owner pass drops 'existing projects and spending records are unchanged'. R0-10's bar, method and "
              "owner pass drop 'if built', 'if written' and the branch name: live-8 and live-9 joined at "
              + WORK20_SHORT + " with the dry run and review done. R2-05 and R2-06: 'if another task was ready when "
              "the line was passed, record what was seen; the month's form is judged in R6-W16b'.",
        "P5": "The Run 1 plain line and the install coverage row start 'Check the installed build on Linux'; the page "
              "header (computed in gen_page.py), Q10 (plan and owner) and totals.hours_note say 'already done before "
              "the runs'; the 80% row ends 'the month's words show only on your PC, and not at all if money runs "
              "short' (29 words); R2-04's owner pass adds 'if the spending allows it (at least CHF 0.04)' (35 words).",
        "P6": "The 80% quotes re-read: they match (p6_code). Cheap nits fixed: desktop_run_note, overview.when and the "
              "calendar say R0-01's identity check and ids.json are done and that R3a runs from /home/user/Forerunner "
              "at " + WORK20_SHORT + "; runs[R0].plain says the three fixes were made and joined. Totals unchanged.",
    },
    "p1_code": P1_CODE, "p2_code": P2_CODE, "p3_code": P3_CODE, "p6_code": P6_CODE,
    "done_status": DONE21,
    "lists": LISTS21,
    "deviations": [
        "P2: R0-03's UI was built from the clean 037648c9 checkout wt-s4-join, not from a new worktree under "
        "/tmp/frbench/step4/src (disk); its bundle is byte-identical to the installed one. Step 1 and the status say so.",
        "P2: the Linux install from the earlier build-ubuntu zip is kept: its .deb is byte-identical to the "
        "desktop-ubuntu-22.04 member, dpkg --verify is clean and the md5sums lists are equal, so R0-01 did not purge "
        "and reinstall (no model call either way).",
        "P2: R0-11's secret scan: either the key-shaped pattern (a key prefix followed by 20 or more key characters) or "
        "the bare pattern with the app's own UI bundle copies (ui-dist, smoke/ui-assets) skipped; R0-06's exact-value "
        "check runs as well. The bar names both forms.",
        "P2: R0-01's disk figure (9.0G available) was read at 09:56 UTC, after the R0-01 window (09:13-09:26) and after "
        "the downloads; the bar's 'at least 8 GB free after the download' is met.",
        "P3: Stop now comes before the cancel, because a task moved while the session holds it does not end the session "
        "(runner.ts:2255-2260): without it the small task could start.",
    ],
    "applied": applied[:],
    "totals": "unchanged: planned 44.06, conditional 1.55, optional 3.35, optional_conditional 0.00, retries 5.00, "
              "planned_plus_reserve 65.61 (under USD 73), margin 7.39, outer 29.19; never-cut USD 24.55 (47 ids); every "
              "run unchanged. Hours 59.25 (runs 44.75, fixes 14.5, already done before the runs). Drafts 56; coverage "
              "counts and by_area unchanged. P3's restart adds no model call (p3_code).",
    "not_done_here": [
        "R0-09's method and bar and coverage feature S4-75 keep 'fr doctor': they are R0-09's AppImage and update "
        "checks, outside P2's R0-01 scope (R0-01's four fr doctor findings are in findings.md for the fix phase).",
        "runs[R6].stops and the windows facts keep their wording: still true after P3 (the restart is inside "
        "R6-W16b's method), and 'other runs' is kept unchanged this round.",
        "R3a-02, R3a-03 and R3a-06 keep 'a checkout of the work branch at 300fd2d7': true, since R3a-01's start check "
        "confirms /home/user/Forerunner is that checkout before any call.",
        "The other coverage rows' 'unless money runs short' (the cap rows) are not the 80% row and are true as written.",
        "pre_step4_fixes[R0-10].why keeps '(branch fix/s4-live8)': the branch the change was built on (history; the "
        "status says it is joined at 300fd2d7).",
        "The history in the verification records (v4_fix18 to v4_fix20) keeps 'branch fix/s4-live8', 'if built' and "
        "the older statuses as they were written.",
        "R0-09's draft step (2) still says 'before the purge in R0-01', but R0-01 did no purge (deviations): that "
        "update check now needs its own downgrade and reinstall, a procedure change beyond a cheap nit; R0-09 is a "
        "draft and its unsure already allows 'not tried'. Left for the lead.",
    ],
}
assert {k: v for k, v in V21_NOW.items() if k != "applied"} == {k: v for k, v in V_B["v4_fix21"].items()
                                                               if k != "applied"}, "check 21's record no longer holds"
assert p["verification"]["v4_fix21"] == V_B["v4_fix21"]  # check 22: fix21's record stays as fix21 wrote it
assert list(p["verification"])[-10:-6] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21"]  # check 27, 28: v4_fix22 to v4_fix27 follow
# every check of the replayed rounds that no longer holds because of check 21 is a change check 21 made
W21 = [a_["where"] for a_ in V_B["v4_fix21"]["applied"]]
ASSERT_TAG_WHERE22 = {
    "fix18 assert: 'the words say why' in ROW80['how']": "owner coverage.rows[80%].how",
    "gen_page.py (N7 fix_done_txt)": "gen_page.py (P5 done words)",
    "fix20 append: items[R0-01].sources": "items[R0-01].sources",
}
for tag_ in GONE18_BY_21 + GONE19_BY_21 + GONE20_BY_21 + GONE21_IN_21:
    assert ASSERT_TAG_WHERE22.get(tag_, tag_) in W21, tag_
# ---------- check 22: the verification record ----------
Q1_CODE = [
    "tests/live/src/ledger.ts:4-8 (/home/user/Forerunner, read only): 'The committed spend ledger, "
    "`tests/live/spend.json`: ... the cap check reads it before every call, and every call appends to it afterwards, "
    "success or failure.' tests/live/spend.json is in the checkout (268219 bytes on 21 Dec), so after R3a-01's first "
    "live call `git status --porcelain` prints ' M tests/live/spend.json'; a start check before every call would stop "
    "R3a after its first call.",
    "runs[R3a].stops[0]: a subset that fails the bar stops R3a, the cause is fixed with a failing test first and the "
    "subset re-run, so HEAD may then be a fix commit recorded under that stop rule.",
]
Q2_CODE = [
    "packages/runtime/src/daemon/server.ts:1942-1960: POST /tasks/:id/action with action 'cancel' runs the command "
    "'task.transition' with to 'cancelled'; packages/commands/src/commands/task.ts:807-808: 'const withdrawn = "
    "WAITS_ON_CARDS.includes(from) || to === \"cancelled\" ? await withdrawCards(ctx, task.id) : [];' (a cancel "
    "withdraws the task's open cards).",
    "packages/runtime/src/session/budget-card.ts:628-645 (wakeBudgetWaitsDetailed): 'const cards = (await "
    "store.humanRequest.open({ humanId: deps.humanId }, { limit: 500 })).filter(...)' with keyOf(r) === "
    "BUDGET_STOP_KEY: only open cards are read; :650-651: 'const task = row.task_id ? await store.task.get(row.task_id) "
    ": undefined; if (task?.status !== \"needs_human\") continue;': a cancelled task is skipped. So the cancelled "
    "task's card cannot wake on the raise to the spend plus CHF 0.40; the new task is the one judged.",
    "No model call in the restart: Stop now (server.ts:3125-3150), the cancel (server.ts:1942-1982), the raise "
    "(packages/commands/src/commands/budget.ts:277-284, a settings change), the new task (server.ts:1794-1822, POST "
    "/projects/:id/tasks); the 65 s wait is the caps' 60 s cache (compose.ts:1895-1902).",
]
Q3_CODE = [
    "packages/runtime/src/session/budget-pause.ts:580: '... less than its first step may cost (CHF F), so it pauses "
    "before that step.' and :582: '... too little to wrap up (two steps may cost CHF R), so it pauses and keeps its "
    "work.': both are first lines before any step runs, so the same restart (a new task at the spend plus CHF 0.40) "
    "applies after either.",
    "After a restart from either line the new task runs R2-05's Variant A at the new cap: the Start hint reads 'Left "
    "this month: CHF 0.40' (R2-05's bar allows it: 'CHF 0.40 on the retry'), it pauses at the cap with the same words, "
    "and the bar judges that pause ('after the pause of the run that is judged (after a restart, the new task's "
    "pause)'); the cap then in force (the spend plus CHF 0.40) is one of the reset's named branches. So the bar can "
    "pass after a restart from either line.",
]
Q4_CODE = [
    "packages/commands/src/commands/budget.ts:277-284: every raise of the month's cap is high risk and asks 'Confirm "
    "on this device' (apps/ui/src/components/ChangeCardDialog.tsx:123); a raise that is not confirmed leaves the cap "
    "as it was and makes no model call. One rule on the PC (the restart's raise, the reset's raise, the raise to CHF "
    "12): a failed Variant C, Variant A not run if its words were not yet seen, then the stop-and-ask "
    "(runs[R6].stops[4]); on Linux route (i) it fails R2-05; on fr-4 the existing stop-and-ask applies "
    "(totals.fallback_if_asked.trigger[0]).",
]
Q5_Q6_CODE = [
    "/tmp/frbench/step4/logs/r009-appimage-evidence.txt (10:08:30Z): the AppImage extracted with --appimage-extract as "
    "frp (/dev/fuse root-only, no libfuse.so.2), started on /home/frp/fr-4-appimage, /health after 5 s; "
    "shots/appimage/r01-setup-welcome.png shows 'Set up Forerunner' (Welcome).",
    "/tmp/frbench/step4/logs/r009-nokey-20261221T100935Z.log: 'No Claude key or subscription is set up yet. Add one in "
    "the app: Settings → Accounts and keys → Open the setup assistant. ...', ledger 0 -> 0, 'STEP r009-nokey PASSED "
    "in 5.5 s'; findings.md 10:10:53Z: the typed 'add a task: x' added nothing and the answer does not say why.",
    "/tmp/frbench/step4/logs/r009-appimage-fr-doctor.txt: '!! pnpm not found', '!! config run fr setup', 'ok container "
    "engine docker (daemon not reachable)', a vault.json created; findings.md 10:34:13Z: fr doctor exits 1 "
    "(packages/runtime/src/cli/main.ts:312-315); /tmp/frbench/step4/logs/install.log: the 037648c9 .deb went in over "
    "step P's version at 07:07 UTC.",
]
Q7_CODE = [
    "packages/runtime/src/wiring/billing-pick.ts:635-658: 'A `fake` row is the stand-in of an install without "
    "credentials: beside a real source it is never a candidate'; :778: 'const driver = decision.source.kind === "
    "\"subscription\" ? \"sdk\" : \"loop\";'. So any saved credential, even the subscription placeholder, takes the "
    "coder off the stand-in.",
    "packages/runtime/src/setup/routes.ts:138-144 (credentialsIn: github, anthropicApiKey, subscription from the "
    "vault), :245 (GET /setup returns them): the no-credential check before Start.",
    "/tmp/frbench/step4/logs/rehearsal-20261221T100027Z.log (walk 3): PASSED r-01 to r-06, r-09, r-12, r-13, r-15, "
    "r-16; NOT REACHABLE ON THE STAND-IN r-07, r-08, r-10, r-11, r-14; logs/ledger-rehearsal3-final.txt: 6 rows, "
    "fake-sonnet and fake-haiku, USD 0.001400; findings.md 09:43-10:34 UTC (the five findings by name; the SDK files "
    "removed at 10:26:59Z); logs/app-rehearsal-desktop-shell-20261221T095101Z.log: the stand-in line.",
    "/tmp/frbench/step4/logs/r013-vault-evidence.txt (10:06:10Z): config {\"version\":1,\"profile\":\"step4\"} before "
    "the first start; after setup and the Finish restart only config/vault.step4.json and vault.step4.key; profile "
    "step4 after setup; 'vault created' for vault.step4.json at 10:05:33.483Z.",
    "/tmp/frbench/step4/logs/frp-md5-check.txt: 2026-12-21T10:15:24Z raw=2d7fa00b1076cecb5895a5e3ed4f0037 "
    "no-dotdot=" + FRP_MD5_22 + "; findings.md 10:13:51Z: the raw form changes with every profile made or removed "
    "under /home/frp, through its '..' lines.",
    "findings.md 10:05:06Z (R0-07): 'Docker is installed but not running.' (not_running): the 'missing' state cannot "
    "be shown on this machine.",
]
Q8_CODE = [
    "Re-read in wt-s4-join (HEAD 037648c9) for check 22; every 80% quote matches: "
    "packages/runtime/src/session/stop-words.ts:123-133, :148-154, :170-172, :180-197, :200-202; "
    "packages/runtime/src/daemon/task-words.ts:1190-1192; packages/runtime/src/session/runner.ts:3532-3551; "
    "packages/runtime/src/session/result.ts:488-511.",
    "docs/maintainers/testing.md line numbers cited for R3a (:2388-2391, :2392-2422, :2530-2531, :2545-2550, :4505, "
    ":4539) read the same in /home/user/Forerunner at 300fd2d7 as on the live-8 branch.",
]
LISTS22 = dict(LISTS21)
LISTS22.update({
    "done before the runs (free parts)": ["R0-01", "R0-03", "R0-11", "R0-13", "R0-17"],
    "free parts done in part": {"R0-04": "first free pass (walk 3)", "R0-09": "parts (1) and (3)"},
    "drafts": 55,  # check 23: as check 22 counted them (R0-04 is now done too)
    "replayed checks that no longer hold": {"fix20 start": GONE_START21, "fix18": GONE18_BY_21,
                                            "fix19": GONE19_BY_21, "fix20": GONE20_BY_21, "fix21": GONE21_IN_21},
})
assert LISTS22["drafts"] == 55 and "R0-13" not in p["draft_items"]
V22_NOW = {  # check 23: fix22's record, rebuilt from the same constants
    "decisions": {
        "Q1": "R3a's start check runs once, before R3a-01's first call: HEAD " + WORK20 + " and an empty git status "
              "--porcelain, else R3a stops before any call. Before each later R3a call, porcelain may print only ' M "
              "tests/live/spend.json' (the ledger every live call appends to) and HEAD may be " + WORK20_SHORT + " or "
              "a fix commit recorded under R3a's stop rule; anything else stops R3a before that call. runs[R3a].setup "
              "uses the same words (q1_code).",
        "Q2": "Both R2-05 restarts (after 'less than its first step may cost (CHF F)' and after the task-budget form) "
              "use R6-W16b's steps: Stop now if the session still runs, Cancel task, the monthly cap set to the spend "
              "plus CHF 0.40 (a raise: 'Confirm on this device'), a new task with the same text, wait 65 s, Start. A "
              "cancelled task's open card cannot wake on the raise (q2_code). A raise that cannot be confirmed follows "
              "Q4's one rule. R2-05's bar judges the pause of the run that is judged.",
        "Q3": "R6-W16b's restart covers both pause lines ('too little to wrap up' or 'less than its first step may "
              "cost'); the bar can pass after a restart from either line (q3_code).",
        "Q4": "One rule for a raise of the cap that cannot be confirmed: on the PC (the restart's raise, the reset's "
              "raise, the raise to CHF 12) a failed Variant C, Variant A not run if its words were not yet seen, then "
              "the stop-and-ask; on Linux route (i) it fails R2-05; on fr-4 the existing stop-and-ask. 'That variant "
              "counts as not run, not failed' and the reset's 'record Windows 80% words not seen' for an unconfirmed "
              "raise are gone. The page's money rule and R6-W16b's How line say it in plain words (q4_code).",
        "Q5": "R0-09's bar drops fr doctor; its done parts are recorded: (1) the AppImage, run extracted, starts to "
              "the setup assistant; (3) the no-key answer, quoted. The doctor notes (no fr command, pnpm, config, "
              "Docker not running shown as ok, a second vault, exit 1) are fix-phase findings. The AppImage row no "
              "longer promises a health check (q5_q6_code).",
        "Q6": "R0-09's update check is not tried on Linux (step P's older version is gone; reinstalling it would undo "
              "R0-01's proof); R6-W13 carries it on the PC if the PC has an older version, with its own unsure "
              "branch. The update row (now R6-W13 alone, Windows) and R0-09's How and Passes say 'on your PC'. No "
              "cost change.",
        "Q7": "R0-04 rewritten to the stand-in's real limits: no credential saved on any walk that presses Start "
              "(GET /setup before Start; stop and clean up if the SDK's ~/.claude files appear); steps 7, 8 and 14 "
              "first seen in the paid runs unless the second free pass finds a scripted stand-in ('" + FREE2_22 + "'); "
              "the ledger bar is 'no row with a real model name'; the stand-in line in the profile's desktop-shell.log "
              "and daemon-shell.log; walk 3's passes and the five free findings by name. R0-07: 'missing' cannot be "
              "shown here; read on the PC if Docker is absent there, else not tested, with the reason. R0-13 done "
              "(firm; drafts 55). Every fr-p 'unchanged' check uses grep -v ' \\.\\.$' and the 10:15 baseline. The "
              "paid-run set-ups (R1, R2, R3b, R4, R5c) and R7-03 name the shared state FORERUNNER_HOME does not "
              "separate; R1's first run is not a fully cold start (q7_code). No cost change.",
        "Q8": "Nits: 'drive/lib4.cjs'; R3a-02's sentence; owner coverage commit " + COMMIT20 + "; 'Setting the spend "
              "plus CHF 0.40 is a raise'; the judged pause in R6-W16b's bar and page; R0-17's bar and page say the "
              "installed files are proven to be that build; 'on merge/s4-live8' and 'branch fix/s4-live8' replaced by "
              "'at 300fd2d7'. The 80% quotes re-read: unchanged (q8_code).",
    },
    "q1_code": Q1_CODE, "q2_code": Q2_CODE, "q3_code": Q3_CODE, "q4_code": Q4_CODE, "q5_q6_code": Q5_Q6_CODE,
    "q7_code": Q7_CODE, "q8_code": Q8_CODE,
    "lists": LISTS22,
    "deviations": [
        "Q4: the page says 'If this check has to be started again' instead of 'If the app has to be restarted': the "
        "restart is of the check (Stop now, Cancel task, a new task), not of the app, and the app is not restarted. It "
        "adds that the same goes for any other raise of the cap during this check (the reset's raise).",
        "Q4: on the PC the stop-and-ask is runs[R6].stops[4] (the second Windows test profile with a yes, a later "
        "window with a no); totals.fallback_if_asked covers Linux's fr-4 only. R6-W16b's rule names both.",
        "Q2: R6-W16b's task-budget restart keeps 'without a cap change' (check 21; Q3 names only the two pause lines); "
        "R2-05's task-budget restart now raises the cap to the spend plus CHF 0.40, as Q2 says.",
        "Q2: R2-05's bar also judges 'the pause of the run that is judged (after a restart, the new task's pause)', as "
        "R6-W16b's does (Q8), and totals.fallback_if_asked.trigger[0] and runs[R2].stops[2] add the restart's raise "
        "on fr-4.",
        "Q4: runs[R6].stops[4] and windows.facts[7] name the restart's and the reset's raise beside the raise to CHF 12.",
        "Q6: the update coverage row's items become R6-W13 alone and its platforms 'Windows' (its status stays "
        "'tested'); plan coverage feature S4-75 keeps R0-09, whose AppImage run showed fr doctor's notes.",
        "Q7: R0-13 is now firm (done), so draft_items has 55 ids; no row's status changes.",
        "Q8: the cost_basis of R3a-02, R3a-03 and R3a-06 and R3a-06's method also had 'on merge/s4-live8': replaced "
        "by 'at 300fd2d7' with the others.",
    ],
    "applied": applied[:],
    "totals": "unchanged: planned 44.06, conditional 1.55, optional 3.35, optional_conditional 0.00, retries 5.00, "
              "planned_plus_reserve 65.61 (under USD 73), margin 7.39, outer 29.19; never-cut USD 24.55 (47 ids); every "
              "run unchanged. Hours 59.25 (runs 44.75, fixes 14.5). Drafts 55 (R0-13 done); coverage counts and "
              "by_area unchanged. Q2's and Q3's restarts and Q4's and Q7's rules add no model call (q2_code, q4_code, "
              "q7_code).",
    "not_done_here": [
        "R0-04's steps 10 and 11 with no credential saved, part (b)'s seeding, the 'Not now' path, a scripted "
        "stand-in for plan, review and merge, and the fr doctor exit code on the AppImage: " + FREE2_22 + ".",
        "R2-06's copy of the source steps keeps 'cancel and start again with spend plus CHF 0.40': R2-06 judges "
        "Variant B, and Q2 names R2-05's restarts only.",
        "The sources lists of R3a-02, R3a-03 and R3a-06 keep '(merge/s4-live8)' as file citations (not on the page).",
        "Coverage feature S4-75's name keeps 'fr doctor' (the source list's title).",
        "The 'Set up later' coverage row keeps its how: still true, and part (3) is recorded in R0-09's status.",
        "The history in the verification records (v4_fix18 to v4_fix21) keeps the older words as they were written.",
    ],
}
assert {k: v for k, v in V22_NOW.items() if k != "applied"} == {k: v for k, v in V_B["v4_fix22"].items()
                                                               if k != "applied"}, "check 22's record no longer holds"
assert p["verification"]["v4_fix22"] == V_B["v4_fix22"]  # check 23: fix22's record stays as fix22 wrote it
assert list(p["verification"])[-10:-5] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22"]  # check 24-28
# every check of the replayed rounds that no longer holds because of check 22 is a change check 22 made (its applied
# list names it); a plain assert's tag is mapped to the field it read
W22 = [a_["where"] for a_ in V_B["v4_fix22"]["applied"]]
ASSERT_TAG_WHERE23 = {
    'fix20 start: YES_FIRST in FB["if_yes"]["rule"] and R205_HAND_NEW in m205_["method"] and R205_RAISE_NEW ':
        "items[R2-05].method",
    "fix18 assert: len(p['windows']['facts']) == 8 and p['windows']['facts'][7] == FACT7": "windows.facts[7]",
    "gen_page.py (M5 M6 win_line)": "gen_page.py (Q4 one rule)",
    'fix20 assert: NO_80_W16B20 in W16B["bar"]': "items[R6-W16b].bar",
    'fix21 assert: I["R3a-01"]["method"].startswith(R3A01_START21)': "items[R3a-01].method",
    'fix21 assert: W16B["bar"].endswith(W16B_BAR_ADD21)': "items[R6-W16b].bar",
    'fix21 assert: W16B["method"].index(W16B_RESTART21) < W16B["method"].index(W16B_EXTRA20)': "items[R6-W16b].method",
    'fix21 assert: "(branch fix/s4-live8)" in FIX010["why"]': "pre_step4_fixes[R0-10].why",
}
GONE_BY_22 = (GONE_START22[len(GONE_START21):] + GONE18_BY_22 + GONE19_BY_22 + GONE20_BY_22 + GONE21_BY_22
              + GONE22_IN_22)
assert len(GONE_BY_22) == 25 and set(ASSERT_TAG_WHERE23) <= set(GONE_BY_22)
for tag_ in GONE_BY_22:
    assert ASSERT_TAG_WHERE23.get(tag_, tag_) in W22, tag_
# ---------- check 23: the verification record ----------
S1_CODE = [
    "/tmp/frbench/step4/findings.md, the lines stamped 11:15:53Z and the CORRECTION lines at 11:26:39Z (second pass "
    "on /home/frp/fr-4-rehearsal2, no credential saved, GET /setup all false before each of 17 Starts): steps 10 and "
    "11 passed (2703 billing picks, all kind fake, driver loop); part (b): GET /projects/:id folder null and 'Nothing "
    "written yet.' before the first session, files dropped afterwards in the next run's baseline commit byte for byte.",
    "packages/runtime/src/daemon/fake-provider-shim.ts:5-6 ('echoes the last user message. Tests use the richer "
    "FakeProvider from testenv.'), :22 ('Echo: ...'); packages/runtime/src/cli/main.ts:582 ('an installed app has no "
    "testenv/'), :646-657, :672-683 (loadBench refuses '--provider bench' without the checkout's testenv/): so steps "
    "7, 8 and 14 cannot be done on the installed build and are first seen in the paid runs.",
    "packages/runtime/src/loop/repo-create.ts:114 (REPO_PROPOSAL_OPTIONS 'Create the repository', 'Not now'); "
    "packages/runtime/src/daemon/request-words.ts:1719-1720 (the card's title 'Create a repository for \"<name>\"?'): "
    "R0-14's driver presses only 'Not now'; the card needs a GitHub token, so it is first seen in the paid run.",
    "packages/runtime/src/wiring/billing-pick.ts:635-658, :778 (walk 1: any saved credential takes the coder off the "
    "stand-in; a subscription runs through the Agent SDK); findings.md 10:26:59Z: walk 1's /home/frp/.claude, "
    "/home/frp/.claude.json and /tmp/claude-30033 removed.",
]
S2_S3_CODE = [
    "packages/runtime/src/agent/sdk.ts:629-636: the subscription run's env is '...claudeCodeEnv(process.env, ...)' plus "
    "CLAUDE_CODE_OAUTH_TOKEN; :1679-1686: CLAUDE_CODE_RUN_ENV keeps PATH, PATHEXT, HOME, USERPROFILE, HOMEDRIVE, "
    "HOMEPATH: Claude Code runs with the person's own home folder, so it writes ~/.claude and ~/.claude.json there "
    "(on Linux /home/frp/.claude, /home/frp/.claude.json and /tmp/claude-30033, findings.md 10:26:59Z; on Windows "
    "%USERPROFILE%\\.claude and %USERPROFILE%\\.claude.json).",
    "No file in packages/ sets CLAUDE_CONFIG_DIR (grep: only packages/runtime/test/sdk-driver.test.ts:1069, :1171). "
    "sdk.ts:1729 'const HOST_CLAUDE_ENV = /^(CLAUDE|CCR_)/i;' and :1746 'if (HOST_CLAUDE_ENV.test(k)) continue;' drop "
    "it from the run's env; sdk-driver.test.ts:1171-1172 expects CLAUDE_CONFIG_DIR undefined there. So setting it on "
    "the PC would not keep the files apart (R6-W17's unsure); not planned.",
    "No model call: the before and after records are Test-Path, Get-FileHash, directory listings and findstr /m (names "
    "only); R7-03's removal is file deletion; R5c-23's scan is the existing exact-value scan over more paths.",
]
S4_CODE = [
    "windows.options[0].go_no_go (4): 'docker version --format \"{{.Server.Os}}\" prints linux'; '... Docker is not "
    "on Linux containers, or attaching fails too: route C'; windows.options[1].owner_clicks[2]: 'start Docker "
    "Desktop'. findings.md 10:05:06Z (R0-07): 'Docker is installed but not running.' on Linux. Nothing is installed "
    "or removed; no model call.",
]
S5_CODE = [
    "R6-W16b's 'too little to wrap up' step and its task-budget step now name the same restart: Stop now "
    "(packages/runtime/src/daemon/server.ts:3125-3150), Cancel task (server.ts:1942-1982), the raise of 'Monthly "
    "spending cap' to the spend plus CHF 0.40 (packages/commands/src/commands/budget.ts:277-284: a raise is high risk "
    "and asks 'Confirm on this device'), a new task (server.ts:1794-1822), the 65 s wait (compose.ts:1895-1902): no "
    "model call.",
    "packages/billing/src/caps.ts:239-242: finishAt = roundHalfUp(0.8 x cap) and 'finish_current' when projected >= "
    "finishAt. With spend S >= CHF 0.24 (80% of CHF 0.30) the new cap is S + 0.40, and 0.8 x (S + 0.40) > S for every "
    "S < CHF 1.60, so the new task's Start is below the raised cap's 80% line; the first Start runs under the CHF "
    "0.30 cap, so S stays far below CHF 1.60.",
]
S6_S7_CODE = [
    "Start dialog open after Start until 'Close', stop presses held in the browser (24.1 s, 17.5 s, 12.3 s; the first "
    "'Allow sessions again' about 28 s), chat 'add a task' with no read-back, 'Try again' with no confirm: findings.md "
    "11:15:53Z and 11:26:39Z; logs/g-10-chat-task-20261221T104931Z.log and ...105133Z.log. The UI's open event "
    "streams: apps/ui/src/api/sse.ts:242, :434, :508 (the cause is not proven). The New task dialog posts "
    "/projects/:id/tasks (server.ts:1794-1822): no model call.",
    "A linked local folder project opens no sandbox (docs/maintainers/sandbox.md:299-300) and its brief has no git "
    "read-only line (packages/runtime/src/session/executor.ts:697-699, GIT_READ_ONLY_BRIEF_LINE :714-715), so a folder "
    "project does not serve R3b-00, R3b-05, R3b-06 or R4-02: their projects stay app-made and are seeded after "
    "R3b-08's first run (USD 0.35, already in the conditional total).",
    "Timing a Stop press is reading two clock times (the press and the daemon's log line): no model call. No plan or "
    "owner text expected a read-back for chat 'add a task' or a confirm for 'Try again': nothing to correct beyond "
    "recording them in R0-04's status.",
]
S8_CODE = [
    "/tmp/frbench/step4/logs/r009-nokey-20261221T100935Z.log line 23: 'NO-KEY ANSWER (last agent line): " + NOKEY_QUOTE23
    + " Open Settings' ('Open Settings' is the button).",
    "Re-read in wt-s4-join (HEAD 037648c9) for check 23; every 80% quote in the plan matches: "
    "packages/runtime/src/session/stop-words.ts:123-133 (lineLimitWords), :148-154 (lineWayOut), :170-172 "
    "(lineSentence), :180-197 (outerLineLogText), :200-202 (lineStatusText); "
    "packages/runtime/src/daemon/task-words.ts:1190-1192 ('Waits: ... is past 80%'); "
    "packages/runtime/src/session/runner.ts:3532-3551, :6222-6234; packages/runtime/src/session/result.ts:488-490.",
    "/tmp/frbench/step4/logs/r0-10-main-checkout-094149.log (the newest and only one): lines 16-17 'Test Files 14 "
    "passed | 6 skipped (20)', 'Tests 106 passed | 25 skipped (131)'; line 8 'install exit 0', line 21 'live exit 0' "
    "(as R0-10's status already says).",
]
LISTS23 = dict(LISTS22)
LISTS23.update({
    "done before the runs (free parts)": ["R0-01", "R0-03", "R0-04", "R0-11", "R0-13", "R0-17"],
    "free parts done in part": {"R0-09": "parts (1) and (3)"},
    "drafts": len(p["draft_items"]),
    "replayed checks that no longer hold": {"fix20 start": GONE_START22, "fix18": GONE18_BY_22,
                                            "fix19": GONE19_BY_22, "fix20": GONE20_BY_22, "fix21": GONE21_BY_22,
                                            "fix22": GONE22_IN_22},
    "stop timing items": list(STOP_ITEMS23),
    "seeded after a first run (R3b-08)": ["R3b-00", "R3b-05", "R3b-06", "R4-02"],
    "r0-04 steps passed": "1-6, 9-13, 15, 16 and part (b)",
    "r0-04 steps first seen in the paid runs": [7, 8, 14],
})
assert LISTS23["drafts"] == 54 and "R0-04" not in p["draft_items"] and "R0-13" not in p["draft_items"]
assert all(I[x_]["status"] == "firm" for x_ in LISTS23["done before the runs (free parts)"])
V23_NOW = {  # check 24: fix23's record, rebuilt from the same constants
    "decisions": {
        "S1": "R0-04's bar is scoped: '" + F2_23 + "' R0-04 is done (status firm; drafts 54): steps 1-6, 9-13, 15, 16 "
              "and part (b) passed on the stand-in; " + FIRST_PAID23 + " (echo stand-in; 'bench' needs testenv/); "
              "R0-14's driver is ready and its card is first seen in the paid run (R0-14's method and owner how). "
              "Every 'second free pass running' placeholder is replaced by the results (s1_code).",
        "S2": "The Windows subscription check writes Claude Code's own files in the owner's user folder: Q9's list of "
              "PC changes (plan and owner) names them; R6-W17's method, unsure and evidence and R6's setup name them; "
              "R6-W20 records before the check whether %USERPROFILE%\\.claude and .claude.json exist, .claude.json's "
              "sha256, listings of .claude's top level and its projects and sessions folders, a names-only findstr, "
              "and keeps a copy of .claude.json; after R6-W17 what changed is recorded; R7-03 removes only what the "
              "check added, never puts .claude.json back wholesale and shows the owner the kept copy; Q4's why (plan "
              "and owner) says the token is kept apart but these files are not. CLAUDE_CONFIG_DIR would not pass "
              "through claudeCodeEnv (s2_s3_code); not planned. No cost change.",
        "S3": "R5c-23 step (4)'s exact-value scan adds /home/frp/.claude, /home/frp/.claude.json, /tmp/claude-30033 and "
              "/tmp/tsx-30033; on the PC, R6-W17 runs R6-W02's names-only findstr over %USERPROFILE%\\.claude and "
              ".claude.json before and after the check (only a new match counts). Bars unchanged.",
        "S4": "R6-W07's 'before Docker Desktop is set up' path is gone; 'missing' is not tested on either machine "
              "(Docker is installed on both; showing it would mean removing Docker), in R6-W07, R0-07's method, bar "
              "and evidence, R0-07's owner how and the sandbox coverage row. If Docker Desktop is absent or not "
              "running at route A's go/no-go, the go/no-go's rule applies (test (4) must print linux, else route C, "
              "whose click 3 starts Docker Desktop); nothing is installed (s4_code). No cost change.",
        "S5": "R6-W16b's task-budget restart uses the 'too little to wrap up' restart's steps: Stop now if it runs, "
              "Cancel task, the cap raised to the spend plus CHF 0.40 ('Confirm on this device'; the one rule if not "
              "confirmed), a new task with the same text, wait 65 s, Start; 'without a cap change' is gone and 'as "
              "the step below says' is true. The branch where the first Start spent CHF 0.24 or more is covered "
              "(s5_code). Owner how: one meaning of 'start again' (R6-W12's how now says 'open the app again').",
        "S6": "R0-03's bar, R0-04's step 3 and R0-03's owner pass: '" + UNAIDED23 + "'. R0-03's method and R0-04's "
              "status record that some rehearsal tasks were added with the Tasks tab's New task dialog (no model "
              "call).",
        "S7": "(a) The seven paid items that press a Stop control (" + ", ".join(STOP_ITEMS23) + ") record the time "
              "from each press to the daemon's matching log line, in the real window on Linux (xdotool on Xvfb :99) "
              "and on the PC (R5b-04 runs on the bench, which has no app window: marked as a browser time); more than "
              "5 s is a finding. (b) The app-made projects (R3b-00, R3b-05, R3b-06, R4-02) are seeded after one first "
              "run, R3b-08's one-line task (a folder project opens no sandbox and has no git read-only line, so it "
              "does not serve); R3b-08's USD 0.35 is already in the conditional total, so the totals do not change. "
              "(c) chat 'add a task' adds at once, no read-back; (d) 'Try again' has no confirm: no text expected "
              "either; both are recorded in R0-04's status. (e) The Start dialog is closed with 'Close' before any "
              "run-bar click (R0-03 step 7 and each stop-timing item) (s6_s7_code).",
        "S8": "Nits: R0-09's no-key answer quoted word for word; S4-75 out of R0-09's covers and R0-09 out of S4-75's "
              "items, with the note that fr doctor has no step 4 item; the AppImage row says it ran unpacked and a "
              "double-click start was not tried; R6-W16b's How line; the Linux stop-and-ask paragraph says the cap "
              "check then fails and is reported as a finding; the PC's CHF 12 sentence names the cut case; 'the step "
              "P profile' everywhere on the page; done coverage rows start 'Done:'; R0-02 names every throwaway "
              "profile, and run R0's setup records /home/frp/.claude* before its first paid call on fr-4. The 80% "
              "quotes re-read: unchanged (s8_code).",
    },
    "s1_code": S1_CODE, "s2_s3_code": S2_S3_CODE, "s4_code": S4_CODE, "s5_code": S5_CODE, "s6_s7_code": S6_S7_CODE,
    "s8_code": S8_CODE,
    "lists": LISTS23,
    "deviations": [
        "S2 (c): the copy of .claude.json is kept in C:\\FrTest\\backup (where the plan already keeps copies of the "
        "owner's own files), not in C:\\FrTest\\logs, which 9-collect.cmd zips and sends to this session; the "
        "before-record (names and hashes only) is in C:\\FrTest\\logs.",
        "S3: on the PC the scan is R6-W02's names-only findstr, run by R6-W17 over %USERPROFILE%\\.claude and "
        ".claude.json before and after the check; a match that was there before (his own Claude Code's sign-in) does "
        "not count, a new one is a finding.",
        "S7 (b): R3b-08 stays 'conditional' (its condition now names the app-made projects that need given files), "
        "although it is now expected for watch-check-c and gen-site; moving it to planned would show planned 44.41 "
        "and conditional 1.20 with the same planned_plus_reserve 65.61. Left as is so the totals do not change.",
        "S7 (a): R5b-04 runs on the bench (a browser page, no app window), so its time is marked as a browser time.",
        "S8 page[9]: the rows marked 'Done:' are the install, AppImage and 'Set up later' rows (every item, or the "
        "row's part, done); no row is only part done, so 'Part done:' is used nowhere.",
        "S1: R0-14's method and owner how say its driver is ready and the card is first seen in the paid run.",
    ],
    "applied": applied[:],
    "totals": "unchanged: planned 44.06, conditional 1.55, optional 3.35, optional_conditional 0.00, retries 5.00, "
              "planned_plus_reserve 65.61 (under USD 73), margin 7.39, outer 29.19; never-cut USD 24.55 (47 ids); every "
              "run unchanged. Hours 59.25 (runs 44.75, fixes 14.5). Drafts 54 (R0-04 done); coverage counts and "
              "by_area unchanged. S1-S8 add no model call (s2_s3_code, s5_code, s6_s7_code).",
    "not_done_here": [
        "R7-03's Linux list of profiles to delete still says 'fr-4-rehearsal, fr-4-nokey and the AppImage and scratch "
        "profiles made in step 4' (it covers fr-4-rehearsal2, fr-4-vault, fr-4-appimage and fr-4smoke as scratch "
        "profiles); page[10] names R0-02 only.",
        "The history in the verification records (v4_fix18 to v4_fix22) keeps the older words as they were written.",
    ],
}
EARLIER_CHANGED24 = [  # check 24: the earlier self-checks changed, each because T1-T9 replace what it pinned
    "start: the verification keys end with v4_fix23 (was v4_fix22); draft_items 54 (fix23's S-check, value-derived)",
    "fix23's S-checks replayed check-only: draft_items, Q9.list[5] insert, R6 and R0 setup suffixes, R7-03/STOP "
    "suffixes read as values (no new wording)",
    "KEEP snapshots: 'revise changes other' leaves out changes[9] (T4); 'other runs' leaves out R6's money and stop 2 "
    "(T5, T8); 'plain-runs other' leaves out windows (T8); items_by_option leaves out R6-W07's title (T9)",
    "recompute: changed runs = R6 only (6.91 -> 7.15, stop 10.00); totals pinned to 44.65/1.20/65.85/7.15/28.95; "
    "needed group R5b-05 and R5c-12 (USD 0.65); totals_note regenerated; overview money text; R3b-08 out of the "
    "revise-summary's conditional ids",
    "check 20-23 records: each record's place in verification moved back by one (v4_fix24 is last); check 23's record "
    "is compared as written (V23_NOW), and its applied list with fix23's own",
    "check 17 J4: items[R7-03].method is check 23's text with step 5b (T1/T2) and step 2's six profiles (T9) replaced",
    "check 18 M-checks, check 22 Q4 and P4: owner R6-W16b pass is check 24's ('the new task's', T9), three places",
    "check 18 M11: 'plain-runs other' compare leaves out windows; routes A and C differ only in their go text (T8)",
    "check 20 O1/O3 and check 21 P3: the only cost, range and basis changes are R6-19 and R6-W09's first runs (T5)",
    "check 21 P2: R0-03 and R0-11 start 'Part done: ' (T9)",
    "check 22 Q4: R6's stops equal check 22's apart from stops 2 (T8) and 4",
    "check 22 Q2 and check 23 S1: R0-04's owner how and pass are check 24's (T9)",
    "check 22 P4: R0-17's owner pass no longer claims the Sandbox card (T9)",
    "check 23 totals: planned 44.65, conditional 1.20, planned_plus_reserve 65.85, margin 7.15, outer 28.95 (T4, T5)",
    "check 23 R3b-08: conditional cleared (T4); S7 (b): R3b-08's prefix carries the always-runs money sentence (T4)",
    "check 23 S2: R6-W17's block (T1, T2, T6), R6's setup, R6-W20's item and record (the record now in R6-W17), "
    "R7-03's step 5b and bar, question 4 (plan and owner) and the owner Q9 list entry are check 24's",
    "check 23 S4: R6-W07's Docker sentence is check 24's (T8)",
]

assert {k: v for k, v in V23_NOW.items() if k != "applied"} == {k: v for k, v in V_B["v4_fix23"].items()
                                                               if k != "applied"}, "check 23's record no longer holds"
assert p["verification"]["v4_fix23"] == V_B["v4_fix23"]  # check 24: fix23's record stays as fix23 wrote it
assert list(p["verification"])[-10:-4] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22", "v4_fix23"]  # check 25-28
# every check of the replayed rounds that no longer holds because of check 23 is a change check 23 made (its applied
# list names it); a plain assert's or a prefix check's tag is mapped to the field it read
W23 = [a_["where"] for a_ in V_B["v4_fix23"]["applied"]]
ASSERT_TAG_WHERE24 = {
    "gen_page.py (O2 route)": "gen_page.py (S8 page[6] route (i) fails)",
    "gen_page.py (Q4 one rule)": "gen_page.py (S8 page[7] CHF 12 rule)",
    "fix22 prefix: items[R0-09].method": "items[R0-09].method",
    "owner coverage.rows[appimage].how": "owner coverage.rows[AppImage].how",
    "fix22 prefix: items[R0-04].method": "items[R0-04].method",
    "fix22 suffix: items[R0-07].method": "items[R0-07].method",
    "fix22: plan.draft_items": "plan.draft_items",
}
GONE_BY_23 = (GONE_START23[len(GONE_START22):] + GONE18_BY_23 + GONE19_BY_23 + GONE20_BY_23 + GONE21_BY_23
              + GONE22_BY_23 + GONE23_IN_23)
assert len(GONE_BY_23) == 20 and set(ASSERT_TAG_WHERE24) <= set(GONE_BY_23)
for tag_ in GONE_BY_23:
    assert ASSERT_TAG_WHERE24.get(tag_, tag_) in W23, tag_
# ---------- check 24: the verification record ----------
T1_T2_T6_CODE = [
    "packages/runtime/src/agent/sdk.ts:630-638 (wt-s4-join, wt-s4-live8join and /home/user/Forerunner read the same): "
    "the subscription run's env is 'const env: Record<string, string | undefined> = {' at :630 with "
    "...claudeCodeEnv(...), CLAUDE_CODE_DISABLE_WEB_FETCH at :635 and withoutClaudeCodeAuth at :637; :1683-1686 keep "
    "HOME, USERPROFILE, HOMEDRIVE and HOMEPATH in CLAUDE_CODE_RUN_ENV (the set starts at :1679): Claude Code writes "
    "%USERPROFILE%\\.claude and .claude.json on the PC. R6-W17's citation (check 23: :629-636, :1679-1686) is "
    "corrected with R5c-23's.",
    "sdk.ts:1729 'const HOST_CLAUDE_ENV = /^(CLAUDE|CCR_)/i;' and :1746 'if (HOST_CLAUDE_ENV.test(k)) continue;': "
    "CLAUDE_CONFIG_DIR cannot keep the files apart (R6-W17's unsure, unchanged).",
    "No model call: the records are Test-Path, Get-ChildItem -Recurse -File and Get-FileHash (names, sizes, sha256), "
    "the copy is one copy command outside C:\\FrTest, and the token scan is R6-W02's findstr /s /m (names only). "
    "The token prefixes searched (sk-ant-, github_pat_) cover the subscription token, whose prefix is sk-ant-.",
]
T4_T5_CODE = [
    "A project made from a folder opens no sandbox: docs/maintainers/sandbox.md:299-300 ('A linked local folder "
    "project opens no sandbox'); packages/runtime/src/session/executor.ts:693-696 (a linked folder's brief has only "
    "'Do not commit, push or open a pull request'; GIT_READ_ONLY_BRIEF_LINE is added at :702 for the others, "
    "defined at :713-714). So gen-site (CAL-4b's tester in Docker Desktop) and hooks-site (CAL-5a in Docker Desktop) "
    "stay app-made on Windows, seeded after one first run as on Linux.",
    "Priced like R3b-08's per project: step P coder 0.059 plus review 0.065 = 0.124, about USD 0.12 a first run "
    "(R3b-08's cost_basis). R6-19 1.15 -> 1.27 (0.8-1.5 -> 0.92-1.62); R6-W09 1.00 -> 1.12 (0.5-1.5 -> 0.62-1.62). "
    "These two first runs are the only model calls this round adds.",
    "R3b-08's conditional cleared: its USD 0.35 moves from conditional_usd to planned_usd; its runs were already "
    "priced (no new call). The needed group is now R5b-05 and R5c-12 (USD 0.65); the never-cut conditional item is "
    "R5b-05 alone, so the page says 'One of them runs only if ...; USD 0.35 of that figure is for it.'",
]
T8_CODE = [
    "windows.options[A].owner_clicks[4] 'Start Docker Desktop (Linux containers, the default).' and "
    "options[C].owner_clicks[2] '... start Docker Desktop': starting Docker is already one of his clicks on both "
    "routes, so a Docker test that fails asks him to start it (or switch it back) and runs again; only the shared "
    "folder or attaching moves route A to route C. Nothing is installed; an absent Docker leaves the Docker items not "
    "tried: " + DOCKER_ITEMS24 + ". No cost change.",
]
T9_CODE = [
    "R1-17: the 3 s run from the daemon's stop log line to the end of the run; the press-to-daemon time keeps check "
    "23's own rule (more than 5 s is a finding), as in its stop-timing paragraph.",
    "Re-read in wt-s4-join (HEAD 037648c9) for check 24; every 80% quote in the plan matches: "
    "packages/runtime/src/session/stop-words.ts:123-133 (lineLimitWords), :148-154 (lineWayOut), :170-172 "
    "(lineSentence), :180-197 (outerLineLogText), :200-202 (lineStatusText); "
    "packages/runtime/src/daemon/task-words.ts:1190-1192 ('Waits: ... is past 80%'); "
    "packages/runtime/src/session/runner.ts:3532-3551, :6222-6234; packages/runtime/src/session/result.ts:488-490.",
    "/tmp/frbench/step4/logs/r0-10-main-checkout-094149.log (head 300fd2d7, 09:41:49Z to 09:42:37Z): line 8 'install "
    "exit 0', lines 16-17 'Test Files 14 passed | 6 skipped (20)' and 'Tests 106 passed | 25 skipped (131)', line 21 "
    "'live exit 0' (R0-10's status unchanged).",
]
LISTS24 = dict(LISTS23)
LISTS24.update({
    "drafts": len(p["draft_items"]),
    "replayed checks that no longer hold": {"fix20 start": GONE_START23, "fix18": GONE18_BY_23,
                                            "fix19": GONE19_BY_23, "fix20": GONE20_BY_23, "fix21": GONE21_BY_23,
                                            "fix22": GONE22_BY_23, "fix23": GONE23_IN_23},
    "first runs added (T5)": {"R6-19": FIRST_RUN24, "R6-W09": FIRST_RUN24},
    "docker items not tried if Docker is absent (T8)": DOCKER_ITEMS24,
    "throwaway profiles named in R7-03 (T9)": SIX24,
    "earlier self-checks changed": EARLIER_CHANGED24,
})
assert LISTS24["drafts"] == 54
V24_NOW = {  # check 25: fix24's record, rebuilt from the same constants
    "decisions": {
        "T1": "R6-W17 takes the .claude before-record immediately before it starts and the after-record right after it "
              "ends; R6-W20 only names the step. R7-03 shows the owner every entry new between the two records, "
              "marks those traced to the check (" + TRACE24 + "), removes those only with his yes in that list and "
              "nothing else; its bar: the owner saw the list, only entries he agreed to are gone, every other entry "
              "is untouched. Questions 4 and 9 (plan and owner) say the same.",
        "T2": "No copy of .claude.json in C:\\FrTest: the record keeps only its sha256 and size in C:\\FrTest\\logs; one "
              "copy is made as " + CLAUDE_COPY24 + ", never opened, printed or sent; R7-03 tells him where it is and "
              "that he deletes it when he has decided (or the session with his yes). Route A's risks keep 'no key "
              "file is put in a shared folder' true. R6's setup says the same.",
        "T3": "Owner Q4's why, owner Q9's .claude line and the page's Windows intro say: '" + DECIDE24 + "' Owner Q9's "
              "question and the Windows intro add '" + EXCEPT24 + "' to 'each has an undo'; R6-W20's owner pass too.",
        "T4": "R3b-08 always runs: conditional cleared, 'Fallback' and '(fallback)' gone from its feature and area, it "
              "runs for watch-check-c and gen-site (and hooks-site when R4-02 uses an app-made project). USD 0.35 "
              "moves from conditional to planned: totals_note, the page's 'only if needed' allowance, the never-cut "
              "sentence ('One of them ...; USD 0.35 of that figure is for it.'), Run 5's header and revise-summary "
              "changes[9] follow (t4_t5_code).",
        "T5": "R6-19 (gen-site) and R6-W09 (hooks-site) keep app-made projects (a folder project opens no sandbox) "
              "and each says: first a one-line coder task with a Light review in the new Windows project, then the "
              "given files copied from C:\\FrTest\\seed\\<project>\\ and checked by fingerprint (certutil). Each first "
              "run, about USD 0.12, is added to the item's cost: planned 44.65, conditional 1.20, planned_plus_reserve "
              "65.85, margin 7.15, outer 28.95; R6 7.15 (stop USD 10). No other Windows item seeds an app-made "
              "project (R6-19's step 0 uses a local folder project, C:\\FrTest\\watch-check, which needs no seeding).",
        "T6": "After R6-W17, R6-W02's names-only findstr runs again over C:\\FrTest\\home (and C:\\FrTest\\home2 on "
              "that route), and over .claude and .claude.json, where a file counts if it is new and matches or its "
              "sha256 changed and it matches; names only, never content. R6-W17's bar and owner pass carry it.",
        "T7": "Run 1's summary (owner and plan): '" + REHEARSED24 + "'. R0-04's owner title '" + L004_TITLE24 + "' "
              "(the lead's 15-word title shortened to the 12-word limit) and its feature match.",
        "T8": "A failing docker test never moves the Windows run to route C: route A's go/no-go asks the owner to "
              "start Docker Desktop (or switch it back to Linux containers) and runs (4) again; route C only if the "
              "shared folder or attaching fails. If Docker is absent, the run stays on its route, nothing is "
              "installed and the Docker items are not tried. Route C's go/no-go applies the same rule. R6-W07, "
              "R6-W08, R6's stop 2, question 1's default (plan and owner), the owner's route texts, "
              "windows.recommendation, never_cut[5], a new known limit and the page's never-cut Windows line agree "
              "(t8_code). No cost change.",
        "T9": "R5c-23 names /home/frp/.claude, /home/frp/.claude.json and /tmp/claude-30033 with sdk.ts:630-638 and "
              ":1683-1686; R7-03's step 2 and bar name the six throwaway profiles; R6-W07's feature, bar and owner "
              "lines say each state shown (not missing: Docker is installed on the PC); R1-17's bar says where its "
              "3 s is measured; R6-W16b's owner pass says '(if the check was started again, the new task's)'; R0-03 "
              "and R0-11 start 'Part done:'; R0-17 no longer claims the Sandbox card (R0-07 reads it); R0-04's how "
              "names the first pass's refused sign-in placeholder. The 80% quotes re-read: unchanged (t9_code).",
    },
    "t1_t2_t6_code": T1_T2_T6_CODE, "t4_t5_code": T4_T5_CODE, "t8_code": T8_CODE, "t9_code": T9_CODE,
    "lists": LISTS24,
    "deviations": [
        "T7: R0-04's owner title is 'A free rehearsal of every step the stand-in can do, before spending' (12 words): "
        "the lead's wording has 15 and owner titles are at most 12.",
        "T9 plan[8]: R1-17's owner pass is unchanged (35 words already); the plan bar carries where the 3 s is "
        "measured.",
        "T9 page[8]: R0-04's how is the lead's sentence after 'Done: every step the stand-in can do passed.' (35 "
        "words); 'no key or sign-in was saved' moved to its pass ('pass two saved no key or sign-in').",
        "T1/T9: R6-W17's own citation (check 23: sdk.ts:629-636, :1679-1686) is corrected to :630-638 and :1683-1686 "
        "too.",
        "T8: 'the totals' not-tried lists' is read as totals.never_cut[5] and a new totals.known_limits entry; "
        "totals.fallback_if_asked (the Linux fr-4c fallback) names no Docker item and is unchanged; the 'fallback' "
        "text changed is windows.recommendation's route C.",
        "T5: R6's usd_range stays 4.8-8 (hand-set): 7.15 plus the optional 0.50 stays inside it; R6's hours stay 6.",
        "T1: R7-03's owner lines are unchanged: its pass is already 35 words and check 23 keeps '.claude' out of "
        "them; the page's Q4, Q9 and Windows intro say it to the owner.",
    ],
    "applied": applied[:],
    "totals": "planned 44.65 (44.06 + 0.35 + 2 x 0.12), conditional 1.20, optional 3.35, optional_conditional 0.00, "
              "retries 5.00, planned_plus_reserve 65.85 (under USD 73), margin 7.15, outer 28.95; never-cut USD 24.55 "
              "(47 ids); R6 7.15 (items 7.15, optional 0.50, stop USD 10.00); every other run unchanged. Hours 59.25 "
              "(runs 44.75, fixes 14.5). Drafts 54; coverage counts and by_area unchanged. Only T5's two first runs "
              "add model calls (t4_t5_code).",
    "not_done_here": [
        "R3b-08's method still cites executor.ts:697-699 for the folder brief (check 23's words); the lines are "
        ":693-696 in wt-s4-join (T5's new paragraphs cite those).",
        "The history in the verification records (v4_fix18 to v4_fix23) keeps the older words as they were written.",
    ],
}
EARLIER_CHANGED25 = [  # check 25: the earlier self-checks changed, each because U1-U5 replace what it pinned
    "start: the verification keys end with v4_fix24 (was v4_fix23); totals 44.65/1.20/65.85/7.15/28.95 and R6 7.15 "
    "(fix24's output)",
    "fix24's T1-T9 replayed check-only on fix24's output: known_limits' new last entry read as a suffix (KL_OLD24 is "
    "the list without it)",
    "KEEP snapshots: 'revise changes other' leaves out changes[13] and [23] (U4); 'other runs' leaves out R6's new sixth "
    "stop (U1 c); items_by_option leaves out R6-W17's route C cell (U4)",
    "recompute: no run changes (was R6 6.91 -> 7.15); totals stay check 24's; no note regenerated; overview money "
    "unchanged, no rewrite",
    "check 20-24 records: each record's place in verification moved back by one (v4_fix25 is last); check 24's record "
    "is compared as written (V24_NOW), and its applied list with fix24's own",
    "H6 (check 22): R6-W17's route C cell is 'yes, with the launcher' (was 'yes'; U4)",
    "H7 (check 22): R7-03's how says 'You delete both token settings and may revoke them.' (was 'you delete the two "
    "settings you added for step 4 and may revoke those two tokens'; U5); route A's click 11 is U1's (was the click "
    "read at the start)",
    "I6 (check 14): R7-03's how starts 'Undo step 4; on your PC,' (was 'undo set-up and approved PC changes'; U5)",
    "J4 (check 16): R7-03's how is U5's, still 35 words (was the 'Quit all, ...' line)",
    "L1/Q7/S2/T1 (checks 17-24): R7-03's method is check 24's with step 5b swapped for check 25's end record (was check "
    "23's text rebuilt to check 24's)",
    "M6/Q4 (checks 18, 22): R6 has 6 stops (was 5); the sixth is U1 (c)'s; check 24's T8 comparison of the other "
    "stops leaves it out too, and its 'before' stop 2 is T8's (fix24's output is the start)",
    "S2/T1-T3 (checks 23, 24): the pins on question 9's entry and list, R6-W17's records section, its unsure note, "
    "R6's setup, R6-W20's item and record, R7-03's step 5b and bar, and question 4's why read check 25's texts (U1, "
    "U2); what they check is the same (the records, no copy in C:\\FrTest, removal only with his yes, .claude.json "
    "never put back)",
    "S4/T8 (checks 23, 24): R6-W07's Docker sentence is U4's ('The Docker steps make no model call; the full-review "
    "task does')",
    "S7 (b)/T4 (checks 23, 24): R3b-08's first paragraph cites executor.ts:693-696 (was :697-699; U4 plan[3])",
    "check 23's owner-line words check: R7-03's how may hold '.claude' twice, in U5's words 'in .claude and whether "
    ".claude.json changed' (was: no '.claude' on that card)",
    "T1 (check 24): the after-record is found as 'After-record, taken only after the switch-back' (was 'taken right "
    "after this check ends'); R7-03's step 5b is U2's; the rule pinned on question 4, question 9 and the owner's lines "
    "is 'only the entries that check made, and only if you agree' (was 'only the entries you agree to')",
    "T2 (check 24): C:\\FrTest\\logs\\claude-end.txt is allowed next to the before- and after-records; R7-03's step "
    "5b and bar and R6-W17's records section are check 25's",
    "T3 (check 24): the page's Windows intro is U2's; question 9's list entry is check 25's",
    "T6 (check 24): the scans are step (7), after the switch-back and the after-record; a prefix match under .claude is "
    "information, so 'new and matches, or its sha256 changed and it matches' is gone (was the leak test there; U3 c), "
    "and find-test-token.ps1 follows; R6-W17's bar and owner pass are check 25's",
    "T7 (check 24): R0-04's owner title is U4's 11 words (was T7's longer title)",
    "T8 (check 24): R6-W07's Docker sentence is U4's",
    "T9 owner-words list (check 24): question 9's list entry is check 25's",
    "check 24 T5 cost check: the cost and range each item should have are the start's (was the start plus USD 0.12 for "
    "R6-19 and R6-W09, which fix24's output already holds); no item's cost changes this round",
    "M3 (check 18): R6-W02's home2 sentence ends with the pattern-file search (was the findstr with the two prefixes "
    "on its command line; U3)",
]
assert {k: v for k, v in V24_NOW.items() if k != "applied"} == {k: v for k, v in V_B["v4_fix24"].items()
                                                               if k != "applied"}, "check 24's record no longer holds"
assert p["verification"]["v4_fix24"] == V_B["v4_fix24"]  # check 25: fix24's record stays as fix24 wrote it
assert list(p["verification"])[-10:-3] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22", "v4_fix23",
                                          "v4_fix24"]  # check 26: v4_fix25 follows; check 27: and v4_fix26
# every check of the replayed rounds that no longer holds because of check 24 is a change check 24 made (its applied
# list names it); a plain assert's, an insert's or a suffix check's tag is mapped to the field it read
W24 = [a_["where"] for a_ in V_B["v4_fix24"]["applied"]]
ASSERT_TAG_WHERE25 = {
    "gen_page.py (M7 win_nc_line)": "gen_page.py (T8 win_nc_line)",
    "fix23 insert: owner Q9.list[5]": "owner Q9.list[5]",
    "fix23 suffix: runs[R6].setup": "runs[R6].setup",
}
GONE_BY_24 = (GONE_START24[len(GONE_START23):] + GONE18_BY_24 + GONE19_BY_24 + GONE20_BY_24 + GONE21_BY_24
              + GONE22_BY_24 + GONE23_BY_24 + GONE24_IN_24)
assert len(GONE_BY_24) == 25 and set(ASSERT_TAG_WHERE25) <= set(GONE_BY_24)
for tag_ in GONE_BY_24:
    assert ASSERT_TAG_WHERE25.get(tag_, tag_) in W24, tag_
# ---------- check 25: the verification record ----------
U1_CODE = [
    "Read in wt-s4-join (HEAD 037648c9). packages/billing/src/policy.ts:68 'DEFAULT_CREDENTIAL_POLICY: "
    "CredentialPolicyId = \"subscription_then_wait\"'; :115-125 ruleOf: subscription_then_wait orders subscription, "
    "plan_credits, api_key (SUBSCRIPTION_FIRST, :100-104) and lets all three serve; key_only serves api_key and "
    "plan_credits only (KEY_KINDS, :110); its id is at :22 and its label 'API key only' at :37.",
    "packages/runtime/src/wiring/billing-pick.ts:203-217: a source whose credential the vault does not hold reads "
    "available: false ('no credential ... in the vault'); packages/billing/src/router.ts:265-269: an unavailable source "
    "is skipped and the loop goes on (a stop, :271-293, is what 'then wait' holds). So with only the API key saved the "
    "default rule picks the key; 'API key only' is not needed at set-up. billing-pick.ts:300-312 policyOf reads the "
    "policy at every pick.",
    "billing-pick.ts:778 'const driver = decision.source.kind === \"subscription\" ? \"sdk\" : \"loop\";' and :779-789 "
    "log 'billing source picked' with sourceId, kind, driver, agentId and runner; a real line reads '... INFO  "
    "[billing-pick] billing source picked {\"sourceId\":...,\"kind\":...,\"driver\":...}' "
    "(/tmp/frbench/step4/logs/app-gaps-daemon-shell-20261221T111428Z.log). apps/desktop/src-tauri/src/supervisor.rs:26 "
    "DAEMON_LOG = \"daemon-shell.log\", :43-45 joins it to the logs folder; apps/desktop/src-tauri/src/dirs.rs:143 "
    "logs = <home>/logs, so on the PC C:\\FrTest\\home\\logs\\daemon-shell.log.",
    "Settings: apps/ui/src/pages/CredentialPolicySection.tsx:133 heading 'Which Claude does the work'; "
    "packages/runtime/src/daemon/credential-policy-view.ts:621 'both' needs the subscription and the API key saved, "
    ":656-664 otherwise a single sentence and no menu, :110-125 the one-key sentence 'Only your API key is saved: it "
    "does the work, at a cost per use; ...'; policy.ts:189-193 a change to a higher money rank asks the person's yes "
    "(moneyRank: subscription_then_wait 0, key_only 3). apps/ui/src/pages/SettingsPage.tsx:938-943 claudeHow gives "
    "' (API key)' when only the key is saved.",
    "No removal of a saved Claude credential in the app: SettingsPage.tsx:947-1019 (Accounts and keys) links only to "
    "the setup assistant (:990, :1007); packages/runtime/src/secrets/runner-key-cli.ts:97-104 (fr runner-key remove) "
    "deletes only runnerKeySecretName(...) = 'cloud_runner_vault_key:<id>' (packages/vault/src/runner-unlock.ts:224-229). "
    "The token is removed with cmdkey /delete, with the owner's yes, after Quit and stop.",
    "Vault: packages/vault/src/open.ts:48 prefers the OS keyring, :55-64 KeyringVault, :71-83 the encrypted file vault "
    "fallback; packages/vault/src/keyring.ts:50-61 service 'forerunner-<profile>'; "
    "packages/runtime/src/setup/wizard.ts:44 the token's name 'anthropic_subscription_token'; keyring.ts:148-151 get "
    "reads the entry, :168-170 has = get !== null; packages/runtime/src/setup/routes.ts:140-142 and "
    "billing-pick.ts:800-804 call has() each time, so a deleted entry reads as not saved; keyring.ts:18 and :164-166: "
    "the name list (__index__) that list() reads changes only through the app's own delete (:155-162).",
    "No model call: the switch-back is a Settings choice, cmdkey /list and /delete, a restart and screenshots; the "
    "log check reads one line; R6-W17's one small task was priced before.",
]
U3_CODE = [
    "Where a saved key lives on Windows: in Windows Credential Manager (KeyringVault, packages/vault/src/open.ts:55-64; "
    "entries under forerunner-<profile>, keyring.ts:50-61), or, if the OS store is unavailable, in the encrypted file "
    "vault (open.ts:71-83; packages/vault/src/file.ts:14-18, one AES-256-GCM ciphertext per entry). No plain match of "
    "the token is expected in any file.",
    "The plan's token-prefix findstr commands were R6-W02's two (the second-profile search and step (4)); R6-W17 "
    "referred to them. Both now read their strings from C:\\FrTest\\logs\\scan-patterns.txt with /l /g:. R5c-23's "
    "Linux log check is not a findstr and is unchanged.",
    "No model call: findstr, and a PowerShell script the owner runs (Read-Host -AsSecureString, Select-String): names "
    "and a count only, the value cleared at the end.",
]
LAUNCHERS25 = ["make-scan-patterns.cmd", "record-before.cmd", "remove-test-token.cmd", "record-after.cmd",
               "find-test-token.ps1", "record-end.cmd"]
LISTS25 = dict(LISTS24)
LISTS25.update({
    "drafts": len(p["draft_items"]),
    "replayed checks that no longer hold": {"fix20 start": GONE_START24, "fix18": GONE18_BY_24,
                                            "fix19": GONE19_BY_24, "fix20": GONE20_BY_24, "fix21": GONE21_BY_24,
                                            "fix22": GONE22_BY_24, "fix23": GONE23_BY_24, "fix24": GONE24_IN_24},
    "route C launchers (U4)": LAUNCHERS25,
    "PC files written (U1-U3)": ["C:\\FrTest\\logs\\scan-patterns.txt", "C:\\FrTest\\logs\\claude-before.txt",
                                 "C:\\FrTest\\logs\\claude-after.txt", "C:\\FrTest\\logs\\token-search.txt",
                                 "C:\\FrTest\\logs\\claude-end.txt"],
    "R6 stops": len(RUNS["R6"]["stops"]),
    "earlier self-checks changed": EARLIER_CHANGED25,
})
assert LISTS25["drafts"] == 54 and LISTS25["R6 stops"] == 6
V25_NOW = {  # check 26: fix25's record, rebuilt from the same constants
    "decisions": {
        "U1": "On Windows the subscription is used only inside R6-W17. Route A's click 11 says to paste the token only "
              "when the session says R6-W17 is next, and route C's new click 6 says the same; until then the test "
              "profile holds only the API key, which the default rule uses (u1_code). R6-W17's order: before-record; "
              "he pastes the token; 'Which Claude does the work' set to 'Subscription first, then wait' and read "
              "back; one small task; switch-back ('API key only' chosen while both are saved and read back, then the "
              "token's Credential Manager entry deleted with his yes after Quit and stop, the app started again, "
              "'Claude: connected (API key)' and the one-key sentence read back); after-record; scans. The first paid "
              "Windows task after it must show \"kind\":\"api_key\" and \"driver\":\"loop\" in daemon-shell.log, "
              "else R6 stops and he is asked (R6's sixth stop). R6-W17's bar carries the lead's sentence; R6-W20's list, "
              "R6's setup, question 4 (plan and owner), the page's R6-W17 card and route A's clicks name the "
              "switch-back. No new money: the paid Windows items after R6-W17 were already priced as API-key runs.",
        "U2": "R7-03 takes an end record (C:\\FrTest\\logs\\claude-end.txt, the after-record's command) and lists "
              "every .claude entry new or changed since the before-record, with .claude.json's sha256 and size; the "
              "entries traced to the check (" + TRACE24 + ") are marked, only those can be removed and only with his "
              "yes; the others are listed as 'yours, not touched'. Owner question 4, the owner Q9 list, plan "
              "question 9 and the page's Windows intro say 'remove only the entries that check made, and only if you "
              "agree'.",
        "U3": "Every token-prefix findstr (R6-W02's two; R6-W17's) reads its strings from "
              "C:\\FrTest\\logs\\scan-patterns.txt with /l /g:, written once by make-scan-patterns.cmd from two halves "
              "of each prefix. In C:\\FrTest\\home and home2 the prefix scan is the leak test; under .claude and "
              ".claude.json its matches are information ('yours'). After the switch-back the owner runs "
              "find-test-token.ps1 (hidden prompt, the exact value, names and a count only, the value cleared); the "
              "bar expects 0 files, because the app keeps saved keys in Credential Manager or encrypted (u3_code). "
              "No model call.",
        "U4": "items_by_option R6-W17 route C 'yes, with the launcher'; route C's new click 6 names the launchers ("
              + ", ".join(LAUNCHERS25) + "); R3b-08 cites executor.ts:693-696; R1-17's owner pass says '3 seconds "
              "once the app has the request'; revise changes[13] 'R1 lines 1-28 run on the installed fix build "
              "037648c9' and changes[23] 'runs 44.75 + fixes 14.5' (the live hours_runs is 44.75); R0-04's owner "
              "title '" + L004_TITLE25 + "' (11 words); plan.v4.md is regenerated by gen_v4_md.py; the page's "
              "never-cut line says '" + NC_LINE25 + "'; R6-W07: 'The Docker steps make no model call; the "
              "full-review task does.'",
        "U5": "The page's R7-03 card: how '" + L703_HOW25 + "' (35 words); pass '" + L703_PASS25 + "' (35 words).",
    },
    "u1_code": U1_CODE, "u3_code": U3_CODE,
    "lists": LISTS25,
    "deviations": [
        "U1 (b): 'API key only' is chosen before the token is removed, not after: the 'Which Claude does the work' "
        "menu shows only while both credentials are saved (credential-policy-view.ts:621, :656-664); after the "
        "removal the section shows the one-key sentence, which is read back with 'Claude: connected (API key)'.",
        "U1 (b): the token cannot be removed in Settings -> Accounts and keys: the app has no button or command for it "
        "(u1_code). With the owner's yes the session deletes exactly the forerunner-step4 entry for "
        "anthropic_subscription_token with cmdkey /delete after Quit and stop and starts the app again (route C: "
        "remove-test-token.cmd); the missing removal is a finding for the fix phase. fr status may still list the "
        "name (R6-W17's unsure).",
        "U1 (c): R6 gets a sixth stop (the subscription route after R6-W17) and R6's setup says the subscription is "
        "used only inside R6-W17.",
        "U1 (a): route C had no click that mentioned the subscription token; its new click 6 names the launchers and "
        "says to paste the token only on that check's page.",
        "U2: the page's Windows intro had no 'remove only the entries you agree to'; the U2 sentence is added before "
        "the .claude.json sentence.",
        "U3: make-scan-patterns.cmd is used on both routes (route A: the session puts it in C:\\FrTest and runs it), "
        "before R6-W02's step (4).",
        "U5: R7-03's owner how and pass hold the lead's words within 35 words: the how says 'Undo step 4' for 'Quit "
        "all, delete test profiles and keys, undo set-up and approved PC changes, scan for secrets, reinstall your "
        "build', drops 'the' before 'new entries', says 'the subscription check' for 'that check' (the card has no "
        "earlier check to point to) and 'both token settings ... may revoke them' for the longer phrase; the pass "
        "leaves out 'set-up files undone without rewriting history' and 'your projects and voice folder as before'. "
        "The plan's R7-03 method and bar keep all of them.",
        "U4 plan[4]: R1-17's owner pass keeps the lead's first sentence; the rest is shortened to fit 35 words "
        "(\"'Stop after this task': counts match Tasks. 'Stop all' blocks Start; Continue resumes.\"), leaving out "
        "\"until 'Allow sessions again'\", which its how and the plan bar keep.",
    ],
    "applied": applied[:],
    "totals": "unchanged: planned 44.65, conditional 1.20, optional 3.35, optional_conditional 0.00, retries 5.00, "
              "planned_plus_reserve 65.85 (under USD 73), margin 7.15, outer 28.95; never-cut USD 24.55 (47 ids); R6 "
              "7.15 (items 7.15, optional 0.50, stop USD 10.00); every run unchanged. Hours 59.25 (runs 44.75, fixes "
              "14.5). Drafts 54; coverage counts and by_area unchanged. U1-U5 add no model call (u1_code, u3_code).",
    "not_done_here": [
        "The Windows target name cmdkey shows for the token's entry is not checked against the keyring library's docs; "
        "R6-W17 names the entry by service and account (forerunner-step4, anthropic_subscription_token) and lists the "
        "names before deleting.",
        "The history in the verification records (v4_fix18 to v4_fix24) keeps the older words as they were written.",
    ],
}
EARLIER_CHANGED26 = [  # check 26: the earlier self-checks changed, each because V1-V6 replace what it pinned
    "start: the verification keys end with v4_fix25 (was v4_fix24); totals 44.65/1.20/65.85/7.15/28.95 and R6 7.15 "
    "(fix25's output, the same figures)",
    "fix25's U1-U5 replayed check-only on fix25's output: R6's old stops and route C's old clicks are rebuilt from the "
    "current lists (R6_STOPS_OLD25 without its last stop, C_CLICKS_OLD25 from clicks 1-5 and 7), and R6-W02's tail is "
    "read with the pattern paragraph after it",
    "KEEP snapshots: items_by_option leaves out R7-03's route C cell (V5); 'plain-runs other' leaves out the new "
    "card_note key (V6)",
    "recompute: no run changes and no figure is regenerated (as in check 25)",
    "check 20-25 records: each record's place in verification moved back by one (v4_fix26 is last); check 25's record "
    "is compared as written (V25_NOW), and its applied list with fix25's own",
    "E4-E12 (checks 10, 11): R7-03's items_by_option cells are ('yes', 'yes, with the launcher', 'excluded (hard "
    "rules)'): route C's cell is V5's",
    "H6/H7 and U1 (a): route A's click 11 is CLICK11_26 (V4's second paste, V5's 'its task (or its second task ...)'); "
    "U1 (b): R6-W17's step (5) starts '(5) Switch-back, right after that task (or its second task, if Git was "
    "missing):'",
    "owner word limits (the owner-files loop and the four loops over every owner line, checks 18-25): 45 words for "
    "R7-03's how and pass, 35 for every other line (lim26; V5 page[6]); U5's limit list: R7-03 pass 45",
    "J4: R703_NEW is check 25's R7-03 method (it already holds U2's step 5b), and V1-V6 leave that method as it is",
    "L1 and U1 (c): R6's sixth stop is R6_STOP5_26 (V1's profile in use and newest line, V3's yes and no); Q4 (check "
    "22): the replayed fix22's 'before' stops come from fix25's output, which already has a sixth stop, so both sides "
    "leave stops 2, 4 and 5 out",
    "S2 (check 23/24): question 9's owner list has one entry more (V5's token entry at index 6); R6's setup ends with "
    "check 25's sentence as V1 changes it (R6_SETUP26); R6-W20's entry ends with W20_TOKEN26 (V1); the owner's "
    "question 4 ends with PQ4_SWITCH26 (V3, V4, V5)",
    "S1/S2/T3 (checks 23-25): R6-W17's Claude Code block is read as V1-V6 leave it (W17_CC26: steps (4), (5), (7), "
    "(8), the launcher list and check-route.cmd)",
    "T6 and U1 (e) (checks 24, 25): R6-W17's bar ends with W17_BAR_ADD26 and holds LEAD_BAR26 ('the test profile in "
    "use ... the newest 'billing source picked' line written after the switch-back ...'); the method's 'So after the "
    "check' sentence holds LEAD_BAR26; the owner's pass is L17_PASS26 ('next task uses it'); R6-W20's token entry, "
    "question 4 (plan Q4_KEPT26, owner PQ4_SWITCH26), click 11 ('the test profile in use') and R6's setup "
    "(R6_SETUP_NOW26) are check 26's",
    "T8 (check 24): totals.known_limits has 6 lines; check 24's Docker line is the fifth and V6's line the sixth",
    "U3 (check 25) and M3 (check 18): every names-only token findstr starts with SCAN26 ('findstr /s /i /m /l "
    "/g:...', V5 plan[3]); R6-W02 ends with W02_PATTERNS26 (its why for /i) and its home2 sentence holds W02_A26",
    "U5 (check 25): the R7-03 card's pass is L703_PASS26 (44 words; ends 'you saw the list; only agreed entries are "
    "gone, the rest untouched.'); the plain-words list checks check 26's owner texts (CLICK11_26, C_LAUNCH26, "
    "PQ4_SWITCH26, L17_HOW26, L17_PASS26, L703_PASS26)",
    "M11 (check 18): the 'plain-runs other' snapshot is compared without the new card_note key (V6)",
]
assert {k: v for k, v in V25_NOW.items() if k != "applied"} == {k: v for k, v in V_B["v4_fix25"].items()
                                                               if k != "applied"}, "check 25's record no longer holds"
assert p["verification"]["v4_fix25"] == V_B["v4_fix25"]  # check 26: fix25's record stays as fix25 wrote it
assert list(p["verification"])[-10:-2] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22", "v4_fix23",
                                          "v4_fix24", "v4_fix25"]  # check 27: v4_fix26 follows
# every check of the replayed rounds that no longer holds because of check 25 is a change check 25 made (its applied
# list names it); a tag whose name differs is mapped to the field check 25 wrote
W25 = [a_["where"] for a_ in V_B["v4_fix25"]["applied"]]
ASSERT_TAG_WHERE26 = {
    "gen_page.py (T3 Windows intro)": "gen_page.py (U2 Windows intro)",
}
GONE_BY_25 = (GONE_START25[len(GONE_START24):] + GONE18_BY_25 + GONE19_BY_25 + GONE20_BY_25 + GONE21_BY_25
              + GONE22_BY_25 + GONE23_BY_25 + GONE24_BY_25 + GONE25_IN_25)
assert len(GONE_BY_25) == 18 and set(ASSERT_TAG_WHERE26) <= set(GONE_BY_25)
for tag_ in GONE_BY_25:
    assert ASSERT_TAG_WHERE26.get(tag_, tag_) in W25, tag_
# ---------- check 26: the verification record ----------
V1_CODE = [
    "Read in wt-s4-join (HEAD 037648c9). packages/vault/src/keyring.ts:17 DEFAULT_KEYRING_SERVICE = \"forerunner\", "
    ":50-61 keyringServiceName gives 'forerunner-<profile>'; packages/vault/src/open.ts:44-66 openVault prefers the "
    "keyring and opens KeyringVault with the profile; packages/runtime/src/daemon/compose.ts:2022 'openVault({ profile: "
    "config?.profile ?? \"default\", env })': the daemon opens the vault of its home's profile. So C:\\FrTest\\home "
    "(profile step4) keeps the token under forerunner-step4 and C:\\FrTest\\home2 (its config names step4b, R6-W16b's "
    "method) under forerunner-step4b; packages/runtime/src/setup/wizard.ts:44 the entry's name "
    "anthropic_subscription_token.",
    "apps/desktop/src-tauri/src/dirs.rs:138-146: with FORERUNNER_HOME set, that folder is the root and logs = "
    "root.join(\"logs\") (:143); apps/desktop/src-tauri/src/supervisor.rs:26 DAEMON_LOG = \"daemon-shell.log\", "
    ":43-44 joins it to the logs folder; so the log of the profile in use is C:\\FrTest\\home\\logs\\daemon-shell.log "
    "or C:\\FrTest\\home2\\logs\\daemon-shell.log. supervisor.rs:47-49, :64: every daemon start appends to the log, "
    "and above 5 MB it is rotated before the next start (one older file, daemon-shell.log.1), so the lines after the "
    "switch-back are in daemon-shell.log.",
    "packages/runtime/src/wiring/billing-pick.ts:778-789: driver 'sdk' for a subscription source, else 'loop'; "
    "'billing source picked' is logged at info with kind and driver (a read for a figure logs at debug, :788). A "
    "real line starts with its UTC time ('2026-12-21T10:49:32.063Z INFO  [billing-...', "
    "/tmp/frbench/step4/logs/app-gaps-daemon-shell-20261221T111428Z.log; only the time and the field names were "
    "read), so 'written after the switch-back' is read by comparing that time with the time written to "
    "C:\\FrTest\\logs\\switch-back-time.txt right after the removal.",
    "R6-W03's no-Git instance uses its own home, C:\\FrTest\\nogit-home, whose config names step4nogit, so its vault "
    "holds neither the API key nor the token of the profile in use; R6-W17's second run therefore keeps the profile "
    "in use (its FORERUNNER_HOME) and changes only PATH.",
    "No model call: the second run is the one R6-W17 already had (priced before); the time mark, check-route.cmd and "
    "the log read are file reads.",
]
V5_CODE = [
    "packages/runtime/src/daemon/credential-policy-view.ts:621 'both' needs the subscription and the API key saved; "
    ":656-664 otherwise one sentence and no menu (apps/ui/src/pages/CredentialPolicySection.tsx:142-152 shows that "
    "sentence, :153 on the menu): so 'API key only' is chosen while both are saved, and after the removal Settings shows the "
    "one-key sentence and 'Claude: connected (API key)' (apps/ui/src/pages/SettingsPage.tsx:938-943).",
    "findstr: with several literal search strings of different lengths and a case-sensitive search, matches can be "
    "missed; /i avoids it. The two prefixes in scan-patterns.txt have 7 and 11 characters.",
]
V6_CODE = [
    "apps/ui/src/pages/SettingsPage.tsx:947-1019 (Settings -> Basics -> Accounts and keys): 'Claude: connected ...' "
    "and links to the setup assistant (/setup) only; no remove button.",
    "packages/runtime/src/secrets/runner-key-cli.ts:97-104: 'fr runner-key remove' deletes runnerKeySecretName(...) "
    "only (a cloud runner vault key). A search of packages/runtime/src and apps/desktop/src-tauri/src finds no other "
    "vault delete (packages/runtime/src/secrets/resolver.ts:92-94 forwards one, and nothing calls it for a Claude "
    "credential); the daemon's only DELETE route is /memory/lessons/:id (packages/runtime/src/daemon/server.ts:4084).",
    "No model call: the finding, the known limit and the card note are words.",
]
LISTS26 = dict(LISTS25)
LISTS26.update({
    "drafts": len(p["draft_items"]),
    "replayed checks that no longer hold": {"fix20 start": GONE_START25, "fix18": GONE18_BY_25,
                                            "fix19": GONE19_BY_25, "fix20": GONE20_BY_25, "fix21": GONE21_BY_25,
                                            "fix22": GONE22_BY_25, "fix23": GONE23_BY_25, "fix24": GONE24_BY_25,
                                            "fix25": GONE25_IN_25},
    "route C launchers (V2)": LAUNCHERS26,
    "PC files written (U1-U3, V1)": LISTS25["PC files written (U1-U3)"] + [MARK26],
    "R6 stops": len(RUNS["R6"]["stops"]),
    "owner word limits raised (V5 page[6])": {"R7-03 how": 45, "R7-03 pass": 45},
    "card notes (V6)": sorted(pr["card_note"]),
    "earlier self-checks changed": EARLIER_CHANGED26,
})
del LISTS26["route C launchers (U4)"], LISTS26["PC files written (U1-U3)"]
assert LISTS26["drafts"] == 54 and LISTS26["R6 stops"] == 6
V26_NOW = {  # check 27: fix26's record, rebuilt from the same constants
    "decisions": {
        "V1": "R6-W17 names the test profile in use wherever it removes the token or reads the log: forerunner-step4 "
              "with C:\\FrTest\\home\\logs\\daemon-shell.log, or, on R6-W16b's yes route, forerunner-step4b with "
              "C:\\FrTest\\home2\\logs\\daemon-shell.log (v1_code): steps (5) and (8), the bar, R6-W20's token entry, "
              "R6's sixth stop, question 4's why and the owner's R6-W17 card. Step (4)'s second run without Git keeps "
              "that profile's FORERUNNER_HOME and changes only PATH (not nogit-home or step4nogit). Step (8) reads "
              "only the newest 'billing source picked' line written after the switch-back: the removal's time is "
              "written to " + MARK26 + " and older lines do not count.",
        "V2": "Route C gets check-route.cmd: it reads the newest 'billing source picked' line written after that "
              "time in %FORERUNNER_HOME%\\logs\\daemon-shell.log and prints only " + OK26 + " or " + STOP26 + " "
              "(STOP too if there is no such line). Route C's click 6 runs it right after the first paid task after "
              "the subscription check and stops there on STOP, or if 'Claude: connected (API key)' and the one-key "
              "sentence were not seen; R6-W17's launcher list names it ((8)).",
        "V3": "R6's sixth stop and the owner's question 4 say what his answer means. Yes: the token is removed again, "
              "the app restarted, the next paid task's line checked again, and only then the remaining paid Windows "
              "checks go on. No: they are reported as not tried. Either way the free Windows checks and R7-03 run.",
        "V4": "Route A's click 11 adds the lead's sentence ('After the switch-back, right-click "
              "C:\\FrTest\\logs\\find-test-token.ps1 -> Run with PowerShell and paste the same token into its hidden "
              "prompt; it prints only file names and a count.'); question 4 (plan and owner) and the R6-W17 card "
              "note mention the second paste; R6-W17 says the session puts find-test-token.ps1 in C:\\FrTest\\logs on "
              "route A, as it does make-scan-patterns.cmd.",
        "V5": "The owner's R6-W17 card in the app's order ('API key only' chosen while both are saved, then the token "
              "removed; v5_code): how '" + L17_HOW26 + "'; pass '" + L17_PASS26 + "'. Every findstr prefix scan has "
              "/i (R6-W02's two, R6-W17's two); R6-W02 says why once. Question 9's PC-change list (owner and plan) "
              "names '" + Q9_TOKEN26 + "'. items_by_option R7-03 route C 'yes, with the launcher'. Question 4, route "
              "A's click 11 and route C's click 6 say 'right after its task (or its second task, if Git was "
              "missing)'. The R7-03 card's pass '" + L703_PASS26 + "' (" + str(words(L703_PASS26)) + " words; its "
              "how and pass may have 45 words, this card only).",
        "V6": "The app has no way to remove a saved Claude credential (v6_code). R6-W17 records it as a finding for "
              "the fix phase (step (5) and its evidence; the token is removed with cmdkey because of it), "
              "totals.known_limits gets one line, and the page's R6-W17 card note says: '" + CARD_NOTE26 + "'",
    },
    "v1_code": V1_CODE, "v5_code": V5_CODE, "v6_code": V6_CODE,
    "lists": LISTS26,
    "deviations": [
        "V5 plan[2], page[7]: the lead's pass sentence has 39 words and the card also keeps its first sentence, so "
        "the owner pass reads '" + L17_PASS26 + "' (35 words, the limit): the same order and facts in fewer words; "
        "'and how to get it' is left to the plan bar, which keeps it.",
        "V5 page[3]: the owner's question 9 entry is put after the .claude entry (index 6), so the entries earlier "
        "checks pin keep their places; the plan's question 9 names the token after the .claude part.",
        "V6, V4: the card note is a new owner/plain-runs.json key, card_note, which gen_page.py shows under the "
        "R6-W17 card (one <p class=\"cnote\">); it carries the lead's sentence, the second paste and what 'the test "
        "profile in use' means.",
        "V2: check-route.cmd also prints STOP when no line after the switch-back exists (fails safe); the time it "
        "reads is written by remove-test-token.cmd (route C) or the session (route A) right after the removal.",
        "V3: 'the page next to Q4' is read as the owner's question 4 text (plain-questions Q4.why), which the page "
        "shows under question 4; R6's sixth stop says the same in the plan.",
        "V5 page[6]: R7-03's card pass keeps every earlier card promise and the two the lead named, in 44 words; the "
        "bar's other promises (the forerunner-default names unchanged, FORERUNNER_HOME gone, 10 GB free, "
        ".claude.json not put back) stay in the plan bar, and the card's how says whether .claude.json changed.",
    ],
    "applied": applied[:],
    "totals": "unchanged: planned 44.65, conditional 1.20, optional 3.35, optional_conditional 0.00, retries 5.00, "
              "planned_plus_reserve 65.85 (under USD 73), margin 7.15, outer 28.95; never-cut USD 24.55 (47 ids); R6 "
              "7.15 (items 7.15, optional 0.50, stop USD 10.00); every run unchanged. Hours 59.25 (runs 44.75, fixes "
              "14.5). Drafts 54; coverage counts and by_area unchanged. V1-V6 add no model call (v1_code, v6_code).",
    "not_done_here": [
        "Route C's launcher for R6-W17's second run without Git is not named (the checklist pack has it, as for "
        "R6-W03's no-Git start); route C's click 6 names the subscription check's launchers only.",
        "The history in the verification records (v4_fix18 to v4_fix25) keeps the older words as they were written.",
    ],
}
EARLIER_CHANGED27 = [  # check 27: the earlier self-checks changed, each because W1-W4 replace what it pinned
    "start: the verification keys end with v4_fix26 (was v4_fix25); totals 44.65/1.20/65.85/7.15/28.95 and R6 7.15 "
    "(fix26's output, the same figures)",
    "fix26's V1-V6 replayed check-only on fix26's output: the start-state reads are rebuilt from the current state "
    "(check 25's Claude Code texts are replaced; question 9's list before V5 is the list without entry 6; the known "
    "limits before V6 are all but the sixth; card_note is compared, not set)",
    "recompute: no run changes and no figure is regenerated (as in checks 25 and 26)",
    "check 20-26 records: each record's place in verification moved back by one (v4_fix27 is last); check 26's record "
    "is compared as written (V26_NOW), and its applied list with fix26's own",
    "the replays' owner word limits: an owner card line whose limit check 26 raised (R7-03's how and pass, 45) is held "
    "to that limit when an earlier round's code re-adds it (lim_fix27), as fix26's own V5 set it",
    "question 9's list: the replayed fix23 reads its 'before' list from fix26's output, which already holds V5's entry, "
    "so the list is 19 long both ways",
    "route A's click 11 (checks 25 and 26, three places): CLICK11_26 -> CLICK11_27 (W4 page[5]: 'Open the setup "
    "assistant', 'Claude subscription', 'Subscription token'); its ending (the second paste) is unchanged",
    "the owner word limits (four loops and the check 26 limit list): lim26 -> lim27 (W2: R0-04's how 70; W3: the seven "
    "stop cards' passes 60; W4: R6-W17's pass 50 and title 18; titles otherwise 12); the cards over 35 words are R0-04, "
    "R1-17, R2-05, R5b-04, R5c-07, R5c-22, R6-W16b, R6-W17 and R7-03 (was R7-03 only); check 26's limit list (R6-W17 "
    "pass 35, R1-17 pass 35) reads 50 and 60",
    "R6-W16b's owner pass (checks 22-24, five places): L16B_PASS24 -> L16B_PASS27 (W3 adds the press-to-app sentence); "
    "the earlier promises are still checked in it",
    "the subscription coverage row (check 25): SUB_ROW_HOW -> SUB_HOW27 (W4 plan[3]), still at most 30 words; the "
    "coverage comparison with the backup allows that one row's how to differ, counts and by_area equal",
    "R0-04's owner how (check 24, three places): L004_HOW24 -> L004_HOW27 (W2), and 'a sign-in placeholder was saved "
    "and Start was refused at no cost' -> 'a sign-in placeholder went to Anthropic and was refused, 0 tokens, 0 cost'",
    "R6-W17's Claude Code block (checks 24-26): W17_CC26, W17_DEL26, W17_LOG26 and CHECK_ROUTE26 -> their check 27 "
    "forms (W1: UTC time and daemon-shell.log.1; W4: step (2)'s buttons, step (4)'s and the list's nogit-inuse.cmd); "
    "the check 26 sentences pinned inside them are still checked in the check 26 texts",
    "R6-W17's owner pass (checks 25, 26): L17_PASS26 -> L17_PASS27, the lead's 48 words (W4 plan[4]); 'next task uses "
    "it' -> 'the next task uses the key'; check 26's order of its phrases is still checked in L17_PASS26",
    "the known limit (check 26, two places): KL_REMOVE26 -> KL_REMOVE27 (W4 plan[5]); the first five limits are "
    "compared with the backup's first five (the backup is fix26's output, which holds six)",
    "R1-17's owner pass (check 25): L117_PASS25 -> L117_PASS27 (W3); 'Stop now' and its 3 seconds still lead",
    "route C's click 6 (check 26): C_LAUNCH26 -> C_LAUNCH27 (W1: the UTC time and daemon-shell.log.1; W4: "
    "nogit-inuse.cmd, 'API key only' before remove-test-token.cmd); the check 26 sentences are still checked in "
    "C_LAUNCH26",
    "the card note (check 26): CARD_NOTE26 -> CARD_NOTE27 (W4 page[4]: 'the second Windows test profile')",
    "R6-W17's step list in the session's order (check 25): step (2) reads as W4 page[5] wrote it ('Open the setup "
    "assistant')",
]
assert {k: v for k, v in V26_NOW.items() if k != "applied"} == {k: v for k, v in V_B["v4_fix26"].items()
                                                               if k != "applied"}, "check 26's record no longer holds"
assert p["verification"]["v4_fix26"] == V_B["v4_fix26"]  # check 27: fix26's record stays as fix26 wrote it
assert list(p["verification"])[-10:-1] == ["v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21", "v4_fix22", "v4_fix23",
                                          "v4_fix24", "v4_fix25", "v4_fix26"]  # check 28: v4_fix27 follows
# every check of the replayed rounds that no longer holds because of check 26 is a change check 26 made (its applied
# list names it); a plain assert's tag, or a tag whose name differs, is mapped to the field check 26 wrote
W26 = [a_["where"] for a_ in V_B["v4_fix26"]["applied"]]
ASSERT_TAG_WHERE27 = {
    "fix24 assert: len(KL_OLD24) == 4": "totals.known_limits",
    "runs[R6].stops": "runs[R6].stops[5]",
    'fix25 assert: I["R6-W02"]["method"].endswith(W02_TAIL25)': "items[R6-W02].method",
    "windows.options[C].owner_clicks": "windows.options[C].owner_clicks[5]",
}
GONE_BY_26 = (GONE_START26[len(GONE_START25):] + GONE18_BY_26 + GONE19_BY_26 + GONE20_BY_26 + GONE21_BY_26
              + GONE22_BY_26 + GONE23_BY_26 + GONE24_BY_26 + GONE25_BY_26 + GONE26_IN_26)
assert len(GONE_BY_26) == 20 and set(ASSERT_TAG_WHERE27) <= set(GONE_BY_26)
for tag_ in GONE_BY_26:
    assert ASSERT_TAG_WHERE27.get(tag_, tag_) in W26, tag_
# ---------- check 27: the verification record ----------
W1_CODE = [
    "Read in wt-s4-join (HEAD 037648c9). packages/platform/src/log.ts:133 'ts: new Date().toISOString()': a UTC time "
    "in ISO form with three decimals and a Z; :163 defaultConsoleSink 'const line = `${rec.ts} "
    "${rec.level.toUpperCase().padEnd(5)} [${rec.scope}] ...': every daemon log line starts with that time. A real "
    "line starts '" + TS_EX27 + " INFO  [billing-pick] billing source picked {' "
    "(/tmp/frbench/step4/logs/app-rehearsal-daemon-shell-20261221T100416Z.log:40; only the time and the field names "
    "were read).",
    "The lead's PowerShell form " + PS_UTC27 + " writes the same form, so switch-back-time.txt and a line's first "
    "field are compared as text, and for two such strings string order is time order. cmd's %DATE% %TIME% and a plain "
    "Get-Date give the PC's local time (one hour ahead of UTC in December on a Swiss PC), which would make every new "
    "line look older for about an hour and check-route.cmd print STOP.",
    "apps/desktop/src-tauri/src/supervisor.rs:47-49 DAEMON_LOG_MAX_BYTES (5 MB, 'rotated before the next start'); "
    ":51-59 rotated_log_path adds '.1'; :61-82 rotate_log renames daemon-shell.log to daemon-shell.log.1, replacing an "
    "older one, and its comment (:61-63) says a daemon still writing keeps writing to the renamed file; :127 "
    "spawn_daemon rotates before each start; :132-136 the log is opened to append. So a line written after the "
    "switch-back can be in daemon-shell.log.1: step (8) and check-route.cmd read both.",
    "No model call: a time written to a file and a text comparison.",
]
W2_LIST = ("R0-04's method, the list after 'Findings for the fix phase, by name:' up to '. Afterwards', split at '; ' "
           "outside parentheses: %d entries; the card names %d (the held stop presses, the Start dialog covering the "
           "run bar, chat's 'add a task' without a read-back, the Start dialog's CHF 3.00 against CHF 0.50), so '%s "
           "more'. The walk-1 placeholder is a separate finding in the same method ('so the placeholder went to "
           "Anthropic (refused, 0 tokens, 0 cost)')." % (len(R004_FINDINGS27), len(R004_NAMED27), NUM_WORD27))
W4_CODE = [
    "apps/ui/src/pages/SettingsPage.tsx:1022-1024 Accounts and keys links to /setup with 'Open the setup assistant' "
    "(:1023); apps/ui/src/pages/SetupPage.tsx:621 the choice 'Claude subscription' (radio group 'How you pay for "
    "Claude'); :688 the box 'Subscription token' (named 'Replace the subscription token' once one is saved; before "
    "R6-W17 the test profile holds only the API key).",
    "packages/runtime/src/daemon/credential-policy-view.ts:621 'both' needs the subscription and the API key saved, "
    ":654-664 otherwise one sentence and no menu: so route C's click 6 sets 'API key only' first, then runs "
    "remove-test-token.cmd. apps/ui/src/pages/SettingsPage.tsx:936-943 claudeHow gives ' (API key)' when only the key "
    "is saved ('Claude: connected (API key)').",
    "packages/runtime/src/secrets/resolver.ts:92-94 'delete(name: string): Promise<boolean> { return "
    "this.opts.local.delete(name); }' only forwards; the only other vault delete in packages/runtime/src is "
    "packages/runtime/src/secrets/runner-key-cli.ts:104 (fr runner-key remove, cloud runner vault keys only); no "
    "caller deletes a saved Claude credential.",
    "packages/runtime/src/daemon/compose.ts:2022 'const vault = opts.vault ?? (await openVault({ profile: "
    "config?.profile ?? \"default\", env }));'; :2020 is the closing brace of the block before it.",
    "No model call: words, a launcher's name and two citations; R6-W17's second run without Git was priced before.",
]
LISTS27 = dict(LISTS26)
LISTS27.update({
    "drafts": len(p["draft_items"]),
    "replayed checks that no longer hold": {"fix20 start": GONE_START26, "fix18": GONE18_BY_26,
                                            "fix19": GONE19_BY_26, "fix20": GONE20_BY_26, "fix21": GONE21_BY_26,
                                            "fix22": GONE22_BY_26, "fix23": GONE23_BY_26, "fix24": GONE24_BY_26,
                                            "fix25": GONE25_BY_26, "fix26": GONE26_IN_26},
    "route C launchers (W4)": LAUNCHERS27,
    "R6 stops": len(RUNS["R6"]["stops"]),
    "owner word limits raised (W2-W4)": {"%s %s" % k_: v_ for k_, v_ in LIM27.items() if k_ not in LIM26},
    "R0-04 findings (W2)": {"list": "R0-04's method: 'Findings for the fix phase, by name:'",
                            "entries": len(R004_FINDINGS27), "named on the card": len(R004_NAMED27),
                            "more": R004_MORE27},
    "stop cards with the press-to-app rule (W3)": STOP27,
    "earlier self-checks changed": EARLIER_CHANGED27,
})
del LISTS27["route C launchers (V2)"]
assert LISTS27["drafts"] == 54 and LISTS27["R6 stops"] == 6 and len(LISTS27["owner word limits raised (W2-W4)"]) == 10
V27_NOW = {  # check 28: fix27's record, rebuilt from the same constants
    "decisions": {
        "W1": "switch-back-time.txt holds the UTC time in the log's own ISO form, written with PowerShell "
              + PS_UTC27 + " (route A: by the session; route C: by remove-test-token.cmd); the daemon's log lines "
              "start with that form (w1_code), so R6-W17's step (8) and check-route.cmd compare UTC text with UTC "
              "text, and string order is time order. Both read daemon-shell.log and, if it exists, " + LOG1_27
              + ". Said in R6-W17's steps (5) and (8), its check-route.cmd paragraph and route C's click 6.",
        "W2": "R0-04's owner card (also its never-cut copy, the same owner line) names the rehearsal's main faults "
              "and the count of the rest (w2_list): '" + L004_HOW27 + "' (" + str(words(L004_HOW27)) + " words; its "
              "how may have 70, this card only). 'Start was refused' is corrected to the plan's fact.",
        "W3": "R1-17's owner pass adds '" + R117_SENT27 + "'; R2-05, R5b-04, R5c-07, R5c-18, R5c-22 and R6-W16b add '"
              + SHORT27 + "'. Their pass limits rise to 60 words (35 + 25), each for its card only.",
        "W4": "Route C's click 6 gives the app's order (first 'API key only', then remove-test-token.cmd); the "
              "launcher " + NOGIT27 + " (the app without Git on the search path, FORERUNNER_HOME of the profile in "
              "use) is named in R6-W17's step (4), its route C launcher list, route C's click 6 (the page's launcher "
              "list) and this record's route C launchers; the coverage row 'Pay through your Claude subscription' "
              "says '" + SUB_HOW27 + "'; R6-W17's owner pass is the lead's (" + str(words(L17_PASS27)) + " words, "
              "50 for this card) and its title '" + T17_27 + "'; the card note says 'the second Windows test "
              "profile'; route A's click 11 and R6-W17's step (2) name 'Open the setup assistant', 'Claude "
              "subscription' and 'Subscription token' (w4_code); the known limit says 'nothing deletes a saved Claude "
              "credential (resolver.ts:92-94 only forwards a delete, and no caller uses it for one)'; R6-W01 cites "
              "compose.ts:2022.",
    },
    "w1_code": W1_CODE, "w2_list": W2_LIST, "w4_code": W4_CODE,
    "lists": LISTS27,
    "deviations": [
        "W2: the lead's example card text has more than 70 words; the card keeps its facts in " + str(words(L004_HOW27))
        + " ('every stand-in step was walked' for 'every step the stand-in can do was walked', 'Faults to fix:' for "
        "'It found faults that go to the fix phase; the main ones:', 'a fault too, files removed' for 'that is a fault "
        "too and its files were removed'); like the lead's example it says 'was walked', not 'passed'.",
        "W3: R1-17's pass keeps every earlier promise; 'the next Start' becomes 'next Start' so that 34 + 27 words fit "
        "the 60 the lead allows (61 otherwise).",
        "W4 page[5]: route A's click 11 names the buttons without the file:line citations, as every owner click is "
        "plain; R6-W17's step (2) carries them (SettingsPage.tsx:1023, SetupPage.tsx:621, :688), and its opening "
        "paragraph points to step (2).",
        "W4 plan[3]: the coverage row has at most 30 words, so 'with only your subscription token' is left out (the "
        "row names the subscription test profile, and R5c-23's card says it holds only that token); the row has "
        + str(words(SUB_HOW27)) + " words.",
        "W4 page[3]: the lead's R6-W17 title has 18 words; the title limit (12) is 18 for this card only.",
        "W4 plan[5]: R0-13 cited the same wrong line (compose.ts:2020 in its why_at_risk and its first source); it "
        "cites compose.ts:2022 too, so the plan says one thing.",
        "W4 plan[2]: verification.v4_fix26's 'route C launchers (V2)' stays as check 26 wrote it; this record's "
        "'route C launchers (W4)' names nogit-inuse.cmd in its place in the order.",
    ],
    "applied": applied[:],
    "totals": "unchanged: planned 44.65, conditional 1.20, optional 3.35, optional_conditional 0.00, retries 5.00, "
              "planned_plus_reserve 65.85 (under USD 73), margin 7.15, outer 28.95; never-cut USD 24.55 (47 ids); R6 "
              "7.15 (items 7.15, optional 0.50, stop USD 10.00); every run unchanged. Hours 59.25 (runs 44.75, fixes "
              "14.5). Drafts 54; coverage counts and by_area unchanged (the subscription row's how changes, not its "
              "status). W1-W4 add no model call (w1_code, w4_code).",
    "not_done_here": [
        "The launchers themselves (remove-test-token.cmd, check-route.cmd, nogit-inuse.cmd and the others) are "
        "written on the PC by the session or come in the route C pack; the plan describes them, it does not hold "
        "their code.",
        "PowerShell's ':' in the lead's format is the PC's time separator; on a PC whose language uses another one "
        "the form would differ. The plan keeps the lead's exact command; adding [cultureinfo]::InvariantCulture "
        "would rule it out.",
        "The history keeps the older words as they were written, including compose.ts:2020: the first review's "
        "verification.applied[27] and verification.product_findings[10] (a maintainer-doc finding, not shown on the "
        "page), the records v4_fix18 to v4_fix26 and changes_after_review[28].",
    ],
}
raise SystemExit('DEV no xrec28')
# R2-06's and R2-07's paragraphs as they stand now (fix15's checks read them)
PARAS_206 = [x for x in I["R2-06"]["method"].split("\n\n") if x.startswith("Where it runs: on route (i)")]
PARAS_207 = [x for x in I["R2-07"]["method"].split("\n\n") if x.startswith("R2-07 makes no model call")]
assert len(PARAS_206) == 1 and len(PARAS_207) == 1
R206_WHERE, R207_ADD = "\n\n" + PARAS_206[0], "\n\n" + PARAS_207[0]
def basis_now22(x_):  # check 22, Q8: R3a-02, R3a-03 and R3a-06 name the commit, not the branch
    b_ = I0[x_]["cost_basis"]
    return b_.replace(" on merge/s4-live8", " at " + WORK20_SHORT) if x_ in ("R3a-02", "R3a-03", "R3a-06") else b_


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
        assert re.search(r"(answered yes on |Yes \(|message of |done on |installed here on Linux on "
                         r"|fast-forwarded locally on )21 Dec",  # check 21: R0-10's main checkout
                         ctx, re.I), (path, ctx)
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
assert [ID_RE.findall(tr) for tr in FB["trigger"]] == [["R2-05", "R2-04"], ["R0-08"]]  # check 20, O2
assert FB["trigger"][0].startswith("R2-05 (route (ii), " + REH20 + "): ")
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
    (WIN["R7-03"]["A"], WIN["R7-03"]["C"], WIN["R7-03"]["B"]) == ("yes", "yes, with the launcher",
                                                               "excluded (hard rules)")  # check 26: route C (V5)
assert "exactly" not in p["coverage"]["category_legend"]["cuttable only (first cut at rank N)"]
assert "pretend" not in RUNS["R0"]["plain"] and "the free stand-in model" in RUNS["R0"]["plain"]
assert "bench" not in RUNS["R5a"]["name"] + RUNS["R5b"]["name"]
IF_NO = ("If no: the second case still runs, and I record whether the reviewer takes the skill as guidance only; it is "
         "not judged pass or fail.")
assert Q["Q11"]["default"].endswith(IF_NO)
assert RUNS["R0"]["name"] == "Readiness (about one cent of model money)"
assert RUNS["R5c"]["hours"] == 7.0 and RUNS["R6"]["hours"] == 6
assert "ledger" not in p["overview"]["money"] and "bench" not in p["overview"]["money"]
assert list(p["verification"].keys())[-12:] == ["v4_fix16", "v4_fix17", "v4_fix18", "v4_fix19", "v4_fix20", "v4_fix21",
                                                "v4_fix22", "v4_fix23", "v4_fix24", "v4_fix25", "v4_fix26",
                                                "v4_fix27"]  # check 22-27
NOKEY_JSON23 = json.dumps(NOKEY_QUOTE23, ensure_ascii=False)[1:-1]
assert LIVE_JSON.count(NOKEY_JSON23) == 1  # check 23, S8: R0-09 quotes the no-key answer word for word, once
LIVE_JSON_Q23 = LIVE_JSON.replace(NOKEY_JSON23, "")
assert "Anthropic key" not in LIVE_JSON and "own safe" not in LIVE_JSON and "Claude key" not in LIVE_JSON_Q23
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
assert (WIN["R6-W17"]["A"], WIN["R6-W17"]["C"]) == ("yes", "yes, with the launcher") and \
    "only if Q4" not in WIN["R6-W17"]["title"]  # check 25: route C's cell (U4)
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
assert "You delete both token settings and may revoke them." in L["R7-03"]["how"]  # check 25: U5's shorter words
cl_ = p["windows"]["options"][0]["owner_clicks"]
assert len(cl_) == 12 and [int(c.split(".")[0]) for c in cl_] == list(range(1, 13)) and cl_[10] == CLICK11_27  # c26; c27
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
assert L["R7-03"]["how"].startswith("Undo step 4; on your PC,") and words(L["R7-03"]["how"]) <= 35  # check 25: U5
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
    assert words(ln["title"]) <= lim27(x, "title"), (x, ln["title"])  # check 27: 18 for R6-W17's title (W4)
    assert words(ln["how"]) <= lim27(x, "how") and words(ln["pass"]) <= lim27(x, "pass"), \
        (x, words(ln["how"]), words(ln["pass"]))  # check 26: 45 for R7-03's card only (V5 page[6]); check 27: LIM27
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
assert L["R7-03"]["how"] == L703_HOW25 and words(L["R7-03"]["how"]) == 35  # check 25: U5's how
assert R703_NEW.count(R703_PC_ADD25) == 1 and R703_NEW.count(R703_STEP2_24) == 1  # check 26: fix25's text
assert I["R7-03"]["method"] == R703_NEW  # check 26: R703_NEW is check 25's text; V1-V6 leave R7-03's method as it is
# check 17, L1; check 22, Q7; check 23, S2 (step 5b); check 24, T1/T9; check 25: R703_NEW is now check 24's text (step 2
# already names the six throwaway profiles), so only its step 5b is swapped for check 25's (U2)
# J5
assert L["R0-08"]["title"] == "Monthly spending cap: CHF 40, raised to CHF 50 only if needed" and words(L["R0-08"]["title"]) == 12
assert "set to CHF 40 first, raised to CHF 50 only if needed" in I["R0-08"]["feature"]
# J6
assert ("and, if R2-06 runs on fr-4c, its fr-4c part is read once more there right after R2-06 "
        "(totals.fallback_if_asked.runs_anyway).") in I["R2-07"]["method"]
# J7
assert (I["R5c-11"]["status"], L["R5c-11"]["status"], row(R511_ROW)["status"]) == ("draft", "draft", "tested (draft method)")
assert I["R5c-11"]["unsure"] == "Whether the plan of 'shelf-q' has a task that waits for another, or Chat makes one wait."
assert "R5c-11" in p["draft_items"] and len(p["draft_items"]) == 54  # check 22: R0-13 is done (firm); check 23: R0-04 too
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
              W16B_RULE22, "C:\\FrTest\\home2", "forerunner-step4b"):  # check 22: Q4's one rule
    assert have_ in w16b_, have_
assert I["R6-W16b"]["bar"].count(W16B_BAR_RULE22) == 1 and I["R6-W16b"]["bar"].endswith(W16B_BAR_RULE22)  # check 22
R6_STOP22 = R6_STOP18.replace("R6-W16b's raise to CHF 12 cannot be confirmed on the PC: a failed check;",
                              "R6-W16b's raise to CHF 12 (or, by the same rule, its restart's or its reset's raise; "
                              "check 22) cannot be confirmed on the PC: a failed check;", 1)
assert R6_STOP22 != R6_STOP18
assert RUNS["R6"]["stops"][4] == R6_STOP22 and len(RUNS["R6"]["stops"]) == 6  # check 18, M6; check 22, Q4
assert RUNS["R6"]["stops"][5] == R6_STOP5_26  # check 25: U1 (c)'s stop is the sixth; check 26: V1/V3's words
assert "CHF 0.30 for R6-W16b, the first paid item, and CHF 12 from its raise on" in RUNS["R6"]["setup"]
assert "set by R6-W16b's raise" in I["R6-W16"]["method"] and "Step 1 comes before R6-W16b" in I["R6-W02"]["method"]
assert "forerunner-step4b" in I["R6-W20"]["method"] and R703_NEW_2 in I["R7-03"]["method"]
assert "CHF 0.30 for R6-W16b" in p["windows"]["facts"][4] and "CHF 9.60" in p["windows"]["facts"][4]
assert "CHF 0.30" in p["windows"]["options"][0]["owner_clicks"][5]
assert L["R6-W16b"]["how"] == W16B_HOW23 and L["R6-W16b"]["how"].startswith("Cap CHF 0.30: ") and words(L["R6-W16b"]["how"]) <= 35  # check 23, S8
assert W16B_PASS18 == W16B_PASS19 and L["R6-W16b"]["pass"] == L16B_PASS27 and (L["R6-W16b"]["cost_usd"], L["R6-W16b"]["status"]) == (1.0, "draft")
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
    assert NO_80.count(R204_JUDGE19) == 1 and NO_80.replace(R204_JUDGE19, R204_JUDGE20).replace(
        R2X_80_OLD21, R2X_80_NEW21) in I[x]["bar"], x  # O5 (b); check 21, P4
assert NO_80_W16B22 in I["R6-W16b"]["bar"] and NO_80_W16B19 not in I["R6-W16b"]["bar"]  # check 20, O1; check 22, Q4
assert NO_80_W16B not in I["R6-W16b"]["bar"]
for x in ("R2-05", "R2-06"):
    assert R2X_80_NEW21 in I[x]["bar"], x  # check 20, O5 (b); check 21, P4
assert R204_READY in I["R2-04"]["method"] and "with a second task ready when the line is passed" in I["R2-04"]["bar"]
assert I["R2-04"]["cost_usd"] == 0.6 and [I["R2-04"][k] for k in ("cost_usd", "cost_range", "cost_basis")] == KEEP["R2-04 cost"]
assert (ROW80["status"], ROW80["items"], ROW80["must_run"], ROW80["platforms"], ROW80["area"]) == \
    ("tested", ["R0-16", "R2-04", "R6-W16b"], True, "Linux and Windows", "Money and limits")
assert ROW80["how"] == ROW80_HOW21 and words(ROW80["how"]) <= 30  # check 20, O5 (b); check 21, P5
assert "the month's words show only on your PC, and not at all if money runs short" in ROW80["how"]
# L5
assert "If these two money checks run on the money-check profile, an empty one of their own (the expected way), and its " \
    "raise fails" in page_src  # check 18, M10f
assert "without a stop-and-ask" in I["R2-06"]["method"] and "R2-06 is recorded as not tried, without a stop-and-ask" in m205
# L6
assert R205_RAISE_NEW.replace("without a stop-and-ask (R2-06 says so).", "without a stop-and-ask (R2-06 says so)."
                              + R205_RULE22, 1) in m205 and R205_RAISE_OLD not in m205  # check 22, Q4: the one rule
assert LIVE_JSON.count(PUSH_WEB) == 3 and PUSH_WEB in I["R0-06"]["method"] and PUSH_WEB in I["R0-06"]["unsure"]
assert PUSH_WEB in I["R6-22"]["unsure"]
assert L["R4-02"]["how"] == R402_HOW and words(R402_HOW) <= 35 and "question 2" in R402_HOW
for e in FB["not_tried"]:
    if e.get("only_with"):
        assert '"%s"' % ttl(e["item"]) in e["plain"], e
assert REV4_NEW19 in json.dumps(rev["changes"][4]) and REV_FIX["R0-16"]["why"] == REV_R016_WHY_NEW18.replace(
    "is being joined and checked now in R0-17.", "is " + JOINED19 + ".") != REV_R016_WHY_NEW18  # check 19, N7
assert rev == rev_raw
# L7
assert I["R0-10"]["method"].startswith(R010_STATUS21) and I["R3a-02"]["method"].startswith(R3A_GATE20)  # check 21, P1
assert (I["R0-10"]["status"], I["R0-10"]["never_cut"], I["R0-10"]["cost_usd"]) == ("firm", True, 0)
assert "Use the same live-8 file, " + ON_WORK20 + " (R0-10)." in I["R3a-03"]["method"]  # check 20, O4
assert "If the container sandbox cannot run, the fallback below runs." in I["R3a-06"]["method"] \
    and "if live-9 is not built" not in I["R3a-06"]["method"] and "If live-9 is not on the work branch" not in \
    I["R3a-06"]["method"]  # check 20, O4
assert "1eb7b36c" in FIX010["why"] and "fix/s4-live8" not in FIX010["why"] and WORK20 in RUNS["R3a"]["setup"]  # Q8
assert "and joined on the work branch at " + WORK20_SHORT in FIX010["why"]
assert ON_WORK20 in FIX010["why"] and "merge/s4-live8" not in FIX010["why"]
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
assert list(p["verification"])[-11] == "v4_fix17" and list(v17_["decisions"]) == ["L%d" % k for k in range(1, 10)]
assert v17_["l1_code"] == L1_CODE and v17_["l2_code"] == L2_CODE and v17_["l4_code"] == L4_CODE and v17_["l8_code"] == L8_CODE
assert v17_["r6_order"] == {"before": R6_ORDER_OLD, "after": R6_ORDER_NEW}
assert v17_["totals"].startswith("planned 42.22, conditional 1.55")

# ---------- check 18: M1-M11 ----------
OWN_TEXT = json.dumps([cov, own, pq, pr, pf], ensure_ascii=False)
# M1
m204_ = I["R2-04"]["method"]
assert R204_EXTRA19 in m204_ and m204_.index(R204_EXTRA19) < m204_.index("Before the session-budget part (check 20),")
assert R204_EXTRA not in m204_
assert m204_.index("set the project budget to its spend plus CHF 0.10 and Start once more.") < m204_.index(R204_EXTRA19)
for have_ in (W_LOG_P19, W_END_P19, W_BADGE_P, W_ROW_P, "budget-card.ts:572-594, :640-662", "start-gate.ts:374",
              "compose.ts:5581-5586", "compose.ts:2594-2597, :2620", "caps.ts:239-242", "intent.ts:1088-1124",
              "rounded up to the centime", "CHF 0.04", "'80% words not seen'", R204_SESSION19,
              "runner-outer-line.test.ts:291", "docs/user-guide.md:1823-1824", "divided by 0.9", "No model call is made",
              "The words are judged here in both outcomes."):
    assert have_ in m204_, have_
b204_ = I["R2-04"]["bar"]
assert R204_BAR_ADD19 in b204_ and R204_BAR_ADD not in b204_ and "In both outcomes the 80% words are judged here" in b204_
assert "(the method makes sure of it, so the 80% words are judged here)" not in b204_
assert I["R2-04"]["unsure"].endswith("spending is not at 80-99% of it (check 19); a spending below CHF 0.04 leaves them "
                                     "unseen.")
assert (L["R2-04"]["how"], L["R2-04"]["pass"]) == (R204_HOW20, R204_PASS21) and words(R204_HOW20) <= 35 and \
    words(R204_PASS21) <= 35  # check 21, P5
assert "if the spending allows it (at least CHF 0.04), another Start runs nothing, showing the 80% words" in R204_PASS21
for x in ("R2-05", "R2-06", "R6-W16b"):
    assert (R204_JUDGE20 if x == "R6-W16b" else R2X_80_NEW21) in I[x]["bar"] and R204_JUDGE19 not in I[x]["bar"], x
    # check 20, O5 (b); check 21, P4: R2-05 and R2-06 say 'the month's form is judged in R6-W16b'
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
assert W16B_ADD in w16b18_ and W16B_EXTRA22 in w16b18_ and W16B_EXTRA19 not in w16b18_  # check 20, O1
assert W16B_EXTRA not in w16b18_
assert w16b18_.index(W16B_ADD) < w16b18_.index("Press Start session.") < w16b18_.index(W16B_EXTRA22) \
    < w16b18_.index("Then raise the cap to CHF 12 in Settings")
assert w16b18_.index("Read every sentence of R2-05 Variant A, the toast and the tray.") < w16b18_.index(W16B_EXTRA22)
for have_ in ("'Priority' set to Low", W_LOG_M19, W_END_M19, W_BADGE_M, W_ROW_M, "budget-card.ts:572-594",
              "ChangeCardDialog.tsx:123", "budget.ts:277-284", "compose.ts:2592-2593", "rounded up to the centime",
              "The paused research task stays paused", "Then cancel the small task", "'Cancel task'",
              "'Windows 80% words not seen'", "none of this makes a model call"):
    assert have_ in w16b18_, have_
assert NO_80_W16B22 in I["R6-W16b"]["bar"] and NO_80 not in I["R6-W16b"]["bar"]  # check 22, Q4
assert "The 80% words on Windows are judged here (check 20, in R2-04's relative form)" in I["R6-W16b"]["bar"]
assert (L["R6-W16b"]["how"], L["R6-W16b"]["pass"]) == (W16B_HOW23, L16B_PASS27)  # check 22; check 23, S8; check 24; c27
assert words(W16B_HOW23) <= 35 and words(L16B_PASS24) <= 35  # check 24: the pass is check 24's (T9)
assert "the cap is raised a little first" in W16B_HOW23 and "raise to CHF 12" in W16B_HOW23 and "the 80% words" in \
    L16B_PASS24
assert "Start the second task only at 80–99%" in W16B_HOW23 and "any second Start runs nothing" in L16B_PASS24
assert "Start again" not in W16B_HOW23 and "if the check must be started again" in W16B_HOW23  # check 23
assert "(check 18)" in I["R6-W16b"]["evidence"]
assert [I["R6-W16b"][k] for k in ("cost_usd", "cost_range", "cost_basis", "cut_rank", "status")] == KEEP["R6-W16b cost"]
assert ROW80["how"] == ROW80_HOW21 and ROW80["items"] == ["R0-16", "R2-04", "R6-W16b"]
# M3
assert W02_HOME2.replace(W02_A_OLD25, W02_A26, 1) in I["R6-W02"]["method"] and "forerunner-step4b" in \
    I["R6-W02"]["bar"]  # check 25: the search reads the pattern file (U3); check 26: with /i (V5)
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
assert RUNS["R6"]["stops"][4] == R6_STOP22 and len(RUNS["R6"]["stops"]) == 6  # check 22, Q4; check 25: 6 stops
for s_ in (R6_STOP22, I["R6-W16b"]["method"], p["windows"]["facts"][7]):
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
for x_, s_ in FIX_STATUS20.items():  # check 20, O4
    f_ = next(f for f in p["pre_step4_fixes"] if f["id"] == x_)
    assert f_["status"] == s_ and s_ in PF[x_]["why"], x_
for x_ in ("R0-15", "R0-16"):
    assert FIX_STATUS20[x_] == FIX_STATUS19[x_] and FIX_STATUS20[x_] in L[x_]["how"], x_
assert (L["R0-10"]["how"], L["R0-17"]["how"]) == (L010_HOW20, L017_HOW19)
for x_ in ("R0-10", "R0-15", "R0-16"):
    assert "done and accepted by an independent review" in I[x_]["method"], x_
assert "being joined and checked now" not in I["R0-17"]["method"] and I["R0-15"]["method"].startswith(R015_STATUS19)
assert I["R0-17"]["method"].startswith(R017_STATUS19)
# check 19: 'and are joined in R0-17' is true now (R0-10's method: "and are joined in R0-17's build 037648c9")
for bad in ("re-read at the join", ACCEPTED, "accepted, joined in R0-17", "joined in R0-17)",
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
assert "(the live-3 counts: commit 1eb7b36c, done, accepted and " + JOINED19 + ")" in RUNS["R3a"]["setup"]
assert "done red first and accepted by an independent review, joined with R0-10 in " + B19 in t["calendar"]
assert "If R0-17 is not green by paid day 2" not in t["calendar"]
# M9
assert ("on route (ii) only (" + REH20 + "; the month's and the project's 80% lines go through one check before each "
        "queued task, runner.ts:3532-3551 and compose.ts:2601-2629, which says it cannot), where they run on fr-4, the "
        "cap is raised back to CHF 40") in RUNS["R2"]["setup"]  # check 20, O2
assert "on route (i), the expected one, R2-05's raise at its end is on its own fresh profile" in RUNS["R2"]["setup"]
assert RUNS["R2"]["stops"][2].startswith("The cap raise cannot be confirmed (R2-05's raise back to CHF 40 on fr-4, or "
                                         "its restart's raise to the spend plus CHF 0.40 there (check 22), on "
                                         "route (ii) only, which applies " + REH20 + ";")  # check 22, Q2 and RUNS["R2"]["stops"][2].endswith(R2_STOP_I)
R205_P2_20 = R205_P2.replace("Variant A only. On route (ii), on the Book swap shelf project on fr-4,",
                             "Variant A only. On route (ii) (" + REH20 + ": " + ONE_CHECK20 + ", so a project past its "
                             "line that still starts a task means the month's line would fail the same way, and the code "
                             "says neither can), on the Book swap shelf project on fr-4,")
assert R205_P2_20 != R205_P2  # check 20, O2
assert R205_P2_20 in m205 and R205_P2_OLD not in m205 and "'swap-money'" in R205_P2
assert REH19 not in m205 and "R0-04's rehearsal" not in m205
assert "fr-4b" not in m205.split("Verification 20 Dec")[1]
# M10
assert I["R5c-23"]["unsure"].count(SUB76 + SUB_READ) == 1
assert 'rev = load("owner/revise-summary.json"' not in page_src and "rev.get(" not in page_src
assert "when your two tokens are in place and you have said go, runs that don't meet them" not in page_src  # check 19, N8
assert "The new build passed those checks on Linux and Windows and is installed here." in page_src
assert FB["if_yes"]["plain"] == IF_YES_PLAIN_NEW and "spare test profile" in IF_YES_PLAIN_NEW
assert PQ["Q4"]["answer"] == PQ4_ANSWER_NEW and "subscription test profile" in PQ4_ANSWER_NEW
assert SUB_ROW["how"] == SUB_HOW27 and words(SUB_HOW27) <= 30 and words(SETUP_ROW["how"]) <= 30  # check 27: W4 plan[3]
assert L["R5c-23"]["how"] == R523_HOW18 and words(R523_HOW18) <= 35 and words(L["R0-02"]["title"]) <= 12
assert "fresh test profile" not in OWN_TEXT and "own fresh profile" not in OWN_TEXT and "fresh profile" not in OWN_TEXT
for gone_ in ("Going on with a fresh test profile", "their own fresh profile (the expected way)",
              "runs last on the fresh test profile"):
    assert gone_ not in page_src, gone_
assert "fb_nc_qtxt" in page_src and "fb_nc_q = [e for e in FB[\"not_tried\"]" in page_src
assert "the folder C:\\FrTest itself, and C:\\FrTest\\home2 inside it" in PQ["Q9"]["list"][2]
assert "forerunner-step4nogit" in PQ["Q9"]["list"][4] and "forerunner-step4b" in PQ["Q9"]["list"][4]
assert "forerunner-step4b with C:\\FrTest\\home2 only after a yes" in Q["Q9"]["question"]
assert "14.5 hours of fixes, " + DONE_PHRASE21 + ", plus" in PQ["Q10"]["question"]  # check 21, P5
assert "14.5 h of fixes, " + DONE_PHRASE21 + ": " in Q["Q10"]["question"] and "{fix_done_txt}" in page_src
assert DONE_PHRASE not in PQ["Q10"]["question"] + Q["Q10"]["question"]
# M11 and the rules: owner text plain, word limits
for where_, s_, lim_ in written:
    if lim_:
        assert words(s_) <= lim_, (where_, words(s_))
for x_ in L:
    assert words(L[x_]["how"]) <= lim27(x_, "how") and words(L[x_]["pass"]) <= lim27(x_, "pass") and \
        words(L[x_]["title"]) <= lim27(x_, "title"), x_  # check 26: 45 for R7-03's card only; check 27: LIM27
for r_ in ROWS:
    assert words(r_["how"]) <= 30 and words(r_["why_not"]) <= 30, r_["feature"]
assert json.loads(KEEP["plain-runs other"]) == {k: v for k, v in pr.items() if k not in (
    "before_check", "plain", "calendar", "windows", "card_note")}  # check 26: card_note is new (V6)
# check 24, T8: of the route texts only route A's and route C's go/no-go changed
PRW_B24 = load(os.path.join(B, "owner", "plain-runs.json"))["windows"]
assert {k: ({kk: vv for kk, vv in v.items() if kk != "go"} if k in ("A", "C") else v) for k, v in pr["windows"].items()} \
    == {k: ({kk: vv for kk, vv in v.items() if kk != "go"} if k in ("A", "C") else v) for k, v in PRW_B24.items()}
assert (pr["windows"]["A"]["go"], pr["windows"]["C"]["go"]) == (PRA_GO24, PRC_GO24)
# the record of this round
v18_ = p["verification"]["v4_fix18"]
assert list(p["verification"])[-10] == "v4_fix18" and list(v18_["decisions"]) == ["M%d" % k for k in range(1, 12)]
assert v18_["m1_code"] == M1_CODE and v18_["m2_code"] == M2_CODE and v18_["m8_code"] == M8_CODE
assert v18_["totals"].startswith("planned 42.22, conditional 1.55")
v19_ = p["verification"]["v4_fix19"]
assert list(p["verification"])[-9] == "v4_fix19" and list(v19_["decisions"]) == ["N%d" % k for k in range(1, 13)]
assert (v19_["n1_code"], v19_["n2_code"], v19_["n3_code"], v19_["n4_code"], v19_["n9_code"], v19_["n11_code"]) == \
    (N1_CODE, N2_CODE, N3_CODE, N4_CODE, N9_CODE, N11_CODE)
assert v19_["totals"].startswith("planned 42.22 -> 44.06, conditional 1.55") and "R3a 6.62 -> 8.46" in v19_["totals"]
assert v19_["lists"]["run R3a"] == [8.46, 12.69, "5.6-12.4"] and v19_["lists"]["fix status"] == FIX_STATUS19
assert "N3: the lead named 'R0-06's rehearsal'" in v19_["deviations"][0] and len(v19_["applied"]) > 100
assert v19_ == V_B["v4_fix19"]
# check 20: its record (check 21: kept as check 20 wrote it)
v20_ = p["verification"]["v4_fix20"]
assert v20_ == V_B["v4_fix20"]
assert list(p["verification"])[-8] == "v4_fix20" and list(v20_["decisions"]) == ["O%d" % k for k in range(1, 6)]
assert (v20_["o1_code"], v20_["o2_code"], v20_["o3_code"], v20_["o5d_code"]) == (O1_CODE, O2_CODE, O3_CODE, O5D_CODE)
assert v20_["totals"].startswith("unchanged: planned 44.06, conditional 1.55") and len(v20_["applied"]) > 40
assert v20_["lists"]["fix status"] == FIX_STATUS20 and v20_["lists"]["build"][0] == COMMIT20
# O1 and O3 add no model call: no item's cost, range or basis changes this round
# check 24, T5: the only cost change since is the two first runs (R6-19, R6-W09), each about USD 0.12 more
T5_COST24 = {"R6-19": R619_BASIS24, "R6-W09": R6W09_BASIS24}


def cost_now24(x_):  # check 24: cost, range and basis each item should have now
    # check 25: I0 is fix24's output, which already holds T5's first runs, so the cost and range are I0's (U1-U5 change
    # no cost); T5's two items keep check 24's basis
    if x_ not in T5_COST24:
        return [I0[x_]["cost_usd"], I0[x_]["cost_range"], basis_now22(x_)]
    return [I0[x_]["cost_usd"], I0[x_]["cost_range"], T5_COST24[x_]]


assert {x for x in I if I[x]["cost_usd"] != I0[x]["cost_usd"]} == set()  # check 24, T5; check 25: no cost changes
assert all([I[x][k] for k in ("cost_usd", "cost_range", "cost_basis")] == cost_now24(x) for x in I)  # check 22; check 24
# ---------- check 20: O1-O5 on the final state ----------
LIVE20 = json.dumps({k: v for k, v in p.items() if k != "verification"}, ensure_ascii=False)
OWN20 = json.dumps([cov, own, pq, pr, pf, rev], ensure_ascii=False)
# O1: no fixed-figure month-cap test is left in R6-W16b (plan or owner line); the relative form and its condition are
w16b_all_ = I["R6-W16b"]["method"] + " " + I["R6-W16b"]["bar"] + " " + I["R6-W16b"]["evidence"] + " " + \
    I["R6-W16b"]["unsure"] + " " + L["R6-W16b"]["how"] + " " + L["R6-W16b"]["pass"]
for gone_ in FIXED_MONTH_TESTS:
    assert gone_ not in w16b_all_, gone_
for have_ in ("the spend plus CHF 0.30, or the spend plus CHF 0.40", "S divided by 0.9, rounded up to the centime",
              "this is a lowering, one Yes", "it is a raise, high risk", "Then read Costs again.",
              "do not press Start: record 'Windows 80% words not seen'", "In every one of these branches nothing is spent",
              "The raise to CHF 12 still wakes it", "(the cap stays as it was last set, about all of it spent)",
              "SettingsPage.tsx:202-206"):
    assert have_ in I["R6-W16b"]["method"], have_
for have_ in ("a second Start after the pause" if False else "at the method's second Start after the pause",
              "0 ledger rows " + JUDGED22 + " and before the raise to CHF 12, in every branch of the cap's reset;",
              "the second Start is not pressed and 'Windows 80% words not seen' is recorded"):  # check 22: JUDGED22
    assert have_ in I["R6-W16b"]["bar"], have_
assert "(the cap stays at CHF 0.30, about all of it spent)" not in I["R6-W16b"]["method"]
assert words(L["R6-W16b"]["how"]) <= 35 and words(L["R6-W16b"]["pass"]) <= lim27("R6-W16b", "pass")  # check 27: W3
# O2: route (ii)'s trigger is R2-04's second Start, never the R0-04 or R0-06 rehearsal
for s_ in (I["R2-05"]["method"], RUNS["R2"]["setup"], RUNS["R2"]["stops"][2], FB["trigger"][0]):
    assert REH20 in s_ and not re.search(r"R0-0[46]'s rehearsal", s_), s_[:80]
assert not re.search(r"route \(ii\)[^.]{0,200}R0-0[46]", LIVE20) and REH19 not in LIVE20
assert "Only if the earlier 80% check shows a task \"\n" in page_src and "\"still starting past the line: they run on the " \
    "test profile itself; then, if the raise at the end of \"\n" in page_src
assert "Only if the rehearsal shows the 80% fix not" not in page_src
assert R204_ROUTE_ADD in I["R2-04"]["method"]
# O3: the session part cancels the other tasks first and runs only the translation task
assert "cancelled in R7-03" not in LIVE20 + OWN20 and "leave the task paused" not in LIVE20
assert R204_SESS_NEW in I["R2-04"]["method"] and I["R2-04"]["method"].endswith(R204_START_NEW)
assert R204_BAR_SESS_NEW in I["R2-04"]["bar"] and "with the remaining tasks ready" not in I["R2-04"]["bar"]
assert "cancel its tasks" in L["R2-04"]["how"] and words(L["R2-04"]["how"]) <= 35
# O4: the step 4 app build is 037648c9; no 'else a08c9618' branch, no 'being joined', done hours agree
assert (p["commit"], p["desktop_run"], p["ci_run"]) == (COMMIT20, DESKTOP20, CI20)
assert "else a08c9618" not in LIVE20 + OWN20 and "being joined" not in LIVE20 + OWN20
assert I["R0-01"]["method"].startswith(R001_STATUS21) and WORK20 in I["R0-01"]["method"]  # check 21: P2
assert R017_STEP4_21 in I["R0-17"]["method"] and R017_FAIL_NEW in I["R0-17"]["method"]  # check 21: P4
assert "after R1's lines on a08c9618" not in I["R0-17"]["method"]
assert "on the installed fix build " + B20 in p["overview"]["order"] and "R1 lines 1-28 (on the installed fix build " + B20 \
    + ")" in p["overview"]["order"] and "on the installed fix build " + B20 in RUNS["R1"]["setup"]
assert "a08c9618" not in RUNS["R0"]["stops"][5] and "a08c9618" not in RUNS["R1"]["setup"]
assert DONE_PHRASE21 in t["hours_note"] and DONE_PHRASE21 in Q["Q10"]["question"] and DONE_PHRASE21 in PQ["Q10"]["question"]
assert "fix_done_txt = (\"all done or being joined before the runs\"" in page_src  # computed: no status says 'being joined'
assert not any("being joined" in f_["status"] for f_ in p["pre_step4_fixes"])
assert WORK20_SHORT in I["R0-10"]["method"] and WORK20 in RUNS["R3a"]["setup"]
# O5: (a) above; (b) the judge phrase and the one plain sentence; (c) R0-10's unsure has no live-8 hedge
assert R204_JUDGE19 not in LIVE20 and LIVE20.count(R204_JUDGE20) == 1  # check 21: R6-W16b only (P4: R2-05, R2-06)
assert LIVE20.count(R2X_80_NEW21) == 2 and R2X_80_NEW21 in I["R2-05"]["bar"] and R2X_80_NEW21 in I["R2-06"]["bar"]
assert OWN20.count("the month's words show only on your PC, and not at all if money runs short") == 1  # check 21: P5
assert "Whether live-8 passes" not in I["R0-10"]["unsure"]
assert "If a suite or CI fails:" not in I["R0-17"]["method"]



# ---------- check 21: P1-P6 on the final state ----------
LIVE21F = json.dumps({k: v for k, v in p.items() if k != "verification"}, ensure_ascii=False)
OWN21F = json.dumps([cov, own, pq, pr, pf, rev], ensure_ascii=False)
# P1: R3a runs from /home/user/Forerunner at 300fd2d7; R3a-01 names the HEAD check; R0-10 records the 21 Dec step
for x_ in ("R3a-01", "R3a-02", "R3a-06"):
    assert "cd /home/user/Forerunner" in I[x_]["method"], x_
assert I["R3a-01"]["method"].startswith(R3A01_START22)  # check 22: Q1's start condition replaces check 21's
for have_ in ("`git -C /home/user/Forerunner rev-parse HEAD` must print " + WORK20,
              "`git -C /home/user/Forerunner status --porcelain` must print nothing",
              "else R3a stops before any call", MAIN_FACT21):
    assert I["R3a-01"]["method"].count(have_) == 1, have_
assert RUNS["R3a"]["setup"].startswith(R3A_SETUP_NEW21.replace(R3A_SETUP_OLD22, R3A_SETUP_NEW22, 1)) and \
    R3A_SETUP_OLD22 in R3A_SETUP_NEW21 and HEAD_CHECK21 in RUNS["R3a"]["setup"]  # check 22, Q1
assert "after R0-10's fix (the live-3" not in RUNS["R3a"]["setup"] and "run from a checkout of it" not in LIVE21F
assert R010["method"].startswith("Status (check 21): ") and MAIN_FACT21 in R010["method"]
assert "14 test files passed and 6 skipped, 106 tests passed and 25 skipped" in R010["bar"]
assert "as on 2026-10-25" not in R010["bar"]
for gone_ in ("if built", "if written", "fix/s4-live8"):
    assert gone_ not in R010["bar"] + R010["method"] + L["R0-10"]["pass"] + L["R0-10"]["how"], gone_
assert L["R0-10"]["pass"] == L010_PASS21 and words(L010_PASS21) <= 35
# P2: R0-01, R0-03 and R0-11 show as done (status stays firm; method and owner 'how' say done)
for x_ in ("R0-01", "R0-03", "R0-11", "R0-17"):
    assert I[x_]["status"] == "firm" and L[x_]["status"] == "firm", x_
    assert L[x_]["how"].startswith("Part done: " if x_ in ("R0-03", "R0-11") else "Done"), x_  # check 24, T9
assert I["R0-01"]["method"].startswith("Status (check 21): done on 21 Dec, 09:13-09:26 UTC, free and with no model call")
assert I["R0-03"]["method"].startswith("Status (check 21): free part done on 21 Dec (no model call)")
assert I["R0-11"]["method"].startswith("Status (check 21): free part done on 21 Dec:")
assert I["R0-17"]["method"].startswith("Status (check ") and " done" in I["R0-17"]["method"].split("\n\n")[0]
# R0-01: no fr doctor in its bar, steps, evidence or owner lines; the bar lists what held and names the one note
assert "doctor" not in I["R0-01"]["bar"] + I["R0-01"]["evidence"] + L["R0-01"]["how"] + L["R0-01"]["pass"]
assert "health check" not in L["R0-01"]["how"] + L["R0-01"]["pass"]
assert I["R0-01"]["method"].count("fr doctor") == 1 and "fr doctor is no longer part of R0-01 (check 21)" in \
    I["R0-01"]["method"] and "self-test and fr doctor" not in I["R0-01"]["method"]
assert I["R0-01"]["bar"].startswith("Done on 21 Dec (check 21):")
for have_ in ("head_sha equal to the commit", "three installer sha256 values (.deb, .AppImage, .msi)",
              "the brief line is in the installed runtime", "the installed packages are identical",
              "its one note is the known voice-folder wording (S4-F2), a finding for the fix phase", "(9.0G)"):
    assert have_ in I["R0-01"]["bar"], have_
assert "the purge and reinstall were not redone, because the installed files are proven identical" in I["R0-01"]["method"]
assert "voice folder" in L["R0-01"]["pass"] and "known fault" in L["R0-01"]["pass"]
assert I["R0-01"]["sources"][-3:] == ["/tmp/frbench/step4/logs/install.log", "/tmp/frbench/step4/ids.json",
                                      "/tmp/frbench/step4/logs/r0-01-identity.txt"]
# R0-03: --no-sandbox in step 3, and the build-from-checkout deviation in step 1 and the status
assert "3. /opt/pw-browsers/chromium --headless=new --no-sandbox --remote-debugging-port=9333" in I["R0-03"]["method"]
assert "--no-sandbox because Chromium runs as root here" in I["R0-03"]["method"]
assert R003_STEP1_NEW in I["R0-03"]["method"] and "wt-s4-join" in I["R0-03"]["method"].split("\n\n")[0]
# R0-11: a scan whose '0 files' can be met
assert R011_SCAN21 in I["R0-11"]["method"] and "key-shaped pattern" in I["R0-11"]["bar"]
assert "The secret scan finds 0 files" not in I["R0-11"]["bar"] and "The scan for real keys finds 0 files" in L["R0-11"]["pass"]
# P3: the restart at the spend plus CHF 0.40 is a raise, asks Confirm on this device, and makes a new task
for have_ in ("Setting the spend plus CHF 0.40 is a raise and asks 'Confirm on this device'",  # check 22, Q4
              "If it cannot be confirmed, " + ONE_RULE_PC22 + " applies.",
              "make a new task with the same text; the cancelled one stays cancelled", "press Stop now",
              "RunIndicator.tsx:38-42", "server.ts:1794-1822", "compose.ts:1895-1902"):
    assert have_ in W16B["method"], have_
assert "cancel and start again at spend plus CHF 0.40" not in W16B["method"] and "cancel, wait 65 s and restart" not in \
    W16B["method"]
assert W16B["bar"].endswith(W16B_BAR_RULE22) and NO_80_W16B22 in W16B["bar"]  # check 22, Q4
assert W16B["method"].count(W16B_EXTRA22) == 1 and "or the spend plus CHF 0.40 after a restart" in W16B["method"]
assert (L["R6-W16b"]["how"], L["R6-W16b"]["pass"]) == (W16B_HOW23, L16B_PASS27)  # check 22-24 (T9); check 27 (W3)
# P4: R0-17's n/a clause and R0-01 wording; R2-05 and R2-06's 80% clause
assert "n/a: installed before any run on fr-4" in I["R0-17"]["bar"] and "n/a: installed before any run on fr-4" in \
    I["R0-17"]["evidence"] and "unchanged by the reinstall" not in I["R0-17"]["bar"]
assert "the artifact digests and the three installer sha256 values R0-01 records" in I["R0-17"]["bar"] + I["R0-17"]["method"]
assert "existing projects and spending records are unchanged" not in L["R0-17"]["pass"]
for x_ in ("R2-05", "R2-06"):
    assert R2X_80_NEW21 in I[x_]["bar"] and "are judged here only if another task was ready" not in I[x_]["bar"], x_
# P5: page words
assert pr["plain"]["R0"].startswith("Check the installed build on Linux") and \
    RUNS["R0"]["plain"].startswith("Check the installed build on Linux")
assert row(INSTALL_ROW)["how"] == INSTALL_HOW23 and words(row(INSTALL_ROW)["how"]) <= 30  # check 23, S8 page[9]: 'Done:'

assert ROW80["how"] == ROW80_HOW21 and words(ROW80_HOW21) <= 30
assert L["R2-04"]["pass"] == R204_PASS21 and words(R204_PASS21) <= 35 and \
    "if the spending allows it (at least CHF 0.04)" in R204_PASS21
assert 'else "' + DONE_PHRASE21 + '")' in page_src and DONE_PHRASE20 + '")' not in page_src
assert DONE_PHRASE21 in Q["Q10"]["question"] and DONE_PHRASE21 in PQ["Q10"]["question"] and DONE_PHRASE21 in t["hours_note"]
assert DONE_PHRASE20 not in LIVE21F + OWN21F
# P6: the done free steps where the overview, the calendar and the build note list them
assert "R0-01's identity check and ids.json, done on 21 Dec" in p["overview"]["when"]
assert "the identity check and ids.json, already done" in t["calendar"] and rev["calendar"] == t["calendar"]
assert "run from /home/user/Forerunner at " + WORK20_SHORT + " (R3a-01's start check)" in t["calendar"]
assert "R0-01, done on 21 Dec, wrote the commit and this run id into ids.json" in p["desktop_run_note"]
# owner text: plain, no internal codes, word limits; items' statuses
for x_ in ("R0-01", "R0-03", "R0-10", "R0-11", "R0-17", "R2-04"):
    for k_ in ("how", "pass"):
        assert words(L[x_][k_]) <= 35 and not OWN_ID_RE.search(L[x_][k_]), (x_, k_)
        for bad_ in ("S4-F2", "doctor", "harness", "pretend", "fr-4smoke", B20, WORK20_SHORT):
            assert bad_ not in L[x_][k_], (x_, k_, bad_)
for s_ in (ROW80["how"], row(INSTALL_ROW)["how"], pr["plain"]["R0"]):
    for bad_ in ("S4-F2", "doctor", "harness", "pretend", "fr-4smoke", B20):
        assert bad_ not in s_, (bad_, s_[:80])
assert all(i_["status"] in ("firm", "draft") for i_ in p["items"]) and len(p["draft_items"]) == 54  # check 22; check 23
# no cost, range or basis change this round (P3's restart makes no model call); check 24: apart from T5's first runs
assert all([I[x][k] for k in ("cost_usd", "cost_range", "cost_basis")] == cost_now24(x) for x in I)  # check 22; check 24
v21_ = p["verification"]["v4_fix21"]
assert v21_ == V_B["v4_fix21"]  # check 22: kept as check 21 wrote it
assert list(p["verification"])[-7] == "v4_fix21" and list(v21_["decisions"]) == ["P%d" % k for k in range(1, 7)]
assert v21_["totals"].startswith("unchanged: planned 44.06, conditional 1.55") and len(v21_["applied"]) > 40


# ---------- check 22: Q1-Q8 on the final state ----------
LIVE22F = json.dumps({k: v for k, v in p.items() if k not in ("verification", "changes_after_review")},
                     ensure_ascii=False)
OWN22F = json.dumps([cov, own, pq, pr, pf, rev], ensure_ascii=False)


def live_strings22():  # every string of the live plan (verification and the review history left out)
    out_ = []

    def walk_(o_, path_):
        if isinstance(o_, str):
            out_.append((path_, o_))
        elif isinstance(o_, dict):
            for k_, v_ in o_.items():
                walk_(v_, path_ + "." + str(k_))
        elif isinstance(o_, list):
            for j_, v_ in enumerate(o_):
                walk_(v_, "%s[%d]" % (path_, j_))
    for k_, v_ in p.items():
        if k_ not in ("verification", "changes_after_review"):
            walk_(v_, k_)
    return out_


# Q1: R3a's start check runs once, before R3a-01's first call; later calls allow only the ledger's own change
m3a01_ = I["R3a-01"]["method"]
assert m3a01_.startswith(R3A01_START22) and m3a01_.count(R3A01_START22) == 1
assert "R3a's start check runs once, before R3a-01's first call" in m3a01_
assert m3a01_.count("`git -C /home/user/Forerunner status --porcelain` must print nothing") == 1
assert LATER22 in m3a01_ and LATER22 in RUNS["R3a"]["setup"] and LIVE22F.count(LATER22) == 2
assert "may print only ' M tests/live/spend.json'" in LATER22 and "tests/live/src/ledger.ts:4-8" in LATER22
assert "HEAD may be " + WORK20_SHORT + " or a fix commit recorded under R3a's stop rule (runs[R3a].stops[0])" in LATER22
assert RUNS["R3a"]["setup"].count("R3a-01's start check, run once before R3a-01's first call: " + HEAD_CHECK21) == 1
assert "before any call, R3a-01's start check" not in LIVE22F and "Start condition (check 21)" not in LIVE22F
for x_ in ("R3a-02", "R3a-03", "R3a-06"):  # the later R3a items do not repeat the empty-status check
    assert "must print nothing" not in I[x_]["method"], x_
# Q2: both R2-05 restarts, and R6-W16b's, name Stop now, a cancel and a new task with the same text
m205_ = I["R2-05"]["method"]
assert m205_.count(R205_RESTART22) == 1 and m205_.count(R205_RULE22) == 1
assert "start again as the restart in the source steps below says (check 22: R6-W16b's steps, with the raise to the " \
    "spend plus CHF 0.40)" in m205_
for have_ in ("press Stop now", "cancel that task (Tasks tab -> Cancel -> 'Cancel task'", "to that spend plus CHF 0.40",
              "make a new task with the same text", "the cancelled one stays cancelled", "wait at least 65 s",
              "None of this makes a model call", CANCEL_WAKE22, "After a restart, the new task's run is the one judged."):
    assert have_ in R205_RESTART22, have_
assert "cancel the run, wait 65 s and start again" not in m205_ and \
    "cancel and start again with spend plus CHF 0.40." not in m205_
assert "0 ledger rows " + JUDGED22 + ";" in I["R2-05"]["bar"]
w16b_m22 = W16B["method"]
assert "press Stop now" in w16b_m22 and "'Cancel task'" in w16b_m22
for have_ in ("make a new task with the same text; the cancelled one stays cancelled",
              CANCEL_WAKE22 + ". After a restart, the new task's run is the one judged.",
              "Setting the spend plus CHF 0.40 is a raise and asks 'Confirm on this device'"):
    assert w16b_m22.count(have_) == 1, have_
assert "task.ts:807-808" in CANCEL_WAKE22 and "budget-card.ts:636-645, wakeBudgetWaitsDetailed" in CANCEL_WAKE22 and \
    "if (task?.status !== \\\"needs_human\\\") continue;" in json.dumps(CANCEL_WAKE22)
# Q3: R6-W16b's restart names both pause lines
assert w16b_m22.count("If the first line says 'too little to wrap up' or 'less than its first step may cost', start "
                      "again this way (check 21; check 22: after either line):") == 1
assert "If the first line says 'too little to wrap up', start again this way" not in w16b_m22
assert "0 ledger rows " + JUDGED22 + " and before the raise to CHF 12" in W16B["bar"]
# Q4: one rule for an unconfirmed raise; no live text says it 'counts as not run, not failed'
for s_ in (LIVE22F, OWN22F, page_src):
    assert "not run, not failed" not in s_ and "counts as not run, not" not in s_
assert w16b_m22.count(W16B_RULE22) == 1 and w16b_m22.count(ONE_RULE_PC22) == 3  # check 23, S5: the task-budget restart
assert "record 'Windows 80% words not seen' and go on to the raise to CHF 12" not in w16b_m22
assert "or the raise could not be confirmed" not in LIVE22F and "or the cap's raise could not be confirmed" not in LIVE22F
assert W16B["bar"].endswith(W16B_BAR_RULE22) and "Variant A counts as not run if its words were not yet seen" in \
    W16B_BAR_RULE22 and "Variant A counts as not run if its words were not yet seen" in W16B_RULE22
assert m205_.count("This is the one rule for any raise of the cap in R2-05 that cannot be confirmed") == 1
assert "on its own fresh profile it fails R2-05; on fr-4 the stop-and-ask below applies" in R205_RULE22
assert RUNS["R6"]["stops"][4] == R6_STOP22 and "(or, by the same rule, its restart's or its reset's raise; check 22)" in \
    p["windows"]["facts"][7]
assert [x_ for j_, x_ in enumerate(RUNS["R6"]["stops"]) if j_ not in (2, 4, 5)] == \
    [x_ for j_, x_ in enumerate(R6_STOPS_BEFORE22) if j_ not in (2, 4, 5)]  # check 24: stop 2 is T8's; check 25: 5 is
# U1's; check 26: the replayed fix22 read its 'before' stops from fix25's output, which already holds a sixth stop
assert R6_STOPS_BEFORE22[2] == R6_STOP2_24 and RUNS["R6"]["stops"][2] == R6_STOP2_24  # check 24, T8; check 25: the
# replayed fix22 read its 'before' stops from fix24's output, which already holds T8's stop 2
assert "or a restart's raise to the spend plus CHF 0.40 (check 22)" in FB["trigger"][0]
assert page_src.count(PAGE_RULE_ADD22) == 1 and L["R6-W16b"]["how"].endswith("Any unconfirmed raise: I stop and ask.")
# Q5: no fr doctor in R0-09's bar; parts (1) and (3) recorded as done; the AppImage row drops the health check
assert "doctor" not in I["R0-09"]["bar"] and "fr doctor no failed item" not in LIVE22F
assert I["R0-09"]["method"].startswith(R009_STATUS23) and "(1) Done (see the status)" in I["R0-09"]["method"] and \
    "(3) Done (see the status)" in I["R0-09"]["method"]
assert "AppImage starts to the setup assistant (done on 21 Dec: met)" in I["R0-09"]["bar"]
assert row(APPIMAGE_ROW)["how"] == APPIMAGE_HOW23 and "run the health check" not in OWN22F  # check 23, S8 (another item's server
# keeps its own 'health check')
for s_ in (L["R0-09"]["title"], L["R0-09"]["how"], L["R0-09"]["pass"], row(APPIMAGE_ROW)["how"]):
    assert "doctor" not in s_ and "health" not in s_, s_
# Q6: the Linux update check is not tried; R6-W13 carries it on the owner's PC
assert "(2) Not tried on Linux (check 22; see the status)" in I["R0-09"]["method"]
assert "before the purge in R0-01" not in LIVE22F and "It also carries R0-09's update check" in I["R6-W13"]["unsure"]
assert (row(UPDATE_ROW)["items"], row(UPDATE_ROW)["platforms"], row(UPDATE_ROW)["how"]) == \
    (["R6-W13"], "Windows", UPDATE_HOW22) and row(UPDATE_ROW)["how"].startswith("On your PC")
assert L["R0-09"]["how"].endswith("Updating is checked on your PC.") and "update" not in L["R0-09"]["title"].lower()
# Q7, R0-04: no saved credential wherever Start is pressed; the stand-in's limits; the second free pass
m004_ = I["R0-04"]["method"]
assert m004_.startswith(R004_STATUS23) and m004_.count(R004_NOCRED22) == 1  # check 23, S1: the status of both passes
assert "Every walk that presses Start runs on a profile with no credential saved" in R004_NOCRED22 and \
    "GET /setup shows github, anthropicApiKey and subscription all false" in R004_NOCRED22
assert I["R0-04"]["bar"] == R004_BAR23 and F2_23 in R004_BAR23 and "no row with a real model name" in R004_BAR23 and \
    "The rehearsal ledger is 0" not in LIVE22F  # check 23, S1: the bar is scoped to the second pass on
assert "desktop-shell.log or daemon-shell.log" in R004_BAR23
assert LIVE22F.count(FREE2_22) == 0 and "second free pass running" not in LIVE22F  # check 23, S1: the results are in
for have_ in ("'Preview and apply'", "'Your Claude subscription'", "'Waiting for Claude… Cancel'", "CHF 3.00",
              "'add a task' adds nothing"):
    assert have_ in R004_STATUS23, have_  # check 23
assert L["R0-04"]["how"] == L004_HOW27 and "pass two saved no key or sign-in" in L004_PASS24 and \
    L["R0-04"]["pass"] == L004_PASS24  # check 23, S1; check 24, T9: the first pass's refused placeholder named
# Q7, R0-07: 'missing' on the PC only, or not tested
assert "the 'missing' state cannot be shown on this machine" in I["R0-07"]["method"] and \
    I["R0-07"]["method"].endswith(R007_MISSING23)  # check 23, S4
assert "'missing' is recorded as not tested on both machines, with the reason: check 23" in I["R0-07"]["bar"]
assert "For R0-07 (check 23)" in I["R6-W07"]["method"] and "missing" not in I["R0-07"]["evidence"].split("(")[0]
assert L["R0-07"]["how"] == L007_HOW23 and row(SANDBOX_ROW)["how"] == SANDBOX_HOW23  # check 23, S4
# Q7, R0-13: shows as done
assert (I["R0-13"]["status"], L["R0-13"]["status"]) == ("firm", "firm") and "R0-13" not in p["draft_items"]
assert I["R0-13"]["method"].startswith("Status (check 22): done on 21 Dec") and \
    I["R0-13"]["bar"].startswith("Done on 21 Dec (check 22): all three parts met")
assert L["R0-13"]["how"].startswith("Done") and L["R0-13"]["pass"].endswith("all met, so the Windows Credential "
                                                                               "Manager check stays planned.")
assert LISTS22["done before the runs (free parts)"] == ["R0-01", "R0-03", "R0-11", "R0-13", "R0-17"]
# Q7, fr-p: every checksum of /home/frp/fr-p leaves out the '..' lines (grep -v)
FRP_CMD22_TXT = "ls -laR /home/frp/fr-p | grep -v ' \\.\\.$' | md5sum"
assert FRP_CMD22 == "`" + FRP_CMD22_TXT + "`"
n_frp_ = 0
for path_, s_ in live_strings22():
    for m_ in re.finditer(r"md5sum", s_):
        if "/home/frp/fr-p" in s_[max(0, m_.start() - 80):m_.start()]:
            n_frp_ += 1
            assert s_[:m_.end()].endswith(FRP_CMD22_TXT), (path_, s_[max(0, m_.start() - 80):m_.end()])
    assert "find, with times" not in s_ and "listing taken before R0" not in s_, path_
    if "ls -laR /home/frp/fr-p" in s_:
        assert s_.count("ls -laR /home/frp/fr-p") == s_.count(FRP_CMD22_TXT), path_
assert n_frp_ == 4 and LIVE22F.count(FRP_MD5_22) == 5  # R0-02 and R7-03, method and bar; check 23: R0-04's status
assert R004_STATUS23.count(FRP_MD5_22) == 1 and "md5sum" not in R004_STATUS23
for x_ in ("R0-02", "R7-03"):
    assert FRP_CMD22 in I[x_]["bar"] and FRP_MD5_22 in I[x_]["bar"], x_
# Q7: the shared state in the paid runs' set-up and in R7-03; R1 is not a cold start
for x_ in ("R1", "R2", "R3b", "R4", "R5c"):
    assert RUNS[x_]["setup"] == (SETUP_BEFORE22[x_] + " " + SHARED22 + (COLD22 if x_ == "R1" else "")).replace(
        R3B_SEED_OLD23, R3B_SEED_NEW23), x_  # check 23, S7 (b): R3b's seeding words
assert SHARED_LIST22 in R703_STEP2_ADD22 and I["R7-03"]["method"].count(R703_STEP2_ADD22) == 1
assert "/home/frp/.claude" in SHARED22 and "tsx" in SHARED22 and "webview" in SHARED22
# Q8: the nits
assert "4. drive/lib4.cjs injects" in I["R0-03"]["method"] and "lib.cjs (step P's)" not in LIVE22F
assert "green).The file" not in LIVE22F and "(built in R0-10) does the following:" in I["R3a-02"]["method"]
for x_ in ("R3a-02", "R3a-03", "R3a-06"):
    assert "on merge/s4-live8" not in I[x_]["method"] + I[x_]["cost_basis"], x_
assert "on merge/s4-live8" not in LIVE22F and "fix/s4-live8" not in LIVE22F
assert "the line numbers cited are those at " + WORK20_SHORT + ", re-read for check 22" in RUNS["R3a"]["setup"]
assert cov["commit"] == COMMIT20
assert "the installed files equal that commit's build (R0-01's identity check)" in I["R0-17"]["bar"]
assert L017_PASS22.endswith(READY_OLD24) and L["R0-17"]["pass"] == L017_PASS22[:-len(READY_OLD24)] + "." and \
    "the installed app is proven to be that exact build" in L017_PASS22  # check 24, T9: no Sandbox card claim
# the owner lines this round wrote: plain, no internal codes, within their word limits
for x_ in ("R0-04", "R0-07", "R0-09", "R0-13", "R0-17", "R6-W16b"):
    assert words(L[x_]["how"]) <= lim27(x_, "how") and words(L[x_]["pass"]) <= lim27(x_, "pass") and \
        words(L[x_]["title"]) <= lim27(x_, "title"), x_  # check 26: 45 for R7-03's card only; check 27: LIM27
    for k_ in ("how", "pass", "title"):
        assert not OWN_ID_RE.search(L[x_][k_]), (x_, k_)
        for bad_ in ("check 22", "Q4", "Variant", "fr doctor", "GET /setup", WORK20_SHORT, "S4-"):
            assert bad_ not in L[x_][k_], (x_, k_, bad_)
for s_ in (APPIMAGE_HOW22, UPDATE_HOW22, SANDBOX_HOW22):
    assert words(s_) <= 30 and not OWN_ID_RE.search(s_), s_
assert all(words(t_) <= lim_ for _, t_, lim_ in written if lim_), "an owner text over its word limit"
# the record of this round
v22_ = p["verification"]["v4_fix22"]
assert v22_ == V_B["v4_fix22"]  # check 23: kept as check 22 wrote it
assert list(p["verification"])[-6] == "v4_fix22" and list(v22_["decisions"]) == ["Q%d" % k for k in range(1, 9)]
assert (v22_["q1_code"], v22_["q2_code"], v22_["q3_code"], v22_["q4_code"], v22_["q5_q6_code"], v22_["q7_code"],
        v22_["q8_code"]) == (Q1_CODE, Q2_CODE, Q3_CODE, Q4_CODE, Q5_Q6_CODE, Q7_CODE, Q8_CODE)
assert v22_["totals"].startswith("unchanged: planned 44.06, conditional 1.55") and len(v22_["applied"]) > 60
assert v22_["lists"]["drafts"] == 55 and v22_["applied"] == V_B["v4_fix22"]["applied"]  # check 23: fix22's own list



# =====================================================================================================================
# check 23: S1-S8 on the final state (the round's own checks, before the files are written)
# =====================================================================================================================
LIVE23F = json.dumps({k: v for k, v in p.items() if k not in ("verification", "changes_after_review")},
                     ensure_ascii=False)
OWN23F = json.dumps([cov, own, pq, pr, pf, rev], ensure_ascii=False)
# totals, hours and counts: unchanged by check 23; check 24 (T4, T5): R3b-08's 0.35 is planned, plus two first runs
assert {k_: t[k_] for k_ in ("planned_usd", "conditional_usd", "retry_allowance_usd", "planned_plus_reserve_usd",
                             "optional_usd", "optional_conditional_usd", "margin_usd",
                             "margin_to_outer_bound_usd")} == {
    "planned_usd": 44.65, "conditional_usd": 1.2, "retry_allowance_usd": 5.0, "planned_plus_reserve_usd": 65.85,
    "optional_usd": 3.35, "optional_conditional_usd": 0.0, "margin_usd": 7.15,
    "margin_to_outer_bound_usd": 28.95}
assert (t["never_cut_usd"], t["never_cut_count"]) == (24.55, 47) and (t["hours_runs"], t["hours"]) == (44.75, 59.25)
assert I["R3b-08"]["cost_usd"] == 0.35 and I["R3b-08"]["conditional"] == "" and not I["R3b-08"]["optional"]  # check 24
# S1: R0-04's bar is scoped to the second free pass on; R0-04 is done; steps 7, 8 and 14 first seen in the paid runs
m004_23 = I["R0-04"]["method"]
assert I["R0-04"]["bar"] == R004_BAR23 and I["R0-04"]["bar"].count(F2_23) == 1
assert "Every walk from the second free pass on (check 22) that pressed Start ran with GET /setup showing github, " \
       "anthropicApiKey and subscription all false, and no /home/frp/.claude* appeared" in I["R0-04"]["bar"]
assert "walk 1, which pressed Start with the subscription placeholder saved, is recorded as a finding (refused, 0 " \
       "tokens, 0 cost) and its files were removed at 10:26 UTC" in I["R0-04"]["bar"]
assert (I["R0-04"]["status"], L["R0-04"]["status"]) == ("firm", "firm") and "R0-04" not in p["draft_items"]
assert m004_23.startswith("Status (check 23): done on 21 Dec") and m004_23.count(R004_STATUS23) == 1
assert "So steps 1-6, 9-13, 15, 16 and part (b) passed on the stand-in." in R004_STATUS23
assert "Steps 7 plan, 8 approve and 14 merge cannot be done on the installed build" in R004_STATUS23 and \
    "they are first seen in the paid runs" in R004_STATUS23 and FIRST_PAID23 in I["R0-04"]["bar"]
assert "the card is not shown without a GitHub token, so it is first seen in the paid run" in R004_STATUS23
assert R004_STEP3_23 in m004_23 and R004_B23 in m004_23 and I["R0-04"]["unsure"] == R004_UNSURE23
assert L["R0-04"]["how"].startswith("Done: ") and "pass two saved no key or sign-in" in \
    L["R0-04"]["pass"] and "planning, approving and merging are first seen in the paid runs" in L["R0-04"]["pass"]
assert (L["R0-04"]["how"], L["R0-04"]["pass"]) == (L004_HOW27, L004_PASS24)  # check 24, T9: the first pass's fault; c27 W2
assert I["R0-14"]["method"].count(R014_READY23) == 1 and L["R0-14"]["how"] == L014_HOW23
assert "done before the runs (free parts)" in p["verification"]["v4_fix23"]["lists"] and \
    p["verification"]["v4_fix23"]["lists"]["done before the runs (free parts)"] == ["R0-01", "R0-03", "R0-04", "R0-11",
                                                                                   "R0-13", "R0-17"]
# S1: no live text says 'second free pass running' (plan, owner files, page generator)
for where_, blob_ in (("plan", LIVE23F), ("owner", OWN23F), ("page", page_src)):
    assert "second free pass running" not in blob_ and "a second is under way" not in blob_, where_
# S2: the Q9 list and R6-W17 name Claude Code's files in the Windows user folder; R7-03 removes only what was added
# check 25: U1 and U2 replace check 24's T1-T3 words pinned below; each pin is now check 25's text
Q9_CC_NEW25 = Q9_CC_NEW24.replace(Q9_RULE_OLD25, Q9_RULE25)
assert Q9_CC_NEW24.count(Q9_RULE_OLD25) == 1
assert Q["Q9"]["question"].count(CC_FILES23 + Q9_CC_NEW25) == 1 and PQ["Q9"]["list"].count(CC_FILES25) == 1  # c24 T1/T3
assert PQ["Q9"]["list"][5] == CC_FILES25 and len(PQ["Q9"]["list"]) == len(Q9_LIST_OLD23) == 19  # check 26: V5's token; check 27: the replayed fix23 reads its list from fix26's output, which already holds that entry
# check 24: Q9_LIST_OLD23 is now read from check 23's list, which already holds that entry
w17_ = I["R6-W17"]["method"]
assert w17_.count(W17_CC27) == 1 and "%USERPROFILE%\\.claude and %USERPROFILE%\\.claude.json" in w17_ and \
    w17_.index(W17_CC27) < w17_.index("Source steps (map-windows.json W-17):")  # check 24-26; check 27: W1, W4
assert "R7-03 takes an end record and removes only the entries this check made, and only with the owner's yes" in w17_ \
    and "claude-after.txt" in w17_  # check 24, T1; check 25 (U2)
assert I["R6-W17"]["unsure"].endswith(W17_UNSURE_ADD23 + W17_UNSURE_ADD25) and "CLAUDE_CONFIG_DIR" in \
    I["R6-W17"]["unsure"] and "setting it is not planned" in I["R6-W17"]["unsure"]  # check 25: U1's note follows
assert R6_SETUP_ADD24.count(R6_SETUP_OLD25) == 1 and RUNS["R6"]["setup"].endswith(
    R6_SETUP_ADD24.replace(R6_SETUP_OLD25, R6_SETUP_NEW25).replace(R6_SETUP_OLD26, R6_SETUP26))  # c24 T1/T2; c25; c26 V1
w20_ = I["R6-W20"]["method"]
W20_RECORD25 = W20_RECORD24.replace("and the after-record right after it ends (R6-W17's method).",
                                    "and the after-record right after its switch-back (R6-W17's method; check 25).")
assert W20_RECORD25 != W20_RECORD24
assert w20_.count(W20_ITEM25.replace(W20_TOKEN_OLD26, W20_TOKEN26)) == 1 and w20_.endswith(W20_RECORD25)  # c24; c25; c26 V1
# check 24, T1/T2: the record moved to R6-W17 and keeps no copy in C:\FrTest
for have_ in ("(Test-Path)", "sha256", "Get-FileHash", "names, sizes and hashes only", "No copy of .claude.json is kept "
              "in C:\\FrTest", CLAUDE_COPY24):
    assert have_ in W17_CC27, have_  # check 26: the block as V1-V6 leave it; check 27: as W1 and W4 leave it
assert "R6-W20 only names this step" in W20_RECORD25 and "C:\\FrTest\\backup" not in W20_RECORD25
r703_ = I["R7-03"]["method"]
assert r703_.count(R703_PC_ADD25) == 1 and I["R7-03"]["bar"].count(R703_BAR_ADD25) == 1  # check 24, T1/T2; check 25
assert "remove those only with his yes in that same list, and nothing else" in R703_PC_ADD25 and \
    "never put .claude.json back" in R703_PC_ADD25 and "where the copy is" in R703_PC_ADD25  # check 24, T1/T2
Q4_NEW25 = Q4_NEW24.replace(Q4_RULE_OLD25, Q4_RULE25)
assert Q4_NEW24.count(Q4_RULE_OLD25) == 1 and Q["Q4"]["why"].count(Q4_NEW25 + ".") == 1  # check 24, T1/T3; check 25
PQ4_END25 = " " + PQ4_SWITCH26 + PQ4_WHY_ADD23[1:].replace(PQ4_OLD24, PQ4_NEW24).replace(OWN_RULE_OLD25, OWN_RULE25)
assert PQ4_WHY_ADD23.startswith(" The token is kept apart") and PQ["Q4"]["why"].endswith(PQ4_END25)  # c24 T1/T3; c25
# S3: R5c-23's step (4) scan names the Agent SDK's files on Linux
n23_m = I["R5c-23"]["method"]
s4_ = n23_m[n23_m.index("(4) The token, names only:"):n23_m.index("(5) If cheap")]
for path_ in ("/home/frp/.claude,", "/home/frp/.claude.json", "/tmp/claude-30033", "/tmp/tsx-30033"):
    assert path_ in s4_, path_
assert I["R5c-23"]["bar"] == KEEP["R5c-23.bar"]  # the bar is unchanged
# S4: no live text says 'before Docker Desktop is set up'; 'missing' is not tested on either machine
for where_, blob_ in (("plan", LIVE23F), ("owner", OWN23F), ("page", page_src)):
    assert "before Docker Desktop is set up" not in blob_, where_
assert I["R6-W07"]["method"].count(W07_NEW23.replace(W07_S4_OLD24, W07_S4_25)) == 1 and \
    "Docker alone never moves the run to route C" in W07_S4_25  # check 24, T8; check 25: U4's Docker sentence
assert "prints linux" in p["windows"]["options"][0]["go_no_go"] and "start Docker Desktop" in \
    p["windows"]["options"][1]["owner_clicks"][2]
assert I["R0-07"]["method"].endswith(R007_MISSING23) and "not tested" in L["R0-07"]["how"]
assert "if Docker is absent" not in OWN23F and "'missing' is not tested" in row(SANDBOX_ROW)["how"]
# S5: R6-W16b's task-budget restart raises the cap and names a new task with the same text
w16b23_ = I["R6-W16b"]["method"]
assert w16b23_.count(W16B_TB_NEW23) == 1 and "without a cap change" not in LIVE23F
assert "set 'Monthly spending cap' to the month's spend plus CHF 0.40" in W16B_TB_NEW23 and \
    "make a new task with the same text" in W16B_TB_NEW23 and "press Stop now" in W16B_TB_NEW23 and \
    "(Cancel task)" in W16B_TB_NEW23 and "wait 65 s and press Start" in W16B_TB_NEW23
assert "'Confirm on this device'" in W16B_TB_NEW23 and ONE_RULE_PC22 in W16B_TB_NEW23
assert "If the first line says 'too little to wrap up' or 'less than its first step may cost', start again this way" \
    in w16b23_ and w16b23_.index(W16B_TB_NEW23) < w16b23_.index("If the first line says 'too little to wrap up' or")
# the branch where the first Start already spent 80% of CHF 0.30 or more: 0.8 x (S + 0.40) > S for every S < 1.60
assert all(round(0.8 * (s_ / 100 + 0.40), 4) > s_ / 100 for s_ in range(24, 160))
assert L["R6-W16b"]["how"] == W16B_HOW23 and words(W16B_HOW23) <= 35
# one meaning of 'start again' on the page: only the check is started again (no 'Start again' for a second Start)
for x_, ln_ in L.items():
    for k_ in ("how", "pass", "title"):
        assert "start again" not in ln_[k_].lower(), (x_, k_)
# S6: what the stand-in can do runs unaided; plan, approve and merge first seen in the paid runs
assert UNAIDED23 in I["R0-03"]["bar"] and UNAIDED23 in R004_STEP3_23
assert L["R0-03"]["pass"] == L003_PASS23 and L003_PASS23.lower().startswith(UNAIDED23[:40].lower())
assert "New task dialog, which makes no model call" in I["R0-03"]["method"] and \
    "Tasks tab's New task dialog, which makes no model call" in R004_STATUS23
# S7 (a): every paid item that presses a Stop control records the time from the press to the daemon's log line
STOP_RE23 = re.compile(r"Stop now|Stop after this task|Stop all|Allow sessions again|Stop ▾|press Stop")
pressing_ = {i_["id"] for i_ in p["items"] if i_["cost_usd"] > 0 and STOP_RE23.search(
    i_["method"].split("\n\nStop timing (check 23)")[0] + " " + i_["bar"])}
assert pressing_ == set(STOP_ITEMS23) | {"R6-W12"}, pressing_
# R6-W12 only reads the tray menu's labels and presses Quit, not a Stop control
assert "read the menu: No session runs / Open Forerunner / Desktop control: off / Stop desktop control (not active) / " \
       "Stop all sessions / Allow sessions again" in I["R6-W12"]["method"]
for x_, (tail_, add_) in STOP_ITEMS23.items():
    assert I[x_]["cost_usd"] > 0 and I[x_]["method"].endswith(tail_ + "\n\n" + add_), x_
    assert "record the time from the press to the daemon's matching log line" in add_ and \
        "more than 5 s is a finding" in add_ and "close the Start dialog with 'Close' first" in add_, x_
    assert I[x_]["evidence"].endswith(STOP_EV23), x_
assert "in the real app window (xdotool on Xvfb :99" in STOP_LINUX23 and "in the app window on the PC" in STOP_PC23
assert sum(I[x_]["method"].count("Stop timing (check 23)") for x_ in I) == len(STOP_ITEMS23)
# S7 (b): app-made projects are seeded after their first run (R3b-08), never before it
assert I["R3b-08"]["method"].count(R3B08_PREFIX23.replace(R3B08_MONEY_OLD24, R3B08_MONEY24).replace(
    "executor.ts:697-699)", "executor.ts:693-696; check 25)")) == 1 and \
    "Only if R0-04(b) found no such route" not in LIVE23F  # check 24, T4: the money sentence says it always runs
for x_ in ("R3b-00", "R3b-05", "R3b-06", "R4-02"):
    assert "after its first run" in I[x_]["method"] and "R0-04(b)'s route" not in I[x_]["method"], x_
assert "R0-04(b)'s route" not in LIVE23F and "else by R3b-08" not in LIVE23F
assert "app-made project has no folder before its first session" in RUNS["R3b"]["setup"]
assert t["never_cut"][9].endswith("seeding run R3b-08 (each app-made project's first run, check 23)")
assert L["R3b-08"]["title"] == "A first small task in each new project, then its starting files" and \
    words(L["R3b-08"]["title"]) <= 12
# S7 (c), (d): no text expects a read-back for chat 'add a task' or a confirm for 'Try again'
ADD_RB_RE23 = re.compile(r"add a task[^.]{0,150}(read-back|read back|readback|\bYes\b|confirm)", re.I)
TRY_RB_RE23 = re.compile(r"Try again[^.]{0,80}(confirm|\bYes\b)", re.I)
for blob_ in (LIVE23F, OWN23F):
    blob2_ = blob_.replace("with no read-back or Yes step", "").replace("with no confirm and no model call", "") \
        .replace("with no read-back", "").replace("with no confirm", "")
    assert "Yes, try again" not in blob_ and not ADD_RB_RE23.search(blob2_) and not TRY_RB_RE23.search(blob2_), \
        (ADD_RB_RE23.search(blob2_), TRY_RB_RE23.search(blob2_))
assert "adds at once, with no read-back or Yes step" in R004_STATUS23 and "'Try again' on a failed-task card goes " \
    "straight to ready, with no confirm and no model call" in R004_STATUS23
# S8: the nits
assert I["R0-09"]["method"].count("'" + NOKEY_QUOTE23 + "'") == 1 and I["R0-09"]["covers"] == ["S4-02", "S4-11", "S4-31"]
assert FEAT["S4-75"]["step4_items"] == ["R6-W13"] and "fr doctor has no step 4 item" in FEAT["S4-75"]["note"]
assert row(APPIMAGE_ROW)["how"] == APPIMAGE_HOW23 and "run unpacked because this computer cannot open an AppImage " \
    "directly" in APPIMAGE_HOW23 and "a normal double-click start was not tried" in APPIMAGE_HOW23
assert page_src.count(PAGE_RULE_NEW23) == 1 and "If that raise cannot be confirmed on your PC" not in page_src
assert page_src.count('" then fails, and that is reported as a finding. ') == 1
for s_ in (PQ["Q12"]["question"], PQ["Q12"]["why"], PQ["Q12"]["default"], L["R0-02"]["pass"], L["R7-03"]["pass"]):
    assert "step P profile" in s_, s_
assert "The profile from step P" not in OWN23F and "earlier real project" not in OWN23F and \
    "earlier test's profile" not in OWN23F
# every coverage row whose items (or its named part) are all done says so first
DONE_ROWS23 = (INSTALL_ROW, APPIMAGE_ROW, SETUP_LATER_ROW)
for name_ in DONE_ROWS23:
    assert row(name_)["how"].startswith("Done: ") and words(row(name_)["how"]) <= 30, name_
for r_ in cov["rows"]:
    if r_["how"].startswith(("Done", "Part done")):
        assert r_["how"].startswith(("Done: ", "Part done: ")), r_["how"]
assert sum(r_["how"].startswith("Done: ") for r_ in cov["rows"]) == 3
for prof_ in ("fr-4-rehearsal,", "fr-4-rehearsal2", "fr-4-vault", "fr-4-appimage", "fr-4-nokey", "fr-4smoke"):
    assert prof_ in I["R0-02"]["method"], prof_
assert RUNS["R0"]["setup"].endswith(R0_SETUP_ADD23) and "ls -d /home/frp/.claude*" in R0_SETUP_ADD23
# no internal codes, Q6/Q7 or banned words on the owner lines this round wrote; word limits hold
for x_ in ("R0-02", "R0-03", "R0-04", "R0-07", "R0-14", "R3b-08", "R6-W12", "R6-W16b", "R7-03"):
    assert words(L[x_]["how"]) <= lim27(x_, "how") and words(L[x_]["pass"]) <= lim27(x_, "pass") and \
        words(L[x_]["title"]) <= lim27(x_, "title"), x_  # check 26: 45 for R7-03's card only; check 27: LIM27
    for k_ in ("how", "pass", "title"):
        assert not OWN_ID_RE.search(L[x_][k_]), (x_, k_)
        for bad_ in ("check 23", "check 22", "stand-in model \"fake\"", "S4-", "GET /setup", ".claude"):
            if bad_ == ".claude" and (x_, k_) == ("R7-03", "how"):  # check 25: U5 puts '.claude' on this card
                assert L[x_][k_].count(".claude") == 2 and "in .claude and whether .claude.json changed" in L[x_][k_]
                continue
            assert bad_ not in L[x_][k_], (x_, k_, bad_)
for s_ in (APPIMAGE_HOW23, SETUP_LATER_HOW23, INSTALL_HOW23, SANDBOX_HOW23):
    assert words(s_) <= 30 and not OWN_ID_RE.search(s_), s_
for s_ in (CC_FILES23, PQ4_WHY_ADD23, PQ["Q12"]["question"], PQ["Q12"]["why"], PQ["Q12"]["default"]):
    assert not OWN_ID_RE.search(s_) and "check 23" not in s_, s_
assert not re.search(r"\bQ[67]\b", LIVE23F) and "(in part)" not in OWN23F
for bad_ in ("fr-4b", "fr-4c", "shelf-c", "shelf-q"):
    assert bad_ not in OWN23F, bad_
assert all(words(t_) <= lim_ for _, t_, lim_ in written if lim_), "an owner text over its word limit"
# the record of this round
v23_ = p["verification"]["v4_fix23"]
assert v23_ == V_B["v4_fix23"]  # check 24: kept as check 23 wrote it
assert list(p["verification"])[-5] == "v4_fix23" and list(v23_["decisions"]) == ["S%d" % k for k in range(1, 9)]
assert (v23_["s1_code"], v23_["s2_s3_code"], v23_["s4_code"], v23_["s5_code"], v23_["s6_s7_code"], v23_["s8_code"]) == \
    (S1_CODE, S2_S3_CODE, S4_CODE, S5_CODE, S6_S7_CODE, S8_CODE)
assert v23_["totals"].startswith("unchanged: planned 44.06, conditional 1.55")
assert v23_["applied"] == V_B["v4_fix23"]["applied"]  # check 24: fix23's own list (this round's is v4_fix24's)
assert v23_["lists"]["drafts"] == 54 and len(v23_["applied"]) > 60  # check 24



# =====================================================================================================================
# check 24: T1-T9 on the final state (the round's own checks, before the files are written)
# =====================================================================================================================
LIVE24F = json.dumps({k: v for k, v in p.items() if k not in ("verification", "changes_after_review")},
                     ensure_ascii=False)
OWN24F = json.dumps([cov, own, pq, pr, pf, rev], ensure_ascii=False)


def strings24(o_, path_=""):  # every string of a JSON value, with where it is
    if isinstance(o_, str):
        yield path_, o_
    elif isinstance(o_, dict):
        for k_, v_ in o_.items():
            yield from strings24(v_, path_ + "/" + str(k_))
    elif isinstance(o_, list):
        for j_, v_ in enumerate(o_):
            yield from strings24(v_, path_ + "[%d]" % j_)


ALL24 = (list(strings24({k: v for k, v in p.items() if k not in ("verification", "changes_after_review")}, "plan"))
         + list(strings24({"cov": cov, "own": own, "pq": pq, "pr": pr, "pf": pf, "rev": rev}, "owner"))
         + [("gen_page.py", page_src)])
# totals (make_v4 formulas, recomputed above): T4 moves R3b-08's 0.35 to planned, T5 adds two first runs of 0.12
assert (t["planned_usd"], t["conditional_usd"], t["retry_allowance_usd"], t["planned_plus_reserve_usd"]) == \
    (44.65, 1.2, 5.0, 65.85)
assert (t["margin_usd"], t["margin_to_outer_bound_usd"], t["optional_usd"], t["optional_conditional_usd"]) == \
    (7.15, 28.95, 3.35, 0.0)
assert round(44.06 + 0.35 + 2 * FIRST_RUN24, 2) == t["planned_usd"]
assert (RUNS["R6"]["usd"], RUNS["R6"]["items_planned_usd"], RUNS["R6"]["stop_at_usd"]) == (7.15, 7.15, 10.0)
assert RUNS["R6"]["usd"] < RUNS["R6"]["stop_at_usd"]
assert (t["never_cut_usd"], t["never_cut_count"]) == (24.55, 47) and (t["hours_runs"], t["hours"]) == (44.75, 59.25)
assert len(p["draft_items"]) == 54
# T1: the .claude before-record is taken immediately before R6-W17, the after-record right after it
w17f_ = I["R6-W17"]["method"]
b_at_ = w17f_.index("Before-record, taken immediately before this check starts (R6-W20 only names the step)")
a_at_ = w17f_.index("After-record, taken only after the switch-back")  # check 25: U1 (b)
assert b_at_ < a_at_ < w17f_.index("Source steps (map-windows.json W-17):") and w17f_.count("Before-record") == 1
assert "R6-W20 only names this step" in I["R6-W20"]["method"] and "claude-before.txt" not in I["R6-W20"]["method"] + \
    I["R6-W20"]["evidence"]
for where_, s_ in ALL24:
    for bad_ in ("R6-W20 records them", "R6-W20 records Claude", "R6-W20's before-record", "records them first"):
        assert bad_ not in s_, (where_, bad_)
assert {x_ for x_ in I if "claude-before.txt" in json.dumps(I[x_])} == {"R6-W17", "R7-03"}
# T1: R7-03 removes nothing without the owner's yes; the bar says so
r703f_ = I["R7-03"]["method"]
assert r703f_.count(R703_PC_ADD25) == 1 and "remove those only with his yes in that same list, and nothing else" in \
    R703_PC_ADD25 and TRACE24 in R703_PC_ADD25  # check 25: U2's step 5b
assert "the owner saw the list of new entries; only entries he agreed to are gone; every other entry is untouched" in \
    I["R7-03"]["bar"]
for gone_ in ("remove only the files and folders the subscription check added", "removes only what",
              "remove only what the check added"):
    assert gone_ not in r703f_ + I["R7-03"]["bar"], gone_
assert "removes only those the check made, and only with the owner's yes" in Q4_NEW25 and \
    "removes only the entries that check made, and only if you agree" in Q9_CC_NEW25  # check 25: U2's rule
assert "remove only the entries that check made, and only if you agree" in PQ4_END25 and \
    "remove only the entries that check made, and only if you agree" in CC_FILES25  # check 25: U2's rule
# T2: no text keeps a copy of .claude.json in C:\FrTest; only names, sizes and hashes are recorded there
FRT_RE24 = re.compile(r"C:\\FrTest\\[^\s,;)'\"]+")
for where_, s_ in ALL24:
    assert not re.search(r"claude\.json\.before(?!-step4)", s_), where_
    for m_ in FRT_RE24.finditer(s_):
        assert "claude" not in m_.group(0).lower() or m_.group(0).rstrip(".") in (
            "C:\\FrTest\\logs\\claude-before.txt", "C:\\FrTest\\logs\\claude-after.txt",
            "C:\\FrTest\\logs\\claude-end.txt"), (where_, m_.group(0))  # check 25: R7-03's end record (U2)
    for sent_ in re.split(r"(?<=[.;:])\s", s_):
        if ".claude.json" in sent_ and "copy" in sent_.lower() and "FrTest" in sent_:
            assert "no copy" in sent_.lower() or "outside" in sent_, (where_, sent_[:200])
assert LIVE24F.lower().count("no copy of .claude.json is kept in c:\\\\frtest") == 3  # R6-W17, R6-W20, R6's setup
assert CLAUDE_COPY24 in R703_PC_ADD25 and CLAUDE_COPY24 in R703_BAR_ADD25 and CLAUDE_COPY24 in A_RISK24  # check 25
assert "never opens, prints or sends" in W17_CC26 and "he deletes it when he has decided, or the session deletes it " \
    "with his yes" in R703_PC_ADD25  # check 25
# T3: the page, question 4 and question 9 say that he decides about .claude.json
assert page_src.count(DECIDE24) == 1 and page_src.count(WIN_INTRO25) == 1  # check 25: U2's Windows intro
assert PQ["Q4"]["why"].endswith(DECIDE24) and PQ["Q9"]["list"][5].endswith(DECIDE24) and DECIDE24 in CC_FILES25
assert PQ["Q9"]["question"] == PQ9_Q24 and EXCEPT24 in Q["Q9"]["question"] and L["R6-W20"]["pass"] == L20_PASS24
for where_, s_ in ALL24:  # every 'each has an undo' is followed by the .claude.json exception
    for m_ in re.finditer(r"(?i)each (?:change )?has (?:an|its) undo", s_):
        assert EXCEPT24 in s_[m_.end():m_.end() + 60], (where_, s_[m_.start():m_.end() + 60])
# T4: R3b-08 always runs; it is not conditional and not called a fallback
assert I["R3b-08"]["conditional"] == "" and "fallback" not in I["R3b-08"]["area"].lower() and \
    not I["R3b-08"]["feature"].startswith("Fallback")
assert I["R3b-08"]["feature"] == R3B08_FEAT24 and R3B08_MONEY24 in I["R3b-08"]["method"]
assert "R3b-08" not in [i_["id"] for i_ in cond_needed] and rev["changes"][9] == REV9_24 == rev_raw["changes"][9]
assert "conditional" not in REV9_24 and "used only if" not in REV9_24
# T5: R6-19 and R6-W09 name and price a first run in a new app-made project
for x_, name_ in (("R6-19", "gen-site"), ("R6-W09", "hooks-site")):
    m_ = I[x_]["method"]
    assert m_.count("Seeding " + name_ + " on Windows (check 24)") == 1, x_
    assert "its first task is a one-line coder task with Light review" in m_ and "about USD 0.12" in m_, x_
    assert "C:\\FrTest\\seed\\" + name_ + "\\" in m_ and "certutil -hashfile <file> SHA256" in m_, x_
    assert "first run, about USD 0.12" in I[x_]["cost_basis"], x_
    assert I[x_]["cost_usd"] == L[x_]["cost_usd"] == cost_now24(x_)[0] and I[x_]["cost_range"] == cost_now24(x_)[1], x_
assert (I["R6-19"]["cost_usd"], I["R6-W09"]["cost_usd"]) == (1.27, 1.12)
assert (I["R6-19"]["cost_range"], I["R6-W09"]["cost_range"]) == ("0.92-1.62", "0.62-1.62")
assert "small first task" in L["R6-19"]["how"] and "first runs one small task" in L["R6-W09"]["how"]
# T6: after R6-W17 the names-only token scan runs again over the test homes and the new or changed .claude files
# check 25 (U3): the prefix scan is the leak test only in the test homes; under .claude the owner's own search for the
# exact token is; both run after the switch-back and the after-record
s7_at_ = w17f_.index("(7) Scans, names only, never content:")
assert a_at_ < s7_at_ < w17f_.index("find-test-token.ps1") and "C:\\FrTest\\home2" in w17f_[s7_at_:] and \
    "its matches are recorded as information ('yours'), not as a failure" in w17f_[s7_at_:]
assert "new and matches, or its sha256 changed and it matches" not in w17f_
assert I["R6-W17"]["bar"].endswith(W17_BAR_ADD26) and L["R6-W17"]["pass"] == L17_PASS27  # check 25: U1, U3; c26 V1, V5; c27 W4
# T7: Run 1 rehearsed what the stand-in can do; R0-04's title and feature say the same
assert pr["plain"]["R0"].count(RUN1_OWNER24) == 1 and RUNS["R0"]["plain"].count(RUN1_PLAN24) == 1 and \
    REHEARSED24 in RUN1_OWNER24 and "rehearse every click" not in pr["plain"]["R0"] + RUNS["R0"]["plain"]
assert L["R0-04"]["title"] == L004_TITLE25 and I["R0-04"]["feature"] == R004_FEAT24  # check 25: U4's title
# T8: route A's go/no-go asks him to start Docker before any switch; an absent Docker leaves the Docker items not tried
ago_ = WOPT["A"]["go_no_go"]
assert ago_.count(A_GO24) == 1 and "the owner is asked to start Docker Desktop" in A_GO24 and \
    "Docker alone never moves the run to route C" in A_GO24 and A_GO_OLD24 not in ago_
assert WOPT["C"]["go_no_go"] == C_GO24 and "the owner starts it" in C_GO24 and DOCKER_RULE24 in C_GO24
assert pr["windows"]["A"]["go"] == PRA_GO24 and PRA_GO24.index("I ask you to start it") < \
    PRA_GO24.index("We switch to route C only if")
assert pr["windows"]["C"]["go"] == PRC_GO24 and "nothing is installed" in PRC_GO24
assert RUNS["R6"]["stops"][2] == R6_STOP2_24 and p["windows"]["recommendation"].count(REC24) == 1
assert I["R6-W07"]["method"].count(W07_S4_25) == 1 and I["R6-W08"]["method"].count(W08_NODOCKER24) == 1  # c25
assert t["never_cut"][5].endswith("recorded as not tried, with the other Docker items; check 24)")
assert t["known_limits"][-2] == KL_DOCKER24 and t["known_limits"][-1] == KL_REMOVE27 and len(t["known_limits"]) == 6  # c26; c27 W4
for x_ in ("R6-W07", "R6-W08", "R6-W09", "R6-W10", "R6-W11", "R6-19", "R5c-21"):
    assert x_ in DOCKER_ITEMS24, x_
assert "If Docker Desktop is not on your PC, nothing is installed for it" in page_src
# T9: the nits
assert "/home/frp/.claude, /home/frp/.claude.json and /tmp/claude-30033 on this route: " \
       "packages/runtime/src/agent/sdk.ts:630-638" in I["R5c-23"]["method"] and ":1683-1686" in I["R5c-23"]["method"]
r703s_ = r703f_[r703f_.index("2. Delete the step 4 profiles"):r703f_.index(" 3. Run the final secret scan")]
for prof_ in SIX24:  # R7-03 names all six throwaway profiles in step 2 and in its bar
    assert re.search(re.escape(prof_) + r"(?![\w-])", r703s_), prof_
    assert re.search(re.escape("/home/frp/" + prof_) + r"(?![\w-])", I["R7-03"]["bar"]), prof_
assert I["R6-W07"]["feature"] == W07_FEAT24 and ("E" + SHOWN24[1:]) in I["R6-W07"]["bar"] and WIN["R6-W07"]["title"] == W07_FEAT24
assert L["R6-W07"]["title"] == L07W_TITLE24 and L["R6-W07"]["pass"] == L07W_PASS24
assert I["R1-17"]["bar"].count(R117_BAR24) == 1 and "from the daemon's stop log line to the end of the run" in R117_BAR24
assert L["R6-W16b"]["pass"] == L16B_PASS27 and "(if the check was started again, the new task's)" in L16B_PASS27  # c27
assert (L["R0-03"]["how"], L["R0-11"]["how"]) == (L003_HOW24, L011_HOW24)
assert L003_HOW24.startswith("Part done: ") and L011_HOW24.startswith("Part done: ")
assert "Sandbox" not in L["R0-17"]["pass"] and "R0-07 reads the Sandbox card" in I["R0-17"]["bar"]
assert L["R0-04"]["how"] == L004_HOW27 and "a sign-in placeholder went to Anthropic and was refused, 0 tokens, 0 cost" in L004_HOW27  # check 27: W2 corrects 'Start was refused'
# plain owner words: no internal codes, no check tags, within the limits; earlier rules hold
OWN_T24 = [L[x_][k_] for x_ in ("R0-03", "R0-04", "R0-11", "R0-17", "R6-19", "R6-W07", "R6-W09", "R6-W16b", "R6-W17",
                                "R6-W20") for k_ in ("how", "pass", "title")]
OWN_T24 += [PQ["Q1"]["default"], PQ["Q4"]["why"], PQ["Q9"]["question"], CC_FILES25, pr["windows"]["A"]["go"],
            pr["windows"]["C"]["go"], pr["plain"]["R0"]]
for s_ in OWN_T24:
    assert not OWN_ID_RE.search(s_) and "check 2" not in s_ and "(check" not in s_, s_
for x_ in ("R0-03", "R0-04", "R0-11", "R0-17", "R6-19", "R6-W07", "R6-W09", "R6-W16b", "R6-W17", "R6-W20"):
    assert words(L[x_]["how"]) <= lim27(x_, "how") and words(L[x_]["pass"]) <= lim27(x_, "pass") and \
        words(L[x_]["title"]) <= lim27(x_, "title"), x_  # check 26: 45 for R7-03's card only; check 27: LIM27
for r_ in cov["rows"]:
    assert words(r_["how"]) <= 30 and words(r_["why_not"]) <= 30, r_["feature"]
assert "check 24" not in OWN24F and "check 24" not in WIN_INTRO24
assert not re.search(r"\bQ[67]\b", LIVE24F) and "(in part)" not in OWN24F
for bad_ in ("fr-4b", "fr-4c", "shelf-c", "shelf-q"):
    assert bad_ not in OWN24F, bad_
assert all(words(t_) <= lim_ for _, t_, lim_ in written if lim_), "an owner text over its word limit"
assert json.dumps(rev).isascii() and json.dumps(rev_raw).isascii()
# the record of this round
v24_ = p["verification"]["v4_fix24"]
assert v24_ == V_B["v4_fix24"]  # check 25: kept as check 24 wrote it
assert list(p["verification"])[-4] == "v4_fix24" and list(v24_["decisions"]) == ["T%d" % k for k in range(1, 10)]
assert (v24_["t1_t2_t6_code"], v24_["t4_t5_code"], v24_["t8_code"], v24_["t9_code"]) == \
    (T1_T2_T6_CODE, T4_T5_CODE, T8_CODE, T9_CODE)
assert v24_["totals"].startswith("planned 44.65 (44.06 + 0.35 + 2 x 0.12), conditional 1.20") and \
    v24_["applied"] == V_B["v4_fix24"]["applied"] and len(v24_["applied"]) > 60  # check 25: fix24's own list
assert v24_["lists"]["drafts"] == 54 and v24_["lists"]["earlier self-checks changed"] == EARLIER_CHANGED24
# =====================================================================================================================
# check 25: this round's checks (U1-U5) on the final state
# =====================================================================================================================
LIVE25F = json.dumps({k: v for k, v in p.items() if k not in ("verification", "changes_after_review")},
                     ensure_ascii=False)
OWN25F = json.dumps([cov, own, pq, pr, pf, rev], ensure_ascii=False)
ALL25 = (list(strings24({k: v for k, v in p.items() if k not in ("verification", "changes_after_review")}, "plan"))
         + list(strings24({"cov": cov, "own": own, "pq": pq, "pr": pr, "pf": pf, "rev": rev}, "owner"))
         + [("gen_page.py", page_src)])
w17m_ = I["R6-W17"]["method"]
clicks_a_ = WOPT["A"]["owner_clicks"]
clicks_c_ = WOPT["C"]["owner_clicks"]
# U1 (a): the token is pasted only when R6-W17 is next; route A's and route C's set-up never ask for it earlier
assert clicks_a_[10] == CLICK11_27 and "not during set-up" in CLICK11_27 and "when this session says that check is " \
    "next" in CLICK11_27 and "never in chat" in CLICK11_27  # check 26: V4/V5's click 11; check 27: W4 page[5]
assert [k_ for k_, c_ in enumerate(clicks_a_) if "subscription" in c_.lower()] == [10]
assert [k_ for k_, c_ in enumerate(clicks_c_) if "subscription" in c_.lower()] == [5] and \
    "Paste your subscription token only on that check's page, never during set-up or in chat." in clicks_c_[5]
assert len(clicks_c_) == 7 and [int(c_.split(".")[0]) for c_ in clicks_c_] == list(range(1, 8))
assert clicks_c_[6].startswith("7. At the end double-click 9-collect.cmd:")
# U1 (a): what the app does with only the API key under the default rule, with the code, in R6-W17's method
assert "policy.ts:68" in w17m_ and "billing-pick.ts:203-217" in w17m_ and "router.ts:265-269" in w17m_ and \
    "billing-pick.ts:778" in w17m_ and "so 'API key only' is not needed at set-up" in w17m_
# U1 (b): R6-W17's order
order_ = ["(1) Before-record, taken immediately before this check starts",
          "(2) The owner pastes the subscription token himself, never in chat: in Settings -> Accounts and keys he "
          "presses 'Open the setup assistant'",  # check 27: W4 page[5]
          "(3) Settings -> Basics -> 'Which Claude does the work' (apps/ui/src/pages/CredentialPolicySection.tsx:133",
          "(4) One small coder task", "(5) Switch-back, right after that task " + SECOND_TASK26 + ":",  # check 26
          "(6) After-record, taken only after the switch-back", "(7) Scans, names only, never content:",
          "C:\\FrTest\\logs\\find-test-token.ps1 himself", "(8) The first paid Windows task after this check"]
at_ = [w17m_.index(o_) for o_ in order_]
assert at_ == sorted(at_) and all(w17m_.count(o_) == 1 for o_ in order_)
sw_ = w17m_[at_[4]:at_[5]]
assert sw_.index("'API key only' (packages/billing/src/policy.ts:22, :37)") < sw_.index("Then the token is removed") \
    and "policy.ts:189-193" in sw_ and "presses Change if the app asks" in sw_ and "screenshot" in sw_
assert "cmdkey /delete" in sw_ and "only with the owner's yes" in sw_ and "remove-test-token.cmd" in sw_ and \
    "'Claude: connected (API key)'" in sw_ and "Only your API key is saved: it does the work" in sw_
# U1 (c): the first paid Windows task after R6-W17 shows the API-key route in its daemon log, else R6 stops
assert "\"kind\":\"api_key\" and \"driver\":\"loop\"" in w17m_ and "'billing source picked' line" in w17m_ and \
    "daemon-shell.log" in w17m_ and "R6 stops and the owner is asked" in w17m_
assert RUNS["R6"]["stops"][5] == R6_STOP5_26 and "stop R6 and ask the owner" in R6_STOP5_26  # check 26: V1/V3
# U1 (d): R6-W17 keeps its place; no paid Windows item after it uses the subscription; no money changes
assert RUNS["R6"]["item_ids"] == R6_ORDER_START25
for x_ in RUNS["R6"]["item_ids"][RUNS["R6"]["item_ids"].index("R6-W17") + 1:]:
    assert "subscription" not in (I[x_]["method"] + I[x_]["bar"] + I[x_]["feature"]).lower(), x_
assert all(I[x_]["cost_usd"] == I0[x_]["cost_usd"] and I[x_]["cost_range"] == I0[x_]["cost_range"] for x_ in I)
# U1 (e): the switch-back is named in R6-W17's method and bar, R6-W20's list, the page's R6-W17 card, next to Q4 and in
# route A's clicks
LEAD_BAR25 = ("the test profile has no subscription token and API key only is selected, read back; the next task's log "
              "shows the API-key route")
# check 26: V1 names the profile in use and the newest line after the switch-back; each pin is now check 26's text
assert LEAD_BAR25 == LEAD_BAR_OLD26 and LEAD_BAR25 not in I["R6-W17"]["bar"] + I["R6-W17"]["method"]
assert LEAD_BAR26 in I["R6-W17"]["bar"] and I["R6-W17"]["bar"].count(W17_BAR_ADD26) == 1
assert I["R6-W17"]["method"].count("So after the check " + LEAD_BAR26 + " (step (8) below).") == 1
assert I["R6-W20"]["method"].count(W20_TOKEN26) == 1 and "saved only inside R6-W17" in W20_TOKEN26
assert "'API key only'" in L["R6-W17"]["how"] and "'API key only'" in L["R6-W17"]["pass"] and \
    "the next task uses the key" in L["R6-W17"]["pass"]  # check 27: the lead's pass (W4 plan[4])
assert PQ["Q4"]["why"].count(PQ4_SWITCH26) == 1 and Q["Q4"]["why"].count(Q4_KEPT26) == 1
assert "'API key only'" in CLICK11_26 and "remove the token from the test profile in use" in CLICK11_26
R6_SETUP_NOW26 = R6_SETUP_NEW25.replace(R6_SETUP_OLD26, R6_SETUP26)
assert RUNS["R6"]["setup"].endswith(R6_SETUP_NOW26) and "On Windows the subscription is used only inside R6-W17" in \
    R6_SETUP_NOW26
# U2: R7-03's end record; only entries traced to the check, only with his yes; the rest 'yours, not touched'
r703e_ = I["R7-03"]["method"]
assert r703e_.count(R703_PC_ADD25) == 1 and "C:\\FrTest\\logs\\claude-end.txt" in R703_PC_ADD25 and \
    "new or changed" in R703_PC_ADD25 and "'yours, not touched'" in R703_PC_ADD25 and TRACE24 in R703_PC_ADD25
assert I["R7-03"]["evidence"] == R703_EV25 and "claude-end.txt" in R703_EV25
U2_RULE25 = "remove only the entries that check made, and only if you agree"
for where_, s_ in (("owner Q4", PQ["Q4"]["why"]), ("owner Q9 list", PQ["Q9"]["list"][5]),
                   ("page Windows intro", WIN_INTRO25)):
    assert s_.count(U2_RULE25) == 1, where_
assert page_src.count(WIN_INTRO25) == 1 and "the entries you agree to" not in page_src + OWN25F
for old_ in ("removes only those the owner agrees to", "removes only the new entries the owner agrees to",
             "removes only those he agrees to", "removes only the entries you agree to"):
    assert old_ not in LIVE25F + OWN25F + page_src, old_
# U3: every token-prefix findstr reads the pattern file; the prefix scan is the leak test only in the test homes; the
# owner's own search for the exact token covers .claude; where the app keeps a saved key, with the code
for where_, s_ in ALL25:
    for m_ in re.finditer(r"findstr /s", s_):
        assert s_[m_.start():].startswith(SCAN26), (where_, s_[m_.start():m_.start() + 80])  # check 26: /i (V5)
    assert "/c:\"sk-ant-\"" not in s_ and "/c:\"github_pat_\"" not in s_, where_
assert sum(s_.count(SCAN26) for _, s_ in ALL25) == 4  # R6-W02's two, R6-W17's two (check 26: with /i)
assert "make-scan-patterns.cmd" in I["R6-W02"]["method"] and "builds each prefix from two halves" in \
    I["R6-W02"]["method"] and I["R6-W02"]["method"].endswith(W02_PATTERNS26)  # check 26: V5's why /i
for have_ in ("Read-Host -AsSecureString", "prints only file names and a count (never the value)",
              "clears the value at the end", "C:\\FrTest\\home*, %USERPROFILE%\\.claude and %USERPROFILE%\\.claude.json",
              "packages/vault/src/open.ts:71-83", "packages/vault/src/file.ts:14-18"):
    assert have_ in W17_FIND25, have_
assert "find-test-token.ps1" in I["R6-W17"]["bar"] and "Prefix matches under .claude are information ('yours'), not a " \
    "failure." in I["R6-W17"]["bar"] and "token-search.txt" in I["R6-W17"]["evidence"]
assert "find-test-token.ps1" in clicks_c_[5] and all(l_ in clicks_c_[5] for l_ in LAUNCHERS25)
# U4
assert WIN["R6-W17"]["C"] == "yes, with the launcher" and WIN["R6-W17"]["A"] == "yes"
assert "executor.ts:693-696" in I["R3b-08"]["method"] and "executor.ts:697-699" not in LIVE25F
assert L["R1-17"]["pass"] == L117_PASS27 and L117_PASS25.startswith(  # check 27: W3 (L117_PASS27)
    "'Stop now' ends within 3 seconds once the app has the request, nothing more spent; the next Start reviews "
    "without rerunning.") and words(L117_PASS25) <= 35
for obj_ in (rev, rev_raw):
    assert obj_["changes"][13].count(REV13_25) == 1 and obj_["changes"][23].count(REV23_25) == 1
    assert "a08c9618" not in obj_["changes"][13] and "42.75" not in obj_["changes"][23]
assert L["R0-04"]["title"] == "Free rehearsal of every stand-in step, before any money is spent" and \
    words(L["R0-04"]["title"]) == 11
assert page_src.count(NC_WAITS25) == 1 and page_src.count(NC_NEW25) == 1 and NC_OLD25 not in page_src
assert "The Docker steps make no model call; the full-review task does" in I["R6-W07"]["method"] and \
    " No model call." not in W07_S4_25
# U5: the page's R7-03 card
assert L["R7-03"]["how"] == L703_HOW25 and L["R7-03"]["pass"] == L703_PASS26  # check 26: V5 page[6]
assert "on your PC, show you new entries in .claude and whether .claude.json changed" in L703_HOW25 and \
    "remove only those the subscription check made, if you agree" in L703_HOW25
assert L703_PASS26.endswith("you saw the list; only agreed entries are gone, the rest untouched.")  # check 26
# plain owner words: no internal codes or check tags, within the limits
OWN_T25 = [CLICK11_26, C_LAUNCH26, PQ4_SWITCH26, OWN_RULE25, WIN_RULE25, CC_FILES25, L17_HOW26, L17_PASS26,
           L703_HOW25, L703_PASS26, L117_PASS25, L004_TITLE25, PQ["Q4"]["why"], PQ["Q9"]["list"][5]]
for s_ in OWN_T25:
    assert not OWN_ID_RE.search(s_) and "check 2" not in s_ and "(check" not in s_, s_
for x_, k_, lim_ in (("R6-W17", "how", 35), ("R6-W17", "pass", 50), ("R7-03", "how", 35), ("R7-03", "pass", 45),
                     ("R1-17", "pass", 60), ("R0-04", "title", 12)):  # check 27: R6-W17 pass 50, R1-17 pass 60 (W3, W4)
    assert words(L[x_][k_]) <= lim_, (x_, k_)
assert "check 25" not in OWN25F and "check 25" not in WIN_INTRO25
for bad_ in ("Anthropic key", "Claude key", "sk-ant-", "github_pat_"):
    assert bad_ not in OWN25F, bad_
# totals unchanged (make_v4 formulas, recomputed above); U1-U5 add no model call
assert (t["planned_usd"], t["conditional_usd"], t["optional_usd"], t["optional_conditional_usd"],
        t["retry_allowance_usd"]) == (44.65, 1.2, 3.35, 0.0, 5.0)
assert (t["planned_plus_reserve_usd"], t["margin_usd"], t["margin_to_outer_bound_usd"]) == (65.85, 7.15, 28.95)
assert (RUNS["R6"]["usd"], RUNS["R6"]["items_planned_usd"], RUNS["R6"]["optional_usd"], RUNS["R6"]["stop_at_usd"]) == \
    (7.15, 7.15, 0.5, 10.0) and len(RUNS["R6"]["stops"]) == 6
# the record of this round
v25_ = p["verification"]["v4_fix25"]
assert v25_ == V_B["v4_fix25"]  # check 26: kept as check 25 wrote it
assert list(p["verification"])[-3] == "v4_fix25" and list(v25_["decisions"]) == ["U1", "U2", "U3", "U4", "U5"]
assert v25_["applied"] == V_B["v4_fix25"]["applied"] and len(v25_["applied"]) > 40 and \
    v25_["lists"]["earlier self-checks changed"] == EARLIER_CHANGED25  # check 26: fix25's own list
assert v25_["u1_code"] == U1_CODE and v25_["u3_code"] == U3_CODE and v25_["totals"].startswith("unchanged: planned 44.65")


# ---------- check 26: final checks (V1-V6, the lead's new self-checks) ----------
PB26 = load(os.path.join(B, "plan.v4.json"))
RUNS_B26 = {r_["id"]: r_ for r_ in PB26["runs"]}
LIVE26F = json.dumps({k: v for k, v in p.items() if k not in ("verification", "changes_after_review")},
                     ensure_ascii=False)
OWN26F = json.dumps([cov, own, pq, pr, pf, rev], ensure_ascii=False)
ALL26 = (list(strings24({k: v for k, v in p.items() if k not in ("verification", "changes_after_review")}, "plan"))
         + list(strings24({"cov": cov, "own": own, "pq": pq, "pr": pr, "pf": pf, "rev": rev}, "owner"))
         + [("gen_page.py", page_src)])
w17n_ = I["R6-W17"]["method"]
cla_ = WOPT["A"]["owner_clicks"]
clc_ = WOPT["C"]["owner_clicks"]
# V1: R6-W17's token removal and log check name forerunner-step4b and home2 for R6-W16b's yes route
assert w17n_.count(W17_CC27) == 1 and W17_CC27.count(W17_DEL27) == 1 and W17_CC27.count(W17_LOG27) == 1  # c27
for s_, where_ in ((W17_DEL26, "step (5)"), (W17_LOG26, "step (8)"), (W17_BAR_ADD26, "bar"), (W20_TOKEN26, "R6-W20"),
                   (R6_STOP5_26, "R6 stops[5]"), (Q4_KEPT26, "Q4.why")):
    assert "forerunner-step4b" in s_ or "C:\\FrTest\\home2\\logs" in s_, where_
    assert "R6-W16b's yes route" in s_, where_
assert "forerunner-step4b" in W17_DEL26 and "C:\\FrTest\\home2" in W17_DEL26 and "compose.ts:2022" in W17_DEL26
assert "C:\\FrTest\\home2\\logs\\daemon-shell.log" in W17_LOG26 and "C:\\FrTest\\home\\logs\\daemon-shell.log" in W17_LOG26
assert "forerunner-step4b" in W17_BAR_ADD26 and "C:\\FrTest\\home2\\logs\\daemon-shell.log" in W17_BAR_ADD26
assert "forerunner-step4b" in W20_TOKEN26 and "C:\\FrTest\\home2\\logs" in R6_STOP5_26 and "forerunner-step4b" in Q4_KEPT26
assert I["R6-W17"]["bar"].endswith(W17_BAR_ADD26) and I["R6-W20"]["method"].count(W20_TOKEN26) == 1
assert RUNS["R6"]["stops"][5] == R6_STOP5_26 and Q["Q4"]["why"].count(Q4_KEPT26) == 1
assert L["R6-W17"]["how"] == L17_HOW26 and "the test profile in use" in L17_HOW26
assert CARD_NOTE26.endswith("'The test profile in use' is the second test profile if one was made earlier, otherwise "
                            "the first.")
assert "remove-test-token.cmd does the same after he types yes, taking the profile from the FORERUNNER_HOME it runs " \
    "under" in W17_DEL26
assert "the newest 'billing source picked' line written after the switch-back" in W17_LOG26 and \
    "older lines in the log do not count" in W17_LOG26 and MARK26 in W17_LOG26 and MARK26 in W17_DEL26
assert "the next task's log" not in I["R6-W17"]["bar"] + w17n_ + RUNS["R6"]["setup"]
# V1: the no-Git run keeps the same profile and changes only PATH
assert W17_CC26.count(W17_STEP4_26) == 1 and "keeps the test profile in use and its FORERUNNER_HOME" in W17_STEP4_26 \
    and "changes only PATH" in W17_STEP4_26 and "it does not use nogit-home or the step4nogit profile" in W17_STEP4_26
assert "C:\\FrTest\\home2 on R6-W16b's yes route" in W17_STEP4_26
# V2: check-route.cmd in route C's click 6 and launcher list, with a stop on STOP; it prints only OK or STOP
assert clc_[5] == C_LAUNCH27 and C_LAUNCH27.count("check-route.cmd") == 1 and "on STOP" in C_LAUNCH26 and \
    "stop there and tell Claude" in C_LAUNCH26 and "'Claude: connected (API key)'" in C_LAUNCH26
assert p["verification"]["v4_fix26"]["lists"]["route C launchers (V2)"] == LAUNCHERS26 and "check-route.cmd" in LAUNCHERS26
assert "route C launchers (U4)" not in p["verification"]["v4_fix26"]["lists"]
assert w17n_.count(CHECK_ROUTE27) == 1 and OK26 in CHECK_ROUTE27 and STOP26 in CHECK_ROUTE27 and \
    "never any other log text" in CHECK_ROUTE26 and "The checklist stops there on STOP" in CHECK_ROUTE26 and \
    "fails safe" in CHECK_ROUTE26
assert w17n_.count(W17_LAUNCH26) == 1 and "check-route.cmd (8; check 26)" in W17_LAUNCH26
assert OK26 in W17_BAR_ADD26 and "check-route.cmd" in RUNS["R6"]["setup"] and "check-route.cmd prints" in R6_STOP5_26
# V3: R6's sixth stop and the page next to question 4 say what a yes and a no mean
for s_ in (R6_STOP5_26, PQ4_SWITCH26):
    assert s_.index("Yes:") < s_.index("No:") < s_.index("Either way the free Windows checks and the clean-up")
assert "Yes: the token is removed again" in R6_STOP5_26 and "only then do the remaining paid Windows checks go on" in \
    R6_STOP5_26 and "No: the remaining paid Windows checks are reported as not tried" in R6_STOP5_26
assert "Yes: I remove the token again, restart the app and check the next task again before the other paid Windows " \
    "checks go on. No: those checks are reported as not tried. Either way the free Windows checks and the clean-up " \
    "run." in PQ4_SWITCH26 and PQ["Q4"]["why"].count(PQ4_SWITCH26) == 1
# V4: route A's click 11, question 4 and the R6-W17 card name the second paste into find-test-token.ps1
LEAD_V4_26 = ("After the switch-back, right-click C:\\FrTest\\logs\\find-test-token.ps1 -> Run with PowerShell and paste "
              "the same token into its hidden prompt; it prints only file names and a count.")
assert cla_[10] == CLICK11_27 and CLICK11_27.endswith(LEAD_V4_26)  # check 27: W4 page[5]
assert "paste the same token once more, into the hidden prompt" in PQ4_SWITCH26 and \
    "paste the same token once more, into the hidden prompt" in CARD_NOTE26 and \
    "pastes the same token once more, into the hidden prompt of find-test-token.ps1" in Q4_KEPT26
assert pr["card_note"] == {"R6-W17": CARD_NOTE27}  # check 27: W4 page[4]
assert w17n_.count(W17_FIND_NEW26) == 1 and "route A: the session puts it in C:\\FrTest\\logs beforehand, as it does " \
    "make-scan-patterns.cmd" in W17_FIND_NEW26
# V5: the owner's R6-W17 pass and card in the app's order
at_v5_ = [L17_PASS26.index(s_) for s_ in ("'API key only' chosen with both saved", "then token removed",
                                           "only your API key shown, connected", "next task uses it",
                                           "no file holds the token")]
assert at_v5_ == sorted(at_v5_) and L["R6-W17"]["pass"] == L17_PASS27 and words(L17_PASS26) <= 35  # c27: W4
assert "'API key only' set, then the token removed" in L17_HOW26 and words(L17_HOW26) <= 35
# V5: every findstr prefix scan has /i; R6-W02 says why once
for where_, s_ in ALL26:
    assert "findstr /s /m" not in s_, where_
    for m_ in re.finditer(r"findstr /s", s_):
        assert s_[m_.start():].startswith(SCAN26), (where_, s_[m_.start():m_.start() + 80])
assert sum(s_.count(SCAN26) for _, s_ in ALL26) == 4 and I["R6-W02"]["method"].count(W02_WHY26) == 1 and \
    LIVE26F.count("/i because findstr can miss matches") == 1
assert I["R6-W02"]["method"].count(W02_A26) == 1 and I["R6-W02"]["method"].count(W02_B26) == 1
# V5: question 9 lists the subscription token (owner and plan)
assert PQ["Q9"]["list"][6] == Q9_TOKEN26 and PQ["Q9"]["list"].count(Q9_TOKEN26) == 1 and \
    Q9_TOKEN26 == ("your subscription token, saved in the test profile only for the subscription check and removed "
                   "right after it")
assert Q["Q9"]["question"].count(Q9_Q26) == 1 and "your subscription token, saved in the test profile in use only for " \
    "the subscription check and removed right after it" in Q9_Q26
# V5: R7-03's route C entry says 'with the launcher'; the others are as they were
assert WIN["R7-03"]["C"] == "yes, with the launcher" and WIN["R7-03"]["A"] == "yes" and \
    WIN["R7-03"]["B"] == "excluded (hard rules)"
IBO_B26 = {x_["item"]: x_ for x_ in PB26["windows"]["items_by_option"]}
assert {k_: v_ for k_, v_ in WIN.items() if k_ != "R7-03"} == {k_: v_ for k_, v_ in IBO_B26.items() if k_ != "R7-03"}
# V5: the three switch-back sentences say 'right after its task (or its second task, if Git was missing)'
for where_, s_ in (("owner Q4", PQ4_SWITCH26), ("route A click 11", CLICK11_26), ("route C click 6", C_LAUNCH26)):
    assert "right after its task (or its second task, if git was missing)" in s_.lower(), where_
    assert "right after its one task" not in s_ and "right after that task" not in s_, where_
# V5: the R7-03 card keeps the projects and voice folder promise and the history promise (45 words, this card only)
assert L["R7-03"]["pass"] == L703_PASS26 and "your projects and voice folder as before" in L703_PASS26 and \
    "set-up files undone without rewriting history" in L703_PASS26 and words(L703_PASS26) <= 45
for promise_ in ("Nothing running", "no test keys left", "step P profile unchanged unless you allowed",
                 "scan finds 0 files", "evidence kept", "you saw the list", "only agreed entries are gone",
                 "the rest untouched"):
    assert promise_ in L703_PASS26, promise_
assert "the owner's own app shows his projects" in I["R7-03"]["bar"] and "dependencies\\voice folder" in \
    I["R7-03"]["bar"] and "reverting commit on main, with no force-push" in I["R7-03"]["bar"]
assert LIM26 == {("R7-03", "how"): 45, ("R7-03", "pass"): 45} and all(
    words(L[x_][k_]) <= lim27(x_, k_) for x_ in L for k_ in ("how", "pass"))  # check 27: LIM27
assert [x_ for x_ in L if words(L[x_]["how"]) > 35 or words(L[x_]["pass"]) > 35] == [
    x_ for x_ in L if x_ in ("R0-04", "R1-17", "R2-05", "R5b-04", "R5c-07", "R5c-22", "R6-W16b", "R6-W17", "R7-03")]  # c27
# V6: R6-W17 and totals.known_limits record the missing remove button; the card says it in plain words
assert "The missing removal is recorded as a finding for the fix phase (check 26)" in W17_DEL26 and \
    "the token is removed with cmdkey only because the app cannot do it" in W17_DEL26
assert I["R6-W17"]["evidence"].count(W17_EV26) == 1 and "cannot remove a saved Claude credential" in W17_EV26
assert t["known_limits"][-1] == KL_REMOVE27 and len(t["known_limits"]) == 6 and \
    t["known_limits"][:-1] == PB26["totals"]["known_limits"][:-1]  # check 27: the backup is fix26's output (six lines)
for have_ in ("apps/ui/src/pages/SettingsPage.tsx:947-1019", "runner-key-cli.ts:97-104", "finding for the fix phase",
              "cmdkey"):
    assert have_ in KL_REMOVE26, have_
assert CARD_NOTE26.startswith("The app has no button to remove a saved Claude sign-in, so I remove it for you with a "
                              "Windows command; this goes on the list of things to fix.")
assert page_src.count(CARD_CSS26) == 1 and page_src.count(CARD_DEF26) == 1 and page_src.count(CARD_BODY26) == 1 and "CARD_NOTE = pr.get(\"card_note\", {})" \
    in page_src
# owner words: plain, no internal codes or check tags, no Windows command words on the card note
OWN_T26 = [L17_HOW26, L17_PASS26, PQ4_SWITCH26, Q9_TOKEN26, CLICK11_26, C_LAUNCH26, L703_PASS26, CARD_NOTE26]
for s_ in OWN_T26:
    assert not OWN_ID_RE.search(s_) and "check 2" not in s_ and "(check" not in s_, s_[:80]
for bad_ in ("cmdkey", "Read-Host", "%USERPROFILE%", "FORERUNNER_HOME", "forerunner-step4", "R6-", "R7-"):
    assert bad_ not in CARD_NOTE26, bad_
assert "check 26" not in OWN26F
for bad_ in ("Anthropic key", "Claude key", "sk-ant-", "github_pat_"):
    assert bad_ not in OWN26F, bad_
assert not re.search(r"\bQ[67]\b", LIVE26F) and "(in part)" not in OWN26F  # as checks 23 and 24 read them
for bad_ in ("fr-4b", "fr-4c", "shelf-c", "shelf-q"):
    assert bad_ not in pr["card_note"]["R6-W17"] and bad_ not in PQ4_SWITCH26 + Q9_TOKEN26 + L17_HOW26 + L17_PASS26, bad_
# money: V1-V6 change no cost, no run and no total; no model call is added
assert all(I[x_]["cost_usd"] == I0[x_]["cost_usd"] and I[x_]["cost_range"] == I0[x_]["cost_range"] and
           I[x_]["cost_basis"] == I0[x_]["cost_basis"] for x_ in I) and set(I) == set(I0)
MONEY_KEYS26 = ("usd", "usd_range", "hours", "items_planned_usd", "retry_allowance_usd", "optional_usd", "stop_at_usd",
                "item_ids", "call_budget")
for r_ in RUNS:
    assert {k_: RUNS[r_][k_] for k_ in MONEY_KEYS26} == {k_: RUNS_B26[r_][k_] for k_ in MONEY_KEYS26}, r_
assert {k_: v_ for k_, v_ in t.items() if k_ != "known_limits"} == \
    {k_: v_ for k_, v_ in PB26["totals"].items() if k_ != "known_limits"}
assert (t["planned_usd"], t["conditional_usd"], t["optional_usd"], t["retry_allowance_usd"],
        t["planned_plus_reserve_usd"], t["margin_usd"], t["margin_to_outer_bound_usd"]) == \
    (44.65, 1.2, 3.35, 5.0, 65.85, 7.15, 28.95)
assert (RUNS["R6"]["usd"], RUNS["R6"]["stop_at_usd"], len(RUNS["R6"]["stops"])) == (7.15, 10.0, 6)
COV_B27 = load(os.path.join(B, "owner", "coverage.json"))  # check 27: only the subscription row's how changes (W4)
assert [r_["feature"] for r_ in cov["rows"] if r_ not in COV_B27["rows"]] == ["Pay through your Claude subscription"]
assert {k_: v_ for k_, v_ in cov.items() if k_ != "rows"} == {k_: v_ for k_, v_ in COV_B27.items() if k_ != "rows"}
assert [{k_: v_ for k_, v_ in r_.items() if k_ != "how"} for r_ in cov["rows"]] == \
    [{k_: v_ for k_, v_ in r_.items() if k_ != "how"} for r_ in COV_B27["rows"]]  # counts and by_area unchanged
# the record of this round
v26_ = p["verification"]["v4_fix26"]
assert v26_ == V_B["v4_fix26"]  # check 27: kept as check 26 wrote it
assert list(p["verification"])[-2] == "v4_fix26" and list(v26_["decisions"]) == ["V1", "V2", "V3", "V4", "V5", "V6"]
assert v26_["applied"] == V_B["v4_fix26"]["applied"] and len(v26_["applied"]) > 30 and \
    v26_["lists"]["earlier self-checks changed"] == EARLIER_CHANGED26 and \
    v26_["totals"].startswith("unchanged: planned 44.65")  # check 27: fix26's own list
assert v26_["v1_code"] == V1_CODE and v26_["v5_code"] == V5_CODE and v26_["v6_code"] == V6_CODE
assert all(tag_ in json.dumps(v26_, ensure_ascii=False) for tag_ in ("v1_code", "v6_code", "add no model call"))
# ---------- check 27: final checks (W1-W4, the lead's new self-checks) ----------
import datetime  # check 27: W1 checks the time form
LIVE27F = json.dumps({k: v for k, v in p.items() if k not in ("verification", "changes_after_review")},
                     ensure_ascii=False)
OWN27F = json.dumps([cov, own, pq, pr, pf, rev], ensure_ascii=False)
w17f_ = I["R6-W17"]["method"]
cla27_ = WOPT["A"]["owner_clicks"]
clc27_ = WOPT["C"]["owner_clicks"]
# W1: switch-back-time.txt holds the UTC time in the log's own ISO form, written with the lead's PowerShell form
assert w17f_.count(W17_MARK27) == 1 and PS_UTC27 in W17_MARK27 and PS_CMD27 in W17_MARK27 and \
    "in UTC, in the ISO form the daemon's log lines start with" in W17_MARK27 and MARK26 in W17_MARK27
assert PS_UTC27 == "(Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')"
assert "never the PC's local time, such as %DATE% %TIME% or a plain Get-Date" in W17_MARK27
assert "packages/platform/src/log.ts:133 'ts: new Date().toISOString()', :163" in W17_MARK27
assert W17_DEL27.count(W17_MARK27) == 1  # step (5)
# the lead's format and the log's toISOString() give the same text: 24 characters, three decimals, a Z
assert re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z", TS_EX27) and len(TS_EX27) == 24
assert datetime.datetime.strptime(TS_EX27, "%Y-%m-%dT%H:%M:%S.%fZ").isoformat(timespec="milliseconds") + "Z" == TS_EX27
FORM_RE27 = TS_FORM27.replace(".", r"\.")
for a_, b_ in (("yyyy", r"\d{4}"), ("MM", r"\d\d"), ("dd", r"\d\d"), ("HH", r"\d\d"), ("mm", r"\d\d"), ("ss", r"\d\d"),
               ("fff", r"\d{3}")):
    FORM_RE27 = FORM_RE27.replace(a_, b_, 1)
assert re.fullmatch(FORM_RE27, TS_EX27), FORM_RE27
# string order is time order for two such times (a day boundary and a ten-hour step)
for early_, late_ in (("2026-12-21T23:59:59.999Z", "2026-12-22T00:00:00.000Z"),
                      ("2026-12-21T09:59:59.000Z", "2026-12-21T10:00:00.000Z")):
    assert early_ < late_ and datetime.datetime.strptime(early_, "%Y-%m-%dT%H:%M:%S.%fZ") < \
        datetime.datetime.strptime(late_, "%Y-%m-%dT%H:%M:%S.%fZ")
# W1: step (8) and check-route.cmd compare UTC text with UTC text and read daemon-shell.log.1 too
assert W17_LOG27.count(W17_S8_27) == 1 and "the UTC time at the start of the line, its first field" in W17_LOG27 and \
    "compared as text" in W17_LOG27 and "string order is time order" in W17_LOG27
assert LOG1_27 in W17_LOG27 and W17_LOG27.count(W17_LOG1_27) == 1 and "supervisor.rs:47-49, :61-82 rotate_log, :127" in \
    W17_LOG27
assert w17f_.count(CHECK_ROUTE27) == 1 and CHECK_ROUTE27.count(W17_CR27) == 1 and \
    "comparing that UTC time as text with the first field of each line" in CHECK_ROUTE27 and \
    "%FORERUNNER_HOME%\\logs\\" + LOG1_27 in CHECK_ROUTE27
assert "older lines in the log do not count" not in w17f_ and W17_S8_OLD27 not in w17f_ and W17_CR_OLD27 not in w17f_
# W1: route C's click 6 says the time is written in UTC and check-route.cmd reads both logs
assert clc27_[5] == C_LAUNCH27 and "writes the time to " + MARK26 + " in UTC, the form the app's log lines start with, " \
    "for example " + TS_EX27 in C_LAUNCH27
assert "it reads only log lines whose UTC time is later than that time, in daemon-shell.log and, if there is one, " + \
    LOG1_27 in C_LAUNCH27
# W2: R0-04's card names at least three faults, the count of the rest, and the placeholder's real outcome
assert L["R0-04"]["how"] == L004_HOW27 and words(L004_HOW27) <= lim27("R0-04", "how") == 70
named27_ = [f_ for f_ in ("12 to 24 seconds", "covers the run bar", "CHF 3.00 against a 0.50", "without reading it back")
            if f_ in L004_HOW27]
assert len(named27_) >= 3 and len(named27_) == len(R004_NAMED27) == 4
assert "and " + NUM_WORD27 + " more" in L004_HOW27 and R004_MORE27 == len(R004_FINDINGS27) - len(R004_NAMED27) == 6
assert "placeholder went to Anthropic and was refused, 0 tokens, 0 cost" in L004_HOW27 and \
    "Start was refused" not in L004_HOW27 and "was walked" in L004_HOW27 and " passed." not in L004_HOW27
assert "Start was refused" not in OWN27F and "Start was refused" not in LIVE27F and OWN27F.count(L004_HOW27) == 1
# W3: R1-17's pass has the 5-second rule with the rehearsal's 12 to 24 seconds; the six others have the short form
assert L["R1-17"]["pass"] == L117_PASS27 and L117_PASS27.count(R117_SENT27) == 1 and "12 to 24 seconds" in R117_SENT27 \
    and "over 5 seconds is a fault" in R117_SENT27 and words(L117_PASS27) <= lim27("R1-17", "pass") == 60
for x_ in SIX_STOP27:
    assert L[x_]["pass"].endswith(" " + SHORT27) and L[x_]["pass"].count(SHORT27) == 1, x_
    assert L[x_]["pass"] == PASS_OLD27[x_] + " " + SHORT27 and words(L[x_]["pass"]) <= lim27(x_, "pass") == 60, x_
assert sum(L[x_]["pass"].count(SHORT27) for x_ in L) == 6 and sum(L[x_]["pass"].count(R117_SENT27) for x_ in L) == 1
assert OWN27F.count(SHORT27) == 6 and OWN27F.count(R117_SENT27) == 1
assert sorted(STOP27) == sorted(["R1-17"] + SIX_STOP27) and len(set(STOP27)) == 7
# W4: route C's click 6 sets 'API key only' before remove-test-token.cmd, and names nogit-inuse.cmd
assert C_LAUNCH27.index("'Which Claude does the work' -> 'API key only'") < C_LAUNCH27.index("remove-test-token.cmd")
assert C_LAUNCH27.index(NOGIT27) < C_LAUNCH27.index("'API key only'") and C_LAUNCH27.count(NOGIT27) == 1
assert [l_ for l_ in LAUNCHERS27 if C_LAUNCH27.count(l_) == 1] == LAUNCHERS27
assert sorted(LAUNCHERS27, key=C_LAUNCH27.index) == LAUNCHERS27
# W4: nogit-inuse.cmd in step (4), R6-W17's route C launcher list and this round's record
assert W17_STEP4_27.count(NOGIT27) == 1 and "keeps FORERUNNER_HOME of the profile in use" in W17_STEP4_27 and \
    "without Git on the search path" in W17_STEP4_27
assert w17f_.count(W17_LIST27) == 1 and w17f_.count(NOGIT27) == 2 and W17_LIST_OLD27 not in w17f_
assert p["verification"]["v4_fix27"]["lists"]["route C launchers (W4)"] == LAUNCHERS27 and NOGIT27 in LAUNCHERS27
assert p["verification"]["v4_fix26"]["lists"]["route C launchers (V2)"] == LAUNCHERS26  # kept as check 26 wrote it
# W4: the coverage row says two tasks on the PC if Git was missing
assert row("Pay through your Claude subscription")["how"] == SUB_HOW27 and "on your PC one task (two if Git was " \
    "missing)" in SUB_HOW27 and words(SUB_HOW27) <= 30 and "the subscription test profile" in SUB_HOW27
# W4: R6-W17's pass is the lead's sentence (48 words, limit 50) and its title the lead's (18 words, limit 18)
assert L["R6-W17"]["pass"] == L17_PASS27 == (
    "The task runs, or the app says what is missing. 'API key only' is chosen while both are saved; then the token is "
    "removed, and Settings says only your API key is saved ('Claude: connected (API key)'); the next task uses the key; "
    "no file holds the token.") and words(L17_PASS27) == 48 <= lim27("R6-W17", "pass") == 50
assert "'Claude: connected (API key)'" in L17_PASS27
assert L["R6-W17"]["title"] == T17_27 == ("Settings switched to the Claude subscription, then a small task runs (a second "
                                         "one if Git is missing)") and words(T17_27) == lim27("R6-W17", "title") == 18
# W4: route A's click 11 and R6-W17's step (2) name the setup assistant's buttons as the app shows them
assert cla27_[10] == CLICK11_27 and CLICK11_27.count(CLICK11_A27) == 1
for have_ in ("'Open the setup assistant'", "'Claude subscription'", "'Subscription token'"):
    assert have_ in CLICK11_27 and have_ in W17_S2_27, have_
assert ".tsx" not in CLICK11_27 and "never in chat" in CLICK11_27
assert w17f_.count(W17_S2_27) == 1 and "apps/ui/src/pages/SettingsPage.tsx:1023" in W17_S2_27 and \
    "apps/ui/src/pages/SetupPage.tsx:621" in W17_S2_27 and "SetupPage.tsx:688" in W17_S2_27
# W4: the known limit, R6-W01 and R0-13 cite the code as it is
assert t["known_limits"][5] == KL_REMOVE27 and "nothing deletes a saved Claude credential: " \
    "packages/runtime/src/secrets/resolver.ts:92-94 only forwards a delete, and no caller uses it for one" in KL_REMOVE27
assert "calls a vault's delete except" not in LIVE27F
assert "compose.ts:2022; check 27)" in I["R6-W01"]["method"] and "compose.ts:2020" not in LIVE27F
assert I["R0-13"]["sources"][0] == "packages/runtime/src/daemon/compose.ts:2022" and "compose.ts:2022" in \
    I["R0-13"]["why_at_risk"]
# W4: the card note names the second Windows test profile
assert pr["card_note"]["R6-W17"] == CARD_NOTE27 and CARD_NOTE27.endswith(
    "'The test profile in use' is the second Windows test profile if one was made earlier, otherwise the first.")
# the owner word limits: every card within its limit; the raised ones are exactly LIM27's
for x_ in L:
    for k_ in ("title", "how", "pass"):
        assert words(L[x_][k_]) <= lim27(x_, k_), (x_, k_)
assert {k_: v_ for k_, v_ in LIM27.items() if k_ not in LIM26} == dict(
    [(("R0-04", "how"), 70), (("R1-17", "pass"), 60), (("R6-W17", "pass"), 50), (("R6-W17", "title"), 18)]
    + [((x_, "pass"), 60) for x_ in SIX_STOP27])
assert all(v_ - (12 if k_[1] == "title" else 35) <= 25 for k_, v_ in LIM27.items() if k_[0] in STOP27)  # W3: up to +25
# owner words: plain, no internal codes or check tags
OWN_T27 = ([L004_HOW27, L117_PASS27, L17_PASS27, T17_27, CARD_NOTE27, SUB_HOW27, CLICK11_27, C_LAUNCH27]
           + [L[x_]["pass"] for x_ in SIX_STOP27])
for s_ in OWN_T27:
    assert not OWN_ID_RE.search(s_) and "check 2" not in s_ and "(check" not in s_ and ".ts:" not in s_, s_[:80]
assert "check 27" not in OWN27F and "check 26" not in OWN27F
for bad_ in ("Anthropic key", "Claude key", "sk-ant-", "github_pat_"):
    assert bad_ not in OWN27F, bad_
assert not re.search(r"\bQ[67]\b", LIVE27F) and "(in part)" not in OWN27F
for bad_ in ("fr-4b", "fr-4c", "shelf-c", "shelf-q"):
    assert all(bad_ not in s_ for s_ in OWN_T27), bad_
# money: W1-W4 change no cost, no run and no total; no model call is added (the check 26 block above compares every
# item's cost and every run's money fields with the backup)
assert all(I[x_]["cost_usd"] == I0[x_]["cost_usd"] for x_ in I) and set(I) == set(I0)
assert (t["planned_usd"], t["conditional_usd"], t["optional_usd"], t["retry_allowance_usd"],
        t["planned_plus_reserve_usd"], t["margin_usd"], t["margin_to_outer_bound_usd"]) == \
    (44.65, 1.2, 3.35, 5.0, 65.85, 7.15, 28.95)
assert (RUNS["R6"]["usd"], RUNS["R6"]["stop_at_usd"]) == (7.15, 10.0)
# the record of this round is last
v27_ = p["verification"]["v4_fix27"]
assert list(p["verification"])[-1] == "v4_fix27" and list(v27_["decisions"]) == ["W1", "W2", "W3", "W4"]
assert v27_["applied"] == applied and len(applied) >= 20 and v27_["lists"]["earlier self-checks changed"] == \
    EARLIER_CHANGED27 and v27_["totals"].startswith("unchanged: planned 44.65") and \
    "W1-W4 add no model call" in v27_["totals"]
assert v27_["w1_code"] == W1_CODE and v27_["w4_code"] == W4_CODE and v27_["w2_list"] == W2_LIST
assert all(any(a_["where"].startswith(w_) for a_ in applied) for w_ in (
    "items[R6-W17]", "windows.options[A].owner_clicks", "windows.options[C].owner_clicks", "owner R0-04", "owner R1-17",
    "owner R6-W17", "owner plain-runs.card_note", "owner coverage.rows[subscription]", "totals.known_limits",
    "items[R6-W01]", "items[R0-13]"))
json.dump({"p": p, "cov": cov, "own": own, "pq": pq, "pr": pr, "pf": pf, "rev": rev, "page_src": page_src}, open(os.path.join(P, "check28", "dev", "state.json"), "w"), ensure_ascii=False)
raise SystemExit("DEV STOP before writing")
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
# unchanged files are written byte for byte as the backup holds them (check 27: every file W1-W4 leave as it was)
for name_ in ("owner/plain-cut-order.json", "owner/plain-questions.json", "owner/plain-fixes.json",
              "owner/revise-summary.json", "owner/revise-summary.raw.json", "gen_page.py"):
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
