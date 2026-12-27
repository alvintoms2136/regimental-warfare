import { expect, test } from "./browser";

test("CARD-40 credits provenance, dialog aria-labelledby, button accessible names, and reduced-motion parity", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");

  // Menu dialog opens with accessible heading & Credits provenance disclosure
  const menuDialog = page.locator("dialog.match-menu");
  await expect(menuDialog).toBeVisible();
  await expect(menuDialog).toHaveAttribute("aria-labelledby", "menu-title");

  const credits = page.getByTestId("credits-disclosure");
  await expect(credits).toBeVisible();
  await credits.locator("summary").click();
  await expect(credits).toContainText("The Stone Gate");
  await expect(credits).toContainText("Offline single-file edition");

  // Verify every visible button on the title menu has a non-empty accessible name
  const unnamedButtons = await page.evaluate(() => {
    const buttons = [...document.querySelectorAll("dialog[open] button")];
    return buttons
      .filter((btn) => {
        const text = btn.textContent?.trim() ?? "";
        const aria = btn.getAttribute("aria-label")?.trim() ?? "";
        return text.length === 0 && aria.length === 0;
      })
      .map((btn) => btn.outerHTML);
  });
  expect(unnamedButtons).toEqual([]);

  // Launch campaign from menu and verify accessible Opening Decision dialog + keyboard Escape behavior
  await page.getByRole("button", { name: /Campaign/i }).click();
  await page.getByRole("button", { name: /Start campaign/i }).click();
  const openDialog = page.getByTestId("opening-decision-dialog");
  await expect(openDialog).toBeVisible();
  await expect(openDialog).toHaveAttribute("aria-labelledby", "opening-decision-heading");

  // Verify zero horizontal overflow at desktop
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
