// What serves CI and Deploy web runs' routed jobs with single-job runners on E2B (doriterm#3257), without the clock, the
// sandboxes or the sweep it runs against, so tests drive it on a virtual clock with faults injected (doriterm#3870).
// dispatch.ts serves the run ids it is given; poller.ts is the standing process that also finds dev's new runs.
//
// Each queued job whose labels name `doriterm-ci-<run_id>-<job>` gets a JIT runner of that name in the doriterm-e2b
// runner group and a fresh sandbox that starts it. A runner takes exactly one job, and its sandbox is killed when that
// job completes. A run is cancelled for one reason only: E2B cannot start a sandbox, so the run fails where everyone
// sees it instead of waiting a day for a runner. A GitHub read that fails (a rate limit, a 5xx, a dropped connection)
// is tried again after a growing wait, for that run only, and never cancels anything: on 2026-12-01 one dispatcher per
// run exhausted the App's rate limit and each then cancelled its run.
//
// What kept jobs waiting (doriterm#3870) and what this does about it:
// - Every open run is read at once each round, not one after another, so a round takes as long as its slowest read.
// - Starting a sandbox and its runner runs beside the rounds; a slow or retried start holds up nothing else.
// - A round reads a run's jobs, and reads the run itself only when every job it lists has completed (the only time it
//   can have ended), so a round costs one read per open run. The rounds are spaced by the number of open runs and by
//   the rate limit GitHub reports, so the reads stay inside the installation's 5000 an hour.
import type { Budget, GitHub, Job } from "./github.ts";
import {
  idempotencyKey,
  routedJob,
  RUNNER_LABELS,
  runnerName,
  sandboxMetadata,
  type RoutedJob,
  type SandboxMetadata,
} from "./naming.ts";

export type Clock = { now(): number; sleep(ms: number): Promise<void> };
export const realClock: Clock = { now: () => Date.now(), sleep: (ms) => Bun.sleep(ms) };

/** The E2B side, one call per step so a test can fail any of them. */
export type Sandboxes = {
  create(metadata: SandboxMetadata, idempotencyKey: string): Promise<string>;
  /** Starts the job's runner; `exited` settles true once that runner has exited, false when that cannot be known. */
  startRunner(sandboxId: string, jit: string): Promise<{ readonly exited: Promise<boolean> }>;
  kill(sandboxId: string): Promise<void>;
};

export type Swept = { sandboxes: number; runners: number; leftSandboxes: number; leftRunners: number };
export type GitHubPort = Pick<
  GitHub,
  "run" | "jobs" | "jitConfig" | "runners" | "deleteRunner" | "cancelRun" | "budget" | "reads"
>;

export type Deps = {
  gh: GitHubPort;
  sandboxes: Sandboxes;
  sweep: (runId: string) => Promise<Swept>;
  groupId: number;
  clock?: Clock;
  log?: (line: string) => void;
  /** Where each run's summary goes besides the log (the step summary of a run of e2b-runners.yml). */
  summary?: (text: string) => void;
};

export class SandboxStartError extends Error {}

export const CREATE_ATTEMPTS = 3;
/** The fastest a run is read again. */
export const ROUND_MIN_MS = 2_000;
/** Each open run adds this much to the spacing of rounds; the rate limit, not this, is what bounds the reads. */
export const ROUND_MS_PER_RUN = 500;
/** A run whose read failed waits this long before its next read, doubling up to READ_RETRY_MAX_MS. */
export const READ_RETRY_MS = 2_000;
export const READ_RETRY_MAX_MS = 60_000;
/** Share of the remaining rate limit the rounds may plan to spend before it resets; the rest is for everything else. */
export const BUDGET_SHARE = 0.5;
// A registration whose dispatcher died before it started the sandbox stays offline for ever; after this long a job
// still queued behind one gets its registration removed and a runner of this dispatcher.
export const RECLAIM_MS = 120_000;
// E2B's published rates for the template's 8 vCPU and 8 GiB, per second of a running sandbox.
const USD_PER_SECOND = 8 * 0.000014 + 8 * 0.0000045;

/** The least share of a round's reads assumed to count against the rate limit, however many came back 304. */
export const MIN_PAID_SHARE = 0.05;

/**
 * How long to wait before the next round over `open` runs: one read per run, never faster than ROUND_MIN_MS or
 * ROUND_MS_PER_RUN per run, and slower when the rate limit left before its reset would not cover BUDGET_SHARE of it.
 * `paidShare` is the share of reads that recently counted against the limit: an unchanged run answers 304 for free
 * (doriterm#3870), so a burst of open runs, most of them waiting, need not slow every run's reads down.
 */
export function roundSpacing(open: number, budget: Budget | undefined, now: number, paidShare = 1): number {
  const base = Math.max(ROUND_MIN_MS, open * ROUND_MS_PER_RUN);
  if (budget === undefined || open === 0) return base;
  const untilReset = Math.max(budget.resetAt - now, 1_000);
  const affordable = budget.remaining * BUDGET_SHARE;
  if (affordable < 1) return Math.max(base, untilReset);
  // Paid reads that fit before the reset, spread evenly: `open` reads a round, `paidShare` of them paid.
  const paid = open * Math.min(1, Math.max(MIN_PAID_SHARE, paidShare));
  return Math.max(base, Math.ceil((untilReset * paid) / affordable));
}

