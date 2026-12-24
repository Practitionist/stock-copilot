import { isNum } from './scale';

export interface FlowInput {
  revenue: number | null; costOfRevenue?: number | null; grossProfit?: number | null; operatingProfit?: number | null;
  /** Used in place of operating profit for lenders, which do not report one. */
  pretax?: number | null;
  interest?: number | null; tax?: number | null; netProfit: number | null;
  /** The accounts show other people owning part of its subsidiaries, so profit left after tax and net profit is theirs. */
  otherOwners?: boolean;
}
export type FlowKind = 'sales' | 'income' | 'cost' | 'profit' | 'loss';
export interface FlowNode { id: string; label: string; value: number; stage: number; kind: FlowKind }
/** `at` offsets are in money, measured from the top (or left) of each end. */
export interface FlowLink { from: string; to: string; value: number; fromAt: number; toAt: number }
export interface Flow { nodes: FlowNode[]; links: FlowLink[]; stages: number; revenue: number; notes: string[] }

/** Joins two sides that add up to the same amount, in order, so no money appears or disappears. */
function match(sources: FlowNode[], targets: FlowNode[]): FlowLink[] {
  const links: FlowLink[] = [];
  let t = 0;
  let toAt = 0;
  for (const s of sources) {
    let fromAt = 0;
    while (t < targets.length && s.value - fromAt > 1e-6 * s.value) {
      const target = targets[t]!;
      const value = Math.min(s.value - fromAt, target.value - toAt);
      if (value > 0) links.push({ from: s.id, to: target.id, value, fromAt, toAt });
      fromAt += value; toAt += value;
      if (target.value - toAt <= 1e-6 * target.value) { t += 1; toAt = 0; }
    }
  }
  return links;
}

/**
 * Sales, step by step, down to profit. Every amount is reported or is the difference between two reported amounts.
 * A line the company does not report is merged into the next one and named as such, never guessed.
 */
export function buildFlow(input: FlowInput): { flow: Flow } | { reason: string } {
  const { revenue, netProfit: net } = input;
  if (!isNum(revenue) || revenue <= 0) return { reason: 'Sales for this period are not available, so there is nothing to follow.' };
  if (!isNum(net)) return { reason: 'Net profit for this period is not available, so the diagram cannot be completed.' };
  const notes: string[] = [];
  const gross = isNum(input.grossProfit) ? input.grossProfit : isNum(input.costOfRevenue) ? revenue - input.costOfRevenue : null;
  const reported = isNum(input.operatingProfit) ? input.operatingProfit : null;
  const beforeTax = reported == null && isNum(input.pretax);
  const op = beforeTax ? input.pretax! : reported;
  const top = beforeTax ? 'Revenue' : 'Sales';
  const opLabel = beforeTax ? 'Profit before tax' : 'Operating profit';
  const tiny = revenue * 0.0005;
  const node = (id: string, label: string, value: number, stage: number, kind: FlowKind): FlowNode => ({ id, label, value, stage, kind });

  /* What sits between operating profit (or gross profit, or sales) and net profit. */
  const base = op ?? gross ?? revenue;
  const below: { id: string; cost: string; income: string; value: number }[] = [];
  if (op == null) {
    notes.push('Operating profit is not reported, so all remaining costs are shown together.');
    below.push({ id: 'rest', cost: 'All other costs and tax', income: 'Other income', value: base - net });
  } else {
    const tax = isNum(input.tax) ? input.tax : null;
    const interest = beforeTax ? 0 : isNum(input.interest) ? input.interest : null;
    if (tax != null) below.push({ id: 'tax', cost: 'Tax', income: 'Tax credit', value: tax });
    if (interest != null && !beforeTax) below.push({ id: 'interest', cost: 'Interest', income: 'Interest received', value: interest });
    // Between profit before tax and net profit there is tax, and the part of the profit that other owners have.
    const afterTax = tax != null && isNum(input.pretax) ? input.pretax - tax - net : null;
    const other = op - (tax ?? 0) - (interest ?? 0) - net - (afterTax ?? 0);
    const missing = [tax == null ? 'tax' : null, interest == null ? 'interest' : null].filter((x) => x != null);
    if (missing.length) notes.push(`${missing.join(' and ').replace(/^./, (c) => c.toUpperCase())} not reported separately; included in the difference shown.`);
    const what = missing.length ? `${missing.join(', ').replace(/^./, (c) => c.toUpperCase())} and other` : 'Other';
    below.push({ id: 'other', cost: missing.length ? what : 'Other costs', income: missing.length ? `${what}, net gain` : 'Other income', value: other });
    if (afterTax != null) below.push({ id: 'owners', cost: input.otherOwners ? 'Profit of other owners' : 'Other items after tax', income: input.otherOwners ? 'Losses of other owners' : 'Other gains after tax', value: afterTax });
  }
  const costs = below.filter((b) => b.value > tiny);
  const incomes = below.filter((b) => b.value < -tiny);
  const running = gross != null && op != null ? gross - op : null;
  if (beforeTax) notes.push('This company does not report operating profit, so the step shown is profit before tax.');
  else if (gross == null && op != null) notes.push('Cost of sales is not reported separately, so all running costs are shown together.');

  const steps = [gross, op, net].filter(isNum);
  if (steps.every((v) => v > 0) && (gross == null || gross <= revenue) && (running ?? 0) >= 0 && (gross != null || op == null || op <= revenue)) {
    const nodes: FlowNode[] = [node('sales', top, revenue, 0, 'sales')];
    const links: FlowLink[] = [];
    let last = nodes[0]!;
    let stage = 0;
    const step = (id: string, label: string, value: number, costId: string, costLabel: string) => {
      stage += 1;
      const profit = node(id, label, value, stage, 'profit');
      const cost = node(costId, costLabel, last.value - value, stage, 'cost');
      const to = cost.value > 0 ? [profit, cost] : [profit];
      nodes.push(...to); links.push(...match([last], to));
      last = profit;
    };
    if (gross != null) step('gross', 'Gross profit', gross, 'cogs', 'Cost of sales');
    if (op != null) step('operating', opLabel, op, 'running', gross == null ? 'All running costs' : 'Running costs');
    const inputs = incomes.map((b) => node(b.id, b.income, -b.value, stage, 'income'));
    stage += 1;
    const outs = costs.map((b) => node(b.id, b.cost, b.value, stage, 'cost'));
    // Rounding differences too small to draw stay with profit's neighbours instead of becoming a sliver.
    const profit = node('net', 'Net profit', net, stage, 'profit');
    // A gain sits above the profit it joins, so its ribbon runs into net profit and never into tax. Sales stay first.
    if (last.id === 'sales') nodes.push(...inputs); else nodes.splice(nodes.indexOf(last), 0, ...inputs);
    nodes.push(profit, ...outs);
    links.push(...match(last.id === 'sales' ? [last, ...inputs] : [...inputs, last], [profit, ...outs]));
    return { flow: { nodes, links, stages: stage + 1, revenue, notes } };
  }

  /* A loss somewhere: steps cannot shrink below zero, so show what paid for everything on one side and what it paid for on the other. */
  const left = [node('sales', top, revenue, 0, 'sales'), ...incomes.map((b) => node(b.id, b.income, -b.value, 0, 'income'))];
  const right: FlowNode[] = [];
  if (gross != null && revenue - gross > 0) right.push(node('cogs', 'Cost of sales', revenue - gross, 1, 'cost'));
  if (op != null) {
    const run = (gross ?? revenue) - op;
    if (run > 0) right.push(node('running', gross == null ? 'All running costs' : 'Running costs', run, 1, 'cost'));
    if (run < 0) left.push(node('running', 'Other operating income', -run, 0, 'income'));
  }
  right.push(...costs.map((b) => node(b.id, b.cost, b.value, 1, 'cost')));
  if (net > 0) right.unshift(node('net', 'Net profit', net, 1, 'profit'));
  if (net < 0) left.push(node('net', 'Net loss', -net, 0, 'loss'));
  if (net < 0) notes.push('Costs were higher than sales. The difference is the net loss, which came out of the company’s own money or borrowing.');
  return { flow: { nodes: [...left, ...right], links: match(left, right), stages: 2, revenue, notes } };
}

