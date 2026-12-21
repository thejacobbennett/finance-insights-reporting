import type { PlanRecord } from '@/services/planning/model';

/** What a plan starts from (its basis, chosen by the lead when building it), in words. */
export function basisText(plan: Pick<PlanRecord, 'baselineMethod' | 'baselineParams' | 'fiscalYear'>): string {
  const p = plan.baselineParams ?? {};
  const y = p.sourceYear ?? plan.fiscalYear - 1;
  const model = p.model === 'bgt' ? 'Budget' : 'Plan';
  switch (plan.baselineMethod) {
    case 'prior-year':
      return `FY${y} actuals`;
    case 'multi-year':
      return `${p.years ?? 3}-year average of actuals`;
    case 'trailing':
      return `trailing ${p.months ?? 12} months of actuals`;
    case 'existing-plan':
      return p.model ? `the model's FY${y} ${model}` : 'an existing plan';
    case 'actual-plan':
      return `FY${y} actuals${p.cutoff ? ` through P${String(p.cutoff).padStart(2, '0')}` : ''} + ${p.model ? model : 'plan'}`;
    case 'blank':
      return 'blank (entered from scratch)';
    default:
      return String(plan.baselineMethod).replace(/-/g, ' ');
  }
}
