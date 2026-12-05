// Routes what the C-1 crash investigation left (session lead, 2026-12-05 09:00 UTC): fix 08995cfe, 58f46fa1, 7a7a9324 pushed
// (a server that listens then crashes is told with its crash; the try's own stop is no exit of the server's; exit 0 reads ended
// without listening; U-100). Review fix-needed (the U-100 check step's fixture, doc nits, same-turn case): a fixup workflow
// wf_ceced219-26c handles those and runs e2e, so they are not routed. Routed to sk-carried-rest: the privacy check (never cut, check
// first, after the never-cut block) and the 2 s gap (minor, tail). Windows confirmation, U-100 collision and e2e are tracked by the
// session lead. place-sk-areas.cjs is NOT re-run. Tag "(win-c1crash)". Idempotent: back up first, run twice, compare md5.
const fs = require("fs");
const TAG = "(win-c1crash)";
const SRC = "Source: /tmp/frbench/runW8-SK-winc1crash.json (fix 7a7a9324, pushed; review fix-needed, fixup wf_ceced219-26c).";
const EVID = "/tmp/frbench/runW8-SK-winc1crash.json";
const AREA = "sk-carried-rest";
const NC = [
  { id: "W8j-c1-errorlinesecret", severity: "minor", text: "Privacy (never cut, check first; C-1 problems_left 6, pre-existing): a tried server's error line is put into the finding the person and the critic read (errorLine() in packages/runtime/src/loop/try-run.ts, now also for a crash after listening), so a server that prints a secret in its error line has it repeated in the finding, the task log and the review. First read whether try output and findings pass the app's secret redaction (the same one the session log and model calls use, if there is one): if they do, add a case that shows a secret-shaped error line redacted in the finding and stop; if not, redact the error line where it enters the finding (and the raw output under 'See what was checked') with that same helper, with cases for both." },
];
const MINOR = [
  { id: "W8j-c1-stopgap", severity: "minor", text: "Incomplete but true (C-1 problems_left 2): if a dying server's exit report comes more than SERVER_STOP_MS (2 s) after a call got no answer, the finding still reads only 'GET /health did not answer'; a server that crashes on a later call is called 'stopped while it was being called' only once an earlier call was answered. Read whether the guard's report can be awaited until the server's process is gone (bounded by the try's own time) rather than a fixed 2 s; a case with the guard's end delayed beyond 2 s (as the C-1 simulation did) that reads the crash first." },
];
const ALL = [...NC, ...MINOR];
const IDS = ALL.map((i) => i.id);
const line = (i, nc) => `[${i.severity}${nc ? ", never cut" : ""}] ${i.id}: ${i.text} ${TAG} ${SRC}`;
const isNc = (p) => /never cut\]/.test(String(p));
const triageOf = (i, nc) => ({ n: i.id, item: line(i, nc), decision: "fix", area: AREA, evidence: EVID, note: `${nc ? "never cut " : ""}${TAG}` });
const P1 = "/tmp/frbench/phaseE.json", P2 = "/tmp/frbench/wave8-plan.json";
const d = JSON.parse(fs.readFileSync(P1, "utf8"));
const lastIdx = (arr, f) => { let k = -1; arr.forEach((x, j) => { if (f(x)) k = j; }); return k; };
function recount(a) {
  const c = { ...(a.counts || {}) };
  c.items = a.items.length;
  for (const sev of Object.keys(c)) if (!["items", "never_cut"].includes(sev)) c[sev] = a.problems.filter((p) => new RegExp(`^\\[${sev}[,\\]]`).test(String(p))).length;
  c.never_cut = a.problems.filter(isNc).length;
  for (const p of a.problems) { const m = /^\[([a-zA-Z]+)[,\]]/.exec(String(p)); if (m && !(m[1] in c)) c[m[1]] = a.problems.filter((q) => new RegExp(`^\\[${m[1]}[,\\]]`).test(String(q))).length; }
  a.counts = c;
}
const a = d.areas.find((x) => x.key === AREA);
a.problems = a.problems.filter((p) => !String(p).includes(TAG));
a.items = a.items.filter((x) => !IDS.includes(x));
a.decisions = (a.decisions || []).filter((x) => !String(x).includes(TAG));
d.triage = d.triage.filter((x) => !(String(x.note || "").includes(TAG) && IDS.includes(x.n)));
// never cut: after the last never-cut problem; items/triage after the last never-cut item id
let k = lastIdx(a.problems, isNc); if (k < 0) throw new Error("no never-cut block");
const anchorNc = /^\[[^\]]*\] (\S+):/.exec(a.problems[k])[1];
a.problems.splice(k + 1, 0, ...NC.map((i) => line(i, true)));
a.problems.push(...MINOR.map((i) => line(i, false)));
let j = a.items.indexOf(anchorNc); if (j < 0) throw new Error(anchorNc + " not in items");
a.items.splice(j + 1, 0, ...NC.map((i) => i.id));
a.items.push(...MINOR.map((i) => i.id));
recount(a);
a.size = `One area, ${a.items.length} items, ${a.counts.never_cut} never cut, ${a.counts.major} major. Never-cut items first (money first), then the major items, then as many as room allows in the listed order; say which were reached. Last SK area.`;
a.decisions.push(`Session lead, 2026-12-05 09:00 UTC ${TAG}: the C-1 Windows failure on aea8f536 was a real wrong sentence, not only timing (a server that listened and then crashed read 'GET /health did not answer'); fixed in 08995cfe, 58f46fa1, 7a7a9324 (U-100). Routed: never cut ${NC.map((i) => i.id).join(", ")} after ${anchorNc}; minor ${MINOR.map((i) => i.id).join(", ")} at the end. The review's findings (U-100 check step fixture, doc nits, same-turn case) are in fixup wf_ceced219-26c.`);
j = d.triage.findIndex((x) => x.n === anchorNc && x.area === AREA); if (j < 0) throw new Error(anchorNc + " row not in " + AREA);
d.triage.splice(j + 1, 0, ...NC.map((i) => triageOf(i, true)));
j = lastIdx(d.triage, (x) => x.area === AREA);
d.triage.splice(j + 1, 0, ...MINOR.map((i) => triageOf(i, false)));
fs.writeFileSync(P1, JSON.stringify(d, null, 1));
const w = JSON.parse(fs.readFileSync(P2, "utf8"));
const wa = w.areas.find((x) => x.key === AREA); if (!wa) throw new Error(AREA + " not in wave8-plan.json");
for (const f of ["problems", "items", "counts", "size", "decisions"]) wa[f] = JSON.parse(JSON.stringify(a[f]));
fs.writeFileSync(P2, JSON.stringify(w, null, 2));
const rows = d.triage.map((x, n) => [n, x]).filter(([, x]) => x.area === AREA);
console.log(AREA, JSON.stringify(a.counts), "anchorNc", anchorNc, "rows", rows.length, "contiguous", rows[rows.length - 1][0] - rows[0][0] + 1 === rows.length, "order==", JSON.stringify(a.items) === JSON.stringify(rows.map(([, x]) => x.n)), "total", d.triage.length);
