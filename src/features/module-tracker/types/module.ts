/**
 * A module is a slice of a project that QA signs off as a unit: Sales Order, Invoice,
 * Importation. Test cases and modifications already name their module as free text, so a
 * module links to the records that exist rather than asking anyone to encode them again.
 *
 * QA status and deployment status are deliberately separate. A module that passed testing in
 * December and ships in January stays QA Passed while its deployment status moves on.
 */
export const MODULE_QA_STATUSES = [
  "Not Started",
  "In Progress",
  "With Issues",
  "For Retesting",
  "QA Passed",
] as const;

/** The deployment stages, in the order a module passes through them. On Hold parks it. */
export const MODULE_DEPLOYMENT_STATUSES = [
  "Testing Stage",
  "Testing Completed",
  "For Turnover to Implementation Team",
  "End-User Orientation",
  "Ready for Deployment",
  "Deployed",
  "On Hold",
] as const;

export type ModuleQaStatus = (typeof MODULE_QA_STATUSES)[number];
export type ModuleDeploymentStatus = (typeof MODULE_DEPLOYMENT_STATUSES)[number];

/**
 * The deployment stages were named differently when the Module Tracker shipped. A stored module
 * keeps whatever it was saved with, so each old name maps onto the stage that replaced it when
 * the workspace is read. The database save does the same, so an older client cannot be rejected.
 */
export const LEGACY_MODULE_DEPLOYMENT_STATUSES: Record<string, ModuleDeploymentStatus> = {
  "Pending QA Clearance": "Testing Stage",
  "For Deployment Approval": "For Turnover to Implementation Team",
  "Scheduled for Deployment": "Ready for Deployment",
  Deferred: "On Hold",
};

/** The stage a stored value means today, leaving anything already current untouched. */
export function currentDeploymentStatus(value: unknown): unknown {
  return typeof value === "string" && value in LEGACY_MODULE_DEPLOYMENT_STATUSES
    ? LEGACY_MODULE_DEPLOYMENT_STATUSES[value]
    : value;
}

/** One recorded status change: who moved it, when, and from what to what. */
export type ModuleEvent = {
  id: string;
  /** ISO timestamp of the change. */
  at: string;
  /** The display name of whoever made it; empty in a local-only workspace. */
  by: string;
  field: "QA status" | "Deployment status";
  from: string;
  to: string;
};

export type Module = {
  id: string;
  projectId: string;
  /** Kept alongside the id so a module still reads correctly if its project is removed. */
  projectName: string;
  name: string;
  description: string;
  /** The QA tester the module is assigned to. */
  tester: string;
  /** YYYY-MM-DD, or null while the date is unknown. */
  testingStartDate: string | null;
  testingCompletedDate: string | null;
  qaStatus: ModuleQaStatus;
  deploymentStatus: ModuleDeploymentStatus;
  targetDeploymentDate: string | null;
  actualDeploymentDate: string | null;
  remarks: string;
  /** Who signed QA off, and when. Written the first time the module reaches QA Passed. */
  signedOffBy?: string;
  signedOffAt?: string;
  /** Every status change, newest first. Absent on modules saved before history existed. */
  history?: ModuleEvent[];
};

export type ModuleInput = Omit<Module, "id" | "history" | "signedOffBy" | "signedOffAt">;
