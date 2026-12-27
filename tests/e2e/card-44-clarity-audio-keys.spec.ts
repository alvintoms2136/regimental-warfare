import { expect, test } from "./browser";
import { enemyThreatHexes } from "../../src/engine/movement";
import { createGameState, redGorge } from "../../src/engine/scenario";

test("CARD-44 threat overlay matches engine exactly, audio mix persists separately, and keyboard help opens via ?", async ({ page }) => {
  await page.goto("/?mode=local_two_player&seed=1337");
  const shell = page.getByTestId("game-shell");
  await expect(shell).toBeVisible();
  const initialCmd = await shell.getAttribute("data-command-count");
  const initialRng = await shell.getAttribute("data-rng-state");

  const expected = enemyThreatHexes(redGorge, createGameState(redGorge, 1337), "attacker");

  // Toggle enemy threat overlay via toolbar button
  const threatBtn = page.getByTestId("threat-overlay-btn");
  await expect(threatBtn).toHaveAttribute("aria-pressed", "false");
  await threatBtn.click();
  await expect(threatBtn).toHaveAttribute("aria-pressed", "true");

  // Verify rendered hex attributes match engine enemyThreatHexes verbatim
  const renderedThreat = await page.locator(".hex-tile[data-enemy-threat]").evaluateAll((nodes) =>
    nodes.map((el) => [el.getAttribute("data-hex")!, el.getAttribute("data-enemy-threat")!]).sort((a, b) => a[0].localeCompare(b[0])),
  );
  const expectedEntries = [...expected.all].sort().map((hex) => [
    hex,
    expected.melee.has(hex) && expected.ranged.has(hex)
      ? "both"
      : expected.melee.has(hex)
        ? "melee"
        : "ranged",
  ]);
  expect(renderedThreat).toEqual(expectedEntries);

  // Toggle OFF via 'T' keyboard shortcut
  await page.keyboard.press("t");
  await expect(threatBtn).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator(".hex-tile[data-enemy-threat]")).toHaveCount(0);

  // Toggle ON again via 'T' and confirm zero RNG/command mutation
  await page.keyboard.press("T");
  await expect(threatBtn).toHaveAttribute("aria-pressed", "true");
  await expect(shell).toHaveAttribute("data-command-count", initialCmd!);
  await expect(shell).toHaveAttribute("data-rng-state", initialRng!);

  // Open Audio Mix controls, adjust SFX and Music sliders independently, and verify persistence across reload
  await page.getByTestId("audio-mix-btn").click();
  const mixPanel = page.getByTestId("audio-mix-panel");
  await expect(mixPanel).toBeVisible();
  await page.getByTestId("sfx-volume-slider").fill("35");
  await page.getByTestId("music-volume-slider").fill("20");
  await expect(page.getByTestId("sfx-volume-value")).toHaveText("35%");
  await expect(page.getByTestId("music-volume-value")).toHaveText("20%");

  // Open Keyboard Controls via '?' shortcut and verify accessible dialog & Escape close
  await page.keyboard.press("Escape"); // closes audio mix popover first
  await expect(mixPanel).toHaveCount(0);
  await page.keyboard.press("?");
  const helpDialog = page.getByTestId("keyboard-help-dialog");
  await expect(helpDialog).toBeVisible();
  await expect(helpDialog).toHaveAttribute("aria-labelledby", "keyboard-help-title");
  await expect(helpDialog).toContainText("Toggle the enemy threat overlay");
  await page.keyboard.press("Escape");
  await expect(helpDialog).toBeHidden();

  // Reload and confirm persisted audio mix survived without mutating game saves
  await page.reload();
  await page.getByTestId("audio-mix-btn").click();
  await expect(page.getByTestId("sfx-volume-value")).toHaveText("35%");
  await expect(page.getByTestId("music-volume-value")).toHaveText("20%");
  const mixStorage = await page.evaluate(() => localStorage.getItem("regimental-warfare/audio-mix.v1"));
  expect(JSON.parse(mixStorage!)).toEqual({ sfxGain: 35, musicGain: 20 });
});

test.describe("CARD-44 mobile layout (390x844)", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("threat overlay, audio mix popover, and keyboard help fit 390x844 with zero overflow", async ({ page }) => {
    await page.goto("/?mode=local_two_player&seed=1337");
    await expect(page.getByTestId("game-shell")).toBeVisible();

    await page.getByTestId("threat-overlay-btn").tap();
    await expect(page.locator(".hex-tile[data-enemy-threat]").first()).toBeVisible();

    await page.getByTestId("audio-mix-btn").tap();
    await expect(page.getByTestId("audio-mix-panel")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.getByTestId("audio-mix-btn").tap();

    await page.getByTestId("keyboard-help-btn").tap();
    await expect(page.getByTestId("keyboard-help-dialog")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.getByRole("button", { name: "Return to board" }).tap();
    await expect(page.getByTestId("keyboard-help-dialog")).toBeHidden();
  });
});
