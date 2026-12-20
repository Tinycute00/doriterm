// One page, atomic JS callbacks. render-in-app.ts owns the recording window; page-probes.ts owns the sampler.
let recording = false;
let expectedFrames = "";
let expectedTasks = "";
let frames = "";
let tasks = "";

// Sampler objects are compared by identity. Keep one retired callback to deliver even after cancellation.
// 0 is null; 1 and 2 distinguish that retired run from the current run, regardless of frame ID reuse.
let sampler = 0;
let retired = 0;
let handle = -1;
let queued = -1;
let next = 0;
let duplicate = false;

const request = () => {
  if (queued !== -1) duplicate = true;
  queued = next;
  next = 1 - next;
  handle = queued;
};

// recording(page, true) clears both arrays before assigning the property, even on a repeated start.
export const start = () => {
  recording = true;
  expectedFrames = "";
  expectedTasks = "";
  frames = "";
  tasks = "";
  if (sampler !== 0) return;
  sampler = retired === 1 ? 2 : 1;
  request();
};
export const stop = () => {
  recording = false;
  if (sampler === 0) return;
  if (handle === queued) queued = -1;
  retired = sampler;
  sampler = 0;
  handle = -1;
};

// Keep the first three timestamps in order (two intervals) and the first two long-task deliveries.
const tick = (run: number, stamp: string) => {
  if (sampler !== run) return;
  if (frames.length < 3) frames += stamp;
  request();
};
export const paint = (stamp: "a" | "b") => {
  if (recording && expectedFrames.length < 3) expectedFrames += stamp;
  if (queued === -1) return;
  queued = -1;
  tick(sampler, stamp);
};
export const late = () => {
  if (retired === 0) return;
  tick(retired, "z");
  retired = 0;
};
export const observe = (duration: "x" | "y") => {
  if (recording && expectedTasks.length < 2) expectedTasks += duration;
  if (sampler !== 0 && tasks.length < 2) tasks += duration;
};

export const stoppedIsIdle = () => recording || (sampler === 0 && queued === -1 && handle === -1);
export const activeOwnsFrame = () => !recording || (sampler !== 0 && queued !== -1 && handle === queued);
export const oneChain = () => !duplicate;
export const orderedFrames = () => frames === expectedFrames;
export const recordedTasks = () => tasks === expectedTasks;
