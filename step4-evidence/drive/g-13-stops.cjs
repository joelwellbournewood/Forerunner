// Gaps pass (21 Dec), gap 2: press every Stop the UI offers on a stand-in session, as fast as a
// person can, and time each stop request. Kinds (G13_KINDS, comma-separated, in order):
//   page_after  session page "Stop after this task"  (SessionPage.tsx:674-683, POST /sessions/:id/pause)
//   page_now    session page "Stop now" -> "Stop now" (SessionPage.tsx:685-710, POST /sessions/:id/stop)
//   bar_after   run bar "Stop ▾" -> "Stop after this task" (RunIndicator.tsx:448-455, POST pause)
//   bar_now     run bar "Stop ▾" -> "Stop now" -> "Stop now" (RunIndicator.tsx:418-426,457-463, POST stop)
//   bar_all     run bar "Stop ▾" -> "Stop all" -> "Stop all" (RunIndicator.tsx:427-436,465-471, POST /kill),
//               then the banner's "Allow sessions again" (ShellBars.tsx:125-137, POST /resume; never
//               "Continue where it stopped", which starts sessions)
// Before every Start: GET /setup must say no credential is saved (C.credentialsGuard); after every
// kind: no Claude SDK leftovers, no non-stand-in billing source in daemon-shell.log. Each kind
// starts its own session from the project page's Start dialog (no screenshot between the press and
// the confirm, so the press is not late; the first walk at 10:56:44Z lost that race).
const C = require("./r-common.cjs");
const fs = require("node:fs");
const ticks = (pid) => {
  try {
    const f = fs.readFileSync(`/proc/${pid}/stat`, "utf8").split(") ")[1].split(" ");
    return Number(f[11]) + Number(f[12]);
  } catch {
    return null;
  }
};
// Established TCP connections to the daemon port, per process name:pid, read from /proc/net/tcp
// and each process's fd links (no ss on this machine). Read-only.
function connsByProc(port) {
  try {
    const inodes = new Set();
    for (const f of ["/proc/net/tcp", "/proc/net/tcp6"]) {
      let txt = "";
      try { txt = fs.readFileSync(f, "utf8"); } catch { continue; }
      for (const line of txt.split("\n").slice(1)) {
        const c = line.trim().split(/\s+/);
        if (c.length < 10) continue;
        const rport = parseInt(c[2].split(":")[1], 16);
        if (rport === port && c[3] === "01") inodes.add(c[9]);
      }
    }
    const out = {};
    if (!inodes.size) return out;
    for (const pid of fs.readdirSync("/proc").filter((d) => /^\d+$/.test(d))) {
      let fds = [];
      try { fds = fs.readdirSync(`/proc/${pid}/fd`); } catch { continue; }
      let n = 0;
      for (const fd of fds) {
        let l = "";
        try { l = fs.readlinkSync(`/proc/${pid}/fd/${fd}`); } catch { continue; }
        const m = /^socket:\[(\d+)\]$/.exec(l);
        if (m && inodes.has(m[1])) n++;
      }
      if (n) {
        let name = "?";
        try { name = fs.readFileSync(`/proc/${pid}/comm`, "utf8").trim(); } catch {}
        out[`${name}:${pid}`] = n;
      }
    }
    return out;
  } catch {
    return null;
  }
}
const ENDED = /^(stopped|completed|failed|killed)$/;
const KINDS = String(process.env.G13_KINDS || "page_after,page_now,bar_after,bar_now,bar_all").split(",").map((s) => s.trim()).filter(Boolean);
async function session(sid) {
  const r = await C.get(`/sessions/${encodeURIComponent(sid)}`);
  return r.json?.session ?? r.json;
}
async function events(sid) {
  const ev = (await C.get(`/sessions/${encodeURIComponent(sid)}/events?afterSeq=0`)).json;
  return Array.isArray(ev) ? ev : (ev?.events ?? ev?.items ?? []);
}
async function health() {
  return (await C.get("/health")).json ?? {};
}
C.run("g-13-stops", async () => {
  if (C.PROFILE !== "/home/frp/fr-4-rehearsal2") throw new Error(`wrong profile ${C.PROFILE}`);
  for (const k of KINDS) if (!["page_after", "page_now", "bar_after", "bar_now", "bar_all"].includes(k)) throw new Error(`unknown kind ${k}`);
  const id = await C.projectId();
  const { page, close } = await C.open();
  const netT0 = Date.now();
  const stopReq = (rq) => rq.method() === "POST" && /\/(sessions\/[^/]+\/(pause|stop)|kill|resume)$/.test(new URL(rq.url()).pathname);
  page.on("request", (rq) => {
    if (stopReq(rq)) C.log(`net sent ${rq.method()} ${new URL(rq.url()).pathname} at ${C.utc()} (+${Date.now() - netT0} ms)`);
  });
  page.on("requestfinished", async (rq) => {
    if (!stopReq(rq)) return;
    const t = rq.timing();
    const r = await rq.response().catch(() => null);
    const body = await r?.text().catch(() => "");
    C.log(`net done ${rq.method()} ${new URL(rq.url()).pathname} -> ${r?.status()} at ${C.utc()} (browser timing: startTime ${new Date(t.startTime).toISOString()}, requestStart +${Math.round(t.requestStart)} ms, responseStart +${Math.round(t.responseStart)} ms, responseEnd +${Math.round(t.responseEnd)} ms) body ${C.clean(body).slice(0, 300)}`);
  });
  page.on("requestfailed", (rq) => {
    if (stopReq(rq)) C.log(`net FAILED ${rq.method()} ${new URL(rq.url()).pathname}: ${rq.failure()?.errorText} at ${C.utc()}`);
  });
  const l0 = C.ledger();
  const outcome = {};
  for (const kind of KINDS) {
    const tag = `g13-${kind.replace("_", "")}`;
    if ((await health()).killActive) throw new Error("the kill switch is on before a Start");
    const ready = (await C.tasks(id)).filter((t) => t.status === "ready");
    C.log(`${kind}: ready tasks: ${ready.length}`);
    if (!ready.length) { outcome[kind] = "no task left to run"; continue; }
    await C.credentialsGuard(`Start (${kind})`);
    await C.goto(page, `/projects/${encodeURIComponent(id)}`);
    await C.click(page, "start-session", { expect: { visible: "start-session-dialog" } });
    await C.sleep(500);
    const t0 = Date.now();
    await C.click(page, "confirm-start-session", { expect: { visible: "start-session-notice" }, settle: 20000 });
    const open = C.tid(page, "start-session-open");
    let sid = (await open.count()) ? decodeURIComponent(/\/sessions\/([^/?#]+)/.exec((await open.getAttribute("href")) ?? "")?.[1] ?? "") : "";
    if (!sid) throw new Error("no session id after Start");
    C.recordId("session", sid, `g-13 Start for stop kind ${kind}`);
    C.log(`${kind}: started ${sid} at ${C.utc()}`);
    // Second walk (11:00Z): page_now's POST /stop was answered 12.3 s after it was sent, when the
    // session had ended by itself. A sampler outside the browser times GET /health (no token) and
    // GET /sessions/:id every 200 ms while the session runs, with the daemon's CPU ticks.
    const dpid = C.readDaemonFile()?.pid;
    const daemonUrl = new URL(C.readDaemonFile().url);
    const c0 = ticks(dpid);
    const samples = [];
    let sampling = true;
    const sampler = (async () => {
      while (sampling) {
        const s0 = Date.now();
        let hs = 0;
        try { hs = (await fetch(new URL("/health", daemonUrl), { signal: AbortSignal.timeout(40000) })).status; } catch {}
        const h1 = Date.now();
        let ss = "?";
        try { ss = String((await session(sid))?.status); } catch {}
        // Fourth walk (11:06Z): Stop now's POST reached the kill switch 24.1 s after it was
        // sent while GET /health stayed under 0.6 s, so the open TCP connections to the daemon
        // port are counted per process (ss -tnp, established), to see whether the browser had
        // its per-host connection limit filled by event streams.
        const conns = connsByProc(Number(daemonUrl.port));
        samples.push({ at: C.utc(), health: h1 - s0, hs, sess: Date.now() - h1, ss, conns });
        await C.sleep(200);
      }
    })();
    let pressedAt = null;
    let st = "?";
    if (kind.startsWith("page_")) {
      await C.goto(page, `/sessions/${encodeURIComponent(sid)}`);
      const btn = kind === "page_now" ? "stop-now" : "stop-after-task";
      const w0 = Date.now();
      while (Date.now() - w0 < 30000) {
        const b = page.locator(`[data-testid="${btn}"]:visible:not([disabled])`);
        if (await b.count()) {
          C.log(`${kind}: "${C.clean(await b.first().innerText())}" shown ${Date.now() - t0} ms after Start; pressing`);
          await b.first().click();
          if (kind === "page_now") {
            const yes = page.locator('[data-testid="stop-session"]:visible');
            await yes.waitFor({ timeout: 3000 });
            C.log(`${kind}: CONFIRM: ${C.clean(await page.locator('[data-testid="stop-now-confirm"]').innerText().catch(() => ""))}`);
            await yes.click({ timeout: 3000 });
          }
          pressedAt = Date.now();
          C.log(`${kind}: pressed at ${C.utc()} (${pressedAt - t0} ms after Start)`);
          break;
        }
        st = String((await session(sid))?.status ?? "?");
        if (ENDED.test(st)) break;
        await C.sleep(100);
      }
    } else {
      // Third walk (11:03Z): after Start the dialog stays open with its notice, "Open the session"
      // and "Close" (StartSessionDialog.tsx:549-552, 733-742, 802), and covers the run bar, so the
      // Stop ▾ presses never landed. A person closes it first; so does this driver.
      const dlg = C.tid(page, "start-session-dialog");
      await dlg.locator("button", { hasText: /^Close$/ }).last().click({ timeout: 3000 });
      await dlg.waitFor({ state: "hidden", timeout: 3000 });
      C.log(`${kind}: start dialog closed ${Date.now() - t0} ms after Start`);
      const w0 = Date.now();
      while (Date.now() - w0 < 30000) {
        const b = page.locator('[data-testid="run-stop"]:visible:not([disabled])');
        if (await b.count()) {
          C.log(`${kind}: run bar "${C.clean(await page.locator('[data-testid="run-entry"]').first().innerText().catch(() => ""))}" shown ${Date.now() - t0} ms after Start; opening Stop ▾`);
          // The run bar re-renders as the session moves on (10:01:04Z: Stop ▾ was gone before the
          // click landed), so a missed click is tried again while the session runs.
          const menu = page.locator('[data-testid="run-stop-menu"]:visible');
          // Third walk (11:02Z): 19 Playwright clicks in a row timed out (1.5 s each) while the
          // button was listed as visible, so this one is a mouse press at the button's place, as a
          // person's would be, after checking whether the button node stays in the page 300 ms.
          try {
            const h = await b.first().elementHandle({ timeout: 500 });
            const box = await h.boundingBox();
            await h.evaluate((n) => { n.__s4mark = 1; });
            await C.sleep(300);
            const same = await h.evaluate((n) => n.isConnected).catch(() => false);
            const nodes = await page.evaluate(() => [...document.querySelectorAll('[data-testid="run-stop"]')].map((n) => ({ marked: n.__s4mark === 1, connected: n.isConnected })));
            C.log(`${kind}: Stop ▾ at ${JSON.stringify(box)}; same node after 300 ms: ${same}; run-stop nodes now ${JSON.stringify(nodes)}`);
            await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
            await menu.waitFor({ timeout: 1500 });
          } catch (e) {
            C.log(`${kind}: Stop ▾ did not open (${String(e.message ?? e).split("\n")[0]}); trying again`);
            st = String((await session(sid))?.status ?? "?");
            if (ENDED.test(st)) break;
            continue;
          }
          C.log(`${kind}: MENU: ${C.clean(await menu.innerText())}`);
          if (kind === "bar_after") {
            await menu.locator('[data-testid="run-stop-after"]').click({ timeout: 3000, force: true });
          } else if (kind === "bar_now") {
            await menu.locator('[data-testid="run-stop-now"]').click({ timeout: 3000, force: true });
            const yes = menu.locator('[data-testid="run-stop-now-confirm"]');
            await yes.waitFor({ timeout: 3000 });
            C.log(`${kind}: CONFIRM: ${C.clean(await menu.innerText())}`);
            await yes.click({ timeout: 3000, force: true });
          } else {
            await menu.locator('[data-testid="kill-switch"]').click({ timeout: 3000, force: true });
            const yes = menu.locator('[data-testid="kill-confirm-stop"]');
            await yes.waitFor({ timeout: 3000 });
            C.log(`${kind}: CONFIRM: ${C.clean(await menu.innerText())}`);
            await yes.click({ timeout: 3000 });
          }
          pressedAt = Date.now();
          C.log(`${kind}: pressed at ${C.utc()} (${pressedAt - t0} ms after Start)`);
          break;
        }
        st = String((await session(sid))?.status ?? "?");
        if (ENDED.test(st)) break;
        await C.sleep(100);
      }
    }
    await C.both(page, `${tag}a-pressed`);
    let end = null;
    const e0 = Date.now();
    while (Date.now() - e0 < 90000) {
      const s = await session(sid);
      if (ENDED.test(String(s?.status))) { end = s; break; }
      await C.sleep(500);
    }
    sampling = false;
    await sampler;
    const c1 = ticks(dpid);
    const slow = samples.filter((x) => x.health > 500 || x.sess > 500);
    const connSeen = {};
    for (const x of samples) for (const [k, v] of Object.entries(x.conns ?? {})) connSeen[k] = Math.max(connSeen[k] ?? 0, v);
    C.log(`${kind}: CONNECTIONS to the daemon port, most at once per process: ${JSON.stringify(connSeen)}; by sample: ${JSON.stringify(samples.filter((_, i) => i % 5 === 0).map((x) => [x.at.slice(11, 21), x.conns]))}`);
    C.log(`${kind}: SAMPLER ${samples.length} samples; GET /health max ${Math.max(0, ...samples.map((x) => x.health))} ms, GET session max ${Math.max(0, ...samples.map((x) => x.sess))} ms; ${slow.length} over 500 ms ${JSON.stringify(slow.slice(0, 12))}; daemon CPU ${c1 - c0} ticks`);
    await C.sleep(1500);
    const endedAt = end?.endedAt ?? end?.ended_at ?? null;
    C.log(`${kind}: session ${sid} ${end ? `ended at ${endedAt}: status ${end.status}, stopReason ${end.stopReason ?? end.stop_reason ?? "-"}` : "not ended after 90 s"}${pressedAt && endedAt ? `, ${Date.parse(endedAt) - pressedAt} ms after the press` : ""}`);
    if (kind.startsWith("page_")) C.log(`${kind}: SESSION PAGE: ${await C.mainText(page, 1200)}`);
    else {
      await C.goto(page, `/sessions/${encodeURIComponent(sid)}`);
      await C.sleep(1200);
      C.log(`${kind}: SESSION PAGE: ${await C.mainText(page, 1200)}`);
    }
    await C.both(page, `${tag}b-ended`);
    const evs = await events(sid);
    const types = {};
    for (const e of evs) types[e.type] = (types[e.type] ?? 0) + 1;
    C.log(`${kind}: EVENTS (${evs.length}) by type: ${JSON.stringify(types)}`);
    C.log(`${kind}: SESSION/STOP EVENTS: ${JSON.stringify(evs.filter((e) => /^session\.|stop|paus|kill/i.test(String(e.type)) || /stop|paus/i.test(String(e.text ?? ""))).map((e) => `${e.ts ?? e.at ?? ""} ${e.type}: ${C.clean(e.text ?? "").slice(0, 200)}`))}`);
    const ts = await C.tasks(id);
    const by = {};
    for (const t of ts) by[t.status] = (by[t.status] ?? 0) + 1;
    C.log(`${kind}: TASK STATUSES: ${JSON.stringify(by)}`);
    if (kind === "bar_all") {
      const h = await health();
      C.log(`${kind}: GET /health killActive ${h.killActive}`);
      const banner = page.locator('[data-testid="kill-banner"]:visible');
      if (await banner.count()) {
        C.log(`${kind}: BANNER: ${C.clean(await banner.innerText())}`);
        await C.both(page, `${tag}c-banner`);
        await banner.locator('[data-testid="kill-resume"]').click();
        const r0 = Date.now();
        C.log(`${kind}: pressed "Allow sessions again" at ${C.utc()}`);
        // Fifth walk (11:09:39Z): 1.5 s after the press the kill was still on (it was off by
        // 11:10:08Z), so this waits up to 60 s and says when it went off.
        let off = false;
        while (Date.now() - r0 < 60000) {
          if (!(await health()).killActive) { off = true; break; }
          await C.sleep(250);
        }
        await C.sleep(1500);
        C.log(`${kind}: kill switch ${off ? `off ${Date.now() - r0 - 1500} ms after the press` : "still on 60 s after the press"}; banner shown ${await page.locator('[data-testid="kill-banner"]:visible').count()}`);
        await C.both(page, `${tag}d-allowed`);
      } else C.log(`${kind}: no kill banner shown`);
      if ((await health()).killActive) throw new Error("kill switch still on after Allow sessions again");
    }
    C.sdkLeftovers();
    if (C.realProviderLines().length) throw new Error("STOP: a billing source other than the stand-in, or a real provider, is named in daemon-shell.log");
    outcome[kind] = pressedAt ? `pressed ${pressedAt - t0} ms after Start; session ${end?.status ?? "not ended"} (${end?.stopReason ?? end?.stop_reason ?? "-"})` : `not pressed: session ${st} before the control showed`;
  }
  const l1 = C.ledger();
  C.log(`ledger rows ${l0.rows} -> ${l1.rows}, USD ${l1.usd}`);
  C.log(`OUTCOME ${JSON.stringify(outcome)}`);
  await C.stepApi("g13-stops");
  await close();
  const notPressed = KINDS.filter((k) => !String(outcome[k] ?? "").startsWith("pressed"));
  if (notPressed.length) throw new C.NotReachable(`not pressed: ${notPressed.map((k) => `${k} (${outcome[k]})`).join("; ")}`);
});
