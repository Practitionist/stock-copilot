'use client';
import { useState } from 'react';
import type { ScenarioBlockProps } from '@/features/boards/scenario/scenario-block';
import { ScenarioBlock } from '@/features/boards/scenario/scenario-block';
import type { WhatIf as Given } from './data';

/** The what-if of the app. Here the sums are done in the visitor's browser, by the same code, so trying it costs nothing. */
export function WhatIf({ given: { board, years, mergers } }: { given: Given }) {
  const first = board.blocks.find((b) => b.type === 'scenario') as ScenarioBlockProps['block'] | undefined;
  const [block, setBlock] = useState(first);
  if (!block?.data) return null;
  const { source, currency } = block.data;
  const change: ScenarioBlockProps['onChange'] = async (request) => {
    const { projectScenario } = await import('@/server/finance/scenario');
    const result = projectScenario({ entityType: board.companies[0]!.entityType, years, assumptions: request.assumptions, ahead: request.years, mergers });
    if ('error' in result) return;
    setBlock({ ...block, request: { ...block.request, ...request }, data: { ...result, currency, source }, notes: [...result.notes] });
  };
  return <div className="panel p-4 sm:p-5 [&_figure.panel]:border-0 [&_figure.panel]:p-0"><ScenarioBlock block={block} onChange={change} headingLevel={3} /></div>;
}
