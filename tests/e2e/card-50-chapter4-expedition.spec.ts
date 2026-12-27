import { expect, test } from "./browser";
import { chooseNextCommand } from "../../src/ai/policy";
import { applyCampaignCommand, confirmCampaignChoice, createCampaignRun } from "../../src/engine/campaignLog";
import {
  applyChapter4Command,
  applyExpeditionCommand,
  confirmChapter3Route,
  confirmChapter3Timing,
  confirmChapter3WaveDecision,
  exportExpeditionSave,
  startChapter4Expedition,
  startExpeditionChapter3,
  type ExpeditionChapter3Run,
} from "../../src/engine/campaignRoutes";

function buildChapter3Finished(seed: number): ExpeditionChapter3Run {
  let run = createCampaignRun(seed);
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
  let exp = (startExpeditionChapter3(run) as { ok: true; expedition: ExpeditionChapter3Run }).expedition;
  exp = (confirmChapter3Route(exp, "timber_hollow") as { ok: true; expedition: ExpeditionChapter3Run }).expedition;
  exp = (confirmChapter3Timing(exp, "march_early") as { ok: true; expedition: ExpeditionChapter3Run }).expedition;
  while (exp.stage === "stone_gate" && exp.stoneGate) {
    const cmd = chooseNextCommand(
      exp.stoneGate.state,
      exp.stoneGate.state.activeSide === "attacker" ? "attacker_standard" : "defender_standard",
      exp.stoneGate.scenario,
    )!;
    exp = (applyExpeditionCommand(exp, cmd) as { ok: true; expedition: ExpeditionChapter3Run }).expedition;
  }
  if (exp.waveEncounter?.stage === "stand_or_withdraw") {
    exp = (confirmChapter3WaveDecision(exp, "withdraw") as { ok: true; expedition: ExpeditionChapter3Run }).expedition;
  }
  return exp;
}

function buildChapter4Victory(): ExpeditionChapter3Run {
  for (let seed = 1; seed <= 30; seed++) {
    let exp = (startChapter4Expedition(buildChapter3Finished(seed)) as { ok: true; expedition: ExpeditionChapter3Run }).expedition;
    while (exp.stage === "ashen_causeway" && exp.ashenCauseway) {
      const cmd = chooseNextCommand(
        exp.ashenCauseway.state,
        exp.ashenCauseway.state.activeSide === "attacker" ? "attacker_standard" : "defender_standard",
        exp.ashenCauseway.scenario,
      )!;
      exp = (applyChapter4Command(exp, cmd) as { ok: true; expedition: ExpeditionChapter3Run }).expedition;
    }
    if (exp.ashenCausewayOutcome?.winner === "attacker") return exp;
  }
  throw new Error("Could not find a Chapter 4 victory seed");
}

test("CARD-50 Chapter 4 persists across orders, reload & resume, and shows Watch Citadel Honours & Chapter 4 epilogue", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const ch3Save = exportExpeditionSave(buildChapter3Finished(1));

  await page.goto("/");
  await page.getByRole("button", { name: /Campaign/i }).click();
  await page.getByLabel("Import campaign file from menu").setInputFiles({
    name: "ch3-complete.json",
    mimeType: "application/json",
    buffer: Buffer.from(ch3Save),
  });
  await page.getByTestId("continue-chapter4-btn").click();

  const shell = page.getByTestId("game-shell");
  await expect(shell).toHaveAttribute("data-scenario", "ashen-causeway");
  await expect(shell).toHaveAttribute("data-campaign-stage", "ch4:ashen_causeway");
  await expect(page.getByTestId("expedition-controls")).toContainText("Chapter 4 · Ashen Causeway");

  // Issue a legal Chapter 4 order and verify checkpoint survives browser reload & menu resume
  await page.locator('[data-unit="C1"]').click();
  await page.locator('[data-hex="E5"]').click();
  await page.getByRole("button", { name: "Move & wait" }).click();
  await expect(page.locator('[data-unit="C1"]')).toHaveAttribute("data-position", "E5");
  const rngBeforeReload = await shell.getAttribute("data-rng-state");

  await page.reload();
  await page.getByRole("button", { name: /Campaign/i }).click();
  await expect(page.getByRole("button", { name: "Resume campaign" })).toBeVisible();
  await page.getByRole("button", { name: "Resume campaign" }).click();
  await expect(shell).toHaveAttribute("data-scenario", "ashen-causeway");
  await expect(shell).toHaveAttribute("data-campaign-stage", "ch4:ashen_causeway");
  await expect(page.locator('[data-unit="C1"]')).toHaveAttribute("data-position", "E5");
  await expect(shell).toHaveAttribute("data-rng-state", rngBeforeReload!);

  // Import a completed victorious 4-chapter expedition JSON and inspect Epilogue & Watch Citadel Honours
  const ch4Victory = buildChapter4Victory();
  const ch4VictoryJson = exportExpeditionSave(ch4Victory);
  await page.getByLabel("Import Chapter 3 expedition file").setInputFiles({
    name: "ch4-victory.json",
    mimeType: "application/json",
    buffer: Buffer.from(ch4VictoryJson),
  });

  const dialog = page.getByTestId("expedition-result-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("data-ashen-causeway-outcome", "victory");
  await expect(dialog).toHaveAttribute("data-arc-ending-id", /citadel_taken_convoy_(saved|lost)/);
  await expect(dialog).toContainText("Watch Citadel Seized");
  await expect(dialog).toContainText("Watch Citadel Honours");
  await expect(dialog).toContainText("Export 4-battle JSON");
  await expect(dialog.locator('[data-honour-id="watch-citadel-victor"]').first()).toBeVisible();
  await expect(page.getByTestId("continue-chapter4-btn")).toHaveCount(0);
});

test.describe("CARD-50 mobile layout (390x844)", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("Chapter 4 epilogue dialog and Memorial fit 390x844 with zero horizontal overflow", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const ch4VictoryJson = exportExpeditionSave(buildChapter4Victory());
    await page.goto("/");
    await page.getByRole("button", { name: /Campaign/i }).click();
    await page.getByLabel("Import campaign file from menu").setInputFiles({
      name: "ch4-victory.json",
      mimeType: "application/json",
      buffer: Buffer.from(ch4VictoryJson),
    });
    const dialog = page.getByTestId("expedition-result-dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute("data-ashen-causeway-outcome", "victory");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await dialog.getByRole("button", { name: "View battlefield" }).click();
    await page.getByTestId("open-memorial-btn").click();
    await expect(page.getByTestId("memorial-dialog")).toBeVisible();
    await expect(page.getByTestId("memorial-dialog")).toContainText("Watch Citadel Honours");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
