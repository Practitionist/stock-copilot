'use client';
import { focusNext } from '@/components/ui/focus-next';
import { useRouter } from 'next/navigation';
import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input, Textarea } from '@/components/ui/input';
import { RadioGroup } from '@/components/ui/radio-group';
import { Select } from '@/components/ui/select';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { useToast } from '@/components/ui/toast';
import { useEarlyInput } from '@/components/shell/use-early-input';
import { useHydrated } from '@/components/shell/use-hydrated';
import { unwrap, useAction } from '@/features/settings/client';
import { ErrorText } from '@/features/settings/parts';
import { formatNumber } from '@/lib/format';
import { plural } from '@/lib/plural';
import type { ImportCheck } from '@/server/portfolio';
import { EMPTY_FILE, EXCEL_FILE, fileProblem } from '@/server/portfolio/csv';
import { importHint, merged, type ImportMode, type Lot } from '@/server/portfolio/merge';
import { confirmImportAction, previewImportAction } from './actions';
import { chosenId, lotsOf, needsChoice, type Choices } from './choices';
import { lotText } from './merge-choice';

const MAX_BYTES = 500_000;

/** Excel's "Unicode text" is UTF-16, which would otherwise read as rubbish. */
async function readText(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  return new TextDecoder(encoding).decode(bytes);
}

/** `change` is set when the company is already in the portfolio: what is held, and what it becomes. */
function PreviewRow({ row, choices, onChoose, change }: { row: ImportCheck['rows'][number]; choices: Choices; onChoose: (value: string) => void; change: { before: Lot; after: Lot | null; mode: ImportMode | null } | null }) {
  const id = chosenId(row, choices);
  const company = row.match ?? row.candidates.find((c) => c.id === id);
  const cell = (value: number | null, typed: string, digits: number) => (value === null ? (typed ? <span className="break-all">{typed.slice(0, 40)}</span> : 'Missing') : formatNumber(value, digits));
  return (
    <Tr>
      <Th scope="row" className="font-normal">
        <span className="font-semibold break-words">{row.rawSymbol}</span> <span className="text-[13px] text-ink-faint">line {row.line}</span>
      </Th>
      <Td label="Company">
        {row.match ? <span>{row.match.name} <span className="text-[13px] text-ink-faint">{row.match.exchange}</span></span> : needsChoice(row) ? (
          <Select aria-label={`Which company is ${row.rawSymbol} on line ${row.line}?`} value={choices[String(row.line)] ?? ''} onChange={(e) => onChoose(e.target.value)} className="min-w-0 flex-1 text-left"
            placeholder="Choose the company" options={row.candidates.map((c) => ({ value: c.id, label: `${c.name} (${c.exchange} ${c.symbol})` }))} />
        ) : 'No match'}
      </Td>
      <Td numeric label="Quantity">{cell(row.quantity, row.typed.quantity, 6)}</Td>
      <Td numeric label="Average price">{cell(row.avgCost, row.typed.avgCost, 2)}</Td>
      <Td label="Result">
        {id === null ? <span><Badge tone="warn">Left out</Badge>{row.error ? <span className="block text-[13px] text-ink-soft">{row.error}</span> : null}</span>
          : change && company ? (
            <span>
              <Badge tone={change.mode ? 'pen' : 'warn'}>{change.mode === null ? 'Choose above' : change.mode === 'add' ? 'Adds to yours' : change.mode === 'replace' ? 'Replaces yours' : 'Left as it is'}</Badge>
              <span className="tabular block text-[13px] text-ink-soft">You hold {lotText(change.before, company.currency)}</span>
              {change.after ? <span className="tabular block text-[13px]">Becomes {lotText(change.after, company.currency)}</span> : null}
            </span>
          ) : <Badge tone="up">Will import</Badge>}
      </Td>
    </Tr>
  );
}

