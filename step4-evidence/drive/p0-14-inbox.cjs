// Step 4 R0-14 (21 Dec, /home/frp/fr-4, run r0): look in the Inbox for the app's 'Create a
// repository for ...' card and, if it shows, press 'Not now' only (r-common.cjs repoCardNotNow).
// fr-4 has no project yet, so the card is not expected here; the R1 driver repeats this on the
// first project.
"use strict";
const fs = require("node:fs");
for (const n of Object.keys(process.env)) if (/^(FORERUNNER_ANTHROPIC|FORERUNNER_TEST|ANTHROPIC|GH_TOKEN|GITHUB_TOKEN)/.test(n)) delete process.env[n];
const C = require("./r-common.cjs");
if (C.PROFILE !== "/home/frp/fr-4") { console.error("REFUSED: p0-14 runs on /home/frp/fr-4 only"); process.exit(2); }
C.run("p0-14-inbox", async () => {
  const { page, close } = await C.open();
  await C.goto(page, "/inbox");
  await C.sleep(2000);
  const main = C.clean(await C.mainText(page, 1500));
  C.log(`INBOX: ${main}`);
  const r = await C.repoCardNotNow(page, "r0-14-repo");
  C.log(`R0-14 result: ${JSON.stringify(r)}`);
  await C.both(page, "r0-14-inbox");
  const projects = await C.get("/projects");
  const n = Array.isArray(projects.json) ? projects.json.length : Array.isArray(projects.json?.projects) ? projects.json.projects.length : null;
  C.log(`GET /projects: status ${projects.status}, projects ${n}`);
  fs.writeFileSync("/tmp/frbench/step4/api/r0/r0-14-inbox.json", `${JSON.stringify({ at: C.utc(), inbox: main, result: r, projects: n }, null, 2)}\n`);
  await close();
});
