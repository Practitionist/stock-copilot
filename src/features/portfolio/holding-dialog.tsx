'use client';
import { focusNext } from '@/components/ui/focus-next';
import { useState, type FormEvent, type ReactElement } from 'react';
import { CompanySearch } from '@/components/shell/company-search';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import type { InstrumentRef } from '@/contracts';
import { unwrap, useAction } from '@/features/settings/client';
import { ErrorText } from '@/features/settings/parts';
import { amountProblem, parseAmount } from '@/server/portfolio/csv';
import type { Lot, MergeMode } from '@/server/portfolio/merge';
import { removeHoldingAction, setHoldingAction } from './actions';
import { MergeChoice } from './merge-choice';

interface Existing { id: string; instrument: InstrumentRef; quantity: number; avgCost: number }

/** Adds a holding, or edits and removes one when `holding` is given. */
export function HoldingDialog({ portfolioId, holding, trigger }: { portfolioId: string; holding?: Existing; trigger: ReactElement }) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<InstrumentRef | null>(null);
  const [quantity, setQuantity] = useState('');
  const [avgCost, setAvgCost] = useState('');
  const [wrong, setWrong] = useState<{ quantity: string | null; avgCost: string | null }>({ quantity: null, avgCost: null });
  /** Set once we learn the company is already in the portfolio, until the person has chosen what to do. */
  const [held, setHeld] = useState<Lot | null>(null);
  const [mode, setMode] = useState<MergeMode | null>(null);
  const action = useAction();
  const toast = useToast();
  const instrument = holding?.instrument ?? picked;

  const start = () => { setHeld(null); setMode(null); setWrong({ quantity: null, avgCost: null }); action.setError(null); };
  const change = (next: boolean) => {
    setOpen(next);
    start();
    if (next) { setPicked(null); setQuantity(holding ? String(holding.quantity) : ''); setAvgCost(holding ? String(holding.avgCost) : ''); }
  };
  const typed: Lot | null = ((q, c) => (q !== null && c !== null ? { quantity: q, avgCost: c } : null))(parseAmount(quantity), parseAmount(avgCost));
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!instrument) return action.setError('Choose a company first.');
    const problems = { quantity: amountProblem('quantity', quantity.trim(), false), avgCost: amountProblem('average price', avgCost.trim(), true) };
    setWrong(problems);
    if (problems.quantity || problems.avgCost || !typed) return;
    // One choice counts a purchase twice when it is wrong, the other drops one, so neither is made for the person.
    if (held && !mode) return action.setError('Choose what should happen first: add together, or replace.');
    void action.run(async () => {
      const result = await unwrap(setHoldingAction(portfolioId, { instrumentId: instrument.id, ...typed }, holding ? { ifHeld: 'replace' } : held && mode ? { ifHeld: mode, seen: held } : { ifHeld: 'ask' }));
      if (!result.saved) return setHeld(result.held);
      setOpen(false);
      // The button that opened this is gone when the first holding replaces the empty screen.
      focusNext(() => document.querySelector('#holdings h2'));
      toast({ title: holding ? `${instrument.name} updated` : held ? `${instrument.name} ${mode === 'add' ? 'added to' : 'replaced'}` : `${instrument.name} added` });
    });
  };
  const remove = (row: Existing) => action.run(async () => {
    const was = await unwrap(removeHoldingAction(portfolioId, row.id));
    setOpen(false);
    focusNext(() => document.querySelector('main h1'));
    // The row and this dialog are gone by the time Undo is pressed, so the message does the work itself.
    toast({
      title: `${row.instrument.name} removed`,
      action: { label: 'Undo', onClick: () => void unwrap(setHoldingAction(portfolioId, was, { ifHeld: 'ask' })).then(
        (r) => toast(r.saved ? { title: `${row.instrument.name} is back` } : { title: 'Not put back', description: 'You have added this company again since.', tone: 'error' }),
        (e: Error) => toast({ title: 'Not put back', description: e.message, tone: 'error' })) },
    });
  });
  const currency = instrument ? (instrument.currency === 'INR' ? ' (₹)' : ' ($)') : '';
  return (
    <Dialog open={open} onOpenChange={change} trigger={trigger} title={holding ? `Edit ${holding.instrument.name}` : 'Add a holding'}>
      <form method="post" onSubmit={save} noValidate className="flex flex-col gap-3">
        {holding ? null : (
          <div>
            <CompanySearch label="Company" hideLabel={false} onSelect={(i) => { setPicked(i); start(); }} />
            {picked ? <p className="mt-1 text-sm">Chosen: <strong>{picked.name}</strong> ({picked.exchange} {picked.symbol})</p> : null}
          </div>
        )}
        <Field label="Quantity" error={wrong.quantity} required><Input inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} className="tabular" /></Field>
        <Field label={`Average buy price${currency}`} hint="Per share." error={wrong.avgCost} required><Input inputMode="decimal" value={avgCost} onChange={(e) => setAvgCost(e.target.value)} className="tabular" /></Field>
        {held && typed && instrument ? <MergeChoice held={held} lot={typed} currency={instrument.currency} name={instrument.name} mode={mode} onMode={setMode} /> : null}
        <ErrorText>{action.error}</ErrorText>
        <div className="flex flex-wrap justify-between gap-2">
          {holding ? <Button variant="danger" disabled={action.pending} onClick={() => void remove(holding)}>Remove</Button> : <span />}
          <span className="flex gap-2">
            <DialogClose render={<Button variant="secondary" />}>Cancel</DialogClose>
            <Button type="submit" pending={action.pending} disabled={!quantity.trim() || !avgCost.trim()}>Save</Button>
          </span>
        </div>
      </form>
    </Dialog>
  );
}
