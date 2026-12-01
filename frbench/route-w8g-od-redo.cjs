// Routes what the W8g redo of w8g-own-devices left (session lead, 2026-12-01 15:30 UTC). The review passed (no fixup):
// runW8-W8g-fix-w8g-own-devices.json (a9209e0) new_problems and runW8-W8g-review-w8g-own-devices.json non_blocking.
// No W8g area that has not started owns the run bar, the session page, the Sessions tab or chat recall, and
// w8h-github-work-rest is already 12 items, so a new W8h area w8h-own-devices-rest runs second in W8h.
// Idempotent: tagged "(w8g-own-devices redo rest)".
const fs = require("fs");
const TAG = "(w8g-own-devices redo rest)";
const SRC = "Sources: runW8-W8g-fix-w8g-own-devices.json (a9209e0), runW8-W8g-review-w8g-own-devices.json (pass).";
const KEY = "w8h-own-devices-rest";
const REST = [
  { id: "W8g-od2-stopmenu", severity: "words", never_cut: true, text: "A false sentence the person reads (never cut; review non-blocking 1, the fixer's new problem): for a session on the other computer, gone or seen, the run bar's menu still offers Stop after this task and Stop now, and their explain and question line 'Stops the current task at once. It goes back to Ready; what it wrote so far stays in the folder.' promises what this computer cannot do; only the press then refuses with the true sentence (bench step 08-a-stop-now-question-gone.png). Offer no Stop now or Stop after this task for an entry with `elsewhere` (packages/runtime ... run-indicator.ts runViews `stop`; apps/ui RunIndicator.tsx), or give those entries an explain line that tells the truth. Done: UI cases for a seen and a gone other-computer entry (no false question), the fake daemon in step." },
  { id: "W8g-od2-sessionpage", severity: "words", never_cut: true, text: "A false sentence the person reads (never cut; review non-blocking 4, the fixer's sibling): the session page (GET /sessions/:id, reached through 'Open running session') still shows 'Working', 'Live', Stop after this task and Stop now for a gone computer's session (bench step 13), and chat recall's sessionRowView (packages/runtime/src/conversation/recall.ts) passes no `here`, so chat calls it working too. Use the same gone/seen words as the run bar (W8f-left-8). Done: a real-daemon case for GET /sessions/:id, a UI case for the page, a recall case, the fake daemon in step." },
  { id: "W8g-od2-pulse", severity: "words", never_cut: true, text: "A false status the person reads (never cut; review non-blocking 3): on the Sessions tab a gone computer's working row still shows the pulsing blue dot (apps/ui SessionsTab.tsx:337 animate-pulse) while the run bar drops the pulse. Drop it for a gone entry, with a UI case." },
  { id: "W8g-od2-humanhint", severity: "words", never_cut: false, text: "Session lead's decision on review non-blocking 5: the W8f-left-68 refusal asks the person to set FORERUNNER_HUMAN to 'the email or id it has for you', but setup records no email (U-050) and the refused app never shows the id. Keep the rule, and make the hint say exactly what to do: name the value to set (the person's own id, shown only on their own computer, as the one exception to 'names, not ids' because it is a value they must type) or the command that prints it, in at most two sentences. A UI case asserts the exact words." },
  { id: "W8g-od2-routes", severity: "minor", never_cut: false, text: "W8f-left-15 is fixed only for a start at '/': with /health refused, a full load at another route (/settings; the desktop shell also reloads at the current route after a daemon restart) mounts that page before /health answers because Shell.tsx renders <Outlet/> while health is null, and the page's own reads each log a 409 in problems.jsonl (review non-blocking 2). Render nothing until /health has answered; a UI case at /settings with /health refused." },
  { id: "W8g-od2-keepclaim", severity: "minor", never_cut: false, text: "keepClaim of the review starts before transition/mustGet; a thrown store read between them would leave its renewal timer and LiveClaims entry running until the process ends (review non-blocking 8). Start it after the read, or stop it in a finally; a unit case with a throwing store." },
  { id: "W8g-od2-retry", severity: "polish", never_cut: false, text: "The unknown-project page offers 'Retry', which cannot help for a 404 (review non-blocking 9, there before W8g). Offer the way back to the project list instead." },
  { id: "W8g-od2-realtime-doc", severity: "polish", never_cut: false, text: "realtime.ts late-row pass re-reads up to 500 rows per watched table from the 5-minute window each poll; when more than 500 event rows fall in the window, late rows near the mark can be missed (review non-blocking 7). Note the limit in docs/maintainers/state-service.md." },
];
const WORDS = [{ id: "W8g-od2-lowercase", severity: "words", never_cut: false, text: "Lower-case internal refusals the person can read (the fix's new problems 3 and 4): packages/commands/src/commands/project-join.ts:105 'no project named \"X\"' / 'several projects match \"X\"' (W8f-left-13's sibling; the fake's project.join keeps 'no such project') and packages/commands/src/commands/shared.ts 'several projects match \"X\"' and 'no active project; say which project'. Write them as sentences the person reads (design section 5), with the fake daemon in step and cases asserting the exact words." }];
const FINAL = { id: "W8g-od2-gone-live", run: "F-W8-2", never_cut: false, text: "Two real desktops (review non-blocking 10, the fixer's report): power the other computer off for 31 minutes mid-session and check this computer's run bar, Sessions tab, session page and chat never say it keeps running, and a revoked own computer is never 'the other computer'. " + TAG };
const line = (i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}] ${i.id}: ${i.text} ${TAG} ${SRC}`;
const tri = (i, area) => ({ n: i.id, item: `${i.id}: ${i.text}`, decision: "fix", area, evidence: SRC, note: `${TAG}${i.never_cut ? " never cut" : ""}` });
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  const od = d.areas.find((a) => a.key === "w8g-own-devices");
  const area = {
    key: KEY,
    title: "What w8g-own-devices left: a session on your other computer that is gone or seen is never offered a Stop it cannot do or called working anywhere (run bar, session page, Sessions tab, chat), the refused screen asks nothing it cannot answer, and the smaller own-device corners.",
    problems: REST.map(line),
    decisions: [
      `Session lead, 2026-12-01 15:30 UTC ${TAG}: this area takes what the W8g redo of w8g-own-devices left (review passed at a9209e0, no fixup). Its never-cut items come first and are never left in not_done. Start from W8h's first area's branch. It owns, for these items: the run bar's menu (run-indicator.ts runViews stop and RunIndicator.tsx menu for elsewhere entries), the session page's gone/seen words, SessionsTab.tsx's dot for a gone entry, conversation/recall.ts sessionRowView's here, Shell.tsx's wait for /health, the identity refusal's hint, the unknown-project page's button, keepClaim's start, and the state-service doc line. w8f-feed-tail's compact run-bar form and its feed files stay w8f-feed-tail's.`,
      ...(od ? od.decisions.filter((x) => !String(x).includes("(W8g redo)")) : []),
    ],
    u_entries: [], root_causes: [],
    fix_scope: `Wave 8 area ${KEY}, sub-run W8h (wave 41). Items in this order: ${REST.map((i) => i.id).join(", ")}. ${TAG}`,
    files: od ? od.files : [],
    acceptance: REST.map((i) => `${i.id}: ${(i.text.split("Done:")[1] || "built with its failing-first case at the person's boundary, as the item says.").trim()}`.slice(0, 600)),
    depends_on: ["w8g-own-devices (merged in W8g)", "w8h-github-work-rest"],
    handoff_items: [], owner_questions: [],
    size: `Small-medium: ${REST.length} items, ${REST.filter((i) => i.never_cut).length} never cut. Cut line: the three never-cut items first; then -humanhint, -routes, -keepclaim; -retry and -realtime-doc may end in not_done with the evidence.`,
    sub_run: "W8h", wave: 41,
    items: REST.map((i) => i.id),
    counts: { items: REST.length, never_cut: REST.filter((i) => i.never_cut).length },
  };
  const at = d.areas.findIndex((a) => a.key === KEY);
  if (at >= 0) d.areas[at] = area; else d.areas.push(area);
  const wf = d.areas.find((a) => a.key === "w8f-words-fake");
  if (wf) {
    wf.problems = wf.problems.filter((p) => !String(p).includes(TAG)); wf.items = wf.items.filter((x) => !WORDS.some((i) => i.id === x));
    wf.problems.push(...WORDS.map(line)); wf.items.push(...WORDS.map((i) => i.id));
    wf.counts = { items: wf.items.length, never_cut: wf.problems.filter((p) => /never cut\]/.test(String(p))).length };
    wf.decisions = (wf.decisions || []).filter((x) => !String(x).includes(TAG));
    wf.decisions.push(`Session lead, 2026-12-01 15:30 UTC ${TAG}: added ${WORDS.map((i) => i.id).join(", ")} (lower-case refusals in project-join.ts and commands/shared.ts) from the W8g redo of w8g-own-devices; below the cut line's never-cut items.`);
  }
  if (Array.isArray(d.sub_runs)) {
    const h = d.sub_runs.find((s) => s.name === "W8h");
    if (h) {
      const ks = h.keys.filter((k) => k !== KEY); const i = ks.indexOf("w8h-github-work-rest");
      ks.splice(i < 0 ? 0 : i + 1, 0, KEY); h.keys = ks;
      if (!String(h.note).includes(TAG)) h.note += ` Session lead, 2026-12-01 15:30 UTC: ${KEY} runs second in W8h, right after w8h-github-work-rest; it carries never-cut items the W8g redo of w8g-own-devices left. ${TAG}`;
    }
  }
  if (Array.isArray(d.triage)) {
    d.triage = d.triage.filter((t) => !String(t.note || "").includes(TAG));
    d.triage.push(...REST.map((i) => tri(i, KEY)), ...WORDS.map((i) => tri(i, "w8f-words-fake")));
  }
  if (d.final_check_additions && Array.isArray(d.final_check_additions.w8f_leftovers)) {
    d.final_check_additions.w8f_leftovers = d.final_check_additions.w8f_leftovers.filter((x) => x.id !== FINAL.id);
    d.final_check_additions.w8f_leftovers.push(FINAL);
  }
  fs.writeFileSync(P, JSON.stringify(d, null, 2));
  console.log(P, "W8h keys", (d.sub_runs || []).find((s) => s.name === "W8h")?.keys?.join(","), "area", area.counts, "words-fake", wf && wf.counts);
}
const NC = "/tmp/frbench/w8h-never-cut.json";
const nc = JSON.parse(fs.readFileSync(NC, "utf8"));
const arr = Array.isArray(nc) ? nc : nc.items;
const keep = arr.filter((x) => !String(JSON.stringify(x)).includes(TAG));
keep.push(...REST.filter((i) => i.never_cut).map((i) => ({ ...i, area: KEY, note: TAG })));
fs.writeFileSync(NC, JSON.stringify(Array.isArray(nc) ? keep : { ...nc, items: keep }, null, 2));
console.log("w8h-never-cut", keep.length);
