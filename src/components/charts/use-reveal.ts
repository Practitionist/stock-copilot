'use client';
import { useEffect, useRef, type RefObject } from 'react';

/**
 * Charts already on screen animate from CSS alone, before any script. This stops the animation of the ones below the
 * fold and starts it when their edge comes into view, once per chart. While waiting they are fully drawn, so a
 * full-page capture, a printout or a failed script never shows an empty chart.
 */
export function useReveal<T extends HTMLElement>(): RefObject<T | null> {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !('IntersectionObserver' in window) || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let first = true;
    const io = new IntersectionObserver(([entry]) => {
      if (!entry) return;
      if (entry.isIntersecting) { delete el.dataset.reveal; io.disconnect(); } else if (first) el.dataset.reveal = 'wait';
      first = false;
    }, { rootMargin: '0px' });
    io.observe(el);
    return () => { io.disconnect(); delete el.dataset.reveal; };
  }, []);
  return ref;
}
