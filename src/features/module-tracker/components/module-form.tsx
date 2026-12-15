"use client";

import { useRef, useState, type FormEvent } from "react";

import { ConfirmDialog } from "@/components/forms/confirm-dialog";
import { OptionCombobox } from "@/components/forms/option-combobox";
import { projectOptions } from "@/components/forms/project-options";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { Project } from "@/lib/model";

import type { ModuleProgress } from "../lib/module-progress";
import { moduleBlockers, needsManualSignOff } from "../lib/module-workflow";
import { moduleInputSchema, type ModuleFormValues } from "../schemas/module-schema";
import {
  MODULE_DEPLOYMENT_STATUSES,
  MODULE_QA_STATUSES,
  type Module,
  type ModuleDeploymentStatus,
  type ModuleQaStatus,
} from "../types/module";

type DateKey =
  | "testingStartDate"
  | "testingCompletedDate"
  | "targetDeploymentDate"
  | "actualDeploymentDate";

function blankModule(projectId: string): ModuleFormValues {
  return {
    projectId,
    name: "",
    description: "",
    tester: "",
    testingStartDate: "",
    testingCompletedDate: "",
    qaStatus: "Not Started",
    deploymentStatus: "Testing Stage",
    targetDeploymentDate: "",
    actualDeploymentDate: "",
    remarks: "",
  };
}

