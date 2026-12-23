import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act, createElement, useCallback } from "react";
import { createRoot, type Root } from "react-dom/client";
import { keepScroll, type KeptScroller, useKeptScroll } from "./kept-scroll.ts";

class FakeScroller extends EventTarget implements KeptScroller {
  scrollTop = 0;
  scrollTo(top: number): void {
    this.scrollTop = top;
    this.dispatchEvent(new Event("scroll"));
  }
}

test("a scroll is kept under the key in view at that scroll, not the one the listener started with (#1563)", () => {
  const store = new Map<string, number>();
  const scroller = new FakeScroller();
  let key = "space:a";
  keepScroll(scroller, () => key, store);

  scroller.scrollTo(120);
  key = "space:b";
  scroller.scrollTo(40);

  expect(store.get("space:a")).toBe(120);
  expect(store.get("space:b")).toBe(40);
});

test("a detached scroller keeps nothing more", () => {
  const store = new Map<string, number>();
  const scroller = new FakeScroller();
  const detach = keepScroll(scroller, () => "agents", store);
  scroller.scrollTo(10);
  detach();
  scroller.scrollTo(99);
  expect(store.get("agents")).toBe(10);
});

interface Offsets {
  readonly writes: number[];
  reads: number;
}

interface ViewportProps {
  readonly screenKey: string;
  readonly ready: boolean;
  readonly store: Map<string, number>;
  readonly offsets: Offsets;
}

function Viewport({ screenKey, ready, store, offsets }: ViewportProps) {
  const attach = useKeptScroll(screenKey, ready, store);
  const ref = useCallback(
    (element: HTMLDivElement | null) => {
      if (element !== null) {
        let top = 0;
        Object.defineProperty(element, "scrollTop", {
          get() {
            offsets.reads++;
            return top;
          },
          set(value: number) {
            offsets.writes.push(value);
            top = value;
          },
        });
      }
      attach(element);
    },
    [attach, offsets],
  );
  return createElement("div", { ref });
}

describe("useKeptScroll", () => {
  let root: Root;
  let container: HTMLDivElement;
  let store: Map<string, number>;
  let offsets: Offsets;

  beforeAll(() => {
    GlobalRegistrator.register();
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  });
  afterAll(async () => {
    Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
    await GlobalRegistrator.unregister();
  });

  beforeEach(() => {
    container = document.createElement("div");
    root = createRoot(container);
    store = new Map();
    offsets = { writes: [], reads: 0 };
  });

  afterEach(async () => {
    await act(async () => root.unmount());
  });

  async function render(screenKey: string, ready = true, key = "viewport") {
    await act(async () => root.render(createElement(Viewport, { screenKey, ready, store, offsets, key })));
    const viewport = container.querySelector("div");
    if (!viewport) throw new Error("viewport missing");
    return viewport;
  }

  test("a fresh viewport at zero skips layout access and a remount restores the stored offset", async () => {
    const fresh = await render("agents");
    expect(offsets.reads).toBe(0);
    expect(offsets.writes).toEqual([]);
    fresh.scrollTop = 240;
    fresh.dispatchEvent(new Event("scroll"));
    expect(store.get("agents")).toBe(240);

    offsets = { reads: 0, writes: [] };
    const returning = await render("agents", true, "returning");
    expect(offsets.writes).toEqual([240]);
    expect(returning.scrollTop).toBe(240);
  });

  test("a reused viewport resets for a new screen and restores the previous one on return (#1563)", async () => {
    const reused = await render("agents");
    expect(offsets.writes).toEqual([]);
    reused.scrollTop = 320;
    reused.dispatchEvent(new Event("scroll"));
    expect(store.get("agents")).toBe(320);
    offsets.writes.length = 0;

    expect(await render("spaces")).toBe(reused);
    expect(offsets.writes).toEqual([0]);
    expect(reused.scrollTop).toBe(0);
    await render("agents");
    expect(offsets.writes).toEqual([0, 320]);
    expect(reused.scrollTop).toBe(320);
  });

  test("restoration waits for readiness and a fresh unscrolled screen skips layout access", async () => {
    store.set("space:a", 180);
    await render("space:a", false);
    expect(offsets.reads).toBe(0);
    expect(offsets.writes).toEqual([]);
    await render("space:a");
    expect(offsets.writes).toEqual([180]);

    offsets = { reads: 0, writes: [] };
    await render("space:b", true, "fresh");
    expect(offsets.reads).toBe(0);
    expect(offsets.writes).toEqual([]);
  });
});
