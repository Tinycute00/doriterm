// The phone terminal's key bar (#3459 A3): sliding its row of keys sideways, and tapping keys that send to the shell.
import { inOrder } from "../bench/in-order.ts";
import { atRest } from "../e2e/at-rest.ts";
import { endOwnTerminals } from "../e2e/own-terminals.ts";
import { key, keysBar, openPhoneTerminal } from "../e2e/phone-key-bar.ts";
import { fling, markScroller } from "./gestures.ts";
import { measure } from "./measure.ts";
import { test } from "./phone-test.ts";

endOwnTerminals();

test("keybar-hscroll", async ({ page }) => {
  await openPhoneTerminal(page, 393);
  await markScroller(keysBar(page), "x");
  await measure(page, "keybar-hscroll", () => fling(page, { px: 400, frames: 30, flings: 4 }));
});

test("keybar-taps", async ({ page }) => {
  await openPhoneTerminal(page, 393);
  await measure(page, "keybar-taps", async () => {
    await inOrder(["Tab", "Escape", "Vertical bar", "Tilde", "Control C", "Return"], (name) => key(page, name).click());
    await atRest(page);
  });
});
