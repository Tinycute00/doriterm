/**
 * What the OS says about a process, for OSC 7577's pid checks: who runs it, its parent, when it started (a pid given to
 * a new process reads as another), and its working directory. None of this is security, as the spec says: it catches
 * mistakes, such as a report for a process outside the terminal or one that runs as another user.
 */
import { readFileSync, readlinkSync } from "node:fs";

export interface ProcessFacts {
  readonly uid: number;
  readonly ppid: number;
  /** An opaque start stamp: equal for the same process, different for a reused pid. */
  readonly started: string;
  /** Undefined when the OS does not say or when the caller asked to skip the cwd lookup. */
  readonly cwd: string | undefined;
}

export interface ProcessFactsOptions {
  /** Whether to resolve the process's working directory (default true). */
  readonly cwd?: boolean;
}

export type FactsOf = (pid: number, options?: ProcessFactsOptions) => Promise<ProcessFacts | undefined>;

/** The most parents walked looking for an ancestor; deeper than any terminal's process tree. */
const MAX_DEPTH = 64;

function linuxStat(pid: number): { readonly ppid: number; readonly started: string } | undefined {
  let stat: string;
  try {
    stat = readFileSync(`/proc/${pid}/stat`, "utf8");
  } catch {
    return undefined;
  }
  // The command name sits in parentheses and may hold spaces or parentheses itself: fields count from the last ')'.
  const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
  const state = fields[0];
  const ppid = Number(fields[1]);
  const started = fields[19];
  if (state === "Z" || started === undefined || !Number.isInteger(ppid)) return undefined;
  return { ppid, started };
}

function linuxFacts(pid: number, options?: ProcessFactsOptions): ProcessFacts | undefined {
  const stat = linuxStat(pid);
  if (stat === undefined) return undefined;
  let status: string;
  try {
    status = readFileSync(`/proc/${pid}/status`, "utf8");
  } catch {
    return undefined;
  }
  const uid = Number(/^Uid:\s+(\d+)/m.exec(status)?.[1]);
  if (!Number.isInteger(uid)) return undefined;
  let cwd: string | undefined;
  if (options?.cwd !== false) {
    try {
      cwd = readlinkSync(`/proc/${pid}/cwd`);
    } catch {
      cwd = undefined;
    }
  }
  return { uid, ppid: stat.ppid, started: stat.started, cwd };
}

function linuxStarts(pids: readonly number[]): ReadonlyMap<number, string> {
  const starts = new Map<number, string>();
  for (const pid of new Set(pids)) {
    if (!Number.isInteger(pid) || pid <= 0) continue;
    const stat = linuxStat(pid);
    if (stat !== undefined) starts.set(pid, stat.started);
  }
  return starts;
}

async function output(argv: readonly string[]): Promise<string> {
  const child = Bun.spawn([...argv], { stdin: "ignore", stdout: "pipe", stderr: "ignore" });
  const [text] = await Promise.all([new Response(child.stdout).text(), child.exited]);
  return text;
}

async function runWithStderr(
  argv: readonly string[],
): Promise<{ readonly stdout: string; readonly stderr: string; readonly exitCode: number }> {
  const child = Bun.spawn([...argv], { stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { stdout, stderr, exitCode };
}

/** macOS (and other BSDs) have no /proc: ps for the user, parent and start, lsof only when the caller needs cwd. */
async function psFacts(pid: number, options?: ProcessFactsOptions): Promise<ProcessFacts | undefined> {
  const line = (await output(["ps", "-o", "uid=,ppid=,stat=,lstart=", "-p", String(pid)])).trim();
  const match = /^(\d+)\s+(\d+)\s+(\S+)\s+(.+)$/.exec(line);
  if (match === null || match[3]?.startsWith("Z") === true) return undefined;
  let cwd: string | undefined;
  if (options?.cwd !== false) {
    const cwdLine = (await output(["lsof", "-a", "-p", String(pid), "-d", "cwd", "-Fn"]))
      .split("\n")
      .find((each) => each.startsWith("n"));
    cwd = cwdLine?.slice(1);
  }
  return { uid: Number(match[1]), ppid: Number(match[2]), started: match[4] ?? "", cwd };
}

function parsePsStarts(text: string): Map<number, string> {
  const starts = new Map<number, string>();
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line === "") continue;
    const match = /^(\d+)\s+(\S+)\s+(.+)$/.exec(line);
    if (match === null || match[2]?.startsWith("Z") === true) continue;
    const pid = Number(match[1]);
    const started = match[3];
    if (Number.isInteger(pid) && started !== undefined) starts.set(pid, started);
  }
  return starts;
}

async function psStarts(pids: readonly number[]): Promise<ReadonlyMap<number, string>> {
  const unique = [...new Set(pids.filter((pid) => Number.isInteger(pid) && pid > 0))];
  if (unique.length === 0) return new Map();
  const { stdout, stderr, exitCode } = await runWithStderr(["ps", "-o", "pid=,stat=,lstart=", "-p", unique.join(",")]);
  const parsed = parsePsStarts(stdout);
  if (parsed.size > 0 || exitCode === 0 || unique.length === 1 || stderr.trim() === "") return parsed;
  // macOS ps rejects the entire -p list when any single pid exceeds PID_MAX; retry individually so live pids still answer.
  const entries = await Promise.all(
    unique.map(async (pid) => {
      const text = await output(["ps", "-o", "pid=,stat=,lstart=", "-p", String(pid)]);
      return [pid, parsePsStarts(text).get(pid)] as const;
    }),
  );
  return new Map(entries.flatMap(([pid, started]) => (started === undefined ? [] : [[pid, started]])));
}

/** The facts of a live process, or undefined for one that is gone (or a zombie). */
export const processFacts: FactsOf = (pid, options) =>
  process.platform === "linux" ? Promise.resolve(linuxFacts(pid, options)) : psFacts(pid, options);

/** Start stamps of live (non-zombie) processes in one batch, without looking up working directories. */
export const processStarts = (pids: readonly number[]): Promise<ReadonlyMap<number, string>> =>
  process.platform === "linux" ? Promise.resolve(linuxStarts(pids)) : psStarts(pids);

/** Whether `pid` is `root` or one of its descendants. */
export async function descends(pid: number, root: number, factsOf: FactsOf = processFacts): Promise<boolean> {
  let at = pid;
  for (let depth = 0; depth < MAX_DEPTH; depth += 1) {
    if (at === root) return true;
    if (at <= 1) return false;
    // oxlint-disable-next-line no-await-in-loop -- each step asks for the parent the previous step found
    const facts = await factsOf(at, { cwd: false });
    if (facts === undefined) return false;
    at = facts.ppid;
  }
  return false;
}
