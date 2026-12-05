// The shared design system (@vekbui96/design-system) owns component styling.
// NFC controls' own CSS is layout and text only, except these documented selectors,
// which may set backgrounds, boxes and radii. Keep the list short; each needs a reason.
// When the design system gains a matching component, move to it and drop the exception.
export const STYLE_EXCEPTIONS: Record<string, string> = {
  ".link": "the copyable link box in the editor: no shared code-block component yet",
  ".help": "the <details> how-to in the editor: no shared disclosure component yet",
  ".dot": "the ok / failed dot beside a tap in the editor's history",
  ".dot--ok": "the ok / failed dot beside a tap in the editor's history",
  ".dot--bad": "the ok / failed dot beside a tap in the editor's history",
  ".sk--button": "the Run button's skeleton takes ui-button--lg's radius",
};

/** Properties that style a component's surface (as opposed to layout and text). */
export const COMPONENT_PROPS =
  /^(background|background-color|border|border-color|border-width|border-style|border-radius|box-shadow)$/;

/** The only repository whose tags the pin may point at. */
export const DS_REPO = "https://github.com/vekbui96/design-system.git";
export const DS_PACKAGE = "@vekbui96/design-system";
