// The E2B side of the dispatcher (dispatcher.ts's Sandboxes): a sandbox from the doriterm-ci template that starts the
// job's JIT runner, and its end. Kept apart so the dispatcher's tests never load the E2B SDK.
import { CommandExitError, Sandbox } from "e2b";
import type { Sandboxes } from "./dispatcher.ts";
import { sandboxTimeoutMs, TEMPLATE } from "./naming.ts";

export function e2bSandboxes(): Sandboxes {
  const made = new Map<string, Sandbox>();
  return {
    create: async (metadata, idempotencyKey) => {
      // The same key on every attempt: a create whose reply was lost returns the sandbox it made, never a second one.
      const sandbox = await Sandbox.create(TEMPLATE, {
        timeoutMs: sandboxTimeoutMs(metadata.job),
        metadata,
        idempotencyKey,
      });
      made.set(sandbox.sandboxId, sandbox);
      return sandbox.sandboxId;
    },
    startRunner: async (sandboxId, jit) => {
      const sandbox = made.get(sandboxId) ?? (await Sandbox.connect(sandboxId));
      made.delete(sandboxId);
      // A JIT runner takes one job and exits; the command is followed to its end (no command timeout), so the dispatcher
      // ends the sandbox the moment the job's runner is done instead of at the next read of the job.
      const runner = await sandbox.commands.run('cd ~/actions-runner && exec ./run.sh --jitconfig "$JIT"', {
        background: true,
        envs: { JIT: jit },
        timeoutMs: 0,
        retainOutput: false,
      });
      // An exit, clean or not, ends the runner. A lost stream says nothing about it: the read of the job stays the backstop.
      return {
        exited: runner.wait().then(
          () => true,
          (error: unknown) => error instanceof CommandExitError,
        ),
      };
    },
    kill: async (sandboxId) => {
      made.delete(sandboxId);
      await Sandbox.kill(sandboxId);
    },
  };
}
