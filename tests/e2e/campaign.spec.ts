import type { Page } from "@playwright/test";
import { chooseNextCommand } from "../../src/ai/policy";
import {
  applyCampaignCommand,
  confirmCampaignChoice,
  createCampaignRun,
  exportCampaignSave,
} from "../../src/engine/campaignLog";
import type { CampaignRun } from "../../src/engine/campaignLog";
import { exportSave } from "../../src/engine/replay";
import { redGorge, twinFords } from "../../src/engine/scenario";
import type { Command } from "../../src/engine/types";
import { expect, test } from "./browser";

function findCampaignPathByEnding(
  targetEnding: "fort_taken_convoy_saved" | "fort_taken_convoy_lost" | "fort_lost_convoy_saved",
  options: {
    readonly cart: "rescue_families" | "keep_cart";
    readonly escort: "west-guard" | "east-guard";
    readonly flank: "north" | "south";
    readonly rgWinner?: "defender" | "attacker";
  },
): {
  readonly seed: number;
  readonly musterJson: string;
  readonly preFinalJson: string;
  readonly finalOrder: Command;
  readonly attackerCommands: readonly Command[];
  readonly expectedEndingRun: CampaignRun;
} {
  for (let seed = 1; seed <= 200; seed++) {
    let run: CampaignRun = createCampaignRun(seed);
    const opened = confirmCampaignChoice(run, { step: "opening_cart", option: options.cart });
    if (!opened.ok) throw new Error(opened.error);
    run = opened.run;
    for (let step = 0; step < 120 && run.stage === "red_gorge"; step++) {
      const battle = run.redGorge;
      const policy = battle.state.activeSide === "defender" ? "defender_standard" : "attacker_standard";
      const order = chooseNextCommand(battle.state, policy, battle.scenario)!;
      const next = applyCampaignCommand(run, order);
      if (!next.ok) throw new Error(next.error);
      run = next.run;
    }
    if (run.stage !== "muster") continue;
    if (options.rgWinner && run.redGorge.state.outcome?.winner !== options.rgWinner) continue;
    const musterJson = exportCampaignSave(run);
    const esc = confirmCampaignChoice(run, { step: "muster_escort", option: options.escort });
    if (!esc.ok) throw new Error(esc.error);
    const dep = confirmCampaignChoice(esc.run, { step: "crossing_flank", option: options.flank });
    if (!dep.ok) throw new Error(dep.error);
    let tfRun = dep.run;
    let prevHumanRun: CampaignRun | null = null;
    let lastHumanCommand: Command | null = null;
    const attackerCommands: Command[] = [];
    for (let step = 0; step < 160 && tfRun.stage === "twin_fords"; step++) {
      const battle = tfRun.twinFords!;
      const policy = battle.state.activeSide === "defender" ? "defender_standard" : "attacker_standard";
      const order = chooseNextCommand(battle.state, policy, battle.scenario)!;
      if (battle.state.activeSide === "attacker") {
        prevHumanRun = tfRun;
        lastHumanCommand = order;
        attackerCommands.push(order);
      }
      const next = applyCampaignCommand(tfRun, order);
      if (!next.ok) throw new Error(next.error);
      tfRun = next.run;
    }
    if (tfRun.stage === "complete" && tfRun.ending?.endingId === targetEnding && prevHumanRun && lastHumanCommand) {
      return {
        seed,
        musterJson,
        preFinalJson: exportCampaignSave(prevHumanRun),
        finalOrder: lastHumanCommand,
        attackerCommands,
        expectedEndingRun: tfRun,
      };
    }
  }
  throw new Error(`Could not find campaign path for ending ${targetEnding}`);
}

