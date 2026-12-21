# 9p. check 24's T1-T9 (plan, owner files and page)
v24 = plan["verification"].get("v4_fix24", {})
ok(list(plan["verification"])[-1] == "v4_fix24" and list(v24.get("decisions", {})) == [f"T{k}" for k in range(1, 10)]
   and all(v24.get(k) for k in ("t1_t2_t6_code", "t4_t5_code", "t8_code", "t9_code")) and v24.get("applied")
   and v24.get("totals", "").startswith("planned 44.65 (44.06 + 0.35 + 2 x 0.12), conditional 1.20"),
   "check 24: verification.v4_fix24 is recorded, last, with its code lists and totals")
ok(close(T["planned_usd"], 44.65) and close(T["conditional_usd"], 1.2) and close(T["retry_allowance_usd"], 5.0)
   and close(T["planned_plus_reserve_usd"], 65.85) and close(T["margin_usd"], 7.15)
   and close(T["margin_to_outer_bound_usd"], 28.95)
   and (RUNP["R6"]["usd"], RUNP["R6"]["stop_at_usd"]) == (7.15, 10.0),
   "T4, T5: planned 44.65 (44.06 + 0.35 + 2 x 0.12), conditional 1.20, retries 5.00, bar end 65.85, margins 7.15 and "
   "28.95; R6 USD 7.15 under its USD 10 stop")
run6_ = re.search(r'<details class="run" id="run-R6">(.*?)</summary>', H, re.S)
ok(run6_ is not None and "USD 6.90 planned" in run6_.group(1) and "+ USD 0.25 only with your yes" in run6_.group(1),
   "T5: run 10 (Windows) shows USD 6.90 planned plus USD 0.25 only with your yes (USD 7.15) on the page")
with open(os.path.join(P, "check24", "backup", "owner", "coverage.json")) as fh:  # check 24: fix23's output
    cov_b24 = json.load(fh)
ok(cov_b24["rows"] == cov["rows"] and cov_b24["counts"] == cov["counts"] and cov_b24["by_area"] == cov["by_area"],
   "check 24: T1-T9 change no coverage row, count or area total")
LIVE24 = json.dumps({k: v for k, v in plan.items() if k not in ("verification", "changes_after_review")},
                    ensure_ascii=False)
OWN24 = json.dumps([cov, list(lines.values()), pq, pr], ensure_ascii=False)


def strings24(o):
    if isinstance(o, str):
        yield o
    elif isinstance(o, dict):
        for v_ in o.values():
            yield from strings24(v_)
    elif isinstance(o, list):
        for v_ in o:
            yield from strings24(v_)


LIVE24_STR = list(strings24({k: v for k, v in plan.items() if k not in ("verification", "changes_after_review")}))
OWN24_STR = list(strings24([cov, list(lines.values()), pq, pr]))
# T1: the .claude before-record immediately before R6-W17, the after-record right after it; R6-W20 only names the step
w17m_ = I["R6-W17"]["method"]
ok("Before-record, taken immediately before this check starts (R6-W20 only names the step)" in w17m_
   and "After-record, taken right after this check ends" in w17m_
   and w17m_.index("Before-record, taken immediately before") < w17m_.index("After-record, taken right after")
   and ("R6-W17's records (check 24): R6-W20 only names this step for the owner's yes; the before-record is taken "
        "immediately before R6-W17 starts and the after-record right after it ends") in I["R6-W20"]["method"]
   and "R6-W20 records them" not in LIVE24 and "Before R6-W17 (check 23)" not in LIVE24,
   "T1: R6-W17 takes the .claude before-record immediately before it starts and the after-record right after; R6-W20 "
   "only names the step")
ok(sorted(i_["id"] for i_ in plan["items"] if "claude-before.txt" in json.dumps(i_, ensure_ascii=False))
   == ["R6-W17", "R7-03"], "T1: only R6-W17 (which takes it) and R7-03 (which reads it) name the before-record")
m703_, b703_ = I["R7-03"]["method"], I["R7-03"]["bar"]
ok("show the owner a list of every entry under %USERPROFILE%\\.claude that is new between them" in m703_
   and ("the .claude\\projects folder named after the test task's folder under C:\\FrTest, and the session files "
        "under it") in m703_
   and "remove those only with his yes in that same list, and nothing else" in m703_
   and "never put .claude.json back" in m703_
   and "the owner saw the list of new entries; only entries he agreed to are gone; every other entry is untouched" in b703_
   and "remove only the files and folders the subscription check added" not in m703_
   and "only the files and folders R6-W17 added are gone" not in b703_,
   "T1: R7-03 lists the new entries and removes nothing without the owner's yes; its bar says only agreed entries are gone")
