/**
 * A change the model's own words claim (ADR 0129). Only a command changes anything, and the app
 * writes the line that says so. When an answer says "I've added the task" or "I asked for your
 * yes" and no command of the turn did, the app adds one true line under it (agent.ts); the
 * answer itself is never replaced. English and German, as the chat's other patterns.
 */

export interface ReplyClaim {
  /** "changed": something was changed; "asked": a yes was asked for or a request sent. */
  kind: "asked" | "changed";
  /** The words that claim it, as the answer has them (kept on the chat.reply row). */
  phrase: string;
}

/** Sentences about an earlier turn: what the history says, not a claim about this turn. */
const EARLIER =
  /\b(?:earlier|previously|last time|in an earlier turn|yesterday|you (?:said|answered|approved|confirmed|agreed)|vorhin|zuvor|vorher|gestern|hast du (?:bestätigt|zugestimmt|ja gesagt))\b/i;

/**
 * Words that say the act did not happen: "I've changed nothing", "I have added no task", "Ich
 * habe die Regel nicht geändert", "habe keine Anfrage gesendet". "no longer", "not only", "nicht
 * mehr" and "nicht nur" say what changed ("Ich habe facebook.com nicht mehr erlaubt"); the
 * "No" of "Yes/No" and the "Nie" of "Nie-Liste" name a card and a list.
 */
const NEGATION =
  /\b(?:nothing|none|neither|nichts|niemals|kein(?:e|en|em|er|es)?)\b|\bnie(?![-\w])|(?<!\/)\b(?:no|not|never|nicht)\b(?!\s+(?:longer|only|just|mehr|nur)\b)/i;

/**
 * A word after the verb that makes it about the reply itself, not the app: "I've limited my
 * answer", "I have limited knowledge of that page", "I've stopped short of widening it".
 */
const NOT_THE_APP = /^(?:my|myself|me|short|knowledge|information|insight|context|visibility)$/i;

/**
 * A claim pattern (global, every match of a sentence is read); `verbEnds`: the match ends at the
 * verb, so the word after it is read too ("I've changed" + "nothing").
 */
interface ClaimPattern {
  re: RegExp;
  verbEnds?: boolean;
}

