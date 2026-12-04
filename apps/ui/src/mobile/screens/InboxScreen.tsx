import { useState } from "react";
import {
  describeStateError,
  type HumanRequestView,
  type MessageView,
} from "../../api/state-client.ts";
import { UnlockCard } from "../../components/UnlockCard.tsx";
import {
  Badge,
  Button,
  EmptyState,
  ErrorBanner,
  INPUT_CLASS,
  Loading,
} from "../../components/ui.tsx";
import { inAppText } from "../../lib/plain-words.ts";
import { unlockChallengeOf } from "../../lib/runner-unlock.ts";
import { relativeTime } from "../../lib/time.ts";
import { renderCard } from "../change-card.ts";
import { sortMessages, sortRequests } from "../inbox-sort.ts";
import { MobileController, useMobileController, useMobileState } from "../store.tsx";

/**
 * Inbox on the phone (spec K.4, J.3, R.5; design §3.8): what needs the person, as the desktop's
 * Inbox says it, and the Updates. A card shows the words the state service sends (the daemon's
 * `requestWords`: its title, body, buttons each with a line of what happens, details), never the
 * agent's raw `why`, its step labels or the risk and kind (w8j-plain-words, W8i-mb-phoneraw); a
 * high-risk request says it needs biometrics and the answer is sent only after the prompt
 * succeeded (the flag travels inside the signature). A cloud runner unlock (spec S.12, ADR 0068)
 * renders as the unlock card; inside the window this phone set, the next challenge is answered
 * without a choice (the fingerprint still) by `MobileShell`, on every screen.
 */
export function InboxScreen() {
  const controller = useMobileController();
  const inbox = useMobileState((s) => s.inbox);
  const stage = useMobileState((s) => s.stage);

  if (stage !== "paired") return null;
  if (!inbox) return <Loading what="inbox" />;
  const requests = sortRequests(inbox.requests.filter((r) => r.status === "open"));
  const messages = sortMessages(inbox.messages);
  // Design §3.8: every open card counts, as the desktop's "Needs you (N)".
  const needsYou = inbox.needsYouCount ?? requests.length;

  return (
    <section aria-labelledby="m-inbox-title" className="space-y-3">
      <div className="flex items-center gap-2">
        <h1 id="m-inbox-title" className="text-xl font-semibold">
          Inbox
        </h1>
        <Button variant="ghost" className="ml-auto" onClick={() => void controller.loadInbox()}>
          Refresh
        </Button>
      </div>
      <h2 className="font-semibold" data-testid="m-needs-you-heading">
        Needs you{needsYou > 0 ? ` (${needsYou})` : ""}
      </h2>
      {requests.length === 0 ? (
        <EmptyState testId="m-no-requests">Nothing needs you.</EmptyState>
      ) : null}
      <ol className="space-y-3" data-testid="m-request-list">
        {requests.map((r) => (
          <RequestCard key={r.id} request={r} />
        ))}
      </ol>
      <h2 className="font-semibold">Updates</h2>
      {messages.length === 0 ? <EmptyState>No updates.</EmptyState> : null}
      <ol className="space-y-2">
        {messages.map((m) => (
          <MessageRow key={m.id} message={m} />
        ))}
      </ol>
    </section>
  );
}

type Choice = NonNullable<HumanRequestView["choices"]>[number];

/** A card's buttons: the service's words (design §3.8), or its options from an older service. */
function choicesOf(request: HumanRequestView): Choice[] {
  if (request.choices) return request.choices;
  return request.options.map((label, i) => ({
    label,
    explain: null,
    tone: i === 0 ? ("primary" as const) : ("secondary" as const),
    confirm: null,
    input: null,
  }));
}

/**
 * Whether a card takes an answer in the person's own words: `text`, and the questions card
 * (`form`), whose answer is the person's words in one text on the phone; an older service: every
 * card did.
 */
function takesText(request: HumanRequestView): boolean {
  return request.reply ? request.reply !== "none" : true;
}

