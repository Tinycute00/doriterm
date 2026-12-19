import { afterEach, beforeEach, spyOn } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { PortHandle } from "./terminal-port.ts";

export function withPortDocument(): void {
  beforeEach(() => {
    GlobalRegistrator.register();
  });
  afterEach(async () => {
    await GlobalRegistrator.unregister();
  });
}

export function terminalField(focused: boolean, inputMode: string, syllable = "") {
  const element = document.createElement("div");
  const field = document.createElement("textarea");
  field.inputMode = inputMode;
  element.append(field);
  document.body.append(element);
  if (focused) field.focus();
  let preedit = syllable;
  const instance = {
    element,
    takeComposition() {
      const taken = preedit;
      preedit = "";
      return taken;
    },
  };
  const handle: { current: PortHandle | null } = { current: { instance, focus: () => field.focus() } };
  return { handle, field };
}

const capture = (options?: boolean | EventListenerOptions) =>
  typeof options === "boolean" ? options : options?.capture === true;

// Observe real listeners, including their capture phase. Removing a different callback does not end a hold.
export function pressListeners() {
  const added = spyOn(window, "addEventListener");
  const removed = spyOn(window, "removeEventListener");
  return () =>
    added.mock.calls
      .filter(
        ([type, fn, options]) =>
          ["pointercancel", "pointerup", "contextmenu", "click"].includes(type) &&
          !removed.mock.calls.some(
            ([name, listener, flags]) => name === type && listener === fn && capture(flags) === capture(options),
          ),
      )
      .map(([name]) => name);
}
