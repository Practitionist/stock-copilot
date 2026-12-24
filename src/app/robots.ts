import type { MetadataRoute } from 'next';
import { siteUrl } from '@/lib/site-url';

export default function robots(): MetadataRoute.Robots {
  const base = siteUrl();
  return {
    rules: { userAgent: '*', allow: '/', disallow: ['/api/', '/admin', '/ask', '/boards', '/home', '/theses', '/screener', '/compare', '/watchlists', '/portfolio', '/inbox', '/documents', '/billing', '/settings', '/welcome', '/start', '/dev', '/reset-password', '/two-factor'] },
    sitemap: `${base}/sitemap.xml`,
  };
}
