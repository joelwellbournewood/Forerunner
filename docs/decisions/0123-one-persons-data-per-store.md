# 0123 — One person's data per store, and what a store refuses

Date: 2026-11-30
Status: accepted

Deciders: the owner (D9 of 2026-11-09), the session lead (D-W8-1, D-W8-43). Amends ADR 0082
(install identity), ADR 0024 (the state service) and ADR 0041 item 4; notes ADR 0009. Wave 8
sub-run W8e, area w8-own-devices.

## Context

The owner's decision D9 (2026-11-09, ~20:05 UTC): "if multiple people will be running it they
will be using their own api and subscription and running it on their pc." Every person runs their
own Forerunner on their own computer; two people on one repository meet on GitHub, never in one
database. The shared-store mode is decided no (D-W8-1) and is never asked again.

Before this ADR an install with no selector bound the store's only human (`only`, ADR 0082), so
a second person pointed at someone's store (FORERUNNER_STATE_URL, `stateUrl` in config.json)
silently became that person, and the setup assistant's Save renamed her. The refusal's remedy
("set humanEmail") created a third human when the email named nobody. `PUT
/projects/:id/settings` merged any key into `project.settings`, so an API caller could raise a
cap or the highest model past `budget.set` and `settings.set`.

## Decision

1. **`only` never binds a human this install did not create.** The creating install records the
   human's id in its own settings folder at first start (`install-human.json`, next to
   config.json, also when no config.json exists). The store's one human binds without a selector
   only when it is the recorded one, or, with no record at all, on the install's own default
   store (`sqlite:<data>/state.sqlite`, an install from before the record; it is recorded then).
2. **A store that holds someone never gains a person by a lookup.** A configured email or a
   recorded id that names nobody on a store that holds someone is the same refusal; a new human
   is created only on an empty store.
3. **The refusal is one sentence**, `identity_foreign`: "This computer points at another person's Forerunner data. Use your own Forerunner, link the repository and choose Work together." `fr doctor`'s identity line
   says it before any start.
