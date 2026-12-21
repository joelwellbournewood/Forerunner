#!/usr/bin/env python3
"""Check 13 fix round: apply the lead's decisions H1-H7 on the step 4 plan.

Reads the pre-round copies in check13/backup/ (plan.v4.json, gen_page.py, owner/*.json; md5-checked; gen_v4_md.py
and the revise-summary files are only md5-checked), asserts every old text before replacing it, applies H1-H7,
recomputes the runs and totals with the make_v4 formulas, regenerates every text that quotes the totals, counts or
hours, recomputes the owner coverage statuses, counts and by_area, records verification.v4_fix13, runs fix12's
self-checks (adapted) plus this round's, and only then writes the live files: plan.v4.json, gen_page.py,
owner/coverage.json, owner/items-0.json, owner/items-1.json, owner/items-2.json, owner/plain-questions.json,
owner/plain-runs.json, owner/plain-cut-order.json (owner/plain-fixes.json is checked and written unchanged).
Re-runnable: every run starts from the backup copies.

H1: R2-05's reason for not using 'Work together' on fr-4c.
H2: the step total counts money only (cost_ledger rows of kind 'subscription' are an estimate, listed apart).
H3: R5c gains 1.5 h for R6-22 (5.5 -> 7.0); R6 keeps 6 h; a paid day 4 in the calendar.
H4: R5c-11 and R5c-17 name 'Book swap shelf' on fr-4 and the local-folder project 'shelf-c' on fr-4c
    (totals.fallback_if_asked.setup); the R3b/R4/R5c scan.
H5: R2-07 runs whatever the owner answers (no model call); R2-06 runs on fr-4c only with his yes, last there.
H6: questions 3 and 4 answered yes: R6-22 and R6-W17 are no longer conditional; R6-22 gets cut rank 7.
H7: owner-word nits (Q10, R5c-23, the pull-request row, R7-03, route A's click list).

Run: python3 -I check13/fix13.py
Then: python3 -I gen_v4_md.py; python3 -I gen_page.py <plan-dir> <page.html>; python3 -I check13/page_selfcheck.py <page.html>
"""
import hashlib
import json
import os
import re
from decimal import Decimal, ROUND_HALF_UP

P = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
B = os.path.join(P, "check13", "backup")
BO = os.path.join(B, "owner")
OUT_PLAN = os.path.join(P, "plan.v4.json")
OUT_PAGE = os.path.join(P, "gen_page.py")
OUT_OWNER = os.path.join(P, "owner")

