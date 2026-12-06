// The stand-in's seven-step web chain (FORERUNNER_BENCH_PLAN=chain) on a bench: plan, approve
// (which starts the session), wait for every session to end, and read each task's status.
const R = require("/tmp/frbench/wt-sc10/scripts/bench/recorder.cjs");
const NAME = process.argv[2];
(async () => {
  const chain = await R.createPlannedProject(NAME, {
    project: "Chain page",
    goal: "A page built in seven steps",
    brief: "A one-page website that shows today's date and a greeting; plain HTML",
  });
  const pid = encodeURIComponent(chain.projectId);
  let list = await R.until(async () => {
    const l = await R.api(NAME, "GET", `/sessions?projectId=${pid}`);
    return l.length ? l : null;
  }, 60_000, 500, "a session");
  if (!list.length) await R.startSession(NAME, chain.projectId);
  const ended = await R.until(async () => {
    const l = await R.api(NAME, "GET", `/sessions?projectId=${pid}`);
    return l.length && l.every((s) => ["completed", "stopped", "failed", "killed"].includes(s.status)) ? l : null;
  }, 900_000, 1000, "every session to end");
  const tasks = await R.api(NAME, "GET", `/projects/${pid}/tasks`);
  const out = {
    sessions: ended.map((s) => ({ status: s.status, summary: s.summary })),
    tasks: (Array.isArray(tasks) ? tasks : tasks.tasks).map((t) => `${t.title} = ${t.status}`),
  };
  console.log(JSON.stringify(out, null, 1));
})().catch((e) => { console.error(e); process.exit(1); });
