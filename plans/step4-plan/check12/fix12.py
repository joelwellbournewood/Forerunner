#!/usr/bin/env python3
"""Check 12 fix round: apply the lead's decisions G1-G6 after the owner's message of 21 Dec (00:2x UTC).

Reads the pre-round copies in check12/backup/ (plan.v4.json, gen_page.py, owner/*.json; md5-checked), asserts every
old text before replacing it, applies G1-G6, recomputes the runs and totals with the make_v4 formulas, regenerates
every text that quotes the totals, counts or hours, recomputes the owner coverage statuses, counts and by_area,
records verification.v4_fix12 (the owner's message included), runs fix11's self-checks (adapted) plus this round's,
and only then writes the live files: plan.v4.json, gen_page.py, owner/coverage.json, owner/items-0.json,
owner/items-1.json, owner/items-2.json, owner/plain-questions.json, owner/plain-runs.json, owner/plain-fixes.json
(owner/plain-cut-order.json is checked and left as it is). Re-runnable: every run starts from the backup copies.

G1: R2-05's automatic fr-4b fallback becomes STOP AND ASK (two triggers: R2-05 under route (ii), R0-08 under route
    (i)); the contingency profile is /home/frp/fr-4c; totals.fallback_fr4b -> totals.fallback_if_asked; the page
    line is computed from it.
G2: coverage row 85 split (pull requests on Linux and Windows; merging on Linux only).
G3: question 3 answered yes; R6-22 moves to run R5c, both people on Linux (person B on /home/frp/fr-4p).
G4: question 4 answered yes; new item R5c-23 (pay through the Claude subscription on Linux, USD 0 of API money).
G5: the gate (no paid call before both tokens and the owner's go) and a relative calendar.
G6: owner-word nits, the picker labels, R5c-22's count, R5c-06's highest level, R4-01's merge setting.

Run: python3 -I check12/fix12.py
Then: python3 -I gen_v4_md.py; python3 -I gen_page.py <plan-dir> <page.html>; python3 -I check12/page_selfcheck.py <page.html>
"""
import hashlib
import json
import os
import re
from decimal import Decimal, ROUND_HALF_UP

P = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
B = os.path.join(P, "check12", "backup")
BO = os.path.join(B, "owner")
OUT_PLAN = os.path.join(P, "plan.v4.json")
OUT_PAGE = os.path.join(P, "gen_page.py")
OUT_OWNER = os.path.join(P, "owner")

