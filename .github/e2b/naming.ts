// The one place that knows how CI work on E2B is named (doriterm#3257). A routed job asks for the label
// `doriterm-ci-<run_id>-<job>` in ci.yml; the dispatcher reads that label back from the job, names the sandbox and its
// metadata after it and the runner `e2b-doriterm-<run_id>-<job>`, so a sweep can find everything one run left behind.

export const REPO = "sisyphuslabs/doriterm";
export const TEMPLATE = "doriterm-ci";
/** Every label a routed job asks for besides its own. A JIT runner carries only the labels it is given, none implied. */
export const RUNNER_LABELS = ["self-hosted", "e2b", "linux", "x64", "8c"] as const;

const LABEL = /^doriterm-ci-(\d+)-([a-z0-9][a-z0-9-]*)$/;

export type RoutedJob = { readonly runId: string; readonly job: string; readonly label: string };

export function routedJob(labels: readonly string[]): RoutedJob | undefined {
  for (const label of labels) {
    const match = LABEL.exec(label);
    if (match?.[1] !== undefined && match[2] !== undefined) return { runId: match[1], job: match[2], label };
  }
  return undefined;
}

/** A re-run attempt registers a new runner while GitHub may still list the last one, so attempts past the first say so. */
export const runnerName = (routed: RoutedJob, attempt: number): string =>
  `e2b-doriterm-${routed.runId}-${routed.job}${attempt > 1 ? `-a${attempt}` : ""}`;

export const runnerPrefix = (runId: string): string => `e2b-doriterm-${runId}-`;

export type SandboxMetadata = {
  readonly name: string;
  readonly repo: string;
  readonly run_id: string;
  readonly job: string;
  readonly sha: string;
};

export const sandboxMetadata = (routed: RoutedJob, sha: string): SandboxMetadata => ({
  name: routed.label,
  repo: REPO,
  run_id: routed.runId,
  job: routed.job,
  sha,
});

/** E2B keeps an idempotency key 24 h; GitHub's job id is new for every attempt, so a retry never makes a second box. */
export const idempotencyKey = (routed: RoutedJob, jobId: number): string => `${routed.label}-${jobId}`;

export function runIdOfRunner(name: string): string | undefined {
  return /^e2b-doriterm-(\d+)-/.exec(name)?.[1];
}

/**
 * Each routed job's `timeout-minutes` in ci.yml and deploy-web.yml, by the job part of its label (a matrix shard's
 * label ends in its shard number). A sandbox lives as long as its job may run plus SANDBOX_START_MARGIN_MINUTES for the
 * box and its runner to come up, so a runner that never exits cannot hold a sandbox past its job's own end: until
 * 2026-12-18 every sandbox was given an hour, and finished jobs' boxes filled the team's 100-sandbox limit.
 * tests/ci/e2b-dispatcher.test.ts checks this table against the workflows.
 */
export const JOB_TIMEOUT_MINUTES: readonly (readonly [RegExp, number])[] = [
  [/^check$/, 16],
  [/^skill-doriterm$/, 15],
  [/^install-linux$/, 10],
  [/^macos-scope$/, 5],
  [/^shard-plan$/, 5],
  [/^relay-e2e-\d+$/, 24],
  [/^relay-e2e$/, 5],
  [/^web-e2e-\d+$/, 24],
  [/^web-e2e$/, 5],
  [/^android$/, 25],
  [/^desktop$/, 20],
  [/^deploy-gate$/, 5],
  [/^deploy-check$/, 35],
  [/^deploy-build$/, 15],
];
export const SANDBOX_START_MARGIN_MINUTES = 5;
/** The longest a sandbox may run: a job this table does not know gets the old hour. */
export const SANDBOX_MAX_MINUTES = 60;

export function sandboxTimeoutMs(job: string): number {
  const minutes = JOB_TIMEOUT_MINUTES.find(([pattern]) => pattern.test(job))?.[1];
  return (minutes === undefined ? SANDBOX_MAX_MINUTES : minutes + SANDBOX_START_MARGIN_MINUTES) * 60_000;
}