export function ModuleForm({
  module,
  projects,
  initialProjectId = "",
  disabled,
  workspaceLabel,
  progressFor,
  onSave,
  onClose,
}: {
  module: Module | null;
  projects: Project[];
  /** The project a new module starts in, when the list is filtered to one. */
  initialProjectId?: string;
  disabled: boolean;
  workspaceLabel?: string;
  /** Live progress for the project and module name being typed, for the sign-off rules. */
  progressFor: (projectId: string, name: string) => ModuleProgress;
  onSave: (module: Module) => void | Promise<void>;
  onClose: () => void;
}) {
  const [initial] = useState<ModuleFormValues>(() =>
    module
      ? {
          projectId: module.projectId,
          name: module.name,
          description: module.description,
          tester: module.tester,
          testingStartDate: module.testingStartDate ?? "",
          testingCompletedDate: module.testingCompletedDate ?? "",
          qaStatus: module.qaStatus,
          deploymentStatus: module.deploymentStatus,
          targetDeploymentDate: module.targetDeploymentDate ?? "",
          actualDeploymentDate: module.actualDeploymentDate ?? "",
          remarks: module.remarks,
        }
      : blankModule(initialProjectId),
  );
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState("");
  const [pending, setPending] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [moduleId] = useState(() => module?.id ?? crypto.randomUUID());
  const formRef = useRef<HTMLFormElement>(null);
  const saveErrorRef = useRef<HTMLDivElement>(null);
  const submitting = useRef(false);
  const dirty = JSON.stringify(initial) !== JSON.stringify(values);
  const progress = progressFor(values.projectId, values.name);
  const blockers = moduleBlockers(values.qaStatus, values.deploymentStatus, progress);
  const manualSignOff = needsManualSignOff(values.qaStatus, progress);

  const change = <K extends keyof ModuleFormValues>(key: K, value: ModuleFormValues[K]) => {
    setValues((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: "" }));
  };
  const requestClose = () => {
    if (submitting.current) return;
    if (dirty) setDiscard(true);
    else onClose();
  };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || submitting.current) return;
    const result = moduleInputSchema.safeParse(values);
    if (!result.success) {
      const next: Record<string, string> = {};
      for (const issue of result.error.issues) next[String(issue.path[0])] ??= issue.message;
      setErrors(next);
      requestAnimationFrame(() =>
        formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(),
      );
      return;
    }
    if (blockers.length) {
      setSaveError(blockers[0]);
      requestAnimationFrame(() => saveErrorRef.current?.focus());
      return;
    }
    const entered = result.data;
    const project = projects.find((candidate) => candidate.id === entered.projectId);
    submitting.current = true;
    setPending(true);
    setSaveError("");
    try {
      await onSave({
        // An edit keeps what this form does not show: the module's history and sign-off.
        ...(module ?? {}),
        id: moduleId,
        projectId: entered.projectId,
        projectName: project?.name ?? module?.projectName ?? "",
        name: entered.name,
        description: entered.description,
        tester: entered.tester,
        testingStartDate: entered.testingStartDate || null,
        testingCompletedDate: entered.testingCompletedDate || null,
        qaStatus: entered.qaStatus,
        deploymentStatus: entered.deploymentStatus,
        targetDeploymentDate: entered.targetDeploymentDate || null,
        actualDeploymentDate: entered.actualDeploymentDate || null,
        remarks: entered.remarks,
      });
      onClose();
    } catch (error) {
      setSaveError(
        error instanceof Error ? error.message : "Unable to save the module. Try again.",
      );
      requestAnimationFrame(() => saveErrorRef.current?.focus());
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }

  function dateField(key: DateKey, label: string) {
    return (
      <Field data-invalid={!!errors[key]}>
        <FieldLabel htmlFor={`module-${key}`}>{label} (optional)</FieldLabel>
        <Input
          aria-describedby={errors[key] ? `module-${key}-error` : undefined}
          aria-invalid={!!errors[key]}
          id={`module-${key}`}
          onChange={(event) => change(key, event.target.value)}
          type="date"
          value={values[key]}
        />
        {errors[key] && <FieldError id={`module-${key}-error`}>{errors[key]}</FieldError>}
      </Field>
    );
  }

  return (
    <>
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) requestClose();
        }}
      >
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
          <DialogHeader className="pr-6">
            <DialogTitle className="font-sans text-xl font-semibold">
              {module ? "Edit module" : "New module"}
            </DialogTitle>
            <DialogDescription>
              {workspaceLabel && `${workspaceLabel} · `}Test cases and modifications that name this
              module are counted automatically.
            </DialogDescription>
          </DialogHeader>
          <form ref={formRef} onSubmit={submit} noValidate>
            <fieldset
              disabled={disabled || pending}
              className="m-0 grid min-w-0 gap-4 border-0 p-0"
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <OptionCombobox
                  error={errors.projectId}
                  id="module-project"
                  label="Project *"
                  onChange={(value) => change("projectId", value)}
                  options={projectOptions(
                    projects,
                    module ? { projectId: module.projectId, projectName: module.projectName } : undefined,
                  )}
                  placeholder="Select project"
                  value={values.projectId}
                />
                <Field data-invalid={!!errors.name}>
                  <FieldLabel htmlFor="module-name">Module name *</FieldLabel>
                  <Input
                    aria-describedby={errors.name ? "module-name-error" : "module-name-hint"}
                    aria-invalid={!!errors.name}
                    id="module-name"
                    onChange={(event) => change("name", event.target.value)}
                    placeholder="Sales Order"
                    required
                    value={values.name}
                  />
                  {errors.name ? (
                    <FieldError id="module-name-error">{errors.name}</FieldError>
                  ) : (
                    <FieldDescription id="module-name-hint">
                      Match the Module written on its test cases to link them.
                    </FieldDescription>
                  )}
                </Field>
              </div>
              <Field>
                <FieldLabel htmlFor="module-description">Module description (optional)</FieldLabel>
                <Textarea
                  id="module-description"
                  onChange={(event) => change("description", event.target.value)}
                  placeholder="What this module covers and anything QA should know before testing it…"
                  rows={3}
                  value={values.description}
                />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="module-tester">Assigned QA tester (optional)</FieldLabel>
                  <Input
                    id="module-tester"
                    onChange={(event) => change("tester", event.target.value)}
                    placeholder="Who is testing it"
                    value={values.tester}
                  />
                </Field>
                <div className="grid grid-cols-2 gap-4">
                  {dateField("testingStartDate", "Testing start")}
                  {dateField("testingCompletedDate", "Testing done")}
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <OptionCombobox
                  error={errors.qaStatus}
                  id="module-qa-status"
                  label="QA status *"
                  onChange={(value) => change("qaStatus", value as ModuleQaStatus)}
                  options={MODULE_QA_STATUSES.map((value) => ({ value, label: value }))}
                  placeholder="Select QA status"
                  value={values.qaStatus}
                />
                <OptionCombobox
                  error={errors.deploymentStatus}
                  id="module-deployment-status"
                  label="Deployment status *"
                  onChange={(value) =>
                    change("deploymentStatus", value as ModuleDeploymentStatus)
                  }
                  options={MODULE_DEPLOYMENT_STATUSES.map((value) => ({ value, label: value }))}
                  placeholder="Select deployment status"
                  value={values.deploymentStatus}
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                {dateField("targetDeploymentDate", "Target deployment")}
                {dateField("actualDeploymentDate", "Actual deployment")}
              </div>
              <Field>
                <FieldLabel htmlFor="module-remarks">Remarks (optional)</FieldLabel>
                <Textarea
                  id="module-remarks"
                  onChange={(event) => change("remarks", event.target.value)}
                  placeholder="Handover notes, blockers, or what the next step is…"
                  rows={3}
                  value={values.remarks}
                />
              </Field>
              {values.name.trim() && (
                <p className="text-sm text-muted-foreground">
                  {progress.total
                    ? `${progress.total} linked test ${progress.total === 1 ? "case" : "cases"}: ${progress.passed} passed, ${progress.failed} with errors, ${progress.pending} not run.`
                    : "No test cases name this module yet."}
                </p>
              )}
              {blockers.length > 0 && (
                <Alert variant="destructive">
                  <AlertTitle>The workflow is not satisfied yet</AlertTitle>
                  <AlertDescription>
                    <ul className="list-disc pl-4">
                      {blockers.map((blocker) => (
                        <li key={blocker}>{blocker}</li>
                      ))}
                    </ul>
                  </AlertDescription>
                </Alert>
              )}
              {!blockers.length && manualSignOff && (
                <Alert>
                  <AlertTitle>Signing off by hand</AlertTitle>
                  <AlertDescription>
                    No test cases name this module, so saving it as QA Passed records your sign-off
                    on your judgement alone.
                  </AlertDescription>
                </Alert>
              )}
              {Object.values(errors).some(Boolean) && (
                <p role="alert" className="text-sm text-destructive">
                  Check the highlighted fields before saving.
                </p>
              )}
            </fieldset>
            {saveError && (
              <Alert className="mt-4" ref={saveErrorRef} tabIndex={-1} variant="destructive">
                <AlertDescription>{saveError}</AlertDescription>
              </Alert>
            )}
            <div className="mt-4 flex justify-end gap-2 border-t border-border pt-4">
              <Button disabled={pending} onClick={requestClose} type="button" variant="outline">
                Cancel
              </Button>
              <Button
                className="min-w-28"
                disabled={disabled || pending || blockers.length > 0}
                type="submit"
              >
                {pending ? "Saving…" : module ? "Save changes" : "Add module"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        confirmLabel="Discard changes"
        description="This module has unsaved changes. Discard them and close the form?"
        onCancel={() => setDiscard(false)}
        onConfirm={onClose}
        open={discard}
        title="Discard unsaved changes?"
      />
    </>
  );
}
