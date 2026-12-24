import { linePaths, real } from '@/components/charts/geometry/scale';
import { colorVar, type ChartColor } from '@/components/charts/types';
import type { BoardPreview } from '@/server/boards/previews';

/** The first chart of a board, small. Real figures without an axis: the board itself has the scale. */
export function MiniBoard({ picture, height = 56 }: { picture: BoardPreview['picture']; height?: number }) {
  if (!picture) return <span aria-hidden className="flex items-center rounded-md bg-sunken" style={{ height }}><span className="mx-3 h-px w-full border-t border-dashed border-rule-strong" /></span>;
  const all = real(picture.lines.flatMap((l) => l.values));
  const [min, max] = [Math.min(...all), Math.max(...all)];
  const most = Math.max(...picture.lines.map((l) => l.values.length));
  const y = (v: number) => (max === min ? height / 2 : 5 + (1 - (v - min) / (max - min)) * (height - 10));
  return (
    <svg aria-hidden viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" width="100%" height={height} className="overflow-visible">
      {picture.lines.map((l) => (
        // Shorter histories end at the same, newest, edge.
        <path key={l.name} d={linePaths(l.values, (i) => ((i + most - l.values.length) / Math.max(1, most - 1)) * 100, y).line} fill="none" stroke={colorVar(l.color as ChartColor)} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      ))}
    </svg>
  );
}
/** Companies and what the picture shows. A name that already lists the companies is not said twice. */
export function pictureWords({ title, companies, picture, blockCount }: Pick<BoardPreview, 'title' | 'picture' | 'companies' | 'blockCount'>): string {
  const said = companies.every((c) => title.includes(c));
  return [said ? null : companies.join(', '), picture?.label].filter(Boolean).join(' · ') || (blockCount ? 'No chart on it' : 'Nothing on it yet');
}
