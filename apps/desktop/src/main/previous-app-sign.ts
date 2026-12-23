import { BrowserWindow, type BrowserWindowConstructorOptions } from "electron";

/** What a person reads until the app that a kept version opens has shown its page: on another disk that took 40 s (#5076). */
export const SIGN_PAGE = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>Doriterm</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; height: 100vh; display: grid; place-content: center; text-align: center; font: 13px system-ui; cursor: default; user-select: none; }
  h1 { margin: 0 0 6px; font-size: 15px; font-weight: 600; }
  p { margin: 0; opacity: 0.7; }
</style>
<h1>Opening Doriterm</h1>
<p>If an update was interrupted, Doriterm is put back first.<br>This can take a minute.</p>
</html>`;

/** Closing it would end this version in the middle of its work, so it has no close button; it goes with the version. */
export const signOptions: BrowserWindowConstructorOptions = {
  title: "Doriterm",
  width: 400,
  height: 150,
  useContentSize: true,
  show: false,
  resizable: false,
  minimizable: false,
  maximizable: false,
  fullscreenable: false,
  closable: false,
  webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false },
};

/** How long the work waits for the sign: a page that does not draw must not keep the app from coming back. */
const DRAWN_MS = 3_000;

/** Shows the sign and resolves once it is on the screen: the steps after it hold this process up while they work. */
export async function showSign(): Promise<void> {
  const window = new BrowserWindow(signOptions);
  const drawn = new Promise<void>((resolve) => window.once("ready-to-show", () => resolve()));
  void window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(SIGN_PAGE)}`).catch((error: unknown) => {
    console.error(`previous version: its sign could not be drawn: ${String(error)}`);
  });
  await Promise.race([drawn, new Promise((resolve) => setTimeout(resolve, DRAWN_MS))]);
  window.show();
}
