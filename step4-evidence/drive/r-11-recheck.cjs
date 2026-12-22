// R0-04 step 11 recheck: the session page after the wait was cancelled, read again after a reload.
const C = require("./r-common.cjs");
C.run("r-11-stop-recheck", async () => {
  const sid = C.lastId("session");
  const id = await C.projectId();
  const { page, close } = await C.open();
  await C.goto(page, `/sessions/${encodeURIComponent(sid)}`);
  await C.sleep(2500);
  C.log(`SESSION PAGE after reload: ${await C.mainText(page, 700)}`);
  const ids = await page.locator('main [data-testid]:visible').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")).filter((t) => /cancel|wait|stop/i.test(t)));
  C.log(`testids with cancel/wait/stop: ${JSON.stringify(ids)}`);
  await C.both(page, "r11c-session-after-reload");
  const p = (await C.get(`/projects/${encodeURIComponent(id)}`)).json;
  C.log(`project startWait ${JSON.stringify(p?.startWait ?? p?.project?.startWait ?? null)} working ${JSON.stringify(p?.working ?? null)}`);
  await close();
});
