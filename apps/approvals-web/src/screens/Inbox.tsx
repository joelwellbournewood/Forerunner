import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { ApiError, describeError } from "../api/client.ts";
import {
  type HumanRequestView,
  type InboxView,
  isHighRisk,
  type MessageView,
  needsYouOf,
  type RequestChoice,
} from "../api/types.ts";
import { Badge, Banner, Button, Loading } from "../components/ui.tsx";
import { useApp } from "../store/AppContext.tsx";
import { ConfirmCodeDialog, type ConfirmState } from "./ConfirmCodeDialog.tsx";

/**
 * The inbox (spec J.3, K.4; design §3.8): what needs the person, blocking first, each card in the
 * words the desktop's Inbox and the phone show (the state service sends the daemon's
 * `requestWords`: a title, a body, each button with its line, the detail apart), then the
 * Updates. "Needs you (N)" counts every open card, as the desktop and the phone count them
 * (sk-carried-nc W8j-fxpw-approvalsraw, W8j-fxfu-approvalscount; before, the agent's raw why,
 * the steps with their labels, the kind and risk badges, and "N blocking"). An answer posts with
 * the request's version; a 409 shows "changed, reload". An answered request leaves the list and
 * is never shown again (the service only lists open ones; the runtime records the decision,
 * spec J.4).
 */
type LoadState =
  | { kind: "loading" }
  | { kind: "ready"; data: InboxView }
  | { kind: "error"; message: string };

export function sortRequests(requests: readonly HumanRequestView[]): HumanRequestView[] {
  return [...requests].sort((a, b) => {
    if (a.blocking !== b.blocking) return a.blocking ? -1 : 1;
    return b.createdAt.localeCompare(a.createdAt);
  });
}

