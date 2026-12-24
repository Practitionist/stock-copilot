import { EmptyState } from '@/components/data/notes';
import { Badge } from '@/components/ui/badge';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import type { UsageRow } from '@/contracts';
import { formatDate, formatDateTime, formatMinor, formatNumber } from '@/lib/format';
import type { PaymentView } from '@/server/billing/catalogue';

const UNIT = { QUICK: 'quick', DEEP: 'full report' } as const;

export function UsageHistory({ rows }: { rows: UsageRow[] }) {
  if (rows.length === 0) return <EmptyState title="Nothing used yet" headingLevel={3}>Each answer you ask for is listed here.</EmptyState>;
  return (
    <Table stack caption="Usage, newest first" hideCaption>
      <THead><Tr><Th>What</Th><Th>When</Th><Th numeric>Change</Th></Tr></THead>
      <TBody>
        {rows.map((r) => (
          <Tr key={r.id}>
            <Th scope="row" className="font-normal">{r.description}</Th>
            <Td label="When">{formatDateTime(r.createdAt)}</Td>
            <Td numeric label="Change">{r.delta > 0 ? '+' : '\u2212'}{formatNumber(Math.abs(r.delta), 0)} {UNIT[r.unit]}</Td>
          </Tr>
        ))}
      </TBody>
    </Table>
  );
}

const STATUS: Record<string, { word: string; tone: 'neutral' | 'up' | 'warn' | 'down' }> = {
  CREATED: { word: 'Not confirmed', tone: 'warn' }, CAPTURED: { word: 'Paid', tone: 'up' },
  FAILED: { word: 'Failed', tone: 'down' }, REFUNDED: { word: 'Refunded', tone: 'neutral' },
  HELD: { word: 'Received, being checked', tone: 'warn' },
};

export function Payments({ payments, names }: { payments: PaymentView[]; names: Record<string, string> }) {
  if (payments.length === 0) return <EmptyState title="No payments" headingLevel={3}>You have not paid for anything.</EmptyState>;
  return (
    <Table stack caption="Payments, newest first" hideCaption>
      <THead><Tr><Th>Item</Th><Th>Date</Th><Th>Status</Th><Th numeric>Amount</Th></Tr></THead>
      <TBody>
        {payments.map((p) => {
          const status = STATUS[p.status] ?? { word: p.status, tone: 'neutral' as const };
          return (
            <Tr key={p.id}>
              <Th scope="row" className="font-normal">{names[p.id] ?? (p.purpose === 'TOPUP' ? 'Top-up' : 'Plan')}</Th>
              <Td label="Date">{formatDate(p.createdAt)}</Td>
              <Td label="Status"><Badge tone={status.tone}>{status.word}</Badge></Td>
              <Td numeric label="Amount">{formatMinor(p.amountMinor, p.currency)}</Td>
            </Tr>
          );
        })}
      </TBody>
    </Table>
  );
}
