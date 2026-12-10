import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";

// Delete entries in the given folders of `root` that are not listed in `keep` ("models/x").
export async function removeUnusedFolders(root: string, parents: readonly string[], keep: readonly string[]): Promise<string[]> {
  const removed: string[] = [];
  for (const parent of parents) {
    const entries = await readdir(join(root, parent)).catch(() => [] as string[]);
    for (const entry of entries) {
      const relative = `${parent}/${entry}`;
      if (keep.includes(relative)) continue;
      await rm(join(root, relative), { recursive: true, force: true });
      removed.push(relative);
    }
  }
  return removed;
}
