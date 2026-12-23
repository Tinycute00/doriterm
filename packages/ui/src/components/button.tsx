import { Button as BaseButton } from "@base-ui/react/button";
import { useRender } from "@base-ui/react/use-render";
import type { VariantProps } from "class-variance-authority";
import { type ComponentProps, isValidElement, type ReactElement, type ReactNode } from "react";
import { cn } from "../lib/cn.ts";
import { buttonVariants } from "./control-styles.ts";
import { useDelayedTrue } from "../lib/spinner-delay.ts";
import { Spinner } from "./spinner.tsx";

export interface ButtonProps
  extends Omit<ComponentProps<typeof BaseButton>, "className" | "children">, VariantProps<typeof buttonVariants> {
  readonly className?: string;
  readonly children?: ReactNode;
  /** Blocks input at once; after one second a spinner replaces the label without changing its box. */
  readonly loading?: boolean;
}

/**
 * A button, or a link that looks like one: given `render={<a href />}` or `render={<Link />}` it draws that element with
 * the button's look and keeps it a link (#2885). Base UI's button would keep native-button handling on it and log that
 * it expected a <button>; told it is not native, it would add `role="button"` and take the link's Space key. A link is
 * neither disabled nor loading: navigate, or show a button.
 */
export function Button(props: ButtonProps) {
  return isLink(props.render) ? <LinkButton {...props} render={props.render} /> : <ActionButton {...props} />;
}

/** A `render` element that is not a <button>: an `<a>` or a router Link, so a link drawn as a button. */
const isLink = (render: ButtonProps["render"]): render is ReactElement =>
  isValidElement(render) && render.type !== "button";

function LinkButton({
  className,
  variant,
  size,
  children,
  render,
  ref,
  loading: _loading,
  disabled: _disabled,
  nativeButton: _nativeButton,
  focusableWhenDisabled: _focusableWhenDisabled,
  ...props
}: ButtonProps & { readonly render: ReactElement }) {
  return useRender({
    render,
    ref,
    props: {
      ...props,
      className: cn(buttonVariants({ variant, size }), className),
      children: <span className="inline-flex items-center justify-center gap-[inherit]">{children}</span>,
    },
  });
}

function ActionButton({ className, variant, size, loading = false, disabled, children, ...props }: ButtonProps) {
  const spinning = useDelayedTrue(loading);
  return (
    <BaseButton
      {...props}
      disabled={disabled === true || loading}
      focusableWhenDisabled={loading}
      aria-busy={loading || undefined}
      className={cn(buttonVariants({ variant, size }), className)}
    >
      {spinning ? (
        <span className="absolute inset-0 flex items-center justify-center">
          <Spinner />
        </span>
      ) : null}
      <span className={cn("inline-flex items-center justify-center gap-[inherit]", spinning && "opacity-0")}>
        {children}
      </span>
    </BaseButton>
  );
}
