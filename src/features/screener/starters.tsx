import Link from 'next/link';
import { textLink } from '@/components/ui/styles';
import { METRIC_BY_KEY, screenQuerySchema, type ScreenQuery } from '@/contracts';
import { Section } from '@/features/settings/parts';
import { formatByUnit } from '@/lib/format';
import { OPERATOR_LABEL } from './units';
import { hrefForQuery } from './url';

/** One question per idea a beginner already has, each a condition that can be changed afterwards. */
const IDEAS: { question: string; filter: ScreenQuery['filters'][number] }[] = [
  { question: 'Does it earn well on its owners’ money?', filter: { metricKey: 'roe', operator: 'GTE', value: 15 } },
  { question: 'Does it get by with little borrowing?', filter: { metricKey: 'debt_to_equity', operator: 'LTE', value: 0.5 } },
  { question: 'Does its profit arrive as cash?', filter: { metricKey: 'ocf_to_net_income', operator: 'GTE', value: 1 } },
  { question: 'Have its sales kept growing?', filter: { metricKey: 'revenue_cagr_3y', operator: 'GTE', value: 10 } },
];
export function Starters({ country }: { country: ScreenQuery['country'] }) {
  return (
    <Section title="Or start from a question" description="Each one adds a condition you can change. The numbers are examples to start from, not advice." className="mt-8 border-t">
      <ul className="border-t border-rule">
        {IDEAS.map(({ question, filter }) => {
          const m = METRIC_BY_KEY.get(filter.metricKey)!;
          return (
            <li key={question} className="relative grid gap-x-6 border-b border-rule py-3 hover:bg-sunken sm:grid-cols-2">
              <Link href={hrefForQuery(screenQuerySchema.parse({ country, filters: [filter] }))} className={`after:absolute after:inset-0 ${textLink}`}>{question}</Link>
              <span className="text-sm text-ink-soft">{m.label} {OPERATOR_LABEL[filter.operator]} {formatByUnit(filter.value, m.unit)}</span>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
