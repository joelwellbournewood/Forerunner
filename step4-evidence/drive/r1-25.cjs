// R1 line 25 (person part; the driver commit is skipped: Q2 = no). Usage:
//   node r1-25.cjs list <label>           the Overview's "Waiting for you to merge" rows (no press)
//   node r1-25.cjs merge <label> <n>      press Merge on pull request #n by mouse; wait for the
//                                         answer; log the POST, the answer, the rows after, and
//                                         GitHub's state of every open pull request (REST, by gh)
"use strict";
const fs = require("node:fs");
const { spawnSync } = require("node:child_process");
const R = require("./r1-common.cjs");
const [mode, label, num] = process.argv.slice(2);
async function rows(page) {
  return page.locator('[data-testid="pr-waiting"]').evaluateAll((ls) => ls.map((l) => ({
    n: Number(l.getAttribute("data-number")),
    state: l.getAttribute("data-merge-state"),
    group: l.closest('[data-testid^="prs-"]')?.getAttribute("data-testid"),
    merge: !!l.querySelector('[data-testid="pr-merge"]'),
    text: l.innerText.replace(/\s+/g, " ").trim(),
  })));
}
function gh(route, file) {
  const r = spawnSync("gh", ["api", route], { encoding: "utf8", timeout: 30000, env: { ...process.env } });
  if (file) fs.writeFileSync(`${R.API}/${file}.json`, r.stdout);
  return r.status === 0 ? JSON.parse(r.stdout) : null;
}
R.run(`r1-25-${mode}-${label}`, async () => {
  const st = R.readState();
  const enc = encodeURIComponent(st.project_id);
  const { page, close } = await R.open();
  await R.goto(page, `/projects/${enc}`);
  await page.locator('[data-testid="your-files"]').waitFor({ timeout: 20000 });
  await R.sleep(3000);
  const before = await rows(page);
  R.saveJson(`l25-${label}-rows-before`, before);
  R.log(`MERGE MODE: ${await R.text(page, "merge-mode").catch(() => "?")}`);
  R.log(`HEADER: ${R.clean(await page.locator('[data-testid="header"]').innerText()).slice(0, 300)}`);
  for (const r of before) R.log(`ROW #${r.n} [${r.group} ${r.state}${r.merge ? " Merge" : ""}] ${r.text.slice(0, 400)}`);
  const files = R.tid(page, "your-files");
  await files.scrollIntoViewIfNeeded();
  await R.both(page, `l25-${label}-01-rows`);
  if (mode === "merge") {
    const n = Number(num);
    const li = page.locator(`[data-testid="pr-waiting"][data-number="${n}"]`);
    if (!(await li.count())) throw new Error(`#${n} is not in the list`);
    const btn = li.locator('[data-testid="pr-merge"]');
    if (!(await btn.count())) throw new Error(`#${n} has no Merge`);
    R.log(`Merge title: ${await btn.getAttribute("title")}`);
    const net = [];
    page.on("response", async (resp) => {
      const u = resp.url();
      if (/\/merge|\/pulls|\/prs/.test(u) && resp.request().method() !== "GET") {
        let b = ""; try { b = R.scrub(await resp.text()).slice(0, 800); } catch {}
        net.push(`${new Date().toISOString()} ${resp.request().method()} ${u.replace(/^https?:\/\/[^/]+/, "")} -> ${resp.status()} ${b}`);
      }
    });
    await btn.scrollIntoViewIfNeeded();
    const box = await btn.boundingBox();
    const tp = Date.now();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    R.log(`MERGE PRESSED #${n} at ${new Date(tp).toISOString()}`);
    let lastAns = "";
    const seen = [];
    for (;;) {
      await R.sleep(500);
      const ans = (await R.tid(page, "merge-answer").count()) ? R.clean(await R.tid(page, "merge-answer").innerText()) : "";
      const err = (await R.tid(page, "merge-error").count()) ? R.clean(await R.tid(page, "merge-error").innerText()) : "";
      const merging = await page.locator('[data-testid="pr-merging"]').count();
      const cur = `${ans}${err ? ` | ERROR ${err}` : ""}${merging ? " | Merging…" : ""}`;
      if (cur !== lastAns) { seen.push(`+${Date.now() - tp} ms ${cur}`); R.log(`ANSWER +${Date.now() - tp} ms: ${cur}`); lastAns = cur; }
      const gone = !(await li.count());
      if ((gone || err || (ans && !merging)) && Date.now() - tp > 4000) {
        await R.sleep(4000);
        const ans2 = (await R.tid(page, "merge-answer").count()) ? R.clean(await R.tid(page, "merge-answer").innerText()) : "";
        if (ans2 !== ans) { R.log(`ANSWER later: ${ans2}`); seen.push(`+${Date.now() - tp} ms ${ans2}`); }
        if (!(await page.locator('[data-testid="pr-merging"]').count())) break;
      }
      if (Date.now() - tp > 240000) { R.log("no settled answer in 240 s"); break; }
    }
    for (const x of net) R.log(`NET ${x}`);
    await R.both(page, `l25-${label}-02-after`);
    await R.goto(page, `/projects/${enc}`);
    await R.sleep(3000);
    const after = await rows(page);
    R.saveJson(`l25-${label}-rows-after`, after);
    for (const r of after) R.log(`AFTER ROW #${r.n} [${r.group} ${r.state}${r.merge ? " Merge" : ""}] ${r.text.slice(0, 300)}`);
    const pr = gh(`repos/joelwellbournewood/forerunner-sandbox/pulls/${n}`, `l25-${label}-pr${n}`);
    R.log(`GITHUB #${n}: state ${pr?.state} merged_at ${pr?.merged_at} merge_commit ${pr?.merge_commit_sha?.slice(0, 8)}`);
    const all = gh("repos/joelwellbournewood/forerunner-sandbox/pulls?state=all&per_page=20&sort=updated&direction=desc", `l25-${label}-pulls`);
    R.log(`GITHUB recent: ${(all || []).slice(0, 14).map((p) => `#${p.number} ${p.merged_at ? "merged " + p.merged_at.slice(11, 19) : p.state}`).join(", ")}`);
    const s = R.readState();
    s.partD_merges = { ...(s.partD_merges || {}), [label]: { n, pressed: new Date(tp).toISOString(), answers: seen, github: { state: pr?.state, merged_at: pr?.merged_at } } };
    R.writeState({ partD_merges: s.partD_merges });
  }
  await close();
});
