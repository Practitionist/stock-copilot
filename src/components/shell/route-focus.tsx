'use client';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';

/** Kept outside React, because moving between two layouts mounts this again. */
let shown: string | null = null;
const WAIT_MS = 15_000;
const lost = () => document.activeElement === null || document.activeElement === document.body;

/**
 * After a link or a saved form opens another page, the control that had the keyboard is gone. This moves the
 * keyboard to the new page's heading, unless something on the page already took it.
 */
export function RouteFocus() {
  const path = usePathname();
  useEffect(() => {
    const before = shown;
    shown = path;
    if (before === null || before === path) return;
    const done = () => {
      if (!lost()) return true;
      const heading = document.querySelector<HTMLElement>('main h1');
      if (!heading) return false;
      heading.tabIndex = -1;
      heading.style.outline = 'none';
      heading.focus({ preventScroll: true });
      return true;
    };
    if (done()) return;
    // The page is still loading, so the heading comes later.
    const observer = new MutationObserver(() => { if (done()) observer.disconnect(); });
    observer.observe(document.body, { childList: true, subtree: true });
    const timer = setTimeout(() => observer.disconnect(), WAIT_MS);
    return () => { observer.disconnect(); clearTimeout(timer); };
  }, [path]);
  return null;
}
