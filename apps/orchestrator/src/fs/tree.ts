import fs from "node:fs/promises";
import path from "node:path";
import type { FileTreeNode } from "../types/protocol.js";
import { resolveSafePath, toPosixRelativePath } from "../utils/pathGuard.js";

interface TreeOptions {
  maxDepth?: number;
}

export async function buildFileTree(rootDir: string, relativePath: string, options?: TreeOptions): Promise<FileTreeNode> {
  const maxDepth = options?.maxDepth ?? 6;
  const startPath = resolveSafePath(rootDir, relativePath);

  const tree = await walk(startPath, rootDir, 0, maxDepth);
  if (!tree) {
    throw new Error(`Unable to read tree at path: ${relativePath}`);
  }

  return tree;
}

async function walk(
  currentPath: string,
  rootDir: string,
  depth: number,
  maxDepth: number
): Promise<FileTreeNode | null> {
  let stat;
  try {
    stat = await fs.stat(currentPath);
  } catch (error) {
    if (isSkippableFsError(error)) {
      return null;
    }

    throw error;
  }

  const relative = toPosixRelativePath(rootDir, currentPath);

  if (!stat.isDirectory() || depth >= maxDepth) {
    return {
      name: path.basename(currentPath) || ".",
      path: relative,
      kind: stat.isDirectory() ? "directory" : "file"
    };
  }

  let entries;
  try {
    entries = await fs.readdir(currentPath, { withFileTypes: true, encoding: "utf8" });
  } catch (error) {
    if (isSkippableFsError(error)) {
      return {
        name: path.basename(currentPath) || ".",
        path: relative,
        kind: "directory",
        children: []
      };
    }

    throw error;
  }

  const visibleEntries = entries.filter((entry) => !entry.name.startsWith(".git"));

  visibleEntries.sort((a, b) => {
    if (a.isDirectory() && !b.isDirectory()) {
      return -1;
    }

    if (!a.isDirectory() && b.isDirectory()) {
      return 1;
    }

    return a.name.localeCompare(b.name);
  });

  const childNodes = await Promise.all(
    visibleEntries.map((entry) => walk(path.join(currentPath, entry.name), rootDir, depth + 1, maxDepth))
  );
  const children = childNodes.filter((node): node is FileTreeNode => node !== null);

  return {
    name: path.basename(currentPath) || ".",
    path: relative,
    kind: "directory",
    children
  };
}

function isSkippableFsError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }

  const withCode = error as Error & { code?: string };
  return withCode.code === "EPERM" || withCode.code === "EACCES" || withCode.code === "ENOENT";
}
