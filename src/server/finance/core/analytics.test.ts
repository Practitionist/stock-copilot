import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ALTMAN_ZONES, altmanZ } from './altman.ts';
import { beneishMScore } from './beneish.ts';
import { OHLC_30 } from './fixtures/ohlc-30.ts';
import { atr, rma, rsi, sma, supertrend, trueRange, type Bar } from './indicators.ts';
import { piotroskiFScore, type PiotroskiSignals } from './piotroski.ts';
import { debtToEquity, freeCashFlow, ocfToEbitda, peg, roce, roe, roic } from './ratios.ts';
import { cagr, trailingCagr } from './returns.ts';
import { impliedFcfGrowth, presentValue } from './reverse-dcf.ts';
import type { StatementPeriod } from './statements.ts';

const close = (a: number, b: number, eps = 1e-9) =>
  assert.ok(Math.abs(a - b) <= eps, `expected ${a} to be within ${eps} of ${b}`);

// A firm whose ratios are identical in both years: every Beneish index is 1
// and accruals are zero, so M = -4.84 + 0.920 + 0.528 + 0.404 + 0.892 + 0.115
// - 0.172 + 0 - 0.327 = -2.480 exactly.
const steadyPrior: StatementPeriod = {
  periodEnd: '2024-03-31',
  revenue: 1000,
  costOfRevenue: 600,
  sga: 100,
  depreciation: 50,
  netIncome: 80,
  operatingCashFlow: 80,
  receivables: 100,
  currentAssets: 300,
  ppeNet: 400,
  securities: 0,
  totalAssets: 1000,
  currentLiabilities: 200,
  longTermDebt: 100,
};
const steadyCurrent: StatementPeriod = { ...steadyPrior, periodEnd: '2025-03-31' };

describe('Beneish M-Score (8-variable)', () => {
  it('scores a steady-state firm at exactly -2.48 with all indices = 1', () => {
    const r = beneishMScore(steadyCurrent, steadyPrior);
    assert.equal(r.status, 'ok');
    if (r.status !== 'ok') return;
    for (const [k, v] of Object.entries(r.value.components)) {
      close(v, k === 'tata' ? 0 : 1, 1e-12);
    }
    close(r.value.mScore, -2.48, 1e-12);
    assert.equal(r.value.likelyManipulator, false);
  });

  it('computes each index from its textbook definition', () => {
    const current: StatementPeriod = {
      ...steadyCurrent,
      receivables: 200, // receivables doubled at flat sales -> DSRI = 2
      netIncome: 180,
      operatingCashFlow: 80, // accruals = (180 - 80) / 1000 = 0.1
    };
    const r = beneishMScore(current, steadyPrior);
    assert.equal(r.status, 'ok');
    if (r.status !== 'ok') return;
    close(r.value.components.dsri, 2, 1e-12);
    close(r.value.components.tata, 0.1, 1e-12);
    // Only DSRI and TATA move: M = -2.48 + 0.920 * (2 - 1) + 4.679 * 0.1 = -1.0921
    close(r.value.mScore, -2.48 + 0.92 + 0.4679, 1e-9);
    assert.equal(r.value.likelyManipulator, true); // -1.0921 > -1.78
  });

  it('keeps GMI, AQI and DEPI apart when they move in different directions', () => {
    // Change only gross margin, the asset mix and the depreciation rate, so
    // GMI < 1, AQI > 1 and DEPI < 1 while every other index stays at 1.
    const current: StatementPeriod = {
      ...steadyCurrent,
      costOfRevenue: 500, // GM 0.4 -> 0.5:          GMI  = 0.4 / 0.5 = 0.8
      currentAssets: 240, // 1-(300+400)/1000 = 0.30 -> 1-(240+400)/1000 = 0.36: AQI = 1.2
      depreciation: 100, // 50/(50+400) = 1/9 -> 100/(100+400) = 0.2: DEPI = (1/9)/0.2 = 5/9
    };
    const r = beneishMScore(current, steadyPrior);
    assert.equal(r.status, 'ok');
    if (r.status !== 'ok') return;
    const c = r.value.components;
    close(c.gmi, 0.8, 1e-12);
    close(c.aqi, 1.2, 1e-12);
    close(c.depi, 5 / 9, 1e-12);
    for (const k of ['dsri', 'sgi', 'sgai', 'lvgi'] as const) close(c[k], 1, 1e-12);
    close(c.tata, 0, 1e-12);
    // M = -2.48 + 0.528 (0.8 - 1) + 0.404 (1.2 - 1) + 0.115 (5/9 - 1)
    //   = -2.48 - 0.1056 + 0.0808 - 0.0511111... = -2.5559111...
    // Inverting GMI (1.25), or swapping the AQI/DEPI coefficients, gives a
    // different M, so a mixed-up definition fails here.
    close(r.value.mScore, -2.48 - 0.1056 + 0.0808 - (0.115 * 4) / 9, 1e-12);
    close(r.value.mScore, -2.5559111111, 1e-9);
  });

  it('reports missing inputs instead of guessing', () => {
    const r = beneishMScore({ periodEnd: '2025-03-31', revenue: 10 }, steadyPrior);
    assert.equal(r.status, 'insufficient_data');
    if (r.status === 'insufficient_data') {
      assert.ok(r.missing.includes('current.receivables'));
      assert.ok(r.missing.includes('current.operatingCashFlow'));
    }
  });

  it('notes the assumption when securities are not reported', () => {
    const { securities: _a, ...cur } = steadyCurrent;
    const r = beneishMScore(cur, steadyPrior);
    assert.equal(r.status, 'ok');
    if (r.status === 'ok') assert.equal(r.value.assumptions.length, 1);
  });
});

