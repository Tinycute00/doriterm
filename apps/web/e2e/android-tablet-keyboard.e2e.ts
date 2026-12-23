import { endAgent, startIdleShell } from "./agents.ts";
import { expect, test } from "./fixtures.ts";
import { fakeSoftKeyboard, key, keysBar, showKeyboard } from "./phone-key-bar.ts";

test.use({
  hasTouch: true,
  isMobile: true,
  viewport: { width: 1180, height: 820 },
  screen: { width: 1180, height: 820 },
  serviceWorkers: "block",
  userAgent: "Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 Chrome/158.0.0.0 Safari/537.36",
});

test("an Android tablet tap keeps hardware input quiet until Show keyboard is pressed", async ({ page }) => {
  const shell = startIdleShell("host", "tablet-keys");
  try {
    await fakeSoftKeyboard(page);
    await page.goto("/");
    await page
      .getByRole("complementary", { name: "Workspace" })
      .getByRole("button", { name: /tablet-keys/ })
      .first()
      .click();
    const term = page.locator('[data-focused="true"] [data-terminal]').first();
    const field = term.locator("textarea").first();
    await expect(term).toBeVisible({ timeout: 15_000 });
    await field.focus();
    await expect.poll(() => page.evaluate(() => window.visualViewport?.height)).toBe(484);
    await showKeyboard(page, 0);
    await page.keyboard.press("Shift");
    await expect(page.locator('[data-keyboard-mode="external"]')).toBeVisible();
    await expect(keysBar(page)).toHaveCount(0);
    await field.blur();
    await term.tap();
    await expect(field).toBeFocused();
    await expect(field).toHaveAttribute("inputmode", "none");
    expect(await page.evaluate(() => window.visualViewport?.height)).toBe(820);
    await page.keyboard.type("echo hardware-'ok'");
    await page.keyboard.press("Enter");
    await expect(term).toContainText("hardware-ok");
    await key(page, "Show key bar").tap();
    await key(page, "Show keyboard").tap();
    await expect(field).toBeFocused();
    await expect.poll(() => page.evaluate(() => window.visualViewport?.height)).toBe(484);
  } finally {
    endAgent("host", shell);
  }
});
