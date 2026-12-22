import { recipientPins } from "./pins.ts";
import { base64urlEncode, generateX25519, rawStaticKey } from "@doriface/crypto";
import { ed25519 } from "@noble/curves/ed25519.js";
import { RevisionLedger } from "typevault/core";
import {
  type DeviceKey,
  type HolderMemory,
  holderMemory,
  type MemberSigner,
  type StrangerMemory,
  strangerMemory,
  type VaultContext,
} from "./context.ts";
import { deviceKeyOf, KEM_SEED_BYTES } from "./device-key.ts";
import { type Keyholder, localKeyholder } from "./keyholder.ts";

export const MESH = "mesh-test";
export const NOW = "2026-11-24T00:00:00.000Z";

const isKeyPair = (value: CryptoKey | CryptoKeyPair): value is CryptoKeyPair => "privateKey" in value;

export interface TestDevice {
  readonly signPub: string;
  readonly signer: MemberSigner;
  readonly deviceKey: DeviceKey;
  readonly key: Keyholder;
  readonly ledger: RevisionLedger;
  readonly memory: HolderMemory;
  readonly strangers: StrangerMemory;
  readonly pins: ReturnType<typeof recipientPins>;
}

/** A member device: an Ed25519 mesh signing key and a non-extractable WebCrypto X25519 vault key, as a browser holds. */
export async function testDevice(): Promise<TestDevice> {
  const secret = ed25519.utils.randomSecretKey();
  const signPub = base64urlEncode(ed25519.getPublicKey(secret));
  const pair = await crypto.subtle.generateKey({ name: "X25519" }, false, ["deriveBits"]);
  if (!isKeyPair(pair)) throw new Error("X25519 generateKey returned a single key");
  const deviceKey = await deviceKeyOf({
    identity: pair.privateKey,
    x25519: rawStaticKey(generateX25519()),
    kemSeed: crypto.getRandomValues(new Uint8Array(KEM_SEED_BYTES)),
    protection: "non-extractable",
  });
  return {
    signPub,
    signer: { signPub, sign: async (message) => ed25519.sign(message, secret) },
    deviceKey,
    key: localKeyholder(deviceKey),
    ledger: new RevisionLedger(),
    memory: holderMemory(),
    strangers: strangerMemory(),
    pins: recipientPins(),
  };
}

export const contextOf = (device: TestDevice, members: readonly TestDevice[]): VaultContext => ({
  mesh: MESH,
  members: new Set(members.map((member) => member.signPub)),
  self: device.signer,
  key: device.key,
  ledger: device.ledger,
  memory: device.memory,
  strangers: device.strangers,
  pins: device.pins,
  removed: new Set(),
  now: () => NOW,
});
