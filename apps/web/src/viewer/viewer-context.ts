import { createContext } from "react";

/** False in a pane of the layout, whose frame or tab names the file already: the header then shows what is left. */
export const ViewerNamesFile = createContext(true);
/** The machine that served this client's bytes; never written into shared layout props. */
export const ViewerMachine = createContext<string | null>(null);

/**
 * Whether the viewer is the phone's own file screen: its header has no room for three buttons beside the file's place.
 * Only PhoneViewerScreen provides it; a pane beside others (the desktop inspector, a tab) keeps the buttons.
 */
export const ViewerModesInMenu = createContext(false);
