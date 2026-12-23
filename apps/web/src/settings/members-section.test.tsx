import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { MemberEntry } from "../connection/mesh-connections.ts";
import { MemberConnections } from "./members-section.tsx";
import { summarizeMembers } from "./member-row.ts";
import { openMemberConnection } from "./member.test-support.ts";
import type { HcConnection } from "@doriface/client";

let connection: HcConnection;
beforeAll(async () => {
  connection = await openMemberConnection();
});
afterAll(() => connection.close());

const member = (hostId: string, phase: "open" | "failed", resuming = false): MemberEntry => ({
  target: { hostId, hostName: hostId, hostKey: "", directUrl: "" },
  state:
    phase === "failed"
      ? { phase, error: new Error("down"), retryInMs: 1_000, retryAt: 0, stale: null }
      : { phase, connection, path: "relay", resuming },
});

const twoMembers = () => [member("a", "open"), member("b", "failed")];

describe("the machines list keeps a row per member (#942 stage 6)", () => {
  test("the summary counts the two members it is given and the one that reads connected", () => {
    const summary = summarizeMembers(twoMembers());
    expect(summary.total).toBe(2);
    expect(summary.open).toBe(1);
  });

  test("the list shows from two machines, and one machine alone is not a list worth showing", () => {
    expect(summarizeMembers([member("a", "open")]).listed).toBe(false);
    expect(summarizeMembers(twoMembers()).listed).toBe(true);
  });

  test("two members draw one list, named for a screen reader beside the Machines list under it (#1170)", () => {
    const html = renderToStaticMarkup(<MemberConnections members={twoMembers()} selectedHostId="a" />);
    expect(html).toContain('aria-label="Connections"');
    expect(html.match(/<li[ >]/gu)).toHaveLength(2);
  });
});

test("a member whose session is being carried on reads Reconnecting, as the status bar does, not Connected (#2424)", () => {
  const resuming = member("Studio", "open", true);
  const members = [member("Office", "open"), resuming];
  const html = renderToStaticMarkup(<MemberConnections members={members} selectedHostId="Office" />);
  const rows = [...html.matchAll(/<li>(.*?)<\/li>/gu)].map((match) => match[0].replace(/<[^>]+>/gu, ""));
  expect(rows).toHaveLength(2);
  expect(rows[0]).toContain("OfficeConnected");
  expect(rows[1]).toContain("StudioReconnecting");
  // A resume keeps the session open, so it must not flash the "one machine down" notice.
  expect(summarizeMembers(members).open).toBe(2);
});
