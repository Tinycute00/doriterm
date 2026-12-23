import { Button } from "@doriface/ui";
import { useEffect, useRef, useState } from "react";
import { listBrowserMcpTerminals, openBrowserMcp } from "../connection/browser-mcp.ts";
import { connectionStore } from "../connection/store.ts";

interface Listing {
  readonly status: string;
  readonly terminals: readonly string[] | null;
}

export function BrowserMcpSection() {
  const active = useRef<AbortController | null>(null);
  const [{ status, terminals }, setListing] = useState<Listing>({
    status: "Pair this browser with a host, then list its terminals.",
    terminals: [],
  });
  useEffect(() => () => active.current?.abort(), []);

  async function list() {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]);
    const settings = connectionStore.settings;
    const host = settings.hostName || "the paired host";
    setListing({ status: `Connecting to ${host}…`, terminals: null });
    try {
      const link = await openBrowserMcp(settings, signal);
      const addresses = await listBrowserMcpTerminals(link, signal);
      if (controller.signal.aborted) return;
      setListing({ status: `${addresses.length} terminals on ${host}. Disconnected.`, terminals: addresses });
    } catch {
      if (!controller.signal.aborted) {
        setListing({
          status:
            "Could not list terminals. Check that the host is online, MCP is on, and this browser is still paired.",
          terminals: [],
        });
      }
    } finally {
      active.current = null;
    }
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <Button size="sm" disabled={terminals === null} onClick={() => void list()}>
        List terminals via MCP
      </Button>
      <p role="status" className="text-prose text-muted-foreground">
        {status}
      </p>
      {terminals !== null && terminals.length > 0 && (
        <ul>
          {terminals.map((address) => (
            <li key={address}>{address}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
