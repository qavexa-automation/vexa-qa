"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { canDeleteRecord } from "../lib/delete-record";
import type { WorkspaceSource } from "../lib/workspace-records";
import { listSharedWorkspaces, readRelationalWorkspace } from "@/lib/relational-workspace";
import { supabase } from "@/lib/supabase";

/**
 * The other workspaces whose projects new records may use: every workspace the user owns or
 * edits, except the one currently open. Loaded when enabled and again on `reload`.
 */
export function useProjectSources({
  userId,
  ownLabel,
  currentOwner,
  enabled,
}: {
  userId?: string;
  ownLabel: string;
  currentOwner: string | null;
  enabled: boolean;
}) {
  const [sources, setSources] = useState<WorkspaceSource[]>([]);
  const request = useRef(0);

  const reload = useCallback(async () => {
    const client = supabase;
    const id = ++request.current;
    if (!enabled || !client || !userId) {
      setSources([]);
      return;
    }
    try {
      const workspaces = [
        { owner: userId, label: ownLabel },
        ...(await listSharedWorkspaces(client, userId)),
      ].filter((workspace) => workspace.owner !== currentOwner);
      const results = await Promise.allSettled(
        workspaces.map(async (workspace): Promise<WorkspaceSource> => {
          const { snapshot, role } = await readRelationalWorkspace(client, workspace.owner, userId);
          return { ...workspace, role, workspace: snapshot.workspace };
        }),
      );
      if (id !== request.current) return;
      // A workspace that can't be read simply offers no projects.
      setSources(
        results.flatMap((result) =>
          result.status === "fulfilled" && canDeleteRecord(result.value.role) ? [result.value] : [],
        ),
      );
    } catch {
      if (id === request.current) setSources([]);
    }
  }, [enabled, userId, ownLabel, currentOwner]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { sources, reload };
}
