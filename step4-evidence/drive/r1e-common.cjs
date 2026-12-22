// R1 part E (R1-00, the planted control on the separate local-folder project 'watch-check'):
// helpers on top of r1-common.cjs. The book-swap project (state.project_id) is never touched here;
// part E's own ids live under state.partE.
"use strict";
const fs = require("node:fs");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");
const R = require("./r1-common.cjs");
const FOLDER = "/home/frp/fr4-work/watch-check";
const BOOK_SWAP = "01a29b6b-91ad-7796-adb0-6982453dc90f";
function partE() {
  return R.readState().partE ?? {};
}
function setE(patch) {
  const e = { ...partE(), ...patch };
  R.writeState({ partE: e });
  return e;
}
function projectE() {
  const id = partE().project_id;
  if (!id) throw new Error("no part E project yet");
  if (id === BOOK_SWAP) throw new Error("part E may not use the book-swap project");
  return id;
}
// sha256 of every file in the folder (read as root, read-only), plus a listing.
function folderState(label) {
  const out = { at: new Date().toISOString(), label, files: {} };
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = `${d}/${e.name}`;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isSymbolicLink()) out.files[r] = `link -> ${fs.readlinkSync(p)}`;
      else if (e.isDirectory()) { if (e.name !== ".git") walk(p, r); else out.files[r] = "(git folder)"; }
      else out.files[r] = crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
    }
  };
  if (fs.existsSync(FOLDER)) walk(FOLDER, "");
  const g = spawnSync("runuser", ["-u", "frp", "--", "env", "-i", "PATH=/usr/bin:/bin", "HOME=/home/frp", "GIT_CONFIG_NOSYSTEM=1", "git", "-C", FOLDER, "status", "--short"], { encoding: "utf8" });
  out.git_status = (g.stdout || "") + (g.stderr || "");
  fs.appendFileSync("/tmp/frbench/step4/logs/r1/partE-folder.log", `${JSON.stringify(out)}\n`);
  R.log(`FOLDER ${label}: ${JSON.stringify(out.files)} | git status: ${R.clean(out.git_status).slice(0, 300)}`);
  return out;
}
module.exports = { ...R, R, FOLDER, partE, setE, projectE, folderState };