# T2: no copy of .claude.json in C:\FrTest; the one copy is %USERPROFILE%\.claude.json.before-step4
for name_, strs_ in (("plan", LIVE24_STR), ("owner files", OWN24_STR), ("page", [TEXT_ALL])):
    for s_ in strs_:
        ok(not re.search(r"claude\.json\.before(?!-step4)", s_),
           f"T2: in the {name_}, the only copy of .claude.json is %USERPROFILE%\\.claude.json.before-step4")
        for path_ in re.findall(r"C:\\FrTest\\[^\s,;:)'\"]*", s_):
            ok("claude" not in path_.lower() or path_.rstrip(".") in ("C:\\FrTest\\logs\\claude-before.txt",
                                                                      "C:\\FrTest\\logs\\claude-after.txt"),
               f"T2: in the {name_}, no Claude Code file under C:\\FrTest but the two records ({path_})")
ok("%USERPROFILE%\\.claude.json.before-step4" in w17m_ and "which the session never opens, prints or sends" in w17m_
   and "No copy of .claude.json is kept in C:\\FrTest" in w17m_
   and "where the copy is (%USERPROFILE%\\.claude.json.before-step4); he deletes it when he has decided, or the "
       "session deletes it with his yes" in m703_
   and "the one copy of .claude.json stays outside it" in next(o_ for o_ in plan["windows"]["options"]
                                                               if o_["id"] == "A")["risks"],
   "T2: the record keeps only names, sizes and hashes in C:\\FrTest\\logs; R7-03 says where the copy is; route A's risk")
# T3: the page says he decides about .claude.json; every 'each has an undo' names the exception
DECIDE24_ = ("If .claude.json changed, I do not put the old one back, because your own Claude Code may have written to it "
             "too. At the end I show you what changed and where the copy I kept is, and you decide.")
EXCEPT24_ = "except .claude.json, which you decide about"
win_intro_ = re.search(r"<p>Nothing on your PC is connected to this session yet\.(.*?)</p>", H, re.S)
ok(DECIDE24_ in QBY["Q4"]["why"] and DECIDE24_ in QBY["Q9"]["list"][5] and TEXT_ALL.count(DECIDE24_) == 3
   and win_intro_ is not None and DECIDE24_ in html.unescape(win_intro_.group(1))
   and EXCEPT24_ in html.unescape(win_intro_.group(1)),
   "T3: question 4, question 9's line and the Windows intro say he decides about .claude.json, on the page too")
for name_, strs_ in (("plan", LIVE24_STR), ("owner files", OWN24_STR), ("page", [TEXT_ALL])):
    for s_ in strs_:
        for m_ in re.finditer(r"(?i)\beach has (?:an|its) undo\b", s_):
            ok(re.match(r"[^.;:]*?" + re.escape(EXCEPT24_), s_[m_.end():]) is not None,
               f"T3: in the {name_}, 'each has an undo' goes on '{EXCEPT24_}' ({s_[m_.start():m_.end() + 60]})")
ok(EXCEPT24_ in html.unescape(how_pass("R6-W20")[1]), "T3: R6-W20's pass line names the .claude.json exception")
# T4: R3b-08 always runs; its USD 0.35 is planned
ok(I["R3b-08"]["conditional"] == "" and not I["R3b-08"]["optional"] and I["R3b-08"]["never_cut"]
   and I["R3b-08"]["cost_usd"] == 0.35 and lines["R3b-08"]["cost_usd"] == 0.35
   and not I["R3b-08"]["feature"].startswith("Fallback")
   and "always for watch-check-c and gen-site" in I["R3b-08"]["feature"]
   and "only if needed" not in item_li("R3b-08") and "must run" in item_li("R3b-08"),
   "T4: R3b-08 is not conditional: it always runs (planned, never cut), with no 'only if needed' tag on the page")
run5_ = re.search(r'<details class="run" id="run-R3b">(.*?)</summary>', H, re.S)
ok(run5_ is not None and "only if needed" not in run5_.group(1) and "USD 5.60 planned" in run5_.group(1),
   "T4: run 5's header has no 'only if needed' allowance; USD 5.60 planned")
ok("(R5b-05, R5c-12, about USD 0.65)" in T["totals_note"] and "R3b-08" not in T["totals_note"].split("never_cut_usd")[0],
   "T4: the totals note's only-if-needed list is R5b-05 and R5c-12 (USD 0.65)")
