/**
 * After an action, the control that had the keyboard is often gone or switched off, and the browser drops the keyboard
 * at the top of the page. Call this as the action is taken: when the keyboard is lost, it goes to what `find` returns,
 * waiting for the page to catch up. Nothing happens while the keyboard is somewhere, or once the person has moved on.
 */
export function focusNext(find: () => Element | null | undefined, waitMs = 15_000): void {
  let frame = 0;
  const stop = () => {
    observer.disconnect(); cancelAnimationFrame(frame); clearTimeout(timer);
    for (const type of MOVED) removeEventListener(type, stop, true);
  };
  const move = () => {
    frame = 0;
    const active = document.activeElement;
    // A dialog that loses the control with the keyboard takes it itself, which leaves a person just as lost.
    const dialog = active?.matches('[role=dialog]') ? active : null;
    if (active && active !== document.body && !dialog && !active.matches(':disabled')) return;
    const target = find() as HTMLElement | null | undefined;
    if (!target || target.matches(':disabled') || (dialog && !dialog.contains(target))) return;
    if (!target.matches('a[href], button, input, select, textarea, [tabindex]')) target.tabIndex = -1;
    target.focus();
    stop();
  };
  // A frame later, so a closing dialog has handed the keyboard back first.
  const later = () => { frame ||= requestAnimationFrame(move); };
  const observer = new MutationObserver(later);
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
  const timer = setTimeout(stop, waitMs);
  for (const type of MOVED) addEventListener(type, stop, true);
  later();
}
const MOVED = ['keydown', 'pointerdown'] as const;
