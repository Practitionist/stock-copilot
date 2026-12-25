import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AiDeps } from '../types.ts';
import { EXAMPLE, fakeDeps } from '../testing/fixtures.ts';
import { shortName } from '../../../features/company/name.ts';
import { smallListRows } from '../../market/company-rows.ts';
import { namesInQuestion } from './names.ts';
import { strangers } from './unlisted.ts';

/** The companies of our list, found as loosely as the real search does. */
const all = smallListRows().map((r) => ({ ...EXAMPLE, id: r.id, symbol: r.id.split(':')[1]!, name: r.name }));
const market: AiDeps['market'] = { ...fakeDeps().market, searchInstruments: async (q: string) => { const flat = (t: string) => t.toLowerCase().replace(/[^a-z0-9 &]/g, ''), low = flat(q); return all.filter((i) => i.symbol.toLowerCase() === low || flat(i.name).startsWith(low)).slice(0, 6); } };
const named = async (q: string) => { const n = await namesInQuestion(q, market); return [n.companies.map((c) => c.symbol).join(), n.unlisted.join()]; };

describe('a name that begins like one of ours', () => {
  it('is another company and is called by its own name', async () => {
    const cases: [string, string][] = [
      ['Tata Motors profit 2026', 'Tata Motors'], ['tata motor ka profit', 'tata motor'], ['tata elxsi ka profit', 'tata elxsi'], ['टाटा मोटर्स का मुनाफा', 'Tata Motors'], ['Tata Power ka debt', 'Tata Power'],
      ['HDFC Life ka profit', 'HDFC Life'], ['hdfc amc profit', 'hdfc amc'], ['एचडीएफसी लाइफ का मुनाफा', 'HDFC Life'], ['ICICI Lombard margins', 'ICICI Lombard'], ['ICICI Prudential Life ka profit', 'ICICI Prudential Life'],
      ['Bajaj Auto revenue', 'Bajaj Auto'], ['Bajaj Housing Finance ka profit', 'Bajaj Housing Finance'], ['Adani Green profit', 'Adani Green'], ['adani ports ka revenue', 'adani ports'], ['Reliance Power ka profit', 'Reliance Power'], ['reliance jio revenue', 'reliance jio'],
      ['Tech Mahindra revenue', 'Tech Mahindra'], ['Mahindra Logistics profit', 'Mahindra Logistics'], ['TCS Motors ka revenue batao', 'TCS Motors'], ['Sun TV ka profit', 'Sun TV'], ['Kotak Mahindra AMC profit', 'Kotak Mahindra AMC'],
    ];
    for (const [q, name] of cases) assert.deepEqual(await named(q), ['', name], q);
  });
  it('does not hide a company of ours that is named as well', async () => {
    assert.deepEqual(await named('HDFC Bank vs HDFC Life profit'), ['HDFCBANK', 'HDFC Life']);
    assert.deepEqual(await named('HDFC Life aur HDFC ka profit'), ['HDFCBANK', 'HDFC Life']);
    assert.deepEqual(await named('Compare Tata Steel and Tata Motors'), ['TATASTEEL', 'Tata Motors']);
  });
  it('leaves questions about our own companies as they are', async () => {
    for (const c of all) for (const q of [`${shortName(c)} ka profit`, `What was the revenue of ${shortName(c)}?`, `${shortName(c)} Q4 results`]) assert.deepEqual((await named(q))[1], '', q);
    assert.deepEqual(await named('Compare the revenue of Sun Pharma and Infosys'), ['SUNPHARMA,INFY', '']);
    const cases: [string, string][] = [
      ['HDFC ka npa', 'HDFCBANK'], ['How is HDFC doing?', 'HDFCBANK'], ['HDFC Bank profit', 'HDFCBANK'], ['एचडीएफसी बैंक का एनपीए', 'HDFCBANK'], ['HDFC housing loans kitne hain', 'HDFCBANK'], ['HDFC auto loan growth', 'HDFCBANK'], ['HDFC capital adequacy', 'HDFCBANK'], ['HDFC DIVIDEND KITNA HAI', 'HDFCBANK'], ['HDFC Q3 results', 'HDFCBANK'], ['hdfc latest npa', 'HDFCBANK'], ['HDFC Bank Dividend kitna hai', 'HDFCBANK'],
      ['Reliance ka profit', 'RELIANCE'], ['Reliance Industries ka profit', 'RELIANCE'], ['Bajaj Finance ka profit', 'BAJFINANCE'], ['Adani Enterprises profit', 'ADANIENT'], ['Mahindra ka revenue', 'M&M'], ['Kotak Mahindra Bank NPA', 'KOTAKBANK'], ['kotak ka npa', 'KOTAKBANK'], ['Infosys kaisi hai', 'INFY'], ['Dr Reddys Revlimid sales', 'DRREDDY'], ['Infosys Finacle revenue', 'INFY'], ['Axis Bank and ICICI Bank NIM', 'AXISBANK,ICICIBANK'], ['Tata ka profit kitna hai?', ''], ['tata kaisi hai', ''],
    ];
    for (const [q, symbols] of cases) assert.deepEqual(await named(q), [symbols, ''], q);
  });
});
it('points out words that may be a name we do not know', () => {
  assert.deepEqual(strangers('Zomato ka profit kitna hai?'), ['Zomato']);
  assert.deepEqual(strangers('What about the margin of Maruti?'), ['Maruti']);
  for (const q of ['and its margin?', 'What was the net profit in FY2025?', 'uska ROCE kitna hai?', 'And the year before that?', 'Pichle saal ka profit?', 'is saal ka margin', 'dono ka ROCE compare karo', 'Compare the margins', 'Operating margin kitna hai?', 'iska debt kitna hai', 'Net NPA aur CASA batao']) assert.deepEqual(strangers(q), [], q);
});
