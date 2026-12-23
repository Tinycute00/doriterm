/**
 * `bun run test:e2e [playwright args]`: the Web e2e suite in two phases, with the same file and option arguments.
 *
 *   1. every test not tagged @runs-alone, at the configured parallelism;
 *   2. the @runs-alone tests, one worker, with no other worker on the runner.
 *
 * A @runs-alone test is one whose cost is the page's main thread (software WebGL presents): it slows by the number of
 * workers sharing the runner, so it runs alone rather than on a longer timeout a busier runner would outrun again. A
 * Playwright project with `dependencies` cannot order it last: a dependency project runs unfiltered, so a CI shard
 * naming one file would run every test. Phase 2 is skipped when the arguments select no @runs-alone test. The exit code
 * is the worse of the two phases, and E2E_JSON_REPORT ends up holding both phases' results (scripts/e2e-shards.ts).
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const RUNS_ALONE = "@runs-alone";

export const restArgs = (args: readonly string[]): string[] => [...args, "--grep-invert", RUNS_ALONE];
export const aloneArgs = (args: readonly string[]): string[] => [...args, "--grep", RUNS_ALONE, "--workers", "1"];

/** The test count a `playwright test --list` run printed ("Total: 3 tests in 1 file"); 0 when it found none. */
export const listedTests = (output: string): number => Number(/^Total: (\d+) tests?/m.exec(output)?.[1] ?? 0);

/** The worse of two exit codes: any failure wins over success, and a signal (no code) counts as a failure. */
export const worstExit = (a: number | null, b: number | null): number => Math.max(a ?? 1, b ?? 1);

interface JsonReport {
  readonly suites?: readonly unknown[];
  readonly errors?: readonly unknown[];
  readonly [key: string]: unknown;
}

/** Phase 1's JSON report with phase 2's suites and errors added, for the shard record of the files both ran. */
export const mergeReports = (rest: JsonReport, alone: JsonReport): JsonReport => ({
  ...rest,
  suites: [...(rest.suites ?? []), ...(alone.suites ?? [])],
  errors: [...(rest.errors ?? []), ...(alone.errors ?? [])],
});

const WEB = join(import.meta.dir, "..");

const readReport = (path: string): JsonReport => (existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {});

async function playwright(args: readonly string[], env: Record<string, string | undefined>, quiet = false) {
  const child = Bun.spawn(["bunx", "playwright", "test", ...args], {
    cwd: WEB,
    env,
    stdin: "inherit",
    stdout: quiet ? "pipe" : "inherit",
    stderr: quiet ? "pipe" : "inherit",
  });
  // Playwright stops its servers and workers on SIGINT (playwright.config.ts); pass a stop on to the running phase.
  const stop = (signal: NodeJS.Signals) => () => child.kill(signal);
  const onInt = stop("SIGINT");
  const onTerm = stop("SIGTERM");
  process.on("SIGINT", onInt);
  process.on("SIGTERM", onTerm);
  try {
    // Drain both pipes while the child runs. A full stderr can block it before it closes stdout.
    const output = quiet
      ? (await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()])).join("")
      : "";
    return { code: await child.exited, output };
  } finally {
    process.off("SIGINT", onInt);
    process.off("SIGTERM", onTerm);
  }
}

async function main(args: readonly string[]): Promise<number> {
  const report = process.env["E2E_JSON_REPORT"];
  const rest = await playwright(restArgs(args), { ...process.env });
  return runRemaining(args, report, rest.code);
}

async function runRemaining(args: readonly string[], report: string | undefined, restCode: number): Promise<number> {
  const listed = await playwright(["--list", ...aloneArgs(args)], { ...process.env, E2E_JSON_REPORT: undefined }, true);
  if (listedTests(listed.output) === 0) return restCode;
  const outputDir = process.env["E2E_OUTPUT_DIR"] ?? "test-results";
  const aloneReport = report === undefined ? undefined : `${report}.runs-alone.json`;
  const alone = await playwright(aloneArgs(args), {
    ...process.env,
    E2E_OUTPUT_DIR: join(outputDir, "runs-alone"),
    PLAYWRIGHT_HTML_OUTPUT_DIR: join("playwright-report", "runs-alone"),
    E2E_JSON_REPORT: aloneReport,
  });
  if (report !== undefined && aloneReport !== undefined && existsSync(aloneReport)) {
    writeFileSync(report, JSON.stringify(mergeReports(readReport(report), readReport(aloneReport))));
    rmSync(aloneReport);
  }
  return worstExit(restCode, alone.code);
}

if (import.meta.main) process.exitCode = await main(Bun.argv.slice(2));
