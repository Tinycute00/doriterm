import { describe, expect, test } from "bun:test";
import { FrameKind, type SizeControlNotice } from "@doriface/protocol";
import { HcConnection } from "./connection.ts";
import type { TerminalStream } from "./terminal-stream.ts";
import { FakeCore } from "./testing/fake-core.ts";
import { ATTACH_REPLY, concatBytes, FIRST_PAINT, frame, HELLO_REPLY_LINE, withId } from "./testing/fixtures.ts";

const CHANNEL = 2;
const OFFERING_HELLO = HELLO_REPLY_LINE.replace('"resize_notifications"]', '"resize_notifications","size_control"]');
const CONFIRMING_REPLY = ATTACH_REPLY.replace('"channel":2,', '"channel":2,"size_control":true,');
const notice = (cols: number, rows: number, leads: boolean): Uint8Array =>
  new Uint8Array([cols & 0xff, cols >> 8, rows & 0xff, rows >> 8, leads ? 1 : 0]);

/** Attaches asking for size control; the core answers with `reply`, then `stream` frames, then the first paint. */
async function attach(hello: string, reply: string, stream: Uint8Array[] = []) {
  const core = new FakeCore();
  const opening = HcConnection.open(core.client);
  await core.waitHello();
  core.push(`${hello}\n`);
  const attaching = (await opening).attach({ terminal: "t1", cols: 100, rows: 30, size_control: true });
  const request = await core.waitRequest("terminal.attach");
  core.push(concatBytes(frame(0, 0, withId(reply, Number(request.id))), ...stream, frame(CHANNEL, 0, FIRST_PAINT)));
  return { core, request, stream: await attaching };
}

/** What the stream delivers, in order, once a listener of each kind is on. */
function record(stream: TerminalStream): string[] {
  const seen: string[] = [];
  stream.onSizeControl((n: SizeControlNotice) => seen.push(`size ${n.cols}x${n.rows}${n.leads ? " leads" : ""}`));
  stream.onData((bytes) => seen.push(`data ${bytes.byteLength}`));
  return seen;
}

describe("ordered size control (#4098)", () => {
  test("asks for it only from a core that offers it, and uses it only when the attach confirms it", async () => {
    const old = await attach(HELLO_REPLY_LINE, ATTACH_REPLY);
    expect(old.request.params).not.toHaveProperty("size_control");
    expect(old.stream.sizeControl).toBe(false);

    const unconfirmed = await attach(OFFERING_HELLO, ATTACH_REPLY);
    expect(unconfirmed.request.params).toMatchObject({ size_control: true });
    expect(unconfirmed.stream.sizeControl).toBe(false);

    const negotiated = await attach(OFFERING_HELLO, CONFIRMING_REPLY);
    expect(negotiated.stream.sizeControl).toBe(true);
  });

  test("the notice before the first paint is held with it and comes first, and later ones keep their place", async () => {
    const { core, stream } = await attach(OFFERING_HELLO, CONFIRMING_REPLY, [
      frame(CHANNEL, FrameKind.SizeControl, notice(80, 24, false)),
    ]);
    const seen = record(stream);
    const paint = new TextEncoder().encode(FIRST_PAINT).byteLength;
    expect(seen).toEqual(["size 80x24", `data ${paint}`]);
    expect(stream.size).toEqual({ cols: 80, rows: 24 });

    const settled = new Promise<void>((resolve) => stream.onData(() => resolve()));
    core.push(
      concatBytes(
        frame(CHANNEL, 0, "a"),
        frame(CHANNEL, FrameKind.SizeControl, notice(132, 40, true)),
        frame(CHANNEL, 0, "bc"),
      ),
    );
    await settled;
    await new Promise<void>((resolve) => queueMicrotask(resolve));
    expect(seen).toEqual(["size 80x24", `data ${paint}`, "data 1", "size 132x40 leads", "data 2"]);
    expect(stream.size).toEqual({ cols: 132, rows: 40 });
  });

  test("kind 7 is read by what the stream negotiated: a position-sized payload is no notice, a notice is no position", async () => {
    const negotiated = await attach(OFFERING_HELLO, CONFIRMING_REPLY, [
      frame(CHANNEL, FrameKind.SizeControl, new Uint8Array(16)),
    ]);
    expect(record(negotiated.stream)).toEqual([`data ${new TextEncoder().encode(FIRST_PAINT).byteLength}`]);
    expect(negotiated.stream.position).toBeNull();

    const legacy = await attach(HELLO_REPLY_LINE, ATTACH_REPLY, [
      frame(CHANNEL, FrameKind.Position, notice(80, 24, true)),
    ]);
    expect(record(legacy.stream)).toEqual([`data ${new TextEncoder().encode(FIRST_PAINT).byteLength}`]);
    expect(legacy.stream.size).toEqual({ cols: 100, rows: 30 });
  });
});
