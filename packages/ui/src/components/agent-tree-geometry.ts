/** One cell of a row's tree guides: "│" a continuing ancestor, "├" / "└" the row's own joint, "" a spent ancestor. */
export type AgentTreeGuide = "│" | "├" | "└" | "";

/** Width of one tree guide column of a sidebar row in pixels: one level's indent. */
export const AGENT_TREE_GUIDE_PX = 20;

/** Width of the reserved fold-control column in pixels. */
export const AGENT_TREE_DISCLOSURE_PX = 18;

/** Left padding of an agent row (`px-2`), in pixels. */
const ROW_PADDING_LEFT_PX = 8;

/** Where a sidebar row's guide runs inside its cell: under the state glyph of the row one level up. */
export const ROW_LINE_PX = 12;

/**
 * X offset in pixels of a row's fold control, capped at `depthCap`: a top-level row's sits in the fold column; a
 * sub-agent's is centred on its own guide, right before its glyph, as the joint of its row.
 */
export const agentRowLead = (depth: number, depthCap = 3): number => {
  const drawn = drawnDepth(depth, depthCap);
  if (drawn === 0) return ROW_PADDING_LEFT_PX;
  const line = ROW_PADDING_LEFT_PX + AGENT_TREE_DISCLOSURE_PX + AGENT_TREE_GUIDE_PX * (drawn - 1) + ROW_LINE_PX;
  return line - AGENT_TREE_DISCLOSURE_PX / 2;
};

/** How many levels of guides a row at `depth` draws, capped at `depthCap`; above 0 it is drawn as a sub-agent. */
export function drawnDepth(depth: number | undefined, depthCap: number): number {
  return Math.min(Math.max(0, depth ?? 0), Math.max(0, depthCap));
}

/** The guide cells a row at `depth` draws, capped at `depthCap`: the last `drawn` of its guides, padded with spent ones. */
export function guideCells(
  guides: readonly AgentTreeGuide[] | undefined,
  depth: number | undefined,
  depthCap: number,
): readonly AgentTreeGuide[] {
  const drawn = drawnDepth(depth, depthCap);
  if (drawn <= 0) return [];
  const raw = guides ?? [];
  if (raw.length >= drawn) return raw.slice(raw.length - drawn);
  return [...Array.from<AgentTreeGuide>({ length: drawn - raw.length }).fill(""), ...raw];
}
