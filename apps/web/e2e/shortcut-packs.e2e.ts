import { expect, test } from "./fixtures.ts";
import { expectTouchTargets, keysBar, openPhoneTerminal, openShortcutPacks, PHONE } from "./phone-key-bar.ts";
import { openSettingsSection } from "./settings-sections.ts";

test.use({ serviceWorkers: "block", ...PHONE });

test("shortcut packs expose one pressed button and accept keyboard selection", async ({ page }) => {
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible({ timeout: 20_000 });
  await openSettingsSection(page, "Key bar");
  await page.getByRole("button", { name: /^Packs/ }).click();
  const packs = page.getByRole("dialog", { name: "Packs" });
  const toggle = packs.locator('[data-pack-row="tmux"]').getByRole("switch");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await packs.getByRole("button", { name: "Done", exact: true }).click();

  await openPhoneTerminal(page);
  await expect(keysBar(page).getByRole("button", { name: "Tmux prefix" })).toBeVisible();
  await keysBar(page).getByRole("button", { name: "Control", exact: true }).scrollIntoViewIfNeeded();
  await openShortcutPacks(page);
  const sheet = page.getByRole("dialog", { name: "Shortcut packs" });
  const list = sheet.getByRole("list");
  const selected = list.getByRole("button", { pressed: true });
  await expect(selected).toHaveCount(1);
  await expect(selected).toHaveAccessibleName(/^Tmux/);
  await expectTouchTargets(list);
  await list.getByRole("button", { name: "No pack", pressed: false }).press("Enter");
  await expect(sheet).toBeHidden();
  await expect(keysBar(page).getByRole("button", { name: "Tmux prefix" })).toHaveCount(0);

  await keysBar(page).getByRole("button", { name: "Control", exact: true }).scrollIntoViewIfNeeded();
  await openShortcutPacks(page);
  await expect(selected).toHaveCount(1);
  await expect(selected).toHaveAccessibleName("No pack");
});
