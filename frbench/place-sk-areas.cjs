// Places the SK sub-run (skills, helpers and the W8j leftovers) into /tmp/frbench/wave8-plan.json and /tmp/frbench/phaseE.json.
// Sources: /tmp/frbench/skills-area-plan.json (skills-run, skills-find, skills-agents, sk-w8j-carried) and
// /tmp/frbench/helpers-area-plan.json (helpers-core, helpers-visible; its skills_plan_changes amend the skills areas).
// sk-w8j-carried is split: sk-carried-nc (never cut, major, money and Quit items) first, sk-carried-rest last.
// Idempotent: it removes its own earlier copies (same keys, triage tagged "(SK)", sub_run "SK") before adding.
// Backups: *.bak-skplace, written only when absent (the first run).
const fs = require("fs");
const TAG = "(SK)";
const W = "/tmp/frbench/wave8-plan.json";
const P = "/tmp/frbench/phaseE.json";
const SF = "/tmp/frbench/skills-area-plan.json";
const HF = "/tmp/frbench/helpers-area-plan.json";
for (const f of [W, P]) if (!fs.existsSync(f + ".bak-skplace")) fs.copyFileSync(f, f + ".bak-skplace");
const s = JSON.parse(fs.readFileSync(SF, "utf8"));
const h = JSON.parse(fs.readFileSync(HF, "utf8"));
const w = JSON.parse(fs.readFileSync(W, "utf8"));
const d = JSON.parse(fs.readFileSync(P, "utf8"));
const copy = (x) => JSON.parse(JSON.stringify(x));
const SKILL_KEYS = ["skills-run", "skills-find", "skills-agents"];
const ORDER = ["sk-carried-nc", "skills-run", "skills-find", "skills-agents", "helpers-core", "helpers-visible", "sk-carried-rest"];
const WAVE = 44;

// 1) The skills areas, each with the helpers plan's changes that touch it (and the plan-wide ones).
const areas = [];
for (const key of SKILL_KEYS) {
  const a = copy(s.areas.find((x) => x.key === key));
  if (!a.key) throw new Error(`${key} missing in ${SF}`);
  a.helpers_plan_changes = h.skills_plan_changes.filter((c) => c.where.includes(key) || !SKILL_KEYS.some((k) => c.where.includes(k)));
  a.helpers_plan_changes_rule = `These changes from ${HF} skills_plan_changes amend this area and decide over its own text where they differ (D10 addenda 2 and 3). Line numbers in both plans were found at older bases: re-find each on your base.`;
  a.plan_file = SF;
  areas.push(a);
}
for (const key of ["helpers-core", "helpers-visible"]) {
  const a = copy(h.areas.find((x) => x.key === key));
  if (!a.key) throw new Error(`${key} missing in ${HF}`);
  a.plan_file = HF;
  areas.push(a);
}

// 2) sk-w8j-carried split in two.
const c = s.areas.find((x) => x.key === "sk-w8j-carried");
if (!c) throw new Error("sk-w8j-carried missing");
const MONEY_QUIT = new Set(["W8j-fxfu-approvalscount", "W8j-rvcr-testingdoc", "W8j-rvcr-allowformat", "W8j-rvcr-readyopenpr", "W8j-chf-keycapscreen", "W8j-chf-fakeoldstore", "W8j-rvquit-keepahead", "W8j-rvquit-eventtext", "W8j-rvquit-mirrorcase", "W8j-rvquit-winhook"]);
const idOf = (p) => { const m = String(p).match(/^\[[^\]]+\]\s*([^:\s]+):/); return m ? m[1] : null; };
const tagOf = (p) => { const m = String(p).match(/^\[([^\]]+)\]/); return m ? m[1] : ""; };
const isFirst = (p) => /never cut/i.test(tagOf(p)) || /^major/i.test(tagOf(p)) || MONEY_QUIT.has(idOf(p));
const nc = c.problems.filter(isFirst), rest = c.problems.filter((p) => !isFirst(p));
const ncCut = nc.filter((p) => /never cut/i.test(tagOf(p))).length, restCut = rest.filter((p) => /never cut/i.test(tagOf(p))).length;
const half = (key, title, probs, never, size) => {
  const a = copy(c);
  Object.assign(a, { key, title, problems: probs, items: probs.map(idOf), counts: { items: probs.length, never_cut: never }, size, sub_run: "SK", wave: WAVE, plan_file: SF, split_from: "sk-w8j-carried" });
  a.decisions = [...(c.decisions || []), `Session lead, 2026-12-04 17:36 UTC ${TAG}: sk-w8j-carried (${c.problems.length} items, ${c.counts && c.counts.never_cut} never cut) is split as its size line says: sk-carried-nc (never cut, the major item, and the money and Quit items) runs first in SK, before the skills areas, because never-cut items come first; sk-carried-rest (tests and words) runs last. This area is ${key}.`];
  return a;
};
areas.unshift(half("sk-carried-nc", "W8j leftovers, first part: never-cut items, the major item, money and Quit", nc, ncCut, `One area, ${nc.length} items, ${ncCut} never cut, 1 major. Never-cut items first, then the major item, then the money and Quit items in the listed order; say which were reached.`));
areas.push(half("sk-carried-rest", "W8j leftovers, second part: tests, races, fake drift and words", rest, restCut, `One area, ${rest.length} items${restCut ? `, ${restCut} never cut` : ", none never cut"}. Never-cut items first if any; then as many as room allows in the listed order; say which were reached. Last SK area.`));
for (const a of areas) { a.sub_run = "SK"; a.wave = WAVE; }
if (areas.map((a) => a.key).join() !== ORDER.join()) throw new Error("order mismatch: " + areas.map((a) => a.key).join());
if (nc.length + rest.length !== c.problems.length) throw new Error("split lost items");

