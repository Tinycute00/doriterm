import { HcConnection } from "@doriface/client";
import { ToastProvider } from "@doriface/ui";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { act, startTransition, use } from "react";
import { createRoot } from "react-dom/client";
import { FakeCore } from "../../../../packages/client/src/testing/fake-core.ts";
import { HELLO_REPLY_LINE } from "../../../../packages/client/src/testing/fixtures.ts";
import { useTerminalInput } from "./use-terminal-input.ts";

beforeAll(() => {
  GlobalRegistrator.register();
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
});

afterAll(async () => {
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
  await GlobalRegistrator.unregister();
});

test("a key queued during a suspended switch sizes and predicts only on the visible terminal", async () => {
  const core = new FakeCore();
  const opening = HcConnection.open(core.client);
  await core.waitHello();
  core.push(`${HELLO_REPLY_LINE}\n`);
  const connection = await opening;
  const container = document.createElement("div");
  const root = createRoot(container);
  const calls: string[] = [];
  const switching = Promise.withResolvers<void>();
  const stream = { current: null };

  function Terminal({ address, wait }: { readonly address: string; readonly wait?: Promise<void> }) {
    const input = useTerminalInput({
      address,
      connection,
      handle: { current: null },
      wt: null,
      stream,
      typesComposition: false,
      transformInput: undefined,
      inputStarts: () => calls.push(`size ${address}`),
      predict: { current: () => calls.push(`predict ${address}`) },
    });
    if (wait) use(wait);
    return (
      <button type="button" onClick={() => input.typed("a")}>
        Type a
      </button>
    );
  }

  try {
    await act(async () =>
      root.render(
        <ToastProvider>
          <Terminal address="t1" />
        </ToastProvider>,
      ),
    );
    await act(async () =>
      startTransition(() =>
        root.render(
          <ToastProvider>
            <Terminal address="t2" wait={switching.promise} />
          </ToastProvider>,
        ),
      ),
    );
    const button = container.querySelector("button");
    if (button === null) throw new Error("the visible terminal lost its input");
    button.click();
    await act(async () => switching.resolve());
    button.click();
    expect(calls).toEqual(["size t1", "predict t1", "size t2", "predict t2"]);
  } finally {
    await act(async () => root.unmount());
    connection.close();
  }
});
