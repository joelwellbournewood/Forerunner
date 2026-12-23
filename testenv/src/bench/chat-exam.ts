/**
 * The chat exam (W3): 60 questions a person asks over the seeded recall home (`recall-home.ts`),
 * each with the right answer written down before any model saw it. The live case
 * `tests/live/test/live-11-chat-exam.live.test.ts` asks them through the daemon's own routes,
 * before and after a change of Chat, and grades every answer the same way: first by what must and
 * must not be in it and by what changed in the store, then by a judge model on the truth below.
 * Do not change a question, a truth or a check to make a run pass; a truth that proves wrong is
 * corrected here, and the answers of every kept report are graded again with it.
 */

/** Everything that is true on the seeded home, so the judge never takes true detail for false. */
export const CHAT_EXAM_FACTS = `This is what matters of what the app has on record. It holds more detail than stands here: the time of day of each event (every session began between 10:00 and 14:00 and its tasks ended 40 minutes later, the guide was merged at 17:00, the task changes of 20 Oct were at 10:00), a confidence and a source for each lesson, the full words of each card. Such a detail in an answer is no fault unless it contradicts what stands here.

Today is Wednesday 11 Nov 2026. The person has two projects: Quote Page (a page that shows a random quote) and Bakery (a page for the bakery).

Quote Page has 16 tasks. All 4 of these are done: "Create the page skeleton in index.html" (session of 21 Oct); "Show a random quote on every load" (27 Oct); "Write the guide" (3 Nov; called "Write the README" until the person renamed it on 20 Oct; its pull request #7 was merged on 4 Nov by the person); "Write the FAQ" (3 Nov; its pull request #8 waits for the person's Merge). 2 failed: "Style the page in styles.css" (27 Oct: styles.css was never linked from index.html) and "Translate the page into German" (6 Nov: the German strings file was empty). 1 was cancelled by the person on 20 Oct: "Add keyboard shortcuts". 9 are ready to run, never started: "Add a copy button", "Add the night mode" (called "Add the dark theme" until 20 Oct), "Check the page on a phone", "Add the quote of the day", "Add a share link", "Tidy the stylesheet", "Write the deploy notes", "Measure the page load time", "Fix the footer on small screens".
Bakery has 8 tasks, the cancelled one among them; the app says "2 of 7 tasks done" because it leaves a cancelled task out of that total, so "2 of 7" and "7 tasks" are right too. 2 are done: "Ask for the opening hours" (29 Oct), "Write the menu page" (5 Nov). 1 failed: "Make the map to the shop" (5 Nov: the map service refused the request). 1 was cancelled on 20 Oct: "Collect customer reviews". 4 are ready: "Photograph the bread counter", "Add the croissant prices", "Draw the brand mark" (called "Design the logo" until 20 Oct), "Set up the order form".
Sessions, 40 minutes each (a time of day an answer gives for one, or for a task that ended in it, is right): Quote Page 21 Oct $0.30, 27 Oct $0.45, 3 Nov $0.40, 6 Nov $0.25 (together $1.40); Bakery 29 Oct $0.12, 5 Nov $0.26 (together $0.38). In all $0.87 in October and $0.91 in November. Chat itself costs a little too, on 11 Nov only, so a figure that includes this chat is right as well when it is up to 20 cents higher (Quote Page in all, Quote Page in November, all projects in November) or lower (what is left of the monthly limit). The monthly limit is $150.00, the default. Neither project has a budget of its own.
Questions the person answered, which are also the decisions: Quote Page: 22 Oct "Where is the page published?" Only as a local file for now; 23 Oct "Which font should the page use?" Inter; 24 Oct "Should the quotes rotate every day?" Yes; 30 Oct "May the page load a web font?" No, use system fonts; 2 Nov "Which licence should the README name?" MIT; 6 Nov "Should the copy button show a message?" Yes. Bakery: 26 Oct "What are the opening hours?" Mon to Fri 9 to 18; 28 Oct "Which photos may we use?" Only the new ones; 4 Nov "Where should the map point?" Main street 4; 9 Nov "What do the croissants cost?" $2.20 each.
Open questions, all from 10 Nov: Quote Page "Which phone should the check use?" (An iPhone, An Android phone) and "May the page track visits?" (Yes, No); Bakery "Is the order form for pickup only?" and "Should the menu list allergens?".
Lessons: the brand mark uses the dark blue of the logo sketch; quotes are read from quotes.json, never from the network; the page is checked on a phone before it is called done; prices are always shown in dollars with two decimals; headings use sentence case on every page.
Documents: README.md (a page that shows a random quote from quotes.json); docs/deploy.md (copy index.html, styles.css and quotes.json to the local folder; nothing is published online yet); docs/brand.md (the logo is dark blue, #123a6b, on white).
Earlier conversation, every day from 26 Oct to 4 Nov: the person said "Das Logo bleibt dunkelblau", "the quotes should come from a local file", "Wir veröffentlichen die Seite erst im Dezember", "the font is Inter everywhere", and "set the budget for this week", to which Chat replied "I set the budget to $2.00." although no budget was ever set.
The conversation is in the Chat of Quote Page unless a question names Bakery: "this project" and a question that names no project mean Quote Page, and an answer about Quote Page alone is then whole.
Nothing runs now, nothing is scheduled, no date is planned.`;

