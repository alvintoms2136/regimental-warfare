import { expect, test } from "./browser";
import { chooseNextCommand } from "../../src/ai/policy";
import { applyCampaignCommand, confirmCampaignChoice, createCampaignRun } from "../../src/engine/campaignLog";
import {
  applyExpeditionCommand,
  confirmChapter3Route,
  confirmChapter3Timing,
  confirmChapter3WaveDecision,
  exportExpeditionSave,
  startExpeditionChapter3,
} from "../../src/engine/campaignRoutes";
import type { ExpeditionChapter3Run } from "../../src/engine/campaignRoutes";
import { encodeChallengeCode } from "../../src/engine/challenge";

test("CARD-47 The Ashen Causeway launches from menu, renders 99 hexes + 3 spans + Watch Citadel, and supports challenge code & save restore", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");

  // Launch Battlefield 04 (Ashen Causeway) from main menu
  await page.getByRole("button", { name: /Ashen Causeway/i }).click();
  await page.getByRole("button", { name: "Local two-player" }).click();

  const shell = page.getByTestId("game-shell");
  await expect(shell).toHaveAttribute("data-scenario", "ashen-causeway");
  await expect(shell).toHaveAttribute("data-landscape", "ashen-causeway");
  await expect(page.locator(".hex-tile")).toHaveCount(99);
  await expect(page.locator(".unit-token")).toHaveCount(10);
  await expect(page.locator('[data-hex="E3"]')).toHaveAttribute("data-terrain", "bridge");
  await expect(page.locator('[data-hex="E5"]')).toHaveAttribute("data-terrain", "bridge");
  await expect(page.locator('[data-hex="E7"]')).toHaveAttribute("data-terrain", "bridge");
  await expect(page.locator('[data-hex="J5"]')).toHaveAttribute("data-terrain", "tower");
  await expect(page.locator(".tower-card")).toContainText("Watch Citadel");

  // Give a legal opening move, save in isolated slot, and reload
  await page.locator('[data-unit="C1"]').click();
  await page.locator('[data-hex="E5"]').click();
  await page.getByRole("button", { name: "Move & wait" }).click();
  await expect(page.locator('[data-unit="C1"]')).toHaveAttribute("data-position", "E5");

  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.reload();
  await page.getByRole("button", { name: /Ashen Causeway/i }).click();
  await page.getByRole("button", { name: /Load saved match/i }).click();
  await expect(shell).toHaveAttribute("data-scenario", "ashen-causeway");
  await expect(page.locator('[data-unit="C1"]')).toHaveAttribute("data-position", "E5");

  // Challenge code deep link for AC
  const acCode = encodeChallengeCode({ mapCode: "AC", veteran: false, seed: 3 });
  await page.goto(`/?challenge=${acCode}`);
  await expect(shell).toHaveAttribute("data-scenario", "ashen-causeway");
  await expect(shell).toHaveAttribute("data-challenge", acCode);
  await expect(shell).toHaveAttribute("data-seed", "3");
});

test("CARD-47 Chapter 3 completion continues cleanly into Chapter 4 The Ashen Causeway with carryover muster", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  let run = createCampaignRun(1);
  run = (confirmCampaignChoice(run, { step: "opening_cart", option: "rescue_families" }) as { ok: true; run: typeof run }).run;
  while (run.stage === "red_gorge") {
    const cmd = chooseNextCommand(
      run.redGorge.state,
      run.redGorge.state.activeSide === "attacker" ? "attacker_standard" : "defender_standard",
      run.redGorge.scenario,
    )!;
    run = (applyCampaignCommand(run, cmd) as { ok: true; run: typeof run }).run;
  }
  run = (confirmCampaignChoice(run, { step: "muster_escort", option: "east-guard" }) as { ok: true; run: typeof run }).run;
  run = (confirmCampaignChoice(run, { step: "crossing_flank", option: "north" }) as { ok: true; run: typeof run }).run;
  while (run.stage === "twin_fords" && run.twinFords) {
    const cmd = chooseNextCommand(
      run.twinFords.state,
      run.twinFords.state.activeSide === "attacker" ? "attacker_standard" : "defender_standard",
      run.twinFords.scenario,
    )!;
    run = (applyCampaignCommand(run, cmd) as { ok: true; run: typeof run }).run;
  }
  let exp: ExpeditionChapter3Run = (startExpeditionChapter3(run) as { ok: true; expedition: ExpeditionChapter3Run }).expedition;
  exp = (confirmChapter3Route(exp, "timber_hollow") as { ok: true; expedition: ExpeditionChapter3Run }).expedition;
  exp = (confirmChapter3Timing(exp, "march_early") as { ok: true; expedition: ExpeditionChapter3Run }).expedition;
  while (exp.stage === "stone_gate" && exp.stoneGate) {
    const cmd = chooseNextCommand(
      exp.stoneGate.state,
      exp.stoneGate.state.activeSide === "attacker" ? "attacker_standard" : "defender_standard",
      exp.stoneGate.scenario,
    )!;
    exp = (applyExpeditionCommand(exp, cmd) as { ok: true; expedition: typeof exp }).expedition;
  }
  if (exp.waveEncounter?.stage === "stand_or_withdraw") {
    exp = (confirmChapter3WaveDecision(exp, "withdraw") as { ok: true; expedition: typeof exp }).expedition;
  }
  const saveJson = exportExpeditionSave(exp);

  await page.goto("/");
  await page.getByRole("button", { name: /Campaign/i }).click();
  await page.getByLabel("Import campaign file from menu").setInputFiles({
    name: "ch3-complete.json",
    mimeType: "application/json",
    buffer: Buffer.from(saveJson),
  });
  await expect(page.getByTestId("continue-chapter4-btn")).toBeVisible();
  await page.getByTestId("continue-chapter4-btn").click();

  const shell = page.getByTestId("game-shell");
  await expect(shell).toHaveAttribute("data-scenario", "ashen-causeway");
  await expect(shell).toHaveAttribute("data-landscape", "ashen-causeway");
  await expect(page.locator(".hex-tile")).toHaveCount(99);
  await expect(page.locator(".field-notice")).toContainText("Chapter 4 · The Ashen Causeway mustered");
});

test.describe("CARD-47 mobile layout (390x844)", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("The Ashen Causeway fits 390x844 with zero horizontal overflow", async ({ page }) => {
    await page.goto("/?scenario=ashen-causeway&mode=local_two_player&seed=3");
    await expect(page.getByTestId("game-shell")).toHaveAttribute("data-scenario", "ashen-causeway");
    await expect(page.locator(".hex-tile")).toHaveCount(99);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
