import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { McpClients } from "./mcp-section.tsx";
import type { DesktopMcpClient } from "../desktop/mcp-bridge.ts";

beforeAll(() => {
  GlobalRegistrator.register();
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
});

afterAll(async () => {
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
  await GlobalRegistrator.unregister();
});

test("removing another device keeps both sessions and the open details on the same device", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const first = { id: "A", name: "First" };
  const second = { id: "B", name: "Second" };
  const show = (clients: readonly DesktopMcpClient[]) =>
    act(async () => {
      root.render(
        <McpClients
          view={{ kind: "on", clients }}
          busy={false}
          note={null}
          onSwitch={() => {}}
          onConnect={null}
          onDisconnect={() => {}}
        />,
      );
    });
  try {
    await show([first, second, second]);
    const open = host.querySelectorAll("details").item(2);
    open.open = true;
    await show([second, second]);
    const remaining = host.querySelectorAll("details");
    expect(remaining.length).toBe(2);
    expect(remaining.item(0).open).toBe(false);
    expect(remaining.item(1).open).toBe(true);
    expect(remaining.item(1)).toBe(open);
  } finally {
    await act(async () => root.unmount());
  }
});
