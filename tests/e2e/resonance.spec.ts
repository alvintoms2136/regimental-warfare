import type { Page } from "@playwright/test";
import { expect, test } from "./browser";
import { forecastAttack } from "../../src/engine/game";
import { redGorgeResonance } from "../../src/engine/resonance";
import { createGameState } from "../../src/engine/scenario";
import { startMatch } from "../../src/ui/match";

test.use({ reducedMotion: "reduce", viewport: { width: 1440, height: 900 } });

const unit = (page: Page, id: string) => page.locator(`[data-unit="${id}"]`);
const hex = (page: Page, id: string) => page.locator(`[data-hex="${id}"]`);
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: true });
const toggle = (page: Page) => page.getByRole("checkbox", { name: "Resonance Magic" });
const pass = (page: Page) => page.getByTestId("end-turn-btn").click();
const settled = (page: Page) => expect(page.getByTestId("tactical-board")).toHaveAttribute("aria-busy", "false");

async function begin(page: Page, seed = 1337) {
  await page.goto(`/?seed=${seed}`);
  await toggle(page).check();
  await button(page, "Start match").click();
  await expect(page.getByTestId("game-shell")).toHaveAttribute("data-variant", "resonance-starter");
}

async function move(page: Page, id: string, to: string, action = "Move + Wait") {
  await unit(page, id).click();
  await hex(page, to).click();
  await button(page, action).click();
}

async function shelter(page: Page, target: string) {
  await page.getByLabel("Shelter target").selectOption(target);
  await button(page, /^Cast Shelter Chord/).click();
}

async function snapshot(page: Page) {
  await settled(page);
  return page.getByTestId("game-shell").evaluate(root => ({
    match: { ...(root as HTMLElement).dataset },
    units: [...root.querySelectorAll<SVGGElement>("[data-unit]")].map(({ dataset }) => {
      const { unit, side, position, strength, acted, commander, readiness, wardStars } = dataset;
      return { unit, side, position, strength, acted, commander, readiness, wardStars };
    }),
    counters: [...root.querySelectorAll('[data-testid^="quartz-"], [data-testid="tower-cp"]')].map(el => el.textContent),
    log: root.querySelector('[data-testid="combat-log"]')?.textContent,
  }));
}

test("Resonance is opt-in on Red Gorge, with isolated saves, imports and restarts", async ({ page }) => {
  await page.goto("/");
  const menu = page.getByRole("dialog");
  const magic = menu.getByRole("checkbox", { name: "Resonance Magic" });
  await expect(magic).not.toBeChecked();
  await menu.getByRole("button", { name: /Twin Fords/ }).click();
  await expect(magic).toHaveCount(0);
  await menu.getByRole("button", { name: /Red Gorge/ }).click();
  await magic.check();
  await menu.getByRole("button", { name: "Local two-player" }).click();
  await expect(page.getByTestId("quartz-attacker")).toContainText("2");
  await expect(page.getByTestId("quartz-defender")).toContainText("2");
  await expect(page.locator('[data-readiness="neutral"][data-ward-stars="0"]')).toHaveCount(6);
  await expect(page.locator('[data-readiness="none"]')).toHaveCount(2);
  await unit(page, "FC").click();
  await expect(button(page, "Wait")).toBeVisible();
  await expect(button(page, /Cast/)).toHaveCount(0);
  await button(page, "Wait").click();
  const active = await snapshot(page);
  await button(page, "Save").click();
  const download = page.waitForEvent("download");
  await button(page, "Export JSON").click();
  const file = await (await download).path();
  await button(page, "Restart same seed").click();
  await expect(toggle(page)).toBeChecked();
  await page.reload();
  await button(page, "Close menu").click();
  await expect(toggle(page)).not.toBeChecked();
  await expect(page.getByTestId("quartz-attacker")).toHaveCount(0);
  await button(page, "Save").click();
  const base = await snapshot(page);
  await toggle(page).check();
  await button(page, "Load").click();
  expect(await snapshot(page)).toEqual(active);
  await toggle(page).uncheck();
  await button(page, "Load").click();
  expect(await snapshot(page)).toEqual(base);
  await page.getByRole("combobox", { name: "Battlefield" }).selectOption({ index: 1 });
  await expect(toggle(page)).toHaveCount(0);
  await button(page, "Start match").click();
  await expect(page.getByTestId("quartz-attacker")).toHaveCount(0);
  await page.getByLabel("Import match file").setInputFiles(file);
  await expect(toggle(page)).toBeChecked();
  expect(await snapshot(page)).toEqual(active);
});

