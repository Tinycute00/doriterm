import { HcInstallError, type HcInstalled } from "@doriface/host/hc-install";
import { Channel, type HcInstallAnswer } from "../shared/bridge.ts";

/** Installs herdr-core for `page`: sends it each phase, then null, and answers the installed hc or why there is none. */
export async function installHcFor(
  page: { send(channel: string, ...args: unknown[]): void },
  install: (onPhase: (phase: string) => void) => Promise<HcInstalled>,
): Promise<HcInstallAnswer> {
  try {
    const installed = await install((phase) => page.send(Channel.hcInstallPhase, phase));
    return { installed: { version: installed.version, path: installed.path } };
  } catch (error) {
    if (error instanceof HcInstallError) return { failed: { phase: error.phase, message: error.message } };
    throw error;
  } finally {
    page.send(Channel.hcInstallPhase, null);
  }
}
