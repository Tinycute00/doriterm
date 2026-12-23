import { describe, expect, test } from "bun:test";
import { recipientFingerprint } from "@doriface/vault";
import { keyChangeDialog, USE_NEW_KEY } from "../src/main/key-change-dialog.ts";

const change = { member: "member-sign-pub", name: "phone", from: "age1oldrecipient", to: "age1newrecipient" };

describe("main's dialog for a changed vault key (#2828)", () => {
  test("the focused default and Escape/close both keep the old key; only the explicit button adopts the new one", () => {
    const options = keyChangeDialog(change);
    const keep = options.buttons?.[options.defaultId ?? -1];
    expect(keep).toBe("Keep the old key");
    // Electron answers `cancelId` when the box is dismissed with Escape or closed.
    expect(options.cancelId).toBe(options.defaultId);
    expect(options.defaultId).not.toBe(USE_NEW_KEY);
    expect(options.buttons?.[USE_NEW_KEY]).toBe("Use the new key");
  });

  test("it names the member and shows the shared fingerprints of the old and new recipient", () => {
    const { message, detail } = keyChangeDialog(change);
    expect(message).toContain("phone");
    expect(detail).toContain(`Old key ${recipientFingerprint(change.from)}`);
    expect(detail).toContain(`New key ${recipientFingerprint(change.to)}`);
  });
});
