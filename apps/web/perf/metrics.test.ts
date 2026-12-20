import { describe, expect, test } from "bun:test";
import { budgetInput, runInput } from "./report-input.ts";
import { compareRuns, median, renderVerdict } from "./compare.ts";
import { frameMetrics, missedFrames } from "./frame-metrics.ts";
import type { ScenarioRun } from "./measure.ts";
import { summarizeTrace, type TraceEvent } from "./trace-summary.ts";

/** A long animation frame of `duration` ms with no scripts. */
const long = (duration: number) => ({ start: 0, duration, blocking: duration - 50, styleAndLayoutMs: 0, scripts: [] });

describe("missedFrames", () => {
  test("a 33 ms frame in a 60 Hz run misses one frame at 60 Hz and two at 120 Hz", () => {
    const intervals = [16.7, 16.7, 33.3, 16.7, 16.6];
    expect(missedFrames(intervals, 60)).toBe(1);
    expect(missedFrames(intervals, 120)).toBe(2);
  });

  test("sustained jank counts in full: every 58 ms frame misses 2 at 60 Hz and 5 at 120 Hz", () => {
    const janky = Array.from({ length: 40 }, () => 58);
    expect(missedFrames(janky, 60)).toBe(80);
    expect(missedFrames(janky, 120)).toBe(200);
  });

  test("long frames are LoAF entries where the engine has them, even none; intervals only where it has none", () => {
    const frames = [0, 16.7, 33.4, 100];
    expect(frameMetrics({ frames, longFrames: [], events: [] }).longFrames).toBe(0);
    expect(frameMetrics({ frames, longFrames: [long(62), long(80)], events: [] }).longFrames).toBe(2);
    expect(frameMetrics({ frames, longFrames: null, events: [] }).longFrames).toBe(1);
  });

  test("INP is the slowest interaction's longest event, and events outside an interaction do not count", () => {
    const metrics = frameMetrics({
      frames: [0, 16.7, 33.4, 100],
      longFrames: null,
      events: [
        [0, 400],
        [7, 40],
        [7, 72],
        [9, 24],
      ].map(([interaction = 0, duration = 0]) => ({
        interaction,
        duration,
        name: "click",
        target: "button",
        start: 0,
        processingStart: 0,
        processingEnd: 0,
      })),
    });
    expect(metrics.inpMs).toBe(72);
    expect(metrics.worstFrameMs).toBeCloseTo(66.6);
    expect(metrics.longFrames).toBe(1);
  });
});

describe("summarizeTrace", () => {
  const main = { pid: 2, tid: 5 };
  const event = (name: string, ts: number, dur: number, args: Record<string, unknown> = {}): TraceEvent => ({
    name,
    ph: "X",
    ...main,
    ts,
    dur,
    args,
  });

  test("CPU is top-level task time on the busiest renderer main thread; forced passes carry a JS stack", () => {
    const trace: TraceEvent[] = [
      { name: "thread_name", ph: "M", ...main, ts: 0, args: { name: "CrRendererMain" } },
      { name: "thread_name", ph: "M", pid: 3, tid: 1, ts: 0, args: { name: "CrRendererMain" } },
      { name: "RunTask", ph: "X", pid: 3, tid: 1, ts: 0, dur: 10 },
      event("RunTask", 0, 4000),
      event("RunTask", 1000, 500),
      event("RunTask", 5000, 2000),
      event("UpdateLayoutTree", 100, 50, { elementCount: 120, beginData: { stackTrace: [{ functionName: "f" }] } }),
      event("UpdateLayoutTree", 5100, 50, { elementCount: 30 }),
      event("Layout", 5200, 50, { beginData: { stackTrace: [] } }),
    ];
    expect(summarizeTrace(trace)).toEqual({ cpuMs: 6, restyled: 150, forced: 1 });
  });
});

