// R0-04 step 16: quit from the tray (quit4.sh: right click on the tray icon, "Quit Forerunner")
// and a clean exit: the app, its runuser and the daemon gone, no frp process left, daemon.json
// removed. Before quitting: the last ledger read and API views. After: the profile's shell logs
// (which hold the stand-in line) are copied to logs/app-rehearsal-*.log as the app log evidence.
// R16_STOP_X=1 also stops Xvfb and stalonetray when start4.sh started them for this profile.
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const C = require("./r-common.cjs");
C.run("r-16-quit", async () => {
  const prof = path.basename(C.PROFILE);
  const led = C.ledger();
  await C.stepApi("16-before-quit");
  const t0 = Date.now();
  const args = [path.join(__dirname, "quit4.sh"), prof, ...(process.env.R16_STOP_X === "1" ? ["--stop-x"] : [])];
  const r = spawnSync("bash", args, { encoding: "utf8", timeout: 180000 });
  const out = C.clean(r.stdout + r.stderr);
  C.log(`quit4.sh exit ${r.status} in ${((Date.now() - t0) / 1000).toFixed(1)} s: ${out.slice(0, 1500)}`);
  const left = spawnSync("ps", ["-u", "frp", "-o", "pid=,args="], { encoding: "utf8" }).stdout.trim();
  C.log(`frp processes left: ${left ? left.split("\n").map((l) => l.trim().slice(0, 100)).join(" | ") : "none"}`);
  const dj = fs.existsSync(path.join(C.PROFILE, "runtime", "daemon.json"));
  C.log(`daemon.json ${dj ? "still there" : "removed"}`);
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..*/, "Z");
  for (const f of ["desktop-shell.log", "daemon-shell.log"]) {
    const src = path.join(C.PROFILE, "logs", f);
    if (!fs.existsSync(src)) continue;
    const dst = path.join("/tmp/frbench/step4/logs", `app-rehearsal-${f.replace(".log", "")}-${stamp}.log`);
    fs.writeFileSync(dst, C.scrub(fs.readFileSync(src, "utf8")));
    const line = fs.readFileSync(dst, "utf8").split("\n").find((l) => /stand-in model "fake"/.test(l));
    C.log(`copied ${src} -> ${dst}; stand-in line: ${line ?? "(none)"}`);
  }
  C.log(`ledger at the end of the walk: ${led.text}`);
  if (r.status !== 0) throw new Error(`quit4.sh exit ${r.status}`);
  if (dj) throw new Error("daemon.json left behind");
  if (left && /forerunner|node/.test(left)) throw new Error("Forerunner processes left");
});
