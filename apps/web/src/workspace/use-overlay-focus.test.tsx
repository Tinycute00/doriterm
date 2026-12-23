import { afterAll, afterEach, beforeAll, expect, spyOn, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act, useRef } from "react";
import { createRoot } from "react-dom/client";
import { isUsable, useOverlayFocus } from "./use-overlay-focus.ts";

beforeAll(() => {
  GlobalRegistrator.register();
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
});

afterEach(() => document.body.replaceChildren());

afterAll(async () => {
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
  await GlobalRegistrator.unregister();
});

test("isUsable rejects disconnected, body, disabled, aria-hidden and inert elements before checking visibility", () => {
  const disabled = document.createElement("button");
  disabled.disabled = true;
  const ok = document.createElement("button");
  document.body.append(disabled, ok);

  const rejected = [document.createElement("button"), document.body, disabled];
  for (const [name, value] of [
    ["aria-hidden", "true"],
    ["inert", ""],
  ] as const) {
    const wrap = document.createElement("div");
    wrap.setAttribute(name, value);
    const inner = document.createElement("textarea");
    wrap.append(inner);
    document.body.append(wrap);
    rejected.push(inner);
  }

  using visibility = spyOn(HTMLElement.prototype, "checkVisibility").mockReturnValue(true);
  for (const element of rejected) expect(isUsable(element)).toBe(false);
  expect(visibility).not.toHaveBeenCalled();
  expect(isUsable(ok)).toBe(true);
  expect(visibility).toHaveBeenCalledTimes(1);
});

function Overlay() {
  const ref = useRef<HTMLDivElement>(null);
  useOverlayFocus(ref, '[role="combobox"]');
  return (
    <div ref={ref}>
      <input role="combobox" aria-expanded={false} aria-controls="options" aria-label="Find" />
      <div role="listbox" id="options" aria-label="Results" />
      <button tabIndex={-1} type="button">
        Close
      </button>
    </div>
  );
}

test.each([false, true])("Tab skips negative stops and closing restores focus (inert pane = %p)", async (inert) => {
  const opener = document.createElement("button");
  const pane = document.createElement("div");
  pane.dataset["focused"] = "true";
  if (inert) pane.setAttribute("inert", "");
  const terminal = document.createElement("div");
  terminal.dataset["terminal"] = "t1";
  const focused = document.createElement("textarea");
  terminal.append(focused);
  pane.append(terminal);
  const container = document.createElement("div");
  document.body.append(opener, pane, container);
  opener.focus();

  const root = createRoot(container);
  using checks = spyOn(focused, "checkVisibility").mockReturnValue(true);
  using queries = spyOn(document, "querySelectorAll");
  try {
    await act(async () => root.render(<Overlay />));
    const input = container.querySelector("input");
    const button = container.querySelector("button");
    if (!input || !button) throw new Error("overlay controls missing");
    expect(document.activeElement).toBe(input);
    using skipped = spyOn(button, "checkVisibility");
    const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    input.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(true);
    expect(skipped).not.toHaveBeenCalled();
    queries.mockClear();
  } finally {
    await act(async () => root.unmount());
  }
  expect(document.activeElement).toBe(inert ? opener : focused);
  if (inert) expect(checks).not.toHaveBeenCalled();
  else expect(queries).not.toHaveBeenCalled();
});
