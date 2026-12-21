// R0-04 step 1: start the installed app on the rehearsal profile (start4.sh, stand-in model
// 'fake'), time start -> /health, check the app log names the stand-in model, open the UI and
// wait for the setup assistant.
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const C = require("./r-common.cjs");
const PROF = path.basename(C.PROFILE);
C.run("r-01-start", async () => {
  if (fs.existsSync(path.join(C.PROFILE, "runtime", "daemon.json"))) {
    const d = C.readDaemonFile();
    C.log(`daemon.json exists already (pid ${d?.pid}); not starting a second app`);
  } else {
    const t0 = Date.now();
    const r = spawnSync("bash", ["/tmp/frbench/step4/drive/start4.sh", PROF], { encoding: "utf8", timeout: 240000 });
    C.log(`start4.sh exit ${r.status} after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    for (const line of (r.stdout || "").split("\n").filter(Boolean)) C.log(`  start4: ${line}`);
    if (r.stderr) C.log(`  start4 stderr: ${C.clean(r.stderr).slice(0, 500)}`);
    if (r.status !== 0) throw new Error("start4.sh did not see /health");
    const m = /health-ok \S+ after (\d+) s/.exec(r.stdout);
    C.log(`TIMING start -> /health: ${m ? m[1] : "?"} s (start4.sh), ${((Date.now() - t0) / 1000).toFixed(1)} s with Xvfb/tray`);
  }
  // The stand-in line: the shell writes it to the daemon log and to its own log.
  const want = 'the daemon runs on the stand-in model "fake"';
  for (const f of [path.join(C.PROFILE, "logs", "daemon.log"), path.join(C.PROFILE, "logs", "desktop-shell.log")]) {
    let t = "";
    try { t = fs.readFileSync(f, "utf8"); } catch { C.log(`${f}: not there`); continue; }
    const lines = t.split("\n").filter((l) => l.includes(want));
    C.log(`${f}: ${lines.length} line(s) with ${JSON.stringify(want)}; last: ${JSON.stringify(lines.at(-1) ?? "")}`);
  }
  const pidsFile = `/tmp/frbench/step4/logs/start4-${PROF}.pids`;
  const appLog = /log=(\S+)/.exec(fs.readFileSync(pidsFile, "utf8"))?.[1];
  if (appLog) {
    const lines = fs.readFileSync(appLog, "utf8").split("\n").filter((l) => l.includes(want));
    C.log(`app log ${appLog}: ${lines.length} line(s); last: ${JSON.stringify(lines.at(-1) ?? "")}`);
  }
  const { page, close } = await C.open();
  const h = await C.get("/health");
  C.log(`GET /health -> ${h.status} ${C.clean(JSON.stringify(h.json)).slice(0, 400)}`);
  const t1 = Date.now();
  await C.goto(page, "/");
  await C.waitVisible(page, "setup-page", { timeout: 60000 });
  C.log(`setup assistant visible ${((Date.now() - t1) / 1000).toFixed(1)} s after loading /`);
  C.log(`SETUP PAGE: ${C.clean(await C.text(page, "setup-page")).slice(0, 800)}`);
  await C.sleep(1500);
  await C.both(page, "r01-setup-welcome");
  await C.stepApi("01-start");
  C.ledger();
  await close();
});
