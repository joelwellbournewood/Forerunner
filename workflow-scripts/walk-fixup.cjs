// Fixup walk for w8j-plain-words review B1/B2: desktop on the real daemon (bench), phone at
// 375 px on the fake state service with the same cap row, both from the bench's UI bundle.
"use strict";
const path = require("node:path");
const fs = require("node:fs");
const REPO = "/home/user/Forerunner/.claude/worktrees/wf_203c4758-f16-13";
const rec = require(path.join(REPO, "scripts/bench/recorder.cjs"));
const NAME = "fixup-w8j-plain-words";
const STATE = "http://127.0.0.1:49645";
const ADMIN = { Authorization: "Bearer fixup-phone-walk-admin", "Content-Type": "application/json" };
const out = { desktop: {}, phone: {} };
const label = process.argv[2] || "after";

async function cardText(card) {
  // What a person reads on the card, without its time (each screen reads its own clock).
  return card.evaluate((el, leave) => {
    const copy = el.cloneNode(true);
    for (const n of copy.querySelectorAll("span.ml-auto")) n.remove();
    for (const id of leave) for (const n of copy.querySelectorAll(`[data-testid="${id}"]`)) n.remove();
    return copy.textContent;
  }, ["m-request-high"]);
}

(async () => {
  // Desktop: a planned project's plan card and a raised monthly cap.
  const inbox0 = await rec.api(NAME, "GET", "/inbox");
  if (!inbox0.requests.some((r) => r.status === "open" && /monthly cap/.test(r.title ?? ""))) {
    const projects = await rec.api(NAME, "GET", "/projects");
    if (!projects.some((p) => p.name === "Phone check"))
      await rec.createPlannedProject(NAME, {
        project: "Phone check",
        goal: "A small page",
        brief: "A web page that greets the visitor.\nPlan size: small",
        approve: false,
      });
    const parsed = await rec.api(NAME, "POST", "/commands/parse", {
      text: "raise the monthly cap to 250 CHF",
    });
    out.desktop.parsed = parsed;
    const r = await rec.api(NAME, "POST", "/commands/execute", {
      commands: parsed.commands,
      wordsUsed: "raise the monthly cap to 250 CHF",
      source: "ui",
    });
    out.desktop.capResult = r;
  }
  const inbox = await rec.api(NAME, "GET", "/inbox");
  out.desktop.counts = { blockingCount: inbox.blockingCount, needsYouCount: inbox.needsYouCount };
  out.desktop.cards = inbox.requests
    .filter((r) => r.status === "open")
    .map((r) => ({ id: r.id, title: r.title, blocking: r.blocking, risk: r.risk }));
  const cap = inbox.requests.find((r) => r.status === "open" && /monthly cap/.test(r.title ?? ""));
  if (!cap) throw new Error("no monthly cap card on the desktop");

  const { browser, page } = await rec.openApp(NAME, { path: "/inbox", freshProfile: true });
  if (await rec.skipSetup(page)) {
    const b0 = JSON.parse(fs.readFileSync(`/tmp/frbench/${NAME}/bench.json`, "utf8"));
    await page.goto(`${b0.uiUrl}/inbox`);
  }
  await page.getByTestId("request").first().waitFor();
  const deskCard = page.locator(`[data-request-id="${cap.id}"]`);
  await deskCard.waitFor();
  out.desktop.capCardText = await cardText(deskCard);
  out.desktop.capDetailsOpen = await deskCard.locator("details").evaluate((d) => d.open);
  const badge = page.locator('nav a[href="/inbox"] [role="status"]');
  out.desktop.badge = {
    text: await badge.textContent().catch(() => null),
    aria: await badge.getAttribute("aria-label").catch(() => null),
  };
  out.desktop.heading = await page.getByTestId("needs-you-heading").textContent();
  await rec.step(page, `${label}-d1-desktop-inbox-badge-and-cap-card`);
  await page.keyboard.press("Control+k");
  await page.keyboard.type("inbox");
  await page.waitForTimeout(500);
  out.desktop.paletteText = await page.getByRole("dialog").textContent().catch(() => null);
  await rec.step(page, `${label}-d2-desktop-palette-go-to-inbox`);
  await page.keyboard.press("Escape");
  await browser.close();

  // Phone: the same cap row on the fake state service, at 375 px.
  const reset = await fetch(`${STATE}/__test/reset`, { method: "POST", headers: ADMIN });
  if (!reset.ok) throw new Error(`reset ${reset.status}`);
  const added = await fetch(`${STATE}/__test/request`, {
    method: "POST",
    headers: ADMIN,
    body: JSON.stringify({
      id: "req_cap_from_daemon",
      projectId: cap.projectId,
      projectName: cap.projectName,
      kind: cap.kind,
      why: cap.why,
      steps: cap.steps,
      options: cap.options,
      blocking: cap.blocking,
      risk: cap.risk,
      changeCard: cap.changeCard,
    }),
  });
  if (!added.ok) throw new Error(`add ${added.status}`);
  const pair = await fetch(`${STATE}/__test/pair`, {
    method: "POST",
    headers: ADMIN,
    body: JSON.stringify({ humanId: "human_j", kind: "phone" }),
  });
  const { code } = await pair.json();
  const { chromium } = require(path.join(require("node:child_process").execSync("npm root -g", { encoding: "utf8" }).trim(), "playwright"));
  const phoneBrowser = await chromium.launch({ headless: true });
  const ctx = await phoneBrowser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
  await ctx.addInitScript(({ url }) => {
    window.__FORERUNNER__ = {
      platform: "android",
      stateUrl: url,
      installId: "fixup-phone",
      shellVersion: "bench",
      deviceName: "Bench phone",
    };
  }, { url: STATE });
  const phone = await ctx.newPage();
  const b = JSON.parse(fs.readFileSync(`/tmp/frbench/${NAME}/bench.json`, "utf8"));
  await phone.goto(`${b.uiUrl}/m`);
  await phone.getByTestId("m-pair-code").fill(code);
  await phone.getByTestId("m-pair-submit").click();
  await phone.getByRole("heading", { name: "Projects" }).waitFor();
  await phone.getByTestId("m-nav").getByText("Inbox").click();
  await phone.getByTestId("m-request").first().waitFor();
  const pcard = phone.locator('[data-request-id="req_cap_from_daemon"]');
  await pcard.waitFor();
  out.phone.heading = await phone.getByTestId("m-needs-you-heading").textContent();
  const pbadge = phone.getByTestId("m-inbox-badge");
  out.phone.badge = { text: await pbadge.textContent(), aria: await pbadge.getAttribute("aria-label") };
  out.phone.blocking = await phone
    .getByTestId("m-request")
    .evaluateAll((els) => els.map((e) => [e.getAttribute("data-request-id"), e.getAttribute("data-blocking")]));
  out.phone.capCardText = await cardText(pcard);
  out.phone.capHasPre = (await pcard.locator("pre").count()) > 0;
  out.phone.capDetailsOpen = await pcard.locator("details").evaluate((d) => d.open);
  out.phone.highLine = await pcard.getByTestId("m-request-high").textContent().catch(() => null);
  out.phone.sameAsDesktop = out.phone.capCardText === out.desktop.capCardText;
  const steps = `/tmp/frbench/${NAME}/steps`;
  await pcard.scrollIntoViewIfNeeded();
  await phone.screenshot({ path: `${steps}/${label}-p1-phone-inbox-375-cap-card.png`, fullPage: true });
  fs.writeFileSync(`${steps}/${label}-p1-phone-inbox-375-cap-card.txt`, await phone.locator("body").innerText());
  await pcard.getByText("Details").click();
  await phone.screenshot({ path: `${steps}/${label}-p2-phone-cap-card-details-open.png`, fullPage: true });
  fs.writeFileSync(`${steps}/${label}-p2-phone-cap-card-details-open.txt`, await phone.locator("body").innerText());
  // Answer the card that does not block (the name question): heading and badge move together.
  const name = phone.locator('[data-request-id="req_name"]');
  await name.getByTestId("m-free-text").fill("Harbour");
  await name.getByTestId("m-send-free-text").click();
  await phone.getByTestId("m-needs-you-heading").filter({ hasText: "(3)" }).waitFor();
  out.phone.afterAnswer = {
    heading: await phone.getByTestId("m-needs-you-heading").textContent(),
    badge: await pbadge.textContent(),
    aria: await pbadge.getAttribute("aria-label"),
  };
  await phone.screenshot({ path: `${steps}/${label}-p3-phone-after-one-answer.png`, fullPage: true });
  fs.writeFileSync(`${steps}/${label}-p3-phone-after-one-answer.txt`, await phone.locator("body").innerText());
  await phoneBrowser.close();
  fs.writeFileSync(`${steps}/${label}-walk.json`, JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
})().catch((e) => {
  console.error(e);
  console.log(JSON.stringify(out, null, 2));
  process.exit(1);
});
