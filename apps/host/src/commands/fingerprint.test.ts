import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PRIVATE_STATE_REFUSED_EXIT_CODE } from "../state/private-state-refused.ts";
import { exposeToOthers } from "../testing/private-file.ts";
import { fingerprintCommand } from "./fingerprint.ts";

const CLI = join(import.meta.dir, "..", "cli.ts");

const scratch: string[] = [];
afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function fingerprint(stateDir: string): string {
  let text = "";
  fingerprintCommand(["--state-dir", stateDir], (chunk) => void (text += chunk));
  return text;
}

async function runCli(stateDir: string) {
  const child = Bun.spawn([process.execPath, CLI, "fingerprint", "--state-dir", stateDir], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { code, stdout, stderr };
}

describe("doriface-host fingerprint (#406)", () => {
  test("prints the same fingerprint when a new process reloads the keys", async () => {
    const dir = mkdtempSync(join(tmpdir(), "dh-fp-"));
    scratch.push(dir);
    const first = fingerprint(dir);
    expect(first).toMatch(/^([0-9A-F]{4} ){9}[0-9A-F]{4}\n$/);
    const second = await runCli(dir);
    expect(second.code).toBe(0);
    expect(second.stdout).toBe(first);
  });

  test("a key file opened to others is refused with the file and the fix, never the usage, and not as exit 2", async () => {
    const dir = mkdtempSync(join(tmpdir(), "dh-fp-"));
    scratch.push(dir);
    fingerprint(dir);
    exposeToOthers(join(dir, "host-keys.json"), "644");
    const refused = await runCli(dir);
    expect(refused.code).toBe(PRIVATE_STATE_REFUSED_EXIT_CODE);
    expect(refused.stderr).toContain("host-keys.json");
    expect(refused.stderr).not.toContain("usage:");
    expect(refused.stdout).toBe("");
  });
});
