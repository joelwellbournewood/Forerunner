// Read the stand-in GitHub's status issue, its body and comments (read only).
"use strict";
const fs = require("fs");
const gh = JSON.parse(fs.readFileSync("/tmp/frbench/review-w8-status-read/githost.json", "utf8"));
const token = gh.users?.ada?.token ?? gh.token;
const get = async (p) => {
  const r = await fetch(`${gh.url}${p}`, { headers: { authorization: `token ${token}` } });
  return r.json();
};
(async () => {
  const issues = await get("/repos/team/shared/issues?state=all&per_page=100");
  for (const i of issues) {
    if (i.pull_request) continue;
    console.log(`#${i.number} [${i.state}] ${i.title}`);
    if (process.argv.includes("--body")) console.log(i.body);
    const cs = await get(`/repos/team/shared/issues/${i.number}/comments?per_page=100`);
    for (const c of cs) {
      console.log(`--- comment ${c.user?.login} updated ${c.updated_at}`);
      console.log(c.body);
    }
  }
  if (process.argv.includes("--prs")) {
    const prs = await get("/repos/team/shared/pulls?state=all&per_page=100");
    for (const p of prs) console.log(`PR #${p.number} [${p.state}${p.merged_at ? " merged" : ""}] ${p.user?.login} ${p.head?.ref} ${p.title}`);
  }
})();
