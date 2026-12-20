// apps/desktop/scripts/perf/render-in-app.ts: benchInApp after starting a producer and the idle terminal.
// app-probe.ts may try a second pane count on the same page. Each count owns at most one CDP session.
let count = 1;
let phase = "acquire";
let owner = 0;
let acquired = false;
let primary = "";
let attempts = 0;
let detach = "";
let layout = "";
let pane = "";
let idle = "";
let removed = false;
let reply = "";

export const acquire = (failed: boolean) => {
  if (phase !== "acquire") return;
  if (failed) {
    primary = "acquire";
    phase = "release";
  } else {
    owner = count;
    acquired = true;
    phase = "measure";
  }
};
// From Performance.enable to building the result, every failure unwinds the same try block.
export const measure = (error: "" | "enable" | "metrics" | "later") => {
  if (phase !== "measure") return;
  primary = error;
  phase = "release";
};

// finally awaits cdp?.detach(). Rejection is an attempted release, not proof the remote closed.
export const release = () => {
  if (phase !== "release") return;
  if (owner === 0) phase = "restore";
  else {
    attempts++;
    phase = "waiting";
  }
};
export const settle = (failed: boolean) => {
  if (phase !== "waiting") return;
  detach = failed ? "failed" : "ok";
  phase = "restore";
};

// writeLayout/reload and each killTerminal can fail independently. Assume rmSync itself succeeds.
export const restore = (failed: boolean) => {
  if (phase !== "restore") return;
  layout = failed ? "failed" : "ok";
  phase = "pane";
};
export const retire = (failed: boolean) => {
  if (phase === "pane") {
    pane = failed ? "failed" : "ok";
    phase = "idle";
  } else if (phase === "idle") {
    idle = failed ? "failed" : "ok";
    phase = "remove";
  }
};
export const finish = () => {
  if (phase !== "remove") return;
  removed = true;
  reply = primary !== "" ? primary : detach === "failed" ? "detach" : "run";
  phase = "done";
};
export const nextCount = () => {
  if (phase !== "done" || count === 2) return;
  count++;
  phase = "acquire";
  owner = 0;
  acquired = false;
  primary = "";
  attempts = 0;
  detach = "";
  layout = "";
  pane = "";
  idle = "";
  removed = false;
  reply = "";
};

export const localSession = () => owner === (acquired ? count : 0);
export const atMostOnce = () => attempts <= (acquired ? 1 : 0);
export const releasedBeforeRestore = () => layout === "" || !acquired || (attempts === 1 && detach !== "");
export const orderedCleanup = () =>
  (pane === "" || layout !== "") && (idle === "" || pane !== "") && (!removed || idle !== "");
export const cleanupBeforeReply = () => reply === "" || removed;
export const originalFailure = () => phase !== "done" || primary === "" || reply === primary;
export const detachFailure = () => phase !== "done" || primary !== "" || detach !== "failed" || reply === "detach";
export const successfulCount = () => phase !== "done" || primary !== "" || detach !== "ok" || reply === "run";
