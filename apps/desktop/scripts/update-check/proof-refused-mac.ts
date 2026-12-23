#!/usr/bin/env bun
/**
 * What a person sees when Squirrel.Mac cannot take an update (#5093): proof-refused-mac.ts <old app> <new zip>. Both are
 * signed with one certificate made on this computer; Squirrel takes only an update signed like the app that runs.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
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
  record,
  shoot,
  SHOTS,
  sleep,
  told,
  within,
} from "./proof-kit.ts";
import { say } from "./terminal.ts";

const [oldApp, zip] = process.argv.slice(2);
if (oldApp === undefined || zip === undefined) throw new Error("proof-refused-mac.ts <old app> <new zip>");
const SHIPIT = join(homedir(), "Library", "Caches", "dev.omo.doriface.ShipIt");
const cacheName =
  /updaterCacheDirName: ['"]?([^'"\s]+)/.exec(
    readFileSync(join(oldApp, "Contents", "Resources", "app-update.yml"), "utf8"),
  )?.[1] ?? "";
if (cacheName === "") throw new Error("app-update.yml names no cache folder");
const ROOT = join(process.env["RUNNER_TEMP"] ?? "/tmp", "proof");
const READ_ONLY = "/Volumes/ProofReadOnly";
const TAKEN = /nativeUpdater\.update-downloaded/;
const FAILED = /update stage: /;

const text = (command: string, ...args: string[]): string =>
  (spawnSync(command, args, { encoding: "utf8" }).stdout ?? "").trim();
const pids = (pattern: string): number[] => text("pgrep", "-f", pattern).split("\n").filter(Boolean).map(Number);
const versionOf = (app: string): string =>
  existsSync(join(app, "Contents", "Info.plist"))
    ? text("defaults", "read", join(app, "Contents", "Info"), "CFBundleShortVersionString")
    : "GONE";
const exe = (app: string): string => join(app, "Contents", "MacOS", "Doriterm");
const mainPids = (app: string): number[] => pids(`^${exe(app)}( |$)`);
const screen = (name: string): void => void spawnSync("screencapture", ["-x", join(SHOTS, `${name}.png`)]);
function end(app: string): void {
  for (const pid of [...pids(`${app}/Contents/`), ...pids("ShipIt")]) spawnSync("kill", ["-9", String(pid)]);
}

const breakSquirrel = (): void => {
  rmSync(SHIPIT, { recursive: true, force: true });
  mkdirSync(SHIPIT, { mode: 0o500 });
};
const repairSquirrel = (): void => {
  if (existsSync(SHIPIT)) chmodSync(SHIPIT, 0o700);
};

/** A fresh old version in a folder of its own. */
function fresh(name: string): string {
  const folder = join(ROOT, name);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  const app = join(folder, "Doriterm.app");
  execFileSync("ditto", [oldApp ?? "", app]);
  repairSquirrel();
  rmSync(SHIPIT, { recursive: true, force: true });
  rmSync(join(homedir(), "Library", "Caches", cacheName), { recursive: true, force: true });
  return app;
}
const cameBack = async (app: string, before: readonly number[]): Promise<{ updated: boolean; back: boolean }> => {
  const updated = await within(120_000, () => versionOf(app) === NEXT);
  const back = await within(60_000, () => mainPids(app).some((pid) => !before.includes(pid)));
  return { updated, back };
};

const feed = await feedFor(zip);
async function scenario(
  name: string,
  app: () => string,
  run: (app: string) => Promise<{ seen: string; wrong: readonly (string | false)[] }>,
): Promise<void> {
  const used = app();
  await proofCase(name, () => run(used));
  screen(`${name.replaceAll(/[^a-z]+/gi, "-")}-end`);
  end(used);
  await within(15_000, () => mainPids(used).length === 0);
}

await scenario(
  "the first fetch fails, then Restart to update installs",
  () => fresh("first-fetch"),
  async (app) => {
    breakSquirrel();
    const { page, printed, lines } = await openOffering(exe(app), feed);
    await need("Squirrel's failed fetch", 60_000, () => printed(FAILED));
    repairSquirrel();
    const before = mainPids(app);
    await press(page);
    const { updated, back } = await cameBack(app, before);
    return {
      seen: `${lines(FAILED).at(-1)} | after the press: ${versionOf(app)}, the app ${back ? "is back" : "is not back"}`,
      wrong: [!updated && "not installed", !back && "the app did not come back"],
    };
  },
);

await scenario(
  "pressed while the fetch still fails, then again",
  () => fresh("still-failing"),
  async (app) => {
    breakSquirrel();
    const { page, printed } = await openOffering(exe(app), feed);
    await need("Squirrel's failed fetch", 60_000, () => printed(FAILED));
    const before = mainPids(app);
    await press(page);
    const said = await told(page);
    await shoot(page, "still-failing");
    const runs = mainPids(app).join() === before.join();
    repairSquirrel();
    if (said === null || !runs)
      return { seen: `said: ${said ?? "nothing"}`, wrong: [said === null && "nothing was said", !runs && "it closed"] };
    await pressInSettings(page);
    const { updated, back } = await cameBack(app, before);
    return {
      seen: `said: ${said} | second press: ${versionOf(app)}, the app ${back ? "is back" : "is not back"}`,
      wrong: [!updated && "the second press did not install", !back && "the app did not come back"],
    };
  },
);

