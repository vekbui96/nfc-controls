import type { Meta, StoryObj } from "@storybook/preact-vite";
import { InShadow } from "./InShadow";

/**
 * The buttons NFC controls uses, from the shared design system: ui-button with --primary,
 * --secondary, --ghost, --danger, --danger-outline, and --lg --block for the 64px Run button.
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
          <button type="button" class="ui-button ui-button--primary" disabled={disabled}>
            Primary
          </button>
          <button type="button" class="ui-button ui-button--secondary" disabled={disabled}>
            Secondary
          </button>
          <button type="button" class="ui-button ui-button--ghost" disabled={disabled}>
            ‹ Ghost
          </button>
          <button type="button" class="ui-button ui-button--danger" disabled={disabled}>
            Danger
          </button>
          <button type="button" class="ui-button ui-button--danger-outline" disabled={disabled}>
            Delete
          </button>
        </div>
        <button
          type="button"
          class="ui-button ui-button--primary ui-button--lg ui-button--block"
          disabled={disabled || busy}
          aria-busy={busy ? "true" : undefined}
        >
          {busy && <span class="ui-spinner" aria-hidden="true" />}
          {busy ? "Logging…" : "Run (big)"}
        </button>
        <button
          type="button"
          class="ui-button ui-button--secondary ui-button--lg ui-button--block"
          disabled={disabled}
        >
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
