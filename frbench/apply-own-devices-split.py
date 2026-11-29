#!/usr/bin/env python3
"""Apply the checked split of the W8e area w8-own-devices to the wave 8 plan files.

Reads  /tmp/frbench/w8-own-devices-split.json (the checked split; never written)
Edits  /tmp/frbench/wave8-plan.json and /tmp/frbench/phaseE.json in place
       (back-ups: *.bak-split, made before this run).

Edit groups, in order:
  1. areas (both files): insert w8-start-money before w8-own-devices, replace w8-own-devices
     by the split's object.
  2. phaseE.json triage: area -> w8-start-money for w8-start-money's items; moved_problem_edits
     on the triage item text.
  3. other_area_edits: the named field of the named area in both files, and the matching
     phaseE.json triage item text.
  4. shared_files_amendments: wave8-plan.json shared_files and phaseE.json shared_files_wave8;
     14 replaced by exact old text, 3 appended at [37], [38], [39].
  5. record_edits: each one by its 'record' and 'op' text.
  6. sub_runs[name=W8e].keys = sub_run_order.

Every old text must match exactly once in its target. A text that does not match, and is not
already in its new form, is not guessed at: it is listed under SKIPPED with the reason, and the
target is left as it is. Idempotent: an edit already in its new form counts as 'already' and
changes nothing; a second run reports zero changes and writes nothing.
"""
import collections
import json
import os
import re
import sys

SPLIT = "/tmp/frbench/w8-own-devices-split.json"
# APPLY_PLAN / APPLY_PHASE only for a dry run on copies; the defaults are the real files.
PLAN = os.environ.get("APPLY_PLAN", "/tmp/frbench/wave8-plan.json")
PHASE = os.environ.get("APPLY_PHASE", "/tmp/frbench/phaseE.json")


def load(path):
    with open(path, encoding="utf-8") as f:
        raw = f.read()
    return raw, json.loads(raw)


def dump(obj):
    # The plan files' own format: indent 1, UTF-8 as is, no trailing newline.
    return json.dumps(obj, indent=1, ensure_ascii=False)


_, split = load(SPLIT)
plan_raw, plan = load(PLAN)
ph_raw, ph = load(PHASE)
assert dump(plan) == plan_raw and dump(ph) == ph_raw, "plan files are not in the expected JSON format"

changes = collections.Counter()      # group -> number of changes made in this run
already = collections.Counter()      # group -> number of edits found already applied
skipped = []                         # {"edit": ..., "why": ...}
checks = []                          # consistency checks that failed (no change made for them)


def skip(group, where, why):
    skipped.append({"edit": f"[{group}] {where}", "why": why})


# ------------------------------------------------------------------ helpers
def sub_once(group, where, text, old, new):
    """Replace old by new in text when old occurs exactly once and new not yet.

    Returns the (possibly) new text. Already applied: new occurs once and old occurs only as
    much as new itself contains it."""
    if not isinstance(text, str):
        skip(group, where, f"target is not a string ({type(text).__name__})")
        return text
    c_old, c_new = text.count(old), text.count(new)
    if c_old == 1 and c_new == 0:
        changes[group] += 1
        return text.replace(old, new, 1)
    if c_new == 1 and c_old == new.count(old):
        already[group] += 1
        return text
    skip(group, where, f"old text occurs {c_old} times and new text {c_new} times in the target "
                       f"(need old exactly once, or new once when already applied); old starts {old[:80]!r}")
    return text


def append_once(group, where, text, new):
    if not isinstance(text, str):
        skip(group, where, "target is not a string")
        return text
    if text.endswith(new):
        already[group] += 1
        return text
    if new in text:
        skip(group, where, "the text to append is already in the target but not at its end")
        return text
    changes[group] += 1
    return text + new


def set_list(group, where, container, key, old, new):
    cur = container[key]
    if cur == new:
        already[group] += 1
    elif cur == old:
        container[key] = list(new)
        changes[group] += 1
    else:
        skip(group, where, f"current value is neither the old nor the new list: {cur!r}")


