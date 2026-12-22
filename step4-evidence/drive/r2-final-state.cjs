// R2: writes the final state (no app call).
"use strict";
const R = require("./r2-common.cjs");
R.writeState({
  items_done: ["R2-01", "R2-02", "R2-03", "R2-04", "R2-05", "R2-06", "R2-07"],
  next_item: null,
  complete: true,
  items: {
    "R2-01": { status: "partial", usd: 0.494886, note: "Variant A money stop meets every gate; budgetround: the drawer refuses 0.015 in plain words but its example names 0.02; chat has no read-back (it cannot set a task budget) and offers 'CHF 0.01 or CHF 0.02' (strict reading of 'CHF 0.02 appears nowhere' fails)" },
    "R2-02": { status: "pass", usd: 0.332848 },
    "R2-03": { status: "pass", usd: 0.4436 },
    "R2-04": { status: "not_tried", usd: 0, reason: "blocked by finding #116 (local-folder projects do no work); re-run on the fix build" },
    "R2-05": { status: "pass", usd: 0.761879 },
    "R2-06": { status: "pass", usd: 0.106168 },
    "R2-07": { status: "pass", usd: 0 },
  },
  profiles: {
    "fr-4": { cap_chf: 40, month_spend_chf: 5.159958, app: "up (app 2093, daemon 2194)" },
    "fr-4b": { cap_chf: 34.84, month_spend_chf: 0.694436, app: "quit 10:40:31Z", left_over: "swap-money guide task 01a29d51-eda7-7761-a21a-dcd598a1a633 Ready (CHF 0.08 spent): it runs at the next Start on fr-4b" },
  },
  ledger: { R2_usd: 2.139381, step4_usd: 11.950538, at: "2026-12-22T10:37:58Z" },
  settings_left: {
    "Book swap shelf": { push_unfinished_work: "on (set by R2-02, not reverted)", merge: "Merge automatically after review", session_budget: "CHF 5.00", when_ready: "Wait for my Start" },
    skills: "Use in: Book swap shelf only (house-style, release-notes, review-links, page-language)",
  },
  running: ["vite 20616", "chromium 20617", "Xvfb 20813", "stalonetray 29325 (restarted by R2 at 10:19:50Z)", "fr-4 app 2093, daemon 2194, supervisor 2171, runuser 2088", "dockerd 18167 (the lead's)"],
  four_repos: { A: "/tmp/frbench/step4/api/four-repos-after-R2-A/compare.txt", B: "/tmp/frbench/step4/api/four-repos-after-R2-B/compare.txt" },
  findings_added: "findings.md lines 120-129",
});
process.exit(0);
