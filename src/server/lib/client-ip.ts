import { normalizeIP } from '@better-auth/core/utils/ip';

/**
 * The header our host writes the visitor's address into, fixed at build time in next.config.ts. A visitor can send any
 * other header themselves, so only that one is read. Elsewhere (local, tests) the nearest proxy's entry is used.
 */
export const IP_HEADERS: string[] = [process.env.IP_HEADER || 'x-forwarded-for'];

export function clientIp(headers: Headers): string {
  for (const name of IP_HEADERS) { const ip = headers.get(name)?.split(',').at(-1)?.trim(); if (ip) return ip; }
  return 'unknown';
}
/** The block one customer or office usually has: 256 addresses, or an IPv6 /64. */
export function networkOf(ip: string): string {
  const plain = normalizeIP(ip, { ipv6Subnet: 64 });
  return /^\d+(\.\d+){3}$/.test(plain) ? plain.replace(/\.\d+$/, '.0') : plain;
}
