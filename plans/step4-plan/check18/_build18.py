"""Builds check18/fix18.py from fix17.py's blocks and this round's parts (scratch helper; run with python3 -I)."""
import os

HERE = os.path.dirname(os.path.abspath(__file__))
P = os.path.dirname(HERE)
with open(os.path.join(P, "check17", "fix17.py"), encoding="utf-8") as f:
    F17 = f.read().split("\n")


def lines(a, b):
    """fix17's lines a..b (1-based, inclusive) as one string."""
    return "\n".join(F17[a - 1:b]) + "\n"


def part(name):
    with open(os.path.join(HERE, "_parts", name), encoding="utf-8") as f:
        return f.read()


def sub(text, old, new, n=1):
    assert text.count(old) == n, (old[:100], text.count(old))
    return text.replace(old, new)


# ---- header: imports, paths, backup check, loading, indexes ----
assert F17[41] == "import os" and F17[137].startswith("written = []"), (F17[41], F17[137])
head = lines(42, 138)
head = sub(head, 'B = os.path.join(P, "check17", "backup")', 'B = os.path.join(P, "check18", "backup")')
a = head.index("BACKUP_MD5 = {")
b = head.index("}\n", a) + 2
head = head[:a] + '''BACKUP_MD5 = {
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
''' + head[b:]
head = sub(head, 'UNCHANGED_OWNER = {"plain-questions.json": json.dumps(pq, ensure_ascii=False), "plain-runs.json": json.dumps(pr, ensure_ascii=False),\n'
                 '                   "plain-cut-order.json": json.dumps(cut_plain, ensure_ascii=False)}\n',
           'UNCHANGED_OWNER = {"plain-cut-order.json": json.dumps(cut_plain, ensure_ascii=False)}\n')

# ---- helpers ----
assert F17[138] == "" and F17[225].startswith("    return re.sub"), (F17[138], F17[225])
helpers = lines(139, 227)

# ---- constants of the earlier rounds (fix17's 294-555), adapted ----
assert F17[293].startswith("TOKEN_B = ") and F17[554] == "]", (F17[293], F17[554])
consts = lines(294, 555)
consts = sub(consts, 'HOURS_RUNS_NEW, HOURS_NEW = 44.75, 59.25  # no hours change this round (L1 reorders; L4 adds a free step)',
             'HOURS_RUNS_NEW, HOURS_NEW = 44.75, 59.25  # no hours change this round (check 18: only free steps are added)')
consts = sub(consts, 'assert NO_WAITS == NO["waits"] and NO_ANYWAY == NO["runs_anyway"], "if_no\'s lists are not check 14\'s rule"',
             'assert NO_WAITS == NO["waits"] and sorted(NO_ANYWAY) == sorted(NO["runs_anyway"]) \\\n'
             '    and len(NO_ANYWAY) == len(NO["runs_anyway"]), "if_no\'s lists are not check 14\'s rule"\n'
             '# check 18: if_no.runs_anyway keeps the R6 order it had before check 17 moved R6-W16b (same members)')
consts = sub(consts, 'assert ROW80_BEFORE == ("tested", ["R0-16", "R2-04"], True, "Linux and Windows", "Money and limits")',
             'assert ROW80_BEFORE == ("tested", ["R0-16", "R2-04", "R6-W16b"], True, "Linux and Windows", "Money and limits")')

# ---- check 17's constants (fix17's definitions, read back here so that its checks can run) ----
RANGES17 = [(243, 245), (560, 563), (613, 615), (639, 642), (659, 661), (688, 691), (693, 713), (715, 717), (726, 729),
            (736, 737), (746, 749), (752, 755), (772, 780), (788, 789), (797, 801), (807, 817), (823, 826), (828, 836),
            (839, 841), (847, 852), (857, 860), (870, 877), (909, 911), (937, 940), (947, 947), (963, 967), (973, 975),
            (992, 1016)]
c17 = ["\n# =====================================================================================================================\n"
       "# check 17's constants, as fix17.py defined them (its checks below read them); each is checked against the state\n"
       "# =====================================================================================================================\n"]
for a_, b_ in RANGES17:
    blk = lines(a_, b_)
    for ln in blk.split("\n"):
        assert not ln.startswith(("rep(", "setv(", "setl(", "repl(", "log(", "page_rep(", "for ", "    setv(")), (a_, ln)
    c17.append(blk)
c17.append('''R6_ORDER_NEW = list(R6_ORDER_NOW)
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
''')
c17 = "".join(c17)

# ---- recompute (fix17's 1086-1330) ----
assert F17[1085].startswith("# ====") and F17[1328].startswith("    \"still 'tested'"), (F17[1085], F17[1328])
recompute = lines(1086, 1329)
recompute = sub(recompute, "# recompute runs and totals (make_v4 formulas) and the texts that quote them: no cost changed this round",
                "# recompute runs and totals (make_v4 formulas) and the texts that quote them: no cost changed this round "
                "(check 18: the\n# new Starts, task adds and the cancel make no model call)")
