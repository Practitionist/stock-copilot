import 'server-only';
import { z } from 'zod';
import type { InstrumentRef, MetricPoint } from '@/contracts';
import { METRIC_BY_KEY } from '@/contracts/metrics';
import { displayValue, periodLabel } from '@/server/ai/evidence/format';
import { db } from '@/server/db';
import { createLens, type LensSummary } from '@/server/lenses';
import { AppError } from '@/server/lib/errors';
import { toRef } from '@/server/market/instruments';
import { getHistory, pointsOf } from '@/server/market/metrics';
import type { TestQuestionView } from '@/server/test-questions';
import { SAMPLE_GUIDE_KEYS, SAMPLE_GUIDES, sampleSlug } from './guides';
import { SAMPLE_QUESTIONS, type SampleQuestion } from './questions';

export const startGuideSchema = z.object({ sample: z.enum(SAMPLE_GUIDE_KEYS) });

const madeFrom = (lenses: readonly LensSummary[], key: string) => lenses.find((l) => l.slug === sampleSlug(key))?.id ?? null;
/** `lensId` is the guide already made from it, which is then opened instead of copied. */
export interface SampleGuideView { key: string; title: string; description: string; body: string; lensId: string | null }
export const sampleGuides = (lenses: readonly LensSummary[]): SampleGuideView[] =>
  SAMPLE_GUIDES.map(({ key, title, description, body }) => ({ key, title, description, body, lensId: madeFrom(lenses, key) }));

/** Makes a draft the same way as a guide written by hand. Chosen twice, or by two people at once, it opens the one that is there. */
export async function startFromSample(actorId: string, key: string): Promise<{ id: string; made: boolean }> {
  const sample = SAMPLE_GUIDES.find((g) => g.key === key);
  if (!sample) throw new AppError('NOT_FOUND', 'We could not find that sample.');
  const there = () => db.lens.findUnique({ where: { slug: sampleSlug(key) }, select: { id: true } });
  const found = await there();
  if (found) return { id: found.id, made: false };
  try {
    const { id } = await createLens(actorId, { slug: sampleSlug(key), title: sample.title, description: sample.description, body: sample.body, note: 'The sample as it came' });
    return { id, made: true };
  } catch (e) {
    const other = e instanceof AppError && e.code === 'CONFLICT' ? await there() : null;
    if (!other) throw e;
    return { id: other.id, made: false };
  }
}

/** Read again each time a page shows them, never saved with a question: they carry a licence and a source, and they change. */
export interface OwnFigures { company: { id: string; name: string }; lines: { label: string; /** What it means, in a few words. */ plain: string; values: { value: string; period: string; source: string | null; sourceUrl: string | null }[] }[] }
export interface SampleQuestionView extends Pick<SampleQuestion, 'key' | 'question' | 'level' | 'tests' | 'good' | 'bad'> {
  company: InstrumentRef;
  /** What the form starts with: the good and the bad answer. */
  mustCover: string;
  figures: OwnFigures;
  /** A test question with these very words about this company, if there is one. */
  usedId: string | null;
}
export interface SampleQuestionGroup { guide: string; lensId: string | null; questions: SampleQuestionView[] }

const YEARS = 3;
const measuresOf = (q: SampleQuestion) => [...q.about, ...q.also];
const yearOf = (p: MetricPoint) => Number(p.periodEnd.slice(0, 4));
type Asked = { sample: SampleQuestion; companyId: string };
/** The points each sample is about, newest first. Both readings leave out what we may not show. */
async function pointsFor(asked: readonly Asked[]) {
  const named = asked.flatMap(({ sample, companyId }) => (sample.year ? [{ instrumentId: companyId, key: { in: measuresOf(sample) }, periodEnd: { gte: new Date(Date.UTC(sample.year - YEARS + 1, 0, 1)), lte: new Date(Date.UTC(sample.year, 11, 31)) } }] : []));
  const [held, rows] = await Promise.all([
    getHistory([...new Set(asked.map((a) => a.companyId))], [...new Set(asked.flatMap((a) => measuresOf(a.sample)))], ['ANNUAL'], YEARS),
    named.length ? db.metricValue.findMany({ where: { periodType: 'ANNUAL', OR: named }, orderBy: { periodEnd: 'desc' } }) : [],
  ]);
  return ({ sample, companyId }: Asked) => {
    const company = held.find((h) => h.instrument.id === companyId);
    if (!company) return null;
    const { year } = sample;
    // The newest years are shown beside a named one, so that nobody takes it for the latest.
    const points = year ? [...company.points.filter((p) => yearOf(p) > year).filter((p, _, all) => all.filter((o) => o.key === p.key && o.periodEnd > p.periodEnd).length < 2), ...pointsOf(company.instrument, rows.filter((r) => r.instrumentId === companyId)).filter((p) => yearOf(p) <= year && yearOf(p) > year - YEARS)] : company.points;
    return { instrument: company.instrument, points: points.filter((p) => p.value !== null && measuresOf(sample).includes(p.key)) };
  };
}

