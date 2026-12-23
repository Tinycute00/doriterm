import { Button, Notice } from "@doriface/ui";
import { useRef, useState } from "react";

interface ImportFileButtonProps {
  readonly children: string;
  readonly disabled: boolean;
  readonly onRead: (text: string) => void;
}

export function ImportFileButton({ children, disabled, onRead }: ImportFileButtonProps) {
  const latest = useRef(0);
  const [failed, setFailed] = useState(false);
  const pick = (): void => {
    const input = document.createElement("input");
    input.type = "file";
    input.addEventListener(
      "change",
      () => {
        const file = input.files?.[0];
        if (file === undefined) return;
        // A second selection can finish reading before the first one.
        const selection = ++latest.current;
        setFailed(false);
        void file.text().then(
          (text) => (selection === latest.current ? onRead(text) : undefined),
          () => (selection === latest.current ? setFailed(true) : undefined),
        );
      },
      { once: true },
    );
    input.click();
  };
  return (
    <>
      <Button size="sm" disabled={disabled} onClick={pick}>
        {children}
      </Button>
      {failed ? (
        <Notice tone="error" title="Could not read the file" className="basis-full">
          Check that you can open it, then choose it again.
        </Notice>
      ) : null}
    </>
  );
}
