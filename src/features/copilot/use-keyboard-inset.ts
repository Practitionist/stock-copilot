'use client';
import { useEffect, useState } from 'react';

/** Height of the on-screen keyboard in pixels, so a bar fixed to the bottom can sit above it. */
export function useKeyboardInset(): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    // Browser toolbars also change the height by a little; only a keyboard takes this much. Pinch zoom is ignored.
    const update = () => { const hidden = window.innerHeight - view.height - view.offsetTop; setInset(view.scale === 1 && hidden > 120 ? Math.round(hidden) : 0); };
    update();
    view.addEventListener('resize', update);
    view.addEventListener('scroll', update);
    return () => { view.removeEventListener('resize', update); view.removeEventListener('scroll', update); };
  }, []);
  return inset;
}
