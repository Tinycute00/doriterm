import { createContext, type ReactNode, use, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

/** Where a tab dropped on a space lands: its place among that space's tabs, or why it cannot move there. */
export type SpaceDrop =
  | { readonly kind: "lands"; readonly index: number }
  | { readonly kind: "refused"; readonly reason: string; readonly line: string };

/** A tab dragged out of the strip over the sidebar: the spaces it cannot move to, and the space it is over. */
export interface SpaceDragState {
  readonly refused: ReadonlySet<string>;
  readonly over: { readonly space: string; readonly drop: SpaceDrop } | null;
}

interface SpaceDragContext {
  readonly state: SpaceDragState | null;
  readonly set: (state: SpaceDragState | null) => void;
}

const Context = createContext<SpaceDragContext>({ state: null, set: () => {} });

/** Holds the tab drag over the spaces, for the tab strip to drive and the space rows to show. */
export function SpaceDragProvider({ children }: { readonly children: ReactNode }) {
  const [state, set] = useState<SpaceDragState | null>(null);
  const value = useMemo(() => ({ state, set }), [state]);
  // Over a space that refuses the tab the whole page says no: the cursor is not-allowed wherever it is captured (base.css).
  const refusedHere = state?.over?.drop.kind === "refused";
  useEffect(() => {
    document.documentElement.toggleAttribute("data-drop-refused", refusedHere);
    return () => document.documentElement.removeAttribute("data-drop-refused");
  }, [refusedHere]);
  return <Context value={value}>{children}</Context>;
}

export const useSpaceDrag = (): SpaceDragContext => use(Context);

/** Under the space the tab is over: a hollow tab where it lands; on the icon rail a hollow square, its words read aloud only. */
export function SpaceDropSlot({ index }: { readonly index: number }) {
  return (
    <div
      data-space-drop-slot
      data-slot-index={index}
      className="motion-arrive mt-px mr-1 ml-7 flex min-h-(--row) items-center rounded-md border border-dashed border-ring bg-ring/10 px-2 text-xs text-muted-foreground in-data-rail:mx-auto in-data-rail:size-7 in-data-rail:min-h-0 in-data-rail:px-0"
    >
      <span className="in-data-rail:sr-only">Move here as tab {index + 1}</span>
    </div>
  );
}

/**
 * Over a refusing space the tab is over: one soft line saying why, faded in, taking no room. Over the full sidebar it lies
 * on the dimmed row; the icon rail has no room for it, so there it stands beside the row in the top layer, which the
 * sidebar's clipping cannot cut.
 */
export function SpaceRefusedLine({ line }: { readonly line: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [beside, setBeside] = useState<{ readonly top: number; readonly left: number } | null>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    const row = element?.parentElement;
    if (element === null || row === null || row === undefined || row.closest("[data-rail]") === null) return;
    const box = row.getBoundingClientRect();
    setBeside({ top: box.top + box.height / 2, left: box.right });
    element.popover = "manual";
    element.showPopover();
    return () => element.hidePopover();
  }, []);
  return (
    <p
      ref={ref}
      data-space-drop-refused
      role="status"
      style={beside === null ? undefined : { top: beside.top, left: beside.left }}
      className={
        beside === null
          ? "motion-arrive pointer-events-none absolute inset-0 m-0 flex items-center truncate rounded-md bg-sidebar px-3 text-xs text-muted-foreground [--arrive-duration:var(--duration-standard)] [--arrive-from:none]"
          : "motion-arrive pointer-events-none fixed m-0 ml-1 flex h-(--row) -translate-y-1/2 items-center rounded-md border border-border bg-popover px-2 text-xs whitespace-nowrap text-muted-foreground shadow-overlay [--arrive-duration:var(--duration-standard)] [--arrive-from:none]"
      }
    >
      Can't move here: {line}
    </p>
  );
}
