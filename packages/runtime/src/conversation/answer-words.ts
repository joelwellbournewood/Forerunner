import { usdWords } from "../session/money-words.ts";
import { NO_MODEL_CHAT_LINK } from "../setup/no-model.ts";

/**
 * The app's own sentences around a chat answer (ADR 0129): the signs of work, the line under an
 * answer, a stop, a failure, and which words ask for more thinking.
 */

/** Under an answer that broke off after its first words: what stands above it is kept. */
export const UNFINISHED_LINE = "This answer broke off here; ask again for the rest.";

/**
 * Before a question that stands under other words of the answer. The model may tell the change as
 * made ("The concert details are now in the task"; the installed app, 2026-12-23), whatever its
 * tool said; no list of phrases finds them all, and this is true under any.
 */
export const NOT_DONE_LEAD = "Not done yet: ";

/** The first sign, shown at once, before the model is asked. */
export const THINKING_STEP = "Thinking…";
/** The step when the answer reached its limit of calls or money and is finished from what it has. */
export const WRAP_UP_STEP = "Answering with what I found…";
/** The step when the person pressed Stop and the run is ending. */
export const STOPPING_STEP = "Stopping…";

/** What the model is told when its answer may look up nothing more. */
export const CHAT_WRAP_UP =
  "Look nothing more up. Answer now from what you have, and say in one sentence what you could not check.";

const THINK_HARDER = [
  "think it through",
  "think this through",
  "think that through",
  "think harder",
  "think longer",
  "think carefully",
  "take your time",
  "be thorough",
  "use a better model",
  "use a stronger model",
  "use the best model",
  "denk gründlich nach",
  "denk gruendlich nach",
  "nimm dir zeit",
].sort((a, b) => b.length - a.length);

/**
 * Whether the line asks for more thinking (at its start or end, outside quotes), and whether it
 * says nothing else: "think harder" alone is about the question before it.
 */
export function asksToThinkHarder(line: string): { asked: boolean; alone: boolean } {
  const said = line
    .replace(/"[^"]*"|“[^”]*”/g, " ")
    .toLowerCase()
    .replace(/[.!?,;:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const phrase = THINK_HARDER.find(
    (p) => said === p || said.startsWith(`${p} `) || said.endsWith(` ${p}`),
  );
  if (!phrase) return { asked: false, alone: false };
  const rest = said.replace(phrase, "").trim();
  return { asked: true, alone: !rest || /^(?:please|bitte)$/.test(rest) };
}

/** "think harder" with no question before it in this conversation. */
export const THINK_WHAT_REPLY = "Think harder about what? Ask your question first.";

/**
 * The line under an answer: what it cost from one cent on, and how long it took once that was
 * long enough to notice. Nothing under a quick, cheap answer.
 */
export function footerWords(o: {
  durationMs: number;
  costUsdMicro: number;
  subscription: boolean;
}): string | null {
  const parts = [
    ...(o.durationMs >= 10_000 ? [`${Math.round(o.durationMs / 1000)} s`] : []),
    ...(o.costUsdMicro >= 10_000 && !o.subscription ? [usdWords(o.costUsdMicro)] : []),
  ];
  return parts.length ? parts.join(" · ") : null;
}

/** The line under an answer the person stopped. */
export function stoppedWords(costUsdMicro: number): string {
  return `You stopped this answer: ${usdWords(Math.max(1, Math.round(costUsdMicro)))} spent.`;
}

/** A person's line Forerunner closed on before answering (a restart): with Ask again. */
export const CLOSED_WORDS = "Forerunner closed before answering this.";
/** A person's line whose answer failed while Forerunner ran: with Ask again. */
export const FAILED_WORDS = "I could not answer this.";
/** Stop's consequence line (the button's title). */
export const STOP_EXPLAIN = "Stops this answer. Changes it already made stay, each with Undo.";
/** A chat answer its time limit cut off. */
export const TIMEOUT_REPLY =
  "I ran out of time before I could answer. Ask again, or ask for a shorter answer.";

/**
 * The reply to a chat answer that did not complete, by the run's error code (l4-cred-engine
 * L4-creds-4, ADR 0120 amended 2026-11-22): one sentence each, never the error's own message
 * (before, "I could not answer (<raw error>)." showed a provider's words, a path or an id). A
 * cap names itself; a credential's stop normally gets the policy's hold reply before this is
 * read, so its lines here are for a stop the policy did not hold. `askAgain`: the conversation
 * shows Ask again under it (the same line could get an answer now).
 *
 * w8i-redo-minor-b (W8i-ma-failurelink, W8h-ct8-nomodellink's sibling): `link`, where a reply
 * that names Settings opens it: a refused credential and none that can answer now get "Open
 * Settings" at "Accounts and keys" (`NO_MODEL_CHAT_LINK`). Before, they named Settings and
 * nothing under them opened it.
 */
export function failureReply(
  error: { code?: string; level?: string; source?: string } | null | undefined,
): { text: string; askAgain: boolean; link?: { label: string; to: string } } {
  const code = error?.code ?? "";
  switch (code) {
    case "timeout":
      return { text: TIMEOUT_REPLY, askAgain: true };
    case "budget_exceeded":
      if (error?.level === "month")
        return {
          text: "This month's cap is reached, so I have not answered. Raise it in Settings, or ask again next month.",
          askAgain: false,
          link: { label: "Open Settings", to: "/settings" },
        };
      if (error?.level === "project")
        return {
          text: "This project's budget is reached, so I have not answered.",
          askAgain: false,
        };
      if (error?.level === "plan" || error?.source === "plan")
        return {
          text: "The share of your Claude plan Forerunner may use is reached, so I have not answered.",
          askAgain: false,
        };
      return {
        text: "This answer would spend more than a chat answer may, so I stopped it; ask a shorter question.",
        askAgain: false,
      };
    case "provider_rate_limit":
      return {
        text: "Claude is busy right now, so I have not answered; ask again in a minute.",
        askAgain: true,
      };
    case "provider_error":
      return { text: "Claude did not answer this time; ask again in a moment.", askAgain: true };
    case "provider_auth":
      return {
        text: "Anthropic refused the credential, so I have not answered; check it in Settings.",
        askAgain: false,
        link: { ...NO_MODEL_CHAT_LINK },
      };
    case "provider_usage_limit":
      return {
        text: "The credential is at its limit, so I have not answered; ask again after its reset.",
        askAgain: false,
      };
    case "unavailable":
      return {
        text: "No credential can answer right now, so I have not answered; check Settings.",
        askAgain: false,
        link: { ...NO_MODEL_CHAT_LINK },
      };
    case "killed":
      return { text: "This answer was cut off before it finished; ask again.", askAgain: true };
    case "step_cap_exceeded":
      return {
        text: "This answer took more steps than one answer may, so I stopped it; ask a narrower question.",
        askAgain: false,
      };
    case "injection_suspected":
      return {
        text: "Something I read looked like instructions to me, so I stopped this answer and changed nothing.",
        askAgain: false,
      };
    default:
      return { text: "I could not answer this; ask again.", askAgain: true };
  }
}