async function issueHumanOrder(page: Page, command: Command) {
  if (command.type === "end_turn") {
    await page.getByTestId("end-turn-btn").click();
    return;
  }
  await page.locator(`[data-unit="${command.unitId}"]`).click();
  if (command.path[0] !== command.path.at(-1)) {
    await page.locator(`[data-hex="${command.path.at(-1)}"]`).click();
  }
  if (command.action === "attack") {
    await page.locator(`[data-unit="${command.targetUnitId}"]`).click();
    await page.getByRole("button", { name: /^Attack / }).click();
  } else if (command.action === "capture") {
    await page.getByRole("button", { name: /^Capture (Tower|Fort)$/ }).click();
  } else {
    await page.getByRole("button", { name: /^(Move & wait|Wait)$/ }).click();
  }
}

async function checkRadio(page: Page, selected: string, other: string) {
  const radio = page.getByTestId(selected);
  await expect(radio).toBeFocused();
  await expect(radio).toHaveAttribute("tabindex", "0");
  await expect(page.getByTestId(other)).toHaveAttribute("tabindex", "-1");
  await page.keyboard.press("Space");
  await expect(radio).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Tab");
  await expect(page.locator('[role="radio"]:focus')).toHaveCount(0);
  await page.keyboard.press("Shift+Tab");
  await expect(radio).toBeFocused();
}

test("seeded refresh preserves both battles and a different launch seed requires explicit restart", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?campaign=1&seed=1337");
  const shell = page.getByTestId("game-shell");
  const skip = page.getByRole("button", { name: "Skip animation" });
  async function refresh(stage: string, count: number) {
    await expect(shell).toHaveAttribute("data-campaign-stage", stage);
    if (await skip.isVisible()) await skip.click();
    const read = () => page.evaluate(() => {
      const { seed, commandCount, rngState, units, campaign } = window.__RWE_INSPECT__!;
      return { seed, commandCount, rngState, units, campaign };
    });
    const before = await read();
    expect(before.campaign?.choices).toHaveLength(count);
    await page.reload();
    await expect(shell).toHaveAttribute("data-campaign-stage", stage);
    expect(await read()).toEqual(before);
  }
  await page.getByTestId("choice-rescue-families").click();
  await page.getByTestId("confirm-opening-btn").click();
  await refresh("red_gorge", 1);
  await page.getByTestId("end-turn-btn").click();
  await refresh("red_gorge", 1);
  while (await shell.getAttribute("data-campaign-stage") === "red_gorge") {
    if (await skip.isVisible()) await skip.click();
    await page.getByTestId("end-turn-btn").click();
  }
  if (await skip.isVisible()) await skip.click();
  await page.getByTestId("escort-east-guard").click();
  await page.getByTestId("confirm-escort-btn").click();
  await refresh("deployment", 2);
  await page.getByTestId("confirm-deployment-btn").click();
  await refresh("twin_fords", 3);
  await page.getByTestId("end-turn-btn").click();
  await refresh("twin_fords", 3);
  await page.goto("/?campaign=1&seed=19");
  await expect(shell).toHaveAttribute("data-seed", "1337");
  await expect(shell).toHaveAttribute("data-campaign-stage", "twin_fords");
  await page.getByRole("button", { name: "Main menu" }).click();
  await page.getByRole("button", { name: "New campaign · Seed 19" }).click();
  await expect(shell).toHaveAttribute("data-seed", "19");
  await expect(shell).toHaveAttribute("data-campaign-stage", "opening");
});

