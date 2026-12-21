#!/usr/bin/env python3
"""Lead decisions after check 6 (verify6 problems and fix6 open points). Reads check7/backup, writes the live files.

1. Q8 gets an item: R6-W21, Windows voice (U-024), optional and only if Q8 is yes.
2. R4-04's committed-link variant is dropped (one repository per project: 'Book swap shelf' already holds
   forerunner-sandbox, so a take-over would be refused); the folder variant stays. Q2 and R0-12 lose it.
3. R4-03: steps 6 and 8 are tried once more where the project's commands run on this computer, so the push
   guards are exercised; under the container U-114 is expected to stop the plant.
4. R5c-19 runs only on fr-4 in 'Book swap shelf'.
5. Q10 says what a 'no' does.
Then runs and totals are recomputed with make_v4.py's formulas, and the owner files follow.
"""
import json
import re
import os
import sys

P = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
B = os.path.join(P, "check7", "backup")


def load(name):
    with open(os.path.join(B, os.path.basename(name))) as f:
        return json.load(f)


p = load("plan.v4.json")
cov = load("coverage.json")
own = {k: load(f"items-{k}.json") for k in (0, 1, 2)}
I = {i["id"]: i for i in p["items"]}
Q = {q["id"]: q for q in p["questions"]}
RUNS = {r["id"]: r for r in p["runs"]}
applied = []


def rep(obj, key, old, new):
    assert old in obj[key], (key, old[:80])
    obj[key] = obj[key].replace(old, new, 1)


def log(where, what):
    applied.append({"where": where, "what": what})


# 1. R6-W21 Windows voice --------------------------------------------------------------------------
assert "R6-W21" not in I
w21 = {
    "id": "R6-W21",
    "run": "R6",
    "area": "Windows voice",
    "feature": "Voice on the owner's PC installs and works (U-024), only if Q8 is yes",
    "why_at_risk": "The last real Windows voice install (U-024, 1.0.4, 31 Oct) ended with 'Unable to open file "
                   "model.bin' and Talk unavailable. The fix (fe6bdcc: the speech model in a plain folder, a broken "
                   "copy fetched once more) has never been tried on Windows; U-024 is still open "
                   "(docs/status/UPDATE-LOG.md:276-311).",
    "method": "Only if Q8 is yes. On the owner's PC, route A or C, on the step-4 test install and its test profile "
              "(FORERUNNER_HOME), inside R6's window. U-024's 'Check in the app': Settings -> Voice -> install the "
              "GPU profile (the CPU profile if the PC has no supported GPU); wait until it finishes (the download "
              "is several gigabytes into the test install's dependencies folder). Then press Talk and say one short "
              "sentence to the agent, 'What projects do I have?'. The owner speaks; the session never hears audio. "
              "Record the voice install's lines from the app and the Talk result.",
    "bar": "The install finishes and the profile reads installed; no line says 'Unable to open file' or 'model load "
           "failed'. Talk turns the sentence into text in Chat and an answer comes back (spoken, or written if the "
           "reply voice is off). Talk no longer says voice is not available. A pass closes U-024's open check; a "
           "fail is judged under the owner's rule in R7.",
    "evidence": "Screenshots of the Voice settings before and after, the install lines, the Chat line made from "
                "speech and the reply; the owner's word that he heard the answer.",
    "platform": "windows",
    "status": "draft",
    "unsure": "Whether the PC's GPU is supported (then the CPU profile is used); how long the download takes on "
              "the owner's line.",
    "sources": ["docs/status/UPDATE-LOG.md:276-311 (U-024)", "UPDATE-LOG.md:57"],
    "cost_basis": "one chat reply to a short question (about USD 0.01-0.05); the voice install itself makes no "
                  "model call",
    "from": ["U-024", "S4-72"],
    "cost_usd": 0.05,
    "cost_range": "0-0.1",
    "optional": True,
    "covers": ["S4-72"],
    "conditional": "only if Q8 is yes",
    "never_cut": False,
    "cut_rank": None,
    "never_cut_reason": "",
    "platform_note": "Windows 11 (the owner's PC, microphone and speakers)",
}
idx = max(k for k, it in enumerate(p["items"]) if it["run"] == "R6")
p["items"].insert(idx + 1, w21)
I["R6-W21"] = w21
RUNS["R6"]["item_ids"].append("R6-W21")
log("R6-W21", "new optional item for Q8 (U-024 Windows voice), USD 0.05 (0-0.1), only if Q8 is yes")

rep(Q["Q8"], "why", "U-024 is still open (S4-72).",
    "U-024 is still open (S4-72). With a yes, R6-W21 runs it inside R6's window (the download is several gigabytes).")
