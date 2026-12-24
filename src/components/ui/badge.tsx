import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

export type BadgeTone = 'neutral' | 'pen' | 'up' | 'warn' | 'down';
const TONE: Record<BadgeTone, string> = {
  neutral: 'border-rule-strong text-ink-soft', pen: 'border-pen bg-pen-wash text-pen', up: 'border-up bg-up-wash text-up',
  warn: 'border-warn bg-warn-wash text-warn', down: 'border-down bg-down-wash text-down',
};
/** A short word. Tone is a second cue only: the text must carry the meaning. */
export function Badge({ tone = 'neutral', className, ...props }: ComponentProps<'span'> & { tone?: BadgeTone }) {
  return <span className={cn('inline-flex items-center gap-1 rounded-sm border px-1.5 text-[13px] leading-5 font-semibold whitespace-nowrap', TONE[tone], className)} {...props} />;
}
