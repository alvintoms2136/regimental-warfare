import { expect, test } from "./browser";
import { chooseNextCommand } from "../../src/ai/policy";
import {
  applyChapter3WaveCommand,
  applyExpeditionCommand,
  campaignRoutes,
  confirmChapter3Route,
  confirmChapter3Timing,
  confirmChapter3WaveDecision,
  exportExpeditionSave,
  startExpeditionChapter3,
} from "../../src/engine/campaignRoutes";
import type { ExpeditionChapter3Run } from "../../src/engine/campaignRoutes";
import { EXPEDITION_STORAGE_KEY } from "../../src/ui/expeditionStorage";
import { completeBaseCampaign } from "../engine/completeCampaign";

function unwrap(res: { ok: true; expedition: ExpeditionChapter3Run } | { ok: false; error: string }) {
  if (!res.ok) throw new Error(res.error);
  return res.expedition;
}

function buildHeldWave2WithReserve(seed: number) {
  let exp = unwrap(startExpeditionChapter3(completeBaseCampaign(seed), campaignRoutes));
  exp = unwrap(confirmChapter3Route(exp, "timber_hollow", campaignRoutes));
  exp = unwrap(confirmChapter3Timing(exp, "march_early", campaignRoutes, "none", false));
  while (exp.stage === "stone_gate") {
    const { state, scenario } = exp.stoneGate!;
    const cmd = chooseNextCommand(state, `${state.activeSide}_standard`, scenario)!;
    exp = unwrap(applyExpeditionCommand(exp, cmd));
  }
  exp = unwrap(confirmChapter3WaveDecision(exp, "stand", { reserveRegimentId: "highland-reserve-guard", targetSlotId: "N1" }));
  while (exp.stage === "wave2_active") {
    const wave = exp.waveEncounter!;
    const state = wave.wave2State!;
    const cmd = chooseNextCommand(state, `${state.activeSide}_standard`, wave.wave2Scenario!)!;
    exp = unwrap(applyChapter3WaveCommand(exp, cmd));
  }
  return exp;
}

test("CARD-42 Chapter 3 ending and Memorial dialog show Gate Keep Honours, 3-chapter deeds, and Reserve officer", async ({ page }) => {
  const held = buildHeldWave2WithReserve(1);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?campaign=1");
  await page.evaluate(
    ({ key, json }) => localStorage.setItem(key, json),
    { key: EXPEDITION_STORAGE_KEY, json: exportExpeditionSave(held) },
  );
  await page.reload();

  const result = page.getByTestId("expedition-result-dialog");
  await expect(result).toBeVisible();
  await expect(result.getByTestId("ch3-honours-panel")).toContainText("Gate Keep Honours");
  await expect(result.getByTestId("ch3-honours-panel")).toContainText("Sgt. Callum Vane");

  // Dismiss ending dialog and inspect the Reserve unit & open the mid-battle Memorial modal from Chapter 3 sidebar
  await result.getByRole("button", { name: "View battlefield" }).click();
  await page.getByTestId("expedition-controls").getByTestId("open-memorial-btn").click();
  const modal = page.getByTestId("memorial-dialog");
  await expect(modal).toBeVisible();
  await expect(modal.getByTestId("modal-honours-panel")).toContainText("Gate Keep Honours");
  await modal.getByRole("button", { name: "Return to battlefield" }).click();

  // Inspect surviving Reserve unit on N1 to verify its own Wave 2 service record & Gate Keep Honours
  await page.locator('[data-unit="N1"]').click();
  await expect(page.getByTestId("inspector-honour")).toContainText("Gate Keep Honours");
  await expect(page.getByTestId("inspector-service-history")).toContainText("Gate Keep Counter-Wave");
});

test("CARD-42 opt-in Veteran Campaign launches from the Campaign tab, runs Veteran AI, and survives reload", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const menu = page.locator("dialog.match-menu");
  await menu.getByRole("button", { name: /Campaign/ }).click();
  const toggle = menu.getByLabel("Veteran AI for new campaigns");
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await menu.getByRole("button", { name: "Start campaign" }).click();

  const shell = page.getByTestId("game-shell");
  await expect(shell).toHaveAttribute("data-difficulty", "veteran");
  await page.getByTestId("choice-rescue-families").click();
  await page.getByTestId("confirm-opening-btn").click();
  await expect(shell).toHaveAttribute("data-campaign-stage", "red_gorge");
  await expect(page.getByTestId("campaign-difficulty-label")).toHaveText("Veteran AI");

  // Reload and confirm Veteran Campaign difficulty persists through checkpoint restoration
  await page.reload();
  await page.locator("dialog.match-menu").getByRole("button", { name: /Campaign/ }).click();
  await page.locator("dialog.match-menu").getByRole("button", { name: "Resume campaign" }).click();
  await expect(shell).toHaveAttribute("data-difficulty", "veteran");
  await expect(page.getByTestId("campaign-difficulty-label")).toHaveText("Veteran AI");
});