def problem_id(pr):
    m = re.match(r"\[[^\]]*\]\s*([A-Za-z0-9-]+)", pr)
    return m.group(1) if m else None


def area_index(doc, key):
    idx = [i for i, a in enumerate(doc["areas"]) if a.get("key") == key]
    return idx


def one_area(doc, key, group, where):
    idx = area_index(doc, key)
    if len(idx) != 1:
        skip(group, where, f"{len(idx)} areas with key {key}")
        return None
    return doc["areas"][idx[0]]


def triage_by_n(n, area=None):
    return [t for t in ph["triage"] if str(t.get("n")) == n and (area is None or t.get("area") == area)]


def triage_outside(areas, triage, keys):
    """Triage ids (per area) whose item text is not inside any problem of their area."""
    am = {a["key"]: a for a in areas}
    out = set()
    for t in triage:
        k = t.get("area")
        if k in keys and k in am and not any(t["item"] in pr for pr in am[k]["problems"]):
            out.add(str(t["n"]))
    return out


SM, OD = split["areas"]
assert SM["key"] == "w8-start-money" and OD["key"] == "w8-own-devices", "split areas not in the expected order"
DOCS = (("wave8-plan.json", plan), ("phaseE.json", ph))
BASE_OUTSIDE = triage_outside(ph["areas"], ph["triage"], set(split["sub_run_order"]))

# ------------------------------------------------------------------ 1. areas (both files)
G = "1 areas"
for fname, doc in DOCS:
    areas = doc["areas"]
    i_od = area_index(doc, "w8-own-devices")
    i_sm = area_index(doc, "w8-start-money")
    if len(i_od) != 1 or len(i_sm) > 1:
        skip(G, f"{fname} areas", f"{len(i_od)} w8-own-devices and {len(i_sm)} w8-start-money areas")
        continue
    i_od = i_od[0]
    if i_sm:
        i_sm = i_sm[0]
        if i_sm == i_od - 1 and areas[i_sm] == SM and areas[i_od] == OD:
            already[G] += 1
        else:
            skip(G, f"{fname} areas", "w8-start-money already present but not as the split's object "
                                      "directly before the split's w8-own-devices")
        continue
    areas[i_od:i_od + 1] = [SM, OD]
    changes[G] += 1

# ------------------------------------------------------------------ 2. triage: area and moved_problem_edits
G = "2 triage area + moved_problem_edits"
for n in SM["items"]:
    ts = triage_by_n(n)
    if len(ts) != 1:
        skip(G, f"phaseE.json triage[n={n}].area", f"{len(ts)} triage entries with n == {n!r}")
        continue
    t = ts[0]
    if t.get("area") == "w8-start-money":
        already[G] += 1
    elif t.get("area") == "w8-own-devices":
        t["area"] = "w8-start-money"
        changes[G] += 1
    else:
        skip(G, f"phaseE.json triage[n={n}].area", f"area is {t.get('area')!r}, not w8-own-devices")

for e in split["moved_problem_edits"]:
    ts = triage_by_n(e["id"])
    where = f"phaseE.json triage[n={e['id']}].item"
    if len(ts) != 1:
        skip(G, where, f"{len(ts)} triage entries with n == {e['id']!r}")
        continue
    ts[0]["item"] = sub_once(G, where, ts[0]["item"], e["old"], e["new"])

