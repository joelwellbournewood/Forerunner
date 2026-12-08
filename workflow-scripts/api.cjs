const R = require("/tmp/frbench/check2-helpers-visible/scripts/bench/recorder.cjs");
const [, , method, p, body] = process.argv;
R.api("check2hv", method, p, body ? JSON.parse(body) : undefined)
  .then((r) => console.log(JSON.stringify(r, null, 1)))
  .catch((e) => { console.error(String(e?.message ?? e)); process.exit(1); });
