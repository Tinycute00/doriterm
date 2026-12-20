import { expect, spyOn, test } from "bun:test";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import * as rpc from "./core-rpc.ts";
import { benchInApp } from "./render-in-app.ts";

const setup = { core: { hc: "", session: "", env: {} }, bun: "bun", producer: "producer", folder: "", restore: {} };

// Simulate the core and page, but let benchInApp own the directory and the order in which it releases resources.
async function count(fault: string, detachFails = false) {
  const events: string[] = [];
  const primary = new Error(fault);
  const secondary = new Error("detach");
  let dir = "";
  const run = spyOn(rpc, "runTerminal").mockImplementation((_, argv) => {
    if (argv[1] !== setup.producer) return "idle";
    dir = argv[2] ?? "";
    for (const phase of [1, 2]) writeFileSync(join(dir, `done${phase}-0`), "");
    return "pane";
  });
  const layout = spyOn(rpc, "writeLayout").mockImplementation((_, value) => {
    if (value === setup.restore) events.push("restore");
  });
  const kill = spyOn(rpc, "killTerminal").mockImplementation((_, address) => {
    events.push(`kill ${address}`);
  });
  const log = spyOn(console, "error").mockImplementation(() => undefined);
  const session = {
    async send(method: string) {
      if (method === fault) throw primary;
      return { metrics: [] };
    },
    async detach() {
      events.push("detach");
      await Promise.resolve();
      events.push("settled");
      if (detachFails) throw secondary;
    },
  };
  const page: Partial<Record<keyof Page, unknown>> = {
    context: () => ({
      async newCDPSession() {
        events.push("acquire");
        if (fault === "acquire") throw primary;
        return session;
      },
    }),
    async reload() {
      events.push("reload");
      return null;
    },
    getByRole: () => ({
      getByRole: (_: string, { name }: { name: string }) => ({
        waitFor: async () => undefined,
        async click() {
          if (name === fault) throw primary;
        },
      }),
    }),
    waitForFunction: async () => undefined,
    evaluate: async () => ({ frames: [10, 30], longTasks: [] }),
  };
  try {
    const result = benchInApp(page as Page, setup, "test", 1);
    if (fault !== "none") await expect(result).rejects.toBe(primary);
    else if (detachFails) await expect(result).rejects.toBe(secondary);
    else expect((await result).visible.frames).toBe(1);
    expect(dir).not.toBe("");
    expect(existsSync(dir)).toBe(false);
    expect(events).toEqual([
      "reload",
      "acquire",
      ...(fault === "acquire" ? [] : ["detach", "settled"]),
      "restore",
      "reload",
      "kill pane",
      "kill idle",
    ]);
  } finally {
    log.mockRestore();
    kill.mockRestore();
    layout.mockRestore();
    run.mockRestore();
  }
}

test("a successful pane count releases its session before restoring the layout", () => count("none"));
test("a failed acquisition still restores the app without detaching", () => count("acquire"));
for (const phase of ["Performance.enable", "Performance.getMetrics", "idle"]) {
  test(`a failure at ${phase} releases the session before restoring the app`, () => count(phase));
}
test("a detach failure cannot replace the original error", () => count("Performance.enable", true));
test("a detach failure after a good count reaches the caller after cleanup", () => count("none", true));
