import type { FileTreeNode, TreeRow } from "../types";

export function buildVisibleTreeRows(
  tree: FileTreeNode | null,
  expandedDirectories: Set<string>
): TreeRow[] {
  if (!tree) {
    return [];
  }

  const rows: TreeRow[] = [];

  function visit(node: FileTreeNode, depth: number) {
    rows.push({ ...node, depth });

    const isExpanded = depth === 0 || expandedDirectories.has(node.path);
    if (node.kind === "directory" && node.children && isExpanded) {
      for (const child of node.children) {
        visit(child, depth + 1);
      }
    }
  }

  visit(tree, 0);
  return rows;
}

export function detectLanguage(path: string): string {
  if (path.endsWith(".tsx") || path.endsWith(".ts")) {
    return "typescript";
  }
  if (path.endsWith(".js") || path.endsWith(".jsx")) {
    return "javascript";
  }
  if (path.endsWith(".py")) {
    return "python";
  }
  if (path.endsWith(".json")) {
    return "json";
  }
  if (path.endsWith(".html")) {
    return "html";
  }

  return "plaintext";
}
