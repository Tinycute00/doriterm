import { afterEach, describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { HcInstallFailure } from "../desktop/bridge.ts";
import { HostStartNotice } from "./host-start-notice.tsx";

const X64_SETUP = 'href="https://get.doriterm.com/dl/win-x64.exe"';

const draw = (installFailure: HcInstallFailure): string => {
  Reflect.set(globalThis, "doriface", { installHc: async () => ({}), chooseHc: async () => null });
  const failure = { code: "hc-binary-missing", message: "", details: "" };
  return renderToStaticMarkup(
    <HostStartNotice failure={failure} retrying={false} onRetry={() => undefined} installFailure={installFailure} />,
  );
};

afterEach(() => {
  Reflect.deleteProperty(globalThis, "doriface");
});

describe("a failed install of herdr-core", () => {
  test("where herdr-core has no build, the notice offers the x64 setup and no install to retry (#4744)", () => {
    const html = draw({ error: "herdr-core has no build for win32 arm64", noBuild: true });
    expect(html).toContain(X64_SETUP);
    expect(html).not.toContain("Retry install");
  });

  test("any other failure keeps Retry install and names no other setup", () => {
    const html = draw({ error: "checksum mismatch" });
    expect(html).toContain("Retry install");
    expect(html).not.toContain(X64_SETUP);
  });
});
