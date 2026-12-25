import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getResolvedPDFJS } from 'unpdf';
import { drawPdf } from '../../tests/fixtures/reports/pdf.ts';
import { openByRange, PIECE } from './pdf-ranges.ts';

/** Pages of more than a megabyte: opening the file looks at where each starts, and need not fetch what is in between. */
const long = drawPdf(Array.from({ length: 3 }, (_, i) => ({ draws: Array.from({ length: 9000 }, (_, k) => ({ x: 40, y: 60 + k / 12, text: `Page ${i + 1}, line ${k + 1}: words about the business and what it did in the year.` })) })));

describe('a PDF opened piece by piece', () => {
  it('fetches less than all of it', async () => {
    assert.ok(long.byteLength > PIECE * 2);
    let sent = 0;
    const pdf = await openByRange({ size: long.byteLength, read: async (from, to) => { sent += to - from; return long.slice(from, to); } });
    assert.equal((await (await pdf.getPage(1)).getTextContent()).items.length > 0, true);
    await pdf.loadingTask.destroy();
    assert.ok(sent < long.byteLength);
  });
  it('is let go of when a piece is missing before it is open', async (t) => {
    const { PDFDataRangeTransport } = await getResolvedPDFJS();
    let closed = 0, asked = 0;
    const lost: unknown[] = [], abort = PDFDataRangeTransport.prototype.abort;
    t.mock.method(PDFDataRangeTransport.prototype, 'abort', function (this: InstanceType<typeof PDFDataRangeTransport>) { closed += 1; abort.call(this); });
    const reason = new Error('the store is down');
    await assert.rejects(openByRange({ size: long.byteLength, onLost: (e) => lost.push(e), read: async (from, to) => { asked += 1; if (from === 0) return long.slice(from, to); throw reason; } }), reason);
    for (let i = 0; i < 100 && !closed; i += 1) await new Promise((r) => setTimeout(r, 20));
    assert.ok(closed > 0, 'PDF.js still holds the document');
    assert.deepEqual([lost, asked], [[reason], 3], 'told once, and nothing asked for after the piece failed twice');
  });
});
