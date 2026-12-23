import { createServer, connect as tcpConnect, type Server, type Socket } from "node:net";
import type { Link } from "./link.ts";

type Frame =
  | { readonly t: "open"; readonly id: number; readonly port: number }
  | { readonly t: "data"; readonly id: number; readonly bytes: string }
  | { readonly t: "end"; readonly id: number }
  | { readonly t: "close"; readonly id: number };

const MAX_FRAME = 96 * 1024;
const MAX_IN_FLIGHT = 256 * 1024;
const encode = (frame: Frame): Uint8Array => new TextEncoder().encode(`${JSON.stringify(frame)}\n`);
const decode = (bytes: Uint8Array): Frame | undefined => {
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (typeof value !== "object" || value === null || typeof Reflect.get(value, "t") !== "string") return undefined;
    return value as Frame;
  } catch {
    return undefined;
  }
};

export type Forward = {
  readonly port: number;
  readonly close: () => void;
  readonly closed: Promise<void>;
};

/** A bounded loopback forwarder carried over an already-authenticated Noise Link. */
export class LoopbackForwardManager {
  static readonly MAX_STREAMS = 64;
  static readonly MAX_CHUNK = 64 * 1024;
  readonly #link: Link;
  readonly #consent: () => boolean;
  readonly #sockets = new Map<number, Socket>();
  readonly #servers = new Set<Server>();
  #incoming: Uint8Array<ArrayBufferLike> = new Uint8Array(0);
  #outgoing: Promise<void> = Promise.resolve();
  #queuedBytes = 0;
  readonly #closedIds = new Set<number>();
  #next = 1;
  #closed = false;

  constructor(options: { readonly link: Link; readonly consent: () => boolean }) {
    this.#link = options.link;
    this.#consent = options.consent;
    this.#link.onData((bytes) => this.#receive(bytes));
    this.#link.onClose(() => this.close());
  }

  get openStreamCount(): number {
    return this.#sockets.size;
  }

  async forward(remotePort: number): Promise<Forward> {
    if (!this.#consent()) throw new Error("forwarding requires consent");
    if (!Number.isInteger(remotePort) || remotePort < 1 || remotePort > 65535)
      throw new Error("forwarding port is invalid");
    if (this.#servers.size >= LoopbackForwardManager.MAX_STREAMS) throw new Error("forwarding stream limit reached");
    const id = this.#next++;
    const server = createServer((socket) => {
      this.#sockets.set(id, socket);
      socket.on("data", (bytes) => {
        void this.#sendData(id, bytes);
      });
      socket.once("finish", () => void this.#sendFrame({ t: "end", id }));
      socket.once("close", () => {
        this.#sockets.delete(id);
        void this.#sendFrame({ t: "close", id });
      });
      void this.#sendFrame({ t: "open", id, port: remotePort });
    });
    this.#servers.add(server);
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const closed = new Promise<void>((resolve) => {
      server.once("close", () => {
        this.#servers.delete(server);
        resolve();
      });
    });
    return {
      port: (server.address() as { port: number }).port,
      close: () => server.close(),
      closed,
    };
  }

  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    for (const socket of this.#sockets.values()) socket.destroy();
    this.#sockets.clear();
    for (const server of this.#servers) server.close();
    this.#servers.clear();
    this.#link.close();
  }

  #receive(bytes: Uint8Array): void {
    if (this.#closed) return;
    this.#incoming = concat(this.#incoming, bytes);
    if (this.#incoming.length > MAX_FRAME * 2) return this.close();
    for (;;) {
      const newline = this.#incoming.indexOf(10);
      if (newline < 0) return;
      const line = this.#incoming.subarray(0, newline);
      this.#incoming = this.#incoming.subarray(newline + 1);
      if (line.length > MAX_FRAME) return this.close();
      const frame = decode(line);
      if (frame === undefined) return this.close();
      this.#receiveFrame(frame);
    }
  }

  #receiveFrame(frame: Frame): void {
    if (this.#closed) return;
    if (frame.t === "open") {
      if (!this.#consent()) return this.close();
      if (this.#sockets.size >= LoopbackForwardManager.MAX_STREAMS) return this.close();
      const socket = tcpConnect({ host: "127.0.0.1", port: frame.port });
      this.#sockets.set(frame.id, socket);
      socket.on("data", (chunk) => void this.#sendData(frame.id, chunk));
      socket.once("finish", () => void this.#sendFrame({ t: "end", id: frame.id }));
      socket.once("close", () => {
        this.#sockets.delete(frame.id);
        void this.#sendFrame({ t: "close", id: frame.id });
      });
      socket.once("error", () => socket.destroy());
    } else if (frame.t === "data") {
      const socket = this.#sockets.get(frame.id);
      if (socket !== undefined) {
        const bytes = Buffer.from(frame.bytes, "base64");
        if (bytes.length > LoopbackForwardManager.MAX_CHUNK) return this.close();
        if (!socket.write(bytes)) socket.pause();
      }
    } else if (frame.t === "end") {
      this.#sockets.get(frame.id)?.end();
    } else {
      this.#sockets.get(frame.id)?.destroy();
      this.#sockets.delete(frame.id);
      this.#closedIds.add(frame.id);
    }
  }

  async #sendData(id: number, bytes: Uint8Array): Promise<void> {
    let sending = Promise.resolve();
    for (let at = 0; at < bytes.length; at += LoopbackForwardManager.MAX_CHUNK) {
      const chunk = bytes.subarray(at, at + LoopbackForwardManager.MAX_CHUNK);
      sending = sending.then(() => this.#sendFrame({ t: "data", id, bytes: Buffer.from(chunk).toString("base64") }));
    }
    await sending;
  }

  #sendFrame(frame: Frame): Promise<void> {
    if (this.#closed || this.#closedIds.has(frame.id)) return Promise.resolve();
    const bytes = encode(frame);
    if (bytes.length > MAX_FRAME || this.#queuedBytes + bytes.length > MAX_IN_FLIGHT) {
      this.#sockets.get(frame.id)?.destroy();
      this.#closedIds.add(frame.id);
      return Promise.resolve();
    }
    this.#queuedBytes += bytes.length;
    const sent = this.#outgoing.then(() => this.#link.send(bytes));
    this.#outgoing = sent
      .catch(() => this.close())
      .finally(() => {
        this.#queuedBytes = Math.max(0, this.#queuedBytes - bytes.length);
      });
    return sent;
  }
}

export const pairLinks = (): readonly [Link, Link] => {
  let aHandler: ((bytes: Uint8Array) => void | Promise<void>) | undefined;
  let bHandler: ((bytes: Uint8Array) => void | Promise<void>) | undefined;
  let aClosed: (() => void) | undefined;
  let bClosed: (() => void) | undefined;
  const a: Link = {
    send: async (bytes) => {
      if (bHandler !== undefined) await bHandler(bytes);
    },
    onData: (handler) => (aHandler = handler),
    onClose: (handler) => (aClosed = handler),
    close: () => bClosed?.(),
  };
  const b: Link = {
    send: async (bytes) => {
      if (aHandler !== undefined) await aHandler(bytes);
    },
    onData: (handler) => (bHandler = handler),
    onClose: (handler) => (bClosed = handler),
    close: () => aClosed?.(),
  };
  return [a, b];
};

const concat = (a: Uint8Array, b: Uint8Array): Uint8Array => {
  if (a.length === 0) return b;
  const out = new Uint8Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
};
