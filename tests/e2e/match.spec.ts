import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import goldens from "../../fixtures/replays/red-gorge.v1.json" with { type: "json" };
import { forecastAttack } from "../../src/engine/game";
import { reachableHexes } from "../../src/engine/movement";
import { importSave } from "../../src/engine/replay";
import { createGameState, redGorge } from "../../src/engine/scenario";
import type { Command } from "../../src/engine/types";
import { expect, test } from "./browser";

const end = { type: "end_turn" } as const;
const shot = (unitId: string, targetUnitId: string, at: string): Command =>
  ({ type: "unit_action", action: "attack", unitId, targetUnitId, path: [at] });

async function order(page: Page, command: Command) {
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

async function snapshot(page: Page) {
  await expect(page.getByTestId("tactical-board")).toHaveAttribute("aria-busy", "false");
  return page.getByTestId("game-shell").evaluate((root) => ({
    round: root.dataset.round,
    side: root.dataset.activeSide,
    rngState: root.dataset.rngState,
    commands: root.dataset.commandCount,
    seed: root.dataset.seed,
    mode: root.dataset.mode,
    points: root.querySelector('[data-testid="tower-cp"]')?.textContent,
    units: Array.from(root.querySelectorAll("[data-unit]")).map((unit) =>
      ["data-unit", "data-position", "data-strength", "data-acted"].map((attribute) => unit.getAttribute(attribute)),
    ),
    log: root.querySelector('[data-testid="combat-log"]')?.textContent,
  }));
}

for (const golden of goldens) {
  test(`plays a complete local match ending in ${golden.outcome}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/?seed=1337");
    await page.getByLabel("Match seed").fill(String(golden.seed));
    await page.getByRole("button", { name: "Start match", exact: true }).click();
    const history = importSave(redGorge, JSON.stringify({
      schemaVersion: redGorge.schemaVersion, scenarioId: redGorge.scenarioId,
      scenarioVersion: redGorge.scenarioVersion, rulesVersion: redGorge.rulesVersion,
      seed: golden.seed, mode: "local_two_player", commands: golden.commands,
    }));
    if (!history.ok) throw new Error(history.error);
    for (const command of history.save.commands) await order(page, command);

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute("data-victory-reason", golden.outcome);
    await expect(dialog).toContainText(`Round ${history.state.round}`);
    await expect(dialog).toContainText(`Seed ${golden.seed}`);
    if (golden.outcome === "tower_captured") {
      await expect(dialog.getByRole("heading")).toHaveText("Attackers win");
      await page.screenshot({ path: testInfo.outputPath("red-gorge-match-result.png") });
      await dialog.getByRole("button", { name: "View board" }).click();
      const orders = page.locator(".selection-card");
      await expect(orders).toContainText("Battle complete");
      await expect(orders.getByRole("button", { name: "Restart same seed" })).toBeVisible();
      await expect(orders.getByRole("button", { name: "New seed" })).toBeVisible();
      await expect(page.getByTestId("combat-log")).toContainText("reduced the Signal Tower by");
      await expect(page.getByTestId("combat-log")).toContainText("captured the Signal Tower");
      await orders.getByRole("button", { name: "View result" }).click();
      await expect(dialog).toBeVisible();
      await dialog.getByRole("button", { name: "Restart same seed" }).click();
      await expect(dialog).toHaveCount(0);
      await expect(page.getByTestId("game-shell")).toHaveAttribute("data-seed", String(golden.seed));
      await expect(page.getByTestId("game-shell")).toHaveAttribute("data-command-count", "0");
      await expect(page.getByTestId("tower-cp")).toContainText("20 / 20 CP");
    }
    if (golden.outcome === "hold_signal") {
      await expect(dialog.getByRole("heading")).toHaveText("Defenders win");
      await dialog.getByRole("button", { name: "New seed" }).click();
      await expect(dialog).toHaveCount(0);
      await expect(page.getByTestId("game-shell")).not.toHaveAttribute("data-seed", String(golden.seed));
      await expect(page.getByTestId("game-shell")).toHaveAttribute("data-round", "1");
    }
    if (golden.outcome === "commander_broken") {
      await dialog.getByRole("button", { name: /Next battle/ }).click();
      await expect(page.getByTestId("game-shell")).toHaveAttribute("data-scenario", "twin-fords");
      await expect(page.getByTestId("game-shell")).toHaveAttribute("data-mode", "local_two_player");
    }
  });
}

test("Twin Fords lets a local player cross the river, take the East Fort and restart", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?seed=1337");
  await page.getByRole("combobox", { name: "Battlefield" }).selectOption("twin-fords");
  await page.getByLabel("Play mode").selectOption("local_two_player");
  await page.getByRole("button", { name: "Start match" }).click();
  const move = (unitId: string, from: string, to: string): Command =>
    ({ type: "unit_action", action: "wait", unitId, path: [from, to] });
  // The engine computes the full paths from these UI destinations.
  for (const command of [
    move("N1", "C3", "F3"), end, move("GN", "H3", "J2"), end, move("N1", "F3", "H4"),
    end, move("BR", "I5", "I8"), move("SC", "I4", "I2"), end,
  ]) await order(page, command);
  await order(page, { type: "unit_action", action: "capture", unitId: "N1", path: ["H4", "J5"] });
  await expect(page.getByTestId("tower-cp")).toContainText("10 / 20 CP");
  await order(page, end);
  await order(page, end);
  await order(page, { type: "unit_action", action: "capture", unitId: "N1", path: ["J5"] });
  const result = page.getByRole("dialog");
  await expect(result).toContainText("The East Fort fell.");
  await result.getByRole("button", { name: "Restart same seed" }).click();
  await expect(page.getByTestId("tower-cp")).toContainText("20 / 20 CP");
  await expect(page.locator("[data-hex]")).toHaveCount(99);
});

test("Twin Fords solo, two save slots and cross-map JSON restoration", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?seed=1337");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Save").click();
  await button("Main menu").click();
  await button("Twin Fords").click();
  await page.screenshot({ path: testInfo.outputPath("twin-fords-menu.png") });
  await button("Play Solo Attacker").click();
  const shell = page.getByTestId("game-shell");
  await expect(shell).toHaveAttribute("data-command-count", "0");
  await expect(shell).toHaveAttribute("data-mode", "solo_attacker");
  await expect(page.getByTestId("round-indicator")).toContainText("Round 1 / 8");
  await expect(page.locator('[data-terrain="bridge"]')).toHaveCount(2);
  await expect(page.locator('[data-hex="J5"]')).toHaveAttribute("data-terrain", "tower");
  await expect(page.locator("[data-unit]")).toHaveCount(9);
  await page.screenshot({ path: testInfo.outputPath("twin-fords-board.png") });
  await button("Field guide").click();
  await expect(page.getByRole("dialog")).toContainText("East Fort");
  await button("Next").click();
  await expect(page.getByRole("dialog")).toContainText("F7");
  await page.keyboard.press("Escape");
  await page.locator('[data-unit="N1"]').click();
  await page.getByRole("button", { name: "Inspect regiment" }).click();
  await expect(page.getByTestId("inspector")).toContainText("capture the Fort");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await order(page, { type: "unit_action", action: "wait", unitId: "S1", path: ["C7", "F7"] });
  await order(page, end);
  await expect(shell).toHaveAttribute("data-round", "2");
  await expect(shell).toHaveAttribute("data-active-side", "attacker");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("combat-log")).toContainText("Town Guard (South)");
  const expected = await snapshot(page);
  await button("Save").click();
  const [download] = await Promise.all([page.waitForEvent("download"), button("Export JSON").click()]);
  expect(download.suggestedFilename()).toBe("twin-fords-save.json");
  const file = await download.path();
  if (!file) throw Error("Missing exported Twin Fords save");
  await page.reload();
  await button("Load").click();
  await expect(page.getByRole("status")).toHaveText("Match restored.");
  await expect(shell).toHaveAttribute("data-scenario", "red-gorge-redoubt");
  await page.locator('input[type="file"]').setInputFiles(file);
  await expect(shell).toHaveAttribute("data-scenario", "twin-fords");
  expect(await snapshot(page)).toEqual(expected);
  await page.reload();
  await button("Main menu").click();
  await button("Twin Fords").click();
  await button("Load saved match").click();
  expect(await snapshot(page)).toEqual(expected);
});

test("solo setup completes scripted Attacker turns and shows the combat log", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/?seed=1337");
  await page.getByLabel("Play mode").selectOption("solo_defender");
  await page.getByRole("button", { name: "Start match", exact: true }).click();
  const shell = page.getByTestId("game-shell");
  await expect(shell).toHaveAttribute("data-mode", "solo_defender");
  await expect(shell).toHaveAttribute("data-active-side", "defender");
  const log = page.getByTestId("combat-log");
  await expect(log).toContainText(/Siege Catapult rolled/);
  const before = await log.getByRole("listitem").count();
  await page.screenshot({ path: testInfo.outputPath("red-gorge-solo.png") });
  await order(page, end);
  await expect(shell).toHaveAttribute("data-round", "2");
  await expect(shell).toHaveAttribute("data-active-side", "defender");
  expect(await log.getByRole("listitem").count()).toBeGreaterThan(before);
  await expect(log).toContainText("Defenders act in Round 2.");
});

test("a hovered enemy shows the engine forecast without consuming a roll", async ({ page }) => {
  await page.goto("/?seed=1337");
  const opening = createGameState(redGorge, 1337);
  const path = reachableHexes(redGorge, opening, "S1").find(({ hex }) => hex === "D5")!.path;
  const expected = forecastAttack(redGorge, opening, {
    type: "unit_action", action: "attack", unitId: "S1", targetUnitId: "G1", path,
  });
  if (!expected.ok) throw new Error(expected.error);
  const forecast = expected.forecast;
  await page.locator('[data-unit="S1"]').click();
  await page.locator('[data-hex="D5"]').click();
  await page.locator('[data-unit="G1"]').hover();
  await expect(page.getByTestId("forecast-panel")).toContainText("Chance to wound");
  await expect(page.getByTestId("forecast-ev")).toHaveText(forecast.expectedLoss.toFixed(2));
  await expect(page.getByTestId("forecast-range")).toHaveText(`${forecast.minLoss}–${forecast.maxLoss}`);
  await expect(page.getByTestId("forecast-wound")).toHaveText(`${Math.round(forecast.chanceToDamage * 100)}%`);
  await expect(page.getByTestId("forecast-kill")).toHaveText(`${Math.round(forecast.killChance * 100)}%`);
  await expect(page.getByTestId("forecast-retaliation")).toHaveText(forecast.retaliation!.expectedLoss.toFixed(2));
  await expect(page.getByTestId("game-shell")).toHaveAttribute("data-rng-state", "1337");
  await expect(page.getByTestId("game-shell")).toHaveAttribute("data-command-count", "0");
});

test("the selected target stays in the forecast when another target is hovered", async ({ page }) => {
  await page.goto("/?seed=1337");
  await order(page, end);
  await page.locator('[data-unit="WB"]').click();
  await page.locator('[data-unit="B1"]').click();
  const attack = page.getByRole("button", { name: "Attack Boar Riders", exact: true });
  await attack.focus();
  await page.locator('[data-unit="S1"]').hover();
  await expect(page.getByTestId("forecast-panel")).toContainText("Boar Riders");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("combat-log")).toContainText("Wand Battery attacked Boar Riders");
});

test("local saves and downloaded JSON restore the exact next roll after reload", async ({ page }) => {
  await page.goto("/?seed=1337");
  await order(page, shot("SC", "G1", "D9"));
  await order(page, end);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Saved in this browser.");
  const saved = await snapshot(page);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export JSON", exact: true }).click(),
  ]);
  const downloaded = await download.path();
  if (!downloaded) throw new Error("Expected an exported match file");
  const json = await readFile(downloaded, "utf8");

  await order(page, shot("WB", "S1", "B3"));
  const after = await snapshot(page);
  await page.reload();
  await page.getByRole("button", { name: "Load", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Match restored.");
  expect(await snapshot(page)).toEqual(saved);
  await order(page, shot("WB", "S1", "B3"));
  expect(await snapshot(page)).toEqual(after);

  const file = page.locator('input[type="file"]');
  await file.setInputFiles({ name: "red-gorge-save.json", mimeType: "application/json", buffer: Buffer.from(json) });
  await expect(page.getByRole("status")).toHaveText("Match restored.");
  expect(await snapshot(page)).toEqual(saved);
  await file.setInputFiles({ name: "invalid.json", mimeType: "application/json", buffer: Buffer.from("{") });
  await expect(page.getByRole("status")).toHaveText("Save is not valid JSON");
  expect(await snapshot(page)).toEqual(saved);
});
