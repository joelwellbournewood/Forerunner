const { open, shot, tid, text } = require("./lib.cjs");
(async () => {
  const { browser, page } = await open({ reload: true });
  await tid(page, "setup-page").waitFor({ timeout: 30000 });
  for (const [id, v] of [["setup-name", "Sam"], ["setup-agent-name", "Kestrel"], ["setup-timezone", "Europe/Zurich"]]) {
    await tid(page, id).fill("");
    await tid(page, id).fill(v);
    console.log(id, "=", await tid(page, id).inputValue());
  }
  console.log("next button:", (await tid(page, "setup-next").innerText()).trim());
  await shot(page, "06a-welcome-filled");
  await tid(page, "setup-next").click();
  await page.waitForTimeout(1500);
  console.log("now heading:", (await page.locator("h1,h2").first().innerText()).trim());
  console.log("visible text:", (await tid(page, "setup-page").innerText()).replace(/\s+/g, " ").slice(0, 700));
  await shot(page, "06b-claude-screen");
  await browser.close().catch(() => {});
})().catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
