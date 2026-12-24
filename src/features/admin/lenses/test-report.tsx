import { formatDateTime } from '@/lib/format';
import type { EvalReport } from '@/server/lenses';

/** What the last test found, including whether the model was asked anything at all. */
export function TestReport({ report }: { report: EvalReport | null }) {
  if (!report) return <p className="text-sm text-ink-soft">Not tested yet. The test checks the text against the lens rules and, when AI is set up, asks sample questions about made-up companies.</p>;
  const findings = report.findings ?? [];
  return (
    <div className="flex flex-col gap-2">
      {findings.length > 0 ? (
        <ul>{findings.map((f, i) => <li key={i} className="border-b border-rule py-2"><strong>Fail:</strong> found “{f.found}”. {f.help}</li>)}</ul>
      ) : <p><strong>Pass:</strong> the text follows the lens rules.</p>}
      {report.live ? (
        <ul>{report.live.cases.map((c) => <li key={c.question} className="border-b border-rule py-2 text-sm"><strong>{c.passed ? 'Pass' : 'Fail'}:</strong> {c.question}{c.adviceInDraft ? ' The draft contained advice wording.' : ''}</li>)}</ul>
      ) : null}
      {report.liveNote ? <p className="text-sm text-ink-soft">{report.liveNote}</p> : null}
      <p className="text-sm text-ink-soft">Last tested {formatDateTime(report.testedAt)}.</p>
    </div>
  );
}
