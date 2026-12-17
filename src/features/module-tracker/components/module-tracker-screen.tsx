"use client";

import { useMemo, useState } from "react";
import { Boxes, Plus } from "lucide-react";

import { ResourceEmpty } from "@/components/data-table/resource-empty";
import { ConfirmDialog } from "@/components/forms/confirm-dialog";
import { FilterCombobox, valueOptions } from "@/components/forms/filter-combobox";
import { projectOptions, type ProjectChoice } from "@/components/forms/project-options";
import { Button } from "@/components/ui/button";
import type { Modification, Project, TestCase } from "@/lib/model";
import { matchesSearch } from "@/lib/search-params";

import {
  moduleModifications,
  moduleProgress,
  moduleTestCases,
  type ModuleProgress,
} from "../lib/module-progress";
import { moduleSources } from "../lib/module-sources";
import { deploymentMonth, deploymentMonthValue, moduleSummary } from "../lib/module-summary";
import { moduleBlockers, withStatusHistory } from "../lib/module-workflow";
import { MODULE_DEPLOYMENT_STATUSES, MODULE_QA_STATUSES, type Module } from "../types/module";
import { ModuleDetails } from "./module-details";
import { ModuleForm } from "./module-form";
import { ModuleSummaryCards } from "./module-summary-cards";
import { ModuleTable } from "./module-table";

/**
 * Another workspace the user owns or edits. Its projects are offered here, because Project
 * Maintenance lists them too, and its modules are listed and edited here as well: the save goes
 * to the workspace that holds the record, so two QAs work from one list.
 */
export type ModuleWorkspace = {
  owner: string;
  label: string;
  modules: Module[];
  projects: Project[];
  tests: TestCase[];
  modifications: Modification[];
};

export type ModuleFilters = {
  projectId: string;
  name: string;
  qaStatus: string;
  deploymentStatus: string;
  tester: string;
  /** YYYY-MM of the target deployment. */
  month: string;
};

export const emptyModuleFilters: ModuleFilters = {
  projectId: "",
  name: "",
  qaStatus: "",
  deploymentStatus: "",
  tester: "",
  month: "",
};

type Source = ModuleWorkspace & { canEdit: boolean };