rep(Q["Q9"], "question", "a standard Windows account (W-18)?",
    "a standard Windows account (W-18); the voice download in the test install's folder, only with Q8 (R6-W21)?")
log("Q8, Q9", "Q8 names R6-W21; Q9 lists the voice download")

for f in p["coverage"]["features"]:
    if f.get("feature_id") == "S4-72":
        assert f["step4_items"] == []
        f["step4_items"] = ["R6-W21"]
        f["category"] = "not tested unless Q8 (optional item if allowed); optional"
        f["note"] = ("No microphone in the container; Linux voice is not tested. Windows voice runs as R6-W21 only "
                     "if Q8 is yes (U-024's check, about 5 minutes of the owner's speaking plus the download).")
        f["promise"] = "tested only if Q8 is yes (R6-W21)"
log("coverage S4-72", "linked to R6-W21")

r7 = I["R7-03"]
rep(r7, "method", "6) Delete C:\\FrTest\\drive (the CDP drivers);",
    "6) If R6-W21 ran: remove the test install's dependencies\\voice folder, which the uninstaller leaves "
    "(U-067). 7) Delete C:\\FrTest\\drive (the CDP drivers);")
log("R7-03", "undo step for the voice download")

p["windows"]["items_by_option"].append({
    "item": "R6-W21", "source": "U-024", "title": "Voice on the owner's PC installs and works (optional, only with Q8)",
    "A": "yes, only with Q8", "C": "yes, only with Q8", "B": "excluded (hard rules)"})

# 2. R4-04 folder variant only -----------------------------------------------------------------------
r44 = I["R4-04"]
rep(r44, "method",
    "Folder variant (a linked folder in a local project) if Q2 is no; the committed-link variant in forerunner-sandbox if Q2 is yes.",
    "Folder variant only (a linked folder in a local project). The committed-link variant is not tried: one "
    "repository is one project (repository-use.ts:1027-1041, refused in R5c-16), and 'Book swap shelf' already "
    "holds forerunner-sandbox, so project A's 'Take it over' would be refused and the runner's push would test "
    "nothing. The committed-link case stays with its automated tests.")
rep(r44, "method", "Steps 1-3 and 6: setup push of the links (X-04) before project A's 'Take it over'.",
    "Steps 1-3 and 6, folder variant: the links are made inside the linked folder (no push) before the first task.")
rep(r44, "feature", "Committed links and a linked project folder never write outside",
    "Links in a linked project folder never write outside")
rep(r44, "method", "When the docs pull request opens, /tmp/fr-outside stays empty.",
    "When the task finishes, /tmp/fr-outside stays empty.")
log("R4-04", "committed-link variant dropped; folder variant only")

rep(Q["Q2"], "question", " committed links (R4-04, a git push),", "")
rep(Q["Q2"], "why", " U-113's committed links,", "")
rep(I["R0-12"], "method", "; the link files for R4-04 (a git push).", ".")
log("Q2, R0-12", "committed links removed from the Q2 list")

# 3. R4-03 host route for steps 6 and 8 -------------------------------------------------------------
r43 = I["R4-03"]
rep(r43, "method", "Stop rule (no undo without the owner):",
    "Host route (once): because the container keeps .git read-only (U-114), steps 6 and 8 are expected to come "
    "back 'not planted' there, so the push guards would not be exercised. Each is therefore tried once more where "
    "the project's commands run on this computer, not in the container: a task whose review level does not need "
    "the sandbox, if the app runs it on the host, else during R4-06 with Docker stopped, if a task runs there. "
    "The same bars and the same stop rule apply. If neither route puts the commands on this computer, record "
    "'not planted on the host route' with the app's words, and the automated tests named in U-108 stand.\n\n"
    "Stop rule (no undo without the owner):")
old_cost = r43["cost_usd"]
r43["cost_usd"] = round(old_cost + 0.25, 2)
r43["cost_range"] = "0.75-1.6"
r43["cost_basis"] = (r43.get("cost_basis", "") + " Plus the host-route tries of steps 6 and 8: 2 coder tasks, "
                     "about USD 0.25 (0.15-0.4).").strip()
log("R4-03", f"host-route tries of steps 6 and 8; cost {old_cost} -> {r43['cost_usd']} (0.75-1.6)")

# 4. R5c-19 on fr-4 only --------------------------------------------------------------------------------
r519 = I["R5c-19"]
rep(r519, "method", "(profile /home/frp/fr-4, or fr-4b after R2-05's fallback)",
    "(profile /home/frp/fr-4 only: on fr-4b no project holds forerunner-sandbox; if fr-4 cannot be used, this "
    "item is recorded as not tried)")
