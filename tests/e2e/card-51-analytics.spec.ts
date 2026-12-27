import { expect, test } from "./browser";
import replays from "../../fixtures/replays/red-gorge.v1.json" with { type: "json" };
import { exportSave, readCommand } from "../../src/engine/replay";
import { redGorge } from "../../src/engine/scenario";
import type { Command } from "../../src/engine/types";

const golden = replays[0]!;
const goldenCommands = golden.commands.map(readCommand).filter((c): c is Command => c !== null);

test("CARD-51 Match Analytics displays in ResultDialog and updates live during Replay Theater scrubbing without mutating RNG", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const saveJson = exportSave(redGorge, golden.seed, "local_two_player", goldenCommands);

  await page.goto("/?board=1&mode=local_two_player&seed=1");
  await page.getByLabel("Import match file").setInputFiles({
    name: "golden-analytics.json",
    mimeType: "application/json",
    buffer: Buffer.from(saveJson),
  });

  const modal = page.getByTestId("result-modal");
  await expect(modal).toBeVisible();

  // Toggle Match Analytics open inside ResultDialog
  const toggle = page.getByTestId("result-analytics-toggle");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");

  const analytics = modal.getByTestId("match-analytics");
  await expect(analytics).toBeVisible();
  await expect(analytics.getByTestId("analytics-side-attacker")).toBeVisible();
  await expect(analytics.getByTestId("analytics-side-defender")).toBeVisible();
  await expect(analytics.getByTestId("analytics-rounds")).toBeVisible();
  await expect(analytics.getByTestId("analytics-regiments")).toBeVisible();
  await expect(analytics.locator('[data-analytics-unit="FC"]')).toBeVisible();

  // Open Replay Theater and verify scrubbing updates cumulative telemetry without mutating live shell RNG
  const shell = page.getByTestId("game-shell");
  const rngBefore = await shell.getAttribute("data-rng-state");
  const countBefore = await shell.getAttribute("data-command-count");

  await page.getByTestId("result-replay-btn").click();
  const theater = page.getByTestId("replay-theater");
  await expect(theater).toBeVisible();
  await page.getByTestId("replay-analytics-btn").click();
  await expect(theater.getByTestId("match-analytics")).toBeVisible();
  const fullOrders = await theater.getByTestId("match-analytics").getAttribute("data-orders-analyzed");
  expect(Number(fullOrders)).toBe(golden.commands.length);

  await page.getByTestId("replay-first-btn").click();
  await expect(theater.getByTestId("match-analytics")).toHaveAttribute("data-orders-analyzed", "0");
  await expect(theater.getByTestId("analytics-attacker-damage")).toContainText("0");

  await page.getByTestId("replay-last-btn").click();
  await expect(theater.getByTestId("match-analytics")).toHaveAttribute("data-orders-analyzed", String(golden.commands.length));

  await page.getByTestId("replay-exit-btn").click();
  await expect(shell).toHaveAttribute("data-rng-state", rngBefore!);
  await expect(shell).toHaveAttribute("data-command-count", countBefore!);
});

test.describe("CARD-51 mobile layout (390x844)", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("Match Analytics inside ResultDialog and Replay Theater fit 390x844 with zero horizontal overflow", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const saveJson = exportSave(redGorge, golden.seed, "local_two_player", goldenCommands);

    await page.goto("/?board=1&mode=local_two_player&seed=1");
    await page.getByLabel("Import match file").setInputFiles({
      name: "golden-mobile.json",
      mimeType: "application/json",
      buffer: Buffer.from(saveJson),
    });

    await page.getByTestId("result-analytics-toggle").click();
    await expect(page.getByTestId("result-modal").getByTestId("match-analytics")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

    await page.getByTestId("result-replay-btn").click();
    await page.getByTestId("replay-analytics-btn").click();
    await expect(page.getByTestId("replay-theater").getByTestId("match-analytics")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
