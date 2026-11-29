// Collects every W8d leftover (fix/fixup not_done and new_problems, review non_blocking, merge problems_left,
// and the session lead's notes) into /tmp/frbench/leftovers-W8d-raw.json for the routing workflow.
const fs = require("fs");
const rd = (f) => { let v = JSON.parse(fs.readFileSync(f, "utf8")); if (typeof v === "string") v = JSON.parse(v); return v; };
const S = (x) => (typeof x === "string" ? x : JSON.stringify(x));
const out = [];
for (const k of ["w8-github-feed", "w8-shared-repo"]) {
  for (const st of ["fix", "fixup"]) {
    const f = `/tmp/frbench/runW8-W8d-${st}-${k}.json`;
    if (!fs.existsSync(f)) continue;
    const v = rd(f);
    (v.not_done || []).forEach((x) => out.push({ src: `${st}:${k}:not_done`, text: S(x) }));
    (v.new_problems || []).forEach((x) => out.push({ src: `${st}:${k}:new`, text: S(x) }));
  }
  const rf = `/tmp/frbench/runW8-W8d-review-${k}.json`;
  if (fs.existsSync(rf)) (rd(rf).non_blocking || []).forEach((x) => out.push({ src: `review:${k}:non_blocking`, text: S(x) }));
}
const mf = "/tmp/frbench/runW8-W8d-merge.json";
if (fs.existsSync(mf)) (rd(mf).problems_left || []).forEach((x) => out.push({ src: "merge:problems_left", text: S(x) }));
out.push({ src: "session-lead:note", text: "Never cut (security): the other Forerunner's open pull request titles and first paragraphs now become Waiting for Merge lines in `announced` (packages/runtime/src/loop/status-board.ts, fromPullRequest) and so reach the task brief, the plan-only block and the overlap check. w8-github-feed's review asked for a pnpm test:injection case for this channel; its fixup argued no model sees Updates lines, which does not cover the brief path. Done: an injection-suite record whose payload is an open PR title/first paragraph from the other writer, delivered into the brief inside the data markers, with the delivered check passing." });
out.push({ src: "session-lead:note", text: "Never cut (security, writing to another's work): isOtherForerunnerPr does not check the author's write access, so a forged fork pull request on a public repository carrying Forerunner marks is listed as the other Forerunner's work (and feeds announced/overlap). Done: only pull requests from accounts with write access (or from branches in the repository itself) count; a fork PR with forged marks is ignored, tested at the two-home boundary." });
out.push({ src: "session-lead:note", text: "Never cut (security): the status issue title does not redact token-like project names (w8-shared-repo review non_blocking / merge problems_left). Done: the title passes through the same redaction as the comment body, with an exact-text case." });
fs.writeFileSync("/tmp/frbench/leftovers-W8d-raw.json", JSON.stringify(out, null, 1));
const c = {}; out.forEach((o) => (c[o.src] = (c[o.src] || 0) + 1));
console.log(out.length, JSON.stringify(c));
