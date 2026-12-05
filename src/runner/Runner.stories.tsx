import type { Meta, StoryObj } from "@storybook/preact-vite";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { InShadow, shadowOf } from "../stories/InShadow";
import { DEMO_ID, DEMO_KEY, GATEWAY, gatewayFetch, LOG, NOTE, OPEN, SHORTCUT } from "../stories/mocks";
import type { NoteParams, PublicTag } from "../types";
import { Runner, RunnerView, type RunnerState } from "./Runner";

/**
 * The runner: what someone sees after tapping a tag. RunnerView is the pure
 * view (every state); Runner is the stateful component against a fake gateway.
 */

const tag = (name: string, action: PublicTag["action"]): PublicTag => ({ id: DEMO_ID, name, action });
const CAT = tag("Cat food", LOG);
const WIFI = tag("Front door: Wi-Fi", NOTE);
const MENU = tag("Cafe menu", OPEN);
const LIGHTS = tag("Lights", SHORTCUT);
const NOTE_PARAMS: NoteParams = NOTE.type === "note" ? NOTE.params : { text: "" };
const noop = () => {};

const view = (state: RunnerState) => (
  <InShadow mode="runner">
    <RunnerView state={state} onRun={noop} onRetry={noop} />
  </InShadow>
);

const viewMeta = {
  title: "NFC controls/Runner view",
  component: RunnerView,
  args: { onRun: noop, onRetry: noop },
  parameters: { docs: { description: { component: "The runner's view: one tag, one big Run button." } } },
} satisfies Meta<typeof RunnerView>;

export default viewMeta;
type Story = StoryObj<typeof viewMeta>;

export const Loading: Story = {
  args: { state: { kind: "loading" } },
  render: ({ state }) => view(state),
};

export const ReadyLog: Story = {
  name: "Default (log)",
  args: { state: { kind: "ready", tag: CAT, offline: false } },
  render: ({ state }) => view(state),
};

export const ReadyOpenLink: Story = {
  name: "Open a link",
  args: { state: { kind: "ready", tag: MENU, offline: false } },
  render: ({ state }) => view(state),
};

export const ReadyShortcut: Story = {
  name: "Run a Shortcut",
  args: { state: { kind: "ready", tag: LIGHTS, offline: false } },
  render: ({ state }) => view(state),
};

export const ReadyNote: Story = {
  name: "Show a note",
  args: { state: { kind: "ready", tag: WIFI, offline: false } },
  render: ({ state }) => view(state),
};

export const Running: Story = {
  name: "Running (disabled)",
  args: { state: { kind: "running", tag: CAT, offline: false } },
  render: ({ state }) => view(state),
};

export const Done: Story = {
  args: { state: { kind: "done", tag: CAT, offline: false, message: "Logged. That's 4 today." } },
  render: ({ state }) => view(state),
};

export const DoneNote: Story = {
  name: "Done (note shown)",
  args: { state: { kind: "done", tag: WIFI, offline: false, message: "", note: NOTE_PARAMS } },
  render: ({ state }) => view(state),
};

export const Failed: Story = {
  name: "Error (try again)",
  args: {
    state: {
      kind: "failed",
      tag: CAT,
      offline: false,
      message: "Too many taps right now. Try again in 30 seconds.",
      retryKey: "fake-idempotency-key",
    },
  },
  render: ({ state }) => view(state),
};

export const Offline: Story = {
  name: "Offline (saved copy)",
  args: { state: { kind: "ready", tag: WIFI, offline: true } },
  render: ({ state }) => view(state),
};

export const Unavailable: Story = {
  args: { state: { kind: "unavailable" } },
  render: ({ state }) => view(state),
};

export const Unreachable: Story = {
  name: "Unreachable (empty)",
  args: { state: { kind: "unreachable", busy: false } },
  render: ({ state }) => view(state),
};

export const UnreachableRetrying: Story = {
  name: "Unreachable, retrying (disabled)",
  args: { state: { kind: "unreachable", busy: true } },
  render: ({ state }) => view(state),
};

// ------------------------------------------------------------------ stateful, fake gateway

const live = (fetch: typeof globalThis.fetch, key: string | null = DEMO_KEY) => (
  <InShadow mode="runner">
    <Runner tagId={DEMO_ID} tagKey={key} apiBase={GATEWAY} fetch={fetch} navigate={noop} />
  </InShadow>
);

/** Runner against a fake gateway: tap Log, see the answer. */
export const LiveLogTap: StoryObj = {
  name: "Live: tap to log",
  render: () => live(gatewayFetch()),
  play: async ({ canvasElement }) => {
    const shadow = within(shadowOf(canvasElement));
    const button = await shadow.findByRole("button", { name: "Log" });
    await userEvent.click(button);
    await waitFor(() => expect(shadow.getByText("Logged. That's 4 today.")).toBeTruthy());
  },
};

export const LiveLoading: StoryObj = {
  name: "Live: loading",
  render: () => live(gatewayFetch({ get: "hang" })),
};

export const LiveRateLimited: StoryObj = {
  name: "Live: rate limited",
  render: () => live(gatewayFetch({ run: "rate_limited" })),
  play: async ({ canvasElement }) => {
    const shadow = within(shadowOf(canvasElement));
    await userEvent.click(await shadow.findByRole("button", { name: "Log" }));
    await shadow.findByText(/Too many taps right now/);
  },
};

export const LiveDown: StoryObj = {
  name: "Live: gateway down",
  render: () => live(gatewayFetch({ get: "down" })),
};

export const LiveNoKey: StoryObj = {
  name: "Live: link without a key",
  render: () => live(gatewayFetch(), null),
};
