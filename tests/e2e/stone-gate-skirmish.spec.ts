import { expect, test } from "./browser";

test("CARD-41 The Stone Gate launches from the main menu with opt-in Resonance, Veteran AI, isolated saves and JSON import", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const menu = page.locator("dialog.match-menu");
  await expect(menu).toBeVisible();

  // Select 03 The Stone Gate in the title menu and verify landscape + Resonance + Veteran toggles
  await menu.getByRole("button", { name: /The Stone Gate/ }).click();
  await expect(menu).toHaveAttribute("data-landscape", "stone-gate");
  const magic = menu.getByRole("checkbox", { name: "Resonance Magic" });
  const veteran = menu.getByRole("checkbox", { name: "Veteran AI for new solo matches" });
  await expect(magic).not.toBeChecked();
  await expect(veteran).not.toBeChecked();

  // Launch Stone Gate Solo Attacker with both Resonance Magic and Veteran AI enabled
  await magic.check();
  await veteran.check();
  await menu.getByRole("button", { name: "Play Solo Attacker" }).click();

  const shell = page.getByTestId("game-shell");
  await expect(shell).toHaveAttribute("data-scenario", "stone-gate");
  await expect(shell).toHaveAttribute("data-landscape", "stone-gate");
  await expect(shell).toHaveAttribute("data-variant", "stone-gate-resonance-starter");
  await expect(shell).toHaveAttribute("data-mode", "solo_attacker");
  await expect(shell).toHaveAttribute("data-difficulty", "veteran");
  await expect(page.locator("[data-hex]")).toHaveCount(99);
  await expect(page.locator('[data-hex="J5"]')).toHaveAttribute("data-terrain", "tower");
  await expect(page.getByTestId("round-indicator")).toContainText("Round 1 / 7");
  await expect(page.getByTestId("quartz-attacker")).toContainText("2");
  await expect(page.getByTestId("quartz-defender")).toContainText("2");

  // Give an order, save in isolated Stone Gate Resonance slot, and export JSON
  await page.locator('[data-unit="N1"]').click();
  await page.getByRole("button", { name: /Wait \(Tune\)/ }).click();
  await expect(shell).toHaveAttribute("data-command-count", "1");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Saved in this browser.");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export JSON" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("stone-gate-stone-gate-resonance-starter-save.json");
  const exportedPath = await download.path();
  if (!exportedPath) throw new Error("Missing Stone Gate Resonance exported JSON");

  // Verify baseline Stone Gate has an isolated empty save slot and can be launched via URL query
  await page.goto("/?scenario=stone-gate&mode=solo_attacker&seed=1337");
  await expect(shell).toHaveAttribute("data-scenario", "stone-gate");
  await expect(shell).toHaveAttribute("data-command-count", "0");
  await expect(shell).toHaveAttribute("data-difficulty", "standard");
  await expect(page.getByTestId("quartz-attacker")).toHaveCount(0);
  await page.getByRole("button", { name: "Load", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("No saved match");

  // Import the Stone Gate Resonance Veteran save while standing on Red Gorge
  await page.goto("/?seed=1337");
  await expect(shell).toHaveAttribute("data-scenario", "red-gorge-redoubt");
  await page.getByLabel("Import match file").setInputFiles(exportedPath);
  await expect(page.getByRole("status")).toHaveText("Match restored.");
  await expect(shell).toHaveAttribute("data-scenario", "stone-gate");
  await expect(shell).toHaveAttribute("data-variant", "stone-gate-resonance-starter");
  await expect(shell).toHaveAttribute("data-difficulty", "veteran");
  await expect(shell).toHaveAttribute("data-command-count", "1");
  await expect(page.locator('[data-unit="N1"]')).toHaveAttribute("data-readiness", "tuned");
});

test("CARD-41 Twin Fords victory advances via Next battle to The Stone Gate and fits 390x844 mobile cleanly", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");

  // Verify 4-button battle-picker wraps cleanly with zero horizontal overflow on 390x844 phone
  const menu = page.locator("dialog.match-menu");
  await expect(menu).toBeVisible();
  const menuOverflow = await menu.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(menuOverflow).toBeLessThanOrEqual(0);
  await menu.getByRole("button", { name: /The Stone Gate/ }).click();
  await menu.getByRole("button", { name: "Play Solo Attacker" }).click();
  const boardOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(boardOverflow).toBeLessThanOrEqual(0);

  // Verify Twin Fords local victory exposes "Next battle · The Stone Gate" keeping the same seed
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?scenario=twin-fords&mode=local_two_player&seed=1337");
  const endTurn = () => page.getByTestId("end-turn-btn").click();
  const moveWait = async (unitId: string, hex: string) => {
    await page.locator(`[data-unit="${unitId}"]`).click();
    await page.locator(`[data-hex="${hex}"]`).click();
    await page.getByRole("button", { name: "Move & wait" }).click();
  };
  await moveWait("N1", "F3");
  await endTurn();
  await moveWait("GN", "J2");
  await endTurn();
  await moveWait("N1", "H4");
  await endTurn();
  await moveWait("BR", "I8");
  await moveWait("SC", "I2");
  await endTurn();
  await page.locator('[data-unit="N1"]').click();
  await page.locator('[data-hex="J5"]').click();
  await page.getByRole("button", { name: /Capture/ }).click();
  await endTurn();
  await endTurn();
  await page.locator('[data-unit="N1"]').click();
  await page.getByRole("button", { name: /Capture/ }).click();

  const result = page.getByTestId("result-modal");
  await expect(result).toBeVisible();
  await result.getByRole("button", { name: "Next battle · The Stone Gate" }).click();
  const shell = page.getByTestId("game-shell");
  await expect(shell).toHaveAttribute("data-scenario", "stone-gate");
  await expect(shell).toHaveAttribute("data-seed", "1337");
  await expect(shell).toHaveAttribute("data-mode", "local_two_player");
});
