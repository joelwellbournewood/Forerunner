const C = require("/tmp/frbench/step4/drive/r-common.cjs");
(async () => { const h = (await C.get("/health")).json; console.log(`killActive ${h.killActive} at ${C.utc()}`); })().catch((e) => { console.error(String(e)); process.exit(1); });
