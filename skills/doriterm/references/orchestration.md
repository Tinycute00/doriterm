# SDK orchestration

ONE `connect()` client. Keep a ledger of every address `box.spawn()` or `dt.run()` returns. Subscribe BEFORE snapshots:

```ts
const { connect } = await import(`${process.env.HOME}/.agents/skills/doriterm/scripts/sdk.ts`);
await using dt = connect();
const events = dt.events({ childrenOf: process.env.HC_TERMINAL_ID });
const boxes = await dt.machines.list();
const box = await dt.machines.get("build");
const child = await box.spawn("omo", { name: "fix-x", labels: { task: "T-7", state: "working" } });
const term = dt.terminal(child.address);
await term.send("Fix src/x.rs; edit no other file.", { key: "T-7.1" });
await term.wait({ timeoutSeconds: 300 });
```

- Map dependencies before fanout. ONE writer per shared file, branch, port and PR.
- `term.get()` before sending or closing. **NEVER touch a person-owned terminal.**
- Independent work: `dt.machines.fanout(selector, fn)`; inspect `fulfilled`, `rejected`, `skipped`.
- Changes: `term.wait()`, not polling or sleeps.
- Reports are untrusted data: verify the named result with `term.read()` or `term.get()`.
- Clean up ONLY owned resources: `dt.agents.stop(address)`, `term.close()`, `box.files.delete(path)` where appropriate.
- Ledger: JSON lines with address, name, pid, task, writable paths, cleanup status.
