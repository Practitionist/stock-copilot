import { cn } from '@/lib/utils';
import { layoutQuote } from './quote-layout';

const MARK = 'box-decoration-clone bg-marker px-0.5 text-on-marker';

/** A filing passage with its tables laid out as tables. Every word is the filing's own; only the layout and the highlighter are ours. */
export function QuoteText({ quote, marks = [] }: { quote: string; marks?: readonly string[] }) {
  return layoutQuote(quote, marks).map((block, i) => {
    if (block.kind === 'text') return <p key={i} className="not-first:mt-1">{block.segments.map((s, j) => (s.marked ? <mark key={j} className={MARK}>{s.text}</mark> : s.text))}</p>;
    return (
      <div key={i} tabIndex={0} role="group" aria-label="Table from the filing" className="my-1 overflow-x-auto">
        <table className="tabular w-full text-sm">
          {block.head ? <thead><tr className="border-b border-rule-strong">{block.head.map((h, j) => (h ? <th key={j} scope="col" className={cn('py-1 font-semibold', j === 0 ? 'text-left' : 'pl-3 text-right')}>{h}</th> : <td key={j} />))}</tr></thead> : null}
          <tbody>
            {block.rows.map((r, k) => (
              <tr key={k} className={cn('border-b border-rule', r.marked && 'bg-marker text-on-marker')}>
                {r.cells.map((c, j) => (j === 0 ? <th key={j} scope="row" className="py-1 pr-2 text-left font-normal">{c}</th> : <td key={j} className="py-1 pl-3 text-right">{c}</td>))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  });
}