test("every decision survives reload exactly once, deployment preview and keyboard controls work, and assault-repulsed saves convoy", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 900 });

  // 1. Menu entry -> Campaign tab shows illustrated road backdrop and starts Decision 1
  await page.goto("/");
  const menu = page.getByRole("dialog", { name: "The Red Gorge Redoubt" });
  await expect(menu).toBeVisible();
  await menu.getByRole("button", { name: /Campaign/ }).click();
  const campaignMenu = page.getByRole("dialog", { name: "Gorge to Gate" });
  await expect(campaignMenu).toHaveAttribute("data-landscape", "campaign-road");
  await campaignMenu.getByRole("button", { name: "Start campaign" }).click();

  const shell = page.getByTestId("game-shell");
  await expect(shell).toHaveAttribute("data-campaign", "gorge-to-fords");
  await expect(shell).toHaveAttribute("data-campaign-stage", "opening");
  await expect(page.getByTestId("opening-decision-dialog")).toBeVisible();
  await expect(page.getByTestId("expedition-stepper")).toBeVisible();

  // Keyboard toggle in Decision 1 radiogroup + verify pre-confirmation preview updates
  await page.getByTestId("choice-keep-cart").focus();
  await expect(page.getByTestId("opening-preview-box")).toContainText("mend up to +2");
  await page.keyboard.press("ArrowLeft");
  await checkRadio(page, "choice-rescue-families", "choice-keep-cart");
  await expect(page.getByTestId("opening-preview-box")).toContainText("Stranded families join");
  await page.getByTestId("confirm-opening-btn").click();
  await expect(shell).toHaveAttribute("data-campaign-stage", "red_gorge");

  const skip = page.getByRole("button", { name: "Skip animation" });
  if (await skip.isVisible()) await skip.click();

  // Reload immediately after Decision 1 -> Decision 1 must survive exactly once (no duplicate prompt!)
  const seed = await shell.getAttribute("data-seed");
  await page.goto("/?campaign=1&resume=1");
  await expect(shell).toHaveAttribute("data-campaign-stage", "red_gorge");
  await expect(page.getByTestId("opening-decision-dialog")).toHaveCount(0);
  expect(await page.evaluate(() => window.__RWE_INSPECT__!.campaign!.choices)).toEqual([
    { step: "opening_cart", option: "rescue_families" },
  ]);

  // 2. Finish Red Gorge in defeat by passing every Defender turn
  while ((await shell.getAttribute("data-campaign-stage")) === "red_gorge") {
    if (await skip.isVisible()) await skip.click();
    await page.getByTestId("end-turn-btn").click();
  }
  if (await skip.isVisible()) await skip.click();

  // Decision 2: Muster & Escort with keyboard radio toggle
  await expect(page.getByTestId("muster-report")).toBeVisible();
  await expect(page.getByTestId("muster-report")).toContainText("Red Gorge Fallen");
  await page.getByTestId("escort-west-guard").focus();
  await page.keyboard.press("ArrowRight");
  await checkRadio(page, "escort-east-guard", "escort-west-guard");
  await page.getByTestId("confirm-escort-btn").click();

  // Reload immediately after Decision 2 -> Decision 2 survives exactly once at deployment stage!
  await expect(page.getByTestId("deployment-dialog")).toBeVisible();
  await page.goto("/?campaign=1&resume=1");
  await expect(shell).toHaveAttribute("data-campaign-stage", "deployment");
  await expect(page.getByTestId("deployment-dialog")).toBeVisible();
  expect(await page.evaluate(() => window.__RWE_INSPECT__!.campaign!.choices)).toEqual([
    { step: "opening_cart", option: "rescue_families" },
    { step: "muster_escort", option: "east-guard" },
  ]);

  // Decision 3: Interactive SVG deployment preview toggles North <-> South + reduced-motion parity
  const previewMap = page.getByTestId("deployment-preview-map");
  await expect(previewMap).toHaveAttribute("data-flank", "north");
  await expect(previewMap.locator('[data-preview-unit="N1"]')).toHaveAttribute("data-preview-escort", "true");
  await expect(previewMap.locator(".preview-escort-line")).toHaveCSS("animation-name", "none");

  await page.getByTestId("flank-north").focus();
  await page.keyboard.press("ArrowRight");
  await checkRadio(page, "flank-south", "flank-north");
  await expect(previewMap).toHaveAttribute("data-flank", "south");
  await expect(previewMap.locator('[data-preview-unit="S1"]')).toHaveAttribute("data-preview-escort", "true");
  await page.getByTestId("confirm-deployment-btn").click();

  // Reload immediately after Decision 3 -> Decision 3 survives exactly once in Twin Fords!
  await expect(shell).toHaveAttribute("data-campaign-stage", "twin_fords");
  await page.goto("/?campaign=1&resume=1");
  await expect(shell).toHaveAttribute("data-campaign-stage", "twin_fords");
  await expect(page.getByTestId("deployment-dialog")).toHaveCount(0);
  expect(await page.evaluate(() => window.__RWE_INSPECT__!.campaign!.choices)).toEqual([
    { step: "opening_cart", option: "rescue_families" },
    { step: "muster_escort", option: "east-guard" },
    { step: "crossing_flank", option: "south" },
  ]);

  // Verify escort badge on board and in sidebar, plus campaign history & non-inherited officer in Inspector
  await expect(page.locator('[data-unit="S1"]')).toHaveAttribute("data-escort", "true");
  await expect(page.getByTestId("board-escort-badge")).toBeVisible();
  await expect(page.getByTestId("convoy-escort-status")).toContainText("(S1)");
  await page.locator('[data-unit="S1"]').click();
  await page.getByRole("button", { name: "Inspect regiment" }).click();
  await expect(page.getByTestId("inspector-officer")).toHaveAttribute("data-officer-id", "talia-fen");
  await expect(page.getByTestId("inspector-officer")).toHaveAttribute("data-officer-replacement", "true");
  await expect(page.getByTestId("inspector-officer")).toContainText("Acting Sgt. Talia Fen");
  await expect(page.getByTestId("inspector-officer")).toContainText("Does not inherit Lt. Maren Holt");
  await expect(page.getByTestId("inspector-honour")).toHaveAttribute("data-honour-awarded", "false");
  await expect(page.getByTestId("inspector-honour")).toContainText("Replacements never inherit battle honours");
  await expect(page.getByTestId("inspector-service-history")).toContainText("No combat deeds recorded for this company yet.");
  await expect(page.getByTestId("campaign-unit-history")).toContainText("convoy escort");
  await page.getByRole("button", { name: "Close inspection" }).click();
  // Open Memorial & Honours dialog mid-Twin-Fords: all 3 fallen Red Gorge companies listed, 0 honours awarded
  await page.getByTestId("open-memorial-btn").click();
  await expect(page.getByTestId("memorial-dialog")).toBeVisible();
  await expect(page.getByTestId("modal-fallen-panel")).toContainText("Capt. Aldric Vance");
  await expect(page.getByTestId("modal-fallen-panel")).toContainText("Lt. Maren Holt");
  await expect(page.getByTestId("modal-fallen-panel")).toContainText("Sgt. Corin Bell");
  await expect(page.getByTestId("modal-honours-panel")).toContainText("Cosmetic Only (No Combat Bonus)");
  await page.getByTestId("memorial-dialog").getByRole("button", { name: "Return to battlefield" }).click();
  // Verify event-sourced service history via read-only inspector: fallen Red Gorge company keeps Red Gorge deeds; replacement has zero Red Gorge deeds
  const tfServiceSnap = await page.evaluate(() => {
    const sh = window.__RWE_INSPECT__!.campaign!.serviceHistory;
    return {
      fallenEastDeeds: sh.recordsByRegiment["east-guard"]?.deeds.length ?? 0,
      fallenEastFell: sh.recordsByRegiment["east-guard"]?.totals.fellInBattle ?? false,
      replEastDeeds: sh.recordsByRegiment["east-guard-replacement"]?.deeds.length ?? 0,
    };
  });
  expect(tfServiceSnap.fallenEastDeeds).toBeGreaterThan(0);
  expect(tfServiceSnap.fallenEastFell).toBe(true);
  expect(tfServiceSnap.replEastDeeds).toBe(0);
  // Fresh Relief Guard & Field Commander show their original named officers & portraits
  await page.locator('[data-unit="C1"]').click();
  await expect(page.getByTestId("orders-officer-name")).toHaveText("Capt. Tomas Reeve");
  await page.locator('[data-unit="FC"]').click();
  await expect(page.getByTestId("orders-officer-name")).toHaveText("Marshal Elara Thorne");

  // Reject standalone save imported into Campaign without losing progress
  const standaloneSave = exportSave(twinFords, 1337, "solo_attacker", []);
  await page.getByLabel("Import campaign file", { exact: true }).setInputFiles({
    name: "twin-fords-save.json",
    mimeType: "application/json",
    buffer: Buffer.from(standaloneSave),
  });
  await expect(page.getByRole("status")).toContainText("Standalone skirmish saves cannot be imported as a campaign");

  // 3. Pass all Twin Fords turns -> Assault Repulsed while Escort Survives (fort_lost_convoy_saved)!
  while ((await shell.getAttribute("data-campaign-stage")) === "twin_fords") {
    if (await skip.isVisible()) await skip.click();
    await page.getByTestId("end-turn-btn").click();
  }
  if (await skip.isVisible()) await skip.click();
  const result = page.getByTestId("campaign-result");
  await expect(result).toBeVisible();
  await expect(result).toHaveAttribute("data-ending-id", "fort_lost_convoy_saved");
  await expect(result).toHaveAttribute("data-campaign-outcome", "defeat");
  await expect(result).toHaveAttribute("data-convoy-escaped", "true");
  await expect(result).toContainText("Assault Repulsed — Convoy Saved");
  await expect(page.getByTestId("ending-contrast-summary")).toContainText("Fighting Withdrawal");
  await expect(page.getByTestId("campaign-ending-narrative")).toContainText("stranded families");

  await expect(page.getByTestId("campaign-ending-narrative")).toContainText("assignment to the southern crossing");

  // Restart same seed returns to opening decision on the identical seed with clean empty service history
  await page.getByTestId("campaign-restart-same").click();
  await expect(shell).toHaveAttribute("data-campaign-stage", "opening");
  await expect(shell).toHaveAttribute("data-seed", seed!);
  const restartedDeeds = await page.evaluate(() =>
    window.__RWE_INSPECT__!.campaign!.serviceHistory.orderedRecords.reduce((sum, rec) => sum + rec.deeds.length, 0),
  );
  expect(restartedDeeds).toBe(0);
});

