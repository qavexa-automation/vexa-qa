import {
  MODULE_DEPLOYMENT_STATUSES,
  type Module,
  type ModuleDeploymentStatus,
} from "../types/module";

export type ModuleSummary = {
  total: number;
  qaPassed: number;
  ongoing: number;
  withIssues: number;
  forRetesting: number;
  /** One count per deployment stage, including the stages no module is in. */
  deployment: Record<ModuleDeploymentStatus, number>;
  /** Modules that passed QA as a share of all modules. */
  percent: number;
};

/** The dashboard's figures. QA and deployment are counted separately, as they are tracked. */
export function moduleSummary(modules: Module[]): ModuleSummary {
  const qaStatus = (status: Module["qaStatus"]) =>
    modules.filter((module) => module.qaStatus === status).length;
  const qaPassed = qaStatus("QA Passed");
  return {
    total: modules.length,
    qaPassed,
    ongoing: qaStatus("In Progress"),
    withIssues: qaStatus("With Issues"),
    forRetesting: qaStatus("For Retesting"),
    // Every stage is counted, so an empty one still reads as a stage with nothing in it.
    deployment: Object.fromEntries(
      MODULE_DEPLOYMENT_STATUSES.map((stage) => [
        stage,
        modules.filter((module) => module.deploymentStatus === stage).length,
      ]),
    ) as Record<ModuleDeploymentStatus, number>,
    percent: modules.length ? Math.round((qaPassed / modules.length) * 100) : 0,
  };
}

/** "Jan 2027" — a target deployment is agreed by month, even when a date is on record. */
export function deploymentMonth(date: string | null | undefined): string {
  if (!date) return "";
  const [year, month] = date.split("-");
  if (!year || !month) return "";
  const label = new Date(Number(year), Number(month) - 1, 1).toLocaleString("en-US", {
    month: "short",
  });
  return `${label} ${year}`;
}

/** The YYYY-MM a module's target deployment falls in, for the month filter. */
export function deploymentMonthValue(date: string | null | undefined): string {
  return date ? date.slice(0, 7) : "";
}
