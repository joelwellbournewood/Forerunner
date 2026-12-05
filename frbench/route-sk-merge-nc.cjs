// Routes what the per-area merge of sk-carried-nc left (session lead, 2026-12-05 02:20 UTC): merge 54776bf5 pushed (16 area
// commits + the merge, all signed; every suite green; money at 0.80/1.25/0.70; Quit, phone, approvals and crash walks). Its
// problems_left go to sk-carried-rest, the last SK area (skills-run's fix is running, so nothing goes there): never cut after the
// area's existing never-cut block, the major item after the existing major block, the minor item at the tail. place-sk-areas.cjs
// is NOT re-run. Tag "(sk-carried-nc merge)". Idempotent: back up first, run twice, compare md5.
const fs = require("fs");
const TAG = "(sk-carried-nc merge)";
const SRC = "Source: /tmp/frbench/runW8-SK-merge-sk-carried-nc.json (merge 54776bf5, pushed).";
const AREA = "sk-carried-rest";
const NC = [
  { id: "W8j-mgsk-leftcent", severity: "minor", text: "Money (never cut; merge problem 6): the same budget left reads differently by device. After a crash the desktop Update says 'the CHF 4.99 left of its budget' (half-up from budgetLeft chfMicro 4986712) while the phone's Continue change card says 'a budget of CHF 4.98' (floored to whole cents on purpose). A figure of what is left must never be more than what is left, and the person must read one figure. Build every 'left' / Continue budget figure with one helper (floor to whole cents, so the Continue starts with exactly what it says), use it on the desktop Update, the Continue start, the phone and approvals-web, and record the rule as an ADR 0008 amendment; cases at 4986712 micro-CHF on the desktop (real daemon), the phone (real state-api) and approvals-web." },
  { id: "W8j-mgsk-speclimitchf", severity: "minor", text: "Money (never cut, check first; merge problem 8): the Tasks row line 'each run stops at CHF 2.40 (the coder's limit)' reads CHF 2.40 / 3.75 / 2.10 at 0.80 / 1.25 / 0.70 because the specialist's per-run limit is held in USD. ADR 0008 point 2 and its amendments (every budget is the CHF set; 'a monthly job's default run cap is CHF') make a limit the person reads a CHF figure whose USD is built at the day's rate. First read where the limit is defined and what stops at it: if it is a spending limit, hold it as CHF and build its USD with budgetAt so the line and the stop read the same CHF at every rate; if it must stay USD (a guard tied to model prices), record that as an ADR 0008 amendment and make the line say that it follows the exchange rate. Cases at 0.70, 0.80 and 1.25 that read the Tasks line and the run's stop." },
  { id: "W8j-mgsk-webplancost", severity: "minor", text: "Money (never cut; merge problem 5): approvals-web's plan card shows only the title and 'Nothing is written until you approve it', with no task lines, costs or total, so a person can approve spending there without seeing what it costs (the desktop and the phone show them, and the figures matched at the merge: CHF 0.17 total). This is the money part of W8j-sknc-approvalsplan (major), raised to never cut: do it with that item, first. Show each task's line and figure and the total in CHF as the phone does (W8j-pm5-phoneplan), or, if a figure is not there, say plainly that the costs are on the computer and offer no Approve there; approvals-web cases per card kind with the figures." },
];
const MAJOR = [
  { id: "W8j-mgsk-mergehang", severity: "major", text: "The person's Merge is lost without a word (merge problem 4, Quit): when Merge is pressed while GitHub's pull-request listing read hangs and Quit comes before the listing returns, /health shows finishing null, Quit does not wait, and the pressed merge never happens. After the restart the pull request still waits and nothing false is said, but nothing says the Merge the person pressed did not happen. Count a pressed Merge as work Quit waits for from the press (before the listing read), or keep the press and, at the next start, either finish it or say 'Your Merge of #N did not happen: Forerunner closed first' with Merge again; a case with the listing read held by a proxy, then Quit, then restart." },
];
const MINOR = [
  { id: "W8j-mgsk-roomdrift", severity: "minor", text: "At 0.70 start-check's oversized.room reads 15999 micro-CHF against 16000 (merge problem 7): room is converted back from USD. Nothing visible changes today, but a figure built USD->CHF->USD can drift by a micro at the edge of a check. Build room from the CHF set less the CHF booked (as StartGate.monthLeftMoney does); a case at 0.70 that expects 16000 exactly. Do it with W8j-sknc-oversizerate if that one touches the same code." },
];
const CONFIRMED = "At the merge (54776bf5) the area walk confirmed W8j-rvcr-readyopenpr (a task reads Ready while its PR #5 is open, the Overview does not mention the PR, the next Start reviews without a second specialist run) and W8j-rvquit-eventtext (the log says 'Session over: 2 done. CHF 0.05.' while the summary says 'Stopped: Forerunner was closed...') still open; both are already in this area. The desktop shell was unchanged, so its cargo run is the Desktop app workflow on 54776bf5.";
const ALL = [...NC, ...MAJOR, ...MINOR];
const IDS = ALL.map((i) => i.id);
const line = (i, nc) => `[${i.severity}${nc ? ", never cut" : ""}] ${i.id}: ${i.text} ${TAG} ${SRC}`;
const isNc = (p) => /never cut\]/.test(String(p));
const triageOf = (i, nc) => ({ n: i.id, item: line(i, nc), decision: "fix", area: AREA, evidence: "/tmp/frbench/runW8-SK-merge-sk-carried-nc.json", note: `${nc ? "never cut " : ""}${TAG}` });
const P1 = "/tmp/frbench/phaseE.json", P2 = "/tmp/frbench/wave8-plan.json";
const d = JSON.parse(fs.readFileSync(P1, "utf8"));
const a = d.areas.find((x) => x.key === AREA);
// drop this script's earlier lines
a.problems = a.problems.filter((p) => !String(p).includes(TAG));
a.items = a.items.filter((x) => !IDS.includes(x));
a.decisions = (a.decisions || []).filter((x) => !String(x).includes(TAG));
// never cut after the last never-cut line, major after the last major line (which follows the never-cut block), minor at the end
const lastIdx = (arr, f) => { let k = -1; arr.forEach((x, j) => { if (f(x)) k = j; }); return k; };
let k = lastIdx(a.problems, isNc); if (k < 0) throw new Error("no never-cut block in " + AREA);
a.problems.splice(k + 1, 0, ...NC.map((i) => line(i, true)));
k = lastIdx(a.problems, (p) => /^\[major/.test(String(p))); if (k < 0) throw new Error("no major block in " + AREA);
a.problems.splice(k + 1, 0, ...MAJOR.map((i) => line(i, false)));
a.problems.push(...MINOR.map((i) => line(i, false)));
const anchorNc = "W8j-sknc-oversizerate", anchorMajor = "W8j-sknc-phonecontinue";
let j = a.items.indexOf(anchorNc); if (j < 0) throw new Error(anchorNc + " not in items");
a.items.splice(j + 1, 0, ...NC.map((i) => i.id));
j = a.items.indexOf(anchorMajor); if (j < 0) throw new Error(anchorMajor + " not in items");
a.items.splice(j + 1, 0, ...MAJOR.map((i) => i.id));
a.items.push(...MINOR.map((i) => i.id));
a.counts = { items: a.items.length, never_cut: a.problems.filter(isNc).length, major: a.problems.filter((p) => /^\[major/.test(String(p))).length };
a.size = `One area, ${a.items.length} items, ${a.counts.never_cut} never cut, ${a.counts.major} major. Never-cut items first (money first), then the major items, then as many as room allows in the listed order; say which were reached. Last SK area.`;
a.decisions.push(`Session lead, 2026-12-05 02:20 UTC ${TAG}: the merge of sk-carried-nc (54776bf5) left: never cut ${NC.map((i) => i.id).join(", ")} (after the existing never-cut items); major ${MAJOR.map((i) => i.id).join(", ")} (after the existing major items); minor ${MINOR.map((i) => i.id).join(", ")} (at the end). ${CONFIRMED}`);
// triage: drop this script's rows, insert after the anchors, minor after the area's last row
d.triage = d.triage.filter((x) => !(String(x.note || "").includes(TAG) && IDS.includes(x.n)));
const rowIdx = (id) => d.triage.findIndex((x) => x.n === id && x.area === AREA);
j = rowIdx(anchorNc); if (j < 0) throw new Error(anchorNc + " row not in " + AREA);
d.triage.splice(j + 1, 0, ...NC.map((i) => triageOf(i, true)));
j = rowIdx(anchorMajor); if (j < 0) throw new Error(anchorMajor + " row not in " + AREA);
d.triage.splice(j + 1, 0, ...MAJOR.map((i) => triageOf(i, false)));
j = lastIdx(d.triage, (x) => x.area === AREA);
d.triage.splice(j + 1, 0, ...MINOR.map((i) => triageOf(i, false)));
// sk-carried-nc's own record
const an = d.areas.find((x) => x.key === "sk-carried-nc");
an.decisions = (an.decisions || []).filter((x) => !String(x).includes(TAG));
an.decisions.push(`Session lead, 2026-12-05 02:20 UTC ${TAG}: merged and pushed as 54776bf5 (fast-forward from d639a9e5; 17 commits, all signed, GitHub verified). check 6944, UI 2200, Playwright 48, state-api 193, approvals-web 68, integration 30, e2e 28, injection 114/114, mobile cargo fmt/clippy/test 32; no migration; old store read at 0.80/1.25/0.70 with every spent figure fixed; mergequit, Quit push, crash and phone/approvals walks pass; smoke 25/25. Its problems_left became ${IDS.join(", ")} in ${AREA}.`);
fs.writeFileSync(P1, JSON.stringify(d, null, 1));
// wave8-plan.json mirror
const w = JSON.parse(fs.readFileSync(P2, "utf8"));
const wa = w.areas.find((x) => x.key === AREA);
for (const key of ["problems", "items", "counts", "size", "decisions"]) wa[key] = JSON.parse(JSON.stringify(a[key]));
const wn = w.areas.find((x) => x.key === "sk-carried-nc"); wn.decisions = JSON.parse(JSON.stringify(an.decisions));
fs.writeFileSync(P2, JSON.stringify(w, null, 2));
const rows = d.triage.filter((x) => x.area === AREA);
console.log(AREA, JSON.stringify(a.counts), "triage rows", rows.length, "total", d.triage.length, "first:", rows.slice(0, 13).map((x) => x.n).join(","), "last:", rows.slice(-2).map((x) => x.n).join(","));
