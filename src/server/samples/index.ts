import 'server-only';
import { z } from 'zod';
import type { InstrumentRef, MetricPoint } from '@/contracts';
import { METRIC_BY_KEY } from '@/contracts/metrics';
import { displayValue, longDate, periodLabel } from '@/server/ai/evidence/format';
import { db } from '@/server/db';
import { createLens, type LensSummary } from '@/server/lenses';
import { AppError } from '@/server/lib/errors';
import { toRef } from '@/server/market/instruments';
import { getHistory } from '@/server/market/metrics';
import type { TestQuestionView } from '@/server/test-questions';
import { SAMPLE_GUIDE_KEYS, SAMPLE_GUIDES } from './guides';
import { SAMPLE_QUESTIONS, type SampleQuestion } from './questions';

export const startGuideSchema = z.object({ sample: z.enum(SAMPLE_GUIDE_KEYS) });

/** `lensId` is the guide already made from it, which is then opened instead of copied. */
export interface SampleGuideView { key: string; title: string; description: string; body: string; lensId: string | null }
export const sampleGuides = (lenses: readonly LensSummary[]): SampleGuideView[] =>
  SAMPLE_GUIDES.map(({ key, title, description, body }) => ({ key, title, description, body, lensId: lenses.find((l) => l.slug === key)?.id ?? null }));

/** Makes a draft the same way as a guide written by hand. Chosen twice, or by two people at once, it opens the one that is there. */
export async function startFromSample(actorId: string, key: string): Promise<{ id: string; made: boolean }> {
  const sample = SAMPLE_GUIDES.find((g) => g.key === key);
  if (!sample) throw new AppError('NOT_FOUND', 'We could not find that sample.');
  const there = () => db.lens.findUnique({ where: { slug: key }, select: { id: true } });
  const found = await there();
  if (found) return { id: found.id, made: false };
  try {
    const { id } = await createLens(actorId, { slug: key, title: sample.title, description: sample.description, body: sample.body, note: 'The sample as it came' });
    return { id, made: true };
  } catch (e) {
    const other = e instanceof AppError && e.code === 'CONFLICT' ? await there() : null;
    if (!other) throw e;
    return { id: other.id, made: false };
  }
}

export interface SampleQuestionView extends Pick<SampleQuestion, 'key' | 'question' | 'level' | 'tests' | 'good' | 'bad'> {
  company: InstrumentRef;
  /** What the form starts with: the good and the bad answer, and our own figures to compare with. */
  mustCover: string;
  /** A test question with these very words about this company, if there is one. */
  usedId: string | null;
}
export interface SampleQuestionGroup { guide: string; lensId: string | null; questions: SampleQuestionView[] }

const YEARS = 3;
function figureLine(key: string, points: readonly MetricPoint[]): string {
  const { label, unit } = METRIC_BY_KEY.get(key)!;
  const known = points.filter((p) => p.key === key && p.value !== null);
  const value = (p: MetricPoint) => (unit === 'days' ? `${displayValue(p.value, 'count')} days` : displayValue(p.value, unit, p.currency === 'INR' || p.currency === 'USD' ? p.currency : undefined));
  return `${label}: ${known.length ? known.map((p) => `${value(p)} (${periodLabel('ANNUAL', p.periodEnd)})`).join(', ') : 'not in our records'}`;
}

/** The samples for the companies we hold. One about a figure is left out while we do not have that figure. */
export async function sampleQuestions(lenses: readonly LensSummary[], existing: readonly TestQuestionView[]): Promise<SampleQuestionGroup[]> {
  const held = await getHistory([...new Set(SAMPLE_QUESTIONS.map((q) => q.company))], [...new Set(SAMPLE_QUESTIONS.flatMap((q) => q.measures))], ['ANNUAL'], YEARS);
  const views = SAMPLE_QUESTIONS.flatMap((q): (SampleQuestionView & { guide: string })[] => {
    const company = held.find((h) => h.instrument.id === q.company);
    if (!company) return [];
    const about = company.points.some((p) => p.key === q.measures[0] && p.value !== null);
    if (!about && (q.tests === 'figures' || q.tests === 'wrong assumption')) return [];
    const { key, guide, question, level, tests, good, bad } = q;
    const mustCover = [`A good answer: ${good}`, `Needs work if: ${bad}`, `Our own figures, read on ${longDate(new Date().toISOString())}:\n${q.measures.map((m) => figureLine(m, company.points)).join('\n')}`].join('\n\n');
    return [{ key, guide, question, level, tests, good, bad, company: toRef(company.instrument), mustCover, usedId: existing.find((e) => e.question === question && e.company === company.instrument.name)?.id ?? null }];
  });
  return SAMPLE_GUIDES.flatMap((g) => {
    const questions = views.filter((v) => v.guide === g.key);
    return questions.length ? [{ guide: g.title, lensId: lenses.find((l) => l.slug === g.key)?.id ?? null, questions }] : [];
  });
}
