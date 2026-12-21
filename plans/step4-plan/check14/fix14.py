#!/usr/bin/env python3
"""Check 14 fix round: apply the lead's decisions I1-I7 on the step 4 plan.

Reads the pre-round copies in check14/backup/ (plan.v4.json, gen_page.py, owner/*.json; md5-checked; gen_v4_md.py
and the revise-summary files are only md5-checked), asserts every old text before replacing it, applies I1-I7,
recomputes the runs and totals with the make_v4 formulas, regenerates every text that quotes the totals, counts or
hours, recomputes the owner coverage statuses, counts and by_area, records verification.v4_fix14, runs fix13's
self-checks (adapted) plus this round's, and only then writes the live files: plan.v4.json, gen_page.py,
owner/coverage.json, owner/items-0.json, owner/items-1.json, owner/items-2.json, owner/plain-questions.json,
owner/plain-runs.json, owner/plain-cut-order.json (owner/plain-fixes.json is checked and written unchanged).
Re-runnable: every run starts from the backup copies.

I1: on fr-4, R5c-11 and R5c-17 run in a new small local-folder project 'shelf-q' made at the start of R5c-11 with
    'shelf-c''s recipe (Book swap shelf has no open question task or open wait left by R5c); R5c-11 costs USD 0.10
    more (its plan); on fr-4c they run in 'shelf-c' as before.
I2: R2-06 by route: route (ii) only at the stop-and-ask; on route (i) it runs on route (i)'s profile in 'swap-money'.
I3: the in-app spend in totals.risks[0] and R0-08 restated from runs[].usd and usd_range, with the parts that fall on
    other profiles and fr-4's own share against its CHF 40 cap.
I4: totals.fallback_if_asked.if_no: what waits, what runs anyway and what is not tried if the owner says no.
I5: the page's stop-and-ask line says 'when the runs need it'; R0-08's owner line names the raise to CHF 50.
I6: nits ('shelf-c''s plan from the retry allowances, R7-03's owner line, R6-W17's and R6-22's unsure, the
    pull-request row).
I7: the work-together row keeps 'planned, cut first if money runs short' (checked).

Run: python3 -I check14/fix14.py
Then: python3 -I gen_v4_md.py; python3 -I gen_page.py <plan-dir> <page.html>; python3 -I check14/page_selfcheck.py <page.html>
"""
import hashlib
import json
import os
import re
from decimal import Decimal, ROUND_HALF_UP

P = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
B = os.path.join(P, "check14", "backup")
BO = os.path.join(B, "owner")
OUT_PLAN = os.path.join(P, "plan.v4.json")
OUT_PAGE = os.path.join(P, "gen_page.py")
OUT_OWNER = os.path.join(P, "owner")

