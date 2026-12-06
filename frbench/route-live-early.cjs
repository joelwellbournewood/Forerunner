// Routes the early real-model check (session_01RnhAjgSyV2Z76gdRnQa32t, head 7fd4024d, report /tmp/frbench/live-broad/report.json)
// through its triage (/tmp/frbench/live-broad/triage.json, workflow wf_09904a24-fe4): a new area "live-early" (21 items) placed
// right after skills-agents and before helpers-core in phaseE.json, wave8-plan.json and the SK sub-run's keys; three items to
// sk-carried-rest (budgetround never cut beside W8j-mgsk-leftcent, critic-skillread and stopkept-words at the tail).
// Tag "(live-early check)". Idempotent: back up first, run twice, compare md5. Run after route-sk-agents.cjs.
const fs = require("fs");
const TAG = "(live-early check)";
const T = JSON.parse(fs.readFileSync("/tmp/frbench/live-broad/triage.json", "utf8"));
const F = T.final;
const SRC = "Source: /tmp/frbench/live-broad/report.json (real-model check on 7fd4024d) and /tmp/frbench/live-broad/triage.json.";
const EVID = "/tmp/frbench/live-broad/triage.json";
const KEY = "live-early";
const sev = (i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}]`;
const line = (i) => `${sev(i)} ${i.id}: ${i.text} ${TAG} ${SRC}`;

// The area's items, in the consolidator's work order.
const ordered = F.ordered;
const ids = ordered.map((i) => i.id);
if (new Set(ids).size !== ids.length) throw new Error("duplicate ids in ordered");

// Elsewhere items (to sk-carried-rest), texts from the consolidator's reasons.
const ELSE = {
  "W8j-lce-budgetround": { severity: "minor", never_cut: true, place: "after:W8j-mgsk-leftcent" },
  "W8j-lce-critic-skillread": { severity: "minor", never_cut: false, place: "tail" },
  "W8j-lce-stopkept-words": { severity: "words", never_cut: false, place: "tail" },
};
const elsewhere = F.elsewhere.map((e) => {
  const m = ELSE[e.id]; if (!m) throw new Error("unknown elsewhere item " + e.id);
  if (e.area !== "sk-carried-rest") throw new Error(e.id + " routed to " + e.area);
  return { id: e.id, severity: m.severity, never_cut: m.never_cut, place: m.place, text: e.why };
});
const elseIds = elsewhere.map((e) => e.id);

const counts = (items) => {
  const c = { items: items.length };
  for (const i of items) c[i.severity] = (c[i.severity] || 0) + 1;
  c.never_cut = items.filter((i) => i.never_cut).length;
  return c;
};

function buildArea(base) {
  const c = counts(ordered);
  return {
    key: KEY,
    title: F.area.title,
    problems: ordered.map(line),
    decisions: [
      `Session lead, 2026-12-06 10:45 UTC ${TAG}: the owner raised the real-model check budget to USD 100 in total ("feel free to increase budget for checks up to 100"); the early check ran in its own session at 7fd4024d for USD 1.38 (cap 30) and found 27 problems. Triage (wf_09904a24-fe4) confirmed each in the code: ${ordered.length} here, ${F.duplicates.length} merged into these (findings ${F.duplicates.map((d) => d.finding_index).join(", ")}), ${elsewhere.length} to sk-carried-rest (${elseIds.join(", ")}). Placed before helpers-core: what a person reads in chat and every money figure come before a new feature.`,
      "Regressions named in the items: W8j-lce-retrylogcost (L4-money-110 fixed only the paused-run case), W8j-lce-goaheadfloor (L4-chat-201), W8j-lce-factdates (L4-chat-101). Each gets a case that would have caught the regression.",
      "Not reached on the real model in the early check (re-check after this area, within the USD 100): a pause in the middle of work at a task budget after the wrap-up, and a stop in the middle of work at the monthly cap.",
      ...F.changes.map((x) => `Triage change: ${x}`),
    ],
    root_causes: F.area.root_causes,
    fix_scope: F.area.fix_scope,
    files: F.area.files,
    acceptance: F.area.acceptance,
    depends_on: ["skills-agents merged and pushed (CI and the Desktop app workflow green on Windows and Linux) as this area's base.", "The stop fix (W8j-sgfu-stopmiss, -laterow, -stopcleanup, W8j-wf-firstfail, W8j-ci-uiwinsplit) merged first if it is done; otherwise from skills-agents' merged head."],
    handoff_items: [],
    owner_questions: [],
    size: `One area, ${c.items} items, ${c.never_cut} never cut, ${c.major || 0} major. Never-cut items first (money first), then the major items, then as many as room allows in the listed order; say which were reached.`,
    cut_line: "Never-cut items and the major W8j-lce-goaheadfloor may not be cut. Minor items and words may end in not_done with the reason.",
    u_entries: [],
    sub_run: "SK",
    wave: base && base.wave !== undefined ? base.wave : 44,
    items: ids,
    counts: c,
    evidence: EVID,
  };
}

function placeArea(areas) {
  const out = areas.filter((a) => a.key !== KEY);
  const hc = out.findIndex((a) => a.key === "helpers-core");
  if (hc < 0) throw new Error("helpers-core not found");
  out.splice(hc, 0, buildArea(out[hc]));
  return out;
}

// --- phaseE.json
const P1 = "/tmp/frbench/phaseE.json", P2 = "/tmp/frbench/wave8-plan.json";
const d = JSON.parse(fs.readFileSync(P1, "utf8"));
d.areas = placeArea(d.areas);
// triage rows: remove ours, add the area's before helpers-core's first row
d.triage = d.triage.filter((x) => !String(x.note || "").includes(TAG));
const rowOf = (i, area) => ({ n: i.id, item: line(i), decision: "fix", area, evidence: EVID, note: `${i.never_cut ? "never cut " : ""}${TAG}` });
const h0 = d.triage.findIndex((x) => x.area === "helpers-core");
if (h0 < 0) throw new Error("no helpers-core triage row");
d.triage.splice(h0, 0, ...ordered.map((i) => rowOf(i, KEY)));

// sk-carried-rest: remove ours, then place
const a = d.areas.find((x) => x.key === "sk-carried-rest");
const keep = a.items.map((id, k) => [id, a.problems[k]]).filter(([id, p]) => !(elseIds.includes(id) && String(p).includes(TAG)));
a.items = keep.map(([id]) => id); a.problems = keep.map(([, p]) => p);
d.triage = d.triage.filter((x) => !(x.area === "sk-carried-rest" && elseIds.includes(x.n)));
for (const e of elsewhere) {
  const ln = line(e);
  if (e.place.startsWith("after:")) {
    const anchor = e.place.slice(6); const k = a.items.indexOf(anchor); if (k < 0) throw new Error("anchor " + anchor);
    a.items.splice(k + 1, 0, e.id); a.problems.splice(k + 1, 0, ln);
    const t = d.triage.findIndex((x) => x.area === "sk-carried-rest" && x.n === anchor); if (t < 0) throw new Error("no triage row " + anchor);
    d.triage.splice(t + 1, 0, rowOf(e, "sk-carried-rest"));
  } else {
    a.items.push(e.id); a.problems.push(ln);
    let j = -1; d.triage.forEach((x, n) => { if (x.area === "sk-carried-rest") j = n; });
    d.triage.splice(j + 1, 0, rowOf(e, "sk-carried-rest"));
  }
}
// recount sk-carried-rest the same way route-sk-agents.cjs does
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
a.decisions.push(`Session lead, 2026-12-06 10:45 UTC ${TAG}: from the early real-model check's triage, ${elseIds.join(", ")} (budgetround never cut, beside W8j-mgsk-leftcent and built with its floor helper; stopkept-words built with W8j-rvcr-readyopenpr as one reviewPending sentence; critic-skillread at the tail).`);
fs.writeFileSync(P1, JSON.stringify(d, null, 1));

