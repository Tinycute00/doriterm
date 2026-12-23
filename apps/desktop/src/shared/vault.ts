/** Renderer to main: the mesh vault keyholder, whose keys stay in the main process behind the OS key store. */
export const VaultChannel = {
  keyholder: "doriface:vault-keyholder",
  /** Renderer to main: the mesh records and vault document main checks before it wraps a tier key to anyone (#2828). */
  context: "doriface:vault-context",
} as const;
