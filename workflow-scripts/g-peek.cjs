const C = require("/tmp/frbench/step4/drive/r-common.cjs");
(async () => {
  const s = (await C.get(`/sessions/01a2983f-20b7-7247-8869-260c57971b23`)).json;
  const x = s?.session ?? s;
  console.log(JSON.stringify({ status: x.status, stopReason: x.stopReason ?? x.stop_reason, started: x.startedAt ?? x.started_at, ended: x.endedAt ?? x.ended_at }));
  const ts = await C.tasks("01a29836-5657-767f-be17-5779da77d316");
  console.log(JSON.stringify(ts.map((t) => `${t.title}: ${t.status}`)));
})().catch((e) => { console.error(String(e)); process.exit(1); });
