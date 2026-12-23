// HostSync.leave against a join and a stop (apps/host/src/mesh/host-sync.ts, #4840). Mesh 1 is the one left, mesh 2 the
// one joined next. Left out: a second leave, and what sync itself does once it runs.
type Mesh = 0 | 1 | 2;
let file: Mesh = 1;
let running: Mesh = 1;
/** The old mesh's machines are being removed: `remove` takes out every mesh machine this core lists. */
let leaving = false;
let left = false;
let stopped = false;
/** The join's session, handed over while leaving and not yet attached. */
let held = false;
let joined = false;
let attached = false;
let removedNew = false;
let startedAfterStop = false;

const sync = (session: boolean) => {
  if (stopped) return;
  if (leaving) {
    if (session) held = true;
    return;
  }
  if (file === 0) return;
  if (running === 0) {
    running = file;
    if (stopped) startedAfterStop = true;
  }
  if (session && running === file) attached = true;
};

// MeshCommands.leave deletes mesh.json and calls HostSync.leave in one step.
export const leave = () => {
  if (left || stopped) return;
  left = true;
  file = 0;
  leaving = true;
};
export const join = () => {
  if (file !== 0 || joined) return;
  joined = true;
  file = 2;
  sync(true);
};
// Reconciler removals land one by one while `remove` runs.
export const removal = () => {
  if (leaving && running === 2) removedNew = true;
};
// remove() settled, resolved or rejected, and the runtime stopped.
export const leaveEnds = () => {
  if (!leaving) return;
  running = 0;
  leaving = false;
  const session = held;
  held = false;
  sync(session);
};
export const stop = () => {
  stopped = true;
};

/** Once the leave is over, a live host runs the mesh its file names and has the join's session on it. */
export const newMeshRuns = () => stopped || leaving || file !== 2 || (running === 2 && attached);
export const removalSparesTheNewMesh = () => !removedNew;
export const oneMeshAtATime = () => stopped || leaving || running === 0 || running === file;
export const nothingStartsAfterStop = () => !startedAfterStop;
