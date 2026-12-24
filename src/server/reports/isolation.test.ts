import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { reportsBehind, reportSource } from './source.ts';

const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f) && !f.startsWith('generated') && !/\.test\.tsx?$/.test(f)).map((f) => f.replaceAll('\\', '/'));
const using = (pattern: RegExp) => files.filter((f) => pattern.test(readFileSync(`src/${f}`, 'utf8'))).sort();

/** One forgotten filter would show one person's figures to everyone, so the number of places that can forget is kept small. */
describe('who can reach private figures', () => {
  it('only the module that asks for the owner, and the download and deletion of a person’s own data', () => {
    assert.deepEqual(using(/reportStatement\b|report_statements|\bfigures:\s*(?:true|\{\s*(?:select|where|include))/), ['server/privacy/inventory.ts', 'server/reports/index.ts', 'server/reports/private-figures.ts']);
    assert.deepEqual(using(/reportRead\b|report_reads/), ['server/privacy/inventory.ts', 'server/reports/index.ts', 'server/reports/reading.ts']);
  });
  it('every query for them names the owner', () => {
    for (const f of ['server/reports/index.ts', 'server/reports/private-figures.ts']) for (const line of readFileSync(`src/${f}`, 'utf8').split('\n')) if (/(?:reportStatement|reportRead)\.(?:find|update)/.test(line)) assert.match(`${line}`, /ownerUserId|findMany\(\{$/, `${f}: ${line.trim()}`);
  });
  it('no page or file that is cached or public imports them', () => {
    const cached = using(/unstable_cache|'use cache'|cacheTag|\bcache\(/);
    assert.ok(cached.length >= 3);
    for (const f of [...cached, ...files.filter((x) => x.startsWith('app/(public)') || x.startsWith('app/(companies)') || x.startsWith('features/landing') || x.startsWith('features/browse') || x.startsWith('features/company') || x.startsWith('server/screener') || x.startsWith('server/market') || x.startsWith('server/admin') || x.startsWith('server/jobs'))])
      assert.doesNotMatch(readFileSync(`src/${f}`, 'utf8'), /server\/reports|reports\/(?:index|private|viewer)/, f);
  });
});

it('the source of a figure names the documents behind it', () => {
  const source = reportSource(['b2', 'a1', 'b2']);
  assert.equal(source, 'your-report:a1,b2');
  assert.deepEqual([reportsBehind(source), reportsBehind('sec-edgar:companyfacts'), reportsBehind('computed:x@1')], [['a1', 'b2'], [], []]);
});