describe('Piotroski F-Score', () => {
  const prior: StatementPeriod = {
    periodEnd: '2024-03-31',
    netIncome: 50,
    operatingCashFlow: 60,
    totalAssets: 1000,
    longTermDebt: 300,
    currentAssets: 400,
    currentLiabilities: 250,
    sharesOutstanding: 100,
    revenue: 900,
    grossProfit: 300,
  };
  it('scores 9 when every signal improves', () => {
    const current: StatementPeriod = {
      periodEnd: '2025-03-31',
      netIncome: 90,
      operatingCashFlow: 120,
      totalAssets: 1050,
      longTermDebt: 250,
      currentAssets: 450,
      currentLiabilities: 240,
      sharesOutstanding: 100,
      revenue: 1100,
      grossProfit: 400,
    };
    const r = piotroskiFScore({ current, prior, priorPrior: { totalAssets: 950 } });
    assert.equal(r.status, 'ok');
    if (r.status === 'ok') {
      assert.equal(r.value.score, 9);
      assert.deepEqual(r.value.assumptions, []);
    }
  });
  it('scores 0 when every signal deteriorates', () => {
    const current: StatementPeriod = {
      periodEnd: '2025-03-31',
      netIncome: -20,
      operatingCashFlow: -30,
      totalAssets: 1000,
      longTermDebt: 400,
      currentAssets: 300,
      currentLiabilities: 300,
      sharesOutstanding: 120,
      revenue: 800,
      grossProfit: 200,
    };
    const r = piotroskiFScore({ current, prior, priorPrior: { totalAssets: 950 } });
    assert.equal(r.status, 'ok');
    if (r.status === 'ok') assert.equal(r.value.score, 0);
  });
  it('flags the year-end-assets approximations without priorPrior', () => {
    const r = piotroskiFScore({ current: prior, prior });
    assert.equal(r.status, 'ok');
    if (r.status !== 'ok') return;
    assert.equal(r.value.assumptions.length, 2);
    assert.ok(r.value.assumptions.some((a) => a.includes('leverage')));
  });

  it('without priorPrior, compares leverage on year-end assets in both years', () => {
    // LTD / year-end TA: 300/1000 = 0.300 -> 590/2000 = 0.295, so leverage fell.
    // (v1 compared 590 / avg(2000, 1000) = 0.393 against 0.300 and missed it.)
    const current: StatementPeriod = { ...prior, periodEnd: '2025-03-31', totalAssets: 2000, longTermDebt: 590 };
    const r = piotroskiFScore({ current, prior });
    assert.equal(r.status, 'ok');
    if (r.status !== 'ok') return;
    assert.equal(r.value.signals.leverageDecreased, true);
    assert.equal(r.formulaVersion, 'piotroski@2');
  });

  it('gives no leverage point to a firm that is debt-free in both years', () => {
    const debtFree = { ...prior, longTermDebt: 0 };
    const r = piotroskiFScore({
      current: { ...debtFree, periodEnd: '2025-03-31' },
      prior: debtFree,
      priorPrior: { totalAssets: 950 },
    });
    assert.equal(r.status, 'ok');
    if (r.status === 'ok') assert.equal(r.value.signals.leverageDecreased, false);
  });

  describe('each signal on its own', () => {
    // Base: all nine signals true. Prior ROA is negative (-100 / 950) so that
    // a loss-making current year can still show an ROA improvement.
    // Scales (priorPrior given): ROA_t on 1000, ROA_p on 950; leverage on
    // average assets 1025 (t) and 975 (p).
    const basePrior: StatementPeriod = { ...prior, netIncome: -100 };
    const baseCurrent: StatementPeriod = {
      periodEnd: '2025-03-31',
      netIncome: 90, // ROA 0.09 > 0, > -0.105
      operatingCashFlow: 120, // > 0 and 0.12 > ROA
      totalAssets: 1050,
      longTermDebt: 250, // 250/1025 = 0.244 < 300/975 = 0.308
      currentAssets: 450,
      currentLiabilities: 240, // 1.875 > 400/250 = 1.6
      sharesOutstanding: 100, // not above 100
      revenue: 1100, // turnover 1.1 > 900/950 = 0.947
      grossProfit: 400, // margin 0.364 > 300/900 = 0.333
    };
    const score = (current: StatementPeriod, priorPeriod: StatementPeriod = basePrior) => {
      const r = piotroskiFScore({ current, prior: priorPeriod, priorPrior: { totalAssets: 950 } });
      assert.equal(r.status, 'ok');
      if (r.status !== 'ok') throw new Error('unreachable');
      return r.value;
    };
    const flippedSignals = (a: PiotroskiSignals, b: PiotroskiSignals) =>
      (Object.keys(a) as (keyof PiotroskiSignals)[]).filter((k) => a[k] !== b[k]);

    it('the base firm scores 9', () => {
      assert.equal(score(baseCurrent).score, 9);
    });

    // [signal, baseline current, baseline prior, variant current, variant prior]
    // Every variant changes one input relative to its baseline and must flip
    // exactly the named signal (and lower the score by exactly one).
    const lossYear: StatementPeriod = { ...baseCurrent, netIncome: -10 }; // ROA -0.01
    const cases: Array<[keyof PiotroskiSignals, StatementPeriod, StatementPeriod, StatementPeriod, StatementPeriod]> = [
      // ROA -0.01: not positive, still above -0.105, still below CFO/assets.
      ['roaPositive', baseCurrent, basePrior, lossYear, basePrior],
      // CFO > 0 with CFO/assets > ROA is impossible to break alone from a
      // profitable base (CFO <= 0 < ROA would also break accrual quality), so
      // this pair starts from the loss year: CFO -5 gives -0.005 > -0.01.
      ['cfoPositive', lossYear, basePrior, { ...lossYear, operatingCashFlow: -5 }, basePrior],
      // Prior ROA 100/950 = 0.105 > 0.09.
      ['roaImproved', baseCurrent, basePrior, baseCurrent, { ...basePrior, netIncome: 100 }],
      // CFO 80 > 0 but 0.08 < ROA 0.09.
      ['accrualQuality', baseCurrent, basePrior, { ...baseCurrent, operatingCashFlow: 80 }, basePrior],
      // 320/1025 = 0.312 > 0.308.
      ['leverageDecreased', baseCurrent, basePrior, { ...baseCurrent, longTermDebt: 320 }, basePrior],
      // 380/240 = 1.583 < 1.6.
      ['liquidityImproved', baseCurrent, basePrior, { ...baseCurrent, currentAssets: 380 }, basePrior],
      ['noEquityIssued', baseCurrent, basePrior, { ...baseCurrent, sharesOutstanding: 110 }, basePrior],
      // 350/1100 = 0.318 < 0.333.
      ['grossMarginImproved', baseCurrent, basePrior, { ...baseCurrent, grossProfit: 350 }, basePrior],
      // Revenue 900: turnover 0.9 < 0.947; margin 400/900 = 0.444 still improved.
      ['assetTurnoverImproved', baseCurrent, basePrior, { ...baseCurrent, revenue: 900 }, basePrior],
    ];
    for (const [signal, baseT, baseP, varT, varP] of cases) {
      it(`flips only ${signal}`, () => {
        const before = score(baseT, baseP);
        const after = score(varT, varP);
        assert.equal(before.signals[signal], true);
        assert.equal(after.signals[signal], false);
        assert.deepEqual(flippedSignals(before.signals, after.signals), [signal]);
        assert.equal(after.score, before.score - 1);
      });
    }
  });
});

