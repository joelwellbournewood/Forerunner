// Why PUT /tasks/:id refused the rename of the cancelled task (N2 walk), and a later write the
// daemon does take on a cancelled task (its dependencies, as the Tasks tab's Dependencies does).
const R = require("/home/user/Forerunner/.claude/worktrees/wf_9d68c1b5-109-1/scripts/bench/recorder.cjs");
const NAME = "fixup2-live-early";
const id = process.argv[2];
(async () => {
  const t = (await R.api(NAME, "GET", `/tasks/${id}`)).task;
  const put = await R.apiRaw(NAME, "PUT", `/tasks/${id}`, {
    version: t.version,
    title: "Write the April and May notes page",
  });
  console.log("PUT", put.status, JSON.stringify(put.body).slice(0, 400), t.version, t.updated_at ?? t.updatedAt);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
