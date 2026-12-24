# 0134 — The app's own browser settles how a page looks

Date: 2026-12-24
Status: accepted

Deciders: the agent, for the owner's plan of 2026-12-22 (Part 1, the try of the installed app).
Amends ADR 0104 and 0110.

## Context

With commands running on a subscription (ADR 0133) the same small project still did not finish. Its second
task checks the page at phone width. The plan asked the tester for a rendered page; the sandbox has no
browser and no network. The critic sent the task back twice for the missing picture, the tester asked the
person for a computer with a browser, and the agent proposed a task that sets one up.

Forerunner opens pages itself in a review, 1280 and 390 pixels wide (ADR 0104). But only pages the task
changed, and a checking task changes a report; nobody told the planner, the worker or the critic; and it
looked for a browser only where Playwright keeps its own, so on an ordinary computer with Edge or Chrome no
page was ever opened, while the review said that no Edge or Chrome was found.

## Decision

1. A page is opened in Playwright's browser when there is one, else in the person's own Edge, Chrome or
   Chromium at its usual place, with an empty profile, the network off and its own sandbox, as before. One
   that does not start (a company rule) is followed by the next; the one that started is first next time.
2. A review opens the pages the task's text names and those it changed; where the text speaks of how a page
   looks (a phone, a screen, pixels) and names none, `index.html` too. At most three.
3. The try says at each width whether the page fits, scrolls sideways or has content cut off at the side,
   and whether the viewport tag is missing. These are facts for the critic, not problems by themselves: a
   wide table or a closed side menu may be meant.
4. The planner is told that the app does this and asks no specialist for a picture or a browser; a worker
   whose task speaks of how a page looks is told never to install one or ask for one; the critic, that the
   try settles what it measured (opens, errors, text, scrolling) and nothing else: it does not see the
   picture, so what covers what is judged from the files.
5. Where no page was opened (no browser, or a page only a server draws), the critic judges from the files
   and does not send work back only because nobody rendered it.

## Consequences

- "Reviewed and tried" now appears on ordinary computers, with the pictures.
- Showing the critic the picture itself would settle more and cost more per review; not done here.
- A review that opens a page takes a few seconds longer.

## Alternatives

- A browser in the sandbox image: some 400 MB more for everyone, for what the app does already.
