import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "omit-fixture-test-oracles",
      apply: "build",
      enforce: "pre",
      transform(source, id) {
        // The reference cases belong to the test suites. Keep all game data in the same fixtures.
        if (!/\/fixtures\/(red-gorge|resonance-variant|resonance-v2|tactical-puzzles)\.v1\.json$/.test(id)) return;
        const { referenceOracles, ...runtime } = JSON.parse(source);
        if (referenceOracles) return JSON.stringify(runtime);
      },
    },
  ],
  build: {
    // scripts/portable.mjs deliberately inlines one single ES module chunk for the offline HTML build (~156 KB gzipped).
    chunkSizeWarningLimit: 650,
  },
  test: {
    include: ["tests/**/*.test.{ts,tsx}"],
  },
});