BACKUP_MD5 = {
    "plan.v4.json": "6f5e6c3cbc5cd139e17e8c5b0936c178", "gen_page.py": "9b0945e8a2afdb4156e2ad03ce80b60c",
    "gen_v4_md.py": "8ddbf3ddbd0aba3e4d008e9fde718a7b",
    "owner/coverage.json": "6b22cddb788c579cabf3fa4ed4436c71", "owner/items-0.json": "be687aa7ba591fd06b37f0313e4edd53",
    "owner/items-1.json": "32367405938efd4369067215f6c74aa0", "owner/items-2.json": "37ce8ad75493e6e8b46172f187a3dc26",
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
    """How R2-05's lists name one entry of totals.fallback_if_asked (check 14, I2: with its route, if it has one)."""
    if e["part"] == "all":
        base = e["item"]
    elif e["part"].startswith(("step", "row")):
        base = f"{e['item']} {e['part']}"
    else:
        base = f"{e['item']}'s {e['part']}"
    return f"{base} ({e['route']})" if e.get("route") else base


def hi_of(rng):
    return float(rng.split("-")[1])


# ---------- the state this round starts from ----------
EXPECT_BEFORE = {"planned": 42.17, "conditional": 1.55, "optional": 3.35, "optional_conditional": 0.0, "retry": 5.0,
                 "ppr": 63.72, "margin": 9.28, "outer": 31.08}
assert (t["planned_usd"], t["conditional_usd"], t["optional_usd"], t["optional_conditional_usd"],
        t["retry_allowance_usd"], t["planned_plus_reserve_usd"], t["margin_usd"],
        t["margin_to_outer_bound_usd"]) == tuple(EXPECT_BEFORE.values())
assert (t["hours_runs"], t["hours_fixes"], t["hours"]) == (44.75, 14.5, 59.25)
assert list(p["verification"].keys())[-1] == "v4_fix13"
assert len(I) == 134 and len(L) == 134
ORDER = [r_["id"] for r_ in sorted(p["runs"], key=lambda r_: r_["order"])]
assert ORDER == ["R0", "R3a", "R1", "R2", "R3b", "R4", "R5a", "R5b", "R5c", "R6", "R7"], ORDER
assert RUNS["R5c"]["hours"] == 7.0 and RUNS["R6"]["hours"] == 6
assert RUNS["R5c"]["item_ids"][-2:] == ["R5c-23", "R6-22"]
assert (RUNS["R5c"]["usd"], RUNS["R5c"]["stop_at_usd"], RUNS["R5c"]["usd_range"], RUNS["R5c"]["retry_allowance_usd"]) == \
    (6.15, 9.23, "4.2-9.1", 0)
assert (I["R6-22"]["conditional"], I["R6-22"]["cut_rank"], I["R6-22"]["cost_usd"]) == ("", 7, 1.2)
assert (I["R6-W17"]["conditional"], I["R6-W17"]["cut_rank"], I["R6-W17"]["cost_usd"]) == ("", 7, 0.1)
assert list(t["fallback_if_asked"]) == ["trigger", "profile", "moves_only_with_owner_yes", "setup", "runs_there",
                                        "runs_anyway", "not_tried"]
# kept as they are this round; checked unchanged at the end
KEEP = {"R0-06.method": I["R0-06"]["method"], "Q3.answer": Q["Q3"]["answer"], "Q4.answer": Q["Q4"]["answer"],
        "owner Q3.answer": PQ["Q3"]["answer"], "owner Q4.answer": PQ["Q4"]["answer"], "owner Q2.default": PQ["Q2"]["default"],
        "R5c-23.bar": I["R5c-23"]["bar"], "R6-22.bar": I["R6-22"]["bar"], "plain-fixes": json.dumps(pf, ensure_ascii=False),
        "R2-06.method": I["R2-06"]["method"], "reserve_note": t["reserve_note"], "hours_note": t["hours_note"],
        "R5c-11.bar": I["R5c-11"]["bar"], "R5c-17.bar": I["R5c-17"]["bar"],
        "pass R5c-11": L["R5c-11"]["pass"], "pass R5c-17": L["R5c-17"]["pass"], "pass R0-08": L["R0-08"]["pass"]}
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
# carried from check 13 for the self-checks below (unchanged this round)
V13 = p["verification"]["v4_fix13"]
CUT7_RULE = V13["cut_rank_7_rule"]
H2_CODE, H4_CODE, H5_CODE = V13["h2_code"], V13["h4_code"], V13["h5_code"]
HOURS_RUNS_NEW, HOURS_NEW = 44.75, 59.25  # no hours change this round (I1's set-up fits in R5c's 7 h)
NEW_CLICK = p["windows"]["options"][0]["owner_clicks"][10]
k7 = [k for k, c in enumerate(cut_plain) if c["rank"] == 7]
assert len(k7) == 1
cp7 = cut_plain[k7[0]]
rwt = row(WT_ROW)
PARAS_206 = [x for x in I["R2-06"]["method"].split("\n\n") if x.startswith("Where it runs: on route (i)")]
PARAS_207 = [x for x in I["R2-07"]["method"].split("\n\n") if x.startswith("R2-07 makes no model call")]
assert len(PARAS_206) == 1 and len(PARAS_207) == 1
R206_WHERE, R207_ADD = "\n\n" + PARAS_206[0], "\n\n" + PARAS_207[0]
FB = t["fallback_if_asked"]
OLD_THERE = "; ".join(fb_render(e) for e in FB["runs_there"])
assert OLD_THERE.startswith("R2-06's Variant B; R4-01 step 9; ")

# =====================================================================================================================
# I1: R5c-11 and R5c-17 run on fr-4 in the small local-folder project 'shelf-q'; on fr-4c in 'shelf-c' as before
# =====================================================================================================================
I1_CODE = [
    "apps/ui/src/lib/task-actions.ts:117: if (key === \"answer\" && task?.specialist === WHO_PERSON) return "
    "[\"answer\", \"cancel\"]: a question (person) task waiting for an answer offers Answer and Cancel; :150-151: case "
    "\"answer\" returns [\"answer\", \"go_ahead\", \"cancel\"]; :124-131: a ready or waiting task offers Pause, Edit, "
    "Dependencies and Cancel (WHO_PERSON = \"person\" at :339).",
    "apps/ui/src/lib/task-actions.ts:162-163: case \"cancelled\": return [\"reopen\"]; :71: reopen, 'Brings it back as "
    "ready.'; packages/commands/src/commands/task.ts:785: 'reopen takes a cancelled or done task back to ready (the "
    "graph keeps those final)'.",
    "apps/ui/src/lib/task-actions.ts:156-161: case \"done\" returns [\"redo\", \"take_out\"], [\"redo\"] or [], never "
    "Cancel; packages/runtime/src/session/person-questions.ts:60-63: a planned person task files its questions and "
    "moves ready -> needs_human; 'Nothing runs, nothing is spent. The answers are written to the project's decision doc "
    "and the task is done.' So Book swap shelf's one question task (the opening-days question, answered in R1) offers "
    "no Cancel by R5c; packages/state/src/workflow.ts:41-42 keeps done and cancelled final.",
]
SETUP_STEPS_OLD = (
    "the driver copies the files of forerunner-sandbox's main as Book swap shelf left them (a read-only clone with the "
    "test token, used only on forerunner-sandbox) into /home/frp/fr4-work/shelf-c, leaving out .git and the install "
    "marker .forerunner/project.json (packages/runtime/src/sources/marker.ts:14), and makes it a local repository with "
    "one commit and no remote; then Home -> 'New project' -> a folder on this computer -> /home/frp/fr4-work/shelf-c, "
    "named 'shelf-c', with the brief 'Add a swap rules page, then link it from the home page. Which three rules should "
    "it list?' (its one open question gives R5c-17 its question task), and the plan approved; if no task of the plan "
    "waits for another, Chat is asked to make the second task wait for the first (packages/commands/src/commands/"
    "task.ts:2738-2745), so R5c-11 has a wait to lift. A folder with no git origin has no GitHub repository and reads no "
    "marker (packages/runtime/src/sources/repository-use.ts:250-263, :1064-1071), so New project offers neither 'Work "
    "together' nor 'Take it over'. One plan, about USD 0.10, from the reserve.")
WAIT_OLD = ("Chat is asked to make the second task wait for the first (packages/commands/src/commands/task.ts:2738-2745), "
            "so R5c-11 has a wait to lift.")
WAIT_NEW = ("Chat is asked to make one agent task wait for another, never the question task, which R5c-17 needs open "
            "(packages/commands/src/commands/task.ts:2738-2745), so R5c-11 has a wait to lift.")
MONEY_OLD = "One plan, about USD 0.10, from the reserve."
MONEY_NEW = ("One plan, about USD 0.10, paid from the runs' retry allowances (totals.retry_allowance_usd, USD 5.00), not "
             "from the reserve, whose earmarks already total USD 15 (totals.reserve_note).")
assert SETUP_STEPS_OLD.count(WAIT_OLD) == 1 and SETUP_STEPS_OLD.count(MONEY_OLD) == 1
SETUP_STEPS = SETUP_STEPS_OLD.replace(WAIT_OLD, WAIT_NEW).replace(MONEY_OLD, MONEY_NEW)
FB_SETUP_PREFIX_OLD = ("Only with the owner's yes at the stop-and-ask, first thing on " + FR4C + ", for R5c-11 and R5c-17 "
                       "(neither needs GitHub): ")
FB_SETUP_PREFIX = ("Only with the owner's yes at the stop-and-ask, first thing on " + FR4C + ", for R5c-11 and R5c-17 "
                   "(neither needs GitHub) and, on route (ii), R2-06's Variant B (last there): ")
setv(FB, "setup", FB_SETUP_PREFIX_OLD + SETUP_STEPS_OLD, FB_SETUP_PREFIX + SETUP_STEPS, "totals.fallback_if_asked")
rep(I["R2-05"], "method", "'shelf-c' is made first there (totals.fallback_if_asked.setup): " + SETUP_STEPS_OLD,
    "'shelf-c' is made first there (totals.fallback_if_asked.setup): " + SETUP_STEPS, "items[R2-05]")

R511_OLD_PARA = (
    "\n\nOn fr-4 it runs in 'Book swap shelf'. It needs no GitHub (cancelling a task and lifting a wait are task "
    "commands: packages/commands/src/commands/task.ts:572-581, :2738-2745), so on fr-4c it runs as written in the "
    "local-folder project 'shelf-c', a copy of Book swap shelf's code with no GitHub link, made first there "
    "(totals.fallback_if_asked.setup).")
R511_NEW_PARA = (
    "\n\nOn fr-4 it runs in the small local-folder project 'shelf-q', made at the start of this item, not in 'Book swap "
    "shelf', where no step leaves an open task that another waits for (R1-15 ends with its tasks merged) and whose one "
    "question task, the opening-days question, is answered in R1 and so is done "
    "(packages/runtime/src/session/person-questions.ts:60-63); a done task offers Redo or Take out, never Cancel "
    "(apps/ui/src/lib/task-actions.ts:156-161). 'shelf-q' is made with the same recipe as 'shelf-c' "
    "(totals.fallback_if_asked.setup): the driver copies the files of forerunner-sandbox's main as Book swap shelf left "
    "them into /home/frp/fr4-work/shelf-q, leaving out .git and the install marker .forerunner/project.json, and makes "
    "it a local repository with one commit and no remote; then Home -> 'New project' -> a folder on this computer -> "
    "/home/frp/fr4-work/shelf-q, named 'shelf-q', with the brief 'Add a swap rules page, then link it from the home "
    "page. Which three rules should it list?', which keeps one open question (R5c-17 cancels and reopens its question "
    "task), and the plan approved; if no task of the plan waits for another, Chat is asked to make one agent task wait "
    "for another, never the question task (packages/commands/src/commands/task.ts:2738-2745). A ready or waiting task "
    "offers Cancel (apps/ui/src/lib/task-actions.ts:124-131). With no remote, 'shelf-q' has no GitHub repository and "
    "opens no pull request on forerunner-sandbox. Its one plan, about USD 0.10, is counted in this item's cost. It "
    "needs no GitHub (cancelling a task and lifting a wait are task commands: packages/commands/src/commands/"
    "task.ts:572-581, :2738-2745), so on fr-4c it runs as written in the local-folder project 'shelf-c' instead, made "
    "first there by the same recipe (totals.fallback_if_asked.setup), and 'shelf-q' is not made.")
rep(I["R5c-11"], "method", R511_OLD_PARA, R511_NEW_PARA, "items[R5c-11]")
R517_OLD_PARA = (
    "\n\nOn fr-4 it runs in 'Book swap shelf'. It needs no GitHub (a planned person task files its questions and nothing "
    "runs; the answers go to the project's decision doc: packages/runtime/src/session/person-questions.ts:51-63), so on "
    "fr-4c it runs as written in the local-folder project 'shelf-c', a copy of Book swap shelf's code with no GitHub "
    "link, made first there (totals.fallback_if_asked.setup); its brief has the one open question.")
R517_NEW_PARA = (
    "\n\nOn fr-4 it runs in the small local-folder project 'shelf-q' that R5c-11 makes at its start (R5c-11 gives the "
    "steps), not in 'Book swap shelf': that project's one question task, the opening-days question, is answered in R1 "
    "and so is done (packages/runtime/src/session/person-questions.ts:60-63), and a done task offers Redo or Take out, "
    "never Cancel (apps/ui/src/lib/task-actions.ts:156-161). The brief of 'shelf-q' keeps one open question, so its plan "
    "has a question task waiting for an answer, which offers Answer and Cancel (task-actions.ts:117, :150-151); once "
    "cancelled it offers Reopen (:162-163), which 'Brings it back as ready.' (:71; packages/commands/src/commands/"
    "task.ts:785). It needs no GitHub, so on fr-4c it runs as written in the local-folder project 'shelf-c' instead, "
    "made first there by the same recipe (totals.fallback_if_asked.setup); its brief has the one open question.")
rep(I["R5c-17"], "method", R517_OLD_PARA, R517_NEW_PARA, "items[R5c-17]")
setv(I["R5c-11"], "cost_usd", 0.15, 0.25, "items[R5c-11]")
setv(I["R5c-11"], "cost_range", "0.05-0.3", "0.15-0.4", "items[R5c-11]")
setv(I["R5c-11"], "cost_basis", "USD 0.05-0.3 (chat plus one task).",
     "USD 0.15-0.4: chat plus one task (USD 0.05-0.3), plus one plan, about USD 0.10, for the small local-folder project "
     "'shelf-q' made at the start of this item (R5c-17 runs in it too), because 'Book swap shelf' has no open question "
     "task or open wait left by R5c.", "items[R5c-11]")
setv(RUNS["R5c"], "usd_range", "4.2-9.1", "4.3-9.2", "runs[R5c]")  # R5c-11's range moves up by 0.10 at both ends
rep(RUNS["R5c"], "setup",
    "; on fr-4c, R5c-11 and R5c-17 run in the local-folder project 'shelf-c', made first there, "
    "totals.fallback_if_asked.setup).",
    "). R5c-11 and R5c-17 run on fr-4 in the small local-folder project 'shelf-q', made at the start of R5c-11 with the "
    "same recipe as 'shelf-c' (forerunner-sandbox's main copied without .git and .forerunner/project.json into "
    "/home/frp/fr4-work/shelf-q, a local repository with one commit and no remote, a brief that keeps one open "
    "question; one plan, about USD 0.10, counted in R5c-11's cost), so they open no pull request on forerunner-sandbox; "
    "on fr-4c they run in 'shelf-c', made first there (totals.fallback_if_asked.setup), and 'shelf-q' is not made.",
    "runs[R5c]")
setv(L["R5c-11"], "how",
     "On Linux, cancel a task another task waits for, ask Chat 'what is blocking this project?', ask it to make the "
     "waiting task stop waiting, answer Yes, then Start.",
     "On Linux, in a new small project, cancel a task another task waits for, ask Chat 'what is blocking this "
     "project?', ask it to make the waiting task stop waiting, answer Yes, then Start.", "owner R5c-11", 35, owner=True)
setv(L["R5c-11"], "cost_usd", 0.15, 0.25, "owner R5c-11")
setv(L["R5c-17"], "how",
     "On Linux, if the plan has a question task, cancel it, press Reopen on the Tasks tab, and answer its questions in "
     "the Inbox.",
     "On Linux, in the small project made for the blocking check, if its plan has a question task, cancel it, press "
     "Reopen on the Tasks tab, and answer its questions in the Inbox.", "owner R5c-17", 35, owner=True)
assert row("Reopen a cancelled question task and answer it")["status"] == "tested (draft method)"
assert row("Reopen a cancelled question task and answer it")["items"] == ["R5c-17"]

# =====================================================================================================================
# I2: R2-06 by route, everywhere
# =====================================================================================================================
ROUTE_206 = "route (ii) only; on route (i) R2-06 runs on the route (i) profile in swap-money, as written"
e206 = FB["runs_there"][0]
assert (e206["item"], e206["part"], set(e206)) == ("R2-06", "Variant B", {"item", "part", "plain"})
FB["runs_there"][0] = {"item": "R2-06", "part": "Variant B", "route": ROUTE_206, "plain": e206["plain"]}
log("totals.fallback_if_asked.runs_there[R2-06]", f"added route {ROUTE_206!r}")
FB_LIST = "; ".join(fb_render(e) for e in FB["not_tried"])
FB_THERE = "; ".join(fb_render(e) for e in FB["runs_there"])
rep(I["R2-05"], "method", "Still run there: " + OLD_THERE + "; every other item",
    "Still run there: " + FB_THERE + "; every other item", "items[R2-05]")
R205_206_OLD = ("and R2-06's Variant B then runs there last, after R5c (it cannot start on fr-4 while the cap there stays "
                "lowered; R2-06 says how); without his yes R2-06 is recorded as not tried.")
R205_NO = ("If he says no, nothing moves to fr-4c: every item that needs a model call on fr-4 after the stop waits until "
           "fr-4's cap can be raised, the raise is tried again after each fix in step 4's fix phase (R7-02), and if it "
           "still cannot be raised before the hand-over those items are reported as not tried "
           "(totals.fallback_if_asked.if_no lists them).")
R205_206_NEW = ("and, on route (ii) only, R2-06's Variant B then runs there last, after R5c (it cannot start on fr-4 while "
                "the cap there stays lowered; R2-06 says how); without his yes R2-06 is recorded as not tried; on route "
                "(i) R2-06 runs on the route (i) profile in swap-money, as written. " + R205_NO)
rep(I["R2-05"], "method", R205_206_OLD, R205_206_NEW, "items[R2-05]")
S2_OLD_END = "R2-06 runs on fr-4c, last there, only with his yes, else it is not tried."
S2_NEW_END = ("R2-06 (route (ii) only) runs on fr-4c, last there, only with his yes, else it is not tried; on route (i) "
              "R2-06 runs on the route (i) profile in swap-money, as written. If he says no, the items that need a model "
              "call on fr-4 wait until its cap can be raised (tried again after each fix), else they are reported as not "
              "tried (totals.fallback_if_asked.if_no).")
s2_old = RUNS["R2"]["stops"][2]
assert s2_old.endswith(S2_OLD_END) and s2_old.count(S2_OLD_END) == 1
setl(RUNS["R2"]["stops"], 2, s2_old, s2_old[:-len(S2_OLD_END)] + S2_NEW_END, "runs[R2].stops")
R207_START_OLD = "After R2-06: ledger.py (mode=ro)"
R207_START_NEW = ("On fr-4, right after R2-05 whatever the stop-and-ask answer (and after R2-06 when R2-06 runs on route "
                  "(i); on route (ii) with no stop-and-ask, after R2-06, which then runs on fr-4 as written): ledger.py "
                  "(mode=ro)")
assert I["R2-07"]["method"].startswith(R207_START_OLD)
rep(I["R2-07"], "method", R207_START_OLD, R207_START_NEW, "items[R2-07]")

# =====================================================================================================================
# I3: the in-app spend restated from runs[].usd and usd_range, with what falls on other profiles
# =====================================================================================================================
INAPP = ["R1", "R2", "R3b", "R4", "R5c"]
USD_PER_CHF = 1.25  # the plan's rate: CHF 40 = USD 50 (risks[0]), CHF 32 = about USD 40 (R0-08)


def run_usd(r_):  # the make_v4 formula, before the recompute below (which must agree: checked after it)
    return round(sum(I[i]["cost_usd"] for i in RUNS[r_]["item_ids"] if not I[i]["optional"])
                 + RUNS[r_]["retry_allowance_usd"], 2)


inapp_usd = round(sum(run_usd(r_) for r_ in INAPP), 2)
inapp_hi = round(sum(hi_of(RUNS[r_]["usd_range"]) for r_ in INAPP), 2)
pb_usd, pb_hi = round(I["R6-22"]["cost_usd"] / 2, 2), round(hi_of(I["R6-22"]["cost_range"]) / 2, 2)  # person B's half
r23_usd = I["R5c-23"]["cost_usd"]
ri_usd = round(I["R2-05"]["cost_usd"] + I["R2-06"]["cost_usd"], 2)  # route (i): both run on route (i)'s fresh profile
ri_hi = round(hi_of(I["R2-05"]["cost_range"]) + hi_of(I["R2-06"]["cost_range"]), 2)
fr4_i, fr4_i_hi = round(inapp_usd - pb_usd - r23_usd - ri_usd, 2), round(inapp_hi - pb_hi - ri_hi, 2)
fr4_ii, fr4_ii_hi = round(inapp_usd - pb_usd - r23_usd, 2), round(inapp_hi - pb_hi, 2)
I3 = {"in_app_usd": inapp_usd, "in_app_high_usd": inapp_hi, "person_b_usd": pb_usd, "person_b_high_usd": pb_hi,
      "r5c23_usd": r23_usd, "route_i_r205_r206_usd": ri_usd, "route_i_r205_r206_high_usd": ri_hi,
      "fr4_route_i_usd": fr4_i, "fr4_route_i_high_usd": fr4_i_hi, "fr4_route_ii_usd": fr4_ii,
      "fr4_route_ii_high_usd": fr4_ii_hi,
      "fr4_chf": [half_up(fr4_i / USD_PER_CHF), half_up(fr4_ii / USD_PER_CHF)],
      "fr4_high_chf": [half_up(fr4_i_hi / USD_PER_CHF), half_up(fr4_ii_hi / USD_PER_CHF)]}
assert (inapp_usd, inapp_hi, pb_usd, pb_hi, r23_usd, ri_usd, ri_hi) == (34.09, 49.1, 0.6, 1.0, 0, 1.4, 2.1), I3
assert (fr4_i, fr4_i_hi, fr4_ii, fr4_ii_hi) == (32.09, 46.0, 33.49, 48.1), I3
W = {k: int(half_up(v, "1")) for k, v in (("in", inapp_usd), ("hi", inapp_hi), ("i", fr4_i), ("ihi", fr4_i_hi),
                                          ("ii", fr4_ii), ("iihi", fr4_ii_hi))}
CHF_LO, CHF_HI = (int(half_up(fr4_i / USD_PER_CHF, "1")), int(half_up(fr4_ii / USD_PER_CHF, "1"))), \
    (int(half_up(fr4_i_hi / USD_PER_CHF, "1")), int(half_up(fr4_ii_hi / USD_PER_CHF, "1")))
assert (W, CHF_LO, CHF_HI) == ({"in": 34, "hi": 49, "i": 32, "ihi": 46, "ii": 33, "iihi": 48}, (26, 27), (37, 38)), \
    (W, CHF_LO, CHF_HI)
assert CHF_HI[1] < 40 <= CHF_HI[1] + 3 and fr4_ii_hi < 50 * USD_PER_CHF  # near CHF 40; within CHF 50
RISK_OLD = ("The app's month cap on fr-4 is CHF 40 (USD 50); planned in-app spend (R1+R2+R3b+R4+R5c) is about USD 32 "
            "(high range about USD 46-47).")
RISK_NEW = (
    "The app's month cap on fr-4 is CHF 40 (USD 50); planned in-app spend (R1+R2+R3b+R4+R5c, each run's usd with its "
    "retry allowance) is about USD %d, high about USD %d (the runs' usd_range), of which R6-22's person B (about USD "
    "%.2f, high USD %.2f) falls on /home/frp/fr-4p, R5c-23 (USD 0 of API money) on /home/frp/fr-4s and /home/frp/fr-4s2, "
    "and, on route (i), R2-05 and R2-06 (about USD %.2f, high USD %.2f) on route (i)'s own fresh profile, so fr-4's own "
    "month carries about USD %d on route (i) or USD %d on route (ii) (about CHF %d-%d at the plan's USD 1.25 per CHF), "
    "high about USD %d or USD %d (about CHF %d-%d, near the CHF 40 cap), which R0-08's raise to CHF 50 covers."
    % (W["in"], W["hi"], pb_usd, pb_hi, ri_usd, ri_hi, W["i"], W["ii"], CHF_LO[0], CHF_LO[1], W["ihi"], W["iihi"],
       CHF_HI[0], CHF_HI[1]))
assert t["risks"][0].count(RISK_OLD) == 1
setl(t["risks"], 0, t["risks"][0], t["risks"][0].replace(RISK_OLD, RISK_NEW, 1), "totals.risks")
assert RISK_NEW in t["risks"][0] and RISK_OLD not in t["risks"][0]
R008_OLD1 = ("The 80% line of CHF 40 is CHF 32 (about USD 40), above the app-driven runs' planned about USD 32 (R1, R2, "
             "R3b, R4, R5c, with their retry allowances; totals.risks).")
R008_NEW1 = (
    "The 80%% line of CHF 40 is CHF 32 (about USD 40). The app-driven runs (R1, R2, R3b, R4, R5c, with their retry "
    "allowances) plan about USD %d in all, high about USD %d, of which R6-22's person B (about USD %.2f) falls on "
    "/home/frp/fr-4p, R5c-23 (USD 0 of API money) on /home/frp/fr-4s and /home/frp/fr-4s2, and, on route (i), R2-05 "
    "and R2-06 (about USD %.2f) on their own fresh profile, so fr-4's own month carries about USD %d-%d (about CHF "
    "%d-%d), below CHF 32, and high about USD %d-%d (about CHF %d-%d), near the CHF 40 cap, which the raise to CHF 50 "
    "below covers (totals.risks)."
    % (W["in"], W["hi"], pb_usd, ri_usd, W["i"], W["ii"], CHF_LO[0], CHF_LO[1], W["ihi"], W["iihi"], CHF_HI[0],
       CHF_HI[1]))
rep(I["R0-08"], "method", R008_OLD1, R008_NEW1, "items[R0-08]")
rep(I["R0-08"], "method", "If the app's month passes CHF 32 anyway (the runs' high range is about USD 47),",
    "If the app's month passes CHF 32 anyway (fr-4's share of the runs' high range is about USD %d-%d),"
    % (W["ihi"], W["iihi"]), "items[R0-08]")

# =====================================================================================================================
# I4: totals.fallback_if_asked.if_no, computed from the items
# =====================================================================================================================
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
assert NO_HELD_NC == ["R3b-00", "R3b-01", "R3b-04", "R3b-05", "R3b-06", "R3b-08", "R4-01", "R4-02"], NO_HELD_NC
assert {"R2-07", "R5c-19", "R5c-20", "R5c-23"} <= set(NO_ANYWAY) and "R6-22" in NO_WAITS and "R5c-21" in NO_WAITS
assert set(RUNS["R5a"]["item_ids"] + RUNS["R5b"]["item_ids"] + RUNS["R6"]["item_ids"] + RUNS["R7"]["item_ids"]) <= \
    set(NO_ANYWAY)
assert (len(NO_WAITS), len(NO_ANYWAY)) == (37, 46), (len(NO_WAITS), len(NO_ANYWAY))
IF_NO_PLAIN = (
    "If you say no, the checks that use the real model on the test profile wait until its cap can be raised there "
    "(after a fix, if needed); if that never happens before the hand-over, the report lists them as not tried. The two "
    "test copies of the app, the Windows run, the subscription check, the checks that use no model and the final "
    "judging and records run either way.")
FB["if_no"] = {
    "rule": ("If the owner says no at the stop-and-ask, nothing moves to /home/frp/fr-4c: every item that needs a model "
             "call on /home/frp/fr-4 after the stop waits until fr-4's cap can be raised (for example after a fix in "
             "step 4's fix phase, R7-02); the raise is tried again after each fix, and if it still cannot be raised "
             "before the hand-over, those items are reported as not tried. R2-06 on route (ii) is not tried. Everything "
             "else still runs: R5a, R5b, the Windows run (R6), R2-07, R5c-23, every item whose profile is not fr-4, and "
             "the items on fr-4 that make no model call (R5c-19, R5c-20); R7-02's re-check of a waiting item waits with "
             "it."),
    "computed_from": ("R2-06, R2-07 and every item of R3b, R4, R5a, R5b, R5c, R6 and R7. An item waits when it runs on "
                      "/home/frp/fr-4 (not R5a's or R5b's bench homes, not the owner's PC, not R5c-23's "
                      "/home/frp/fr-4s) and needs a model call there (cost_usd above 0, or its rows rest on other "
                      "items' paid steps: R5c-21); R6-22 waits because its person A is Book swap shelf on fr-4. R7's "
                      "items make no model call in the app. Never-cut items that wait: %s (%d)."
                      % (", ".join(NO_HELD_NC), len(NO_HELD_NC))),
    "waits": NO_WAITS,
    "runs_anyway": NO_ANYWAY,
    "not_tried": [{"item": "R2-06", "part": "Variant B", "route": ROUTE_206,
                   "plain": "lowering the monthly cap while a task runs"}],
    "plain": IF_NO_PLAIN,
}
log("totals.fallback_if_asked.if_no", f"added: waits {len(NO_WAITS)} items, runs_anyway {len(NO_ANYWAY)}, not_tried "
    f"R2-06 (route (ii)); never-cut held {len(NO_HELD_NC)}")
rep(I["R0-08"], "method",
    "(totals.fallback_if_asked; only with his yes do the later runs go on, on /home/frp/fr-4c, as R2-05 says)",
    "(totals.fallback_if_asked; only with his yes do the later runs go on, on /home/frp/fr-4c, as R2-05 says; if he "
    "says no, the items that need a model call on fr-4 wait until its cap can be raised, totals.fallback_if_asked.if_no)",
    "items[R0-08]")

# =====================================================================================================================
# I5: the stop-and-ask line names both routes' raises; R0-08's owner line names the raise to CHF 50
# =====================================================================================================================
setv(L["R0-08"], "how",
     "On Linux, in Settings -> Basics, change 'Monthly spending cap' to CHF 40 ('Preview and apply', Yes). Then try "
     "CHF 60, read the dialog and press No; press Undo on the change card, then No.",
     "On Linux, set the cap to CHF 40; only view two raise dialogs. If the test profile's spending this month nears "
     "CHF 32, the cap is raised to CHF 50 within the money you named.", "owner R0-08", 35, owner=True)
page_rep("I1-I5: the fallback keys",
         'assert FB and set(FB) == {"trigger", "profile", "moves_only_with_owner_yes", "setup", "runs_there", '
         '"runs_anyway", "not_tried"}, "totals.fallback_if_asked"',
         'assert FB and set(FB) == {"trigger", "profile", "moves_only_with_owner_yes", "setup", "runs_there", '
         '"runs_anyway", "not_tried", "if_no"}, "totals.fallback_if_asked"')
page_rep("I2, I5: the stop-and-ask line",
         'fb_line = ("If the test profile\'s monthly cap cannot be raised back on this computer, I stop and ask you '
         'before going "\n           f"on. Going on with a fresh test profile would leave these not tried: {fb_list}.")\n',
         'fb_line = ("If the test profile\'s monthly cap cannot be raised on this computer when the runs need it, I stop '
         'and ask "\n           f"you before going on. Going on with a fresh test profile would leave these not tried: '
         '{fb_list}.")\n'
         "# check 14, I2: R2-06 by route: only the raise at the end of R2-05 (route (ii)) sends it to the fresh profile\n"
         'FB_ROUTE = [e for e in FB["runs_there"] if e.get("route")]\n'
         'assert len(FB_ROUTE) == 1 and FB_ROUTE[0]["item"] in [e["item"] for e in FB["if_no"]["not_tried"]], FB_ROUTE\n'
         "fb_line += (f' If the raise that fails is the one at the end of the check \"{fb_title(fb_trig[0])}\", the check '\n"
         "            f'\"{fb_title(FB_ROUTE[0][\"item\"])}\" runs last on the fresh test profile if you say go on, and is "
         "not tried '\n"
         "            \"if you say no.\")\n")
page_rep("I4: the answer no",
         "fb_run_line = fb_nc_line = fb_line\n",
         "# check 14, I4: what a no means (totals.fallback_if_asked.if_no), and how many never-cut checks a no can hold back\n"
         'FB_NO = FB["if_no"]\n'
         'assert set(FB_NO) == {"rule", "computed_from", "waits", "runs_anyway", "not_tried", "plain"}, "if_no keys"\n'
         'assert all(x in by_id and x in lines for x in FB_NO["waits"] + FB_NO["runs_anyway"]), "if_no ids"\n'
         'assert not set(FB_NO["waits"]) & set(FB_NO["runs_anyway"]), "an item both waits and runs anyway"\n'
         'for e in FB_NO["not_tried"]:\n'
         '    assert e["item"] in by_id and e["item"] in lines and e["part"] and e.get("plain"), e\n'
         'assert FB_NO["plain"] and "(in part)" not in FB_NO["plain"] and not ID_RE.search(FB_NO["plain"]), FB_NO["plain"]\n'
         'fb_line += " " + FB_NO["plain"]\n'
         'fb_held = [i for i in never_ids if i in FB_NO["waits"]]\n'
         "fb_run_line = fb_line\n"
         'fb_nc_line = fb_line + ((f" A no can hold back up to {NUMW.get(len(fb_held), str(len(fb_held))).lower()} of '
         'the "\n'
         '                         "never-cut checks below until that cap can be raised; the rest run before the stop '
         'or "\n'
         '                         "either way.") if fb_held else "")\n')

# =====================================================================================================================
# I6: nits
# =====================================================================================================================
assert "reserve" in t["reserve_note"] and "shelf" not in t["reserve_note"]  # reserve_note does not mention 'shelf-c'
setv(L["R7-03"], "how",
     "Quit everything, delete test profiles and keys, undo set-up files, scan for secrets, reinstall your build as "
     "approved, and ask you to delete the two new environment settings and, if you want, revoke both tokens.",
     "Quit everything, delete test profiles and keys, undo set-up files, scan for secrets, reinstall your build and "
     "undo the changes on your PC you approved; you delete both environment settings and may revoke both tokens.",
     "owner R7-03", 35, owner=True)
rep(I["R6-W17"], "unsure", "Whether the owner has a Claude subscription on that PC.",
    "Whether the token pasted on the PC is accepted there.", "items[R6-W17]")
# R0-06 step 0 checks the two names only ([ -n "${NAME:-}" ]), never write access, and no free call can: so the
# second account's write access shows at person B's first push
assert "[ -n \"${NAME:-}\" ] && echo set || echo missing" in I["R0-06"]["method"] and "write" not in I["R0-06"]["method"]
rep(I["R6-22"], "unsure", "Without the second account this stays at stand-ins only.",
    "Whether the second account can write to forerunner-sandbox (checked at person B's first push); if not, person B "
    "waits.", "items[R6-22]")
ROW_PR = row("Each task opens a pull request")
setv(ROW_PR, "how",
     "Check that every task of 'Book swap shelf' on Linux and of the test project on your PC opens its own pull request, "
     "with its work and nothing else.",
     "Check that every task of 'Book swap shelf' that changes files, on Linux, and of the test project on your PC opens "
     "its own pull request with only its work.", "owner coverage.rows[Each task opens a pull request]", 30, owner=True)

# =====================================================================================================================
# I7: the work-together row keeps its status (checked again after the status rule below)
# =====================================================================================================================
assert rwt["status"] == CUT and rwt["items"] == ["R6-22"]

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
    assert r_["usd"] <= hi + 1e-9, (r_["id"], "planned + retries + only-if-needed + yes-checks pass the range's top")
changed_runs = {k: (before_runs[k], (r_["items_planned_usd"], r_["optional_usd"], r_["usd"], r_["stop_at_usd"]))
                for k, r_ in RUNS.items()
                if before_runs[k] != (r_["items_planned_usd"], r_["optional_usd"], r_["usd"], r_["stop_at_usd"])}
assert changed_runs == {"R5c": ((6.15, 0.0, 6.15, 9.23), (6.25, 0.0, 6.25, 9.38))}, changed_runs  # I1: R5c-11 +0.10
assert all(run_usd(r_) == RUNS[r_]["usd"] for r_ in INAPP) and inapp_usd == round(sum(RUNS[r_]["usd"] for r_ in INAPP), 2)
log("runs[R5c]", "items_planned_usd 6.15 -> 6.25, usd 6.15 -> 6.25, stop_at_usd 9.23 -> 9.38 (R5c-11's 'shelf-q' plan)")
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
log("totals", "planned_usd 42.17 -> 42.27, planned_plus_reserve_usd 63.72 -> 63.82, margin_usd 9.28 -> 9.18, "
    "margin_to_outer_bound_usd 31.08 -> 30.98 (I1: R5c-11 +0.10); conditional 1.55, optional 3.35, retries 5.00 unchanged")
hours_runs = round(sum(float(r_["hours"]) for r_ in p["runs"]), 2)
assert hours_runs == HOURS_RUNS_NEW == t["hours_runs"] and round(hours_runs + t["hours_fixes"], 2) == HOURS_NEW == t["hours"]
assert t["hours_note"] == KEEP["hours_note"]  # no hours change: 'shelf-q' takes about 10 minutes inside R5c's 7 h
cond_needed = [i for i in noi if i["conditional"] and not YES.match(i["conditional"])]
cond_yes = [i for i in noi if YES.match(i["conditional"] or "")]
needed_usd = round(sum(i["cost_usd"] for i in cond_needed), 2)
yes_usd = round(sum(i["cost_usd"] for i in cond_yes), 2)
assert (needed_usd, yes_usd) == (1.0, 0.55), (needed_usd, yes_usd)
assert [i["id"] for i in cond_yes] == ["R5c-15", "R6-W05", "R6-W14", "R6-W21"], [i["id"] for i in cond_yes]
pos = {i["id"]: k for k, i in enumerate(p["items"])}
order = [r_["id"] for r_ in p["runs"]]
nc = sorted((i["id"] for i in p["items"] if i["never_cut"]), key=lambda x: (order.index(I[x]["run"]), pos[x]))
assert t["never_cut_ids"] == nc and t["never_cut_count"] == len(nc) == 47
assert t["never_cut_usd"] == round(sum(I[x]["cost_usd"] for x in nc), 2) == 22.71
assert p["draft_items"] == [i["id"] for i in p["items"] if i["status"] == "draft"]

DESC = {"R3b-07": "CAL-1d", "R4-07": "Podman on Linux", "R6-W11": "Podman on Windows",
        "R6-W17": "the Windows subscription", "R6-22": "X-10, two people", "R6-W21": "Windows voice",
        "R5c-15": "Find skills from anthropics/skills", "R6-W05": "long paths", "R6-W14": "Windows reserved names",
        "R0-12": "set-up commits", "R1-04": "skills from the repository", "R1-15": "our runbook on main",
        "R5c-18": "the conflict card"}


def and_list(parts):
    return ", ".join(parts[:-1]) + " and " + parts[-1] if len(parts) > 1 else parts[0]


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
assert regen == [], regen  # neither note quotes the planned figure; nothing moved between groups and no hours changed
rep(p["overview"], "money", "Planned about USD 42.17, plus USD 1.55 for checks",
    "Planned about USD %.2f, plus USD %.2f for checks" % (planned, conditional_usd), "overview")
rep(p["overview"], "money", "= about USD 63.72, which leaves USD 9.28 under USD 73 and USD 31.08 under USD 94.80.",
    "= about USD %.2f, which leaves USD %.2f under USD 73 and USD %.2f under USD 94.80." % (ppr, margin, margin_outer),
    "overview")
for v in (planned, conditional_usd, retry, ppr, margin, margin_outer):
    assert "USD %.2f" % v in p["overview"]["money"], v
for old_fig in ("42.17", "63.72", "9.28", "31.08"):
    assert old_fig not in json.dumps({k: v for k, v in p.items() if k not in ("verification", "changes_after_review")}), \
        old_fig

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
        feat_changes.append(f["feature_id"])
        log(f"coverage.features[{f['feature_id']}] derived fields", f"{old_} -> {new_}")
        f["firm_or_draft"], f["lowest_cut_rank"], f["all_cuttable"], f["category"], f["promise"] = new_
assert feat_changes == [], feat_changes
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
    r_["status"] = st
    if q:
        r_["question"] = q
    else:
        assert "question" not in r_, r_["feature"]
    assert r_["must_run"] == any(I[x]["never_cut"] for x in r_["items"]), r_["feature"]
assert status_changes == [], status_changes
cov["counts"] = {"rows": len(ROWS), "areas": len({r_["area"] for r_ in ROWS}),
                 **{s: sum(1 for r_ in ROWS if r_["status"] == s) for s in STATUSES},
                 "must_run": sum(1 for r_ in ROWS if r_["must_run"])}
cov["by_area"] = {a: {s: sum(1 for r_ in ROWS if r_["area"] == a and r_["status"] == s) for s in STATUSES}
                  for a in dict.fromkeys(r_["area"] for r_ in ROWS)}
EXPECT_COUNTS = {"rows": 171, "areas": 16, "tested": 85, "tested (draft method)": 35, CUT: 10,
                 "optional, only if money allows": 2, "only with your yes": 5, "not tested in step 4": 34,
                 "must_run": 55}
assert cov["counts"] == EXPECT_COUNTS, cov["counts"]
log("owner coverage.counts, coverage.by_area", f"recomputed by the status rule: {cov['counts']}")

# =====================================================================================================================
# verification record
# =====================================================================================================================
p["verification"]["v4_fix14"] = {
    "decisions": {
        "I1": "On fr-4, R5c-11 and R5c-17 run in a new small local-folder project 'shelf-q', made at the start of R5c-11 "
              "with 'shelf-c''s recipe (forerunner-sandbox's main copied without .git and .forerunner/project.json into "
              "/home/frp/fr4-work/shelf-q, a local repository with one commit and no remote, New project 'shelf-q' with "
              "the brief that keeps one open question, the plan approved, and Chat asked to make one agent task wait for "
              "another if none does). 'Book swap shelf' cannot serve: its one question task is answered in R1 and so is "
              "done, and a done task offers no Cancel (i1_code). 'shelf-q' opens no pull request on forerunner-sandbox. "
              "Its plan, about USD 0.10, is added to R5c-11 (cost 0.15 -> 0.25, range 0.05-0.3 -> 0.15-0.4, cost_basis "
              "says why); R5c 6.15 -> 6.25 (stop 9.23 -> 9.38, usd_range 4.2-9.1 -> 4.3-9.2); planned 42.17 -> 42.27, "
              "planned_plus_reserve 63.72 -> 63.82, margin 9.28 -> 9.18, outer 31.08 -> 30.98. On fr-4c they run in "
              "'shelf-c' as before ('shelf-q' is not made there). R5c-11, R5c-17, runs[R5c].setup and both owner lines "
              "say so; the coverage row 'Reopen a cancelled question task and answer it' stays 'tested (draft method)'.",
        "I2": "R2-06 by route: totals.fallback_if_asked.runs_there's R2-06 entry and if_no.not_tried carry 'route': '"
              + ROUTE_206 + "'; R2-05's still-run list renders it; R2-05, runs[R2].stops[2] and the page's two stop-and-ask "
              "lines say R2-06 goes to the fresh profile only when the raise at the end of R2-05 fails (route (ii)); "
              "R2-07 starts 'On fr-4, right after R2-05 whatever the stop-and-ask answer (and after R2-06 when R2-06 runs "
              "on route (i); ...)'; the 'shelf-c' set-up names R2-06's Variant B on route (ii) among its users.",
        "I3": "totals.risks[0] and R0-08's method restate the in-app spend from runs[].usd and usd_range (R1+R2+R3b+R4+R5c "
              "after I1): about USD %d planned (USD %.2f), high about USD %d (USD %.2f); on other profiles: R6-22's "
              "person B about USD %.2f (high %.2f) on /home/frp/fr-4p, R5c-23 USD 0 of API money on /home/frp/fr-4s and "
              "fr-4s2, and on route (i) R2-05 and R2-06 about USD %.2f (high %.2f) on route (i)'s own profile; fr-4's "
              "own month about USD %.2f (route (i)) or %.2f (route (ii)), about CHF %d-%d, high about USD %.2f or "
              "%.2f, about CHF %d-%d at USD 1.25 per CHF: near the CHF 40 cap, so both texts say R0-08's raise to CHF "
              "50 covers it." % (W["in"], inapp_usd, W["hi"], inapp_hi, pb_usd, pb_hi, ri_usd, ri_hi, fr4_i, fr4_ii,
                                  CHF_LO[0], CHF_LO[1], fr4_i_hi, fr4_ii_hi, CHF_HI[0], CHF_HI[1]),
        "I4": "totals.fallback_if_asked.if_no = {rule, computed_from, waits, runs_anyway, not_tried, plain}, computed from "
              "the items (i4_lists): %d items wait, %d run anyway, R2-06 on route (ii) is not tried; %d never-cut items "
              "can be held back (%s). R2-05 says the same in one sentence; runs[R2].stops[2] and R0-08 point to it; the "
              "page's two stop-and-ask lines add the plain 'no' sentence, and the one under 'Checks that are never cut' "
              "adds 'A no can hold back up to %s of the never-cut checks below...'."
              % (len(NO_WAITS), len(NO_ANYWAY), len(NO_HELD_NC), ", ".join(NO_HELD_NC), "eight"),
        "I5": "The computed stop-and-ask line starts 'If the test profile's monthly cap cannot be raised on this computer "
              "when the runs need it, ...'; R0-08's owner line: '" + L["R0-08"]["how"] + "' (35 words).",
        "I6": "'shelf-c''s USD 0.10 comes from the runs' retry allowances, not the reserve (fallback_if_asked.setup and "
              "R2-05; reserve_note does not mention it and is unchanged); R7-03's owner line adds 'undo the changes on "
              "your PC you approved'; R6-W17.unsure starts 'Whether the token pasted on the PC is accepted there.'; "
              "R6-22.unsure starts 'Whether the second account can write to forerunner-sandbox (checked at person B's "
              "first push); if not, person B waits.' (R0-06's step 0 checks the two names only, so write access shows "
              "at person B's first push); the pull-request coverage row says 'every task of Book swap shelf that "
              "changes files, on Linux, and of the test project on your PC'.",
        "I7": "The work-together row keeps 'planned, cut first if money runs short' (checked).",
    },
    "i1_code": I1_CODE,
    "i3_figures": I3,
    "i4_lists": {"waits": NO_WAITS, "runs_anyway": NO_ANYWAY, "not_tried": ["R2-06 (route (ii))"],
                 "never_cut_held": NO_HELD_NC},
    "deviations": [
        "R5c's usd_range moves from 4.2-9.1 to 4.3-9.2: R5c-11's range moves up by USD 0.10 at both ends; I3's high "
        "figure uses the new top (USD 49.1 in all).",
        "R2-07's method also covers route (ii) with no stop-and-ask (then R2-06 runs on fr-4 as written, before R2-07), "
        "which the lead's wording left out.",
        "The 'shelf-c' recipe (and so 'shelf-q''s) now asks Chat to make one agent task wait for another, never the "
        "question task, so that R5c-11's cancel does not use up the question task R5c-17 needs.",
        "risks[0] and R0-08 name route (i)'s profile as 'route (i)'s own fresh profile', not 'fr-4b': the earlier "
        "self-check keeps 'fr-4b' out of risks[0].",
        "R6-W17's and R6-22's unsure keep their other sentences; only the first sentence is replaced. R6-22's says "
        "'checked at person B's first push', because R0-06's step 0 checks the two names only and cannot check write "
        "access without a call.",
        "if_no carries 'rule', 'computed_from' and 'not_tried' besides the lead's waits, runs_anyway and plain; R7-02 is "
        "in runs_anyway (the fix phase runs either way; its re-check of a waiting item waits with it).",
        "Hours stay 59.25: making 'shelf-q' takes about 10 minutes (a scripted copy, New project, one plan approval) "
        "and fits in R5c's 7 h.",
    ],
    "applied": applied,
    "totals": "planned 42.17 -> 42.27, planned_plus_reserve 63.72 -> 63.82, margin 9.28 -> 9.18, outer 31.08 -> 30.98; "
              "conditional 1.55 (only-if-needed 1.00, yes-checks 0.55), optional 3.35, optional_conditional 0.00, "
              "retries 5.00 unchanged; R5c 6.15 -> 6.25 (stop 9.38); hours 59.25 unchanged (runs 44.75, fixes 14.5)",
    "not_done_here": [
        "The plan's date stays 2026-12-20 (the page's 'Plan of' stamp).",
        "owner/revise-summary*.json are only the page's fallback and are left as they are.",
        "R7-03's Linux list names /home/frp/fr4-work's project folders no more than before ('shelf-q' is one of them).",
    ],
}

# =====================================================================================================================
# self-check on the new state (fix13 checks, adapted, plus this round's)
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
                         + [e["item"] for e in FB["if_no"]["not_tried"]],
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
for x in ("R5c-16", "R4-03", "R5c-19", "R4-05"):
    assert "if fr-4 cannot be used, this item is recorded as not tried" in I[x]["method"], x
assert "recorded as not tried" in I["R5c-18"]["method"].split("Source steps")[0]
assert "profile /home/frp/fr-4 only. All four steps need 'Book swap shelf'" in I["R5c-07"]["method"]
assert "U-112 step 1" in I["R5c-07"]["method"] and "UPDATE-LOG.md:1486" in I["R5c-07"]["method"]
for x in ("R4-01 steps 1-8 and 10-12", "R4-02's Q2-yes route", "R4-03", "R5c-07;", "R5c-16", "R5c-18's rebase conflict card",
          "R5c-19", "R4-05", "R5c-21 row 41, row 42 items 1-7 and the 'Quit waiting for a skills read' row", "R6-22"):
    assert x in I["R2-05"]["method"], x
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
                                                     "runs_there", "runs_anyway", "not_tried", "if_no"]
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
             "R2-07 still runs on fr-4", "totals.fallback_if_asked.runs_anyway", "totals.fallback_if_asked.setup",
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
assert [e["item"] for e in FB["runs_anyway"]] == ["R2-07"] and not I["R2-07"]["conditional"]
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
assert "totals.fallback_if_asked" in s2 and "R2-07 runs on fr-4" in s2 and "R2-06 (route (ii) only) runs on fr-4c, last there, only with " \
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
    assert i["id"] in {e["item"] for e in FB["not_tried"]}, i["id"]
