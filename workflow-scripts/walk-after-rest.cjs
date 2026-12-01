// The rest of the after walk, once the daemon has been restarted (walk-nothing-new.cjs after).
"use strict";
const path = require("node:path");
const REPO = "/home/user/Forerunner/.claude/worktrees/wf_a3771eea-0b7-11";
const R = require(path.join(REPO, "scripts/bench/recorder.cjs"));
const NAME = process.argv[2];
const BRIEF =
  "A small static site for the team: a home page, an about page and a contact page; plain HTML and CSS; no build step";
const SITE = [
  "Create the home page in index.html",
  "Style the site in styles.css",
  "Write the about page in about.html",
  "Write the contact page in contact.html",
  "List the pages in sitemap.xml",
  "Write the README: what the site holds and how to open it",
];
const out = [];
const note = (s) => {
  out.push(s);
  console.log(`[walk] ${s}`);
};
(async () => {
  const b = R.bench(NAME);
  const projects = await R.api(NAME, "GET", "/projects");
  const id = projects.find((p) => p.name === "Team site").id;
  const { browser, page } = await R.openApp(NAME, { path: `/projects/${encodeURIComponent(id)}` });
  try {
    await page.waitForTimeout(3000);
    const banner = page.getByTestId("intake-banner");
    note(`after restart, overview banner shown: ${await banner.isVisible().catch(() => false)}`);
    await R.step(page, "after-restart-overview");
    const status = await R.api(NAME, "GET", `/projects/${encodeURIComponent(id)}/intake`);
    note(`status after restart: ${JSON.stringify({ state: status.state, note: status.note, closed: status.closed })}`);
    // W8f-left-40: a brief the project holds in part plans the rest.
    await page.goto(`${b.uiUrl}/`, { waitUntil: "domcontentloaded" });
    await page.getByTestId("new-project").first().click();
    const dialog = page.getByTestId("new-project-dialog");
    await dialog.getByLabel("Name").fill("Team site again");
    await dialog.getByLabel(/^Brief/).fill(`${BRIEF}; a guide for members`);
    await dialog.getByLabel(/Repository link/).fill("bench/seeded");
    await dialog.getByTestId("create-project").click();
    await dialog.getByTestId("offer-add").waitFor({ timeout: 30_000 });
    await dialog.getByTestId("offer-add").click();
    await page.waitForURL(/\/projects\/[^/]+/, { timeout: 30_000 });
    await banner.filter({ hasText: "approve the plan" }).waitFor({ timeout: 90_000 });
    note(`partly new banner: ${(await banner.innerText()).trim()}`);
    await R.step(page, "after-partly-new-overview");
    await page.goto(`${b.uiUrl}/inbox`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2000);
    const inbox = await R.step(page, "after-partly-new-card");
    note(`card names the guide: ${inbox.includes("Write the guide for members")}`);
    note(`card names a held task: ${SITE.some((t) => inbox.includes(t))}`);
  } finally {
    require("node:fs").appendFileSync(path.join(b.steps, "walk-after.txt"), `${out.join("\n")}\n`);
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