test("contrasting ending: taking the East Fort while losing the convoy escort (fort_taken_convoy_lost) and standalone save isolation", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 900 });

  // Save a standalone Red Gorge match first to ensure total isolation
  await page.goto("/?seed=1337");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Saved in this browser.");

  // Find a deterministic run where the East Fort falls yet the southern escort breaks!
  const pyrrhic = findCampaignPathByEnding("fort_taken_convoy_lost", {
    cart: "keep_cart",
    escort: "west-guard",
    flank: "south",
  });

  await page.getByRole("button", { name: "Main menu" }).click();
  await page.getByRole("button", { name: /Campaign/ }).click();
  await page.getByLabel("Import campaign file from menu").setInputFiles({
    name: "pyrrhic-pre-final.json",
    mimeType: "application/json",
    buffer: Buffer.from(pyrrhic.preFinalJson),
  });

  const shell = page.getByTestId("game-shell");
  await expect(shell).toHaveAttribute("data-campaign-stage", "twin_fords");
  // Verify surviving honoured company displays cosmetic on-board badge while fresh companies & fallen replacement carry zero honours
  const honoursBeforeFinal = await page.evaluate(() => window.__RWE_INSPECT__!.campaign!.memorial);
  expect(honoursBeforeFinal.awards.length).toBeGreaterThan(0);
  expect(honoursBeforeFinal.awards.every((a) => a.cosmeticOnly && !a.combatBonus)).toBe(true);
  expect(honoursBeforeFinal.awardsByRegiment["west-guard-replacement"]).toBeUndefined();
  expect(honoursBeforeFinal.fallen.some((f) => f.regimentId === "west-guard" && f.battle === "red_gorge")).toBe(true);
  await expect(page.getByTestId("board-honour-badge").first()).toBeVisible();
  await expect(page.locator('[data-unit="FC"]')).not.toHaveAttribute("data-honour", "red-gorge-veteran");

  await issueHumanOrder(page, pyrrhic.finalOrder);
  const skip = page.getByRole("button", { name: "Skip animation" });
  if (await skip.isVisible()) await skip.click();

  const result = page.getByTestId("campaign-result");
  await expect(result).toBeVisible();
  await expect(result).toHaveAttribute("data-ending-id", "fort_taken_convoy_lost");
  await expect(result).toHaveAttribute("data-campaign-outcome", "victory");
  await expect(result).toHaveAttribute("data-convoy-escaped", "false");
  await expect(result).toContainText("East Fort Taken — Convoy Lost");
  await expect(page.getByTestId("ending-contrast-summary")).toContainText("Pyrrhic Assault");
  await expect(page.getByTestId("ending-pillars")).toContainText("Fort Taken");
  await expect(page.getByTestId("ending-pillars")).toContainText("Convoy Lost");
  await expect(page.getByTestId("result-fallen-panel")).toContainText("Capt. Aldric Vance");
  await expect(page.getByTestId("result-fallen-panel")).toContainText("Acting Cpl. Bram Mercer");
  await expect(page.getByTestId("result-honours-panel")).toContainText("Red Gorge Honours");

  // Reload at complete stage -> ending survives intact
  await page.goto("/?campaign=1&resume=1");
  await expect(page.getByTestId("campaign-result")).toHaveAttribute("data-ending-id", "fort_taken_convoy_lost");
  await page.getByTestId("campaign-result").getByRole("button", { name: "View board" }).click();

  // Standalone Red Gorge save stays untouched & cross-import is rejected
  await page.getByRole("button", { name: "Main menu" }).click();
  await page.getByRole("button", { name: /Red Gorge/ }).click();
  await page.getByRole("button", { name: "Load saved match" }).click();
  await expect(shell).not.toHaveAttribute("data-campaign", "gorge-to-fords");
  await expect(shell).toHaveAttribute("data-scenario", "red-gorge-redoubt");
  await expect(shell).toHaveAttribute("data-seed", "1337");

  await page.getByLabel("Import match file").setInputFiles({
    name: "campaign.json",
    mimeType: "application/json",
    buffer: Buffer.from(pyrrhic.musterJson),
  });
  await expect(page.getByRole("status")).toContainText("Campaign saves cannot be imported as a standalone skirmish");
  expect(exportSave(redGorge, 1337, "local_two_player", [])).toContain("red-gorge-redoubt");
});

