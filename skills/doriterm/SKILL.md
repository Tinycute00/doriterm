---
name: doriterm
description: "Use Doriterm for persistent terminals, remote machines, files, agents, browser panes, mesh and host operations. Prefer the typed SDK in scripts/sdk.ts for every workflow; it connects directly to the core and host sockets without shelling out."
metadata:
  version: "unreleased"
---

# Doriterm

**The SDK is the interface**: typed JSON-RPC; work survives caller/app exit. Only host install may need an external installer.

**WRITE ONE LARGE SDK CODE BLOCK PER STEP, NEVER A CHAIN OF TINY ONES.** Connect once, then check the machine, run the work, read the results back and clean up in that SAME block. WHEN IN DOUBT, MAKE THE BLOCK BIGGER.

**CHECK THE MACHINE'S RESOURCES BEFORE RUNNING ANYTHING ON IT.** `await box.stats()` FIRST, on every machine, every time: load, memory, disk. Loaded, or short on memory or disk: pick another machine or wait.

```ts
const { connect } = await import(`${process.env.HOME}/.agents/skills/doriterm/scripts/sdk.ts`);
await using dt = connect();
const box = await dt.machines.get("build");
const stats = await box.stats(); // BEFORE any work on this machine
if (stats.loadPerCore > 1) throw new Error(`build is loaded, pick another machine: ${JSON.stringify(stats)}`);
const result = await box.exec("bun test", { cwd: "/repo", timeoutSeconds: 120 });
console.log({ stats, exitCode: result.exitCode, timedOut: result.timedOut, stdout: result.stdout });
```

| Need | SDK |
|---|---|
| Machines, terminals | `dt.machines.list()`, `dt.terminals.list({ on, all, labels })`, `box.terminals.list()` |
| Run, inspect | `box.exec(command, options)`, `box.stats()` |
| Fan out | `dt.machines.fanout(selector, (box) => box.exec(...))`; inspect `fulfilled`, `rejected`, `skipped` |
| Persistent work | `box.spawn(command, { name, labels, cwd })`, then `dt.terminal(address)` |
| Read, wait, send, keys, label | `term.read(lines)`, `term.wait(options)`, `term.send(text, options)`, `term.keys("down", "enter")`, `term.label(labels)` |
| Files | `box.files.read/write/edit/list/glob/grep/delete`; bytes: `readBytes` |
| Browser, ports | `dt.browser.*`, `dt.net.forward()`, `dt.net.connect()` |
| Mesh, host | `dt.host.status()`, `dt.mesh.status/enroll/invite/join/previewRevoke/revoke/leave/rename()` |
| Window (not labels) | `dt.workspace.spaces({ on })`, `show(term, space, { name })`, `move(tabs, space)`, `hide(tab)`, `renameTab(tab, name)` (`open(folder)` = folder); `panes/panels/viewer/sessions.*` |
| Agents, waiting questions | `dt.agents.tree/children/stop/waiting/answer()` |

`await using` closes subscriptions at scope exit; spawned jobs stay alive. Shared client: `await dt.close()`. Import `scripts/sdk.ts`, NEVER `src/`.

## Safety

- Touch ONLY terminals and jobs you started or were given by name.
- `dt.events()` BEFORE state snapshots. `term.wait()`, never sleep loops.
- Invite links and host keys stay in private files: `dt.mesh.invite(path)` writes a 0600 invite, returns metadata, never the link.
- Destructive mesh: preview, approval, then `dt.mesh.revoke(preview)` / `dt.mesh.leave(preview)`.

## Long jobs and agents

Start with `box.spawn(...)` or `dt.run(...)`; record the address. Send ONE message with a stable `key` and `expect` occupant when needed, then `term.wait(...)`:

```ts
const term = await box.spawn("omo", { name: "review", cwd: "~/repo", labels: { task: "review" } });
await dt.terminal(term.address).send("Review src/x.ts.", { key: "review.1" });
await dt.terminal(term.address).wait({ timeoutSeconds: 300 });
```

`references/sdk.md`: signatures, returns, errors. Topics under `references/`: `browser`, `gui`, `mesh`, `host`, `window`, `recipes`, `orchestration`, `bunshin`, `omo`. Build NO workflow on raw CLI syntax.
