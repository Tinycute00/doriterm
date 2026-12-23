// AutoInstall (apps/desktop/src/main/auto-install.ts): a staged release waits for the computer to sit unused, warns,
// then restarts into it unless someone came back. The launch first settles whether this release failed to take on an
// earlier automatic restart. idle counts whole steps nobody used the computer: AWAY_MS is two steps and the countdown
// one. The poll asks only whether it reached two, so a countdown starts from two. elapsed counts the steps since the
// warning: the countdown timer never runs early and may run a step late (App Nap, sleep). The switch and the attempt record are
// files, and a write can fail. timer: 0 none, 1 an idle poll, 2 the countdown; live counts the timers still armed.
let launched = false;
let failed = false;
let enabled = false;
let staged = false;
let waiting = false;
let counting = false;
let timer = 0;
let live = 0;
let current = false;
let idle = 0;
let elapsed = 0;
let writable = true;
let unrecordedRestart = false;
let inputSinceCountdown = false;
let installing = false;
let installs = 0;
let autoInstalls = 0;
let restartedAfterInput = false;

const cancel = () => {
  if (current) {
    live -= 1;
    current = false;
    timer = 0;
  }
};
const arm = (kind: number) => {
  live += 1;
  current = true;
  timer = kind;
};
const stop = () => {
  cancel();
  counting = false;
  waiting = false;
};
const wait = () => {
  cancel();
  counting = false;
  if (waiting) arm(1);
};
const fire = () => {
  live -= 1;
  current = false;
  timer = 0;
};

// The launch reads the attempt the last run left: that release failed to take, or there is none.
export const launchAfterFailure = () => {
  if (!launched) {
    launched = true;
    failed = true;
  }
};
export const launchClean = () => {
  if (!launched) launched = true;
};
// UpdateWatch reaches ready once; onReady hands the version to AutoInstall.ready.
export const stage = () => {
  if (launched && !staged) {
    staged = true;
    waiting = enabled && !failed;
    wait();
  }
};
// setAutoInstall saves the switch, then calls changed with the staged release; the page may save on while it is on.
export const turnOn = () => {
  if (launched) {
    enabled = true;
    if (staged && !failed && !waiting) {
      waiting = true;
      wait();
    }
  }
};
// A switch that cannot be saved still reads on, and the page is told so: nothing stops.
export const turnOff = () => {
  if (launched && enabled && writable) {
    enabled = false;
    stop();
  }
};
export const diskFills = () => {
  writable = false;
};
// Restart to update or quitting installs the same release by hand.
export const installByHand = () => {
  if (staged && !installing) {
    installing = true;
    installs += 1;
  }
};
export const timePasses = () => {
  if (!launched) return;
  if (!counting) {
    if (idle < 2) idle += 1;
  } else if (elapsed < 2) {
    elapsed += 1;
    idle += 1;
  }
};
export const input = () => {
  if (launched) {
    idle = 0;
    if (counting) inputSinceCountdown = true;
  }
};
// #look: the poll finds the switch off, the computer in use, or unused long enough to start the countdown.
export const poll = () => {
  if (live > 0 && timer === 1) {
    fire();
    if (!waiting || !enabled) stop();
    else if (idle < 2) wait();
    else {
      counting = true;
      inputSinceCountdown = false;
      idle = 2;
      elapsed = 0;
      arm(2);
    }
  }
};
// #restart: nobody touched the computer since the warning only if its idle time grew by the whole countdown. An attempt
// that cannot be recorded is not made.
export const countdownEnds = () => {
  if (live > 0 && timer === 2 && elapsed >= 1) {
    fire();
    counting = false;
    if (!enabled) stop();
    else if (idle < 3) wait();
    else if (!writable) stop();
    else if (staged && !installing) {
      installing = true;
      installs += 1;
      autoInstalls += 1;
      if (inputSinceCountdown) restartedAfterInput = true;
      if (!writable) unrecordedRestart = true;
    } else stop();
  }
};

export const atMostOneTimer = () => live <= 1;
export const noTimerWhileOffOrUnstaged = () => live === 0 || (enabled && staged);
export const failedReleaseNeverRestartsAlone = () => !failed || autoInstalls === 0;
export const inputDuringCountdownPostpones = () => !restartedAfterInput;
export const installsAtMostOnce = () => installs <= 1;
export const everyAutomaticRestartIsRecorded = () => !unrecordedRestart;
