import type { StorageKeeping } from "../storage/keep-storage.ts";
import type { Container } from "../storage/storage-mark.ts";

type StorageVerdict = "kept" | "best-effort" | "safari-tab";

/**
 * What Settings says about this app's storage. A Safari tab on iOS loses its script storage after 7 days without use
 * whatever persist() answered (WebKit's cap exempts only a Home Screen app), so there it says that, not "Kept" (#3249).
 */
export function storageVerdict(
  keeping: StorageKeeping | null,
  container: Container,
  ios: boolean,
): StorageVerdict | null {
  if (ios && container === "tab") return "safari-tab";
  if (keeping === "kept") return "kept";
  return keeping === "best-effort" ? "best-effort" : null;
}
