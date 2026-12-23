#!/usr/bin/env bun
/** Only locks, judges and repairs a small program, before anybody waits for the app to be built (#5093). */
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { bunOpens, FAULTS, holders, refusal, removeFolder } from "./proof-faults-windows.ts";
import { finish, proofCase } from "./proof-kit.ts";

const folder = join(process.env["LOCALAPPDATA"] ?? "", "@proof-dry-run");
const file = join(folder, "pending", "small-setup.exe");
/**
 * The error a start of the file gives, which decides what electron-updater does next. Node hands only a few errors to the
 * event and throws the others at once.
 */
const starts = (): string =>
  execFileSync(
    "node",
    [
      "-e",
      `try { const p = require("child_process").spawn(process.argv[1], ["/?"], { stdio: "ignore" }); p.on("error", (e) => console.log("event " + e.code)); p.on("spawn", () => console.log("starts")); } catch (e) { console.log("throws " + e.code); }`,
      file,
    ],
    { encoding: "utf8" },
  ).trim();

for (const [what, fault] of FAULTS) {
  // oxlint-disable-next-line no-await-in-loop -- one file, one case after the other
  await proofCase(`dry run: installer ${what}`, async () => {
    await removeFolder(folder);
    mkdirSync(join(folder, "pending"), { recursive: true });
    copyFileSync(join(process.env["SystemRoot"] ?? "", "System32", "where.exe"), file);
    const before = refusal(file);
    const repair = await fault(file);
    let during: string | null;
    let started: string;
    let seen: string;
    try {
      during = refusal(file);
      started = starts();
      seen = `the app's check: ${during ?? "opens it"} | Bun: ${bunOpens(file)} | start: ${started} | ${holders(file)}`;
    } finally {
      await repair();
    }
    await repair();
    const after = refusal(file);
    const again = starts();
    await removeFolder(folder);
    return {
      seen: `${seen} | after the repair: ${after ?? "opens"}, ${again}`,
      wrong: [
        before !== null && `refused before the fault: ${before}`,
        during === null && "the app's check does not see the fault",
        started === "starts" && "it starts in spite of the fault",
        after !== null && "still refused after the repair",
        again !== "starts" && "does not start after the repair",
      ],
    };
  });
}
await proofCase("dry run: a folder that stays held names its holder", async () => {
  mkdirSync(join(folder, "pending"), { recursive: true });
  copyFileSync(join(process.env["SystemRoot"] ?? "", "System32", "where.exe"), file);
  const repair = await (FAULTS[0]?.[1] ?? (() => Promise.reject(new Error("no fault"))))(file);
  const said = await removeFolder(folder, 2_000).then(
    () => "removed",
    (error: unknown) => String(error),
  );
  await repair();
  await removeFolder(folder);
  return { seen: said, wrong: [!/held by powershell\.exe \d+/i.test(said) && "the holder is not named"] };
});
finish();
