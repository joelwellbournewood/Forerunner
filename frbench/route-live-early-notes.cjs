// Routes live-early's leftovers (workflow wf_9bd40464-0ea: fix, review, fixup; second fix-up wf_9d68c1b5-109):
// (1) the four word items the fixer did not reach (not_done) move from live-early to the tail of sk-carried-rest:
//     W8j-lce-docdrift-words, W8j-lce-captask-answer, W8j-lce-folder-id, W8j-lce-plan-answer (triage rows follow them);
// (2) new items from the reports go to sk-carried-rest (NEW: tail unless place says otherwise).
// Tag "(live-early notes)". Idempotent: back up first, run twice, compare md5. Run LAST in the routing order (after route-stopfix.cjs).
const fs = require("fs");
const TAG = "(live-early notes)";
const SRC = "Source: /tmp/frbench/runW8-SK-fix-live-early.json (not_done), runW8-SK-review-live-early.json (non_blocking), runW8-SK-fixup-live-early.json and the second fix-up's report runW8-SK-fixup2-live-early.json.";
const EVID = "/tmp/frbench/runW8-SK-fix-live-early.json";
const MOVE = ["W8j-lce-docdrift-words", "W8j-lce-captask-answer", "W8j-lce-folder-id", "W8j-lce-plan-answer"];
const NEW = [
  { id: "W8j-lce-promptbackstop", severity: "minor", place: "tail",
    text: "live-early's fixer (not_done): the chat now reads 'for now', 'not yet' and 'later' as a pause and 'get the agents working' as a start in its parser, before the model is asked (W8j-lce-fornowpause, W8j-lce-agentswork), but the conversation role prompt and the session_start / task tool definitions say nothing about these wordings, so another wording the parser does not know reaches the model with no rule. Fix: one sentence each in the role prompt or the tool definitions ('for now', 'not yet', 'later' mean pause, never cancel; a start the person asked for calls session_start), asserting the exact text the model receives; bump the role prompt version." },
];
const FIXUP2 = require("/tmp/frbench/fixup2-items.cjs"); // second fix-up leftovers (fix2 not_done/new_problems, lenses non_blocking, fix3 new_problems), minus what fixup3 fixed; recheck leftovers appended after it returns
const isNc = (p) => /never cut\]/.test(String(p));
const sev = (i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}]`;
const line = (i) => `${sev(i)} ${i.id}: ${i.text} ${TAG} ${SRC}`;
const rowOf = (i, area) => ({ n: i.id, item: line(i), decision: "fix", area, evidence: i.evidence || EVID, note: `${i.never_cut ? "never cut " : ""}${TAG}` });
function recount(a) {
  const c = { ...(a.counts || {}) };
  c.items = a.items.length;
  for (const p of a.problems) { const m = /^\[([a-zA-Z]+)[,\]]/.exec(String(p)); if (m && !(m[1] in c)) c[m[1]] = 0; }
  for (const s of Object.keys(c)) if (!["items", "never_cut"].includes(s)) c[s] = a.problems.filter((p) => new RegExp(`^\\[${s}[,\\]]`).test(String(p))).length;
  c.never_cut = a.problems.filter(isNc).length;
  a.counts = c;
  const firstNon = a.problems.findIndex((p) => !isNc(p));
  if (firstNon >= 0 && a.problems.slice(firstNon).some(isNc)) throw new Error(`${a.key}: never-cut items are not one block at the front`);
}
const P1 = "/tmp/frbench/phaseE.json", P2 = "/tmp/frbench/wave8-plan.json";
const d = JSON.parse(fs.readFileSync(P1, "utf8"));
const byKey = (k) => d.areas.find((x) => x.key === k);
const rowsOf = (area) => d.triage.map((x, n) => [n, x]).filter(([, x]) => x.area === area);
const le = byKey("live-early"), r = byKey("sk-carried-rest");
const ADDED = [...NEW, ...FIXUP2];
const addedIds = ADDED.map((e) => e.id);

// (0) take out this router's own earlier NEW lines and rows (moved items stay where step 1 put them)
for (const a of [le, r]) {
  const keep = a.items.map((id, j) => [id, a.problems[j]]).filter(([id, p]) => !(addedIds.includes(id) && String(p).includes(TAG)));
  a.items = keep.map(([id]) => id); a.problems = keep.map(([, p]) => p);
}
d.triage = d.triage.filter((x) => !(addedIds.includes(x.n) && String(x.note || "").includes(TAG)));

// (1) move the four word items from live-early to the tail of sk-carried-rest
for (const id of MOVE) {
  const i = le.items.indexOf(id);
  if (i < 0) { if (!r.items.includes(id)) throw new Error("lost " + id); continue; }
  if (r.items.includes(id)) throw new Error("in both areas: " + id);
  const p = le.problems[i];
  le.items.splice(i, 1); le.problems.splice(i, 1);
  r.items.push(id); r.problems.push(`${p} (moved from live-early: not reached by its fix) ${TAG}`);
  const t = d.triage.findIndex((x) => x.n === id && x.area === "live-early"); if (t < 0) throw new Error("no triage row " + id);
  const [row] = d.triage.splice(t, 1);
  row.area = "sk-carried-rest"; row.note = `${row.note ? row.note + "; " : ""}moved from live-early (not_done: no room after the never-cut items) ${TAG}`;
  let j = -1; d.triage.forEach((x, n) => { if (x.area === "sk-carried-rest") j = n; });
  d.triage.splice(j + 1, 0, row);
}

// (2) new items into sk-carried-rest
for (const e of ADDED) {
  if (r.items.includes(e.id) || le.items.includes(e.id)) throw new Error("already present without tag: " + e.id);
  if (e.place === "after-nc" || e.place === "after-majors") {
    const test = e.place === "after-nc" ? isNc : (p) => /^\[major[,\]]/.test(String(p));
    let k = -1; r.problems.forEach((p, j) => { if (test(p)) k = j; });
    const anchor = r.items[k];
    r.items.splice(k + 1, 0, e.id); r.problems.splice(k + 1, 0, line(e));
    const t = d.triage.findIndex((x) => x.area === "sk-carried-rest" && x.n === anchor); if (t < 0) throw new Error("no triage row " + anchor);
    d.triage.splice(t + 1, 0, rowOf(e, "sk-carried-rest"));
  } else {
    r.items.push(e.id); r.problems.push(line(e));
    let j = -1; d.triage.forEach((x, n) => { if (x.area === "sk-carried-rest") j = n; });
    d.triage.splice(j + 1, 0, rowOf(e, "sk-carried-rest"));
  }
}
recount(le); recount(r);
le.size = `One area, ${le.items.length} items, ${le.counts.never_cut} never cut, ${le.counts.major} major (after its fix: ${MOVE.length} word items moved to sk-carried-rest).`;
r.size = `One area, ${r.items.length} items, ${r.counts.never_cut} never cut, ${r.counts.major} major. Never-cut items first (money first), then the major items, then as many as room allows in the listed order; say which were reached. Last SK area.`;
const dec = `Session lead, 2026-12-07 ${TAG}: live-early's fixer did not reach ${MOVE.join(", ")} (words, no room after the never-cut items): moved to the tail of sk-carried-rest. New in sk-carried-rest: ${addedIds.join(", ")}. The real-model re-runs of live-early's live_check steps belong to step F.`;
for (const a of [le, r]) { a.decisions = (a.decisions || []).filter((x) => !String(x).includes(TAG)); a.decisions.push(dec); }
fs.writeFileSync(P1, JSON.stringify(d, null, 1));

const w = JSON.parse(fs.readFileSync(P2, "utf8"));
for (const k of ["live-early", "sk-carried-rest"]) {
  const wa = w.areas.find((x) => x.key === k); const a = byKey(k);
  for (const f of ["problems", "items", "counts", "size", "decisions"]) wa[f] = JSON.parse(JSON.stringify(a[f]));
}
fs.writeFileSync(P2, JSON.stringify(w, null, 2));
for (const k of ["live-early", "sk-carried-rest"]) {
  const a = byKey(k); const rows = rowsOf(k);
  console.log(k, JSON.stringify(a.counts), "rows", rows.length, "order==", JSON.stringify(a.items) === JSON.stringify(rows.map(([, x]) => x.n)));
}
console.log("triage total", d.triage.length);
