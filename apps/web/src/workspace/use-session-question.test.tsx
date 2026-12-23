import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act, useLayoutEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { SessionAsk } from "./session-context.ts";
import { useSessionQuestion } from "./use-session-question.ts";

let root: Root;

beforeAll(() => {
  GlobalRegistrator.register();
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
});

afterAll(async () => {
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
  await GlobalRegistrator.unregister();
});

beforeEach(() => {
  root = createRoot(document.createElement("div"));
});

afterEach(async () => {
  await act(async () => root.unmount());
});

function questions() {
  const commits: ReturnType<typeof useSessionQuestion>[] = [];
  const drops: string[] = [];
  let done = 0;
  function Probe({ ask, live, name }: { readonly ask: SessionAsk; readonly live: boolean; readonly name: string }) {
    const question = useSessionQuestion(
      ask,
      name,
      live,
      () => {
        done += 1;
      },
      (address) => drops.push(address),
    );
    useLayoutEffect(() => {
      commits.push(question);
    });
    return null;
  }
  async function show(ask: SessionAsk, live: boolean, name = ask.address) {
    const from = commits.length;
    await act(async () => root.render(<Probe ask={ask} live={live} name={name} />));
    const first = commits[from];
    if (!first) throw new Error("Question did not commit");
    return first;
  }
  return { show, commits, drops, done: () => done };
}

test("a new question starts clean on its first commit, even after a failed action", async () => {
  const { show, commits } = questions();
  const previous = await show({ kind: "end", address: "t1" }, true);
  await act(async () => previous.run(() => Promise.reject(new Error("offline"))));
  expect(commits.at(-1)?.failure?.error).toBe("offline");
  const next = await show({ kind: "rename", address: "t2" }, true);
  expect(next.failure).toBeNull();
  expect(next.busy).toBe(false);
  expect(next.title).toBe("t2");
});

test("a previous action cannot answer the next question", async () => {
  const { show, done } = questions();
  const work = Promise.withResolvers<void>();
  const previous = await show({ kind: "rename", address: "t1" }, true);
  await act(async () => previous.run(() => work.promise));
  const next = await show({ kind: "rename", address: "t1" }, true);
  expect(next.busy).toBe(false);
  await act(async () => work.resolve());
  expect(done()).toBe(0);
});

test("an exit drops the pane once and keeps the original title until the user acknowledges it", async () => {
  const { show, drops, done } = questions();
  const close: SessionAsk = { kind: "close", address: "t1" };
  await show(close, true, "build");
  const notice = await show(close, false, "sh");
  expect(notice.ended).toBe(true);
  expect(notice.title).toBe("build");
  await show(close, false);
  expect(drops).toEqual(["t1"]);
  expect(done()).toBe(0);

  const missing = await show({ kind: "close", address: "t2" }, false);
  expect(missing.hidden).toBe(true);
  expect(drops).toEqual(["t1", "t2"]);
  expect(done()).toBe(1);
});
