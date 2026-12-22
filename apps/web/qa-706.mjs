import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { _android } from "@playwright/test";
const OUT = process.env.OUT;
const PKG = "dev.omo.doriface";
// A frozen device answers nothing: each call ends after a minute, so the run says so instead of waiting for its limit.
const adb = (...a) => execFileSync("adb", a, { encoding: "utf8", maxBuffer: 1 << 26, timeout: 60_000 });
/** Runs the steps one after another. */
const inTurn = (items, run) => items.reduce((before, item) => before.then(() => run(item)), Promise.resolve());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const say = (name, value) => {
  results.push({ name, value });
  console.log("RESULT", name, JSON.stringify(value));
};
const attempt = async (name, run) => {
  try {
    await run();
    return true;
  } catch (e) {
    say(name + " ERROR", String(e).slice(0, 600));
    return false;
  }
};
const [device] = await _android.devices();
const settings = {
  mode: "loopback",
  relayUrl: "wss://relay-doriface.omo.dev",
  directUrl: "",
  hostId: "",
  loopbackUrl: "ws://127.0.0.1:7766/v1/hc",
  token: process.env.DORIFACE_HOST_TOKEN,
};
let page;
const heard = [];
/** Starts the app afresh, so a page of an earlier process is never the one measured. */
const launch = async () => {
  adb("shell", "am", "force-stop", PKG);
  await sleep(3000);
  adb("logcat", "-c");
  adb("shell", "am", "start", "-W", "-n", PKG + "/.MainActivity");
  await sleep(4000);
  page = await (await device.webView({ pkg: PKG })).page();
  page.on("console", (m) => heard.push(m.type() + ": " + m.text().slice(0, 300)));
  page.on("pageerror", (e) => heard.push("pageerror: " + String(e).slice(0, 300)));
  await page.waitForLoadState();
};
/** What the screen says and what went wrong behind it, in text. */
const explain = async (name) => {
  say(name + " heard", heard.splice(0).slice(-25));
  const log = adb("logcat", "-d", "-v", "brief").split("\n");
  say(
    name + " logcat",
    log.filter((l) => /chromium|Capacitor|AndroidRuntime|WebViewFactory|lowmemorykiller|has died/.test(l)).slice(-25),
  );
  await attempt(name + " body", async () => {
    say(name + " body", await page.evaluate(() => [location.href, document.body.innerText.slice(0, 700)]));
  });
};
/** Touches the middle of an element through the system, as a finger does. */
const tap = async (locator) => {
  await locator.scrollIntoViewIfNeeded({ timeout: 8000 });
  await sleep(300);
  const box = await locator.boundingBox({ timeout: 8000 });
  adb("shell", "uiautomator", "dump", "/sdcard/ui.xml");
  const view = /class="android\.webkit\.WebView"[^>]*?bounds="\[(\d+),(\d+)\]/.exec(
    adb("shell", "cat", "/sdcard/ui.xml"),
  );
  if (box === null || view === null) throw new Error("nothing to tap: " + JSON.stringify({ box, view: view?.[0] }));
  const dpr = await page.evaluate(() => devicePixelRatio);
  const at = (start, from, size) => String(Math.round(Number(start) + (from + size / 2) * dpr));
  adb("shell", "input", "tap", at(view[1], box.x, box.width), at(view[2], box.y, box.height));
};
const shot = (name) =>
  writeFileSync(
    OUT + "/" + name + ".png",
    execFileSync("adb", ["exec-out", "screencap", "-p"], { maxBuffer: 1 << 28 }),
  );
/** The keyboard's top edge in device pixels, from the window manager; null while it is hidden. */
const ime = () => {
  const d = adb("shell", "dumpsys", "window");
  const m = [...d.matchAll(/type=ime[^\n]*?frame=\[(\d+),(\d+)\]\[(\d+),(\d+)\][^\n]*?visible=(true|false)/g)].at(-1);
  return m ? { top: +m[2], bottom: +m[4], visible: m[5] === "true" } : null;
};
const layout = () =>
  page.evaluate(() => {
    const [terminal, bar] = ["[data-terminal]", '[role="toolbar"][aria-label="Terminal keys"]'].map((selector) => {
      const r = document.querySelector(selector)?.getBoundingClientRect();
      return r === undefined ? null : [r.top, r.bottom, r.left, r.right].map(Math.round);
    });
    const css = getComputedStyle(document.documentElement);
    return {
      dpr: devicePixelRatio,
      screen: [screen.width, screen.height],
      inner: [innerWidth, innerHeight],
      client: document.documentElement.clientHeight,
      visual: visualViewport && { h: Math.round(visualViewport.height), top: Math.round(visualViewport.offsetTop) },
      terminal,
      bar,
      rows: document.querySelectorAll("[data-terminal] .term-row:not(.term-scrollback-row)").length,
      injected: ["top", "bottom", "left", "right"].map((s) => css.getPropertyValue("--safe-area-inset-" + s)),
      env: ["top", "bottom", "left", "right"].map((s) => {
        const d = document.createElement("div");
        d.style.cssText = "position:fixed;height:env(safe-area-inset-" + s + ")";
        document.body.append(d);
        const h = getComputedStyle(d).height;
        d.remove();
        return h;
      }),
    };
  });
const measure = async (name) => {
  await sleep(1500);
  say(name, { ...(await layout()), ime: ime() });
  shot(name);
};
const focus = () =>
  page.evaluate(() => [document.activeElement?.tagName, document.activeElement?.closest("[data-terminal]") !== null]);