export function ImportHoldings({ defaultName, primary }: { defaultName: string; primary: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const hydrated = useHydrated();
  const action = useAction();
  const early = useEarlyInput();
  const [name, setName] = useState(defaultName);
  const [csv, setCsv] = useState('');
  const [preview, setPreview] = useState<ImportCheck | null>(null);
  const [choices, setChoices] = useState<Choices>({});
  const [picked, setPicked] = useState<ImportMode | null>(null);
  // Starts the file box afresh after an import, so the same file can be chosen again.
  const [round, setRound] = useState(0);

  const reset = (text: string) => { setCsv(text); setPreview(null); setChoices({}); setPicked(null); action.setError(null); };
  const pickFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const refuse = (why: string) => { reset(''); action.setError(why); };
    if (file.size === 0) return refuse(EMPTY_FILE);
    if (/\.(xlsx?|ods|numbers)$/i.test(file.name)) return refuse(EXCEL_FILE);
    if (file.size > MAX_BYTES) return refuse('That file is larger than 500 KB. Export only your holdings and try again.');
    const text = await readText(file);
    const problem = fileProblem(text);
    if (problem) return refuse(problem);
    reset(text);
  };
  const check = (e: FormEvent) => {
    e.preventDefault();
    void action.run(async () => { setPreview(await unwrap(previewImportAction(name, csv))); setChoices({}); setPicked(null); });
  };
  const lots = preview ? lotsOf(preview.rows, choices) : new Map<string, Lot>();
  const held = preview?.held ?? {};
  const hint = importHint(lots, held);
  /** Null until the person has said what happens to companies they already hold. */
  const mode = hint ? picked ?? hint.mode : 'add';
  const ready = preview ? preview.rows.flatMap((r) => chosenId(r, choices) ?? []) : [];
  // Companies that stay as they are import nothing.
  const count = ready.filter((id) => mode !== 'keep' || !held[id]).length;

  const confirm = () => mode && action.run(async () => {
    const seen = Object.fromEntries([...lots.keys()].flatMap((id) => (held[id] ? [[id, held[id]]] : [])));
    const done = await unwrap(confirmImportAction(name, csv, choices, { mode, seen }));
    reset('');
    setRound(round + 1);
    focusNext(() => document.querySelector('#holdings h2'));
    toast({ title: `Imported ${plural(done.imported, 'company', 'companies')}` });
    router.push(`/portfolio?p=${done.portfolioId}`);
    // Going to the address already shown loads nothing, and leaving it can drop the action's own update. Ask outright.
    router.refresh();
  });

  return (
    <div className="flex flex-col gap-4">
      <form ref={early} method="post" onSubmit={check} className="flex max-w-xl flex-col gap-3">
        <Field label="Portfolio name" required><Input value={name} onChange={(e) => { setName(e.target.value); setPreview(null); }} maxLength={60} /></Field>
        <Field label="Holdings file (CSV)" hint="Exports from Zerodha or Groww work. So does any file with symbol, quantity and average price columns.">
          <Input key={round} type="file" accept=".csv,.tsv,.txt,text/csv" onChange={(e) => void pickFile(e)} />
        </Field>
        <Field label="Or paste the rows here"><Textarea value={csv} onChange={(e) => reset(e.target.value)} rows={4} spellCheck={false} placeholder={'symbol,quantity,average price\nTITAN,10,3150'} className="font-mono text-sm" /></Field>
        <ErrorText>{action.error}</ErrorText>
        <div><Button type="submit" variant={primary && !preview ? 'primary' : 'secondary'} pending={action.pending && !preview} disabled={!hydrated || csv.trim().length < 5 || !name.trim()}>Check the file</Button></div>
      </form>

      {preview ? (
        <>
          <p role="status" className="font-semibold">{ready.length === count ? count : `${count} new`} of {plural(preview.rows.length, 'line')} will be imported. Nothing is saved until you confirm.</p>
          {hint ? (
            <div className="max-w-2xl border-l-2 border-warn pl-3">
              <RadioGroup name="import-merge" legend={`You already hold ${plural([...lots.keys()].filter((id) => held[id]).length, 'company', 'companies')} in this file. What should happen?`} value={mode ?? ''} onValueChange={(v) => setPicked(v as ImportMode)}
                options={[{ value: 'add', label: 'Add together', description: 'For a second broker. Quantities are added up at the average price.' }, { value: 'replace', label: 'Replace', description: 'For a newer file from your only broker. The file’s numbers take over, and what you hold is dropped.' }, { value: 'keep', label: 'Leave them as they are', description: 'Only companies you do not hold yet are imported.' }]} />
              <p className="mt-1 text-sm">{hint.why}</p>
            </div>
          ) : null}
          <Table stack caption="Import preview" hideCaption>
            <THead><Tr><Th>Line</Th><Th>Company</Th><Th numeric>Quantity</Th><Th numeric>Average price</Th><Th>Result</Th></Tr></THead>
            <TBody>{preview.rows.map((row) => {
              const id = chosenId(row, choices), before = id ? held[id] : undefined;
              return <PreviewRow key={row.line} row={row} choices={choices} onChoose={(v) => setChoices({ ...choices, [String(row.line)]: v })} change={id && before ? { before, after: mode === 'add' || mode === 'replace' ? merged(before, lots.get(id)!, mode) : null, mode } : null} />;
            })}</TBody>
          </Table>
          <p className="text-sm text-ink-soft">Several lines for one company are added together. Companies you hold that are not in this file stay as they are.</p>
          <div className="flex flex-wrap gap-2">
            <Button pending={action.pending} disabled={count === 0 || mode === null || !name.trim()} onClick={() => void confirm()}>Import {plural(count, 'line')}</Button>
            <Button variant="secondary" onClick={(e) => { const form = e.currentTarget.closest('section'); reset(''); focusNext(() => form?.querySelector('input')); }}>Cancel</Button>
          </div>
          {mode === null ? <p className="text-sm">Choose above what happens to the companies you already hold.</p> : null}
        </>
      ) : null}
    </div>
  );
}
