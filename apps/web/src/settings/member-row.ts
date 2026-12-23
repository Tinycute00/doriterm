import type { MemberEntry } from "../connection/mesh-connections.ts";

export function memberProblem(phase: MemberEntry["state"]["phase"]): boolean {
  return phase === "failed" || phase === "host-failed";
}

/**
 * Whether the list is shown, how many rows it has and how many read connected, decided away from React so the rule can
 * be tested: every member this app holds a session to keeps its own row, one member dropping says so in that row instead
 * of taking the list with it, and a single machine is no list at all (#1296, #942 stage 6).
 */
interface MembersSummary {
  readonly listed: boolean;
  readonly total: number;
  readonly open: number;
}

export function summarizeMembers(entries: readonly MemberEntry[]): MembersSummary {
  return {
    listed: entries.length >= 2,
    total: entries.length,
    open: entries.filter((entry) => entry.state.phase === "open").length,
  };
}

/**
 * What a member's row offers (#1296): a machine in trouble offers Retry, which is what brings it back; any other machine
 * than the one this app is attached to offers Switch to this machine; the attached one offers nothing. Decided away from
 * React so the rule the row renders is the rule the tests pin.
 */
export function rowAction(
  hostId: string,
  phase: MemberEntry["state"]["phase"],
  selectedHostId: string,
): "retry" | "switch" | null {
  if (memberProblem(phase)) return "retry";
  return hostId === selectedHostId ? null : "switch";
}
