import { expect, test } from "./browser";

test("the production shell displays the Red Gorge scenario without errors", async ({ page }, testInfo) => {
  await page.goto("/?seed=1337");
  await expect(
    page.getByRole("heading", { level: 1, name: "The Red Gorge Redoubt" }),
  ).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("red-gorge-shell.png") });
});
