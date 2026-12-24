'use client';
import { X } from 'lucide-react';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { iconButton, textLink } from '@/components/ui/styles';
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
  const hydrated = useHydrated();
  const save = (e: FormEvent) => {
    e.preventDefault();
    void action.run(async () => {
      await unwrap(saveScreenAction(name, query, look));
      setName('');
      toast({ title: 'Screen saved' });
    });
  };
  return (
    <form method="post" onSubmit={save} className="flex flex-wrap items-end gap-2">
      <Field label="Save this screen as" className="min-w-0 flex-[1_1_14rem] sm:max-w-xs"><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} /></Field>
      <Button type="submit" variant="secondary" pending={action.pending} disabled={!hydrated || !name.trim()}>Save screen</Button>
      <div className="basis-full"><ErrorText>{action.error}</ErrorText></div>
    </form>
  );
}

export function SavedScreens({ screens }: { screens: SavedScreenView[] }) {
  const action = useAction();
  if (screens.length === 0) return <p className="text-sm text-ink-soft">Nothing saved yet.</p>;
  return (
    <>
      <ul>
        {screens.map((s) => (
          <li key={s.id} className="flex items-center justify-between gap-2 border-b border-rule">
            <span className="flex min-w-0 flex-wrap items-center gap-x-3"><Link href={hrefForQuery(s.query, s.look)} className={`flex min-h-11 min-w-0 items-center break-all ${textLink}`}>{s.name}</Link>{s.look.view === 'list' ? null : <span className="text-[13px] text-ink-faint">{VIEWS[s.look.view]}</span>}</span>
            <button type="button" className={iconButton} aria-label={`Delete saved screen ${s.name}`} disabled={action.pending} onClick={() => void action.run(() => unwrap(deleteScreenAction(s.id)))}><X aria-hidden className="size-4" /></button>
          </li>
        ))}
      </ul>
      <ErrorText>{action.error}</ErrorText>
    </>
  );
}
