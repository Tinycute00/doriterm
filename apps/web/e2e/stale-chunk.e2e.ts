import { expect, test } from "./fixtures.ts";

test.use({ serviceWorkers: "block" });

for (const status of [200, 404]) {
  test(`a stale lazy module (${status}) reloads the current route once (#4345)`, async ({ page }) => {
    // The old entry imports a hash that disappeared on deploy. The next entry
    // imports a different URL, as it must even if WebKit cached the old failure.
    let entries = 0;
    let missing = 0;
    await page.route(/\/assets\/index-[\w-]+\.js$/, async (route) => {
      entries++;
      if (entries > 1) return route.continue();
      const response = await route.fetch();
      const body = (await response.text()).replaceAll(/consent-gate-[\w-]+\.js/g, "consent-gate-stale.js");
      expect(body).toContain("consent-gate-stale.js");
      return route.fulfill({ response, body });
    });
    await page.route("**/assets/consent-gate-stale.js", (route) => {
      missing++;
      return route.fulfill({
        status,
        contentType: status === 200 ? "text/html" : "text/plain",
        body: status === 200 ? "<!doctype html>" : "Not found",
      });
    });
    await page.goto("/?source=stale", { waitUntil: "commit" });
    await expect.poll(() => entries).toBe(2);
    await expect(page.getByRole("heading", { name: "Agents" })).toBeVisible();
    expect(missing).toBe(1);
    expect(entries).toBe(2);
    expect(new URL(page.url()).search).toBe("?source=stale");
    await expect(page.getByText("Doriterm stopped drawing")).toHaveCount(0);
  });
}
