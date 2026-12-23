import { type ListDragState, rowCaretTop, rowLandingTop } from "./list-drop-geometry.ts";

/** The landing place: the gap the neighbours open carries the hover wash, as on the tab strip. */
export function RowDropIndicator({ drag }: { readonly drag: ListDragState }) {
  return (
    <span
      aria-hidden
      data-row-drop-indicator
      className="pointer-events-none absolute inset-x-0 rounded-md bg-hover motion-reduce:hidden"
      style={{ top: rowLandingTop(drag), height: drag.slots[drag.from]?.height ?? 0 }}
    />
  );
}

/**
 * The landing place under reduced motion, where neighbours stay put: a ring-coloured line between rows, drawn over the
 * lifted row (`z-10`), which covers the line whenever it is held across it.
 */
export function RowDropCaret({ drag }: { readonly drag: ListDragState }) {
  return (
    <span
      aria-hidden
      data-row-drop-caret
      className="pointer-events-none absolute inset-x-2 z-20 hidden h-0.5 -translate-y-1/2 rounded-full bg-ring motion-reduce:block"
      style={{ top: rowCaretTop(drag) }}
    />
  );
}
