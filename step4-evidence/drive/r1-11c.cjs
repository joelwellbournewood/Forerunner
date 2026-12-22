// R1 line 11, follow-up read (no call): the how-to task's drawer after the redo with the note:
// does 'What done looks like' show "children's books go on shelf C"? Also its API criteria and the queue.
"use strict";
const R = require("./r1-common.cjs");
const TASK = "01a29b72-2c5b-75e2-b30d-3bba8b7a2f4c";
R.run("r1-11c", async () => {
  const id = R.readState().project_id;
  const t = await R.getSave("l11c-task-how", `/tasks/${TASK}`);
  const tj = t.json?.task ?? t.json;
  R.log(`API status ${tj?.status} attempt ${tj?.attempt} criteria ${JSON.stringify(tj?.acceptanceCriteria)}`);
  R.log(`API children's-books criterion present: ${/children/i.test(JSON.stringify(tj?.acceptanceCriteria ?? ""))}`);
  const q = await R.getSave("l11c-queue", `/projects/${encodeURIComponent(id)}/queue`);
  for (const x of (Array.isArray(q.json) ? q.json : []).filter((x) => x.status !== "consumed")) R.log(`QUEUE open: ${x.kind} ${x.status} | ${R.clean(x.text)}`);
  const { page, close } = await R.open();
  await R.goto(page, `/projects/${encodeURIComponent(id)}/tasks`);
  await R.sleep(2000);
  await page.getByText("Write how.html: take one, leave one", { exact: false }).first().click();
  await R.sleep(2000);
  const drawer = page.locator('[role="dialog"], aside, [data-testid="task-drawer"]').last();
  const txt = R.clean(await drawer.innerText().catch(() => ""));
  R.log(`HOW TASK DRAWER: ${txt.slice(0, 3500)}`);
  R.log(`DRAWER mentions children: ${/children/i.test(txt)}; 'What done looks like' part: ${(txt.match(/What done looks like.{0,900}/) || ["(none)"])[0]}`);
  await R.both(page, "l11c-01-how-drawer");
  await close();
});