const ASKED: ClaimPattern[] = [
  // "I've opened a card in your Inbox", "I've sent you a Yes/No question": a card or a question,
  // never "the report card" or "the task in your inbox" (the review: those were claims).
  {
    re: /\bI(?:'ve|’ve| have)?\s+(?:just\s+|now\s+|also\s+|already\s+)?(?:sent|filed|raised|opened|created|queued|put|placed)\s+(?:you\s+)?(?:a|an|one)\s+(?:(?:yes\/no|confirmation|approval)\s+)?(?:card|question)\b/gi,
  },
  // "I've asked for confirmation", "so I asked for your yes", "I have sent a request" (not "the
  // pull request").
  {
    re: /\bI(?:'ve|’ve| have)?\s+(?:just\s+|now\s+|also\s+|already\s+)?(?:asked|requested|sent|filed|raised|opened|submitted|created|queued)\b(?:[^.!?\n]|\.(?=\S)){0,80}?\b(?:confirm(?:ation|ing)?|approv(?:al|e)|your yes|a yes|sign-?off|(?<!pull )request)\b/gi,
  },
  // "I'm waiting for your yes", "I'll wait for your confirmation".
  {
    re: /\bI(?:'m|’m| am)\s+(?:now\s+)?waiting\s+for\s+your\s+(?:yes|confirmation|approval|go-ahead|ok)\b/gi,
  },
  {
    re: /\bI(?:'ll|’ll| will)\s+wait\s+for\s+your\s+(?:yes|confirmation|approval|go-ahead|ok)\b/gi,
  },
  // "Press Yes below": Chat's own card has the buttons, and none is there.
  { re: /\bpress\s+Yes\b(?!\s+in\b)/gi },
  // "I'll apply it once you approve".
  {
    re: /\bI(?:'ll|’ll| will)\s+(?:apply|make|change|do|set|switch)\b(?:[^.!?\n]|\.(?=\S)){0,60}\bonce you (?:approve|confirm|say yes)\b/gi,
  },
  // "Confirmation has been requested", "a confirmation request was sent".
  { re: /\b(?:confirmation|approval)\s+(?:has been|was|is)\s+(?:requested|sent|asked for)\b/gi },
  {
    re: /\b(?:confirmation|approval)\s+request\s+(?:has been|was|is)\s+(?:sent|filed|opened|created)\b/gi,
  },
  // German: "Ich habe um deine Bestätigung gebeten", "habe eine Freigabe angefordert".
  {
    re: /\bhabe\b(?:[^.!?\n]|\.(?=\S)){0,60}?\b(?:Bestätigung|Zustimmung|Freigabe|ein Ja|dein Ja|Ihr Ja)\b(?:[^.!?\n]|\.(?=\S)){0,40}?\b(?:gebeten|angefragt|angefordert|eingeholt|gestellt)\b/gi,
  },
  {
    re: /\bhabe\b(?:[^.!?\n]|\.(?=\S)){0,60}?\b(?:Anfrage|Karte|Rückfrage)\b(?:[^.!?\n]|\.(?=\S)){0,40}?\b(?:gesendet|geschickt|erstellt|gestellt|angelegt)\b/gi,
  },
  {
    re: /\bich warte auf (?:deine|Ihre|dein|Ihr)\s+(?:Bestätigung|Zustimmung|Freigabe|Ja|Okay)\b/gi,
  },
];

const CHANGED: ClaimPattern[] = [
  // l4-chat-answers (L4-selftasks-118, L4-chat-112): the app's own change line, written by the
  // model ("The app did: Updated the outcome of …" with no command). The line is stripped from
  // every reply (`withoutAppMarkers`); a turn whose command changed nothing is nudged for it.
  // A short bracketed lead before it ("[stand-in model] The app did: …") is still the line
  // (review of l4-chat-answers: the bench's stand-in prefix kept the guard from firing).
  // l4-chat-carried (L4c-left-6): in any case ("the app did: …").
  { re: /^(?:\[[^\]]{1,40}\]\s*)?The app did:/gi },
  // "I've set research to …", "I have changed the budget", "I've now paused it".
  {
    re: /\bI(?:'ve|’ve| have)\s+(?:now\s+|just\s+|also\s+|already\s+)?(?:changed|set|updated|switched|turned (?:on|off)|added|paused|resumed|cancell?ed|removed|deleted|stopped|started|raised|lowered|widened|narrowed|limited|restricted|allowed|enabled|disabled|reopened|moved|renamed)\b/gi,
    verbEnds: true,
  },
  // live-early (W8j-lce-budgetrecord): the simple past, "I set the weekly budget to $2.00",
  // "I added a task", "I paused it", up to its object (a word that starts what was changed), so
  // "I started by looking" and "I stopped short" stay free; "Shall I set …?" and "if I set …" are
  // asks or conditions, never this claim.
  {
    re: /(?<!\b(?:shall|should|can|could|may|might|will|would|must|do|did|if|when|once|before|after|until|unless|whether|then|let me|want me to)\s+)\bI\s+(?:just\s+|now\s+|also\s+|already\s+)?(?:changed|set|updated|switched|added|paused|resumed|cancell?ed|removed|deleted|stopped|started|raised|lowered|widened|narrowed|restricted|allowed|enabled|disabled|reopened|moved|renamed|created)\s+(?:the|a|an|its|it|your|this|that|these|those|them|research|budget|priority)\b/gi,
  },
  // live-early (W8j-lce-budgetrecord): "The app recorded that change on the project." (no command
  // of the turn recorded one; the app's own change line is "The app did: …").
  {
    re: /\bthe app\s+(?:has\s+)?(?:recorded|saved|stored|logged|applied|kept)\s+(?:that|the|this|your|my)\s+(?:change|new\s+[\p{L}-]+)\b/giu,
  },
  // German: "Ich habe die Regel geändert", "habe die Recherche umgestellt" (up to the first
  // participle, so a negation after it is not read as this claim's).
  {
    re: /\bhabe\b(?:[^.!?\n]|\.(?=\S)){0,60}?\b(?:geändert|gesetzt|umgestellt|aktualisiert|hinzugefügt|pausiert|fortgesetzt|abgebrochen|gestoppt|gestartet|erhöht|gesenkt|eingeschränkt|erweitert|erlaubt|aktiviert|deaktiviert|entfernt|gelöscht|verschoben|umbenannt)\b/gi,
  },
];

/** The reply's sentences (a claim is judged per sentence). */
function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?…])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Whether this match claims the act: not negated, not about the reply itself. */
function claims(s: string, m: RegExpMatchArray, p: ClaimPattern): boolean {
  if (NEGATION.test(m[0])) return false;
  if (!p.verbEnds) return true;
  const after = s.slice((m.index ?? 0) + m[0].length).trimStart();
  const word = /^[\p{L}'’-]+/u.exec(after)?.[0] ?? "";
  return !(word && (NEGATION.test(word) || NOT_THE_APP.test(word)));
}

/** What a claimed act needs among the turn's own changes (their sentences, questions, commands). */
const ACTS: readonly { said: RegExp; made: RegExp }[] = [
  {
    said: /\b(?:cancell?ed|deleted|removed|abgebrochen|gelöscht|entfernt)\b/i,
    made: /cancel|delet|remov/i,
  },
  { said: /\b(?:paused|pausiert)\b/i, made: /paus/i },
  { said: /\b(?:resumed|fortgesetzt)\b/i, made: /resum/i },
  { said: /\breopened\b/i, made: /reopen|redo|again/i },
  { said: /\bstarted\s+(?:a|the|your|another)\b[^.!?]*\bsession\b/i, made: /start/i },
  { said: /\bstopped\s+(?:the|your|all|every)\b/i, made: /stop|paus/i },
];

/**
 * ADR 0129: an act the answer claims beside what the turn did: "I added the FAQ task and cancelled
 * the photo task" when only the first was made. `made`: the words of every change made or asked.
 */
export function unmadeClaim(text: string, made: readonly string[]): ReplyClaim | undefined {
  const did = made.join("\n");
  // A title can hold such a word ("Handle cancelled orders").
  for (const s of sentences(text.replace(/"[^"\n]*"|“[^”\n]*”/g, '""'))) {
    if (NEGATION.test(s) || !claimsOf(s).some((c) => c.kind === "changed")) continue;
    for (const act of ACTS) {
      const phrase = act.said.exec(s)?.[0];
      if (phrase && !act.made.test(did)) return { kind: "changed", phrase };
    }
  }
  return undefined;
}

/** The claims an answer makes about this turn, one per kind; what it says of an earlier turn is none. */
export function claimsOf(text: string): ReplyClaim[] {
  const own = sentences(text).filter((s) => !EARLIER.test(s));
  const out: ReplyClaim[] = [];
  for (const [kind, patterns] of [
    ["asked", ASKED],
    ["changed", CHANGED],
  ] as const)
    found: for (const s of own)
      for (const p of patterns)
        for (const m of s.matchAll(p.re))
          if (claims(s, m, p)) {
            out.push({ kind, phrase: m[0].trim() });
            break found;
          }
  return out;
}
