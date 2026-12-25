import { BlockList, isIP } from 'node:net';
import { AppError } from '../../lib/errors.ts';

/** Which web addresses our server may open for a person. Pure: nothing here touches the network. */
const refuse = (message: string) => new AppError('INVALID_INPUT', message);
/** One wording for every private or unknown address, so that nobody can use it to look around our network. */
export const NOT_OPEN = 'This address cannot be opened from here. Use the public link of the PDF on the company’s own website, or upload the file.';

const MAX_LENGTH = 2000;
/** Their terms do not let a program fetch documents, or they copy documents of others. */
const CLOSED: { name: string; hosts: string[] }[] = [
  { name: 'NSE', hosts: ['nseindia.com'] }, { name: 'BSE', hosts: ['bseindia.com', 'bseindia.in'] },
  { name: 'This site', hosts: ['screener.in', 'trendlyne.com', 'tickertape.in', 'tijorifinance.com', 'moneycontrol.com', 'indiatimes.com', 'researchbytes.com', 'alphastreet.com', 'valuepickr.com', 'tapetide.com', 'groww.in', 'investing.com', 'yahoo.com', 'seekingalpha.com', 'fool.com', 'marketscreener.com', 'stockanalysis.com', 'simplywall.st', 'gurufocus.com'] },
];
const PRIVATE_NAME = /(?:^|\.)(?:localhost|local|internal|intranet|private|corp|home|lan|arpa|test|example|invalid|onion|alt)$/;
const under = (host: string, site: string) => host === site || host.endsWith(`.${site}`);

/** The address without its part after "#", or an error that says what is wrong with it. Every step of a redirect passes here too. */
export function checkAddress(text: string): URL {
  const written = text.trim();
  if (written.length > MAX_LENGTH) throw refuse('This web address is too long.');
  let url: URL;
  try { url = new URL(written); } catch { throw refuse('This is not a web address. Copy the whole link of the PDF, starting with https://.'); }
  if (url.protocol !== 'https:') throw refuse('The link has to start with https://. If the company offers only an unprotected link, download the PDF and upload it.');
  if (url.username || url.password) throw refuse('This link has a name or a password in it. We do not send those. Download the PDF and upload it.');
  if (url.port) throw refuse('This link does not use the usual address of a website. Download the PDF and upload it.');
  const host = url.hostname.toLowerCase().replace(/\.+$/, '');
  // The URL parser has already turned every way of writing a number (0x7f.1, 2130706433) into the plain one.
  if (host.startsWith('[') || isIP(host) || !host.includes('.') || PRIVATE_NAME.test(host)) throw refuse(NOT_OPEN);
  const closed = CLOSED.find((c) => c.hosts.some((h) => under(host, h)));
  if (closed) throw refuse(`${closed.name} does not allow other services to fetch documents from it. Most companies publish the same PDF on their own investor page: paste the link from the company’s own site, or upload the file.`);
  url.hostname = host;
  url.hash = '';
  return url;
}

const closed4 = new BlockList();
/** Written short, as network people do: "192.168/16" is every address that starts with 192.168. */
for (const range of ['0/8', '10/8', '100.64/10', '127/8', '169.254/16', '172.16/12', '192.0.0/24', '192.0.2/24', '192.88.99/24', '192.168/16', '198.18/15', '198.51.100/24', '203.0.113/24', '224/3', /* a cloud's own service */ '168.63.129.16/32']) {
  const [start, bits] = range.split('/');
  closed4.addSubnet([...start.split('.'), '0', '0', '0'].slice(0, 4).join('.'), Number(bits), 'ipv4');
}
/** Only 2000::/3 is given out for the public internet. The parts of it that carry another address inside, or are for examples, are taken out again. */
const open6 = new BlockList(), closed6 = new BlockList();
open6.addSubnet('2000::', 3, 'ipv6');
for (const [net, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]] as const) closed6.addSubnet(net, bits, 'ipv6');

export function isPublicAddress(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) return !closed4.check(ip, 'ipv4');
  return kind === 6 && !ip.includes('%') && open6.check(ip, 'ipv6') && !closed6.check(ip, 'ipv6');
}
