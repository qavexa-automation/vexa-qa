import { z } from "zod";

import { MODULE_DEPLOYMENT_STATUSES, MODULE_QA_STATUSES } from "../types/module";

/** An empty string means "not set yet"; a filled one must be a real calendar date. */
const optionalDate = z.union([z.literal(""), z.iso.date("Enter a valid date.")]);

const moduleEventSchema = z.object({
  id: z.string().min(1),
  at: z.string().min(1),
  by: z.string(),
  field: z.enum(["QA status", "Deployment status"]),
  from: z.string(),
  to: z.string(),
});

/** What the form collects. Stored dates are nullable, so the form maps "" to null on submit. */
export const moduleInputSchema = z
  .object({
    projectId: z.string().min(1, "Select a project."),
    name: z.string().trim().min(1, "Enter a module name."),
    description: z.string().trim(),
    tester: z.string().trim(),
    testingStartDate: optionalDate,
    testingCompletedDate: optionalDate,
    qaStatus: z.enum(MODULE_QA_STATUSES),
    deploymentStatus: z.enum(MODULE_DEPLOYMENT_STATUSES),
    targetDeploymentDate: optionalDate,
    actualDeploymentDate: optionalDate,
    remarks: z.string().trim(),
  })
  .superRefine((value, ctx) => {
    if (
      value.testingStartDate &&
      value.testingCompletedDate &&
      value.testingCompletedDate < value.testingStartDate
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["testingCompletedDate"],
        message: "Testing cannot finish before it starts.",
      });
    }
    if (value.qaStatus === "QA Passed" && !value.testingCompletedDate) {
      ctx.addIssue({
        code: "custom",
        path: ["testingCompletedDate"],
        message: "Enter the date testing finished before marking the module QA Passed.",
      });
    }
    if (value.deploymentStatus === "Ready for Deployment" && !value.targetDeploymentDate) {
      ctx.addIssue({
        code: "custom",
        path: ["targetDeploymentDate"],
        message: "Enter the target deployment date before marking it ready to deploy.",
      });
    }
    if (value.deploymentStatus === "Deployed" && !value.actualDeploymentDate) {
      ctx.addIssue({
        code: "custom",
        path: ["actualDeploymentDate"],
        message: "Enter the date it was deployed.",
      });
    }
  });

export type ModuleFormValues = z.infer<typeof moduleInputSchema>;

/** A stored module, as `isWorkspace` checks it when a saved workspace is read back. */
export const moduleSchema = z.object({
  id: z.string().min(1),
  projectId: z.string(),
  projectName: z.string(),
  name: z.string(),
  description: z.string(),
  tester: z.string(),
  testingStartDate: z.string().nullable(),
  testingCompletedDate: z.string().nullable(),
  qaStatus: z.enum(MODULE_QA_STATUSES),
  deploymentStatus: z.enum(MODULE_DEPLOYMENT_STATUSES),
  targetDeploymentDate: z.string().nullable(),
  actualDeploymentDate: z.string().nullable(),
  remarks: z.string(),
  signedOffBy: z.string().optional(),
  signedOffAt: z.string().optional(),
  history: z.array(moduleEventSchema).optional(),
});
