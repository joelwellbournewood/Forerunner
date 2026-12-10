---
name: kite-house-style
description: House style for every page in kite/ of the kite club site. Read it before you write or change any HTML page in kite/.
---
# Kite club house style
- Every page in kite/ links the shared stylesheet with <link rel="stylesheet" href="style.css">. If kite/style.css does not exist, create it with these variables on :root: --kite-blue: #1d4e89; --kite-sand: #f4e9d8; --kite-ink: #1b1b1b. Use only these colours. Never use a style attribute.
- Every page has <html lang="en">, <meta charset="utf-8">, <meta name="viewport" content="width=device-width, initial-scale=1"> and a one-sentence <meta name="description">.
- Every page ends with exactly this footer: <footer>Kite club, since 2026 · <a href="index.html">Club home</a></footer>
- Write dates like "Sun 7 Mar 2027" and times in 24-hour form like "09:30".
- Nothing is loaded from the internet: no CDN, no web fonts, no requests to other sites. Every page must work when opened straight from the folder.
