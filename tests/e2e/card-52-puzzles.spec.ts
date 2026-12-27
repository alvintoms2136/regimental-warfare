import { expect, test } from "./browser";

test("CARD-52 Puzzles tab lists all 4 drills, enforces lazy storage, handles failure/retry and solves with persistence", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");

  // Opening menu and viewing Puzzles tab must NOT write anything to localStorage lazily
  await page.getByTestId("menu-tab-puzzles").click();
  await expect(page.getByTestId("puzzles-panel")).toBeVisible();
  await expect(page.getByTestId("puzzles-progress")).toContainText("0 / 4 drills solved");
  for (const id of [
    "banner-aura-kill",
    "fracture-the-tower-clock",
    "paladins-last-stand",
    "bridge-memory-crossing",
  ]) {
    await expect(page.getByTestId(`puzzle-card-${id}`)).toBeVisible();
  }
  const storageBeforeSolve = await page.evaluate(() => window.localStorage.length);
  expect(storageBeforeSolve).toBe(0);

  // Launch Drill 2: Fracture the Tower Clock — try naive ordinary attack first -> FAILED
  await page.getByTestId("play-puzzle-fracture-the-tower-clock").click();
  const shell = page.getByTestId("game-shell");
  await expect(shell).toHaveAttribute("data-puzzle", "fracture-the-tower-clock");
  await expect(shell).toHaveAttribute("data-puzzle-status", "in_progress");

  // Select WB and attack S1 ordinarily (fails to kill through 4★ cover)
  await page.locator('[data-unit="WB"]').click();
  await page.locator('[data-unit="S1"]').click();
  await page.getByRole("button", { name: /^Attack Goblin Skirmishers/i }).click();
  await expect(shell).toHaveAttribute("data-puzzle-status", "failed");
  await expect(page.getByTestId("puzzle-status")).toContainText("Drill failed");

  // Retry drill, reveal hint, then cast Tuned Fracture Note -> SOLVED
  await page.getByTestId("puzzle-reset-btn").click();
  await expect(shell).toHaveAttribute("data-puzzle-status", "in_progress");
  await page.getByTestId("puzzle-hint").locator("summary").click();
  await expect(page.getByTestId("puzzle-hint")).toContainText("Fracture Note");

  await page.locator('[data-unit="WB"]').click();
  await page.locator('[data-unit="S1"]').click();
  await page.getByRole("button", { name: /Cast Fracture Note/i }).click();
  await expect(shell).toHaveAttribute("data-puzzle-status", "solved");
  await expect(page.getByTestId("puzzle-status")).toContainText("Drill solved (1 order)");
  await expect(page.getByTestId("tower-cp")).toContainText("20");

  // Advance to Drill 3 (Paladin's Last Stand) via Next button and solve with Conduct Resonance
  await page.getByTestId("puzzle-next-btn").click();
  await expect(shell).toHaveAttribute("data-puzzle", "paladins-last-stand");
  await page.locator('[data-unit="FC"]').click();
  await page.getByTestId("conduct-btn").click();
  await expect(shell).toHaveAttribute("data-puzzle-status", "solved");
  await expect(page.locator('[data-unit="FC"]')).toHaveAttribute("data-strength", "3");
  await expect(page.locator('[data-unit="N1"]')).toHaveAttribute("data-strength", "1");

  // Advance to Drill 4 (Bridge Memory Crossing) and solve via Imprint Bridge Memory -> FC cross
  await page.getByTestId("puzzle-next-btn").click();
  await expect(shell).toHaveAttribute("data-puzzle", "bridge-memory-crossing");
  await page.locator('[data-unit="N1"]').click();
  await page.locator('[data-hex="F3"]').click();
  await page.getByTestId("imprint-bridge-btn").click();
  await expect(shell).toHaveAttribute("data-puzzle-status", "in_progress");

  await page.locator('[data-unit="FC"]').click();
  await page.locator('[data-hex="G3"]').click();
  await page.getByRole("button", { name: /Move \+ Wait/i }).click();
  await expect(shell).toHaveAttribute("data-puzzle-status", "solved");
  await expect(page.locator('[data-unit="FC"]')).toHaveAttribute("data-strength", "1");

  // Reload and verify isolated persistence in regimental-warfare/puzzles.v1
  await page.reload();
  await page.getByTestId("menu-tab-puzzles").click();
  await expect(page.getByTestId("puzzles-progress")).toContainText("3 / 4 drills solved");
  await expect(page.getByTestId("puzzle-solved-fracture-the-tower-clock")).toBeVisible();
  await expect(page.getByTestId("puzzle-solved-paladins-last-stand")).toBeVisible();
  await expect(page.getByTestId("puzzle-solved-bridge-memory-crossing")).toBeVisible();

  const storedKeys = await page.evaluate(() => Object.keys(window.localStorage));
  expect(storedKeys).toEqual(["regimental-warfare/puzzles.v1"]);
});

test.describe("CARD-52 mobile 390x844 tactical puzzle walkthrough", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("deep-links to Banner Aura Kill on 390x844 with zero overflow and solves in 2 orders", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/?puzzle=banner-aura-kill");

    const shell = page.getByTestId("game-shell");
    await expect(shell).toHaveAttribute("data-puzzle", "banner-aura-kill");
    await expect(shell).toHaveAttribute("data-puzzle-status", "in_progress");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

    // Move FC to D4 (Wait) then B1 attacks G1 with Banner Aura
    await page.locator('[data-unit="FC"]').click();
    await page.locator('[data-hex="D4"]').click();
    await page.getByRole("button", { name: /Move & wait/i }).click();
    await expect(shell).toHaveAttribute("data-puzzle-status", "in_progress");

    await page.locator('[data-unit="B1"]').click();
    await page.locator('[data-unit="G1"]').click();
    await page.getByRole("button", { name: /^Attack Town Guard/i }).click();

    await expect(shell).toHaveAttribute("data-puzzle-status", "solved");
    await expect(page.getByTestId("puzzle-status")).toContainText("Drill solved (2 orders)");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
