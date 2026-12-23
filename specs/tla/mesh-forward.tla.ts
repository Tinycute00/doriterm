// Finite model for loopback forwarding: consent gates opens, half-close is idempotent, disconnect drains all streams.
let consent = false;
let connected = true;
let streams = 0;
let openStreams = 0;
let bytesInFlight = 0;

export const grant = () => {
  if (connected) consent = true;
};
export const open = () => {
  if (connected && consent && streams < 2) {
    streams += 1;
    openStreams += 1;
  }
};
export const data = () => {
  if (openStreams > 0 && bytesInFlight < 4) bytesInFlight += 1;
};
export const ack = () => {
  if (bytesInFlight > 0) bytesInFlight -= 1;
};
export const close = () => {
  if (openStreams > 0) openStreams -= 1;
};
export const disconnect = () => {
  connected = false;
  consent = false;
  openStreams = 0;
  bytesInFlight = 0;
};
export const consentGates = () => !openStreams || consent;
export const boundedBackpressure = () => bytesInFlight >= 0 && bytesInFlight <= 4;
export const disconnectCleansUp = () => connected || (openStreams === 0 && bytesInFlight === 0);
