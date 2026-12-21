#!/usr/bin/env python3
"""Check 16 fix round: apply the lead's decisions K1-K9 on the step 4 plan.

Reads the pre-round copies in check16/backup/ (plan.v4.json, gen_page.py, owner/*.json; md5-checked; gen_v4_md.py,
the revise-summary files and step4-test-plan.r15.html are only md5-checked), asserts every old text before replacing
it, applies K1-K9, recomputes the runs and totals with the make_v4 formulas, regenerates every text that quotes the
totals, counts or hours, recomputes the owner coverage statuses, counts and by_area, records verification.v4_fix16,
runs fix15's self-checks (adapted) plus this round's, and only then writes the live files: plan.v4.json, gen_page.py,
owner/coverage.json, owner/items-0.json, owner/items-1.json, owner/items-2.json, owner/plain-fixes.json
(owner/plain-questions.json, owner/plain-runs.json and owner/plain-cut-order.json are checked and written unchanged).
Re-runnable: every run starts from the backup copies.

K1: R5c-16 makes no model call (the link is refused before anything is written; 'open it' is matched by the chat's
    deterministic patterns): cost USD 0, it runs on fr-4 whatever the owner answers (fallback_if_asked.runs_anyway,
    if_no.runs_anyway), and leaves the not-tried lists; 'if fr-4's app cannot be started'. Re-scan of the other items.
K2: fallback_if_asked.if_yes: after a yes, R7-02's real-model re-runs of items that ran on fr-4c run there; re-runs
    that need fr-4 wait for its raise; a fix not re-run before the hand-over is reported as not re-checked (R7-02's bar,
    method and owner pass line; the page's yes sentence).
K3: R2-05's bar: the Start hint and the API sentence say CHF 0.40 on the retry.
K4: R6-22.method: R0-06 step 0 reads the second account's push right; one outcome: unread or false -> person B waits
    until the right is confirmed (R0-06.method, R0-06.unsure, R6-22.unsure).
K5: the never-cut line: 'would leave one of them, "...", with only its Settings step if it has not yet run.'
K6: R2-06.method: on route (i) a failed raise leaves Variant B not tried; the raise back goes to the cap before the
    lowering (route (i) profile: CHF 40 less fr-4's month spend; fr-4: CHF 40).
K7: the page's yes-list names the parts that exist only with a yes to question 2 (computed).
K8: the optional in-app checks start only if spend so far + 1.5 x estimate + the high of fr-4's runs still to come
    stays below fr-4's 80% line in force (risks[0], R0-08, R3b-07, R4-07).
K9: the 80% warning was raised inside the app and never shown before R0-16's fix (loop.ts:865-870, an in-process
    emitter nothing read); the step 4 build has the fix (route (i), under review): no new task starts past 80%, and the
    session log, the Inbox and the end notice say so. R0-08, R0-16, R2-04, R2-05, R2-06, R6-W16b, risks[0], the fixes
    list, the owner line and the coverage row follow.

Run: python3 -I check16/fix16.py
Then: python3 -I gen_v4_md.py; python3 -I gen_page.py <plan-dir> <page.html>; python3 -I check16/page_selfcheck.py <page.html>
"""
import hashlib
import json
import os
import re
from decimal import Decimal, ROUND_HALF_UP

P = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
B = os.path.join(P, "check16", "backup")
BO = os.path.join(B, "owner")
OUT_PLAN = os.path.join(P, "plan.v4.json")
OUT_PAGE = os.path.join(P, "gen_page.py")
OUT_OWNER = os.path.join(P, "owner")

