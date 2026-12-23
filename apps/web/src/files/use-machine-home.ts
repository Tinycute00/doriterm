import type { HcConnection } from "@doriface/client";
import { useEffect, useState } from "react";
import { placeKey } from "./files-state.ts";
import { readHome } from "./read-folder.ts";

const EMPTY_HOMES: readonly string[] = [];

interface HomeCache {
  readonly connection: HcConnection;
  readonly homes: ReadonlyMap<string, readonly string[]>;
}

/** Only the committed connection may populate the machine aliases used in paths. */
export function useMachineHome(connection: HcConnection, on: string | null, reachable: boolean): readonly string[] {
  const [cache, setCache] = useState<HomeCache>();
  const key = placeKey(on);
  const known = cache?.connection === connection ? cache.homes.get(key) : undefined;

  useEffect(() => {
    if (!reachable || known !== undefined) return;
    let live = true;
    void readHome(connection, on).then(
      (aliases) => {
        if (!live || aliases.length === 0) return undefined;
        setCache((previous) => {
          const homes = new Map(previous?.connection === connection ? previous.homes : undefined);
          homes.set(key, aliases);
          return { connection, homes };
        });
        return undefined;
      },
      // The tree can still show full paths when home lookup is unavailable.
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [connection, key, known, on, reachable]);

  return known ?? EMPTY_HOMES;
}
