import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { lookupFallback } from "../api/fallback";
import { getPublicTag, runPublicTag, takePreloaded, type FetchLike, type GetResult } from "../api/gateway";
import { isTagId, isTagKey, newIdempotencyKey, safeUrl } from "../parse";
import type { NoteParams, PublicTag } from "../types";
import { describeAction, destination } from "./describe";

/**
 * The runner: one tag, one big Run button. Nothing runs on load; one tap sends
 * at most one request (with an Idempotency-Key). open_url and note run in the
 * browser inside the tap (Safari needs the gesture for app links); the count is
 * sent alongside. log waits for the gateway's answer.
 *
 * When the gateway is down, open-link and note tags still work from the static
 * backup copy (if the host passed one); the tap just isn't counted.
 */

export type RunnerState =
  | { kind: "loading" }
  | { kind: "ready"; tag: PublicTag; offline: boolean }
  | { kind: "running"; tag: PublicTag; offline: boolean }
  | { kind: "done"; tag: PublicTag; offline: boolean; message: string; note?: NoteParams }
  | { kind: "failed"; tag: PublicTag; offline: boolean; message: string; retryKey: string | null }
  | { kind: "unavailable" }
  | { kind: "unreachable"; busy: boolean };

export interface RunnerProps {
  tagId: string;
  /** From the host (the link's ?k=). Never rendered. */
  tagKey: string | null;
  apiBase: string;
  fallbackUrl?: string | null;
  fetch?: FetchLike;
  /** Navigates the page (open_url). Default location.assign. */
  navigate?: (url: string) => void;
  onReady?: (detail: { ms: number; state: RunnerState["kind"] }) => void;
  onRun?: (detail: { ok: boolean; ms: number }) => void;
  onTitle?: (title: string) => void;
}

/** How long an https open_url waits for its count to be sent before navigating. */
export const OPEN_WAIT_MS = 800;

const defaultNavigate = (url: string) => window.location.assign(url);

