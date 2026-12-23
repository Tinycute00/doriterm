import { expect, openNewTerminal, pressNewTab, terminalCount, test } from "./fixtures.ts";
import { routeHcSocket } from "./hc-socket.ts";

// The service worker reloads the page once it takes control; only pwa.e2e.ts tests it.
test.use({ serviceWorkers: "block" });

// A terminal this page asked for takes the keyboard once its stream attaches. The attach can land after the person has
// opened New tab's menu again, with the keyboard still on its trigger: the menu is not modal and closes when the
// keyboard leaves it, so taking the keyboard then closes the menu under the click that was choosing from it (#4061).
test("a terminal whose attach lands while New tab's menu is open leaves the menu open", async ({ page }) => {
  const link = await routeHcSocket(page);
  await page.goto("/");
  await openNewTerminal(page);
  const release = link.hold("terminal.attach");
  const count = await terminalCount(page);
  const newTab = page.getByRole("button", { name: "New tab", exact: true });
  await pressNewTab(newTab);
  await count.grown();
  await expect(page.locator('[data-focused="true"] [data-terminal]')).not.toContainText("$");

  await newTab.click();
  const terminal = page.getByRole("menuitem", { name: /^Terminal/ });
  await expect(terminal).toBeVisible();
  await newTab.focus();
  await expect(newTab).toHaveAttribute("aria-expanded", "true");

  release();
  const attached = page.locator('[data-focused="true"] [data-terminal][data-ready="true"]');
  await expect(attached).toContainText("$", { timeout: 15_000 });
  await expect(newTab).toHaveAttribute("aria-expanded", "true");
  await expect(terminal).toBeVisible();
  await terminal.click();
  await expect(terminal).toHaveCount(0);
});
