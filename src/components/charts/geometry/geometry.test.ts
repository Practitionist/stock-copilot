import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bar, shares, stack } from './bars.ts';
import { dialAngle, zoneArcs, zoneOf } from './dial.ts';
import { buildFlow, placeFlow, type Flow } from './flow.ts';
import { heatLimit, heatStep, placeLabels, scatterAxis, timeRows, treeBoxes } from './marks.ts';
import { nearest } from './nearest.ts';
import { areaPath, axisUnit, bandCentre, checkLimit, holds, isKept, keepEvery, linePaths, runs, yScale } from './scale.ts';

const x = (i: number) => i * 10;
const close = (a: number, b: number, by = 1e-6) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);

test('a line never crosses a missing value', () => {
  const y = (v: number) => v;
  const g = linePaths([1, 2, null, 4, 5], x, y);
  assert.equal(g.line, 'M0 1L10 2M30 4L40 5');
  assert.equal(g.points[2], null);
  assert.equal(areaPath([1, 2, null, 4, 5], x, y, 9).match(/Z/g)?.length, 2);
  assert.deepEqual(runs([null, null]), []);
  assert.equal(linePaths([Number.NaN, 1, 2], x, y).points[0], null);
});
test('a change of definition also ends the line', () => {
  assert.equal(linePaths([1, 2, 3, 4], x, (v) => v, [2]).line, 'M0 1L10 2M20 3L30 4');
});
test('a value alone between gaps is a point, not a line', () => {
  const g = linePaths([1, null, 3, null, 5], x, (v) => v);
  assert.equal(g.line, '');
  assert.deepEqual(g.alone, [0, 2, 4]);
  assert.equal(areaPath([7], x, (v) => v, 0), '');
});
test('bars always measure from zero', () => {
  for (const values of [[50, 60], [-5, -9], [0, 0], [5]]) {
    const s = yScale(values, 200, { zero: true });
    assert.ok(s.zero != null && s.domain[0] <= 0 && s.domain[1] >= 0);
  }
  const s = yScale([-5, -10], 200, { zero: true });
  assert.deepEqual(bar(-10, s), { top: 0, height: 200, negative: true });
  assert.deepEqual(bar(0, s), { top: 0, height: 0, negative: false });
  assert.equal(bar(null, s), null);
});
test('flat, single, empty and huge series all give a usable scale', () => {
  for (const values of [[5, 5, 5], [7], [], [null], [0], [1e18, 2e18], [-3, -3], [1e-9, 2e-9]]) {
    const s = yScale(values, 100);
    assert.ok(s.domain[1] > s.domain[0]);
    for (const v of values) if (v != null) { const y = s.y(v); assert.ok(y >= -1e-6 && y <= 100 + 1e-6); close(s.invert(y), v, Math.abs(v) * 1e-9 + 1e-9); }
  }
  assert.ok(yScale([20, 30], 100).domain[0] > 0, 'a line may start above zero');
  assert.equal(yScale([20, 30], 100, { include: [0] }).domain[0], 0);
});
test('one unit per axis, in Indian or US words', () => {
  assert.equal(axisUnit([478.8e9, 1e9], 'currency', 'USD').caption, '$ billion');
  assert.equal(axisUnit([478.8e9], 'currency', 'USD').tick(478.8e9), '479');
  assert.equal(axisUnit([3.2e12], 'currency', 'INR').caption, '₹ lakh crore');
  assert.equal(axisUnit([-5e7], 'currency', 'INR').tick(-5e7), '−5');
  assert.equal(axisUnit([12.34], 'percent').tick(12.34), '12.3%');
  assert.equal(axisUnit([null], 'currency', 'INR').tick(0), '0');
});
test('period labels are thinned from the newest back', () => {
  const every = keepEvery(21, 60, 270);
  assert.equal(every, 5);
  assert.ok(isKept(20, 21, every));
  assert.equal(keepEvery(0, 60, 270), 1);
  assert.equal(bandCentre(0, 1), 50);
});
test('a limit holds when met exactly and ignores missing periods', () => {
  const values = [10, null, 15, 20];
  assert.deepEqual(checkLimit(values, { value: 15, holds: 'above' }), { checked: 3, broken: [0], latest: true });
  assert.deepEqual(checkLimit(values, { value: 15, holds: 'below' }), { checked: 3, broken: [3], latest: false });
  assert.equal(checkLimit([1, null], { value: 0, holds: 'above' }).latest, null);
});
test('stacks keep losses below zero and say when a part is missing', () => {
  const s = stack([5, -2, 3, -1]);
  assert.equal(s.high, 8); assert.equal(s.low, -3); assert.equal(s.missing, false);
  assert.deepEqual(s.segments[3], { from: -2, to: -3 });
  assert.equal(stack([5, null]).missing, true);
});
test('shares are of the positive parts only', () => {
  const s = shares([30, null, -5, 70, 0]);
  assert.deepEqual(s.parts.map((p) => p.share), [30, 70]);
  assert.deepEqual(s.left, [1, 2]);
  assert.deepEqual(shares([0, 0]).parts, []);
});