# T5: R6-19 and R6-W09 name and price a first run in their app-made projects
for x_, c_, rg_, proj_ in (("R6-19", 1.27, "0.92-1.62", "gen-site"), ("R6-W09", 1.12, "0.62-1.62", "hooks-site")):
    mx_ = I[x_]["method"]
    ok("its first task is a one-line coder task with Light review, 'Write a one-line README.md for this project.'" in mx_
       and f"C:\\FrTest\\seed\\{proj_}\\" in mx_ and "checked by fingerprint" in mx_
       and (I[x_]["cost_usd"], I[x_]["cost_range"], lines[x_]["cost_usd"]) == (c_, rg_, c_)
       and "0.12" in I[x_]["cost_basis"] and f"USD {c_:.2f}" in item_li(x_),
       f"T5: {x_} names its first run in '{proj_}' (a one-line coder task, Light review) and prices it (USD {c_:.2f})")
ok("small first task" in html.unescape(how_pass("R6-19")[0])
   and "first runs one small task" in html.unescape(how_pass("R6-W09")[0])
   and all(len(lines[x_]["how"].split()) <= 35 for x_ in ("R6-19", "R6-W09")),
   "T5: the page lines of R6-19 and R6-W09 say the new project first runs a small task (35 words at most)")
# T6: the names-only token scan again right after R6-W17
ok(("Token scan, right after the check (names only, never content): R6-W02's findstr again over "
    "\"C:\\FrTest\\home\\*\" (and \"C:\\FrTest\\home2\\*\" on that route) must find 0 files") in w17m_
   and "a file counts if it is new and matches, or its sha256 changed and it matches" in w17m_
   and "R6-W02's names-only findstr finds 0 files under C:\\FrTest\\home" in I["R6-W17"]["bar"]
   and html.unescape(how_pass("R6-W17")[1]).endswith("Then a names-only search finds the token in no test file and no "
                                                     "new or changed Claude Code file."),
   "T6: after R6-W17, the names-only search runs again over the test homes and the new or changed .claude files")
# T7: the rehearsal words
REH24_ = ("rehearsed every click the free stand-in model can do (planning, approving and merging are first seen in the "
          "paid runs)")
ok(REH24_ in pr["plain"]["R0"] and REH24_ in TEXT_ALL
   and lines["R0-04"]["title"] == "A free rehearsal of every step the stand-in can do, before spending"
   and ">A free rehearsal of every step the stand-in can do, before spending<" in item_li("R0-04")
   and I["R0-04"]["feature"].startswith("Walk every step the stand-in model can do on the installed app, before any "
                                        "money is spent"),
   "T7: run 1's summary, R0-04's title (12 words) and its feature say what the free rehearsal covered")
# T8: route A asks him to start Docker before any switch; absent Docker means the Docker checks are not tried
go_a_ = re.search(r"Go or no-go:</b> In the first 10 minutes I check what kind of command window[^<]*", TEXT_ALL)
go_c_ = re.search(r"Go or no-go:</b> The first launcher finishes and writes its log file\.[^<]*", TEXT_ALL)
ok(go_c_ is not None and "If its log shows Docker Desktop not running, you start it (or switch it back to Linux "
   "containers) and run that launcher again." in go_c_.group(0)
   and "If Docker is not on your PC, nothing is installed and the Docker checks are reported as not tried."
   in go_c_.group(0), "T8: route C's go or no-go applies the same Docker rule")
ok(go_a_ is not None and "If Docker Desktop is not running, I ask you to start it (or switch it back to Linux "
   "containers) and check again." in go_a_.group(0) and "We switch to route C only if" in go_a_.group(0)
   and go_a_.group(0).index("I ask you to start it") < go_a_.group(0).index("We switch to route C only if")
   and "If Docker is not on your PC, we stay on this route, nothing is installed, and the Docker checks are reported "
       "as not tried." in go_a_.group(0),
   "T8: route A's go or no-go asks him to start Docker before switching routes; no Docker: stay, install nothing")
ok(any(s_.startswith("Route A's 10-minute go or no-go test fails on the shared folder or on attaching: switch to route C.")
       for s_ in RUNP["R6"]["stops"])
   and not any(s_ == "Route A's 10-minute go or no-go test fails: switch to route C." for s_ in RUNP["R6"]["stops"])
   and any(k_.startswith("Docker on the owner's PC (check 24): nothing is installed for step 4.") for k_ in T["known_limits"])
   and "If Docker Desktop is not running at the go/no-go, the owner is asked to start it" in I["R6-W07"]["method"]
   and "If Docker is absent from the PC, nothing is installed for it and this check is recorded as not tried"
       in I["R6-W08"]["method"]
   and f'If Docker Desktop is not on your PC, nothing is installed for it: the never-cut check "{fb_title("R6-W08")}"'
       in TEXT_ALL,
   "T8: the run's stops, the known limits, R6-W07, R6-W08 and the never-cut Windows line agree on Docker")
