import { useLayoutEffect, useRef } from "react";
import { CommandPalette } from "../../src/index.ts";
import { COMMANDS } from "../data.ts";
import { ShellFrame } from "./shell.tsx";

/** The palette over the workspace: a dimmed shell, the palette near the top, focus in its input. */
export function PaletteScreen() {
  const modal = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    modal.current?.showModal();
  }, []);
  return (
    <ShellFrame>
      <dialog
        ref={modal}
        aria-label="Command palette"
        className="fixed inset-x-0 top-0 bottom-auto m-0 w-full max-w-none justify-center bg-transparent px-3 pt-3 text-inherit open:flex backdrop:bg-black/40 md:pt-[12vh]"
      >
        <CommandPalette commands={COMMANDS} onCancel={() => modal.current?.close()} />
      </dialog>
    </ShellFrame>
  );
}
