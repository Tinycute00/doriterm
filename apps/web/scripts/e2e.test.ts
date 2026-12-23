import { describe, expect, test } from "bun:test";
import { aloneArgs, listedTests, mergeReports, restArgs, RUNS_ALONE, worstExit } from "./e2e.ts";

describe("the two-phase e2e run", () => {
  test("both phases get the caller's files and options; the second runs only @runs-alone, on one worker", () => {
    const args = ["/e2e\\/terminal-follow-focus\\.e2e\\.ts$", "--reporter=list"];
    expect(restArgs(args)).toEqual([...args, "--grep-invert", RUNS_ALONE]);
    expect(aloneArgs(args)).toEqual([...args, "--grep", RUNS_ALONE, "--workers", "1"]);
  });

  test("a list with no @runs-alone test skips the second phase", () => {
    expect(listedTests("Listing tests:\n  [chromium] › a.e2e.ts:3:1 › x @runs-alone\nTotal: 1 test in 1 file\n")).toBe(
      1,
    );
    expect(listedTests("Listing tests:\nTotal: 12 tests in 3 files\n")).toBe(12);
    expect(listedTests("Error: No tests found.\n")).toBe(0);
  });

  test("the exit code is the worse of the two phases", () => {
    expect(worstExit(0, 0)).toBe(0);
    expect(worstExit(1, 0)).toBe(1);
    expect(worstExit(0, 1)).toBe(1);
    expect(worstExit(0, null)).toBe(1);
  });

  test("the shard record sees the files of both phases", () => {
    const merged = mergeReports(
      { config: { a: 1 }, suites: [{ file: "a.e2e.ts" }], errors: [] },
      { suites: [{ file: "b.e2e.ts" }], errors: [{ message: "x" }] },
    );
    expect(merged).toEqual({
      config: { a: 1 },
      suites: [{ file: "a.e2e.ts" }, { file: "b.e2e.ts" }],
      errors: [{ message: "x" }],
    });
  });
});
