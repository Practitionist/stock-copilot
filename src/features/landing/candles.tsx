'use client';
import { useState } from 'react';
import { TradingViewChart } from '@/components/charts/trading-view-chart';
import { cn } from '@/lib/utils';

const CHOICES = [
  { exchange: 'NSE', symbol: 'HDFCBANK', name: 'HDFC Bank' }, { exchange: 'NSE', symbol: 'RELIANCE', name: 'Reliance' }, { exchange: 'NSE', symbol: 'TCS', name: 'TCS' },
  { exchange: 'NSE', symbol: 'INFY', name: 'Infosys' }, { exchange: 'NSE', symbol: 'TITAN', name: 'Titan' }, { exchange: 'NASDAQ', symbol: 'AAPL', name: 'Apple' },
] as const;
/** Nothing is asked of TradingView until the button inside the chart is pressed, once for each company. */
export function CandlePicker() {
  const [index, setIndex] = useState(0);
  const chosen = CHOICES[index]!;
  return (
    <div>
      <div role="group" aria-label="Company to chart" className="mb-4 flex flex-wrap gap-2">
        {CHOICES.map((c, i) => <button key={c.symbol} type="button" aria-pressed={i === index} onClick={() => setIndex(i)} className={cn('min-h-11 rounded-full border px-4 font-semibold sm:min-h-10', i === index ? 'border-ink bg-ink text-paper' : 'border-rule-strong text-ink hover:bg-surface')}>{c.name}</button>)}
      </div>
      <TradingViewChart key={chosen.symbol} {...chosen} theme="dark" />
    </div>
  );
}
