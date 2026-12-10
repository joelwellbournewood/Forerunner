// Read-only: the project's tasks and the running session, from the daemon (never prints the token).
const d = require("/home/frp/fr-p/runtime/daemon.json");
const P = "01a25e7f-7aa7-73df-84e2-c320a10f4daa";
const h = { Authorization: "Bearer " + d.token };
(async () => {
  const t = await (await fetch(`${d.url}/projects/${P}/tasks`, { headers: h })).json();
  for (const x of t) console.log(`${(x.status || "").padEnd(12)} ${JSON.stringify(x.display ?? "").slice(0, 60).padEnd(60)} | ${x.title.slice(0, 70)} | budget ${x.budgetChf ?? x.budget_chf ?? x.budget?.chf ?? "-"}`);
})().catch((e) => console.error("FAILED", e.message));