# ------------------------------------------------------------------ 3. other_area_edits
G = "3 other_area_edits"
for e in split["other_area_edits"]:
    for fname, doc in DOCS:
        where = f"{fname} areas[key={e['area']}].{e['field']}" + (f"[{e['id']}]" if e.get("id") else "")
        a = one_area(doc, e["area"], G, where)
        if a is None:
            continue
        m = re.fullmatch(r"(\w+)\[(\d+)\]", e["field"])
        if m:
            fld, ix = m.group(1), int(m.group(2))
            if fld not in a or not isinstance(a[fld], list) or ix >= len(a[fld]):
                skip(G, where, "no such field or index")
                continue
            a[fld][ix] = sub_once(G, where, a[fld][ix], e["old"], e["new"])
        elif e["field"] not in a:
            skip(G, where, "no such field")
        elif isinstance(a[e["field"]], str):
            a[e["field"]] = sub_once(G, where, a[e["field"]], e["old"], e["new"])
        elif isinstance(a[e["field"]], list) and e.get("id"):
            lst = a[e["field"]]
            ix = [i for i, pr in enumerate(lst) if problem_id(pr) == e["id"]]
            if len(ix) != 1:
                skip(G, where, f"{len(ix)} entries for id {e['id']}")
                continue
            lst[ix[0]] = sub_once(G, where, lst[ix[0]], e["old"], e["new"])
        else:
            skip(G, where, "list field without an id to pick the entry")
    if e.get("id"):
        where = f"phaseE.json triage[n={e['id']}, area={e['area']}].item"
        ts = triage_by_n(e["id"], e["area"])
        if len(ts) != 1:
            skip(G, where, f"{len(ts)} triage entries")
            continue
        ts[0]["item"] = sub_once(G, where, ts[0]["item"], e["old"], e["new"])

# ------------------------------------------------------------------ 4. shared_files_amendments
G = "4 shared_files"
NEW_AT = {}
for e in split["shared_files_amendments"]:
    m = re.match(r"shared_files\[(\d+)\]( \(new\))?$", e["rule"])
    assert m, e["rule"]
    if m.group(2):
        NEW_AT[int(m.group(1))] = e["new"]
assert sorted(NEW_AT) == [37, 38, 39], NEW_AT

for fname, key, doc in (("wave8-plan.json", "shared_files", plan), ("phaseE.json", "shared_files_wave8", ph)):
    lst = doc[key]
    for e in split["shared_files_amendments"]:
        if e["old"] is None:
            continue
        ix = int(re.match(r"shared_files\[(\d+)\]", e["rule"]).group(1))
        where = f"{fname} {key}[{ix}]"
        occ = [(i, s.count(e["old"])) for i, s in enumerate(lst) if e["old"] in s]
        tot_old = sum(c for _, c in occ)
        tot_new = sum(s.count(e["new"]) for s in lst)
        if tot_old == 1 and tot_new == 0 and occ[0][0] == ix:
            lst[ix] = lst[ix].replace(e["old"], e["new"], 1)
            changes[G] += 1
        elif tot_new == 1 and ix < len(lst) and e["new"] in lst[ix] and tot_old == e["new"].count(e["old"]):
            already[G] += 1
        else:
            skip(G, where, f"old text occurs {tot_old} times (entries {[i for i, _ in occ]}), new text "
                           f"{tot_new} times; need old once at [{ix}]")
    news = [NEW_AT[37], NEW_AT[38], NEW_AT[39]]
    where = f"{fname} {key}[37..39] (new)"
    present = [sum(s == n for s in lst) for n in news]
    if len(lst) == 40 and lst[37:40] == news:
        already[G] += 3
    elif len(lst) == 37 and present == [0, 0, 0]:
        lst.extend(news)
        assert lst[37] == news[0] and lst[38] == news[1] and lst[39] == news[2]
        changes[G] += 3
    else:
        skip(G, where, f"list has {len(lst)} rules and the new rules occur {present} times; "
                       f"they must land at 37, 38, 39")

# ------------------------------------------------------------------ 5. record_edits
G = "5 record_edits"
S = plan["summary"]
PC = plan["plan_check"]


def sub_run(name):
    r = [s for s in plan["sub_runs"] if s.get("name") == name]
    return r[0] if len(r) == 1 else None


def decision_index(did):
    return [i for i, d in enumerate(plan["decisions"]) if d.startswith(did + " ")]


def contiguous_index(lst, sub):
    hits = [i for i in range(len(lst) - len(sub) + 1) if lst[i:i + len(sub)] == sub]
    return hits


