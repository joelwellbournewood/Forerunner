// Creates the W8f and W8g areas from /tmp/frbench/w8e-leftovers-routed.json (routing workflow wf_dd955891-49a: route,
// independent check with 15 findings, revise; all accepted) in wave8-plan.json and phaseE.json, with their problems, items,
// triage entries, the shared_files amendments, sub_runs W8f (never-cut areas first) and W8g, F items into
// wave8-plan.json final_check_additions, phase-H items to leftovers-phaseH.json and session-lead items to phaseG-notes.json.
// Session lead, 2026-11-30: the router's proposal is decided: W8e-left-88 and W8e-left-98 (phone, state-service and
// cloud-runner checks that F's planned setup cannot pair) go to phase H, which tests the state service and the phone.
// Idempotent: tagged "(W8e leftovers)".
const fs = require("fs");
const TAG = "(W8e leftovers)";
const R = JSON.parse(fs.readFileSync("/tmp/frbench/w8e-leftovers-routed.json", "utf8"));
const SRC = "Sources: /tmp/frbench/w8e-leftovers-routed.json (routing wf_dd955891-49a, checked and revised) and runW8-W8e-*.json.";
const TO_H = new Set(["W8e-left-88", "W8e-left-98"]);
for (const i of R.items) if (TO_H.has(i.id)) { i.routed_from = i.target; i.target = "phase-H"; }
const ORDER = R.area_order;
const W8F = ORDER.slice(0, 5); // w8f-feed-nc, w8f-start-money, w8f-own-devices, w8f-own-devices-tail, w8f-journey
const W8G = ORDER.slice(5); // w8f-feed-tail, w8f-words-fake, w8f-chat-tail
if (W8F.length !== 5 || W8G.length !== 3) throw new Error("unexpected area_order " + JSON.stringify(ORDER));
const arr = (v) => (Array.isArray(v) ? v.map((x) => (typeof x === "string" ? x : JSON.stringify(x))) : v ? [typeof v === "string" ? v : JSON.stringify(v)] : []);
const str = (v) => (typeof v === "string" ? v : JSON.stringify(v));
const line = (i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}] ${i.id}: ${i.text} ${TAG} ${SRC}`;
const DECISIONS = (R.session_lead_decisions || []).map((d) => `Session lead, ${d.made || "2026-11-30"}: ${d.decision}: ${d.text}`);
const COMMON_DECISION = "Session lead, 2026-11-30: this area was made from W8e's leftovers by the routing workflow wf_dd955891-49a (route, independent check, revise; /tmp/frbench/w8e-leftovers-routed.json). Its never-cut items come first and are never left in not_done; an item a recorded decision rules out is left as a failing case with the quoted decision for the session lead. The owner's feature status table (30 Nov) is information only and adds nothing here.";
const SUBNOTE = {
  W8f: "W8f (session lead, 2026-11-30): the leftovers of W8e, first half: the five areas that carry W8e's never-cut items (w8f-feed-nc all never cut; then money at the start; own devices; their tail; the journey). Sequential, each from the branch of the one before, one merge at the end. The next state migration is 0012 (0011 was W8-own-4); add none unless it cannot be avoided. ADR 0124 is kept for the skills area skills-run; W8f and W8g take ADR numbers from 0125. Shared regions: the 'W8f-*' shared_files rules. The session lead's decisions (a), (b), (c) are in each area's decisions. The owner's skills decision D10 is built later as sub-run SK (/tmp/frbench/skills-area-plan.json): do not take its items.",
  W8g: "W8g (session lead, 2026-11-30): the leftovers of W8e, second half, after W8f is merged: the GitHub feed's tail (one item never cut until disproved), the carried words and the fake daemon's drift, and chat's carried items. Sequential, one merge at the end. Same rules as W8f (migration 0012 only if unavoidable; ADR numbers from 0125 on, after W8f's; SK's items not taken).",
};
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  for (const key of ORDER) {
    const add = R.area_additions[key];
    if (!add) throw new Error("no area_additions for " + key);
    const mine = R.items.filter((i) => i.target === key);
    const ordered = (add.order || []).map((id) => mine.find((i) => i.id === id)).filter(Boolean);
    for (const i of mine) if (!ordered.includes(i)) ordered.push(i);
    const sub = W8F.includes(key) ? "W8f" : "W8g";
    const area = {
      key,
      title: add.title,
      problems: ordered.map(line),
      decisions: [COMMON_DECISION, ...DECISIONS],
      u_entries: [],
      root_causes: [],
      fix_scope: `Wave 8 area ${key}, sub-run ${sub} (wave ${sub === "W8f" ? 39 : 40}). Items in this order: ${ordered.map((i) => i.id).join(", ")}. ${TAG}`,
      files: arr(add.files),
      acceptance: arr(add.acceptance),
      depends_on: arr(add.depends_on),
      handoff_items: [],
      owner_questions: [],
      size: `${str(add.size)} Cut line: ${str(add.cut_line)}`,
      sub_run: sub,
      wave: sub === "W8f" ? 39 : 40,
      items: ordered.map((i) => i.id),
      counts: { items: ordered.length, never_cut: ordered.filter((i) => i.never_cut).length },
    };
    const at = d.areas.findIndex((a) => a.key === key);
    if (at >= 0) d.areas[at] = area;
    else d.areas.push(area);
  }
  const sfKey = P.endsWith("wave8-plan.json") ? "shared_files" : "shared_files_wave8";
  if (!Array.isArray(d[sfKey])) d[sfKey] = [];
  d[sfKey] = d[sfKey].filter((r) => !String(r).includes(TAG));
  for (const am of R.shared_files_amendments || []) d[sfKey].push(`${am.rule}: ${am.text} ${TAG}`);
  if (P.endsWith("phaseE.json")) {
    d.triage = (d.triage || []).filter((t) => !String(t.note || "").includes(TAG));
    for (const i of R.items.filter((x) => ORDER.includes(x.target)))
      d.triage.push({ n: i.id, item: `${i.id}: ${i.text}`, decision: "fix", area: i.target, evidence: SRC, note: `${TAG}${i.never_cut ? " never cut" : ""}` });
  }
  if (Array.isArray(d.sub_runs)) {
    d.sub_runs = d.sub_runs.filter((s) => !["W8f", "W8g"].includes(s.name));
    d.sub_runs.push({ name: "W8f", keys: W8F, wave: 39, note: SUBNOTE.W8f });
    d.sub_runs.push({ name: "W8g", keys: W8G, wave: 40, note: SUBNOTE.W8g });
  }
  if (P.endsWith("wave8-plan.json")) {
    d.final_check_additions = d.final_check_additions || {};
    d.final_check_additions.w8e_leftovers = R.items.filter((i) => i.target === "F").map((i) => ({ id: i.id, run: i.run || i.f_run || "", never_cut: !!i.never_cut, text: i.text }));
    d.leftovers_routing = d.leftovers_routing || {};
    if (typeof d.leftovers_routing === "object" && !Array.isArray(d.leftovers_routing)) d.leftovers_routing.W8e = "Routed by wf_dd955891-49a into W8f (5 areas) and W8g (3 areas); F items under final_check_additions.w8e_leftovers; W8e-left-88 and -98 moved to phase H by the session lead (F's setup has no state service, phone or cloud runner).";
  }
  fs.writeFileSync(P, JSON.stringify(d, null, 1));
}
const H = "/tmp/frbench/leftovers-phaseH.json";
const h = fs.existsSync(H) ? JSON.parse(fs.readFileSync(H, "utf8")) : { why: "Phone-round (phase H) leftovers collected during the desktop round.", items: [] };
h.items = h.items.filter((x) => !String(x.id).startsWith("W8e-left-")).concat(R.items.filter((i) => i.target === "phase-H"));
fs.writeFileSync(H, JSON.stringify(h, null, 1));
const G = "/tmp/frbench/phaseG-notes.json";
const g = fs.existsSync(G) ? JSON.parse(fs.readFileSync(G, "utf8")) : { why: "Session-lead items for phase G (UPDATE-LOG, CHANGELOG, requirements, live checks).", items: [] };
g.items = g.items.filter((x) => !String(x.id).startsWith("W8e-left-")).concat(R.items.filter((i) => i.target === "session-lead"));
fs.writeFileSync(G, JSON.stringify(g, null, 1));
const by = {}; for (const i of R.items) by[i.target] = (by[i.target] || 0) + 1;
console.log("applied", JSON.stringify(by), "W8f", W8F.join(","), "W8g", W8G.join(","));
