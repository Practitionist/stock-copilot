'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Links to each part of the page. Scrolls sideways on a phone and keeps the current part in view. */
export function SectionNav({ sections }: { sections: { id: string; label: ReactNode }[] }) {
  const [active, setActive] = useState(sections[0]?.id);
  const list = useRef<HTMLUListElement>(null);
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    const seen = new Map<string, boolean>();
    // Bars fixed to the top cover the page, so a section counts once it is below them.
    const covered = (nav.current ? parseFloat(getComputedStyle(nav.current).top) || 0 : 0) + 72;
    const observer = new IntersectionObserver((entries) => {
      for (const e of entries) seen.set(e.target.id, e.isIntersecting);
      const first = sections.find((s) => seen.get(s.id));
      if (first) setActive(first.id);
    }, { rootMargin: `-${covered}px 0px -60% 0px` });
    for (const s of sections) { const el = document.getElementById(s.id); if (el) observer.observe(el); }
    return () => observer.disconnect();
  }, [sections]);
  useEffect(() => {
    const ul = list.current;
    const link = ul?.querySelector<HTMLElement>('[aria-current]');
    // Only the bar moves. scrollIntoView would also move the page.
    if (ul && link) ul.scrollTo({ left: link.offsetLeft - ul.clientWidth / 2 + link.clientWidth / 2, behavior: 'smooth' });
  }, [active]);
  return (
    <nav ref={nav} aria-label="On this page" className="sticky top-(--under-header,0px) z-20 -mx-4 border-b border-rule bg-paper sm:mx-0 short:static">
      <ul ref={list} className="relative flex gap-1 overflow-x-auto px-4 sm:px-0">
        {sections.map((s) => (
          <li key={s.id} className="shrink-0">
            <a href={`#${s.id}`} aria-current={active === s.id ? 'location' : undefined} className={cn('flex min-h-11 items-center border-b-2 border-transparent px-2 whitespace-nowrap text-ink-soft hover:text-ink focus-visible:-outline-offset-2', active === s.id && 'border-pen text-ink')}>{s.label}</a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
