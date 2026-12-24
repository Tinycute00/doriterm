import type { Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { PROMPT } from "../perf/app-session.ts";
import { installedApp } from "./installed-app.ts";
import { openApp, reason, runCommand, say } from "./terminal.ts";
const app0 = installedApp("nsis", process.argv[2] ?? "", []); const app = app0, SETUP = process.argv[3] ?? ""; mkdirSync("shots", { recursive: true });
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const clean = (s: string): string => s.replace(/[A-Za-z0-9_+=-]{24,}/g, "<long>").replace(/\s+/g, " ");
const end = async (): Promise<void> => { for (const pid of app.mainPids()) process.kill(pid); for (let i = 0; i < 60 && app.mainPids().length > 0; i++) await sleep(500); };
const hosts = (): number => execFileSync("tasklist", ["/FI", "IMAGENAME eq doriface-host.exe"], { encoding: "utf8" }).split("doriface-host.exe").length - 1;
const saved = (page: Page): Promise<string> => page.evaluate(() => { const s = JSON.parse(localStorage.getItem("doriface.connection") ?? "{}"); return "mode " + s.mode + ", host " + (s.hostId ? "named" : "none"); });
const see = async (page: Page, what: string): Promise<void> => { say("SEE " + what + " | saved: " + (await saved(page).catch(() => "?")) + " | hosts running " + hosts() + " | " + clean(await page.locator("body").innerText().catch(() => "")).slice(0, 1500)); };
async function use(page: Page): Promise<void> {
  const pane = page.locator("[data-focused='true'] [data-terminal]").first(), button = page.getByRole("button", { name: "Use this computer" }), more = page.getByRole("button", { name: "New terminal" }).first();
  await pane.or(button).or(more).first().waitFor({ timeout: 60_000 });
  if (await button.isVisible()) { await button.click(); await pane.or(more).first().waitFor({ timeout: 200_000 }); }
  if (!(await pane.isVisible())) await more.click({ timeout: 60_000 });
  await runCommand(page, PROMPT, " cls; echo ok-$(40+2)", "ok-42");
}


const LOG = process.env["APPLOG"] ?? "app.log"; writeFileSync(LOG, ""); const delay = Number(process.env["KILL_DELAY"] ?? "0");
let page = await openApp(app.exe()); const button = page.getByRole("button", { name: "Use this computer" }); await button.waitFor({ timeout: 60_000 }); await button.click(); const t0 = Date.now(); let at = -1;
while (Date.now() - t0 < 200_000) { if (existsSync(LOG) && /mesh: admitted/.test(readFileSync(LOG, "utf8"))) { at = Date.now() - t0; break; } await sleep(20); }
if (at < 0) { say("NO JOIN"); process.exit(3); } await sleep(delay); const was = await saved(page).catch(() => "?"); for (const pid of app.mainPids()) process.kill(pid); say("KILLED " + delay + " ms after the join, " + (at + delay) + " ms after the click, saved in the page: " + was);
for (let i = 0; i < 40 && app.mainPids().length > 0; i++) await sleep(250); await sleep(3000); page = await openApp(app.exe()); await sleep(9000); const now = await saved(page), stuck = hosts() === 0 && !(await page.getByRole("button", { name: "Use this computer" }).isVisible().catch(() => false)); say("NATURAL " + (stuck ? "STUCK" : "fine") + " | on disk: " + now + " | hosts " + hosts() + " | " + clean(await page.locator("body").innerText()).slice(0, 130)); await end(); process.exit(stuck ? 1 : 0);
