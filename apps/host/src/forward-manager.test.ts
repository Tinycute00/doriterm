import { afterEach, expect, test } from "bun:test";
import { connect as netConnect, createServer, type Server } from "node:net";
import { LoopbackForwardManager, pairLinks } from "./forward-manager.ts";

const servers: ReturnType<typeof createServer>[] = [];
afterEach(() =>
  Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          (server as Server & { closeAllConnections?: () => void }).closeAllConnections?.();
          server.close(() => resolve());
        }),
    ),
  ),
);

test("Noise loopback forwarding carries bytes and tears every socket down", async () => {
  const target = createServer((socket) => {
    socket.on("data", (chunk) => socket.write(Buffer.from(chunk).toString().toUpperCase()));
  });
  servers.push(target);
  await new Promise<void>((resolve) => target.listen(0, "127.0.0.1", () => resolve()));
  const port = (target.address() as { port: number }).port;
  const [left, right] = pairLinks();
  const remote = new LoopbackForwardManager({ link: right, consent: () => true });
  const local = new LoopbackForwardManager({ link: left, consent: () => true });
  const forward = await local.forward(port);
  const reply = Promise.withResolvers<string>();
  const client = netConnect(forward.port, "127.0.0.1", () => client.write("hello"));
  client.on("data", (bytes) => reply.resolve(Buffer.from(bytes).toString()));
  expect(await reply.promise).toBe("HELLO");
  client.end();
  forward.close();
  remote.close();
  await forward.closed;
  expect(remote.openStreamCount).toBe(0);
});

test("forwarding refuses a stream before consent", async () => {
  const [left, right] = pairLinks();
  const remote = new LoopbackForwardManager({ link: right, consent: () => false });
  const local = new LoopbackForwardManager({ link: left, consent: () => false });
  await expect(local.forward(1234)).rejects.toThrow("consent");
  remote.close();
});
