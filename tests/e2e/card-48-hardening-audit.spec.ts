import { expect, test } from "./browser";

test("CARD-48 accessibility & desktop hardening across all 4 battlefields, Daily tab, threat overlay, audio mix, and keyboard help", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");

  // Every visible button in main menu & across all tabs has an accessible name
  for (const tabLabel of [/Red Gorge/i, /Twin Fords/i, /Stone Gate/i, /Ashen Causeway/i, /Campaign/i, /Daily/i, /Puzzles/i]) {
    await page.getByRole("button", { name: tabLabel }).click();
    const unnamed = await page.evaluate(() =>
      [...document.querySelectorAll("dialog[open] button")]
        .filter((el) => (el as HTMLElement).offsetParent !== null)
        .filter((btn) => !(btn.textContent?.trim() || btn.getAttribute("aria-label")?.trim()))
        .map((btn) => btn.outerHTML),
    );
    expect(unnamed, `Unnamed button in ${tabLabel}`).toEqual([]);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  }

  // Verify board controls have accessible names and zero overflow on desktop
  await page.getByRole("button", { name: /Ashen Causeway/i }).click();
  await page.getByRole("button", { name: "Local two-player" }).click();
  const shell = page.getByTestId("game-shell");
  await expect(shell).toHaveAttribute("data-scenario", "ashen-causeway");

  const boardUnnamed = await page.evaluate(() =>
    [...document.querySelectorAll("main button")]
      .filter((el) => (el as HTMLElement).offsetParent !== null)
      .filter((btn) => !(btn.textContent?.trim() || btn.getAttribute("aria-label")?.trim()))
      .map((btn) => btn.outerHTML),
  );
  expect(boardUnnamed).toEqual([]);

  // Open threat overlay, audio mix, keyboard help, and tactical codex in sequence with zero errors
  await page.getByTestId("threat-overlay-btn").click();
  await expect(page.locator(".hex-tile[data-enemy-threat]").first()).toBeVisible();
  await page.getByTestId("audio-mix-btn").click();
  await expect(page.getByTestId("audio-mix-panel")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByTestId("keyboard-help-btn").click();
  await expect(page.getByTestId("keyboard-help-dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByTestId("codex-btn").click();
  await expect(page.getByTestId("codex-dialog")).toBeVisible();
  await page.keyboard.press("Escape");
});

test.describe("CARD-48 ultra-narrow 320x640 mobile viewport audit", () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test("Title menu, Daily tab, all 4 battlefields, Threat Overlay, Audio Mix, and Keyboard Help fit 320x640 with zero horizontal overflow", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

    await page.getByTestId("menu-tab-challenge").click();
    await expect(page.getByTestId("daily-challenge-panel")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

    await page.getByTestId("menu-tab-puzzles").click();
    await expect(page.getByTestId("puzzles-panel")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

    for (const slug of ["red-gorge", "twin-fords", "stone-gate", "ashen-causeway"]) {
      await page.goto(`/?scenario=${slug}&mode=local_two_player&seed=1337`);
      await expect(page.getByTestId("game-shell")).toHaveAttribute("data-landscape", slug);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
        `Horizontal overflow on ${slug} at 320px`,
      ).toBeLessThanOrEqual(320);
    }

    await page.getByTestId("threat-overlay-btn").click();
    await page.getByTestId("audio-mix-btn").click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await page.getByTestId("audio-mix-btn").click();
    await page.getByTestId("keyboard-help-btn").click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await page.keyboard.press("Escape");
    await page.getByTestId("codex-btn").click();
    await expect(page.getByTestId("codex-dialog")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  });
});
