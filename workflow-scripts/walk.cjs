// w8f-feed-tail's AFTER walk on one bench (Ada's home) against the GitHub stand-in, where Bob's
// Forerunner is played by writing his status comment with his own token, as his Forerunner writes
// it: the 'On GitHub' block's plain words in Ada's zone (W8e-left-64), the first-writer line and
// one Updates line per session of Bob's (W8e-left-95, W8f-left-21), all without a reload.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const WT = "/home/user/Forerunner/.claude/worktrees/wf_a3771eea-0b7-6";
const R = require(path.join(WT, "scripts/bench/recorder.cjs"));
const NAME = "fix-w8f-feed-tail";
const info = JSON.parse(fs.readFileSync(`/tmp/frbench/${NAME}/${"git"}host.json`, "utf8"));
const tokenOf = (login) => {
  const u = info.users[login];
  return typeof u === "string" ? u : (u?.token ?? "");
};
const result = { checks: [], steps: [] };
const check = (id, ok, detail) => result.checks.push({ id, ok: !!ok, detail: String(detail).slice(0, 600) });

async function gh(login, method, route, body) {
  const res = await fetch(`${info.url}${route}`, {
    method,
    headers: {
      authorization: `Bearer ${tokenOf(login)}`,
      accept: "application/vnd.github+json",
      "content-type": "application/json",
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  if (res.status >= 400) throw new Error(`${method} ${route} -> ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const hm = (d) => `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
const stamp = (d) => `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${hm(d)} UTC`;

function bobComment(key, lastSession, working) {
  const now = new Date();
  const lines = [
    `<!-- forerunner:status-writer v1 key=${key} writer=b0b0b0b0b0b0b0b0 -->`,
    `**Bob's agent (Forerunner)** · bob · updated ${stamp(now)}`,
    "",
  ];
  if (working) {
    const until = new Date(now.getTime() + 90 * 60_000);
    lines.push(
      "Working on now",
      `- "${working}" · files about.md · since ${hm(now)} · until ${hm(until)} UTC`,
      "",
    );
  } else lines.push("Nothing in progress.", "");
  lines.push(lastSession, "");
  return lines.join("\n");
}

async function main() {
  const b = R.bench(NAME);
  const app = await R.openApp(NAME, { freshProfile: true });
  const page = app.page;
  try {
    await R.skipSetup(page).catch(() => undefined);
    const project = await R.api(NAME, "POST", "/projects", {
      name: "Team site",
      goal: "A small site for the team",
      repos: ["team/shared"],
    });
    const key = project.id;
    await page.goto(`${b.uiUrl}/projects/${encodeURIComponent(key)}/summary`, {
      waitUntil: "domcontentloaded",
    });
    await R.skipSetup(page).catch(() => undefined);
    result.steps.push(await R.step(page, "01-overview-alone", { waitMs: 1500 }).then(() => "01"));
    // Bob's Forerunner: the status issue and his comment (one session done, one task under way).
    const issue = await gh("bob", "POST", "/repos/team/shared/issues", {
      title: "Forerunner status: Team site",
      body: `<!-- forerunner:status v1 key=${key} -->\nEach person and agent keeps one comment below up to date.`,
    });
    const first = new Date(Date.now() - 20 * 60_000);
    const comment = await gh("bob", "POST", `/repos/team/shared/issues/${issue.number}/comments`, {
      body: bobComment(
        key,
        `Last session (${stamp(first)}): did 1 task: "Write the team page in team.md".`,
        "Write the about page in about.md",
      ),
    });
    // Ada's open Overview shows it without a reload (her feed reads a shown project each minute).
    const block = await R.until(
      async () => {
        const t = await page.locator('[data-testid="on-github"]').innerText().catch(() => "");
        return t.includes("holds about.md") ? t : null;
      },
      240_000,
      2000,
      "Bob's lines in Ada's On GitHub block",
    ).catch(() => "");
    check(
      "plain-hold-words",
      /Works on "Write the about page in about\.md" and holds about\.md for \d+ more min\./.test(block),
      block.replace(/\s+/g, " ").slice(0, 400),
    );
    check("no-utc-word", !/\bUTC\b/.test(block), "the block's times carry no UTC word");
    await R.step(page, "02-on-github-plain-words", { waitMs: 500 });
    // Two of Bob's sessions end before Ada's feed reads again.
    for (const title of ["Write the news page in news.md", "Write the contact page in contact.md"]) {
      const at = new Date();
      await gh("bob", "PATCH", `/repos/team/shared/issues/comments/${comment.id}`, {
        body: bobComment(key, `Last session (${stamp(at)}): did 1 task: "${title}".`, null),
      });
      await new Promise((r) => setTimeout(r, 1500));
    }
    const me = await R.api(NAME, "GET", "/me");
    const lines = await R.until(
      async () => {
        const inbox = await R.api(NAME, "GET", `/inbox?humanId=${encodeURIComponent(me.id)}`);
        const l = (inbox.messages ?? [])
          .map((m) => String(m.body ?? ""))
          .filter((x) => x.startsWith(`bob's Forerunner on "Team site": `));
        return l.length >= 2 ? l : null;
      },
      240_000,
      3000,
      "two Updates lines of Bob's sessions",
    ).catch(() => []);
    check(
      "one-line-per-session",
      lines.length === 2 &&
        lines.some((l) => l.includes("news.md")) &&
        lines.some((l) => l.includes("contact.md")),
      JSON.stringify(lines),
    );
    await page.goto(`${b.uiUrl}/inbox`, { waitUntil: "domcontentloaded" });
    await R.step(page, "03-updates-one-per-session", { waitMs: 1500 });
    await page.goto(`${b.uiUrl}/projects/${encodeURIComponent(key)}/summary`, {
      waitUntil: "domcontentloaded",
    });
    await R.step(page, "04-on-github-last-session-in-zone", { waitMs: 2500 });
  } finally {
    await app.browser.close().catch(() => undefined);
  }
  fs.writeFileSync(`/tmp/frbench/${NAME}/steps/walk-result.json`, JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
