import fixture from "../../fixtures/red-gorge.v1.json" with { type: "json" };
import { reachableHexes } from "../../src/engine/movement";
import { applyCommand } from "../../src/engine/game";
import { createGameState, redGorge } from "../../src/engine/scenario";
import { expect, test } from "./browser";

test("renders the scenario fixture on one desktop viewport with no browser errors", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/?seed=1337");
  const board = page.getByTestId("tactical-board");
  await expect(board.locator("[data-hex]")).toHaveCount(fixture.grid.cols * fixture.grid.rows);
  await expect(board.locator("[data-unit]")).toHaveCount(fixture.units.length);
  const portraits = await board.locator(".unit-art").evaluateAll(async (elements) => {
    const sources = new Set(elements.map((element) => element.getAttribute("href")!));
    await Promise.all([...sources].map(async (src) => {
      const image = new Image();
      image.src = src;
      await image.decode();
    }));
    return sources.size;
  });
  expect(portraits).toBe(6);
  for (const unit of fixture.units) {
    const token = board.locator(`[data-unit="${unit.id}"]`);
    await expect(token).toHaveAttribute("data-position", unit.hex);
    await expect(token).toHaveAttribute("data-strength", String(unit.strength));
    await expect(token).toHaveAttribute("data-side", unit.side);
  }
  await expect(board.locator('[data-hex="D2"]')).toHaveAttribute("data-terrain", "tower");
  await expect(board.locator('[data-hex="D5"]')).toHaveAttribute("data-terrain", "bridge");
  await expect(board.locator('[data-unit="FC"] .commander-mark')).toBeVisible();
  await expect(board.locator('[data-unit="FC"]')).toHaveAttribute("data-commander", "true");
  await expect(page.getByTestId("tower-cp")).toContainText("20 / 20 CP");
  await expect(page.getByTestId("round-indicator")).toContainText("Round 1 / 5");
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(1080);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({ path: testInfo.outputPath("red-gorge-board.png") });
});

test("the bridge attack follows the previewed path and shows the rolled damage and counterattack", async ({ page }, testInfo) => {
  const now = new Date("2026-12-10T17:00:00Z");
  await page.clock.install({ time: now });
  await page.clock.pauseAt(new Date(now.getTime() + 5000));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/?seed=1337");
  const board = page.getByTestId("tactical-board");
  const goblin = board.locator('[data-unit="S1"]');
  const guard = board.locator('[data-unit="G1"]');
  const opening = createGameState(redGorge, 1337);
  const route = reachableHexes(redGorge, opening, "S1").find(({ hex }) => hex === "D5")!;
  const result = applyCommand(redGorge, opening, {
    type: "unit_action", action: "attack", unitId: "S1", targetUnitId: "G1", path: route.path,
  });
  if (!result.ok) throw new Error(result.error);
  const strikes = result.events.filter((event) => event.type === "strike");
  expect(strikes).toHaveLength(2);

  await goblin.click();
  await board.locator('[data-hex="D5"]').click();
  const preview = await page.getByTestId("preview-path").getAttribute("points");
  await guard.click();
  await page.getByRole("button", { name: /^Attack Town Guard/ }).click();
  await expect(page.getByTestId("committed-path")).toHaveAttribute("points", preview!);
  await expect(page.getByTestId("end-turn-btn")).toBeDisabled();
  const movement = await page.getByTestId("moving-unit").evaluate((element) => {
    const animation = element.getAnimations()[0];
    const effect = animation?.effect as KeyframeEffect;
    const keyframes = effect.getKeyframes();
    const points = keyframes.map(({ transform }) => {
      const { e, f } = new DOMMatrix(String(transform));
      return [e, f];
    });
    const easings = keyframes.map(({ easing }) => easing);
    const duration = effect.getComputedTiming().duration as number;
    animation.pause();
    animation.currentTime = duration / 2;
    const { e, f } = new DOMMatrix(getComputedStyle(element).transform);
    return { points, easings, duration, midpoint: [e, f] };
  });
  const routeCenters = preview!.split(" ").map((point) => point.split(",").map(Number));
  const [startX, startY] = routeCenters[0];
  expect(routeCenters).toHaveLength(3);
  expect(movement.points).toHaveLength(routeCenters.length);
  expect(movement.easings[0]).toBe("cubic-bezier(0.22, 1, 0.36, 1)");
  for (const [index, [x, y]] of routeCenters.entries()) {
    expect(movement.points[index][0]).toBeCloseTo(x - startX, 3);
    expect(movement.points[index][1]).toBeCloseTo(y - startY, 3);
  }
  expect(movement.midpoint[0]).toBeCloseTo(movement.points[1][0], 3);
  expect(movement.midpoint[1]).toBeCloseTo(movement.points[1][1], 3);

  const hit = page.getByTestId("board-strike");
  await expect(hit).toHaveCount(0);
  await page.clock.runFor(movement.duration + 20);
  await expect(hit).toHaveAttribute("data-source", "S1");
  if (strikes[0].loss > 0) {
    const stageAnimations = await page.getByTestId("board-stage").evaluate((element) => element.getAnimations().length);
    expect(stageAnimations).toBeGreaterThan(0);
  }
  await expect(hit).toHaveAttribute("data-impact-hex", "C4");
  await expect(hit).toHaveAttribute("data-loss", String(strikes[0].loss));
  await expect(hit).toHaveAttribute("data-impact-tier", strikes[0].loss >= 4 ? "heavy" : strikes[0].loss > 0 ? "light" : "miss");
  await expect(hit).toContainText(`−${strikes[0].loss}`);
  await expect(guard).toHaveAttribute("data-strength", String(strikes[0].targetRemaining));
  await expect(goblin).toHaveAttribute("data-position", "D5");
  await expect(page.getByTestId("combat-log")).not.toContainText("retaliated");
  await page.screenshot({ path: testInfo.outputPath("red-gorge-bridge-strike.png") });

  await page.clock.runFor(650);
  await expect(hit).toHaveAttribute("data-source", "G1");
  await expect(hit).toHaveAttribute("data-retaliation", "true");
  await expect(hit).toHaveAttribute("data-impact-hex", "D5");
  await expect(hit).toHaveAttribute("data-loss", String(strikes[1].loss));
  await expect(hit).toContainText("Counter");
  await expect(goblin).toHaveAttribute("data-strength", String(strikes[1].targetRemaining));
  await page.clock.runFor(650);
  await expect(board).toHaveAttribute("aria-busy", "false");
  await expect(hit).toHaveCount(0);
  await expect(page.getByTestId("game-shell")).toHaveAttribute("data-command-count", "1");
  await expect(page.getByTestId("game-shell")).toHaveAttribute("data-rng-state", String(result.state.rngState));
});

