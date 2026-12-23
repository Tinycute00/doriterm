import { expect, test } from "bun:test";
import { clampOffset, NO_OFFSET } from "./pad-position.ts";

const box = { left: 100, top: 60, width: 166, height: 217 };
const viewport = { width: 390, height: 320 };

test("a saved portrait position fits the new screen without changing the stored coordinates", () => {
  const saved = { x: -70, y: -230 };
  const short = clampOffset(box, NO_OFFSET, saved, viewport);
  expect(short).toEqual({ x: -70, y: -60 });
  const taller = { ...box, left: box.left + short.x, top: 300 + short.y };
  expect(clampOffset(taller, short, saved, { width: 390, height: 844 })).toEqual({ x: -70, y: -230 });
});

test("a panned viewport limits a drag on all four sides, rounding inward", () => {
  const panned = { ...viewport, offsetLeft: 15.5, offsetTop: 83.25 };
  expect(clampOffset(box, NO_OFFSET, { x: -1000, y: -1000 }, panned)).toEqual({ x: -84, y: 24 });
  expect(clampOffset(box, NO_OFFSET, { x: 1000, y: 1000 }, panned)).toEqual({ x: 139, y: 126 });
});

test("if the pad cannot fit, the top right corner containing the lock stays inside", () => {
  const tiny = { width: 120, height: 80 };
  const at = clampOffset(box, NO_OFFSET, NO_OFFSET, tiny);
  expect(box.left + at.x + box.width).toBe(tiny.width);
  expect(box.top + at.y).toBe(0);
});
