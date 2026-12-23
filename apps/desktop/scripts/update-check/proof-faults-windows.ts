/** The ways Windows can refuse to open the downloaded installer in the proof of #5093, and who judges that it does. */
import { execFileSync, spawn } from "node:child_process";
import { closeSync, existsSync, openSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { sleep } from "./proof-kit.ts";

const HERE = import.meta.dir;

/** Makes the file impossible to open; what comes back undoes that, and may be called again. */
export type Fault = (file: string) => Promise<() => Promise<void>>;

const undoOnce = (undo: () => Promise<void>): (() => Promise<void>) => {
  let done: Promise<void> | undefined;
  return () => (done ??= undo());
};

const locked: Fault = async (file) => {
  const holder = spawn(
    "powershell.exe",
    [
      "-NoProfile",
      "-Command",
      `$ErrorActionPreference = 'Stop'; try { $f = [IO.File]::Open('${file}', 'Open', 'Read', 'None') } catch { "NOT HELD: $_"; exit 1 }; 'held'; [void][Console]::In.ReadLine(); $f.Close()`,
    ],
    { stdio: ["pipe", "pipe", "inherit"] },
  );
  const ended = new Promise<void>((resolve) => holder.once("exit", () => resolve()));
  const answer = await new Promise<string>((resolve) => {
    holder.stdout.once("data", (data: Buffer) => resolve(data.toString().trim()));
    void ended.then(() => resolve("NOT HELD: PowerShell ended without a word"));
  });
  if (answer !== "held") {
    await ended;
    throw new Error(`MISSED: ${answer}; ${holders(file)}`);
  }
  return undoOnce(async () => {
    holder.stdin.end("\n");
    await ended;
  });
};
const EVERYONE = "*S-1-1-0";
const denied: Fault = async (file) => {
  execFileSync("icacls", [file, "/deny", `${EVERYONE}:(RX)`], { stdio: "ignore" });
  return undoOnce(async () => void execFileSync("icacls", [file, "/remove:d", EVERYONE], { stdio: "ignore" }));
};
const gone: Fault = async (file) => {
  const aside = join(process.env["LOCALAPPDATA"] ?? "", "proof-setup-aside.exe");
  renameSync(file, aside);
  return undoOnce(async () => renameSync(aside, file));
};
export const FAULTS: readonly (readonly [string, Fault])[] = [
  ["locked", locked],
  ["not readable", denied],
  ["gone", gone],
];

/**
 * What the app's own check says about the file, or null when it opens. It runs in Node, as in the app: Bun opens files
 * in its own way, and what Bun says proves nothing about Electron.
 */
export function refusal(file: string): string | null {
  const script = `import("./src/main/installer-file.ts").then(({ openInstaller }) => { try { openInstaller(process.argv[1]); console.log("null"); } catch (error) { console.log(JSON.stringify(error.message)); } })`;
  const answer = execFileSync("node", ["-e", script, file], { encoding: "utf8", cwd: join(HERE, "..", "..") });
  return JSON.parse(answer) as string | null;
}
export function bunOpens(file: string): string {
  try {
    closeSync(openSync(file, "r"));
    return "opens it";
  } catch (error) {
    return String(error);
  }
}

/** Who holds the file, or any file in the folder, by name. */
export function holders(path: string): string {
  if (!existsSync(path)) return "it is not there";
  try {
    const found = execFileSync(
      "powershell.exe",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(HERE, "proof-holders.ps1"), "-Path", path],
      { encoding: "utf8" },
    );
    return found.trim().split(/\r?\n/).filter(Boolean).join(", ") || "nobody holds it";
  } catch (error) {
    return `its holders are unknown: ${String(error).split("\n")[0] ?? ""}`;
  }
}
/** Removes the folder; a process that has just ended may keep a file for a moment, and one that stays is named. */
export async function removeFolder(folder: string, ms = 15_000): Promise<void> {
  const deadline = Date.now() + ms;
  for (;;) {
    try {
      rmSync(folder, { recursive: true, force: true });
      return;
    } catch (error) {
      if (Date.now() > deadline) throw new Error(`MISSED: ${String(error)}; ${holders(folder)}`, { cause: error });
      // oxlint-disable-next-line no-await-in-loop -- another process has to let go first
      await sleep(500);
    }
  }
}
