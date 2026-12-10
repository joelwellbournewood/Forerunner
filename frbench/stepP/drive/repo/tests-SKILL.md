---
name: kite-tests
description: How the kite club site's tests are written. Read it before you write or change any test in kite/.
---
# Kite club tests
- Use only node:test and node:assert/strict. No other test library and no package.json.
- One test file per page, named after the page and kept beside it: kite/season.html is checked by kite/season.test.mjs.
- The first line of every test file names the page it checks, for example: // Checks: kite/season.html
- Read the page with readFileSync and check it with regular expressions, or run its script with node:vm. No browser and no server.
- Never read the real clock. Fix today to 2027-03-01 and pass that date in.
- All tests run with: node --test (from the repository folder)