function RequestCard({ request }: { request: HumanRequestView }) {
  const controller = useMobileController();
  const [text, setText] = useState("");
  const [words, setWords] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [queued, setQueued] = useState(false);
  /** The choice asked to be confirmed, or whose words are being typed (`input: "text"`). */
  const [pending, setPending] = useState<Choice | null>(null);
  const high = MobileController.isHighRisk(request);
  const card = request.changeCard;
  const challenge = unlockChallengeOf(request);
  const windowUntil = useMobileState((s) => s.unlockWindowUntil);
  const choices = challenge ? [] : choicesOf(request);
  const title = request.title ?? request.why;
  const body = request.title ? request.body : null;
  const details = request.details ?? request.steps.map(inAppText);

  const send = async (value: unknown) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await controller.answerRequest(request, value);
      setQueued(r.queued);
      setPending(null);
    } catch (e) {
      setError(describeStateError(e));
    } finally {
      setBusy(false);
    }
  };
  /** A click on a choice: asked once first when it says so; the words it needs go with it. */
  const choose = (c: Choice, confirmed = false) => {
    if (c.input === "text" || (c.confirm && !confirmed)) {
      setPending(c);
      return;
    }
    void send(c.label);
  };

  return (
    <li
      className={`rounded border p-3 ${
        request.blocking
          ? "border-red-300 bg-red-50/40 dark:border-red-800 dark:bg-red-950/20"
          : "border-neutral-200 dark:border-neutral-800"
      }`}
      data-testid="m-request"
      data-blocking={request.blocking ? "true" : "false"}
      data-request-id={request.id}
      data-risk={request.risk}
    >
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {request.projectName ? <Badge tone="info">{request.projectName}</Badge> : null}
        <span className="ml-auto text-xs text-neutral-500">{relativeTime(request.createdAt)}</span>
      </div>
      {/* U-073: every card names its task beside its project. */}
      {request.taskTitle ? (
        <p
          className="mt-1 text-sm text-neutral-700 dark:text-neutral-300"
          data-testid="m-request-task"
        >
          Task: {request.taskTitle}
        </p>
      ) : null}
      <p className="mt-2 font-medium" data-testid="m-request-title">
        {title}
      </p>
      {body ? (
        <p
          className="mt-1 text-sm text-neutral-700 dark:text-neutral-300"
          data-testid="m-request-body"
        >
          {body}
        </p>
      ) : null}
      {request.lists?.length ? (
        <div className="mt-1 space-y-1 text-sm text-neutral-700 dark:text-neutral-300">
          {request.lists.map((list) => (
            <div key={list.label} data-testid="m-request-list-words">
              <p className="text-xs font-medium text-neutral-500">{list.label}</p>
              <ul className="list-disc pl-5">
                {list.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : null}
      {challenge ? (
        <UnlockCard
          request={request}
          card={challenge}
          bridge={controller.runnerKeys}
          windowUntil={windowUntil}
          now={controller.env.now}
          onSend={(prepared) => controller.answerUnlock(request, prepared)}
          testIdPrefix="m-"
        />
      ) : null}
      {!challenge &&
      card &&
      typeof card === "object" &&
      !Array.isArray(card) &&
      isCardLike(card) ? (
        <pre
          className="mt-2 overflow-auto whitespace-pre-wrap rounded bg-neutral-100 p-2 text-xs dark:bg-neutral-900"
          data-testid="m-request-card"
        >
          {renderCard(card)}
        </pre>
      ) : null}
      {details.length > 0 ? (
        <details
          className="mt-1 text-sm"
          data-testid="m-request-details"
          open={request.openDetails}
        >
          <summary className="cursor-pointer text-neutral-600 dark:text-neutral-400">
            Details
          </summary>
          <ul className="mt-1 list-disc pl-5 text-neutral-700 dark:text-neutral-300">
            {details.map((s) => (
              <li key={s} data-testid="m-request-detail">
                {s}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {high ? (
        <p className="mt-2 text-xs text-amber-800 dark:text-amber-300" data-testid="m-request-high">
          High risk: answering asks for your fingerprint or face first.
        </p>
      ) : null}
      {pending ? (
        <div
          className="mt-2 space-y-2 rounded border border-neutral-300 p-2 text-sm dark:border-neutral-700"
          data-testid="m-choice-pending"
        >
          {pending.input === "text" ? (
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (words.trim()) void send({ choice: pending.label, text: words.trim() });
              }}
            >
              <label className="block">
                <span>{pending.explain ?? pending.label}</span>
                <textarea
                  className={`${INPUT_CLASS} mt-1 min-h-16`}
                  value={words}
                  onChange={(e) => setWords(e.target.value)}
                  data-testid="m-choice-text"
                />
              </label>
              <div className="flex gap-2">
                <Button
                  type="submit"
                  variant="primary"
                  disabled={busy || !words.trim()}
                  data-testid="m-choice-send"
                >
                  Send
                </Button>
                <Button onClick={() => setPending(null)} disabled={busy}>
                  Back
                </Button>
              </div>
            </form>
          ) : (
            <>
              <p data-testid="m-choice-confirm">{pending.confirm}</p>
              <div className="flex gap-2">
                <Button
                  variant={pending.tone === "danger" ? "danger" : "primary"}
                  onClick={() => choose(pending, true)}
                  disabled={busy}
                  data-testid="m-choice-confirm-yes"
                >
                  {`Yes, ${pending.label.charAt(0).toLowerCase()}${pending.label.slice(1)}`}
                </Button>
                <Button onClick={() => setPending(null)} disabled={busy}>
                  Back
                </Button>
              </div>
            </>
          )}
        </div>
      ) : null}
      {!pending && choices.length > 0 ? (
        <ul className="mt-2 space-y-1.5" data-testid="m-options">
          {choices.map((c) => (
            <li key={c.label} className="flex flex-wrap items-center gap-2">
              <Button
                variant={c.tone === "primary" ? "primary" : "secondary"}
                className={c.tone === "danger" ? "text-red-700 dark:text-red-300" : ""}
                onClick={() => choose(c)}
                disabled={busy}
                data-testid="m-option"
                data-tone={c.tone}
              >
                {c.label}
              </Button>
              {c.explain ? (
                <span
                  className="text-xs text-neutral-600 dark:text-neutral-400"
                  data-testid="m-option-explain"
                >
                  {c.explain}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {!challenge && !pending && takesText(request) ? (
        <form
          className="mt-2 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) void send(text.trim());
          }}
        >
          <input
            className={INPUT_CLASS}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Answer in your own words…"
            aria-label="Your answer"
            data-testid="m-free-text"
          />
          <Button type="submit" disabled={busy || !text.trim()} data-testid="m-send-free-text">
            Send
          </Button>
        </form>
      ) : null}
      {queued ? (
        <p className="mt-2 text-xs text-neutral-500" data-testid="m-answer-queued">
          Queued; sent when the phone reconnects.
        </p>
      ) : null}
      {error ? (
        <div className="mt-2">
          <ErrorBanner message={error} testId="m-request-error" />
        </div>
      ) : null}
    </li>
  );
}

function isCardLike(value: object): value is Parameters<typeof renderCard>[0] {
  const c = value as Record<string, unknown>;
  return (
    typeof c.what === "string" &&
    typeof c.oldValue === "string" &&
    typeof c.newValue === "string" &&
    typeof c.scopeLabel === "string" &&
    typeof c.duration === "string" &&
    !!c.impact &&
    typeof c.undoHint === "string"
  );
}

function MessageRow({ message }: { message: MessageView }) {
  const controller = useMobileController();
  const [error, setError] = useState<string | null>(null);
  return (
    <li
      className={`rounded border p-3 text-sm ${
        message.readAt
          ? "border-neutral-200 text-neutral-600 dark:border-neutral-800 dark:text-neutral-400"
          : "border-blue-300 dark:border-blue-800"
      }`}
      data-testid="m-message"
      data-read={message.readAt ? "true" : "false"}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{message.fromAgentName}</span>
        {message.type === "warning" ? (
          // Design §5 rule 6, as the desktop's Updates: the tone by colour, named in words for a
          // screen reader, never the stored type as a word.
          <span
            role="img"
            aria-label="Worth a look"
            title="Worth a look"
            data-testid="m-message-tone"
            className="inline-block h-2 w-2 shrink-0 self-center rounded-full bg-amber-500"
          />
        ) : null}
        {message.requiresAck ? <Badge tone="warn">needs acknowledgement</Badge> : null}
        <span className="text-xs text-neutral-500">{relativeTime(message.createdAt)}</span>
        {message.readAt ? null : (
          <Button
            variant="ghost"
            className="ml-auto"
            onClick={() =>
              void controller.markRead(message).catch((e) => setError(describeStateError(e)))
            }
            data-testid="m-mark-read"
          >
            Mark read
          </Button>
        )}
      </div>
      <p className="mt-1 whitespace-pre-wrap">{message.body}</p>
      {error ? <ErrorBanner message={error} /> : null}
    </li>
  );
}
