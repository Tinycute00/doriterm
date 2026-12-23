import { LOCAL_MACHINE } from "@doriface/protocol/panels";
import { registerInspectorTab, type InspectorContext } from "../inspector/inspector-registry.ts";
import { ChangesInspector, ChangesPhone, type ChangesTabContext } from "./changes-tab.tsx";

function tabContext(ctx: InspectorContext): ChangesTabContext {
  const saved = ctx.state.changes;
  const changes = saved !== undefined && (ctx.folder === null || saved.folder === ctx.folder) ? saved : undefined;
  return {
    connection: ctx.connection,
    on: ctx.machine === LOCAL_MACHINE ? null : ctx.machine,
    folder: ctx.folder ?? (saved?.folder === undefined || saved.folder === "" ? null : saved.folder),
    draft: changes?.draft ?? "",
    selected: changes?.path ?? null,
    openPanel: ctx.openPanel,
    setChanges: (next) =>
      ctx.setState({ changes: { ...changes, folder: ctx.folder ?? changes?.folder ?? "", ...next } }),
  };
}

/** A pending draft belongs to one space and folder. Switching either retires the old editor and its timer. */
function renderChanges(ctx: InspectorContext, Surface: typeof ChangesInspector) {
  const tab = tabContext(ctx);
  return <Surface key={JSON.stringify([ctx.address, tab.folder])} {...tab} />;
}

export const registerChangesTab = (): void =>
  registerInspectorTab({
    id: "changes",
    label: "Changes",
    render: (ctx) => renderChanges(ctx, ChangesInspector),
    phone: (ctx) => renderChanges(ctx, ChangesPhone),
  });
