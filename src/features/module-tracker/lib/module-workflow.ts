import type { ModuleProgress } from "./module-progress";
import type { Module, ModuleDeploymentStatus, ModuleQaStatus } from "../types/module";

/**
 * The deployment workflow, in order:
 *
 *   QA testing → issue resolution → retesting → QA Passed
 *     → turnover to the implementation team → end-user orientation
 *     → ready for deployment → deployed
 *
 * Nothing reaches a stage past QA before QA clears it, and QA only clears a module whose linked
 * test cases have all been run and passed. Testing Stage, Testing Completed and On Hold are
 * always reachable: a module is in those stages while QA is still working, or parked.
 */
const DEPLOYMENT_REQUIRING_CLEARANCE: ModuleDeploymentStatus[] = [
  "For Turnover to Implementation Team",
  "End-User Orientation",
  "Ready for Deployment",
  "Deployed",
];

/** Why this module cannot be marked QA Passed yet, in the order worth fixing. */
export function qaPassBlockers(progress: ModuleProgress): string[] {
  const blockers: string[] = [];
  if (progress.failed > 0) {
    blockers.push(
      `${progress.failed} linked test ${progress.failed === 1 ? "case has" : "cases have"} an error.`,
    );
  }
  if (progress.pending > 0) {
    blockers.push(
      `${progress.pending} linked test ${progress.pending === 1 ? "case has" : "cases have"} not been run.`,
    );
  }
  return blockers;
}

/** Why this module cannot take the given deployment status yet. */
export function deploymentBlockers(
  qaStatus: ModuleQaStatus,
  deploymentStatus: ModuleDeploymentStatus,
  progress: ModuleProgress,
): string[] {
  if (!DEPLOYMENT_REQUIRING_CLEARANCE.includes(deploymentStatus)) return [];
  if (qaStatus !== "QA Passed") {
    return [`${deploymentStatus} needs QA clearance: set the QA status to QA Passed first.`];
  }
  return qaPassBlockers(progress);
}

/** Every reason the module as entered cannot be saved, ready to show above the form. */
export function moduleBlockers(
  qaStatus: ModuleQaStatus,
  deploymentStatus: ModuleDeploymentStatus,
  progress: ModuleProgress,
): string[] {
  const blockers =
    qaStatus === "QA Passed" && progress.total > 0 ? qaPassBlockers(progress) : [];
  return [...blockers, ...deploymentBlockers(qaStatus, deploymentStatus, progress)].filter(
    (blocker, index, all) => all.indexOf(blocker) === index,
  );
}

/** True when QA sign-off is a judgement call rather than a calculation. */
export function needsManualSignOff(qaStatus: ModuleQaStatus, progress: ModuleProgress): boolean {
  return qaStatus === "QA Passed" && progress.total === 0;
}

/**
 * Records a status change on the module's own history. The history is append-only and newest
 * first, so a module keeps the trail of who moved it and when even after it ships.
 */
export function withStatusHistory(next: Module, previous: Module | undefined, by: string): Module {
  const at = new Date().toISOString();
  // The first sign-off stands: a later edit, or a teammate's save, never takes it over. Moving
  // back to retesting keeps it too, because the history above it shows the module went back.
  const signOff =
    next.qaStatus === "QA Passed" && previous?.qaStatus !== "QA Passed"
      ? { signedOffBy: by, signedOffAt: at }
      : previous?.signedOffAt
        ? { signedOffBy: previous.signedOffBy, signedOffAt: previous.signedOffAt }
        : {};
  const changes: { field: "QA status" | "Deployment status"; from: string; to: string }[] = [];
  if (previous?.qaStatus !== next.qaStatus) {
    changes.push({ field: "QA status", from: previous?.qaStatus ?? "", to: next.qaStatus });
  }
  if (previous?.deploymentStatus !== next.deploymentStatus) {
    changes.push({
      field: "Deployment status",
      from: previous?.deploymentStatus ?? "",
      to: next.deploymentStatus,
    });
  }
  if (!changes.length) return { ...next, ...signOff };
  return {
    ...next,
    ...signOff,
    history: [
      ...changes.map((change) => ({ id: crypto.randomUUID(), at, by, ...change })),
      ...(previous?.history ?? next.history ?? []),
    ].slice(0, 100),
  };
}
