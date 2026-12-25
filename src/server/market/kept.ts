import 'server-only';
import { unstable_cache } from 'next/cache';
import type { InstrumentRef, MarketService, MetricPoint } from '@/contracts';
import { mergerBreaks, withCautions } from '@/server/finance/comparable';
import { visibleLicences } from '@/server/policy';
import { loadFacts, pageOf, type CompanyFacts, type CompanyPage } from './company';
import { marketService } from './index';
import { toRef } from './instruments';
import { getHistory, newest } from './metrics';
import { mergersOf } from './providers/sec/india';

/** Public figures change a few times a year, and loading one company reads the better part of a megabyte. */
export const KEEP_SECONDS = 600;
/** Carries an answer out of a cached function without keeping it. */
class NotKept extends Error { constructor(readonly facts: CompanyFacts | null) { super('not kept'); } }
/**
 * Next adds the text of the function to the key, and the same function reads differently in the bundle of each page. With
 * one text a company read for its page serves a board too. The build is in the key, since the text no longer tells versions apart.
 */
const sameEverywhere = <F extends () => Promise<unknown>>(load: F): F => Object.assign(load, { toString: () => 'company-facts' });
/** Loads under way in this copy of the app, so a board that needs a company three times loads it once. */
const underway = new Map<string, Promise<CompanyFacts | null>>();

/**
 * A company's shared facts, kept for every reader for ten minutes. There is no viewer here on purpose: what belongs to
 * a person never passes through. The licences are part of the key, so switching one off shows at once. A failure is not
 * kept, and neither is a company without figures, so that they show as soon as they are loaded.
 */
export function companyFacts(id: string, near?: Parameters<typeof loadFacts>[1]): Promise<CompanyFacts | null> {
  const key = ['company-facts', process.env.BUILD_COMMIT ?? '', id, ...visibleLicences()], name = key.join('|');
  const load = async () => {
    try {
      return await unstable_cache(sameEverywhere(async () => {
        const facts = await loadFacts(id, near);
        if (!facts?.about.instrument.coverage) throw new NotKept(facts);
        return facts;
      }), key, { revalidate: KEEP_SECONDS })();
    } catch (e) {
      if (e instanceof NotKept) return e.facts;
      // Scripts and tests run without Next, where there is nowhere to keep anything.
      if (e instanceof Error && e.message.includes('incrementalCache missing')) return loadFacts(id, near);
      throw e;
    }
  };
  const job = underway.get(name) ?? load().finally(() => underway.delete(name));
  underway.set(name, job);
  return job;
}

export const companyPage = async (id: string, near?: Parameters<typeof loadFacts>[1]): Promise<CompanyPage | null> => pageOf(await companyFacts(id, near));

/** Says beside a figure when it cannot be compared with earlier years. Works best with all figures of the company at hand. */
const cautious = (id: string, points: readonly MetricPoint[]) => withCautions(points, mergerBreaks(mergersOf(id), points.find((p) => p.periodType === 'ANNUAL')?.periodEnd.slice(0, 10)));

/** Shared data for a board: the market service, and the periods of a few measures for several companies at once. */
export interface SharedMarket extends MarketService { getHistory(ids: readonly string[], keys: readonly string[], periodTypes?: readonly ('ANNUAL' | 'QUARTER')[]): Promise<{ instrument: InstrumentRef; points: MetricPoint[] }[]> }
const marketOver = (factsOf: (id: string) => Promise<CompanyFacts | null>): SharedMarket => ({
  ...marketService,
  getCompany: async (id) => pageOf(await factsOf(id))?.company ?? null,
  getMetrics: async (id, keys, opts = {}) => newest(cautious(id, (await factsOf(id))?.points ?? []).filter((p) => (!keys || keys.includes(p.key)) && (!opts.periodType || p.periodType === opts.periodType)), opts.limit),
  getRedFlags: async (id) => (await factsOf(id))?.about.redFlags ?? [],
  getStatementLines: async (id, opts = {}) => ((await factsOf(id))?.lines ?? []).filter((l) => l.periodType === (opts.periodType ?? 'ANNUAL')).slice(0, Math.min(Math.max(opts.limit ?? 10, 1), 40)),
  async getHistory(ids, keys, periodTypes) {
    const found = await Promise.all([...new Set(ids)].map(factsOf));
    return found.flatMap((f) => (f ? [{ instrument: f.about.instrument, points: cautious(f.about.instrument.id, f.points).filter((p) => keys.includes(p.key) && (!periodTypes || periodTypes.includes(p.periodType))) }] : []));
  },
});
/** For screens that show whole companies. Anything that must be fresh, such as a check after new accounts, uses the plain one. */
export const keptMarket = marketOver((id) => companyFacts(id));
/** For one answer: whatever it reads about a company, flags and the figures cited for them, comes from one load, even if what is kept changes meanwhile. */
export function oneReading(): SharedMarket {
  const read = new Map<string, Promise<CompanyFacts | null>>();
  return marketOver((id) => { const job = read.get(id) ?? companyFacts(id); read.set(id, job); job.catch(() => read.delete(id)); return job; });
}
/** Reads only the rows asked for, each time. For a page that is kept as a whole: Next does not look up one kept thing while it makes another. */
export const plainMarket: SharedMarket = { ...marketService, getHistory: async (...asked) => (await getHistory(...asked)).map(({ instrument, points }) => ({ instrument: toRef(instrument), points: cautious(instrument.id, points) })) };
