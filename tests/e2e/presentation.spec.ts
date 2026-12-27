import { expect, test } from "./browser";
import { startMatch } from "../../src/ui/match";

test("the title screen launches either mode and returns to an active match", async ({ page }, testInfo) => {
  await page.goto("/");
  const menu = page.getByRole("dialog", { name: "The Red Gorge Redoubt" });
  await expect(menu).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("red-gorge-menu.png") });
  await menu.getByRole("button", { name: "Play Solo Defender" }).click();
  const shell = page.getByTestId("game-shell");
  await expect(shell).toHaveAttribute("data-mode", "solo_defender");
  await page.getByRole("button", { name: "Skip animation" }).click();
  const soloSeed = await shell.getAttribute("data-seed");
  const commands = await shell.getAttribute("data-command-count");
  const crest = page.getByRole("button", { name: "Main menu" });
  await crest.click();
  await menu.getByRole("button", { name: "Resume match" }).click();
  await expect(shell).toHaveAttribute("data-command-count", commands!);
  await crest.click();
  await menu.getByRole("button", { name: "New local match" }).click();
  await expect(menu).not.toBeVisible();
  await expect(shell).not.toHaveAttribute("data-seed", soloSeed!);
  await expect(shell).toHaveAttribute("data-mode", "local_two_player");
  await expect(shell).toHaveAttribute("data-command-count", "0");
});

test("the illustrated board, guide and opt-in audio leave a pending order intact", async ({ page }) => {
  await page.goto("/?seed=1337");
  const shell = page.getByTestId("game-shell");
  const atlas = page.locator("#terrain-atlas");
  expect(await atlas.evaluate(async element => {
    const image = new Image();
    image.src = element.getAttribute("href")!;
    await image.decode();
    return [image.naturalWidth, image.naturalHeight];
  })).toEqual([1536, 1024]);
  await expect(page.locator(".terrain-art")).toHaveCount(63);
  await expect(page.locator(".regiment")).toHaveCount(5);
  await page.getByRole("button", { name: /Select Goblin Skirmishers .*D7/ }).click();
  await page.locator('[data-hex="D5"]').press("Enter");
  await expect(page.getByTestId("planned-hex")).toHaveText("D5");
  await page.getByRole("button", { name: "Field guide" }).click();
  const guide = page.getByRole("dialog");
  await expect(guide).toContainText("Two ways to win");
  await guide.getByRole("button", { name: "Next" }).click();
  await expect(guide).toContainText("Give your first order");
  await guide.getByRole("button", { name: "Next" }).click();
  await expect(guide).toContainText("2–5");
  await guide.getByRole("button", { name: "Next" }).click();
  await expect(guide).toContainText("20 capture points");
  await guide.getByRole("button", { name: "Next" }).click();
  await expect(guide).toContainText("Cannot cross ridges");
  await expect(guide).toContainText("Attacking infantry can capture the Tower");
  await expect(guide).toContainText("10% per Armor point and 15% per Cover star, up to 70%");
  await page.keyboard.press("Escape");
  await expect(guide).not.toBeVisible();
  await expect(page.getByTestId("planned-hex")).toHaveText("D5");

  for (const name of ["Sound effects", "Music"]) {
    const control = page.getByRole("button", { name, exact: true });
    await expect(control).toHaveAttribute("aria-pressed", "false");
    await control.click();
    await expect(control).toHaveAttribute("aria-pressed", "true");
    await control.click();
    await expect(control).toHaveAttribute("aria-pressed", "false");
  }
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("planned-hex")).toHaveCount(0);
  await expect(shell).toHaveAttribute("data-command-count", "0");
  await expect(shell).toHaveAttribute("data-rng-state", "1337");
});

