import type { Meta, StoryObj } from "@storybook/preact-vite";
import { InShadow } from "./InShadow";

/**
 * The shared button styles (src/styles.css): .btn with --primary, --secondary,
 * --ghost, --danger, --danger-text, and --big for the 64px Run button.
 */

interface Args {
  disabled: boolean;
  busy: boolean;
}

const meta = {
  title: "NFC controls/Buttons",
  args: { disabled: false, busy: false },
  render: ({ disabled, busy }: Args) => (
    <InShadow mode="editor">
      <div style={{ display: "grid", gap: "var(--space-4)" }}>
        <div class="ed__actions">
          <button type="button" class="btn btn--primary" disabled={disabled}>
            Primary
          </button>
          <button type="button" class="btn btn--secondary" disabled={disabled}>
            Secondary
          </button>
          <button type="button" class="btn btn--ghost" disabled={disabled}>
            ‹ Ghost
          </button>
          <button type="button" class="btn btn--danger" disabled={disabled}>
            Danger
          </button>
          <button type="button" class="btn btn--secondary btn--danger-text" disabled={disabled}>
            Delete
          </button>
        </div>
        <button
          type="button"
          class="btn btn--big btn--primary"
          disabled={disabled || busy}
          aria-busy={busy ? "true" : undefined}
        >
          {busy && <span class="spin" aria-hidden="true" />}
          {busy ? "Logging…" : "Run (big)"}
        </button>
        <button type="button" class="btn btn--big btn--secondary" disabled={disabled}>
          Try again (big)
        </button>
      </div>
    </InShadow>
  ),
} satisfies Meta<Args>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Disabled: Story = { args: { disabled: true } };
export const Busy: Story = { name: "Busy (loading)", args: { busy: true } };
