// Routes what W8j's w8j-start-truth (area 3) fix stage left (session lead, 2026-12-04 08:12 UTC): fix 289f02c3,
// not_done (none) and new_problems (4: two words, two bench notes). A REVIEW SECTION follows once the review is in.
// Tag "(w8j-start-truth rest)". Idempotent: run it twice, the second run changes nothing.
const fs = require("fs");
const TAG = "(w8j-start-truth rest)";
const SRC = "Source: runW8-W8j-fix-w8j-start-truth.json (289f02c3) new_problems.";
const MINOR = [
  { id: "W8j-st-docsform", area: "w8j-plain-words", severity: "words", text: "The header's Done line says the docs pull request in two forms: with GitHub up and the docs pull request waiting, '1 pull request and the docs one wait for you to merge'; with a kept pull request too, the docs one is folded into the count: '2 pull requests wait for you; 1 pull request opens later.' Both are true; use one form (projectStatusLine in packages/runtime/src/daemon/project-status.ts), within the line's length limit, and a case for each set-up (w8j-start-truth bench 2a vs 2b)." },
  { id: "W8j-st-unreachcount", area: "w8j-plain-words", severity: "words", text: "With GitHub unreachable, the header says '2 pull requests wait for you' (true, from the store) while the Overview says 'GitHub did not answer, so the pull requests are not listed.', so the person cannot check the count. Name them where the Overview can (from the store, marked as last seen) or say in the header that they are listed once GitHub answers; one sentence each, a real-daemon case with GitHub cut (st-after/03-after-kept-one.png)." },
];
const G = [
  { id: "W8j-st-changelog", note: "UPDATE-LOG and CHANGELOG lines for w8j-start-truth: /tmp/frbench/runW8-W8j-fix-w8j-start-truth.json notes_for_other_areas items 10 (UPDATE-LOG) and 11 (four CHANGELOG lines: header counts only pull requests waiting for your Merge; Start dialog says when it is filling in and names the waiting pull requests a Start opens; a session's budget stays the CHF you typed; 'Nothing was left to run.'). Migration 0013-session-cap-chf. " + TAG },
];
const FINAL = { id: "W8j-st-notes", run: "F-W8-1", never_cut: false, text: "w8j-start-truth notes: session/triggers.ts startBudgetAt is the one helper from a named CHF (or the default) to USD at the moment's rate; POST /sessions and GET /projects/:id/start-check take budgetChfMicro (budgetUsdMicro still accepted for old callers); migration 0013 adds session.budget_cap_chf_micro (old rows filled at 0.80); a kept start without CHF is read at 0.80. Bench readers: the bench UI runs Vite's dev server under React StrictMode, so every mount-time read is sent twice and the first aborted (2 reads per open on the bench = 1 in a release build). The recorder's step() settles before a screenshot, so a 'dialog as it opens' shot shows the answered state; the text capture before it holds the empty field. F checks a Start at 1.25 keeps the typed CHF on the real-model run. " + TAG };
const line = (i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}] ${i.id}: ${i.text} ${TAG} ${SRC}`;
const ALL = [...MINOR];
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  const touched = [...new Set(ALL.map((i) => i.area))];
  for (const k of touched) {
    const a = d.areas.find((x) => x.key === k); if (!a) throw new Error(`${k} not in ${P}`);
    a.problems = a.problems.filter((p) => !String(p).includes(TAG)); a.items = a.items.filter((x) => !ALL.some((i) => i.id === x));
  }
  const isNc = (p) => /never cut\]/.test(String(p));
  for (const i of MINOR) { const a = d.areas.find((x) => x.key === i.area); a.problems.push(line(i)); a.items.push(i.id); }
  for (const k of touched) {
    const a = d.areas.find((x) => x.key === k);
    a.counts = { items: a.items.length, never_cut: a.problems.filter(isNc).length };
    a.decisions = (a.decisions || []).filter((x) => !String(x).includes(TAG));
    a.decisions.push(`Session lead, 2026-12-04 08:12 UTC ${TAG}: from w8j-start-truth's fix report: ${ALL.filter((i) => i.area === k).map((i) => i.id).join(", ")}.`);
    if (k === "w8j-plain-words") a.size = `One area, ${a.items.length} items, none never cut (words). Last W8j area: as many as room allows, in the listed order; say which were reached.`;
  }
  if (Array.isArray(d.triage)) {
    d.triage = d.triage.filter((t) => !String(t.note || "").includes(TAG));
    d.triage.push(...ALL.map((i) => ({ n: i.id, item: `${i.id}: ${i.text}`, decision: "fix", area: i.area, evidence: SRC, note: TAG })));
  }
  if (d.final_check_additions) {
    if (!Array.isArray(d.final_check_additions.w8j_leftovers)) d.final_check_additions.w8j_leftovers = [];
    d.final_check_additions.w8j_leftovers = d.final_check_additions.w8j_leftovers.filter((x) => x.id !== FINAL.id);
    d.final_check_additions.w8j_leftovers.push(FINAL);
  }
  fs.writeFileSync(P, JSON.stringify(d, null, 2));
  for (const k of touched) { const a = d.areas.find((x) => x.key === k); console.log(P.split("/").pop(), k, JSON.stringify(a.counts)); }
}
{
  const GF = "/tmp/frbench/phaseG-notes.json";
  const g = JSON.parse(fs.readFileSync(GF, "utf8"));
  g.items = g.items.filter((x) => !String(x.note || "").includes(TAG)); g.items.push(...G);
  fs.writeFileSync(GF, JSON.stringify(g, null, 2)); console.log("phaseG notes", g.items.length);
}

