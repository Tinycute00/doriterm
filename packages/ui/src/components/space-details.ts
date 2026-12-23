/** The avatar hues, in the order a new space takes the least used one. */
export const AVATAR_COLORS = ["teal", "orange", "blue", "violet", "green", "pink"] as const;
export type AvatarColor = (typeof AVATAR_COLORS)[number];

/** A space's git state, given only when it is unusual (another branch, detached, ahead or behind, uncommitted). */
export interface SpaceGit {
  /** Absent when HEAD is detached. */
  readonly branch?: string;
  readonly detached: boolean;
  readonly ahead: number;
  readonly behind: number;
  readonly dirty: boolean;
}

const plural = (count: number, one: string): string => `${count} ${one}${count === 1 ? "" : "s"}`;

/** The branch, or "detached": the part that shrinks to an ellipsis. */
export function gitHead(git: SpaceGit): string {
  return git.detached || git.branch === undefined ? "detached" : git.branch;
}

/** The star for uncommitted changes, then ahead and behind: these always show whole. */
export function gitCounts(git: SpaceGit): string {
  return `${git.dirty ? "*" : ""}${git.ahead > 0 ? ` \u2191${git.ahead}` : ""}${git.behind > 0 ? ` \u2193${git.behind}` : ""}`;
}

/** `feat/x* \u21912 \u21931`: the branch (or "detached"), a star for uncommitted changes, then ahead and behind. */
export function gitText(git: SpaceGit): string {
  return gitHead(git) + gitCounts(git);
}

/** The same in words, for the tooltip and the accessible name. */
export function gitWords(git: SpaceGit): string {
  return [
    git.detached || git.branch === undefined ? "Detached HEAD" : `On ${git.branch}`,
    git.ahead > 0 ? `${plural(git.ahead, "commit")} ahead` : undefined,
    git.behind > 0 ? `${plural(git.behind, "commit")} behind` : undefined,
    git.dirty ? "uncommitted changes" : undefined,
  ]
    .filter((part) => part !== undefined)
    .join(", ");
}
