import { expect, test } from "bun:test";
import { inOrder } from "./in-order.ts";

test("a step finishes before the next starts, and a failed step ends the run", async () => {
  const events: string[] = [];
  const run = inOrder(["base", "head", "later"], async (step) => {
    events.push(`start ${step}`);
    await Promise.resolve();
    if (step === "head") throw new Error("failed measurement");
    events.push(`end ${step}`);
  });
  await expect(run).rejects.toThrow("failed measurement");
  expect(events).toEqual(["start base", "end base", "start head"]);
});
