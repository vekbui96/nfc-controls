import { parseRun, parseTag } from "../parse";
import type { Action, Run, Tag } from "../types";

/**
 * The private commons-api app client (private build only): /api/apps/nfc-controls/.
 * Owner only; writes carry X-Commons-Token from /api/session, and a stale token
 * (the API restarted) is refetched and retried once. Contract:
 * docs/nfc-controls-contract.md (backend.md section 5 until it lands).
 */

export const TOKEN_HEADER = "X-Commons-Token";

export class EditorApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly problems: string[] = [],
  ) {
    super(`${status} ${code}`);
    this.name = "EditorApiError";
  }
}

type FetchLike = typeof fetch;

export interface BackupStatus {
  configured: boolean;
  publishedAt: string | null;
  dirty: boolean;
  failed: boolean;
}

export interface NewTag {
  name: string;
  action: Action;
}

export class EditorApi {
  readonly base: URL;
  readonly sessionUrl: URL;
  #fetch: FetchLike;
  #token: Promise<string> | null = null;

  constructor(base: string, sessionUrl: string, f: FetchLike = fetch) {
    const doc = typeof document !== "undefined" ? document.baseURI : "http://localhost/";
    this.base = new URL(base.endsWith("/") ? base : base + "/", doc);
    this.sessionUrl = new URL(sessionUrl, doc);
    this.#fetch = f;
  }

  #url(path: string): string {
    return new URL(path, this.base).href;
  }

  async #json(res: Response): Promise<Record<string, unknown>> {
    try {
      const v: unknown = await res.json();
      return typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }

  async #check(res: Response): Promise<Record<string, unknown>> {
    const body = await this.#json(res);
    if (!res.ok || body.ok === false) {
      const problems = Array.isArray(body.problems)
        ? body.problems.filter((p): p is string => typeof p === "string")
        : [];
      throw new EditorApiError(
        res.status,
        typeof body.error === "string" ? body.error : "http_error",
        problems,
      );
    }
    return body;
  }

  #session(fresh = false): Promise<string> {
    if (fresh || !this.#token) {
      const attempt = this.#fetch(this.sessionUrl.href, {
        cache: "no-store",
        credentials: "same-origin",
        headers: { Accept: "application/json" },
      })
        .then((res) => this.#check(res))
        .then((body) => {
          if (typeof body.csrfToken !== "string") throw new EditorApiError(500, "no_session");
          return body.csrfToken;
        });
      attempt.catch(() => {
        if (this.#token === attempt) this.#token = null;
      });
      this.#token = attempt;
    }
    return this.#token;
  }

  async #get(path: string): Promise<Record<string, unknown>> {
    const res = await this.#fetch(this.#url(path), {
      cache: "no-store",
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    });
    return this.#check(res);
  }

  async #send(
    method: "POST" | "PUT" | "DELETE",
    path: string,
    body?: unknown,
  ): Promise<Record<string, unknown>> {
    const go = async (fresh: boolean) => {
      const token = await this.#session(fresh);
      const res = await this.#fetch(this.#url(path), {
        method,
        cache: "no-store",
        credentials: "same-origin",
        headers: {
          Accept: "application/json",
          [TOKEN_HEADER]: token,
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return this.#check(res);
    };
    try {
      return await go(false);
    } catch (err) {
      if (err instanceof EditorApiError && err.code === "csrf_token_invalid") return go(true);
      throw err;
    }
  }

  #tag(body: Record<string, unknown>): Tag {
    const tag = parseTag(body.tag);
    if (!tag) throw new EditorApiError(500, "bad_answer");
    return tag;
  }

  async listTags(): Promise<Tag[]> {
    const body = await this.#get("tags");
    const raw = Array.isArray(body.tags) ? body.tags : [];
    return raw.map(parseTag).filter((t): t is Tag => t !== null);
  }

  async getTag(id: string): Promise<Tag> {
    return this.#tag(await this.#get(`tags/${encodeURIComponent(id)}`));
  }

  async createTag(input: NewTag): Promise<Tag> {
    return this.#tag(
      await this.#send("POST", "tags", { name: input.name, action: input.action, enabled: true }),
    );
  }

  /**
   * PUT is a full replace; `revision` guards against an edit from another tab.
   * List rows have no `notes`, and an omitted `notes` would clear them, so a
   * row is read in full first.
   */
  async replaceTag(tag: Tag, changes: Partial<Pick<Tag, "name" | "action" | "enabled">>): Promise<Tag> {
    const full = tag.notes === undefined ? await this.getTag(tag.id) : tag;
    const next = { ...full, ...changes };
    return this.#tag(
      await this.#send("PUT", `tags/${encodeURIComponent(tag.id)}`, {
        name: next.name,
        action: next.action,
        enabled: next.enabled,
        notes: full.notes ?? "",
        revision: tag.revision,
      }),
    );
  }

  /** A log tag's count back to 0. */
  async resetCount(id: string): Promise<Tag> {
    return this.#tag(await this.#send("POST", `tags/${encodeURIComponent(id)}/reset`));
  }

  /** The gateway hand-off and the backup copy (GET /status). Never throws: null when unknown. */
  async status(): Promise<BackupStatus | null> {
    try {
      const body = await this.#get("status");
      const b = (body.backup ?? {}) as Record<string, unknown>;
      return {
        configured: b.configured === true,
        publishedAt: typeof b.publishedAt === "string" ? b.publishedAt : null,
        dirty: b.dirty === true,
        failed: !!b.lastError,
      };
    } catch {
      return null;
    }
  }

  async deleteTag(id: string): Promise<void> {
    await this.#send("DELETE", `tags/${encodeURIComponent(id)}`);
  }

  async rotateKey(id: string): Promise<Tag> {
    return this.#tag(await this.#send("POST", `tags/${encodeURIComponent(id)}/public/rotate`));
  }

  async runs(id: string, limit = 20): Promise<Run[]> {
    const body = await this.#get(`tags/${encodeURIComponent(id)}/runs?limit=${limit}`);
    const raw = Array.isArray(body.runs) ? body.runs : [];
    return raw.map(parseRun).filter((r): r is Run => r !== null);
  }
}

const MESSAGES: Record<string, string> = {
  invalid_tag: "Some fields need fixing.",
  unknown_action_type: "The server doesn't know that action type.",
  tag_not_found: "That tag no longer exists.",
  tag_exists: "A tag with that id already exists.",
  revision_mismatch: "This tag changed somewhere else. Reload it and try again.",
  backup_in_progress: "The offline copy is being published. Try again in a moment.",
  backup_failed: "GitHub didn't take the offline copy. Try again later.",
  backup_not_configured: "The offline copy isn't set up on the server yet.",
  forbidden: "You need to be on the tailnet as the owner.",
};

/** Plain words for an error, plus any field problems the server listed. */
export function explain(err: unknown): { message: string; problems: string[] } {
  if (err instanceof EditorApiError) {
    return { message: MESSAGES[err.code] ?? "That didn't work. Try again.", problems: err.problems };
  }
  return { message: "Couldn't reach Commons. Check you're on Tailscale and try again.", problems: [] };
}

/** The public link with the key hidden: …?k=•••••• */
export function maskLink(link: string): string {
  return link.replace(/([?&]k=)[^&#]*/, "$1••••••");
}
