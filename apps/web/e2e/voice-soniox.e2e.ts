// A Soniox take in a terminal goes on until the person ends it (#5291). When something else ends it, the words heard
// until then wait in the strip and nothing reaches the terminal.
import type { Page } from "@playwright/test";
import { agentRow, endAgent, startIdleShell } from "./agents.ts";
import { expect, test } from "./fixtures.ts";
import { hcOn } from "./machine-switch.ts";
import { openSettingsSection } from "./settings-sections.ts";
import { saveSonioxKey, type SonioxStub, stubSoniox } from "./soniox-stub.ts";

test.use({ serviceWorkers: "block", viewport: { width: 1440, height: 900 } });

const NAME = "soniox-take";
const WORDS = "echo kept-$((6*7)) 안녕하세요";
const strip = (page: Page) => page.locator("[data-voice-strip]");
const transcript = (page: Page) => page.getByRole("textbox", { name: `Transcript for ${NAME}` });

let address = "";
test.beforeEach(() => {
  address = startIdleShell("host", NAME);
});
test.afterEach(() => {
  endAgent("host", address);
});

/** Soniox chosen in Settings, then a take into the shell with its words on the strip. */
async function take(page: Page): Promise<SonioxStub> {
  const soniox = await stubSoniox(page, WORDS);
  await page.goto("/settings");
  await openSettingsSection(page, "Voice input");
  await saveSonioxKey(page, "sk-e2e-not-a-real-soniox-key");
  await page.goto("/");
  await agentRow(page, NAME, false).click();
  await expect(page.locator(`[data-focused="true"] [data-terminal="${address}"]`)).toContainText("$", {
    timeout: 15_000,
  });
  await page.getByRole("button", { name: `Dictate into ${NAME}` }).click();
  await expect(strip(page)).toContainText(WORDS);
  await expect(strip(page)).toHaveAttribute("data-voice-strip", "listening");
  return soniox;
}

async function expectWaiting(page: Page, why: string): Promise<void> {
  await expect(transcript(page)).toHaveValue(WORDS);
  await expect(strip(page).getByRole("alert")).toContainText(why);
  expect(hcOn("host", ["read", address])).not.toContain("echo kept");
}

test("a line that drops during a take leaves the words in the strip with the reason, and types nothing", async ({
  page,
}) => {
  const soniox = await take(page);
  await soniox.drop();
  await expectWaiting(page, "The speech service didn't answer");

  // The words are the person's again: typed at the cursor, unsent, once they say so.
  await page.getByRole("button", { name: `Type into ${NAME}` }).click();
  await expect.poll(() => hcOn("host", ["read", address])).toContain("$ echo kept-$((6*7))");
  expect(hcOn("host", ["read", address])).not.toContain("kept-42");
});

test("a page that goes out of view ends the take: the words wait in the strip, and nothing is typed", async ({
  page,
}) => {
  await take(page);
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expectWaiting(page, "Dictation stopped when Doriterm went out of view");
});
