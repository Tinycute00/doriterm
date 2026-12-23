import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HcPipe } from "./hc-pipe.ts";
import { spawnHcLink } from "./mesh/hc-machines.ts";

const dir = mkdtempSync(join(tmpdir(), "dh-dying-child-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const hc = join(dir, "hc");
writeFileSync(hc, "#!/bin/sh\nexec sleep 60\n", { mode: 0o755 });

/** More than the stream keeps back, so the write itself meets the closed pipe. */
const PASTE = new Uint8Array(200_000);

/** What reached the process as an unhandled rejection, which ends a host, while `run` ran. */
async function escaping(run: () => Promise<void>): Promise<readonly unknown[]> {
  const escaped: unknown[] = [];
  const onEscape = (reason: unknown): void => void escaped.push(reason);
  process.on("unhandledRejection", onEscape);
  try {
    await run();
    await new Promise((resolve) => setImmediate(resolve));
  } finally {
    process.off("unhandledRejection", onEscape);
  }
  return escaped;
}

/** Ends the child before this process can have read that it is gone, as a core that dies between two pastes does. */
function die(pid: number): void {
  process.kill(pid, "SIGKILL");
  Bun.sleepSync(20);
}

test.skipIf(process.platform === "win32").each([
  [
    "a host's own line",
    async () => {
      const link = spawnHcLink({ hc });
      const closed = new Promise<Error | undefined>((resolve) => link.onClose(resolve));
      die(link.pid);
      link.send(PASTE);
      expect((await closed)?.message).toMatch(/EPIPE|exited with status/);
      expect(() => link.send(PASTE)).toThrow("stdin is closed");
    },
  ],
  [
    "a host's own line, given a small write and closed at once,",
    async () => {
      const link = spawnHcLink({ hc });
      const closed = new Promise<Error | undefined>((resolve) => link.onClose(resolve));
      die(link.pid);
      // Kept back by the stream, so it meets the closed pipe when it is flushed and when the input ends.
      link.send(new Uint8Array(100));
      link.close();
      expect(await closed).toBeInstanceOf(Error);
    },
  ],
  [
    "a host's own line, closed with a write still waiting,",
    async () => {
      const link = spawnHcLink({ hc });
      const closed = new Promise<Error | undefined>((resolve) => link.onClose(resolve));
      link.send(new Uint8Array(3_000_000));
      link.close();
      die(link.pid);
      expect(await closed).toBeInstanceOf(Error);
    },
  ],
  [
    "a client's pipe",
    async () => {
      const pipe = new HcPipe({ hc, log: () => undefined });
      pipe.onData(() => undefined);
      const closed = new Promise<void>((resolve) => pipe.onClose(resolve));
      die(pipe.pid);
      await expect(pipe.send(PASTE)).rejects.toThrow("EPIPE");
      await closed;
    },
  ],
])("%s whose hc connect dies while it is written to closes, and the host goes on", async (_, run) => {
  expect(await escaping(run)).toEqual([]);
});
