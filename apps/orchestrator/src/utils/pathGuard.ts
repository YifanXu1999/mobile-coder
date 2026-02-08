import path from "node:path";

export function resolveSafePath(rootDir: string, unsafeRelativePath: string): string {
  const cleanedInput = (unsafeRelativePath || ".").replace(/\0/g, "").trim();
  const normalized = path.posix.normalize(cleanedInput.replaceAll("\\", "/"));
  const withoutLeadingSlash = normalized.startsWith("/") ? normalized.slice(1) : normalized;
  const target = path.resolve(rootDir, withoutLeadingSlash);
  const normalizedRoot = path.resolve(rootDir);

  if (target !== normalizedRoot && !target.startsWith(`${normalizedRoot}${path.sep}`)) {
    throw new Error("Path escapes workspace root");
  }

  return target;
}

export function toPosixRelativePath(rootDir: string, absolutePath: string): string {
  return path.relative(rootDir, absolutePath).split(path.sep).join("/") || ".";
}
