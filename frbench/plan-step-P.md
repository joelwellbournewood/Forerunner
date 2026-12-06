# Step P: a real project, run by me (owner request, 2026-12-06 ~09:50 UTC)

Owner, verbatim: "we will use linux and windows.  before handover, but after completing the build, you should allocate about $25 US and plan and then run a real project using Forerunner to test it yourself in a real environment. That means you should design a small project and figure out how you will prompt Forerunner to do that project. Try to test many features in an organic way, and then actually produce the final output of the project and then critique it and then take notes of everything that worked and didn't work along the way. So try to do like a true end-to-end small project once the build is finished."

Order: steps 1-5 (build) -> F (final check, incl. F2) -> P -> G -> G2 -> H.
Budget (owner's USD 100 for real-model checks): early check <= 30 (running, session_01RnhAjgSyV2Z76gdRnQa32t), P ~25, F <= 45 (whatever is left after early + P; keep F focused: re-check what the early check found and what changed since).
Owner platforms: Linux and Windows (no macOS). G/G2 checklist walked on both.

P plan:
- P-1 Design (workflow when the build is done: 3 independent project designs, judged on feature coverage, organic use, a result that can be judged, cost <= 25): a small real project, e.g. a static site/tool with data, docs and tests; the brief and every line I will type (chat steering, a question answered, a Stop now + Continue, a task added mid-run, a skill in the repo, think-longer ask, recall of an earlier decision, a daemon restart/quit-and-reopen, a Redo, merge of PRs). Publish the design on the dashboard before spending.
- P-2 Run on Linux: the built app from the Desktop app workflow (Linux package) installed clean in this container where possible (else the daemon+UI from the release build), real model (bench-live style key passing; key never printed), real GitHub = forerunner-sandbox only with FORERUNNER_TEST_GITHUB_TOKEN (never create, rename or delete repos). Docker full-review only if Docker exists here (F2 covers it on CI). Ledger + app monthly cap as guard; hard cap USD 25.
- P-3 Produce the final output (the project's actual deliverable) and critique it as a user (open it, screenshots, correctness, quality).
- P-4 Notes: step-by-step journal of what worked / did not, time and money per step; publish as an artifact and commit a copy under docs/status/.
- P-5 Never-cut findings and blockers fixed (pipeline, review, CI) before G; the rest listed in the hand-over notes.
Also: add P + Linux/Windows to NEXT-SESSION.md in the status commit after the SK3 merge.
