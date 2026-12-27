import { expect, test } from "./browser";

test("CARD-46 Resonance Codex v2 is opt-in on Twin Fords, renders Paladin Conductor meter & Bridge Memory imprint, and isolates saves", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");

  // Select Twin Fords and enable opt-in Resonance Codex v2
  await page.getByRole("button", { name: /Twin Fords/i }).click();
  const v2Checkbox = page.getByRole("checkbox", { name: "Resonance Codex v2" });
  await expect(v2Checkbox).not.toBeChecked();
  await v2Checkbox.check();
  await page.getByRole("button", { name: "Local two-player" }).click();

  const shell = page.getByTestId("game-shell");
  await expect(shell).toHaveAttribute("data-scenario", "twin-fords");
  await expect(shell).toHaveAttribute("data-variant", "resonance-codex-v2");
  await expect(page.getByTestId("quartz-attacker")).toContainText("2");
  await expect(page.getByTestId("quartz-defender")).toContainText("2");

  // Inspect Paladin Conductor FC (0/6 pips, Conduct disabled cleanly with reason)
  await page.locator('[data-unit="FC"]').click();
  await expect(page.getByTestId("conductor-pips-FC")).toContainText("0/6");
  await expect(page.getByTestId("conductor-preview")).toContainText("0/6 pips");
  await expect(page.getByTestId("conduct-btn")).toBeDisabled();
  await page.getByRole("button", { name: "Cancel preview" }).click();

  // Move N1 onto Bridge F3 (Neutral -> Bridge Memory disabled until Tuned), wait, pass both sides, Tune on F3, pass, Imprint Bridge Memory!
  await page.locator('[data-unit="N1"]').click();
  await page.locator('[data-hex="F3"]').click();
  await expect(page.getByTestId("bridge-memory-preview")).toContainText("Needs Tuned readiness");
  await expect(page.getByTestId("imprint-bridge-btn")).toBeDisabled();
  await page.getByRole("button", { name: "Move + Wait" }).click();

  await page.getByTestId("end-turn-btn").click(); // End Attacker R1
  await page.getByTestId("end-turn-btn").click(); // End Defender R1

  // Tune N1 stationary on Bridge F3
  await page.locator('[data-unit="N1"]').click();
  await page.getByRole("button", { name: "Wait (Tune)" }).click();
  await expect(page.locator('[data-unit="N1"]')).toHaveAttribute("data-readiness", "tuned");

  await page.getByTestId("end-turn-btn").click(); // End Attacker R2
  await page.getByTestId("end-turn-btn").click(); // End Defender R2

  // Now N1 is Tuned on Bridge F3 -> imprint Bridge Memory!
  await page.locator('[data-unit="N1"]').click();
  await expect(page.getByTestId("imprint-bridge-btn")).toBeEnabled();
  await page.getByTestId("imprint-bridge-btn").click();
  await expect(page.getByTestId("bridge-imprint-F3")).toContainText("+1★");
  await expect(page.getByTestId("combat-log")).toContainText("imprinted Bridge Memory");

  // Save in isolated Codex v2 slot and restore cleanly after reload
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const keys = await page.evaluate(() => Object.keys(localStorage));
  expect(keys).toContain("regimental-warfare/twin-fords-resonance-codex-v2.v1/save");

  await page.reload();
  await page.getByRole("button", { name: /Twin Fords/i }).click();
  await page.getByRole("checkbox", { name: "Resonance Codex v2" }).check();
  await page.getByRole("button", { name: /Load saved match/i }).click();
  await expect(shell).toHaveAttribute("data-variant", "resonance-codex-v2");
  await expect(page.getByTestId("bridge-imprint-F3")).toContainText("+1★");
});
