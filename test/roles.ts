// The Commons token roles <nfc-controls> may use, inherited into its shadow DOM.
// Keep in step with docs/nfc-controls-contract.md ("Token roles") and Commons'
// src/styles/tokens.test.ts ("defines every role nfc-controls uses").
export const COLOUR_ROLES = [
  "--bg",
  "--surface",
  "--surface-2",
  "--text",
  "--text-muted",
  "--line",
  "--line-strong",
  "--accent",
  "--accent-hover",
  "--accent-soft",
  "--on-accent",
  "--ok",
  "--ok-bg",
  "--warn",
  "--warn-bg",
  "--danger",
  "--danger-bg",
  "--on-danger",
  "--focus",
];

export const SCALE =
  /^--(space-\d+|text-(sm|base|md|lg|xl|2xl|display)|radius(-sm|-lg|-full)?|tap|hairline|ease|font-(sans|display|mono)|weight-(regular|medium|semibold)|leading-(body|tight))$/;
