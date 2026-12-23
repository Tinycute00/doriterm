/** Measurements sharing a page or a host cannot overlap. Stop at the first failed step. */
export function inOrder<T>(steps: readonly T[], run: (step: T) => Promise<void>): Promise<void> {
  return steps.reduce((done, step) => done.then(() => run(step)), Promise.resolve());
}