BACKUP_MD5 = {
    "plan.v4.json": "e64592dcfeb89271b04f4646c0e4834b", "gen_page.py": "199c1c1fb753ede829e77cad6f39f1d6",
    "gen_v4_md.py": "8ddbf3ddbd0aba3e4d008e9fde718a7b",
    "owner/coverage.json": "99e00e839422a07cfaca1876cc869a96", "owner/items-0.json": "be687aa7ba591fd06b37f0313e4edd53",
    "owner/items-1.json": "9c100a8e21be5e9c885115553e6e3b88", "owner/items-2.json": "7b9df53b0e999ad39614233fc0a62e47",
    "owner/plain-cut-order.json": "58050c5ac14a93ca8db0f6f3c42c505b",
    "owner/plain-fixes.json": "412679b5505c74f0d7f24de3e44bfc3c",
    "owner/plain-questions.json": "b5434d288d472366f20c69396ce0a7b1",
    "owner/plain-runs.json": "723dfcd424bb5d7a1a7f608455a6296d",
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
    """How R2-05's lists name one entry of totals.fallback_if_asked."""
    if e["part"] == "all":
        return e["item"]
    if e["part"].startswith(("step", "row")):
        return f"{e['item']} {e['part']}"
    return f"{e['item']}'s {e['part']}"


# ---------- the state this round starts from ----------
EXPECT_BEFORE = {"planned": 40.87, "conditional": 2.85, "optional": 3.35, "optional_conditional": 0.0, "retry": 5.0,
                 "ppr": 63.72, "margin": 9.28, "outer": 31.08}
assert (t["planned_usd"], t["conditional_usd"], t["optional_usd"], t["optional_conditional_usd"],
        t["retry_allowance_usd"], t["planned_plus_reserve_usd"], t["margin_usd"],
        t["margin_to_outer_bound_usd"]) == tuple(EXPECT_BEFORE.values())
assert (t["hours_runs"], t["hours_fixes"], t["hours"]) == (43.25, 14.5, 57.75)
assert list(p["verification"].keys())[-1] == "v4_fix12"
assert len(I) == 134 and len(L) == 134
ORDER = [r_["id"] for r_ in sorted(p["runs"], key=lambda r_: r_["order"])]
assert ORDER == ["R0", "R3a", "R1", "R2", "R3b", "R4", "R5a", "R5b", "R5c", "R6", "R7"], ORDER
assert RUNS["R5c"]["hours"] == 5.5 and RUNS["R6"]["hours"] == 6
assert RUNS["R5c"]["item_ids"][-2:] == ["R5c-23", "R6-22"]
assert (I["R6-22"]["conditional"], I["R6-22"]["cut_rank"], I["R6-22"]["cost_usd"]) == ("only if Q3 is yes", None, 1.2)
assert (I["R6-W17"]["conditional"], I["R6-W17"]["cut_rank"], I["R6-W17"]["cost_usd"]) == ("only if Q4 is yes", 7, 0.1)
assert set(t["fallback_if_asked"]) == {"trigger", "profile", "moves_only_with_owner_yes", "runs_there", "not_tried"}
# kept as they are this round; checked unchanged at the end
KEEP = {"R0-06.method": I["R0-06"]["method"], "Q3.answer": Q["Q3"]["answer"], "Q4.answer": Q["Q4"]["answer"],
        "owner Q3.answer": PQ["Q3"]["answer"], "owner Q4.answer": PQ["Q4"]["answer"], "owner Q2.default": PQ["Q2"]["default"],
        "R5c-23.bar": I["R5c-23"]["bar"], "R6-22.bar": I["R6-22"]["bar"], "plain-fixes": json.dumps(pf, ensure_ascii=False)}
TOKEN_B = "FORERUNNER_TEST_GITHUB_TOKEN_B"
TOKEN_OAUTH = "FORERUNNER_TEST_CLAUDE_OAUTH_TOKEN"
FR4C = "/home/frp/fr-4c"
CUT = "planned, cut first if money runs short"
WT_ROW = "Work together with another person, each with their own GitHub account"
R207_TITLE = L["R2-07"]["title"]
assert R207_TITLE == "After the stops, every screen shows the same money figures"

# =====================================================================================================================
# H1: R2-05's reason for not using 'Work together' on fr-4c
# =====================================================================================================================
H1_OLD = ("'Work together' is not used on fr-4c: it joins 'Book swap shelf' itself, with the same id and name "
          "(packages/runtime/src/daemon/create-project.ts:71-75, :89-90), from a second install with the same GitHub "
          "account; no check covers that set-up, so a fault there could not be told apart from a real one.")
H1_NEW = ("'Work together' is not used on fr-4c: every later check there would then depend on joining another install's "
          "project with the same GitHub account, which R6-W15 checks on its own, on Windows; a fault in joining would "
          "then show up as failures in checks that are about something else (it would join 'Book swap shelf' itself, "
          "with the same id and name: packages/runtime/src/daemon/create-project.ts:71-75, :89-90).")
rep(I["R2-05"], "method", H1_OLD, H1_NEW, "items[R2-05]")

# =====================================================================================================================
# H2: the step total counts money only
# =====================================================================================================================
H2_CODE = [
    "packages/billing/src/ledger.ts:5-7: a subscription run's entries carry the estimated API-equivalent in usd_micro "
    "with kind 'subscription'; :61: 'True for subscription entries: usd_micro is an API-equivalent estimate.'",
    "packages/state/src/migrations/0001-initial.ts:23: cost_ledger's kind column is one of 'api', 'subscription', "
    "'plan_credits' (CONSTRAINT cost_ledger_kind_enum).",
    "packages/runtime/src/enforcement/ports.ts:138: 'Ledger kind of the row; default \"api\". A subscription run's rows "
    "are \"subscription\" (an estimate).'",
]
LEDGER_TSV = "After every paid step a line in /tmp/frbench/step4/ledger/ledger.tsv."
MONEY_ONLY = (
    " The step total counts money only: in cost_ledger, rows of kind 'subscription' hold an estimated API-equivalent, "
    "not money (packages/billing/src/ledger.ts:5-7, :61; the kind column, packages/state/src/migrations/0001-initial.ts:23; "
    "packages/runtime/src/enforcement/ports.ts:138). So the step total and every backstop below sum only the rows whose "
    "kind is not 'subscription' (kinds 'api' and 'plan_credits'), plus the bench homes' ledgers and the spend.json rows; "
    "subscription rows are listed apart in ledger.tsv and in R7-05's records as 'Claude plan usage (estimate, not "
    "money)'. R5c-23's USD 0, R6-W17's USD 0.10 and the Windows run's USD 10 stop are checked against the money rows "
    "only.")
rep(t, "ledger_rule", LEDGER_TSV, LEDGER_TSV + MONEY_ONLY, "totals")
rep(t, "ledger_rule", "(5) before each Start, add the item's 1.5x to the step total across all ledgers",
    "(5) before each Start, add the item's 1.5x to the step total (money rows only) across all ledgers", "totals")
setv(I["R7-05"], "bar",
     "Every money figure in the records equals the ledgers; gates.md has the 1.7.0 row with the measured rates; each "
     "U-entry step has passed, failed or not tried with a reason.",
     "Every money figure in the records equals the ledgers' money rows (kinds other than 'subscription'), with Claude plan "
     "usage (estimate, not money) reported apart; gates.md has the 1.7.0 row with the measured rates; each U-entry step "
     "has passed, failed or not tried with a reason.", "items[R7-05]")
rep(I["R7-05"], "method", "add docs/status/COST.md lines from ledger.tsv;",
    "add docs/status/COST.md lines from ledger.tsv (the money rows; the subscription rows on a line of their own as "
    "'Claude plan usage (estimate, not money)', totals.ledger_rule);", "items[R7-05]")
setv(L["R7-05"], "pass",
     "Every money figure in the records equals the spending record; the results table has the 1.7.0 row with the "
     "measured rates; each app check step reads passed, failed or not tried, with a reason.",
     "Money figures equal the spending record (Claude plan usage shown apart); the results table has the 1.7.0 row with "
     "the measured rates; each app check step reads passed, failed or not tried, with a reason.",
     "owner line R7-05", 35, owner=True)

# =====================================================================================================================
# H3: R5c gains 1.5 h (R6-22); R6 keeps 6 h; a paid day 4
# =====================================================================================================================
setv(RUNS["R5c"], "hours", 5.5, 7.0, "runs[R5c]")
HOURS_RUNS_NEW, HOURS_NEW = 44.75, 59.25
rep(I["R6-22"], "cost_basis", "2 people x 2-4 tasks at 0.06-0.29 + a plan 0.095",
    "2 people x 2-4 tasks at 0.06-0.29 + a plan 0.095. About 1.5 h (two installs, 2-4 tasks per person, Start and "
    "Merge, the private-line search), counted in run R5c's hours since check 13.", "items[R6-22]")
rep(t, "calendar", "paid day 3: R4, R5a, R5b and R5c.",
    "paid day 3: R4, R5a, R5b and R5c's first items (about 4.5 h of its 7 h); paid day 4: the rest of R5c (about 2.5 h; "
    "R5c-23 and R6-22 among them).", "totals")
rep(pr, "calendar", "day 3, the sandbox lab, the two test copies of the app and the targeted checks.",
    "day 3, the sandbox lab, the two test copies of the app and the first targeted checks; day 4, the rest of the "
    "targeted checks, among them paying through your Claude subscription and two people working together.",
    "owner runs", owner=True)
setv(Q["Q10"], "question",
     "Step 4 needs about 57.75 hours of session time (about 43.25 h of runs and 14.5 h of fixes before the runs that "
     "need them), plus about 4-6 hours per fix found during step 4 (and the weekly allowance may pause work until its "
     "Sunday reset). Is it fine that the hand-over comes about 8-10 days after the paid runs start (once both tokens are "
     "in place and you have said go), or later if more fixes are needed?",
     "Step 4 needs about %.2f hours of session time (about %.2f h of runs and 14.5 h of fixes before the runs that need "
     "them), plus about 4-6 hours per fix found during step 4 (and the weekly allowance may pause work until its Sunday "
     "reset). Is it fine that the hand-over comes about 8-10 days after the paid runs start (once both tokens are in "
     "place and you have said go), or after the Windows run if that comes later, or later if more fixes are needed?"
     % (HOURS_NEW, HOURS_RUNS_NEW), "questions[Q10]")
setv(PQ["Q10"], "question",
     "Step 4 needs about 57.75 hours of session time: about 43.25 hours of runs and 14.5 hours of fixes first, plus "
     "about 4–6 hours for each fault found during step 4. The weekly allowance may pause work until it resets on Sunday. "
     "Is it fine that the hand-over comes about 8–10 days after the paid runs start, or later if more fixes are needed?",
     "Step 4 needs about %.2f hours of session time: about %.2f hours of runs and 14.5 hours of fixes first, plus about "
     "4–6 hours for each fault found during step 4. The weekly allowance may pause work until it resets on Sunday. Is "
     "it fine that the hand-over comes about 8–10 days after the paid runs start, or after the Windows run if that comes "
     "later, or later if more fixes are needed?" % (HOURS_NEW, HOURS_RUNS_NEW), "owner Q10", owner=True)

# =====================================================================================================================
# H4: R5c-11 and R5c-17 on 'Book swap shelf' (fr-4) or the local-folder project 'shelf-c' (fr-4c)
# =====================================================================================================================
H4_CODE = [
    "packages/commands/src/commands/task.ts:572-581: cancelling a task names the open tasks that wait on it "
    "(waitingOn); :2738-2745: task.dependencies, 'Change what a task waits for ... an empty list lets it run on its "
    "own'. R5c-11's steps are task and chat commands; none needs a GitHub repository.",
    "packages/runtime/src/session/person-questions.ts:51-63 (PERSON_SPECIALIST at :80): a planned person task files its "
    "questions, nothing runs, the answers go to the project's decision doc and the task is done; "
    "apps/ui/src/lib/task-actions.ts:71: Reopen 'Brings it back as ready.'. R5c-17 needs no GitHub repository.",
    "packages/runtime/src/sources/marker.ts:14: INSTALL_MARKER_FILE = '.forerunner/project.json'.",
    "packages/runtime/src/sources/repository-use.ts:1064-1071: with no repo link the marker read returns {} (no "
    "'Work together' or 'Take it over' offer); :250-263: a folder's identity takes an origin only from its git origin "
    "URL, so a local repository with no remote has none.",
]
SETUP_STEPS = (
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
FB_SETUP = ("Only with the owner's yes at the stop-and-ask, first thing on " + FR4C + ", for R5c-11 and R5c-17 (neither "
            "needs GitHub): " + SETUP_STEPS)
SHELF_C = ("R5c-11", "R5c-17")
R511_NEW_PARA = (
    "\n\nOn fr-4 it runs in 'Book swap shelf'. It needs no GitHub (cancelling a task and lifting a wait are task "
    "commands: packages/commands/src/commands/task.ts:572-581, :2738-2745), so on fr-4c it runs as written in the "
    "local-folder project 'shelf-c', a copy of Book swap shelf's code with no GitHub link, made first there "
    "(totals.fallback_if_asked.setup).")
R517_NEW_PARA = (
    "\n\nOn fr-4 it runs in 'Book swap shelf'. It needs no GitHub (a planned person task files its questions and nothing "
    "runs; the answers go to the project's decision doc: packages/runtime/src/session/person-questions.ts:51-63), so on "
    "fr-4c it runs as written in the local-folder project 'shelf-c', a copy of Book swap shelf's code with no GitHub "
    "link, made first there (totals.fallback_if_asked.setup); its brief has the one open question.")
PROFILE_PARA = ("On the installed Linux app (profile /home/frp/fr-4, or /home/frp/fr-4c only with the owner's yes at the "
                "stop-and-ask, totals.fallback_if_asked).")
rep(I["R5c-11"], "method", PROFILE_PARA, PROFILE_PARA + R511_NEW_PARA, "items[R5c-11]")
rep(I["R5c-11"], "method", "On project A, cancel a task another depends on", "On that project, cancel a task another "
    "depends on", "items[R5c-11]")
rep(I["R5c-17"], "method", PROFILE_PARA + " 'Reopen' is apps/ui/src/lib/task-actions.ts:71.",
    PROFILE_PARA + " 'Reopen' is apps/ui/src/lib/task-actions.ts:71." + R517_NEW_PARA, "items[R5c-17]")
rep(I["R5c-17"], "method", "If project A's plan has a question task", "If that project's plan has a question task",
    "items[R5c-17]")
# the scan of every R3b, R4 and R5c item: three texts did not hold on fr-4c (or anywhere)
rep(I["R4-04"], "method", "so project A's 'Take it over' would be refused",
    "so a second project's 'Take it over' would be refused", "items[R4-04]")
rep(I["R3b-03"], "evidence", "the PR diff of index.html", "the task's diff of index.html", "items[R3b-03]")
rep(I["R5c-15"], "method", "Also S4-31's fetch.",
    "Also S4-31's fetch. On fr-4c too, steps 8-11 run as written: 'Invoices' is a folder project and Find skills reads "
    "anthropics/skills, not the test repository; the source's 'Project A' steps are not walked here.", "items[R5c-15]")
rep(RUNS["R5c"], "setup", "and run on fr-4 only).",
    "and run on fr-4 only; on fr-4c, R5c-11 and R5c-17 run in the local-folder project 'shelf-c', made first there, "
    "totals.fallback_if_asked.setup).", "runs[R5c]")

# =====================================================================================================================
# H5: R2-07 runs whatever the owner answers; R2-06 runs on fr-4c only with his yes, last there
# =====================================================================================================================
H5_CODE = [
    "packages/runtime/src/enforcement/hooks.ts:136-148: beforeModelCall, 'Before every model call: kill state, wall "
    "clock, steps, run/session/task/project/month caps' (the month cap is checked only before a model call).",
    "packages/runtime/src/daemon/server.ts:4302-4316: GET /costs calls costView; packages/runtime/src/daemon/"
    "views.ts:1700-1712: costView reads the ledger (store.costLedger.sum), no model call, no cap check.",
    "packages/runtime/src/daemon/server.ts:608-678: the daemon's middleware (CORS, bearer, the GET estimate wrapper, "
    "project guards) has no cap gate.",
    "apps/ui/src/pages/project/CostsTab.tsx:135 calls client.costs; apps/ui/src/api/client.ts:1334-1340: costs is a GET "
    "of routePath('costs').",
]
OLD_FB = t["fallback_if_asked"]
OLD_THERE = "; ".join(fb_render(e) for e in OLD_FB["runs_there"])
FB = {
    "trigger": OLD_FB["trigger"],
    "profile": OLD_FB["profile"],
    "moves_only_with_owner_yes": OLD_FB["moves_only_with_owner_yes"],
    "setup": FB_SETUP,
    "runs_there": [{"item": "R2-06", "part": "Variant B",
                    "plain": "lowering the monthly cap while a task runs, last on the fresh profile"}]
                  + OLD_FB["runs_there"],
    "runs_anyway": [{"item": "R2-07", "part": "all",
                     "plain": "the check that every screen shows the same money figures"}],
    "not_tried": OLD_FB["not_tried"],
}
t["fallback_if_asked"] = FB
log("totals.fallback_if_asked", "added 'setup' (the local-folder project 'shelf-c' for R5c-11 and R5c-17), "
    "'runs_there' R2-06's Variant B (first), 'runs_anyway' R2-07")
FB_LIST = "; ".join(fb_render(e) for e in FB["not_tried"])
FB_THERE = "; ".join(fb_render(e) for e in FB["runs_there"])
R205_ASK_OLD = ("Only with his yes do the later runs (R3b, R4, R5c) go on, on a fresh profile /home/frp/fr-4c "
                "(totals.fallback_if_asked).")
R205_ASK_NEW = ("Only with his yes do the later runs (R3b, R4, R5c) go on, on a fresh profile /home/frp/fr-4c "
                "(totals.fallback_if_asked), and R2-06's Variant B then runs there last, after R5c (it cannot start on "
                "fr-4 while the cap there stays lowered; R2-06 says how); without his yes R2-06 is recorded as not tried. "
                "Whatever he answers, R2-07 still runs on fr-4: it makes no model call, and a reached cap stops only "
                "model calls (R2-07 gives the code; totals.fallback_if_asked.runs_anyway).")
rep(I["R2-05"], "method", R205_ASK_OLD, R205_ASK_NEW, "items[R2-05]")
rep(I["R2-05"], "method", "Still run there: " + OLD_THERE + "; every other item",
    "Still run there: " + FB_THERE + "; every other item", "items[R2-05]")
rep(I["R2-05"], "method",
    "(R3b's projects are local folders and app-made projects; R5c-23 keeps its own profile /home/frp/fr-4s).",
    "(R3b's projects are local folders and app-made projects; R5c-11 and R5c-17 run in the local-folder project "
    "'shelf-c'; R5c-23 keeps its own profile /home/frp/fr-4s).", "items[R2-05]")
rep(I["R2-05"], "method", "R6-20's Linux record and R7-03's clean-up are not affected.",
    "R6-20's Linux record and R7-03's clean-up are not affected. 'shelf-c' is made first there "
    "(totals.fallback_if_asked.setup): " + SETUP_STEPS, "items[R2-05]")
R206_P1 = ("As R2-05: after R0-16, on fr-4b if R2-05 moved there. Variant B only (cap lowered while work runs), after "
           "R2-05, then the cap raised back to CHF 40. Start the long task with the 'Session budget (CHF)' field "
           "emptied, as R2-05 does, so the month binds and not the session's own budget.")
R206_WHERE = (
    "\n\nWhere it runs: on route (i) on the fresh profile of R2-05's route (i), in 'swap-money', as written. On route "
    "(ii), if R2-05's raise back to CHF 40 cannot be confirmed, fr-4's cap stays lowered and Variant B cannot start "
    "there (no model call starts at the month cap). It then runs only with the owner's yes at the stop-and-ask, last on "
    "/home/frp/fr-4c (after R5c, because it changes the cap: 'Do this last on a profile'), in the local-folder project "
    "'shelf-c' (totals.fallback_if_asked.setup), with fr-4c's cap raised back at its end (if that raise fails too, it "
    "is a finding; nothing runs on fr-4c after it). Without his yes it is recorded as not tried.")
rep(I["R2-06"], "method", R206_P1, R206_P1 + R206_WHERE, "items[R2-06]")
R207_OLD = ("After R2-06: ledger.py (mode=ro), GET /costs, the Costs tab, the Start dialog 'Left this month', each "
            "paused task's card, row, drawer and session log (Details off), and the notifications.")
R207_ADD = (
    "\n\nR2-07 makes no model call, so it runs on /home/frp/fr-4 whatever the owner answers at the stop-and-ask: a "
    "reached cap stops only model calls (the caps are checked in beforeModelCall, 'Before every model call: kill state, "
    "wall clock, steps, run/session/task/project/month caps', packages/runtime/src/enforcement/hooks.ts:136-148); GET "
    "/costs reads the ledger with no cap check (packages/runtime/src/daemon/server.ts:4302-4316; costView, "
    "packages/runtime/src/daemon/views.ts:1700-1712; the daemon's middleware, server.ts:608-678, has no cap gate), and "
    "the Costs tab reads that route (apps/ui/src/pages/project/CostsTab.tsx:135, apps/ui/src/api/client.ts:1334-1340). "
    "Every profile R2-05 and R2-06 ran on is read the same way (the fresh profile of route (i), and /home/frp/fr-4c if "
    "R2-06 ran there) (totals.fallback_if_asked.runs_anyway).")
setv(I["R2-07"], "method", R207_OLD, R207_OLD + R207_ADD, "items[R2-07]")
setl(RUNS["R2"]["stops"], 2,
     "The cap raise cannot be confirmed: record a finding, pause, and ask the owner before anything else runs on fr-4's "
     "later items; no run moves to another profile on its own. Only with his yes do the later runs go on, on a fresh "
     "profile /home/frp/fr-4c (R2-05 and totals.fallback_if_asked list the steps that need 'Book swap shelf' and so "
     "would be recorded as not tried there; no second project is made on forerunner-sandbox).",
     "The cap raise cannot be confirmed: record a finding, pause, and ask the owner before anything else runs on fr-4's "
     "later items; no run moves to another profile on its own. Only with his yes do the later runs go on, on a fresh "
     "profile /home/frp/fr-4c (R2-05 and totals.fallback_if_asked list the steps that need 'Book swap shelf' and so "
     "would be recorded as not tried there; no second project is made on forerunner-sandbox). Whatever he answers, "
     "R2-07 runs on fr-4 (it makes no model call, and a reached cap stops only model calls); R2-06 runs on fr-4c, last "
     "there, only with his yes, else it is not tried.", "runs[R2].stops")
# the page: the stop-and-ask line names the check that runs either way
page_rep("H5: fallback keys",
         'assert FB and set(FB) == {"trigger", "profile", "moves_only_with_owner_yes", "runs_there", "not_tried"}, '
         '"totals.fallback_if_asked"',
         'assert FB and set(FB) == {"trigger", "profile", "moves_only_with_owner_yes", "setup", "runs_there", '
         '"runs_anyway", "not_tried"}, "totals.fallback_if_asked"')
page_rep("H5: fallback entries", 'for e in FB["runs_there"] + FB["not_tried"]:',
         'for e in FB["runs_there"] + FB["runs_anyway"] + FB["not_tried"]:')
page_rep("H5: the check that runs either way", "fb_run_line = fb_nc_line = fb_line\n",
         "# check 13, H5: the checks that run whatever you answer at the stop-and-ask (they make no model call)\n"
         "FB_ANYWAY = [f'\"{fb_title(e[\"item\"])}\"' for e in FB[\"runs_anyway\"]]\n"
         "assert FB_ANYWAY, \"totals.fallback_if_asked.runs_anyway names no check\"\n"
         "fb_line += (f\" The check{'s' if len(FB_ANYWAY) > 1 else ''} {fb_and(FB_ANYWAY)} still \"\n"
         "            f\"run{'' if len(FB_ANYWAY) > 1 else 's'} either way.\")\n"
         "fb_run_line = fb_nc_line = fb_line\n")

# =====================================================================================================================
# H6: questions 3 and 4 answered yes: R6-22 and R6-W17 are planned; R6-22 at cut rank 7
# =====================================================================================================================
n622, nw17 = I["R6-22"], I["R6-W17"]
setv(n622, "conditional", "only if Q3 is yes", "", "items[R6-22]")
setv(nw17, "conditional", "only if Q4 is yes", "", "items[R6-W17]")
log("items[R6-22], items[R6-W17]", "conditional emptied: answered yes on 21 Dec (questions 3 and 4)")
setv(n622, "cut_rank", None, 7, "items[R6-22]")
CUT7_RULE = ("Rank 7 holds the checks that rest on something the owner set up for step 4 besides the Claude API key and "
             "the test token, and whose feature another check already reaches in part: R6-W16b (his PC; R2-05 stops at "
             "the monthly cap on Linux), R6-W17 (his subscription on his PC; R5c-23 pays through it on Linux) and R6-22 "
             "(his second GitHub account; R6-W15 joins a project with one account). R6-22 is not never-cut: no "
             "never-cut category in totals.never_cut covers it.")
rep(n622, "method",
    "Only if Q3 is yes (a second GitHub account). Q3 was answered yes on 21 Dec: the owner adds",
    "Q3 (a second GitHub account) was answered yes on 21 Dec, so this item runs and is in the plan's planned total; if "
    "money runs short it is cut at rank 7 of the cut order, with R6-W16b and R6-W17. The owner adds", "items[R6-22]")
rep(nw17, "method",
    "\n\nOnly if Q4 is yes: the owner signs in to the subscription himself, never in chat; otherwise not tried.\n\n",
    "\n\nQ4 was answered yes on 21 Dec: the owner pastes the subscription token in Settings -> Accounts and keys himself, "
    "never in chat (route A's click list has the step); without it this item is recorded as not tried. If money runs "
    "short it is cut at rank 7 of the cut order.\n\n", "items[R6-W17]")
W17_OLD, W17_NEW = "(G item 6, only if Q4 is yes)", "(G item 6; Q4 answered yes)"
rep(nw17, "feature", W17_OLD, W17_NEW, "items[R6-W17]")
rep(WIN["R6-W17"], "title", W17_OLD, W17_NEW, "windows.items_by_option[R6-W17]")
setv(WIN["R6-W17"], "A", "yes, only with Q4", "yes", "windows.items_by_option[R6-W17]")
setv(WIN["R6-W17"], "C", "yes, only with Q4", "yes", "windows.items_by_option[R6-W17]")
rep(SRC["W-17"], "title", W17_OLD, W17_NEW, "coverage.sources[W-17]")
setv(SRC["W-17"], "note", "Only if Q4 is yes (R6-W17).", "Q4 answered yes (R6-W17, cut at rank 7).",
     "coverage.sources[W-17]")
rep(SRC["S4-05"], "note", "Windows: R6-W17 (only with Q4, cut at rank 7).",
    "Windows: R6-W17 (Q4 answered yes, cut at rank 7).", "coverage.sources[S4-05]")
rep(FEAT["S4-67"], "note", "Q3 answered yes on 21 Dec: R6-22 (X-10), both installs on Linux.",
    "Q3 answered yes on 21 Dec: R6-22 (X-10), both installs on Linux; cut at rank 7 if money runs short.",
    "coverage.features[S4-67]")
# the cut order: R6-22 joins rank 7 (plan and owner)
c7 = t["cut_order"][6]
assert c7["rank"] == 7
setv(c7, "items", "R6-W16b, R6-W17", "R6-W16b, R6-W17, R6-22", "totals.cut_order[rank 7]")
setv(c7, "what",
     "the monthly cap repeated on Windows and the subscription on Windows (the task-budget pause on Windows, R6-W16, is "
     "never cut)",
     "the monthly cap repeated on Windows, the subscription on Windows and two people working together (the checks that "
     "rest on something the owner set up for step 4 besides the Claude API key and the test token, and whose feature "
     "another check already reaches in part: R2-05 for R6-W16b, R5c-23 for R6-W17, R6-W15 for R6-22; the task-budget "
     "pause on Windows, R6-W16, is never cut)", "totals.cut_order[rank 7]")
k7 = [k for k, e in enumerate(cut_plain) if e["rank"] == 7]
assert len(k7) == 1
cp7 = cut_plain[k7[0]]
setv(cp7, "items", ["R6-W16b", "R6-W17"], ["R6-W16b", "R6-W17", "R6-22"], "owner cut order[rank 7]")
setv(cp7, "what",
     "The monthly cap stop repeated on Windows, and your Claude subscription on Windows (the task budget pause on Windows "
     "is never cut)",
     "The monthly cap stop repeated on Windows, your Claude subscription on Windows, and two people working together "
     "with their own GitHub accounts (the task budget pause on Windows is never cut)", "owner cut order[rank 7]",
     owner=True)
# questions 3 and 4 (plan and owner): counted in the planned total, in the cut list
rep(Q["Q3"], "why", "(about USD 1.2, counted in the plan's total).",
    "(about USD 1.2, counted in the plan's total; it is in the cut list, cut order rank 7, with R6-W16b and R6-W17, and "
    "can be cut if money or time runs short).", "questions[Q3]")
rep(Q["Q4"], "why",
    "With a yes, R6-W17 runs it (about USD 0.10, counted in the plan's total as if you say yes). Even with a yes, R6-W17 "
    "is in the cut list (cut order rank 7, with R6-W16b)",
    "With the yes, R6-W17 runs it (about USD 0.10, counted in the plan's total). Even with the yes, R6-W17 is in the cut "
    "list (cut order rank 7, with R6-W16b and R6-22)", "questions[Q4]")
rep(PQ["Q3"], "why", "With a yes it costs about USD 1.20, counted in the plan's total as if you say yes.",
    "It costs about USD 1.20, counted in the plan's total, and it is in the cut list (step 7 under 'If money or time "
    "runs short').", "owner Q3", owner=True)
rep(PQ["Q4"], "why", "counted in the plan's total as if you say yes;", "counted in the plan's total;", "owner Q4",
    owner=True)
# the Windows run: R6-W17 is no longer a check that needs your yes
rep(RUNS["R6"], "plain",
    "a real small project and the two money stops. Each only with your yes: long paths and file names Windows cannot "
    "hold (the set-up files question), your Claude subscription, and voice.",
    "a real small project, the two money stops and your Claude subscription (you said yes). Each only with your yes: "
    "long paths and file names Windows cannot hold (the set-up files question), and voice.", "runs[R6]")
setl(RUNS["R6"]["stops"], 1, RUNS["R6"]["stops"][1],
     RUNS["R6"]["stops"][1].replace("A check that needs your yes (R6-W05, R6-W14, R6-W17, R6-W21) is never dropped "
                                    "silently",
                                    "A check that needs your yes (R6-W05, R6-W14, R6-W21) or that you said yes to "
                                    "(R6-W17) is never dropped silently"), "runs[R6].stops")
assert "(R6-W05, R6-W14, R6-W21) or that you said yes to (R6-W17)" in RUNS["R6"]["stops"][1]
rep(pr["plain"], "R6",
    "a real small project and the two money stops. Only with your yes: long paths and file names Windows cannot hold "
    "(the set-up files question), your Claude subscription, and voice.",
    "a real small project, the two money stops and your Claude subscription (you said yes). Only with your yes: long "
    "paths and file names Windows cannot hold (the set-up files question), and voice.", "owner runs.plain", owner=True)
# owner lines and the coverage row
setv(L["R6-22"], "how",
     "Only with your second GitHub account: on Linux, 'Book swap shelf' is one person; a second copy of the app joins "
     "via 'Work together'; both add tasks, Start, merge; one writes a private chat line.",
     "On Linux, with your second GitHub account: 'Book swap shelf' is one person; a second copy of the app joins via "
     "'Work together'; both add tasks, Start, merge; one writes a private chat line.", "owner line R6-22", 35, owner=True)
setv(L["R6-W17"], "how",
     "Only if you sign in yourself (question 4): on Windows, switch Settings to the Claude subscription and run one "
     "small coder task; if Git was found missing earlier, once more with Git hidden.",
     "On Windows, after you paste your subscription token yourself, switch Settings to the Claude subscription and run "
     "one small coder task; if Git was found missing earlier, once more with Git hidden.", "owner line R6-W17", 35,
     owner=True)
rwt = row(WT_ROW)
setv(rwt, "how",
     "Only with your second GitHub account: two installs on Linux work on the test repository; each must merge under "
     "its own name, and nothing private may leak.",
     "With your second GitHub account: two installs on Linux work on the test repository; each must merge under its own "
     "name, and nothing private may leak.", "owner coverage[work together, two people]", 30, owner=True)
setv(rwt, "question", "Q3", None, "owner coverage[work together, two people]")
del rwt["question"]
rep(cov["notes"], 1, "working together with another person ('Two people working together'); ", "",
    "owner coverage.notes", owner=True)

# =====================================================================================================================
# H7: nits
# =====================================================================================================================
setv(L["R5c-23"], "how",
     "On Linux, a fresh test profile whose only Claude sign-in is your subscription token: one chat answer and one small "
     "task; then read Costs, and try once with a wrong token.",
     "On Linux, a fresh test profile whose only Claude sign-in is your subscription token: one chat answer and one small "
     "task; then read Costs and, if it costs nothing, try once with a wrong token.", "owner line R5c-23", 35, owner=True)
rep(L["R5c-23"], "pass", "a wrong token gets a plain sentence", "a wrong token (if tried) gets a plain sentence",
    "owner line R5c-23", 35, owner=True)
setv(row("Each task opens a pull request"), "how",
     "Check that every task on Linux and on your PC opens its own pull request on the test repository, with its work and "
     "nothing else.",
     "Check that every task of 'Book swap shelf' on Linux and of the test project on your PC opens its own pull request, "
     "with its work and nothing else.", "owner coverage[pull requests]", 30, owner=True)
setv(L["R7-03"], "how",
     "Linux: quit from the tray, stop leftovers, delete test profiles and keys, scan for secrets, undo set-up files not "
     "yet undone. Your PC, as approved: remove test keys and settings, reinstall your own build.",
     "Quit everything, delete test profiles and keys, undo set-up files, scan for secrets, reinstall your build as "
     "approved, and ask you to delete the two new environment settings and, if you want, revoke both tokens.",
     "owner line R7-03", 35, owner=True)
clicks = p["windows"]["options"][0]["owner_clicks"]
assert p["windows"]["options"][0]["id"] == "A" and len(clicks) == 11
CLICK_10 = clicks[9]
assert CLICK_10.startswith("10. In Forerunner's setup assistant type the Claude API key and the test token yourself")
NEW_CLICK = ("11. For the subscription check: in Forerunner's Settings -> Accounts and keys paste your Claude subscription "
             "token yourself (the one 'claude setup-token' made; never in chat).")
OLD_11 = clicks[10]
assert OLD_11.startswith("11. When asked, look at what the page cannot show")
clicks[10:11] = [NEW_CLICK, "12." + OLD_11[3:]]
written.append(("windows.options[A].owner_clicks[10]", NEW_CLICK, None))
log("windows.options[A].owner_clicks", f"inserted at 10: {NEW_CLICK!r}; the old 11 is now 12")

# =====================================================================================================================
# recompute runs and totals (make_v4 formulas) and the texts that quote them
# =====================================================================================================================
EXPECT = {"planned": 42.17, "conditional": 1.55, "optional": 3.35, "optional_conditional": 0.0, "retry": 5.0,
          "ppr": 63.72, "margin": 9.28, "outer": 31.08}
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
assert changed_runs == {}, changed_runs  # H6 moves money between groups, not between runs
assert (RUNS["R5c"]["usd"], RUNS["R5c"]["stop_at_usd"], RUNS["R6"]["usd"], RUNS["R6"]["stop_at_usd"]) == (6.15, 9.23, 6.91, 10.0)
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
log("totals.planned_usd, totals.conditional_usd", "40.87 -> 42.17, 2.85 -> 1.55 (R6-22 1.20 and R6-W17 0.10 move from "
    "conditional to planned); optional, retries, planned_plus_reserve 63.72, margin 9.28 and outer 31.08 unchanged")
hours_runs = round(sum(float(r_["hours"]) for r_ in p["runs"]), 2)
assert hours_runs == HOURS_RUNS_NEW and round(hours_runs + t["hours_fixes"], 2) == HOURS_NEW, hours_runs
setv(t, "hours_runs", 43.25, hours_runs, "totals")
setv(t, "hours", 57.75, HOURS_NEW, "totals")
setv(t, "hours_note",
     "About 43.25 hours of runs plus 14.5 hours of fixes before step 4 (R0-10 2, R0-15 4, R0-16 6, R0-17 2.5) = about "
     "57.75 hours, plus about 4-6 hours per fix found during step 4 and its real-model re-check.",
     "About %.2f hours of runs plus 14.5 hours of fixes before step 4 (R0-10 2, R0-15 4, R0-16 6, R0-17 2.5) = about "
     "%.2f hours, plus about 4-6 hours per fix found during step 4 and its real-model re-check. R5c holds 7 h since check "
     "13: R6-22 (two installs, 2-4 tasks per person, Start and Merge, the private-line search) adds about 1.5 h there. "
     "R6 keeps 6 h: R6-22 never had its own share of R6's hours (R6 was 5.5 h with R6-22 in it, and rose to 6 h when "
     "R6-W16b and R6-W19 were added), so its move to R5c frees no Windows time; the 6 h are the Windows checks' own."
     % (hours_runs, HOURS_NEW), "totals")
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
assert sorted(regen) == ["optional_note", "totals_note"], regen  # R6-22 and R6-W17 left the yes list; hours changed
rep(p["overview"], "money", "Planned about USD 40.87, plus USD 2.85 for checks",
    "Planned about USD %.2f, plus USD %.2f for checks" % (planned, conditional_usd), "overview")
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
        feat_changes.append(f["feature_id"])
        log(f"coverage.features[{f['feature_id']}] derived fields", f"{old_} -> {new_}")
        f["firm_or_draft"], f["lowest_cut_rank"], f["all_cuttable"], f["category"], f["promise"] = new_
assert feat_changes == ["S4-67"], feat_changes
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
assert status_changes == [(WT_ROW, "only with your yes", CUT)], status_changes
log(f"owner coverage.rows[{WT_ROW}].status", f"'only with your yes' -> {CUT!r} (R6-22 needs no yes; it is cut at rank 7, "
    "status rule (c))")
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
p["verification"]["v4_fix13"] = {
    "decisions": {
        "H1": "R2-05's reason for not using 'Work together' on fr-4c is the lead's: every later check there would depend "
              "on joining another install's project with the same GitHub account, which R6-W15 checks on its own, on "
              "Windows; a fault in joining would show up as failures in checks about something else. The code "
              "references (create-project.ts:71-75, :89-90) are kept.",
        "H2": "totals.ledger_rule: the step total and every backstop sum only cost_ledger rows whose kind is not "
              "'subscription' (api, plan_credits), plus the bench homes' ledgers and spend.json; subscription rows are "
              "listed apart in ledger.tsv and in R7-05's records as 'Claude plan usage (estimate, not money)'; R5c-23's "
              "USD 0, R6-W17's USD 0.10 and the Windows run's USD 10 stop are checked against the money rows; backstop "
              "(5) adds 'money rows only'. R7-05's bar, method and owner pass line say the same.",
        "H3": "R5c 5.5 -> 7.0 h (R6-22, about 1.5 h, also in its cost_basis); R6 keeps 6 h (reason in hours_note); "
              "hours_runs 43.25 -> 44.75, hours 57.75 -> 59.25; Q10 (plan and owner question 7), the totals note and "
              "the hours note follow; the plan and owner calendars get a paid day 4 for the rest of R5c (about 2.5 h, "
              "R5c-23 and R6-22 among them). 'About 8-10 days after the paid runs start' is kept: day 4 holds about "
              "2.5 h, so the hand-over moves by less than a day.",
        "H4": "R5c-11 and R5c-17 run in 'Book swap shelf' on fr-4; neither needs GitHub, so on fr-4c they run as written "
              "in the local-folder project 'shelf-c' (a copy of Book swap shelf's code with no GitHub link, made first "
              "there: totals.fallback_if_asked.setup, the same steps in R2-05; one plan, about USD 0.10, from the "
              "reserve). The scan of every R3b, R4 and R5c item found three more texts that did not hold: R4-04 "
              "('project A's' -> 'a second project's'), R3b-03's evidence ('the PR diff' -> 'the task's diff', a "
              "local repository has no pull request) and R5c-15 (steps 8-11 run on fr-4c as written; the source's "
              "'Project A' steps are not walked). Every other item uses a local folder, an app-made project, its own "
              "profile, or is in the not-tried list, so R2-05's 'every other item ... runs there as written' holds.",
        "H5": "R2-07 makes no model call and runs on fr-4 whatever the owner answers (h5_code); "
              "totals.fallback_if_asked.runs_anyway names it and the page's two stop-and-ask lines add 'The check "
              "\"" + R207_TITLE + "\" still runs either way.'. R2-06's Variant B, on route (ii), runs on fr-4c only with "
              "the owner's yes, last there, in 'shelf-c' (runs_there, first entry), else it is not tried; on route (i) "
              "it runs on the fresh route-(i) profile in 'swap-money' as written. R2-05, R2-06, R2-07 and "
              "runs[R2].stops[2] say so.",
        "H6": "R6-22's and R6-W17's conditional are '' (answered yes on 21 Dec); their USD 1.20 and USD 0.10 move from "
              "conditional to planned: planned 40.87 -> 42.17, conditional 2.85 -> 1.55, yes-checks 1.85 -> 0.55 "
              "(R5c-15, R6-W05, R6-W14, R6-W21); planned_plus_reserve 63.72, margin 9.28 and outer 31.08 unchanged. "
              "R6-22 gets cut rank 7 (rule below); the owner cut order's step 7 and Q3/Q4 (plan and owner) say so. R6's "
              "stop rule and summary (plan and owner) name R6-W17 as a check you said yes to. Windows table R6-W17: A "
              "and C 'yes'. Owner lines R6-22 and R6-W17 no longer start with 'Only'. Coverage: the work-together row "
              "loses 'only with your yes' and its question; S4-67's derived fields are recomputed.",
        "H7": "Q10 (plan) and question 7 (owner) add ', or after the Windows run if that comes later'; R5c-23's owner "
              "line ('if it costs nothing', '(if tried)'; the plan bar unchanged); the pull-request coverage row "
              "('Book swap shelf' on Linux, the test project on your PC); R7-03's owner line asks for the two "
              "environment settings and the tokens; route A's click list gains step 11 (paste the subscription token "
              "in Settings -> Accounts and keys yourself, never in chat).",
    },
    "cut_rank_7_rule": CUT7_RULE,
    "h2_code": H2_CODE,
    "h4_code": H4_CODE,
    "h5_code": H5_CODE,
    "deviations": [
        "The coverage row 'Work together with another person, each with their own GitHub account' reads 'planned, cut "
        "first if money runs short', not 'tested (draft method)': its only item, R6-22, now has cut rank 7, and status "
        "rule (c) gives that status to a row whose linked items can all be cut. R6-22's own status stays draft; the "
        "subscription row stays 'tested (draft method)' through R5c-23.",
        "R7-05's owner pass line also says 'Claude plan usage shown apart', to match its bar (H2).",
        "R7-03's owner line was shortened to fit 35 words; the pull-request row drops 'on the test repository' to fit "
        "30 words.",
    ],
    "applied": applied,
    "totals": "planned 40.87 -> 42.17, conditional 2.85 -> 1.55 (only-if-needed 1.00, yes-checks 1.85 -> 0.55); "
              "optional 3.35, optional_conditional 0.00, retries 5.00, planned_plus_reserve 63.72, margin 9.28, outer "
              "31.08 unchanged; no run's money changed; hours 57.75 -> 59.25 (runs 43.25 -> 44.75, R5c 5.5 -> 7.0; "
              "fixes 14.5)",
    "not_done_here": [
        "The plan's date stays 2026-12-20 (the page's 'Plan of' stamp).",
        "Route C's checklist pages are written later, at the Windows set-up; the paste step is in route A's click list "
        "only, as the lead set.",
        "R0-09's unsure still says U-048-055's subscription parts stay with the owner's walk (R5c-23 does not walk "
        "U-048-055).",
        "owner/revise-summary*.json are only the page's fallback and are left as they are.",
    ],
}

# =====================================================================================================================
# self-check on the new state (fix12 checks, adapted, plus this round's)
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
                         + [x for tr in FB["trigger"] for x in ID_RE.findall(tr)] + ID_RE.findall(FB["setup"]),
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
                                                     "runs_there", "runs_anyway", "not_tried"]
assert FB["profile"] == FR4C and FB["moves_only_with_owner_yes"] is True
assert [ID_RE.findall(tr) for tr in FB["trigger"]] == [["R2-05"], ["R0-08"]]
assert "route (ii)" in FB["trigger"][0] and "route (i)" in FB["trigger"][1]
m205 = I["R2-05"]["method"]
assert ("recorded as not tried there, not passed: " + FB_LIST + " (the last one because") in m205
assert ("Still run there: " + FB_THERE + "; every other item") in m205
assert FB_THERE.startswith("R2-06's Variant B; R4-01 step 9; ")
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
             ":1064-1071", "task.ts:2738-2745", "no remote", "USD 0.10, from the reserve", FR4C):
    assert want in FB["setup"], want
