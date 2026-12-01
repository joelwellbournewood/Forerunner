// Creates and extends the W8g and W8h areas from /tmp/frbench/w8f-leftovers-routed.json (routing workflow
// wf_908bcf09-bc1: route, two independent checks (coverage and never-cut; ownership and sizing) with 23 findings, all
// accepted in the revise) in wave8-plan.json and phaseE.json: new areas, the existing W8g areas' items and order
// extended, triage entries, the shared_files amendments, sub_runs W8g (the five areas that carry never-cut items, wave 40)
// and W8h (the other three, wave 41) replacing the old W8g entry, F items into wave8-plan.json final_check_additions,
// phase-H items to leftovers-phaseH.json and session-lead items to phaseG-notes.json.
// Session lead, 2026-12-01: decisions (i), (j), (k) below are recorded in the routed file first.
// Idempotent: tagged "(W8f leftovers)".
const fs = require("fs");
const TAG = "(W8f leftovers)";
const RP = "/tmp/frbench/w8f-leftovers-routed.json";
const R = JSON.parse(fs.readFileSync(RP, "utf8"));
const SRC = "Sources: /tmp/frbench/w8f-leftovers-routed.json (routing wf_908bcf09-bc1, two independent checks, revised) and runW8-W8f-*.json.";

// --- Session lead's decisions of 2026-12-01 on the items the routing left for the session lead ---
const NEW_DECISIONS = [
  { decision: "(i) W8f-left-1: rule (A)", made: "2026-12-01, session lead", text: "When GitHub cannot be reached, the work goes on: a task whose copy is already here runs, its paid work is kept as a pending push, and the task reads in_review or done with a label in words (no URL, no error code), as docs/user-guide.md:161 and :2196 promise and the failing case /tmp/frbench/w8f-journey-W8e-left-46-failing-case.patch asserts. A task that cannot begin without GitHub (no copy yet, so the clone fails before any model call) waits with no paid run and says so in words. Rule (B) is not taken." },
  { decision: "(j) W8f-left-69: no Inbox card for a task that waits for another Forerunner's pull request", made: "2026-12-01, session lead", text: "Option (1): no card. There is nothing for the person to answer, and their Forerunner never writes to the other person's pull request, so a card would be noise. The wait is said where the task is seen: its Tasks row and drawer (W8f-left-4 builds them), Next, the Overview's Ready line and the session log, in one set of exact words. W8e-left-43's acceptance line ('its card') reads as the task's own row and drawer. w8g-github-work appends a dated amendment line to ADR 0122 recording this." },
  { decision: "(k) W8f-left-62: the config.json bind with no desktop row stays able to rename", made: "2026-12-01, session lead", text: "Not refused. It is reachable only where no desktop app ever ran on that store as that person (every desktop app registers its row at start), so in the app it is a CLI one-shot or a test; refusing it risks a false refusal of the person's own name on their own install (W8e-left-32's never-cut side), and the owner's words are 'if multiple people will be running it they will be using their own api and subscription and running it on their pc'. W8f-left-10 leaves humanMadeHere's config/email branch as it is; the session lead records this in ADR 0123's history at hand-over." },
  { decision: "(l) Sub-runs", made: "2026-12-01, session lead", text: "The eight routed areas run as two sub-runs, as W8e's leftovers did: W8g (wave 40) = the five areas that carry never-cut items, in the routed order (w8g-github-work, w8g-own-devices, w8f-feed-tail, w8g-start-money, w8g-journey-tail); W8h (wave 41) = w8g-start-tail, w8f-words-fake, w8f-chat-tail, from W8g's merge. SK and the helpers come after W8h." },
];
R.session_lead_decisions = (R.session_lead_decisions || []).filter((d) => !/^\((i|j|k|l)\) /.test(d.decision || "")).concat(NEW_DECISIONS);
for (const id of ["W8f-left-69", "W8f-left-62"]) {
  const it = R.items.find((x) => x.id === id);
  if (it && !/Decided 2026-12-01/.test(it.text)) it.text += ` Decided 2026-12-01 by the session lead: see session_lead_decisions ${id === "W8f-left-69" ? "(j)" : "(k)"}.`;
}
fs.writeFileSync(RP, JSON.stringify(R, null, 1));

const ORDER = R.w8g_order;
const W8G = ORDER.slice(0, 5);
const W8H = ORDER.slice(5);
if (W8G.join() !== "w8g-github-work,w8g-own-devices,w8f-feed-tail,w8g-start-money,w8g-journey-tail" || W8H.join() !== "w8g-start-tail,w8f-words-fake,w8f-chat-tail")
  throw new Error("unexpected w8g_order " + JSON.stringify(ORDER));