handled_elsewhere = []
for k, e in enumerate(split["record_edits"]):
    rec, op = e["record"], e.get("op", "")
    where = f"record_edits[{k}] {rec}"
    m_dec = re.fullmatch(r"wave8-plan\.json decisions\[(D-W8-\d+)\]", rec)

    if rec == "wave8-plan.json summary.areas":
        ents = S["areas"]
        new = e["new"]
        i_od = [i for i, a in enumerate(ents) if a.get("key") == "w8-own-devices"]
        i_sm = [i for i, a in enumerate(ents) if a.get("key") == "w8-start-money"]
        hits = contiguous_index(ents, new)
        if len(hits) == 1 and len(i_od) == 1 and len(i_sm) == 1:
            already[G] += 1
        elif len(i_od) == 1 and not i_sm:
            old = ents[i_od[0]]
            parts = ("items", "major", "minor", "words", "blocker")
            if any(old[p] != sum(n[p] for n in new) for p in parts):
                skip(G, where, f"the two new entries do not add up to the old entry {old}")
                continue
            if new[0] and (new[0]["items"], new[1]["items"]) != (SM["counts"]["items"], OD["counts"]["items"]):
                skip(G, where, "new entries' items differ from the areas' counts fields")
                continue
            ents[i_od[0]:i_od[0] + 1] = [dict(x) for x in new]
            changes[G] += 1
        else:
            skip(G, where, f"{len(i_od)} w8-own-devices and {len(i_sm)} w8-start-money entries, not in the new form")

    elif re.fullmatch(r"wave8-plan\.json summary\.sub_runs\[\d+\]", rec):
        ix = int(re.search(r"\[(\d+)\]", rec).group(1))
        lst = S["sub_runs"]
        if sum(s.count(e["old"]) for s in lst) > 1:
            skip(G, where, "old text occurs in more than one entry")
            continue
        lst[ix] = sub_once(G, where, lst[ix], e["old"], e["new"])

    elif rec == "wave8-plan.json summary.never_cut":
        lst = S["never_cut"]
        old, new = e["old"], e["new"]
        only_new = [x for x in new if x not in old]
        h_old, h_new = contiguous_index(lst, old), contiguous_index(lst, new)
        if len(h_new) == 1 and not any(x in lst for x in old if x not in new):
            already[G] += 1
        elif len(h_old) == 1 and not any(x in lst for x in only_new):
            i = h_old[0]
            lst[i:i + len(old)] = list(new)
            changes[G] += 1
        else:
            skip(G, where, f"the five old entries are found {len(h_old)} times as one block, the new block {len(h_new)} times")

    elif rec == "wave8-plan.json summary.leftovers_routing and plan_check.leftovers.by_destination":
        (ok, ov), = e["old"].items()
        for label, d, setter in (("summary.leftovers_routing", S["leftovers_routing"],
                                  lambda v: S.__setitem__("leftovers_routing", v)),
                                 ("plan_check.leftovers.by_destination", PC["leftovers"]["by_destination"],
                                  lambda v: PC["leftovers"].__setitem__("by_destination", v))):
            keys = list(d)
            new_keys = list(e["new"])
            if all(d.get(nk) == nv for nk, nv in e["new"].items()) and \
                    keys.index(new_keys[0]) + 1 == keys.index(new_keys[1]):
                already[G] += 1
            elif d.get(ok) == ov and not any(nk in d for nk in new_keys if nk != ok):
                out = {}
                for kk, vv in d.items():
                    if kk == ok:
                        out.update(e["new"])
                    else:
                        out[kk] = vv
                setter(out)
                changes[G] += 1
            else:
                skip(G, f"{where} ({label})", f"{ok} is {d.get(ok)!r}, not {ov}, and the new keys are not in place")

    elif rec == "wave8-plan.json summary.new_adrs_planned":
        if "0123 (w8-own-devices)" in S["new_adrs_planned"]:
            already[G] += 1       # unchanged by design; verified
        else:
            skip(G, where, "'0123 (w8-own-devices)' is not in summary.new_adrs_planned")

    elif rec == "wave8-plan.json summary.revision" and op == "append":
        S["revision"] = append_once(G, where, S["revision"], e["new"])

    elif rec == "wave8-plan.json sub_runs[name=W8e].keys":
        sr = sub_run("W8e")
        if sr is None:
            skip(G, where, "no single sub-run W8e")
            continue
        set_list(G, where, sr, "keys", e["old"], e["new"])

    elif rec == "wave8-plan.json sub_runs[name=W8e].note" and op == "append":
        sr = sub_run("W8e")
        if sr is None:
            skip(G, where, "no single sub-run W8e")
            continue
        sr["note"] = append_once(G, where, sr["note"], e["new"])

    elif rec == "wave8-plan.json merge_order":
        set_list(G, where, plan, "merge_order", e["old"], e["new"])

    elif m_dec:
        ix = decision_index(m_dec.group(1))
        if len(ix) != 1:
            skip(G, where, f"{len(ix)} decisions start with {m_dec.group(1)}")
            continue
        plan["decisions"][ix[0]] = sub_once(G, where, plan["decisions"][ix[0]], e["old"], e["new"])

    elif rec == "wave8-plan.json decisions" and op.startswith("append after D-W8-45"):
        D = plan["decisions"]
        i45 = decision_index("D-W8-45")
        new_id = e["new"].split(" ", 1)[0]
        i_new = decision_index(new_id)
        if len(i45) != 1:
            skip(G, where, f"{len(i45)} decisions D-W8-45")
        elif i_new == [i45[0] + 1] and D[i45[0] + 1] == e["new"]:
            already[G] += 1
        elif i_new:
            skip(G, where, f"a decision {new_id} already exists but is not the new text after D-W8-45")
        else:
            D.insert(i45[0] + 1, e["new"])
            changes[G] += 1

    elif rec == "wave8-plan.json plan_check.deviations[2]":
        PC["deviations"][2] = sub_once(G, where, PC["deviations"][2], e["old"], e["new"])

    elif rec == "wave8-plan.json plan_check.leftovers.never_cut.L4i-left-1":
        nc = PC["leftovers"]["never_cut"]
        nc["L4i-left-1"] = sub_once(G, where, nc["L4i-left-1"], e["old"], e["new"])

    elif rec == "wave8-plan.json plan_check.left_out_on_purpose[13].why":
        lo = PC["left_out_on_purpose"][13]
        lo["why"] = sub_once(G, where, lo["why"], e["old"], e["new"])

    elif rec == "wave8-plan.json plan_check.brief_section_9.rules[0], [2] and [3].in_acceptance_of":
        rules = PC["brief_section_9"]["rules"]
        expect = {0: "failing test first", 2: "no money on GitHub", 3: "words by design section 5"}
        for ix, prefix in expect.items():
            w = f"{where} (rules[{ix}])"
            if not rules[ix]["rule"].startswith(prefix):
                skip(G, w, f"rules[{ix}] is {rules[ix]['rule'][:60]!r}, not the {prefix!r} rule")
                continue
            lst = rules[ix]["in_acceptance_of"]
            if lst.count("w8-own-devices") != 1:
                skip(G, w, f"w8-own-devices occurs {lst.count('w8-own-devices')} times")
            elif "w8-start-money" in lst:
                if lst.count("w8-start-money") == 1 and lst.index("w8-start-money") + 1 == lst.index("w8-own-devices"):
                    already[G] += 1
                else:
                    skip(G, w, "w8-start-money present but not directly before w8-own-devices")
            else:
                lst.insert(lst.index("w8-own-devices"), "w8-start-money")
                changes[G] += 1

    elif rec == "wave8-plan.json plan_check.brief_section_9.notes" and op == "insert after notes[3]":
        notes = PC["brief_section_9"]["notes"]
        if notes.count(e["new"]) == 1 and notes.index(e["new"]) == 4:
            already[G] += 1
        elif e["new"] in notes:
            skip(G, where, "the note is already present but not at notes[4]")
        elif not notes[3].startswith("w8-own-devices carries failing-test-first"):
            skip(G, where, f"notes[3] is not w8-own-devices' note: {notes[3][:60]!r}")
        else:
            notes.insert(4, e["new"])
            changes[G] += 1

    elif re.fullmatch(r"wave8-plan\.json leftovers_routing\[id in .*\]\.to", rec):
        inner = re.search(r"\[id in (.*)\]", rec).group(1)
        parts = [p.strip() for p in inner.split(",")]
        base = parts[0]
        prefix = base.rsplit("-", 1)[0]
        ids = [base] + [prefix + p for p in parts[1:]]
        for lid in ids:
            w = f"{where} ({lid})"
            ents = [x for x in plan["leftovers_routing"] if x.get("id") == lid]
            if len(ents) != 1:
                skip(G, w, f"{len(ents)} leftovers_routing entries")
            elif ents[0].get("to") == e["new"]:
                already[G] += 1
            elif ents[0].get("to") == e["old"]:
                ents[0]["to"] = e["new"]
                changes[G] += 1
            else:
                skip(G, w, f"to is {ents[0].get('to')!r}")

    elif rec == "unchanged on purpose":
        already[G] += 1            # nothing to change by design

    elif rec == "phaseE.json areas":
        handled_elsewhere.append(f"record_edits[{k}] -> group 1")
    elif rec == "phaseE.json triage[].area":
        ids = re.findall(r"(?:L4i|W8b|W8c)-left-\d+", op.split(";")[0])
        if ids != SM["items"]:
            skip(G, where, f"the op's id list {ids} differs from w8-start-money's items")
        handled_elsewhere.append(f"record_edits[{k}] -> group 2")
    elif rec == "wave8-plan.json shared_files and phaseE.json shared_files_wave8":
        handled_elsewhere.append(f"record_edits[{k}] -> group 4")
    else:
        skip(G, where, "record not recognised; not applied")

