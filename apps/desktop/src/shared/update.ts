/** The desktop app's update channel and what its updater is doing, as the main process tells the page (#1969). */

export const UPDATE_CHANNELS = ["stable", "beta"] as const;
export type UpdateChannel = (typeof UPDATE_CHANNELS)[number];

export const isUpdateChannel = (value: unknown): value is UpdateChannel =>
  UPDATE_CHANNELS.some((channel) => channel === value);

/** Why an update did not arrive, each with its own line in Settings rather than only a log entry. */
export type UpdateFailure = "check" | "download" | "stalled" | "below-floor";

export type UpdateStatus =
  | { readonly state: "idle" }
  | { readonly state: "checking" }
  | { readonly state: "current" }
  | { readonly state: "downloading"; readonly version: string; readonly percent: number }
  | { readonly state: "ready"; readonly version: string }
  | { readonly state: "failed"; readonly reason: UpdateFailure; readonly message: string };

/**
 * A step of a staged update the page shows as a toast: it is ready (and installs on its own after time away, or on the
 * next quit), the app restarts into it in `seconds` unless someone comes back, someone came back first, or the last
 * launch's automatic install did or did not take.
 */
export type UpdateNotice =
  | { readonly kind: "ready"; readonly version: string; readonly automatic: boolean }
  | { readonly kind: "restarting"; readonly version: string; readonly seconds: number }
  | { readonly kind: "postponed"; readonly version: string }
  | { readonly kind: "installed"; readonly version: string }
  | { readonly kind: "not-installed"; readonly version: string };

export function isUpdateNotice(value: unknown): value is UpdateNotice {
  if (typeof value !== "object" || value === null) return false;
  const field = (name: string): unknown => Reflect.get(value, name);
  if (typeof field("version") !== "string") return false;
  switch (field("kind")) {
    case "ready":
      return typeof field("automatic") === "boolean";
    case "restarting":
      return typeof field("seconds") === "number";
    case "postponed":
    case "installed":
    case "not-installed":
      return true;
    default:
      return false;
  }
}

const STATES = new Set(["idle", "checking", "current", "downloading", "ready", "failed"]);
const REASONS = new Set(["check", "download", "stalled", "below-floor"]);

export function isUpdateStatus(value: unknown): value is UpdateStatus {
  if (typeof value !== "object" || value === null) return false;
  const field = (name: string): unknown => Reflect.get(value, name);
  const state = field("state");
  if (typeof state !== "string" || !STATES.has(state)) return false;
  if (state === "downloading") return typeof field("version") === "string" && typeof field("percent") === "number";
  if (state === "ready") return typeof field("version") === "string";
  if (state === "failed") return REASONS.has(String(field("reason"))) && typeof field("message") === "string";
  return true;
}
