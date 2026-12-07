import {
  lastResultBesideNext,
  limitResultNow,
  prLimitLine,
  prLimitNext,
  prLimitResultLines,
} from "/tmp/frbench/rv4le-head/packages/runtime/src/session/github-wait.ts";
import { shortTitle } from "/tmp/frbench/rv4le-head/packages/runtime/src/daemon/task-words.ts";

const clause = "GitHub's limit on changes is reached until 7 December 11:24";
const lifts = "GitHub's limit on changes lifts at 7 December 11:24";
const show = (k: string, v: unknown) => console.log(k, JSON.stringify(v));

// 1. Long title: Next uses shortTitle(60), the result the full title.
const long = "Write kite/offline.txt for the days offline and the rainy days of the season too";
const nextLong = prLimitNext(shortTitle(long, 60), lifts);
show("LONG next", nextLong);
const resLong = `Did 1 task: "${long}". ${prLimitLine(long, clause)}`;
show("LONG beside", lastResultBesideNext(resLong, [nextLong]));

// 2. Four tasks under one limit: grouped "and 1 more".
const four = ["Write a.md", "Write b.md", "Write c.md", "Write d.md"];
const [g4] = prLimitResultLines(four.map((title) => ({ title, limit: clause })));
show("FOUR line", g4);
show("FOUR beside(Next 3)", lastResultBesideNext(g4 ?? "", four.slice(0, 3).map((t) => prLimitNext(t, lifts))));
show("FOUR beside(Next 4)", lastResultBesideNext(g4 ?? "", four.map((t) => prLimitNext(t, lifts))));
const whereGone = (name: string) => {
  const title = name.replace(/^"|"$/g, "");
  return four.includes(title) ? { title, at: "gone" as const } : null;
};
show("FOUR gone", limitResultNow(g4 ?? "", whereGone));

// 3. A title with a double quote of its own.
const q = 'Write the "about" page';
const lineQ = prLimitLine(q, clause);
show("QUOTE beside", lastResultBesideNext(`Did 1 task: "${q}". ${lineQ}`, [prLimitNext(q, lifts)]));
show("QUOTE gone", limitResultNow(`Did 1 task: "${q}". ${lineQ}`, (n) => (n === `"${q}"` ? { title: q, at: "gone" } : null)));

// 4. Two different limits (changes and reads): two sentences.
const two = prLimitResultLines([
  { title: "Write a.md", limit: clause },
  { title: "Write b.md", limit: "GitHub's limit on reads is reached for a few minutes" },
]);
show("TWOLIMITS", two);
show("TWOLIMITS beside", lastResultBesideNext(`Did 2 tasks: "Write a.md" and "Write b.md". ${two.join(" ")}`, [prLimitNext("Write a.md", lifts), prLimitNext("Write b.md", "GitHub's limit on reads lifts")]));
