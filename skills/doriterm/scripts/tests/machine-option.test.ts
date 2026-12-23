// One name picks the machine everywhere (#64): `on`, as in dt.run, also in terminals.list and every
// workspace call. `machine`, the workspace calls' older name, still works.
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { connect } from "../sdk.ts";
import { DoritermError } from "../src/errors.ts";
import { workspaceApi } from "../src/workspace.ts";
import { depsFor, fakeCore, shape, space, tab } from "./support/fake-core.ts";
import { scratchDir } from "./support/scratch.ts";

const NO_CONFIG = join(scratchDir(), "absent.json");

const core = () =>
  fakeCore({
    spaces: [space("sp-home", "Home", [tab("tb-1", "worker", "t1")])],
    remoteSpaces: {
      build: [space("sp-b", "Home", [tab("tb-5", "job", "t5")]), space("sp-d", "job-dori")],
    },
    terminals: [
      { address: "t1", name: "worker" },
      { address: "build/t5", name: "job" },
      { address: "build/t6", name: "old", state: "finished" },
    ],
    machines: [{ name: "build", state: "connected" }],
  });

const refusal = (work: Promise<unknown>): Promise<unknown> =>
  work.then(
    () => "resolved",
    (error: unknown) => (error instanceof DoritermError ? [error.kind, error.code] : error),
  );

const refusalError = async (work: () => unknown): Promise<DoritermError> => {
  try {
    await work();
  } catch (error) {
    if (error instanceof DoritermError) return error;
    throw error;
  }
  throw new Error("expected DoritermError");
};

const addresses = (rows: readonly { readonly address: string }[]) => rows.map((r) => r.address);

describe("terminals.list({ on }) (#64)", () => {
  test("lists that machine's terminals only", async () => {
    const dt = connect({ rpc: core().rpc });

    expect(addresses(await dt.terminals.list({ on: "build" }))).toEqual(["build/t5"]);
    expect(addresses(await dt.terminals.list({ on: "local" }))).toEqual(["t1"]);
    expect(addresses(await dt.terminals.list({ on: "build", all: true }))).toEqual([
      "build/t5",
      "build/t6",
    ]);
  });

  test("a machine the core does not know is not_found, not an empty list", async () => {
    const dt = connect({ rpc: core().rpc });

    expect(await refusal(dt.terminals.list({ on: "nope" }))).toEqual([
      "not_found",
      "machine_unknown",
    ]);
  });

  test("common machine guesses point to { on } instead of leaving callers guessing", async () => {
    const dt = connect({ rpc: core().rpc });
    const callList = (arg: unknown) =>
      Reflect.apply(Reflect.get(dt.terminals, "list"), dt.terminals, [arg]);

    const byMachine = await refusalError(() => callList({ machine: "build" }));
    expect([byMachine.kind, byMachine.code]).toEqual(["usage", "unknown_option"]);
    expect(byMachine.hint).toContain("use on");

    const byString = await refusalError(() => callList("build"));
    expect([byString.kind, byString.code]).toEqual(["usage", "bad_options"]);
    expect(byString.hint).toContain('pass { on: "build" }');
  });
});

describe("box.terminals (#64)", () => {
  test("takes the options terminals.list takes, via box.terminals() or box.terminals.list()", async () => {
    const box = await connect({ rpc: core().rpc }).machines.get("build");

    expect(addresses(await box.terminals({ all: true }))).toEqual(["build/t5", "build/t6"]);
    expect(addresses(await box.terminals.list({ all: true }))).toEqual(["build/t5", "build/t6"]);
    expect(addresses(await box.terminals.list())).toEqual(["build/t5"]);
  });

  test("box.terminals.get resolves a terminal on that machine and refuses another machine's address", async () => {
    const box = await connect({ rpc: core().rpc }).machines.get("build");

    expect((await box.terminals.get("t5")).address).toBe("build/t5");
    expect((await box.terminals.get("build/t5")).address).toBe("build/t5");
    expect(await refusal(box.terminals.get("local/t1"))).toEqual(["usage", "invalid_params"]);
  });

  test("box.terminals refuses a machine option and points out the handle already names its machine", async () => {
    const box = await connect({ rpc: core().rpc }).machines.get("build");
    const call = (arg: unknown) => Reflect.apply(box.terminals, box, [arg]);

    const refused = await refusalError(() => call({ machine: "other" }));
    expect([refused.kind, refused.code]).toEqual(["usage", "unknown_option"]);
    expect(refused.hint).toContain("already names its machine");
  });
});

describe("workspace calls take on (#64)", () => {
  test("spaces({ on }) reads that machine's window, as spaces({ machine }) does", async () => {
    const workspace = workspaceApi(depsFor(core()), NO_CONFIG);

    const byOn = await workspace.spaces({ on: "build" });

    expect(byOn).toEqual(await workspace.spaces({ machine: "build" }));
    expect(byOn).not.toEqual(await workspace.spaces());
  });

  test("a change with on lands in that machine's window", async () => {
    const fake = core();
    const workspace = workspaceApi(depsFor(fake), NO_CONFIG);

    await workspace.move(["tb-5"], "job-dori", { on: "build" });
    await workspace.renameSpace("Home", "main", { on: "build" });

    expect(shape(fake.value("build"))).toEqual({ main: [], "job-dori": ["job"] });
    expect(Object.keys(shape(fake.value()))).toEqual(["Home"]);
  });

  test("on and machine naming different machines is refused before anything is read", async () => {
    const fake = core();
    const workspace = workspaceApi(depsFor(fake), NO_CONFIG);

    expect(await refusal(workspace.syncNames({ on: "build", machine: "local" }))).toEqual([
      "usage",
      "conflicting_options",
    ]);
    expect(fake.calls()).toEqual([]);
  });
});
