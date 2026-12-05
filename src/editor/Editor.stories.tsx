import type { Meta, StoryObj } from "@storybook/preact-vite";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { InShadow, shadowOf } from "../stories/InShadow";
import { API_BASE, apiFetch, SESSION_URL, type ApiOptions } from "../stories/mocks";
import { Editor } from "./Editor";

/**
 * The editor (private build): the tag list, the tag form, a tag's detail page
 * and its confirm dialogs. Every story runs against an in-memory fake of the
 * private API (src/stories/mocks.ts); nothing reaches commons-api.
 */

interface Args {
  api: ApiOptions;
  initialTagId?: string | null;
}

const meta = {
  title: "NFC controls/Editor",
  args: { api: {}, initialTagId: null },
  argTypes: {
    api: { control: false },
    initialTagId: {
      control: "select",
      options: [null, "demo00000001", "demo00000002", "demo00000003", "demo00000004"],
    },
  },
  render: ({ api, initialTagId }: Args) => (
    <InShadow mode="editor">
      <Editor apiBase={API_BASE} sessionUrl={SESSION_URL} fetch={apiFetch(api)} initialTagId={initialTagId} />
    </InShadow>
  ),
} satisfies Meta<Args>;

export default meta;
type Story = StoryObj<typeof meta>;

const root = (canvas: HTMLElement) => within(shadowOf(canvas));

// ------------------------------------------------------------------ tag list

export const TagList: Story = { name: "Tag list (default)" };

export const Empty: Story = { name: "Tag list: empty", args: { api: { tags: [] } } };

export const Loading: Story = { name: "Tag list: loading", args: { api: { list: "hang" } } };

export const LoadError: Story = { name: "Tag list: error", args: { api: { list: "error" } } };

export const Unreachable: Story = { name: "Tag list: can't reach Commons", args: { api: { list: "down" } } };

export const BackupPublishing: Story = {
  name: "Tag list: offline copy publishing",
  args: { api: { backup: "dirty" } },
};

export const BackupFailed: Story = {
  name: "Tag list: offline copy failed",
  args: { api: { backup: "failed" } },
};

// ------------------------------------------------------------------ tag detail

export const DetailLog: Story = { name: "Tag detail: log", args: { initialTagId: "demo00000001" } };

export const DetailNote: Story = { name: "Tag detail: note", args: { initialTagId: "demo00000002" } };

export const DetailOff: Story = { name: "Tag detail: switched off", args: { initialTagId: "demo00000004" } };

export const DetailNoTaps: Story = {
  name: "Tag detail: no taps yet",
  args: { initialTagId: "demo00000003" },
};

export const DetailLoading: Story = {
  name: "Tag detail: loading",
  args: { initialTagId: "demo00000001", api: { list: "hang" } },
};

export const DetailError: Story = {
  name: "Tag detail: error",
  args: { initialTagId: "demo00000001", api: { list: "error" } },
};

export const KeyShown: Story = {
  name: "Tag detail: key shown",
  args: { initialTagId: "demo00000002" },
  play: async ({ canvasElement }) => {
    const ui = root(canvasElement);
    await userEvent.click(await ui.findByRole("button", { name: "Show key" }));
    await ui.findByRole("button", { name: "Hide key" });
  },
};

// ------------------------------------------------------------------ dialogs

export const ConfirmDelete: Story = {
  name: "Dialog: delete",
  args: { initialTagId: "demo00000001" },
  play: async ({ canvasElement }) => {
    const ui = root(canvasElement);
    await userEvent.click(await ui.findByRole("button", { name: "Delete" }));
    await ui.findByRole("group", { name: "Confirm delete" });
  },
};

export const ConfirmNewKey: Story = {
  name: "Dialog: new key",
  args: { initialTagId: "demo00000001" },
  play: async ({ canvasElement }) => {
    const ui = root(canvasElement);
    await userEvent.click(await ui.findByRole("button", { name: "New key" }));
    await ui.findByRole("group", { name: "Confirm new key" });
  },
};

export const ConfirmReset: Story = {
  name: "Dialog: reset count",
  args: { initialTagId: "demo00000001" },
  play: async ({ canvasElement }) => {
    const ui = root(canvasElement);
    await userEvent.click(await ui.findByRole("button", { name: "Reset count" }));
    await ui.findByRole("group", { name: "Confirm reset" });
  },
};

export const ConfirmBusy: Story = {
  name: "Dialog: working (disabled)",
  args: { initialTagId: "demo00000001", api: { write: "hang" } },
  play: async ({ canvasElement }) => {
    const ui = root(canvasElement);
    await userEvent.click(await ui.findByRole("button", { name: "Reset count" }));
    await userEvent.click(await ui.findByRole("button", { name: "Reset to 0" }));
    await waitFor(() =>
      expect(ui.getByRole("button", { name: "Resetting…" })).toHaveProperty("disabled", true),
    );
  },
};

export const ActionError: Story = {
  name: "Dialog: error",
  args: { initialTagId: "demo00000001", api: { write: "error" } },
  play: async ({ canvasElement }) => {
    const ui = root(canvasElement);
    await userEvent.click(await ui.findByRole("button", { name: "Reset count" }));
    await userEvent.click(await ui.findByRole("button", { name: "Reset to 0" }));
    await ui.findByText(/changed somewhere else/);
  },
};

// ------------------------------------------------------------------ form

export const NewTag: Story = {
  name: "Form: new tag",
  play: async ({ canvasElement }) => {
    const ui = root(canvasElement);
    await userEvent.click(await ui.findByRole("button", { name: "New tag" }));
    await ui.findByRole("heading", { name: "New tag" });
  },
};

export const FormProblems: Story = {
  name: "Form: problems",
  play: async ({ canvasElement }) => {
    const ui = root(canvasElement);
    await userEvent.click(await ui.findByRole("button", { name: "New tag" }));
    await userEvent.click(await ui.findByRole("button", { name: "Make tag" }));
    await ui.findByText("Give the tag a name.");
  },
};

export const FormSaving: Story = {
  name: "Form: saving (disabled)",
  args: { api: { write: "hang" } },
  play: async ({ canvasElement }) => {
    const ui = root(canvasElement);
    await userEvent.click(await ui.findByRole("button", { name: "New tag" }));
    await userEvent.type(await ui.findByLabelText("Name"), "Plant water");
    await userEvent.selectOptions(ui.getByLabelText("What a tap does"), "log");
    // The label also holds the hint text, so match its start.
    await userEvent.type(await ui.findByLabelText(/^What a tap counts/), "Watered the plant");
    await userEvent.click(ui.getByRole("button", { name: "Make tag" }));
    await waitFor(() => expect(ui.getByRole("button", { name: "Saving…" })).toHaveProperty("disabled", true));
  },
};

export const EditNote: Story = {
  name: "Form: edit a note",
  args: { initialTagId: "demo00000002" },
  play: async ({ canvasElement }) => {
    const ui = root(canvasElement);
    await userEvent.click(await ui.findByRole("button", { name: "Edit" }));
    await ui.findByRole("heading", { name: "Edit tag" });
  },
};
