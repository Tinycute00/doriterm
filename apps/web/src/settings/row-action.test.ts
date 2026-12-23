import { describe, expect, test } from "bun:test";
import { rowAction } from "./member-row.ts";

describe("what a machine's row offers when two are paired (#1296)", () => {
  test("a machine other than the attached one offers Switch to this machine", () => {
    expect(rowAction("a", "open", "b")).toBe("switch");
  });

  test("the attached machine offers nothing", () => {
    expect(rowAction("b", "open", "b")).toBeNull();
  });

  test("a stopped machine offers Retry, which is what brings it back, not Switch", () => {
    expect(rowAction("a", "failed", "b")).toBe("retry");
    expect(rowAction("a", "host-failed", "b")).toBe("retry");
  });

  test("Retry wins on the attached machine too, when it is the one in trouble", () => {
    expect(rowAction("b", "failed", "b")).toBe("retry");
  });
});
