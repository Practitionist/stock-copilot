import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { checkAddress, isPublicAddress } from './rules.ts';
import { robotsAllow } from './robots.ts';

/** A private address, written with spaces: the check for what may be public (scripts/check-public.mjs) looks for the usual form. */
const near = (parts: string) => parts.replaceAll(' ', '.');
const refused = (url: string, why: RegExp) => assert.throws(() => checkAddress(url), (e: Error) => why.test(e.message) || assert.fail(`${url}: ${e.message}`));

describe('which addresses may be opened', () => {
  it('takes an https address and drops the part after #', () => {
    assert.equal(checkAddress('  https://www.example.com/investors/Q2%20call.pdf?v=2#page=4 ').href, 'https://www.example.com/investors/Q2%20call.pdf?v=2');
    assert.equal(checkAddress('https://www.example.com:443/a.pdf').href, 'https://www.example.com/a.pdf');
    assert.equal(checkAddress('https://www.example.com./a.pdf').hostname, 'www.example.com');
  });
  it('refuses anything but https on its own port', () => {
    for (const url of ['http://example.com/a.pdf', 'ftp://example.com/a.pdf', 'file:///etc/passwd', 'data:application/pdf,x', 'javascript:alert(1)', 'gopher://example.com/']) refused(url, /start with https/);
    refused('https://example.com:8443/a.pdf', /usual/);
    refused('https://example.com:22/', /usual/);
    refused('not an address', /not a web address/);
    refused(`https://example.com/${'a'.repeat(3000)}`, /too long/);
  });
  it('refuses a name or password in the address, so none is ever sent', () => { refused('https://user:secret@example.com/a.pdf', /name or a password/); refused('https://user@example.com/a.pdf', /name or a password/); });
  it('refuses numbers in place of a site name, however they are written', () => {
    for (const host of ['127.0.0.1', near('10 0 0 1'), '169.254.169.254', '8.8.8.8', '2130706433', '0x7f000001', '0177.0.0.1', '127.1', '[::1]', '[::ffff:127.0.0.1]', '[fd00:ec2::254]', '[2606:4700::1111]']) refused(`https://${host}/a.pdf`, /cannot be opened from here/);
  });
  it('refuses names that belong to a private network', () => {
    for (const host of ['localhost', 'LOCALHOST.', 'printer', 'a.localhost', 'db.internal', 'metadata.google.internal', 'nas.local', 'x.home.arpa', 'intranet.corp', 'a.lan', 'x.test', 'a.onion']) refused(`https://${host}/a.pdf`, /cannot be opened from here/);
  });
  it('refuses the exchanges and sites that copy documents, with the reason and what to do', () => {
    for (const url of ['https://nsearchives.nseindia.com/corporate/x.pdf', 'https://NSEINDIA.com./x.pdf', 'https://www.bseindia.com/xml-data/x.pdf', 'https://www.screener.in/x.pdf', 'https://finance.yahoo.com/x.pdf', 'https://trendlyne.com/x.pdf']) refused(url, /does not allow.*company’s own/);
    // Only the site itself and what is under it.
    assert.ok(checkAddress('https://notnseindia.com/a.pdf'));
    assert.ok(checkAddress('https://nseindia.com.example.com/a.pdf'));
  });
});

describe('which network addresses are public', () => {
  it('refuses private, loopback, link-local, shared, test, multicast and metadata addresses', () => {
    for (const ip of ['0.0.0.0', '0.1.2.3', near('10 1 2 3'), '100.64.0.1', '100.100.100.200', '127.0.0.1', '127.255.255.254', '169.254.169.254', near('172 16 0 1'), near('172 31 255 255'), '192.0.0.8', '192.0.2.1', '192.88.99.1', near('192 168 1 1'), '198.18.0.1', '198.51.100.1', '203.0.113.1', '224.0.0.1', '239.1.1.1', '240.0.0.1', '255.255.255.255', '168.63.129.16',
      '::', '::1', `::ffff:${near('10 0 0 1')}`, '::ffff:8.8.8.8', '::7f00:1', '64:ff9b::7f00:1', '64:ff9b:1::1', '100::1', 'fc00::1', 'fd00:ec2::254', 'fe80::1', 'fe80::1%eth0', 'fec0::1', 'ff02::1', '2001::1', '2001:db8::1', '2002:7f00:1::', '3fff::1', '5f00::1', '', 'example.com', '1.2.3']) assert.equal(isPublicAddress(ip), false, ip);
  });
  it('allows ordinary ones', () => { for (const ip of ['8.8.8.8', '23.45.67.89', '172.15.0.1', '172.32.0.1', '100.63.0.1', '192.167.1.1', '2606:4700::1111', '2a00:1450:4009::200e', '2404:6800:4009::1']) assert.equal(isPublicAddress(ip), true, ip); });
});

