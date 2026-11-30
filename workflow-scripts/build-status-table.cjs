// Builds the owner's feature status page (information only) from /tmp/frbench/status-table/g1..g5.json.
const fs = require("fs");
const OUT = "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/feature-status.html";
let rows = [];
for (const g of [1, 2, 3, 4, 5]) rows = rows.concat(JSON.parse(fs.readFileSync(`/tmp/frbench/status-table/g${g}.json`, "utf8")).rows);
const req = fs.readFileSync("/home/user/Forerunner/docs/requirements.md", "utf8");
const MOD = {};
for (const m of req.matchAll(/^## ([A-V])\. (.+)$/gm)) MOD[m[1]] = m[2].trim();
const ORDER = ["Done", "Done, real-world check left", "Partly done", "Being built now", "Not done", "Replaced by your decision"];
const CLS = { "Done": "s-done", "Done, real-world check left": "s-live", "Partly done": "s-part", "Being built now": "s-build", "Not done": "s-not", "Replaced by your decision": "s-repl" };
const HELP = {
  "Done": "Built, tested and confirmed. Nothing left.",
  "Done, real-world check left": "Built and tested here; it still needs a check with the real model, real GitHub, real email or your own PC.",
  "Partly done": "Some of what the feature asks for works; a part is missing.",
  "Being built now": "Open work for it is in the current round (W8e) or the pass right after it.",
  "Not done": "Nothing of it is built.",
  "Replaced by your decision": "You decided it should work differently; the new way is what counts.",
};
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const idNum = (id) => { const [m, n] = id.split("."); return [m, Number(n)]; };
rows.sort((a, b) => { const [am, an] = idNum(a.id), [bm, bn] = idNum(b.id); return am === bm ? an - bn : am.localeCompare(bm); });
const total = {};
for (const s of ORDER) total[s] = 0;
for (const r of rows) { if (!(r.status in total)) throw new Error("unknown status " + r.status + " " + r.id); total[r.status]++; }
const N = rows.length;
const byMod = {};
for (const r of rows) (byMod[r.id.split(".")[0]] ||= []).push(r);
const mods = Object.keys(byMod).sort();

const bar = (counts, n, cls) => `<div class="bar ${cls || ""}" role="img" aria-label="${ORDER.filter((s) => counts[s]).map((s) => `${counts[s]} ${s}`).join(", ")}">${ORDER.filter((s) => counts[s]).map((s) => `<i class="${CLS[s]}" style="flex:${counts[s]}"></i>`).join("")}</div>`;

let toc = "";
let body = "";
for (const m of mods) {
  const list = byMod[m];
  const c = {};
  for (const s of ORDER) c[s] = 0;
  for (const r of list) c[r.status]++;
  const done = c["Done"] + c["Done, real-world check left"] + c["Replaced by your decision"];
  toc += `<a class="toc-item" href="#mod-${m}"><span class="toc-l">${m}</span><span class="toc-n">${esc(MOD[m] || m)}</span>${bar(c, list.length, "mini")}<span class="toc-c">${list.length}</span></a>`;
  body += `<section class="mod" id="mod-${m}" data-mod="${m}">
  <header class="mod-h"><h2><span class="letter">${m}</span>${esc(MOD[m] || m)}</h2>
    <div class="mod-counts">${ORDER.filter((s) => c[s]).map((s) => `<span class="cnt ${CLS[s]}"><b>${c[s]}</b> ${esc(s)}</span>`).join("")}<span class="cnt-total">${list.length} features</span></div>
    ${bar(c, list.length)}</header>
  <div class="tbl" role="table" aria-label="${esc(MOD[m] || m)}">
    <div class="tr th" role="row"><span role="columnheader">Feature</span><span role="columnheader">Status</span><span role="columnheader">Comment</span></div>
${list.map((r) => {
  const rec = r.recorded_status && r.recorded_status !== "done" ? `<span class="rec">requirements.md: ${esc(r.recorded_status)}</span>` : (r.status === "Partly done" || r.status === "Being built now") ? `<span class="rec">requirements.md said done</span>` : "";
  return `    <div class="tr" role="row" data-status="${esc(r.status)}" data-text="${esc((r.id + " " + r.feature + " " + r.comment).toLowerCase())}">
      <span class="feat" role="cell"><span class="fid">${esc(r.id)}</span>${esc(r.feature)}</span>
      <span class="stc" role="cell"><span class="pill ${CLS[r.status]}">${esc(r.status)}</span>${rec}</span>
      <span class="com" role="cell">${esc(r.comment)}</span>
    </div>`;
}).join("\n")}
  </div>
</section>
`;
}

const legend = ORDER.map((s) => `<button type="button" class="chip ${CLS[s]}" data-filter="${esc(s)}" id="f-${CLS[s]}" aria-pressed="false" ${total[s] ? "" : "disabled"}><span class="dot"></span><span class="chip-l">${esc(s)}</span><b>${total[s]}</b></button>`).join("");
const help = ORDER.map((s) => `<div class="help"><span class="pill ${CLS[s]}">${esc(s)}</span><span>${esc(HELP[s])}</span></div>`).join("");

const html = `<title>Forerunner feature status</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Sans+Condensed:wght@500;600&display=swap">
<style>
/* Layout: one ledger column; summary strip, module index, then one table per module (rows stack on phones). */
:root{
  --bg:#f6f7f5; --panel:#ffffff; --ink:#1d2321; --muted:#5d6763; --line:#dde2df; --soft:#eef1ef; --accent:#2f5d50;
  --done:#2e7d4f; --done-bg:#e3f2e8; --live:#1f7a8c; --live-bg:#e0f1f4; --part:#a36a00; --part-bg:#fbefd6;
  --build:#3b5bb5; --build-bg:#e5ebfa; --not:#b3261e; --not-bg:#fae3e1; --repl:#6b5a8e; --repl-bg:#eeeaf5;
  --sans:"IBM Plex Sans",system-ui,-apple-system,"Segoe UI",sans-serif; --cond:"IBM Plex Sans Condensed","IBM Plex Sans",system-ui,sans-serif;
  --mono:"IBM Plex Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
}
@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){
  --bg:#121614; --panel:#1a1f1d; --ink:#e4e9e6; --muted:#9aa5a0; --line:#2c3431; --soft:#202725; --accent:#8cc5b2;
  --done:#6fcf97; --done-bg:#1d3326; --live:#6cc6d8; --live-bg:#183139; --part:#f0b54a; --part-bg:#3a2d14;
  --build:#93acf2; --build-bg:#1f2a47; --not:#f2867e; --not-bg:#3e1f1d; --repl:#bba8e0; --repl-bg:#2b2538; color-scheme:dark}}
:root[data-theme="dark"]{
  --bg:#121614; --panel:#1a1f1d; --ink:#e4e9e6; --muted:#9aa5a0; --line:#2c3431; --soft:#202725; --accent:#8cc5b2;
  --done:#6fcf97; --done-bg:#1d3326; --live:#6cc6d8; --live-bg:#183139; --part:#f0b54a; --part-bg:#3a2d14;
  --build:#93acf2; --build-bg:#1f2a47; --not:#f2867e; --not-bg:#3e1f1d; --repl:#bba8e0; --repl-bg:#2b2538; color-scheme:dark}
body{background:var(--bg);color:var(--ink);font:15px/1.5 var(--sans)}
.wrap{max-width:1180px;margin:0 auto;padding-block:28px 64px;padding-left:max(16px,env(safe-area-inset-left,0px));padding-right:max(16px,env(safe-area-inset-right,0px));display:grid;gap:28px}
h1,h2{font-family:var(--cond);font-weight:600;text-wrap:balance;margin:0}
h1{font-size:30px;line-height:1.15;letter-spacing:-.01em}
.lede{display:grid;gap:10px;max-width:70ch}
.lede p{margin:0;color:var(--muted)}
.note{border-left:3px solid var(--accent);background:var(--panel);padding:10px 14px;color:var(--ink);border-radius:0 6px 6px 0}
.summary{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:18px;display:grid;gap:14px}
.sum-top{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 18px}
.big{font:600 40px/1 var(--cond);font-variant-numeric:tabular-nums}
.sum-top span{color:var(--muted)}
.bar{display:flex;height:12px;border-radius:6px;overflow:hidden;background:var(--soft);gap:2px}
.bar i{display:block;min-width:3px}
.bar.mini{height:6px;border-radius:3px;gap:1px}
.bar i.s-done{background:var(--done)} .bar i.s-live{background:var(--live)} .bar i.s-part{background:var(--part)}
.bar i.s-build{background:var(--build)} .bar i.s-not{background:var(--not)} .bar i.s-repl{background:var(--repl)}
.chips{display:flex;flex-wrap:wrap;gap:8px}
.chip{display:inline-flex;align-items:center;gap:8px;font:500 13px/1 var(--sans);color:var(--ink);background:var(--soft);border:1px solid var(--line);border-radius:999px;padding:7px 12px;cursor:pointer}
.chip b{font-variant-numeric:tabular-nums}
.chip .dot{width:9px;height:9px;border-radius:50%}
.chip.s-done .dot{background:var(--done)} .chip.s-live .dot{background:var(--live)} .chip.s-part .dot{background:var(--part)}
.chip.s-build .dot{background:var(--build)} .chip.s-not .dot{background:var(--not)} .chip.s-repl .dot{background:var(--repl)}
.chip[aria-pressed="true"]{border-color:var(--ink);background:var(--panel);box-shadow:inset 0 0 0 1px var(--ink)}
.chip:disabled{opacity:.5;cursor:default}
.chip:focus-visible,.search:focus-visible,.toc-item:focus-visible,.clear:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.tools{display:flex;flex-wrap:wrap;gap:10px;align-items:center}
.search{flex:1 1 260px;min-width:0;font:15px var(--sans);color:var(--ink);background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:9px 12px}
.clear{font:500 13px var(--sans);background:none;border:0;color:var(--accent);cursor:pointer;padding:6px}
.shown{color:var(--muted);font-size:13px;font-variant-numeric:tabular-nums}
details.legend summary{cursor:pointer;color:var(--accent);font-weight:500;font-size:14px}
.helps{display:grid;gap:8px;margin-top:10px}
.help{display:grid;grid-template-columns:230px 1fr;gap:12px;align-items:start;font-size:14px}
.toc{display:grid;grid-template-columns:repeat(auto-fill,minmax(340px,1fr));gap:4px 18px}
.toc-item{display:grid;grid-template-columns:22px 1fr 70px 28px;gap:10px;align-items:center;padding:6px 4px;color:var(--ink);text-decoration:none;border-bottom:1px solid var(--line);font-size:14px}
.toc-item:hover .toc-n{text-decoration:underline}
.toc-l{font:600 14px var(--mono);color:var(--accent)}
.toc-n{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.toc-c{text-align:right;color:var(--muted);font-variant-numeric:tabular-nums;font-size:13px}
.mod{display:grid;gap:12px;scroll-margin-top:16px}
.mod-h{display:grid;gap:8px}
h2{font-size:22px;display:flex;gap:12px;align-items:baseline}
.letter{font:500 15px var(--mono);color:var(--panel);background:var(--accent);border-radius:5px;padding:2px 8px}
.mod-counts{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:13px;color:var(--muted)}
.cnt b{font-variant-numeric:tabular-nums;color:var(--ink)}
.cnt::before{content:"";display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px;vertical-align:1px}
.cnt.s-done::before{background:var(--done)} .cnt.s-live::before{background:var(--live)} .cnt.s-part::before{background:var(--part)}
.cnt.s-build::before{background:var(--build)} .cnt.s-not::before{background:var(--not)} .cnt.s-repl::before{background:var(--repl)}
.cnt-total{margin-left:auto}
.tbl{background:var(--panel);border:1px solid var(--line);border-radius:10px;overflow:hidden}
.tr{display:grid;grid-template-columns:minmax(0,2.1fr) 190px minmax(0,3.2fr);gap:16px;padding:12px 16px;border-top:1px solid var(--line);align-items:start}
.tr > span{min-width:0}
.tr.th{border-top:0;background:var(--soft);font:600 12px var(--sans);letter-spacing:.06em;text-transform:uppercase;color:var(--muted);padding-block:8px}
.feat{display:grid;gap:2px}
.fid{font:500 12px var(--mono);color:var(--muted)}
.stc{display:grid;gap:4px;justify-items:start}
.pill{display:inline-block;font:600 12.5px/1.25 var(--sans);border-radius:6px;padding:4px 8px}
.pill.s-done{color:var(--done);background:var(--done-bg)} .pill.s-live{color:var(--live);background:var(--live-bg)}
.pill.s-part{color:var(--part);background:var(--part-bg)} .pill.s-build{color:var(--build);background:var(--build-bg)}
.pill.s-not{color:var(--not);background:var(--not-bg)} .pill.s-repl{color:var(--repl);background:var(--repl-bg)}
.rec{font-size:12px;color:var(--muted)}
.com{color:var(--ink);font-size:14px}
.empty{color:var(--muted);padding:16px}
.foot{color:var(--muted);font-size:13px;display:grid;gap:4px}
@media (max-width:760px){
  .tr{grid-template-columns:1fr;gap:6px}
  .tr.th{display:none}
  .stc{grid-auto-flow:column;align-items:center;justify-content:start;gap:10px}
  .help{grid-template-columns:1fr;gap:4px}
  h1{font-size:25px}
  .cnt-total{margin-left:0}
}
@media (prefers-reduced-motion:no-preference){html{scroll-behavior:smooth}}
</style>
<div class="wrap">
  <header class="lede">
    <h1>Forerunner feature status</h1>
    <p>Every feature from the original build plan (the ${N} requirement rows, modules A to V), checked against the code at e156a1d and the branches of the round now running (W8e). One agent assessed each group of modules and a second agent checked its work. Checked 30 November 2026.</p>
    <div class="note">For your information only. Nothing is changed or replanned because of this table. Where a feature should change or will not be done as first planned, we discuss it first.</div>
  </header>

  <section class="summary" aria-label="Summary">
    <div class="sum-top"><span class="big">${N}</span><span>features</span><span>·</span><span><b>${total["Done"]}</b> done with nothing left</span><span>·</span><span><b>${total["Done, real-world check left"]}</b> done, real-world check left</span><span>·</span><span><b>${total["Not done"]}</b> not started</span></div>
    ${bar(total, N)}
    <div class="chips" id="chips">${legend}</div>
    <div class="tools"><input class="search" id="q" type="search" placeholder="Search features and comments" aria-label="Search features and comments"><button type="button" class="clear" id="clear">Show all</button><span class="shown" id="shown">${N} of ${N} shown</span></div>
    <details class="legend"><summary>What each status means</summary><div class="helps">${help}</div></details>
  </section>

  <nav class="toc" aria-label="Modules">${toc}</nav>

${body}
  <p class="empty" id="empty" hidden>No feature matches. Press Show all.</p>
  <footer class="foot">
    <span>"requirements.md said done" marks a row where the project's own requirements list records the feature as done but the check found work still open. The list was last updated on 31 October.</span>
    <span>Sources: docs/requirements.md, docs/spec/forerunner-spec.md, the code and tests at e156a1d, the W8e branches, the live check reports and your decisions up to D10 (skills, 30 November).</span>
  </footer>
</div>
<script>
(function(){
  var rows=[].slice.call(document.querySelectorAll('.tr[data-status]'));
  var mods=[].slice.call(document.querySelectorAll('.mod'));
  var chips=[].slice.call(document.querySelectorAll('.chip[data-filter]'));
  var q=document.getElementById('q'), shown=document.getElementById('shown'), empty=document.getElementById('empty');
  var active={};
  function apply(){
    var term=(q.value||'').trim().toLowerCase(), any=Object.keys(active).length>0, n=0;
    rows.forEach(function(r){
      var ok=(!any||active[r.getAttribute('data-status')])&&(!term||r.getAttribute('data-text').indexOf(term)>=0);
      r.hidden=!ok; if(ok)n++;
    });
    mods.forEach(function(m){ m.hidden=!m.querySelector('.tr[data-status]:not([hidden])'); });
    shown.textContent=n+' of '+rows.length+' shown';
    empty.hidden=n>0;
  }
  chips.forEach(function(c){ c.addEventListener('click',function(){
    var s=c.getAttribute('data-filter');
    if(active[s]){delete active[s];c.setAttribute('aria-pressed','false');}else{active[s]=1;c.setAttribute('aria-pressed','true');}
    apply();
  });});
  q.addEventListener('input',apply);
  document.getElementById('clear').addEventListener('click',function(){active={};chips.forEach(function(c){c.setAttribute('aria-pressed','false');});q.value='';apply();});
})();
</script>
`;
fs.writeFileSync(OUT, html);
console.log(OUT, Buffer.byteLength(html), "bytes", N, "rows", JSON.stringify(total));