export function Runner({
  tagId,
  tagKey,
  apiBase,
  fallbackUrl = null,
  fetch: f = globalThis.fetch?.bind(globalThis),
  navigate = defaultNavigate,
  onReady,
  onRun,
  onTitle,
}: RunnerProps) {
  const [state, setState] = useState<RunnerState>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const started = useRef(performance.now());
  const alive = useRef(true);
  const busy = useRef(false);
  const reported = useRef(false);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // Load the tag (reads only).
  useEffect(() => {
    const abort = new AbortController();
    let cancelled = false;
    const settle = (next: RunnerState) => {
      if (cancelled) return;
      setState(next);
      if (!reported.current) {
        reported.current = true;
        onReady?.({ ms: Math.round(performance.now() - started.current), state: next.kind });
      }
      if (next.kind === "ready") onTitle?.(next.tag.name);
    };
    if (!isTagId(tagId) || !tagKey || !isTagKey(tagKey)) {
      settle({ kind: "unavailable" });
      return;
    }
    void (async () => {
      const read: Promise<GetResult> =
        (attempt === 0 && takePreloaded(apiBase, tagId, tagKey)) ||
        getPublicTag(apiBase, tagId, tagKey, { fetch: f, signal: abort.signal });
      const res = await read;
      if (cancelled) return;
      if (res.kind === "ok") return settle({ kind: "ready", tag: res.tag, offline: false });
      if (res.kind === "unavailable") return settle({ kind: "unavailable" });
      if (res.kind === "down" && fallbackUrl) {
        const copy = await lookupFallback(fallbackUrl, tagId, tagKey, { fetch: f });
        if (cancelled) return;
        if (copy) return settle({ kind: "ready", tag: copy, offline: true });
      }
      settle({ kind: "unreachable", busy: false });
    })();
    return () => {
      cancelled = true;
      abort.abort();
    };
    // onReady/onTitle are host callbacks; a new identity must not reload the tag
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tagId, tagKey, apiBase, fallbackUrl, attempt]);

  const retryLoad = useCallback(() => {
    setState({ kind: "unreachable", busy: true });
    setAttempt((n) => n + 1);
  }, []);

  // One tap. Synchronous up to the navigation, so Safari keeps the gesture.
  const run = () => {
    if (busy.current) return;
    if (state.kind !== "ready" && state.kind !== "done" && state.kind !== "failed") return;
    if (!tagKey) return;
    const { tag, offline } = state;
    const idem = state.kind === "failed" && state.retryKey ? state.retryKey : newIdempotencyKey();
    const t0 = performance.now();
    const ms = () => Math.round(performance.now() - t0);
    const action = tag.action;

    if (action.type === "open_url") {
      const url = safeUrl(action.params.url);
      if (!url) {
        setState({ kind: "unavailable" });
        return;
      }
      setState({ kind: "done", tag, offline, message: `Opening ${destination(url)}…` });
      onRun?.({ ok: true, ms: 0 });
      if (offline) {
        navigate(url);
        return;
      }
      const count = runPublicTag(apiBase, tag.id, tagKey, idem, { fetch: f, keepalive: true });
      if (url.startsWith("https:")) {
        // Give the count a moment; a plain https navigation doesn't need the gesture.
        busy.current = true;
        void Promise.race([count, new Promise((r) => setTimeout(r, OPEN_WAIT_MS))]).then(() => {
          busy.current = false;
          navigate(url);
        });
      } else {
        navigate(url);
      }
      return;
    }

    if (action.type === "note") {
      setState({
        kind: "done",
        tag,
        offline,
        message: offline ? "Shown from the saved copy." : "",
        note: action.params,
      });
      onRun?.({ ok: true, ms: 0 });
      if (!offline) void runPublicTag(apiBase, tag.id, tagKey, idem, { fetch: f, keepalive: true });
      return;
    }

    // log: the count is the action, so wait for the answer.
    if (offline) {
      setState({ kind: "failed", tag, offline, message: "Taps can't be counted right now.", retryKey: null });
      return;
    }
    busy.current = true;
    setState({ kind: "running", tag, offline });
    void runPublicTag(apiBase, tag.id, tagKey, idem, { fetch: f }).then((out) => {
      busy.current = false;
      if (!alive.current) return;
      onRun?.({ ok: out.kind === "ok", ms: ms() });
      if (out.kind === "ok") {
        setState({ kind: "done", tag, offline, message: out.message || "Logged." });
      } else if (out.kind === "unavailable") {
        setState({ kind: "unavailable" });
      } else if (out.kind === "rate_limited") {
        setState({
          kind: "failed",
          tag,
          offline,
          message: `Too many taps right now. Try again in ${wait(out.retryAfter)}.`,
          retryKey: idem,
        });
      } else if (out.kind === "busy") {
        setState({
          kind: "failed",
          tag,
          offline,
          message: `The server is busy. Try again in ${wait(out.retryAfter)}.`,
          retryKey: idem,
        });
      } else if (out.kind === "down") {
        setState({ kind: "failed", tag, offline, message: "Couldn't reach the server.", retryKey: idem });
      } else {
        setState({
          kind: "failed",
          tag,
          offline,
          message: out.message || "It didn't go through.",
          retryKey: null,
        });
      }
    });
  };

  return <RunnerView state={state} onRun={run} onRetry={retryLoad} />;
}

/** The Run button's words (contract, "Runner flow"): the label for open_url, "Show" for note, "Log" for log. */
export function runLabel(tag: PublicTag): string {
  const a = tag.action;
  if (a.type === "open_url") return a.params.label || "Open";
  return a.type === "note" ? "Show" : "Log";
}

function wait(seconds: number): string {
  if (seconds < 60) return `${seconds} second${seconds === 1 ? "" : "s"}`;
  const minutes = Math.ceil(seconds / 60);
  return `${minutes} minute${minutes === 1 ? "" : "s"}`;
}

// ------------------------------------------------------------------ view

