// Bob's Forerunner starts another task (his comment gets a Working on now line again); Ada's
// open Overview shows the hold in minutes (holdsForWords after the daemon's restart).
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const WT = "/home/user/Forerunner/.claude/worktrees/wf_a3771eea-0b7-6";
const R = require(path.join(WT, "scripts/bench/recorder.cjs"));
const NAME = "fix-w8f-feed-tail";
const info = JSON.parse(fs.readFileSync(`/tmp/frbench/${NAME}/${"git"}host.json`, "utf8"));
const token = typeof info.users.bob === "string" ? info.users.bob : info.users.bob.token;
const gh = async (method, route, body) => {
  const res = await fetch(`${info.url}${route}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      accept: "application/vnd.github+json",
      "content-type": "application/json",
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (res.status >= 400) throw new Error(`${method} ${route} -> ${res.status}`);
  return res.json();
};
const hm = (d) =>
  `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;

async function main() {
  const issues = await gh("GET", "/repos/team/shared/issues?state=open");
  const issue = issues.find((i) => i.title === "Forerunner status: Team site");
  const comments = await gh("GET", `/repos/team/shared/issues/${issue.number}/comments`);
  const c = comments.find((x) => x.user.login === "bob");
  const now = new Date();
  const until = new Date(now.getTime() + 90 * 60_000);
  const body = String(c.body)
    .replace(/\n\n?Nothing in progress\.\n/, `\n\nWorking on now\n- "Write the help page in help.md" · files help.md · since ${hm(now)} · until ${hm(until)} UTC\n`)
    .replace(/\n\n<!-- forerunner:agent[^]*$/, "\n");
  await gh("PATCH", `/repos/team/shared/issues/comments/${c.id}`, { body });
  const projects = await R.api(NAME, "GET", "/projects");
  const p = (projects.projects ?? projects).find((x) => x.name === "Team site");
  const app = await R.openApp(NAME, { path: `/projects/${encodeURIComponent(p.id)}/summary` });
  try {
    await R.skipSetup(app.page).catch(() => undefined);
    const text = await R.until(
      async () => {
        const t = await app.page.locator('[data-testid="on-github"]').innerText().catch(() => "");
        return /holds help\.md for \d+ more min\./.test(t) ? t : null;
      },
      240_000,
      2000,
      "the block's hold in minutes",
    ).catch(() => "");
    await R.step(app.page, "06-on-github-hold-in-minutes", { waitMs: 500 });
    console.log(text);
  } finally {
    await app.browser.close().catch(() => undefined);
  }
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
