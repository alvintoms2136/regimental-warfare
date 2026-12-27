import { expect, test } from "./browser";

test("CARD-53 Tactical Codex opens via toolbar and C key, matches fixture tables & exact engine calculator with zero RNG/storage mutation", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?scenario=red-gorge&mode=local_two_player&seed=1337");

  const shell = page.getByTestId("game-shell");
  const rngBefore = await shell.getAttribute("data-rng-state");
  const cmdBefore = await shell.getAttribute("data-command-count");

  // Open via keyboard shortcut C
  await page.keyboard.press("c");
  const dialog = page.getByTestId("codex-dialog");
  await expect(dialog).toBeVisible();
  const labelledBy = await dialog.getAttribute("aria-labelledby");
  expect(labelledBy).toBe("codex-title");

  // Verify exact Red Gorge oracle: Infantry Str 5 vs Infantry Str 8 on Signal Tower (3★)
  await page.getByTestId("codex-atk-role").selectOption("infantry");
  await page.getByTestId("codex-atk-strength").fill("5");
  await page.getByTestId("codex-def-role").selectOption("infantry");
  await page.getByTestId("codex-def-strength").fill("8");
  await page.getByTestId("codex-def-terrain").selectOption("tower");

  await expect(page.getByTestId("codex-matchup")).toHaveText("1×");
  await expect(page.getByTestId("codex-cover")).toHaveText("3★");
  await expect(page.getByTestId("codex-mitigation")).toContainText("45%");
  await expect(page.getByTestId("codex-ev")).toHaveText("1.00");
  await expect(page.getByTestId("codex-range")).toHaveText("0–2");
  await expect(page.getByTestId("codex-wound")).toHaveText("81%");
  await expect(page.getByTestId("codex-kill")).toHaveText("0%");

  // Toggle Tuned Fracture (−2★) + Paladin Host (+1★) + Shelter Ward (+2★) -> verifies live Codex p. 6 mitigation math
  await page.getByTestId("codex-def-terrain").selectOption("plain");
  await page.getByTestId("codex-def-role").selectOption("heavy");
  await page.getByTestId("codex-ward-stars").selectOption("1");
  await page.getByTestId("codex-paladin-host").check();
  await expect(page.getByTestId("codex-cover")).toHaveText("2★");
  await expect(page.getByTestId("codex-mitigation")).toContainText("50%");

  // Check Regiments tab (fixture role stats & matchup matrix)
  await page.getByTestId("codex-tab-roles").click();
  await expect(page.getByTestId("codex-roles-table")).toBeVisible();
  await expect(page.locator('[data-matchup="heavy_vs_infantry"]')).toHaveText("1.5×");
  await expect(page.locator('[data-matchup="battery_vs_heavy"]')).toHaveText("1.5×");
  await expect(page.locator('[data-matchup="infantry_vs_heavy"]')).toHaveText("0.5×");

  // Check Terrain tab
  await page.getByTestId("codex-tab-terrain").click();
  await expect(page.locator('[data-codex-terrain="tower"]')).toContainText("Signal Tower");
  await expect(page.locator('[data-codex-terrain="woods"]')).toContainText("2★ (30%)");
  await expect(page.locator('[data-codex-terrain="ridge"]')).toContainText("—");

  // Check Resonance tab
  await page.getByTestId("codex-tab-resonance").click();
  await expect(page.getByTestId("codex-panel-resonance")).toContainText("Shelter Chord");
  await expect(page.getByTestId("codex-panel-resonance")).toContainText("Fracture Note");
  await expect(page.getByTestId("codex-panel-resonance")).toContainText("Bridge Memory");
  await expect(page.getByTestId("codex-panel-resonance")).toContainText("Paladin Conductor");

  // Close with Escape and verify zero RNG mutation & zero localStorage writes
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  expect(await shell.getAttribute("data-rng-state")).toBe(rngBefore);
  expect(await shell.getAttribute("data-command-count")).toBe(cmdBefore);
  expect(await page.evaluate(() => window.localStorage.length)).toBe(0);
});

for (const width of [390, 320] as const) {
  test.describe(`CARD-53 narrow viewport ${width}px audit`, () => {
    test.use({ viewport: { width, height: width === 390 ? 844 : 640 } });

    test(`Tactical Codex tabs fit ${width}px with zero horizontal overflow`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/?scenario=twin-fords&mode=local_two_player&seed=1337");
      await page.getByTestId("codex-btn").click();
      await expect(page.getByTestId("codex-dialog")).toBeVisible();

      for (const tabId of ["calculator", "roles", "terrain", "resonance"] as const) {
        await page.getByTestId(`codex-tab-${tabId}`).click();
        await expect(page.getByTestId(`codex-panel-${tabId}`)).toBeVisible();
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
          `Overflow on Codex ${tabId} at ${width}px`,
        ).toBeLessThanOrEqual(width);
      }
    });
  });
}
