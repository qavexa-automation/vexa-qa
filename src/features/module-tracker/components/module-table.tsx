"use client";

import { useMemo } from "react";
import { createColumnHelper } from "@tanstack/react-table";
import { Eye, Pencil, Trash2 } from "lucide-react";

import {
  dateFilter,
  filterDateRange,
  filterOptions,
  filterText,
  optionsFilter,
  textFilter,
} from "@/components/data-table/column-filter";
import { DataTable } from "@/components/data-table/data-table";
import { DataTableColumnHeader } from "@/components/data-table/data-table-column-header";
import type { DataTableFeatures } from "@/components/data-table/data-table-features";
import { RowActions } from "@/components/data-table/row-actions";
import { sortByRank } from "@/components/data-table/sort-by-rank";
import { useClientTable } from "@/components/data-table/use-client-table";
import { InlineStatusSelect } from "@/components/forms/inline-status-select";
import { DateCell, PersonCell, RecordTile, TextCell } from "@/components/workspace-tables/cells";
import {
  moduleDeploymentStatusRank,
  moduleDeploymentStatusTone,
  moduleQaStatusRank,
  moduleQaStatusTone,
} from "@/lib/status-tones";

import { deploymentMonth } from "../lib/module-summary";
import type { ModuleProgress } from "../lib/module-progress";
import {
  MODULE_DEPLOYMENT_STATUSES,
  MODULE_QA_STATUSES,
  type Module,
  type ModuleDeploymentStatus,
  type ModuleQaStatus,
} from "../types/module";

const columnHelper = createColumnHelper<DataTableFeatures, Module>();

/** The share of linked test cases that passed, with the figures behind it. */
function ProgressCell({ progress }: { progress: ModuleProgress }) {
  const label = progress.total
    ? `${progress.passed} of ${progress.total - progress.notApplicable} passed · ${progress.failed} with errors · ${progress.pending} not run`
    : "No test cases linked to this module yet";
  return (
    <div className="flex min-w-28 flex-col gap-1" title={label}>
      <span className="text-xs font-medium tabular-nums">
        {progress.total ? `${progress.percent}%` : "—"}
      </span>
      <span aria-hidden="true" className="h-1 w-full overflow-hidden rounded-full bg-muted">
        <span
          className="block h-full bg-primary transition-all"
          style={{ width: `${progress.total ? progress.percent : 0}%` }}
        />
      </span>
      <span className="sr-only">{label}</span>
    </div>
  );
}

