import { useCommittedRef } from "@doriface/ui";
import { useLayoutEffect, useRef } from "react";
import type { ChangesTabContext } from "./changes-tab.tsx";

const DRAFT_WRITE_MS = 400;

/** The draft goes to the ui doc after typing pauses, so another device and an agent see it without a write per key. */
export function useDraftWriter(setChanges: ChangesTabContext["setChanges"]): (draft: string) => void {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useCommittedRef(setChanges);
  useLayoutEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );
  return (draft) => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => void latest.current({ draft }), DRAFT_WRITE_MS);
  };
}
