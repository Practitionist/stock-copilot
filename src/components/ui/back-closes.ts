import { useEffect, type RefObject } from 'react';

/*
 * On a phone, Back closes what lies over the page before it leaves the page. An open panel has a history entry of its own.
 * One that is closed with its own button leaves that entry behind, because going back by script could cancel a page change
 * that has just begun. Such an entry is passed over when Back reaches it.
 */
const KEY = 'panels';
interface Panel { close: () => void }
const open: Panel[] = [];
let leftBehind = false, listening = false;
const depth = (): number => Number((window.history.state as Record<string, unknown> | null)?.[KEY] ?? 0);

function onBack() {
  const at = depth();
  if (open.length > at) { while (open.length > at) open.pop()!.close(); return; }
  const over = at > open.length || leftBehind;
  leftBehind = false;
  if (over) window.history.back();
}

/** For a component that is there only while its panel is open. */
export function useBackCloses(actions: RefObject<Panel | null>): void {
  useEffect(() => {
    if (!window.matchMedia('(max-width: 639px), (pointer: coarse)').matches) return;
    if (!listening) { window.addEventListener('popstate', onBack); listening = true; }
    const panel: Panel = { close: () => actions.current?.close() };
    open.push(panel);
    leftBehind = false;
    if (depth() < open.length) window.history.pushState({ [KEY]: open.length }, '');
    return () => {
      const i = open.indexOf(panel);
      if (i >= 0) open.splice(i, 1);
      leftBehind = depth() > open.length;
    };
  }, [actions]);
}
