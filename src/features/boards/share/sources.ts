import type { ResolvedBlock } from '../../../contracts/board.ts';
import { formatPeriod } from '../../../lib/format.ts';
import { sourceLabel } from '../../../lib/source-label.ts';

export interface SheetSource { n: number; title: string; detail: string | null; url: string | null }
interface Found { key: string; title: string; url: string | null; asOf: string; detail: string | null }

const isDay = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}/.test(s);

/** Every figure and quote carries where it came from. This walks a block and collects those, so a new kind of block needs nothing here. */
function find(value: unknown, company: string | null, names: ReadonlyMap<string, string>, out: Found[]): void {
  if (Array.isArray(value)) { for (const v of value) find(v, company, names, out); return; }
  if (!value || typeof value !== 'object') return;
  const o = value as Record<string, unknown>;
  const mine = typeof o.companyId === 'string' ? names.get(o.companyId) ?? company : company;
  if (o.type === 'passage' && typeof o.filingTitle === 'string') {
    const p = o.provenance as { sourceUrl?: string | null; asOf?: string } | undefined;
    out.push({ key: `${String(o.filingId)}|${String(o.page)}`, title: o.filingTitle, url: p?.sourceUrl ?? null, asOf: p?.asOf ?? '', detail: typeof o.page === 'number' ? `page ${o.page}` : null });
    return;
  }
  if (typeof o.source === 'string' && 'licence' in o && 'asOf' in o) {
    const label = sourceLabel(o.source);
    // A note names its company in the label of each fact, not here.
    out.push({ key: `${mine ?? ''}|${label}`, title: mine ? `${mine}: ${label}` : label, url: (o.sourceUrl as string | null) ?? null, asOf: String(o.asOf), detail: null });
    return;
  }
  for (const v of Object.values(o)) find(v, mine, names, out);
}

/** One numbered list for the whole board. Many yearly reports of one company become one line that links to the newest. */
export function collectSources(blocks: readonly ResolvedBlock[], names: ReadonlyMap<string, string>): { list: SheetSource[]; of: ReadonlyMap<string, number[]> } {
  const all = new Map<string, Found & { n: number; from: string; to: string }>();
  const of = new Map<string, number[]>();
  for (const b of blocks) {
    const found: Found[] = [];
    find(b.data, b.companyIds.length === 1 ? names.get(b.companyIds[0]) ?? null : null, names, found);
    const numbers = new Set<number>();
    for (const f of found) {
      const old = all.get(f.key);
      if (!old) all.set(f.key, { ...f, n: all.size + 1, from: f.asOf, to: f.asOf });
      else { if (f.asOf > old.to) Object.assign(old, { to: f.asOf, url: f.url ?? old.url }); if (f.asOf < old.from) old.from = f.asOf; }
      numbers.add(all.get(f.key)!.n);
    }
    of.set(b.id, [...numbers].sort((x, y) => x - y));
  }
  const list = [...all.values()].map(({ n, title, detail, url, from, to }) => {
    const [a, z] = [isDay(from) ? formatPeriod(from) : null, isDay(to) ? formatPeriod(to) : null];
    return { n, title, url, detail: [detail, !z ? null : a === z || !a ? z : `${a} to ${z}`].filter(Boolean).join(', ') || null };
  });
  return { list, of };
}
