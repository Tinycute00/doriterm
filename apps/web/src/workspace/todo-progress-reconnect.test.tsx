import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { afterAll, beforeAll, expect, jest, mock, test } from "bun:test";
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Session } from "./model.ts";
import { useTodoProgress } from "./todo-progress.ts";

beforeAll(() => {
  GlobalRegistrator.register();
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
});

afterAll(async () => {
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
  await GlobalRegistrator.unregister();
});

const agent: Session = {
  address: "t1",
  argv: ["sh"],
  cols: 80,
  rows: 24,
  cwd: "/work",
  created_ms: 0,
  labels: {},
  screen: "exact",
  state: "live",
  reported: true,
  status: { app: "claude-code", state: "working" },
};

function Progress({ connection }: { readonly connection: Parameters<typeof useTodoProgress>[0] }) {
  const progress = useTodoProgress(connection, [agent])(agent.address);
  return progress ? `${progress.done}/${progress.total}` : null;
}

test("reconnecting with the same status retires pending progress reads and refreshes the row", async () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  const pending = Promise.withResolvers<{ readonly text: string }>();
  const old = { call: mock(() => pending.promise) };
  const next = { call: mock(async () => ({ text: "✻ Working… (3s)\n  ⎿  ✔ First\n     ◼ Second" })) };
  jest.useFakeTimers();
  try {
    await act(async () => root.render(<Progress connection={old} />));
    await act(async () => jest.advanceTimersByTime(150));
    await act(async () => root.render(<Progress connection={next} />));
    await act(async () => jest.advanceTimersByTime(150));
    expect(container.textContent).toBe("1/2");
    await act(async () => pending.resolve({ text: "" }));
    expect(container.textContent).toBe("1/2");
    await act(async () => jest.advanceTimersByTime(700));
    expect(old.call).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => root.unmount());
    jest.advanceTimersByTime(1000);
    jest.useRealTimers();
  }
  expect(next.call).toHaveBeenCalledTimes(1);
});
