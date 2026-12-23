/** How far the arrow pad sits from where it opens, in CSS px. */
export interface PadOffset {
  readonly x: number;
  readonly y: number;
}

export const NO_OFFSET: PadOffset = { x: 0, y: 0 };

interface Viewport {
  readonly width: number;
  readonly height: number;
  readonly offsetTop?: number;
  readonly offsetLeft?: number;
}

/** Keep the full box in view. If it cannot fit, keep its top-right corner (the lock) reachable. */
export function clampOffset(
  box: Pick<DOMRect, "left" | "top" | "width" | "height">,
  from: PadOffset,
  to: PadOffset,
  viewport: Viewport,
): PadOffset {
  const left = box.left - from.x - (viewport.offsetLeft ?? 0);
  const top = box.top - from.y - (viewport.offsetTop ?? 0);
  const x = Math.min(Math.max(Math.round(to.x), Math.ceil(-left)), Math.floor(viewport.width - box.width - left));
  const y = Math.max(Math.min(Math.round(to.y), Math.floor(viewport.height - box.height - top)), Math.ceil(-top));
  return { x, y };
}

/** Measure the resting box, even while the opening animation scales around the centre of the pad. */
export function fitPad(pad: HTMLElement, handle: HTMLElement, from: PadOffset, to: PadOffset): PadOffset {
  const rect = pad.getBoundingClientRect();
  const width = pad.offsetWidth;
  const height = pad.offsetHeight;
  const above = -handle.offsetTop - pad.clientTop;
  const left = rect.left + (rect.width - width) / 2;
  const top = rect.top + (rect.height - height) / 2;
  const viewport = window.visualViewport ?? { width: window.innerWidth, height: window.innerHeight };
  return clampOffset({ left, top: top - above, width, height: height + above }, from, to, viewport);
}

/** Watch the keyboard and the panel independently. The keyboard may pan without a window resize. */
export function observePad(pad: HTMLElement, fit: () => void): () => void {
  const viewport = window.visualViewport;
  // The keys panel rides with the keyboard by a transform. Its size stays the same
  // and the viewport event precedes the ride, so follow it through its last frame.
  let frame = 0;
  const panel = pad.closest('[role="toolbar"]')?.parentElement;
  const follow = (): void => {
    fit();
    const moving = panel
      ?.getAnimations()
      .some((move) => move.playState === "running" && Number.isFinite(move.effect?.getComputedTiming().endTime));
    frame = moving ? requestAnimationFrame(follow) : 0;
  };
  const refit = (): void => {
    fit();
    if (!frame) frame = requestAnimationFrame(follow);
  };
  // React may commit the keyboard inset after the first frame of the resize.
  const repositioned = new MutationObserver(refit);
  if (panel) repositioned.observe(panel, { attributeFilter: ["class", "style"] });
  const resized = new ResizeObserver(refit);
  resized.observe(pad);
  if (pad.parentElement) resized.observe(pad.parentElement);
  window.addEventListener("scroll", refit);
  window.addEventListener("resize", refit);
  viewport?.addEventListener("resize", refit);
  viewport?.addEventListener("scroll", refit);
  return () => {
    resized.disconnect();
    repositioned.disconnect();
    cancelAnimationFrame(frame);
    window.removeEventListener("scroll", refit);
    window.removeEventListener("resize", refit);
    viewport?.removeEventListener("resize", refit);
    viewport?.removeEventListener("scroll", refit);
  };
}
