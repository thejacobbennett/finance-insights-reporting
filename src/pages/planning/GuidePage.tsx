import { PLANNING_HELP } from '@/components/help/planningDefinitions';
import { ReportLayout } from '@/components/ReportLayout';
import { WorkflowNav } from '@/components/planning/WorkflowNav';

/** The Planning Guide (Budget Builder and Submitted Budgets & Plans), shipped with the app as a static page. */
const GUIDE_URL = `${import.meta.env.BASE_URL}planning-guide.html`;

export function GuidePage() {
  return (
    <ReportLayout title="Planning Guide" help={PLANNING_HELP} requireSelection={false} exportable={false}>
      <WorkflowNav />
      <main className="flex-1 min-w-0 flex flex-col gap-2">
        <p className="text-[11.5px] text-gray-600">
          How to build, save and submit a budget or plan in the Budget Builder, and find it on Submitted Budgets &amp; Plans.{' '}
          <a href={GUIDE_URL} target="_blank" rel="noreferrer" className="underline">
            Open in a new tab
          </a>
        </p>
        <iframe title="Planning Guide" src={GUIDE_URL} className="flex-1 min-h-0 w-full rounded-lg border border-line bg-white" />
      </main>
    </ReportLayout>
  );
}