# ------------------------------------------------------------------ 6. sub_runs W8e keys = sub_run_order
G = "6 W8e keys"
sr = sub_run("W8e")
if sr is None:
    skip(G, "wave8-plan.json sub_runs[name=W8e].keys", "no single sub-run W8e")
elif sr["keys"] == split["sub_run_order"]:
    already[G] += 1
else:
    sr["keys"] = list(split["sub_run_order"])
    changes[G] += 1

# ------------------------------------------------------------------ consistency checks (no changes)
W8E = split["sub_run_order"]
pa = {a["key"]: a for a in plan["areas"]}
qa = {a["key"]: a for a in ph["areas"]}
for key in pa:
    if key.startswith("w8-") and pa[key] != qa.get(key):
        checks.append(f"area {key} differs between wave8-plan.json and phaseE.json")
order = [a["key"] for a in plan["areas"] if a["key"] in W8E]
if order != W8E:
    checks.append(f"wave8-plan.json areas order of W8e keys {order} != sub_run_order")
order = [a["key"] for a in ph["areas"] if a["key"] in W8E]
if order != W8E:
    checks.append(f"phaseE.json areas order of W8e keys {order} != sub_run_order")
for e in split["moved_problem_edits"]:
    for fname, doc in DOCS:
        for a in doc["areas"]:
            if a["key"] not in ("w8-start-money", "w8-own-devices"):
                continue
            for pr in a["problems"]:
                if problem_id(pr) == e["id"] and (pr.count(e["new"]) != 1 or (e["old"] in pr and e["old"] not in e["new"])):
                    checks.append(f"{fname} {a['key']} problem {e['id']} lacks the moved edit")
