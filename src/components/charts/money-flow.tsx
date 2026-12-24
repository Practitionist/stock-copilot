import type { CSSProperties } from 'react';
import { formatPercent, type CurrencyCode } from '@/lib/format';
import { amount } from './amount';
import { Stretch } from './axes';
import { Explore } from './explore';
import { placeFlow, ribbon, type Flow, type FlowKind, type FlowNode } from './geometry/flow';

export { buildFlow, flowInput, type Flow, type FlowInput } from './geometry/flow';

const COLOR: Record<FlowKind, string> = { sales: 'var(--viz-1)', income: 'var(--viz-1)', profit: 'var(--viz-3)', cost: 'var(--viz-2)', loss: 'var(--down)' };
const NODE = 14;
/** Keeps a label readable where a thin band runs behind it. */
const HALO: CSSProperties = { paintOrder: 'stroke', stroke: 'color-mix(in srgb, var(--viz-paper) 72%, transparent)', strokeWidth: 4, strokeLinejoin: 'round' };

export interface MoneyFlowProps { label: string; flow: Flow; currency: CurrencyCode; height?: number }
/** Where each unit of sales went. Widths are to one scale throughout. Runs left to right, and top to bottom on a phone. */
export function MoneyFlow({ label, flow, currency, height = 360 }: MoneyFlowProps) {
  const money = (n: FlowNode) => `${n.kind === 'loss' ? '\u2212' : ''}${amount(n.value, 'currency', currency)}`;
  const share = (n: FlowNode) => formatPercent(((n.kind === 'loss' ? -n.value : n.value) / flow.revenue) * 100);
  return (
    <div className="@container">
      <div className="hidden @min-[46rem]:block"><Sideways label={label} flow={flow} height={height} money={money} share={share} /></div>
      <div className="@min-[46rem]:hidden"><Downwards label={label} flow={flow} money={money} share={share} /></div>
    </div>
  );
}
interface Part { label: string; flow: Flow; money: (n: FlowNode) => string; share: (n: FlowNode) => string }

function Sideways({ label, flow, height, money, share }: Part & { height: number }) {
  const { nodes, scale } = placeFlow(flow, height, 14, 38);
  const col = (stage: number) => (stage / (flow.stages - 1)) * 100;
  const list = flow.nodes.map((n) => nodes.get(n.id)!);
  return (
    <Explore label={label} height={height} below={4} idle={0} highlight="box"
      keys={[{ name: 'Amount' }, { name: `Share of ${flow.nodes[0]!.label.toLowerCase()}` }]}
      rows={list.map((n) => ({ label: n.label, color: COLOR[n.kind], cells: [{ text: money(n) }, { text: share(n) }] }))}
      boxes={list.map((n) => ({ x: col(n.stage), y: n.start, w: 1.6, h: Math.max(n.size, 3) }))}
      style={{ '--viz-right': '176px', '--viz-right-sm': '176px' } as CSSProperties}>
      <div className="viz-wipe absolute inset-0">
        <Stretch height={height}>
          {flow.links.map((l) => {
            const a = nodes.get(l.from)!;
            const b = nodes.get(l.to)!;
            const a0 = a.start + l.fromAt * scale;
            const b0 = b.start + l.toAt * scale;
            return <path key={`${l.from}-${l.to}`} d={ribbon(a0, a0 + l.value * scale, col(a.stage) + 0.6, b0, b0 + l.value * scale, col(b.stage) + 0.6)} fill={a.kind === 'loss' || a.kind === 'income' ? COLOR[a.kind] : COLOR[b.kind]} style={{ opacity: 'var(--viz-tint)' }} />;
          })}
        </Stretch>
      </div>
      {list.map((n) => <span key={n.id} className="absolute rounded-[2px]" style={{ left: `${col(n.stage)}%`, width: NODE, top: n.start, height: Math.max(n.size, 1.5), background: COLOR[n.kind] }} />)}
      <svg width="100%" height={height} className="viz-fade absolute inset-0 overflow-visible">
        {list.map((n) => {
          // Centred on the widest ribbon leaving the node, so a label never sits across two of them.
          const out = flow.links.filter((l) => l.from === n.id).sort((a, b) => b.value - a.value)[0];
          const y = out && n.size > 60 ? n.start + (out.fromAt + out.value / 2) * scale : n.start + Math.max(n.size, n.slot > n.size ? 14 : 0) / 2;
          return (
            <g key={n.id}>
              <text x={`${col(n.stage)}%`} dx={NODE + 9} y={y} dy="-0.15em" className="viz-strong" style={HALO}>{n.label}</text>
              <text x={`${col(n.stage)}%`} dx={NODE + 9} y={y} dy="1.1em" style={HALO}>{money(n)}</text>
            </g>
          );
        })}
      </svg>
    </Explore>
  );
}

/** Every amount is printed beside its bar here, so nothing depends on tapping. */
function Downwards({ label, flow, money, share }: Part) {
  const { nodes, scale } = placeFlow(flow, 100, 1.5);
  const link = 40;
  const rows = Array.from({ length: flow.stages }, (_, s) => flow.nodes.filter((n) => n.stage === s).map((n) => nodes.get(n.id)!));
  return (
    <div role="img" aria-label={`${label}. ${flow.nodes.map((n) => `${n.label} ${money(n)}`).join(', ')}.`} className="viz">
      {rows.map((row, s) => (
        <div key={s}>
          <ul className="mb-1.5 flex flex-wrap justify-between gap-x-4 gap-y-1">
            {row.map((n) => (
              <li key={n.id} className="text-sm leading-5">
                <span className="flex items-center gap-1.5 font-semibold"><span className="size-2.5 rounded-[2px]" style={{ background: COLOR[n.kind] }} />{n.label}</span>
                <span className="tabular text-ink-soft">{money(n)} · {share(n)}</span>
              </li>
            ))}
          </ul>
          <div className="relative h-3.5">{row.map((n) => <span key={n.id} className="absolute inset-y-0 rounded-[2px]" style={{ left: `${n.start}%`, width: `${Math.max(n.size, 0.5)}%`, background: COLOR[n.kind] }} />)}</div>
          {s < rows.length - 1 ? (
            <div className="relative" style={{ height: link }}>
              <Stretch height={link}>
                {flow.links.filter((l) => nodes.get(l.from)!.stage === s).map((l) => {
                  const a = nodes.get(l.from)!;
                  const b = nodes.get(l.to)!;
                  const a0 = a.start + l.fromAt * scale;
                  const b0 = b.start + l.toAt * scale;
                  return <path key={`${l.from}-${l.to}`} d={ribbon(a0, a0 + l.value * scale, 0, b0, b0 + l.value * scale, link, true)} fill={a.kind === 'loss' || a.kind === 'income' ? COLOR[a.kind] : COLOR[b.kind]} style={{ opacity: 'var(--viz-tint)' }} />;
                })}
              </Stretch>
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}