describe('Altman Z family', () => {
  const p: StatementPeriod = {
    periodEnd: '2025-03-31',
    currentAssets: 500,
    currentLiabilities: 300,
    retainedEarnings: 400,
    ebit: 150,
    totalAssets: 2000,
    totalLiabilities: 1000,
    revenue: 2400,
    shareholdersEquity: 1000,
  };
  it('computes the original Z with market equity', () => {
    const r = altmanZ(p, { variant: 'z', marketValueOfEquity: 3000 });
    assert.equal(r.status, 'ok');
    if (r.status !== 'ok') return;
    // X1=0.1 X2=0.2 X3=0.075 X4=3 X5=1.2 -> 0.12 + 0.28 + 0.2475 + 1.8 + 1.2 = 3.6475
    close(r.value.score, 3.6475, 1e-12);
    assert.equal(r.value.zone, 'safe');
  });
  it("computes Z'' and the emerging-market score", () => {
    const zpp = altmanZ(p, { variant: 'z-double-prime' });
    const em = altmanZ(p, { variant: 'em' });
    assert.equal(zpp.status, 'ok');
    assert.equal(em.status, 'ok');
    if (zpp.status !== 'ok' || em.status !== 'ok') return;
    // 6.56*0.1 + 3.26*0.2 + 6.72*0.075 + 1.05*1 = 0.656 + 0.652 + 0.504 + 1.05 = 2.862
    close(zpp.value.score, 2.862, 1e-12);
    assert.equal(zpp.value.zone, 'safe');
    close(em.value.score, 2.862 + 3.25, 1e-12);
    assert.equal(em.value.zone, 'safe');
  });
  it('uses EM zones that are the Z\'\' zones shifted by 3.25 (Altman 2005)', () => {
    assert.deepEqual(ALTMAN_ZONES.em, { safe: 5.85, distress: 4.35 });
    // X1 = X2 = X3 = 0, X4 = 900/1000 -> Z'' = 1.05 * 0.9 = 0.945 (distress),
    // EM = 4.195: distress under 4.35 (v1's 4.15 cut-off called it grey).
    const weak: StatementPeriod = {
      periodEnd: '2025-03-31',
      currentAssets: 300,
      currentLiabilities: 300,
      retainedEarnings: 0,
      ebit: 0,
      totalAssets: 1900,
      totalLiabilities: 1000,
      shareholdersEquity: 900,
    };
    const zpp = altmanZ(weak, { variant: 'z-double-prime' });
    const em = altmanZ(weak, { variant: 'em' });
    assert.ok(zpp.status === 'ok' && em.status === 'ok');
    if (zpp.status !== 'ok' || em.status !== 'ok') return;
    close(em.value.score, 4.195, 1e-12);
    assert.equal(zpp.value.zone, 'distress');
    assert.equal(em.value.zone, 'distress');
    assert.equal(em.formulaVersion, 'altman@2');
    // Z'' and EM agree for every equity level across all three zones.
    for (let equity = 0; equity <= 4000; equity += 25) {
      const p2 = { ...weak, shareholdersEquity: equity };
      const a = altmanZ(p2, { variant: 'z-double-prime' });
      const b = altmanZ(p2, { variant: 'em' });
      if (a.status === 'ok' && b.status === 'ok') assert.equal(b.value.zone, a.value.zone, `equity ${equity}`);
    }
  });
  it('requires market value of equity for the original Z', () => {
    assert.equal(altmanZ(p, { variant: 'z' }).status, 'insufficient_data');
  });
});

