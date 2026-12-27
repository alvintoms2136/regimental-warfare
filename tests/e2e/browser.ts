import { expect, test as baseTest } from "@playwright/test";

export const test = baseTest.extend<{ noBrowserErrors: void }>({
  noBrowserErrors: [async ({ page }, use) => {
    const errors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    page.on("pageerror", (error) => errors.push(error.message));
    await use();
    expect(errors).toEqual([]);
  }, { auto: true }],
});

export { expect };
