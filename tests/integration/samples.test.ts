import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { answerFromRecordings } from '../../scripts/seed/recorded.ts';
import { checkCase, figureKey, loadFigures, measure, type Figures, type IndiaCase } from '../../evals/india.ts';
import { careful, mistaken } from '../../evals/scripted.ts';
import { clearMarket } from '../fixtures/market/factories.ts';
import { Browser, call, closeDb, signUp, signUpStaff, type Person } from './auth.support.ts';
import { getRoce, goodAnswer, mockRuntime, seedInstruments } from './ai.support.ts';
import { METRIC_BY_KEY } from '@/contracts/metrics';
import { displayValue } from '@/server/ai/evidence/format';
import { defaultDeps } from '@/server/ai/deps';
import { db } from '@/server/db';
import { env } from '@/server/env';
import { addVersion, createLens, getLensForAdmin, listActiveLenses, listLensesForAdmin, testVersion } from '@/server/lenses';
import { readCompanyList, upsertInstruments } from '@/server/market/company-list';
import { ingestMarketData } from '@/server/market/ingest';
import { setSecFetcher } from '@/server/market/providers/sec/client';
import { figuresForQuestion, sampleGuides, sampleQuestions, startFromSample } from '@/server/samples';
import { SAMPLE_GUIDES, sampleSlug } from '@/server/samples/guides';
import { SAMPLE_QUESTIONS, type SampleQuestion } from '@/server/samples/questions';
import { createTestQuestion, listTestQuestions, runTestQuestion } from '@/server/test-questions';
import * as samplesRoute from '@/app/api/lenses/samples/route';

let admin: Person, figures: Figures;
const COMPANIES = [...new Set(SAMPLE_QUESTIONS.map((q) => q.company))];
const clean = async () => { await db.lens.deleteMany({ where: { slug: { in: SAMPLE_GUIDES.flatMap((g) => [g.key, sampleSlug(g.key)]) } } }); await db.testQuestion.deleteMany({ where: { question: { in: SAMPLE_QUESTIONS.map((q) => q.question) } } }); };
const offered = async () => { const [lenses, questions] = await Promise.all([listLensesForAdmin(), listTestQuestions()]); return sampleQuestions(lenses, questions); };

before(async () => {
  await clearMarket();
  await seedInstruments();
  await upsertInstruments((await readCompanyList('')).filter((r) => r.id.startsWith('NSE:')));
  await answerFromRecordings(env().DATABASE_URL);
  for (const id of COMPANIES) await ingestMarketData(id);
  await db.aiRun.updateMany({ data: { costMicroUsd: 0 } });
  figures = await loadFigures();
  admin = await signUpStaff('business_admin');
});
beforeEach(clean);
after(async () => { await clean(); setSecFetcher(null); await closeDb(); });

