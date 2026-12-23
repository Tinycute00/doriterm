import type { MouseEvent, SyntheticEvent } from "react";

/**
 * Keeps Base UI's own handler for this event from running, from a handler on the element a menu renders as its
 * trigger: e.g. a strip that opens the menu on a held touch itself instead of Base UI's long-press timer.
 */
export function skipMenuHandler(event: SyntheticEvent): void {
  const prevent: unknown = Reflect.get(event, "preventBaseUIHandler");
  if (typeof prevent === "function") Reflect.apply(prevent, event, []);
}

/**
 * Leaves a touch's contextmenu (a held press, as Android Chrome sends it) to the trigger's own press: a held row lifts
 * for a drag, a held pane header drags the pane. Only a mouse, a pen or a key opens the menu.
 */
export function skipTouchMenu(event: MouseEvent): void {
  const press = event.nativeEvent;
  if (press instanceof PointerEvent && press.pointerType === "touch") skipMenuHandler(event);
}
