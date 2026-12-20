// SDK import/no-cycle gate: classify value edges separately from erased type edges.
let gate = true;
let ring = 0;
let valueEdges = 0;
let typeEdges = 0;
let diagnostics = 0;
let checked = false;

export const configure = (size: number, values: number, types: number) => {
  if (size < 0 || values < 0 || types < 0) return;
  ring = size;
  valueEdges = values;
  typeEdges = types;
  checked = false;
};

export const disableGate = () => {
  gate = false;
  diagnostics = 0;
  checked = false;
};

export const enableGate = () => {
  gate = true;
  checked = false;
};

export const runLint = () => {
  checked = true;
  diagnostics = gate && ring > 1 && valueEdges === ring ? ring : 0;
};

export const exactValueCycleDiagnostics = () =>
  !checked || !gate || ring <= 1 || valueEdges !== ring || diagnostics === ring;
export const erasedTypeEdgesStayClean = () =>
  !checked || !(valueEdges === 0 && typeEdges === ring && ring > 1) || diagnostics === 0;
export const noPartialCycleAcceptance = () =>
  !checked || !gate || ring <= 1 || valueEdges <= 0 || valueEdges >= ring || diagnostics === 0;
export const disabledGateIsExplicit = () => gate || diagnostics === 0;
export const configuredRingIsBounded = () => ring >= 0 && valueEdges >= 0 && typeEdges >= 0;