test("Shelter and repeated Fracture previews leave ordinary dice, log, units and RNG untouched", async ({ page }) => {
  await begin(page);
  const before = await snapshot(page);
  await unit(page, "S1").click();
  await page.getByLabel("Shelter target").selectOption("S2");
  await expect(page.getByTestId("shelter-preview")).toContainText("Spend 1 Quartz");
  await button(page, "Cancel preview").click();
  const preview = forecastAttack(redGorgeResonance, createGameState(redGorgeResonance, 1337), {
    type: "unit_action", unitId: "SC", action: "fracture", targetUnitId: "G1", path: ["D9"],
  });
  if (!preview.ok) throw Error(preview.error);
  for (let i = 0; i < 2; i++) {
    await unit(page, "SC").click();
    await unit(page, "G1").click();
    for (const [id, f] of [["forecast", preview.forecast.ordinaryComparison!.forecast], ["fracture", preview.forecast]] as const) {
      await expect(page.getByTestId(`${id}-ev`)).toHaveText(f.expectedLoss.toFixed(2));
      await expect(page.getByTestId(`${id}-scatter`)).toHaveText(`${Math.round(f.scatterChance! * 100)}%`);
      await expect(page.getByTestId(`${id}-cover`)).toHaveText(`${f.effectiveStars}★ / ${f.mitigationPct}%`);
    }
    await expect(button(page, /^Cast Fracture Note/)).toBeEnabled();
    expect(await snapshot(page)).toEqual(before);
    if (!i) await page.keyboard.press("Escape");
  }
  await button(page, /^Attack /).click();
  const after = await snapshot(page);
  expect(after.log).toContain("rolled 5, 4, 2, 3, 1, 5, 1, 2");
  await button(page, "Restart same seed").click();
  await unit(page, "SC").click();
  await unit(page, "G1").click();
  await button(page, /^Attack /).click();
  expect(await snapshot(page)).toEqual(after);
});

test("disabled workings explain movement, zero cover, existing Wards, supply and Scatter", async ({ page }) => {
  await begin(page);
  await button(page, "Sound effects").click();
  await unit(page, "SC").click();
  await hex(page, "D8").click();
  await expect(button(page, /^Cast Fracture Note/)).toBeDisabled();
  await expect(page.getByText("Moved this turn")).toBeVisible();
  await unit(page, "SC").click();
  await unit(page, "G1").click();
  await button(page, /^Cast Fracture Note/).click();
  await expect(unit(page, "G1")).toHaveAttribute("data-readiness", "scattered");
  await unit(page, "S1").click();
  await shelter(page, "S2");
  await unit(page, "S2").click();
  await expect(button(page, /^Cast Shelter Chord/)).toBeDisabled();
  await expect(page.getByText("Needs quartz or tuning")).toBeVisible();
  await expect(page.getByTestId("quartz-attacker")).toContainText("0");
  await pass(page);
  await unit(page, "WB").click();
  await unit(page, "B1").click();
  await expect(page.getByText("No stars to fracture")).toBeVisible();
  await expect(button(page, /^Cast Fracture Note/)).toBeDisabled();
  await unit(page, "G1").click();
  await expect(page.getByText("Scattered — cannot cast")).toBeVisible();
  await expect(button(page, /^Cast Shelter Chord/)).toBeDisabled();
  await button(page, /Wait \(Tune\)/).click();
  await pass(page);
  await settled(page);
  await expect(unit(page, "S2")).toHaveAttribute("data-ward-stars", "0");
  await expect(unit(page, "G1")).toHaveAttribute("data-readiness", "tuned");
  await expect(page.getByTestId("combat-log")).toContainText("ward faded");
  await button(page, "Restart same seed").click();
  await unit(page, "S1").click();
  await shelter(page, "S2");
  await unit(page, "S2").click();
  await expect(page.getByText("Target already warded")).toBeVisible();
  await expect(button(page, /^Cast Shelter Chord/)).toBeDisabled();
  await expect(page.getByTestId("game-shell")).toHaveAttribute("data-command-count", "1");
  await expect(page.getByTestId("game-shell")).toHaveAttribute("data-rng-state", "1337");
});

async function clearApproach(page: Page) {
  await pass(page);
  await move(page, "G1", "A4");
  await move(page, "G2", "G3");
}

test("a Tuned Ward on heavy Tower armor disables capped Quartz Fracture", async ({ page }) => {
  await begin(page);
  await move(page, "B1", "D5");
  await move(page, "S2", "D6");
  await clearApproach(page);
  await pass(page);
  await move(page, "B1", "D2");
  await unit(page, "S2").click();
  await button(page, /Wait \(Tune\)/).click();
  await pass(page);
  await pass(page);
  await unit(page, "S2").click();
  await hex(page, "D3").click();
  await expect(page.getByTestId("shelter-preview")).toContainText("Spend Tuning");
  await shelter(page, "B1");
  await pass(page);
  await expect(unit(page, "B1")).toHaveAttribute("data-ward-stars", "2");
  await expect(page.getByTestId("quartz-attacker")).toContainText("2");
  await unit(page, "WB").click();
  await unit(page, "B1").click();
  await expect(page.getByText("Target at 70% mitigation cap")).toBeVisible();
  await expect(button(page, /^Cast Fracture Note/)).toBeDisabled();
  await expect(button(page, /^Attack /)).toBeEnabled();
  await expect(page.getByTestId("forecast-scatter")).toHaveCount(0);
});

