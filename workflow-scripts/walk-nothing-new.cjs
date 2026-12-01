// w8g-journey-tail walk (W8f-left-40, -41, -42) on one bench with a stand-in GitHub.
//   node walk-nothing-new.cjs <bench> before|after
"use strict";
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const REPO = "/home/user/Forerunner/.claude/worktrees/wf_a3771eea-0b7-11";
const R = require(path.join(REPO, "scripts/bench/recorder.cjs"));
const NAME = process.argv[2];
const MODE = process.argv[3] || "before";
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

async function addToIt(page, b, brief, label) {
  await page.goto(`${b.uiUrl}/`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("new-project").first().click();
  const dialog = page.getByTestId("new-project-dialog");
  await dialog.getByLabel("Name").fill("Team site again");
  await dialog.getByLabel(/^Brief/).fill(brief);
  await dialog.getByLabel(/Repository link/).fill("bench/seeded");
  await dialog.getByTestId("create-project").click();
  await dialog.getByTestId("offer-add").waitFor({ timeout: 30_000 });
  await R.step(page, `${label}-offer`);
  await dialog.getByTestId("offer-add").click();
  await page.waitForURL(/\/projects\/[^/]+/, { timeout: 30_000 });
}

(async () => {
  const b = R.bench(NAME);
  const { browser, page } = await R.openApp(NAME, { freshProfile: true });
  try {
    await R.skipSetup(page);
    const made = await R.api(NAME, "POST", "/projects", {
      name: "Team site",
      goal: "A small site for the team",
      repos: ["bench/seeded"],
    });
    const id = made.id;
    for (const title of SITE)
      await R.api(NAME, "POST", `/projects/${encodeURIComponent(id)}/tasks`, {
        title,
        outcome: `${title} is done`,
        riskTier: 0,
      });
    // W8f-left-41 and -42: a brief the project's own tasks hold whole.
    await addToIt(page, b, BRIEF, "whole");
    const banner = page.getByTestId("intake-banner");
    await banner.filter({ hasText: "Nothing new" }).waitFor({ timeout: 90_000 });
    note(`overview banner: ${(await banner.innerText()).trim()}`);
    await R.step(page, `${MODE}-nothing-new-overview`);
    await page.goto(`${b.uiUrl}/projects/${encodeURIComponent(id)}/docs`, {
      waitUntil: "domcontentloaded",
    });
    await page.waitForTimeout(1500);
    note(`docs tab banner shown: ${await banner.isVisible().catch(() => false)}`);
    await R.step(page, `${MODE}-nothing-new-docs`);
    const close = page.getByTestId("intake-close");
    note(`close button: ${await close.isVisible().catch(() => false)}`);
    if (MODE === "after") {
      await close.click();
      await page.waitForTimeout(800);
      note(`after Close, banner shown: ${await banner.isVisible().catch(() => false)}`);
      await R.step(page, "after-closed-docs");
      const r = spawnSync(
        process.execPath,
        [path.join(REPO, "scripts/bench/restart-daemon.mjs"), "--name", NAME],
        { encoding: "utf8", timeout: 180_000 },
      );
      note(`daemon restarted: ${r.status}`);
      await page.goto(`${b.uiUrl}/projects/${encodeURIComponent(id)}`, {
        waitUntil: "domcontentloaded",
      });
      await page.waitForTimeout(3000);
      note(`after restart, overview banner shown: ${await banner.isVisible().catch(() => false)}`);
      await R.step(page, "after-restart-overview");
      const status = await R.api(NAME, "GET", `/projects/${encodeURIComponent(id)}/intake`);
      note(`status after restart: ${JSON.stringify(status)}`);
    }
    // W8f-left-40: a brief the project holds in part plans the rest.
    await addToIt(page, b, `${BRIEF}; a guide for members`, "partly");
    await banner.filter({ hasText: "approve the plan" }).waitFor({ timeout: 90_000 });
    note(`partly new banner: ${(await banner.innerText()).trim()}`);
    await R.step(page, `${MODE}-partly-new-overview`);
    await page.goto(`${b.uiUrl}/inbox`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2000);
    const inbox = await R.step(page, `${MODE}-partly-new-card`);
    note(`card names the guide: ${inbox.includes("Write the guide for members")}`);
    note(`card names a held task: ${SITE.some((t) => inbox.includes(t))}`);
  } finally {
    require("node:fs").writeFileSync(
      path.join(b.steps || path.join(path.dirname(b.home), "steps"), `walk-${MODE}.txt`),
      `${out.join("\n")}\n`,
    );
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