export function RunnerView({
  state,
  onRun,
  onRetry,
}: {
  state: RunnerState;
  onRun: () => void;
  onRetry: () => void;
}) {
  if (state.kind === "loading") {
    return (
      <div class="r" data-state="loading" aria-busy="true">
        <span class="vh" role="status">
          Loading the tag…
        </span>
        <div class="r__body" aria-hidden="true">
          <div class="sk sk--eyebrow" />
          <div class="sk sk--name" />
          <div class="sk sk--line" />
        </div>
        <div class="r__actions" aria-hidden="true">
          <div class="sk sk--button" />
        </div>
      </div>
    );
  }

  if (state.kind === "unavailable") {
    return (
      <div class="r" data-state="unavailable">
        <div class="r__body">
          <p class="r__eyebrow">NFC tag</p>
          <h1 class="r__name r__name--quiet">This tag isn't available.</h1>
          <p class="r__detail">If someone gave it to you, ask them for a new one.</p>
        </div>
      </div>
    );
  }

  if (state.kind === "unreachable") {
    return (
      <div class="r" data-state="unreachable">
        <div class="r__body">
          <p class="r__eyebrow">NFC tag</p>
          <h1 class="r__name r__name--quiet">This tag can't be reached right now.</h1>
          <p class="r__detail">Try again in a little while.</p>
        </div>
        <div class="r__actions">
          <button type="button" class="btn btn--secondary btn--big" onClick={onRetry} disabled={state.busy}>
            {state.busy ? "Trying…" : "Try again"}
          </button>
        </div>
      </div>
    );
  }

  const { tag, offline } = state;
  const words = describeAction(tag.action);
  const running = state.kind === "running";
  const label = state.kind === "running" ? "Logging…" : state.kind === "failed" ? "Try again" : runLabel(tag);

  return (
    <div class="r" data-state={state.kind}>
      <div class="r__body">
        <p class="r__eyebrow">NFC tag</p>
        <h1 class="r__name">{tag.name}</h1>
        {tag.action.type !== "open_url" && words.title !== tag.name && <p class="r__what">{words.title}</p>}
        <p class="r__detail">{words.detail}</p>
        {offline && (
          <p class="r__offline">The server is offline, so this is a saved copy. This tap isn't counted.</p>
        )}
        <div class="r__result" role="status" aria-live="polite">
          {state.kind === "done" && (
            <div class="res res--ok">
              <StatusIcon ok />
              <div>
                <p class="res__title">Done</p>
                {state.message && <p class="res__msg">{state.message}</p>}
              </div>
            </div>
          )}
          {state.kind === "failed" && (
            <div class="res res--bad">
              <StatusIcon ok={false} />
              <div>
                <p class="res__title">Didn't work</p>
                <p class="res__msg">{state.message}</p>
              </div>
            </div>
          )}
        </div>
        {state.kind === "done" && state.note && <Note note={state.note} />}
      </div>
      <div class="r__actions">
        <button
          type="button"
          class={`btn btn--big ${state.kind === "done" ? "btn--secondary" : "btn--primary"}`}
          onClick={onRun}
          disabled={running}
          aria-busy={running ? "true" : undefined}
          data-run=""
        >
          {running && <span class="spin" aria-hidden="true" />}
          {label}
        </button>
      </div>
    </div>
  );
}

function Note({ note }: { note: NoteParams }) {
  return (
    <section class="note" aria-label={note.title || "Note"}>
      {note.title && <h2 class="note__title">{note.title}</h2>}
      {note.text && (
        <div class="note__text">
          {note.text.split(/\n{2,}/).map((para, i) => (
            <p key={i}>{para}</p>
          ))}
        </div>
      )}
      {note.items && note.items.length > 0 && (
        <ul class="note__items">
          {note.items.map((item, i) => (
            <li key={i}>{item}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

function StatusIcon({ ok }: { ok: boolean }) {
  return (
    <svg class="res__icon" viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="9.25" fill="none" stroke="currentColor" stroke-width="1.75" />
      {ok ? (
        <path
          d="M7.5 12.5l3 3 6-6.5"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      ) : (
        <path
          d="M12 7.5v5.5M12 16.2v.3"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
        />
      )}
    </svg>
  );
}