BACKUP_MD5 = {
    "plan.v4.json": "74f8bfd1007df9fd8ffd16daed47b1b1", "gen_page.py": "1d8cd5d4d34b47df25c2c81a6e12ce15",
    "owner/coverage.json": "c931a50908ed7e5da2200cfc111d53fa", "owner/items-0.json": "f6eb40efa35281661dace2e51dd58f27",
    "owner/items-1.json": "a13228d935fc64bdc2b8fafd5ac9acf1", "owner/items-2.json": "d80be8cc44f3f3bc7e031142fd0552c0",
    "owner/plain-cut-order.json": "58050c5ac14a93ca8db0f6f3c42c505b",
    "owner/plain-fixes.json": "39397f6281816d23d2e809c1a1cfb469",
    "owner/plain-questions.json": "d1ab02703b79199097b4c0124fecf2f8",
    "owner/plain-runs.json": "864af96e98e459c4d9c4b5496608be16",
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


# ---------- the state this round starts from ----------
EXPECT = {"planned": 40.87, "conditional": 2.85, "optional": 3.35, "optional_conditional": 0.0, "retry": 5.0,
          "ppr": 63.72, "margin": 9.28, "outer": 31.08}
assert (t["planned_usd"], t["conditional_usd"], t["optional_usd"], t["optional_conditional_usd"],
        t["retry_allowance_usd"], t["planned_plus_reserve_usd"], t["margin_usd"],
        t["margin_to_outer_bound_usd"]) == tuple(EXPECT.values())
assert (t["hours_runs"], t["hours_fixes"], t["hours"]) == (42.75, 14.5, 57.25)
assert list(p["verification"].keys())[-1] == "v4_fix11"
assert "fallback_fr4b" in t and "fallback_if_asked" not in t
assert len(I) == 133 and len(L) == 133 and "R5c-23" not in I
ORDER = [r_["id"] for r_ in sorted(p["runs"], key=lambda r_: r_["order"])]
assert ORDER == ["R0", "R3a", "R1", "R2", "R3b", "R4", "R5a", "R5b", "R5c", "R6", "R7"], ORDER
assert RUNS["R6"]["item_ids"][23] == "R6-22" and RUNS["R6"]["item_ids"].index("R6-W14") == 18
assert RUNS["R5c"]["item_ids"][-1] == "R5c-22" and RUNS["R5c"]["hours"] == 5.0

OWNER_MESSAGE = ("remind me what your plan for the live check is, precisely. keep going with everything you need to "
                 "finish to prepare for that, but dont do it until I give you a second github token and my claude "
                 "login.")
TOKEN_B = "FORERUNNER_TEST_GITHUB_TOKEN_B"
TOKEN_OAUTH = "FORERUNNER_TEST_CLAUDE_OAUTH_TOKEN"
FR4C = "/home/frp/fr-4c"
ASKED = "only with the owner's yes at the stop-and-ask"

# =====================================================================================================================
# G1: the automatic fr-4b fallback becomes STOP AND ASK; the contingency profile is /home/frp/fr-4c
# =====================================================================================================================
FB = {
    "trigger": [
        "R2-05 (route (ii)): the cap raise back to CHF 40 at its end cannot be confirmed on /home/frp/fr-4 ('Confirm "
        "on this device')",
        "R0-08 (route (i)): the raise of fr-4's cap to CHF 50 cannot be confirmed before fr-4's month passes its 80% "
        "line (CHF 32)",
    ],
    "profile": FR4C,
    "moves_only_with_owner_yes": True,
    "runs_there": [
        {"item": "R4-01", "part": "step 9", "plain": "a Settings check that the sandbox reads Ready"},
        {"item": "R4-02", "part": "Q2-no route", "plain": "its steps in a project the app makes"},
        {"item": "R5c-18", "part": "chat autonomy, extension panel, summary card, Updates Ignore",
         "plain": "chat autonomy, the extension panel, the summary card and Updates Ignore"},
        {"item": "R5c-21", "part": "other rows", "plain": "the other known limits"},
    ],
    "not_tried": [
        {"item": "R4-01", "part": "steps 1-8 and 10-12",
         "plain": "all its real-model steps; only a Settings check would still run"},
        {"item": "R4-02", "part": "Q2-yes route", "plain": "its steps in your test repository", "only_with": "Q2"},
        {"item": "R4-03", "part": "all", "plain": "the whole check"},
        {"item": "R4-05", "part": "all", "plain": "the whole check"},
        {"item": "R5c-07", "part": "all", "plain": "the whole check"},
        {"item": "R5c-16", "part": "all", "plain": "the whole check"},
        {"item": "R5c-18", "part": "rebase conflict card", "plain": "the conflict card", "only_with": "Q2"},
        {"item": "R5c-19", "part": "all", "plain": "the whole check"},
        {"item": "R5c-21", "part": "row 41, row 42 items 1-7 and the 'Quit waiting for a skills read' row",
         "plain": "the limits that rest on the sandbox lab and on GitHub hanging"},
        {"item": "R6-22", "part": "all", "plain": "the whole check"},
    ],
}


def fb_render(e):
    """How R2-05's lists name one entry of totals.fallback_if_asked."""
    if e["part"] == "all":
        return e["item"]
    if e["part"].startswith(("step", "row")):
        return f"{e['item']} {e['part']}"
    return f"{e['item']}'s {e['part']}"


FB_LIST = "; ".join(fb_render(e) for e in FB["not_tried"])
FB_THERE = "; ".join(fb_render(e) for e in FB["runs_there"])

R205_START = ("If the raise cannot be confirmed, the later runs (R3b, R4, R5c) move to a fresh profile /home/frp/fr-4b "
              "(totals.fallback_fr4b).")
R205_END = "The hand-over lists each of these as not tried (fallback), and the owner is told before hand-over."
R205_NEW = (
    "If the raise cannot be confirmed, no run moves to another profile on its own: record a finding, pause, and ask "
    "the owner before anything else runs on fr-4's later items (R0-08 does the same under route (i) if its raise to CHF "
    "50 cannot be confirmed before fr-4 passes its 80% line). Only with his yes do the later runs (R3b, R4, R5c) go on, "
    "on a fresh profile /home/frp/fr-4c (totals.fallback_if_asked). On fr-4c no project holds forerunner-sandbox, and "
    "the code shows no way to make a second project on it there: a new project takes no folder inside a repository "
    "(CreateProjectBody, packages/runtime/src/daemon/api-types.ts:2181-2218); the repository's marker names Book swap "
    "shelf, a project not on fr-4c, so New project with its link offers only 'Work together' or 'Take it over' "
    "(packages/runtime/src/sources/repository-use.ts:682-712, :721-735). 'Work together' is not used on fr-4c: it "
    "joins 'Book swap shelf' itself, with the same id and name (packages/runtime/src/daemon/create-project.ts:71-75, "
    ":89-90), from a second install with the same GitHub account; no check covers that set-up, so a fault there could "
    "not be told apart from a real one. 'Take it over' makes the repository name the new project "
    "(packages/runtime/src/sources/repository-words.ts:304-311), so Book swap shelf's work would move, which R6-W15 "
    "rules out. So, if the owner says go on, the steps that need Book swap shelf are recorded as not tried there, not "
    "passed: " + FB_LIST + " (the last one because its person A is Book swap shelf on fr-4, where nothing paid "
    "starts after the stop). Still run there: " + FB_THERE + "; every other item of R3b, R4 and R5c runs there as written (R3b's "
    "projects are local folders and app-made projects; R5c-23 keeps its own profile /home/frp/fr-4s). R6-20's Linux "
    "record and R7-03's clean-up are not affected. The hand-over lists each of these as not tried (fallback).")
m205 = I["R2-05"]["method"]
assert m205.count(R205_START) == 1 and m205.count(R205_END) == 1
a_, b_ = m205.index(R205_START), m205.index(R205_END) + len(R205_END)
I["R2-05"]["method"] = m205[:a_] + R205_NEW + m205[b_:]
log("items[R2-05].method", f"{m205[a_:b_]!r} -> {R205_NEW!r}")
rep(I["R0-08"], "method",
    "raise the cap to CHF 50 in Settings then ('Confirm on this device'), but only within money the owner has named "
    "(ledger rule, backstop 4); otherwise pause and tell him.",
    "raise the cap to CHF 50 in Settings then ('Confirm on this device'), but only within money the owner has named "
    "(ledger rule, backstop 4); otherwise pause and tell him. Under route (i), raise before fr-4's month passes its 80% "
    "line (CHF 32): if the raise cannot be confirmed by then, no run moves to another profile on its own: record a "
    "finding, pause, and ask the owner before anything else runs on fr-4's later items (totals.fallback_if_asked; only "
    "with his yes do the later runs go on, on /home/frp/fr-4c, as R2-05 says).", "items[R0-08]")
setl(RUNS["R2"]["stops"], 2,
     "The cap raise cannot be confirmed: continue the later runs on a fresh profile /home/frp/fr-4b (R2-05 and "
     "totals.fallback_fr4b list the steps that need 'Book swap shelf' and so are recorded as not tried there; no "
     "second project is made on forerunner-sandbox; the owner is told before hand-over).",
     "The cap raise cannot be confirmed: record a finding, pause, and ask the owner before anything else runs on fr-4's "
     "later items; no run moves to another profile on its own. Only with his yes do the later runs go on, on a fresh "
     "profile /home/frp/fr-4c (R2-05 and totals.fallback_if_asked list the steps that need 'Book swap shelf' and so "
     "would be recorded as not tried there; no second project is made on forerunner-sandbox).", "runs[R2].stops")
rep(RUNS["R5c"], "setup",
    "Same profile (or fr-4b after R2-05's fallback; R5c-07 steps 3-4, R5c-16, R5c-18's rebase conflict card, R5c-19 and "
    "R5c-21's row 41 and row 42 items 1-7 need 'Book swap shelf' or its results and run on fr-4 only; see "
    "totals.fallback_fr4b).",
    "Same profile /home/frp/fr-4 (or /home/frp/fr-4c only with the owner's yes at the stop-and-ask of R2-05 or R0-08, "
    "totals.fallback_if_asked; R5c-07, R5c-16, R5c-18's rebase conflict card, R5c-19, R5c-21's rows that rest on them "
    "and R6-22 need 'Book swap shelf' or its results and run on fr-4 only). R5c-23 runs on its own fresh profile "
    "/home/frp/fr-4s (its wrong-token try on /home/frp/fr-4s2), and R6-22's person B on /home/frp/fr-4p.", "runs[R5c]")
rep(RUNS["R4"], "setup", "(on fr-4 only; see R2-05 for fr-4b)", "(on fr-4 only; see R2-05 for fr-4c)", "runs[R4]")
GENERIC_OLD = "On the installed Linux app (profile /home/frp/fr-4, or fr-4b after R2-05's fallback)."
GENERIC_NEW = ("On the installed Linux app (profile /home/frp/fr-4, or /home/frp/fr-4c only with the owner's yes at the "
               "stop-and-ask, totals.fallback_if_asked).")
generic_ids = [i["id"] for i in p["items"] if GENERIC_OLD in i["method"]]
assert generic_ids == ["R5c-%02d" % n for n in range(1, 23) if n not in (16, 19)], generic_ids
for x in generic_ids:
    if x == "R5c-07":
        continue  # rewritten below: all of R5c-07 needs Book swap shelf
    rep(I[x], "method", GENERIC_OLD, GENERIC_NEW, f"items[{x}]")
# R4-01
rep(I["R4-01"], "method",
    "These steps run on profile /home/frp/fr-4 only: if R2-05's fallback has moved R4 to the fresh profile "
    "/home/frp/fr-4b, which has no project that holds forerunner-sandbox,",
    "These steps run on profile /home/frp/fr-4 only: if the owner, asked at the stop-and-ask (totals.fallback_if_asked), "
    "lets R4 go on on the fresh profile /home/frp/fr-4c, which has no project that holds forerunner-sandbox,",
    "items[R4-01]")
rep(I["R4-01"], "method", "Only step 9 (Settings -> Sandbox (Docker) reads Ready) runs on fr-4b.",
    "Only step 9 (Settings -> Sandbox (Docker) reads Ready) runs on fr-4c.", "items[R4-01]")
rep(I["R4-01"], "method", "(on fr-4b only step 9; see above)", "(on fr-4c only step 9; see above)", "items[R4-01]")
rep(I["R4-01"], "bar", "On fr-4b (R2-05's fallback), steps 1-8 and 10-12 are recorded as not tried, not judged.",
    "On fr-4c (" + ASKED + "), steps 1-8 and 10-12 are recorded as not tried, not judged.", "items[R4-01]")
# R4-02, R4-03, R4-05, R5c-16, R5c-19
rep(I["R4-02"], "method",
    "on the fresh profile of R2-05's fallback no project holds forerunner-sandbox, so there the Q2-yes route is "
    "recorded as not tried",
    "on the fresh profile /home/frp/fr-4c (" + ASKED + ") no project holds forerunner-sandbox, so there the Q2-yes "
    "route is recorded as not tried", "items[R4-02]")
FRESH_OLD = "the fresh profile of R2-05's fallback has no project that holds forerunner-sandbox"
FRESH_NEW = ("the fresh profile /home/frp/fr-4c, used " + ASKED + ", has no project that holds "
             "forerunner-sandbox")
for x in ("R4-03", "R4-05", "R5c-16", "R5c-19"):
    rep(I[x], "method", FRESH_OLD, FRESH_NEW, f"items[{x}]")
rep(I["R4-05"], "bar", "On fr-4b (R2-05's fallback) this item is recorded as not tried, not judged.",
    "On fr-4c (" + ASKED + ") this item is recorded as not tried, not judged.", "items[R4-05]")
# R5c-07: all four steps need Book swap shelf (U-112 step 1: Start on a project linked to GitHub)
rep(I["R5c-07"], "method",
    GENERIC_OLD + " Steps 3-4 run on profile /home/frp/fr-4 only: they merge a waiting pull request of a 'Book swap "
    "shelf' task (forerunner-sandbox) and keep another open, and on the fresh profile of R2-05's fallback no project "
    "holds forerunner-sandbox, so there steps 3-4 are recorded as not tried; steps 1-2 run on either profile. On fr-4, "
    "step 2's session runs",
    "On the installed Linux app, profile /home/frp/fr-4 only. All four steps need 'Book swap shelf' "
    "(forerunner-sandbox): steps 1-2 start a session on a project linked to GitHub (U-112 step 1, "
    "docs/status/UPDATE-LOG.md:1486: 'Start on a project linked to GitHub'), and steps 3-4 merge a waiting pull request "
    "of a 'Book swap shelf' task and keep another open. On the fresh profile /home/frp/fr-4c, used " + ASKED + " "
    "(totals.fallback_if_asked), no project holds forerunner-sandbox, so there the whole item is recorded as not tried. "
    "Step 2's session runs", "items[R5c-07]")
rep(I["R5c-07"], "method",
    "Real model: step 2's tasks run after the hold (on fr-4 the two one-line tasks above; on fr-4b one small task in a "
    "small local project).",
    "Real model: step 2's tasks run after the hold (the two one-line tasks above).", "items[R5c-07]")
rep(I["R5c-07"], "bar", "On fr-4b, steps 3-4 are recorded as not tried, not judged.",
    "On fr-4c (" + ASKED + ") the whole item is recorded as not tried, not judged.", "items[R5c-07]")
rep(I["R5c-07"], "cost_basis", " On fr-4b only one small task runs.", "", "items[R5c-07]")
# R5c-18
rep(I["R5c-18"], "method",
    "on the fresh profile of R2-05's fallback no project holds forerunner-sandbox, so there it is recorded as not tried",
    "on /home/frp/fr-4c (" + ASKED + ") no project holds forerunner-sandbox, so there it is recorded as not tried",
    "items[R5c-18]")
rep(I["R5c-18"], "unsure", "with Q2 no, or on fr-4b, it is not tried.", "with Q2 no, or on fr-4c, it is not tried.",
    "items[R5c-18]")
# R5c-21: the 'Quit waiting for a skills read' row rests on R5c-07 step 2, which needs a project linked to GitHub
rep(I["R5c-21"], "method",
    "On fr-4b, row 41 and row 42 items 1-7 are marked 'not tried (fallback)' wherever the step they rest on was not "
    "tried there (R4-03; R4-01 steps 1-8 and 10-12); the other rows are walked there as written.",
    "On fr-4c, row 41, row 42 items 1-7 and the 'Quit waiting for a skills read' row are marked 'not tried (fallback)', "
    "because the steps they rest on are not tried there (R4-03; R4-01 steps 1-8 and 10-12; R5c-07 step 2, which needs a "
    "project linked to GitHub); the other rows are walked there as written.", "items[R5c-21]")
rep(I["R5c-21"], "bar",
    "or, after R2-05's fallback, 'not tried (fallback)' for a part whose source item or step was not tried (row 41 and "
    "row 42 items 1-7).",
    "or, on fr-4c (" + ASKED + "), 'not tried (fallback)' for a part whose source item or step was not tried there "
    "(row 41, row 42 items 1-7 and the 'Quit waiting for a skills read' row).", "items[R5c-21]")
# profiles named in set-up and clean-up; the ledger backstop; the risk
rep(I["R0-02"], "method", "Use only new step 4 profiles (/home/frp/fr-4, fr-4b, fr-4-rehearsal, fr-4-nokey).",
    "Use only new step 4 profiles (/home/frp/fr-4, fr-4b, fr-4c only with the owner's yes at the stop-and-ask, fr-4p "
    "for R6-22's person B, fr-4s and fr-4s2 for R5c-23, fr-4-rehearsal, fr-4-nokey).", "items[R0-02]")
rep(I["R7-03"], "method",
    "/home/frp/fr-4, fr-4b, fr-4-rehearsal, fr-4-nokey and the AppImage",
    "/home/frp/fr-4, fr-4b, fr-4c (if made), fr-4p, fr-4s, fr-4s2, fr-4-rehearsal, fr-4-nokey and the AppImage",
    "items[R7-03]")
rep(I["R7-03"], "bar",
    "No vault.* file exists under /home/frp/fr-4, /home/frp/fr-4b, /home/frp/fr-4-rehearsal, /home/frp/fr-4-nokey or "
    "the AppImage",
    "No vault.* file exists under /home/frp/fr-4, /home/frp/fr-4b, /home/frp/fr-4c, /home/frp/fr-4p, /home/frp/fr-4s, "
    "/home/frp/fr-4s2, /home/frp/fr-4-rehearsal, /home/frp/fr-4-nokey or the AppImage", "items[R7-03]")
rep(t, "ledger_rule", "(1) before fr-4b's first Start, set its monthly cap to CHF 40 less fr-4's month spend;",
    "(1) before the first Start on fr-4b (route (i)) or on fr-4c (" + ASKED + "), set its monthly cap to CHF 40 less "
    "fr-4's month spend, and set fr-4p's (R6-22's person B) to about CHF 2;", "totals")
r0_ = t["risks"][0]
OLD_RISK = ("Under route (i), passing CHF 32 on fr-4 stops new tasks: raise first (R0-08, only within money the owner "
            "named) or move to fr-4b.")
NEW_RISK = ("Under route (i), passing CHF 32 on fr-4 stops new tasks: raise first, within the money the owner named "
            "(R0-08); if that cannot be confirmed, stop and ask the owner (totals.fallback_if_asked).")
assert r0_.count(OLD_RISK) == 1
t["risks"][0] = r0_.replace(OLD_RISK, NEW_RISK)
log("totals.risks[0]", f"{OLD_RISK!r} -> {NEW_RISK!r}")
del t["fallback_fr4b"]
t["fallback_if_asked"] = FB
log("totals.fallback_fr4b -> totals.fallback_if_asked", json.dumps(FB, ensure_ascii=False))

# the page: one computed line in run 4's section and one under 'Checks that are never cut'
FB_BLOCK_START = "# check 11, F2(c): R2-05's fallback (totals.fallback_fr4b)"
FB_BLOCK_END = 'owner_minutes = plain(T.get("owner_minutes", ""))'
assert page_src.count(FB_BLOCK_START) == 1 and page_src.count(FB_BLOCK_END) == 1
FB_BLOCK_NEW = r'''# check 12, G1: the stop-and-ask (totals.fallback_if_asked). No run moves to another profile on its own; going on
# with a fresh test profile needs the owner's yes and would leave the listed checks not tried. One line, computed from
# the data with the owner's titles and plain part texts; the parts that exist only with a yes to question 2 are left out.
FB = T.get("fallback_if_asked")
assert FB and set(FB) == {"trigger", "profile", "moves_only_with_owner_yes", "runs_there", "not_tried"}, "totals.fallback_if_asked"
assert FB["moves_only_with_owner_yes"] is True and isinstance(FB["trigger"], list) and FB["trigger"], FB["trigger"]
fb_trig = [x for x in ID_RE.findall(FB["trigger"][0]) if x in by_id]
assert fb_trig, ("the stop-and-ask's first trigger names no item", FB["trigger"][0])
fb_run = by_id[fb_trig[0]]["run"]
for e in FB["runs_there"] + FB["not_tried"]:
    assert e["item"] in by_id and e["item"] in lines and e["part"] and e.get("plain"), e
    assert "(in part)" not in e["plain"] and (not e.get("only_with") or e["only_with"] in QNUM), e


def fb_title(iid):
    return re.sub(r"\s*\((?:optional|only with your yes)\)$", "", lines[iid]["title"])


def fb_and(xs):
    return xs[0] if len(xs) == 1 else ", ".join(xs[:-1]) + " and " + xs[-1]


FB_SHOWN = [e for e in FB["not_tried"] if not e.get("only_with")]
fb_list = fb_and([f'"{fb_title(e["item"])}"' + ("" if e["part"] == "all" else f' ({e["plain"]})') for e in FB_SHOWN])
fb_line = ("If the test profile's monthly cap cannot be raised back on this computer, I stop and ask you before going "
           f"on. Going on with a fresh test profile would leave these not tried: {fb_list}.")
fb_run_line = fb_nc_line = fb_line
'''
a_, b_ = page_src.index(FB_BLOCK_START), page_src.index(FB_BLOCK_END)
log("gen_page.py (G1: the stop-and-ask line, computed)", f"{page_src[a_:a_ + 90]!r}... -> {FB_BLOCK_NEW[:90]!r}...")
page_src = page_src[:a_] + FB_BLOCK_NEW + page_src[b_:]

# =====================================================================================================================
# G3: question 3 answered yes; R6-22 moves to run R5c, both people on Linux (person B on /home/frp/fr-4p)
# =====================================================================================================================
G3_CODE = [
    "apps/desktop/src-tauri/src/lib.rs:155: the shell's one-copy lock is tauri_plugin_single_instance.",
    "tauri-plugin-single-instance 2.5.0, src/platform_impl/linux.rs:36-37, :55-69: on Linux it claims the name "
    "<identifier>.SingleInstance on the D-Bus session bus; a second launch on the same bus hands over and quits. R0-02's "
    "start-app.sh runs each launch under its own dbus-run-session, so a second launch has its own bus.",
    "apps/desktop/src-tauri/src/dirs.rs:3-4, :130: FORERUNNER_HOME overrides every folder of an install.",
    "packages/runtime/src/daemon/instance-lock.ts:11-19, :47-50: the daemon's lock is one per data folder, so two "
    "profiles do not block each other.",
    "packages/runtime/src/daemon/server.ts:4799: the daemon listens on port 0 unless told, so two daemons get two ports.",
    "scripts/bench/journeys/two-people.cjs:1-9: the repository's own two-people journey runs two installs side by side, "
    "each with its own home, daemon port and UI port (users ada and bob).",
]
n622 = I["R6-22"]
setv(n622, "run", "R6", "R5c", "items[R6-22]")
G3_WHY = (
    "Both people run on Linux in the cloud container (decided in check 12), because two installs can run side by side "
    "here: the desktop shell's one-copy lock (tauri_plugin_single_instance, apps/desktop/src-tauri/src/lib.rs:155) "
    "claims a name on the D-Bus session bus (tauri-plugin-single-instance 2.5.0, src/platform_impl/linux.rs:36-37, "
    ":55-69), and each launch runs under its own dbus-run-session (R0-02's start-app.sh), so a second launch does not "
    "hand over to the first; FORERUNNER_HOME moves every folder of an install (apps/desktop/src-tauri/src/dirs.rs:3-4, "
    ":130); the daemon's lock is one per data folder (packages/runtime/src/daemon/instance-lock.ts:11-19, :47-50) and "
    "it listens on a port the system picks (port 0, packages/runtime/src/daemon/server.ts:4799); and the repository's "
    "own two-people journey runs two installs side by side the same way, each with its own home, daemon port and UI "
    "port (scripts/bench/journeys/two-people.cjs:1-9). So this check no longer needs the owner's PC: it runs with the "
    "Linux runs, whatever day Windows gets.")
rep(n622, "method",
    "Only if Q3 is yes (a second GitHub account).\n\nSource steps (map-appchecks.json X-10): Needs X-03 input 1.",
    "Only if Q3 is yes (a second GitHub account). Q3 was answered yes on 21 Dec: the owner adds his second account to "
    "forerunner-sandbox with write access himself and puts a token for it, limited to forerunner-sandbox, in this cloud "
    "environment's settings as " + TOKEN_B + " (the second test token; never in chat; R0-06 step 0 checks it by name "
    "only).\n\n" + G3_WHY + "\n\nSource steps (map-appchecks.json X-10): Needs X-03 input 1.", "items[R6-22]")
rep(n622, "method",
    " After R2-05's fallback (the cap raise not confirmed), no paid work starts on fr-4 and no project on fr-4b holds "
    "forerunner-sandbox, so this item is then recorded as not tried. Person B is the Windows install: New project on "
    "forerunner-sandbox, then 'Work together' (SourcesSection.tsx:292), so each keeps its own tasks; B's together "
    "project keeps the default 'You press Merge', so B presses Merge too.",
    " Person B is a second Linux install on its own fresh profile /home/frp/fr-4p, started like fr-4 (R0-02's start "
    "script with FORERUNNER_HOME=/home/frp/fr-4p, under its own dbus-run-session, driven through its own UI port as "
    "two-people.cjs does), set up with the Claude API key and the second test token (the driver reads "
    "FORERUNNER_ANTHROPIC_API_KEY and " + TOKEN_B + " inside its own process and never prints them; the second test "
    "token is used only on forerunner-sandbox, as R1's stop 2 says for the test token), with its monthly cap at about "
    "CHF 2 (ledger backstop 1). B: New project on forerunner-sandbox, then 'Work together' (SourcesSection.tsx:292), so "
    "each keeps its own tasks; B's together project keeps the default 'You press Merge', so B presses Merge too. If "
    "fr-4's later items stopped at the stop-and-ask and the owner let the runs go on on /home/frp/fr-4c, no paid work "
    "starts on fr-4 and no project on fr-4c holds forerunner-sandbox, so this item is then recorded as not tried.",
    "items[R6-22]")
rep(n622, "bar", "After R2-05's fallback this item is recorded as not tried, not judged.",
    "On fr-4c (" + ASKED + ") this item is recorded as not tried, not judged.", "items[R6-22]")
rep(n622, "unsure", "is not recorded in what I read.",
    "is not recorded in what I read. Whether the two windows on one virtual screen (Xvfb :99) get in each other's "
    "way; if they do, B gets its own Xvfb display.", "items[R6-22]")
setv(n622, "platform", "linux, windows", "linux", "items[R6-22]")
setv(n622, "platform_note",
     "Linux (person A: installed .deb in the cloud container, test token), Windows 11 (person B: owner's PC, second "
     "account's token typed by the owner)",
     "Linux only (decided in check 12): person A is the installed .deb on /home/frp/fr-4 with the test token; person B "
     "is a second launch of the same installed app on /home/frp/fr-4p with the second test token, side by side in the "
     "cloud container (its own FORERUNNER_HOME and dbus-run-session).", "items[R6-22]")
n622["sources"] = n622["sources"] + [
    "apps/desktop/src-tauri/src/lib.rs:155", "tauri-plugin-single-instance 2.5.0 src/platform_impl/linux.rs:36-37, :55-69",
    "apps/desktop/src-tauri/src/dirs.rs:3-4, :130", "packages/runtime/src/daemon/instance-lock.ts:11-19, :47-50",
    "packages/runtime/src/daemon/server.ts:4799", "scripts/bench/journeys/two-people.cjs:1-9"]
log("items[R6-22].sources", "added the six G3 code references")
RUNS["R6"]["item_ids"].remove("R6-22")
log("runs[R6].item_ids", "R6-22 removed (moved to run R5c)")
p["windows"]["items_by_option"] = [x for x in p["windows"]["items_by_option"] if x["item"] != "R6-22"]
log("windows.items_by_option", "R6-22's row removed (both people now run on Linux)")
s61 = RUNS["R6"]["stops"][1]
assert s61.count("(R6-W05, R6-W14, R6-W17, R6-22, R6-W21)") == 1
RUNS["R6"]["stops"][1] = s61.replace("(R6-W05, R6-W14, R6-W17, R6-22, R6-W21)", "(R6-W05, R6-W14, R6-W17, R6-W21)")
log("runs[R6].stops[1]", "R6-22 taken out of the never-dropped-silently list")
rep(RUNS["R6"], "plain", ", your Claude subscription, two people working together, and voice.",
    ", your Claude subscription, and voice.", "runs[R6]")
rep(pr["plain"], "R6", ", your Claude subscription, two people working together, and voice.",
    ", your Claude subscription, and voice.", "owner runs.plain", owner=True)
rep(RUNS["R5c"], "plain", "switching a skill off, and a few smaller screens and settings;",
    "switching a skill off, paying through your Claude subscription and two people working together (you said yes to "
    "both), and a few smaller screens and settings;", "runs[R5c]")
rep(pr["plain"], "R5c", "switching a skill off, Find skills from Anthropic's skills (only with your yes),",
    "switching a skill off, paying through your Claude subscription and two people working together (you said yes to "
    "both), Find skills from Anthropic's skills (only with your yes),", "owner runs.plain", owner=True)
rep(Q["Q2"], "question",
    "and R5c-07 step 3 merges one plain one-line task; the sandbox lab's task pull requests (R4-01, R4-02's Q2-yes "
    "route, R4-03, R4-05) stay open, because 'Who merges accepted work' is set to 'You press Merge' before R4-01; the "
    "Windows run's tasks open pull requests that stay open (the Windows together project keeps the default 'You press "
    "Merge'), except that with Q3 yes R6-22's two people merge their tasks; and R6-20 makes one status issue.",
    "and R5c-07 step 3 merges one plain one-line task while step 4 leaves one open; the sandbox lab's task pull requests "
    "(R4-01, R4-02's Q2-yes route, R4-03, R4-05) stay open, because 'Who merges accepted work' is set to 'You press "
    "Merge' before R4-01; R6-22's two people (both on Linux; Q3 was answered yes) merge their tasks; the Windows run's "
    "tasks open pull requests that stay open (the Windows together project keeps the default 'You press Merge'); and "
    "R6-20 makes one status issue.", "questions[Q2]")
Q2_OWNER_OLD = ("Whatever you answer, the app's own work stays on forerunner-sandbox: the real-project run and the money "
                "stops merge their work into main, as in step P, and one targeted check merges one small change; the "
                "sandbox lab's pull requests are left open; the Windows run opens pull requests, left open unless two "
                "people working together is tested (then their tasks are merged), and one status issue.")
Q2_OWNER = ("Whatever you answer, the app's own work stays on forerunner-sandbox: the real-project run and the money "
            "stops merge their work into main, as in step P, and one targeted check merges one small change and leaves "
            "one open; the sandbox lab's pull requests are left open; the two-people check merges both people's tasks; "
            "the Windows run opens pull requests, left open, and one status issue.")
rep(PQ["Q2"], "default", Q2_OWNER_OLD, Q2_OWNER, "owner Q2", owner=True)
rep(I["R7-03"], "method",
    "Leave the Windows run's pull requests (open: the Windows together project keeps the default 'You press Merge'; "
    "R6-22's tasks are merged only with Q3 yes) and its one status issue (R6-20) as they are.",
    "Leave R6-22's merged tasks and their branches (both people on Linux) as they are. Leave the Windows run's pull "
    "requests (open: the Windows together project keeps the default 'You press Merge') and its one status issue (R6-20) "
    "as they are. Ask the owner to delete " + TOKEN_B + " and " + TOKEN_OAUTH + " from the environment settings and, if "
    "he wants, to revoke both tokens (by name only; the session never reads them).", "items[R7-03]")
# owner line and coverage row
setv(L["R6-22"], "how",
     "Only if you have a second GitHub account: Linux app's 'Book swap shelf' is one person, the Windows app the other "
     "via 'Work together'; both add tasks, Start, merge; one writes a private chat line.",
     "Only with your second GitHub account: on Linux, 'Book swap shelf' is one person; a second copy of the app joins "
     "via 'Work together'; both add tasks, Start, merge; one writes a private chat line.",
     "owner line R6-22", 35, owner=True)
setv(L["R6-22"], "platform", "linux, windows", "linux", "owner line R6-22")
r97 = row("Work together with another person, each with their own GitHub account")
setv(r97, "platforms", "Linux and Windows", "Linux", "coverage[work together, two people]")
setv(r97, "how",
     "Only if you have a second GitHub account: two installs work on the test repository; each must merge under its "
     "own name, and nothing private may leak.",
     "Only with your second GitHub account: two installs on Linux work on the test repository; each must merge under "
     "its own name, and nothing private may leak.", "coverage[work together, two people]", 30, owner=True)
# plan coverage notes
f67 = next(f for f in p["coverage"]["features"] if f["feature_id"] == "S4-67")
rep(f67, "note", "With Q3 yes: R6-22 (X-10).", "Q3 answered yes on 21 Dec: R6-22 (X-10), both installs on Linux.",
    "coverage.features[S4-67]")

# Q3 answered (plan and owner): the answer, with what the owner does
PLAN_Q3_BODY = (
    "The owner adds his second GitHub account to forerunner-sandbox with write access himself, makes a "
    "token for that account limited to forerunner-sandbox, and puts it in this cloud environment's settings as "
    + TOKEN_B + ", never in chat. R6-22 then runs on Linux in run R5c: person A is 'Book swap shelf' on /home/frp/fr-4, "
    "person B a second install on /home/frp/fr-4p with the second test token.")
PLAN_Q3_ANSWER = "Yes (21 Dec). " + PLAN_Q3_BODY
OWN_Q3_ANSWER = (
    "Yes. You add your second GitHub account to forerunner-sandbox with write access yourself, make a token for that "
    "account that can use only forerunner-sandbox, and put it in this cloud environment's settings as " + TOKEN_B + ", "
    "never in chat. Both people then work on Linux here, each in its own copy of the app.")
Q["Q3"]["answer"] = PLAN_Q3_ANSWER
setv(Q["Q3"], "question",
     "Do you have a second GitHub account that may join forerunner-sandbox, to test two people working together? Only "
     "you add the second account as a collaborator, yourself on GitHub; the session never changes the repository's "
     "settings or invitations.",
     "Answered yes on 21 Dec: " + PLAN_Q3_BODY + " The question was: Do you have a second GitHub account that may "
     "join forerunner-sandbox, to test two people working together? Only you add the second account as a collaborator, "
     "yourself on GitHub; the session never changes the repository's settings or invitations.", "questions[Q3]")
rep(Q["Q3"], "why", "With a yes, R6-22 runs it (about USD 1.2, counted in the plan's total as if you say yes).",
    "With the yes, R6-22 runs it on Linux in run R5c, both installs side by side in the cloud container (about USD 1.2, "
    "counted in the plan's total).", "questions[Q3]")
PQ["Q3"]["answer"] = OWN_Q3_ANSWER
written.append(("owner Q3.answer", OWN_Q3_ANSWER, None))
log("questions[Q3].answer and owner Q3.answer", "added")

# =====================================================================================================================
# G4: question 4 answered yes; new item R5c-23 (pay through the Claude subscription on Linux)
# =====================================================================================================================
R5C23 = {
    "id": "R5c-23", "run": "R5c", "area": "Claude subscription",
    "feature": "Pay through your Claude subscription on Linux: a fresh profile whose only Claude credential is the "
               "subscription token runs one chat answer and one small coder task",
    "why_at_risk": "The subscription route (U-048, ADR 0098: every call runs as one turn of the unmodified Claude Code "
                   "binary with the token as CLAUDE_CODE_OAUTH_TOKEN, "
                   "packages/runtime/src/provider/claude-code.ts:36-57) was last checked with a real subscription on 20 "
                   "Oct; step 4 otherwise pays only with the API key, and the Windows check R6-W17 is cut at rank 7 if "
                   "money runs short.",
    "method": (
        "Linux only, on the installed app (the fix build, R0-17). Gate: needs " + TOKEN_OAUTH + " (Q4 answered yes on "
        "21 Dec: the owner made it with 'claude setup-token' on his own computer and put it in this cloud environment's "
        "settings, never in chat), checked by name only in R0-06 step 0; without it this item is recorded as not "
        "tried.\n\n"
        "Set-up: a fresh profile /home/frp/fr-4s (its own FORERUNNER_HOME and dbus-run-session: R0-02's start script "
        "with the profile changed) whose only Claude credential is the subscription token. In the setup assistant "
        "choose the subscription route and paste the token into the box 'Subscription token' (testid "
        "setup-subscription, apps/ui/src/pages/SetupPage.tsx:665-690: 'It starts with sk-ant-oat'); the driver reads "
        + TOKEN_OAUTH + " inside its own process and never prints it. No API key is put in; no GitHub token either "
        "(the project is a local folder). No screenshot is taken while the box may show a value; the next screenshot "
        "shows 'A subscription token is saved.'.\n\n"
        "Steps: (1) Chat: ask one short question ('What can you do for a small website?') and read the answer. (2) New "
        "project linked to a local folder /home/frp/fr4-work/sub-site (no GitHub) with a one-line brief ('Add a file "
        "hello.md that says hello'); approve the plan and press Start; wait for the coder task and its review. (3) "
        "Costs: read the 'plan usage N%' badge (apps/ui/src/pages/project/CostsTab.tsx:152-160: the share of the plan's "
        "limit, requirements I.1, docs/requirements.md:151) and the By credential list (CostsTab.tsx:164-180: the "
        "subscription row is an estimate with its share of the allowance); no API key row and no API spend. (4) The "
        "token, names only: R0-06's exact-value scan over /home/frp/fr-4s, the logs and the evidence folder, with the "
        "pattern file that holds the subscription token (mode 600 in the scratchpad, deleted afterwards); it prints "
        "file names only and the count must be 0; the session and task logs are searched for 'sk-ant-oat' by count "
        "only. (5) If cheap (no model call is paid for a refused token): a second fresh profile /home/frp/fr-4s2, the "
        "subscription box given a made-up token, 'sk-ant-oat01-' followed by letters that are no token (any other "
        "start is refused before Claude Code starts, claude-code.ts:61-62); read the sentence Setup shows; if Setup "
        "takes it, send one chat line and read the refusal: the plain sentence 'Claude refused the subscription token "
        "(<kind>)... Run claude setup-token again and paste the new token in Settings → Accounts and keys.' "
        "(claude-code.ts:412-418), or Setup's own plain refusal. Driver: all of it. Owner: none here (he made the "
        "token)."),
    "bar": ("(1) The chat answer and (2) the coder task both finish (the task accepted by its review or sent back with "
            "a reason a person can read; either way it ran on the subscription). (3) The Costs page and the task show "
            "subscription usage: the 'plan usage N%' badge as a share of the plan's limit if the app shows it "
            "(requirements I.1), and the By credential subscription row; no API spend (no API key row; the month's API "
            "spend unchanged). (4) The token is never shown on screen, in logs or in files: the names-only scan finds 0 "
            "files and the logs hold no 'sk-ant-oat'. (5) A refused or expired token gives the plain sentence of "
            "claude-code.ts:412-418 (or Setup's own plain refusal), never a raw error; if step 5 was not cheap, it is "
            "recorded as not tried."),
    "evidence": "Screenshots of Setup ('A subscription token is saved.', no value shown), the chat answer, the task's "
                "drawer and result, Costs (the plan usage badge and By credential); the session log; the names-only "
                "scan's file count (never a match); for the wrong token, the sentence shown.",
    "cost_usd": 0,
    "cost_range": "0-0",
    "cost_basis": "USD 0 of API money: with no API key on the profile, every call runs through Claude Code on the "
                  "owner's subscription and counts against his Claude plan's usage, not API money "
                  "(packages/runtime/src/provider/claude-code.ts:36-57). One chat answer and one small coder task with "
                  "its review use about as much of the plan as USD 0.10-0.20 would at API prices (step P's coder run "
                  "plus review, about USD 0.12); the wrong-token try is refused before any model work. About 0.5 h.",
    "platform": "linux",
    "status": "draft",
    "covers": ["S4-05"],
    "from": ["S4-05", "X-11"],
    "sources": ["packages/runtime/src/provider/claude-code.ts:36-57", "packages/runtime/src/provider/claude-code.ts:61-62",
                "packages/runtime/src/provider/claude-code.ts:412-418", "apps/ui/src/pages/SetupPage.tsx:665-690",
                "apps/ui/src/pages/project/CostsTab.tsx:152-180", "apps/ui/src/pages/PlanAllowanceSection.tsx:76-80",
                "docs/requirements.md:151"],
    "never_cut": False,
    "optional": False,
    "cut_rank": None,
    "unsure": ("Whether Setup lets a profile finish with only the subscription token and no GitHub token; if it asks "
               "for one, the test token goes in as in R0-06 and the project stays a local folder. Whether the plan "
               "usage badge shows for a fresh profile with one task (planUsageShare may be null until usage is known); "
               "if it does not, the By credential row is judged and the missing badge recorded. The default "
               "subscription allowance is set low on purpose (Settings -> Claude subscription allowance, "
               "apps/ui/src/pages/PlanAllowanceSection.tsx:76-80); one chat answer and one small task stay far below "
               "it. Whether Setup checks a made-up token with a model call; if that would cost anything, step 5 is "
               "skipped as not cheap."),
    "conditional": "",
    "never_cut_reason": "",
}
assert list(R5C23) == list(I["R5c-22"]), (list(R5C23), list(I["R5c-22"]))
pos22 = [i["id"] for i in p["items"]].index("R5c-22")
p["items"].insert(pos22 + 1, R5C23)
p["items"].remove(n622)
p["items"].insert([i["id"] for i in p["items"]].index("R5c-23") + 1, n622)
I = {i["id"]: i for i in p["items"]}
RUNS["R5c"]["item_ids"] += ["R5c-23", "R6-22"]
log("items, runs[R5c].item_ids", "R5c-23 added after R5c-22; R6-22 moved after it (run R5c)")
setv(RUNS["R5c"], "hours", 5.0, 5.5, "runs[R5c]")
setv(RUNS["R5c"], "usd_range", "3.5-7", "4.2-9.1", "runs[R5c]")
setv(RUNS["R6"], "usd_range", "5.5-10", "4.8-8", "runs[R6]")
L23 = {"id": "R5c-23", "title": "Pay through your Claude subscription on Linux",
       "how": "On Linux, a fresh test profile whose only Claude sign-in is your subscription token: one chat answer and "
              "one small task; then read Costs, and try once with a wrong token.",
       "pass": "Both finish; Costs shows subscription usage and no API spend; the token never appears on screen, in logs "
               "or in files; a wrong token gets a plain sentence saying what to do.",
       "cost_usd": 0, "status": "draft", "must_run": False, "optional": False, "platform": "linux"}
assert list(L23) == list(L["R5c-22"])
pos20 = [ln["id"] for ln in own[1]].index("R5c-20")
own[1].insert(pos20 + 1, L23)
L["R5c-23"] = L23
for k_ in ("title", "how", "pass"):
    written.append((f"owner line R5c-23.{k_}", L23[k_], 12 if k_ == "title" else 35))
log("owner items-1.json", "line R5c-23 added after R5c-20")
# coverage row 9: 'Pay through your Claude subscription' on Linux and Windows
r9 = row("Use your Claude subscription instead of an API key")
setv(r9, "feature", "Use your Claude subscription instead of an API key", "Pay through your Claude subscription",
     "coverage[subscription]", 12, owner=True)
setv(r9, "items", ["R6-W17"], ["R5c-23", "R6-W17"], "coverage[subscription]")
setv(r9, "platforms", "Windows", "Linux and Windows", "coverage[subscription]")
setv(r9, "how",
     "Only if you sign in with your subscription on your PC yourself: switch Settings to it and run one task there.",
     "On Linux, a fresh test profile with only your subscription token runs one chat answer and one task; on your PC "
     "one task too, cut first if money runs short.", "coverage[subscription]", 30, owner=True)
del r9["question"]
r121 = row("Subscription allowance: Forerunner's share of your Claude subscription")
setv(r121, "why_not",
     "It needs your own Claude subscription in real use; the unit and integration tests cover it with a stand-in "
     "subscription.",
     "Reaching the allowance would use most of your Claude plan; tests with a stand-in subscription cover it. Its share "
     "on Costs is read in the subscription check.", "coverage[subscription allowance]", 30, owner=True)
n1 = cov["notes"][1]
assert n1.count("your Claude subscription ('Claude subscription sign-in'); ") == 1
cov["notes"][1] = n1.replace("your Claude subscription ('Claude subscription sign-in'); ", "")
written.append(("owner coverage.notes[1]", cov["notes"][1], None))
log("owner coverage.notes[1]", "the subscription is no longer an 'Only with your yes' row")
# plan coverage: S4-05 gains R5c-23; S4-07 is not provoked; sources
f05 = next(f for f in p["coverage"]["features"] if f["feature_id"] == "S4-05")
setv(f05, "step4_items", ["R6-W17"], ["R5c-23", "R6-W17"], "coverage.features[S4-05]")
setv(f05, "note",
     "Needs the owner's Claude login (subscription). Without it: automated suites (subscription stand-in in pnpm "
     "test:integration; tests/live live-4 needs a real subscription) and the owner's walk U-078 / U-048-055. With Q4 "
     "yes: R6-W17 and X-11.",
     "Needs the owner's Claude login (subscription); Q4 answered yes on 21 Dec. R5c-23 (Linux, a fresh profile whose "
     "only Claude credential is the subscription token) and R6-W17 (Windows, cut at rank 7), with X-11. Also the "
     "automated suites (subscription stand-in in pnpm test:integration; tests/live live-4 needs a real subscription) "
     "and the owner's walk U-078 / U-048-055.", "coverage.features[S4-05]")
f07 = next(f for f in p["coverage"]["features"] if f["feature_id"] == "S4-07")
setv(f07, "category", "not tested unless Q4", "not tested", "coverage.features[S4-07]")
setv(f07, "promise", "only with the owner's yes (Q4)", "not tested in step 4 (see the note)", "coverage.features[S4-07]")
setv(f07, "note", "Needs a subscription token. Automated suites only (subscription stand-in).",
     "Not provoked: reaching the allowance (it stops at 95%) would use most of the owner's Claude plan. Automated suites "
     "only (subscription stand-in). R5c-23 (Q4 answered yes) reads the subscription's share on Costs but does not "
     "provoke the stop.", "coverage.features[S4-07]")
SRC = {s["source_id"]: s for s in p["coverage"]["sources"]}
setv(SRC["S4-05"], "step4_items", ["R6-W17"], ["R5c-23", "R6-W17"], "coverage.sources[S4-05]")
setv(SRC["S4-05"], "note", "Not tested unless Q4.",
     "Linux: R5c-23 (Q4 answered yes). Windows: R6-W17 (only with Q4, cut at rank 7).", "coverage.sources[S4-05]")
assert [s for s in p["coverage"]["sources"] if s["source_id"] == "S4-07"][0]["note"] == "Not tested unless Q4."
for s in p["coverage"]["sources"]:
    if s["source_id"] == "S4-07":
        s["note"] = "Not provoked (see coverage.features S4-07)."
log("coverage.sources[S4-07].note", "'Not tested unless Q4.' -> 'Not provoked (see coverage.features S4-07).'")
setv(SRC["X-11"], "step4_items", ["R6-W17"], ["R5c-23", "R6-W17"], "coverage.sources[X-11]")
setl(t["known_limits"], 0,
     "S4-07 (subscription allowance stop) is not checked with a real model (Q4): a money stop on the subscription route "
     "only.",
     "S4-07 (the subscription allowance stop) is not provoked with a real model: reaching the allowance would use most "
     "of the owner's Claude plan; R5c-23 reads the subscription's share on Costs only.", "totals.known_limits")
# Q4 answered (plan and owner)
PLAN_Q4_BODY = (
    "The owner runs 'claude setup-token' on his own computer and puts the token in this cloud "
    "environment's settings as " + TOKEN_OAUTH + ", never in chat; R5c-23 uses it on a fresh Linux profile "
    "(/home/frp/fr-4s), and he pastes the same token on his PC for R6-W17. Using it counts against his Claude plan's "
    "usage, not API money (packages/runtime/src/provider/claude-code.ts:36-57; the app takes it in Settings -> Accounts "
    "and keys, :412-418).")
PLAN_Q4_ANSWER = "Yes (21 Dec). " + PLAN_Q4_BODY
OWN_Q4_ANSWER = (
    "Yes. You run 'claude setup-token' on your own computer and put the token in this cloud environment's settings as "
    + TOKEN_OAUTH + ", never in chat. I use it on a fresh test profile here on Linux, and you paste the same token on "
    "your PC for the Windows check. It uses a little of your Claude plan's usage, not API money.")
Q["Q4"]["answer"] = PLAN_Q4_ANSWER
setv(Q["Q4"], "question",
     "Will you sign in with your Claude subscription on the PC (you type it; never in chat) so the subscription path is "
     "tested?",
     "Answered yes on 21 Dec: " + PLAN_Q4_BODY + " The question was: Will you sign in with your Claude subscription "
     "on the PC (you type it; never in chat) so the subscription path is tested?", "questions[Q4]")
rep(Q["Q4"], "why", "and deleted in R7-03.",
    "and deleted in R7-03. With the yes, R5c-23 also runs on Linux, on a fresh profile whose only Claude credential is "
    "the subscription token (USD 0 of API money; it uses a little of the owner's plan usage); it is not in the cut "
    "list.", "questions[Q4]")
PQ["Q4"]["answer"] = OWN_Q4_ANSWER
written.append(("owner Q4.answer", OWN_Q4_ANSWER, None))
setv(PQ["Q4"], "why",
     "Step 4 otherwise uses only the API key. With a yes it costs about USD 0.10, counted in the plan's total as if you "
     "say yes. Even with a yes, the subscription check on Windows is in the cut list (step 7 under 'If money or time "
     "runs short'), so it can be cut if money or time runs short.",
     "Step 4 otherwise uses only the API key. On Linux the subscription check costs no API money and is not in the cut "
     "list. On Windows it costs about USD 0.10, counted in the plan's total as if you say yes; the subscription check on "
     "Windows is in the cut list (step 7 under 'If money or time runs short'), so it can be cut if money or time runs "
     "short.", "owner Q4", owner=True)
log("questions[Q4].answer and owner Q4.answer", "added")
# R0-06's exact-value scan covers the two new tokens
rep(I["R0-06"], "method",
    "the pattern file made from FORERUNNER_ANTHROPIC_API_KEY and FORERUNNER_TEST_GITHUB_TOKEN with mode 600",
    "the pattern file made from FORERUNNER_ANTHROPIC_API_KEY, FORERUNNER_TEST_GITHUB_TOKEN, " + TOKEN_B + " and "
    + TOKEN_OAUTH + " with mode 600", "items[R0-06]")

# =====================================================================================================================
# G2: coverage row 85 split: pull requests on Linux and Windows; merging by hand, in chains and automatically on Linux
# =====================================================================================================================
OLD85 = "Each task opens a pull request; Merge in order, merge chains, or merge automatically after review"
r85 = row(OLD85)
k85 = ROWS.index(r85)
assert (r85["items"], r85["platforms"], r85["must_run"], r85["status"]) == (["R1-15", "R6-W15"], "Linux and Windows",
                                                                           True, "tested")
ROW_PR = {"area": r85["area"], "feature": "Each task opens a pull request", "status": "tested",
          "items": ["R1-15", "R6-W15"], "must_run": True, "platforms": "Linux and Windows",
          "how": "Check that every task on Linux and on your PC opens its own pull request on the test repository, with "
                 "its work and nothing else.", "why_not": ""}
ROW_MERGE = {"area": r85["area"], "feature": "Merge by hand in order, in chains, or automatically after review",
             "status": "tested", "items": ["R1-15"], "must_run": True, "platforms": "Linux",
             "how": "On Linux, merge the project's pull requests by hand and automatically after review, chains "
                    "included; each Merge must work first time and main must end with all the work.", "why_not": ""}
ROWS[k85:k85 + 1] = [ROW_PR, ROW_MERGE]
for r_ in (ROW_PR, ROW_MERGE):
    written.append((f"coverage[{r_['feature']}].feature", r_["feature"], 12))
    written.append((f"coverage[{r_['feature']}].how", r_["how"], 30))
log("owner coverage.rows[85]", f"{OLD85!r} split into {ROW_PR['feature']!r} (Linux and Windows) and "
    f"{ROW_MERGE['feature']!r} (Linux): merging on Windows would come only from the two-people check, which now runs "
    "on Linux")

# =====================================================================================================================
# G5: the gate (no paid call before both tokens and the owner's go) and a relative calendar
# =====================================================================================================================
GATE = ("Step 0 (the gate), before any paid call of step 4: check by name only that " + TOKEN_B + " and " + TOKEN_OAUTH
        + " are set (for each: [ -n \"${NAME:-}\" ] && echo set || echo missing; the value is never printed, copied or "
        "read into the session) and that the owner has said go in this session. Until both are set and he has said go, "
        "only free steps run: R0's install, identity check, rehearsal on the free stand-in model and pass marks, and "
        "the fixes R0-10, R0-15, R0-16 and R0-17. ")
assert I["R0-06"]["method"].startswith("Fresh profile /home/frp/fr-4. In the setup assistant:")
I["R0-06"]["method"] = GATE + I["R0-06"]["method"]
log("items[R0-06].method", f"prefixed {GATE!r}")
rep(RUNS["R0"], "setup", "served on port 2870 (L-04).",
    "served on port 2870 (L-04). Gate (R0-06 step 0): no paid call before " + TOKEN_B + " and " + TOKEN_OAUTH + " are "
    "both set in this cloud environment's settings (checked by name only, never printed) and the owner has said go; "
    "until then only free steps run (R0's install, identity check, rehearsal on the free stand-in model and pass marks, "
    "and the fixes R0-10, R0-15, R0-16 and R0-17).", "runs[R0]")
RUNS["R0"]["stops"].insert(0, "A token is missing or the owner has not said go (R0-06 step 0): no paid call of any "
                              "run; only free steps go on, and the owner is told which name is missing (the name, "
                              "never a value).")
log("runs[R0].stops", "inserted at 0: the gate stop")
rep(RUNS["R0"], "plain", "the calibration test kit (R0-10, first, on 21 Dec)",
    "the calibration test kit (R0-10, first, before the tokens arrive)", "runs[R0]")
RUNS["R0"]["plain"] += (" No paid call starts before the second test token and the Claude subscription token are both "
                        "in place and the owner has said go.")
log("runs[R0].plain", "added the gate sentence")
rep(pr["plain"], "R0", "joined into one new build.",
    "joined into one new build. Its one paid cent waits until both of your tokens are in place and you have said go.",
    "owner runs.plain", owner=True)
setv(p["overview"], "when",
     "GitHub's checks on the release commit a08c9618 have all passed (CI run 50646573095 and Desktop app run "
     "50646573290, both green on 20 Dec at 15:53 UTC), so step 4 can start on 21 Dec: R0 installs that build and R3a "
     "uses the test kit after R0-10. The fixes R0-15 and R0-16 make a new commit whose CI and Desktop app runs must be "
     "green before the runs that meet them (R0-17); Windows installs the Desktop app run of the commit Linux tested. The "
     "hand-over waits for the Windows run on the day you name (Q1); if no day is found, you are asked again.",
     "GitHub's checks on the release commit a08c9618 have all passed (CI run 50646573095 and Desktop app run "
     "50646573290, both green on 20 Dec at 15:53 UTC). Before the owner's two tokens are in place, only free work runs: "
     "R0-10, R0-15 and R0-16 with R0-17's new build installed here, and R0's free steps on a08c9618 (install, identity "
     "check, rehearsal on the free stand-in model, pass marks). No paid call starts before " + TOKEN_B + " and "
     + TOKEN_OAUTH + " are both set and the owner has said go (R0-06 step 0; his message of 21 Dec). The fixes' new "
     "commit must have green CI and Desktop app runs before the runs that meet them (R0-17); Windows installs the "
     "Desktop app run of the commit Linux tested. The hand-over waits for the Windows run on the day you name (Q1); if "
     "no day is found, you are asked again.", "overview")
rep(p["overview"], "order",
    "R0 (R0-10 first) -> R3a -> R1 lines 1-28 (on a08c9618) -> R0-17 (the fix build with R0-15 and R0-16) -> R1-00 -> "
    "R2 ->",
    "R0's free steps (R0-10 first) and R0-17 (the fix build with R0-15 and R0-16), before the tokens -> the gate (both "
    "tokens set and the owner's go; R0-06 step 0) -> R0-06's paid cent -> R3a -> R1 lines 1-28 (on the newest installed "
    "build: the fix build if R0-17 is done, else a08c9618) -> R1-00 (on the fix build) -> R2 ->", "overview")
rep(RUNS["R1"], "setup",
    "Lines 1-28 start on a08c9618 on 22 Dec (a repository project; fr-4's month stays under its 80% line, so neither fix "
    "is met). R1-00, the planted control on a separate project linked to a local folder ('watch-check'), runs after "
    "R0-17 on the fix build as the first item of 23 Dec.",
    "Lines 1-28 start on paid day 1, after R3a, on the newest build installed by then: the fix build if R0-17 is done, "
    "else a08c9618 (a repository project; fr-4's month stays under its 80% line, so neither fix is met). R1-00, the "
    "planted control on a separate project linked to a local folder ('watch-check'), runs on the fix build after R0-17 "
    "and after lines 1-28.", "runs[R1]")
rep(I["R0-17"], "unsure", "the calendar allows the afternoon of 22 Dec.",
    "the calendar puts it before the tokens arrive; if it is not green by then, the runs that meet the fixes wait (R0's "
    "stop on a failed fix build).", "items[R0-17]")
rep(I["R1-00"], "method", "Runs after R0-17 (the fix build), as the first item of 23 Dec and before R2:",
    "Runs after R0-17 (the fix build) and after R1 lines 1-28, before R2:", "items[R1-00]")
setv(p["pre_step4_fixes"][0], "before_runs", "R3a (R3a-01, R3a-02, R3a-03, R3a-06's live-9 route); first thing on 21 Dec",
     "R3a (R3a-01, R3a-02, R3a-03, R3a-06's live-9 route); first, before the tokens arrive", "pre_step4_fixes[R0-10]")
setv(PF["R0-10"], "before", "the reviewer calibration run; first thing on 21 Dec",
     "the reviewer calibration run; first, before your tokens arrive", "owner fixes[R0-10]", owner=True)
OLD_CAL_HEAD = (
    "21 Dec: R0-10 (the live-3 fix, about 2 h) first, then R0 on a08c9618 (Desktop app run 50646573290), then R3a from "
    "the R0-10 commit; R0-15 (repoRefOf) and R0-16 (the 80% line) start, red first. 22 Dec: R1 lines 1-28 on a08c9618 "
    "(not R1-00); R0-15 and R0-16 reviewed, joined with R0-10, every suite, push, CI and the Desktop app run (R0-17). 23 "
    "Dec: R0-17 installs that build on Linux (identity check, ids.json), then R1-00, R2 and R3b (R3b-00 first). 24 Dec: "
    "R4, R5a, R5b, R5c. Windows on the day you name (Q1), installing desktop-windows-latest of the Desktop app run of "
    "the commit Linux tested; the hand-over waits for the Windows run, and if no day is found the owner is asked again "
    "(no hand-over without Windows unless he says so). R7's judging and sorting after the last run; fixes found in step "
    "4; hand-over about 29-31 Dec (Q10), or after the Windows run if that comes later. If R0-17 is not green by 23 Dec, "
    "R5a and R5b (benches without the test token) go ahead and every run on fr-4 that meets a fix waits. Session time "
    "can pause when the weekly Claude Code allowance runs low (it resets Sunday 27 Dec about 05:00 UTC). ")
NEW_CAL_HEAD = (
    "Before the tokens (no paid call): R0-10 (the live-3 fix, about 2 h) first; R0's free steps on a08c9618 (Desktop "
    "app run 50646573290: install, identity check, the rehearsal on the free stand-in model, every pass mark written "
    "down); R0-15 (repoRefOf) and R0-16 (the 80% line) red first, reviewed and joined with R0-10, every suite, push, CI "
    "and the Desktop app run, then R0-17 installs that build here (identity check, ids.json). After both tokens are in "
    "place (" + TOKEN_B + " and " + TOKEN_OAUTH + ", checked by name only) and the owner has said go (R0-06 step 0): "
    "paid day 1: R0-06's paid cent, R3a (from the R0-10 commit) and R1 (lines 1-28, then R1-00 on the fix build); paid "
    "day 2: R2 and R3b (R3b-00 first); paid day 3: R4, R5a, R5b and R5c. Windows on the day the owner names (Q1), "
    "installing desktop-windows-latest of the Desktop app run of the commit Linux tested; the hand-over waits for the "
    "Windows run, and if no day is found the owner is asked again (no hand-over without Windows unless he says so). "
    "Then R7's independent judging and sorting, the fixes found in step 4, and the hand-over about 8-10 days after the "
    "paid runs start (Q10), or after the Windows run if that comes later. If R0-17 is not green by paid day 2, R5a and "
    "R5b (benches without the test token) go ahead and every run on fr-4 that meets a fix waits. Session time can pause "
    "when the weekly Claude Code allowance runs low (it resets on Sunday about 05:00 UTC), which can add days. ")
assert t["calendar"].startswith(OLD_CAL_HEAD) and t["calendar"][len(OLD_CAL_HEAD):].startswith("Allowance rule:")
t["calendar"] = NEW_CAL_HEAD + t["calendar"][len(OLD_CAL_HEAD):]
log("totals.calendar", f"{OLD_CAL_HEAD!r} -> {NEW_CAL_HEAD!r}")
setv(pr, "calendar",
     "21 Dec: repair the test kit, then readiness and the reviewer calibration; the other two fixes start. 22 Dec: the "
     "real project on today's build, while the fixes are reviewed and joined into one new build. 23 Dec: install the "
     "new build, then the real project's linked-folder check, the money stops and the calibration inside the app. 24 "
     "Dec: the sandbox lab, the two test copies of the app and the targeted checks. Windows: on the day you name. Then "
     "independent judging, fixes for what step 4 finds, and the hand-over about 29–31 Dec, or after the Windows run if "
     "that comes later. If the weekly allowance runs low, work pauses until it resets on Sunday 27 Dec at about 05:00 "
     "UTC, and the must-run checks go first.",
     "Before your two tokens arrive: the three fixes, one new build installed here, and the free steps of readiness. "
     "After both tokens are in place and you have said go: day 1, the paid cent of readiness, the reviewer calibration "
     "and the real project; day 2, the money stops and the calibration inside the app; day 3, the sandbox lab, the two "
     "test copies of the app and the targeted checks. Windows: on the day you name. Then independent judging, fixes for "
     "what step 4 finds, and the hand-over about 8–10 days after the paid runs start, or after the Windows run if that "
     "comes later. If the weekly allowance runs low, work pauses until it resets on Sunday at about 05:00 UTC, which "
     "can add days, and the must-run checks go first.", "owner runs.calendar", owner=True)
# Q10 (plan and owner): the same, without fixed dates; hours from the recomputed totals below
HOURS_RUNS_NEW, HOURS_NEW = 43.25, 57.75
setv(Q["Q10"], "question",
     "Step 4 needs about 57.25 hours of session time (about 42.75 h of runs and 14.5 h of fixes before the runs that "
     "need them), plus about 4-6 hours per fix found during step 4 (and the weekly allowance may pause work until its "
     "reset on 27 Dec). Is it fine that the hand-over moves from about 23 Dec to about 29-31 Dec, or later if more fixes "
     "are needed?",
     "Step 4 needs about %.2f hours of session time (about %.2f h of runs and 14.5 h of fixes before the runs that need "
     "them), plus about 4-6 hours per fix found during step 4 (and the weekly allowance may pause work until its Sunday "
     "reset). Is it fine that the hand-over comes about 8-10 days after the paid runs start (once both tokens are in "
     "place and you have said go), or later if more fixes are needed?" % (HOURS_NEW, HOURS_RUNS_NEW), "questions[Q10]")
setv(Q["Q10"], "why",
     "The plan of 9 Dec estimated about 33 h for step 4 (NEXT-SESSION.md:767-841); the hand-over date of 23 Dec "
     "(NEXT-SESSION.md:494-499) cannot hold with the never-cut checks and Windows.",
     "The plan of 9 Dec estimated about 33 h for step 4 (NEXT-SESSION.md:767-841); the hand-over date it named "
     "(NEXT-SESSION.md:494-499) cannot hold with the never-cut checks and Windows.", "questions[Q10]")
rep(Q["Q10"], "default", "; it is still after 23 Dec, because those alone need more days.",
    "; those alone need several days after the paid runs start.", "questions[Q10]")
setv(PQ["Q10"], "question",
     "Step 4 needs about 57.25 hours of session time: about 42.75 hours of runs and 14.5 hours of fixes first, plus "
     "about 4–6 hours for each fault found during step 4. The weekly allowance may pause work until it resets on Sunday "
     "27 Dec. Is it fine that the hand-over moves from about 23 Dec to about 29–31 Dec, or later if more fixes are "
     "needed?",
     "Step 4 needs about %.2f hours of session time: about %.2f hours of runs and 14.5 hours of fixes first, plus about "
     "4–6 hours for each fault found during step 4. The weekly allowance may pause work until it resets on Sunday. Is "
     "it fine that the hand-over comes about 8–10 days after the paid runs start, or later if more fixes are needed?"
     % (HOURS_NEW, HOURS_RUNS_NEW), "owner Q10", owner=True)
rep(PQ["Q10"], "default", "That is still after 23 Dec, because those alone need more days.",
    "Those alone need several days after the paid runs start.", "owner Q10", owner=True)
# the page: one plain gate line under the title; the fixes intro without 'today'
page_rep("G5: the gate line under the title",
         "Nothing is spent until you have read this.</p>\n",
         "Nothing is spent until you have read this.</p>\n<p class=\"gate\">No paid run starts until both things you "
         "are giving me are in place, the second test token and your Claude subscription token (each in this cloud "
         "environment's settings, never in chat), and you have said go.</p>\n")
page_rep("G5: the fixes intro", "Runs that don't meet them start on today's build meanwhile.",
         "If the new build is not ready when your two tokens are in place, runs that don't meet them start on today's "
         "build meanwhile.")
page_rep("G5: the gate line's style", ".lede{font-size:19px;max-width:62ch;margin:12px 0 0}",
         ".lede{font-size:19px;max-width:62ch;margin:12px 0 0}.gate{max-width:62ch;margin:10px 0 0;padding:8px 12px;"
         "border-left:3px solid var(--org);background:var(--tint);font-weight:600}")
# the page: an answered question shows the answer instead of its default
page_rep("G3/G4: answered questions show the answer",
         '''        out.append(f'<li id="q-{n}">{topic}<p class="qq">{E(plain(q.get("question")))}</p>{lst}'
                   f'<p class="qw">{E(plain(q.get("why", "")))}</p>'
                   f'<p class="qd"><b>{E(label)}</b> {default}</p></li>')''',
         '''        # check 12, G3/G4: an answered question shows your answer and what you do for it, not its default
        tail = (f'<p class="qa"><b>Your answer:</b> {E(plain(q["answer"]))}</p>' if q.get("answer") else
                f'<p class="qd"><b>{E(label)}</b> {default}</p>')
        out.append(f'<li id="q-{n}">{topic}<p class="qq">{E(plain(q.get("question")))}</p>{lst}'
                   f'<p class="qw">{E(plain(q.get("why", "")))}</p>{tail}</li>')''')
page_rep("G3/G4: which questions are answered",
         'QTOPIC = {q["id"]: q.get("topic") or "" for q in QLIST}\n',
         'QTOPIC = {q["id"]: q.get("topic") or "" for q in QLIST}\n'
         '# check 12: the questions you have answered (an "answer" in owner/plain-questions.json), named in the intro\n'
         'Q_ANSWERED = [QNUM[q["id"]] for q in QLIST if q.get("answer")]\n'
         'answered_line = ""\n'
         'if Q_ANSWERED:\n'
         '    _qa = [str(n_) for n_ in Q_ANSWERED]\n'
         '    _qa = _qa[0] if len(_qa) == 1 else ", ".join(_qa[:-1]) + " and " + _qa[-1]\n'
         '    answered_line = (f" You have answered question{\'s\' if len(Q_ANSWERED) > 1 else \'\'} {_qa}; your answer "\n'
         '                     f"and what you do for it are shown under {\'each\' if len(Q_ANSWERED) > 1 else \'it\'}.")\n')
page_rep("G3/G4: the questions intro",
         "<p>Each question has a default. If you don't answer it, I go ahead with the default.</p>",
         "<p>Each question has a default. If you don't answer it, I go ahead with the default.{E(answered_line)}</p>")
page_rep("G3/G4: the answer's style", ".qw{color:var(--mute);margin:4px 0}.qd{margin:4px 0}",
         ".qw{color:var(--mute);margin:4px 0}.qd{margin:4px 0}.qa{margin:6px 0 4px;padding:6px 10px;"
         "border-left:3px solid var(--grn);background:var(--tint)}")
# the page: a check paid through the subscription does not say 'no model money'
page_rep("G4: a subscription check's money word",
         '''{"no model money" if cost == 0 else usd(cost)}''',
         '''{("no API money; it uses a little of your Claude plan" if "Claude plan" in str(it.get("cost_basis", "")) else "no model money") if cost == 0 else usd(cost)}''')

# =====================================================================================================================
# G6: nits
# =====================================================================================================================
rep(L["R7-05"], "pass", "equals the spending log;", "equals the spending record;", "owner line R7-05", 35, owner=True)
rep(L["R6-W02"], "how", "you type the Claude API key and test GitHub token into setup;",
    "you type the Claude API key and the test token into setup;", "owner line R6-W02", 35, owner=True)
rep(I["R6-W02"], "method", "the owner types the Claude API key and the forerunner-sandbox GitHub token",
    "the owner types the Claude API key and the test token (the forerunner-sandbox token)", "items[R6-W02]")
TOK_OLD = "The API key and the forerunner-sandbox token are kept in Windows Credential Manager"
TOK_NEW = "The Claude API key and the test token are kept in Windows Credential Manager"
rep(I["R6-W02"], "feature", TOK_OLD, TOK_NEW, "items[R6-W02]")
rep(WIN["R6-W02"], "title", TOK_OLD, TOK_NEW, "windows.items_by_option[R6-W02]")
for s in p["coverage"]["sources"]:
    if TOK_OLD in s["title"]:
        rep(s, "title", TOK_OLD, TOK_NEW, f"coverage.sources[{s['source_id']}]")
setl(p["windows"]["options"][0]["owner_clicks"], 9,
     "10. In Forerunner's setup assistant type the Claude API key and the forerunner-sandbox token yourself (the session "
     "never sees them).",
     "10. In Forerunner's setup assistant type the Claude API key and the test token yourself (the session never sees "
     "them).", "windows.options[A].owner_clicks")
rep(I["R6-W15"], "bar", "agree to the cent everywhere", "agree to the centime everywhere", "items[R6-W15]")
rep(L["R6-W15"], "pass", "agree to the cent everywhere", "agree to the centime everywhere", "owner line R6-W15", 35,
    owner=True)
# picker labels (apps/ui/src/pages/project/NewTaskDialog.tsx:104-107: '<name>: <first sentence>')
setv(L["R5c-04"], "how",
     "On Linux, in one project, give one small task each to the designer, writer, data analyst, evaluator, migration "
     "specialist and deployment specialist. If money is short, only the first three.",
     "On Linux, one task each, picked from New task's 'Who does it' list: 'designer: Produces...', 'writer-marketing: "
     "Writes...', 'data-analyst: Answers...', 'science-evaluator: Checks...', 'migration-specialist: Plans...', "
     "'ops-deploy: Builds, packages and deploys...'; if money is short, the first three.", "owner line R5c-04", 35,
     owner=True)
rep(I["R5c-04"], "method", "(rank 4 in the cut order).",
    "(rank 4 in the cut order). Each task's specialist is picked in New task's 'Who does it' list, whose labels read "
    "'<name>: <first sentence of its description>' (apps/ui/src/pages/project/NewTaskDialog.tsx:104-107), for example "
    "'ops-deploy: Builds, packages and deploys...'; the task rows then use the app's own words "
    "(apps/ui/src/lib/task-actions.ts:357-370, for example 'deployment specialist').", "items[R5c-04]")
setv(L["R1-14"], "how",
     "On Linux in 'Book swap shelf', Tasks -> 'New task' with the 'reviewer' specialist: review the three pages for "
     "accessibility, write what to fix, and change no file.",
     "On Linux in 'Book swap shelf', Tasks -> 'New task', 'Who does it' -> 'reviewer: Reads a change...': review the "
     "three pages for accessibility, write what to fix, change no file.", "owner line R1-14", 35, owner=True)
setv(L["R1-12"], "how",
     "On Linux in 'Book swap shelf', press Cancel on a running task, then Undo; use Edit to change a review level; add a "
     "reviewer task with New task; press Redo with a note.",
     "On Linux in 'Book swap shelf', press Cancel on a running task, then Undo; change a review level with Edit; add a "
     "'reviewer: Reads a change...' task with New task; press Redo with a note.", "owner line R1-12", 35, owner=True)
# R5c-06: the highest level runs inside budgets; merging still follows 'Who merges accepted work'
rep(I["R5c-06"], "bar", "Highest: runs and merges inside budgets.",
    "Highest: runs inside budgets; merging still follows 'Who merges accepted work' "
    "(packages/runtime/src/loop/merge.ts:937-940, :981).", "items[R5c-06]")
rep(L["R5c-06"], "pass", "Highest runs and merges inside budgets.",
    "Highest runs inside budgets; merging still follows 'Who merges accepted work'.", "owner line R5c-06", 35,
    owner=True)
# R4-01: 'You press Merge' until R4-05 ends
MERGE_OLD = ("The setting stays 'You press Merge' for the rest of step 4: R4-02's Q2-yes route, R4-03, R4-05, R5c-07 "
             "and R5c-18 run with it, and no later item needs automatic merging, so none switches it on.")
MERGE_NEW = ("The setting must stay 'You press Merge' until R4-05 ends (R4-02's Q2-yes route, R4-03 and R4-05 run with "
             "it); no later item needs automatic merging, so none switches it on, and R5c-07, R5c-18 and R6-22 find it "
             "unchanged.")
rep(I["R4-01"], "method", MERGE_OLD, MERGE_NEW, "items[R4-01]")
# R5c-22: every task that started before it is let finish; six to eight runs, USD 0.15 (0.1-0.3)
n522 = I["R5c-22"]
rep(n522, "method", "a task that started before it (the coder task, if the plan put it first) is let finish.",
    "every task that started before it (the coder task, if the plan put it first) is let finish.", "items[R5c-22]")
rep(n522, "bar", "a task that started before it ran to its end.", "every task that started before it ran to its end.",
    "items[R5c-22]")
rep(n522, "cost_basis",
    "USD 0.15 (0.1-0.25): six or seven short paid runs on one-line files: one coder run (step 5), two coder runs (step "
    "7), one plan (step 14), one or two task runs (step 15: the first task the card gave notes-style, and a task that "
    "started before it; the others wait) and one added writer task planned and started (step 18); each about USD "
    "0.017-0.036 with its review (about 0.023 on average: 6.5 x 0.023 = 0.15; 6 x 0.017 = 0.10 to 7 x 0.036 = 0.25),",
    "USD 0.15 (0.1-0.3): six to eight short paid runs on one-line files: one coder run (step 5), two coder runs (step "
    "7), one plan (step 14), one to three task runs (step 15: the first task the card gave notes-style, and every task "
    "that started before it; the others wait) and one added writer task planned and started (step 18); each about USD "
    "0.017-0.037 with its review (about 0.022 on average: 7 x 0.022 = 0.15; 6 x 0.017 = 0.10 to 8 x 0.037 = 0.30),",
    "items[R5c-22]")
setv(n522, "cost_range", "0.1-0.25", "0.1-0.3", "items[R5c-22]")
assert n522["cost_usd"] == 0.15
assert half_up(7 * Decimal("0.022")) == 0.15 and half_up(6 * Decimal("0.017")) == 0.10 \
    and half_up(8 * Decimal("0.037")) == 0.30

# =====================================================================================================================
# recompute runs and totals (make_v4 formulas) and the texts that quote them
# =====================================================================================================================
before_runs = {r["id"]: (r["items_planned_usd"], r["optional_usd"], r["usd"], r["stop_at_usd"]) for r in p["runs"]}
for r_ in p["runs"]:
    ids = r_["item_ids"]
    r_["items_planned_usd"] = round(sum(I[i]["cost_usd"] for i in ids if not I[i]["optional"]), 2)
    r_["optional_usd"] = round(sum(I[i]["cost_usd"] for i in ids if I[i]["optional"]), 2)
    r_["usd"] = round(r_["items_planned_usd"] + r_["retry_allowance_usd"], 2)
    r_["stop_at_usd"] = stop_at(r_["id"], r_["usd"])
    lo, hi = (float(x) for x in r_["usd_range"].split("-"))
    assert r_["usd"] <= hi + 1e-9, (r_["id"], "planned + retries + only-if-needed + yes-checks pass the range's top")
changed_runs = {k: (before_runs[k], (r_["items_planned_usd"], r_["optional_usd"], r_["usd"], r_["stop_at_usd"]))
                for k, r_ in RUNS.items()
                if before_runs[k] != (r_["items_planned_usd"], r_["optional_usd"], r_["usd"], r_["stop_at_usd"])}
assert changed_runs == {"R5c": ((4.95, 0.0, 4.95, 7.43), (6.15, 0.0, 6.15, 9.23)),
                        "R6": ((8.11, 0.5, 8.11, 10.0), (6.91, 0.5, 6.91, 10.0))}, changed_runs
for k_, (old_, new_) in changed_runs.items():
    log(f"runs[{k_}] items_planned_usd, optional_usd, usd, stop_at_usd", f"{old_} -> {new_}")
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
assert hours_runs == HOURS_RUNS_NEW and round(hours_runs + t["hours_fixes"], 2) == HOURS_NEW, hours_runs
setv(t, "hours_runs", 42.75, hours_runs, "totals")
setv(t, "hours", 57.25, HOURS_NEW, "totals")
setv(t, "hours_note",
     "About 42.75 hours of runs plus 14.5 hours of fixes before step 4 (R0-10 2, R0-15 4, R0-16 6, R0-17 2.5) = about "
     "57.25 hours, plus about 4-6 hours per fix found during step 4 and its real-model re-check.",
     "About %.2f hours of runs plus 14.5 hours of fixes before step 4 (R0-10 2, R0-15 4, R0-16 6, R0-17 2.5) = about "
     "%.2f hours, plus about 4-6 hours per fix found during step 4 and its real-model re-check." % (hours_runs, HOURS_NEW),
     "totals")
cond_needed = [i for i in noi if i["conditional"] and not YES.match(i["conditional"])]
cond_yes = [i for i in noi if YES.match(i["conditional"] or "")]
needed_usd = round(sum(i["cost_usd"] for i in cond_needed), 2)
yes_usd = round(sum(i["cost_usd"] for i in cond_yes), 2)
assert (needed_usd, yes_usd) == (1.0, 1.85)
pos = {i["id"]: k for k, i in enumerate(p["items"])}
order = [r_["id"] for r_ in p["runs"]]
nc = sorted((i["id"] for i in p["items"] if i["never_cut"]), key=lambda x: (order.index(I[x]["run"]), pos[x]))
assert t["never_cut_ids"] == nc and t["never_cut_count"] == len(nc) == 47
assert t["never_cut_usd"] == round(sum(I[x]["cost_usd"] for x in nc), 2) == 22.71
p["draft_items"] = [i["id"] for i in p["items"] if i["status"] == "draft"]
log("draft_items", f"regenerated in item order ({len(p['draft_items'])}): R5c-23 added, R6-22 moved")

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
assert sorted(regen) == ["optional_note", "totals_note"], regen  # R6-22 moved in the item order; hours changed
for v in (planned, conditional_usd, retry, ppr, margin, margin_outer):
    assert "USD %.2f" % v in p["overview"]["money"], v
log("runs, totals, totals.optional_note, totals.totals_note",
    "recomputed with the make_v4 formulas: no total changed (planned 40.87, conditional 2.85, optional 3.35, "
    "optional_conditional 0.00, planned_plus_reserve 63.72, margin 9.28, outer 31.08); R5c 4.95 -> 6.15 (stop 7.43 -> "
    "9.23), R6 8.11 -> 6.91 (stop stays 10.0); hours 57.25 -> 57.75 (R5c 5.0 -> 5.5 for R5c-23); the two notes "
    "regenerate with R6-22 in its new place in the item order and the new hours; overview.money keeps its words.")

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
assert feat_changes == ["S4-05"], feat_changes
assert (f05["category"], f05["lowest_cut_rank"], f05["all_cuttable"]) == ("draft only", 7, False)

# ---------- owner coverage statuses, counts and by_area (fix9_owner's rule) ----------
STATUSES = ["tested", "tested (draft method)", "planned, cut first if money runs short",
            "optional, only if money allows", "only with your yes", "not tested in step 4"]
CUT = "planned, cut first if money runs short"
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
assert status_changes == [("Pay through your Claude subscription", "only with your yes", "tested (draft method)")], \
    status_changes
log("owner coverage.rows[subscription].status", "'only with your yes' -> 'tested (draft method)' (R5c-23 needs no yes)")
cov["counts"] = {"rows": len(ROWS), "areas": len({r_["area"] for r_ in ROWS}),
                 **{s: sum(1 for r_ in ROWS if r_["status"] == s) for s in STATUSES},
                 "must_run": sum(1 for r_ in ROWS if r_["must_run"])}
cov["by_area"] = {a: {s: sum(1 for r_ in ROWS if r_["area"] == a and r_["status"] == s) for s in STATUSES}
                  for a in dict.fromkeys(r_["area"] for r_ in ROWS)}
EXPECT_COUNTS = {"rows": 171, "areas": 16, "tested": 85, "tested (draft method)": 35, CUT: 9,
                 "optional, only if money allows": 2, "only with your yes": 6, "not tested in step 4": 34,
                 "must_run": 55}
assert cov["counts"] == EXPECT_COUNTS, cov["counts"]
log("owner coverage.counts, coverage.by_area", f"recomputed by the status rule: {cov['counts']}")

# =====================================================================================================================
# verification record
# =====================================================================================================================
p["verification"]["v4_fix12"] = {
    "owner_message": {
        "when": "21 Dec, 00:2x UTC",
        "text": OWNER_MESSAGE,
        "read_as": [
            "Questions 3 and 4 are answered yes. No paid call happens until both tokens are in place and the owner "
            "has said go (R0-06 step 0, runs[R0].setup and stops[0], overview.when, totals.calendar).",
            "The owner puts both tokens in this cloud environment's settings as environment variables, never in chat: "
            + TOKEN_B + " (a token for the second account, limited to forerunner-sandbox; he adds that account to "
            "forerunner-sandbox with write access himself) and " + TOKEN_OAUTH + " (made by 'claude setup-token' on "
            "his own computer).",
            "The app's subscription sign-in takes a token from 'claude setup-token' pasted in Settings -> Accounts and "
            "keys (packages/runtime/src/provider/claude-code.ts:36-57, :412-418); using it counts against his Claude "
            "plan's usage, not API money.",
        ],
    },
    "decisions": {
        "G1": "R2-05's automatic fr-4b fallback is now STOP AND ASK: on either trigger (R2-05 under route (ii); R0-08 "
              "under route (i), before fr-4 passes its 80% line) a finding is recorded and the owner is asked before "
              "anything else runs on fr-4's later items; no run moves on its own. Route (i)'s fr-4b use for R2-05/R2-06 "
              "('swap-money') stays. The contingency profile is /home/frp/fr-4c; totals.fallback_fr4b is replaced by "
              "totals.fallback_if_asked (trigger, profile, moves_only_with_owner_yes, runs_there, not_tried, each entry "
              "with a plain part text); all of R5c-07 and R5c-21's 'Quit waiting for a skills read' row are now not "
              "tried there; R2-05 says why 'Work together' is not used on fr-4c; risks[0] says raise first, else stop "
              "and ask; the page has one computed line in run 4's section and one under 'Checks that are never cut', "
              "without '(in part)' and without the Q2-only parts.",
        "G2": "Coverage row 85 split: 'Each task opens a pull request' (Linux and Windows: R1-15, R6-W15) and 'Merge by "
              "hand in order, in chains, or automatically after review' (Linux: R1-15). Merging on Windows would have "
              "come only from the two-people check, which now runs on Linux, so it is not in step 4.",
        "G3": "Question 3 answered yes (plan and owner files carry the answer and what the owner does). Two installs "
              "can run side by side on Linux (g3_code below), so R6-22 moves to run R5c: person A is 'Book swap shelf' "
              "on /home/frp/fr-4, person B a second install on /home/frp/fr-4p with the second test token; platform "
              "linux, draft, not yet walked. R6 stays stopped at USD 10; R5c's stop is recomputed; totals unchanged. "
              "R6's stop list, the Windows table, Q2 (plan and owner) and the run summaries follow.",
        "G4": "Question 4 answered yes. New item R5c-23 'Pay through your Claude subscription on Linux' (linux, draft, "
              "run R5c, USD 0 of API money, about 0.5 h): fresh profile /home/frp/fr-4s with only the subscription "
              "token; one chat answer and one small coder task in a local folder project; Costs shows subscription "
              "usage and no API spend; the token never shown (names-only scan); a wrong token on /home/frp/fr-4s2 if "
              "cheap. R6-W17 stays on Windows at cut rank 7. Owner line, coverage row 'Pay through your Claude "
              "subscription' (Linux and Windows), counts and by_area; 134 items.",
        "G5": "R0-06 has a step 0: both token names checked (test -n, never printed) and the owner's go before any paid "
              "call; the calendar (plan and owner), overview.when/order, R1's set-up, R0-17, R1-00, the R0-10 fix line "
              "and Q10 (plan and owner) are relative, without fixed dates; the page has one plain gate line under the "
              "title.",
        "G6": "'spending record' (R7-05); 'the test token' and 'the second test token'; 'to the centime'; Q2 owner text; "
              "the picker labels from New task's 'Who does it' list (R5c-04, R1-14, R1-12; NewTaskDialog.tsx:104-107); "
              "R5c-22 'every task that started before it', six to eight runs, USD 0.15 (0.1-0.3); R5c-06 'Highest: "
              "runs inside budgets; merging still follows Who merges accepted work' (merge.ts:937-940, :981); R4-01 "
              "'You press Merge' until R4-05 ends.",
    },
    "g3_code": G3_CODE,
    "applied": applied,
    "totals": "unchanged: planned 40.87, conditional 2.85, optional 3.35, optional_conditional 0.00, "
              "planned_plus_reserve 63.72, margin 9.28, outer 31.08; hours 57.75 (runs 43.25 + fixes 14.5)",
    "not_done_here": [
        "The plan's date stays 2026-12-20 (the page's 'Plan of' stamp).",
        "R6's hours stay 6 although R6-22 left it (its Windows time was shared with the other Windows checks); R5c "
        "gains only R5c-23's 0.5 h, as the lead set.",
        "R5b-06's subscription checks (a test copy of the app has no subscription token) stay recorded as not tried.",
        "Coverage row 'Subscription allowance' stays not tested (reaching the allowance would use most of the owner's "
        "plan); its reason now says the share is read in the subscription check. S4-07 is 'not tested' (not provoked).",
        "The tag on R6-22 and R6-W17 still reads 'only with your yes (question N)'; the answers show under questions 3 "
        "and 4.",
    ],
}

# =====================================================================================================================
# self-check on the new state (fix11 checks, adapted, plus this round's)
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
    "fallback_if_asked": [e["item"] for e in FB["runs_there"] + FB["not_tried"]]
                         + [x for tr in FB["trigger"] for x in ID_RE.findall(tr)],
}
for where, lst in refs.items():
    assert not [x for x in lst if x not in ids], where