recompute = sub(recompute, "assert changed_runs == {}, changed_runs  # L1 reorders R6 and L4 adds a free step: no run's figures change",
                "assert changed_runs == {}, changed_runs  # check 18: M1 and M2 add free steps only: no run's figures change")
recompute = sub(recompute, 'log("owner coverage.counts, coverage.by_area", "recomputed by the status rule: unchanged (the 80% row gains R6-W16b, "\n'
                           '    "still \'tested\' through R0-16 and R2-04; the R5c-16 row\'s how changes only)")',
                'log("owner coverage.counts, coverage.by_area", "recomputed by the status rule: unchanged (only the subscription "\n'
                '    "row\'s and the setup-assistant row\'s how change)")')

# ---- PARAS (fix17's 1416-1420) ----
assert F17[1415].startswith("# R2-06's and R2-07's paragraphs") and F17[1419].startswith("R206_WHERE"), (F17[1415], F17[1419])
paras = lines(1416, 1420)

# ---- the self-checks of the earlier rounds (fix17's 1421-2295), adapted ----
assert F17[1420].startswith("# ====") and F17[2294].startswith("assert v17_[\"totals\"]"), (F17[1420], F17[2294])
checks = lines(1421, 2295)
REPL = [
    ('assert list(p["verification"].keys())[-3:] == ["v4_fix15", "v4_fix16", "v4_fix17"]',
     'assert list(p["verification"].keys())[-3:] == ["v4_fix16", "v4_fix17", "v4_fix18"]'),
    ('assert Q["Q4"]["answer"] == KEEP["Q4.answer"] and PQ["Q4"]["answer"] == KEEP["owner Q4.answer"]',
     'assert Q["Q4"]["answer"] == KEEP["Q4.answer"] and PQ["Q4"]["answer"] == PQ4_ANSWER_NEW  # check 18, M10f'),
    ('assert json.dumps([f for f in pf if f["id"] not in ("R0-10", "R0-16")], ensure_ascii=False) == KEEP["plain-fixes other"]  # L7, accepted',
     'assert [(f["id"], f["title"], f["before"], f["hours"]) for f in pf] == KEEP["plain-fixes fixed"]  # check 18: only the whys change (M8)'),
    ('assert set(UNCHANGED_OWNER) == {"plain-questions.json", "plain-runs.json", "plain-cut-order.json"}',
     'assert set(UNCHANGED_OWNER) == {"plain-cut-order.json"}  # check 18: plain-questions and plain-runs change (M4, M6, M10)'),
    ('assert "fb_nc_yes" in page_src and ", if not yet run, waiting for the test profile\'s raise, apart from its Settings step." in page_src',
     'assert "fb_nc_yes" in page_src and ", if not yet run, waiting for the test profile\'s raise, apart from its Settings step\\"" in page_src \\\n'
     '    and "+ fb_nc_qtxt + \\".\\")" in page_src  # check 18, M10c'),
    ('assert "Going on with a fresh test profile would leave {NUMW" in page_src',
     'assert "Going on with the spare test profile would leave {NUMW" in page_src  # check 18, M10f'),
    ('assert FB["if_yes"]["plain"] == KEEP["if_yes.plain"] and not ID_RE.search(FB["if_yes"]["plain"])',
     'assert FB["if_yes"]["plain"] == IF_YES_PLAIN_NEW and not ID_RE.search(FB["if_yes"]["plain"])  # check 18, M10f'),
    ('assert ACCEPTED in m016_ and UL_START in m016_ and M016_CHOICE_NEW in m016_ and SUB_WORDS in m016_',
     'assert ACCEPTED18 in m016_ and UL_JOIN in m016_ and M016_CHOICE_NEW in m016_ and SUB_WORDS18 in m016_  # check 18, M8\n'
     'assert ACCEPTED not in m016_ and UL_START not in m016_ and SUB_WORDS not in m016_'),
    ('assert R016_SRC in I["R0-16"]["sources"] and R016_SRC_OLD not in I["R0-16"]["sources"] and ACCEPTED in I["R0-16"]["unsure"]',
     'assert R016_SRC18 in I["R0-16"]["sources"] and R016_SRC not in I["R0-16"]["sources"] \\\n'
     '    and R016_SRC_OLD not in I["R0-16"]["sources"] and ACCEPTED18 in I["R0-16"]["unsure"]  # check 18, M8'),
    ('assert "passed an independent review" in L["R0-16"]["how"] and "start nothing new" not in json.dumps(L["R0-16"])',
     'assert "done and accepted by an independent review" in L["R0-16"]["how"] and "start nothing new" not in json.dumps(L["R0-16"])'),
    ('assert CHOSEN in m205 and CHOSEN in I["R6-W16b"]["method"] and CHOSEN_OLD not in LIVE_JSON',
     'assert CHOSEN18 in m205 and CHOSEN18 in I["R6-W16b"]["method"] and CHOSEN_OLD not in LIVE_JSON and CHOSEN not in LIVE_JSON'),
    ('    for bad in ("under review", "being changed in the review", "not yet joined and still"):',
     '    for bad in ("under review", "being changed in the review", "not yet joined and still", "re-read at the join"):'),
    ('assert RUNS["R6"]["stops"][4] == R6_STOP_NEW and len(RUNS["R6"]["stops"]) == 5',
     'assert RUNS["R6"]["stops"][4] == R6_STOP18 and len(RUNS["R6"]["stops"]) == 5  # check 18, M6'),
    ('assert L["R6-W16b"]["how"].startswith("First paid check on Windows, in a new project") and words(L["R6-W16b"]["how"]) <= 35',
     'assert L["R6-W16b"]["how"].startswith("First paid check on Windows: new project") and words(L["R6-W16b"]["how"]) <= 35'),
    ('assert L["R6-W16b"]["pass"] == KEEP["R6-W16b pass"] and (L["R6-W16b"]["cost_usd"], L["R6-W16b"]["status"]) == (1.0, "draft")',
     'assert L["R6-W16b"]["pass"] == W16B_PASS18 and (L["R6-W16b"]["cost_usd"], L["R6-W16b"]["status"]) == (1.0, "draft")'),
    ('assert "second fresh Windows test profile carries on the paid Windows checks" in page_src',
     'assert "you type the key and the test token once more, in the second Windows test profile, and the " in page_src  # M6'),
    ('assert "Going on with a fresh test profile would leave these checks, if not yet run, " in page_src',
     'assert "Going on with the spare test profile (an empty one kept for this case) would leave these checks, if not yet run, " \\\n'
     '    in page_src  # check 18, M10f'),
    ('for x in ("R2-05", "R6-W16b"):\n    assert NO_80 in I[x]["bar"], x\nfor x in ("R2-05", "R2-06", "R6-W16b"):\n',
     'for x in ("R2-05",):\n    assert NO_80 in I[x]["bar"], x\nassert NO_80_W16B in I["R6-W16b"]["bar"]  # check 18, M2\n'
     'for x in ("R2-05", "R2-06"):\n'),
    ('assert "If these two money checks run on their own fresh profile (the expected way) and its raise fails" in page_src',
     'assert "If these two money checks run on the money-check profile, an empty one of their own (the expected way), and its " \\\n'
     '    "raise fails" in page_src  # check 18, M10f'),
    ('assert REV4_NEW in json.dumps(rev["changes"][4]) and REV_R016_WHY_NEW == REV_FIX["R0-16"]["why"]',
     'assert REV4_NEW18 in json.dumps(rev["changes"][4]) and REV_R016_WHY_NEW18 == REV_FIX["R0-16"]["why"]  # check 18, M8'),
    ('assert I["R0-10"]["method"].startswith(R010_STATUS) and I["R3a-02"]["method"].startswith(R3A_GATE)',
     'assert I["R0-10"]["method"].startswith(R010_STATUS18) and I["R3a-02"]["method"].startswith(R3A_GATE)  # check 18, M8'),
    ('assert list(p["verification"])[-1] == "v4_fix17" and list(v17_["decisions"]) == ["L%d" % k for k in range(1, 10)]',
     'assert list(p["verification"])[-2] == "v4_fix17" and list(v17_["decisions"]) == ["L%d" % k for k in range(1, 10)]'),
]
for old_, new_ in REPL:
    checks = sub(checks, old_, new_)

# ---- write the live files (fix17's 2296-2333), adapted ----
assert F17[2296].startswith("# ====") and F17[2332].startswith("                  \"written\""), (F17[2296], F17[2332])
tail = lines(2296, 2333)
tail = sub(tail, 'for name_ in ("owner/plain-questions.json", "owner/plain-runs.json", "owner/plain-cut-order.json"):',
           'for name_ in ("owner/plain-cut-order.json",):')

out = (part("a_doc.py") + "import hashlib\nimport json\n" + head + "\n" + helpers + part("c_start.py") + consts + c17 + part("f_edits.py") + "\n"
       + recompute + part("h_record.py") + paras + checks + part("j_checks.py") + "\n\n" + tail)
with open(os.path.join(HERE, "fix18.py"), "w", encoding="utf-8") as f:
    f.write(out)
print("wrote", os.path.join(HERE, "fix18.py"), len(out.split("\n")), "lines")