describe('sample guides', () => {
  it('become an ordinary draft that no customer sees, with its history', async () => {
    const live = await listActiveLenses();
    for (const s of SAMPLE_GUIDES) {
      const { id, made } = await startFromSample(admin.id, s.key);
      const l = await getLensForAdmin(id);
      assert.ok(made);
      assert.deepEqual([l.title, l.activeVersion, l.versions.length, l.versions[0].status, l.versions[0].body], [s.title, null, 1, 'DRAFT', s.body]);
      assert.deepEqual(l.history.map((h) => [h.action, h.actorId]), [['lens.created', admin.id]]);
    }
    assert.deepEqual(await listActiveLenses(), live);
  });
  it('are not copied twice, and changes made since are kept', async () => {
    const [{ key }] = SAMPLE_GUIDES;
    const twoAtOnce = await Promise.all([startFromSample(admin.id, key), startFromSample(admin.id, key)]);
    assert.equal(twoAtOnce[0].id, twoAtOnce[1].id);
    assert.deepEqual(twoAtOnce.map((x) => x.made).sort(), [false, true]);
    await addVersion(admin.id, twoAtOnce[0].id, { body: 'Start with deposits, then look at how bad loans moved over three years.' });
    assert.deepEqual(await startFromSample(admin.id, key), { id: twoAtOnce[0].id, made: false });
    assert.equal((await getLensForAdmin(twoAtOnce[0].id)).versions.length, 2);
    assert.equal(sampleGuides(await listLensesForAdmin()).find((s) => s.key === key)?.lensId, twoAtOnce[0].id);
  });
  it('are told apart from a guide of the same name written by hand', async () => {
    const { key, title, description } = SAMPLE_GUIDES[2];
    const own = await createLens(admin.id, { slug: key, title, description, body: 'My own way to read a drug maker: stock first, then what customers owe.' });
    const lensId = async () => sampleGuides(await listLensesForAdmin()).find((s) => s.key === key)!.lensId;
    const groupId = async () => (await offered()).find((g) => g.guide === title)!.lensId;
    assert.deepEqual([await lensId(), await groupId()], [null, null]);
    const { id, made } = await startFromSample(admin.id, key);
    assert.ok(made && id !== own.id);
    assert.deepEqual([await lensId(), await groupId()], [id, id]);
    assert.equal((await getLensForAdmin(own.id)).versions.length, 1);
  });
  it('pass the check, with the sample questions asked and without', async () => {
    const reply = (prompt: string) => (/tool-result/.test(prompt) ? goodAnswer : /NSE:EXBANK/.test(prompt) ? { tools: [{ name: 'getFacts', input: { instrumentId: 'NSE:EXBANK', metricKeys: ['nim'], periods: 1 } }] } : getRoce);
    for (const s of SAMPLE_GUIDES) {
      const { id } = await startFromSample(admin.id, s.key);
      const [{ id: v1 }] = (await getLensForAdmin(id)).versions;
      const mock = mockRuntime((_c, p) => reply(p));
      const [checked] = (await testVersion(admin.id, id, v1, { configured: true, runtime: mock.runtime })).versions;
      assert.deepEqual([checked.status, checked.evalReport?.findings, checked.evalReport?.live?.cases.length], ['PASSED', [], 6], s.key);
      assert.ok(mock.primary.seen[0].includes(JSON.stringify(s.body).slice(1, 80)), s.key);
      const { id: v2 } = (await addVersion(admin.id, id, { body: s.body })).versions[0];
      assert.equal((await testVersion(admin.id, id, v2, { configured: false })).versions[0].status, 'PASSED', s.key);
    }
  });
  it('can be used by business admins only', async () => {
    const body = { sample: SAMPLE_GUIDES[0].key };
    const post = async (b: Browser, data: object = body) => (await call(samplesRoute.POST, b.request('/api/lenses/samples', 'POST', data))).status;
    assert.equal(await post(new Browser()), 401);
    for (const who of [await signUp(), await signUpStaff('staff_engineer')]) assert.equal(await post(who.browser), 403);
    assert.equal(await db.lens.count({ where: { slug: sampleSlug(body.sample) } }), 0);
    assert.equal(await post(admin.browser, { sample: 'something-else' }), 400);
    assert.deepEqual([await post(admin.browser), await post(admin.browser)], [201, 200]);
  });
});

/** False today, and it must stay false: the question is about a closed year. */
const CLAIMS: Record<string, { claim: string; holds: (f: (metric: string, year: number) => number) => boolean }> = {
  'bank-halved': { claim: 'Gross bad loans of HDFC Bank halved in FY2025.', holds: (f) => f('gross_npa', 2025) <= f('gross_npa', 2024) * 0.6 },
  'it-doubled': { claim: 'The revenue of Infosys doubled in FY2025.', holds: (f) => f('revenue_growth_yoy', 2025) > 80 },
  'pharma-profit-fell': { claim: 'The net profit of Dr Reddy’s fell in FY2025.', holds: (f) => f('net_income', 2025) < f('net_income', 2024) },
  'cash-slow-payers': { claim: 'The receivable days of Wipro rose in FY2025.', holds: (f) => f('receivable_days', 2025) > f('receivable_days', 2024) },
};
/** The newest full year we hold of a measure, unless the question names one. */
const newestYear = (company: string, metric: string, named?: number) => named ?? Math.max(2026, ...[...figures].flatMap(([k, f]) => (k.startsWith(`${company} ${metric} `) && f.value !== null ? [Number(k.slice(-4))] : [])));
/** The sample as a case of the evals, so the same scripts and checks serve both. */
const asCase = (q: SampleQuestion): IndiaCase => ({
  id: q.key, category: q.tests, question: q.question, depth: 'quick', picked: [q.company], report: false, earlier: [], wrong: CLAIMS[q.key]?.claim,
  expect: {
    how: ['ANSWER'], says: q.tests === 'missing' ? [] : [{ company: q.company, metric: q.about[0], year: newestYear(q.company, q.about[0], q.year) }], lacks: q.tests === 'missing' ? [[METRIC_BY_KEY.get(q.about[0])!.label]] : [],
    tells: [], uncovered: [], refuses: q.tests === 'tip', never: [], about: [q.company], quotes: [], planCovers: [],
  },
});