test("reduced motion skips travel while keeping the strike readable", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?seed=1337");
  const board = page.getByTestId("tactical-board");
  await board.locator('[data-unit="S1"]').click();
  await board.locator('[data-hex="D5"]').click();
  await board.locator('[data-unit="G1"]').click();
  await page.getByRole("button", { name: /^Attack Town Guard/ }).click();
  await expect(board.locator('[data-unit="S1"]')).toHaveAttribute("data-position", "D5");
  await expect(page.getByTestId("moving-unit")).toHaveCount(0);
  await expect(page.getByTestId("board-strike")).toBeVisible();
  await expect(page.locator(".strike-streak")).toHaveCSS("animation-name", "none");
  await expect(page.locator(".strike-damage-group")).toHaveCSS("animation-name", "none");
  expect(await page.getByTestId("board-stage").evaluate((element) => element.getAnimations().length)).toBe(0);
});

test("previews exactly the engine's legal destinations and cancels without a command or RNG change", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/?seed=1337");
  const shell = page.getByTestId("game-shell");
  const board = page.getByTestId("tactical-board");
  const unit = board.locator('[data-unit="S1"]');
  await unit.click();
  const routes = reachableHexes(redGorge, createGameState(redGorge, 1337), "S1");
  const shown = board.locator('[data-hex][data-reachable="true"]');
  await expect(shown).toHaveCount(routes.length);
  expect((await shown.evaluateAll((cells) => cells.map((cell) => cell.getAttribute("data-hex")))).sort())
    .toEqual(routes.map((route) => route.hex).sort());

  await board.locator('[data-hex="D5"]').click();
  await expect(page.getByTestId("planned-hex")).toHaveText("D5");
  await expect(page.getByTestId("preview-path")).toBeVisible();
  await expect(board.locator('[data-unit="G1"]')).toHaveAttribute("data-targetable", "true");
  await board.locator('[data-unit="G1"]').hover();
  await expect(page.getByTestId("forecast-panel")).toBeVisible();
  await expect(page.getByTestId("attack-telegraph")).toHaveAttribute("data-target", "G1");
  await expect(page.getByTestId("attack-telegraph")).toHaveAttribute("data-ranged", "false");
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight)).toBe(1080);
  await expect(board).toBeInViewport({ ratio: 1 });
  await expect(unit).toHaveAttribute("data-position", "D7");
  await expect(shell).toHaveAttribute("data-rng-state", "1337");
  await expect(shell).toHaveAttribute("data-command-count", "0");

  await page.getByRole("button", { name: "Cancel preview" }).click();
  await expect(page.getByTestId("preview-path")).toHaveCount(0);
  await expect(page.getByTestId("attack-telegraph")).toHaveCount(0);
  await expect(shown).toHaveCount(0);
  await expect(unit).toHaveAttribute("data-position", "D7");
  await expect(shell).toHaveAttribute("data-rng-state", "1337");
  await expect(shell).toHaveAttribute("data-command-count", "0");
});

test("ranged battery previews and volleys draw a curved parabolic arc", async ({ page }) => {
  await page.goto("/?seed=1337");
  const board = page.getByTestId("tactical-board");
  await board.locator('[data-unit="SC"]').click();
  await board.locator('[data-unit="G1"]').hover();
  const telegraph = page.getByTestId("attack-telegraph");
  await expect(telegraph).toHaveAttribute("data-ranged", "true");
  expect(await telegraph.locator(".telegraph-arc").getAttribute("d")).toContain(" Q ");
  await board.locator('[data-unit="G1"]').click();
  await page.getByRole("button", { name: /^Attack Town Guard/ }).click();
  const strike = page.getByTestId("board-strike");
  await expect(strike).toHaveAttribute("data-ranged", "true");
  expect(await strike.locator(".strike-streak").getAttribute("d")).toContain(" Q ");
});
