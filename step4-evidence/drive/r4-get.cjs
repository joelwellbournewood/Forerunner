// R4 (copied from r1-get.cjs): free GET of one daemon route, saved scrubbed to api/r4/<label>.json and printed (short).
// Usage: S4_PROFILE=/home/frp/fr-4 S4_RUN=r4 node r4-get.cjs <label> <route> [chars]
"use strict";
const R = require("./r4-common.cjs");
const [label, route, n] = process.argv.slice(2);
R.run("r4-get", async () => {
  if (!/^\/[A-Za-z0-9/_.?=&%-]*$/.test(route)) throw new Error(`bad route ${route}`);
  const r = await R.getSave(label, route);
  R.log(`GET ${route} -> ${r.status}: ${R.scrub(r.body).slice(0, Number(n || 3000))}`);
});