test.describe("campaign mobile layout (390x844)", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("all three decisions, deployment SVG map and both battleboards fit 390x844 with zero horizontal overflow", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const fullVictory = findCampaignPathByEnding("fort_taken_convoy_saved", {
      cart: "keep_cart",
      escort: "west-guard",
      flank: "north",
      rgWinner: "defender",
    });
    await page.goto("/?campaign=1&seed=1337");
    await expect(page.getByTestId("opening-decision-dialog")).toBeVisible();
    await page.getByTestId("confirm-opening-btn").click();
    const skip = page.getByRole("button", { name: "Skip animation" });
    if (await skip.isVisible()) await skip.click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

    await page.getByLabel("Import campaign file", { exact: true }).setInputFiles({
      name: "muster.json",
      mimeType: "application/json",
      buffer: Buffer.from(fullVictory.musterJson),
    });
    await expect(page.getByTestId("muster-report")).toBeVisible();
    await page.getByTestId("confirm-escort-btn").click();
    await expect(page.getByTestId("deployment-dialog")).toBeVisible();
    await expect(page.getByTestId("deployment-preview-map")).toBeVisible();
    await page.getByTestId("confirm-deployment-btn").click();
    await expect(page.getByTestId("game-shell")).toHaveAttribute("data-scenario", "twin-fords");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  });
});
