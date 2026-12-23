import { useSyncExternalStore } from "react";

export interface SidebarFilterState {
  /** The field is out: it was asked for, or it still holds a query. */
  readonly open: boolean;
  readonly query: string;
  /** Counts the asks for the field, so each one puts focus in it even when it is already out. */
  readonly asks: number;
}

/** The sidebar's filter for this window only: a reload starts with the lists whole. */
class SidebarFilterStore {
  #value: SidebarFilterState = { open: false, query: "", asks: 0 };
  #listeners = new Set<() => void>();
  get value(): SidebarFilterState {
    return this.#value;
  }
  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };
  #set(patch: Partial<SidebarFilterState>): void {
    this.#value = { ...this.#value, ...patch };
    for (const listener of this.#listeners) listener();
  }
  ask(): void {
    this.#set({ open: true, asks: this.#value.asks + 1 });
  }
  type(query: string): void {
    this.#set({ query });
  }
  close(): void {
    this.#set({ open: false, query: "" });
  }
}

export const sidebarFilter = new SidebarFilterStore();

export function useSidebarFilter(): SidebarFilterState {
  return useSyncExternalStore(sidebarFilter.subscribe, () => sidebarFilter.value);
}
