import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { afterAll, afterEach, beforeAll, beforeEach, expect, spyOn, test } from "bun:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ImportFileButton } from "./import-file-button.tsx";

let root: Root;
let host: HTMLElement;
const previews: string[] = [];

beforeAll(() => {
  GlobalRegistrator.register();
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
});

afterAll(async () => {
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
  await GlobalRegistrator.unregister();
});

beforeEach(async () => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  previews.length = 0;
  await act(async () =>
    root.render(
      <ImportFileButton disabled={false} onRead={(text) => previews.push(text)}>
        Import
      </ImportFileButton>,
    ),
  );
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

async function pick(text: () => Promise<string>) {
  const button = host.querySelector("button");
  if (button === null) throw new Error("missing import button");
  const click = spyOn(HTMLInputElement.prototype, "click").mockImplementation(function (this: HTMLInputElement) {
    Object.defineProperty(this, "files", { value: [{ text }] });
    this.dispatchEvent(new Event("change", { bubbles: true }));
  });
  try {
    await act(async () => button.click());
  } finally {
    click.mockRestore();
  }
}

test("a slow config read cannot replace the preview of a later selection", async () => {
  const slow = Promise.withResolvers<string>();
  await pick(() => slow.promise);
  await pick(async () => "font-size = 19");
  await act(async () => slow.resolve("font-size = 11"));

  expect(previews).toEqual(["font-size = 19"]);
});

test("an unreadable config reports a problem and allows another selection", async () => {
  await pick(async () => {
    throw new DOMException("Cannot open file", "NotReadableError");
  });
  expect(host.querySelector('[role="alert"]')).not.toBeNull();
  await pick(async () => "font-size = 21");
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(previews).toEqual(["font-size = 21"]);
});