tri_area = collections.defaultdict(list)
for t in ph["triage"]:
    if t.get("area") in W8E:
        tri_area[t["area"]].append(t)
for n in sorted(triage_outside(ph["areas"], ph["triage"], set(W8E)) - BASE_OUTSIDE):
    checks.append(f"triage {n}: item text no longer inside any problem of its W8e area")
if plan["shared_files"] != ph["shared_files_wave8"]:
    checks.append("shared_files and shared_files_wave8 differ")
by_dest = collections.Counter(x["to"] for x in plan["leftovers_routing"])
if dict(by_dest) != PC["leftovers"]["by_destination"] or dict(by_dest) != S["leftovers_routing"]:
    checks.append(f"leftovers_routing 'to' counts {dict(by_dest)} differ from by_destination")
if sum(a["items"] for a in S["areas"]) != S["items_total"]:
    checks.append(f"summary.areas items sum {sum(a['items'] for a in S['areas'])} != items_total {S['items_total']}")
if plan["merge_order"][-len(W8E):] != W8E:
    checks.append("merge_order does not end with the W8e keys")
if sub_run("W8e") and sub_run("W8e")["keys"] != W8E:
    checks.append("sub_runs W8e keys != sub_run_order")

# ------------------------------------------------------------------ write (only when changed)
written = []
for path, raw, doc in ((PLAN, plan_raw, plan), (PHASE, ph_raw, ph)):
    out = dump(doc)
    if out != raw:
        tmp = path + ".tmp-apply"
        with open(tmp, "w", encoding="utf-8") as f:
            f.write(out)
        os.replace(tmp, path)
        written.append(path)

