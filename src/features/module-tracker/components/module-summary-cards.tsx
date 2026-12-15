import { Boxes, CircleAlert, FlaskConical, RotateCw, ShieldCheck } from "lucide-react";

import { StatCard } from "@/components/app-shell/panel";
import { Progress, ProgressLabel, ProgressValue } from "@/components/ui/progress";
import { statusToneText } from "@/components/ui/status-badge";
import { moduleDeploymentStatusTone } from "@/lib/status-tones";
import { cn } from "@/lib/utils";

import type { ModuleSummary } from "../lib/module-summary";
import { MODULE_DEPLOYMENT_STATUSES } from "../types/module";

/**
 * The dashboard. QA state is counted on the cards, because that is what a tester acts on; the
 * deployment stages are counted below them, every stage in workflow order so the row reads as
 * the pipeline it is. Then overall QA completion across every module.
 */
export function ModuleSummaryCards({ summary }: { summary: ModuleSummary }) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard
          label="TOTAL MODULES"
          iconClassName="animate-stat-float"
          value={summary.total}
          icon={Boxes}
          color="mint"
          detail="Across every project"
        />
        <StatCard
          label="QA PASSED"
          iconClassName="animate-stat-pulse"
          value={summary.qaPassed}
          icon={ShieldCheck}
          color="mint"
          detail={`${summary.percent}% of all modules`}
        />
        <StatCard
          label="ONGOING TESTING"
          iconClassName="animate-stat-rock"
          value={summary.ongoing}
          icon={FlaskConical}
          color="purple"
          detail="Being tested now"
        />
        <StatCard
          label="WITH ISSUES"
          iconClassName="animate-stat-pulse"
          value={summary.withIssues}
          icon={CircleAlert}
          color="orange"
          detail="Waiting on a fix"
        />
        <StatCard
          label="FOR RETESTING"
          iconClassName="animate-stat-spin"
          value={summary.forRetesting}
          icon={RotateCw}
          color="yellow"
          detail="Fixed, back with QA"
        />
      </div>
      <section
        aria-labelledby="module-deployment-stages"
        className="rounded-xl border border-border glass p-4 shadow-xs"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h3 className="text-xs font-medium text-muted-foreground" id="module-deployment-stages">
            DEPLOYMENT STAGES
          </h3>
          <p className="text-xs text-muted-foreground">
            {summary.deployment.Deployed} of {summary.total} deployed
          </p>
        </div>
        <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
          {MODULE_DEPLOYMENT_STATUSES.map((stage) => (
            <li
              className="flex min-w-0 flex-col gap-1.5 rounded-lg border border-border p-3"
              key={stage}
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className={cn(
                    "size-2 shrink-0 rounded-full bg-current",
                    statusToneText[moduleDeploymentStatusTone(stage)],
                  )}
                />
                <span className="truncate text-xs text-muted-foreground" title={stage}>
                  {stage}
                </span>
              </span>
              <strong className="font-heading text-2xl leading-none font-semibold tabular-nums">
                {summary.deployment[stage]}
              </strong>
            </li>
          ))}
        </ul>
      </section>
      <section className="rounded-xl border border-border glass p-4 shadow-xs">
        <Progress value={summary.percent}>
          <ProgressLabel>QA completion</ProgressLabel>
          <ProgressValue
            render={
              <span>
                {summary.qaPassed} of {summary.total} modules passed · {summary.percent}%
              </span>
            }
          />
        </Progress>
      </section>
    </div>
  );
}
