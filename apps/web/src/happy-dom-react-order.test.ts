import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// A test file that registers happy-dom must have React DOM loaded before it registers. React DOM keeps the
// queueMicrotask and setTimeout it finds as it loads; happy-dom's stop running once the file unregisters it, so a React
// DOM loaded under happy-dom never flushes a render again, and every React test that runs after that file in the same
// `bun test` process fails with nothing rendered (#4043). A static import is loaded before any code of the file runs.

const SRC = import.meta.dir;
const LATE_REACT = /await import\(\s*["']react(?:-dom(?:\/client)?)?["']\s*\)/;

test("no test file loads React after registering happy-dom", () => {
  const offenders: string[] = [];
  for (const entry of new Bun.Glob("**/*.test.{ts,tsx}").scanSync({ cwd: SRC })) {
    const text = readFileSync(join(SRC, entry), "utf8");
    if (!text.includes("GlobalRegistrator.register(")) continue;
    if (LATE_REACT.test(text)) offenders.push(entry.replaceAll("\\", "/"));
  }
  expect(offenders).toEqual([]);
});
