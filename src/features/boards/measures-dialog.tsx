'use client';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogClose } from '@/components/ui/dialog';
import { BOARD_LIMITS, METRICS, type BlockContent, type BoardOperationInput, type MetricDefinition, type ResolvedBlock, type ResolvedBoard } from '@/contracts';
import { applyOperations, contentOf } from '@/lib/board/reduce';
import { applies, companiesOf } from '@/lib/board/rules';

type Measured = Extract<BlockContent, { metricKeys: string[] }>;
const GROUPS: Record<MetricDefinition['group'], string> = { growth: 'Sales and profit', profitability: 'Margins and returns', cash: 'Cash', balance: 'Debt and safety', lender: 'Banks and lenders', valuation: 'Price against the business', forensic: 'Accounting checks', ownership: 'Owners' };
const MOST = { tiles: BOARD_LIMITS.tiles, chart: BOARD_LIMITS.chartMetrics, compare: BOARD_LIMITS.compareMetrics } as const;

/** Chooses what a block measures. The board's own rules say why a choice does not work, before anything is sent. */
export function MeasuresDialog({ block, board, onClose, onSave }: { block: ResolvedBlock; board: ResolvedBoard; onClose: () => void; onSave: (operation: BoardOperationInput) => void }) {
  const content = contentOf(block.request) as Measured;
  const [keys, setKeys] = useState<string[]>(content.metricKeys);
  const known = new Map(board.companies.map((c) => [c.id, c]));
  const mine = companiesOf(content, board.board).flatMap((id) => known.get(id) ?? []);
  const groups = [...Map.groupBy(METRICS.filter((d) => mine.some((c) => applies(d, c))), (d) => d.group)];
  const combo = content.type === 'chart' && content.kind === 'combo';
  // Bars with a line need exactly two measures. Any other number is drawn as lines.
  const next: Measured = combo && keys.length !== 2 ? { ...content, kind: 'line', metricKeys: keys } : { ...content, metricKeys: keys };
  // A heading someone wrote for the old measures would no longer be true.
  delete next.title;
  const operation = { op: 'updateBlock' as const, blockId: block.id, block: next };
  const checked = keys.length ? applyOperations(board.board, [operation], known) : null;
  const most = MOST[content.type];
  const problem = !keys.length ? 'Choose at least one measure.' : keys.length > most ? `Choose up to ${most} measures.` : checked && !checked.ok ? checked.problems[0].message : null;
  const same = keys.join() === content.metricKeys.join();
  return (
    <Dialog
      open onOpenChange={(open) => { if (!open) onClose(); }} title="Change measures" description={block.heading} className="w-[min(40rem,calc(100vw-2rem))]"
      footer={<>
        <p role="status" className="mr-auto min-w-0 basis-60 self-center text-sm text-ink-soft max-sm:w-full">{problem ?? `${keys.length} chosen`}</p>
        <DialogClose render={<Button variant="secondary" />}>Cancel</DialogClose>
        <Button disabled={problem !== null || same} onClick={() => { onSave(operation); onClose(); }}>Show these</Button>
      </>}
    >
      <div className="gap-x-8 sm:columns-2">
        {groups.map(([group, list]) => (
          <fieldset key={group} className="mb-5 break-inside-avoid">
            <legend className="mb-1 font-semibold">{GROUPS[group]}</legend>
            {list.map((d) => <Checkbox key={d.key} label={d.label} checked={keys.includes(d.key)} onChange={(e) => setKeys(e.target.checked ? [...keys, d.key] : keys.filter((k) => k !== d.key))} />)}
          </fieldset>
        ))}
      </div>
    </Dialog>
  );
}