for c in t["cut_order"]:
    for x in ID_RE.findall(c["items"]):
        assert not I[x]["never_cut"] and (I[x]["cut_rank"] == c["rank"] or
                                          (I[x].get("cut_part") or {}).get("rank") == c["rank"]), (x, c["rank"])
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
for bad in ("fallback_fr4b", "R2-05's fallback", "or fr-4b after", "fr-4b instead of", "move to fr-4b"):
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
# no schedule date after 20 Dec in the live plan; '21 Dec' only where the owner's answers and message are named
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
assert "steps 3-4 are recorded as not tried" not in json.dumps(I["R5c-07"])
for x in ("R4-01 steps 1-8 and 10-12", "R4-02's Q2-yes route", "R4-03", "R5c-07;", "R5c-16", "R5c-18's rebase conflict card",
          "R5c-19", "R4-05", "R5c-21 row 41, row 42 items 1-7 and the 'Quit waiting for a skills read' row", "R6-22"):
    assert x in I["R2-05"]["method"], x
assert "R5c-07, R5c-16" in RUNS["R5c"]["setup"] and "U-114 steps 1-12 (on fr-4 only" in RUNS["R4"]["setup"]
m401 = I["R4-01"]["method"]
assert "project A" not in m401 and "steps 1-12 run in the Book swap shelf project" in m401
assert "Only step 9" in m401 and "runs on fr-4c" in m401
for s in ("steps 1-3", "steps 4-5", "steps 6-8", "steps 10-12"):
    assert s in m401, s
