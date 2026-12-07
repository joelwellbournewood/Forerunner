const EV4 = "/tmp/frbench/runW8-SK-fixup4-live-early.json";
module.exports = [
  { id: "W8j-lce-sweepreaders", severity: "minor", never_cut: true, place: "after-nc", evidence: EV4,
    text: "False sentence (checks of live-early fixups 4 and 5): forgetGoneKeptWork runs only on GET /projects/:id/summary, the task views, startCheck and chat, not on GET /projects/:id/sessions, GET /sessions/:id or GET /projects/:id. So the Sessions tab and the session page, read before any sweeping screen, still promise a pull request whose kept work is gone (also after a daemon restart); prsWaitingNow in session-list.ts reads the same unswept reason. Fix: one sweep at every reader of the waiting fact, with a real-daemon case that opens the session page first after the hold files are removed." },
  { id: "W8j-lce-unnamedgone", severity: "minor", never_cut: true, place: "after-nc", evidence: EV4,
    text: "False count (check of live-early fixup 5): when only the unnamed task of a grouped limit sentence ('\"one\", \"two\", \"three\" and 1 more') has lost its kept work, the Overview Last result still says 4 wait while Next and the Start dialog list 3, and the session page promises 4. limitResultNow infers unnamed tasks from the named ones; place them from the session's recorded pullRequestsWaiting ids instead (the 'once GitHub answers' grouped form has the same gap)." },
  { id: "W8j-lce-storedresult", severity: "minor", never_cut: true, place: "after-nc", evidence: EV4,
    text: "False sentence (checks of live-early fixups 4 and 5; long-standing): an earlier session's stored result and Sessions gist are not re-read when a later Start changes the task: they still say '...open at your next Start once GitHub answers' after GitHub's limit held it, or '...wait for GitHub's limit to lift' after its pull request opened. Rewrite stored waiting sentences at read time from the task's current reason, with a real-daemon case of two sessions." },
  { id: "W8j-lce-gistmixed", severity: "minor", place: "tail", evidence: EV4,
    text: "sessionGist (packages/runtime/src/daemon/session-list.ts ~279-297) says 'wait for GitHub' for a mixed list where some tasks are held by GitHub's limit and some by GitHub not answering; say each wait (check first whether a2b0a51c already did)." },
  { id: "W8j-lce-oncebeside", severity: "words", place: "tail", evidence: EV4,
    text: "One place per fact: the prStillWaits 'once GitHub answers' Last-result line is still said beside prWaitsNext in one place; two-installs-feed-tail.test.ts:3531 asserts the current text, so change that test on purpose with the words rule." },
  { id: "W8j-lce-fakegone", severity: "tests", place: "tail", evidence: EV4,
    text: "apps/ui/test/fake-daemon.ts has no keptWorkGoneNow / limitResultNow step for gone-work Last results, so UI tests on the fake daemon do not see the gone rewrite the real daemon shows; import the runtime helper as it already does for lastResultBesideNext." },
  { id: "W8j-lce-theretests", severity: "tests", place: "tail", evidence: EV4,
    text: "The other-computer ('a Start on your other computer') limit forms of limitOnceBesideNext and limitResultNow are covered only by unit cases; add a two-installs real-daemon case." },
];
