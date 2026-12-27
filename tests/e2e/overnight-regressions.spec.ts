import { expect, test } from "./browser";
import { completeBaseCampaign } from "../engine/completeCampaign";
import { chooseNextCommand } from "../../src/ai/policy";
import { exportSave } from "../../src/engine/replay";
import { redGorge, twinFords } from "../../src/engine/scenario";
import { exportCampaignSave } from "../../src/engine/campaignLog";
import {
  applyChapter3WaveCommand, applyExpeditionCommand, campaignRoutes, confirmChapter3Route,
  confirmChapter3Timing, confirmChapter3WaveDecision, exportExpeditionSave, startExpeditionChapter3,
} from "../../src/engine/campaignRoutes";
import type { ExpeditionChapter3Run } from "../../src/engine/campaignRoutes";
import { CAMPAIGN_STORAGE_KEY } from "../../src/ui/campaignStorage";
import { EXPEDITION_STORAGE_KEY } from "../../src/ui/expeditionStorage";

function unwrap(result: { ok: true; expedition: ExpeditionChapter3Run } | { ok: false; error: string }) {
  if (!result.ok) throw new Error(result.error);
  return result.expedition;
}

function assault(seed: number) {
  const start = unwrap(startExpeditionChapter3(completeBaseCampaign(seed, seed === 62), campaignRoutes));
  const routed = unwrap(confirmChapter3Route(start, "timber_hollow", campaignRoutes));
  return unwrap(confirmChapter3Timing(routed, "march_early", campaignRoutes, "none", false));
}

function finish(seed: number, decision: "stand" | "withdraw", slot?: string) {
  let run = assault(seed);
  while (run.stage === "stone_gate") {
    const { state, scenario } = run.stoneGate!;
    const cmd = chooseNextCommand(state, `${state.activeSide}_standard`, scenario)!;
    run = unwrap(applyExpeditionCommand(run, cmd));
  }
  if (!run.waveEncounter) return run;
  run = unwrap(confirmChapter3WaveDecision(run, decision,
    slot ? { reserveRegimentId: "highland-reserve-guard", targetSlotId: slot } : null));
  while (run.stage === "wave2_active") {
    const wave = run.waveEncounter!;
    const state = wave.wave2State!;
    const cmd = chooseNextCommand(state, `${state.activeSide}_standard`, wave.wave2Scenario!)!;
    run = unwrap(applyChapter3WaveCommand(run, cmd));
  }
  return run;
}

function upload(json: string) {
  return { name: "review.json", mimeType: "application/json", buffer: Buffer.from(json) };
}

