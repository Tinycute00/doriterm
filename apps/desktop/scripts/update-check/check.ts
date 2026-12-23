#!/usr/bin/env bun
/**
 * Updates an installed Doriterm from inside the app, as a person does, then starts the new version `RESTARTS` times.
 * .github/workflows/update-check.yml installs a release first and runs this with:
 *
 *   KIND=nsis|appimage|deb OLD=0.1.135 NEW=0.1.136 bun scripts/update-check/check.ts <installed app>
 *
 * With the new release installed there is nothing to update, and the first start is a new user's. That case needs a clean
 * machine of its own: a "Use this computer" that failed in the old release can leave herdr-core behind, and every later
 * start then passes in a release whose own first start fails (#4744).
 *
 * (an AppImage also needs OLD_SHA256 and NEW_SHA256). Every start of the new version must open this computer's own
 * terminal through "Use this computer" and run a command in it: an app that only starts is not an app that works
 * (#4744). Each start counts by itself, and one failure makes the check red.
 */
import type { Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { attach, PROMPT, WINDOWS } from "../perf/app-session.ts";
import { launchTiming, startApp } from "../perf/launch-timing.ts";
import { installedApp, type Kind } from "./installed-app.ts";

const need = (name: string): string => {
  const value = process.env[name];
  if (value === undefined || value === "") throw new Error(`${name} is not set`);
  return value;
};
const kinds: readonly Kind[] = ["nsis", "appimage", "deb"];
const kind = kinds.find((known) => known === process.env["KIND"]);
if (kind === undefined) throw new Error(`KIND is one of ${kinds.join(", ")}`);
const [old, next] = [need("OLD"), need("NEW")];
const restarts = Number(process.env["RESTARTS"] ?? "5");
const app = installedApp(
  kind,
  process.argv[2] ?? "",
  kind === "appimage"
    ? [
        { version: old, sha256: need("OLD_SHA256") },
        { version: next, sha256: need("NEW_SHA256") },
      ]
    : [],
);
const env = Object.fromEntries(
  Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined),
);
mkdirSync("shots", { recursive: true });

const say = (line: string): void => console.log(`${new Date().toISOString().slice(11, 19)}Z ${line}`);
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const reason = (error: unknown): string => String(error).split("\n")[0] ?? "";

async function until(what: string, ms: number, holds: () => boolean): Promise<void> {
  const deadline = Date.now() + ms;
  while (!holds()) {
    if (Date.now() > deadline) throw new Error(`${what} did not happen in ${ms / 1000} s`);
    // oxlint-disable-next-line no-await-in-loop -- the installer works outside this process; its result is read again
    await sleep(1000);
  }
}

/** Starts the app and attaches once its page has loaded: attached earlier, Playwright waits forever (#13). */
async function open(): Promise<Page> {
  const running = await startApp(app.exe(), WINDOWS ? ["--enable-logging=stderr"] : [], env);
  await launchTiming(running, PROMPT, true);
  const { page } = await attach(running);
  const consent = page.getByRole("alertdialog", { name: "Diagnostics and usage analytics" });
  await page.addLocatorHandler(consent, (choice) => choice.getByRole("button", { name: "Decline all" }).click());
  return page;
}

/** Opens this computer's terminal from whatever the app shows, and runs a command whose answer its echo cannot match. */
async function useThisComputer(page: Page): Promise<void> {
  const pane = page.locator("[data-focused='true'] [data-terminal]").first();
  const use = page.getByRole("button", { name: "Use this computer" });
  const newTerminal = page.getByRole("button", { name: "New terminal" }).first();
  const refused = page.locator("[data-hc-install-error], [data-host-start-code]").first();
  await pane.or(use).or(newTerminal).first().waitFor({ timeout: 90_000 });
  if (await use.isVisible()) {
    await use.click();
    await pane.or(newTerminal).or(refused).first().waitFor({ timeout: 240_000 });
    if (await refused.isVisible()) {
      throw new Error(
        `"Use this computer" failed: ${(await page.getByRole("alert").first().innerText()).replaceAll(/\s+/g, " ")}`,
      );
    }
  }
  if (!(await pane.isVisible())) await newTerminal.click({ timeout: 60_000 });
  const rows = async (): Promise<string> => (await pane.locator(".term-row").allTextContents()).join("\n").trimEnd();
  await pane.getByRole("textbox").focus({ timeout: 60_000 });
  await page.waitForFunction(
    (prompt) =>
      new RegExp(prompt).test(
        Array.from(document.querySelectorAll("[data-focused='true'] .term-row"), (row) => row.textContent ?? "")
          .join("\n")
          .trimEnd(),
      ),
    PROMPT.source,
    { timeout: 60_000, polling: 100 },
  );
  await page.keyboard.type(WINDOWS ? " cls; echo ok-$(40+2)" : " clear; echo ok-$((40+2))");
  await page.keyboard.press("Enter");
  await pane
    .getByText("ok-42")
    .first()
    .waitFor({ timeout: 60_000 })
    .catch(async (error: unknown) => {
      throw new Error(`the command did not run; the terminal shows ${JSON.stringify(await rows())}`, { cause: error });
    });
}

/** From the old release to the new one through the app's own banner. */
async function update(): Promise<void> {
  const first = await open();
  // The old release is history: what it cannot do is said, and the new one is judged below.
  await useThisComputer(first).then(
    () => say(`${old}: this computer's terminal works`),
    (error: unknown) => say(`${old}: no terminal of this computer: ${reason(error)}`),
  );
  const banner = first.locator('[data-slot="update-banner"]');
  await banner.getByText(`Doriterm ${next} is ready`).waitFor({ timeout: 300_000 });
  const before = app.mainPids();
  await banner.getByRole("button", { name: "Restart to update" }).click();
  // The installer takes about 10 minutes on GitHub's Windows on ARM machines.
  await until(
    `the update to ${next}`,
    900_000,
    () => app.mainPids().every((pid) => !before.includes(pid)) && app.version() === next,
  );
  await until("the restart after the update", 120_000, () => app.mainPids().length > 0);
  await sleep(8000);
  if (app.mainPids().length === 0) throw new Error("the updated app did not stay up");
  say(`UPDATE ${old} to ${next} PASS: installed, and the app came back by itself`);
}

const found = app.version();
if (found === old) await update();
else if (found === next) say(`${next} is installed on a clean machine: its first start is a new user's`);
else throw new Error(`expected ${old} or ${next} installed, found ${found}`);

let failed = 0;
for (let start = 1; start <= restarts; start++) {
  for (const pid of app.mainPids()) process.kill(pid);
  // oxlint-disable-next-line no-await-in-loop -- the starts are one after the other: each finds what the last one left
  await until("the end of the app", 30_000, () => app.mainPids().length === 0);
  try {
    // oxlint-disable-next-line no-await-in-loop -- as above
    const page = await open();
    // oxlint-disable-next-line no-await-in-loop -- as above
    await useThisComputer(page).finally(() => page.screenshot({ path: `shots/start-${start}.png` }));
    say(`START ${start}/${restarts} PASS: a command ran in this computer's terminal`);
  } catch (error) {
    failed += 1;
    say(`START ${start}/${restarts} FAIL: ${reason(error)}`);
  }
}
say(`RESULT ${restarts - failed} of ${restarts} starts passed`);
process.exit(failed === 0 ? 0 : 1);