const apple = { revenue: 478_834, costOfRevenue: 245_232, grossProfit: 233_602, operatingProfit: 158_063, interest: null, tax: 27_062, netProfit: 132_175 };
const flowOf = (input: Parameters<typeof buildFlow>[0]): Flow => { const r = buildFlow(input); assert.ok('flow' in r); return r.flow; };
const sum = (f: Flow, side: 'from' | 'to', id: string) => f.links.filter((l) => l[side] === id).reduce((s, l) => s + l.value, 0);

test('money flow balances at every step', () => {
  const f = flowOf(apple);
  assert.deepEqual(f.nodes.map((n) => n.id), ['sales', 'gross', 'cogs', 'other', 'operating', 'running', 'net', 'tax']);
  close(sum(f, 'from', 'sales'), 478_834); close(sum(f, 'to', 'net'), 132_175, 1); close(sum(f, 'from', 'operating'), 158_063);
  close(sum(f, 'to', 'operating') + sum(f, 'to', 'running'), 233_602);
  assert.equal(f.nodes.find((n) => n.id === 'other')?.kind, 'income');
  assert.match(f.notes.join(' '), /Interest not reported separately/);
});
test('money flow merges a missing line into the next one and says so', () => {
  const noGross = flowOf({ ...apple, costOfRevenue: null, grossProfit: null });
  assert.ok(noGross.nodes.some((n) => n.label === 'All running costs' && n.value === 478_834 - 158_063));
  const bare = flowOf({ revenue: 100, netProfit: 30 });
  assert.deepEqual(bare.nodes.map((n) => [n.id, n.value]), [['sales', 100], ['net', 30], ['rest', 70]]);
  assert.equal(bare.notes.length, 1);
});
test('lenders go through profit before tax', () => {
  const f = flowOf({ revenue: 182_447, pretax: 72_595, interest: 97_898, tax: 15_547, netProfit: 57_048 });
  assert.deepEqual(f.nodes.map((n) => n.id), ['sales', 'operating', 'running', 'net', 'tax']);
  assert.equal(f.nodes[1]!.label, 'Profit before tax');
});
test('a loss is shown as the money that covered the costs', () => {
  for (const input of [
    { revenue: 100, costOfRevenue: 70, operatingProfit: -20, tax: 0, interest: 10, netProfit: -30 },
    { revenue: 100, costOfRevenue: 130, operatingProfit: -60, tax: -5, interest: 0, netProfit: -55 },
    { revenue: 100, operatingProfit: 10, interest: 30, tax: 0, netProfit: -20 },
    { revenue: 100, costOfRevenue: 60, operatingProfit: -5, interest: 0, tax: 0, netProfit: 15 },
  ]) {
    const f = flowOf(input);
    const [left, right] = [0, 1].map((s) => f.nodes.filter((n) => n.stage === s).reduce((t, n) => t + n.value, 0));
    close(left!, right!, 0.2);
    assert.ok(f.nodes.every((n) => n.value > 0));
    assert.equal(f.nodes.some((n) => n.kind === 'loss'), input.netProfit < 0);
  }
});
test('a net gain runs into profit, not into tax', () => {
  const f = flowOf(apple);
  assert.deepEqual(f.links.filter((l) => l.from === 'other').map((l) => l.to), ['net']);
  assert.equal(f.nodes[0]!.id, 'sales');
  const lifted = flowOf({ revenue: 100, netProfit: 120 });
  assert.equal(lifted.nodes[0]!.id, 'sales', 'the first node stays sales, which shares are measured against');
});
test('profit that belongs to other owners is named, not called a cost', () => {
  // HDFC Bank, year to March 2025, in crore.
  const bank = flowOf({ revenue: 219_013, pretax: 86_155, tax: 17_501, netProfit: 67_351, otherOwners: true });
  assert.deepEqual(bank.nodes.filter((n) => n.stage === 2).map((n) => [n.id, n.label, n.value]), [['net', 'Net profit', 67_351], ['tax', 'Tax', 17_501], ['owners', 'Profit of other owners', 1_303]]);
  const wipro = flowOf({ revenue: 890_884, grossProfit: 273_082, operatingProfit: 151_271, interest: 14_770, pretax: 174_957, tax: 42_777, netProfit: 131_354, otherOwners: true });
  assert.deepEqual(wipro.nodes.filter((n) => ['other', 'owners'].includes(n.id)).map((n) => [n.label, n.value]), [['Other income', 38_456], ['Profit of other owners', 826]]);
  const unnamed = flowOf({ revenue: 716_924, operatingProfit: 79_975, interest: 2_274, pretax: 97_311, tax: 19_087, netProfit: 77_670 });
  assert.equal(unnamed.nodes.find((n) => n.id === 'owners')?.label, 'Other items after tax', 'without other owners in the accounts we do not say whose it is');
});
test('money flow needs sales and a result', () => {
  assert.ok('reason' in buildFlow({ revenue: null, netProfit: 1 }));
  assert.ok('reason' in buildFlow({ revenue: 0, netProfit: 1 }));
  assert.ok('reason' in buildFlow({ revenue: 10, netProfit: null }));
});
test('money flow uses one scale and stays inside its box', () => {
  const f = flowOf(apple);
  const { nodes, scale } = placeFlow(f, 360, 14, 38);
  for (const n of nodes.values()) { close(n.size, n.value * scale); assert.ok(n.start + n.slot <= 360.5); }
});
test('dial: ends, middle, beyond the scale, boundaries', () => {
  const s = { min: 0, max: 5, zones: [{ to: 1.1, label: 'a', tone: 'down' }, { to: 2.6, label: 'b', tone: 'warn' }, { to: 5, label: 'c', tone: 'up' }] } as const;
  close(dialAngle(0, s).angle, -Math.PI / 2); close(dialAngle(2.5, s).angle, 0);
  assert.equal(dialAngle(9, s).beyond, 'high'); assert.equal(dialAngle(-1, s).beyond, 'low'); assert.equal(dialAngle(5, s).beyond, null);
  assert.equal(zoneOf(1.1, s).label, 'a'); assert.equal(zoneOf(1.11, s).label, 'b'); assert.equal(zoneOf(99, s).label, 'c');
  assert.equal(zoneArcs(s, 80, 100).length, 3);
});
test('nearest mark: inside wins, smallest of nested, none when far', () => {
  const boxes = [{ x: 0, y: 0, w: 50, h: 100 }, { x: 10, y: 10, w: 10, h: 10 }, { x: 90, y: 90, w: 0, h: 0 }];
  assert.equal(nearest(boxes, 15, 15, 100), 1); assert.equal(nearest(boxes, 40, 80, 100), 0);
  assert.equal(nearest(boxes, 85, 85, 100), 2); assert.equal(nearest([boxes[2]!], 5, 5, 1000), null);
});
test('scatter axes cope with one point, zero range and log scales', () => {
  for (const v of [[5], [3, 3], [-4, 4], [null]]) { const a = scatterAxis(v, [0, 100]); assert.ok(a.domain[1] > a.domain[0]); }
  const log = scatterAxis([1e6, 1e12, -5, 0], [0, 100], 'log');
  close(log.at(1e9), 50, 0.01); assert.ok(log.ticks.length >= 4);
});
test('treemap areas match values and skip what cannot be drawn', () => {
  const b = treeBoxes([60, 40, null, -5, 0], 2, 100);
  close((b[0]!.w * b[0]!.h) / 100, 60, 0.01); close((b[1]!.w * b[1]!.h) / 100, 40, 0.01);
  assert.deepEqual(b.slice(2), [null, null, null]); assert.deepEqual(treeBoxes([], 2, 100), []);
});
test('heat steps are even either side of the middle, and one outlier does not flatten the rest', () => {
  assert.deepEqual([-9, -5, -2, 0, 2, 5, 9].map((v) => heatStep(v, 0, 9)), [-3, -2, -1, 0, 1, 2, 3]);
  assert.equal(heatStep(1e9, 0, 9), 3); assert.equal(heatStep(4, 0, 0), 0);
  assert.ok(heatLimit([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 9000]) < 100); assert.equal(heatLimit([]), 0);
});
test('events keep their true dates and move to another row when close', () => {
  const r = timeRows(['2026-01-01', '2026-01-02', '2027-01-01'], 5);
  assert.deepEqual(r.map((e) => e.row), [0, 1, 0]); assert.equal(r[2]!.x, 100);
  assert.deepEqual(timeRows(['2026-01-01'], 5), [{ x: 50, row: 0 }]);
});

test('names beside dots never cover each other or another dot', () => {
  const dots = [{ x: 50, y: 100 }, { x: 52, y: 104 }, { x: 10, y: 20 }, { x: 97, y: 20 }];
  const names = dots.map((_, i) => ({ i, width: 80 }));
  const placed = placeLabels(dots, names, 400);
  assert.deepEqual(placed.map((p) => p.i), [0, 1, 2, 3]);
  assert.deepEqual(placed.map((p) => p.end), [true, false, false, true]);
  assert.deepEqual(placeLabels([...dots, { x: 40, y: 100 }], names, 400).map((p) => p.i), [1, 2, 3]);
});
test('a strict limit breaks on the limit itself', () => {
  assert.equal(holds(10, { value: 10, holds: 'above' }), true);
  assert.equal(holds(10, { value: 10, holds: 'above', strict: true }), false);
  assert.equal(holds(9, { value: 10, holds: 'below', strict: true }), true);
});
