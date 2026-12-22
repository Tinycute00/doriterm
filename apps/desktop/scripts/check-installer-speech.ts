#!/usr/bin/env bun
/**
 * Fails a built Windows installer that can't dictate: `bun scripts/check-installer-speech.ts <setup.exe>`.
 * It lists the app archive inside the installer, so a program that was built but left out of the package is caught too
 * (#749). Prints `SPEECH_OK <path>` and exits 0, or one `SPEECH_MISSING ...` line per problem and exits 1. Needs the full
 * 7-Zip, as check-nsis-installer.ts does.
 */
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sevenZip } from "./check-nsis-installer.ts";

/** Where the packaged app loads the SAPI addon and speech-whisper from (src/main), inside the app archive. */
export const SPEECH_FILES = [
  "resources/native/speech.node",
  "resources/native/speech-whisper.exe",
  "resources/native/whisper.dll",
  "resources/native/ggml.dll",
  "resources/native/ggml-base.dll",
  "resources/native/speech-whisper-licenses.txt",
];

/** What one installer's app archives hold: each archive's 7-Zip listing (`7z l -slt`), by its name. */
export type AppListings = Readonly<Record<string, string>>;

/** Whether a listing names `file` as a file with bytes in it. */
const holds = (listing: string, file: string): boolean =>
  listing
    .replaceAll("\r", "")
    .split("\n\n")
    .some((entry) => {
      const path = /^Path = (.*)$/m.exec(entry)?.[1]?.replaceAll("\\", "/");
      return path === file && Number(/^Size = (\d+)$/m.exec(entry)?.[1] ?? 0) > 0;
    });

/** The lines the check prints for one installer; `ok` is whether every app archive in it holds every file. */
export function checkSpeech(apps: AppListings, path: string): { ok: boolean; lines: string[] } {
  const names = Object.keys(apps);
  if (names.length === 0) return { ok: false, lines: [`SPEECH_MISSING ${path}: no app archive in the installer`] };
  const lines = names.flatMap((name) =>
    SPEECH_FILES.filter((file) => !holds(apps[name] ?? "", file)).map(
      (file) => `SPEECH_MISSING ${path}: ${name} has no ${file}`,
    ),
  );
  return lines.length === 0 ? { ok: true, lines: [`SPEECH_OK ${path}`] } : { ok: false, lines };
}

/** Lists the app archives ($PLUGINSDIR/app-64.7z, app-arm64.7z) of the installer at `path`. */
async function readApps(path: string): Promise<AppListings> {
  const dir = await mkdtemp(join(tmpdir(), "speech-check-"));
  try {
    await sevenZip(["e", "-y", `-o${dir}`, path, "$PLUGINSDIR/app-*.7z"]);
    const names = await readdir(dir);
    const listings = await Promise.all(names.map((name) => sevenZip(["l", "-slt", join(dir, name)])));
    return Object.fromEntries(names.map((name, index) => [name, listings[index] ?? ""]));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const paths = process.argv.slice(2);
  if (paths.length === 0) {
    console.error("usage: bun scripts/check-installer-speech.ts <setup.exe>...");
    process.exit(2);
  }
  const results = await Promise.all(paths.map(async (path) => checkSpeech(await readApps(path), path)));
  for (const line of results.flatMap((result) => result.lines)) console.log(line);
  process.exit(results.every((result) => result.ok) ? 0 : 1);
}
