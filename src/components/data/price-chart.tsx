'use client';
import { useTheme } from 'next-themes';
import { useEffect, useRef, useState } from 'react';
import { formatDate, formatMoney, type CurrencyCode } from '@/lib/format';
import { cn } from '@/lib/utils';

export interface PriceBarPoint { date: string; open: number; high: number; low: number; close: number; volume: number }

/** The chart library cannot read oklch(): paint the token once and read it back as rgb. */
function tokenColor(el: Element, name: string): string {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return '#808080';
  ctx.fillStyle = getComputedStyle(el).getPropertyValue(name).trim();
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return `rgb(${r}, ${g}, ${b})`;
}

/** End-of-day candles with volume, from prices we hold a licence for. lightweight-charts is downloaded only when this mounts. */
export function PriceChart({ bars, currency = 'INR', label, className }: { bars: readonly PriceBarPoint[]; currency?: CurrencyCode; label: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const { resolvedTheme } = useTheme();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || bars.length === 0) return;
    let dispose: (() => void) | undefined;
    let cancelled = false;
    void import('lightweight-charts').then(({ createChart, CandlestickSeries, HistogramSeries }) => {
      if (cancelled) return;
      const rule = tokenColor(el, '--rule');
      const chart = createChart(el, {
        autoSize: true,
        layout: { background: { color: 'transparent' }, textColor: tokenColor(el, '--ink-soft'), attributionLogo: true },
        grid: { vertLines: { visible: false }, horzLines: { color: rule } },
        rightPriceScale: { borderColor: rule },
        timeScale: { borderColor: rule },
        localization: { priceFormatter: (v: number) => formatMoney(v, currency, { digits: 2 }) },
        handleScroll: { vertTouchDrag: false },
      });
      const sorted = [...bars].sort((a, b) => a.date.localeCompare(b.date));
      const [up, down] = [tokenColor(el, '--up'), tokenColor(el, '--down')];
      // Falling days are solid and rising days are hollow, so direction does not depend on colour.
      const candles = chart.addSeries(CandlestickSeries, { upColor: 'transparent', downColor: down, borderUpColor: up, borderDownColor: down, wickUpColor: up, wickDownColor: down });
      candles.priceScale().applyOptions({ scaleMargins: { top: 0.06, bottom: 0.24 } });
      candles.setData(sorted.map((b) => ({ time: b.date.slice(0, 10), open: b.open, high: b.high, low: b.low, close: b.close })));
      const volume = chart.addSeries(HistogramSeries, { priceScaleId: '', color: tokenColor(el, '--viz-mute'), priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false });
      volume.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
      volume.setData(sorted.map((b) => ({ time: b.date.slice(0, 10), value: b.volume })));
      chart.timeScale().fitContent();
      dispose = () => chart.remove();
    }).catch(() => setFailed(true));
    return () => { cancelled = true; dispose?.(); };
  }, [bars, currency, resolvedTheme]);

  if (bars.length === 0) return <p className="text-ink-soft">No price history is available.</p>;
  const sorted = [...bars].sort((a, b) => b.date.localeCompare(a.date));
  return (
    <figure className={cn('min-w-0', className)}>
      <figcaption className="text-[13px] text-ink-faint">{label}. End-of-day prices up to {formatDate(sorted[0]!.date)}. Hollow candles are days the price rose; solid ones are days it fell.</figcaption>
      {failed ? <p className="py-4 text-sm text-ink-soft">The chart could not load. The figures are in the table below.</p>
        : <div ref={ref} role="group" aria-label={`${label}: daily price chart. Closing prices follow in the table.`} className="h-80 w-full" />}
      <details className="text-sm">
        <summary className="min-h-11 cursor-pointer py-2 text-pen sm:min-h-0">Show recent closing prices</summary>
        <table className="w-full max-w-sm border-collapse">
          <caption className="sr-only">{label}, last {Math.min(30, sorted.length)} closing prices</caption>
          <thead><tr className="border-b border-rule-strong text-ink-soft"><th scope="col" className="py-1 text-left">Date</th><th scope="col" className="py-1 text-right">Close</th></tr></thead>
          <tbody>{sorted.slice(0, 30).map((b) => <tr key={b.date} className="border-b border-rule"><th scope="row" className="py-1 text-left font-normal">{formatDate(b.date)}</th><td className="tabular py-1 text-right">{formatMoney(b.close, currency, { digits: 2 })}</td></tr>)}</tbody>
        </table>
      </details>
    </figure>
  );
}
