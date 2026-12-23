/**
 * Starts every spinner's turn (or reduced-motion pulse) at the document timeline's zero, so all the spinners on a page
 * stand at the same angle at the same moment however late each one mounted (#1565). An animation already there is left
 * alone, so a second call writes nothing (#1555). A paused turn is left as it stands: setting its start time would set it
 * going again (the landing's motion toggle pauses the mockups' spinners, #1179).
 *
 * Reading animations makes the browser work out the page's style, and a written start time makes it stale again, so
 * every element's animations are read before any is written: one style pass however many spinners there are (#3180).
 * Returns the elements it put in step: those with no paused animation.
 */
export function inStep<E extends Pick<Element, "getAnimations">>(...elements: readonly (E | null)[]): E[] {
  const read = elements.flatMap((element) =>
    element === null || typeof element.getAnimations !== "function"
      ? []
      : [{ element, animations: element.getAnimations() }],
  );
  const running: E[] = [];
  for (const { element, animations } of read) {
    if (animations.some((animation) => animation.playState === "paused")) continue;
    for (const animation of animations) if (animation.startTime !== 0) animation.startTime = 0;
    running.push(element);
  }
  return running;
}

/** A whole number of the turn's 900 ms and of the reduced-motion pulse's 1.8 s (tokens.css, base.css). */
const CYCLE_MS = 1800;

/**
 * Starts a just-mounted spinner where the shared clock stands, without reading the page: a negative delay of the clock's
 * place in the cycle puts its first frame within a frame or two of the others. Reading its animation here made the
 * browser work out the page's style in the middle of the commit that mounted it (#3459 U3); the exact start time is set
 * once the animation has started (inStepOnStart).
 */
export function leadOnMount(element: HTMLElement | null): void {
  if (element === null) return;
  element.style.animationDelay = `${-(Number(document.timeline?.currentTime ?? 0) % CYCLE_MS)}ms`;
}

const starting = new Set<HTMLElement>();

/** Puts every spinner whose animation has started in step, together: one read of them all, then the writes (#3180). */
function inStepStarted(): void {
  const started = [...starting].filter((each) => each.isConnected);
  starting.clear();
  // The mount's lead goes, since the start time now carries it.
  for (const each of inStep(...started)) each.style.removeProperty("animation-delay");
}

/**
 * Puts a spinner whose animation started in step just after the next frame is painted: the page's style is worked out
 * there, so reading the animations costs no style pass. In the frame the animation starts, the mount that started it has
 * left the style stale, and a read there (or in that frame's requestAnimationFrame) works it out again (#3459 U3).
 */
export function inStepOnStart(element: HTMLElement): void {
  if (starting.size === 0) requestAnimationFrame(() => setTimeout(inStepStarted, 0));
  starting.add(element);
}