for (const [seed, loss] of [[9, 0], [8, 1], [1, 2]]) {
  test(`G1 burns its Ward on ${loss}-loss retaliation from B1`, async ({ page }) => {
    const now = new Date("2026-12-19T00:00:00Z");
    await page.clock.install({ time: now });
    await begin(page, seed);
    await move(page, "B1", "D5");
    await pass(page);
    await unit(page, "G2").click();
    await hex(page, "D4").click();
    await shelter(page, "G1");
    await settled(page);
    await unit(page, "G1").click();
    await unit(page, "B1").click();
    await expect(page.getByTestId("forecast-panel")).toContainText("Retaliation will burn your Ward");
    await page.clock.pauseAt(new Date(now.getTime() + 60000));
    await button(page, /^Attack /).click();
    await expect(unit(page, "G1")).toHaveAttribute("data-ward-stars", "1");
    await expect(page.getByTestId("ward-burn")).toHaveCount(0);
    await page.clock.runFor(660);
    await expect(page.getByTestId("board-strike")).toHaveAttribute("data-retaliation", "true");
    await expect(page.getByTestId("board-strike")).toHaveAttribute("data-loss", String(loss));
    await expect(page.getByTestId("ward-burn")).toBeVisible();
    await expect(page.getByTestId("ward-burn")).toContainText("Ward spent");
    await expect(unit(page, "G1")).toHaveAttribute("data-ward-stars", "0");
    await page.clock.runFor(660);
    await settled(page);
    await expect(unit(page, "G1")).toHaveAttribute("data-readiness", loss >= 2 ? "scattered" : "neutral");
    await expect(unit(page, "G1")).toHaveAttribute("data-strength", String(10 - loss));
  });
}

test("Example 2 Tower save restores the Ward, six-hit Tuned Fracture and downstream capture", async ({ page }) => {
  await begin(page, 26);
  // The shipped map has both Guards. Withdraw them so S1 and S2 can
  // follow the teaching line via D5 without a synthetic save or test hook.
  await move(page, "S1", "D5");
  await move(page, "S2", "D6");
  await clearApproach(page);
  await unit(page, "WB").click();
  await button(page, /Wait \(Tune\)/).click();
  await pass(page);
  await move(page, "S1", "D2", "Capture Tower");
  await unit(page, "S2").click();
  await hex(page, "D3").click();
  await shelter(page, "S1");
  const saved = await snapshot(page);
  await button(page, "Save").click();
  await expect(page.getByRole("status")).toHaveText("Saved in this browser.");

  async function finish() {
    await pass(page);
    await unit(page, "WB").click();
    await unit(page, "S1").click();
    await expect(page.getByTestId("forecast-cover")).toHaveText("4★ / 60%");
    await expect(page.getByTestId("fracture-cover")).toHaveText("2★ / 30%");
    await expect(page.getByTestId("forecast-panel")).toContainText("Consumes the target’s Ward");
    await expect(page.getByText(/Spend Tuning · Ordinary/)).toBeVisible();
    await button(page, /^Cast Fracture Note/).click();
    const hit = await snapshot(page);
    expect(hit.log).toContain("6 hits.");
    expect(hit.log).toContain("lost 4 Strength");
    await expect(unit(page, "S1")).toHaveAttribute("data-strength", "4");
    await expect(unit(page, "S1")).toHaveAttribute("data-readiness", "scattered");
    await expect(unit(page, "S1")).toHaveAttribute("data-ward-stars", "0");
    await expect(page.getByTestId("quartz-attacker")).toContainText("1");
    await expect(page.getByTestId("quartz-defender")).toContainText("2");
    await expect(page.getByTestId("tower-cp")).toContainText("12 / 20");
    for (const cp of [8, 4, 0]) {
      await pass(page);
      await unit(page, "S1").click();
      await button(page, "Capture Tower").click();
      await expect(page.getByTestId("tower-cp")).toContainText(`${cp} / 20`);
      if (cp) await pass(page);
    }
    await expect(page.getByTestId("result-modal")).toHaveAttribute("data-victory-reason", "tower_captured");
    return [hit, await snapshot(page)];
  }
  const direct = await finish();
  await page.reload();
  await toggle(page).check();
  await button(page, "Load").click();
  await expect(page.getByRole("status")).toHaveText("Match restored.");
  expect(await snapshot(page)).toEqual(saved);
  expect(await finish()).toEqual(direct);
});

test("solo playback settles on the engine's Resonance opening on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?seed=1337");
  await toggle(page).check();
  await page.getByLabel("Play mode").selectOption("solo_defender");
  await button(page, "Start match").click();
  await settled(page);
  const result = startMatch("solo_defender", 1337, redGorgeResonance);
  if (!result.ok) throw Error(result.error);
  for (const expected of result.match.state.units) {
    await expect(unit(page, expected.id)).toHaveAttribute("data-readiness", expected.readiness ?? "none");
    await expect(unit(page, expected.id)).toHaveAttribute("data-ward-stars", String(expected.ward?.stars ?? 0));
  }
  await expect(page.getByTestId("quartz-attacker")).toContainText(String(result.match.state.quartz!.attacker));
  await expect(button(page, "End Turn (Pass)")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
