import type { CloudBackend } from "@/lib/cloud-workspace";
import type { Module } from "@/features/module-tracker/types/module";
import type { Deployment, Issue, Modification, TestCase, Workspace } from "@/lib/model";

import type { WorkspaceSource } from "./workspace-records";

export type NewRecord =
  | { kind: "test"; record: TestCase }
  | { kind: "quest"; record: Issue }
  | { kind: "modification"; record: Modification }
  | { kind: "deployment"; record: Deployment }
  | { kind: "module"; record: Module };

/** The workspace, other than the current one, that owns a project. */
export function projectSource(sources: WorkspaceSource[], projectId: string | undefined) {
  if (!projectId) return undefined;
  return sources.find((source) =>
    (source.workspace.projects ?? []).some((project) => project.id === projectId),
  );
}

/** Adds a new record the way its own module would, including the quest activity entry. */
export function withNewRecord(workspace: Workspace, { kind, record }: NewRecord): Workspace {
  switch (kind) {
    case "test":
      return { ...workspace, tests: [...workspace.tests, record] };
    case "modification":
      return { ...workspace, modifications: [...(workspace.modifications ?? []), record] };
    case "deployment":
      return { ...workspace, deployments: [...(workspace.deployments ?? []), record] };
    case "module":
      return { ...workspace, modules: [record, ...(workspace.modules ?? [])] };
    case "quest":
      return {
        ...workspace,
        issues: [record, ...workspace.issues],
        activity: [
          {
            id: crypto.randomUUID(),
            text: `${record.id} created: ${record.title}`,
            date: new Date().toISOString(),
            kind: "issue" as const,
          },
          ...workspace.activity,
        ].slice(0, 40),
      };
  }
}

/**
 * Saves a new record into the workspace that owns its project, on top of that workspace's latest
 * copy so teammates' concurrent edits are kept. A revision conflict re-reads and tries again.
 */
export async function commitNewRecord(backend: CloudBackend, entry: NewRecord) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const latest = await backend.read();
    const projectId = entry.record.projectId;
    if (!(latest.workspace.projects ?? []).some((project) => project.id === projectId))
      throw new Error("That project was removed from its workspace. Choose another project.");
    try {
      await backend.save(withNewRecord(latest.workspace, entry), latest.revision);
      return;
    } catch (error) {
      if (!error || typeof error !== "object" || !("code" in error) || error.code !== "40001")
        throw error;
    }
  }
  throw new Error("That workspace is busy. Try saving again.");
}
