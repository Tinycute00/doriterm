import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { base64urlDecode, base64urlEncode, ed25519FromSecret } from "@doriface/crypto";

/**
 * The public half of this computer's host signing key, read from the host's own state folder (the file the host
 * creates, mode 0600, same user). Undefined when no host has made one here. The file is only read, never created or
 * changed, and the secret half is dropped as soon as the public half is derived.
 */
export async function localHostSignPub(stateDir: string): Promise<string | undefined> {
  const raw = await readFile(join(stateDir, "host-keys.json"), "utf8").catch((error: unknown) => {
    if (error instanceof Error && Reflect.get(error, "code") === "ENOENT") return undefined;
    throw error;
  });
  if (raw === undefined) return undefined;
  const value: unknown = JSON.parse(raw);
  const secret: unknown = typeof value === "object" && value !== null ? Reflect.get(value, "signSecret") : undefined;
  if (typeof secret !== "string") throw new Error("host-keys.json has no signing key");
  return base64urlEncode(ed25519FromSecret(base64urlDecode(secret)).publicKey);
}
