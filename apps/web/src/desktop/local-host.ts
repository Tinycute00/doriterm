import type { ConnectionSettings } from "../connection/settings.ts";
import { pairAndOpen, type PairedConnections } from "../pair/handshake.ts";
import { deviceName } from "../pair/device-name.ts";
import { parsePairingFragment } from "../pair/fragment.ts";
import { type DesktopBridge, HostStartError, type HostStartFailure } from "./bridge.ts";

interface SettingsTarget extends PairedConnections {
  readonly settings: ConnectionSettings;
  update(settings: ConnectionSettings): void;
  start(): void;
  restoring(): void;
  hostStartFailed(failure: HostStartFailure): void;
}

/** Pairs this app with a host by its device-offer link; the real one runs the relay handshake (`pairAndOpen`). */
export type PairRunningHost = (link: string, target: PairedConnections) => Promise<void>;

/**
 * Pairs this app as a device of the host already running on this computer (#2805, LEAD ruling C): the connection then
 * reaches it over the relay like any paired device, listed on that host and revocable there.
 */
export const pairRunningHost: PairRunningHost = async (link, target) => {
  const parsed = parsePairingFragment(new URL(link).hash);
  if (!parsed.ok) throw new HostStartError({ code: "already-running", message: parsed.reason, details: parsed.reason });
  await pairAndOpen(parsed.offer, deviceName(), target);
};

/** Why this computer's host did not start: the shell's typed failure, or any other error as an unknown one. */
export function startFailure(cause: unknown): HostStartFailure {
  if (cause instanceof HostStartError) return cause.failure;
  const message = cause instanceof Error ? cause.message : String(cause);
  return { code: "unknown", message, details: message };
}

/** The device-offer link of a host already running on this computer, when the shell found one. */
const runningOffer = (cause: unknown): string | undefined =>
  cause instanceof HostStartError && cause.failure.code === "already-running" ? cause.failure.offerLink : undefined;

/**
 * Starts this computer's host and points the connection at it; the port and token change per launch. When a host
 * already runs here as a service, the app pairs with it as a device instead of starting a second one (#2805).
 */
export async function startThisComputer(
  bridge: DesktopBridge,
  target: SettingsTarget,
  pair: PairRunningHost = pairRunningHost,
): Promise<void> {
  let endpoint: Awaited<ReturnType<DesktopBridge["startLocalHost"]>>;
  try {
    endpoint = await bridge.startLocalHost();
  } catch (cause) {
    const link = runningOffer(cause);
    if (link === undefined) throw cause;
    return pair(link, target);
  }
  target.update({ ...target.settings, mode: "loopback", loopbackUrl: endpoint.url, token: endpoint.token });
}

/**
 * On boot in the desktop app, a saved loopback connection restarts the local host instead of reusing
 * a stale port. It shows as connecting meanwhile, and a choice the user makes before the host answers wins.
 * A host that does not start shows why; the saved link is never tried in its place. A host already running here as a
 * service is paired with once (#2805); the pairing is saved, so a later boot reaches it over the relay.
 */
export async function bootConnection(
  bridge: DesktopBridge | null,
  target: SettingsTarget,
  pair: PairRunningHost = pairRunningHost,
): Promise<void> {
  if (bridge === null || target.settings.mode !== "loopback") return target.start();
  const saved = target.settings;
  target.restoring();
  try {
    const { url, token } = await bridge.startLocalHost();
    if (target.settings !== saved) return;
    target.update({ ...saved, mode: "loopback", loopbackUrl: url, token });
  } catch (cause) {
    if (target.settings !== saved) return;
    const link = runningOffer(cause);
    if (link === undefined) return target.hostStartFailed(startFailure(cause));
    try {
      await pair(link, target);
    } catch (paired) {
      if (target.settings === saved) target.hostStartFailed(startFailure(paired));
    }
  }
}
