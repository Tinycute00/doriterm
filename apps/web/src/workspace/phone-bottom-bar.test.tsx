import { afterAll, beforeAll, expect, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act, startTransition, use } from "react";
import { createRoot } from "react-dom/client";
import { TabPanel } from "./phone-bottom-bar.tsx";

beforeAll(() => {
  GlobalRegistrator.register();
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
});

afterAll(async () => {
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
  await GlobalRegistrator.unregister();
});

function Pending({ wait }: { readonly wait: Promise<void> }) {
  use(wait);
  return null;
}

function screen(key: string, wait?: Promise<void>) {
  return (
    <>
      <TabPanel activeKey={key}>{key}</TabPanel>
      {wait !== undefined && <Pending wait={wait} />}
    </>
  );
}

test("switching past a suspended tab retains only panels that have been on screen", async () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  const pending = Promise.withResolvers<void>();

  try {
    await act(async () => root.render(screen("agents")));
    await act(async () => startTransition(() => root.render(screen("spaces", pending.promise))));
    await act(async () => root.render(screen("devices")));
    await act(async () => pending.resolve());
    const visits = Array.from(container.querySelectorAll("[data-tab]"), (node) => [
      node.textContent,
      node.getAttribute("aria-hidden"),
    ]);
    expect(visits).toEqual([
      ["agents", "true"],
      ["devices", null],
    ]);
  } finally {
    await act(async () => root.unmount());
  }
});
