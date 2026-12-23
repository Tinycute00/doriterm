import { Input as BaseInput } from "@base-ui/react/input";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../lib/cn.ts";
import { inputClass } from "./control-styles.ts";

export interface InputProps extends Omit<ComponentProps<typeof BaseInput>, "className"> {
  readonly className?: string;
  /** Monospace for codes, hosts and paths. */
  readonly mono?: boolean;
  readonly invalid?: boolean;
}

export function Input({ className, mono = false, invalid, ...props }: InputProps) {
  return (
    <BaseInput
      {...props}
      aria-invalid={invalid === true || undefined}
      className={cn(inputClass, mono && "font-mono tracking-wide", className)}
    />
  );
}

export interface FieldProps {
  readonly label: string;
  readonly htmlFor: string;
  readonly hint?: ReactNode;
  readonly error?: ReactNode;
  readonly children: ReactNode;
  readonly className?: string;
}

/** A visible label above its control, with a format hint or an error below it. */
export function Field({ label, htmlFor, hint, error, children, className }: FieldProps) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={htmlFor} className="text-sm font-medium text-foreground">
        {label}
      </label>
      {children}
      {error === undefined ? null : <p className="text-prose text-destructive">{error}</p>}
      {error === undefined && hint !== undefined ? <p className="text-prose text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
