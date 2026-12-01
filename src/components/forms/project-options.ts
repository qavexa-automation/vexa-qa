import type { ComboboxOption } from "@/components/forms/option-combobox";
import type { Project } from "@/lib/model";

/** A project offered in a picker; the workspace label only shows when two names are the same. */
export type ProjectChoice = Project & { workspaceLabel?: string };

/**
 * Project choices for a record form. A record whose project was deleted keeps showing its saved
 * name, marked archived, so editing it does not silently change the project.
 */
export function projectOptions(
  projects: ProjectChoice[],
  editing?: { projectId: string; projectName: string },
): ComboboxOption[] {
  const counts = new Map<string, number>();
  for (const { name } of projects) {
    const key = name.trim().toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const options = projects.map((project) => ({
    value: project.id,
    label:
      project.workspaceLabel && (counts.get(project.name.trim().toLowerCase()) ?? 0) > 1
        ? `${project.name} · ${project.workspaceLabel}`
        : project.name,
  }));
  if (editing && editing.projectId && !projects.some((project) => project.id === editing.projectId))
    options.unshift({ value: editing.projectId, label: `${editing.projectName} (archived)` });
  return options;
}
