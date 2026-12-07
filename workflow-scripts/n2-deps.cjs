// N2 walk, part 2: a later write the daemon takes on a cancelled task (its dependencies, POST
// /tasks/:id/dependencies; the rename was refused: "Reopen it first, then edit it."), then the
// project's Chat asked again in the app; prints recall's task hit as the model received it.
const fs = require("node:fs");
const path = require("node:path");
const R = require("/home/user/Forerunner/.claude/worktrees/wf_9d68c1b5-109-1/scripts/bench/recorder.cjs");
const NAME = "fixup2-live-early";
const benchDir = path.join("/tmp/frbench", NAME);
const id = process.argv[2];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const projectId = JSON.parse(fs.readFileSync(path.join(benchDir, "steps", "n1-walk.json"), "utf8")).projectId;
  const t = (await R.api(NAME, "GET", `/tasks/${id}`)).task;
  const tasks = await R.api(NAME, "GET", `/projects/${projectId}/tasks`);
  const other = tasks.find((x) => x.id !== id && x.status !== "cancelled");
  const dep = await R.apiRaw(NAME, "POST", `/tasks/${id}/dependencies`, {
    version: t.version,
    dependsOn: [other.id],
    reason: "walk: a later write to the cancelled task",
  });
  const after = (await R.api(NAME, "GET", `/tasks/${id}`)).task;
  console.log("dependencies", dep.status, JSON.stringify(dep.body).slice(0, 300));
  console.log("row", after.status, "updated_at", after.updated_at ?? after.updatedAt);
  const ui = R.bench(NAME).uiUrl;
  const { browser, context, page } = await R.openApp(NAME, { path: `/projects/${projectId}/chat` });
  try {
    await R.skipSetup(page).catch(() => undefined);
    await page.goto(`${ui}/projects/${projectId}/chat`, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
    const before = R.modelCalls(NAME).length;
    await page.getByTestId("chat-input").fill("When did I cancel the April notes page?");
    await page.getByTestId("chat-send").click();
    await R.until(
      () => {
        const calls = R.modelCalls(NAME).slice(before);
        return calls.some((c) => JSON.stringify(c).includes("recall")) && calls.length >= 2 ? true : null;
      },
      60_000,
      500,
      "the chat's recall and its answer",
    );
    await sleep(3000);
    const text = await R.step(page, "N2 chat asked again after a later write", { waitMs: 500 });
    const calls = R.modelCalls(NAME).slice(before);
    const blob = calls.map((c) => JSON.stringify(c)).join("\n").replace(/\\n/g, "\n");
    const hits = [...new Set(blob.split("\n").map((l) => l.trim()).filter((l) => /^r\d+ \[task, /.test(l)))];
    console.log("hits", JSON.stringify(hits, null, 1));
    console.log(
      "page",
      JSON.stringify(
        text
          .split("\n")
          .map((l) => l.trim())
          .filter((l) => /April|cancel|Dec/.test(l))
          .slice(-6),
        null,
        1,
      ),
    );
  } finally {
    await context.close().catch(() => undefined);
    if (browser) await browser.close().catch(() => undefined);
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
