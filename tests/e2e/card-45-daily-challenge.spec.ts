import { expect, test } from "./browser";
import { encodeChallengeCode } from "../../src/engine/challenge";
import { redGorge, stoneGate } from "../../src/engine/scenario";

test("CARD-45 Daily Challenge stays identical across reload, rejects invalid codes, records isolated personal best, and supports deep links", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("menu-tab-challenge").click();

  const dailyCodeEl = page.getByTestId("daily-challenge-code");
  await expect(dailyCodeEl).toBeVisible();
  const dailyCode = (await dailyCodeEl.textContent())!.trim();
  expect(dailyCode).toMatch(/^RWE1-(RG|RGR|TF|TFR2|SG|SGR|AC)-(S|V)-[0-9A-F]{8}-[0-9A-F]{2}$/);

  // Same calendar date produces identical challenge after reload
  await page.reload();
  await page.getByTestId("menu-tab-challenge").click();
  await expect(page.getByTestId("daily-challenge-code")).toHaveText(dailyCode);

  // Invalid and checksum-tampered codes reject cleanly without closing menu
  await page.getByTestId("challenge-code-input").fill("RWE1-BAD-S-00000539-00");
  await page.getByTestId("play-challenge-code-btn").click();
  await expect(page.getByTestId("challenge-code-error")).toContainText("Unknown battlefield code");

  const tampered = dailyCode.slice(0, -1) + (dailyCode.endsWith("0") ? "1" : "0");
  await page.getByTestId("challenge-code-input").fill(tampered);
  await page.getByTestId("play-challenge-code-btn").click();
  await expect(page.getByTestId("challenge-code-error")).toContainText("checksum failed");

  // Launch a valid deterministic Red Gorge challenge code via menu input
  const customCode = encodeChallengeCode({ mapCode: "RG", veteran: false, seed: 1337 });
  await page.getByTestId("challenge-code-input").fill(customCode);
  await page.getByTestId("play-challenge-code-btn").click();

  const shell = page.getByTestId("game-shell");
  await expect(shell).toHaveAttribute("data-challenge", customCode);
  await expect(shell).toHaveAttribute("data-scenario", redGorge.scenarioId);
  await expect(shell).toHaveAttribute("data-seed", "1337");
  await expect(shell).toHaveAttribute("data-mode", "solo_defender");
  await expect(page.getByTestId("match-share-code")).toContainText(customCode);

  // Play to completion by skipping animations & passing turns until Result modal appears
  const skipOrEnd = async () => {
    for (let guard = 0; guard < 12; guard++) {
      if (await page.getByTestId("result-modal").isVisible()) return;
      const skip = page.getByRole("button", { name: "Skip animation" });
      if (await skip.isVisible()) {
        await skip.click();
        continue;
      }
      const endBtn = page.getByTestId("end-turn-btn");
      if (await endBtn.isEnabled()) {
        await endBtn.click();
      } else {
        await page.waitForTimeout(150);
      }
    }
  };
  await skipOrEnd();

  const modal = page.getByTestId("result-modal");
  await expect(modal).toBeVisible();
  await expect(page.getByTestId("result-challenge-summary")).toContainText(customCode);
  await expect(page.getByTestId("result-challenge-best")).toContainText("New personal best!");

  // Verify personal best persisted in isolated storage key without creating skirmish/campaign save keys
  const storageKeys = await page.evaluate(() => Object.keys(localStorage).sort());
  expect(storageKeys).toEqual(["regimental-warfare/challenge-bests.v1"]);
  const storedBest = await page.evaluate(() => JSON.parse(localStorage.getItem("regimental-warfare/challenge-bests.v1")!));
  expect(storedBest[customCode].code).toBe(customCode);

  // Deep-link launch via ?challenge=RWE1-... for Stone Gate Resonance Veteran
  const sgrVetCode = encodeChallengeCode({ mapCode: "SGR", veteran: true, seed: 42 });
  await page.goto(`/?challenge=${sgrVetCode}`);
  await expect(shell).toHaveAttribute("data-challenge", sgrVetCode);
  await expect(shell).toHaveAttribute("data-scenario", stoneGate.scenarioId);
  await expect(shell).toHaveAttribute("data-variant", "stone-gate-resonance-starter");
  await expect(shell).toHaveAttribute("data-difficulty", "veteran");
  await expect(shell).toHaveAttribute("data-seed", "42");
});

test.describe("CARD-45 mobile layout (390x844)", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("Daily Challenge tab and launch fit 390x844 with zero horizontal overflow", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("menu-tab-challenge").tap();
    await expect(page.getByTestId("daily-challenge-panel")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

    await page.getByTestId("play-daily-challenge-btn").tap();
    await expect(page.getByTestId("game-shell")).toHaveAttribute("data-challenge", /^RWE1-/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
