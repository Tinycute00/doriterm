import { hostFailure } from "../connection/host-failure.ts";
import type { ConnectionState } from "../connection/store.ts";

export function ResumeReason({ state }: { readonly state: ConnectionState }) {
  if (state.phase !== "open" || !state.resuming || state.resumeFailure === undefined) return null;
  return <span className="block">{hostFailure(state.resumeFailure)}</span>;
}
