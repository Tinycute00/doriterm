import type { ReactNode, UIEvent } from "react";

export interface KeyStripProps {
  readonly children: ReactNode;
  /** Told of every scroll, so a bubble over one key can close as the key moves away. */
  readonly onScroll?: (event: UIEvent<HTMLDivElement>) => void;
}

/** The same edge fades the tab strip draws (tab-bar.tsx): a side fades only while keys sit past it. */
const FADES = [
  "data-overflow-start:[mask-image:linear-gradient(to_right,transparent,black_16px)]",
  "data-overflow-end:[mask-image:linear-gradient(to_right,black_calc(100%-16px),transparent)]",
  "data-overflow-start:data-overflow-end:[mask-image:linear-gradient(to_right,transparent,black_16px,black_calc(100%-16px),transparent)]",
].join(" ");

/**
 * Which ends of the scroller hide keys: a side hides keys while its outermost key is not wholly in view. The browser
 * reports that as the strip scrolls, so a swipe reads no layout (#3180); a pixel of slack keeps a fractional width from
 * leaving a fade at rest.
 */
function watchOverflow(node: HTMLDivElement | null): (() => void) | undefined {
  if (node === null) return;
  const seen = new IntersectionObserver(
    (entries) => {
      for (const { target, intersectionRatio } of entries) {
        if (target === node.firstElementChild) node.toggleAttribute("data-overflow-start", intersectionRatio < 1);
        if (target === node.lastElementChild) node.toggleAttribute("data-overflow-end", intersectionRatio < 1);
      }
    },
    { root: node, rootMargin: "0px 1px", threshold: 1 },
  );
  // A pinned set or a layout from Settings can replace either outer key.
  const watchEnds = (): void => {
    seen.disconnect();
    seen.takeRecords();
    node.removeAttribute("data-overflow-start");
    node.removeAttribute("data-overflow-end");
    if (node.firstElementChild !== null) seen.observe(node.firstElementChild);
    if (node.lastElementChild !== null) seen.observe(node.lastElementChild);
  };
  watchEnds();
  const keys = new MutationObserver(watchEnds);
  keys.observe(node, { childList: true });
  return () => {
    keys.disconnect();
    seen.disconnect();
    seen.takeRecords();
  };
}

/**
 * The bar's one scrolling row of keys: a free swipe with the platform's own momentum, no pages and no snapping, the
 * scrollbar hidden, and a fade at each end that still has keys past it. The scroller keeps the slot name the keys always
 * had, so a key is found the same way as before.
 */
export function KeyStrip({ children, onScroll }: KeyStripProps) {
  return (
    <div
      ref={watchOverflow}
      data-slot="terminal-keys-scroll"
      onScroll={onScroll}
      className={`flex h-11 min-w-0 flex-1 items-center overflow-x-auto overscroll-x-contain px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${FADES}`}
    >
      {children}
    </div>
  );
}
