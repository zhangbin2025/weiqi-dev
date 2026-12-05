import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, realpath, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";

export interface WorkspaceDefinition {
  id: string;
  path: string;
}

export interface ResolvedWorkspace {
  id: string;
  root: string;
}

export interface WorkspaceDirectoryEntry {
  name: string;
  path: string;
  type: "file" | "directory" | "symlink" | "other";
}

export interface WorkspaceDirectoryListing {
  path: string;
  entries: WorkspaceDirectoryEntry[];
  totalEntries: number;
  truncated: boolean;
}

export async function resolveWorkspaces(definitions: WorkspaceDefinition[]): Promise<ResolvedWorkspace[]> {
  const resolved: ResolvedWorkspace[] = [];
  for (const definition of definitions) {
    const root = await realpath(definition.path);
    const metadata = await stat(root);
    if (!metadata.isDirectory()) {
      throw new Error("Workspace root is not a directory: " + definition.id);
    }
    resolved.push({ id: definition.id, root });
  }
  return resolved;
}

export function findWorkspace(workspaces: ResolvedWorkspace[], id: string): ResolvedWorkspace {
  const workspace = workspaces.find((candidate) => candidate.id === id);
  if (!workspace) throw new Error("Unknown workspace: " + id);
  return workspace;
}

function assertInsideRoot(root: string, candidate: string): void {
  const relative = path.relative(root, candidate);
  if (relative === ".." || relative.startsWith(".." + path.sep) || path.isAbsolute(relative)) {
    throw new Error("Path escapes the configured workspace");
  }
}

export async function resolveWorkspacePath(workspace: ResolvedWorkspace, relativePath: string, allowMissing = false): Promise<string> {
  if (!relativePath || path.isAbsolute(relativePath)) {
    throw new Error("A non-empty relative path is required");
  }
  const candidate = path.resolve(workspace.root, relativePath);
  assertInsideRoot(workspace.root, candidate);

  let cursor = candidate;
  const missingSegments: string[] = [];
  while (true) {
    try {
      const actual = await realpath(cursor);
      assertInsideRoot(workspace.root, actual);
      return path.join(actual, ...missingSegments.reverse());
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "ENOENT" || !allowMissing) throw error;
      const parent = path.dirname(cursor);
      if (parent === cursor) throw error;
      missingSegments.push(path.basename(cursor));
      cursor = parent;
    }
  }
}

export async function listWorkspaceDirectory(
  workspace: ResolvedWorkspace,
  relativePath = ".",
  maxEntries = 500
): Promise<WorkspaceDirectoryListing> {
  if (!Number.isInteger(maxEntries) || maxEntries < 1 || maxEntries > 1000) {
    throw new Error("maxEntries must be an integer between 1 and 1000");
  }
  const absolutePath = await resolveWorkspacePath(workspace, relativePath);
  const metadata = await stat(absolutePath);
  if (!metadata.isDirectory()) throw new Error("Path is not a directory");
  const children = await readdir(absolutePath, { withFileTypes: true });
  children.sort((left, right) => {
    const leftDirectory = left.isDirectory() ? 0 : 1;
    const rightDirectory = right.isDirectory() ? 0 : 1;
    return leftDirectory - rightDirectory || left.name.localeCompare(right.name);
  });
  const selected = children.slice(0, maxEntries);
  return {
    path: relativePath,
    entries: selected.map((entry) => ({
      name: entry.name,
      path: path.posix.join(relativePath === "." ? "" : relativePath.replaceAll("\\", "/"), entry.name),
      type: entry.isSymbolicLink()
        ? "symlink"
        : entry.isDirectory()
          ? "directory"
          : entry.isFile()
            ? "file"
            : "other"
    })),
    totalEntries: children.length,
    truncated: children.length > selected.length
  };
}

export async function readWorkspaceFile(workspace: ResolvedWorkspace, relativePath: string, maxBytes = 1_000_000): Promise<string> {
  const absolutePath = await resolveWorkspacePath(workspace, relativePath);
  const metadata = await stat(absolutePath);
  if (!metadata.isFile()) throw new Error("Path is not a regular file");
  if (metadata.size > maxBytes) throw new Error("File exceeds the configured read limit");
  return readFile(absolutePath, "utf8");
}

export async function writeWorkspaceFile(workspace: ResolvedWorkspace, relativePath: string, content: string, maxBytes = 1_000_000): Promise<void> {
  if (Buffer.byteLength(content, "utf8") > maxBytes) {
    throw new Error("Content exceeds the configured write limit");
  }
  const absolutePath = await resolveWorkspacePath(workspace, relativePath, true);
  const parent = path.dirname(absolutePath);
  await mkdir(parent, { recursive: true });
  const verifiedParent = await realpath(parent);
  assertInsideRoot(workspace.root, verifiedParent);
  const target = path.join(verifiedParent, path.basename(absolutePath));
  assertInsideRoot(workspace.root, target);
  const temporary = path.join(verifiedParent, "." + path.basename(target) + "." + randomUUID() + ".tmp");
  try {
    await writeFile(temporary, content, { encoding: "utf8", flag: "wx", mode: 0o600 });
    await rename(temporary, target);
  } catch (error) {
    const { unlink } = await import("node:fs/promises");
    await unlink(temporary).catch(() => undefined);
    throw error;
  }
}
