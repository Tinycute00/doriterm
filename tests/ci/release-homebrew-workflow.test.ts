import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { evaluate, type Run } from "./gh-expression.ts";

type WorkflowStep = {
  readonly id?: string;
  readonly name?: string;
  readonly if?: string;
  readonly uses?: string;
  readonly run?: string;
  readonly "continue-on-error"?: boolean | string;
  readonly with?: Readonly<Record<string, unknown>>;
};

type HomebrewJob = {
  readonly if?: string;
  readonly env?: Readonly<Record<string, string>>;
  readonly steps?: readonly WorkflowStep[];
};

type ReleaseWorkflow = {
  readonly jobs: {
    readonly homebrew?: HomebrewJob;
  };
};

const RELEASE_YML = join(import.meta.dir, "..", "..", ".github", "workflows", "release.yml");
const STATUS_FN_RE = /\b(?:success|failure|cancelled|always)\s*\(/;

function loadHomebrewJob(): HomebrewJob {
  const parsed = Bun.YAML.parse(readFileSync(RELEASE_YML, "utf8")) as ReleaseWorkflow;
  const job = parsed.jobs.homebrew;
  if (job === undefined) throw new Error("release.yml has no homebrew job");
  return job;
}

function stepRuns(step: WorkflowStep, run: Run): boolean {
  const condition = step.if;
  if (condition === undefined) return (run.status ?? "success") === "success";
  const expr = STATUS_FN_RE.test(condition) ? condition : `success() && (${condition})`;
  const value = evaluate(expr, run);
  return value !== false && value !== 0 && value !== "" && value !== null;
}

const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
  tempDirs.length = 0;
});

