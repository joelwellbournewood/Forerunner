// R0-04 step 6: a new project from Home -> New project with a short brief.
//   Folder mode (profile fr-4-rehearsal, the first pass): linked to a new empty local folder made
//   as frp under /home/frp/fr4-rehearsal-work.
//   App-made mode (profile fr-4-rehearsal2, gaps pass of 21 Dec; R0-04 method 4(b)): the
//   "Repository link" field is left empty, so the app makes the project's own folder
//   (<profile>/data/projects/<id>/workspace: compose.ts:2861, docs.ts:393-395) and no
//   repository. S4_PROJECT_NAME / S4_PROJECT_BRIEF name it (defaults: gen-site, R4-02's brief).
// R0-14: after Create, the Inbox is read for the create-repository card; when it shows, "Not now"
// is pressed (C.repoCardNotNow, selector proven against InboxPage.tsx:995/1028/1200 and
// repo-create.ts:114). "Create the repository" is never pressed, nor the project page's
// "Create a repository" button (data-testid create-repo, ProjectPage.tsx:233): its presence is
// only logged.
const fs = require("node:fs");
const { spawnSync } = require("node:child_process");
const C = require("./r-common.cjs");
const MODE = C.PROFILE === "/home/frp/fr-4-rehearsal" ? "folder" : C.PROFILE === "/home/frp/fr-4-rehearsal2" ? "app" : null;
const WORK = "/home/frp/fr4-rehearsal-work";
const FOLDER = `${WORK}/notes-site`;
const NAME = MODE === "folder" ? "Rehearsal notes" : process.env.S4_PROJECT_NAME || "gen-site";
const BRIEF =
  MODE === "folder"
    ? "A one-page notes site for a small reading club: index.html with a heading \"Club notes\" and a list of the next three meetings."
    : process.env.S4_PROJECT_BRIEF ||
      "A small events page generated from events.json by gen.mjs, with node --test tests. Keep events.js in step with events.json.";
C.run("r-06-project", async () => {
  if (!MODE) throw new Error(`this driver is for fr-4-rehearsal (folder) or fr-4-rehearsal2 (app-made) only, not ${C.PROFILE}`);
  if (!/^[A-Za-z0-9 ._-]{1,60}$/.test(NAME)) throw new Error(`bad project name ${JSON.stringify(NAME)}`);
  if (MODE === "folder") {
    if (!fs.existsSync(FOLDER)) {
      const r = spawnSync("runuser", ["-u", "frp", "--", "env", "-i", "PATH=/usr/bin:/bin", "mkdir", "-p", FOLDER], { encoding: "utf8" });
      if (r.status !== 0) throw new Error(`mkdir as frp failed: ${r.stderr}`);
    }
    const st = fs.statSync(FOLDER);
    C.log(`folder ${FOLDER}: uid ${st.uid}, entries ${fs.readdirSync(FOLDER).length}`);
  }
  const { page, close } = await C.open();
  await C.goto(page, "/");
  await C.click(page, "new-project", { expect: { visible: "new-project-dialog" }, nth: 0 });
  const dlg = C.tid(page, "new-project-dialog");
  C.log(`NEW PROJECT DIALOG: ${C.clean(await dlg.innerText()).slice(0, 900)}`);
  await dlg.locator('input[name="name"]').fill(NAME);
  await dlg.locator('textarea[name="brief"]').fill(BRIEF);
  const repo = dlg.locator('input[name="repo"]');
  if (MODE === "folder") await repo.fill(FOLDER);
  else {
    await repo.fill("");
    C.log(`app-made: "Repository link" left empty (placeholder "${await repo.getAttribute("placeholder")}")`);
  }
  const tag = MODE === "folder" ? "r06" : `r06-${NAME.replace(/[^A-Za-z0-9-]/g, "_")}`;
  await C.both(page, `${tag}a-new-project-filled`);
  const t0 = Date.now();
  await C.tid(page, "create-project").click();
  const landed = await C.waitFor(page, async (p) => /\/projects\/[^/]+/.test(p.url()) || (await C.vis(p, "link-offer").count()) > 0 || (await p.locator('[data-testid="new-project-dialog"] [role="alert"]').count()) > 0, 120000);
  C.log(`after Create (${((Date.now() - t0) / 1000).toFixed(1)} s): url ${page.url()} landed ${landed}`);
  if (!/\/projects\//.test(page.url())) {
    C.log(`DIALOG: ${C.clean(await dlg.innerText().catch(() => ""))}`);
    await C.both(page, `${tag}x-create-refused`);
    throw new Error("the project was not created");
  }
  const id = decodeURIComponent(/\/projects\/([^/?#]+)/.exec(page.url())[1]);
  C.recordId("project", id, MODE === "folder" ? `${NAME}, folder ${FOLDER}` : `${NAME}, app-made (no folder, no repository)`);
  await C.sleep(2500);
  C.log(`PROJECT PAGE: ${await C.mainText(page, 1500)}`);
  const createRepoButtons = await C.vis(page, "create-repo").count();
  C.log(`project page "Create a repository" button (create-repo) shown: ${createRepoButtons} (never pressed)`);
  await C.both(page, `${tag}b-project-page`);
  const p = await C.get(`/projects/${encodeURIComponent(id)}`);
  const pj = p.json?.project ?? p.json;
  C.log(`GET project: repos ${JSON.stringify(pj?.repos)} keys ${Object.keys(p.json ?? {}).join(",").slice(0, 300)}`);
  if (MODE === "folder") C.log(`folder after create: ${fs.readdirSync(FOLDER).join(", ") || "(empty)"}`);
  else {
    const ws = `${C.PROFILE}/data/projects/${id}/workspace`;
    C.log(`app-made folder ${ws}: ${fs.existsSync(ws) ? fs.readdirSync(ws).join(", ") || "(empty)" : "not made yet"}`);
    await C.goto(page, `/projects/${encodeURIComponent(id)}/files`);
    await C.sleep(2000);
    C.log(`FILES TAB: ${C.clean(await C.text(page, "files-tab")).slice(0, 900)}`);
    await C.both(page, `${tag}c-files-tab`);
  }
  // R0-14 path: the card is filed only after a session planned code work AND the GitHub token let
  // the preview through (repo-create.ts:203, :488-515). Without GitHub it is not expected here.
  const card = await C.repoCardNotNow(page, `${tag}d-inbox`);
  C.log(`R0-14 result: card seen ${card.seen}, "Not now" pressed ${card.pressed}${card.title ? `, title "${card.title}"` : ""}`);
  if (!card.seen) await C.both(page, `${tag}d-inbox-no-card`);
  await C.stepApi(MODE === "folder" ? "06-project" : `06-project-${NAME.replace(/[^A-Za-z0-9-]/g, "_")}`);
  C.ledger();
  await close();
});
