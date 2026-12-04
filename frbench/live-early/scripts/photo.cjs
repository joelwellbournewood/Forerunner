// Setup not under test: the "Photo club" project and its tasks, one failing task per session.
// node photo.cjs <bench> create            -> creates the project (prints its id)
// node photo.cjs <bench> task <projectId> <title> <outcome>   -> adds a ready task and runs a session
// node photo.cjs <bench> retry <taskId>    -> moves a failed task to ready and runs a session
// node photo.cjs <bench> add <projectId> <title> <outcome>    -> adds a ready task, no session
const R = require("/tmp/frbench/live-early-wt/scripts/bench/recorder.cjs");
const [bench, cmd, a, b, c] = process.argv.slice(2);

async function session(projectId) {
  const s = await R.startSession(bench, projectId, "planting a failure for the live check");
  const id = s.id ?? s.sessionId ?? s.session?.id;
  const done = await R.waitForSession(bench, id, 300_000);
  const tasks = await R.api(bench, "GET", `/projects/${encodeURIComponent(projectId)}/tasks`);
  console.log(
    JSON.stringify({
      session: id,
      status: done.status,
      tasks: tasks.map((t) => ({ id: t.id, title: t.title, status: t.status })),
    }),
  );
}

(async () => {
  if (cmd === "create") {
    const p = await R.api(bench, "POST", "/projects", {
      name: "Photo club",
      goal: "A small website for the photo club: welcome page, gallery, meeting map, contact form and a French version.",
    });
    console.log(JSON.stringify({ id: p.id ?? p.project?.id, raw: p }).slice(0, 600));
    return;
  }
  if (cmd === "task" || cmd === "add") {
    const t = await R.api(bench, "POST", `/projects/${encodeURIComponent(a)}/tasks`, {
      title: b,
      outcome: c,
      acceptanceCriteria: [],
    });
    console.log(JSON.stringify(t).slice(0, 300));
    if (cmd === "task") await session(a);
    return;
  }
  if (cmd === "retry") {
    const task = await R.api(bench, "GET", `/tasks/${encodeURIComponent(a)}`);
    const t = task.task ?? task;
    await R.api(bench, "POST", `/tasks/${encodeURIComponent(a)}/transition`, {
      version: t.version,
      to: "ready",
    });
    await session(t.projectId ?? t.project_id ?? b);
    return;
  }
})().catch((e) => {
  console.error(String(e).slice(0, 2000));
  process.exit(1);
});