assert "steps 1-8 and 10-12 are recorded as not tried" in I["R4-01"]["bar"]
# G1: totals.fallback_if_asked, R2-05's lists and every listed item's own text agree
assert t["fallback_if_asked"] is FB and set(FB) == {"trigger", "profile", "moves_only_with_owner_yes", "runs_there",
                                                     "not_tried"}
assert FB["profile"] == FR4C and FB["moves_only_with_owner_yes"] is True
assert [ID_RE.findall(tr) for tr in FB["trigger"]] == [["R2-05"], ["R0-08"]]
assert "route (ii)" in FB["trigger"][0] and "route (i)" in FB["trigger"][1]
m205 = I["R2-05"]["method"]
assert ("recorded as not tried there, not passed: " + FB_LIST + " (the last one because") in m205
assert ("Still run there: " + FB_THERE + "; every other item") in m205
for want in ("no run moves to another profile on its own", "record a finding, pause, and ask the owner",
             "Only with his yes", "'Work together' is not used on fr-4c", "with the same id and name",
             "no check covers that set-up, so a fault there could not be told apart from a real one",
             "api-types.ts:2181-2218", "repository-use.ts:682-712", ":721-735", "create-project.ts:71-75",
             "repository-words.ts:304-311", "R6-W15 rules out", "/home/frp/fr-4c", "totals.fallback_if_asked",
             "then R2-05 and R2-06 run on the fresh profile /home/frp/fr-4b, in an app-made project 'swap-money'"):
    assert want.lower() in m205.lower(), want
