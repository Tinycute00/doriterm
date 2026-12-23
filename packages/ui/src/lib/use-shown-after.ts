import { useEffect, useMemo, useState } from "react";
import { ShowGate, type ShowTiming } from "./show-gate.ts";
import { SPINNER_DELAY_MS } from "./spinner-delay.ts";

/** How long an indicator, once it appeared, stays on screen at the least. */
export const INDICATOR_MIN_MS = 500;

export const INDICATOR_TIMING: ShowTiming = { delayMs: SPINNER_DELAY_MS, minMs: INDICATOR_MIN_MS };

/** Whether a wait's indicator is on screen now, per {@link ShowGate}: true only past the delay, then held its minimum. */
export function useShownAfter(active: boolean, timing: ShowTiming = INDICATOR_TIMING): boolean {
  const { delayMs, minMs } = timing;
  // Visibility belongs to the gate that earned it. A changed timing starts with a fresh, hidden gate.
  const [visible, setVisible] = useState<ShowGate | null>(null);
  const gate = useMemo(() => {
    const current = new ShowGate({ delayMs, minMs }, (shown) => setVisible(shown ? current : null));
    return current;
  }, [delayMs, minMs]);
  useEffect(() => () => gate.stop(), [gate]);
  useEffect(() => gate.set(active), [gate, active]);
  return visible === gate;
}
