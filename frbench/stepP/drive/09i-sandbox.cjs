// Press "Download the sandbox" in Settings and follow the progress until it is ready (or 20 minutes).
const { open, shot, tid, text } = require("./lib.cjs");
const clean = (s) => s.replace(/\s+/g, " ").trim();
(async () => {
  const { browser, page } = await open();
  await page.goto(new URL("/settings", page.url()).href);
  await tid(page, "sandbox-settings").waitFor({ timeout: 15000 });
  await tid(page, "sandbox-download").click();
  const t0 = Date.now();
  let last = "";
  for (;;) {
    await page.waitForTimeout(15000);
    const head = clean(await text(page, "sandbox-headline"));
    const prog = clean(await text(page, "sandbox-progress")).slice(0, 200);
    const line = `${Math.round((Date.now() - t0) / 1000)}s | ${head} | ${prog}`;
    if (line.split("|").slice(1).join("|") !== last) { console.log(line); last = line.split("|").slice(1).join("|"); }
    if (Math.round((Date.now() - t0) / 60000) % 2 === 0) await shot(page, "09i-sandbox-progress");
    if ((await tid(page, "sandbox-download").count()) === 0 && !/download|pull|progress|%/i.test(head + prog)) break;
    if (Date.now() - t0 > 20 * 60000) { console.log("STOP: 20 minutes"); break; }
  }
  console.log("FINAL:", clean(await text(page, "sandbox-settings")).slice(0, 900));
  await shot(page, "09j-sandbox-final");
  await browser.close().catch(() => {});
})().catch((e) => { console.error("FAILED:", e.message.split("\n")[0]); process.exit(1); });
