import { readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vitest/config";
import react from "@vitejs/plugin-react";

// Convex Auth hashes passwords in WebAssembly. Convex's bundler loads the .wasm file as a module;
// the Convex tests need Vite to do the same.
const wasmModule: Plugin = {
  name: "wasm-module",
  enforce: "pre",
  load(id) {
    const [file] = id.split("?");
    if (!file.endsWith(".wasm")) return null;
    const base64 = readFileSync(file).toString("base64");
    return [
      `const bytes = Uint8Array.from(atob("${base64}"), (char) => char.charCodeAt(0));`,
      "export default new WebAssembly.Module(bytes);",
    ].join("\n");
  },
};

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    // Vite 6's browser list. Vite 8's default drops the responsive layout on Safari before 16.4.
    target: ["es2020", "edge88", "firefox78", "chrome87", "safari14"],
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "frontend",
          globals: true,
          environment: "jsdom",
          include: ["src/**/?(*.)test.ts?(x)"],
        },
      },
      {
        plugins: [wasmModule],
        test: {
          name: "convex",
          environment: "edge-runtime",
          env: { CONVEX_CLOUD_URL: "https://annedora-test.convex.cloud" },
          include: ["convex/**/*.test.ts"],
          // These packages ship test helpers as TypeScript, so Vite has to process them.
          server: {
            deps: {
              inline: ["convex-test", "@convex-dev/auth", "@convex-dev/rate-limiter", "@convex-dev/batch-worker", "password-hash-wasm"],
            },
          },
        },
      },
    ],
  },
});
