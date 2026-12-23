import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { act, startTransition, use } from "react";
import { createRoot } from "react-dom/client";
import { useBoxValue } from "./use-box-size.ts";

beforeAll(() => {
  GlobalRegistrator.register();
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
});

afterAll(async () => {
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
  await GlobalRegistrator.unregister();
});

function Viewer({ min, wait }: { readonly min: number; readonly wait?: Promise<void> }) {
  const [box, wide] = useBoxValue(({ width }) => width >= min, false);
  if (wait) use(wait);
  return <div ref={box}>{wide ? "wide" : "narrow"}</div>;
}

test("a resize during a suspended viewer change uses the width rule still on screen", async () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  const pending = Promise.withResolvers<void>();
  const original = globalThis.ResizeObserver;
  const observers = new Set<() => void>();
  class Observer extends original {
    constructor(onResize: ResizeObserverCallback) {
      super(onResize);
      const resize = () => {
        onResize(
          [
            {
              target: container,
              contentRect: new DOMRect(0, 0, 400, 200),
              borderBoxSize: [],
              contentBoxSize: [],
              devicePixelContentBoxSize: [],
            },
          ],
          this,
        );
      };
      this.observe = () => observers.add(resize);
      this.disconnect = () => observers.delete(resize);
    }
  }
  globalThis.ResizeObserver = Observer;
  const resize = () =>
    act(async () => {
      for (const update of observers) update();
    });
  try {
    await act(async () => root.render(<Viewer min={300} />));
    await act(async () => startTransition(() => root.render(<Viewer min={500} wait={pending.promise} />)));
    await resize();
    expect(container.textContent).toBe("wide");
    await act(async () => pending.resolve());
    await resize();
    expect(container.textContent).toBe("narrow");
  } finally {
    await act(async () => root.unmount());
    globalThis.ResizeObserver = original;
  }
  expect(observers.size).toBe(0);
});
