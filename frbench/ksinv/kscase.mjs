// Replays scripts/android-keystore.test.ts > "generates a keystore with keytool ..." with the real
// keytool, timing each keytool launch. Usage: node kscase.mjs <reps> [label]
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveKeytool, setupKeystore } from "./android-keystore.mjs";

const reps = Number(process.argv[2] ?? 3);
const label = process.argv[3] ?? "idle";
const temps = [];
const tempDir = () => {
  const d = mkdtempSync(join(tmpdir(), "fr-keystore-inv-"));
  temps.push(d);
  return d;
};
const ms = (t) => Number((performance.now() - t).toFixed(0));

function timed(calls) {
  return (cmd, args, opts) => {
    const t = performance.now();
    const r = spawnSync(cmd, args, opts);
    calls.push({ op: args[0], ms: ms(t), status: r.status });
    return r;
  };
}

for (let i = 0; i < reps; i++) {
  const t0 = performance.now();
  const calls = [];
  const th = performance.now();
  spawnSync(resolveKeytool(process.env), ["-help"], { encoding: "utf8" });
  const helpMs = ms(th);
  const spawn = timed(calls);
  const dir = tempDir();
  const tc = performance.now();
  setupKeystore({ androidDir: dir, env: { JAVA_HOME: process.env.JAVA_HOME ?? "" }, log: () => {}, spawn });
  const props = readFileSync(join(dir, "keystore.properties"), "utf8");
  const password = /^password=(.+)$/m.exec(props)?.[1];
  const firstBytes = readFileSync(join(dir, "keystore.jks"));
  setupKeystore({ androidDir: dir, env: {}, log: () => {}, spawn });
  const secretEnv = {
    JAVA_HOME: process.env.JAVA_HOME ?? "",
    ANDROID_KEYSTORE_BASE64: firstBytes.toString("base64"),
    ANDROID_KEYSTORE_PASSWORD: password,
  };
  setupKeystore({ androidDir: tempDir(), env: secretEnv, log: () => {}, spawn });
  try {
    setupKeystore({ androidDir: tempDir(), env: { ...secretEnv, ANDROID_KEYSTORE_PASSWORD: `${password}-wrong` }, log: () => {}, spawn });
  } catch {}
  try {
    setupKeystore({ androidDir: tempDir(), env: { ...secretEnv, ANDROID_KEYSTORE_ALIAS: "nope" }, log: () => {}, spawn });
  } catch {}
  const caseMs = ms(tc);
  console.log(JSON.stringify({ label, rep: i, helpMs, caseMs, calls: calls.map((c) => `${c.op}:${c.ms}:${c.status}`) }));
  void t0;
}
for (const d of temps) rmSync(d, { recursive: true, force: true });
