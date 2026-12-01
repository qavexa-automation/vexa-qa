import { describe, expect, it } from "vitest";

import { projectOptions } from "./project-options";

const project = (id: string, name: string, workspaceLabel?: string) => ({
  id,
  name,
  department: "IT",
  developer: "Ana",
  workspaceLabel,
});

describe("project picker labels", () => {
  it("shows only project names, adding the workspace when two names match", () => {
    expect(
      projectOptions([
        project("a", "VE-SALES ORDER", "QA-JESSICA"),
        project("b", "VEOne", "QA-KEREN"),
        project("c", "veone ", "QA-JESSICA"),
      ]).map(({ label }) => label),
    ).toEqual(["VE-SALES ORDER", "VEOne · QA-KEREN", "veone  · QA-JESSICA"]);
  });
});
