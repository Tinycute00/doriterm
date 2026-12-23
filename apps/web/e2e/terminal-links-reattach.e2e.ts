import type { Locator, Page } from "@playwright/test";
import { expect, openNewTerminal, test } from "./fixtures.ts";
import { commandModifier, pressShortcut } from "./platform-keys.ts";

// The service worker reloads the page once it takes control; only pwa.e2e.ts tests it.
test.use({ serviceWorkers: "block", permissions: ["clipboard-read", "clipboard-write"] });

/** Forty numbered pieces, so the URL wraps over several rows and each row has a piece no other row holds. */
const URL_TEXT = `https://example.com/${Array.from({ length: 40 }, (_, index) => `p${String(index).padStart(2, "0")}`).join("-")}`;

/** The page position of a column on the grid row whose text matches `text`. */
async function cellPoint(terminal: Locator, text: RegExp, col: number): Promise<{ x: number; y: number }> {
  const row = terminal.locator(".term-row").filter({ hasText: text }).last();
  await expect(row).toBeVisible({ timeout: 15_000 });
  const box = await row.boundingBox();
  const cell = await terminal.evaluate((element) =>
    parseFloat(getComputedStyle(element).getPropertyValue("--term-cell-width")),
  );
  if (box === null) throw new Error("the row has no box");
  return { x: box.x + (col + 0.5) * cell, y: box.y + box.height / 2 };
}

const opened = (page: Page): Promise<string[]> =>
  page.evaluate(() => (Reflect.get(window, "__opened") as string[] | undefined) ?? []);

/**
 * Whether the reattached view negotiated herdr-core's ordered size control (#4098). With it the core's repaint keeps
 * the URL's soft wraps; a core without it (the pinned 0.1.22) repaints each row hard-wrapped, so these tests check that
 * fallback as it is instead of skipping: a later change to either path fails one of them.
 */
async function sizeControl(page: Page): Promise<boolean> {
  const view = page.locator("[data-size-control]").last();
  // The size-control CI job sets this, so a core that failed to negotiate cannot pass there on the fallback.
  const expected = process.env["E2E_EXPECT_SIZE_CONTROL"];
  await expect(view).toHaveAttribute("data-size-control", expected === undefined ? /^(on|off)$/ : expected, {
    timeout: 15_000,
  });
  return (await view.getAttribute("data-size-control")) === "on";
}

test("a URL the terminal wrapped before a reattach still opens whole from any of its rows (#3009)", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const seen: string[] = [];
    Object.defineProperty(window, "__opened", { value: seen });
    window.open = (url?: string | URL) => {
      seen.push(String(url));
      return null;
    };
  });
  await page.goto("/");
  const terminal = await openNewTerminal(page);
  await terminal.getByRole("textbox").focus();
  await page.keyboard.type(`printf '%s\\n' '${URL_TEXT}'`);
  await page.keyboard.press("Enter");
  await expect(terminal.locator(".term-row").filter({ hasText: /p39\s*$/ })).toHaveCount(1, { timeout: 15_000 });

  // A reload attaches again, and the core repaints the terminal: the URL's rows must still be one wrapped line.
  await page.reload();
  const again = page.locator("[data-terminal]").last();
  const last = again.locator(".term-row").filter({ hasText: /p39\s*$/ });
  await expect(last).toHaveCount(1, { timeout: 30_000 });
  const modifier = (await commandModifier(page)) === "super" ? "Meta" : "Control";
  const negotiated = await sizeControl(page);
  // With size control, the row ending the URL, away from its start: only a link that follows the wrap back finds the
  // whole URL there. Without it the repaint broke the URL into rows, and its first row links only the text it holds.
  const point = negotiated
    ? await cellPoint(again, /p39\s*$/, 1)
    : await cellPoint(again, /^https:\/\/example\.com\//, 3);
  await page.keyboard.down(modifier);
  await page.mouse.click(point.x, point.y);
  await page.keyboard.up(modifier);
  if (negotiated) {
    await expect.poll(() => opened(page)).toEqual([URL_TEXT]);
    return;
  }
  await expect.poll(() => opened(page)).toHaveLength(1);
  const [first] = await opened(page);
  expect(URL_TEXT.startsWith(first ?? "-")).toBe(true);
  expect(first?.length).toBeLessThan(URL_TEXT.length);
});

test("a URL the terminal wrapped before a reattach copies as one line, with no break where it wrapped (#3009)", async ({
  page,
}) => {
  await page.goto("/");
  const terminal = await openNewTerminal(page);
  await terminal.getByRole("textbox").focus();
  await page.keyboard.type(`printf '%s\\n' '${URL_TEXT}'`);
  await page.keyboard.press("Enter");
  await expect(terminal.locator(".term-row").filter({ hasText: /p39\s*$/ })).toHaveCount(1, { timeout: 15_000 });

  await page.reload();
  const again = page.locator("[data-terminal]").last();
  await expect(again.locator(".term-row").filter({ hasText: /p39\s*$/ })).toHaveCount(1, { timeout: 30_000 });
  await again.getByRole("textbox").focus();
  const negotiated = await sizeControl(page);
  await pressShortcut(page, "terminal.select_all");
  await pressShortcut(page, "terminal.copy");
  const copied = (): Promise<string> => page.evaluate(() => navigator.clipboard.readText());
  if (negotiated) {
    await expect.poll(() => copied().then((text) => text.split("\n"))).toContain(URL_TEXT);
    return;
  }
  // Without size control the repaint's rows are hard lines: the URL copies broken where it wrapped, every character kept.
  await expect.poll(() => copied().then((text) => text.replace(/\n/g, "").includes(URL_TEXT))).toBe(true);
  expect((await copied()).split("\n")).not.toContain(URL_TEXT);
});
