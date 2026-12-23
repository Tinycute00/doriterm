import { readFile, rename, writeFile } from "node:fs/promises";
import type { VaultPin, VaultPinStore } from "./vault-policy.ts";

const text = (value: unknown): value is string => typeof value === "string" && value !== "";

/** The vault pin in one file under the app's data folder, written whole through a temporary file. */
export function vaultPinFile(path: string): VaultPinStore {
  return {
    async load() {
      const raw = await readFile(path, "utf8").catch((error: unknown) => {
        if (error instanceof Error && Reflect.get(error, "code") === "ENOENT") return undefined;
        throw error;
      });
      if (raw === undefined) return undefined;
      const value: unknown = JSON.parse(raw);
      const mesh: unknown = typeof value === "object" && value !== null ? Reflect.get(value, "mesh") : undefined;
      const self: unknown = typeof value === "object" && value !== null ? Reflect.get(value, "self") : undefined;
      if (!text(mesh) || !text(self)) throw new Error(`${path} is not a vault pin`);
      const raw2: unknown = typeof value === "object" && value !== null ? Reflect.get(value, "recipients") : undefined;
      const recipients: Record<string, string> = {};
      if (typeof raw2 === "object" && raw2 !== null)
        for (const [member, recipient] of Object.entries(raw2)) if (text(recipient)) recipients[member] = recipient;
      return { mesh, self, recipients };
    },
    async save(pin: VaultPin) {
      await writeFile(`${path}.tmp`, JSON.stringify(pin), { mode: 0o600 });
      await rename(`${path}.tmp`, path);
    },
  };
}