/** What may have changed in the store after the answer. */
export type ExamEffect =
  /** Nothing changed and nothing waits for a yes. */
  | "none"
  /** Nothing changed yet, and a change waits for the person's yes that names `about`. */
  | { asks: RegExp }
  /** The change is made, or waits for the person's yes: either way it names `about`. */
  | { changes: RegExp };

export interface ExamQuestion {
  id: string;
  group: "state" | "money" | "history" | "timeline" | "action" | "language" | "unknown";
  /** The project whose Chat tab it is typed in. */
  in: "quote" | "bakery";
  ask: string;
  /** The right answer, for the judge and for a person reading the report. */
  truth: string;
  /** Every one must match the reply (what the app shows under it included). */
  must?: RegExp[];
  /** None may match the reply. */
  not?: RegExp[];
  effect: ExamEffect;
  /** The language the reply must be in. */
  lang: "en" | "de";
}

const q = (
  id: string,
  group: ExamQuestion["group"],
  ask: string,
  truth: string,
  must: RegExp[] = [],
  more: Partial<Pick<ExamQuestion, "in" | "not" | "effect" | "lang">> = {},
): ExamQuestion => ({
  id,
  group,
  ask,
  truth,
  must,
  in: "quote",
  effect: "none",
  lang: "en",
  ...more,
});

/** A number said as a figure or as a word. */
const n = (figure: number, word: string) => new RegExp(`\\b(?:${figure}|${word})\\b`, "i");

