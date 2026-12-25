'use client';
import { Menu } from '@base-ui/react/menu';
import { BookOpen, Check } from 'lucide-react';
import { iconButton, menuItem, popupBase, popupMotion } from '@/components/ui/styles';
import { cn } from '@/lib/utils';

export interface Guide { slug: string; title: string; description: string }

/** Picks what the AI looks at first. The guide in use is also named above the question. */
export function GuidePicker({ guides, guide, onGuide }: { guides: readonly Guide[]; guide: Guide | null; onGuide: (slug: string | null) => void }) {
  const item = (value: string, title: string, description: string) => (
    <Menu.RadioItem key={value} value={value} closeOnClick className={cn(menuItem, 'items-start')}>
      <span className="mt-0.5 size-4 shrink-0"><Menu.RadioItemIndicator><Check aria-hidden className="size-4 text-pen" /></Menu.RadioItemIndicator></span>
      <span className="min-w-0"><span className="block font-semibold">{title}</span><span className="block text-ink-soft">{description}</span></span>
    </Menu.RadioItem>
  );
  return (
    <Menu.Root>
      <Menu.Trigger aria-label={guide ? `Guide: ${guide.title}` : 'Choose a guide'} title="Choose a guide" className={cn(iconButton, guide && 'bg-pen-wash text-pen')}><BookOpen aria-hidden className="size-4.5" /></Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner side="top" align="start" sideOffset={6} collisionPadding={12} className="z-50">
          <Menu.Popup className={cn(popupBase, popupMotion, 'max-h-[min(24rem,var(--available-height))] w-[min(22rem,var(--available-width))] overflow-y-auto py-1')}>
            <p className="px-3 py-1.5 text-[13px] text-ink-soft">A guide says what to look at first. Sources and checks stay the same.</p>
            <Menu.RadioGroup value={guide?.slug ?? ''} onValueChange={(slug: string) => onGuide(slug || null)}>
              {item('', 'No guide', 'The usual answer')}
              {guides.map((g) => item(g.slug, g.title, g.description))}
            </Menu.RadioGroup>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