const subOf = (k) => (W8G.includes(k) ? "W8g" : "W8h");
const waveOf = (k) => (W8G.includes(k) ? 40 : 41);
const arr = (v) => (Array.isArray(v) ? v.map((x) => (typeof x === "string" ? x : JSON.stringify(x))) : v ? [typeof v === "string" ? v : JSON.stringify(v)] : []);
const str = (v) => (typeof v === "string" ? v : JSON.stringify(v));
const line = (i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}] ${i.id}: ${i.text} ${TAG} ${SRC}`;
const DECISIONS = (R.session_lead_decisions || []).map((d) => `Session lead, ${d.made || "2026-12-01"}: ${d.decision}: ${d.text}`);
const COMMON_DECISION = "Session lead, 2026-12-01: this area was made or extended from W8f's leftovers by the routing workflow wf_908bcf09-bc1 (route, two independent checks, revise; /tmp/frbench/w8f-leftovers-routed.json). Its never-cut items come first and are never left in not_done; an item a recorded decision rules out is left as a failing case with the quoted decision for the session lead. The owner's feature status table (30 Nov) is information only and adds nothing here.";
const SUBNOTE = {
  W8g: `W8g (session lead, 2026-12-01): the leftovers of W8f (and the three W8g areas planned from W8e's leftovers), first half: the five areas that carry never-cut items (w8g-github-work: GitHub unreachable at a start, the other's same work merged, a waiting task's row; w8g-own-devices: a review's claim, another device that is gone, the own computer's rename; w8f-feed-tail with W8e-left-95's hand-over; w8g-start-money; w8g-journey-tail with decision (e)'s test). Sequential, each from the branch of the one before, one merge at the end. Base 065fe44 (W8f merged). The next state migration is ${R.next_migration || "0012"}; add none unless it cannot be avoided. ADR 0124 is kept for the skills area skills-run; W8g and W8h take ADR numbers from 0125. Shared regions: the 'W8g-*' shared_files rules (they replace W8f-10 for intake.ts) and the 'W8f-*' rules where W8g's do not speak. The session lead's decisions (a) to (l) are in each area's decisions. SK and the helpers come after W8h: do not take their items (/tmp/frbench/skills-area-plan.json, /tmp/frbench/helpers-area-plan.json).`,
  W8h: "W8h (session lead, 2026-12-01): the leftovers' second half, after W8g is merged: w8g-start-tail (the start-money tail and the W8e-left-39 tests bundle), w8f-words-fake (carried words and the fake daemon's drift) and w8f-chat-tail (chat's carried items). None carries a never-cut item. Sequential, one merge at the end. Same rules as W8g (migration only if unavoidable; ADR numbers from 0125 on, after W8g's; SK's and the helpers' items not taken).",
};
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  fs.copyFileSync(P, P + ".bak-w8g");
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  for (const key of ORDER) {
    const add = R.area_additions[key];
    if (!add) throw new Error("no area_additions for " + key);
    const mine = R.items.filter((i) => i.target === key);
    const sub = subOf(key);
    const wave = waveOf(key);
    const at = d.areas.findIndex((a) => a.key === key);
    if (add.new || at < 0) {
      const ordered = (add.order || []).map((id) => mine.find((i) => i.id === id)).filter(Boolean);
      for (const i of mine) if (!ordered.includes(i)) ordered.push(i);
      const area = {
        key,
        title: add.title,
        problems: ordered.map(line),
        decisions: [COMMON_DECISION, ...DECISIONS],
        u_entries: [],
        root_causes: [],
        fix_scope: `Wave 8 area ${key}, sub-run ${sub} (wave ${wave}). Items in this order: ${ordered.map((i) => i.id).join(", ")}. ${TAG}`,
        files: arr(add.files),
        acceptance: arr(add.acceptance),
        depends_on: arr(add.depends_on),
        handoff_items: [],
        owner_questions: [],
        size: `${str(add.size)} Cut line: ${str(add.cut_line)}`,
        sub_run: sub,
        wave,
        items: ordered.map((i) => i.id),
        counts: { items: ordered.length, never_cut: ordered.filter((i) => i.never_cut).length },
      };
      if (at >= 0) d.areas[at] = area;
      else d.areas.push(area);
    } else {
      // An existing W8g area (planned from W8e's leftovers): keep its items, add the routed W8f items, rebuild the order.
      const a = d.areas[at];
      const oldProblems = (a.problems || []).filter((p) => !String(p).includes(TAG));
      const lineById = new Map();
      for (const p of oldProblems) { const m = String(p).match(/\] (W8[a-z]-left-\d+):/); if (m) lineById.set(m[1], p); }
      for (const i of mine) lineById.set(i.id, line(i));
      const order = (add.order || []).filter((id) => lineById.has(id));
      for (const id of lineById.keys()) if (!order.includes(id)) order.push(id);
      const unkeyed = oldProblems.filter((p) => !/\] (W8[a-z]-left-\d+):/.test(String(p)));
      a.problems = [...order.map((id) => lineById.get(id)), ...unkeyed];
      a.items = order;
      const ncOld = oldProblems.filter((p) => /never cut\]/.test(String(p))).map((p) => (String(p).match(/\] (W8[a-z]-left-\d+):/) || [])[1]).filter(Boolean);
      const ncNew = mine.filter((i) => i.never_cut).map((i) => i.id);
      a.counts = { items: order.length, never_cut: new Set([...ncOld, ...ncNew]).size };
      a.files = [...new Set([...(a.files || []).filter((f) => !String(f).includes(TAG)), ...arr(add.files).map((f) => `${f} ${TAG}`)])];
      a.acceptance = [...new Set([...(a.acceptance || []).filter((f) => !String(f).includes(TAG)), ...arr(add.acceptance).map((f) => `${f} ${TAG}`)])];
      if (add.size || add.cut_line) a.size = `${str(add.size || a.size)} Cut line: ${str(add.cut_line || "")} ${TAG}`;
      a.decisions = [...(a.decisions || []).filter((x) => !String(x).includes("wf_908bcf09-bc1") && !/^Session lead, 2026-12-01: \((i|j|k|l)\)/.test(String(x))), COMMON_DECISION, ...DECISIONS.filter((x) => /: \((e|i|j|k|l)\) /.test(x) || /\(d\) W8e-left-95/.test(x))];
      a.sub_run = sub;
      a.wave = wave;
      a.fix_scope = `Wave 8 area ${key}, sub-run ${sub} (wave ${wave}). Items in this order: ${order.join(", ")}. Planned from W8e's leftovers, extended from W8f's ${TAG}`;
    }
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
    d.sub_runs = d.sub_runs.filter((s) => !["W8g", "W8h"].includes(s.name));
    d.sub_runs.push({ name: "W8g", keys: W8G, wave: 40, note: SUBNOTE.W8g });
    d.sub_runs.push({ name: "W8h", keys: W8H, wave: 41, note: SUBNOTE.W8h });
  }
  if (P.endsWith("wave8-plan.json")) {
    d.final_check_additions = d.final_check_additions || {};
    d.final_check_additions.w8f_leftovers = R.items.filter((i) => i.target === "F").map((i) => ({ id: i.id, run: i.run || "", never_cut: !!i.never_cut, text: i.text }));
    d.leftovers_routing = d.leftovers_routing || {};
    if (typeof d.leftovers_routing === "object" && !Array.isArray(d.leftovers_routing)) d.leftovers_routing.W8f = "Routed by wf_908bcf09-bc1 (route, two checks, revise; 23 findings accepted) into W8g (5 areas: w8g-github-work, w8g-own-devices, w8f-feed-tail, w8g-start-money, w8g-journey-tail) and W8h (w8g-start-tail, w8f-words-fake, w8f-chat-tail); F items under final_check_additions.w8f_leftovers; phase-H and session-lead items in their files; session lead's decisions (i) to (l) of 2026-12-01.";
  }
  fs.writeFileSync(P, JSON.stringify(d, null, 1));
}
const H = "/tmp/frbench/leftovers-phaseH.json";
const h = fs.existsSync(H) ? JSON.parse(fs.readFileSync(H, "utf8")) : { why: "Phone-round (phase H) leftovers collected during the desktop round.", items: [] };
h.items = h.items.filter((x) => !String(x.id).startsWith("W8f-left-")).concat(R.items.filter((i) => i.target === "phase-H"));
fs.writeFileSync(H, JSON.stringify(h, null, 1));
const G = "/tmp/frbench/phaseG-notes.json";
const g = fs.existsSync(G) ? JSON.parse(fs.readFileSync(G, "utf8")) : { why: "Session-lead items for phase G (UPDATE-LOG, CHANGELOG, requirements, live checks).", items: [] };
g.items = g.items.filter((x) => !String(x.id).startsWith("W8f-left-")).concat(R.items.filter((i) => i.target === "session-lead"));
fs.writeFileSync(G, JSON.stringify(g, null, 1));
const by = {}; for (const i of R.items) by[i.target] = (by[i.target] || 0) + 1;
console.log("applied", JSON.stringify(by), "W8g", W8G.join(","), "W8h", W8H.join(","));