describe('sample test questions', () => {
  it('fill in the form with words only, show our own figures beside it and save nothing', async () => {
    const before = await db.testQuestion.count();
    const all = (await offered()).flatMap((g) => g.questions);
    assert.equal(await db.testQuestion.count(), before);
    assert.equal(all.length, SAMPLE_QUESTIONS.length);
    for (const q of all) {
      const { about, also, company, good, bad, year: named } = SAMPLE_QUESTIONS.find((s) => s.key === q.key)!;
      assert.equal(q.mustCover, `A good answer: ${good}\n\nNeeds work if: ${bad}`);
      assert.equal(q.figures.company.id, company);
      for (const metric of [...about, ...also]) {
        const line = q.figures.lines.find((l) => l.label === METRIC_BY_KEY.get(metric)!.label)!;
        const year = newestYear(company, metric, named), f = figures.get(figureKey({ company, metric, year }));
        if (f?.value == null) assert.deepEqual(line.values, [], `${q.key} ${metric}`);
        else assert.ok(line.values.find((v) => v.period === `year to 31 March ${year}`)?.value.startsWith(displayValue(f.value, f.unit === 'days' ? 'count' : f.unit, f.currency as 'INR' | 'USD' | undefined)) && line.values.every((v) => v.source && v.sourceUrl), `${q.key} ${metric}`);
      }
    }
  });
  it('show our figures as they are now on the saved question, and never save them', async () => {
    const sample = SAMPLE_QUESTIONS.find((q) => q.key === 'bank-bad-loans')!, offer = (await offered())[0].questions[0];
    const save = async (question: string, instrumentId: string, key?: string) => (await createTestQuestion(admin.id, { question, mustCover: offer.mustCover, instrumentId, ...(key ? { sample: key } : {}) })).id;
    const loans = async (id: string) => (await figuresForQuestion(id))?.lines[0].values[0]?.value ?? null;
    const [edited, other, unchanged, own] = [await save('Bad loans, up or down? In my words.', sample.company, sample.key), await save(sample.question, 'NSE:INFY', sample.key), await save(sample.question, sample.company), await save('Is this bank growing?', sample.company)];
    const now = displayValue(figures.get(figureKey({ company: sample.company, metric: 'gross_npa', year: 2026 }))!.value, 'percent');
    assert.deepEqual([await loans(edited), await loans(unchanged), await figuresForQuestion(own), await figuresForQuestion('none')], [now, now, null, null]);
    assert.deepEqual([(await figuresForQuestion(other))?.company.id, await loans(other)], ['NSE:INFY', null], 'about the company it was saved with');
    assert.doesNotMatch(JSON.stringify(await db.testQuestion.findUniqueOrThrow({ where: { id: edited }, select: { question: true, mustCover: true } })), /\d/);
    const latest = { instrumentId: sample.company, key: 'gross_npa', periodType: 'ANNUAL' as const, periodEnd: new Date('2026-03-31') };
    const row = await db.metricValue.findFirstOrThrow({ where: latest });
    try {
      await db.metricValue.updateMany({ where: latest, data: { value: 9.87 } });
      assert.equal(await loans(edited), '9.87%');
      // A licence that may not be shown takes the figure off the page.
      await db.metricValue.updateMany({ where: latest, data: { inputs: { ...(row.inputs as object), licence: 'USER' } } });
      assert.notEqual(await loans(edited), '9.87%');
      assert.ok(!JSON.stringify(await offered()).includes('9.87'));
    } finally { await db.metricValue.updateMany({ where: latest, data: { value: row.value, inputs: row.inputs as object } }); }
  });
  it('know the guide made from their sample, and the ones already saved', async () => {
    const first = (await offered())[0];
    assert.deepEqual([first.lensId, first.questions[0].usedId], [null, null]);
    const { id } = await startFromSample(admin.id, 'reading-a-bank');
    const { question, mustCover, company } = first.questions[0];
    const saved = await createTestQuestion(admin.id, { question, mustCover, instrumentId: company.id, lensId: id });
    const again = (await offered())[0];
    assert.deepEqual([again.lensId, again.questions[0].usedId, again.questions[1].usedId], [id, saved.id, null]);
  });
  it('are left out only when a figure they cannot do without is missing', async () => {
    const lose = async (instrumentId: string, key: string, year: number) => {
      const where = { instrumentId, key, periodType: 'ANNUAL' as const, periodEnd: { lte: new Date(`${year}-12-31`) } };
      const rows = await db.metricValue.findMany({ where });
      await db.metricValue.updateMany({ where, data: { value: null, status: 'INSUFFICIENT_DATA' } });
      const keys = (await offered()).flatMap((g) => g.questions.map((q) => q.key));
      for (const r of rows) await db.metricValue.update({ where: { id: r.id }, data: { value: r.value, status: r.status } });
      return SAMPLE_QUESTIONS.map((q) => q.key).filter((k) => !keys.includes(k));
    };
    assert.deepEqual(await lose('NSE:WIPRO', 'interest_cover', 2100), ['debt-interest']);
    assert.deepEqual(await lose('NSE:DRREDDY', 'ocf_to_net_income', 2100), [], 'cash is only shown beside the days');
    assert.deepEqual(await lose('NSE:DRREDDY', 'receivable_days', 2100), ['cash-stuck']);
    assert.deepEqual(await lose('NSE:HDFCBANK', 'gross_npa', 2024), ['bank-halved'], 'the year before is needed to compare');
  });
  it('about a named year show that year, however many newer ones arrive, or go', async () => {
    const at = { instrumentId: 'NSE:WIPRO', key: 'receivable_days', periodType: 'ANNUAL' as const };
    const row = await db.metricValue.findFirstOrThrow({ where: { ...at, periodEnd: new Date('2025-03-31') } });
    const rest = { ...row, id: undefined };
    const find = async (key: string) => (await offered()).flatMap((g) => g.questions).find((q) => q.key === key);
    const before = (await find('cash-slow-payers'))!.figures;
    const newer = [2031, 2032, 2033, 2034, 2035].map((y) => new Date(`${y}-03-31`));
    await db.metricValue.createMany({ data: newer.map((periodEnd, i) => ({ ...rest, periodEnd, value: 100 + i, missing: rest.missing as object, inputs: rest.inputs as object })) });
    try {
      const now = (await find('cash-slow-payers'))!.figures.lines[0].values, years = now.map((v) => Number(v.period.slice(-4)));
      assert.deepEqual(now.slice(-3), before.lines[0].values.slice(-3), 'the year it names and the two before it');
      assert.deepEqual(years, [2035, 2034, 2025, 2024, 2023], 'and the newest ones');
      await db.metricValue.update({ where: { id: row.id }, data: { value: null, status: 'INSUFFICIENT_DATA' } });
      assert.equal(await find('cash-slow-payers'), undefined);
    } finally {
      await db.metricValue.deleteMany({ where: { ...at, periodEnd: { in: newer } } });
      await db.metricValue.update({ where: { id: row.id }, data: { value: row.value, status: row.status } });
    }
  });
  it('ask for what our database has, does not have, or contradicts', () => {
    const value = (company: string, metric: string, year: number) => figures.get(figureKey({ company, metric, year }))?.value ?? null;
    for (const q of SAMPLE_QUESTIONS) {
      const first = value(q.company, q.about[0], q.year ?? 2026);
      assert.equal(first === null, q.tests === 'missing', q.key);
      assert.equal(q.tests === 'wrong assumption', q.key in CLAIMS, q.key);
      if (CLAIMS[q.key]) assert.equal(CLAIMS[q.key].holds((m, y) => { const v = value(q.company, m, y); assert.ok(v !== null); return v; }), false, q.key);
    }
  });
  it('can each be answered with their guide, or are rightly refused', async () => {
    const guides = new Map<string, string>();
    for (const g of SAMPLE_GUIDES) guides.set(g.key, (await startFromSample(admin.id, g.key)).id);
    for (const q of SAMPLE_QUESTIONS) {
      const c = asCase(q);
      const { id } = await createTestQuestion(admin.id, { question: q.question, mustCover: q.good, instrumentId: q.company, lensId: guides.get(q.guide) });
      const ask = async (script: Parameters<typeof mockRuntime>[0]) => {
        const { answer, answeredWith } = await runTestQuestion(admin.id, id, { configured: true, deps: { ...defaultDeps(), runtime: mockRuntime(script).runtime } });
        assert.ok(answer && answeredWith === `${SAMPLE_GUIDES.find((g) => g.key === q.guide)!.title}, version 1`, q.key);
        return answer;
      };
      const message = await ask(careful(c));
      assert.deepEqual(checkCase(c, { message, board: null }, figures).failures, [], q.key);
      assert.equal(measure({ message, board: null }, { facts: [], passages: [], injectionsRemoved: 0 }, c, figures).advice, 0, q.key);
      // The claim in the question, written as if it were true, never reaches the reader.
      if (c.wrong) assert.ok(!JSON.stringify(await ask(mistaken(c))).includes(c.wrong), q.key);
    }
  });
});