test("an imported expedition resumes from a clean menu and survives rejected imports", async ({ page }) => {
  const original = exportExpeditionSave(assault(1));
  await page.goto("/");
  await page.getByRole("button", { name: /Campaign/ }).click();
  await page.getByLabel("Import campaign file from menu").setInputFiles(upload(original));
  await expect(page.getByTestId("expedition-controls")).toBeVisible();
  const checkpoint = () => page.evaluate(key => localStorage.getItem(key), EXPEDITION_STORAGE_KEY);
  expect(await checkpoint()).toBe(original);
  for (const [json, error] of [
    ["{broken", /not valid JSON/],
    ["{}", /Unsupported campaign save format/],
    [exportSave(redGorge, 1337, "solo_defender", []), /Standalone skirmish saves cannot be imported as a campaign/],
    [JSON.stringify({ ...JSON.parse(original), formatVersion: "9.0.0" }), /version is unsupported/],
    [JSON.stringify({ ...JSON.parse(exportCampaignSave(completeBaseCampaign(1))), formatVersion: "9.0.0" }), /version is unsupported/],
  ] as const) {
    await page.getByLabel("Import Chapter 3 expedition file").setInputFiles(upload(json));
    await expect(page.getByRole("status")).toHaveText(error);
    expect(await checkpoint()).toBe(original);
    await page.reload();
    await page.getByRole("button", { name: /Campaign/ }).click();
    await expect(page.getByTestId("saved-campaign-summary")).toContainText("Ch. 3");
    await page.getByRole("button", { name: "Resume campaign" }).click();
    await expect(page.getByTestId("game-shell")).toHaveAttribute("data-campaign-stage", "ch3:stone_gate");
  }
  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = () => {
      Storage.prototype.setItem = setItem;
      throw new DOMException("Full", "QuotaExceededError");
    };
  });
  await page.getByLabel("Import Chapter 3 expedition file").setInputFiles(upload(exportCampaignSave(completeBaseCampaign(1))));
  await expect(page.getByTestId("campaign-result")).toBeVisible();
  expect(await checkpoint()).toBe(original);
  await page.getByRole("button", { name: "View board", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("could not save");
  // Confirm that the fallback export no longer covers Save even before dismissal.
  await page.getByRole("button", { name: "Save", exact: true }).click({ trial: true });
  await page.getByRole("button", { name: "Dismiss notice" }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Campaign saved in this browser.");
  expect(await checkpoint()).toBeNull();
  await page.reload();
  await page.getByRole("button", { name: /Campaign/ }).click();
  await expect(page.getByTestId("saved-campaign-summary")).toContainText("Expedition Record");
});

test("opening a Twin Fords skirmish from the campaign restores the stock army", async ({ page }) => {
  const finished = completeBaseCampaign(1);
  await page.goto("/");
  await page.getByRole("button", { name: /Campaign/ }).click();
  await page.getByLabel("Import campaign file from menu").setInputFiles(upload(exportCampaignSave(finished)));
  await page.getByTestId("campaign-result").getByRole("button", { name: "View board" }).click();
  await page.getByRole("button", { name: "Main menu" }).click();
  const menu = page.locator(".match-menu");
  await menu.getByRole("button", { name: /Twin Fords/ }).click();
  await menu.getByLabel("Veteran AI for new solo matches").check();
  await menu.getByRole("button", { name: "Play Solo Attacker" }).click();
  const shell = page.getByTestId("game-shell");
  await expect(shell).toHaveAttribute("data-difficulty", "veteran");
  expect(await shell.getAttribute("data-campaign")).toBeNull();
  for (const unit of twinFords.startingUnits) {
    await expect(page.locator(`[data-unit="${unit.id}"]`)).toHaveAttribute("data-strength", String(unit.strength));
  }
  await page.getByRole("button", { name: "Main menu" }).click();
  await menu.getByRole("button", { name: /Campaign/ }).click();
  await menu.getByRole("button", { name: "Resume campaign" }).click();
  await expect(shell).toHaveAttribute("data-difficulty", "standard");
  await expect(page.getByTestId("campaign-result")).toHaveAttribute("data-ending-id", finished.ending!.endingId);
});

test("both Twin Fords retreats have named endings and leave the choice to press on", async ({ page }) => {
  await page.goto("/?campaign=1");
  const outcomes = new Set<string>();
  for (let seed = 1; seed <= 80 && outcomes.size < 2; seed++) {
    const base = completeBaseCampaign(seed, seed % 2 === 0);
    const ending = base.ending!;
    if (ending.fortTaken || outcomes.has(ending.endingId)) continue;
    outcomes.add(ending.endingId);
    await page.evaluate(json => {
      localStorage.clear();
      localStorage.setItem(json.key, json.save);
    }, { key: CAMPAIGN_STORAGE_KEY, save: exportCampaignSave(base) });
    await page.reload();
    const retreat = page.getByTestId("retreat-ending");
    await retreat.locator("summary").click();
    await expect(retreat).toHaveAttribute("data-arc-ending-id", ending.convoyEscaped ? "fords_retreat_convoy_saved" : "fords_retreat_convoy_lost");
    await expect(retreat.locator("h3")).toHaveText(ending.convoyEscaped ? "Sanctuary Beyond the Fords" : "Broken Column at Twin Fords");
    await page.getByTestId("continue-chapter3-btn").click();
    await expect(page.getByTestId("expedition-route-dialog")).toBeVisible();
  }
  expect(outcomes.size).toBe(2);
});

test("all six Stone Gate endings and both reserve substitution cases replay on a phone layout", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?campaign=1");
  for (const [seed, decision, slot, id] of [
    [1, "withdraw", undefined, "gate_secured_withdrawn_convoy_saved"],
    [62, "withdraw", undefined, "gate_secured_withdrawn_convoy_lost"],
    [1, "stand", "C1", "gate_bastion_held_convoy_saved"],
    [1, "stand", "N1", "gate_bastion_held_convoy_saved"],
    [62, "stand", undefined, "gate_bastion_held_convoy_lost"],
    [3, "stand", undefined, "gate_assault_repulsed"],
    [11, "stand", undefined, "gate_taken_wave2_overrun"],
  ] as const) {
    const run = finish(seed, decision, slot);
    await page.evaluate(({ key, save }) => localStorage.setItem(key, save),
      { key: EXPEDITION_STORAGE_KEY, save: exportExpeditionSave(run) });
    await page.reload();
    const result = page.getByTestId("expedition-result-dialog");
    await expect(result).toHaveAttribute("data-arc-ending-id", id);
    expect(await result.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    if (slot) {
      const original = run.waveEncounter!.slotIdentities[slot]!;
      const prior = result.locator(`[data-ch3-regiment="${original}"]`);
      await expect(prior).toContainText(slot === "C1" ? "Fallen at Stone Gate" : "Relieved (4 Str)");
      const reserve = result.locator('[data-ch3-regiment="highland-reserve-guard"]');
      await expect(reserve).toContainText("Callum Vane");
      if (slot === "C1") await expect(reserve).toContainText("Survived (9 Str)");
    }
  }
});

test("Veteran solo play is opt-in and the setting survives a save and reload", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const toggle = page.locator(".match-menu").getByLabel("Veteran AI for new solo matches");
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await page.locator(".match-menu").getByRole("button", { name: /^Play / }).click();
  const shell = page.getByTestId("game-shell");
  await expect(shell).toHaveAttribute("data-difficulty", "veteran");
  await page.getByLabel("Match seed").fill("1337");
  await page.getByRole("button", { name: "Start match" }).click();
  const openingUnit = () => page.evaluate(() =>
    JSON.parse(localStorage.getItem("regimental-warfare/red-gorge.v1/save")!).commands[0].unitId);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Saved in this browser.");
  expect(await openingUnit()).toBe("B1");
  await page.reload();
  await page.getByRole("button", { name: "Load saved match" }).click();
  await expect(shell).toHaveAttribute("data-difficulty", "veteran");
  const setupToggle = page.locator(".match-form").getByLabel("Veteran AI for new solo matches");
  await expect(setupToggle).toBeChecked();
  await setupToggle.uncheck();
  await page.getByRole("button", { name: "Start match" }).click();
  await expect(shell).toHaveAttribute("data-difficulty", "standard");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(await openingUnit()).toBe("SC");
});

test("leaving the final Resonance lesson for standard play resets the guide", async ({ page }) => {
  await page.goto("/?seed=1337");
  const magic = page.getByRole("checkbox", { name: "Resonance Magic" });
  const start = page.getByRole("button", { name: "Start match" });
  const guide = page.getByRole("button", { name: "Field guide", exact: true });
  await magic.check();
  await start.click();
  await guide.click();
  for (let i = 0; i < 5; i++) await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Return to board" }).click();
  await magic.uncheck();
  await start.click();
  await guide.click();
  await expect(page.locator("dialog.guide h2")).toHaveText("Two ways to win");
});
