// R0-04 step 5 (R0-07's no-engine part): Settings -> "Sandbox (Docker)" with no Docker engine
// running (this task starts no dockerd). Reads the card, presses Check again, reads it again.
// The stopped / running / Download the sandbox / ready parts are left for the paid run's R0-07.
const C = require("./r-common.cjs");
C.run("r-05-sandbox", async () => {
  const { page, close } = await C.open();
  await C.goto(page, "/settings#sandbox");
  await C.waitVisible(page, "sandbox-settings", { timeout: 20000 });
  await C.tid(page, "sandbox-settings").scrollIntoViewIfNeeded();
  await C.sleep(1500);
  const read = async (what) => {
    C.log(`${what} headline: "${await C.text(page, "sandbox-headline")}"`);
    C.log(`${what} engine: "${await C.text(page, "sandbox-engine")}"`);
    C.log(`${what} image: "${await C.text(page, "sandbox-image")}"`);
    C.log(`${what} steps: "${await C.text(page, "sandbox-steps")}"`);
    C.log(`${what} download button present: ${(await C.vis(page, "sandbox-download").count()) > 0}`);
    C.log(`${what} card: ${C.clean(await C.text(page, "sandbox-settings")).slice(0, 1200)}`);
  };
  await read("CARD");
  await C.both(page, "r05a-sandbox-card-no-engine");
  const before = await C.text(page, "sandbox-headline");
  await C.tid(page, "sandbox-check").click();
  C.log("pressed Check again");
  await C.sleep(3000);
  await read("AFTER CHECK AGAIN");
  C.log(`headline unchanged after Check again: ${before === (await C.text(page, "sandbox-headline"))}`);
  const g = await C.get("/sandbox");
  C.log(`GET /sandbox: state ${g.json?.state}, ready ${g.json?.ready}, engine ${g.json?.engine}, pullable ${g.json?.pullable}`);
  await C.both(page, "r05b-sandbox-after-check");
  C.log("LEFT FOR THE PAID RUN (R0-07): stopped, running, Download the sandbox (progress, ready), Check again after ready; this task starts no Docker daemon.");
  await C.stepApi("05-sandbox");
  C.ledger();
  await close();
});
