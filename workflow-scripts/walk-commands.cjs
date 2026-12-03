// node walk-commands.cjs <bench>: the refusals' words through POST /commands/execute (W8h-wr7-lowercase)
const R = require(`${process.env.REPO}/scripts/bench/recorder.cjs`);
const fs = require("node:fs");
(async () => {
  const [NAME] = process.argv.slice(2);
  const run = (name, params) =>
    R.apiRaw(NAME, "POST", "/commands/execute", {
      commands: [{ name, params }],
      wordsUsed: name,
      source: "ui",
    });
  const out = {
    back: await run("project.switch", { back: true }),
    request: await run("request.answer", { request: "0193aaaa", answer: "Yes" }),
    device: await run("device.revoke", { device: "Tablet" }),
  };
  fs.writeFileSync(
    "/tmp/frbench/fix-w8i-redo-minor-a/walk-commands.json",
    JSON.stringify(out, null, 2),
  );
  console.log(JSON.stringify(out, null, 2).slice(0, 4000));
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
