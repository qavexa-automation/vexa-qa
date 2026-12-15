import type { Modification, Project, TestCase } from "@/lib/model";

import type { Module } from "../types/module";

/**
 * Test cases and modifications already name their module as free text — Test Lab calls the
 * field Module and stores it on `suite`. A module therefore adopts the records that name it,
 * so nothing has to be encoded a second time and records made before the Module Tracker
 * existed count towards their module straight away.
 */
const sameName = (left: string, right: string) =>
  left.trim().toLowerCase() === right.trim().toLowerCase();

/** A test case links to its project by id; older ones only repeat the project name. */
function testProjectId(test: TestCase, projects: Project[]): string | undefined {
  if (test.projectId) return test.projectId;
  const named = projects.filter((project) => sameName(project.name, test.title));
  return named.length === 1 ? named[0].id : undefined;
}

export function moduleTestCases(
  module: Module,
  tests: TestCase[],
  projects: Project[],
): TestCase[] {
  return tests.filter(
    (test) =>
      sameName(test.suite, module.name) && testProjectId(test, projects) === module.projectId,
  );
}

export function moduleModifications(module: Module, modifications: Modification[]): Modification[] {
  return modifications.filter(
    (modification) =>
      sameName(modification.module, module.name) && modification.projectId === module.projectId,
  );
}

export type ModuleProgress = {
  total: number;
  passed: number;
  failed: number;
  pending: number;
  /** Test cases marked Not Applicable, which are excluded from the percentage. */
  notApplicable: number;
  /** Passed as a share of the test cases that count, 0 when none do. */
  percent: number;
  /** Linked modifications that are not Completed. */
  openModifications: number;
};

export function moduleProgress(tests: TestCase[], modifications: Modification[]): ModuleProgress {
  const passed = tests.filter((test) => test.status === "Passed").length;
  const failed = tests.filter((test) => test.status === "Error").length;
  const notApplicable = tests.filter((test) => test.status === "Not Applicable").length;
  const pending = tests.filter((test) => test.status === "Not Tested").length;
  const countable = tests.length - notApplicable;
  return {
    total: tests.length,
    passed,
    failed,
    pending,
    notApplicable,
    percent: countable > 0 ? Math.round((passed / countable) * 100) : 0,
    openModifications: modifications.filter(
      (modification) => modification.status !== "Completed",
    ).length,
  };
}

/** The progress of one module against a whole workspace's records. */
export function progressOf(
  module: Module,
  tests: TestCase[],
  modifications: Modification[],
  projects: Project[],
): ModuleProgress {
  return moduleProgress(
    moduleTestCases(module, tests, projects),
    moduleModifications(module, modifications),
  );
}