// ===== REVIEW SECTION (session lead, 2026-12-04 09:00 UTC): review:w8j-start-truth was fix-needed (B1: no real-daemon case
// for GET /projects/:id/start-check with budgetChfMicro; the fixup fixes it). Its non-blocking items: NB0 (money, never cut),
// NB4 (a misleading status line, never cut), NB1, NB6, NB7 (others); NB2 and NB3 are W8j-st-docsform and W8j-st-unreachcount
// (evidence added), NB5 is the merge's conflicts, NB8 is in W8j-st-notes. If the fixup's report says it fixed one of these,
// the MERGE SECTION drops it. Tag "(w8j-start-truth review rest)". Idempotent; runs after the section above.
{
  const RTAG = "(w8j-start-truth review rest)";
  const RSRC = "Source: runW8-W8j-review-w8j-start-truth.json (review of 289f02c3, fix-needed) non_blocking.";
  const RNC = [
    { id: "W8j-rvst-planapproval", area: "w8j-carried-rest", severity: "minor", never_cut: true, text: "Money (never cut; review NB0): plan-approval.ts about line 374 starts an approved plan with only budgetUsdMicro: filing.budget_cap_usd_micro, while the cloud runner's twin carries the CHF. startBudgetAt turns it back at the day's rate, so today the result is the same CHF to within one micro, but it breaks the one-helper rule (a session's budget is the CHF the person set). Pass filing.budget_cap_chf_micro (budgetChfMicro) to startBudgetAt; a case that approves a plan at 1.25 and reads the session's CHF cap exactly." },
    { id: "W8j-rvst-nothingran", area: "w8j-plain-words", severity: "words", never_cut: true, text: "A status line that says something else happened (never cut; review NB4): a Start that found every task done ends with the session page's status 'Ended: nothing could run', while the Overview's Last result and the summary say 'Nothing was left to run.' 'Nothing could run' is the wording kept for a project with open tasks that cannot run (session/result.ts), so here it reads as a problem. One sentence for one fact: the session page says 'Ended: nothing was left to run' (or the summary's words); a real-daemon case through the client for the session page's status." },
  ];
  const RMINOR = [
    { id: "W8j-rvst-opensvague", area: "w8j-plain-words", severity: "words", text: "The header's short Done form says '1 pull request opens later' while Next and the long form say 'opens at your next Start once GitHub answers' (review NB1). Both true; say when in the short form too if it fits the line's limit, or keep 'later' and say it in the same words as Next where there is room." },
    { id: "W8j-rvst-queuedstart", area: "w8j-carried-rest", severity: "minor", text: "While a session runs, Home and the project header offer no Start (the header shows 'Open running session'); only the command palette reaches the queued Start (review NB6, pre-existing). Offer 'Start after this session' beside 'Open running session' where the header has room, or say in the running session's page how to queue the next Start; a UI case." },
    { id: "W8j-rvst-adrread", area: "w8j-plain-words", severity: "docs", text: "ADR 0008 says a running session keeps its start USD, but SessionRepo.decode rebuilds budget_cap_usd_micro from the CHF column on every read; enforcement uses the runner's in-memory cap, so the outcome is the same (review NB7). Amend ADR 0008 (dated) to say which figure each reader uses: the runner's cap fixed at start, the store's USD rebuilt at the reader's rate for display only." },
  ];
  const rline = (i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}] ${i.id}: ${i.text} ${RTAG} ${RSRC}`;
  const ALLR = [...RNC, ...RMINOR];
  const EVID = { "W8j-st-docsform": " Review NB2 saw it too ('2 pull requests and 1 task wait for you on the Overview'; pre-existing since W8h-wr7-doneline).", "W8j-st-unreachcount": " Review NB3 saw it too (the Overview explains the gap, so the count is not false)." };
  for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
    const d = JSON.parse(fs.readFileSync(P, "utf8"));
    const touched = [...new Set(ALLR.map((i) => i.area))];
    for (const k of touched) { const a = d.areas.find((x) => x.key === k); if (!a) throw new Error(`${k} not in ${P}`); a.problems = a.problems.filter((p) => !String(p).includes(RTAG)); a.items = a.items.filter((x) => !ALLR.some((i) => i.id === x)); }
    { const a = d.areas.find((x) => x.key === "w8j-plain-words");
      a.problems = a.problems.map((p) => { for (const [id, ev] of Object.entries(EVID)) { if (String(p).includes(`] ${id}:`) && !String(p).includes(ev.trim())) return String(p).replace(` ${TAG}`, `${ev} ${TAG}`); } return p; }); }
    const isNc = (p) => /never cut\]/.test(String(p));
    for (const i of RNC) {
      const a = d.areas.find((x) => x.key === i.area);
      let pi = 0; while (pi < a.problems.length && isNc(a.problems[pi])) pi++;
      a.problems.splice(pi, 0, rline(i));
      const ncIds = a.items.filter((x) => x !== i.id && a.problems.some((p) => isNc(p) && String(p).includes(`] ${x}:`)));
      let ii = 0; while (ii < a.items.length && ncIds.includes(a.items[ii])) ii++;
      a.items.splice(ii, 0, i.id);
    }
    for (const i of RMINOR) { const a = d.areas.find((x) => x.key === i.area); a.problems.push(rline(i)); a.items.push(i.id); }
    for (const k of touched) {
      const a = d.areas.find((x) => x.key === k);
      a.counts = { items: a.items.length, never_cut: a.problems.filter(isNc).length };
      a.decisions = (a.decisions || []).filter((x) => !String(x).includes(RTAG));
      a.decisions.push(`Session lead, 2026-12-04 09:00 UTC ${RTAG}: from the w8j-start-truth review: ${ALLR.filter((i) => i.area === k).map((i) => i.id).join(", ")}.${k === "w8j-plain-words" ? " Never-cut items first (W8j-rvst-nothingran), then the rest in the listed order." : ""}`);
      if (k === "w8j-carried-rest") a.size = `One area, ${a.items.length} items, ${a.counts.never_cut} never cut. Never-cut items first; then as many as room allows in the listed order; say which were reached.`;
      if (k === "w8j-plain-words") a.size = `One area, ${a.items.length} items, ${a.counts.never_cut} never cut. Last W8j area: never-cut items first, then as many as room allows, in the listed order; say which were reached.`;
    }
    if (Array.isArray(d.triage)) {
      d.triage = d.triage.filter((t) => !String(t.note || "").includes(RTAG));
      d.triage.push(...ALLR.map((i) => ({ n: i.id, item: `${i.id}: ${i.text}`, decision: "fix", area: i.area, evidence: RSRC, note: `${RTAG}${i.never_cut ? " never cut" : ""}` })));
    }
    fs.writeFileSync(P, JSON.stringify(d, null, 2));
    for (const k of touched) { const a = d.areas.find((x) => x.key === k); console.log(P.split("/").pop(), k, JSON.stringify(a.counts), a.items.slice(0, 12).join(",")); }
  }
  const NCF = "/tmp/frbench/w8h-never-cut.json";
  const n = JSON.parse(fs.readFileSync(NCF, "utf8")); const arr = Array.isArray(n) ? n : n.items;
  const keep = arr.filter((x) => !String(JSON.stringify(x)).includes(RTAG)); keep.push(...RNC.map((i) => ({ ...i, note: RTAG })));
  fs.writeFileSync(NCF, JSON.stringify(Array.isArray(n) ? keep : { ...n, items: keep }, null, 2)); console.log("never-cut list", keep.length);
}

// ===== FIXUP PART (session lead, 2026-12-04 09:38 UTC): fixup:w8j-start-truth (51133b65, runW8-W8j-fixup-w8j-start-truth.json)
// fixed review B1 only (a test-only change); its not_done is the review's non-blocking list, all routed above. Its second
// new problem is money (rounding): routed never cut. Tag "(w8j-start-truth fixup rest)". Idempotent.
{
  const FTAG = "(w8j-start-truth fixup rest)";
  const FSRC = "Source: runW8-W8j-fixup-w8j-start-truth.json (51133b65) new_problems.";
  const FNC = [
    { id: "W8j-fxst-floorfirst", area: "w8j-plain-words", severity: "minor", never_cut: true, text: "Money (never cut; seen by the w8j-start-truth fixup on the bench at 0.70): the start check's workBudget CHF reads 3_999_999 and 6_399_999 because its USD is floored first (5_714_285 and 9_142_856) and then converted back. formatChf rounds to the cent, so the dialog still says CHF 4.00 and CHF 6.40 and no screen is wrong today, but a CHF figure built back from a floored USD can fall one micro short of what the person set. Build the CHF figures the start check returns from the CHF (the budget's CHF less the reserve's CHF), not back from the floored USD; a case at 0.70 that reads workBudget.chfMicro exactly (4_000_000 and 6_400_000)." },
  ];
  const fline = (i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}] ${i.id}: ${i.text} ${FTAG} ${FSRC}`;
  for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
    const d = JSON.parse(fs.readFileSync(P, "utf8"));
    for (const k of ["w8j-carried-rest", "w8j-plain-words"]) { const z = d.areas.find((x) => x.key === k); if (!z) throw new Error(`${k} not in ${P}`); z.problems = z.problems.filter((p) => !String(p).includes(FTAG)); z.items = z.items.filter((x) => !FNC.some((i) => i.id === x)); z.decisions = (z.decisions || []).filter((x) => !String(x).includes(FTAG)); const isNc0 = (p) => /never cut\]/.test(String(p)); z.counts = { items: z.items.length, never_cut: z.problems.filter(isNc0).length }; if (k === "w8j-carried-rest") z.size = `One area, ${z.items.length} items, ${z.counts.never_cut} never cut. Never-cut items first; then as many as room allows in the listed order; say which were reached.`; }
    const a = d.areas.find((x) => x.key === "w8j-plain-words");
    const isNc = (p) => /never cut\]/.test(String(p));
    for (const i of FNC) {
      let pi = 0; while (pi < a.problems.length && isNc(a.problems[pi])) pi++;
      a.problems.splice(pi, 0, fline(i));
      const ncIds = a.items.filter((x) => x !== i.id && a.problems.some((p) => isNc(p) && String(p).includes(`] ${x}:`)));
      let ii = 0; while (ii < a.items.length && ncIds.includes(a.items[ii])) ii++;
      a.items.splice(ii, 0, i.id);
    }
    a.counts = { items: a.items.length, never_cut: a.problems.filter(isNc).length };
    a.decisions.push(`Session lead, 2026-12-04 09:38 UTC ${FTAG}: from the w8j-start-truth fixup: ${FNC.map((i) => i.id).join(", ")} (money, never cut). Placed in this area because w8j-carried-rest had already read its list (it started at 09:32); do it first with the area's other never-cut item. The fixup fixed review B1 only; the review's other items stay as routed (W8j-rvst-*).`);
    a.size = `One area, ${a.items.length} items, ${a.counts.never_cut} never cut. Last W8j area: never-cut items first, then as many as room allows, in the listed order; say which were reached.`;
    if (Array.isArray(d.triage)) {
      d.triage = d.triage.filter((t) => !String(t.note || "").includes(FTAG));
      d.triage.push(...FNC.map((i) => ({ n: i.id, item: `${i.id}: ${i.text}`, decision: "fix", area: i.area, evidence: FSRC, note: `${FTAG} never cut` })));
    }
    fs.writeFileSync(P, JSON.stringify(d, null, 2));
    console.log(P.split("/").pop(), "w8j-plain-words", JSON.stringify(a.counts), a.items.slice(0,3).join(","), "carried-rest", JSON.stringify(d.areas.find((x) => x.key === "w8j-carried-rest").counts));
  }
  const NCF = "/tmp/frbench/w8h-never-cut.json";
  const n = JSON.parse(fs.readFileSync(NCF, "utf8")); const arr = Array.isArray(n) ? n : n.items;
  const keep = arr.filter((x) => !String(JSON.stringify(x)).includes(FTAG)); keep.push(...FNC.map((i) => ({ ...i, note: FTAG })));
  fs.writeFileSync(NCF, JSON.stringify(Array.isArray(n) ? keep : { ...n, items: keep }, null, 2)); console.log("never-cut list", keep.length);
}