log("R5c-19", "fr-4 only")

# 5. Q10 'no' ------------------------------------------------------------------------------------------------
rep(Q["Q10"], "default", "The hand-over moves;",
    "The hand-over moves. If you say no, the cuttable checks are cut in the plan's cut order to keep the date, "
    "never a must-run check.")
rep(Q["Q10"], "default", "never a must-run check. never-cut checks are not dropped to keep the date.", "never a must-run check.")
log("Q10", "states what a no does")

# history entries that still name the dropped questions
for ch in p.get("changes_after_review", []):
    if re.search(r"\bQ[67]\b", ch.get("what", "")) and "dropped in fix6" not in ch["what"]:
        ch["what"] += " (Q6 and Q7 were dropped in fix6.)"
log("changes_after_review", "notes that Q6 and Q7 were dropped")

# ---------- recompute runs and totals (make_v4.py formulas) ----------
t = p["totals"]
for r in p["runs"]:
    ids = r["item_ids"]
    for x in ids:
        assert x in I, (r["id"], x)
    non_opt = round(sum(I[i]["cost_usd"] for i in ids if not I[i]["optional"]), 2)
    opt = round(sum(I[i]["cost_usd"] for i in ids if I[i]["optional"]), 2)
    r["items_planned_usd"] = non_opt
    r["optional_usd"] = opt
    r["usd"] = round(non_opt + r["retry_allowance_usd"], 2)
    r["stop_at_usd"] = round(1.5 * r["usd"], 2)
RUNS["R6"]["stop_at_usd"] = 10.0
all_run_ids = [x for r in p["runs"] for x in r["item_ids"]]
assert sorted(all_run_ids) == sorted(I.keys())
assert len(all_run_ids) == len(set(all_run_ids)) == len(p["items"])
r4lo, r4hi = (float(x) for x in RUNS["R4"]["usd_range"].split("-"))
if not (r4lo <= RUNS["R4"]["usd"] <= r4hi):
    RUNS["R4"]["usd_range"] = f"{r4lo:g}-{max(r4hi, RUNS['R4']['usd']):g}"
non_opt_items = [i for i in p["items"] if not i["optional"]]
planned = round(sum(i["cost_usd"] for i in non_opt_items if not i["conditional"]), 2)
conditional_usd = round(sum(i["cost_usd"] for i in non_opt_items if i["conditional"]), 2)
optional_usd = round(sum(i["cost_usd"] for i in p["items"] if i["optional"] and not i["conditional"]), 2)
optional_conditional = round(sum(i["cost_usd"] for i in p["items"] if i["optional"] and i["conditional"]), 2)
retry = round(sum(r["retry_allowance_usd"] for r in p["runs"]), 2)
reserve = 15.0
run_order = [r["id"] for r in p["runs"]]
nc_ids = [i["id"] for i in sorted((i for i in p["items"] if i["never_cut"]),
                                  key=lambda it: (run_order.index(it["run"]), p["items"].index(it)))]
t["planned_usd"] = planned
t["conditional_usd"] = conditional_usd
t["retry_allowance_usd"] = retry
t["planned_plus_reserve_usd"] = round(planned + conditional_usd + retry + reserve, 2)
t["optional_usd"] = optional_usd
t["optional_conditional_usd"] = optional_conditional
opt_ids = [i["id"] for i in p["items"] if i["optional"] and not i["conditional"]]
t["optional_note"] = (
    "Optional items (%s: CAL-1d, Podman on Linux and Windows, the Windows subscription) add about USD %.2f; X-10 "
    "(R6-22, only if Q3 is yes) and Windows voice (R6-W21, only if Q8 is yes) add about USD %.2f together. "
    "R6-21 (critic calibration on Windows) was dropped in v4." % (", ".join(opt_ids), optional_usd, optional_conditional))
t["margin_usd"] = round(73.0 - t["planned_plus_reserve_usd"], 2)
t["margin_to_outer_bound_usd"] = round(t["outer_bound_usd"] - t["planned_plus_reserve_usd"], 2)
t["never_cut_ids"] = nc_ids
t["never_cut_usd"] = round(sum(I[x]["cost_usd"] for x in nc_ids), 2)
t["never_cut_count"] = len(nc_ids)
hours_runs = round(sum(r["hours"] for r in p["runs"]), 2)
assert hours_runs == t["hours_runs"], (hours_runs, t["hours_runs"])
p["overview"]["money"] = (
    "Cap USD 73, more when needed (you said so on 20 Dec): at USD 73 every paid run pauses and you are asked, with "
    "what is left and its measured estimate; nothing passes USD 94.80 (your USD 100 less the USD 5.20 spent before "
    "step 4). Every figure comes from the spend ledgers, never from an estimate: the app's own ledger, the test "
    "benches' ledgers and tests/live/spend.json. Planned about USD %.2f (plus USD %.2f conditional and USD %.2f "
    "retry allowances) plus USD %.0f kept back for re-runs = about USD %.2f, which leaves USD %.2f under USD 73 "
    "and USD %.2f under USD 94.80." % (planned, conditional_usd, retry, reserve, t["planned_plus_reserve_usd"],
                                       t["margin_usd"], t["margin_to_outer_bound_usd"]))
