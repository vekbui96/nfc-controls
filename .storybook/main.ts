import type { StorybookConfig } from "@storybook/preact-vite";

/**
 * NFC controls Storybook (private component library, composed by the Commons
 * "Components" host as app id `nfc-controls`). `npm run build-storybook` writes
 * storybook-static/ (gitignored, never part of dist/), with relative asset
 * paths so it works from /components/nfc-controls/.
 */
const config: StorybookConfig = {
  framework: { name: "@storybook/preact-vite", options: {} },
  stories: ["../src/**/*.stories.@(ts|tsx)"],
  addons: ["@storybook/addon-a11y"],
  core: { disableTelemetry: true },
  viteFinal(config) {
    // The project's vite.config.ts builds the MFE (two entries, the embed loader,
    // dist/<target>). None of that belongs in Storybook.
    config.plugins = (config.plugins ?? []).flat().filter((p) => {
      const name = p && typeof p === "object" && "name" in p ? p.name : "";
      return name !== "nfc-controls-embed-loader";
    });
    if (config.build?.rollupOptions) delete config.build.rollupOptions.input;
    config.publicDir = false;
    config.base = "./";
    config.define = { ...config.define, __NFC_TARGET__: JSON.stringify("private") };
    return config;
  },
};

export default config;
