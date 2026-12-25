import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { signedHeaders, signedLink } from './s3-sign';

/** Amazon's worked examples: docs.aws.amazon.com/AmazonS3/latest/API/sig-v4-header-based-auth.html and sigv4-query-string-auth.html. In pieces, so they do not look like a leaked key. */
const keys = { region: 'us-east-1', accessKeyId: ['AKIA', 'IOSFODNN7EXAMPLE'].join(''), secretAccessKey: ['wJalrXUtnFEMI/K7MDENG', 'bPxRfiCYEXAMPLEKEY'].join('/') };
const now = new Date('2013-05-24T00:00:00Z');
const at = (path: string) => new URL(`https://examplebucket.s3.amazonaws.com/${path}`);

describe('request signatures', () => {
  it('match Amazon’s examples for a request with headers', () => {
    const cases: [string, string, Record<string, string>, string, string][] = [
      ['GET', 'test.txt', { range: 'bytes=0-9' }, '', 'f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41'],
      ['PUT', 'test%24file.text', { date: 'Fri, 24 May 2013 00:00:00 GMT', 'x-amz-storage-class': 'REDUCED_REDUNDANCY' }, 'Welcome to Amazon S3.', '98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd'],
      ['GET', '?lifecycle', {}, '', 'fea454ca298b7da1c68078a5d1bdbfbbe0d65c699e0f91ac7a200a0136783543'],
      ['GET', '?prefix=J&max-keys=2', {}, '', '34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7'],
    ];
    for (const [method, path, headers, body, wanted] of cases) assert.equal(signedHeaders(keys, method, at(path), headers, body, now).authorization.split('Signature=')[1], wanted, path);
  });
  it('match Amazon’s example for a link', () => {
    const link = new URL(signedLink(keys, 'GET', at('test.txt'), {}, 86_400, now));
    assert.equal(link.searchParams.get('X-Amz-Signature'), 'aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404');
    assert.equal(link.searchParams.get('X-Amz-SignedHeaders'), 'host');
  });
});
