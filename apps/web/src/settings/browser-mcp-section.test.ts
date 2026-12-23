import { expect, test } from "bun:test";
import { mcpSurface } from "./mcp-view.ts";

test("a browser paired with a host is offered the MCP list, on the production site as anywhere", () => {
  expect(mcpSurface({ joinedBrowser: false, desktop: false })).toBe("browser");
  expect(mcpSurface({ joinedBrowser: false, desktop: true })).toBe("desktop");
  expect(mcpSurface({ joinedBrowser: true, desktop: false })).toBeNull();
  expect(mcpSurface({ joinedBrowser: true, desktop: true })).toBeNull();
});
