// Read-only: the project's sessions and the words of each session's events (filtered by a pattern).
const d = require("/home/frp/fr-p/runtime/daemon.json");
const h = { Authorization: "Bearer " + d.token };
const P = "01a25e7f-7aa7-73df-84e2-c320a10f4daa";
const pat = new RegExp(process.argv[2] || ".", "i");
(async () => {
  const s = await (await fetch(`${d.url}/sessions?projectId=${P}`, { headers: h })).json();
  const list = Array.isArray(s) ? s : s.sessions ?? s.items ?? [];
  for (const x of list) {
    console.log(`== session ${x.id.slice(-6)} ${x.status} started ${x.startedAt ?? x.started_at ?? ""} ended ${x.endedAt ?? x.ended_at ?? ""}`);
    const ev = await (await fetch(`${d.url}/sessions/${x.id}/events?afterSeq=0`, { headers: h })).json();
    const evs = Array.isArray(ev) ? ev : ev.events ?? [];
    for (const e of evs) {
      const w = e.words ?? e.sentence ?? e.text ?? e.message ?? (e.event && (e.event.words ?? e.event.message)) ?? JSON.stringify(e).slice(0, 300);
      if (pat.test(w)) console.log(`  ${(e.at ?? e.occurredAt ?? e.ts ?? "").toString().slice(11, 19)} ${w.toString().replace(/\s+/g, " ").slice(0, 400)}`);
    }
  }
})().catch((e) => console.error("FAILED", e.message));
