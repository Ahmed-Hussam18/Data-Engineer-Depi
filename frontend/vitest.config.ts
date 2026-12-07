import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    // .tsx tests render React components (e.g. the assistant Markdown
    // renderer) with react-dom/server — no DOM environment required.
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
  },
});
