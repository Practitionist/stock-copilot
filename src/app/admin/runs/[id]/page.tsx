import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PageHeader } from '@/components/shell/page-header';
import { textLink } from '@/components/ui/styles';
import { formatMicroUsd } from '@/features/admin/money';
import { Section } from '@/features/settings/parts';
import { formatDateTime, formatNumber } from '@/lib/format';
import { getRun } from '@/server/admin';
import { requireUser } from '@/server/auth/session';
import { AppError } from '@/server/lib/errors';

export const metadata: Metadata = { title: 'AI run' };
const words = (s: string) => s.toLowerCase().replace(/_/g, ' ');

function Pairs({ values }: { values: [string, string][] }) {
  return <dl>{values.map(([k, v]) => <div key={k} className="flex justify-between gap-4 border-b border-rule py-1.5"><dt className="text-ink-soft">{k}</dt><dd className="tabular min-w-0 text-right break-all">{v}</dd></div>)}</dl>;
}

export default async function RunPage({ params }: { params: Promise<{ id: string }> }) {
  await requireUser(['staff_engineer']);
  const { id } = await params;
  const { run } = await getRun(id).catch((e: unknown) => { if (e instanceof AppError && e.code === 'NOT_FOUND') return notFound(); throw e; });
  const counts = (o: Record<string, number | boolean>): [string, string][] => Object.entries(o).map(([k, v]) => [k, String(v)]);
  return (
    <>
      <PageHeader title={`Run: ${words(run.kind)}`} description={<>The question, the answer and the person are not shown. <Link href="/admin/runs" className={textLink}>All runs</Link></>} />
      <Section title="Summary">
        <Pairs values={[
          ['Status', words(run.status)], ['Failed', run.failed ? 'Yes. Search the logs for the request id.' : 'No'], ['Request id', run.requestId ?? 'Not recorded'], ['Company', run.instrumentId ?? 'None'],
          ['Model', run.modelId ?? 'None'], ['Prompts', Array.isArray(run.promptRefs) ? run.promptRefs.map((p) => { const r = p as { id?: string; version?: string }; return `${r.id?.replace(/^lens:/, 'guide:')} ${r.version}`; }).join(', ') : ''],
          ['Started', formatDateTime(run.createdAt)], ['Took', run.latencyMs === null ? 'Not finished' : `${formatNumber(run.latencyMs / 1000, 1)} seconds`],
          ['Tokens in / out', `${formatNumber(run.inputTokens, 0)} / ${formatNumber(run.outputTokens, 0)}`], ['Cost', formatMicroUsd(run.costMicroUsd)],
        ]} />
      </Section>
      <Section title="Validation">{counts(run.validation).length ? <Pairs values={counts(run.validation)} /> : <p className="text-ink-soft">No validation figures.</p>}</Section>
      <Section title="Evidence">{counts(run.evidence).length ? <Pairs values={counts(run.evidence)} /> : <p className="text-ink-soft">No evidence figures.</p>}</Section>
      <Section title="Steps">
        {run.steps.length === 0 ? <p className="text-ink-soft">No steps recorded.</p> : (
          <ol>{run.steps.map((s) => <li key={s.id} className="border-b border-rule py-1.5 text-sm">{s.ordinal}. {s.type} · {s.name}{s.durationMs === null ? '' : ` · ${formatNumber(s.durationMs, 0)} ms`}{s.failed ? ' · failed' : ''}</li>)}</ol>
        )}
      </Section>
    </>
  );
}
