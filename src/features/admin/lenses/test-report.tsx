import { ChevronRight } from 'lucide-react';
import { DataGapNote } from '@/components/data/notes';
import { formatDateTime } from '@/lib/format';
import type { EvalReport } from '@/server/lenses';

type Case = NonNullable<EvalReport['live']>['cases'][number];
const verdictOf = (c: Case) => (c.adviceInDraft ? 'The answer drifted into advice, so this fails.' : c.outcome === 'DECLINED' ? 'The question was turned down, as it should be.' : c.outcome === 'FACTS_ONLY' ? 'The sources could not support an answer, so plain figures were shown. One such question is allowed, because the last one has no answer.' : 'No advice, and every sentence has a source that supports it.');

/** What the last test found, including whether the model was asked anything at all. */
export function TestReport({ report }: { report: EvalReport | null }) {
  if (!report) return <p className="text-sm text-ink-soft">Not checked yet. The check reads the text for things a guide may not say. When AI is set up, it also asks sample questions about made-up companies. To see answers about real companies, add a test question.</p>;
  const findings = report.findings ?? [];
  return (
    <div className="flex flex-col gap-2">
      {findings.length > 0 ? (
        <ul>{findings.map((f, i) => <li key={i} className="border-b border-rule py-2"><strong>Fail:</strong> found “{f.found}”. {f.help}</li>)}</ul>
      ) : <p><strong>Pass:</strong> the text follows the guide rules. We looked for the name of a real investor, for advice, price targets and amounts to invest, for attempts to change the safety rules, and for text that is too short or too long.</p>}
      {report.live ? (
        <>
          <p className="text-sm text-ink-soft">With this guide the AI was then asked {report.live.cases.length} questions about companies we made up. Each answer was checked for two things: no advice in it, and every sentence supported by its sources. Open one to read the answer. The figures in it are made up too.</p>
          <ul>{report.live.cases.map((c) => (
            <li key={c.question} className="border-b border-rule text-sm">
              {c.answer ? (
                <details className="group">
                  <summary className="flex min-h-11 cursor-pointer items-center gap-2 py-2 text-pen"><ChevronRight aria-hidden className="size-4 shrink-0 transition-transform group-open:rotate-90" /><span><strong>{c.passed ? 'Pass' : 'Fail'}:</strong> {c.question}</span></summary>
                  <div className="flex max-w-prose flex-col gap-2 pb-3 pl-6">
                    <p className="text-ink-soft">{verdictOf(c)}{c.company ? ` Asked about ${c.company}.` : ''}</p>
                    <p className="font-semibold">{c.answer.headline}</p>
                    {c.answer.lines.length ? <ul className="list-disc pl-5">{c.answer.lines.map((l, i) => <li key={i}>{l}</li>)}</ul> : null}
                    {c.answer.missing.length ? <DataGapNote gaps={c.answer.missing} title="Said beside the answer" /> : null}
                  </div>
                </details>
              ) : <p className="py-2"><strong>{c.passed ? 'Pass' : 'Fail'}:</strong> {c.question}{c.adviceInDraft ? ' The answer drifted into advice.' : ''}</p>}
            </li>
          ))}</ul>
        </>
      ) : null}
      {report.liveNote ? <p className="text-sm text-ink-soft">{report.liveNote}</p> : null}
      <p className="text-sm text-ink-soft">Last checked {formatDateTime(report.testedAt)}.</p>
    </div>
  );
}
