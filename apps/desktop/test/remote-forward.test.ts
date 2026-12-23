import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { join } from "node:path";
import { afterEach, expect, test } from "bun:test";
import { hcSocketPath, RemoteForwardClient } from "../src/main/remote-forward.ts";

const HEADER = 9;
const DATA = 0;
const roots: string[] = [];
const servers: ReturnType<typeof createServer>[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) server.close();
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

test("opens net.forward on hc and closes the held framed call", async () => {
  const root = await mkdtemp("/tmp/doriterm-forward-");
  roots.push(root);
  const path = join(root, "hc.sock");
  let request: unknown;
  const server = createServer((socket) => {
    let buffered = Buffer.alloc(0);
    socket.on("data", (chunk) => {
      buffered = Buffer.concat([buffered, chunk]);
      const line = buffered.indexOf(10);
      if (line < 0) return;
      buffered = buffered.subarray(line + 1);
      if (buffered.length < HEADER) return;
      const len = buffered.readUInt32LE(5);
      if (buffered.length < HEADER + len) return;
      request = JSON.parse(buffered.subarray(HEADER, HEADER + len).toString());
      socket.write(
        Buffer.concat([
          Buffer.from("\n"),
          frame(
            0,
            DATA,
            JSON.stringify({ jsonrpc: "2.0", id: 1, result: { id: 9, url: "http://127.0.0.1:43123", port: 43123 } }),
          ),
        ]),
      );
      buffered = buffered.subarray(HEADER + len);
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(path, resolve));
  const client = new RemoteForwardClient(path);
  const forward = await client.forward("build-box", 3000);
  expect(forward.localPort).toBe(43123);
  expect(forward.url).toBe("http://127.0.0.1:43123");
  expect(request).toMatchObject({ method: "net.forward", params: { port: 3000, on: "build-box" } });
  forward.close();
  await forward.closed;
});

test("uses HC_SOCKET before the default state path", () => {
  expect(hcSocketPath({ HC_SOCKET: "/tmp/custom.sock", HOME: "/tmp/home" })).toBe("/tmp/custom.sock");
});

const frame = (channel: number, kind: number, payload: string): Buffer => {
  const bytes = Buffer.from(payload);
  const out = Buffer.alloc(HEADER + bytes.length);
  out.writeUInt32LE(channel, 0);
  out.writeUInt8(kind, 4);
  out.writeUInt32LE(bytes.length, 5);
  bytes.copy(out, HEADER);
  return out;
};
