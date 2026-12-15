"use client";

import { StatusBadge } from "@/components/ui/status-badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Separator } from "@/components/ui/separator";
import type { Modification, TestCase } from "@/lib/model";
import {
  moduleDeploymentStatusTone,
  moduleQaStatusTone,
  statusTone,
  testStatusTone,
} from "@/lib/status-tones";

import { deploymentMonth } from "../lib/module-summary";
import type { ModuleProgress } from "../lib/module-progress";
import type { Module } from "../types/module";

function Detail({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-sm break-words">{value || "—"}</dd>
    </div>
  );
}

const stamp = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });

/** Everything on one module: its dates, the records that count towards it, and its trail. */
export function ModuleDetails({
  module,
  progress,
  tests,
  modifications,
  onEdit,
  onClose,
}: {
  module: Module;
  progress: ModuleProgress;
  tests: TestCase[];
  modifications: Modification[];
  onEdit?: () => void;
  onClose: () => void;
}) {
  const history = module.history ?? [];
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader className="pr-6">
          <DialogTitle className="font-sans text-xl font-semibold">{module.name}</DialogTitle>
          <DialogDescription>{module.projectName}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge label={module.qaStatus} tone={moduleQaStatusTone(module.qaStatus)} />
            <StatusBadge
              label={module.deploymentStatus}
              tone={moduleDeploymentStatusTone(module.deploymentStatus)}
            />
            <span className="text-sm text-muted-foreground tabular-nums">
              {progress.total ? `${progress.percent}% of linked test cases passed` : "No linked test cases"}
            </span>
          </div>
          {module.description && <p className="text-sm">{module.description}</p>}
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <Detail label="Assigned QA" value={module.tester} />
            <Detail label="Testing started" value={module.testingStartDate} />
            <Detail label="Testing completed" value={module.testingCompletedDate} />
            <Detail
              label="Target deployment"
              value={deploymentMonth(module.targetDeploymentDate)}
            />
            <Detail label="Actual deployment" value={module.actualDeploymentDate} />
            <Detail
              label="QA sign-off"
              value={
                module.signedOffAt
                  ? `${module.signedOffBy || "Unnamed"} · ${stamp(module.signedOffAt)}`
                  : ""
              }
            />
          </dl>
          {module.remarks && (
            <div>
              <h3 className="text-xs font-medium text-muted-foreground">Remarks</h3>
              <p className="mt-0.5 text-sm break-words">{module.remarks}</p>
            </div>
          )}

          <Separator />
          <section>
            <h3 className="text-sm font-semibold">
              Linked test cases{" "}
              <span className="font-normal text-muted-foreground tabular-nums">
                {progress.total} total · {progress.passed} passed · {progress.failed} with errors ·{" "}
                {progress.pending} not run
              </span>
            </h3>
            {tests.length ? (
              <ul className="mt-2 grid gap-1.5">
                {tests.map((test) => (
                  <li key={test.id} className="flex items-center justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate" title={test.title}>
                      <span className="font-mono text-xs text-muted-foreground">{test.id}</span>{" "}
                      {test.title}
                    </span>
                    <StatusBadge label={test.status} size="sm" tone={testStatusTone(test.status)} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">
                No test case names this module yet. Write the module name in a test case&apos;s
                Module field in Test Lab and it will count here.
              </p>
            )}
          </section>

          {modifications.length > 0 && (
            <section>
              <h3 className="text-sm font-semibold">
                Linked modifications{" "}
                <span className="font-normal text-muted-foreground tabular-nums">
                  {progress.openModifications} still open
                </span>
              </h3>
              <ul className="mt-2 grid gap-1.5">
                {modifications.map((modification) => (
                  <li
                    key={modification.id}
                    className="flex items-center justify-between gap-3 text-sm"
                  >
                    <span className="min-w-0 truncate" title={modification.description}>
                      {modification.description || "(no description)"}
                    </span>
                    <StatusBadge
                      label={modification.status}
                      size="sm"
                      tone={statusTone(modification.status)}
                    />
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section>
            <h3 className="text-sm font-semibold">Status history</h3>
            {history.length ? (
              <ol className="mt-2 grid gap-1.5">
                {history.map((event) => (
                  <li key={event.id} className="text-sm">
                    <span className="text-muted-foreground">{stamp(event.at)}</span> ·{" "}
                    {event.field} {event.from ? `${event.from} → ` : "set to "}
                    <strong className="font-medium">{event.to}</strong>
                    {event.by && <span className="text-muted-foreground"> · {event.by}</span>}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">
                No status change has been recorded yet.
              </p>
            )}
          </section>
        </div>
        <div className="mt-4 flex justify-end gap-2 border-t border-border pt-4">
          <Button onClick={onClose} type="button" variant="outline">
            Close
          </Button>
          {onEdit && (
            <Button onClick={onEdit} type="button">
              Edit module
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
