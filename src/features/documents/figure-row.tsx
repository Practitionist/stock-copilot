'use client';
import { useId, useState, type FormEvent } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import type { FigureLine, ReportBasisView, ReportEdits, ReportFiguresView } from '@/contracts';
import { formatMoney } from '@/lib/format';
import { cn } from '@/lib/utils';
import { parseFigure } from '@/server/reports/read/numbers';

export type Change = (edit: (e: ReportEdits) => ReportEdits) => Promise<boolean>;
const LONG = { compact: true } as const;
/** As it is printed: 12.60, not 12.6. */
const PER_SHARE = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const amount = (line: Pick<FigureLine, 'perShare'>, v: number | null, currency: 'INR' | 'USD'): string => (v === null ? 'Not available' : line.perShare ? `${currency === 'INR' ? '₹' : '$'}${PER_SHARE.format(v)}` : formatMoney(v, currency, LONG));

/** One line of ours with the printed figures behind it. */
export function FigureRow({ line, accounts, spare, selected, onShow, change, busy }: { line: FigureLine; accounts: ReportBasisView; spare: ReportFiguresView['spare']; selected: boolean; onShow: () => void; change: Change; busy: boolean }) {
  const [editing, setEditing] = useState(false);
  const { basis, periods, currency } = accounts;
  const id = useId();
  const isThis = (l: { basis: string; item: string }) => l.basis === basis && l.item === line.item;
  const typed = line.parts.some((p) => p.cells.some((c) => c.typed));
  const leave = (out: boolean) => change((e) => ({ ...e, leftOut: [...e.leftOut.filter((l) => !isThis(l)), ...(out ? [{ basis, item: line.item }] : [])] }));
  return (
    <li className={cn('border-l-4 py-2 pl-3', selected ? 'border-pen bg-pen-wash/60' : 'border-transparent')} data-line={line.item}>
      <button type="button" onClick={onShow} aria-pressed={selected} aria-describedby={`${id}-from`} className="block w-full rounded-sm text-left">
        <span className="flex flex-wrap items-center gap-2">
          <span className={cn('font-semibold', line.leftOut && 'line-through')}>{line.label}</span>
          {line.by === 'AI' ? <Badge tone="warn">Suggested by AI, check it</Badge> : null}
          {typed || line.by === 'PERSON' ? <Badge tone="pen">Changed by you</Badge> : null}
          {line.leftOut ? <Badge>Left out</Badge> : null}
        </span>
        <span className="mt-0.5 grid gap-x-3 text-sm" style={{ gridTemplateColumns: `repeat(${periods.length}, minmax(0, 1fr))` }}>
          {periods.map((p, i) => (
            <span key={p.end} className="min-w-0">
              <span className="block text-[13px] text-ink-faint">{p.label}{p.restated ? ', restated' : ''}</span>
              <span className={cn('tabular block break-words', line.values[i] === null && 'text-ink-faint')}>{line.leftOut ? 'Left out' : amount(line, line.values[i], currency)}</span>
            </span>
          ))}
        </span>
      </button>
      <p id={`${id}-from`} className="mt-1 text-[13px] break-words text-ink-soft">
        {line.parts.map((p, i) => (
          <span key={p.rowId}>{i ? (p.sign < 0 ? ' minus ' : ' plus ') : p.sign < 0 ? 'Minus ' : ''}“{p.label || 'Row without a name'}” <span className="tabular">{p.cells.map((c) => c.text ?? 'nothing printed').join(' | ')}</span></span>
        ))}
      </p>
      <div className="-ml-3 flex flex-wrap">
        <Button variant="quiet" size="sm" onClick={() => { setEditing(!editing); onShow(); }} aria-expanded={editing} aria-label={`Change ${line.label}`}>{editing ? 'Close' : 'Change'}</Button>
        <Button variant="quiet" size="sm" disabled={busy} onClick={() => leave(!line.leftOut)} aria-label={`${line.leftOut ? 'Use' : 'Leave out'} ${line.label}`}>{line.leftOut ? 'Use it' : 'Leave out'}</Button>
      </div>
      {editing ? <EditLine line={line} accounts={accounts} spare={spare} busy={busy} change={change} onDone={() => setEditing(false)} /> : null}
    </li>
  );
}

function EditLine({ line, accounts, spare, busy, change, onDone }: { line: FigureLine; accounts: ReportBasisView; spare: ReportFiguresView['spare']; busy: boolean; change: Change; onDone: () => void }) {
  const { basis, periods } = accounts;
  const keyOf = (p: number, c: number) => `${p}:${c}`;
  const [texts, setTexts] = useState<Record<string, string>>(() => Object.fromEntries(line.parts.flatMap((p, i) => p.cells.map((c, j) => [keyOf(i, j), c.text ?? '']))));
  const [row, setRow] = useState('');
  const wrong = (k: string, was: string | null) => (texts[k] !== (was ?? '') && parseFigure(texts[k]) === null ? 'Type the figure as it is printed, such as 1,23,456 or (1,234).' : null);
  const bad = !row && line.parts.some((p, i) => p.cells.some((c, j) => wrong(keyOf(i, j), c.text)));
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (bad) return;
    const ok = await change((edits) => {
      if (row) return { ...edits, rows: [...edits.rows.filter((r) => r.basis !== basis || r.item !== line.item), { basis, item: line.item, rowId: row }], leftOut: edits.leftOut.filter((l) => l.basis !== basis || l.item !== line.item) };
      const cells = { ...edits.cells };
      line.parts.forEach((p, i) => p.cells.forEach((c, j) => { if (texts[keyOf(i, j)] !== (c.text ?? '')) cells[`${p.rowId}:${c.column}`] = texts[keyOf(i, j)].trim(); }));
      return { ...edits, cells };
    });
    if (ok) onDone();
  };
  return (
    <form onSubmit={save} noValidate className="mt-1 mb-2 space-y-3 rounded-md border border-rule bg-surface p-3">
      {line.parts.map((p, i) => (
        <fieldset key={p.rowId} disabled={row !== ''} className="min-w-0">
          <legend className="text-sm font-semibold break-words">{p.label || 'Row without a name'}</legend>
          <div className="mt-1 grid gap-3 sm:grid-cols-2">
            {p.cells.map((c, j) => (c.column === null ? null : <Field key={periods[j].end} label={`${periods[j].label}, as printed`} error={wrong(keyOf(i, j), c.text)}><Input inputMode="text" autoComplete="off" maxLength={30} value={texts[keyOf(i, j)]} onChange={(e) => setTexts({ ...texts, [keyOf(i, j)]: e.target.value })} className="tabular" /></Field>))}
          </div>
        </fieldset>
      ))}
      {spare.length ? <Field label="Or take another row" optional hint="Rows of the same accounts that nothing uses yet"><Select value={row} onChange={(e) => setRow(e.target.value)} placeholder="Keep this row" options={spare.map((s) => ({ value: s.rowId, label: `${s.label.slice(0, 70)}: ${s.texts.map((t) => t ?? 'none').join(' | ')}` }))} /></Field> : null}
      <div className="flex gap-2"><Button type="submit" size="sm" pending={busy} disabled={bad}>Save</Button><Button variant="quiet" size="sm" onClick={onDone}>Cancel</Button></div>
    </form>
  );
}
