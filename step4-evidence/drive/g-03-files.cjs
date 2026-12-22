// Gaps pass (21 Dec), R0-04 4(b): what the app shows a person about an app-made project's folder:
// the Files tab (apps/ui/src/pages/project/FilesTab.tsx: files-tab, file-list, folder path with
// Open folder / Copy path, components/FolderPath.tsx) and GET /projects/:id's "folder". Read only.
// G03_LABEL names the shots (before-seed / after-seed / after-run).
const C = require("./r-common.cjs");
C.run("g-03-files", async () => {
  if (C.PROFILE !== "/home/frp/fr-4-rehearsal2") throw new Error(`wrong profile ${C.PROFILE}`);
  const label = (process.env.G03_LABEL || "files").replace(/[^A-Za-z0-9-]/g, "_");
  const id = await C.projectId();
  const pj = (await C.get(`/projects/${encodeURIComponent(id)}`)).json;
  C.log(`GET project ${id}: name ${pj?.name}, folder ${JSON.stringify(pj?.folder)}, repository ${JSON.stringify(pj?.repository)}, repos ${JSON.stringify(pj?.repos)}`);
  const { page, close } = await C.open();
  await C.goto(page, `/projects/${encodeURIComponent(id)}/files`);
  await C.waitVisible(page, "files-tab", { timeout: 20000 });
  await C.sleep(2000);
  C.log(`FILES TAB (${label}): ${C.clean(await C.text(page, "files-tab")).slice(0, 1500)}`);
  const ids = await page.locator('[data-testid="files-tab"] [data-testid]').evaluateAll((els) => [...new Set(els.map((e) => e.getAttribute("data-testid")))]);
  C.log(`testids in the Files tab: ${ids.join(", ")}`);
  const rows = await page.locator('[data-testid="file-row"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-path")));
  C.log(`file rows: ${JSON.stringify(rows)}`);
  await C.both(page, `g03-${pj?.name ?? "p"}-${label}`.replace(/[^A-Za-z0-9._-]/g, "_"));
  await close();
});
