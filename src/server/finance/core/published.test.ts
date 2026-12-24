import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { altmanZ } from './altman.ts';
import { beneishMScore } from './beneish.ts';
import type { StatementPeriod } from './statements.ts';
import { computeTechnicalSeries, computeTechnicalSnapshot } from './technicals.ts';

/**
 * Beneish (1999, corrected 2004), Table 2: mean of each index for 50 manipulators and 1,708 other companies.
 * Two statements are built backwards so that they produce exactly those indices; the score must land on the right side.
 */
function fromIndices(i: { dsri: number; gmi: number; aqi: number; sgi: number; depi: number; sgai: number; lvgi: number; tata: number }): [StatementPeriod, StatementPeriod] {
  const prior: StatementPeriod = {
    periodEnd: '2024-12-31', revenue: 1000, grossProfit: 400, receivables: 100, sga: 100, currentAssets: 400, ppeNet: 450, depreciation: 50, totalAssets: 1000, currentLiabilities: 200, longTermDebt: 200,
  };
  const revenue = 1000 * i.sgi;
  const rate = 0.1 / i.depi; // prior depreciation rate is 50 / (50 + 450) = 0.1
  const ppeNet = 450;
  return [{
    periodEnd: '2025-12-31', revenue, grossProfit: (0.4 / i.gmi) * revenue, receivables: 0.1 * i.dsri * revenue, sga: 0.1 * i.sgai * revenue, ppeNet, depreciation: (rate * ppeNet) / (1 - rate),
    totalAssets: 1000, currentAssets: 1000 * (1 - 0.15 * i.aqi) - ppeNet, currentLiabilities: 200, longTermDebt: 400 * i.lvgi - 200, netIncome: 1000 * i.tata, operatingCashFlow: 0,
  }, prior];
}

describe('published figures', () => {
  it('Beneish: average manipulator scores above -1.78, average other company below', () => {
    const score = (i: Parameters<typeof fromIndices>[0]) => { const r = beneishMScore(...fromIndices(i)); assert.ok(r.status === 'ok'); return r.value; };
    const manipulators = score({ dsri: 1.465, gmi: 1.193, aqi: 1.254, sgi: 1.607, depi: 1.077, sgai: 1.041, lvgi: 1.111, tata: 0.031 });
    const others = score({ dsri: 1.031, gmi: 1.014, aqi: 1.039, sgi: 1.134, depi: 1.001, sgai: 1.054, lvgi: 1.037, tata: 0.018 });
    // -4.84 + 1.3478 + 0.629904 + 0.506616 + 1.433444 + 0.123855 - 0.179052 + 0.145049 - 0.363297
    assert.ok(Math.abs(manipulators.mScore - -1.195681) < 1e-6, `${manipulators.mScore}`);
    // -4.84 + 0.94852 + 0.535392 + 0.419756 + 1.011528 + 0.115115 - 0.181288 + 0.084222 - 0.339099
    assert.ok(Math.abs(others.mScore - -2.245854) < 1e-6, `${others.mScore}`);
    assert.deepEqual([manipulators.likelyManipulator, others.likelyManipulator], [true, false]);
  });
  it('Altman (1968): the mean bankrupt firm scores close to the published group mean of -0.29', () => {
    // Table 1 means: X1 -6.1%, X2 -62.6%, X3 -31.8%, X4 40.1%, X5 1.5x. The table is rounded, hence the 0.05 tolerance.
    // 1.2(-0.061) + 1.4(-0.626) + 3.3(-0.318) + 0.6(0.401) + 1.5 = -0.2584
    const r = altmanZ({ periodEnd: '1965-12-31', totalAssets: 1000, currentAssets: 439, currentLiabilities: 500, retainedEarnings: -626, ebit: -318, totalLiabilities: 1000, revenue: 1500 }, { variant: 'z', marketValueOfEquity: 401 });
    assert.ok(r.status === 'ok');
    assert.ok(Math.abs(r.value.score - -0.2584) < 1e-9);
    assert.ok(Math.abs(r.value.score - -0.29) < 0.05);
    assert.equal(r.value.zone, 'distress');
  });
});

describe('technicals', () => {
  const candles = Array.from({ length: 220 }, (_, i) => {
    const close = i < 110 ? 300 - i : 190 + 3 * (i - 109);
    return { date: `d${i}`, open: close, high: close + 1, low: close - 1, close, volume: null };
  });
  it('describes direction as up or down, without a call', () => {
    const series = computeTechnicalSeries(candles);
    assert.equal(series[8].supertrendDirection, null);
    assert.equal(series[100].supertrendDirection, 'down');
    assert.equal(series[219].supertrendDirection, 'up');
    assert.doesNotMatch(JSON.stringify(series), /bull|bear/i);
  });
  it('takes the snapshot from the last point and says what is missing', () => {
    const full = computeTechnicalSnapshot(candles, 'test');
    // Last 50 closes run 373, 376 ... 520, whose mean is 446.5
    assert.equal(full.dma50, 446.5);
    assert.equal(full.unavailableReason, null);
    const short = computeTechnicalSnapshot(candles.slice(0, 60), 'test');
    assert.equal(short.dma200, null);
    assert.match(short.unavailableReason ?? '', /DMA200 needs 200 daily bars/);
    assert.equal(computeTechnicalSnapshot([], 'test').source, 'unavailable');
  });
});
