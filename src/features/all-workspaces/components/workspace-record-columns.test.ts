import { expect, it } from "vitest";

import { workspaceRecordColumns } from "./workspace-record-columns";

it("shows Test Lab status immediately after the expected result and hides the last run", () => {
  const ids = workspaceRecordColumns("Test case").map((column) => column.id);
  const expectedResult = ids.indexOf("Expected result");
  expect(expectedResult).toBeGreaterThanOrEqual(0);
  expect(ids[expectedResult + 1]).toBe("status");
  expect(ids).not.toContain("Last run");
  // The QA stays left of the wide text columns, where it is read without scrolling.
  expect(ids.indexOf("QA")).toBeLessThan(ids.indexOf("Test details"));
});

it("offers the QA who recorded a modification as its own column", () => {
  const ids = workspaceRecordColumns("Modification").map((column) => column.id);

  expect(ids.indexOf("QA")).toBe(ids.indexOf("Developer") + 1);
  expect(ids.indexOf("QA")).toBeLessThan(ids.indexOf("Description"));
});
