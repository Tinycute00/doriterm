import type { ReadRoot } from "@doriface/protocol";

/** An image a Markdown file points at, read from the file's machine as a blob; null when it can't be read. */
export type ReadImage = (path: string) => Promise<Blob | null>;

export const isMarkdown = (path: string): boolean => /\.(md|markdown|mdx)$/i.test(path);

/** A link that leaves the file for the web or mail, opened outside the app; anything else names a file. */
export const isExternal = (href: string): boolean => /^(https?:|mailto:)/i.test(href);

/**
 * The path `href` names, read from the folder of the Markdown file at `file`, as that file's machine spells paths
 * (absolute, or under `~/`). A query or fragment is not part of the file.
 */
export function besideFile(file: string, href: string): string | null {
  let target: string;
  try {
    target = decodeURI(href.replace(/[?#].*$/, ""));
  } catch (error) {
    if (error instanceof URIError) return null;
    throw error;
  }
  const absolute = target.startsWith("/");
  const parts = absolute ? [] : file.split("/").slice(0, -1);
  for (const part of target.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  const joined = parts.filter((part) => part !== "").join("/");
  return absolute || file.startsWith("/") ? `/${joined}` : joined;
}

/**
 * Where the images of the Markdown file at `file` may be read from: the folder its opener named (`given`, the pane's
 * `root`) when the file lies under it, as both are spelled; otherwise the file's own project, found on its machine.
 */
export function readRootOf(file: string, given: string | undefined): ReadRoot {
  if (given !== undefined && given !== "" && (file === given || file.startsWith(`${given.replace(/\/+$/, "")}/`)))
    return { kind: "folder", folder: given };
  return { kind: "project", file };
}
