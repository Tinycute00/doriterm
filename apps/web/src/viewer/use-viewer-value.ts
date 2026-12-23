import { useState } from "react";

/** Keep a local edit over older layout echoes, then follow the saved value once it catches up. */
export function useViewerValue<T extends number | string>(saved: T | undefined) {
  const [pending, setPending] = useState<T>();
  if (pending !== undefined && pending === saved) setPending(undefined);
  return [pending ?? saved, setPending] as const;
}