const run = (build: string, cpuMs: number, round = 0): ScenarioRun => ({
  scenario: "agents-fling",
  build,
  engine: "chromium",
  round,
  cpuMs,
  restyled: 10,
  forced: 1,
  heapMB: 12,
  frames: 60,
  worstFrameMs: 16.7,
  missed60: 0,
  missed120: 0,
  longFrames: 0,
  inpMs: null,
  inpDelayMs: null,
  inpProcessingMs: null,
  inpPresentationMs: null,
  blockingMs: null,
  keyP50Ms: null,
  keyP95Ms: null,
  echoP50Ms: null,
  echoP95Ms: null,
  attribution: { inp: null, top: [] },
});

const rounds = (build: string, values: readonly number[]) => values.map((cpu, round) => run(build, cpu, round));
const gates = { cpuMs: { ratio: 1.25, floor: 100 } };

describe("compareRuns", () => {
  test("a candidate regresses past max(ratio x base, base + floor) round by round; within it, or ungated, passes", () => {
    const base = rounds("base", [300, 320, 310]);
    expect(compareRuns(base, rounds("c", [395, 400, 900]), gates).regressions).toEqual([]);
    const { regressions } = compareRuns(base, rounds("c", [420, 430, 400]), gates);
    expect(regressions.map((row) => [row.metric, row.limit])).toEqual([["cpuMs", 410]]);
    expect(compareRuns(base, rounds("c", [900, 900, 900]), {}).regressions).toEqual([]);
  });

  test("a box that slows down round by round fails neither an A/A pair nor hides a real regression", () => {
    const drift = [440, 460, 590, 820, 740];
    expect(
      compareRuns(
        rounds("a", drift),
        rounds(
          "b",
          drift.map((cpu) => cpu * 1.08),
        ),
        gates,
      ).regressions,
    ).toEqual([]);
    const slower = drift.map((cpu) => cpu * 1.5);
    expect(compareRuns(rounds("a", drift), rounds("b", slower), gates).regressions.map((row) => row.metric)).toEqual([
      "cpuMs",
    ]);
  });

  test("the median of an even count is the mean of the middle two, and nulls are skipped", () => {
    expect(median([4, null, 1, 3, 2])).toBe(2.5);
    expect(median([null])).toBeNull();
  });

  test("a scenario with no baseline run is listed as unmatched instead of ending the comparison", () => {
    const other = { ...run("c", 300), scenario: "agent-open" };
    const verdict = compareRuns([run("base", 300)], [run("c", 310), other], { cpuMs: { ratio: 1.25, floor: 100 } });
    expect(verdict.unmatched).toEqual(["chromium agent-open"]);
    expect(verdict.rows.every((row) => row.scenario === "agents-fling")).toBe(true);
  });
});

const cpuTable = (base: readonly ScenarioRun[], candidate: readonly ScenarioRun[]) => {
  const { rows } = compareRuns(base, candidate, gates);
  return renderVerdict(
    rows.filter((row) => row.metric === "cpuMs"),
    "base",
    "candidate",
  );
};

const restyledRounds = (build: string, values: readonly number[]) =>
  values.map((restyled, round) => ({ ...run(build, 0, round), scenario: "agent-open", restyled }));

