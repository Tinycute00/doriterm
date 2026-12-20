import type { ScenarioRun } from "./measure.ts";

/** Every number a scenario reports, in the order the table shows them. */
export const METRICS = [
  "cpuMs",
  "restyled",
  "forced",
  "missed60",
  "missed120",
  "worstFrameMs",
  "inpMs",
  "inpDelayMs",
  "inpProcessingMs",
  "inpPresentationMs",
  "longFrames",
  "blockingMs",
  "heapMB",
  "keyP50Ms",
  "keyP95Ms",
  "echoP50Ms",
  "echoP95Ms",
] as const;
export type Metric = (typeof METRICS)[number];

/** A gate from budgets.json. Both the ratio and the absolute increase must exceed their thresholds. */
export interface Gate {
  readonly ratio: number;
  readonly floor: number;
  readonly why?: string;
}
export type Gates = Partial<Record<Metric, Gate>>;

type Decision =
  | "ungated"
  | "missing"
  | { readonly kind: "unpaired"; readonly gate: Gate }
  | {
      readonly kind: "paired";
      readonly gate: Gate;
      readonly pairs: number;
      readonly ratio: number | "∞";
      readonly difference: number;
    };

export interface Row {
  readonly engine: string;
  readonly scenario: string;
  readonly metric: Metric;
  readonly baseline: number | null;
  readonly candidate: number | null;
  /** Independent-median limit, used only when no round can be paired. */
  readonly limit: number | null;
  readonly decision: Decision;
  readonly regressed: boolean;
}

/** The median of the numbers present; null when no run reported the metric (a Chromium-only one on WebKit). */
export function median(values: readonly (number | null)[]): number | null {
  const sorted = values.filter((value): value is number => value !== null).toSorted((a, b) => a - b);
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[mid] ?? null) : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

const keyOf = (run: ScenarioRun): string => `${run.engine}\u0000${run.scenario}`;

/**
 * The two build medians describe all readings. The gate compares same-round readings so that drift on the
 * machine affects both sides of each pair. Only when no pair exists does it compare the build medians.
 */
function compareMetric(
  base: readonly ScenarioRun[],
  cand: readonly ScenarioRun[],
  metric: Metric,
  gate: Gate | undefined,
): Omit<Row, "engine" | "scenario" | "metric"> {
  const baseline = median(base.map((run) => run[metric]));
  const candidate = median(cand.map((run) => run[metric]));
  const limit = gate === undefined || baseline === null ? null : Math.max(baseline * gate.ratio, baseline + gate.floor);
  const stats = { baseline, candidate, limit };
  if (gate === undefined) return { ...stats, decision: "ungated", regressed: false };
  if (limit === null || candidate === null) return { ...stats, decision: "missing", regressed: false };

  const pairs = cand.flatMap((run) => {
    const c = run[metric];
    const b = base.find((other) => other.round === run.round)?.[metric];
    return c === null || b === null || b === undefined ? [] : [[b, c] as const];
  });
  if (pairs.length === 0) {
    return { ...stats, decision: { kind: "unpaired", gate }, regressed: candidate > limit };
  }
  const ratio = median(pairs.map(([b, c]) => (b === 0 ? (c === 0 ? 1 : Number.POSITIVE_INFINITY) : c / b))) ?? 1;
  const difference = median(pairs.map(([b, c]) => c - b)) ?? 0;
  return {
    ...stats,
    decision: {
      kind: "paired",
      gate,
      pairs: pairs.length,
      ratio: ratio === Number.POSITIVE_INFINITY ? "∞" : ratio,
      difference,
    },
    regressed: ratio > gate.ratio && difference > gate.floor,
  };
}

/**
 * Compares each engine, scenario and metric. A metric with no gate is reported, never failed.
 * A scenario that has no baseline run (every round of it failed there) cannot be compared: it is listed in `unmatched`
 * as `<engine> <scenario>`, for the caller to report and fail on.
 */
export function compareRuns(
  baseline: readonly ScenarioRun[],
  candidate: readonly ScenarioRun[],
  gates: Gates,
): { rows: Row[]; regressions: Row[]; unmatched: string[] } {
  const keys = [...new Set(candidate.map(keyOf))].toSorted();
  const unmatched: string[] = [];
  const rows = keys.flatMap((key) => {
    const base = baseline.filter((run) => keyOf(run) === key);
    const cand = candidate.filter((run) => keyOf(run) === key);
    const [engine = "", scenario = ""] = key.split("\u0000");
    if (base.length === 0) {
      unmatched.push(`${engine} ${scenario}`);
      return [];
    }
    return METRICS.map((metric): Row => ({
      engine,
      scenario,
      metric,
      ...compareMetric(base, cand, metric, gates[metric]),
    }));
  });
  return { rows, regressions: rows.filter((row) => row.regressed), unmatched };
}

const show = (value: number | null): string =>
  value === null ? "-" : Number.isInteger(value) ? String(value) : value.toFixed(1);

/** One row per run, every metric: what each round measured. */
export function renderRuns(runs: readonly ScenarioRun[]): string {
  const head = `| Build | Engine | Scenario | Round | ${METRICS.join(" | ")} |`;
  const rule = `|${" --- |".repeat(METRICS.length + 4)}`;
  const lines = runs.map(
    (run) =>
      `| ${run.build} | ${run.engine} | ${run.scenario} | ${run.round} | ${METRICS.map((metric) => show(run[metric])).join(" | ")} |`,
  );
  return [head, rule, ...lines].join("\n");
}

const units: Partial<Record<Metric, string>> = {
  restyled: "elements",
  forced: "passes",
  missed60: "slots",
  missed120: "slots",
  longFrames: "frames",
  heapMB: "MB",
};

/** Don't round the decision inputs: a small excess can otherwise look like equality at a strict threshold. */
function decisionCells(row: Row): string {
  const { decision, baseline, candidate, limit } = row;
  if (decision === "ungated") return "- | - | ungated";
  if (decision === "missing") return "0 | missing metric | not compared";
  const { ratio, floor } = decision.gate;
  const unit = units[row.metric] ?? "ms";
  const verdict = row.regressed ? "**REGRESSED**" : "ok";
  if (decision.kind === "unpaired") {
    return `0 | unpaired: ${candidate} vs max(${baseline} × ${ratio}, ${baseline} + ${floor}) = ${limit} ${unit} | ${verdict}`;
  }
  return `${decision.pairs} | paired: median ratio ${decision.ratio}× vs ${ratio}× and median Δ ${decision.difference} vs ${floor} ${unit} | ${verdict}`;
}

export function renderVerdict(rows: readonly Row[], base: string, cand: string): string {
  const head = `| Engine | Scenario | Metric | ${base} median | ${cand} median | Pairs | Regression test (strict >) | Verdict |`;
  const lines = rows.map(
    (row) =>
      `| ${row.engine} | ${row.scenario} | ${row.metric} | ${show(row.baseline)} | ${show(row.candidate)} | ${decisionCells(row)} |`,
  );
  return [head, `|${" --- |".repeat(8)}`, ...lines].join("\n");
}
