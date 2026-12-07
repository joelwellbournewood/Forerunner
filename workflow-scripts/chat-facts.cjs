// fixup-live-early walk, B3: ask the chat about the failed and cancelled tasks, then print the
// task lines of the facts the chat model was given (the model-call log's request).
// Usage: node chat-facts.cjs <label> <text>
const path = require("node:path");
const fs = require("node:fs");
const R = require(path.resolve("scripts/bench/recorder.cjs"));
const NAME = "fixup-live-early";
const P = "01a24e90-be07-72ed-80e5-bd0ca4f02ced";
const [label, text] = process.argv.slice(2);
(async () => {
  const me = await R.api(NAME, "GET", "/me");
  const before = R.modelCalls(NAME).length;
  const reply = await R.api(NAME, "POST", "/chat", {
    humanId: me.id,
    agentId: me.agent.id,
    projectId: P,
    text,
  });
  const calls = R.modelCalls(NAME).slice(before);
  const chat = calls.filter((c) => c.role === "chat");
  const blob = JSON.stringify(chat[0] ?? calls[0] ?? {});
  const facts = blob
    .replace(/\\n/g, "\n")
    .split("\n")
    .filter((l) => /^- "/.test(l) && /Style the page|Build the page|Check that/.test(l));
  const out = {
    label,
    at: new Date().toISOString(),
    reply: String(reply.reply?.text ?? reply.text ?? JSON.stringify(reply)).slice(0, 300),
    calls: calls.map((c) => c.role),
    facts,
  };
  fs.appendFileSync("/tmp/frbench/fixup-live-early/steps/b3-chat-facts.jsonl", `${JSON.stringify(out)}\n`);
  console.log(JSON.stringify(out, null, 2));
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
