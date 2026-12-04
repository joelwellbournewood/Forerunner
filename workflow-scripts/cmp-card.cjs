const R = require("/home/user/Forerunner/.claude/worktrees/wf_203c4758-f16-6/scripts/bench/recorder.cjs");
(async () => {
  const list = await R.api("fix-w8j-start-truth", "GET", "/projects");
  const cards = list.projects ?? list;
  const card = cards.find((p) => p.name === "Start truth");
  const one = await R.api("fix-w8j-start-truth", "GET", `/projects/${card.id}`);
  const y = one.project ?? one;
  const a = JSON.stringify(card);
  const b = JSON.stringify(y);
  console.log("same:", a === b, a.length, b.length);
  for (const k of new Set([...Object.keys(card), ...Object.keys(y)]))
    if (JSON.stringify(card[k]) !== JSON.stringify(y[k]))
      console.log(k, JSON.stringify(card[k])?.slice(0, 200), "|", JSON.stringify(y[k])?.slice(0, 200));
})();