describe('ratios', () => {
  const p: StatementPeriod = {
    periodEnd: '2025-03-31',
    ebit: 200,
    ebitda: 250,
    totalAssets: 1200,
    currentLiabilities: 200,
    netIncome: 120,
    shareholdersEquity: 600,
    totalDebt: 300,
    cashAndEquivalents: 100,
    operatingCashFlow: 200,
    capex: 80,
  };
  it('computes textbook ratios', () => {
    close(roce(p) as number, 0.2);
    close(roe(p) as number, 0.2);
    close(roic(p, 0.25) as number, (200 * 0.75) / 800);
    close(freeCashFlow(p) as number, 120);
    close(ocfToEbitda(p) as number, 0.8);
    close(debtToEquity(p) as number, 0.5);
    close(peg(30, 0.2) as number, 1.5);
  });
  it('returns null rather than a misleading value for negative equity or growth', () => {
    assert.equal(roe({ ...p, shareholdersEquity: -10 }), null);
    assert.equal(debtToEquity({ ...p, shareholdersEquity: 0 }), null);
    assert.equal(peg(30, -0.1), null);
  });
});

describe('returns', () => {
  it('computes CAGR', () => {
    close(cagr(100, 200, 5) as number, Math.pow(2, 1 / 5) - 1);
    assert.equal(cagr(0, 200, 5), null);
  });
  it('refuses to extrapolate beyond the covered window', () => {
    const series = [
      { date: '2023-01-02', value: 100 },
      { date: '2025-01-02', value: 121 },
    ];
    assert.equal(trailingCagr(series, 3).status, 'insufficient_data');
    const two = trailingCagr(series, 2);
    assert.equal(two.status, 'ok');
    if (two.status === 'ok') close(two.value.cagr, 0.1, 1e-3);
  });
});

