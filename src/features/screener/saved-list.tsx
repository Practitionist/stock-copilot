'use client';
import { X } from 'lucide-react';
import Link from 'next/link';
import { useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { iconButton, textLink } from '@/components/ui/styles';
import { useRowFocus } from '@/components/ui/use-row-focus';
import { useToast } from '@/components/ui/toast';
import { useHydrated } from '@/components/shell/use-hydrated';
import type { ScreenQuery } from '@/contracts';
import { unwrap, useAction } from '@/features/settings/client';
import { ErrorText } from '@/features/settings/parts';
import { deleteScreenAction, saveScreenAction } from './actions';
import { VIEWS, type Look } from './look';
import type { SavedScreenView } from './saved';
import { hrefForQuery } from './url';

export function SaveScreen({ query, look }: { query: ScreenQuery; look: Look }) {
  const [name, setName] = useState('');
  const toast = useToast();
  const action = useAction();
  const box = useRef<HTMLInputElement>(null);
  const hydrated = useHydrated();
  const save = (e: FormEvent) => {
    e.preventDefault();
    void action.run(async () => {
      await unwrap(saveScreenAction(name, query, look));
      setName('');
      // The emptied box switches its button off, which would drop the keyboard.
      box.current?.focus();
      toast({ title: 'Screen saved' });
    });
  };
  return (
    <form method="post" onSubmit={save} className="flex flex-wrap items-end gap-2">
      <Field label="Save this screen as" className="min-w-0 flex-[1_1_14rem] sm:max-w-xs"><Input ref={box} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} /></Field>
      <Button type="submit" variant="secondary" pending={action.pending} disabled={!hydrated || !name.trim()}>Save screen</Button>
      <div className="basis-full"><ErrorText>{action.error}</ErrorText></div>
    </form>
  );
}

function SavedRow({ screen: s }: { screen: SavedScreenView }) {
  const action = useAction();
  const toast = useToast();
  const moveOn = useRowFocus();
  const remove = () => action.run(async () => {
    await unwrap(deleteScreenAction(s.id));
    // The row is gone by the time Undo is pressed, so the message does the work itself.
    toast({
      title: `${s.name} deleted`,
      action: { label: 'Undo', onClick: () => void unwrap(saveScreenAction(s.name, s.query, s.look)).then(() => toast({ title: `${s.name} is back` }), (e: Error) => toast({ title: 'Not put back', description: e.message, tone: 'error' })) },
    });
  });
  return (
    <li className="border-b border-rule">
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 flex-wrap items-center gap-x-3"><Link href={hrefForQuery(s.query, s.look)} className={`flex min-h-11 min-w-0 items-center break-all ${textLink}`}>{s.name}</Link>{s.look.view === 'list' ? null : <span className="text-[13px] text-ink-faint">{VIEWS[s.look.view]}</span>}</span>
        <button type="button" data-removes-row className={iconButton} aria-label={`Delete saved screen ${s.name}`} aria-disabled={action.pending || undefined} onClick={(e) => { if (action.pending) return; moveOn(e.currentTarget); void remove(); }}><X aria-hidden className="size-4" /></button>
      </div>
      <ErrorText>{action.error}</ErrorText>
    </li>
  );
}
export function SavedScreens({ screens }: { screens: SavedScreenView[] }) {
  if (screens.length === 0) return <p className="text-sm text-ink-soft">Nothing saved yet.</p>;
  return <ul>{screens.map((s) => <SavedRow key={s.id} screen={s} />)}</ul>;
}
