import { recipientFingerprint } from "@doriface/vault";
import type { MessageBoxOptions } from "electron";
import type { KeyChange } from "./vault-policy.ts";

export const USE_NEW_KEY = 0;
const KEEP_OLD_KEY = 1;

/**
 * Main's dialog for a member's changed vault key (#2828). The focused default and the cancel answer (Escape, closing the
 * window) are both "Keep the old key", so only a deliberate click adopts the new one. The fingerprints are the shared
 * `recipientFingerprint`, so the owner can compare them with what any other device of the mesh shows.
 */
export function keyChangeDialog(change: KeyChange): MessageBoxOptions {
  const buttons = ["Use the new key", "Keep the old key"];
  return {
    type: "warning",
    buttons,
    defaultId: KEEP_OLD_KEY,
    cancelId: KEEP_OLD_KEY,
    noLink: true,
    message: `${change.name}'s vault key changed`,
    detail: [
      `Old key ${recipientFingerprint(change.from)}`,
      `New key ${recipientFingerprint(change.to)}`,
      "",
      `Use the new key only if ${change.name} told you they set up a new device or reset their vault. Until then this computer keeps sealing to the old key. If you are unsure, revoke ${change.name} and add them again.`,
    ].join("\n"),
  };
}
