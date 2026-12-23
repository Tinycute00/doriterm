import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { recipientFingerprint } from "./pins.ts";

describe("recipientFingerprint (#2828)", () => {
  test("is SHA-256 over the exact recipient string: the first 16 hex chars in groups of four", () => {
    const recipient = "age1qyqszqgpqyqszqgpqyqszqgpqyqszqgpqyqszqgpqyqszqgpqyqs3290gq";
    const hex = createHash("sha256").update(recipient, "utf8").digest("hex").slice(0, 16);
    expect(recipientFingerprint(recipient)).toBe(hex.match(/.{4}/g)?.join(" ") ?? "");
  });

  test("one changed character gives another fingerprint; the same string always the same one", () => {
    expect(recipientFingerprint("age1abc")).toBe(recipientFingerprint("age1abc"));
    expect(recipientFingerprint("age1abc")).not.toBe(recipientFingerprint("age1abd"));
  });
});
