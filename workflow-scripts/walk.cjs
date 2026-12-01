// Review walk for w8g-journey-tail (W8f-left-40, -41, -42) on the bench, as a person.
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const REPO = process.argv[2];
const N = process.argv[3];
const R = require(path.join(REPO, "scripts/bench/recorder.cjs"));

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
const log = (...a) => {
  const s = a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ");
  out.push(s);
  console.log(s);
};

async function newProjectOffer(page, name, brief) {
  await page.goto(new URL("/", page.url()).toString());
  await page.getByTestId("new-project").first().click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Name").fill(name);
  await dlg.getByLabel("Brief").fill(brief);
  await dlg.getByLabel("Repository link").fill("bench/seeded");
  await dlg.getByTestId("create-project").click();
  await dlg.getByTestId("link-offer").waitFor({ state: "visible", timeout: 30_000 });
  return dlg;
}

async function main() {
  // Setup not under test: the project linked to bench/seeded with the six site tasks.
  const made = await R.api(N, "POST", "/projects", {
    name: "Team site",
    goal: "A small site for the team",
    repos: ["bench/seeded"],
  });
  const pid = made.id;
  for (const title of SITE)
    await R.api(N, "POST", `/projects/${pid}/tasks`, {
      title,
      outcome: `${title} is done`,
      riskTier: 0,
    });
  log("project", pid);

  const { browser, page } = await R.openApp(N);
  await page.waitForLoadState("networkidle").catch(() => {});
  await R.skipSetup(page);

  // 1. Wholly held brief through New project -> offer -> Add to it.
  const dlg = await newProjectOffer(page, "Club site", BRIEF);
  log("offer:", (await dlg.getByTestId("link-offer-sentence").innerText()).trim());
  await R.step(page, "offer");
  await dlg.getByTestId("offer-add").click();
  const banner = page.getByTestId("intake-banner");
  await page.waitForSelector('[data-testid="intake-banner"][data-state="nothing_new"]', {
    timeout: 60_000,
  });
  log("url after Add to it:", page.url());
  const note = (await banner.getByTestId("intake-note").innerText()).trim();
  log("overview note:", note);
  log(
    "buttons in the line:",
    await banner.getByRole("button").evaluateAll((bs) => bs.map((b) => b.textContent)),
  );
  log("Planning failed shown:", /Planning failed/.test(await page.innerText("body")));
  await R.step(page, "nothing-new-overview");

  // Docs tab (under More).
  await page.goto(new URL(`/projects/${pid}/docs`, page.url()).toString());
  await page.waitForSelector('[data-testid="intake-banner"][data-state="nothing_new"]', {
    timeout: 30_000,
  });
  log("docs tab shows the line:", (await banner.getByTestId("intake-note").innerText()).trim());
  await R.step(page, "nothing-new-docs");

  // Close.
  await banner.getByTestId("intake-close").click();
  await page.waitForSelector('[data-testid="intake-banner"]', { state: "detached", timeout: 15_000 });
  log("after Close on Docs: banner gone");
  await R.step(page, "closed-docs");
  for (const tab of ["summary", "tasks", "files"]) {
    await page.goto(new URL(`/projects/${pid}/${tab}`, page.url()).toString());
    await page.waitForLoadState("networkidle").catch(() => {});
    await page.waitForTimeout(800);
    log(`tab ${tab} banner count:`, await page.getByTestId("intake-banner").count());
  }
  log("status after close:", await R.api(N, "GET", `/projects/${pid}/intake`));

  // Chat / sessions list still say it? (status keeps note)
  // 2. Restart the daemon.
  execFileSync("node", [path.join(REPO, "scripts/bench/restart-daemon.mjs"), "--name", N], {
    stdio: "inherit",
  });
  await page.waitForTimeout(3000);
  await page.goto(new URL(`/projects/${pid}`, page.url()).toString());
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(1500);
  log("after restart overview banner count:", await page.getByTestId("intake-banner").count());
  await R.step(page, "after-restart-overview");
  log("status after restart:", await R.api(N, "GET", `/projects/${pid}/intake`));

  // 3. A later brief that adds nothing: its own line shows again.
  const dlg2 = await newProjectOffer(page, "Club site again", BRIEF);
  await dlg2.getByTestId("offer-add").click();
  await page.waitForSelector('[data-testid="intake-banner"][data-state="nothing_new"]', {
    timeout: 60_000,
  });
  log("later brief note:", (await banner.getByTestId("intake-note").innerText()).trim());
  await R.step(page, "later-nothing-new");

  // 4. Partly held brief: plans only the new part.
  const dlg3 = await newProjectOffer(page, "Team site guide", `${BRIEF}; a guide for members`);
  await dlg3.getByTestId("offer-add").click();
  await page.waitForSelector('[data-testid="intake-banner"][data-state="pending"]', {
    timeout: 90_000,
  });
  const pendingText = (await banner.innerText()).trim();
  log("partly new banner:", pendingText);
  log("Nothing new on page:", /Nothing new to plan/.test(await page.innerText("body")));
  await R.step(page, "partly-new-overview");
  await page.goto(new URL("/inbox", page.url()).toString());
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(1500);
  const inbox = await R.step(page, "partly-new-card");
  log(
    "inbox card lines:",
    inbox
      .split("\n")
      .filter((l) => /Plan for|guide|index\.html|styles\.css|about|contact|sitemap|README/i.test(l))
      .slice(0, 20),
  );
  log("status:", await R.api(N, "GET", `/projects/${pid}/intake`));
  await browser.close();
}

main()
  .then(() => {
    require("node:fs").writeFileSync(
      path.join(R.bench ? "/tmp" : "/tmp", `walk-${N}.txt`),
      out.join("\n"),
    );
  })
  .catch((e) => {
    console.error("WALK FAILED:", e);
    process.exit(1);
  });
