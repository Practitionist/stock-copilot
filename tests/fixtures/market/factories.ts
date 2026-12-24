import { randomUUID } from 'node:crypto';
import type { DataLicence, PeriodType } from '@/generated/prisma/enums';
import type { StatementItems } from '@/contracts';
import { db } from '@/server/db';

/** Made-up companies and passages. Rows carry the TEST licence unless a test says otherwise. */
/** Holdings block deleting a company on purpose, so they go first. */
export async function clearMarket() { await db.holding.deleteMany(); await db.instrument.deleteMany(); await db.fxRate.deleteMany(); }

export async function makeInstrument(over: { id?: string; name?: string; country?: 'IN' | 'US'; sector?: string; industry?: string; coverage?: boolean; isin?: string; cik?: string; phase?: number } = {}) {
  const country = over.country ?? 'US';
  const id = over.id ?? `${country === 'US' ? 'NASDAQ' : 'NSE'}:T${randomUUID().slice(0, 8).toUpperCase()}`;
  const [exchange, symbol] = id.split(':');
  return db.instrument.create({ data: { name: `Test ${symbol}`, currency: country === 'US' ? 'USD' : 'INR', coverage: false, phase: 4, ...over, id, exchange, symbol, country } });
}

export async function makeMetric(instrumentId: string, key: string, value: number | null, over: { licence?: DataLicence; currency?: string; periodType?: PeriodType; periodEnd?: string; isLatest?: boolean } = {}) {
  const periodEnd = over.periodEnd ?? '2026-03-31';
  await db.metricValue.create({ data: { instrumentId, key, value, status: value === null ? 'INSUFFICIENT_DATA' : 'OK', periodType: over.periodType ?? 'ANNUAL', periodEnd: new Date(periodEnd), formulaVersion: 'test@1', isLatest: over.isLatest ?? true, inputs: { statementIds: [], items: [], licence: over.licence ?? 'TEST', source: 'fixture', sourceUrl: null, asOf: periodEnd, currency: over.currency ?? 'USD' } } });
}

export async function makeFiling(instrumentId: string | null, passages: { text: string; section?: string; page?: number }[], over: { licence?: DataLicence; ownerUserId?: string; title?: string; filedAt?: Date; type?: string } = {}) {
  return db.filing.create({ data: { instrumentId, type: 'ANNUAL_REPORT', title: 'Test report', source: 'fixture', externalId: randomUUID(), licence: 'TEST', status: 'INDEXED', filedAt: new Date('2026-05-01'), ...over, chunks: { create: passages.map((p, ordinal) => ({ ordinal, tokenCount: 10, ...p })) } }, include: { chunks: { orderBy: { ordinal: 'asc' } } } });
}

/** A vector pointing along one axis, tilted slightly towards another so distances can be ordered. */
export function vector(axis: number, tilt = 0): number[] {
  const v = new Array<number>(1536).fill(0);
  v[axis] = 1;
  v[axis + 1] = tilt;
  return v;
}

/** A small, valid PDF with one line list per page. Built by hand so tests need no binary file. */
export function makePdf(pages: string[][]): Uint8Array {
  const objects: string[] = [];
  const kids = pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ');
  objects.push('<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  pages.forEach((lines, i) => {
    const stream = `BT /F1 10 Tf 40 800 Td 14 TL ${lines.map((l) => `(${l.replace(/[\\()]/g, '\\$&')}) Tj T*`).join(' ')} ET`;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${5 + i * 2} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`, `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });
  let out = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => { const at = out.length; out += `${i + 1} 0 obj\n${body}\nendobj\n`; return at; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(out);
}
export const statementItems = (over: StatementItems = {}): StatementItems => ({ revenue: 1000, netIncome: 100, totalAssets: 2000, totalLiabilities: 1200, shareholdersEquity: 800, ...over });