assert "no run moves to another profile on its own" in I["R0-08"]["method"] and "ask the owner" in I["R0-08"]["method"]
for e in FB["not_tried"] + FB["runs_there"]:
    assert {"item", "part", "plain"} <= set(e) <= {"item", "part", "plain", "only_with"}, e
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
assert {e["item"] for e in FB["runs_there"]} <= {e["item"] for e in FB["not_tried"]}
assert {e["item"] for e in FB["not_tried"] if e.get("only_with")} == {"R4-02", "R5c-18"}
assert "totals.fallback_if_asked" in RUNS["R2"]["stops"][2] and "totals.fallback_if_asked" in RUNS["R5c"]["setup"]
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
    if i["run"] in ("R6", "R7"):
        continue  # the Windows run and the clean-up do not use fr-4c
    assert i["id"] in {e["item"] for e in FB["not_tried"]}, i["id"]
# F1 (check 11), with G6's R4-01 wording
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
assert Q2_OWNER in PQ["Q2"]["default"] and PQ["Q2"]["default"].endswith("Nothing a fault writes there is undone without "
                                                                         "your yes.")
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
# check 10/11 E4-E12 still hold
assert RUNS["R6"]["stops"][1].count("USD 10") == 3 and "never dropped silently" in RUNS["R6"]["stops"][1]
assert "(R6-W05, R6-W14, R6-W17, R6-W21)" in RUNS["R6"]["stops"][1] and "R6-22" not in RUNS["R6"]["stops"][1]
assert "drop R6-22 first" not in json.dumps(p["runs"])
assert "cut order rank 7" in Q["Q4"]["why"] and "R6-W17" in Q["Q4"]["why"]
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
assert RUNS["R5c"]["hours"] == 5.5 and RUNS["R6"]["hours"] == 6
assert "ledger" not in p["overview"]["money"] and "bench" not in p["overview"]["money"]
assert list(p["verification"].keys())[-3:] == ["v4_fix10", "v4_fix11", "v4_fix12"]
assert "Anthropic key" not in LIVE_JSON and "own safe" not in LIVE_JSON and "Claude key" not in LIVE_JSON
# G2
assert ROWS[k85] is ROW_PR and ROWS[k85 + 1] is ROW_MERGE and OLD85 not in [r_["feature"] for r_ in ROWS]
assert (ROW_PR["status"], ROW_MERGE["status"]) == ("tested", "tested")
# G3
assert I["R6-22"]["run"] == "R5c" and I["R6-22"]["platform"] == "linux" and RUNS["R5c"]["item_ids"][-2:] == ["R5c-23", "R6-22"]
assert "R6-22" not in RUNS["R6"]["item_ids"] and "R6-22" not in [x["item"] for x in p["windows"]["items_by_option"]]
for cite in ("lib.rs:155", "linux.rs:36-37", "dirs.rs:3-4", "instance-lock.ts:11-19", "server.ts:4799",
             "two-people.cjs:1-9", "/home/frp/fr-4p", TOKEN_B, "never prints them", "project A = 'Book swap shelf'"):
    assert cite in I["R6-22"]["method"], cite
