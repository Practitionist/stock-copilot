'use client';
import { useState } from 'react';
import { ThemeToggle } from '@/components/shell/theme-toggle';
import type { PlanMessage } from '@/contracts';
import { PlanCard } from '@/features/boards/plan/plan-card';
import { useAsk } from '@/features/copilot/use-ask';

const PLAN: PlanMessage = {
  type: 'plan', planId: 'demo-plan', status: 'WAITING', expiresAt: '2099-01-01T00:00:00.000Z',
  plan: {
    companies: [{ id: 'NSE:INFY', name: 'Infosys Limited' }, { id: 'NSE:WIPRO', name: 'Wipro Limited' }], sections: ['tiles', 'chart', 'compare', 'quotes'],
    steps: ['Look up how revenue, margins and cash moved over the last eight years', 'Read what the latest annual reports say about large clients', 'Compare how much each company depends on its biggest clients', 'Check the accounts of both for warning signs'],
  },
};
const QUESTION = 'Which of the two depends more on a few large clients?';

/** The plan of a full report, the way the workspace shows it. Making a real one needs an AI key. */
export function BoardParts() {
  const [plan, setPlan] = useState(PLAN);
  const { state, ask } = useAsk({ items: [], conversationId: 'demo-conversation' }, () => undefined);
  return (
    <>
      <div className="flex items-center justify-between"><h1 className="text-3xl">The plan of a report</h1><ThemeToggle /></div>
      <PlanCard message={plan} headingLevel={2} busy={state.running !== null}
        onApprove={(steps) => { setPlan({ ...plan, status: 'APPROVED', plan: { ...plan.plan, steps } }); void ask({ question: QUESTION, depth: 'deep', instrumentIds: [], includePortfolio: false, plan: { id: plan.planId, steps } }); }}
        onDismiss={() => setPlan({ ...plan, status: 'DISMISSED' })} />
      {state.running ? <p>{state.running.steps.at(-1) ?? 'Starting'}</p> : null}
    </>
  );
}