// ===== MERGE SECTION (session lead, 2026-12-04 10:40 UTC): merge-3 pushed 64312082 (runW8-W8j-merge-3.json). Its problems_left:
// (1) old sessions' first feed line converts their USD at the day's rate (money, a false sentence: never cut) -> plain-words,
// which has not started (carried-rest read its list at 09:32); (2) the 0.70 round trip is W8j-fxst-floorfirst (evidence added);
// (3) the review items are all routed above (planapproval, docsform, unreachcount, nothingran, opensvague); (4) housekeeping only.
// Tag "(w8j-start-truth merge rest)". Idempotent; runs after the sections above.
{
  const MTAG = "(w8j-start-truth merge rest)";
  const MSRC = "Source: runW8-W8j-merge-3.json (64312082) problems_left and old_store.";
  const MNC = [
    { id: "W8j-mg3-startedline", area: "w8j-plain-words", severity: "minor", never_cut: true, text: "Money and a false sentence (never cut; seen by merge-3's old-store check): a session started before migration 0013 has a started event that carries only budgetCapUsdMicro, so its first feed line 'You started the session with a budget of CHF X' converts that USD at the day's rate (startedCapChf in packages/runtime/src/daemon/event-lines.ts). A CHF 7 session started at 0.80 reads 'CHF 10.94' at 1.25 and 'CHF 6.13' at 0.70, while the meter beside it reads CHF 7.00 at every rate. The person set CHF 7. For such events read the session row's budget_cap_chf_micro (filled by 0013), and keep the day's-rate fallback only where no row CHF exists; a case with an old started event (USD only) read at 1.25 and 0.70 that reads 'CHF 7.00' exactly, and the ADR 0008 amendment point 4 sentence updated to say the row's CHF comes first." },
  ];
  const mline = (i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}] ${i.id}: ${i.text} ${MTAG} ${MSRC}`;
  const MEVID = { "W8j-fxst-floorfirst": " Merge-3's old-store check saw it too: at 0.70 the start check with budgetChfMicro 8000000 returned workBudget {9142856, 6399999}." };
  const FTAG0 = "(w8j-start-truth fixup rest)";
  const MFINAL = { id: "W8j-mg3-notes", run: "F-W8-1", never_cut: false, text: "Merge-3 (64312082, W8j area 3): check 6888 passed / 7 skipped, UI 2159, cloud-runner 76, state-api 187, integration 30 (89 skipped), e2e 28, injection 114/114, approvals-web 59, Playwright 47; migration 0013-session-cap-chf follows 0012 (skills-agents takes 0014). Old-store check at 0.80, 1.25, 0.70: Settings, start check, Start dialog, session caps and meters keep the CHF set; only old sessions' first feed line moved with the rate (W8j-mg3-startedline). F re-checks on the real-model run: a Start with CHF typed at 1.25 keeps that CHF on the session page, the feed's first line and the Overview; and an old session's first line after a rate change. " + MTAG };
  for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
    const d = JSON.parse(fs.readFileSync(P, "utf8"));
    const a = d.areas.find((x) => x.key === "w8j-plain-words"); if (!a) throw new Error(`w8j-plain-words not in ${P}`);
    a.problems = a.problems.filter((p) => !String(p).includes(MTAG)); a.items = a.items.filter((x) => !MNC.some((i) => i.id === x));
    a.decisions = (a.decisions || []).filter((x) => !String(x).includes(MTAG));
    a.problems = a.problems.map((p) => { for (const [id, ev] of Object.entries(MEVID)) { if (String(p).includes(`] ${id}:`) && !String(p).includes(ev.trim())) return String(p).replace(` ${FTAG0}`, `${ev} ${FTAG0}`); } return p; });
    const isNc = (p) => /never cut\]/.test(String(p));
    for (const i of MNC) {
      let pi = 0; while (pi < a.problems.length && isNc(a.problems[pi])) pi++;
      a.problems.splice(pi, 0, mline(i));
      const ncIds = a.items.filter((x) => x !== i.id && a.problems.some((p) => isNc(p) && String(p).includes(`] ${x}:`)));
      let ii = 0; while (ii < a.items.length && ncIds.includes(a.items[ii])) ii++;
      a.items.splice(ii, 0, i.id);
    }
    a.counts = { items: a.items.length, never_cut: a.problems.filter(isNc).length };
    a.decisions.push(`Session lead, 2026-12-04 10:40 UTC ${MTAG}: from merge-3's problems_left: ${MNC.map((i) => i.id).join(", ")} (money and a false sentence, never cut), with the area's other never-cut items first. The 0.70 round trip merge-3 saw is W8j-fxst-floorfirst (evidence added). The review items merge-3 listed are already in this area or in w8j-carried-rest.`);
    a.size = `One area, ${a.items.length} items, ${a.counts.never_cut} never cut. Last W8j area: never-cut items first, then as many as room allows, in the listed order; say which were reached.`;
    if (Array.isArray(d.triage)) {
      d.triage = d.triage.filter((t) => !String(t.note || "").includes(MTAG));
      d.triage.push(...MNC.map((i) => ({ n: i.id, item: `${i.id}: ${i.text}`, decision: "fix", area: i.area, evidence: MSRC, note: `${MTAG} never cut` })));
    }
    if (d.final_check_additions) {
      if (!Array.isArray(d.final_check_additions.w8j_leftovers)) d.final_check_additions.w8j_leftovers = [];
      d.final_check_additions.w8j_leftovers = d.final_check_additions.w8j_leftovers.filter((x) => x.id !== MFINAL.id);
      d.final_check_additions.w8j_leftovers.push(MFINAL);
    }
    fs.writeFileSync(P, JSON.stringify(d, null, 2));
    console.log(P.split("/").pop(), "w8j-plain-words", JSON.stringify(a.counts), a.items.slice(0, 4).join(","));
  }
  const NCF = "/tmp/frbench/w8h-never-cut.json";
  const n = JSON.parse(fs.readFileSync(NCF, "utf8")); const arr = Array.isArray(n) ? n : n.items;
  const keep = arr.filter((x) => !String(JSON.stringify(x)).includes(MTAG)); keep.push(...MNC.map((i) => ({ ...i, note: MTAG })));
  fs.writeFileSync(NCF, JSON.stringify(Array.isArray(n) ? keep : { ...n, items: keep }, null, 2)); console.log("never-cut list", keep.length);
}
