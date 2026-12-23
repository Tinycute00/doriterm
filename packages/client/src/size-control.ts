/**
 * Ordered size control (herdr-core 469c7c3, #4098): a core whose hello lists this feature takes `size_control: true` on
 * `terminal.attach`, and when its reply confirms it, sends the stream SIZE_CONTROL notices (the pty's grid and whether
 * this viewer leads) in order with the output, and paints that keep soft wraps. The field is not in the vendored hc
 * schema until hc releases it, so it goes only to a core that says it has the feature.
 */
export const SIZE_CONTROL_FEATURE = "size_control";

export interface SizeControlParams {
  /** Ask for ordered SIZE_CONTROL notices and wrap-keeping paints. */
  readonly size_control?: boolean;
}

/** The attach params a core gets: `size_control` only when it offers the feature, so an older core never sees it. */
export function sizeControlParamsFor<P extends SizeControlParams>(features: ReadonlySet<string>, params: P): P {
  if (features.has(SIZE_CONTROL_FEATURE) || params.size_control === undefined) return params;
  const { size_control: _sizeControl, ...plain } = params;
  return plain as P;
}

/** Whether this attach negotiated size control: the core offers it and the reply confirms it for this path. */
export function negotiatedSizeControl(features: ReadonlySet<string>, result: object): boolean {
  return features.has(SIZE_CONTROL_FEATURE) && Reflect.get(result, "size_control") === true;
}
