#!/usr/bin/env bun
/** Only breaks, judges and repairs, before anybody waits for the app to be built (#5093). */
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  breakSquirrel,
  forgetKey,
  KEYCHAIN_ENTRY,
  mountReadOnly,
  passwordWindow,
  READ_ONLY,
  repairSquirrel,
  unmount,
} from "./proof-faults-mac.ts";
import { finish, proofCase, record } from "./proof-kit.ts";

const temporary = process.env["RUNNER_TEMP"] ?? "/tmp";
const root = join(temporary, "proof-dry");
mkdirSync(root, { recursive: true });
const writes = (folder: string): string => {
  try {
    writeFileSync(join(folder, "probe"), "");
    rmSync(join(folder, "probe"));
    return "writes";
  } catch (error) {
    return (error as NodeJS.ErrnoException).code ?? String(error);
  }
};

await proofCase("dry run: Squirrel's folder broken and repaired", async () => {
  const folder = join(homedir(), "Library", "Caches", "proof-dry.ShipIt");
  breakSquirrel(folder);
  const during = writes(folder);
  repairSquirrel(folder);
  const after = writes(folder);
  rmSync(folder, { recursive: true });
  return {
    seen: `broken: ${during} | repaired: ${after}`,
    wrong: [during === "writes" && "not broken", after !== "writes" && "not repaired"],
  };
});
await proofCase("dry run: a read-only volume", async () => {
  const source = join(root, "source");
  mkdirSync(source, { recursive: true });
  copyFileSync("/bin/echo", join(source, "small"));
  mountReadOnly(source, join(root, "small.dmg"));
  const during = writes(READ_ONLY);
  const runs = spawnSync(join(READ_ONLY, "small"), ["runs"], { encoding: "utf8" }).stdout?.trim() ?? "";
  const gone = unmount() && !existsSync(READ_ONLY);
  return {
    seen: `mounted: ${during}, a program there ${runs || "does not run"} | unmounted: ${gone}`,
    wrong: [
      during === "writes" && "it can be written to",
      runs !== "runs" && "nothing runs there",
      !gone && "still there",
    ],
  };
});
await proofCase("dry run: a folder that may not be written to", async () => {
  const folder = join(root, "shut");
  mkdirSync(folder, { recursive: true });
  chmodSync(folder, 0o555);
  const during = writes(folder);
  chmodSync(folder, 0o755);
  const after = writes(folder);
  return {
    seen: `shut: ${during} | open again: ${after}`,
    wrong: [during === "writes" && "not shut", after !== "writes" && "not open again"],
  };
});
await proofCase("dry run: the keychain entry is forgotten without a question", async () => {
  execFileSync("security", ["add-generic-password", "-s", KEYCHAIN_ENTRY, "-a", "Doriterm", "-w", "proof"]);
  forgetKey();
  const left = spawnSync("security", ["find-generic-password", "-s", KEYCHAIN_ENTRY]).status === 0;
  return {
    seen: left ? "still there" : "gone",
    wrong: [left && "still there", passwordWindow() && "a password window"],
  };
});
// Squirrel takes an update only when it meets the requirement of the app that runs.
await proofCase("dry run: one certificate's signature is taken for the other version, nobody's is not", async () => {
  const chain = join(temporary, "proof.keychain-db");
  const [first, second, nobody] = ["first", "second", "nobody"].map((name) => join(root, name)) as [
    string,
    string,
    string,
  ];
  copyFileSync("/bin/echo", first);
  copyFileSync("/bin/cat", second);
  copyFileSync("/bin/cat", nobody);
  for (const file of [first, second])
    execFileSync("codesign", [
      "--force",
      "--keychain",
      chain,
      "--identifier",
      "proof.dry",
      "--sign",
      "Doriterm proof",
      file,
    ]);
  execFileSync("codesign", ["--force", "--identifier", "proof.dry", "--sign", "-", nobody]);
  const shown = spawnSync("codesign", ["--display", "--requirements", "-", first], { encoding: "utf8" });
  const requirement = /designated => (.+)/.exec(`${shown.stdout}${shown.stderr}`)?.[1] ?? "";
  const meets = (file: string): boolean => spawnSync("codesign", ["--verify", `-R=${requirement}`, file]).status === 0;
  const [other, none] = [meets(second), meets(nobody)];
  return {
    seen: `${requirement} | the other version: ${other}, signed by nobody: ${none}`,
    wrong: [
      requirement === "" && "no requirement",
      !other && "the other version is refused",
      none && "nobody's signature is taken",
    ],
  };
});
record("dry run: password window", passwordWindow() ? "SecurityAgent runs" : "none");
rmSync(root, { recursive: true, force: true });
finish();
