// Loads the addon at argv[2] and makes the app's call for a language no Windows has. Exit 0: it loaded, started and ended
// once, refusing the language. Exit 3: it did not load. Exit 4: it loaded, but the call did not do that.
import { createRequire } from "node:module";

let addon;
try {
  addon = createRequire(import.meta.url)(process.argv[2]);
} catch (error) {
  console.log("LOAD FAILED: " + error.code + " " + error.message);
  process.exit(3);
}
console.log("LOADED: " + Object.keys(addon).join(", "));
const events = [];
const timer = setTimeout(() => finish("no end within 30 seconds"), 30_000);
function finish(problem) {
  clearTimeout(timer);
  const kinds = events.map(({ kind, code }) => code ?? kind).join(", ");
  console.log('start("zz-ZZ", callback, false): ' + (problem ?? "session " + id) + "; events: " + kinds);
  process.exit(problem === undefined && kinds === "device-windows, end" ? 0 : 4);
}
let id;
try {
  id = addon.start(
    "zz-ZZ",
    (event) => {
      events.push(event);
      if (event.kind === "end") finish();
    },
    false,
  );
} catch (error) {
  finish("threw " + error.message);
}
