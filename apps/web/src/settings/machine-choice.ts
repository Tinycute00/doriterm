import type { MemberEntry } from "../connection/mesh-connections.ts";

/** The ordering used by both the machine list and the default invitation machine. */
export function sortedMachines(entries: readonly MemberEntry[]): readonly MemberEntry[] {
  return entries.toSorted(
    (a, b) =>
      Number(b.state.phase === "open") - Number(a.state.phase === "open") ||
      a.target.hostName.localeCompare(b.target.hostName) ||
      a.target.hostId.localeCompare(b.target.hostId),
  );
}

/** A carried session can keep an existing invite, but cannot start one. */
export function onlineInviters(entries: readonly MemberEntry[], held?: string) {
  return sortedMachines(entries).filter(
    ({ state, target }) => state.phase === "open" && (state.resuming !== true || target.hostId === held),
  );
}

export function inviteSelection(entries: readonly MemberEntry[], chosen: string | undefined, open: boolean) {
  const choices = onlineInviters(entries, open ? chosen : undefined);
  const selected = choices.find((entry) => entry.target.hostId === chosen) ?? choices[0];
  return { choices, selected };
}