export function ModuleTrackerScreen({
  modules,
  projects,
  tests,
  modifications,
  sources = [],
  search,
  filters,
  onFiltersChange,
  onChange,
  onCreateElsewhere,
  onSaveElsewhere,
  onDeleteElsewhere,
  onNotice,
  onManageProjects,
  qaName = "",
  workspaceLabel,
  readOnly = false,
}: {
  modules: Module[];
  projects: Project[];
  tests: TestCase[];
  modifications: Modification[];
  /** Other workspaces whose projects and modules belong in this list. */
  sources?: ModuleWorkspace[];
  /** The workspace search box, which serves whichever view is open. */
  search: string;
  /** Owned by the caller so the choices survive leaving the view and coming back. */
  filters: ModuleFilters;
  onFiltersChange: (filters: ModuleFilters) => void;
  onChange: (modules: Module[]) => void;
  /** Saves a new module into the workspace that owns its project. */
  onCreateElsewhere?: (module: Module, owner: string) => void;
  /** Saves a change to a module held in another workspace, where that record lives. */
  onSaveElsewhere?: (module: Module, owner: string) => void;
  /** Deletes a module held in another workspace. */
  onDeleteElsewhere?: (module: Module, owner: string) => void;
  onNotice: (message: string) => void;
  onManageProjects: () => void;
  /** The signed-in QA, recorded against every status change. */
  qaName?: string;
  workspaceLabel?: string;
  readOnly?: boolean;
}) {
  const [editing, setEditing] = useState<Module | null>(null);
  const [adding, setAdding] = useState(false);
  const [viewing, setViewing] = useState<Module | null>(null);
  const [deleting, setDeleting] = useState<Module | null>(null);

  const here: Source = useMemo(
    () => ({
      owner: "",
      label: workspaceLabel ?? "",
      canEdit: !readOnly,
      modules,
      projects,
      tests,
      modifications,
    }),
    [workspaceLabel, readOnly, modules, projects, tests, modifications],
  );
  // Every workspace offered here is one the QA owns or edits, so its modules are editable too;
  // the caller routes the save to that workspace.
  const all: Source[] = useMemo(
    () => [
      here,
      ...sources.map((source) => ({
        ...source,
        canEdit: !readOnly && !!onSaveElsewhere,
      })),
    ],
    [here, sources, readOnly, onSaveElsewhere],
  );
  const combined = sources.length > 0;

  /** Which workspace each module is stored in, so progress is read from that workspace. */
  const owners = useMemo(() => moduleSources(all), [all]);
  const rows = useMemo(() => all.flatMap((source) => source.modules), [all]);

  const progressCache = useMemo(() => {
    const cache = new Map<string, ModuleProgress>();
    for (const source of all) {
      for (const module of source.modules) {
        cache.set(
          module.id,
          moduleProgress(
            moduleTestCases(module, source.tests, source.projects),
            moduleModifications(module, source.modifications),
          ),
        );
      }
    }
    return cache;
  }, [all]);
  const blank = moduleProgress([], []);
  const progressFor = (module: Module) => progressCache.get(module.id) ?? blank;

  // Every project the user can reach, the same set Project Maintenance lists.
  const projectChoices: ProjectChoice[] = useMemo(
    () =>
      all.flatMap((source) =>
        source.projects.map((project) => ({ ...project, workspaceLabel: source.label })),
      ),
    [all],
  );
  const projectOf = (projectId: string) =>
    all.find((source) => source.projects.some((project) => project.id === projectId));
  // The form asks about the project and name being typed, which may not be saved yet.
  const progressForEntry = (projectId: string, name: string) => {
    const source = projectOf(projectId) ?? here;
    const draft = { projectId, name } as Module;
    return moduleProgress(
      moduleTestCases(draft, source.tests, source.projects),
      moduleModifications(draft, source.modifications),
    );
  };

  const setFilter = <K extends keyof ModuleFilters>(key: K, value: ModuleFilters[K]) =>
    onFiltersChange({ ...filters, [key]: value });
  const unique = (values: string[]) => [...new Set(values.map((value) => value.trim()).filter(Boolean))].sort();
  const months = useMemo(
    () =>
      unique(rows.map((module) => deploymentMonthValue(module.targetDeploymentDate)))
        .map((value) => ({ value, label: deploymentMonth(`${value}-01`) })),
    [rows],
  );
  const testers = useMemo(() => unique(rows.map((module) => module.tester)), [rows]);
  const names = useMemo(() => unique(rows.map((module) => module.name)), [rows]);

  const visible = useMemo(
    () =>
      rows.filter(
        (module) =>
          (!filters.projectId || module.projectId === filters.projectId) &&
          (!filters.name || module.name.trim() === filters.name) &&
          (!filters.qaStatus || module.qaStatus === filters.qaStatus) &&
          (!filters.deploymentStatus || module.deploymentStatus === filters.deploymentStatus) &&
          (!filters.tester || module.tester.trim() === filters.tester) &&
          (!filters.month ||
            deploymentMonthValue(module.targetDeploymentDate) === filters.month) &&
          matchesSearch(search, [
            module.name,
            module.projectName,
            module.description,
            module.tester,
            module.qaStatus,
            module.deploymentStatus,
            module.remarks,
          ]),
      ),
    [rows, filters, search],
  );
  const summary = useMemo(() => moduleSummary(visible), [visible]);
  const hasFilters = !!search.trim() || Object.values(filters).some(Boolean);

  function save(next: Module) {
    const source = owners.get(next.id);
    const previous = source?.modules.find((module) => module.id === next.id);
    const stamped = withStatusHistory(next, previous, qaName);
    if (previous && source) {
      // A module is saved in the workspace that holds it, so a teammate's record is changed
      // there rather than copied into this one. That save reports its own result.
      if (source !== here) {
        onSaveElsewhere?.(stamped, source.owner);
        return;
      }
      onChange(modules.map((module) => (module.id === next.id ? stamped : module)));
      onNotice("Module updated");
      return;
    }
    // A module can only link to a project in its own workspace, so it is saved where that
    // project lives. Creating it here would leave it with no project at all.
    const target = projectOf(stamped.projectId);
    if (target && target !== here && onCreateElsewhere) {
      onCreateElsewhere(stamped, target.owner);
      return;
    }
    onChange([stamped, ...modules]);
    onNotice("Module added");
  }

  /** An inline status change goes through the same workflow rules as the form. */
  function update(next: Module) {
    const blockers = moduleBlockers(next.qaStatus, next.deploymentStatus, progressFor(next));
    if (blockers.length) {
      onNotice(blockers[0]);
      return;
    }
    save(next);
  }

  function remove(module: Module) {
    const source = owners.get(module.id) ?? here;
    setDeleting(null);
    if (source !== here) {
      onDeleteElsewhere?.(module, source.owner);
      return;
    }
    onChange(modules.filter((entry) => entry.id !== module.id));
    onNotice("Module deleted");
  }

  const viewingSource = viewing ? (owners.get(viewing.id) ?? here) : here;
  const editingSource = editing ? (owners.get(editing.id) ?? here) : here;
  // A module can only link to a project in its own workspace, so an edit chooses from that
  // workspace's projects. Only a new module picks from every project the QA can reach.
  const editingProjects: ProjectChoice[] = useMemo(
    () =>
      editing
        ? editingSource.projects.map((project) => ({
            ...project,
            workspaceLabel: editingSource.label,
          }))
        : projectChoices,
    [editing, editingSource, projectChoices],
  );

  return (
    <section aria-label="Module Tracker" className="space-y-4">
      <ModuleSummaryCards summary={summary} />

      <div className="flex flex-wrap items-center gap-2">
        <FilterCombobox
          allLabel="All projects"
          label="Filter modules by project"
          onChange={(value) => setFilter("projectId", value)}
          // projectOptions names the workspace only where two projects share a name, so an
          // unambiguous project reads as itself rather than carrying a QA's name around.
          options={projectOptions(projectChoices)}
          value={
            projectChoices.some((project) => project.id === filters.projectId)
              ? filters.projectId
              : ""
          }
        />
        <FilterCombobox
          allLabel="All modules"
          label="Filter by module"
          onChange={(value) => setFilter("name", value)}
          options={valueOptions(names)}
          value={filters.name}
        />
        <FilterCombobox
          allLabel="All QA statuses"
          label="Filter by QA status"
          onChange={(value) => setFilter("qaStatus", value)}
          options={valueOptions(MODULE_QA_STATUSES)}
          value={filters.qaStatus}
        />
        <FilterCombobox
          allLabel="All deployment statuses"
          label="Filter by deployment status"
          onChange={(value) => setFilter("deploymentStatus", value)}
          options={valueOptions(MODULE_DEPLOYMENT_STATUSES)}
          value={filters.deploymentStatus}
        />
        <FilterCombobox
          allLabel="All QA testers"
          label="Filter by assigned QA tester"
          onChange={(value) => setFilter("tester", value)}
          options={valueOptions(testers)}
          value={filters.tester}
        />
        <FilterCombobox
          allLabel="All target months"
          label="Filter by target deployment month"
          onChange={(value) => setFilter("month", value)}
          options={months}
          value={filters.month}
        />
        {Object.values(filters).some(Boolean) && (
          <Button onClick={() => onFiltersChange(emptyModuleFilters)} type="button" variant="outline">
            Reset filters
          </Button>
        )}
        {!readOnly && (
          <Button
            className="ml-auto"
            disabled={!projectChoices.length}
            onClick={() => setAdding(true)}
            type="button"
          >
            <Plus aria-hidden="true" />
            Add module
          </Button>
        )}
      </div>

      {visible.length ? (
        <ModuleTable
          canEdit={(module) => (owners.get(module.id) ?? here).canEdit}
          modules={visible}
          onDelete={setDeleting}
          onEdit={setEditing}
          onUpdate={update}
          onView={setViewing}
          progressFor={progressFor}
          readOnly={readOnly}
          workspaceOf={combined ? (module) => (owners.get(module.id) ?? here).label : undefined}
        />
      ) : (
        <ResourceEmpty
          icon={<Boxes />}
          title={hasFilters ? "No matching modules" : "No modules yet"}
          description={
            hasFilters
              ? "Try a different search or filter."
              : projectChoices.length
                ? "Add a module to track QA and deployment for a slice of a project."
                : "Add a project in Project Maintenance before tracking its modules."
          }
          action={
            hasFilters ? (
              <Button onClick={() => onFiltersChange(emptyModuleFilters)} type="button" variant="outline">
                Reset filters
              </Button>
            ) : projectChoices.length ? (
              !readOnly && (
                <Button onClick={() => setAdding(true)} type="button">
                  <Plus aria-hidden="true" />
                  Add module
                </Button>
              )
            ) : (
              <Button onClick={onManageProjects} type="button" variant="outline">
                Go to Project Maintenance
              </Button>
            )
          }
        />
      )}

      {(adding || editing) && (
        <ModuleForm
          disabled={readOnly}
          initialProjectId={filters.projectId}
          module={editing}
          onClose={() => {
            setAdding(false);
            setEditing(null);
          }}
          onSave={save}
          progressFor={progressForEntry}
          projects={editingProjects}
          workspaceLabel={
            editing
              ? editingSource.label
              : combined
                ? "saved to the selected project’s workspace"
                : workspaceLabel
          }
        />
      )}
      {viewing && (
        <ModuleDetails
          modifications={moduleModifications(viewing, viewingSource.modifications)}
          module={viewing}
          onClose={() => setViewing(null)}
          onEdit={
            viewingSource.canEdit
              ? () => {
                  setEditing(viewing);
                  setViewing(null);
                }
              : undefined
          }
          progress={progressFor(viewing)}
          tests={moduleTestCases(viewing, viewingSource.tests, viewingSource.projects)}
        />
      )}
      <ConfirmDialog
        confirmLabel="Delete module"
        description={
          deleting
            ? `Delete ${deleting.name} from ${deleting.projectName}? Its test cases and modifications are not deleted.`
            : ""
        }
        onCancel={() => setDeleting(null)}
        onConfirm={() => deleting && remove(deleting)}
        open={!!deleting}
        title="Delete this module?"
      />
    </section>
  );
}
