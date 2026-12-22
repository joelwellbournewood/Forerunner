// Drives a project's Chat tab as a person does: types each line, presses Send, times the first
// reply text (the waiting line "Thinking…"/"Looking through…" not counted) and the end, and
// records the reply, the From line, the offer/ask line, the read-back, the footer and the
// waiting lines seen. Also presses a button when a line says so ({ press: "go-ahead" | "yes" | "no" | "think" }).
// Usage: FRBENCH_ROOT=... node r5-chat.cjs <bench> <projectId> <lines.json> <out.json> [--shots] [--shotdir <dir>]
// step 4 R5 copy of /tmp/frbench/live-early/scripts/chat.cjs: recorder from /tmp/frbench/audit-fix; a line
// { id, tasks: true } reads the Tasks tab (rows per status filter) through the UI and comes back to Chat.
// lines.json: [{ "id": "q1", "say": "what is left?" } | { "id": "g1", "press": "go-ahead" }, ...]
const fs = require("node:fs");
const path = require("node:path");
const R = require("/tmp/frbench/audit-fix/scripts/bench/recorder.cjs");

const [benchName, projectId, linesFile, outFile] = process.argv.slice(2);
const shots = process.argv.includes("--shots");
const lines = JSON.parse(fs.readFileSync(linesFile, "utf8"));
const sdi = process.argv.indexOf("--shotdir");
const shotDir = sdi > 0 ? process.argv[sdi + 1] : path.join(path.dirname(outFile), "shots");
fs.mkdirSync(shotDir, { recursive: true });

const PRESS = {
  "go-ahead": '[data-testid="chat-go-ahead"]',
  yes: '[data-testid="confirm-yes"]',
  no: '[data-testid="confirm-no"]',
  think: '[data-testid="chat-think"]',
};

async function arm(page) {
  await page.evaluate(() => {
    const w = window;
    w.__le = { t0: performance.now(), first: null, waits: [], firstText: null };
    const humans = [...document.querySelectorAll('[data-testid="chat-human"]')];
    w.__le.humansBefore = humans.length;
    const check = () => {
      const st = w.__le;
      const hs = [...document.querySelectorAll('[data-testid="chat-human"]')];
      const anchor = hs[st.humansBefore] ?? (st.press ? hs[hs.length - 1] : null);
      for (const wt of document.querySelectorAll('[data-testid="chat-waiting"]')) {
        const t = wt.textContent.trim();
        if (t && !st.waits.includes(t)) st.waits.push(t);
      }
      if (st.first !== null || !anchor) return;
      const agents = [...document.querySelectorAll('[data-testid="chat-agent"]')].filter(
        (b) => anchor.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING,
      );
      for (const b of agents) {
        const clone = b.cloneNode(true);
        for (const x of clone.querySelectorAll('[data-testid="chat-waiting"]')) x.remove();
        const t = clone.textContent.trim();
        if (t && (!st.press || !st.seenBefore?.includes(t))) {
          st.first = performance.now() - st.t0;
          st.firstText = t.slice(0, 200);
          return;
        }
      }
    };
    w.__le.check = check;
    w.__le.obs = new MutationObserver(check);
    w.__le.obs.observe(document.body, { subtree: true, childList: true, characterData: true });
  });
}

async function settled(page, maxMs) {
  const start = Date.now();
  let quietSince = null;
  while (Date.now() - start < maxMs) {
    const busy = await page.evaluate(() => {
      const stop = document.querySelector('[data-testid="chat-stop"]');
      const streaming = document.querySelector('[data-testid="chat-agent"][data-streaming="true"]');
      const waiting = document.querySelector('[data-testid="chat-waiting"]');
      return Boolean(stop || streaming || waiting);
    });
    if (!busy) {
      quietSince ??= Date.now();
      if (Date.now() - quietSince > 1500) return true;
    } else quietSince = null;
    await page.waitForTimeout(100);
  }
  return false;
}

async function lastTurn(page) {
  return page.evaluate(() => {
    const hs = [...document.querySelectorAll('[data-testid="chat-human"]')];
    const anchor = hs[hs.length - 1];
    const after = (el) => anchor && anchor.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING;
    const all = (sel) => [...document.querySelectorAll(sel)].filter(after).map((e) => e.innerText.trim());
    return {
      human: anchor ? anchor.innerText.trim() : null,
      agent: all('[data-testid="chat-agent"]'),
      from: all('[data-testid="chat-from"]'),
      footer: all('[data-testid="chat-footer"]'),
      offer: all('[data-testid="chat-offer"]'),
      goAhead: all('[data-testid="chat-go-ahead"]'),
      think: all('[data-testid="chat-think"]'),
      actions: all('[data-testid="chat-action"]'),
      readback: [...document.querySelectorAll('[data-testid="pending-confirmation"]')].map((e) =>
        e.innerText.trim(),
      ),
      confirmYes: document.querySelectorAll('[data-testid="confirm-yes"]').length,
      replyLink: all('[data-testid="chat-reply-link"]'),
      noAnswer: all('[data-testid="chat-no-answer"]'),
    };
  });
}


