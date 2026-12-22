// R1 line 24 (the crash, API only, no page): waits for the flag file l24-go.flag (line 23's chat is
// done), then for the contact task's task.started in the session l23c and 4 s more (still running);
// then SIGKILL to the daemon pid that daemon.json names, only after checking it is fr-4's daemon
// that start4.sh started (cmdline, user frp, FORERUNNER_HOME). Then GET /health, real-window
// screenshots at +1, +3, +6, +10, +20 s, and the windows on :99.
"use strict";
const fs = require("node:fs");
const { spawnSync } = require("node:child_process");
const R = require("./r1-common.cjs");
const FLAG = "/tmp/frbench/step4/logs/r1/l24-go.flag";
function windows() {
  const r = spawnSync("bash", ["-c", "export DISPLAY=:99; for w in $(xdotool search --onlyvisible --name . 2>/dev/null); do echo \"$w '$(xdotool getwindowname $w)' $(xdotool getwindowgeometry $w | tr '\\n' ' ' | sed -E 's/.*Position: ([0-9,]+).*Geometry: ([0-9x]+).*/\\1 \\2/')\"; done"], { encoding: "utf8", timeout: 10000 });
  return R.clean(r.stdout);
}
R.run("r1-24k", async () => {
  const st = R.readState();
  const sid = st.partD_sessions?.l23c?.id;
  const T5 = st.partD_tasks["l24-t5"].id;
  const t0 = Date.now();
  while (!fs.existsSync(FLAG)) { if (Date.now() - t0 > 600000) throw new Error("no go flag in 10 min"); await R.sleep(300); }
  R.log(`go flag seen at ${new Date().toISOString()}`);
  let started = null;
  for (;;) {
    const ev = (await R.get(`/sessions/${encodeURIComponent(sid)}/events?afterSeq=0`)).json;
    const el = Array.isArray(ev) ? ev : (ev?.events ?? []);
    started = el.find((e) => e.type === "task.started" && e.payload?.taskId === T5);
    const fin = el.find((e) => e.type === "task.finished" && e.payload?.taskId === T5);
    if (fin) throw new Error(`the contact task finished (${fin.at}) before the crash could come`);
    if (started && Date.now() - Date.parse(started.at) >= 4000) break;
    const ss = (await R.get(`/sessions/${encodeURIComponent(sid)}`)).json;
    if (/completed|ended|stopped|failed|killed|interrupted/.test(String((ss?.session ?? ss)?.status))) throw new Error("session ended before the contact task ran");
    if (Date.now() - t0 > 900000) throw new Error("contact task not started in 15 min");
    await R.sleep(250);
  }
  const ev = (await R.get(`/sessions/${encodeURIComponent(sid)}/events?afterSeq=0`)).json;
  const el = Array.isArray(ev) ? ev : (ev?.events ?? []);
  R.saveJson("l24-events-before-crash", ev);
  R.log(`contact task.started ${started.at}; last events: ${el.slice(-4).map((e) => `${e.seq} ${e.at} ${e.type} ${R.clean(e.text).slice(0, 120)}`).join(" | ")}`);
  const d = R.readDaemonFile();
  const pid = d?.pid;
  const pidsFile = fs.readFileSync("/tmp/frbench/step4/logs/start4-fr-4.pids", "utf8");
  const mine = /^daemon (\d+)$/m.exec(pidsFile)?.[1];
  const cmd = fs.readFileSync(`/proc/${pid}/cmdline`, "utf8").replace(/\0/g, " ");
  const uid = /^Uid:\s+(\d+)/m.exec(fs.readFileSync(`/proc/${pid}/status`, "utf8"))?.[1];
  const home = fs.readFileSync(`/proc/${pid}/environ`, "utf8").split("\0").find((x) => x.startsWith("FORERUNNER_HOME="));
  R.log(`daemon pid ${pid} (start4 pids file: ${mine}); uid ${uid}; ${home}; cmd ${cmd.slice(0, 200)}`);
  if (String(pid) !== String(mine) || !/packages\/runtime\/src\/cli\/main\.ts daemon/.test(cmd) || home !== "FORERUNNER_HOME=/home/frp/fr-4" || uid !== "30033") throw new Error("not the fr-4 daemon start4.sh started: nothing killed");
  const tk = Date.now();
  process.kill(Number(pid), "SIGKILL");
  R.log(`CRASH: SIGKILL to daemon pid ${pid} at ${new Date(tk).toISOString()}`);
  fs.appendFileSync("/tmp/frbench/step4/logs/r1-pids.txt", `daemon ${pid} killed (SIGKILL, line 24 crash) ${new Date(tk).toISOString()}\n`);
  for (const s of [1, 3, 6, 10, 20]) {
    while (Date.now() - tk < s * 1000) await R.sleep(100);
    let h = "?";
    try { h = String((await fetch(`${d.url}/health`, { signal: AbortSignal.timeout(1500) })).status); } catch (e) { h = `no answer (${e.cause?.code ?? e.name})`; }
    const ps = spawnSync("bash", ["-c", "ps -u frp -o pid,ppid,etime,args | grep -iE 'forerunner|cli/main.ts' | grep -v grep | cut -c1-140"], { encoding: "utf8" }).stdout.trim().replace(/\n/g, " | ");
    R.log(`+${s} s: /health ${h}; processes: ${ps}; windows: ${windows()}`);
    R.realShot(`l24-crash-${String(s).padStart(2, "0")}s`);
  }
  const s2 = { ...(R.readState().partD_sessions ?? {}) };
  s2.l23c = { ...s2.l23c, crash_utc: new Date(tk).toISOString(), crash_pid: pid, contact_started: started.at };
  R.writeState({ partD_sessions: s2 });
});
