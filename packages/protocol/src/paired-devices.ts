import { listOf, objectOf, readString, when } from "./mesh-status-guards.ts";

/**
 * The document each host writes on its own core with the devices paired to it (#2002): what Settings lists on any
 * client of the host, whichever transport it came over, not only the desktop app on its loopback. Read-only: pairing
 * a device and revoking one stay with the computer itself (its app or its terminal). Any client can overwrite a herdr
 * document, so a reader shows it and decides nothing on it.
 */
export const PAIRED_DEVICES_DOC = "doriface-devices";

export type PairedDeviceEntry = {
  readonly name: string;
  /** The short id a person reads on the other device. */
  readonly id: string;
  readonly pairedAt: string;
};

export type PairedDevicesDoc = {
  readonly v: 1;
  /** The hostId of the host that wrote it. */
  readonly self: string;
  readonly devices: readonly PairedDeviceEntry[];
};

const readPairedDevicesDoc = objectOf<PairedDevicesDoc>({
  v: when((value): value is 1 => value === 1),
  self: readString,
  devices: listOf(objectOf<PairedDeviceEntry>({ name: readString, id: readString, pairedAt: readString })),
});

/** The document in its form, or undefined for none, another version, or another form. */
export function parsePairedDevicesDoc(value: unknown): PairedDevicesDoc | undefined {
  return readPairedDevicesDoc(value);
}