assert "On that project, cancel a task another depends on" in I["R5c-11"]["method"]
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
assert RUNS["R6"]["item_ids"].index("R6-W14") == 18  # not reordered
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
assert list(p["verification"].keys())[-3:] == ["v4_fix12", "v4_fix13", "v4_fix14"]
assert "Anthropic key" not in LIVE_JSON and "own safe" not in LIVE_JSON and "Claude key" not in LIVE_JSON
# G2 (check 12) with H7's wording
ROW_PR, ROW_MERGE = row("Each task opens a pull request"), row("Merge by hand in order, in chains, or automatically after review")
assert ROWS.index(ROW_MERGE) == ROWS.index(ROW_PR) + 1
assert (ROW_PR["status"], ROW_MERGE["status"], ROW_PR["items"], ROW_PR["platforms"]) == \
    ("tested", "tested", ["R1-15", "R6-W15"], "Linux and Windows")
assert "'Book swap shelf' that changes files, on Linux, and of the test project on your PC" in ROW_PR["how"]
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
assert Q["Q4"]["answer"] == KEEP["Q4.answer"] and PQ["Q4"]["answer"] == KEEP["owner Q4.answer"]
assert row("Pay through your Claude subscription")["items"] == ["R5c-23", "R6-W17"]
assert row("Pay through your Claude subscription")["status"] == "tested (draft method)"
# G5 (check 12) with H3's day 4 and H7's Windows clause
assert I["R0-06"]["method"] == KEEP["R0-06.method"] and I["R0-06"]["method"].startswith("Step 0 (the gate)")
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
assert "you delete both environment settings and may revoke both tokens" in L["R7-03"]["how"]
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
        assert "'shelf-q' is not made" in m_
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
assert (RUNS["R5c"]["usd"], RUNS["R5c"]["stop_at_usd"], RUNS["R5c"]["usd_range"]) == (6.25, 9.38, "4.3-9.2")
s5c = RUNS["R5c"]["setup"]
assert "'shelf-q'" in s5c and "made at the start of R5c-11" in s5c and "no pull request on forerunner-sandbox" in s5c
assert "on fr-4c they run in 'shelf-c'" in s5c and "counted in R5c-11's cost" in s5c
assert "in a new small project" in L["R5c-11"]["how"] and "small project made for the blocking check" in L["R5c-17"]["how"]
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
assert I["R2-06"]["method"] == KEEP["R2-06.method"]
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
assert "R5c-23" in NO["rule"] and "R2-07" in NO["rule"] and "tried again after each fix" in NO["rule"]
assert "totals.fallback_if_asked.if_no" in m205 and "totals.fallback_if_asked.if_no" in s2
# I5: the owner's R0-08 line
assert L["R0-08"]["how"].endswith("the cap is raised to CHF 50 within the money you named.") and \
    words(L["R0-08"]["how"]) <= 35 and L["R0-08"]["pass"] == KEEP["pass R0-08"]
