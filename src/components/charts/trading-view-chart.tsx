'use client';
import { useTheme } from 'next-themes';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { textLink } from '@/components/ui/styles';
import { cn } from '@/lib/utils';
import { tradingViewTarget } from './trading-view-symbols';

const SCRIPT = 'https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js';
const WAIT_MS = 15_000;

export interface TradingViewChartProps { exchange: string; symbol: string; name: string; className?: string; /** For a panel that keeps one look whatever the page's theme. */ theme?: 'light' | 'dark' }

/** Nothing is requested from TradingView until the person asks for it. The panel grows once, on that click. */
export function TradingViewChart({ exchange, symbol, name, className, theme: fixed }: TradingViewChartProps) {
  const target = tradingViewTarget({ exchange, symbol });
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const box = useRef<HTMLDivElement>(null);
  const own = useTheme().resolvedTheme === 'dark' ? 'dark' : 'light';
  const theme = fixed ?? own;

  useEffect(() => {
    const host = box.current;
    if (!open || !host || !target.embed) return;
    const widget = document.createElement('div');
    widget.className = 'tradingview-widget-container__widget';
    widget.style.cssText = 'height:100%;width:100%';
    const script = document.createElement('script');
    script.src = SCRIPT;
    script.async = true;
    // TradingView reads its settings from the text of its own script tag.
    script.text = JSON.stringify({ autosize: true, symbol: target.embed, interval: 'D', timezone: 'Asia/Kolkata', theme, style: '1', locale: 'en', allow_symbol_change: false, save_image: false, calendar: false });
    const fail = () => setState('failed');
    const timer = setTimeout(fail, WAIT_MS);
    script.onerror = () => { clearTimeout(timer); fail(); };
    const watch = new MutationObserver(() => {
      const frame = host.querySelector('iframe');
      if (!frame) return;
      watch.disconnect();
      frame.title = `Daily price chart for ${name}, by TradingView`;
      frame.addEventListener('load', () => { clearTimeout(timer); setState('ready'); }, { once: true });
    });
    watch.observe(host, { childList: true, subtree: true });
    host.append(widget, script);
    return () => { clearTimeout(timer); watch.disconnect(); host.replaceChildren(); };
  }, [open, target.embed, theme, name]);

  const link = <a href={target.page} target="_blank" rel="noreferrer" className={textLink}>Open {name} on TradingView</a>;
  if (!target.embed) {
    return (
      <div className={cn('border-y border-rule py-4', className)}>
        <p className="font-semibold">Price chart</p>
        <p className="mt-1 max-w-prose text-sm text-ink-soft">TradingView’s chart is not available inside our page for this listing. You can see it on their site.</p>
        <p className="mt-2">{link}</p>
      </div>
    );
  }
  const show = () => { setState('loading'); setOpen(true); };
  return (
    <div className={cn('min-w-0', className)}>
      <div className={cn('relative overflow-hidden rounded-md border border-rule bg-surface', open ? 'h-[26rem] sm:h-[30rem]' : 'h-[26rem] sm:h-80')}>
        {open && state !== 'failed' ? <div ref={box} className="tradingview-widget-container size-full" /> : null}
        {open && state === 'loading' ? <p role="status" className="pointer-events-none absolute inset-0 flex items-center justify-center text-ink-soft">Loading the chart from TradingView</p> : null}
        {!open ? (
          <>
            <CandleSketch />
            <div className="absolute inset-0 flex flex-col items-center justify-end px-4 pb-4 text-center sm:justify-center sm:pb-0">
              <div className="flex max-w-sm flex-col items-center gap-3 rounded-md bg-surface px-5 py-4 shadow-[0_0_0_1px_var(--rule)]">
                <p className="font-display text-xl">Daily candlesticks for {name}</p>
                <Button onClick={show}>Show price chart</Button>
                <p className="text-sm text-ink-soft">This contacts TradingView, which will see your IP address and may set cookies. The candles behind are a drawing, not prices.</p>
              </div>
            </div>
          </>
        ) : null}
        {open && state === 'failed' ? (
          <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center">
            <p className="font-semibold">The chart did not load</p>
            <p className="max-w-sm text-sm text-ink-soft">You may be offline, or a browser extension may be blocking TradingView. Nothing else on this page depends on it.</p>
            <Button variant="secondary" onClick={show}>Try again</Button>
            <p className="text-sm">{link}</p>
          </div>
        ) : null}
      </div>
      <p className="mt-2 text-[13px] text-ink-faint">
        Prices and chart by <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer" className="underline underline-offset-4">TradingView</a>. {target.timing} We do not use them in any of our figures.
      </p>
    </div>
  );
}
/** A drawing, not data: a wave with fixed steps, with no scale, no dates and nothing from a real session. */
const SKETCH = Array.from({ length: 56 }, (_, i) => {
  const mid = 52 - 24 * Math.sin(i / 5.6 - 0.6) - 8 * Math.sin(i / 2.3);
  const size = 6 + 11 * Math.abs(Math.sin(i * 1.7));
  return { x: i * 10 + 5, top: Number((mid - size / 2).toFixed(1)), size: Number(size.toFixed(1)), wick: Number((size + 6 + 9 * Math.abs(Math.cos(i * 2.1))).toFixed(1)), rises: Math.cos(i / 5.6 - 0.6) + 0.7 * Math.cos(i * 1.3) > 0 };
});
function CandleSketch() {
  return (
    <svg aria-hidden viewBox="0 0 560 100" preserveAspectRatio="xMidYMid slice" className="absolute inset-x-0 top-0 h-[46%] w-full opacity-75 sm:h-full">
      {SKETCH.map((c) => (
        <g key={c.x} fill={c.rises ? 'var(--viz-3)' : 'var(--viz-2)'}>
          <rect x={c.x - 0.4} y={c.top + c.size / 2 - c.wick / 2} width="0.8" height={c.wick} />
          <rect x={c.x - 3} y={c.top} width="6" height={c.size} rx="0.6" />
        </g>
      ))}
    </svg>
  );
}
