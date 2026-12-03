// Call the review bench's daemon API: node review-redo-api.cjs <bench> <METHOD> <route> [json]
const path = require("node:path");
const R = require(path.join(process.env.REPO, "scripts/bench/recorder.cjs"));
(async () => {
  const [, , name, method, route, body] = process.argv;
  const r = await R.api(name, method, route, body ? JSON.parse(body) : undefined);
  console.log(JSON.stringify(r, null, 1));
})().catch((e) => {
  console.error(String(e));
  process.exit(1);
});
