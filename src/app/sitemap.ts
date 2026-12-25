import type { MetadataRoute } from 'next';
import { PUBLIC_PAGES } from '@/lib/public-pages';
import { siteUrl } from '@/lib/site-url';

export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteUrl();
  return PUBLIC_PAGES.map((path) => ({ url: `${base}${path}` }));
}
