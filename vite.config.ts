/// <reference types="vitest/config" />
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import preact from "@preact/preset-vite";
import { resolveTarget } from "./build/target";

const TARGET = resolveTarget(process.env.NFC_TARGET);

/**
 * dist/<target>/embed/v1.js: a loader with a STABLE name that re-exports the
 * hashed bundle (assets/nfc-controls-<hash>.js). The host cache-busts the
 * loader (?t=<minute>); the bundle's name changes with its content. Relative
 * import, so it works at /nfc/ (:8445) and at /nfc-controls/ (Pages).
 */
function embedLoader(): Plugin {
  return {
    name: "nfc-controls-embed-loader",
    apply: "build",
    generateBundle(_opts, bundle) {
      const entry = Object.values(bundle).find(
        (c) => c.type === "chunk" && c.isEntry && c.name === "nfc-controls",
      );
      if (!entry) this.error("nfc-controls entry chunk not found");
      const source =
        "// Stable loader for the <nfc-controls> micro-frontend (the target's name is hashed).\n" +
        `export * from '../${entry!.fileName}';\n`;
      this.emitFile({ type: "asset", fileName: "embed/v1.js", source });
    },
  };
}

export default defineConfig({
  base: "./",
  publicDir: "static",
  define: {
    __NFC_TARGET__: JSON.stringify(process.env.VITEST ? "private" : TARGET),
  },
  plugins: [preact(), embedLoader()],
  build: {
    outDir: `dist/${TARGET}`,
    emptyOutDir: true,
    assetsDir: "assets",
    target: "es2022",
    modulePreload: false,
    rollupOptions: {
      input: {
        index: resolve(__dirname, "index.html"),
        "nfc-controls": resolve(__dirname, "src/embed.ts"),
      },
      preserveEntrySignatures: "strict",
      output: {
        entryFileNames: "assets/[name]-[hash].js",
        chunkFileNames: "assets/[name]-[hash].js",
        assetFileNames: "assets/[name]-[hash][extname]",
      },
    },
  },
  test: {
    environment: "jsdom",
    include: ["test/**/*.test.{ts,tsx}"],
    css: { include: [/.+/] },
  },
});
