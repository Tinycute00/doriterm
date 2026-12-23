export type AgentStatus = "working" | "blocked" | "done" | "idle" | "unknown";

/**
 * The one order of the states, most urgent first, wherever agents are listed, sorted or summed up: Needs you, Done,
 * Working, Idle, then an unreachable machine's (#3020). Done comes right after Needs you because it is attention, not
 * history: a finish this screen has not looked at yet (#611).
 */
export const STATUS_ORDER: readonly AgentStatus[] = ["blocked", "done", "working", "idle", "unknown"];

/** A state's place in STATUS_ORDER: lower is more urgent. */
export const statusRank = (status: AgentStatus): number => STATUS_ORDER.indexOf(status);

export const STATUS_LABEL: Readonly<Record<AgentStatus, string>> = {
  working: "Working",
  blocked: "Needs you",
  done: "Done",
  idle: "Idle",
  unknown: "Unknown",
};