assert [i["id"] for i in p["items"]].index("R6-22") == [i["id"] for i in p["items"]].index("R5c-23") + 1
assert "two people working together" not in RUNS["R6"]["plain"] + pr["plain"]["R6"]
assert "two people working together" in RUNS["R5c"]["plain"] and "two people working together" in pr["plain"]["R5c"]
assert Q["Q3"]["answer"] == PLAN_Q3_ANSWER and Q["Q3"]["question"].startswith("Answered yes on 21 Dec: ")
assert PQ["Q3"]["answer"] == OWN_Q3_ANSWER and TOKEN_B in OWN_Q3_ANSWER and "never in chat" in OWN_Q3_ANSWER
assert "write access" in OWN_Q3_ANSWER
# G4
n23 = I["R5c-23"]
assert (n23["run"], n23["platform"], n23["status"], n23["cost_usd"], n23["conditional"], n23["optional"],
        n23["never_cut"], n23["cut_rank"]) == ("R5c", "linux", "draft", 0, "", False, False, None)
for want in ("/home/frp/fr-4s", "/home/frp/fr-4s2", TOKEN_OAUTH, "never prints it", "claude-code.ts:412-418",
             "names only", "plan usage", "no API spend"):
    assert want in n23["method"] + n23["bar"], want
assert "not API money" in n23["cost_basis"] and "About 0.5 h" in n23["cost_basis"]
assert [x for x in ids if I[x]["cost_usd"] == 0 and "Claude plan" in I[x]["cost_basis"]] == ["R5c-23"]
assert I["R6-W17"]["run"] == "R6" and I["R6-W17"]["cut_rank"] == 7
assert Q["Q4"]["answer"] == PLAN_Q4_ANSWER and PQ["Q4"]["answer"] == OWN_Q4_ANSWER and TOKEN_OAUTH in OWN_Q4_ANSWER
assert "not API money" in OWN_Q4_ANSWER and "claude setup-token" in OWN_Q4_ANSWER
assert row("Pay through your Claude subscription")["items"] == ["R5c-23", "R6-W17"]
assert row("Pay through your Claude subscription")["platforms"] == "Linux and Windows"
# G5
assert I["R0-06"]["method"].startswith("Step 0 (the gate)") and TOKEN_B in GATE and TOKEN_OAUTH in GATE
assert "-n" in GATE and "never printed" in GATE and "said go" in GATE
assert RUNS["R0"]["stops"][0].startswith("A token is missing or the owner has not said go")
assert "Gate (R0-06 step 0)" in RUNS["R0"]["setup"] and "the owner has said go" in RUNS["R0"]["plain"]
assert t["calendar"].startswith("Before the tokens (no paid call)") and "paid day 3" in t["calendar"]
assert "8-10 days after the paid runs start" in t["calendar"] and "Allowance rule:" in t["calendar"]
assert "8-10 days after the paid runs start" in Q["Q10"]["question"] and "23 Dec" not in json.dumps(Q["Q10"])
assert "8–10 days after the paid runs start" in PQ["Q10"]["question"] and "23 Dec" not in json.dumps(PQ["Q10"])
assert "%.2f hours" % HOURS_NEW in PQ["Q10"]["question"] and "%.2f hours" % HOURS_RUNS_NEW in PQ["Q10"]["question"]
assert "'If money or time runs short'" in PQ["Q10"]["default"]
# G6
assert "spending record" in L["R7-05"]["pass"] and "to the centime" in L["R6-W15"]["pass"]
assert "'ops-deploy: Builds, packages and deploys...'" in L["R5c-04"]["how"]
assert "'reviewer: Reads a change...'" in L["R1-14"]["how"] and "'reviewer: Reads a change...'" in L["R1-12"]["how"]
assert "merging still follows 'Who merges accepted work'" in L["R5c-06"]["pass"] + I["R5c-06"]["bar"]
assert "the test token" in L["R6-W02"]["how"] and "test GitHub token" not in L["R6-W02"]["how"]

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
assert "Claude subscription" not in cov["notes"][1]
for q in pq:
    assert set(q) <= {"id", "topic", "question", "list", "why", "default", "answer"}, q["id"]
    assert not q["default"].lower().startswith("if you don't answer"), q["id"]
