import { formatDateTime } from '@/lib/format';
import type { EvalReport } from '@/server/lenses';

/** What the last test found, including whether the model was asked anything at all. */
export function TestReport({ report }: { report: EvalReport | null }) {
  if (!report) return <p className="text-sm text-ink-soft">Not checked yet. The check reads the text for things a guide may not say. When AI is set up, it also asks sample questions about made-up companies. To see answers about real companies, add a test question.</p>;
  const findings = report.findings ?? [];
  return (
    <div className="flex flex-col gap-2">
      {findings.length > 0 ? (
        <ul>{findings.map((f, i) => <li key={i} className="border-b border-rule py-2"><strong>Fail:</strong> found “{f.found}”. {f.help}</li>)}</ul>
      ) : <p><strong>Pass:</strong> the text follows the guide rules.</p>}
      {report.live ? (
        <ul>{report.live.cases.map((c) => <li key={c.question} className="border-b border-rule py-2 text-sm"><strong>{c.passed ? 'Pass' : 'Fail'}:</strong> {c.question}{c.adviceInDraft ? ' The answer drifted into advice.' : ''}</li>)}</ul>
      ) : null}
      {report.liveNote ? <p className="text-sm text-ink-soft">{report.liveNote}</p> : null}
      <p className="text-sm text-ink-soft">Last checked {formatDateTime(report.testedAt)}.</p>
    </div>
  );
}
