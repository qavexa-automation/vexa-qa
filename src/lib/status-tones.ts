import type { StatusTone } from "@/components/ui/status-badge";
import type { CalendarEvent } from "@/features/activity-calendar";
import {
  MODULE_DEPLOYMENT_STATUSES,
  MODULE_QA_STATUSES,
  type ModuleDeploymentStatus,
  type ModuleQaStatus,
} from "@/features/module-tracker/types/module";
import {
  DEPLOYMENT_STATUSES,
  PRIORITIES,
  PROJECT_STATUSES,
  STATUSES,
  TEST_STATUSES,
  type Deployment,
  type Priority,
  type ProjectStatus,
  type Status,
  type TestCase,
} from "./model";

// Each workspace status maps onto one shared tone (DESIGN.md, "Status"). The label always
// accompanies the tone, so color never carries the meaning alone.
const statusTones: Record<Status, StatusTone> = {
  Backlog: "neutral",
  "In progress": "info",
  "In review": "attention",
  Completed: "positive",
};
const priorityTones: Record<Priority, StatusTone> = {
  Critical: "critical",
  High: "attention",
  Medium: "info",
  Low: "neutral",
};
const testTones: Record<TestCase["status"], StatusTone> = {
  Passed: "positive",
  Error: "critical",
  "Not Applicable": "neutral",
  "Not Tested": "neutral",
};
const deploymentTones: Record<Deployment["status"], StatusTone> = {
  Planned: "neutral",
  "In progress": "info",
  Deployed: "positive",
  Failed: "critical",
  "Rolled back": "attention",
};
const activityTones: Record<CalendarEvent["status"], StatusTone> = {
  Scheduled: "info",
  Completed: "positive",
  Cancelled: "neutral",
};
const projectTones: Record<ProjectStatus, StatusTone> = {
  "Not Started": "neutral",
  "Requirements Gathering": "info",
  "Analysis & Design": "info",
  "In Development": "info",
  "For QA Testing": "attention",
  "For UAT": "attention",
  "For Deployment": "attention",
  Deployed: "positive",
  "On Hold": "attention",
  Cancelled: "neutral",
};

// A module carries two independent statuses, so each has its own scale. `accent` is blue and
// `info` is violet in this system, which is why active work reads blue.
const moduleQaTones: Record<ModuleQaStatus, StatusTone> = {
  "Not Started": "neutral",
  "In Progress": "accent",
  "With Issues": "critical",
  "For Retesting": "attention",
  "QA Passed": "positive",
};
// The deployment stages cool off as they advance and warm up at the finish line: blue while it is
// being tested, teal once testing is done, violet at turnover, cyan while users are being
// oriented, amber when it is ready to ship, green once it is live, red when it is parked.
const moduleDeploymentTones: Record<ModuleDeploymentStatus, StatusTone> = {
  "Testing Stage": "accent",
  "Testing Completed": "teal",
  "For Turnover to Implementation Team": "info",
  "End-User Orientation": "cyan",
  "Ready for Deployment": "attention",
  Deployed: "positive",
  "On Hold": "critical",
};

export const statusTone = (status: Status) => statusTones[status];
export const moduleQaStatusTone = (status: ModuleQaStatus) => moduleQaTones[status];
export const moduleDeploymentStatusTone = (status: ModuleDeploymentStatus) =>
  moduleDeploymentTones[status];
export const moduleQaStatusRank = (status: ModuleQaStatus) => MODULE_QA_STATUSES.indexOf(status);
export const moduleDeploymentStatusRank = (status: ModuleDeploymentStatus) =>
  MODULE_DEPLOYMENT_STATUSES.indexOf(status);
export const priorityTone = (priority: Priority) => priorityTones[priority];
export const testStatusTone = (status: TestCase["status"]) => testTones[status];
export const deploymentStatusTone = (status: Deployment["status"]) => deploymentTones[status];
export const activityStatusTone = (status: CalendarEvent["status"]) => activityTones[status];
export const projectStatusTone = (status: ProjectStatus) => projectTones[status];
export const projectStatusRank = (status: ProjectStatus) => PROJECT_STATUSES.indexOf(status);

// Workflow order for sorting: Critical first, Backlog before Completed, and so on.
export const priorityRank = (priority: Priority) => PRIORITIES.indexOf(priority);
export const statusRank = (status: Status) => STATUSES.indexOf(status);
export const testStatusRank = (status: TestCase["status"]) => TEST_STATUSES.indexOf(status);
export const deploymentStatusRank = (status: Deployment["status"]) =>
  DEPLOYMENT_STATUSES.indexOf(status);