// 3) phaseE.json: areas and triage.
const keys = new Set(ORDER);
d.areas = d.areas.filter((a) => !keys.has(a.key));
for (const a of areas) d.areas.push(copy(a));
d.triage = (d.triage || []).filter((t) => !String(t.note || "").includes(TAG));
for (const a of areas) {
  a.problems.forEach((p, i) => {
    const str = typeof p === "string" ? p : JSON.stringify(p);
    const m = str.match(/^\[([^\]]+)\]\s*([^:]+):\s*/);
    d.triage.push({ n: m ? m[2].trim() : `${a.key}-${i + 1}`, item: str, decision: "fix", area: a.key, evidence: `${a.plan_file} area ${a.split_from || a.key}`, note: `${TAG}${m && /never cut/i.test(m[1]) ? " never cut" : ""}` });
  });
}
d.shared_files_sk = { skills: s.shared_files_rules, helpers: h.shared_files_rules, rule: `Both lists hold; ${HF} skills_plan_changes amend the skills list (items 12-15). Line numbers were found at older bases: re-find them.` };
fs.writeFileSync(P, JSON.stringify(d, null, 1));

// 4) wave8-plan.json: areas and the SK sub_run.
w.areas = w.areas.filter((a) => !keys.has(a.key));
for (const a of areas) w.areas.push(copy(a));
w.sub_runs = w.sub_runs.filter((x) => x.name !== "SK");
w.sub_runs.push({
  name: "SK",
  wave: WAVE,
  keys: ORDER,
  depends_on_sub_runs: ["W8j"],
  note: `SK (session lead, 2026-12-04 17:36 UTC ${TAG}): skills as declared, with helpers per sub-agent (the owner's D10 and its three addenda in /tmp/frbench/owner-decisions-2026-11-09.md: a helper runs one at a time, never writes, gets a subset of its parent's skills, runs on a cheaper model, and its cost counts in the task's budget). Seven areas after W8j's merge, sequential, each from the branch of the one before: before your first change, merge fix/<previous key> into your worktree if it is not already in HEAD (git merge-base --is-ancestor fix/<previous key> HEAD || git merge --no-edit fix/<previous key>); the session lead merges each area into the work branch as soon as its review (and fixup) is done, and the end merge takes the last. Order: sk-carried-nc (W8j leftovers that cannot be cut: money, Quit, a false sentence on the phone, the approvals web app's raw words), skills-run, skills-find, skills-agents (from /tmp/frbench/skills-area-plan.json), helpers-core, helpers-visible (from /tmp/frbench/helpers-area-plan.json), sk-carried-rest (tests and words W8j left). Read both plan files whole (each has check_answers, shared_files_rules, owner_questions, sdk_findings and how_a_person_uses_it); a skills area's spec carries helpers_plan_changes, the helpers plan's amendments to it, which decide where they differ. Both plans' line numbers were found at older bases: re-find every one on your base before you rely on it. Owner questions HQ-1 and HQ-2 (helpers plan) were shown to the owner with default (a) and no answer: build default (a) so the answer can change it in one place. The next free state migration number is the next free one in packages/state/src/migrations on your base (0014 at the SK base unless an earlier SK area took it): skills-agents' migration takes it then. Full validation in every area that touches them: the injection suite with the skill and helper channels on both billing paths, Postgres for a migration (packages/state integration with a throwaway cluster; the W8j merge-4 report /tmp/frbench/runW8-W8j-merge-4.json, field validation, says how). This machine has no Docker: the Linux container suite (helpers-core's copy case) cannot run here; write the case, say so in your report, and put a check_in_the_app step for the final check. Same rules as W8j.`,
});
fs.writeFileSync(W, JSON.stringify(w, null, 2));
console.log("SK areas", ORDER.map((k) => `${k}:${areas.find((a) => a.key === k).problems.length}`).join(" "), "| nc never cut", ncCut, "rest never cut", restCut, "| triage", d.triage.filter((t) => String(t.note).includes(TAG)).length);
console.log("nc items:", nc.map(idOf).join(","));