describe('indicators', () => {
  it('computes SMA', () => {
    assert.deepEqual(sma([1, 2, 3, 4], 2), [null, 1.5, 2.5, 3.5]);
  });

  it('computes Wilder RSI(14) by hand on a known series', () => {
    const closes = [
      44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.1, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61,
      46.28, 46.28, 46.0,
    ];
    // First 14 changes: gains sum 3.34, losses sum 1.40 -> seeds 3.34/14 and 1.40/14.
    const g0 = 3.34 / 14;
    const l0 = 1.4 / 14;
    const first = 100 - 100 / (1 + g0 / l0); // 70.464...
    // Next change -0.28: Wilder smoothing (prev * 13 + current) / 14.
    const g1 = (g0 * 13 + 0) / 14;
    const l1 = (l0 * 13 + 0.28) / 14;
    const second = 100 - 100 / (1 + g1 / l1);
    const out = rsi(closes, 14);
    assert.equal(out[13], null);
    close(out[14] as number, first, 1e-9);
    close(out[15] as number, second, 1e-9);
    close(first, 70.464, 1e-3);
  });

  it('computes true range and Wilder ATR', () => {
    const bars: Bar[] = [
      { date: 'd1', high: 10, low: 8, close: 9 },
      { date: 'd2', high: 11, low: 9, close: 10 }, // TR = max(2, 2, 0) = 2
      { date: 'd3', high: 14, low: 10, close: 13 }, // TR = max(4, 4, 0) = 4
      { date: 'd4', high: 13, low: 12, close: 12.5 }, // TR = max(1, 0, 1) = 1
    ];
    assert.deepEqual(trueRange(bars), [2, 2, 4, 1]);
    // ATR(2): seed = (2+2)/2 = 2; then (2*1+4)/2 = 3; then (3*1+1)/2 = 2
    assert.deepEqual(atr(bars, 2), [null, 2, 3, 2]);
  });

  it('Supertrend flips up on a breakout and stays below price in an uptrend', () => {
    const bars: Bar[] = [];
    let price = 100;
    for (let i = 0; i < 30; i += 1) {
      price += i < 15 ? -1 : 3; // downtrend, then a strong rally
      bars.push({ date: `d${i}`, high: price + 1, low: price - 1, close: price });
    }
    const st = supertrend(bars, 10, 3);
    assert.equal(st[8], null); // warm-up
    assert.equal(st[9]?.direction, 'down'); // first defined bar starts down
    const last = st[st.length - 1];
    assert.equal(last?.direction, 'up');
    assert.ok((last?.value as number) < bars[bars.length - 1].close);
    // Up-trend line never decreases while the trend holds.
    const upValues = st.slice(20).filter((p) => p?.direction === 'up').map((p) => p!.value);
    for (let i = 1; i < upValues.length; i += 1) assert.ok(upValues[i] >= upValues[i - 1]);
  });
});

