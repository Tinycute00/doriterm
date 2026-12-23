import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bundleOptions, MAIN_BUNDLE } from "../scripts/build.ts";

// Electron runs the main process on Node, where `Bun` does not exist: one module in the bundle that uses it ends the app
// at launch with "Bun is not defined", before any window (#4075 imported the host package's root, which serves with
// Bun). The whole bundle is checked, every module the main process reaches included, so no import path can bring it back.
test("the desktop main-process bundle uses no Bun API and imports nothing from bun", async () => {
  const into = mkdtempSync(join(tmpdir(), "main-bundle-"));
  try {
    const result = await Bun.build(bundleOptions(MAIN_BUNDLE, {}, into));
    expect(result.logs.filter((log) => log.level === "error")).toEqual([]);
    const code = readFileSync(join(into, MAIN_BUNDLE.naming), "utf8");
    const lines = code.split("\n");
    const offending = lines
      .map((line, index) => ({ line: index + 1, text: line.trim().slice(0, 160) }))
      .filter(
        ({ text }) =>
          /\bBun\.[A-Za-z]/.test(text) || /from ["']bun(:[a-z]+)?["']|require\(["']bun(:[a-z]+)?["']\)/.test(text),
      );
    expect(offending).toEqual([]);
  } finally {
    rmSync(into, { recursive: true, force: true });
  }
});
