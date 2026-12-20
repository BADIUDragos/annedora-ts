import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    // Vite 6's browser list. Vite 8's default drops the responsive layout on Safari before 16.4.
    target: ["es2020", "edge88", "firefox78", "chrome87", "safari14"],
  },
  test: {
    globals: true,
    environment: "jsdom",
    include: ["**/?(*.)test.ts?(x)"],
  },
});