assert "when the runs need it" in page_src and "raised back on this computer" not in page_src
# I6
assert "not from the reserve, whose earmarks already total USD 15" in FB["setup"] and MONEY_NEW in m205
assert "from the reserve." not in FB["setup"] and t["reserve_note"] == KEEP["reserve_note"]
assert "undo the changes on your PC you approved" in L["R7-03"]["how"] and words(L["R7-03"]["how"]) <= 35
assert I["R6-W17"]["unsure"].startswith("Whether the token pasted on the PC is accepted there.")
assert I["R6-22"]["unsure"].startswith("Whether the second account can write to forerunner-sandbox (checked at person "
                                       "B's first push); if not, person B waits.")
assert "Without the second account" not in I["R6-22"]["unsure"]
assert "'Book swap shelf' that changes files, on Linux, and of the test project on your PC" in ROW_PR["how"]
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
assert json.dumps(pf, ensure_ascii=False) == KEEP["plain-fixes"]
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
             "shelf-q"]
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

# =====================================================================================================================
# write the live files, then reload and compare
# =====================================================================================================================


def dump(obj, path):
    src = os.path.join(B, "plan.v4.json") if path == OUT_PLAN else os.path.join(BO, os.path.basename(path))
    with open(src, "rb") as f:
        newline = f.read().endswith(b"\n")  # keep each file's own ending
    with open(path, "w") as f:
        json.dump(obj, f, indent=1, ensure_ascii=False)
        if newline:
            f.write("\n")
    assert load(path) == obj, path
    return path


paths = [dump(p, OUT_PLAN), dump(cov, os.path.join(OUT_OWNER, "coverage.json"))]
paths += [dump(own[k], os.path.join(OUT_OWNER, f"items-{k}.json")) for k in (0, 1, 2)]
paths += [dump(pq, os.path.join(OUT_OWNER, "plain-questions.json")), dump(pr, os.path.join(OUT_OWNER, "plain-runs.json")),
          dump(pf, os.path.join(OUT_OWNER, "plain-fixes.json")),
          dump(cut_plain, os.path.join(OUT_OWNER, "plain-cut-order.json"))]
with open(OUT_PAGE, "w") as f:
    f.write(page_src)
paths.append(OUT_PAGE)
print(json.dumps({"applied": len(applied), "totals": got, "needed": needed_usd, "yes": yes_usd,
                  "hours": [t["hours_runs"], t["hours_fixes"], t["hours"]],
                  "runs_changed": changed_runs, "coverage_counts": cov["counts"], "written": paths}, indent=1))
if os.environ.get("FIX14_LOG"):
    for a in applied:
        print(a["where"], "|", a["what"][:220])
