import 'server-only';
import { METRIC_BY_KEY } from '@/contracts';
import { list } from '@/lib/board/rules';
import { currencyName } from '@/lib/format';
import { boardCompanies } from '@/server/boards/companies';
import { newerFiled, newerNotes } from '@/server/market/filed';
import type { CopilotOutcome } from './agents/copilot';
import { yearsIn } from './validation/comparison';

const GROWTH = /growth|cagr/;
/** What the board says beside such figures, said in the chat as well: that a newer year has been filed, and in which currency the accounts are. */
export async function besideAnswer({ answer, evidence }: Pick<CopilotOutcome, 'answer' | 'evidence'>, question: string, userId: string): Promise<string[]> {
  const cited = new Set([...answer.headlineCitationIds, ...answer.sections.flatMap((s) => s.blocks.flatMap((b) => b.citationIds))]);
  const facts = evidence.facts.filter((f) => cited.has(f.id) && f.value !== null && f.company && f.metricKeys?.length === 1 && f.periodEnd), ids = [...new Set(facts.map((f) => f.company!.id))];
  if (!ids.length) return [];
  const [unread, companies] = await Promise.all([newerFiled(ids), boardCompanies(ids, userId)]);
  const short = (id: string) => companies.get(id)?.short ?? facts.find((f) => f.company!.id === id)!.company!.name;
  // Of a year that was asked for by name it does not matter that a newer one is out.
  const older = yearsIn(question).length ? [] : newerNotes(ids.filter((id) => { const u = unread.get(id); return u && [...Map.groupBy(facts.filter((f) => f.company!.id === id && f.periodType === 'ANNUAL'), (f) => f.metricKeys![0]).values()].some((own) => own.map((f) => f.periodEnd!).sort().at(-1)!.slice(0, 7) === u.held.slice(0, 7)); }), unread, short);
  const money = facts.filter((f) => METRIC_BY_KEY.get(f.metricKeys![0]!)?.unit === 'currency' || GROWTH.test(f.metricKeys![0]!)), byCurrency = Map.groupBy([...new Set(money.map((f) => f.company!.id))].filter((id) => companies.get(id)?.accountsCurrency), (id) => companies.get(id)!.accountsCurrency!);
  const dollars = (byCurrency.get('USD') ?? []).filter((id) => companies.get(id)!.country === 'IN' && money.some((f) => f.company!.id === id && f.unit !== 'percent'));
  const currency = byCurrency.size > 1 ? [`Accounts are kept in different currencies: ${[...byCurrency].map(([c, own]) => `${list(own.map(short))} in ${currencyName(c)}`).join(', ')}. Amounts are not converted, and growth is counted in each one’s own currency.`]
    : dollars.length ? [`${list(dollars.map(short))} ${dollars.length === 1 ? 'keeps its' : 'keep their'} accounts in US dollars, so amounts are in dollars.`] : [];
  return [...currency, ...older];
}
