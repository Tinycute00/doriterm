import { GripHorizontal, Lock, LockOpen } from "lucide-react";
import { type PointerEvent, useEffectEvent, useLayoutEffect, useRef } from "react";
import { fitPad, observePad, type PadOffset } from "./pad-position.ts";
import { cn } from "../lib/cn.ts";

export interface PadHandleProps {
  readonly offset: PadOffset;
  readonly saved: PadOffset;
  readonly locked: boolean;
  /** Each step of a drag, to draw the pad there. */
  readonly onDrag: (offset: PadOffset) => void;
  /** Where a drag ended, to keep. */
  readonly onMove: (offset: PadOffset) => void;
  readonly onLock: (locked: boolean) => void;
}

/**
 * The bar over the arrow pad (#2616, the owner's reference): a grabber that drags the pad with one finger, and a padlock
 * that pins it. A drag sends no key and moves the focus nowhere, so the keyboard stays up.
 */
export function PadHandle({ offset, saved, locked, onDrag, onMove, onLock }: PadHandleProps) {
  const drag = useRef<{
    readonly pointer: number;
    readonly x: number;
    readonly y: number;
    readonly from: PadOffset;
    to: PadOffset;
  } | null>(null);
  const handle = useRef<HTMLDivElement | null>(null);
  // A smaller viewport limits only the displayed position. Keep the saved offset for when it grows again.
  const fit = useEffectEvent(() => {
    const bar = handle.current;
    const pad = bar?.parentElement;
    if (!pad || !bar) return;
    const next = fitPad(pad, bar, offset, drag.current?.to ?? saved);
    if (next.x !== offset.x || next.y !== offset.y) onDrag(next);
  });
  // The keys bar can move during a React commit without resizing (e.g. the soft keyboard rises).
  useLayoutEffect(() => {
    fit();
  });
  useLayoutEffect(() => {
    const pad = handle.current?.parentElement;
    if (!pad) return undefined;
    return observePad(pad, () => fit());
  }, []);

  const place = (event: PointerEvent<HTMLElement>): PadOffset | null => {
    const started = drag.current;
    const bar = handle.current;
    const pad = bar?.parentElement;
    if (started === null || started.pointer !== event.pointerId || !pad || !bar) return null;
    const to = { x: started.from.x + event.clientX - started.x, y: started.from.y + event.clientY - started.y };
    return fitPad(pad, bar, offset, to);
  };
  const end = (event: PointerEvent<HTMLElement>): void => {
    const started = drag.current;
    if (started === null || started.pointer !== event.pointerId) return;
    drag.current = null;
    if (
      event.type === "pointercancel" ||
      locked ||
      (started.to.x === started.from.x && started.to.y === started.from.y)
    ) {
      onDrag(saved);
      return;
    }
    onMove(started.to);
  };
  return (
    <div
      ref={handle}
      data-slot="pad-handle"
      className="absolute inset-x-0 bottom-full mb-1 flex h-12 items-center gap-1 rounded-xl border border-border bg-popover px-1 shadow-lg"
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label="Move arrow keys"
        aria-disabled={locked}
        onPointerDown={(event) => {
          if (locked || !event.isPrimary || event.button !== 0) return;
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, from: offset, to: offset };
        }}
        onPointerMove={(event) => {
          const to = place(event);
          if (to === null || drag.current === null) return;
          drag.current.to = to;
          onDrag(to);
        }}
        onPointerUp={end}
        onPointerCancel={end}
        className={cn(
          "flex h-full flex-1 touch-none items-center justify-center rounded-lg text-muted-foreground [&_svg:not([data-slot=spinner])]:size-5",
          locked ? "opacity-40" : "cursor-grab active:cursor-grabbing",
        )}
      >
        <GripHorizontal aria-hidden />
      </button>
      <button
        type="button"
        aria-label="Lock arrow keys in place"
        aria-pressed={locked}
        onClick={() => onLock(!locked)}
        className={cn(
          "flex size-11 shrink-0 items-center justify-center rounded-lg outline-none [&_svg:not([data-slot=spinner])]:size-4",
          "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring",
          locked ? "bg-selected text-foreground" : "text-muted-foreground active:bg-selected",
        )}
      >
        {locked ? <Lock aria-hidden /> : <LockOpen aria-hidden />}
      </button>
    </div>
  );
}