/** Quits as a person does and answers the version that is there when Squirrel had time to work. */
async function quitAndSee(app: string, quit: () => Promise<void>, wanted: string): Promise<string> {
  await quit();
  await need("the end of the app", 30_000, () => mainPids(app).length === 0);
  if (wanted === OLD) await sleep(15_000);
  else await within(90_000, () => versionOf(app) === wanted);
  return versionOf(app);
}

await scenario(
  "an update left alone installs on quit",
  () => fresh("on-quit"),
  async (app) => {
    const { printed, quit } = await openOffering(exe(app), feed);
    await need("Squirrel's fetch", 60_000, () => printed(TAKEN));
    const version = await quitAndSee(app, quit, NEXT);
    await sleep(5000);
    const closed = mainPids(app).length === 0;
    return {
      seen: `after the quit: ${version}, the app ${closed ? "stays closed" : "came back"}`,
      wrong: [version !== NEXT && "not installed", !closed && "it came back by itself"],
    };
  },
);

await scenario(
  "the first fetch fails, quit, and the next start updates on quit",
  () => fresh("next-start"),
  async (app) => {
    breakSquirrel();
    const first = await openOffering(exe(app), feed);
    await need("Squirrel's failed fetch", 60_000, () => first.printed(FAILED));
    repairSquirrel();
    const kept = await quitAndSee(app, first.quit, OLD);
    if (kept !== OLD) return { seen: `after the first quit: ${kept}`, wrong: ["the old version is not there"] };
    const second = await openOffering(exe(app), feed);
    await need("Squirrel's fetch", 60_000, () => second.printed(TAKEN));
    const version = await quitAndSee(app, second.quit, NEXT);
    return {
      seen: `after the first quit: ${kept}; after the second: ${version}`,
      wrong: [version !== NEXT && "not installed"],
    };
  },
);

await scenario(
  "an app on a read-only volume says why",
  () => {
    const app = fresh("read-only");
    const image = join(ROOT, "read-only.dmg");
    rmSync(image, { force: true });
    execFileSync("hdiutil", [
      "create",
      "-quiet",
      "-srcfolder",
      join(app, ".."),
      "-volname",
      "ProofReadOnly",
      "-format",
      "UDRO",
      image,
    ]);
    execFileSync("hdiutil", ["attach", "-quiet", "-nobrowse", image]);
    return join(READ_ONLY, "Doriterm.app");
  },
  async (app) => {
    const { page } = await openOffering(exe(app), feed);
    const before = mainPids(app);
    await press(page);
    const said = await told(page);
    await shoot(page, "read-only");
    const runs = mainPids(app).join() === before.join();
    return {
      seen: `said: ${said ?? "nothing"} | the app ${runs ? "keeps running" : "has closed"}`,
      wrong: [
        said === null && "nothing was said",
        said !== null && !/read-only/i.test(said) && "not the reason",
        !runs && "it closed",
      ],
    };
  },
);
spawnSync("hdiutil", ["detach", "-force", READ_ONLY]);

await scenario(
  "an app signed by nobody is refused with the reason",
  () => {
    const app = fresh("unsigned");
    execFileSync("codesign", ["--force", "--deep", "--sign", "-", app], { stdio: "inherit" });
    return app;
  },
  async (app) => {
    const { page } = await openOffering(exe(app), feed);
    const before = mainPids(app);
    await press(page);
    const said = await told(page, 60_000);
    await shoot(page, "unsigned");
    const runs = mainPids(app).join() === before.join();
    return {
      seen: `said: ${said ?? "nothing"} | the app ${runs ? "keeps running" : "has closed"} | ${versionOf(app)}`,
      wrong: [
        said === null && "nothing was said",
        !runs && "it closed",
        versionOf(app) !== OLD && "the version changed",
      ],
    };
  },
);

// macOS asks for an administrator's password here, in a window no script may press.
const shut = fresh("not-writable");
chmodSync(join(shut, ".."), 0o555);
try {
  const { page, lines } = await openOffering(exe(shut), feed);
  await press(page);
  const said = await told(page);
  await shoot(page, "not-writable");
  screen("not-writable-desktop");
  record(
    "an app in a folder it may not write to, nobody answers the password window",
    `said: ${said ?? "nothing"} | the app ${mainPids(shut).length > 0 ? "runs" : "has closed"} | ${versionOf(shut)} | password window: ${pids("SecurityAgent").length > 0 ? "SecurityAgent runs" : "not seen"} | ${lines(FAILED).at(-1) ?? "no error printed"}`,
  );
} catch (error) {
  record("an app in a folder it may not write to", `nothing learned: ${String(error).slice(0, 400)}`);
}
end(shut);
chmodSync(join(shut, ".."), 0o755);
spawnSync("tail", ["-40", join(SHIPIT, "ShipIt_stderr.log")], { stdio: "inherit" });
say("done");
feed.close();
finish();