describe('indicator input validation', () => {
  it('returns an all-null series for a period that is not an integer >= 1', () => {
    for (const period of [0, -3, 2.5, NaN]) {
      assert.deepEqual(sma([1, 2, 3, 4], period), [null, null, null, null], `sma period ${period}`);
      assert.deepEqual(rma([1, 2, 3, 4], period), [null, null, null, null], `rma period ${period}`);
      assert.ok(rsi([1, 2, 3, 4, 5], period).every((v) => v === null), `rsi period ${period}`);
      assert.ok(
        supertrend(OHLC_30, period, 3).every((v) => v === null),
        `supertrend period ${period}`
      );
    }
    assert.ok(supertrend(OHLC_30, 10, NaN).every((v) => v === null));
  });

  it('a non-finite value nulls only the SMA windows that contain it', () => {
    assert.deepEqual(sma([1, NaN, 3, 4, 5], 2), [null, null, null, 3.5, 4.5]);
    assert.deepEqual(sma([1, 2, Infinity, 4, 6, 8], 3), [null, null, null, null, null, 6]);
  });

  it('a non-finite value restarts the RMA warm-up instead of poisoning the series', () => {
    // Seed 1.5; gap; re-seed from the next 2 finite values (4, 6) -> 5; then (5 + 8) / 2.
    assert.deepEqual(rma([1, 2, NaN, 4, 6, 8], 2), [null, 1.5, null, null, 5, 6.5]);
  });

  it('RSI and Supertrend recover after a bad bar', () => {
    const closes = OHLC_30.map((b) => b.close);
    const withGap = [...closes];
    withGap[5] = NaN;
    const r = rsi(withGap, 3);
    assert.equal(r[5], null);
    assert.equal(r[6], null); // the change into the gap is NaN too
    assert.ok(r.slice(10).every((v) => typeof v === 'number' && Number.isFinite(v)));

    const bars: Bar[] = OHLC_30.map((b) => ({ ...b }));
    bars[12] = { ...bars[12], high: NaN };
    const st = supertrend(bars, 3, 3);
    assert.equal(st[12], null);
    const tail = st.slice(17);
    assert.ok(tail.every((p) => p !== null && Number.isFinite(p.value)));
  });
});

/*
 * Golden test against a separate, deliberately literal transcription of the
 * TradingView Pine Script v5 reference definitions of ta.sma, ta.rma, ta.atr,
 * ta.rsi and ta.supertrend (Pine Script v5 Reference Manual,
 * https://www.tradingview.com/pine-script-reference/v5/, the `pine_*`
 * example implementations under each built-in). NaN stands for Pine's `na`.
 * It shares no code with indicators.ts: series are computed bar by bar with
 * Pine's history-operator semantics, and RMA uses alpha * src + (1 - alpha) * prev.
 */
