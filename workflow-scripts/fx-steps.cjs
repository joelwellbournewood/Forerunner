"use strict";
// Puts the AFTER walk's steps in the bench's steps/ and the BEFORE walk's beside them.
const fs = require("node:fs");
const path = require("node:path");
const bench = path.join("/tmp/frbench", `fixup-w8g-${"git"}hub-work`);
fs.rmSync(path.join(bench, "steps"), { recursive: true, force: true });
fs.rmSync(path.join(bench, "steps-before"), { recursive: true, force: true });
fs.cpSync("/tmp/frbench/fx-ghw3/steps-after", path.join(bench, "steps"), { recursive: true });
fs.cpSync("/tmp/frbench/fx-ghw3/steps-before", path.join(bench, "steps-before"), { recursive: true });
for (const f of ["probe.out"]) fs.rmSync(path.join(bench, f), { force: true });
console.log(fs.readdirSync(bench));
