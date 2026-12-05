# CLAUDE.md

NFC controls: the `<nfc-controls>` micro-frontend for Commons. Owned by the
**commons-frontend** agent (front-end work). Contract: `docs/nfc-controls-contract.md`,
**identical** in `vekbui96/commons`, `vekbui96/commons-api` and `vekbui96/commons-public`.
commons-backend writes it; copy it here byte for byte, never edit it alone.

## What it is (v1: public tags only)

- A tag stores `https://vekbui96.github.io/commons/#/t/<id>?k=<key>`. The public Commons
  mounts the **runner** from this repo's Pages site (`/nfc-controls/embed/v1.js`, same
  origin). The runner talks only to the public gateway `commons-public`, and to the
  encrypted static backup copy when the gateway is down.
- The private Commons "NFC controls" tab mounts the **editor** from
  `:8445/nfc/embed/v1.js` (served from `D:\services\nfc-web`). It talks to the private
  commons-api app `/api/apps/nfc-controls/` with the CSRF token from `/api/session`.

## Two builds (`build/target.ts`, `NFC_TARGET`)

- `public` (`dist/public`, Pages): runner only. `scripts/check-dist.mjs public` fails on
  any editor chunk or text, `/api/`, the CSRF header, a `.ts.net` host or `:8445`, and on
  loader + runner over **20 KB gzipped** (the cold-load budget for a tag tap on cellular).
- `private` (`dist/private`, `D:\services\nfc-web`): runner + editor (lazy chunk).
- The editor import sits behind the literal `__NFC_TARGET__ === "private"`, so Rollup
  drops it from the public build. Keep it that way.

## Rules

- **Nothing runs on load.** One Run button; one tap = at most one POST with a fresh
  `Idempotency-Key` (reused only for "Try again" after a failed send). `open_url`
  navigates inside the tap (Safari needs the gesture for `shortcuts:`).
- **The tag key never touches the DOM, an attribute, a log line, an event or a URL.**
  It is a mount option kept in a private field and sent only as `X-Tag-Key`.
- Public wording is neutral: never "Tailscale" or "private". Unavailable is always
  "This tag isn't available." (the gateway gives one answer for every failure).
- Styles: components come from the shared design system `@vekbui96/design-system` (commons
  theme, `ui-*` classes), pinned to a tag; our CSS is layout and text only, roles and scale tokens
  only (`test/roles.ts`, `test/styles.test.ts`, `test/design-system.test.ts` with its documented
  exceptions). Tokens inherit through the shadow root. Never edit the design system from here.
- Mobile first: 44px targets, the Run button 64px in the lower third, hover only under
  `@media (hover: hover)`, light + dark + forced colours.
- Embedded: no `document.title`, hash or history writes (events instead).

## Commands (PowerShell, never Git Bash)

- `npm run verify` (format, typecheck, Vitest) before every commit.
- `npm run build` then `npm run check:dist -- public` / `private`.
- `npx playwright test` (builds first): fake gateway + API in `e2e/server.mjs`,
  390 + 1440 @1.25, light + dark, screenshots in `e2e/screenshots/` (fake ids and keys only).
- Deploy public: push `main` (CI + `deploy-pages.yml`). Deploy private:
  `npm run deploy:private` (mirrors `dist/private` into `D:\services\nfc-web` only).
  The `/nfc` serve handler on :8445 is set once by the main session, never by a script.
- Storybook (private component library, composed by Commons as `nfc-controls`):
  `npm run build-storybook` -> gitignored `storybook-static/`. Every exported component
  needs a story (`test/stories.test.ts`); stories use the fakes in `src/stories/mocks.ts`
  only, never a real host.
- Every GitHub comment an agent posts as vekbui96 starts with `<!-- claude-agent -->`.