assert [q["id"] for q in pq if q.get("answer")] == ["Q3", "Q4"]
assert [q["id"] for q in p["questions"] if q.get("answer")] == ["Q3", "Q4"]
assert PQ["Q11"]["list"] == ["If yes: I record whether the reviewer sends the work back; it is not judged pass or "
                             "fail, and the app is not changed in step 4.", IF_NO]
assert "step 7 under 'If money or time runs short'" in PQ["Q4"]["why"]
assert "USD 0.10, counted in the plan's total as if you say yes" in PQ["Q4"]["why"]
assert "USD 1.20" in PQ["Q3"]["why"]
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
assert "and the targeted checks" in PF["R0-15"]["before"]
assert "the two test copies of the app" in pr["calendar"] and "the re-checks and" not in pr["calendar"]
assert "the calibration inside the app" in PF["R0-15"]["before"] and "the calibration inside the app" in pr["calendar"]
assert "Windows Credential Manager" in pr["plain"]["R6"]
r47 = row("The other specialists: designer, writer, data analyst, evaluator, migration specialist, deployment specialist")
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
             "spending log", "fr-4b", "fr-4c", "(in part)", "forerunner-sandbox token", "test GitHub token"]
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
# the page generator: the fallback block is the new one; no fr-4b
assert "fallback_fr4b" not in page_src and "fallback_if_asked" in page_src and '" (in part)" if' not in page_src
assert "fb_names" not in page_src and page_src.count("fb_run_line") == 2 and page_src.count("fb_nc_line") == 2
assert 'class="gate"' in page_src and "Your answer:" in page_src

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
          dump(pf, os.path.join(OUT_OWNER, "plain-fixes.json"))]
with open(OUT_PAGE, "w") as f:
    f.write(page_src)
paths.append(OUT_PAGE)
print(json.dumps({"applied": len(applied), "totals": got, "needed": needed_usd, "yes": yes_usd,
                  "hours": [t["hours_runs"], t["hours_fixes"], t["hours"]],
                  "runs_changed": changed_runs, "coverage_counts": cov["counts"], "written": paths}, indent=1))
if os.environ.get("FIX12_LOG"):
    for a in applied:
        print(a["where"], "|", a["what"][:220])