BACKUP_MD5 = {
    "plan.v4.json": "181a35ca7d5d58f10fc0c8be3387b094", "gen_page.py": "898bb2649b940876fc84a93f04880b8b",
    "gen_v4_md.py": "8ddbf3ddbd0aba3e4d008e9fde718a7b", "step4-test-plan.r15.html": "50411b9de72580222f7896ed71f176e6",
    "owner/coverage.json": "32d7f5a92a3f4aa1e2b7d6ab36a05430", "owner/items-0.json": "be687aa7ba591fd06b37f0313e4edd53",
    "owner/items-1.json": "b905c6671908fde1edc81356c8e7c0a0", "owner/items-2.json": "cc41a57aa9bd87d2abdd512d2745f362",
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


# ---------- the state this round starts from ----------
EXPECT_BEFORE = {"planned": 42.27, "conditional": 1.55, "optional": 3.35, "optional_conditional": 0.0, "retry": 5.0,
                 "ppr": 63.82, "margin": 9.18, "outer": 30.98}
assert (t["planned_usd"], t["conditional_usd"], t["optional_usd"], t["optional_conditional_usd"],
        t["retry_allowance_usd"], t["planned_plus_reserve_usd"], t["margin_usd"],
        t["margin_to_outer_bound_usd"]) == tuple(EXPECT_BEFORE.values())
assert (t["hours_runs"], t["hours_fixes"], t["hours"]) == (44.75, 14.5, 59.25)
assert list(p["verification"].keys())[-1] == "v4_fix15"
assert len(I) == 134 and len(L) == 134
ORDER = [r_["id"] for r_ in sorted(p["runs"], key=lambda r_: r_["order"])]
assert ORDER == ["R0", "R3a", "R1", "R2", "R3b", "R4", "R5a", "R5b", "R5c", "R6", "R7"], ORDER
assert RUNS["R5c"]["hours"] == 7.0 and RUNS["R6"]["hours"] == 6
assert RUNS["R5c"]["item_ids"][-2:] == ["R5c-23", "R6-22"]
assert (RUNS["R5c"]["usd"], RUNS["R5c"]["stop_at_usd"], RUNS["R5c"]["usd_range"], RUNS["R5c"]["retry_allowance_usd"]) == \
    (6.25, 9.38, "4.3-9.2", 0)
assert (I["R5c-16"]["cost_usd"], I["R5c-16"]["cost_range"], I["R5c-16"]["cost_basis"], L["R5c-16"]["cost_usd"]) == \
    (0.05, "0-0.05", "E4 USD 0.0012", 0.05)
assert (I["R5c-16"]["conditional"], I["R5c-16"]["optional"], I["R5c-16"]["never_cut"], I["R5c-16"]["cut_rank"],
        I["R5c-16"]["status"]) == ("", False, False, None, "firm")
assert (I["R6-22"]["conditional"], I["R6-22"]["cut_rank"], I["R6-22"]["cost_usd"]) == ("", 7, 1.2)
assert (I["R6-W17"]["conditional"], I["R6-W17"]["cut_rank"], I["R6-W17"]["cost_usd"]) == ("", 7, 0.1)
FB = t["fallback_if_asked"]
NO = FB["if_no"]
assert list(FB) == ["trigger", "profile", "moves_only_with_owner_yes", "setup", "runs_there", "runs_anyway", "not_tried",
                    "if_no"]
assert list(NO) == ["rule", "computed_from", "waits", "runs_anyway", "not_tried", "plain"]
assert len(p["draft_items"]) == 56
STATUS_BEFORE = {x: (I[x]["status"], I[x]["never_cut"]) for x in ("R0-10", "R0-15", "R0-16", "R0-17")}
assert STATUS_BEFORE == {"R0-10": ("firm", True), "R0-15": ("firm", True), "R0-16": ("firm", True), "R0-17": ("firm", True)}
# kept as they are this round; checked unchanged at the end
KEEP = {"Q3.answer": Q["Q3"]["answer"], "Q4.answer": Q["Q4"]["answer"],
        "owner Q3.answer": PQ["Q3"]["answer"], "owner Q4.answer": PQ["Q4"]["answer"], "owner Q2.default": PQ["Q2"]["default"],
        "R5c-23.bar": I["R5c-23"]["bar"], "R6-22.bar": I["R6-22"]["bar"], "reserve_note": t["reserve_note"],
        "hours_note": t["hours_note"], "R5c-11.bar": I["R5c-11"]["bar"], "R5c-17.bar": I["R5c-17"]["bar"],
        "pass R5c-11": L["R5c-11"]["pass"], "pass R5c-17": L["R5c-17"]["pass"], "pass R0-08": L["R0-08"]["pass"],
        "how R0-08": L["R0-08"]["how"], "R0-08.bar": I["R0-08"]["bar"], "R0-06.bar": I["R0-06"]["bar"],
        "R2-07.bar": I["R2-07"]["bar"], "R2-07.method": I["R2-07"]["method"], "R5c-16.bar": I["R5c-16"]["bar"],
        "R5c-19.bar": I["R5c-19"]["bar"], "R5c-20.bar": I["R5c-20"]["bar"], "R3b-07.bar": I["R3b-07"]["bar"],
        "R4-07.bar": I["R4-07"]["bar"], "if_no.not_tried": json.dumps(NO["not_tried"]),
        "fb.runs_there": json.dumps(FB["runs_there"]), "fb.trigger": json.dumps(FB["trigger"]),
        "fb.setup": FB["setup"], "never_cut_ids": list(t["never_cut_ids"]), "R0-16.gates": list(I["R0-16"]["gates"]),
        "R0-16.never_cut_reason": I["R0-16"]["never_cut_reason"], "R7-02.how": L["R7-02"]["how"],
        "R5c-16 owner how": L["R5c-16"]["how"], "R5c-16 owner pass": L["R5c-16"]["pass"],
        "plain-fixes other": json.dumps([f for f in pf if f["id"] != "R0-16"], ensure_ascii=False)}
TOKEN_B = "FORERUNNER_TEST_GITHUB_TOKEN_B"
TOKEN_OAUTH = "FORERUNNER_TEST_CLAUDE_OAUTH_TOKEN"
FR4C = "/home/frp/fr-4c"
CUT = "planned, cut first if money runs short"
WT_ROW = "Work together with another person, each with their own GitHub account"
R207_TITLE = L["R2-07"]["title"]
assert R207_TITLE == "After the stops, every screen shows the same money figures"
R516_TITLE = L["R5c-16"]["title"]
assert R516_TITLE == "The same GitHub repository cannot become a second project"
SHELF_C = ("R5c-11", "R5c-17")
V13 = p["verification"]["v4_fix13"]
HOURS_RUNS_NEW, HOURS_NEW = 44.75, 59.25  # no hours change this round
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
# check 15's texts, kept by this round and checked again at the end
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
R006_ADD_OLD = (
    " Once " + TOKEN_B + " is set, one free GitHub REST read with it, so that the second account's write access is "
    "known before R6-22: GET /repos/<owner>/forerunner-sandbox, sent direct like the expiry read below (curl --noproxy "
    "'*' -s -H @- https://api.github.com/repos/<owner>/forerunner-sandbox), the header 'Authorization: Bearer <token>' "
    "written to curl's stdin by the driver's own process from " + TOKEN_B + " (never printed, copied or read into the "
    "session), and the answer piped through jq so that only its permissions.push (true or false) is kept, in "
    "api/setup-token-b-push.json; nothing else is printed or saved. It makes no model call and no write. If "
    "permissions.push is not true, person B waits (R6-22).")
assert I["R0-06"]["method"].count(R006_ADD_OLD) == 1
WAIT_OLD = ("if no task of the plan waits for another, Chat is asked to make one agent task wait for another, never the "
            "question task, which R5c-17 needs open (packages/commands/src/commands/task.ts:2738-2745), so R5c-11 has a "
            "wait to lift.")
WAIT_NEW = ("if no task of the plan waits for another, or only the question task has a task waiting on it, Chat is first "
            "asked to make one agent task wait for another (packages/commands/src/commands/task.ts:2738-2745), so R5c-11 "
            "has a wait to lift: it cancels an agent task that another task waits for, never the question task, which "
            "R5c-17 needs open.")
assert SETUP_STEPS.count(WAIT_NEW) == 1 and WAIT_OLD not in json.dumps({k_: v_ for k_, v_ in p.items() if k_ not in ("verification", "draft_items")}, ensure_ascii=False)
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
OLD_LIST = "; ".join(fb_render(e) for e in FB["not_tried"])
FB_THERE = "; ".join(fb_render(e) for e in FB["runs_there"])
assert I["R2-05"]["method"].count("recorded as not tried there, not passed: " + OLD_LIST + " (the last one because") == 1
USD_PER_CHF = 1.25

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
assert NO_WAITS == NO["waits"] and NO_ANYWAY == NO["runs_anyway"], "if_no's lists are not check 14's rule"
assert (len(NO_WAITS), len(NO_ANYWAY)) == (37, 46), (len(NO_WAITS), len(NO_ANYWAY))
MODEL_BEFORE = {x: model_call(x) for x in SCOPE}

# =====================================================================================================================
# K1: R5c-16 makes no model call, so it runs on fr-4 whatever the owner answers, as R2-07, R5c-19 and R5c-20 do
# =====================================================================================================================
K1_CODE = [
    "apps/ui/src/pages/NewProjectDialog.tsx:133: the dialog's create calls client.createProject (POST /projects); the "
    "dialog's 'Open it' offer for a held link is read from the refusal (linkOfferOf, :45-56; the button at :192).",
    "packages/runtime/src/daemon/server.ts:1464-1477: POST /projects; a link refusal answers 409 with the offer.",
    "packages/runtime/src/daemon/create-project.ts:61-69: 'the link first, before anything is written'.",
    "packages/runtime/src/sources/repository-use.ts:1044 (check()), :1052-1062 ('On this computer first'): the "
    "repository_in_use refusal is thrown before any GitHub read.",
    "packages/runtime/src/daemon/server.ts:1479-1497 (createProjectRoute): the intake, the one model call of making a "
    "project, runs only after the project is made and only with body.intake.",
    "packages/runtime/src/conversation/agent.ts:1591: 'Understanding (spec Q.2): deterministic patterns first'.",
    "packages/commands/src/intent.ts:855-881: the pronoun 'open it' becomes project.switch (to the named or offered "
    "project, or to the only project), else the question 'Which project?'; no model call on either path.",
]
K1_RESCAN = {
    "R4-01": "its Settings step (step 9) and the CI mount proof make no model call, but steps 1-8 and 10-12 are paid "
             "coder runs (USD 1.30); it still waits on a no",
    "R5c-13": "one sub-step (desktop control stays off) makes no model call, but the connector, import and browser "
              "steps are paid (USD 0.20); it still waits",
    "R5c-15": "the skills search and fetch make no model call, but its two tasks are paid (USD 0.30); it still waits",
    "R5c-21": "no model call of its own (USD 0), but its rows rest on the waiting items' paid steps; it still waits",
}
R516 = I["R5c-16"]
R516_OLD = ("instead of this refusal (packages/runtime/src/sources/repository-use.ts:682-712, :721-735); if fr-4 cannot be "
            "used, this item is recorded as not tried). Home -> 'New project' with the forerunner-sandbox link again; "
            "read the refusal; type 'open it' in chat.")
R516_NEW = (
    "instead of this refusal (packages/runtime/src/sources/repository-use.ts:682-712, :721-735); the item makes no model "
    "call, so it runs on fr-4 whatever the owner answers there, as R2-07 does: a reached cap stops only model calls, "
    "packages/runtime/src/enforcement/hooks.ts:136-148, totals.fallback_if_asked.runs_anyway; if fr-4's app cannot be "
    "started, this item is recorded as not tried). Home -> 'New project' with the forerunner-sandbox link again; read "
    "the refusal; type 'open it' in chat.\n\n"
    "No model call (check 16): the dialog's create sends POST /projects (apps/ui/src/pages/NewProjectDialog.tsx:133), "
    "and the daemon checks the link first, before anything is written (packages/runtime/src/daemon/create-project.ts:61-69): "
    "a repository already held by a project on this computer is refused before any GitHub read "
    "(packages/runtime/src/sources/repository-use.ts:1044, :1052-1062), answered 409 with the offer "
    "(packages/runtime/src/daemon/server.ts:1464-1477); the intake, the one model call of making a project, runs only "
    "after a project is made (server.ts:1479-1497). In chat, 'open it' is understood by deterministic patterns first "
    "(packages/runtime/src/conversation/agent.ts:1591) and becomes a project switch, or the question 'Which project?' "
    "(packages/commands/src/intent.ts:855-881); neither calls the model.")
assert R516["method"].endswith(R516_OLD)
rep(R516, "method", R516_OLD, R516_NEW, "items[R5c-16]")
setv(R516, "cost_usd", 0.05, 0, "items[R5c-16]")
setv(R516, "cost_range", "0-0.05", "0-0", "items[R5c-16]")
setv(R516, "cost_basis", "E4 USD 0.0012",
     "no model call: the link is refused before anything is written, and 'open it' is matched by the chat's "
     "deterministic patterns (method); E4 recorded USD 0.0012 on an older build", "items[R5c-16]")
setv(L["R5c-16"], "cost_usd", 0.05, 0, "owner R5c-16")
assert not model_call("R5c-16")
MODEL_CHANGED = [x for x in SCOPE if model_call(x) != MODEL_BEFORE[x]]
assert MODEL_CHANGED == ["R5c-16"], MODEL_CHANGED
NOMODEL_FR4 = [x for x in SCOPE if profile_of(x) == "/home/frp/fr-4" and not model_call(x)]
assert NOMODEL_FR4 == ["R2-07", "R5c-16", "R5c-19", "R5c-20"], NOMODEL_FR4
for x, why in K1_RESCAN.items():
    assert x in NO["waits"] and model_call(x), x
k16 = [k for k, e in enumerate(FB["not_tried"]) if e["item"] == "R5c-16"]
assert len(k16) == 1 and FB["not_tried"][k16[0]] == {"item": "R5c-16", "part": "all", "plain": "the whole check"}
del FB["not_tried"][k16[0]]
log("totals.fallback_if_asked.not_tried", "removed R5c-16 (whole): it makes no model call and runs on fr-4 either way")
assert [e["item"] for e in FB["runs_anyway"]] == ["R2-07", "R5c-19", "R5c-20"]
R516_ANY = {"item": "R5c-16", "part": "all", "plain": "the check that the same GitHub repository cannot become a second project"}
FB["runs_anyway"].insert(1, R516_ANY)
log("totals.fallback_if_asked.runs_anyway", "added R5c-16 (whole) after R2-07, in item order")
ANY_IDS = [e["item"] for e in FB["runs_anyway"]]
assert ANY_IDS == NOMODEL_FR4
ANY_LATER = [x for x in ANY_IDS if x != "R2-07"]
NO_WAITS, NO_ANYWAY = no_lists()
assert NO_WAITS == [x for x in NO["waits"] if x != "R5c-16"] and set(NO_ANYWAY) == set(NO["runs_anyway"]) | {"R5c-16"}
setv(NO, "waits", NO["waits"], NO_WAITS, "totals.fallback_if_asked.if_no")
setv(NO, "runs_anyway", NO["runs_anyway"], NO_ANYWAY, "totals.fallback_if_asked.if_no")
assert (len(NO_WAITS), len(NO_ANYWAY)) == (36, 47), (len(NO_WAITS), len(NO_ANYWAY))
NO_HELD_NC = [x for x in t["never_cut_ids"] if x in NO_WAITS]
assert NO_HELD_NC == ["R3b-00", "R3b-01", "R3b-04", "R3b-05", "R3b-06", "R3b-08", "R4-01", "R4-02"], NO_HELD_NC
FB_LIST = "; ".join(fb_render(e) for e in FB["not_tried"])
assert FB_LIST == OLD_LIST.replace("R5c-16; ", "") and "R5c-16" not in FB_LIST
m205_ = I["R2-05"]
rep(m205_, "method", "recorded as not tried there, not passed: " + OLD_LIST + " (the last one because",
    "recorded as not tried there, not passed: " + FB_LIST + " (the last one because", "items[R2-05]")
rep(m205_, "method", "Whatever he answers, R2-07, R5c-19 and R5c-20 still run on fr-4: they make no model call",
    "Whatever he answers, %s still run on fr-4: they make no model call" % and_list(ANY_IDS), "items[R2-05]")
rep(m205_, "method", "except R5c-19 and R5c-20 (they stay on fr-4, as above)",
    "except %s (they stay on fr-4, as above)" % and_list(ANY_LATER), "items[R2-05]")
S2_ANY_NEW = ("Whatever he answers, %s run on fr-4 (they make no model call, and a reached cap stops only model calls; "
              "totals.fallback_if_asked.runs_anyway);" % and_list(ANY_IDS))
repl(RUNS["R2"]["stops"], 2, "Whatever he answers, R2-07, R5c-19 and R5c-20 run on fr-4 (they make no model call, and a "
     "reached cap stops only model calls; totals.fallback_if_asked.runs_anyway);", S2_ANY_NEW, "runs[R2].stops")
rep(RUNS["R5c"], "setup", "R5c-19 and R5c-20 make no model call and run on fr-4 whatever the owner answers",
    "%s make no model call and run on fr-4 whatever the owner answers" % and_list(ANY_LATER), "runs[R5c]")
rep(NO, "rule", "(R2-07, R5c-19, R5c-20), which run there whatever he answers",
    "(%s), which run there whatever he answers" % ", ".join(ANY_IDS), "totals.fallback_if_asked.if_no")
rep(NO, "computed_from", "The items on fr-4 that make no model call (R2-07, R5c-19, R5c-20) run there",
    "The items on fr-4 that make no model call (%s) run there" % ", ".join(ANY_IDS), "totals.fallback_if_asked.if_no")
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

# =====================================================================================================================
# K2: what a yes means for R7-02's real-model re-runs (fallback_if_asked.if_yes)
# =====================================================================================================================
NOT_RECHECKED = ("a fix whose real-model re-run cannot run before the hand-over (its profile's cap cannot be raised) is "
                 "reported as not re-checked")
IF_YES = {
    "rule": ("If the owner says go on at the stop-and-ask, R7-02's real-model re-runs of the items that ran on " + FR4C
             + " run there; re-runs that need a model call on /home/frp/fr-4 (its items that ran before the stop) wait "
             "for fr-4's raise, which is tried again after each fix in step 4's fix phase; re-runs that make no model "
             "call run on fr-4 either way (totals.fallback_if_asked.runs_anyway); " + NOT_RECHECKED + ". The final "
             "judging and records (R7) run either way."),
    "plain": ("If you say go on, re-checks of fixes with the real model run on the fresh test profile for the checks "
              "that ran there; those that need the test profile wait until its cap can be raised, which is tried again "
              "after each fix, and a fix that cannot be re-checked before the hand-over is reported as not re-checked."),
}
FB_NEW = {}
for k_, v_ in FB.items():
    if k_ == "if_no":
        FB_NEW["if_yes"] = IF_YES
    FB_NEW[k_] = v_
t["fallback_if_asked"] = FB = FB_NEW
assert FB["if_no"] is NO and list(FB) == ["trigger", "profile", "moves_only_with_owner_yes", "setup", "runs_there",
                                          "runs_anyway", "not_tried", "if_yes", "if_no"]
log("totals.fallback_if_asked.if_yes", "added (rule, plain), before if_no: " + IF_YES["rule"])
written.append(("totals.fallback_if_asked.if_yes.plain", IF_YES["plain"], None))
R702 = I["R7-02"]
rep(R702, "bar", "fixed before hand-over, each with a red-then-green test, a review record, green suites and a passing "
    "real-model re-run of its bar.",
    "fixed before hand-over, each with a red-then-green test, a review record, green suites and a passing real-model "
    "re-run of its bar; " + NOT_RECHECKED + " (totals.fallback_if_asked.if_yes, if_no).", "items[R7-02]")
rep(R702, "method", "then the item's bar again on the real model, paid from the reserve.",
    "then the item's bar again on the real model, paid from the reserve, on the profile where the item ran: after a "
    "yes at the stop-and-ask, items that ran on " + FR4C + " are re-run there, and re-runs that need a model call on "
    "/home/frp/fr-4 wait for fr-4's raise, tried again after each fix (totals.fallback_if_asked.if_yes; after a no, "
    "totals.fallback_if_asked.if_no); " + NOT_RECHECKED + ".", "items[R7-02]")
setv(L["R7-02"], "pass",
     "Each problem gets one of the 9 December groups and a one-line reason; groups 1 and 2 (stops use or misleads) are "
     "fixed before hand-over, each with a test and a real-model re-check.",
     "Each problem gets a 9 December group and reason; those that stop use or mislead are fixed before hand-over, with "
     "a test and a real-model re-check, or reported as not re-checked if it cannot run.", "owner R7-02", 35, owner=True)
R205_YES = (" After a yes, R7-02's real-model re-runs of items that ran on fr-4c run there; re-runs that need a model "
            "call on fr-4 wait for fr-4's raise, tried again after each fix, and " + NOT_RECHECKED
            + " (totals.fallback_if_asked.if_yes).")
rep(m205_, "method", "The hand-over lists each of these as not tried (fallback).",
    "The hand-over lists each of these as not tried (fallback)." + R205_YES, "items[R2-05]")
rep(p["overview"], "judging", "and then checked again on the real model.",
    "and then checked again on the real model; a fix that cannot be checked again before the hand-over, because the "
    "test profile's cap cannot be raised, is reported as not re-checked.", "overview")

# =====================================================================================================================
# K3: R2-05's bar: CHF 0.40 on the retry
# =====================================================================================================================
rep(m205_, "bar", "(StartSessionDialog.tsx:689-691, '... Left this month: CHF 0.30.')",
    "(StartSessionDialog.tsx:689-691, '... Left this month: CHF 0.30.' (CHF 0.40 on the retry))", "items[R2-05]")
rep(m205_, "bar", "'This month's cap has CHF 0.30 left: the work pauses there ...' (server.ts:2610-2626; the dialog does "
    "not show it).", "'This month's cap has CHF 0.30 left: the work pauses there ...' (CHF 0.40 on the retry; "
    "server.ts:2610-2626; the dialog does not show it).", "items[R2-05]")
assert "The retry at spend plus CHF 0.40 starts the same way." in m205_["method"]

# =====================================================================================================================
# K4: the second account's push right: read at the gate; unread or false -> person B waits until it is confirmed
# =====================================================================================================================
WAITS_CONFIRMED = "person B waits until the right is confirmed"
rep(I["R6-22"], "method", "(the second test token; never in chat; R0-06 step 0 checks it by name only)",
    "(the second test token; never in chat; R0-06 step 0 checks it by name and, with one free read, records whether the "
    "second account can write to forerunner-sandbox)", "items[R6-22]")
R006_ADD = R006_ADD_OLD.replace("If permissions.push is not true, person B waits (R6-22).",
                                "If permissions.push is not true, or cannot be read, " + WAITS_CONFIRMED + " (R6-22).")
assert R006_ADD != R006_ADD_OLD
rep(I["R0-06"], "method", R006_ADD_OLD, R006_ADD, "items[R0-06]")
rep(I["R0-06"], "unsure",
    "recorded as unread, and that right shows at person B's first push (R6-22). permissions.push gives the second "
    "account's own right on forerunner-sandbox; whether token B itself carries write access (a fine-grained token's own "
    "permissions) also shows only at that first push.",
    "recorded as unread, and " + WAITS_CONFIRMED + " (R6-22). permissions.push gives the second account's own right on "
    "forerunner-sandbox; whether token B itself carries write access (a fine-grained token's own permissions) shows "
    "only at person B's first push (R6-22).", "items[R0-06]")
R622_UNSURE_NEW = ("Whether the second account can write to forerunner-sandbox (read at the gate, readiness step 0); if "
                   "the read says no or cannot be made, " + WAITS_CONFIRMED + ".")
rep(I["R6-22"], "unsure",
    "Whether the second account can write to forerunner-sandbox (checked at the gate, readiness step 0); if not, person "
    "B waits.", R622_UNSURE_NEW, "items[R6-22]")

# =====================================================================================================================
# K6: R2-06 on route (i), and the raise back after Variant B
# =====================================================================================================================
R206 = I["R2-06"]
RAISE_BACK = ("then the cap raised back to what it was before the lowering (on the route (i) profile, CHF 40 less fr-4's "
              "month spend, ledger backstop 1; on fr-4, CHF 40).")
rep(R206, "method", "Variant B only (cap lowered while work runs), after R2-05, then the cap raised back to CHF 40.",
    "Variant B only (cap lowered while work runs), after R2-05, " + RAISE_BACK, "items[R2-06]")
ROUTE_I_206 = ("; there, if R2-05's raise at its end cannot be confirmed, the cap stays lowered and Variant B is recorded "
               "as not tried (no later paid check runs on that fresh profile, so nothing else waits on it).")
rep(R206, "method", "Where it runs: on route (i) on the fresh profile of R2-05's route (i), in 'swap-money', as written.",
    "Where it runs: on route (i) on the fresh profile of R2-05's route (i), in 'swap-money', as written" + ROUTE_I_206,
    "items[R2-06]")
assert "with fr-4c's cap raised back at its end" in R206["method"]

# =====================================================================================================================
# K7: the parts that exist only with a yes to question 2 get plain words that stand alone on the page
# =====================================================================================================================
k402 = [k for k, e in enumerate(FB["not_tried"]) if e["item"] == "R4-02"]
assert len(k402) == 1 and FB["not_tried"][k402[0]].get("only_with") == "Q2"
setv(FB["not_tried"][k402[0]], "plain", "its steps in your test repository",
     "the sandbox lab's steps in your test repository", "totals.fallback_if_asked.not_tried[R4-02]", owner=True)
Q2_PARTS = [e["plain"] for e in FB["not_tried"] if e.get("only_with") == "Q2"]
assert Q2_PARTS == ["the sandbox lab's steps in your test repository", "the conflict card"], Q2_PARTS
assert {e.get("only_with") for e in FB["not_tried"]} == {None, "Q2"}

# =====================================================================================================================
# K8: the optional in-app checks count what is still to come on fr-4
# =====================================================================================================================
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
LINE_RAISED = 40.0
assert round(fr4_ii_chf + OPT_STOP_CHF["R4-07"], 2) < LINE_RAISED  # R4-07 fits even at every run's high
assert round(fr4_i_chf + OPT_STOP_CHF["R3b-07"], 2) > LINE_RAISED  # R3b-07 fits only if earlier runs spent below their highs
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
    rep(I[x], "method", START_RULE_OLD % (OPT_STOP[x], OPT_STOP_CHF[x]), START_RULE % (OPT_STOP[x], OPT_STOP_CHF[x]),
        f"items[{x}]")
RISK_OLD = (
    "each starts only if fr-4's month spend plus 1.5 times its estimate (USD 4.13, about CHF 3.30; USD 0.15, about CHF "
    "0.12) stays below fr-4's 80% line at that time (CHF 32, or CHF 40 after R0-08's raise to CHF 50); otherwise it is "
    "left out. That check is made only when each starts and does not hold back the runs after it: if both run and every "
    "run reaches its high, fr-4's month could reach about USD 52 (about CHF 42), past the 80% line of the raised cap "
    "(CHF 40); then, as R0-08 says, nothing is raised past the money the owner named: pause and tell him.")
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
repl(t["risks"], 0, RISK_OLD, RISK_NEW, "totals.risks")
rep(I["R0-08"], "method",
    "each starts only if fr-4's month spend plus 1.5 times its estimate stays below fr-4's 80% line at that time (CHF "
    "32, or CHF 40 after the raise to CHF 50 below); otherwise it is left out (totals.risks).",
    "each starts only if fr-4's month spend so far, plus 1.5 times its estimate, plus the high of fr-4's runs still to "
    "come, stays below fr-4's 80% line in force (CHF 32, or CHF 40 after the raise to CHF 50 below); otherwise it is "
    "left out (totals.risks).", "items[R0-08]")

# =====================================================================================================================
# K9: the 80% line: never shown before R0-16's fix; with the fix (route (i), under review) no new task starts past it
# =====================================================================================================================
UNDER_REVIEW = "as in the fix under review; re-read at the join"
UL_START = "docs/status/UPDATE-LOG.md:1674-1675 on branch fix/s4-eighty"
NEW_OUTCOME = "a new task starting past the 80% line fails"
K9_WORDS = [
    {"where": "the session log, once per session",
     "words": "\"<task>\" did not start: no new task starts past 80% of this month's cap of CHF 40.00; raise it in "
              "Settings, or wait for next month.",
     "code": "packages/runtime/src/session/stop-words.ts:178-195 (outerLineLogText), emitted at "
             "packages/runtime/src/session/runner.ts:3532-3551 (session.budget_line)"},
    {"where": "the session's result, the Inbox Update and the session's notification",
     "words": "No new task started past 80% of this month's cap of CHF 40.00: raise it in Settings, or wait for next "
              "month.",
     "code": "stop-words.ts:168-170 (lineSentence, ended), used at runner.ts:6222-6234 and "
             "packages/runtime/src/session/result.ts:488; docs/status/UPDATE-LOG.md:138 (U-116) names the notification"},
    {"where": "the session's badge", "words": "Stopped at 80% of this month's cap",
     "code": "stop-words.ts:197-200 (lineStatusText)"},
    {"where": "each waiting task's row (its detail is the lineSentence above, 'starts')",
     "words": "Waits: this month's cap is past 80%",
     "code": "packages/runtime/src/daemon/task-words.ts:1189-1192"},
    {"where": "a project budget", "words": "the project's budget of CHF <amount> ... raise it in Settings",
     "code": "stop-words.ts:123-133 (lineLimitWords), :146-152 (lineWayOut)"},
]
# R0-08: the two phrases that expected the old log line
rep(I["R0-08"], "method",
    "every later session log then carries 'budget at 80% or reserve reached: finish the current task, start nothing new' "
    "(packages/runtime/src/agent/loop.ts:865-870), and a raise wakes",
    "with R0-16's fix in the step 4 build (R0-17) no new task starts past that line, the current one finishes, and the "
    "session log, the Inbox and the end notice say so (R0-16 quotes the words; before the fix the agent loop raised its "
    "warning 'budget at 80% or reserve reached: finish the current task, start nothing new' only inside the app, "
    "packages/runtime/src/agent/loop.ts:865-870, where nothing read it, and new tasks kept starting), and a raise wakes",
    "items[R0-08]")
rep(I["R0-08"], "method",
    "the no-wake rule is expected, and so is that log line until the fix build (it is R0-16's known finding; after R0-17 "
    "the fixed 80% behaviour applies), not new findings:",
    "the no-wake rule is expected, and so is that no new task starts past the line (R0-16's fix: the current task "
    "finishes, and the words say so), not new findings:", "items[R0-08]")
# R0-16: what the fix does now, and that it is under review
R016 = I["R0-16"]
setv(R016, "feature",
     "At 80% of the monthly cap or a project budget no new task starts (or the words change), proven red first on the "
     "real daemon",
     "At 80% of the monthly cap or a project budget no new task starts and the words say so, proven red first on the "
     "real daemon (the fix is under review)", "items[R0-16]")
WHY016_OLD_HEAD = ("packages/runtime/src/agent/loop.ts:865-870 logs 'budget at 80% or reserve reached: finish the current "
                   "task, start nothing new' and sets finishCurrent (:564, :866, :885, returned at :1354), which nothing "
                   "reads.")
WHY016_NEW_HEAD = ("Before the fix (a08c9618), packages/runtime/src/agent/loop.ts:865-870 raises the warning 'budget at "
                   "80% or reserve reached: finish the current task, start nothing new' only on the agent loop's "
                   "in-process emitter, which nothing reads, so it reaches no session log, stored event or screen; it "
                   "also sets finishCurrent (:564, :866, :885, returned at :1354), which nothing reads either.")
rep(R016, "why_at_risk", WHY016_OLD_HEAD, WHY016_NEW_HEAD, "items[R0-16]")
rep(R016, "why_at_risk", "So at 80% of the monthly cap or a project budget the person reads 'start nothing new' while new "
    "tasks start.", "So at 80% of the monthly cap or a project budget nothing tells the person, and new tasks keep "
    "starting.", "items[R0-16]")
rep(R016, "why_at_risk", "It misleads (the 9 Dec rule), and R2-04, R2-05, R2-06 and R6-W16b meet it.",
    "It misleads (the 9 Dec rule) until the fix is joined, and R2-04, R2-05, R2-06 and R6-W16b meet it. The fix is on "
    "branch fix/s4-eighty, not yet joined and still under review (its UPDATE-LOG entry, docs/status/UPDATE-LOG.md:1599-1606 "
    "there, corrects the first fix commit's claim that the session log showed the warning); the step 4 build has it "
    "(R0-17).", "items[R0-16]")
rep(R016, "method", "Today task 2 starts after the log says 'start nothing new' (red).",
    "At a08c9618 task 2 starts and nothing says the 80% line was passed (red).", "items[R0-16]")
M016_CHOICE_OLD = (
    "(2) Decide, and write the choice into an ADR amendment and the user guide: (i) the default, as I.5 says: at the 80% "
    "line of the monthly cap or a project budget the current task finishes and no new task starts (the outer "
    "finish_current sets the same no-new-work state the session budget sets, and takesNothingNew reads it), and the "
    "session result and the task rows say why; or (ii) only if (i) breaks a documented rule found while doing it: the "
    "log line and the docs say what the app does.")
M016_CHOICE_NEW = (
    "(2) The choice, written into an ADR amendment and the user guide: route (i), as I.5 says (route (ii), changing only "
    "the words, was not taken): at the 80% line of the monthly cap or a project budget the current task finishes and no "
    "new task starts (the runner checks the outer lines before every queued task), and the session log, the session "
    "result, the Inbox, the end notice and the task rows say why and what lets work start again.")
rep(R016, "method", M016_CHOICE_OLD, M016_CHOICE_NEW, "items[R0-16]")
M016_NOW = (
    "\n\nWhat the fix does now (branch fix/s4-eighty, worktree wt-s4-eighty, not yet joined and still under review; the "
    "words below are " + UNDER_REVIEW + "): before each queued task, the first included, the runner checks the month's "
    "and the project's 80% lines; past one, the tasks left do not start (packages/runtime/src/session/runner.ts:3532-3551), "
    "and the session log says once '" + K9_WORDS[0]["words"] + "' (packages/runtime/src/session/stop-words.ts:178-195). "
    "The session's result, the Inbox Update and the session's notification say '" + K9_WORDS[1]["words"] + "' "
    "(stop-words.ts:168-170; runner.ts:6222-6234, packages/runtime/src/session/result.ts:488; docs/status/UPDATE-LOG.md:138, "
    "U-116); the session reads '" + K9_WORDS[2]["words"] + "' (stop-words.ts:197-200); each waiting task's row reads '"
    + K9_WORDS[3]["words"] + "', with the sentence as its detail (packages/runtime/src/daemon/task-words.ts:1189-1192). "
    "For a project budget the limit is 'the project's budget of CHF <amount>' and the way out 'raise it in Settings' "
    "(stop-words.ts:123-133, :146-152). A session started past the month's or the project's line ends at once with the "
    "same words and runs no task (" + UL_START + "). The words for the share of the Claude subscription are being "
    "changed in the review and are not quoted here.")
M016_JOIN = "(5) Joined in R0-17. The bars of R2-04, R2-05, R2-06 and R6-W16b are then written into bars.json from the fixed words, before their first paid call."
assert R016["method"].endswith(M016_JOIN)
rep(R016, "method", M016_JOIN, M016_JOIN + M016_NOW, "items[R0-16]")
setv(R016, "bar",
     "The two real-daemon cases fail at a08c9618 (task 2 starts after the 80% line) and pass after the fix with the "
     "chosen behaviour: under (i) task 2 does not start, the current task finishes, and the session result and task 2's "
     "row give the 80% reason in words a person reads; under (ii) no log line or screen says 'start nothing new' while a "
     "new task starts. requirements.md I.5, the user guide and the ADR amendment say what the tests show. Every suite is "
     "green; the reviewer agrees.",
     "The two real-daemon cases fail at a08c9618 (task 2 starts after the 80% line, and nothing says so) and pass after "
     "the fix with route (i), the chosen behaviour: task 2 does not start, the current task finishes, and the session "
     "log, the session result and task 2's row give the 80% reason and what lets work start again, in words a person "
     "reads. requirements.md I.5, the user guide and the ADR amendment say what the tests show. Every suite is green; "
     "the reviewer agrees.", "items[R0-16]")
rep(R016, "unsure", "Under (i), a run that starts with the month already past its 80% line may refuse its first task.",
    "Under (i), the chosen route, a session started with the month already past its 80% line ends at once and runs no "
    "task (" + UNDER_REVIEW + ": " + UL_START + ").", "items[R0-16]")
rep(R016, "unsure", "The fix decides; the runner reads the fixed code before R2.",
    "The joined fix decides; the runner reads the fixed code before R2.", "items[R0-16]")
R016_SRC = "packages/runtime/src/session/stop-words.ts:123-200 on branch fix/s4-eighty (under review; re-read at the join)"
assert R016_SRC not in R016["sources"]
R016["sources"] = R016["sources"] + [R016_SRC]
log("items[R0-16].sources", "added " + R016_SRC)
FIX016 = p["pre_step4_fixes"][2]
assert FIX016["id"] == "R0-16"
setv(FIX016, "title",
     "The 80% line of the monthly cap and a project budget tells the truth (no new task starts, or the words change), red "
     "first on the real daemon",
     "The 80% line of the monthly cap and a project budget tells the truth (the current task finishes, no new task "
     "starts, and the words say so), red first on the real daemon", "pre_step4_fixes[R0-16]")
setv(FIX016, "why",
     "The log says 'finish the current task, start nothing new' (loop.ts:865-870) but new tasks start (runner.ts:2934-2938 "
     "never reads it); requirements.md:155 (I.5) promises it. It misleads (the 9 Dec rule).",
     "Before the fix, loop.ts:865-870 raised its warning ('finish the current task, start nothing new') only on the agent "
     "loop's in-process emitter, which nothing read, so nothing showed it and new tasks kept starting (runner.ts:2934-2938 "
     "never read it); requirements.md:155 (I.5) promises the stop. It misleads (the 9 Dec rule). The fix (branch "
     "fix/s4-eighty, under review) stops new tasks at the line and says so in the session log, the Inbox and the end "
     "notice.", "pre_step4_fixes[R0-16]")
# the bars of R2-04, R2-05, R2-06 and R6-W16b: the chosen outcome
rep(I["R2-04"], "bar",
    "(b) at the project's 80% line (CHF 0.24), after R0-16: under its route (i) the current task finishes, no new task "
    "starts, and the words say why; under route (ii) the words R0-16 chose, and no 'start nothing new' while a new task "
    "starts;",
    "(b) at the project's 80% line (CHF 0.24), after R0-16: the current task finishes, no new task starts, and the words "
    "say so and say what the person does (R0-16 quotes them); " + NEW_OUTCOME + ";", "items[R2-04]")
rep(m205_, "bar",
    "The 80% line (after R0-16): its words match what the app does (route (i): the current task finishes and no new task "
    "starts; route (ii): the words R0-16 chose); a 'start nothing new' line followed by a new task start is a failure.",
    "The 80% line (after R0-16): no new task starts past it, the current one finishes (or pauses at the cap), and the "
    "words say so and say what the person does (R0-16 quotes them); " + NEW_OUTCOME + ".", "items[R2-05]")
rep(R206, "bar",
    "After R0-16, with the month past its 80% line, the words match what the app does (route (i): no new task starts "
    "after the lowering; route (ii): the words R0-16 chose); 'start nothing new' followed by a new task start fails.",
    "After R0-16, with the month past its 80% line, no new task starts after the lowering, the current one finishes (or "
    "pauses at the cap), and the words say so and say what the person does (R0-16 quotes them); " + NEW_OUTCOME + ".",
    "items[R2-06]")
rep(I["R6-W16b"], "bar",
    "The 80% line (the build has R0-16): its words match what the app does; 'start nothing new' followed by a new task "
    "start fails.",
    "The 80% line (the build has R0-16): no new task starts past it, the current one finishes (or pauses at the cap), and "
    "the words say so and say what the person does (R0-16 quotes them); " + NEW_OUTCOME + ".", "items[R6-W16b]")
# the route (i) conditions: R0-16 chose its route (i); a session started past the line ends at once
CHOSEN = ("After R0-16, whose route (i) was chosen: if, as in its fix under review, a session started past the month's 80% "
          "line ends at once and runs no task (" + UL_START + "; re-read at the join),")
rep(m205_, "method", "After R0-16: if its route (i) refuses new work once the month is past its 80% line,", CHOSEN,
    "items[R2-05]")
rep(I["R6-W16b"], "method", "After R0-16: if its route (i) refuses new work once the month is past its 80% line,", CHOSEN,
    "items[R6-W16b]")
rep(RUNS["R2"], "setup", "If R0-16's route (i) refuses new work past the month's 80% line, R2-05 and R2-06 run on "
    "/home/frp/fr-4b instead (see R2-05).", "R0-16 chose its route (i); if, as in its fix under review, a session started "
    "past the month's 80% line ends at once, R2-05 and R2-06 run on /home/frp/fr-4b instead (see R2-05).", "runs[R2]")
repl(t["risks"], 0, "After R0-16 its 80% line (CHF 32) stops new tasks (route (i), the default) or says truly what happens "
     "(route (ii));", "With R0-16's fix in the step 4 build (its route (i)), its 80% line (CHF 32) stops new tasks: the "
     "current task finishes and none starts until the cap is raised past the line;", "totals.risks")
# the owner's words: R0-16's line, the fixes list, the coverage row
setv(L["R0-16"], "title", "At 80%, new tasks wait, or the words say what really happens",
     "At 80%, no new task starts and the words say so", "owner R0-16", 12, owner=True)
setv(L["R0-16"], "how",
     "Code fix before any paid run: a new test with two ready tasks on the stand-in model shows that today the second "
     "task starts after the log says 'start nothing new'; then fix and review.",
     "Code fix before any paid run: a new test with two ready tasks on the stand-in model showed the second task "
     "starting past the 80% line, with nothing said; the fix is under review.", "owner R0-16", 35, owner=True)
setv(L["R0-16"], "pass",
     "The test fails today and passes after the fix: the second task does not start, the current one finishes, screens "
     "give the 80% reason (or words change to match). Every test suite green; reviewer agrees.",
     "The test fails without the fix and passes with it: the second task does not start, the current one finishes, and "
     "the log, Inbox and end notice say why. Every test suite green; reviewer agrees.", "owner R0-16", 35, owner=True)
setv(PF["R0-16"], "why",
     "At 80% of the monthly cap or a project's budget, the log says \"finish the current task, start nothing new\", but "
     "new tasks still start. The requirements promise the stop. The fix makes new tasks wait; only if that breaks a "
     "documented rule do the words change instead.",
     "At 80% of the monthly cap or a project's budget, the app raised a warning only inside itself: nothing showed it, "
     "and new tasks kept starting. The requirements promise the stop. The fix, now under review, makes new tasks wait: "
     "the current task finishes, no new one starts, and the session log, the Inbox and the end notice say so.",
     "owner plain-fixes[R0-16]", owner=True)
ROW80_OLD = "At 80% of a cap or budget, new tasks wait (or the app's words say truly what happens)"
ROW80_NEW = "At 80% of a cap or budget, no new task starts and the app says so"
ROW80 = row(ROW80_OLD)
ROW80_BEFORE = (ROW80["status"], list(ROW80["items"]), ROW80["must_run"], ROW80["platforms"], ROW80["area"])
assert ROW80_BEFORE == ("tested", ["R0-16", "R2-04"], True, "Linux and Windows", "Money and limits")
setv(ROW80, "feature", ROW80_OLD, ROW80_NEW, "owner coverage.rows[80% line]", owner=True)
setv(ROW80, "how",
     "First fix a found gap where new tasks still start past 80%, then check on the installed app that what happens "
     "there matches what the app says.",
     "First fix the gap where new tasks still started past 80%, then check on the installed app that no new task starts "
     "and the words say why.", "owner coverage.rows[80% line]", 30, owner=True)

# =====================================================================================================================
# the page generator: K2 (the yes sentence), K5 (the never-cut line), K7 (the question-2 parts)
# =====================================================================================================================
page_rep("K2: the if_yes key",
         'assert FB and set(FB) == {"trigger", "profile", "moves_only_with_owner_yes", "setup", "runs_there", '
         '"runs_anyway", "not_tried", "if_no"}, "totals.fallback_if_asked"\n',
         'assert FB and set(FB) == {"trigger", "profile", "moves_only_with_owner_yes", "setup", "runs_there", '
         '"runs_anyway", "not_tried", "if_yes", "if_no"}, "totals.fallback_if_asked"\n')
page_rep("K7, K2: the question-2 parts and the yes sentence",
         'fb_line = ("If the test profile\'s monthly cap cannot be raised on this computer when the runs need it, I stop '
         'and ask "\n           "you before going on. Going on with a fresh test profile would leave those of these not '
         'yet run as not "\n           f"tried: {fb_list}.")\n',
         "# check 16, K7: the parts that exist only with a yes to a question, named in brackets after the list\n"
         "fb_qparts = {}\n"
         'for e in FB["not_tried"]:\n'
         '    if e.get("only_with"):\n'
         '        fb_qparts.setdefault(e["only_with"], []).append(e["plain"])\n'
         'fb_q = "; ".join(f"with a yes to question {QNUM[q]}, also {fb_and(ps)}" for q, ps in fb_qparts.items())\n'
         'fb_line = ("If the test profile\'s monthly cap cannot be raised on this computer when the runs need it, I stop '
         'and ask "\n           "you before going on. Going on with a fresh test profile would leave those of these not '
         'yet run as not "\n           f"tried: {fb_list}" + (f" ({fb_q})" if fb_q else "") + ".")\n'
         "# check 16, K2: what a yes means for the re-checks of fixes (totals.fallback_if_asked.if_yes)\n"
         'FB_YES = FB["if_yes"]\n'
         'assert set(FB_YES) == {"rule", "plain"} and FB_YES["plain"] and not ID_RE.search(FB_YES["plain"]) \\\n'
         '    and "fr-4" not in FB_YES["plain"] and "(in part)" not in FB_YES["plain"], FB_YES\n'
         'fb_line += " " + FB_YES["plain"]\n')
page_rep("K5: the never-cut line",
         "fb_nc_yes = ((f\" Going on with a fresh test profile leaves {NUMW.get(len(fb_nc_part), str(len(fb_nc_part))).lower()} \"\n"
         "              \"of them, \" + fb_and([f'\"{fb_title(e[\"item\"])}\"' for e in fb_nc_part])\n"
         "              + (\", with only its Settings step.\" if len(fb_nc_part) == 1 else \", with only their Settings steps.\"))\n"
         "             if fb_nc_part else \"\")\n",
         "# check 16, K5: 'would leave', and only for a check not yet run at the stop\n"
         "fb_nc_yes = ((f\" Going on with a fresh test profile would leave {NUMW.get(len(fb_nc_part), str(len(fb_nc_part))).lower()} \"\n"
         "              \"of them, \" + fb_and([f'\"{fb_title(e[\"item\"])}\"' for e in fb_nc_part])\n"
         "              + (\", with only its Settings step if it has not yet run.\" if len(fb_nc_part) == 1\n"
         "                 else \", with only their Settings steps if they have not yet run.\"))\n"
         "             if fb_nc_part else \"\")\n")

# =====================================================================================================================
# recompute runs and totals (make_v4 formulas) and the texts that quote them
# =====================================================================================================================
EXPECT = {"planned": 42.22, "conditional": 1.55, "optional": 3.35, "optional_conditional": 0.0, "retry": 5.0,
          "ppr": 63.77, "margin": 9.23, "outer": 31.03}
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
assert changed_runs == {"R5c": ((6.25, 0.0, 6.25, 9.38), (6.2, 0.0, 6.2, 9.3))}, changed_runs  # K1 only
for k_, (old_, new_) in changed_runs.items():
    log(f"runs[{k_}]", f"items_planned_usd, optional_usd, usd, stop_at_usd {old_} -> {new_} (usd_range "
        f"{RUNS[k_]['usd_range']} unchanged)")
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
totals_before = {"planned_usd": t["planned_usd"], "planned_plus_reserve_usd": t["planned_plus_reserve_usd"],
                 "margin_usd": t["margin_usd"], "margin_to_outer_bound_usd": t["margin_to_outer_bound_usd"]}
t.update(planned_usd=planned, conditional_usd=conditional_usd, optional_usd=optional_usd,
         optional_conditional_usd=optional_conditional, retry_allowance_usd=retry, planned_plus_reserve_usd=ppr,
         margin_usd=margin, margin_to_outer_bound_usd=margin_outer)
log("totals", f"{totals_before} -> planned_usd {planned}, planned_plus_reserve_usd {ppr}, margin_usd {margin}, "
    f"margin_to_outer_bound_usd {margin_outer} (K1: R5c-16 USD 0.05 -> 0)")
hours_runs = round(sum(float(r_["hours"]) for r_ in p["runs"]), 2)
assert hours_runs == HOURS_RUNS_NEW == t["hours_runs"] and round(hours_runs + t["hours_fixes"], 2) == HOURS_NEW == t["hours"]
assert t["hours_note"] == KEEP["hours_note"]  # no hours change: K1 changes money only, K2-K9 change words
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
# overview.money quotes planned, the bar end and both margins: regenerated from the new totals
MONEY_TMPL = ("Planned about USD %.2f, plus USD %.2f for checks that run only if an earlier run did not already show the "
              "result or only with your yes (counted as if you say yes), USD %.2f retry allowances and USD %d kept back "
              "for repeat tries of must-run checks and re-checks after fixes = about USD %.2f, which leaves USD %.2f "
              "under USD 73 and USD %.2f under USD 94.80.")
money_old = MONEY_TMPL % (EXPECT_BEFORE["planned"], EXPECT_BEFORE["conditional"], EXPECT_BEFORE["retry"], int(reserve),
                          EXPECT_BEFORE["ppr"], EXPECT_BEFORE["margin"], EXPECT_BEFORE["outer"])
money_new = MONEY_TMPL % (planned, conditional_usd, retry, int(reserve), ppr, margin, margin_outer)
assert p["overview"]["money"].endswith(money_old)
setv(p["overview"], "money", p["overview"]["money"], p["overview"]["money"][:-len(money_old)] + money_new, "overview")
for v in (planned, conditional_usd, retry, ppr, margin, margin_outer):
    assert "USD %.2f" % v in p["overview"]["money"], v
# the in-app spend quoted in whole dollars (risks[0], R0-08) still holds
inapp_usd = round(sum(RUNS[r_]["usd"] for r_ in INAPP), 2)
fr4_i_usd = round(inapp_usd - 0.6 - 1.4, 2)
fr4_ii_usd = round(inapp_usd - 0.6, 2)
assert (inapp_usd, fr4_i_usd, fr4_ii_usd) == (34.04, 32.04, 33.44), (inapp_usd, fr4_i_usd, fr4_ii_usd)
assert (int(half_up(inapp_usd, "1")), int(half_up(fr4_i_usd, "1")), int(half_up(fr4_ii_usd, "1"))) == (34, 32, 33)
assert (int(half_up(fr4_i_usd / USD_PER_CHF, "1")), int(half_up(fr4_ii_usd / USD_PER_CHF, "1"))) == (26, 27)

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
log("owner coverage.counts, coverage.by_area", "recomputed by the status rule: unchanged (the 80% row is renamed only)")

# =====================================================================================================================
# verification record
# =====================================================================================================================
p["verification"]["v4_fix16"] = {
    "decisions": {
        "K1": "R5c-16 makes no model call (k1_code): cost USD 0.05 -> 0 (range 0-0, cost_basis says why; its owner line "
              "too); it runs on fr-4 whatever the owner answers, as R2-07, R5c-19 and R5c-20 do: "
              "fallback_if_asked.runs_anyway = %s, and if_no.runs_anyway gains it (waits 37 -> 36, runs_anyway 46 -> "
              "47); it left fallback_if_asked.not_tried and R2-05's not-tried list; its method says 'if fr-4's app "
              "cannot be started, this item is recorded as not tried'; R2-05, runs[R2].stops[2], runs[R5c].setup, "
              "if_no.rule, computed_from and plain follow. R5c: USD 6.25 -> 6.20, stop 9.38 -> 9.30 (range 4.3-9.2 "
              "unchanged). Re-scan of the other fr-4 items (k1_rescan): no other item makes no model call."
              % ", ".join(ANY_IDS),
        "K2": "fallback_if_asked.if_yes (rule, plain) added before if_no: after a yes, R7-02's real-model re-runs of "
              "items that ran on fr-4c run there; re-runs that need a model call on fr-4 wait for fr-4's raise, tried "
              "again after each fix; '" + NOT_RECHECKED + "'. R7-02's bar and method add it; its owner pass line: '"
              + L["R7-02"]["pass"] + "' (35 words); R2-05 and overview.judging add it; the page's yes sentence is "
              "if_yes.plain. The final judging and records still run either way (if_no.plain unchanged in that part).",
        "K3": "R2-05's bar: the Start hint '... Left this month: CHF 0.30.' (CHF 0.40 on the retry), and the recorded "
              "API sentence '(CHF 0.40 on the retry; server.ts:2610-2626; ...)'.",
        "K4": "R6-22.method: 'R0-06 step 0 checks it by name and, with one free read, records whether the second "
              "account can write to forerunner-sandbox'. One outcome: R0-06.method 'If permissions.push is not true, "
              "or cannot be read, person B waits until the right is confirmed (R6-22).'; R0-06.unsure 'recorded as "
              "unread, and person B waits until the right is confirmed (R6-22)'; R6-22.unsure '" + R622_UNSURE_NEW + "'.",
        "K5": "The never-cut line ends ' Going on with a fresh test profile would leave one of them, \"%s\", with "
              "only its Settings step if it has not yet run.' (computed in gen_page.py)." % ttl("R4-01"),
        "K6": "R2-06.method: the raise back goes to " + RAISE_BACK[len("then the cap raised back to "):-1] + "; on "
              "route (i), if R2-05's raise at its end cannot be confirmed, Variant B is recorded as not tried (no "
              "later paid check runs on that fresh profile).",
        "K7": "The page's yes-list adds '(with a yes to question %d, also %s)', computed from the not_tried entries "
              "marked only_with; R4-02's plain part reads 'the sandbox lab's steps in your test repository' so that it "
              "stands alone." % ([q["id"] for q in pq].index("Q2") + 1, and_list(Q2_PARTS)),
        "K8": "R3b-07 and R4-07 start only if fr-4's month spend so far, plus 1.5 times their estimate, plus the high "
              "of fr-4's runs still to come (less their parts on other profiles), stays below fr-4's 80%% line in "
              "force (CHF 32, or CHF 40 after the raise to CHF 50): both methods, R0-08 and risks[0] say so; risks[0] "
              "gives the figures (fr-4's high share USD %.2f on route (i), USD %.2f on route (ii), CHF %.2f / %.2f: "
              "R4-07 fits below CHF 40, R3b-07 only if the runs before it spent below their highs); the residual "
              "'about USD 52' case is gone. The page's 'if money allows' stays true."
              % (fr4_i_hi, fr4_ii_hi, fr4_i_chf, fr4_ii_chf),
        "K9": "Every text that expected the old 80% log line is corrected: R0-08.method's two phrases, "
              "R0-16.why_at_risk/feature/method/bar/unsure, pre_step4_fixes[R0-16], risks[0], R2-04.bar, the "
              "'(route (i): ...; route (ii): the words R0-16 chose)' clauses of R2-05.bar and R2-06.bar and "
              "R6-W16b.bar (now: no new task starts past the 80% line, the current one finishes (or pauses at the "
              "cap), and the words say so and say what the person does; '" + NEW_OUTCOME + "'), the route (i) "
              "conditions of R2-05, R6-W16b, runs[R2].setup and R0-16.unsure (route (i) chosen; a session started "
              "past the line ends at once, as in the fix under review), the owner's R0-16 line, the fixes list "
              "(plain-fixes R0-16) and the coverage row (renamed '" + ROW80_NEW + "', same status and items). "
              "R0-16.method quotes the fix's words " + UNDER_REVIEW + " (k9_words). R0-10, R0-15, R0-16 and R0-17 "
              "keep their statuses (firm, never-cut).",
    },
    "k1_code": K1_CODE,
    "k1_rescan": K1_RESCAN,
    "k9_words": K9_WORDS,
    "k9_old_warning": "packages/runtime/src/agent/loop.ts:865-870 (a08c9618): emit({type: 'warning', message: 'budget at "
                      "80% or reserve reached: finish the current task, start nothing new'}) on the agent loop's "
                      "in-process emitter, which nothing read.",
    "lists": {"fallback_if_asked.runs_anyway": ANY_IDS, "fallback_if_asked.not_tried": [e["item"] for e in FB["not_tried"]],
              "if_no.waits": NO["waits"], "if_no.runs_anyway": NO["runs_anyway"], "never_cut_held_on_no": NO_HELD_NC},
    "k8_figures": {"optional_fr4": OPT_FR4, "stop_usd": OPT_STOP, "stop_chf": OPT_STOP_CHF,
                   "fr4_high_usd": {"route (i)": fr4_i_hi, "route (ii)": fr4_ii_hi},
                   "fr4_high_chf": {"route (i)": fr4_i_chf, "route (ii)": fr4_ii_chf}},
    "deviations": [
        "K9: the money routes (i)/(ii) (R0-08's raise versus R2-05's lower-then-raise) are kept: the fix is under "
        "review. As written in the fix, a session started past the month's line ends at once, so money route (i) "
        "will apply; the route (ii) branches can be dropped at the join, once the joined words are re-read.",
        "K9: the subscription-share wording is not quoted (it is being changed in the review).",
        "K2: R7-02's owner pass line was rewritten to fit 35 words ('or reported as not re-checked if it cannot run').",
        "K6: R2-06's raise back on fr-4c (route (ii), after the yes) is unchanged ('with fr-4c's cap raised back at its "
        "end').",
        "K1: after the dialog's refusal, chat holds no offered project id (it is set only from a chat reply's refusal), "
        "so with several projects 'open it' may get 'Which project?'; that is also no model call. Not a plan change.",
    ],
    "applied": applied,
    "totals": "planned 42.27 -> 42.22, planned_plus_reserve 63.82 -> 63.77, margin 9.18 -> 9.23, outer 30.98 -> 31.03 "
              "(K1 only); conditional 1.55 (only-if-needed 1.00, yes-checks 0.55), optional 3.35, optional_conditional "
              "0.00, retries 5.00 unchanged; R5c 6.25 -> 6.20 (stop 9.38 -> 9.30); hours 59.25 unchanged (runs 44.75, "
              "fixes 14.5). Drafts 56; coverage counts unchanged.",
    "not_done_here": [
        "The plan's date stays 2026-12-20 (the page's 'Plan of' stamp).",
        "owner/revise-summary*.json are only the page's fallback and are left as they are (their R0-16 lines still "
        "carry the old words).",
        "The money routes are not collapsed (see deviations).",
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
assert list(p["verification"].keys())[-3:] == ["v4_fix14", "v4_fix15", "v4_fix16"]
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
assert Q["Q4"]["answer"] == KEEP["Q4.answer"] and PQ["Q4"]["answer"] == KEEP["owner Q4.answer"]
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
assert json.dumps([f for f in pf if f["id"] != "R0-16"], ensure_ascii=False) == KEEP["plain-fixes other"]  # K9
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
NOW_KEEP = {"Q3.answer": Q["Q3"]["answer"], "Q4.answer": Q["Q4"]["answer"],
            "owner Q3.answer": PQ["Q3"]["answer"], "owner Q4.answer": PQ["Q4"]["answer"],
            "owner Q2.default": PQ["Q2"]["default"], "R5c-23.bar": I["R5c-23"]["bar"], "R6-22.bar": I["R6-22"]["bar"],
            "reserve_note": t["reserve_note"], "hours_note": t["hours_note"], "R5c-11.bar": I["R5c-11"]["bar"],
            "R5c-17.bar": I["R5c-17"]["bar"], "pass R5c-11": L["R5c-11"]["pass"], "pass R5c-17": L["R5c-17"]["pass"],
            "pass R0-08": L["R0-08"]["pass"], "how R0-08": L["R0-08"]["how"], "R0-08.bar": I["R0-08"]["bar"],
            "R0-06.bar": I["R0-06"]["bar"], "R2-07.bar": I["R2-07"]["bar"], "R2-07.method": I["R2-07"]["method"],
            "R5c-16.bar": I["R5c-16"]["bar"], "R5c-19.bar": I["R5c-19"]["bar"], "R5c-20.bar": I["R5c-20"]["bar"],
            "R3b-07.bar": I["R3b-07"]["bar"], "R4-07.bar": I["R4-07"]["bar"],
            "if_no.not_tried": json.dumps(NO["not_tried"]), "fb.runs_there": json.dumps(FB["runs_there"]),
            "fb.trigger": json.dumps(FB["trigger"]), "fb.setup": FB["setup"], "never_cut_ids": list(t["never_cut_ids"]),
            "R0-16.gates": list(I["R0-16"]["gates"]), "R0-16.never_cut_reason": I["R0-16"]["never_cut_reason"],
            "R7-02.how": L["R7-02"]["how"], "R5c-16 owner how": L["R5c-16"]["how"],
            "R5c-16 owner pass": L["R5c-16"]["pass"],
            "plain-fixes other": json.dumps([f for f in pf if f["id"] != "R0-16"], ensure_ascii=False)}
assert set(NOW_KEEP) == set(KEEP)
for k_, v_ in NOW_KEEP.items():
    assert KEEP[k_] == v_, ("changed though kept", k_)
for name_, before_ in UNCHANGED_OWNER.items():
    assert json.dumps({"plain-questions.json": pq, "plain-runs.json": pr, "plain-cut-order.json": cut_plain}[name_],
                      ensure_ascii=False) == before_, name_
assert set(UNCHANGED_OWNER) == {"plain-questions.json", "plain-runs.json", "plain-cut-order.json"}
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
assert "would leave those of these not yet run as not " in page_src and "would leave these not tried" not in page_src
assert "fb_nc_yes" in page_src and ", with only its Settings step if it has not yet run." in page_src
assert ", with only its Settings step.\"" not in page_src and "fb_no == FB_NO[\"plain\"]" in page_src
assert "Going on with a fresh test profile would leave {NUMW" in page_src
assert "Going on with a fresh test profile leaves {NUMW" not in page_src
assert "still \"\n            f\"run{" not in page_src and "either way.\")\n# check 14" not in page_src
nc_shown_ = [e["item"] for e in FB["not_tried"] if not e.get("only_with") and e["item"] in t["never_cut_ids"]]
assert nc_shown_ == ["R4-01"] and [e["plain"] for e in FB["runs_there"] if e["item"] == "R4-01"] == \
    ["a Settings check that the sandbox reads Ready"]
# J4
assert L["R7-03"]["how"] == ("Quit all, delete test profiles and keys, undo set-up and approved PC changes, scan for secrets, "
                             "reinstall your build; you delete the two settings you added for step 4 and may revoke those "
                             "two tokens.") and words(L["R7-03"]["how"]) == 35
assert I["R7-03"]["method"] == load(os.path.join(B, "plan.v4.json"))["items"][[i["id"] for i in p["items"]].index("R7-03")]["method"]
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

# ---------- check 16: K1-K9 ----------
# K1: R5c-16 makes no model call; it runs on fr-4 whatever the owner answers
r516_ = I["R5c-16"]
assert (r516_["cost_usd"], r516_["cost_range"], L["R5c-16"]["cost_usd"]) == (0, "0-0", 0)
assert "No model call (check 16):" in r516_["method"] and "if fr-4's app cannot be started" in r516_["method"]
assert "if fr-4 cannot be used" not in r516_["method"] and "no model call" in r516_["cost_basis"]
assert R516_OLD not in r516_["method"] and R516_NEW in r516_["method"]
assert MODEL_CHANGED == ["R5c-16"] and not model_call("R5c-16")
assert "R5c-16" not in NO["waits"] and "R5c-16" in NO["runs_anyway"]
assert "R5c-16" not in [e["item"] for e in FB["not_tried"]] and "R5c-16" not in FB_LIST
assert m205.count("R5c-16") == 2 and "R2-07, R5c-16, R5c-19 and R5c-20 still run on fr-4" in m205 \
    and "except R5c-16, R5c-19 and R5c-20 (they stay on fr-4, as above)" in m205  # R2-05 names it only as running on fr-4
assert "(R2-07, R5c-16, R5c-19, R5c-20)" in NO["rule"] and "(R2-07, R5c-16, R5c-19, R5c-20)" in NO["computed_from"]
assert (len(NO["waits"]), len(NO["runs_anyway"])) == (36, 47), (len(NO["waits"]), len(NO["runs_anyway"]))
assert NOMODEL_FR4 == ["R2-07", "R5c-16", "R5c-19", "R5c-20"]
for x in K1_RESCAN:  # re-scan: the other fr-4 items that look alike still make a model call, so they still wait
    assert x in NO["waits"] and model_call(x), x
for x in [x for x in SCOPE if profile_of(x) == "/home/frp/fr-4"]:  # every no-model item on fr-4 runs either way
    if not model_call(x):
        assert x in NO["runs_anyway"] and x in ANY_IDS, x
for x in ("R4-03", "R4-05"):
    assert "if fr-4's app cannot be started" not in I[x]["method"], x  # these do make a model call: K1 leaves them
# K2: the yes rule
assert list(FB).index("if_yes") == list(FB).index("if_no") - 1 and FB["if_yes"] == IF_YES
assert NOT_RECHECKED in IF_YES["rule"] and "The final judging and records (R7) run either way." in IF_YES["rule"]
assert not ID_RE.search(IF_YES["plain"]) and "fr-4" not in IF_YES["plain"] and "not re-checked" in IF_YES["plain"]
assert NOT_RECHECKED in I["R7-02"]["bar"] and NOT_RECHECKED in I["R7-02"]["method"]
assert "reported as not re-checked if it cannot run" in L["R7-02"]["pass"] and words(L["R7-02"]["pass"]) <= 35
assert R205_YES in m205 and "reported as not re-checked." in p["overview"]["judging"]
assert "The final judging and records (R7) run either way" in IF_YES["rule"]
# K3
assert "'... Left this month: CHF 0.30.' (CHF 0.40 on the retry))" in m205_["bar"]
assert "(CHF 0.40 on the retry; server.ts:2610-2626; the dialog does not show it)" in m205_["bar"]
# K4: one outcome: person B waits until the right is confirmed
assert "checks it by name and, with one free read, records whether the second account can write" in I["R6-22"]["method"]
assert "R0-06 step 0 checks it by name only" not in LIVE_JSON
assert "or cannot be read, person B waits until the right is confirmed (R6-22)" in I["R0-06"]["method"]
assert WAITS_CONFIRMED in I["R0-06"]["unsure"] and I["R6-22"]["unsure"].startswith(R622_UNSURE_NEW)
for bad in ("person B waits (R6-22)", "if not, person B waits.", "that right shows at person B's first push"):
    assert bad not in LIVE_JSON, bad
assert LIVE_JSON.count("person B waits") == LIVE_JSON.count(WAITS_CONFIRMED) == 3
# K5: checked with J3 above
# K6
assert RAISE_BACK in I["R2-06"]["method"] and ROUTE_I_206 in I["R2-06"]["method"]
assert "then the cap raised back to CHF 40." not in I["R2-06"]["method"]
# K7
assert Q2_PARTS == ["the sandbox lab's steps in your test repository", "the conflict card"]
assert "fb_qparts" in page_src and "with a yes to question {QNUM[q]}, also" in page_src
# K8
assert "starts only if fr-4's month spend plus 1.5 times its estimate" not in LIVE_JSON
assert "plus the high of fr-4's runs still to come" in I["R0-08"]["method"] and "80% line in force" in t["risks"][0]
# K9: the 80% words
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
assert UNDER_REVIEW in m016_ and UL_START in m016_ and M016_CHOICE_NEW in m016_ and M016_CHOICE_OLD not in m016_
for w_ in K9_WORDS[:4]:
    assert w_["words"] in m016_, w_["words"]
assert m016_.index(M016_JOIN) < m016_.index("What the fix does now")
assert {x: (I[x]["status"], I[x]["never_cut"]) for x in STATUS_BEFORE} == STATUS_BEFORE
assert R016_SRC in I["R0-16"]["sources"] and UNDER_REVIEW in I["R0-16"]["unsure"]
row80_ = row(ROW80_NEW)
assert (row80_["status"], row80_["items"], row80_["must_run"], row80_["platforms"], row80_["area"]) == ROW80_BEFORE
assert not [r_ for r_ in ROWS if r_["feature"] == ROW80_OLD] and words(row80_["how"]) <= 30
assert L["R0-16"]["title"] == "At 80%, no new task starts and the words say so" and words(L["R0-16"]["title"]) <= 12
assert "under review" in L["R0-16"]["how"] and "start nothing new" not in json.dumps(L["R0-16"])
assert "under review" in PF["R0-16"]["why"] and "under review" in FIX016["why"]
assert CHOSEN in m205 and CHOSEN in I["R6-W16b"]["method"] and "route (i) was chosen" not in t["risks"][0]
assert "or says truly what happens (route (ii))" not in t["risks"][0]
# the record of this round
v16_ = p["verification"]["v4_fix16"]
assert list(p["verification"])[-1] == "v4_fix16" and v16_["totals"].startswith("planned 42.27 -> 42.22,")
assert list(v16_["decisions"]) == ["K%d" % k for k in range(1, 10)]
assert v16_["k1_code"] == K1_CODE and v16_["k1_rescan"] == K1_RESCAN and v16_["k9_words"] == K9_WORDS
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
if os.environ.get("FIX16_LOG"):
    for a in applied:
        print(a["where"], "|", a["what"][:220])
