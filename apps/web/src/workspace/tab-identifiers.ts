const TAB_ITEM = "tab:";

/**
 * A tab dragged from the strip whose focused pane shows no terminal (a viewer, a page, Devices): the drag names the tab, as
 * it names a terminal by its address otherwise. No address starts with it.
 */
export const tabDragItem = (key: string): string => `${TAB_ITEM}${key}`;

/** The tab a drag item names, or null for a terminal's address. */
export const draggedTab = (item: string): string | null =>
  item.startsWith(TAB_ITEM) ? item.slice(TAB_ITEM.length) : null;

export const panelId = (tab: string): string => `tab-panel-${tab}`;
