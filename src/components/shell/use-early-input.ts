'use client';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { useHydrated } from './use-hydrated';

type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

/** Returns a function that tells React about what the control already shows, or null when nobody has touched it. */
function replayFor(el: Control): (() => void) | null {
  if (el instanceof HTMLSelectElement) {
    const changed = [...el.options].some((o) => o.selected !== o.defaultSelected) && [...el.options].some((o) => o.defaultSelected);
    const value = el.value;
    return changed ? () => { el.value = value; el.dispatchEvent(new Event('change', { bubbles: true })); } : null;
  }
  if (el instanceof HTMLInputElement) {
    if (el.type === 'file') return el.files?.length ? () => { el.dispatchEvent(new Event('change', { bubbles: true })); } : null;
    if (el.type === 'checkbox' || el.type === 'radio') {
      const want = el.checked;
      // A click is what React listens for, so the box is turned the other way first and clicked back.
      return want !== el.defaultChecked && (want || el.type === 'checkbox') ? () => { el.checked = !want; el.click(); } : null;
    }
    if (el.type === 'hidden') return null;
  }
  const value = el.value;
  if (value === el.defaultValue) return null;
  return () => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    // React notices a change by comparing with the value it last saw. Show it a different one, then put the text back unseen.
    el.value = `${value}_`;
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
    // Said to be typing: a search box takes an input event with no kind for the browser's autofill, and drops it.
    el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
  };
}

/**
 * A page can be typed into before its script arrives. The boxes then show the text while the form's state is still
 * empty, so its button stays off. Put the returned ref on the form: once the page is ready, whatever it already holds
 * is handed to the same change handlers as if it had just been entered. Does nothing for a form opened later.
 */
export function useEarlyInput<T extends HTMLElement = HTMLFormElement>() {
  const ref = useRef<T>(null);
  const hydrated = useHydrated();
  // False only while the page sent by the server is being taken over.
  const sentByServer = useRef(!hydrated);
  const found = useRef<(() => void)[]>([]);
  // Read before anything is drawn again, which would put the empty state back into the boxes.
  useLayoutEffect(() => {
    if (!sentByServer.current || !ref.current) return;
    found.current = [...ref.current.querySelectorAll<Control>('input, textarea, select')].flatMap((el) => replayFor(el) ?? []);
  }, []);
  // Entered a moment later, once every control has finished setting itself up: a search box clears text given to it sooner.
  useEffect(() => {
    const timer = setTimeout(() => { for (const replay of found.current.splice(0)) replay(); });
    return () => clearTimeout(timer);
  }, []);
  return ref;
}
