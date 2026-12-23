import type { KeyBarSettings } from "../keybar/settings.ts";

/**
 * Places the visible keys in the order given, into the slots they already occupy. A key this host hides keeps its slot, so
 * a move never depends on the drawn list and the stored list agreeing: on a host without a Command key the stored list
 * still holds `cmd`, and a plain index would move a key one place too far.
 */
export function inVisibleOrder(
  current: KeyBarSettings,
  ordered: readonly string[],
  drawnFrom: readonly string[],
): KeyBarSettings {
  // A queued edit may already have changed the list. Only reuse a complete permutation of the same snapshot.
  if (current.keys === drawnFrom && ordered.length === drawnFrom.length) return { ...current, keys: ordered };
  const keys = [...current.keys];
  const visible = new Set(ordered);
  // Do not reinsert a key removed while this reorder waited for the previous store write.
  const stored = current.keys === drawnFrom ? null : new Set(current.keys);
  const surviving = stored === null ? ordered : ordered.filter((id) => stored.has(id));
  let next = 0;
  for (let at = 0; at < keys.length && next < surviving.length; at += 1) {
    const id = keys[at] ?? "";
    if (visible.has(id)) {
      keys[at] = surviving[next] ?? id;
      next += 1;
    }
  }
  return { ...current, keys };
}