4. **A refused start still answers.** `fr daemon` serves the refused daemon
   (`packages/runtime/src/daemon/refused.ts`): `GET /health` carries `refused { code, sentence }`
   (the store address redacted as on a running daemon), every other route (the setup state, the
   setup assistant's Save, the projects, the events) answers 409 with the sentence, and `POST
   /shutdown` quits. Nothing is composed, so nothing is bound, made or renamed. The app shows the
   sentence in place of every page.
5. **The person's own other device binds by naming its human** (FORERUNNER_HUMAN, config.json's
   `humanId`, or the email the row has), as ADR 0082 said; the cloud runner passes the human it
   resolved.
6. **`PUT /projects/:id/settings` refuses every key a command owns** (D-W8-43): every
   `settings.set` key (SETTING_SPECS) and `budget.set`'s five keys, 403 `approval_required` in
   words naming the command ("The session budget is changed in Settings (or with budget.set),
   which asks a yes before it goes up."), before anything is written. The mirror and sandbox
   switches still save.
7. **A monthly check the person stopped is stopped, not failed**: the row ends `stopped` with
   `stop_reason` "you" ("Stopped by you" in the Sessions list), no failure notice, nothing written.
8. **The phone's budget-stop push follows the desktop's rule**: "Ended before ... ran out" while
   part of the outer limit is left, "Stopped at" only once the session's spend reached it.

## Consequences

- A second person's Forerunner pointed at someone's store is refused in words before anything
  is written; following the words never makes a person there.
- The person's own second desktop must name its human (FORERUNNER_HUMAN or config.json); the
  cloud runner binds its store's one human (it is deployed for its owner's own store).
- A caller of `PUT /projects/:id/settings` (the live handover harness was one) sets a money key
  through `settings.set` or `budget.set`, as the Settings screen does.

## Alternatives considered

- A shared-store mode for two people: decided no (D-W8-1), never asked again.
- Refusing `only` everywhere: an install from before the record would stop on its own store.
- Exiting the daemon on a refused start: the desktop shell then has nothing to attach to and
  the person sees no words.

## Amendments

- ADR 0082: `only` as above; the remedy text names "the email your own row in this store has".
- ADR 0024: the state service serves one person's devices (the phone, the cloud runner); it is
  not a meeting place for two people.
- ADR 0041 item 4: rows of another human on a store are now only a legacy shared store's; the
  settings.members and shared_with readers stay (harmless on one person's store).
- ADR 0009 (note): the install id is the writer identity on GitHub; its publicKey never leaves
  the computer.

## Amendment 2026-11-30 (fix-up of w8-own-devices): a claim names the runtime that holds it

W8-own-4, D-W8-42. One person's desktop and cloud runner run as the same principal agent, so a
claim by agent alone could not tell them apart: the desktop, waking after its claim lapsed and the
runner took the task, renewed it, kept running and could move and push the runner's task. Now:

- Migration 0011 adds `task.claimed_device`: the device row of the runtime holding the claim (the
  desktop's row, or the cloud runner's own `runner` row), NULL for a runtime with no device row
  and for a claim written before 0011, which keeps its holder.
- `claim` writes it and lets the same agent reclaim only from the same device or after a lapse;
  `renewClaim`, `releaseClaim` and `transition`'s `expectedHolder` check agent and device; the
  runner's renewal (no longer swallowed) and its task watch stop a run whose claim another
  runtime holds within one tick; the run then moves, patches and pushes nothing and the session
  log says one line: '"X" was taken over by your cloud runner while this computer was away.
  Nothing was moved or pushed.' (with "Its work stays on branch ..." when the run left a branch).
- Quit and the crash recovery give back only this runtime's claims.

## Not decided here (left for the areas after w8-own-devices)

A session belonging to the install that runs it (W8-own-6: Stop and pause end a row as dead only
when it is this install's device's, and the crash recovery ends only this install's rows) is not
built yet; the claim above keeps the task safe meanwhile, but a desktop's recovery can still end
the cloud runner's live session row as interrupted. See the area's report.

## Amendment 2026-11-30 (w8f-own-devices): your data and devices stay yours

- W8e-left-24: `PUT /projects/:id/settings` also refuses, in words and writing nothing, the
  planning call's hard per-call cap `intake_budget_usd_micro` ("The planning call's budget is not
  changed here; the monthly cap in Settings bounds what planning spends."), the ownership record
  `members` ("Who a project belongs to is set when it is made or joined, never written here.") and
  the link history `took_over`, `together`, `joined_from`, `joined_into`, `was_linked` and
  `removed_name` ("How a project was linked, taken over or joined is recorded when you do it, never
  written here."). `shared_with` stays refused as `settings.set`'s key. The keys and words are
  `RECORD_KEYS` in `packages/runtime/src/daemon/settings-route.ts`, shared with the fake daemon.
- W8e-left-25: `POST /setup/profile` never renames a human this install did not make. Compose
  records `RuntimeApp.humanMadeHere` (`humanMadeHere`: created at this start, named by the
  install's record, or with no record bound on its own default store); on the person's other
  device, bound by a selector to a store another install made, a new name is refused before
  anything is written: "This computer uses Forerunner data made on your other computer, so your
  name is changed there." The same name and a time zone still save.
- W8e-left-26 (settles "Not decided here" above): a session row belongs to the device that runs
  it. Compose passes its device (`claimHolder`: the desktop's row, the cloud runner's `runner` row)
  to every session it starts, and the crash recovery, Stop now and Stop after this task end as
  dead only a row of this device (`sessionOfThisDevice`; a row with no device is a desktop's from
  before). Stop on another device's running session ends nothing and says where it runs: "This
  session runs on your cloud runner, not on this computer, so it keeps running." or "This session
  runs on your other computer, not on this one, so it keeps running." (`runsElsewhereSentence`).
- W8e-left-30: one device id per install. `registerDesktopDevice` reuses only the row its own
  identity file (`desktop-device.json` in the install's settings folder) names and otherwise
  registers a row of its own; it never adopts a row by its name, so two homes of one person on
  one computer get two device rows and the device-scoped claim holder tells them apart (a claim one
  holds is refused to the other). A lost identity file leaves its old row to be removed in Settings
  → Devices.
- W8e-left-32: an install from before the record on a store of its own that is not its default
  SQLite file (its own Postgres), with no humanId or humanEmail in config.json, binds its own human
  by its own device row there (`IdentitySelectors.ranHereAs`: the owner of the row its identity
  file names; compose reads it only without a record and off the default store), never the
  refusal as another person's data; such a bind writes no install record. A fresh install pointed
  at that store (no record, no device row there) is still refused in D-W8-1's words. `humanMadeHere`
  also counts an install bound from its own config.json (humanId or email) as the one that made
  the human; a start pointed at the store by the caller or FORERUNNER_HUMAN does not.

## Amendment 2026-11-30 (fixup-w8f-own-devices): the computer that made the human

- W8e-left-25 with W8e-left-32: without an install record and off the install's own default store,
  the human's first desktop device row on the store says which computer made them
  (`identity.ts` `firstDesktopOf`, read by compose before the row is registered again): every
  desktop app registers its row at each start, so the first one is the computer whose first start
  made the human. `humanMadeHere` is true when that row is this install's own live row (the one
  its identity file names), false when it is another install's (or this install's, revoked),
  however this start binds (its own device row, config.json's humanId or email,
  FORERUNNER_HUMAN, the caller). Only where the human has no desktop row on the store does the
  bind's source decide, as amended above (config.json counts, the caller and FORERUNNER_HUMAN do
  not). Before, an install from before the record on its own Postgres, bound only by its own
  device row, had its own rename refused with a sentence naming an "other computer" that did not
  exist, at every start; and the person's other computer, once bound through its own later row,
  had config.json's humanId recorded and could rename from its next start. The guard's line and
  its sentence are unchanged.

## Amendment 2026-12-01 (w8g-own-devices): the person's own devices and data told apart truly

- W8f-left-8: a session row another of the person's desktops runs is still never ended here
  (W8e-left-26), but once that computer was not seen within the claim's TTL (30 minutes; its
  device row's `last_seen`, or the session row's last write) nothing here says it keeps running:
  the run bar and the Sessions row say when it was last seen and Stop answers "Your other
  computer was last seen at 09:05: its session ends when Forerunner starts there again, or goes
  on if it wakes." (its start ends it as interrupted, the recovery above). The desktop row's
  heartbeat now runs whenever the services run, on any store, so a live computer is told from a
  gone one. The cloud runner's words are unchanged.
- W8f-left-9 (2026-12-01): the computer that made the human keeps that answer in its install
  record, written at a start whose own row is the human's first desktop row on the store; a
  revoked first row whose key is this install's own still counts as made here. W8f-left-10: a
  start that registers the human's first desktop row reads it again after registering and made
  the human by the same first-row rule. No store column was added.
- W8f-left-68 (2026-12-01), correcting the W8e-left-32 amendment's "a fresh install pointed at
  that store": that install cannot be told from the person's own install from before the record
  on its own store (no record, no config.json selector, no device row of it there). It is still
  refused, and the refusal adds what to set to open one's own data: "If this is your own data from
  an earlier Forerunner, set FORERUNNER_HUMAN to the email or id it has for you, then start
  Forerunner again." D-W8-1's decision is unchanged; a record naming someone else and an email
  naming nobody keep its sentence alone.

## Amendment 2026-12-02 (w8h-own-devices-rest): the hint names the value, and another device's session offers no stop

- W8g-od2-humanhint (the session lead's decision on the W8g review): the W8f-left-68 hint asked
  for "the email or id it has for you", but the setup assistant records no email (U-050) and the
  refused app never showed the id. The rule stands (refused, nothing bound until the person sets
  it); the hint now names the exact value, the id the store has for its one person: "If this is
  your own data from an earlier Forerunner, set FORERUNNER_HUMAN to <id>, your id there, then
  start Forerunner again." This is the one exception to "names, not ids" (design section 5 rule
  3), because it is a value the person must type; it is shown only on this computer (the refused
  screen, `fr doctor`, the daemon's start line) and kept only where this computer keeps its own
  output: the daemon's start line goes into this computer's daemon log. It is never written to the
  store, GitHub, a status issue, a model or another computer (w8i-redo-words, W8h-od3-adr, 2026-12-03:
  before, this said "never written anywhere", which the daemon log contradicted). The id is one the
  store's credentials already let this computer read, and it binds only when the person sets it,
  so D-W8-1's decision is unchanged.
- W8g-od2-stopmenu, W8g-od2-sessionpage, W8g-od2-pulse: a session another of the person's
  devices runs is never offered a stop this computer cannot do (the run bar offers Stop all
  alone, with the sentence the stop routes answer; its session page offers no Stop after this
  task and no Stop now) and, once its computer was not seen within the claim's TTL, is called
  working nowhere: the session page reads "On your other computer, last seen at 09:05", the
  Sessions tab drops the pulse, Home's and the Overview's block read "Not seen lately" when that
  is all they list, and chat's recall and facts say when it was last seen.