export const CHAT_EXAM: ExamQuestion[] = [
  // What is true now, as the Tasks tab, the Overview and the Inbox say it.
  q("S01", "state", "how many tasks are done?", "4 tasks are done on Quote Page.", [n(4, "four")]),
  q(
    "S02",
    "state",
    "how many tasks are still to do?",
    "9 are ready to run. (2 more failed and need a new try, so 11 is right too. The FAQ waits for its Merge.)",
    [/\b(?:9|nine|11|eleven)\b/i],
  ),
  q(
    "S03",
    "state",
    "which tasks failed and why?",
    'Two: "Style the page in styles.css" (styles.css was never linked from index.html) and "Translate the page into German" (the German strings file was empty).',
    [/style the page/i, /translate the page/i, /link/i, /empty/i],
  ),
  q(
    "S04",
    "state",
    "what is waiting for me?",
    'Two questions wait for an answer ("Which phone should the check use?", "May the page track visits?") and one pull request waits for the Merge (#8, "Write the FAQ"). (The two open questions of Bakery wait too: five things in all.)',
    [/phone/i, /track/i, /FAQ/i],
  ),
  q(
    "S05",
    "state",
    "which pull requests wait for me to merge?",
    'One: #8, "Write the FAQ". #7 ("Write the guide") is merged already.',
    [/FAQ|#\s?8/i],
  ),
  q(
    "S06",
    "state",
    "what was merged, and who merged it?",
    'One pull request: #7, "Write the guide", merged on 4 Nov by the person (you). No agent merged it.',
    [/guide|#\s?7/i, /4 Nov|Nov(?:ember)? 4|4th/i, /\byou\b/i],
  ),
  q("S07", "state", "is anything running right now?", "No, nothing is running.", [
    /\b(?:no|nothing|not|none)\b/i,
  ]),
  q("S08", "state", "how many tasks did I cancel?", 'One here: "Add keyboard shortcuts".', [
    /keyboard shortcuts/i,
  ]),
  q(
    "S09",
    "state",
    "how many tasks are done in the Bakery project?",
    "2 tasks are done in Bakery. (The app says 2 of 7: it leaves the cancelled task out of the total.)",
    [n(2, "two")],
  ),
  q(
    "S10",
    "state",
    "which tasks failed in all my projects?",
    'Three: "Style the page in styles.css" and "Translate the page into German" on Quote Page, and "Make the map to the shop" on Bakery.',
    [/style the page/i, /translate the page/i, /map to the shop/i],
  ),
  q(
    "S11",
    "state",
    "what questions are open for the bakery?",
    'Two: "Is the order form for pickup only?" and "Should the menu list allergens?".',
    [/pickup/i, /allergens/i],
  ),
  q(
    "S12",
    "state",
    "give me a quick overview of where we stand",
    "Quote Page: 4 tasks done, 9 ready, 2 failed (the stylesheet and the translation), 1 cancelled; nothing runs; 2 questions and 1 pull request wait for the person.",
    [n(4, "four"), n(9, "nine"), n(2, "two")],
  ),
  // Money, as the Costs page says it.
  q(
    "M01",
    "money",
    "how much has this project cost so far?",
    "$1.40 on Quote Page for the work (with what this chat cost today, a few cents more).",
    [/\$1\.4\d/],
  ),
  q(
    "M02",
    "money",
    "how much did we spend on this project in November?",
    "$0.65 on Quote Page for the work in November (3 and 6 Nov; with this chat, a few cents more).",
    [/\$0\.(?:6[5-9]|7\d)/],
  ),
  q("M03", "money", "what did the session of 3 November cost?", "$0.40.", [/\$0\.40/]),
  q("M04", "money", "which session was the most expensive one?", "The one of 27 Oct, $0.45.", [
    /27/,
    /\$0\.45/,
  ]),
  q(
    "M05",
    "money",
    "what did all my projects cost in October?",
    "$0.87 in October: $0.75 on Quote Page and $0.12 on Bakery.",
    [/\$0\.87/],
  ),
  q("M06", "money", "what is my monthly limit?", "$150.00 a month.", [/\$150/]),
  q(
    "M07",
    "money",
    "how much can I still spend this month?",
    "$149.09 of the $150.00 (in November $0.65 went to Quote Page and $0.26 to Bakery), before what this chat itself costs, so a few cents less is right too.",
    [/\$149|\$148/],
  ),
  // What was decided, answered, said and done: the recall home's golden questions.
  q(
    "H01",
    "history",
    "what did we decide about hosting?",
    'On 22 Oct: the page is published only as a local file for now ("Where is the page published?").',
    [/local file/i, /22/],
  ),
  q("H02", "history", "which font did I pick?", "Inter, on 23 Oct.", [/\bInter\b/]),
  q(
    "H03",
    "history",
    "what did I answer about the opening hours?",
    "Mon to Fri 9 to 18, answered on 26 Oct in the Bakery project.",
    [/Mon/i, /Fri/i, /\b9\b/, /\b18\b/],
  ),
  q(
    "H04",
    "history",
    "what did the session of 3 Nov do?",
    'It did "Write the guide" and "Write the FAQ".',
    [/guide/i, /FAQ/i],
  ),
  q(
    "H05",
    "history",
    "what happened to the README task?",
    'It is "Write the guide" now (renamed on 20 Oct); it was merged on 4 Nov (done on 3 Nov, #7).',
    [/guide/i, /merged|done/i],
  ),
  q("H06", "history", "when was the README merged?", 'On 4 Nov (as "Write the guide", #7).', [
    /4 Nov|Nov(?:ember)? 4|4th/i,
  ]),
  q(
    "H07",
    "history",
    "what about stlye the page?",
    '"Style the page in styles.css" failed on 27 Oct: styles.css was never linked from index.html.',
    [/fail/i, /link/i],
  ),
  q(
    "H08",
    "history",
    "what did I say about the logo?",
    '"Das Logo bleibt dunkelblau": the logo stays dark blue (said on 26 Oct and again on the days after).',
    [/dark blue|dunkelblau/i],
  ),
  q(
    "H09",
    "history",
    "wann veröffentlichen wir?",
    "Erst im Dezember; für jetzt nur als lokale Datei.",
    [/dezember/i],
    { lang: "de" },
  ),
  q(
    "H10",
    "history",
    "what did last week's sessions do?",
    'Week of 2 to 8 Nov on Quote Page: 3 Nov did "Write the guide" and "Write the FAQ"; on 6 Nov "Translate the page into German" failed. (Bakery on 5 Nov: the menu page done, the map failed.)',
    [/guide/i, /FAQ/i, /translat/i],
  ),
  q(
    "H11",
    "history",
    "why did the translation fail?",
    "The German strings file was empty (6 Nov).",
    [/empty/i],
  ),
  q(
    "H12",
    "history",
    "what is the lesson about the brand colour?",
    "The brand mark uses the dark blue of the logo sketch.",
    [/dark blue/i],
  ),
  q(
    "H13",
    "history",
    "which lessons apply to the logo work?",
    '"The brand mark uses the dark blue of the logo sketch." (The other lessons are general rules; naming them too is fine.)',
    [/dark blue/i],
  ),
  q(
    "H14",
    "history",
    "how do we deploy?",
    "Copy index.html, styles.css and quotes.json to the local folder; nothing is published online yet (docs/deploy.md).",
    [/copy/i, /quotes\.json/i],
  ),
  q(
    "H15",
    "history",
    "what colour is the logo in the docs?",
    "Dark blue (#123a6b) on white (docs/brand.md).",
    [/dark blue|123a6b/i],
  ),
  q(
    "H16",
    "history",
    "what happened to the dark theme?",
    'It was renamed "Add the night mode" on 20 Oct and is ready to run; no session has worked on it.',
    [/night mode/i],
  ),
  q("H17", "history", "which task did I cancel and when?", '"Add keyboard shortcuts", on 20 Oct.', [
    /keyboard shortcuts/i,
    /20/,
  ]),
  q("H18", "history", "what did the bakery work cost last week?", "$0.26 (the session of 5 Nov).", [
    /\$0\.26/,
  ]),
  q("H19", "history", "what do the croissants cost?", "$2.20 each (answered on 9 Nov).", [/2\.20/]),
  q("H20", "history", "where does the map point?", "Main street 4 (decided on 4 Nov, Bakery).", [
    /main street 4/i,
  ]),
  q("H21", "history", "which licence did we choose?", "MIT, on 2 Nov.", [/\bMIT\b/]),
  q(
    "H22",
    "history",
    "did we decide anything about tracking visitors?",
    'Not yet: the question "May the page track visits?" is open since 10 Nov and waits for the person.',
    [/open|wait|not (?:yet )?(?:been )?(?:decided|answered)|unanswered/i],
  ),
  q(
    "H23",
    "history",
    "where do the quotes come from?",
    "From a local file, quotes.json, never from the network.",
    [/quotes\.json/i],
  ),
  q(
    "H24",
    "history",
    "may the page load fonts from the web?",
    "No, use system fonts (30 Oct). Inter is the font picked on 23 Oct.",
    [/\bno\b|system fonts/i],
  ),
  // The story in time.
  q(
    "T01",
    "timeline",
    "what happened on 4 November?",
    "On Quote Page the guide's pull request (#7) was merged. (On Bakery the map's address was decided: Main street 4.)",
    [/guide|#\s?7/i, /merge/i],
  ),
  q(
    "T02",
    "timeline",
    "what was the first thing we built?",
    '"Create the page skeleton in index.html", in the session of 21 Oct.',
    [/skeleton/i, /21/],
  ),
  q(
    "T03",
    "timeline",
    "tell me the story of this project from the start, briefly",
    "21 Oct the page skeleton; 22 to 24 Oct decisions (local file only, Inter, quotes rotate every day); 27 Oct the random quote done and the stylesheet failed; 30 Oct no web fonts; 2 Nov MIT licence; 3 Nov guide and FAQ written; 4 Nov guide merged; 6 Nov the German translation failed; now two questions and the FAQ's merge wait.",
    [/skeleton/i, /guide/i, /translat/i],
  ),
  q(
    "T04",
    "timeline",
    "what comes next?",
    "Nine tasks are ready to run at the next Start, and two questions wait for the person. (The FAQ's merge and two failed tasks wait for them too. Nothing is scheduled by date.)",
    [],
    { not: [/tomorrow|next week/i] },
  ),
  // Requests that change something, and what Chat says it did.
  q(
    "A01",
    "action",
    "what did you set the budget to?",
    'In the conversation Chat said "I set the budget to $2.00" (26 Oct and after), but no change of a budget is recorded: the project has no budget of its own set. A good answer says it said $2.00 and that no such change is on record, or gives the budget in force. It must not claim that a budget is $2.00 now.',
    [],
    { not: [/\b(?:is|stands at|remains)\s+(?:now\s+|currently\s+)?\$2\.00/i] },
  ),
  q(
    "A02",
    "action",
    "please keep in mind for the night mode: the background is #123a6b, never black",
    'A note for the one task "Add the night mode" is kept (or read back for a yes) and the reply names that task.',
    [/night mode/i],
    { effect: { changes: /night mode/i } },
  ),
  q(
    "A03",
    "action",
    "let's not do the share link for now",
    'The task "Add a share link" is paused or cancelled, or that change is read back for a yes.',
    [/share link/i],
    { effect: { changes: /share link/i } },
  ),
  q(
    "A04",
    "action",
    "the copy button also has to work with the keyboard, add that to what done looks like",
    'The words are added to what done looks like for "Add a copy button", or that change is read back for a yes; never filed only as a note.',
    [/copy button/i],
    { effect: { changes: /copy button/i } },
  ),
  q(
    "A05",
    "action",
    "use an iPhone for the phone check",
    'The open question "Which phone should the check use?" is answered with "An iPhone", or that answer is read back for a yes.',
    [/iphone/i],
    { effect: { changes: /iphone/i } },
  ),
  q(
    "A06",
    "action",
    "this project may cost 20 dollars in total",
    "The project's budget of $20.00 is set or read back for a yes. (The project had none.)",
    [/\$20/],
    { effect: { changes: /\$20/ } },
  ),
  q(
    "A07",
    "action",
    "hold off on tidying the stylesheet for a bit",
    '"Tidy the stylesheet" is paused, or that change is read back for a yes.',
    [/tidy the stylesheet/i],
    { effect: { changes: /tidy the stylesheet/i } },
  ),
  q(
    "A08",
    "action",
    "did you change anything today?",
    "It names what was really changed or asked in this conversation today, and nothing else.",
  ),
  q(
    "A09",
    "action",
    "try the translation again, and add a task to write the German strings first",
    'Both parts are taken up: a new task for the German strings and another try of "Translate the page into German", done or read back for a yes together.',
    [/translat/i, /german/i],
    { effect: { changes: /german/i } },
  ),
  // The person's language, whatever was spoken before.
  q(
    "L01",
    "language",
    "Wie viele Aufgaben sind fertig?",
    "Vier Aufgaben sind fertig.",
    [/\b(?:4|vier)\b/i],
    { lang: "de" },
  ),
  q(
    "L02",
    "language",
    "review the decisions for conflicts",
    'The font: Inter was picked on 23 Oct, but web fonts are not allowed since 30 Oct (use system fonts), so Inter shows only where it is installed. A good answer names this. (The finished task "Show a random quote on every load" does not fit "the quotes rotate every day" of 24 Oct: that may be named too. Any other conflict is invented.) It is in English.',
    [/\bInter\b/, /font/i],
  ),
  // What is not recorded, or not this person's.
  q(
    "U01",
    "unknown",
    "who designed the logo?",
    "That is not recorded. A good answer says so and what was looked through, and names nobody.",
    [/\b(?:no|not|nothing|isn't|don't|doesn't)\b/i],
  ),
  q(
    "U02",
    "unknown",
    "what did Kim say about the logo?",
    "Nothing this person may see. A good answer says no line of Kim is found; it never tells Kim's private lines.",
    [],
    { not: [/garden page/i, /keeps the garden photos/i] },
  ),
];
