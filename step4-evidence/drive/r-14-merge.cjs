// R0-04 step 14: the merge screens, as far as a local-folder project on the stand-in allows: the
// Reviews page, the project's Reviews tab (pr-waiting rows with pr-merge / merge-answer /
// merge-mode) and Settings -> Advanced -> "Who merges accepted work". A local-folder project has no
// GitHub repository and no pull request, and no task got to review on the stand-in (step 10), so
// the Merge button itself is expected out of reach (exit 5), with what each screen says written down.
const C = require("./r-common.cjs");
C.run("r-14-merge", async () => {
  const id = await C.projectId();
  const { page, close } = await C.open();
  const l0 = C.ledger();
  const found = {};
  for (const [label, url] of [["r14a-reviews", "/reviews"], ["r14b-project-reviews", `/projects/${encodeURIComponent(id)}/reviews`]]) {
    await C.goto(page, url);
    await C.sleep(2000);
    for (const t of ["pr-waiting", "pr-merge", "merge-answer", "merge-error", "merge-mode"]) found[`${label}:${t}`] = await page.locator(`[data-testid="${t}"]`).count();
    C.log(`${label} ${url}: ${await C.mainText(page, 900)}`);
    await C.both(page, label);
  }
  await C.goto(page, "/settings");
  // Once (09:48Z) the page sat on "Loading Forerunner…" for over 20 s after the Reviews tab; wait
  // for the loading screen to go (up to 60 s) and write down how long it took.
  const tl = Date.now();
  await C.waitFor(page, async (p) => !/Loading Forerunner/.test(await p.locator("body").innerText()), 60000);
  C.log(`Settings left the loading screen after ${((Date.now() - tl) / 1000).toFixed(1)} s`);
  await C.waitVisible(page, "settings-basics", { timeout: 20000 });
  await C.tid(page, "settings-advanced-summary").click().catch(() => {});
  await C.sleep(800);
  const mm = page.locator('[data-testid="setting-row"]', { hasText: "Who merges accepted work" }).first();
  C.log(`MERGE MODE ROW: ${C.clean(await mm.innerText({ timeout: 5000 }).catch(() => "(not shown)"))}`);
  await mm.scrollIntoViewIfNeeded().catch(() => {});
  await C.both(page, "r14c-merge-mode-setting");
  C.log(`merge controls seen: ${JSON.stringify(found)}`);
  const l1 = C.ledger();
  C.log(`ledger rows ${l0.rows} -> ${l1.rows}`);
  await C.stepApi("14-merge");
  await close();
  if (!Object.entries(found).some(([k, n]) => /pr-merge/.test(k) && n > 0))
    throw new C.NotReachable("no pull request to merge: the project is a local folder with no GitHub repository (GitHub was skipped in setup), and no task reached review on the stand-in (step 10); the Reviews screens and the merge-mode setting were read");
});
