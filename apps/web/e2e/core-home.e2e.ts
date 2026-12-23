import { existsSync, realpathSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "./fixtures.ts";
import { addExtraCore } from "./extra-core.ts";
import { MACHINE_NAME } from "./machine.ts";
import { hcOn } from "./machine-switch.ts";

/** What `sh -c <script>` prints on a core, run through `hc exec` (`--on` a machine the e2e core added). */
function shOn(script: string, machine?: string): string {
  const on = machine === undefined ? [] : ["--on", machine];
  const out = hcOn("host", ["exec", ...on, "--json", "--", "sh", "-c", script]);
  const parsed: unknown = JSON.parse(out);
  const said = typeof parsed === "object" && parsed !== null ? Reflect.get(parsed, "stdout") : undefined;
  if (typeof said !== "string") throw new Error(`hc exec printed no stdout: ${out}`);
  return Buffer.from(said, "base64").toString();
}

// Every core the e2e starts runs with a HOME of its own under the run's temp dir: a spec that writes under ~ through
// `hc exec` or a terminal never reaches the account running the suite (#3220).
test("the e2e core, its machine and an extra core each run with a HOME of their own, and ~ writes stay there (#3220)", () => {
  const extra = addExtraCore("home-probe");
  try {
    for (const machine of [undefined, MACHINE_NAME, "home-probe"]) {
      const probe = `probe-3220-${crypto.randomUUID().slice(0, 8)}`;
      const home = shOn(`touch "$HOME/${probe}" && printf %s "$HOME"`, machine);
      // A core's root may be the temp dir as named or resolved (macOS: /var is a link into /private/var).
      const underTmp = [tmpdir(), realpathSync(tmpdir())].some((dir) => home.startsWith(dir));
      expect(underTmp, `${machine ?? "the e2e core"}'s HOME ${home}`).toBe(true);
      expect(home).not.toBe(homedir());
      expect(existsSync(join(home, probe))).toBe(true);
      expect(existsSync(join(homedir(), probe))).toBe(false);
    }
  } finally {
    extra.remove();
  }
});
