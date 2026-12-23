import { afterAll, beforeAll, expect, test } from "bun:test";
import { HcConnection } from "@doriface/client";
import { renderToStaticMarkup } from "react-dom/server";
import { FakeCore } from "../../../../packages/client/src/testing/fake-core.ts";
import { HELLO_REPLY_LINE } from "../../../../packages/client/src/testing/fixtures.ts";
import type { MemberEntry } from "../connection/mesh-connections.ts";
import { InviteMachineChoice } from "./browser-invite.tsx";
import { inviteSelection, onlineInviters } from "./machine-choice.ts";

let connection: HcConnection;
beforeAll(async () => {
  const core = new FakeCore();
  const opening = HcConnection.open(core.client);
  await core.waitHello();
  core.push(`${HELLO_REPLY_LINE}\n`);
  connection = await opening;
});
afterAll(() => connection.close());

const machine = (hostName: string, state: "online" | "resuming" | "offline" = "online"): MemberEntry => ({
  target: { hostId: hostName.toLowerCase(), hostName, hostKey: "", directUrl: "" },
  state:
    state === "offline"
      ? { phase: "unconfigured" }
      : { phase: "open", connection, path: "relay", resuming: state === "resuming" },
});

test("an invite defaults to the first online machine by name, never an offline or resuming machine", () => {
  const choices = onlineInviters([
    machine("Zulu"),
    machine("Alpha", "offline"),
    machine("Beta"),
    machine("Able", "resuming"),
  ]);
  expect(choices.map((entry) => entry.target.hostId)).toEqual(["beta", "zulu"]);
  const html = renderToStaticMarkup(<InviteMachineChoice entries={choices} selected="beta" onSelect={() => {}} />);
  expect(html).toContain("The invite is opened on Beta");
  expect(html).toContain("Zulu");
  expect(html).not.toContain("Alpha");
  expect(html).not.toContain("Able");
});

test("only an open invite holds a resuming machine, and another resuming machine is never offered", () => {
  const entries = [machine("A", "resuming"), machine("B", "resuming"), machine("C")];
  const held = inviteSelection(entries, "b", true);
  expect(held.selected?.target.hostId).toBe("b");
  expect(held.choices.map((entry) => entry.target.hostId)).toEqual(["b", "c"]);
  expect(inviteSelection(entries, "b", false).selected?.target.hostId).toBe("c");
  expect(onlineInviters([machine("B", "resuming")])).toHaveLength(0);
});

test("a fallback keeps the open invite through its own resume and the earlier machine returning", () => {
  const opened = inviteSelection([machine("B"), machine("C")], undefined, false);
  const fallback = inviteSelection([machine("B", "offline"), machine("C")], opened.selected?.target.hostId, true);
  expect(fallback.selected?.target.hostId).toBe("c");
  const resuming = inviteSelection(
    [machine("B", "offline"), machine("C", "resuming")],
    fallback.selected?.target.hostId,
    true,
  );
  expect(resuming.selected?.target.hostId).toBe("c");
  const returned = inviteSelection([machine("B"), machine("C")], resuming.selected?.target.hostId, true);
  expect(returned.selected?.target.hostId).toBe("c");
});
