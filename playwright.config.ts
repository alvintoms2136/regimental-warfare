import { defineConfig, devices } from "@playwright/test";

const previewUrl = "http://127.0.0.1:4173";
const publishedUrl = process.env.RED_GORGE_PREVIEW_URL;

export default defineConfig({
  testDir: "tests/e2e",
  use: {
    ...devices["Desktop Chrome"],
    baseURL: publishedUrl || previewUrl,
    trace: "retain-on-failure",
  },
  webServer: publishedUrl ? undefined : {
    command: "npm run build && npm run preview -- --host 127.0.0.1 --port 4173 --strictPort",
    url: previewUrl,
  },
});
