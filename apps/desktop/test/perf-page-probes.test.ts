import { expect, test } from "bun:test";
import { runInNewContext } from "node:vm";
import { addProbe } from "../scripts/perf/page-probes.ts";

const dispose = () => Promise.resolve();

// Playwright sends the initializer alone to the page. Give it a frame queue and observer we can drive independently.
async function pageProbe() {
  const queue = new Map<number, FrameRequestCallback>();
  let next = 0;
  type Observer = (list: { getEntries(): { duration: number }[] }) => void;
  let observe: Observer | undefined;
  let keydown: ((event: { timeStamp: number }) => void) | undefined;
  const window = {
    addEventListener(name: string, callback: typeof keydown, options: { capture: boolean }) {
      if (name === "keydown" && options.capture) keydown = callback;
    },
  };
  const terminal = {
    getAttribute: (name: string) => (name === "data-terminal" ? "pane" : null),
    querySelectorAll: (selector: string) =>
      selector === ".term-row" ? [{ textContent: "one" }, { textContent: "two" }] : [],
  };
  await addProbe({
    async addInitScript(script) {
      runInNewContext(`(${script})()`, {
        window,
        document: {
          querySelector: (selector: string) =>
            selector === '[data-terminal="pane"]' || selector === "[data-focused='true'] [data-terminal]"
              ? terminal
              : null,
        },
        requestAnimationFrame(callback: FrameRequestCallback) {
          queue.set(next, callback);
          return next++;
        },
        cancelAnimationFrame: (id: number) => queue.delete(id),
        PerformanceObserver: class {
          readonly callback: Observer;
          constructor(callback: Observer) {
            this.callback = callback;
          }
          observe({ type }: { type: string }) {
            if (type === "longtask") observe = this.callback;
          }
        },
      });
      return { dispose, [Symbol.asyncDispose]: dispose };
    },
  });
  const probe: { recording: boolean; frames: number[]; longTasks: number[]; keydown: number } = Reflect.get(
    window,
    "benchProbe",
  );
  const screens: Record<string, () => string> = Reflect.get(window, "__dorifaceTerminalScreens");
  const paneText: (address: string) => string = Reflect.get(window, "benchPaneText");
  const read: () => string = Reflect.get(window, "probeFocusedText");
  return {
    probe,
    queue,
    screens,
    read,
    paneText,
    paint(stamp: number) {
      const callbacks = [...queue.values()];
      queue.clear();
      for (const callback of callbacks) callback(stamp);
    },
    tasks: (...durations: number[]) => observe?.({ getEntries: () => durations.map((duration) => ({ duration })) }),
    press: (timeStamp: number) => keydown?.({ timeStamp }),
  };
}

test("the desktop probe requests no frames outside recording, including when the first handle is zero", async () => {
  const { probe, queue } = await pageProbe();
  expect(probe.recording).toBe(false);
  expect(queue.size).toBe(0);
  probe.recording = true;
  expect(probe.recording).toBe(true);
  expect([...queue.keys()]).toEqual([0]);
  const stopped = queue.get(0);
  probe.recording = false;
  expect(probe.recording).toBe(false);
  expect(queue.size).toBe(0);
  stopped?.(9);
  expect(probe.frames).toEqual([]);
  expect(queue.size).toBe(0);
});

test("repeated starts share one sampler and a stopped callback cannot enter another recording", async () => {
  const { probe, queue, paint, tasks } = await pageProbe();
  tasks(71);
  probe.recording = true;
  probe.recording = true;
  expect(queue.size).toBe(1);
  paint(0);
  paint(17);
  tasks(53, 66);
  expect(queue.size).toBe(1);
  const [late] = queue.values();
  probe.recording = false;
  probe.recording = false;
  expect(queue.size).toBe(0);
  paint(33);
  tasks(84);
  expect(probe.frames).toEqual([0, 17]);
  expect(probe.longTasks).toEqual([53, 66]);
  // render-in-app.ts clears the arrays before starting its next recording.
  probe.frames.length = 0;
  probe.longTasks.length = 0;
  probe.recording = true;
  late?.(37);
  paint(50);
  tasks(58);
  expect(probe.frames).toEqual([50]);
  expect(probe.longTasks).toEqual([58]);
  expect(queue.size).toBe(1);
});

test("keydown capture, DOM rows and registered core screens work even while the frame probe is stopped", async () => {
  const { probe, press, screens, read, paneText } = await pageProbe();
  expect(read()).toBe("onetwo");
  screens["pane"] = () => "core";
  probe.recording = true;
  probe.recording = false;
  press(29);
  expect(probe.keydown).toBe(29);
  expect(read()).toBe("onetwo\ncore");
  expect(paneText("pane")).toBe("onetwo\ncore");
});
