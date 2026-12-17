import { describe, expect, it } from "vitest";

import type { Modification, Project, TestCase } from "@/lib/model";

import {
  moduleModifications,
  moduleProgress,
  moduleTestCases,
  progressOf,
} from "./module-progress";
import { moduleSources } from "./module-sources";
import { deploymentMonth, deploymentMonthValue, moduleSummary } from "./module-summary";
import {
  deploymentBlockers,
  moduleBlockers,
  needsManualSignOff,
  qaPassBlockers,
  withStatusHistory,
} from "./module-workflow";
import type { Module } from "../types/module";

const projects: Project[] = [
  { id: "p1", name: "VEnterprise", department: "IT", developer: "Ana" },
  { id: "p2", name: "Portal", department: "IT", developer: "Ben" },
];

const module = (overrides: Partial<Module> = {}): Module => ({
  id: "m1",
  projectId: "p1",
  projectName: "VEnterprise",
  name: "Sales Order",
  description: "",
  tester: "QA - Jessica",
  testingStartDate: null,
  testingCompletedDate: null,
  qaStatus: "In Progress",
  deploymentStatus: "Testing Stage",
  targetDeploymentDate: null,
  actualDeploymentDate: null,
  remarks: "",
  ...overrides,
});

const test = (id: string, suite: string, status: TestCase["status"], projectId?: string): TestCase => ({
  id,
  title: "VEnterprise",
  projectId,
  suite,
  steps: "",
  expected: "",
  status,
  lastRun: null,
});

describe("linking modules to existing records", () => {
  it("adopts the test cases that name the module in the same project", () => {
    const tests = [
      test("TC-1", "Sales Order", "Passed", "p1"),
      test("TC-2", "sales order", "Error", "p1"),
      test("TC-3", "Invoice", "Passed", "p1"),
      test("TC-4", "Sales Order", "Passed", "p2"),
    ];

    expect(moduleTestCases(module(), tests, projects).map((entry) => entry.id)).toEqual([
      "TC-1",
      "TC-2",
    ]);
  });

  it("still counts a test case saved before projects had ids, by its project name", () => {
    const legacy = test("TC-9", "Sales Order", "Passed");

    expect(moduleTestCases(module(), [legacy], projects).map((entry) => entry.id)).toEqual([
      "TC-9",
    ]);
  });

  it("adopts modifications raised against the module", () => {
    const modifications: Modification[] = [
      {
        id: "c1",
        projectId: "p1",
        projectName: "VEnterprise",
        module: "Sales Order",
        description: "Totals wrong",
        priority: "High",
        status: "In progress",
        developer: "Ana",
        notes: "",
      },
      {
        id: "c2",
        projectId: "p2",
        projectName: "Portal",
        module: "Sales Order",
        description: "Other project",
        priority: "Low",
        status: "Completed",
        developer: "Ben",
        notes: "",
      },
    ];

    expect(moduleModifications(module(), modifications).map((entry) => entry.id)).toEqual(["c1"]);
  });

  it("calculates progress from linked tests and leaves Not Applicable out of the share", () => {
    const progress = moduleProgress(
      [
        test("TC-1", "Sales Order", "Passed"),
        test("TC-2", "Sales Order", "Passed"),
        test("TC-3", "Sales Order", "Error"),
        test("TC-4", "Sales Order", "Not Tested"),
        test("TC-5", "Sales Order", "Not Applicable"),
      ],
      [],
    );

    expect(progress).toMatchObject({ total: 5, passed: 2, failed: 1, pending: 1, notApplicable: 1 });
    // Two of the four countable test cases passed.
    expect(progress.percent).toBe(50);
  });

  it("reports no progress rather than dividing by zero when nothing is linked", () => {
    expect(progressOf(module(), [], [], projects)).toMatchObject({ total: 0, percent: 0 });
  });
});

describe("the QA and deployment workflow", () => {
  const allPassed = moduleProgress([test("TC-1", "Sales Order", "Passed")], []);
  const halfDone = moduleProgress(
    [test("TC-1", "Sales Order", "Error"), test("TC-2", "Sales Order", "Not Tested")],
    [],
  );

  it("blocks QA sign-off while a linked test has an error or has not been run", () => {
    expect(qaPassBlockers(halfDone)).toHaveLength(2);
    expect(qaPassBlockers(allPassed)).toEqual([]);
  });

  it("blocks every deployment stage until QA has passed", () => {
    expect(deploymentBlockers("For Retesting", "Ready for Deployment", allPassed)).toEqual([
      "Ready for Deployment needs QA clearance: set the QA status to QA Passed first.",
    ]);
    expect(deploymentBlockers("QA Passed", "Ready for Deployment", allPassed)).toEqual([]);
  });

  it("always allows parking a module or sending it back for clearance", () => {
    expect(deploymentBlockers("With Issues", "On Hold", halfDone)).toEqual([]);
    expect(deploymentBlockers("Not Started", "Testing Completed", halfDone)).toEqual([]);
  });

  it("keeps QA Passed while the module waits to be deployed", () => {
    expect(moduleBlockers("QA Passed", "End-User Orientation", allPassed)).toEqual([]);
  });

  it("treats sign-off with no linked test cases as a judgement call", () => {
    const nothingLinked = moduleProgress([], []);

    expect(moduleBlockers("QA Passed", "Testing Stage", nothingLinked)).toEqual([]);
    expect(needsManualSignOff("QA Passed", nothingLinked)).toBe(true);
    expect(needsManualSignOff("In Progress", nothingLinked)).toBe(false);
  });
});

