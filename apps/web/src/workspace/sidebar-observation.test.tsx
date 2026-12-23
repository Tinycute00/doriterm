import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { act, useRef } from "react";
import { createRoot } from "react-dom/client";
import { useSidebarSlide } from "./use-sidebar-slide.ts";

beforeAll(() => {
  GlobalRegistrator.register();
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
});

afterAll(async () => {
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
  await GlobalRegistrator.unregister();
});

function Shell({ title }: { readonly title: string }) {
  const shell = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  useSidebarSlide(true, true, content, shell);
  return (
    <div ref={shell}>
      <aside aria-label="Workspace" />
      <div ref={content} id="content">
        <div key={title} data-titlebar="">
          {title}
        </div>
      </div>
    </div>
  );
}

test("the sidebar observes only current boxes, without resubscribing on an unchanged commit", async () => {
  const original = globalThis.ResizeObserver;
  const boxes = new Set<Element>();
  let subscriptions = 0;
  globalThis.ResizeObserver = class implements ResizeObserver {
    observe(element: Element) {
      subscriptions++;
      boxes.add(element);
    }
    unobserve(element: Element) {
      boxes.delete(element);
    }
    disconnect() {
      boxes.clear();
    }
  };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<Shell title="first" />));
    const bar = container.querySelector("[data-titlebar]");
    if (!bar) throw new Error("missing tab strip");
    expect(boxes.has(bar)).toBe(true);
    await act(async () => root.render(<Shell title="first" />));
    expect(subscriptions).toBe(3);
    await act(async () => root.render(<Shell title="second" />));
    expect(boxes.has(bar)).toBe(false);
    expect(boxes.size).toBe(3);
    for (const node of container.querySelectorAll("aside, #content, [data-titlebar]"))
      expect(boxes.has(node)).toBe(true);
  } finally {
    await act(async () => root.unmount());
    globalThis.ResizeObserver = original;
    container.remove();
  }
  expect(boxes.size).toBe(0);
});