describe('golden: RSI(14) and Supertrend(10, 3) vs Pine reference', () => {
  const na = NaN;
  const isNa = (x: number) => Number.isNaN(x);
  const nz = (x: number) => (isNa(x) ? 0 : x);
  const at = (series: number[], i: number, offset: number) => (i - offset >= 0 ? series[i - offset] : na);

  // pine_sma(x, y) => sum = 0.0; for i = 0 to y - 1: sum := sum + x[i] / y
  const pineSma = (x: number[], y: number) =>
    x.map((_, bar) => {
      let sum = 0.0;
      for (let i = 0; i <= y - 1; i += 1) sum = sum + at(x, bar, i) / y;
      return sum;
    });

  // pine_rma(src, length) => alpha = 1/length; sum := na(sum[1]) ? ta.sma(src, length) : alpha * src + (1 - alpha) * nz(sum[1])
  const pineRma = (src: number[], length: number) => {
    const alpha = 1 / length;
    const smaSeries = pineSma(src, length);
    const sum: number[] = [];
    for (let bar = 0; bar < src.length; bar += 1) {
      const prev = at(sum, bar, 1);
      sum.push(isNa(prev) ? smaSeries[bar] : alpha * src[bar] + (1 - alpha) * nz(prev));
    }
    return sum;
  };

  // pine_rsi(x, y) => u = math.max(x - x[1], 0); d = math.max(x[1] - x, 0); rs = ta.rma(u, y) / ta.rma(d, y); 100 - 100 / (1 + rs)
  // (math.max with an na argument is na.)
  const pineRsi = (x: number[], y: number) => {
    const u = x.map((_, bar) => {
      const ch = x[bar] - at(x, bar, 1);
      return isNa(ch) ? na : Math.max(ch, 0);
    });
    const d = x.map((_, bar) => {
      const ch = at(x, bar, 1) - x[bar];
      return isNa(ch) ? na : Math.max(ch, 0);
    });
    const ru = pineRma(u, y);
    const rd = pineRma(d, y);
    return x.map((_, bar) => {
      const rs = ru[bar] / rd[bar];
      return 100 - 100 / (1 + rs);
    });
  };

  // pine_atr(length) => trueRange = na(high[1]) ? high - low : max(max(high - low, abs(high - close[1])), abs(low - close[1])); ta.rma(trueRange, length)
  const pineAtr = (h: number[], l: number[], c: number[], length: number) => {
    const tr = h.map((_, bar) =>
      isNa(at(h, bar, 1))
        ? h[bar] - l[bar]
        : Math.max(Math.max(h[bar] - l[bar], Math.abs(h[bar] - at(c, bar, 1))), Math.abs(l[bar] - at(c, bar, 1)))
    );
    return pineRma(tr, length);
  };

  // pine_supertrend(factor, atrPeriod) — direction 1 = down (line on the upper band), -1 = up.
  const pineSupertrend = (h: number[], l: number[], c: number[], factor: number, atrPeriod: number) => {
    const atrS = pineAtr(h, l, c, atrPeriod);
    const upperBand: number[] = [];
    const lowerBand: number[] = [];
    const superTrend: number[] = [];
    const direction: number[] = [];
    for (let bar = 0; bar < c.length; bar += 1) {
      const src = (h[bar] + l[bar]) / 2;
      let upper = src + factor * atrS[bar];
      let lower = src - factor * atrS[bar];
      const prevLowerBand = nz(at(lowerBand, bar, 1));
      const prevUpperBand = nz(at(upperBand, bar, 1));
      const close1 = at(c, bar, 1);
      lower = lower > prevLowerBand || close1 < prevLowerBand ? lower : prevLowerBand;
      upper = upper < prevUpperBand || close1 > prevUpperBand ? upper : prevUpperBand;
      let dir: number;
      const prevSuperTrend = at(superTrend, bar, 1);
      if (isNa(at(atrS, bar, 1))) dir = 1;
      else if (prevSuperTrend === prevUpperBand) dir = c[bar] > upper ? -1 : 1;
      else dir = c[bar] < lower ? 1 : -1;
      // On warm-up bars atr is na, so the bands (and the line) are na.
      upperBand.push(upper);
      lowerBand.push(lower);
      superTrend.push(isNa(atrS[bar]) ? na : dir === -1 ? lower : upper);
      direction.push(isNa(atrS[bar]) ? na : dir);
    }
    return { superTrend, direction };
  };

  const highs = OHLC_30.map((b) => b.high);
  const lows = OHLC_30.map((b) => b.low);
  const closes = OHLC_30.map((b) => b.close);

  it('RSI(14) matches ta.rsi on every bar to 1e-9', () => {
    const expected = pineRsi(closes, 14);
    const actual = rsi(closes, 14);
    assert.equal(actual.length, expected.length);
    let defined = 0;
    for (let i = 0; i < closes.length; i += 1) {
      if (isNa(expected[i])) {
        assert.equal(actual[i], null, `bar ${i} should be warm-up`);
      } else {
        defined += 1;
        close(actual[i] as number, expected[i], 1e-9);
      }
    }
    assert.equal(defined, 30 - 14);
  });

  it('Supertrend(10, 3) matches ta.supertrend on every bar to 1e-9', () => {
    const { superTrend, direction } = pineSupertrend(highs, lows, closes, 3, 10);
    const actual = supertrend(OHLC_30, 10, 3);
    let defined = 0;
    for (let i = 0; i < closes.length; i += 1) {
      if (isNa(superTrend[i])) {
        assert.equal(actual[i], null, `bar ${i} should be warm-up`);
        continue;
      }
      defined += 1;
      const point = actual[i];
      assert.ok(point !== null, `bar ${i} should be defined`);
      close(point.value, superTrend[i], 1e-9);
      assert.equal(point.direction, direction[i] === -1 ? 'up' : 'down', `direction at bar ${i}`);
    }
    assert.equal(defined, 30 - 9);
    // The fixture exercises both branches: at least one flip up and one back down.
    const dirs = actual.filter((p) => p !== null).map((p) => p!.direction);
    const flips = dirs.slice(1).map((d, i) => `${dirs[i]}->${d}`).filter((f) => f === 'down->up' || f === 'up->down');
    assert.ok(flips.includes('down->up') && flips.includes('up->down'), `flips: ${flips.join(', ')}`);
  });
});

