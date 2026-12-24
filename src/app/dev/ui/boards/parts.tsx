'use client';
import { useState } from 'react';
import { LinkButton } from '@/components/ui/button';
import { ThemeToggle } from '@/components/shell/theme-toggle';
import type { BoardOperationInput, PlanMessage, ResolvedBoard } from '@/contracts';
import { PlanCard } from '@/features/boards/plan/plan-card';
import { ScenarioBlock } from '@/features/boards/scenario/scenario-block';
import { ShareDialog } from '@/features/boards/share/share-dialog';
import { useAsk } from '@/features/copilot/use-ask';
import { request } from '@/features/copilot/http';

const PLAN: PlanMessage = {
  type: 'plan', planId: 'demo-plan', status: 'WAITING', expiresAt: '2099-01-01T00:00:00.000Z',
  plan: {
    companies: [{ id: 'NSE:INFY', name: 'Infosys Limited' }, { id: 'NSE:WIPRO', name: 'Wipro Limited' }], sections: ['tiles', 'chart', 'compare', 'quotes'],
    steps: ['Look up how revenue, margins and cash moved over the last eight years', 'Read what the latest annual reports say about large clients', 'Compare how much each company depends on its biggest clients', 'Check the accounts of both for warning signs'],
  },
};
const QUESTION = 'Which of the two depends more on a few large clients?';

/** Mounts the parts the way the workspace does. */
export function BoardParts({ initial }: { initial: ResolvedBoard | null }) {
  const [board, setBoard] = useState(initial);
  const [plan, setPlan] = useState(PLAN);
  const { state, ask } = useAsk({ items: [], conversationId: 'demo-conversation' }, () => undefined);
  const change = async (...operations: BoardOperationInput[]) => { if (board) setBoard(await request<ResolvedBoard>(`/api/boards/${board.id}/operations`, { body: { expectedVersion: board.version, idempotencyKey: crypto.randomUUID(), operations } })); };
  return (
    <>
      <div className="flex items-center justify-between"><h1 className="text-3xl">Board parts</h1><ThemeToggle /></div>
      <PlanCard message={plan} headingLevel={2} busy={state.running !== null}
        onApprove={(steps) => { setPlan({ ...plan, status: 'APPROVED', plan: { ...plan.plan, steps } }); void ask({ question: QUESTION, depth: 'deep', instrumentIds: [], includePortfolio: false, plan: { id: plan.planId, steps } }); }}
        onDismiss={() => setPlan({ ...plan, status: 'DISMISSED' })} />
      {state.running ? <p>{state.running.steps.at(-1) ?? 'Starting'}</p> : null}
      {board ? (
        <>
          <div className="flex flex-wrap items-center gap-2 border-t border-rule pt-4"><p className="mr-auto font-semibold">{board.title}</p><ShareDialog boardId={board.id} version={board.version} /><LinkButton href={`/boards/${board.id}/print`} variant="secondary" size="sm">PDF</LinkButton></div>
          {board.blocks.map((b) => (b.type === 'scenario' ? <ScenarioBlock key={b.id} block={b} onChange={(next) => change({ op: 'updateBlock', blockId: b.id, block: next })} /> : null))}
        </>
      ) : <p className="text-ink-soft">Sign in and add ?board=&lt;id&gt; to see a scenario and sharing.</p>}
    </>
  );
}