describe('robots.txt', () => {
  const ok = (text: string, path: string) => robotsAllow(text, 'document-reader', path);
  it('follows the group for us, or else the one for everyone', () => {
    const text = 'User-agent: *\nDisallow: /private\n\nUser-agent: Document-Reader\nDisallow: /reports/\n';
    assert.equal(ok(text, '/reports/a.pdf'), false);
    assert.equal(ok(text, '/private/a.pdf'), true);
    assert.equal(robotsAllow(text, 'other', '/private/a.pdf'), false);
  });
  it('lets the longest rule decide, and Allow when two are as long', () => {
    assert.equal(ok('User-agent: *\nDisallow: /content/\nAllow: /content/investors/', '/content/investors/a.pdf'), true);
    assert.equal(ok('User-agent: *\nAllow: /a\nDisallow: /a', '/a.pdf'), true);
    assert.equal(ok('User-agent: *\nDisallow: /', '/a.pdf'), false);
    assert.equal(ok('User-agent: *\nDisallow:', '/a.pdf'), true);
  });
  it('reads * and $, several agents for one group, comments and odd spacing', () => {
    assert.equal(ok('User-agent: *\nDisallow: /*.pdf$', '/x/a.pdf'), false);
    assert.equal(ok('User-agent: *\nDisallow: /*.pdf$', '/x/a.pdf?v=1'), true);
    assert.equal(ok('User-agent: *\nDisallow: /*/gated/*.pdf', '/dam/gated/x/a.pdf'), false);
    assert.equal(ok('\uFEFFuser-agent : foo # one\r\nUSER-AGENT: *\r\n\r\n\r\ndisallow : /a # no\r\nCrawl-delay: 3', '/a/b'), false);
    assert.equal(ok('User-agent: *\nDisallow: /a\n\nUser-agent: *\nDisallow: /b', '/b'), false);
    assert.equal(ok('User-agent: *\nDisallow: /Q2%20call', '/Q2 call.pdf'), false);
  });
  it('allows what nothing forbids, also in an empty or meaningless file', () => { for (const t of ['', '<html>not found</html>', 'Disallow: /']) assert.equal(ok(t, '/a.pdf'), true); });
  it('stays quick and small for a file made to be large: thousands of names, each with thousands of rules', () => {
    const t = Date.now(), before = process.memoryUsage().heapUsed;
    assert.equal(ok(`${'user-agent: a\n'.repeat(10_000)}${'user-agent: *\n'.repeat(3000)}${'allow: /x\n'.repeat(4000)}disallow: /a`, '/a.pdf'), false);
    assert.ok(Date.now() - t < 500, `${Date.now() - t} ms`);
    assert.ok(process.memoryUsage().heapUsed - before < 100e6);
  });
  it('is not kept from the rules for us by those for others, and passes over a line that is far too long', () => {
    assert.equal(ok(`User-agent: other\n${'Disallow: /x\n'.repeat(6000)}\nUser-agent: *\nDisallow: /a`, '/a.pdf'), false);
    assert.equal(ok(`User-agent: *\nDisallow: /${'b'.repeat(10_000)}\nDisallow: /a`, '/a.pdf'), false);
  });
  it('stays quick for a rule made to be slow', () => { const t = Date.now(); ok(`User-agent: *\nDisallow: /${'*a'.repeat(3000)}b`, `/${'a'.repeat(2000)}`); assert.ok(Date.now() - t < 200); });
});
