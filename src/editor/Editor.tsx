import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { safeUrl } from "../parse";
import { describeAction, TYPE_LABEL } from "../runner/describe";
import type { Action, ActionType, Run, Tag } from "../types";
import { EditorApi, explain, maskLink, type BackupStatus } from "./api";
import css from "./editor.css?inline";

/**
 * The editor (private build only): list tags, make one, see its public link
 * (key masked) with Copy, write it with NFC Tools, rotate the key, switch it
 * off, see taps and history. v1 tags are always public: a new tag gets its
 * public link straight away.
 */

export const editorCss = css;

type View =
  | { kind: "list" }
  | { kind: "new" }
  | { kind: "detail"; id: string; fresh?: boolean }
  | { kind: "edit"; id: string };

export interface EditorProps {
  apiBase: string;
  sessionUrl: string;
  initialTagId?: string | null;
  fetch?: typeof fetch;
  onReady?: () => void;
}

export function Editor({ apiBase, sessionUrl, initialTagId, fetch: f, onReady }: EditorProps) {
  const api = useMemo(
    () => new EditorApi(apiBase, sessionUrl, f ?? fetch.bind(globalThis)),
    [apiBase, sessionUrl, f],
  );
  const [tags, setTags] = useState<Tag[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [backup, setBackup] = useState<BackupStatus | null>(null);
  const [view, setView] = useState<View>(
    initialTagId ? { kind: "detail", id: initialTagId } : { kind: "list" },
  );
  const ready = useRef(false);

  const reload = async () => {
    setLoadError(null);
    void api.status().then(setBackup);
    try {
      setTags(await api.listTags());
    } catch (err) {
      setLoadError(explain(err).message);
    }
    if (!ready.current) {
      ready.current = true;
      onReady?.();
    }
  };

  useEffect(() => {
    void reload();
  }, [api]);

  const upsert = (tag: Tag) =>
    setTags((list) => {
      const rest = (list ?? []).filter((t) => t.id !== tag.id);
      return [...rest, tag].sort((a, b) => a.name.localeCompare(b.name));
    });

  if (view.kind === "new") {
    return (
      <TagForm
        api={api}
        onCancel={() => setView({ kind: "list" })}
        onSaved={(tag) => {
          upsert(tag);
          setView({ kind: "detail", id: tag.id, fresh: true });
        }}
      />
    );
  }

  if (view.kind === "edit") {
    const tag = tags?.find((t) => t.id === view.id);
    if (tag) {
      return (
        <TagForm
          api={api}
          tag={tag}
          onCancel={() => setView({ kind: "detail", id: tag.id })}
          onSaved={(saved) => {
            upsert(saved);
            setView({ kind: "detail", id: saved.id });
          }}
        />
      );
    }
  }

  if (view.kind === "detail" || view.kind === "edit") {
    return (
      <TagDetail
        api={api}
        id={view.id}
        fresh={view.kind === "detail" && view.fresh === true}
        cached={tags?.find((t) => t.id === view.id) ?? null}
        onBack={() => setView({ kind: "list" })}
        onEdit={() => setView({ kind: "edit", id: view.id })}
        onChanged={upsert}
        onDeleted={(id) => {
          setTags((list) => (list ?? []).filter((t) => t.id !== id));
          setView({ kind: "list" });
        }}
      />
    );
  }

  return (
    <div class="ed">
      <div class="ed__head">
        <h2 class="ed__title">Tags</h2>
        <button type="button" class="ui-button ui-button--primary" onClick={() => setView({ kind: "new" })}>
          New tag
        </button>
      </div>
      {loadError && (
        <div class="ui-notice" role="alert">
          <p>{loadError}</p>
          <button type="button" class="ui-button ui-button--secondary" onClick={() => void reload()}>
            Retry
          </button>
        </div>
      )}
      {!loadError && tags === null && (
        <p class="ed__muted" role="status">
          Loading tags…
        </p>
      )}
      {tags && tags.length === 0 && (
        <p class="ed__muted">
          No tags yet. Make one, then write its link to an NFC sticker. Anyone who taps it can run it, no
          Tailscale needed.
        </p>
      )}
      {tags && tags.length > 0 && (
        <ul class="ui-list ui-list--ruled" aria-label="Tags">
          {tags.map((tag) => (
            <li key={tag.id} class="ui-listrow">
              <button
                type="button"
                class="ui-listrow__link ui-listrow__link--no-mark"
                onClick={() => setView({ kind: "detail", id: tag.id })}
              >
                <span class="ui-listrow__text">
                  <span class="ui-listrow__title">{tag.name}</span>
                  <span class="ui-listrow__desc">
                    {TYPE_LABEL[tag.action.type]} · <span class="num">{taps(tag)}</span>
                  </span>
                </span>
                <span class="ui-listrow__end">
                  {!tag.enabled && <span class="ui-badge ui-badge--sm ui-badge--warn">Off</span>}
                  <span class="ui-listrow__arrow" aria-hidden="true">
                    ›
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {backup && <p class="ed__muted ed__small">{backupWords(backup)}</p>}
    </div>
  );
}

function backupWords(b: BackupStatus): string {
  if (!b.configured) return "Offline copy: not set up on the server yet, so tags need the server to work.";
  if (b.failed) return "Offline copy: the last publish failed. It retries on the next change.";
  if (b.dirty) return "Offline copy: publishing the latest changes…";
  return b.publishedAt
    ? `Offline copy: up to date (published ${when(b.publishedAt)}).`
    : "Offline copy: not published yet.";
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function taps(tag: Tag): string {
  return tag.action.type === "log" ? `${tag.count ?? 0} counted` : plural(tag.runCount ?? 0, "tap");
}

// ------------------------------------------------------------------ form

interface Draft {
  name: string;
  type: ActionType;
  url: string;
  label: string;
  title: string;
  text: string;
  items: string;
}

function draftFrom(tag?: Tag): Draft {
  const d: Draft = {
    name: tag?.name ?? "",
    type: tag?.action.type ?? "open_url",
    url: "",
    label: "",
    title: "",
    text: "",
    items: "",
  };
  const a = tag?.action;
  if (a?.type === "open_url") Object.assign(d, { url: a.params.url, label: a.params.label });
  if (a?.type === "log") Object.assign(d, { label: a.params.label });
  if (a?.type === "note")
    Object.assign(d, {
      title: a.params.title ?? "",
      text: a.params.text,
      items: (a.params.items ?? []).join("\n"),
    });
  return d;
}

/** The action from a draft, or the problems that stop it (contract, "Action types"). Exported for tests. */
export function actionFrom(d: Draft): { action: Action | null; problems: string[] } {
  const problems: string[] = [];
  const name = d.name.trim();
  if (!name) problems.push("Give the tag a name.");
  if (name.length > 60) problems.push("Keep the name to 60 characters.");
  const label = d.label.trim();
  if (label.length > 60) problems.push("Keep the button text to 60 characters.");
  if (d.type === "open_url") {
    const url = safeUrl(d.url.trim());
    if (!url)
      problems.push("The link must start with https://, or be a shortcuts://run-shortcut?name=… link.");
    return problems.length || !url
      ? { action: null, problems }
      : { action: { type: "open_url", params: { url, label } }, problems };
  }
  if (d.type === "log") {
    if (!label) problems.push("Say what a tap counts, e.g. “Fed the cat”.");
    return problems.length
      ? { action: null, problems }
      : { action: { type: "log", params: { label } }, problems };
  }
  const items = d.items
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
  const title = d.title.trim();
  if (!d.text.trim() && items.length === 0) problems.push("Write the note, or a list (one item per line).");
  if (items.length > 50) problems.push("A list can have 50 items at most.");
  if (items.some((i) => i.length > 200)) problems.push("Keep each list item to 200 characters.");
  if (title.length > 80) problems.push("Keep the title to 80 characters.");
  return problems.length
    ? { action: null, problems }
    : { action: { type: "note", params: { title, text: d.text.trim(), items } }, problems };
}

function TagForm({
  api,
  tag,
  onCancel,
  onSaved,
}: {
  api: EditorApi;
  tag?: Tag;
  onCancel: () => void;
  onSaved: (tag: Tag) => void;
}) {
  const [d, setD] = useState<Draft>(() => draftFrom(tag));
  const [problems, setProblems] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (k: keyof Draft) => (e: Event) =>
    setD({ ...d, [k]: (e.currentTarget as HTMLInputElement).value });

  const save = async (e: Event) => {
    e.preventDefault();
    if (saving) return;
    const { action, problems: p } = actionFrom(d);
    setProblems(p);
    setError(null);
    if (!action) return;
    setSaving(true);
    try {
      let saved: Tag;
      if (tag) {
        saved = await api.replaceTag(tag, { name: d.name.trim(), action });
      } else {
        // v1: every tag is public; the server makes its key and link.
        saved = await api.createTag({ name: d.name.trim(), action });
      }
      onSaved(saved);
    } catch (err) {
      const why = explain(err);
      setError(why.message);
      setProblems(why.problems);
      setSaving(false);
    }
  };

  return (
    <form class="ed" onSubmit={save} noValidate>
      <div class="ed__head">
        <h2 class="ed__title">{tag ? "Edit tag" : "New tag"}</h2>
      </div>
      <label class="ui-field">
        <span class="ui-field__label">Name</span>
        <input
          class="ui-input"
          value={d.name}
          onInput={set("name")}
          maxLength={60}
          placeholder="Front door: Wi-Fi"
          autoComplete="off"
        />
      </label>
      <label class="ui-field">
        <span class="ui-field__label">What a tap does</span>
        <span class="ui-select">
          <select class="ui-input ui-select__control" value={d.type} onChange={set("type")}>
            <option value="open_url">{TYPE_LABEL.open_url}</option>
            <option value="log">{TYPE_LABEL.log}</option>
            <option value="note">{TYPE_LABEL.note}</option>
          </select>
        </span>
      </label>
      {d.type === "open_url" && (
        <>
          <label class="ui-field">
            <span class="ui-field__label">Link</span>
            <input
              class="ui-input mono"
              type="url"
              inputMode="url"
              value={d.url}
              onInput={set("url")}
              placeholder="https://…"
              autoComplete="off"
              spellcheck={false}
            />
            <span class="ui-field__hint">
              An https:// link, or shortcuts://run-shortcut?name=… to run the tapper's own Shortcut of that
              name.
            </span>
          </label>
          <label class="ui-field">
            <span class="ui-field__label">Button text (optional)</span>
            <input
              class="ui-input"
              value={d.label}
              onInput={set("label")}
              maxLength={60}
              placeholder="Open the menu"
            />
          </label>
        </>
      )}
      {d.type === "log" && (
        <>
          <label class="ui-field">
            <span class="ui-field__label">What a tap counts</span>
            <input
              class="ui-input"
              value={d.label}
              onInput={set("label")}
              maxLength={60}
              placeholder="Fed the cat"
            />
            <span class="ui-field__hint">You see the count here. People tapping the tag don't.</span>
          </label>
        </>
      )}
      {d.type === "note" && (
        <>
          <label class="ui-field">
            <span class="ui-field__label">Title (optional)</span>
            <input
              class="ui-input"
              value={d.title}
              onInput={set("title")}
              maxLength={80}
              placeholder="Wi-Fi"
            />
          </label>
          <label class="ui-field">
            <span class="ui-field__label">Note</span>
            <textarea
              class="ui-input ui-input--area"
              value={d.text}
              onInput={set("text")}
              maxLength={4000}
              rows={4}
            />
          </label>
          <label class="ui-field">
            <span class="ui-field__label">List (optional, one item per line)</span>
            <textarea class="ui-input ui-input--area" value={d.items} onInput={set("items")} rows={4} />
          </label>
        </>
      )}
      <p class="ed__warn">Anyone with this tag can see its name and run it. Keep it to harmless things.</p>
      {(error || problems.length > 0) && (
        <div class="ui-notice ui-notice--danger ed__error" role="alert">
          {error && <p>{error}</p>}
          {problems.length > 0 && (
            <ul>
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div class="ed__actions">
        <button type="submit" class="ui-button ui-button--primary" disabled={saving}>
          {saving ? "Saving…" : tag ? "Save" : "Make tag"}
        </button>
        <button type="button" class="ui-button ui-button--secondary" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
      </div>
    </form>
  );
}

// ------------------------------------------------------------------ detail

const VIA: Record<string, string> = { public: "Public link", tag: "Tag", editor: "Editor", auto: "Auto" };

function when(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  return sameDay
    ? `Today ${d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}`
    : d.toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

function TagDetail({
  api,
  id,
  fresh,
  cached,
  onBack,
  onEdit,
  onChanged,
  onDeleted,
}: {
  api: EditorApi;
  id: string;
  fresh: boolean;
  cached: Tag | null;
  onBack: () => void;
  onEdit: () => void;
  onChanged: (tag: Tag) => void;
  onDeleted: (id: string) => void;
}) {
  const [tag, setTag] = useState<Tag | null>(cached);
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<"rotate" | "delete" | "reset" | null>(null);
  const [shown, setShown] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let live = true;
    api.getTag(id).then(
      (t) => {
        if (!live) return;
        setTag(t);
        onChanged(t); // the list then holds the full tag (with its private notes)
      },
      (err) => live && setError(explain(err).message),
    );
    api.runs(id, 20).then(
      (r) => live && setRuns(r),
      () => live && setRuns([]),
    );
    return () => {
      live = false;
    };
    // onChanged is the parent's setter wrapper; a new identity must not refetch
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, id]);

  const act = async (name: string, fn: () => Promise<Tag>) => {
    setBusy(name);
    setError(null);
    try {
      const t = await fn();
      setTag(t);
      onChanged(t);
      setConfirm(null);
    } catch (err) {
      setError(explain(err).message);
    }
    setBusy(null);
  };

  const copy = async (text: string) => {
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      ok = false;
    }
    setCopied(ok);
    if (!ok) setShown(true); // let them select it by hand
    setTimeout(() => setCopied(false), 2500);
  };

  if (!tag) {
    return (
      <div class="ed">
        <button type="button" class="ui-button ui-button--ghost back" onClick={onBack}>
          ‹ All tags
        </button>
        {error ? (
          <p role="alert">{error}</p>
        ) : (
          <p class="ed__muted" role="status">
            Loading…
          </p>
        )}
      </div>
    );
  }

  const words = describeAction(tag.action);
  const link = tag.publicLink;

  return (
    <div class="ed">
      <button type="button" class="ui-button ui-button--ghost back" onClick={onBack}>
        ‹ All tags
      </button>
      <div class="ed__head">
        <div>
          <h2 class="ed__title">{tag.name}</h2>
          <p class="ed__muted">
            {words.title}. {words.detail}
          </p>
        </div>
        {!tag.enabled && <span class="ui-badge ui-badge--sm ui-badge--warn">Off</span>}
      </div>

      {fresh && link && (
        <p class="ui-notice ui-notice--ok" role="status">
          Tag made. Now copy its link and write it to a sticker.
        </p>
      )}
      {error && (
        <p class="ui-notice ui-notice--danger ed__error" role="alert">
          {error}
        </p>
      )}

      <section class="sec" aria-labelledby="nfc-link">
        <h3 class="sec__title" id="nfc-link">
          Public link
        </h3>
        {link ? (
          <>
            <p class="link mono" data-testid="link">
              {shown ? link : maskLink(link)}
            </p>
            <div class="ed__actions">
              <button type="button" class="ui-button ui-button--primary" onClick={() => void copy(link)}>
                {copied ? "Copied" : "Copy link"}
              </button>
              <button
                type="button"
                class="ui-button ui-button--secondary"
                onClick={() => setShown(!shown)}
                aria-pressed={shown}
              >
                {shown ? "Hide key" : "Show key"}
              </button>
            </div>
            <span class="vh" role="status" aria-live="polite">
              {copied ? "Link copied" : ""}
            </span>
          </>
        ) : (
          <p class="ed__muted">This tag has no public link.</p>
        )}
        <p class="ed__muted ed__small">
          {tag.action.type === "log"
            ? "Counting needs the server, so this tag doesn't work while it's down."
            : tag.inBackup
              ? "Works even while the server is down (from the offline copy)."
              : tag.enabled
                ? "Not in the offline copy yet."
                : "Switched off tags aren't in the offline copy."}
        </p>
        <details class="help" open={fresh}>
          <summary>How to write a tag on iPhone with NFC Tools</summary>
          <ol>
            <li>Get NTAG213 or NTAG215 stickers.</li>
            <li>
              Install the free <strong>NFC Tools</strong> app.
            </li>
            <li>
              Tap <strong>Copy link</strong> above.
            </li>
            <li>
              In NFC Tools: <strong>Write</strong> → <strong>Add a record</strong> → <strong>URL/URI</strong>.
              Paste the link, tap <strong>OK</strong>, then <strong>Write</strong>, and hold the top of your
              iPhone to the sticker.
            </li>
            <li>Test it: lock and unlock your phone, hold it to the sticker, and tap the banner.</li>
          </ol>
          <p>
            You never need to rewrite the sticker to change what it does: that's set here. Only a new key
            (below) needs a rewrite. Lock the sticker in NFC Tools only if it goes somewhere public; locking
            can't be undone.
          </p>
        </details>
      </section>

      <section class="sec" aria-labelledby="nfc-taps">
        <h3 class="sec__title" id="nfc-taps">
          Taps
        </h3>
        {tag.action.type === "log" && (
          <p>
            <span class="num big">{tag.count ?? 0}</span> <span class="ed__muted">counted</span>
          </p>
        )}
        <p>
          {tag.action.type === "log" ? (
            <span class="ed__muted">{plural(tag.runCount ?? 0, "tap")} in total</span>
          ) : (
            <>
              <span class="num big">{tag.runCount ?? 0}</span> <span class="ed__muted">taps</span>
            </>
          )}
          <span class="ed__muted">
            {tag.lastRun ? `, last ${when(tag.lastRun.at).replace(/^Today/, "today")}` : ""}
          </span>
        </p>
        {runs === null && <p class="ed__muted">Loading history…</p>}
        {runs && runs.length === 0 && <p class="ed__muted">No taps yet.</p>}
        {runs && runs.length > 0 && (
          <ul class="hist" aria-label="Recent taps">
            {runs.map((r) => (
              <li key={String(r.id)} class="hist__row">
                <span class={`dot ${r.ok ? "dot--ok" : "dot--bad"}`} aria-hidden="true" />
                <span class="num hist__when">{when(r.at)}</span>
                <span class="hist__via">{VIA[r.via] ?? r.via}</span>
                <span class="hist__msg">
                  {r.ok ? "" : "Failed: "}
                  {r.message}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section class="sec" aria-labelledby="nfc-manage">
        <h3 class="sec__title" id="nfc-manage">
          Manage
        </h3>
        <div class="ed__actions">
          <button
            type="button"
            class="ui-button ui-button--secondary"
            onClick={onEdit}
            disabled={busy !== null}
          >
            Edit
          </button>
          <button
            type="button"
            class="ui-button ui-button--secondary"
            disabled={busy !== null}
            onClick={() => void act("enabled", () => api.replaceTag(tag, { enabled: !tag.enabled }))}
          >
            {tag.enabled ? "Switch off" : "Switch on"}
          </button>
          {tag.action.type === "log" && (
            <button
              type="button"
              class="ui-button ui-button--secondary"
              disabled={busy !== null}
              onClick={() => setConfirm("reset")}
            >
              Reset count
            </button>
          )}
          {link && (
            <button
              type="button"
              class="ui-button ui-button--secondary"
              disabled={busy !== null}
              onClick={() => setConfirm("rotate")}
            >
              New key
            </button>
          )}
          <button
            type="button"
            class="ui-button ui-button--danger-outline"
            disabled={busy !== null}
            onClick={() => setConfirm("delete")}
          >
            Delete
          </button>
        </div>
        {!tag.enabled && <p class="ed__muted">Switched off: tapping it says it isn't available.</p>}
        {confirm === "reset" && (
          <div class="ui-notice ui-notice--warn" role="group" aria-label="Confirm reset">
            <p>Set the count back to 0? The tap history stays.</p>
            <div class="ed__actions">
              <button
                type="button"
                class="ui-button ui-button--primary"
                disabled={busy !== null}
                onClick={() => void act("reset", () => api.resetCount(tag.id))}
              >
                {busy === "reset" ? "Resetting…" : "Reset to 0"}
              </button>
              <button type="button" class="ui-button ui-button--secondary" onClick={() => setConfirm(null)}>
                Cancel
              </button>
            </div>
          </div>
        )}
        {confirm === "rotate" && (
          <div class="ui-notice ui-notice--warn" role="group" aria-label="Confirm new key">
            <p>
              A new key stops the old link at once. You'll need to write the sticker again with the new link.
            </p>
            <div class="ed__actions">
              <button
                type="button"
                class="ui-button ui-button--primary"
                disabled={busy !== null}
                onClick={() => void act("rotate", () => api.rotateKey(tag.id))}
              >
                {busy === "rotate" ? "Making…" : "Make a new key"}
              </button>
              <button type="button" class="ui-button ui-button--secondary" onClick={() => setConfirm(null)}>
                Cancel
              </button>
            </div>
          </div>
        )}
        {confirm === "delete" && (
          <div class="ui-notice ui-notice--warn" role="group" aria-label="Confirm delete">
            <p>Delete “{tag.name}” and its history? Its sticker will stop working.</p>
            <div class="ed__actions">
              <button
                type="button"
                class="ui-button ui-button--danger"
                disabled={busy !== null}
                onClick={async () => {
                  setBusy("delete");
                  try {
                    await api.deleteTag(tag.id);
                    onDeleted(tag.id);
                  } catch (err) {
                    setError(explain(err).message);
                    setBusy(null);
                  }
                }}
              >
                {busy === "delete" ? "Deleting…" : "Delete tag"}
              </button>
              <button type="button" class="ui-button ui-button--secondary" onClick={() => setConfirm(null)}>
                Cancel
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
