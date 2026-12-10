// Usage: node mech.mjs <repo-copy-dir>
// Runs kite/build-events.mjs 30 times (like events-js.test.mjs does twice per run) while this
// process reads kite/events.js in a loop; counts reads that are not the complete file.
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
const dir = process.argv[2];
const file = dir + '/kite/events.js';
const full = readFileSync(file, 'utf8');
let reads = 0, empty = 0, partial = 0;
let running = true;
(async () => {
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => spawn(process.execPath, [dir + '/kite/build-events.mjs']).on('exit', r));
  }
  running = false;
})();
function loop() {
  for (let k = 0; k < 2000; k++) {
    const s = readFileSync(file, 'utf8');
    reads++;
    if (s.length === 0) empty++; else if (s !== full) partial++;
  }
  if (running) setImmediate(loop); else console.log(JSON.stringify({ reads, empty, partial, fullLength: full.length }));
}
loop();
