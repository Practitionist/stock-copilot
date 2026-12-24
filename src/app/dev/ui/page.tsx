import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AiDisclosure, DataGapNote, EmptyState } from '@/components/data/notes';
import { AsOf } from '@/components/data/as-of';
import { CitationMark, SourceChip } from '@/components/data/citation-mark';
import { MetricTable } from '@/components/data/metric-table';
import { MetricValue } from '@/components/data/metric-value';
import { Money, Percent, Ratio } from '@/components/data/numbers';
import { PriceChart } from '@/components/data/price-chart';
import { RedFlagList } from '@/components/data/red-flag-list';
import { Sparkline } from '@/components/data/sparkline';
import { StatusMark } from '@/components/data/status-mark';
import { TrendChart } from '@/components/data/trend-chart';
import { PlanColumns } from '@/components/public/plan-columns';
import { EXAMPLE_CITATIONS, EXAMPLE_MARGINS } from '@/components/public/example-data';
import { ThemeToggle } from '@/components/shell/theme-toggle';
import { Badge } from '@/components/ui/badge';
import { Button, LinkButton } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field } from '@/components/ui/field';
import { Input, Textarea } from '@/components/ui/input';
import { Pagination } from '@/components/ui/pagination';
import { RadioGroup } from '@/components/ui/radio-group';
import { Select } from '@/components/ui/select';
import { SkeletonText } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { AI_DISCLOSURE } from '@/server/policy';
import { ClientDemos } from './client-demos';
import { BARS, FLAGS, PLANS, SERIES } from './demo-data';

export const metadata: Metadata = { title: 'Components', robots: { index: false } };

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="border-t border-rule py-6"><h2 className="mb-4 text-2xl">{title}</h2><div className="flex min-w-0 flex-col gap-4">{children}</div></section>;
}

export default function ComponentsPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  const roe = SERIES[2]!;
  return (
    <main id="main" className="isolate mx-auto max-w-4xl px-4 py-8">
      <div className="flex items-center justify-between"><h1 className="text-3xl">Components</h1><ThemeToggle /></div>
      <p className="mb-6 text-ink-soft">Development only. All figures here are made up.</p>
      <Block title="Buttons">
        <div className="flex flex-wrap gap-3">
          <Button>Primary</Button><Button variant="secondary">Secondary</Button><Button variant="quiet">Quiet</Button><Button variant="danger">Delete</Button>
          <Button pending>Saving</Button><Button disabled>Disabled</Button><Button size="sm" variant="secondary">Small</Button><LinkButton href="/" variant="secondary">Link button</LinkButton>
        </div>
      </Block>
      <Block title="Form controls">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" hint="As on your account."><Input name="name" placeholder="Your name" /></Field>
          <Field label="Email" error="Type a full email address." required><Input type="email" name="email" defaultValue="someone@" /></Field>
          <Field label="Sector"><Select name="sector" placeholder="All sectors" options={[{ value: 'textiles', label: 'Textiles' }, { value: 'banks', label: 'Banks' }]} /></Field>
          <Field label="Why did you buy?" optional><Textarea name="why" rows={3} /></Field>
        </div>
        <Checkbox name="c" label="Include my portfolio" description="Holdings are sent to the AI only for this question." />
        <RadioGroup name="depth" legend="Answer depth" defaultValue="quick" options={[{ value: 'quick', label: 'Quick answer' }, { value: 'deep', label: 'Full report', description: 'Takes a few minutes.' }]} />
        <Switch name="digest" label="Weekly digest" description="Email is not switched on yet." />
      </Block>
      <Block title="Overlays, tabs, search"><ClientDemos /></Block>
      <Block title="Table, badges, loading, pages">
        <Table stack caption="Holdings">
          <THead><Tr><Th>Company</Th><Th numeric>Value</Th><Th numeric>Gain</Th><Th>Thesis</Th></Tr></THead>
          <TBody>
            <Tr><Th scope="row">Example Textiles</Th><Td numeric label="Value"><Money value={1234567} /></Td><Td numeric label="Gain"><Percent value={-4.2} tone /></Td><Td label="Thesis"><StatusMark status="BROKEN" /></Td></Tr>
            <Tr><Th scope="row">Sample Bank</Th><Td numeric label="Value"><Money value={null} reason="No price source for this company yet." /></Td><Td numeric label="Gain"><Percent value={11.3} tone /></Td><Td label="Thesis"><StatusMark status="INTACT" /></Td></Tr>
          </TBody>
        </Table>
        <div className="flex flex-wrap gap-2"><Badge>Neutral</Badge><Badge tone="pen">Example</Badge><Badge tone="up">Fixed</Badge><Badge tone="warn">Watch</Badge><Badge tone="down">Serious</Badge></div>
        <SkeletonText />
        <Pagination page={2} pageCount={5} hrefFor={(p) => `/dev/ui?page=${p}`} />
      </Block>
      <Block title="Numbers and sources">
        <p className="flex flex-wrap items-center gap-4">
          <Money value={12_34_567} /> <Money value={45_67_80_00_000} compact /> <Money value={3_450_000_000} currency="USD" compact /> <Percent value={23.4} signed /> <Ratio value={1.82} />
          <MetricValue point={roe.latest} definition={roe.definition} showAsOf /> <MetricValue point={null} definition={roe.definition} />
        </p>
        <p>Margin fell to 11.8%<CitationMark citation={EXAMPLE_CITATIONS[0]!} n={1} /> as yarn cost more.<CitationMark citation={EXAMPLE_CITATIONS[1]!} n={2} /></p>
        <div className="flex flex-wrap gap-3"><SourceChip citations={EXAMPLE_CITATIONS[1]!} /><SourceChip citations={EXAMPLE_CITATIONS} /></div>
        <AsOf date="2026-03-31" source="Made-up filing" />
        <div className="flex flex-wrap gap-4">{(['INTACT', 'WATCH', 'BROKEN', 'NO_DATA', 'UNCHECKED', 'DRAFT', 'ARCHIVED'] as const).map((s) => <StatusMark key={s} status={s} />)}</div>
        <p className="flex items-center gap-3">Trend <Sparkline values={EXAMPLE_MARGINS.map((p) => p.value)} unit="percent" label="Operating margin" /></p>
      </Block>
      <Block title="Metric table"><MetricTable caption="Key figures" periodType="ANNUAL" series={SERIES} /></Block>
      <Block title="Charts">
        <TrendChart title="Operating margin" unit="percent" points={EXAMPLE_MARGINS} />
        <PriceChart label="Example Textiles share price" bars={BARS} />
      </Block>
      <Block title="Flags and notes">
        <RedFlagList flags={FLAGS} />
        <RedFlagList flags={[]} />
        <DataGapNote gaps={['No shareholding data.', 'No filing for Mar 2021.']} />
        <EmptyState title="No theses yet" headingLevel={3} action={<Button>Write your first thesis</Button>}>A thesis is why you own a company, written so it can be checked.</EmptyState>
        <AiDisclosure text={AI_DISCLOSURE} />
      </Block>
      <Block title="Plan columns (made-up amounts)"><PlanColumns plans={PLANS} canSell={false} signedIn={false} /></Block>
    </main>
  );
}
