// Routes the out-of-scope notes of the W8j-ci-sc10retries fix (wf_cd7781e3-0f8, report /tmp/frbench/runW8-SK-fix-sc10.json,
// check verdict /tmp/frbench/runW8-SK-sc10-final.json) to sk-carried-rest: W8j-sc10-twopeople (major, check first) after the
// last major item W8j-skag-phoneplan; W8j-sc10-standingaps and W8j-sc10-sessionengine at the tail.
// Tag "(sc10 fix notes)". Idempotent: back up first, run twice, compare md5. Run after route-live-early.cjs.
const fs = require("fs");
const TAG = "(sc10 fix notes)";
const SRC = "Source: /tmp/frbench/runW8-SK-fix-sc10.json (fix report) and /tmp/frbench/runW8-SK-sc10-final.json (independent check, pass).";
const EVID = "/tmp/frbench/runW8-SK-fix-sc10.json";
const ITEMS = [
  { id: "W8j-sc10-twopeople", severity: "major", never_cut: false, place: "after:W8j-skag-phoneplan",
    text: "Check first. The two-person bench journey (scripts/bench/journeys/two-people.cjs, validation rule 11) passes 41 of 43 steps both on ed339813 and with the sc10 fix (e0870115); its last 43/43 was on 2026-12-01. bob-plan-leaves-out-ada fails because titlesOf reads 0 tasks. bob-sees-ada-live fails because Bob's line about Ada's session showed 54 s after her session ended, with no reload. Find which commit broke each (bisect between the last 43/43 head and now) and whether the cause is in the journey script or in the app. A cause in the app gets a failing-first case at the place Bob looks (his Updates line, his plan card) and the fix; a cause in the script gets the script fixed so it reads what Bob sees. Done when the journey passes 43/43 twice in a row." },
  { id: "W8j-sc10-standingaps", severity: "tests", never_cut: false, place: "tail",
    text: "The stand-in planner (testenv/src/bench/plans.ts) still makes plans whose criteria name a file that no task in the plan makes. (1) A leave-out that drops only some of the tasks another Forerunner holds: with only the home page held, the styles task keeps dependsOn [] and still names index.html. (2) A person's change that removes a task whose file a kept task names: removing the page task leaves the logic and README criteria naming index.html. The W8j-ci-sc10retries guard (testenv/test/bench-role-player.test.ts) does not walk these, nor personTask(false), applyChanges' addedTask check template, or the criteria in testenv/src/bench/task-check-play.ts. Fix: planFor and applyChanges drop or rewrite a criterion that names a file outside the task's transitive folder; extend the guard to these plans, red first. Also from the fix report: a capitalised file name ('Sitemap.xml'). Also the .xml urlset lists only index.html when the plan has more pages. Done when the guard walks these plans and the 'Not yet held (W8j-sc10-standingaps)' sentences in docs/maintainers/testing.md (C-10 paragraph) and scripts/bench/README.md (Stand-in model) are removed." },
  { id: "W8j-sc10-sessionengine", severity: "tests", never_cut: false, place: "tail",
    text: "scripts/bench/journeys/session-engine.cjs is stale: it fails at startFromUi on the current UI. Either fix it to drive the current Start flow and run it green, or retire it and remove it from every list that names it (scripts/bench/README.md, docs/maintainers/testing.md, docs/maintainers/validation.md if named)." },
];
const ids = ITEMS.map((i) => i.id);
const sev = (i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}]`;
const line = (i) => `${sev(i)} ${i.id}: ${i.text} ${TAG} ${SRC}`;
const rowOf = (i) => ({ n: i.id, item: line(i), decision: "fix", area: "sk-carried-rest", evidence: EVID, note: `${i.never_cut ? "never cut " : ""}${TAG}` });

const P1 = "/tmp/frbench/phaseE.json", P2 = "/tmp/frbench/wave8-plan.json";
const d = JSON.parse(fs.readFileSync(P1, "utf8"));
const a = d.areas.find((x) => x.key === "sk-carried-rest");
const keep = a.items.map((id, k) => [id, a.problems[k]]).filter(([id, p]) => !(ids.includes(id) && String(p).includes(TAG)));
a.items = keep.map(([id]) => id); a.problems = keep.map(([, p]) => p);
d.triage = d.triage.filter((x) => !(x.area === "sk-carried-rest" && ids.includes(x.n)));
for (const e of ITEMS) {
  if (a.items.includes(e.id)) throw new Error("already present without tag: " + e.id);
  const ln = line(e);
  if (e.place.startsWith("after:")) {
    const anchor = e.place.slice(6); const k = a.items.indexOf(anchor); if (k < 0) throw new Error("anchor " + anchor);
    a.items.splice(k + 1, 0, e.id); a.problems.splice(k + 1, 0, ln);
    const t = d.triage.findIndex((x) => x.area === "sk-carried-rest" && x.n === anchor); if (t < 0) throw new Error("no triage row " + anchor);
    d.triage.splice(t + 1, 0, rowOf(e));
  } else {
    a.items.push(e.id); a.problems.push(ln);
    let j = -1; d.triage.forEach((x, n) => { if (x.area === "sk-carried-rest") j = n; });
    d.triage.splice(j + 1, 0, rowOf(e));
  }
}
const isNc = (p) => /never cut\]/.test(String(p));
const c = { ...(a.counts || {}) };
c.items = a.items.length;
for (const s of Object.keys(c)) if (!["items", "never_cut"].includes(s)) c[s] = a.problems.filter((p) => new RegExp(`^\\[${s}[,\\]]`).test(String(p))).length;
c.never_cut = a.problems.filter(isNc).length;
a.counts = c;
const firstNon = a.problems.findIndex((p) => !isNc(p));
if (a.problems.slice(firstNon).some(isNc)) throw new Error("sk-carried-rest: never-cut items are not one block at the front");
a.size = `One area, ${a.items.length} items, ${c.never_cut} never cut, ${c.major} major. Never-cut items first (money first), then the major items, then as many as room allows in the listed order; say which were reached. Last SK area.`;
a.decisions = (a.decisions || []).filter((x) => !String(x).includes(TAG));
a.decisions.push(`Session lead, 2026-12-06 17:40 UTC ${TAG}: from the W8j-ci-sc10retries fix and its independent check (pass, merged as f03eb14e, docs narrowed in e0870115): W8j-sc10-twopeople (major, check first) after the other majors; W8j-sc10-standingaps and W8j-sc10-sessionengine (tests) at the tail. The intake risk the fix found (a real plan whose criteria name a sibling's file) is a live check in F (/tmp/frbench/plan-step-F-adds.md), not an item here.`);
fs.writeFileSync(P1, JSON.stringify(d, null, 1));

const w = JSON.parse(fs.readFileSync(P2, "utf8"));
const wa = w.areas.find((x) => x.key === "sk-carried-rest");
for (const f of ["problems", "items", "counts", "size", "decisions"]) wa[f] = JSON.parse(JSON.stringify(a[f]));
fs.writeFileSync(P2, JSON.stringify(w, null, 2));

const skRows = d.triage.map((x, n) => [n, x]).filter(([, x]) => x.area === "sk-carried-rest");
console.log("sk-carried-rest", JSON.stringify(a.counts), "rows", skRows.length,
  "order==", JSON.stringify(a.items) === JSON.stringify(skRows.map(([, x]) => x.n)),
  "| twopeople at", a.items.indexOf("W8j-sc10-twopeople"), "| triage total", d.triage.length);
