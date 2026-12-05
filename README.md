# NFC controls

The `<nfc-controls>` micro-frontend behind Commons' NFC tags: tap a sticker with a phone,
get one big button that opens a link, shows a note, or counts the tap.

- **Runner** (public): mounted by the public Commons at
  `https://vekbui96.github.io/commons/#/t/<id>?k=<key>`. Loaded from this repo's Pages
  site, `https://vekbui96.github.io/nfc-controls/embed/v1.js`.
- **Editor** (private): the "NFC controls" tab in the private Commons (tailnet only),
  loaded from `/nfc/embed/v1.js` on the private Commons origin.

The contract with the API, the public gateway and Commons is
[`docs/nfc-controls-contract.md`](docs/nfc-controls-contract.md).

## How a tap works

1. The phone reads the sticker's link and opens the public Commons in Safari.
2. Commons takes the key out of the address bar, starts loading the runner and the tag
   in parallel, and mounts `<nfc-controls mode="runner">` full screen.
3. The runner reads the tag from the gateway (`GET …/nfc/t/<id>`, key in `X-Tag-Key`) and
   shows its name and one button. Nothing runs until it's tapped.
4. The tap sends one run request with an `Idempotency-Key`. Links open within the tap.
5. If the gateway is down, open-link and note tags still work from the encrypted backup
   copy on GitHub Pages (taps aren't counted then).

## Mount API

```js
const m = await import("/nfc-controls/embed/v1.js?t=" + Math.floor(Date.now() / 60000));
m.preload({ tagId, tagKey, apiBase }); // optional, before mounting
const handle = m.mount(el, {
  mode: "runner",
  source: "public",
  tagId,
  tagKey,
  apiBase: "<gateway>/public/v1",
  fallbackUrl: "<backup tags.json>",
  embedded: true,
  theme: "system",
  forcedColors: false,
  onError,
});
handle.setTheme("dark");
handle.unmount();
```

The editor: `mount(el, { mode: "editor", source: "private", apiBase: "/api/apps/nfc-controls/", sessionUrl: "/api/session", embedded: true })`
(private build only; the public build throws).

Events (bubbling, composed): `nfc-controls:ready { mode, tagId?, ms }`,
`nfc-controls:run { tagId, ok, ms }`, `nfc-controls:title { title }`,
`nfc-controls:error { error }`. `CONTRACT_VERSION = 1`; a breaking change ships as `embed/v2.js`.

## Develop

Node 22+, npm, PowerShell (never Git Bash for builds).

```powershell
npm install
npm run verify            # format, typecheck, unit tests
npm run build             # dist/public and dist/private
npm run check:dist -- public
npx playwright test       # fake gateway + API, 390/1440, light/dark
npm run deploy:private    # server-pc only: mirrors dist/private into D:\services\nfc-web
```

## Styles: the shared design system

All component styling comes from [`@vekbui96/design-system`](https://github.com/vekbui96/design-system)
(commons theme), pinned to a release tag in `package.json`
(`github:vekbui96/design-system#vX.Y.Z`). The markup uses its `ui-*` classes (`ui-button`,
`ui-notice`, `ui-field`, `ui-input`, `ui-listrow`, `ui-badge`, `ui-skeleton`, ...).
`src/styles.css` and `src/editor/editor.css` `@import` only the component files they need (the
public runner stays inside its 20 KB budget) and add layout and text styles. Inside a host the token
values inherit through the shadow root; the standalone page loads the theme itself (`src/page.css`).

- `test/design-system.test.ts`: no restyling of `ui-*` classes, no component styling (backgrounds,
  boxes, radii) outside the documented exceptions in `test/design-system.ts`, every `ui-*` class used
  exists in the package, and the pin is the latest tag (a warning locally or offline, a failure in CI).
- To update: `npm install --save-exact github:vekbui96/design-system#vX.Y.Z`, then verify, e2e and
  Storybook. Never edit the design system from here; changes to it are Ve's.

## Storybook (private component library)

Storybook 10 for Preact + Vite, composed into the private Commons "Components" library
as app id `nfc-controls`. Stories live next to the components (`src/**/*.stories.tsx`);
`src/stories/` holds the shadow-root wrapper and the fakes (synthetic tags, an in-memory
gateway and private API). Stories never call a real server: the mock fetch throws for any
host that isn't a `.example.test` fake.

```powershell
npm run storybook         # dev server on :6006
npm run build-storybook   # storybook-static/ (gitignored), with index.json
```

The build uses relative paths, so it works from any sub-path (the host serves it at
`/components/nfc-controls/`). It is never part of `dist/`. `test/stories.test.ts` fails when
an exported component or a `.btn--*` variant has no story, or a story names a real host.
