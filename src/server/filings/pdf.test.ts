import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { drawPdf } from '../../../tests/fixtures/reports/pdf.ts';
import { pdfToChunks } from './pdf.ts';

const pages = (n: number) => drawPdf(Array.from({ length: n }, (_, i) => ({ draws: [{ x: 40, y: 60, text: `Page ${i + 1} of a long report about the year and what the company did in it.` }] })));

describe('how large a PDF may be', () => {
  it('reads the longest report a bank has printed, page by page', async () => {
    const got = await pdfToChunks(pages(629));
    assert.equal(got.pages, 629);
    assert.deepEqual([got.chunks[0].page, got.chunks.at(-1)!.page, got.chunks.length], [1, 629, 629]);
  });
  it('says how many pages it has and how many we can read', () => assert.rejects(pdfToChunks(pages(1001)), /This PDF has 1001 pages\. We can read up to 1,000\./));
  it('stops one that takes too long, and says so', () => assert.rejects(pdfToChunks(pages(20), -1), /takes too long to read/));
});
