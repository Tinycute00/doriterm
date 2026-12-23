import type { WTerm } from "@wterm/react";
import { useEffect, useState } from "react";
import type { OutputPacer } from "./output-pacer.ts";

/**
 * Whether the pane is on screen. A pane out of view (a hidden tab, a zoomed-away split) is not painted and takes no
 * output until it shows (#560). It keeps a stream it holds but opens none: its first attach (a background tab after a
 * reload, #1187) and every re-attach (a new connection, or the core ending the stream of a program still running) wait
 * until it is shown, so a hidden tab does not fetch a replay nobody looks at (#639), and a program that ended meanwhile
 * is found then (#906). Not shown until the first observation says so, so a pane mounted out of view never attaches.
 */
export function usePaneVisibility(wt: WTerm | null, pacer: OutputPacer): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => (wt === null ? undefined : observePane(wt, pacer, setShown)), [wt, pacer]);
  useEffect(() => followPageVisibility(pacer, wt), [pacer, wt]);
  return shown;
}

// An intersection report already queued at disconnect can arrive after a replacement renderer starts.
function observePane(wt: WTerm, pacer: OutputPacer, setShown: (visible: boolean) => void): () => void {
  let active = true;
  let shownNow = false;
  const apply = (visible: boolean): void => {
    if (!active) return;
    shownNow = visible;
    setShown(visible);
    pacer.setVisible(visible);
    wt.setRenderingPaused(!visible);
  };
  // A pane mounted in a hidden tab is out of view from its first moment, before the observer's first report a frame
  // later: until then it would take output and paint part of it, which shows as a half-drawn screen when the tab is
  // switched to (#1588).
  let boxed = wt.element.getClientRects().length > 0;
  if (!boxed) apply(false);
  const seen = new IntersectionObserver((entries) => apply(entries.at(-1)?.isIntersecting ?? true));
  seen.observe(wt.element);
  // The intersection report comes a task after the frame that shows the pane, so that frame and the next would paint
  // the screen it was paused on (#2391). A resize report runs in that frame, after layout and before the paint: a pane
  // that gains a box there is shown, and drawn at once with what waited while it was hidden.
  const laidOut = new ResizeObserver(() => {
    if (!active) return;
    const gained = !boxed;
    boxed = wt.element.getClientRects().length > 0;
    // Only a pane that had no box and has one now: one out of view with a box (scrolled away) is the intersection
    // observer's to report.
    if (!gained || !boxed || shownNow) return;
    apply(true);
    wt.renderNow();
  });
  laidOut.observe(wt.element);
  return () => {
    active = false;
    seen.disconnect();
    laidOut.disconnect();
    // A renderer mounted in its place is not shown until it is observed in turn.
    setShown(false);
    wt.setRenderingPaused(false);
  };
}

function followPageVisibility(pacer: OutputPacer, wt: WTerm | null): () => void {
  // Drain every pane before any renderer handles visibility. On macOS the window
  // can be exposed before the next animation frame delivers a scheduled draw.
  const follow = (): void => pacer.setHidden(document.visibilityState === "hidden");
  const draw = (): void => {
    if (document.visibilityState === "visible") wt?.renderNow();
  };
  follow();
  document.addEventListener("visibilitychange", follow, true);
  document.addEventListener("visibilitychange", draw);
  addEventListener("pageshow", follow);
  return () => {
    document.removeEventListener("visibilitychange", follow, true);
    document.removeEventListener("visibilitychange", draw);
    removeEventListener("pageshow", follow);
  };
}
