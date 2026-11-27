/**
 * Shapes from docs/nfc-controls-contract.md (backend.md sections 5 and 6 until
 * the final contract lands). Everything from the network is parsed through
 * src/parse.ts before it reaches a view.
 */

/** The three v1 action types. */
export type ActionType = "open_url" | "log" | "note";

export interface OpenUrlParams {
  url: string;
  label: string;
}
export interface LogParams {
  label: string;
  note?: string;
}
export interface NoteParams {
  title?: string;
  text: string;
  items?: string[];
}

export type Action =
  | { type: "open_url"; params: OpenUrlParams }
  | { type: "log"; params: LogParams }
  | { type: "note"; params: NoteParams };

/** What the public gateway (and the static backup copy) says about a tag. */
export interface PublicTag {
  id: string;
  name: string;
  action: Action;
}

/** A run record (private API). */
export interface Run {
  id: number | string;
  at: string;
  ok: boolean;
  via: string;
  /** opened | shown | counted | deduped | capped */
  code?: string;
  message: string;
}

/** A tag as the private API returns it (list rows omit notes and state). */
export interface Tag {
  id: string;
  name: string;
  enabled: boolean;
  autoRun?: boolean;
  notes?: string;
  action: Action;
  public: boolean;
  publicLink: string | null;
  revision: number;
  createdAt?: string;
  updatedAt?: string;
  lastRun?: Run | null;
  /** All public runs recorded for the tag. */
  runCount?: number;
  /** log tags: taps counted since it was made or last reset (0 for other types). */
  count?: number;
  /** In the static backup copy (enabled open_url / note tags, once published). */
  inBackup?: boolean;
}

export type Theme = "light" | "dark" | "system";
export type Mode = "runner" | "editor";
