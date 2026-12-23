import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { WTerm } from "@wterm/dom";
import { afterAll, beforeAll, expect, spyOn, test } from "bun:test";
import { act, startTransition, use } from "react";
import { createRoot } from "react-dom/client";
import { useKeyboardClaim } from "./use-keyboard-claim.ts";

beforeAll(() => {
  GlobalRegistrator.register();
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
});

afterAll(async () => {
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
  await GlobalRegistrator.unregister();
});

test("an uncommitted keyboard claim cannot raise the phone keyboard when the terminal becomes ready", async () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  const terminal = new WTerm(document.createElement("div"));
  const focus = spyOn(terminal, "focus").mockImplementation(() => undefined);
  const gate = Promise.withResolvers<void>();

  function Pane({ wait }: { readonly wait?: Promise<void> }) {
    const { focusWhenFree } = useKeyboardClaim({ current: null }, true, wait !== undefined, true);
    if (wait) use(wait);
    return (
      <button type="button" onClick={() => focusWhenFree(terminal)}>
        Ready
      </button>
    );
  }

  try {
    await act(async () => root.render(<Pane />));
    await act(async () => startTransition(() => root.render(<Pane wait={gate.promise} />)));
    const ready = container.querySelector("button");
    if (ready === null) throw new Error("missing terminal");
    ready.click();
    expect(focus).not.toHaveBeenCalled();
    await act(async () => gate.resolve());
    ready.click();
    expect(focus).toHaveBeenCalledTimes(1);
  } finally {
    focus.mockRestore();
    terminal.destroy();
    await act(async () => root.unmount());
  }
});
