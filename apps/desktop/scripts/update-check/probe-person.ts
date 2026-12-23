#!/usr/bin/env bun
import { PROMPT, WINDOWS } from "../perf/app-session.ts";
import { openApp, reason, runCommand } from "./terminal.ts";

const [mode, exe] = process.argv.slice(2);
if ((mode !== "prepare" && mode !== "check") || exe === undefined)
  throw new Error("probe-person.ts prepare|check <app>");
const SETTING = "probe-setting";
const SESSION = "person-42";

const page = await openApp(exe);
async function prepare(): Promise<string> {
  await page.evaluate((name) => localStorage.setItem(name, "kept"), SETTING);
  const pane = page.locator("[data-focused='true'] [data-terminal]").first();
  const newTerminal = page.getByRole("button", { name: "New terminal" }).first();
  await page.getByRole("button", { name: "Use this computer" }).click({ timeout: 90_000 });
  await pane.or(newTerminal).first().waitFor({ timeout: 240_000 });
  if (!(await pane.isVisible())) await newTerminal.click({ timeout: 60_000 });
  await runCommand(page, PROMPT, WINDOWS ? " cls; echo person-$(40+2)" : " clear; echo person-$((40+2))", SESSION);
  return "a setting is stored and a terminal shows its command's answer";
}
async function check(): Promise<string> {
  const setting = await page.evaluate((name) => localStorage.getItem(name), SETTING);
  const session = await page
    .locator("[data-terminal] .term-row")
    .getByText(SESSION)
    .first()
    .waitFor({ timeout: 60_000 })
    .then(
      () => "the terminal is still there with its text",
      (error: unknown) => `the terminal is NOT there: ${reason(error)}`,
    );
  return `${setting === "kept" ? "the setting is there" : "the setting is GONE"}; ${session}`;
}
const answer = await (mode === "prepare" ? prepare() : check()).catch((error: unknown) => `FAILED: ${reason(error)}`);
await page.screenshot({ path: `${process.env["PROBE_SHOT"] ?? mode}.png` }).catch(() => undefined);
console.log(`PERSON ${mode}: ${answer}`);
const session = await page.context().browser()?.newBrowserCDPSession();
await session?.send("Browser.close").catch(() => undefined);
process.exit(answer.startsWith("FAILED") ? 1 : 0);
