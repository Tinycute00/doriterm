// Throwaway, never merged (#5181): does a host stay up when its core is stopped in an orderly way while clients paste?
// bun proof-dying-core.ts <label> <hosts> <seconds it may take> <host command...>
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HELLO, rpcFrame } from "../../../host/src/testing/hc-session.ts";
import { openWsClient } from "../../../host/src/testing/ws-client.ts";

const [label = "", hosts = "8", limit = "120", ...command] = process.argv.slice(2);
const hc = process.env["HC_BIN"] ?? "";
const PASTE = "x".repeat(200_000);
const began = Date.now();
const reasons = new Map<string, number>();
let stayed = 0;
let ended = 0;
let unread = 0;
let stops = 0;
const STOPS = 8;

async function one(): Promise<void> {
  const home = mkdtempSync(join(tmpdir(), "dc-"));
  const name = `dc-${crypto.randomUUID().slice(0, 8)}`;
  const token = "t".repeat(43);
  const env: Record<string, string | undefined> = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    LOCALAPPDATA: join(home, "local"),
    APPDATA: join(home, "roaming"),
    XDG_STATE_HOME: join(home, "state"),
    XDG_RUNTIME_DIR: join(home, "run"),
    HC_SESSION: name,
    HC_BIN: hc,
    DORIFACE_HC_AUTO_UPDATE: "0",
    DORITERM_DISABLE_TELEMETRY: "1",
    ...(process.platform === "win32" ? {} : { HC_SOCKET: join(home, "c.sock") }),
  };
  const args = [
    "--listen",
    "127.0.0.1:0",
    "--session",
    name,
    "--hc",
    hc,
    "--token",
    token,
    "--state-dir",
    join(home, "host"),
    "--no-relay",
  ];
  const host = Bun.spawn([...command, ...args], { env, stdin: "ignore", stdout: "ignore", stderr: "pipe" });
  let log = "";
  const url = Promise.withResolvers<string>();
  url.promise.catch(() => undefined);
  void (async () => {
    for await (const text of host.stderr.pipeThrough(new TextDecoderStream())) {
      log += text;
      const found = /ws:\/\/127\.0\.0\.1:\d+\/v1\/hc/.exec(log)?.[0];
      if (found !== undefined) url.resolve(found);
    }
    url.reject(new Error(`no address: ${log.slice(-400)}`));
  })();
  try {
    const at = await url.promise;
    // Each stop is one chance: a write must be under way just then. The next client starts the core again.
    const stopFrom = async (stop: number): Promise<number | undefined> => {
      if (stop > STOPS) return undefined;
      const sockets = await Promise.all(
        Array.from({ length: 8 }, async () => {
          const { socket, reader } = await openWsClient(at, token);
          socket.send(HELLO as Uint8Array<ArrayBuffer>);
          await reader.line();
          socket.send(
            rpcFrame(1, "terminal.run", {
              argv: process.platform === "win32" ? ["cmd"] : ["cat"],
              bg: true,
            }) as Uint8Array<ArrayBuffer>,
          );
          const { result, error } = JSON.parse(new TextDecoder().decode((await reader.frame()).subarray(9)));
          if (result === undefined) throw new Error(`no terminal: ${JSON.stringify(error)}`);
          let id = 2;
          const next = (): void => {
            if (socket.readyState !== WebSocket.OPEN) return;
            if (socket.bufferedAmount < 4 * PASTE.length)
              socket.send(
                rpcFrame(id++, "terminal.send", { terminal: result.address, text: PASTE }) as Uint8Array<ArrayBuffer>,
              );
            setImmediate(next);
          };
          next();
          await reader.frame();
          return socket;
        }),
      );
      const closed = Promise.all(
        sockets.map(
          (socket) =>
            new Promise<void>((resolve) =>
              socket.readyState === WebSocket.CLOSED ? resolve() : socket.addEventListener("close", () => resolve()),
            ),
        ),
      );
      const stopping = Bun.spawn([hc, "server", "stop"], { env, stdout: "ignore", stderr: "pipe" });
      if ((await stopping.exited) !== 0)
        throw new Error(`the core did not stop: ${(await new Response(stopping.stderr).text()).slice(0, 200)}`);
      stops += 1;
      await Promise.race([closed, host.exited, Bun.sleep(8000)]);
      const code = await Promise.race([host.exited, Bun.sleep(300).then(() => undefined)]);
      for (const socket of sockets) socket.close();
      return code ?? stopFrom(stop + 1);
    };
    const code = await stopFrom(1);
    if (code === undefined) stayed += 1;
    else {
      ended += 1;
      const why =
        `exit ${code}: ${/E[A-Z]{3,}: [^\n]*/.exec(log.slice(-3000))?.[0] ?? log.trim().split("\n").at(-1) ?? ""}`.slice(
          0,
          160,
        );
      reasons.set(why, (reasons.get(why) ?? 0) + 1);
    }
  } catch (error) {
    unread += 1;
    console.log("not counted:", String(error).slice(0, 300));
  } finally {
    host.kill();
    await host.exited;
    Bun.spawnSync([hc, "server", "stop"], { env, stdout: "ignore", stderr: "ignore", timeout: 5000 });
  }
}

const wanted = Number(hosts);
const pairFrom = async (at: number): Promise<void> => {
  if (at >= wanted || Date.now() - began >= Number(limit) * 1000) return;
  await Promise.all([one(), one()]);
  return pairFrom(at + 2);
};
await pairFrom(0);
const line = `${label} | ${process.platform} ${process.arch} | ended ${ended} of ${ended + stayed} hosts, ${stops} stops of the core, at most ${STOPS} each | not counted ${unread} | ${JSON.stringify([...reasons])}`;
console.log(`RESULT ${line}`);
const summary = process.env["GITHUB_STEP_SUMMARY"];
if (summary !== undefined)
  await Bun.write(
    summary,
    `${await Bun.file(summary)
      .text()
      .catch(() => "")}${line}\n\n`,
  );
// A row that counted no host says nothing, so it must not look green.
process.exit(ended + stayed === 0 ? 1 : 0);
