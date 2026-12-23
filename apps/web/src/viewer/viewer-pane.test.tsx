import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HcConnection } from "@doriface/client";
import { ToastProvider } from "@doriface/ui";
// React DOM loads here, before happy-dom is registered, as it does in every other file: it keeps the queueMicrotask and
// setTimeout it finds as it loads, and happy-dom's stop running once this file unregisters it, so a React DOM loaded
// under happy-dom never flushes a render again in any file run after this one in the same process (#4043).
import { createRoot } from "react-dom/client";

let home = "";

beforeAll(() => {
  GlobalRegistrator.register();
  home = mkdtempSync(join(tmpdir(), "viewer-pane-"));
  mkdirSync(join(home, "repo/.git"), { recursive: true });
  mkdirSync(join(home, "repo/docs"), { recursive: true });
  mkdirSync(join(home, "repo/assets"), { recursive: true });
  mkdirSync(join(home, "elsewhere"), { recursive: true });
  writeFileSync(join(home, "repo/assets/inside.png"), "inside-bytes");
  writeFileSync(join(home, "elsewhere/outside.png"), "outside-bytes");
  writeFileSync(
    join(home, "repo/docs/README.md"),
    "# Readme\n\n![inside](../assets/inside.png)\n\n![outside](../../elsewhere/outside.png)\n",
  );
});

afterAll(async () => {
  await new Promise((drained) => setImmediate(drained));
  await GlobalRegistrator.unregister();
  rmSync(home, { recursive: true, force: true });
});

/** A connection whose `machine.exec` runs the argv on this machine, as a core would; it records every reply. */
function localConnection(onImageReads: (count: number) => void) {
  const replies: { argv: readonly string[]; code: number; stdout: string }[] = [];
  const connection = {
    hello: { core: { id: "core" } },
    call: async (method: string, params: { argv: string[] }) => {
      if (method !== "machine.exec") throw new Error(`Unexpected call ${method}`);
      const done = Bun.spawn(params.argv, { env: { ...process.env, HOME: home }, stdout: "pipe", stderr: "pipe" });
      const [stdout, stderr, code] = await Promise.all([
        Bun.readableStreamToBytes(done.stdout),
        Bun.readableStreamToBytes(done.stderr),
        done.exited,
      ]);
      replies.push({ argv: params.argv, code, stdout: new TextDecoder().decode(stdout) });
      onImageReads(replies.filter((reply) => reply.argv.some((arg) => arg.endsWith(".png"))).length);
      return { code, stdout: btoa(String.fromCharCode(...stdout)), stderr: btoa(String.fromCharCode(...stderr)) };
    },
  };
  return { connection: connection as unknown as HcConnection, replies };
}

test("a Markdown file's image outside its project shows as a missing image; one inside it still shows", async () => {
  const { ViewerPane } = await import("./viewer-pane.tsx");
  const { promise: bothRead, resolve } = Promise.withResolvers<void>();
  const { connection, replies } = localConnection((count) => count === 2 && resolve());
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const insideShown = new Promise<void>((shown) => {
    const watch = new MutationObserver(() => {
      if (host.querySelector('img[alt="inside"][src^="blob:"]') === null) return;
      watch.disconnect();
      shown();
    });
    watch.observe(host, { subtree: true, childList: true, attributes: true, attributeFilter: ["src"] });
  });
  root.render(
    <ToastProvider>
      <ViewerPane
        connection={connection}
        kind="text"
        path={join(home, "repo/docs/README.md")}
        on={null}
        control={{ state: null, setState: () => undefined } as never}
      />
    </ToastProvider>,
  );
  await Promise.all([bothRead, insideShown]);
  await new Promise((settled) => setImmediate(settled));
  const image = (alt: string) => host.querySelector(`img[alt="${alt}"]`);
  expect(image("inside")?.getAttribute("src")).toStartWith("blob:");
  expect(image("outside")).not.toBeNull();
  expect(image("outside")?.hasAttribute("src")).toBe(false);
  expect(replies.some((reply) => reply.stdout.includes("outside-bytes"))).toBe(false);
  expect(replies.some((reply) => reply.stdout.includes("inside-bytes"))).toBe(true);
  root.unmount();
});
