import { expect, test } from "./fixtures.ts";

test.use({ serviceWorkers: "block" });

test("reopening Pair a device waits for a fresh answer instead of showing the previous result", async ({ page }) => {
  await page.addInitScript(() => {
    let opens = 0;
    const held = Promise.withResolvers<void>();
    window.addEventListener("release-offer", () => held.resolve(), { once: true });
    Object.assign(window, {
      doriface: {
        pairOffer: async (request: string) => {
          if (request !== "open") throw new Error("Expected a device offer");
          if (++opens === 1) return { state: "paired", device: null };
          await held.promise;
          return { state: "expired" };
        },
      },
    });
  });
  await page.goto("/settings#device");
  const open = page.getByRole("button", { name: "Pair a device", exact: true });
  const dialog = page.getByRole("dialog", { name: "Pair a device" });
  await open.click();
  await expect(dialog.getByText("Paired", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(dialog).toHaveCount(0);

  await open.click();
  await expect(dialog).toContainText("Asking this computer's host for a code");
  await page.evaluate(() => window.dispatchEvent(new Event("release-offer")));
  await expect(dialog.getByRole("button", { name: "Try again" })).toBeVisible();
});