describe("phone verdict table", () => {
  test("the five agent-open pairs fail even though the two medians only differ by 8.9%", () => {
    const { regressions } = compareRuns(
      restyledRounds("base", [2187, 2199, 2159, 2187, 2161]),
      restyledRounds("candidate", [2595, 2553, 2139, 2195, 2382]),
      { restyled: { ratio: 1.1, floor: 50 } },
    );
    const table = renderVerdict(regressions, "base", "candidate");
    expect(table).toContain("base median | candidate median | Pairs | Regression test (strict >)");
    expect(table).toContain(
      "agent-open | restyled | 2187 | 2382 | 5 | paired: median ratio 1.102267468764461× vs 1.1× and median Δ 221 vs 50 elements | **REGRESSED**",
    );
  });

  test("the paired medians can pass even when the independent medians double", () => {
    expect(cpuTable(rounds("base", [100, 200, 400]), rounds("candidate", [100, 500, 400]))).toContain(
      "200 | 400 | 3 | paired: median ratio 1× vs 1.25× and median Δ 0 vs 100 ms | ok",
    );
  });

  test("only common rounds with both readings count toward the gate", () => {
    const base = [run("base", 80), run("base", 100, 2), { ...run("base", 0, 3), cpuMs: null }];
    const candidate = [run("candidate", 2, 3), run("candidate", 250, 2), run("candidate", 1, 4)];
    expect(cpuTable(base, candidate)).toContain(
      "90 | 2 | 1 | paired: median ratio 2.5× vs 1.25× and median Δ 150 vs 100 ms | **REGRESSED**",
    );
  });

  test("a zero baseline distinguishes no change from an infinite ratio without losing the floor", () => {
    const base = [run("base", 0)];
    expect(cpuTable(base, [run("candidate", 0)])).toContain("median ratio 1× vs 1.25× and median Δ 0 vs 100 ms | ok");
    expect(cpuTable(base, [run("candidate", 100)])).toContain(
      "median ratio ∞× vs 1.25× and median Δ 100 vs 100 ms | ok",
    );
    expect(cpuTable(base, [run("candidate", 101)])).toContain("median Δ 101 vs 100 ms | **REGRESSED**");
  });

  test("exactly at the ratio passes; a small excess is not rounded back to equality", () => {
    const base = [run("base", 800)];
    expect(cpuTable(base, [run("candidate", 1000)])).toContain(
      "median ratio 1.25× vs 1.25× and median Δ 200 vs 100 ms | ok",
    );
    expect(cpuTable(base, [run("candidate", 1000.0000000001)])).toContain("median ratio 1.250000000000125× vs 1.25×");
  });

  test("without overlapping rounds, the candidate median must exceed the larger fallback threshold", () => {
    const base = [run("base", 100)];
    expect(cpuTable(base, [run("candidate", 200, 1)])).toContain(
      "0 | unpaired: 200 vs max(100 × 1.25, 100 + 100) = 200 ms | ok",
    );
    expect(cpuTable(base, [run("candidate", 201, 1)])).toContain(
      "0 | unpaired: 201 vs max(100 × 1.25, 100 + 100) = 200 ms | **REGRESSED**",
    );
  });

  test("a missing gated reading is neither a pass nor an ungated metric", () => {
    const missing = { ...run("base", 0), cpuMs: null };
    const available = run("candidate", 1);
    expect(cpuTable([missing], [available])).toContain("- | 1 | 0 | missing metric | not compared");
    expect(cpuTable([available], [missing])).toContain("1 | - | 0 | missing metric | not compared");
    const { rows } = compareRuns([missing], [available], {});
    expect(renderVerdict(rows, "base", "candidate")).toContain("cpuMs | - | 1 | - | - | ungated");
  });
});

test("a misspelled metric or invalid threshold cannot silently disable a comparison", () => {
  expect(() => budgetInput.parse({ gates: { cpums: gates.cpuMs } })).toThrow();
  expect(() => budgetInput.parse({ gates: { cpuMs: { ratio: "bad", floor: 100 } } })).toThrow();
  const budget = budgetInput.parse({ gates });
  const result = compareRuns([run("base", 100)], [run("next", 10000)], budget.gates ?? {});
  expect(result.regressions.map((row) => row.metric)).toEqual(["cpuMs"]);
});

test("a missing CPU sample is null, never a string or an absent field", () => {
  const sample = { ...run("base", 0), cpuMs: null };
  expect(runInput.parse(sample)).toEqual(sample);
  expect(() => runInput.parse({ ...sample, cpuMs: "missing" })).toThrow();
  expect(() => runInput.parse({ ...sample, cpuMs: undefined })).toThrow();
});