# T9: the smaller points
ok("the Agent SDK writes /home/frp/.claude, /home/frp/.claude.json and /tmp/claude-30033 on this route" in
   I["R5c-23"]["method"] and "sdk.ts:630-638" in I["R5c-23"]["method"] and ":1683-1686" in I["R5c-23"]["method"],
   "T9: R5c-23 says what the Agent SDK writes on this route, citing sdk.ts:630-638 and :1683-1686")
SIX24_ = ["fr-4-rehearsal", "fr-4-rehearsal2", "fr-4-vault", "fr-4-appimage", "fr-4-nokey", "fr-4smoke"]
st2_ = m703_[m703_.index("2. Delete the step 4 profiles"):]
st2_ = st2_[:st2_.index("Chromium profile folder")]
ok(all(f" {x_}," in st2_ or f" {x_} " in st2_ for x_ in SIX24_)
   and all(f"/home/frp/{x_}" in b703_ for x_ in SIX24_),
   "T9: R7-03's step 2 and its bar name all six throwaway profiles")
ok(not any(x_ in TEXT_ALL for x_ in SIX24_), "T9: the page names no throwaway profile")
ok("each state shown (not missing: Docker is installed on the PC)" in I["R6-W07"]["feature"]
   and I["R6-W07"]["bar"].startswith("Each state shown (not missing: Docker is installed on the PC)"),
   "T9: R6-W07's feature and bar say each state shown, not 'missing'")
ok("Stop now ends the run within 3 s, measured from the daemon's stop log line to the end of the run" in I["R1-17"]["bar"]
   and "the time from the press to that log line keeps its own rule (more than 5 s is a finding" in I["R1-17"]["bar"],
   "T9: R1-17's 3 s runs from the daemon's stop log line; press-to-daemon keeps its 5 s rule")
ok("(if the check was started again, the new task's)" in html.unescape(how_pass("R6-W16b")[1])
   and "(after a restart, the new task's)" not in TEXT_ALL, "T9: R6-W16b's pass names the restart in plain words")
ok(html.unescape(how_pass("R0-03")[0]).startswith("Part done: the scripts are set up on Linux; the paid-run screenshots "
                                                  "are still to come.")
   and html.unescape(how_pass("R0-11")[0]).startswith("Part done: one folder for each check's screenshots")
   and html.unescape(how_pass("R0-11")[0]).endswith("the daily backups are still to come."),
   "T9: R0-03 and R0-11 say 'Part done:' and what is still to come")
ok("Sandbox (Docker) reads Ready" not in lines["R0-17"]["pass"] and "Ready" not in html.unescape(how_pass("R0-17")[1]),
   "T9: R0-17's pass no longer expects the sandbox to read Ready")
ok(html.unescape(how_pass("R0-04")[0]) == ("Done: every step the stand-in can do passed. In the first pass a sign-in "
                                           "placeholder was saved and Start was refused at no cost; that is recorded as "
                                           "a fault and its files were removed."),
   "T9: R0-04's How line says the first pass's saved placeholder is a recorded fault")
# owner words: plain, short, no internal codes in the lines changed in check 24
for x_ in ("R0-03", "R0-04", "R0-11", "R0-17", "R3b-08", "R6-19", "R6-W07", "R6-W09", "R6-W16b", "R6-W17", "R6-W20"):
    ok(len(lines[x_]["title"].split()) <= 12, f"T1-T9: {x_}'s title has 12 words at most")
    for k_ in ("how", "pass"):
        s_ = lines[x_][k_]
        ok(len(s_.split()) <= 35 and not ID_RX.search(s_)
           and not any(b_ in s_.lower() for b_ in ("check 24", "check 23", "fr-4", "%userprofile%", "c:\\frtest", "sha256")),
           f"T1-T9: {x_}'s {k_} is plain and 35 words at most")
for q_ in ("Q4", "Q9"):
    ok("check 24" not in json.dumps(QBY[q_]) and not ID_RX.search(json.dumps(QBY[q_])),
       f"T1-T3: question {QNUM[q_]}'s owner words carry no internal code")
for bad in ("claude.json.before", "claude-before", "R6-W20 records", "(after a restart", "Two of them run only if",
            "%USERPROFILE%"):
    ok(bad not in TEXT_ALL, f"T1-T9: no '{bad}' on the page")
