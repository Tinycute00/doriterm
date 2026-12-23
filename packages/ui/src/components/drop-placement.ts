import { type ListDragState, type ListSettle, rowShiftOf } from "./list-drop-geometry.ts";
import { type DragState, type Settle, shiftOf } from "./tab-drop-geometry.ts";

const MOTION = "transition-[translate,opacity] duration-(--duration-micro) ease-out motion-reduce:translate-none!";

/** Where a row is drawn while a drag or its settle is under way, and how it gets there. */
export function rowPlacement(id: string, index: number, drag: ListDragState | null, settle: ListSettle | null) {
  if (settle?.id === id) {
    return settle.running
      ? { offset: 0, className: MOTION }
      : { offset: settle.offset, className: "motion-reduce:translate-none! motion-reduce:opacity-0" };
  }
  if (drag === null) return { offset: 0, className: "" };
  if (drag.id === id)
    return { offset: drag.offset, className: "z-10 cursor-grabbing bg-raised shadow-overlay hover:bg-raised" };
  return { offset: rowShiftOf(drag, index), className: MOTION };
}

/** Where a tab is drawn while a drag or its settle is under way, and how it gets there. */
export function placement(id: string, index: number, drag: DragState | null, settle: Settle | null) {
  if (settle?.id === id) {
    return settle.running
      ? { offset: 0, className: MOTION }
      : { offset: settle.offset, className: "motion-reduce:translate-none! motion-reduce:opacity-0" };
  }
  if (drag === null) return { offset: 0, className: "" };
  if (drag.id === id)
    return {
      offset: drag.offset,
      className: "z-10 cursor-grabbing border-border bg-raised shadow-overlay hover:bg-raised",
    };
  return { offset: shiftOf(drag, index), className: MOTION };
}