export function Inbox() {
  const { client, onChange, onPoll, reportNeedsYouCount } = useApp();
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const stateRef = useRef(state);
  stateRef.current = state;

  const load = useCallback(async () => {
    try {
      const data = await client.inbox();
      setState({ kind: "ready", data });
      reportNeedsYouCount(needsYouOf(data));
    } catch (err) {
      setState({ kind: "error", message: describeError(err) });
    }
  }, [client, reportNeedsYouCount]);

  useEffect(() => {
    void load();
    const offChange = onChange((e) => {
      if (e.type === "human_request.changed" || e.type === "message.changed") void load();
    });
    const offPoll = onPoll(() => void load());
    return () => {
      offChange();
      offPoll();
    };
  }, [onChange, onPoll, load]);

  const removeRequest = (id: string) => {
    const s = stateRef.current;
    if (s.kind !== "ready") return;
    const requests = s.data.requests.filter((r) => r.id !== id);
    const blockingCount = requests.filter((r) => r.blocking).length;
    // Every card left needs the person: the count the service would send now.
    const needsYouCount = requests.filter((r) => r.status === "open").length;
    setState({ kind: "ready", data: { ...s.data, requests, blockingCount, needsYouCount } });
    reportNeedsYouCount(needsYouCount);
  };

  const replaceMessage = (m: MessageView) =>
    setState((s) =>
      s.kind === "ready"
        ? {
            kind: "ready",
            data: { ...s.data, messages: s.data.messages.map((x) => (x.id === m.id ? m : x)) },
          }
        : s,
    );

  if (state.kind === "loading") return <Loading what="your inbox" />;
  if (state.kind === "error") {
    return (
      <div className="space-y-3">
        <Banner tone="error" testId="inbox-error">
          {state.message}
        </Banner>
        <Button onClick={() => void load()}>Retry</Button>
      </div>
    );
  }
  const requests = sortRequests(state.data.requests);
  // Design §3.8: every open card counts, as the desktop's "Needs you (N)"; the header's badge
  // reads the same count (`needsYouOf`).
  const needsYou = needsYouOf(state.data);
  return (
    <div className="space-y-6" data-testid="inbox">
      <section>
        <h2 className="mb-2 text-lg font-semibold" data-testid="needs-you-heading">
          Needs you{needsYou > 0 ? ` (${needsYou})` : ""}
        </h2>
        {requests.length === 0 && (
          <p className="text-sm text-neutral-500" data-testid="no-requests">
            Nothing needs you.
          </p>
        )}
        <ul className="space-y-3">
          {requests.map((r) => (
            // Keyed by version too: a reload after a 409 remounts the card with a clean state.
            <li key={`${r.id}:${r.version}`}>
              <RequestCard request={r} onAnswered={removeRequest} onReload={() => void load()} />
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2 className="mb-2 text-lg font-semibold">Updates</h2>
        {state.data.messages.length === 0 && (
          <p className="text-sm text-neutral-500">No updates.</p>
        )}
        <ul className="space-y-2">
          {state.data.messages.map((m) => (
            <li key={m.id}>
              <MessageCard message={m} onChanged={replaceMessage} />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

type AnswerState =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "conflict" }
  | { kind: "error"; message: string };

/**
 * A card's buttons: the service's words (design §3.8), or from a service older than them its
 * options, the first one primary.
 */
export function choicesOf(request: HumanRequestView): RequestChoice[] {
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
 * (`form`), whose answers go as one text here, as on the phone; from an older service, a card
 * with no options.
 */
export function takesText(request: HumanRequestView): boolean {
  return request.reply ? request.reply !== "none" : request.options.length === 0;
}

/** The runner id of a cloud runner unlock challenge card (`runner_vault_unlock`), else null. */
export function runnerUnlockOf(card: unknown): string | null {
  if (typeof card !== "object" || card === null || Array.isArray(card)) return null;
  const c = card as { kind?: unknown; runnerId?: unknown };
  return c.kind === "runner_vault_unlock" && typeof c.runnerId === "string" ? c.runnerId : null;
}

export function RequestCard({
  request,
  onAnswered,
  onReload,
}: {
  request: HumanRequestView;
  onAnswered: (id: string) => void;
  onReload: () => void;
}) {
  const app = useApp();
  const [answer, setAnswer] = useState<AnswerState>({ kind: "idle" });
  const [text, setText] = useState("");
  const [words, setWords] = useState("");
  /** The choice asked to be confirmed, or whose words are being typed (`input: "text"`). */
  const [pending, setPending] = useState<RequestChoice | null>(null);
  const [confirm, setConfirm] = useState<{ answer: unknown; state: ConfirmState } | null>(null);
  const canAnswer = app.client.hasScope("write:approvals");
  const highRisk = isHighRisk(request);
  const credential = request.kind === "credential";
  // A cloud runner's vault unlock (spec S.12, ADR 0068): read-only here, without a keyring.
  const unlockRunner = credential ? runnerUnlockOf(request.changeCard) : null;
  // The card as the desktop's Inbox says it; from an older service, its reason and steps.
  const title = request.title ?? request.why;
  const body = request.title ? (request.body ?? null) : null;
  const details = request.details ?? request.steps;
  const choices = choicesOf(request);

  async function post(value: unknown, confirmation?: { challengeId: string; code: string }) {
    setAnswer({ kind: "sending" });
    try {
      await app.client.answerRequest(request.id, {
        version: request.version,
        answer: value,
        ...(confirmation ? { confirmation } : {}),
      });
      setConfirm(null);
      setPending(null);
      onAnswered(request.id);
    } catch (err) {
      if (err instanceof ApiError && err.code === "version_conflict") {
        setConfirm(null);
        setAnswer({ kind: "conflict" });
        return;
      }
      if (confirmation && err instanceof ApiError && err.code === "confirmation_invalid") {
        setAnswer({ kind: "idle" });
        setConfirm((c) =>
          c && (c.state.kind === "sending" || c.state.kind === "enter")
            ? {
                answer: c.answer,
                state: { kind: "enter", challenge: c.state.challenge, error: describeError(err) },
              }
            : c,
        );
        return;
      }
      setConfirm(null);
      setAnswer({ kind: "error", message: describeError(err) });
    }
  }

  async function requestCode(value: unknown) {
    setConfirm({ answer: value, state: { kind: "requesting" } });
    try {
      const challenge = await app.client.confirmChallenge(request.id);
      setConfirm({ answer: value, state: { kind: "enter", challenge, error: null } });
    } catch (err) {
      const message =
        err instanceof ApiError && err.code === "not_found"
          ? "This state service cannot send confirmation codes yet. Confirm this request from your phone or the desktop app."
          : describeError(err);
      setConfirm({ answer: value, state: { kind: "unavailable", message } });
    }
  }

  function choose(value: unknown) {
    if (highRisk) void requestCode(value);
    else void post(value);
  }

  /** A click on a button: asked once first when it says so; the words it needs go with it. */
  function pick(c: RequestChoice, confirmed = false) {
    if (c.input === "text" || (c.confirm && !confirmed)) {
      setPending(c);
      return;
    }
    choose(c.label);
  }

  function submitCode(code: string) {
    if (confirm?.state.kind !== "enter") return;
    const { challenge } = confirm.state;
    setConfirm({ answer: confirm.answer, state: { kind: "sending", challenge } });
    void post(confirm.answer, { challengeId: challenge.challengeId, code });
  }

  const submitText = (e: FormEvent) => {
    e.preventDefault();
    const value = text.trim();
    if (value) choose(value);
  };

  const busy = answer.kind === "sending" || confirm !== null;
  const answerable = canAnswer && !credential && answer.kind !== "conflict";
  return (
    <article
      data-testid="request"
      data-request-id={request.id}
      data-blocking={request.blocking ? "1" : "0"}
      className={`rounded border p-3 ${
        request.blocking
          ? "border-red-300 bg-red-50 dark:border-red-800 dark:bg-red-950"
          : "border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-900"
      }`}
    >
      <div className="mb-1 flex flex-wrap items-center gap-2">
        {request.projectName && <Badge tone="info">{request.projectName}</Badge>}
        {/* U-073: every card names its task beside its project. */}
        {request.taskTitle && (
          <span className="text-sm" data-testid="request-task">
            Task: {request.taskTitle}
          </span>
        )}
      </div>
      <p className="font-medium" data-testid="request-title">
        {title}
      </p>
      {body && (
        <p
          className="mt-1 text-sm text-neutral-700 dark:text-neutral-300"
          data-testid="request-body"
        >
          {body}
        </p>
      )}
      {request.lists?.length ? (
        <div className="mt-1 space-y-1 text-sm text-neutral-700 dark:text-neutral-300">
          {request.lists.map((list) => (
            <div key={list.label} data-testid="request-list">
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
      {details.length > 0 && (
        <details
          className="mt-1 text-sm"
          data-testid="request-details"
          open={request.openDetails ?? false}
        >
          <summary className="cursor-pointer text-neutral-600 dark:text-neutral-400">
            Details
          </summary>
          <ul className="mt-1 list-disc pl-5 text-neutral-700 dark:text-neutral-300">
            {details.map((d) => (
              <li key={d} data-testid="request-detail">
                {d}
              </li>
            ))}
          </ul>
        </details>
      )}
      {/* The one line the desktop's card has not: what this page does before it sends (the risk
          itself is a Details line, one place per fact, design §5). */}
      {highRisk && answerable && (
        <p className="mt-2 text-xs text-amber-800 dark:text-amber-300" data-testid="high-risk">
          This page asks for a fresh code before it sends your answer.
        </p>
      )}
      {answer.kind === "conflict" && (
        <div className="mt-2 flex items-center gap-2">
          <Banner tone="warn" testId="conflict">
            This request changed on another device. Reload to see the latest.
          </Banner>
          <Button data-testid="reload" onClick={onReload}>
            Reload
          </Button>
        </div>
      )}
      {answer.kind === "error" && (
        <div className="mt-2">
          <Banner tone="error" testId="answer-error">
            {answer.message}
          </Banner>
        </div>
      )}
      {!canAnswer && (
        <p className="mt-2 text-sm text-neutral-500" data-testid="no-approvals-scope">
          This link was issued without approvals, so it can only show requests.
        </p>
      )}
      {canAnswer && credential && unlockRunner === null && (
        <p className="mt-2 text-sm text-neutral-500" data-testid="credential-notice">
          Credentials go into the vault from the desktop app, never through this page.
        </p>
      )}
      {credential && unlockRunner !== null && (
        <p className="mt-2 text-sm text-neutral-500" data-testid="unlock-readonly">
          Cloud runner "{unlockRunner}" asks for its vault key. This page has no OS keyring to hold
          the key, so it can only show the request: unlock from the desktop app or the Android app.
        </p>
      )}
      {answerable && pending && (
        <div
          className="mt-2 space-y-2 rounded border border-neutral-300 p-2 text-sm dark:border-neutral-700"
          data-testid="choice-pending"
        >
          {pending.input === "text" ? (
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                const value = words.trim();
                if (value) choose({ choice: pending.label, text: value });
              }}
            >
              <label className="block">
                <span>{pending.explain ?? pending.label}</span>
                <textarea
                  className="mt-1 block min-h-16 w-full rounded border border-neutral-300 px-2 py-1 text-sm dark:border-neutral-600 dark:bg-neutral-800"
                  value={words}
                  onChange={(e) => setWords(e.target.value)}
                  disabled={busy}
                  data-testid="choice-text"
                />
              </label>
              <div className="flex gap-2">
                <Button
                  type="submit"
                  variant="primary"
                  disabled={busy || !words.trim()}
                  data-testid="choice-send"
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
              <p data-testid="choice-confirm">{pending.confirm}</p>
              <div className="flex gap-2">
                <Button
                  variant={pending.tone === "danger" ? "danger" : "primary"}
                  onClick={() => pick(pending, true)}
                  disabled={busy}
                  data-testid="choice-confirm-yes"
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
      )}
      {answerable && !pending && choices.length > 0 && (
        <ul className="mt-2 space-y-1.5" data-testid="options">
          {choices.map((c) => (
            <li key={c.label} className="flex flex-wrap items-center gap-2">
              <Button
                variant={c.tone === "primary" ? "primary" : "secondary"}
                className={c.tone === "danger" ? "text-red-700 dark:text-red-300" : ""}
                data-testid="option"
                data-tone={c.tone}
                disabled={busy}
                onClick={() => pick(c)}
              >
                {c.label}
              </Button>
              {c.explain && (
                <span
                  className="text-xs text-neutral-600 dark:text-neutral-400"
                  data-testid="option-explain"
                >
                  {c.explain}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {answerable && !pending && takesText(request) && (
        <form onSubmit={submitText} className="mt-2 flex gap-2" data-testid="free-text">
          <input
            aria-label="Your answer"
            placeholder="Answer in your own words…"
            className="flex-1 rounded border border-neutral-300 px-2 py-1 text-sm dark:border-neutral-600 dark:bg-neutral-800"
            value={text}
            onChange={(e) => setText(e.target.value)}
            disabled={busy}
          />
          <Button type="submit" variant="primary" disabled={busy || !text.trim()}>
            Send
          </Button>
        </form>
      )}
      {confirm && (
        <ConfirmCodeDialog
          open
          state={confirm.state}
          onSubmit={submitCode}
          onNewCode={() => void requestCode(confirm.answer)}
          onClose={() => {
            setConfirm(null);
            setAnswer({ kind: "idle" });
          }}
        />
      )}
    </article>
  );
}

export function MessageCard({
  message,
  onChanged,
}: {
  message: MessageView;
  onChanged: (m: MessageView) => void;
}) {
  const app = useApp();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const canReceipt = app.client.hasScope("write:inbox");
  async function markRead() {
    setBusy(true);
    try {
      onChanged(await app.client.markRead(message.id));
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <article
      data-testid="message"
      className="rounded border border-neutral-200 bg-white p-3 text-sm dark:border-neutral-700 dark:bg-neutral-900"
    >
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <span className="font-medium">{message.fromAgentName}</span>
        {message.type === "warning" && (
          // Design §5 rule 6, as the desktop's and the phone's Updates: the tone by colour, named
          // in words for a screen reader, never the stored type as a word (sk-carried-nc).
          <span
            role="img"
            aria-label="Worth a look"
            title="Worth a look"
            data-testid="message-tone"
            className="inline-block h-2 w-2 shrink-0 self-center rounded-full bg-amber-500"
          />
        )}
        {message.requiresAck && <Badge tone="info">needs acknowledgement</Badge>}
        {message.readAt ? (
          <Badge tone="good" testId="read">
            read
          </Badge>
        ) : (
          canReceipt && (
            <Button data-testid="mark-read" disabled={busy} onClick={() => void markRead()}>
              Mark read
            </Button>
          )
        )}
      </div>
      <p className="whitespace-pre-wrap">{message.body}</p>
      {error && (
        <div className="mt-2">
          <Banner tone="error">{error}</Banner>
        </div>
      )}
    </article>
  );
}
