/**
 * Which socket of a best-of-N relay dial won last time, so the next dial on the same network tries that one alone (the
 * relay counts every socket of a dial, and a client that reconnects all day paid three for each). Kept in memory only,
 * for this page or process: never stored, never shared. A winner is forgotten when the network changes (the nearest
 * ingress may change with it) and once it is {@link DIAL_MEMORY_MAX_AGE_MS} old, so the race runs again from time to time.
 */
export const DIAL_MEMORY_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export interface DialMemory {
  /** The index of the socket that won the last dial to `relayUrl` on this network, if it is still fresh. */
  winner(relayUrl: string): number | undefined;
  remember(relayUrl: string, index: number): void;
  /** The network changed: every remembered winner is forgotten. */
  networkChanged(): void;
  /** A dial whose remembered winner failed or was slow, so the other sockets were opened too. */
  fellBack(): void;
  /** How many dials fell back since this was last asked; asking resets it. */
  takeFallbacks(): number;
}

export function createDialMemory(now: () => number = Date.now): DialMemory {
  const winners = new Map<string, { readonly index: number; readonly at: number }>();
  let fallbacks = 0;
  return {
    winner(relayUrl) {
      const won = winners.get(relayUrl);
      if (won === undefined) return undefined;
      if (now() - won.at < DIAL_MEMORY_MAX_AGE_MS) return won.index;
      winners.delete(relayUrl);
      return undefined;
    },
    remember(relayUrl, index) {
      winners.set(relayUrl, { index, at: now() });
    },
    networkChanged() {
      winners.clear();
    },
    fellBack() {
      fallbacks += 1;
    },
    takeFallbacks() {
      const taken = fallbacks;
      fallbacks = 0;
      return taken;
    },
  };
}

/** The events that say the network may have changed, where the runtime has them (a browser page). */
interface NetworkSignals {
  readonly addEventListener?: (type: "online" | "offline", listener: () => void) => void;
  readonly navigator?: {
    readonly connection?: { readonly addEventListener?: (type: "change", listener: () => void) => void };
  };
}

/** This page's (or process's) memory: it forgets on `online`, `offline` and a `navigator.connection` change. */
export function pageDialMemory(signals: NetworkSignals = globalThis as NetworkSignals): DialMemory {
  const memory = createDialMemory();
  const forget = (): void => memory.networkChanged();
  signals.addEventListener?.("online", forget);
  signals.addEventListener?.("offline", forget);
  signals.navigator?.connection?.addEventListener?.("change", forget);
  return memory;
}
