import { type RefObject, useLayoutEffect, useRef } from "react";

/** Event handlers on the visible tree must not see props from a render that suspended or was discarded. */
export function useCommittedRef<T>(value: T): RefObject<T> {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  }, [value]);
  return ref;
}
