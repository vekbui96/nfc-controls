import type { Action } from "../types";

/** What a tag does, in words, for the runner and the editor list. */
export interface ActionWords {
  /** The tag's own label for the action, or a default. */
  title: string;
  /** One quiet line: where a link goes, or what a tap does. */
  detail: string;
}

export const TYPE_LABEL: Record<Action["type"], string> = {
  open_url: "Open a link",
  log: "Count a tap",
  note: "Show a note",
};

function shortcutName(url: URL): string | null {
  if (url.protocol !== "shortcuts:") return null;
  const name = url.searchParams.get("name");
  return name ? name.slice(0, 60) : null;
}

export function describeAction(action: Action): ActionWords {
  switch (action.type) {
    case "open_url": {
      let detail = "Opens a link.";
      try {
        const url = new URL(action.params.url);
        const shortcut = shortcutName(url);
        if (url.protocol === "shortcuts:")
          detail = shortcut ? `Runs the Shortcut “${shortcut}”.` : "Opens Shortcuts.";
        else detail = `Goes to ${url.hostname}.`;
      } catch {
        // parse.ts only lets safe URLs through; keep the plain wording
      }
      return { title: action.params.label || TYPE_LABEL.open_url, detail };
    }
    case "log":
      return { title: action.params.label || TYPE_LABEL.log, detail: "Counts this tap." };
    case "note":
      return {
        title: action.params.title || "A note",
        detail: action.params.items?.length ? "Shows a list." : "Shows a note.",
      };
  }
}

/** The host name for messages ("Opening example.com…"); the scheme name for app links. */
export function destination(url: string): string {
  try {
    const u = new URL(url);
    return u.protocol === "https:" ? u.hostname : "Shortcuts";
  } catch {
    return "the link";
  }
}
