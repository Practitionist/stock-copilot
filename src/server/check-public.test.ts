import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { problemsIn } from '../../scripts/check-public.mjs';

/** Written in pieces, so this file passes the check it tests. */
const join = (...parts: string[]) => parts.join('');
const what = (text: string, path = 'src/x.ts', words: string[] = []): string[] => problemsIn(path, text, words).map(([, problem]: [number, string]) => problem);

describe('the check before publishing', () => {
  it('finds secrets, addresses and private places', () => {
    const cases: [string, string][] = [
      [join('-----BEGIN RSA ', 'PRIVATE KEY-----'), 'a private key'], [join('gh', 'p_', 'a'.repeat(36)), 'an API key'], [join('sk', '-ant-', 'a'.repeat(30)), 'an API key'], [join('AK', 'IA', 'A'.repeat(16)), 'an API key'],
      [join('rzp', '_live_', 'a'.repeat(14)), 'a payment key'], [join('postgresql://u:pw', '@ep-cool-name-1.aws.db.com/main'), 'a database address with a password'],
      [join('write to someone', '@gmail.com'), 'an email address'], [join('https://x.', 'netlify', '.app'), 'a private web address'], [join('see https://www.', 'notion', '.so/abc'), 'a private web address'],
      [join('http://192', '.168.1.4/'), 'a private network address'], [join('"/', 'home/someone/app"'), 'a folder on someone’s computer'],
      [join('sb', '_secret_', 'a'.repeat(31)), 'an API key'],
      [join('https://', 'a'.repeat(20), '.supabase', '.co'), 'a private web address'], [join('https://', 'a'.repeat(20), '.storage.supabase', '.co/storage/v1/s3'), 'a private web address'],
      ...['npg', 'napi', 'nsk_live', 'nak_live', 'nt_live'].map((kind): [string, string] => [join(kind, '_', 'a1'.repeat(16)), 'an API key']),
      [join('https://br-cool-name-', 'a1b2c3d4.storage.c-2.ap-southeast-1.aws.neon', '.tech'), 'a private web address'], [join('branch br-cool-name-', 'a1b2c3d4 of ours'), 'a private web address'], [join('ep-cool-name-', 'a1b2c3d4-pooler'), 'a private web address'],
      [join('https://', 'a1'.repeat(16), '.r2.cloudflarestorage', '.com'), 'a private web address'],
    ];
    for (const [text, problem] of cases) assert.ok(what(`first line\n${text}`).includes(problem), problem);
    assert.deepEqual(problemsIn('a.md', `ok\n${cases[6][0]}`, []), [[2, 'an email address']]);
  });
  it('finds files that must stay private, whole company lists and listed words', () => {
    assert.deepEqual(what('', '.env.local'), ['a file that holds secrets']);
    assert.deepEqual(what('', '.env.example'), []);
    assert.deepEqual(what('', 'data/symbol-master.json'), ['a private company list']);
    const codes = Array.from({ length: 60 }, (_, i) => join('INE', String(i).padStart(3, '0'), 'A01018'));
    assert.deepEqual(what(codes.join(' ')), ['a list of Indian securities']);
    assert.deepEqual(what('thanks to SOMEBODY for this', 'a.md', ['somebody']), ['a word from PUBLIC_CHECK_WORDS']);
    assert.deepEqual(what('somebodyelse', 'a.md', ['somebody']), []);
    for (const name of [join('Com', 'pound', 'ingAI'), join('com', 'pound', 'ing-ai'), join('the Com', 'pound', 'ing AI app')]) assert.deepEqual(what(name), ['a former project name'], name);
  });
  it('lets examples through', () => {
    for (const text of ['a@example.com', 'x@mail.example.test', 'postgresql://user:password@localhost:5432/db', 'Quality compounding is slow', 'INE002A01018']) assert.deepEqual(what(text), [], text);
  });
});
