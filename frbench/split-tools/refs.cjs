// Rewrites every mention of `real-daemon.test.ts` in the given files to the new file that holds
// the describe or case the mention names (a quoted title, or an item id from a title), starting
// from each file's committed text (git HEAD) so a second run gives the same result.
// Usage: node refs.cjs <repo> <plan.json> <titles.json> <overrides.json> <report.json> [--write] <file...>
// A mention whose names resolve to no file, or to more than one, is left as it is and listed in
// the report for a person to decide.
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const [repo, planFile, titlesFile, overridesFile, reportFile, ...rest] = process.argv.slice(2);
// Decisions made by reading the mention: "path:line" (or "path:line#k" for the k-th mention on
// the line, from 1) to a top-level describe's index, "glob" or "keep".
const overrides = JSON.parse(fs.readFileSync(overridesFile, "utf8"));
const write = rest[0] === "--write";
const files = write ? rest.slice(1) : rest;
const plan = JSON.parse(fs.readFileSync(planFile, "utf8"));
const titles = JSON.parse(fs.readFileSync(titlesFile, "utf8"));
const fileOfTop = new Map();
for (const f of plan.files) for (const i of f.describes) fileOfTop.set(i, f.name);

const norm = (s) =>
  s
    .replace(/\n\s*(?:\/\/|\*|#)?\s*/g, " ")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .trim();
const T = titles.map((t) => ({ ...t, n: norm(t.title) }));

// Quoted segments: "..." and '...' (an apostrophe inside a word is not a quote), with a
// trailing "..." or "…" taken off.
function quoted(ctx) {
  const out = [];
  const re = /"([^"]{3,}?)"|(?<![\p{L}\p{N}])'((?:[^']|'(?=[\p{L}]))+?)'(?![\p{L}\p{N}])/gu;
  for (const m of ctx.matchAll(re)) {
    let q = norm(m[1] ?? m[2]);
    q = q.replace(/\s*(?:\.\.\.|…)\s*$/, "").replace(/^\s*(?:\.\.\.|…)\s*/, "").trim();
    // A segment with "..." inside: its parts must each be in the title.
    const parts = q.split(/\s*(?:\.\.\.|…)\s*/).filter((p) => p.length >= 3);
    if (parts.length) out.push(parts);
  }
  return out;
}
function topsForParts(parts) {
  const hits = T.filter((t) => parts.every((p) => t.n.includes(p)));
  const exact = hits.filter((t) => parts.length === 1 && t.n === parts[0]);
  const use = exact.length ? exact : hits;
  return new Set(use.map((t) => t.top));
}
const ID = /\b(?:W8[a-z]?-[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*|W15B?-\d+|L\d[a-z]?-[a-z]+-\d+|SK-\d+|C2-left-\d+|OR-\d+|R-[a-z]+)\b/g;
function topsForIds(ctx) {
  const ids = [...new Set(ctx.match(ID) ?? [])];
  const tops = new Set();
  const used = [];
  for (const id of ids) {
    const re = new RegExp(`(?<![\\w-])${id.replace(/[-]/g, "\\-")}(?![\\w-])`);
    const hits = T.filter((t) => re.test(t.n));
    if (hits.length) {
      used.push(id);
      for (const h of hits) tops.add(h.top);
    }
  }
  return { tops, used };
}

// The rest of the sentence or list item: up to ". X", "; " or a new bullet.
const sentence = (t) => {
  const i = t.search(/\.\s+[A-Z(]|;\s|\n\s*[-*]\s/);
  return i >= 0 ? t.slice(0, i) : t;
};
const MENTION = /((?:apps\/ui\/)?(?:test\/)?)real-daemon\.test\.ts/g;
const report = [];
for (const rel of files) {
  const abs = path.join(repo, rel);
  const text = execFileSync("git", ["-C", repo, "show", `HEAD:${rel}`], { encoding: "utf8", maxBuffer: 1 << 26 });
  const mentions = [...text.matchAll(MENTION)];
  let out = "";
  let last = 0;
  for (let k = 0; k < mentions.length; k++) {
    const m = mentions[k];
    const start = m.index;
    const end = start + m[0].length;
    const nextStart = k + 1 < mentions.length ? mentions[k + 1].index : text.length;
    const prevEnd = k > 0 ? mentions[k - 1].index + mentions[k - 1][0].length : 0;
    // The words that belong to this mention: up to 300 characters after it (to the paragraph's
    // end, the next mention, or the next other test file named), and the sentence before it.
    let after = text.slice(end, Math.min(nextStart, end + 300));
    const para = after.search(/\n\s*\n/);
    if (para >= 0) after = after.slice(0, para);
    const otherAfter = after.search(/[\w.-]+\.test\.tsx?\b/);
    if (otherAfter >= 0) after = after.slice(0, otherAfter);
    let before = text.slice(Math.max(prevEnd, start - 300), start);
    const pb = before.search(/\n\s*\n(?![\s\S]*\n\s*\n)/);
    if (pb >= 0) before = before.slice(pb);
    const otherBefore = [...before.matchAll(/[\w.-]+\.test\.tsx?\b/g)].pop();
    if (otherBefore) before = before.slice(otherBefore.index + otherBefore[0].length);
    const line = text.slice(0, start).split("\n").length;
    // The list item or paragraph the mention is in, up to it (at most 1500 characters back, never
    // past the mention before): the item ids it names are what its tests are about.
    let item = text.slice(Math.max(prevEnd, start - 1500), start);
    const itemStart = Math.max(item.lastIndexOf("\n- "), item.lastIndexOf("\n* "), item.search(/\n\s*\n(?![\s\S]*\n\s*\n)/));
    if (itemStart >= 0) item = item.slice(itemStart);
    let decided = null;
    // A quoted name counts when it is a whole title, or at least 12 characters of one (before the
    // mention: at least 25, a describe's or case's own words).
    for (const [where, ctx, min] of [
      ["after", after, 12],
      ["before", before, Number.POSITIVE_INFINITY],
    ]) {
      const segs = quoted(ctx);
      const tops = new Set();
      const usedSegs = [];
      for (const parts of segs) {
        const len = parts.join("").length;
        const exact = parts.length === 1 && T.some((t) => t.n === parts[0]);
        if (!exact && len < min) continue;
        const ts = topsForParts(parts);
        if (ts.size) {
          usedSegs.push(parts.join(" ... "));
          for (const t of ts) tops.add(t);
        }
      }
      if (tops.size) {
        decided = { tops, how: `quoted ${where}: ${usedSegs.map((s) => JSON.stringify(s)).join(", ")}` };
        break;
      }
    }
    // Else an item id of a title (never a release's U-number, which many describes carry), in
    // the 200 characters after the mention or the 150 before.
    if (!decided) {
      for (const [where, ctx] of [
        ["after", sentence(after.slice(0, 200))],
        ["before", item],
      ]) {
        const { tops, used } = topsForIds(norm(ctx));
        if (tops.size) {
          decided = { tops, how: `ids ${where}: ${used.join(", ")}` };
          break;
        }
      }
    }
    let filesHit = decided ? [...new Set([...decided.tops].map((t) => fileOfTop.get(t)))] : [];
    const onLine = mentions.slice(0, k).filter((x) => text.slice(0, x.index).split("\n").length === line).length + 1;
    const ov = overrides[`${rel}:${line}#${onLine}`] ?? overrides[`${rel}:${line}`];
    if (ov !== undefined) {
      decided = { tops: new Set(), how: `override: ${JSON.stringify(ov)}` };
      filesHit = typeof ov === "number" ? [fileOfTop.get(ov)] : [];
    }
    const entry = { file: rel, line, mention: m[0], files: filesHit, how: decided?.how ?? "", context: norm(`${before}[[${m[0]}]]${after}`).slice(0, 400) };
    out += text.slice(last, start);
    if (ov === "keep") {
      out += m[0];
      entry.result = "kept";
    } else if (filesHit.length === 1) {
      out += `${m[1]}${filesHit[0]}`;
      entry.result = "rewritten";
    } else {
      out += `${m[1]}real-daemon-*.test.ts`;
      entry.result = filesHit.length ? "several files" : "unresolved";
    }
    last = end;
    report.push(entry);
  }
  out += text.slice(last);
  if (write && mentions.length) fs.writeFileSync(abs, out);
}
fs.writeFileSync(reportFile, JSON.stringify(report, null, 1));
const by = {};
for (const r of report) by[r.result] = (by[r.result] ?? 0) + 1;
console.log(JSON.stringify(by));
