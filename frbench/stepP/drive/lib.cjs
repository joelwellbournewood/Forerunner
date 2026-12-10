// Drive helpers: connect to the long-lived Chromium over CDP, inject the installed daemon's
// config the way inject.rs does for the real window, and act by data-testid. Never prints the token.
const fs = require("node:fs");
const { chromium } = require("/home/user/Forerunner/apps/ui/node_modules/@playwright/test");
const SHOTS = "/tmp/frbench/stepP/shots";
const UI = "http://127.0.0.1:2870/";
function shellConfig() {
  const d = JSON.parse(fs.readFileSync("/home/frp/fr-p/runtime/daemon.json", "utf8"));
  const installId = fs.readFileSync("/home/frp/fr-p/config/install-id", "utf8").trim();
  return { daemonUrl: d.url, daemonToken: d.token, installId, platform: "linux", shellVersion: "1.0.4" };
}
// configurable:true here (not in inject.rs) so the newest init script, added after a daemon restart, replaces the stale address and token.
function injection(c) {
  return `try{Object.defineProperty(window,"__FORERUNNER__",{value:Object.freeze(${JSON.stringify(c)}),writable:false,configurable:true,enumerable:false})}catch(e){}`;
}
async function open({ reload = false } = {}) {
  const browser = await chromium.connectOverCDP("http://127.0.0.1:9333");
  const context = browser.contexts()[0];
  // A fresh init script carries the current daemon address and token (they change on every restart).
  await context.addInitScript(injection(shellConfig()));
  let page = context.pages().find((p) => p.url().startsWith(UI));
  if (!page) {
    page = context.pages()[0] ?? (await context.newPage());
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(UI);
  } else if (reload) {
    await page.reload();
  }
  await page.waitForLoadState("domcontentloaded");
  return { browser, context, page };
}
async function shot(page, label) {
  const p = `${SHOTS}/${label}.png`;
  await page.screenshot({ path: p, fullPage: false });
  return p;
}
const tid = (page, id) => page.locator(`[data-testid="${id}"]`);
async function text(page, id) {
  return (await tid(page, id).allInnerTexts()).join(" | ");
}
module.exports = { open, shot, tid, text, shellConfig, UI };
