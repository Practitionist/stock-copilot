'use client';
import { buildFlow, flowInput, MoneyFlow } from '@/components/charts/money-flow';
import type { flowTable } from '@/components/charts/tables';
import { AsOf } from '@/components/data/as-of';
import type { ResolvedBlock } from '@/contracts';
import { Switchable } from './block-body';

/** Sales, step by step, down to profit. */
export function FlowBody({ block, table }: { block: Extract<ResolvedBlock, { type: 'moneyFlow' }>; table: typeof flowTable }) {
  const { line } = block.data!;
  const built = buildFlow(flowInput(line.values));
  if ('reason' in built) return <p className="text-ink-soft">{built.reason}</p>;
  const currency = line.currency === 'USD' ? 'USD' : 'INR';
  return (
    <Switchable name={block.heading} table={table(block.heading, built.flow, currency)} source={<AsOf date={line.periodEnd} label={line.periodType === 'ANNUAL' ? 'Year to' : 'Quarter to'} source={line.provenance.source} sourceUrl={line.provenance.sourceUrl} />}>
      <MoneyFlow label={block.heading} flow={built.flow} currency={currency} height={320} />
    </Switchable>
  );
}
