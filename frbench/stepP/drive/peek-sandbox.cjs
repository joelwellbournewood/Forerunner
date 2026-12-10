const { open, shot, tid, text } = require("./lib.cjs");
(async () => {
  const { browser, page } = await open();
  console.log("url", page.url());
  console.log("SANDBOX:", (await text(page, "sandbox-settings")).replace(/\s+/g, " ").slice(0, 1500));
  console.log("shot", await shot(page, process.argv[2] || "09k-sandbox-peek"));
  await browser.close().catch(() => {});
})().catch((e) => { console.error("FAILED:", e.message.split("\n")[0]); process.exit(1); });