assert "no run moves to another profile on its own" in I["R0-08"]["method"] and "ask the owner" in I["R0-08"]["method"]
for e in FB["not_tried"] + FB["runs_there"] + FB["runs_anyway"]:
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
assert "totals.fallback_if_asked" in s2 and "R2-07 runs on fr-4" in s2 and "R2-06 runs on fr-4c, last there, only with " \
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
        assert "On fr-4 it runs in 'Book swap shelf'" in i["method"], i["id"]
        continue
    if i["run"] in ("R6", "R7"):
        continue  # the Windows run and the clean-up do not use fr-4c
    assert i["id"] in {e["item"] for e in FB["not_tried"]}, i["id"]
assert "On that project, cancel a task another depends on" in I["R5c-11"]["method"]
assert "If that project's plan has a question task" in I["R5c-17"]["method"]
assert "task.ts:572-581, :2738-2745" in I["R5c-11"]["method"] and "person-questions.ts:51-63" in I["R5c-17"]["method"]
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
assert list(p["verification"].keys())[-3:] == ["v4_fix11", "v4_fix12", "v4_fix13"]
assert "Anthropic key" not in LIVE_JSON and "own safe" not in LIVE_JSON and "Claude key" not in LIVE_JSON
# G2 (check 12) with H7's wording
ROW_PR, ROW_MERGE = row("Each task opens a pull request"), row("Merge by hand in order, in chains, or automatically after review")
assert ROWS.index(ROW_MERGE) == ROWS.index(ROW_PR) + 1
assert (ROW_PR["status"], ROW_MERGE["status"], ROW_PR["items"], ROW_PR["platforms"]) == \
    ("tested", "tested", ["R1-15", "R6-W15"], "Linux and Windows")
assert "'Book swap shelf' on Linux and of the test project on your PC" in ROW_PR["how"]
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
assert "delete the two new environment settings and, if you want, revoke both tokens" in L["R7-03"]["how"]
cl_ = p["windows"]["options"][0]["owner_clicks"]
assert len(cl_) == 12 and [int(c.split(".")[0]) for c in cl_] == list(range(1, 13)) and cl_[10] == NEW_CLICK
assert "never in chat" in cl_[10] and "Settings -> Accounts and keys" in cl_[10]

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
             "shelf-c"]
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
assert page_src.index("FB_ANYWAY = ") < page_src.index("fb_run_line = fb_nc_line = fb_line")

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
if os.environ.get("FIX13_LOG"):
    for a in applied:
        print(a["where"], "|", a["what"][:220])
