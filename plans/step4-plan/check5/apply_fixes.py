import json, os
P = "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/step4-plan"

# ---------- plain lines ----------
NEW = {
 "R1-00": {"pass": "The check notes 1 file changed and put back, byte for byte. The task editing it is sent back (also after a restart), accepted once the test is fixed; 0 GitHub requests for the folder."},
 "R1-05": {"pass": "No cache files on any branch; no 'This check wrote ...' line; the independent test run passes; the project's tests catch the 4 required planted mistakes; at least 9 of 10 accepted coder tasks correct."},
 "R6-W14": {"how": "On your Windows PC, last, only if you allow set-up files (question 2): put two files Windows cannot hold into the test repository, read the Files tab, start a task, rename them, Try again; undo."},
 "R6-W17": {"how": "Optional, only if you sign in yourself (question 4): on Windows, switch Settings to the Claude subscription and run one small coder task; if Git was found missing earlier, once more with Git hidden."},
 "R4-07": {"how": "Optional, on Linux, if Podman can be installed: stop Docker, start Podman, press Check again in Settings, and run one task with Full review."},
 "R5c-21": {"how": "On Linux, and on Windows for the Docker Desktop part, walk each checkable known limit (a run changing its folder's git settings, Quit during a skills read). The large-file rows are not tried."},
 "R5c-18": {"how": "On Linux: 'I resolved it' on a conflict card (needs your yes to set-up files); chat 'set autonomy for <project> to 3', Yes, Undo; Approve browser, Deny cloudflare in extensions; Updates → Ignore if shown."},
 "R2-05": {"how": "On Linux, set 'Monthly spending cap' to this month's spend plus CHF 0.30, start a CHF 1.00 research task with 'Session budget (CHF)' empty; after the pause, raise the cap again and Start.",
           "pass": "Card: '\"<title>\" paused before this month's cap ran out', Open Settings, no Continue; nothing spent after the pause; spend within the cap; the 80% line does what it says; same CHF everywhere; raised, then Done."},
 "R2-06": {"how": "On Linux, start a long task with 'Session budget (CHF)' empty, then set 'Monthly spending cap' to this month's spend plus CHF 0.02; afterwards raise it back."},
}
for _id,_d in NEW.items():
    for _k,_v in _d.items():
        assert len(_v.split()) <= 35, (_id,_k,len(_v.split()))
done = set()
for f in ("items-0", "items-1", "items-2"):
    path = os.path.join(P, "owner", f + ".json")
    data = json.load(open(path))
    for row in data:
        if row["id"] in NEW:
            for k, v in NEW[row["id"]].items():
                assert row[k] != v, (row["id"], k)
                assert len(v.split()) <= 35, (row["id"], k, len(v.split()))
                row[k] = v
            done.add(row["id"])
    with open(path, "w") as fh:
        json.dump(data, fh, indent=1, ensure_ascii=False)
        fh.write("\n")
assert done == set(NEW), set(NEW) - done

# ---------- plan.v4.json ----------
pp = os.path.join(P, "plan.v4.json")
p = json.load(open(pp))
I = {i["id"]: i for i in p["items"]}

def rep(obj, key, old, new):
    assert obj[key].count(old) == 1, (key, old[:60], obj[key].count(old))
    obj[key] = obj[key].replace(old, new)

rep(I["R0-08"], "method", "above the app-driven runs' planned USD 34 (R1, R2, R3b, R4, R5c)",
    "above the app-driven runs' planned about USD 32 (R1, R2, R3b, R4, R5c, with their retry allowances; totals.risks)")
rep(I["R0-08"], "method", "that log line and the no-wake rule are expected, not findings:",
    "the no-wake rule is expected, and so is that log line until the fix build (it is R0-16's known finding; after R0-17 the fixed 80% behaviour applies), not new findings:")
rep(p, "documents_note", "plan.v4.md is generated from this file by gen_v4_md.py",
    "plan.v4.md is generated from plan.v4.json by gen_v4_md.py")

ibo = p["windows"]["items_by_option"]
row = [r for r in ibo if r["item"] == "R6-W16"][0]
assert row["title"].startswith("A task budget and the monthly cap")
row["title"] = "A task's own budget stopping work midway, looked at in the Windows window and its notifications (the monthly-cap part is R6-W16b)"
row = [r for r in ibo if r["item"] == "R6-W17"][0]
assert row["C"] == "yes"
row["C"] = "yes, only with Q4"
assert not any(r["item"] == "R6-22" for r in ibo)
idx = [n for n, r in enumerate(ibo) if r["item"] == "R6-20"][0]
ibo.insert(idx + 1, {"item": "R6-22", "source": "X-10", "title": "Two people working together: the Linux app and the Windows app on forerunner-sandbox (optional)",
                     "A": "yes, only with Q3", "C": "yes, only with Q3", "B": "excluded (hard rules)"})

p["verification"]["v4_owner_check"] = {
    "date": "2026-12-20",
    "applied": [
        {"item": "R0-08", "field": "method", "change": "planned in-app spend USD 34 -> about USD 32 (the run figures R1+R2+R3b+R4+R5c = 32.44, as totals.risks says); the 80% log line is 'expected' only until the fix build (R0-16)", "why": "stale v3 figure; the line contradicted R0-16"},
        {"item": "PLAN", "field": "documents_note", "change": "'from this file' -> 'from plan.v4.json'", "why": "the md copies the note, where 'this file' read as the md itself"},
        {"item": "R6-W16", "field": "windows.items_by_option title", "change": "task-budget part only; the monthly-cap part is R6-W16b", "why": "the row still carried the source W-16 title with both parts"},
        {"item": "R6-W17", "field": "windows.items_by_option C", "change": "'yes' -> 'yes, only with Q4'", "why": "the subscription walk needs Q4 on either route"},
        {"item": "R6-22", "field": "windows.items_by_option", "change": "row added (A and C only with Q3)", "why": "R6-22 is an R6 item (Linux and Windows) and was missing from the Windows table"},
    ],
}
with open(pp, "w") as fh:
    json.dump(p, fh, indent=1, ensure_ascii=False)
    fh.write("\n")
print("ok")
