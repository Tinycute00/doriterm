import type { Page } from "@playwright/test";
import { spawn, execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import { PROMPT } from "../perf/app-session.ts";
import { installedApp } from "./installed-app.ts";
import { openApp, reason, runCommand, say } from "./terminal.ts";
const app = installedApp("nsis", process.argv[2] ?? "", []); const HOST = process.argv[3] ?? "", HC = process.argv[4] ?? ""; mkdirSync("shots", { recursive: true });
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
let page = await openApp(app.exe()); await use(page); const wait = Number(process.env["WAIT"] ?? "0"); await sleep(wait); say("KILL " + wait + " ms after the first command | saved: " + (await saved(page))); await end(); await sleep(3000);
const old = spawn(HOST, ["--listen", "127.0.0.1:0", "--relay", "https://relay-doriface.omo.dev", "--relay-traffic", "test", "--hc", HC], { stdio: ["ignore", "ignore", "pipe"] }); let up = false; old.stderr.on("data", (d) => { if (/relay: connected|reachable through the relay/.test(String(d))) up = true; }); for (let i = 0; i < 60 && !up; i++) await sleep(500); await sleep(2000); say("old host on the relay: " + up);
page = await openApp(app.exe()); await sleep(25_000); await see(page, "start 2 beside the old host"); await end(); old.kill(); await sleep(3000); say("hosts after the old one ended: " + hosts());
page = await openApp(app.exe()); await sleep(45_000); await see(page, "start 3, the old host is gone"); await page.screenshot({ path: "shots/stuck.png" }); const stuck = (await saved(page)).startsWith("mode relay") && hosts() === 0; say("STUCK " + stuck);
await end(); page = await openApp(app.exe()); await sleep(30_000); await see(page, "start 4, a plain restart"); say("PLAIN RESTART HEALS " + (hosts() > 0));
const stillStuck = hosts() === 0; let passed = false;
try {
  if (!stuck || !stillStuck) throw new Error("not stuck, nothing to try");
  const tryNow = page.getByRole("button", { name: "Try now" }); if (await tryNow.isVisible().catch(() => false)) { await tryNow.click(); await sleep(15_000); say("TRY NOW HELPS " + (hosts() > 0)); }
  await page.screenshot({ path: "shots/before.png" }); const began = Date.now(); await page.getByRole("link", { name: "Open settings" }).or(page.getByRole("button", { name: "Open settings" })).first().click({ timeout: 20_000 });
  while (hosts() === 0 && Date.now() - began < 60_000) await sleep(500); say("OPEN SETTINGS: own host runs after " + (Date.now() - began) + " ms: " + (hosts() > 0)); await sleep(12_000); await see(page, "settings, 12 s later");
  await page.keyboard.press("Escape"); await sleep(3000); const pane = page.locator("[data-focused='true'] [data-terminal]").first(); if (!(await pane.isVisible().catch(() => false))) { await page.evaluate(() => history.back()); await sleep(3000); } await see(page, "out of settings");
  await runCommand(page, PROMPT, " cls; echo ok-$(40+2)", "ok-42"); passed = true; say("WAY OUT PASS: Open settings, wait, a command ran in this computer's terminal");
  await sleep(5000); await end(); await sleep(3000); page = await openApp(app.exe()); await sleep(30_000); await see(page, "the next start"); say("NEXT START ALONE " + (hosts() > 0 ? "good" : "stuck again"));
  if (hosts() === 0) { await page.getByRole("link", { name: "Open settings" }).or(page.getByRole("button", { name: "Open settings" })).first().click({ timeout: 20_000 }); await sleep(20_000); say("SECOND TIME HELPS " + (hosts() > 0)); }
} catch (error) { say("WAY OUT " + (passed ? "AFTERWARDS " : "") + "FAIL: " + reason(error)); await see(page, "where it failed"); }
say("RESULT stuck " + stuck + ", way out " + (passed ? "PASS" : "FAIL")); process.exit(stuck && passed ? 0 : 1);
