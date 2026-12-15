import { describe, expect, it, vi } from "vitest";

import { emptyWorkspace, type TestCase, type Workspace } from "@/lib/model";

import { commitNewRecord, projectSource, withNewRecord } from "./cross-workspace-create";
import type { WorkspaceSource } from "./workspace-records";

const project = { id: "p-keren", name: "VEOne", department: "IT", developer: "Ana" };
const team = (projects = [project]): Workspace => ({ ...emptyWorkspace(), projects });
const test: TestCase = {
  id: "TC-NEW",
  title: "Overtime",
  projectId: "p-keren",
  suite: "Payroll",
  steps: "Save overtime",
  expected: "Saved",
  status: "Not Tested",
  lastRun: null,
};

describe("Creating records in another workspace's project", () => {
  it("finds the workspace that owns the chosen project", () => {
    const sources: WorkspaceSource[] = [
      { owner: "keren", label: "QA-KEREN", role: "editor", workspace: team() },
    ];
    expect(projectSource(sources, "p-keren")?.owner).toBe("keren");
    expect(projectSource(sources, "p-mine")).toBeUndefined();
    expect(projectSource(sources, undefined)).toBeUndefined();
  });

  it("adds quests with an activity entry, like the Quest board does", () => {
    const quest = {
      id: "VXA-1",
      title: "Fix login",
      projectId: "p-keren",
      description: "",
      status: "Backlog" as const,
      priority: "High" as const,
      type: "Bug" as const,
      assignee: "Ana",
      xp: 50,
      labels: [],
      createdAt: "2026-12-01T00:00:00.000Z",
    };
    const next = withNewRecord(team(), { kind: "quest", record: quest });
    expect(next.issues).toEqual([quest]);
    expect(next.activity[0].text).toBe("VXA-1 created: Fix login");
  });

  it("adds a module to the workspace that owns its project, newest first", () => {
    const module = {
      id: "m-new",
      projectId: "p-keren",
      projectName: "VEOne",
      name: "Sales Order",
      description: "",
      tester: "QA - Jessica",
      testingStartDate: null,
      testingCompletedDate: null,
      qaStatus: "In Progress" as const,
      deploymentStatus: "Testing Stage" as const,
      targetDeploymentDate: null,
      actualDeploymentDate: null,
      remarks: "",
    };

    const next = withNewRecord(team(), { kind: "module", record: module });

    expect(next.modules).toEqual([module]);
    // A module can only link to a project in its own workspace, so it has to land here.
    expect(next.modules?.[0].projectId).toBe("p-keren");
  });

  it("saves on top of the latest copy and retries after a conflict", async () => {
    const latest = { ...team(), sprintGoal: "Teammate's change" };
    const backend = {
      read: vi.fn().mockResolvedValue({ workspace: latest, revision: 5 }),
      save: vi
        .fn()
        .mockRejectedValueOnce(Object.assign(new Error("changed"), { code: "40001" }))
        .mockResolvedValueOnce(6),
    };
    await commitNewRecord(backend, { kind: "test", record: test });
    expect(backend.save).toHaveBeenLastCalledWith(
      expect.objectContaining({ sprintGoal: "Teammate's change", tests: [test] }),
      5,
    );
  });

  it("refuses when the project was removed meanwhile", async () => {
    const backend = {
      read: vi.fn().mockResolvedValue({ workspace: team([]), revision: 2 }),
      save: vi.fn(),
    };
    await expect(commitNewRecord(backend, { kind: "test", record: test })).rejects.toThrow(
      "project was removed",
    );
    expect(backend.save).not.toHaveBeenCalled();
  });
});
