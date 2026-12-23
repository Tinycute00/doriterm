import { Input } from "@doriface/ui";

export function FilesFilterField({
  value,
  onChange,
}: {
  readonly value: string;
  readonly onChange: (next: string) => void;
}) {
  return (
    <div className="shrink-0 px-2 pt-2 pb-1">
      <Input
        type="search"
        aria-label="Filter files"
        placeholder="Filter files"
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape" && value !== "") {
            event.preventDefault();
            onChange("");
          }
        }}
      />
    </div>
  );
}
