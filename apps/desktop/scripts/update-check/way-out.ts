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
const old = spawn(HOST, ["--listen", "127.0.0.1:0", "--hc", HC], { stdio: ["ignore", "ignore", "pipe"] }); let up = false; old.stderr.on("data", (d) => { if (/listening on/.test(String(d))) up = true; }); for (let i = 0; i < 60 && !up; i++) await sleep(500); say("old host up: " + up);
page = await openApp(app.exe()); await sleep(25_000); await see(page, "start 2 beside the old host"); await end(); old.kill(); await sleep(3000); say("hosts after the old one ended: " + hosts());
page = await openApp(app.exe()); await sleep(45_000); await see(page, "start 3, the old host is gone"); await page.screenshot({ path: "shots/stuck.png" }); const stuck = (await saved(page)).startsWith("mode relay") && hosts() === 0; say("STUCK " + stuck);
await end(); page = await openApp(app.exe()); await sleep(30_000); await see(page, "start 4, a plain restart"); say("PLAIN RESTART HEALS " + (hosts() > 0));
try {
  await page.getByRole("link", { name: /Open settings|^Settings$/ }).or(page.getByRole("button", { name: /Open settings|^Settings$/ })).first().click({ timeout: 20_000 }); await sleep(3000); await see(page, "settings");
  say("LINKS " + clean((await page.getByRole("link").allInnerTexts()).join(" ; ")) + " || BUTTONS " + clean((await page.getByRole("button").allInnerTexts()).join(" ; ")));
  const leave = page.getByRole("button", { name: "Leave this mesh" }); if (!(await leave.first().isVisible().catch(() => false))) for (const name of ["This device", "Device", "Machines", "Host"]) { const nav = page.getByRole("link", { name }).or(page.getByRole("tab", { name })).or(page.getByRole("button", { name })).first(); if (await nav.isVisible().catch(() => false)) { await nav.click(); await sleep(2000); if (await leave.first().isVisible().catch(() => false)) { say("FOUND under " + name); break; } } }
  await see(page, "where the way out should be"); await leave.first().click({ timeout: 15_000 }); await sleep(1500); await see(page, "after the first press"); if (await leave.last().isVisible().catch(() => false)) await leave.last().click(); await sleep(6000); await see(page, "after leaving");
  if (!(await page.getByRole("button", { name: "Use this computer" }).isVisible().catch(() => false))) { const back = page.getByRole("button", { name: /Back|Close|Done/ }).or(page.getByRole("link", { name: /Back|Close|Workspace/ })).first(); await back.click({ timeout: 10_000 }).catch(() => undefined); await sleep(3000); await see(page, "back from settings"); }
  await use(page); say("WAY OUT PASS: this computer's terminal answers again"); await see(page, "after the way out"); await sleep(12_000);
  for (const n of [1, 2]) { await end(); await sleep(3000); page = await openApp(app.exe()); await use(page); say("START AFTERWARDS " + n + " PASS"); await sleep(5000); }
  say("RESULT stuck " + stuck + ", way out PASS, 2 of 2 starts afterwards");
} catch (error) { say("WAY OUT FAIL: " + reason(error)); await see(page, "where it failed"); await page.screenshot({ path: "shots/failed.png" });
  if (stuck) { await end(); await sleep(3000); for (const root of [process.env["APPDATA"] ?? "", process.env["LOCALAPPDATA"] ?? ""]) for (const name of readdirSync(root).filter((n) => /dori/i.test(n))) { say("FOLDER " + join(root, name).replace(/.*AppData/, "AppData")); if (root === process.env["APPDATA"]) renameSync(join(root, name), join(root, name + "-old")); } page = await openApp(app.exe()); await use(page); say("FOLDER WAY PASS: this computer's terminal answers again"); await see(page, "after the folder way"); await sleep(12_000); for (const n of [1, 2]) { await end(); await sleep(3000); page = await openApp(app.exe()); await use(page); say("FOLDER WAY START AFTERWARDS " + n + " PASS"); await sleep(5000); } }
  process.exit(1); }
process.exit(stuck ? 0 : 2);
