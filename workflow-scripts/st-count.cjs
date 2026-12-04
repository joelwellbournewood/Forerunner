// Count the Overview's reads as it opens from the Inbox: sent, answered and aborted.
//   node st-count.cjs <bench> <label>
"use strict";
const R = require("/home/user/Forerunner/.claude/worktrees/wf_203c4758-f16-6/scripts/bench/recorder.cjs");
const [name, label] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const list = await R.api(name, "GET", "/projects");
  const card = (list.projects ?? list).find((p) => p.name === "Start truth");
  const { context, page } = await R.openApp(name, { path: "/inbox", freshProfile: false });
  await R.skipSetup(page).catch(() => undefined);
  const opens = [];
  for (let i = 0; i < 3; i++) {
    await page.goto(`${R.bench(name).uiUrl}/inbox`, { waitUntil: "domcontentloaded" });
    await sleep(3000);
    const sent = {};
    const failed = {};
    const which = (req) => {
      if (req.method() !== "GET") return null;
      const p = new URL(req.url()).pathname;
      for (const end of ["summary", "pull-requests", "github"])
        if (p === `/projects/${card.id}/${end}`) return end;
      return null;
    };
    const onReq = (req) => {
      const w = which(req);
      if (w) sent[w] = (sent[w] ?? 0) + 1;
    };
    const onFail = (req) => {
      const w = which(req);
      if (w) failed[w] = (failed[w] ?? 0) + 1;
    };
    page.on("request", onReq);
    page.on("requestfailed", onFail);
    // From the Inbox, as the person does: the header's project link, else the address.
    await page.goto(`${R.bench(name).uiUrl}/projects/${card.id}`, { waitUntil: "domcontentloaded" });
    await sleep(6000);
    page.off("request", onReq);
    page.off("requestfailed", onFail);
    opens.push({ sent, aborted: failed });
  }
  await R.step(page, `${label} overview reads counted`);
  console.log(JSON.stringify({ label, opens }, null, 1));
  await context.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