export function ModuleTable({
  modules,
  progressFor,
  workspaceOf,
  canEdit,
  onView,
  onEdit,
  onDelete,
  onUpdate,
  readOnly = false,
}: {
  modules: Module[];
  progressFor: (module: Module) => ModuleProgress;
  /** The workspace a module is stored in; given only when several are listed together. */
  workspaceOf?: (module: Module) => string;
  /** Another workspace's module is shown but not changed from here. */
  canEdit?: (module: Module) => boolean;
  onView: (module: Module) => void;
  onEdit: (module: Module) => void;
  onDelete: (module: Module) => void;
  /** Saves an inline status change; the screen enforces the workflow before it lands. */
  onUpdate: (module: Module) => void;
  readOnly?: boolean;
}) {
  const editable = (module: Module) => !readOnly && (canEdit?.(module) ?? true);
  const columns = useMemo(
    () =>
      columnHelper.columns([
        columnHelper.accessor("projectName", {
          filterFn: filterText,
          sortFn: "text",
          meta: { filter: textFilter("Project"), cellClassName: "font-medium" },
          header: ({ column }) => <DataTableColumnHeader column={column} title="Project" />,
          cell: ({ getValue }) => <TextCell value={getValue()} />,
        }),
        ...(workspaceOf
          ? [
              columnHelper.accessor((module) => workspaceOf(module), {
                id: "workspace",
                filterFn: filterText,
                sortFn: "text",
                meta: { filter: textFilter("Workspace") },
                header: ({ column }) => <DataTableColumnHeader column={column} title="Workspace" />,
                cell: ({ getValue }) => <TextCell value={getValue()} />,
              }),
            ]
          : []),
        columnHelper.accessor("name", {
          filterFn: filterText,
          sortFn: "text",
          meta: { filter: textFilter("Module"), exportId: true },
          header: ({ column }) => <DataTableColumnHeader column={column} title="Module" />,
          cell: ({ row }) => (
            <button
              aria-label={`View ${row.original.name}`}
              className="block max-w-64 truncate rounded-md text-left font-medium outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
              onClick={() => onView(row.original)}
              title={row.original.name}
              type="button"
            >
              {row.original.name}
            </button>
          ),
        }),
        columnHelper.accessor("tester", {
          filterFn: filterText,
          sortFn: "text",
          meta: { filter: textFilter("Assigned QA") },
          header: ({ column }) => <DataTableColumnHeader column={column} title="Assigned QA" />,
          cell: ({ row }) => <PersonCell name={row.original.tester} />,
        }),
        columnHelper.accessor((module) => module.qaStatus, {
          id: "qaStatus",
          filterFn: filterOptions,
          sortFn: sortByRank(moduleQaStatusRank),
          meta: { filter: optionsFilter("QA status", MODULE_QA_STATUSES) },
          header: ({ column }) => <DataTableColumnHeader column={column} title="QA status" />,
          cell: ({ row }) => (
            <InlineStatusSelect
              readOnly={!editable(row.original)}
              label={`QA status for ${row.original.projectName}: ${row.original.name}`}
              onChange={(next: ModuleQaStatus) => onUpdate({ ...row.original, qaStatus: next })}
              options={MODULE_QA_STATUSES}
              tone={moduleQaStatusTone}
              value={row.original.qaStatus}
            />
          ),
        }),
        // Filtered and sorted on the percentage it shows, so an export reads the same.
        columnHelper.accessor((module) => `${progressFor(module).percent}%`, {
          id: "progress",
          filterFn: filterText,
          sortFn: sortByRank((value: string) => Number.parseInt(value, 10) || 0),
          meta: { filter: textFilter("QA progress") },
          header: ({ column }) => <DataTableColumnHeader column={column} title="QA progress" />,
          cell: ({ row }) => <ProgressCell progress={progressFor(row.original)} />,
        }),
        columnHelper.accessor((module) => module.testingCompletedDate ?? "", {
          id: "testingCompletedDate",
          filterFn: filterDateRange,
          sortFn: "text",
          sortDescFirst: true,
          meta: { filter: dateFilter("Date completed") },
          header: ({ column }) => <DataTableColumnHeader column={column} title="Date completed" />,
          cell: ({ row }) => <DateCell value={row.original.testingCompletedDate} />,
        }),
        columnHelper.accessor((module) => module.targetDeploymentDate ?? "", {
          id: "targetDeploymentDate",
          filterFn: filterDateRange,
          sortFn: "text",
          sortDescFirst: true,
          meta: { filter: dateFilter("Target deployment") },
          header: ({ column }) => (
            <DataTableColumnHeader column={column} title="Target deployment" />
          ),
          // Targets are agreed by month even when a full date is on record.
          cell: ({ row }) => (
            <TextCell value={deploymentMonth(row.original.targetDeploymentDate) || "—"} />
          ),
        }),
        columnHelper.accessor((module) => module.deploymentStatus, {
          id: "deploymentStatus",
          filterFn: filterOptions,
          sortFn: sortByRank(moduleDeploymentStatusRank),
          meta: { filter: optionsFilter("Deployment status", MODULE_DEPLOYMENT_STATUSES) },
          header: ({ column }) => (
            <DataTableColumnHeader column={column} title="Deployment status" />
          ),
          cell: ({ row }) => (
            <InlineStatusSelect
              readOnly={!editable(row.original)}
              label={`Deployment status for ${row.original.projectName}: ${row.original.name}`}
              onChange={(next: ModuleDeploymentStatus) =>
                onUpdate({ ...row.original, deploymentStatus: next })
              }
              options={MODULE_DEPLOYMENT_STATUSES}
              tone={moduleDeploymentStatusTone}
              value={row.original.deploymentStatus}
            />
          ),
        }),
        columnHelper.display({
          id: "actions",
          enableHiding: false,
          meta: { cellClassName: "w-px", headerClassName: "w-px" },
          header: () => <span className="sr-only">Actions</span>,
          cell: ({ row }) => (
            <RowActions
              revealOnHover
              actions={[
                { label: "View module", icon: Eye, onSelect: () => onView(row.original) },
                ...(!editable(row.original)
                  ? []
                  : [
                      { label: "Edit module", icon: Pencil, onSelect: () => onEdit(row.original) },
                      {
                        label: "Delete module",
                        icon: Trash2,
                        onSelect: () => onDelete(row.original),
                        destructive: true,
                      },
                    ]),
              ]}
              subject={`${row.original.projectName}: ${row.original.name}`}
            />
          ),
        }),
      ]),
    [progressFor, workspaceOf, canEdit, onView, onEdit, onDelete, onUpdate, readOnly],
  );
  const table = useClientTable({
    storageKey: "modules",
    columns,
    data: modules,
    getRowId: (module) => module.id,
  });
  return (
    <DataTable
      ariaLabel="Module records"
      exportName="Modules"
      renderTile={(module) => (
        <RecordTile
          action={
            <RowActions
              actions={[
                { label: "View module", icon: Eye, onSelect: () => onView(module) },
                ...(!editable(module)
                  ? []
                  : [
                      { label: "Edit module", icon: Pencil, onSelect: () => onEdit(module) },
                      {
                        label: "Delete module",
                        icon: Trash2,
                        onSelect: () => onDelete(module),
                        destructive: true,
                      },
                    ]),
              ]}
              subject={`${module.projectName}: ${module.name}`}
            />
          }
          meta={[
            ...(workspaceOf ? [{ label: "Workspace", value: workspaceOf(module) }] : []),
            { label: "Assigned QA", value: module.tester || "—" },
            { label: "QA progress", value: <ProgressCell progress={progressFor(module)} /> },
            { label: "Date completed", value: <DateCell value={module.testingCompletedDate} /> },
            {
              label: "Target deployment",
              value: deploymentMonth(module.targetDeploymentDate) || "—",
            },
            {
              label: "Deployment",
              value: (
                <InlineStatusSelect
                  readOnly={!editable(module)}
                  label={`Deployment status for ${module.projectName}: ${module.name}`}
                  onChange={(next: ModuleDeploymentStatus) =>
                    onUpdate({ ...module, deploymentStatus: next })
                  }
                  options={MODULE_DEPLOYMENT_STATUSES}
                  tone={moduleDeploymentStatusTone}
                  value={module.deploymentStatus}
                />
              ),
            },
          ]}
          status={
            <InlineStatusSelect
              readOnly={!editable(module)}
              label={`QA status for ${module.projectName}: ${module.name}`}
              onChange={(next: ModuleQaStatus) => onUpdate({ ...module, qaStatus: next })}
              options={MODULE_QA_STATUSES}
              tone={moduleQaStatusTone}
              value={module.qaStatus}
            />
          }
          subtitle={module.projectName}
          title={module.name}
        />
      )}
      table={table}
    />
  );
}
