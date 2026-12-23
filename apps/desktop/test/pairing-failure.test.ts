import { expect, test } from "bun:test";
import { pairingDetails } from "../e2e/pairing-failure.ts";

test("pairing evidence keeps the exception and frame but strips invite data and browser identifiers", () => {
  const details = pairingDetails(
    [
      "TypeError: load failed https://app.example/pair?traffic=test#p=private",
      "    at join (https://app.example/assets/invite.js:34:3)",
      "Route: /pair#key=private",
      "Browser: sample browser",
      "A".repeat(46),
    ].join("\n"),
  );
  expect(details).toContain("TypeError: load failed");
  expect(details).toContain("invite.js:34:3");
  expect(details).not.toContain("private");
  expect(details).not.toContain("traffic");
  expect(details).not.toContain("sample browser");
  expect(details).not.toContain("A".repeat(32));
});
