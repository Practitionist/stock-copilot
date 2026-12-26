'use client';
import { focusNext } from '@/components/ui/focus-next';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { unwrap, useAction } from '@/features/settings/client';
import { ErrorText } from '@/features/settings/parts';
import { createPortfolioAction, deletePortfolioAction, renamePortfolioAction } from './actions';

export function NewPortfolio() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const action = useAction();
  const create = (e: FormEvent) => {
    e.preventDefault();
    void action.run(async () => {
      const made = await unwrap(createPortfolioAction(name));
      setOpen(false); setName('');
      router.push(`/portfolio?p=${made.id}`);
    });
  };
  return (
    <Dialog open={open} onOpenChange={setOpen} title="New portfolio" trigger={<Button variant="secondary" size="sm">New portfolio</Button>}>
      <form method="post" onSubmit={create} className="flex flex-col gap-3">
        <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} /></Field>
        <ErrorText>{action.error}</ErrorText>
        <div className="flex justify-end gap-2">
          <DialogClose render={<Button variant="secondary" />}>Cancel</DialogClose>
          <Button type="submit" pending={action.pending} disabled={!name.trim()}>Create</Button>
        </div>
      </form>
    </Dialog>
  );
}

export function EditPortfolio({ id, name: current }: { id: string; name: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(current);
  const [sure, setSure] = useState(false);
  const action = useAction();
  const save = (e: FormEvent) => {
    e.preventDefault();
    void action.run(async () => { await unwrap(renamePortfolioAction(id, name)); setOpen(false); });
  };
  const remove = () => action.run(async () => {
    await unwrap(deletePortfolioAction(id));
    setOpen(false);
    router.push('/portfolio');
    focusNext(() => document.querySelector('main h1'));
  });
  return (
    <Dialog open={open} onOpenChange={(v) => { setOpen(v); setSure(false); setName(current); }} title={`Edit ${current}`} trigger={<Button variant="quiet" size="sm">Rename or delete</Button>}>
      <form method="post" onSubmit={save} className="flex flex-col gap-3">
        <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} /></Field>
        <ErrorText>{action.error}</ErrorText>
        <div className="flex justify-end gap-2">
          <DialogClose render={<Button variant="secondary" />}>Cancel</DialogClose>
          <Button type="submit" pending={action.pending} disabled={!name.trim()}>Save name</Button>
        </div>
        <div className="border-t border-rule pt-3">
          {sure ? (
            <>
              <p className="mb-2 text-sm">This deletes the portfolio and its holdings. Theses you wrote stay.</p>
              <Button variant="danger" pending={action.pending} onClick={() => void remove()}>Yes, delete {current}</Button>
            </>
          ) : <Button variant="danger" onClick={() => setSure(true)}>Delete portfolio</Button>}
        </div>
      </form>
    </Dialog>
  );
}
