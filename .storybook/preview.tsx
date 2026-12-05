import type { Preview } from "@storybook/preact-vite";
import "@vekbui96/design-system/fonts/commons.css";
import "@vekbui96/design-system/tokens.css";
import "@vekbui96/design-system/themes/commons.css";
import "./preview.css";

/** Commons themes: the tokens follow <html data-theme>, or the system setting when it is unset. */
function applyTheme(theme: unknown): void {
  const root = document.documentElement;
  if (theme === "light" || theme === "dark") root.setAttribute("data-theme", theme);
  else root.removeAttribute("data-theme");
}

const preview: Preview = {
  globalTypes: {
    theme: {
      description: "Commons theme",
      toolbar: {
        title: "Theme",
        icon: "mirror",
        items: [
          { value: "light", title: "Light" },
          { value: "dark", title: "Dark" },
          { value: "system", title: "System" },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { theme: "light" },
  decorators: [
    (Story, context) => {
      applyTheme(context.globals.theme);
      return <Story />;
    },
  ],
  parameters: {
    layout: "fullscreen",
    controls: { expanded: true },
    a11y: { test: "error" },
    viewport: {
      options: {
        phone: { name: "Phone 390", styles: { width: "390px", height: "844px" }, type: "mobile" },
        desktop: { name: "Desktop 1440", styles: { width: "1440px", height: "900px" }, type: "desktop" },
      },
    },
  },
};

export default preview;