async function readTasks(page, benchName, projectId, id) {
  const base = R.bench(benchName).uiUrl;
  await page.goto(`${base}/projects/${encodeURIComponent(projectId)}/tasks`);
  await page.waitForSelector('[data-testid="filter-status"]', { timeout: 30_000 });
  await page.waitForTimeout(1500);
  const options = await page.$$eval('[data-testid="filter-status"] option', (os) =>
    os.map((o) => ({ value: o.value, label: o.textContent.trim() })),
  );
  const counts = {};
  for (const o of options) {
    await page.selectOption('[data-testid="filter-status"]', o.value);
    await page.waitForTimeout(600);
    counts[o.label] = await page.locator('[data-testid="task-row"]').count();
  }
  await page.selectOption('[data-testid="filter-status"]', "");
  await page.waitForTimeout(600);
  const rows = await page.$$eval('[data-testid="task-row"]', (rs) => rs.map((r) => r.innerText.replace(/\s+/g, " ").trim()));
  const headerText = await page.evaluate(() => document.querySelector("main")?.innerText.slice(0, 1500) ?? "");
  const shot = path.join(shotDir, `${id}-tasks.png`);
  await page.screenshot({ path: shot, fullPage: true });
  await page.goto(`${base}/projects/${encodeURIComponent(projectId)}/chat`);
  await page.waitForSelector('[data-testid="chat-input"]', { timeout: 30_000 });
  await page.waitForTimeout(1500);
  return { counts, rows, headerText, shot };
}

(async () => {
  const { browser, page } = await R.openApp(benchName, {
    path: `/projects/${encodeURIComponent(projectId)}/chat`,
  });
  if (await page.getByText("Set up later").count()) {
    await R.skipSetup(page);
    await page.goto(`${R.bench(benchName).uiUrl}/projects/${encodeURIComponent(projectId)}/chat`);
  }
  await page.waitForSelector('[data-testid="chat-input"]', { timeout: 30_000 });
  await page.waitForTimeout(1500);
  const out = fs.existsSync(outFile) ? JSON.parse(fs.readFileSync(outFile, "utf8")) : [];
  for (const l of lines) {
    if (out.some((o) => o.id === l.id)) continue;
    const startedAt = new Date().toISOString();
    if (l.tasks) {
      const t = await readTasks(page, benchName, projectId, l.id);
      out.push({ id: l.id, tasks: t, startedAt, endedAt: new Date().toISOString() });
      fs.writeFileSync(outFile, JSON.stringify(out, null, 1));
      console.log(`${l.id}: tasks ${JSON.stringify(t.counts)}`);
      continue;
    }
    await arm(page);
    if (l.say) {
      await page.fill('[data-testid="chat-input"]', l.say);
      await page.evaluate(() => {
        window.__le.t0 = performance.now();
      });
      await page.click('[data-testid="chat-send"]');
    } else if (l.press) {
      const sel = PRESS[l.press] ?? l.press;
      await page.evaluate(() => {
        const st = window.__le;
        st.press = true;
        st.seenBefore = [...document.querySelectorAll('[data-testid="chat-agent"]')].map((b) =>
          b.textContent.trim(),
        );
      });
      // step 4 R5: a go-ahead/think press only takes the button of the newest turn (after the
      // last line the person typed); an older turn's button is never pressed.
      if (l.press === "go-ahead" || l.press === "think") {
        const n = await page.evaluate((sel) => {
          for (const e of document.querySelectorAll("[data-r5-target]")) e.removeAttribute("data-r5-target");
          const hs = [...document.querySelectorAll('[data-testid="chat-human"]')];
          const anchor = hs[hs.length - 1];
          const after = [...document.querySelectorAll(sel)].filter(
            (b) => anchor && anchor.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING,
          );
          if (after.length) after[after.length - 1].setAttribute("data-r5-target", "1");
          return after.length;
        }, sel);
        if (!n) {
          out.push({ id: l.id, press: l.press, error: `no ${sel} in the newest turn to press`, startedAt });
          fs.writeFileSync(outFile, JSON.stringify(out, null, 1));
          console.log(`${l.id}: no ${l.press} button in the newest turn`);
          continue;
        }
      }
      const btn = l.press === "go-ahead" || l.press === "think"
        ? page.locator('[data-r5-target="1"]')
        : l.press.startsWith("option:")
        ? page
            .locator('[data-testid="chat-agent"]')
            .last()
            .getByRole("button", { name: l.press.slice(7), exact: true })
        : page.locator(sel).last();
      if (!(await btn.count())) {
        out.push({ id: l.id, press: l.press, error: `no ${sel} to press`, startedAt });
        fs.writeFileSync(outFile, JSON.stringify(out, null, 1));
        continue;
      }
      await page.evaluate(() => {
        window.__le.t0 = performance.now();
      });
      await btn.click();
    }
    const ok = await settled(page, l.maxMs ?? 200_000);
    const timing = await page.evaluate(() => {
      const st = window.__le;
      st.check();
      st.obs.disconnect();
      return {
        firstMs: st.first === null ? null : Math.round(st.first),
        endMs: Math.round(performance.now() - st.t0),
        waits: st.waits,
        firstText: st.firstText,
      };
    });
    const turn = await lastTurn(page);
    let shot = null;
    if (shots || l.shot) {
      shot = path.join(shotDir, `${l.id}.png`);
      await page.screenshot({ path: shot, fullPage: false });
    }
    const rec = {
      id: l.id,
      say: l.say ?? null,
      press: l.press ?? null,
      startedAt,
      endedAt: new Date().toISOString(),
      settled: ok,
      ...timing,
      ...turn,
      shot,
    };
    out.push(rec);
    fs.writeFileSync(outFile, JSON.stringify(out, null, 1));
    console.log(
      `${l.id}: first ${timing.firstMs} ms, end ${timing.endMs} ms | ${(turn.agent.at(-1) ?? "").replace(/\s+/g, " ").slice(0, 300)}`,
    );
    await page.waitForTimeout(l.pauseMs ?? 800);
  }
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
