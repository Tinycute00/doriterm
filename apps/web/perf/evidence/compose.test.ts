import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readCapture, videoRates } from "./compose.ts";

test("a slowed replay is written at its own rate when that is above 30, so no captured frame is dropped", () => {
  expect(videoRates(120, 4)).toEqual({ input: 30, output: 30 });
  expect(videoRates(120, 2)).toEqual({ input: 60, output: 60 });
  expect(videoRates(120, 8)).toEqual({ input: 15, output: 30 });
});

test("a capture can omit a hidden element but cannot measure an incomplete rectangle", () => {
  const dir = mkdtempSync(join(tmpdir(), "motion-"));
  const file = join(dir, "trace.json");
  try {
    writeFileSync(file, JSON.stringify({ frames: [{ t: 0, drawn: null }] }));
    expect(readCapture(dir, ".").motion.steps).toEqual([0]);
    writeFileSync(file, JSON.stringify({ frames: [{ t: 0, drawn: { x: 0, y: 0, height: 12, opacity: 1 } }] }));
    expect(() => readCapture(dir, ".")).toThrow("width");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
