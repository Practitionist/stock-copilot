'use client';
import { useEffect } from 'react';
import { Button } from '@/components/ui/button';

/** Paper is white, so a page in the dark theme is printed in the light one. Works for the button and for Ctrl+P. */
export function PrintButton({ label = 'Save as PDF' }: { label?: string }) {
  useEffect(() => {
    const root = document.documentElement;
    let scheme: string | null = null;
    const before = () => { if (!root.classList.contains('dark')) return; scheme = root.style.colorScheme; root.classList.remove('dark'); root.style.colorScheme = 'light'; };
    const after = () => { if (scheme === null) return; root.classList.add('dark'); root.style.colorScheme = scheme; scheme = null; };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => { window.removeEventListener('beforeprint', before); window.removeEventListener('afterprint', after); };
  }, []);
  return <Button variant="secondary" size="sm" onClick={() => window.print()}>{label}</Button>;
}
