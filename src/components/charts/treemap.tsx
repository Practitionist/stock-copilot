import type { CSSProperties } from 'react';
import { formatByUnit, formatPercent, type CurrencyCode, type UnitKind } from '@/lib/format';
import { Explore } from './explore';
import { groupedBoxes, treeBoxes } from './geometry/marks';
import { isNum, textWidth } from './geometry/scale';
import { colorVar, type ChartColor } from './types';

export interface TreeItem { id: string; label: string; value: number | null; color?: ChartColor; /** What the colour means for this item, in a word: a sector, or "Intact". */ tag?: string; /** Items with the same group sit together in a named block. Give it on every item or none. */ group?: string }
export interface TreemapProps { label: string; items: readonly TreeItem[]; unit: UnitKind; currency?: CurrencyCode; tagName?: string; groupName?: string; /** What the size is, when it is not a value: "Cost". */ valueName?: string; height?: number }
/** Size is the amount. Colour is explained by the words on each tile, so it is never the only clue. */
export function Treemap({ label, items, unit, currency, tagName = 'Group', groupName = 'Group', valueName = 'Value', height = 320 }: TreemapProps) {
  const grouped = items.some((i) => i.group);
  const values = items.map((i) => i.value);
  const { boxes, blocks } = grouped ? groupedBoxes(values, items.map((i) => i.group ?? ''), 1.9, height) : { boxes: treeBoxes(values, 1.9, height), blocks: [] };
  const drawn = items.flatMap((item, i) => (boxes[i] ? [{ item, box: boxes[i], share: 0 }] : [])).sort((a, b) => b.item.value! - a.item.value!);
  const total = drawn.reduce((s, d) => s + d.item.value!, 0);
  const left = items.filter((i) => !isNum(i.value) || i.value <= 0);
  if (drawn.length === 0) return <p className="text-ink-soft">There are no amounts to draw.</p>;
  const tagged = items.some((i) => i.tag);
  const fits = (text: string, w: number, width: number) => textWidth(text) * 0.95 + 20 <= (w / 100) * width;
  // A tall tile can wrap a name between words, so only the longest word has to fit.
  const cls = (full: string, w: number, tall = false) => { const text = tall ? full.split(' ').reduce((a, b) => (b.length > a.length ? b : a)) : full; return (fits(text, w, 310) ? '' : fits(text, w, 480) ? 'viz-wide' : fits(text, w, 830) ? 'viz-xl' : null); };
  return (
    <div>
      <Explore label={label} height={height} below={0} idle={0} highlight="box" boxes={drawn.map((d) => d.box)}
        keys={[{ name: valueName }, { name: 'Share' }, ...(grouped ? [{ name: groupName }] : []), ...(tagged ? [{ name: tagName }] : [])]}
        rows={drawn.map(({ item }) => ({ label: item.label, color: colorVar(item.color ?? 1), cells: [{ text: formatByUnit(item.value, unit, currency) }, { text: formatPercent((item.value! / total) * 100) }, ...(grouped ? [{ text: item.group ?? 'None' }] : []), ...(tagged ? [{ text: item.tag ?? 'None' }] : [])] }))}>
        {blocks.map(({ name, box }) => { const fit = cls(name, box.w); return box.h > 0 && fit != null ? <span key={name} className={`viz-fade absolute truncate px-1 text-[13px] font-semibold text-ink-soft ${fit}`} style={{ left: `${box.x}%`, width: `${box.w}%`, top: box.y }}>{name}</span> : null; })}
        {drawn.map(({ item, box }, i) => {
          const c = colorVar(item.color ?? 1);
          const share = formatPercent((item.value! / total) * 100);
          const name = cls(item.label, box.w, box.h > 90);
          const tag = item.tag ? cls(item.tag, box.w) : null;
          return (
            <span key={item.id} className="viz-fade absolute p-px" style={{ left: `${box.x}%`, width: `${box.w}%`, top: box.y, height: box.h, '--i': i, '--viz-delay': '0ms' } as CSSProperties}>
              <span className="flex size-full flex-col overflow-hidden rounded-[3px] border-t-[5px] px-2 pt-1.5 text-sm leading-[1.15rem]" style={{ borderColor: c, background: `color-mix(in oklab, ${c} var(--viz-tint), var(--viz-paper))` }}>
                {box.h > 32 && name != null ? <span className={`font-semibold ${box.h > 90 ? '' : 'whitespace-nowrap'} ${name}`}>{item.label}</span> : null}
                {box.h > 52 && cls(share, box.w) != null ? <span className={`tabular ${name ?? cls(share, box.w)}`}>{share}</span> : null}
                {box.h > 74 && tag != null && name != null ? <span className={tag || name}>{item.tag}</span> : null}
              </span>
            </span>
          );
        })}
      </Explore>
      {left.length ? <p className="mt-2 text-[13px] text-ink-faint">Not drawn: {left.map((i) => `${i.label} (${i.value == null ? 'value not available' : 'not above zero'})`).join(', ')}.</p> : null}
    </div>
  );
}
