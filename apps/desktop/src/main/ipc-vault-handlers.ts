import { assertAppFrame } from "./app-frame.ts";
import type { IpcSender } from "./ipc-handlers.ts";
import type { VaultPolicy } from "./vault-policy.ts";

export interface VaultDeps {
  readonly origin: string;
  /**
   * The keyholder's served side (`serveKeyholder` over this computer's vault key), opened once per launch on first use;
   * a rejection (no key store, a foreign key file) reaches the page as an error.
   */
  readonly serve: () => Promise<(request: unknown) => Promise<unknown>>;
  /** Who may receive a wrap of a tier key this process holds (#2828). */
  readonly policy: VaultPolicy;
}

export interface VaultHandlers {
  keyholder(event: IpcSender, request: unknown): Promise<unknown>;
  /** The page's mesh records and vault document, checked by `policy` before any wrap. */
  context(event: IpcSender, input: unknown): Promise<void>;
}

const opOf = (request: unknown): unknown =>
  typeof request === "object" && request !== null ? Reflect.get(request, "op") : undefined;

/**
 * The vault keyholder for the app's own page only. The page asks it to open, seal and wrap with tier keys this process
 * holds; no answer carries key bytes, and a wrap goes only to a recipient `policy` vouches for, so script in the app
 * origin cannot have a tier key sealed to a key of its own.
 */
export function vaultHandlers(deps: VaultDeps): VaultHandlers {
  return {
    async keyholder(event, request) {
      assertAppFrame(event, deps.origin);
      if (opOf(request) === "wrap") deps.policy.allowWrap(String(Reflect.get(Object(request), "recipient")));
      return (await deps.serve())(request);
    },
    async context(event, input) {
      assertAppFrame(event, deps.origin);
      await deps.policy.context(input);
    },
  };
}
