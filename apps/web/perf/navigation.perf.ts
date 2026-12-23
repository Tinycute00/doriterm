// Phone navigation (#3459 A3): opening a terminal from the Agents list, a space's tab and the header's New tab, going
// Back by button and by the edge swipe, and opening the command palette from the list's jump field. Each action is
// measured from the tap until the screen it brings is at rest.
import type { Page } from "@playwright/test";
import { atRest } from "../e2e/at-rest.ts";
import { endOwnTerminals } from "../e2e/own-terminals.ts";
import { swipe } from "../e2e/touch-swipe.ts";
import { measure } from "./measure.ts";
import { expect, test } from "./phone-test.ts";
import { nextPaint } from "./probe.ts";
import { agentCard, seedPhone, sendStreamChunk } from "./seed.ts";

endOwnTerminals();

const agentsHeading = (page: Page) => page.getByRole("heading", { name: "Agents" });
const shownTerminal = (page: Page) => page.locator("[data-terminal]").first();

async function onAgents(page: Page): Promise<void> {
  await page.goto("/");
  await expect(agentCard(page, 0)).toBeVisible({ timeout: 30_000 });
  await atRest(page);
}

async function openAgent(page: Page): Promise<void> {
  await agentCard(page, 0).click();
  await expect(shownTerminal(page)).toBeVisible({ timeout: 20_000 });
  await atRest(page);
}

async function backToAgents(page: Page, by: () => Promise<void>): Promise<void> {
  await by();
  await expect(agentsHeading(page)).toBeVisible();
  await atRest(page);
}

test("agent-open", async ({ page }) => {
  seedPhone();
  await onAgents(page);
  await measure(page, "agent-open", () => openAgent(page));
});

test("agent-back", async ({ page }) => {
  seedPhone();
  await onAgents(page);
  await openAgent(page);
  const back = page.getByRole("banner").getByRole("button", { name: /^Back/ });
  await measure(page, "agent-back", () => backToAgents(page, () => back.click()));
});

test("edge-swipe-back", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "the swipe is sent as CDP touch events, which only Chromium takes");
  seedPhone();
  await onAgents(page);
  await openAgent(page);
  await measure(page, "edge-swipe-back", () => backToAgents(page, () => swipe(page, 4, 300, 600)));
});

/**
 * Preloads the terminal font stack before a measured first-terminal open so an async HTTP font fetch (`loadingdone`)
 * does not race with ResizeObserver / terminal attach mid-transition and add non-deterministic restyle passes (#4012).
 */
async function warmTerminalFonts(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await Promise.all([...document.fonts].map((face) => face.load().catch(() => undefined)));
    await document.fonts.ready;
  });
}

/**
 * Pauses infinite spinner animations before recording so headless Chromium's main-thread KeyframeEffect ticks do not
 * add ~32-36 restyles per painted frame (which varies with CPU speed and penalizes faster rounds that draw more frames,
 * #4012). Finite push/arrive transitions and DOM/CSS layout work stay untouched.
 */
async function pauseAmbientSpinners(page: Page): Promise<void> {
  await page.addStyleTag({ content: '[data-slot="spinner-turn"] { animation-play-state: paused !important; }' });
}

const STREAM_CHUNKS = ["chunk-1", "chunk-2", "chunk-3"] as const;

test("space-tab-open", async ({ page }) => {
  const seeded = seedPhone({ streaming: true });
  await page.goto("/?v=spaces");
  await page
    .getByRole("main")
    .getByRole("button", { name: /^website\b/ })
    .first()
    .click();
  const tabs = page.getByRole("region", { name: "Tabs" });
  await expect(tabs.getByRole("button").first()).toBeVisible({ timeout: 30_000 });
  await warmTerminalFonts(page);
  await pauseAmbientSpinners(page);
  await atRest(page);
  // The tab of agent-04, whose program streams output: opening it mounts a live terminal with a fixed scrollback
  // backlog, then receives a fixed set of live chunks so the streaming render path is measured deterministically (#4012).
  const streaming = seeded.tabs["website"]?.[1] ?? "";
  await measure(page, "space-tab-open", async () => {
    // A row reads its name, then its pane count with no space between ("agent-041 pane").
    await tabs
      .getByRole("button")
      .filter({ hasText: /^agent-04\d+ panes?/ })
      .first()
      .click();
    const terminal = page.locator(`[data-terminal="${streaming}"]`);
    await expect(terminal).toBeVisible({ timeout: 20_000 });
    await atRest(page);
    for (const mark of STREAM_CHUNKS) {
      const done = sendStreamChunk(streaming, mark);
      // oxlint-disable-next-line no-await-in-loop -- each live chunk renders before the next is sent
      await expect(terminal).toContainText(done);
      // oxlint-disable-next-line no-await-in-loop -- let each chunk's render pass paint before sending the next
      await nextPaint(page);
    }
    await atRest(page);
  });
});

test("terminal-open", async ({ page }) => {
  await page.goto("/");
  await expect(agentsHeading(page)).toBeVisible({ timeout: 30_000 });
  await atRest(page);
  await measure(page, "terminal-open", async () => {
    await page.getByRole("banner").getByRole("button", { name: "New tab" }).click();
    await expect(shownTerminal(page)).toContainText("$", { timeout: 20_000 });
    await atRest(page);
  });
});

test("jump-open", async ({ page }) => {
  seedPhone();
  await onAgents(page);
  await measure(page, "jump-open", async () => {
    await page.getByRole("button", { name: "Command palette" }).click();
    await expect(page.getByRole("dialog", { name: "Command palette" })).toBeVisible();
    await atRest(page);
  });
});