export interface PlacedNode extends FlowNode { start: number; size: number; slot: number }
/**
 * Stacks each stage along one axis `length` long. One scale for the whole diagram, so sizes can be compared anywhere in it.
 * `minSlot` keeps room for a label beside a thin node without making the node itself look bigger.
 */
export function placeFlow(flow: Flow, length: number, gap: number, minSlot = 0): { nodes: Map<string, PlacedNode>; scale: number } {
  const stages = Array.from({ length: flow.stages }, (_, s) => flow.nodes.filter((n) => n.stage === s));
  const used = (k: number) => Math.max(...stages.map((ns) => ns.reduce((sum, n) => sum + Math.max(n.value * k, minSlot), 0) + gap * Math.max(0, ns.length - 1)));
  let lo = 0;
  let hi = length / Math.max(...stages.map((ns) => ns.reduce((sum, n) => sum + n.value, 0)));
  for (let i = 0; i < 40; i += 1) { const mid = (lo + hi) / 2; if (used(mid) > length) hi = mid; else lo = mid; }
  const nodes = new Map<string, PlacedNode>();
  for (const ns of stages) {
    let at = 0;
    for (const n of ns) {
      const size = n.value * lo;
      const slot = Math.max(size, minSlot);
      nodes.set(n.id, { ...n, start: at, size, slot });
      at += slot + gap;
    }
  }
  return { nodes, scale: lo };
}
const r = (v: number) => Number(v.toFixed(2));
/** A ribbon between two edges. `across` swaps the axes for the phone layout, which runs top to bottom. */
export function ribbon(a0: number, a1: number, aAt: number, b0: number, b1: number, bAt: number, across = false): string {
  const m = (aAt + bAt) / 2;
  const p = (main: number, side: number) => (across ? `${r(side)} ${r(main)}` : `${r(main)} ${r(side)}`);
  return `M${p(aAt, a0)}C${p(m, a0)} ${p(m, b0)} ${p(bAt, b0)}L${p(bAt, b1)}C${p(m, b1)} ${p(m, a1)} ${p(aAt, a1)}Z`;
}

/** The lines we store for one period, as the diagram needs them. */
export function flowInput(v: Readonly<Partial<Record<'revenue' | 'costOfRevenue' | 'grossProfit' | 'ebit' | 'pretaxIncome' | 'interestExpense' | 'taxExpense' | 'netIncome' | 'minorityInterest', number | null>>>): FlowInput {
  return { revenue: v.revenue ?? null, costOfRevenue: v.costOfRevenue, grossProfit: v.grossProfit, operatingProfit: v.ebit, pretax: v.pretaxIncome, interest: v.interestExpense, tax: v.taxExpense, netProfit: v.netIncome ?? null, otherOwners: Boolean(v.minorityInterest) };
}