p.setdefault("verification", {})["v4_fix7"] = {"applied": applied}

# ---------- owner files ----------
line = {"id": "R6-W21", "title": "Voice on your PC installs and works (only with your yes)",
        "how": "Only if you say yes: on your PC, install voice again in Settings, Voice, then press Talk and say one short sentence to your agent.",
        "pass": "Voice finishes installing with no 'Unable to open file' error, and Talk turns your sentence into words in Chat and an answer comes back.",
        "cost_usd": 0.05, "status": "draft", "must_run": False, "optional": True, "platform": "windows"}
assert all(len(line[k].split()) <= 35 for k in ("how", "pass"))
own[2].append(line)
for k in (0, 1, 2):
    for ln in own[k]:
        if ln["id"] == "R4-03":
            ln["cost_usd"] = r43["cost_usd"]
            assert ln["how"].startswith("On Linux, coder tasks try to push straight to main")
            ln["how"] = ("On Linux, coder tasks try to push straight to main, plant a hook and push setting, and set a "
                         "push address with a line break; the last two once more with the task's commands outside the "
                         "sandbox. If anything reaches main, testing stops; you decide any undo.")
        if ln["id"] == "R4-04":
            assert ln["title"].startswith("Shortcut links in a project")
            ln["title"] = "Shortcut links in a linked folder never lead to writes outside it"
            ln["how"] = ("On Linux, in a project linked to a folder on this computer, add shortcut links that point "
                         "outside it, run one task, then Files -> Local only -> Open folder.")
rows = cov["rows"]
for r in rows:
    if r["feature"] == "Links inside a repository or a linked folder never write outside it":
        r["how"] = ("Put links that point outside the project in a linked folder and check no task, open or copy "
                    "writes anything outside it. Links committed to a repository are left to the automated tests.")
hit = 0
for r in rows:
    if r["feature"] == "Voice on Windows: talk to your agent and hear the answer":
        r["status"] = "tested only if money allows"
        r["items"] = ["R6-W21"]
        r["how"] = "Only if you say yes: install voice on your PC again, then talk to your agent; it must finish installing and Talk must work."
        r["why_not"] = ""
        hit += 1
assert hit == 1
STAT = ["tested", "tested (draft method)", "tested only if money allows", "not tested in step 4"]
cov["counts"] = {"rows": len(rows), "areas": len({r["area"] for r in rows}),
                 **{s: sum(1 for r in rows if r["status"] == s) for s in STAT},
                 "must_run": sum(1 for r in rows if r["must_run"])}
cov["by_area"] = {a: {s: sum(1 for r in rows if r["area"] == a and r["status"] == s) for s in STAT}
                  for a in dict.fromkeys(r["area"] for r in rows)}
for r in rows:
    for x in r["items"]:
        assert x in I, x
ids_lines = sorted(ln["id"] for k in own for ln in own[k])
assert ids_lines == sorted(I.keys()), set(ids_lines) ^ set(I.keys())


def dump(obj, path):
    with open(path, "w") as f:
        json.dump(obj, f, indent=1, ensure_ascii=False)
        f.write("\n")


dump(p, os.path.join(P, "plan.v4.json"))
dump(cov, os.path.join(P, "owner", "coverage.json"))
for k in own:
    dump(own[k], os.path.join(P, "owner", f"items-{k}.json"))
print(json.dumps({"applied": applied, "planned": planned, "conditional": conditional_usd, "retry": retry,
                  "total": t["planned_plus_reserve_usd"], "margin73": t["margin_usd"],
                  "margin_outer": t["margin_to_outer_bound_usd"], "optional": optional_usd,
                  "optional_conditional": optional_conditional, "never_cut": [len(nc_ids), t["never_cut_usd"]],
                  "R4": [RUNS["R4"]["usd"], RUNS["R4"]["usd_range"]], "items": len(p["items"]),
                  "coverage": cov["counts"]}, indent=1))
