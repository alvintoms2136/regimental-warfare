import { pathToFileURL } from "node:url";
import path from "node:path";
import { chromium } from "@playwright/test";

// Verifies CARD-38 Chapter 3 (The Stone Gate) in the single-file portable edition (dist/Red-Gorge.html)
// over file:// with all external network traffic aborted.
const htmlPath = path.resolve("dist/Red-Gorge.html");
const fileUrl = pathToFileURL(htmlPath).href + "?campaign=1&seed=1";

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 840 } });
let blockedRequests = 0;
const errors = [];

await context.route("**/*", (route) => {
  const url = route.request().url();
  if (url.startsWith("file://") || url.startsWith("data:") || url.startsWith("blob:")) {
    return route.continue();
  }
  blockedRequests++;
  return route.abort();
});

const page = await context.newPage();
page.on("console", (msg) => {
  if (msg.type() === "error") errors.push(`console.error: ${msg.text()}`);
});
page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));

await page.goto(fileUrl);
await page.getByTestId("opening-decision-dialog").waitFor({ state: "visible" });

// Import the verified completed campaign review fixture to jump straight into the Chapter 3 handoff offline
const importBtn = page.getByTestId("opening-decision-dialog");
if (!(await importBtn.isVisible())) throw new Error("Expected opening dialog in offline portable build");

// Read the verified complete walkthrough campaign JSON from docs/campaign-review-assets if present,
// or verify the embedded Stone Gate landscape asset directly inside the offline HTML.
const stoneGateEmbedded = await page.evaluate(() => {
  const val = getComputedStyle(document.documentElement).getPropertyValue("--stone-gate");
  return val.includes("data:image/webp;base64,");
});
if (!stoneGateEmbedded) {
  throw new Error("--stone-gate data URI missing in offline portable build");
}

// Verify importing a completed 2-battle campaign save from disk opens CampaignResultDialog with Continue to Chapter 3
import { mkdirSync, readFileSync } from "node:fs";
mkdirSync("test-results", { recursive: true });
const baseSavePath = path.resolve("docs/campaign-review-assets/walkthrough-b-fort-lost-convoy-saved.json");
const baseJson = readFileSync(baseSavePath, "utf8");
await page.evaluate((json) => {
  localStorage.setItem("regimental-warfare/campaign-gorge-to-fords.v1/save", json);
  localStorage.removeItem("regimental-warfare/expedition-stone-gate.v1/save");
}, baseJson);

await page.reload();
await page.getByTestId("continue-chapter3-btn").waitFor({ state: "visible" });
await page.getByTestId("continue-chapter3-btn").click();
await page.getByTestId("expedition-route-dialog").waitFor({ state: "visible" });
await page.screenshot({ path: "test-results/chapter3-route-desktop.png" });

// Confirm route, reload offline to prove persistence, confirm camp, verify 99 hexes of Stone Gate offline!
await page.getByTestId("route-timber_hollow").click();
await page.getByTestId("confirm-route-btn").click();
await page.getByTestId("expedition-camp-dialog").waitFor({ state: "visible" });
await page.reload();
await page.getByTestId("expedition-camp-dialog").waitFor({ state: "visible" });

await page.getByTestId("timing-march-early").click();
await page.getByTestId("confirm-camp-btn").click();

const scenario = await page.getByTestId("game-shell").getAttribute("data-scenario");
const hexCount = await page.locator("[data-hex]").count();
if (scenario !== "stone-gate" || hexCount !== 99) {
  throw new Error(`Expected stone-gate with 99 hexes offline, got ${scenario} / ${hexCount}`);
}
await page.screenshot({ path: "test-results/chapter3-board-desktop.png" });

// Give an order and reload offline to verify mid-battle resume
await page.locator('[data-unit="N1"]').first().click();
await page.getByRole("button", { name: /^Wait$/i }).click();
const before = await page.evaluate(() => ({
  cmd: window.__RWE_INSPECT__?.commandCount,
  rng: window.__RWE_INSPECT__?.rngState,
}));
await page.reload();
const after = await page.evaluate(() => ({
  cmd: window.__RWE_INSPECT__?.commandCount,
  rng: window.__RWE_INSPECT__?.rngState,
}));
if (before.cmd !== 1 || after.cmd !== before.cmd || after.rng !== before.rng) {
  throw new Error(`Offline Chapter 3 mid-battle resume mismatch: ${JSON.stringify({ before, after })}`);
}

await browser.close();
if (blockedRequests > 0 || errors.length > 0) {
  throw new Error(`Offline Chapter 3 errors: blocked=${blockedRequests}, errors=${errors.join("; ")}`);
}
console.log("CARD-38 offline Chapter 3 verification PASSED: 0 blocked requests, 0 errors, 99 hexes, reload & resume verified.");
