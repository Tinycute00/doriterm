import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const REPORT = join(import.meta.dir, "../scripts/perf/report.ts");

const bench = (build: string, panes: number, round: number) => ({
  build,
  panes,
  round,
  scale: 1,
  visible: { frameP95: 16.7, busyShare: 0.05, longTasks: 0, heapMB: 16 },
  hidden: { busyShare: 0.01 },
  unpaced: { drawnBytesPerSec: 1024 * 1024 },
});

function runReport(benchErrors: readonly unknown[]): { code: number; summary: Record<string, unknown> } {
  const dir = mkdtempSync(join(tmpdir(), "perf-report-"));
  try {
    mkdirSync(join(dir, "results/linux-x64"), { recursive: true });
    writeFileSync(
      join(dir, "results/linux-x64/app-probe-s100.json"),
      JSON.stringify({
        scale: 1,
        forceScale: false,
        records: [
          { label: "a1", launch: { promptMs: 800 } },
          { label: "a2", launch: { promptMs: 810 } },
        ],
        benches: [bench("a1", 1, 0), bench("a2", 1, 0), bench("a1", 50, 0)],
        benchErrors,
      }),
    );
    const run = Bun.spawnSync([process.execPath, REPORT, "results", "--out", "table"], { cwd: dir });
    const summary = JSON.parse(readFileSync(join(dir, "table.json"), "utf8")) as Record<string, unknown>;
    if (run.exitCode === null) throw new Error(`Child process terminated by ${run.signalCode}`);
    return { code: run.exitCode, summary };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("a bench run that failed is counted per pane count and fails the report, not left out of the medians", () => {
  const { code, summary } = runReport([{ label: "a2", round: 0, panes: 50, error: "Error: 3/50 panes show" }]);
  expect(summary).toMatchObject({ "linux-x64": { s100: { benchFailed: { "50": 1 } } } });
  expect(code).not.toBe(0);
});

test("with every bench run measured the report passes and counts no failure", () => {
  const { code, summary } = runReport([]);
  expect(summary).toMatchObject({ "linux-x64": { s100: { benchFailed: {} } } });
  expect(code).toBe(0);
});