type Served = { readonly job: string; readonly sandboxId: string; readonly startedAt: number; endedAt?: number };

type Serving = {
  readonly runId: string;
  sha: string | undefined;
  readonly served: Map<number, Served>;
  /** Jobs whose runner name was registered already, and when that was last seen. */
  readonly others: Map<number, number>;
  /** Jobs whose sandbox is being started now. */
  readonly starting: Map<number, Promise<void>>;
  /** No read before this time: a read failed and is tried again later. */
  retryAt: number;
  retryMs: number;
  /** E2B could not start a sandbox: the run was cancelled, nothing more is started for it. */
  cancelled: boolean;
};

export type Dispatcher = ReturnType<typeof dispatcher>;

export function dispatcher(deps: Deps) {
  const clock = deps.clock ?? realClock;
  const log = deps.log ?? ((line: string) => console.log(line));
  const { gh, sandboxes, groupId } = deps;
  const open = new Map<string, Serving>();
  let unserved = 0;
  let paidShare = 1;

  const add = (runId: string, sha?: string): boolean => {
    if (open.has(runId)) return false;
    open.set(runId, {
      runId,
      sha,
      served: new Map(),
      others: new Map(),
      starting: new Map(),
      retryAt: 0,
      retryMs: READ_RETRY_MS,
      cancelled: false,
    });
    return true;
  };

  /** A sandbox with the job's runner in it; the same idempotency key on every attempt makes at most one sandbox. */
  async function start(
    job: Job,
    routed: RoutedJob,
    sha: string,
    jit: string,
  ): Promise<{ readonly sandboxId: string; readonly exited: Promise<boolean> }> {
    for (let attempt = 1; ; attempt++) {
      let sandboxId: string | undefined;
      try {
        // oxlint-disable-next-line no-await-in-loop -- a retry follows only a failed attempt
        sandboxId = await sandboxes.create(sandboxMetadata(routed, sha), idempotencyKey(routed, job.id));
        // oxlint-disable-next-line no-await-in-loop -- the runner starts in the sandbox this attempt made
        const { exited } = await sandboxes.startRunner(sandboxId, jit);
        return { sandboxId, exited };
      } catch (error) {
        if (attempt >= CREATE_ATTEMPTS)
          throw new SandboxStartError(`${routed.job}: ${String(error)}`, { cause: error });
        log(`${routed.job}: sandbox start failed (attempt ${attempt}), retrying: ${String(error)}`);
        // oxlint-disable-next-line no-await-in-loop -- the back-off between attempts
        await clock.sleep(attempt * 2_000);
      }
    }
  }

  /** Registers the job's runner and starts its sandbox, beside the rounds. Settles once the job's state is recorded. */
  function serve(state: Serving, job: Job, routed: RoutedJob): Promise<void> {
    const sha = state.sha ?? "";
    const name = runnerName(routed, job.run_attempt);
    const work = (async () => {
      const jit = await gh.jitConfig(name, groupId, [...RUNNER_LABELS, routed.label]);
      if (jit === undefined) {
        state.others.set(job.id, clock.now());
        log(`${routed.job}: another dispatcher's runner serves it`);
        return;
      }
      const { sandboxId, exited } = await start(job, routed, sha, jit);
      const served: Served = { job: routed.job, sandboxId, startedAt: clock.now() };
      state.served.set(job.id, served);
      log(`${routed.job}: runner ${name} in sandbox ${sandboxId}`);
      // The runner's exit ends its sandbox at once; a read that sees the job completed first does it instead.
      void exited.then((ended) => (ended ? endSandbox(served, "its runner exited") : undefined));
    })()
      .catch(async (error: unknown) => {
        if (!(error instanceof SandboxStartError)) {
          // A failed registration is tried again on the run's next round.
          log(`${routed.job}: starting its runner failed, trying again: ${String(error).slice(0, 200)}`);
          return;
        }
        if (state.cancelled) return;
        state.cancelled = true;
        unserved++;
        log(`::error::E2B could not start a sandbox (${error.message}); cancelling run ${state.runId}`);
        await gh.cancelRun(state.runId).catch((cause) => log(`cancelling run ${state.runId} failed: ${String(cause)}`));
      })
      .finally(() => state.starting.delete(job.id));
    state.starting.set(job.id, work);
    return work;
  }

  /** Kills a served job's sandbox once, whichever of the runner's exit and the job's completed read comes first. */
  async function endSandbox(served: Served, why: string): Promise<void> {
    if (served.endedAt !== undefined) return;
    served.endedAt = clock.now();
    try {
      await sandboxes.kill(served.sandboxId);
      log(`${served.job}: ${why}, sandbox ${served.sandboxId} killed`);
    } catch (error) {
      log(`${served.job}: killing sandbox ${served.sandboxId} failed (the run's sweep removes it): ${String(error)}`);
    }
  }

  /** A job queued behind a runner another dispatcher registered: still that one's, or reclaimed after RECLAIM_MS. */
  async function reclaim(state: Serving, job: Job, routed: RoutedJob): Promise<boolean> {
    const since = state.others.get(job.id);
    if (since === undefined) return true;
    if (clock.now() - since < RECLAIM_MS) return false;
    const name = runnerName(routed, job.run_attempt);
    const stale = (await gh.runners(groupId)).find((runner) => runner.name === name);
    if (stale !== undefined && (stale.status === "online" || stale.busy)) {
      state.others.set(job.id, clock.now());
      return false;
    }
    if (stale !== undefined) await gh.deleteRunner(stale.id);
    state.others.delete(job.id);
    log(`${routed.job}: the other dispatcher's runner never came online, serving it`);
    return true;
  }

  async function close(state: Serving): Promise<void> {
    // The run leaves `open` only once its sweep succeeded; a sweep that fails is tried again on the next round.
    const swept = await deps.sweep(state.runId);
    open.delete(state.runId);
    const end = clock.now();
    const served = [...state.served.values()];
    const seconds = served.reduce((sum, s) => sum + ((s.endedAt ?? end) - s.startedAt) / 1000, 0);
    const summary = [
      `### E2B runners for run ${state.runId}`,
      `- jobs served: ${served.length}`,
      `- sandbox-seconds: ${seconds.toFixed(0)} (~$${(seconds * USD_PER_SECOND).toFixed(3)} at published rates)`,
      `- swept at the end: ${swept.sandboxes} sandboxes, ${swept.runners} runners`,
      `- left under the prefix: ${swept.leftSandboxes} sandboxes, ${swept.leftRunners} runners`,
    ].join("\n");
    log(summary);
    deps.summary?.(`${summary}\n`);
  }

  /** One read of one run: new queued jobs start being served, finished ones lose their sandbox, an ended run closes. */
  async function tick(state: Serving): Promise<void> {
    const jobs = await gh.jobs(state.runId);
    const routedJobs = jobs.flatMap((job) => {
      const routed = routedJob(job.labels);
      return routed === undefined || routed.runId !== state.runId ? [] : [{ job, routed }];
    });
    // A job of a run waiting on its macOS jobs can be listed before the run is, so the sha is read once when missing.
    if (state.sha === undefined && routedJobs.some(({ job }) => job.status === "queued")) {
      state.sha = (await gh.run(state.runId)).head_sha;
    }
    await Promise.all(
      routedJobs.map(async ({ job, routed }) => {
        const known = state.served.get(job.id);
        if (known === undefined && job.status === "queued" && !state.cancelled && !state.starting.has(job.id)) {
          if (await reclaim(state, job, routed)) void serve(state, job, routed);
        } else if (known !== undefined && job.status === "completed") {
          await endSandbox(known, "completed");
        }
      }),
    );
    // A run can only have ended once every job it lists has; its own state is read then, and only then.
    const ended =
      state.starting.size === 0 &&
      (state.cancelled ||
        (jobs.every((job) => job.status === "completed") && (await gh.run(state.runId)).status === "completed"));
    if (ended) await close(state);
  }

  /** Every sandbox start in flight. */
  const inFlight = (): Promise<void>[] => [...open.values()].flatMap((state) => Array.from(state.starting.values()));

  /** One read of one run unless it is waiting out a failed read; a failure delays only this run. */
  async function read(state: Serving): Promise<void> {
    if (state.retryAt > clock.now()) return;
    try {
      await tick(state);
      state.retryMs = READ_RETRY_MS;
    } catch (error) {
      state.retryAt = clock.now() + state.retryMs;
      log(
        `run ${state.runId}: a read failed, trying again in ${state.retryMs / 1000} s: ${String(error).slice(0, 200)}`,
      );
      state.retryMs = Math.min(state.retryMs * 2, READ_RETRY_MAX_MS);
    }
  }

  return {
    add,
    /** Reads every open run once, all at the same time. */
    round: async (): Promise<void> => {
      const before = gh.reads();
      await Promise.all([...open.values()].map(read));
      const after = gh.reads();
      const paid = after.paid - before.paid;
      const total = paid + after.free - before.free;
      // A moving share, so one round of changed lists neither jolts the spacing nor is forgotten at once.
      if (total > 0) paidShare = 0.7 * paidShare + (0.3 * paid) / total;
    },
    /** Reads one run now, without waiting for the next round (a run just found). */
    readNow: async (runId: string): Promise<void> => {
      const state = open.get(runId);
      if (state !== undefined) await read(state);
    },
    /** How long to wait before the next round. */
    spacing: () => roundSpacing(open.size, gh.budget(), clock.now(), paidShare),
    /** The recent share of reads that counted against the rate limit. */
    paidShare: (): number => paidShare,
    /** Waits for every sandbox start in flight. */
    settle: async (): Promise<void> => {
      // oxlint-disable-next-line no-await-in-loop -- a start that settles can be followed by another one
      for (let starts = inFlight(); starts.length > 0; starts = inFlight()) await Promise.all(starts);
    },
    openRuns: (): string[] => [...open.keys()],
    unserved: (): number => unserved,
  };
}