describe("recording who changed a module", () => {
  it("writes one history entry per changed status and stamps the sign-off", () => {
    const before = module({ qaStatus: "For Retesting" });
    const after = module({ qaStatus: "QA Passed", deploymentStatus: "For Turnover to Implementation Team" });

    const saved = withStatusHistory(after, before, "QA - Jessica");

    expect(saved.history).toHaveLength(2);
    expect(saved.history?.[0]).toMatchObject({
      by: "QA - Jessica",
      field: "QA status",
      from: "For Retesting",
      to: "QA Passed",
    });
    expect(saved.signedOffBy).toBe("QA - Jessica");
    expect(saved.signedOffAt).toEqual(expect.any(String));
  });

  it("records nothing when neither status moved, and never rewrites the first sign-off", () => {
    const before = module({
      qaStatus: "QA Passed",
      signedOffBy: "QA - Keren",
      signedOffAt: "2026-12-01T00:00:00.000Z",
    });
    const after = module({ qaStatus: "QA Passed", remarks: "Edited remarks" });

    const saved = withStatusHistory(after, before, "QA - Jessica");

    expect(saved.history).toBeUndefined();
    // Editing the remarks is not a sign-off, and it does not reassign the one on record.
    expect(saved.signedOffBy).toBe("QA - Keren");
    expect(
      withStatusHistory(after, { ...before, deploymentStatus: "On Hold" }, "QA - Jessica"),
    ).toMatchObject({ signedOffBy: "QA - Keren" });
  });

  it("keeps the trail of a module that was already signed off", () => {
    const before = module({
      qaStatus: "QA Passed",
      signedOffBy: "QA - Keren",
      signedOffAt: "2026-12-01T00:00:00.000Z",
      history: [
        { id: "e1", at: "2026-12-01T00:00:00.000Z", by: "QA - Keren", field: "QA status", from: "In Progress", to: "QA Passed" },
      ],
    });

    const saved = withStatusHistory(
      module({ qaStatus: "QA Passed", deploymentStatus: "Deployed" }),
      before,
      "QA - Jessica",
    );

    expect(saved.history).toHaveLength(2);
    expect(saved.history?.[1].id).toBe("e1");
    expect(saved.signedOffBy).toBe("QA - Keren");
  });
});

describe("modules listed from several workspaces", () => {
  it("resolves each module to the workspace that holds it", () => {
    const here = { owner: "", label: "QA-JESSICA", modules: [module({ id: "a" })] };
    const shared = {
      owner: "keren",
      label: "QA-KEREN",
      modules: [module({ id: "b" }), module({ id: "c" })],
    };

    const owners = moduleSources([here, shared]);

    // An edit is saved where the record lives, so a teammate's module is never copied here.
    expect(owners.get("a")).toBe(here);
    expect(owners.get("b")).toBe(shared);
    expect(owners.get("c")).toBe(shared);
    // A module being created belongs to no workspace yet.
    expect(owners.get("new")).toBeUndefined();
  });

  it("has no owner to find when only the open workspace is listed", () => {
    expect(moduleSources([{ owner: "", modules: [] }]).size).toBe(0);
  });
});

describe("the dashboard", () => {
  it("counts QA and deployment states separately", () => {
    const summary = moduleSummary([
      module({ id: "a", qaStatus: "QA Passed", deploymentStatus: "End-User Orientation" }),
      module({ id: "b", qaStatus: "QA Passed", deploymentStatus: "Deployed" }),
      module({ id: "c", qaStatus: "In Progress" }),
      module({ id: "d", qaStatus: "With Issues" }),
      module({ id: "e", qaStatus: "For Retesting" }),
      module({ id: "f", qaStatus: "QA Passed", deploymentStatus: "Ready for Deployment" }),
    ]);

    expect(summary).toEqual({
      total: 6,
      qaPassed: 3,
      ongoing: 1,
      withIssues: 1,
      forRetesting: 1,
      // Three modules were left at the default stage, and every stage is counted.
      deployment: {
        "Testing Stage": 3,
        "Testing Completed": 0,
        "For Turnover to Implementation Team": 0,
        "End-User Orientation": 1,
        "Ready for Deployment": 1,
        Deployed: 1,
        "On Hold": 0,
      },
      percent: 50,
    });
  });

  it("has no completion to report when there are no modules", () => {
    const summary = moduleSummary([]);

    expect(summary).toMatchObject({ total: 0, percent: 0 });
    // The stages still read as a pipeline with nothing in it, rather than disappearing.
    expect(Object.values(summary.deployment)).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });

  it("reads a target deployment as the month it is agreed for", () => {
    expect(deploymentMonth("2027-01-15")).toBe("Jan 2027");
    expect(deploymentMonth(null)).toBe("");
    expect(deploymentMonthValue("2027-01-15")).toBe("2027-01");
  });
});
