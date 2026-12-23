import { useSyncExternalStore } from "react";
import type { ResizeVeilState } from "./resize-veil-state.ts";

/**
 * The veil over a networked terminal whose grid is held through a move: its own background at 40 % and what is going on,
 * in words, so a clipped grid reads as resizing rather than stuck. It takes no pointer and stays out of the accessibility
 * tree, where the separator being dragged already announces the move. It fades in as a region the layout gains does
 * (motion-arrive with opacity only, which reduced motion keeps) and is gone the moment the hold settles.
 */
export function ResizeVeil({ veil }: { readonly veil: ResizeVeilState }) {
  const shown = useSyncExternalStore(veil.subscribe, veil.shown);
  if (!shown) return null;
  return (
    <div
      aria-hidden
      data-slot="terminal-resize-veil"
      className="motion-arrive pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-term-bg/40 [--arrive-duration:var(--duration-micro)] [--arrive-from:none]"
    >
      <span className="rounded-md bg-term-bg px-2 py-0.5 text-xs text-term-fg">Resizing…</span>
    </div>
  );
}