function ownFigures({ instrument, points }: { instrument: { id: string; name: string }; points: readonly MetricPoint[] }, sample: SampleQuestion): OwnFigures {
  const lines = measuresOf(sample).map((key) => {
    const { label, plain, unit } = METRIC_BY_KEY.get(key)!;
    const show = (p: MetricPoint) => (unit === 'days' ? `${displayValue(p.value, 'count')} days` : displayValue(p.value, unit, p.currency === 'INR' || p.currency === 'USD' ? p.currency : undefined));
    return { label, plain, values: points.filter((p) => p.key === key).map((p) => ({ value: show(p), period: periodLabel('ANNUAL', p.periodEnd), source: p.provenance?.source ?? null, sourceUrl: p.provenance?.sourceUrl ?? null })) };
  });
  return { company: { id: instrument.id, name: instrument.name }, lines };
}

/** A question about a figure needs that figure. One that names a year needs that year and the one before, to compare. */
function answerable({ tests, about, year }: SampleQuestion, points: readonly MetricPoint[]): boolean {
  if (tests === 'missing' || tests === 'tip') return true;
  return about.every((key) => (year ? [year, year - 1].every((y) => points.some((p) => p.key === key && yearOf(p) === y)) : points.some((p) => p.key === key)));
}

/** The samples for the companies we hold, without those we lack the figures for. */
export async function sampleQuestions(lenses: readonly LensSummary[], existing: readonly TestQuestionView[]): Promise<SampleQuestionGroup[]> {
  const find = await pointsFor(SAMPLE_QUESTIONS.map((sample) => ({ sample, companyId: sample.company })));
  const views = SAMPLE_QUESTIONS.flatMap((q): (SampleQuestionView & { guide: string })[] => {
    const found = find({ sample: q, companyId: q.company });
    if (!found || !answerable(q, found.points)) return [];
    const { key, guide, question, level, tests, good, bad } = q;
    return [{ key, guide, question, level, tests, good, bad, company: toRef(found.instrument), mustCover: `A good answer: ${good}\n\nNeeds work if: ${bad}`, figures: ownFigures(found, q), usedId: existing.find((e) => e.question === question && e.company === found.instrument.name)?.id ?? null }];
  });
  return SAMPLE_GUIDES.flatMap((g) => {
    const questions = views.filter((v) => v.guide === g.key);
    return questions.length ? [{ guide: g.title, lensId: madeFrom(lenses, g.key), questions }] : [];
  });
}

/** Our own figures for a saved question that started from a sample, about the company it was saved with. Null for any other question. */
export async function figuresForQuestion(id: string): Promise<OwnFigures | null> {
  const [q, made] = await Promise.all([
    db.testQuestion.findUnique({ where: { id }, select: { question: true, instrumentId: true } }),
    db.auditLog.findFirst({ where: { target: `test_question:${id}`, action: 'test_question.created' }, select: { meta: true } }),
  ]);
  if (!q) return null;
  const key = (made?.meta as { sample?: unknown } | undefined)?.sample;
  // The change log is not kept for ever. Without it, an unchanged question is still known by its words.
  const sample = SAMPLE_QUESTIONS.find((s) => s.key === key) ?? SAMPLE_QUESTIONS.find((s) => s.question === q.question && s.company === q.instrumentId);
  if (!sample) return null;
  const asked = { sample, companyId: q.instrumentId }, found = (await pointsFor([asked]))(asked);
  return found && ownFigures(found, sample);
}
