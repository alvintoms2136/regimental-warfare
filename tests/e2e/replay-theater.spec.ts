import { expect, test } from "./browser";
import replays from "../../fixtures/replays/red-gorge.v1.json" with { type: "json" };
import { exportSave } from "../../src/engine/replay";
import { redGorge } from "../../src/engine/scenario";
import type { Command } from "../../src/engine/types";

test("CARD-43 Replay Theater scrubs orders forward/backward without mutating live match state or RNG", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const golden = replays.find((r) => r.outcome === "tower_captured")!;
  const saveJson = exportSave(redGorge, golden.seed, "local_two_player", golden.commands as unknown as readonly Command[]);

  await page.goto("/?seed=1337");
  await page.getByLabel("Import match file").setInputFiles({
    name: "tower-captured.json",
    mimeType: "application/json",
    buffer: Buffer.from(saveJson),
  });

  const shell = page.getByTestId("game-shell");
  await expect(page.getByTestId("result-modal")).toBeVisible();
  const committedCmdCount = await shell.getAttribute("data-command-count");
  const committedRng = await shell.getAttribute("data-rng-state");

  // Launch Replay Theater directly from ResultDialog
  await page.getByTestId("result-replay-btn").click();
  const theater = page.getByTestId("replay-theater");
  await expect(theater).toBeVisible();
  await expect(theater).toHaveAttribute("data-replay-step", String(golden.commands.length));

  // Scrub back to Order 0 (opening deployment) and verify board restores opening Tower CP & Round 1
  await page.getByTestId("replay-first-btn").click();
  await expect(theater).toHaveAttribute("data-replay-step", "0");
  await expect(page.getByTestId("tower-cp")).toContainText("20 / 20 CP");
  await expect(page.getByTestId("round-indicator")).toContainText("Round 1 / 5");
  await expect(page.getByTestId("replay-step-events")).toContainText("Opening deployment");

  // Step forward once and verify step 1 events render
  await page.getByTestId("replay-next-btn").click();
  await expect(theater).toHaveAttribute("data-replay-step", "1");
  await expect(page.getByTestId("replay-step-events")).not.toContainText("Opening deployment");

  // Jump to Last order and verify final captured state (0 / 20 CP)
  await page.getByTestId("replay-last-btn").click();
  await expect(theater).toHaveAttribute("data-replay-step", String(golden.commands.length));
  await expect(page.getByTestId("tower-cp")).toContainText("0 / 20 CP");

  // Verify keyboard ArrowLeft steps backward and Escape exits cleanly
  await page.getByTestId("replay-scrubber").focus();
  await page.keyboard.press("ArrowLeft");
  await expect(theater).toHaveAttribute("data-replay-step", String(golden.commands.length - 1));
  await page.keyboard.press("Escape");
  await expect(theater).toHaveCount(0);

  // Live committed state & RNG remained 100% untouched throughout replay scrubbing
  await expect(shell).toHaveAttribute("data-command-count", committedCmdCount!);
  await expect(shell).toHaveAttribute("data-rng-state", committedRng!);

  // Re-open from Orders panel on 390x844 phone viewport and verify zero horizontal overflow
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByTestId("open-replay-btn").click();
  await expect(theater).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
