'use client';
import { useEffect, useRef } from 'react';

/**
 * For a button that removes the row it is in. Call the returned function with the button when it is pressed. Once the row
 * is gone, the keyboard goes to the same button of the next row, or the one before, or the box or heading of the section.
 */
export function useRowFocus(): (button: HTMLElement) => void {
  const next = useRef<HTMLElement | null>(null);
  useEffect(() => () => { if (next.current?.isConnected) next.current.focus(); }, []);
  return (button) => {
    const row = button.closest('li'), section = button.closest('section');
    const inRow = (li: Element | null | undefined) => li?.querySelector<HTMLElement>('[data-removes-row]') ?? null;
    const heading = section?.querySelector<HTMLElement>('h2') ?? null;
    if (heading) heading.tabIndex = -1;
    next.current = inRow(row?.nextElementSibling) ?? inRow(row?.previousElementSibling) ?? section?.querySelector<HTMLElement>('input:not([type=hidden])') ?? heading;
  };
}
