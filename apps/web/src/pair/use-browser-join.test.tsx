import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { afterAll, beforeAll, expect, spyOn, test } from "bun:test";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { deviceStore } from "../storage/idb.ts";
import { JOIN_ANCHOR_KEY } from "./join-anchor.ts";
import { useBrowserJoin } from "./use-browser-join.ts";

beforeAll(() => {
  GlobalRegistrator.register();
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
});

afterAll(async () => {
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
  await GlobalRegistrator.unregister();
});

function Resume() {
  const { resume, failure } = useBrowserJoin();
  return (
    <button type="button" onClick={() => void resume()}>
      {failure}
    </button>
  );
}

test("a slow initial anchor read cannot replace the result of a newer resume", async () => {
  const first = Promise.withResolvers<unknown>();
  let reads = 0;
  const get = spyOn(deviceStore, "get").mockImplementation(async (key) => {
    if (key !== JOIN_ANCHOR_KEY) return undefined;
    if (++reads === 1) return first.promise;
    throw new Error("Current read failed");
  });
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () => root.render(<Resume />));
    const button = host.querySelector("button");
    if (!button) throw new Error("missing resume action");
    await act(async () => button.click());
    expect(button.textContent).toBe("Current read failed");
    await act(async () => first.reject(new Error("Earlier read failed")));
    expect(button.textContent).toBe("Current read failed");
  } finally {
    await act(async () => root.unmount());
    get.mockRestore();
  }
});
