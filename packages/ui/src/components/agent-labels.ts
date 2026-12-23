import type { AgentFoldProps } from "./agent-fold.tsx";

/** The todo progress in words, for the label and the tooltip. */
export const todoLabel = (todo: { readonly done: number; readonly total: number }): string =>
  `${todo.done} of ${todo.total} tasks done`;

export const childSessions = (count: number): string => `${count} ${count === 1 ? "child session" : "child sessions"}`;

/** Both fold styles announce the hidden count and any blocked child sessions. */
export function agentFoldLabel({ name, folded, count, blocked, labeled, disabled }: AgentFoldProps): string {
  const needs = blocked > 0 && folded ? `, ${blocked} ${blocked === 1 ? "needs you" : "need you"}` : "";
  const sessions = childSessions(count);
  const base = labeled
    ? `${sessions}, ${folded ? "collapsed" : "expanded"}${needs}`
    : `${folded ? "Show" : "Hide"} ${sessions} of ${name}${needs}`;
  return disabled ? `${base} (unavailable while one of them is open)` : base;
}
