import { _electron as electron, expect, test } from "@playwright/test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scratchHcSession } from "./hc-session.ts";
import { launchOptions, packagedExecutable, pressNewTab } from "./launch.ts";

// Only a packaged window can actually show: e2e/hide-windows.cjs disables show and focus in a checkout.
if (packagedExecutable !== undefined) {
  test("Dock activation restores a hidden terminal at its final line on the first frame (#4337)", async () => {
    const hc = scratchHcSession();
    const home = mkdtempSync(join(tmpdir(), "dd-restore-"));
    const profile = join(home, "profile");
    const env = { ...hc.env, SHELL: "/bin/sh", HOME: home, PS1: "$ ", ENV: "" };
    try {
      const app = await electron.launch(
        await launchOptions([`--user-data-dir=${profile}`], {
          env: {
            ...Object.fromEntries(
              Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined),
            ),
            ...env,
          },
        }),
      );
      try {
        const page = await app.firstWindow();
        await page.getByRole("button", { name: "Use this computer" }).click();
        await page.evaluate(() => Reflect.set(window, "__dorifaceTerminalScreens", {}));
        await pressNewTab(page, { timeout: 30_000 });
        const terminal = page.locator('[data-focused="true"] [data-terminal]');
        await expect(terminal).toContainText("$", { timeout: 20_000 });
        await terminal.getByRole("textbox").focus();
        // An OSC title travels behind the output on the same connection, independently of rendering.
        await page.keyboard.type(
          "while [ ! -f \"$HOME/go\" ]; do sleep 0.05; done; for i in $(seq 1 4000); do echo line-$i; done; printf '\\033]2;restore-done\\007'",
        );
        await page.keyboard.press("Enter");
        await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.hide());
        expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isVisible())).toBe(false);
        // Playwright's focus emulation keeps the document visible even when Electron hides the window.
        // Supply the missing document event, as the web resume tests do.
        await page.evaluate(() => {
          if (document.visibilityState === "hidden") return;
          Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
          document.dispatchEvent(new Event("visibilitychange"));
        });
        writeFileSync(join(home, "go"), "");
        await expect(terminal).toHaveAttribute("aria-label", "restore-done output", { timeout: 20_000 });
        // A ResizeObserver runs after animation frames but before paint. Sample the first visible layout.
        await terminal.evaluate((element) => {
          const shown = (): void => {
            if (document.visibilityState !== "visible") return;
            document.removeEventListener("visibilitychange", shown);
            const frame = new ResizeObserver(() => {
              frame.disconnect();
              // WebGL mirrors text to the DOM later. Read its last drawn grid, as prediction-frames does.
              const screens = Reflect.get(window, "__dorifaceTerminalScreens") as Record<string, () => string>;
              const address = element.getAttribute("data-terminal") ?? "";
              const gpu = element.querySelector("canvas.term-gpu-canvas:not([hidden])") !== null;
              const rows = element.querySelectorAll(".term-grid .term-row:not(.term-scrollback-row)");
              const text = gpu ? screens[address]?.() : Array.from(rows, (row) => row.textContent).join("\n");
              Reflect.set(window, "firstRestore", { gpu, final: text?.includes("line-4000") === true });
            });
            frame.observe(element);
          };
          document.addEventListener("visibilitychange", shown);
        });
        await app.evaluate(({ app: desktop }) => desktop.emit("activate"));
        expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isVisible())).toBe(true);
        await page.evaluate(() => {
          if (!Object.hasOwn(document, "visibilityState")) return;
          Reflect.deleteProperty(document, "visibilityState");
          document.dispatchEvent(new Event("visibilitychange"));
        });
        await expect
          .poll(() => page.evaluate(() => Reflect.get(window, "firstRestore")))
          .toMatchObject({ final: true });
        await expect(terminal).toContainText("line-4000");
      } finally {
        await app.close();
      }
    } finally {
      await hc.dispose();
      rmSync(home, { recursive: true, force: true });
    }
  });
}