function runBashStep(
  script: string,
  env: Readonly<Record<string, string>>,
): { readonly code: number; readonly stdout: string; readonly summary: string } {
  const dir = mkdtempSync(join(tmpdir(), "release-homebrew-step-"));
  tempDirs.push(dir);
  const summaryPath = join(dir, "summary.md");
  writeFileSync(summaryPath, "");
  const result = Bun.spawnSync(["bash", "--noprofile", "--norc", "-e", "-o", "pipefail", "-c", script], {
    cwd: dir,
    env: {
      PATH: process.env["PATH"] ?? "",
      GITHUB_STEP_SUMMARY: summaryPath,
      VERSION: "0.1.128",
      ...env,
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  if (result.exitCode === null) throw new Error(`bash terminated by ${result.signalCode}`);
  return {
    code: result.exitCode,
    stdout: `${result.stdout.toString()}${result.stderr.toString()}`,
    summary: readFileSync(summaryPath, "utf8"),
  };
}

function renderSummaryScript(
  script: string,
  values: { readonly jobStatus: string; readonly caskChanged: string },
): string {
  return script
    .replaceAll("${{ job.status }}", values.jobStatus)
    .replaceAll("${{ steps.cask.outputs.changed || 'no' }}", values.caskChanged);
}

test("when vars.HOMEBREW_TAP_APP_ID is unset, the cask job skips every update step, emits a warning, and records #4653 cask NOT updated in the summary", () => {
  const job = loadHomebrewJob();
  expect(job.if).toBe("github.event_name == 'push' && needs.version.outputs.prerelease == 'false'");
  expect(job.env?.["HOMEBREW_TAP_APP_ID"]).toBe("${{ vars.HOMEBREW_TAP_APP_ID }}");

  const steps = job.steps ?? [];
  const unconfigured: Run = {
    status: "success",
    contexts: {
      vars: { HOMEBREW_TAP_APP_ID: "" },
      steps: { cask: { outputs: { changed: "" } } },
    },
  };

  const executed = steps.filter((step) => stepRuns(step, unconfigured));
  expect(executed.map((step) => step.name)).toEqual([
    "Warn when Homebrew tap app is not configured",
    "Workflow summary",
  ]);

  const warnStep = executed[0];
  const summaryStep = executed[1];
  if (warnStep?.run === undefined || summaryStep?.run === undefined) {
    throw new Error("Expected runnable warning and summary steps");
  }

  const warnResult = runBashStep(warnStep.run, { HOMEBREW_TAP_APP_ID: "" });
  expect(warnResult.code).toBe(0);
  expect(warnResult.stdout).toContain("::warning");
  expect(warnResult.stdout).toContain("#4653");
  expect(warnResult.stdout).toContain("cask NOT updated");

  const summaryScript = renderSummaryScript(summaryStep.run, { jobStatus: "success", caskChanged: "no" });
  const summaryResult = runBashStep(summaryScript, { HOMEBREW_TAP_APP_ID: "" });
  expect(summaryResult.code).toBe(0);
  expect(summaryResult.summary).toContain("#4653");
  expect(summaryResult.summary).toContain("cask NOT updated");
});

test("when vars.HOMEBREW_TAP_APP_ID is configured, all update steps run with scoped App token inputs and every error fails the job", () => {
  const job = loadHomebrewJob();
  const steps = job.steps ?? [];

  const configuredChanged: Run = {
    status: "success",
    contexts: {
      vars: { HOMEBREW_TAP_APP_ID: "Iv23liConfigured" },
      steps: { cask: { outputs: { changed: "true" } } },
    },
  };

  const warnStep = steps.find((step) => step.name === "Warn when Homebrew tap app is not configured");
  const summaryStep = steps.find((step) => step.name === "Workflow summary");
  const updateSteps = steps.filter((step) => step !== warnStep && step !== summaryStep);
  expect(warnStep).toBeDefined();
  expect(summaryStep).toBeDefined();
  expect(updateSteps.map((step) => step.name ?? step.uses?.split("@")[0])).toEqual([
    "actions/checkout",
    "oven-sh/setup-bun",
    "Read the release's checksums and GitHub's digests",
    "Mint a short-lived token for code-yeongyu/homebrew-tap",
    "actions/checkout",
    "Move the cask to this release",
    "Push the cask to the tap",
  ]);

  if (warnStep !== undefined) expect(stepRuns(warnStep, configuredChanged)).toBe(false);
  for (const step of updateSteps) {
    expect(stepRuns(step, configuredChanged)).toBe(true);
    expect(step["continue-on-error"]).toBeUndefined();
  }

  const tokenStep = updateSteps.find((step) => step.uses?.startsWith("actions/create-github-app-token@"));
  expect(tokenStep?.id).toBeTruthy();
  expect(tokenStep?.with).toEqual({
    "client-id": "${{ vars.HOMEBREW_TAP_APP_ID }}",
    "private-key": "${{ secrets.HOMEBREW_TAP_APP_PRIVATE_KEY }}",
    owner: "code-yeongyu",
    repositories: "homebrew-tap",
    "permission-contents": "write",
  });

  const tapCheckout = updateSteps.find(
    (step) => step.uses?.startsWith("actions/checkout@") && step.with?.["repository"] === "code-yeongyu/homebrew-tap",
  );
  expect(tapCheckout?.with?.["token"]).toBe(`\${{ steps.${tokenStep?.id ?? ""}.outputs.token }}`);
  expect(JSON.stringify(job)).not.toContain("HOMEBREW_TAP_TOKEN");

  const configuredFailed: Run = { ...configuredChanged, status: "failure" };
  for (const step of updateSteps) expect(stepRuns(step, configuredFailed)).toBe(false);
  if (summaryStep?.run === undefined) throw new Error("Expected runnable Workflow summary step");
  expect(stepRuns(summaryStep, configuredFailed)).toBe(true);

  const summaryScript = renderSummaryScript(summaryStep.run, { jobStatus: "failure", caskChanged: "no" });
  const summaryResult = runBashStep(summaryScript, { HOMEBREW_TAP_APP_ID: "Iv23liConfigured" });
  expect(summaryResult.code).toBe(0);
  expect(summaryResult.summary).toContain("| Job status | failure |");
  expect(summaryResult.summary).not.toContain("cask NOT updated");
});
