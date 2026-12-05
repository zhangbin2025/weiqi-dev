import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { listWorkspaceDirectory, readWorkspaceFile, resolveWorkspacePath, resolveWorkspaces, writeWorkspaceFile } from "./workspaces.js";

const roots: string[] = [];

async function makeWorkspace(): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), "weiqi-dev-test-"));
  roots.push(root);
  return root;
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("workspace confinement", () => {
  it("reads and atomically writes files within the configured workspace", async () => {
    const root = await makeWorkspace();
    const [workspace] = await resolveWorkspaces([{ id: "repo", path: root }]);
    if (!workspace) throw new Error("Workspace was not resolved");
    await writeWorkspaceFile(workspace, "src/main.ts", "export const answer = 42;");
    expect(await readWorkspaceFile(workspace, "src/main.ts")).toContain("42");
    expect(await readFile(path.join(root, "src/main.ts"), "utf8")).toContain("42");
  });

  it("rejects traversal outside the workspace", async () => {
    const root = await makeWorkspace();
    const [workspace] = await resolveWorkspaces([{ id: "repo", path: root }]);
    if (!workspace) throw new Error("Workspace was not resolved");
    await expect(resolveWorkspacePath(workspace, "../outside.txt", true)).rejects.toThrow("escapes");
  });

  it("rejects symlinks that point outside the workspace", async () => {
    const root = await makeWorkspace();
    const outside = await makeWorkspace();
    await writeFile(path.join(outside, "secret.txt"), "not for the model");
    await symlink(outside, path.join(root, "external"));
    const [workspace] = await resolveWorkspaces([{ id: "repo", path: root }]);
    if (!workspace) throw new Error("Workspace was not resolved");
    await expect(resolveWorkspacePath(workspace, "external/secret.txt")).rejects.toThrow("escapes");
  });

  it("rejects absolute paths", async () => {
    const root = await makeWorkspace();
    const [workspace] = await resolveWorkspaces([{ id: "repo", path: root }]);
    if (!workspace) throw new Error("Workspace was not resolved");
    await expect(resolveWorkspacePath(workspace, path.join(root, "x"))).rejects.toThrow("relative path");
  });

  it("lists directory entries with relative paths and types without following symlinks", async () => {
    const root = await makeWorkspace();
    const outside = await makeWorkspace();
    await mkdir(path.join(root, "src"));
    await writeFile(path.join(root, "README.md"), "readme");
    await writeFile(path.join(outside, "secret.txt"), "not listed");
    await symlink(outside, path.join(root, "external"));
    const [workspace] = await resolveWorkspaces([{ id: "repo", path: root }]);
    if (!workspace) throw new Error("Workspace was not resolved");

    const listing = await listWorkspaceDirectory(workspace);
    expect(listing.path).toBe(".");
    expect(listing.entries.map((entry) => [entry.name, entry.type])).toEqual([
      ["src", "directory"],
      ["external", "symlink"],
      ["README.md", "file"]
    ]);
    expect(listing.entries.find((entry) => entry.name === "src")?.path).toBe("src");
    await expect(listWorkspaceDirectory(workspace, "external")).rejects.toThrow("escapes");
  });
});