test("skip shows the identical solo turn and the HUD follows the actual acting army", async ({ page }) => {
  const now = new Date("2026-12-11T12:00:00Z");
  await page.clock.install({ time: now });
  await page.clock.pauseAt(new Date(now.getTime() + 1000));
  await page.goto("/?mode=solo_defender&seed=1337");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByTestId("game-shell")).toHaveAttribute("data-mode", "solo_defender");
  await expect(page.getByTestId("game-shell")).toHaveAttribute("data-seed", "1337");
  await expect(page.getByLabel("Play mode")).toHaveValue("solo_defender");
  await expect(page.getByLabel("Match seed")).toHaveValue("1337");
  const turn = page.getByTestId("round-indicator");
  await expect(turn).toContainText("Attackers");
  await page.getByRole("button", { name: "Skip animation" }).click();
  await expect(turn).toContainText("Defenders");
  const match = startMatch("solo_defender", 1337);
  if (!match.ok) throw new Error(match.error);
  const shell = page.getByTestId("game-shell");
  const { state, events } = match.match;
  await expect(shell).toHaveAttribute("data-rng-state", String(state.rngState));
  await expect(shell).toHaveAttribute("data-command-count", String(state.commandCount));
  await expect(page.getByTestId("combat-log").getByRole("listitem")).toHaveCount(events.length);
  for (const unit of state.units) {
    const token = page.locator(`[data-unit="${unit.id}"]`);
    await expect(token).toHaveAttribute("data-position", unit.hex);
    await expect(token).toHaveAttribute("data-strength", String(unit.strength));
  }
  await page.locator('[data-unit="WB"]').click();
  await page.locator('[data-unit="FC"]').click();
  await page.getByRole("button", { name: /^Attack Field Commander/ }).click();
  await expect(turn).toContainText("Defenders");
  await expect(page.getByTestId("board-strike")).toHaveAttribute("data-source", "WB");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("tactical-board")).toHaveAttribute("aria-busy", "false");
});

test.describe("touch play", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("map and attack controls fit a narrow viewport", async ({ page }) => {
    await page.goto("/?seed=1337");
    await page.locator('[data-unit="WB"]').tap();
    await expect(page.getByTestId("inspector")).toContainText("2–5");
    await expect(page.getByRole("button", { name: "Close inspection" })).toBeInViewport();
    await page.getByRole("button", { name: "Close inspection" }).tap();
    await page.locator('[data-unit="S1"]').tap();
    await page.locator('[data-hex="D5"]').tap();
    await page.locator('[data-unit="G1"]').tap();
    const attack = page.getByRole("button", { name: /^Attack Town Guard/ });
    await expect(attack).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId("tactical-board")).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    await attack.tap();
    await expect(page.getByTestId("game-shell")).toHaveAttribute("data-command-count", "1");
  });
});

test("inspection preserves orders, attack targets and dice", async ({ page }, testInfo) => {
  await page.goto("/?mode=local_two_player&seed=42");
  const shell = page.getByTestId("game-shell");
  await expect(shell).toHaveAttribute("data-seed", "42");
  await expect(page.locator(".tower-card")).toContainText("lose immediately");
  const unit = (id: string) => page.locator(`[data-unit="${id}"]`);
  await unit("S1").click();
  await page.locator('[data-hex="D5"]').click();
  await unit("WB").press("Enter");
  await expect(page.getByTestId("inspector")).toContainText("Wand Battery");
  await expect(page.locator('[data-hex="B4"]')).toHaveAttribute("data-movement", "true");
  await expect(page.locator('[data-hex="B5"]')).toHaveAttribute("data-threat", "false");
  await expect(page.locator('[data-hex="D5"]')).toHaveAttribute("data-threat", "true");
  await expect(page.locator('.regiment[aria-pressed="true"]')).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("inspection.png") });
  await page.locator('[data-hex="A1"]').click();
  await expect(page.getByTestId("inspector")).toHaveCount(0);
  await expect(page.getByTestId("planned-hex")).toHaveText("D5");
  await unit("G1").click();
  await expect(page.getByTestId("attack-telegraph")).toHaveAttribute("data-target", "G1");
  await page.getByRole("button", { name: "Inspect target" }).click();
  await expect(page.getByTestId("attack-telegraph")).toHaveCount(0);
  await expect(page.getByTestId("inspector")).toContainText("Town Guard");
  await expect(page.getByTestId("inspector")).toContainText("blocks capture");
  await expect(page.getByTestId("inspector")).not.toContainText("Captures the Tower");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("attack-telegraph")).toHaveAttribute("data-target", "G1");
  await expect(page.getByRole("button", { name: /^Attack Town Guard/ })).toBeVisible();
  await expect(shell).toHaveAttribute("data-command-count", "0");
  await expect(shell).toHaveAttribute("data-rng-state", "42");
  await page.keyboard.press("Escape");
  await unit("S1").click();
  await page.getByRole("button", { name: "Wait", exact: true }).click();
  await unit("S1").click();
  await expect(page.getByTestId("inspector")).toContainText("Already acted");
  await expect(page.locator('.regiment[aria-pressed="true"]')).toContainText("S1");
  await expect(shell).toHaveAttribute("data-command-count", "1");
});
