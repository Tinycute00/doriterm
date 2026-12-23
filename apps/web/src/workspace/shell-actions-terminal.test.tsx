import { ToastProvider } from "@doriface/ui";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { WTerm } from "@wterm/dom";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { runAction } from "../keys/dispatcher.ts";
import { useTerminalActions } from "../terminal/use-terminal-actions.ts";
import { availableActions } from "./shell-actions.ts";
import { noop } from "./shell-actions.fixture.ts";

beforeAll(() => {
  GlobalRegistrator.register();
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
});

afterAll(async () => {
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
  await GlobalRegistrator.unregister();
});

test.each(["desktop", "phone"] as const)(
  "%s: the palette's terminal.search reaches only the focused terminal's handler through runAction",
  async (shell) => {
    const root = createRoot(document.createElement("div"));
    const opened: string[] = [];
    const sent: unknown[] = [];

    function Pane({ name }: { readonly name: "background" | "detached" | "focused" }) {
      const input = {
        typed: (data: unknown) => void sent.push([name, data]),
        typedLater: noop,
        typedLate: noop,
        pasteFiles: noop,
      };
      // Search needs an attached terminal but does not invoke its renderer.
      const terminal = name === "detached" ? null : WTerm.prototype;
      useTerminalActions(terminal, input, name !== "background", true, () => opened.push(name));
      return null;
    }

    try {
      await act(async () =>
        root.render(
          <ToastProvider>
            <Pane name="background" />
            <Pane name="detached" />
            <Pane name="focused" />
          </ToastProvider>,
        ),
      );
      const search = availableActions(shell, true).find(({ id }) => id === "terminal.search");
      expect(runAction(search?.id ?? "")).toBe(true);
      expect(opened).toEqual(["focused"]);
      expect(sent).toEqual([]);
    } finally {
      await act(async () => root.unmount());
    }
    expect(runAction("terminal.search")).toBe(false);
  },
);
