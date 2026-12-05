"use strict";
// Bench check (not committed): a skill switched on while a session runs is told in the session
// log as a person line, and the run after it does not read it.
const path = require("node:path");
const R = require(path.resolve(process.argv[2], "scripts/bench/recorder.cjs"));
const NAME = process.argv[3];
const enc = encodeURIComponent;

(async () => {
  const projects = await R.api(NAME, "GET", "/projects");
  const list = Array.isArray(projects) ? projects : (projects.projects ?? []);
  const project = list.find((p) => /^Skills walk/.test(p.name));
  if (!project) throw new Error("no Skills walk project");
  const key = `repo:${project.id}:release-notes`;
  await R.api(NAME, "POST", `/skills/${enc(key)}/toggle`, { enabled: false });
  const before = await R.api(NAME, "GET", `/sessions?projectId=${enc(project.id)}`);
  const beforeIds = (Array.isArray(before) ? before : (before.sessions ?? [])).map((s) => s.id);
  for (const title of ["Write the release notes in NOTES.md again", "Write the release notes in RELEASE.md"]) {
    await R.api(NAME, "POST", `/projects/${enc(project.id)}/tasks`, {
      title,
      outcome: "The notes list the merged change",
      acceptanceCriteria: ["The file exists"],
      priority: "medium",
      status: "ready",
      dependsOn: [],
      specialist: "coder",
      riskTier: 1,
    });
  }
  await R.startSession(NAME, project.id, "skills fixup: switched on mid-session");
  await R.api(NAME, "POST", `/skills/${enc(key)}/toggle`, { enabled: true });
  let session = null;
  await R.until(
    async () => {
      const all = await R.api(NAME, "GET", `/sessions?projectId=${enc(project.id)}`);
      const rows = Array.isArray(all) ? all : (all.sessions ?? []);
      session = rows.find((s) => !beforeIds.includes(s.id)) ?? null;
      return session && !["running", "planned", "paused"].includes(session.status);
    },
    300_000,
    1000,
    "the session to end",
  );
  const events = await R.api(NAME, "GET", `/sessions/${enc(session.id)}/events`);
  const person = (Array.isArray(events) ? events : [])
    .filter((e) => e.audience === "person")
    .map((e) => `${e.type}: ${e.text ?? ""}`);
  const detailSkill = (Array.isArray(events) ? events : [])
    .filter((e) => e.audience !== "person" && /skill/i.test(e.text ?? ""))
    .map((e) => `${e.type}: ${e.text ?? ""}`);
  const b = R.bench(NAME);
  const { browser, page } = await R.openApp(NAME);
  try {
    await page.goto(`${b.uiUrl}/sessions/${enc(session.id)}`);
    await page.waitForTimeout(3000);
    await R.step(page, "fixup switched on mid-session");
  } finally {
    await browser.close();
  }
  console.log(JSON.stringify({ session: session.id, status: session.status, person, detailSkill }, null, 2));
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