# ------------------------------------------------------------------ report
def never_cut_of(a):
    n = 0
    for pr in a["problems"]:
        m = re.match(r"\[([^\]]*)\]", pr)
        if m and "never cut" in m.group(1):
            n += 1
    return n


total = sum(changes.values())
print("CHANGES THIS RUN:", total)
for g in sorted(set(changes) | set(already)):
    print(f"  {g}: {changes[g]} changed, {already[g]} already applied")
print("RECORD EDITS HANDLED IN OTHER GROUPS:", "; ".join(handled_elsewhere))
print("FILES WRITTEN:", written or "none")
print("SKIPPED:", len(skipped))
for s in skipped:
    print("  -", s["edit"], "::", s["why"])
print("CONSISTENCY CHECKS FAILED:", len(checks))
for c in checks:
    print("  -", c)

counts = {"W8e_keys": sub_run("W8e")["keys"] if sub_run("W8e") else None, "areas": {}, "triage": {},
          "never_cut": {}, "summary_never_cut": {}, "summary_areas": {}}
for fname, doc in DOCS:
    am = {a["key"]: a for a in doc["areas"]}
    counts["areas"][fname] = {k: {"problems": len(am[k]["problems"]), "items": len(am[k]["items"]),
                                  "counts": am[k].get("counts")} for k in W8E if k in am}
for k in W8E:
    counts["triage"][k] = len(tri_area[k])
    counts["never_cut"][k] = never_cut_of(pa[k]) if k in pa else None
    counts["summary_never_cut"][k] = sum(1 for x in S["never_cut"] if x.startswith(k + ": "))
for a in S["areas"]:
    if a["key"] in W8E:
        counts["summary_areas"][a["key"]] = a["items"]
counts["shared_files_len"] = {"wave8-plan.json shared_files": len(plan["shared_files"]),
                              "phaseE.json shared_files_wave8": len(ph["shared_files_wave8"])}
counts["areas_total"] = {"wave8-plan.json": len(plan["areas"]), "phaseE.json": len(ph["areas"])}
counts["merge_order"] = plan["merge_order"]
counts["summary_sub_runs_W8e"] = S["sub_runs"][4]
counts["summary_never_cut_len"] = len(S["never_cut"])
counts["decisions_len"] = len(plan["decisions"])
counts["leftovers_by_destination"] = {k: PC["leftovers"]["by_destination"].get(k)
                                      for k in ("w8-start-money", "w8-own-devices")}
print("COUNTS:")
print(json.dumps(counts, indent=1, ensure_ascii=False))
print("REPORT_JSON " + json.dumps({"changes": total, "by_group": dict(changes), "already": dict(already),
                                   "skipped": skipped, "checks_failed": checks, "written": written,
                                   "counts": counts}, ensure_ascii=False))
sys.exit(1 if checks else 0)
