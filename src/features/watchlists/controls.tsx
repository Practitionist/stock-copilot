'use client';
import { focusNext } from '@/components/ui/focus-next';
import { X } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { CompanySearch } from '@/components/shell/company-search';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { iconButton } from '@/components/ui/styles';
import { useRowFocus } from '@/components/ui/use-row-focus';
import { useEarlyInput } from '@/components/shell/use-early-input';
import { useHydrated } from '@/components/shell/use-hydrated';
import { unwrap, useAction } from '@/features/settings/client';
import { ErrorText } from '@/features/settings/parts';
import { addCompanyAction, createListAction, deleteListAction, removeCompanyAction, renameListAction } from './actions';

export function NewList({ primary }: { primary: boolean }) {
  const [name, setName] = useState('');
  const action = useAction();
  const hydrated = useHydrated();
  const early = useEarlyInput();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void action.run(async () => {
      const { id } = await unwrap(createListAction(name));
      setName('');
      // The button is off with nothing typed. The next thing to do is to fill the new list.
      focusNext(() => document.querySelector<HTMLElement>(`#list-${CSS.escape(id)} [role=combobox]`));
    });
  };
  return (
    <form ref={early} method="post" onSubmit={submit} className="flex flex-wrap items-end gap-2">
      <Field label="New watchlist" className="min-w-0 flex-[1_1_14rem] sm:max-w-xs"><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} /></Field>
      <Button type="submit" variant={primary ? 'primary' : 'secondary'} pending={action.pending} disabled={!hydrated || !name.trim()}>Create list</Button>
      <div className="basis-full"><ErrorText>{action.error}</ErrorText></div>
    </form>
  );
}

export function AddCompany({ listId, listName }: { listId: string; listName: string }) {
  const [round, setRound] = useState(0);
  const action = useAction();
  const box = useRef<HTMLDivElement>(null);
  return (
    <div ref={box}>
      <CompanySearch key={round} label={`Add a company to ${listName}`} placeholder="Add a company" className="max-w-md"
        onSelect={(i) => { setRound(round + 1); focusNext(() => box.current?.querySelector('input:not([type=hidden])')); void action.run(() => unwrap(addCompanyAction(listId, i.id))); }} />
      <ErrorText>{action.error}</ErrorText>
    </div>
  );
}

export function RemoveCompany({ listId, instrumentId, label }: { listId: string; instrumentId: string; label: string }) {
  const action = useAction();
  const moveOn = useRowFocus();
  return (
    <>
      <button type="button" data-removes-row className={iconButton} aria-label={label} aria-disabled={action.pending || undefined} onClick={(e) => { if (action.pending) return; moveOn(e.currentTarget); void action.run(() => unwrap(removeCompanyAction(listId, instrumentId))); }}><X aria-hidden className="size-4" /></button>
      <ErrorText>{action.error}</ErrorText>
    </>
  );
}

export function ListSettings({ listId, listName }: { listId: string; listName: string }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(listName);
  const action = useAction();
  const save = (e: FormEvent) => {
    e.preventDefault();
    void action.run(async () => { await unwrap(renameListAction(listId, name)); setOpen(false); });
  };
  return (
    <Dialog open={open} onOpenChange={setOpen} title={`Edit ${listName}`} trigger={<Button variant="quiet" size="sm" aria-label={`Rename or delete ${listName}`}>Rename or delete</Button>}>
      <form method="post" onSubmit={save} className="flex flex-col gap-3">
        <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} /></Field>
        <ErrorText>{action.error}</ErrorText>
        <div className="flex flex-wrap justify-between gap-2">
          <Button variant="danger" disabled={action.pending} onClick={() => void action.run(async () => { await unwrap(deleteListAction(listId)); setOpen(false); focusNext(() => document.querySelector('main h1')); })}>Delete list</Button>
          <span className="flex gap-2">
            <DialogClose render={<Button variant="secondary" />}>Cancel</DialogClose>
            <Button type="submit" pending={action.pending} disabled={!name.trim()}>Save name</Button>
          </span>
        </div>
      </form>
    </Dialog>
  );
}