// --- wave8-plan.json
const w = JSON.parse(fs.readFileSync(P2, "utf8"));
w.areas = placeArea(w.areas);
const wa = w.areas.find((x) => x.key === "sk-carried-rest");
for (const f of ["problems", "items", "counts", "size", "decisions"]) wa[f] = JSON.parse(JSON.stringify(a[f]));
const sk = w.sub_runs.find((s) => s.name === "SK");
sk.keys = sk.keys.filter((k) => k !== KEY);
sk.keys.splice(sk.keys.indexOf("helpers-core"), 0, KEY);
fs.writeFileSync(P2, JSON.stringify(w, null, 2));

// --- report
const rows = d.triage.map((x, n) => [n, x]).filter(([, x]) => x.area === KEY);
const contiguous = rows[rows.length - 1][0] - rows[0][0] + 1 === rows.length;
const skRows = d.triage.map((x, n) => [n, x]).filter(([, x]) => x.area === "sk-carried-rest");
console.log(KEY, JSON.stringify(counts(ordered)), "rows", rows.length, "contiguous", contiguous,
  "| order:", d.areas.map((x) => x.key).slice(-5).join(","), "| SK keys:", sk.keys.join(","),
  "| sk-carried-rest", JSON.stringify(a.counts), "rows", skRows.length, "order==", JSON.stringify(a.items) === JSON.stringify(skRows.map(([, x]) => x.n)),
  "| triage total", d.triage.length);
