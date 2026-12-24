import type { MetadataRoute } from 'next';
import { siteUrl } from '@/lib/site-url';

const PATHS = ['/', '/companies', '/pricing', '/methodology', '/corrections', '/legal/terms', '/legal/privacy', '/legal/disclaimer', '/legal/data-sources', '/legal/grievance'];

export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteUrl();
  return PATHS.map((path) => ({ url: `${base}${path}` }));
}
