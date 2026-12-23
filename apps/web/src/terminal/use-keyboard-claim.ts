import { useCommittedRef } from "@doriface/ui";
import type { TerminalHandle, WTerm } from "@wterm/react";
import { type RefObject, useEffect, useEffectEvent } from "react";
import { keyboardIsIdle, mayTakeFocus } from "./may-take-focus.ts";
import { askingForKeyboard } from "./terminal-port.ts";

export interface KeyboardClaim {
  /** Whether the view is the focused pane, as of the last commit. */
  readonly isFocused: RefObject<boolean>;
  /** The view in use takes keyboard focus once it is ready, unless a modal is open over it. */
  readonly focusWhenFree: (ready: WTerm) => void;
}

/**
 * When a view moves the keyboard into itself: as the focused pane, unless a modal is open, and from wherever the
 * keyboard is only when this page asked for its pane (`claimed`, see TerminalViewProps), else only from nowhere — and
 * on a surface whose focus raises a soft keyboard, only when this page asked for the pane: there a focus of the view's
 * own would raise the keyboard over the output nobody asked for (`softKeyboard`, there).
 */
export function useKeyboardClaim(
  handle: RefObject<TerminalHandle | null>,
  focused: boolean,
  claimed: boolean,
  softKeyboard: boolean,
): KeyboardClaim {
  const isFocused = useCommittedRef(focused);
  const keyboard = useCommittedRef({ claimed, softKeyboard });
  const focusWhenFree = (ready: WTerm): void => {
    if (!isFocused.current || !mayTakeFocus(ready.element)) return;
    const settings = keyboard.current;
    if (!settings.claimed && (settings.softKeyboard || !keyboardIsIdle(ready.element))) return;
    askingForKeyboard(handle, settings.softKeyboard);
    ready.focus();
  };

  // A new claim alone must not retake the keyboard from a text field.
  const focusPane = useEffectEvent(() => {
    const instance = handle.current?.instance;
    if (instance) focusWhenFree(instance);
  });
  useEffect(() => {
    if (focused) focusPane();
  }, [focused]);
  return { isFocused, focusWhenFree };
}
