#!/usr/bin/env bun
/**
 * What a person sees when Windows cannot start the downloaded installer (#5093), without and with the check before it:
 * proof-refused-windows.ts <old setup without the check> <old setup with it> <new setup>.
 */
import { execFileSync, spawn } from "node:child_process";
import { closeSync, existsSync, openSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { installedApp } from "./installed-app.ts";
import {
  feedFor,
  finish,
  need,
  NEXT,
  OLD,
  openOffering,
  press,
  pressInSettings,
  proofCase,
  shoot,
  SHOTS,
  told,
  within,
} from "./proof-kit.ts";
import { say } from "./terminal.ts";

const [without, withCheck, next] = process.argv.slice(2);
if (without === undefined || withCheck === undefined || next === undefined) throw new Error("three setups are needed");
const local = process.env["LOCALAPPDATA"] ?? "";
const powershell = (command: string): string =>
  execFileSync("powershell.exe", ["-NoProfile", "-Command", command], { encoding: "utf8" }).trim();

const install = (setup: string): void => void execFileSync(setup, ["/S"], { stdio: "ignore", timeout: 300_000 });
install(without);
const programs = join(local, "Programs");
const folder = readdirSync(programs).find((name) => existsSync(join(programs, name, "Doriterm.exe")));
if (folder === undefined) throw new Error(`no Doriterm.exe under ${programs}`);
const app = installedApp("nsis", join(programs, folder, "Doriterm.exe"), []);
const cacheName = /updaterCacheDirName: ['"]?([^'"\s]+)/.exec(
  readFileSync(join(programs, folder, "resources", "app-update.yml"), "utf8"),
)?.[1];
if (cacheName === undefined) throw new Error("app-update.yml names no cache folder");
const cache = join(local, cacheName);

function end(): void {
  for (const pid of app.mainPids()) {
    try {
      execFileSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
    } catch {
      say(`${pid} had ended already`);
    }
  }
}
function desktop(name: string): void {
  const file = join(process.cwd(), SHOTS, `${name}.png`);
  powershell(
    `Add-Type -AssemblyName System.Windows.Forms, System.Drawing; $b = [Windows.Forms.Screen]::PrimaryScreen.Bounds; $i = [Drawing.Bitmap]::new($b.Width, $b.Height); $g = [Drawing.Graphics]::FromImage($i); $g.CopyFromScreen($b.Location, [Drawing.Point]::Empty, $b.Size); $i.Save('${file}')`,
  );
}

/** Makes the installer impossible to open, and answers how to undo that. */
type Fault = (file: string) => Promise<() => Promise<void>>;
const locked: Fault = async (file) => {
  const holder = spawn(
    "powershell.exe",
    [
      "-NoProfile",
      "-Command",
      `$f = [IO.File]::Open('${file}', 'Open', 'Read', 'None'); 'held'; [void][Console]::In.ReadLine(); $f.Close()`,
    ],
    { stdio: ["pipe", "pipe", "inherit"] },
  );
  await new Promise<void>((resolve) => holder.stdout.once("data", () => resolve()));
  const ended = new Promise<void>((resolve) => holder.once("exit", () => resolve()));
  return async () => {
    holder.stdin.end("\n");
    await ended;
  };
};
const EVERYONE = "*S-1-1-0";
const denied: Fault = async (file) => {
  execFileSync("icacls", [file, "/deny", `${EVERYONE}:(RX)`], { stdio: "ignore" });
  return async () => void execFileSync("icacls", [file, "/remove:d", EVERYONE], { stdio: "ignore" });
};
const gone: Fault = async (file) => {
  const aside = join(local, "proof-setup-aside.exe");
  renameSync(file, aside);
  return async () => renameSync(aside, file);
};
const opens = (file: string): boolean => {
  try {
    closeSync(openSync(file, "r"));
    return true;
  } catch {
    return false;
  }
};

const feed = await feedFor(next);
for (const [kind, setup, checked] of [
  ["without the check", without, false],
  ["with the check", withCheck, true],
] as const) {
  for (const [what, fault] of [
    ["locked", locked],
    ["not readable", denied],
    ["gone", gone],
  ] as const) {
    const shot = `${checked ? "with" : "without"}-${what.replaceAll(" ", "-")}`;
    // oxlint-disable-next-line no-await-in-loop -- one installed app, one case after the other
    await proofCase(`installer ${what}, ${kind}`, async () => {
      end();
      rmSync(cache, { recursive: true, force: true });
      install(setup);
      if (app.version() !== OLD) throw new Error(`MISSED: ${app.version()} is installed`);
      const { page } = await openOffering(app.exe(), feed);
      const pending = join(cache, "pending");
      const file = readdirSync(pending).find((name) => name.endsWith(".exe"));
      if (file === undefined) throw new Error("MISSED: no downloaded installer");
      const repair = await fault(join(pending, file));
      try {
        if (opens(join(pending, file))) throw new Error("MISSED: the installer still opens");
        const before = app.mainPids();
        await press(page);
        const said = await told(page);
        await shoot(page, shot);
        desktop(`${shot}-desktop`);
        const runs = app.mainPids().join() === before.join();
        const seen = `said: ${said ?? "nothing"} | the app ${runs ? "keeps running" : "has closed"} | ${app.version()} is installed`;
        if (!checked)
          return {
            seen,
            wrong: [
              said !== null && "it said something",
              runs && "it kept running",
              app.version() !== OLD && "the version changed",
            ],
          };
        const wrong = [
          said === null && "nothing was said",
          !runs && "it closed",
          app.version() !== OLD && "the version changed",
        ];
        if (wrong.some((problem) => problem !== false)) return { seen, wrong };
        await repair();
        await pressInSettings(page);
        const updated = await within(180_000, () => app.version() === NEXT);
        await within(60_000, () => app.mainPids().some((pid) => !before.includes(pid)));
        const back = app.mainPids().some((pid) => !before.includes(pid));
        desktop(`${shot}-second-press`);
        return {
          seen: `${seen} | second press: ${app.version()}, the app ${back ? "is back" : "is not back"}`,
          wrong: [!updated && "the second press did not install", !back && "the app did not come back"],
        };
      } finally {
        if (!opens(join(pending, file)) && existsSync(cache))
          await repair().catch((error: unknown) => say(`repair: ${String(error)}`));
      }
    });
  }
}
end();
feed.close();
await need("the end of the app", 30_000, () => app.mainPids().length === 0);
finish();
