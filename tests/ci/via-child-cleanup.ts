// #3667. Exercise the pinned core's real --via supervisor without a live relay. Each bridge answers hello,
// keeps both pipes open, then sends no heartbeats. A retry must retire the old process, including on Windows.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

function silentBridge(dir: string): void {
  writeFileSync(join(dir, String(process.pid)), "");
  process.stdin.once("data", () => {
    const result = { core: { id: "f".repeat(32), name: "quiet" }, version: "0.1.22" };
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: 1, result }) + "\n");
  });
  process.stdin.resume();
  // Keep the child alive even on EOF. The safety stop bounds a failure without killing any unrelated process.
  const timer = setInterval(() => {
    if (!existsSync(dir) || existsSync(join(dir, "stop"))) clearInterval(timer);
  }, 100);
  setTimeout(() => process.exit(1), 60_000).unref();
}

function isLive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ESRCH") return false;
    throw error;
  }
}

async function until(condition: () => boolean, message: string): Promise<void> {
  const end = performance.now() + 20_000;
  const poll = async (): Promise<void> => {
    if (condition()) return;
    if (performance.now() > end) throw new Error(message);
    await Bun.sleep(100);
    return poll();
  };
  await poll();
}

const quote = (value: string) => (process.platform === "win32" ? `"${value}"` : `'${value.replaceAll("'", "'\\''")}'`);

async function check(): Promise<void> {
  const hc = process.env["HC_BIN"];
  if (!hc) throw new Error("Set HC_BIN to the pinned herdr-core binary");
  const root = mkdtempSync(join(tmpdir(), "via-"));
  const pids = join(root, "pids");
  const config = join(root, "config");
  mkdirSync(pids);
  mkdirSync(join(config, "herdr-core"), { recursive: true });
  writeFileSync(join(config, "herdr-core", "config.toml"), "machine_timeout = 0.8\n");
  const session = "retry-" + crypto.randomUUID().slice(0, 8);
  const env = {
    ...process.env,
    HC_SESSION: session,
    HC_HEARTBEAT_MS: "200",
    HC_SOCKET: process.platform === "win32" ? undefined : join(root, "core.sock"),
    XDG_STATE_HOME: join(root, "state"),
    XDG_RUNTIME_DIR: join(root, "run"),
    XDG_CONFIG_HOME: config,
  };
  const command = (...args: string[]) => execFileSync(hc, args, { env, timeout: 15_000, stdio: "pipe" });
  const children = () =>
    readdirSync(pids)
      .filter((name) => /^\d+$/.test(name))
      .map(Number);
  const live = () => children().filter(isLive).length;
  const bridge = [process.execPath, import.meta.path, "bridge", pids].map(quote).join(" ");
  const via = process.platform === "win32" ? bridge : "exec " + bridge;
  try {
    command("server", "start");
    assert.equal(live(), 0);
    command("machine", "add", "--name", "quiet", "--via", via);
    // One discovery probe plus the initial connection and at least three redials.
    await until(() => children().length >= 5, "the silent line was not redialed three times");
    await until(() => live() === 1, "previous bridge children survived the redial");
    const attempts = children().length;
    command("machine", "rm", "quiet");
    await until(() => live() === 0, "a bridge child survived removal");
    console.log(`via cleanup: ${attempts} launches, 0 before, 1 connected, 0 after removal`);
  } finally {
    writeFileSync(join(pids, "stop"), "");
    try {
      command("server", "stop");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
}

const directory = Bun.argv[3];
if (Bun.argv[2] === "bridge" && directory !== undefined) silentBridge(directory);
else await check();