describe('reverse DCF', () => {
  it('recovers the growth rate used to price the company', () => {
    const base = { baseFcf: 100, discountRate: 0.115, terminalGrowth: 0.04, years: 10 };
    const marketCap = presentValue({ ...base, marketCap: 0 }, 0.15);
    const r = impliedFcfGrowth({ ...base, marketCap });
    assert.equal(r.status, 'ok');
    if (r.status === 'ok') close(r.value.impliedGrowth, 0.15, 1e-8);
  });
  it('rejects a horizon that is not an integer >= 1', () => {
    const base = { marketCap: 5000, baseFcf: 100, discountRate: 0.115, terminalGrowth: 0.04 };
    for (const years of [0, -5, 2.5, NaN, Infinity]) {
      const r = impliedFcfGrowth({ ...base, years });
      assert.equal(r.status, 'insufficient_data', `years ${years}`);
      if (r.status === 'insufficient_data') assert.equal(r.formulaVersion, 'reverse-dcf@2');
    }
    const oneYear = { ...base, years: 1, marketCap: presentValue({ ...base, years: 1 }, 0.1) };
    const r1 = impliedFcfGrowth(oneYear);
    assert.equal(r1.status, 'ok');
    if (r1.status === 'ok') close(r1.value.impliedGrowth, 0.1, 1e-8);
  });
  it('refuses negative free cash flow and r <= g', () => {
    assert.equal(
      impliedFcfGrowth({ marketCap: 1000, baseFcf: -5, discountRate: 0.1, terminalGrowth: 0.03 }).status,
      'insufficient_data'
    );
    assert.equal(
      impliedFcfGrowth({ marketCap: 1000, baseFcf: 5, discountRate: 0.03, terminalGrowth: 0.04 }).status,
      'insufficient_data'
    );
  });
});