const text = () => page.evaluate(() => document.querySelector("[data-terminal]")?.innerText ?? "");
await inTurn(["dark", "light"], async (theme) => {
  adb("shell", "cmd", "uimode", "night", theme === "dark" ? "yes" : "no");
  await launch();
  say(theme + " userAgent", await page.evaluate(() => navigator.userAgent));
  await page.evaluate(
    ([v, mode]) => {
      localStorage.setItem(
        "doriface.telemetry.preferences.v1",
        JSON.stringify({ consent: "declined", analyticsEnabled: false, crashReportingEnabled: false }),
      );
      localStorage.setItem("doriface.connection", v);
      localStorage.setItem("doriface.appearance", JSON.stringify({ mode }));
    },
    [JSON.stringify(settings), theme],
  );
  await page.reload();
  let opened = false;
  await attempt(theme + " open", async () => {
    const back = page.getByRole("button", { name: "Back to agents", exact: true });
    const agents = page.getByRole("heading", { name: "Agents" });
    await agents.or(back).first().waitFor({ timeout: 60000 });
    say(
      theme + " start errors",
      heard.filter((line) => line.startsWith("pageerror")),
    );
    if (await back.isVisible()) await tap(back);
    await agents.waitFor({ timeout: 30000 });
    await tap(page.getByRole("banner").getByRole("button", { name: "New tab" }));
    await page.locator("[data-terminal]").waitFor({ timeout: 30000 });
    await page.getByRole("button", { name: "Show keyboard", exact: true }).waitFor({ timeout: 30000 });
    await sleep(3000);
    opened = true;
  });
  if (!opened) {
    await explain(theme);
    shot(theme + "-stuck");
    return;
  }
  await measure(theme + "-portrait-closed");
  await attempt(theme + " keyboard", async () => {
    await tap(page.getByRole("button", { name: "Show keyboard", exact: true }));
    await sleep(2500);
  });
  await measure(theme + "-portrait-open");
  if (theme === "dark" && process.env.KEYS !== "0") {
    const names = await page
      .locator('[role="toolbar"][aria-label="Terminal keys"] button')
      .evaluateAll((b) => b.map((x) => x.getAttribute("aria-label") ?? x.textContent));
    say("row buttons", names);
    await attempt("type", async () => {
      adb("shell", "input", "text", "cat%s-vt");
      adb("shell", "input", "keyevent", "66");
      await sleep(1500);
    });
    const measured = await attempt("keys", async () => {
      const row = ["Escape", "Tab", "Arrow keys", "Up arrow", "Left arrow", "Right arrow", "Down arrow", "Control C"];
      await inTurn(row, async (name) => {
        const before = await text();
        await attempt("row " + name, async () => {
          await tap(page.getByRole("button", { name, exact: true }).first());
          await sleep(900);
        });
        say("row " + name, {
          before: before.trim().slice(-60),
          after: (await text()).trim().slice(-60),
          focus: await focus(),
        });
      });
      adb("shell", "input", "text", "cat%s-vt");
      adb("shell", "input", "keyevent", "66");
      await sleep(1000);
      // Escape then Tab is the terminal's own way out for keyboard users, so Tab is not measured right after Escape here.
      // `cat -vt` prints a Tab as ^I once Return ends its line.
      const hardware = [
        ["Tab", "61"],
        ["Return", "66"],
        ["Up", "19"],
        ["Down", "20"],
        ["Left", "21"],
        ["Right", "22"],
        ["Escape", "111"],
      ];
      await inTurn(hardware, async ([name, code]) => {
        const before = await text();
        adb("shell", "input", "keyevent", code);
        await sleep(900);
        say("hardware " + name, {
          before: before.trim().slice(-60),
          after: (await text()).trim().slice(-60),
          focus: await focus(),
        });
      });
      const before = await text();
      await attempt("hardware ^C", async () => {
        adb("shell", "input", "keycombination", "113", "31");
        await sleep(1200);
      });
      say("hardware ^C", {
        before: before.trim().slice(-60),
        after: (await text()).trim().slice(-60),
        focus: await focus(),
      });
      adb("shell", "input", "keyevent", "111");
      adb("shell", "input", "keyevent", "61");
      await sleep(900);
      say("hardware Escape then Tab, which leaves the terminal on purpose", { focus: await focus() });
    });
    if (!measured) {
      await explain("keys");
      return;
    }
  }
  adb("shell", "settings", "put", "system", "accelerometer_rotation", "0");
  adb("shell", "settings", "put", "system", "user_rotation", "1");
  await sleep(3000);
  await measure(theme + "-landscape-rotated");
  await inTurn(["Show keyboard", "Hide keyboard"], async (name) => {
    const button = page.getByRole("button", { name, exact: true });
    if (!(await button.isVisible())) return say(theme + " landscape", name + " is not shown");
    await attempt(theme + " landscape " + name, async () => {
      await tap(button);
      await sleep(2500);
    });
    await measure(theme + "-landscape-after-" + name.split(" ")[0].toLowerCase());
  });
  adb("shell", "settings", "put", "system", "user_rotation", "0");
  await sleep(2500);
});
writeFileSync(OUT + "/results.json", JSON.stringify(results, null, 1));
await device.close();
if (results.some(({ name }) => name.endsWith("ERROR"))) process.exitCode = 1;
