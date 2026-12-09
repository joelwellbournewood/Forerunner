// Prints each project's sessions with their spent figures, for comparing across restarts.
const path = require("node:path");
const [repo, NAME] = process.argv.slice(2);
const R = require(path.join(repo, "scripts/bench/recorder.cjs"));
(async () => {
  const projects = await R.api(NAME, "GET", "/projects");
  const list = Array.isArray(projects) ? projects : (projects.projects ?? []);
  for (const p of list) {
    const ss = await R.api(NAME, "GET", `/sessions?projectId=${encodeURIComponent(p.id)}`);
    const sessions = Array.isArray(ss) ? ss : (ss.sessions ?? []);
    for (const s of sessions) {
      console.log(
        JSON.stringify({ project: p.name, session: s.id.slice(-6), status: s.status, spent: s.spent }),
      );
    }
  }
})();
