import { cn } from "../lib/cn.ts";
import { ColorSwatch } from "./color-swatch.tsx";

// ANSI slots keep their identity when a theme changes or two slots share a color.
const ANSI_SLOTS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] as const;

export interface PaletteEditorProps {
  /** The 16 terminal colours, ansi0..ansi15, as #rrggbb. */
  readonly colors: readonly string[];
  /** Index of the colour being edited. */
  readonly selected?: number;
  readonly onSelect: (index: number) => void;
  /** Print each colour's value under its index; off when colours are CSS variables. */
  readonly showValues?: boolean;
  readonly className?: string;
}

/** The 16-colour terminal palette as two rows of eight: normal (0-7) over bright (8-15). Four per row on phones. */
export function PaletteEditor({ colors, selected, onSelect, showValues = true, className }: PaletteEditorProps) {
  return (
    <div role="group" aria-label="Terminal palette" className={cn("grid grid-cols-4 gap-1 sm:grid-cols-8", className)}>
      {ANSI_SLOTS.map((slot) => {
        const color = colors[slot];
        if (color === undefined) return null;
        return (
          <ColorSwatch
            key={slot}
            color={color}
            label={`${slot}`}
            {...(showValues ? { value: color } : {})}
            selected={slot === selected}
            aria-label={showValues ? `palette ${slot}, ${color}` : `palette ${slot}`}
            onClick={() => onSelect(slot)}
          />
        );
      })}
    </div>
  );
}
